/**
 * RIVO Admin-Controlled One-Time PostgreSQL Migration Service (Migration 002)
 *
 * Security & Safety Guarantees:
 * - DISABLED BY DEFAULT: requires `ENABLE_ADMIN_MIGRATION_ENDPOINT=true`.
 * - Zero automatic startup execution; never runs destructive migrations on restart.
 * - Creates & verifies a SHA-256 checksummed backup + isolated restore test before migrating.
 * - Prevents duplicate migration (`rivo_schema_migrations`) and concurrent runs
 *   (in-process mutex + PostgreSQL advisory lock `pg_try_advisory_lock`).
 * - Executes schema + all inserts + pre-commit parity check inside ONE transaction;
 *   automatically executes ROLLBACK on any error or mismatch.
 * - Confines all backup file operations strictly inside `<dataDir>/backups`.
 * - Redacts DATABASE_URL, passwords, and tokens from every log and API response.
 * - Never modifies or deletes `data/rivo-store.json` or any existing backup.
 */
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getWritableDataDir } from './runtimePaths.ts';
import { checkPostgresHealth, type PgPoolLike, type PgQueryResult } from './postgresRepo.ts';

export const MIGRATION_ID = '002_rivo_json_to_postgres_v1';
export const MIGRATION_CONFIRM_PHRASE = 'APPLY_MIGRATION_002';
const ADVISORY_LOCK_KEY = 'rivo_migration_002_apply_lock';

const SPECIAL_NORMALIZED_KEYS = new Set([
  'users',
  'wallets',
  'walletTransactions',
  'coinLedger',
  'usedIdempotencyKeys',
  'usedUtrs',
  'gifts',
  'giftTransactions',
  'rooms',
  'userSessions',
  'unifiedOrders',
  'vipSubscriptions',
  'gameMatches',
  'officialMessages',
  'auditLogs',
  'charmHistory',
  'vipPointsHistory',
  'userLevelHistory',
  'levelPointsLedger',
  'roomExpHistory',
  'guardLedger',
  'rivoIdSequence',
  'permanentRoomSequence',
]);

export const ROLLBACK_INSTRUCTIONS = [
  '1. Any error or parity mismatch before COMMIT triggers an automatic PostgreSQL ROLLBACK (zero partial rows).',
  '2. Original data/rivo-store.json and all timestamped backups under data/backups/ are never modified or deleted.',
  '3. To undo migration 002 on PostgreSQL, keep ENABLE_ADMIN_MIGRATION_ENDPOINT=false, export a fresh DB dump, run `SET app.confirm_rivo_rollback = \'YES\';`, then execute migrations/002_production_rivo_migration.rollback.sql.',
  '4. Keep Render backend Instances = 1 on local-json storage until live PostgreSQL parity verification passes cleanly.',
];

export interface MigrationPlan {
  migrationId: string;
  sourceSha256: string;
  valid: boolean;
  checks: {
    duplicateUserIds: string[];
    duplicateRivoIds: string[];
    negativeWallets: number;
    orphanWalletsPreserved: Array<{ uid: string; balance: number }>;
  };
  counts: {
    users: number;
    wallets: number;
    walletTransactions: number;
    coinLedger: number;
    usedIdempotencyKeys: number;
    usedUtrs: number;
    gifts: number;
    giftTransactions: number;
    rooms: number;
    userSessions: number;
    unifiedOrders: number;
    vipSubscriptions: number;
    gameMatches: number;
    officialMessages: number;
    auditLogs: number;
    progressionEvents: number;
    preservedCollectionKeys: number;
  };
  totalWalletCoins: number;
}

export interface BackupDurabilityInfo {
  storageType: 'local-ephemeral-disk' | 'configured-persistent-disk';
  isRenderRuntime: boolean;
  sourceStoreLocation: string;
  backupDirLocation: string;
  survivesRedeployOrRestart: boolean;
  offInstanceCopyRequired: boolean;
  warning: string | null;
}

export interface BackupVerificationResult {
  createdAt: string;
  backupFileName: string;
  manifestFileName: string;
  sizeBytes: number;
  sha256: string;
  backupChecksumMatch: boolean;
  isolatedRestoreTestPassed: boolean;
  durability: BackupDurabilityInfo;
  plan: MigrationPlan;
}

export interface MigrationApplyResult {
  status: 'APPLIED_AND_VERIFIED' | 'SKIPPED_ALREADY_APPLIED' | 'ROLLED_BACK';
  migrationId: string;
  backupFileName: string;
  sourceSha256: string;
  expectedCoins: number;
  expectedCounts: MigrationPlan['counts'];
  actual?: Record<string, number>;
  existing?: Record<string, unknown>;
  message: string;
  rollbackInstructions: string[];
}

export interface MigrationVerifyResult {
  status: 'VERIFIED_PARITY' | 'PARITY_MISMATCH' | 'NOT_CONNECTED';
  migrationId: string;
  sourceSha256: string | null;
  expectedCoins: number | null;
  expectedCounts: MigrationPlan['counts'] | null;
  expectedSqlFunctions: number;
  actual: Record<string, number> | null;
  mismatches: string[];
  migrationRecord: Record<string, unknown> | null;
}

interface PgClientLike {
  query: <T = Record<string, unknown>>(text: string, values?: unknown[]) => Promise<PgQueryResult<T>>;
  release: () => void;
}

export interface MigrationPoolLike {
  query: PgPoolLike['query'];
  connect: () => Promise<PgClientLike>;
  end: () => Promise<void>;
}

let migrationInFlight = false;
let lastDryRunSummary: {
  ranAt: string;
  backupFileName: string;
  sourceSha256: string;
  valid: boolean;
  totalWalletCoins: number;
  counts: MigrationPlan['counts'];
} | null = null;
let lastMigrationOutcome: {
  ranAt: string;
  mode: 'backup' | 'dry-run' | 'apply' | 'verify';
  status: string;
  sourceSha256: string | null;
  actorUid: string | null;
  message: string;
} | null = null;

export class MigrationServiceError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code: string) {
    super(sanitizeMigrationError(message));
    this.status = status;
    this.code = code;
  }
}

