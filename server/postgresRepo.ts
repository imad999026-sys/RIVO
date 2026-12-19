/**
 * Real PostgreSQL Connection Pool & Repository Adapter for RIVO.
 *
 * Design guarantees:
 * - Parameterized SQL queries exclusively ($1, $2, ...); zero string interpolation.
 * - Dynamic import('pg') so preview builds remain lean while Render runs real `pg.Pool`.
 * - NEVER simulates or fabricates a successful connection: health checks always report
 *   honest status (`NOT_CONFIGURED` | `DRIVER_MISSING` | `CONNECTION_FAILED` | `CONNECTED`).
 * - Exponential backoff + jitter retry ONLY on transient DB errors (40001, 40P01, 57P01,
 *   ECONNRESET, ETIMEDOUT, 08003, 08006). Business errors (e.g. INSUFFICIENT_BALANCE) fail fast.
 * - Never logs SQL_PASSWORD, DATABASE_URL, or connection credentials.
 */

export interface PgQueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number | null;
}

export interface PgPoolLike {
  query: <T = Record<string, unknown>>(text: string, values?: unknown[]) => Promise<PgQueryResult<T>>;
  connect?: () => Promise<{
    query: <T = Record<string, unknown>>(text: string, values?: unknown[]) => Promise<PgQueryResult<T>>;
    release: () => void;
  }>;
  end: () => Promise<void>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  totalCount?: number;
  idleCount?: number;
  waitingCount?: number;
}

export type PostgresConnectionState =
  | 'NOT_CONFIGURED'
  | 'DRIVER_MISSING'
  | 'CONNECTION_FAILED'
  | 'CONNECTED'
  | 'CLOSED';

export interface PostgresHealthReport {
  configured: boolean;
  connected: boolean;
  state: PostgresConnectionState;
  latencyMs: number | null;
  reason: string | null;
  migrationApplied: boolean;
  migrationId: string | null;
  pool: {
    total: number;
    idle: number;
    waiting: number;
    max: number;
  };
}

export interface AtomicWalletDeltaInput {
  uid: string;
  delta: number;
  entryType: string;
  idempotencyKey?: string | null;
  referenceId?: string | null;
  description?: string | null;
}

export interface AtomicWalletDeltaResult {
  applied: boolean;
  balanceBefore: number;
  balanceAfter: number;
  ledgerId: string;
}

export interface PersistedPgSessionRecord {
  uid: string;
  activeSessionId: string;
  activeDeviceId: string;
  deviceLabel: string;
  deviceModel: string;
  browser: string;
  isMobile: boolean;
  country: string;
  ipHash: string;
  issuedAtMs: number;
  lastActiveAtMs: number;
  revokedBeforeTokenIatSec: number;
  updatedAt: string;
}

export interface MigrationVerificationReport {
  connected: boolean;
  migrationRecord: {
    migrationId: string;
    sourceSha256: string;
    appliedAt: string;
    totalWalletCoins: number;
  } | null;
  counts: {
    users: number;
    wallets: number;
    negativeWallets: number;
    totalWalletCoins: number;
    walletTransactions: number;
    coinLedger: number;
    gifts: number;
    giftTransactions: number;
    usedIdempotencyKeys: number;
    usedUtrs: number;
    activeSessions: number;
    auditLogs: number;
  } | null;
  error: string | null;
}

interface ParsedPgConfig {
  mode: 'discrete' | 'url';
  max: number;
  ssl: boolean | { rejectUnauthorized: boolean };
  poolOptions: Record<string, unknown>;
}

const TRANSIENT_ERROR_CODES = new Set([
  '40001', // serialization_failure
  '40P01', // deadlock_detected
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
  '08000', // connection_exception
  '08003', // connection_does_not_exist
  '08006', // connection_failure
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
]);

const DEFAULT_POOL_MAX = 15;
const DEFAULT_MIGRATION_ID = '002_rivo_json_to_postgres_v1';

let activePool: PgPoolLike | null = null;
let activePoolIsExternalTestDouble = false;
let currentState: PostgresConnectionState = 'NOT_CONFIGURED';
let lastFailureReason: string | null = null;
let configuredPoolMax = DEFAULT_POOL_MAX;
let initPromise: Promise<PostgresHealthReport> | null = null;

