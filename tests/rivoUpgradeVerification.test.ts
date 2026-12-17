import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ModerationServiceUnavailableError,
  deletePendingProfileMedia,
  loadPendingProfileMedia,
  moderateProfileImage,
  parseAndValidateImageUpload,
  savePendingProfileMedia,
  setModerationProviderOverrideForTesting,
} from '../server/imageModeration';
import {
  DEFAULT_WEDDING_RINGS,
  OFFICIAL_SHOP_ANIMATED_FRAMES,
  VIP_EXCLUSIVE_ANIMATED_FRAMES,
  getStore,
  getUserPersonalGuardPoints,
  getWallet,
  persistStore,
  syncUserVipSubscriptionStatus,
} from '../server/store';
import {
  createMarriageProposal,
  getProposalEligibility,
  purchaseWeddingRing,
} from '../server/marriageService';
import {
  equipAnimatedFrame,
  evaluateAndCreditGiftReturnReward,
  getAnimatedFramesStateForUser,
  getGiftAnimationTier,
  purchaseAnimatedShopFrame,
} from '../server/rewardsAndVip';
import {
  cancelAndRefundSession,
  createGameSession,
  joinGameSession,
  leaveGameSession,
  processGameAction,
  startGameSession,
  togglePlayerReadyState,
} from '../server/games';
import type { RivoUserRecord } from '../src/types/rivo';

