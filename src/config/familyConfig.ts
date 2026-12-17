/**
 * RIVO Family System Configuration (Single Source of Truth — Client & Server Safe)
 *
 * Rules:
 * - RIVO Coins is the only currency.
 * - Free rewards stay strictly within 10..100 RIVO Coins per claim (deterministic, zero gacha/randomness).
 * - Daily tasks & chests reset at 00:00 IST; weekly family ranking resets Monday 00:00 IST.
 */

export type FamilyJoinMode = 'OPEN' | 'APPROVAL' | 'CHARM';
export type FamilyRole = 'OWNER' | 'ADMIN' | 'MEMBER';
export type FamilyTaskId =
  | 'send_family_gift'
  | 'chat_family_group'
  | 'voice_family_room'
  | 'play_family_game'
  | 'donate_family'
  | 'invite_friend';

export interface FamilyLevelConfig {
  level: number;
  minCumulativeActiveness: number;
  memberLimit: number;
  maxAdmins: number;
  tagBg: string;
  tagBorder: string;
  tagText: string;
  bannerFrameClass: string;
  bannerFrameName: string;
  perkSummary: string;
}

export interface FamilyDailyTaskConfig {
  id: FamilyTaskId;
  title: string;
  description: string;
  activenessPoints: number;
  memberXp: number;
  goAction: 'CHAT_GIFT' | 'CHAT' | 'VOICE_ROOM' | 'GAMES' | 'DONATE' | 'INVITE';
}

export interface FamilyDailyChestConfig {
  id: string;
  label: string;
  requiredActiveness: number;
  rewardCoins: number; // Strictly 10..100 coins
}

export interface FamilyEmblemPreset {
  id: string;
  name: string;
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
  shape: 'shield' | 'crest' | 'hex' | 'diamond';
  symbol:
    | 'crown'
    | 'phoenix'
    | 'dragon'
    | 'wolf'
    | 'lion'
    | 'star'
    | 'bolt'
    | 'lotus'
    | 'moon'
    | 'sun'
    | 'eagle'
    | 'sword'
    | 'trident'
    | 'falcon'
    | 'stag'
    | 'rose'
    | 'owl'
    | 'bear'
    | 'tiger'
    | 'butterfly'
    | 'anchor'
    | 'griffin'
    | 'compass'
    | 'prism';
}

export const FAMILY_CONFIG = {
  creationFeeCoins: 5_000,
  minCreateUserLevel: 10,
  nameMinLength: 3,
  nameMaxLength: 16,
  sloganMaxLength: 80,
  introMaxLength: 300,
  announcementMaxLength: 280,
  profileTagMaxLength: 12,
  nameChangeCooldownDays: 30,
  leaveRejoinCooldownHours: 24,
  maxPendingApplicationsPerUser: 3,
  maxAdminsHardCap: 4,
  donationPresets: [100, 500, 1_000] as const,
  minCustomDonationCoins: 10,
  maxCustomDonationCoins: 1_000_000,
  /** Activeness awarded per 100 donated coins (minimum 10 activeness per donation) */
  activenessPer100DonatedCoins: 20,
  /** Weekly top-3 family ranking member rewards (Monday 00:00 IST), strictly 10..100 coins */
  weeklyTop3MemberRewards: {
    1: 100,
    2: 60,
    3: 30,
  } as Record<1 | 2 | 3, number>,
} as const;

