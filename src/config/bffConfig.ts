import {
  CANONICAL_TAG_IDS,
  type CanonicalRelationshipTagId as CanonicalTagId,
} from './tagAssets';

export type { CanonicalTagId };

/**
 * Central BFF display-slot, 10-level bond progression, & break configuration.
 * - Users get 50 FREE BFF Tag display slots on their profile.
 * - Users can collect, purchase, and receive unlimited (> 50) BFF Tags with zero collection caps.
 * - Tags beyond 50 are hidden on the profile until the one-time 1,000-coin Extended Display unlock is purchased.
 * - Force Break costs 500 coins; Free Break requires partner approval (0 coins).
 */
export const BFF_FREE_DISPLAY_SLOTS = 50;
export const BFF_EXTENDED_DISPLAY_COST = 1_000;
export const BFF_FORCE_BREAK_COST = 500;

export const BFF_MAX_BOND_LEVEL = 10;
export const BFF_COINS_PER_BOND_POINT = 10; // Every 10 gift coins received = 1 bond point
export const BFF_GUARD_INTERVAL_MINUTES = 10;
export const BFF_GUARD_INTERVAL_SECONDS = BFF_GUARD_INTERVAL_MINUTES * 60;
export const BFF_GUARD_POINTS_PER_INTERVAL = 10; // 10 points per completed 10-minute mutual guard block
export const BFF_GUARD_DAILY_CAP_POINTS = 30; // Strict max 30 guard points per pair per day

/** Exact cumulative bond points required for Levels 1 through 10 (Max Level: 10). */
export const BFF_BOND_LEVEL_THRESHOLDS: readonly number[] = [
  0,     // Lv 1
  100,   // Lv 2
  300,   // Lv 3
  600,   // Lv 4
  1_000, // Lv 5
  1_500, // Lv 6
  2_200, // Lv 7
  3_000, // Lv 8
  4_000, // Lv 9
  5_500, // Lv 10 (Max)
] as const;

export interface BffLevelEffectSpec {
  level: number;
  title: string;
  description: string;
  hasSoftGlow: boolean;
  hasSparkles: boolean;
  hasFloatingDecor: boolean;
  hasEnhancedGlow: boolean;
  hasWings: boolean;
  hasGoldParticles: boolean;
  hasGoldGlow: boolean;
  hasRoyalCrownCrest: boolean;
  isLegendary: boolean;
}

