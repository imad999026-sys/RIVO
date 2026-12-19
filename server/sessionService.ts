import crypto from 'crypto';
import {
  AUTH_SESSION_CONFIG,
  SESSION_BLOCKED_MESSAGE,
  SESSION_EXPIRED_MESSAGE,
  SESSION_REPLACED_MESSAGE,
  type SingleDeviceLoginPolicy,
} from '../src/config/authSessionConfig.ts';
import type { AdminRole } from '../src/types/rivo.ts';
import {
  appendAuditLog,
  getStore,
  persistStore,
  type UserActiveSessionRecord,
} from './store.ts';
import { isServerlessRuntime } from './runtimePaths.ts';
import {
  deleteUserSessionPg,
  getUserSessionPg,
  isPostgresConnected,
  upsertUserSessionPg,
} from './postgresRepo.ts';

function syncSessionUpsertToPg(record: UserActiveSessionRecord): void {
  if (!isPostgresConnected()) return;
  void upsertUserSessionPg(record).catch(() => {
    // Keep local session active if transient PG write-through error occurs
  });
}

function syncSessionDeleteToPg(uid: string, expectedSessionId?: string | null): void {
  if (!isPostgresConnected()) return;
  void deleteUserSessionPg(uid, expectedSessionId).catch(() => {
    // ignore transient PG delete failure
  });
}

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const envSecret = process.env.SESSION_SIGNING_SECRET?.trim();
  return envSecret && envSecret.length >= 16 ? envSecret : EPHEMERAL_SESSION_SECRET;
}

function issueSignedSessionId(uid: string, issuedAtMs: number): string {
  const rand = crypto.randomBytes(12).toString('hex');
  const uidHash = crypto.createHash('sha256').update(uid).digest('hex').slice(0, 8);
  const issuedSec = Math.floor(issuedAtMs / 1000).toString(36);
  const payload = `sess_${rand}.${uidHash}.${issuedSec}`;
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`rivo_sess_v1:${payload}:${uid}`)
    .digest('hex')
    .slice(0, 16);
  return `${payload}.${sig}`;
}

function verifySignedSessionIdForUid(
  sessionId: string,
  uid: string,
  nowMs: number
): { issuedAtMs: number } | null {
  const trimmed = sessionId.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 4 || !parts[0].startsWith('sess_')) return null;
  const [randPart, uidHash, issuedSecStr, sigHex] = parts;
  if (!/^[a-f0-9]{8}$/i.test(uidHash) || !/^[a-f0-9]{16}$/i.test(sigHex)) return null;
  const expectedUidHash = crypto.createHash('sha256').update(uid).digest('hex').slice(0, 8);
  if (uidHash !== expectedUidHash) return null;
  const issuedSec = parseInt(issuedSecStr, 36);
  if (!Number.isFinite(issuedSec) || issuedSec <= 0) return null;
  const issuedAtMs = issuedSec * 1000;
  if (nowMs - issuedAtMs > AUTH_SESSION_CONFIG.sessionInactivityTtlMs) return null;
  const payload = `${randPart}.${uidHash}.${issuedSecStr}`;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`rivo_sess_v1:${payload}:${uid}`)
    .digest('hex')
    .slice(0, 16);
  try {
    const a = Buffer.from(sigHex, 'hex');
    const b = Buffer.from(expectedSig, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return { issuedAtMs };
  } catch {
    return null;
  }
}

const DEVICE_TOKEN_PREFIX = 'rivo_dev_v1';

function signDeviceIdRaw(deviceId: string): string {
  return crypto
    .createHmac('sha256', getSigningSecret())
    .update(`${DEVICE_TOKEN_PREFIX}:${deviceId}`)
    .digest('hex');
}

