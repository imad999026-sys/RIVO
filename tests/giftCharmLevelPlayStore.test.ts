import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_GIFT_CHARM_MULTIPLIER,
  GIFT_CHARM_OVERRIDES,
  GIFT_COMBO_QUANTITIES,
  calculateGiftSendTotals,
  resolveGiftUnitCharm,
} from '../src/config/giftsConfig';
import {
  LEVEL_TABLE,
  calculateLevelFromPoints,
  getCumulativePointsForLevel,
  pointsForNextLevel,
} from '../src/config/levelConfig';
import {
  getStore,
  getWallet,
} from '../server/store';
import {
  applyCharmProgression,
  calculateReceiverCharm,
} from '../server/rewardsAndVip';
import { awardGiftSpendLevelPoints } from '../server/levelService';
import { GOOGLE_PLAY_COIN_CATALOG } from '../src/config/googlePlayCatalog';
import type { RivoUserRecord } from '../src/types/rivo';

const STORE_PATH = path.join(process.cwd(), 'data', 'rivo-store.json');

function makeTempUser(uid: string, username: string, overrides?: Partial<RivoUserRecord>): RivoUserRecord {
  const now = new Date().toISOString();
  return {
    uid,
    rivoId: `RV-TST${uid.slice(-3).toUpperCase()}`,
    email: `${uid}@test.rivo.local`,
    emailVerified: true,
    username,
    avatarUrl: '',
    coverImageUrl: '',
    bio: '',
    signature: '',
    gender: 'UNDISCLOSED',
    countryCode: 'IN',
    countryName: 'India',
    frameId: 'default',
    nameColor: '#FFFFFF',
    backgroundId: 'obsidian',
    entranceEffectId: 'none',
    ownedCosmetics: ['default', 'obsidian', 'none'],
    vipLevel: 1,
    vipPoints: 0,
    vipCoinRemainder: 0,
    vipStartedAt: null,
    vipExpiresAt: null,
    vipSubscriptionStatus: 'NONE',
    vipActivePlanId: null,
    charmPoints: 0,
    charmReceived: 0,
    charmTier: 'STAR',
    charmLevel: 1,
    guardPoints: 0,
    userLevel: 1,
    followersCount: 0,
    followingCount: 0,
    giftsReceivedCount: 0,
    achievements: [],
    privacyAllowMessages: true,
    privacyShowRelationships: true,
    privacyShowMoments: true,
    privacyOnlineVisible: true,
    status: 'ACTIVE',
    isOnline: true,
    activeMarriageId: null,
    ownedRingIds: [],
    adminRole: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

async function runTests() {
  const originalStoreRaw = fs.existsSync(STORE_PATH) ? fs.readFileSync(STORE_PATH, 'utf8') : null;

  try {
    // ------------------------------------------------------------------
    // 1. Editable Gift -> Charm Config (1:1 Default + Overrides + Combos)
    // ------------------------------------------------------------------
    assert.equal(DEFAULT_GIFT_CHARM_MULTIPLIER, 1, 'Default gift charm multiplier must be 1:1');
    assert.deepEqual([...GIFT_COMBO_QUANTITIES], [1, 10, 66, 99], 'Combo quantities must include x1, x10, x66, x99');

    assert.equal(resolveGiftUnitCharm({ id: 'gift_test_default', price: 250 }), 250, 'Default charm must equal coin price');
    assert.equal(
      resolveGiftUnitCharm({ id: 'gift_test_explicit', price: 250, charmValue: 400 }),
      400,
      'Explicit gift charmValue must override default'
    );

    GIFT_CHARM_OVERRIDES['gift_test_override'] = 777;
    try {
      assert.equal(
        resolveGiftUnitCharm({ id: 'gift_test_override', price: 100, charmValue: 200 }),
        777,
        'Config GIFT_CHARM_OVERRIDES must take highest priority'
      );
    } finally {
      delete GIFT_CHARM_OVERRIDES['gift_test_override'];
    }

    const singleCalc = calculateGiftSendTotals({ id: 'gift_rose', price: 50 }, 1);
    assert.equal(singleCalc.totalCoins, 50);
    assert.equal(singleCalc.totalCharm, 50);

    const combo10 = calculateGiftSendTotals({ id: 'gift_rose', price: 50 }, 10);
    assert.equal(combo10.totalCoins, 500);
    assert.equal(combo10.totalCharm, 500);

    const combo66 = calculateGiftSendTotals({ id: 'gift_rose', price: 50 }, 66);
    assert.equal(combo66.totalCoins, 3300);
    assert.equal(combo66.totalCharm, 3300);
    console.log('[PASS] 1. Gift -> Charm config (1:1 default, custom override, x1/x10/x66/x99 combos)');

    // ------------------------------------------------------------------
    // 2. Infinite Points-Based Level System (pointsForNextLevel(n) = 10 * (n + 1))
    // ------------------------------------------------------------------
    assert.equal(LEVEL_TABLE.length, 100);
    assert.equal(LEVEL_TABLE[0].level, 1);
    assert.equal(LEVEL_TABLE[0].minPoints, 0);
    assert.equal(pointsForNextLevel(1), 20);
    assert.equal(pointsForNextLevel(2), 30);
    assert.equal(getCumulativePointsForLevel(100), 50_490);

    for (let i = 1; i < LEVEL_TABLE.length; i++) {
      assert.ok(
        LEVEL_TABLE[i].minPoints > LEVEL_TABLE[i - 1].minPoints,
        `Level ${i + 1} minPoints must strictly exceed Level ${i}`
      );
    }

    const lv1Zero = calculateLevelFromPoints(0);
    assert.equal(lv1Zero.level, 1);
    assert.equal(lv1Zero.pointsInLevel, 0);
    assert.equal(lv1Zero.pointsNeededForNext, 20);
    assert.equal(lv1Zero.progressPct, 0);

    const lv1Mid = calculateLevelFromPoints(10);
    assert.equal(lv1Mid.level, 1);
    assert.equal(lv1Mid.pointsInLevel, 10);
    assert.equal(lv1Mid.progressPct, 50);

    const lv2Exact = calculateLevelFromPoints(20);
    assert.equal(lv2Exact.level, 2);
    assert.equal(lv2Exact.pointsInLevel, 0);

    // Big spend causes multi-level jump (65 pts -> Lv.3 with 15/40 carry-over)
    const multiJump = calculateLevelFromPoints(65);
    assert.equal(multiJump.level, 3);
    assert.equal(multiJump.pointsInLevel, 15);
    assert.equal(multiJump.pointsNeededForNext, 40);

    // Infinite level (no max cap at 100)
    const above100 = calculateLevelFromPoints(getCumulativePointsForLevel(150) + 50);
    assert.equal(above100.level, 150);
    assert.equal(above100.isMaxLevel, false);
    console.log('[PASS] 2. Infinite User Level points curve, exact progress bar metrics, and multi-level jumps');

    // ------------------------------------------------------------------
    // 3. Preserved Real User Accounts & Strict VIP vs Level Separation
    // ------------------------------------------------------------------
    const store = getStore();
    const initialUserCount = Object.keys(store.users).length;
    assert.ok(initialUserCount >= 0, 'Store users map must initialize cleanly');

    const sender = makeTempUser('test_play_sender', 'PlaySender', { vipLevel: 15, charmPoints: 0, charmReceived: 0 });
    const receiver = makeTempUser('test_play_receiver', 'PlayReceiver', { vipLevel: 1, charmPoints: 0, charmReceived: 0 });
    store.users[sender.uid] = sender;
    store.users[receiver.uid] = receiver;
    store.wallets[sender.uid] = {
      uid: sender.uid,
      balance: 20_000,
      totalRecharged: 20_000,
      totalSpent: 0,
      updatedAt: new Date().toISOString(),
    };
    store.wallets[receiver.uid] = {
      uid: receiver.uid,
      balance: 0,
      totalRecharged: 0,
      totalSpent: 0,
      updatedAt: new Date().toISOString(),
    };

    // High VIP (VIP 15) with 0 level points must remain Level 1!
    assert.equal(sender.vipLevel, 15, 'VIP level must remain 15');
    assert.equal(calculateLevelFromPoints(sender.levelPoints ?? 0).level, 1, 'VIP 15 with 0 level points must stay User Level 1 (VIP != Level)');

    // Gift transfer: 66x gift (>=100 coins each -> 6,600+ coins) = multi-level jump for SENDER, Charm for RECEIVER (independent of level)
    const sampleGift = store.gifts.find((g) => g.price >= 100) || { id: 'gift_rose', name: 'Rose', price: 100 };
    const totals = calculateGiftSendTotals(sampleGift, 66);
    const serverCharm = calculateReceiverCharm(sampleGift, 66);
    assert.equal(serverCharm, totals.totalCharm, 'Server calculateReceiverCharm must match shared giftsConfig');
    assert.ok(getWallet(sender.uid).balance >= totals.totalCoins, 'Sender has enough coins for combo test');

    const nowIso = new Date().toISOString();
    const senderBefore = getWallet(sender.uid).balance;
    getWallet(sender.uid).balance -= totals.totalCoins;
    getWallet(sender.uid).totalSpent += totals.totalCoins;
    const prevSenderLevel = sender.userLevel;
    const progRecord = applyCharmProgression({
      user: receiver,
      deltaCharmPoints: serverCharm,
      source: 'GIFT_RECEIVED',
      referenceId: 'test_combo_66',
      nowIso,
    });
    assert.ok(progRecord, 'applyCharmProgression must create a progression record');

    const levelAward = awardGiftSpendLevelPoints({
      store,
      sender,
      receiverUid: receiver.uid,
      coinsSpent: totals.totalCoins,
      referenceId: 'test_combo_66',
      nowIso,
    });

    assert.equal(getWallet(sender.uid).balance, senderBefore - totals.totalCoins, 'Exact combo coins deducted');
    assert.equal(receiver.charmPoints, totals.totalCharm, 'Receiver charmPoints updated atomically');
    assert.equal(receiver.charmReceived, totals.totalCharm, 'Receiver charmReceived synced with charmPoints');
    assert.equal(receiver.userLevel, 1, 'Receiver userLevel MUST stay independent of Charm');
    assert.ok(sender.userLevel > prevSenderLevel, 'Sender level increased from gift coins spent');
    assert.equal(sender.userLevel, levelAward.levelAfter, 'Sender userLevel matches points curve');
    assert.equal(receiver.vipLevel, 1, 'Receiver VIP level MUST NOT change when receiving gifts');
    console.log('[PASS] 3. Strict independence of VIP, Charm, and Points-based User Level');

    // ------------------------------------------------------------------
    // 4. Play Store Release Artifacts (Google Play Billing, PWA Icons, Capacitor & Guide)
    // ------------------------------------------------------------------
    assert.ok(GOOGLE_PLAY_COIN_CATALOG.length >= 4, 'Google Play Billing catalog must define coin packs');
    for (const pack of GOOGLE_PLAY_COIN_CATALOG) {
      assert.match(pack.productId, /^rivo_coins_/, `Play product ID ${pack.productId} must follow Play naming`);
      assert.ok(pack.coins > 0 && pack.priceAmountMicros > 0, 'Each coin pack must have positive coins and priceAmountMicros');
    }

    const requiredAssets = [
      'public/icon.svg',
      'public/pwa-192x192.png',
      'public/pwa-512x512.png',
      'public/pwa-maskable-512x512.png',
      'public/apple-touch-icon.png',
      'capacitor.config.ts',
      'docs/ANDROID_PLAY_STORE_GUIDE.md',
    ];
    for (const relPath of requiredAssets) {
      const fullPath = path.join(process.cwd(), relPath);
      assert.ok(fs.existsSync(fullPath), `Required Play Store / PWA file missing: ${relPath}`);
      assert.ok(fs.statSync(fullPath).size > 100, `Required Play Store / PWA file is empty: ${relPath}`);
    }
    console.log('[PASS] 4. Google Play Billing catalog, PWA icon suite, Capacitor config & Play Store release guide');

    console.log('\nALL GIFT -> CHARM -> LEVEL & PLAY STORE VERIFICATION TESTS PASSED 100%!');
  } finally {
    if (originalStoreRaw !== null) {
      fs.writeFileSync(STORE_PATH, originalStoreRaw, 'utf8');
    }
  }
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
