import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  CHAT_BUBBLE_SKINS,
  VIP_FREE_BUBBLE_MIN_LEVEL,
  getChatBubbleSkin,
  type OwnedChatBubbleRecord,
} from '../src/config/chatBubbles';
import { getRoomRoleLimitsForLevel } from '../src/config/roomConfig';
import { getCumulativeRoomPointsForLevel } from '../src/config/levelConfig';
import {
  QUIZ_BATTLE_QUESTIONS,
} from '../src/config/gamesConfig.ts';
import {
  computeBffBondLevel,
  getBffTagEffectiveBondPoints,
} from '../src/config/bffConfig.ts';
import type {
  AdminAuditLog,
  AdminQuizQuestionRecord,
  AdminRole,
  AnimatedFrameItem,
  BatchDefinitionRecord,
  BatchManagementPermissionGrant,
  BffBondActivityRecord,
  BffBondRecord,
  CharmProgressionRecord,
  CharmTier,
  ChatBubbleGrantLogRecord,
  CoinLedgerEntry,
  CoinLedgerEntryType,
  CoinPackage,
  CoupleBackgroundPreset,
  CoupleGiftRecord,
  DailyLoginStatusPayload,
  DailyTaskChestStatus,
  DailyTaskItem,
  DivorceRecord,
  GameAnnouncementRecord,
  GameAssetToggleConfig,
  GameConfigState,
  GameCrashLogRecord,
  GameMatchRecord,
  GameSuspiciousActivityRecord,
  GameTournamentRecord,
  GiftItem,
  GiftReturnRewardConfig,
  GiftReturnRewardRecord,
  GiftStoreCategory,
  GiftTransaction,
  GuardLedgerRecord,
  GuardPairRecord,
  LevelPointsLedgerRecord,
  LevelPointsMigrationLog,
  LevelUpEventPayload,
  MarriageConfig,
  MarriageProposalRecord,
  MarriageRecord,
  ModerationReport,
  OfficialMessageCategory,
  OfficialMessageRecord,
  OwnedProfileFrame,
  PackageInventoryItem,
  PaymentMethod,
  PaymentRequest,
  ProfileVisitorRecord,
  RankingCategory,
  RankingEntry,
  RankingMyRank,
  RankingPeriod,
  RechargeOrderRecord,
  RelationshipTagRequestRecord,
  RivoEvent,
  RivoFamilyRecord,
  RivoUserRecord,
  RoomExpHistoryRecord,
  RoomLevelThresholdConfig,
  RoomSeat,
  SupportTicketRecord,
  TimedAchievementTagRecord,
  UnifiedPaymentOrder,
  UserLevelHistoryRecord,
  VipNameColorOption,
  VipPaymentRecord,
  VipPointsHistoryRecord,
  VipSubscriptionPlan,
  VipSubscriptionRecord,
  VipTierConfig,
  VoiceRoom,
  WalletRecord,
  WalletTransaction,
  WeddingRecord,
  WeddingRingItem,
} from '../src/types/rivo.ts';
import {
  awardDailyTaskBonusLevelPoints,
  ensureUserPointsInitialized,
  runOneTimeLevelPointsMigration,
} from './levelService.ts';
import { backfillGuardPairsIfNeeded } from './guardService.ts';
import { backfillBffBondsIfNeeded, buildBffPairKey } from './bffBondService.ts';
import {
  FAMILY_CONFIG,
  getFamilyLevelConfig,
  getIstWeekKey,
} from '../src/config/familyConfig.ts';
import {
  OFFICIAL_28_GIFTS,
  resolveGiftAnimationTier5,
  resolveGiftRarity,
  resolveGiftUnitCharm,
  resolveGiftUnitCoinReward,
} from '../src/config/giftsConfig.ts';
import {
  DEFAULT_PAYMENT_MODE,
  OFFICIAL_RECHARGE_PACKS,
  PACK_ACHIEVEMENT_TAGS,
  RIVO_ECONOMY_CONFIG,
  SLOW_VIP_LEVEL_THRESHOLDS,
  VIP_GIFT_COINS_PER_POINT,
  calculateGiftReturnBounds,
  computeSlowVipLevelFromPoints,
  getEffectiveVipLevel,
  getEligibleFreeGiftById,
  getPackAchievementTagForPack,
  getSafeFrameId,
  hasActiveVip,
  isVipOnlyFrame,
  resolveFreeGiftReceiverCharm,
  type PackAchievementTagSpec,
  type PaymentMode,
  type RechargeCoinPack,
} from '../src/config/economyConfig.ts';
import {
  DAILY_LOGIN_REWARDS,
  DAILY_TASK_CHESTS,
  DAILY_TASK_DEFS,
  DAY1_BONUS_CHOICES,
  DAY_MS,
  REFERRAL_CONFIG,
  getIstDateKey,
  getIstDayStartMs,
  getIstPeriodBoundsMs,
  getMsUntilNextIstMidnight,
  getPreviousIstDateKey,
} from '../src/config/dailyRewardsConfig.ts';
import { resolveCpHeartAsset, resolveTagAsset } from '../src/config/tagAssets.ts';
import { getWritableDataDir } from './runtimePaths.ts';
import {
  fetchRemoteStoreJson,
  isRemoteStateStoreConfigured,
  saveRemoteStoreJson,
} from './remoteStateSync.ts';
import { recordStoreWrite } from './perfMonitor.ts';
import {
  appendAuditLogPg,
  applyWalletDeltaPg,
  checkPostgresHealth,
  claimIdempotencyKeyPg,
  claimUtrPg,
  closePostgresPool,
  getMigrationVerificationPg,
  hasIdempotencyKeyPg,
  hasUtrPg,
  initPostgresIfConfigured,
  isPostgresConnected,
  releaseIdempotencyKeyPg,
  releaseUtrPg,
  type AtomicWalletDeltaResult,
  type MigrationVerificationReport,
  type PostgresHealthReport,
} from './postgresRepo.ts';

export const BOOTSTRAPPED_SUPER_ADMIN_EMAIL = 'i43644464@gmail.com';

const DATA_DIR = getWritableDataDir();
const STORE_PATH = path.join(DATA_DIR, 'rivo-store.json');
let remoteStoreDirty = false;
let lastRemoteHydrateAtMs = 0;
let dataDirEnsured = false;
let deferredSaveTimer: ReturnType<typeof setTimeout> | null = null;
let deferredSaveDeadlineMs = 0;
let pendingLocalDirty = false;

export interface UserActiveSessionRecord {
  uid: string;
  activeSessionId: string;
  activeDeviceId: string;
  deviceLabel: string;
  deviceModel: string;
  browser: string;
  isMobile: boolean;
  country: string;
  ipHash: string;
  issuedAtMs: number;
  lastActiveAtMs: number;
  /** Rejects Firebase ID tokens issued strictly before this epoch-second timestamp */
  revokedBeforeTokenIatSec: number;
  updatedAt: string;
}

export interface PersistedStore {
  users: Record<string, RivoUserRecord>;
  wallets: Record<string, WalletRecord>;
  walletTransactions: WalletTransaction[];
  usedIdempotencyKeys: Record<string, { resultId: string; createdAt: string }>;
  usedUtrs: Record<string, string>; // normalized UTR -> paymentRequestId
  paymentMethods: PaymentMethod[];
  paymentRequests: PaymentRequest[];
  rechargeOrders: RechargeOrderRecord[];
  unifiedOrders: UnifiedPaymentOrder[];
  coinLedger: CoinLedgerEntry[];
  officialMessages: OfficialMessageRecord[];
  freeGameDailyRewards: Record<string, Record<string, number>>; // uid -> { YYYY-MM-DD -> earnedCoins }
  migrationsCompleted: Record<string, { completedAt: string; migratedUsers: number; totalMigratedCoins: number }>;
  coinPackages: CoinPackage[];
  gifts: GiftItem[];
  giftTransactions: GiftTransaction[];
  giftRewardConfig: GiftReturnRewardConfig;
  giftRewardHistory: GiftReturnRewardRecord[];
  charmHistory: CharmProgressionRecord[];
  vipTiers: VipTierConfig[];
  vipPayments: VipPaymentRecord[];
  vipSubscriptions: VipSubscriptionRecord[];
  roomLevelConfig: RoomLevelThresholdConfig[];
  awardedExpKeys: Record<string, string>; // idempotency key -> ISO timestamp
  rooms: Record<string, VoiceRoom & { passwordHash?: string | null; ownerTemporarilyOffline?: boolean }>;
  events: RivoEvent[];
  reports: ModerationReport[];
  adminRoles: Record<string, AdminRole>;
  auditLogs: AdminAuditLog[];
  gameMatches: GameMatchRecord[];
  blockedUsers: Record<string, string[]>; // blockerUid -> blockedUids[]
  roomInvites?: import('../src/types/rivo').RoomInviteRecord[];
  recentCoPlayers?: Record<string, { uid: string; metAtMs: number }[]>; // uid -> recently met players
  userSessions?: Record<string, UserActiveSessionRecord>; // uid -> single active session record
  globalGiftNotifications?: import('../src/config/bigGiftConfig').GlobalGiftNotificationRecord[];
  systemNotifications: {
    id: string;
    targetUid: string | 'ALL';
    title: string;
    body: string;
    type: 'SYSTEM' | 'EVENT' | 'VIP' | 'GIFT' | 'PAYMENT' | 'MARRIAGE' | 'SUPPORT';
    createdAt: string;
  }[];
  supportTickets: SupportTicketRecord[];
  rivoIdSequence: number;
  permanentRoomSequence: number;
  taskClaims: Record<string, Record<string, string>>; // uid -> { [taskClaimKey]: claimedAtIso }
  profileVisitors: Record<string, ProfileVisitorRecord[]>; // targetUid -> recent visitors
  dailyActivity: Record<
    string,
    {
      dayKey: string;
      roomsJoined: number;
      roomsFollowed?: number;
      gamesPlayed: number;
      giftsSent: number;
      chatMessages: number;
      roomMinutes?: number;
    }
  >;
  discoverContributions?: {
    id: string;
    uid: string;
    username: string;
    category: string;
    message: string;
    createdAt: string;
  }[];
  referralDailyCounts?: Record<string, Record<string, number>>; // inviterUid -> { istDateKey -> count }
  dailyFreeCoinsEarned?: Record<
    string,
    Record<string, { total: number; sources: Record<string, number> }>
  >; // uid -> { istDateKey -> { total, sources } }
  marriages: Record<string, MarriageRecord>;
  marriageProposals: MarriageProposalRecord[];
  relationshipTagRequests: RelationshipTagRequestRecord[];
  bffBreakRequests?: import('../src/types/rivo').BffBreakRequestRecord[];
  bffBonds?: Record<string, BffBondRecord>;
  bffBondActivity?: BffBondActivityRecord[];
  weddings: Record<string, WeddingRecord>;
  divorces: DivorceRecord[];
  coupleGifts: CoupleGiftRecord[];
  marriageConfig: MarriageConfig;
  ringCatalog: WeddingRingItem[];
  vipPointsHistory: VipPointsHistoryRecord[];
  roomExpHistory: RoomExpHistoryRecord[];
  userLevelHistory: UserLevelHistoryRecord[];
  levelPointsLedger: LevelPointsLedgerRecord[];
  levelPointsMigrationV1?: LevelPointsMigrationLog | null;
  levelPointsMigrationV2?: LevelPointsMigrationLog | null;
  guardPairs: Record<string, GuardPairRecord>;
  guardLedger: GuardLedgerRecord[];
  userPackageItems: Record<string, PackageInventoryItem[]>;
  kartGarages?: Record<string, any>;
  userOwnedFrames: Record<string, OwnedProfileFrame[]>;
  userOwnedChatBubbles: Record<string, OwnedChatBubbleRecord[]>;
  userOwnedEntrances?: Record<string, import('../src/types/rivo').OwnedShopEntranceRecord[]>;
  userOwnedWallpapers?: Record<string, import('../src/types/rivo').OwnedShopWallpaperRecord[]>;
  roomLastFullScreenEntranceAt?: Record<string, number>;
  chatBubbleGrantLogs?: ChatBubbleGrantLogRecord[];
  gameConfig: GameConfigState;
  families: RivoFamilyRecord[];
  familyLeaveCooldownUntilMs?: Record<string, number>;
  worldFamilyNews?: import('../src/types/rivo').FamilyWorldNewsItem[];
  lastWeeklyFamilyRankingSettlementKey?: string | null;
  batchDefinitions: BatchDefinitionRecord[];
  batchManagementPermissions: Record<string, BatchManagementPermissionGrant>;
  userCollectibleBadges?: Record<string, import('../src/types/rivo').UserCollectibleBadgesState>;
  collectibleEventBadgeGrants?: import('../src/types/rivo').CollectibleEventBadgeGrant[];
  moments?: import('../src/types/rivo').MomentRecord[];
  userFollows?: Record<string, string[]>; // uid -> followed/friend uids
  profileMediaData?: Record<string, { mimeType: string; base64: string; updatedAt: string }>;
  gameProfiles?: Record<
    string,
    {
      dayKey: string;
      playedToday: number;
      wonToday: number;
      claimedMissionIds: string[];
      currentWinStreak: number;
      bestWinStreak: number;
      streakBonusDayKey: string;
      streakBonusEarnedToday: number;
      voxelCharacter?: Record<string, unknown>;
      favoriteGameIds?: string[];
      dailyQuizLastDate?: string;
      statsByGame?: Record<string, import('../src/types/rivo').UserPerGameStats>;
      fishingRecords?: Record<string, { caughtCount: number; maxWeightKg: number; name: string; rarity: string }>;
    }
  >;
  quizQuestions?: AdminQuizQuestionRecord[];
  gameTournaments?: GameTournamentRecord[];
  gameAnnouncements?: GameAnnouncementRecord[];
  gameSuspiciousLogs?: GameSuspiciousActivityRecord[];
  gameCrashLogs?: GameCrashLogRecord[];
  gameAssetConfig?: GameAssetToggleConfig;
  weeklyGameLeaderboard?: Record<
    string,
    Record<
      string,
      Record<
        string,
        {
          uid: string;
          username: string;
          avatarUrl: string;
          wins: number;
          points: number;
          bestScore: number;
          prizesWonCoins?: number;
        }
      >
    >
  >;
  appConfig: {
    welcomeBackInactivityDays: number;
    maintenanceMode?: boolean;
    maintenanceMessage?: string;
    featureFlags?: {
      voiceRoomsEnabled: boolean;
      gamesEnabled: boolean;
      communityGiftsEnabled: boolean;
      familiesEnabled: boolean;
      marriageEnabled: boolean;
      dailyRewardsEnabled: boolean;
      newRegistrationsEnabled: boolean;
    };
  };
}

export const DEFAULT_APP_FEATURE_FLAGS = {
  voiceRoomsEnabled: true,
  gamesEnabled: true,
  communityGiftsEnabled: true,
  familiesEnabled: true,
  marriageEnabled: true,
  dailyRewardsEnabled: true,
  newRegistrationsEnabled: true,
};

export const DEFAULT_PROFILE_COVER = '/assets/images/rivo_profile_cover_default_1795608069917.jpg';
export const VIP_COINS_PER_POINT = VIP_GIFT_COINS_PER_POINT;
export const FAMILY_CREATION_FEE_COINS = FAMILY_CONFIG.creationFeeCoins;

export const VIP_NAME_COLOR_OPTIONS: VipNameColorOption[] = [
  {
    id: '#FFFFFF',
    label: 'Classic Pure White',
    minVipLevel: 0,
    isMetallic: false,
    previewGradient: 'linear-gradient(135deg, #FFFFFF, #E2E8F0)',
  },
  {
    id: 'vip_metallic_gold',
    label: 'Metallic Gold Shine',
    minVipLevel: 3,
    isMetallic: true,
    cssClass: 'rivo-vip-gold-name',
    previewGradient: 'linear-gradient(110deg, #B8860B 0%, #F5C451 35%, #FFF8D6 55%, #D99B16 80%, #FFE28A 100%)',
  },
  {
    id: 'vip_royal_sapphire',
    label: 'Electric Sapphire Shine',
    minVipLevel: 3,
    isMetallic: true,
    cssClass: 'rivo-vip-sapphire-name',
    previewGradient: 'linear-gradient(110deg, #1E88E5 0%, #38B6FF 40%, #E0F7FF 55%, #00B4D8 80%, #38B6FF 100%)',
  },
  {
    id: 'vip_amethyst_glow',
    label: 'Royal Amethyst Shine',
    minVipLevel: 5,
    isMetallic: true,
    cssClass: 'rivo-vip-amethyst-name',
    previewGradient: 'linear-gradient(110deg, #9333EA 0%, #C084FC 40%, #F5E1FF 55%, #A855F7 80%, #E9D5FF 100%)',
  },
  {
    id: 'vip_rose_platinum',
    label: 'Rose Platinum Shine',
    minVipLevel: 7,
    isMetallic: true,
    cssClass: 'rivo-vip-rose-name',
    previewGradient: 'linear-gradient(110deg, #E11D48 0%, #FB7185 40%, #FFE4EC 55%, #F43F5E 80%, #FDA4AF 100%)',
  },
  {
    id: 'vip_emerald_jade',
    label: 'Imperial Emerald Shine',
    minVipLevel: 9,
    isMetallic: true,
    cssClass: 'rivo-vip-emerald-name',
    previewGradient: 'linear-gradient(110deg, #059669 0%, #34D399 40%, #D1FAE5 55%, #10B981 80%, #6EE7B7 100%)',
  },
];

// Official slower cumulative lifetime VIP 1–15 progression thresholds (recharges + small gift bonus)
export const VIP_LEVEL_THRESHOLDS: Record<number, number> = { ...SLOW_VIP_LEVEL_THRESHOLDS };

export const ADVANCED_ROOM_ROLE_LIMITS: Record<
  number,
  { maxAdmins: number; maxCoOwners: number }
> = {
  1: getRoomRoleLimitsForLevel(1),
  2: getRoomRoleLimitsForLevel(2),
  3: getRoomRoleLimitsForLevel(3),
  4: getRoomRoleLimitsForLevel(4),
  5: getRoomRoleLimitsForLevel(5),
  6: getRoomRoleLimitsForLevel(6),
  7: getRoomRoleLimitsForLevel(7),
  8: getRoomRoleLimitsForLevel(8),
  9: getRoomRoleLimitsForLevel(9),
  10: getRoomRoleLimitsForLevel(10),
};

export function buildDefaultRoomLevelConfig(): RoomLevelThresholdConfig[] {
  return Array.from({ length: 10 }, (_, idx) => {
    const level = idx + 1;
    const limits = ADVANCED_ROOM_ROLE_LIMITS[level];
    return {
      level,
      maxAdmins: limits.maxAdmins,
      maxCoOwners: limits.maxCoOwners,
      // Canonical progressive thresholds: Lv.1=0, Lv.2=20,000, Lv.3=50,000, Lv.4=90,000... (infinite beyond Lv.10)
      requiredExp: getCumulativeRoomPointsForLevel(level),
      updatedAt: null,
      updatedBy: null,
    };
  });
}

// Official INR-Only VIP Membership Plans (never sold or priced in RIVO coins)
export const OFFICIAL_VIP_PLANS: VipSubscriptionPlan[] = [
  { id: 'vip_15d', label: '15 Days', durationDays: 15, priceInr: 120 },
  { id: 'vip_1m', label: '1 Month', durationDays: 30, priceInr: 199, badgeTag: 'Popular' },
  { id: 'vip_3m', label: '3 Months', durationDays: 90, priceInr: 499 },
  { id: 'vip_6m', label: '6 Months', durationDays: 180, priceInr: 899, badgeTag: 'Save 25%' },
  { id: 'vip_12m', label: '12 Months', durationDays: 365, priceInr: 1499, badgeTag: 'Best Value' },
];

// All ranges and probabilities remain unconfigured (null / disabled) until explicitly set by Super Admin
export function buildDefaultGiftRewardConfig(): GiftReturnRewardConfig {
  return {
    coinRewardsEnabled: false,
    charmRewardsEnabled: false,
    coinProbabilityPct: null,
    minCoinReward: null,
    maxCoinReward: null,
    charmProbabilityPct: null,
    minCharmReward: null,
    maxCharmReward: null,
    priceRules: [],
    antiFarming: {
      blockSelfGifting: true,
      minGiftPriceForReward: null,
      maxRewardsPerRecipientPerHour: null,
      maxRewardsPerSenderPairPerHour: null,
      cooldownSecondsPerPair: null,
    },
    updatedBy: null,
    updatedAt: null,
  };
}

export const DEFAULT_COUPLE_BACKGROUNDS: CoupleBackgroundPreset[] = [
  {
    id: 'bg_romantic_night',
    name: 'Starlit Penthouse Suite',
    category: 'ROMANTIC',
    imageUrl: '/assets/images/couple_home_romantic_night_1795944970061.jpg',
    description: 'Moonlit penthouse interior with warm candlelight, rose petals, and city starlight.',
    enabled: true,
  },
  {
    id: 'bg_royal_wedding',
    name: 'Royal Wedding Palace',
    category: 'ROYAL',
    imageUrl: '/assets/images/wedding_hall_royal_stage_1795690802342.jpg',
    description: 'Velvet floral archway, crystal chandeliers, and warm golden ballroom shimmer.',
    enabled: true,
  },
  {
    id: 'bg_romantic_blossom',
    name: 'Romantic Blossom',
    category: 'ROMANTIC',
    imageUrl: '/assets/images/couple_bg_romantic_blossom_1795690802531.jpg',
    description: 'Floating pink rose petals and luminous twilight blossom canopy.',
    enabled: true,
  },
  {
    id: 'bg_purple_galaxy',
    name: 'Purple Galaxy',
    category: 'GALAXY',
    imageUrl: '/assets/images/couple_bg_purple_galaxy_1795690804101.jpg',
    description: 'Velvet violet nebula starlight with glowing twin constellation arcs.',
    enabled: true,
  },
  {
    id: 'bg_black_gold',
    name: 'Black & Gold Sovereign',
    category: 'BLACK_GOLD',
    imageUrl: '/assets/images/couple_bg_black_gold_1795690805692.jpg',
    description: 'Obsidian marble salon illuminated by champagne gold light beams.',
    enabled: true,
  },
];

export const ANIMATED_FRAME_DURATION_DAYS = 3;

/**
 * VIP-Included Animated Profile Frames.
 * Displayed inside Shop > Frames with a crown chip ("Included with VIP N").
 * Automatically unlocked & equippable while VIP is active at or above minVipLevel,
 * and deactivated automatically if VIP expires.
 */
export const VIP_EXCLUSIVE_ANIMATED_FRAMES: AnimatedFrameItem[] = [
  {
    id: 'vip_gold_laurel',
    name: 'VIP Sovereign Laurel',
    imageUrl: '/assets/frames/vip_gold_laurel.png',
    tier: 'VIP',
    priceCoins: 0,
    durationDays: 0,
    accentColor: '#FBBF24',
    glowColor: 'rgba(245, 196, 81, 0.70)',
    animationStyle: 'SHIMMER',
    description: '24K gilded laurel wreath with amethyst gem crest — included free with VIP 1+.',
    minVipLevel: 1,
  },
  {
    id: 'vip_royal_lion_crown',
    name: 'Imperial VIP Lion Crown',
    imageUrl: '/assets/frames/vip_royal_lion_crown.png',
    tier: 'VIP',
    priceCoins: 0,
    durationDays: 0,
    accentColor: '#F5C451',
    glowColor: 'rgba(168, 85, 247, 0.72)',
    animationStyle: 'ROYAL',
    description: 'Crowned twin golden lions & amethyst energy swirl — included free with VIP 8+.',
    minVipLevel: 8,
  },
];

/**
 * SHOP Animated Profile Frames (11 non-VIP frames from uploaded collection).
 * Priced 500 to 1,500 RIVO Coins, 3 days validity per purchase (stackable on repeat purchase).
 * Zero VIP frames appear here.
 */
export const OFFICIAL_SHOP_ANIMATED_FRAMES: AnimatedFrameItem[] = [
  {
    id: 'frame_ocean_wave',
    name: 'Ocean Wave Crest',
    imageUrl: '/assets/frames/frame_ocean_wave.png',
    tier: 'SHOP',
    priceCoins: 500,
    durationDays: ANIMATED_FRAME_DURATION_DAYS,
    accentColor: '#38B6FF',
    glowColor: 'rgba(56, 182, 255, 0.65)',
    animationStyle: 'SHIMMER',
    description: 'Rolling sapphire ocean waves & golden yacht silhouette.',
  },
  {
    id: 'frame_tropical_sunset',
    name: 'Tropical Sunset Halo',
    imageUrl: '/assets/frames/frame_tropical_sunset.png',
    tier: 'SHOP',
    priceCoins: 600,
    durationDays: ANIMATED_FRAME_DURATION_DAYS,
    accentColor: '#F59E0B',
    glowColor: 'rgba(245, 158, 11, 0.62)',
    animationStyle: 'PULSE',
    description: 'Golden horizon sunset framed with emerald palms & crimson hibiscus.',
  },
  {
    id: 'frame_frost_crystal',
    name: 'Glacial Frost Crystal',
    imageUrl: '/assets/frames/frame_frost_crystal.png',
    tier: 'SHOP',
    priceCoins: 700,
    durationDays: ANIMATED_FRAME_DURATION_DAYS,
    accentColor: '#60A5FA',
    glowColor: 'rgba(96, 165, 250, 0.7)',
    animationStyle: 'FROST',
    description: 'Crystalline winter snowflakes & shimmering ice shards.',
  },
  {
    id: 'frame_pink_heart_rose',
    name: 'Velvet Rose Hearts',
    imageUrl: '/assets/frames/frame_pink_heart_rose.png',
    tier: 'SHOP',
    priceCoins: 800,
    durationDays: ANIMATED_FRAME_DURATION_DAYS,
    accentColor: '#EC4899',
    glowColor: 'rgba(236, 72, 153, 0.68)',
    animationStyle: 'PULSE',
    description: 'Luminous pink crystal hearts & blooming crimson roses.',
  },
  {
    id: 'frame_neon_headphone',
    name: 'Neon Pulse DJ',
    imageUrl: '/assets/frames/frame_neon_headphone.png',
    tier: 'SHOP',
    priceCoins: 900,
    durationDays: ANIMATED_FRAME_DURATION_DAYS,
    accentColor: '#A855F7',
    glowColor: 'rgba(168, 85, 247, 0.72)',
    animationStyle: 'PULSE',
    description: 'Cyberpunk equalizer bars with glowing neon DJ headphones.',
  },
  {
    id: 'frame_crescent_starlight',
    name: 'Crescent Starlight',
    imageUrl: '/assets/frames/frame_crescent_starlight.png',
    tier: 'SHOP',
    priceCoins: 1000,
    durationDays: ANIMATED_FRAME_DURATION_DAYS,
    accentColor: '#38BDF8',
    glowColor: 'rgba(56, 189, 248, 0.7)',
    animationStyle: 'STARLIGHT',
    description: 'Golden crescent moon resting above dreamlike starlight clouds.',
  },
  {
    id: 'frame_butterfly_crystal',
    name: 'Amethyst Butterfly',
    imageUrl: '/assets/frames/frame_butterfly_crystal.png',
    tier: 'SHOP',
    priceCoins: 1100,
    durationDays: ANIMATED_FRAME_DURATION_DAYS,
    accentColor: '#C084FC',
    glowColor: 'rgba(192, 132, 252, 0.72)',
    animationStyle: 'STARLIGHT',
    description: 'Iridescent violet butterflies & luminous blossom petals.',
  },
  {
    id: 'frame_silver_angel_wings',
    name: 'Silver Angel Wings',
    imageUrl: '/assets/frames/frame_silver_angel_wings.png',
    tier: 'SHOP',
    priceCoins: 1200,
    durationDays: ANIMATED_FRAME_DURATION_DAYS,
    accentColor: '#E2E8F0',
    glowColor: 'rgba(147, 197, 253, 0.72)',
    animationStyle: 'SHIMMER',
    description: 'Radiant feathered platinum wings crowned with sapphire gems.',
  },
  {
    id: 'frame_ice_dragon',
    name: 'Frost Dragon Coil',
    imageUrl: '/assets/frames/frame_ice_dragon.png',
    tier: 'SHOP',
    priceCoins: 1350,
    durationDays: ANIMATED_FRAME_DURATION_DAYS,
    accentColor: '#38B6FF',
    glowColor: 'rgba(56, 182, 255, 0.78)',
    animationStyle: 'FROST',
    description: 'Fierce sapphire ice dragon coiled around a gilded diamond ring.',
  },
  {
    id: 'frame_phoenix_flame',
    name: 'Solar Phoenix Flame',
    imageUrl: '/assets/frames/frame_phoenix_flame.png',
    tier: 'SHOP',
    priceCoins: 1450,
    durationDays: ANIMATED_FRAME_DURATION_DAYS,
    accentColor: '#F97316',
    glowColor: 'rgba(249, 115, 22, 0.78)',
    animationStyle: 'FLAME',
    description: 'Blazing golden phoenix wings surging with crimson ruby fire.',
  },
  {
    id: 'frame_royal_lion',
    name: 'RIVO Crowned Lions',
    imageUrl: '/assets/frames/frame_royal_lion.png',
    tier: 'SHOP',
    priceCoins: 1500,
    durationDays: ANIMATED_FRAME_DURATION_DAYS,
    accentColor: '#F5C451',
    glowColor: 'rgba(245, 196, 81, 0.78)',
    animationStyle: 'ROYAL',
    description: 'Twin golden RIVO guardian lions topped with a jeweled royal crown.',
  },
];

export const ALL_ANIMATED_FRAMES: AnimatedFrameItem[] = [
  ...OFFICIAL_SHOP_ANIMATED_FRAMES,
  ...VIP_EXCLUSIVE_ANIMATED_FRAMES,
];

export function isVipExclusiveFrameId(frameId: string | null | undefined): boolean {
  if (!frameId) return false;
  if (VIP_EXCLUSIVE_ANIMATED_FRAMES.some((f) => f.id === frameId)) return true;
  return isVipOnlyFrame(frameId);
}

export function buildDefaultQuizQuestions(): AdminQuizQuestionRecord[] {
  const now = new Date().toISOString();
  return QUIZ_BATTLE_QUESTIONS.map((q) => ({
    id: q.id,
    category: q.category,
    difficulty: q.difficulty || 'MEDIUM',
    prompt: q.prompt,
    options: [...q.options] as [string, string, string, string],
    correctIndex: q.correctIndex,
    approved: true,
    createdBy: 'system',
    createdAt: now,
  }));
}

export function buildDefaultCentralGameRules(): GameConfigState['gameRules'] {
  return {
    space_traitor: { enabled: true, minPlayers: 4, maxPlayers: 10, turnTimeoutSec: 30, offlineForfeitSec: 30, pauseAllowed: true, defaultVisibility: 'PUBLIC', allowPrivate: true, allowPublic: true, matchDurationSec: 600, voiceEnabled: true, allowedModes: ['FREE', 'PAID'] },
    ludo_royale: { enabled: true, minPlayers: 2, maxPlayers: 4, turnTimeoutSec: 15, offlineForfeitSec: 30, pauseAllowed: true, defaultVisibility: 'PUBLIC', allowPrivate: true, allowPublic: true, matchDurationSec: 600, voiceEnabled: true, allowedModes: ['FREE', 'PAID'] },
    quiz_battle: { enabled: true, minPlayers: 2, maxPlayers: 4, turnTimeoutSec: 15, offlineForfeitSec: 30, pauseAllowed: true, defaultVisibility: 'PUBLIC', allowPrivate: true, allowPublic: true, matchDurationSec: 240, voiceEnabled: true, allowedModes: ['FREE', 'PAID'] },
    carrom_adda: { enabled: true, minPlayers: 2, maxPlayers: 4, turnTimeoutSec: 30, offlineForfeitSec: 30, pauseAllowed: true, defaultVisibility: 'PUBLIC', allowPrivate: true, allowPublic: true, matchDurationSec: 600, voiceEnabled: true, allowedModes: ['FREE', 'PAID'] },
    pool_8ball: { enabled: true, minPlayers: 2, maxPlayers: 2, turnTimeoutSec: 30, offlineForfeitSec: 30, pauseAllowed: true, defaultVisibility: 'PUBLIC', allowPrivate: true, allowPublic: true, matchDurationSec: 600, voiceEnabled: true, allowedModes: ['FREE', 'PAID'] },
    chess_duel: { enabled: true, minPlayers: 2, maxPlayers: 2, turnTimeoutSec: 45, offlineForfeitSec: 30, pauseAllowed: true, defaultVisibility: 'PUBLIC', allowPrivate: true, allowPublic: true, matchDurationSec: 300, voiceEnabled: true, allowedModes: ['FREE', 'PAID'] },
    lucky_fishing: { enabled: true, minPlayers: 2, maxPlayers: 4, turnTimeoutSec: 30, offlineForfeitSec: 30, pauseAllowed: true, defaultVisibility: 'PUBLIC', allowPrivate: true, allowPublic: true, matchDurationSec: 300, voiceEnabled: true, allowedModes: ['FREE', 'PAID'] },
    kart_smash: { enabled: true, minPlayers: 2, maxPlayers: 6, turnTimeoutSec: 30, offlineForfeitSec: 30, pauseAllowed: true, defaultVisibility: 'PUBLIC', allowPrivate: true, allowPublic: true, matchDurationSec: 240, voiceEnabled: true, allowedModes: ['FREE', 'PAID'] },
  };
}