export const FAMILY_LEVELS: FamilyLevelConfig[] = [
  {
    level: 1,
    minCumulativeActiveness: 0,
    memberLimit: 30,
    maxAdmins: 2,
    tagBg: 'linear-gradient(135deg, #2563EB 0%, #1D4ED8 100%)',
    tagBorder: 'rgba(147, 197, 253, 0.45)',
    tagText: '#EFF6FF',
    bannerFrameClass: 'border-[#38B6FF]/35',
    bannerFrameName: 'Sapphire Rim',
    perkSummary: '30 members · 2 Admins · Sapphire Tag',
  },
  {
    level: 2,
    minCumulativeActiveness: 1_500,
    memberLimit: 40,
    maxAdmins: 2,
    tagBg: 'linear-gradient(135deg, #0284C7 0%, #0E7490 100%)',
    tagBorder: 'rgba(103, 232, 249, 0.5)',
    tagText: '#ECFEFF',
    bannerFrameClass: 'border-cyan-400/45',
    bannerFrameName: 'Glacier Crest',
    perkSummary: '40 members · Cyan Tag · Glacier Frame',
  },
  {
    level: 3,
    minCumulativeActiveness: 4_500,
    memberLimit: 50,
    maxAdmins: 3,
    tagBg: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
    tagBorder: 'rgba(110, 231, 183, 0.5)',
    tagText: '#ECFDF5',
    bannerFrameClass: 'border-emerald-400/45',
    bannerFrameName: 'Emerald Crest',
    perkSummary: '50 members · +1 Admin (3) · Emerald Tag',
  },
  {
    level: 4,
    minCumulativeActiveness: 10_000,
    memberLimit: 70,
    maxAdmins: 3,
    tagBg: 'linear-gradient(135deg, #4F46E5 0%, #6D28D9 100%)',
    tagBorder: 'rgba(196, 181, 253, 0.5)',
    tagText: '#F5F3FF',
    bannerFrameClass: 'border-violet-400/50',
    bannerFrameName: 'Amethyst Frame',
    perkSummary: '70 members · Amethyst Tag · Banner Frame',
  },
  {
    level: 5,
    minCumulativeActiveness: 20_000,
    memberLimit: 100,
    maxAdmins: 3,
    tagBg: 'linear-gradient(135deg, #9333EA 0%, #DB2777 100%)',
    tagBorder: 'rgba(244, 114, 182, 0.55)',
    tagText: '#FDF2F8',
    bannerFrameClass: 'border-pink-400/55',
    bannerFrameName: 'Rose Aurora',
    perkSummary: '100 members · Rose Aurora Tag & Frame',
  },
  {
    level: 6,
    minCumulativeActiveness: 38_000,
    memberLimit: 130,
    maxAdmins: 4,
    tagBg: 'linear-gradient(135deg, #DC2626 0%, #B91C1C 100%)',
    tagBorder: 'rgba(252, 165, 165, 0.55)',
    tagText: '#FEF2F2',
    bannerFrameClass: 'border-rose-400/55',
    bannerFrameName: 'Crimson Valor',
    perkSummary: '130 members · +1 Admin (4) · Crimson Tag',
  },
  {
    level: 7,
    minCumulativeActiveness: 65_000,
    memberLimit: 160,
    maxAdmins: 4,
    tagBg: 'linear-gradient(135deg, #EA580C 0%, #D97706 100%)',
    tagBorder: 'rgba(253, 186, 116, 0.6)',
    tagText: '#FFF7ED',
    bannerFrameClass: 'border-orange-400/60',
    bannerFrameName: 'Solar Flare',
    perkSummary: '160 members · Solar Amber Tag & Frame',
  },
  {
    level: 8,
    minCumulativeActiveness: 110_000,
    memberLimit: 200,
    maxAdmins: 4,
    tagBg: 'linear-gradient(135deg, #CA8A04 0%, #A16207 100%)',
    tagBorder: 'rgba(253, 224, 71, 0.65)',
    tagText: '#FEFCE8',
    bannerFrameClass: 'border-amber-300/65',
    bannerFrameName: 'Gilded Crown',
    perkSummary: '200 members · Gilded Gold Tag & Frame',
  },
  {
    level: 9,
    minCumulativeActiveness: 180_000,
    memberLimit: 250,
    maxAdmins: 4,
    tagBg: 'linear-gradient(135deg, #0F172A 0%, #312E81 50%, #7C3AED 100%)',
    tagBorder: 'rgba(167, 139, 250, 0.7)',
    tagText: '#F5F3FF',
    bannerFrameClass: 'border-indigo-300/70',
    bannerFrameName: 'Obsidian Sovereign',
    perkSummary: '250 members · Sovereign Prism Tag & Frame',
  },
  {
    level: 10,
    minCumulativeActiveness: 300_000,
    memberLimit: 300,
    maxAdmins: 4,
    tagBg: 'linear-gradient(135deg, #B45309 0%, #F59E0B 45%, #FDE047 100%)',
    tagBorder: 'rgba(254, 240, 138, 0.85)',
    tagText: '#1A1204',
    bannerFrameClass: 'border-[#F5C451]/80',
    bannerFrameName: 'Imperial Halo',
    perkSummary: '300 members · Imperial Gold Tag & Frame',
  },
];

export type FamilyTagTier = 1 | 2 | 3 | 4 | 5;

