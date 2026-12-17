import crypto from 'crypto';
import type {
  AdminRole,
  AnimatedFrameItem,
  CharmProgressionRecord,
  GiftAnimationTier,
  GiftItem,
  GiftReturnRewardConfig,
  GiftReturnRewardRecord,
  GiftRewardPriceRule,
  GiftTransaction,
  OwnedProfileFrame,
  PackageInventoryItem,
  PackageRewardCategory,
  RivoUserRecord,
  VipPaymentRecord,
  VipProgressionSummary,
  VipSubscriptionPlan,
  VipSubscriptionRecord,
  WalletTransaction,
} from '../src/types/rivo.ts';
import {
  ANIMATED_FRAME_DURATION_DAYS,
  OFFICIAL_SHOP_ANIMATED_FRAMES,
  OFFICIAL_VIP_PLANS,
  VIP_COINS_PER_POINT,
  VIP_EXCLUSIVE_ANIMATED_FRAMES,
  VIP_LEVEL_THRESHOLDS,
  appendAuditLog,
  appendCoinLedger,
  computeCharmTier,
  computeVipLevelFromPoints,
  enforceFixedOwnerSeat,
  getActiveOwnedShopFrames,
  getEffectiveVipLevel,
  getStore,
  getWallet,
  hasActiveVip,
  isVipExclusiveFrameId,
  persistStore,
  syncUserActiveFrame,
  syncUserVipSubscriptionStatus,
} from './store.ts';
import { reverseCoupleGiftLoveProgression } from './marriageService.ts';
import { reverseRefundedGiftLevelPoints } from './levelService.ts';
import { reverseBffGiftBondPoints } from './bffBondService.ts';
import { recordGuardPointsFromGift } from './guardService.ts';
import { calculateGiftSendTotals } from '../src/config/giftsConfig.ts';
import {
  VIP_POINTS_PER_RECHARGE_INR,
  calculateGiftReturnBounds,
  resolveFreeGiftReceiverCharm,
} from '../src/config/economyConfig.ts';

// ============================================================================
// GIFT ANIMATION TIER CLASSIFICATION (STRICT PRICE RULES - ZERO GAPS)
// ============================================================================
// - 50 to 4,999 coins      -> NORMAL    (Basic Animation)
// - 5,000 to 10,000 coins  -> PREMIUM   (Intermediate Animation)
// - 10,001+ coins          -> CINEMATIC (Premium Full-Screen Animation; covers 10,001-10,998+)
export function getGiftAnimationTier(unitPrice: number, isVipGift = false): GiftAnimationTier {
  if (isVipGift) return 'CINEMATIC';
  const price = Math.max(0, Number(unitPrice) || 0);
  if (price >= 10_001) return 'CINEMATIC';
  if (price >= 5_000) return 'PREMIUM';
  return 'NORMAL';
}

/**
 * Exact Receiver Charm rule: 10 charm per 50 coins -> floor(totalPrice * 0.2).
 */
export function calculateReceiverCharm(
  gift: Pick<GiftItem, 'id' | 'price' | 'charmValue' | 'charmReward'>,
  quantity: number
): number {
  return calculateGiftSendTotals(gift, quantity).totalCharm;
}

/**
 * Draws a single server-side CSPRNG whole-number RIVO Coin return for a gift send:
 * uniform random integer between floor(totalPrice * coinReturnMinPct) and floor(totalPrice * coinReturnMaxPct),
 * then clamped to the hard maximum coinReturnMaxPerSend (5,000).
 */
export function rollServerGiftReturnCoins(
  totalPrice: number,
  unitPrice?: number
): number {
  const safeTotal = Math.max(0, Math.floor(Number(totalPrice) || 0));
  const effectiveUnitPrice =
    unitPrice !== undefined ? Math.max(0, Math.floor(Number(unitPrice) || 0)) : safeTotal;
  if (effectiveUnitPrice <= 50 || safeTotal <= 50) return 0;

  const bounds = calculateGiftReturnBounds(safeTotal, effectiveUnitPrice);
  if (!bounds.coinReturnEligible || bounds.maxCoins <= 0 || bounds.rawMaxCoins <= 0) {
    return 0;
  }
  const rawDraw =
    bounds.rawMaxCoins > bounds.rawMinCoins
      ? crypto.randomInt(bounds.rawMinCoins, bounds.rawMaxCoins + 1)
      : bounds.rawMinCoins;
  // Guarantee returned coins are strictly less than the gift price and within maxPerSend
  return Math.min(bounds.maxPerSend, Math.max(0, safeTotal - 1), Math.max(0, rawDraw));
}

/**
 * Draws the server-side random Receiver RIVO Coins return for a gift + quantity.
 */
export function calculateReceiverCoinReward(
  gift: Pick<GiftItem, 'id' | 'price'>,
  quantity: number
): number {
  const qty = Math.max(1, Math.min(999, Math.floor(Number(quantity) || 1)));
  const unitPrice = Math.max(0, Math.floor(Number(gift.price) || 0));
  return rollServerGiftReturnCoins(unitPrice * qty, unitPrice);
}

