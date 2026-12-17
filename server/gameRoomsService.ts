import crypto from 'crypto';
import {
  DAILY_GAME_MISSIONS,
  GAME_MODE_RULES,
  GAME_PLATFORM_FEE_RATE,
  LUDO_RULES_CONFIG,
  PLAY_TOGETHER_GAMES,
  PLAY_TOGETHER_GAME_MAP,
  QUIZ_BATTLE_QUESTIONS,
  calculateGamePrizePool,
  calculatePaidPrizeDistribution,
  getPresetVoxelForSlot,
  sanitizeVoxelCharacterConfig,
  type PaidPrizePayoutEntry,
  type PlayTogetherGameId,
  type QuizBattleQuestion,
  type VoxelCharacterConfig,
} from '../src/config/gamesConfig.ts';
import { EMOTES_CATALOG } from '../src/config/emotesConfig.ts';
import {
  appendCoinLedger,
  awardServerFreeCoins,
  getStore,
  getWallet,
  persistStore,
  recordUserTaskActivity,
} from './store.ts';
import {
  getKartCarSpec,
  type RaceCarSelection,
} from '../src/config/kartGarageConfig.ts';
import {
  KART_RACE_TOTAL_LAPS,
  KART_TRACK_CHECKPOINTS,
  KART_TRACK_CHECKPOINT_COUNT,
  KART_TRACK_HALF_WIDTH,
  KART_TRACK_LENGTH_METERS,
  getInterpolatedTrackPose,
  getStartingGridSlotPose,
  projectPointOntoTrack,
} from '../src/config/kartTrackConfig.ts';
import { getRaceCarSelectionForUser } from './kartGarageService.ts';
import {
  buildSpaceTraitorMovementSnapshot,
  createSpaceTraitorState,
  processSpaceTraitorAction,
  processSpaceTraitorMove,
  serializeSpaceTraitorForViewer,
  tickSpaceTraitorState,
  type SpaceMovePacket,
  type SpaceTraitorRoomState,
} from './spaceTraitorService.ts';

export type GameRoomMode = 'FREE' | 'PAID';
export type GameRoomStatus = 'WAITING' | 'PLAYING' | 'COMING_SOON' | 'FINISHED' | 'CANCELLED';
export type LudoColor = 'red' | 'blue' | 'green' | 'yellow';

export interface GameRoomPlayer {
  uid: string;
  rivoId: string;
  username: string;
  avatarUrl: string;
  frameId: string;
  vipLevel: number;
  level?: number;
  isReady: boolean;
  isHost: boolean;
  isBot?: boolean;
  botLabel?: string;
  teamId?: 'A' | 'B';
  isOffline?: boolean;
  offlineSinceMs?: number | null;
  forfeited?: boolean;
  paidCoins: number;
  score: number;
  color?: LudoColor;
  voxelCharacter?: VoxelCharacterConfig;
  selectedCar?: RaceCarSelection;
  joinedAt: string;
}

export interface GameLobbyChatMessage {
  id: string;
  uid: string;
  username: string;
  text: string;
  createdAt: string;
}

export interface GameLobbyEmoteEvent {
  id: string;
  uid: string;
  username: string;
  emoteId: string;
  createdAt: number;
}

export interface LudoLastMove {
  seq: number;
  uid: string;
  tokenIndex: number;
  fromPos: number;
  toPos: number;
  roll: number;
  captured: { uid: string; tokenIndex: number; fromPos: number }[];
  reachedHome: boolean;
  autoPlayed?: boolean;
}

export interface LudoGameState {
  turnIndex: number;
  diceValue: number | null;
  phase: 'ROLL' | 'MOVE' | 'FINISHED';
  tokensByUid: Record<string, [number, number, number, number]>;
  colorsByUid: Record<string, LudoColor>;
  movableTokenIndices: number[];
  consecutiveSixes: number;
  lastAction: string;
  rollCount: number;
  winnerUid: string | null;
  turnStartedAtMs: number;
  turnDurationMs: number;
  lastMove: LudoLastMove | null;
}

export interface QuizRoundAnswer {
  optionIndex: number;
  isCorrect: boolean;
  pointsEarned: number;
  elapsedMs: number;
}

export interface QuizBattleState {
  totalRounds: number;
  currentRound: number;
  phase: 'QUESTION' | 'REVEAL' | 'FINISHED';
  roundStartedAtMs: number;
  roundDurationMs: number;
  questions: QuizBattleQuestion[];
  answersByRound: Record<number, Record<string, QuizRoundAnswer>>;
  lastSummary: string;
  winnerUid: string | null;
}

export interface ArcadeGameState {
  kind: PlayTogetherGameId;
  round: number;
  maxRounds: number;
  turnIndex: number;
  phase: 'ACTIVE' | 'MEETING' | 'FINISHED';
  lastAction: string;
  winnerUid: string | null;
  data: Record<string, any>;
}

export interface KartRaceRacerState {
  uid: string;
  username: string;
  isBot: boolean;
  carId: RaceCarSelection['carId'];
  paintId: RaceCarSelection['paintId'];
  slotIndex: number;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  steer: number;
  drifting: boolean;
  nitroActive: boolean;
  lap: number;
  nextCheckpoint: number;
  passedCheckpointsOnLap: number;
  trackT: number;
  totalProgress: number;
  finishedAtMs: number | null;
  finishRank: number | null;
  lastUpdateMs: number;
  botLaneBias?: number;
  botPaceMul?: number;
}

export interface KartRaceRoomState {
  phase: 'COUNTDOWN' | 'RACING' | 'FINISHED';
  totalLaps: number;
  countdownEndsAtMs: number;
  raceStartedAtMs: number;
  firstFinishAtMs: number | null;
  finishGraceMs: number;
  racers: Record<string, KartRaceRacerState>;
  finishOrder: string[];
  liveOrder: string[];
}

export interface GameRoomRecord {
  id: string;
  roomCode: string;
  title: string;
  gameId: PlayTogetherGameId;
  mode: GameRoomMode;
  entryFeeCoins: number;
  platformFeeRate: number;
  totalEscrowCoins: number;
  prizePoolCoins: number;
  platformFeeCoins: number;
  minPlayers: number;
  maxPlayers: number;
  timeLimitSec: number;
  isPractice: boolean;
  isPrivate: boolean;
  hasPassword: boolean;
  passwordHash: string | null;
  hostUid: string;
  status: GameRoomStatus;
  players: GameRoomPlayer[];
  invitedUids: string[];
  lobbyMessages: GameLobbyChatMessage[];
  lobbyEmotes: GameLobbyEmoteEvent[];
  ludo: LudoGameState | null;
  quiz: QuizBattleState | null;
  arcade: ArcadeGameState | null;
  kartRace: KartRaceRoomState | null;
  spaceTraitor: SpaceTraitorRoomState | null;
  winnerUid: string | null;
  winnerName: string | null;
  payoutCoins: number;
  payouts: PaidPrizePayoutEntry[];
  streakBonusCoins: number;
  winnerStreakCount: number;
  xpAwardedByUid: Record<string, number>;
  cancelReason: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  updatedAt: string;
}

export interface WeeklyLeaderEntry {
  uid: string;
  username: string;
  avatarUrl: string;
  wins: number;
  points: number;
  bestScore: number;
  prizesWonCoins: number;
}

const liveGameRooms = new Map<string, GameRoomRecord>();

const LUDO_COLORS: LudoColor[] = ['red', 'blue', 'green', 'yellow'];
const LUDO_START_OFFSETS: Record<LudoColor, number> = {
  red: 0,
  blue: 13,
  green: 26,
  yellow: 39,
};
const LUDO_SAFE_GLOBAL_TILES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
const VALID_EMOTE_IDS = new Set(EMOTES_CATALOG.map((e) => e.id));

function getUtcDayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function getIsoWeekKey(d = new Date()): string {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function getOrCreateUserGameProfile(uid: string) {
  const store = getStore();
  if (!store.gameProfiles) store.gameProfiles = {};
  const today = getUtcDayKey();
  let prof = store.gameProfiles[uid];
  if (!prof) {
    prof = {
      dayKey: today,
      playedToday: 0,
      wonToday: 0,
      claimedMissionIds: [],
      currentWinStreak: 0,
      bestWinStreak: 0,
      streakBonusDayKey: today,
      streakBonusEarnedToday: 0,
    };
    store.gameProfiles[uid] = prof;
  }
  if (prof.dayKey !== today) {
    prof.dayKey = today;
    prof.playedToday = 0;
    prof.wonToday = 0;
    prof.claimedMissionIds = [];
  }
  if (prof.streakBonusDayKey !== today) {
    prof.streakBonusDayKey = today;
    prof.streakBonusEarnedToday = 0;
  }
  return prof;
}

export function getUserVoxelCharacter(uid: string, fallbackSlot = 0): VoxelCharacterConfig {
  const prof = getOrCreateUserGameProfile(uid);
  return sanitizeVoxelCharacterConfig(prof.voxelCharacter, fallbackSlot);
}

export function saveUserVoxelCharacter(uid: string, rawConfig: unknown): VoxelCharacterConfig {
  const prof = getOrCreateUserGameProfile(uid);
  const clean = sanitizeVoxelCharacterConfig(rawConfig, 0);
  prof.voxelCharacter = clean as unknown as Record<string, unknown>;
  // Also refresh character on any active lobbies the user is currently seated in
  for (const room of liveGameRooms.values()) {
    const p = room.players.find((pl) => pl.uid === uid);
    if (p) p.voxelCharacter = clean;
  }
  persistStore();
  return clean;
}

export function toggleUserFavoriteGame(uid: string, gameId: PlayTogetherGameId): { favoriteGameIds: string[]; isFavorite: boolean } {
  if (!PLAY_TOGETHER_GAME_MAP[gameId]) {
    throw new Error('Invalid game ID.');
  }
  const prof = getOrCreateUserGameProfile(uid);
  const current = Array.isArray(prof.favoriteGameIds) ? [...prof.favoriteGameIds] : [];
  const idx = current.indexOf(gameId);
  let isFavorite = false;
  if (idx >= 0) {
    current.splice(idx, 1);
    isFavorite = false;
  } else {
    current.push(gameId);
    isFavorite = true;
  }
  prof.favoriteGameIds = current;
  persistStore();
  return { favoriteGameIds: current, isFavorite };
}

export function getWeeklyGameLeaderboard(gameId: PlayTogetherGameId, limit = 20): WeeklyLeaderEntry[] {
  const store = getStore();
  const weekKey = getIsoWeekKey();
  const gameBucket = store.weeklyGameLeaderboard?.[weekKey]?.[gameId];
  if (!gameBucket) return [];
  return Object.values(gameBucket)
    .map((e) => ({
      uid: e.uid,
      username: e.username,
      avatarUrl: e.avatarUrl,
      wins: e.wins,
      points: e.points,
      bestScore: e.bestScore,
      prizesWonCoins: Math.max(0, Math.floor(Number(e.prizesWonCoins || 0))),
    }))
    .sort((a, b) => b.wins - a.wins || b.prizesWonCoins - a.prizesWonCoins || b.points - a.points || b.bestScore - a.bestScore)
    .slice(0, limit);
}

export function getAllWeeklyTop3Leaderboards(): Record<PlayTogetherGameId, WeeklyLeaderEntry[]> {
  const out = {} as Record<PlayTogetherGameId, WeeklyLeaderEntry[]>;
  for (const spec of PLAY_TOGETHER_GAMES) {
    out[spec.id] = getWeeklyGameLeaderboard(spec.id, 3);
  }
  return out;
}

function recordWeeklyLeaderboardMatch(room: GameRoomRecord, winnerUid: string, totalWinnerPrizeCoins: number) {
  if (room.isPractice) return;
  const store = getStore();
  if (!store.weeklyGameLeaderboard) store.weeklyGameLeaderboard = {};
  const weekKey = getIsoWeekKey();
  if (!store.weeklyGameLeaderboard[weekKey]) store.weeklyGameLeaderboard[weekKey] = {};
  if (!store.weeklyGameLeaderboard[weekKey][room.gameId]) {
    store.weeklyGameLeaderboard[weekKey][room.gameId] = {};
  }
  const bucket = store.weeklyGameLeaderboard[weekKey][room.gameId];

  for (const p of room.players) {
    if (p.isBot) continue;
    const isWinner = p.uid === winnerUid;
    const existing = bucket[p.uid] || {
      uid: p.uid,
      username: p.username,
      avatarUrl: p.avatarUrl,
      wins: 0,
      points: 0,
      bestScore: 0,
      prizesWonCoins: 0,
    };
    existing.username = p.username;
    existing.avatarUrl = p.avatarUrl;
    if (isWinner) {
      existing.wins += 1;
      existing.prizesWonCoins = Math.max(0, Number(existing.prizesWonCoins || 0)) + Math.max(0, totalWinnerPrizeCoins);
    }
    existing.points += Math.max(10, p.score + (isWinner ? 100 : 0));
    existing.bestScore = Math.max(existing.bestScore, p.score);
    bucket[p.uid] = existing;
  }
}

export function getUserGameHubMeta(uid: string) {
  const prof = getOrCreateUserGameProfile(uid);
  const missions = DAILY_GAME_MISSIONS.map((m) => {
    const progress = m.metric === 'won' ? prof.wonToday : prof.playedToday;
    const claimed = prof.claimedMissionIds.includes(m.id);
    return {
      id: m.id,
      title: m.title,
      description: m.description,
      metric: m.metric,
      target: m.target,
      rewardCoins: m.rewardCoins,
      progress: Math.min(m.target, progress),
      claimed,
      claimable: !claimed && progress >= m.target,
    };
  });

  return {
    playedToday: prof.playedToday,
    wonToday: prof.wonToday,
    currentWinStreak: prof.currentWinStreak,
    bestWinStreak: prof.bestWinStreak,
    streakBonusEarnedToday: prof.streakBonusEarnedToday,
    streakBonusDailyCap: 0,
    missions,
    favoriteGameIds: Array.isArray(prof.favoriteGameIds) ? prof.favoriteGameIds : [],
    voxelCharacter: getUserVoxelCharacter(uid, 0),
    weeklyLeaderboards: getAllWeeklyTop3Leaderboards(),
  };
}

export function claimDailyGameMission(uid: string, missionId: string) {
  const spec = DAILY_GAME_MISSIONS.find((m) => m.id === missionId);
  if (!spec) {
    throw new Error('Daily game mission not found.');
  }
  const prof = getOrCreateUserGameProfile(uid);
  if (prof.claimedMissionIds.includes(spec.id)) {
    throw new Error('You already claimed this daily mission reward.');
  }
  const progress = spec.metric === 'won' ? prof.wonToday : prof.playedToday;
  if (progress < spec.target) {
    throw new Error(`Progress ${progress}/${spec.target} — complete the mission first.`);
  }

  const award = awardServerFreeCoins({
    uid,
    source: `game_daily_mission_${spec.id}`,
    requestedCoins: spec.rewardCoins,
    ledgerType: 'GAME_MISSION_REWARD',
    walletTxType: 'GAME_MISSION_REWARD',
    referenceId: spec.id,
    idempotencyKey: `game_mission_${prof.dayKey}_${spec.id}_${uid}`,
    description: `Daily Game Mission: ${spec.title} (+${spec.rewardCoins} RIVO Coins)`,
    oneClaimPerSourcePerDay: true,
    throwOnCapReached: true,
  });
  prof.claimedMissionIds.push(spec.id);
  persistStore();

  return {
    ok: true,
    missionId: spec.id,
    rewardCoins: award.coinsAwarded,
    walletBalance: award.wallet.balance,
    hubMeta: getUserGameHubMeta(uid),
  };
}

export function getLiveGameOnlineCounts(): Record<string, number> {
  const counts: Record<string, number> = {};
  PLAY_TOGETHER_GAMES.forEach((g, idx) => {
    counts[g.id] = 14 + ((idx * 9) % 23);
  });
  for (const room of liveGameRooms.values()) {
    if (room.status === 'WAITING' || room.status === 'PLAYING') {
      counts[room.gameId] = (counts[room.gameId] || 0) + room.players.length;
    }
  }
  return counts;
}

function hashRoomPassword(raw: string): string {
  return crypto.createHash('sha256').update(`rivo_gr_${raw.trim()}`).digest('hex');
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[crypto.randomInt(0, chars.length)];
  }
  return code;
}

