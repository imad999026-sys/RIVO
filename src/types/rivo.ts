export type AdminRole =
  | 'SUPER_ADMIN'
  | 'ADMIN'
  | 'FINANCE_ADMIN'
  | 'MODERATOR'
  | 'SUPPORT_STAFF'
  | 'GIFT_MANAGER'
  | 'EVENT_MANAGER';

export type SimpleAppRole = 'user' | 'admin' | 'superAdmin';

export type RoomType = 'NORMAL' | 'ADVANCED';
export type RoomRole = 'OWNER' | 'CO_OWNER' | 'ADMIN' | 'MODERATOR' | 'MEMBER';
export type SeatType = 'OWNER' | 'PARTNER' | 'SPEAKER';
export type CharmTier = 'STAR' | 'CROWN' | 'LEGEND' | 'LEGENDARY';
export type RelationshipType = 'BFF' | 'BRO_SIS' | 'BESTIES' | 'BRO' | 'CONFIDANT' | 'PARTNER';
export type GameType =
  | 'space_traitor'
  | 'ludo_royale'
  | 'carrom_adda'
  | 'pool_8ball'
  | 'chess_duel'
  | 'lucky_fishing'
  | 'kart_smash'
  | 'quiz_battle'
  | 'space_mafia'
  | 'treasure_rush'
  | 'battle_quiz'
  | 'lucky_catch'
  | 'word_royale'
  | 'mystery_escape'
  | 'carrom'
  | 'uno'
  | 'pool'
  | 'spy';
export type GameVisibility = 'PUBLIC' | 'PRIVATE' | 'FRIENDS';
export type UserGender = 'MALE' | 'FEMALE' | 'NON_BINARY' | 'UNDISCLOSED';