export function buildDefaultGameConfig(): GameConfigState {
  return {
    entryModes: [
      { id: 'mode_free', entryFeeCoins: 0, winningPrizeCoins: 0, enabled: true, label: 'Friendly Match (Free)' },
      { id: 'mode_10', entryFeeCoins: 10, winningPrizeCoins: 50, enabled: true, label: '10 Coins → Win 50' },
      { id: 'mode_25', entryFeeCoins: 25, winningPrizeCoins: 100, enabled: true, label: '25 Coins → Win 100' },
      { id: 'mode_50', entryFeeCoins: 50, winningPrizeCoins: 200, enabled: true, label: '50 Coins → Win 200' },
      { id: 'mode_100', entryFeeCoins: 100, winningPrizeCoins: 400, enabled: true, label: '100 Coins → Win 400' },
      { id: 'mode_250', entryFeeCoins: 250, winningPrizeCoins: 1000, enabled: true, label: '250 Coins → Win 1,000' },
      { id: 'mode_500', entryFeeCoins: 500, winningPrizeCoins: 2000, enabled: true, label: '500 Coins → Win 2,000' },
    ],
    platformRewardPoolBalance: 250_000,
    minPlayers: 2,
    maxPlayers: 4,
    voiceChatGlobalEnabled: true,
    gameRules: buildDefaultCentralGameRules(),
    updatedBy: null,
    updatedAt: null,
  };
}

/**
 * The 7 generic SVG rings that were previously auto-added and are now permanently removed.
 * Retained ONLY as a lookup table for the one-time refund & couple-ring safety migration.
 */
export const REMOVED_GENERIC_RINGS_REFUND_MAP: Record<
  string,
  { name: string; priceCoins: number }
> = {
  ring_velvet_promise: { name: 'Velvet Promise', priceCoins: 10_000 },
  ring_golden_daisy: { name: 'Golden Daisy', priceCoins: 25_000 },
  ring_sapphire_teardrop: { name: 'Sapphire Teardrop', priceCoins: 120_000 },
  ring_aurora_crown: { name: 'Aurora Crown', priceCoins: 650_000 },
  ring_crimson_phoenix: { name: 'Crimson Phoenix', priceCoins: 3_200_000 },
  ring_celestial_seraph: { name: 'Celestial Seraph', priceCoins: 15_000_000 },
  ring_eternal_sovereign: { name: 'Eternal Sovereign', priceCoins: 25_000_000 },
};

export const DEFAULT_WEDDING_RINGS: WeddingRingItem[] = [
  // Official RIVO 25-Ring Real-Artwork PNG Collection (every ring backed by /public/assets/rings/{ringId}.png)
  { ringId: 'ring_celestial_crown', name: 'Celestial Crown', tier: 'Classic', accentColor: '#38B6FF', secondaryColor: '#E2E8F0', gemStyle: 'CROWN', priceCoins: 50000, description: 'Sapphire crystal tiara band forged in platinum.', defaultUnlocked: false, spriteIndex: 0 },
  { ringId: 'ring_rose_love', name: 'Rose Love', tier: 'Classic', accentColor: '#F43F5E', secondaryColor: '#FBBF24', gemStyle: 'HEART', priceCoins: 75000, description: 'Sculpted crimson rose set in warm rose gold.', defaultUnlocked: false, spriteIndex: 1 },
  { ringId: 'ring_moonlight_wings', name: 'Moonlight Wings', tier: 'Classic', accentColor: '#A855F7', secondaryColor: '#E9D5FF', gemStyle: 'STARLIGHT', priceCoins: 100000, description: 'Iridescent violet butterfly wings lit by moonstone.', defaultUnlocked: false, spriteIndex: 2 },
  { ringId: 'ring_royal_infinity', name: 'Royal Infinity', tier: 'Classic', accentColor: '#60A5FA', secondaryColor: '#F8FAFC', gemStyle: 'SOLITAIRE', priceCoins: 125000, description: 'Eternal twin-loop platinum infinity diamond.', defaultUnlocked: false, spriteIndex: 3 },
  { ringId: 'ring_black_dragon', name: 'Black Dragon', tier: 'Royal', accentColor: '#EF4444', secondaryColor: '#94A3B8', gemStyle: 'IMPERIAL', priceCoins: 150000, description: 'Obsidian forged dragon crest with ruby eyes.', defaultUnlocked: false, spriteIndex: 4 },
  { ringId: 'ring_ocean_heart', name: 'Ocean Heart', tier: 'Royal', accentColor: '#0EA5E9', secondaryColor: '#BAE6FD', gemStyle: 'HEART', priceCoins: 175000, description: 'Deep-sea cobalt sapphire heart in filigree silver.', defaultUnlocked: false, spriteIndex: 5 },
  { ringId: 'ring_sakura_bloom', name: 'Sakura Bloom', tier: 'Royal', accentColor: '#F472B6', secondaryColor: '#FCE7F3', gemStyle: 'HALO', priceCoins: 200000, description: 'Spring cherry blossoms hand-carved along rose gold.', defaultUnlocked: false, spriteIndex: 6 },
  { ringId: 'ring_phoenix_flame', name: 'Phoenix Flame', tier: 'Royal', accentColor: '#F97316', secondaryColor: '#FDE047', gemStyle: 'CROWN', priceCoins: 250000, description: 'Rising golden phoenix wreathed in ember diamonds.', defaultUnlocked: false, spriteIndex: 7 },
  { ringId: 'ring_galaxy_orbit', name: 'Galaxy Orbit', tier: 'Celestial', accentColor: '#8B5CF6', secondaryColor: '#38BDF8', gemStyle: 'STARLIGHT', priceCoins: 300000, description: 'Luminous nebula orb encircled by stardust rings.', defaultUnlocked: false, spriteIndex: 8 },
  { ringId: 'ring_emerald_royal', name: 'Emerald Royal', tier: 'Royal', accentColor: '#10B981', secondaryColor: '#F5C451', gemStyle: 'CROWN', priceCoins: 350000, description: 'Imperial emerald centerpiece crowned in 24K gold.', defaultUnlocked: false, spriteIndex: 9 },
  { ringId: 'ring_angel_halo', name: 'Angel Halo', tier: 'Celestial', accentColor: '#38BDF8', secondaryColor: '#FDE68A', gemStyle: 'HALO', priceCoins: 400000, description: 'Feathered diamond wings cradling a golden halo.', defaultUnlocked: false, spriteIndex: 10 },
  { ringId: 'ring_crimson_heart', name: 'Crimson Heart', tier: 'Royal', accentColor: '#DC2626', secondaryColor: '#F59E0B', gemStyle: 'HEART', priceCoins: 450000, description: 'Royal ruby heart framed by gold crown arches.', defaultUnlocked: false, spriteIndex: 11 },
  { ringId: 'ring_ice_diamond', name: 'Ice Diamond', tier: 'Celestial', accentColor: '#38B6FF', secondaryColor: '#E0F2FE', gemStyle: 'SOLITAIRE', priceCoins: 500000, description: 'Glacial multi-facet crystalline diamond burst.', defaultUnlocked: false, spriteIndex: 12 },
  { ringId: 'ring_lotus_queen', name: 'Lotus Queen', tier: 'Celestial', accentColor: '#EC4899', secondaryColor: '#FDE047', gemStyle: 'HALO', priceCoins: 600000, description: 'Radiant blooming lotus petals with golden stamen.', defaultUnlocked: false, spriteIndex: 13 },
  { ringId: 'ring_starry_orbit', name: 'Starry Orbit', tier: 'Celestial', accentColor: '#3B82F6', secondaryColor: '#F5C451', gemStyle: 'STARLIGHT', priceCoins: 750000, description: 'Crescent moon and sapphire starlight constellation.', defaultUnlocked: false, spriteIndex: 14 },
  { ringId: 'ring_shadow_wolf', name: 'Shadow Wolf', tier: 'Imperial', accentColor: '#94A3B8', secondaryColor: '#38BDF8', gemStyle: 'IMPERIAL', priceCoins: 1000000, description: 'Alpha silver wolf signet with sapphire gaze.', defaultUnlocked: false, spriteIndex: 15 },
  { ringId: 'ring_royal_peacock', name: 'Royal Peacock', tier: 'Imperial', accentColor: '#14B8A6', secondaryColor: '#F5C451', gemStyle: 'CROWN', priceCoins: 1250000, description: 'Emerald & sapphire peacock plumage in gold.', defaultUnlocked: false, spriteIndex: 16 },
  { ringId: 'ring_crystal_butterfly', name: 'Crystal Butterfly', tier: 'Imperial', accentColor: '#818CF8', secondaryColor: '#F472B6', gemStyle: 'STARLIGHT', priceCoins: 1500000, description: 'Prism crystal monarch wings glistening with light.', defaultUnlocked: false, spriteIndex: 17 },
  { ringId: 'ring_emperor_crown', name: 'Emperor Crown', tier: 'Imperial', accentColor: '#F59E0B', secondaryColor: '#EF4444', gemStyle: 'CROWN', priceCoins: 1800000, description: 'Sovereign ruby-inlaid imperial coronation crown.', defaultUnlocked: false, spriteIndex: 18 },
  { ringId: 'ring_divine_couple', name: 'Divine Couple', tier: 'Imperial', accentColor: '#F5C451', secondaryColor: '#C084FC', gemStyle: 'HEART', priceCoins: 2000000, description: 'Interlocking twin gold bands united by amethyst heart.', defaultUnlocked: false, spriteIndex: 19 },
  { ringId: 'ring_lunar_dragon', name: 'Lunar Dragon', tier: 'Imperial', accentColor: '#FBBF24', secondaryColor: '#E9D5FF', gemStyle: 'IMPERIAL', priceCoins: 2500000, description: 'Celestial gold dragon guarding a luminous moon pearl.', defaultUnlocked: false, spriteIndex: 20 },
  { ringId: 'ring_eternal_galaxy', name: 'Eternal Galaxy', tier: 'Imperial', accentColor: '#7C3AED', secondaryColor: '#38B6FF', gemStyle: 'STARLIGHT', priceCoins: 5000000, description: 'Swirling cosmic spiral galaxy locked inside diamond.', defaultUnlocked: false, spriteIndex: 21 },
  { ringId: 'ring_heavenly_wings', name: 'Heavenly Wings', tier: 'Imperial', accentColor: '#F5C451', secondaryColor: '#93C5FD', gemStyle: 'HALO', priceCoins: 7500000, description: 'Archangel gold wings framing a pristine star sapphire.', defaultUnlocked: false, spriteIndex: 22 },
  { ringId: 'ring_rivo_legend', name: 'RIVO Legend', tier: 'Imperial', accentColor: '#A855F7', secondaryColor: '#F8FAFC', gemStyle: 'IMPERIAL', priceCoins: 10000000, description: 'Iconic RIVO monogram amethyst-platinum legend crest.', defaultUnlocked: false, spriteIndex: 23 },
  { ringId: 'ring_soul_bond', name: 'Soul Bond', tier: 'Mythic', accentColor: '#EC4899', secondaryColor: '#C084FC', gemStyle: 'HEART', priceCoins: 20000000, description: 'The supreme twin glowing neon-crystal soulmate ring.', defaultUnlocked: false, spriteIndex: 24 },
];

const REAL_ARTWORK_RING_ID_SET = new Set(DEFAULT_WEDDING_RINGS.map((r) => r.ringId));

export function findReplacementRealRing(
  targetPriceCoins: number,
  validCatalog: WeddingRingItem[] = DEFAULT_WEDDING_RINGS
): WeddingRingItem {
  const sorted = [...(validCatalog.length ? validCatalog : DEFAULT_WEDDING_RINGS)].sort(
    (a, b) => a.priceCoins - b.priceCoins
  );
  let best = sorted[0];
  let bestDiff = Math.abs(best.priceCoins - targetPriceCoins);
  for (const candidate of sorted) {
    const diff = Math.abs(candidate.priceCoins - targetPriceCoins);
    if (diff < bestDiff || (diff === bestDiff && candidate.priceCoins < best.priceCoins)) {
      best = candidate;
      bestDiff = diff;
    }
  }
  return best;
}

const REMOVED_LEGACY_EIGHT_TAG_IDS = new Set<string>([
  'charm_star',
  'charm_crown',
  'charm_legend',
  'charm_legendary',
  'guard_bronze',
  'guard_silver',
  'guard_gold',
  'guard_royal',
]);

const REMOVED_LEGACY_EIGHT_TAG_NAME_REGEX =
  /\b(Charm Star|Charm Crown|Charm Legend|Charm Legendary|Bronze Guard|Silver Guard|Gold Guard|Royal Guard)\b/i;

/**
 * One-time safe server-side migration removing the 8 retired Charm & Guard achievement tags:
 * Charm Star, Charm Crown, Charm Legend, Charm Legendary,
 * Bronze Guard, Silver Guard, Gold Guard, Royal Guard.
 *
 * - Always strips those definitions from batchDefinitions.
 * - Runs once (tracked via migrationsCompleted['remove_8_charm_guard_tags_v1']):
 *   soft-removes any held records from user profiles (archiving removed IDs cleanly so zero crashes occur),
 *   strips official messages mentioning those 8 tags, and writes a single audit log + console summary.
 */
export function runRemoveEightAchievementTagsMigration(targetStore: PersistedStore): {
  ran: boolean;
  catalogChanged: boolean;
  affectedUsers: number;
  softRemovedRecords: number;
  removedMessages: number;
} {
  const beforeDefs = Array.isArray(targetStore.batchDefinitions)
    ? targetStore.batchDefinitions.length
    : 0;
  if (Array.isArray(targetStore.batchDefinitions)) {
    targetStore.batchDefinitions = targetStore.batchDefinitions.filter((d) => {
      if (!d) return false;
      const cat = String((d as unknown as { category?: string }).category || '');
      if (cat === 'CHARM' || cat === 'GUARD') return false;
      if (REMOVED_LEGACY_EIGHT_TAG_IDS.has(d.id) || REMOVED_LEGACY_EIGHT_TAG_IDS.has(d.artKey)) {
        return false;
      }
      return true;
    });
  }
  const catalogChanged = (targetStore.batchDefinitions?.length || 0) !== beforeDefs;

  const MIGRATION_KEY = 'remove_8_charm_guard_tags_v1';
  if (targetStore.migrationsCompleted && targetStore.migrationsCompleted[MIGRATION_KEY]) {
    return {
      ran: false,
      catalogChanged,
      affectedUsers: 0,
      softRemovedRecords: 0,
      removedMessages: 0,
    };
  }

  const nowIso = new Date().toISOString();
  let affectedUsers = 0;
  let softRemovedRecords = 0;

  for (const user of Object.values(targetStore.users || {})) {
    if (!user) continue;
    const removedForUser = new Set<string>();

    if (Array.isArray(user.verifiedSpecialBatches)) {
      const filtered = user.verifiedSpecialBatches.filter((id) => {
        if (REMOVED_LEGACY_EIGHT_TAG_IDS.has(id)) {
          removedForUser.add(id);
          return false;
        }
        return true;
      });
      if (filtered.length !== user.verifiedSpecialBatches.length) {
        user.verifiedSpecialBatches = filtered;
      }
    }

    if (user.adminAwardedBatches && typeof user.adminAwardedBatches === 'object') {
      for (const id of Object.keys(user.adminAwardedBatches)) {
        if (REMOVED_LEGACY_EIGHT_TAG_IDS.has(id)) {
          delete user.adminAwardedBatches[id];
          removedForUser.add(id);
        }
      }
    }

    if (user.earnedBatchTimestamps && typeof user.earnedBatchTimestamps === 'object') {
      for (const id of Object.keys(user.earnedBatchTimestamps)) {
        if (REMOVED_LEGACY_EIGHT_TAG_IDS.has(id)) {
          delete user.earnedBatchTimestamps[id];
          removedForUser.add(id);
        }
      }
    }

    if (Array.isArray(user.achievements)) {
      const filteredAch = user.achievements.filter((entry) => {
        const str = String(entry || '').trim();
        if (
          REMOVED_LEGACY_EIGHT_TAG_IDS.has(str) ||
          REMOVED_LEGACY_EIGHT_TAG_NAME_REGEX.test(str)
        ) {
          removedForUser.add(str);
          return false;
        }
        return true;
      });
      if (filteredAch.length !== user.achievements.length) {
        user.achievements = filteredAch;
      }
    }

    if (removedForUser.size > 0) {
      affectedUsers += 1;
      softRemovedRecords += removedForUser.size;
      const userWithArchive = user as RivoUserRecord & {
        softRemovedBatches?: { id: string; removedAt: string }[];
      };
      if (!Array.isArray(userWithArchive.softRemovedBatches)) {
        userWithArchive.softRemovedBatches = [];
      }
      const alreadyArchived = new Set(userWithArchive.softRemovedBatches.map((r) => r.id));
      for (const id of removedForUser) {
        if (!alreadyArchived.has(id)) {
          userWithArchive.softRemovedBatches.push({ id, removedAt: nowIso });
        }
      }
    }
  }

  let removedMessages = 0;
  if (Array.isArray(targetStore.officialMessages)) {
    const beforeMsgLen = targetStore.officialMessages.length;
    targetStore.officialMessages = targetStore.officialMessages.filter((msg) => {
      if (!msg) return false;
      const text = `${msg.title || ''} ${msg.body || ''}`;
      return !REMOVED_LEGACY_EIGHT_TAG_NAME_REGEX.test(text);
    });
    removedMessages = beforeMsgLen - targetStore.officialMessages.length;
  }

  if (!targetStore.migrationsCompleted) {
    targetStore.migrationsCompleted = {};
  }
  targetStore.migrationsCompleted[MIGRATION_KEY] = {
    completedAt: nowIso,
    migratedUsers: affectedUsers,
    totalMigratedCoins: 0,
  };

  if (!Array.isArray(targetStore.auditLogs)) {
    targetStore.auditLogs = [];
  }
  targetStore.auditLogs.unshift({
    id: `mig_tags_${Date.now()}`,
    actorUid: 'SYSTEM',
    actorEmail: 'system@rivo.app',
    actorRole: 'SUPER_ADMIN',
    action: 'REMOVE_EIGHT_CHARM_GUARD_TAGS_MIGRATION',
    targetType: 'BATCH_DEFINITION',
    targetId: MIGRATION_KEY,
    details: {
      removedTagIds: Array.from(REMOVED_LEGACY_EIGHT_TAG_IDS),
      affectedUsers,
      softRemovedRecords,
      removedMessages,
      catalogChanged,
    },
    createdAt: nowIso,
  });

  console.log(
    `[RIVO Migration] ${MIGRATION_KEY} completed: affectedUsers=${affectedUsers}, softRemovedRecords=${softRemovedRecords}, removedMessages=${removedMessages}, catalogDefinitionsCleaned=${catalogChanged}`
  );

  return {
    ran: true,
    catalogChanged,
    affectedUsers,
    softRemovedRecords,
    removedMessages,
  };
}

/**
 * One-time idempotent server-side safety migration (`remove_generic_rings_v1`):
 * - Removes the 7 generic SVG rings (and any non-real-artwork ring) from the catalog.
 * - Refunds full coin price to any user who owned a removed ring & removes it from their Ring Box.
 * - Moves any couple using a removed ring to the cheapest remaining real-artwork ring of similar value,
 *   preserving marriage date, love points, blessing points, and level.
 * - Sends an official "RIVO Official" inbox message to every affected user and writes a log.
 */
export function runRemoveGenericRingsMigration(targetStore: PersistedStore): {
  ran: boolean;
  catalogChanged: boolean;
  refundedUsers: number;
  migratedCouples: number;
  totalRefundedCoins: number;
} {
  const beforeCatalogLen = Array.isArray(targetStore.ringCatalog) ? targetStore.ringCatalog.length : 0;
  const previousPriceByRingId = new Map<string, { name: string; priceCoins: number }>(
    Object.entries(REMOVED_GENERIC_RINGS_REFUND_MAP)
  );
  for (const r of targetStore.ringCatalog || []) {
    if (!REAL_ARTWORK_RING_ID_SET.has(r.ringId) && !previousPriceByRingId.has(r.ringId)) {
      previousPriceByRingId.set(r.ringId, {
        name: r.name || r.ringId,
        priceCoins: Math.max(0, Math.floor(Number(r.priceCoins) || 0)),
      });
    }
  }

  // Always enforce that ringCatalog contains strictly the 25 real-artwork PNG rings
  const cleanedCatalog: WeddingRingItem[] = DEFAULT_WEDDING_RINGS.map((defRing) => {
    const existing = (targetStore.ringCatalog || []).find((r) => r.ringId === defRing.ringId);
    if (!existing) return { ...defRing };
    const cleanExisting = { ...existing } as WeddingRingItem & { customSvgVariant?: string };
    delete cleanExisting.customSvgVariant;
    return {
      ...defRing,
      ...cleanExisting,
      spriteIndex: defRing.spriteIndex,
      defaultUnlocked: false,
      priceCoins: cleanExisting.priceCoins > 0 ? cleanExisting.priceCoins : defRing.priceCoins,
    };
  }).sort((a, b) => a.priceCoins - b.priceCoins);

  const catalogChanged =
    beforeCatalogLen !== cleanedCatalog.length ||
    (targetStore.ringCatalog || []).some((r) => !REAL_ARTWORK_RING_ID_SET.has(r.ringId));
  targetStore.ringCatalog = cleanedCatalog;

  const MIGRATION_KEY = 'remove_generic_rings_v1';
  if (targetStore.migrationsCompleted && targetStore.migrationsCompleted[MIGRATION_KEY]) {
    return {
      ran: false,
      catalogChanged,
      refundedUsers: 0,
      migratedCouples: 0,
      totalRefundedCoins: 0,
    };
  }

  const nowIso = new Date().toISOString();
  const userNoticeDetails = new Map<
    string,
    {
      refundedRings: { name: string; priceCoins: number }[];
      totalRefundCoins: number;
      coupleUpdates: { oldRingName: string; newRingName: string }[];
    }
  >();

  const ensureNoticeBucket = (uid: string) => {
    let bucket = userNoticeDetails.get(uid);
    if (!bucket) {
      bucket = { refundedRings: [], totalRefundCoins: 0, coupleUpdates: [] };
      userNoticeDetails.set(uid, bucket);
    }
    return bucket;
  };

  let refundedUsers = 0;
  let totalRefundedCoins = 0;

  // 1) Refund full coin price to any user who owns a removed ring & remove it from their Ring Box
  for (const user of Object.values(targetStore.users || {})) {
    if (!Array.isArray(user.ownedRingIds) || user.ownedRingIds.length === 0) continue;
    const removedOwned = user.ownedRingIds.filter((id) => !REAL_ARTWORK_RING_ID_SET.has(id));
    if (removedOwned.length === 0) continue;

    user.ownedRingIds = user.ownedRingIds.filter((id) => REAL_ARTWORK_RING_ID_SET.has(id));
    let userRefundSum = 0;
    const bucket = ensureNoticeBucket(user.uid);

    for (const removedId of removedOwned) {
      const removedMeta = previousPriceByRingId.get(removedId);
      const refundPrice = removedMeta?.priceCoins ?? 0;
      const ringName = removedMeta?.name ?? removedId;

      if (refundPrice > 0) {
        if (!targetStore.wallets[user.uid]) {
          targetStore.wallets[user.uid] = {
            uid: user.uid,
            balance: 0,
            totalRecharged: 0,
            totalSpent: 0,
            updatedAt: nowIso,
          };
        }
        const wallet = targetStore.wallets[user.uid];
        const balanceBefore = wallet.balance;
        wallet.balance += refundPrice;
        wallet.updatedAt = nowIso;

        const idemKey = `${MIGRATION_KEY}_refund_${user.uid}_${removedId}`;
        if (!targetStore.usedIdempotencyKeys[idemKey]) {
          const txId = `tx_ring_refund_${crypto.randomBytes(5).toString('hex')}`;
          targetStore.walletTransactions.unshift({
            id: txId,
            uid: user.uid,
            type: 'RING_REFUND',
            amount: refundPrice,
            balanceBefore,
            balanceAfter: wallet.balance,
            idempotencyKey: idemKey,
            referenceId: removedId,
            description: `Full refund for retired ring: ${ringName}`,
            createdAt: nowIso,
          });
          targetStore.coinLedger.unshift({
            id: `led_ring_refund_${crypto.randomBytes(5).toString('hex')}`,
            userId: user.uid,
            amount: refundPrice,
            balanceAfter: wallet.balance,
            type: 'RING_REFUND',
            reference: removedId,
            description: `Full refund for retired ring: ${ringName}`,
            time: nowIso,
          });
          targetStore.usedIdempotencyKeys[idemKey] = { resultId: txId, createdAt: nowIso };
        }

        userRefundSum += refundPrice;
        bucket.refundedRings.push({ name: ringName, priceCoins: refundPrice });
      }
    }

    if (userRefundSum > 0) {
      refundedUsers += 1;
      totalRefundedCoins += userRefundSum;
      bucket.totalRefundCoins += userRefundSum;
      user.updatedAt = nowIso;
    }
  }

  // 2) Move any couple using a removed ring to the cheapest remaining real-artwork ring of similar value
  let migratedCouples = 0;
  for (const marriage of Object.values(targetStore.marriages || {})) {
    const activeRingId = marriage.selectedRingId || marriage.ringId;
    if (!activeRingId || REAL_ARTWORK_RING_ID_SET.has(activeRingId)) continue;

    const removedMeta = previousPriceByRingId.get(activeRingId) || {
      name: activeRingId,
      priceCoins: 50_000,
    };
    const replacement = findReplacementRealRing(removedMeta.priceCoins, cleanedCatalog);

    // Preserve marriedAt, weddingDate, lovePoints, loveLevel, blessingPoints untouched
    marriage.selectedRingId = replacement.ringId;
    marriage.ringId = replacement.ringId;
    marriage.updatedAt = nowIso;

    if (marriage.weddingId && targetStore.weddings[marriage.weddingId]) {
      targetStore.weddings[marriage.weddingId].selectedRingId = replacement.ringId;
      targetStore.weddings[marriage.weddingId].updatedAt = nowIso;
    }

    // Grant the replacement real-artwork ring to both partners' Ring Box
    for (const partnerUid of [marriage.partnerOneId, marriage.partnerTwoId]) {
      const partner = targetStore.users[partnerUid];
      if (!partner) continue;
      if (!Array.isArray(partner.ownedRingIds)) partner.ownedRingIds = [];
      if (!partner.ownedRingIds.includes(replacement.ringId)) {
        partner.ownedRingIds.push(replacement.ringId);
      }
      partner.updatedAt = nowIso;
      if (marriage.status !== 'DIVORCED') {
        ensureNoticeBucket(partnerUid).coupleUpdates.push({
          oldRingName: removedMeta.name,
          newRingName: replacement.name,
        });
      }
    }

    migratedCouples += 1;
  }

  // Also sanitize any wedding or pending proposal pointing to a removed ring ID
  for (const wedding of Object.values(targetStore.weddings || {})) {
    if (wedding.selectedRingId && !REAL_ARTWORK_RING_ID_SET.has(wedding.selectedRingId)) {
      const meta = previousPriceByRingId.get(wedding.selectedRingId);
      wedding.selectedRingId = findReplacementRealRing(meta?.priceCoins ?? 50_000, cleanedCatalog).ringId;
      wedding.updatedAt = nowIso;
    }
  }
  for (const proposal of targetStore.marriageProposals || []) {
    if (proposal.ringId && !REAL_ARTWORK_RING_ID_SET.has(proposal.ringId)) {
      const meta = previousPriceByRingId.get(proposal.ringId);
      proposal.ringId = findReplacementRealRing(meta?.priceCoins ?? 50_000, cleanedCatalog).ringId;
    }
  }

  // 3) Send official message from "RIVO Official" to every affected user
  let notifiedUsers = 0;
  for (const [uid, info] of userNoticeDetails.entries()) {
    if (info.refundedRings.length === 0 && info.coupleUpdates.length === 0) continue;
    const parts: string[] = [];
    if (info.refundedRings.length > 0) {
      const names = info.refundedRings.map((r) => r.name).join(', ');
      parts.push(
        `We retired placeholder wedding rings (${names}) from the Ring Shop and refunded ${info.totalRefundCoins.toLocaleString()} RIVO Coins in full to your wallet.`
      );
    }
    if (info.coupleUpdates.length > 0) {
      const latest = info.coupleUpdates[0];
      parts.push(
        `Your couple ring (${latest.oldRingName}) has been upgraded to ${latest.newRingName} at no cost. Your marriage date, Love Points, and CP Level remain completely unchanged.`
      );
    }

    targetStore.officialMessages.unshift({
      id: `off_${crypto.randomBytes(6).toString('hex')}`,
      userId: uid,
      title: 'Wedding Ring Collection Update & Refund',
      body: parts.join(' '),
      category: 'SYSTEM',
      read: false,
      referenceId: MIGRATION_KEY,
      createdAt: nowIso,
    });
    notifiedUsers += 1;
  }

  if (targetStore.officialMessages.length > 5000) {
    targetStore.officialMessages.length = 5000;
  }

  targetStore.migrationsCompleted = targetStore.migrationsCompleted || {};
  targetStore.migrationsCompleted[MIGRATION_KEY] = {
    completedAt: nowIso,
    migratedUsers: notifiedUsers,
    totalMigratedCoins: totalRefundedCoins,
  };

  targetStore.auditLogs.unshift({
    id: `aud_${crypto.randomBytes(6).toString('hex')}`,
    actorUid: 'system',
    actorEmail: 'official@rivo.app',
    actorRole: 'SUPER_ADMIN',
    action: 'MIGRATION_REMOVE_GENERIC_RINGS_V1',
    targetType: 'RING_CATALOG',
    targetId: MIGRATION_KEY,
    details: {
      summary: `Removed 7 generic rings; refunded ${refundedUsers} user(s) totaling ${totalRefundedCoins.toLocaleString()} coins; migrated ${migratedCouples} couple(s); notified ${notifiedUsers} user(s).`,
      refundedUsers,
      totalRefundedCoins,
      migratedCouples,
      notifiedUsers,
      remainingRealRings: cleanedCatalog.length,
    },
    createdAt: nowIso,
  });

  console.log(
    `[RIVO Migration: ${MIGRATION_KEY}] Completed — catalog=${cleanedCatalog.length} real rings, refundedUsers=${refundedUsers}, totalRefundedCoins=${totalRefundedCoins}, migratedCouples=${migratedCouples}, notifiedUsers=${notifiedUsers}`
  );

  return {
    ran: true,
    catalogChanged,
    refundedUsers,
    migratedCouples,
    totalRefundedCoins,
  };
}