const ANNOUNCEMENT_BLOCKED_PATTERNS: RegExp[] = [
  /\b(fuck|fucking|shit|bitch|asshole|bastard|cunt|dick|pussy|whore|slut|nigger|faggot|retard|rape|kill\s+yourself|kys)\b/i,
  /(https?:\/\/|www\.|t\.me\/|wa\.me\/|discord\.gg\/)/i,
  /[<>`]/,
];

export function sanitizeGiftCustomMessage(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!cleaned) return null;
  const trimmed = cleaned.slice(0, 60).trim();
  if (!trimmed) return null;
  for (const pattern of ANNOUNCEMENT_BLOCKED_PATTERNS) {
    if (pattern.test(trimmed)) {
      throw new Error('Server announcement message contains blocked language or links. Please revise it.');
    }
  }
  return trimmed;
}

// ============================================================================
// SUPER ADMIN CONFIG VALIDATION FOR RANDOM GIFT RETURN REWARDS
// ============================================================================
function parseNullableNonNegativeInt(value: unknown, fieldName: string): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) {
    throw new Error(`${fieldName} must be a non-negative whole number or empty.`);
  }
  return num;
}

function parseNullableProbability(value: unknown, fieldName: string): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    throw new Error(`${fieldName} must be between 0 and 100.`);
  }
  return Math.round(num * 100) / 100;
}

export function sanitizeGiftRewardConfigUpdate(
  input: Partial<GiftReturnRewardConfig>,
  actorEmail: string
): GiftReturnRewardConfig {
  const coinRewardsEnabled = Boolean(input.coinRewardsEnabled);
  const charmRewardsEnabled = Boolean(input.charmRewardsEnabled);

  const coinProbabilityPct = parseNullableProbability(input.coinProbabilityPct, 'Coin reward probability');
  const minCoinReward = parseNullableNonNegativeInt(input.minCoinReward, 'Minimum coin reward');
  const maxCoinReward = parseNullableNonNegativeInt(input.maxCoinReward, 'Maximum coin reward');

  if (minCoinReward !== null && maxCoinReward !== null && minCoinReward > maxCoinReward) {
    throw new Error('Minimum coin reward cannot exceed maximum coin reward.');
  }

  const charmProbabilityPct = parseNullableProbability(input.charmProbabilityPct, 'Charm reward probability');
  const minCharmReward = parseNullableNonNegativeInt(input.minCharmReward, 'Minimum charm reward');
  const maxCharmReward = parseNullableNonNegativeInt(input.maxCharmReward, 'Maximum charm reward');

  if (minCharmReward !== null && maxCharmReward !== null && minCharmReward > maxCharmReward) {
    throw new Error('Minimum charm reward cannot exceed maximum charm reward.');
  }

  const rawRules = Array.isArray(input.priceRules) ? input.priceRules : [];
  if (rawRules.length > 20) {
    throw new Error('You can configure up to 20 gift price reward rules.');
  }

  const priceRules: GiftRewardPriceRule[] = rawRules.map((rule, idx) => {
    const label = String(rule?.label || `Tier ${idx + 1}`).trim().slice(0, 48) || `Tier ${idx + 1}`;
    const minGiftPrice = parseNullableNonNegativeInt(rule?.minGiftPrice, `Rule "${label}" min gift price`);
    if (minGiftPrice === null) {
      throw new Error(`Rule "${label}" requires a minimum gift price.`);
    }
    const maxGiftPrice = parseNullableNonNegativeInt(rule?.maxGiftPrice, `Rule "${label}" max gift price`);
    if (maxGiftPrice !== null && maxGiftPrice < minGiftPrice) {
      throw new Error(`Rule "${label}" max gift price cannot be lower than min gift price.`);
    }
    const rMinCoins = parseNullableNonNegativeInt(rule?.minCoins, `Rule "${label}" min coins`);
    const rMaxCoins = parseNullableNonNegativeInt(rule?.maxCoins, `Rule "${label}" max coins`);
    if (rMinCoins !== null && rMaxCoins !== null && rMinCoins > rMaxCoins) {
      throw new Error(`Rule "${label}" min coins cannot exceed max coins.`);
    }
    const rMinCharm = parseNullableNonNegativeInt(rule?.minCharm, `Rule "${label}" min charm`);
    const rMaxCharm = parseNullableNonNegativeInt(rule?.maxCharm, `Rule "${label}" max charm`);
    if (rMinCharm !== null && rMaxCharm !== null && rMinCharm > rMaxCharm) {
      throw new Error(`Rule "${label}" min charm cannot exceed max charm.`);
    }
    return {
      id: typeof rule?.id === 'string' && rule.id.trim() ? rule.id.trim().slice(0, 40) : `rule_${crypto.randomBytes(4).toString('hex')}`,
      label,
      minGiftPrice,
      maxGiftPrice,
      coinEnabled: Boolean(rule?.coinEnabled),
      coinProbabilityPct: parseNullableProbability(rule?.coinProbabilityPct, `Rule "${label}" coin probability`),
      minCoins: rMinCoins,
      maxCoins: rMaxCoins,
      charmEnabled: Boolean(rule?.charmEnabled),
      charmProbabilityPct: parseNullableProbability(rule?.charmProbabilityPct, `Rule "${label}" charm probability`),
      minCharm: rMinCharm,
      maxCharm: rMaxCharm,
    };
  });

  const rawAnti = input.antiFarming || ({} as GiftReturnRewardConfig['antiFarming']);
  const antiFarming = {
    blockSelfGifting: rawAnti.blockSelfGifting !== false,
    minGiftPriceForReward: parseNullableNonNegativeInt(
      rawAnti.minGiftPriceForReward,
      'Minimum gift price for reward'
    ),
    maxRewardsPerRecipientPerHour: parseNullableNonNegativeInt(
      rawAnti.maxRewardsPerRecipientPerHour,
      'Max rewards per recipient per hour'
    ),
    maxRewardsPerSenderPairPerHour: parseNullableNonNegativeInt(
      rawAnti.maxRewardsPerSenderPairPerHour,
      'Max rewards per sender-recipient pair per hour'
    ),
    cooldownSecondsPerPair: parseNullableNonNegativeInt(
      rawAnti.cooldownSecondsPerPair,
      'Cooldown seconds per sender-recipient pair'
    ),
  };

  return {
    coinRewardsEnabled,
    charmRewardsEnabled,
    coinProbabilityPct,
    minCoinReward,
    maxCoinReward,
    charmProbabilityPct,
    minCharmReward,
    maxCharmReward,
    priceRules,
    antiFarming,
    updatedBy: actorEmail,
    updatedAt: new Date().toISOString(),
  };
}

// ============================================================================
// CHARM PROGRESSION & LIVE ROOM BADGE SYNCHRONIZATION
// ============================================================================
export function syncUserBadgesAcrossRooms(user: RivoUserRecord): void {
  const store = getStore();
  syncUserVipSubscriptionStatus(user, Date.now());
  const effectiveVipLevel = getEffectiveVipLevel(user);
  const effectiveNameColor = effectiveVipLevel > 0 ? user.nameColor : '#FFFFFF';
  for (const room of Object.values(store.rooms)) {
    if (room.ownerUid === user.uid) {
      room.ownerVipLevel = effectiveVipLevel;
      enforceFixedOwnerSeat(room, store.users);
    }
    for (const p of room.participants || []) {
      if (p.uid === user.uid) {
        p.charmTier = user.charmTier;
        p.charmLevel = user.charmLevel;
        p.vipLevel = effectiveVipLevel;
        p.userLevel = user.userLevel;
        p.nameColor = effectiveNameColor;
      }
    }
    for (const m of room.permanentMembers || []) {
      if (m.uid === user.uid) {
        m.charmTier = user.charmTier;
        m.charmLevel = user.charmLevel;
        m.vipLevel = effectiveVipLevel;
        m.userLevel = user.userLevel;
      }
    }
    for (const seat of room.seats || []) {
      if (seat.occupantUid === user.uid) {
        seat.occupantCharmTier = user.charmTier;
        seat.occupantCharmLevel = user.charmLevel;
        seat.occupantVipLevel = effectiveVipLevel;
        seat.occupantUserLevel = user.userLevel;
        seat.occupantFrameId = user.frameId;
        seat.occupantNameColor = effectiveNameColor;
      }
    }
  }
}

/**
 * Credits RIVO Coins directly to a gift receiver's unified wallet balance + atomic ledger entry.
 */
export function creditReceiverGiftCoins(params: {
  receiver: RivoUserRecord;
  senderName: string;
  giftName: string;
  quantity: number;
  coinAmount: number;
  giftTxId: string;
  nowIso: string;
}): number {
  const amount = Math.max(0, Math.floor(params.coinAmount || 0));
  if (amount <= 0) return 0;
  const store = getStore();
  const receiverWallet = getWallet(params.receiver.uid);
  const balanceBefore = Math.max(0, Math.floor(receiverWallet.balance || 0));
  receiverWallet.balance = balanceBefore + amount;
  receiverWallet.updatedAt = params.nowIso;
  params.receiver.updatedAt = params.nowIso;

  store.walletTransactions.unshift({
    id: `tx_grc_${crypto.randomBytes(6).toString('hex')}`,
    uid: params.receiver.uid,
    type: 'GIFT_RETURN_REWARD',
    amount,
    balanceBefore,
    balanceAfter: receiverWallet.balance,
    idempotencyKey: `gift_direct_coins:${params.giftTxId}`,
    referenceId: params.giftTxId,
    description: `Received +${amount.toLocaleString()} RIVO Coins from ${params.quantity}x ${params.giftName} (${params.senderName})`,
    createdAt: params.nowIso,
  });
  appendCoinLedger({
    userId: params.receiver.uid,
    amount,
    balanceAfter: receiverWallet.balance,
    type: 'GIFT_RECEIVED',
    reference: params.giftTxId,
    description: `Gift reward from ${params.quantity}x ${params.giftName} (${params.senderName})`,
    time: params.nowIso,
  });
  return amount;
}

/**
 * Awards primary VIP progression points from verified real-money coin recharges or VIP plan purchases.
 */
export function applyRechargeVipProgression(params: {
  user: RivoUserRecord;
  amountInr: number;
  referenceId: string;
  nowIso: string;
}): { vipPointsAwarded: number; previousLevel: number; newLevel: number } {
  const safeInr = Math.max(0, Math.floor(Number(params.amountInr) || 0));
  const previousLevel = Math.max(1, params.user.vipLevel || 1);
  const vipPointsAwarded = Math.max(0, Math.round(safeInr * VIP_POINTS_PER_RECHARGE_INR));
  if (vipPointsAwarded <= 0) {
    return { vipPointsAwarded: 0, previousLevel, newLevel: previousLevel };
  }

  const store = getStore();
  params.user.vipPoints = Math.max(0, Math.floor(params.user.vipPoints || 0)) + vipPointsAwarded;
  const newLevel = computeVipLevelFromPoints(params.user.vipPoints);
  params.user.vipLevel = newLevel;
  if (newLevel >= 15) {
    params.user.vipTitle = 'RIVO LEGEND';
  }
  params.user.updatedAt = params.nowIso;

  store.vipPointsHistory.unshift({
    id: `vph_${crypto.randomBytes(6).toString('hex')}`,
    uid: params.user.uid,
    deltaPoints: vipPointsAwarded,
    source: 'RECHARGE',
    referenceId: params.referenceId,
    createdAt: params.nowIso,
  });
  if (store.vipPointsHistory.length > 5000) {
    store.vipPointsHistory = store.vipPointsHistory.slice(0, 5000);
  }
  syncUserBadgesAcrossRooms(params.user);
  return { vipPointsAwarded, previousLevel, newLevel };
}

export function applyCharmProgression(params: {
  user: RivoUserRecord;
  deltaCharmPoints: number;
  source: CharmProgressionRecord['source'];
  referenceId: string;
  nowIso: string;
}): CharmProgressionRecord | null {
  const delta = Math.max(0, Math.floor(params.deltaCharmPoints || 0));
  if (delta <= 0) return null;

  const store = getStore();
  const beforePoints = Math.max(0, Math.floor(params.user.charmReceived ?? params.user.charmPoints ?? 0));
  const beforeTier = params.user.charmTier;
  const beforeLevel = params.user.charmLevel;

  params.user.charmPoints = beforePoints + delta;
  params.user.charmReceived = params.user.charmPoints;
  const nextCharm = computeCharmTier(params.user.charmPoints);
  params.user.charmTier = nextCharm.charmTier;
  params.user.charmLevel = nextCharm.charmLevel;
  params.user.updatedAt = params.nowIso;

  syncUserBadgesAcrossRooms(params.user);

  const record: CharmProgressionRecord = {
    id: `chm_${crypto.randomBytes(6).toString('hex')}`,
    uid: params.user.uid,
    source: params.source,
    referenceId: params.referenceId,
    deltaCharmPoints: delta,
    charmPointsBefore: beforePoints,
    charmPointsAfter: params.user.charmPoints,
    charmTierBefore: beforeTier,
    charmTierAfter: params.user.charmTier,
    charmLevelBefore: beforeLevel,
    charmLevelAfter: params.user.charmLevel,
    createdAt: params.nowIso,
  };

  store.charmHistory.unshift(record);
  if (store.charmHistory.length > 5000) {
    store.charmHistory = store.charmHistory.slice(0, 5000);
  }
  return record;
}

// ============================================================================
// SERVER-AUTHORITATIVE VIP PROGRESSION ENGINE (50 GIFT COINS = 1 VIP POINT)
// ============================================================================
/**
 * Awards lifetime VIP progression points strictly from successfully sent eligible gifts.
 * Preserves fractional coin spending remainder (0..49) so no eligible gift spend is ever lost.
 * Never triggered by subscriptions, receiving gifts, recharges, tasks, or failed/refunded gifts.
 */
export function applyEligibleGiftVipProgression(params: {
  sender: RivoUserRecord;
  receiverUid: string;
  totalCoins: number;
  nowIso: string;
}): {
  vipPointsAwarded: number;
  previousLevel: number;
  newLevel: number;
  remainderCoins: number;
} {
  const { sender, receiverUid, totalCoins, nowIso } = params;
  const previousLevel = Math.max(1, sender.vipLevel || 1);

  // Allow self-gifting and normal gifting to earn VIP points identically
  if (!receiverUid || !Number.isFinite(totalCoins) || totalCoins <= 0) {
    return {
      vipPointsAwarded: 0,
      previousLevel,
      newLevel: previousLevel,
      remainderCoins: sender.vipCoinRemainder || 0,
    };
  }

  const priorRemainder = Math.max(0, Math.min(VIP_COINS_PER_POINT - 1, Math.floor(sender.vipCoinRemainder || 0)));
  const coinPool = priorRemainder + Math.floor(totalCoins);
  const vipPointsAwarded = Math.floor(coinPool / VIP_COINS_PER_POINT);
  const remainderCoins = coinPool % VIP_COINS_PER_POINT;

  sender.vipCoinRemainder = remainderCoins;
  sender.vipPoints = Math.max(0, Math.floor(sender.vipPoints || 0)) + vipPointsAwarded;
  const newLevel = computeVipLevelFromPoints(sender.vipPoints);
  sender.vipLevel = newLevel;
  if (newLevel >= 15) {
    sender.vipTitle = 'RIVO LEGEND';
  }

  const store = getStore();
  if (vipPointsAwarded > 0) {
    store.vipPointsHistory.unshift({
      id: `vph_${crypto.randomBytes(6).toString('hex')}`,
      uid: sender.uid,
      deltaPoints: vipPointsAwarded,
      source: 'GIFT_SENT',
      referenceId: receiverUid,
      createdAt: nowIso,
    });
    if (store.vipPointsHistory.length > 5000) {
      store.vipPointsHistory = store.vipPointsHistory.slice(0, 5000);
    }
  }

  if (!Array.isArray(sender.ownedCosmetics)) {
    sender.ownedCosmetics = ['default', 'obsidian', 'none', 'vip_frame_1'];
  }
  for (let lvl = 1; lvl <= newLevel; lvl++) {
    const frame = `vip_frame_${lvl}`;
    if (!sender.ownedCosmetics.includes(frame)) sender.ownedCosmetics.push(frame);
    if (lvl >= 3 && !sender.ownedCosmetics.includes(`vip_entrance_${lvl}`)) {
      sender.ownedCosmetics.push(`vip_entrance_${lvl}`);
    }
  }

  // Note: User Level (1–100) is strictly derived from Charm received and stays independent of VIP.
  sender.updatedAt = nowIso;

  if (newLevel > previousLevel) {
    store.systemNotifications.unshift({
      id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
      targetUid: sender.uid,
      title: newLevel === 15 ? 'VIP 15 – Royal Elite Unlocked!' : `VIP ${newLevel} Unlocked!`,
      body:
        newLevel === 15
          ? `You reached ${sender.vipPoints.toLocaleString()} lifetime VIP points and unlocked VIP 15 – Royal Elite (RIVO LEGEND)!`
          : `You reached ${sender.vipPoints.toLocaleString()} lifetime VIP points and unlocked VIP ${newLevel} privileges.`,
      type: 'VIP',
      createdAt: nowIso,
    });
  }

  syncUserBadgesAcrossRooms(sender);

  return {
    vipPointsAwarded,
    previousLevel,
    newLevel,
    remainderCoins,
  };
}

/**
 * Reverses VIP points and coin remainder cleanly when an eligible gift is refunded.
 */
export function reverseRefundedGiftVipProgression(params: {
  sender: RivoUserRecord;
  refundedCoins: number;
  nowIso: string;
}): void {
  const { sender, refundedCoins, nowIso } = params;
  const amount = Math.max(0, Math.floor(refundedCoins || 0));
  if (amount <= 0) return;

  const currentEquivalentCoins =
    Math.max(0, Math.floor(sender.vipPoints || 0)) * VIP_COINS_PER_POINT +
    Math.max(0, Math.min(VIP_COINS_PER_POINT - 1, Math.floor(sender.vipCoinRemainder || 0)));
  const adjustedCoins = Math.max(0, currentEquivalentCoins - amount);

  sender.vipPoints = Math.floor(adjustedCoins / VIP_COINS_PER_POINT);
  sender.vipCoinRemainder = adjustedCoins % VIP_COINS_PER_POINT;
  sender.vipLevel = computeVipLevelFromPoints(sender.vipPoints);
  sender.updatedAt = nowIso;
  syncUserBadgesAcrossRooms(sender);
}

/**
 * Computes full server-authoritative VIP progression metrics for the VIP Center screen.
 */
export function getVipProgressionSummary(user: RivoUserRecord): VipProgressionSummary {
  const store = getStore();
  const vipPoints = Math.max(0, Math.floor(user.vipPoints || 0));
  const vipCoinRemainder = Math.max(0, Math.min(VIP_COINS_PER_POINT - 1, Math.floor(user.vipCoinRemainder || 0)));
  const currentVipLevel = computeVipLevelFromPoints(vipPoints);
  const currentTier = store.vipTiers.find((t) => t.level === currentVipLevel);
  const isMaxLevel = currentVipLevel >= 15;
  const currentLevelMinPoints = VIP_LEVEL_THRESHOLDS[currentVipLevel] ?? 0;
  const nextVipLevel = isMaxLevel ? null : currentVipLevel + 1;
  const nextLevelRequiredPoints = nextVipLevel ? (VIP_LEVEL_THRESHOLDS[nextVipLevel] ?? 69999) : null;
  const pointsRemaining =
    nextLevelRequiredPoints !== null ? Math.max(0, nextLevelRequiredPoints - vipPoints) : 0;

  let progressPct = 100;
  if (!isMaxLevel && nextLevelRequiredPoints !== null) {
    const span = Math.max(1, nextLevelRequiredPoints - currentLevelMinPoints);
    progressPct = Math.max(
      0,
      Math.min(100, Math.round(((vipPoints - currentLevelMinPoints) / span) * 100))
    );
  }

  return {
    currentVipLevel,
    currentTierName: currentTier?.name || `VIP ${currentVipLevel}`,
    vipPoints,
    vipCoinRemainder,
    coinsPerVipPoint: VIP_COINS_PER_POINT,
    coinsToNextPoint: VIP_COINS_PER_POINT - vipCoinRemainder,
    nextVipLevel,
    nextLevelRequiredPoints,
    currentLevelMinPoints,
    pointsRemaining,
    progressPct,
    isMaxLevel,
  };
}

// ============================================================================
// SERVER-AUTHORITATIVE CSPRNG RANDOM GIFT RETURN REWARD ENGINE
// ============================================================================
function rollIndependentReward(
  enabled: boolean,
  probabilityPct: number | null,
  minAmount: number | null,
  maxAmount: number | null
): number {
  if (!enabled) return 0;
  if (probabilityPct === null || minAmount === null || maxAmount === null) return 0;
  if (probabilityPct <= 0 || maxAmount <= 0 || minAmount > maxAmount) return 0;

  // Basis-point precision (0..9999) using Node CSPRNG crypto.randomInt
  const thresholdBps = Math.min(10_000, Math.max(0, Math.round(probabilityPct * 100)));
  const roll = crypto.randomInt(0, 10_000);
  if (roll >= thresholdBps) return 0;

  if (minAmount === maxAmount) return minAmount;
  return crypto.randomInt(minAmount, maxAmount + 1);
}

export function evaluateAndCreditGiftReturnReward(params: {
  giftTx: GiftTransaction;
  gift: GiftItem;
  sender: RivoUserRecord;
  receiver: RivoUserRecord;
  nowMs?: number;
}): GiftReturnRewardRecord | null {
  const store = getStore();
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Never award rewards for failed or refunded gifts
  if (params.giftTx.status === 'REFUNDED') {
    return null;
  }

  // Strict duplicate-claim guard per gift transaction ID
  const rewardLockKey = `gift_reward:${params.giftTx.id}`;
  if (store.usedIdempotencyKeys[rewardLockKey]) {
    const existing = store.giftRewardHistory.find(
      (r) => r.giftTransactionId === params.giftTx.id
    );
    return existing || null;
  }

  const config = store.giftRewardConfig;
  const anti = config.antiFarming;

  // Resolve per-gift RIVO Coin reward configuration first, falling back to global price rules
  const hasPerGiftCoinConfig =
    typeof params.gift.coinRewardEnabled === 'boolean' &&
    params.gift.coinRewardMax !== undefined;

  const matchedRule = (config.priceRules || []).find(
    (rule) =>
      params.gift.price >= rule.minGiftPrice &&
      (rule.maxGiftPrice === null || params.gift.price <= rule.maxGiftPrice)
  );

  const isVipGift = (params.gift.minVipLevel ?? 0) > 0 || params.gift.storeCategory === 'VIP';

  const effectiveCoinEnabled = isVipGift
    ? true
    : hasPerGiftCoinConfig
      ? Boolean(params.gift.coinRewardEnabled)
      : matchedRule
        ? matchedRule.coinEnabled
        : config.coinRewardsEnabled;
  const effectiveCoinProb = isVipGift
    ? 100
    : hasPerGiftCoinConfig
      ? (params.gift.rewardProbability ?? 0)
      : matchedRule
        ? matchedRule.coinProbabilityPct
        : config.coinProbabilityPct;
  const effectiveMinCoins = hasPerGiftCoinConfig
    ? (params.gift.coinRewardMin ?? (isVipGift ? Math.max(10, Math.round(params.gift.price * 0.2)) : 0))
    : matchedRule
      ? matchedRule.minCoins
      : config.minCoinReward;
  const effectiveMaxCoins = hasPerGiftCoinConfig
    ? (params.gift.coinRewardMax ?? (isVipGift ? Math.max(50, Math.round(params.gift.price * 1.5)) : 0))
    : matchedRule
      ? matchedRule.maxCoins
      : config.maxCoinReward;

  const effectiveCharmEnabled = isVipGift
    ? true
    : matchedRule
      ? matchedRule.charmEnabled
      : config.charmRewardsEnabled;
  const effectiveCharmProb = isVipGift
    ? 100
    : matchedRule
      ? matchedRule.charmProbabilityPct
      : config.charmProbabilityPct;
  const effectiveMinCharm = isVipGift
    ? Math.max(10, Math.round(params.gift.price * 0.08))
    : matchedRule
      ? matchedRule.minCharm
      : config.minCharmReward;
  const effectiveMaxCharm = isVipGift
    ? Math.max(25, Math.round(params.gift.price * 0.25))
    : matchedRule
      ? matchedRule.maxCharm
      : config.maxCharmReward;

  const matchedRuleLabel = isVipGift
    ? `${params.gift.name} VIP Return Reward`
    : hasPerGiftCoinConfig
      ? `${params.gift.name} RIVO Coins Reward`
      : matchedRule
        ? matchedRule.label
        : 'Global Reward Rules';

  // If neither reward type is configured/enabled, skip cleanly without inventing defaults
  const coinReady =
    effectiveCoinEnabled &&
    effectiveCoinProb !== null &&
    effectiveCoinProb > 0 &&
    effectiveMinCoins !== null &&
    effectiveMaxCoins !== null &&
    effectiveMaxCoins > 0;
  const charmReady =
    effectiveCharmEnabled &&
    effectiveCharmProb !== null &&
    effectiveCharmProb > 0 &&
    effectiveMinCharm !== null &&
    effectiveMaxCharm !== null &&
    effectiveMaxCharm > 0;

  if (!coinReady && !charmReady) {
    return null;
  }

  // Anti-farming & fraud prevention checks
  let skipReason: string | null = null;
  if (anti.blockSelfGifting && params.sender.uid === params.receiver.uid) {
    skipReason = 'Self-gifting is ineligible for return rewards.';
  } else if (
    anti.minGiftPriceForReward !== null &&
    params.gift.price < anti.minGiftPriceForReward
  ) {
    skipReason = `Gift price below minimum reward threshold (${anti.minGiftPriceForReward} coins).`;
  } else {
    const oneHourAgo = nowMs - 3600_000;
    const recentCreditedForRecipient = store.giftRewardHistory.filter(
      (r) =>
        r.receiverUid === params.receiver.uid &&
        r.status === 'CREDITED' &&
        new Date(r.createdAt).getTime() >= oneHourAgo
    );

    if (
      anti.maxRewardsPerRecipientPerHour !== null &&
      recentCreditedForRecipient.length >= anti.maxRewardsPerRecipientPerHour
    ) {
      skipReason = 'Hourly recipient reward cap reached.';
    } else {
      const recentPair = recentCreditedForRecipient.filter(
        (r) => r.senderUid === params.sender.uid
      );
      if (
        anti.maxRewardsPerSenderPairPerHour !== null &&
        recentPair.length >= anti.maxRewardsPerSenderPairPerHour
      ) {
        skipReason = 'Hourly sender-recipient pair reward cap reached.';
      } else if (anti.cooldownSecondsPerPair !== null && anti.cooldownSecondsPerPair > 0) {
        const lastPairReward = store.giftRewardHistory.find(
          (r) =>
            r.senderUid === params.sender.uid &&
            r.receiverUid === params.receiver.uid &&
            r.status === 'CREDITED'
        );
        if (lastPairReward) {
          const elapsedSec = (nowMs - new Date(lastPairReward.createdAt).getTime()) / 1000;
          if (elapsedSec < anti.cooldownSecondsPerPair) {
            skipReason = `Pair reward cooldown active (${Math.ceil(anti.cooldownSecondsPerPair - elapsedSec)}s remaining).`;
          }
        }
      }
    }
  }

  const rewardId = `grw_${crypto.randomBytes(7).toString('hex')}`;

  if (skipReason) {
    const skipped: GiftReturnRewardRecord = {
      id: rewardId,
      giftTransactionId: params.giftTx.id,
      senderUid: params.sender.uid,
      senderName: params.sender.username,
      receiverUid: params.receiver.uid,
      receiverName: params.receiver.username,
      giftId: params.gift.id,
      giftName: params.gift.name,
      giftUnitPrice: params.gift.price,
      giftTotalCoins: params.giftTx.totalCoins,
      coinsAwarded: 0,
      charmAwarded: 0,
      walletTransactionId: null,
      charmHistoryId: null,
      matchedRuleLabel,
      status: 'SKIPPED',
      skipReason,
      createdAt: nowIso,
    };
    store.giftRewardHistory.unshift(skipped);
    store.usedIdempotencyKeys[rewardLockKey] = { resultId: rewardId, createdAt: nowIso };
    params.giftTx.returnRewardId = rewardId;
    params.giftTx.rivoCoinsAwarded = 0;
    return skipped;
  }

  // Two strictly independent CSPRNG rolls (RIVO Coins and bonus Charm)
  // Economy safety rule: gifts priced <= 50 coins award 0 coin return, and > 50 never exceed gift price
  const qty = Math.max(1, Math.floor(params.giftTx.quantity || 1));
  const rawUnitCoins =
    params.gift.price > 50
      ? rollIndependentReward(
          effectiveCoinEnabled,
          effectiveCoinProb,
          effectiveMinCoins,
          effectiveMaxCoins
        )
      : 0;
  const rivoCoinsAwarded =
    params.gift.price > 50 && params.giftTx.totalCoins > 0
      ? Math.min(Math.max(0, params.giftTx.totalCoins - 1), rawUnitCoins * qty)
      : 0;
  const charmAwarded = rollIndependentReward(
    effectiveCharmEnabled,
    effectiveCharmProb,
    effectiveMinCharm,
    effectiveMaxCharm
  );

  // Credit recipient's unified RIVO Coins wallet
  let walletTransactionId: string | null = null;
  if (rivoCoinsAwarded > 0) {
    const recWallet = getWallet(params.receiver.uid);
    const balanceBefore = Math.max(0, Math.floor(recWallet.balance || 0));
    recWallet.balance = balanceBefore + rivoCoinsAwarded;
    recWallet.updatedAt = nowIso;
    params.receiver.updatedAt = nowIso;

    const wtx: WalletTransaction = {
      id: `tx_grw_${crypto.randomBytes(6).toString('hex')}`,
      uid: params.receiver.uid,
      type: 'GIFT_RETURN_REWARD',
      amount: rivoCoinsAwarded,
      balanceBefore,
      balanceAfter: recWallet.balance,
      idempotencyKey: `gift_reward_coins:${params.giftTx.id}`,
      referenceId: rewardId,
      description: `RIVO Coins reward (+${rivoCoinsAwarded.toLocaleString()} RIVO Coins) from ${qty}x ${params.gift.name} (${params.sender.username})`,
      createdAt: nowIso,
    };
    store.walletTransactions.unshift(wtx);
    appendCoinLedger({
      userId: params.receiver.uid,
      amount: rivoCoinsAwarded,
      balanceAfter: recWallet.balance,
      type: 'GIFT_RECEIVED',
      reference: rewardId,
      description: `Gift return reward (${qty}x ${params.gift.name})`,
      time: nowIso,
    });
    walletTransactionId = wtx.id;
  }

  let charmHistoryId: string | null = null;
  if (charmAwarded > 0) {
    const charmRec = applyCharmProgression({
      user: params.receiver,
      deltaCharmPoints: charmAwarded,
      source: 'GIFT_RETURN_REWARD',
      referenceId: rewardId,
      nowIso,
    });
    charmHistoryId = charmRec?.id || null;
  }

  const record: GiftReturnRewardRecord = {
    id: rewardId,
    giftTransactionId: params.giftTx.id,
    senderUid: params.sender.uid,
    senderName: params.sender.username,
    receiverUid: params.receiver.uid,
    receiverName: params.receiver.username,
    giftId: params.gift.id,
    giftName: params.gift.name,
    giftUnitPrice: params.gift.price,
    giftTotalCoins: params.giftTx.totalCoins,
    coinsAwarded: rivoCoinsAwarded,
    charmAwarded,
    walletTransactionId,
    charmHistoryId,
    matchedRuleLabel,
    status: rivoCoinsAwarded > 0 || charmAwarded > 0 ? 'CREDITED' : 'SKIPPED',
    skipReason:
      rivoCoinsAwarded > 0 || charmAwarded > 0
        ? null
        : 'Random roll did not trigger a RIVO Coins reward.',
    createdAt: nowIso,
  };

  store.giftRewardHistory.unshift(record);
  if (store.giftRewardHistory.length > 5000) {
    store.giftRewardHistory = store.giftRewardHistory.slice(0, 5000);
  }
  store.usedIdempotencyKeys[rewardLockKey] = { resultId: rewardId, createdAt: nowIso };
  params.giftTx.returnRewardId = rewardId;
  params.giftTx.rivoCoinsAwarded = rivoCoinsAwarded;

  return record;
}

// ============================================================================
// GIFT REFUND (PREVENTS & REVOKES REWARDS ON REFUNDED GIFTS)
// ============================================================================
export function refundGiftTransaction(params: {
  txId: string;
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
  reason: string;
}): { giftTx: GiftTransaction; revokedReward: GiftReturnRewardRecord | null } {
  const store = getStore();
  const giftTx = store.giftTransactions.find((t) => t.id === params.txId);
  if (!giftTx) {
    throw new Error('Gift transaction not found.');
  }
  if (giftTx.status === 'REFUNDED') {
    throw new Error('Gift transaction has already been refunded.');
  }

  const nowIso = new Date().toISOString();
  giftTx.status = 'REFUNDED';

  // Refund sender's coins atomically
  const senderWallet = getWallet(giftTx.senderId);
  const senderBefore = senderWallet.balance;
  senderWallet.balance += giftTx.totalCoins;
  senderWallet.totalSpent = Math.max(0, senderWallet.totalSpent - giftTx.totalCoins);
  senderWallet.updatedAt = nowIso;

  store.walletTransactions.unshift({
    id: `tx_ref_${crypto.randomBytes(6).toString('hex')}`,
    uid: giftTx.senderId,
    type: 'ADMIN_ADJUSTMENT',
    amount: giftTx.totalCoins,
    balanceBefore: senderBefore,
    balanceAfter: senderWallet.balance,
    idempotencyKey: `gift_refund:${giftTx.id}`,
    referenceId: giftTx.id,
    description: `Gift refund (${giftTx.giftName}): ${params.reason || 'Admin refund'}`,
    createdAt: nowIso,
  });

  // Reverse VIP progression earned from this refunded gift so refunded gifts never award VIP points
  if (store.users[giftTx.senderId]) {
    reverseRefundedGiftVipProgression({
      sender: store.users[giftTx.senderId],
      refundedCoins: giftTx.totalCoins,
      nowIso,
    });
  }
  giftTx.vipPointsAwarded = 0;

  // Reverse User Level & Room Level points earned from this refunded gift
  reverseRefundedGiftLevelPoints({
    store,
    sender: store.users[giftTx.senderId] || null,
    receiverUid: giftTx.receiverId,
    room: giftTx.roomId ? store.rooms[giftTx.roomId] || null : null,
    refundedCoins: giftTx.totalCoins,
    nowIso,
  });

  // Reverse any Couple Love Points & Wedding Blessing Points earned from this refunded gift
  reverseCoupleGiftLoveProgression(giftTx.id, nowIso);

  // Reverse any BFF Bond points earned from this refunded gift
  reverseBffGiftBondPoints({
    store,
    senderUid: giftTx.senderId,
    receiverUid: giftTx.receiverId,
    refundedCoins: giftTx.totalCoins,
    giftTxId: giftTx.id,
    nowIso,
  });

  // Revoke any credited return reward & lock out future reward claims for this gift
  store.usedIdempotencyKeys[`gift_reward:${giftTx.id}`] = {
    resultId: 'REVOKED',
    createdAt: nowIso,
  };

  // Reverse base Receiver Charm awarded from this refunded gift
  const baseCharmToRevoke =
    typeof giftTx.charmAwarded === 'number' && giftTx.charmAwarded > 0
      ? giftTx.charmAwarded
      : Math.floor((giftTx.totalCoins * 20) / 100);
  if (baseCharmToRevoke > 0 && store.users[giftTx.receiverId]) {
    const recUser = store.users[giftTx.receiverId];
    recUser.charmPoints = Math.max(0, (recUser.charmPoints || 0) - baseCharmToRevoke);
    const nextCharm = computeCharmTier(recUser.charmPoints);
    recUser.charmTier = nextCharm.charmTier;
    recUser.charmLevel = nextCharm.charmLevel;
    recUser.giftsReceivedCount = Math.max(0, (recUser.giftsReceivedCount || 0) - giftTx.quantity);
    recUser.updatedAt = nowIso;
    syncUserBadgesAcrossRooms(recUser);
  }
  giftTx.charmAwarded = 0;

  let revokedReward: GiftReturnRewardRecord | null = null;
  if (giftTx.returnRewardId) {
    const reward = store.giftRewardHistory.find((r) => r.id === giftTx.returnRewardId);
    if (reward && reward.status === 'CREDITED') {
      reward.status = 'REVOKED';
      reward.skipReason = `Revoked due to gift refund: ${params.reason || 'Admin refund'}`;
      revokedReward = reward;

      // Revoke awarded RIVO Coins from recipient's wallet balance
      const coinAward = reward.coinsAwarded ?? 0;
      if (coinAward > 0 && store.users[reward.receiverUid]) {
        const recWallet = getWallet(reward.receiverUid);
        const balBefore = Math.max(0, Math.floor(recWallet.balance || 0));
        const clawback = Math.min(balBefore, coinAward);
        if (clawback > 0) {
          recWallet.balance = balBefore - clawback;
          recWallet.updatedAt = nowIso;
          store.walletTransactions.unshift({
            id: `tx_rrev_${crypto.randomBytes(6).toString('hex')}`,
            uid: reward.receiverUid,
            type: 'ADMIN_ADJUSTMENT',
            amount: -clawback,
            balanceBefore: balBefore,
            balanceAfter: recWallet.balance,
            idempotencyKey: `gift_reward_revoke:${reward.id}`,
            referenceId: reward.id,
            description: `Reversed RIVO Coins reward on refunded gift (${giftTx.giftName})`,
            createdAt: nowIso,
          });
          appendCoinLedger({
            userId: reward.receiverUid,
            amount: -clawback,
            balanceAfter: recWallet.balance,
            type: 'ADMIN_ADJUSTMENT',
            reference: reward.id,
            description: `Reversed RIVO Coins reward on refunded gift (${giftTx.giftName})`,
            time: nowIso,
          });
        }
      }

      // Reverse any bonus awarded charm points
      if (reward.charmAwarded > 0 && store.users[reward.receiverUid]) {
        const recUser = store.users[reward.receiverUid];
        recUser.charmPoints = Math.max(0, (recUser.charmPoints || 0) - reward.charmAwarded);
        const nextCharm = computeCharmTier(recUser.charmPoints);
        recUser.charmTier = nextCharm.charmTier;
        recUser.charmLevel = nextCharm.charmLevel;
        recUser.updatedAt = nowIso;
        syncUserBadgesAcrossRooms(recUser);
      }
    }
  }
  giftTx.rivoCoinsAwarded = 0;

  appendAuditLog({
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    action: 'GIFT_TRANSACTION_REFUNDED',
    targetType: 'GIFT_TRANSACTION',
    targetId: giftTx.id,
    details: {
      totalCoins: giftTx.totalCoins,
      reason: params.reason || 'Admin refund',
      revokedRewardId: revokedReward?.id || null,
    },
  });

  persistStore();
  return { giftTx, revokedReward };
}

// ============================================================================
// INR-ONLY VIP MEMBERSHIP SUBSCRIPTION & PAYMENT VERIFICATION ENGINE
// ============================================================================
export function getOfficialVipPlan(planId: string): VipSubscriptionPlan | null {
  return OFFICIAL_VIP_PLANS.find((p) => p.id === planId) || null;
}

export function isRazorpayConfigured(): boolean {
  return Boolean(
    process.env.RAZORPAY_KEY_ID?.trim() && process.env.RAZORPAY_KEY_SECRET?.trim()
  );
}

/**
 * Activates or renews a user's INR VIP membership ONLY after verified real-money INR payment.
 * Strictly separates subscription status/duration from VIP badge progression (vipLevel / vipPoints).
 * Never deducts RIVO coins.
 */
export function activateOrRenewVipSubscription(params: {
  user: RivoUserRecord;
  plan: VipSubscriptionPlan;
  paymentId: string;
  nowMs?: number;
}): VipSubscriptionRecord {
  const store = getStore();
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  syncUserVipSubscriptionStatus(params.user, nowMs);

  const existingExpiryMs = params.user.vipExpiresAt
    ? new Date(params.user.vipExpiresAt).getTime()
    : 0;
  const isRenewal = Number.isFinite(existingExpiryMs) && existingExpiryMs > nowMs;

  // Renewals extend seamlessly from the existing active expiry timestamp
  const effectiveStartMs = isRenewal ? existingExpiryMs : nowMs;
  const durationMs = params.plan.durationDays * 86_400_000;
  const expiresAtIso = new Date(effectiveStartMs + durationMs).toISOString();

  // Keep original vipStartedAt during active renewal, or set fresh start timestamp
  if (!isRenewal || !params.user.vipStartedAt) {
    params.user.vipStartedAt = nowIso;
  }
  params.user.vipExpiresAt = expiresAtIso;
  params.user.vipSubscriptionStatus = 'ACTIVE';
  params.user.vipActivePlanId = params.plan.id;
  params.user.updatedAt = nowIso;

  // Mark older subscriptions for this user as EXPIRED if replaced cleanly, keep latest ACTIVE
  const subRecord: VipSubscriptionRecord = {
    id: `vsub_${crypto.randomBytes(6).toString('hex')}`,
    uid: params.user.uid,
    planId: params.plan.id,
    planLabel: params.plan.label,
    durationDays: params.plan.durationDays,
    amountInr: params.plan.priceInr,
    paymentId: params.paymentId,
    startsAt: new Date(effectiveStartMs).toISOString(),
    expiresAt: expiresAtIso,
    status: 'ACTIVE',
    isRenewal,
    createdAt: nowIso,
  };

  store.vipSubscriptions.unshift(subRecord);
  syncUserBadgesAcrossRooms(params.user);

  store.systemNotifications.unshift({
    id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
    targetUid: params.user.uid,
    title: isRenewal ? 'VIP Membership Renewed' : 'VIP Membership Activated',
    body: `Your ${params.plan.label} VIP subscription (₹${params.plan.priceInr.toLocaleString('en-IN')}) is active until ${new Date(expiresAtIso).toLocaleDateString('en-IN')}.`,
    type: 'VIP',
    createdAt: nowIso,
  });

  return subRecord;
}

export function createVipUpiPaymentRequest(params: {
  user: RivoUserRecord;
  planId: string;
  utrNumber: string;
  paymentMethodId?: string;
  proofNote?: string;
}): VipPaymentRecord {
  const store = getStore();
  const plan = getOfficialVipPlan(params.planId);
  if (!plan) {
    throw new Error('Selected VIP INR plan is invalid.');
  }

  const normalizedUtr = String(params.utrNumber || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (normalizedUtr.length < 8 || normalizedUtr.length > 32) {
    throw new Error('Please enter a valid 8–32 character UPI UTR / Transaction Reference ID.');
  }

  if (store.usedUtrs[normalizedUtr]) {
    throw new Error('This UTR / Transaction Reference number has already been submitted.');
  }

  const method =
    store.paymentMethods.find((m) => m.id === params.paymentMethodId && m.isActive) ||
    store.paymentMethods.find((m) => m.isActive);

  if (!method) {
    throw new Error('No active official UPI payment destination is configured.');
  }

  const nowIso = new Date().toISOString();
  const payment: VipPaymentRecord = {
    id: `vpay_${crypto.randomBytes(7).toString('hex')}`,
    uid: params.user.uid,
    rivoId: params.user.rivoId,
    username: params.user.username,
    planId: plan.id,
    planLabel: plan.label,
    durationDays: plan.durationDays,
    amountInr: plan.priceInr,
    provider: 'UPI_QR',
    gatewayOrderId: null,
    gatewayPaymentId: null,
    utrNumber: normalizedUtr,
    paymentMethodId: method.id,
    proofNote: String(params.proofNote || '').trim().slice(0, 240),
    status: 'PENDING',
    verifiedBy: null,
    verifiedAt: null,
    rejectionReason: null,
    subscriptionId: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.usedUtrs[normalizedUtr] = payment.id;
  store.vipPayments.unshift(payment);
  persistStore();
  return payment;
}

export function reviewVipPaymentRequest(params: {
  paymentId: string;
  decision: 'APPROVE' | 'REJECT';
  rejectionReason?: string;
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
  nowMs?: number;
}): { payment: VipPaymentRecord; subscription: VipSubscriptionRecord | null; targetUser: RivoUserRecord | null } {
  const store = getStore();
  const payment = store.vipPayments.find((p) => p.id === params.paymentId);
  if (!payment) {
    throw new Error('VIP payment record not found.');
  }
  if (payment.status !== 'PENDING') {
    throw new Error(`VIP payment has already been ${payment.status.toLowerCase()}.`);
  }

  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const targetUser = store.users[payment.uid] || null;

  if (params.decision === 'REJECT') {
    payment.status = 'REJECTED';
    payment.verifiedBy = params.actorEmail;
    payment.verifiedAt = nowIso;
    payment.rejectionReason = String(params.rejectionReason || 'UTR verification failed').trim().slice(0, 200);
    payment.updatedAt = nowIso;

    if (payment.utrNumber && store.usedUtrs[payment.utrNumber] === payment.id) {
      delete store.usedUtrs[payment.utrNumber];
    }

    appendAuditLog({
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      action: 'VIP_PAYMENT_REJECTED',
      targetType: 'VIP_PAYMENT',
      targetId: payment.id,
      details: {
        uid: payment.uid,
        planId: payment.planId,
        amountInr: payment.amountInr,
        utrNumber: payment.utrNumber,
        reason: payment.rejectionReason,
      },
    });

    persistStore();
    return { payment, subscription: null, targetUser };
  }

  if (!targetUser) {
    throw new Error('Target user account not found.');
  }
  const plan = getOfficialVipPlan(payment.planId);
  if (!plan) {
    throw new Error('Associated VIP plan no longer exists.');
  }

  const idempKey = `vip_activate:${payment.id}`;
  if (store.usedIdempotencyKeys[idempKey]) {
    throw new Error('This VIP payment has already been activated.');
  }

  const subscription = activateOrRenewVipSubscription({
    user: targetUser,
    plan,
    paymentId: payment.id,
    nowMs,
  });

  payment.status = 'VERIFIED';
  payment.verifiedBy = params.actorEmail;
  payment.verifiedAt = nowIso;
  payment.subscriptionId = subscription.id;
  payment.updatedAt = nowIso;

  store.usedIdempotencyKeys[idempKey] = { resultId: subscription.id, createdAt: nowIso };

  appendAuditLog({
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    action: 'VIP_PAYMENT_VERIFIED',
    targetType: 'VIP_PAYMENT',
    targetId: payment.id,
    details: {
      uid: payment.uid,
      planId: payment.planId,
      amountInr: payment.amountInr,
      utrNumber: payment.utrNumber,
      subscriptionId: subscription.id,
      expiresAt: subscription.expiresAt,
      isRenewal: subscription.isRenewal,
    },
  });

  persistStore();
  return { payment, subscription, targetUser };
}

export async function createRazorpayVipOrder(params: {
  user: RivoUserRecord;
  planId: string;
}): Promise<{ payment: VipPaymentRecord; orderId: string; amountPaise: number; currency: 'INR'; keyId: string }> {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) {
    throw new Error('Automated Razorpay INR gateway is not configured on the server. Please use verified UPI / QR checkout.');
  }

  const plan = getOfficialVipPlan(params.planId);
  if (!plan) {
    throw new Error('Selected VIP INR plan is invalid.');
  }

  const amountPaise = plan.priceInr * 100;
  const receipt = `rivo_vip_${crypto.randomBytes(6).toString('hex')}`;
  const basicAuth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

  const response = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: 'INR',
      receipt,
      notes: {
        uid: params.user.uid,
        rivoId: params.user.rivoId,
        planId: plan.id,
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Payment gateway could not create INR order (${response.status}): ${errText.slice(0, 120)}`);
  }

  const orderData = (await response.json()) as { id: string; amount: number; currency: string };
  if (!orderData?.id) {
    throw new Error('Payment gateway returned an invalid order response.');
  }

  const store = getStore();
  const nowIso = new Date().toISOString();
  const payment: VipPaymentRecord = {
    id: `vpay_${crypto.randomBytes(7).toString('hex')}`,
    uid: params.user.uid,
    rivoId: params.user.rivoId,
    username: params.user.username,
    planId: plan.id,
    planLabel: plan.label,
    durationDays: plan.durationDays,
    amountInr: plan.priceInr,
    provider: 'RAZORPAY',
    gatewayOrderId: orderData.id,
    gatewayPaymentId: null,
    utrNumber: null,
    paymentMethodId: null,
    proofNote: `Razorpay INR Order ${orderData.id}`,
    status: 'PENDING',
    verifiedBy: null,
    verifiedAt: null,
    rejectionReason: null,
    subscriptionId: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.vipPayments.unshift(payment);
  persistStore();

  return {
    payment,
    orderId: orderData.id,
    amountPaise,
    currency: 'INR',
    keyId,
  };
}