function sanitizeErrorReason(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown database error');
  // Redact any connection URLs or passwords that drivers may include in error strings
  return raw
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]')
    .replace(/(password|pwd|pass)=[^\s&;'"]+/gi, '$1=[REDACTED]')
    .slice(0, 220);
}

function getPoolMax(): number {
  const parsed = Number(process.env.PG_POOL_MAX || DEFAULT_POOL_MAX);
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_POOL_MAX;
  return Math.min(50, Math.floor(parsed));
}

export function isPostgresEnvConfigured(): boolean {
  const hasUrl = Boolean(String(process.env.DATABASE_URL || '').trim());
  const hasDiscrete = Boolean(
    String(process.env.SQL_HOST || '').trim() &&
      String(process.env.SQL_DB_NAME || '').trim() &&
      String(process.env.SQL_USER || '').trim() &&
      String(process.env.SQL_PASSWORD || '').trim()
  );
  return hasUrl || hasDiscrete;
}

function parsePgConfigFromEnv(): ParsedPgConfig | null {
  const max = getPoolMax();
  const sslEnv = String(process.env.SQL_SSL || 'true').trim().toLowerCase();
  const sslRejectUnauth =
    String(process.env.SQL_SSL_REJECT_UNAUTHORIZED || 'false').trim().toLowerCase() === 'true';
  const ssl = sslEnv === 'false' || sslEnv === '0' ? false : { rejectUnauthorized: sslRejectUnauth };

  const baseOptions = {
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 10_000,
    keepAlive: true,
    allowExitOnIdle: true,
  };

  const databaseUrl = String(process.env.DATABASE_URL || '').trim();
  if (databaseUrl) {
    return {
      mode: 'url',
      max,
      ssl,
      poolOptions: {
        ...baseOptions,
        connectionString: databaseUrl,
        ssl,
      },
    };
  }

  const host = String(process.env.SQL_HOST || '').trim();
  const database = String(process.env.SQL_DB_NAME || '').trim();
  const user = String(process.env.SQL_USER || '').trim();
  const password = String(process.env.SQL_PASSWORD || '');
  if (!host || !database || !user || !password) return null;

  const portNum = Number(process.env.SQL_PORT || 5432);
  return {
    mode: 'discrete',
    max,
    ssl,
    poolOptions: {
      ...baseOptions,
      host,
      port: Number.isFinite(portNum) && portNum > 0 ? Math.floor(portNum) : 5432,
      database,
      user,
      password,
      ssl,
    },
  };
}

function isTransientPgError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = String((err as { code?: unknown }).code || '');
  if (TRANSIENT_ERROR_CODES.has(code)) return true;
  const msg = String((err as { message?: unknown }).message || '');
  if (/INSUFFICIENT_BALANCE/i.test(msg)) return false;
  return /connection terminated unexpectedly|deadlock detected|could not serialize access/i.test(msg);
}

export async function withPgRetry<T>(
  operation: () => Promise<T>,
  options?: { maxAttempts?: number; baseDelayMs?: number }
): Promise<T> {
  const maxAttempts = Math.max(1, Math.min(4, options?.maxAttempts ?? 3));
  const baseDelayMs = Math.max(10, options?.baseDelayMs ?? 60);
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastErr = err;
      if (attempt >= maxAttempts || !isTransientPgError(err)) {
        throw err;
      }
      const backoff = baseDelayMs * Math.pow(2, attempt - 1);
      const jitter = Math.floor(Math.random() * 40);
      await new Promise((resolve) => setTimeout(resolve, backoff + jitter));
    }
  }
  throw lastErr;
}

/**
 * Attaches an external pool instance (used by automated integration tests).
 * Production code always calls `initPostgresIfConfigured()`.
 */
export function attachExternalPgPoolForTesting(pool: PgPoolLike | null): void {
  activePool = pool;
  activePoolIsExternalTestDouble = Boolean(pool);
  currentState = pool ? 'CONNECTED' : 'NOT_CONFIGURED';
  lastFailureReason = null;
}

export function isPostgresConnected(): boolean {
  return Boolean(activePool && currentState === 'CONNECTED');
}

export function getPostgresState(): PostgresConnectionState {
  return currentState;
}

