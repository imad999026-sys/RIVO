/**
 * RIVO Daily Login (7-Day Streak), Daily Tasks & Progress Chests Configuration
 *
 * ALL coin amounts, eligible free gifts (50–100 coins / 10–20 charm), and caps are read
 * directly from `RIVO_ECONOMY_CONFIG` in `src/config/economyConfig.ts` (single source of truth).
 * All timers and daily resets are strictly anchored to IST (UTC+05:30) 00:00:00.
 */

import type { RankingPeriod } from '../types/rivo';
import {
  RIVO_ECONOMY_CONFIG,
  getEligibleFreeGiftById,
} from './economyConfig';
import { LEVEL_SYSTEM_CONFIG } from './levelConfig';

export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const ONE_DAY_MS = DAY_MS;

/** Returns YYYY-MM-DD in Asia/Kolkata (IST, UTC+05:30). */
export function getIstDateKey(nowMs: number = Date.now()): string {
  const ist = new Date(nowMs + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Returns yesterday's YYYY-MM-DD in IST. */
export function getPreviousIstDateKey(nowMs: number = Date.now()): string {
  return getIstDateKey(nowMs - DAY_MS);
}

/** Returns UTC epoch ms for the start (00:00:00 IST) of the current IST day. */
export function getIstDayStartMs(nowMs: number = Date.now()): number {
  const shifted = nowMs + IST_OFFSET_MS;
  const startOfShiftedDay = Math.floor(shifted / DAY_MS) * DAY_MS;
  return startOfShiftedDay - IST_OFFSET_MS;
}

/** Returns milliseconds remaining until next 00:00:00 IST reset. */
export function getMsUntilNextIstMidnight(nowMs: number = Date.now()): number {
  const nextMidnightMs = getIstDayStartMs(nowMs) + DAY_MS;
  return Math.max(0, nextMidnightMs - nowMs);
}

export function formatCountdownHms(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Returns IST-anchored period bounds (`startMs`, `endMs`) for TODAY / WEEK / MONTH / ALL_TIME.
 */
export function getIstPeriodBoundsMs(
  period: RankingPeriod,
  nowMs: number = Date.now()
): { startMs: number; endMs: number } {
  if (period === 'ALL_TIME') {
    return { startMs: 0, endMs: nowMs + DAY_MS };
  }
  const dayStart = getIstDayStartMs(nowMs);
  if (period === 'TODAY') {
    return { startMs: dayStart, endMs: dayStart + DAY_MS };
  }
  if (period === 'YESTERDAY') {
    return { startMs: dayStart - DAY_MS, endMs: dayStart };
  }
  if (period === 'WEEK') {
    const ist = new Date(nowMs + IST_OFFSET_MS);
    const utcDay = ist.getUTCDay(); // 0=Sun..6=Sat
    const daysSinceMonday = (utcDay + 6) % 7;
    const weekStart = dayStart - daysSinceMonday * DAY_MS;
    return { startMs: weekStart, endMs: weekStart + 7 * DAY_MS };
  }
  // MONTH
  const ist = new Date(nowMs + IST_OFFSET_MS);
  const monthStartUtcShifted = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1);
  const nextMonthStartUtcShifted = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 1, 1);
  return {
    startMs: monthStartUtcShifted - IST_OFFSET_MS,
    endMs: nextMonthStartUtcShifted - IST_OFFSET_MS,
  };
}

// ============================================================================
// DAY 1 COSMETIC PICKER OPTIONS (1-Day Cosmetics)
// ============================================================================
export interface Day1BonusChoice {
  id: 'frame' | 'entrance';
  kind: 'FRAME' | 'ENTRANCE';
  itemId: string;
  label: string;
  subtitle: string;
  durationDays: number;
  previewImageUrl: string;
}

export const DAY1_BONUS_CHOICES: Day1BonusChoice[] = [
  {
    id: 'frame',
    kind: 'FRAME',
    itemId: 'frame_ocean_wave',
    label: 'Avatar Frame (1 Day)',
    subtitle: 'Ocean Wave animated ring',
    durationDays: 1,
    previewImageUrl: '/assets/frames/frame_ocean_wave.png',
  },
  {
    id: 'entrance',
    kind: 'ENTRANCE',
    itemId: 'entrance_electric_spark',
    label: 'Entrance Effect (1 Day)',
    subtitle: 'Electric Spark room entry',
    durationDays: 1,
    previewImageUrl: '/assets/gifts/heart_balloons.webp',
  },
];

// ============================================================================
// ELIGIBLE FREE GIFT POOL (Strictly 50–100 Coins / 10–20 Receiver Charm)
// Never VIP, never full-screen, never > 100 coins.
// ============================================================================
export interface MysteryGiftPoolItem {
  giftId: string;
  giftName: string;
  giftFile: string;
  priceCoins: number;
  receiverCharm: number;
  weight: number;
}

export const DAY_7_MYSTERY_GIFT_POOL: MysteryGiftPoolItem[] =
  RIVO_ECONOMY_CONFIG.freeRewards.eligibleFreeGifts.map((g) => ({
    giftId: g.giftId,
    giftName: g.name,
    giftFile: g.imageUrl,
    priceCoins: g.priceCoins,
    receiverCharm: g.receiverCharm,
    weight: 100,
  }));

const FREE_GIFT = getEligibleFreeGiftById('gift_heart_balloons');
const LOGIN_COINS = RIVO_ECONOMY_CONFIG.freeRewards.dailyLoginCoinsByDay;

// ============================================================================
// 7-DAY DAILY LOGIN REWARD SCHEDULE (All Numbers From economyConfig.ts)
// Day 1: 10 Coins + 1d Cosmetic Choice
// Day 2: 20 Coins
// Day 3: 30 Coins + 1x Heart Balloons Gift (Package qty 1, 10 Charm)
// Day 4: 50 Coins
// Day 5: 70 Coins + 1d Entrance Effect
// Day 6: 100 Coins
// Day 7: 100 Coins + 1x Heart Balloons Gift (Package qty 1, 10 Charm)
// ============================================================================
export type DailyLoginBonusType =
  | 'NONE'
  | 'CHOICE_FRAME_OR_ENTRANCE'
  | 'FRAME'
  | 'ENTRANCE'
  | 'GIFT_PACKAGE'
  | 'MYSTERY_GIFT';

export interface DailyLoginDayConfig {
  day: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  title: string;
  shortLabel: string;
  coins: number;
  bonusType: DailyLoginBonusType;
  frameId?: string;
  frameName?: string;
  frameDurationDays?: number;
  frameImageUrl?: string;
  entranceId?: string;
  entranceName?: string;
  entranceDurationDays?: number;
  giftId?: string;
  giftName?: string;
  giftImageUrl?: string;
  giftPriceCoins?: number;
  giftCharm?: number;
  mysteryGiftPool?: MysteryGiftPoolItem[];
  highlight?: boolean;
}

export type DailyLoginDayReward = DailyLoginDayConfig;

export const DAILY_LOGIN_REWARDS: DailyLoginDayConfig[] = [
  {
    day: 1,
    title: 'Welcome Gift',
    shortLabel: `${LOGIN_COINS[1]} Coins + 1d Item`,
    coins: LOGIN_COINS[1],
    bonusType: 'CHOICE_FRAME_OR_ENTRANCE',
    highlight: true,
  },
  {
    day: 2,
    title: 'Warm-Up Bonus',
    shortLabel: `${LOGIN_COINS[2]} Coins`,
    coins: LOGIN_COINS[2],
    bonusType: 'NONE',
  },
  {
    day: 3,
    title: 'Package Gift Bonus',
    shortLabel: `${LOGIN_COINS[3]} Coins + 1 Gift`,
    coins: LOGIN_COINS[3],
    bonusType: 'GIFT_PACKAGE',
    giftId: FREE_GIFT.giftId,
    giftName: FREE_GIFT.name,
    giftImageUrl: FREE_GIFT.imageUrl,
    giftPriceCoins: FREE_GIFT.priceCoins,
    giftCharm: FREE_GIFT.receiverCharm,
    highlight: true,
  },
  {
    day: 4,
    title: 'Midweek Boost',
    shortLabel: `${LOGIN_COINS[4]} Coins`,
    coins: LOGIN_COINS[4],
    bonusType: 'NONE',
  },
  {
    day: 5,
    title: 'Entrance Taste',
    shortLabel: `${LOGIN_COINS[5]} Coins + 1d Entry`,
    coins: LOGIN_COINS[5],
    bonusType: 'ENTRANCE',
    entranceId: 'entrance_electric_spark',
    entranceName: 'Entrance Effect',
    entranceDurationDays: 1,
  },
  {
    day: 6,
    title: 'Streak Surge',
    shortLabel: `${LOGIN_COINS[6]} Coins`,
    coins: LOGIN_COINS[6],
    bonusType: 'NONE',
  },
  {
    day: 7,
    title: 'Weekly Check-in Reward',
    shortLabel: `${LOGIN_COINS[7]} Coins + 1 Gift`,
    coins: LOGIN_COINS[7],
    bonusType: 'MYSTERY_GIFT',
    giftId: FREE_GIFT.giftId,
    giftName: FREE_GIFT.name,
    giftImageUrl: FREE_GIFT.imageUrl,
    giftPriceCoins: FREE_GIFT.priceCoins,
    giftCharm: FREE_GIFT.receiverCharm,
    mysteryGiftPool: DAY_7_MYSTERY_GIFT_POOL,
    highlight: true,
  },
];

// ============================================================================
// DAILY TASKS (5 Core Tasks — Small Bonus Level Points: 1–3 each, max 10/day)
// ============================================================================
export interface DailyTaskDef {
  id: 'follow_room' | 'send_gift' | 'send_message' | 'play_game' | 'room_stay_10m';
  title: string;
  description: string;
  category: 'DAILY' | 'VOICE' | 'GAMING' | 'SOCIAL';
  target: number;
  unitLabel?: string;
  /** Bonus level points awarded when claimed (1–3 per task, capped at 10/day) */
  rewardPoints: number;
  /** Backwards-compatible alias synced with rewardPoints */
  rewardXp: number;
  actionHint: 'ROOMS' | 'GAMES' | 'CHATS' | 'DISCOVER' | 'PROFILE' | 'NONE';
}

export const DAILY_TASK_DEFS: DailyTaskDef[] = [
  {
    id: 'follow_room',
    title: 'Follow 1 room',
    description: 'Follow any active voice or party room.',
    category: 'SOCIAL',
    target: 1,
    rewardPoints: LEVEL_SYSTEM_CONFIG.dailyTaskBonusPoints.follow_room ?? 1,
    rewardXp: LEVEL_SYSTEM_CONFIG.dailyTaskBonusPoints.follow_room ?? 1,
    actionHint: 'ROOMS',
  },
  {
    id: 'send_gift',
    title: 'Send 1 gift',
    description: 'Send any gift in a voice room, profile, or chat.',
    category: 'DAILY',
    target: 1,
    rewardPoints: LEVEL_SYSTEM_CONFIG.dailyTaskBonusPoints.send_gift ?? 3,
    rewardXp: LEVEL_SYSTEM_CONFIG.dailyTaskBonusPoints.send_gift ?? 3,
    actionHint: 'ROOMS',
  },
  {
    id: 'send_message',
    title: 'Send 5 messages',
    description: 'Send 5 messages in voice rooms or direct chats.',
    category: 'SOCIAL',
    target: 5,
    rewardPoints: LEVEL_SYSTEM_CONFIG.dailyTaskBonusPoints.send_message ?? 2,
    rewardXp: LEVEL_SYSTEM_CONFIG.dailyTaskBonusPoints.send_message ?? 2,
    actionHint: 'CHATS',
  },
  {
    id: 'play_game',
    title: 'Play 1 game',
    description: 'Join and play a game match in Games Centre.',
    category: 'GAMING',
    target: 1,
    rewardPoints: LEVEL_SYSTEM_CONFIG.dailyTaskBonusPoints.play_game ?? 2,
    rewardXp: LEVEL_SYSTEM_CONFIG.dailyTaskBonusPoints.play_game ?? 2,
    actionHint: 'GAMES',
  },
  {
    id: 'room_stay_10m',
    title: 'Stay in room 10 min',
    description: 'Spend 10 active minutes inside any voice room.',
    category: 'VOICE',
    target: 10,
    unitLabel: 'min',
    rewardPoints: LEVEL_SYSTEM_CONFIG.dailyTaskBonusPoints.room_stay_10m ?? 2,
    rewardXp: LEVEL_SYSTEM_CONFIG.dailyTaskBonusPoints.room_stay_10m ?? 2,
    actionHint: 'ROOMS',
  },
];

// ============================================================================
// 4 DAILY TASK PROGRESS CHESTS (All Numbers From economyConfig.ts: 10–100 Coins)
// ============================================================================
export interface DailyTaskChestDef {
  id: 'chest_1' | 'chest_2' | 'chest_3' | 'chest_4_vip';
  requiredTasks: number;
  label: string;
  rewardCoins: number;
  vipOnly: boolean;
  rewardItem?: {
    kind: 'GIFT_PACKAGE' | 'FRAME';
    itemId: string;
    itemName: string;
    quantity?: number;
    durationDays?: number;
    previewImageUrl?: string;
    giftPriceCoins?: number;
    giftCharm?: number;
  };
}

const CHEST_CFG = RIVO_ECONOMY_CONFIG.freeRewards.dailyTaskChests;
const CHEST_3_GIFT = CHEST_CFG.chest_3.rewardGiftId
  ? getEligibleFreeGiftById(CHEST_CFG.chest_3.rewardGiftId)
  : null;
const CHEST_4_GIFT = CHEST_CFG.chest_4_vip.rewardGiftId
  ? getEligibleFreeGiftById(CHEST_CFG.chest_4_vip.rewardGiftId)
  : null;

export const DAILY_TASK_CHESTS: DailyTaskChestDef[] = [
  {
    id: 'chest_1',
    requiredTasks: CHEST_CFG.chest_1.requiredTasks,
    label: 'Starter Chest',
    rewardCoins: CHEST_CFG.chest_1.coins,
    vipOnly: CHEST_CFG.chest_1.vipOnly,
  },
  {
    id: 'chest_2',
    requiredTasks: CHEST_CFG.chest_2.requiredTasks,
    label: 'Bronze Chest',
    rewardCoins: CHEST_CFG.chest_2.coins,
    vipOnly: CHEST_CFG.chest_2.vipOnly,
  },
  {
    id: 'chest_3',
    requiredTasks: CHEST_CFG.chest_3.requiredTasks,
    label: 'Silver Chest',
    rewardCoins: CHEST_CFG.chest_3.coins,
    vipOnly: CHEST_CFG.chest_3.vipOnly,
    rewardItem: CHEST_3_GIFT
      ? {
          kind: 'GIFT_PACKAGE',
          itemId: CHEST_3_GIFT.giftId,
          itemName: `${CHEST_3_GIFT.name} (×1)`,
          quantity: 1,
          previewImageUrl: CHEST_3_GIFT.imageUrl,
          giftPriceCoins: CHEST_3_GIFT.priceCoins,
          giftCharm: CHEST_3_GIFT.receiverCharm,
        }
      : undefined,
  },
  {
    id: 'chest_4_vip',
    requiredTasks: CHEST_CFG.chest_4_vip.requiredTasks,
    label: 'VIP Chest',
    rewardCoins: CHEST_CFG.chest_4_vip.coins,
    vipOnly: CHEST_CFG.chest_4_vip.vipOnly,
    rewardItem: CHEST_4_GIFT
      ? {
          kind: 'GIFT_PACKAGE',
          itemId: CHEST_4_GIFT.giftId,
          itemName: `${CHEST_4_GIFT.name} (×1)`,
          quantity: 1,
          previewImageUrl: CHEST_4_GIFT.imageUrl,
          giftPriceCoins: CHEST_4_GIFT.priceCoins,
          giftCharm: CHEST_4_GIFT.receiverCharm,
        }
      : {
          kind: 'FRAME',
          itemId: 'frame_crescent_starlight',
          itemName: 'Crescent Starlight Frame (1d)',
          durationDays: 1,
          previewImageUrl: '/assets/frames/frame_crescent_starlight.png',
        },
  },
];

// ============================================================================
// REFERRAL / INVITE FRIENDS REWARDS (From economyConfig.ts — 10–100 Coins)
// ============================================================================
export const REFERRAL_CONFIG = {
  inviterRewardCoins: RIVO_ECONOMY_CONFIG.freeRewards.referralRewards.inviterRewardCoins,
  inviteeRewardCoins: RIVO_ECONOMY_CONFIG.freeRewards.referralRewards.inviteeRewardCoins,
  maxReferralsPerUser: RIVO_ECONOMY_CONFIG.freeRewards.referralRewards.maxReferralsPerUser,
  maxDailyReferralsPerInviter:
    RIVO_ECONOMY_CONFIG.freeRewards.referralRewards.maxDailyReferralsPerInviter,
};
