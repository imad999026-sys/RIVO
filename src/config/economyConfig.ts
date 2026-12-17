/**
 * RIVO Master Economy Configuration (Single Source of Truth — Server & Client Safe)
 *
 * Every coin pack price/amount, Play Billing product ID, pack-awarded achievement tag
 * duration/copy, and free reward value/cap lives in this single file so all values can
 * be tuned from one place while the server strictly enforces every limit.
 */

export type PaymentMode = 'upi_admin' | 'play_billing';

export const DEFAULT_PAYMENT_MODE: PaymentMode = 'upi_admin';

export const MAX_PENDING_ORDERS_PER_USER = 3;
export const ORDER_EXPIRY_MINUTES = 15;
export const ORDER_EXPIRY_MS = ORDER_EXPIRY_MINUTES * 60 * 1000;

export const RICHIE_RICH_ACHIEVEMENT_ID = 'richie_rich';
export const RICHIE_RICH_BATCH_ID = 'ach_richie_rich';
export const RICHIE_RICH_PACK_ID = 'pack_6';
export const RICHIE_RICH_MIN_INR = 4999;

export const VAST_WEALTH_ACHIEVEMENT_ID = 'vast_wealth';
export const VAST_WEALTH_BATCH_ID = 'ach_vast_wealth';
export const VAST_WEALTH_PACK_ID = 'pack_7';
export const VAST_WEALTH_MIN_INR = 9999;

/** Plain Terms clause displayed ONLY on the Terms & Conditions screen. */
export const TERMS_CURRENCY_CLAUSE =
  'RIVO Coins are an in-app currency and are not withdrawable in this app version.';

export type CharmTierName =
  | 'Bronze'
  | 'Silver'
  | 'Amber'
  | 'Platinum'
  | 'Diamond'
  | 'Crown'
  | 'Emperor';

/**
 * Slower VIP 1–15 cumulative point thresholds.
 * Points are earned primarily from verified Coin Recharges / VIP Purchases (1 INR = 2 VIP points)
 * plus a smaller bonus from gifts sent (1 pt per 250 RIVO Coins gifted).
 */
export const SLOW_VIP_LEVEL_THRESHOLDS: Record<number, number> = {
  1: 0,
  2: 1_500,
  3: 4_000,
  4: 9_500,
  5: 22_000,
  6: 50_000,
  7: 105_000,
  8: 210_000,
  9: 380_000,
  10: 640_000,
  11: 980_000,
  12: 1_380_000,
  13: 1_820_000,
  14: 2_250_000,
  15: 2_800_000,
};

/** Small VIP bonus from gifts sent: 250 gift coins = 1 VIP point. */
export const VIP_GIFT_COINS_PER_POINT = 250;

/** Primary VIP progression from verified coin/VIP purchases: 1 INR = 2 VIP points. */
export const VIP_POINTS_PER_RECHARGE_INR = 2;

/**
 * Slower Charm Tier & Sub-Level thresholds (~2.5x jump every few levels).
 */
export const SLOW_CHARM_LEVEL_THRESHOLDS: { level: number; minCharm: number; tier: CharmTierName }[] = [
  { level: 1, minCharm: 0, tier: 'Bronze' },
  { level: 2, minCharm: 2_500, tier: 'Bronze' },
  { level: 3, minCharm: 6_500, tier: 'Bronze' },
  { level: 4, minCharm: 16_000, tier: 'Silver' },
  { level: 5, minCharm: 40_000, tier: 'Silver' },
  { level: 6, minCharm: 100_000, tier: 'Silver' },
  { level: 7, minCharm: 250_000, tier: 'Amber' },
  { level: 8, minCharm: 625_000, tier: 'Amber' },
  { level: 9, minCharm: 1_500_000, tier: 'Platinum' },
  { level: 10, minCharm: 3_750_000, tier: 'Platinum' },
  { level: 11, minCharm: 9_000_000, tier: 'Diamond' },
  { level: 12, minCharm: 22_500_000, tier: 'Diamond' },
  { level: 13, minCharm: 55_000_000, tier: 'Crown' },
  { level: 14, minCharm: 135_000_000, tier: 'Crown' },
  { level: 15, minCharm: 320_000_000, tier: 'Emperor' },
];

