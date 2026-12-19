/**
 * Migration Integrity, Schema Hardening, and Multi-Instance Cluster Bus QA Suite.
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { RivoClusterBus, type ClusterBusTransport } from '../server/clusterBus.ts';

async function main() {
  // 1. Two-instance Pub/Sub transport simulation (no external Redis needed)
  const subscribers = new Map<string, Set<(raw: string) => void>>();
  const makeMemoryTransport = (name: string): ClusterBusTransport => ({
    name,
    publish: (channel, raw) => {
      const set = subscribers.get(channel);
      if (!set) return;
      for (const cb of set) cb(raw);
    },
    subscribe: (channel, cb) => {
      let set = subscribers.get(channel);
      if (!set) {
        set = new Set();
        subscribers.set(channel, set);
      }
      set.add(cb);
      return () => set!.delete(cb);
    },
  });

  const busA = new RivoClusterBus({ instanceId: 'render-node-A' });
  const busB = new RivoClusterBus({ instanceId: 'render-node-B' });
  await busA.attachTransport(makeMemoryTransport('mem-redis-sim'));
  await busB.attachTransport(makeMemoryTransport('mem-redis-sim'));

  const receivedByA: string[] = [];
  const receivedByB: string[] = [];
  busA.onRemoteEvent((env) => receivedByA.push(String(env.payload.kind)));
  busB.onRemoteEvent((env) => receivedByB.push(String(env.payload.kind)));

  // Publish room update from A -> B receives it ONCE, A suppresses self-echo
  const evt1 = busA.publish({
    scope: 'room',
    targetId: 'room_101',
    payload: { kind: 'room:update', roomId: 'room_101' },
  });
  assert.strictEqual(receivedByB.length, 1, 'Instance B must receive event from Instance A');
  assert.strictEqual(receivedByA.length, 0, 'Instance A must suppress its own echo');

  // Re-deliver exact same eventId to B -> must be deduplicated cleanly!
  const dupRaw = JSON.stringify({
    eventId: evt1,
    originInstanceId: 'render-node-A',
    scope: 'room',
    targetId: 'room_101',
    payload: { kind: 'room:update', roomId: 'room_101' },
    tsMs: Date.now(),
  });
  assert.strictEqual(busB.handleIncomingRaw(dupRaw), false, 'Duplicate eventId must be dropped');
  assert.strictEqual(receivedByB.length, 1, 'Duplicate delivery must not invoke handlers twice');
  assert.strictEqual(busB.getStats().dedupedCount, 1);

  // Publish wallet update from B -> A receives it ONCE
  busB.publish({
    scope: 'user',
    targetId: 'uid_alice',
    payload: { kind: 'wallet:updated', balance: 6810 },
  });
  assert.strictEqual(receivedByA.length, 1);
  assert.strictEqual(receivedByA[0], 'wallet:updated');

  busA.close();
  busB.close();
  console.log('PASS 1: Two-instance WebSocket ClusterBus cross-delivery, self-echo suppression & deduplication verified');

  // 2. Verify PostgreSQL production schema hardening
  const sql = fs.readFileSync(path.resolve('migrations/002_production_rivo_migration.sql'), 'utf8');
  assert(sql.includes('rivo_schema_migrations'), 'Missing duplicate-migration guard table');
  assert(sql.includes('CHECK (balance >= 0)'), 'Missing non-negative wallet CHECK constraint');
  assert(sql.includes('FOR UPDATE'), 'Missing row-level locking in atomic wallet function');
  assert(sql.includes('rivo_apply_wallet_delta'), 'Missing atomic wallet PL/pgSQL function');
  assert(sql.includes('rivo_used_idempotency_keys'), 'Missing shared idempotency key table');
  assert(sql.includes('rivo_used_utrs'), 'Missing shared UTR replay guard table');
  assert(sql.includes('rivo_user_sessions'), 'Missing shared single-device session table');
  assert(sql.includes('rivo_store_collections'), 'Missing zero-loss collection preservation table');
  assert(sql.includes('idx_rivo_users_charm_desc'), 'Missing leaderboard charm index');
  assert(sql.includes('idx_rivo_wtx_uid_created'), 'Missing wallet tx history index');
  console.log('PASS 2: PostgreSQL 002 schema safety constraints, row locking, idempotency & indexes verified');

  // 3. Verify backup manifest created & restore verified
  const backupDir = path.resolve('data/backups');
  const manifests = fs.existsSync(backupDir)
    ? fs.readdirSync(backupDir).filter((f) => f.endsWith('.manifest.json')).sort()
    : [];
  assert(manifests.length > 0, 'Verified backup manifest must exist in data/backups');
  const latestManifest = JSON.parse(fs.readFileSync(path.join(backupDir, manifests[manifests.length - 1]), 'utf8'));
  assert.strictEqual(latestManifest.backupChecksumMatch, true);
  assert.strictEqual(latestManifest.isolatedRestoreTestPassed, true);
  assert.strictEqual(latestManifest.walletIntegrity.negativeWallets, 0);
  assert(latestManifest.counts.users >= 2);
  console.log(`PASS 3: Verified backup manifest (${latestManifest.counts.users} users, ${latestManifest.walletIntegrity.totalCoins} total coins, restore test passed)`);

  console.log('ALL CLUSTER & MIGRATION QA CHECKS PASSED (3/3)!');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('CLUSTER & MIGRATION QA FAILED:', err);
    process.exit(1);
  });
