import crypto from 'crypto';
import {
  LEVEL_SYSTEM_CONFIG,
  ROOM_LEVEL_SYSTEM_CONFIG,
  calculateLevelFromPoints,
  calculateRoomLevelFromPoints,
  getCumulativePointsForLevel,
  getEffectiveCumulativeRoomPointsForLevel,
  type LevelProgressInfo,
  type RoomLevelProgressInfo,
} from '../src/config/levelConfig.ts';
import { getRoomRoleLimitsForLevel } from '../src/config/roomConfig.ts';
import type {
  LevelPointsLedgerRecord,
  LevelPointsMigrationLog,
  LevelUpEventPayload,
  RivoUserRecord,
  VoiceRoom,
} from '../src/types/rivo.ts';
import type { PersistedStore } from './store.ts';

export interface LevelAwardResult {
  pointsAwarded: number;
  coinsConsidered: number;
  remainderBefore: number;
  remainderAfter: number;
  pointsBefore: number;
  pointsAfter: number;
  levelBefore: number;
  levelAfter: number;
  levelProgress: LevelProgressInfo;
  ledgerEntry: LevelPointsLedgerRecord | null;
  levelUpEvent: LevelUpEventPayload | null;
  officialMessage: { title: string; body: string; type: 'SYSTEM' } | null;
  skippedReason?: 'SELF_GIFT' | 'ZERO_COINS' | 'DAILY_CAP_REACHED' | 'ZERO_BONUS' | 'DUPLICATE_REFERENCE';
}

export interface RoomGiftLevelAwardResult {
  pointsAwarded: number;
  coinsConsidered: number;
  remainderBefore: number;
  remainderAfter: number;
  pointsBefore: number;
  pointsAfter: number;
  levelBefore: number;
  levelAfter: number;
  levelProgress: RoomLevelProgressInfo;
  leveledUp: boolean;
  skippedReason?: 'ROOM_CLOSED' | 'ZERO_COINS' | 'DUPLICATE_REFERENCE';
}

export function ensureUserPointsInitialized(user: RivoUserRecord): void {
  const safeLevel = Math.max(1, Math.floor(Number(user.userLevel) || 1));
  const rawExisting =
    typeof user.levelPoints === 'number' && Number.isFinite(user.levelPoints) && user.levelPoints >= 0
      ? Math.floor(user.levelPoints)
      : typeof user.userLevelPoints === 'number' &&
          Number.isFinite(user.userLevelPoints) &&
          user.userLevelPoints >= 0
        ? Math.floor(user.userLevelPoints)
        : getCumulativePointsForLevel(safeLevel);

  user.levelPoints = rawExisting;
  user.userLevelPoints = rawExisting;

  if (
    typeof user.levelCoinRemainder !== 'number' ||
    !Number.isFinite(user.levelCoinRemainder) ||
    user.levelCoinRemainder < 0
  ) {
    user.levelCoinRemainder = 0;
  } else {
    user.levelCoinRemainder =
      Math.floor(user.levelCoinRemainder) % LEVEL_SYSTEM_CONFIG.coinsPerLevelPoint;
  }
  user.userLevel = Math.max(1, calculateLevelFromPoints(user.levelPoints).level);
}

export function ensureRoomPointsInitialized(
  room: VoiceRoom,
  roomLevelConfig?: PersistedStore['roomLevelConfig']
): void {
  const rawExisting =
    typeof room.roomLevelPoints === 'number' &&
    Number.isFinite(room.roomLevelPoints) &&
    room.roomLevelPoints >= 0
      ? Math.floor(room.roomLevelPoints)
      : typeof room.roomXp === 'number' && Number.isFinite(room.roomXp) && room.roomXp >= 0
        ? Math.floor(room.roomXp)
        : 0;

  room.roomLevelPoints = rawExisting;
  room.roomXp = rawExisting;

  if (
    typeof room.roomLevelCoinRemainder !== 'number' ||
    !Number.isFinite(room.roomLevelCoinRemainder) ||
    room.roomLevelCoinRemainder < 0
  ) {
    room.roomLevelCoinRemainder = 0;
  } else {
    room.roomLevelCoinRemainder =
      Math.floor(room.roomLevelCoinRemainder) % ROOM_LEVEL_SYSTEM_CONFIG.coinsPerRoomLevelPoint;
  }

  const computedLevel = calculateRoomLevelFromPoints(rawExisting, roomLevelConfig).level;
  const storedLevel = Math.max(1, Math.floor(Number(room.roomLevel) || 1));
  room.roomLevel = Math.max(storedLevel, computedLevel);
  const isCpRoom = Boolean(room.isWeddingRoom || room.marriageId || room.weddingId);
  room.roleLimits = getRoomRoleLimitsForLevel(room.roomLevel, isCpRoom);
}