export function computeSlowCharmTier(charmPoints: number): {
  charmTier: CharmTierName;
  charmLevel: number;
  nextLevelCharm: number | null;
} {
  const pts = Math.max(0, Math.floor(Number(charmPoints) || 0));
  let matched = SLOW_CHARM_LEVEL_THRESHOLDS[0];
  let next: { minCharm: number } | null = SLOW_CHARM_LEVEL_THRESHOLDS[1] || null;
  for (let i = 0; i < SLOW_CHARM_LEVEL_THRESHOLDS.length; i++) {
    if (pts >= SLOW_CHARM_LEVEL_THRESHOLDS[i].minCharm) {
      matched = SLOW_CHARM_LEVEL_THRESHOLDS[i];
      next = SLOW_CHARM_LEVEL_THRESHOLDS[i + 1] || null;
    }
  }
  return {
    charmTier: matched.tier,
    charmLevel: matched.level,
    nextLevelCharm: next ? next.minCharm : null,
  };
}

export function computeSlowVipLevelFromPoints(vipPoints: number): number {
  const safePoints = Math.max(0, Math.floor(Number(vipPoints) || 0));
  let level = 1;
  for (let candidate = 1; candidate <= 15; candidate++) {
    if (safePoints >= SLOW_VIP_LEVEL_THRESHOLDS[candidate]) {
      level = candidate;
    }
  }
  return level;
}

export interface VipEligibilitySubject {
  vipSubscriptionStatus?: 'ACTIVE' | 'EXPIRED' | 'NONE' | string | null;
  vipExpiresAt?: string | null;
  vipLevel?: number | null;
}

/**
 * STRICT VIP LOCK RULE:
 * A user WITHOUT an active paid VIP subscription has NO VIP benefits anywhere in RIVO
 * (no VIP badge, no colored name, no VIP frame, no entrance effect, no VIP gifts).
 * When the subscription expires, everything locks automatically.
 */
export function hasActiveVip(user: VipEligibilitySubject | null | undefined, nowMs = Date.now()): boolean {
  if (!user) return false;
  if (user.vipSubscriptionStatus !== 'ACTIVE') return false;
  if (!user.vipExpiresAt) return false;
  const expiresMs = new Date(user.vipExpiresAt).getTime();
  return Number.isFinite(expiresMs) && expiresMs > nowMs;
}

/**
 * Returns the user's effective displayed VIP level (1–15) ONLY if they have an active VIP plan;
 * otherwise returns 0 (plain non-VIP user).
 */
export function getEffectiveVipLevel(
  user: VipEligibilitySubject | null | undefined,
  nowMs = Date.now()
): number {
  if (!hasActiveVip(user, nowMs)) return 0;
  return Math.max(1, Math.min(15, Math.floor(Number(user?.vipLevel) || 1)));
}

/**
 * Returns true if the frameId belongs to VIP-exclusive frames.
 */
export function isVipOnlyFrame(frameId?: string | null): boolean {
  if (!frameId) return false;
  const f = String(frameId).toLowerCase().trim();
  return f.startsWith('vip_') || f.startsWith('frame_vip_');
}

/**
 * STRICT VIP LOCK: Strips any VIP-exclusive avatar frame when the user does NOT have active paid VIP.
 */
export function getSafeFrameId(
  user: (VipEligibilitySubject & { frameId?: string | null }) | null | undefined,
  nowMs = Date.now()
): string {
  const raw = user?.frameId || 'default';
  if (!hasActiveVip(user, nowMs) && isVipOnlyFrame(raw)) {
    return 'default';
  }
  return raw;
}

/**
 * STRICT VIP LOCK: Strips any VIP-exclusive name color/gradient when the user does NOT have active paid VIP.
 */
export function getSafeNameColor(
  user: (VipEligibilitySubject & { nameColor?: string | null }) | null | undefined,
  nowMs = Date.now()
): string | undefined {
  if (!hasActiveVip(user, nowMs)) return undefined;
  return user?.nameColor || undefined;
}