export interface RoomLevelThresholdConfig {
  level: number; // 1 to 10
  maxAdmins: number;
  maxCoOwners: number;
  requiredExp: number | null; // Level 1 = 0; Levels 2..10 configurable by Admin (null until configured)
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface RoomMemberRecord {
  uid: string;
  rivoId: string;
  username: string;
  avatarUrl: string;
  vipLevel: number;
  charmTier: CharmTier;
  charmLevel: number; // Charm batch 1..25
  userLevel: number;
  role: RoomRole;
  contributionExp: number;
  joinedAt: string;
}

export interface RoomExpState {
  dailyExpDate: string; // YYYY-MM-DD (UTC)
  dailyCap: number; // 55000
  dailyAwardedExp: number; // Finalized into roomXp via hourly settlement
  dailyTaskContributionExp: number; // Displayed separately from awarded EXP
  pendingHourlyExp: number; // Queued for next hourly calculation
  todayVoiceStayMinutes: number;
  todayVoiceStayExp: number;
  todayGiftExp: number;
  lastExpSettledAt: string | null;
  nextExpSettlementAt: string;
}

export interface RivoUserRecord {
  uid: string;
  rivoId: string;
  email: string;
  emailVerified: boolean;
  googleUserId?: string | null;
  authProvider?: 'google.com';
  linkedLegacyUids?: string[];
  username: string;
  avatarUrl: string;
  avatarAssetId?: string | null;
  coverImageUrl: string;
  coverAssetId?: string | null;
  bio: string;
  signature: string;
  gender: UserGender;
  countryCode: string;
  countryName: string;
  language?: string;
  parentalControlEnabled?: boolean;
  parentalPinHash?: string | null;
  frameId: string;
  chatBubbleId?: string;
  nameColor: string;
  backgroundId: string;
  entranceEffectId: string;
  ownedCosmetics: string[];
  vipLevel: number;
  vipPoints: number;
  vipCoinRemainder?: number;
  vipStartedAt?: string | null;
  vipExpiresAt: string | null;
  vipSubscriptionStatus?: 'ACTIVE' | 'EXPIRED' | 'NONE';
  vipActivePlanId?: string | null;
  charmPoints: number;
  charmReceived?: number; // Canonical alias synced with total real charmPoints received
  charmTier: CharmTier;
  charmLevel: number; // Charm batch 1..25
  guardPoints?: number; // Personal Guard points earned from sending gifts (1 coin spent = 1 Guard point)
  userLevel: number; // Infinite level (1..∞) derived strictly from levelPoints (independent of VIP and Charm)
  levelPoints?: number; // Cumulative level points (1 pt per 100 RIVO Coins spent on non-self gifts + daily task bonus)
  userLevelPoints?: number; // Canonical alias synced with levelPoints
  levelCoinRemainder?: number; // Running remainder (0..99) of RIVO Coins spent on eligible gifts
  dailyTaskLevelPointsByDate?: Record<string, number>; // istDateKey -> daily bonus level points earned (max 10/day)
  followersCount: number;
  followingCount: number;
  giftsReceivedCount: number;
  achievements: string[];
  privacyAllowMessages: boolean;
  privacyShowRelationships: boolean;
  showCpInRooms?: boolean;
  showTagsInRooms?: boolean;
  roomLinkPreference?: 'CP' | 'TAG';
  privacyShowMoments: boolean;
  privacyOnlineVisible: boolean;
  privacyInvisibleVisitor?: boolean;
  privacyPhotoProtection?: boolean;
  /** Default true: when false, user appears as "Anonymous guard" in Guard rankings */
  privacyShowInGuardRankings?: boolean;
  referralCode?: string;
  referredByUid?: string | null;
  referralCount?: number;
  dailyLogin?: {
    streakDay: number;
    cycleStartDateIst?: string | null;
    lastClaimDateIst: string | null;
    claimedDays: number[];
    skippedDays?: number[];
    history?: {
      dateIst: string;
      day: number;
      coins: number;
      bonusLabel: string | null;
      claimedAt: string;
    }[];
  };
  dailyTaskChestsClaimed?: Record<string, string[]>; // istDateKey -> chestIds[]
  taskBonusXp?: number;
  status: 'ACTIVE' | 'SUSPENDED' | 'BANNED';
  isOnline: boolean;
  activeMarriageId?: string | null;
  ownedRingIds?: string[];
  recentRoomIds?: string[];
  followedRoomIds?: string[];
  lastMeaningfulActivityAt?: string | null;
  welcomeBackAcknowledgedAt?: string | null;
  vipTitle?: string | null;
  adminRole: AdminRole | null;
  earnedBatchTimestamps?: Record<string, string>;
  verifiedSpecialBatches?: string[];
  adminAwardedBatches?: Record<string, AdminAwardedBatchMeta>;
  timedAchievementTags?: Record<string, TimedAchievementTagRecord>;
  savedRelationshipTags?: UserSavedRelationshipTag[];
  bffUnlockedSlots?: number;
  bffPurchasedSlots?: number;
  bffExtendedDisplayUnlocked?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TimedAchievementTagRecord {
  tagId: 'richie_rich' | 'vast_wealth' | string;
  batchId: string;
  name: string;
  earnedAt: string;
  expiresAt: string;
  durationDays: number;
  packId: string;
  orderId: string;
  reminderSentForExpiry?: string | null;
  expiredNoticeSentForExpiry?: string | null;
}

export interface UserSavedRelationshipTag {
  id: string;
  tagId: string;
  tagLabel: string;
  customText?: string | null;
  partnerUid: string;
  partnerName: string;
  partnerAvatar: string;
  partnerHidden?: boolean;
  roomId: string;
  roomTitle: string;
  winningBid: number;
  giftCoinsTotal?: number;
  bondPoints?: number;
  giftBondPoints?: number;
  guardBondPoints?: number;
  giftCoinRemainder?: number;
  guardPointsToday?: number;
  guardDateKey?: string;
  tagLevel?: number;
  wonAt: string;
  updatedAt?: string;
}

export interface ProfileVisitorRecord {
  visitorUid: string;
  visitorRivoId: string;
  visitorUsername: string;
  visitorAvatarUrl: string;
  visitorFrameId: string;
  visitorVipLevel: number;
  visitorCharmLevel: number;
  visitorCharmTier: CharmTier;
  visitedAt: string;
}

export interface VipProgressionSummary {
  currentVipLevel: number;
  currentTierName: string;
  vipPoints: number;
  vipCoinRemainder: number;
  coinsPerVipPoint: number;
  coinsToNextPoint: number;
  nextVipLevel: number | null;
  nextLevelRequiredPoints: number | null;
  currentLevelMinPoints: number;
  pointsRemaining: number;
  progressPct: number;
  isMaxLevel: boolean;
}

export interface PublicProfileGiftSummary {
  giftId: string;
  giftName: string;
  category: 'Classic' | 'Luxury' | 'Cosmic' | 'Royal';
  iconKey: string;
  accentColor: string;
  unitPrice: number;
  isCinematic: boolean;
  totalCount: number;
  totalCoins: number;
  lastReceivedAt: string;
  topSenderName: string;
}

export interface PublicUserProfilePayload {
  user: {
    uid: string;
    rivoId: string;
    username: string;
    avatarUrl: string;
    coverImageUrl: string;
    bio: string;
    signature: string;
    gender: UserGender;
    countryCode: string;
    countryName: string;
    frameId: string;
    nameColor: string;
    backgroundId: string;
    entranceEffectId: string;
    vipLevel: number;
    vipPoints: number;
    vipSubscriptionStatus?: 'ACTIVE' | 'EXPIRED' | 'NONE';
    vipExpiresAt?: string | null;
    charmPoints: number;
    charmReceived?: number;
    charmTier: CharmTier;
    charmLevel: number; // Charm batch 1..25
    guardPoints?: number;
    userLevel: number;
    levelPoints?: number;
    userLevelPoints?: number;
    levelCoinRemainder?: number;
    levelProgressPct: number;
    levelCurrentPoints?: number;
    levelNextThreshold: number;
    /** Legacy alias kept synced with levelCurrentPoints */
    levelCurrentExp: number;
    followersCount: number;
    followingCount: number;
    giftsReceivedCount: number;
    giftsGivenCount?: number;
    friendsCount?: number;
    locationLabel?: string;
    achievements: string[];
    savedRelationshipTags?: UserSavedRelationshipTag[];
    bffUnlockedSlots?: number;
    bffExtendedDisplayUnlocked?: boolean;
    totalOwnedBffTagsCount?: number;
    hiddenBffTagsCount?: number;
    isOnline: boolean;
    createdAt: string;
  };
  isOwnProfile: boolean;
  bffDisplaySummary?: {
    freeDisplaySlots: number;
    totalOwnedTags: number;
    visibleTagsCount: number;
    hiddenTagsCount: number;
    extendedDisplayUnlocked: boolean;
    unlockCostCoins: number;
  };
  stats?: {
    friendsCount: number;
    charmTotal: number;
    giftsReceivedCount: number;
    giftsGivenCount: number;
  };
  topGuards?: {
    uid: string | null;
    entryKey?: string;
    rank?: number;
    rivoId: string;
    username: string;
    avatarUrl: string;
    frameId: string;
    vipLevel: number;
    nameColor?: string;
    isAnonymous?: boolean;
    guardPoints: number;
    totalCoins: number;
    giftCount: number;
  }[];
  totalGuardsCount?: number;
  totalGuardPointsForProfile?: number;
  ownedRooms?: {
    id: string;
    roomCode: string;
    title: string;
    roomMode?: 'VOICE' | 'VIDEO';
    participantCount: number;
    coverImage: string;
    tags?: string[];
    role?: 'OWNER' | 'ADMIN';
    isLive?: boolean;
  }[];
  privacy: {
    canMessage: boolean;
    canMessageReason: string | null;
    showRelationships: boolean;
    showMoments: boolean;
    isBlockedByMe: boolean;
    hasBlockedMe: boolean;
    photoProtection?: boolean;
  };
  giftWall: {
    totalGiftCount: number;
    totalStarValue: number;
    uniqueGiftTypes: number;
    items: PublicProfileGiftSummary[];
    recentTransactions: {
      id: string;
      giftId: string;
      giftName: string;
      senderId: string;
      senderName: string;
      quantity: number;
      totalCoins: number;
      createdAt: string;
    }[];
  };
  marriageSummary?: ActiveMarriageProfileBadge | null;
  familySummary?: {
    id: string;
    numericId?: string;
    name: string;
    tag?: string;
    customTagLabel?: string | null;
    tagTier?: number;
    iconKey?: string;
    emblemId?: string;
    emblemImageUrl?: string | null;
    level: number;
    memberCount: number;
    tagBg?: string;
    tagBorder?: string;
    tagText?: string;
  } | null;
  proposalEligibility?: ProposalEligibilityStatus | null;
  batches?: ProfileBatchRecord[];
  batchesSummary?: ProfileBatchesSummary;
}

export interface WalletRecord {
  uid: string;
  balance: number;
  totalRecharged: number;
  totalSpent: number;
  updatedAt: string;
}

export interface WalletTransaction {
  id: string;
  uid: string;
  type:
    | 'RECHARGE'
    | 'GIFT_DEBIT'
    | 'GIFT_RETURN_REWARD'
    | 'VIP_PURCHASE'
    | 'ADMIN_ADJUSTMENT'
    | 'TASK_REWARD'
    | 'DIVORCE_FEE'
    | 'RING_PURCHASE'
    | 'RING_REFUND'
    | 'FAMILY_CREATION'
    | 'FAMILY_DONATION'
    | 'AUCTION_BID_HOLD'
    | 'AUCTION_BID_REFUND'
    | 'AUCTION_SETTLEMENT'
    | 'FRAME_PURCHASE'
    | 'BUBBLE_PURCHASE'
    | 'ENTRANCE_PURCHASE'
    | 'WALLPAPER_PURCHASE'
    | 'BFF_SLOT_UNLOCK'
    | 'BFF_FORCE_BREAK'
    | 'GAME_ENTRY'
    | 'GAME_PRIZE'
    | 'GAME_FREE_WIN'
    | 'GAME_MISSION_REWARD'
    | 'GAME_STREAK_BONUS'
    | 'GAME_REFUND'
    | 'KART_GARAGE_PURCHASE'
    | 'LEGACY_MERGE';
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  idempotencyKey: string;
  referenceId: string;
  description: string;
  createdAt: string;
}

export interface CoinPackage {
  id: string;
  name: string;
  coins: number;
  bonusCoins: number;
  amountInr: number;
  tag?: string;
}

export interface PaymentMethod {
  id: string;
  name: string;
  upiId: string;
  payeeName: string;
  qrNote: string;
  isActive: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface PaymentRequest {
  id: string;
  uid: string;
  rivoId: string;
  username: string;
  packageId: string;
  coins: number;
  amountInr: number;
  utrNumber: string;
  paymentMethodId: string;
  proofNote: string;
  verificationMode: 'MANUAL_ADMIN' | 'AUTOMATED_GATEWAY';
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedBy: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export type GiftStoreCategory =
  | 'Gift'
  | 'Community'
  | 'Tags'
  | 'Market'
  | 'Package'
  | 'VIP'
  | 'Special'
  | 'Member';

export type GiftRarityTier = 'COMMON' | 'RARE' | 'EPIC' | 'LEGENDARY' | 'MYTHIC';

export type CommunityGiftStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'CHANGES_REQUESTED'
  | 'TAKEN_DOWN';

export interface CommunityGiftAutoChecks {
  previewMime: string;
  previewWidth: number;
  previewHeight: number;
  previewSizeBytes: number;
  previewCornersTransparent: boolean;
  previewCornerAlphas: [number, number, number, number];
  previewTransparentPct: number;
  animationMime?: string | null;
  animationWidth?: number | null;
  animationHeight?: number | null;
  animationSizeBytes?: number | null;
  animationDurationSec?: number | null;
  animationFps?: number | null;
  animationHasAlphaFormat?: boolean | null;
  animationCornersTransparent?: boolean | null;
  animationTransparentPct?: number | null;
  moderationPassed: boolean;
  moderationSummary: string;
  checkedAt: string;
}

export interface GiftItem {
  id: string;
  giftId?: string;
  name: string;
  description?: string;
  category: 'Classic' | 'Luxury' | 'Cosmic' | 'Royal';
  storeCategory?: GiftStoreCategory;
  rarity?: GiftRarityTier;
  price: number;
  minVipLevel?: number; // 0 = available to all users; 1..15 = VIP-gated gift
  iconKey: string;
  accentColor: string;
  imageUrl?: string | null;
  imageAssetId?: string | null;
  animationUrl?: string | null;
  animationAssetId?: string | null;
  videoAssetId?: string | null;
  animationMimeType?: string | null;
  animationDurationSec?: number | null;
  animationEffectKey?: string | null;
  animationTier?: GiftAnimationTier;
  soundUrl?: string | null;
  soundAssetId?: string | null;
  charmValue?: number; // Editable Receiver Charm per unit (defaults to coin price 1:1 via giftsConfig.ts)
  charmReward?: number; // Alias synced with charmValue for backwards compatibility
  coinRewardEnabled?: boolean;
  coinRewardMin?: number | null;
  coinRewardMax?: number | null;
  rewardProbability?: number | null; // 0..100
  packageRewardKey?: string | null;
  packageRewardProbability?: number | null; // 0..100
  relationshipTagId?: string | null;
  triggersServerBanner?: boolean;
  isActive?: boolean;
  sortOrder?: number;
  isCinematic: boolean;
  status: CommunityGiftStatus;
  approvalStatus?: CommunityGiftStatus;
  rejectionReason?: string | null;
  changesRequestedNote?: string | null;
  reviewNote?: string | null;
  takenDownAt?: string | null;
  takenDownBy?: string | null;
  takenDownReason?: string | null;
  isCommunityGift?: boolean;
  communityCategory?: 'Gift' | null;
  suggestedPrice?: number | null;
  creatorSharePct?: number;
  ownershipConfirmed?: boolean;
  ownershipConfirmedAt?: string | null;
  autoChecks?: CommunityGiftAutoChecks | null;
  reportCount?: number;
  submittedBy: string;
  submittedByName?: string | null;
  submittedByAvatar?: string | null;
  reviewedBy: string | null;
  reviewedByEmail?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export type GiftAnimationTier =
  | 'NORMAL'
  | 'PREMIUM'
  | 'CINEMATIC'
  | 'SMALL_FLOAT'
  | 'MEDIUM_CENTER'
  | 'LARGE_PARTICLES'
  | 'FULLSCREEN_CINEMATIC'
  | 'SERVER_EPIC';

export interface GiftTransaction {
  id: string;
  giftId: string;
  giftName: string;
  giftPrice: number;
  isCinematic: boolean;
  animationTier?: GiftAnimationTier;
  customMessage?: string | null;
  status?: 'COMPLETED' | 'REFUNDED';
  returnRewardId?: string | null;
  packageRewardId?: string | null;
  senderId: string;
  senderName: string;
  receiverId: string;
  receiverName: string;
  roomId: string | null;
  quantity: number;
  totalCoins: number;
  charmAwarded?: number;
  rivoCoinsAwarded?: number;
  vipPointsAwarded?: number;
  idempotencyKey: string;
  createdAt: string;
}

export interface GiftRewardPriceRule {
  id: string;
  label: string;
  minGiftPrice: number;
  maxGiftPrice: number | null; // null = no upper bound
  coinEnabled: boolean;
  coinProbabilityPct: number | null; // 0..100
  minCoins: number | null;
  maxCoins: number | null;
  charmEnabled: boolean;
  charmProbabilityPct: number | null; // 0..100
  minCharm: number | null;
  maxCharm: number | null;
}

export interface GiftReturnRewardAntiFarmingConfig {
  blockSelfGifting: boolean;
  minGiftPriceForReward: number | null;
  maxRewardsPerRecipientPerHour: number | null;
  maxRewardsPerSenderPairPerHour: number | null;
  cooldownSecondsPerPair: number | null;
}

export interface GiftReturnRewardConfig {
  coinRewardsEnabled: boolean;
  charmRewardsEnabled: boolean;
  coinProbabilityPct: number | null; // 0..100, configured by Super Admin
  minCoinReward: number | null;
  maxCoinReward: number | null;
  charmProbabilityPct: number | null; // 0..100, configured by Super Admin
  minCharmReward: number | null;
  maxCharmReward: number | null;
  priceRules: GiftRewardPriceRule[];
  antiFarming: GiftReturnRewardAntiFarmingConfig;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface GiftReturnRewardRecord {
  id: string;
  giftTransactionId: string;
  senderUid: string;
  senderName: string;
  receiverUid: string;
  receiverName: string;
  giftId: string;
  giftName: string;
  giftUnitPrice: number;
  giftTotalCoins: number;
  coinsAwarded: number;
  charmAwarded: number;
  walletTransactionId: string | null;
  charmHistoryId: string | null;
  matchedRuleLabel: string;
  status: 'CREDITED' | 'SKIPPED' | 'REVOKED';
  skipReason?: string | null;
  createdAt: string;
}

export interface CharmProgressionRecord {
  id: string;
  uid: string;
  source: 'GIFT_RECEIVED' | 'GIFT_RETURN_REWARD' | 'ADMIN_ADJUSTMENT';
  referenceId: string;
  deltaCharmPoints: number;
  charmPointsBefore: number;
  charmPointsAfter: number;
  charmTierBefore: CharmTier;
  charmTierAfter: CharmTier;
  charmLevelBefore: number;
  charmLevelAfter: number;
  createdAt: string;
}

export interface VipPointsHistoryRecord {
  id: string;
  uid: string;
  deltaPoints: number;
  source: 'GIFT_SENT' | 'GIFT_REFUND' | 'RECHARGE';
  referenceId: string;
  createdAt: string;
}

export interface RoomExpHistoryRecord {
  id: string;
  roomId: string;
  deltaExp: number;
  source: 'VOICE_STAY' | 'GIFT' | 'SETTLEMENT';
  createdAt: string;
}

export interface UserLevelHistoryRecord {
  id: string;
  uid: string;
  deltaLevels: number;
  deltaExp: number;
  source: 'GIFT' | 'TASK' | 'CHARM' | 'VIP';
  createdAt: string;
}

export interface VipSubscriptionPlan {
  id: 'vip_15d' | 'vip_1m' | 'vip_3m' | 'vip_6m' | 'vip_12m';
  label: string;
  durationDays: number;
  priceInr: number;
  badgeTag?: string;
}

export interface VipPaymentRecord {
  id: string;
  uid: string;
  rivoId: string;
  username: string;
  planId: VipSubscriptionPlan['id'];
  planLabel: string;
  durationDays: number;
  amountInr: number;
  provider: 'RAZORPAY' | 'UPI_QR';
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  utrNumber: string | null;
  paymentMethodId: string | null;
  proofNote: string;
  status: 'PENDING' | 'VERIFIED' | 'REJECTED';
  verifiedBy: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  subscriptionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VipSubscriptionRecord {
  id: string;
  uid: string;
  planId: VipSubscriptionPlan['id'];
  planLabel: string;
  durationDays: number;
  amountInr: number;
  paymentId: string;
  startsAt: string;
  expiresAt: string;
  status: 'ACTIVE' | 'EXPIRED';
  isRenewal: boolean;
  createdAt: string;
}

export interface VipTierConfig {
  level: number;
  name: string;
  minPoints: number;
  /** Deprecated legacy field retained strictly for backwards data compatibility — never displayed as subscription price */
  packagePriceCoins?: number;
  durationDays: number;
  frameId: string;
  badgeLabel: string;
  entranceType: 'NONE' | 'ANIMATED' | 'CINEMATIC';
  privileges: string[];
}

export interface RoomSeat {
  seatIndex: number;
  seatType: SeatType;
  occupantUid: string | null;
  occupantName: string | null;
  occupantNameColor?: string | null;
  occupantAvatar: string | null;
  occupantVipLevel: number;
  occupantUserLevel?: number;
  occupantCharmLevel?: number;
  occupantCharmTier?: CharmTier;
  occupantFrameId: string | null;
  occupantRole?: RoomRole;
  isLocked: boolean;
  isMicMuted: boolean;
  isMicLive: boolean;
  isSpeaking: boolean;
  /** Live gift/charm counter shown underneath each seat */
  seatCharmCount?: number;
  /** Optional VIP level required to sit on a VIP-locked seat */
  vipLockLevel?: number;
  /** True strictly on Fixed Owner Seat (seatIndex === 0) when room owner is absent from the voice room */
  isOwnerAbsent?: boolean;
  /** Real-time presence status for Fixed Owner Seat (seatIndex === 0) */
  ownerPresenceStatus?: 'ONLINE' | 'LEAVE';
}

export interface RoomParticipant {
  uid: string;
  rivoId: string;
  username: string;
  nameColor?: string | null;
  avatarUrl: string;
  vipLevel: number;
  charmTier: CharmTier;
  charmLevel: number; // Charm batch 1..25
  userLevel: number;
  role: RoomRole;
  isMutedByAdmin: boolean;
  joinSequence: number;
  joinedAt: string;
}

export interface RoomMessageGiftMeta {
  senderName: string;
  receiverName: string;
  giftId: string;
  giftName: string;
  giftImageUrl?: string | null;
  giftIconKey?: string | null;
  quantity: number;
  totalCoins: number;
  rivoCoinsAwarded: number;
  charmAwarded: number;
}

export interface RoomMessage {
  id: string;
  roomId: string;
  senderUid: string;
  senderName: string;
  senderNameColor?: string | null;
  senderVipLevel: number;
  senderBubbleId?: string | null;
  type: 'TEXT' | 'ANNOUNCEMENT' | 'SYSTEM' | 'GIFT' | 'EMOTE';
  content: string;
  giftMeta?: RoomMessageGiftMeta | null;
  emoteId?: string | null;
  createdAt: string;
}

export type RoomMode = 'VOICE' | 'VIDEO';

export type EmoteRollResult =
  | { kind: 'DICE'; value: number }
  | { kind: 'COIN'; value: 'HEADS' | 'TAILS' };

export interface RoomEmoteEvent {
  id: string;
  roomId: string;
  uid: string;
  userId?: string;
  username: string;
  avatarUrl: string;
  seatIndex: number | null;
  emoteId: string;
  ts: number;
  result?: EmoteRollResult | null;
  durationMs?: number;
  createdAt: string;
}

export interface RelationshipTagRequestRecord {
  id: string;
  senderUid: string;
  senderName: string;
  senderAvatar: string;
  receiverUid: string;
  receiverName: string;
  receiverAvatar: string;
  tagId: string;
  tagLabel: string;
  giftId: string;
  giftName: string;
  giftImageUrl: string;
  giftCoins: number;
  coinsSpent?: number;
  roomId?: string | null;
  roomTitle?: string | null;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  createdAt: string;
  respondedAt?: string | null;
}

export interface BffBreakRequestRecord {
  id: string;
  tagEntryId?: string | null;
  tagId: string;
  tagLabel: string;
  requesterUid: string;
  requesterName: string;
  requesterAvatar: string;
  partnerUid: string;
  partnerName: string;
  partnerAvatar: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  createdAt: string;
  respondedAt?: string | null;
}

export type RoomBackgroundPreset =
  | 'NEON_NIGHT_LOUNGE'
  | 'LUXURY_PENTHOUSE'
  | 'STARRY_SKY'
  | 'GARDEN'
  | 'COZY_CAFE'
  | 'ROYAL_PURPLE'
  | 'NEON_BLUE_GALAXY'
  | 'BLACK_GOLD_ROYAL';

export interface RoomBackgroundConfig {
  mode: 'PRESET' | 'CUSTOM' | 'SHOP_WALLPAPER';
  preset: RoomBackgroundPreset;
  /** Previous preset saved before applying a timed Shop Wallpaper so expiry reverts cleanly */
  previousPreset?: RoomBackgroundPreset | null;
  shopWallpaperId?: string | null;
  shopWallpaperUrl?: string | null;
  shopWallpaperName?: string | null;
  shopWallpaperExpiresAt?: string | null;
  customAssetId: string | null;
  customAssetUrl: string | null;
  cropPositionX: number; // 0..100 (%)
  cropPositionY: number; // 0..100 (%)
  cropZoom: number; // 1..2.5
  allowLeadershipManageCustom: boolean; // Level 10 Owner explicit delegation for Admins/Co-Owners
  moderationStatus: 'APPROVED' | 'REMOVED';
  updatedByUid: string | null;
  updatedAt: string | null;
}

export interface OwnedShopEntranceRecord {
  entranceId: string;
  kind: 'BANNER' | 'FULL_SCREEN';
  acquiredAt: string;
  expiresAt: string;
  totalPurchases: number;
  expiryNotified?: boolean;
}

export interface OwnedShopWallpaperRecord {
  wallpaperId: string;
  acquiredAt: string;
  expiresAt: string;
  totalPurchases: number;
  expiryNotified?: boolean;
}

export type VoiceRoomCategory = 'Lounge' | 'Music' | 'Friends' | 'Video' | 'Gaming' | 'Dating';

export interface RoomEntranceEvent {
  eventId: string;
  kind: 'OWNER' | 'VIP' | 'SHOP_BANNER' | 'SHOP_FULLSCREEN';
  roomId: string;
  uid: string;
  username: string;
  avatarUrl: string;
  frameId?: string | null;
  nameColor?: string | null;
  vipLevel: number;
  vipTierName: string;
  isFullScreen: boolean;
  /** Set when kind === 'SHOP_BANNER' or 'SHOP_FULLSCREEN' */
  entranceEffectId?: string | null;
  entranceEffectName?: string | null;
  /** True when a full-screen entrance hit the 10-second per-room cooldown and downgraded to banner */
  downgradedFromFullScreen?: boolean;
  createdAt: string;
}

export interface RoomYouTubeQueueItem {
  id: string;
  videoId: string;
  videoUrl?: string;
  title: string;
  thumbnailUrl?: string | null;
  channelName?: string | null;
  durationSec?: number | null;
  durationLabel?: string | null;
  addedByUid: string;
  addedByName: string;
  addedAt: string;
}

export interface RoomYouTubeState {
  videoId: string | null;
  videoUrl?: string | null;
  title: string | null;
  thumbnailUrl?: string | null;
  channelName?: string | null;
  durationSec?: number | null;
  durationLabel?: string | null;
  /** Epoch ms on the server when the current video started playing (playbackPos = serverNow - startedAtServerTime) */
  startedAtServerTime: number | null;
  updatedAt: string;
  updatedByUid: string | null;
  updatedByName: string | null;
  queue: RoomYouTubeQueueItem[];
}

export interface RoomSeatLink {
  pairKey: string; // e.g. "0-1", "2-3", "3-4", "4-5", "6-7", "7-8", "8-9"
  seatIndexA: number;
  seatIndexB: number;
  uidA: string;
  uidB: string;
  kind: 'CP' | 'TAG';
  label: string;
  cpLevel?: number;
  marriageId?: string | null;
  tagId?: string | null;
  tagLevel?: number;
  imageUrl?: string | null;
}

export interface RoomSeatLinkDiagnostic {
  pairKey: string;
  seatA: number; // 1-based seat number
  seatB: number; // 1-based seat number
  uidA: string | null;
  uidB: string | null;
  result: 'LINK_SHOWN' | 'NO_LINK';
  reason:
    | 'ACTIVE_CP'
    | 'ACTIVE_TAG'
    | 'PARTNER_NOT_SEATED'
    | 'HIDDEN_BY_USER'
    | 'NO_RELATIONSHIP'
    | 'NOT_ADJACENT'
    | 'IMAGE_MISSING';
  detail?: string;
}

export interface VoiceRoom {
  id: string;
  roomType: RoomType;
  roomMode?: RoomMode;
  allowEveryoneAddVideo?: boolean;
  tags?: string[];
  youtubeState?: RoomYouTubeState | null;
  isPermanent: boolean;
  permanentRoomId: string | null; // Permanent numeric/formatted ID for ADVANCED rooms
  roomCode: string;
  title: string;
  topic: string;
  category: VoiceRoomCategory;
  region: string;
  coverImage: string;
  coverAssetId?: string | null;
  coverCropX?: number;
  coverCropY?: number;
  coverCropZoom?: number;
  background?: RoomBackgroundConfig;
  ownerUid: string;
  ownerName: string;
  ownerRivoId: string;
  ownerAvatar: string;
  ownerVipLevel: number;
  /** Real-time indicator of whether the room owner is currently connected in this voice room */
  ownerPresent?: boolean;
  seatCapacity: 10 | 16;
  extraSeatsEnabled?: boolean;
  partnerSeatEnabled: boolean;
  isPrivate: boolean;
  hasPassword: boolean;
  textChatEnabled?: boolean;
  imageSharingEnabled?: boolean;
  giftAnimationsEnabled?: boolean;
  micOrderEnabled?: boolean;
  requireHostPresent: boolean;
  micsUnavailable: boolean;
  voiceClosed?: boolean;
  micsUnavailableReason: string | null;
  status: 'OPEN' | 'CLOSED';
  announcement: string;
  roomLevel: number; // Infinite room level (1..∞) for both NORMAL & ADVANCED rooms
  roomXp: number; // Canonical cumulative room level points (kept synced with roomLevelPoints)
  roomLevelPoints?: number; // Cumulative room level points (1 pt per 100 RIVO Coins gifted in room)
  roomLevelCoinRemainder?: number; // Running remainder (0..99) of coins gifted in room
  roleLimits: {
    maxAdmins: number;
    maxCoOwners: number;
  };
  expState: RoomExpState | null; // Only populated for ADVANCED rooms
  permanentMembers: RoomMemberRecord[]; // Saved permanently for ADVANCED rooms
  fanUids: string[];
  contributions: Record<string, number>; // uid -> total verified EXP/contribution
  giftContributions?: Record<string, { coins: number; username: string; avatarUrl: string }>; // uid -> total gift coins sent in room
  seats: RoomSeat[];
  seatLinks?: RoomSeatLink[];
  seatLinkDiagnostics?: RoomSeatLinkDiagnostic[];
  participants: RoomParticipant[];
  messages: RoomMessage[];
  seatInvitations: { targetUid: string; seatIndex: number; invitedBy: string; createdAt: string }[];
  tempBansByUid?: Record<string, { expiresAtMs: number; byUid: string; byName?: string; reason?: string }>;
  nextJoinSequence: number;
  isWeddingRoom?: boolean;
  weddingId?: string | null;
  marriageId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RivoEvent {
  id: string;
  title: string;
  description: string;
  category: 'Tournament' | 'Gifting' | 'Voice Gala' | 'Official';
  startsAt: string;
  endsAt: string;
  isFeatured: boolean;
  rewardSummary: string;
  createdAt: string;
}

export interface ModerationReport {
  id: string;
  reporterUid: string;
  reporterName: string;
  targetType: 'USER' | 'ROOM' | 'MOMENT' | 'COMMUNITY' | 'MESSAGE' | 'GIFT';
  targetId: string;
  reason: string;
  details: string;
  status: 'OPEN' | 'RESOLVED' | 'DISMISSED';
  resolvedBy: string | null;
  createdAt: string;
}

export interface AdminAuditLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export type RankingCategory =
  | 'CHARM'
  | 'VIP'
  | 'GIFT_CONTRIBUTION'
  | 'ROOM'
  | 'USER_LEVEL'
  | 'BFF'
  | 'FAMILY';
export type RankingPeriod = 'TODAY' | 'YESTERDAY' | 'WEEK' | 'MONTH' | 'ALL_TIME';

export interface RankingEntry {
  rank: number;
  entityId: string;
  name: string;
  subtitle: string;
  avatarUrl?: string;
  frameId?: string;
  score: number;
  scoreLabel?: string;
  tierLabel: string;
  vipLevel?: number;
  charmLevel?: number;
  charmTier?: CharmTier;
  userLevel?: number;
  roomType?: RoomType;
  roomLevel?: number;
  // BFF pair fields
  pairKind?: 'CP' | 'TAG';
  tagId?: string;
  relationshipLevel?: number;
  partnerOne?: {
    uid: string;
    name: string;
    avatarUrl?: string;
    frameId?: string;
    vipLevel?: number;
  };
  partnerTwo?: {
    uid: string;
    name: string;
    avatarUrl?: string;
    frameId?: string;
    vipLevel?: number;
  };
  // Family fields
  familyTag?: string;
  memberCount?: number;
}

export interface RankingMyRank {
  rank: number | null;
  rankLabel: string; // e.g. "#12" or "#500+"
  score: number;
  scoreLabel: string;
  entityId: string;
  name: string;
  avatarUrl: string;
  frameId: string;
  vipLevel: number;
}

export interface LevelPointsLedgerRecord {
  id: string;
  uid: string;
  source: 'GIFT_SEND' | 'DAILY_TASK' | 'MIGRATION';
  deltaPoints: number;
  coinsSpent?: number;
  remainderBefore?: number;
  remainderAfter?: number;
  pointsBefore: number;
  pointsAfter: number;
  levelBefore: number;
  levelAfter: number;
  referenceId: string;
  description: string;
  createdAt: string;
}

export interface LevelPointsMigrationLog {
  version: 'v1';
  completedAt: string;
  migratedUsersCount: number;
  entries: {
    uid: string;
    username: string;
    keptLevel: number;
    assignedPoints: number;
  }[];
}

export interface LevelUpEventPayload {
  id: string;
  uid: string;
  username: string;
  previousLevel: number;
  newLevel: number;
  pointsAdded: number;
  totalPoints: number;
  /** Legacy optional fields kept for safe deserialization of older events */
  charmAdded?: number;
  totalCharm?: number;
  createdAt: string;
}

export interface GameEntryModeConfig {
  id?: string;
  entryFeeCoins: number;
  winningPrizeCoins: number;
  enabled: boolean;
  label: string;
}

export interface GamePerTitleRuleConfig {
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

export interface GameConfigState {
  entryModes: GameEntryModeConfig[];
  platformRewardPoolBalance: number;
  minPlayers: number;
  maxPlayers: number;
  voiceChatGlobalEnabled?: boolean;
  gameRules?: Record<string, GamePerTitleRuleConfig>;
  updatedBy: string | null;
  updatedAt: string | null;
}

export type QuizCategoryName =
  | 'General Knowledge'
  | 'Science'
  | 'Mathematics'
  | 'Sports'
  | 'Technology'
  | 'Entertainment';

export type QuizDifficultyTier = 'EASY' | 'MEDIUM' | 'HARD';

export interface AdminQuizQuestionRecord {
  id: string;
  category: QuizCategoryName | string;
  difficulty: QuizDifficultyTier;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  approved: boolean;
  createdBy?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface GameTournamentParticipant {
  uid: string;
  username: string;
  avatarUrl: string;
  score: number;
  joinedAt: string;
}

export interface GameTournamentRecord {
  id: string;
  title: string;
  description: string;
  gameId: string;
  mode: 'FREE' | 'PAID';
  entryFeeCoins: number;
  prizePoolCoins: number;
  maxParticipants: number;
  participants: GameTournamentParticipant[];
  status: 'UPCOMING' | 'LIVE' | 'COMPLETED' | 'CANCELLED';
  startsAt: string;
  endsAt: string;
  winnerUid?: string | null;
  winnerName?: string | null;
  createdBy: string;
  createdAt: string;
}

export interface GameAnnouncementRecord {
  id: string;
  title: string;
  body: string;
  gameId: string; // 'ALL' or PlayTogetherGameId
  severity: 'INFO' | 'EVENT' | 'WARNING';
  active: boolean;
  createdBy: string;
  createdAt: string;
}

export interface GameSuspiciousActivityRecord {
  id: string;
  uid: string;
  username: string;
  gameId: string;
  roomId: string;
  roomCode: string;
  reason: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  details: string;
  reviewed: boolean;
  reviewedBy?: string | null;
  createdAt: string;
}

export interface GameCrashLogRecord {
  id: string;
  uid?: string | null;
  username?: string | null;
  gameId: string;
  roomId?: string | null;
  message: string;
  stack?: string;
  userAgent?: string;
  acknowledged: boolean;
  createdAt: string;
}

export interface GameAssetToggleConfig {
  disabledKartTracks: string[];
  disabledFishingLocations: string[];
  disabledBoardThemes: string[];
  updatedBy?: string | null;
  updatedAt?: string | null;
}

export interface UserPerGameStats {
  matchesPlayed: number;
  wins: number;
  losses: number;
  draws: number;
  elo: number;
  bestScore: number;
  lastPlayedAt: string | null;
}

export interface AnimatedFrameItem {
  id: string;
  name: string;
  imageUrl: string;
  tier: 'SHOP' | 'VIP';
  priceCoins: number;
  durationDays: number;
  accentColor: string;
  glowColor: string;
  animationStyle: 'SHIMMER' | 'PULSE' | 'FLAME' | 'FROST' | 'STARLIGHT' | 'ROYAL';
  description: string;
  minVipLevel?: number;
}

export interface OwnedProfileFrame {
  frameId: string;
  purchasedAt: string;
  expiresAt: string;
  totalPurchases: number;
}

export interface GameMatchRecord {
  id: string;
  gameType: GameType;
  roomCode: string;
  isPrivate: boolean;
  visibility?: GameVisibility;
  entryFeeCoins?: number;
  winningPrizeCoins?: number;
  collectedPotCoins?: number;
  platformPoolContributionCoins?: number;
  players: { uid: string; rivoId?: string; username: string; avatarUrl?: string; score: number; isBot?: boolean }[];
  winnerUid: string | null;
  winnerName: string | null;
  winnerUids?: string[];
  payoutPerWinnerCoins?: number;
  status: 'WAITING' | 'PLAYING' | 'FINISHED' | 'CANCELLED';
  createdAt: string;
  finishedAt: string | null;
}

export interface ActiveRelationshipTag {
  id: string;
  fromUserId: string;
  toUserId: string;
  type: RelationshipType;
  bondPoints: number;
  isPrivate: boolean;
}

export interface DailyTaskItem {
  id: string;
  title: string;
  description: string;
  category: 'DAILY' | 'VOICE' | 'GAMING' | 'SOCIAL';
  cadence: 'DAILY' | 'MILESTONE';
  progress: number;
  target: number;
  unitLabel?: string;
  rewardCoins: number;
  rewardPoints?: number;
  rewardExp: number;
  status: 'IN_PROGRESS' | 'CLAIMABLE' | 'CLAIMED';
  claimedAt: string | null;
  actionHint: 'ROOMS' | 'GAMES' | 'CHATS' | 'DISCOVER' | 'PROFILE' | 'NONE';
}

export interface DailyTaskChestStatus {
  id: string;
  requiredTasks: number;
  label: string;
  vipOnly: boolean;
  rewardCoins: number;
  rewardItemName: string | null;
  rewardItemPreviewUrl?: string | null;
  status: 'LOCKED' | 'VIP_LOCKED' | 'CLAIMABLE' | 'CLAIMED';
}

export interface DailyLoginStatusPayload {
  istDateKey: string;
  cycleStartDateIst?: string;
  streakDay: number; // 1..7 (active day to claim or just claimed)
  claimedDays: number[]; // days already claimed in this 7-day cycle
  skippedDays: number[]; // missed days in this 7-day cycle (never auto-granted)
  canClaimToday: boolean;
  alreadyClaimedToday: boolean;
  streakResetNotice: boolean;
  nextResetAtIstMs: number;
  msUntilReset: number;
  lastClaimDateIst: string | null;
  walletBalance: number;
}

export interface OnlineFriendActivity {
  type: 'VOICE_ROOM' | 'GAMING' | 'ONLINE';
  label: string;
  roomId?: string;
  roomTitle?: string;
  gameType?: GameType;
}

export interface OnlineFriendEntry {
  uid: string;
  rivoId: string;
  username: string;
  avatarUrl: string;
  frameId: string;
  vipLevel: number;
  charmLevel: number;
  charmTier: CharmTier;
  userLevel: number;
  isOnline: boolean;
  activity: OnlineFriendActivity;
}

// ============================================================================
// RIVO MARRIAGE HALL, PROPOSAL, WEDDING, COUPLE HOME & DIVORCE SYSTEM TYPES
// ============================================================================

export type MarriageStatus = 'PENDING_WEDDING' | 'ACTIVE' | 'DIVORCED';
export type ProposalStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
export type WeddingStatus = 'SCHEDULED' | 'LIVE' | 'COMPLETED' | 'CANCELLED';
export type WeddingGuestAccessMode = 'PUBLIC' | 'INVITE_ONLY';
export type DivorceType = 'MUTUAL' | 'UNILATERAL';
export type DivorceStatus = 'PENDING' | 'COMPLETED' | 'REJECTED';

export interface WeddingRingItem {
  ringId: string;
  name: string;
  tier: 'Classic' | 'Royal' | 'Celestial' | 'Imperial' | 'Mythic';
  accentColor: string;
  secondaryColor: string;
  gemStyle: 'SOLITAIRE' | 'HALO' | 'CROWN' | 'HEART' | 'STARLIGHT' | 'IMPERIAL';
  priceCoins: number;
  description: string;
  defaultUnlocked: boolean;
  spriteIndex?: number; // 0..24 index into the 25 real-artwork RIVO PNG rings
}

export interface ServerCoupleBannerPayload {
  id: string;
  marriageId: string;
  weddingId?: string | null;
  kind?: 'PROPOSAL_ACCEPTED' | 'WEDDING_CEREMONY';
  headline?: string;
  subline?: string;
  partnerOneUid: string;
  partnerOneName: string;
  partnerOneAvatar: string;
  partnerTwoUid: string;
  partnerTwoName: string;
  partnerTwoAvatar: string;
  ringId: string;
  ringName: string;
  ring: WeddingRingItem;
  createdAt: string;
}

export interface CoupleBackgroundPreset {
  id: string;
  name: string;
  category: 'ROYAL' | 'ROMANTIC' | 'GALAXY' | 'FLORAL' | 'BLACK_GOLD';
  imageUrl: string;
  description: string;
  enabled: boolean;
}

export interface MarriageConfig {
  minGiftCoinsToPropose: number;
  unilateralDivorceFeeCoins: number;
  coinsPerLovePoint: number;
  guestCoinsPerBlessingPoint: number;
  defaultBackgrounds: CoupleBackgroundPreset[];
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface ProposalEligibilityStatus {
  targetUid: string;
  eligibleGiftCoins: number;
  requiredGiftCoins: number;
  guardPoints?: number;
  guardPointsForTarget?: number;
  requiredGuardPoints?: number;
  hasOwnedRing?: boolean;
  ownedRingCount?: number;
  remainingCoins: number;
  progressPct: number;
  isEligible: boolean;
  canPropose: boolean;
  blockReason: string | null;
}

export interface MarriageProposalRecord {
  proposalId: string;
  senderId: string;
  senderName: string;
  senderRivoId: string;
  senderAvatar: string;
  receiverId: string;
  receiverName: string;
  receiverRivoId: string;
  receiverAvatar: string;
  eligibleGiftValue: number;
  message: string;
  ringId: string;
  status: ProposalStatus;
  createdAt: string;
  respondedAt: string | null;
}

export interface MarriageRecord {
  marriageId: string;
  partnerOneId: string;
  partnerTwoId: string;
  status: MarriageStatus;
  proposalId: string;
  proposalDate: string;
  acceptedAt: string;
  marriedAt: string | null;
  weddingId: string | null;
  weddingDate: string | null; // YYYY-MM-DD
  weddingTime: string | null; // HH:mm
  weddingRoomId: string | null;
  selectedRingId: string;
  ringId?: string;
  backgroundId: string;
  customBackgroundAssetId: string | null;
  customBackgroundUrl: string | null;
  lovePoints: number;
  loveLevel: number;
  blessingPoints: number;
  createdAt: string;
  updatedAt: string;
  divorcedAt: string | null;
}

export interface WeddingGuestSettings {
  accessMode: WeddingGuestAccessMode;
  invitedUids: string[];
  allowGuestGifts: boolean;
}

export interface WeddingRecord {
  weddingId: string;
  marriageId: string;
  roomId: string;
  roomTitle: string;
  partnerOneId: string;
  partnerTwoId: string;
  weddingDate: string; // YYYY-MM-DD
  weddingTime: string; // HH:mm
  scheduledAtIso: string;
  guestSettings: WeddingGuestSettings;
  selectedRingId: string;
  backgroundId: string;
  customBackgroundUrl: string | null;
  invitationNote: string;
  status: WeddingStatus;
  createdAt: string;
  updatedAt: string;
}

export interface DivorceRecord {
  divorceId: string;
  marriageId: string;
  requesterId: string;
  requesterName: string;
  partnerId: string;
  partnerName: string;
  divorceType: DivorceType;
  coinCost: number;
  paymentTransactionId: string | null;
  status: DivorceStatus;
  reason: string;
  requestedAt: string;
  completedAt: string | null;
}

export interface CoupleGiftRecord {
  id: string;
  giftTransactionId: string;
  marriageId: string;
  weddingId: string | null;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  receiverId: string;
  receiverName: string;
  receiverAvatar: string;
  giftId: string;
  giftName: string;
  giftIconKey: string;
  giftCategory: 'Classic' | 'Luxury' | 'Cosmic' | 'Royal';
  accentColor: string;
  coinValue: number;
  lovePointsEarned: number;
  blessingPointsEarned: number;
  isGuestBlessing: boolean;
  createdAt: string;
}

export interface MarriagePartnerSnapshot {
  uid: string;
  rivoId: string;
  username: string;
  avatarUrl: string;
  vipLevel: number;
  charmLevel: number;
  charmTier: CharmTier;
  frameId: string;
  isOnline: boolean;
}

export interface LoveLevelProgress {
  level: number;
  tierTitle: string;
  lovePoints: number;
  currentLevelMinPoints: number;
  nextLevelRequiredPoints: number | null;
  pointsToNextLevel: number;
  progressPct: number;
}

export interface ActiveMarriageProfileBadge {
  marriageId: string;
  status: MarriageStatus;
  marriedAt: string;
  weddingDate: string | null;
  ring: WeddingRingItem;
  partner: MarriagePartnerSnapshot;
  loveLevel: number;
  lovePoints: number;
  blessingPoints: number;
  backgroundUrl: string;
}

export interface WeddingCardSummary {
  wedding: WeddingRecord;
  marriageId: string;
  partnerOne: MarriagePartnerSnapshot;
  partnerTwo: MarriagePartnerSnapshot;
  ring: WeddingRingItem;
  backgroundUrl: string;
  loveLevel: number;
  lovePoints: number;
  blessingPoints: number;
  guestCount: number;
  canEnter: boolean;
  isLiveNow: boolean;
  isToday: boolean;
}

export interface CoupleProfilePayload {
  marriage: MarriageRecord;
  wedding: WeddingRecord | null;
  partnerOne: MarriagePartnerSnapshot;
  partnerTwo: MarriagePartnerSnapshot;
  ring: WeddingRingItem;
  backgroundUrl: string;
  backgroundName: string;
  loveProgress: LoveLevelProgress;
  durationDays: number;
  durationLabel: string;
  recentGifts: CoupleGiftRecord[];
  ownedRings: WeddingRingItem[];
  ringCatalog: WeddingRingItem[];
  defaultBackgrounds: CoupleBackgroundPreset[];
  isViewerPartner: boolean;
  pendingDivorce: DivorceRecord | null;
}

export interface MarriageHallOverview {
  config: MarriageConfig;
  ringCatalog: WeddingRingItem[];
  ownedRingIds: string[];
  myMarriage: CoupleProfilePayload | null;
  incomingProposals: MarriageProposalRecord[];
  outgoingProposals: MarriageProposalRecord[];
  pendingDivorceRequests: DivorceRecord[];
  todaysWeddings: WeddingCardSummary[];
  upcomingWeddings: WeddingCardSummary[];
  pastMarriagesCount: number;
  divorceHistory: DivorceRecord[];
}

export interface GiftNotificationEvent {
  id: string;
  senderUid: string;
  senderName: string;
  senderAvatar: string;
  receiverUid: string;
  receiverName: string;
  giftId: string;
  giftName: string;
  giftImageUrl?: string | null;
  giftSoundUrl?: string | null;
  giftAnimationEffectKey?: string | null;
  giftMinVipLevel?: number;
  giftIconKey: string;
  giftCategory?: string;
  giftPrice: number;
  quantity: number;
  totalCoins: number;
  charmAwarded?: number;
  rivoCoinsAwarded?: number;
  packageRewardName?: string | null;
  packageRewardImageUrl?: string | null;
  animationTier: GiftAnimationTier;
  customMessage?: string | null;
  roomId?: string | null;
  roomTitle?: string | null;
  createdAt: string;
}

export type SupportTicketCategory =
  | 'CANT_SIGN_IN'
  | 'SIGN_UP_PROBLEM'
  | 'PAYMENT_COINS'
  | 'SOMETHING_BROKEN'
  | 'MY_ACCOUNT'
  | 'SOMETHING_ELSE';

export type SupportTicketStatus =
  | 'OPEN'
  | 'IN_PROGRESS'
  | 'WAITING_USER'
  | 'RESOLVED'
  | 'CLOSED';

export interface SupportTicketReply {
  id: string;
  senderUid: string;
  senderName: string;
  senderRole: 'USER' | 'SUPPORT_AGENT';
  message: string;
  attachmentAssetId?: string | null;
  attachmentUrl?: string | null;
  createdAt: string;
}

export interface SupportTicketRecord {
  id: string;
  ticketCode: string; // e.g. SUP-482910
  userUid: string;
  userRivoId: string;
  username: string;
  userEmail: string;
  category: SupportTicketCategory;
  subject: string;
  description: string;
  status: SupportTicketStatus;
  assignedAgentUid: string | null;
  assignedAgentName: string | null;
  attachmentAssetId: string | null;
  attachmentUrl: string | null;
  replies: SupportTicketReply[];
  createdAt: string;
  updatedAt: string;
}

export type ProfileBatchCategory =
  | 'ACHIEVEMENT'
  | 'OFFICIAL_ROLE'
  | 'VIP'
  | 'SPECIAL';

export type ProfileBatchRarity = 'RARE' | 'EPIC' | 'LEGENDARY' | 'MYTHIC' | 'OFFICIAL';

export type ProfileBatchAwardSource =
  | 'ACTIVITY'
  | 'VIP_AUTO'
  | 'OFFICIAL_ROLE'
  | 'ADMIN_AWARDED';

export interface AdminAwardedBatchMeta {
  batchId: string;
  grantedByUid: string;
  grantedByEmail: string;
  grantedByRole: AdminRole;
  grantedAt: string;
  reason: string | null;
}

export interface BatchDefinitionRecord {
  id: string;
  name: string;
  category: ProfileBatchCategory;
  description: string;
  requirementText: string;
  artKey: string;
  rarity: ProfileBatchRarity;
  enabled: boolean;
  isBuiltIn: boolean;
  imageUrl?: string | null;
  accentColor?: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BatchManagementPermissionGrant {
  uid: string;
  canCreate: boolean;
  canEdit: boolean;
  canToggle: boolean;
  canAssign: boolean;
  grantedByUid: string;
  grantedByEmail: string;
  grantedAt: string;
}

export interface EffectiveBatchPermissions {
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canToggle: boolean;
  canAssign: boolean;
  canManagePermissions: boolean;
}

export interface ProfileBatchRecord {
  id: string;
  name: string;
  category: ProfileBatchCategory;
  categoryLabel: string;
  description: string;
  requirementText: string;
  earningDetails: string;
  earned: boolean;
  earnedAt: string | null;
  expiresAt?: string | null;
  durationDays?: number | null;
  awardSource?: ProfileBatchAwardSource | null;
  awardedByEmail?: string | null;
  awardedReason?: string | null;
  progressCurrent: number;
  progressTarget: number;
  progressRemaining: number;
  progressUnit: string;
  remainingText: string;
  artKey: string;
  imageUrl?: string | null;
  rarity: ProfileBatchRarity;
  enabled?: boolean;
  isBuiltIn?: boolean;
}

export interface ProfileBatchesSummary {
  totalEarned: number;
  totalCount: number;
  byCategory: Record<ProfileBatchCategory, { earned: number; total: number }>;
}

export type PackageRewardCategory =
  | 'COSMETIC_FRAME'
  | 'ENTRANCE_AURA'
  | 'CHARM_BOOST'
  | 'CHARM_BOOSTER'
  | 'AVATAR_FRAME'
  | 'ENTRANCE_EFFECT'
  | 'SPECIAL_ITEM'
  | 'COIN_POUCH'
  | 'ROYAL_TOKEN';

export interface PackageInventoryItem {
  id: string;
  uid: string;
  rewardKey: string;
  name: string;
  description: string;
  imageUrl: string;
  category: PackageRewardCategory;
  itemType?: string;
  cosmeticId?: string | null;
  giftId?: string | null;
  giftPriceCoins?: number | null;
  charmValue?: number | null;
  bonusValue?: number;
  quantity: number;
  sourceGiftId?: string;
  sourceGiftName: string;
  sourceGiftTransactionId?: string;
  sourceGiftTxId?: string;
  senderUid?: string;
  senderName?: string;
  sourceSenderUid?: string;
  sourceSenderName?: string;
  receivedAt: string;
  expiresAt: string | null;
  usedAt?: string | null;
  status: 'ACTIVE' | 'USED' | 'EXPIRED';
}

export interface VipNameColorOption {
  id: string;
  label: string;
  minVipLevel: number;
  isMetallic?: boolean;
  cssClass?: string;
  previewClass?: string;
  previewGradient?: string;
  hexFallback?: string;
  description?: string;
}

export type FamilyRoleType = 'OWNER' | 'ADMIN' | 'MEMBER';
export type FamilyJoinModeType = 'OPEN' | 'APPROVAL' | 'CHARM';

export interface FamilyMutedMemberRecord {
  mutedAt: string;
  mutedUntilMs: number | null;
  mutedByUid: string;
  reason?: string;
}

export interface FamilyNewsItem {
  id: string;
  familyId: string;
  type: 'JOIN' | 'LEAVE' | 'LEVEL_UP' | 'DONATION' | 'ACHIEVEMENT' | 'ROLE' | 'SYSTEM';
  title: string;
  body: string;
  actorUid?: string;
  actorName?: string;
  amountCoins?: number;
  createdAt: string;
}

export interface FamilyWorldNewsItem {
  id: string;
  type: 'LEVEL_UP' | 'TOP_RANK' | 'FOUNDED' | 'MILESTONE';
  familyId: string;
  familyName: string;
  familyEmblemId: string;
  familyEmblemImageUrl?: string | null;
  familyLevel: number;
  title: string;
  body: string;
  createdAt: string;
}

export interface FamilyApplicationRecord {
  id: string;
  familyId: string;
  uid: string;
  username: string;
  rivoId: string;
  avatarUrl: string;
  userLevel: number;
  charmPoints: number;
  note?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  reviewedAt?: string;
  reviewedByUid?: string;
}

export interface FamilyChatMessageRecord {
  id: string;
  familyId: string;
  kind: 'TEXT' | 'EMOTE' | 'GIFT' | 'DONATION' | 'SYSTEM';
  senderUid: string;
  senderName: string;
  senderAvatar: string;
  senderRole: FamilyRoleType | 'SYSTEM';
  senderBubbleId?: string | null;
  content: string;
  giftMeta?: {
    giftId: string;
    giftName: string;
    giftImageUrl?: string;
    quantity: number;
    totalCoins: number;
    recipientUid?: string;
    recipientName?: string;
  };
  donationCoins?: number;
  createdAt: string;
}

export interface FamilyReportRecord {
  id: string;
  familyId: string;
  reporterUid: string;
  reporterName: string;
  reason: string;
  details: string;
  createdAt: string;
}

export interface FamilyAuditLogRecord {
  id: string;
  familyId: string;
  actorUid: string;
  actorName: string;
  actorRole: FamilyRoleType;
  action: string;
  targetUid?: string;
  targetName?: string;
  summary: string;
  createdAt: string;
}

export interface RivoFamilyRecord {
  id: string;
  numericId?: string;
  name: string;
  tag: string;
  description: string;
  slogan?: string;
  introduction?: string;
  announcement?: string;
  announcementUpdatedAt?: string | null;
  announcementUpdatedBy?: string | null;
  iconKey?: string;
  emblemId?: string;
  emblemImageUrl?: string | null;
  countryTag?: string;
  joinMode?: FamilyJoinModeType;
  requiredCharm?: number;
  freeJoin?: boolean;
  founderId: string;
  founderName: string;
  ownerUid?: string;
  ownerName?: string;
  ownerAvatar?: string;
  memberIds: string[];
  memberUids?: string[];
  memberCount: number;
  membersCount?: number;
  roles?: Record<string, FamilyRoleType>;
  mutedMembers?: Record<string, FamilyMutedMemberRecord>;
  bannedUids?: string[];
  level: number;
  selectedTagTier?: number | null;
  customTagLabel?: string | null;
  cumulativeActiveness?: number;
  weeklyActiveness?: number;
  dailyActiveness?: number;
  dailyActivenessDateIst?: string;
  weeklyResetKeyIst?: string;
  treasuryBalanceCoins?: number;
  treasuryTotalDonatedCoins?: number;
  weeklyDonationsByUid?: Record<string, number>;
  totalDonationsByUid?: Record<string, number>;
  weeklyContributionByUid?: Record<string, number>;
  totalContributionByUid?: Record<string, number>;
  memberJoinedAt?: Record<string, string>;
  lastNameChangedAt?: string | null;
  voiceRoomId?: string | null;
  dailyTaskCompletions?: Record<string, Record<string, string[]>>;
  dailyChestClaims?: Record<string, Record<string, string[]>>;
  news?: FamilyNewsItem[];
  chatMessages?: FamilyChatMessageRecord[];
  applications?: FamilyApplicationRecord[];
  reports?: FamilyReportRecord[];
  auditLogs?: FamilyAuditLogRecord[];
  creationFeeCoins: number;
  visibility: 'PUBLIC';
  walletTransactionId?: string;
  adminSuspended?: boolean;
  adminSuspensionReason?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface FamilyHubListItem {
  id: string;
  numericId: string;
  name: string;
  emblemId: string;
  emblemImageUrl: string | null;
  level: number;
  memberCount: number;
  memberLimit: number;
  slogan: string;
  countryTag: string;
  joinMode: FamilyJoinModeType;
  requiredCharm: number;
  freeJoin: boolean;
  weeklyActiveness: number;
  cumulativeActiveness: number;
  ownerUid: string;
  ownerName: string;
  ownerAvatar: string;
  isMember: boolean;
  hasPendingApplication: boolean;
  canDirectJoin: boolean;
  tagBg: string;
  tagBorder: string;
  tagText: string;
  tag?: string;
  tagTier?: number;
  customTagLabel?: string | null;
}

export interface FamilyMemberDetailView {
  uid: string;
  rivoId: string;
  username: string;
  avatarUrl: string;
  frameId?: string | null;
  vipLevel: number;
  userLevel: number;
  charmPoints: number;
  role: FamilyRoleType;
  weeklyContribution: number;
  totalContribution: number;
  weeklyDonation: number;
  isOnline: boolean;
  isMuted: boolean;
  mutedUntilMs: number | null;
  joinedAt: string;
}

export interface FamilyDetailResponse {
  family: {
    id: string;
    numericId: string;
    name: string;
    emblemId: string;
    emblemImageUrl: string | null;
    level: number;
    memberCount: number;
    memberLimit: number;
    maxAdmins: number;
    slogan: string;
    introduction: string;
    announcement: string;
    announcementUpdatedAt: string | null;
    announcementUpdatedBy: string | null;
    countryTag: string;
    joinMode: FamilyJoinModeType;
    requiredCharm: number;
    freeJoin: boolean;
    weeklyActiveness: number;
    cumulativeActiveness: number;
    dailyActiveness: number;
    nextLevelActiveness: number | null;
    levelProgressPercent: number;
    activenessToNextLevel: number;
    bannerFrameClass: string;
    bannerFrameName: string;
    perkSummary: string;
    tagBg: string;
    tagBorder: string;
    tagText: string;
    tag?: string;
    tagTier: number;
    selectedTagTier: number | null;
    customTagLabel: string | null;
    treasuryBalanceCoins: number;
    treasuryTotalDonatedCoins: number;
    voiceRoomId: string | null;
    ownerUid: string;
    ownerName: string;
    ownerAvatar: string;
    lastNameChangedAt: string | null;
    canRenameNow: boolean;
    nextRenameAvailableAt: string | null;
    createdAt: string;
  };
  viewer: {
    isMember: boolean;
    role: FamilyRoleType | null;
    hasPendingApplication: boolean;
    pendingApplicationsCount: number;
    leaveCooldownUntilMs: number | null;
    isMuted: boolean;
    isBanned: boolean;
    canManage: boolean;
    canDirectJoin: boolean;
    myWeeklyContribution: number;
    myTotalContribution: number;
  };
  weeklyDonors: {
    uid: string;
    username: string;
    avatarUrl: string;
    amountCoins: number;
  }[];
  topContributors: {
    uid: string;
    username: string;
    avatarUrl: string;
    role: FamilyRoleType;
    weeklyContribution: number;
    totalContribution: number;
  }[];
  tasks: {
    id: string;
    title: string;
    description: string;
    activenessPoints: number;
    memberXp: number;
    goAction: 'CHAT_GIFT' | 'CHAT' | 'VOICE_ROOM' | 'GAMES' | 'DONATE' | 'INVITE';
    completedToday: boolean;
  }[];
  chests: {
    id: string;
    label: string;
    requiredActiveness: number;
    rewardCoins: number;
    unlocked: boolean;
    claimedToday: boolean;
  }[];
  members: FamilyMemberDetailView[];
  familyNews: FamilyNewsItem[];
  worldNews: FamilyWorldNewsItem[];
  applications: FamilyApplicationRecord[];
  bannedUsers: { uid: string; username: string; rivoId: string; avatarUrl: string }[];
  auditLogs: FamilyAuditLogRecord[];
  chatMessages: FamilyChatMessageRecord[];
}

export type RechargePaymentMethod = 'UPI_QR' | 'RAZORPAY' | 'GOOGLE_PLAY';
export type RechargeOrderStatus = 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED';

export interface RechargeOrderRecord {
  orderId: string;
  uid: string;
  rivoId: string;
  username: string;
  packageId: string;
  packageLabel: string;
  coins: number;
  amountInr: number;
  method: RechargePaymentMethod;
  status: RechargeOrderStatus;
  providerOrderId: string;
  providerPaymentId?: string | null;
  failureReason?: string | null;
  vipPointsAwarded?: number;
  idempotencyKey: string;
  expiresAt: string;
  createdAt: string;
  verifiedAt?: string | null;
  updatedAt: string;
}

export type CoinLedgerEntryType =
  | 'PURCHASE_CREDIT'
  | 'GIFT_SENT'
  | 'GIFT_RECEIVED'
  | 'GAME_ENTRY'
  | 'GAME_PRIZE'
  | 'GAME_FREE_WIN'
  | 'GAME_MISSION_REWARD'
  | 'GAME_STREAK_BONUS'
  | 'GAME_REFUND'
  | 'TASK_REWARD'
  | 'BADGE_REWARD'
  | 'ADMIN_ADJUSTMENT'
  | 'LEGACY_MERGE'
  | 'SHOP_PURCHASE'
  | 'RING_REFUND'
  | 'OTHER';

export interface CoinLedgerEntry {
  id: string;
  userId: string;
  amount: number;
  balanceAfter: number;
  type: CoinLedgerEntryType;
  source?: string;
  reference: string;
  description?: string;
  time: string;
}

export type OfficialMessageCategory =
  | 'PAYMENT_SUBMITTED'
  | 'COIN_APPROVED'
  | 'VIP_APPROVED'
  | 'PAYMENT_REJECTED'
  | 'VIP_EXPIRING'
  | 'ACHIEVEMENT'
  | 'SYSTEM';

export interface OfficialMessageRecord {
  id: string;
  userId: string;
  title: string;
  body: string;
  category: OfficialMessageCategory;
  read: boolean;
  referenceId?: string | null;
  createdAt: string;
}

export type PaymentOrderType = 'COIN' | 'VIP';

export type UnifiedOrderStatus =
  | 'PENDING'
  | 'PENDING_VERIFICATION'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXPIRED';

export interface UnifiedPaymentOrder {
  orderId: string;
  orderType: PaymentOrderType;
  uid: string;
  rivoId: string;
  username: string;
  itemId: string;
  itemLabel: string;
  coins: number;
  bonusCoins: number;
  vipPlanId?: VipSubscriptionPlan['id'] | null;
  vipDurationDays?: number | null;
  vipTargetLevel?: number | null;
  amountInr: number;
  paymentMode: 'upi_admin' | 'play_billing';
  status: UnifiedOrderStatus;
  utrNumber: string | null;
  screenshotUrl: string | null;
  proofNote: string;
  reviewedByUid: string | null;
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  vipPointsAwarded?: number;
  achievementUnlocked?: string | null;
  idempotencyKey: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// REAL VOICE (AGORA / LIVEKIT) & ROOM FRIEND INVITE TYPES
// ============================================================================
export type VoiceProviderType = 'agora' | 'livekit';

export type VoiceConnectionState =
  | 'offline'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'not_configured';

export type MicPermissionStatus = 'granted' | 'denied' | 'prompt' | 'unsupported';

export interface VoiceSubscribedUserStats {
  uid: string;
  username: string;
  level: number; // 0..100 normalized real audio level
  speaking: boolean;
  muted: boolean;
}

export interface VoiceDiagnosticsSnapshot {
  provider: VoiceProviderType;
  configured: boolean;
  connectionState: VoiceConnectionState;
  channelId: string | null;
  role: 'publisher' | 'subscriber' | 'none';
  micPermission: MicPermissionStatus;
  isPublishing: boolean;
  isMicMuted: boolean;
  isSpeakerMuted: boolean;
  speakerVolume: number;
  remoteSpeakerLevel: number;
  autoplayBlocked: boolean;
  localAudioLevel: number;
  subscribedUsers: VoiceSubscribedUserStats[];
  lastError: string | null;
  missingEnv?: string[];
  tokenExpiresAtMs: number | null;
}

export interface RoomInviteRecord {
  inviteId: string;
  roomId: string;
  roomCode: string;
  roomTitle: string;
  roomType: RoomType;
  roomMode: RoomMode;
  isLocked: boolean;
  inviterUid: string;
  inviterName: string;
  inviterAvatar: string;
  inviterFrameId: string;
  targetUid: string;
  targetName: string;
  inviteToken: string;
  nonce: string;
  status: 'PENDING' | 'USED' | 'EXPIRED';
  createdAt: string;
  createdAtMs: number;
  expiresAtMs: number;
  usedAt?: string | null;
}

export interface RoomInviteCandidate {
  uid: string;
  rivoId: string;
  username: string;
  avatarUrl: string;
  frameId: string;
  vipLevel: number;
  isOnline: boolean;
  statusLabel: string;
  alreadyInRoom: boolean;
  cooldownRemainingSec: number;
  source: 'FRIEND' | 'RECENT';
}

// ============================================================================
// COLLECTIBLE BADGE SYSTEM (Separate from timed 3d/6d Profile Achievement Tags)
// ============================================================================
export type CollectibleBadgeCategoryType = 'ACHIEVEMENT' | 'GROWTH' | 'GAME' | 'EVENT';

export interface CollectibleBadgeLitTierRecord {
  tier: 1 | 2 | 3;
  litAt: string;
  rewardCoins: number;
}

export interface CollectibleEventBadgeGrant {
  id: string;
  badgeId: string;
  uid: string;
  username?: string;
  rivoId?: string;
  name: string;
  imageUrl?: string | null;
  eventDate: string;
  reason: string;
  points: number;
  grantedAt: string;
  grantedByUid: string;
  grantedByName: string;
}

export interface CollectibleBadgeLightingEvent {
  id: string;
  badgeId: string;
  badgeName: string;
  tier: 1 | 2 | 3;
  isEventBadge?: boolean;
  imageUrl?: string | null;
  iconKey?: string;
  accentHex?: string;
  rewardCoins: number;
  points: number;
  litAt: string;
  message: string;
}

export interface UserCollectibleBadgesState {
  litTiers: Record<string, CollectibleBadgeLitTierRecord[]>;
  voiceActiveDays: string[];
  loginActiveDays: string[];
  momentsPostedCount: number;
  friendsCountSync: number;
  eventBadges: CollectibleEventBadgeGrant[];
  unseenLightingEvents: CollectibleBadgeLightingEvent[];
  lastEvaluatedAt: string | null;
}

export interface CollectibleBadgeTierView {
  tier: 1 | 2 | 3;
  label: 'Bronze' | 'Silver' | 'Gold';
  target: number;
  rewardCoins: number;
  points: number;
  description: string;
  isLit: boolean;
  litAt: string | null;
  assetUrl: string;
}

export interface CollectibleBadgeProgressView {
  id: string;
  name: string;
  category: 'ACHIEVEMENT' | 'GROWTH' | 'GAME';
  section: string;
  unitLabel: string;
  iconKey: string;
  accentHex: string;
  currentValue: number;
  highestLitTier: 0 | 1 | 2 | 3;
  isLit: boolean;
  latestLitAt: string | null;
  nextTier: 1 | 2 | 3 | null;
  nextTarget: number | null;
  remainingToNext: number;
  progressPercent: number;
  earnedPoints: number;
  tiers: [CollectibleBadgeTierView, CollectibleBadgeTierView, CollectibleBadgeTierView];
}

export interface CollectibleBadgePreview {
  id: string;
  name: string;
  tier: 1 | 2 | 3;
  isEventBadge?: boolean;
  iconKey?: string;
  accentHex?: string;
  imageUrl?: string | null;
  litAt: string;
}

export interface CollectibleBadgesMeResponse {
  user: {
    uid: string;
    rivoId: string;
    username: string;
    avatarUrl: string;
    frameId?: string | null;
    vipLevel?: number;
  };
  totalLitBadgesCount: number;
  totalLitTiersCount: number;
  totalBadgePoints: number;
  latestLitBadges: CollectibleBadgePreview[];
  badges: CollectibleBadgeProgressView[];
  eventBadges: CollectibleEventBadgeGrant[];
  unseenLightingEvents: CollectibleBadgeLightingEvent[];
}

export type MomentVisibility = 'ALL' | 'FRIENDS' | 'ONLY_ME';

export interface MomentMediaItem {
  id: string;
  url: string;
  type: 'IMAGE' | 'VIDEO';
  durationSec?: number | null;
}

export interface MomentCommentRecord {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  text: string;
  createdAt: string;
}

export interface MomentRecord {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  authorRivoId: string;
  authorVipLevel: number;
  authorFrameId?: string | null;
  content: string;
  mediaItems: MomentMediaItem[];
  visibility: MomentVisibility;
  hidden: boolean;
  isStory?: boolean;
  likes: string[];
  comments: MomentCommentRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface ChatBubbleGrantLogRecord {
  id: string;
  uid: string;
  username: string;
  rivoId: string;
  bubbleId: string;
  bubbleName: string;
  durationDays: number | null;
  expiresAt: string | null;
  reason: string;
  grantedByUid: string;
  grantedByName: string;
  createdAt: string;
}

export interface GuardPairRecord {
  receiverUid: string;
  senderUid: string;
  /** Cumulative Charm received by receiver from sender's gifts (never decreases) */
  guardPoints: number;
  giftCount: number;
  firstGiftedAt: string;
  lastUpdatedAt: string;
}

export interface GuardLedgerRecord {
  id: string;
  receiverUid: string;
  senderUid: string;
  charmDelta: number;
  guardDelta: number;
  guardPointsBefore: number;
  guardPointsAfter: number;
  giftTxId: string;
  createdAt: string;
}

export interface GuardRankingEntry {
  entryKey: string;
  rank: number;
  /** Null when the guard enabled anonymous ranking mode */
  uid: string | null;
  username: string;
  avatarUrl: string;
  frameId: string;
  vipLevel: number;
  nameColor: string;
  isAnonymous: boolean;
  guardPoints: number;
  giftCount: number;
  lastUpdatedAt: string;
}

export interface GuardPageResponse {
  target: {
    uid: string;
    rivoId: string;
    username: string;
    avatarUrl: string;
    frameId: string;
    vipLevel: number;
    nameColor: string;
  };
  viewer: {
    uid: string;
    username: string;
    avatarUrl: string;
    frameId: string;
    vipLevel: number;
    nameColor: string;
  };
  isOwnPage: boolean;
  myGuardPoints: number;
  myRank: number | null;
  totalGuards: number;
  totalGuardPoints: number;
  topThree: GuardRankingEntry[];
  entries: GuardRankingEntry[];
  offset: number;
  limit: number;
  hasMore: boolean;
  nextOffset: number;
}

export interface BffBondRecord {
  pairKey: string;
  uidA: string;
  uidB: string;
  tagId: string;
  tagLabel: string;
  bondPoints: number;
  giftBondPoints: number;
  guardBondPoints: number;
  giftCoinsTotal: number;
  giftCoinRemainder: number;
  level: number;
  guardDateKey: string;
  guardPointsToday: number;
  guardAccumulatedSec: number;
  guardLastHeartbeatAtMs: number | null;
  guardLastIntervalAwardedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BffBondActivityRecord {
  id: string;
  pairKey: string;
  uidA: string;
  uidB: string;
  source: 'GIFT' | 'GUARD' | 'MIGRATION' | 'REFUND_REVERSAL';
  pointsDelta: number;
  bondPointsAfter: number;
  levelBefore: number;
  levelAfter: number;
  coinsAmount?: number;
  actorUid?: string | null;
  partnerUid?: string | null;
  referenceId: string;
  description: string;
  createdAt: string;
}

export interface BffLevelUpEventPayload {
  id: string;
  pairKey: string;
  tagId: string;
  tagLabel: string;
  partnerUid: string;
  partnerName: string;
  partnerAvatar: string;
  previousLevel: number;
  newLevel: number;
  bondPoints: number;
  pointsDelta: number;
  source: 'GIFT' | 'GUARD';
  createdAt: string;
}