function appendLedgerAndNotifications(params: {
  store: PersistedStore;
  user: RivoUserRecord;
  source: 'GIFT_SEND' | 'DAILY_TASK';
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
  nowIso: string;
}): {
  ledgerEntry: LevelPointsLedgerRecord;
  levelUpEvent: LevelUpEventPayload | null;
  officialMessage: { title: string; body: string; type: 'SYSTEM' } | null;
} {
  const {
    store,
    user,
    source,
    deltaPoints,
    coinsSpent,
    remainderBefore,
    remainderAfter,
    pointsBefore,
    pointsAfter,
    levelBefore,
    levelAfter,
    referenceId,
    description,
    nowIso,
  } = params;

  if (!Array.isArray(store.levelPointsLedger)) {
    store.levelPointsLedger = [];
  }
  const ledgerEntry: LevelPointsLedgerRecord = {
    id: `lpt_${crypto.randomBytes(6).toString('hex')}`,
    uid: user.uid,
    source,
    deltaPoints,
    coinsSpent,
    remainderBefore,
    remainderAfter,
    pointsBefore,
    pointsAfter,
    levelBefore,
    levelAfter,
    referenceId,
    description,
    createdAt: nowIso,
  };
  store.levelPointsLedger.unshift(ledgerEntry);
  if (store.levelPointsLedger.length > 5000) {
    store.levelPointsLedger = store.levelPointsLedger.slice(0, 5000);
  }

  if (!Array.isArray(store.userLevelHistory)) {
    store.userLevelHistory = [];
  }
  store.userLevelHistory.unshift({
    id: `ulh_${crypto.randomBytes(6).toString('hex')}`,
    uid: user.uid,
    deltaExp: deltaPoints,
    deltaLevels: Math.max(0, levelAfter - levelBefore),
    source: source === 'GIFT_SEND' ? 'GIFT' : 'TASK',
    createdAt: nowIso,
  });
  if (store.userLevelHistory.length > 5000) {
    store.userLevelHistory = store.userLevelHistory.slice(0, 5000);
  }

  let levelUpEvent: LevelUpEventPayload | null = null;
  let officialMessage: { title: string; body: string; type: 'SYSTEM' } | null = null;

  if (levelAfter > levelBefore) {
    const levelsJumped = levelAfter - levelBefore;
    levelUpEvent = {
      id: `lvlup_${crypto.randomBytes(5).toString('hex')}`,
      uid: user.uid,
      username: user.username,
      previousLevel: levelBefore,
      newLevel: levelAfter,
      pointsAdded: deltaPoints,
      totalPoints: pointsAfter,
      createdAt: nowIso,
    };

    const title = `Level Up! Reached Lv.${levelAfter}`;
    const body =
      levelsJumped > 1
        ? `Congratulations! You jumped ${levelsJumped} levels from Lv.${levelBefore} to Lv.${levelAfter} with ${pointsAfter.toLocaleString()} level points.`
        : `Congratulations! You reached Lv.${levelAfter} (from Lv.${levelBefore}) with ${pointsAfter.toLocaleString()} level points.`;

    officialMessage = { title, body, type: 'SYSTEM' };

    if (!Array.isArray(store.systemNotifications)) {
      store.systemNotifications = [];
    }
    store.systemNotifications.unshift({
      id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
      targetUid: user.uid,
      title,
      body,
      type: 'SYSTEM',
      createdAt: nowIso,
    });
    if (store.systemNotifications.length > 2000) {
      store.systemNotifications = store.systemNotifications.slice(0, 2000);
    }
  }

  return { ledgerEntry, levelUpEvent, officialMessage };
}