export function verifySignedDeviceToken(token?: string | null): string | null {
  if (!token || typeof token !== 'string') return null;
  const trimmed = token.trim();
  if (trimmed.length < 24 || trimmed.length > 256) return null;
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== DEVICE_TOKEN_PREFIX) return null;
  const [, deviceId, sigHex] = parts;
  if (!/^[a-f0-9]{16,64}$/i.test(deviceId) || !/^[a-f0-9]{64}$/i.test(sigHex)) {
    return null;
  }
  const expected = signDeviceIdRaw(deviceId);
  try {
    const a = Buffer.from(sigHex, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    return deviceId;
  } catch {
    return null;
  }
}

export function issueSignedDeviceToken(existingToken?: string | null): {
  deviceId: string;
  signedDeviceToken: string;
  reused: boolean;
} {
  const verifiedId = verifySignedDeviceToken(existingToken);
  if (verifiedId) {
    return {
      deviceId: verifiedId,
      signedDeviceToken: `${DEVICE_TOKEN_PREFIX}.${verifiedId}.${signDeviceIdRaw(verifiedId)}`,
      reused: true,
    };
  }
  const freshId = crypto.randomBytes(16).toString('hex');
  return {
    deviceId: freshId,
    signedDeviceToken: `${DEVICE_TOKEN_PREFIX}.${freshId}.${signDeviceIdRaw(freshId)}`,
    reused: false,
  };
}

export function parseDeviceInfoFromUserAgent(rawUa?: string | null): {
  deviceModel: string;
  browser: string;
  deviceLabel: string;
  isMobile: boolean;
} {
  const ua = String(rawUa || '').slice(0, 512);
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);

  let deviceModel = 'Desktop';
  if (/iPhone/i.test(ua)) {
    deviceModel = 'iPhone';
  } else if (/iPad/i.test(ua)) {
    deviceModel = 'iPad';
  } else if (/Android/i.test(ua)) {
    const modelMatch = ua.match(/Android\s[\d.]+;\s*([^;)]+?)(?:\s+Build\/|[;)])/i);
    const cleaned = modelMatch?.[1]?.trim();
    deviceModel =
      cleaned && cleaned.length >= 2 && cleaned.length <= 36 && !/^K$/i.test(cleaned)
        ? `Android (${cleaned})`
        : 'Android Phone';
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    deviceModel = 'Mac';
  } else if (/Windows NT/i.test(ua)) {
    deviceModel = 'Windows PC';
  } else if (/CrOS/i.test(ua)) {
    deviceModel = 'Chromebook';
  } else if (/Linux/i.test(ua)) {
    deviceModel = 'Linux';
  }

  let browser = 'Web Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Chrome\/|CriOS\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  return {
    deviceModel,
    browser,
    deviceLabel: `${deviceModel} · ${browser}`,
    isMobile,
  };
}

const regionDisplayNames = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {
    return null;
  }
})();

export function resolveApproxCountryFromHeaders(
  headers: Record<string, string | string[] | undefined>,
  ip?: string | null
): string {
  const candidateKeys = [
    'cf-ipcountry',
    'x-appengine-country',
    'x-vercel-ip-country',
    'x-country-code',
    'x-geo-country',
    'cloudfront-viewer-country',
  ];
  for (const key of candidateKeys) {
    const raw = headers[key];
    const code = (Array.isArray(raw) ? raw[0] : raw || '').trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'ZZ' && code !== 'T1') {
      try {
        const name = regionDisplayNames?.of(code);
        if (name) return name;
      } catch {
        // Fallback to code
      }
      return code;
    }
  }
  const cleanIp = String(ip || '').trim();
  if (
    cleanIp === '127.0.0.1' ||
    cleanIp === '::1' ||
    cleanIp.startsWith('::ffff:127.') ||
    cleanIp.startsWith('10.') ||
    cleanIp.startsWith('192.168.')
  ) {
    return 'Local network';
  }
  return 'Approximate location unavailable';
}

export function hashIpForAudit(ip?: string | null): string {
  const clean = String(ip || 'unknown').trim().slice(0, 128);
  return crypto
    .createHmac('sha256', getSigningSecret())
    .update(`ip:${clean}`)
    .digest('hex')
    .slice(0, 16);
}