export function verifyRazorpaySignature(
  orderId: string,
  paymentId: string,
  signature: string,
  secret: string
): boolean {
  if (!orderId || !paymentId || !signature || !secret) return false;
  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const providedBuf = Buffer.from(signature.trim(), 'hex');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export function verifyRazorpayVipPayment(params: {
  user: RivoUserRecord;
  orderId: string;
  gatewayPaymentId: string;
  signature: string;
  nowMs?: number;
}): { payment: VipPaymentRecord; subscription: VipSubscriptionRecord } {
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keySecret) {
    throw new Error('Razorpay payment verification secret is not configured on the server.');
  }

  const store = getStore();
  const payment = store.vipPayments.find(
    (p) => p.provider === 'RAZORPAY' && p.gatewayOrderId === params.orderId
  );
  if (!payment) {
    throw new Error('Matching Razorpay INR order not found.');
  }
  if (payment.uid !== params.user.uid) {
    throw new Error('Order does not belong to the authenticated user.');
  }
  if (payment.status === 'VERIFIED') {
    const existingSub = store.vipSubscriptions.find((s) => s.id === payment.subscriptionId);
    if (existingSub) {
      return { payment, subscription: existingSub };
    }
    throw new Error('Payment has already been verified.');
  }

  const isValid = verifyRazorpaySignature(
    params.orderId,
    params.gatewayPaymentId,
    params.signature,
    keySecret
  );
  if (!isValid) {
    throw new Error('Payment signature verification failed. VIP was not activated.');
  }

  const idempKey = `razorpay_pay:${params.gatewayPaymentId}`;
  if (store.usedIdempotencyKeys[idempKey]) {
    throw new Error('This gateway payment ID has already been processed.');
  }

  const plan = getOfficialVipPlan(payment.planId);
  if (!plan) {
    throw new Error('Associated VIP plan is invalid.');
  }

  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const subscription = activateOrRenewVipSubscription({
    user: params.user,
    plan,
    paymentId: payment.id,
    nowMs,
  });

  payment.status = 'VERIFIED';
  payment.gatewayPaymentId = params.gatewayPaymentId;
  payment.verifiedBy = 'RAZORPAY_HMAC_VERIFIED';
  payment.verifiedAt = nowIso;
  payment.subscriptionId = subscription.id;
  payment.updatedAt = nowIso;

  store.usedIdempotencyKeys[idempKey] = { resultId: subscription.id, createdAt: nowIso };
  persistStore();

  return { payment, subscription };
}