export async function initPostgresIfConfigured(): Promise<PostgresHealthReport> {
  if (activePool && activePoolIsExternalTestDouble) {
    return checkPostgresHealth();
  }
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const cfg = parsePgConfigFromEnv();
    configuredPoolMax = cfg?.max ?? getPoolMax();
    if (!cfg) {
      activePool = null;
      currentState = 'NOT_CONFIGURED';
      lastFailureReason = 'PostgreSQL environment variables are not set.';
      return checkPostgresHealth();
    }

    let pgModule: { default?: { Pool?: new (opts: Record<string, unknown>) => PgPoolLike }; Pool?: new (opts: Record<string, unknown>) => PgPoolLike };
    try {
      const moduleName = 'pg';
      pgModule = (await import(/* @vite-ignore */ moduleName)) as typeof pgModule;
    } catch {
      activePool = null;
      currentState = 'DRIVER_MISSING';
      lastFailureReason = 'The "pg" package is not installed in this runtime (run npm install pg on Render).';
      return checkPostgresHealth();
    }

    const PoolCtor = pgModule.Pool || pgModule.default?.Pool;
    if (!PoolCtor) {
      activePool = null;
      currentState = 'DRIVER_MISSING';
      lastFailureReason = 'Loaded "pg" module did not expose Pool constructor.';
      return checkPostgresHealth();
    }

    try {
      const pool = new PoolCtor(cfg.poolOptions);
      if (typeof pool.on === 'function') {
        pool.on('error', (err) => {
          console.error('[RIVO PG] Idle client error:', sanitizeErrorReason(err));
        });
      }
      await withPgRetry(() => pool.query('SELECT 1 AS ok'), { maxAttempts: 2, baseDelayMs: 100 });
      activePool = pool;
      activePoolIsExternalTestDouble = false;
      currentState = 'CONNECTED';
      lastFailureReason = null;
      return checkPostgresHealth();
    } catch (err) {
      activePool = null;
      currentState = 'CONNECTION_FAILED';
      lastFailureReason = sanitizeErrorReason(err);
      return checkPostgresHealth();
    }
  })().finally(() => {
    initPromise = null;
  });

  return initPromise;
}

export async function checkPostgresHealth(): Promise<PostgresHealthReport> {
  const configured = isPostgresEnvConfigured() || activePoolIsExternalTestDouble;
  const basePool = {
    total: activePool?.totalCount ?? 0,
    idle: activePool?.idleCount ?? 0,
    waiting: activePool?.waitingCount ?? 0,
    max: configuredPoolMax,
  };

  if (!activePool || currentState !== 'CONNECTED') {
    return {
      configured,
      connected: false,
      state: currentState,
      latencyMs: null,
      reason: lastFailureReason,
      migrationApplied: false,
      migrationId: null,
      pool: basePool,
    };
  }

  const startNs = process.hrtime.bigint();
  try {
    await activePool.query('SELECT 1 AS ok');
    const latencyMs = Number(((Number(process.hrtime.bigint() - startNs)) / 1_000_000).toFixed(2));
    let migrationApplied = false;
    let migrationId: string | null = null;
    try {
      const mig = await activePool.query<{ migration_id: string }>(
        'SELECT migration_id FROM rivo_schema_migrations WHERE migration_id = $1 LIMIT 1',
        [DEFAULT_MIGRATION_ID]
      );
      if (mig.rows.length > 0) {
        migrationApplied = true;
        migrationId = mig.rows[0].migration_id;
      }
    } catch {
      // Table not migrated yet; keep migrationApplied=false honestly
    }
    return {
      configured,
      connected: true,
      state: 'CONNECTED',
      latencyMs,
      reason: null,
      migrationApplied,
      migrationId,
      pool: {
        total: activePool.totalCount ?? 0,
        idle: activePool.idleCount ?? 0,
        waiting: activePool.waitingCount ?? 0,
        max: configuredPoolMax,
      },
    };
  } catch (err) {
    lastFailureReason = sanitizeErrorReason(err);
    return {
      configured,
      connected: false,
      state: 'CONNECTION_FAILED',
      latencyMs: null,
      reason: lastFailureReason,
      migrationApplied: false,
      migrationId: null,
      pool: basePool,
    };
  }
}

function requirePool(): PgPoolLike {
  if (!activePool || currentState !== 'CONNECTED') {
    throw new Error(`PostgreSQL is not connected (state=${currentState}).`);
  }
  return activePool;
}

