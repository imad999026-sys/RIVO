export type CollectibleBadgeCategory = 'ACHIEVEMENT' | 'GROWTH' | 'GAME';
export type CollectibleBadgeTierNumber = 1 | 2 | 3;

export type CollectibleBadgeIconKey =
  | 'mic'
  | 'flame'
  | 'gift'
  | 'star'
  | 'users'
  | 'camera'
  | 'trending'
  | 'sparkles'
  | 'heart'
  | 'shield'
  | 'radio'
  | 'ludo'
  | 'carrom'
  | 'pool'
  | 'chess'
  | 'quiz'
  | 'angler'
  | 'racer'
  | 'detective'
  | 'event';

export type CollectibleBadgeMetricKey =
  | 'voiceActiveDays'
  | 'loginDays'
  | 'giftCoinsSent'
  | 'giftsReceived'
  | 'friendsCount'
  | 'momentsPosted'
  | 'userLevel'
  | 'charmPoints'
  | 'cpLevel'
  | 'familyContribution'
  | 'ownRoomLevel'
  | 'gameWins';

export interface CollectibleBadgeTierDef {
  tier: CollectibleBadgeTierNumber;
  label: 'Bronze' | 'Silver' | 'Gold';
  target: number;
  rewardCoins: number;
  points: number;
  description: string;
}

export interface CollectibleBadgeDef {
  id: string;
  name: string;
  category: CollectibleBadgeCategory;
  section: string;
  metric: CollectibleBadgeMetricKey;
  unitLabel: string;
  iconKey: CollectibleBadgeIconKey;
  accentHex: string;
  gameIds?: string[];
  tiers: [CollectibleBadgeTierDef, CollectibleBadgeTierDef, CollectibleBadgeTierDef];
}

export const COLLECTIBLE_BADGE_TIER_REWARDS: Record<
  CollectibleBadgeTierNumber,
  { label: 'Bronze' | 'Silver' | 'Gold'; rewardCoins: number; points: number }
> = {
  1: { label: 'Bronze', rewardCoins: 20, points: 10 },
  2: { label: 'Silver', rewardCoins: 50, points: 25 },
  3: { label: 'Gold', rewardCoins: 100, points: 50 },
};

export const EVENT_BADGE_POINTS = 50;

export const COLLECTIBLE_BADGE_CATEGORIES: {
  id: CollectibleBadgeCategory;
  label: string;
}[] = [
  { id: 'ACHIEVEMENT', label: 'Achievement' },
  { id: 'GROWTH', label: 'Growth' },
  { id: 'GAME', label: 'Game' },
];

function formatCompactCount(n: number): string {
  if (n >= 1_000_000 && n % 1_000_000 === 0) return `${n / 1_000_000}M`;
  if (n >= 1_000 && n % 1_000 === 0 && n >= 10_000) return `${n / 1_000}K`;
  return n.toLocaleString('en-US');
}

function makeThreeTiers(
  targets: [number, number, number],
  describe: (target: number, formatted: string) => string
): [CollectibleBadgeTierDef, CollectibleBadgeTierDef, CollectibleBadgeTierDef] {
  return [1, 2, 3].map((tierNum, idx) => {
    const tier = tierNum as CollectibleBadgeTierNumber;
    const target = targets[idx];
    const meta = COLLECTIBLE_BADGE_TIER_REWARDS[tier];
    return {
      tier,
      label: meta.label,
      target,
      rewardCoins: meta.rewardCoins,
      points: meta.points,
      description: describe(target, formatCompactCount(target)),
    };
  }) as [CollectibleBadgeTierDef, CollectibleBadgeTierDef, CollectibleBadgeTierDef];
}