// ============================================================================
// GIFT-TRIGGERED PACKAGE INVENTORY REWARD ENGINE
// Strictly credits earned reward items to recipient's Package inventory.
// Never displays or grants un-awarded items.
// ============================================================================
export interface PackageRewardBlueprint {
  rewardKey: string;
  name: string;
  description: string;
  category: PackageRewardCategory;
  imageUrl: string;
  minGiftPrice: number;
  expiryDays: number | null;
  effectType: 'EQUIP_FRAME' | 'EQUIP_ENTRANCE' | 'ADD_CHARM' | 'ADD_RIVO_COINS';
  effectValue: string | number;
}

export const PACKAGE_REWARD_CATALOG: PackageRewardBlueprint[] = [
  {
    rewardKey: 'pkg_charm_crystal_250',
    name: 'Crystal Charm Elixir (+250)',
    description: 'Use from Package to instantly claim +250 Receiver Charm points.',
    category: 'CHARM_BOOSTER',
    imageUrl: '/assets/gifts/heart_balloons.webp',
    minGiftPrice: 500,
    expiryDays: 30,
    effectType: 'ADD_CHARM',
    effectValue: 250,
  },
  {
    rewardKey: 'pkg_coin_pouch_500',
    name: 'Royal RIVO Coin Pouch (+500)',
    description: 'Unseal in Package to credit +500 RIVO Coins directly to your wallet.',
    category: 'COIN_POUCH',
    imageUrl: '/assets/coins/pack_1.webp',
    minGiftPrice: 2000,
    expiryDays: 30,
    effectType: 'ADD_RIVO_COINS',
    effectValue: 500,
  },
  {
    rewardKey: 'pkg_celestial_diamond_frame',
    name: 'Celestial Diamond Frame (7D)',
    description: 'Exclusive shimmering diamond avatar frame unlocked via luxury gifts.',
    category: 'AVATAR_FRAME',
    imageUrl: '/assets/rings/ring_ice_diamond.png',
    minGiftPrice: 5000,
    expiryDays: 7,
    effectType: 'EQUIP_FRAME',
    effectValue: 'vip_frame_10',
  },
  {
    rewardKey: 'pkg_aurora_wings_entrance',
    name: 'Aurora Wings Entrance (7D)',
    description: 'Grand angelic voice room entrance aura awarded from high-tier gifts.',
    category: 'ENTRANCE_EFFECT',
    imageUrl: '/assets/gifts/celestial_pegasus.webp',
    minGiftPrice: 25000,
    expiryDays: 7,
    effectType: 'EQUIP_ENTRANCE',
    effectValue: 'vip_entrance_12',
  },
  {
    rewardKey: 'pkg_phoenix_sovereign_chest',
    name: 'Phoenix Sovereign Chest (+2,000 RIVO Coins)',
    description: 'Mythical treasure chest granting +2,000 RIVO Coins when opened.',
    category: 'SPECIAL_ITEM',
    imageUrl: '/assets/coins/pack_3.webp',
    minGiftPrice: 65000,
    expiryDays: 30,
    effectType: 'ADD_RIVO_COINS',
    effectValue: 2000,
  },
];