export interface FamilyTagTierConfig {
  tier: FamilyTagTier;
  key: 'bronze' | 'silver' | 'gold' | 'diamond' | 'royal';
  name: string;
  minFamilyLevel: number;
  accentColor: string;
  secondaryColor: string;
  glowColor: string;
  textGradient: string;
  description: string;
}

export const FAMILY_TAG_TIERS: FamilyTagTierConfig[] = [
  {
    tier: 1,
    key: 'bronze',
    name: 'Bronze',
    minFamilyLevel: 1,
    accentColor: '#E59A54',
    secondaryColor: '#9A5B25',
    glowColor: 'rgba(229, 154, 84, 0.35)',
    textGradient: 'linear-gradient(135deg, #F6C18B 0%, #D98743 55%, #F2B579 100%)',
    description: 'Warm bronze crest · Unlocks at Family Lv.1',
  },
  {
    tier: 2,
    key: 'silver',
    name: 'Silver',
    minFamilyLevel: 5,
    accentColor: '#E2E8F0',
    secondaryColor: '#94A3B8',
    glowColor: 'rgba(226, 232, 240, 0.38)',
    textGradient: 'linear-gradient(135deg, #FFFFFF 0%, #CBD5E1 52%, #F1F5F9 100%)',
    description: 'Lustrous silver wings · Unlocks at Family Lv.5',
  },
  {
    tier: 3,
    key: 'gold',
    name: 'Gold',
    minFamilyLevel: 10,
    accentColor: '#FDE047',
    secondaryColor: '#D97706',
    glowColor: 'rgba(250, 204, 21, 0.44)',
    textGradient: 'linear-gradient(135deg, #FEF08A 0%, #F59E0B 55%, #FDE047 100%)',
    description: 'Imperial gold laurel · Unlocks at Family Lv.10',
  },
  {
    tier: 4,
    key: 'diamond',
    name: 'Diamond',
    minFamilyLevel: 20,
    accentColor: '#67E8F9',
    secondaryColor: '#0284C7',
    glowColor: 'rgba(103, 232, 249, 0.48)',
    textGradient: 'linear-gradient(135deg, #E0F2FE 0%, #67E8F9 50%, #38BDF8 100%)',
    description: 'Prismatic diamond crest · Unlocks at Family Lv.20',
  },
  {
    tier: 5,
    key: 'royal',
    name: 'Royal',
    minFamilyLevel: 30,
    accentColor: '#FDE047',
    secondaryColor: '#C084FC',
    glowColor: 'rgba(192, 132, 252, 0.52)',
    textGradient: 'linear-gradient(135deg, #FEF08A 0%, #F472B6 48%, #C084FC 100%)',
    description: 'Sovereign royal crown · Unlocks at Family Lv.30',
  },
];

export function getFamilyTagTierConfig(tier: number): FamilyTagTierConfig {
  const clamped = Math.max(1, Math.min(5, Math.floor(Number(tier) || 1))) as FamilyTagTier;
  return FAMILY_TAG_TIERS[clamped - 1] || FAMILY_TAG_TIERS[0];
}

export function getHighestUnlockedFamilyTagTier(familyLevel: number): FamilyTagTier {
  const lvl = Math.max(1, Math.floor(Number(familyLevel) || 1));
  let highest: FamilyTagTier = 1;
  for (const cfg of FAMILY_TAG_TIERS) {
    if (lvl >= cfg.minFamilyLevel) highest = cfg.tier;
  }
  return highest;
}

export function getUnlockedFamilyTagTiers(familyLevel: number): FamilyTagTierConfig[] {
  const lvl = Math.max(1, Math.floor(Number(familyLevel) || 1));
  return FAMILY_TAG_TIERS.filter((cfg) => lvl >= cfg.minFamilyLevel);
}

export function resolveEffectiveFamilyTagTier(
  familyLevel: number,
  selectedTier?: number | null
): FamilyTagTier {
  const highest = getHighestUnlockedFamilyTagTier(familyLevel);
  if (typeof selectedTier === 'number' && Number.isFinite(selectedTier)) {
    const normalized = Math.max(1, Math.min(5, Math.floor(selectedTier))) as FamilyTagTier;
    if (normalized <= highest) return normalized;
  }
  return highest;
}

function getActivenessThresholdForHighLevel(level: number): number {
  if (level <= 10) {
    return (FAMILY_LEVELS[Math.max(1, level) - 1] || FAMILY_LEVELS[0]).minCumulativeActiveness;
  }
  let total = FAMILY_LEVELS[9].minCumulativeActiveness; // 300,000 at Lv.10
  for (let lv = 11; lv <= level; lv++) {
    total += 150_000 + (lv - 11) * 50_000;
  }
  return total;
}

