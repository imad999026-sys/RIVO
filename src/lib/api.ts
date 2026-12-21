import { auth } from './firebase';
import { logDebugError, type ErrorChannel } from './debugLog';
import {
  APP_RUNTIME_CONFIG,
  RIVO_PRODUCTION_BACKEND_ORIGIN,
  RIVO_PRODUCTION_FRONTEND_ORIGIN,
  type AppEnvironmentName,
} from '../config/appRuntimeConfig';
import { SESSION_REPLACED_MESSAGE } from '../config/authSessionConfig';

export interface RivoApiError extends Error {
  status?: number;
  data?: Record<string, any>;
  responseBody?: string;
  channel?: ErrorChannel;
  isNotFound?: boolean;
  isEndpointMissing?: boolean;
}

export function inferEndpointChannel(endpoint: string): ErrorChannel {
  const path = String(endpoint || '').toLowerCase();
  if (path.includes('/api/auth/')) return 'auth';
  if (path.includes('/api/rooms') || path.includes('/api/voice')) return 'room';
  if (
    path.includes('/api/gifts') ||
    path.includes('/api/frames') ||
    path.includes('/api/shop') ||
    path.includes('/api/inventory') ||
    path.includes('/api/package') ||
    path.includes('/api/marriage') ||
    path.includes('/api/rings') ||
    path.includes('/api/profile')
  ) {
    return 'item';
  }
  return 'api';
}

