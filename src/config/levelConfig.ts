/**
 * RIVO Infinite Points-Based User & Room Level System Configuration
 *
 * Single source of truth shared between backend and frontend (pure, zero browser side effects).
 * Both User Level and Room Level start at Lv.1 with NO max cap (1 -> infinity),
 * strictly independent of VIP and Charm.
 *
 * 1) USER LEVEL PROGRESSION:
 *   pointsForNextLevel(n) = basePointsForLevel2 + (n - 1) * levelStep
 *   With basePointsForLevel2 = 50, levelStep = 10:
 *     - Lv.1 -> Lv.2: 50 points   (cumulative 50)
 *     - Lv.2 -> Lv.3: 60 points   (cumulative 110)
 *     - Lv.3 -> Lv.4: 70 points   (cumulative 180)
 *     - Lv.n -> Lv.n+1: 50 + (n - 1) * 10 points
 *
 * 2) ROOM LEVEL PROGRESSION:
 *   roomPointsForNextLevel(n) = basePointsForLevel2 + (n - 1) * levelStep
 *   With basePointsForLevel2 = 20,000, levelStep = 10,000:
 *     - Lv.1 -> Lv.2: 20,000 points  (cumulative 20,000)
 *     - Lv.2 -> Lv.3: 30,000 points  (cumulative 50,000)
 *     - Lv.3 -> Lv.4: 40,000 points  (cumulative 90,000)
 *     - Lv.n -> Lv.n+1: 20,000 + (n - 1) * 10,000 points
 *
 * 3) GIFTING CONVERSION (SHARED):
 *   - 100 RIVO Coins spent on a completed gift transaction = 1 Level Point (running remainder carries over)
 *   - User Level points go ONLY to the sender on non-self gifts (never to the gift receiver)
 *   - Room Level points go ONLY to the specific room where the gift transaction happened
 */

export const LEVEL_SYSTEM_CONFIG = {
  /** Points required to advance from User Level 1 to User Level 2 */
  basePointsForLevel2: 50,
  /** Additional points added per level beyond Lv.1->Lv.2: 50 + (n - 1) * 10 */
  levelStep: 10,
  /** RIVO Coins spent on eligible sent gifts required for 1 User Level point */
  coinsPerLevelPoint: 100,
  /** Hard cap on bonus level points earnable from daily tasks per IST day */
  maxDailyTaskBonusPoints: 10,
  /** Default bonus level points per daily task (1–3 each, total 10/day) */
  dailyTaskBonusPoints: {
    follow_room: 1,
    send_message: 2,
    play_game: 2,
    room_stay_10m: 2,
    send_gift: 3,
  } as Readonly<Record<string, number>>,
  /** Optional small crown icon beside level at Lv.10 (bronze), 30 (silver), 60 (gold), 100 (diamond) */
  levelCrownEnabled: false,
} as const;

export const ROOM_LEVEL_SYSTEM_CONFIG = {
  /** Points required to advance from Room Level 1 to Room Level 2 */
  basePointsForLevel2: 20_000,
  /** Additional points added per room level beyond Lv.1->Lv.2: 20,000 + (n - 1) * 10,000 */
  levelStep: 10_000,
  /** RIVO Coins spent inside a room required for 1 Room Level point */
  coinsPerRoomLevelPoint: 100,
} as const;

export type LevelCrownTier = 'NONE' | 'BRONZE' | 'SILVER' | 'GOLD' | 'DIAMOND';

export function getLevelCrownTier(level: number): LevelCrownTier {
  const n = Math.max(1, Math.floor(Number(level) || 1));
  if (n >= 100) return 'DIAMOND';
  if (n >= 60) return 'GOLD';
  if (n >= 30) return 'SILVER';
  if (n >= 10) return 'BRONZE';
  return 'NONE';
}

/**
 * Points required to advance FROM user level `n` TO level `n + 1`:
 *   50 + (n - 1) * 10   (Lv.1->2: 50, Lv.2->3: 60, Lv.3->4: 70, ...)
 */
export function pointsForNextLevel(
  level: number,
  levelStep: number = LEVEL_SYSTEM_CONFIG.levelStep,
  basePointsForLevel2: number = LEVEL_SYSTEM_CONFIG.basePointsForLevel2
): number {
  const n = Math.max(1, Math.floor(Number(level) || 1));
  const base = Math.max(1, Math.floor(Number(basePointsForLevel2) || LEVEL_SYSTEM_CONFIG.basePointsForLevel2));
  const step = Math.max(1, Math.floor(Number(levelStep) || LEVEL_SYSTEM_CONFIG.levelStep));
  return base + (n - 1) * step;
}