function selectPackageBlueprintForGift(gift: GiftItem): PackageRewardBlueprint | null {
  if (gift.packageRewardKey) {
    const exact = PACKAGE_REWARD_CATALOG.find((b) => b.rewardKey === gift.packageRewardKey);
    if (exact) return exact;
  }
  const eligible = PACKAGE_REWARD_CATALOG.filter((b) => gift.price >= b.minGiftPrice);
  if (eligible.length === 0) return null;
  // Pick highest-tier matching blueprint (or weighted choice among top 2 for variety)
  if (eligible.length === 1) return eligible[0];
  const topTwo = eligible.slice(-2);
  return topTwo[crypto.randomInt(0, topTwo.length)];
}

export function evaluateAndCreditGiftPackageReward(params: {
  giftTx: GiftTransaction;
  gift: GiftItem;
  sender: RivoUserRecord;
  receiver: RivoUserRecord;
  nowMs?: number;
}): PackageInventoryItem | null {
  const store = getStore();
  if (params.giftTx.status === 'REFUNDED') return null;
  if (params.sender.uid === params.receiver.uid) return null;

  const lockKey = `gift_pkg:${params.giftTx.id}`;
  if (store.usedIdempotencyKeys[lockKey]) {
    const existingList = store.userPackageItems[params.receiver.uid] || [];
    return existingList.find((it) => it.id === store.usedIdempotencyKeys[lockKey].resultId) || null;
  }

  const blueprint = selectPackageBlueprintForGift(params.gift);
  if (!blueprint) return null;

  const probability =
    typeof params.gift.packageRewardProbability === 'number'
      ? params.gift.packageRewardProbability
      : params.gift.price >= 5000
        ? 100
        : 45;
  const roll = crypto.randomInt(0, 100);
  if (roll >= probability) {
    return null;
  }

  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt =
    blueprint.expiryDays !== null
      ? new Date(nowMs + blueprint.expiryDays * 86_400_000).toISOString()
      : null;

  if (!store.userPackageItems[params.receiver.uid]) {
    store.userPackageItems[params.receiver.uid] = [];
  }

  const item: PackageInventoryItem = {
    id: `pkgi_${crypto.randomBytes(7).toString('hex')}`,
    uid: params.receiver.uid,
    rewardKey: blueprint.rewardKey,
    name: blueprint.name,
    description: blueprint.description,
    category: blueprint.category,
    imageUrl: blueprint.imageUrl,
    quantity: 1,
    sourceGiftId: params.gift.id,
    sourceGiftTransactionId: params.giftTx.id,
    sourceGiftTxId: params.giftTx.id,
    sourceGiftName: params.gift.name,
    senderUid: params.sender.uid,
    senderName: params.sender.username,
    sourceSenderUid: params.sender.uid,
    sourceSenderName: params.sender.username,
    receivedAt: nowIso,
    expiresAt,
    usedAt: null,
    status: 'ACTIVE',
  };

  store.userPackageItems[params.receiver.uid].unshift(item);
  if (store.userPackageItems[params.receiver.uid].length > 200) {
    store.userPackageItems[params.receiver.uid] = store.userPackageItems[params.receiver.uid].slice(0, 200);
  }
  store.usedIdempotencyKeys[lockKey] = { resultId: item.id, createdAt: nowIso };
  params.giftTx.packageRewardId = item.id;
  return item;
}