// ============================================================================
// AUTHORITATIVE SINGLE-DEVICE SESSION MANAGER
// ============================================================================
function ensureSessionsMap(): Record<string, UserActiveSessionRecord> {
  const store = getStore();
  if (!store.userSessions || typeof store.userSessions !== 'object') {
    store.userSessions = {};
  }
  return store.userSessions;
}

function maskSessionId(sessionId?: string | null): string {
  if (!sessionId) return '';
  return sessionId.length > 10 ? `${sessionId.slice(0, 6)}...${sessionId.slice(-4)}` : sessionId;
}

function writeSessionAudit(params: {
  uid: string;
  email: string;
  adminRole?: AdminRole | null;
  action: string;
  details: Record<string, unknown>;
}) {
  appendAuditLog({
    actorUid: params.uid,
    actorEmail: params.email || params.uid,
    actorRole: (params.adminRole || 'MODERATOR') as AdminRole,
    action: params.action,
    targetType: 'AUTH_SESSION',
    targetId: params.uid,
    details: params.details,
  });
}

export class SessionPolicyError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface RegisterSessionResult {
  session: UserActiveSessionRecord;
  signedDeviceToken: string;
  reusedSameDevice: boolean;
  displacedSessionId: string | null;
  displacedDeviceLabel: string | null;
}

/**
 * Registers or joins the single authoritative session for a user.
 * MUST be invoked inside `withStoreLock` so simultaneous logins serialize cleanly
 * and the later server timestamp deterministically wins.
 *
 * Applies identically to regular users AND admin accounts (no bypass).
 */
