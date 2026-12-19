import crypto from 'crypto';
import type {
  AdminAuditLog,
  AdminRole,
  BatchDefinitionRecord,
  BatchManagementPermissionGrant,
  EffectiveBatchPermissions,
  ProfileBatchAwardSource,
  ProfileBatchCategory,
  ProfileBatchRarity,
  ProfileBatchRecord,
  ProfileBatchesSummary,
  RivoUserRecord,
} from '../src/types/rivo.ts';
import {
  appendAuditLog,
  computePeriodRankings,
  getAdminRoleForUser,
  getStore,
  persistStore,
} from './store.ts';
import { PACK_ACHIEVEMENT_TAGS } from '../src/config/economyConfig.ts';
import { getActiveMarriageProfileBadge } from './marriageService.ts';

interface BatchComputationContext {
  target: RivoUserRecord;
  verifiedAdminRole: ReturnType<typeof getAdminRoleForUser>;
  totalCoinsGifted: number;
  maxSingleGiftSent: number;
  cinematicGiftsInvolved: number;
  uniqueGiftPartners: number;
  totalGiftsReceivedCount: number;
  walletTotalRecharged: number;
  walletTotalSpent: number;
  walletBalance: number;
  rivoCoinsEarnedFromGifts: number;
  giftReturnRewardsCount: number;
  visitorsCount: number;
  gameMatchesPlayed: number;
  gameMatchesWon: number;
  ownsAdvancedRoom: boolean;
  maxOwnedRoomLevel: number;
  isRoomGuardian: boolean;
  hasActiveMarriage: boolean;
  claimedTasksCount: number;
  wealthRank: number | null;
  charmRank: number | null;
  hasVerifiedEventWin: boolean;
  verifiedSpecialSet: Set<string>;
}

interface BatchBlueprint {
  id: string;
  name: string;
  category: ProfileBatchCategory;
  categoryLabel: string;
  description: string;
  requirementText: string;
  artKey: string;
  rarity: ProfileBatchRarity;
  evaluate: (ctx: BatchComputationContext) => {
    earned: boolean;
    progressCurrent: number;
    progressTarget: number;
    progressUnit: string;
    earningDetails: string;
    expiresAt?: string | null;
    durationDays?: number | null;
  };
}

export const REMOVED_ACHIEVEMENT_TAG_IDS = new Set<string>([
  'charm_star',
  'charm_crown',
  'charm_legend',
  'charm_legendary',
  'guard_bronze',
  'guard_silver',
  'guard_gold',
  'guard_royal',
]);

const VALID_BATCH_CATEGORIES = new Set<ProfileBatchCategory>([
  'ACHIEVEMENT',
  'OFFICIAL_ROLE',
  'VIP',
  'SPECIAL',
]);

const CATEGORY_LABELS: Record<ProfileBatchCategory, string> = {
  ACHIEVEMENT: 'Achievement',
  OFFICIAL_ROLE: 'Official Role',
  VIP: 'VIP',
  SPECIAL: 'Special',
};