export function buildDefaultMarriageConfig(): MarriageConfig {
  return {
    minGiftCoinsToPropose: 1000,
    unilateralDivorceFeeCoins: 1000,
    coinsPerLovePoint: 10,
    guestCoinsPerBlessingPoint: 10,
    defaultBackgrounds: DEFAULT_COUPLE_BACKGROUNDS.map((bg) => ({ ...bg })),
    updatedBy: null,
    updatedAt: null,
  };
}

const DEFAULT_COIN_PACKAGES: CoinPackage[] = OFFICIAL_RECHARGE_PACKS.map((p) => ({
  id: p.id,
  name: p.label,
  coins: p.coins,
  bonusCoins: p.bonusCoins,
  amountInr: p.priceInr,
  tag: p.badge,
}));

export const VALID_GIFT_STORE_CATEGORIES: GiftStoreCategory[] = [
  'Package',
  'Gift',
  'Community',
  'Special',
  'Member',
  'VIP',
];

export function inferGiftStoreCategory(
  gift: Pick<GiftItem, 'storeCategory' | 'category' | 'price' | 'minVipLevel' | 'isCommunityGift' | 'communityCategory'>
): GiftStoreCategory {
  if (gift.isCommunityGift) {
    return 'Community';
  }
  const raw = gift.storeCategory as string | undefined;
  if (raw === 'Community' || raw === 'Meme') return 'Community';
  if (typeof gift.minVipLevel === 'number' && gift.minVipLevel > 0) return 'VIP';
  // Package tab is strictly reserved for earned Package Inventory rewards, never ordinary store gifts
  if (raw === 'Gift' || raw === 'Special' || raw === 'Member' || raw === 'VIP') {
    return raw;
  }
  if (raw === 'Package' || raw === 'Event') return 'Special';
  if (raw === 'Royal' || raw === 'Luxury') return 'Member';
  if (raw === 'Popular' || raw === 'Love') return 'Gift';

  if (gift.category === 'Royal') return 'Member';
  if (gift.category === 'Cosmic') return 'Special';
  if (gift.category === 'Luxury' && gift.price >= 20_000) return 'Member';
  return 'Gift';
}

export const OFFICIAL_MASTER_28_GIFTS: GiftItem[] = OFFICIAL_28_GIFTS.map((spec) => {
  const tier = resolveGiftAnimationTier5(spec.price);
  const returnBounds = calculateGiftReturnBounds(spec.price);
  return {
    id: spec.id,
    giftId: spec.id,
    name: spec.name,
    description: spec.description,
    category: spec.category,
    storeCategory: spec.storeCategory,
    rarity: spec.rarity,
    price: spec.price,
    minVipLevel: spec.minVipLevel,
    iconKey: spec.iconKey,
    accentColor: spec.accentColor,
    imageUrl: spec.imageUrl,
    imageAssetId: null,
    animationUrl: null,
    animationAssetId: null,
    animationDurationSec: spec.price >= 50_000 ? 5 : spec.price >= 10_000 ? 4.5 : spec.price >= 1_000 ? 3 : spec.price >= 100 ? 2 : 1.5,
    animationEffectKey: spec.motion,
    animationTier: tier,
    soundUrl: null,
    soundAssetId: null,
    charmValue: returnBounds.charm,
    charmReward: returnBounds.charm,
    coinRewardEnabled: true,
    coinRewardMin: returnBounds.minCoins,
    coinRewardMax: returnBounds.maxCoins,
    rewardProbability: 100,
    packageRewardKey: null,
    packageRewardProbability: null,
    relationshipTagId: spec.relationshipTagId || null,
    triggersServerBanner: Boolean(spec.triggersServerBanner || spec.price >= 50_000),
    isActive: true,
    sortOrder: spec.sortOrder,
    isCinematic: spec.price >= 10_000,
    status: 'APPROVED',
    approvalStatus: 'APPROVED',
    rejectionReason: null,
    submittedBy: 'system',
    submittedByName: 'RIVO Official',
    reviewedBy: 'system',
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  };
});

export const OFFICIAL_32_GIFTS: GiftItem[] = OFFICIAL_MASTER_28_GIFTS;

const DEFAULT_GIFTS: GiftItem[] = OFFICIAL_MASTER_28_GIFTS;

function buildDefaultVipTiers(): VipTierConfig[] {
  const tierSpecs: { level: number; name: string; privileges: string[] }[] = [
    {
      level: 1,
      name: 'Initiate',
      privileges: [
        'VIP 1 Starter Badge automatically unlocked',
        'Initiate metallic silver profile frame',
        'Lifetime cumulative VIP point tracking',
      ],
    },
    {
      level: 2,
      name: 'Vanguard',
      privileges: [
        'Vanguard VIP 2 emblem on profile & chats',
        'Priority listing in room audience roster',
        'Vanguard cobalt profile border',
      ],
    },
    {
      level: 3,
      name: 'Silverwing',
      privileges: [
        'Silverwing VIP 3 emblem & shimmer',
        'Custom metallic username styling in lounges',
        'Highlighted chat message crest',
      ],
    },
    {
      level: 4,
      name: 'Cobalt',
      privileges: [
        'VIP 4 Animated Voice Room Entrance Banner',
        'Cobalt electric-blue profile frame',
        'Glowing speaker seat nameplate aura',
      ],
    },
    {
      level: 5,
      name: 'Sapphire',
      privileges: [
        'VIP 5 Sapphire Animated Entrance Banner',
        'Sapphire facet profile frame & badge',
        'Elevated visibility on global charts',
      ],
    },
    {
      level: 6,
      name: 'Aether',
      privileges: [
        'VIP 6 Aether Storm Entrance Banner',
        'Exclusive Aether glowing avatar halo',
        '2x Voice Room stay EXP bonus',
      ],
    },
    {
      level: 7,
      name: 'Meridian',
      privileges: [
        'VIP 7 Meridian Aurora Entrance Banner',
        'Prismatic gold-blue profile frame',
        'Featured VIP presence tag in lounges',
      ],
    },
    {
      level: 8,
      name: 'Valkyrie',
      privileges: [
        'VIP 8 Valkyrie Winged Entrance Banner',
        'Winged silver-violet profile frame',
        'Priority seat invite highlight',
      ],
    },
    {
      level: 9,
      name: 'Astral',
      privileges: [
        'VIP 9 Astral Nebula Entrance Banner',
        'Cosmic nebula profile aura & chat flair',
        'Exclusive VIP Lounge gift badge highlight',
      ],
    },
    {
      level: 10,
      name: 'Monarch',
      privileges: [
        'VIP 10 Monarch Crown Entrance Banner',
        'Royal Monarch gold-violet profile frame',
        'Priority support & top lounge spotlight',
      ],
    },
    {
      level: 11,
      name: 'Archon',
      privileges: [
        'VIP 11 Archon Sovereign Entrance Banner',
        'Archon crystalline diadem avatar frame',
        'Distinctive radiant chat name gradient',
      ],
    },
    {
      level: 12,
      name: 'Luminary',
      privileges: [
        'VIP 12 Luminary Phoenix Entrance Banner',
        'Luminous solar-violet avatar ring',
        'VIP elite broadcast flair on luxury gifts',
      ],
    },
    {
      level: 13,
      name: 'Celestial',
      privileges: [
        'VIP 13 Celestial Dragon Entrance Banner',
        'Celestial constellation profile frame',
        'Signature celestial gift combo trails',
      ],
    },
    {
      level: 14,
      name: 'Imperator',
      privileges: [
        'VIP 14 Imperator Throne Entrance Banner',
        'Imperial obsidian-gold crest & aura',
        'Top-tier global ranking spotlight halo',
      ],
    },
    {
      level: 15,
      name: 'Royal Elite',
      privileges: [
        'Exclusive "RIVO LEGEND" Title',
        'VIP 15 Full-Screen Royal Elite Room Entrance Animation',
        'Animated VIP 15 Crown Badge & Exclusive Royal Profile Frame',
        'Special Royal Name Styling & Unique Luxury Gift Effects',
        'Priority Visibility in Voice Rooms & Maximum-Level Recognition',
      ],
    },
  ];

  return tierSpecs.map((spec) => {
    const level = spec.level;
    const minPoints = VIP_LEVEL_THRESHOLDS[level] ?? 0;
    const entranceType = level === 15 ? 'CINEMATIC' : level >= 4 ? 'ANIMATED' : 'NONE';
    return {
      level,
      name: spec.name,
      minPoints,
      durationDays: 30,
      frameId: `vip_frame_${level}`,
      badgeLabel: `VIP ${level}`,
      entranceType,
      privileges: spec.privileges,
    };
  });
}

function buildDefaultEvents(): RivoEvent[] {
  const now = Date.now();
  return [
    {
      id: 'evt_voice_gala',
      title: 'RIVO Midnight Acoustics Gala',
      description: 'Host a 10-seat Advanced lounge session and climb the weekly Room XP rankings with verified community gifting.',
      category: 'Voice Gala',
      startsAt: new Date(now - 86400_000).toISOString(),
      endsAt: new Date(now + 6 * 86400_000).toISOString(),
      isFeatured: true,
      rewardSummary: 'Exclusive Sovereign Stage Frame + 15,000 Charm Boost',
      createdAt: new Date(now - 86400_000).toISOString(),
    },
    {
      id: 'evt_championship',
      title: 'Carrom & 8-Ball Masters Cup',
      description: 'Compete in server-validated Carrom and 8-Ball Pool matches across public matchmaking and private lounges.',
      category: 'Tournament',
      startsAt: new Date(now).toISOString(),
      endsAt: new Date(now + 10 * 86400_000).toISOString(),
      isFeatured: true,
      rewardSummary: 'Champion Title Badge & Metallic Silver Profile Backdrop',
      createdAt: new Date(now).toISOString(),
    },
  ];
}

function createInitialStore(): PersistedStore {
  return {
    users: {},
    wallets: {},
    walletTransactions: [],
    usedIdempotencyKeys: {},
    usedUtrs: {},
    paymentMethods: process.env.UPI_MERCHANT_VPA?.trim()
      ? [
          {
            id: 'pm_upi_primary',
            name: process.env.UPI_MERCHANT_NAME?.trim() || 'RIVO Official UPI Merchant',
            upiId: process.env.UPI_MERCHANT_VPA.trim(),
            payeeName: process.env.UPI_MERCHANT_NAME?.trim() || 'RIVO Interactive India',
            qrNote: 'Enter your exact 12-digit UTR reference number after completing UPI payment.',
            isActive: true,
            updatedBy: 'system',
            updatedAt: new Date().toISOString(),
          },
        ]
      : [],
    paymentRequests: [],
    rechargeOrders: [],
    unifiedOrders: [],
    coinLedger: [],
    officialMessages: [],
    freeGameDailyRewards: {},
    migrationsCompleted: {},
    coinPackages: DEFAULT_COIN_PACKAGES,
    gifts: DEFAULT_GIFTS,
    giftTransactions: [],
    giftRewardConfig: buildDefaultGiftRewardConfig(),
    giftRewardHistory: [],
    charmHistory: [],
    vipTiers: buildDefaultVipTiers(),
    vipPayments: [],
    vipSubscriptions: [],
    roomLevelConfig: buildDefaultRoomLevelConfig(),
    awardedExpKeys: {},
    rooms: {},
    events: buildDefaultEvents(),
    reports: [],
    adminRoles: {},
    auditLogs: [],
    gameMatches: [],
    blockedUsers: {},
    roomInvites: [],
    recentCoPlayers: {},
    userSessions: {},
    globalGiftNotifications: [],
    systemNotifications: [],
    supportTickets: [],
    rivoIdSequence: 100420,
    permanentRoomSequence: 800100,
    taskClaims: {},
    profileVisitors: {},
    dailyActivity: {},
    discoverContributions: [],
    referralDailyCounts: {},
    dailyFreeCoinsEarned: {},
    marriages: {},
    marriageProposals: [],
    relationshipTagRequests: [],
    bffBreakRequests: [],
    bffBonds: {},
    bffBondActivity: [],
    weddings: {},
    divorces: [],
    coupleGifts: [],
    marriageConfig: buildDefaultMarriageConfig(),
    ringCatalog: DEFAULT_WEDDING_RINGS.map((r) => ({ ...r })),
    kartGarages: {},
    vipPointsHistory: [],
    roomExpHistory: [],
    userLevelHistory: [],
    levelPointsLedger: [],
    levelPointsMigrationV1: null,
    levelPointsMigrationV2: null,
    guardPairs: {},
    guardLedger: [],
    userPackageItems: {},
    userOwnedFrames: {},
    userOwnedChatBubbles: {},
    userOwnedEntrances: {},
    userOwnedWallpapers: {},
    roomLastFullScreenEntranceAt: {},
    chatBubbleGrantLogs: [],
    gameConfig: buildDefaultGameConfig(),
    families: [],
    familyLeaveCooldownUntilMs: {},
    worldFamilyNews: [],
    lastWeeklyFamilyRankingSettlementKey: null,
    batchDefinitions: [],
    batchManagementPermissions: {},
    userCollectibleBadges: {},
    collectibleEventBadgeGrants: [],
    moments: [],
    userFollows: {},
    profileMediaData: {},
    gameProfiles: {},
    quizQuestions: buildDefaultQuizQuestions(),
    gameTournaments: [],
    gameAnnouncements: [],
    gameSuspiciousLogs: [],
    gameCrashLogs: [],
    gameAssetConfig: {
      disabledKartTracks: [],
      disabledFishingLocations: [],
      disabledBoardThemes: [],
      updatedBy: null,
      updatedAt: null,
    },
    weeklyGameLeaderboard: {},
    appConfig: {
      welcomeBackInactivityDays: 7,
      maintenanceMode: false,
      maintenanceMessage: '',
      featureFlags: { ...DEFAULT_APP_FEATURE_FLAGS },
    },
  };
}

// Slower Charm Tier & Batch progression (~2.5x jump every few levels)
const CHARM_BATCH_THRESHOLDS: { level: number; minCharm: number; tier: CharmTier }[] = [
  { level: 1, minCharm: 0, tier: 'STAR' },
  { level: 2, minCharm: 2_500, tier: 'STAR' },
  { level: 3, minCharm: 6_500, tier: 'STAR' },
  { level: 4, minCharm: 16_000, tier: 'CROWN' },
  { level: 5, minCharm: 40_000, tier: 'CROWN' },
  { level: 6, minCharm: 100_000, tier: 'CROWN' },
  { level: 7, minCharm: 250_000, tier: 'CROWN' },
  { level: 8, minCharm: 625_000, tier: 'LEGEND' },
  { level: 9, minCharm: 1_550_000, tier: 'LEGEND' },
  { level: 10, minCharm: 3_850_000, tier: 'LEGEND' },
  { level: 11, minCharm: 9_600_000, tier: 'LEGEND' },
  { level: 12, minCharm: 24_000_000, tier: 'LEGENDARY' },
  { level: 13, minCharm: 36_000_000, tier: 'LEGENDARY' },
  { level: 14, minCharm: 54_000_000, tier: 'LEGENDARY' },
  { level: 15, minCharm: 81_000_000, tier: 'LEGENDARY' },
  { level: 16, minCharm: 120_000_000, tier: 'LEGENDARY' },
  { level: 17, minCharm: 180_000_000, tier: 'LEGENDARY' },
  { level: 18, minCharm: 270_000_000, tier: 'LEGENDARY' },
  { level: 19, minCharm: 400_000_000, tier: 'LEGENDARY' },
  { level: 20, minCharm: 600_000_000, tier: 'LEGENDARY' },
  { level: 21, minCharm: 900_000_000, tier: 'LEGENDARY' },
  { level: 22, minCharm: 1_350_000_000, tier: 'LEGENDARY' },
  { level: 23, minCharm: 2_000_000_000, tier: 'LEGENDARY' },
  { level: 24, minCharm: 3_000_000_000, tier: 'LEGENDARY' },
  { level: 25, minCharm: 4_500_000_000, tier: 'LEGENDARY' },
];

export function isRealHumanUserRecord(u: Partial<RivoUserRecord> | null | undefined): boolean {
  if (!u || typeof u !== 'object') return false;
  if ((u as unknown as { isBot?: boolean }).isBot === true) return false;
  const uid = String(u.uid || '').trim().toLowerCase();
  const email = String(u.email || '').trim().toLowerCase();
  const rivoId = String(u.rivoId || '').trim().toUpperCase();
  const username = String(u.username || '').trim();

  if (!uid) return false;
  if (
    uid.startsWith('bot_') ||
    uid.startsWith('ai_') ||
    uid.startsWith('test_bot_') ||
    uid.startsWith('qa_sim_') ||
    uid.startsWith('qa_bubble_') ||
    uid.startsWith('qa_vip4_') ||
    uid.startsWith('qa_vip5_') ||
    uid.startsWith('qa_event_winner_') ||
    uid.startsWith('uid_badge_')
  ) {
    return false;
  }
  if (
    email.endsWith('@rivo.test') ||
    email.endsWith('@qa.test') ||
    email.endsWith('@rivo.bot') ||
    email.endsWith('@bot.local') ||
    email.endsWith('@example.com')
  ) {
    return false;
  }
  if (/^practice bot\b/i.test(username) && rivoId.startsWith('BOT')) {
    return false;
  }
  return true;
}

let store: PersistedStore = loadStore();

