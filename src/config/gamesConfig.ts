import { GAME_ASSET_MAP, GAME_HERO_ASSET_MAP } from './assetMap';

import { RIVO_ECONOMY_CONFIG } from './economyConfig';

export type PlayTogetherGameId =
  | 'space_traitor'
  | 'ludo_royale'
  | 'carrom_adda'
  | 'pool_8ball'
  | 'chess_duel'
  | 'lucky_fishing'
  | 'kart_smash'
  | 'quiz_battle';

export type HowToPlayIcon =
  | 'dice'
  | 'target'
  | 'users'
  | 'shield'
  | 'trophy'
  | 'clock'
  | 'fish'
  | 'zap'
  | 'crown'
  | 'flag';

export interface HowToPlayStep {
  step: number;
  title: string;
  detail: string;
  icon: HowToPlayIcon;
}

export interface PlayTogetherGameSpec {
  id: PlayTogetherGameId;
  name: string;
  tagline: string;
  description: string;
  minPlayers: number;
  maxPlayers: number;
  playersLabel: string;
  featured?: boolean;
  playable: boolean;
  /** True for board/tabletop games (no characters, player cards only) */
  isBoardGame: boolean;
  /** True ONLY for games that render the shared 3D voxel characters (Space Traitor, Kart Smash, Lucky Fishing, Quiz Battle) */
  showCharacters: boolean;
  /** True when Paid mode splits the prize pool by finishing positions (1st/2nd/3rd); false pays only the winner */
  hasPositions: boolean;
  /** True for board games that support Team A / Team B voice filtering ("Team only") */
  supportsTeams: boolean;
  defaultEntryCoins: number;
  defaultPrizeCoins: number;
  defaultTimeLimitSec: number;
  lobbyInteriorName: string;
  accentFrom: string;
  accentTo: string;
  badgeColor: string;
  category: 'Social Deduction' | 'Board' | 'Table' | 'Strategy' | 'Arcade' | 'Racing' | 'Trivia';
  assetPath: string;
  heroAssetPath?: string;
  howToPlay: HowToPlayStep[];
}

export const GAME_PLATFORM_FEE_RATE = 0.1; // 10% platform fee on Paid Mode prize pools

/** Shared Free vs Paid mode policy (enforced server-side) */
export const GAME_MODE_RULES = {
  free: {
    practiceOnly: true,
    allowBots: false,
    botLabel: 'Real Players',
    allowCoinEntry: false,
    allowCoinRewards: false,
    grantXpAndDailyTasks: true,
  },
  paid: {
    practiceOnly: false,
    allowBots: false,
    platformFeeRate: GAME_PLATFORM_FEE_RATE,
    refundOnCancelOrUnderMin: true,
    grantXpAndDailyTasks: true,
  },
  xpRewards: {
    winnerXp: 25,
    participantXp: 15,
  },
  paidLobbyTimeoutMs: 10 * 60 * 1000, // Auto-cancel and refund paid lobbies stuck below minPlayers
} as const;

/** Paid mode prize pool split ratios by total players (after 10% platform fee) */
export const PAID_PRIZE_SPLIT_RULES = {
  twoPlayers: [1.0] as readonly number[], // 2 players -> 100% to 1st
  threePlayers: [0.7, 0.3] as readonly number[], // 3 players -> 70% / 30%
  fourOrMorePlayers: [0.5, 0.3, 0.2] as readonly number[], // 4+ players -> 50% / 30% / 20%
  winnerOnly: [1.0] as readonly number[], // Games without finishing positions -> 100% to winner
} as const;

export interface PaidPrizePayoutEntry {
  uid: string;
  username: string;
  position: number;
  sharePct: number;
  coins: number;
}

export function getPaidPrizeSplitRatios(playerCount: number, hasPositions: boolean): readonly number[] {
  if (!hasPositions || playerCount <= 2) {
    return PAID_PRIZE_SPLIT_RULES.twoPlayers;
  }
  if (playerCount === 3) {
    return PAID_PRIZE_SPLIT_RULES.threePlayers;
  }
  return PAID_PRIZE_SPLIT_RULES.fourOrMorePlayers;
}

export function calculatePaidPrizeDistribution(params: {
  entryFeeCoins: number;
  paidPlayerCount: number;
  rankedPlayers: { uid: string; username: string }[];
  hasPositions: boolean;
}): {
  totalFees: number;
  platformFee: number;
  prizePool: number;
  payouts: PaidPrizePayoutEntry[];
} {
  const { totalFees, platformFee, winnerPrize: prizePool } = calculateGamePrizePool(
    params.entryFeeCoins,
    params.paidPlayerCount
  );
  if (prizePool <= 0 || params.rankedPlayers.length === 0) {
    return { totalFees, platformFee, prizePool: 0, payouts: [] };
  }
  const ratios = getPaidPrizeSplitRatios(params.paidPlayerCount, params.hasPositions);
  const eligible = params.rankedPlayers.slice(0, ratios.length);
  if (eligible.length === 0) {
    return { totalFees, platformFee, prizePool, payouts: [] };
  }

  // Compute integer coins for 2nd/3rd and assign any rounding remainder to 1st place so sum === prizePool
  const payouts: PaidPrizePayoutEntry[] = eligible.map((player, idx) => ({
    uid: player.uid,
    username: player.username,
    position: idx + 1,
    sharePct: Math.round(ratios[idx] * 100),
    coins: idx === 0 ? 0 : Math.floor(prizePool * ratios[idx]),
  }));
  const allocatedOthers = payouts.slice(1).reduce((sum, item) => sum + item.coins, 0);
  payouts[0].coins = Math.max(0, prizePool - allocatedOthers);

  return { totalFees, platformFee, prizePool, payouts };
}

export const PAID_ENTRY_FEE_OPTIONS = [50, 100, 250, 500, 1000] as const;

export const GAME_TIME_LIMIT_OPTIONS = [15, 30, 45, 60] as const;

/** Ludo Royale authoritative match timers & rules */
export const LUDO_RULES_CONFIG = {
  turnTimeoutSec: 15,
  offlineForfeitSec: 30,
  maxConsecutiveSixes: 3,
} as const;

/** Board games (Ludo, Carrom, Pool, Chess): NO characters, only player cards (photo, frame, name, level) */
export const BOARD_NO_3D_GAME_IDS: readonly PlayTogetherGameId[] = [
  'ludo_royale',
  'carrom_adda',
  'pool_8ball',
  'chess_duel',
] as const;

/** Games that show the ONE shared voxel character builder */
export const CHARACTER_GAME_IDS: readonly PlayTogetherGameId[] = [
  'space_traitor',
  'kart_smash',
  'lucky_fishing',
  'quiz_battle',
] as const;