export const BFF_LEVEL_EFFECT_TIERS: readonly BffLevelEffectSpec[] = [
  {
    level: 1,
    title: 'Pure Floating Tag',
    description: 'Clean transparent floating 3D BFF tag',
    hasSoftGlow: false,
    hasSparkles: false,
    hasFloatingDecor: false,
    hasEnhancedGlow: false,
    hasWings: false,
    hasGoldParticles: false,
    hasGoldGlow: false,
    hasRoyalCrownCrest: false,
    isLegendary: false,
  },
  {
    level: 2,
    title: 'Soft Aura Glow',
    description: 'Gentle translucent tag-tinted radiance',
    hasSoftGlow: true,
    hasSparkles: false,
    hasFloatingDecor: false,
    hasEnhancedGlow: false,
    hasWings: false,
    hasGoldParticles: false,
    hasGoldGlow: false,
    hasRoyalCrownCrest: false,
    isLegendary: false,
  },
  {
    level: 3,
    title: 'Starlight Sparkles',
    description: 'Delicate twinkling star particles around the tag',
    hasSoftGlow: true,
    hasSparkles: true,
    hasFloatingDecor: false,
    hasEnhancedGlow: false,
    hasWings: false,
    hasGoldParticles: false,
    hasGoldGlow: false,
    hasRoyalCrownCrest: false,
    isLegendary: false,
  },
  {
    level: 4,
    title: 'Floating Motifs',
    description: 'Graceful drifting decorative motes and stardust',
    hasSoftGlow: true,
    hasSparkles: true,
    hasFloatingDecor: true,
    hasEnhancedGlow: false,
    hasWings: false,
    hasGoldParticles: false,
    hasGoldGlow: false,
    hasRoyalCrownCrest: false,
    isLegendary: false,
  },
  {
    level: 5,
    title: 'Luminous Cascade',
    description: 'Enhanced luminous aura and animated particle shimmer',
    hasSoftGlow: true,
    hasSparkles: true,
    hasFloatingDecor: true,
    hasEnhancedGlow: true,
    hasWings: false,
    hasGoldParticles: false,
    hasGoldGlow: false,
    hasRoyalCrownCrest: false,
    isLegendary: false,
  },
  {
    level: 6,
    title: 'Magical Wings',
    description: 'Translucent angelic wings framing the floating tag',
    hasSoftGlow: true,
    hasSparkles: true,
    hasFloatingDecor: true,
    hasEnhancedGlow: true,
    hasWings: true,
    hasGoldParticles: false,
    hasGoldGlow: false,
    hasRoyalCrownCrest: false,
    isLegendary: false,
  },
  {
    level: 7,
    title: 'Golden Stardust',
    description: 'Magical wings paired with shimmering golden particles',
    hasSoftGlow: true,
    hasSparkles: true,
    hasFloatingDecor: true,
    hasEnhancedGlow: true,
    hasWings: true,
    hasGoldParticles: true,
    hasGoldGlow: false,
    hasRoyalCrownCrest: false,
    isLegendary: false,
  },
  {
    level: 8,
    title: 'Gilded Wings',
    description: 'Warm golden aura with ornate floating accents',
    hasSoftGlow: true,
    hasSparkles: true,
    hasFloatingDecor: true,
    hasEnhancedGlow: true,
    hasWings: true,
    hasGoldParticles: true,
    hasGoldGlow: true,
    hasRoyalCrownCrest: false,
    isLegendary: false,
  },
  {
    level: 9,
    title: 'Royal Crest',
    description: 'Royal animated crest, golden wings, and radiant halos',
    hasSoftGlow: true,
    hasSparkles: true,
    hasFloatingDecor: true,
    hasEnhancedGlow: true,
    hasWings: true,
    hasGoldParticles: true,
    hasGoldGlow: true,
    hasRoyalCrownCrest: true,
    isLegendary: false,
  },
  {
    level: 10,
    title: 'Legendary Bond',
    description: 'Exclusive golden wings, celestial lighting & starlight crown',
    hasSoftGlow: true,
    hasSparkles: true,
    hasFloatingDecor: true,
    hasEnhancedGlow: true,
    hasWings: true,
    hasGoldParticles: true,
    hasGoldGlow: true,
    hasRoyalCrownCrest: true,
    isLegendary: true,
  },
] as const;

export function getBffLevelEffectSpec(level: number): BffLevelEffectSpec {
  const clamped = Math.max(1, Math.min(BFF_MAX_BOND_LEVEL, Math.floor(Number(level) || 1)));
  return BFF_LEVEL_EFFECT_TIERS[clamped - 1] || BFF_LEVEL_EFFECT_TIERS[0];
}

export interface BffBondLevelProgress {
  level: number;
  maxLevel: number;
  isMaxLevel: boolean;
  bondPoints: number;
  currentLevelMinPoints: number;
  nextLevelPoints: number | null;
  pointsToNextLevel: number;
  progressPct: number;
}