const STORE_PATH = path.join(process.cwd(), 'data', 'rivo-store.json');
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function makeTempUser(uid: string, username: string, overrides?: Partial<RivoUserRecord>): RivoUserRecord {
  const now = new Date().toISOString();
  return {
    uid,
    rivoId: `RIVO-T${uid.slice(-4).toUpperCase()}`,
    email: `${uid}@test.rivo.local`,
    emailVerified: true,
    username,
    avatarUrl: 'https://example.com/initial-dp.png',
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

async function runAllTests() {
  const originalStoreRaw = fs.existsSync(STORE_PATH) ? fs.readFileSync(STORE_PATH, 'utf8') : null;
  const createdPendingIds: string[] = [];

  try {
    const store = getStore();
    const u1 = makeTempUser('test_u1_rivo', 'TestAlpha', { vipLevel: 15 });
    const u2 = makeTempUser('test_u2_rivo', 'TestBeta', { vipLevel: 5 });
    const u3 = makeTempUser('test_u3_rivo', 'TestGamma');
    const u4 = makeTempUser('test_u4_rivo', 'TestDelta');
    const u5 = makeTempUser('test_u5_rivo', 'TestEpsilon');
    for (const u of [u1, u2, u3, u4, u5]) {
      store.users[u.uid] = u;
      store.wallets[u.uid] = {
        uid: u.uid,
        balance: 200_000,
        totalRecharged: 200_000,
        totalSpent: 0,
        updatedAt: new Date().toISOString(),
      };
    }

    // ------------------------------------------------------------------
    // SCENARIOS 1–3: Profile Photo Moderation 503 Retry, Pending Staging & Fail-Closed Safety
    // ------------------------------------------------------------------
    const decoded = parseAndValidateImageUpload(TINY_PNG_DATA_URL);
    setModerationProviderOverrideForTesting(async () => {
      throw new ModerationServiceUnavailableError('503 temporary demand spike');
    });

    let caught503 = false;
    try {
      await moderateProfileImage(decoded, 'avatar');
    } catch (err) {
      if (err instanceof ModerationServiceUnavailableError) caught503 = true;
    }
    assert.equal(caught503, true, '503 provider outage must fail closed with ModerationServiceUnavailableError');
    assert.equal(u1.avatarUrl, 'https://example.com/initial-dp.png', 'Existing DP must remain unchanged on 503');

    const pending = savePendingProfileMedia({
      uid: u1.uid,
      kind: 'avatar',
      image: decoded,
    });
    createdPendingIds.push(pending.pendingId);
    const loadedPending = loadPendingProfileMedia(u1.uid, pending.pendingId);
    assert.ok(loadedPending, 'Pending upload must be staged for retry');

    // Retry with safe verdict
    setModerationProviderOverrideForTesting(async () => ({
      safe: true,
      allowed: true,
      category: 'NONE',
      blockedCategory: 'NONE',
      confidence: 0.99,
      reason: 'Approved',
      provider: 'test-fallback',
    }));
    const retryVerdict = await moderateProfileImage(loadedPending!.image, 'avatar');
    assert.equal(retryVerdict.safe, true, 'Retry after provider recovery must succeed');

    // Unsafe image must be blocked
    setModerationProviderOverrideForTesting(async () => ({
      safe: false,
      allowed: false,
      category: 'SEXUAL',
      blockedCategory: 'SEXUAL',
      confidence: 0.96,
      reason: 'Nudity or sexually explicit content is not allowed.',
      provider: 'test-safety',
    }));
    const unsafeVerdict = await moderateProfileImage(decoded, 'avatar');
    assert.equal(unsafeVerdict.safe, false, 'Prohibited content must be strictly blocked');
    setModerationProviderOverrideForTesting(null);
    console.log('[PASS] 1-3. Profile Photo Moderation 503 pending-retry & fail-closed safety');

    // ------------------------------------------------------------------
    // SCENARIOS 4–6: Zero Free/Starter Rings & Personal Guard >= 1,000 Rule
    // ------------------------------------------------------------------
    assert.equal(
      DEFAULT_WEDDING_RINGS.some((r) => r.ringId === 'ring_eternal_solitaire' || r.priceCoins === 0),
      false,
      'No free/starter ring may exist in catalog'
    );
    assert.equal(u1.ownedRingIds?.length || 0, 0, 'New account must have zero free rings');

    // Target u2 has huge Guard (5,000), proposer u1 has 0 Guard and no ring
    store.giftTransactions.push({
      id: 'gtx_target_guard_only',
      senderId: u2.uid,
      senderName: u2.username,
      receiverId: u3.uid,
      receiverName: u3.username,
      giftId: 'gift_rose',
      giftName: 'Rose',
      giftPrice: 50,
      quantity: 100,
      totalCoins: 5_000,
      isCinematic: false,
      idempotencyKey: 'test_gtx_target_guard',
      roomId: null,
      createdAt: new Date().toISOString(),
    });
    assert.equal(getUserPersonalGuardPoints(u1.uid), 0, 'Proposer personal Guard must ignore target Guard');
    assert.equal(getUserPersonalGuardPoints(u2.uid), 5_000, 'Target Guard counted separately');

    const eligNoRingNoGuard = getProposalEligibility(u1.uid, u2.uid);
    assert.equal(eligNoRingNoGuard.canPropose, false, 'Cannot propose without purchased ring and >= 1,000 Guard');

    // Purchase a real paid ring for u1, still 0 personal Guard -> still blocked!
    const paidRing = DEFAULT_WEDDING_RINGS[0];
    assert.ok(paidRing.priceCoins > 0, 'First ring must have price > 0');
    purchaseWeddingRing({ uid: u1.uid, ringId: paidRing.ringId, idempotencyKey: 'test_ring_buy_1' });
    const eligRingOnly = getProposalEligibility(u1.uid, u2.uid);
    assert.equal(eligRingOnly.canPropose, false, 'Cannot propose with ring but personal Guard < 1,000');

    let blockedMsg = '';
    try {
      createMarriageProposal({ senderUid: u1.uid, targetUid: u2.uid, ringId: paidRing.ringId });
    } catch (e: any) {
      blockedMsg = e.message;
    }
    assert.match(blockedMsg, /1,000/i, 'Server proposal creation must reject personal Guard < 1,000');

    // Credit >= 1,000 personal Guard to u1 -> proposal succeeds!
    store.giftTransactions.push({
      id: 'gtx_proposer_guard_1000',
      senderId: u1.uid,
      senderName: u1.username,
      receiverId: u3.uid,
      receiverName: u3.username,
      giftId: 'gift_bouquet',
      giftName: 'Bouquet',
      giftPrice: 1_000,
      quantity: 1,
      totalCoins: 1_000,
      isCinematic: false,
      idempotencyKey: 'test_gtx_proposer_guard',
      roomId: null,
      createdAt: new Date().toISOString(),
    });
    assert.equal(getUserPersonalGuardPoints(u1.uid), 1_000);
    const eligReady = getProposalEligibility(u1.uid, u2.uid);
    assert.equal(eligReady.canPropose, true, 'Proposer with purchased ring + >= 1,000 personal Guard must pass');
    const prop = createMarriageProposal({ senderUid: u1.uid, targetUid: u2.uid, ringId: paidRing.ringId });
    assert.equal(prop.status, 'PENDING', 'Valid proposal must be created');
    console.log('[PASS] 4-6. Zero free rings & strict proposer Personal Guard >= 1,000');

    // ------------------------------------------------------------------
    // SCENARIOS 7–11: Real-Player-Only Games (2-4 Players, Zero Bots, Coin Escrow & Funded Pool)
    // ------------------------------------------------------------------
    const u1BalBeforeGame = getWallet(u1.uid).balance;
    const u2BalBeforeGame = getWallet(u2.uid).balance;
    const session = createGameSession({
      gameType: 'space_mafia',
      hostUid: u1.uid,
      hostUsername: u1.username,
      visibility: 'PUBLIC',
      entryFeeCoins: 100,
    });
    assert.equal(getWallet(u1.uid).balance, u1BalBeforeGame - 100, 'Host entry fee deducted once');
    assert.equal(session.players.every((p) => p.isBot === false), true, 'Zero bots allowed');

    // Start with 1 player blocked
    let startSingleFailed = false;
    try {
      startGameSession(session);
    } catch {
      startSingleFailed = true;
    }
    assert.equal(startSingleFailed, true, 'Cannot start game with fewer than 2 real players');

    // Join player 2 & duplicate reconnect does NOT double charge!
    joinGameSession(session, u2.uid, u2.username);
    assert.equal(getWallet(u2.uid).balance, u2BalBeforeGame - 100, 'Player 2 entry fee deducted once');
    joinGameSession(session, u2.uid, u2.username);
    assert.equal(getWallet(u2.uid).balance, u2BalBeforeGame - 100, 'Reconnect must NEVER double-charge entry fee');

    // Join players 3 & 4 -> 5th player rejected (max 4)
    joinGameSession(session, u3.uid, u3.username);
    joinGameSession(session, u4.uid, u4.username);
    let fifthBlocked = false;
    try {
      joinGameSession(session, u5.uid, u5.username);
    } catch {
      fifthBlocked = true;
    }
    assert.equal(fifthBlocked, true, '5th player must be blocked (strict max 4 players)');

    // Leave lobby refunds entry fee accurately
    const u4BalAfterJoin = getWallet(u4.uid).balance;
    const leaveRes = leaveGameSession(session, u4.uid);
    assert.equal(leaveRes.refundedCoins, 100, 'Leaving waiting lobby must refund paid entry fee');
    assert.equal(getWallet(u4.uid).balance, u4BalAfterJoin + 100, 'Wallet balance restored after lobby leave');

    // Ready players & test unfunded prize pool guard
    togglePlayerReadyState(session, u2.uid, true);
    togglePlayerReadyState(session, u3.uid, true);
    const savedPool = store.gameConfig.platformRewardPoolBalance;
    store.gameConfig.platformRewardPoolBalance = 0; // Insufficient to top-up 300 pot -> 400 prize
    let unfundedBlocked = false;
    try {
      startGameSession(session);
    } catch {
      unfundedBlocked = true;
    }
    assert.equal(unfundedBlocked, true, 'Must block starting paid game if platform reward pool cannot cover prize');

    // Restore funded pool and start + complete Battle Quiz match for clean winner payout
    store.gameConfig.platformRewardPoolBalance = savedPool;
    cancelAndRefundSession(session, 'Test cleanup');

    const quizSession = createGameSession({
      gameType: 'battle_quiz',
      hostUid: u1.uid,
      hostUsername: u1.username,
      entryFeeCoins: 100,
    });
    const u1PreQuiz = getWallet(u1.uid).balance;
    joinGameSession(quizSession, u2.uid, u2.username);
    togglePlayerReadyState(quizSession, u2.uid, true);
    const poolBeforeQuiz = store.gameConfig.platformRewardPoolBalance;
    startGameSession(quizSession);
    // Collected pot = 200, prize = 400 -> 200 reserved from platformRewardPoolBalance
    assert.equal(store.gameConfig.platformRewardPoolBalance, poolBeforeQuiz - 200, 'Platform pool funds exact delta');

    // u1 answers every question correctly, u2 answers wrong -> u1 wins 400 coins!
    for (let r = 0; r < 6; r++) {
      const q = quizSession.battleQuiz!.questions[r];
      const wrongIdx = (q.correctIndex + 1) % q.options.length;
      processGameAction(quizSession, u1.uid, { optionIndex: q.correctIndex });
      processGameAction(quizSession, u2.uid, { optionIndex: wrongIdx });
    }
    assert.equal(quizSession.status, 'FINISHED', 'Battle Quiz must finish after 6 rounds');
    assert.equal(quizSession.winnerUid, u1.uid, 'Highest scorer must win');
    assert.equal(quizSession.payoutPerWinnerCoins, 400, 'Winner must receive exact funded 400 coin prize');
    assert.equal(getWallet(u1.uid).balance, u1PreQuiz + 400, 'Winner wallet credited accurately once');
    console.log('[PASS] 7-11. Zero-bot 2–4 player games, single escrow charge, refund & funded prize payout');

    // ------------------------------------------------------------------
    // SCENARIOS 12–15: Animated Profile Frames (Shop 500-1,500 Coins/3d vs VIP Exclusive Expiry & Renewal)
    // ------------------------------------------------------------------
    assert.equal(
      OFFICIAL_SHOP_ANIMATED_FRAMES.some((f) => f.tier === 'VIP' || f.id.startsWith('vip_')),
      false,
      'Shop animated frames catalog must contain ZERO VIP frames'
    );
    assert.equal(OFFICIAL_SHOP_ANIMATED_FRAMES.length, 11, 'Shop must contain all 11 non-VIP frames');
    assert.equal(VIP_EXCLUSIVE_ANIMATED_FRAMES.length, 2, 'VIP Benefits must contain both VIP-exclusive frames');
    assert.equal(
      OFFICIAL_SHOP_ANIMATED_FRAMES.every((f) => f.priceCoins >= 500 && f.priceCoins <= 1500 && f.durationDays === 3),
      true,
      'All Shop frames must cost 500–1,500 coins for 3 days'
    );

    const shopFrame = OFFICIAL_SHOP_ANIMATED_FRAMES[0];
    const t0 = Date.now();
    const firstBuy = purchaseAnimatedShopFrame({
      user: u1,
      frameId: shopFrame.id,
      idempotencyKey: 'test_frame_buy_1',
      nowMs: t0,
    });
    assert.equal(firstBuy.ownership.totalPurchases, 1);
    const exp1 = Date.parse(firstBuy.ownership.expiresAt);
    assert.ok(Math.abs(exp1 - (t0 + 3 * 86_400_000)) < 2_000, 'Initial purchase grants 3 days');

    // Repeat purchase stacks +3 days
    const secondBuy = purchaseAnimatedShopFrame({
      user: u1,
      frameId: shopFrame.id,
      idempotencyKey: 'test_frame_buy_2',
      nowMs: t0 + 1000,
    });
    assert.equal(secondBuy.ownership.totalPurchases, 2);
    const exp2 = Date.parse(secondBuy.ownership.expiresAt);
    assert.ok(Math.abs(exp2 - (t0 + 6 * 86_400_000)) < 2_000, 'Repeat purchase stacks +3 days');

    // Attempting to purchase a VIP frame via Shop route must fail
    let vipBuyBlocked = false;
    try {
      purchaseAnimatedShopFrame({
        user: u1,
        frameId: 'vip_royal_lion_crown',
        idempotencyKey: 'test_vip_buy_blocked',
      });
    } catch {
      vipBuyBlocked = true;
    }
    assert.equal(vipBuyBlocked, true, 'VIP exclusive frames must NEVER be purchasable in Shop');

    // VIP frame equipping requires ACTIVE VIP; expires automatically; restores on renewal
    let vipEquipWithoutSubFailed = false;
    try {
      equipAnimatedFrame({ user: u1, frameId: 'vip_royal_lion_crown' });
    } catch {
      vipEquipWithoutSubFailed = true;
    }
    assert.equal(vipEquipWithoutSubFailed, true, 'Cannot equip VIP frame without active VIP subscription');

    // Activate VIP -> equip VIP frame succeeds
    u1.vipSubscriptionStatus = 'ACTIVE';
    u1.vipExpiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
    equipAnimatedFrame({ user: u1, frameId: 'vip_royal_lion_crown' });
    assert.equal(u1.frameId, 'vip_royal_lion_crown', 'VIP frame equipped while VIP is ACTIVE');

    // Expire VIP -> VIP frame automatically deactivates (falls back to active paid Shop frame if owned, otherwise 'default')
    u1.vipExpiresAt = new Date(Date.now() - 60_000).toISOString();
    syncUserVipSubscriptionStatus(u1);
    assert.equal(u1.vipSubscriptionStatus, 'EXPIRED', 'VIP status transitions to EXPIRED');
    assert.notEqual(u1.frameId, 'vip_royal_lion_crown', 'VIP exclusive frame must be deactivated on VIP expiry');
    assert.equal(u1.frameId, shopFrame.id, 'Falls back cleanly to active owned Shop frame when available');

    // Also verify fallback to 'default' when user owns no active Shop frames
    u2.vipSubscriptionStatus = 'ACTIVE';
    u2.vipExpiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
    equipAnimatedFrame({ user: u2, frameId: 'vip_gold_laurel' });
    assert.equal(u2.frameId, 'vip_gold_laurel');
    u2.vipExpiresAt = new Date(Date.now() - 60_000).toISOString();
    syncUserVipSubscriptionStatus(u2);
    assert.equal(u2.frameId, 'default', 'VIP exclusive frame falls back to default when no Shop frame is active');

    // Renew VIP -> VIP frame can be equipped again!
    u1.vipSubscriptionStatus = 'ACTIVE';
    u1.vipExpiresAt = new Date(Date.now() + 30 * 86_400_000).toISOString();
    equipAnimatedFrame({ user: u1, frameId: 'vip_royal_lion_crown' });
    const framesState = getAnimatedFramesStateForUser(u1);
    assert.equal(framesState.equippedFrameId, 'vip_royal_lion_crown', 'VIP frame restored upon VIP renewal');
    console.log('[PASS] 12-15. Shop vs VIP frame separation, 3-day stacking, VIP expiry deactivation & renewal');

    // ------------------------------------------------------------------
    // SCENARIOS 16–18: VIP Gift Full-Screen CINEMATIC Showcase + Return Gold Coins & Charm
    // ------------------------------------------------------------------
    const vipGifts = store.gifts.filter((g) => (g.minVipLevel ?? 0) > 0);
    assert.ok(vipGifts.length >= 7, 'All 7 VIP gifts must exist in catalog');
    for (const vg of vipGifts) {
      assert.equal(
        getGiftAnimationTier(vg.price, true),
        'CINEMATIC',
        `VIP gift ${vg.name} must always trigger CINEMATIC full-screen animation`
      );
    }

    const sampleVipGift = vipGifts[0]; // e.g., VR Glasses (150 coins, VIP 3)
    const vipGiftTx = {
      id: 'gtx_vip_return_test',
      senderId: u1.uid,
      senderName: u1.username,
      receiverId: u2.uid,
      receiverName: u2.username,
      giftId: sampleVipGift.id,
      giftName: sampleVipGift.name,
      giftPrice: sampleVipGift.price,
      quantity: 1,
      totalCoins: sampleVipGift.price,
      isCinematic: true,
      idempotencyKey: 'test_gtx_vip_return',
      roomId: null,
      createdAt: new Date().toISOString(),
    };
    const rewardRes = evaluateAndCreditGiftReturnReward({
      giftTx: vipGiftTx,
      gift: sampleVipGift,
      sender: u1,
      receiver: u2,
    });
    assert.ok(rewardRes, 'VIP gift must trigger return reward record');
    assert.ok(
      (rewardRes?.coinsAwarded || 0) > 0,
      'VIP gift must award return RIVO Coins'
    );
    assert.ok(
      (rewardRes?.charmAwarded || 0) > 0,
      'VIP gift must award return Charm'
    );
    console.log('[PASS] 16-18. All VIP gifts trigger CINEMATIC full-screen animations + Return RIVO Coins & Charm');

    console.log('\nALL 18 RIVO UPGRADE VERIFICATION SCENARIOS PASSED 100%!');
  } finally {
    setModerationProviderOverrideForTesting(null);
    for (const pid of createdPendingIds) {
      deletePendingProfileMedia(pid);
    }
    if (originalStoreRaw !== null) {
      fs.writeFileSync(STORE_PATH, originalStoreRaw, 'utf8');
    }
  }
}

runAllTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