/** Portrait fullscreen board games (Ludo, Carrom, 8 Ball Pool, Chess) */
export const PORTRAIT_MATCH_GAME_IDS: readonly PlayTogetherGameId[] = [
  'ludo_royale',
  'carrom_adda',
  'pool_8ball',
  'chess_duel',
] as const;

/** Landscape fullscreen games (Space Traitor, Quiz Battle, Lucky Fishing, Kart Smash) */
export const LANDSCAPE_MATCH_GAME_IDS: readonly PlayTogetherGameId[] = [
  'space_traitor',
  'quiz_battle',
  'lucky_fishing',
  'kart_smash',
] as const;

/** Board games with optional Team A / Team B voice filtering ("Team only") */
export const TEAM_VOICE_BOARD_GAME_IDS: readonly PlayTogetherGameId[] = [
  'ludo_royale',
  'carrom_adda',
] as const;

export function isBoardNo3DGame(gameId: string | null | undefined): boolean {
  return Boolean(gameId && (BOARD_NO_3D_GAME_IDS as readonly string[]).includes(gameId));
}

export function isCharacterGame(gameId: string | null | undefined): boolean {
  return Boolean(gameId && (CHARACTER_GAME_IDS as readonly string[]).includes(gameId));
}

export function isPortraitMatchGame(gameId: string | null | undefined): boolean {
  return Boolean(gameId && (PORTRAIT_MATCH_GAME_IDS as readonly string[]).includes(gameId));
}

export function isLandscapeMatchGame(gameId: string | null | undefined): boolean {
  return Boolean(gameId && (LANDSCAPE_MATCH_GAME_IDS as readonly string[]).includes(gameId));
}

export function supportsTeamVoice(gameId: string | null | undefined): boolean {
  return Boolean(gameId && (TEAM_VOICE_BOARD_GAME_IDS as readonly string[]).includes(gameId));
}

const GAME_FREE_REWARDS = RIVO_ECONOMY_CONFIG.freeRewards.gameFreeRewards;

/** Free mode is practice only: 0 RIVO Coins given or taken (XP and daily tasks still count) */
export const FREE_GAME_WIN_REWARD_COINS = 0;
export const FREE_GAME_DAILY_CAP_COINS = 0;

/** Daily game missions (server-authoritative, reset daily IST/UTC) */
export interface DailyGameMissionSpec {
  id: string;
  title: string;
  description: string;
  metric: 'played' | 'won';
  target: number;
  rewardCoins: number;
}

export const DAILY_GAME_MISSIONS: DailyGameMissionSpec[] = [
  {
    id: 'play_1',
    title: 'Play 1 match',
    description: 'Complete any match in Play together',
    metric: 'played',
    target: 1,
    rewardCoins: GAME_FREE_REWARDS.dailyMissionCoins.play_1,
  },
  {
    id: 'win_1',
    title: 'Win 1 match',
    description: 'Take first place in any game',
    metric: 'won',
    target: 1,
    rewardCoins: GAME_FREE_REWARDS.dailyMissionCoins.win_1,
  },
  {
    id: 'play_3',
    title: 'Play 3 matches',
    description: 'Play 3 matches across any games today',
    metric: 'played',
    target: 3,
    rewardCoins: GAME_FREE_REWARDS.dailyMissionCoins.play_3,
  },
  {
    id: 'win_3',
    title: 'Win 3 matches',
    description: 'Claim 3 victories in a single day',
    metric: 'won',
    target: 3,
    rewardCoins: GAME_FREE_REWARDS.dailyMissionCoins.win_3,
  },
];

/** Win-streak bonuses (anti-farming daily cap, strictly 10–100 coins per claim) */
export const WIN_STREAK_BONUS_TIERS: { streak: number; bonusCoins: number }[] = [
  { streak: 2, bonusCoins: GAME_FREE_REWARDS.winStreakBonusCoins[2] },
  { streak: 3, bonusCoins: GAME_FREE_REWARDS.winStreakBonusCoins[3] },
  { streak: 5, bonusCoins: GAME_FREE_REWARDS.winStreakBonusCoins[5] },
];
export const WIN_STREAK_DAILY_CAP_COINS = GAME_FREE_REWARDS.winStreakDailyCapCoins;

export function getWinStreakBonusCoins(streak: number): number {
  let bonus = 0;
  for (const tier of WIN_STREAK_BONUS_TIERS) {
    if (streak >= tier.streak) {
      bonus = tier.bonusCoins;
    }
  }
  return bonus;
}

export const GAME_QUICK_CHAT_PRESETS: string[] = [
  'Ready!',
  'Good luck!',
  'Nice move!',
  'Let’s go!',
  'Rematch?',
  'GG everyone!',
];

/* ============================================================================
 * 3D VOXEL CHARACTER SYSTEM — TYPES, PRESETS & SANITIZER
 * ============================================================================ */

export type VoxelHairStyle = 'spiky' | 'bob' | 'mohawk' | 'visor' | 'crown_locks';
export type VoxelHatType = 'none' | 'crown' | 'cap' | 'helmet' | 'astro' | 'halo';
export type VoxelFaceStyle = 'happy' | 'cool' | 'focused' | 'wink' | 'star';

export interface VoxelCharacterConfig {
  skinColor: string;
  hairStyle: VoxelHairStyle;
  hairColor: string;
  outfitColor: string;
  accentColor: string;
  hat: VoxelHatType;
  face: VoxelFaceStyle;
}

export const VOXEL_SKIN_PALETTE = [
  '#FFE0C2',
  '#F5CBA7',
  '#E0AC69',
  '#C68642',
  '#8D5524',
  '#5C3824',
] as const;

export const VOXEL_HAIR_PALETTE = [
  '#1E293B',
  '#7C2D12',
  '#F59E0B',
  '#EC4899',
  '#38BDF8',
  '#A855F7',
  '#F8FAFC',
  '#EF4444',
] as const;

export const VOXEL_OUTFIT_PALETTE = [
  '#2563EB',
  '#EF4444',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#EC4899',
  '#06B6D4',
  '#F97316',
] as const;

export const VOXEL_ACCENT_PALETTE = [
  '#38BDF8',
  '#F5C542',
  '#FB7185',
  '#34D399',
  '#C084FC',
  '#FFFFFF',
] as const;