export function computeBffBondLevel(bondPoints: number): BffBondLevelProgress {
  const safe = Math.max(0, Math.floor(Number(bondPoints) || 0));
  let idx = 0;
  for (let i = 0; i < BFF_BOND_LEVEL_THRESHOLDS.length; i++) {
    if (safe >= BFF_BOND_LEVEL_THRESHOLDS[i]) idx = i;
  }
  const level = idx + 1;
  const currentLevelMinPoints = BFF_BOND_LEVEL_THRESHOLDS[idx];
  const nextLevelPoints = BFF_BOND_LEVEL_THRESHOLDS[idx + 1] ?? null;
  const isMaxLevel = nextLevelPoints === null;
  const pointsToNextLevel = nextLevelPoints === null ? 0 : Math.max(0, nextLevelPoints - safe);
  const progressPct =
    nextLevelPoints === null
      ? 100
      : Math.min(
          100,
          Math.max(
            0,
            Math.round(((safe - currentLevelMinPoints) / Math.max(1, nextLevelPoints - currentLevelMinPoints)) * 100)
          )
        );
  return {
    level,
    maxLevel: BFF_MAX_BOND_LEVEL,
    isMaxLevel,
    bondPoints: safe,
    currentLevelMinPoints,
    nextLevelPoints,
    pointsToNextLevel,
    progressPct,
  };
}

export function getBffTagEffectiveBondPoints(tag?: {
  bondPoints?: number | null;
  giftCoinsTotal?: number | null;
  winningBid?: number | null;
} | null): number {
  if (!tag) return 0;
  if (typeof tag.bondPoints === 'number' && Number.isFinite(tag.bondPoints)) {
    return Math.max(0, Math.floor(tag.bondPoints));
  }
  const legacyCoins = Math.max(0, Math.floor(Number(tag.giftCoinsTotal ?? tag.winningBid ?? 0)));
  return Math.floor(legacyCoins / BFF_COINS_PER_BOND_POINT);
}

export const BFF_SLOT_CONFIG = {
  bffMaxSlots: BFF_FREE_DISPLAY_SLOTS,
  bffFreeSlots: BFF_FREE_DISPLAY_SLOTS,
  slotUnlockEnabled: false,
} as const;

/** Base free BFF display slots every user gets by default (does NOT apply to CP). */
export const BFF_FREE_SLOTS: number = BFF_FREE_DISPLAY_SLOTS;

/** Free profile display threshold before Extended Display unlock is required. */
export const BFF_MAX_SLOTS: number = BFF_FREE_DISPLAY_SLOTS;

/** Legacy per-slot gating disabled — unlimited collection is allowed, 50 free display + 1,000-coin extended display. */
export const SLOT_UNLOCK_ENABLED = false;

/** Cards at this level or above receive golden / winged highlights. */
export const BFF_ORNATE_BORDER_MIN_LEVEL = 6;

export interface BffDisplaySlotSummary {
  freeDisplaySlots: number;
  totalOwnedTags: number;
  visibleTagsCount: number;
  hiddenTagsCount: number;
  extendedDisplayUnlocked: boolean;
  unlockCostCoins: number;
}

export function getBffDisplaySlotSummary(
  totalOwnedTags: number,
  extendedDisplayUnlocked: boolean
): BffDisplaySlotSummary {
  const safeTotal = Math.max(0, Math.floor(Number(totalOwnedTags) || 0));
  const unlocked = Boolean(extendedDisplayUnlocked);
  const visibleTagsCount = unlocked ? safeTotal : Math.min(safeTotal, BFF_FREE_DISPLAY_SLOTS);
  const hiddenTagsCount = Math.max(0, safeTotal - visibleTagsCount);
  return {
    freeDisplaySlots: BFF_FREE_DISPLAY_SLOTS,
    totalOwnedTags: safeTotal,
    visibleTagsCount,
    hiddenTagsCount,
    extendedDisplayUnlocked: unlocked,
    unlockCostCoins: BFF_EXTENDED_DISPLAY_COST,
  };
}

export interface BffPaidSlotPriceRule {
  slotNumber: number; // 4..10
  coins: number;
}

