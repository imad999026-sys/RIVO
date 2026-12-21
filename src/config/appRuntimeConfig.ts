import firebaseAppletConfig from '../../firebase-applet-config.json';
import { logDebugError } from '../lib/debugLog';

export const APP_BUILD_VERSION = '1.2.0-20261213';

export type AppEnvironmentName = 'production' | 'preview' | 'development';

export interface ResolvedFirebaseRuntimeConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
  measurementId: string;
}

export interface RuntimeConfigValidationResult {
  ok: boolean;
  missingVars: string[];
  config: ResolvedFirebaseRuntimeConfig;
  apiBaseUrl: string;
  wsBaseUrl: string;
  environmentName: AppEnvironmentName;
}

function readEnvString(key: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
    const raw = env?.[key];
    return typeof raw === 'string' ? raw.trim() : '';
  } catch {
    return '';
  }
}

export function detectEnvironmentName(): AppEnvironmentName {
  const explicit = readEnvString('VITE_APP_ENV').toLowerCase();
  if (explicit === 'production' || explicit === 'preview' || explicit === 'development') {
    return explicit;
  }
  const isProd = (() => {
    try {
      return Boolean((import.meta as unknown as { env?: { PROD?: boolean } })?.env?.PROD);
    } catch {
      return false;
    }
  })();
  if (!isProd) return 'development';
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (host.includes('localhost') || host === '127.0.0.1') return 'development';
    if (host.includes('-git-') || host.startsWith('ais-dev-')) return 'preview';
  }
  return 'production';
}

export const RIVO_PRODUCTION_FRONTEND_ORIGIN = 'https://rivo-app-r7bg.onrender.com';
export const RIVO_PRODUCTION_BACKEND_ORIGIN = 'https://rivo-1-gs24.onrender.com';

export function normalizeAndValidateApiBaseUrl(
  rawValue: string,
  options?: {
    isProductionRuntime?: boolean;
    frontendOrigin?: string;
  }
): string {
  const trimmed = String(rawValue || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      `Invalid VITE_API_URL "${trimmed}". Expected an absolute backend origin such as ${RIVO_PRODUCTION_BACKEND_ORIGIN}.`
    );
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(
      `Invalid VITE_API_URL protocol "${parsed.protocol}". Expected https:// (or http:// for local development).`
    );
  }

  if (parsed.username || parsed.password) {
    throw new Error('VITE_API_URL must not contain embedded credentials.');
  }

  if ((parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) {
    throw new Error(
      `VITE_API_URL must be an origin without path, query, or hash (got "${trimmed}").`
    );
  }

  const normalizedOrigin = parsed.origin.toLowerCase();
  const forbiddenOrigins = new Set([RIVO_PRODUCTION_FRONTEND_ORIGIN]);
  if (options?.frontendOrigin) {
    try {
      forbiddenOrigins.add(new URL(options.frontendOrigin).origin.toLowerCase());
    } catch {
      // ignore unparseable override
    }
  }

  if (forbiddenOrigins.has(normalizedOrigin)) {
    throw new Error(
      `VITE_API_URL must point to the backend API (${RIVO_PRODUCTION_BACKEND_ORIGIN}), not the frontend origin (${parsed.origin}).`
    );
  }

  const isLoopback =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '::1';

  if (options?.isProductionRuntime && parsed.protocol !== 'https:' && !isLoopback) {
    throw new Error(`VITE_API_URL must use https:// in production (got "${parsed.origin}").`);
  }

  return parsed.origin;
}

export function getApiBaseUrl(override?: string): string {
  const raw = typeof override === 'string' ? override : readEnvString('VITE_API_URL');
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const envName = detectEnvironmentName();
  const browserOrigin =
    typeof window !== 'undefined' && envName === 'production'
      ? window.location.origin
      : undefined;
  return normalizeAndValidateApiBaseUrl(trimmed, {
    isProductionRuntime: envName === 'production',
    frontendOrigin: browserOrigin,
  });
}

