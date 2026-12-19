/**
 * Zero-Data-Loss Backup, Integrity Check, and Isolated Restore Verification for RIVO.
 * Usage:
 *   node scripts/db-backup-and-verify.mjs
 * Never modifies or deletes data/rivo-store.json.
 */
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

const SOURCE_PATH = path.resolve(process.env.RIVO_STORE_PATH || 'data/rivo-store.json');
const BACKUP_DIR = path.resolve(process.env.RIVO_BACKUP_DIR || 'data/backups');

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function summarizeStore(store) {
  const users = Object.values(store.users || {});
  const walletEntries = Object.entries(store.wallets || {});
  let totalCoins = 0;
  let negativeWallets = 0;
  const orphanWallets = [];
  const userBalances = [];

  for (const [uid, wallet] of walletEntries) {
    const bal = Number(wallet?.balance ?? 0);
    totalCoins += bal;
    if (bal < 0) negativeWallets += 1;
    if (!store.users?.[uid]) {
      orphanWallets.push({ uid, balance: bal });
    }
  }
  for (const u of users) {
    userBalances.push({
      uid: u.uid,
      rivoId: u.rivoId,
      username: u.username,
      status: u.status,
      balance: Number(store.wallets?.[u.uid]?.balance ?? 0),
    });
  }

  return {
    counts: {
      users: users.length,
      wallets: walletEntries.length,
      walletTransactions: (store.walletTransactions || []).length,
      coinLedger: (store.coinLedger || []).length,
      gifts: (store.gifts || []).length,
      giftTransactions: (store.giftTransactions || []).length,
      rooms: Object.keys(store.rooms || {}).length,
      gameMatches: (store.gameMatches || []).length,
      unifiedOrders: (store.unifiedOrders || []).length,
      vipSubscriptions: (store.vipSubscriptions || []).length,
      auditLogs: (store.auditLogs || []).length,
      officialMessages: (store.officialMessages || []).length,
      usedIdempotencyKeys: Object.keys(store.usedIdempotencyKeys || {}).length,
      usedUtrs: Object.keys(store.usedUtrs || {}).length,
      userSessions: Object.keys(store.userSessions || {}).length,
      batchDefinitions: (store.batchDefinitions || []).length,
      ringCatalog: (store.ringCatalog || []).length,
      quizQuestions: (store.quizQuestions || []).length,
      topLevelKeys: Object.keys(store).length,
    },
    walletIntegrity: {
      totalCoins,
      negativeWallets,
      orphanWallets,
      userBalances,
    },
  };
}

function main() {
  if (!fs.existsSync(SOURCE_PATH)) {
    throw new Error(`Source store not found: ${SOURCE_PATH}`);
  }
  const sourceBuf = fs.readFileSync(SOURCE_PATH);
  const sourceHash = sha256(sourceBuf);
  const sourceStore = JSON.parse(sourceBuf.toString('utf8'));
  const sourceSummary = summarizeStore(sourceStore);

  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(BACKUP_DIR, `rivo-store-${stamp}.json`);
  const manifestFile = path.join(BACKUP_DIR, `rivo-store-${stamp}.manifest.json`);

  fs.writeFileSync(backupFile, sourceBuf);
  const backupBuf = fs.readFileSync(backupFile);
  const backupHash = sha256(backupBuf);
  if (backupHash !== sourceHash) {
    throw new Error('BACKUP VERIFICATION FAILED: SHA-256 mismatch');
  }

  // Test isolated restore into a temp directory (never touches live data)
  const restoreTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rivo-restore-test-'));
  let restoreVerified = false;
  try {
    const restoredPath = path.join(restoreTmpDir, 'rivo-store.json');
    fs.copyFileSync(backupFile, restoredPath);
    const restoredBuf = fs.readFileSync(restoredPath);
    const restoredHash = sha256(restoredBuf);
    const restoredStore = JSON.parse(restoredBuf.toString('utf8'));
    const restoredSummary = summarizeStore(restoredStore);

    if (
      restoredHash === sourceHash &&
      restoredSummary.walletIntegrity.totalCoins === sourceSummary.walletIntegrity.totalCoins &&
      restoredSummary.counts.users === sourceSummary.counts.users &&
      restoredSummary.counts.wallets === sourceSummary.counts.wallets
    ) {
      restoreVerified = true;
    } else {
      throw new Error('RESTORE TEST FAILED: restored data does not match source');
    }
  } finally {
    fs.rmSync(restoreTmpDir, { recursive: true, force: true });
  }

  const manifest = {
    createdAt: new Date().toISOString(),
    sourcePath: SOURCE_PATH,
    backupFile,
    sizeBytes: sourceBuf.length,
    sha256: sourceHash,
    backupChecksumMatch: true,
    isolatedRestoreTestPassed: restoreVerified,
    ...sourceSummary,
  };
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2), 'utf8');

  console.log(JSON.stringify(manifest, null, 2));
}

main();