export function getUserPackageInventory(uid: string): PackageInventoryItem[] {
  const store = getStore();
  const list = store.userPackageItems[uid] || [];
  const nowMs = Date.now();
  let changed = false;
  for (const item of list) {
    if (
      item.status === 'ACTIVE' &&
      item.expiresAt &&
      new Date(item.expiresAt).getTime() <= nowMs
    ) {
      item.status = 'EXPIRED';
      changed = true;
    }
  }
  if (changed) {
    persistStore();
  }
  return list;
}

export function usePackageInventoryItem(params: {
  uid: string;
  itemId: string;
  recipientUid?: string | null;
  roomId?: string | null;
}): {
  item: PackageInventoryItem;
  user: RivoUserRecord;
  receiver?: RivoUserRecord | null;
  charmAwarded?: number;
  effectSummary: string;
} {
  const store = getStore();
  const user = store.users[params.uid];
  if (!user) throw new Error('User account not found.');

  const list = getUserPackageInventory(params.uid);
  const item = list.find((i) => i.id === params.itemId);
  if (!item) throw new Error('Package reward item not found in your inventory.');
  if (item.status === 'EXPIRED') throw new Error('This package reward item has expired.');
  if (item.status !== 'ACTIVE' || item.quantity <= 0) {
    throw new Error('This package reward item has already been used.');
  }

  const nowIso = new Date().toISOString();

  // 1) Free reward gift stored in Package -> send to a recipient for 10–20 receiver charm (0 coin cost)
  const linkedGiftId =
    item.giftId ||
    (item.cosmeticId && item.cosmeticId.startsWith('gift_') ? item.cosmeticId : null);
  const blueprint = PACKAGE_REWARD_CATALOG.find((b) => b.rewardKey === item.rewardKey);

  if (!blueprint && (linkedGiftId || item.category === 'SPECIAL_ITEM')) {
    const recipientUid = String(params.recipientUid || '').trim();
    if (!recipientUid) {
      throw new Error('Choose a recipient to send this free Package gift.');
    }
    if (recipientUid === user.uid) {
      throw new Error('You cannot send a Package gift to yourself.');
    }
    const receiver = store.users[recipientUid];
    if (!receiver || receiver.status !== 'ACTIVE') {
      throw new Error('Recipient account not found.');
    }

    const catalogGift = linkedGiftId
      ? store.gifts.find((g) => g.id === linkedGiftId || g.giftId === linkedGiftId)
      : null;
    const giftPriceCoins = Math.max(
      50,
      Math.min(100, Number(item.giftPriceCoins ?? catalogGift?.price ?? 50) || 50)
    );
    const charmAwarded =
      typeof item.charmValue === 'number' && item.charmValue >= 10 && item.charmValue <= 20
        ? Math.round(item.charmValue)
        : resolveFreeGiftReceiverCharm(giftPriceCoins);

    applyCharmProgression({
      user: receiver,
      deltaCharmPoints: charmAwarded,
      source: 'GIFT_RECEIVED',
      referenceId: item.id,
      nowIso,
    });
    receiver.giftsReceivedCount = Math.max(0, receiver.giftsReceivedCount || 0) + 1;
    receiver.updatedAt = nowIso;

    const txId = `gtx_pkg_${crypto.randomBytes(6).toString('hex')}`;
    store.giftTransactions.unshift({
      id: txId,
      giftId: linkedGiftId || catalogGift?.id || 'gift_heart_balloons',
      giftName: catalogGift?.name || item.name,
      giftPrice: 0,
      isCinematic: false,
      animationTier: 'SMALL_FLOAT',
      status: 'COMPLETED',
      senderId: user.uid,
      senderName: user.username,
      receiverId: receiver.uid,
      receiverName: receiver.username,
      roomId: params.roomId || null,
      quantity: 1,
      totalCoins: 0,
      charmAwarded,
      idempotencyKey: `pkg_${item.id}_${Date.now()}`,
      createdAt: nowIso,
    });

    if (user.uid !== receiver.uid && charmAwarded > 0) {
      recordGuardPointsFromGift({
        store,
        senderUid: user.uid,
        receiverUid: receiver.uid,
        charmAwarded,
        quantity: 1,
        giftTxId: txId,
        nowIso,
      });
    }

    item.quantity = Math.max(0, item.quantity - 1);
    if (item.quantity === 0) {
      item.status = 'USED';
      item.usedAt = nowIso;
    }
    user.updatedAt = nowIso;
    persistStore();
    return {
      item,
      user,
      receiver,
      charmAwarded,
      effectSummary: `Sent ${item.name} to ${receiver.username} (+${charmAwarded} Charm)!`,
    };
  }

  // 2) Timed frame/entrance reward items placed in Package from Daily Login / Chests
  if (!blueprint && (item.category === 'AVATAR_FRAME' || item.category === 'ENTRANCE_EFFECT') && item.cosmeticId) {
    if (!Array.isArray(user.ownedCosmetics)) user.ownedCosmetics = ['default', 'obsidian', 'none'];
    if (!user.ownedCosmetics.includes(item.cosmeticId)) user.ownedCosmetics.push(item.cosmeticId);
    if (item.category === 'AVATAR_FRAME') {
      user.frameId = item.cosmeticId;
      syncUserBadgesAcrossRooms(user);
    } else {
      user.entranceEffectId = item.cosmeticId;
    }
    user.updatedAt = nowIso;
    item.quantity = Math.max(0, item.quantity - 1);
    if (item.quantity === 0) {
      item.status = 'USED';
      item.usedAt = nowIso;
    }
    persistStore();
    return {
      item,
      user,
      effectSummary: `${item.name} equipped!`,
    };
  }

  if (!blueprint) {
    throw new Error('Package reward definition is unavailable.');
  }

  let effectSummary = '';

  if (blueprint.effectType === 'ADD_CHARM') {
    const delta = Number(blueprint.effectValue) || 250;
    applyCharmProgression({
      user,
      deltaCharmPoints: delta,
      source: 'GIFT_RETURN_REWARD',
      referenceId: item.id,
      nowIso,
    });
    effectSummary = `+${delta.toLocaleString()} Receiver Charm added to your profile!`;
  } else if (blueprint.effectType === 'ADD_RIVO_COINS') {
    const delta = Number(blueprint.effectValue) || 500;
    const userWallet = getWallet(user.uid);
    const balBefore = Math.max(0, Math.floor(userWallet.balance || 0));
    userWallet.balance = balBefore + delta;
    userWallet.updatedAt = nowIso;
    user.updatedAt = nowIso;
    store.walletTransactions.unshift({
      id: `tx_pkg_${crypto.randomBytes(6).toString('hex')}`,
      uid: user.uid,
      type: 'GIFT_RETURN_REWARD',
      amount: delta,
      balanceBefore: balBefore,
      balanceAfter: userWallet.balance,
      idempotencyKey: `pkg_use:${item.id}`,
      referenceId: item.id,
      description: `Package Reward Opened: ${item.name} (+${delta.toLocaleString()} RIVO Coins)`,
      createdAt: nowIso,
    });
    appendCoinLedger({
      userId: user.uid,
      amount: delta,
      balanceAfter: userWallet.balance,
      type: 'TASK_REWARD',
      source: 'package_reward_open',
      reference: item.id,
      description: `Package Reward Opened: ${item.name}`,
      time: nowIso,
    });
    effectSummary = `+${delta.toLocaleString()} RIVO Coins credited to your wallet!`;
  } else if (blueprint.effectType === 'EQUIP_FRAME') {
    const frameId = String(blueprint.effectValue);
    if (!Array.isArray(user.ownedCosmetics)) user.ownedCosmetics = ['default', 'obsidian', 'none'];
    if (!user.ownedCosmetics.includes(frameId)) user.ownedCosmetics.push(frameId);
    user.frameId = frameId;
    user.updatedAt = nowIso;
    syncUserBadgesAcrossRooms(user);
    effectSummary = `${item.name} equipped on your avatar!`;
  } else if (blueprint.effectType === 'EQUIP_ENTRANCE') {
    const entranceId = String(blueprint.effectValue);
    if (!Array.isArray(user.ownedCosmetics)) user.ownedCosmetics = ['default', 'obsidian', 'none'];
    if (!user.ownedCosmetics.includes(entranceId)) user.ownedCosmetics.push(entranceId);
    user.entranceEffectId = entranceId;
    user.updatedAt = nowIso;
    effectSummary = `${item.name} equipped for your voice room entrances!`;
  }

  item.quantity = Math.max(0, item.quantity - 1);
  if (item.quantity === 0) {
    item.status = 'USED';
    item.usedAt = nowIso;
  }

  persistStore();
  return { item, user, effectSummary };
}