// ============================================================================
// MASTER PACK-AWARDED ACHIEVEMENT TAG CONFIG
// ============================================================================
export interface PackAchievementTagSpec {
  tagId: 'richie_rich' | 'vast_wealth';
  batchId: 'ach_richie_rich' | 'ach_vast_wealth';
  name: string;
  packId: string;
  productId: string;
  priceInr: number;
  durationDays: number;
  expiryReminderHours: number;
  howToEarn: string;
  officialEarnedLine: string;
}

export const PACK_ACHIEVEMENT_TAGS: Record<'richie_rich' | 'vast_wealth', PackAchievementTagSpec> = {
  richie_rich: {
    tagId: 'richie_rich',
    batchId: 'ach_richie_rich',
    name: 'Richie Rich',
    packId: 'pack_6',
    productId: 'rivo_coins_4999',
    priceInr: 4_999,
    durationDays: 3,
    expiryReminderHours: 12,
    howToEarn: 'Richie Rich: buy the Rs 4,999 pack, active 3 days',
    officialEarnedLine: 'You earned the Richie Rich tag for 3 days',
  },
  vast_wealth: {
    tagId: 'vast_wealth',
    batchId: 'ach_vast_wealth',
    name: 'Vast Wealth',
    packId: 'pack_7',
    productId: 'rivo_coins_9999',
    priceInr: 9_999,
    durationDays: 7,
    expiryReminderHours: 12,
    howToEarn: 'Vast Wealth: buy the Rs 9,999 pack, active 7 days',
    officialEarnedLine: 'You earned the Vast Wealth tag for 7 days',
  },
};

export interface EligibleFreeGiftSpec {
  giftId: string;
  name: string;
  priceCoins: number;
  receiverCharm: number;
  imageUrl: string;
  description: string;
}

// ============================================================================
// OFFICIAL 7-TIER RIVO COIN PACKS (Website UPI Admin & Play Store Parity)
// ============================================================================
export interface RechargeCoinPack {
  id: string;
  productId: string;
  label: string;
  coins: number;
  /** Always 0 — coin amount shown on each pack is the exact total. */
  bonusCoins: number;
  priceInr: number;
  imageUrl: string;
  popular?: boolean;
  badge?: 'Popular' | 'Best Value' | 'VIP Choice' | string;
  tierBorderClass: string;
  tierGlowClass: string;
  buttonGradientClass: string;
  animatedBorder?: boolean;
  achievementUnlock?: 'richie_rich' | 'vast_wealth';
  achievementTagName?: string;
  achievementTagDurationDays?: number;
}