export function resolveApiUrl(
  endpoint: string,
  options?: {
    apiBaseUrl?: string;
    environmentName?: AppEnvironmentName;
  }
): string {
  if (/^https?:\/\//i.test(endpoint)) return endpoint;
  const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const base = (
    options?.apiBaseUrl !== undefined ? options.apiBaseUrl : APP_RUNTIME_CONFIG.apiBaseUrl
  )
    .trim()
    .replace(/\/+$/, '');
  const envName = options?.environmentName ?? APP_RUNTIME_CONFIG.environmentName;

  if (!base) {
    if (envName === 'production') {
      throw new Error(
        `VITE_API_URL is not configured for production API requests (refusing to request ${normalizedEndpoint} from the frontend origin; expected ${RIVO_PRODUCTION_BACKEND_ORIGIN}).`
      );
    }
    return normalizedEndpoint;
  }

  try {
    const parsedOrigin = new URL(base).origin.toLowerCase();
    if (parsedOrigin === RIVO_PRODUCTION_FRONTEND_ORIGIN) {
      throw new Error(
        `VITE_API_URL must point to the backend API (${RIVO_PRODUCTION_BACKEND_ORIGIN}), not the frontend origin (${RIVO_PRODUCTION_FRONTEND_ORIGIN}).`
      );
    }
  } catch (err: any) {
    if (err?.message?.includes('VITE_API_URL')) throw err;
    throw new Error(`Invalid VITE_API_URL "${base}".`);
  }

  return `${base}${normalizedEndpoint}`;
}

export function resolveWebSocketUrl(options?: {
  wsBaseUrl?: string;
  apiBaseUrl?: string;
  environmentName?: AppEnvironmentName;
}): string {
  const explicitWs = (
    options?.wsBaseUrl !== undefined ? options.wsBaseUrl : APP_RUNTIME_CONFIG.wsBaseUrl
  )
    .trim()
    .replace(/\/+$/, '');
  const base = (
    options?.apiBaseUrl !== undefined ? options.apiBaseUrl : APP_RUNTIME_CONFIG.apiBaseUrl
  )
    .trim()
    .replace(/\/+$/, '');
  const envName = options?.environmentName ?? APP_RUNTIME_CONFIG.environmentName;

  const ensureNotFrontendOrigin = (rawUrl: string) => {
    try {
      const normalized = rawUrl.replace(/^ws/i, 'http');
      const origin = new URL(normalized).origin.toLowerCase();
      if (origin === RIVO_PRODUCTION_FRONTEND_ORIGIN) {
        throw new Error(
          `WebSocket URL must point to the backend (${RIVO_PRODUCTION_BACKEND_ORIGIN}), not the frontend origin (${RIVO_PRODUCTION_FRONTEND_ORIGIN}).`
        );
      }
    } catch (err: any) {
      if (err?.message?.includes('WebSocket URL must point')) throw err;
      throw new Error(`Invalid WebSocket URL "${rawUrl}".`);
    }
  };

  if (explicitWs) {
    ensureNotFrontendOrigin(explicitWs);
    if (/^wss?:\/\//i.test(explicitWs)) {
      return explicitWs.endsWith('/ws') ? explicitWs : `${explicitWs}/ws`;
    }
    if (/^https?:\/\//i.test(explicitWs)) {
      const wsBase = explicitWs.replace(/^http/i, 'ws');
      return wsBase.endsWith('/ws') ? wsBase : `${wsBase}/ws`;
    }
    throw new Error(`Invalid VITE_WS_URL "${explicitWs}".`);
  }

  if (base && /^https?:\/\//i.test(base)) {
    ensureNotFrontendOrigin(base);
    return `${base.replace(/^http/i, 'ws')}/ws`;
  }

  if (envName === 'production') {
    throw new Error(
      `VITE_API_URL is not configured for production WebSocket requests (expected ${RIVO_PRODUCTION_BACKEND_ORIGIN}).`
    );
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

const DEVICE_TOKEN_STORAGE_KEY = 'rivo_signed_device_token';
const TAB_SESSION_STORAGE_KEY = 'rivo_device_session_id';

let activeSessionId: string | null = null;
let sessionInvalidatedHandler: ((info: { code: string; message: string }) => void) | null = null;
let sessionChannel: BroadcastChannel | null = null;

function initSameDeviceTabSync() {
  if (typeof window === 'undefined') return;
  try {
    const existing = window.localStorage.getItem(TAB_SESSION_STORAGE_KEY);
    if (existing && !activeSessionId) {
      activeSessionId = existing;
    }
  } catch {
    // ignore storage access issues
  }

  if (typeof BroadcastChannel !== 'undefined' && !sessionChannel) {
    try {
      sessionChannel = new BroadcastChannel('rivo_session_sync');
      sessionChannel.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'SESSION_UPDATED' && typeof msg.sessionId === 'string') {
          activeSessionId = msg.sessionId;
          if (typeof msg.deviceToken === 'string' && msg.deviceToken) {
            try {
              window.localStorage.setItem(DEVICE_TOKEN_STORAGE_KEY, msg.deviceToken);
            } catch {
              // ignore
            }
          }
          // Re-sync live WS auth with the rotated sessionId for sibling tabs on this same device
          rivoSocket.resyncSessionAuth();
        } else if (msg.type === 'SESSION_CLEARED') {
          activeSessionId = null;
        }
      };
    } catch {
      // BroadcastChannel unavailable in restricted environments
    }
  }

  window.addEventListener('storage', (ev) => {
    if (ev.key === TAB_SESSION_STORAGE_KEY) {
      activeSessionId = ev.newValue || null;
      if (activeSessionId) {
        rivoSocket.resyncSessionAuth();
      }
    }
  });
}

initSameDeviceTabSync();

export function getActiveSessionId(): string | null {
  if (activeSessionId) return activeSessionId;
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(TAB_SESSION_STORAGE_KEY);
      if (saved) {
        activeSessionId = saved;
        return saved;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

export function setActiveSessionId(sessionId: string | null, broadcast = true, deviceToken?: string | null) {
  activeSessionId = sessionId ? sessionId.trim() : null;
  if (typeof window !== 'undefined') {
    try {
      if (activeSessionId) {
        window.localStorage.setItem(TAB_SESSION_STORAGE_KEY, activeSessionId);
      } else {
        window.localStorage.removeItem(TAB_SESSION_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }
  if (broadcast && sessionChannel) {
    try {
      if (activeSessionId) {
        sessionChannel.postMessage({
          type: 'SESSION_UPDATED',
          sessionId: activeSessionId,
          deviceToken: deviceToken || getStoredDeviceToken(),
        });
      } else {
        sessionChannel.postMessage({ type: 'SESSION_CLEARED' });
      }
    } catch {
      // ignore
    }
  }
}

export function getStoredDeviceToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredDeviceToken(token: string | null) {
  if (typeof window === 'undefined') return;
  try {
    if (token) {
      window.localStorage.setItem(DEVICE_TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(DEVICE_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

export function clearActiveSessionState() {
  setActiveSessionId(null, true);
}

export function setSessionInvalidatedHandler(
  handler: ((info: { code: string; message: string }) => void) | null
) {
  sessionInvalidatedHandler = handler;
}

export function createIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}_${rand}`;
}

export const SERVER_UNREACHABLE_SIGNIN_MESSAGE = 'Server is not reachable. Try again.';

function isUnsafeRawOrUnrelatedSignInMessage(msg: string): boolean {
  const lower = msg.toLowerCase();
  if (/\bhttp\s*\d{3}\b/i.test(msg)) return true;
  if (/action could not be completed/i.test(msg)) return true;
  if (/request failed\s*\(\d+\)/i.test(msg)) return true;
  if (/method\s+(get|post|put|patch|delete)\s+is\s+not\s+allowed/i.test(msg)) return true;
  if (/api route not found/i.test(msg)) return true;
  if (
    lower.includes('room could not be found') ||
    lower.includes('item or room') ||
    lower.includes('this room is no longer') ||
    lower.includes('this item is no longer')
  ) {
    return true;
  }
  return false;
}

export function buildReadableHttpMessage(
  status: number,
  data: Record<string, any>,
  endpoint: string,
  isHtmlOrMissingEndpoint: boolean
): string {
  const serverMsg =
    (typeof data?.error === 'string' && data.error.trim()) ||
    (typeof data?.message === 'string' && data.message.trim()) ||
    (typeof data?.reason === 'string' && data.reason.trim()) ||
    '';
  if (
    serverMsg &&
    status !== 405 &&
    !isHtmlOrMissingEndpoint &&
    !/^Request failed\s*\(\d+\)$/i.test(serverMsg) &&
    !/\bHTTP\s*\d{3}\b/i.test(serverMsg) &&
    !/Action could not be completed/i.test(serverMsg)
  ) {
    return serverMsg;
  }
  if (isHtmlOrMissingEndpoint || status === 405) {
    return 'Server is not reachable, please try again.';
  }
  if (status === 401) return 'Session expired. Please sign in again.';
  if (status === 403) {
    if (endpoint.includes('/youtube/')) {
      return 'Could not add the video: You do not have permission or YouTube search is not configured.';
    }
    return 'You do not have permission to perform this action.';
  }
  if (status === 404) {
    const ch = inferEndpointChannel(endpoint);
    if (ch === 'room') return 'This room is no longer available.';
    if (ch === 'item') return 'This item is no longer available.';
    return 'Server is not reachable, please try again.';
  }
  if (status === 409) {
    return 'This action conflicts with an active account session or existing record. Please try again.';
  }
  if (status === 429) return 'Too many requests. Please wait a moment and try again.';
  if (status >= 500) return 'Server is not reachable, please try again.';
  return 'Request could not be completed. Please try again.';
}

/**
 * Maps HTTP statuses (0, 401, 403, 404, 405, 409, 429, 5xx) to friendly messages
 * safe to display on the Sign-In screen. Never exposes raw HTTP status codes or
 * room/item error messages on the Sign-In screen.
 */
export function formatSignInHttpError(
  status: number,
  data?: Record<string, any> | null,
  fallback?: string
): string {
  const rawServerMsg =
    (typeof data?.error === 'string' && data.error.trim()) ||
    (typeof data?.message === 'string' && data.message.trim()) ||
    '';
  const safeServerMsg =
    rawServerMsg && !isUnsafeRawOrUnrelatedSignInMessage(rawServerMsg) ? rawServerMsg : '';

  if (status === 0) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return 'You appear to be offline. Check your connection and try again.';
    }
    return SERVER_UNREACHABLE_SIGNIN_MESSAGE;
  }
  if (status === 401) {
    return safeServerMsg || 'Your session expired. Please continue with Google to sign in again.';
  }
  if (status === 403) {
    return safeServerMsg || 'This account does not have permission to sign in.';
  }
  if (status === 404 || status === 405 || status >= 500) {
    return SERVER_UNREACHABLE_SIGNIN_MESSAGE;
  }
  if (status === 409) {
    return (
      safeServerMsg ||
      'This account is already signed in on another device. Please try again.'
    );
  }
  if (status === 429) {
    return safeServerMsg || 'Too many sign-in attempts. Please wait a moment and try again.';
  }
  if (status === 400 && safeServerMsg) {
    return safeServerMsg;
  }
  if (fallback && !isUnsafeRawOrUnrelatedSignInMessage(fallback)) {
    return fallback;
  }
  return 'Unable to complete sign-in. Please try again.';
}

export interface ServerHealthCheckResult {
  ok: boolean;
  status: number;
  detail?: string;
}

/**
 * Checks GET /api/health at app startup and on Retry.
 * Technical failure details are routed exclusively to the Debug log.
 */
export async function checkServerHealth(timeoutMs = 7000): Promise<ServerHealthCheckResult> {
  let healthUrl: string;
  try {
    healthUrl = resolveApiUrl('/api/health');
  } catch (err: any) {
    logDebugError({
      channel: 'config',
      screen: 'Startup Health Check',
      method: 'GET',
      url: '/api/health',
      status: 0,
      message: err?.message || 'VITE_API_URL is missing in production.',
    });
    return { ok: false, status: 0, detail: 'missing_vite_api_url' };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    logDebugError({
      channel: 'api',
      screen: 'Startup Health Check',
      method: 'GET',
      url: healthUrl,
      status: 0,
      message: 'Browser is offline during GET /api/health check.',
    });
    return { ok: false, status: 0, detail: 'offline' };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    const res = await fetch(healthUrl, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });
    const contentType = String(res.headers.get('content-type') || '').toLowerCase();
    const rawText = await res.text().catch(() => '');
    const trimmed = rawText.trim();
    const isHtml = contentType.includes('text/html') || /^<!doctype html|^<html/i.test(trimmed);

    if (!res.ok || isHtml) {
      logDebugError({
        channel: 'api',
        screen: 'Startup Health Check',
        method: 'GET',
        url: healthUrl,
        status: res.status,
        responseBody: trimmed.slice(0, 600),
        message: isHtml
          ? `GET /api/health returned HTML instead of JSON (HTTP ${res.status}). Check VITE_API_URL configuration.`
          : `GET /api/health failed with HTTP ${res.status}.`,
      });
      return { ok: false, status: res.status, detail: isHtml ? 'html_response' : `http_${res.status}` };
    }

    let data: Record<string, any> = {};
    try {
      data = trimmed ? JSON.parse(trimmed) : {};
    } catch {
      data = {};
    }

    const isDegradedFallback =
      data?.status === 'degraded' &&
      data?.storageMode === 'local-json' &&
      data?.service === 'RIVO';

    if (data?.status !== 'ok' && !isDegradedFallback) {
      logDebugError({
        channel: 'api',
        screen: 'Startup Health Check',
        method: 'GET',
        url: healthUrl,
        status: res.status,
        responseBody: trimmed.slice(0, 600),
        message: 'GET /api/health returned unexpected JSON payload.',
      });
      return { ok: false, status: res.status, detail: 'invalid_payload' };
    }

    if (isDegradedFallback) {
      logDebugError({
        channel: 'api',
        screen: 'Startup Health Check',
        method: 'GET',
        url: healthUrl,
        status: res.status,
        responseBody: trimmed.slice(0, 600),
        message: `Backend reachable in degraded local-json mode (database state: ${data?.database?.state || 'unknown'}).`,
      });
      return { ok: true, status: res.status, detail: 'degraded_local_json' };
    }

    return { ok: true, status: res.status };
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError';
    logDebugError({
      channel: 'api',
      screen: 'Startup Health Check',
      method: 'GET',
      url: healthUrl,
      status: 0,
      message: isAbort
        ? `GET /api/health timed out after ${timeoutMs}ms.`
        : `GET /api/health network error: ${err?.message || 'Failed to fetch'}`,
      stack: err?.stack,
    });
    return { ok: false, status: 0, detail: isAbort ? 'timeout' : 'network_error' };
  } finally {
    if (timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(timer);
    }
  }
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth?.currentUser || null;
  if (!user) {
    throw new Error('Please sign in to continue.');
  }
  const token = await user.getIdToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  const sessId = getActiveSessionId();
  if (sessId) {
    headers['X-Rivo-Session-Id'] = sessId;
  }
  const devToken = getStoredDeviceToken();
  if (devToken) {
    headers['X-Rivo-Device-Token'] = devToken;
  }
  return headers;
}

// Coalesce simultaneous identical GET requests to eliminate duplicate network traffic
const inFlightGetRequests = new Map<string, Promise<unknown>>();

function cloneApiValue<T>(val: T): T {
  if (val && typeof val === 'object') {
    try {
      return typeof structuredClone === 'function'
        ? structuredClone(val)
        : JSON.parse(JSON.stringify(val));
    } catch {
      return val;
    }
  }
  return val;
}

function getRetryDelayMs(res: Response | null, attempt: number): number {
  const retryAfterHeader = res?.headers?.get('retry-after');
  if (retryAfterHeader) {
    const parsedSec = Number(retryAfterHeader);
    if (Number.isFinite(parsedSec) && parsedSec > 0) {
      return Math.min(8_000, parsedSec * 1000 + Math.floor(Math.random() * 250));
    }
  }
  const base = 350 * Math.pow(2, attempt);
  return Math.min(6_000, base + Math.floor(Math.random() * 220));
}

export async function apiRequest<T = any>(
  endpoint: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: Record<string, unknown>;
    idempotencyKey?: string;
    retries?: number;
    timeoutMs?: number;
    skipSessionInvalidation?: boolean;
    suppressDebugLogOn404?: boolean;
    skipDedupe?: boolean;
  } = {}
): Promise<T> {
  const method = options.method || 'GET';
  const baseChannel = inferEndpointChannel(endpoint);

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const offlineErr = new Error(
      'You appear to be offline. Check your connection and try again.'
    ) as RivoApiError;
    offlineErr.channel = baseChannel;
    offlineErr.status = 0;
    logDebugError({
      channel: baseChannel,
      url: endpoint,
      method,
      status: 0,
      message: offlineErr.message,
      stack: offlineErr.stack,
    });
    throw offlineErr;
  }

  const user = auth?.currentUser || null;
  if (!user) {
    const authErr = new Error('Please sign in to continue.') as RivoApiError;
    authErr.status = 401;
    authErr.channel = 'auth';
    logDebugError({
      channel: 'auth',
      url: endpoint,
      method,
      status: 401,
      message: `Blocked unauthenticated request to ${endpoint}`,
      stack: authErr.stack,
    });
    throw authErr;
  }

  const resolvedUrl = resolveApiUrl(endpoint);
  const canDedupeGet = method === 'GET' && !options.skipDedupe && !options.body;
  const dedupeKey = canDedupeGet ? `${user.uid}:${resolvedUrl}` : '';
  if (canDedupeGet) {
    const existing = inFlightGetRequests.get(dedupeKey);
    if (existing) {
      return existing.then((data) => cloneApiValue(data as T));
    }
  }

  const maxRetries =
    typeof options.retries === 'number'
      ? Math.max(0, Math.min(3, options.retries))
      : method === 'GET' || Boolean(options.idempotencyKey)
        ? 2
        : 0;
  const timeoutMs = Math.max(3_000, Math.min(45_000, options.timeoutMs ?? 20_000));

  const runRequest = async (): Promise<T> => {
  let lastError: RivoApiError | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let abortTimer: number | null = null;
    try {
      const token = await user.getIdToken();
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      };
      const sessId = getActiveSessionId();
      if (sessId) {
        headers['X-Rivo-Session-Id'] = sessId;
      }
      const devToken = getStoredDeviceToken();
      if (devToken) {
        headers['X-Rivo-Device-Token'] = devToken;
      }
      if (options.idempotencyKey) {
        headers['Idempotency-Key'] = options.idempotencyKey;
      }

      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      if (controller && typeof window !== 'undefined') {
        abortTimer = window.setTimeout(() => controller.abort(), timeoutMs);
      }

      const res = await fetch(resolvedUrl, {
        method,
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: controller?.signal,
      });

      const contentType = String(res.headers.get('content-type') || '').toLowerCase();
      const rawText = await res.text().catch(() => '');
      const trimmedRaw = rawText.trim();
      const isHtmlResponse =
        contentType.includes('text/html') || /^<!doctype html|^<html/i.test(trimmedRaw);
      let data: Record<string, any> = {};
      if (!isHtmlResponse && trimmedRaw) {
        try {
          const parsed = JSON.parse(trimmedRaw);
          if (parsed && typeof parsed === 'object') {
            data = parsed;
          }
        } catch {
          data = {};
        }
      }
      const responseBodySnippet = trimmedRaw ? trimmedRaw.slice(0, 600) : undefined;

      // Catch static SPA catch-all HTML responses returned for unmounted /api/* routes (e.g. static Vercel deploy)
      if (isHtmlResponse && endpoint.startsWith('/api/')) {
        const missingErr = new Error(
          'Server is not reachable, please try again.'
        ) as RivoApiError;
        missingErr.status = res.ok ? 404 : res.status;
        missingErr.responseBody = responseBodySnippet;
        missingErr.channel = 'api';
        missingErr.isEndpointMissing = true;
        logDebugError({
          channel: 'api',
          url: resolvedUrl,
          method,
          status: missingErr.status,
          responseBody: responseBodySnippet,
          message: `API endpoint ${endpoint} returned HTML instead of JSON (check VITE_API_URL configuration).`,
        });
        throw missingErr;
      }

      if (!res.ok) {
        const hasServerErrorPayload = Boolean(
          (typeof data?.error === 'string' && data.error.trim()) ||
            (typeof data?.message === 'string' && data.message.trim())
        );
        const isEndpointMissing =
          res.status === 405 ||
          (res.status === 404 && (!hasServerErrorPayload || endpoint.startsWith('/api/auth/')));
        const errChannel: ErrorChannel = isEndpointMissing ? 'api' : baseChannel;
        const readableMsg = buildReadableHttpMessage(res.status, data, endpoint, isEndpointMissing);
        const err = new Error(readableMsg) as RivoApiError;
        err.status = res.status;
        err.data = data;
        err.responseBody = responseBodySnippet;
        err.channel = errChannel;
        err.isEndpointMissing = isEndpointMissing;
        err.isNotFound = res.status === 404 && !isEndpointMissing;

        if (
          res.status === 401 &&
          !options.skipSessionInvalidation &&
          (data?.code === 'SESSION_REPLACED' || data?.code === 'SESSION_EXPIRED')
        ) {
          sessionInvalidatedHandler?.({
            code: String(data.code),
            message: String(data.error || SESSION_REPLACED_MESSAGE),
          });
          throw err;
        }

        const isTransient = res.status === 429 || res.status === 502 || res.status === 503 || res.status >= 500;
        if (isTransient && attempt < maxRetries) {
          lastError = err;
          await new Promise((r) => window.setTimeout(r, getRetryDelayMs(res, attempt)));
          continue;
        }
        if (!(options.suppressDebugLogOn404 && err.isNotFound)) {
          logDebugError({
            channel: errChannel,
            url: resolvedUrl,
            method,
            status: res.status,
            responseBody: responseBodySnippet,
            message: isEndpointMissing
              ? `API endpoint unreachable (HTTP ${res.status}) for ${method} ${endpoint}`
              : readableMsg,
            stack: err.stack,
          });
        }
        throw err;
      }
      return data as T;
    } catch (err: any) {
      const isTimeout = err?.name === 'AbortError';
      const isNetworkFailure =
        isTimeout ||
        err instanceof TypeError ||
        /Failed to fetch|NetworkError|network/i.test(String(err?.message || ''));
      if (isNetworkFailure && attempt < maxRetries) {
        lastError = err;
        await new Promise((r) => window.setTimeout(r, getRetryDelayMs(null, attempt)));
        continue;
      }
      if (isNetworkFailure) {
        const netErr = new Error(
          isTimeout
            ? 'Request timed out. Please check your connection and retry.'
            : 'Network connection interrupted. Please check your internet and retry.'
        ) as RivoApiError;
        netErr.status = 0;
        netErr.channel = baseChannel;
        logDebugError({
          channel: baseChannel,
          url: endpoint,
          method,
          status: 0,
          message: netErr.message,
          stack: err?.stack || netErr.stack,
        });
        throw netErr;
      }
      if (typeof err?.status !== 'number') {
        logDebugError({
          channel: baseChannel,
          url: endpoint,
          method,
          status: null,
          message: String(err?.message || 'Unexpected request error'),
          stack: err?.stack,
        });
      }
      throw err;
    } finally {
      if (abortTimer !== null && typeof window !== 'undefined') {
        window.clearTimeout(abortTimer);
      }
    }
  }

  throw lastError || new Error('Request failed. Please retry.');
  };

  if (!canDedupeGet) {
    return runRequest();
  }
  const promise = runRequest().finally(() => {
    inFlightGetRequests.delete(dedupeKey);
  });
  inFlightGetRequests.set(dedupeKey, promise);
  return promise.then((data) => cloneApiValue(data));
}

type WsListener = (msg: any) => void;

export class RivoRealtimeClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<WsListener>();
  private reconnectTimer: number | null = null;
  private closedManually = false;
  private pendingQueue: Record<string, unknown>[] = [];
  private isAuthenticated = false;
  private activeRoomId: string | null = null;
  private activeGameSessionId: string | null = null;
  private reconnectAttempts = 0;
  private lastWsError: string | null = null;
  private lastWsUrl: string = '';

  getConnectionStatus(): {
    connected: boolean;
    authenticated: boolean;
    state: 'connected' | 'connecting' | 'disconnected';
    url: string;
    lastError: string | null;
    reconnectAttempts: number;
  } {
    const ready = this.ws?.readyState;
    const state =
      ready === WebSocket.OPEN && this.isAuthenticated
        ? 'connected'
        : ready === WebSocket.CONNECTING || (ready === WebSocket.OPEN && !this.isAuthenticated)
          ? 'connecting'
          : 'disconnected';
    return {
      connected: ready === WebSocket.OPEN && this.isAuthenticated,
      authenticated: this.isAuthenticated,
      state,
      url: this.lastWsUrl,
      lastError: this.lastWsError,
      reconnectAttempts: this.reconnectAttempts,
    };
  }

  connect() {
    if (!auth?.currentUser || !getActiveSessionId()) {
      return;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.closedManually = false;
    let url: string;
    try {
      url = resolveWebSocketUrl();
    } catch (err: any) {
      this.lastWsError = err?.message || 'WebSocket URL configuration error';
      logDebugError({
        channel: 'config',
        screen: 'Realtime WebSocket',
        url: '/ws',
        status: 0,
        message: this.lastWsError || 'Invalid WebSocket URL',
      });
      return;
    }
    this.lastWsUrl = url;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = async () => {
      this.lastWsError = null;
      await this.sendAuthFrame(ws);
    };

    ws.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data);
        if (parsed.type === 'auth:session_invalidated') {
          this.closedManually = true;
          this.isAuthenticated = false;
          sessionInvalidatedHandler?.({
            code: String(parsed.code || 'SESSION_REPLACED'),
            message: String(parsed.message || SESSION_REPLACED_MESSAGE),
          });
        } else if (parsed.type === 'auth:ok') {
          this.isAuthenticated = true;
          this.reconnectAttempts = 0;
          if (this.activeRoomId) {
            this.sendRaw({ type: 'room:subscribe', roomId: this.activeRoomId });
          }
          if (this.activeGameSessionId) {
            this.sendRaw({ type: 'game:subscribe', sessionId: this.activeGameSessionId });
          }
          while (this.pendingQueue.length > 0) {
            const next = this.pendingQueue.shift()!;
            this.sendRaw(next);
          }
        }
        for (const fn of this.listeners) {
          fn(parsed);
        }
      } catch {
        // Ignore non-JSON frames
      }
    };

    ws.onclose = (ev) => {
      this.isAuthenticated = false;
      this.ws = null;
      if (ev.code === 4001) {
        this.closedManually = true;
        this.lastWsError = 'Session invalidated on server (code 4001)';
        return;
      }
      if (!this.closedManually) {
        this.lastWsError = `WebSocket closed (code ${ev.code || 1006})`;
        const baseDelay = Math.min(30_000, 1800 * Math.pow(2, Math.min(this.reconnectAttempts, 4)));
        const jitter = Math.floor(Math.random() * 900);
        this.reconnectAttempts += 1;
        this.reconnectTimer = window.setTimeout(() => this.connect(), baseDelay + jitter);
      }
    };

    ws.onerror = () => {
      this.lastWsError = `WebSocket transport error (${url})`;
    };
  }

  private async sendAuthFrame(ws: WebSocket) {
    const user = auth.currentUser;
    const sessId = getActiveSessionId();
    if (!user || !sessId || ws.readyState !== WebSocket.OPEN) return;
    try {
      const token = await user.getIdToken();
      ws.send(
        JSON.stringify({
          type: 'auth',
          token,
          sessionId: sessId,
          deviceToken: getStoredDeviceToken(),
        })
      );
    } catch {
      // Retry on reconnect
    }
  }

  /** Re-sends WS auth frame when this same browser rotates sessionId (e.g. "Sign out other devices"). */
  resyncSessionAuth() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      void this.sendAuthFrame(this.ws);
    }
  }

  disconnect() {
    this.closedManually = true;
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
    this.isAuthenticated = false;
  }

  subscribe(fn: WsListener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  subscribeRoom(roomId: string) {
    this.activeRoomId = roomId;
    this.send({ type: 'room:subscribe', roomId });
  }

  unsubscribeRoom() {
    this.activeRoomId = null;
    this.send({ type: 'room:unsubscribe' });
  }

  subscribeGame(sessionId: string) {
    this.activeGameSessionId = sessionId;
    this.send({ type: 'game:subscribe', sessionId });
  }

  unsubscribeGame() {
    this.activeGameSessionId = null;
    this.send({ type: 'game:unsubscribe' });
  }

  send(payload: Record<string, unknown>) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.isAuthenticated) {
      this.pendingQueue.push(payload);
      if (this.pendingQueue.length > 40) this.pendingQueue.shift();
      this.connect();
      return;
    }
    this.sendRaw(payload);
  }

  private sendRaw(payload: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }
}

export const rivoSocket = new RivoRealtimeClient();