function recalculateEscrow(room: GameRoomRecord) {
  const totalEscrow = room.players.reduce((sum, p) => sum + Math.max(0, p.paidCoins), 0);
  const calc = calculateGamePrizePool(
    room.entryFeeCoins,
    room.players.filter((p) => p.paidCoins > 0).length
  );
  room.totalEscrowCoins = totalEscrow;
  room.prizePoolCoins = totalEscrow > 0 ? Math.floor(totalEscrow * (1 - GAME_PLATFORM_FEE_RATE)) : calc.winnerPrize;
  room.platformFeeCoins = Math.max(0, totalEscrow - room.prizePoolCoins);
}

function deductEntryFee(uid: string, room: GameRoomRecord, idempotencySuffix: string): number {
  if (room.mode !== 'PAID' || room.entryFeeCoins <= 0) return 0;
  const wallet = getWallet(uid);
  if (wallet.balance < room.entryFeeCoins) {
    throw new Error(
      `Insufficient coins. Need ${room.entryFeeCoins.toLocaleString()} coins to join (available: ${wallet.balance.toLocaleString()}).`
    );
  }
  const now = new Date().toISOString();
  const before = wallet.balance;
  wallet.balance -= room.entryFeeCoins;
  wallet.totalSpent += room.entryFeeCoins;
  wallet.updatedAt = now;

  const store = getStore();
  store.walletTransactions.unshift({
    id: `wtx_${crypto.randomBytes(6).toString('hex')}`,
    uid,
    type: 'GAME_ENTRY',
    amount: -room.entryFeeCoins,
    balanceBefore: before,
    balanceAfter: wallet.balance,
    idempotencyKey: `game_room_entry_${room.id}_${uid}_${idempotencySuffix}`,
    referenceId: room.id,
    description: `Paid entry fee for ${room.title} (${room.roomCode})`,
    createdAt: now,
  });
  appendCoinLedger({
    userId: uid,
    amount: -room.entryFeeCoins,
    balanceAfter: wallet.balance,
    type: 'GAME_ENTRY',
    reference: room.id,
    description: `Paid entry fee for ${room.title} (${room.roomCode})`,
    time: now,
  });
  return room.entryFeeCoins;
}

function refundEntryFee(uid: string, amount: number, room: GameRoomRecord, reason: string) {
  if (amount <= 0) return;
  const wallet = getWallet(uid);
  const now = new Date().toISOString();
  const before = wallet.balance;
  wallet.balance += amount;
  wallet.updatedAt = now;

  const store = getStore();
  store.walletTransactions.unshift({
    id: `wtx_${crypto.randomBytes(6).toString('hex')}`,
    uid,
    type: 'GAME_REFUND',
    amount,
    balanceBefore: before,
    balanceAfter: wallet.balance,
    idempotencyKey: `game_room_refund_${room.id}_${uid}_${crypto.randomBytes(4).toString('hex')}`,
    referenceId: room.id,
    description: `Full refund (${amount.toLocaleString()} RIVO Coins) — ${reason} (${room.roomCode})`,
    createdAt: now,
  });
  appendCoinLedger({
    userId: uid,
    amount,
    balanceAfter: wallet.balance,
    type: 'GAME_REFUND',
    reference: room.id,
    description: `Refund — ${reason} (${room.roomCode})`,
    time: now,
  });
}

function assignBoardTeams(room: GameRoomRecord) {
  const spec = PLAY_TOGETHER_GAME_MAP[room.gameId];
  if (!spec?.supportsTeams) {
    room.players.forEach((p) => {
      delete p.teamId;
    });
    return;
  }
  if (room.players.length >= 4) {
    room.players.forEach((p, idx) => {
      p.teamId = idx % 2 === 0 ? 'A' : 'B';
    });
  } else {
    room.players.forEach((p) => {
      delete p.teamId;
    });
  }
}

function awardMatchXp(uid: string, deltaXp: number, nowIso: string): number {
  const store = getStore();
  const user = store.users[uid];
  if (!user || deltaXp <= 0) return 0;
  // User levels are earned strictly from gift spend (1 pt / 100 coins) & daily tasks (max 10/day).
  user.lastMeaningfulActivityAt = nowIso;
  user.updatedAt = nowIso;
  return 0;
}

function buildRankedPlayersForPayout(room: GameRoomRecord, winnerUid: string): GameRoomPlayer[] {
  if (room.gameId === 'kart_smash' && room.kartRace) {
    const kr = room.kartRace;
    const orderedUids: string[] = [];
    for (const uid of kr.finishOrder) {
      if (!orderedUids.includes(uid)) orderedUids.push(uid);
    }
    const remaining = room.players
      .filter((p) => !orderedUids.includes(p.uid))
      .sort((a, b) => {
        if (Boolean(a.forfeited) !== Boolean(b.forfeited)) {
          return a.forfeited ? 1 : -1;
        }
        const pa = kr.racers[a.uid]?.totalProgress ?? -1;
        const pb = kr.racers[b.uid]?.totalProgress ?? -1;
        return pb - pa;
      });
    for (const p of remaining) orderedUids.push(p.uid);
    const out: GameRoomPlayer[] = [];
    for (const uid of orderedUids) {
      const found = room.players.find((p) => p.uid === uid);
      if (found) out.push(found);
    }
    if (out.length > 0) return out;
  }

  const winner = room.players.find((p) => p.uid === winnerUid) || room.players[0];
  if (!winner) return [];
  const rest = room.players
    .filter((p) => p.uid !== winner.uid)
    .sort((a, b) => {
      if (Boolean(a.forfeited) !== Boolean(b.forfeited)) {
        return a.forfeited ? 1 : -1;
      }
      if (room.gameId === 'ludo_royale' && room.ludo) {
        const at = room.ludo.tokensByUid[a.uid] || [-1, -1, -1, -1];
        const bt = room.ludo.tokensByUid[b.uid] || [-1, -1, -1, -1];
        const aHome = at.filter((t) => t === 57).length;
        const bHome = bt.filter((t) => t === 57).length;
        if (bHome !== aHome) return bHome - aHome;
        const aProg = at.reduce((s, t) => s + Math.max(0, t + 1), 0);
        const bProg = bt.reduce((s, t) => s + Math.max(0, t + 1), 0);
        if (bProg !== aProg) return bProg - aProg;
      }
      return b.score - a.score;
    });
  return [winner, ...rest];
}

function payoutWinner(
  room: GameRoomRecord,
  winnerUid: string,
  options?: { singleWinnerOnly?: boolean }
) {
  const winner = room.players.find((p) => p.uid === winnerUid) || room.players[0];
  if (!winner) return;

  recalculateEscrow(room);
  const now = new Date().toISOString();
  room.status = 'FINISHED';
  room.winnerUid = winner.uid;
  room.winnerName = winner.username;
  room.finishedAt = now;
  room.updatedAt = now;

  const store = getStore();
  const spec = PLAY_TOGETHER_GAME_MAP[room.gameId];
  const hasPositions = Boolean(spec?.hasPositions) && !options?.singleWinnerOnly;

  // Award XP & Daily-Task progress to every REAL player in BOTH Free and Paid modes
  const xpAwardedByUid: Record<string, number> = {};
  let winnerStreakCount = 0;

  for (const p of room.players) {
    if (p.isBot) continue;
    const isWin = p.uid === winner.uid;
    const xpGain = isWin ? GAME_MODE_RULES.xpRewards.winnerXp : GAME_MODE_RULES.xpRewards.participantXp;
    const awarded = awardMatchXp(p.uid, xpGain, now);
    if (awarded > 0) {
      xpAwardedByUid[p.uid] = awarded;
    }

    // Daily tasks progress (RIVO global tasks + daily game missions progress)
    recordUserTaskActivity(p.uid, 'gamesPlayed', 1);
    const prof = getOrCreateUserGameProfile(p.uid);
    prof.playedToday += 1;
    if (isWin) {
      prof.wonToday += 1;
      prof.currentWinStreak += 1;
      prof.bestWinStreak = Math.max(prof.bestWinStreak, prof.currentWinStreak);
      winnerStreakCount = prof.currentWinStreak;
    } else {
      prof.currentWinStreak = 0;
    }
  }

  room.xpAwardedByUid = xpAwardedByUid;
  room.streakBonusCoins = 0;
  room.winnerStreakCount = winnerStreakCount;

  // FREE MODE IS PRACTICE ONLY: NO RIVO Coins given or taken, NO coin prizes, NO coin rewards
  if (room.mode !== 'PAID' || room.isPractice) {
    room.payoutCoins = 0;
    room.payouts = [];
    if (!room.isPractice) {
      recordWeeklyLeaderboardMatch(room, winner.uid, 0);
    }
    persistStore();
    return;
  }

  // PAID MODE: real players only, prize pool = totalFees - 10%, split by finishing position
  const rankedRealPlayers = buildRankedPlayersForPayout(room, winner.uid).filter((p) => !p.isBot);
  const paidPlayersCount = room.players.filter((p) => !p.isBot && p.paidCoins > 0).length;
  const dist = calculatePaidPrizeDistribution({
    entryFeeCoins: room.entryFeeCoins,
    paidPlayerCount: paidPlayersCount > 0 ? paidPlayersCount : rankedRealPlayers.length,
    rankedPlayers: rankedRealPlayers.map((p) => ({ uid: p.uid, username: p.username })),
    hasPositions,
  });

  let totalDistributed = 0;
  const finalPayouts: PaidPrizePayoutEntry[] = [];

  for (const entry of dist.payouts) {
    if (entry.coins <= 0) continue;
    const idempotencyKey = `game_room_prize_${room.id}_${entry.uid}_pos${entry.position}`;
    const alreadyCredited = store.walletTransactions.some(
      (tx) => tx.idempotencyKey === idempotencyKey
    );
    if (alreadyCredited) {
      finalPayouts.push(entry);
      totalDistributed += entry.coins;
      continue;
    }

    const wallet = getWallet(entry.uid);
    const before = wallet.balance;
    wallet.balance += entry.coins;
    wallet.updatedAt = now;

    const placeLabel =
      entry.position === 1 ? '1st place' : entry.position === 2 ? '2nd place' : `${entry.position}rd place`;

    store.walletTransactions.unshift({
      id: `wtx_${crypto.randomBytes(6).toString('hex')}`,
      uid: entry.uid,
      type: 'GAME_PRIZE',
      amount: entry.coins,
      balanceBefore: before,
      balanceAfter: wallet.balance,
      idempotencyKey,
      referenceId: room.id,
      description: `${placeLabel} (${entry.sharePct}%) in ${room.title} (${entry.coins.toLocaleString()} RIVO Coins after 10% platform fee)`,
      createdAt: now,
    });
    appendCoinLedger({
      userId: entry.uid,
      amount: entry.coins,
      balanceAfter: wallet.balance,
      type: 'GAME_PRIZE',
      reference: room.id,
      description: `${placeLabel} in ${room.title} paid match`,
      time: now,
    });
    finalPayouts.push(entry);
    totalDistributed += entry.coins;
  }

  // Mark escrowed fees settled so they cannot be refunded post-payout
  for (const p of room.players) {
    p.paidCoins = 0;
  }

  room.payoutCoins = totalDistributed;
  room.payouts = finalPayouts;

  const firstPlaceCoins = finalPayouts[0]?.coins || 0;
  recordWeeklyLeaderboardMatch(room, winner.uid, firstPlaceCoins);

  store.gameMatches.unshift({
    id: `gm_${crypto.randomBytes(5).toString('hex')}`,
    gameType: room.gameId,
    roomCode: room.roomCode,
    isPrivate: room.isPrivate,
    visibility: room.isPrivate ? 'PRIVATE' : 'PUBLIC',
    entryFeeCoins: room.entryFeeCoins,
    winningPrizeCoins: totalDistributed,
    collectedPotCoins: room.totalEscrowCoins,
    platformPoolContributionCoins: room.platformFeeCoins,
    players: room.players.map((p) => ({
      uid: p.uid,
      rivoId: p.rivoId,
      username: p.username,
      avatarUrl: p.avatarUrl,
      score: p.score,
    })),
    winnerUid: winner.uid,
    winnerName: winner.username,
    winnerUids: finalPayouts.map((e) => e.uid),
    payoutPerWinnerCoins: firstPlaceCoins,
    status: 'FINISHED',
    createdAt: room.createdAt,
    finishedAt: now,
  });
  if (store.gameMatches.length > 100) {
    store.gameMatches.length = 100;
  }
  persistStore();
}