/**
 * Total cumulative points required to reach user `level` (Level 1 = 0 points).
 * Sum for k = 1 .. level - 1 of (base + (k - 1) * step):
 *   (level - 1) * (2 * base + (level - 2) * step) / 2
 * Default (base=50, step=10): 5 * (level - 1) * (level + 8)
 *   - Lv.1: 0
 *   - Lv.2: 50
 *   - Lv.3: 110
 *   - Lv.4: 180
 */
export function getCumulativePointsForLevel(
  level: number,
  levelStep: number = LEVEL_SYSTEM_CONFIG.levelStep,
  basePointsForLevel2: number = LEVEL_SYSTEM_CONFIG.basePointsForLevel2
): number {
  const n = Math.max(1, Math.floor(Number(level) || 1));
  if (n <= 1) return 0;
  const base = Math.max(1, Math.floor(Number(basePointsForLevel2) || LEVEL_SYSTEM_CONFIG.basePointsForLevel2));
  const step = Math.max(1, Math.floor(Number(levelStep) || LEVEL_SYSTEM_CONFIG.levelStep));
  return ((n - 1) * (2 * base + (n - 2) * step)) / 2;
}

export interface LevelThresholdEntry {
  level: number;
  minPoints: number;
  nextLevelPoints: number;
  pointsRequiredInLevel: number;
}

/** First 100 preview thresholds for display tables (system itself is infinite). */
export const LEVEL_TABLE: readonly LevelThresholdEntry[] = Array.from(
  { length: 100 },
  (_, index) => {
    const level = index + 1;
    const minPoints = getCumulativePointsForLevel(level);
    const pointsRequiredInLevel = pointsForNextLevel(level);
    return {
      level,
      minPoints,
      nextLevelPoints: minPoints + pointsRequiredInLevel,
      pointsRequiredInLevel,
    };
  }
);

export interface LevelProgressInfo {
  level: number;
  totalPoints: number;
  currentLevelMinPoints: number;
  nextLevelPoints: number;
  pointsInLevel: number;
  pointsNeededForNext: number;
  pointsRemainingToNext: number;
  progressPct: number;
  crownTier: LevelCrownTier;
  isMaxLevel: false;
}

/**
 * Computes exact infinite user level (1..∞) and intra-level progress from total level points.
 * Extra points carry over naturally; a big spend jumps multiple levels in O(1) time.
 */
export function calculateLevelFromPoints(
  rawTotalPoints: number,
  levelStep: number = LEVEL_SYSTEM_CONFIG.levelStep,
  basePointsForLevel2: number = LEVEL_SYSTEM_CONFIG.basePointsForLevel2
): LevelProgressInfo {
  const totalPoints = Math.max(0, Math.floor(Number(rawTotalPoints) || 0));
  const base = Math.max(1, Math.floor(Number(basePointsForLevel2) || LEVEL_SYSTEM_CONFIG.basePointsForLevel2));
  const step = Math.max(1, Math.floor(Number(levelStep) || LEVEL_SYSTEM_CONFIG.levelStep));

  // Solve (L - 1) * (2*base + (L - 2)*step) / 2 <= totalPoints
  // => step*L^2 + (2*base - 3*step)*L + (2*step - 2*base - 2*totalPoints) <= 0
  const bCoef = 2 * base - 3 * step;
  const cCoef = 2 * step - 2 * base - 2 * totalPoints;
  const disc = Math.max(0, bCoef * bCoef - 4 * step * cCoef);
  let level = Math.max(1, Math.floor((-bCoef + Math.sqrt(disc)) / (2 * step)));

  // Guard against floating-point rounding at huge levels
  while (getCumulativePointsForLevel(level + 1, step, base) <= totalPoints) {
    level += 1;
  }
  while (level > 1 && getCumulativePointsForLevel(level, step, base) > totalPoints) {
    level -= 1;
  }

  const currentLevelMinPoints = getCumulativePointsForLevel(level, step, base);
  const pointsNeededForNext = Math.max(1, pointsForNextLevel(level, step, base));
  const nextLevelPoints = currentLevelMinPoints + pointsNeededForNext;
  const pointsInLevel = Math.max(0, totalPoints - currentLevelMinPoints);
  const pointsRemainingToNext = Math.max(0, nextLevelPoints - totalPoints);
  const progressPct = Math.max(
    0,
    Math.min(100, Math.round((pointsInLevel / pointsNeededForNext) * 100))
  );

  return {
    level,
    totalPoints,
    currentLevelMinPoints,
    nextLevelPoints,
    pointsInLevel,
    pointsNeededForNext,
    pointsRemainingToNext,
    progressPct,
    crownTier: getLevelCrownTier(level),
    isMaxLevel: false,
  };
}

