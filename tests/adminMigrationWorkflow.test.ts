/**
 * Comprehensive local tests for the locked SUPER_ADMIN one-time PostgreSQL migration workflow.
 * Runs strictly against an isolated /tmp copy of the verified backup and an in-memory
 * transactional PostgreSQL double — NEVER modifies data/rivo-store.json or any live database.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  MIGRATION_CONFIRM_PHRASE,
  MIGRATION_ID,
  MigrationServiceError,
  applyMigrationTransactional,
  createVerifiedJsonBackup,
  getAdminMigrationStatus,
  getBackupDurabilityInfo,
  isAdminMigrationEndpointEnabled,
  readVerifiedBackupForDownload,
  runMigrationDryRun,
  sanitizeMigrationError,
  verifyMigrationParity,
  type MigrationPoolLike,
} from '../server/postgresMigrationService.ts';

function createTransactionalMigrationPoolDouble(options?: {
  failOnInsert?: string;
  lockAlreadyHeld?: boolean;
}) {
  const tables = () => ({
    migrations: new Map<string, Record<string, unknown>>(),
    users: new Map<string, Record<string, unknown>>(),
    wallets: new Map<string, { balance: number; isOrphan: boolean }>(),
    walletTransactions: new Map<string, Record<string, unknown>>(),
    coinLedger: new Map<string, { ref: string | null; createdAt: string }>(),
    idemKeys: new Map<string, string>(),
    utrs: new Map<string, string>(),
    gifts: new Map<string, Record<string, unknown>>(),
    giftTransactions: new Map<string, { sender: string; receiver: string }>(),
    rooms: new Map<string, Record<string, unknown>>(),
    sessions: new Map<string, Record<string, unknown>>(),
    orders: new Map<string, { uid: string; utr: string | null; coins: number }>(),
    vipSubs: new Map<string, Record<string, unknown>>(),
    games: new Map<string, Record<string, unknown>>(),
    officialMessages: new Map<string, { isRead: boolean }>(),
    auditLogs: new Map<string, Record<string, unknown>>(),
    progression: new Map<string, Record<string, unknown>>(),
    collections: new Map<string, Record<string, unknown>>(),
  });

  let committed = tables();
  let working: ReturnType<typeof tables> | null = null;
  let rollbacks = 0;
  let commits = 0;
  let lockHeld = Boolean(options?.lockAlreadyHeld);
  let insertCount = 0;

  const cloneTables = (src: ReturnType<typeof tables>) => ({
    migrations: new Map(src.migrations),
    users: new Map(src.users),
    wallets: new Map(src.wallets),
    walletTransactions: new Map(src.walletTransactions),
    coinLedger: new Map(src.coinLedger),
    idemKeys: new Map(src.idemKeys),
    utrs: new Map(src.utrs),
    gifts: new Map(src.gifts),
    giftTransactions: new Map(src.giftTransactions),
    rooms: new Map(src.rooms),
    sessions: new Map(src.sessions),
    orders: new Map(src.orders),
    vipSubs: new Map(src.vipSubs),
    games: new Map(src.games),
    officialMessages: new Map(src.officialMessages),
    auditLogs: new Map(src.auditLogs),
    progression: new Map(src.progression),
    collections: new Map(src.collections),
  });

  const active = () => working || committed;

  const execQuery = async (text: string, values: unknown[] = []) => {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (sql.includes('pg_try_advisory_lock')) {
      if (lockHeld) return { rows: [{ locked: false }], rowCount: 1 };
      lockHeld = true;
      return { rows: [{ locked: true }], rowCount: 1 };
    }
    if (sql.includes('pg_advisory_unlock')) {
      lockHeld = false;
      return { rows: [{ pg_advisory_unlock: true }], rowCount: 1 };
    }
    if (sql === 'BEGIN') {
      working = cloneTables(committed);
      return { rows: [], rowCount: 0 };
    }
    if (sql === 'COMMIT') {
      if (working) committed = working;
      working = null;
      commits += 1;
      return { rows: [], rowCount: 0 };
    }
    if (sql === 'ROLLBACK') {
      working = null;
      rollbacks += 1;
      return { rows: [], rowCount: 0 };
    }
    if (sql.startsWith('--') || sql.includes('CREATE TABLE')) {
      return { rows: [], rowCount: 0 };
    }

    const t = active();

    if (sql.startsWith('SELECT migration_id') && sql.includes('FROM rivo_schema_migrations')) {
      const m = t.migrations.get(String(values[0]));
      return { rows: m ? [m] : [], rowCount: m ? 1 : 0 };
    }
    if (sql.startsWith('INSERT INTO rivo_schema_migrations')) {
      t.migrations.set(String(values[0]), {
        migration_id: values[0],
        source_sha256: values[1],
        total_wallet_coins: values[3],
        applied_at: new Date().toISOString(),
      });
      return { rows: [], rowCount: 1 };
    }

    if (options?.failOnInsert && sql.includes(`INSERT INTO ${options.failOnInsert}`)) {
      insertCount += 1;
      throw new Error(`Simulated failure inserting into ${options.failOnInsert}`);
    }

    if (sql.startsWith('INSERT INTO rivo_users')) {
      t.users.set(String(values[0]), { uid: values[0], rivoId: values[1] });
    } else if (sql.startsWith('INSERT INTO rivo_wallets')) {
      t.wallets.set(String(values[0]), { balance: Number(values[1]), isOrphan: Boolean(values[4]) });
    } else if (sql.startsWith('INSERT INTO rivo_wallet_transactions')) {
      t.walletTransactions.set(String(values[0]), { id: values[0] });
    } else if (sql.startsWith('INSERT INTO rivo_coin_ledger')) {
      t.coinLedger.set(String(values[0]), {
        ref: values[6] ? String(values[6]) : null,
        createdAt: String(values[9]),
      });
    } else if (sql.startsWith('INSERT INTO rivo_used_idempotency_keys')) {
      t.idemKeys.set(String(values[0]), String(values[1]));
    } else if (sql.startsWith('INSERT INTO rivo_used_utrs')) {
      t.utrs.set(String(values[0]), String(values[1]));
    } else if (sql.startsWith('INSERT INTO rivo_gifts')) {
      t.gifts.set(String(values[0]), { id: values[0] });
    } else if (sql.startsWith('INSERT INTO rivo_gift_transactions')) {
      t.giftTransactions.set(String(values[0]), {
        sender: String(values[2]),
        receiver: String(values[3]),
      });
    } else if (sql.startsWith('INSERT INTO rivo_rooms')) {
      t.rooms.set(String(values[0]), { id: values[0] });
    } else if (sql.startsWith('INSERT INTO rivo_user_sessions')) {
      t.sessions.set(String(values[0]), { uid: values[0] });
    } else if (sql.startsWith('INSERT INTO rivo_unified_orders')) {
      t.orders.set(String(values[0]), {
        uid: String(values[1] || ''),
        utr: values[6] ? String(values[6]) : null,
        coins: Number(values[5]),
      });
    } else if (sql.startsWith('INSERT INTO rivo_vip_subscriptions')) {
      t.vipSubs.set(String(values[0]), { id: values[0] });
    } else if (sql.startsWith('INSERT INTO rivo_game_matches')) {
      t.games.set(String(values[0]), { id: values[0] });
    } else if (sql.startsWith('INSERT INTO rivo_official_messages')) {
      t.officialMessages.set(String(values[0]), { isRead: Boolean(values[3]) });
    } else if (sql.startsWith('INSERT INTO rivo_audit_logs')) {
      t.auditLogs.set(String(values[0]), { id: values[0] });
    } else if (sql.startsWith('INSERT INTO rivo_progression_events')) {
      t.progression.set(String(values[0]), { id: values[0] });
    } else if (sql.startsWith('INSERT INTO rivo_store_collections')) {
      t.collections.set(String(values[0]), { key: values[0] });
    } else if (sql.includes('AS sql_functions')) {
      let totalCoins = 0;
      let neg = 0;
      for (const w of t.wallets.values()) {
        totalCoins += w.balance;
        if (w.balance < 0) neg += 1;
      }
      return {
        rows: [
          {
            users: t.users.size,
            wallets: t.wallets.size,
            total_coins: totalCoins,
            negative_wallets: neg,
            gifts: t.gifts.size,
            wallet_tx: t.walletTransactions.size,
            ledger: t.coinLedger.size,
            gift_tx: t.giftTransactions.size,
            idem_keys: t.idemKeys.size,
            used_utrs: t.utrs.size,
            rooms: t.rooms.size,
            sessions: t.sessions.size,
            orders: t.orders.size,
            vip_subs: t.vipSubs.size,
            game_matches: t.games.size,
            official_messages: t.officialMessages.size,
            audit_logs: t.auditLogs.size,
            progression_events: t.progression.size,
            store_collections: t.collections.size,
            sql_functions: 3,
          },
        ],
        rowCount: 1,
      };
    } else if (sql.startsWith('SELECT uid, balance, is_orphan FROM rivo_wallets')) {
      const rows = Array.from(t.wallets.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([uid, w]) => ({ uid, balance: w.balance, is_orphan: w.isOrphan }));
      return { rows, rowCount: rows.length };
    } else if (sql.includes('AS duplicate_rivo_ids')) {
      const rivoIds = new Set(Array.from(t.users.values()).map((u) => String(u.rivoId || '')));
      let usersMissingWallet = 0;
      for (const uid of t.users.keys()) {
        if (!t.wallets.has(uid)) usersMissingWallet += 1;
      }
      const giftTxSender = Array.from(t.giftTransactions.values()).filter((g) => Boolean(g.sender)).length;
      const giftTxReceiver = Array.from(t.giftTransactions.values()).filter((g) => Boolean(g.receiver)).length;
      const ledgerRef = Array.from(t.coinLedger.values()).filter((l) => Boolean(l.ref)).length;
      const ordersUid = Array.from(t.orders.values()).filter((o) => Boolean(o.uid)).length;
      const ordersUtr = Array.from(t.orders.values()).filter((o) => Boolean(o.utr)).length;
      const unreadMsgs = Array.from(t.officialMessages.values()).filter((m) => !m.isRead).length;
      return {
        rows: [
          {
            duplicate_rivo_ids: t.users.size - rivoIds.size,
            users_missing_wallet: usersMissingWallet,
            gift_tx_with_sender: giftTxSender,
            gift_tx_with_receiver: giftTxReceiver,
            ledger_with_ref: ledgerRef,
            orders_with_uid: ordersUid,
            orders_with_utr: ordersUtr,
            unread_official_messages: unreadMsgs,
          },
        ],
        rowCount: 1,
      };
    }

    return { rows: [], rowCount: 1 };
  };

  const pool: MigrationPoolLike = {
    query: execQuery as MigrationPoolLike['query'],
    async connect() {
      return {
        query: execQuery as MigrationPoolLike['query'],
        release() {},
      };
    },
    async end() {},
  };

  return {
    pool,
    getState: () => ({ committed, commits, rollbacks, lockHeld, insertCount }),
    mutateCommittedWalletForTest: (uid: string, balance: number) => {
      const w = committed.wallets.get(uid);
      if (w) committed.wallets.set(uid, { ...w, balance });
    },
  };
}

async function run() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rivo-adm-mig-test-'));
  const origStorePath = path.resolve('data/rivo-store.json');
  const origBuf = fs.readFileSync(origStorePath);
  const origSha = crypto.createHash('sha256').update(origBuf).digest('hex');

  const tmpStore = path.join(tmpDir, 'rivo-store.json');
  const tmpBackups = path.join(tmpDir, 'backups');
  fs.copyFileSync(origStorePath, tmpStore);

  process.env.RIVO_STORE_PATH = tmpStore;
  process.env.RIVO_BACKUP_DIR = tmpBackups;
  delete process.env.ENABLE_ADMIN_MIGRATION_ENDPOINT;

  try {
    // 1. Endpoint disabled by default
    assert.equal(isAdminMigrationEndpointEnabled(), false);
    process.env.ENABLE_ADMIN_MIGRATION_ENDPOINT = 'false';
    assert.equal(isAdminMigrationEndpointEnabled(), false);
    process.env.ENABLE_ADMIN_MIGRATION_ENDPOINT = 'true';
    assert.equal(isAdminMigrationEndpointEnabled(), true);
    delete process.env.ENABLE_ADMIN_MIGRATION_ENDPOINT;
    const status = await getAdminMigrationStatus();
    assert.equal(status.endpointEnabled, false);
    assert.equal(status.automaticStartupMigration, false);
    assert.equal(status.backupDurability.survivesRedeployOrRestart, false);
    assert.equal(status.backupDurability.offInstanceCopyRequired, true);
    assert.equal(getBackupDurabilityInfo().storageType, 'local-ephemeral-disk');
    console.log('PASS 1: ENABLE_ADMIN_MIGRATION_ENDPOINT disabled by default & local disk honestly marked ephemeral');

    // 2. Backup + checksum + isolated restore test
    const backup = createVerifiedJsonBackup('test_super_admin');
    assert.equal(backup.backupChecksumMatch, true);
    assert.equal(backup.isolatedRestoreTestPassed, true);
    assert.equal(backup.sha256, origSha);
    console.log('PASS 2: Verified backup + SHA-256 checksum + isolated restore test passed');

    // 3. Dry-run (0 DB writes)
    const dryRun = runMigrationDryRun('test_super_admin');
    assert.equal(dryRun.mode, 'dry-run');
    assert.equal(dryRun.databaseWritesPerformed, false);
    assert.equal(dryRun.plan.valid, true);
    assert.equal(dryRun.plan.totalWalletCoins, 7985);
    assert.equal(dryRun.plan.counts.users, 2);
    console.log('PASS 3: Dry-run validated all records (2 users, 7,985 coins, 0 DB writes)');

    // 4. Reject bad confirm phrase, missing backupFileName, un-downloaded backup, forged receipt, bad manifest & mismatched SHA-256
    const db1 = createTransactionalMigrationPoolDouble();
    await assert.rejects(
      () =>
        applyMigrationTransactional({
          confirm: 'WRONG',
          dryRunSha256: dryRun.sha256,
          backupFileName: dryRun.backupFileName,
          poolOverride: db1.pool,
          schemaSqlOverride: '-- noop',
        }),
      (err: unknown) => err instanceof MigrationServiceError && err.code === 'CONFIRMATION_REQUIRED'
    );
    await assert.rejects(
      () =>
        applyMigrationTransactional({
          confirm: MIGRATION_CONFIRM_PHRASE,
          dryRunSha256: dryRun.sha256,
          poolOverride: db1.pool,
          schemaSqlOverride: '-- noop',
        }),
      (err: unknown) => err instanceof MigrationServiceError && err.code === 'BACKUP_REQUIRED'
    );
    // Must fail before backup download even if caller tries sending an old bare boolean
    await assert.rejects(
      () =>
        applyMigrationTransactional({
          confirm: MIGRATION_CONFIRM_PHRASE,
          dryRunSha256: dryRun.sha256,
          backupFileName: dryRun.backupFileName,
          poolOverride: db1.pool,
          schemaSqlOverride: '-- noop',
        }),
      (err: unknown) => err instanceof MigrationServiceError && err.code === 'BACKUP_DOWNLOAD_REQUIRED'
    );
    // Unverified backup (no manifest) must be blocked
    const unverifiedName = 'rivo-store-unverified-test.json';
    fs.copyFileSync(tmpStore, path.join(tmpBackups, unverifiedName));
    await assert.rejects(
      () =>
        applyMigrationTransactional({
          confirm: MIGRATION_CONFIRM_PHRASE,
          dryRunSha256: dryRun.sha256,
          backupFileName: unverifiedName,
          poolOverride: db1.pool,
          schemaSqlOverride: '-- noop',
        }),
      (err: unknown) => err instanceof MigrationServiceError && err.code === 'BACKUP_MANIFEST_MISSING'
    );
    // Verified download returns exact bytes matching SHA-256 + unforgeable 64-hex downloadReceipt
    const dl = readVerifiedBackupForDownload(dryRun.backupFileName, 'test_super_admin');
    assert.equal(dl.sha256, origSha);
    assert.equal(dl.sizeBytes, origBuf.length);
    assert.match(dl.downloadReceipt, /^[a-f0-9]{64}$/);
    assert.throws(
      () => readVerifiedBackupForDownload(unverifiedName, 'test_super_admin'),
      (err: unknown) => err instanceof MigrationServiceError && err.code === 'BACKUP_MANIFEST_MISSING'
    );
    // Forged / mismatched downloadReceipt must be rejected
    await assert.rejects(
      () =>
        applyMigrationTransactional({
          confirm: MIGRATION_CONFIRM_PHRASE,
          dryRunSha256: dryRun.sha256,
          backupFileName: dryRun.backupFileName,
          backupDownloadReceipt: 'f'.repeat(64),
          poolOverride: db1.pool,
          schemaSqlOverride: '-- noop',
        }),
      (err: unknown) => err instanceof MigrationServiceError && err.code === 'DOWNLOAD_RECEIPT_MISMATCH'
    );
    await assert.rejects(
      () =>
        applyMigrationTransactional({
          confirm: MIGRATION_CONFIRM_PHRASE,
          dryRunSha256: '0'.repeat(64),
          backupFileName: dryRun.backupFileName,
          backupDownloadReceipt: dl.downloadReceipt,
          poolOverride: db1.pool,
          schemaSqlOverride: '-- noop',
        }),
      (err: unknown) => err instanceof MigrationServiceError && err.code === 'SNAPSHOT_CHANGED'
    );
    console.log('PASS 4: Confirm phrase, verified full-count manifest, cryptographic download receipt & SHA-256 match enforced');

    // 5. Concurrent execution lock (PostgreSQL advisory lock already held)
    const lockedDb = createTransactionalMigrationPoolDouble({ lockAlreadyHeld: true });
    await assert.rejects(
      () =>
        applyMigrationTransactional({
          confirm: MIGRATION_CONFIRM_PHRASE,
          dryRunSha256: dryRun.sha256,
          backupFileName: dryRun.backupFileName,
          backupDownloadReceipt: dl.downloadReceipt,
          poolOverride: lockedDb.pool,
          schemaSqlOverride: '-- noop',
        }),
      (err: unknown) => err instanceof MigrationServiceError && err.code === 'MIGRATION_LOCKED'
    );
    console.log('PASS 5: PostgreSQL advisory lock prevents concurrent migration execution');

    // 6. Automatic ROLLBACK on mid-transaction error (zero committed rows)
    const failDb = createTransactionalMigrationPoolDouble({ failOnInsert: 'rivo_gifts' });
    await assert.rejects(() =>
      applyMigrationTransactional({
        confirm: MIGRATION_CONFIRM_PHRASE,
        dryRunSha256: dryRun.sha256,
        backupFileName: dryRun.backupFileName,
        backupDownloadReceipt: dl.downloadReceipt,
        poolOverride: failDb.pool,
        schemaSqlOverride: '-- noop',
      })
    );
    const failState = failDb.getState();
    assert.equal(failState.rollbacks, 1);
    assert.equal(failState.commits, 0);
    assert.equal(failState.committed.users.size, 0);
    assert.equal(failState.committed.wallets.size, 0);
    assert.equal(failState.lockHeld, false, 'Advisory lock must always release after rollback');
    console.log('PASS 6: Mid-transaction failure rolled back completely and released advisory lock');

    // 7. Full transactional APPLY preserving live field names & orphan wallets + duplicate guard
    const applyRes = await applyMigrationTransactional({
      confirm: MIGRATION_CONFIRM_PHRASE,
      dryRunSha256: dryRun.sha256,
      backupFileName: dryRun.backupFileName,
      backupDownloadReceipt: dl.downloadReceipt,
      actorUid: 'test_super_admin',
      poolOverride: db1.pool,
      schemaSqlOverride: '-- noop',
    });
    assert.equal(applyRes.status, 'APPLIED_AND_VERIFIED');
    const st = db1.getState();
    assert.equal(st.commits, 1);
    assert.equal(st.committed.users.size, 2);
    assert.equal(st.committed.wallets.size, 5);
    assert.equal(st.committed.wallets.get('qa_host_1')?.isOrphan, true);
    assert.equal(st.committed.wallets.get('qa_host_1')?.balance, 15);
    assert.equal(st.committed.orders.has('RVO-06489379'), true, 'Live unifiedOrders.orderId must be preserved');
    const anyLedgerWithRef = Array.from(st.committed.coinLedger.values()).some((l) => Boolean(l.ref));
    assert.equal(anyLedgerWithRef, true, 'Live coinLedger.reference must be preserved');
    const anyGiftTxWithSender = Array.from(st.committed.giftTransactions.values()).some((g) => Boolean(g.sender));
    assert.equal(anyGiftTxWithSender, true, 'Live giftTransactions.senderId must be preserved');

    // Duplicate apply must skip cleanly
    const dupRes = await applyMigrationTransactional({
      confirm: MIGRATION_CONFIRM_PHRASE,
      dryRunSha256: dryRun.sha256,
      backupFileName: dryRun.backupFileName,
      backupDownloadReceipt: dl.downloadReceipt,
      poolOverride: db1.pool,
      schemaSqlOverride: '-- noop',
    });
    assert.equal(dupRes.status, 'SKIPPED_ALREADY_APPLIED');
    assert.equal(dupRes.migrationId, MIGRATION_ID);
    console.log('PASS 7: Full transactional apply, live field mappings, orphan wallets & duplicate guard verified');

    // 8. Independent verify-only DEEP parity check (all 19 counts + per-user balances + relationships + duplicates)
    const verifyRes = await verifyMigrationParity({
      backupFileName: dryRun.backupFileName,
      poolOverride: db1.pool,
    });
    assert.equal(verifyRes.status, 'VERIFIED_PARITY');
    assert.equal(verifyRes.mismatches.length, 0);
    assert.equal(verifyRes.actual?.totalCoins, 7985);
    assert.equal(verifyRes.actual?.userSessions, dryRun.plan.counts.userSessions);
    assert.equal(verifyRes.actual?.vipSubscriptions, dryRun.plan.counts.vipSubscriptions);
    assert.equal(verifyRes.actual?.gameMatches, dryRun.plan.counts.gameMatches);
    assert.equal(verifyRes.actual?.progressionEvents, dryRun.plan.counts.progressionEvents);
    assert.equal(verifyRes.actual?.preservedCollectionKeys, dryRun.plan.counts.preservedCollectionKeys);

    // Tamper one wallet balance + compensate another so global SUM stays 7,985 — deep check MUST catch it!
    const walletEntries = Array.from(st.committed.wallets.entries());
    const [w1Uid, w1Val] = walletEntries.find(([, w]) => w.balance >= 15)!;
    const [w2Uid, w2Val] = walletEntries.find(([uid]) => uid !== w1Uid)!;
    db1.mutateCommittedWalletForTest(w1Uid, w1Val.balance - 10);
    db1.mutateCommittedWalletForTest(w2Uid, w2Val.balance + 10);
    const tamperedVerify = await verifyMigrationParity({
      backupFileName: dryRun.backupFileName,
      poolOverride: db1.pool,
    });
    assert.equal(tamperedVerify.status, 'PARITY_MISMATCH');
    assert.equal(
      tamperedVerify.mismatches.some((m) => m.includes('walletBalanceMismatch')),
      true,
      'Per-user wallet balance mismatch must be caught even when total sum is unchanged'
    );
    // Restore mock wallets
    db1.mutateCommittedWalletForTest(w1Uid, w1Val.balance);
    db1.mutateCommittedWalletForTest(w2Uid, w2Val.balance);
    console.log('PASS 8: Full deep VERIFIED_PARITY (19 counts + per-user wallets + orphan flags + relationships + duplicates) passed');

    // 9. Credential redaction & path traversal defense
    const redacted = sanitizeMigrationError(
      new Error('Failed postgresql://rivo_user:SuperSecretPass@db.internal:5432/rivo_prod?password=abc')
    );
    assert.equal(redacted.includes('SuperSecretPass'), false);
    assert.equal(redacted.includes('db.internal'), false);
    assert.match(redacted, /\[REDACTED\]/);
    await assert.rejects(
      () => verifyMigrationParity({ backupFileName: '../../etc/passwd', poolOverride: db1.pool }),
      /Invalid backup file name/
    );
    console.log('PASS 9: Credential redaction and backup path traversal guards verified');

    // 10. Original data/rivo-store.json completely untouched
    const afterSha = crypto.createHash('sha256').update(fs.readFileSync(origStorePath)).digest('hex');
    assert.equal(afterSha, origSha);
    console.log('PASS 10: Original data/rivo-store.json byte-for-byte untouched');

    console.log('ALL ADMIN MIGRATION WORKFLOW TESTS PASSED (10/10)!');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    delete process.env.RIVO_STORE_PATH;
    delete process.env.RIVO_BACKUP_DIR;
  }
}

run().catch((err) => {
  console.error('ADMIN MIGRATION WORKFLOW TEST FAILED:', err);
  process.exit(1);
});