function getLudoMovableTokens(tokens: [number, number, number, number], roll: number): number[] {
  const movable: number[] = [];
  for (let i = 0; i < 4; i++) {
    const pos = tokens[i];
    if (pos === -1) {
      if (roll === 6) movable.push(i);
    } else if (pos < 57 && pos + roll <= 57) {
      movable.push(i);
    }
  }
  return movable;
}

function getNextActiveLudoTurnIndex(room: GameRoomRecord, currentIndex: number): number {
  const count = room.players.length;
  if (count === 0) return 0;
  for (let step = 1; step <= count; step++) {
    const idx = (currentIndex + step) % count;
    if (!room.players[idx]?.forfeited) {
      return idx;
    }
  }
  return (currentIndex + 1) % count;
}

function createLudoState(players: GameRoomPlayer[]): LudoGameState {
  const tokensByUid: Record<string, [number, number, number, number]> = {};
  const colorsByUid: Record<string, LudoColor> = {};
  players.forEach((p, idx) => {
    const color = LUDO_COLORS[idx % LUDO_COLORS.length];
    p.color = color;
    p.forfeited = false;
    colorsByUid[p.uid] = color;
    tokensByUid[p.uid] = [0, -1, -1, -1];
  });
  return {
    turnIndex: 0,
    diceValue: null,
    phase: 'ROLL',
    tokensByUid,
    colorsByUid,
    movableTokenIndices: [],
    consecutiveSixes: 0,
    lastAction: `${players[0]?.username || 'Host'} goes first — tap the dice!`,
    rollCount: 0,
    winnerUid: null,
    turnStartedAtMs: Date.now(),
    turnDurationMs: LUDO_RULES_CONFIG.turnTimeoutSec * 1000,
    lastMove: null,
  };
}