function loadStore(): PersistedStore {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedStore>;
      const defaults = createInitialStore();
      const loaded: PersistedStore = {
        ...defaults,
        ...parsed,
        unifiedOrders: Array.isArray(parsed.unifiedOrders) ? parsed.unifiedOrders : [],
        coinLedger: Array.isArray(parsed.coinLedger) ? parsed.coinLedger : [],
        officialMessages: Array.isArray(parsed.officialMessages) ? parsed.officialMessages : [],
        freeGameDailyRewards: parsed.freeGameDailyRewards || {},
        gameProfiles: parsed.gameProfiles && typeof parsed.gameProfiles === 'object' ? parsed.gameProfiles : {},
        weeklyGameLeaderboard:
          parsed.weeklyGameLeaderboard && typeof parsed.weeklyGameLeaderboard === 'object'
            ? parsed.weeklyGameLeaderboard
            : {},
        kartGarages:
          parsed.kartGarages && typeof parsed.kartGarages === 'object' ? parsed.kartGarages : {},
        migrationsCompleted: parsed.migrationsCompleted || {},
        coinPackages: DEFAULT_COIN_PACKAGES,
        gifts: (parsed.gifts?.length ? parsed.gifts : defaults.gifts).map((g) => {
          const legacyTwentyPct = Math.round((Number(g.price) || 0) * 0.2);
          const needsDefaultSync =
            g.charmValue === undefined &&
            (g.charmReward === undefined || g.charmReward === legacyTwentyPct);
          const resolvedCharm = needsDefaultSync
            ? resolveGiftUnitCharm({ id: g.id, price: g.price })
            : resolveGiftUnitCharm({
                id: g.id,
                price: g.price,
                charmValue: g.charmValue,
                charmReward: g.charmReward,
              });
          return {
            ...g,
            charmValue: resolvedCharm,
            charmReward: resolvedCharm,
          };
        }),
        giftRewardConfig: parsed.giftRewardConfig
          ? {
              ...buildDefaultGiftRewardConfig(),
              ...parsed.giftRewardConfig,
              antiFarming: {
                ...buildDefaultGiftRewardConfig().antiFarming,
                ...(parsed.giftRewardConfig.antiFarming || {}),
              },
              priceRules: Array.isArray(parsed.giftRewardConfig.priceRules)
                ? parsed.giftRewardConfig.priceRules
                : [],
            }
          : defaults.giftRewardConfig,
        giftRewardHistory: Array.isArray(parsed.giftRewardHistory) ? parsed.giftRewardHistory : [],
        charmHistory: Array.isArray(parsed.charmHistory) ? parsed.charmHistory : [],
        vipTiers: buildDefaultVipTiers(),
        vipPayments: Array.isArray(parsed.vipPayments) ? parsed.vipPayments : [],
        vipSubscriptions: Array.isArray(parsed.vipSubscriptions) ? parsed.vipSubscriptions : [],
        rechargeOrders: Array.isArray(parsed.rechargeOrders) ? parsed.rechargeOrders : [],
        roomLevelConfig:
          parsed.roomLevelConfig?.length === 10
            ? parsed.roomLevelConfig.map((cfg) => ({
                ...cfg,
                requiredExp:
                  cfg.level === 1
                    ? 0
                    : typeof cfg.requiredExp === 'number' &&
                        Number.isFinite(cfg.requiredExp) &&
                        cfg.requiredExp > 0
                      ? cfg.requiredExp
                      : getCumulativeRoomPointsForLevel(cfg.level),
                maxAdmins: ADVANCED_ROOM_ROLE_LIMITS[cfg.level]?.maxAdmins ?? cfg.maxAdmins,
                maxCoOwners: ADVANCED_ROOM_ROLE_LIMITS[cfg.level]?.maxCoOwners ?? cfg.maxCoOwners,
              }))
            : defaults.roomLevelConfig,
        awardedExpKeys: parsed.awardedExpKeys || {},
        paymentMethods: parsed.paymentMethods?.length ? parsed.paymentMethods : defaults.paymentMethods,
        events: parsed.events?.length ? parsed.events : defaults.events,
        blockedUsers: parsed.blockedUsers || {},
        roomInvites: Array.isArray(parsed.roomInvites) ? parsed.roomInvites : [],
        recentCoPlayers:
          parsed.recentCoPlayers && typeof parsed.recentCoPlayers === 'object'
            ? parsed.recentCoPlayers
            : {},
        userSessions:
          parsed.userSessions && typeof parsed.userSessions === 'object'
            ? parsed.userSessions
            : {},
        globalGiftNotifications: Array.isArray(parsed.globalGiftNotifications)
          ? parsed.globalGiftNotifications.slice(0, 50)
          : [],
        permanentRoomSequence: parsed.permanentRoomSequence || defaults.permanentRoomSequence,
        taskClaims: parsed.taskClaims || {},
        profileVisitors: parsed.profileVisitors || {},
        dailyActivity: parsed.dailyActivity || {},
        discoverContributions: Array.isArray(parsed.discoverContributions)
          ? parsed.discoverContributions
          : [],
        referralDailyCounts:
          parsed.referralDailyCounts && typeof parsed.referralDailyCounts === 'object'
            ? parsed.referralDailyCounts
            : {},
        dailyFreeCoinsEarned:
          parsed.dailyFreeCoinsEarned && typeof parsed.dailyFreeCoinsEarned === 'object'
            ? parsed.dailyFreeCoinsEarned
            : {},
        marriages: parsed.marriages && typeof parsed.marriages === 'object' ? parsed.marriages : {},
        marriageProposals: Array.isArray(parsed.marriageProposals) ? parsed.marriageProposals : [],
        relationshipTagRequests: Array.isArray(parsed.relationshipTagRequests)
          ? parsed.relationshipTagRequests
          : [],
        weddings: parsed.weddings && typeof parsed.weddings === 'object' ? parsed.weddings : {},
        moments: Array.isArray(parsed.moments) ? parsed.moments : [],
        userFollows:
          parsed.userFollows && typeof parsed.userFollows === 'object' ? parsed.userFollows : {},
        divorces: Array.isArray(parsed.divorces) ? parsed.divorces : [],
        coupleGifts: Array.isArray(parsed.coupleGifts) ? parsed.coupleGifts : [],
        marriageConfig: parsed.marriageConfig
          ? {
              ...buildDefaultMarriageConfig(),
              ...parsed.marriageConfig,
              defaultBackgrounds:
                Array.isArray(parsed.marriageConfig.defaultBackgrounds) &&
                parsed.marriageConfig.defaultBackgrounds.length > 0
                  ? parsed.marriageConfig.defaultBackgrounds
                  : DEFAULT_COUPLE_BACKGROUNDS.map((bg) => ({ ...bg })),
            }
          : buildDefaultMarriageConfig(),
        ringCatalog:
          Array.isArray(parsed.ringCatalog) && parsed.ringCatalog.length > 0
            ? parsed.ringCatalog
            : DEFAULT_WEDDING_RINGS.map((r) => ({ ...r })),
        bffBreakRequests: Array.isArray(parsed.bffBreakRequests) ? parsed.bffBreakRequests : [],
        bffBonds:
          parsed.bffBonds && typeof parsed.bffBonds === 'object' ? parsed.bffBonds : {},
        bffBondActivity: Array.isArray(parsed.bffBondActivity) ? parsed.bffBondActivity : [],
        vipPointsHistory: Array.isArray(parsed.vipPointsHistory) ? parsed.vipPointsHistory : [],
        roomExpHistory: Array.isArray(parsed.roomExpHistory) ? parsed.roomExpHistory : [],
        userLevelHistory: Array.isArray(parsed.userLevelHistory) ? parsed.userLevelHistory : [],
        levelPointsLedger: Array.isArray(parsed.levelPointsLedger) ? parsed.levelPointsLedger : [],
        levelPointsMigrationV1: parsed.levelPointsMigrationV1 || null,
        levelPointsMigrationV2: parsed.levelPointsMigrationV2 || null,
        guardPairs:
          parsed.guardPairs && typeof parsed.guardPairs === 'object' ? parsed.guardPairs : {},
        guardLedger: Array.isArray(parsed.guardLedger) ? parsed.guardLedger : [],
        userPackageItems:
          parsed.userPackageItems && typeof parsed.userPackageItems === 'object'
            ? parsed.userPackageItems
            : {},
        userOwnedFrames:
          parsed.userOwnedFrames && typeof parsed.userOwnedFrames === 'object'
            ? parsed.userOwnedFrames
            : {},
        userOwnedChatBubbles:
          parsed.userOwnedChatBubbles && typeof parsed.userOwnedChatBubbles === 'object'
            ? parsed.userOwnedChatBubbles
            : {},
        userOwnedEntrances:
          parsed.userOwnedEntrances && typeof parsed.userOwnedEntrances === 'object'
            ? parsed.userOwnedEntrances
            : {},
        userOwnedWallpapers:
          parsed.userOwnedWallpapers && typeof parsed.userOwnedWallpapers === 'object'
            ? parsed.userOwnedWallpapers
            : {},
        roomLastFullScreenEntranceAt:
          parsed.roomLastFullScreenEntranceAt && typeof parsed.roomLastFullScreenEntranceAt === 'object'
            ? parsed.roomLastFullScreenEntranceAt
            : {},
        chatBubbleGrantLogs: Array.isArray(parsed.chatBubbleGrantLogs)
          ? parsed.chatBubbleGrantLogs
          : [],
        gameConfig:
          parsed.gameConfig && Array.isArray(parsed.gameConfig.entryModes)
            ? {
                ...buildDefaultGameConfig(),
                ...parsed.gameConfig,
                entryModes: parsed.gameConfig.entryModes.map((m: any, idx: number) => ({
                  ...m,
                  id:
                    typeof m.id === 'string' && m.id.trim()
                      ? m.id.trim()
                      : m.entryFeeCoins === 0
                        ? 'mode_free'
                        : `mode_${m.entryFeeCoins ?? idx}`,
                })),
                gameRules: (() => {
                  const merged = {
                    ...buildDefaultCentralGameRules(),
                    ...(parsed.gameConfig.gameRules || {}),
                  };
                  if (
                    merged.space_traitor &&
                    merged.space_traitor.minPlayers === 6 &&
                    !parsed.gameConfig.updatedBy
                  ) {
                    merged.space_traitor = { ...merged.space_traitor, minPlayers: 4 };
                  }
                  return merged;
                })(),
                minPlayers: 2,
                maxPlayers: 4,
              }
            : buildDefaultGameConfig(),
        quizQuestions:
          Array.isArray(parsed.quizQuestions) && parsed.quizQuestions.length > 0
            ? parsed.quizQuestions
            : buildDefaultQuizQuestions(),
        gameTournaments: Array.isArray(parsed.gameTournaments) ? parsed.gameTournaments : [],
        gameAnnouncements: Array.isArray(parsed.gameAnnouncements) ? parsed.gameAnnouncements : [],
        gameSuspiciousLogs: Array.isArray(parsed.gameSuspiciousLogs) ? parsed.gameSuspiciousLogs : [],
        gameCrashLogs: Array.isArray(parsed.gameCrashLogs) ? parsed.gameCrashLogs : [],
        gameAssetConfig: parsed.gameAssetConfig && typeof parsed.gameAssetConfig === 'object'
          ? {
              disabledKartTracks: Array.isArray(parsed.gameAssetConfig.disabledKartTracks)
                ? parsed.gameAssetConfig.disabledKartTracks
                : [],
              disabledFishingLocations: Array.isArray(parsed.gameAssetConfig.disabledFishingLocations)
                ? parsed.gameAssetConfig.disabledFishingLocations
                : [],
              disabledBoardThemes: Array.isArray(parsed.gameAssetConfig.disabledBoardThemes)
                ? parsed.gameAssetConfig.disabledBoardThemes
                : [],
              updatedBy: parsed.gameAssetConfig.updatedBy ?? null,
              updatedAt: parsed.gameAssetConfig.updatedAt ?? null,
            }
          : {
              disabledKartTracks: [],
              disabledFishingLocations: [],
              disabledBoardThemes: [],
              updatedBy: null,
              updatedAt: null,
            },
        families: Array.isArray(parsed.families) ? parsed.families : [],
        familyLeaveCooldownUntilMs:
          parsed.familyLeaveCooldownUntilMs && typeof parsed.familyLeaveCooldownUntilMs === 'object'
            ? parsed.familyLeaveCooldownUntilMs
            : {},
        worldFamilyNews: Array.isArray(parsed.worldFamilyNews) ? parsed.worldFamilyNews : [],
        lastWeeklyFamilyRankingSettlementKey:
          typeof parsed.lastWeeklyFamilyRankingSettlementKey === 'string'
            ? parsed.lastWeeklyFamilyRankingSettlementKey
            : null,
        batchDefinitions: Array.isArray(parsed.batchDefinitions) ? parsed.batchDefinitions : [],
        batchManagementPermissions:
          parsed.batchManagementPermissions && typeof parsed.batchManagementPermissions === 'object'
            ? parsed.batchManagementPermissions
            : {},
        userCollectibleBadges:
          parsed.userCollectibleBadges && typeof parsed.userCollectibleBadges === 'object'
            ? parsed.userCollectibleBadges
            : {},
        collectibleEventBadgeGrants: Array.isArray(parsed.collectibleEventBadgeGrants)
          ? parsed.collectibleEventBadgeGrants
          : [],
        supportTickets: Array.isArray(parsed.supportTickets) ? parsed.supportTickets : [],
        appConfig: {
          welcomeBackInactivityDays:
            typeof parsed.appConfig?.welcomeBackInactivityDays === 'number' &&
            parsed.appConfig.welcomeBackInactivityDays >= 1
              ? Math.floor(parsed.appConfig.welcomeBackInactivityDays)
              : 7,
          maintenanceMode: Boolean(parsed.appConfig?.maintenanceMode),
          maintenanceMessage:
            typeof parsed.appConfig?.maintenanceMessage === 'string'
              ? parsed.appConfig.maintenanceMessage.slice(0, 240)
              : '',
          featureFlags: {
            ...DEFAULT_APP_FEATURE_FLAGS,
            ...(parsed.appConfig?.featureFlags && typeof parsed.appConfig.featureFlags === 'object'
              ? {
                  voiceRoomsEnabled:
                    typeof parsed.appConfig.featureFlags.voiceRoomsEnabled === 'boolean'
                      ? parsed.appConfig.featureFlags.voiceRoomsEnabled
                      : true,
                  gamesEnabled:
                    typeof parsed.appConfig.featureFlags.gamesEnabled === 'boolean'
                      ? parsed.appConfig.featureFlags.gamesEnabled
                      : true,
                  communityGiftsEnabled:
                    typeof parsed.appConfig.featureFlags.communityGiftsEnabled === 'boolean'
                      ? parsed.appConfig.featureFlags.communityGiftsEnabled
                      : true,
                  familiesEnabled:
                    typeof parsed.appConfig.featureFlags.familiesEnabled === 'boolean'
                      ? parsed.appConfig.featureFlags.familiesEnabled
                      : true,
                  marriageEnabled:
                    typeof parsed.appConfig.featureFlags.marriageEnabled === 'boolean'
                      ? parsed.appConfig.featureFlags.marriageEnabled
                      : true,
                  dailyRewardsEnabled:
                    typeof parsed.appConfig.featureFlags.dailyRewardsEnabled === 'boolean'
                      ? parsed.appConfig.featureFlags.dailyRewardsEnabled
                      : true,
                  newRegistrationsEnabled:
                    typeof parsed.appConfig.featureFlags.newRegistrationsEnabled === 'boolean'
                      ? parsed.appConfig.featureFlags.newRegistrationsEnabled
                      : true,
                }
              : {}),
          },
        },
      };
      // Enforce strictly the 25 real-artwork PNG rings and run one-time refund & couple safety migration
      const ringMigrationResult = runRemoveGenericRingsMigration(loaded);
      // One-time safe soft-removal migration for the 8 retired Charm & Guard achievement tags
      const tagRemovalMigrationResult = runRemoveEightAchievementTagsMigration(loaded);
      // Upsert new default Couple Home backgrounds (including Starlit Penthouse Suite)
      for (const defBg of DEFAULT_COUPLE_BACKGROUNDS) {
        if (!loaded.marriageConfig.defaultBackgrounds.some((b) => b.id === defBg.id)) {
          loaded.marriageConfig.defaultBackgrounds.unshift({ ...defBg });
        }
      }
      // Non-destructively upsert all 28 official RIVO gifts (10 Standard + 10 VIP + 8 Relationship Market) while preserving custom Admin-created gifts
      const officialIds = new Set(OFFICIAL_MASTER_28_GIFTS.map((g) => g.id));
      for (const defGift of OFFICIAL_MASTER_28_GIFTS) {
        const existingIdx = loaded.gifts.findIndex((g) => g.id === defGift.id);
        if (existingIdx === -1) {
          loaded.gifts.push({ ...defGift });
        } else {
          const ex = loaded.gifts[existingIdx];
          if (ex.submittedBy === 'system') {
            loaded.gifts[existingIdx] = {
              ...defGift,
              imageUrl: ex.imageAssetId ? ex.imageUrl : defGift.imageUrl,
              imageAssetId: ex.imageAssetId ?? null,
              animationUrl: ex.animationUrl ?? null,
              animationAssetId: ex.animationAssetId ?? null,
              soundUrl: ex.soundUrl ?? null,
              soundAssetId: ex.soundAssetId ?? null,
            };
          } else {
            const exBounds = calculateGiftReturnBounds(ex.price);
            ex.giftId = ex.id;
            ex.rarity = ex.rarity || resolveGiftRarity(ex.price, ex.minVipLevel || 0);
            ex.charmValue = exBounds.charm;
            ex.charmReward = exBounds.charm;
            ex.coinRewardMin = exBounds.minCoins;
            ex.coinRewardMax = exBounds.maxCoins;
            ex.animationTier = resolveGiftAnimationTier5(ex.price);
            ex.isCinematic = ex.price >= 10_000 || Boolean(ex.animationUrl);
            ex.approvalStatus = ex.status;
          }
        }
      }
      // Soft-deactivate legacy pre-update system placeholders (never delete so old transaction history stays intact)
      for (const g of loaded.gifts) {
        const gBounds = calculateGiftReturnBounds(g.price);
        g.giftId = g.id;
        g.minVipLevel = typeof g.minVipLevel === 'number' && g.minVipLevel >= 0 ? g.minVipLevel : 0;
        g.soundUrl = g.soundUrl !== undefined ? g.soundUrl : null;
        g.soundAssetId = g.soundAssetId !== undefined ? g.soundAssetId : null;
        g.approvalStatus = g.status;
        g.rarity = g.rarity || resolveGiftRarity(g.price, g.minVipLevel);
        g.charmValue = gBounds.charm;
        g.charmReward = gBounds.charm;
        g.coinRewardMin = gBounds.minCoins;
        g.coinRewardMax = gBounds.maxCoins;
        g.animationTier = resolveGiftAnimationTier5(g.price);
        g.isCinematic = g.price >= 10_000 || Boolean(g.animationUrl);
        if (g.submittedBy === 'system' && !officialIds.has(g.id)) {
          g.isActive = false;
        } else if (typeof g.isActive !== 'boolean') {
          g.isActive = true;
        }
        if (typeof g.sortOrder !== 'number') {
          g.sortOrder = g.submittedBy === 'system' ? 999 : 100;
        }
      }
      loaded.gifts.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.price - b.price);
      // Remove any residual bot / synthetic user accounts so only genuine registered users remain
      for (const [uid, candidate] of Object.entries(loaded.users)) {
        if (!isRealHumanUserRecord(candidate)) {
          delete loaded.users[uid];
          delete loaded.wallets[uid];
          if (loaded.adminRoles) delete loaded.adminRoles[uid];
        }
      }
      // Normalize pre-existing users with public profile fields, VIP 1 baseline, & privacy defaults
      for (const user of Object.values(loaded.users)) {
        if (typeof user.coverImageUrl !== 'string' || !user.coverImageUrl) {
          user.coverImageUrl = DEFAULT_PROFILE_COVER;
        }
        if (typeof user.avatarAssetId === 'undefined') user.avatarAssetId = null;
        if (typeof user.coverAssetId === 'undefined') user.coverAssetId = null;
        if (typeof user.signature !== 'string') {
          user.signature = user.bio || 'Connect. Play. Belong.';
        }
        if (!['MALE', 'FEMALE', 'NON_BINARY', 'UNDISCLOSED'].includes(user.gender)) {
          user.gender = 'UNDISCLOSED';
        }
        if (typeof user.countryCode !== 'string' || !user.countryCode) {
          user.countryCode = 'IN';
        }
        if (typeof user.countryName !== 'string' || !user.countryName) {
          user.countryName = 'India';
        }
        if (typeof user.language !== 'string' || !user.language) {
          user.language = 'en-IN';
        }
        if (typeof user.parentalControlEnabled !== 'boolean') {
          user.parentalControlEnabled = false;
        }
        if (typeof user.parentalPinHash === 'undefined') {
          user.parentalPinHash = null;
        }
        if (typeof user.privacyAllowMessages !== 'boolean') user.privacyAllowMessages = true;
        if (typeof user.privacyShowRelationships !== 'boolean') user.privacyShowRelationships = true;
        if (typeof user.privacyShowMoments !== 'boolean') user.privacyShowMoments = true;
        if (typeof user.privacyOnlineVisible !== 'boolean') user.privacyOnlineVisible = true;
        if (typeof user.privacyShowInGuardRankings !== 'boolean') {
          user.privacyShowInGuardRankings = true;
        }
        // Normalize Charm progression to 25-batch tiers (independent of userLevel)
        user.charmPoints = Math.max(0, Math.floor(user.charmReceived ?? user.charmPoints ?? 0));
        user.charmReceived = user.charmPoints;
        const normalizedCharm = computeCharmTier(user.charmPoints);
        user.charmTier = normalizedCharm.charmTier;
        user.charmLevel = normalizedCharm.charmLevel;
        // One-time server-side logged migration of any legacy balance into unified RIVO Coins wallet
        const legacyExtra = Math.max(
          0,
          Math.floor(Number((user as unknown as Record<string, unknown>).goldCoinsBalance) || 0)
        );
        if (legacyExtra > 0) {
          if (!loaded.wallets[user.uid]) {
            loaded.wallets[user.uid] = {
              uid: user.uid,
              balance: 0,
              totalRecharged: 0,
              totalSpent: 0,
              updatedAt: new Date().toISOString(),
            };
          }
          const w = loaded.wallets[user.uid];
          const before = w.balance;
          w.balance += legacyExtra;
          w.updatedAt = new Date().toISOString();
          const mergeTs = new Date().toISOString();
          loaded.walletTransactions.unshift({
            id: `wtx_merge_${crypto.randomBytes(5).toString('hex')}`,
            uid: user.uid,
            type: 'LEGACY_MERGE',
            amount: legacyExtra,
            balanceBefore: before,
            balanceAfter: w.balance,
            idempotencyKey: `legacy_balance_merge_${user.uid}`,
            referenceId: 'migration_legacy_v1',
            description: `Merged +${legacyExtra.toLocaleString()} legacy balance into RIVO Coins wallet`,
            createdAt: mergeTs,
          });
          loaded.coinLedger.unshift({
            id: `led_merge_${crypto.randomBytes(5).toString('hex')}`,
            userId: user.uid,
            amount: legacyExtra,
            balanceAfter: w.balance,
            type: 'LEGACY_MERGE',
            reference: 'migration_legacy_v1',
            description: `One-time migration into unified RIVO Coins`,
            time: mergeTs,
          });
          const prevMeta = loaded.migrationsCompleted['legacy_balance_merge_v1'] || {
            completedAt: mergeTs,
            migratedUsers: 0,
            totalMigratedCoins: 0,
          };
          loaded.migrationsCompleted['legacy_balance_merge_v1'] = {
            completedAt: mergeTs,
            migratedUsers: prevMeta.migratedUsers + 1,
            totalMigratedCoins: prevMeta.totalMigratedCoins + legacyExtra,
          };
        }
        delete (user as unknown as Record<string, unknown>).goldCoinsBalance;
        // Normalize VIP progression: VIP 1 is unlocked at 0 points for every user; keep fractional remainder
        user.vipPoints = Math.max(0, Math.floor(user.vipPoints || 0));
        user.vipCoinRemainder = Math.max(0, Math.min(VIP_COINS_PER_POINT - 1, Math.floor(user.vipCoinRemainder || 0)));
        user.vipLevel = computeVipLevelFromPoints(user.vipPoints);
        if (user.vipLevel >= 15) {
          user.vipTitle = 'RIVO LEGEND';
        } else if (typeof user.vipTitle === 'undefined') {
          user.vipTitle = null;
        }
        if (!Array.isArray(user.ownedCosmetics)) {
          user.ownedCosmetics = ['default', 'obsidian', 'none'];
        }
        for (let lvl = 1; lvl <= user.vipLevel; lvl++) {
          const frame = `vip_frame_${lvl}`;
          if (!user.ownedCosmetics.includes(frame)) user.ownedCosmetics.push(frame);
          if (lvl >= 4 && !user.ownedCosmetics.includes(`vip_entrance_${lvl}`)) {
            user.ownedCosmetics.push(`vip_entrance_${lvl}`);
          }
        }
        // Preserve any already-active unexpired Richie Rich / Vast Wealth timers from before this economy update
        if (!user.timedAchievementTags) {
          user.timedAchievementTags = {};
        }
        const nowMigrateMs = Date.now();
        const legacyTagPairs: Array<{
          tagId: 'richie_rich' | 'vast_wealth';
          batchId: 'ach_richie_rich' | 'ach_vast_wealth';
          name: string;
          legacyDays: number;
          packId: string;
        }> = [
          {
            tagId: 'richie_rich',
            batchId: 'ach_richie_rich',
            name: 'Richie Rich',
            legacyDays: 6,
            packId: 'pack_6',
          },
          {
            tagId: 'vast_wealth',
            batchId: 'ach_vast_wealth',
            name: 'Vast Wealth',
            legacyDays: 6,
            packId: 'pack_7',
          },
        ];
        for (const pair of legacyTagPairs) {
          if (!user.timedAchievementTags[pair.tagId]) {
            const prevEarnedIso = user.earnedBatchTimestamps?.[pair.batchId];
            if (prevEarnedIso) {
              const earnedMs = new Date(prevEarnedIso).getTime();
              const legacyExpMs = earnedMs + pair.legacyDays * DAY_MS;
              if (Number.isFinite(earnedMs) && legacyExpMs > nowMigrateMs) {
                user.timedAchievementTags[pair.tagId] = {
                  tagId: pair.tagId,
                  batchId: pair.batchId,
                  name: pair.name,
                  earnedAt: prevEarnedIso,
                  expiresAt: new Date(legacyExpMs).toISOString(),
                  durationDays: pair.legacyDays,
                  packId: pair.packId,
                  orderId: 'legacy_preserved',
                  reminderSentForExpiry: null,
                  expiredNoticeSentForExpiry: null,
                };
              }
            }
          }
        }
        // Normalize VIP subscription status cleanly & enforce VIP benefit expiry deactivation
        if (typeof user.vipStartedAt === 'undefined') user.vipStartedAt = null;
        if (typeof user.vipActivePlanId === 'undefined') user.vipActivePlanId = null;
        syncUserVipSubscriptionStatus(user, Date.now(), loaded);
        // Sync personal Guard points strictly from verified non-refunded gifts sent by THIS user
        const sentGiftTotal = loaded.giftTransactions.reduce((sum, tx) => {
          if (tx.status !== 'REFUNDED' && tx.senderId === user.uid && tx.totalCoins > 0) {
            return sum + tx.totalCoins;
          }
          return sum;
        }, 0);
        user.guardPoints = Math.max(Math.floor(user.guardPoints || 0), sentGiftTotal);
        // Normalize marriage & room history & welcome back tracking fields without altering existing accounts
        if (typeof user.activeMarriageId === 'undefined') user.activeMarriageId = null;
        if (!Array.isArray(user.ownedRingIds)) {
          user.ownedRingIds = [];
        } else if (user.ownedRingIds.includes('ring_eternal_solitaire')) {
          user.ownedRingIds = user.ownedRingIds.filter((id) => id !== 'ring_eternal_solitaire');
        }
        if (!Array.isArray(user.recentRoomIds)) user.recentRoomIds = [];
        if (!Array.isArray(user.followedRoomIds)) user.followedRoomIds = [];
        if (typeof user.lastMeaningfulActivityAt === 'undefined') {
          user.lastMeaningfulActivityAt = user.updatedAt || user.createdAt || new Date().toISOString();
        }
        if (typeof user.welcomeBackAcknowledgedAt === 'undefined') {
          user.welcomeBackAcknowledgedAt = null;
        }
      }
      // One-time points-based level migration: preserve every existing user's level with cumulative points and 0% bar
      const levelPointsMigrationResult = runOneTimeLevelPointsMigration(loaded);
      // One-time backfill of per-pair Guard ledger from historical Charm-bearing gifts
      const guardBackfilled = backfillGuardPairsIfNeeded(loaded);
      // Non-destructive backfill of 10-level BFF Bond records & dual-profile sync
      const bffBackfilled = backfillBffBondsIfNeeded(loaded);
      // Normalize any pre-existing rooms on restart so permanent rooms retain config & ownership cleanly
      for (const room of Object.values(loaded.rooms)) {
        if (!room.roomType) {
          room.roomType = 'NORMAL';
          room.isPermanent = false;
          room.permanentRoomId = null;
        }
        // Remove legacy Official room category & official layout flag
        if ((room.category as string) === 'Official') {
          room.category = 'Lounge';
        }
        delete (room as unknown as Record<string, unknown>).isOfficialLayout;
        room.extraSeatsEnabled =
          room.roomType === 'ADVANCED' &&
          (room.roomLevel || 0) >= 8 &&
          room.extraSeatsEnabled === true;
        const targetSeatCount = room.extraSeatsEnabled ? 16 : 10;
        room.seatCapacity = targetSeatCount as 10 | 16;
        room.partnerSeatEnabled = typeof room.partnerSeatEnabled === 'boolean' ? room.partnerSeatEnabled : false;
        // Enforce 10 main seats (+ 6 extra lower seats when Room Lv.8+ & extraSeatsEnabled)
        const normalizedSeats: RoomSeat[] = [];
        for (let i = 0; i < targetSeatCount; i++) {
          const existing = Array.isArray(room.seats) ? room.seats[i] : undefined;
          const expectedType: RoomSeat['seatType'] =
            i === 0 ? 'OWNER' : i === 1 && room.partnerSeatEnabled ? 'PARTNER' : 'SPEAKER';
          normalizedSeats.push(
            existing
              ? { ...existing, seatIndex: i, seatType: expectedType }
              : {
                  seatIndex: i,
                  seatType: expectedType,
                  occupantUid: null,
                  occupantName: null,
                  occupantAvatar: null,
                  occupantVipLevel: 0,
                  occupantFrameId: null,
                  isLocked: false,
                  isMicMuted: true,
                  isMicLive: false,
                  isSpeaking: false,
                }
          );
        }
        room.seats = normalizedSeats;
        enforceFixedOwnerSeat(room, loaded.users);
        if (!room.region) room.region = 'Global';
        if (!room.coverImage || room.coverImage.startsWith('/src/assets/images/')) {
          room.coverImage = room.coverImage
            ? room.coverImage.replace('/src/assets/images/', '/assets/images/')
            : '/assets/images/rivo_lounge_cover_1795605509115.jpg';
        }
        const rawMode = String(room.roomMode || 'VOICE').toUpperCase();
        if (rawMode !== 'VOICE' && rawMode !== 'VIDEO') {
          // One-time migration: legacy Auction rooms become Normal (VOICE) rooms while preserving everything else
          room.roomMode = 'VOICE';
          const prevMig = loaded.migrationsCompleted['auction_room_migration_v1'] || {
            completedAt: new Date().toISOString(),
            migratedUsers: 0,
            totalMigratedCoins: 0,
          };
          loaded.migrationsCompleted['auction_room_migration_v1'] = {
            completedAt: new Date().toISOString(),
            migratedUsers: prevMig.migratedUsers + 1,
            totalMigratedCoins: prevMig.totalMigratedCoins,
          };
        } else {
          room.roomMode = rawMode as 'VOICE' | 'VIDEO';
        }
        if (!Array.isArray(room.tags)) {
          room.tags = [];
        }
        // Permanently strip deleted Auction room fields
        const roomAny = room as unknown as Record<string, unknown>;
        delete roomAny.auctionState;
        delete roomAny.relationshipAuction;
        room.allowEveryoneAddVideo = Boolean(room.allowEveryoneAddVideo);
        if (room.roomMode !== 'VIDEO') {
          room.youtubeState = null;
        } else if (room.youtubeState && typeof room.youtubeState === 'object') {
          const ytAny = room.youtubeState as unknown as Record<string, unknown>;
          const videoId = typeof ytAny.videoId === 'string' && ytAny.videoId ? ytAny.videoId : null;
          let startedAtServerTime =
            typeof ytAny.startedAtServerTime === 'number' && Number.isFinite(ytAny.startedAtServerTime)
              ? ytAny.startedAtServerTime
              : null;
          if (videoId && startedAtServerTime === null) {
            const legacySec = Math.max(0, Number(ytAny.currentTimeSec) || 0);
            startedAtServerTime = Date.now() - Math.floor(legacySec * 1000);
          }
          room.youtubeState = {
            videoId,
            title: videoId ? String(ytAny.title || `YouTube Video (${videoId})`) : null,
            thumbnailUrl: videoId
              ? String(ytAny.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`)
              : null,
            channelName: typeof ytAny.channelName === 'string' ? ytAny.channelName : null,
            durationSec:
              typeof ytAny.durationSec === 'number' && Number.isFinite(ytAny.durationSec)
                ? ytAny.durationSec
                : null,
            durationLabel: typeof ytAny.durationLabel === 'string' ? ytAny.durationLabel : null,
            startedAtServerTime: videoId ? startedAtServerTime : null,
            queue: Array.isArray(ytAny.queue) ? ytAny.queue : [],
            updatedAt: typeof ytAny.updatedAt === 'string' ? ytAny.updatedAt : new Date().toISOString(),
            updatedByUid: typeof ytAny.updatedByUid === 'string' ? ytAny.updatedByUid : null,
            updatedByName: typeof ytAny.updatedByName === 'string' ? ytAny.updatedByName : null,
          };
        }
        if (!room.permanentMembers) room.permanentMembers = [];
        if (!room.fanUids) room.fanUids = [];
        if (!room.contributions) room.contributions = {};
        if (!room.giftContributions || typeof room.giftContributions !== 'object') {
          room.giftContributions = {};
        }
        delete (room as unknown as Record<string, unknown>).redPackets;
        if (room.expState) {
          delete (room.expState as unknown as Record<string, unknown>).todayRedPacketExp;
        }
        if (typeof room.nextJoinSequence !== 'number') room.nextJoinSequence = (room.participants?.length || 0) + 1;
        // Normalize participant & member charm tiers + synced VIP nameColor
        for (const p of room.participants || []) {
          const uRec = loaded.users[p.uid];
          if (uRec) {
            p.charmTier = uRec.charmTier;
            p.charmLevel = uRec.charmLevel;
            p.nameColor = uRec.nameColor;
          } else if ((p.charmTier as string) === 'DIAMOND') {
            p.charmTier = 'CROWN';
            p.charmLevel = Math.min(25, Math.max(4, p.charmLevel || 4));
          }
        }
        for (const m of room.permanentMembers || []) {
          const uRec = loaded.users[m.uid];
          if (uRec) {
            m.charmTier = uRec.charmTier;
            m.charmLevel = uRec.charmLevel;
          } else if ((m.charmTier as string) === 'DIAMOND') {
            m.charmTier = 'CROWN';
            m.charmLevel = Math.min(25, Math.max(4, m.charmLevel || 4));
          }
        }
        const isCpRoom = Boolean(room.isWeddingRoom || room.marriageId || room.weddingId);
        room.roleLimits = getRoomRoleLimitsForLevel(
          room.roomType === 'ADVANCED' ? Math.max(1, room.roomLevel || 1) : 1,
          isCpRoom
        );
        const allowedPresets = new Set([
          'NEON_NIGHT_LOUNGE',
          'LUXURY_PENTHOUSE',
          'STARRY_SKY',
          'GARDEN',
          'COZY_CAFE',
          'ROYAL_PURPLE',
          'NEON_BLUE_GALAXY',
          'BLACK_GOLD_ROYAL',
        ]);
        const validPreset =
          room.background?.preset && allowedPresets.has(room.background.preset)
            ? room.background.preset
            : 'NEON_NIGHT_LOUNGE';
        const isEligibleCustom =
          room.roomType === 'ADVANCED' &&
          (room.roomLevel || 1) >= 10 &&
          room.background?.mode === 'CUSTOM' &&
          Boolean(room.background?.customAssetId) &&
          Boolean(room.background?.customAssetUrl) &&
          room.background?.moderationStatus !== 'REMOVED';
        room.background = {
          mode: isEligibleCustom ? 'CUSTOM' : 'PRESET',
          preset: validPreset,
          customAssetId: room.background?.customAssetId || null,
          customAssetUrl: room.background?.customAssetUrl || null,
          cropPositionX:
            typeof room.background?.cropPositionX === 'number'
              ? Math.max(0, Math.min(100, room.background.cropPositionX))
              : 50,
          cropPositionY:
            typeof room.background?.cropPositionY === 'number'
              ? Math.max(0, Math.min(100, room.background.cropPositionY))
              : 50,
          cropZoom:
            typeof room.background?.cropZoom === 'number'
              ? Math.max(1, Math.min(2.5, room.background.cropZoom))
              : 1,
          allowLeadershipManageCustom: Boolean(room.background?.allowLeadershipManageCustom),
          moderationStatus: room.background?.moderationStatus === 'REMOVED' ? 'REMOVED' : 'APPROVED',
          updatedByUid: room.background?.updatedByUid || null,
          updatedAt: room.background?.updatedAt || null,
        };
      }
      if (!loaded.profileMediaData || typeof loaded.profileMediaData !== 'object') {
        loaded.profileMediaData = {};
      }
      // Clean out any synthetic QA/bot profiles accidentally persisted into user directory
      let removedSyntheticUsers = false;
      for (const uid of Object.keys(loaded.users)) {
        const u = loaded.users[uid];
        if (!isRealHumanUserRecord(u)) {
          delete loaded.users[uid];
          delete loaded.wallets[uid];
          removedSyntheticUsers = true;
        }
      }
      if (
        ringMigrationResult.ran ||
        ringMigrationResult.catalogChanged ||
        tagRemovalMigrationResult.ran ||
        tagRemovalMigrationResult.catalogChanged ||
        levelPointsMigrationResult.ran ||
        guardBackfilled ||
        bffBackfilled ||
        removedSyntheticUsers
      ) {
        try {
          saveStore(loaded);
        } catch (saveErr) {
          console.error('Failed to persist post-migration RIVO store:', saveErr);
        }
      }
      return loaded;
    }
  } catch (err) {
    console.error('Failed to load persisted RIVO store, preserving existing file before fallback:', err);
    try {
      if (fs.existsSync(STORE_PATH)) {
        const backupPath = `${STORE_PATH}.recovery-${Date.now()}.bak`;
        fs.copyFileSync(STORE_PATH, backupPath);
      }
    } catch {
      // ignore backup failure
    }
  }
  const fresh = createInitialStore();
  if (!fs.existsSync(STORE_PATH)) {
    saveStore(fresh);
  }
  return fresh;
}

function saveStore(current: PersistedStore = store) {
  remoteStoreDirty = true;
  pendingLocalDirty = false;
  if (deferredSaveTimer) {
    clearTimeout(deferredSaveTimer);
    deferredSaveTimer = null;
    deferredSaveDeadlineMs = 0;
  }
  const startNs = Number(process.hrtime.bigint());
  try {
    if (!dataDirEnsured) {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      dataDirEnsured = true;
    }
    const serialized = JSON.stringify(current);
    const tmpPath = `${STORE_PATH}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, serialized, 'utf8');
    fs.renameSync(tmpPath, STORE_PATH);
    const elapsedMs = (Number(process.hrtime.bigint()) - startNs) / 1_000_000;
    recordStoreWrite(elapsedMs, Buffer.byteLength(serialized, 'utf8'));
  } catch (err) {
    dataDirEnsured = false;
    console.warn('[RIVO STORE] Failed to persist local store file:', err);
  }
}

export function flushPendingStoreSave(): void {
  if (pendingLocalDirty) {
    saveStore(store);
  }
}

/**
 * Coalesces high-frequency non-financial store updates (e.g. room presence, view counters,
 * background maintenance ticks) so rapid bursts perform a single atomic disk write.
 * Critical wallet, gift, payment, order, and session mutations MUST call persistStore().
 */
export function persistStoreDeferred(debounceMs = 250, maxWaitMs = 1000): void {
  remoteStoreDirty = true;
  pendingLocalDirty = true;
  const now = Date.now();
  if (!deferredSaveDeadlineMs) {
    deferredSaveDeadlineMs = now + maxWaitMs;
  }
  const remaining = Math.max(0, deferredSaveDeadlineMs - now);
  const waitMs = Math.min(debounceMs, remaining);
  if (deferredSaveTimer) {
    clearTimeout(deferredSaveTimer);
  }
  deferredSaveTimer = setTimeout(() => {
    deferredSaveTimer = null;
    deferredSaveDeadlineMs = 0;
    if (pendingLocalDirty) {
      saveStore(store);
    }
  }, waitMs);
  if (typeof deferredSaveTimer.unref === 'function') {
    deferredSaveTimer.unref();
  }
}

export async function hydrateStoreFromRemoteIfConfigured(force = false): Promise<boolean> {
  if (!isRemoteStateStoreConfigured()) return false;
  const now = Date.now();
  if (!force && now - lastRemoteHydrateAtMs < 1500) {
    return false;
  }
  const remoteJson = await fetchRemoteStoreJson();
  lastRemoteHydrateAtMs = Date.now();
  if (!remoteJson) return false;
  try {
    // Validate JSON before writing to disk & reloading store
    JSON.parse(remoteJson);
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${STORE_PATH}.remote.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, remoteJson, 'utf8');
    fs.renameSync(tmpPath, STORE_PATH);
    store = loadStore();
    remoteStoreDirty = false;
    return true;
  } catch (err) {
    console.warn('[RIVO STORE] Failed to hydrate remote store payload:', err);
    return false;
  }
}

export async function flushStoreToRemoteIfDirty(): Promise<boolean> {
  if (!remoteStoreDirty || !isRemoteStateStoreConfigured()) return false;
  try {
    const ok = await saveRemoteStoreJson(JSON.stringify(store));
    if (ok) {
      remoteStoreDirty = false;
    }
    return ok;
  } catch (err) {
    console.warn('[RIVO STORE] Failed to flush store to remote state:', err);
    return false;
  }
}

// In-process async mutex to serialize atomic financial mutations
let mutationChain: Promise<unknown> = Promise.resolve();
export function withStoreLock<T>(fn: () => T | Promise<T>): Promise<T> {
  const run = mutationChain.then(fn, fn);
  mutationChain = run.catch(() => {});
  return run;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 32);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function computeCharmTier(charmPoints: number): {
  charmTier: CharmTier;
  charmLevel: number;
} {
  const pts = Math.max(0, Math.floor(charmPoints || 0));
  let matched = CHARM_BATCH_THRESHOLDS[0];
  for (let i = 0; i < CHARM_BATCH_THRESHOLDS.length; i++) {
    if (pts >= CHARM_BATCH_THRESHOLDS[i].minCharm) {
      matched = CHARM_BATCH_THRESHOLDS[i];
    }
  }
  return {
    charmTier: matched.tier,
    charmLevel: matched.level,
  };
}

export function computeVipLevelFromPoints(points: number): number {
  return computeSlowVipLevelFromPoints(points);
}

/**
 * Checks whether two users are currently active CP / Marriage partners.
 * Gifts sent to an active CP partner award 0 Gold and 0 Charm (Love points + CP level ONLY).
 */
export function isActiveCpPartner(uidA: string, uidB: string, storeRef?: PersistedStore): boolean {
  if (!uidA || !uidB || uidA === uidB) return false;
  const targetStore = storeRef ?? store;
  for (const marriage of Object.values(targetStore.marriages || {})) {
    if (marriage.status !== 'ACTIVE') continue;
    const isPair =
      (marriage.partnerOneId === uidA && marriage.partnerTwoId === uidB) ||
      (marriage.partnerOneId === uidB && marriage.partnerTwoId === uidA);
    if (isPair) return true;
  }
  return false;
}

export { hasActiveVip, getEffectiveVipLevel };

export function getUserPersonalGuardPoints(uid: string): number {
  const user = store.users[uid];
  if (!user) return 0;
  let total = 0;
  for (const tx of store.giftTransactions) {
    if (tx.status === 'REFUNDED') continue;
    if (tx.senderId === uid && tx.totalCoins > 0) {
      total += tx.totalCoins;
    }
  }
  const guardPoints = Math.max(0, Math.floor(total));
  user.guardPoints = guardPoints;
  return guardPoints;
}

export function getActiveOwnedShopFrames(
  uid: string,
  nowMs: number = Date.now(),
  storeRef?: PersistedStore
): OwnedProfileFrame[] {
  const targetStore = storeRef ?? store;
  const list = targetStore.userOwnedFrames?.[uid] || [];
  return list.filter((f) => {
    const exp = new Date(f.expiresAt).getTime();
    return Number.isFinite(exp) && exp > nowMs;
  });
}

export function syncUserActiveFrame(
  user: RivoUserRecord,
  nowMs: number = Date.now(),
  storeRef?: PersistedStore
): void {
  const frameId = user.frameId || 'default';
  if (frameId === 'default') return;
  if (isVipExclusiveFrameId(frameId)) {
    if (user.vipSubscriptionStatus !== 'ACTIVE') {
      const activeShop = getActiveOwnedShopFrames(user.uid, nowMs, storeRef);
      user.frameId = activeShop[0]?.frameId || 'default';
    }
    return;
  }
  const isShopFrame = OFFICIAL_SHOP_ANIMATED_FRAMES.some((f) => f.id === frameId);
  if (isShopFrame) {
    const activeShop = getActiveOwnedShopFrames(user.uid, nowMs, storeRef);
    if (!activeShop.some((f) => f.frameId === frameId)) {
      user.frameId = 'default';
    }
  }
}

/**
 * Synchronizes a user's INR VIP subscription status (ACTIVE / EXPIRED / NONE) against current time.
 * When VIP expires or is inactive, ALL VIP benefits (VIP frames, VIP name colors, VIP entrance effects)
 * automatically deactivate until VIP is renewed/repurchased.
 */