export const OFFICIAL_RECHARGE_PACKS: readonly RechargeCoinPack[] = [
  {
    id: 'pack_1',
    productId: 'rivo_coins_99',
    label: 'Starter Pouch',
    coins: 1_000,
    bonusCoins: 0,
    priceInr: 99,
    imageUrl: '/assets/coins/pack_1.webp',
    tierBorderClass: 'border-sky-400/35 hover:border-sky-300/70',
    tierGlowClass: 'shadow-[0_10px_28px_rgba(56,189,248,0.14)]',
    buttonGradientClass: 'from-sky-500 to-blue-600 text-white',
  },
  {
    id: 'pack_2',
    productId: 'rivo_coins_199',
    label: 'Lounge Pack',
    coins: 2_500,
    bonusCoins: 0,
    priceInr: 199,
    imageUrl: '/assets/coins/pack_2.webp',
    tierBorderClass: 'border-emerald-400/40 hover:border-emerald-300/75',
    tierGlowClass: 'shadow-[0_10px_28px_rgba(16,185,129,0.16)]',
    buttonGradientClass: 'from-emerald-500 to-teal-600 text-white',
  },
  {
    id: 'pack_3',
    productId: 'rivo_coins_299',
    label: 'Silver Chest',
    coins: 4_000,
    bonusCoins: 0,
    priceInr: 299,
    imageUrl: '/assets/coins/pack_3.webp',
    tierBorderClass: 'border-cyan-400/50 hover:border-cyan-300/85',
    tierGlowClass: 'shadow-[0_12px_30px_rgba(6,182,212,0.18)]',
    buttonGradientClass: 'from-cyan-400 via-sky-500 to-blue-600 text-[#051020]',
  },
  {
    id: 'pack_4',
    productId: 'rivo_coins_499',
    label: 'Sapphire Vault',
    coins: 7_000,
    bonusCoins: 0,
    priceInr: 499,
    imageUrl: '/assets/coins/pack_4.webp',
    popular: true,
    badge: 'Popular',
    tierBorderClass: 'border-indigo-400/60 hover:border-indigo-300/95',
    tierGlowClass: 'shadow-[0_12px_34px_rgba(99,102,241,0.28)]',
    buttonGradientClass: 'from-indigo-400 via-blue-500 to-purple-600 text-white',
  },
  {
    id: 'pack_5',
    productId: 'rivo_coins_999',
    label: 'Royal Treasury',
    coins: 14_999,
    bonusCoins: 0,
    priceInr: 999,
    imageUrl: '/assets/coins/pack_5.webp',
    tierBorderClass: 'border-purple-400/65 hover:border-fuchsia-300/95',
    tierGlowClass: 'shadow-[0_14px_38px_rgba(168,85,247,0.32)]',
    buttonGradientClass: 'from-purple-500 via-fuchsia-500 to-pink-500 text-white',
  },
  {
    id: 'pack_6',
    productId: 'rivo_coins_4999',
    label: 'Sovereign Hoard',
    coins: 80_000,
    bonusCoins: 0,
    priceInr: 4_999,
    imageUrl: '/assets/coins/pack_6.webp',
    badge: 'VIP Choice',
    tierBorderClass: 'border-amber-300/80 hover:border-amber-200',
    tierGlowClass: 'shadow-[0_16px_42px_rgba(245,196,81,0.34)]',
    buttonGradientClass: 'from-[#FDE68A] via-[#F5C451] to-[#EA580C] text-[#1A0D02]',
    animatedBorder: true,
    achievementUnlock: 'richie_rich',
    achievementTagName: PACK_ACHIEVEMENT_TAGS.richie_rich.name,
    achievementTagDurationDays: PACK_ACHIEVEMENT_TAGS.richie_rich.durationDays,
  },
  {
    id: 'pack_7',
    productId: 'rivo_coins_9999',
    label: "Emperor's Vault",
    coins: 200_000,
    bonusCoins: 0,
    priceInr: 9_999,
    imageUrl: '/assets/coins/pack_7.webp',
    badge: 'Best Value',
    tierBorderClass: 'border-amber-300/90 hover:border-yellow-200',
    tierGlowClass: 'shadow-[0_18px_48px_rgba(245,196,81,0.44)]',
    buttonGradientClass: 'from-[#FEF08A] via-[#F5C451] to-[#D97706] text-[#1A0D02]',
    animatedBorder: true,
    achievementUnlock: 'vast_wealth',
    achievementTagName: PACK_ACHIEVEMENT_TAGS.vast_wealth.name,
    achievementTagDurationDays: PACK_ACHIEVEMENT_TAGS.vast_wealth.durationDays,
  },
];

/**
 * Legacy pack / product ID migration map so older references never crash.
 * Historical orders keep their stored `itemLabel` and `coins` untouched.
 */
export const LEGACY_RECHARGE_PACK_ID_MAP: Record<string, string> = {
  rivo_coins_pack_1: 'pack_1',
  rivo_coins_pack_2: 'pack_3',
  rivo_coins_pack_3: 'pack_4',
  rivo_coins_pack_4: 'pack_5',
  rivo_coins_pack_5: 'pack_6',
  rivo_coins_pack_6: 'pack_6',
  rivo_coins_5499: 'pack_6',
  pack_imperial_hoard: 'pack_6',
};

/**
 * Master Free Rewards & Anti-Inflation Economy Numbers.
 * Every free coin reward is 10–100 RIVO Coins, capped at 300 free coins/user/day
 * across ALL free sources combined. Every free gift is priced 50–100 coins (10–20 charm at 0.2x).
 */