export function getFamilyLevelConfig(level: number): FamilyLevelConfig {
  const safeLevel = Math.max(1, Math.floor(Number(level) || 1));
  if (safeLevel <= FAMILY_LEVELS.length) {
    return FAMILY_LEVELS[safeLevel - 1] || FAMILY_LEVELS[0];
  }
  const minCumulativeActiveness = getActivenessThresholdForHighLevel(safeLevel);
  const memberLimit = 300 + (safeLevel - 10) * 20;
  if (safeLevel >= 30) {
    return {
      level: safeLevel,
      minCumulativeActiveness,
      memberLimit,
      maxAdmins: 4,
      tagBg: 'linear-gradient(135deg, #581C87 0%, #DB2777 50%, #F59E0B 100%)',
      tagBorder: 'rgba(253, 224, 71, 0.85)',
      tagText: '#FEF9C3',
      bannerFrameClass: 'border-[#F5C451]/90',
      bannerFrameName: 'Royal Crown Halo',
      perkSummary: `${memberLimit} members · Royal Tag Tier (Lv.30+)`,
    };
  }
  if (safeLevel >= 20) {
    return {
      level: safeLevel,
      minCumulativeActiveness,
      memberLimit,
      maxAdmins: 4,
      tagBg: 'linear-gradient(135deg, #0E7490 0%, #0284C7 55%, #38BDF8 100%)',
      tagBorder: 'rgba(103, 232, 249, 0.85)',
      tagText: '#ECFEFF',
      bannerFrameClass: 'border-cyan-300/80',
      bannerFrameName: 'Diamond Sovereign',
      perkSummary: `${memberLimit} members · Diamond Tag Tier (Lv.20+)`,
    };
  }
  return {
    level: safeLevel,
    minCumulativeActiveness,
    memberLimit,
    maxAdmins: 4,
    tagBg: 'linear-gradient(135deg, #B45309 0%, #F59E0B 45%, #FDE047 100%)',
    tagBorder: 'rgba(254, 240, 138, 0.85)',
    tagText: '#1A1204',
    bannerFrameClass: 'border-[#F5C451]/80',
    bannerFrameName: 'Imperial Halo',
    perkSummary: `${memberLimit} members · Gold Tag Tier`,
  };
}

export function resolveFamilyLevelFromActiveness(cumulativeActiveness: number): {
  level: number;
  currentConfig: FamilyLevelConfig;
  nextConfig: FamilyLevelConfig | null;
  progressPercent: number;
  activenessToNext: number;
} {
  const safeAct = Math.max(0, Math.floor(Number(cumulativeActiveness) || 0));
  let level = 1;
  for (const cfg of FAMILY_LEVELS) {
    if (safeAct >= cfg.minCumulativeActiveness) {
      level = cfg.level;
    } else {
      break;
    }
  }
  if (level >= 10) {
    let nextThreshold = getActivenessThresholdForHighLevel(level + 1);
    while (safeAct >= nextThreshold && level < 999) {
      level += 1;
      nextThreshold = getActivenessThresholdForHighLevel(level + 1);
    }
  }
  const current = getFamilyLevelConfig(level);
  const next = getFamilyLevelConfig(level + 1);
  const span = Math.max(1, next.minCumulativeActiveness - current.minCumulativeActiveness);
  const done = Math.max(0, safeAct - current.minCumulativeActiveness);
  return {
    level: current.level,
    currentConfig: current,
    nextConfig: next,
    progressPercent: Math.min(100, Math.round((done / span) * 100)),
    activenessToNext: Math.max(0, next.minCumulativeActiveness - safeAct),
  };
}