export function syncUserVipSubscriptionStatus(
  user: RivoUserRecord,
  nowMs: number = Date.now(),
  storeRef?: PersistedStore
): 'ACTIVE' | 'EXPIRED' | 'NONE' {
  let status: 'ACTIVE' | 'EXPIRED' | 'NONE' = 'NONE';
  if (user.vipExpiresAt) {
    const expiresMs = new Date(user.vipExpiresAt).getTime();
    if (Number.isFinite(expiresMs)) {
      status = expiresMs > nowMs ? 'ACTIVE' : 'EXPIRED';
    }
  }
  user.vipSubscriptionStatus = status;

  if (status !== 'ACTIVE') {
    // Deactivate VIP-exclusive profile frames, VIP name colors, and VIP entrance effects
    if (isVipExclusiveFrameId(user.frameId)) {
      const activeShop = getActiveOwnedShopFrames(user.uid, nowMs, storeRef);
      user.frameId = activeShop[0]?.frameId || 'default';
    }
    if (user.nameColor && user.nameColor.toUpperCase() !== '#FFFFFF') {
      user.nameColor = '#FFFFFF';
    }
    if (user.entranceEffectId && user.entranceEffectId.startsWith('vip_entrance_')) {
      user.entranceEffectId = 'none';
    }
  }
  syncUserActiveFrame(user, nowMs, storeRef);
  syncUserActiveChatBubble(user, nowMs, storeRef);
  return status;
}

export function getActiveOwnedChatBubbles(
  uid: string,
  nowMs: number = Date.now(),
  storeRef?: PersistedStore
): OwnedChatBubbleRecord[] {
  const targetStore = storeRef ?? store;
  const list = targetStore.userOwnedChatBubbles?.[uid] || [];
  return list.filter((b) => {
    if (!b.expiresAt) return true; // permanent grant
    const exp = new Date(b.expiresAt).getTime();
    return Number.isFinite(exp) && exp > nowMs;
  });
}

export function syncUserActiveChatBubble(
  user: RivoUserRecord,
  nowMs: number = Date.now(),
  storeRef?: PersistedStore
): void {
  const bubbleId = user.chatBubbleId || 'default';
  if (bubbleId === 'default' || bubbleId === 'none') {
    user.chatBubbleId = 'default';
    return;
  }
  const skin = getChatBubbleSkin(bubbleId);
  if (!skin) {
    user.chatBubbleId = 'default';
    return;
  }
  const activeOwned = getActiveOwnedChatBubbles(user.uid, nowMs, storeRef);
  if (activeOwned.some((b) => b.bubbleId === skin.id)) {
    return;
  }
  if (skin.source === 'vip') {
    const vipActive = user.vipSubscriptionStatus === 'ACTIVE';
    const effVip = vipActive ? Math.max(1, Math.min(15, Number(user.vipLevel || 0))) : 0;
    const minVip = skin.minVipLevel ?? VIP_FREE_BUBBLE_MIN_LEVEL;
    if (vipActive && effVip >= minVip) {
      return;
    }
  }
  // Automatically revert expired or ineligible bubble skin to default
  user.chatBubbleId = 'default';
}

export function getEffectiveChatBubbleId(
  user: RivoUserRecord | undefined | null,
  nowMs: number = Date.now(),
  storeRef?: PersistedStore
): string | null {
  if (!user) return null;
  syncUserActiveChatBubble(user, nowMs, storeRef);
  const id = user.chatBubbleId || 'default';
  if (id === 'default' || id === 'none') return null;
  return CHAT_BUBBLE_SKINS.some((s) => s.id === id) ? id : null;
}

export function expireElapsedVipSubscriptions(nowMs: number = Date.now()): number {
  let expiredCount = 0;
  for (const user of Object.values(store.users)) {
    if (!isRealHumanUserRecord(user)) continue;
    const prev = user.vipSubscriptionStatus;
    const next = syncUserVipSubscriptionStatus(user, nowMs);
    if (prev !== 'EXPIRED' && next === 'EXPIRED') {
      expiredCount += 1;
    }
  }
  for (const sub of store.vipSubscriptions) {
    if (sub.status === 'ACTIVE' && new Date(sub.expiresAt).getTime() <= nowMs) {
      sub.status = 'EXPIRED';
      expiredCount += 1;
    }
  }
  if (expiredCount > 0) {
    saveStore();
  }
  return expiredCount;
}

let lastMaintenanceIstDateKey = '';

function extractAssetFilename(urlOrId: unknown): string | null {
  if (typeof urlOrId !== 'string') return null;
  const trimmed = urlOrId.trim();
  if (!trimmed) return null;
  const base = trimmed.split('?')[0].split('/').pop() || '';
  return base.length >= 8 ? base : null;
}

export function collectReferencedMediaAssetIds(): Set<string> {
  const refs = new Set<string>();
  const add = (val: unknown) => {
    const name = extractAssetFilename(val);
    if (name) refs.add(name);
  };

  for (const user of Object.values(store.users)) {
    add(user.avatarAssetId);
    add(user.avatarUrl);
    add(user.coverAssetId);
    add(user.coverImageUrl);
  }
  for (const room of Object.values(store.rooms)) {
    const r = room as any;
    add(r.customBackgroundUrl);
    add(r.customBackgroundAssetId);
    add(r.backgroundImageUrl);
    add(r.backgroundAssetId);
    add(room.coverImage);
    add(r.coverAssetId);
  }
  for (const gift of store.gifts) {
    add(gift.imageUrl);
  }
  for (const ticket of store.supportTickets) {
    add(ticket.attachmentAssetId);
    add(ticket.attachmentUrl);
    for (const reply of ticket.replies || []) {
      add((reply as any).attachmentUrl);
    }
  }
  for (const order of store.unifiedOrders) {
    add((order as any).screenshotUrl);
  }
  for (const marriage of Object.values(store.marriages)) {
    add((marriage as any).customBackgroundUrl);
  }
  for (const moment of store.moments || []) {
    for (const media of moment.mediaItems || []) {
      add(media.url);
      add(media.id);
    }
  }
  for (const fam of store.families || []) {
    add(fam.emblemImageUrl);
  }
  for (const g of store.collectibleEventBadgeGrants || []) {
    add(g.imageUrl);
  }
  return refs;
}

/**
 * Runs scheduled server-side data lifecycle jobs:
 * 1) VIP subscription & benefit expiry
 * 2) Timed shop frames & 1-day/timed package reward expiry
 * 3) Stale pending payment order expiry
 * 4) Daily 00:00 IST resets (daily free-coin history, daily activity, daily game missions, daily room EXP)
 * 5) Cleanup of old ended events (>30 days) and stale idempotency keys (>30 days)
 */
export function runScheduledMaintenanceJobs(nowMs: number = Date.now()): {
  istDateRolledOver: boolean;
  expiredVip: number;
  expiredFrames: number;
  expiredPackageItems: number;
  expiredOrders: number;
  prunedEvents: number;
} {
  let dirty = false;
  const currentIstDateKey = getIstDateKey(nowMs);
  const istDateRolledOver =
    Boolean(lastMaintenanceIstDateKey) && lastMaintenanceIstDateKey !== currentIstDateKey;
  lastMaintenanceIstDateKey = currentIstDateKey;

  // 1) VIP expiry & automatic deactivation of VIP frames/nameColors/entranceEffects
  const expiredVip = expireElapsedVipSubscriptions(nowMs);

  // 2) Timed shop frames expiry & unequip
  let expiredFrames = 0;
  const frameAuditGraceMs = 7 * DAY_MS;
  for (const [uid, ownedList] of Object.entries(store.userOwnedFrames || {})) {
    if (!Array.isArray(ownedList)) continue;
    const before = ownedList.length;
    const kept = ownedList.filter((item) => {
      const expMs = new Date(item.expiresAt).getTime();
      if (!Number.isFinite(expMs)) return true;
      if (expMs <= nowMs) {
        expiredFrames += 1;
        return nowMs - expMs < frameAuditGraceMs;
      }
      return true;
    });
    if (kept.length !== before) {
      store.userOwnedFrames[uid] = kept;
      dirty = true;
    }
    const user = store.users[uid];
    if (user) {
      const prevFrame = user.frameId;
      syncUserActiveFrame(user, nowMs);
      if (user.frameId !== prevFrame) {
        dirty = true;
      }
      const prevBubble = user.chatBubbleId;
      syncUserActiveChatBubble(user, nowMs);
      if (user.chatBubbleId !== prevBubble) {
        dirty = true;
      }
    }
  }

  // 2b) Timed chat bubbles expiry & auto-revert to default
  for (const [uid, ownedList] of Object.entries(store.userOwnedChatBubbles || {})) {
    if (!Array.isArray(ownedList)) continue;
    const before = ownedList.length;
    const kept = ownedList.filter((item) => {
      if (!item.expiresAt) return true;
      const expMs = new Date(item.expiresAt).getTime();
      if (!Number.isFinite(expMs)) return true;
      if (expMs <= nowMs) {
        return nowMs - expMs < frameAuditGraceMs;
      }
      return true;
    });
    if (kept.length !== before) {
      store.userOwnedChatBubbles[uid] = kept;
      dirty = true;
    }
    const user = store.users[uid];
    if (user) {
      const prevBubble = user.chatBubbleId;
      syncUserActiveChatBubble(user, nowMs);
      if (user.chatBubbleId !== prevBubble) {
        dirty = true;
      }
    }
  }

  // 3) Expire timed 1-day / package inventory rewards (frames, entrance effects, timed badges)
  let expiredPackageItems = 0;
  for (const [uid, items] of Object.entries(store.userPackageItems || {})) {
    if (!Array.isArray(items) || items.length === 0) continue;
    const kept: PackageInventoryItem[] = [];
    for (const item of items) {
      const expMs = item.expiresAt ? new Date(item.expiresAt).getTime() : NaN;
      if (Number.isFinite(expMs) && expMs <= nowMs) {
        expiredPackageItems += 1;
        dirty = true;
        const user = store.users[uid];
        const targetCosmetic = item.cosmeticId || item.rewardKey;
        if (
          user &&
          (item.category === 'ENTRANCE_EFFECT' || item.category === 'ENTRANCE_AURA') &&
          targetCosmetic &&
          user.entranceEffectId === targetCosmetic
        ) {
          user.entranceEffectId = 'none';
        }
        if (
          user &&
          (item.category === 'AVATAR_FRAME' || item.category === 'COSMETIC_FRAME') &&
          targetCosmetic &&
          user.frameId === targetCosmetic
        ) {
          syncUserActiveFrame(user, nowMs);
        }
        continue;
      }
      kept.push(item);
    }
    if (kept.length !== items.length) {
      store.userPackageItems[uid] = kept;
    }
  }

  // 4) Expire stale pending payment orders whose QR window elapsed
  let expiredOrders = 0;
  for (const order of store.unifiedOrders || []) {
    if (order.status === 'PENDING' && order.expiresAt) {
      const expMs = new Date(order.expiresAt).getTime();
      if (Number.isFinite(expMs) && expMs <= nowMs) {
        order.status = 'EXPIRED';
        order.updatedAt = new Date(nowMs).toISOString();
        expiredOrders += 1;
        dirty = true;
      }
    }
  }

  // 5) 00:00 IST Daily Resets & Historical Pruning (runs on boot & at every IST midnight rollover)
  let prunedEvents = 0;
  const cutoff14DaysKey = getIstDateKey(nowMs - 14 * DAY_MS);

  // Reset daily activity buckets from previous IST days
  for (const [uid, act] of Object.entries(store.dailyActivity || {})) {
    if (act && act.dayKey !== currentIstDateKey) {
      store.dailyActivity[uid] = {
        dayKey: currentIstDateKey,
        roomsJoined: 0,
        roomsFollowed: 0,
        gamesPlayed: 0,
        giftsSent: 0,
        chatMessages: 0,
        roomMinutes: 0,
      };
      dirty = true;
    }
  }

  // Reset daily game profile mission counters at 00:00 IST
  for (const profile of Object.values(store.gameProfiles || {})) {
    if (profile && profile.dayKey !== currentIstDateKey) {
      profile.dayKey = currentIstDateKey;
      profile.playedToday = 0;
      profile.wonToday = 0;
      profile.claimedMissionIds = [];
      profile.streakBonusDayKey = currentIstDateKey;
      profile.streakBonusEarnedToday = 0;
      dirty = true;
    }
  }

  // Reset daily room EXP counters at 00:00 IST
  for (const room of Object.values(store.rooms || {})) {
    const r = room as any;
    if (r.dailyExpDate && r.dailyExpDate !== currentIstDateKey) {
      r.dailyExpDate = currentIstDateKey;
      r.dailyExpEarned = 0;
      dirty = true;
    }
  }

  // Prune daily buckets older than 14 IST days
  for (const buckets of Object.values(store.dailyFreeCoinsEarned || {})) {
    for (const dayKey of Object.keys(buckets)) {
      if (dayKey < cutoff14DaysKey) {
        delete buckets[dayKey];
        dirty = true;
      }
    }
  }
  for (const buckets of Object.values(store.freeGameDailyRewards || {})) {
    for (const dayKey of Object.keys(buckets)) {
      if (dayKey < cutoff14DaysKey) {
        delete buckets[dayKey];
        dirty = true;
      }
    }
  }
  for (const buckets of Object.values(store.referralDailyCounts || {})) {
    for (const dayKey of Object.keys(buckets)) {
      if (dayKey < cutoff14DaysKey) {
        delete buckets[dayKey];
        dirty = true;
      }
    }
  }

  // Cleanup ended events older than 30 days
  const thirtyDaysMs = 30 * DAY_MS;
  if (Array.isArray(store.events) && store.events.length > 0) {
    const before = store.events.length;
    store.events = store.events.filter((ev) => {
      const endMs = new Date(ev.endsAt).getTime();
      if (!Number.isFinite(endMs)) return true;
      return nowMs - endMs < thirtyDaysMs;
    });
    prunedEvents = before - store.events.length;
    if (prunedEvents > 0) dirty = true;
  }

  // Prune idempotency keys older than 30 days
  for (const [key, meta] of Object.entries(store.usedIdempotencyKeys || {})) {
    const ts = new Date(meta?.createdAt || 0).getTime();
    if (Number.isFinite(ts) && nowMs - ts > thirtyDaysMs) {
      delete store.usedIdempotencyKeys[key];
      dirty = true;
    }
  }

  // Cap notification/message collections
  if (store.systemNotifications.length > 200) {
    store.systemNotifications = store.systemNotifications.slice(0, 200);
    dirty = true;
  }
  if (store.officialMessages.length > 5000) {
    store.officialMessages = store.officialMessages.slice(0, 5000);
    dirty = true;
  }

  if (dirty) {
    saveStore();
  }

  return {
    istDateRolledOver,
    expiredVip,
    expiredFrames,
    expiredPackageItems,
    expiredOrders,
    prunedEvents,
  };
}

export function getAdminRoleForUser(
  uid: string,
  email: string,
  emailVerified: boolean,
  tokenClaimRole?: 'admin' | 'superAdmin' | null
): AdminRole | null {
  if (emailVerified && email.toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toLowerCase()) {
    return 'SUPER_ADMIN';
  }
  if (emailVerified && tokenClaimRole === 'superAdmin') {
    return 'SUPER_ADMIN';
  }
  if (store.adminRoles[uid]) {
    return store.adminRoles[uid];
  }
  if (emailVerified && tokenClaimRole === 'admin') {
    return 'ADMIN';
  }
  return null;
}

function rekeyUidMap<T>(map: Record<string, T> | undefined, oldUid: string, newUid: string): void {
  if (!map || oldUid === newUid) return;
  if (Object.prototype.hasOwnProperty.call(map, oldUid) && !Object.prototype.hasOwnProperty.call(map, newUid)) {
    map[newUid] = map[oldUid];
  }
  if (Object.prototype.hasOwnProperty.call(map, oldUid)) {
    delete map[oldUid];
  }
}

function migrateLinkedAccountUid(oldUid: string, newUid: string): void {
  if (!oldUid || !newUid || oldUid === newUid) return;

  // Move wallet & update uid inside wallet record
  if (store.wallets[oldUid]) {
    const oldWallet = store.wallets[oldUid];
    if (!store.wallets[newUid]) {
      store.wallets[newUid] = { ...oldWallet, uid: newUid };
    }
    delete store.wallets[oldUid];
  }

  // Move per-user indexed maps cleanly
  rekeyUidMap(store.adminRoles, oldUid, newUid);
  rekeyUidMap(store.blockedUsers, oldUid, newUid);
  rekeyUidMap(store.recentCoPlayers, oldUid, newUid);
  rekeyUidMap(store.userSessions, oldUid, newUid);
  if (store.userSessions?.[newUid]) {
    store.userSessions[newUid].uid = newUid;
  }
  rekeyUidMap(store.taskClaims, oldUid, newUid);
  rekeyUidMap(store.profileVisitors, oldUid, newUid);
  rekeyUidMap(store.dailyActivity, oldUid, newUid);
  rekeyUidMap(store.freeGameDailyRewards, oldUid, newUid);
  rekeyUidMap(store.referralDailyCounts, oldUid, newUid);
  rekeyUidMap(store.dailyFreeCoinsEarned, oldUid, newUid);
  rekeyUidMap(store.userPackageItems, oldUid, newUid);
  rekeyUidMap(store.kartGarages, oldUid, newUid);
  rekeyUidMap(store.userOwnedFrames, oldUid, newUid);
  rekeyUidMap(store.userOwnedChatBubbles, oldUid, newUid);
  rekeyUidMap(store.userOwnedEntrances, oldUid, newUid);
  rekeyUidMap(store.userOwnedWallpapers, oldUid, newUid);
  rekeyUidMap(store.familyLeaveCooldownUntilMs, oldUid, newUid);
  rekeyUidMap(store.userCollectibleBadges, oldUid, newUid);
  rekeyUidMap(store.userFollows, oldUid, newUid);
  rekeyUidMap(store.gameProfiles, oldUid, newUid);

  // Update references inside arrays/records
  for (const key of Object.keys(store.blockedUsers || {})) {
    store.blockedUsers[key] = (store.blockedUsers[key] || []).map((id) => (id === oldUid ? newUid : id));
  }
  if (store.userFollows) {
    for (const key of Object.keys(store.userFollows)) {
      store.userFollows[key] = (store.userFollows[key] || []).map((id) => (id === oldUid ? newUid : id));
    }
  }
  for (const room of Object.values(store.rooms || {})) {
    if (!room) continue;
    if (room.ownerUid === oldUid) room.ownerUid = newUid;
    for (const p of room.participants || []) {
      if (p.uid === oldUid) p.uid = newUid;
    }
    for (const m of room.permanentMembers || []) {
      if (m.uid === oldUid) m.uid = newUid;
    }
    for (const s of room.seats || []) {
      if (s.occupantUid === oldUid) s.occupantUid = newUid;
    }
  }
  for (const family of store.families || []) {
    if (!family) continue;
    if (family.founderId === oldUid) family.founderId = newUid;
    if (family.ownerUid === oldUid) family.ownerUid = newUid;
    if (Array.isArray(family.memberIds)) {
      family.memberIds = family.memberIds.map((id) => (id === oldUid ? newUid : id));
    }
    if (Array.isArray(family.memberUids)) {
      family.memberUids = family.memberUids.map((id) => (id === oldUid ? newUid : id));
    }
    rekeyUidMap(family.roles, oldUid, newUid);
    rekeyUidMap(family.memberJoinedAt, oldUid, newUid);
    rekeyUidMap(family.weeklyDonationsByUid, oldUid, newUid);
    rekeyUidMap(family.totalDonationsByUid, oldUid, newUid);
    rekeyUidMap(family.weeklyContributionByUid, oldUid, newUid);
    rekeyUidMap(family.totalContributionByUid, oldUid, newUid);
  }
  for (const marriage of Object.values(store.marriages || {})) {
    if (!marriage) continue;
    if (marriage.partnerOneId === oldUid) marriage.partnerOneId = newUid;
    if (marriage.partnerTwoId === oldUid) marriage.partnerTwoId = newUid;
  }
  for (const moment of store.moments || []) {
    if (moment && moment.authorId === oldUid) moment.authorId = newUid;
  }
}

export function ensureUserRecord(params: {
  uid: string;
  email: string;
  emailVerified: boolean;
  username: string;
  avatarUrl: string;
  googleUserId?: string | null;
}): RivoUserRecord {
  const now = new Date().toISOString();
  const normalizedEmail = String(params.email || '').trim().toLowerCase();
  const normalizedGoogleId = String(params.googleUserId || '').trim() || null;

  let existing = store.users[params.uid];

  // Auto-link an existing account matched by Google User ID or matching verified email
  if (!existing && (normalizedGoogleId || (params.emailVerified && normalizedEmail))) {
    const matched = Object.values(store.users).find((u) => {
      if (!u || u.uid === params.uid) return false;
      if (normalizedGoogleId && u.googleUserId && u.googleUserId === normalizedGoogleId) {
        return true;
      }
      if (
        params.emailVerified &&
        normalizedEmail &&
        u.emailVerified &&
        typeof u.email === 'string' &&
        u.email.trim().toLowerCase() === normalizedEmail
      ) {
        return true;
      }
      return false;
    });

    if (matched) {
      const oldUid = matched.uid;
      migrateLinkedAccountUid(oldUid, params.uid);
      const legacyUids = Array.from(
        new Set([...(matched.linkedLegacyUids || []), oldUid].filter((id) => id && id !== params.uid))
      );
      matched.uid = params.uid;
      matched.linkedLegacyUids = legacyUids;
      store.users[params.uid] = matched;
      delete store.users[oldUid];
      existing = matched;

      appendAuditLog({
        actorUid: params.uid,
        actorEmail: params.email,
        actorRole: 'MODERATOR',
        action: 'AUTH_GOOGLE_ACCOUNT_LINKED',
        targetType: 'USER',
        targetId: params.uid,
        details: {
          previousUid: oldUid,
          rivoId: matched.rivoId,
          googleUserIdLinked: Boolean(normalizedGoogleId),
        },
      });
    }
  }

  const adminRole = getAdminRoleForUser(params.uid, params.email, params.emailVerified);

  if (existing) {
    existing.email = params.email;
    existing.emailVerified = params.emailVerified;
    existing.authProvider = 'google.com';
    if (normalizedGoogleId) {
      existing.googleUserId = normalizedGoogleId;
    }
    existing.isOnline = true;
    existing.adminRole = adminRole;
    // Never overwrite a user's saved custom profile photo with an OAuth/default photo
    if (existing.avatarAssetId) {
      if (!existing.avatarUrl || !existing.avatarUrl.includes(existing.avatarAssetId)) {
        existing.avatarUrl = `/api/media/profile/${existing.avatarAssetId}`;
      }
    } else if (!existing.avatarUrl && params.avatarUrl) {
      existing.avatarUrl = params.avatarUrl;
    }
    // Never reset a user's saved custom cover image
    if (existing.coverAssetId) {
      if (!existing.coverImageUrl || !existing.coverImageUrl.includes(existing.coverAssetId)) {
        existing.coverImageUrl = `/api/media/profile/${existing.coverAssetId}`;
      }
    } else if (!existing.coverImageUrl) {
      existing.coverImageUrl = DEFAULT_PROFILE_COVER;
    }
    ensureUserPointsInitialized(existing);
    existing.updatedAt = now;
    if (!store.wallets[params.uid]) {
      store.wallets[params.uid] = {
        uid: params.uid,
        balance: 0,
        totalRecharged: 0,
        totalSpent: 0,
        updatedAt: now,
      };
    }
    saveStore();
    return existing;
  }

  store.rivoIdSequence += 1;
  const rivoId = `RV-${store.rivoIdSequence}`;
  const cleanUsername = params.username.trim().slice(0, 32) || `Member${store.rivoIdSequence}`;

  const created: RivoUserRecord = {
    uid: params.uid,
    rivoId,
    email: params.email,
    emailVerified: params.emailVerified,
    googleUserId: normalizedGoogleId,
    authProvider: 'google.com',
    username: cleanUsername,
    avatarUrl: params.avatarUrl || '',
    avatarAssetId: null,
    coverImageUrl: DEFAULT_PROFILE_COVER,
    coverAssetId: null,
    bio: 'New to RIVO. Connect. Play. Belong.',
    signature: 'Connect. Play. Belong.',
    gender: 'UNDISCLOSED',
    countryCode: 'IN',
    countryName: 'India',
    language: 'en-IN',
    parentalControlEnabled: false,
    parentalPinHash: null,
    frameId: 'default',
    nameColor: '#FFFFFF',
    backgroundId: 'obsidian',
    entranceEffectId: 'none',
    ownedCosmetics: ['default', 'obsidian', 'none', 'vip_frame_1'],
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
    levelPoints: 0,
    userLevelPoints: 0,
    levelCoinRemainder: 0,
    followersCount: 0,
    followingCount: 0,
    giftsReceivedCount: 0,
    achievements: ['Verified RIVO Identity', 'VIP 1 Unlocked'],
    privacyAllowMessages: true,
    privacyShowRelationships: true,
    showCpInRooms: true,
    showTagsInRooms: true,
    roomLinkPreference: 'CP',
    privacyShowMoments: true,
    privacyOnlineVisible: true,
    privacyShowInGuardRankings: true,
    status: 'ACTIVE',
    isOnline: true,
    activeMarriageId: null,
    ownedRingIds: [],
    recentRoomIds: [],
    followedRoomIds: [],
    lastMeaningfulActivityAt: now,
    welcomeBackAcknowledgedAt: null,
    vipTitle: null,
    adminRole,
    createdAt: now,
    updatedAt: now,
  };

  store.users[params.uid] = created;
  store.wallets[params.uid] = {
    uid: params.uid,
    balance: 0,
    totalRecharged: 0,
    totalSpent: 0,
    updatedAt: now,
  };
  saveStore();
  return created;
}

export function getStore(): PersistedStore {
  return store;
}

export function persistStore() {
  saveStore();
}

export function appendAuditLog(entry: Omit<AdminAuditLog, 'id' | 'createdAt'>): AdminAuditLog {
  const log: AdminAuditLog = {
    ...entry,
    id: `aud_${crypto.randomBytes(8).toString('hex')}`,
    createdAt: new Date().toISOString(),
  };
  store.auditLogs.unshift(log);
  if (store.auditLogs.length > 2000) {
    store.auditLogs = store.auditLogs.slice(0, 2000);
  }
  saveStore();
  if (isPostgresConnected()) {
    void appendAuditLogPg({
      id: log.id,
      actorUid: log.actorUid,
      actorRole: log.actorRole,
      action: log.action,
      targetType: log.targetType,
      targetId: log.targetId,
      data: log.details || {},
      createdAt: log.createdAt,
    }).catch(() => {
      // Never break local audit logging on transient PG write-through error
    });
  }
  return log;
}

export function getWallet(uid: string): WalletRecord {
  if (!store.wallets[uid]) {
    store.wallets[uid] = {
      uid,
      balance: 0,
      totalRecharged: 0,
      totalSpent: 0,
      updatedAt: new Date().toISOString(),
    };
    saveStore();
  }
  return store.wallets[uid];
}

export function getWalletBalanceReadOnly(uid: string): number {
  return store.wallets[uid]?.balance ?? 0;
}

// ============================================================================
// POSTGRESQL PERSISTENCE LAYER (ATOMIC WALLET, IDEMPOTENCY, UTR & HEALTH)
// ============================================================================

export async function initStorePersistenceLayer(): Promise<PostgresHealthReport> {
  return initPostgresIfConfigured();
}

export async function closeStorePersistenceLayer(): Promise<void> {
  try {
    flushPendingStoreSave();
  } catch {
    // ignore
  }
  await closePostgresPool();
}

export async function getDatabaseHealthReport(): Promise<PostgresHealthReport> {
  return checkPostgresHealth();
}

export async function getDatabaseMigrationVerification(): Promise<MigrationVerificationReport> {
  return getMigrationVerificationPg();
}

/**
 * Atomic, non-negative, idempotent wallet mutation.
 * - When PostgreSQL is connected: executes `rivo_apply_wallet_delta` (row-locked FOR UPDATE)
 *   and synchronizes the authoritative balance into the in-memory store cache.
 * - When PostgreSQL is NOT configured: falls back to mutex-serialized in-memory store update
 *   with strict non-negative balance check and idempotency protection.
 */
export async function applyAtomicWalletDelta(params: {
  uid: string;
  delta: number;
  entryType: string;
  walletTxType?: WalletTransaction['type'];
  ledgerType?: CoinLedgerEntryType;
  idempotencyKey?: string | null;
  referenceId?: string | null;
  description?: string;
}): Promise<AtomicWalletDeltaResult & { backend: 'postgres' | 'local-json' }> {
  const uid = String(params.uid || '').trim();
  const delta = Math.trunc(Number(params.delta));
  if (!uid) throw new Error('Wallet UID is required.');
  if (!Number.isFinite(delta)) throw new Error('Wallet delta must be a finite integer.');

  if (isPostgresConnected()) {
    const pgResult = await applyWalletDeltaPg({
      uid,
      delta,
      entryType: params.entryType,
      idempotencyKey: params.idempotencyKey,
      referenceId: params.referenceId,
      description: params.description,
    });
    const w = getWallet(uid);
    w.balance = pgResult.balanceAfter;
    w.updatedAt = new Date().toISOString();
    if (pgResult.applied) {
      if (delta > 0 && (params.entryType === 'RECHARGE' || params.entryType === 'TOPUP' || params.entryType === 'ORDER_APPROVED')) {
        w.totalRecharged = Math.max(0, (w.totalRecharged || 0) + delta);
      } else if (delta < 0) {
        w.totalSpent = Math.max(0, (w.totalSpent || 0) + Math.abs(delta));
      }
      if (params.idempotencyKey) {
        store.usedIdempotencyKeys[params.idempotencyKey] = {
          resultId: pgResult.ledgerId,
          createdAt: w.updatedAt,
        };
      }
    }
    return { ...pgResult, backend: 'postgres' };
  }

  return withStoreLock(() => {
    const nowIso = new Date().toISOString();
    const idemKey = params.idempotencyKey ? String(params.idempotencyKey).trim() : '';
    const w = getWallet(uid);
    if (idemKey && store.usedIdempotencyKeys[idemKey]) {
      return {
        applied: false,
        balanceBefore: w.balance,
        balanceAfter: w.balance,
        ledgerId: store.usedIdempotencyKeys[idemKey].resultId,
        backend: 'local-json' as const,
      };
    }
    const before = w.balance;
    const after = before + delta;
    if (after < 0) {
      throw new Error(`INSUFFICIENT_BALANCE: uid=${uid} current=${before} delta=${delta}`);
    }
    w.balance = after;
    w.updatedAt = nowIso;
    if (delta > 0 && (params.entryType === 'RECHARGE' || params.entryType === 'TOPUP' || params.entryType === 'ORDER_APPROVED')) {
      w.totalRecharged = Math.max(0, (w.totalRecharged || 0) + delta);
    } else if (delta < 0) {
      w.totalSpent = Math.max(0, (w.totalSpent || 0) + Math.abs(delta));
    }

    const ledgerEntry = appendCoinLedger({
      userId: uid,
      amount: delta,
      balanceAfter: after,
      type: params.ledgerType || 'ADMIN_ADJUSTMENT',
      source: params.entryType,
      reference: params.referenceId || params.entryType,
      description: params.description,
      time: nowIso,
    });
    if (params.walletTxType) {
      store.walletTransactions.unshift({
        id: `wtx_${crypto.randomBytes(6).toString('hex')}`,
        uid,
        type: params.walletTxType,
        amount: delta,
        balanceBefore: before,
        balanceAfter: after,
        idempotencyKey: idemKey || `${params.entryType}:${ledgerEntry.id}`,
        referenceId: params.referenceId || params.entryType,
        description: params.description || params.entryType,
        createdAt: nowIso,
      });
    }
    if (idemKey) {
      store.usedIdempotencyKeys[idemKey] = {
        resultId: ledgerEntry.id,
        createdAt: nowIso,
      };
    }
    saveStore();
    return {
      applied: true,
      balanceBefore: before,
      balanceAfter: after,
      ledgerId: ledgerEntry.id,
      backend: 'local-json' as const,
    };
  });
}