export const DEFAULT_VOXEL_PRESETS: { id: string; label: string; config: VoxelCharacterConfig }[] = [
  {
    id: 'royal_ace',
    label: 'Royal Ace',
    config: {
      skinColor: '#F5CBA7',
      hairStyle: 'spiky',
      hairColor: '#1E293B',
      outfitColor: '#2563EB',
      accentColor: '#F5C542',
      hat: 'crown',
      face: 'happy',
    },
  },
  {
    id: 'nova_crew',
    label: 'Nova Crew',
    config: {
      skinColor: '#FFE0C2',
      hairStyle: 'visor',
      hairColor: '#38BDF8',
      outfitColor: '#EF4444',
      accentColor: '#38BDF8',
      hat: 'astro',
      face: 'cool',
    },
  },
  {
    id: 'neon_racer',
    label: 'Neon Racer',
    config: {
      skinColor: '#E0AC69',
      hairStyle: 'mohawk',
      hairColor: '#EC4899',
      outfitColor: '#8B5CF6',
      accentColor: '#34D399',
      hat: 'helmet',
      face: 'focused',
    },
  },
  {
    id: 'reef_captain',
    label: 'Reef Captain',
    config: {
      skinColor: '#C68642',
      hairStyle: 'bob',
      hairColor: '#7C2D12',
      outfitColor: '#10B981',
      accentColor: '#F5C542',
      hat: 'cap',
      face: 'wink',
    },
  },
  {
    id: 'star_champion',
    label: 'Star Champ',
    config: {
      skinColor: '#8D5524',
      hairStyle: 'crown_locks',
      hairColor: '#F59E0B',
      outfitColor: '#F59E0B',
      accentColor: '#FFFFFF',
      hat: 'halo',
      face: 'star',
    },
  },
];