// ============================================================================
// ANIMATED PROFILE FRAMES SHOP (500–1,500 COINS, 3 DAYS STACKABLE) & VIP FRAMES
// Strictly separates Shop frames (ZERO VIP frames) from VIP-Exclusive frames
// (ONLY in VIP Benefits, automatically expiring when VIP ends & renewing on renewal).
// ============================================================================
export function getAnimatedFramesStateForUser(user: RivoUserRecord, nowMs: number = Date.now()) {
  const store = getStore();
  syncUserVipSubscriptionStatus(user, nowMs);
  const ownedAll = store.userOwnedFrames?.[user.uid] || [];
  const ownedFrames = ownedAll.map((entry) => {
    const expMs = new Date(entry.expiresAt).getTime();
    const remainingMs = Math.max(0, Number.isFinite(expMs) ? expMs - nowMs : 0);
    return {
      ...entry,
      isActive: remainingMs > 0,
      remainingMs,
    };
  });
  const wallet = getWallet(user.uid);
  const vipActive = user.vipSubscriptionStatus === 'ACTIVE';
  const effectiveVipLevel = vipActive ? Math.max(1, Math.min(15, Number(user.vipLevel || 0))) : 0;
  return {
    shopFrames: OFFICIAL_SHOP_ANIMATED_FRAMES,
    vipFrames: VIP_EXCLUSIVE_ANIMATED_FRAMES,
    ownedFrames,
    equippedFrameId: user.frameId || 'default',
    vipActive,
    effectiveVipLevel,
    vipSubscriptionStatus: user.vipSubscriptionStatus || 'NONE',
    vipExpiresAt: user.vipExpiresAt || null,
    walletBalance: wallet.balance,
  };
}