export const COLLECTIBLE_BADGES_CATALOG: CollectibleBadgeDef[] = [
  // =========================================================================
  // ACHIEVEMENT
  // =========================================================================
  {
    id: 'voice_regular',
    name: 'Voice Regular',
    category: 'ACHIEVEMENT',
    section: 'Voice',
    metric: 'voiceActiveDays',
    unitLabel: 'days',
    iconKey: 'mic',
    accentHex: '#38B6FF',
    tiers: makeThreeTiers([30, 100, 365], (t) => `Active in voice rooms for ${t} days`),
  },
  {
    id: 'die_hard_fan',
    name: 'Die-Hard Fan',
    category: 'ACHIEVEMENT',
    section: 'Voice',
    metric: 'loginDays',
    unitLabel: 'days',
    iconKey: 'flame',
    accentHex: '#FF7A45',
    tiers: makeThreeTiers([30, 90, 365], (t) => `Logged into RIVO for ${t} days`),
  },
  {
    id: 'gift_giver',
    name: 'Gift Giver',
    category: 'ACHIEVEMENT',
    section: 'Gift',
    metric: 'giftCoinsSent',
    unitLabel: 'coins',
    iconKey: 'gift',
    accentHex: '#F5C451',
    tiers: makeThreeTiers(
      [5_000, 50_000, 500_000],
      (_t, fmt) => `Sent ${fmt} coins worth of gifts`
    ),
  },
  {
    id: 'gift_star',
    name: 'Gift Star',
    category: 'ACHIEVEMENT',
    section: 'Gift',
    metric: 'giftsReceived',
    unitLabel: 'gifts',
    iconKey: 'star',
    accentHex: '#FF6BAA',
    tiers: makeThreeTiers(
      [50, 500, 5_000],
      (_t, fmt) => `Received ${fmt} gifts from the community`
    ),
  },
  {
    id: 'social_butterfly',
    name: 'Social Butterfly',
    category: 'ACHIEVEMENT',
    section: 'Social',
    metric: 'friendsCount',
    unitLabel: 'friends',
    iconKey: 'users',
    accentHex: '#2DD4BF',
    tiers: makeThreeTiers([10, 50, 200], (t) => `Connected with ${t} friends on RIVO`),
  },
  {
    id: 'moment_maker',
    name: 'Moment Maker',
    category: 'ACHIEVEMENT',
    section: 'Social',
    metric: 'momentsPosted',
    unitLabel: 'moments',
    iconKey: 'camera',
    accentHex: '#A78BFA',
    tiers: makeThreeTiers([5, 30, 100], (t) => `Published ${t} moments to share your world`),
  },

  // =========================================================================
  // GROWTH
  // =========================================================================
  {
    id: 'level_climber',
    name: 'Level Climber',
    category: 'GROWTH',
    section: 'Progression',
    metric: 'userLevel',
    unitLabel: 'levels',
    iconKey: 'trending',
    accentHex: '#38B6FF',
    tiers: makeThreeTiers([10, 30, 60], (t) => `Reached RIVO User Level ${t}`),
  },
  {
    id: 'charm_collector',
    name: 'Charm Collector',
    category: 'GROWTH',
    section: 'Progression',
    metric: 'charmPoints',
    unitLabel: 'charm',
    iconKey: 'sparkles',
    accentHex: '#F472B6',
    tiers: makeThreeTiers(
      [10_000, 100_000, 1_000_000],
      (_t, fmt) => `Collected ${fmt} Charm points`
    ),
  },
  {
    id: 'couple_goals',
    name: 'Couple Goals',
    category: 'GROWTH',
    section: 'Family',
    metric: 'cpLevel',
    unitLabel: 'CP levels',
    iconKey: 'heart',
    accentHex: '#FB7185',
    tiers: makeThreeTiers([3, 6, 9], (t) => `Reached Couple Level ${t} with your partner`),
  },
  {
    id: 'family_hero',
    name: 'Family Hero',
    category: 'GROWTH',
    section: 'Family',
    metric: 'familyContribution',
    unitLabel: 'contribution',
    iconKey: 'shield',
    accentHex: '#34D399',
    tiers: makeThreeTiers(
      [1_000, 10_000, 100_000],
      (_t, fmt) => `Contributed ${fmt} points to your Family`
    ),
  },
  {
    id: 'room_builder',
    name: 'Room Builder',
    category: 'GROWTH',
    section: 'Voice',
    metric: 'ownRoomLevel',
    unitLabel: 'room levels',
    iconKey: 'radio',
    accentHex: '#60A5FA',
    tiers: makeThreeTiers([3, 5, 8], (t) => `Upgraded your own voice room to Level ${t}`),
  },

  // =========================================================================
  // GAME (10 / 50 / 200 wins each)
  // =========================================================================
  {
    id: 'ludo_champion',
    name: 'Ludo Champion',
    category: 'GAME',
    section: 'Board & Table',
    metric: 'gameWins',
    unitLabel: 'wins',
    iconKey: 'ludo',
    accentHex: '#F59E0B',
    gameIds: ['ludo_royale'],
    tiers: makeThreeTiers([10, 50, 200], (t) => `Won ${t} matches in Ludo Royale`),
  },
  {
    id: 'carrom_master',
    name: 'Carrom Master',
    category: 'GAME',
    section: 'Board & Table',
    metric: 'gameWins',
    unitLabel: 'wins',
    iconKey: 'carrom',
    accentHex: '#FB923C',
    gameIds: ['carrom_adda', 'carrom'],
    tiers: makeThreeTiers([10, 50, 200], (t) => `Won ${t} matches in Carrom`),
  },
  {
    id: 'pool_shark',
    name: 'Pool Shark',
    category: 'GAME',
    section: 'Board & Table',
    metric: 'gameWins',
    unitLabel: 'wins',
    iconKey: 'pool',
    accentHex: '#10B981',
    gameIds: ['pool_8ball', 'pool'],
    tiers: makeThreeTiers([10, 50, 200], (t) => `Won ${t} matches in 8 Ball Pool`),
  },
  {
    id: 'chess_strategist',
    name: 'Chess Strategist',
    category: 'GAME',
    section: 'Board & Table',
    metric: 'gameWins',
    unitLabel: 'wins',
    iconKey: 'chess',
    accentHex: '#94A3B8',
    gameIds: ['chess_duel'],
    tiers: makeThreeTiers([10, 50, 200], (t) => `Won ${t} matches in Chess Duel`),
  },
  {
    id: 'quiz_master',
    name: 'Quiz Master',
    category: 'GAME',
    section: 'Arcade & Party',
    metric: 'gameWins',
    unitLabel: 'wins',
    iconKey: 'quiz',
    accentHex: '#818CF8',
    gameIds: ['quiz_battle', 'battle_quiz'],
    tiers: makeThreeTiers([10, 50, 200], (t) => `Won ${t} matches in Quiz Battle`),
  },
  {
    id: 'lucky_angler',
    name: 'Lucky Angler',
    category: 'GAME',
    section: 'Arcade & Party',
    metric: 'gameWins',
    unitLabel: 'wins',
    iconKey: 'angler',
    accentHex: '#22D3EE',
    gameIds: ['lucky_fishing', 'lucky_catch'],
    tiers: makeThreeTiers([10, 50, 200], (t) => `Won ${t} rounds in Lucky Fishing`),
  },
  {
    id: 'speed_racer',
    name: 'Speed Racer',
    category: 'GAME',
    section: 'Arcade & Party',
    metric: 'gameWins',
    unitLabel: 'wins',
    iconKey: 'racer',
    accentHex: '#F43F5E',
    gameIds: ['kart_smash'],
    tiers: makeThreeTiers([10, 50, 200], (t) => `Won ${t} races in Kart Smash`),
  },
  {
    id: 'space_detective',
    name: 'Space Detective',
    category: 'GAME',
    section: 'Arcade & Party',
    metric: 'gameWins',
    unitLabel: 'wins',
    iconKey: 'detective',
    accentHex: '#C084FC',
    gameIds: ['space_traitor', 'space_mafia', 'spy'],
    tiers: makeThreeTiers([10, 50, 200], (t) => `Won ${t} matches in Space Traitor`),
  },
];

export const COLLECTIBLE_BADGES_BY_ID: Record<string, CollectibleBadgeDef> =
  Object.fromEntries(COLLECTIBLE_BADGES_CATALOG.map((b) => [b.id, b]));

/**
 * Primary asset path convention: /assets/badges/{id}_{tier}.webp (transparent).
 * Components gracefully fall back to a polished procedural metallic hexagonal medal if missing.
 */
export function getCollectibleBadgeAssetUrl(
  badgeId: string,
  tier: CollectibleBadgeTierNumber | 3 = 1
): string {
  const safeId = String(badgeId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  const safeTier = tier === 3 ? 3 : tier === 2 ? 2 : 1;
  return `/assets/badges/${safeId}_${safeTier}.webp`;
}