export function sanitizeMigrationError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown migration error');
  return raw
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]')
    .replace(/rediss?:\/\/[^\s'"]+/gi, 'redis://[REDACTED]')
    .replace(/(password|pwd|pass|token|secret)=[^\s&;'"]+/gi, '$1=[REDACTED]')
    .slice(0, 260);
}

/**
 * STRICT LOCK FLAG — disabled by default unless explicitly set to "true".
 */
export function isAdminMigrationEndpointEnabled(): boolean {
  return String(process.env.ENABLE_ADMIN_MIGRATION_ENDPOINT || '').trim().toLowerCase() === 'true';
}

function getStorePath(): string {
  const override = String(process.env.RIVO_STORE_PATH || '').trim();
  return override ? path.resolve(override) : getWritableDataDir('rivo-store.json');
}

function getBackupDir(): string {
  const override = String(process.env.RIVO_BACKUP_DIR || '').trim();
  return override ? path.resolve(override) : getWritableDataDir('backups');
}

function sanitizeDisplayPath(absPath: string): string {
  const cwd = path.resolve(process.cwd());
  if (absPath.startsWith(cwd + path.sep)) {
    return path.relative(cwd, absPath);
  }
  return path.basename(path.dirname(absPath)) + '/' + path.basename(absPath);
}

/**
 * Honest backup durability reporting.
 * Local filesystem backups are NEVER assumed durable across Render redeploys, restarts,
 * or Free-tier 15-minute idle spin-downs unless explicitly backed by a verified persistent
 * mount via `RIVO_BACKUP_STORAGE_DURABLE=true`.
 */
export function getBackupDurabilityInfo(): BackupDurabilityInfo {
  const isRenderRuntime = Boolean(
    process.env.RENDER || process.env.RENDER_SERVICE_ID || process.env.RENDER_INSTANCE_ID
  );
  const durableConfigured =
    String(process.env.RIVO_BACKUP_STORAGE_DURABLE || '').trim().toLowerCase() === 'true';
  const survivesRedeployOrRestart = durableConfigured;
  return {
    storageType: survivesRedeployOrRestart ? 'configured-persistent-disk' : 'local-ephemeral-disk',
    isRenderRuntime,
    sourceStoreLocation: sanitizeDisplayPath(getStorePath()),
    backupDirLocation: sanitizeDisplayPath(getBackupDir()),
    survivesRedeployOrRestart,
    offInstanceCopyRequired: !survivesRedeployOrRestart,
    warning: survivesRedeployOrRestart
      ? null
      : 'Local filesystem backups do NOT survive Render Free-plan redeploys, restarts, or 15-minute inactivity spin-downs. Download the verified backup via GET /api/admin/migrations/backup/:backupFileName, verify its SHA-256 off-instance, and supply the returned X-Backup-Download-Receipt header value as backupDownloadReceipt when calling /apply.',
  };
}

function resolveConfinedBackupFile(backupFileName: string): string {
  const cleanName = path.basename(String(backupFileName || '').trim());
  if (!cleanName || !/^rivo-store-[a-zA-Z0-9._-]+\.json$/.test(cleanName)) {
    throw new MigrationServiceError('Invalid backup file name.', 400, 'INVALID_BACKUP_NAME');
  }
  const backupDir = path.resolve(getBackupDir());
  const resolved = path.resolve(backupDir, cleanName);
  if (!resolved.startsWith(backupDir + path.sep)) {
    throw new MigrationServiceError('Backup path is outside backup directory.', 400, 'INVALID_BACKUP_PATH');
  }
  return resolved;
}

function resolveManifestPathForBackup(backupPath: string): string {
  return backupPath.replace(/\.json$/, '.manifest.json');
}

function verifyBackupManifestAndBytes(backupFileName: string): {
  filePath: string;
  fileName: string;
  buffer: Buffer;
  store: Record<string, any>;
  sha256: string;
  manifest: Record<string, any>;
} {
  const filePath = resolveConfinedBackupFile(backupFileName);
  if (!fs.existsSync(filePath)) {
    throw new MigrationServiceError(
      'Specified backup file was not found. Run /backup or /dry-run first.',
      404,
      'BACKUP_FILE_MISSING'
    );
  }
  const manifestPath = resolveManifestPathForBackup(filePath);
  if (!fs.existsSync(manifestPath)) {
    throw new MigrationServiceError(
      'Verified backup manifest (.manifest.json) is missing. Run /backup or /dry-run to generate a checksummed, restore-tested backup.',
      412,
      'BACKUP_MANIFEST_MISSING'
    );
  }
  let manifest: Record<string, any>;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, any>;
  } catch {
    throw new MigrationServiceError('Backup manifest is corrupted or unreadable.', 412, 'BACKUP_MANIFEST_INVALID');
  }
  const buffer = fs.readFileSync(filePath);
  const actualSha = sha256Hex(buffer);
  if (
    manifest.backupChecksumMatch !== true ||
    manifest.isolatedRestoreTestPassed !== true ||
    String(manifest.sha256 || '').toLowerCase() !== actualSha
  ) {
    throw new MigrationServiceError(
      'Backup integrity check failed (manifest missing verification flags or SHA-256 mismatch). Run /backup again before applying migration.',
      412,
      'BACKUP_NOT_VERIFIED'
    );
  }
  let store: Record<string, any>;
  try {
    store = JSON.parse(buffer.toString('utf8')) as Record<string, any>;
  } catch {
    throw new MigrationServiceError('Backup JSON payload is corrupted.', 412, 'BACKUP_CORRUPTED');
  }
  return {
    filePath,
    fileName: path.basename(filePath),
    buffer,
    store,
    sha256: actualSha,
    manifest,
  };
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const cleanA = String(a || '').trim().toLowerCase();
  const cleanB = String(b || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(cleanA) || !/^[a-f0-9]{64}$/.test(cleanB)) return false;
  return crypto.timingSafeEqual(Buffer.from(cleanA, 'hex'), Buffer.from(cleanB, 'hex'));
}

/**
 * Returns the exact raw verified backup bytes for off-instance download by SUPER_ADMIN,
 * and records an unforgeable random-nonce download receipt inside `.manifest.json`
 * (never modifying the backup JSON file or `data/rivo-store.json`).
 */
export function readVerifiedBackupForDownload(
  backupFileName: string,
  actorUid?: string | null
): {
  fileName: string;
  buffer: Buffer;
  sha256: string;
  sizeBytes: number;
  downloadedAt: string;
  downloadReceipt: string;
} {
  const verified = verifyBackupManifestAndBytes(backupFileName);
  const downloadedAt = new Date().toISOString();
  const nonce = crypto.randomBytes(16).toString('hex');
  const downloadReceipt = crypto
    .createHash('sha256')
    .update(`rivo-dl:${verified.fileName}:${verified.sha256}:${downloadedAt}:${nonce}`)
    .digest('hex');

  const manifestPath = resolveManifestPathForBackup(verified.filePath);
  const updatedManifest = {
    ...verified.manifest,
    downloadedAt,
    downloadedByUid: actorUid || null,
    downloadedSha256: verified.sha256,
    downloadReceipt,
  };
  fs.writeFileSync(manifestPath, JSON.stringify(updatedManifest, null, 2), 'utf8');

  return {
    fileName: verified.fileName,
    buffer: verified.buffer,
    sha256: verified.sha256,
    sizeBytes: verified.buffer.length,
    downloadedAt,
    downloadReceipt,
  };
}

function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function toIsoOrNow(val: unknown): string {
  const d = val ? new Date(String(val)) : new Date();
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function buildPgPoolConfigFromEnv(): Record<string, unknown> {
  const sslEnv = String(process.env.SQL_SSL || 'true').trim().toLowerCase();
  const useSsl = sslEnv !== 'false' && sslEnv !== '0';
  const sslRejectUnauth =
    String(process.env.SQL_SSL_REJECT_UNAUTHORIZED || 'false').trim().toLowerCase() === 'true';
  const ssl = useSsl ? { rejectUnauthorized: sslRejectUnauth } : false;

  const databaseUrl = String(process.env.DATABASE_URL || '').trim();
  if (databaseUrl) {
    return {
      connectionString: databaseUrl,
      ssl,
      max: 3,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 10_000,
      statement_timeout: 30_000,
    };
  }

  const host = String(process.env.SQL_HOST || '').trim();
  const database = String(process.env.SQL_DB_NAME || '').trim();
  const user = String(process.env.SQL_USER || '').trim();
  const password = String(process.env.SQL_PASSWORD || '');
  const port = Number(process.env.SQL_PORT || 5432);
  if (!host || !database || !user || !password) {
    throw new MigrationServiceError(
      'PostgreSQL is not configured. Set DATABASE_URL (or SQL_HOST, SQL_DB_NAME, SQL_USER, SQL_PASSWORD).',
      503,
      'PG_NOT_CONFIGURED'
    );
  }
  return {
    host,
    port: Number.isFinite(port) && port > 0 ? Math.floor(port) : 5432,
    database,
    user,
    password,
    ssl,
    max: 3,
    idleTimeoutMillis: 15_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 30_000,
  };
}

async function openMigrationPool(override?: MigrationPoolLike): Promise<{
  pool: MigrationPoolLike;
  owned: boolean;
}> {
  if (override) {
    return { pool: override, owned: false };
  }
  const config = buildPgPoolConfigFromEnv();
  let pgMod: {
    default?: { Pool?: new (opts: Record<string, unknown>) => MigrationPoolLike };
    Pool?: new (opts: Record<string, unknown>) => MigrationPoolLike;
  };
  try {
    const modName = 'pg';
    pgMod = (await import(/* @vite-ignore */ modName)) as typeof pgMod;
  } catch {
    throw new MigrationServiceError(
      'PostgreSQL driver "pg" is not installed in this runtime.',
      503,
      'DRIVER_MISSING'
    );
  }
  const PoolCtor = pgMod.Pool || pgMod.default?.Pool;
  if (!PoolCtor) {
    throw new MigrationServiceError('Loaded "pg" module did not expose Pool.', 503, 'DRIVER_MISSING');
  }
  return { pool: new PoolCtor(config), owned: true };
}

export function buildMigrationPlan(store: Record<string, any>, sha256: string): MigrationPlan {
  const users = Object.values(store.users || {}) as Array<Record<string, any>>;
  const walletEntries = Object.entries(store.wallets || {}) as Array<[string, Record<string, any>]>;
  const duplicateUserIds = new Set<string>();
  const seenUids = new Set<string>();
  const seenRivoIds = new Set<string>();
  const duplicateRivoIds: string[] = [];

  for (const u of users) {
    const uid = String(u?.uid || '');
    if (seenUids.has(uid)) duplicateUserIds.add(uid);
    seenUids.add(uid);
    if (u?.rivoId) {
      const rid = String(u.rivoId);
      if (seenRivoIds.has(rid)) duplicateRivoIds.push(rid);
      seenRivoIds.add(rid);
    }
  }

  let totalWalletCoins = 0;
  let negativeWallets = 0;
  const orphanWalletUids: Array<{ uid: string; balance: number }> = [];
  for (const [uid, w] of walletEntries) {
    const bal = Number(w?.balance ?? 0);
    if (!Number.isFinite(bal)) {
      throw new MigrationServiceError(
        `Invalid non-numeric wallet balance for uid=${uid}`,
        422,
        'INVALID_WALLET_BALANCE'
      );
    }
    if (bal < 0) negativeWallets += 1;
    totalWalletCoins += Math.round(bal);
    if (!store.users?.[uid]) orphanWalletUids.push({ uid, balance: Math.round(bal) });
  }

  const remainingKeys = Object.keys(store).filter((k) => !SPECIAL_NORMALIZED_KEYS.has(k));

  return {
    migrationId: MIGRATION_ID,
    sourceSha256: sha256,
    valid: duplicateUserIds.size === 0 && duplicateRivoIds.length === 0 && negativeWallets === 0,
    checks: {
      duplicateUserIds: Array.from(duplicateUserIds),
      duplicateRivoIds,
      negativeWallets,
      orphanWalletsPreserved: orphanWalletUids,
    },
    counts: {
      users: users.length,
      wallets: walletEntries.length,
      walletTransactions: (store.walletTransactions || []).length,
      coinLedger: (store.coinLedger || []).length,
      usedIdempotencyKeys: Object.keys(store.usedIdempotencyKeys || {}).length,
      usedUtrs: Object.keys(store.usedUtrs || {}).length,
      gifts: (store.gifts || []).length,
      giftTransactions: (store.giftTransactions || []).length,
      rooms: Object.keys(store.rooms || {}).length,
      userSessions: Object.keys(store.userSessions || {}).length,
      unifiedOrders: (store.unifiedOrders || []).length,
      vipSubscriptions: (store.vipSubscriptions || []).length,
      gameMatches: (store.gameMatches || []).length,
      officialMessages: (store.officialMessages || []).length,
      auditLogs: (store.auditLogs || []).length,
      progressionEvents:
        (store.charmHistory || []).length +
        (store.vipPointsHistory || []).length +
        (store.userLevelHistory || []).length +
        (store.levelPointsLedger || []).length +
        (store.roomExpHistory || []).length +
        (store.guardLedger || []).length,
      preservedCollectionKeys: remainingKeys.length,
    },
    totalWalletCoins,
  };
}

/**
 * Stage 1: Create & verify a timestamped backup + isolated temp restore test.
 * Never modifies or deletes the source `data/rivo-store.json`.
 */
export function createVerifiedJsonBackup(actorUid?: string | null): BackupVerificationResult {
  const sourcePath = getStorePath();
  if (!fs.existsSync(sourcePath)) {
    throw new MigrationServiceError(
      'Source JSON store file was not found on disk.',
      404,
      'SOURCE_STORE_MISSING'
    );
  }
  const backupDir = getBackupDir();
  fs.mkdirSync(backupDir, { recursive: true });

  const sourceBuf = fs.readFileSync(sourcePath);
  const sourceHash = sha256Hex(sourceBuf);
  const sourceStore = JSON.parse(sourceBuf.toString('utf8')) as Record<string, any>;
  const sourcePlan = buildMigrationPlan(sourceStore, sourceHash);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFileName = `rivo-store-${stamp}.json`;
  const manifestFileName = `rivo-store-${stamp}.manifest.json`;
  const backupFile = path.join(backupDir, backupFileName);
  const manifestFile = path.join(backupDir, manifestFileName);

  fs.writeFileSync(backupFile, sourceBuf);
  const backupHash = sha256Hex(fs.readFileSync(backupFile));
  if (backupHash !== sourceHash) {
    throw new MigrationServiceError('Backup checksum verification failed.', 500, 'BACKUP_CHECKSUM_MISMATCH');
  }

  // Isolated temp restore verification (never touches live store) — verifies ALL counts + total coins + SHA-256
  const restoreTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rivo-restore-check-'));
  let restoreVerified = false;
  let restoreTestedAt = '';
  try {
    const restoredPath = path.join(restoreTmpDir, 'rivo-store.json');
    fs.copyFileSync(backupFile, restoredPath);
    const restoredBuf = fs.readFileSync(restoredPath);
    const restoredHash = sha256Hex(restoredBuf);
    const restoredPlan = buildMigrationPlan(JSON.parse(restoredBuf.toString('utf8')), restoredHash);
    const countKeys = Object.keys(sourcePlan.counts) as Array<keyof MigrationPlan['counts']>;
    const allCountsMatch = countKeys.every((k) => restoredPlan.counts[k] === sourcePlan.counts[k]);
    restoreVerified =
      restoredHash === sourceHash &&
      restoredPlan.totalWalletCoins === sourcePlan.totalWalletCoins &&
      restoredPlan.checks.negativeWallets === sourcePlan.checks.negativeWallets &&
      allCountsMatch;
    restoreTestedAt = new Date().toISOString();
    if (!restoreVerified) {
      throw new MigrationServiceError('Isolated backup restore test failed full parity check.', 500, 'RESTORE_TEST_FAILED');
    }
  } finally {
    fs.rmSync(restoreTmpDir, { recursive: true, force: true });
  }

  const createdAt = new Date().toISOString();
  const manifest = {
    createdAt,
    backupFileName,
    sizeBytes: sourceBuf.length,
    sha256: sourceHash,
    backupChecksumMatch: true,
    isolatedRestoreTestPassed: restoreVerified,
    restoreVerifiedAllCounts: restoreVerified,
    restoreTestedAt,
    restoreMethod: 'isolated_temp_copy_parse_and_full_count_parity',
    counts: sourcePlan.counts,
    walletIntegrity: {
      totalCoins: sourcePlan.totalWalletCoins,
      negativeWallets: sourcePlan.checks.negativeWallets,
      orphanWallets: sourcePlan.checks.orphanWalletsPreserved,
    },
  };
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2), 'utf8');

  lastMigrationOutcome = {
    ranAt: createdAt,
    mode: 'backup',
    status: 'BACKUP_VERIFIED',
    sourceSha256: sourceHash,
    actorUid: actorUid || null,
    message: `Verified backup ${backupFileName} (${sourcePlan.counts.users} users, ${sourcePlan.totalWalletCoins} coins).`,
  };

  return {
    createdAt,
    backupFileName,
    manifestFileName,
    sizeBytes: sourceBuf.length,
    sha256: sourceHash,
    backupChecksumMatch: true,
    isolatedRestoreTestPassed: restoreVerified,
    durability: getBackupDurabilityInfo(),
    plan: sourcePlan,
  };
}

/**
 * Stage 2: Dry-run validation with zero PostgreSQL writes.
 * Automatically creates and verifies a backup first so the returned SHA-256 can be passed to `apply`.
 */
export function runMigrationDryRun(actorUid?: string | null): BackupVerificationResult & {
  mode: 'dry-run';
  databaseWritesPerformed: false;
  confirmPhraseRequired: string;
} {
  const backup = createVerifiedJsonBackup(actorUid);
  lastDryRunSummary = {
    ranAt: new Date().toISOString(),
    backupFileName: backup.backupFileName,
    sourceSha256: backup.sha256,
    valid: backup.plan.valid,
    totalWalletCoins: backup.plan.totalWalletCoins,
    counts: backup.plan.counts,
  };
  lastMigrationOutcome = {
    ranAt: lastDryRunSummary.ranAt,
    mode: 'dry-run',
    status: backup.plan.valid ? 'DRY_RUN_VALID' : 'DRY_RUN_INVALID',
    sourceSha256: backup.sha256,
    actorUid: actorUid || null,
    message: backup.plan.valid
      ? `Dry-run passed on ${backup.backupFileName} (${backup.plan.totalWalletCoins} coins, 0 DB writes).`
      : 'Dry-run detected validation errors; apply is blocked.',
  };
  return {
    mode: 'dry-run',
    databaseWritesPerformed: false,
    confirmPhraseRequired: MIGRATION_CONFIRM_PHRASE,
    ...backup,
  };
}

function loadBackupOrSourceForVerify(backupFileName?: string): {
  store: Record<string, any>;
  sha256: string;
  sourceLabel: string;
} {
  const filePath = backupFileName ? resolveConfinedBackupFile(backupFileName) : getStorePath();
  if (!fs.existsSync(filePath)) {
    throw new MigrationServiceError('Source or backup file not found.', 404, 'SOURCE_FILE_MISSING');
  }
  const buf = fs.readFileSync(filePath);
  return {
    store: JSON.parse(buf.toString('utf8')) as Record<string, any>,
    sha256: sha256Hex(buf),
    sourceLabel: path.basename(filePath),
  };
}

async function queryLiveParitySnapshot(querier: {
  query: <T = Record<string, unknown>>(text: string, values?: unknown[]) => Promise<PgQueryResult<T>>;
}): Promise<Record<string, number>> {
  const res = await querier.query<Record<string, string | number>>(`
    SELECT
      (SELECT COUNT(*)::int FROM rivo_users) AS users,
      (SELECT COUNT(*)::int FROM rivo_wallets) AS wallets,
      (SELECT COALESCE(SUM(balance), 0)::bigint FROM rivo_wallets) AS total_coins,
      (SELECT COUNT(*)::int FROM rivo_wallets WHERE balance < 0) AS negative_wallets,
      (SELECT COUNT(*)::int FROM rivo_gifts) AS gifts,
      (SELECT COUNT(*)::int FROM rivo_wallet_transactions) AS wallet_tx,
      (SELECT COUNT(*)::int FROM rivo_coin_ledger) AS ledger,
      (SELECT COUNT(*)::int FROM rivo_gift_transactions) AS gift_tx,
      (SELECT COUNT(*)::int FROM rivo_used_idempotency_keys) AS idem_keys,
      (SELECT COUNT(*)::int FROM rivo_used_utrs) AS used_utrs,
      (SELECT COUNT(*)::int FROM rivo_rooms) AS rooms,
      (SELECT COUNT(*)::int FROM rivo_user_sessions) AS sessions,
      (SELECT COUNT(*)::int FROM rivo_unified_orders) AS orders,
      (SELECT COUNT(*)::int FROM rivo_vip_subscriptions) AS vip_subs,
      (SELECT COUNT(*)::int FROM rivo_game_matches) AS game_matches,
      (SELECT COUNT(*)::int FROM rivo_official_messages) AS official_messages,
      (SELECT COUNT(*)::int FROM rivo_audit_logs) AS audit_logs,
      (SELECT COUNT(*)::int FROM rivo_progression_events) AS progression_events,
      (SELECT COUNT(*)::int FROM rivo_store_collections) AS store_collections,
      (SELECT COUNT(*)::int FROM pg_proc WHERE proname IN ('rivo_apply_wallet_delta', 'rivo_claim_idempotency_key', 'rivo_claim_utr')) AS sql_functions
  `);
  const r = res.rows[0] || ({} as Record<string, unknown>);
  return {
    users: Number(r.users || 0),
    wallets: Number(r.wallets || 0),
    totalCoins: Number(r.total_coins || 0),
    negativeWallets: Number(r.negative_wallets || 0),
    gifts: Number(r.gifts || 0),
    walletTransactions: Number(r.wallet_tx || 0),
    coinLedger: Number(r.ledger || 0),
    giftTransactions: Number(r.gift_tx || 0),
    usedIdempotencyKeys: Number(r.idem_keys || 0),
    usedUtrs: Number(r.used_utrs || 0),
    rooms: Number(r.rooms || 0),
    userSessions: Number(r.sessions || 0),
    unifiedOrders: Number(r.orders || 0),
    vipSubscriptions: Number(r.vip_subs || 0),
    gameMatches: Number(r.game_matches || 0),
    officialMessages: Number(r.official_messages || 0),
    auditLogs: Number(r.audit_logs || 0),
    progressionEvents: Number(r.progression_events || 0),
    preservedCollectionKeys: Number(r.store_collections || 0),
    sqlFunctions: Number(r.sql_functions || 0),
  };
}

function collectParityMismatches(actual: Record<string, number>, plan: MigrationPlan): string[] {
  const mismatches: string[] = [];
  if (actual.users !== plan.counts.users) mismatches.push(`users: actual=${actual.users} expected=${plan.counts.users}`);
  if (actual.wallets !== plan.counts.wallets) mismatches.push(`wallets: actual=${actual.wallets} expected=${plan.counts.wallets}`);
  if (actual.totalCoins !== plan.totalWalletCoins) {
    mismatches.push(`totalCoins: actual=${actual.totalCoins} expected=${plan.totalWalletCoins}`);
  }
  if (actual.negativeWallets !== 0) mismatches.push(`negativeWallets: actual=${actual.negativeWallets} expected=0`);
  if (actual.gifts !== plan.counts.gifts) mismatches.push(`gifts: actual=${actual.gifts} expected=${plan.counts.gifts}`);
  if (actual.walletTransactions !== plan.counts.walletTransactions) {
    mismatches.push(`walletTransactions: actual=${actual.walletTransactions} expected=${plan.counts.walletTransactions}`);
  }
  if (actual.coinLedger !== plan.counts.coinLedger) {
    mismatches.push(`coinLedger: actual=${actual.coinLedger} expected=${plan.counts.coinLedger}`);
  }
  if (actual.giftTransactions !== plan.counts.giftTransactions) {
    mismatches.push(`giftTransactions: actual=${actual.giftTransactions} expected=${plan.counts.giftTransactions}`);
  }
  if (actual.usedIdempotencyKeys !== plan.counts.usedIdempotencyKeys) {
    mismatches.push(`usedIdempotencyKeys: actual=${actual.usedIdempotencyKeys} expected=${plan.counts.usedIdempotencyKeys}`);
  }
  if (actual.usedUtrs !== plan.counts.usedUtrs) {
    mismatches.push(`usedUtrs: actual=${actual.usedUtrs} expected=${plan.counts.usedUtrs}`);
  }
  if (actual.rooms !== plan.counts.rooms) {
    mismatches.push(`rooms: actual=${actual.rooms} expected=${plan.counts.rooms}`);
  }
  if (actual.userSessions !== plan.counts.userSessions) {
    mismatches.push(`userSessions: actual=${actual.userSessions} expected=${plan.counts.userSessions}`);
  }
  if (actual.unifiedOrders !== plan.counts.unifiedOrders) {
    mismatches.push(`unifiedOrders: actual=${actual.unifiedOrders} expected=${plan.counts.unifiedOrders}`);
  }
  if (actual.vipSubscriptions !== plan.counts.vipSubscriptions) {
    mismatches.push(`vipSubscriptions: actual=${actual.vipSubscriptions} expected=${plan.counts.vipSubscriptions}`);
  }
  if (actual.gameMatches !== plan.counts.gameMatches) {
    mismatches.push(`gameMatches: actual=${actual.gameMatches} expected=${plan.counts.gameMatches}`);
  }
  if (actual.officialMessages !== plan.counts.officialMessages) {
    mismatches.push(`officialMessages: actual=${actual.officialMessages} expected=${plan.counts.officialMessages}`);
  }
  if (actual.auditLogs !== plan.counts.auditLogs) {
    mismatches.push(`auditLogs: actual=${actual.auditLogs} expected=${plan.counts.auditLogs}`);
  }
  if (actual.progressionEvents !== plan.counts.progressionEvents) {
    mismatches.push(`progressionEvents: actual=${actual.progressionEvents} expected=${plan.counts.progressionEvents}`);
  }
  if (actual.preservedCollectionKeys !== plan.counts.preservedCollectionKeys) {
    mismatches.push(
      `preservedCollectionKeys: actual=${actual.preservedCollectionKeys} expected=${plan.counts.preservedCollectionKeys}`
    );
  }
  if (actual.sqlFunctions < 3) {
    mismatches.push(`sqlFunctions: actual=${actual.sqlFunctions} expected>=3`);
  }
  return mismatches;
}

/**
 * Verifies every individual wallet balance & orphan flag, duplicate RIVO IDs,
 * and key relational reference counts directly against PostgreSQL.
 */
async function collectDeepParityMismatches(
  querier: {
    query: <T = Record<string, unknown>>(text: string, values?: unknown[]) => Promise<PgQueryResult<T>>;
  },
  store: Record<string, any>
): Promise<string[]> {
  const mismatches: string[] = [];

  // 1. Per-wallet exact balance & orphan flag check
  const walletRes = await querier.query<{ uid: string; balance: string | number; is_orphan: boolean }>(
    'SELECT uid, balance, is_orphan FROM rivo_wallets ORDER BY uid'
  );
  const actualWallets = new Map<string, { balance: number; isOrphan: boolean }>();
  for (const row of walletRes.rows) {
    actualWallets.set(String(row.uid), {
      balance: Number(row.balance || 0),
      isOrphan: Boolean(row.is_orphan),
    });
  }
  const sourceWallets = Object.entries(store.wallets || {}) as Array<[string, Record<string, any>]>;
  for (const [uid, w] of sourceWallets) {
    const expectedBal = Math.round(Number(w?.balance || 0));
    const expectedOrphan = !store.users?.[uid];
    const actualW = actualWallets.get(uid);
    if (!actualW) {
      mismatches.push(`walletMissing: uid=${uid} expectedBalance=${expectedBal}`);
    } else {
      if (actualW.balance !== expectedBal) {
        mismatches.push(`walletBalanceMismatch: uid=${uid} actual=${actualW.balance} expected=${expectedBal}`);
      }
      if (actualW.isOrphan !== expectedOrphan) {
        mismatches.push(`walletOrphanFlagMismatch: uid=${uid} actual=${actualW.isOrphan} expected=${expectedOrphan}`);
      }
    }
  }
  for (const uid of actualWallets.keys()) {
    if (!Object.prototype.hasOwnProperty.call(store.wallets || {}, uid)) {
      mismatches.push(`walletExtra: uid=${uid}`);
    }
  }

  // 2. Duplicate RIVO IDs & relationship integrity checks
  const relRes = await querier.query<Record<string, string | number>>(`
    SELECT
      (SELECT COUNT(*)::int - COUNT(DISTINCT rivo_id)::int FROM rivo_users) AS duplicate_rivo_ids,
      (SELECT COUNT(*)::int FROM rivo_users u LEFT JOIN rivo_wallets w ON w.uid = u.uid WHERE w.uid IS NULL) AS users_missing_wallet,
      (SELECT COUNT(*)::int FROM rivo_gift_transactions WHERE sender_uid IS NOT NULL AND sender_uid <> '') AS gift_tx_with_sender,
      (SELECT COUNT(*)::int FROM rivo_gift_transactions WHERE receiver_uid IS NOT NULL AND receiver_uid <> '') AS gift_tx_with_receiver,
      (SELECT COUNT(*)::int FROM rivo_coin_ledger WHERE reference_id IS NOT NULL AND reference_id <> '') AS ledger_with_ref,
      (SELECT COUNT(*)::int FROM rivo_unified_orders WHERE uid IS NOT NULL AND uid <> '') AS orders_with_uid,
      (SELECT COUNT(*)::int FROM rivo_unified_orders WHERE utr IS NOT NULL AND utr <> '') AS orders_with_utr,
      (SELECT COUNT(*)::int FROM rivo_official_messages WHERE is_read = false) AS unread_official_messages
  `);
  const rel = relRes.rows[0] || {};
  const expectedUsersMissingWallet = Object.keys(store.users || {}).filter((uid) => !store.wallets?.[uid]).length;
  const expectedGiftTxSender = (store.giftTransactions || []).filter((g: any) => Boolean(g?.senderId || g?.senderUid)).length;
  const expectedGiftTxReceiver = (store.giftTransactions || []).filter((g: any) => Boolean(g?.receiverId || g?.receiverUid)).length;
  const expectedLedgerRef = (store.coinLedger || []).filter((e: any) => Boolean(e?.reference || e?.referenceId)).length;
  const expectedOrdersUid = (store.unifiedOrders || []).filter((o: any) => Boolean(o?.uid)).length;
  const expectedOrdersUtr = (store.unifiedOrders || []).filter((o: any) => Boolean(o?.utrNumber || o?.utr)).length;
  const expectedUnreadMsgs = (store.officialMessages || []).filter((m: any) => !Boolean(m?.read ?? m?.isRead)).length;

  if (Number(rel.duplicate_rivo_ids || 0) !== 0) {
    mismatches.push(`duplicateRivoIds: actual=${Number(rel.duplicate_rivo_ids)} expected=0`);
  }
  if (Number(rel.users_missing_wallet || 0) !== expectedUsersMissingWallet) {
    mismatches.push(`usersMissingWallet: actual=${Number(rel.users_missing_wallet || 0)} expected=${expectedUsersMissingWallet}`);
  }
  if (Number(rel.gift_tx_with_sender || 0) !== expectedGiftTxSender) {
    mismatches.push(`giftTxWithSender: actual=${Number(rel.gift_tx_with_sender || 0)} expected=${expectedGiftTxSender}`);
  }
  if (Number(rel.gift_tx_with_receiver || 0) !== expectedGiftTxReceiver) {
    mismatches.push(`giftTxWithReceiver: actual=${Number(rel.gift_tx_with_receiver || 0)} expected=${expectedGiftTxReceiver}`);
  }
  if (Number(rel.ledger_with_ref || 0) !== expectedLedgerRef) {
    mismatches.push(`coinLedgerWithRef: actual=${Number(rel.ledger_with_ref || 0)} expected=${expectedLedgerRef}`);
  }
  if (Number(rel.orders_with_uid || 0) !== expectedOrdersUid) {
    mismatches.push(`ordersWithUid: actual=${Number(rel.orders_with_uid || 0)} expected=${expectedOrdersUid}`);
  }
  if (Number(rel.orders_with_utr || 0) !== expectedOrdersUtr) {
    mismatches.push(`ordersWithUtr: actual=${Number(rel.orders_with_utr || 0)} expected=${expectedOrdersUtr}`);
  }
  if (Number(rel.unread_official_messages || 0) !== expectedUnreadMsgs) {
    mismatches.push(`unreadOfficialMessages: actual=${Number(rel.unread_official_messages || 0)} expected=${expectedUnreadMsgs}`);
  }

  return mismatches;
}

/**
 * Stage 3: Advisory-locked, single-transaction migration with verified backup,
 * server-issued download receipt (never trusts a bare boolean), duplicate guard,
 * exact field mappings, full pre-commit parity check, and automatic rollback.
 */
export async function applyMigrationTransactional(params: {
  confirm: string;
  dryRunSha256: string;
  backupFileName?: string;
  backupDownloadReceipt?: string;
  actorUid?: string | null;
  poolOverride?: MigrationPoolLike;
  schemaSqlOverride?: string;
}): Promise<MigrationApplyResult> {
  if (params.confirm !== MIGRATION_CONFIRM_PHRASE) {
    throw new MigrationServiceError(
      `Confirmation phrase mismatch. Pass confirm="${MIGRATION_CONFIRM_PHRASE}".`,
      400,
      'CONFIRMATION_REQUIRED'
    );
  }
  const expectedSha = String(params.dryRunSha256 || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expectedSha)) {
    throw new MigrationServiceError(
      'Valid 64-character dryRunSha256 from /dry-run is required.',
      400,
      'INVALID_DRY_RUN_SHA256'
    );
  }
  if (!params.backupFileName || !params.backupFileName.trim()) {
    throw new MigrationServiceError(
      'Explicit verified backupFileName from /backup or /dry-run is required before apply.',
      412,
      'BACKUP_REQUIRED'
    );
  }
  const durability = getBackupDurabilityInfo();
  if (migrationInFlight) {
    throw new MigrationServiceError(
      'A migration operation is already running. Duplicate concurrent execution blocked.',
      409,
      'MIGRATION_IN_PROGRESS'
    );
  }

  migrationInFlight = true;
  let pool: MigrationPoolLike | null = null;
  let ownedPool = false;
  let client: PgClientLike | null = null;
  let advisoryLockHeld = false;
  let inTransaction = false;

  try {
    // Strictly require verified backup + manifest (checksum + full isolated restore test passed) matching dryRunSha256
    const verified = verifyBackupManifestAndBytes(params.backupFileName);
    if (verified.manifest.restoreVerifiedAllCounts !== true) {
      throw new MigrationServiceError(
        'Backup manifest predates full-count restore verification. Run /backup or /dry-run again to generate a fresh verified backup.',
        412,
        'BACKUP_NOT_VERIFIED'
      );
    }

    // Never trust a bare boolean — require server-recorded download receipt when storage is ephemeral
    if (durability.offInstanceCopyRequired) {
      const recordedReceipt = String(verified.manifest.downloadReceipt || '').trim().toLowerCase();
      const recordedSha = String(verified.manifest.downloadedSha256 || '').trim().toLowerCase();
      if (!recordedReceipt || recordedSha !== verified.sha256) {
        throw new MigrationServiceError(
          'Verified backup has not been downloaded off-instance yet. Call GET /api/admin/migrations/backup/:backupFileName, save and verify its SHA-256 externally, then pass the X-Backup-Download-Receipt value as backupDownloadReceipt.',
          412,
          'BACKUP_DOWNLOAD_REQUIRED'
        );
      }
      if (!timingSafeHexEqual(String(params.backupDownloadReceipt || ''), recordedReceipt)) {
        throw new MigrationServiceError(
          'Missing or mismatched backupDownloadReceipt. Supply the exact X-Backup-Download-Receipt header returned by GET /api/admin/migrations/backup/:backupFileName.',
          412,
          'DOWNLOAD_RECEIPT_MISMATCH'
        );
      }
    }

    const loaded = {
      store: verified.store,
      sha256: verified.sha256,
      sourceLabel: verified.fileName,
    };

    if (loaded.sha256 !== expectedSha) {
      throw new MigrationServiceError(
        'Backup SHA-256 does not match dryRunSha256. Run /dry-run again and confirm the latest snapshot.',
        409,
        'SNAPSHOT_CHANGED'
      );
    }

    const plan = buildMigrationPlan(loaded.store, loaded.sha256);
    if (!plan.valid) {
      throw new MigrationServiceError(
        `Migration plan validation failed (duplicates/negative wallets detected).`,
        422,
        'PLAN_VALIDATION_FAILED'
      );
    }

    const schemaSql =
      params.schemaSqlOverride ??
      fs.readFileSync(path.resolve(process.cwd(), 'migrations/002_production_rivo_migration.sql'), 'utf8');

    const opened = await openMigrationPool(params.poolOverride);
    pool = opened.pool;
    ownedPool = opened.owned;
    client = await pool.connect();

    // Acquire PostgreSQL session-level advisory lock to guard against concurrent executions
    const lockRes = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock(hashtext($1)) AS locked',
      [ADVISORY_LOCK_KEY]
    );
    if (!Boolean(lockRes.rows[0]?.locked)) {
      throw new MigrationServiceError(
        'Another database migration holds the PostgreSQL advisory lock.',
        409,
        'MIGRATION_LOCKED'
      );
    }
    advisoryLockHeld = true;

    await client.query('BEGIN');
    inTransaction = true;
    await client.query(schemaSql);

    // Duplicate migration guard
    const existingMig = await client.query(
      'SELECT migration_id, source_sha256, applied_at, total_wallet_coins FROM rivo_schema_migrations WHERE migration_id = $1',
      [MIGRATION_ID]
    );
    if ((existingMig.rowCount ?? existingMig.rows.length) > 0) {
      await client.query('ROLLBACK');
      inTransaction = false;
      lastMigrationOutcome = {
        ranAt: new Date().toISOString(),
        mode: 'apply',
        status: 'SKIPPED_ALREADY_APPLIED',
        sourceSha256: loaded.sha256,
        actorUid: params.actorUid || null,
        message: 'Migration 002 already applied; duplicate run prevented safely.',
      };
      return {
        status: 'SKIPPED_ALREADY_APPLIED',
        migrationId: MIGRATION_ID,
        backupFileName: loaded.sourceLabel,
        sourceSha256: loaded.sha256,
        expectedCoins: plan.totalWalletCoins,
        expectedCounts: plan.counts,
        existing: existingMig.rows[0],
        message: 'Migration already applied. Duplicate execution prevented safely.',
        rollbackInstructions: ROLLBACK_INSTRUCTIONS,
      };
    }

    const store = loaded.store;

    // 1. Sequences
    await client.query(
      'INSERT INTO rivo_sequences (name, next_value) VALUES ($1, $2), ($3, $4) ON CONFLICT (name) DO NOTHING',
      [
        'rivo_id_sequence',
        Math.max(100001, Number(store.rivoIdSequence || 100001)),
        'permanent_room_sequence',
        Math.max(1001, Number(store.permanentRoomSequence || 1001)),
      ]
    );

    // 2. Users
    for (const u of Object.values(store.users || {}) as Array<Record<string, any>>) {
      await client.query(
        `INSERT INTO rivo_users (uid, rivo_id, email, email_verified, username, status, admin_role, vip_level, user_level, charm_points, data, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13)
         ON CONFLICT (uid) DO NOTHING`,
        [
          String(u.uid),
          String(u.rivoId || u.uid),
          String(u.email || ''),
          Boolean(u.emailVerified),
          String(u.username || 'RIVO Member'),
          ['ACTIVE', 'SUSPENDED', 'BANNED', 'DELETED'].includes(u.status) ? u.status : 'ACTIVE',
          u.adminRole || null,
          Math.max(0, Math.min(15, Number(u.vipLevel || 0))),
          Math.max(1, Number(u.userLevel || 1)),
          Math.max(0, Math.round(Number(u.charmPoints || 0))),
          JSON.stringify(u),
          toIsoOrNow(u.createdAt),
          toIsoOrNow(u.updatedAt || u.createdAt),
        ]
      );
    }

    // 3. Wallets (including legacy orphan wallets so zero coins are dropped)
    for (const [uid, w] of Object.entries(store.wallets || {}) as Array<[string, Record<string, any>]>) {
      const bal = Math.round(Number(w?.balance || 0));
      if (bal < 0) {
        throw new MigrationServiceError(`Negative wallet balance detected for uid=${uid}`, 422, 'NEGATIVE_WALLET');
      }
      await client.query(
        `INSERT INTO rivo_wallets (uid, balance, total_recharged, total_spent, is_orphan, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (uid) DO NOTHING`,
        [
          uid,
          bal,
          Math.max(0, Math.round(Number(w?.totalRecharged || 0))),
          Math.max(0, Math.round(Number(w?.totalSpent || 0))),
          !store.users?.[uid],
          toIsoOrNow(w?.updatedAt),
        ]
      );
    }

    // 4. Wallet Transactions
    for (const tx of store.walletTransactions || []) {
      await client.query(
        `INSERT INTO rivo_wallet_transactions (id, uid, tx_type, amount, balance_before, balance_after, idempotency_key, reference_id, description, data, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11)
         ON CONFLICT (id) DO NOTHING`,
        [
          String(tx.id),
          String(tx.uid || tx.userId || ''),
          String(tx.type || 'ADJUSTMENT'),
          Math.round(Number(tx.amount || 0)),
          tx.balanceBefore !== undefined ? Math.round(Number(tx.balanceBefore)) : null,
          tx.balanceAfter !== undefined ? Math.round(Number(tx.balanceAfter)) : null,
          tx.idempotencyKey || null,
          tx.referenceId || null,
          String(tx.description || ''),
          JSON.stringify(tx),
          toIsoOrNow(tx.createdAt),
        ]
      );
    }

    // 5. Coin Ledger (supports exact live fields `reference` & `time`)
    for (const entry of store.coinLedger || []) {
      await client.query(
        `INSERT INTO rivo_coin_ledger (id, user_id, entry_type, delta, balance_before, balance_after, reference_id, idempotency_key, data, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)
         ON CONFLICT (id) DO NOTHING`,
        [
          String(entry.id),
          String(entry.userId || entry.uid || ''),
          String(entry.type || 'LEDGER'),
          Math.round(Number(entry.amount ?? entry.delta ?? 0)),
          Math.max(0, Math.round(Number(entry.balanceBefore ?? 0))),
          Math.max(0, Math.round(Number(entry.balanceAfter ?? 0))),
          entry.reference || entry.referenceId || null,
          entry.idempotencyKey || null,
          JSON.stringify(entry),
          toIsoOrNow(entry.time || entry.createdAt),
        ]
      );
    }

    // 6. Idempotency Keys & Used UTRs
    for (const [key, val] of Object.entries(store.usedIdempotencyKeys || {}) as Array<[string, any]>) {
      const resultId = typeof val === 'string' ? val : String(val?.resultId || val?.id || '');
      await client.query(
        `INSERT INTO rivo_used_idempotency_keys (idem_key, result_id, created_at)
         VALUES ($1,$2,$3) ON CONFLICT (idem_key) DO NOTHING`,
        [key, resultId, toIsoOrNow(val?.createdAt)]
      );
    }
    for (const [utr, reqId] of Object.entries(store.usedUtrs || {})) {
      await client.query(
        `INSERT INTO rivo_used_utrs (normalized_utr, payment_request_id)
         VALUES ($1,$2) ON CONFLICT (normalized_utr) DO NOTHING`,
        [utr, String(reqId)]
      );
    }

    // 7. Gifts & Gift Transactions (supports exact live `senderId` & `receiverId`)
    for (const g of store.gifts || []) {
      await client.query(
        `INSERT INTO rivo_gifts (id, name, price, category, is_active, data)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb)
         ON CONFLICT (id) DO NOTHING`,
        [
          String(g.id),
          String(g.name || 'Gift'),
          Math.max(0, Math.round(Number(g.price || 0))),
          String(g.category || 'Classic'),
          g.isActive !== false,
          JSON.stringify(g),
        ]
      );
    }
    for (const gtx of store.giftTransactions || []) {
      await client.query(
        `INSERT INTO rivo_gift_transactions (id, gift_id, sender_uid, receiver_uid, room_id, quantity, total_coins, charm_awarded, data, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)
         ON CONFLICT (id) DO NOTHING`,
        [
          String(gtx.id),
          String(gtx.giftId || ''),
          String(gtx.senderId || gtx.senderUid || ''),
          String(gtx.receiverId || gtx.receiverUid || ''),
          gtx.roomId || null,
          Math.max(1, Number(gtx.quantity || 1)),
          Math.max(0, Math.round(Number(gtx.totalCoins || 0))),
          Math.max(0, Math.round(Number(gtx.charmAwarded || 0))),
          JSON.stringify(gtx),
          toIsoOrNow(gtx.createdAt),
        ]
      );
    }

    // 8. Rooms, Sessions, Orders, VIP Subscriptions, Games, Messages, Audits
    for (const [rid, r] of Object.entries(store.rooms || {}) as Array<[string, Record<string, any>]>) {
      await client.query(
        `INSERT INTO rivo_rooms (id, owner_uid, room_type, status, title, room_level, room_xp, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb) ON CONFLICT (id) DO NOTHING`,
        [
          rid,
          String(r.ownerUid || ''),
          String(r.roomType || 'NORMAL'),
          ['OPEN', 'CLOSED', 'SUSPENDED'].includes(r.status) ? r.status : 'CLOSED',
          String(r.title || ''),
          Math.max(1, Number(r.roomLevel || 1)),
          Math.max(0, Math.round(Number(r.roomXp || 0))),
          JSON.stringify(r),
        ]
      );
    }
    for (const [uid, s] of Object.entries(store.userSessions || {}) as Array<[string, Record<string, any>]>) {
      await client.query(
        `INSERT INTO rivo_user_sessions (uid, active_session_id, active_device_id, revoked_before_token_iat_sec, last_active_at_ms, data, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7) ON CONFLICT (uid) DO NOTHING`,
        [
          uid,
          String(s.activeSessionId || ''),
          String(s.activeDeviceId || ''),
          Number(s.revokedBeforeTokenIatSec || 0),
          Number(s.lastActiveAtMs || 0),
          JSON.stringify(s),
          toIsoOrNow(s.updatedAt),
        ]
      );
    }
    for (const o of store.unifiedOrders || []) {
      const totalCoins = Math.max(
        0,
        Math.round(Number(o.totalCoins ?? Number(o.coins || 0) + Number(o.bonusCoins || 0)))
      );
      await client.query(
        `INSERT INTO rivo_unified_orders (id, uid, order_type, status, amount_inr, total_coins, utr, data, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10) ON CONFLICT (id) DO NOTHING`,
        [
          String(o.orderId || o.id || ''),
          String(o.uid || ''),
          String(o.orderType || 'COIN_PACK'),
          String(o.status || 'PENDING'),
          Math.max(0, Math.round(Number(o.amountInr || 0))),
          totalCoins,
          o.utrNumber || o.utr || null,
          JSON.stringify(o),
          toIsoOrNow(o.createdAt),
          toIsoOrNow(o.updatedAt || o.createdAt),
        ]
      );
    }
    for (const vs of store.vipSubscriptions || []) {
      await client.query(
        `INSERT INTO rivo_vip_subscriptions (id, uid, status, vip_level, expires_at, data, created_at)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7) ON CONFLICT (id) DO NOTHING`,
        [
          String(vs.id),
          String(vs.uid || ''),
          String(vs.status || 'ACTIVE'),
          Number(vs.vipLevel || vs.vipTargetLevel || 0),
          vs.expiresAt ? toIsoOrNow(vs.expiresAt) : null,
          JSON.stringify(vs),
          toIsoOrNow(vs.createdAt),
        ]
      );
    }
    for (const gm of store.gameMatches || []) {
      await client.query(
        `INSERT INTO rivo_game_matches (id, game_id, status, winner_uid, data, created_at)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6) ON CONFLICT (id) DO NOTHING`,
        [
          String(gm.id),
          String(gm.gameId || gm.gameType || 'unknown'),
          String(gm.status || 'FINISHED'),
          gm.winnerUid || null,
          JSON.stringify(gm),
          toIsoOrNow(gm.createdAt),
        ]
      );
    }
    for (const m of store.officialMessages || []) {
      await client.query(
        `INSERT INTO rivo_official_messages (id, user_id, category, is_read, data, created_at)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6) ON CONFLICT (id) DO NOTHING`,
        [
          String(m.id),
          String(m.userId || m.targetUid || ''),
          String(m.category || 'SYSTEM'),
          Boolean(m.read ?? m.isRead),
          JSON.stringify(m),
          toIsoOrNow(m.createdAt),
        ]
      );
    }
    for (const a of store.auditLogs || []) {
      await client.query(
        `INSERT INTO rivo_audit_logs (id, actor_uid, actor_role, action, target_type, target_id, data, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8) ON CONFLICT (id) DO NOTHING`,
        [
          String(a.id),
          a.actorUid || null,
          a.actorRole || null,
          String(a.action || 'AUDIT'),
          a.targetType || null,
          a.targetId || null,
          JSON.stringify(a),
          toIsoOrNow(a.createdAt),
        ]
      );
    }

    // 9. Progression streams
    const streams: Array<[string, any[]]> = [
      ['CHARM', store.charmHistory || []],
      ['VIP_POINTS', store.vipPointsHistory || []],
      ['USER_LEVEL', store.userLevelHistory || []],
      ['LEVEL_LEDGER', store.levelPointsLedger || []],
      ['ROOM_EXP', store.roomExpHistory || []],
      ['GUARD_LEDGER', store.guardLedger || []],
    ];
    for (const [streamName, rows] of streams) {
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const rowId = String(row?.id || `${streamName.toLowerCase()}_${i}_${crypto.createHash('sha1').update(JSON.stringify(row)).digest('hex').slice(0, 8)}`);
        await client.query(
          `INSERT INTO rivo_progression_events (id, stream, uid, data, created_at)
           VALUES ($1,$2,$3,$4::jsonb,$5) ON CONFLICT (id) DO NOTHING`,
          [rowId, streamName, String(row?.uid || row?.userId || ''), JSON.stringify(row), toIsoOrNow(row?.createdAt || row?.time)]
        );
      }
    }

    // 10. Zero-loss JSONB preservation for remaining top-level collection keys
    for (const [key, val] of Object.entries(store)) {
      if (SPECIAL_NORMALIZED_KEYS.has(key)) continue;
      const itemCount = Array.isArray(val) ? val.length : val && typeof val === 'object' ? Object.keys(val).length : 1;
      await client.query(
        `INSERT INTO rivo_store_collections (collection_key, payload, item_count)
         VALUES ($1,$2::jsonb,$3) ON CONFLICT (collection_key) DO NOTHING`,
        [key, JSON.stringify(val ?? null), itemCount]
      );
    }

    // 11. Full pre-commit parity verification (counts + per-user balances + orphan flags + relationships + duplicates)
    const actual = await queryLiveParitySnapshot(client);
    const mismatches = [
      ...collectParityMismatches(actual, plan),
      ...(await collectDeepParityMismatches(client, store)),
    ];
    if (mismatches.length > 0) {
      throw new MigrationServiceError(
        `Pre-commit parity mismatch; transaction rolled back: ${mismatches.join('; ')}`,
        500,
        'PARITY_MISMATCH_ROLLED_BACK'
      );
    }

    await client.query(
      `INSERT INTO rivo_schema_migrations (migration_id, source_sha256, record_counts, total_wallet_coins, notes)
       VALUES ($1,$2,$3::jsonb,$4,$5)`,
      [
        MIGRATION_ID,
        loaded.sha256,
        JSON.stringify(plan.counts),
        plan.totalWalletCoins,
        'Applied via SUPER_ADMIN one-time migration endpoint with verified backup & parity check.',
      ]
    );

    await client.query('COMMIT');
    inTransaction = false;

    lastMigrationOutcome = {
      ranAt: new Date().toISOString(),
      mode: 'apply',
      status: 'APPLIED_AND_VERIFIED',
      sourceSha256: loaded.sha256,
      actorUid: params.actorUid || null,
      message: `Migration ${MIGRATION_ID} applied & verified (${plan.counts.users} users, ${plan.totalWalletCoins} coins). Set ENABLE_ADMIN_MIGRATION_ENDPOINT=false on Render to lock.`,
    };

    return {
      status: 'APPLIED_AND_VERIFIED',
      migrationId: MIGRATION_ID,
      backupFileName: loaded.sourceLabel,
      sourceSha256: loaded.sha256,
      expectedCoins: plan.totalWalletCoins,
      expectedCounts: plan.counts,
      actual,
      message: 'Migration applied transactionally and passed full pre-commit parity verification.',
      rollbackInstructions: ROLLBACK_INSTRUCTIONS,
    };
  } catch (err) {
    if (client && inTransaction) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    const safeMsg = sanitizeMigrationError(err);
    lastMigrationOutcome = {
      ranAt: new Date().toISOString(),
      mode: 'apply',
      status: 'ROLLED_BACK',
      sourceSha256: expectedSha,
      actorUid: params.actorUid || null,
      message: safeMsg,
    };
    if (err instanceof MigrationServiceError) throw err;
    throw new MigrationServiceError(`Migration failed and rolled back cleanly: ${safeMsg}`, 500, 'MIGRATION_FAILED_ROLLED_BACK');
  } finally {
    if (client && advisoryLockHeld) {
      try {
        await client.query('SELECT pg_advisory_unlock(hashtext($1))', [ADVISORY_LOCK_KEY]);
      } catch {
        // ignore unlock error
      }
    }
    if (client) {
      try {
        client.release();
      } catch {
        // ignore release error
      }
    }
    if (pool && ownedPool) {
      try {
        await pool.end();
      } catch {
        // ignore pool end error
      }
    }
    migrationInFlight = false;
  }
}