export function registerUserSession(params: {
  uid: string;
  email: string;
  adminRole?: AdminRole | null;
  signedDeviceToken?: string | null;
  userAgent?: string | null;
  ip?: string | null;
  headers?: Record<string, string | string[] | undefined>;
  tokenIatSec?: number;
  policyOverride?: SingleDeviceLoginPolicy;
  nowMs?: number;
}): RegisterSessionResult {
  const nowMs = typeof params.nowMs === 'number' ? params.nowMs : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const sessions = ensureSessionsMap();
  const existing = sessions[params.uid] || null;

  const { deviceId, signedDeviceToken } = issueSignedDeviceToken(params.signedDeviceToken);
  const uaInfo = parseDeviceInfoFromUserAgent(params.userAgent);
  const country = resolveApproxCountryFromHeaders(params.headers || {}, params.ip);
  const ipHash = hashIpForAudit(params.ip);
  const policy: SingleDeviceLoginPolicy = params.policyOverride || AUTH_SESSION_CONFIG.loginPolicy;

  const existingIsExpired = Boolean(
    existing && nowMs - existing.lastActiveAtMs > AUTH_SESSION_CONFIG.sessionInactivityTtlMs
  );

  // Case 1: Same verified device (e.g. second tab in same browser or page reload) -> share active session!
  if (existing && !existingIsExpired && existing.activeDeviceId === deviceId) {
    existing.deviceLabel = uaInfo.deviceLabel;
    existing.deviceModel = uaInfo.deviceModel;
    existing.browser = uaInfo.browser;
    existing.isMobile = uaInfo.isMobile;
    existing.country = country;
    existing.ipHash = ipHash;
    existing.lastActiveAtMs = nowMs;
    existing.updatedAt = nowIso;
    persistStore();
    syncSessionUpsertToPg(existing);
    return {
      session: existing,
      signedDeviceToken,
      reusedSameDevice: true,
      displacedSessionId: null,
      displacedDeviceLabel: null,
    };
  }

  // Case 2: Different device while an active (non-expired) session already exists
  if (existing && !existingIsExpired && existing.activeDeviceId !== deviceId) {
    if (policy === 'block_new') {
      writeSessionAudit({
        uid: params.uid,
        email: params.email,
        adminRole: params.adminRole,
        action: 'AUTH_SESSION_LOGIN_BLOCKED',
        details: {
          policy,
          activeDevice: existing.deviceLabel,
          attemptedDevice: uaInfo.deviceLabel,
          attemptedCountry: country,
          ipHash,
        },
      });
      throw new SessionPolicyError(SESSION_BLOCKED_MESSAGE, 409, 'SESSION_ACTIVE_ELSEWHERE');
    }

    // latest_wins: strictly monotonic issuedAtMs ensures deterministic winner on simultaneous logins
    const nextIssuedAtMs = Math.max(nowMs, existing.issuedAtMs + 1);
    const nextSessionId = issueSignedSessionId(params.uid, nextIssuedAtMs);
    const prevSessionId = existing.activeSessionId;
    const prevDeviceLabel = existing.deviceLabel;
    const nextMinTokenIatSec = Math.max(
      existing.revokedBeforeTokenIatSec || 0,
      typeof params.tokenIatSec === 'number' ? params.tokenIatSec : Math.floor(nowMs / 1000)
    );

    const record: UserActiveSessionRecord = {
      uid: params.uid,
      activeSessionId: nextSessionId,
      activeDeviceId: deviceId,
      deviceLabel: uaInfo.deviceLabel,
      deviceModel: uaInfo.deviceModel,
      browser: uaInfo.browser,
      isMobile: uaInfo.isMobile,
      country,
      ipHash,
      issuedAtMs: nextIssuedAtMs,
      lastActiveAtMs: nextIssuedAtMs,
      revokedBeforeTokenIatSec: nextMinTokenIatSec,
      updatedAt: nowIso,
    };
    sessions[params.uid] = record;

    writeSessionAudit({
      uid: params.uid,
      email: params.email,
      adminRole: params.adminRole,
      action: 'AUTH_SESSION_TAKEOVER',
      details: {
        policy,
        previousDevice: prevDeviceLabel,
        previousSession: maskSessionId(prevSessionId),
        newDevice: record.deviceLabel,
        newSession: maskSessionId(record.activeSessionId),
        country,
        ipHash,
      },
    });
    persistStore();
    syncSessionUpsertToPg(record);

    return {
      session: record,
      signedDeviceToken,
      reusedSameDevice: false,
      displacedSessionId: prevSessionId,
      displacedDeviceLabel: prevDeviceLabel,
    };
  }

  // Case 3: Fresh login (no prior session, or prior session expired after 30 days of inactivity)
  const freshSessionId = issueSignedSessionId(params.uid, nowMs);
  const record: UserActiveSessionRecord = {
    uid: params.uid,
    activeSessionId: freshSessionId,
    activeDeviceId: deviceId,
    deviceLabel: uaInfo.deviceLabel,
    deviceModel: uaInfo.deviceModel,
    browser: uaInfo.browser,
    isMobile: uaInfo.isMobile,
    country,
    ipHash,
    issuedAtMs: nowMs,
    lastActiveAtMs: nowMs,
    revokedBeforeTokenIatSec: existing?.revokedBeforeTokenIatSec || 0,
    updatedAt: nowIso,
  };
  sessions[params.uid] = record;

  writeSessionAudit({
    uid: params.uid,
    email: params.email,
    adminRole: params.adminRole,
    action: existingIsExpired ? 'AUTH_SESSION_EXPIRED_RELOGIN' : 'AUTH_SESSION_LOGIN',
    details: {
      device: record.deviceLabel,
      session: maskSessionId(record.activeSessionId),
      country,
      ipHash,
    },
  });
  persistStore();
  syncSessionUpsertToPg(record);

  return {
    session: record,
    signedDeviceToken,
    reusedSameDevice: false,
    displacedSessionId: null,
    displacedDeviceLabel: null,
  };
}

const lastSessionPersistAt = new Map<string, number>();