export const FAMILY_DAILY_TASKS: FamilyDailyTaskConfig[] = [
  {
    id: 'send_family_gift',
    title: 'Send a gift in the family group',
    description: 'Send any gift inside your family group chat',
    activenessPoints: 40,
    memberXp: 25,
    goAction: 'CHAT_GIFT',
  },
  {
    id: 'chat_family_group',
    title: 'Chat in the family group',
    description: 'Post a message or emote in the family group chat',
    activenessPoints: 20,
    memberXp: 15,
    goAction: 'CHAT',
  },
  {
    id: 'voice_family_room',
    title: 'Spend 10 minutes in a family room',
    description: 'Hang out for 10 minutes in your family voice room',
    activenessPoints: 60,
    memberXp: 40,
    goAction: 'VOICE_ROOM',
  },
  {
    id: 'play_family_game',
    title: 'Play a game with a family member',
    description: 'Complete a match in Games Centre with a fellow member',
    activenessPoints: 50,
    memberXp: 35,
    goAction: 'GAMES',
  },
  {
    id: 'donate_family',
    title: 'Donate to the family',
    description: 'Contribute RIVO Coins to the Family Treasury',
    activenessPoints: 80,
    memberXp: 50,
    goAction: 'DONATE',
  },
  {
    id: 'invite_friend',
    title: 'Invite a friend',
    description: 'Share your family invite with a friend on RIVO',
    activenessPoints: 50,
    memberXp: 30,
    goAction: 'INVITE',
  },
];

export const FAMILY_DAILY_CHESTS: FamilyDailyChestConfig[] = [
  { id: 'chest_1', label: '100', requiredActiveness: 100, rewardCoins: 15 },
  { id: 'chest_2', label: '250', requiredActiveness: 250, rewardCoins: 30 },
  { id: 'chest_3', label: '500', requiredActiveness: 500, rewardCoins: 55 },
  { id: 'chest_4', label: '1,000', requiredActiveness: 1_000, rewardCoins: 100 },
];

export const FAMILY_EMBLEM_PRESETS: FamilyEmblemPreset[] = [
  { id: 'royal_crown', name: 'Royal Crown', primaryHex: '#F59E0B', secondaryHex: '#92400E', accentHex: '#FEF08A', shape: 'shield', symbol: 'crown' },
  { id: 'phoenix_wing', name: 'Phoenix Wing', primaryHex: '#EF4444', secondaryHex: '#991B1B', accentHex: '#FDE047', shape: 'crest', symbol: 'phoenix' },
  { id: 'jade_dragon', name: 'Jade Dragon', primaryHex: '#10B981', secondaryHex: '#065F46', accentHex: '#A7F3D0', shape: 'hex', symbol: 'dragon' },
  { id: 'azure_wolf', name: 'Azure Wolf', primaryHex: '#3B82F6', secondaryHex: '#1E3A8A', accentHex: '#BAE6FD', shape: 'shield', symbol: 'wolf' },
  { id: 'crimson_lion', name: 'Crimson Lion', primaryHex: '#DC2626', secondaryHex: '#7F1D1D', accentHex: '#FDBA74', shape: 'crest', symbol: 'lion' },
  { id: 'star_shield', name: 'Star Shield', primaryHex: '#6366F1', secondaryHex: '#312E81', accentHex: '#E0E7FF', shape: 'shield', symbol: 'star' },
  { id: 'thunder_bolt', name: 'Thunder Bolt', primaryHex: '#EAB308', secondaryHex: '#713F12', accentHex: '#FEF9C3', shape: 'diamond', symbol: 'bolt' },
  { id: 'lotus_bloom', name: 'Lotus Bloom', primaryHex: '#EC4899', secondaryHex: '#831843', accentHex: '#FBCFE8', shape: 'crest', symbol: 'lotus' },
  { id: 'crescent_moon', name: 'Crescent Moon', primaryHex: '#8B5CF6', secondaryHex: '#4C1D95', accentHex: '#DDD6FE', shape: 'hex', symbol: 'moon' },
  { id: 'solar_crest', name: 'Solar Crest', primaryHex: '#F97316', secondaryHex: '#9A3412', accentHex: '#FED7AA', shape: 'crest', symbol: 'sun' },
  { id: 'emerald_eagle', name: 'Emerald Eagle', primaryHex: '#059669', secondaryHex: '#064E3B', accentHex: '#6EE7B7', shape: 'shield', symbol: 'eagle' },
  { id: 'obsidian_sword', name: 'Obsidian Blade', primaryHex: '#475569', secondaryHex: '#0F172A', accentHex: '#38BDF8', shape: 'diamond', symbol: 'sword' },
  { id: 'sapphire_trident', name: 'Ocean Trident', primaryHex: '#0284C7', secondaryHex: '#0C4A6E', accentHex: '#7DD3FC', shape: 'shield', symbol: 'trident' },
  { id: 'golden_falcon', name: 'Golden Falcon', primaryHex: '#D97706', secondaryHex: '#78350F', accentHex: '#FDE68A', shape: 'hex', symbol: 'falcon' },
  { id: 'aurora_stag', name: 'Aurora Stag', primaryHex: '#14B8A6', secondaryHex: '#115E59', accentHex: '#99F6E4', shape: 'crest', symbol: 'stag' },
  { id: 'ruby_rose', name: 'Ruby Rose', primaryHex: '#E11D48', secondaryHex: '#881337', accentHex: '#FECDD3', shape: 'crest', symbol: 'rose' },
  { id: 'crystal_owl', name: 'Crystal Owl', primaryHex: '#06B6D4', secondaryHex: '#164E63', accentHex: '#CFFAFE', shape: 'hex', symbol: 'owl' },
  { id: 'frost_bear', name: 'Frost Bear', primaryHex: '#38BDF8', secondaryHex: '#1E40AF', accentHex: '#E0F2FE', shape: 'shield', symbol: 'bear' },
  { id: 'amber_tiger', name: 'Amber Tiger', primaryHex: '#EA580C', secondaryHex: '#7C2D12', accentHex: '#FDE047', shape: 'diamond', symbol: 'tiger' },
  { id: 'velvet_butterfly', name: 'Velvet Wings', primaryHex: '#A855F7', secondaryHex: '#581C87', accentHex: '#F3E8FF', shape: 'crest', symbol: 'butterfly' },
  { id: 'cobalt_anchor', name: 'Cobalt Anchor', primaryHex: '#2563EB', secondaryHex: '#172554', accentHex: '#93C5FD', shape: 'shield', symbol: 'anchor' },
  { id: 'imperial_griffin', name: 'Imperial Griffin', primaryHex: '#CA8A04', secondaryHex: '#422006', accentHex: '#FEF08A', shape: 'crest', symbol: 'griffin' },
  { id: 'horizon_compass', name: 'Horizon Compass', primaryHex: '#0D9488', secondaryHex: '#134E4A', accentHex: '#5EEAD4', shape: 'hex', symbol: 'compass' },
  { id: 'prism_diamond', name: 'Prism Diamond', primaryHex: '#C026D3', secondaryHex: '#701A75', accentHex: '#F5D0FE', shape: 'diamond', symbol: 'prism' },
];

