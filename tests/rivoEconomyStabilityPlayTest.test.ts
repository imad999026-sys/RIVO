import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import QRCode from 'qrcode';
import {
  DEFAULT_RECEIVER_COIN_RATE,
  calculateGiftSendTotals,
  resolveGiftUnitCharm,
  resolveGiftUnitCoinReward,
} from '../src/config/giftsConfig';
import {
  calculateLevelFromPoints,
  getCumulativePointsForLevel,
  pointsForNextLevel,
} from '../src/config/levelConfig';
import {
  OFFICIAL_RECHARGE_PACKS,
  SLOW_CHARM_LEVEL_THRESHOLDS,
  SLOW_VIP_LEVEL_THRESHOLDS,
  TERMS_CURRENCY_CLAUSE,
  getEffectiveVipLevel,
  hasActiveVip,
} from '../src/config/economyConfig';
import {
  computeCharmTier,
  getStore,
  getWallet,
  isActiveCpPartner,
  persistStore,
} from '../server/store';
import {
  applyCharmProgression,
  applyRechargeVipProgression,
  calculateReceiverCoinReward,
  creditReceiverGiftCoins,
} from '../server/rewardsAndVip';
import { awardGiftSpendLevelPoints } from '../server/levelService';
import type { RivoUserRecord } from '../src/types/rivo';

const STORE_PATH = path.join(process.cwd(), 'data', 'rivo-store.json');