/**
 * Atomic, row-locked, idempotent wallet mutation via PostgreSQL `rivo_apply_wallet_delta`.
 * Prevents negative balances and double-charges across multiple Render backend instances.
 */
export async function applyWalletDeltaPg(
  input: AtomicWalletDeltaInput
): Promise<AtomicWalletDeltaResult> {
  const pool = requirePool();
  const uid = String(input.uid || '').trim();
  const delta = Math.trunc(Number(input.delta));
  if (!uid) throw new Error('Wallet UID is required.');
  if (!Number.isFinite(delta)) throw new Error('Wallet delta must be a finite integer.');

  const res = await withPgRetry(() =>
    pool.query<{
      applied: boolean;
      balance_before: string | number;
      balance_after: string | number;
      ledger_id: string;
    }>(
      'SELECT applied, balance_before, balance_after, ledger_id FROM rivo_apply_wallet_delta($1, $2, $3, $4, $5, $6)',
      [
        uid,
        delta,
        String(input.entryType || 'ADJUSTMENT').slice(0, 64),
        input.idempotencyKey ? String(input.idempotencyKey).slice(0, 160) : null,
        input.referenceId ? String(input.referenceId).slice(0, 160) : null,
        String(input.description || '').slice(0, 500),
      ]
    )
  );

  const row = res.rows[0];
  if (!row) {
    throw new Error('rivo_apply_wallet_delta returned no row.');
  }
  return {
    applied: Boolean(row.applied),
    balanceBefore: Number(row.balance_before),
    balanceAfter: Number(row.balance_after),
    ledgerId: String(row.ledger_id),
  };
}

/**
 * Database-backed single-device auth session storage (`rivo_user_sessions`).
 */
export async function upsertUserSessionPg(session: PersistedPgSessionRecord): Promise<void> {
  const pool = requirePool();
  await withPgRetry(() =>
    pool.query(
      `INSERT INTO rivo_user_sessions (
         uid, active_session_id, active_device_id, revoked_before_token_iat_sec, last_active_at_ms, data, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, NOW())
       ON CONFLICT (uid) DO UPDATE SET
         active_session_id = EXCLUDED.active_session_id,
         active_device_id = EXCLUDED.active_device_id,
         revoked_before_token_iat_sec = EXCLUDED.revoked_before_token_iat_sec,
         last_active_at_ms = EXCLUDED.last_active_at_ms,
         data = EXCLUDED.data,
         updated_at = NOW()`,
      [
        session.uid,
        session.activeSessionId,
        session.activeDeviceId,
        Math.max(0, Math.floor(session.revokedBeforeTokenIatSec || 0)),
        Math.max(0, Math.floor(session.lastActiveAtMs || Date.now())),
        JSON.stringify(session),
      ]
    )
  );
}

export async function getUserSessionPg(uid: string): Promise<PersistedPgSessionRecord | null> {
  const pool = requirePool();
  const res = await withPgRetry(() =>
    pool.query<{
      uid: string;
      active_session_id: string;
      active_device_id: string;
      revoked_before_token_iat_sec: string | number;
      last_active_at_ms: string | number;
      data: Partial<PersistedPgSessionRecord> | null;
      updated_at: string;
    }>(
      `SELECT uid, active_session_id, active_device_id, revoked_before_token_iat_sec, last_active_at_ms, data, updated_at
       FROM rivo_user_sessions
       WHERE uid = $1
       LIMIT 1`,
      [uid]
    )
  );
  const row = res.rows[0];
  if (!row) return null;
  const data = row.data || {};
  return {
    uid: row.uid,
    activeSessionId: row.active_session_id,
    activeDeviceId: row.active_device_id,
    deviceLabel: String(data.deviceLabel || 'Web Browser'),
    deviceModel: String(data.deviceModel || 'Web'),
    browser: String(data.browser || 'Web Browser'),
    isMobile: Boolean(data.isMobile),
    country: String(data.country || 'Unknown'),
    ipHash: String(data.ipHash || ''),
    issuedAtMs: Number(data.issuedAtMs || row.last_active_at_ms || 0),
    lastActiveAtMs: Number(row.last_active_at_ms || 0),
    revokedBeforeTokenIatSec: Number(row.revoked_before_token_iat_sec || 0),
    updatedAt: String(data.updatedAt || row.updated_at || new Date().toISOString()),
  };
}