function createQuizState(timeLimitSec = 15): QuizBattleState {
  const pool = [...QUIZ_BATTLE_QUESTIONS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const selected = pool.slice(0, 6);
  const safeDurationMs = Math.max(10, Math.min(60, Math.floor(timeLimitSec || 15))) * 1000;
  return {
    totalRounds: selected.length,
    currentRound: 0,
    phase: 'QUESTION',
    roundStartedAtMs: Date.now(),
    roundDurationMs: safeDurationMs,
    questions: selected,
    answersByRound: {},
    lastSummary: 'Round 1 live! Answer quickly for up to +50 speed bonus.',
    winnerUid: null,
  };
}

function createArcadeState(gameId: PlayTogetherGameId, players: GameRoomPlayer[]): ArcadeGameState {
  const first = players[0]?.username || 'Player 1';
  if (gameId === 'space_traitor') {
    const traitorIdx = players.length > 1 ? crypto.randomInt(0, players.length) : 0;
    const roleByUid: Record<string, 'CREW' | 'TRAITOR'> = {};
    players.forEach((p, i) => {
      roleByUid[p.uid] = i === traitorIdx && players.length > 1 ? 'TRAITOR' : 'CREW';
    });
    return {
      kind: 'space_traitor',
      round: 1,
      maxRounds: 6,
      turnIndex: 0,
      phase: 'ACTIVE',
      lastAction: `Starship systems online! ${first} is up first — repair systems or scan suspects.`,
      winnerUid: null,
      data: {
        roleByUid,
        shipIntegrity: 100,
        tasksCompleted: 0,
        tasksGoal: 6,
      },
    };
  }
  if (gameId === 'carrom_adda') {
    return {
      kind: 'carrom_adda',
      round: 1,
      maxRounds: 6,
      turnIndex: 0,
      phase: 'ACTIVE',
      lastAction: `Carrom board dusted & ready! ${first}, line up your striker.`,
      winnerUid: null,
      data: { coinsLeft: 9, queenPocketed: false },
    };
  }
  if (gameId === 'pool_8ball') {
    return {
      kind: 'pool_8ball',
      round: 1,
      maxRounds: 6,
      turnIndex: 0,
      phase: 'ACTIVE',
      lastAction: `Rack broken! ${first}, aim your cue for the first pocket.`,
      winnerUid: null,
      data: { ballsLeft: 7, eightBallUnlocked: false },
    };
  }
  if (gameId === 'chess_duel') {
    return {
      kind: 'chess_duel',
      round: 1,
      maxRounds: 6,
      turnIndex: 0,
      phase: 'ACTIVE',
      lastAction: `Clocks started! ${first} opens with White pieces.`,
      winnerUid: null,
      data: { movesCount: 0 },
    };
  }
  if (gameId === 'lucky_fishing') {
    return {
      kind: 'lucky_fishing',
      round: 1,
      maxRounds: 5,
      turnIndex: 0,
      phase: 'ACTIVE',
      lastAction: `Lantern pier is glowing! ${first}, cast your line into the reef.`,
      winnerUid: null,
      data: { lastCatch: 'Waiting for first cast...' },
    };
  }
  return {
    kind: 'kart_smash',
    round: 1,
    maxRounds: 3,
    turnIndex: 0,
    phase: 'ACTIVE',
    lastAction: `Golden Hour Circuit grid is set!`,
    winnerUid: null,
    data: { lap: 1 },
  };
}

function sortKartLiveOrder(kr: KartRaceRoomState): string[] {
  const racers = Object.values(kr.racers);
  racers.sort((a, b) => {
    if (a.finishRank !== null && b.finishRank !== null) {
      return a.finishRank - b.finishRank;
    }
    if (a.finishRank !== null) return -1;
    if (b.finishRank !== null) return 1;
    return b.totalProgress - a.totalProgress;
  });
  return racers.map((r) => r.uid);
}

function createKartRaceState(players: GameRoomPlayer[]): KartRaceRoomState {
  const nowMs = Date.now();
  const countdownEndsAtMs = nowMs + 3400;
  const racers: Record<string, KartRaceRacerState> = {};

  players.forEach((p, idx) => {
    const selection = getRaceCarSelectionForUser(p.uid, {
      isBot: Boolean(p.isBot),
      slotIndex: idx,
    });
    p.selectedCar = selection;
    const gridPose = getStartingGridSlotPose(idx);
    racers[p.uid] = {
      uid: p.uid,
      username: p.username,
      isBot: Boolean(p.isBot),
      carId: selection.carId,
      paintId: selection.paintId,
      slotIndex: idx,
      x: gridPose.x,
      z: gridPose.z,
      yaw: gridPose.yaw,
      speed: 0,
      steer: 0,
      drifting: false,
      nitroActive: false,
      lap: 1,
      nextCheckpoint: 1,
      passedCheckpointsOnLap: 0,
      trackT: 0,
      totalProgress: -0.001 * (idx + 1),
      finishedAtMs: null,
      finishRank: null,
      lastUpdateMs: nowMs,
      botLaneBias: ((idx % 3) - 1) * 2.2,
      botPaceMul: 0.84 + (idx % 3) * 0.055,
    };
  });

  const state: KartRaceRoomState = {
    phase: 'COUNTDOWN',
    totalLaps: KART_RACE_TOTAL_LAPS,
    countdownEndsAtMs,
    raceStartedAtMs: countdownEndsAtMs,
    firstFinishAtMs: null,
    finishGraceMs: 12000,
    racers,
    finishOrder: [],
    liveOrder: players.map((p) => p.uid),
  };
  return state;
}

export function serializeGameRoomForUser(room: GameRoomRecord, viewerUid?: string) {
  let safeQuiz: Record<string, unknown> | null = null;
  if (room.quiz) {
    const currentQ = room.quiz.questions[room.quiz.currentRound] || null;
    const roundAnswers = room.quiz.answersByRound[room.quiz.currentRound] || {};
    const viewerAnswered = Boolean(viewerUid && roundAnswers[viewerUid]);
    const showCorrect = room.quiz.phase !== 'QUESTION' || viewerAnswered;
    safeQuiz = {
      totalRounds: room.quiz.totalRounds,
      currentRound: room.quiz.currentRound,
      phase: room.quiz.phase,
      roundStartedAtMs: room.quiz.roundStartedAtMs,
      roundDurationMs: room.quiz.roundDurationMs,
      lastSummary: room.quiz.lastSummary,
      winnerUid: room.quiz.winnerUid,
      answeredUids: Object.keys(roundAnswers),
      myAnswer: viewerUid ? roundAnswers[viewerUid] || null : null,
      roundAnswers: room.quiz.phase === 'REVEAL' || room.quiz.phase === 'FINISHED' ? roundAnswers : undefined,
      currentQuestion: currentQ
        ? {
            id: currentQ.id,
            category: currentQ.category,
            prompt: currentQ.prompt,
            options: currentQ.options,
            correctIndex: showCorrect ? currentQ.correctIndex : null,
          }
        : null,
    };
  }

  return {
    id: room.id,
    roomCode: room.roomCode,
    title: room.title,
    gameId: room.gameId,
    mode: room.mode,
    entryFeeCoins: room.entryFeeCoins,
    platformFeeRate: room.platformFeeRate,
    totalEscrowCoins: room.totalEscrowCoins,
    prizePoolCoins: room.prizePoolCoins,
    platformFeeCoins: room.platformFeeCoins,
    minPlayers: room.minPlayers,
    maxPlayers: room.maxPlayers,
    timeLimitSec: room.timeLimitSec,
    isPractice: room.isPractice,
    isPrivate: room.isPrivate,
    hasPassword: room.hasPassword,
    hostUid: room.hostUid,
    status: room.status,
    players: room.players,
    invitedUids: room.invitedUids,
    lobbyMessages: room.lobbyMessages.slice(-25),
    lobbyEmotes: room.lobbyEmotes.slice(-10),
    ludo: room.ludo,
    quiz: safeQuiz,
    arcade: room.arcade,
    kartRace: room.kartRace,
    spaceTraitor:
      room.spaceTraitor && viewerUid
        ? serializeSpaceTraitorForViewer(room.spaceTraitor, viewerUid, room.status === 'FINISHED')
        : null,
    winnerUid: room.winnerUid,
    winnerName: room.winnerName,
    payoutCoins: room.payoutCoins,
    payouts: room.payouts || [],
    streakBonusCoins: room.streakBonusCoins,
    winnerStreakCount: room.winnerStreakCount,
    xpAwardedByUid: room.xpAwardedByUid || {},
    weeklyTop3: getWeeklyGameLeaderboard(room.gameId, 3),
    cancelReason: room.cancelReason,
    createdAt: room.createdAt,
    startedAt: room.startedAt,
    finishedAt: room.finishedAt,
    updatedAt: room.updatedAt,
  };
}

export function listGameRooms(viewerUid?: string, gameId?: string) {
  const out: GameRoomRecord[] = [];
  for (const room of liveGameRooms.values()) {
    if (room.status === 'CANCELLED') continue;
    if (gameId && room.gameId !== gameId) continue;
    const isMember = Boolean(viewerUid && room.players.some((p) => p.uid === viewerUid));
    const isInvited = Boolean(viewerUid && room.invitedUids.includes(viewerUid));
    if (room.isPrivate && !isMember && !isInvited) continue;
    if (room.status === 'FINISHED' && !isMember) continue;
    out.push(room);
  }
  out.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return out;
}

export function getGameRoom(idOrCode: string): GameRoomRecord | null {
  const key = idOrCode.trim();
  if (!key) return null;
  if (liveGameRooms.has(key)) return liveGameRooms.get(key)!;
  const upper = key.toUpperCase();
  for (const room of liveGameRooms.values()) {
    if (room.roomCode.toUpperCase() === upper) return room;
  }
  return null;
}

export function createUserGameRoom(params: {
  gameId: PlayTogetherGameId;
  mode: GameRoomMode;
  entryFeeCoins: number;
  maxPlayers: number;
  isPrivate: boolean;
  isPractice?: boolean;
  timeLimitSec?: number;
  password?: string | null;
  title?: string | null;
  host: {
    uid: string;
    rivoId: string;
    username: string;
    avatarUrl: string;
    frameId: string;
    vipLevel: number;
    level?: number;
  };
}): GameRoomRecord {
  const spec = PLAY_TOGETHER_GAME_MAP[params.gameId];
  if (!spec) {
    throw new Error('Unknown game selected.');
  }
  const isPractice = Boolean(params.isPractice);
  if (isPractice && params.mode === 'PAID') {
    throw new Error('Paid mode only allows real players — bots and Practice mode are disabled.');
  }
  const mode: GameRoomMode = isPractice ? 'FREE' : params.mode === 'PAID' ? 'PAID' : 'FREE';
  const entryFeeCoins =
    !isPractice && mode === 'PAID'
      ? Math.max(10, Math.min(50_000, Math.floor(Number(params.entryFeeCoins) || 50)))
      : 0;
  const effectiveMinPlayers = Math.max(2, spec.minPlayers);
  const maxPlayers = isPractice
    ? effectiveMinPlayers
    : Math.max(
        effectiveMinPlayers,
        Math.min(spec.maxPlayers, Math.floor(Number(params.maxPlayers) || spec.maxPlayers))
      );
  const timeLimitSec = Math.max(
    15,
    Math.min(60, Math.floor(Number(params.timeLimitSec) || spec.defaultTimeLimitSec || 30))
  );
  const rawPassword = isPractice ? '' : String(params.password || '').trim();
  const hasPassword = rawPassword.length > 0;
  const now = new Date().toISOString();
  const roomId = `groom_${crypto.randomBytes(6).toString('hex')}`;
  const room: GameRoomRecord = {
    id: roomId,
    roomCode: generateRoomCode(),
    title: String(
      params.title ||
        (isPractice ? `Practice · ${spec.name}` : `${params.host.username}'s ${spec.name}`)
    )
      .trim()
      .slice(0, 60),
    gameId: spec.id,
    mode,
    entryFeeCoins,
    platformFeeRate: GAME_PLATFORM_FEE_RATE,
    totalEscrowCoins: 0,
    prizePoolCoins: 0,
    platformFeeCoins: 0,
    minPlayers: effectiveMinPlayers,
    maxPlayers,
    timeLimitSec,
    isPractice,
    isPrivate: Boolean(isPractice || params.isPrivate || hasPassword),
    hasPassword,
    passwordHash: hasPassword ? hashRoomPassword(rawPassword) : null,
    hostUid: params.host.uid,
    status: 'WAITING',
    players: [],
    invitedUids: [],
    lobbyMessages: [],
    lobbyEmotes: [],
    ludo: null,
    quiz: null,
    arcade: null,
    kartRace: null,
    spaceTraitor: null,
    winnerUid: null,
    winnerName: null,
    payoutCoins: 0,
    payouts: [],
    streakBonusCoins: 0,
    winnerStreakCount: 0,
    xpAwardedByUid: {},
    cancelReason: null,
    createdAt: now,
    startedAt: null,
    finishedAt: null,
    updatedAt: now,
  };

  const paidCoins = deductEntryFee(params.host.uid, room, 'create');
  room.players.push({
    uid: params.host.uid,
    rivoId: params.host.rivoId,
    username: params.host.username,
    avatarUrl: params.host.avatarUrl,
    frameId: params.host.frameId,
    vipLevel: params.host.vipLevel,
    level: Math.max(1, Math.floor(Number(params.host.level || 1))),
    isReady: true,
    isHost: true,
    isBot: false,
    isOffline: false,
    offlineSinceMs: null,
    forfeited: false,
    paidCoins,
    score: 0,
    voxelCharacter: getUserVoxelCharacter(params.host.uid, 0),
    selectedCar:
      spec.id === 'kart_smash' ? getRaceCarSelectionForUser(params.host.uid) : undefined,
    joinedAt: now,
  });

  if (isPractice) {
    // Fill seats up to spec.minPlayers with clearly labeled Practice bots (never in Paid mode)
    const botsNeeded = Math.max(1, effectiveMinPlayers - room.players.length);
    for (let i = 1; i <= botsNeeded; i++) {
      room.players.push({
        uid: `bot_${roomId}_${i}`,
        rivoId: `BOT${String(i).padStart(3, '0')}`,
        username: botsNeeded === 1 ? 'Practice Bot' : `Practice Bot ${i}`,
        avatarUrl: '',
        frameId: 'none',
        vipLevel: 0,
        level: 5,
        isReady: true,
        isHost: false,
        isBot: true,
        botLabel: GAME_MODE_RULES.free.botLabel,
        isOffline: false,
        offlineSinceMs: null,
        forfeited: false,
        paidCoins: 0,
        score: 0,
        voxelCharacter: getPresetVoxelForSlot(i + 1),
        selectedCar:
          spec.id === 'kart_smash'
            ? getRaceCarSelectionForUser(`bot_${roomId}_${i}`, { isBot: true, slotIndex: i })
            : undefined,
        joinedAt: now,
      });
    }
  }

  assignBoardTeams(room);
  recalculateEscrow(room);
  liveGameRooms.set(room.id, room);
  if (!isPractice) {
    persistStore();
  }
  return room;
}

export function findOrCreateQuickMatchRoom(params: {
  gameId: PlayTogetherGameId;
  mode?: GameRoomMode;
  entryFeeCoins?: number;
  player: {
    uid: string;
    rivoId: string;
    username: string;
    avatarUrl: string;
    frameId: string;
    vipLevel: number;
    level?: number;
  };
}): { room: GameRoomRecord; joinedExisting: boolean } {
  const spec = PLAY_TOGETHER_GAME_MAP[params.gameId];
  if (!spec) throw new Error('Unknown game selected.');
  const mode: GameRoomMode = params.mode === 'PAID' ? 'PAID' : 'FREE';
  const entryFeeCoins =
    mode === 'PAID'
      ? Math.max(10, Math.min(50_000, Math.floor(Number(params.entryFeeCoins) || spec.defaultEntryCoins || 100)))
      : 0;

  // Prefer an open public waiting room for this game & mode with the most players already waiting
  const candidates = Array.from(liveGameRooms.values())
    .filter(
      (r) =>
        r.gameId === params.gameId &&
        r.status === 'WAITING' &&
        !r.isPrivate &&
        !r.hasPassword &&
        !r.isPractice &&
        r.mode === mode &&
        r.entryFeeCoins === entryFeeCoins &&
        (r.players.some((p) => p.uid === params.player.uid) || r.players.length < r.maxPlayers)
    )
    .sort((a, b) => b.players.length - a.players.length);

  if (candidates.length > 0) {
    const target = candidates[0];
    joinUserGameRoom({ room: target, player: params.player });
    return { room: target, joinedExisting: true };
  }

  const created = createUserGameRoom({
    gameId: params.gameId,
    mode,
    entryFeeCoins,
    maxPlayers: spec.maxPlayers,
    isPrivate: false,
    isPractice: false,
    timeLimitSec: spec.defaultTimeLimitSec,
    title: `${spec.name} Quick Match`,
    host: params.player,
  });
  return { room: created, joinedExisting: false };
}

export function joinUserGameRoom(params: {
  room: GameRoomRecord;
  password?: string | null;
  player: {
    uid: string;
    rivoId: string;
    username: string;
    avatarUrl: string;
    frameId: string;
    vipLevel: number;
    level?: number;
  };
}): GameRoomRecord {
  const { room, player } = params;
  const existing = room.players.find((p) => p.uid === player.uid);
  if (existing) {
    existing.isOffline = false;
    existing.offlineSinceMs = null;
    return room;
  }
  if (room.isPractice) {
    throw new Error('Practice rooms are solo training sessions against bots.');
  }
  if (room.status !== 'WAITING') {
    throw new Error('This game room has already started or closed.');
  }
  if (room.players.length >= room.maxPlayers) {
    // In Free mode, allow replacing a Practice bot seat when a real player joins
    const botIdx = room.mode === 'FREE' ? room.players.findIndex((p) => p.isBot) : -1;
    if (botIdx !== -1) {
      room.players.splice(botIdx, 1);
    } else {
      throw new Error(`Room is full (${room.maxPlayers}/${room.maxPlayers} players).`);
    }
  }
  if (room.hasPassword && room.passwordHash) {
    const attempt = String(params.password || '').trim();
    if (!attempt || hashRoomPassword(attempt) !== room.passwordHash) {
      throw new Error('Incorrect room password.');
    }
  }

  const paidCoins = deductEntryFee(player.uid, room, `join_${Date.now()}`);
  const now = new Date().toISOString();
  room.players.push({
    uid: player.uid,
    rivoId: player.rivoId,
    username: player.username,
    avatarUrl: player.avatarUrl,
    frameId: player.frameId,
    vipLevel: player.vipLevel,
    level: Math.max(1, Math.floor(Number(player.level || 1))),
    isReady: true,
    isHost: false,
    isBot: false,
    isOffline: false,
    offlineSinceMs: null,
    forfeited: false,
    paidCoins,
    score: 0,
    voxelCharacter: getUserVoxelCharacter(player.uid, room.players.length),
    selectedCar:
      room.gameId === 'kart_smash' ? getRaceCarSelectionForUser(player.uid) : undefined,
    joinedAt: now,
  });
  assignBoardTeams(room);
  recalculateEscrow(room);
  room.updatedAt = now;
  persistStore();
  return room;
}

export function fillPracticeBotsInUserGameRoom(room: GameRoomRecord, actorUid: string): GameRoomRecord {
  if (room.hostUid !== actorUid) {
    throw new Error('Only the room host can add Practice bots.');
  }
  if (room.status !== 'WAITING') {
    throw new Error('Bots can only be added while waiting in the lobby.');
  }
  if (room.mode === 'PAID') {
    throw new Error('Paid mode only allows real players. Practice bots are only available in Free mode.');
  }
  const spec = PLAY_TOGETHER_GAME_MAP[room.gameId];
  if (!spec) throw new Error('Invalid game.');

  const targetCount = Math.max(spec.minPlayers, room.minPlayers);
  if (room.players.length >= room.maxPlayers) {
    throw new Error('Room is already full.');
  }
  const desiredCount = room.players.length < targetCount ? targetCount : room.maxPlayers;
  const now = new Date().toISOString();
  let nextBotNum = room.players.filter((p) => p.isBot).length + 1;
  while (room.players.length < desiredCount && room.players.length < room.maxPlayers) {
    room.players.push({
      uid: `bot_${room.id}_${nextBotNum}_${crypto.randomBytes(2).toString('hex')}`,
      rivoId: `BOT${String(nextBotNum).padStart(3, '0')}`,
      username: `Practice Bot ${nextBotNum}`,
      avatarUrl: '',
      frameId: 'none',
      vipLevel: 0,
      level: 5,
      isReady: true,
      isHost: false,
      isBot: true,
      botLabel: GAME_MODE_RULES.free.botLabel,
      isOffline: false,
      offlineSinceMs: null,
      forfeited: false,
      paidCoins: 0,
      score: 0,
      voxelCharacter: getPresetVoxelForSlot(room.players.length + 1),
      selectedCar:
        room.gameId === 'kart_smash'
          ? getRaceCarSelectionForUser(`bot_${nextBotNum}`, {
              isBot: true,
              slotIndex: room.players.length,
            })
          : undefined,
      joinedAt: now,
    });
    nextBotNum += 1;
  }
  assignBoardTeams(room);
  room.updatedAt = now;
  return room;
}

export function sendGameRoomChat(room: GameRoomRecord, uid: string, rawText: string): GameLobbyChatMessage {
  const player = room.players.find((p) => p.uid === uid);
  if (!player) throw new Error('Only lobby members can send chat messages.');
  const text = rawText.trim().slice(0, 120);
  if (!text) throw new Error('Message cannot be empty.');
  const entry: GameLobbyChatMessage = {
    id: `gchat_${crypto.randomBytes(4).toString('hex')}`,
    uid: player.uid,
    username: player.username,
    text,
    createdAt: new Date().toISOString(),
  };
  room.lobbyMessages.push(entry);
  if (room.lobbyMessages.length > 40) {
    room.lobbyMessages = room.lobbyMessages.slice(-40);
  }
  room.updatedAt = entry.createdAt;
  return entry;
}

export function sendGameRoomEmote(room: GameRoomRecord, uid: string, emoteId: string): GameLobbyEmoteEvent {
  const player = room.players.find((p) => p.uid === uid);
  if (!player) throw new Error('Only lobby members can send emotes.');
  if (!VALID_EMOTE_IDS.has(emoteId)) {
    throw new Error('Invalid emote selected.');
  }
  const entry: GameLobbyEmoteEvent = {
    id: `gemote_${crypto.randomBytes(4).toString('hex')}`,
    uid: player.uid,
    username: player.username,
    emoteId,
    createdAt: Date.now(),
  };
  room.lobbyEmotes.push(entry);
  if (room.lobbyEmotes.length > 15) {
    room.lobbyEmotes = room.lobbyEmotes.slice(-15);
  }
  room.updatedAt = new Date().toISOString();
  return entry;
}

export function toggleUserGameRoomReady(room: GameRoomRecord, uid: string, explicit?: boolean): GameRoomRecord {
  if (room.status !== 'WAITING') {
    throw new Error('Ready state can only be changed while waiting in the lobby.');
  }
  const player = room.players.find((p) => p.uid === uid);
  if (!player) throw new Error('You are not a member of this game room.');
  player.isReady = typeof explicit === 'boolean' ? explicit : !player.isReady;
  room.updatedAt = new Date().toISOString();
  return room;
}

export function inviteToUserGameRoom(room: GameRoomRecord, actorUid: string, targetUid: string): GameRoomRecord {
  if (!room.players.some((p) => p.uid === actorUid)) {
    throw new Error('Only players in this game room can send invites.');
  }
  if (!room.invitedUids.includes(targetUid)) {
    room.invitedUids.push(targetUid);
  }
  room.updatedAt = new Date().toISOString();
  return room;
}

export function leaveUserGameRoom(room: GameRoomRecord, uid: string): {
  refundedCoins: number;
  roomCancelled: boolean;
} {
  const idx = room.players.findIndex((p) => p.uid === uid);
  if (idx === -1) {
    return { refundedCoins: 0, roomCancelled: false };
  }
  const player = room.players[idx];
  let refundedCoins = 0;

  if (room.status === 'WAITING' || room.status === 'COMING_SOON') {
    if (player.paidCoins > 0) {
      refundEntryFee(player.uid, player.paidCoins, room, 'Left game lobby before start');
      refundedCoins = player.paidCoins;
      player.paidCoins = 0;
    }
    room.players.splice(idx, 1);
    const humanRemaining = room.players.filter((p) => !p.isBot);
    if (room.players.length === 0 || humanRemaining.length === 0) {
      room.status = 'CANCELLED';
      room.cancelReason = 'All players left the lobby';
      recalculateEscrow(room);
      room.updatedAt = new Date().toISOString();
      if (!room.isPractice) persistStore();
      return { refundedCoins, roomCancelled: true };
    }
    if (room.hostUid === uid) {
      room.hostUid = humanRemaining[0].uid;
      room.players.forEach((p) => {
        p.isHost = p.uid === room.hostUid;
        if (p.isHost) p.isReady = true;
      });
    }
    assignBoardTeams(room);
    recalculateEscrow(room);
    room.updatedAt = new Date().toISOString();
    if (!room.isPractice) persistStore();
    return { refundedCoins, roomCancelled: false };
  }

  if (room.status === 'PLAYING' && room.players.length >= 2) {
    const remaining = room.players.filter((p) => p.uid !== uid && !p.forfeited);
    if (remaining.length === 1) {
      payoutWinner(room, remaining[0].uid, { singleWinnerOnly: true });
    }
  }
  return { refundedCoins, roomCancelled: false };
}

export function cancelUserGameRoom(room: GameRoomRecord, reason = 'Cancelled by host'): {
  totalRefundedCoins: number;
  refundedCount: number;
} {
  if (room.status === 'FINISHED' || room.status === 'CANCELLED') {
    return { totalRefundedCoins: 0, refundedCount: 0 };
  }
  let totalRefundedCoins = 0;
  let refundedCount = 0;
  for (const player of room.players) {
    if (player.paidCoins > 0) {
      refundEntryFee(player.uid, player.paidCoins, room, reason);
      totalRefundedCoins += player.paidCoins;
      refundedCount += 1;
      player.paidCoins = 0;
    }
  }
  room.status = 'CANCELLED';
  room.cancelReason = reason;
  recalculateEscrow(room);
  room.updatedAt = new Date().toISOString();
  if (!room.isPractice) persistStore();
  return { totalRefundedCoins, refundedCount };
}

function initializeMatchState(room: GameRoomRecord) {
  room.status = 'PLAYING';
  room.winnerUid = null;
  room.winnerName = null;
  room.payoutCoins = 0;
  room.payouts = [];
  room.streakBonusCoins = 0;
  room.winnerStreakCount = 0;
  room.xpAwardedByUid = {};
  room.finishedAt = null;
  room.players.forEach((p) => {
    p.score = 0;
    p.forfeited = false;
  });
  assignBoardTeams(room);

  if (room.gameId === 'ludo_royale') {
    room.ludo = createLudoState(room.players);
    room.quiz = null;
    room.arcade = null;
    room.kartRace = null;
    room.spaceTraitor = null;
  } else if (room.gameId === 'quiz_battle') {
    room.quiz = createQuizState(room.timeLimitSec);
    room.ludo = null;
    room.arcade = null;
    room.kartRace = null;
    room.spaceTraitor = null;
  } else if (room.gameId === 'kart_smash') {
    room.kartRace = createKartRaceState(room.players);
    room.ludo = null;
    room.quiz = null;
    room.arcade = null;
    room.spaceTraitor = null;
  } else if (room.gameId === 'space_traitor') {
    room.spaceTraitor = createSpaceTraitorState(room.players);
    room.ludo = null;
    room.quiz = null;
    room.arcade = null;
    room.kartRace = null;
  } else {
    room.arcade = createArcadeState(room.gameId, room.players);
    room.ludo = null;
    room.quiz = null;
    room.kartRace = null;
    room.spaceTraitor = null;
  }
}

export function startUserGameRoom(room: GameRoomRecord, actorUid: string): GameRoomRecord {
  if (room.hostUid !== actorUid) {
    throw new Error('Only the room host can start the game.');
  }
  if (room.status !== 'WAITING') {
    throw new Error('This game room has already started.');
  }
  const spec = PLAY_TOGETHER_GAME_MAP[room.gameId];
  if (!spec) throw new Error('Invalid game.');

  // Strictly block bots in Paid mode
  if (room.mode === 'PAID' && room.players.some((p) => p.isBot)) {
    throw new Error('Paid mode only allows real players (no bots).');
  }

  // Strictly enforce minimum players before starting (both Free and Paid)
  const requiredNow = Math.max(spec.minPlayers, room.minPlayers || spec.minPlayers);
  const eligibleCount =
    room.mode === 'PAID'
      ? room.players.filter((p) => !p.isBot).length
      : room.players.length;
  if (eligibleCount < requiredNow) {
    const needed = requiredNow - eligibleCount;
    throw new Error(
      `Need ${needed} more ${room.mode === 'PAID' ? 'real ' : ''}player${needed === 1 ? '' : 's'} to start (minimum ${requiredNow}).`
    );
  }
  if (room.players.length > spec.maxPlayers) {
    throw new Error(`Maximum ${spec.maxPlayers} players allowed for ${spec.name}.`);
  }

  const unready = room.players.filter((p) => !p.isHost && !p.isBot && !p.isReady);
  if (unready.length > 0) {
    throw new Error(`Waiting for ${unready.map((p) => p.username).join(', ')} to tap Ready.`);
  }

  const now = new Date().toISOString();
  room.startedAt = now;
  room.updatedAt = now;
  initializeMatchState(room);
  runPracticeBotTurnsIfNeeded(room);
  if (!room.isPractice) persistStore();
  return room;
}

export function playAgainUserGameRoom(room: GameRoomRecord, actorUid: string): GameRoomRecord {
  if (!room.players.some((p) => p.uid === actorUid)) {
    throw new Error('You must be a player in this room to play again.');
  }
  if (room.status !== 'FINISHED') {
    throw new Error('Finish the current match before starting a rematch.');
  }

  const spec = PLAY_TOGETHER_GAME_MAP[room.gameId];
  if (!spec) throw new Error('Invalid game.');

  const requiredNow = Math.max(spec.minPlayers, room.minPlayers || spec.minPlayers);
  if (room.mode === 'PAID') {
    if (room.players.some((p) => p.isBot)) {
      throw new Error('Paid mode only allows real players (no bots).');
    }
    if (room.players.length < requiredNow) {
      throw new Error(`Need at least ${requiredNow} real players to start a paid rematch.`);
    }
  } else if (room.players.length < requiredNow) {
    throw new Error(`Need at least ${requiredNow} players to start a rematch.`);
  }

  // If Paid mode, verify all players can re-enter before charging anyone
  if (room.mode === 'PAID' && room.entryFeeCoins > 0) {
    for (const p of room.players) {
      const bal = getWallet(p.uid).balance;
      if (bal < room.entryFeeCoins) {
        throw new Error(
          `${p.username} does not have enough RIVO Coins (${room.entryFeeCoins}) for a paid rematch.`
        );
      }
    }
    const suffix = `rematch_${Date.now()}`;
    for (const p of room.players) {
      p.paidCoins = deductEntryFee(p.uid, room, suffix);
    }
    recalculateEscrow(room);
  }

  const now = new Date().toISOString();
  room.startedAt = now;
  room.updatedAt = now;
  initializeMatchState(room);
  runPracticeBotTurnsIfNeeded(room);
  persistStore();
  return room;
}

function advanceArcadeTurnOrFinish(room: GameRoomRecord, arcade: ArcadeGameState) {
  const nextTurn = (arcade.turnIndex + 1) % room.players.length;
  arcade.turnIndex = nextTurn;
  if (nextTurn === 0) {
    arcade.round += 1;
  }
  if (arcade.round > arcade.maxRounds) {
    const sorted = [...room.players].sort((a, b) => b.score - a.score);
    const winner = sorted[0];
    arcade.phase = 'FINISHED';
    arcade.winnerUid = winner.uid;
    arcade.lastAction = `${winner.username} wins with ${winner.score} pts!`;
    payoutWinner(room, winner.uid);
  }
}

function runPracticeBotTurnsIfNeeded(room: GameRoomRecord) {
  if (room.mode !== 'FREE' || room.status !== 'PLAYING' || !room.players.some((p) => p.isBot)) {
    return;
  }

  // Quiz: automatically answer for bots once human has answered
  if (room.gameId === 'quiz_battle' && room.quiz && room.quiz.phase === 'QUESTION') {
    const q = room.quiz.questions[room.quiz.currentRound];
    const roundIdx = room.quiz.currentRound;
    if (!q) return;
    const roundAnswers = room.quiz.answersByRound[roundIdx] || {};
    const anyHumanAnswered = room.players.some((p) => !p.isBot && Boolean(roundAnswers[p.uid]));
    if (!anyHumanAnswered) return;
    for (const bot of room.players) {
      if (!bot.isBot || roundAnswers[bot.uid]) continue;
      const pickCorrect = Math.random() < 0.65;
      const optionIndex = pickCorrect ? q.correctIndex : (q.correctIndex + 1 + crypto.randomInt(0, 3)) % 4;
      const isCorrect = optionIndex === q.correctIndex;
      const pointsEarned = isCorrect ? 100 + crypto.randomInt(10, 35) : 0;
      roundAnswers[bot.uid] = {
        optionIndex,
        isCorrect,
        pointsEarned,
        elapsedMs: 3200,
      };
      bot.score += pointsEarned;
    }
    room.quiz.answersByRound[roundIdx] = roundAnswers;
    if (Object.keys(roundAnswers).length >= room.players.length) {
      room.quiz.phase = 'REVEAL';
      room.quiz.lastSummary = `Round ${roundIdx + 1} complete! Correct answer: ${q.options[q.correctIndex]}.`;
    }
    return;
  }

  // Turn-based games (Ludo & Arcade)
  let guard = 0;
  while (room.status === 'PLAYING' && guard < 12) {
    guard += 1;
    if (room.gameId === 'ludo_royale' && room.ludo) {
      const active = room.players[room.ludo.turnIndex];
      if (!active || !active.isBot) break;
      if (room.ludo.phase === 'ROLL') {
        executeSingleGameAction(room, active.uid, { type: 'ROLL' });
      } else if (room.ludo.phase === 'MOVE' && room.ludo.movableTokenIndices.length > 0) {
        const pick = room.ludo.movableTokenIndices[0];
        executeSingleGameAction(room, active.uid, { type: 'MOVE', tokenIndex: pick });
      } else {
        break;
      }
      continue;
    }
    if (room.arcade && room.arcade.phase !== 'FINISHED') {
      const active = room.players[room.arcade.turnIndex];
      if (!active || !active.isBot) break;
      if (room.gameId === 'space_traitor') {
        executeSingleGameAction(room, active.uid, { type: Math.random() < 0.5 ? 'REPAIR' : 'SCAN_CREW' });
      } else if (room.gameId === 'carrom_adda') {
        executeSingleGameAction(room, active.uid, { target: 'COIN', power: 72 });
      } else if (room.gameId === 'pool_8ball') {
        executeSingleGameAction(room, active.uid, { shotType: Math.random() < 0.4 ? 'BANK' : 'CLEAN' });
      } else if (room.gameId === 'chess_duel') {
        executeSingleGameAction(room, active.uid, { tactic: Math.random() < 0.4 ? 'FORK' : 'DEVELOP' });
      } else if (room.gameId === 'lucky_fishing') {
        executeSingleGameAction(room, active.uid, { depth: Math.random() < 0.45 ? 'DEEP_GOLD' : 'REEF' });
      } else {
        executeSingleGameAction(room, active.uid, { maneuver: Math.random() < 0.5 ? 'BOOST' : 'DRIFT' });
      }
      continue;
    }
    break;
  }
}

export function processUserGameAction(
  room: GameRoomRecord,
  actorUid: string,
  action: Record<string, unknown>
): GameRoomRecord {
  executeSingleGameAction(room, actorUid, action);
  runPracticeBotTurnsIfNeeded(room);
  return room;
}

function executeSingleGameAction(
  room: GameRoomRecord,
  actorUid: string,
  action: Record<string, unknown>
): GameRoomRecord {
  if (room.status !== 'PLAYING') {
    throw new Error('Game is not currently playing.');
  }
  const player = room.players.find((p) => p.uid === actorUid);
  if (!player) {
    throw new Error('You are not a player in this match.');
  }

  const now = new Date().toISOString();

  // ---- 1. LUDO ROYALE ----
  if (room.gameId === 'ludo_royale' && room.ludo) {
    const ludo = room.ludo;
    const activePlayer = room.players[ludo.turnIndex];
    if (!activePlayer || activePlayer.uid !== actorUid) {
      throw new Error(`It is ${activePlayer?.username || 'another player'}'s turn.`);
    }

    const type = String(action.type || '').toUpperCase();
    const myTokens = ludo.tokensByUid[actorUid];
    const myColor = ludo.colorsByUid[actorUid];

    if (type === 'ROLL') {
      if (ludo.phase !== 'ROLL') {
        throw new Error('Pick one of your highlighted tokens to move.');
      }
      const autoPlayed = Boolean(action.autoPlayed);
      const roll = crypto.randomInt(1, 7);
      ludo.diceValue = roll;
      ludo.rollCount += 1;
      ludo.turnStartedAtMs = Date.now();

      if (roll === 6) {
        ludo.consecutiveSixes += 1;
        if (ludo.consecutiveSixes >= LUDO_RULES_CONFIG.maxConsecutiveSixes) {
          ludo.consecutiveSixes = 0;
          ludo.diceValue = 6;
          ludo.movableTokenIndices = [];
          ludo.phase = 'ROLL';
          ludo.lastAction = `${activePlayer.username} rolled ${LUDO_RULES_CONFIG.maxConsecutiveSixes} sixes in a row — turn cancelled!`;
          ludo.turnIndex = getNextActiveLudoTurnIndex(room, ludo.turnIndex);
          ludo.turnStartedAtMs = Date.now();
          room.updatedAt = now;
          return room;
        }
      } else {
        ludo.consecutiveSixes = 0;
      }

      const movable = getLudoMovableTokens(myTokens, roll);
      ludo.movableTokenIndices = movable;

      if (movable.length === 0) {
        ludo.phase = 'ROLL';
        ludo.lastAction = `${activePlayer.username} rolled ${roll} — no valid moves.`;
        ludo.turnIndex = getNextActiveLudoTurnIndex(room, ludo.turnIndex);
        ludo.turnStartedAtMs = Date.now();
      } else {
        ludo.phase = 'MOVE';
        ludo.lastAction = autoPlayed
          ? `Time's up! Auto-rolled ${roll} for ${activePlayer.username}.`
          : `${activePlayer.username} rolled a ${roll}! Select a glowing token.`;
        ludo.turnStartedAtMs = Date.now();
      }
      room.updatedAt = now;
      return room;
    }

    if (type === 'MOVE') {
      if (ludo.phase !== 'MOVE' || ludo.diceValue === null) {
        throw new Error('Roll the dice first.');
      }
      const autoPlayed = Boolean(action.autoPlayed);
      const tokenIndex = Math.floor(Number(action.tokenIndex));
      if (!ludo.movableTokenIndices.includes(tokenIndex)) {
        throw new Error('That token cannot move with the current roll.');
      }

      const roll = ludo.diceValue;
      const oldPos = myTokens[tokenIndex];
      const newPos = oldPos === -1 ? 0 : oldPos + roll;
      myTokens[tokenIndex] = newPos;

      let capturedSummary = '';
      let bonusTurn = roll === 6;
      const captured: { uid: string; tokenIndex: number; fromPos: number }[] = [];

      if (newPos === 57) {
        player.score += 100;
        bonusTurn = true;
        capturedSummary = ' Token reached HOME (+100 pts)!';
      } else if (newPos >= 0 && newPos <= 50) {
        player.score += roll * 2;
        const myGlobalTile = (LUDO_START_OFFSETS[myColor] + newPos) % 52;
        if (!LUDO_SAFE_GLOBAL_TILES.has(myGlobalTile)) {
          for (const opp of room.players) {
            if (opp.uid === actorUid) continue;
            const oppColor = ludo.colorsByUid[opp.uid];
            const oppTokens = ludo.tokensByUid[opp.uid];
            for (let t = 0; t < 4; t++) {
              const op = oppTokens[t];
              if (op >= 0 && op <= 50) {
                const oppGlobal = (LUDO_START_OFFSETS[oppColor] + op) % 52;
                if (oppGlobal === myGlobalTile) {
                  captured.push({ uid: opp.uid, tokenIndex: t, fromPos: op });
                  oppTokens[t] = -1;
                  player.score += 50;
                  bonusTurn = true;
                  capturedSummary = ` Captured ${opp.username}'s token (+50 pts)!`;
                }
              }
            }
          }
        }
      } else {
        player.score += roll * 3;
      }

      ludo.lastMove = {
        seq: (ludo.lastMove?.seq || 0) + 1,
        uid: actorUid,
        tokenIndex,
        fromPos: oldPos,
        toPos: newPos,
        roll,
        captured,
        reachedHome: newPos === 57,
        autoPlayed,
      };

      const finishedCount = myTokens.filter((t) => t === 57).length;
      const winTarget = room.players.length === 1 ? 2 : 4;
      if (finishedCount >= winTarget) {
        ludo.phase = 'FINISHED';
        ludo.winnerUid = actorUid;
        ludo.movableTokenIndices = [];
        ludo.lastAction = `${activePlayer.username} won Ludo Royale!${capturedSummary}`;
        payoutWinner(room, actorUid);
        return room;
      }

      ludo.phase = 'ROLL';
      ludo.movableTokenIndices = [];
      ludo.lastAction = `${autoPlayed ? 'Auto-moved' : `${activePlayer.username} moved`} Token #${tokenIndex + 1} (${roll}).${capturedSummary}${
        bonusTurn ? ' Bonus roll!' : ''
      }`;
      if (!bonusTurn) {
        ludo.turnIndex = getNextActiveLudoTurnIndex(room, ludo.turnIndex);
        ludo.consecutiveSixes = 0;
      }
      ludo.turnStartedAtMs = Date.now();
      room.updatedAt = now;
      return room;
    }

    throw new Error('Unknown Ludo Royale action.');
  }

  // ---- 2. QUIZ BATTLE ----
  if (room.gameId === 'quiz_battle' && room.quiz) {
    const quiz = room.quiz;
    const type = String(action.type || '').toUpperCase();
    const roundIdx = quiz.currentRound;
    const question = quiz.questions[roundIdx];
    if (!question) throw new Error('Question not available.');

    if (type === 'ANSWER') {
      if (quiz.phase !== 'QUESTION') {
        throw new Error('This round is already being revealed.');
      }
      const optionIndex = Math.floor(Number(action.optionIndex));
      if (optionIndex < 0 || optionIndex > 3) {
        throw new Error('Select a valid answer option.');
      }
      if (!quiz.answersByRound[roundIdx]) {
        quiz.answersByRound[roundIdx] = {};
      }
      if (quiz.answersByRound[roundIdx][actorUid]) {
        throw new Error('You already answered this round.');
      }

      const elapsedMs = Math.max(0, Date.now() - quiz.roundStartedAtMs);
      const isCorrect = optionIndex === question.correctIndex;
      const speedBonus = isCorrect
        ? Math.round(Math.max(0, 1 - elapsedMs / quiz.roundDurationMs) * 50)
        : 0;
      const pointsEarned = isCorrect ? 100 + speedBonus : 0;
      quiz.answersByRound[roundIdx][actorUid] = {
        optionIndex,
        isCorrect,
        pointsEarned,
        elapsedMs,
      };
      player.score += pointsEarned;

      const answeredCount = Object.keys(quiz.answersByRound[roundIdx]).length;
      if (answeredCount >= room.players.length) {
        quiz.phase = 'REVEAL';
        quiz.lastSummary = `Round ${roundIdx + 1} complete! Correct answer: ${question.options[question.correctIndex]}.`;
      } else {
        quiz.lastSummary = `${player.username} locked in an answer (${answeredCount}/${room.players.length}).`;
      }
      room.updatedAt = now;
      return room;
    }

    if (type === 'NEXT_ROUND') {
      const elapsedMs = Date.now() - quiz.roundStartedAtMs;
      const canAdvance =
        quiz.phase === 'REVEAL' ||
        elapsedMs >= quiz.roundDurationMs ||
        actorUid === room.hostUid;
      if (!canAdvance) {
        throw new Error('Wait for players to finish answering or the timer to end.');
      }
      if (quiz.phase === 'QUESTION') {
        quiz.phase = 'REVEAL';
        quiz.lastSummary = `Time up! Correct answer: ${question.options[question.correctIndex]}.`;
        room.updatedAt = now;
        return room;
      }

      if (roundIdx + 1 >= quiz.totalRounds) {
        const sorted = [...room.players].sort((a, b) => b.score - a.score);
        const top = sorted[0];
        quiz.phase = 'FINISHED';
        quiz.winnerUid = top.uid;
        quiz.lastSummary = `${top.username} won Quiz Battle with ${top.score} pts!`;
        payoutWinner(room, top.uid);
        return room;
      }

      quiz.currentRound += 1;
      quiz.phase = 'QUESTION';
      quiz.roundStartedAtMs = Date.now();
      quiz.lastSummary = `Round ${quiz.currentRound + 1} of ${quiz.totalRounds} — Go!`;
      room.updatedAt = now;
      return room;
    }

    throw new Error('Unknown Quiz Battle action.');
  }

  // ---- 3. SPACE TRAITOR 3D CINEMATIC SPACESHIP ----
  if (room.gameId === 'space_traitor' && room.spaceTraitor) {
    const scoreMap = new Map<string, number>();
    for (const p of room.players) scoreMap.set(p.uid, p.score);
    const { endedNow } = processSpaceTraitorAction(room.spaceTraitor, actorUid, action, scoreMap);
    for (const p of room.players) {
      p.score = scoreMap.get(p.uid) ?? p.score;
    }
    if (endedNow) {
      finalizeSpaceTraitorMatch(room);
    }
    room.updatedAt = now;
    return room;
  }

  // ---- 4-8. ARCADE / TABLETOP 3D GAMES ----
  if (room.arcade) {
    const arcade = room.arcade;
    const type = String(action.type || '').toUpperCase();

    if (arcade.phase !== 'MEETING') {
      const activePlayer = room.players[arcade.turnIndex];
      if (!activePlayer || activePlayer.uid !== actorUid) {
        throw new Error(`It is ${activePlayer?.username || 'another player'}'s turn.`);
      }
    }

    if (room.gameId === 'space_traitor') {
      if (type === 'CALL_MEETING') {
        arcade.phase = 'MEETING';
        arcade.lastAction = `${player.username} slammed the Emergency Button! Cast your accusation.`;
        room.updatedAt = now;
        return room;
      }
      if (type === 'VOTE') {
        const targetUid = String(action.targetUid || '');
        const isTargetTraitor = arcade.data?.roleByUid?.[targetUid] === 'TRAITOR';
        const pts = isTargetTraitor ? 60 : 25;
        player.score += pts;
        arcade.phase = 'ACTIVE';
        arcade.lastAction = isTargetTraitor
          ? `${player.username} exposed the Space Traitor (+${pts} pts)!`
          : `${player.username} interrogated a crewmate (+${pts} pts).`;
        advanceArcadeTurnOrFinish(room, arcade);
        room.updatedAt = now;
        return room;
      }
      const pts = type === 'SCAN_CREW' ? 15 + crypto.randomInt(5, 25) : 20 + crypto.randomInt(0, 15);
      player.score += pts;
      arcade.data.tasksCompleted = Math.min(arcade.data.tasksGoal, (arcade.data.tasksCompleted || 0) + 1);
      arcade.lastAction =
        type === 'SCAN_CREW'
          ? `${player.username} scanned the reactor deck (+${pts} pts).`
          : `${player.username} repaired starship wiring (+${pts} pts)!`;
      advanceArcadeTurnOrFinish(room, arcade);
      room.updatedAt = now;
      return room;
    }

    if (room.gameId === 'carrom_adda') {
      const target = String(action.target || 'COIN');
      const power = Math.max(25, Math.min(100, Number(action.power) || 70));
      const angle = Number.isFinite(Number(action.angle)) ? Number(action.angle) : 0;
      const strikerX = Number.isFinite(Number(action.strikerX))
        ? Math.max(0, Math.min(1, Number(action.strikerX)))
        : 0.5;
      const sweetSpot = 1 - Math.abs(power - 72) / 72;
      const roll = Math.random();
      let pocketedCount = 0;
      if (target === 'QUEEN' && !arcade.data.queenPocketed) {
        if (roll < 0.55 + sweetSpot * 0.3) {
          arcade.data.queenPocketed = true;
          pocketedCount = 1;
          player.score += 50;
          arcade.lastAction = `${player.username} pocketed & covered the Red Queen (+50 pts)!`;
        } else {
          player.score += 10;
          arcade.lastAction = `${player.username} grazed the Red Queen (+10 pts).`;
        }
      } else {
        const pocketed = roll < 0.72 ? (power > 80 ? 2 : 1) : 0;
        pocketedCount = pocketed;
        arcade.data.coinsLeft = Math.max(0, (arcade.data.coinsLeft || 9) - pocketed);
        const pts = pocketed > 0 ? pocketed * 20 : 5;
        player.score += pts;
        arcade.lastAction =
          pocketed > 0
            ? `${player.username} sank ${pocketed} carrom coin${pocketed > 1 ? 's' : ''} (+${pts} pts)!`
            : `${player.username} lined up a defensive rebound (+5 pts).`;
      }
      arcade.data.lastShot = {
        seq: Number(arcade.data.lastShot?.seq || 0) + 1,
        uid: player.uid,
        angle,
        power,
        strikerX,
        target,
        pocketed: pocketedCount,
      };
      advanceArcadeTurnOrFinish(room, arcade);
      room.updatedAt = now;
      return room;
    }

    if (room.gameId === 'pool_8ball') {
      const shotType = String(action.shotType || 'CLEAN');
      const angle = Number.isFinite(Number(action.angle)) ? Number(action.angle) : 0;
      const power = Math.max(20, Math.min(100, Number(action.power) || 72));
      const spinX = Number.isFinite(Number(action.spinX))
        ? Math.max(-1, Math.min(1, Number(action.spinX)))
        : 0;
      const spinY = Number.isFinite(Number(action.spinY))
        ? Math.max(-1, Math.min(1, Number(action.spinY)))
        : 0;
      const pts = shotType === 'BANK' ? 20 + crypto.randomInt(10, 30) : 15 + crypto.randomInt(8, 22);
      arcade.data.ballsLeft = Math.max(0, (arcade.data.ballsLeft || 7) - 1);
      if (arcade.data.ballsLeft <= 2) arcade.data.eightBallUnlocked = true;
      player.score += pts;
      arcade.lastAction =
        shotType === 'BANK'
          ? `${player.username} nailed a bank shot off the cushion (+${pts} pts)!`
          : `${player.username} pocketed a clean shot (+${pts} pts)!`;
      arcade.data.lastShot = {
        seq: Number(arcade.data.lastShot?.seq || 0) + 1,
        uid: player.uid,
        angle,
        power,
        spinX,
        spinY,
        shotType,
      };
      advanceArcadeTurnOrFinish(room, arcade);
      room.updatedAt = now;
      return room;
    }

    if (room.gameId === 'chess_duel') {
      const tactic = String(action.tactic || 'DEVELOP');
      const fromSq = typeof action.from === 'string' ? action.from.slice(0, 4) : '';
      const toSq = typeof action.to === 'string' ? action.to.slice(0, 4) : '';
      const pts =
        tactic === 'CHECK'
          ? 25 + crypto.randomInt(10, 30)
          : tactic === 'FORK'
            ? 20 + crypto.randomInt(8, 25)
            : 18 + crypto.randomInt(5, 16);
      arcade.data.movesCount = (arcade.data.movesCount || 0) + 1;
      if (!Array.isArray(arcade.data.moveHistory)) {
        arcade.data.moveHistory = [];
      }
      arcade.data.moveHistory.push({
        from: fromSq,
        to: toSq,
        uid: player.uid,
        tactic,
      });
      player.score += pts;
      const coordNote = fromSq && toSq ? ` (${fromSq}→${toSq})` : '';
      arcade.lastAction =
        tactic === 'CHECK'
          ? `${player.username} delivered a Royal Check${coordNote} (+${pts} pts)!`
          : tactic === 'FORK'
            ? `${player.username} executed a tactical capture${coordNote} (+${pts} pts)!`
            : `${player.username} seized center control${coordNote} (+${pts} pts).`;
      advanceArcadeTurnOrFinish(room, arcade);
      room.updatedAt = now;
      return room;
    }

    if (room.gameId === 'lucky_fishing') {
      const depth = String(action.depth || 'REEF');
      const catches =
        depth === 'DEEP_GOLD'
          ? [
              { name: 'Golden Koi King', pts: 65 },
              { name: 'Crystal Marlin', pts: 50 },
              { name: 'Coral Snapper', pts: 25 },
            ]
          : [
              { name: 'Neon Clownfish', pts: 30 },
              { name: 'Sapphire Tang', pts: 40 },
              { name: 'Pearl Puffer', pts: 35 },
            ];
      const caught = catches[crypto.randomInt(0, catches.length)];
      player.score += caught.pts;
      arcade.data.lastCatch = `${caught.name} (+${caught.pts} pts)`;
      arcade.lastAction = `${player.username} reeled in a ${caught.name} (+${caught.pts} pts)!`;
      advanceArcadeTurnOrFinish(room, arcade);
      room.updatedAt = now;
      return room;
    }

    if (room.gameId === 'kart_smash') {
      const maneuver = String(action.maneuver || 'BOOST');
      const pts =
        maneuver === 'SMASH'
          ? 25 + crypto.randomInt(10, 35)
          : maneuver === 'BOOST'
            ? 22 + crypto.randomInt(8, 26)
            : 18 + crypto.randomInt(8, 20);
      player.score += pts;
      arcade.data.lap = Math.min(3, Math.ceil((arcade.round / arcade.maxRounds) * 3));
      arcade.lastAction =
        maneuver === 'SMASH'
          ? `${player.username} grabbed a Star Box smash (+${pts} pts)!`
          : maneuver === 'BOOST'
            ? `${player.username} ignited Nitro Boost (+${pts} pts)!`
            : `${player.username} nailed a turbo Apex Drift (+${pts} pts)!`;
      advanceArcadeTurnOrFinish(room, arcade);
      room.updatedAt = now;
      return room;
    }
  }

  throw new Error('Unsupported playable game engine.');
}

/** Reconnect helper: finds the user's active PLAYING or WAITING room and clears their offline status */
export function getActiveRoomForUser(uid: string): GameRoomRecord | null {
  let playingMatch: GameRoomRecord | null = null;
  let waitingMatch: GameRoomRecord | null = null;
  for (const room of liveGameRooms.values()) {
    if (room.status !== 'PLAYING' && room.status !== 'WAITING') continue;
    const seat = room.players.find((p) => p.uid === uid && !p.forfeited);
    if (!seat) continue;
    if (room.status === 'PLAYING') {
      playingMatch = room;
      break;
    }
    if (!waitingMatch) waitingMatch = room;
  }
  const found = playingMatch || waitingMatch;
  if (found) {
    const seat = found.players.find((p) => p.uid === uid);
    if (seat && seat.isOffline) {
      seat.isOffline = false;
      seat.offlineSinceMs = null;
      found.updatedAt = new Date().toISOString();
    }
  }
  return found;
}

/** Tracks realtime WS presence for active matches (triggers 30s offline forfeit countdown) */
export function markGameRoomPlayerPresence(uid: string, isOnline: boolean): string[] {
  const affectedRoomIds: string[] = [];
  const nowMs = Date.now();
  for (const room of liveGameRooms.values()) {
    if (room.status !== 'PLAYING' && room.status !== 'WAITING') continue;
    const seat = room.players.find((p) => p.uid === uid && !p.isBot);
    if (!seat) continue;
    if (isOnline) {
      if (seat.isOffline || seat.offlineSinceMs) {
        seat.isOffline = false;
        seat.offlineSinceMs = null;
        room.updatedAt = new Date(nowMs).toISOString();
        affectedRoomIds.push(room.id);
      }
    } else if (room.status === 'PLAYING' && !seat.forfeited) {
      if (!seat.isOffline) {
        seat.isOffline = true;
        seat.offlineSinceMs = nowMs;
        room.updatedAt = new Date(nowMs).toISOString();
        affectedRoomIds.push(room.id);
      }
    }
  }
  return affectedRoomIds;
}

/**
 * 1-second authoritative server tick for active Ludo Royale matches:
 * - Forfeits any disconnected human player after LUDO_RULES_CONFIG.offlineForfeitSec (30s)
 * - Auto-plays the active player's turn after LUDO_RULES_CONFIG.turnTimeoutSec (15s)
 */
export function tickActiveLudoRooms(): { updatedRoomIds: string[]; finishedWinnerUids: string[] } {
  const updatedRoomIds: string[] = [];
  const finishedWinnerUids: string[] = [];
  const nowMs = Date.now();
  const forfeitMs = LUDO_RULES_CONFIG.offlineForfeitSec * 1000;

  for (const room of liveGameRooms.values()) {
    // Auto-cancel and refund WAITING paid lobbies that timed out without reaching minimum players
    if (
      room.status === 'WAITING' &&
      room.mode === 'PAID' &&
      room.players.length < room.minPlayers &&
      nowMs - Date.parse(room.updatedAt || room.createdAt) >= GAME_MODE_RULES.paidLobbyTimeoutMs
    ) {
      const refundOutcome = cancelUserGameRoom(
        room,
        `Minimum players (${room.minPlayers}) not reached — entry fees refunded`
      );
      if (refundOutcome.refundedCount > 0 || (room.status as string) === 'CANCELLED') {
        updatedRoomIds.push(room.id);
        for (const p of room.players) {
          if (!p.isBot) finishedWinnerUids.push(p.uid);
        }
      }
      continue;
    }

    if (room.status !== 'PLAYING' || room.gameId !== 'ludo_royale' || !room.ludo) continue;
    const ludo = room.ludo;
    if (ludo.phase === 'FINISHED') continue;

    let changed = false;

    // 1. Check 30-second offline forfeit for disconnected human players
    for (const p of room.players) {
      if (p.isBot || p.forfeited || !p.isOffline || !p.offlineSinceMs) continue;
      if (nowMs - p.offlineSinceMs >= forfeitMs) {
        p.forfeited = true;
        changed = true;
        ludo.lastAction = `${p.username} forfeited after ${LUDO_RULES_CONFIG.offlineForfeitSec}s offline.`;
        const activeRemaining = room.players.filter((pl) => !pl.forfeited);
        if (activeRemaining.length === 1) {
          const winner = activeRemaining[0];
          ludo.phase = 'FINISHED';
          ludo.winnerUid = winner.uid;
          ludo.movableTokenIndices = [];
          ludo.lastAction = `${winner.username} wins by forfeit!`;
          payoutWinner(room, winner.uid, { singleWinnerOnly: true });
          finishedWinnerUids.push(winner.uid);
          break;
        } else if (room.players[ludo.turnIndex]?.uid === p.uid) {
          ludo.phase = 'ROLL';
          ludo.movableTokenIndices = [];
          ludo.consecutiveSixes = 0;
          ludo.turnIndex = getNextActiveLudoTurnIndex(room, ludo.turnIndex);
          ludo.turnStartedAtMs = nowMs;
        }
      }
    }

    // 2. Check 15-second turn auto-play (rolls if in ROLL, picks first movable token if in MOVE)
    if ((room.status as GameRoomStatus) === 'PLAYING' && (ludo.phase as LudoGameState['phase']) !== 'FINISHED') {
      const turnDuration = ludo.turnDurationMs || LUDO_RULES_CONFIG.turnTimeoutSec * 1000;
      const elapsed = nowMs - (ludo.turnStartedAtMs || nowMs);
      if (elapsed >= turnDuration) {
        const activePlayer = room.players[ludo.turnIndex];
        if (activePlayer && !activePlayer.forfeited) {
          try {
            const currentPhase: LudoGameState['phase'] = ludo.phase;
            if (currentPhase === 'ROLL') {
              executeSingleGameAction(room, activePlayer.uid, { type: 'ROLL', autoPlayed: true });
              // If the auto-roll opened a MOVE phase, immediately auto-move the first movable token
              const postRollPhase = ludo.phase as LudoGameState['phase'];
              const postRollStatus = room.status as GameRoomStatus;
              if (
                postRollStatus === 'PLAYING' &&
                postRollPhase === 'MOVE' &&
                ludo.movableTokenIndices.length > 0 &&
                room.players[ludo.turnIndex]?.uid === activePlayer.uid
              ) {
                executeSingleGameAction(room, activePlayer.uid, {
                  type: 'MOVE',
                  tokenIndex: ludo.movableTokenIndices[0],
                  autoPlayed: true,
                });
              }
            } else if (currentPhase === 'MOVE' && ludo.movableTokenIndices.length > 0) {
              executeSingleGameAction(room, activePlayer.uid, {
                type: 'MOVE',
                tokenIndex: ludo.movableTokenIndices[0],
                autoPlayed: true,
              });
            }
            runPracticeBotTurnsIfNeeded(room);
            changed = true;
            const postTickStatus = room.status as GameRoomStatus;
            if (postTickStatus === 'FINISHED' && room.winnerUid) {
              finishedWinnerUids.push(room.winnerUid);
            }
          } catch {
            ludo.turnStartedAtMs = nowMs;
          }
        }
      }
    }

    if (changed) {
      room.updatedAt = new Date(nowMs).toISOString();
      updatedRoomIds.push(room.id);
    }
  }

  return { updatedRoomIds, finishedWinnerUids };
}

function finalizeKartRaceIfReady(room: GameRoomRecord, nowMs: number): boolean {
  const kr = room.kartRace;
  if (!kr || kr.phase === 'FINISHED' || room.status !== 'PLAYING') return false;

  const allRacers = Object.values(kr.racers);
  const humanRacers = allRacers.filter((r) => !r.isBot);
  const allFinished = allRacers.length > 0 && allRacers.every((r) => r.finishRank !== null);
  const allHumansFinished =
    humanRacers.length > 0 && humanRacers.every((r) => r.finishRank !== null);
  const graceExpired =
    kr.firstFinishAtMs !== null && nowMs - kr.firstFinishAtMs >= kr.finishGraceMs;

  if (!allFinished && !allHumansFinished && !graceExpired) {
    return false;
  }

  // Fill remaining finishOrder strictly by live race progress
  kr.liveOrder = sortKartLiveOrder(kr);
  for (const uid of kr.liveOrder) {
    if (!kr.finishOrder.includes(uid)) {
      kr.finishOrder.push(uid);
      const r = kr.racers[uid];
      if (r && r.finishRank === null) {
        r.finishRank = kr.finishOrder.length;
      }
    }
  }

  // Assign deterministic podium scores
  kr.finishOrder.forEach((uid, idx) => {
    const p = room.players.find((pl) => pl.uid === uid);
    if (p) {
      p.score = Math.max(10, (kr.finishOrder.length - idx) * 100);
    }
  });

  kr.phase = 'FINISHED';
  const winnerUid = kr.finishOrder[0] || room.players[0]?.uid;
  if (winnerUid) {
    payoutWinner(room, winnerUid);
  }
  return true;
}

function validateAndAdvanceKartCheckpoints(
  racer: KartRaceRacerState,
  kr: KartRaceRoomState,
  nowMs: number
) {
  if (racer.finishRank !== null) return;

  // Allow checking up to 2 consecutive gates per update in case of a fast frame
  for (let attempt = 0; attempt < 2; attempt++) {
    const gate = KART_TRACK_CHECKPOINTS[racer.nextCheckpoint];
    if (!gate) break;
    const dist = Math.hypot(racer.x - gate.x, racer.z - gate.z);
    if (dist > gate.radius) break;

    if (racer.nextCheckpoint === 0) {
      // Only count a lap completion if all intermediate checkpoints were cleared in sequence (no shortcuts)
      if (racer.passedCheckpointsOnLap >= KART_TRACK_CHECKPOINT_COUNT - 1) {
        racer.passedCheckpointsOnLap = 0;
        racer.nextCheckpoint = 1;
        if (racer.lap >= kr.totalLaps) {
          racer.finishedAtMs = nowMs;
          kr.finishOrder.push(racer.uid);
          racer.finishRank = kr.finishOrder.length;
          if (kr.firstFinishAtMs === null) {
            kr.firstFinishAtMs = nowMs;
          }
          racer.totalProgress = kr.totalLaps + (100 - racer.finishRank) * 0.001;
          break;
        } else {
          racer.lap += 1;
        }
      } else {
        break;
      }
    } else {
      racer.passedCheckpointsOnLap += 1;
      racer.nextCheckpoint = (racer.nextCheckpoint + 1) % KART_TRACK_CHECKPOINT_COUNT;
    }
  }

  if (racer.finishRank === null) {
    const proj = projectPointOntoTrack(racer.x, racer.z);
    // Use checkpoint-validated progress so driving backwards across start line never inflates rank
    const cpFraction = racer.passedCheckpointsOnLap / KART_TRACK_CHECKPOINT_COUNT;
    const smoothT =
      racer.passedCheckpointsOnLap === 0 && proj.t > 0.85 ? 0 : proj.t;
    racer.trackT = smoothT;
    racer.totalProgress =
      (racer.lap - 1) + Math.max(cpFraction, Math.min(cpFraction + 1 / KART_TRACK_CHECKPOINT_COUNT, smoothT));
  }
}

export interface KartTelemetryPacket {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  steer?: number;
  drifting?: boolean;
  nitroActive?: boolean;
}

/**
 * 10-20 Hz server-authoritative telemetry ingestion for Kart Smash.
 * Validates coordinates, anti-teleport speed bounds, sequential checkpoints,
 * 3-lap completion, live rankings, and triggers shared Paid/Free payouts.
 */
export function processKartRaceTelemetry(
  room: GameRoomRecord,
  actorUid: string,
  packet: KartTelemetryPacket
): {
  accepted: boolean;
  finishedNow: boolean;
  walletUpdateUids: string[];
} {
  if (room.gameId !== 'kart_smash' || room.status !== 'PLAYING' || !room.kartRace) {
    return { accepted: false, finishedNow: false, walletUpdateUids: [] };
  }
  const kr = room.kartRace;
  const racer = kr.racers[actorUid];
  if (!racer || racer.isBot) {
    return { accepted: false, finishedNow: false, walletUpdateUids: [] };
  }

  const nowMs = Date.now();
  if (kr.phase === 'COUNTDOWN' && nowMs >= kr.countdownEndsAtMs) {
    kr.phase = 'RACING';
  }
  if (kr.phase === 'COUNTDOWN') {
    return { accepted: true, finishedNow: false, walletUpdateUids: [] };
  }
  if (racer.finishRank !== null) {
    return { accepted: true, finishedNow: false, walletUpdateUids: [] };
  }

  const nextX = Number(packet.x);
  const nextZ = Number(packet.z);
  const nextYaw = Number(packet.yaw);
  const nextSpeed = Number(packet.speed);
  if (
    !Number.isFinite(nextX) ||
    !Number.isFinite(nextZ) ||
    !Number.isFinite(nextYaw) ||
    !Number.isFinite(nextSpeed)
  ) {
    return { accepted: false, finishedNow: false, walletUpdateUids: [] };
  }

  // Anti-teleport velocity guard (max physical speed with Royal Emperor + Nitro + latency headroom)
  const dtSec = Math.max(0.03, Math.min(1.0, (nowMs - racer.lastUpdateMs) / 1000));
  const distMoved = Math.hypot(nextX - racer.x, nextZ - racer.z);
  const maxAllowedDist = 115 * dtSec + 8;
  if (distMoved > maxAllowedDist) {
    // Reject obvious teleport spike without disconnecting player
    racer.lastUpdateMs = nowMs;
    return { accepted: false, finishedNow: false, walletUpdateUids: [] };
  }

  // Keep car within playable track corridor
  const proj = projectPointOntoTrack(nextX, nextZ);
  const maxCorridor = KART_TRACK_HALF_WIDTH + 6.5;
  if (Math.abs(proj.lateralOffset) > maxCorridor) {
    const clampedLat = Math.sign(proj.lateralOffset) * maxCorridor;
    racer.x = proj.sample.x + proj.sample.rx * clampedLat;
    racer.z = proj.sample.z + proj.sample.rz * clampedLat;
  } else {
    racer.x = nextX;
    racer.z = nextZ;
  }

  racer.yaw = nextYaw;
  racer.speed = Math.max(-25, Math.min(105, nextSpeed));
  racer.steer = Math.max(-1, Math.min(1, Number(packet.steer) || 0));
  racer.drifting = Boolean(packet.drifting);
  racer.nitroActive = Boolean(packet.nitroActive);
  racer.lastUpdateMs = nowMs;

  validateAndAdvanceKartCheckpoints(racer, kr, nowMs);
  kr.liveOrder = sortKartLiveOrder(kr);

  const finishedNow = finalizeKartRaceIfReady(room, nowMs);
  const walletUpdateUids: string[] = [];
  if (finishedNow) {
    for (const entry of room.payouts) {
      if (entry.coins > 0) walletUpdateUids.push(entry.uid);
    }
    if (walletUpdateUids.length === 0 && room.winnerUid) {
      walletUpdateUids.push(room.winnerUid);
    }
  }

  return { accepted: true, finishedNow, walletUpdateUids };
}

/**
 * 15 Hz server tick for active Kart Smash races:
 * - Transitions COUNTDOWN -> RACING
 * - Drives Practice bots smoothly along the closed circuit spline in FREE mode
 * - Checks finish grace timer and returns lightweight snapshots for broadcast
 */
export function tickActiveKartRaces(): {
  snapshots: {
    roomId: string;
    phase: KartRaceRoomState['phase'];
    countdownEndsAtMs: number;
    liveOrder: string[];
    finishOrder: string[];
    racers: {
      uid: string;
      x: number;
      z: number;
      yaw: number;
      speed: number;
      steer: number;
      drifting: boolean;
      nitroActive: boolean;
      lap: number;
      nextCheckpoint: number;
      totalProgress: number;
      finishRank: number | null;
      finishedAtMs: number | null;
    }[];
  }[];
  finishedRoomIds: string[];
  walletUpdateUids: string[];
} {
  const nowMs = Date.now();
  const snapshots: {
    roomId: string;
    phase: KartRaceRoomState['phase'];
    countdownEndsAtMs: number;
    liveOrder: string[];
    finishOrder: string[];
    racers: {
      uid: string;
      x: number;
      z: number;
      yaw: number;
      speed: number;
      steer: number;
      drifting: boolean;
      nitroActive: boolean;
      lap: number;
      nextCheckpoint: number;
      totalProgress: number;
      finishRank: number | null;
      finishedAtMs: number | null;
    }[];
  }[] = [];
  const finishedRoomIds: string[] = [];
  const walletUpdateUids: string[] = [];

  for (const room of liveGameRooms.values()) {
    if (room.gameId !== 'kart_smash' || room.status !== 'PLAYING' || !room.kartRace) {
      continue;
    }
    const kr = room.kartRace;
    if (kr.phase === 'COUNTDOWN' && nowMs >= kr.countdownEndsAtMs) {
      kr.phase = 'RACING';
    }

    if (kr.phase === 'RACING') {
      // Advance Practice bots smoothly along the closed circuit (FREE mode only)
      for (const racer of Object.values(kr.racers)) {
        if (!racer.isBot || racer.finishRank !== null) continue;
        const dtSec = Math.max(0.02, Math.min(0.25, (nowMs - racer.lastUpdateMs) / 1000));
        const carSpec = getKartCarSpec(racer.carId);
        const targetSpeed = 52 * carSpec.topSpeedMul * (racer.botPaceMul ?? 0.9);
        racer.speed += (targetSpeed - racer.speed) * Math.min(1, dtSec * 2.2);

        const nextT = (racer.trackT + (racer.speed * dtSec) / KART_TRACK_LENGTH_METERS) % 1;
        const pose = getInterpolatedTrackPose(nextT);
        const laneWave = Math.sin(nowMs * 0.0007 + racer.slotIndex * 2.1) * 1.4;
        const laneOffset = (racer.botLaneBias ?? 0) + laneWave;

        racer.x = pose.x + pose.rx * laneOffset;
        racer.z = pose.z + pose.rz * laneOffset;
        racer.yaw = pose.yaw;
        racer.steer = Math.cos(nowMs * 0.001 + racer.slotIndex) * 0.25;
        racer.drifting = false;
        racer.nitroActive = (Math.floor(nowMs / 5000 + racer.slotIndex) % 4) === 0;
        racer.lastUpdateMs = nowMs;

        validateAndAdvanceKartCheckpoints(racer, kr, nowMs);
      }

      kr.liveOrder = sortKartLiveOrder(kr);
      const finishedNow = finalizeKartRaceIfReady(room, nowMs);
      if (finishedNow) {
        finishedRoomIds.push(room.id);
        for (const entry of room.payouts) {
          if (entry.coins > 0) walletUpdateUids.push(entry.uid);
        }
        if (room.winnerUid && !walletUpdateUids.includes(room.winnerUid)) {
          walletUpdateUids.push(room.winnerUid);
        }
      }
    }

    snapshots.push({
      roomId: room.id,
      phase: kr.phase,
      countdownEndsAtMs: kr.countdownEndsAtMs,
      liveOrder: kr.liveOrder,
      finishOrder: kr.finishOrder,
      racers: Object.values(kr.racers).map((r) => ({
        uid: r.uid,
        x: Math.round(r.x * 100) / 100,
        z: Math.round(r.z * 100) / 100,
        yaw: Math.round(r.yaw * 1000) / 1000,
        speed: Math.round(r.speed * 10) / 10,
        steer: Math.round(r.steer * 100) / 100,
        drifting: r.drifting,
        nitroActive: r.nitroActive,
        lap: r.lap,
        nextCheckpoint: r.nextCheckpoint,
        totalProgress: Math.round(r.totalProgress * 10000) / 10000,
        finishRank: r.finishRank,
        finishedAtMs: r.finishedAtMs,
      })),
    });
  }

  return { snapshots, finishedRoomIds, walletUpdateUids };
}

function finalizeSpaceTraitorMatch(room: GameRoomRecord): void {
  const st = room.spaceTraitor;
  if (!st || room.status === 'FINISHED') return;
  const winTeam = st.winnerTeam || 'CREW';
  const winners = room.players
    .filter((p) => (st.roleByUid[p.uid] || 'CREW') === winTeam)
    .sort((a, b) => b.score - a.score);
  const topWinner = winners[0] || room.players[0];
  if (topWinner) {
    payoutWinner(room, topWinner.uid, { singleWinnerOnly: true });
  }
}

export function processSpaceTraitorMovePacket(
  room: GameRoomRecord,
  uid: string,
  pkt: SpaceMovePacket
): void {
  if (room.gameId !== 'space_traitor' || room.status !== 'PLAYING' || !room.spaceTraitor) {
    return;
  }
  processSpaceTraitorMove(room.spaceTraitor, uid, pkt);
}

export function tickActiveSpaceTraitorRooms(): {
  snapshots: ReturnType<typeof buildSpaceTraitorMovementSnapshot>[];
  phaseChangedRoomIds: string[];
  walletUpdateUids: string[];
} {
  const snapshots: ReturnType<typeof buildSpaceTraitorMovementSnapshot>[] = [];
  const phaseChangedRoomIds: string[] = [];
  const walletUpdateUids: string[] = [];

  for (const room of liveGameRooms.values()) {
    if (room.gameId !== 'space_traitor' || room.status !== 'PLAYING' || !room.spaceTraitor) {
      continue;
    }
    const scoreMap = new Map<string, number>();
    for (const p of room.players) scoreMap.set(p.uid, p.score);
    const { phaseChanged, endedNow } = tickSpaceTraitorState(room.spaceTraitor, scoreMap);
    for (const p of room.players) {
      p.score = scoreMap.get(p.uid) ?? p.score;
    }

    if (endedNow) {
      finalizeSpaceTraitorMatch(room);
      for (const entry of room.payouts) {
        if (entry.coins > 0) walletUpdateUids.push(entry.uid);
      }
      if (room.winnerUid && !walletUpdateUids.includes(room.winnerUid)) {
        walletUpdateUids.push(room.winnerUid);
      }
    }

    if (phaseChanged || endedNow) {
      room.updatedAt = new Date().toISOString();
      phaseChangedRoomIds.push(room.id);
    }

    snapshots.push(buildSpaceTraitorMovementSnapshot(room.id, room.spaceTraitor));
  }

  return { snapshots, phaseChangedRoomIds, walletUpdateUids };
}