/** Escalating RIVO Coin prices to permanently unlock BFF slots 4 through 10 (inactive when slotUnlockEnabled is false). */
export const BFF_PAID_SLOT_PRICES: readonly BffPaidSlotPriceRule[] = [
  { slotNumber: 4, coins: 1_000 },
  { slotNumber: 5, coins: 2_000 },
  { slotNumber: 6, coins: 3_000 },
  { slotNumber: 7, coins: 5_000 },
  { slotNumber: 8, coins: 8_000 },
  { slotNumber: 9, coins: 12_000 },
  { slotNumber: 10, coins: 20_000 },
] as const;

export interface BffVipBonusRule {
  vipLevel: number;
  extraSlots: number;
}

/** Active VIP milestones that grant free extra BFF slots automatically (inactive when slotUnlockEnabled is false). */
export const BFF_VIP_BONUS_RULES: readonly BffVipBonusRule[] = [
  { vipLevel: 3, extraSlots: 1 },
  { vipLevel: 6, extraSlots: 1 },
  { vipLevel: 9, extraSlots: 1 },
  { vipLevel: 12, extraSlots: 1 },
] as const;

export function computeVipBonusBffSlots(vipActive: boolean, effectiveVipLevel: number): number {
  if (!SLOT_UNLOCK_ENABLED) return 0;
  if (!vipActive || effectiveVipLevel <= 0) return 0;
  let bonus = 0;
  for (const rule of BFF_VIP_BONUS_RULES) {
    if (effectiveVipLevel >= rule.vipLevel) {
      bonus += rule.extraSlots;
    }
  }
  return bonus;
}

export function getNextVipBonusBffRule(
  vipActive: boolean,
  effectiveVipLevel: number
): BffVipBonusRule | null {
  if (!SLOT_UNLOCK_ENABLED) return null;
  const lvl = vipActive ? effectiveVipLevel : 0;
  return BFF_VIP_BONUS_RULES.find((r) => lvl < r.vipLevel) || null;
}

export function getBffSlotCoinPrice(slotNumber: number): number | null {
  if (!SLOT_UNLOCK_ENABLED) return null;
  const found = BFF_PAID_SLOT_PRICES.find((r) => r.slotNumber === slotNumber);
  return found ? found.coins : null;
}

export function getNextBffPaidSlotRule(currentTotalUnlocked: number): BffPaidSlotPriceRule | null {
  if (!SLOT_UNLOCK_ENABLED) return null;
  const nextSlot = Math.max(BFF_FREE_SLOTS + 1, Math.floor(currentTotalUnlocked) + 1);
  if (nextSlot > BFF_MAX_SLOTS) return null;
  const coins = getBffSlotCoinPrice(nextSlot);
  if (coins === null) return null;
  return { slotNumber: nextSlot, coins };
}

export function computeTotalUnlockedBffSlots(params: {
  purchasedSlots?: number | null;
  vipActive: boolean;
  effectiveVipLevel: number;
}): number {
  if (!SLOT_UNLOCK_ENABLED) {
    return Math.min(BFF_MAX_SLOTS, Math.max(BFF_FREE_SLOTS, BFF_MAX_SLOTS));
  }
  const purchased = Math.max(
    0,
    Math.min(BFF_MAX_SLOTS - BFF_FREE_SLOTS, Math.floor(Number(params.purchasedSlots || 0)))
  );
  const vipBonus = computeVipBonusBffSlots(params.vipActive, params.effectiveVipLevel);
  return Math.min(BFF_MAX_SLOTS, BFF_FREE_SLOTS + purchased + vipBonus);
}

export function normalizeBffUnlockedSlots(raw?: number | null): number {
  if (!SLOT_UNLOCK_ENABLED) return BFF_MAX_SLOTS;
  const n = Math.floor(Number(raw ?? BFF_FREE_SLOTS));
  if (!Number.isFinite(n)) return BFF_FREE_SLOTS;
  return Math.max(BFF_FREE_SLOTS, Math.min(BFF_MAX_SLOTS, n));
}