export function getWsBaseUrl(): string {
  const configured = readEnvString('VITE_WS_URL').replace(/\/+$/, '');
  return configured;
}

export function resolveRuntimeConfig(
  overrides?: Partial<Record<string, string>>
): RuntimeConfigValidationResult {
  const pick = (envKey: string, fallback: unknown): string => {
    if (overrides && typeof overrides[envKey] === 'string') {
      return overrides[envKey]!.trim();
    }
    const fromEnv = readEnvString(envKey);
    if (fromEnv) return fromEnv;
    return typeof fallback === 'string' ? fallback.trim() : '';
  };

  const config: ResolvedFirebaseRuntimeConfig = {
    apiKey: pick('VITE_FIREBASE_API_KEY', firebaseAppletConfig?.apiKey),
    authDomain: pick('VITE_FIREBASE_AUTH_DOMAIN', firebaseAppletConfig?.authDomain),
    projectId: pick('VITE_FIREBASE_PROJECT_ID', firebaseAppletConfig?.projectId),
    appId: pick('VITE_FIREBASE_APP_ID', firebaseAppletConfig?.appId),
    firestoreDatabaseId: pick(
      'VITE_FIREBASE_FIRESTORE_DB_ID',
      firebaseAppletConfig?.firestoreDatabaseId
    ),
    storageBucket: pick('VITE_FIREBASE_STORAGE_BUCKET', firebaseAppletConfig?.storageBucket),
    messagingSenderId: pick(
      'VITE_FIREBASE_MESSAGING_SENDER_ID',
      firebaseAppletConfig?.messagingSenderId
    ),
    measurementId: pick('VITE_FIREBASE_MEASUREMENT_ID', firebaseAppletConfig?.measurementId),
  };

  const requiredFields: Array<{ envName: string; value: string }> = [
    { envName: 'VITE_FIREBASE_API_KEY', value: config.apiKey },
    { envName: 'VITE_FIREBASE_AUTH_DOMAIN', value: config.authDomain },
    { envName: 'VITE_FIREBASE_PROJECT_ID', value: config.projectId },
    { envName: 'VITE_FIREBASE_APP_ID', value: config.appId },
    { envName: 'VITE_FIREBASE_FIRESTORE_DB_ID', value: config.firestoreDatabaseId },
  ];

  const missingVars = requiredFields
    .filter((f) => !f.value || /^MY_|^PLACEHOLDER|^remixed-project-id$/i.test(f.value))
    .map((f) => f.envName);

  const environmentName = detectEnvironmentName();
  let apiBaseUrl = '';
  try {
    apiBaseUrl = getApiBaseUrl(
      overrides && typeof overrides.VITE_API_URL === 'string'
        ? overrides.VITE_API_URL
        : undefined
    );
  } catch (err: any) {
    logDebugError({
      channel: 'config',
      screen: 'App Config',
      message: err?.message || 'Invalid VITE_API_URL configuration.',
    });
  }

  if (environmentName === 'production' && !apiBaseUrl) {
    logDebugError({
      channel: 'config',
      screen: 'App Config',
      message: `VITE_API_URL is missing or invalid in production (expected ${RIVO_PRODUCTION_BACKEND_ORIGIN}). Refusing to fall back to the frontend origin.`,
    });
  }

  const result: RuntimeConfigValidationResult = {
    ok: missingVars.length === 0,
    missingVars,
    config,
    apiBaseUrl,
    wsBaseUrl: getWsBaseUrl(),
    environmentName,
  };

  if (!result.ok) {
    logDebugError({
      channel: 'config',
      screen: 'App Config',
      message: `Missing required environment variable(s): ${missingVars.join(', ')}`,
    });
  }

  return result;
}

export const APP_RUNTIME_CONFIG = resolveRuntimeConfig();