/**
 * Resolves a user's canonical LevelProgressInfo from their persisted levelPoints / userLevelPoints
 * (falling back cleanly to the cumulative points of their stored userLevel if unmigrated).
 */
export function resolveUserLevelProgress(user?: {
  levelPoints?: number | null;
  userLevelPoints?: number | null;
  userLevel?: number | null;
} | null): LevelProgressInfo {
  if (!user) return calculateLevelFromPoints(0);
  const rawPts =
    typeof user.levelPoints === 'number' && Number.isFinite(user.levelPoints) && user.levelPoints >= 0
      ? user.levelPoints
      : typeof user.userLevelPoints === 'number' &&
          Number.isFinite(user.userLevelPoints) &&
          user.userLevelPoints >= 0
        ? user.userLevelPoints
        : null;
  if (rawPts !== null) {
    return calculateLevelFromPoints(rawPts);
  }
  const fallbackLevel = Math.max(1, Math.floor(Number(user.userLevel) || 1));
  return calculateLevelFromPoints(getCumulativePointsForLevel(fallbackLevel));
}

// ============================================================================
// ROOM LEVEL SYSTEM (Lv.1 -> ∞)
// ============================================================================

export interface RoomLevelCustomThreshold {
  level: number;
  requiredExp: number | null;
}

/**
 * Points required to advance FROM room level `n` TO level `n + 1`:
 *   20,000 + (n - 1) * 10,000   (Lv.1->2: 20k, Lv.2->3: 30k, Lv.3->4: 40k, ...)
 */
export function roomPointsForNextLevel(level: number): number {
  const n = Math.max(1, Math.floor(Number(level) || 1));
  return (
    ROOM_LEVEL_SYSTEM_CONFIG.basePointsForLevel2 +
    (n - 1) * ROOM_LEVEL_SYSTEM_CONFIG.levelStep
  );
}

/**
 * Total cumulative points required to reach room `level` (Level 1 = 0 points).
 * Closed-form: 5,000 * (L - 1) * (L + 2)
 *   - Lv.1: 0
 *   - Lv.2: 20,000
 *   - Lv.3: 50,000
 *   - Lv.4: 90,000
 *   - Lv.8: 350,000
 *   - Lv.10: 540,000
 */
export function getCumulativeRoomPointsForLevel(level: number): number {
  const n = Math.max(1, Math.floor(Number(level) || 1));
  if (n <= 1) return 0;
  return 5_000 * (n - 1) * (n + 2);
}

/**
 * Returns the cumulative points required for a given room level, respecting any valid
 * Admin threshold overrides for Lv.2..10 while automatically extending infinitely past Lv.10.
 */
export function getEffectiveCumulativeRoomPointsForLevel(
  level: number,
  customThresholds?: readonly RoomLevelCustomThreshold[] | null
): number {
  const n = Math.max(1, Math.floor(Number(level) || 1));
  if (n <= 1) return 0;

  if (Array.isArray(customThresholds) && customThresholds.length > 0) {
    const matched = customThresholds.find((c) => c.level === n);
    if (matched && typeof matched.requiredExp === 'number' && Number.isFinite(matched.requiredExp) && matched.requiredExp > 0) {
      return Math.floor(matched.requiredExp);
    }
    if (n > 10) {
      const lv10Matched = customThresholds.find((c) => c.level === 10);
      const lv10Base =
        lv10Matched && typeof lv10Matched.requiredExp === 'number' && Number.isFinite(lv10Matched.requiredExp) && lv10Matched.requiredExp > 0
          ? Math.floor(lv10Matched.requiredExp)
          : getCumulativeRoomPointsForLevel(10);
      return lv10Base + (getCumulativeRoomPointsForLevel(n) - getCumulativeRoomPointsForLevel(10));
    }
  }

  return getCumulativeRoomPointsForLevel(n);
}

export interface RoomLevelProgressInfo {
  level: number;
  totalPoints: number;
  currentLevelMinPoints: number;
  nextLevelPoints: number;
  pointsInLevel: number;
  pointsNeededForNext: number;
  pointsRemainingToNext: number;
  progressPct: number;
  isMaxLevel: false;
}

/**
 * Computes exact infinite room level (1..∞) and intra-level progress from total room points.
 */