export async function claimIdempotencyKey(
  idemKey: string,
  resultId: string
): Promise<{ claimed: boolean; resultId: string; backend: 'postgres' | 'local-json' }> {
  const key = String(idemKey || '').trim();
  const resId = String(resultId || '').trim();
  if (isPostgresConnected()) {
    const res = await claimIdempotencyKeyPg(key, resId);
    if (res.claimed) {
      store.usedIdempotencyKeys[key] = { resultId: res.resultId, createdAt: new Date().toISOString() };
    }
    return { ...res, backend: 'postgres' };
  }
  return withStoreLock(() => {
    const existing = store.usedIdempotencyKeys[key];
    if (existing) {
      return { claimed: false, resultId: existing.resultId, backend: 'local-json' as const };
    }
    store.usedIdempotencyKeys[key] = { resultId: resId, createdAt: new Date().toISOString() };
    saveStore();
    return { claimed: true, resultId: resId, backend: 'local-json' as const };
  });
}

export async function hasIdempotencyKey(idemKey: string): Promise<string | null> {
  const key = String(idemKey || '').trim();
  if (!key) return null;
  if (isPostgresConnected()) {
    return hasIdempotencyKeyPg(key);
  }
  return store.usedIdempotencyKeys[key]?.resultId ?? null;
}

export async function releaseIdempotencyKey(idemKey: string): Promise<void> {
  const key = String(idemKey || '').trim();
  if (!key) return;
  if (isPostgresConnected()) {
    await releaseIdempotencyKeyPg(key);
  }
  if (store.usedIdempotencyKeys[key]) {
    delete store.usedIdempotencyKeys[key];
    saveStore();
  }
}

export async function claimUtr(
  rawUtr: string,
  paymentRequestId: string
): Promise<{ claimed: boolean; paymentRequestId: string; backend: 'postgres' | 'local-json' }> {
  const normalizedUtr = String(rawUtr || '').trim().toUpperCase();
  const reqId = String(paymentRequestId || '').trim();
  if (!normalizedUtr) throw new Error('UTR is required.');
  if (isPostgresConnected()) {
    const res = await claimUtrPg(normalizedUtr, reqId);
    if (res.claimed) {
      store.usedUtrs[normalizedUtr] = res.paymentRequestId;
    }
    return { ...res, backend: 'postgres' };
  }
  return withStoreLock(() => {
    const existing = store.usedUtrs[normalizedUtr];
    if (existing) {
      return { claimed: false, paymentRequestId: existing, backend: 'local-json' as const };
    }
    store.usedUtrs[normalizedUtr] = reqId;
    saveStore();
    return { claimed: true, paymentRequestId: reqId, backend: 'local-json' as const };
  });
}

export async function hasUtr(rawUtr: string): Promise<string | null> {
  const normalizedUtr = String(rawUtr || '').trim().toUpperCase();
  if (!normalizedUtr) return null;
  if (isPostgresConnected()) {
    return hasUtrPg(normalizedUtr);
  }
  return store.usedUtrs[normalizedUtr] ?? null;
}

export async function releaseUtr(rawUtr: string, expectedPaymentId?: string): Promise<boolean> {
  const normalizedUtr = String(rawUtr || '').trim().toUpperCase();
  if (!normalizedUtr) return false;
  let removed = false;
  if (isPostgresConnected()) {
    removed = await releaseUtrPg(normalizedUtr, expectedPaymentId);
  }
  if (
    store.usedUtrs[normalizedUtr] &&
    (!expectedPaymentId || store.usedUtrs[normalizedUtr] === expectedPaymentId)
  ) {
    delete store.usedUtrs[normalizedUtr];
    saveStore();
    removed = true;
  }
  return removed;
}

export function getActivePaymentMode(): PaymentMode {
  const raw = String(process.env.PAYMENT_MODE || DEFAULT_PAYMENT_MODE).trim().toLowerCase();
  return raw === 'play_billing' ? 'play_billing' : 'upi_admin';
}

export function appendCoinLedger(entry: {
  userId: string;
  amount: number;
  balanceAfter: number;
  type: CoinLedgerEntryType;
  source?: string;
  reference: string;
  description?: string;
  time?: string;
}): CoinLedgerEntry {
  const record: CoinLedgerEntry = {
    id: `led_${crypto.randomBytes(6).toString('hex')}`,
    userId: entry.userId,
    amount: Math.trunc(Number(entry.amount) || 0),
    balanceAfter: Math.max(0, Math.trunc(Number(entry.balanceAfter) || 0)),
    type: entry.type,
    source: entry.source ? String(entry.source) : undefined,
    reference: String(entry.reference || 'system'),
    description: entry.description,
    time: entry.time || new Date().toISOString(),
  };
  store.coinLedger.unshift(record);
  if (store.coinLedger.length > 10_000) {
    store.coinLedger.length = 10_000;
  }
  return record;
}

// ============================================================================
// SERVER-AUTHORITATIVE FREE COIN CAP (10–100/CLAIM, MAX 300 FREE COINS/USER/DAY)
// ============================================================================
export function getUserDailyFreeCoinsSummary(
  uid: string,
  nowMs: number = Date.now()
): {
  istDateKey: string;
  earnedToday: number;
  dailyCap: number;
  remainingToday: number;
  sources: Record<string, number>;
} {
  const istDateKey = getIstDateKey(nowMs);
  const dailyCap = RIVO_ECONOMY_CONFIG.freeRewards.dailyFreeCoinCapPerUser;
  const bucket = store.dailyFreeCoinsEarned?.[uid]?.[istDateKey];
  const earnedToday = Math.max(0, Math.floor(bucket?.total || 0));
  return {
    istDateKey,
    earnedToday,
    dailyCap,
    remainingToday: Math.max(0, dailyCap - earnedToday),
    sources: { ...(bucket?.sources || {}) },
  };
}

export function awardServerFreeCoins(params: {
  uid: string;
  source: string;
  requestedCoins: number;
  ledgerType: CoinLedgerEntryType;
  walletTxType: WalletTransaction['type'];
  referenceId: string;
  idempotencyKey: string;
  description: string;
  oneClaimPerSourcePerDay?: boolean;
  throwOnCapReached?: boolean;
  nowMs?: number;
}): {
  coinsAwarded: number;
  cappedByDailyLimit: boolean;
  dailyEarnedTotal: number;
  dailyRemaining: number;
  wallet: WalletRecord;
  ledgerEntry: CoinLedgerEntry | null;
} {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const istDateKey = getIstDateKey(nowMs);
  const cfg = RIVO_ECONOMY_CONFIG.freeRewards;

  if (!store.dailyFreeCoinsEarned) store.dailyFreeCoinsEarned = {};
  if (!store.dailyFreeCoinsEarned[params.uid]) store.dailyFreeCoinsEarned[params.uid] = {};
  if (!store.dailyFreeCoinsEarned[params.uid][istDateKey]) {
    store.dailyFreeCoinsEarned[params.uid][istDateKey] = { total: 0, sources: {} };
  }

  const dayBucket = store.dailyFreeCoinsEarned[params.uid][istDateKey];
  const sourceKey = String(params.source || 'free_reward').trim();

  if (params.oneClaimPerSourcePerDay && (dayBucket.sources[sourceKey] || 0) > 0) {
    throw new Error('This daily free reward has already been claimed today.');
  }

  const clampedRequest = Math.max(
    cfg.minCoinsPerClaim,
    Math.min(cfg.maxCoinsPerClaim, Math.floor(Number(params.requestedCoins) || 0))
  );
  const remainingCap = Math.max(0, cfg.dailyFreeCoinCapPerUser - Math.max(0, dayBucket.total || 0));

  if (remainingCap <= 0) {
    if (params.throwOnCapReached) {
      throw new Error(
        `Daily free coin limit (${cfg.dailyFreeCoinCapPerUser} RIVO Coins/day) reached. Come back tomorrow after 12:00 AM IST.`
      );
    }
    return {
      coinsAwarded: 0,
      cappedByDailyLimit: true,
      dailyEarnedTotal: dayBucket.total,
      dailyRemaining: 0,
      wallet: getWallet(params.uid),
      ledgerEntry: null,
    };
  }

  const coinsAwarded = Math.min(clampedRequest, remainingCap);
  const cappedByDailyLimit = coinsAwarded < clampedRequest;
  const wallet = getWallet(params.uid);
  const balanceBefore = wallet.balance;
  wallet.balance += coinsAwarded;
  wallet.updatedAt = nowIso;

  dayBucket.total = Math.max(0, dayBucket.total || 0) + coinsAwarded;
  dayBucket.sources[sourceKey] = (dayBucket.sources[sourceKey] || 0) + coinsAwarded;

  // Prune old IST day keys beyond 14 days per user
  const userDayKeys = Object.keys(store.dailyFreeCoinsEarned[params.uid]).sort();
  while (userDayKeys.length > 14) {
    const oldest = userDayKeys.shift()!;
    delete store.dailyFreeCoinsEarned[params.uid][oldest];
  }

  store.walletTransactions.unshift({
    id: `tx_free_${crypto.randomBytes(6).toString('hex')}`,
    uid: params.uid,
    type: params.walletTxType,
    amount: coinsAwarded,
    balanceBefore,
    balanceAfter: wallet.balance,
    idempotencyKey: params.idempotencyKey,
    referenceId: params.referenceId,
    description: params.description,
    createdAt: nowIso,
  });

  const ledgerEntry = appendCoinLedger({
    userId: params.uid,
    amount: coinsAwarded,
    balanceAfter: wallet.balance,
    type: params.ledgerType,
    source: sourceKey,
    reference: params.referenceId,
    description: params.description,
    time: nowIso,
  });

  return {
    coinsAwarded,
    cappedByDailyLimit,
    dailyEarnedTotal: dayBucket.total,
    dailyRemaining: Math.max(0, cfg.dailyFreeCoinCapPerUser - dayBucket.total),
    wallet,
    ledgerEntry,
  };
}

// ============================================================================
// SERVER-AUTHORITATIVE PACK ACHIEVEMENT TAG GRANTS (RICHIE RICH 3D / VAST WEALTH 7D)
// ============================================================================
export function grantPackAchievementTag(params: {
  user: RivoUserRecord;
  pack: Pick<RechargeCoinPack, 'id' | 'productId' | 'achievementUnlock'> | null | undefined;
  orderId: string;
  nowMs?: number;
}): {
  spec: PackAchievementTagSpec;
  record: TimedAchievementTagRecord;
  officialEarnedLine: string;
} | null {
  const spec = getPackAchievementTagForPack(params.pack);
  if (!spec) return null;

  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  // Restart timer to full duration from nowMs (no stacking if already active)
  const expiresAtIso = new Date(nowMs + spec.durationDays * DAY_MS).toISOString();

  if (!params.user.timedAchievementTags) {
    params.user.timedAchievementTags = {};
  }
  const record: TimedAchievementTagRecord = {
    tagId: spec.tagId,
    batchId: spec.batchId,
    name: spec.name,
    earnedAt: nowIso,
    expiresAt: expiresAtIso,
    durationDays: spec.durationDays,
    packId: spec.packId,
    orderId: params.orderId,
    reminderSentForExpiry: null,
    expiredNoticeSentForExpiry: null,
  };
  params.user.timedAchievementTags[spec.tagId] = record;

  if (!params.user.earnedBatchTimestamps) {
    params.user.earnedBatchTimestamps = {};
  }
  params.user.earnedBatchTimestamps[spec.batchId] = nowIso;

  if (!Array.isArray(params.user.achievements)) {
    params.user.achievements = [];
  }
  if (!params.user.achievements.includes(spec.tagId)) {
    params.user.achievements.push(spec.tagId);
  }
  params.user.updatedAt = nowIso;

  return {
    spec,
    record,
    officialEarnedLine: spec.officialEarnedLine,
  };
}

/**
 * Checks all timed pack achievement tags (Richie Rich / Vast Wealth):
 * - Sends an official reminder 12 hours before expiry (once per active timer).
 * - Sends an official expiry notice when the tag expires (once per active timer).
 */
export function processTimedAchievementTagNotifications(
  nowMs: number = Date.now(),
  targetUid?: string
): { remindersSent: number; expiredNoticesSent: number } {
  let remindersSent = 0;
  let expiredNoticesSent = 0;
  let changed = false;

  const usersToCheck = targetUid
    ? store.users[targetUid]
      ? [store.users[targetUid]]
      : []
    : Object.values(store.users);

  for (const user of usersToCheck) {
    const tags = user.timedAchievementTags;
    if (!tags) continue;

    for (const tagKey of Object.keys(tags)) {
      const rec = tags[tagKey];
      if (!rec?.expiresAt) continue;
      const expMs = new Date(rec.expiresAt).getTime();
      if (!Number.isFinite(expMs)) continue;

      const spec =
        rec.tagId === 'richie_rich'
          ? PACK_ACHIEVEMENT_TAGS.richie_rich
          : rec.tagId === 'vast_wealth'
            ? PACK_ACHIEVEMENT_TAGS.vast_wealth
            : null;
      const reminderHours = spec?.expiryReminderHours ?? 12;
      const reminderWindowMs = reminderHours * 60 * 60 * 1000;
      const remainingMs = expMs - nowMs;

      if (remainingMs > 0 && remainingMs <= reminderWindowMs) {
        if (rec.reminderSentForExpiry !== rec.expiresAt) {
          rec.reminderSentForExpiry = rec.expiresAt;
          sendOfficialMessage({
            userId: user.uid,
            title: `${rec.name} Tag Expiring Soon`,
            body: `Reminder: Your ${rec.name} achievement tag expires in less than ${reminderHours} hours (${formatOfficialDate(rec.expiresAt)}).`,
            category: 'ACHIEVEMENT',
            referenceId: `tag_reminder:${rec.tagId}:${rec.expiresAt}`,
          });
          remindersSent += 1;
          changed = true;
        }
      } else if (remainingMs <= 0) {
        if (rec.expiredNoticeSentForExpiry !== rec.expiresAt) {
          rec.expiredNoticeSentForExpiry = rec.expiresAt;
          sendOfficialMessage({
            userId: user.uid,
            title: `${rec.name} Tag Expired`,
            body: `Your ${rec.name} achievement tag has expired.`,
            category: 'ACHIEVEMENT',
            referenceId: `tag_expired:${rec.tagId}:${rec.expiresAt}`,
          });
          expiredNoticesSent += 1;
          changed = true;
        }
      }
    }
  }

  if (changed) {
    persistStore();
  }
  return { remindersSent, expiredNoticesSent };
}

export function sendOfficialMessage(params: {
  userId: string;
  title: string;
  body: string;
  category: OfficialMessageCategory;
  referenceId?: string | null;
}): OfficialMessageRecord {
  const msg: OfficialMessageRecord = {
    id: `off_${crypto.randomBytes(6).toString('hex')}`,
    userId: params.userId,
    title: params.title,
    body: params.body,
    category: params.category,
    read: false,
    referenceId: params.referenceId ?? null,
    createdAt: new Date().toISOString(),
  };
  store.officialMessages.unshift(msg);
  if (store.officialMessages.length > 5000) {
    store.officialMessages.length = 5000;
  }
  return msg;
}

export function getOfficialMessagesForUser(userId: string, limit = 100): OfficialMessageRecord[] {
  return (store.officialMessages || [])
    .filter((m) => m.userId === userId)
    .slice(0, limit);
}

export function getUnreadOfficialMessageCount(userId: string): number {
  return (store.officialMessages || []).filter((m) => m.userId === userId && !m.read).length;
}

export function markOfficialMessagesRead(userId: string): number {
  let updated = 0;
  for (const m of store.officialMessages || []) {
    if (m.userId === userId && !m.read) {
      m.read = true;
      updated += 1;
    }
  }
  if (updated > 0) saveStore();
  return updated;
}