const BATCH_CATALOG: BatchBlueprint[] = [
  // =========================================================================
  // 1. ACHIEVEMENT BATCHES (20)
  // =========================================================================
  {
    id: 'ach_shining_king',
    name: 'Shining King',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'Awarded to radiant RIVO stars who rise to User Level 10 or illuminate the community with 25,000+ verified Charm Points.',
    requirementText: 'Reach User Level 10 or earn 25,000 Charm Points',
    artKey: 'shining_king',
    rarity: 'LEGENDARY',
    evaluate: (ctx) => {
      const byLevel = ctx.target.userLevel >= 10;
      const byCharm = ctx.target.charmPoints >= 25_000;
      const earned = byLevel || byCharm;
      const progressCurrent = byLevel
        ? 25_000
        : Math.min(25_000, Math.max(ctx.target.charmPoints, ctx.target.userLevel * 2_500));
      return {
        earned,
        progressCurrent,
        progressTarget: 25_000,
        progressUnit: 'Charm / XP',
        earningDetails: earned
          ? `Unlocked with User Level ${ctx.target.userLevel} and ${ctx.target.charmPoints.toLocaleString()} verified Charm Points.`
          : `Currently User Level ${ctx.target.userLevel} and ${ctx.target.charmPoints.toLocaleString()} / 25,000 Charm Points.`,
      };
    },
  },
  {
    id: 'ach_all_eyes_on',
    name: 'All Eyes On',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'Captivates the RIVO spotlight by drawing 25+ unique profile visitors or building a following of 50+ members.',
    requirementText: 'Reach 25 profile visitors or 50 followers',
    artKey: 'all_eyes_on',
    rarity: 'EPIC',
    evaluate: (ctx) => {
      const earned = ctx.visitorsCount >= 25 || ctx.target.followersCount >= 50;
      const current = Math.max(ctx.visitorsCount, Math.floor(ctx.target.followersCount / 2));
      return {
        earned,
        progressCurrent: Math.min(25, current),
        progressTarget: 25,
        progressUnit: 'visitors',
        earningDetails: earned
          ? `Unlocked with ${ctx.visitorsCount.toLocaleString()} verified profile visitors and ${ctx.target.followersCount.toLocaleString()} followers.`
          : `${ctx.visitorsCount.toLocaleString()} / 25 profile visitors · ${ctx.target.followersCount.toLocaleString()} / 50 followers.`,
      };
    },
  },
  {
    id: 'ach_richie_rich',
    name: 'Richie Rich',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'Exclusive VIP pack achievement tag earned strictly by a verified purchase of the Rs 4,999 Sovereign Hoard pack (active 3 days).',
    requirementText: PACK_ACHIEVEMENT_TAGS.richie_rich.howToEarn,
    artKey: 'richie_rich',
    rarity: 'LEGENDARY',
    evaluate: (ctx) => {
      const nowMs = Date.now();
      const timed = ctx.target.timedAchievementTags?.richie_rich;
      const expMs = timed?.expiresAt ? new Date(timed.expiresAt).getTime() : NaN;
      const earned = Boolean(timed && Number.isFinite(expMs) && expMs > nowMs);
      return {
        earned,
        progressCurrent: earned ? 1 : 0,
        progressTarget: 1,
        progressUnit: 'pack',
        expiresAt: earned && timed ? timed.expiresAt : null,
        durationDays: earned && timed ? timed.durationDays : PACK_ACHIEVEMENT_TAGS.richie_rich.durationDays,
        earningDetails: earned && timed
          ? `Earned from verified Rs 4,999 Sovereign Hoard pack purchase (active ${timed.durationDays} days).`
          : PACK_ACHIEVEMENT_TAGS.richie_rich.howToEarn,
      };
    },
  },
  {
    id: 'ach_vast_wealth',
    name: 'Vast Wealth',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'Imperial pack achievement tag earned strictly by a verified purchase of the Rs 9,999 Emperor\'s Vault pack (active 7 days).',
    requirementText: PACK_ACHIEVEMENT_TAGS.vast_wealth.howToEarn,
    artKey: 'vast_wealth',
    rarity: 'MYTHIC',
    evaluate: (ctx) => {
      const nowMs = Date.now();
      const timed = ctx.target.timedAchievementTags?.vast_wealth;
      const expMs = timed?.expiresAt ? new Date(timed.expiresAt).getTime() : NaN;
      const earned = Boolean(timed && Number.isFinite(expMs) && expMs > nowMs);
      return {
        earned,
        progressCurrent: earned ? 1 : 0,
        progressTarget: 1,
        progressUnit: 'pack',
        expiresAt: earned && timed ? timed.expiresAt : null,
        durationDays: earned && timed ? timed.durationDays : PACK_ACHIEVEMENT_TAGS.vast_wealth.durationDays,
        earningDetails: earned && timed
          ? `Earned from verified Rs 9,999 Emperor's Vault pack purchase (active ${timed.durationDays} days).`
          : PACK_ACHIEVEMENT_TAGS.vast_wealth.howToEarn,
      };
    },
  },
  {
    id: 'ach_shining_shot',
    name: 'Shining Shot',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'Marks a dazzling single-send gesture worth 10,000+ RIVO Coins in a Voice Room or Private Chat.',
    requirementText: 'Send a single gift transaction of 10,000+ RIVO Coins',
    artKey: 'shining_shot',
    rarity: 'RARE',
    evaluate: (ctx) => {
      const earned = ctx.maxSingleGiftSent >= 10_000;
      return {
        earned,
        progressCurrent: Math.min(10_000, ctx.maxSingleGiftSent),
        progressTarget: 10_000,
        progressUnit: 'coins',
        earningDetails: earned
          ? `Unlocked with a single verified gift worth ${ctx.maxSingleGiftSent.toLocaleString()} RIVO Coins.`
          : `Highest single gift sent: ${ctx.maxSingleGiftSent.toLocaleString()} / 10,000 RIVO Coins.`,
      };
    },
  },
  {
    id: 'ach_popular_idol',
    name: 'Popular Idol',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'Celebrates beloved hosts and creators who have received 50+ verified gifts across RIVO rooms and chats.',
    requirementText: 'Receive 50 verified gifts',
    artKey: 'popular_idol',
    rarity: 'EPIC',
    evaluate: (ctx) => {
      const earned = ctx.totalGiftsReceivedCount >= 50;
      return {
        earned,
        progressCurrent: Math.min(50, ctx.totalGiftsReceivedCount),
        progressTarget: 50,
        progressUnit: 'gifts',
        earningDetails: earned
          ? `Unlocked after receiving ${ctx.totalGiftsReceivedCount.toLocaleString()} verified gifts.`
          : `${ctx.totalGiftsReceivedCount.toLocaleString()} / 50 verified gifts received.`,
      };
    },
  },
  {
    id: 'ach_pk_queen',
    name: 'PK Queen',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'Claimed by fierce competitors who achieve 5+ verified match victories in RIVO competitive arena & PLAY Show battles.',
    requirementText: 'Win 5 verified PLAY Show / PK matches',
    artKey: 'pk_queen',
    rarity: 'RARE',
    evaluate: (ctx) => {
      const earned = ctx.gameMatchesWon >= 5;
      return {
        earned,
        progressCurrent: Math.min(5, ctx.gameMatchesWon),
        progressTarget: 5,
        progressUnit: 'wins',
        earningDetails: earned
          ? `Unlocked with ${ctx.gameMatchesWon.toLocaleString()} verified competitive match victories.`
          : `${ctx.gameMatchesWon.toLocaleString()} / 5 verified match wins.`,
      };
    },
  },
  {
    id: 'ach_high_noble',
    name: 'High Noble',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'Signifies aristocratic standing earned automatically upon ascending to VIP Level 5 or higher.',
    requirementText: 'Reach VIP Level 5',
    artKey: 'high_noble',
    rarity: 'EPIC',
    evaluate: (ctx) => {
      const earned = ctx.target.vipLevel >= 5;
      return {
        earned,
        progressCurrent: Math.min(5, ctx.target.vipLevel),
        progressTarget: 5,
        progressUnit: 'VIP Lv',
        earningDetails: earned
          ? `Unlocked at VIP Level ${ctx.target.vipLevel} (${ctx.target.vipPoints.toLocaleString()} VIP points).`
          : `Currently VIP Level ${ctx.target.vipLevel} / 5 required.`,
      };
    },
  },
  {
    id: 'ach_room_prince',
    name: 'Room Prince',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'Honors distinguished Voice Room founders who own a permanent Advanced Room or elevate their room to Level 2+.',
    requirementText: 'Own an Advanced Voice Room or reach Room Level 2',
    artKey: 'room_prince',
    rarity: 'EPIC',
    evaluate: (ctx) => {
      const earned = ctx.ownsAdvancedRoom || ctx.maxOwnedRoomLevel >= 2;
      return {
        earned,
        progressCurrent: earned ? 1 : 0,
        progressTarget: 1,
        progressUnit: 'Advanced Room',
        earningDetails: earned
          ? `Unlocked as verified owner of an Advanced Voice Room (Level ${Math.max(1, ctx.maxOwnedRoomLevel)}).`
          : 'Create or level up a permanent Advanced Voice Room to unlock.',
      };
    },
  },
  {
    id: 'ach_destiny_chosen',
    name: 'Destiny Chosen',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'Awarded to recipients who earn verified RIVO Coins from received gifts.',
    requirementText: 'Receive a verified Gift RIVO Coins reward',
    artKey: 'destiny_chosen',
    rarity: 'RARE',
    evaluate: (ctx) => {
      const earned = ctx.giftReturnRewardsCount >= 1;
      return {
        earned,
        progressCurrent: Math.min(1, ctx.giftReturnRewardsCount),
        progressTarget: 1,
        progressUnit: 'reward',
        earningDetails: earned
          ? `Unlocked after receiving ${ctx.giftReturnRewardsCount.toLocaleString()} verified RIVO Coins gift reward(s).`
          : 'Receive gifts that award RIVO Coins to unlock.',
      };
    },
  },
  {
    id: 'ach_pk_legend',
    name: 'PK Legend',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'Forged through relentless arena mastery with 15+ verified competitive victories across RIVO games.',
    requirementText: 'Win 15 verified PLAY Show / PK matches',
    artKey: 'pk_legend',
    rarity: 'EPIC',
    evaluate: (ctx) => {
      const earned = ctx.gameMatchesWon >= 15;
      return {
        earned,
        progressCurrent: Math.min(15, ctx.gameMatchesWon),
        progressTarget: 15,
        progressUnit: 'wins',
        earningDetails: earned
          ? `Unlocked with ${ctx.gameMatchesWon.toLocaleString()} verified competitive victories.`
          : `${ctx.gameMatchesWon.toLocaleString()} / 15 verified match wins.`,
      };
    },
  },
  {
    id: 'ach_fortune_blessed',
    name: 'Fortune Blessed',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'Bestowed upon hosts who earn 5,000+ verified RIVO Coins from received gifts.',
    requirementText: 'Earn 5,000 verified RIVO Coins from received gifts',
    artKey: 'fortune_blessed',
    rarity: 'EPIC',
    evaluate: (ctx) => {
      const coinTotal = Math.max(ctx.rivoCoinsEarnedFromGifts, 0);
      const earned = coinTotal >= 5_000;
      return {
        earned,
        progressCurrent: Math.min(5_000, coinTotal),
        progressTarget: 5_000,
        progressUnit: 'RIVO Coins',
        earningDetails: earned
          ? `Unlocked with ${coinTotal.toLocaleString()} verified RIVO Coins earned from gifts.`
          : `${coinTotal.toLocaleString()} / 5,000 RIVO Coins earned from gifts.`,
      };
    },
  },
  {
    id: 'ach_best_friend',
    name: 'Best Friend',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'Celebrates warm community bonds formed by exchanging gifts with 3+ distinct RIVO members or reaching 5+ mutual followers & following.',
    requirementText: 'Gift 3+ unique members or reach 5 followers & 5 following',
    artKey: 'best_friend',
    rarity: 'RARE',
    evaluate: (ctx) => {
      const byPartners = ctx.uniqueGiftPartners >= 3;
      const byFollows = ctx.target.followersCount >= 5 && ctx.target.followingCount >= 5;
      const earned = byPartners || byFollows;
      return {
        earned,
        progressCurrent: earned ? 3 : Math.min(3, ctx.uniqueGiftPartners),
        progressTarget: 3,
        progressUnit: 'friends',
        earningDetails: earned
          ? `Unlocked through verified community connections (${ctx.uniqueGiftPartners} gift partners · ${ctx.target.followersCount} followers).`
          : `${ctx.uniqueGiftPartners} / 3 unique gift partners · ${ctx.target.followersCount} followers / ${ctx.target.followingCount} following.`,
      };
    },
  },
  {
    id: 'ach_gold_king',
    name: 'Gold King',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'A royal treasury crest unlocked after recharging 500,000+ lifetime RIVO Coins.',
    requirementText: 'Recharge 500,000 lifetime RIVO Coins',
    artKey: 'gold_king',
    rarity: 'MYTHIC',
    evaluate: (ctx) => {
      const earned = ctx.walletTotalRecharged >= 500_000;
      const pctCoins = earned ? 500_000 : Math.min(500_000, ctx.walletTotalRecharged);
      return {
        earned,
        progressCurrent: pctCoins,
        progressTarget: 500_000,
        progressUnit: 'RIVO Coins',
        earningDetails: earned
          ? `Unlocked Gold King crest (${ctx.walletTotalRecharged.toLocaleString('en-IN')} RIVO Coins recharged).`
          : `${ctx.walletTotalRecharged.toLocaleString('en-IN')} / 500,000 RIVO Coins recharged.`,
      };
    },
  },
  {
    id: 'ach_dream_weaver',
    name: 'Dream Weaver',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'Unlocked when you send or receive a grand full-screen Cinematic gift (15,000+ RIVO Coins such as Dream Castle or higher).',
    requirementText: 'Send or receive a 15,000+ coin Cinematic gift',
    artKey: 'dream_weaver',
    rarity: 'LEGENDARY',
    evaluate: (ctx) => {
      const earned = ctx.cinematicGiftsInvolved >= 1;
      return {
        earned,
        progressCurrent: Math.min(1, ctx.cinematicGiftsInvolved),
        progressTarget: 1,
        progressUnit: 'cinematic gift',
        earningDetails: earned
          ? `Unlocked via ${ctx.cinematicGiftsInvolved.toLocaleString()} verified Cinematic (15,000+ coin) gift event(s).`
          : 'Send or receive any 15,000+ coin Cinematic gift to unlock.',
      };
    },
  },
  {
    id: 'ach_monster_hunter',
    name: 'Monster Hunter',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'Earned by seasoned PLAY Show challengers who complete 10+ verified arena matches across RIVO games.',
    requirementText: 'Complete 10 verified PLAY Show game matches',
    artKey: 'monster_hunter',
    rarity: 'RARE',
    evaluate: (ctx) => {
      const earned = ctx.gameMatchesPlayed >= 10;
      return {
        earned,
        progressCurrent: Math.min(10, ctx.gameMatchesPlayed),
        progressTarget: 10,
        progressUnit: 'matches',
        earningDetails: earned
          ? `Unlocked after completing ${ctx.gameMatchesPlayed.toLocaleString()} verified PLAY Show matches.`
          : `${ctx.gameMatchesPlayed.toLocaleString()} / 10 verified game matches completed.`,
      };
    },
  },
  {
    id: 'ach_magic_couple',
    name: 'Magic Couple',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'An enchanted romantic crest automatically illuminated for members united in an active verified RIVO Marriage.',
    requirementText: 'Have an active verified RIVO Marriage',
    artKey: 'magic_couple',
    rarity: 'LEGENDARY',
    evaluate: (ctx) => {
      const earned = ctx.hasActiveMarriage;
      return {
        earned,
        progressCurrent: earned ? 1 : 0,
        progressTarget: 1,
        progressUnit: 'marriage',
        earningDetails: earned
          ? 'Unlocked through an active verified RIVO Marriage ceremony and shared Couple Home.'
          : 'Unite with a partner in the RIVO Marriage Hall to unlock.',
      };
    },
  },
  {
    id: 'ach_pk_overlord',
    name: 'PK Overlord',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'Commanding battle insignia earned by dominating 30+ verified competitive matches in RIVO.',
    requirementText: 'Win 30 verified PLAY Show / PK matches',
    artKey: 'pk_overlord',
    rarity: 'LEGENDARY',
    evaluate: (ctx) => {
      const earned = ctx.gameMatchesWon >= 30;
      return {
        earned,
        progressCurrent: Math.min(30, ctx.gameMatchesWon),
        progressTarget: 30,
        progressUnit: 'wins',
        earningDetails: earned
          ? `Unlocked with ${ctx.gameMatchesWon.toLocaleString()} verified match victories.`
          : `${ctx.gameMatchesWon.toLocaleString()} / 30 verified match wins.`,
      };
    },
  },
  {
    id: 'ach_pk_sovereign',
    name: 'PK Sovereign',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'The supreme warlord crest reserved for undefeated legends who reach 50+ verified competitive victories.',
    requirementText: 'Win 50 verified PLAY Show / PK matches',
    artKey: 'pk_sovereign',
    rarity: 'MYTHIC',
    evaluate: (ctx) => {
      const earned = ctx.gameMatchesWon >= 50;
      return {
        earned,
        progressCurrent: Math.min(50, ctx.gameMatchesWon),
        progressTarget: 50,
        progressUnit: 'wins',
        earningDetails: earned
          ? `Unlocked with ${ctx.gameMatchesWon.toLocaleString()} verified competitive victories.`
          : `${ctx.gameMatchesWon.toLocaleString()} / 50 verified match wins.`,
      };
    },
  },
  {
    id: 'ach_royal_patron',
    name: 'Royal Patron',
    category: 'ACHIEVEMENT',
    categoryLabel: CATEGORY_LABELS.ACHIEVEMENT,
    description:
      'An imperial benefactor seal awarded for gifting 100,000+ RIVO Coins while holding VIP Level 8 or above.',
    requirementText: 'Send 100,000+ RIVO Coins in gifts & reach VIP 8+',
    artKey: 'royal_patron',
    rarity: 'MYTHIC',
    evaluate: (ctx) => {
      const earned = ctx.totalCoinsGifted >= 100_000 && ctx.target.vipLevel >= 8;
      return {
        earned,
        progressCurrent: Math.min(100_000, ctx.totalCoinsGifted),
        progressTarget: 100_000,
        progressUnit: 'coins',
        earningDetails: earned
          ? `Unlocked at VIP ${ctx.target.vipLevel} with ${ctx.totalCoinsGifted.toLocaleString()} verified RIVO Coins gifted.`
          : `${ctx.totalCoinsGifted.toLocaleString()} / 100,000 coins gifted · VIP ${ctx.target.vipLevel} / 8.`,
      };
    },
  },

  // =========================================================================
  // 2. OFFICIAL ROLE BATCHES (3) — Strictly verified server permissions
  // =========================================================================
  {
    id: 'role_super_admin',
    name: 'Super Admin',
    category: 'OFFICIAL_ROLE',
    categoryLabel: CATEGORY_LABELS.OFFICIAL_ROLE,
    description:
      'Official RIVO Founder & Super Administrator insignia granted exclusively through verified platform governance permissions.',
    requirementText: 'Verified Super Admin account permission',
    artKey: 'super_admin',
    rarity: 'OFFICIAL',
    evaluate: (ctx) => {
      const earned = ctx.verifiedAdminRole === 'SUPER_ADMIN';
      return {
        earned,
        progressCurrent: earned ? 1 : 0,
        progressTarget: 1,
        progressUnit: 'role',
        earningDetails: earned
          ? 'Verified Official RIVO Super Admin permission active on this account.'
          : 'Restricted exclusively to verified RIVO Super Admin accounts.',
      };
    },
  },
  {
    id: 'role_admin',
    name: 'Admin',
    category: 'OFFICIAL_ROLE',
    categoryLabel: CATEGORY_LABELS.OFFICIAL_ROLE,
    description:
      'Official RIVO Operations Administrator seal granted strictly to verified Finance, Gift, or Event Administrators.',
    requirementText: 'Verified Official Admin account permission',
    artKey: 'admin',
    rarity: 'OFFICIAL',
    evaluate: (ctx) => {
      const earned =
        ctx.verifiedAdminRole === 'ADMIN' ||
        ctx.verifiedAdminRole === 'FINANCE_ADMIN' ||
        ctx.verifiedAdminRole === 'GIFT_MANAGER' ||
        ctx.verifiedAdminRole === 'EVENT_MANAGER';
      return {
        earned,
        progressCurrent: earned ? 1 : 0,
        progressTarget: 1,
        progressUnit: 'role',
        earningDetails: earned
          ? `Verified Official RIVO Admin role (${ctx.verifiedAdminRole?.replace('_', ' ')}) active.`
          : 'Restricted exclusively to verified RIVO Admin staff.',
      };
    },
  },
  {
    id: 'role_moderator',
    name: 'Moderator',
    category: 'OFFICIAL_ROLE',
    categoryLabel: CATEGORY_LABELS.OFFICIAL_ROLE,
    description:
      'Official RIVO Community Safety Moderator emblem granted strictly to verified platform moderators.',
    requirementText: 'Verified Official Moderator account permission',
    artKey: 'moderator',
    rarity: 'OFFICIAL',
    evaluate: (ctx) => {
      const earned = ctx.verifiedAdminRole === 'MODERATOR';
      return {
        earned,
        progressCurrent: earned ? 1 : 0,
        progressTarget: 1,
        progressUnit: 'role',
        earningDetails: earned
          ? 'Verified Official RIVO Moderator permission active on this account.'
          : 'Restricted exclusively to verified RIVO Moderators.',
      };
    },
  },

  // =========================================================================
  // 3. VIP BATCHES (4) — Automatically unlocked strictly by VIP level
  // =========================================================================
  {
    id: 'vip_1_5',
    name: 'VIP 1–5',
    category: 'VIP',
    categoryLabel: CATEGORY_LABELS.VIP,
    description:
      'Signature Sapphire VIP crest unlocked automatically when your account reaches VIP Level 1 through VIP 5.',
    requirementText: 'Reach VIP Level 1 or higher',
    artKey: 'vip_1_5',
    rarity: 'RARE',
    evaluate: (ctx) => {
      const earned = ctx.target.vipLevel >= 1;
      return {
        earned,
        progressCurrent: Math.min(5, ctx.target.vipLevel),
        progressTarget: 1,
        progressUnit: 'VIP Lv',
        earningDetails: earned
          ? `Automatically unlocked at VIP Level ${ctx.target.vipLevel} (${ctx.target.vipPoints.toLocaleString()} lifetime VIP pts).`
          : 'Earn VIP points through gifting to unlock VIP 1.',
      };
    },
  },
  {
    id: 'vip_6_10',
    name: 'VIP 6–10',
    category: 'VIP',
    categoryLabel: CATEGORY_LABELS.VIP,
    description:
      'Prestigious Platinum-Violet VIP crest unlocked automatically upon reaching VIP Level 6 through VIP 10.',
    requirementText: 'Reach VIP Level 6 or higher',
    artKey: 'vip_6_10',
    rarity: 'EPIC',
    evaluate: (ctx) => {
      const earned = ctx.target.vipLevel >= 6;
      return {
        earned,
        progressCurrent: Math.min(6, ctx.target.vipLevel),
        progressTarget: 6,
        progressUnit: 'VIP Lv',
        earningDetails: earned
          ? `Automatically unlocked at VIP Level ${ctx.target.vipLevel} (${ctx.target.vipPoints.toLocaleString()} lifetime VIP pts).`
          : `Currently VIP Level ${ctx.target.vipLevel} / VIP 6 required.`,
      };
    },
  },
  {
    id: 'vip_11_14',
    name: 'VIP 11–14',
    category: 'VIP',
    categoryLabel: CATEGORY_LABELS.VIP,
    description:
      'Imperial Gold-Crimson VIP insignia unlocked automatically upon ascending to VIP Level 11 through VIP 14.',
    requirementText: 'Reach VIP Level 11 or higher',
    artKey: 'vip_11_14',
    rarity: 'LEGENDARY',
    evaluate: (ctx) => {
      const earned = ctx.target.vipLevel >= 11;
      return {
        earned,
        progressCurrent: Math.min(11, ctx.target.vipLevel),
        progressTarget: 11,
        progressUnit: 'VIP Lv',
        earningDetails: earned
          ? `Automatically unlocked at VIP Level ${ctx.target.vipLevel} (${ctx.target.vipPoints.toLocaleString()} lifetime VIP pts).`
          : `Currently VIP Level ${ctx.target.vipLevel} / VIP 11 required.`,
      };
    },
  },
  {
    id: 'vip_15',
    name: 'VIP 15',
    category: 'VIP',
    categoryLabel: CATEGORY_LABELS.VIP,
    description:
      'The apex RIVO Legend VIP 15 sovereign crest, automatically conferred at the pinnacle VIP tier.',
    requirementText: 'Reach VIP Level 15 (Maximum VIP)',
    artKey: 'vip_15',
    rarity: 'MYTHIC',
    evaluate: (ctx) => {
      const earned = ctx.target.vipLevel >= 15;
      return {
        earned,
        progressCurrent: Math.min(15, ctx.target.vipLevel),
        progressTarget: 15,
        progressUnit: 'VIP Lv',
        earningDetails: earned
          ? `Automatically unlocked at pinnacle VIP 15 (${ctx.target.vipPoints.toLocaleString()} lifetime VIP pts).`
          : `Currently VIP Level ${ctx.target.vipLevel} / VIP 15 required.`,
      };
    },
  },

  // =========================================================================
  // 4. SPECIAL BATCHES (5) — Strictly verified special achievements
  // =========================================================================
  {
    id: 'spec_top_gifter',
    name: 'Top Gifter',
    category: 'SPECIAL',
    categoryLabel: CATEGORY_LABELS.SPECIAL,
    description:
      'Elite patronage emblem earned by ranking in the Top 3 on the verified Gift Contribution leaderboard or gifting 200,000+ RIVO Coins.',
    requirementText: 'Rank Top 3 in Gift Contributions (with > 0 coins) or gift 200,000+ coins',
    artKey: 'top_gifter',
    rarity: 'MYTHIC',
    evaluate: (ctx) => {
      const byRank = ctx.wealthRank !== null && ctx.wealthRank <= 3 && ctx.totalCoinsGifted > 0;
      const byTotal = ctx.totalCoinsGifted >= 200_000;
      const earned = byRank || byTotal || ctx.verifiedSpecialSet.has('spec_top_gifter');
      return {
        earned,
        progressCurrent: Math.min(200_000, ctx.totalCoinsGifted),
        progressTarget: 200_000,
        progressUnit: 'coins',
        earningDetails: earned
          ? byRank
            ? `Verified #${ctx.wealthRank} on the RIVO Gift Contribution leaderboard (${ctx.totalCoinsGifted.toLocaleString()} coins gifted).`
            : `Unlocked with ${ctx.totalCoinsGifted.toLocaleString()} verified RIVO Coins gifted.`
          : `${ctx.totalCoinsGifted.toLocaleString()} / 200,000 coins gifted · Reach Top 3 on Gift Rankings.`,
      };
    },
  },
  {
    id: 'spec_charm_king',
    name: 'Charm King',
    category: 'SPECIAL',
    categoryLabel: CATEGORY_LABELS.SPECIAL,
    description:
      'Prestigious charisma emblem earned by ranking Top 3 on the verified RIVO Charm leaderboard or reaching Charm Batch 10+.',
    requirementText: 'Rank Top 3 on Charm Rankings (with > 0 charm) or reach Charm Batch 10',
    artKey: 'charm_king',
    rarity: 'MYTHIC',
    evaluate: (ctx) => {
      const byRank = ctx.charmRank !== null && ctx.charmRank <= 3 && ctx.target.charmPoints > 0;
      const byBatch = ctx.target.charmLevel >= 10;
      const earned = byRank || byBatch || ctx.verifiedSpecialSet.has('spec_charm_king');
      return {
        earned,
        progressCurrent: Math.min(10, ctx.target.charmLevel),
        progressTarget: 10,
        progressUnit: 'Charm Batch',
        earningDetails: earned
          ? byRank
            ? `Verified #${ctx.charmRank} on the RIVO Charm leaderboard (${ctx.target.charmPoints.toLocaleString()} Charm Points).`
            : `Unlocked at Charm Batch ${ctx.target.charmLevel} (${ctx.target.charmPoints.toLocaleString()} Charm Points).`
          : `Currently Charm Batch ${ctx.target.charmLevel} / 10 · ${ctx.target.charmPoints.toLocaleString()} Charm Points.`,
      };
    },
  },
  {
    id: 'spec_guard_master',
    name: 'Guard Master',
    category: 'SPECIAL',
    categoryLabel: CATEGORY_LABELS.SPECIAL,
    description:
      'Aegis protector insignia awarded to dedicated guardians who lead an active Advanced Room (500+ Room EXP).',
    requirementText: 'Lead an Advanced Room (500+ EXP)',
    artKey: 'guard_master',
    rarity: 'LEGENDARY',
    evaluate: (ctx) => {
      const earned =
        ctx.isRoomGuardian ||
        ctx.verifiedSpecialSet.has('spec_guard_master');
      return {
        earned,
        progressCurrent: earned ? 1 : 0,
        progressTarget: 1,
        progressUnit: 'guardian room',
        earningDetails: earned
          ? 'Unlocked through verified Advanced Room guardian leadership (500+ Room EXP).'
          : 'Lead an active Advanced Room past 500 Room EXP to unlock.',
      };
    },
  },
  {
    id: 'spec_daily_star',
    name: 'Daily Star',
    category: 'SPECIAL',
    categoryLabel: CATEGORY_LABELS.SPECIAL,
    description:
      'Consistent dedication crest unlocked after completing and claiming 5+ verified Daily or Milestone Tasks on RIVO.',
    requirementText: 'Claim 5 verified Daily or Milestone Tasks',
    artKey: 'daily_star',
    rarity: 'EPIC',
    evaluate: (ctx) => {
      const earned = ctx.claimedTasksCount >= 5 || ctx.verifiedSpecialSet.has('spec_daily_star');
      return {
        earned,
        progressCurrent: Math.min(5, ctx.claimedTasksCount),
        progressTarget: 5,
        progressUnit: 'tasks',
        earningDetails: earned
          ? `Unlocked after claiming ${ctx.claimedTasksCount.toLocaleString()} verified RIVO tasks.`
          : `${ctx.claimedTasksCount.toLocaleString()} / 5 verified tasks claimed.`,
      };
    },
  },
  {
    id: 'spec_event_winner',
    name: 'Event Winner',
    category: 'SPECIAL',
    categoryLabel: CATEGORY_LABELS.SPECIAL,
    description:
      'Championship trophy crest granted exclusively to verified winners of official RIVO tournaments, gifting galas, and seasonal events.',
    requirementText: 'Win an official verified RIVO Event or Tournament',
    artKey: 'event_winner',
    rarity: 'MYTHIC',
    evaluate: (ctx) => {
      const earned = ctx.hasVerifiedEventWin || ctx.verifiedSpecialSet.has('spec_event_winner');
      return {
        earned,
        progressCurrent: earned ? 1 : 0,
        progressTarget: 1,
        progressUnit: 'event win',
        earningDetails: earned
          ? 'Verified official RIVO Event Winner achievement recorded on this account.'
          : 'Win an official RIVO Event or seasonal tournament to unlock.',
      };
    },
  },
];