export async function deleteUserSessionPg(
  uid: string,
  expectedSessionId?: string | null
): Promise<boolean> {
  const pool = requirePool();
  const res = await withPgRetry(() => {
    if (expectedSessionId && expectedSessionId.trim()) {
      return pool.query(
        'DELETE FROM rivo_user_sessions WHERE uid = $1 AND active_session_id = $2',
        [uid, expectedSessionId.trim()]
      );
    }
    return pool.query('DELETE FROM rivo_user_sessions WHERE uid = $1', [uid]);
  });
  return (res.rowCount ?? 0) > 0;
}

/**
 * Atomic cross-instance idempotency key claim (`rivo_used_idempotency_keys`).
 */
export async function claimIdempotencyKeyPg(
  idemKey: string,
  resultId: string
): Promise<{ claimed: boolean; resultId: string }> {
  const pool = requirePool();
  const key = String(idemKey || '').trim().slice(0, 192);
  const resId = String(resultId || '').trim().slice(0, 192);
  if (!key) throw new Error('Idempotency key is required.');
  const res = await withPgRetry(() =>
    pool.query<{ claimed: boolean; result_id: string }>(
      'SELECT claimed, result_id FROM rivo_claim_idempotency_key($1, $2)',
      [key, resId]
    )
  );
  const row = res.rows[0];
  return {
    claimed: Boolean(row?.claimed),
    resultId: String(row?.result_id || resId),
  };
}

export async function hasIdempotencyKeyPg(idemKey: string): Promise<string | null> {
  const pool = requirePool();
  const key = String(idemKey || '').trim().slice(0, 192);
  if (!key) return null;
  const res = await withPgRetry(() =>
    pool.query<{ result_id: string }>(
      'SELECT result_id FROM rivo_used_idempotency_keys WHERE idem_key = $1 LIMIT 1',
      [key]
    )
  );
  return res.rows[0]?.result_id ?? null;
}

export async function releaseIdempotencyKeyPg(idemKey: string): Promise<void> {
  const pool = requirePool();
  await withPgRetry(() =>
    pool.query('DELETE FROM rivo_used_idempotency_keys WHERE idem_key = $1', [idemKey.slice(0, 192)])
  );
}

/**
 * Atomic cross-instance UTR verification & replay protection (`rivo_used_utrs`).
 */
export async function claimUtrPg(
  normalizedUtr: string,
  paymentRequestId: string
): Promise<{ claimed: boolean; paymentRequestId: string }> {
  const pool = requirePool();
  const utr = String(normalizedUtr || '').trim().toUpperCase().slice(0, 96);
  const reqId = String(paymentRequestId || '').trim().slice(0, 160);
  if (!utr) throw new Error('Normalized UTR is required.');
  const res = await withPgRetry(() =>
    pool.query<{ claimed: boolean; payment_request_id: string }>(
      'SELECT claimed, payment_request_id FROM rivo_claim_utr($1, $2)',
      [utr, reqId]
    )
  );
  const row = res.rows[0];
  return {
    claimed: Boolean(row?.claimed),
    paymentRequestId: String(row?.payment_request_id || reqId),
  };
}

export async function hasUtrPg(normalizedUtr: string): Promise<string | null> {
  const pool = requirePool();
  const utr = String(normalizedUtr || '').trim().toUpperCase().slice(0, 96);
  if (!utr) return null;
  const res = await withPgRetry(() =>
    pool.query<{ payment_request_id: string }>(
      'SELECT payment_request_id FROM rivo_used_utrs WHERE normalized_utr = $1 LIMIT 1',
      [utr]
    )
  );
  return res.rows[0]?.payment_request_id ?? null;
}

export async function releaseUtrPg(normalizedUtr: string, expectedPaymentId?: string): Promise<boolean> {
  const pool = requirePool();
  const utr = String(normalizedUtr || '').trim().toUpperCase().slice(0, 96);
  const res = await withPgRetry(() => {
    if (expectedPaymentId) {
      return pool.query(
        'DELETE FROM rivo_used_utrs WHERE normalized_utr = $1 AND payment_request_id = $2',
        [utr, expectedPaymentId]
      );
    }
    return pool.query('DELETE FROM rivo_used_utrs WHERE normalized_utr = $1', [utr]);
  });
  return (res.rowCount ?? 0) > 0;
}