export const RIVO_ECONOMY_CONFIG = {
  coinPacks: OFFICIAL_RECHARGE_PACKS,
  packAchievementTags: PACK_ACHIEVEMENT_TAGS,
  legacyPackIdMap: LEGACY_RECHARGE_PACK_ID_MAP,
  freeRewards: {
    minCoinsPerClaim: 10,
    maxCoinsPerClaim: 100,
    dailyFreeCoinCapPerUser: 300,
    freeGiftCharmMultiplier: 0.2,
    freeGiftCharmMin: 10,
    freeGiftCharmMax: 20,
    freeGiftPriceMinCoins: 50,
    freeGiftPriceMaxCoins: 100,
    eligibleFreeGifts: [
      {
        giftId: 'gift_heart_balloons',
        name: 'Heart Balloons',
        priceCoins: 50,
        receiverCharm: 10,
        imageUrl: '/assets/gifts/heart_balloons.webp',
        description:
          'Free reward gift stored in your Package (qty 1). Send from Package to give +10 Charm.',
      },
    ] as readonly EligibleFreeGiftSpec[],
    dailyLoginCoinsByDay: {
      1: 10,
      2: 20,
      3: 30,
      4: 50,
      5: 70,
      6: 100,
      7: 100,
    } as Record<1 | 2 | 3 | 4 | 5 | 6 | 7, number>,
    dailyLoginGiftDays: [3, 7] as readonly number[],
    dailyTaskChests: {
      chest_1: { requiredTasks: 1, coins: 15, vipOnly: false, rewardGiftId: null as string | null },
      chest_2: { requiredTasks: 2, coins: 30, vipOnly: false, rewardGiftId: null as string | null },
      chest_3: {
        requiredTasks: 3,
        coins: 50,
        vipOnly: false,
        rewardGiftId: 'gift_heart_balloons' as string | null,
      },
      chest_4_vip: {
        requiredTasks: 4,
        coins: 100,
        vipOnly: true,
        rewardGiftId: 'gift_heart_balloons' as string | null,
      },
    },
    referralRewards: {
      inviterRewardCoins: 100,
      inviteeRewardCoins: 50,
      maxReferralsPerUser: 20,
      maxDailyReferralsPerInviter: 3,
    },
    gameFreeRewards: {
      freeWinCoins: 15,
      freeWinDailyCapCoins: 100,
      dailyMissionCoins: {
        play_1: 25,
        win_1: 50,
        play_3: 75,
        win_3: 100,
      },
      winStreakBonusCoins: {
        2: 20,
        3: 45,
        5: 100,
      },
      winStreakDailyCapCoins: 150,
    },
  },
  giftReturns: {
    coinReturnMinPct: 0.3,
    coinReturnMaxPct: 0.6,
    coinReturnMaxPerSend: 5_000,
    minUnitPriceForCoinReturn: 51, // Gifts priced <= 50 coins receive Charm only (0 coin return)
    charmMultiplier: 0.2, // 10 charm per 50 coins -> floor(totalPrice * 0.2)
  },
} as const;

export interface GiftReturnBounds {
  rawMinCoins: number;
  rawMaxCoins: number;
  minCoins: number;
  maxCoins: number;
  maxPerSend: number;
  charm: number;
  coinReturnEligible: boolean;
}

export function calculateGiftReturnBounds(
  totalPrice: number,
  unitPrice?: number
): GiftReturnBounds {
  const safeTotal = Math.max(0, Math.floor(Number(totalPrice) || 0));
  const effectiveUnitPrice =
    unitPrice !== undefined ? Math.max(0, Math.floor(Number(unitPrice) || 0)) : safeTotal;
  const cfg = RIVO_ECONOMY_CONFIG.giftReturns;
  const maxPerSend = Math.max(0, Math.floor(cfg.coinReturnMaxPerSend));
  const charm = Math.max(0, Math.floor(safeTotal * cfg.charmMultiplier + 1e-9));

  // Strict economy rule: gifts priced <= 50 coins get Charm rewards only and 0 coin return.
  const coinReturnEligible =
    effectiveUnitPrice >= cfg.minUnitPriceForCoinReturn && safeTotal > 50;

  if (!coinReturnEligible) {
    return {
      rawMinCoins: 0,
      rawMaxCoins: 0,
      minCoins: 0,
      maxCoins: 0,
      maxPerSend,
      charm,
      coinReturnEligible: false,
    };
  }

  // Strictly guarantee returned coins can NEVER reach or exceed total gift price
  const strictUpperCap = Math.min(maxPerSend, Math.max(0, safeTotal - 1));
  const rawMaxCoins = Math.min(
    strictUpperCap,
    Math.max(0, Math.floor(safeTotal * cfg.coinReturnMaxPct + 1e-9))
  );
  const rawMinCoins = Math.min(
    rawMaxCoins,
    Math.max(0, Math.floor(safeTotal * cfg.coinReturnMinPct + 1e-9))
  );

  return {
    rawMinCoins,
    rawMaxCoins,
    minCoins: rawMinCoins,
    maxCoins: rawMaxCoins,
    maxPerSend,
    charm,
    coinReturnEligible: true,
  };
}