export interface BffTagMeta {
  id: CanonicalTagId;
  label: string;
  shortDesc: string;
  /** Faceted crystal card background gradient */
  cardGradient: string;
  /** Secondary facet highlight overlay */
  facetOverlay: string;
  /** Top colored ribbon gradient */
  ribbonGradient: string;
  /** Card border color (levels 1-5) */
  borderColor: string;
  /** Accent glow color */
  glowColor: string;
  /** Sparkle tint */
  sparkleColor: string;
}

/**
 * Faceted gradient palettes by tag:
 * - Buddy & Bro: blue
 * - Bestie & Sis: pink
 * - Friend: aqua
 * - Confident: violet
 * - Master: purple
 * - Healer: green
 */
export const BFF_TAG_PALETTE: Record<CanonicalTagId, BffTagMeta> = {
  buddy: {
    id: 'buddy',
    label: 'Buddy',
    shortDesc: 'Everyday lounge partner',
    cardGradient: 'linear-gradient(155deg, #60A5FA 0%, #2563EB 50%, #172E7A 100%)',
    facetOverlay: 'linear-gradient(125deg, rgba(255,255,255,0.34) 0%, rgba(255,255,255,0) 45%, rgba(147,197,253,0.24) 100%)',
    ribbonGradient: 'linear-gradient(90deg, #60A5FA 0%, #2563EB 100%)',
    borderColor: 'rgba(147, 197, 253, 0.78)',
    glowColor: 'rgba(59, 130, 246, 0.58)',
    sparkleColor: '#EFF6FF',
  },
  bro: {
    id: 'bro',
    label: 'Bro',
    shortDesc: 'Brother in arms',
    cardGradient: 'linear-gradient(155deg, #3B82F6 0%, #1D4ED8 50%, #1E296B 100%)',
    facetOverlay: 'linear-gradient(125deg, rgba(255,255,255,0.32) 0%, rgba(255,255,255,0) 46%, rgba(191,219,254,0.22) 100%)',
    ribbonGradient: 'linear-gradient(90deg, #38BDF8 0%, #1D4ED8 100%)',
    borderColor: 'rgba(125, 211, 252, 0.76)',
    glowColor: 'rgba(37, 99, 235, 0.6)',
    sparkleColor: '#E0F2FE',
  },
  bestie: {
    id: 'bestie',
    label: 'Bestie',
    shortDesc: 'Unbreakable best friends',
    cardGradient: 'linear-gradient(155deg, #FF75B5 0%, #EC4899 50%, #831843 100%)',
    facetOverlay: 'linear-gradient(125deg, rgba(255,255,255,0.34) 0%, rgba(255,255,255,0) 44%, rgba(255,182,217,0.24) 100%)',
    ribbonGradient: 'linear-gradient(90deg, #FF8DC7 0%, #EC4899 100%)',
    borderColor: 'rgba(255, 166, 214, 0.78)',
    glowColor: 'rgba(236, 72, 153, 0.58)',
    sparkleColor: '#FFE4F1',
  },
  sis: {
    id: 'sis',
    label: 'Sis',
    shortDesc: 'Chosen sisterhood',
    cardGradient: 'linear-gradient(155deg, #F472B6 0%, #DB2777 50%, #7A1645 100%)',
    facetOverlay: 'linear-gradient(125deg, rgba(255,255,255,0.32) 0%, rgba(255,255,255,0) 46%, rgba(251,207,232,0.24) 100%)',
    ribbonGradient: 'linear-gradient(90deg, #F9A8D4 0%, #DB2777 100%)',
    borderColor: 'rgba(249, 168, 212, 0.78)',
    glowColor: 'rgba(219, 39, 119, 0.58)',
    sparkleColor: '#FCE7F3',
  },
  friend: {
    id: 'friend',
    label: 'Friend',
    shortDesc: 'Trusted aqua friend',
    cardGradient: 'linear-gradient(155deg, #5EEAD4 0%, #06B6D4 48%, #0E5A6D 100%)',
    facetOverlay: 'linear-gradient(125deg, rgba(255,255,255,0.36) 0%, rgba(255,255,255,0) 45%, rgba(153,246,228,0.26) 100%)',
    ribbonGradient: 'linear-gradient(90deg, #5EEAD4 0%, #0891B2 100%)',
    borderColor: 'rgba(153, 246, 228, 0.8)',
    glowColor: 'rgba(6, 182, 212, 0.6)',
    sparkleColor: '#ECFEFF',
  },
  confident: {
    id: 'confident',
    label: 'Confidant',
    shortDesc: 'Secret keeper & ally',
    cardGradient: 'linear-gradient(155deg, #A78BFA 0%, #7C3AED 50%, #3B167A 100%)',
    facetOverlay: 'linear-gradient(125deg, rgba(255,255,255,0.32) 0%, rgba(255,255,255,0) 45%, rgba(221,214,254,0.24) 100%)',
    ribbonGradient: 'linear-gradient(90deg, #C4B5FD 0%, #7C3AED 100%)',
    borderColor: 'rgba(196, 181, 253, 0.78)',
    glowColor: 'rgba(124, 58, 237, 0.6)',
    sparkleColor: '#F5F3FF',
  },
  master: {
    id: 'master',
    label: 'Master',
    shortDesc: 'Mentor & guide',
    cardGradient: 'linear-gradient(155deg, #D8B4FE 0%, #9333EA 48%, #4A1172 100%)',
    facetOverlay: 'linear-gradient(125deg, rgba(255,255,255,0.32) 0%, rgba(255,255,255,0) 45%, rgba(243,232,255,0.24) 100%)',
    ribbonGradient: 'linear-gradient(90deg, #E879F9 0%, #9333EA 100%)',
    borderColor: 'rgba(232, 121, 249, 0.78)',
    glowColor: 'rgba(147, 51, 234, 0.62)',
    sparkleColor: '#FAF5FF',
  },
  healer: {
    id: 'healer',
    label: 'Healer',
    shortDesc: 'Warm comfort & calm',
    cardGradient: 'linear-gradient(155deg, #4ADE80 0%, #10B981 48%, #065F46 100%)',
    facetOverlay: 'linear-gradient(125deg, rgba(255,255,255,0.32) 0%, rgba(255,255,255,0) 46%, rgba(167,243,208,0.24) 100%)',
    ribbonGradient: 'linear-gradient(90deg, #6EE7B7 0%, #059669 100%)',
    borderColor: 'rgba(110, 231, 183, 0.78)',
    glowColor: 'rgba(16, 185, 129, 0.58)',
    sparkleColor: '#ECFDF5',
  },
};