export function calculateRoomLevelFromPoints(
  rawTotalPoints: number,
  customThresholds?: readonly RoomLevelCustomThreshold[] | null
): RoomLevelProgressInfo {
  const totalPoints = Math.max(0, Math.floor(Number(rawTotalPoints) || 0));

  // Fast O(1) estimate using canonical formula 5000*(L-1)*(L+2) <= pts
  let level = Math.max(1, Math.floor((-1 + Math.sqrt(9 + (4 * totalPoints) / 5_000)) / 2));

  // If custom thresholds exist for Lv.2..10, make sure we start safely if custom thresholds are smaller/larger
  if (Array.isArray(customThresholds) && customThresholds.length > 0) {
    level = 1;
    while (getEffectiveCumulativeRoomPointsForLevel(level + 1, customThresholds) <= totalPoints) {
      level += 1;
      if (level > 10) {
        // Jump efficiently past Lv.10 using closed-form delta
        const lv10Threshold = getEffectiveCumulativeRoomPointsForLevel(10, customThresholds);
        const canonicalAbove10 = lv10Threshold > getCumulativeRoomPointsForLevel(10)
          ? Math.max(0, totalPoints - (lv10Threshold - getCumulativeRoomPointsForLevel(10)))
          : totalPoints;
        level = Math.max(
          10,
          Math.floor((-1 + Math.sqrt(9 + (4 * canonicalAbove10) / 5_000)) / 2)
        );
        break;
      }
    }
  }

  while (getEffectiveCumulativeRoomPointsForLevel(level + 1, customThresholds) <= totalPoints) {
    level += 1;
  }
  while (level > 1 && getEffectiveCumulativeRoomPointsForLevel(level, customThresholds) > totalPoints) {
    level -= 1;
  }

  const currentLevelMinPoints = getEffectiveCumulativeRoomPointsForLevel(level, customThresholds);
  const nextLevelPoints = getEffectiveCumulativeRoomPointsForLevel(level + 1, customThresholds);
  const pointsNeededForNext = Math.max(1, nextLevelPoints - currentLevelMinPoints);
  const pointsInLevel = Math.max(0, totalPoints - currentLevelMinPoints);
  const pointsRemainingToNext = Math.max(0, nextLevelPoints - totalPoints);
  const progressPct = Math.max(
    0,
    Math.min(100, Math.round((pointsInLevel / pointsNeededForNext) * 100))
  );

  return {
    level,
    totalPoints,
    currentLevelMinPoints,
    nextLevelPoints,
    pointsInLevel,
    pointsNeededForNext,
    pointsRemainingToNext,
    progressPct,
    isMaxLevel: false,
  };
}

/**
 * Resolves a room's canonical RoomLevelProgressInfo from roomLevelPoints / roomXp / roomLevel.
 */
export function resolveRoomLevelProgress(
  room?: {
    roomLevelPoints?: number | null;
    roomXp?: number | null;
    roomLevel?: number | null;
  } | null,
  customThresholds?: readonly RoomLevelCustomThreshold[] | null
): RoomLevelProgressInfo {
  if (!room) return calculateRoomLevelFromPoints(0, customThresholds);
  const rawPts =
    typeof room.roomLevelPoints === 'number' &&
    Number.isFinite(room.roomLevelPoints) &&
    room.roomLevelPoints >= 0
      ? room.roomLevelPoints
      : typeof room.roomXp === 'number' && Number.isFinite(room.roomXp) && room.roomXp >= 0
        ? room.roomXp
        : null;
  if (rawPts !== null) {
    const calculated = calculateRoomLevelFromPoints(rawPts, customThresholds);
    const storedLvl = Math.max(1, Math.floor(Number(room.roomLevel) || 1));
    if (storedLvl > calculated.level) {
      // Preserve grandfathered higher level cleanly while showing its floor progress
      const floorPts = getEffectiveCumulativeRoomPointsForLevel(storedLvl, customThresholds);
      const nextPts = getEffectiveCumulativeRoomPointsForLevel(storedLvl + 1, customThresholds);
      const needed = Math.max(1, nextPts - floorPts);
      return {
        level: storedLvl,
        totalPoints: rawPts,
        currentLevelMinPoints: floorPts,
        nextLevelPoints: nextPts,
        pointsInLevel: 0,
        pointsNeededForNext: needed,
        pointsRemainingToNext: Math.max(0, nextPts - rawPts),
        progressPct: 0,
        isMaxLevel: false,
      };
    }
    return calculated;
  }
  const fallbackLevel = Math.max(1, Math.floor(Number(room.roomLevel) || 1));
  return calculateRoomLevelFromPoints(
    getEffectiveCumulativeRoomPointsForLevel(fallbackLevel, customThresholds),
    customThresholds
  );
}