export async function appendAuditLogPg(log: {
  id: string;
  actorUid?: string | null;
  actorRole?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  data: Record<string, unknown>;
  createdAt: string;
}): Promise<void> {
  if (!isPostgresConnected()) return;
  const pool = requirePool();
  await withPgRetry(() =>
    pool.query(
      `INSERT INTO rivo_audit_logs (id, actor_uid, actor_role, action, target_type, target_id, data, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
       ON CONFLICT (id) DO NOTHING`,
      [
        log.id,
        log.actorUid || null,
        log.actorRole || null,
        log.action.slice(0, 96),
        log.targetType || null,
        log.targetId || null,
        JSON.stringify(log.data || {}),
        log.createdAt,
      ]
    )
  );
}

/**
 * Live database parity & migration verification snapshot (read-only).
 */
export async function getMigrationVerificationPg(): Promise<MigrationVerificationReport> {
  if (!isPostgresConnected()) {
    return {
      connected: false,
      migrationRecord: null,
      counts: null,
      error: lastFailureReason || `PostgreSQL not connected (state=${currentState}).`,
    };
  }
  const pool = requirePool();
  try {
    const migRes = await pool.query<{
      migration_id: string;
      source_sha256: string;
      applied_at: string;
      total_wallet_coins: string | number;
    }>(
      `SELECT migration_id, source_sha256, applied_at, total_wallet_coins
       FROM rivo_schema_migrations
       WHERE migration_id = $1
       LIMIT 1`,
      [DEFAULT_MIGRATION_ID]
    );
    const countsRes = await pool.query<{
      users: string;
      wallets: string;
      negative_wallets: string;
      total_coins: string;
      wallet_txs: string;
      coin_ledger: string;
      gifts: string;
      gift_txs: string;
      idem_keys: string;
      used_utrs: string;
      active_sessions: string;
      audit_logs: string;
    }>(`
      SELECT
        (SELECT COUNT(*) FROM rivo_users) AS users,
        (SELECT COUNT(*) FROM rivo_wallets) AS wallets,
        (SELECT COUNT(*) FROM rivo_wallets WHERE balance < 0) AS negative_wallets,
        (SELECT COALESCE(SUM(balance), 0) FROM rivo_wallets) AS total_coins,
        (SELECT COUNT(*) FROM rivo_wallet_transactions) AS wallet_txs,
        (SELECT COUNT(*) FROM rivo_coin_ledger) AS coin_ledger,
        (SELECT COUNT(*) FROM rivo_gifts) AS gifts,
        (SELECT COUNT(*) FROM rivo_gift_transactions) AS gift_txs,
        (SELECT COUNT(*) FROM rivo_used_idempotency_keys) AS idem_keys,
        (SELECT COUNT(*) FROM rivo_used_utrs) AS used_utrs,
        (SELECT COUNT(*) FROM rivo_user_sessions) AS active_sessions,
        (SELECT COUNT(*) FROM rivo_audit_logs) AS audit_logs
    `);
    const m = migRes.rows[0];
    const c = countsRes.rows[0];
    return {
      connected: true,
      migrationRecord: m
        ? {
            migrationId: m.migration_id,
            sourceSha256: m.source_sha256,
            appliedAt: String(m.applied_at),
            totalWalletCoins: Number(m.total_wallet_coins),
          }
        : null,
      counts: c
        ? {
            users: Number(c.users),
            wallets: Number(c.wallets),
            negativeWallets: Number(c.negative_wallets),
            totalWalletCoins: Number(c.total_coins),
            walletTransactions: Number(c.wallet_txs),
            coinLedger: Number(c.coin_ledger),
            gifts: Number(c.gifts),
            giftTransactions: Number(c.gift_txs),
            usedIdempotencyKeys: Number(c.idem_keys),
            usedUtrs: Number(c.used_utrs),
            activeSessions: Number(c.active_sessions),
            auditLogs: Number(c.audit_logs),
          }
        : null,
      error: null,
    };
  } catch (err) {
    return {
      connected: true,
      migrationRecord: null,
      counts: null,
      error: sanitizeErrorReason(err),
    };
  }
}

export async function closePostgresPool(): Promise<void> {
  if (!activePool) return;
  const poolToClose = activePool;
  activePool = null;
  currentState = 'CLOSED';
  try {
    await poolToClose.end();
  } catch {
    // ignore shutdown drain errors
  }
}