export const BFF_CP_PALETTE = {
  id: 'cp',
  label: 'CP',
  cardGradient: 'linear-gradient(155deg, #FF6BAA 0%, #E11D62 48%, #701038 100%)',
  facetOverlay: 'linear-gradient(125deg, rgba(255,255,255,0.38) 0%, rgba(255,255,255,0) 44%, rgba(255,204,229,0.28) 100%)',
  ribbonGradient: 'linear-gradient(90deg, #FF99C8 0%, #F43F5E 100%)',
  borderColor: 'rgba(255, 179, 217, 0.85)',
  glowColor: 'rgba(255, 107, 170, 0.68)',
  sparkleColor: '#FFF0F6',
};

export const ORDERED_BFF_TAGS: BffTagMeta[] = CANONICAL_TAG_IDS.map((id) => BFF_TAG_PALETTE[id]);

export function getBffTagPalette(tagId?: string | null): BffTagMeta {
  const key = String(tagId || '')
    .trim()
    .toLowerCase()
    .replace(/^rel_/, '')
    .replace(/^tag_/, '');
  const mapped = (key === 'siblings' ? 'sis' : key === 'confidant' ? 'confident' : key) as CanonicalTagId;
  return BFF_TAG_PALETTE[mapped] || BFF_TAG_PALETTE.bestie;
}