const BLUEPRINT_MAP = new Map<string, BatchBlueprint>(
  BATCH_CATALOG.map((bp) => [bp.id, bp])
);

const OFFICIAL_ART_KEYS = new Set<string>(BATCH_CATALOG.map((bp) => bp.artKey));

export function getBatchArtworkUrl(artKey: string, customImageUrl?: string | null): string | null {
  if (
    customImageUrl &&
    ((customImageUrl.startsWith('/') && !customImageUrl.startsWith('//')) ||
      customImageUrl.startsWith('https://'))
  ) {
    return customImageUrl;
  }
  if (OFFICIAL_ART_KEYS.has(artKey)) {
    return `/assets/batches/${artKey}.png`;
  }
  return null;
}

export function ensureBatchDefinitionsSeeded(): BatchDefinitionRecord[] {
  const store = getStore();
  if (!Array.isArray(store.batchDefinitions)) {
    store.batchDefinitions = [];
  }
  const existingById = new Map(store.batchDefinitions.map((d) => [d.id, d]));
  const nowIso = new Date().toISOString();
  let changed = false;

  for (const bp of BATCH_CATALOG) {
    const existing = existingById.get(bp.id);
    if (!existing) {
      store.batchDefinitions.push({
        id: bp.id,
        name: bp.name,
        category: bp.category,
        description: bp.description,
        requirementText: bp.requirementText,
        artKey: bp.artKey,
        rarity: bp.rarity,
        enabled: true,
        isBuiltIn: true,
        imageUrl: `/assets/batches/${bp.artKey}.png`,
        createdBy: 'SYSTEM',
        updatedBy: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      changed = true;
    } else {
      if (!existing.imageUrl && OFFICIAL_ART_KEYS.has(existing.artKey)) {
        existing.imageUrl = `/assets/batches/${existing.artKey}.png`;
        changed = true;
      }
      // Keep pack-awarded Richie Rich & Vast Wealth guide copy and artwork synced to economyConfig
      if (bp.id === 'ach_richie_rich' || bp.id === 'ach_vast_wealth') {
        if (existing.requirementText !== bp.requirementText) {
          existing.requirementText = bp.requirementText;
          changed = true;
        }
        if (existing.description !== bp.description) {
          existing.description = bp.description;
          changed = true;
        }
        if (existing.artKey !== bp.artKey) {
          existing.artKey = bp.artKey;
          existing.imageUrl = `/assets/batches/${bp.artKey}.png`;
          changed = true;
        }
      }
    }
  }

  // Deduplicate and permanently strip any removed Charm/Guard tag definitions
  const seenIds = new Set<string>();
  const deduped = store.batchDefinitions.filter((d) => {
    if (
      !d ||
      REMOVED_ACHIEVEMENT_TAG_IDS.has(d.id) ||
      REMOVED_ACHIEVEMENT_TAG_IDS.has(d.artKey) ||
      !VALID_BATCH_CATEGORIES.has(d.category)
    ) {
      changed = true;
      return false;
    }
    if (seenIds.has(d.id)) {
      changed = true;
      return false;
    }
    seenIds.add(d.id);
    return true;
  });
  if (deduped.length !== store.batchDefinitions.length) {
    store.batchDefinitions = deduped;
  }

  if (changed) {
    persistStore();
  }
  return store.batchDefinitions;
}

export function listBatchDefinitions(): BatchDefinitionRecord[] {
  return ensureBatchDefinitionsSeeded().slice();
}

function buildRemainingText(params: {
  earned: boolean;
  category: ProfileBatchCategory;
  progressCurrent: number;
  progressTarget: number;
  progressUnit: string;
  requirementText: string;
}): { progressRemaining: number; remainingText: string } {
  if (params.earned) {
    return {
      progressRemaining: 0,
      remainingText: 'Completed — Batch unlocked',
    };
  }
  const remaining = Math.max(0, Math.round(params.progressTarget - params.progressCurrent));
  if (params.category === 'OFFICIAL_ROLE') {
    return {
      progressRemaining: 1,
      remainingText: 'Requires verified platform staff role assignment',
    };
  }
  if (params.progressTarget <= 1) {
    return {
      progressRemaining: 1,
      remainingText: `Remaining: ${params.requirementText}`,
    };
  }
  return {
    progressRemaining: remaining,
    remainingText: `${remaining.toLocaleString('en-IN')} ${params.progressUnit} remaining to unlock`,
  };
}

export function evaluateUserBatches(targetUid: string): {
  batches: ProfileBatchRecord[];
  summary: ProfileBatchesSummary;
} {
  const store = getStore();
  const definitions = ensureBatchDefinitionsSeeded().filter(
    (d) =>
      d.enabled &&
      !REMOVED_ACHIEVEMENT_TAG_IDS.has(d.id) &&
      !REMOVED_ACHIEVEMENT_TAG_IDS.has(d.artKey) &&
      VALID_BATCH_CATEGORIES.has(d.category)
  );
  const target = store.users[targetUid];
  if (!target) {
    const emptyCounts: Record<ProfileBatchCategory, { earned: number; total: number }> = {
      ACHIEVEMENT: { earned: 0, total: 0 },
      OFFICIAL_ROLE: { earned: 0, total: 0 },
      VIP: { earned: 0, total: 0 },
      SPECIAL: { earned: 0, total: 0 },
    };
    for (const def of definitions) {
      if (emptyCounts[def.category]) {
        emptyCounts[def.category].total += 1;
      }
    }
    return {
      batches: [],
      summary: {
        totalEarned: 0,
        totalCount: definitions.length,
        byCategory: emptyCounts,
      },
    };
  }

  const verifiedAdminRole = getAdminRoleForUser(
    target.uid,
    target.email,
    Boolean(target.emailVerified)
  );

  // Gift activity (strictly non-refunded)
  let totalCoinsGifted = 0;
  let maxSingleGiftSent = 0;
  let cinematicGiftsInvolved = 0;
  let totalGiftsReceivedFromLedger = 0;
  const giftPartners = new Set<string>();

  for (const tx of store.giftTransactions) {
    if (tx.status === 'REFUNDED') continue;
    const isCinematic = tx.giftPrice >= 15_000 || tx.totalCoins >= 15_000;
    if (tx.senderId === target.uid) {
      totalCoinsGifted += tx.totalCoins;
      if (tx.totalCoins > maxSingleGiftSent) maxSingleGiftSent = tx.totalCoins;
      if (tx.receiverId && tx.receiverId !== target.uid) giftPartners.add(tx.receiverId);
      if (isCinematic) cinematicGiftsInvolved += 1;
    }
    if (tx.receiverId === target.uid) {
      totalGiftsReceivedFromLedger += tx.quantity;
      if (tx.senderId && tx.senderId !== target.uid) giftPartners.add(tx.senderId);
      if (isCinematic) cinematicGiftsInvolved += 1;
    }
  }

  const wallet = store.wallets[target.uid];
  const walletTotalRecharged = wallet?.totalRecharged || 0;
  const walletTotalSpent = wallet?.totalSpent || 0;

  // Gift Return Rewards (RIVO Coins)
  let giftReturnRewardsCount = 0;
  let rivoCoinsEarnedFromGifts = 0;
  for (const r of store.giftRewardHistory) {
    if (r.receiverUid === target.uid && r.status === 'CREDITED') {
      giftReturnRewardsCount += 1;
      rivoCoinsEarnedFromGifts += r.coinsAwarded || 0;
    }
  }

  // Visitors
  const visitorsCount = (store.profileVisitors[target.uid] || []).length;

  // Games / PK Matches
  let gameMatchesPlayed = 0;
  let gameMatchesWon = 0;
  for (const match of store.gameMatches) {
    if (match.status !== 'FINISHED') continue;
    const participated = match.players.some((p) => p.uid === target.uid);
    if (participated) {
      gameMatchesPlayed += 1;
      if (match.winnerUid === target.uid) gameMatchesWon += 1;
    }
  }

  // Voice Rooms
  let ownsAdvancedRoom = false;
  let maxOwnedRoomLevel = 0;
  let isRoomGuardian = false;
  for (const room of Object.values(store.rooms)) {
    if (room.ownerUid === target.uid) {
      if (room.roomType === 'ADVANCED') {
        ownsAdvancedRoom = true;
        if (room.roomLevel > maxOwnedRoomLevel) maxOwnedRoomLevel = room.roomLevel;
        if (room.roomXp >= 500) isRoomGuardian = true;
      }
    }
    if (room.roomType === 'ADVANCED' && room.roomXp >= 500) {
      const leader = room.permanentMembers.find(
        (m) =>
          m.uid === target.uid &&
          (m.role === 'OWNER' || m.role === 'CO_OWNER' || m.role === 'ADMIN')
      );
      if (leader) isRoomGuardian = true;
    }
  }

  // Active verified marriage
  const hasActiveMarriage = Boolean(getActiveMarriageProfileBadge(target.uid));

  // Claimed verified tasks
  const claimedTasksCount = Object.keys(store.taskClaims[target.uid] || {}).length;

  // Live leaderboards for Top Gifter & Charm King
  const giftRanking = computePeriodRankings('GIFT_CONTRIBUTION', 'ALL_TIME');
  const charmRanking = computePeriodRankings('CHARM', 'ALL_TIME');
  const wealthEntry = giftRanking.find((e) => e.entityId === target.uid);
  const charmEntry = charmRanking.find((e) => e.entityId === target.uid);

  const adminAwardedMap = target.adminAwardedBatches || {};
  const verifiedSpecialSet = new Set([
    ...(target.verifiedSpecialBatches || []),
    ...Object.keys(adminAwardedMap),
  ]);
  const hasVerifiedEventWin =
    verifiedSpecialSet.has('spec_event_winner') ||
    (target.achievements || []).some((a) => a.toLowerCase().includes('event winner'));

  const ctx: BatchComputationContext = {
    target,
    verifiedAdminRole,
    totalCoinsGifted,
    maxSingleGiftSent,
    cinematicGiftsInvolved,
    uniqueGiftPartners: giftPartners.size,
    totalGiftsReceivedCount: Math.max(target.giftsReceivedCount || 0, totalGiftsReceivedFromLedger),
    walletTotalRecharged,
    walletTotalSpent,
    walletBalance: wallet?.balance || 0,
    rivoCoinsEarnedFromGifts,
    giftReturnRewardsCount,
    visitorsCount,
    gameMatchesPlayed,
    gameMatchesWon,
    ownsAdvancedRoom,
    maxOwnedRoomLevel,
    isRoomGuardian,
    hasActiveMarriage,
    claimedTasksCount,
    wealthRank: wealthEntry ? wealthEntry.rank : null,
    charmRank: charmEntry ? charmEntry.rank : null,
    hasVerifiedEventWin,
    verifiedSpecialSet,
  };

  if (!target.earnedBatchTimestamps) {
    target.earnedBatchTimestamps = {};
  }
  const nowIso = new Date().toISOString();
  let timestampsChanged = false;

  const byCategory: Record<ProfileBatchCategory, { earned: number; total: number }> = {
    ACHIEVEMENT: { earned: 0, total: 0 },
    OFFICIAL_ROLE: { earned: 0, total: 0 },
    VIP: { earned: 0, total: 0 },
    SPECIAL: { earned: 0, total: 0 },
  };

  let totalEarned = 0;

  const batches: ProfileBatchRecord[] = definitions.map((def) => {
    const bp = BLUEPRINT_MAP.get(def.id);
    const adminMeta = adminAwardedMap[def.id] || null;

    let result: {
      earned: boolean;
      progressCurrent: number;
      progressTarget: number;
      progressUnit: string;
      earningDetails: string;
      expiresAt?: string | null;
      durationDays?: number | null;
    };

    if (bp) {
      result = bp.evaluate(ctx);
    } else {
      // Custom Admin-created batch (strictly earned when verified/admin-awarded)
      const isGranted = Boolean(adminMeta) || verifiedSpecialSet.has(def.id);
      result = {
        earned: isGranted,
        progressCurrent: isGranted ? 1 : 0,
        progressTarget: 1,
        progressUnit: 'award',
        earningDetails: isGranted
          ? adminMeta?.reason
            ? `Admin-awarded (${adminMeta.reason}).`
            : 'Officially awarded by RIVO administration.'
          : def.requirementText,
      };
    }

    byCategory[def.category].total += 1;

    let earnedAt: string | null = null;
    let awardSource: ProfileBatchAwardSource | null = null;
    if (result.earned) {
      totalEarned += 1;
      byCategory[def.category].earned += 1;
      if (def.id === 'ach_richie_rich' && target.timedAchievementTags?.richie_rich?.earnedAt) {
        earnedAt = target.timedAchievementTags.richie_rich.earnedAt;
        if (target.earnedBatchTimestamps![def.id] !== earnedAt) {
          target.earnedBatchTimestamps![def.id] = earnedAt;
          timestampsChanged = true;
        }
      } else if (def.id === 'ach_vast_wealth' && target.timedAchievementTags?.vast_wealth?.earnedAt) {
        earnedAt = target.timedAchievementTags.vast_wealth.earnedAt;
        if (target.earnedBatchTimestamps![def.id] !== earnedAt) {
          target.earnedBatchTimestamps![def.id] = earnedAt;
          timestampsChanged = true;
        }
      } else {
        if (!target.earnedBatchTimestamps![def.id]) {
          target.earnedBatchTimestamps![def.id] = adminMeta?.grantedAt || nowIso;
          timestampsChanged = true;
        }
        earnedAt = target.earnedBatchTimestamps![def.id];
      }

      if (def.category === 'OFFICIAL_ROLE') {
        awardSource = 'OFFICIAL_ROLE';
      } else if (def.category === 'VIP') {
        awardSource = 'VIP_AUTO';
      } else if (adminMeta) {
        awardSource = 'ADMIN_AWARDED';
      } else {
        awardSource = 'ACTIVITY';
      }
    } else if (def.category === 'OFFICIAL_ROLE' && target.earnedBatchTimestamps![def.id]) {
      // Strictly revoke timestamp if official permission is no longer active
      delete target.earnedBatchTimestamps![def.id];
      timestampsChanged = true;
    }

    const { progressRemaining, remainingText } = buildRemainingText({
      earned: result.earned,
      category: def.category,
      progressCurrent: result.progressCurrent,
      progressTarget: result.progressTarget,
      progressUnit: result.progressUnit,
      requirementText: def.requirementText,
    });

    return {
      id: def.id,
      name: def.name,
      category: def.category,
      categoryLabel: CATEGORY_LABELS[def.category],
      description: def.description,
      requirementText: def.requirementText,
      earningDetails: result.earningDetails,
      earned: result.earned,
      earnedAt,
      expiresAt: result.expiresAt ?? null,
      durationDays: result.durationDays ?? null,
      awardSource,
      awardedByEmail: adminMeta?.grantedByEmail || null,
      awardedReason: adminMeta?.reason || null,
      progressCurrent: result.progressCurrent,
      progressTarget: result.progressTarget,
      progressRemaining,
      progressUnit: result.progressUnit,
      remainingText,
      artKey: def.artKey,
      imageUrl: getBatchArtworkUrl(def.artKey, def.imageUrl),
      rarity: def.rarity,
      enabled: def.enabled,
      isBuiltIn: def.isBuiltIn,
    };
  });

  if (timestampsChanged) {
    persistStore();
  }

  return {
    batches,
    summary: {
      totalEarned,
      totalCount: batches.length,
      byCategory,
    },
  };
}

// ============================================================================
// STRICT ADMIN BATCH MANAGEMENT RBAC, DELEGATED PERMISSIONS & AUDIT LOGGING
// - Super Admin: Full permission to create, edit, enable, disable, assign & delegate.
// - Admin: ONLY permissions explicitly granted by Super Admin (none by default).
// - Moderator: No batch management by default; only if explicitly authorized by Super Admin.
// - Regular users: Strictly ZERO access.
// - Official Role batches: Strictly mirror verified platform role (never manually assigned).
// - VIP batches: Strictly mirror verified VIP level (never manually assigned).
// - Achievement batches: Earned strictly through verified backend activity conditions.
// ============================================================================
export function getEffectiveBatchPermissions(
  actorUid: string,
  actorRole: AdminRole | null
): EffectiveBatchPermissions {
  if (!actorRole) {
    return {
      canView: false,
      canCreate: false,
      canEdit: false,
      canToggle: false,
      canAssign: false,
      canManagePermissions: false,
    };
  }
  if (actorRole === 'SUPER_ADMIN') {
    return {
      canView: true,
      canCreate: true,
      canEdit: true,
      canToggle: true,
      canAssign: true,
      canManagePermissions: true,
    };
  }
  const store = getStore();
  const grant = store.batchManagementPermissions?.[actorUid];
  if (!grant) {
    return {
      canView: true, // Staff can view overview & see their granted permissions status
      canCreate: false,
      canEdit: false,
      canToggle: false,
      canAssign: false,
      canManagePermissions: false,
    };
  }
  return {
    canView: true,
    canCreate: Boolean(grant.canCreate),
    canEdit: Boolean(grant.canEdit),
    canToggle: Boolean(grant.canToggle),
    canAssign: Boolean(grant.canAssign),
    canManagePermissions: false,
  };
}

export function setBatchPermissionsBySuperAdmin(params: {
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
  targetUid: string;
  canCreate: boolean;
  canEdit: boolean;
  canToggle: boolean;
  canAssign: boolean;
}): BatchManagementPermissionGrant | null {
  if (params.actorRole !== 'SUPER_ADMIN') {
    throw new Error('Only Super Admin can grant or revoke Batch Management permissions.');
  }
  const store = getStore();
  const target = store.users[params.targetUid];
  if (!target) {
    throw new Error('Target staff account not found.');
  }
  const targetRole = getAdminRoleForUser(target.uid, target.email, Boolean(target.emailVerified));
  if (!targetRole || targetRole === 'SUPER_ADMIN') {
    throw new Error('Permissions can only be delegated to Admin or Moderator staff accounts.');
  }

  if (!store.batchManagementPermissions) {
    store.batchManagementPermissions = {};
  }

  const nowIso = new Date().toISOString();
  const anyEnabled = Boolean(
    params.canCreate || params.canEdit || params.canToggle || params.canAssign
  );
  let saved: BatchManagementPermissionGrant | null = null;
  if (!anyEnabled) {
    delete store.batchManagementPermissions[target.uid];
  } else {
    saved = {
      uid: target.uid,
      canCreate: Boolean(params.canCreate),
      canEdit: Boolean(params.canEdit),
      canToggle: Boolean(params.canToggle),
      canAssign: Boolean(params.canAssign),
      grantedByUid: params.actorUid,
      grantedByEmail: params.actorEmail,
      grantedAt: nowIso,
    };
    store.batchManagementPermissions[target.uid] = saved;
  }

  appendAuditLog({
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    action: anyEnabled ? 'BATCH_PERMISSIONS_UPDATED' : 'BATCH_PERMISSIONS_REVOKED',
    targetType: 'BATCH_PERMISSION',
    targetId: target.uid,
    details: {
      targetUid: target.uid,
      targetUsername: target.username,
      targetRole,
      canCreate: Boolean(params.canCreate),
      canEdit: Boolean(params.canEdit),
      canToggle: Boolean(params.canToggle),
      canAssign: Boolean(params.canAssign),
    },
  });

  persistStore();
  return saved;
}

export function createBatchDefinitionByAdmin(params: {
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
  name: string;
  category: ProfileBatchCategory;
  description: string;
  requirementText: string;
  rarity: ProfileBatchRarity;
  accentColor?: string;
}): BatchDefinitionRecord {
  const perms = getEffectiveBatchPermissions(params.actorUid, params.actorRole);
  if (!perms.canCreate) {
    throw new Error('You do not have permission to create batches. Ask Super Admin for access.');
  }

  const name = String(params.name || '').trim().slice(0, 48);
  const description = String(params.description || '').trim().slice(0, 260);
  const requirementText = String(params.requirementText || '').trim().slice(0, 180);
  if (!name || name.length < 2) {
    throw new Error('Batch name must be at least 2 characters.');
  }
  if (!description) {
    throw new Error('Batch description is required.');
  }
  if (!requirementText) {
    throw new Error('Batch requirement description is required.');
  }

  const allowedCategories: ProfileBatchCategory[] = ['SPECIAL', 'ACHIEVEMENT'];
  const category = allowedCategories.includes(params.category) ? params.category : 'SPECIAL';
  if (params.category === 'OFFICIAL_ROLE' || params.category === 'VIP') {
    throw new Error('Official Role and VIP system categories cannot be manually created.');
  }

  const allowedRarities: ProfileBatchRarity[] = ['RARE', 'EPIC', 'LEGENDARY', 'MYTHIC'];
  const rarity = allowedRarities.includes(params.rarity) ? params.rarity : 'EPIC';

  const definitions = ensureBatchDefinitionsSeeded();
  if (definitions.some((d) => d.name.toLowerCase() === name.toLowerCase())) {
    throw new Error(`A batch named "${name}" already exists.`);
  }

  const nowIso = new Date().toISOString();
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  const id = `custom_${slug || 'batch'}_${crypto.randomBytes(3).toString('hex')}`;

  const created: BatchDefinitionRecord = {
    id,
    name,
    category,
    description,
    requirementText,
    artKey: id,
    rarity,
    enabled: true,
    isBuiltIn: false,
    imageUrl: null,
    accentColor:
      typeof params.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(params.accentColor.trim())
        ? params.accentColor.trim()
        : '#A855F7',
    createdBy: params.actorEmail,
    updatedBy: params.actorEmail,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  getStore().batchDefinitions.push(created);

  appendAuditLog({
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    action: 'BATCH_DEFINITION_CREATED',
    targetType: 'BATCH_DEFINITION',
    targetId: created.id,
    details: {
      name: created.name,
      category: created.category,
      rarity: created.rarity,
      requirementText: created.requirementText,
    },
  });

  persistStore();
  return created;
}

export function updateBatchDefinitionByAdmin(params: {
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
  batchId: string;
  name?: string;
  description?: string;
  requirementText?: string;
  rarity?: ProfileBatchRarity;
  enabled?: boolean;
}): BatchDefinitionRecord {
  const perms = getEffectiveBatchPermissions(params.actorUid, params.actorRole);
  const isToggleOnly =
    typeof params.enabled === 'boolean' &&
    params.name === undefined &&
    params.description === undefined &&
    params.requirementText === undefined &&
    params.rarity === undefined;

  if (isToggleOnly) {
    if (!perms.canToggle) {
      throw new Error('You do not have permission to enable or disable batches.');
    }
  } else {
    if (!perms.canEdit) {
      throw new Error('You do not have permission to edit batch definitions.');
    }
    if (typeof params.enabled === 'boolean' && !perms.canToggle) {
      throw new Error('You do not have permission to enable or disable batches.');
    }
  }

  const definitions = ensureBatchDefinitionsSeeded();
  const def = definitions.find((d) => d.id === params.batchId);
  if (!def) {
    throw new Error('Batch definition not found.');
  }

  const changes: Record<string, unknown> = {};
  if (typeof params.name === 'string') {
    const cleaned = params.name.trim().slice(0, 48);
    if (cleaned.length < 2) throw new Error('Batch name must be at least 2 characters.');
    if (cleaned !== def.name) {
      changes.name = { from: def.name, to: cleaned };
      def.name = cleaned;
    }
  }
  if (typeof params.description === 'string') {
    const cleaned = params.description.trim().slice(0, 260);
    if (!cleaned) throw new Error('Batch description cannot be empty.');
    if (cleaned !== def.description) {
      changes.description = { from: def.description, to: cleaned };
      def.description = cleaned;
    }
  }
  if (typeof params.requirementText === 'string') {
    const cleaned = params.requirementText.trim().slice(0, 180);
    if (!cleaned) throw new Error('Requirement text cannot be empty.');
    if (cleaned !== def.requirementText) {
      changes.requirementText = { from: def.requirementText, to: cleaned };
      def.requirementText = cleaned;
    }
  }
  if (params.rarity) {
    const allowed: ProfileBatchRarity[] =
      def.category === 'OFFICIAL_ROLE'
        ? ['OFFICIAL']
        : ['RARE', 'EPIC', 'LEGENDARY', 'MYTHIC'];
    if (allowed.includes(params.rarity) && params.rarity !== def.rarity) {
      changes.rarity = { from: def.rarity, to: params.rarity };
      def.rarity = params.rarity;
    }
  }
  if (typeof params.enabled === 'boolean' && params.enabled !== def.enabled) {
    changes.enabled = { from: def.enabled, to: params.enabled };
    def.enabled = params.enabled;
  }

  def.updatedBy = params.actorEmail;
  def.updatedAt = new Date().toISOString();

  appendAuditLog({
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    action: isToggleOnly
      ? def.enabled
        ? 'BATCH_DEFINITION_ENABLED'
        : 'BATCH_DEFINITION_DISABLED'
      : 'BATCH_DEFINITION_UPDATED',
    targetType: 'BATCH_DEFINITION',
    targetId: def.id,
    details: {
      batchName: def.name,
      changes,
    },
  });

  persistStore();
  return def;
}

export function manageUserBatchByAdmin(params: {
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
  targetUid: string;
  batchId: string;
  action: 'GRANT' | 'REVOKE';
  reason?: string;
}): {
  batches: ProfileBatchRecord[];
  summary: ProfileBatchesSummary;
} {
  const perms = getEffectiveBatchPermissions(params.actorUid, params.actorRole);
  if (!perms.canAssign) {
    throw new Error(
      `Your role (${params.actorRole}) does not have permission to assign or revoke batches. Super Admin must grant explicit Batch Management access.`
    );
  }

  const store = getStore();
  const target = store.users[params.targetUid];
  if (!target) {
    throw new Error('Target user account not found.');
  }

  const definitions = ensureBatchDefinitionsSeeded();
  const def = definitions.find((b) => b.id === params.batchId);
  if (!def) {
    throw new Error('Requested batch does not exist.');
  }
  if (!def.enabled && params.action === 'GRANT') {
    throw new Error(`"${def.name}" is currently disabled. Enable it before assigning.`);
  }
  if (def.category === 'OFFICIAL_ROLE') {
    throw new Error(
      'Official Role batches are bound strictly to verified platform staff roles and cannot be assigned manually.'
    );
  }
  if (def.category === 'VIP') {
    throw new Error(
      'VIP batches unlock automatically based on verified VIP level and cannot be manually assigned.'
    );
  }
  if (def.category === 'ACHIEVEMENT' && def.isBuiltIn) {
    throw new Error(
      'Achievement batches must be earned through verified user activity and cannot be manually assigned.'
    );
  }

  if (!Array.isArray(target.verifiedSpecialBatches)) {
    target.verifiedSpecialBatches = [];
  }
  if (!target.adminAwardedBatches) {
    target.adminAwardedBatches = {};
  }

  const nowIso = new Date().toISOString();
  const cleanReason = String(params.reason || '').trim().slice(0, 200) || null;

  if (params.action === 'GRANT') {
    // Prevent duplicate awards
    const alreadyGranted =
      Boolean(target.adminAwardedBatches[def.id]) ||
      target.verifiedSpecialBatches.includes(def.id);
    if (alreadyGranted) {
      throw new Error(`"${def.name}" is already awarded to ${target.username}. Duplicate awards are blocked.`);
    }

    target.verifiedSpecialBatches.push(def.id);
    target.adminAwardedBatches[def.id] = {
      batchId: def.id,
      grantedByUid: params.actorUid,
      grantedByEmail: params.actorEmail,
      grantedByRole: params.actorRole,
      grantedAt: nowIso,
      reason: cleanReason,
    };
    if (!target.earnedBatchTimestamps) target.earnedBatchTimestamps = {};
    target.earnedBatchTimestamps[def.id] = nowIso;
  } else {
    const wasAdminAwarded =
      Boolean(target.adminAwardedBatches[def.id]) ||
      target.verifiedSpecialBatches.includes(def.id);
    if (!wasAdminAwarded) {
      throw new Error(`"${def.name}" was not manually awarded to ${target.username} and cannot be revoked.`);
    }
    target.verifiedSpecialBatches = target.verifiedSpecialBatches.filter((id) => id !== def.id);
    delete target.adminAwardedBatches[def.id];
    if (target.earnedBatchTimestamps?.[def.id]) {
      delete target.earnedBatchTimestamps[def.id];
    }
  }
  target.updatedAt = nowIso;

  appendAuditLog({
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    action: params.action === 'GRANT' ? 'BATCH_ADMIN_AWARDED' : 'BATCH_ADMIN_REVOKED',
    targetType: 'USER_BATCH',
    targetId: `${target.uid}:${def.id}`,
    details: {
      targetUid: target.uid,
      targetRivoId: target.rivoId,
      targetUsername: target.username,
      batchId: def.id,
      batchName: def.name,
      awardType: 'ADMIN_AWARDED',
      reason: cleanReason,
    },
  });

  persistStore();
  return evaluateUserBatches(target.uid);
}

export function getBatchAuditLogs(limit = 100): AdminAuditLog[] {
  const store = getStore();
  return (store.auditLogs || [])
    .filter(
      (log) =>
        log.targetType === 'USER_BATCH' ||
        log.targetType === 'BATCH_DEFINITION' ||
        log.targetType === 'BATCH_PERMISSION' ||
        log.action.startsWith('BATCH_')
    )
    .slice(0, limit);
}

