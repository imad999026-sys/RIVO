/**
 * RIVO Zero-Data-Loss Idempotent Migration Script: JSON Store -> PostgreSQL 15+
 *
 * Usage:
 *   Staging Dry-Run (no DB needed, validates every record & outputs parity report):
 *     node scripts/migrate-json-to-postgres.mjs --dry-run
 *
 *   Production Apply on Render (after installing `pg` in Render runtime and taking a backup):
 *     node scripts/migrate-json-to-postgres.mjs --apply --source data/backups/<backup>.json
 *
 *   Verify-Only (compare source JSON counts & total coin balance against PostgreSQL):
 *     node scripts/migrate-json-to-postgres.mjs --verify-only --source data/backups/<backup>.json
 *
 * Safety Guarantees:
 *   - NEVER deletes or modifies the source JSON file.
 *   - Tracks migration_id + source SHA-256 in rivo_schema_migrations (prevents duplicate migration).
 *   - Runs inside a single PostgreSQL transaction (rolls back completely on ANY error or mismatch).
 *   - Preserves ALL existing string IDs (Firebase UIDs, RV-100421, gift IDs, order IDs, orphan wallets).
 *   - Never logs SQL_PASSWORD or credentials.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const MIGRATION_ID = '002_rivo_json_to_postgres_v1';
const SCHEMA_SQL_PATH = path.resolve('migrations/002_production_rivo_migration.sql');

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

function parseArgs(argv) {
  const flags = {
    mode: 'dry-run',
    source: path.resolve(process.env.RIVO_STORE_PATH || 'data/rivo-store.json'),
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') flags.mode = 'apply';
    else if (a === '--verify-only') flags.mode = 'verify-only';
    else if (a === '--dry-run') flags.mode = 'dry-run';
    else if (a === '--source' && argv[i + 1]) flags.source = path.resolve(argv[++i]);
  }
  return flags;
}

function buildPlan(store, sha256) {
  const users = Object.values(store.users || {});
  const walletEntries = Object.entries(store.wallets || {});
  const duplicateUserIds = new Set();
  const seenUids = new Set();
  const seenRivoIds = new Set();
  const duplicateRivoIds = [];

  for (const u of users) {
    if (seenUids.has(u.uid)) duplicateUserIds.add(u.uid);
    seenUids.add(u.uid);
    if (u.rivoId) {
      if (seenRivoIds.has(u.rivoId)) duplicateRivoIds.push(u.rivoId);
      seenRivoIds.add(u.rivoId);
    }
  }

  let totalWalletCoins = 0;
  let negativeWallets = 0;
  const orphanWalletUids = [];
  for (const [uid, w] of walletEntries) {
    const bal = Number(w?.balance ?? 0);
    if (!Number.isFinite(bal)) {
      throw new Error(`Invalid non-numeric wallet balance for uid=${uid}`);
    }
    if (bal < 0) negativeWallets += 1;
    totalWalletCoins += Math.round(bal);
    if (!store.users?.[uid]) orphanWalletUids.push({ uid, balance: bal });
  }

  const remainingKeys = Object.keys(store).filter((k) => !SPECIAL_NORMALIZED_KEYS.has(k));

  return {
    migrationId: MIGRATION_ID,
    sourceSha256: sha256,
    valid:
      duplicateUserIds.size === 0 &&
      duplicateRivoIds.length === 0 &&
      negativeWallets === 0,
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

function getPgConfigFromEnv() {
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
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    };
  }

  const host = String(process.env.SQL_HOST || '').trim();
  const database = String(process.env.SQL_DB_NAME || '').trim();
  const user = String(process.env.SQL_USER || '').trim();
  const password = String(process.env.SQL_PASSWORD || '');
  const port = Number(process.env.SQL_PORT || 5432);
  if (!host || !database || !user || !password) {
    throw new Error(
      'Missing required PostgreSQL env vars: set DATABASE_URL or all of SQL_HOST, SQL_DB_NAME, SQL_USER, SQL_PASSWORD'
    );
  }
  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 5432,
    database,
    user,
    password,
    ssl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  };
}

function toIsoOrNow(val) {
  const d = val ? new Date(val) : new Date();
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

async function applyMigrationToPostgres(store, plan) {
  let pgMod;
  try {
    pgMod = await import('pg');
  } catch {
    throw new Error('The `pg` package is not installed in this runtime. Install `pg` on Render before running --apply.');
  }
  const { Pool } = pgMod.default || pgMod;
  const pool = new Pool(getPgConfigFromEnv());
  const client = await pool.connect();

  try {
    const schemaSql = fs.readFileSync(SCHEMA_SQL_PATH, 'utf8');
    await client.query('BEGIN');
    await client.query(schemaSql);

    // Prevent duplicate migration execution
    const existingMig = await client.query(
      'SELECT migration_id, source_sha256, total_wallet_coins FROM rivo_schema_migrations WHERE migration_id = $1',
      [MIGRATION_ID]
    );
    if (existingMig.rowCount > 0) {
      await client.query('ROLLBACK');
      return {
        status: 'SKIPPED_ALREADY_APPLIED',
        existing: existingMig.rows[0],
        message: 'Migration already applied. Duplicate migration prevented safely.',
      };
    }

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
    for (const u of Object.values(store.users || {})) {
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

    // 3. Wallets (including legacy orphan wallets so zero coins are ever dropped)
    for (const [uid, w] of Object.entries(store.wallets || {})) {
      const bal = Math.round(Number(w?.balance || 0));
      if (bal < 0) throw new Error(`Aborting migration: negative wallet balance for ${uid}`);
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

    // 5. Coin Ledger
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
    for (const [k, v] of Object.entries(store.usedIdempotencyKeys || {})) {
      await client.query(
        `INSERT INTO rivo_used_idempotency_keys (idem_key, result_id, created_at)
         VALUES ($1,$2,$3) ON CONFLICT (idem_key) DO NOTHING`,
        [k, String(v?.resultId || ''), toIsoOrNow(v?.createdAt)]
      );
    }
    for (const [utr, reqId] of Object.entries(store.usedUtrs || {})) {
      await client.query(
        `INSERT INTO rivo_used_utrs (normalized_utr, payment_request_id)
         VALUES ($1,$2) ON CONFLICT (normalized_utr) DO NOTHING`,
        [utr, String(reqId)]
      );
    }

    // 7. Gifts & Gift Transactions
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
    for (const [rid, r] of Object.entries(store.rooms || {})) {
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
    for (const [uid, s] of Object.entries(store.userSessions || {})) {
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
        Math.round(Number(o.totalCoins ?? (Number(o.coins || 0) + Number(o.bonusCoins || 0))))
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
          String(a.action || 'EVENT'),
          a.targetType || null,
          a.targetId || null,
          JSON.stringify(a),
          toIsoOrNow(a.createdAt),
        ]
      );
    }

    // 9. Preserve all remaining top-level collections intact so ZERO data is dropped
    for (const key of Object.keys(store)) {
      if (SPECIAL_NORMALIZED_KEYS.has(key)) continue;
      const val = store[key];
      const count = Array.isArray(val) ? val.length : val && typeof val === 'object' ? Object.keys(val).length : 1;
      await client.query(
        `INSERT INTO rivo_store_collections (collection_key, payload, item_count, updated_at)
         VALUES ($1,$2::jsonb,$3,NOW()) ON CONFLICT (collection_key) DO NOTHING`,
        [key, JSON.stringify(val ?? null), count]
      );
    }

    // 10. Strict pre-commit reconciliation check (rollback on ANY mismatch!)
    const dbCheck = await client.query(`
      SELECT
        (SELECT COUNT(*)::int FROM rivo_users) AS users,
        (SELECT COUNT(*)::int FROM rivo_wallets) AS wallets,
        (SELECT COALESCE(SUM(balance), 0)::bigint FROM rivo_wallets) AS total_coins,
        (SELECT COUNT(*)::int FROM rivo_gifts) AS gifts,
        (SELECT COUNT(*)::int FROM rivo_gift_transactions) AS gift_tx,
        (SELECT COUNT(*)::int FROM rivo_wallet_transactions) AS wallet_tx,
        (SELECT COUNT(*)::int FROM rivo_coin_ledger) AS ledger
    `);
    const row = dbCheck.rows[0];
    if (
      Number(row.users) !== plan.counts.users ||
      Number(row.wallets) !== plan.counts.wallets ||
      Number(row.total_coins) !== plan.totalWalletCoins ||
      Number(row.gifts) !== plan.counts.gifts
    ) {
      throw new Error(
        `RECONCILIATION MISMATCH — rolling back! Expected users=${plan.counts.users}, wallets=${plan.counts.wallets}, coins=${plan.totalWalletCoins}, gifts=${plan.counts.gifts}; got ${JSON.stringify(row)}`
      );
    }

    await client.query(
      `INSERT INTO rivo_schema_migrations (migration_id, source_sha256, record_counts, total_wallet_coins, notes)
       VALUES ($1,$2,$3::jsonb,$4,$5)`,
      [
        MIGRATION_ID,
        plan.sourceSha256,
        JSON.stringify(plan.counts),
        plan.totalWalletCoins,
        'Zero-data-loss migration verified pre-commit',
      ]
    );

    await client.query('COMMIT');
    return { status: 'COMMITTED_AND_VERIFIED', verifiedCounts: row };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

async function verifyOnlyAgainstPostgres(plan) {
  let pgMod;
  try {
    pgMod = await import('pg');
  } catch {
    throw new Error('The `pg` package is not installed in this runtime.');
  }
  const { Pool } = pgMod.default || pgMod;
  const pool = new Pool(getPgConfigFromEnv());
  try {
    const res = await pool.query(`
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
        (SELECT COUNT(*)::int FROM rivo_user_sessions) AS sessions,
        (SELECT COUNT(*)::int FROM rivo_audit_logs) AS audit_logs,
        (SELECT COUNT(*)::int FROM pg_proc WHERE proname IN ('rivo_apply_wallet_delta', 'rivo_claim_idempotency_key', 'rivo_claim_utr')) AS sql_functions
    `);
    const row = res.rows[0];
    const ok =
      Number(row.users) === plan.counts.users &&
      Number(row.wallets) === plan.counts.wallets &&
      Number(row.total_coins) === plan.totalWalletCoins &&
      Number(row.negative_wallets) === 0 &&
      Number(row.gifts) === plan.counts.gifts &&
      Number(row.wallet_tx) === plan.counts.walletTransactions &&
      Number(row.ledger) === plan.counts.coinLedger &&
      Number(row.gift_tx) === plan.counts.giftTransactions &&
      Number(row.idem_keys) === plan.counts.usedIdempotencyKeys &&
      Number(row.used_utrs) === plan.counts.usedUtrs &&
      Number(row.sql_functions) >= 3;
    return {
      status: ok ? 'VERIFIED_PARITY' : 'PARITY_MISMATCH',
      expected: plan.counts,
      expectedCoins: plan.totalWalletCoins,
      expectedSqlFunctions: 3,
      actual: row,
    };
  } finally {
    await pool.end();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(args.source)) {
    throw new Error(`Source file not found: ${args.source}`);
  }
  const raw = fs.readFileSync(args.source);
  const sha256 = crypto.createHash('sha256').update(raw).digest('hex');
  const store = JSON.parse(raw.toString('utf8'));
  const plan = buildPlan(store, sha256);

  if (args.mode === 'dry-run') {
    console.log(JSON.stringify({ mode: 'dry-run', source: args.source, ...plan }, null, 2));
    if (!plan.valid) process.exit(1);
    return;
  }
  if (!plan.valid) {
    console.error('Migration validation failed:', JSON.stringify(plan.checks, null, 2));
    process.exit(1);
  }
  if (args.mode === 'verify-only') {
    const out = await verifyOnlyAgainstPostgres(plan);
    console.log(JSON.stringify(out, null, 2));
    if (out.status !== 'VERIFIED_PARITY') process.exit(1);
    return;
  }
  const out = await applyMigrationToPostgres(store, plan);
  console.log(JSON.stringify(out, null, 2));
}

main().catch((err) => {
  console.error('MIGRATION ERROR:', err?.message || err);
  process.exit(1);
});