export function validateActiveSession(params: {
  uid: string;
  sessionId?: string | null;
  tokenIatSec?: number;
  nowMs?: number;
}):
  | { ok: true; session: UserActiveSessionRecord }
  | { ok: false; code: 'SESSION_REPLACED' | 'SESSION_EXPIRED' | 'SESSION_REQUIRED'; message: string } {
  const nowMs = typeof params.nowMs === 'number' ? params.nowMs : Date.now();
  const sessions = ensureSessionsMap();
  const record = sessions[params.uid];

  if (!record) {
    const providedSessionId = typeof params.sessionId === 'string' ? params.sessionId.trim() : '';
    if (isServerlessRuntime() && providedSessionId) {
      const verified = verifySignedSessionIdForUid(providedSessionId, params.uid, nowMs);
      if (verified) {
        const rehydrated: UserActiveSessionRecord = {
          uid: params.uid,
          activeSessionId: providedSessionId,
          activeDeviceId: 'serverless_rehydrated',
          deviceLabel: 'Web Browser',
          deviceModel: 'Web',
          browser: 'Web Browser',
          isMobile: false,
          country: 'Unknown',
          ipHash: '',
          issuedAtMs: verified.issuedAtMs,
          lastActiveAtMs: nowMs,
          revokedBeforeTokenIatSec: 0,
          updatedAt: new Date(nowMs).toISOString(),
        };
        sessions[params.uid] = rehydrated;
        return { ok: true, session: rehydrated };
      }
    }
    return {
      ok: false,
      code: 'SESSION_REQUIRED',
      message: 'Please sign in again to continue.',
    };
  }

  if (nowMs - record.lastActiveAtMs > AUTH_SESSION_CONFIG.sessionInactivityTtlMs) {
    delete sessions[params.uid];
    persistStore();
    syncSessionDeleteToPg(params.uid);
    return {
      ok: false,
      code: 'SESSION_EXPIRED',
      message: SESSION_EXPIRED_MESSAGE,
    };
  }

  const providedSessionId = typeof params.sessionId === 'string' ? params.sessionId.trim() : '';
  if (!providedSessionId || providedSessionId !== record.activeSessionId) {
    return {
      ok: false,
      code: 'SESSION_REPLACED',
      message: SESSION_REPLACED_MESSAGE,
    };
  }

  if (
    typeof params.tokenIatSec === 'number' &&
    record.revokedBeforeTokenIatSec > 0 &&
    params.tokenIatSec < record.revokedBeforeTokenIatSec
  ) {
    return {
      ok: false,
      code: 'SESSION_REPLACED',
      message: SESSION_REPLACED_MESSAGE,
    };
  }

  record.lastActiveAtMs = nowMs;
  const lastSaved = lastSessionPersistAt.get(params.uid) || 0;
  if (nowMs - lastSaved >= 60_000) {
    record.updatedAt = new Date(nowMs).toISOString();
    lastSessionPersistAt.set(params.uid, nowMs);
    persistStore();
    syncSessionUpsertToPg(record);
  }

  return { ok: true, session: record };
}

/**
 * Rotates the user's active session ID on their current device and invalidates all other
 * sessions/tokens (used by "Sign out other devices" AND password change).
 */