/**
 * Stage 4: Read-only independent parity verification against PostgreSQL.
 */
export async function verifyMigrationParity(params?: {
  backupFileName?: string;
  actorUid?: string | null;
  poolOverride?: MigrationPoolLike;
}): Promise<MigrationVerifyResult> {
  const loaded = loadBackupOrSourceForVerify(params?.backupFileName);
  const plan = buildMigrationPlan(loaded.store, loaded.sha256);

  let opened: { pool: MigrationPoolLike; owned: boolean };
  try {
    opened = await openMigrationPool(params?.poolOverride);
  } catch (err) {
    return {
      status: 'NOT_CONNECTED',
      migrationId: MIGRATION_ID,
      sourceSha256: loaded.sha256,
      expectedCoins: plan.totalWalletCoins,
      expectedCounts: plan.counts,
      expectedSqlFunctions: 3,
      actual: null,
      mismatches: [sanitizeMigrationError(err)],
      migrationRecord: null,
    };
  }

  try {
    const actual = await queryLiveParitySnapshot(opened.pool);
    const mismatches = [
      ...collectParityMismatches(actual, plan),
      ...(await collectDeepParityMismatches(opened.pool, loaded.store)),
    ];
    let migrationRecord: Record<string, unknown> | null = null;
    try {
      const migRes = await opened.pool.query(
        'SELECT migration_id, source_sha256, applied_at, total_wallet_coins FROM rivo_schema_migrations WHERE migration_id = $1 LIMIT 1',
        [MIGRATION_ID]
      );
      migrationRecord = migRes.rows[0] || null;
    } catch {
      migrationRecord = null;
    }
    const status = mismatches.length === 0 ? 'VERIFIED_PARITY' : 'PARITY_MISMATCH';
    lastMigrationOutcome = {
      ranAt: new Date().toISOString(),
      mode: 'verify',
      status,
      sourceSha256: loaded.sha256,
      actorUid: params?.actorUid || null,
      message: status === 'VERIFIED_PARITY' ? 'Parity check passed 100%.' : `Parity mismatch: ${mismatches.join('; ')}`,
    };
    return {
      status,
      migrationId: MIGRATION_ID,
      sourceSha256: loaded.sha256,
      expectedCoins: plan.totalWalletCoins,
      expectedCounts: plan.counts,
      expectedSqlFunctions: 3,
      actual,
      mismatches,
      migrationRecord,
    };
  } finally {
    if (opened.owned) {
      await opened.pool.end().catch(() => {});
    }
  }
}