export function formatOfficialDate(isoDate: string): string {
  const d = new Date(isoDate);
  if (!Number.isFinite(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Permanently enforces the Fixed Owner Seat Final Rule on Seat 0:
 * - Seat 0 is ALWAYS fixed to room.ownerUid (never empty, never released, never locked, never occupied by others).
 * - Owner can never occupy Seats 1..9.
 * - Real-time ownerPresenceStatus ('ONLINE' | 'LEAVE') and isOwnerAbsent mirror whether the owner is connected.
 * - Always reflects the owner's latest actual profile picture, username, VIP level, and Charm badge.
 */
export function enforceFixedOwnerSeat(
  room: VoiceRoom & { ownerTemporarilyOffline?: boolean },
  usersMap: Record<string, RivoUserRecord> = store?.users || {}
): void {
  const ownerRecord = usersMap[room.ownerUid];
  const ownerParticipant = (room.participants || []).find((p) => p.uid === room.ownerUid);
  const isOwnerPresent = Boolean(ownerParticipant) && !room.ownerTemporarilyOffline;

  const ownerName = ownerRecord?.username || ownerParticipant?.username || room.ownerName || 'Room Owner';
  const ownerAvatar = ownerRecord?.avatarUrl ?? ownerParticipant?.avatarUrl ?? room.ownerAvatar ?? '';
  const ownerVipActive = hasActiveVip(ownerRecord);
  const ownerVipLevel = ownerRecord ? getEffectiveVipLevel(ownerRecord) : (ownerParticipant?.vipLevel ?? room.ownerVipLevel ?? 0);
  const ownerCharmLevel = ownerRecord?.charmLevel ?? ownerParticipant?.charmLevel ?? 1;
  const ownerCharmTier = ownerRecord?.charmTier ?? ownerParticipant?.charmTier ?? 'STAR';
  const rawOwnerFrameId = ownerRecord?.frameId || 'default';
  const ownerFrameId =
    ownerVipActive || !rawOwnerFrameId.startsWith('vip_frame_') ? rawOwnerFrameId : 'default';

  room.ownerName = ownerName;
  room.ownerAvatar = ownerAvatar;
  room.ownerVipLevel = ownerVipLevel;
  room.ownerPresent = isOwnerPresent;

  if (!Array.isArray(room.seats)) {
    room.seats = [];
  }

  // Extra lower seats (11..16) are strictly OFF by default and only valid on Room Lv.8+ rooms
  const allowExtra = (room.roomLevel || 0) >= 8 && room.extraSeatsEnabled === true;
  if (!allowExtra) {
    room.extraSeatsEnabled = false;
  }
  const targetSeatCount = allowExtra ? 16 : 10;
  room.seatCapacity = targetSeatCount as 10 | 16;

  // Ensure exact 10 (or 16 with Extra Seats) seats exist and Seat 0 is permanently bound to the Room Owner
  for (let i = 0; i < targetSeatCount; i++) {
    const expectedType: RoomSeat['seatType'] =
      i === 0 ? 'OWNER' : i === 1 && room.partnerSeatEnabled ? 'PARTNER' : 'SPEAKER';
    const existing = room.seats[i];
    if (i === 0) {
      const keepAudio = isOwnerPresent && existing?.occupantUid === room.ownerUid;
      room.seats[0] = {
        seatIndex: 0,
        seatType: 'OWNER',
        occupantUid: room.ownerUid,
        occupantName: ownerName,
        occupantAvatar: ownerAvatar,
        occupantVipLevel: ownerVipLevel,
        occupantUserLevel: ownerRecord?.userLevel || 1,
        occupantCharmLevel: ownerCharmLevel,
        occupantCharmTier: ownerCharmTier,
        occupantFrameId: ownerFrameId,
        occupantNameColor: ownerVipActive ? (ownerRecord?.nameColor || '#FFFFFF') : '#FFFFFF',
        occupantRole: 'OWNER',
        isLocked: false,
        isMicMuted: keepAudio ? Boolean(existing?.isMicMuted) : true,
        isMicLive: keepAudio ? Boolean(existing?.isMicLive) : false,
        isSpeaking: keepAudio ? Boolean(existing?.isSpeaking) : false,
        isOwnerAbsent: !isOwnerPresent,
        ownerPresenceStatus: isOwnerPresent ? 'ONLINE' : 'LEAVE',
      };
    } else if (!existing) {
      room.seats[i] = {
        seatIndex: i,
        seatType: expectedType,
        occupantUid: null,
        occupantName: null,
        occupantAvatar: null,
        occupantVipLevel: 0,
        occupantFrameId: null,
        isLocked: false,
        isMicMuted: true,
        isMicLive: false,
        isSpeaking: false,
      };
    } else {
      existing.seatIndex = i;
      existing.seatType = expectedType;
      delete existing.isOwnerAbsent;
      delete existing.ownerPresenceStatus;
      // Owner can NEVER occupy any seat other than Seat 0
      if (existing.occupantUid === room.ownerUid) {
        existing.occupantUid = null;
        existing.occupantName = null;
        existing.occupantAvatar = null;
        existing.occupantVipLevel = 0;
        existing.occupantCharmLevel = undefined;
        existing.occupantCharmTier = undefined;
        existing.occupantFrameId = null;
        existing.occupantNameColor = undefined;
        existing.occupantRole = undefined;
        existing.isMicLive = false;
        existing.isMicMuted = true;
        existing.isSpeaking = false;
      } else if (existing.occupantUid && usersMap[existing.occupantUid]) {
        const occ = usersMap[existing.occupantUid];
        existing.occupantName = occ.username;
        existing.occupantAvatar = occ.avatarUrl;
        existing.occupantVipLevel = occ.vipLevel;
        existing.occupantUserLevel = occ.userLevel || 1;
        existing.occupantCharmLevel = occ.charmLevel;
        existing.occupantCharmTier = occ.charmTier;
        existing.occupantFrameId = occ.frameId;
        existing.occupantNameColor = occ.nameColor;
      }
    }
  }
  if (room.seats.length > targetSeatCount) {
    room.seats = room.seats.slice(0, targetSeatCount);
  }
}

const ROOM_NEIGHBOR_SEAT_PAIRS: readonly [number, number][] = [
  [0, 1], // Seat 1 & Seat 2 (count as neighbors across top gap)
  [2, 3], // Seat 3 & Seat 4
  [3, 4], // Seat 4 & Seat 5
  [4, 5], // Seat 5 & Seat 6
  [6, 7], // Seat 7 & Seat 8
  [7, 8], // Seat 8 & Seat 9
  [8, 9], // Seat 9 & Seat 10
];

const ROOM_EXTRA_NEIGHBOR_SEAT_PAIRS: readonly [number, number][] = [
  [10, 11], // Seat 11 & Seat 12
  [11, 12], // Seat 12 & Seat 13
  [12, 13], // Seat 13 & Seat 14
  [13, 14], // Seat 14 & Seat 15
  [14, 15], // Seat 15 & Seat 16
];

function normalizeSeatLinkTagKey(tagId?: string | null): string {
  const raw = String(tagId || '')
    .trim()
    .toLowerCase()
    .replace(/^gift_rel_/, '');
  if (raw === 'siblings' || raw === 'sis') return 'sis';
  if (raw === 'confidant' || raw === 'confident') return 'confident';
  return raw || 'friend';
}

function computeRoomSeatLinks(room: VoiceRoom): {
  seatLinks: NonNullable<VoiceRoom['seatLinks']>;
  seatLinkDiagnostics: NonNullable<VoiceRoom['seatLinkDiagnostics']>;
} {
  const seatLinks: NonNullable<VoiceRoom['seatLinks']> = [];
  const seatLinkDiagnostics: NonNullable<VoiceRoom['seatLinkDiagnostics']> = [];
  const seats = room.seats || [];
  const marriages = Object.values(store.marriages || {});
  const acceptedTagRequests = (store.relationshipTagRequests || []).filter(
    (req) => req.status === 'ACCEPTED'
  );

  const neighborPairs: [number, number][] = [
    ...ROOM_NEIGHBOR_SEAT_PAIRS,
    ...(room.extraSeatsEnabled && seats.length >= 16 ? ROOM_EXTRA_NEIGHBOR_SEAT_PAIRS : []),
  ];
  const neighborKeySet = new Set<string>(neighborPairs.map(([a, b]) => `${a}-${b}`));

  const getEffectiveUid = (seatIdx: number): string | null => {
    const s = seats[seatIdx];
    if (!s) return null;
    // Absent owner on Seat 1 is dimmed/away and not actively seated for a live CP/tag link
    if (seatIdx === 0 && (s.isOwnerAbsent || s.ownerPresenceStatus === 'LEAVE' || room.ownerPresent === false)) {
      return null;
    }
    return s.occupantUid || null;
  };

  const findPairRelationships = (uidA: string, uidB: string) => {
    const userA = store.users[uidA];
    const userB = store.users[uidB];
    const activeMarriage = marriages.find(
      (m) =>
        m.status === 'ACTIVE' &&
        ((m.partnerOneId === uidA && m.partnerTwoId === uidB) ||
          (m.partnerOneId === uidB && m.partnerTwoId === uidA))
    );
    const tagFromA = (userA?.savedRelationshipTags || []).find((t) => t.partnerUid === uidB);
    const tagFromB = (userB?.savedRelationshipTags || []).find((t) => t.partnerUid === uidA);
    const sharedTag = tagFromA || tagFromB || null;
    const acceptedTagReq = acceptedTagRequests.find(
      (req) =>
        (req.senderUid === uidA && req.receiverUid === uidB) ||
        (req.senderUid === uidB && req.receiverUid === uidA)
    );
    return { userA, userB, activeMarriage, sharedTag, acceptedTagReq };
  };

  for (const [idxA, idxB] of neighborPairs) {
    const pairKey = `${idxA}-${idxB}`;
    const uidA = getEffectiveUid(idxA);
    const uidB = getEffectiveUid(idxB);

    if (!uidA || !uidB || uidA === uidB) {
      seatLinkDiagnostics.push({
        pairKey,
        seatA: idxA + 1,
        seatB: idxB + 1,
        uidA,
        uidB,
        result: 'NO_LINK',
        reason: 'PARTNER_NOT_SEATED',
        detail: !uidA && !uidB
          ? 'Both seats empty or away'
          : !uidA
            ? `Seat ${idxA + 1} empty or away`
            : `Seat ${idxB + 1} empty or away`,
      });
      continue;
    }

    const { userA, userB, activeMarriage, sharedTag, acceptedTagReq } = findPairRelationships(uidA, uidB);
    const hasTag = Boolean(sharedTag || acceptedTagReq);

    if (!activeMarriage && !hasTag) {
      seatLinkDiagnostics.push({
        pairKey,
        seatA: idxA + 1,
        seatB: idxB + 1,
        uidA,
        uidB,
        result: 'NO_LINK',
        reason: 'NO_RELATIONSHIP',
        detail: 'No active CP or relationship tag between these user IDs',
      });
      continue;
    }

    // Respect "Show in rooms" switches on EITHER user
    const masterHiddenA = userA?.privacyShowRelationships === false;
    const masterHiddenB = userB?.privacyShowRelationships === false;
    const cpAllowed =
      Boolean(activeMarriage) &&
      !masterHiddenA &&
      !masterHiddenB &&
      userA?.showCpInRooms !== false &&
      userB?.showCpInRooms !== false;
    const tagAllowed =
      hasTag &&
      !masterHiddenA &&
      !masterHiddenB &&
      userA?.showTagsInRooms !== false &&
      userB?.showTagsInRooms !== false;

    if (!cpAllowed && !tagAllowed) {
      const hiddenByA =
        masterHiddenA ||
        (Boolean(activeMarriage) && userA?.showCpInRooms === false) ||
        (hasTag && userA?.showTagsInRooms === false);
      const hiddenByB =
        masterHiddenB ||
        (Boolean(activeMarriage) && userB?.showCpInRooms === false) ||
        (hasTag && userB?.showTagsInRooms === false);
      seatLinkDiagnostics.push({
        pairKey,
        seatA: idxA + 1,
        seatB: idxB + 1,
        uidA,
        uidB,
        result: 'NO_LINK',
        reason: 'HIDDEN_BY_USER',
        detail: hiddenByA && hiddenByB
          ? 'Show in rooms disabled by both users'
          : hiddenByA
            ? `Show in rooms disabled by ${uidA}`
            : `Show in rooms disabled by ${uidB}`,
      });
      continue;
    }

    // If both CP and a relationship tag exist, CP is shown by default unless either user chose TAG
    const preferTagOverCp =
      cpAllowed &&
      tagAllowed &&
      (userA?.roomLinkPreference === 'TAG' || userB?.roomLinkPreference === 'TAG');

    if (cpAllowed && activeMarriage && !preferTagOverCp) {
      const cpLevel = Math.max(1, Math.min(10, Number(activeMarriage.loveLevel || 1)));
      const cpAsset = resolveCpHeartAsset(cpLevel);
      seatLinks.push({
        pairKey,
        seatIndexA: idxA,
        seatIndexB: idxB,
        uidA,
        uidB,
        kind: 'CP',
        label: `CP Lv.${cpLevel}`,
        cpLevel,
        marriageId: activeMarriage.marriageId,
        tagId: null,
        imageUrl: cpAsset.src,
      });
      seatLinkDiagnostics.push({
        pairKey,
        seatA: idxA + 1,
        seatB: idxB + 1,
        uidA,
        uidB,
        result: 'LINK_SHOWN',
        reason: 'ACTIVE_CP',
        detail: `Marriage ${activeMarriage.marriageId} (CP Lv.${cpLevel})`,
      });
      continue;
    }

    if (tagAllowed && sharedTag) {
      const bffBond = store.bffBonds?.[buildBffPairKey(uidA, uidB)];
      const tagLevel = Math.max(
        1,
        Math.min(
          10,
          Number(
            bffBond?.level ||
              computeBffBondLevel(getBffTagEffectiveBondPoints(sharedTag)).level ||
              1
          )
        )
      );
      const tagAsset = resolveTagAsset(sharedTag.tagId, 'seat');
      seatLinks.push({
        pairKey,
        seatIndexA: idxA,
        seatIndexB: idxB,
        uidA,
        uidB,
        kind: 'TAG',
        label: sharedTag.customText || sharedTag.tagLabel || 'Bond',
        tagId: sharedTag.tagId,
        tagLevel,
        marriageId: null,
        imageUrl: tagAsset.src,
      });
      seatLinkDiagnostics.push({
        pairKey,
        seatA: idxA + 1,
        seatB: idxB + 1,
        uidA,
        uidB,
        result: 'LINK_SHOWN',
        reason: 'ACTIVE_TAG',
        detail: `Tag ${sharedTag.tagId} (${sharedTag.tagLabel}) Lv.${tagLevel}${preferTagOverCp ? ' [preferred over CP]' : ''}${!tagAsset.src ? ' [code-icon fallback]' : ''}`,
      });
      continue;
    }

    if (tagAllowed && acceptedTagReq) {
      const tagAsset = resolveTagAsset(acceptedTagReq.tagId, 'seat');
      seatLinks.push({
        pairKey,
        seatIndexA: idxA,
        seatIndexB: idxB,
        uidA,
        uidB,
        kind: 'TAG',
        label: acceptedTagReq.tagLabel || 'Bond',
        tagId: acceptedTagReq.tagId,
        tagLevel: 1,
        marriageId: null,
        imageUrl: tagAsset.src,
      });
      seatLinkDiagnostics.push({
        pairKey,
        seatA: idxA + 1,
        seatB: idxB + 1,
        uidA,
        uidB,
        result: 'LINK_SHOWN',
        reason: 'ACTIVE_TAG',
        detail: `Accepted tag request ${acceptedTagReq.tagId} (${acceptedTagReq.tagLabel})`,
      });
    }
  }

  // Also log NOT_ADJACENT diagnostics when two seated users share a relationship but are not horizontally adjacent
  const seatedEntries: { seatIdx: number; uid: string }[] = [];
  for (let i = 0; i < seats.length; i++) {
    const uid = getEffectiveUid(i);
    if (uid) seatedEntries.push({ seatIdx: i, uid });
  }
  for (let a = 0; a < seatedEntries.length; a++) {
    for (let b = a + 1; b < seatedEntries.length; b++) {
      const seatA = seatedEntries[a];
      const seatB = seatedEntries[b];
      if (seatA.uid === seatB.uid) continue;
      const key = `${seatA.seatIdx}-${seatB.seatIdx}`;
      if (neighborKeySet.has(key)) continue;
      const { activeMarriage, sharedTag, acceptedTagReq } = findPairRelationships(seatA.uid, seatB.uid);
      if (activeMarriage || sharedTag || acceptedTagReq) {
        seatLinkDiagnostics.push({
          pairKey: key,
          seatA: seatA.seatIdx + 1,
          seatB: seatB.seatIdx + 1,
          uidA: seatA.uid,
          uidB: seatB.uid,
          result: 'NO_LINK',
          reason: 'NOT_ADJACENT',
          detail: `Seated on non-adjacent Seats ${seatA.seatIdx + 1} and ${seatB.seatIdx + 1}`,
        });
      }
    }
  }

  return { seatLinks, seatLinkDiagnostics };
}

export function sanitizeRoom(
  room: VoiceRoom & { passwordHash?: string | null; ownerTemporarilyOffline?: boolean }
): VoiceRoom {
  enforceFixedOwnerSeat(room, store.users);
  const { seatLinks, seatLinkDiagnostics } = computeRoomSeatLinks(room);
  const {
    passwordHash: _omitted,
    ownerTemporarilyOffline: _offlineOmitted,
    ...rest
  } = room as VoiceRoom & {
    passwordHash?: string | null;
    ownerTemporarilyOffline?: boolean;
    auctionState?: unknown;
    relationshipAuction?: unknown;
  };
  delete (rest as Record<string, unknown>).auctionState;
  delete (rest as Record<string, unknown>).relationshipAuction;
  delete (rest as Record<string, unknown>).redPackets;
  const isCpRoom = Boolean(rest.isWeddingRoom || rest.marriageId || rest.weddingId);
  const safeRoomLevel = Math.max(1, Math.floor(Number(rest.roomLevel) || 1));
  const safeRoomPoints = Math.max(
    0,
    Math.floor(Number(rest.roomLevelPoints ?? rest.roomXp ?? 0) || 0)
  );
  const syncedRoleLimits = getRoomRoleLimitsForLevel(safeRoomLevel, isCpRoom);
  return {
    ...rest,
    roomLevel: safeRoomLevel,
    roomXp: safeRoomPoints,
    roomLevelPoints: safeRoomPoints,
    roomLevelCoinRemainder: Math.max(0, Math.floor(Number(rest.roomLevelCoinRemainder) || 0)),
    roleLimits: syncedRoleLimits,
    giftContributions: rest.giftContributions || {},
    seatLinks,
    seatLinkDiagnostics,
  };
}

export function evaluateWelcomeBackStatus(
  user: RivoUserRecord,
  nowMs: number = Date.now()
): {
  show: boolean;
  daysAway: number;
  thresholdDays: number;
  lastActiveAt: string | null;
} {
  const thresholdDays = Math.max(1, store.appConfig?.welcomeBackInactivityDays || 7);
  const lastActiveStr = user.lastMeaningfulActivityAt || null;
  if (!lastActiveStr) {
    return { show: false, daysAway: 0, thresholdDays, lastActiveAt: null };
  }
  const lastMs = new Date(lastActiveStr).getTime();
  if (!Number.isFinite(lastMs)) {
    return { show: false, daysAway: 0, thresholdDays, lastActiveAt: lastActiveStr };
  }
  const elapsedMs = Math.max(0, nowMs - lastMs);
  const daysAway = Math.floor(elapsedMs / 86_400_000);
  const alreadyAckedForThisReturn = user.welcomeBackAcknowledgedAt === lastActiveStr;
  const show = daysAway >= thresholdDays && !alreadyAckedForThisReturn;
  return {
    show,
    daysAway,
    thresholdDays,
    lastActiveAt: lastActiveStr,
  };
}

export function touchMeaningfulActivity(uid: string, nowIso: string = new Date().toISOString()): void {
  const user = store.users[uid];
  if (!user) return;
  user.lastMeaningfulActivityAt = nowIso;
  user.updatedAt = nowIso;
}

export function acknowledgeWelcomeBackBanner(uid: string, nowIso: string = new Date().toISOString()): void {
  const user = store.users[uid];
  if (!user) return;
  user.welcomeBackAcknowledgedAt = user.lastMeaningfulActivityAt || nowIso;
  user.lastMeaningfulActivityAt = nowIso;
  user.updatedAt = nowIso;
  persistStore();
}

function isIsoInPeriodBounds(
  iso: string | undefined | null,
  bounds: { startMs: number | null; endMs: number | null }
): boolean {
  if (bounds.startMs === null && bounds.endMs === null) return true;
  if (!iso) return false;
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return false;
  if (bounds.startMs !== null && t < bounds.startMs) return false;
  if (bounds.endMs !== null && t >= bounds.endMs) return false;
  return true;
}

/**
 * Period-aware server-authoritative ranking engine:
 * Categories: CHARM | VIP | ROOM | BFF | FAMILY (+ legacy GIFT_CONTRIBUTION | USER_LEVEL)
 * Periods: TODAY | YESTERDAY | WEEK | MONTH | ALL_TIME (aligned to IST calendar boundaries)
 * Computes up to 500 ranked rows cleanly without leaking lifetime totals into period windows.
 */
export function computePeriodRankings(
  category: RankingCategory,
  period: RankingPeriod,
  nowMs: number = Date.now(),
  maxEntries: number = 500
): RankingEntry[] {
  const users = Object.values(store.users).filter(
    (u) => isRealHumanUserRecord(u) && u.status === 'ACTIVE'
  );
  const activeUidSet = new Set(users.map((u) => u.uid));
  const bounds = getIstPeriodBoundsMs(period, nowMs);
  const formatCharmLabel = (tier: CharmTier) =>
    tier === 'LEGENDARY' ? 'Legendary' : tier === 'LEGEND' ? 'Legend' : tier === 'CROWN' ? 'Crown' : 'Star';

  const withinPeriod = (iso: string | undefined | null): boolean => isIsoInPeriodBounds(iso, bounds);

  if (category === 'CHARM') {
    if (period === 'ALL_TIME') {
      return users
        .filter((u) => (u.charmPoints || 0) > 0)
        .sort((a, b) => (b.charmPoints || 0) - (a.charmPoints || 0))
        .slice(0, maxEntries)
        .map((u, i) => ({
          rank: i + 1,
          entityId: u.uid,
          name: u.username,
          subtitle: u.rivoId,
          avatarUrl: u.avatarUrl,
          frameId: getSafeFrameId(u),
          score: u.charmPoints || 0,
          scoreLabel: 'Charm',
          tierLabel: `${formatCharmLabel(u.charmTier)} · Batch ${u.charmLevel}`,
          vipLevel: getEffectiveVipLevel(u),
          charmLevel: u.charmLevel,
          charmTier: u.charmTier,
          userLevel: u.userLevel,
        }));
    }

    const totals = new Map<string, number>();
    for (const rec of store.charmHistory || []) {
      if (!activeUidSet.has(rec.uid) || !withinPeriod(rec.createdAt)) continue;
      if (rec.deltaCharmPoints > 0) {
        totals.set(rec.uid, (totals.get(rec.uid) || 0) + rec.deltaCharmPoints);
      }
    }
    return Array.from(totals.entries())
      .filter(([, score]) => score > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxEntries)
      .map(([uid, score], i) => {
        const u = store.users[uid]!;
        return {
          rank: i + 1,
          entityId: uid,
          name: u.username,
          subtitle: u.rivoId,
          avatarUrl: u.avatarUrl,
          frameId: getSafeFrameId(u),
          score,
          scoreLabel: 'Charm',
          tierLabel: `${formatCharmLabel(u.charmTier)} · Batch ${u.charmLevel}`,
          vipLevel: getEffectiveVipLevel(u),
          charmLevel: u.charmLevel,
          charmTier: u.charmTier,
          userLevel: u.userLevel,
        };
      });
  }

  if (category === 'VIP') {
    if (period === 'ALL_TIME') {
      return users
        .filter((u) => (u.vipPoints || 0) > 0)
        .sort((a, b) => (b.vipPoints || 0) - (a.vipPoints || 0) || getEffectiveVipLevel(b) - getEffectiveVipLevel(a))
        .slice(0, maxEntries)
        .map((u, i) => ({
          rank: i + 1,
          entityId: u.uid,
          name: u.username,
          subtitle: u.rivoId,
          avatarUrl: u.avatarUrl,
          frameId: getSafeFrameId(u),
          score: u.vipPoints || 0,
          scoreLabel: 'VIP Pts',
          tierLabel:
            getEffectiveVipLevel(u) >= 15
              ? 'VIP 15 · RIVO LEGEND'
              : getEffectiveVipLevel(u) > 0
                ? `VIP ${getEffectiveVipLevel(u)}`
                : 'Member',
          vipLevel: getEffectiveVipLevel(u),
          charmLevel: u.charmLevel,
          charmTier: u.charmTier,
          userLevel: u.userLevel,
        }));
    }

    const totals = new Map<string, number>();
    for (const rec of store.vipPointsHistory || []) {
      if (!activeUidSet.has(rec.uid) || !withinPeriod(rec.createdAt)) continue;
      if (rec.deltaPoints > 0) {
        totals.set(rec.uid, (totals.get(rec.uid) || 0) + rec.deltaPoints);
      }
    }
    if (totals.size === 0) {
      for (const tx of store.giftTransactions) {
        if (tx.status === 'REFUNDED' || !activeUidSet.has(tx.senderId) || !withinPeriod(tx.createdAt)) continue;
        const pts =
          typeof tx.vipPointsAwarded === 'number'
            ? tx.vipPointsAwarded
            : Math.floor(tx.totalCoins / VIP_COINS_PER_POINT);
        if (pts > 0) {
          totals.set(tx.senderId, (totals.get(tx.senderId) || 0) + pts);
        }
      }
    }
    return Array.from(totals.entries())
      .filter(([, score]) => score > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxEntries)
      .map(([uid, score], i) => {
        const u = store.users[uid]!;
        return {
          rank: i + 1,
          entityId: uid,
          name: u.username,
          subtitle: u.rivoId,
          avatarUrl: u.avatarUrl,
          frameId: getSafeFrameId(u),
          score,
          scoreLabel: 'VIP Pts',
          tierLabel:
            getEffectiveVipLevel(u) >= 15
              ? 'VIP 15 · RIVO LEGEND'
              : getEffectiveVipLevel(u) > 0
                ? `VIP ${getEffectiveVipLevel(u)}`
                : 'Member',
          vipLevel: getEffectiveVipLevel(u),
          charmLevel: u.charmLevel,
          charmTier: u.charmTier,
          userLevel: u.userLevel,
        };
      });
  }

  if (category === 'ROOM') {
    const totals = new Map<string, number>();
    if (period === 'ALL_TIME') {
      for (const tx of store.giftTransactions) {
        if (tx.status === 'REFUNDED' || !tx.roomId || !store.rooms[tx.roomId]) continue;
        if (tx.totalCoins > 0) {
          totals.set(tx.roomId, (totals.get(tx.roomId) || 0) + tx.totalCoins);
        }
      }
      for (const r of Object.values(store.rooms)) {
        const existing = totals.get(r.id) || 0;
        const fallbackContrib = Math.max(existing, r.roomXp || 0);
        if (fallbackContrib > 0) {
          totals.set(r.id, fallbackContrib);
        }
      }
    } else {
      for (const tx of store.giftTransactions) {
        if (tx.status === 'REFUNDED' || !tx.roomId || !store.rooms[tx.roomId] || !withinPeriod(tx.createdAt)) {
          continue;
        }
        if (tx.totalCoins > 0) {
          totals.set(tx.roomId, (totals.get(tx.roomId) || 0) + tx.totalCoins);
        }
      }
      if (totals.size === 0) {
        for (const rec of store.roomExpHistory || []) {
          if (!store.rooms[rec.roomId] || !withinPeriod(rec.createdAt)) continue;
          if (rec.deltaExp > 0) {
            totals.set(rec.roomId, (totals.get(rec.roomId) || 0) + rec.deltaExp);
          }
        }
      }
    }
    return Array.from(totals.entries())
      .filter(([, score]) => score > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxEntries)
      .map(([roomId, score], i) => {
        const r = store.rooms[roomId]!;
        return {
          rank: i + 1,
          entityId: r.id,
          name: r.title,
          subtitle: `Host: ${r.ownerName} · #${r.permanentRoomId || r.roomCode}`,
          avatarUrl: r.coverImage,
          score,
          scoreLabel: 'Contrib',
          tierLabel: `Room Lv.${Math.max(1, r.roomLevel || 1)}`,
          roomType: r.roomType,
          roomLevel: Math.max(1, r.roomLevel || 1),
        };
      });
  }

  if (category === 'BFF') {
    type PairAccum = {
      key: string;
      u1: string;
      u2: string;
      pairKind: 'CP' | 'TAG';
      tagId: string;
      relationshipLevel: number;
      allTimeScore: number;
      periodScore: number;
    };
    const pairMap = new Map<string, PairAccum>();
    const makePairKey = (a: string, b: string) => (a < b ? `${a}__${b}` : `${b}__${a}`);

    // 1. Active CP marriages
    for (const m of Object.values(store.marriages || {})) {
      if (!m || m.status !== 'ACTIVE') continue;
      if (!activeUidSet.has(m.partnerOneId) || !activeUidSet.has(m.partnerTwoId)) continue;
      const key = makePairKey(m.partnerOneId, m.partnerTwoId);
      pairMap.set(key, {
        key,
        u1: m.partnerOneId,
        u2: m.partnerTwoId,
        pairKind: 'CP',
        tagId: 'cp',
        relationshipLevel: Math.max(1, Number(m.loveLevel || 1)),
        allTimeScore: Math.max(0, Math.floor(m.lovePoints || 0)),
        periodScore: 0,
      });
    }

    // 2. Relationship tags (10-level BFF Bond points)
    for (const u of users) {
      for (const tag of u.savedRelationshipTags || []) {
        if (!tag?.partnerUid || !activeUidSet.has(tag.partnerUid) || tag.partnerUid === u.uid) continue;
        const key = makePairKey(u.uid, tag.partnerUid);
        const bffBond = store.bffBonds?.[buildBffPairKey(u.uid, tag.partnerUid)];
        const points = bffBond?.bondPoints ?? getBffTagEffectiveBondPoints(tag);
        const lvl = bffBond?.level ?? computeBffBondLevel(points).level;
        const existing = pairMap.get(key);
        if (!existing) {
          pairMap.set(key, {
            key,
            u1: u.uid,
            u2: tag.partnerUid,
            pairKind: 'TAG',
            tagId: String(tag.tagId || 'bestie').toLowerCase(),
            relationshipLevel: lvl,
            allTimeScore: points,
            periodScore: 0,
          });
        } else {
          existing.allTimeScore = Math.max(existing.allTimeScore, points);
          if (existing.pairKind === 'TAG' && lvl > existing.relationshipLevel) {
            existing.relationshipLevel = lvl;
            existing.tagId = String(tag.tagId || existing.tagId).toLowerCase();
          }
        }
      }
    }

    // 3. Period gift & couple gift points between partners
    if (period !== 'ALL_TIME') {
      for (const tx of store.giftTransactions) {
        if (tx.status === 'REFUNDED' || !tx.senderId || !tx.receiverId || !withinPeriod(tx.createdAt)) continue;
        const key = makePairKey(tx.senderId, tx.receiverId);
        const pair = pairMap.get(key);
        if (pair && tx.totalCoins > 0) {
          pair.periodScore += tx.totalCoins;
        }
      }
      for (const cg of store.coupleGifts || []) {
        if (!withinPeriod(cg.createdAt)) continue;
        const key = makePairKey(cg.senderId, cg.receiverId);
        const pair = pairMap.get(key);
        if (pair && cg.lovePointsEarned > 0) {
          pair.periodScore += cg.lovePointsEarned;
        }
      }
    }

    return Array.from(pairMap.values())
      .map((pair) => ({
        pair,
        score: period === 'ALL_TIME' ? pair.allTimeScore : pair.periodScore,
      }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || b.pair.relationshipLevel - a.pair.relationshipLevel)
      .slice(0, maxEntries)
      .map(({ pair, score }, i) => {
        const user1 = store.users[pair.u1]!;
        const user2 = store.users[pair.u2]!;
        return {
          rank: i + 1,
          entityId: pair.key,
          name: `${user1.username} & ${user2.username}`,
          subtitle: pair.pairKind === 'CP' ? `CP Lv.${pair.relationshipLevel}` : `Lv.${pair.relationshipLevel}`,
          avatarUrl: user1.avatarUrl,
          frameId: getSafeFrameId(user1),
          score,
          scoreLabel: 'BFF Pts',
          tierLabel: pair.pairKind === 'CP' ? `CP Lv.${pair.relationshipLevel}` : `Lv.${pair.relationshipLevel}`,
          pairKind: pair.pairKind,
          tagId: pair.tagId,
          relationshipLevel: pair.relationshipLevel,
          partnerOne: {
            uid: user1.uid,
            name: user1.username,
            avatarUrl: user1.avatarUrl,
            frameId: getSafeFrameId(user1),
            vipLevel: getEffectiveVipLevel(user1),
          },
          partnerTwo: {
            uid: user2.uid,
            name: user2.username,
            avatarUrl: user2.avatarUrl,
            frameId: getSafeFrameId(user2),
            vipLevel: getEffectiveVipLevel(user2),
          },
        };
      });
  }

  if (category === 'FAMILY') {
    const families = store.families || [];
    const currentWeekKey = getIstWeekKey(Date.now());
    const getFamMembers = (fam: RivoFamilyRecord): string[] => {
      return Array.isArray(fam.memberIds) && fam.memberIds.length > 0
        ? fam.memberIds
        : Array.isArray(fam.memberUids)
          ? fam.memberUids
          : [];
    };

    const scored = families.map((fam) => {
      const members = getFamMembers(fam);
      const count = fam.memberCount || members.length;
      const lvlCfg = getFamilyLevelConfig(fam.level || 1);
      const weeklyAct =
        fam.weeklyResetKeyIst && fam.weeklyResetKeyIst !== currentWeekKey
          ? 0
          : Math.max(0, Math.floor(Number(fam.weeklyActiveness) || 0));
      const cumulativeAct = Math.max(0, Math.floor(Number(fam.cumulativeActiveness) || weeklyAct));
      const score = period === 'ALL_TIME' ? cumulativeAct : weeklyAct;
      return {
        fam,
        count,
        memberLimit: lvlCfg.memberLimit,
        score,
        cumulativeAct,
      };
    });

    return scored
      .sort((a, b) => b.score - a.score || b.cumulativeAct - a.cumulativeAct || b.count - a.count)
      .slice(0, maxEntries)
      .map((item, i) => ({
        rank: i + 1,
        entityId: item.fam.id,
        name: item.fam.name,
        subtitle: `ID: ${item.fam.numericId || item.fam.id.slice(-6)} · ${item.count}/${item.memberLimit}`,
        avatarUrl: item.fam.emblemImageUrl || '',
        score: item.score,
        scoreLabel: period === 'ALL_TIME' ? 'Total Activeness' : 'Weekly Activeness',
        tierLabel: `Lv.${item.fam.level || 1}`,
        familyTag: item.fam.emblemId || item.fam.iconKey || 'royal_crown',
        memberCount: item.count,
      }));
  }

  if (category === 'GIFT_CONTRIBUTION') {
    const totals = new Map<string, number>();
    for (const tx of store.giftTransactions) {
      if (tx.status === 'REFUNDED') continue;
      if (!activeUidSet.has(tx.senderId) || !withinPeriod(tx.createdAt)) continue;
      if (tx.totalCoins > 0) {
        totals.set(tx.senderId, (totals.get(tx.senderId) || 0) + tx.totalCoins);
      }
    }
    return Array.from(totals.entries())
      .filter(([, score]) => score > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxEntries)
      .map(([uid, score], i) => {
        const u = store.users[uid]!;
        return {
          rank: i + 1,
          entityId: uid,
          name: u.username,
          subtitle: u.rivoId,
          avatarUrl: u.avatarUrl,
          frameId: getSafeFrameId(u),
          score,
          scoreLabel: 'Gift Coins',
          tierLabel: getEffectiveVipLevel(u) > 0 ? `VIP ${getEffectiveVipLevel(u)}` : `Lv.${u.userLevel || 1}`,
          vipLevel: getEffectiveVipLevel(u),
          charmLevel: u.charmLevel,
          charmTier: u.charmTier,
          userLevel: u.userLevel,
        };
      });
  }

  // USER_LEVEL
  if (period === 'ALL_TIME') {
    return users
      .filter((u) => (u.userLevel || 1) >= 1)
      .sort((a, b) => (b.userLevel || 1) - (a.userLevel || 1) || (b.levelPoints || 0) - (a.levelPoints || 0))
      .slice(0, maxEntries)
      .map((u, i) => ({
        rank: i + 1,
        entityId: u.uid,
        name: u.username,
        subtitle: u.rivoId,
        avatarUrl: u.avatarUrl,
        frameId: getSafeFrameId(u),
        score: u.userLevel || 1,
        scoreLabel: 'Level',
        tierLabel: `Lv.${u.userLevel || 1}`,
        vipLevel: getEffectiveVipLevel(u),
        charmLevel: u.charmLevel,
        charmTier: u.charmTier,
        userLevel: u.userLevel,
      }));
  }

  const levelPtsTotals = new Map<string, number>();
  for (const rec of store.userLevelHistory || []) {
    if (!activeUidSet.has(rec.uid) || !withinPeriod(rec.createdAt)) continue;
    const pts = rec.deltaExp > 0 ? rec.deltaExp : rec.deltaLevels * 10;
    if (pts > 0) {
      levelPtsTotals.set(rec.uid, (levelPtsTotals.get(rec.uid) || 0) + pts);
    }
  }
  return Array.from(levelPtsTotals.entries())
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxEntries)
    .map(([uid, score], i) => {
      const u = store.users[uid]!;
      return {
        rank: i + 1,
        entityId: uid,
        name: u.username,
        subtitle: u.rivoId,
        avatarUrl: u.avatarUrl,
        frameId: getSafeFrameId(u),
        score,
        scoreLabel: 'Level Pts',
        tierLabel: `Lv.${u.userLevel || 1}`,
        vipLevel: getEffectiveVipLevel(u),
        charmLevel: u.charmLevel,
        charmTier: u.charmTier,
        userLevel: u.userLevel,
      };
    });
}

export function computePeriodRankingsWithMyRank(
  category: RankingCategory,
  period: RankingPeriod,
  viewerUid: string,
  nowMs: number = Date.now()
): { entries: RankingEntry[]; myRank: RankingMyRank | null } {
  const full500 = computePeriodRankings(category, period, nowMs, 500);
  const viewer = store.users[viewerUid];
  const scoreLabelByCategory: Record<RankingCategory, string> = {
    CHARM: 'Charm',
    VIP: 'VIP Pts',
    ROOM: 'Contrib',
    BFF: 'BFF Pts',
    FAMILY: 'Family Pts',
    GIFT_CONTRIBUTION: 'Gift Coins',
    USER_LEVEL: 'Level',
  };

  let myRank: RankingMyRank | null = null;
  if (viewer) {
    let matched: RankingEntry | undefined;
    if (category === 'ROOM') {
      const ownedIds = new Set(
        Object.values(store.rooms)
          .filter((r) => r.ownerUid === viewerUid)
          .map((r) => r.id)
      );
      matched = full500.find((e) => ownedIds.has(e.entityId));
    } else if (category === 'BFF') {
      matched = full500.find(
        (e) => e.partnerOne?.uid === viewerUid || e.partnerTwo?.uid === viewerUid
      );
    } else if (category === 'FAMILY') {
      const myFam = (store.families || []).find(
        (f) =>
          (f.memberIds || []).includes(viewerUid) ||
          (f.memberUids || []).includes(viewerUid) ||
          f.founderId === viewerUid
      );
      if (myFam) {
        matched = full500.find((e) => e.entityId === myFam.id);
      }
    } else {
      matched = full500.find((e) => e.entityId === viewerUid);
    }

    myRank = {
      rank: matched && matched.rank <= 500 ? matched.rank : null,
      rankLabel: matched && matched.rank <= 500 ? `#${matched.rank}` : '#500+',
      score: matched?.score ?? 0,
      scoreLabel: matched?.scoreLabel || scoreLabelByCategory[category] || 'Charm',
      entityId: matched?.entityId || viewer.uid,
      name: matched?.name || viewer.username,
      avatarUrl: matched?.avatarUrl || viewer.avatarUrl || '',
      frameId: getSafeFrameId(viewer),
      vipLevel: getEffectiveVipLevel(viewer),
    };
  }

  return {
    entries: full500.slice(0, 100),
    myRank,
  };
}

export function computeRankings(
  type: 'CHARM' | 'VIP' | 'ROOM' | 'WEEKLY' | 'MONTHLY'
): RankingEntry[] {
  if (type === 'WEEKLY') return computePeriodRankings('CHARM', 'WEEK');
  if (type === 'MONTHLY') return computePeriodRankings('CHARM', 'MONTH');
  return computePeriodRankings(type, 'ALL_TIME');
}

// ============================================================================
// SERVER-AUTHORITATIVE TIMED FRAME / ENTRANCE / PACKAGE ITEM GRANT HELPERS
// ============================================================================
function grantTimedShopFrame(uid: string, frameId: string, durationDays: number, nowMs: number = Date.now()): string {
  if (!store.userOwnedFrames) store.userOwnedFrames = {};
  const list = store.userOwnedFrames[uid] || [];
  const existing = list.find((f) => f.frameId === frameId);
  const addMs = Math.max(1, durationDays) * DAY_MS;
  const nowIso = new Date(nowMs).toISOString();
  let nextExpiryMs = nowMs + addMs;
  if (existing) {
    const currExp = new Date(existing.expiresAt).getTime();
    nextExpiryMs = (Number.isFinite(currExp) && currExp > nowMs ? currExp : nowMs) + addMs;
    existing.expiresAt = new Date(nextExpiryMs).toISOString();
    existing.totalPurchases = (existing.totalPurchases || 1) + 1;
  } else {
    list.push({
      frameId,
      purchasedAt: nowIso,
      expiresAt: new Date(nextExpiryMs).toISOString(),
      totalPurchases: 1,
    });
  }
  store.userOwnedFrames[uid] = list;
  const u = store.users[uid];
  if (u && !u.ownedCosmetics.includes(frameId)) {
    u.ownedCosmetics.push(frameId);
  }
  return new Date(nextExpiryMs).toISOString();
}

function grantRewardPackageItem(params: {
  uid: string;
  rewardKey: string;
  name: string;
  description: string;
  imageUrl: string;
  category: PackageInventoryItem['category'];
  cosmeticId?: string | null;
  giftId?: string | null;
  giftPriceCoins?: number | null;
  charmValue?: number | null;
  quantity?: number;
  sourceLabel: string;
  durationDays?: number | null;
  nowMs?: number;
}): PackageInventoryItem {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  if (!store.userPackageItems) store.userPackageItems = {};
  const list = store.userPackageItems[params.uid] || [];
  const expiresAt =
    params.durationDays && params.durationDays > 0
      ? new Date(nowMs + params.durationDays * DAY_MS).toISOString()
      : null;

  const item: PackageInventoryItem = {
    id: `pkg_${crypto.randomBytes(6).toString('hex')}`,
    uid: params.uid,
    rewardKey: params.rewardKey,
    name: params.name,
    description: params.description,
    imageUrl: params.imageUrl,
    category: params.category,
    cosmeticId: params.cosmeticId ?? null,
    giftId: params.giftId ?? null,
    giftPriceCoins: params.giftPriceCoins ?? null,
    charmValue: params.charmValue ?? null,
    quantity: Math.max(1, params.quantity ?? 1),
    sourceGiftName: params.sourceLabel,
    receivedAt: nowIso,
    expiresAt,
    status: 'ACTIVE',
  };
  list.unshift(item);
  store.userPackageItems[params.uid] = list.slice(0, 200);
  return item;
}

// ============================================================================
// SERVER-AUTHORITATIVE 7-DAY DAILY LOGIN REWARDS (IST 00:00 RESET)
// ============================================================================
function parseIstDateKeyStartMs(dateKey: string | null | undefined): number | null {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const parsed = Date.parse(`${dateKey}T00:00:00+05:30`);
  return Number.isFinite(parsed) ? parsed : null;
}

export function getDailyLoginStatus(uid: string, nowMs: number = Date.now()): DailyLoginStatusPayload {
  const user = store.users[uid];
  const todayIst = getIstDateKey(nowMs);
  const todayStartIstMs = getIstDayStartMs(nowMs);
  const nextResetAtIstMs = todayStartIstMs + DAY_MS;
  const msUntilReset = getMsUntilNextIstMidnight(nowMs);
  const wallet = getWallet(uid);

  const state = user?.dailyLogin;
  const lastClaim = state?.lastClaimDateIst || null;
  const rawClaimedDays = Array.isArray(state?.claimedDays)
    ? Array.from(new Set(state!.claimedDays.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))).sort(
        (a, b) => a - b
      )
    : [];

  let cycleStartDateIst = state?.cycleStartDateIst || todayIst;
  let streakDay = 1;
  let claimedDays: number[] = [];
  let skippedDays: number[] = [];
  let alreadyClaimedToday = false;
  let streakResetNotice = false;

  if (lastClaim) {
    const prevStreakDay = Math.min(7, Math.max(1, Number(state?.streakDay || 1)));
    const lastClaimStartMs = parseIstDateKeyStartMs(lastClaim);
    const explicitCycleStartMs = parseIstDateKeyStartMs(state?.cycleStartDateIst);
    const derivedCycleStartMs =
      explicitCycleStartMs !== null
        ? explicitCycleStartMs
        : lastClaimStartMs !== null
          ? lastClaimStartMs - (prevStreakDay - 1) * DAY_MS
          : todayStartIstMs;

    cycleStartDateIst = getIstDateKey(derivedCycleStartMs);
    const daysElapsed = Math.floor((todayStartIstMs - derivedCycleStartMs) / DAY_MS);

    if (lastClaim === todayIst) {
      alreadyClaimedToday = true;
      streakDay = Math.min(7, Math.max(1, prevStreakDay));
      claimedDays = rawClaimedDays.length > 0 ? rawClaimedDays : [streakDay];
      skippedDays = [];
      for (let d = 1; d < streakDay; d++) {
        if (!claimedDays.includes(d)) skippedDays.push(d);
      }
    } else if (daysElapsed < 0 || daysElapsed >= 7 || prevStreakDay >= 7) {
      // Completed 7-day schedule (or invalid future date) -> start fresh 7-day cycle at Day 1
      cycleStartDateIst = todayIst;
      streakDay = 1;
      claimedDays = [];
      skippedDays = [];
      streakResetNotice = false;
    } else {
      // Schedule advances monotonically by IST calendar days since cycleStartDateIst.
      // Missed intermediate days are marked Skipped and never auto-granted or backfilled.
      streakDay = Math.min(7, Math.max(1, daysElapsed + 1));
      claimedDays = rawClaimedDays.filter((d) => d < streakDay);
      skippedDays = [];
      for (let d = 1; d < streakDay; d++) {
        if (!claimedDays.includes(d)) {
          skippedDays.push(d);
        }
      }
      streakResetNotice = skippedDays.length > 0;
    }
  } else {
    cycleStartDateIst = todayIst;
    streakDay = 1;
    claimedDays = [];
    skippedDays = [];
    streakResetNotice = false;
  }

  return {
    istDateKey: todayIst,
    cycleStartDateIst,
    streakDay,
    claimedDays,
    skippedDays,
    canClaimToday: !alreadyClaimedToday,
    alreadyClaimedToday,
    streakResetNotice,
    nextResetAtIstMs,
    msUntilReset,
    lastClaimDateIst: lastClaim,
    walletBalance: wallet.balance,
  };
}

export function claimDailyLoginReward(
  uid: string,
  bonusChoice: 'frame' | 'entrance' = 'frame',
  nowMs: number = Date.now()
): {
  status: DailyLoginStatusPayload;
  claimedDay: number;
  coinsAwarded: number;
  bonusLabel: string | null;
  wallet: WalletRecord;
  officialMessage: OfficialMessageRecord;
} {
  const user = store.users[uid];
  if (!user) {
    throw new Error('User profile not found.');
  }
  const currentStatus = getDailyLoginStatus(uid, nowMs);
  if (currentStatus.alreadyClaimedToday) {
    const err = new Error('Today’s daily login reward has already been claimed.') as Error & {
      code?: string;
    };
    err.code = 'ALREADY_CLAIMED';
    throw err;
  }

  const day = currentStatus.streakDay;
  const rewardCfg = DAILY_LOGIN_REWARDS.find((r) => r.day === day) || DAILY_LOGIN_REWARDS[0];
  const nowIso = new Date(nowMs).toISOString();
  const refKey = `daily_login_${currentStatus.istDateKey}_day${day}`;
  const hasNonCoinBonus = rewardCfg.bonusType !== 'NONE';

  // Credit RIVO Coins through server-authoritative free coin cap (10–100/claim, max 300/day)
  const coinAward = awardServerFreeCoins({
    uid,
    source: `daily_login_day_${day}`,
    requestedCoins: rewardCfg.coins,
    ledgerType: 'TASK_REWARD',
    walletTxType: 'TASK_REWARD',
    referenceId: refKey,
    idempotencyKey: `dl_${uid}_${currentStatus.istDateKey}`,
    description: `Daily Login Day ${day}: +${Math.floor(rewardCfg.coins).toLocaleString('en-IN')} RIVO Coins`,
    oneClaimPerSourcePerDay: true,
    throwOnCapReached: !hasNonCoinBonus,
    nowMs,
  });
  const wallet = coinAward.wallet;
  const coinsAwarded = coinAward.coinsAwarded;

  // Grant bonus item for the day (Cosmetics on Day 1/5; eligible 10–20 charm gift in Package qty 1 ONLY on Day 3 & Day 7)
  let bonusLabel: string | null = null;
  if (rewardCfg.bonusType === 'CHOICE_FRAME_OR_ENTRANCE') {
    const chosen =
      DAY1_BONUS_CHOICES.find((c) => c.id === bonusChoice) || DAY1_BONUS_CHOICES[0];
    bonusLabel = chosen.label;
    if (chosen.kind === 'FRAME') {
      grantTimedShopFrame(uid, chosen.itemId, chosen.durationDays, nowMs);
      grantRewardPackageItem({
        uid,
        rewardKey: `daily_day1_${chosen.itemId}`,
        name: chosen.label,
        description: 'Day 1 Daily Login bonus avatar frame (1 day).',
        imageUrl: chosen.previewImageUrl || '/assets/frames/frame_ocean_wave.png',
        category: 'AVATAR_FRAME',
        cosmeticId: chosen.itemId,
        sourceLabel: 'Daily Login Day 1',
        durationDays: chosen.durationDays,
        nowMs,
      });
    } else {
      if (!user.ownedCosmetics.includes(chosen.itemId)) {
        user.ownedCosmetics.push(chosen.itemId);
      }
      grantRewardPackageItem({
        uid,
        rewardKey: `daily_day1_${chosen.itemId}`,
        name: chosen.label,
        description: 'Day 1 Daily Login bonus room entrance effect (1 day).',
        imageUrl: chosen.previewImageUrl || '/assets/gifts/heart_balloons.webp',
        category: 'ENTRANCE_EFFECT',
        cosmeticId: chosen.itemId,
        sourceLabel: 'Daily Login Day 1',
        durationDays: chosen.durationDays,
        nowMs,
      });
    }
  } else if (rewardCfg.bonusType === 'GIFT_PACKAGE' || rewardCfg.bonusType === 'MYSTERY_GIFT') {
    const eligibleGift = getEligibleFreeGiftById(rewardCfg.giftId);
    const receiverCharm = resolveFreeGiftReceiverCharm(eligibleGift.priceCoins);
    bonusLabel = `${eligibleGift.name} (Package ×1)`;
    grantRewardPackageItem({
      uid,
      rewardKey: `free_gift_daily_day${day}_${eligibleGift.giftId}`,
      name: eligibleGift.name,
      description: `Day ${day} Daily Login free gift in your Package (qty 1 · +${receiverCharm} Charm when sent).`,
      imageUrl: eligibleGift.imageUrl,
      category: 'SPECIAL_ITEM',
      cosmeticId: eligibleGift.giftId,
      giftId: eligibleGift.giftId,
      giftPriceCoins: eligibleGift.priceCoins,
      charmValue: receiverCharm,
      quantity: 1,
      sourceLabel: `Daily Login Day ${day}`,
      nowMs,
    });
  } else if (rewardCfg.bonusType === 'FRAME' && rewardCfg.frameId) {
    const days = rewardCfg.frameDurationDays || 1;
    bonusLabel = `${rewardCfg.frameName || 'Avatar Frame'} (${days}d)`;
    grantTimedShopFrame(uid, rewardCfg.frameId, days, nowMs);
    grantRewardPackageItem({
      uid,
      rewardKey: `daily_day${day}_${rewardCfg.frameId}`,
      name: bonusLabel,
      description: `Day ${day} Daily Login avatar frame reward.`,
      imageUrl: rewardCfg.frameImageUrl || '/assets/frames/frame_ocean_wave.png',
      category: 'AVATAR_FRAME',
      cosmeticId: rewardCfg.frameId,
      sourceLabel: `Daily Login Day ${day}`,
      durationDays: days,
      nowMs,
    });
  } else if (rewardCfg.bonusType === 'ENTRANCE' && rewardCfg.entranceId) {
    const days = rewardCfg.entranceDurationDays || 1;
    bonusLabel = `${rewardCfg.entranceName || 'Entrance Effect'} (${days}d)`;
    if (!user.ownedCosmetics.includes(rewardCfg.entranceId)) {
      user.ownedCosmetics.push(rewardCfg.entranceId);
    }
    grantRewardPackageItem({
      uid,
      rewardKey: `daily_day${day}_${rewardCfg.entranceId}`,
      name: bonusLabel,
      description: `Day ${day} Daily Login entrance effect reward.`,
      imageUrl: '/assets/gifts/heart_balloons.webp',
      category: 'ENTRANCE_EFFECT',
      cosmeticId: rewardCfg.entranceId,
      sourceLabel: `Daily Login Day ${day}`,
      durationDays: days,
      nowMs,
    });
  }

  const nextClaimedDays = Array.from(new Set([...currentStatus.claimedDays, day])).sort(
    (a, b) => a - b
  );
  const nextSkippedDays = currentStatus.skippedDays.filter((d) => !nextClaimedDays.includes(d));
  const prevHistory = Array.isArray(user.dailyLogin?.history) ? user.dailyLogin!.history : [];
  user.dailyLogin = {
    streakDay: day,
    cycleStartDateIst: currentStatus.cycleStartDateIst || currentStatus.istDateKey,
    lastClaimDateIst: currentStatus.istDateKey,
    claimedDays: nextClaimedDays,
    skippedDays: nextSkippedDays,
    history: [
      {
        dateIst: currentStatus.istDateKey,
        day,
        coins: coinsAwarded,
        bonusLabel,
        claimedAt: nowIso,
      },
      ...prevHistory,
    ].slice(0, 30),
  };
  user.lastMeaningfulActivityAt = nowIso;
  user.updatedAt = nowIso;

  const officialMessage = sendOfficialMessage({
    userId: uid,
    title: `Daily Login Day ${day} Claimed`,
    body: bonusLabel
      ? `You received ${coinsAwarded.toLocaleString('en-IN')} RIVO Coins and ${bonusLabel}. Come back tomorrow after 12:00 AM IST to continue your streak!`
      : `You received ${coinsAwarded.toLocaleString('en-IN')} RIVO Coins for Day ${day}. Come back tomorrow after 12:00 AM IST to keep your streak alive!`,
    category: 'SYSTEM',
    referenceId: refKey,
  });

  persistStore();

  return {
    status: getDailyLoginStatus(uid, nowMs),
    claimedDay: day,
    coinsAwarded,
    bonusLabel,
    wallet,
    officialMessage,
  };
}

// ============================================================================
// SERVER-AUTHORITATIVE DAILY TASKS & 4 PROGRESS CHESTS (IST 00:00 RESET)
// ============================================================================
export function getUtcDayKey(nowMs: number = Date.now()): string {
  return getIstDateKey(nowMs);
}

export function getOrInitDailyActivity(uid: string, nowMs: number = Date.now()) {
  const dayKey = getIstDateKey(nowMs);
  const current = store.dailyActivity[uid];
  if (!current || current.dayKey !== dayKey) {
    store.dailyActivity[uid] = {
      dayKey,
      roomsJoined: 0,
      roomsFollowed: 0,
      gamesPlayed: 0,
      giftsSent: 0,
      chatMessages: 0,
      roomMinutes: 0,
    };
  }
  return store.dailyActivity[uid];
}

export function recordUserTaskActivity(
  uid: string,
  field: 'roomsJoined' | 'roomsFollowed' | 'gamesPlayed' | 'giftsSent' | 'chatMessages' | 'roomMinutes',
  delta = 1
): void {
  const act = getOrInitDailyActivity(uid);
  act[field] = Math.max(0, (act[field] || 0) + delta);
  persistStore();
}

function getDailyTaskProgressForDef(
  uid: string,
  taskId: (typeof DAILY_TASK_DEFS)[number]['id'],
  nowMs: number
): number {
  const act = getOrInitDailyActivity(uid, nowMs);
  const bounds = getIstPeriodBoundsMs('TODAY', nowMs);

  if (taskId === 'follow_room') {
    return Math.max(0, act.roomsFollowed || 0);
  }
  if (taskId === 'send_gift') {
    const sentToday = store.giftTransactions.filter(
      (tx) => tx.senderId === uid && tx.status !== 'REFUNDED' && isIsoInPeriodBounds(tx.createdAt, bounds)
    ).length;
    return Math.max(act.giftsSent || 0, sentToday);
  }
  if (taskId === 'send_message') {
    return Math.max(0, act.chatMessages || 0);
  }
  if (taskId === 'play_game') {
    const matchesToday = store.gameMatches.filter(
      (m) => isIsoInPeriodBounds(m.createdAt, bounds) && m.players.some((p) => p.uid === uid)
    ).length;
    return Math.max(act.gamesPlayed || 0, matchesToday);
  }
  if (taskId === 'room_stay_10m') {
    // Also add live room stay duration if user is currently seated/present in an open room
    let liveMinutes = 0;
    for (const r of Object.values(store.rooms)) {
      if (r.status !== 'OPEN') continue;
      const p = (r.participants || []).find((part) => part.uid === uid);
      if (p?.joinedAt) {
        const joinedMs = new Date(p.joinedAt).getTime();
        if (Number.isFinite(joinedMs)) {
          liveMinutes = Math.max(liveMinutes, Math.floor(Math.max(0, nowMs - joinedMs) / 60_000));
        }
      }
    }
    return Math.max(act.roomMinutes || 0, liveMinutes);
  }
  return 0;
}

export function computeUserTasks(uid: string, nowMs: number = Date.now()): DailyTaskItem[] {
  const dayKey = getIstDateKey(nowMs);
  const claims = store.taskClaims[uid] || {};

  return DAILY_TASK_DEFS.map((def) => {
    const claimKey = `${def.id}:${dayKey}`;
    const claimedAt = claims[claimKey] || null;
    const rawProgress = Math.min(def.target, Math.max(0, getDailyTaskProgressForDef(uid, def.id, nowMs)));
    const status: DailyTaskItem['status'] = claimedAt
      ? 'CLAIMED'
      : rawProgress >= def.target
        ? 'CLAIMABLE'
        : 'IN_PROGRESS';

    return {
      id: def.id,
      title: def.title,
      description: def.description,
      category: def.category,
      cadence: 'DAILY',
      progress: claimedAt ? def.target : rawProgress,
      target: def.target,
      unitLabel: def.unitLabel,
      rewardCoins: 0,
      rewardPoints: def.rewardPoints,
      rewardExp: def.rewardPoints,
      status,
      claimedAt,
      actionHint: def.actionHint,
    };
  });
}

export function computeUserTaskChests(
  uid: string,
  nowMs: number = Date.now()
): { chests: DailyTaskChestStatus[]; completedTasksCount: number; istDateKey: string; msUntilReset: number } {
  const istDateKey = getIstDateKey(nowMs);
  const tasks = computeUserTasks(uid, nowMs);
  const completedTasksCount = tasks.filter(
    (t) => t.status === 'CLAIMABLE' || t.status === 'CLAIMED'
  ).length;
  const user = store.users[uid];
  const vipActive = user ? hasActiveVip(user) : false;
  const claimedIds = new Set(user?.dailyTaskChestsClaimed?.[istDateKey] || []);

  const chests: DailyTaskChestStatus[] = DAILY_TASK_CHESTS.map((chest) => {
    let status: DailyTaskChestStatus['status'] = 'LOCKED';
    if (claimedIds.has(chest.id)) {
      status = 'CLAIMED';
    } else if (completedTasksCount >= chest.requiredTasks) {
      status = chest.vipOnly && !vipActive ? 'VIP_LOCKED' : 'CLAIMABLE';
    } else if (chest.vipOnly && !vipActive) {
      status = 'VIP_LOCKED';
    }
    return {
      id: chest.id,
      requiredTasks: chest.requiredTasks,
      label: chest.label,
      vipOnly: chest.vipOnly,
      rewardCoins: chest.rewardCoins,
      rewardItemName: chest.rewardItem?.itemName || null,
      rewardItemPreviewUrl: chest.rewardItem?.previewImageUrl || null,
      status,
    };
  });

  return {
    chests,
    completedTasksCount,
    istDateKey,
    msUntilReset: getMsUntilNextIstMidnight(nowMs),
  };
}

export function claimUserTaskReward(
  uid: string,
  taskId: string,
  nowMs: number = Date.now()
): {
  claimedTask: DailyTaskItem;
  tasks: DailyTaskItem[];
  chests: DailyTaskChestStatus[];
  completedTasksCount: number;
  wallet: WalletRecord;
  user: RivoUserRecord;
  pointsAwarded: number;
  xpAwarded: number;
  dailyCapReached: boolean;
  levelUpEvent: LevelUpEventPayload | null;
  officialMessage: { title: string; body: string; type: 'SYSTEM' } | null;
} {
  const def = DAILY_TASK_DEFS.find((d) => d.id === taskId);
  if (!def) {
    throw new Error('Unknown task identifier.');
  }
  const user = store.users[uid];
  if (!user) {
    throw new Error('User profile not found.');
  }

  const dayKey = getIstDateKey(nowMs);
  const claimKey = `${def.id}:${dayKey}`;
  if (!store.taskClaims[uid]) store.taskClaims[uid] = {};
  if (store.taskClaims[uid][claimKey]) {
    throw new Error('This task reward has already been claimed today.');
  }

  const currentProgress = Math.max(0, getDailyTaskProgressForDef(uid, def.id, nowMs));
  if (currentProgress < def.target) {
    throw new Error('Task requirements are not yet completed.');
  }

  const nowIso = new Date(nowMs).toISOString();
  store.taskClaims[uid][claimKey] = nowIso;

  // Award small daily task bonus level points (1-3 per task, max 10/day), independent of Charm/VIP
  const award = awardDailyTaskBonusLevelPoints({
    store,
    user,
    taskId: def.id,
    rawBonusPoints: def.rewardPoints,
    istDateKey: dayKey,
    referenceId: claimKey,
    nowIso,
  });
  user.lastMeaningfulActivityAt = nowIso;
  user.updatedAt = nowIso;

  const wallet = getWallet(uid);
  persistStore();

  const tasks = computeUserTasks(uid, nowMs);
  const chestState = computeUserTaskChests(uid, nowMs);
  const claimedTask = tasks.find((t) => t.id === taskId)!;
  return {
    claimedTask,
    tasks,
    chests: chestState.chests,
    completedTasksCount: chestState.completedTasksCount,
    wallet,
    user,
    pointsAwarded: award.pointsAwarded,
    xpAwarded: award.pointsAwarded,
    dailyCapReached: award.skippedReason === 'DAILY_CAP_REACHED',
    levelUpEvent: award.levelUpEvent,
    officialMessage: award.officialMessage,
  };
}

export function claimDailyTaskChest(
  uid: string,
  chestId: string,
  nowMs: number = Date.now()
): {
  chest: DailyTaskChestStatus;
  chests: DailyTaskChestStatus[];
  coinsAwarded: number;
  itemAwarded: string | null;
  wallet: WalletRecord;
} {
  const user = store.users[uid];
  if (!user) {
    throw new Error('User profile not found.');
  }
  const chestDef = DAILY_TASK_CHESTS.find((c) => c.id === chestId);
  if (!chestDef) {
    throw new Error('Invalid task chest.');
  }

  const istDateKey = getIstDateKey(nowMs);
  if (!user.dailyTaskChestsClaimed) user.dailyTaskChestsClaimed = {};
  const claimedToday = user.dailyTaskChestsClaimed[istDateKey] || [];
  if (claimedToday.includes(chestDef.id)) {
    throw new Error('You have already opened this chest today.');
  }

  const tasks = computeUserTasks(uid, nowMs);
  const completedCount = tasks.filter(
    (t) => t.status === 'CLAIMABLE' || t.status === 'CLAIMED'
  ).length;
  if (completedCount < chestDef.requiredTasks) {
    throw new Error(`Complete at least ${chestDef.requiredTasks} daily tasks to open this chest.`);
  }

  if (chestDef.vipOnly) {
    syncUserVipSubscriptionStatus(user, nowMs);
    if (!hasActiveVip(user)) {
      const err = new Error('An active purchased VIP plan is required to open this VIP chest.') as Error & {
        code?: string;
      };
      err.code = 'VIP_REQUIRED';
      throw err;
    }
  }

  const nowIso = new Date(nowMs).toISOString();
  const refKey = `task_chest_${istDateKey}_${chestDef.id}`;
  const coinAward = awardServerFreeCoins({
    uid,
    source: `daily_task_chest_${chestDef.id}`,
    requestedCoins: chestDef.rewardCoins,
    ledgerType: 'TASK_REWARD',
    walletTxType: 'TASK_REWARD',
    referenceId: refKey,
    idempotencyKey: `chest_${uid}_${istDateKey}_${chestDef.id}`,
    description: `Daily Task Chest (${chestDef.label}): +${Math.floor(chestDef.rewardCoins).toLocaleString('en-IN')} RIVO Coins`,
    oneClaimPerSourcePerDay: true,
    throwOnCapReached: !chestDef.rewardItem,
    nowMs,
  });
  const wallet = coinAward.wallet;
  const coinsAwarded = coinAward.coinsAwarded;

  let itemAwarded: string | null = null;
  if (chestDef.rewardItem) {
    itemAwarded = chestDef.rewardItem.itemName;
    if (chestDef.rewardItem.kind === 'FRAME') {
      const days = chestDef.rewardItem.durationDays || 1;
      grantTimedShopFrame(uid, chestDef.rewardItem.itemId, days, nowMs);
      grantRewardPackageItem({
        uid,
        rewardKey: `chest_${chestDef.id}_${chestDef.rewardItem.itemId}`,
        name: chestDef.rewardItem.itemName,
        description: 'VIP Daily Task Chest avatar frame reward (1 day).',
        imageUrl: chestDef.rewardItem.previewImageUrl || '/assets/frames/frame_crescent_starlight.png',
        category: 'AVATAR_FRAME',
        cosmeticId: chestDef.rewardItem.itemId,
        sourceLabel: 'Daily Task VIP Chest',
        durationDays: days,
        nowMs,
      });
    } else {
      const eligibleGift = getEligibleFreeGiftById(chestDef.rewardItem.itemId);
      const receiverCharm = resolveFreeGiftReceiverCharm(eligibleGift.priceCoins);
      itemAwarded = `${eligibleGift.name} (Package ×1)`;
      grantRewardPackageItem({
        uid,
        rewardKey: `free_gift_chest_${chestDef.id}_${eligibleGift.giftId}`,
        name: eligibleGift.name,
        description: `Daily Task Chest free gift in your Package (qty 1 · +${receiverCharm} Charm when sent).`,
        imageUrl: eligibleGift.imageUrl,
        category: 'SPECIAL_ITEM',
        cosmeticId: eligibleGift.giftId,
        giftId: eligibleGift.giftId,
        giftPriceCoins: eligibleGift.priceCoins,
        charmValue: receiverCharm,
        quantity: 1,
        sourceLabel: `Daily Task Chest (${chestDef.label})`,
        nowMs,
      });
    }
  }

  user.dailyTaskChestsClaimed[istDateKey] = [...claimedToday, chestDef.id];
  // Prune old date keys (> 14 entries)
  const keys = Object.keys(user.dailyTaskChestsClaimed).sort();
  while (keys.length > 14) {
    const oldest = keys.shift()!;
    delete user.dailyTaskChestsClaimed[oldest];
  }
  user.updatedAt = nowIso;
  persistStore();

  const updated = computeUserTaskChests(uid, nowMs);
  const chest = updated.chests.find((c) => c.id === chestDef.id)!;
  return {
    chest,
    chests: updated.chests,
    coinsAwarded,
    itemAwarded,
    wallet,
  };
}

// ============================================================================
// REFERRAL / INVITE FRIENDS & DISCOVER CONTRIBUTIONS
// ============================================================================
export function ensureUserReferralCode(user: RivoUserRecord): string {
  if (user.referralCode && /^[A-Z0-9]{6,16}$/.test(user.referralCode)) {
    return user.referralCode;
  }
  const digits = String(user.rivoId || '').replace(/[^0-9A-Z]/gi, '').toUpperCase().slice(-6);
  const suffix = digits.length >= 4 ? digits : crypto.createHash('sha256').update(user.uid).digest('hex').slice(0, 6).toUpperCase();
  user.referralCode = `RIVO${suffix}`;
  return user.referralCode;
}

export function getUserReferralOverview(uid: string) {
  const user = store.users[uid];
  if (!user) throw new Error('User not found.');
  const code = ensureUserReferralCode(user);
  persistStore();
  return {
    referralCode: code,
    referralCount: Math.max(0, user.referralCount || 0),
    maxReferrals: REFERRAL_CONFIG.maxReferralsPerUser,
    inviterRewardCoins: REFERRAL_CONFIG.inviterRewardCoins,
    inviteeRewardCoins: REFERRAL_CONFIG.inviteeRewardCoins,
    alreadyRedeemed: Boolean(user.referredByUid),
    referredByUsername: user.referredByUid ? store.users[user.referredByUid]?.username || 'RIVO Friend' : null,
  };
}

export function redeemUserReferralCode(
  uid: string,
  rawCode: string,
  nowMs: number = Date.now()
): {
  inviterUid: string;
  inviterName: string;
  inviteeCoins: number;
  inviterCoins: number;
  inviteeWallet: WalletRecord;
  inviterWallet: WalletRecord;
} {
  const user = store.users[uid];
  if (!user) throw new Error('User not found.');
  if (user.referredByUid) {
    throw new Error('You have already redeemed an invite code.');
  }
  const normalized = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z0-9]{6,16}$/.test(normalized)) {
    throw new Error('Please enter a valid RIVO invite code.');
  }
  const myCode = ensureUserReferralCode(user);
  if (normalized === myCode) {
    throw new Error('You cannot redeem your own invite code.');
  }

  const inviter = Object.values(store.users).find(
    (candidate) =>
      isRealHumanUserRecord(candidate) &&
      candidate.status === 'ACTIVE' &&
      ensureUserReferralCode(candidate) === normalized
  );
  if (!inviter || inviter.uid === uid) {
    throw new Error('Invite code not found. Check the code and try again.');
  }

  const inviterTotal = Math.max(0, inviter.referralCount || 0);
  if (inviterTotal >= REFERRAL_CONFIG.maxReferralsPerUser) {
    throw new Error('This invite code has reached its maximum referral limit.');
  }

  const istDateKey = getIstDateKey(nowMs);
  if (!store.referralDailyCounts) store.referralDailyCounts = {};
  if (!store.referralDailyCounts[inviter.uid]) store.referralDailyCounts[inviter.uid] = {};
  const todayCount = store.referralDailyCounts[inviter.uid][istDateKey] || 0;
  if (todayCount >= REFERRAL_CONFIG.maxDailyReferralsPerInviter) {
    throw new Error('This friend has reached today’s referral bonus limit. Try again tomorrow.');
  }

  const nowIso = new Date(nowMs).toISOString();
  const refId = `ref_${inviter.uid}_${uid}`;

  const inviteeAward = awardServerFreeCoins({
    uid,
    source: 'referral_invitee',
    requestedCoins: REFERRAL_CONFIG.inviteeRewardCoins,
    ledgerType: 'TASK_REWARD',
    walletTxType: 'TASK_REWARD',
    referenceId: refId,
    idempotencyKey: `ref_invitee_${uid}`,
    description: `Invite code ${normalized} redeemed: +${REFERRAL_CONFIG.inviteeRewardCoins.toLocaleString('en-IN')} RIVO Coins`,
    oneClaimPerSourcePerDay: true,
    throwOnCapReached: true,
    nowMs,
  });

  const inviterAward = awardServerFreeCoins({
    uid: inviter.uid,
    source: `referral_inviter_${uid}`,
    requestedCoins: REFERRAL_CONFIG.inviterRewardCoins,
    ledgerType: 'TASK_REWARD',
    walletTxType: 'TASK_REWARD',
    referenceId: refId,
    idempotencyKey: `ref_inviter_${inviter.uid}_${uid}`,
    description: `${user.username} joined with your invite code: +${REFERRAL_CONFIG.inviterRewardCoins.toLocaleString('en-IN')} RIVO Coins`,
    oneClaimPerSourcePerDay: false,
    throwOnCapReached: false,
    nowMs,
  });

  user.referredByUid = inviter.uid;
  user.updatedAt = nowIso;
  inviter.referralCount = inviterTotal + 1;
  inviter.updatedAt = nowIso;
  store.referralDailyCounts[inviter.uid][istDateKey] = todayCount + 1;

  sendOfficialMessage({
    userId: inviter.uid,
    title: 'Friend Invite Reward',
    body: `${user.username} redeemed your invite code! You received ${inviterAward.coinsAwarded.toLocaleString('en-IN')} RIVO Coins.`,
    category: 'SYSTEM',
    referenceId: refId,
  });

  persistStore();

  return {
    inviterUid: inviter.uid,
    inviterName: inviter.username,
    inviteeCoins: inviteeAward.coinsAwarded,
    inviterCoins: inviterAward.coinsAwarded,
    inviteeWallet: inviteeAward.wallet,
    inviterWallet: inviterAward.wallet,
  };
}