export const FAMILY_EMBLEM_BY_ID: Record<string, FamilyEmblemPreset> = Object.fromEntries(
  FAMILY_EMBLEM_PRESETS.map((p) => [p.id, p])
);

export const FAMILY_COUNTRY_TAGS = [
  { code: 'GLOBAL', label: 'Global', flag: '🌐' },
  { code: 'IN', label: 'India', flag: '🇮🇳' },
  { code: 'US', label: 'United States', flag: '🇺🇸' },
  { code: 'GB', label: 'United Kingdom', flag: '🇬🇧' },
  { code: 'AE', label: 'UAE', flag: '🇦🇪' },
  { code: 'SA', label: 'Saudi Arabia', flag: '🇸🇦' },
  { code: 'ID', label: 'Indonesia', flag: '🇮🇩' },
  { code: 'PH', label: 'Philippines', flag: '🇵🇭' },
  { code: 'BR', label: 'Brazil', flag: '🇧🇷' },
  { code: 'DE', label: 'Germany', flag: '🇩🇪' },
  { code: 'FR', label: 'France', flag: '🇫🇷' },
  { code: 'JP', label: 'Japan', flag: '🇯🇵' },
  { code: 'KR', label: 'South Korea', flag: '🇰🇷' },
  { code: 'CA', label: 'Canada', flag: '🇨🇦' },
  { code: 'AU', label: 'Australia', flag: '🇦🇺' },
] as const;

/**
 * Returns the Monday 00:00 IST week key (`YYYY-MM-DD`) for any timestamp.
 * Used for weekly family activeness and Ranking > Family weekly resets.
 */
export function getIstWeekKey(nowMs: number = Date.now()): string {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istDate = new Date(nowMs + istOffsetMs);
  const utcDay = istDate.getUTCDay(); // 0=Sun, 1=Mon, ... 6=Sat
  const diffToMonday = utcDay === 0 ? -6 : 1 - utcDay;
  istDate.setUTCDate(istDate.getUTCDate() + diffToMonday);
  const y = istDate.getUTCFullYear();
  const m = String(istDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(istDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatFamilyProfileTagName(name: string): string {
  const clean = String(name || '').trim();
  if (clean.length <= FAMILY_CONFIG.profileTagMaxLength) return clean;
  return clean.slice(0, FAMILY_CONFIG.profileTagMaxLength);
}