export function formatReceiverGetsRangeText(
  totalPrice: number,
  unitPrice?: number
): string {
  const bounds = calculateGiftReturnBounds(totalPrice, unitPrice);
  if (!bounds.coinReturnEligible || bounds.maxCoins <= 0) {
    return `Charm +${bounds.charm.toLocaleString()} · 0 RIVO Coins`;
  }
  const coinsLabel =
    bounds.minCoins === bounds.maxCoins
      ? bounds.maxCoins.toLocaleString()
      : `${bounds.minCoins.toLocaleString()}–${bounds.maxCoins.toLocaleString()}`;
  return `Charm +${bounds.charm.toLocaleString()} & RIVO Coins ${coinsLabel}`;
}

export function getCoinsPerInr(pack: Pick<RechargeCoinPack, 'coins' | 'priceInr'>): number {
  if (!pack.priceInr || pack.priceInr <= 0) return 0;
  return Math.round(pack.coins / pack.priceInr);
}

export function formatCoinsPerInrLine(pack: Pick<RechargeCoinPack, 'coins' | 'priceInr'>): string {
  const rate = getCoinsPerInr(pack);
  return `Rs 1 = ${rate.toLocaleString('en-IN')} coins`;
}

export function formatInrCoins(amount: number): string {
  return Math.max(0, Math.floor(Number(amount) || 0)).toLocaleString('en-IN');
}

export function getPackAchievementTagForPack(
  pack: Pick<RechargeCoinPack, 'id' | 'productId' | 'achievementUnlock'> | null | undefined
): PackAchievementTagSpec | null {
  if (!pack) return null;
  if (pack.achievementUnlock === 'richie_rich' || pack.id === 'pack_6' || pack.productId === 'rivo_coins_4999') {
    return PACK_ACHIEVEMENT_TAGS.richie_rich;
  }
  if (pack.achievementUnlock === 'vast_wealth' || pack.id === 'pack_7' || pack.productId === 'rivo_coins_9999') {
    return PACK_ACHIEVEMENT_TAGS.vast_wealth;
  }
  return null;
}

export function getEligibleFreeGiftById(giftId?: string | null): EligibleFreeGiftSpec {
  const list = RIVO_ECONOMY_CONFIG.freeRewards.eligibleFreeGifts;
  if (giftId) {
    const exact = list.find((g) => g.giftId === giftId);
    if (exact) return exact;
  }
  return list[0];
}

export function resolveFreeGiftReceiverCharm(priceCoins: number): number {
  const cfg = RIVO_ECONOMY_CONFIG.freeRewards;
  const computed = Math.round(Math.max(0, Number(priceCoins) || 0) * cfg.freeGiftCharmMultiplier);
  return Math.max(cfg.freeGiftCharmMin, Math.min(cfg.freeGiftCharmMax, computed));
}

export function findOfficialRechargePack(idOrProductId: string): RechargeCoinPack | undefined {
  const key = String(idOrProductId || '').trim();
  if (!key) return undefined;
  const direct = OFFICIAL_RECHARGE_PACKS.find(
    (p) => p.id === key || p.productId === key
  );
  if (direct) return direct;
  const mappedId = LEGACY_RECHARGE_PACK_ID_MAP[key];
  if (mappedId) {
    return OFFICIAL_RECHARGE_PACKS.find((p) => p.id === mappedId);
  }
  return undefined;
}