/**
 * Awards User Level points for coins spent on sent gifts:
 * - 1 level point per 100 RIVO Coins spent (running remainder carries over across sends)
 * - Anti-farm: 0 points and 0 remainder change for self-gifts (sender === receiver)
 * - Strictly idempotent per referenceId (never awards twice for the same transaction)
 * - Completely independent of VIP and Charm; NEVER called for gift receivers
 */
export function awardGiftSpendLevelPoints(params: {
  store: PersistedStore;
  sender: RivoUserRecord;
  /** Pass receiverUid for SINGLE sends, or null when already filtered to non-self recipients */
  receiverUid: string | null;
  coinsSpent: number;
  referenceId: string;
  nowIso: string;
}): LevelAwardResult {
  const { store, sender, receiverUid, referenceId, nowIso } = params;
  ensureUserPointsInitialized(sender);

  const coins = Math.max(0, Math.floor(Number(params.coinsSpent) || 0));
  const pointsBefore = sender.levelPoints || 0;
  const remainderBefore = sender.levelCoinRemainder || 0;
  const levelBefore = calculateLevelFromPoints(pointsBefore).level;

  if (!store.awardedExpKeys || typeof store.awardedExpKeys !== 'object') {
    store.awardedExpKeys = {};
  }
  const userIdemKey = `user_lvl_gift:${referenceId}`;
  if (store.awardedExpKeys[userIdemKey]) {
    return {
      pointsAwarded: 0,
      coinsConsidered: 0,
      remainderBefore,
      remainderAfter: remainderBefore,
      pointsBefore,
      pointsAfter: pointsBefore,
      levelBefore,
      levelAfter: levelBefore,
      levelProgress: calculateLevelFromPoints(pointsBefore),
      ledgerEntry: null,
      levelUpEvent: null,
      officialMessage: null,
      skippedReason: 'DUPLICATE_REFERENCE',
    };
  }

  // Anti-farm rule: strictly NO level points for self-gifts
  if (receiverUid && receiverUid === sender.uid) {
    return {
      pointsAwarded: 0,
      coinsConsidered: 0,
      remainderBefore,
      remainderAfter: remainderBefore,
      pointsBefore,
      pointsAfter: pointsBefore,
      levelBefore,
      levelAfter: levelBefore,
      levelProgress: calculateLevelFromPoints(pointsBefore),
      ledgerEntry: null,
      levelUpEvent: null,
      officialMessage: null,
      skippedReason: 'SELF_GIFT',
    };
  }

  if (coins <= 0) {
    return {
      pointsAwarded: 0,
      coinsConsidered: 0,
      remainderBefore,
      remainderAfter: remainderBefore,
      pointsBefore,
      pointsAfter: pointsBefore,
      levelBefore,
      levelAfter: levelBefore,
      levelProgress: calculateLevelFromPoints(pointsBefore),
      ledgerEntry: null,
      levelUpEvent: null,
      officialMessage: null,
      skippedReason: 'ZERO_COINS',
    };
  }

  store.awardedExpKeys[userIdemKey] = nowIso;

  const unit = LEVEL_SYSTEM_CONFIG.coinsPerLevelPoint;
  const combinedCoins = remainderBefore + coins;
  const pointsAwarded = Math.floor(combinedCoins / unit);
  const remainderAfter = combinedCoins % unit;

  sender.levelCoinRemainder = remainderAfter;

  if (pointsAwarded <= 0) {
    sender.userLevel = levelBefore;
    sender.userLevelPoints = pointsBefore;
    sender.updatedAt = nowIso;
    return {
      pointsAwarded: 0,
      coinsConsidered: coins,
      remainderBefore,
      remainderAfter,
      pointsBefore,
      pointsAfter: pointsBefore,
      levelBefore,
      levelAfter: levelBefore,
      levelProgress: calculateLevelFromPoints(pointsBefore),
      ledgerEntry: null,
      levelUpEvent: null,
      officialMessage: null,
    };
  }

  const pointsAfter = pointsBefore + pointsAwarded;
  const levelProgress = calculateLevelFromPoints(pointsAfter);
  const levelAfter = levelProgress.level;

  sender.levelPoints = pointsAfter;
  sender.userLevelPoints = pointsAfter;
  sender.userLevel = levelAfter;
  sender.updatedAt = nowIso;

  const { ledgerEntry, levelUpEvent, officialMessage } = appendLedgerAndNotifications({
    store,
    user: sender,
    source: 'GIFT_SEND',
    deltaPoints: pointsAwarded,
    coinsSpent: coins,
    remainderBefore,
    remainderAfter,
    pointsBefore,
    pointsAfter,
    levelBefore,
    levelAfter,
    referenceId,
    description: `Earned +${pointsAwarded.toLocaleString()} level pt(s) from spending ${coins.toLocaleString()} RIVO Coins on gifts (remainder ${remainderAfter}/${unit})`,
    nowIso,
  });

  return {
    pointsAwarded,
    coinsConsidered: coins,
    remainderBefore,
    remainderAfter,
    pointsBefore,
    pointsAfter,
    levelBefore,
    levelAfter,
    levelProgress,
    ledgerEntry,
    levelUpEvent,
    officialMessage,
  };
}