export async function getAdminMigrationStatus() {
  const backupDir = getBackupDir();
  let backupFiles: string[] = [];
  if (fs.existsSync(backupDir)) {
    backupFiles = fs
      .readdirSync(backupDir)
      .filter((f) => /^rivo-store-.*\.json$/.test(f) && !f.endsWith('.manifest.json'))
      .sort()
      .reverse();
  }
  const postgres = await checkPostgresHealth();
  return {
    migrationId: MIGRATION_ID,
    endpointEnabled: isAdminMigrationEndpointEnabled(),
    enableEnvVar: 'ENABLE_ADMIN_MIGRATION_ENDPOINT',
    confirmPhraseRequired: MIGRATION_CONFIRM_PHRASE,
    migrationInFlight,
    singleInstanceRecommended: true,
    automaticStartupMigration: false,
    backupCount: backupFiles.length,
    latestBackupFileName: backupFiles[0] || null,
    backupDurability: getBackupDurabilityInfo(),
    lastDryRun: lastDryRunSummary,
    lastOutcome: lastMigrationOutcome,
    postgres: {
      configured: postgres.configured,
      connected: postgres.connected,
      state: postgres.state,
      migrationApplied: postgres.migrationApplied,
      migrationId: postgres.migrationId,
      latencyMs: postgres.latencyMs,
      reason: postgres.connected ? null : postgres.reason,
    },
    rollbackInstructions: ROLLBACK_INSTRUCTIONS,
  };
}