export function rotateSessionSignOutOthers(params: {
  uid: string;
  email: string;
  adminRole?: AdminRole | null;
  signedDeviceToken?: string | null;
  userAgent?: string | null;
  ip?: string | null;
  headers?: Record<string, string | string[] | undefined>;
  tokenIatSec?: number;
  reason?: 'SIGN_OUT_OTHERS';
  nowMs?: number;
}): {
  session: UserActiveSessionRecord;
  signedDeviceToken: string;
  previousSessionId: string | null;
} {
  const nowMs = typeof params.nowMs === 'number' ? params.nowMs : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const sessions = ensureSessionsMap();
  const existing = sessions[params.uid] || null;
  const { deviceId, signedDeviceToken } = issueSignedDeviceToken(params.signedDeviceToken);
  const uaInfo = parseDeviceInfoFromUserAgent(params.userAgent);
  const country = resolveApproxCountryFromHeaders(params.headers || {}, params.ip);
  const ipHash = hashIpForAudit(params.ip);

  const nextSessionId = issueSignedSessionId(params.uid, nowMs);
  const prevSessionId = existing?.activeSessionId || null;
  const nextMinTokenIatSec = Math.max(
    existing?.revokedBeforeTokenIatSec || 0,
    typeof params.tokenIatSec === 'number' ? params.tokenIatSec : Math.floor(nowMs / 1000)
  );

  const record: UserActiveSessionRecord = {
    uid: params.uid,
    activeSessionId: nextSessionId,
    activeDeviceId: deviceId,
    deviceLabel: uaInfo.deviceLabel,
    deviceModel: uaInfo.deviceModel,
    browser: uaInfo.browser,
    isMobile: uaInfo.isMobile,
    country,
    ipHash,
    issuedAtMs: Math.max(nowMs, (existing?.issuedAtMs || 0) + 1),
    lastActiveAtMs: nowMs,
    revokedBeforeTokenIatSec: nextMinTokenIatSec,
    updatedAt: nowIso,
  };
  sessions[params.uid] = record;

  writeSessionAudit({
    uid: params.uid,
    email: params.email,
    adminRole: params.adminRole,
    action: 'AUTH_SIGN_OUT_OTHERS',
    details: {
      reason: params.reason || 'SIGN_OUT_OTHERS',
      previousSession: maskSessionId(prevSessionId),
      newSession: maskSessionId(nextSessionId),
      device: record.deviceLabel,
      country,
      ipHash,
    },
  });
  persistStore();
  syncSessionUpsertToPg(record);

  return {
    session: record,
    signedDeviceToken,
    previousSessionId: prevSessionId,
  };
}

/**
 * Clears the active session record on explicit sign-out ONLY if the caller owns the active session
 * (prevents a displaced older device from accidentally wiping the newer device's session).
 */
export function clearUserSessionOnLogout(params: {
  uid: string;
  email: string;
  adminRole?: AdminRole | null;
  sessionId?: string | null;
}): boolean {
  const sessions = ensureSessionsMap();
  const existing = sessions[params.uid];
  if (!existing) return false;
  if (params.sessionId && existing.activeSessionId !== params.sessionId.trim()) {
    return false;
  }
  const prevDevice = existing.deviceLabel;
  delete sessions[params.uid];
  writeSessionAudit({
    uid: params.uid,
    email: params.email,
    adminRole: params.adminRole,
    action: 'AUTH_SESSION_LOGOUT',
    details: { device: prevDevice },
  });
  persistStore();
  syncSessionDeleteToPg(params.uid, params.sessionId);
  return true;
}

export function getCurrentSessionSummary(uid: string) {
  const sessions = ensureSessionsMap();
  const record = sessions[uid];
  if (!record) return null;
  return {
    deviceLabel: record.deviceLabel,
    deviceModel: record.deviceModel,
    browser: record.browser,
    isMobile: record.isMobile,
    country: record.country,
    issuedAtMs: record.issuedAtMs,
    lastActiveAtMs: record.lastActiveAtMs,
    loginPolicy: AUTH_SESSION_CONFIG.loginPolicy,
    inactivityTimeoutDays: Math.round(AUTH_SESSION_CONFIG.sessionInactivityTtlMs / 86_400_000),
  };
}

/**
 * Authoritative async session helpers that persist and read directly from PostgreSQL
 * `rivo_user_sessions` when connected (required for multi-instance Render deployments).
 */
export async function validateActiveSessionAsync(params: {
  uid: string;
  sessionId?: string | null;
  tokenIatSec?: number;
  nowMs?: number;
}): Promise<
  | { ok: true; session: UserActiveSessionRecord; backend: 'postgres' | 'local-json' }
  | { ok: false; code: 'SESSION_REPLACED' | 'SESSION_EXPIRED' | 'SESSION_REQUIRED'; message: string; backend: 'postgres' | 'local-json' }
