/**
 * Integration tests for RIVO PostgreSQL Repository, Retry Policy, Atomic Wallet
 * (`rivo_apply_wallet_delta`), DB-backed Sessions, Idempotency & UTR Verification,
 * Migration Rollback Guard, and Redis Pub/Sub ClusterBus.
 *
 * Strictly verifies honest unconfigured reporting (never simulates live production
 * connections) and tests the SQL/Redis contract deterministically using isolated
 * in-memory driver doubles.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';

import {
  attachExternalPgPoolForTesting,
  checkPostgresHealth,
  closePostgresPool,
  getMigrationVerificationPg,
  initPostgresIfConfigured,
  withPgRetry,
  type PgPoolLike,
  type PgQueryResult,
} from '../server/postgresRepo.ts';
import {
  applyAtomicWalletDelta,
  claimIdempotencyKey,
  claimUtr,
  getWallet,
  hasIdempotencyKey,
  hasUtr,
  releaseIdempotencyKey,
  releaseUtr,
} from '../server/store.ts';
import {
  clearUserSessionOnLogoutAsync,
  registerUserSessionAsync,
  rotateSessionSignOutOthersAsync,
  validateActiveSessionAsync,
} from '../server/sessionService.ts';
import {
  RivoClusterBus,
  createRedisPubSubTransport,
  type RedisClientLike,
} from '../server/clusterBus.ts';

function createContractPgPoolDouble() {
  const wallets = new Map<string, { balance: number; recharged: number; spent: number; version: number }>();
  const ledgerByIdem = new Map<string, { id: string; uid: string; delta: number; before: number; after: number }>();
  const ledgerRows: Array<{ id: string; uid: string; delta: number }> = [];
  const sessions = new Map<string, Record<string, unknown>>();
  const idemKeys = new Map<string, string>();
  const utrs = new Map<string, string>();
  const audits = new Map<string, Record<string, unknown>>();
  let seq = 0;

  // Seed RV-100421 equivalent balance safely in test memory
  wallets.set('hL0KyeZSqIM7NBcenKsui5CjM5i2', { balance: 6810, recharged: 2480000, spent: 5058819, version: 1 });

  const pool: PgPoolLike = {
    totalCount: 2,
    idleCount: 1,
    waitingCount: 0,
    async query<T = Record<string, unknown>>(text: string, values: unknown[] = []): Promise<PgQueryResult<T>> {
      const sql = text.replace(/\s+/g, ' ').trim();

      if (sql.startsWith('SELECT 1')) {
        return { rows: [{ ok: 1 } as unknown as T], rowCount: 1 };
      }

      if (sql.includes('FROM rivo_schema_migrations')) {
        return {
          rows: [
            {
              migration_id: '002_rivo_json_to_postgres_v1',
              source_sha256: '66709d0291d3d19cd725a60322768ba087a33056949ee3e5bb2ca0b771f51c19',
              applied_at: '2026-12-19T13:07:26.801Z',
              total_wallet_coins: 7985,
            } as unknown as T,
          ],
          rowCount: 1,
        };
      }

      if (sql.includes('FROM rivo_apply_wallet_delta(')) {
        const [uid, rawDelta, entryType, idemKey] = values as [string, number, string, string | null];
        const delta = Math.trunc(Number(rawDelta));
        if (idemKey && ledgerByIdem.has(idemKey)) {
          const existing = ledgerByIdem.get(idemKey)!;
          const currentBal = wallets.get(uid)?.balance ?? 0;
          return {
            rows: [
              {
                applied: false,
                balance_before: currentBal,
                balance_after: currentBal,
                ledger_id: existing.id,
              } as unknown as T,
            ],
            rowCount: 1,
          };
        }
        const w = wallets.get(uid) || { balance: 0, recharged: 0, spent: 0, version: 0 };
        const after = w.balance + delta;
        if (after < 0) {
          throw new Error(`INSUFFICIENT_BALANCE: uid=${uid} current=${w.balance} delta=${delta}`);
        }
        const before = w.balance;
        w.balance = after;
        w.version += 1;
        if (delta > 0 && ['RECHARGE', 'TOPUP', 'ORDER_APPROVED'].includes(entryType)) w.recharged += delta;
        if (delta < 0) w.spent += Math.abs(delta);
        wallets.set(uid, w);
        const ledgerId = `ldg_test_${++seq}`;
        ledgerRows.push({ id: ledgerId, uid, delta });
        if (idemKey) {
          ledgerByIdem.set(idemKey, { id: ledgerId, uid, delta, before, after });
        }
        return {
          rows: [
            { applied: true, balance_before: before, balance_after: after, ledger_id: ledgerId } as unknown as T,
          ],
          rowCount: 1,
        };
      }

      if (sql.startsWith('INSERT INTO rivo_user_sessions')) {
        const [uid, active_session_id, active_device_id, revoked_before_token_iat_sec, last_active_at_ms, dataJson] =
          values as [string, string, string, number, number, string];
        sessions.set(uid, {
          uid,
          active_session_id,
          active_device_id,
          revoked_before_token_iat_sec,
          last_active_at_ms,
          data: JSON.parse(dataJson),
          updated_at: new Date().toISOString(),
        });
        return { rows: [], rowCount: 1 };
      }

      if (sql.includes('FROM rivo_user_sessions WHERE uid = $1')) {
        const uid = String(values[0]);
        const row = sessions.get(uid);
        return { rows: row ? [row as unknown as T] : [], rowCount: row ? 1 : 0 };
      }

      if (sql.startsWith('DELETE FROM rivo_user_sessions')) {
        const uid = String(values[0]);
        const expected = values[1] ? String(values[1]) : null;
        const row = sessions.get(uid);
        if (!row) return { rows: [], rowCount: 0 };
        if (expected && row.active_session_id !== expected) return { rows: [], rowCount: 0 };
        sessions.delete(uid);
        return { rows: [], rowCount: 1 };
      }

      if (sql.includes('FROM rivo_claim_idempotency_key(')) {
        const [k, resId] = values as [string, string];
        if (idemKeys.has(k)) {
          return { rows: [{ claimed: false, result_id: idemKeys.get(k)! } as unknown as T], rowCount: 1 };
        }
        idemKeys.set(k, resId);
        return { rows: [{ claimed: true, result_id: resId } as unknown as T], rowCount: 1 };
      }

      if (sql.startsWith('SELECT') && sql.includes('FROM rivo_used_idempotency_keys WHERE idem_key = $1')) {
        const k = String(values[0]);
        return {
          rows: idemKeys.has(k) ? [{ result_id: idemKeys.get(k)! } as unknown as T] : [],
          rowCount: idemKeys.has(k) ? 1 : 0,
        };
      }

      if (sql.startsWith('DELETE FROM rivo_used_idempotency_keys')) {
        const existed = idemKeys.delete(String(values[0]));
        return { rows: [], rowCount: existed ? 1 : 0 };
      }

      if (sql.includes('FROM rivo_claim_utr(')) {
        const [utr, reqId] = values as [string, string];
        if (utrs.has(utr)) {
          return { rows: [{ claimed: false, payment_request_id: utrs.get(utr)! } as unknown as T], rowCount: 1 };
        }
        utrs.set(utr, reqId);
        return { rows: [{ claimed: true, payment_request_id: reqId } as unknown as T], rowCount: 1 };
      }

      if (sql.startsWith('SELECT') && sql.includes('FROM rivo_used_utrs WHERE normalized_utr = $1')) {
        const utr = String(values[0]);
        return {
          rows: utrs.has(utr) ? [{ payment_request_id: utrs.get(utr)! } as unknown as T] : [],
          rowCount: utrs.has(utr) ? 1 : 0,
        };
      }

      if (sql.startsWith('DELETE FROM rivo_used_utrs')) {
        const utr = String(values[0]);
        const expected = values[1] ? String(values[1]) : null;
        if (!utrs.has(utr)) return { rows: [], rowCount: 0 };
        if (expected && utrs.get(utr) !== expected) return { rows: [], rowCount: 0 };
        utrs.delete(utr);
        return { rows: [], rowCount: 1 };
      }

      if (sql.startsWith('INSERT INTO rivo_audit_logs')) {
        const id = String(values[0]);
        audits.set(id, { id });
        return { rows: [], rowCount: 1 };
      }

      if (sql.includes('AS negative_wallets')) {
        let neg = 0;
        let sum = 0;
        for (const w of wallets.values()) {
          if (w.balance < 0) neg++;
          sum += w.balance;
        }
        return {
          rows: [
            {
              users: '2',
              wallets: String(wallets.size),
              negative_wallets: String(neg),
              total_coins: String(sum),
              wallet_txs: '256',
              coin_ledger: String(ledgerRows.length),
              gifts: '59',
              gift_txs: '75',
              idem_keys: String(idemKeys.size),
              used_utrs: String(utrs.size),
              active_sessions: String(sessions.size),
              audit_logs: String(audits.size),
            } as unknown as T,
          ],
          rowCount: 1,
        };
      }

      throw new Error(`Unhandled SQL in contract test double: ${sql}`);
    },
    async end() {
      // clean drain
    },
  };

  return { pool, wallets, sessions, idemKeys, utrs, ledgerRows };
}

class InMemoryRedisPubSubBroker {
  private channels = new Map<string, Set<InMemoryRedisClient>>();

  subscribe(channel: string, client: InMemoryRedisClient) {
    let set = this.channels.get(channel);
    if (!set) {
      set = new Set();
      this.channels.set(channel, set);
    }
    set.add(client);
  }

  unsubscribe(channel: string, client: InMemoryRedisClient) {
    this.channels.get(channel)?.delete(client);
  }

  publish(channel: string, message: string): number {
    const subs = this.channels.get(channel);
    if (!subs) return 0;
    for (const c of subs) {
      c.emit('message', channel, message);
    }
    return subs.size;
  }
}

class InMemoryRedisClient extends EventEmitter implements RedisClientLike {
  constructor(private broker: InMemoryRedisPubSubBroker) {
    super();
  }
  async publish(channel: string, message: string): Promise<number> {
    return this.broker.publish(channel, message);
  }
  async subscribe(channel: string): Promise<void> {
    this.broker.subscribe(channel, this);
  }
  async unsubscribe(channel: string): Promise<void> {
    this.broker.unsubscribe(channel, this);
  }
  async ping(): Promise<string> {
    return 'PONG';
  }
  async quit(): Promise<string> {
    return 'OK';
  }
  disconnect(): void {
    this.removeAllListeners();
  }
}

async function run() {
  // 1. Honest unconfigured PostgreSQL reporting (never fakes connected=true)
  const unconfPg = await initPostgresIfConfigured();
  assert.equal(unconfPg.configured, false);
  assert.equal(unconfPg.connected, false);
  assert.equal(unconfPg.state, 'NOT_CONFIGURED');
  console.log('PASS 1: Unconfigured PostgreSQL honestly reports NOT_CONFIGURED / connected=false');

  // 2. Retry policy: retries transient errors (40001) and fails fast on INSUFFICIENT_BALANCE
  let transientAttempts = 0;
  const retryVal = await withPgRetry(async () => {
    transientAttempts += 1;
    if (transientAttempts < 2) {
      const err = new Error('could not serialize access') as Error & { code: string };
      err.code = '40001';
      throw err;
    }
    return 'ok';
  }, { baseDelayMs: 10 });
  assert.equal(retryVal, 'ok');
  assert.equal(transientAttempts, 2);

  let bizAttempts = 0;
  await assert.rejects(
    () =>
      withPgRetry(async () => {
        bizAttempts += 1;
        throw new Error('INSUFFICIENT_BALANCE: uid=u1 current=5 delta=-100');
      }),
    /INSUFFICIENT_BALANCE/
  );
  assert.equal(bizAttempts, 1);
  console.log('PASS 2: PostgreSQL retry policy retries transient 40001 and fails fast on INSUFFICIENT_BALANCE');

  // 3. Atomic wallet mutation (`rivo_apply_wallet_delta`) contract + idempotency + non-negative check
  const pgDouble = createContractPgPoolDouble();
  attachExternalPgPoolForTesting(pgDouble.pool);

  const healthConnected = await checkPostgresHealth();
  assert.equal(healthConnected.connected, true);
  assert.equal(healthConnected.migrationApplied, true);

  const debit1 = await applyAtomicWalletDelta({
    uid: 'hL0KyeZSqIM7NBcenKsui5CjM5i2',
    delta: -100,
    entryType: 'GIFT_SEND',
    idempotencyKey: 'pg_idem_gift_1',
    referenceId: 'gtx_test_1',
    description: 'Integration test debit',
  });
  assert.equal(debit1.backend, 'postgres');
  assert.equal(debit1.applied, true);
  assert.equal(debit1.balanceBefore, 6810);
  assert.equal(debit1.balanceAfter, 6710);
  assert.equal(getWallet('hL0KyeZSqIM7NBcenKsui5CjM5i2').balance, 6710);

  // Duplicate retry must NOT double-charge
  const debitReplay = await applyAtomicWalletDelta({
    uid: 'hL0KyeZSqIM7NBcenKsui5CjM5i2',
    delta: -100,
    entryType: 'GIFT_SEND',
    idempotencyKey: 'pg_idem_gift_1',
    referenceId: 'gtx_test_1',
  });
  assert.equal(debitReplay.applied, false);
  assert.equal(debitReplay.balanceAfter, 6710);

  // Overdraft rejected cleanly
  await assert.rejects(
    () =>
      applyAtomicWalletDelta({
        uid: 'hL0KyeZSqIM7NBcenKsui5CjM5i2',
        delta: -999999,
        entryType: 'GIFT_SEND',
        idempotencyKey: 'pg_idem_overdraft',
      }),
    /INSUFFICIENT_BALANCE/
  );
  assert.equal(pgDouble.wallets.get('hL0KyeZSqIM7NBcenKsui5CjM5i2')?.balance, 6710);
  console.log('PASS 3: Atomic rivo_apply_wallet_delta debit, idempotent replay, and overdraft guard verified');

  // 4. DB-backed idempotency & UTR verification
  const idemFirst = await claimIdempotencyKey('ord_idem_001', 'RVO-TEST-1');
  const idemDup = await claimIdempotencyKey('ord_idem_001', 'RVO-TEST-2');
  assert.equal(idemFirst.claimed, true);
  assert.equal(idemDup.claimed, false);
  assert.equal(idemDup.resultId, 'RVO-TEST-1');
  assert.equal(await hasIdempotencyKey('ord_idem_001'), 'RVO-TEST-1');
  await releaseIdempotencyKey('ord_idem_001');
  assert.equal(await hasIdempotencyKey('ord_idem_001'), null);

  const utrFirst = await claimUtr('utr123456789012', 'REQ-1');
  const utrDup = await claimUtr('UTR123456789012', 'REQ-2');
  assert.equal(utrFirst.claimed, true);
  assert.equal(utrDup.claimed, false);
  assert.equal(utrDup.paymentRequestId, 'REQ-1');
  assert.equal(await hasUtr('utr123456789012'), 'REQ-1');
  await releaseUtr('UTR123456789012', 'REQ-WRONG');
  assert.equal(await hasUtr('utr123456789012'), 'REQ-1');
  await releaseUtr('UTR123456789012', 'REQ-1');
  assert.equal(await hasUtr('utr123456789012'), null);
  console.log('PASS 4: Database-backed idempotency & normalized UTR replay protection verified');

  // 5. DB-backed single-device auth sessions (login, validate, takeover, rotate, logout)
  const reg1 = await registerUserSessionAsync({
    uid: 'pg_user_1',
    email: 'pg_user_1@example.com',
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/126.0',
  });
  assert.equal(reg1.backend, 'postgres');
  const v1 = await validateActiveSessionAsync({ uid: 'pg_user_1', sessionId: reg1.session.activeSessionId });
  assert.equal(v1.ok, true);
  assert.equal(v1.backend, 'postgres');

  const reg2 = await registerUserSessionAsync({
    uid: 'pg_user_1',
    email: 'pg_user_1@example.com',
    userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S928B) Chrome/126.0',
  });
  const oldCheck = await validateActiveSessionAsync({ uid: 'pg_user_1', sessionId: reg1.session.activeSessionId });
  assert.equal(oldCheck.ok, false);
  const newCheck = await validateActiveSessionAsync({ uid: 'pg_user_1', sessionId: reg2.session.activeSessionId });
  assert.equal(newCheck.ok, true);

  const rotated = await rotateSessionSignOutOthersAsync({
    uid: 'pg_user_1',
    email: 'pg_user_1@example.com',
    signedDeviceToken: reg2.signedDeviceToken,
  });
  const oldAfterRotate = await validateActiveSessionAsync({ uid: 'pg_user_1', sessionId: reg2.session.activeSessionId });
  assert.equal(oldAfterRotate.ok, false);
  const cleared = await clearUserSessionOnLogoutAsync({
    uid: 'pg_user_1',
    email: 'pg_user_1@example.com',
    sessionId: rotated.session.activeSessionId,
  });
  assert.equal(cleared.cleared, true);
  console.log('PASS 5: Database-backed single-device auth session lifecycle verified');

  // 6. Migration verification report & guarded rollback SQL check
  const migReport = await getMigrationVerificationPg();
  assert.equal(migReport.connected, true);
  assert.equal(migReport.migrationRecord?.migrationId, '002_rivo_json_to_postgres_v1');
  assert.equal(migReport.counts?.negativeWallets, 0);

  const rollbackSql = fs.readFileSync(
    path.resolve(process.cwd(), 'migrations/002_production_rivo_migration.rollback.sql'),
    'utf8'
  );
  assert.match(rollbackSql, /app\.confirm_rivo_rollback/);
  assert.match(rollbackSql, /ROLLBACK ABORTED FOR SAFETY/);
  const migSql = fs.readFileSync(
    path.resolve(process.cwd(), 'migrations/002_production_rivo_migration.sql'),
    'utf8'
  );
  assert.match(migSql, /rivo_claim_idempotency_key/);
  assert.match(migSql, /rivo_claim_utr/);
  assert.match(migSql, /gen_random_uuid/);

  await closePostgresPool();
  attachExternalPgPoolForTesting(null);
  console.log('PASS 6: Migration verification report, hardened SQL functions & guarded rollback verified');

  // 7. Redis Pub/Sub ClusterBus real transport contract + honest unconfigured health
  const broker = new InMemoryRedisPubSubBroker();
  const busA = new RivoClusterBus({ instanceId: 'render-a', channel: 'rivo:test:pubsub' });
  const busB = new RivoClusterBus({ instanceId: 'render-b', channel: 'rivo:test:pubsub' });

  const unconfRedis = await busA.autoConnectRedisIfConfigured();
  assert.equal(unconfRedis.configured, false);
  assert.equal(unconfRedis.connected, false);
  assert.equal(unconfRedis.state, 'NOT_CONFIGURED');

  await busA.attachTransport(
    createRedisPubSubTransport({
      pubClient: new InMemoryRedisClient(broker),
      subClient: new InMemoryRedisClient(broker),
    })
  );
  await busB.attachTransport(
    createRedisPubSubTransport({
      pubClient: new InMemoryRedisClient(broker),
      subClient: new InMemoryRedisClient(broker),
    })
  );

  const healthA = await busA.checkHealth();
  assert.equal(healthA.connected, true);
  assert.equal(healthA.state, 'CONNECTED');

  const receivedA: unknown[] = [];
  const receivedB: unknown[] = [];
  busA.onRemoteEvent((env) => receivedA.push(env.payload));
  busB.onRemoteEvent((env) => receivedB.push(env.payload));

  const evtId = busA.publish({
    scope: 'room',
    targetId: 'room_alpha',
    payload: { type: 'GIFT_SENT', giftId: 'gift_rose', qty: 1 },
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(receivedA.length, 0, 'Sender instance must suppress self-echo');
  assert.equal(receivedB.length, 1, 'Remote instance must receive published room event');

  // Duplicate event replay must be deduplicated
  const dupAccepted = busB.handleIncomingRaw(
    JSON.stringify({
      eventId: evtId,
      originInstanceId: 'render-a',
      scope: 'room',
      targetId: 'room_alpha',
      payload: { type: 'GIFT_SENT', giftId: 'gift_rose', qty: 1 },
      tsMs: Date.now(),
    })
  );
  assert.equal(dupAccepted, false);
  assert.equal(receivedB.length, 1);

  busA.close();
  busB.close();
  console.log('PASS 7: Redis Pub/Sub ClusterBus transport, self-echo suppression, deduplication & honest health verified');

  console.log('ALL POSTGRESQL & REDIS INTEGRATION TESTS PASSED (7/7)!');
}

run().catch((err) => {
  console.error('INTEGRATION TEST FAILED:', err);
  process.exit(1);
});