export function submitDiscoverContribution(
  uid: string,
  category: string,
  rawMessage: string
): { id: string; category: string; message: string; createdAt: string } {
  const user = store.users[uid];
  if (!user) throw new Error('User not found.');
  const cleanMsg = String(rawMessage || '').trim();
  if (cleanMsg.length < 8 || cleanMsg.length > 800) {
    throw new Error('Please write between 8 and 800 characters.');
  }
  const allowedCategories = ['FEATURE_IDEA', 'BUG_REPORT', 'ROOM_FEEDBACK', 'GIFT_IDEA', 'OTHER'];
  const cleanCategory = allowedCategories.includes(String(category || '').toUpperCase())
    ? String(category).toUpperCase()
    : 'FEATURE_IDEA';

  if (!Array.isArray(store.discoverContributions)) store.discoverContributions = [];
  const lastByUser = store.discoverContributions.find((c) => c.uid === uid);
  if (lastByUser && Date.now() - new Date(lastByUser.createdAt).getTime() < 60_000) {
    throw new Error('Please wait a minute before submitting another idea.');
  }

  const entry = {
    id: `contrib_${crypto.randomBytes(6).toString('hex')}`,
    uid,
    username: user.username,
    category: cleanCategory,
    message: cleanMsg,
    createdAt: new Date().toISOString(),
  };
  store.discoverContributions.unshift(entry);
  if (store.discoverContributions.length > 2000) {
    store.discoverContributions.length = 2000;
  }
  persistStore();
  return {
    id: entry.id,
    category: entry.category,
    message: entry.message,
    createdAt: entry.createdAt,
  };
}

export function recordProfileVisit(targetUid: string, visitor: RivoUserRecord): void {
  if (!targetUid || !visitor || targetUid === visitor.uid) return;
  if (visitor.privacyInvisibleVisitor) return;
  if (!store.profileVisitors) store.profileVisitors = {};
  const list = store.profileVisitors[targetUid] || [];
  const filtered = list.filter((entry) => entry.visitorUid !== visitor.uid);
  filtered.unshift({
    visitorUid: visitor.uid,
    visitorRivoId: visitor.rivoId,
    visitorUsername: visitor.username,
    visitorAvatarUrl: visitor.avatarUrl || '',
    visitorFrameId: getSafeFrameId(visitor),
    visitorVipLevel: getEffectiveVipLevel(visitor),
    visitorCharmLevel: visitor.charmLevel || 1,
    visitorCharmTier: visitor.charmTier || 'STAR',
    visitedAt: new Date().toISOString(),
  });
  store.profileVisitors[targetUid] = filtered.slice(0, 60);
  persistStore();
}

export function saveProfileMediaBackup(assetId: string, mimeType: string, base64: string): void {
  if (!assetId || !base64) return;
  if (!store.profileMediaData || typeof store.profileMediaData !== 'object') {
    store.profileMediaData = {};
  }
  store.profileMediaData[assetId] = {
    mimeType,
    base64,
    updatedAt: new Date().toISOString(),
  };
}

export function getProfileMediaBackup(
  assetId: string
): { mimeType: string; base64: string; updatedAt: string } | null {
  if (!assetId || !store.profileMediaData) return null;
  const entry = store.profileMediaData[assetId];
  if (!entry || !entry.base64 || !entry.mimeType) return null;
  return entry;
}

export function deleteProfileMediaBackup(assetId: string | null | undefined): void {
  if (!assetId || !store.profileMediaData) return;
  if (store.profileMediaData[assetId]) {
    delete store.profileMediaData[assetId];
  }
}

export interface SystemLogEntry {
  id: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  category: 'SYSTEM' | 'VOICE' | 'PAYMENT' | 'AUTH' | 'ADMIN' | 'ROOM' | 'GAME';
  message: string;
  detail?: string;
  createdAt: string;
}

const SYSTEM_LOG_BUFFER: SystemLogEntry[] = [
  {
    id: `syslog_boot_${Date.now()}`,
    level: 'INFO',
    category: 'SYSTEM',
    message: 'RIVO server runtime initialized',
    createdAt: new Date().toISOString(),
  },
];

export function pushSystemLog(params: {
  level?: SystemLogEntry['level'];
  category?: SystemLogEntry['category'];
  message: string;
  detail?: string;
}): SystemLogEntry {
  const entry: SystemLogEntry = {
    id: `syslog_${crypto.randomBytes(5).toString('hex')}`,
    level: params.level || 'INFO',
    category: params.category || 'SYSTEM',
    message: String(params.message || '').slice(0, 240),
    ...(params.detail ? { detail: String(params.detail).slice(0, 400) } : {}),
    createdAt: new Date().toISOString(),
  };
  SYSTEM_LOG_BUFFER.unshift(entry);
  if (SYSTEM_LOG_BUFFER.length > 250) {
    SYSTEM_LOG_BUFFER.length = 250;
  }
  return entry;
}

export function getSystemLogs(limit = 150): SystemLogEntry[] {
  return SYSTEM_LOG_BUFFER.slice(0, Math.max(1, Math.min(250, limit)));
}

export function getNormalizedAppSettings() {
  const cfg = store.appConfig || { welcomeBackInactivityDays: 7 };
  return {
    welcomeBackInactivityDays: Math.max(1, Number(cfg.welcomeBackInactivityDays) || 7),
    maintenanceMode: Boolean(cfg.maintenanceMode),
    maintenanceMessage: String(cfg.maintenanceMessage || '').trim(),
    featureFlags: {
      ...DEFAULT_APP_FEATURE_FLAGS,
      ...(cfg.featureFlags || {}),
    },
  };
}