> {
  if (!isPostgresConnected()) {
    const localRes = validateActiveSession(params);
    return { ...localRes, backend: 'local-json' };
  }
  const nowMs = typeof params.nowMs === 'number' ? params.nowMs : Date.now();
  const record = await getUserSessionPg(params.uid);
  if (!record) {
    return {
      ok: false,
      code: 'SESSION_REQUIRED',
      message: 'Please sign in again to continue.',
      backend: 'postgres',
    };
  }
  if (nowMs - record.lastActiveAtMs > AUTH_SESSION_CONFIG.sessionInactivityTtlMs) {
    await deleteUserSessionPg(params.uid, record.activeSessionId);
    delete ensureSessionsMap()[params.uid];
    return {
      ok: false,
      code: 'SESSION_EXPIRED',
      message: SESSION_EXPIRED_MESSAGE,
      backend: 'postgres',
    };
  }
  const providedSessionId = typeof params.sessionId === 'string' ? params.sessionId.trim() : '';
  if (!providedSessionId || providedSessionId !== record.activeSessionId) {
    return {
      ok: false,
      code: 'SESSION_REPLACED',
      message: SESSION_REPLACED_MESSAGE,
      backend: 'postgres',
    };
  }
  if (
    typeof params.tokenIatSec === 'number' &&
    record.revokedBeforeTokenIatSec > 0 &&
    params.tokenIatSec < record.revokedBeforeTokenIatSec
  ) {
    return {
      ok: false,
      code: 'SESSION_REPLACED',
      message: SESSION_REPLACED_MESSAGE,
      backend: 'postgres',
    };
  }
  record.lastActiveAtMs = nowMs;
  const sessions = ensureSessionsMap();
  sessions[params.uid] = record;
  const lastSaved = lastSessionPersistAt.get(params.uid) || 0;
  if (nowMs - lastSaved >= 60_000) {
    record.updatedAt = new Date(nowMs).toISOString();
    lastSessionPersistAt.set(params.uid, nowMs);
    await upsertUserSessionPg(record);
  }
  return { ok: true, session: record, backend: 'postgres' };
}

export async function registerUserSessionAsync(
  params: Parameters<typeof registerUserSession>[0]
): Promise<RegisterSessionResult & { backend: 'postgres' | 'local-json' }> {
  if (isPostgresConnected()) {
    const existingPg = await getUserSessionPg(params.uid);
    if (existingPg) {
      ensureSessionsMap()[params.uid] = existingPg;
    }
  }
  const res = registerUserSession(params);
  if (isPostgresConnected()) {
    await upsertUserSessionPg(res.session);
    return { ...res, backend: 'postgres' };
  }
  return { ...res, backend: 'local-json' };
}

export async function rotateSessionSignOutOthersAsync(
  params: Parameters<typeof rotateSessionSignOutOthers>[0]
): Promise<ReturnType<typeof rotateSessionSignOutOthers> & { backend: 'postgres' | 'local-json' }> {
  const res = rotateSessionSignOutOthers(params);
  if (isPostgresConnected()) {
    await upsertUserSessionPg(res.session);
    return { ...res, backend: 'postgres' };
  }
  return { ...res, backend: 'local-json' };
}

export async function clearUserSessionOnLogoutAsync(
  params: Parameters<typeof clearUserSessionOnLogout>[0]
): Promise<{ cleared: boolean; backend: 'postgres' | 'local-json' }> {
  if (isPostgresConnected()) {
    const pgDeleted = await deleteUserSessionPg(params.uid, params.sessionId);
    const localCleared = clearUserSessionOnLogout(params);
    return { cleared: pgDeleted || localCleared, backend: 'postgres' };
  }
  return { cleared: clearUserSessionOnLogout(params), backend: 'local-json' };
}