/**
 * Awards Room Level points IMMEDIATELY inside a completed room gift transaction:
 * - Same conversion rate: 100 RIVO Coins spent in the room = 1 Room Level Point (remainder carries over)
 * - Applies to THAT specific room only (works for BOTH NORMAL and ADVANCED rooms)
 * - Strictly idempotent per referenceId (`room_lvl_gift:${referenceId}`)
 * - Unlimited progressive levels (Lv.1 -> ∞): Lv.2 = 20,000 pts, Lv.3 = +30,000 (50k), +10,000 per level
 */
export function awardRoomGiftLevelPoints(params: {
  store: PersistedStore;
  room: VoiceRoom;
  actorUid: string;
  coinsSpent: number;
  referenceId: string;
  nowIso: string;
}): RoomGiftLevelAwardResult {
  const { store, room, actorUid, referenceId, nowIso } = params;
  ensureRoomPointsInitialized(room, store.roomLevelConfig);

  const coins = Math.max(0, Math.floor(Number(params.coinsSpent) || 0));
  const pointsBefore = room.roomLevelPoints || 0;
  const remainderBefore = room.roomLevelCoinRemainder || 0;
  const levelBefore = Math.max(1, room.roomLevel || 1);

  if (room.status !== 'OPEN') {
    return {
      pointsAwarded: 0,
      coinsConsidered: 0,
      remainderBefore,
      remainderAfter: remainderBefore,
      pointsBefore,
      pointsAfter: pointsBefore,
      levelBefore,
      levelAfter: levelBefore,
      levelProgress: calculateRoomLevelFromPoints(pointsBefore, store.roomLevelConfig),
      leveledUp: false,
      skippedReason: 'ROOM_CLOSED',
    };
  }

  if (!store.awardedExpKeys || typeof store.awardedExpKeys !== 'object') {
    store.awardedExpKeys = {};
  }
  const roomIdemKey = `room_lvl_gift:${referenceId}`;
  if (store.awardedExpKeys[roomIdemKey]) {
    return {
      pointsAwarded: 0,
      coinsConsidered: 0,
      remainderBefore,
      remainderAfter: remainderBefore,
      pointsBefore,
      pointsAfter: pointsBefore,
      levelBefore,
      levelAfter: levelBefore,
      levelProgress: calculateRoomLevelFromPoints(pointsBefore, store.roomLevelConfig),
      leveledUp: false,
      skippedReason: 'DUPLICATE_REFERENCE',
    };
  }

  if (coins <= 0) {
    return {
      pointsAwarded: 0,
      coinsConsidered: 0,
      remainderBefore,
      remainderAfter: remainderBefore,
      pointsBefore,
      pointsAfter: pointsBefore,
      levelBefore,
      levelAfter: levelBefore,
      levelProgress: calculateRoomLevelFromPoints(pointsBefore, store.roomLevelConfig),
      leveledUp: false,
      skippedReason: 'ZERO_COINS',
    };
  }

  store.awardedExpKeys[roomIdemKey] = nowIso;

  const unit = ROOM_LEVEL_SYSTEM_CONFIG.coinsPerRoomLevelPoint;
  const combinedCoins = remainderBefore + coins;
  const pointsAwarded = Math.floor(combinedCoins / unit);
  const remainderAfter = combinedCoins % unit;
  room.roomLevelCoinRemainder = remainderAfter;

  const pointsAfter = pointsBefore + pointsAwarded;
  room.roomLevelPoints = pointsAfter;
  room.roomXp = pointsAfter;

  const levelProgress = calculateRoomLevelFromPoints(pointsAfter, store.roomLevelConfig);
  const levelAfter = Math.max(levelBefore, levelProgress.level);
  room.roomLevel = levelAfter;
  const isCpRoom = Boolean(room.isWeddingRoom || room.marriageId || room.weddingId);
  room.roleLimits = getRoomRoleLimitsForLevel(levelAfter, isCpRoom);

  if (pointsAwarded > 0) {
    if (!room.contributions || typeof room.contributions !== 'object') {
      room.contributions = {};
    }
    room.contributions[actorUid] = (room.contributions[actorUid] || 0) + pointsAwarded;
    const permMember = (room.permanentMembers || []).find((m) => m.uid === actorUid);
    if (permMember) {
      permMember.contributionExp = (permMember.contributionExp || 0) + pointsAwarded;
    }

    if (room.expState) {
      room.expState.dailyTaskContributionExp += pointsAwarded;
      room.expState.todayGiftExp += pointsAwarded;
      room.expState.dailyAwardedExp += pointsAwarded;
    }

    if (!Array.isArray(store.roomExpHistory)) {
      store.roomExpHistory = [];
    }
    store.roomExpHistory.unshift({
      id: `rexp_${crypto.randomBytes(6).toString('hex')}`,
      roomId: room.id,
      deltaExp: pointsAwarded,
      source: 'GIFT',
      createdAt: nowIso,
    });
    if (store.roomExpHistory.length > 5000) {
      store.roomExpHistory = store.roomExpHistory.slice(0, 5000);
    }

    if (levelAfter > levelBefore) {
      if (!Array.isArray(room.messages)) {
        room.messages = [];
      }
      room.messages.push({
        id: `msg_${crypto.randomBytes(6).toString('hex')}`,
        roomId: room.id,
        senderUid: 'system',
        senderName: 'RIVO Lounge',
        senderVipLevel: 0,
        type: 'SYSTEM',
        content: `Room upgraded to Level ${levelAfter}! (${pointsAfter.toLocaleString()} Room Level points · Admins: ${room.roleLimits.maxAdmins}, Co-Owners: ${room.roleLimits.maxCoOwners})`,
        createdAt: nowIso,
      });
      if (room.messages.length > 220) {
        room.messages = room.messages.slice(-220);
      }
    }
  }

  room.updatedAt = nowIso;

  return {
    pointsAwarded,
    coinsConsidered: coins,
    remainderBefore,
    remainderAfter,
    pointsBefore,
    pointsAfter,
    levelBefore,
    levelAfter,
    levelProgress,
    leveledUp: levelAfter > levelBefore,
  };
}