export function purchaseAnimatedShopFrame(params: {
  user: RivoUserRecord;
  frameId: string;
  idempotencyKey: string;
  nowMs?: number;
}): {
  duplicate: boolean;
  frame: AnimatedFrameItem;
  ownership: OwnedProfileFrame;
  walletBalance: number;
  user: RivoUserRecord;
} {
  const store = getStore();
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const frame = OFFICIAL_SHOP_ANIMATED_FRAMES.find((f) => f.id === params.frameId);
  if (!frame || frame.tier !== 'SHOP') {
    throw new Error('Selected frame is not available in the Profile Frame Shop.');
  }

  const lockKey = `frame_buy:${params.user.uid}:${params.idempotencyKey}`;
  if (store.usedIdempotencyKeys[lockKey]) {
    const existing = (store.userOwnedFrames[params.user.uid] || []).find((f) => f.frameId === frame.id);
    return {
      duplicate: true,
      frame,
      ownership: existing || {
        frameId: frame.id,
        purchasedAt: nowIso,
        expiresAt: new Date(nowMs + ANIMATED_FRAME_DURATION_DAYS * 86_400_000).toISOString(),
        totalPurchases: 1,
      },
      walletBalance: getWallet(params.user.uid).balance,
      user: params.user,
    };
  }

  const wallet = getWallet(params.user.uid);
  if (wallet.balance < frame.priceCoins) {
    throw new Error(
      `Insufficient RIVO Coins. Need ${frame.priceCoins.toLocaleString()} coins, available ${wallet.balance.toLocaleString()}.`
    );
  }

  const balanceBefore = wallet.balance;
  wallet.balance -= frame.priceCoins;
  wallet.totalSpent += frame.priceCoins;
  wallet.updatedAt = nowIso;

  const durationMs = Math.max(1, frame.durationDays || ANIMATED_FRAME_DURATION_DAYS) * 86_400_000;
  if (!store.userOwnedFrames) store.userOwnedFrames = {};
  if (!Array.isArray(store.userOwnedFrames[params.user.uid])) {
    store.userOwnedFrames[params.user.uid] = [];
  }
  const list = store.userOwnedFrames[params.user.uid];
  let ownership = list.find((item) => item.frameId === frame.id);
  const existingExpMs = ownership ? new Date(ownership.expiresAt).getTime() : 0;
  // Stack +3 days onto remaining active validity, or start fresh 3 days if newly purchased or expired
  const baseMs = Number.isFinite(existingExpMs) && existingExpMs > nowMs ? existingExpMs : nowMs;
  const newExpiresAt = new Date(baseMs + durationMs).toISOString();

  if (ownership) {
    ownership.purchasedAt = nowIso;
    ownership.expiresAt = newExpiresAt;
    ownership.totalPurchases = (ownership.totalPurchases || 1) + 1;
  } else {
    ownership = {
      frameId: frame.id,
      purchasedAt: nowIso,
      expiresAt: newExpiresAt,
      totalPurchases: 1,
    };
    list.push(ownership);
  }

  // Auto-equip newly purchased shop frame & sync live across rooms
  if (!Array.isArray(params.user.ownedCosmetics)) {
    params.user.ownedCosmetics = ['default', 'obsidian', 'none'];
  }
  if (!params.user.ownedCosmetics.includes(frame.id)) {
    params.user.ownedCosmetics.push(frame.id);
  }
  params.user.frameId = frame.id;
  params.user.updatedAt = nowIso;

  const txId = `tx_frm_${crypto.randomBytes(6).toString('hex')}`;
  store.walletTransactions.unshift({
    id: txId,
    uid: params.user.uid,
    type: 'FRAME_PURCHASE',
    amount: -frame.priceCoins,
    balanceBefore,
    balanceAfter: wallet.balance,
    idempotencyKey: lockKey,
    referenceId: frame.id,
    description: `Purchased Animated Frame: ${frame.name} (+${frame.durationDays} days)`,
    createdAt: nowIso,
  });
  store.usedIdempotencyKeys[lockKey] = { resultId: txId, createdAt: nowIso };

  syncUserBadgesAcrossRooms(params.user);
  persistStore();

  return {
    duplicate: false,
    frame,
    ownership,
    walletBalance: wallet.balance,
    user: params.user,
  };
}

export function equipAnimatedFrame(params: {
  user: RivoUserRecord;
  frameId: string;
  nowMs?: number;
}): { user: RivoUserRecord; equippedFrameId: string } {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  syncUserVipSubscriptionStatus(params.user, nowMs);

  const requestedId = String(params.frameId || 'default').trim();
  if (requestedId === 'default' || requestedId === 'none') {
    params.user.frameId = 'default';
    params.user.updatedAt = nowIso;
    syncUserBadgesAcrossRooms(params.user);
    persistStore();
    return { user: params.user, equippedFrameId: 'default' };
  }

  // VIP-included animated frames strictly require ACTIVE VIP subscription + minVipLevel
  if (isVipExclusiveFrameId(requestedId)) {
    const vipFrame = VIP_EXCLUSIVE_ANIMATED_FRAMES.find((f) => f.id === requestedId);
    if (!vipFrame && !requestedId.startsWith('vip_frame_')) {
      throw new Error('Selected VIP frame was not found.');
    }
    if (params.user.vipSubscriptionStatus !== 'ACTIVE') {
      throw new Error(
        'Your VIP membership is not active or has expired. Renew your VIP plan to use VIP frames.'
      );
    }
    const minLevel = Math.max(1, Number(vipFrame?.minVipLevel || 1));
    const userEffectiveVip = Math.max(1, Number(params.user.vipLevel || 0));
    if (userEffectiveVip < minLevel) {
      throw new Error(
        `${vipFrame?.name || 'This frame'} is included with VIP ${minLevel}. Reach VIP ${minLevel} to equip it.`
      );
    }
    params.user.frameId = requestedId;
    params.user.updatedAt = nowIso;
    syncUserBadgesAcrossRooms(params.user);
    persistStore();
    return { user: params.user, equippedFrameId: requestedId };
  }

  // Shop animated frames require active non-expired ownership
  const shopFrame = OFFICIAL_SHOP_ANIMATED_FRAMES.find((f) => f.id === requestedId);
  if (!shopFrame) {
    throw new Error('Selected profile frame does not exist.');
  }
  const activeOwned = getActiveOwnedShopFrames(params.user.uid, nowMs);
  if (!activeOwned.some((item) => item.frameId === shopFrame.id)) {
    throw new Error(
      `Purchase ${shopFrame.name} (${shopFrame.priceCoins.toLocaleString()} coins for ${shopFrame.durationDays} days) or renew it before equipping.`
    );
  }

  params.user.frameId = shopFrame.id;
  params.user.updatedAt = nowIso;
  syncUserBadgesAcrossRooms(params.user);
  persistStore();
  return { user: params.user, equippedFrameId: shopFrame.id };
}