const VALID_HAIR_STYLES = new Set<VoxelHairStyle>(['spiky', 'bob', 'mohawk', 'visor', 'crown_locks']);
const VALID_HATS = new Set<VoxelHatType>(['none', 'crown', 'cap', 'helmet', 'astro', 'halo']);
const VALID_FACES = new Set<VoxelFaceStyle>(['happy', 'cool', 'focused', 'wink', 'star']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function getPresetVoxelForSlot(index: number): VoxelCharacterConfig {
  const preset = DEFAULT_VOXEL_PRESETS[Math.abs(index) % DEFAULT_VOXEL_PRESETS.length];
  return { ...preset.config };
}

export function sanitizeVoxelCharacterConfig(raw: unknown, fallbackSlot = 0): VoxelCharacterConfig {
  const fallback = getPresetVoxelForSlot(fallbackSlot);
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;
  return {
    skinColor: typeof obj.skinColor === 'string' && HEX_COLOR_RE.test(obj.skinColor) ? obj.skinColor : fallback.skinColor,
    hairStyle: VALID_HAIR_STYLES.has(obj.hairStyle as VoxelHairStyle) ? (obj.hairStyle as VoxelHairStyle) : fallback.hairStyle,
    hairColor: typeof obj.hairColor === 'string' && HEX_COLOR_RE.test(obj.hairColor) ? obj.hairColor : fallback.hairColor,
    outfitColor: typeof obj.outfitColor === 'string' && HEX_COLOR_RE.test(obj.outfitColor) ? obj.outfitColor : fallback.outfitColor,
    accentColor: typeof obj.accentColor === 'string' && HEX_COLOR_RE.test(obj.accentColor) ? obj.accentColor : fallback.accentColor,
    hat: VALID_HATS.has(obj.hat as VoxelHatType) ? (obj.hat as VoxelHatType) : fallback.hat,
    face: VALID_FACES.has(obj.face as VoxelFaceStyle) ? (obj.face as VoxelFaceStyle) : fallback.face,
  };
}

export function calculateGamePrizePool(entryFeeCoins: number, paidPlayerCount: number): {
  totalFees: number;
  platformFee: number;
  winnerPrize: number;
} {
  const safeFee = Math.max(0, Math.floor(Number(entryFeeCoins) || 0));
  const safeCount = Math.max(0, Math.floor(Number(paidPlayerCount) || 0));
  const totalFees = safeFee * safeCount;
  if (totalFees <= 0) {
    return { totalFees: 0, platformFee: 0, winnerPrize: 0 };
  }
  const winnerPrize = Math.floor(totalFees * (1 - GAME_PLATFORM_FEE_RATE));
  const platformFee = totalFees - winnerPrize;
  return { totalFees, platformFee, winnerPrize };
}

export const PLAY_TOGETHER_GAMES: PlayTogetherGameSpec[] = [
  {
    id: 'space_traitor',
    name: 'Space Traitor',
    tagline: 'Find the impostor aboard the starship',
    description:
      'Complete ship repairs with your crew, call emergency meetings, and expose the traitor before systems fail.',
    minPlayers: 4,
    maxPlayers: 10,
    playersLabel: '4–10 Players',
    featured: true,
    playable: true,
    isBoardGame: false,
    showCharacters: true,
    hasPositions: false,
    supportsTeams: false,
    defaultEntryCoins: 100,
    defaultPrizeCoins: 900,
    defaultTimeLimitSec: 30,
    lobbyInteriorName: 'Starship Hangar',
    accentFrom: '#2563EB',
    accentTo: '#7C3AED',
    badgeColor: '#38BDF8',
    category: 'Social Deduction',
    assetPath: GAME_ASSET_MAP.space_traitor,
    heroAssetPath: GAME_HERO_ASSET_MAP.space_traitor,
    howToPlay: [
      { step: 1, title: 'Receive Secret Roles', detail: 'Every player is secretly assigned either Crewmate or Space Traitor inside the starship.', icon: 'users' },
      { step: 2, title: 'Repair Ship Systems', detail: 'Take turns repairing wiring and scanning the reactor deck to keep hull integrity high.', icon: 'zap' },
      { step: 3, title: 'Call Emergency Meetings', detail: 'Slam the emergency button when you spot suspicious moves and interrogate suspects.', icon: 'shield' },
      { step: 4, title: 'Expose the Traitor', detail: 'Vote accurately to earn bonus points and claim the RIVO Coins prize pool.', icon: 'trophy' },
    ],
  },
  {
    id: 'ludo_royale',
    name: 'Ludo Royale',
    tagline: 'Roll dice, capture rivals & race home',
    description:
      'Classic 4-color royal Ludo with server-authoritative dice rolls, safe stars, opponent captures, and instant rematch.',
    minPlayers: 2,
    maxPlayers: 4,
    playersLabel: '2–4 Players',
    playable: true,
    isBoardGame: true,
    showCharacters: false,
    hasPositions: true,
    supportsTeams: true,
    defaultEntryCoins: 100,
    defaultPrizeCoins: 360,
    defaultTimeLimitSec: 30,
    lobbyInteriorName: 'Royal Game Lounge',
    accentFrom: '#F59E0B',
    accentTo: '#EF4444',
    badgeColor: '#F5C451',
    category: 'Board',
    assetPath: GAME_ASSET_MAP.ludo_royale,
    howToPlay: [
      { step: 1, title: 'Roll a 6 to Launch', detail: 'Tap Roll Dice on your turn. Rolling a 6 unlocks a new token from your home yard and grants a bonus roll.', icon: 'dice' },
      { step: 2, title: 'Use Safe Stars', detail: 'Land on starred tiles to keep your tokens immune from rival captures along the track.', icon: 'shield' },
      { step: 3, title: 'Capture Rivals', detail: 'Land directly on an opponent token to send it back to base for +50 points and an extra roll.', icon: 'target' },
      { step: 4, title: 'Race All Tokens Home', detail: 'Guide your tokens up your color lane into the center crown to win the match.', icon: 'crown' },
    ],
  },
  {
    id: 'quiz_battle',
    name: 'Quiz Battle',
    tagline: 'Fast 6-round live trivia showdown',
    description:
      'Race the clock across 6 high-energy trivia rounds. Faster correct answers earn bonus speed points!',
    minPlayers: 2,
    maxPlayers: 4,
    playersLabel: '2–4 Players',
    playable: true,
    isBoardGame: false,
    showCharacters: true,
    hasPositions: true,
    supportsTeams: false,
    defaultEntryCoins: 100,
    defaultPrizeCoins: 360,
    defaultTimeLimitSec: 15,
    lobbyInteriorName: 'Trivia Lounge',
    accentFrom: '#8B5CF6',
    accentTo: '#EC4899',
    badgeColor: '#C084FC',
    category: 'Trivia',
    assetPath: GAME_ASSET_MAP.quiz_battle,
    howToPlay: [
      { step: 1, title: '6 Live Trivia Rounds', detail: 'Every player answers the exact same multiple-choice question simultaneously.', icon: 'users' },
      { step: 2, title: 'Beat the Timer', detail: 'Each question has a countdown clock. Lock in your answer before time runs out.', icon: 'clock' },
      { step: 3, title: 'Earn Speed Bonuses', detail: 'Correct answers score 100 pts plus up to +50 speed bonus for fast reflexes.', icon: 'zap' },
      { step: 4, title: 'Top the Scoreboard', detail: 'Highest cumulative score after Round 6 takes the crown and prize pool.', icon: 'trophy' },
    ],
  },
  {
    id: 'carrom_adda',
    name: 'Carrom Adda',
    tagline: 'Pocket coins & cover the red Queen',
    description: 'Smooth tabletop striker lounge built for friendly 2–4 player matches.',
    minPlayers: 2,
    maxPlayers: 4,
    playersLabel: '2–4 Players',
    playable: true,
    isBoardGame: true,
    showCharacters: false,
    hasPositions: true,
    supportsTeams: true,
    defaultEntryCoins: 100,
    defaultPrizeCoins: 360,
    defaultTimeLimitSec: 30,
    lobbyInteriorName: 'Carrom Living Room',
    accentFrom: '#D97706',
    accentTo: '#B45309',
    badgeColor: '#FBBF24',
    category: 'Table',
    assetPath: GAME_ASSET_MAP.carrom_adda,
    howToPlay: [
      { step: 1, title: 'Dial Striker Power', detail: 'Adjust your striker force to hit the sweet spot for crisp, accurate pockets.', icon: 'target' },
      { step: 2, title: 'Pocket Your Coins', detail: 'Sink black and white carrom coins cleanly to rack up +20 points per coin.', icon: 'zap' },
      { step: 3, title: 'Cover the Red Queen', detail: 'Aim for the prized Red Queen for a massive +50 point swing.', icon: 'crown' },
      { step: 4, title: 'Win After 6 Rounds', detail: 'Outscore your table rivals across all striker rounds to claim victory.', icon: 'trophy' },
    ],
  },
  {
    id: 'pool_8ball',
    name: '8 Ball Pool',
    tagline: 'Call pockets & sink the 8-ball',
    description: 'Head-to-head billiards lounge with crisp chalk-and-felt action.',
    minPlayers: 2,
    maxPlayers: 2,
    playersLabel: '2 Players',
    playable: true,
    isBoardGame: true,
    showCharacters: false,
    hasPositions: true,
    supportsTeams: false,
    defaultEntryCoins: 100,
    defaultPrizeCoins: 180,
    defaultTimeLimitSec: 30,
    lobbyInteriorName: 'Billiard Hall',
    accentFrom: '#059669',
    accentTo: '#0284C7',
    badgeColor: '#34D399',
    category: 'Table',
    assetPath: GAME_ASSET_MAP.pool_8ball,
    howToPlay: [
      { step: 1, title: 'Break the Rack', detail: 'Face off 1v1 on the emerald felt table and clear your assigned object balls.', icon: 'target' },
      { step: 2, title: 'Choose Clean or Bank Shots', detail: 'Play safe clean shots for steady points or high-reward cushion bank shots.', icon: 'zap' },
      { step: 3, title: 'Unlock the 8-Ball', detail: 'Clear the rack down to the final balls to open the decisive 8-ball finish.', icon: 'crown' },
      { step: 4, title: 'Claim the Table', detail: 'Finish with the highest break score to win the match and RIVO Coins.', icon: 'trophy' },
    ],
  },
  {
    id: 'chess_duel',
    name: 'Chess Duel',
    tagline: 'Outsmart your rival in rapid chess',
    description: 'Tactical 1v1 blitz & classic chess board with clean clock controls.',
    minPlayers: 2,
    maxPlayers: 2,
    playersLabel: '2 Players',
    playable: true,
    isBoardGame: true,
    showCharacters: false,
    hasPositions: true,
    supportsTeams: false,
    defaultEntryCoins: 100,
    defaultPrizeCoins: 180,
    defaultTimeLimitSec: 45,
    lobbyInteriorName: 'Classic Library',
    accentFrom: '#475569',
    accentTo: '#1E293B',
    badgeColor: '#CBD5E1',
    category: 'Strategy',
    assetPath: GAME_ASSET_MAP.chess_duel,
    howToPlay: [
      { step: 1, title: 'Control the Center', detail: 'Open with sharp development moves to dominate key squares early.', icon: 'shield' },
      { step: 2, title: 'Execute Tactical Forks', detail: 'Threaten multiple pieces at once with Knight forks to swing momentum.', icon: 'target' },
      { step: 3, title: 'Deliver Royal Checks', detail: 'Press the attack with timely checks against your rival king for peak points.', icon: 'crown' },
      { step: 4, title: 'Outscore Before Time Ends', detail: 'Stay ahead on the rapid clock and finish on top to win the duel.', icon: 'clock' },
    ],
  },
  {
    id: 'lucky_fishing',
    name: 'Lucky Fishing',
    tagline: 'Reel in rare glowing reef catches',
    description: 'Relaxing competitive fishing pier for 2–4 friends.',
    minPlayers: 2,
    maxPlayers: 4,
    playersLabel: '2–4 Players',
    playable: true,
    isBoardGame: false,
    showCharacters: true,
    hasPositions: true,
    supportsTeams: false,
    defaultEntryCoins: 100,
    defaultPrizeCoins: 360,
    defaultTimeLimitSec: 30,
    lobbyInteriorName: 'Lakeside Pier',
    accentFrom: '#0EA5E9',
    accentTo: '#06B6D4',
    badgeColor: '#38BDF8',
    category: 'Arcade',
    assetPath: GAME_ASSET_MAP.lucky_fishing,
    howToPlay: [
      { step: 1, title: 'Pick Your Depth', detail: 'Cast into the glowing Shallow Reef for steady catches or Deep Gold waters for giants.', icon: 'fish' },
      { step: 2, title: 'Hook Rare Fish', detail: 'Reel in Sapphire Tangs, Crystal Marlins, and the legendary Golden Koi King.', icon: 'target' },
      { step: 3, title: 'Outfish the Pier', detail: 'Each player casts across 5 rounds—every catch adds directly to your haul.', icon: 'trophy' },
    ],
  },
  {
    id: 'kart_smash',
    name: 'Kart Smash',
    tagline: '3-lap golden-hour street racing & custom car garage',
    description: 'High-speed 2–6 player 3D city circuit racing with drift boosts, nitro pickups, and a RIVO Coin Garage & Car Shop.',
    minPlayers: 2,
    maxPlayers: 6,
    playersLabel: '2–6 Players',
    playable: true,
    isBoardGame: false,
    showCharacters: true,
    hasPositions: true,
    supportsTeams: false,
    defaultEntryCoins: 100,
    defaultPrizeCoins: 540,
    defaultTimeLimitSec: 30,
    lobbyInteriorName: 'Racing Garage',
    accentFrom: '#EF4444',
    accentTo: '#F97316',
    badgeColor: '#FB923C',
    category: 'Racing',
    assetPath: GAME_ASSET_MAP.kart_smash,
    howToPlay: [
      { step: 1, title: 'Pick Your Ride in the Garage', detail: 'Start free with the Starter Hatch, or unlock sports cars & custom metallic paints with RIVO Coins.', icon: 'flag' },
      { step: 2, title: 'Drift Corners for Mini-Boosts', detail: 'Hold Drift while steering into apexes to lay down rubber and launch out with an exit boost.', icon: 'target' },
      { step: 3, title: 'Collect Nitro Pickups', detail: 'Drive through glowing nitro pads on the city circuit and fire Nitro on straightaways to overtake.', icon: 'zap' },
      { step: 4, title: 'Clear All Checkpoints & 3 Laps', detail: 'Hit every sequential checkpoint across 3 laps to claim a spot on the Top-3 Victory Podium.', icon: 'trophy' },
    ],
  },
];

export const PLAY_TOGETHER_GAME_MAP: Record<PlayTogetherGameId, PlayTogetherGameSpec> =
  PLAY_TOGETHER_GAMES.reduce(
    (acc, game) => {
      acc[game.id] = game;
      return acc;
    },
    {} as Record<PlayTogetherGameId, PlayTogetherGameSpec>
  );

export function getPlayTogetherGame(id: string): PlayTogetherGameSpec | undefined {
  return PLAY_TOGETHER_GAME_MAP[id as PlayTogetherGameId];
}

export interface CentralGameRule {
  enabled: boolean;
  minPlayers: number;
  maxPlayers: number;
  turnTimeoutSec: number;
  offlineForfeitSec: number;
  pauseAllowed: boolean;
  defaultVisibility?: 'PUBLIC' | 'PRIVATE';
  allowPrivate?: boolean;
  allowPublic?: boolean;
  matchDurationSec?: number;
  voiceEnabled?: boolean;
  allowedModes?: string[];
}

export const DEFAULT_CENTRAL_GAME_RULES: Record<string, CentralGameRule> =
  PLAY_TOGETHER_GAMES.reduce((acc, g) => {
    acc[g.id] = {
      enabled: g.playable,
      minPlayers: g.minPlayers,
      maxPlayers: g.maxPlayers,
      turnTimeoutSec: g.defaultTimeLimitSec || LUDO_RULES_CONFIG.turnTimeoutSec,
      offlineForfeitSec: LUDO_RULES_CONFIG.offlineForfeitSec,
      pauseAllowed: true,
      defaultVisibility: 'PUBLIC',
      allowPrivate: true,
      allowPublic: true,
      matchDurationSec: g.id === 'chess_duel' ? 300 : g.id === 'kart_smash' ? 240 : 600,
      voiceEnabled: true,
      allowedModes: ['FREE', 'PAID'],
    };
    return acc;
  }, {} as Record<string, CentralGameRule>);

export function getResolvedGameRule(
  gameId: string,
  gameConfig?: { gameRules?: Record<string, Partial<CentralGameRule>>; voiceChatGlobalEnabled?: boolean } | null
): CentralGameRule {
  const spec = getPlayTogetherGame(gameId);
  const base: CentralGameRule = DEFAULT_CENTRAL_GAME_RULES[gameId] || {
    enabled: spec ? spec.playable : true,
    minPlayers: spec?.minPlayers ?? 2,
    maxPlayers: spec?.maxPlayers ?? 4,
    turnTimeoutSec: spec?.defaultTimeLimitSec ?? LUDO_RULES_CONFIG.turnTimeoutSec,
    offlineForfeitSec: LUDO_RULES_CONFIG.offlineForfeitSec,
    pauseAllowed: true,
    defaultVisibility: 'PUBLIC',
    allowPrivate: true,
    allowPublic: true,
    matchDurationSec: 600,
    voiceEnabled: true,
    allowedModes: ['FREE', 'PAID'],
  };
  const override = gameConfig?.gameRules?.[gameId];
  const globalVoice =
    typeof gameConfig?.voiceChatGlobalEnabled === 'boolean'
      ? gameConfig.voiceChatGlobalEnabled
      : true;
  if (!override) {
    return {
      ...base,
      voiceEnabled: Boolean(globalVoice && base.voiceEnabled !== false),
    };
  }
  const minPlayers = Math.max(2, Math.min(10, Math.floor(Number(override.minPlayers) || base.minPlayers)));
  const maxPlayers = Math.max(minPlayers, Math.min(10, Math.floor(Number(override.maxPlayers) || base.maxPlayers)));
  return {
    enabled: typeof override.enabled === 'boolean' ? override.enabled : base.enabled,
    minPlayers,
    maxPlayers,
    turnTimeoutSec: Math.max(10, Math.min(120, Math.floor(Number(override.turnTimeoutSec) || base.turnTimeoutSec))),
    offlineForfeitSec: Math.max(15, Math.min(180, Math.floor(Number(override.offlineForfeitSec) || base.offlineForfeitSec))),
    pauseAllowed: typeof override.pauseAllowed === 'boolean' ? override.pauseAllowed : base.pauseAllowed,
    defaultVisibility: override.defaultVisibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC',
    allowPrivate: typeof override.allowPrivate === 'boolean' ? override.allowPrivate : true,
    allowPublic: typeof override.allowPublic === 'boolean' ? override.allowPublic : true,
    matchDurationSec: Math.max(60, Math.min(3600, Math.floor(Number(override.matchDurationSec) || base.matchDurationSec || 600))),
    voiceEnabled: Boolean(globalVoice && (typeof override.voiceEnabled === 'boolean' ? override.voiceEnabled : true)),
    allowedModes: Array.isArray(override.allowedModes) && override.allowedModes.length > 0 ? override.allowedModes : ['FREE', 'PAID'],
  };
}

/* ============================================================================
 * UPGRADED GAME MODE, TRACK, LOCATION & THEME CATALOGS
 * ============================================================================ */

export interface KartTrackThemeSpec {
  id: 'golden_circuit' | 'neon_harbor' | 'cyber_canyon';
  name: string;
  subtitle: string;
  skyTop: string;
  skyHorizon: string;
  fogHex: number;
  fogDensity: number;
  roadTint: number;
  curbPrimary: string;
  curbSecondary: string;
  groundHex: number;
  lampGlowHex: number;
  sunLightHex: number;
  sunIntensity: number;
}

export const KART_TRACK_CATALOG: KartTrackThemeSpec[] = [
  {
    id: 'golden_circuit',
    name: 'Golden-Hour City',
    subtitle: 'Sunlit metropolitan grand prix circuit',
    skyTop: '#131d3b',
    skyHorizon: '#df7e4d',
    fogHex: 0xd98758,
    fogDensity: 0.0028,
    roadTint: 0xffffff,
    curbPrimary: '#dc2626',
    curbSecondary: '#f8fafc',
    groundHex: 0x3a4735,
    lampGlowHex: 0xfdba74,
    sunLightHex: 0xffc88a,
    sunIntensity: 2.35,
  },
  {
    id: 'neon_harbor',
    name: 'Neon Harbor',
    subtitle: 'Midnight waterfront with electric cyan apex curbs',
    skyTop: '#060c1f',
    skyHorizon: '#0e7490',
    fogHex: 0x0b253c,
    fogDensity: 0.0036,
    roadTint: 0xd8e8f8,
    curbPrimary: '#06b6d4',
    curbSecondary: '#f8fafc',
    groundHex: 0x162436,
    lampGlowHex: 0x38bdf8,
    sunLightHex: 0x7dd3fc,
    sunIntensity: 1.85,
  },
  {
    id: 'cyber_canyon',
    name: 'Cyber Canyon',
    subtitle: 'Dusk crimson desert & violet speedway strips',
    skyTop: '#1e1035',
    skyHorizon: '#db2777',
    fogHex: 0x4c1d45,
    fogDensity: 0.0032,
    roadTint: 0xf0dce8,
    curbPrimary: '#a855f7',
    curbSecondary: '#fde047',
    groundHex: 0x452424,
    lampGlowHex: 0xf472b6,
    sunLightHex: 0xfda4af,
    sunIntensity: 2.05,
  },
];

export type KartPowerupType = 'TURBO' | 'SHIELD' | 'SHOCKWAVE';

export const KART_POWERUP_CATALOG: Record<
  KartPowerupType,
  { id: KartPowerupType; name: string; description: string; color: string; durationMs: number }
> = {
  TURBO: {
    id: 'TURBO',
    name: 'Hyper Turbo',
    description: 'Instant top-speed surge with golden exhaust flame.',
    color: '#F59E0B',
    durationMs: 3200,
  },
  SHIELD: {
    id: 'SHIELD',
    name: 'Aegis Shield',
    description: 'Blocks shockwaves and wall slowdowns for 5 seconds.',
    color: '#38BDF8',
    durationMs: 5000,
  },
  SHOCKWAVE: {
    id: 'SHOCKWAVE',
    name: 'Pulse Shockwave',
    description: 'Fires a sonic ring that briefly slows nearby rival racers.',
    color: '#A855F7',
    durationMs: 1800,
  },
};

export interface ChessTimeControlSpec {
  id: 'BULLET_1M' | 'BLITZ_3M' | 'BLITZ_5M' | 'RAPID_10M' | 'CLASSICAL_30M';
  label: string;
  initialSec: number;
  incrementSec: number;
}

export const CHESS_TIME_CONTROLS: ChessTimeControlSpec[] = [
  { id: 'BULLET_1M', label: '1 min Bullet', initialSec: 60, incrementSec: 1 },
  { id: 'BLITZ_3M', label: '3 min Blitz', initialSec: 180, incrementSec: 2 },
  { id: 'BLITZ_5M', label: '5 min Blitz', initialSec: 300, incrementSec: 3 },
  { id: 'RAPID_10M', label: '10 min Rapid', initialSec: 600, incrementSec: 5 },
  { id: 'CLASSICAL_30M', label: '30 min Classical', initialSec: 1800, incrementSec: 0 },
];

export const BOARD_THEME_CATALOG = [
  { id: 'classic_emerald', name: 'Royal Emerald', accent: '#10B981' },
  { id: 'tournament_blue', name: 'Championship Blue', accent: '#0EA5E9' },
  { id: 'crimson_velvet', name: 'Crimson Lounge', accent: '#E11D48' },
  { id: 'rosewood_gold', name: 'Classic Rosewood', accent: '#F59E0B' },
] as const;

export interface FishingLocationSpec {
  id: 'coral_lagoon' | 'midnight_trench' | 'golden_bay';
  name: string;
  description: string;
  accentHex: string;
  rareBonusPct: number;
}

export const FISHING_LOCATION_CATALOG: FishingLocationSpec[] = [
  {
    id: 'coral_lagoon',
    name: 'Coral Lagoon',
    description: 'Clear turquoise reef teeming with vibrant reef fish.',
    accentHex: '#06B6D4',
    rareBonusPct: 0,
  },
  {
    id: 'midnight_trench',
    name: 'Midnight Trench',
    description: 'Deep bioluminescent abyss with boosted Rare & Epic odds.',
    accentHex: '#6366F1',
    rareBonusPct: 4,
  },
  {
    id: 'golden_bay',
    name: 'Golden Sunset Bay',
    description: 'Shimmering trophy bay known for Mythic Golden Koi.',
    accentHex: '#F59E0B',
    rareBonusPct: 6,
  },
];

export interface FishingRodSpec {
  id: 'bamboo' | 'carbon' | 'royal_harpoon';
  name: string;
  pointsMultiplier: number;
  sweetSpotBonusPct: number;
  color: string;
}

export const FISHING_ROD_CATALOG: FishingRodSpec[] = [
  { id: 'bamboo', name: 'Bamboo Rod', pointsMultiplier: 1.0, sweetSpotBonusPct: 0, color: '#D97706' },
  { id: 'carbon', name: 'Carbon Cast', pointsMultiplier: 1.15, sweetSpotBonusPct: 5, color: '#38BDF8' },
  { id: 'royal_harpoon', name: 'Royal Harpoon', pointsMultiplier: 1.3, sweetSpotBonusPct: 10, color: '#F5C542' },
];

export type FishRarity = 'COMMON' | 'UNCOMMON' | 'RARE' | 'EPIC' | 'MYTHIC';

export interface FishSpeciesSpec {
  id: string;
  name: string;
  rarity: FishRarity;
  basePoints: number;
  oddsPct: number;
  weightKgMin: number;
  weightKgMax: number;
  color: string;
  locations: ('coral_lagoon' | 'midnight_trench' | 'golden_bay')[];
}

export const FISHING_SPECIES_CATALOG: FishSpeciesSpec[] = [
  { id: 'clownfish', name: 'Neon Clownfish', rarity: 'COMMON', basePoints: 20, oddsPct: 29, weightKgMin: 0.4, weightKgMax: 1.2, color: '#FB923C', locations: ['coral_lagoon', 'golden_bay'] },
  { id: 'lantern_minnow', name: 'Abyssal Lanternfish', rarity: 'COMMON', basePoints: 22, oddsPct: 29, weightKgMin: 0.5, weightKgMax: 1.5, color: '#60A5FA', locations: ['midnight_trench', 'coral_lagoon'] },
  { id: 'sapphire_tang', name: 'Sapphire Tang', rarity: 'UNCOMMON', basePoints: 35, oddsPct: 15, weightKgMin: 1.1, weightKgMax: 2.8, color: '#38BDF8', locations: ['coral_lagoon', 'golden_bay'] },
  { id: 'pearl_puffer', name: 'Pearl Puffer', rarity: 'UNCOMMON', basePoints: 38, oddsPct: 10, weightKgMin: 1.3, weightKgMax: 3.2, color: '#FDE047', locations: ['coral_lagoon', 'midnight_trench', 'golden_bay'] },
  { id: 'coral_snapper', name: 'Crimson Snapper', rarity: 'RARE', basePoints: 55, oddsPct: 7, weightKgMin: 2.8, weightKgMax: 6.4, color: '#F43F5E', locations: ['coral_lagoon', 'golden_bay'] },
  { id: 'violet_stingray', name: 'Nebula Manta Ray', rarity: 'RARE', basePoints: 60, oddsPct: 5, weightKgMin: 6.0, weightKgMax: 14.0, color: '#A855F7', locations: ['midnight_trench', 'coral_lagoon'] },
  { id: 'crystal_marlin', name: 'Crystal Sail Marlin', rarity: 'EPIC', basePoints: 95, oddsPct: 4, weightKgMin: 18.0, weightKgMax: 42.0, color: '#22D3EE', locations: ['coral_lagoon', 'midnight_trench', 'golden_bay'] },
  { id: 'golden_koi_king', name: 'Golden Koi Sovereign', rarity: 'MYTHIC', basePoints: 160, oddsPct: 1, weightKgMin: 24.0, weightKgMax: 58.0, color: '#F5C542', locations: ['coral_lagoon', 'midnight_trench', 'golden_bay'] },
];

export const FISHING_RARITY_ODDS_DISPLAY: { rarity: FishRarity; pct: number; color: string }[] = [
  { rarity: 'COMMON', pct: 58, color: '#94A3B8' },
  { rarity: 'UNCOMMON', pct: 25, color: '#34D399' },
  { rarity: 'RARE', pct: 12, color: '#38BDF8' },
  { rarity: 'EPIC', pct: 4, color: '#A855F7' },
  { rarity: 'MYTHIC', pct: 1, color: '#F5C542' },
];

export const QUIZ_CATEGORIES = [
  'General Knowledge',
  'Science',
  'Mathematics',
  'Sports',
  'Technology',
  'Entertainment',
] as const;

export const QUIZ_DIFFICULTIES = ['ALL', 'EASY', 'MEDIUM', 'HARD'] as const;

export interface QuizBattleQuestion {
  id: string;
  category: string;
  difficulty?: 'EASY' | 'MEDIUM' | 'HARD';
  prompt: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
}

export const QUIZ_BATTLE_QUESTIONS: QuizBattleQuestion[] = [
  // General Knowledge
  { id: 'gk1', category: 'General Knowledge', difficulty: 'EASY', prompt: 'Which country is home to Mount Fuji?', options: ['South Korea', 'Thailand', 'Japan', 'Indonesia'], correctIndex: 2 },
  { id: 'gk2', category: 'General Knowledge', difficulty: 'EASY', prompt: 'Which ocean is the largest and deepest on Earth?', options: ['Atlantic Ocean', 'Indian Ocean', 'Pacific Ocean', 'Arctic Ocean'], correctIndex: 2 },
  { id: 'gk3', category: 'General Knowledge', difficulty: 'MEDIUM', prompt: 'What is the capital city of Australia?', options: ['Sydney', 'Melbourne', 'Canberra', 'Perth'], correctIndex: 2 },
  { id: 'gk4', category: 'General Knowledge', difficulty: 'MEDIUM', prompt: 'Which spice gives traditional Indian curry its bright golden color?', options: ['Cinnamon', 'Turmeric', 'Cardamom', 'Clove'], correctIndex: 1 },
  { id: 'gk5', category: 'General Knowledge', difficulty: 'HARD', prompt: 'Which strait separates Europe from Africa at its narrowest point?', options: ['Strait of Malacca', 'Strait of Gibraltar', 'Bering Strait', 'Bosphorus Strait'], correctIndex: 1 },
  { id: 'gk6', category: 'General Knowledge', difficulty: 'HARD', prompt: 'In what year was the United Nations Charter signed in San Francisco?', options: ['1919', '1945', '1952', '1961'], correctIndex: 1 },

  // Science
  { id: 'sc1', category: 'Science', difficulty: 'EASY', prompt: 'What is the chemical symbol for Gold?', options: ['Gd', 'Go', 'Ag', 'Au'], correctIndex: 3 },
  { id: 'sc2', category: 'Science', difficulty: 'EASY', prompt: 'Which planet in our solar system has the most prominent icy ring system?', options: ['Mars', 'Saturn', 'Venus', 'Mercury'], correctIndex: 1 },
  { id: 'sc3', category: 'Science', difficulty: 'MEDIUM', prompt: 'Which gas do plants primarily absorb for photosynthesis?', options: ['Oxygen', 'Nitrogen', 'Carbon Dioxide', 'Helium'], correctIndex: 2 },
  { id: 'sc4', category: 'Science', difficulty: 'MEDIUM', prompt: 'Roughly how long does sunlight take to travel from the Sun to Earth?', options: ['8 seconds', '8 minutes', '8 hours', '8 days'], correctIndex: 1 },
  { id: 'sc5', category: 'Science', difficulty: 'HARD', prompt: 'How many hearts does an octopus possess?', options: ['1', '2', '3', '4'], correctIndex: 2 },
  { id: 'sc6', category: 'Science', difficulty: 'HARD', prompt: 'What subatomic particle carries no electric charge inside an atomic nucleus?', options: ['Proton', 'Electron', 'Neutron', 'Positron'], correctIndex: 2 },

  // Mathematics
  { id: 'ma1', category: 'Mathematics', difficulty: 'EASY', prompt: 'What is the value of 12 × 12?', options: ['124', '132', '144', '156'], correctIndex: 2 },
  { id: 'ma2', category: 'Mathematics', difficulty: 'EASY', prompt: 'How many degrees are in the interior angles of any triangle?', options: ['90°', '180°', '270°', '360°'], correctIndex: 1 },
  { id: 'ma3', category: 'Mathematics', difficulty: 'MEDIUM', prompt: 'What is the only even prime number?', options: ['0', '2', '4', '6'], correctIndex: 1 },
  { id: 'ma4', category: 'Mathematics', difficulty: 'MEDIUM', prompt: 'What is 15% of 200?', options: ['20', '25', '30', '35'], correctIndex: 2 },
  { id: 'ma5', category: 'Mathematics', difficulty: 'HARD', prompt: 'What is the next number in the Fibonacci sequence: 1, 1, 2, 3, 5, 8, 13, ...?', options: ['18', '20', '21', '24'], correctIndex: 2 },
  { id: 'ma6', category: 'Mathematics', difficulty: 'HARD', prompt: 'What is the square root of 289?', options: ['16', '17', '18', '19'], correctIndex: 1 },

  // Sports
  { id: 'sp1', category: 'Sports', difficulty: 'EASY', prompt: 'In cricket, how many runs are awarded when the ball crosses the boundary without bouncing?', options: ['4', '5', '6', '8'], correctIndex: 2 },
  { id: 'sp2', category: 'Sports', difficulty: 'EASY', prompt: 'How many players are on the pitch for one football (soccer) team at kickoff?', options: ['9', '10', '11', '12'], correctIndex: 2 },
  { id: 'sp3', category: 'Sports', difficulty: 'MEDIUM', prompt: 'How many squares are on a standard tournament chessboard?', options: ['48', '64', '72', '81'], correctIndex: 1 },
  { id: 'sp4', category: 'Sports', difficulty: 'MEDIUM', prompt: 'Which Grand Slam tennis tournament is played on grass courts?', options: ['French Open', 'US Open', 'Wimbledon', 'Australian Open'], correctIndex: 2 },
  { id: 'sp5', category: 'Sports', difficulty: 'HARD', prompt: 'In standard 8-ball pool, which numbered ball is black?', options: ['7-ball', '8-ball', '9-ball', '15-ball'], correctIndex: 1 },
  { id: 'sp6', category: 'Sports', difficulty: 'HARD', prompt: 'Which nation has won the most FIFA World Cup titles?', options: ['Germany', 'Argentina', 'Italy', 'Brazil'], correctIndex: 3 },

  // Technology
  { id: 'te1', category: 'Technology', difficulty: 'EASY', prompt: 'What does "HTTP" stand for on the World Wide Web?', options: ['HyperText Transfer Protocol', 'High Tech Transmission Path', 'Hyperlink Tracking Tool Process', 'Host Terminal Transfer Portal'], correctIndex: 0 },
  { id: 'te2', category: 'Technology', difficulty: 'EASY', prompt: 'How many bits make up one byte?', options: ['4', '8', '16', '32'], correctIndex: 1 },
  { id: 'te3', category: 'Technology', difficulty: 'MEDIUM', prompt: 'Which data structure operates strictly in Last-In, First-Out (LIFO) order?', options: ['Queue', 'Stack', 'Hash Map', 'Linked List'], correctIndex: 1 },
  { id: 'te4', category: 'Technology', difficulty: 'MEDIUM', prompt: 'Which protocol secures web traffic with encryption over HTTPS?', options: ['FTP', 'SMTP', 'TLS / SSL', 'ARP'], correctIndex: 2 },
  { id: 'te5', category: 'Technology', difficulty: 'HARD', prompt: 'What time complexity describes binary search on a sorted array of N items?', options: ['O(1)', 'O(log N)', 'O(N)', 'O(N log N)'], correctIndex: 1 },
  { id: 'te6', category: 'Technology', difficulty: 'HARD', prompt: 'Which year was the original Ethernet IEEE 802.3 standard published?', options: ['1973', '1983', '1991', '1995'], correctIndex: 1 },

  // Entertainment
  { id: 'en1', category: 'Entertainment', difficulty: 'EASY', prompt: 'Which animated studio created "Spirited Away" and "My Neighbor Totoro"?', options: ['Pixar', 'DreamWorks', 'Studio Ghibli', 'Illumination'], correctIndex: 2 },
  { id: 'en2', category: 'Entertainment', difficulty: 'EASY', prompt: 'How many strings does a standard acoustic guitar have?', options: ['4', '5', '6', '8'], correctIndex: 2 },
  { id: 'en3', category: 'Entertainment', difficulty: 'MEDIUM', prompt: 'Which instrument belongs to the woodwind family despite being made of brass?', options: ['Trumpet', 'Trombone', 'Saxophone', 'French Horn'], correctIndex: 2 },
  { id: 'en4', category: 'Entertainment', difficulty: 'MEDIUM', prompt: 'Which fictional kingdom is the main setting of "Black Panther"?', options: ['Genosha', 'Wakanda', 'Sokovia', 'Atlantis'], correctIndex: 1 },
  { id: 'en5', category: 'Entertainment', difficulty: 'HARD', prompt: 'In music theory, what interval spans 7 semitones above the root note?', options: ['Perfect Fourth', 'Tritone', 'Perfect Fifth', 'Major Sixth'], correctIndex: 2 },
  { id: 'en6', category: 'Entertainment', difficulty: 'HARD', prompt: 'Which film won the very first Academy Award for Best Animated Feature?', options: ['Monsters, Inc.', 'Shrek', 'Spirited Away', 'Finding Nemo'], correctIndex: 1 },
];