/**
 * Reverses User Level & Room Level points when a gift transaction is REFUNDED
 * so refunded transactions never count toward progression.
 */
export function reverseRefundedGiftLevelPoints(params: {
  store: PersistedStore;
  sender?: RivoUserRecord | null;
  receiverUid: string;
  room?: VoiceRoom | null;
  refundedCoins: number;
  nowIso: string;
}): void {
  const { store, sender, receiverUid, room, nowIso } = params;
  const coins = Math.max(0, Math.floor(Number(params.refundedCoins) || 0));
  if (coins <= 0) return;

  if (sender && sender.uid !== receiverUid) {
    ensureUserPointsInitialized(sender);
    const unit = LEVEL_SYSTEM_CONFIG.coinsPerLevelPoint;
    const currentRemainder = sender.levelCoinRemainder || 0;
    const totalRemainingCoins = Math.max(
      0,
      (sender.levelPoints || 0) * unit + currentRemainder - coins
    );
    const nextPoints = Math.floor(totalRemainingCoins / unit);
    const nextRemainder = totalRemainingCoins % unit;
    sender.levelPoints = nextPoints;
    sender.userLevelPoints = nextPoints;
    sender.levelCoinRemainder = nextRemainder;
    sender.userLevel = calculateLevelFromPoints(nextPoints).level;
    sender.updatedAt = nowIso;
  }

  if (room) {
    ensureRoomPointsInitialized(room, store.roomLevelConfig);
    const unit = ROOM_LEVEL_SYSTEM_CONFIG.coinsPerRoomLevelPoint;
    const currentRoomRem = room.roomLevelCoinRemainder || 0;
    const totalRoomCoins = Math.max(
      0,
      (room.roomLevelPoints || 0) * unit + currentRoomRem - coins
    );
    const nextRoomPoints = Math.floor(totalRoomCoins / unit);
    const nextRoomRemainder = totalRoomCoins % unit;
    room.roomLevelPoints = nextRoomPoints;
    room.roomXp = nextRoomPoints;
    room.roomLevelCoinRemainder = nextRoomRemainder;
    room.roomLevel = calculateRoomLevelFromPoints(nextRoomPoints, store.roomLevelConfig).level;
    const isCpRoom = Boolean(room.isWeddingRoom || room.marriageId || room.weddingId);
    room.roleLimits = getRoomRoleLimitsForLevel(room.roomLevel, isCpRoom);
    room.updatedAt = nowIso;
  }
}