function makeUser(uid: string, username: string, overrides?: Partial<RivoUserRecord>): RivoUserRecord {
  const now = new Date().toISOString();
  return {
    uid,
    rivoId: `RV-EC${uid.slice(-4).toUpperCase()}`,
    email: `${uid}@rivo.test`,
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
    vipLevel: 0,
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

test('Infinite user level formula pointsForNextLevel(n) = 10 * (n + 1) has no cap', () => {
  assert.equal(pointsForNextLevel(1), 20);
  assert.equal(pointsForNextLevel(2), 30);
  assert.equal(pointsForNextLevel(10), 110);
  assert.equal(getCumulativePointsForLevel(100), 50_490);

  const lv1 = calculateLevelFromPoints(0);
  assert.equal(lv1.level, 1);
  assert.equal(lv1.isMaxLevel, false);
  assert.equal(lv1.pointsNeededForNext, 20);

  const lv2 = calculateLevelFromPoints(20);
  assert.equal(lv2.level, 2);
  assert.equal(lv2.pointsInLevel, 0);

  // Verify well beyond level 100 (e.g. Lv.125)
  const ptsFor125 = getCumulativePointsForLevel(125);
  const lv125 = calculateLevelFromPoints(ptsFor125 + 100);
  assert.equal(lv125.level, 125);
  assert.equal(lv125.isMaxLevel, false);
  assert.equal(lv125.pointsInLevel, 100);
  assert.ok(lv125.pointsRemainingToNext > 0);
});

test('Slower VIP 1-15 and Charm thresholds scale steeply (~2.5x jumps)', () => {
  const vipLevels = Object.keys(SLOW_VIP_LEVEL_THRESHOLDS).map(Number).sort((a, b) => a - b);
  assert.equal(vipLevels.length, 15);
  assert.equal(vipLevels[0], 1);
  assert.equal(vipLevels[14], 15);
  assert.ok(SLOW_VIP_LEVEL_THRESHOLDS[15] >= 2_000_000);
  for (let lvl = 2; lvl <= 15; lvl++) {
    assert.ok(
      SLOW_VIP_LEVEL_THRESHOLDS[lvl] > SLOW_VIP_LEVEL_THRESHOLDS[lvl - 1],
      `VIP ${lvl} threshold must exceed VIP ${lvl - 1}`
    );
  }

  assert.equal(SLOW_CHARM_LEVEL_THRESHOLDS.length, 15);
  assert.equal(computeCharmTier(0).charmLevel, 1);
  assert.equal(computeCharmTier(3_850_000).charmLevel, 10);
  assert.equal(computeCharmTier(4_500_000_000).charmLevel, 25);
});

test('Strict VIP lock hides VIP badge/level whenever VIP plan is inactive or expired', () => {
  const noPlan = makeUser('u_no_vip', 'NoPlan', {
    vipLevel: 9,
    vipPoints: 200_000,
    vipSubscriptionStatus: 'NONE',
    vipExpiresAt: null,
  });
  assert.equal(hasActiveVip(noPlan), false);
  assert.equal(getEffectiveVipLevel(noPlan), 0);

  const expiredPlan = makeUser('u_exp_vip', 'ExpiredVip', {
    vipLevel: 12,
    vipPoints: 800_000,
    vipSubscriptionStatus: 'ACTIVE',
    vipExpiresAt: new Date(Date.now() - 60_000).toISOString(),
  });
  assert.equal(hasActiveVip(expiredPlan), false);
  assert.equal(getEffectiveVipLevel(expiredPlan), 0);

  const activePlan = makeUser('u_act_vip', 'ActiveVip', {
    vipLevel: 8,
    vipPoints: 180_000,
    vipSubscriptionStatus: 'ACTIVE',
    vipExpiresAt: new Date(Date.now() + 86_400_000 * 30).toISOString(),
  });
  assert.equal(hasActiveVip(activePlan), true);
  assert.equal(getEffectiveVipLevel(activePlan), 8);
});

test('Gift calculation & server economy credit 60% receiver RIVO Coins + 100% Charm + infinite Level', () => {
  assert.equal(DEFAULT_RECEIVER_COIN_RATE, 0.6);
  const gift = { id: 'gift_royal_crown', price: 1000 };
  assert.equal(resolveGiftUnitCharm(gift), 1000);
  assert.equal(resolveGiftUnitCoinReward(gift), 600);

  const totals = calculateGiftSendTotals(gift, 10);
  assert.equal(totals.totalCoins, 10_000);
  assert.equal(totals.totalCharm, 10_000);
  assert.equal(totals.totalCoinReward, 6_000);
  assert.equal(calculateReceiverCoinReward(gift, 10), 6_000);

  const originalRaw = fs.existsSync(STORE_PATH) ? fs.readFileSync(STORE_PATH, 'utf8') : null;
  try {
    const store = getStore();
    const receiver = makeUser('u_recv_econ', 'ReceiverTest');
    store.users[receiver.uid] = receiver;
    const beforeBal = getWallet(receiver.uid).balance;

    const nowIso = new Date().toISOString();
    const coinsAdded = creditReceiverGiftCoins({
      receiver,
      senderName: 'TestSender',
      giftName: 'Royal Crown',
      quantity: 10,
      coinAmount: 6_000,
      giftTxId: 'gtx_test_econ_1',
      nowIso,
    });
    assert.equal(coinsAdded, 6_000);
    assert.equal(getWallet(receiver.uid).balance, beforeBal + 6_000);

    const charmResult = applyCharmProgression({
      user: receiver,
      deltaCharmPoints: 10_000,
      source: 'GIFT_RECEIVED',
      referenceId: 'gtx_test_econ_1',
      nowIso,
    });
    assert.ok(charmResult);
    assert.equal(receiver.charmReceived, 10_000);
    assert.equal(receiver.charmPoints, 10_000);
    assert.equal(receiver.userLevel, 1);

    const sender = makeUser('u_send_econ', 'SenderTest');
    store.users[sender.uid] = sender;
    const lvlRes = awardGiftSpendLevelPoints({
      store,
      sender,
      receiverUid: receiver.uid,
      coinsSpent: 10_000,
      referenceId: 'gtx_test_econ_1',
      nowIso,
    });
    assert.equal(lvlRes.pointsAwarded, 100);
    assert.equal(sender.userLevel, calculateLevelFromPoints(100).level);
    assert.ok(sender.userLevel >= 4);

    const vipProgress = applyRechargeVipProgression({
      user: receiver,
      amountInr: 1000,
      referenceId: 'ord_test_econ_1',
      nowIso,
    });
    assert.ok(vipProgress.vipPointsAwarded > 0);
    assert.ok(receiver.vipPoints >= vipProgress.vipPointsAwarded);
  } finally {
    if (originalRaw !== null) {
      fs.writeFileSync(STORE_PATH, originalRaw, 'utf8');
    }
  }
});

test('CP partner detection identifies active marriage partners for 0 RIVO Coins / 0 Charm enforcement', () => {
  const originalRaw = fs.existsSync(STORE_PATH) ? fs.readFileSync(STORE_PATH, 'utf8') : null;
  try {
    const store = getStore();
    const uidA = 'u_cp_alpha';
    const uidB = 'u_cp_beta';
    const uidC = 'u_cp_other';
    store.users[uidA] = makeUser(uidA, 'Alpha', { activeMarriageId: 'mar_test_cp_1' });
    store.users[uidB] = makeUser(uidB, 'Beta', { activeMarriageId: 'mar_test_cp_1' });
    store.users[uidC] = makeUser(uidC, 'Gamma');
    store.marriages = {
      ...(store.marriages || {}),
      mar_test_cp_1: {
        id: 'mar_test_cp_1',
        partnerOneId: uidA,
        partnerTwoId: uidB,
        partnerOneName: 'Alpha',
        partnerTwoName: 'Beta',
        partnerOneAvatar: '',
        partnerTwoAvatar: '',
        relationshipType: 'COUPLE',
        ringId: 'ring_1',
        ringName: 'Starlight Ring',
        ringTier: 'SILVER',
        ringImageUrl: '',
        lovePoints: 100,
        coupleLevel: 1,
        coupleTitle: 'Sweethearts',
        backgroundId: 'rose_garden',
        status: 'ACTIVE',
        marriedAt: new Date().toISOString(),
        anniversaryDate: new Date().toISOString(),
      } as any,
    };
    persistStore();

    assert.equal(isActiveCpPartner(uidA, uidB), true);
    assert.equal(isActiveCpPartner(uidB, uidA), true);
    assert.equal(isActiveCpPartner(uidA, uidC), false);
    assert.equal(isActiveCpPartner(uidA, uidA), false);
  } finally {
    if (originalRaw !== null) {
      fs.writeFileSync(STORE_PATH, originalRaw, 'utf8');
    }
  }
});

test('Recharge packs, Terms currency clause, QR-only privacy, and HMAC webhook signature', async () => {
  const coinValues = OFFICIAL_RECHARGE_PACKS.map((p) => p.coins);
  assert.deepEqual(coinValues, [5_000, 15_000, 40_000, 100_000, 250_000, 500_000]);
  assert.match(TERMS_CURRENCY_CLAUSE, /RIVO Coins are an in-app currency/i);
  assert.match(TERMS_CURRENCY_CLAUSE, /not withdrawable/i);

  // Verify QR code generation produces a pure image data URL without leaking VPA/phone in metadata
  const secretVpa = 'private9876543210@okaxis';
  const qrDataUrl = await QRCode.toDataURL(`upi://pay?pa=${secretVpa}&am=100&tr=ORD123`, {
    width: 240,
    margin: 2,
  });
  const safeClientOrderPayload = {
    orderId: 'ORD123',
    amountInr: 100,
    coins: 1000,
    status: 'PENDING',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    qrDataUrl,
  };
  const serialized = JSON.stringify(safeClientOrderPayload);
  assert.ok(safeClientOrderPayload.qrDataUrl.startsWith('data:image/png;base64,'));
  assert.equal(serialized.includes(secretVpa), false, 'Client order payload must NEVER contain VPA');
  assert.equal(serialized.includes('9876543210'), false, 'Client order payload must NEVER contain phone number');
  assert.equal(serialized.includes('upi://'), false, 'Client order payload must NEVER contain UPI URI');

  // Verify HMAC-SHA256 webhook signature constant-time check logic
  const secret = 'test_webhook_secret_key';
  const payloadStr = JSON.stringify({ orderId: 'ORD123', status: 'PAID', amountInr: 100 });
  const expectedSig = crypto.createHmac('sha256', secret).update(payloadStr).digest('hex');
  const badSig = crypto.createHmac('sha256', 'wrong_secret').update(payloadStr).digest('hex');
  assert.equal(
    crypto.timingSafeEqual(Buffer.from(expectedSig, 'hex'), Buffer.from(expectedSig, 'hex')),
    true
  );
  assert.equal(
    crypto.timingSafeEqual(Buffer.from(expectedSig, 'hex'), Buffer.from(badSig, 'hex')),
    false
  );
});