/**
 * Awards small daily task bonus level points (1–3 per task, hard-capped at 10/day per IST day).
 * Ledger-logged and triggers official level-up message + celebration on level advance.
 */
export function awardDailyTaskBonusLevelPoints(params: {
  store: PersistedStore;
  user: RivoUserRecord;
  taskId: string;
  rawBonusPoints: number;
  istDateKey: string;
  referenceId: string;
  nowIso: string;
}): LevelAwardResult {
  const { store, user, taskId, istDateKey, referenceId, nowIso } = params;
  ensureUserPointsInitialized(user);

  const requested = Math.max(0, Math.floor(Number(params.rawBonusPoints) || 0));
  const pointsBefore = user.levelPoints || 0;
  const remainderBefore = user.levelCoinRemainder || 0;
  const levelBefore = calculateLevelFromPoints(pointsBefore).level;

  if (!store.awardedExpKeys || typeof store.awardedExpKeys !== 'object') {
    store.awardedExpKeys = {};
  }
  const taskIdemKey = `user_lvl_task:${referenceId}`;
  if (store.awardedExpKeys[taskIdemKey]) {
    return {
      pointsAwarded: 0,
      coinsConsidered: 0,
      remainderBefore,
      remainderAfter: remainderBefore,
      pointsBefore,
      pointsAfter: pointsBefore,
      levelBefore,
      levelAfter: levelBefore,
      levelProgress: calculateLevelFromPoints(pointsBefore),
      ledgerEntry: null,
      levelUpEvent: null,
      officialMessage: null,
      skippedReason: 'DUPLICATE_REFERENCE',
    };
  }

  if (requested <= 0) {
    return {
      pointsAwarded: 0,
      coinsConsidered: 0,
      remainderBefore,
      remainderAfter: remainderBefore,
      pointsBefore,
      pointsAfter: pointsBefore,
      levelBefore,
      levelAfter: levelBefore,
      levelProgress: calculateLevelFromPoints(pointsBefore),
      ledgerEntry: null,
      levelUpEvent: null,
      officialMessage: null,
      skippedReason: 'ZERO_BONUS',
    };
  }

  if (!user.dailyTaskLevelPointsByDate) {
    user.dailyTaskLevelPointsByDate = {};
  }
  const earnedToday = Math.max(0, Math.floor(user.dailyTaskLevelPointsByDate[istDateKey] || 0));
  const remainingCap = Math.max(0, LEVEL_SYSTEM_CONFIG.maxDailyTaskBonusPoints - earnedToday);
  const pointsAwarded = Math.min(requested, remainingCap);

  if (pointsAwarded <= 0) {
    return {
      pointsAwarded: 0,
      coinsConsidered: 0,
      remainderBefore,
      remainderAfter: remainderBefore,
      pointsBefore,
      pointsAfter: pointsBefore,
      levelBefore,
      levelAfter: levelBefore,
      levelProgress: calculateLevelFromPoints(pointsBefore),
      ledgerEntry: null,
      levelUpEvent: null,
      officialMessage: null,
      skippedReason: 'DAILY_CAP_REACHED',
    };
  }

  store.awardedExpKeys[taskIdemKey] = nowIso;
  user.dailyTaskLevelPointsByDate[istDateKey] = earnedToday + pointsAwarded;
  // Prune old date keys beyond 14 days
  const keys = Object.keys(user.dailyTaskLevelPointsByDate).sort();
  if (keys.length > 14) {
    for (const oldKey of keys.slice(0, keys.length - 14)) {
      delete user.dailyTaskLevelPointsByDate[oldKey];
    }
  }

  const pointsAfter = pointsBefore + pointsAwarded;
  const levelProgress = calculateLevelFromPoints(pointsAfter);
  const levelAfter = levelProgress.level;

  user.levelPoints = pointsAfter;
  user.userLevelPoints = pointsAfter;
  user.userLevel = levelAfter;
  user.updatedAt = nowIso;

  const { ledgerEntry, levelUpEvent, officialMessage } = appendLedgerAndNotifications({
    store,
    user,
    source: 'DAILY_TASK',
    deltaPoints: pointsAwarded,
    pointsBefore,
    pointsAfter,
    levelBefore,
    levelAfter,
    referenceId,
    description: `Earned +${pointsAwarded} bonus level pt(s) from daily task "${taskId}" (${earnedToday + pointsAwarded}/${LEVEL_SYSTEM_CONFIG.maxDailyTaskBonusPoints} today)`,
    nowIso,
  });

  return {
    pointsAwarded,
    coinsConsidered: 0,
    remainderBefore,
    remainderAfter: remainderBefore,
    pointsBefore,
    pointsAfter,
    levelBefore,
    levelAfter,
    levelProgress,
    ledgerEntry,
    levelUpEvent,
    officialMessage,
  };
}

/**
 * One-time server migration for existing users (V1 baseline + V2 threshold alignment):
 * - Preserves every existing user's current `userLevel` without any downgrade
 * - Ensures `levelPoints >= getCumulativePointsForLevel(keptLevel)` and keeps `userLevelPoints` synced
 * - Normalizes every existing room to `roomLevel >= 1` and syncs `roomLevelPoints` with `roomXp`
 * - Runs V2 migration strictly ONCE per store (tracked by `store.levelPointsMigrationV2`)
 */
export function runOneTimeLevelPointsMigration(
  store: PersistedStore,
  nowIso: string = new Date().toISOString()
): { ran: boolean; log: LevelPointsMigrationLog } {
  let ranAny = false;

  if (!store.levelPointsMigrationV1?.completedAt) {
    if (!Array.isArray(store.levelPointsLedger)) {
      store.levelPointsLedger = [];
    }

    const entries: LevelPointsMigrationLog['entries'] = [];
    for (const user of Object.values(store.users || {})) {
      const keptLevel = Math.max(1, Math.floor(Number(user.userLevel) || 1));
      const assignedPoints = getCumulativePointsForLevel(keptLevel);

      user.userLevel = keptLevel;
      user.levelPoints = assignedPoints;
      user.userLevelPoints = assignedPoints;
      user.levelCoinRemainder = 0;

      entries.push({
        uid: user.uid,
        username: user.username,
        keptLevel,
        assignedPoints,
      });

      store.levelPointsLedger.unshift({
        id: `lpt_mig_${crypto.randomBytes(5).toString('hex')}`,
        uid: user.uid,
        source: 'MIGRATION',
        deltaPoints: assignedPoints,
        pointsBefore: 0,
        pointsAfter: assignedPoints,
        levelBefore: keptLevel,
        levelAfter: keptLevel,
        referenceId: 'level_points_migration_v1',
        description: `One-time migration: kept Lv.${keptLevel} with ${assignedPoints.toLocaleString()} cumulative points`,
        createdAt: nowIso,
      });
    }

    if (store.levelPointsLedger.length > 5000) {
      store.levelPointsLedger = store.levelPointsLedger.slice(0, 5000);
    }

    const log: LevelPointsMigrationLog = {
      version: 'v1',
      completedAt: nowIso,
      migratedUsersCount: entries.length,
      entries,
    };
    store.levelPointsMigrationV1 = log;
    ranAny = true;
  }

  if (!store.levelPointsMigrationV2?.completedAt) {
    if (!Array.isArray(store.levelPointsLedger)) {
      store.levelPointsLedger = [];
    }
    const entriesV2: LevelPointsMigrationLog['entries'] = [];
    for (const user of Object.values(store.users || {})) {
      const keptLevel = Math.max(1, Math.floor(Number(user.userLevel) || 1));
      const floorPoints = getCumulativePointsForLevel(keptLevel);
      const currentPoints = Math.max(0, Math.floor(Number(user.levelPoints ?? user.userLevelPoints ?? 0) || 0));
      const nextPoints = Math.max(currentPoints, floorPoints);
      const delta = Math.max(0, nextPoints - currentPoints);

      user.levelPoints = nextPoints;
      user.userLevelPoints = nextPoints;
      user.userLevel = Math.max(keptLevel, calculateLevelFromPoints(nextPoints).level);
      user.levelCoinRemainder =
        typeof user.levelCoinRemainder === 'number' && Number.isFinite(user.levelCoinRemainder) && user.levelCoinRemainder >= 0
          ? Math.floor(user.levelCoinRemainder) % LEVEL_SYSTEM_CONFIG.coinsPerLevelPoint
          : 0;

      entriesV2.push({
        uid: user.uid,
        username: user.username,
        keptLevel: user.userLevel,
        assignedPoints: nextPoints,
      });

      if (delta > 0) {
        store.levelPointsLedger.unshift({
          id: `lpt_mig2_${crypto.randomBytes(5).toString('hex')}`,
          uid: user.uid,
          source: 'MIGRATION',
          deltaPoints: delta,
          pointsBefore: currentPoints,
          pointsAfter: nextPoints,
          levelBefore: keptLevel,
          levelAfter: user.userLevel,
          referenceId: 'level_points_migration_v2',
          description: `V2 threshold alignment: preserved Lv.${user.userLevel} at ${nextPoints.toLocaleString()} points`,
          createdAt: nowIso,
        });
      }
    }

    for (const room of Object.values(store.rooms || {})) {
      const keptRoomLevel = Math.max(1, Math.floor(Number(room.roomLevel) || 1));
      const currentRoomPts = Math.max(0, Math.floor(Number(room.roomLevelPoints ?? room.roomXp ?? 0) || 0));
      const floorRoomPts = getEffectiveCumulativeRoomPointsForLevel(keptRoomLevel, store.roomLevelConfig);
      const nextRoomPts = Math.max(currentRoomPts, floorRoomPts);
      room.roomLevelPoints = nextRoomPts;
      room.roomXp = nextRoomPts;
      room.roomLevel = Math.max(
        keptRoomLevel,
        calculateRoomLevelFromPoints(nextRoomPts, store.roomLevelConfig).level
      );
      room.roomLevelCoinRemainder =
        typeof room.roomLevelCoinRemainder === 'number' &&
        Number.isFinite(room.roomLevelCoinRemainder) &&
        room.roomLevelCoinRemainder >= 0
          ? Math.floor(room.roomLevelCoinRemainder) % ROOM_LEVEL_SYSTEM_CONFIG.coinsPerRoomLevelPoint
          : 0;
      const isCpRoom = Boolean(room.isWeddingRoom || room.marriageId || room.weddingId);
      room.roleLimits = getRoomRoleLimitsForLevel(room.roomLevel, isCpRoom);
    }

    if (store.levelPointsLedger.length > 5000) {
      store.levelPointsLedger = store.levelPointsLedger.slice(0, 5000);
    }

    const logV2: LevelPointsMigrationLog = {
      version: 'v1',
      completedAt: nowIso,
      migratedUsersCount: entriesV2.length,
      entries: entriesV2,
    };
    store.levelPointsMigrationV2 = logV2;
    ranAny = true;

    console.info(
      `[LEVEL_MIGRATION_V2] Completed user & room level alignment for ${entriesV2.length} user(s) at ${nowIso}.`
    );
  } else {
    for (const user of Object.values(store.users || {})) {
      ensureUserPointsInitialized(user);
    }
    for (const room of Object.values(store.rooms || {})) {
      ensureRoomPointsInitialized(room, store.roomLevelConfig);
    }
  }

  return {
    ran: ranAny,
    log: store.levelPointsMigrationV2 || store.levelPointsMigrationV1!,
  };
}

