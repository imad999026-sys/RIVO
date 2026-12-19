import crypto from 'crypto';
import {
  BOARD_THEME_CATALOG,
  CHESS_TIME_CONTROLS,
  DAILY_GAME_MISSIONS,
  FISHING_LOCATION_CATALOG,
  FISHING_ROD_CATALOG,
  FISHING_SPECIES_CATALOG,
  GAME_MODE_RULES,
  GAME_PLATFORM_FEE_RATE,
  KART_POWERUP_CATALOG,
  KART_TRACK_CATALOG,
  LUDO_RULES_CONFIG,
  PLAY_TOGETHER_GAMES,
  PLAY_TOGETHER_GAME_MAP,
  QUIZ_BATTLE_QUESTIONS,
  calculateGamePrizePool,
  calculatePaidPrizeDistribution,
  getResolvedGameRule,
  sanitizeVoxelCharacterConfig,
  type KartPowerupType,
  type PaidPrizePayoutEntry,
  type PlayTogetherGameId,
  type QuizBattleQuestion,
  type VoxelCharacterConfig,
} from '../src/config/gamesConfig.ts';
import { EMOTES_CATALOG } from '../src/config/emotesConfig.ts';
import type { GameSuspiciousActivityRecord, UserPerGameStats } from '../src/types/rivo.ts';
import {
  appendCoinLedger,
  awardServerFreeCoins,
  getStore,
  getWallet,
  persistStore,
  recordUserTaskActivity,
} from './store.ts';
import { type RaceCarSelection } from '../src/config/kartGarageConfig.ts';
import {
  KART_ITEM_BOX_SPOTS,
  KART_RACE_TOTAL_LAPS,
  KART_TRACK_CHECKPOINTS,
  KART_TRACK_CHECKPOINT_COUNT,
  KART_TRACK_HALF_WIDTH,
  getStartingGridSlotPose,
  projectPointOntoTrack,
} from '../src/config/kartTrackConfig.ts';
import { getRaceCarSelectionForUser } from './kartGarageService.ts';
import {
  createChessState,
  executeChessMove,
  getLiveChessRemainingClocks,
  performChessUndo,
  syncChessClockTick,
  type ChessEngineState,
} from './chessEngine.ts';
import {
  createCarromState,
  getCarromBaselineForPlayer,
  simulateCarromShot,
  type CarromState,
} from './carromEngine.ts';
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
  streakByUid: Record<string, number>;
  category: string;
  difficulty: string;
  dailyChallenge: boolean;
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

export interface KartItemBoxState {
  id: string;
  x: number;
  z: number;
  yaw: number;
  active: boolean;
  respawnAtMs: number;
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
  heldItem: KartPowerupType | null;
  turboUntilMs: number;
  shieldUntilMs: number;
  slowedUntilMs: number;
  itemsUsed: number;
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
  trackId: string;
  totalLaps: number;
  countdownEndsAtMs: number;
  raceStartedAtMs: number;
  firstFinishAtMs: number | null;
  finishGraceMs: number;
  racers: Record<string, KartRaceRacerState>;
  itemBoxes: KartItemBoxState[];
  lastItemEvent: { seq: number; uid: string; username: string; item: KartPowerupType; atMs: number } | null;
  finishOrder: string[];
  liveOrder: string[];
}

export interface GameRoomSettings {
  trackId?: string;
  boardTheme?: string;
  timeControlId?: string;
  allowUndo?: boolean;
  quizCategory?: string;
  quizDifficulty?: string;
  dailyChallenge?: boolean;
  ludoExitRule?: 'SIX_ONLY' | 'ONE_OR_SIX';
  ludoFastCaptureBonus?: boolean;
  fishingLocationId?: string;
  fishingRodId?: string;
  enableItems?: boolean;
  totalLaps?: number;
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
  isLocked: boolean;
  voiceEnabled: boolean;
  hasPassword: boolean;
  passwordHash: string | null;
  settings: GameRoomSettings;
  hostUid: string;
  status: GameRoomStatus;
  players: GameRoomPlayer[];
  invitedUids: string[];
  kickedUids: string[];
  lobbyMessages: GameLobbyChatMessage[];
  lobbyEmotes: GameLobbyEmoteEvent[];
  ludo: LudoGameState | null;
  quiz: QuizBattleState | null;
  arcade: ArcadeGameState | null;
  chess: ChessEngineState | null;
  carrom: CarromState | null;
  kartRace: KartRaceRoomState | null;
  spaceTraitor: SpaceTraitorRoomState | null;
  winnerUid: string | null;
  winnerName: string | null;
  isDraw?: boolean;
  tiedWinnerUids?: string[];
  isPaused?: boolean;
  pausedAtMs?: number | null;
  pausedByUid?: string | null;
  payoutCoins: number;
  payouts: PaidPrizePayoutEntry[];
  streakBonusCoins: number;
  winnerStreakCount: number;
  xpAwardedByUid: Record<string, number>;
  cancelReason: string | null;
  syncSeq: number;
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

type BotStepBroadcaster = (roomId: string) => void;
type BotStepLockRunner = <T>(fn: () => T) => Promise<T>;
let onBotStepBroadcast: BotStepBroadcaster | null = null;
let onBotStepRunLocked: BotStepLockRunner | null = null;
const botStepTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function bumpRoomSync(room: GameRoomRecord, nowIso = new Date().toISOString()) {
  room.syncSeq = (room.syncSeq || 1) + 1;
  room.updatedAt = nowIso;
}

export function clearBotTurnTimer(roomId: string) {
  const existing = botStepTimers.get(roomId);
  if (existing) {
    clearTimeout(existing);
    botStepTimers.delete(roomId);
  }
}

export function registerBotStepBroadcaster(
  fn: BotStepBroadcaster | null,
  lockRunner?: BotStepLockRunner | null
) {
  onBotStepBroadcast = fn;
  onBotStepRunLocked = lockRunner ?? null;
}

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
      statsByGame: {},
      fishingRecords: {},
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
  if (!prof.statsByGame) prof.statsByGame = {};
  if (!prof.fishingRecords) prof.fishingRecords = {};
  return prof;
}

function getOrInitPerGameStats(uid: string, gameId: string): UserPerGameStats {
  const prof = getOrCreateUserGameProfile(uid);
  if (!prof.statsByGame) prof.statsByGame = {};
  if (!prof.statsByGame[gameId]) {
    prof.statsByGame[gameId] = {
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      elo: 1000,
      bestScore: 0,
      lastPlayedAt: null,
    };
  }
  return prof.statsByGame[gameId];
}

function getUserEloForGame(uid: string, gameId: string): number {
  return getOrInitPerGameStats(uid, gameId).elo;
}

function updateUserPerGameStatsForMatch(
  room: GameRoomRecord,
  winnerUidSet: Set<string>,
  isDraw: boolean,
  nowIso: string
) {
  const realPlayers = room.players.filter((p) => !p.isBot);
  if (realPlayers.length === 0) return;
  const avgElo =
    realPlayers.reduce((sum, p) => sum + getUserEloForGame(p.uid, room.gameId), 0) /
    realPlayers.length;

  for (const p of realPlayers) {
    const stat = getOrInitPerGameStats(p.uid, room.gameId);
    const isWin = !isDraw && winnerUidSet.has(p.uid);
    const isTiedWin = isDraw && winnerUidSet.has(p.uid);
    stat.matchesPlayed += 1;
    if (isTiedWin) stat.draws += 1;
    else if (isWin) stat.wins += 1;
    else stat.losses += 1;
    stat.bestScore = Math.max(stat.bestScore, Math.max(0, Math.floor(p.score || 0)));
    stat.lastPlayedAt = nowIso;

    if (realPlayers.length >= 2) {
      const expected = 1 / (1 + Math.pow(10, (avgElo - stat.elo) / 400));
      const actual = isTiedWin ? 0.5 : isWin ? 1 : 0;
      const delta = Math.round(28 * (actual - expected));
      stat.elo = Math.max(100, Math.min(3000, stat.elo + delta));
    }
  }
}

export function getUserPerGameStatsSummary(uid: string) {
  const prof = getOrCreateUserGameProfile(uid);
  const statsByGame: Record<string, UserPerGameStats> = {};
  for (const spec of PLAY_TOGETHER_GAMES) {
    statsByGame[spec.id] = {
      ...(prof.statsByGame?.[spec.id] || {
        matchesPlayed: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        elo: 1000,
        bestScore: 0,
        lastPlayedAt: null,
      }),
    };
  }
  return {
    statsByGame,
    fishingRecords: prof.fishingRecords || {},
    playedToday: prof.playedToday,
    wonToday: prof.wonToday,
    currentWinStreak: prof.currentWinStreak,
    bestWinStreak: prof.bestWinStreak,
  };
}

export function arePlayersBlockedBetween(uidA: string, uidB: string): boolean {
  if (!uidA || !uidB || uidA === uidB) return false;
  const blocked = getStore().blockedUsers || {};
  const listA = Array.isArray(blocked[uidA]) ? blocked[uidA] : [];
  const listB = Array.isArray(blocked[uidB]) ? blocked[uidB] : [];
  return listA.includes(uidB) || listB.includes(uidA);
}

export function recordGameSuspiciousActivity(params: {
  uid: string;
  username: string;
  gameId: string;
  roomId: string;
  roomCode: string;
  reason: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  details: string;
}): GameSuspiciousActivityRecord {
  const store = getStore();
  if (!Array.isArray(store.gameSuspiciousLogs)) store.gameSuspiciousLogs = [];
  const entry: GameSuspiciousActivityRecord = {
    id: `gsusp_${crypto.randomBytes(5).toString('hex')}`,
    uid: params.uid,
    username: params.username,
    gameId: params.gameId,
    roomId: params.roomId,
    roomCode: params.roomCode,
    reason: params.reason,
    severity: params.severity,
    details: params.details.slice(0, 400),
    reviewed: false,
    reviewedBy: null,
    createdAt: new Date().toISOString(),
  };
  store.gameSuspiciousLogs.unshift(entry);
  if (store.gameSuspiciousLogs.length > 250) {
    store.gameSuspiciousLogs.length = 250;
  }
  persistStore();
  return entry;
}

function sanitizeRoomSettings(
  gameId: PlayTogetherGameId,
  raw?: Partial<GameRoomSettings> | null
): GameRoomSettings {
  const assets = getStore().gameAssetConfig;
  const disabledTracks = new Set(assets?.disabledKartTracks || []);
  const disabledLocs = new Set(assets?.disabledFishingLocations || []);
  const disabledThemes = new Set(assets?.disabledBoardThemes || []);
  const out: GameRoomSettings = {};

  if (gameId === 'kart_smash') {
    const reqTrack = String(raw?.trackId || 'golden_circuit');
    const trackValid =
      KART_TRACK_CATALOG.some((t) => t.id === reqTrack) && !disabledTracks.has(reqTrack);
    out.trackId = trackValid
      ? reqTrack
      : KART_TRACK_CATALOG.find((t) => !disabledTracks.has(t.id))?.id || 'golden_circuit';
    out.enableItems = typeof raw?.enableItems === 'boolean' ? raw.enableItems : true;
    out.totalLaps = Math.max(1, Math.min(5, Math.floor(Number(raw?.totalLaps) || KART_RACE_TOTAL_LAPS)));
  } else if (gameId === 'chess_duel') {
    const reqTc = String(raw?.timeControlId || 'BLITZ_5M');
    out.timeControlId = CHESS_TIME_CONTROLS.some((t) => t.id === reqTc) ? reqTc : 'BLITZ_5M';
    out.allowUndo = Boolean(raw?.allowUndo);
    const reqTheme = String(raw?.boardTheme || 'classic_emerald');
    const themeOk =
      BOARD_THEME_CATALOG.some((t) => t.id === reqTheme) && !disabledThemes.has(reqTheme);
    out.boardTheme = themeOk
      ? reqTheme
      : BOARD_THEME_CATALOG.find((t) => !disabledThemes.has(t.id))?.id || 'classic_emerald';
  } else if (gameId === 'carrom_adda' || gameId === 'pool_8ball') {
    const fallback = gameId === 'carrom_adda' ? 'rosewood_gold' : 'classic_emerald';
    const reqTheme = String(raw?.boardTheme || fallback);
    const themeOk =
      BOARD_THEME_CATALOG.some((t) => t.id === reqTheme) && !disabledThemes.has(reqTheme);
    out.boardTheme = themeOk
      ? reqTheme
      : BOARD_THEME_CATALOG.find((t) => !disabledThemes.has(t.id))?.id || fallback;
  } else if (gameId === 'quiz_battle') {
    out.quizCategory = raw?.quizCategory ? String(raw.quizCategory).trim().slice(0, 40) : 'ALL';
    const diff = String(raw?.quizDifficulty || 'ALL').toUpperCase();
    out.quizDifficulty = ['ALL', 'EASY', 'MEDIUM', 'HARD'].includes(diff) ? diff : 'ALL';
    out.dailyChallenge = Boolean(raw?.dailyChallenge);
  } else if (gameId === 'ludo_royale') {
    out.ludoExitRule = raw?.ludoExitRule === 'ONE_OR_SIX' ? 'ONE_OR_SIX' : 'SIX_ONLY';
    out.ludoFastCaptureBonus =
      typeof raw?.ludoFastCaptureBonus === 'boolean' ? raw.ludoFastCaptureBonus : true;
  } else if (gameId === 'lucky_fishing') {
    const reqLoc = String(raw?.fishingLocationId || 'coral_lagoon');
    const locOk =
      FISHING_LOCATION_CATALOG.some((l) => l.id === reqLoc) && !disabledLocs.has(reqLoc);
    out.fishingLocationId = locOk
      ? reqLoc
      : FISHING_LOCATION_CATALOG.find((l) => !disabledLocs.has(l.id))?.id || 'coral_lagoon';
    const reqRod = String(raw?.fishingRodId || 'bamboo');
    out.fishingRodId = FISHING_ROD_CATALOG.some((r) => r.id === reqRod) ? reqRod : 'bamboo';
  }
  return out;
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
  for (const g of PLAY_TOGETHER_GAMES) {
    counts[g.id] = 0;
  }
  for (const room of liveGameRooms.values()) {
    if (room.status === 'WAITING' || room.status === 'PLAYING') {
      const realCount = room.players.filter((p) => !p.isBot && !p.isOffline).length;
      counts[room.gameId] = (counts[room.gameId] || 0) + realCount;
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

function buildRankedPlayersForPayout(
  room: GameRoomRecord,
  winnerUid: string,
  tiedWinnerUids?: string[]
): GameRoomPlayer[] {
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

  const tiedSet = new Set(tiedWinnerUids && tiedWinnerUids.length > 0 ? tiedWinnerUids : [winnerUid]);
  const winners = room.players.filter((p) => tiedSet.has(p.uid));
  if (winners.length === 0 && room.players[0]) {
    winners.push(room.players[0]);
    tiedSet.add(room.players[0].uid);
  }
  const rest = room.players
    .filter((p) => !tiedSet.has(p.uid))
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
  return [...winners, ...rest];
}

function payoutWinner(
  room: GameRoomRecord,
  winnerUid: string,
  options?: { singleWinnerOnly?: boolean; tiedWinnerUids?: string[] }
) {
  if (room.status === 'FINISHED') return;
  const tiedPlayers =
    options?.tiedWinnerUids && options.tiedWinnerUids.length > 1
      ? room.players.filter((p) => options.tiedWinnerUids!.includes(p.uid))
      : [];
  const isDraw = tiedPlayers.length > 1;
  const winner = tiedPlayers[0] || room.players.find((p) => p.uid === winnerUid) || room.players[0];
  if (!winner) return;
  const winnerUidSet = new Set(isDraw ? tiedPlayers.map((p) => p.uid) : [winner.uid]);

  recalculateEscrow(room);
  const now = new Date().toISOString();
  room.status = 'FINISHED';
  room.isPaused = false;
  room.pausedAtMs = null;
  room.pausedByUid = null;
  room.isDraw = isDraw;
  room.tiedWinnerUids = isDraw ? tiedPlayers.map((p) => p.uid) : [winner.uid];
  room.winnerUid = winner.uid;
  room.winnerName = isDraw ? `Draw (${tiedPlayers.map((p) => p.username).join(' & ')})` : winner.username;
  room.finishedAt = now;
  bumpRoomSync(room, now);
  clearBotTurnTimer(room.id);

  const store = getStore();
  const spec = PLAY_TOGETHER_GAME_MAP[room.gameId];
  const hasPositions = Boolean(spec?.hasPositions) && !options?.singleWinnerOnly;

  // Award XP & Daily-Task progress to every REAL player in BOTH Free and Paid modes
  const xpAwardedByUid: Record<string, number> = {};
  let winnerStreakCount = 0;

  for (const p of room.players) {
    if (p.isBot) continue;
    const isWin = winnerUidSet.has(p.uid);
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
      winnerStreakCount = Math.max(winnerStreakCount, prof.currentWinStreak);
    } else {
      prof.currentWinStreak = 0;
    }
  }

  room.xpAwardedByUid = xpAwardedByUid;
  room.streakBonusCoins = 0;
  room.winnerStreakCount = winnerStreakCount;
  updateUserPerGameStatsForMatch(room, winnerUidSet, isDraw, now);

  // FREE MODE IS PRACTICE ONLY: NO RIVO Coins given or taken, NO coin prizes, NO coin rewards
  if (room.mode !== 'PAID' || room.isPractice) {
    room.payoutCoins = 0;
    room.payouts = [];
    if (!room.isPractice) {
      recordWeeklyLeaderboardMatch(room, winner.uid, 0);
      store.gameMatches.unshift({
        id: `gm_${crypto.randomBytes(5).toString('hex')}`,
        gameType: room.gameId,
        roomCode: room.roomCode,
        isPrivate: room.isPrivate,
        visibility: room.isPrivate ? 'PRIVATE' : 'PUBLIC',
        entryFeeCoins: 0,
        winningPrizeCoins: 0,
        collectedPotCoins: 0,
        platformPoolContributionCoins: 0,
        players: room.players
          .filter((p) => !p.isBot)
          .map((p) => ({
            uid: p.uid,
            rivoId: p.rivoId,
            username: p.username,
            avatarUrl: p.avatarUrl,
            score: p.score,
          })),
        winnerUid: winner.uid,
        winnerName: room.winnerName,
        winnerUids: room.tiedWinnerUids,
        payoutPerWinnerCoins: 0,
        status: 'FINISHED',
        createdAt: room.createdAt,
        finishedAt: now,
      });
      if (store.gameMatches.length > 200) {
        store.gameMatches.length = 200;
      }
    }
    persistStore();
    return;
  }

  // PAID MODE: real players only, prize pool = totalFees - 10%, split by finishing position (and split equally on exact tie)
  const rankedRealPlayers = buildRankedPlayersForPayout(room, winner.uid, room.tiedWinnerUids).filter((p) => !p.isBot);
  const paidPlayersCount = room.players.filter((p) => !p.isBot && p.paidCoins > 0).length;
  const dist = calculatePaidPrizeDistribution({
    entryFeeCoins: room.entryFeeCoins,
    paidPlayerCount: paidPlayersCount > 0 ? paidPlayersCount : rankedRealPlayers.length,
    rankedPlayers: rankedRealPlayers.map((p) => ({ uid: p.uid, username: p.username })),
    hasPositions,
  });

  let plannedPayouts: PaidPrizePayoutEntry[] = dist.payouts;
  const realTiedWinners = rankedRealPlayers.filter((p) => winnerUidSet.has(p.uid));
  if (isDraw && realTiedWinners.length > 1 && dist.prizePool > 0) {
    const tiedTierCount = Math.min(realTiedWinners.length, dist.payouts.length);
    const combinedTopCoins =
      tiedTierCount > 0
        ? dist.payouts.slice(0, tiedTierCount).reduce((s, e) => s + e.coins, 0)
        : dist.prizePool;
    const baseEach = Math.floor(combinedTopCoins / realTiedWinners.length);
    const rem = combinedTopCoins - baseEach * realTiedWinners.length;
    const tiedSharePct = Math.round(((combinedTopCoins / dist.prizePool) * 100) / realTiedWinners.length);
    const splitEntries: PaidPrizePayoutEntry[] = realTiedWinners.map((w, idx) => ({
      uid: w.uid,
      username: w.username,
      position: 1,
      sharePct: tiedSharePct,
      coins: baseEach + (idx < rem ? 1 : 0),
    }));
    const lowerEntries = dist.payouts.slice(tiedTierCount);
    plannedPayouts = [...splitEntries, ...lowerEntries];
  }

  let totalDistributed = 0;
  const finalPayouts: PaidPrizePayoutEntry[] = [];

  for (const entry of plannedPayouts) {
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

    const placeLabel = isDraw && entry.position === 1
      ? 'Tied 1st place'
      : entry.position === 1
        ? '1st place'
        : entry.position === 2
          ? '2nd place'
          : `${entry.position}rd place`;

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
    winnerName: room.winnerName,
    winnerUids: room.tiedWinnerUids,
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

function getLudoMovableTokens(
  tokens: [number, number, number, number],
  roll: number,
  exitRule: 'SIX_ONLY' | 'ONE_OR_SIX' = 'SIX_ONLY'
): number[] {
  const movable: number[] = [];
  for (let i = 0; i < 4; i++) {
    const pos = tokens[i];
    if (pos === -1) {
      if (roll === 6 || (exitRule === 'ONE_OR_SIX' && roll === 1)) movable.push(i);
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

function createLudoState(players: GameRoomPlayer[], turnTimeoutSec: number = LUDO_RULES_CONFIG.turnTimeoutSec): LudoGameState {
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
    turnDurationMs: Math.max(10, Math.min(120, Math.floor(turnTimeoutSec || LUDO_RULES_CONFIG.turnTimeoutSec))) * 1000,
    lastMove: null,
  };
}

function createQuizState(
  timeLimitSec = 15,
  settings?: GameRoomSettings
): QuizBattleState {
  const adminQuestions = Array.isArray(getStore().quizQuestions)
    ? getStore().quizQuestions!.filter((q) => q.approved !== false)
    : [];
  const sourcePool: QuizBattleQuestion[] =
    adminQuestions.length > 0
      ? adminQuestions.map((q) => ({
          id: q.id,
          category: q.category,
          difficulty: q.difficulty,
          prompt: q.prompt,
          options: [q.options[0], q.options[1], q.options[2], q.options[3]] as [string, string, string, string],
          correctIndex: q.correctIndex,
        }))
      : [...QUIZ_BATTLE_QUESTIONS];

  const reqCategory = settings?.quizCategory && settings.quizCategory !== 'ALL' ? settings.quizCategory : null;
  const reqDifficulty =
    settings?.quizDifficulty && settings.quizDifficulty !== 'ALL' ? settings.quizDifficulty : null;

  let filtered = sourcePool.filter((q) => {
    if (reqCategory && q.category !== reqCategory) return false;
    if (reqDifficulty && (q.difficulty || 'MEDIUM') !== reqDifficulty) return false;
    return true;
  });
  if (filtered.length < 6) {
    const rest = sourcePool.filter((q) => !filtered.some((f) => f.id === q.id));
    filtered = [...filtered, ...rest];
  }

  const dailyChallenge = Boolean(settings?.dailyChallenge);
  const pool = [...filtered];
  if (dailyChallenge) {
    const seedStr = getUtcDayKey();
    let seed = 0;
    for (let i = 0; i < seedStr.length; i++) seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(nextRand() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
  } else {
    for (let i = pool.length - 1; i > 0; i--) {
      const j = crypto.randomInt(0, i + 1);
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
  }

  // Shuffle option order per question so memorizing A/B/C/D never works
  const selected = pool.slice(0, 6).map((q) => {
    const indices = [0, 1, 2, 3];
    for (let i = 3; i > 0; i--) {
      const j = crypto.randomInt(0, i + 1);
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    const shuffledOptions = indices.map((idx) => q.options[idx]) as [string, string, string, string];
    const newCorrect = indices.indexOf(q.correctIndex) as 0 | 1 | 2 | 3;
    return {
      ...q,
      options: shuffledOptions,
      correctIndex: newCorrect >= 0 ? newCorrect : 0,
    };
  });

  const safeDurationMs = Math.max(10, Math.min(60, Math.floor(timeLimitSec || 15))) * 1000;
  return {
    totalRounds: selected.length,
    currentRound: 0,
    phase: 'QUESTION',
    roundStartedAtMs: Date.now(),
    roundDurationMs: safeDurationMs,
    questions: selected,
    answersByRound: {},
    streakByUid: {},
    category: reqCategory || 'ALL',
    difficulty: reqDifficulty || 'ALL',
    dailyChallenge,
    lastSummary: dailyChallenge
      ? `Daily Quiz Challenge live! ${selected.length} curated questions.`
      : 'Round 1 live! Answer quickly for speed & streak bonuses.',
    winnerUid: null,
  };
}

export interface PoolBallState {
  num: number; // 0 = cue ball, 1..7 = solids, 8 = eight ball, 9..15 = stripes
  x: number;
  y: number;
  pocketed: boolean;
}

const POOL_TABLE_W = 360;
const POOL_TABLE_H = 540;
const POOL_RAIL = 28;
const POOL_FELT_X = POOL_RAIL;
const POOL_FELT_Y = POOL_RAIL;
const POOL_FELT_W = POOL_TABLE_W - POOL_RAIL * 2;
const POOL_FELT_H = POOL_TABLE_H - POOL_RAIL * 2;
const POOL_BALL_R = 11.2;
const POOL_POCKET_R = 17.5;
const POOL_POCKETS: [number, number][] = [
  [POOL_FELT_X + 4, POOL_FELT_Y + 4],
  [POOL_FELT_X + POOL_FELT_W - 4, POOL_FELT_Y + 4],
  [POOL_FELT_X - 2, POOL_TABLE_H / 2],
  [POOL_FELT_X + POOL_FELT_W + 2, POOL_TABLE_H / 2],
  [POOL_FELT_X + 4, POOL_FELT_Y + POOL_FELT_H - 4],
  [POOL_FELT_X + POOL_FELT_W - 4, POOL_FELT_Y + POOL_FELT_H - 4],
];

export function createStandard16PoolBalls(): PoolBallState[] {
  const cx = POOL_TABLE_W / 2;
  const rackApexY = POOL_FELT_Y + POOL_FELT_H * 0.3;
  const cueY = POOL_FELT_Y + POOL_FELT_H * 0.76;
  const spacing = POOL_BALL_R * 2.08;

  const balls: PoolBallState[] = [
    { num: 0, x: Math.round(cx * 100) / 100, y: Math.round(cueY * 100) / 100, pocketed: false },
  ];
  // Classic 15-ball triangle: 8-ball at center, opposite solid (7) and stripe (13) at back corners
  const order = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 15, 7];
  let idx = 0;
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col <= row; col++) {
      const num = order[idx++];
      const bx = cx + (col - row / 2) * spacing;
      const by = rackApexY - row * (spacing * 0.87);
      balls.push({
        num,
        x: Math.round(bx * 100) / 100,
        y: Math.round(by * 100) / 100,
        pocketed: false,
      });
    }
  }
  return balls;
}

export function findSafePoolCueSpot(
  balls: PoolBallState[],
  desiredX = POOL_TABLE_W / 2,
  desiredY = POOL_FELT_Y + POOL_FELT_H * 0.76
): { x: number; y: number } {
  const minX = POOL_FELT_X + POOL_BALL_R + 2;
  const maxX = POOL_FELT_X + POOL_FELT_W - POOL_BALL_R - 2;
  const minY = POOL_FELT_Y + POOL_BALL_R + 2;
  const maxY = POOL_FELT_Y + POOL_FELT_H - POOL_BALL_R - 2;
  const clamp = (x: number, y: number) => ({
    x: Math.max(minX, Math.min(maxX, x)),
    y: Math.max(minY, Math.min(maxY, y)),
  });
  const isClear = (cx: number, cy: number) => {
    for (const b of balls) {
      if (b.num === 0 || b.pocketed) continue;
      if (Math.hypot(b.x - cx, b.y - cy) < POOL_BALL_R * 2.12) return false;
    }
    return true;
  };
  const base = clamp(desiredX, desiredY);
  if (isClear(base.x, base.y)) {
    return { x: Math.round(base.x * 100) / 100, y: Math.round(base.y * 100) / 100 };
  }
  for (let ring = 1; ring <= 8; ring++) {
    const r = ring * POOL_BALL_R * 1.4;
    for (let step = 0; step < 12; step++) {
      const ang = (step / 12) * Math.PI * 2;
      const cand = clamp(base.x + Math.cos(ang) * r, base.y + Math.sin(ang) * r);
      if (isClear(cand.x, cand.y)) {
        return { x: Math.round(cand.x * 100) / 100, y: Math.round(cand.y * 100) / 100 };
      }
    }
  }
  return { x: Math.round(base.x * 100) / 100, y: Math.round(base.y * 100) / 100 };
}

function simulatePoolPhysicsShot(
  inputBalls: PoolBallState[],
  angleDeg: number,
  power: number,
  spinX: number,
  spinY: number
): {
  balls: PoolBallState[];
  pocketedNums: number[];
  scratched: boolean;
  firstHitNum: number | null;
  cushionsHitCount: number;
} {
  const sim = inputBalls.map((b) => ({
    num: b.num,
    x: b.x,
    y: b.y,
    vx: 0,
    vy: 0,
    pocketed: Boolean(b.pocketed),
  }));

  const cue = sim.find((b) => b.num === 0);
  if (cue) {
    if (cue.pocketed) {
      const safe = findSafePoolCueSpot(inputBalls);
      cue.x = safe.x;
      cue.y = safe.y;
      cue.pocketed = false;
    }
    const angleRad = ((angleDeg - 90) * Math.PI) / 180;
    const speed = 7 + (power / 100) * 16;
    const curvedAngle = angleRad + spinX * 0.065;
    cue.vx = Math.cos(curvedAngle) * speed;
    cue.vy = Math.sin(curvedAngle) * speed;
  }

  const pocketedNums: number[] = [];
  let scratched = false;
  let firstHitNum: number | null = null;
  let cushionsHitCount = 0;
  let spinAppliedOnContact = false;

  for (let frame = 0; frame < 155; frame++) {
    const active = sim.filter((b) => !b.pocketed);
    let maxV = 0;

    for (const b of active) {
      b.x += b.vx;
      b.y += b.vy;
      b.vx *= 0.978;
      b.vy *= 0.978;
      if (Math.abs(b.vx) < 0.06) b.vx = 0;
      if (Math.abs(b.vy) < 0.06) b.vy = 0;

      if (b.x - POOL_BALL_R < POOL_FELT_X) {
        b.x = POOL_FELT_X + POOL_BALL_R;
        b.vx = Math.abs(b.vx) * 0.85;
        if (b.num === 0 && spinX !== 0) b.vy += spinX * 1.4;
        cushionsHitCount += 1;
      } else if (b.x + POOL_BALL_R > POOL_FELT_X + POOL_FELT_W) {
        b.x = POOL_FELT_X + POOL_FELT_W - POOL_BALL_R;
        b.vx = -Math.abs(b.vx) * 0.85;
        if (b.num === 0 && spinX !== 0) b.vy -= spinX * 1.4;
        cushionsHitCount += 1;
      }
      if (b.y - POOL_BALL_R < POOL_FELT_Y) {
        b.y = POOL_FELT_Y + POOL_BALL_R;
        b.vy = Math.abs(b.vy) * 0.85;
        if (b.num === 0 && spinX !== 0) b.vx += spinX * 1.4;
        cushionsHitCount += 1;
      } else if (b.y + POOL_BALL_R > POOL_FELT_Y + POOL_FELT_H) {
        b.y = POOL_FELT_Y + POOL_FELT_H - POOL_BALL_R;
        b.vy = -Math.abs(b.vy) * 0.85;
        if (b.num === 0 && spinX !== 0) b.vx -= spinX * 1.4;
        cushionsHitCount += 1;
      }

      for (const [px, py] of POOL_POCKETS) {
        if (Math.hypot(b.x - px, b.y - py) < POOL_POCKET_R - 2) {
          b.pocketed = true;
          b.vx = 0;
          b.vy = 0;
          if (b.num === 0) {
            scratched = true;
          } else {
            pocketedNums.push(b.num);
          }
          break;
        }
      }
      maxV = Math.max(maxV, Math.hypot(b.vx, b.vy));
    }

    const colliders = sim.filter((b) => !b.pocketed);
    for (let i = 0; i < colliders.length; i++) {
      for (let j = i + 1; j < colliders.length; j++) {
        const a = colliders[i];
        const b = colliders[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const minD = POOL_BALL_R * 2;
        if (d > 0 && d < minD) {
          if (firstHitNum === null) {
            if (a.num === 0 && b.num !== 0) firstHitNum = b.num;
            else if (b.num === 0 && a.num !== 0) firstHitNum = a.num;
          }
          const nx = dx / d;
          const ny = dy / d;
          const ov = (minD - d) / 2;
          a.x -= nx * ov;
          a.y -= ny * ov;
          b.x += nx * ov;
          b.y += ny * ov;
          const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
          if (rel > 0) {
            const imp = rel * 0.94;
            a.vx -= imp * nx;
            a.vy -= imp * ny;
            b.vx += imp * nx;
            b.vy += imp * ny;
            // Apply follow/draw spinY on first cue-ball contact
            if (!spinAppliedOnContact && (a.num === 0 || b.num === 0) && Math.abs(spinY) > 0.05) {
              spinAppliedOnContact = true;
              const cueBody = a.num === 0 ? a : b;
              const dir = a.num === 0 ? 1 : -1;
              cueBody.vx += nx * dir * spinY * imp * 0.28;
              cueBody.vy += ny * dir * spinY * imp * 0.28;
            }
          }
        }
      }
    }

    if (maxV < 0.16) break;
  }

  const finalBalls: PoolBallState[] = sim.map((b) => ({
    num: b.num,
    x: Math.round(b.x * 100) / 100,
    y: Math.round(b.y * 100) / 100,
    pocketed: b.pocketed,
  }));
  const finalCue = finalBalls.find((b) => b.num === 0);
  if (finalCue && finalCue.pocketed) {
    const safe = findSafePoolCueSpot(finalBalls);
    finalCue.x = safe.x;
    finalCue.y = safe.y;
    finalCue.pocketed = false;
  }

  return { balls: finalBalls, pocketedNums, scratched, firstHitNum, cushionsHitCount };
}

function computeBotPoolShot(
  balls: PoolBallState[],
  botGroup: 'SOLIDS' | 'STRIPES' | null
): { angle: number; power: number; shotType: 'CLEAN' | 'BANK' } {
  const cue = balls.find((b) => b.num === 0);
  if (!cue) return { angle: 0, power: 78, shotType: 'CLEAN' };
  const groupCandidates = balls.filter((b) => {
    if (b.pocketed || b.num === 0) return false;
    if (botGroup === 'SOLIDS') return b.num >= 1 && b.num <= 7;
    if (botGroup === 'STRIPES') return b.num >= 9 && b.num <= 15;
    return b.num !== 8;
  });
  const target =
    groupCandidates[0] ||
    balls.find((b) => !b.pocketed && b.num === 8) ||
    balls.find((b) => !b.pocketed && b.num !== 0);
  if (!target) return { angle: 0, power: 72, shotType: 'CLEAN' };
  const rad = Math.atan2(target.y - cue.y, target.x - cue.x);
  const angleDeg = Math.round((((rad * 180) / Math.PI + 90) + (Math.random() - 0.5) * 4) * 10) / 10;
  return {
    angle: angleDeg,
    power: 72 + crypto.randomInt(0, 18),
    shotType: Math.random() < 0.25 ? 'BANK' : 'CLEAN',
  };
}

function createArcadeState(
  gameId: PlayTogetherGameId,
  players: GameRoomPlayer[],
  settings?: GameRoomSettings
): ArcadeGameState {
  const first = players[0]?.username || 'Player 1';
  if (gameId === 'pool_8ball') {
    const initialBalls = createStandard16PoolBalls();
    const groupsByUid: Record<string, 'SOLIDS' | 'STRIPES' | null> = {};
    for (const p of players) {
      groupsByUid[p.uid] = null;
    }
    return {
      kind: 'pool_8ball',
      round: 1,
      maxRounds: 6,
      turnIndex: 0,
      phase: 'ACTIVE',
      lastAction: `16-ball rack set! ${first}, aim your cue to break.`,
      winnerUid: null,
      data: {
        balls: initialBalls,
        ballsLeft: 15,
        solidsLeft: 7,
        stripesLeft: 7,
        groupsByUid,
        ballInHandUid: null,
        foulReason: null,
        eightBallUnlocked: false,
        shotsTaken: 0,
        boardTheme: settings?.boardTheme || 'classic_emerald',
        turnStartedAtMs: Date.now(),
      },
    };
  }
  if (gameId === 'lucky_fishing') {
    const locId = settings?.fishingLocationId || 'coral_lagoon';
    const rodId = settings?.fishingRodId || 'bamboo';
    const locSpec = FISHING_LOCATION_CATALOG.find((l) => l.id === locId) || FISHING_LOCATION_CATALOG[0];
    return {
      kind: 'lucky_fishing',
      round: 1,
      maxRounds: 5,
      turnIndex: 0,
      phase: 'ACTIVE',
      lastAction: `${locSpec.name} is calm & shimmering! ${first}, cast your line.`,
      winnerUid: null,
      data: {
        lastCatch: 'Waiting for first cast...',
        locationId: locId,
        rodId,
        catchesLog: [],
        turnStartedAtMs: Date.now(),
      },
    };
  }
  return {
    kind: gameId,
    round: 1,
    maxRounds: 6,
    turnIndex: 0,
    phase: 'ACTIVE',
    lastAction: `${first} goes first!`,
    winnerUid: null,
    data: {},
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

function createKartRaceState(
  players: GameRoomPlayer[],
  settings?: GameRoomSettings
): KartRaceRoomState {
  const nowMs = Date.now();
  const countdownEndsAtMs = nowMs + 3400;
  const racers: Record<string, KartRaceRacerState> = {};

  players.forEach((p, idx) => {
    const selection = getRaceCarSelectionForUser(p.uid, {
      isBot: false,
      slotIndex: idx,
    });
    p.selectedCar = selection;
    const gridPose = getStartingGridSlotPose(idx);
    racers[p.uid] = {
      uid: p.uid,
      username: p.username,
      isBot: false,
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
      heldItem: null,
      turboUntilMs: 0,
      shieldUntilMs: 0,
      slowedUntilMs: 0,
      itemsUsed: 0,
      lap: 1,
      nextCheckpoint: 1,
      passedCheckpointsOnLap: 0,
      trackT: 0,
      totalProgress: -0.001 * (idx + 1),
      finishedAtMs: null,
      finishRank: null,
      lastUpdateMs: nowMs,
    };
  });

  const enableItems = settings?.enableItems !== false;
  const itemBoxes: KartItemBoxState[] = enableItems
    ? KART_ITEM_BOX_SPOTS.map((spot) => ({
        id: spot.id,
        x: spot.x,
        z: spot.z,
        yaw: spot.yaw,
        active: true,
        respawnAtMs: 0,
      }))
    : [];

  return {
    phase: 'COUNTDOWN',
    trackId: settings?.trackId || 'golden_circuit',
    totalLaps: Math.max(1, Math.min(5, Math.floor(Number(settings?.totalLaps) || KART_RACE_TOTAL_LAPS))),
    countdownEndsAtMs,
    raceStartedAtMs: countdownEndsAtMs,
    firstFinishAtMs: null,
    finishGraceMs: 12000,
    racers,
    itemBoxes,
    lastItemEvent: null,
    finishOrder: [],
    liveOrder: players.map((p) => p.uid),
  };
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
      streakByUid: room.quiz.streakByUid || {},
      category: room.quiz.category || 'ALL',
      difficulty: room.quiz.difficulty || 'ALL',
      dailyChallenge: Boolean(room.quiz.dailyChallenge),
      answeredUids: Object.keys(roundAnswers),
      myAnswer: viewerUid ? roundAnswers[viewerUid] || null : null,
      roundAnswers: room.quiz.phase === 'REVEAL' || room.quiz.phase === 'FINISHED' ? roundAnswers : undefined,
      currentQuestion: currentQ
        ? {
            id: currentQ.id,
            category: currentQ.category,
            difficulty: currentQ.difficulty || 'MEDIUM',
            prompt: currentQ.prompt,
            options: currentQ.options,
            correctIndex: showCorrect ? currentQ.correctIndex : null,
          }
        : null,
    };
  }

  let safeChess: Record<string, unknown> | null = null;
  if (room.chess) {
    const { undoStack: _omitUndo, ...restChess } = room.chess;
    safeChess = {
      ...restChess,
      clocksMs: getLiveChessRemainingClocks(room.chess, Date.now()),
    };
  }

  // Space Traitor dead-player chat isolation: hide dead players' lobby messages from living players mid-match
  let visibleMessages = room.lobbyMessages.slice(-25);
  if (
    room.gameId === 'space_traitor' &&
    room.status === 'PLAYING' &&
    room.spaceTraitor &&
    viewerUid
  ) {
    const st = room.spaceTraitor;
    const viewerAlive = Boolean(st.players[viewerUid]?.alive);
    if (viewerAlive) {
      visibleMessages = visibleMessages.filter((m) => st.players[m.uid]?.alive !== false);
    }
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
    isPractice: false,
    isPrivate: room.isPrivate,
    isLocked: Boolean(room.isLocked),
    voiceEnabled: room.voiceEnabled !== false,
    hasPassword: room.hasPassword,
    settings: room.settings || {},
    hostUid: room.hostUid,
    status: room.status,
    players: room.players.map((p) => ({
      ...p,
      elo: getUserEloForGame(p.uid, room.gameId),
    })),
    invitedUids: room.invitedUids,
    lobbyMessages: visibleMessages,
    lobbyEmotes: room.lobbyEmotes.slice(-10),
    ludo: room.ludo,
    quiz: safeQuiz,
    arcade: room.arcade,
    chess: safeChess,
    carrom: room.carrom,
    kartRace: room.kartRace,
    spaceTraitor:
      room.spaceTraitor && viewerUid
        ? serializeSpaceTraitorForViewer(room.spaceTraitor, viewerUid, room.status === 'FINISHED')
        : null,
    winnerUid: room.winnerUid,
    winnerName: room.winnerName,
    isDraw: Boolean(room.isDraw),
    tiedWinnerUids: room.tiedWinnerUids || [],
    isPaused: Boolean(room.isPaused),
    pausedAtMs: room.pausedAtMs ?? null,
    pausedByUid: room.pausedByUid ?? null,
    payoutCoins: room.payoutCoins,
    payouts: room.payouts || [],
    streakBonusCoins: room.streakBonusCoins,
    winnerStreakCount: room.winnerStreakCount,
    xpAwardedByUid: room.xpAwardedByUid || {},
    weeklyTop3: getWeeklyGameLeaderboard(room.gameId, 3),
    cancelReason: room.cancelReason,
    syncSeq: room.syncSeq || 1,
    createdAt: room.createdAt,
    startedAt: room.startedAt,
    finishedAt: room.finishedAt,
    updatedAt: room.updatedAt,
  };
}

export function listAllGameRoomsForAdmin() {
  const out = Array.from(liveGameRooms.values()).map((room) => ({
    id: room.id,
    roomCode: room.roomCode,
    title: room.title,
    gameId: room.gameId,
    mode: room.mode,
    status: room.status,
    isPaused: Boolean(room.isPaused),
    isPractice: Boolean(room.isPractice),
    isPrivate: Boolean(room.isPrivate),
    entryFeeCoins: room.entryFeeCoins,
    prizePoolCoins: room.prizePoolCoins,
    totalEscrowCoins: room.totalEscrowCoins,
    minPlayers: room.minPlayers,
    maxPlayers: room.maxPlayers,
    playerCount: room.players.length,
    hostUid: room.hostUid,
    winnerName: room.winnerName,
    players: room.players.map((p) => ({
      uid: p.uid,
      username: p.username,
      isHost: p.isHost,
      isBot: Boolean(p.isBot),
      paidCoins: p.paidCoins,
      score: p.score,
    })),
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  }));
  out.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return out;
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
  voiceEnabled?: boolean;
  settings?: Partial<GameRoomSettings> | null;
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
  const centralRule = getResolvedGameRule(params.gameId, getStore().gameConfig);
  if (!centralRule.enabled) {
    throw new Error(`${spec.name} is temporarily disabled by admin.`);
  }
  if (params.isPractice) {
    throw new Error('Bots and AI opponents are disabled. Play with real RIVO users.');
  }
  const allowedModes = Array.isArray(centralRule.allowedModes) ? centralRule.allowedModes : ['FREE', 'PAID'];
  const mode: GameRoomMode = params.mode === 'PAID' ? 'PAID' : 'FREE';
  if (!allowedModes.includes(mode)) {
    throw new Error(`${mode} mode is currently disabled for ${spec.name} by admin.`);
  }
  const entryFeeCoins =
    mode === 'PAID'
      ? Math.max(10, Math.min(50_000, Math.floor(Number(params.entryFeeCoins) || 50)))
      : 0;
  const effectiveMinPlayers = Math.max(2, centralRule.minPlayers);
  const maxPlayers = Math.max(
    effectiveMinPlayers,
    Math.min(centralRule.maxPlayers, Math.floor(Number(params.maxPlayers) || centralRule.maxPlayers))
  );
  const timeLimitSec = Math.max(
    10,
    Math.min(120, Math.floor(Number(params.timeLimitSec) || centralRule.turnTimeoutSec || spec.defaultTimeLimitSec || 30))
  );
  const rawPassword = String(params.password || '').trim();
  const hasPassword = rawPassword.length > 0;
  const wantPrivate = Boolean(params.isPrivate || hasPassword);
  const isPrivate = wantPrivate
    ? centralRule.allowPrivate !== false
    : centralRule.allowPublic === false;
  const voiceEnabled =
    centralRule.voiceEnabled !== false && (typeof params.voiceEnabled === 'boolean' ? params.voiceEnabled : true);
  const settings = sanitizeRoomSettings(spec.id, params.settings);
  const now = new Date().toISOString();
  const roomId = `groom_${crypto.randomBytes(6).toString('hex')}`;
  const room: GameRoomRecord = {
    id: roomId,
    roomCode: generateRoomCode(),
    title: String(params.title || `${params.host.username}'s ${spec.name}`)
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
    isPractice: false,
    isPrivate,
    isLocked: false,
    voiceEnabled,
    hasPassword,
    passwordHash: hasPassword ? hashRoomPassword(rawPassword) : null,
    settings,
    hostUid: params.host.uid,
    status: 'WAITING',
    players: [],
    invitedUids: [],
    kickedUids: [],
    lobbyMessages: [],
    lobbyEmotes: [],
    ludo: null,
    quiz: null,
    arcade: null,
    chess: null,
    carrom: null,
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
    syncSeq: 1,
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

  assignBoardTeams(room);
  recalculateEscrow(room);
  liveGameRooms.set(room.id, room);
  persistStore();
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
  const centralRule = getResolvedGameRule(params.gameId, getStore().gameConfig);
  if (!centralRule.enabled) {
    throw new Error(`${spec.name} is temporarily disabled by admin.`);
  }
  const mode: GameRoomMode = params.mode === 'PAID' ? 'PAID' : 'FREE';
  const entryFeeCoins =
    mode === 'PAID'
      ? Math.max(10, Math.min(50_000, Math.floor(Number(params.entryFeeCoins) || spec.defaultEntryCoins || 100)))
      : 0;

  // ELO-aware fair matchmaking: skip locked/kicked/blocked lobbies, match closest skill first
  const myElo = getUserEloForGame(params.player.uid, params.gameId);
  const candidates = Array.from(liveGameRooms.values())
    .filter(
      (r) =>
        r.gameId === params.gameId &&
        r.status === 'WAITING' &&
        !r.isPrivate &&
        !r.isLocked &&
        !r.hasPassword &&
        !r.isPractice &&
        r.mode === mode &&
        r.entryFeeCoins === entryFeeCoins &&
        !r.kickedUids.includes(params.player.uid) &&
        !r.players.some((p) => arePlayersBlockedBetween(params.player.uid, p.uid)) &&
        (r.players.some((p) => p.uid === params.player.uid) || r.players.length < r.maxPlayers)
    )
    .sort((a, b) => {
      const avgA =
        a.players.reduce((s, p) => s + getUserEloForGame(p.uid, params.gameId), 0) /
        Math.max(1, a.players.length);
      const avgB =
        b.players.reduce((s, p) => s + getUserEloForGame(p.uid, params.gameId), 0) /
        Math.max(1, b.players.length);
      const eloDiffA = Math.abs(avgA - myElo);
      const eloDiffB = Math.abs(avgB - myElo);
      if (Math.abs(eloDiffA - eloDiffB) > 150) return eloDiffA - eloDiffB;
      return b.players.length - a.players.length;
    });

  if (candidates.length > 0) {
    const target = candidates[0];
    joinUserGameRoom({ room: target, player: params.player });
    return { room: target, joinedExisting: true };
  }

  const created = createUserGameRoom({
    gameId: params.gameId,
    mode,
    entryFeeCoins,
    maxPlayers: centralRule.maxPlayers,
    isPrivate: false,
    isPractice: false,
    timeLimitSec: centralRule.turnTimeoutSec,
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
  if (room.status !== 'WAITING') {
    throw new Error('This game room has already started or closed.');
  }
  if (room.isLocked) {
    throw new Error('This lobby is currently locked by the host.');
  }
  if (Array.isArray(room.kickedUids) && room.kickedUids.includes(player.uid)) {
    throw new Error('You were removed from this lobby by the host.');
  }
  if (room.players.some((p) => arePlayersBlockedBetween(player.uid, p.uid))) {
    throw new Error('Cannot join this lobby due to player block settings.');
  }
  if (room.players.length >= room.maxPlayers) {
    throw new Error(`Room is full (${room.maxPlayers}/${room.maxPlayers} players).`);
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
    isReady: false,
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
  bumpRoomSync(room, now);
  persistStore();
  return room;
}

export function kickPlayerFromGameRoom(
  room: GameRoomRecord,
  actorUid: string,
  targetUid: string
): { refundedCoins: number } {
  if (room.hostUid !== actorUid) {
    throw new Error('Only the room host can remove players.');
  }
  if (room.status !== 'WAITING') {
    throw new Error('Players can only be removed before the match starts.');
  }
  if (targetUid === actorUid) {
    throw new Error('Host cannot kick themselves.');
  }
  const idx = room.players.findIndex((p) => p.uid === targetUid);
  if (idx === -1) {
    throw new Error('Player not found in this lobby.');
  }
  const target = room.players[idx];
  let refundedCoins = 0;
  if (target.paidCoins > 0) {
    refundEntryFee(target.uid, target.paidCoins, room, 'Removed from lobby by host');
    refundedCoins = target.paidCoins;
    target.paidCoins = 0;
  }
  room.players.splice(idx, 1);
  if (!Array.isArray(room.kickedUids)) room.kickedUids = [];
  if (!room.kickedUids.includes(targetUid)) room.kickedUids.push(targetUid);
  assignBoardTeams(room);
  recalculateEscrow(room);
  bumpRoomSync(room);
  persistStore();
  return { refundedCoins };
}

export function toggleGameRoomLock(
  room: GameRoomRecord,
  actorUid: string,
  locked?: boolean
): GameRoomRecord {
  if (room.hostUid !== actorUid) {
    throw new Error('Only the room host can lock or unlock this lobby.');
  }
  if (room.status !== 'WAITING') {
    throw new Error('Lobby lock can only be changed before the match starts.');
  }
  room.isLocked = typeof locked === 'boolean' ? locked : !room.isLocked;
  bumpRoomSync(room);
  persistStore();
  return room;
}

export function transferGameRoomHost(
  room: GameRoomRecord,
  actorUid: string,
  targetUid: string
): GameRoomRecord {
  if (room.hostUid !== actorUid) {
    throw new Error('Only the current host can transfer ownership.');
  }
  if (targetUid === actorUid) return room;
  const target = room.players.find((p) => p.uid === targetUid && !p.isBot && !p.forfeited);
  if (!target) {
    throw new Error('Target player must be an active member of this room.');
  }
  room.hostUid = target.uid;
  room.players.forEach((p) => {
    p.isHost = p.uid === target.uid;
    if (p.isHost) p.isReady = true;
  });
  bumpRoomSync(room);
  persistStore();
  return room;
}

export function toggleGameRoomVoice(
  room: GameRoomRecord,
  actorUid: string,
  enabled?: boolean
): GameRoomRecord {
  if (room.hostUid !== actorUid) {
    throw new Error('Only the room host can toggle voice chat for this room.');
  }
  const centralRule = getResolvedGameRule(room.gameId, getStore().gameConfig);
  const next = typeof enabled === 'boolean' ? enabled : !room.voiceEnabled;
  if (next && !centralRule.voiceEnabled) {
    throw new Error('Voice chat is currently disabled for this game by admin.');
  }
  room.voiceEnabled = next;
  bumpRoomSync(room);
  persistStore();
  return room;
}

export function updateGameRoomSettings(
  room: GameRoomRecord,
  actorUid: string,
  patch: {
    maxPlayers?: number;
    timeLimitSec?: number;
    isPrivate?: boolean;
    settings?: Partial<GameRoomSettings>;
  }
): GameRoomRecord {
  if (room.hostUid !== actorUid) {
    throw new Error('Only the room host can update lobby settings.');
  }
  if (room.status !== 'WAITING') {
    throw new Error('Game settings are locked once the match has started.');
  }
  const centralRule = getResolvedGameRule(room.gameId, getStore().gameConfig);
  if (typeof patch.maxPlayers === 'number' && Number.isFinite(patch.maxPlayers)) {
    const minAllowed = Math.max(centralRule.minPlayers, room.players.length);
    room.maxPlayers = Math.max(minAllowed, Math.min(centralRule.maxPlayers, Math.floor(patch.maxPlayers)));
  }
  if (typeof patch.timeLimitSec === 'number' && Number.isFinite(patch.timeLimitSec)) {
    room.timeLimitSec = Math.max(10, Math.min(120, Math.floor(patch.timeLimitSec)));
  }
  if (typeof patch.isPrivate === 'boolean') {
    if (patch.isPrivate && centralRule.allowPrivate === false) {
      throw new Error('Private lobbies are disabled for this game.');
    }
    if (!patch.isPrivate && centralRule.allowPublic === false) {
      throw new Error('Public lobbies are disabled for this game.');
    }
    room.isPrivate = patch.isPrivate;
  }
  if (patch.settings && typeof patch.settings === 'object') {
    room.settings = sanitizeRoomSettings(room.gameId, {
      ...(room.settings || {}),
      ...patch.settings,
    });
  }
  bumpRoomSync(room);
  persistStore();
  return room;
}

export function fillPracticeBotsInUserGameRoom(_room: GameRoomRecord, _actorUid: string): GameRoomRecord {
  throw new Error('Bots and AI opponents are disabled. Play with real RIVO users.');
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
  bumpRoomSync(room);
  return room;
}

export function inviteToUserGameRoom(room: GameRoomRecord, actorUid: string, targetUid: string): GameRoomRecord {
  if (!room.players.some((p) => p.uid === actorUid)) {
    throw new Error('Only players in this game room can send invites.');
  }
  if (arePlayersBlockedBetween(actorUid, targetUid)) {
    throw new Error('Cannot invite a blocked player.');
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
      clearBotTurnTimer(room.id);
      recalculateEscrow(room);
      bumpRoomSync(room);
      persistStore();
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
    bumpRoomSync(room);
    persistStore();
    return { refundedCoins, roomCancelled: false };
  }

  if (room.status === 'PLAYING' && room.players.length >= 2) {
    player.forfeited = true;
    const remaining = room.players.filter((p) => p.uid !== uid && !p.forfeited);
    if (remaining.length === 1) {
      payoutWinner(room, remaining[0].uid, { singleWinnerOnly: true });
    } else if (room.hostUid === uid && remaining.length > 0) {
      room.hostUid = remaining[0].uid;
      room.players.forEach((p) => {
        p.isHost = p.uid === room.hostUid;
      });
      bumpRoomSync(room);
      persistStore();
    } else {
      bumpRoomSync(room);
      persistStore();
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
  clearBotTurnTimer(room.id);
  recalculateEscrow(room);
  bumpRoomSync(room);
  if (!room.isPractice) persistStore();
  return { totalRefundedCoins, refundedCount };
}

function initializeMatchState(room: GameRoomRecord) {
  clearBotTurnTimer(room.id);
  room.status = 'PLAYING';
  room.isPaused = false;
  room.pausedAtMs = null;
  room.pausedByUid = null;
  room.isDraw = false;
  room.tiedWinnerUids = [];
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
  const centralRule = getResolvedGameRule(room.gameId, getStore().gameConfig);
  const settings = room.settings || {};

  room.ludo = null;
  room.quiz = null;
  room.arcade = null;
  room.chess = null;
  room.carrom = null;
  room.kartRace = null;
  room.spaceTraitor = null;

  if (room.gameId === 'ludo_royale') {
    room.ludo = createLudoState(room.players, centralRule.turnTimeoutSec);
  } else if (room.gameId === 'quiz_battle') {
    room.quiz = createQuizState(room.timeLimitSec || centralRule.turnTimeoutSec, settings);
  } else if (room.gameId === 'chess_duel') {
    room.chess = createChessState({
      whiteUid: room.players[0].uid,
      blackUid: room.players[1]?.uid || room.players[0].uid,
      timeControlId: settings.timeControlId || 'BLITZ_5M',
      allowUndo: Boolean(settings.allowUndo),
      boardTheme: settings.boardTheme || 'classic_emerald',
    });
  } else if (room.gameId === 'carrom_adda') {
    room.carrom = createCarromState(room.players, settings.boardTheme || 'rosewood_gold');
  } else if (room.gameId === 'kart_smash') {
    room.kartRace = createKartRaceState(room.players, settings);
  } else if (room.gameId === 'space_traitor') {
    room.spaceTraitor = createSpaceTraitorState(room.players);
  } else {
    room.arcade = createArcadeState(room.gameId, room.players, settings);
  }
  bumpRoomSync(room);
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
  const centralRule = getResolvedGameRule(room.gameId, getStore().gameConfig);
  if (!centralRule.enabled) {
    throw new Error(`${spec.name} is temporarily disabled by admin.`);
  }

  // Strictly block bots in Paid mode
  if (room.mode === 'PAID' && room.players.some((p) => p.isBot)) {
    throw new Error('Paid mode only allows real players (no bots).');
  }

  // Strictly enforce minimum players before starting (both Free and Paid)
  const requiredNow = Math.max(centralRule.minPlayers, room.minPlayers || centralRule.minPlayers);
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
  if (room.players.length > centralRule.maxPlayers) {
    throw new Error(`Maximum ${centralRule.maxPlayers} players allowed for ${spec.name}.`);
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

export function pauseUserGameRoom(room: GameRoomRecord, actorUid: string): GameRoomRecord {
  if (room.status !== 'PLAYING') {
    throw new Error('Only an active match can be paused.');
  }
  if (!room.players.some((p) => p.uid === actorUid)) {
    throw new Error('You must be a player in this match to pause.');
  }
  if (room.hostUid !== actorUid) {
    throw new Error('Only the room host can pause the match.');
  }
  const centralRule = getResolvedGameRule(room.gameId, getStore().gameConfig);
  if (!centralRule.pauseAllowed) {
    throw new Error('Pausing is disabled for this game.');
  }
  if (room.isPaused) {
    return room;
  }
  clearBotTurnTimer(room.id);
  room.isPaused = true;
  room.pausedAtMs = Date.now();
  room.pausedByUid = actorUid;
  bumpRoomSync(room);
  if (!room.isPractice) persistStore();
  return room;
}

export function resumeUserGameRoom(room: GameRoomRecord, actorUid: string): GameRoomRecord {
  if (room.status !== 'PLAYING') {
    throw new Error('Only an active match can be resumed.');
  }
  if (room.hostUid !== actorUid && room.pausedByUid !== actorUid) {
    throw new Error('Only the room host can resume the match.');
  }
  if (!room.isPaused) {
    return room;
  }
  const nowMs = Date.now();
  const pausedDurationMs = Math.max(0, nowMs - (room.pausedAtMs || nowMs));
  // Shift active timers forward so turns, races, and offline grace clocks do not expire while paused
  if (room.ludo && room.ludo.turnStartedAtMs) {
    room.ludo.turnStartedAtMs += pausedDurationMs;
  }
  if (room.quiz && room.quiz.roundStartedAtMs) {
    room.quiz.roundStartedAtMs += pausedDurationMs;
  }
  if (room.chess) {
    room.chess.lastTurnStartedAtMs += pausedDurationMs;
  }
  if (room.kartRace) {
    room.kartRace.countdownEndsAtMs += pausedDurationMs;
    room.kartRace.raceStartedAtMs += pausedDurationMs;
    if (room.kartRace.firstFinishAtMs !== null) {
      room.kartRace.firstFinishAtMs += pausedDurationMs;
    }
    for (const r of Object.values(room.kartRace.racers)) {
      r.lastUpdateMs += pausedDurationMs;
      if (r.turboUntilMs > 0) r.turboUntilMs += pausedDurationMs;
      if (r.shieldUntilMs > 0) r.shieldUntilMs += pausedDurationMs;
      if (r.slowedUntilMs > 0) r.slowedUntilMs += pausedDurationMs;
    }
    for (const b of room.kartRace.itemBoxes || []) {
      if (b.respawnAtMs > 0) b.respawnAtMs += pausedDurationMs;
    }
  }
  for (const p of room.players) {
    if (p.offlineSinceMs) {
      p.offlineSinceMs += pausedDurationMs;
    }
  }
  room.isPaused = false;
  room.pausedAtMs = null;
  room.pausedByUid = null;
  bumpRoomSync(room, new Date(nowMs).toISOString());
  runPracticeBotTurnsIfNeeded(room);
  if (!room.isPractice) persistStore();
  return room;
}

export function restartUserGameRoom(room: GameRoomRecord, actorUid: string): GameRoomRecord {
  if (room.status === 'FINISHED') {
    return playAgainUserGameRoom(room, actorUid);
  }
  if (room.status !== 'PLAYING') {
    throw new Error('Match cannot be restarted in its current state.');
  }
  if (room.hostUid !== actorUid) {
    throw new Error('Only the room host can restart an active match.');
  }
  if (room.mode === 'PAID') {
    throw new Error('Paid matches cannot be restarted mid-game. Finish or cancel to issue refunds.');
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
  const centralRule = getResolvedGameRule(room.gameId, getStore().gameConfig);
  if (!centralRule.enabled) {
    throw new Error(`${spec.name} is temporarily disabled by admin.`);
  }

  const requiredNow = Math.max(centralRule.minPlayers, room.minPlayers || centralRule.minPlayers);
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
    const topScore = sorted[0]?.score ?? 0;
    const tiedWinners = sorted.filter((p) => p.score === topScore);
    const winner = sorted[0];
    arcade.phase = 'FINISHED';
    if (tiedWinners.length > 1) {
      arcade.winnerUid = winner.uid;
      arcade.lastAction = `Match tied at ${topScore} pts between ${tiedWinners.map((w) => w.username).join(' & ')}!`;
      payoutWinner(room, winner.uid, { tiedWinnerUids: tiedWinners.map((w) => w.uid) });
    } else {
      arcade.winnerUid = winner.uid;
      arcade.lastAction = `${winner.username} wins with ${winner.score} pts!`;
      payoutWinner(room, winner.uid);
    }
  }
}

export function needsPracticeBotTurn(_room: GameRoomRecord): boolean {
  return false;
}

export function executeSinglePracticeBotStep(_room: GameRoomRecord): {
  stepped: boolean;
  delayAfterMs: number;
} {
  return { stepped: false, delayAfterMs: 0 };
}

function runPracticeBotTurnsIfNeeded(_room: GameRoomRecord) {
  // Bots & AI players are completely disabled — real registered users only.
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
  if (room.isPaused) {
    throw new Error('Game is paused. Resume the match to continue.');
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
          bumpRoomSync(room, now);
          return room;
        }
      } else {
        ludo.consecutiveSixes = 0;
      }

      const movable = getLudoMovableTokens(myTokens, roll, room.settings?.ludoExitRule || 'SIX_ONLY');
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
      bumpRoomSync(room, now);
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
                  if (room.settings?.ludoFastCaptureBonus !== false) {
                    bonusTurn = true;
                  }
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
      bumpRoomSync(room, now);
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

      if (!quiz.streakByUid) quiz.streakByUid = {};
      const elapsedMs = Math.max(0, Date.now() - quiz.roundStartedAtMs);
      const isCorrect = optionIndex === question.correctIndex;
      const nextStreak = isCorrect ? (quiz.streakByUid[actorUid] || 0) + 1 : 0;
      quiz.streakByUid[actorUid] = nextStreak;
      const speedBonus = isCorrect
        ? Math.round(Math.max(0, 1 - elapsedMs / quiz.roundDurationMs) * 50)
        : 0;
      const streakBonus = isCorrect && nextStreak >= 2 ? Math.min(40, (nextStreak - 1) * 10) : 0;
      const pointsEarned = isCorrect ? 100 + speedBonus + streakBonus : 0;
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
      bumpRoomSync(room, now);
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
        bumpRoomSync(room, now);
        return room;
      }

      if (roundIdx + 1 >= quiz.totalRounds) {
        const sorted = [...room.players].sort((a, b) => b.score - a.score);
        const topScore = sorted[0]?.score ?? 0;
        const tiedWinners = sorted.filter((p) => p.score === topScore);
        const top = sorted[0];
        quiz.phase = 'FINISHED';
        quiz.winnerUid = top.uid;
        if (tiedWinners.length > 1) {
          quiz.lastSummary = `Quiz Battle tied at ${topScore} pts between ${tiedWinners.map((w) => w.username).join(' & ')}!`;
          payoutWinner(room, top.uid, { tiedWinnerUids: tiedWinners.map((w) => w.uid) });
        } else {
          quiz.lastSummary = `${top.username} won Quiz Battle with ${top.score} pts!`;
          payoutWinner(room, top.uid);
        }
        return room;
      }

      quiz.currentRound += 1;
      quiz.phase = 'QUESTION';
      quiz.roundStartedAtMs = Date.now();
      quiz.lastSummary = `Round ${quiz.currentRound + 1} of ${quiz.totalRounds} — Go!`;
      bumpRoomSync(room, now);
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
    bumpRoomSync(room, now);
    return room;
  }

  // ---- 4. CHESS DUEL (REAL FIDE 8×8 SERVER ENGINE) ----
  if (room.gameId === 'chess_duel' && room.chess) {
    const chess = room.chess;
    const type = String(action.type || 'MOVE').toUpperCase();
    const myColor = chess.whiteUid === actorUid ? 'w' : chess.blackUid === actorUid ? 'b' : null;
    if (!myColor) throw new Error('You are not seated in this Chess Duel.');

    if (type === 'RESIGN') {
      chess.status = 'RESIGNED';
      chess.winnerColor = myColor === 'w' ? 'b' : 'w';
      chess.endReason = `${player.username} resigned`;
      chess.legalMoves = {};
      const oppUid = myColor === 'w' ? chess.blackUid : chess.whiteUid;
      payoutWinner(room, oppUid, { singleWinnerOnly: true });
      return room;
    }

    if (type === 'OFFER_DRAW') {
      if (chess.status !== 'ACTIVE') throw new Error('Match already ended.');
      chess.drawOfferFromUid = actorUid;
      bumpRoomSync(room, now);
      return room;
    }

    if (type === 'RESPOND_DRAW') {
      if (!chess.drawOfferFromUid || chess.drawOfferFromUid === actorUid) {
        throw new Error('No pending draw offer from your opponent.');
      }
      if (action.accept) {
        chess.status = 'DRAW_AGREED';
        chess.winnerColor = 'DRAW';
        chess.endReason = 'Draw by mutual agreement';
        chess.drawOfferFromUid = null;
        chess.legalMoves = {};
        payoutWinner(room, chess.whiteUid, { tiedWinnerUids: [chess.whiteUid, chess.blackUid] });
      } else {
        chess.drawOfferFromUid = null;
        bumpRoomSync(room, now);
      }
      return room;
    }

    if (type === 'REQUEST_UNDO') {
      if (!chess.allowUndo) throw new Error('Undo is disabled for this Chess Duel.');
      if (chess.history.length === 0) throw new Error('No moves to undo yet.');
      chess.undoRequestFromUid = actorUid;
      bumpRoomSync(room, now);
      return room;
    }

    if (type === 'RESPOND_UNDO') {
      if (!chess.undoRequestFromUid || chess.undoRequestFromUid === actorUid) {
        throw new Error('No pending undo request from your opponent.');
      }
      if (action.accept) {
        performChessUndo(chess);
      } else {
        chess.undoRequestFromUid = null;
      }
      bumpRoomSync(room, now);
      return room;
    }

    // Default: MOVE
    const fromSq = String(action.from || '').trim().toLowerCase();
    const toSq = String(action.to || '').trim().toLowerCase();
    const promoRaw = String(action.promotion || '').trim().toLowerCase();
    const promotion = ['q', 'r', 'b', 'n'].includes(promoRaw)
      ? (promoRaw as 'q' | 'r' | 'b' | 'n')
      : undefined;

    const { san, finished } = executeChessMove(chess, actorUid, fromSq, toSq, promotion);
    if (san) {
      player.score += 10 + (san.includes('x') ? 15 : 0) + (san.includes('+') ? 10 : 0);
    }
    if (finished) {
      if (chess.winnerColor === 'DRAW') {
        payoutWinner(room, chess.whiteUid, { tiedWinnerUids: [chess.whiteUid, chess.blackUid] });
      } else if (chess.winnerColor === 'w') {
        const wPlayer = room.players.find((p) => p.uid === chess.whiteUid);
        if (wPlayer) wPlayer.score += 100;
        payoutWinner(room, chess.whiteUid, { singleWinnerOnly: true });
      } else if (chess.winnerColor === 'b') {
        const bPlayer = room.players.find((p) => p.uid === chess.blackUid);
        if (bPlayer) bPlayer.score += 100;
        payoutWinner(room, chess.blackUid, { singleWinnerOnly: true });
      }
    } else {
      bumpRoomSync(room, now);
    }
    return room;
  }

  // ---- 5. CARROM ADDA (AUTHORITATIVE 19-COIN PHYSICS ENGINE) ----
  if (room.gameId === 'carrom_adda' && room.carrom) {
    const carrom = room.carrom;
    const activePlayer = room.players[carrom.turnIndex];
    if (!activePlayer || activePlayer.uid !== actorUid) {
      throw new Error(`It is ${activePlayer?.username || 'another player'}'s turn.`);
    }
    const strikerX = Number.isFinite(Number(action.strikerX))
      ? Math.max(0.05, Math.min(0.95, Number(action.strikerX)))
      : 0.5;
    const angleDeg = Number.isFinite(Number(action.angle)) ? Number(action.angle) : 0;
    const power = Number.isFinite(Number(action.power)) ? Number(action.power) : 70;

    const outcome = simulateCarromShot(carrom, actorUid, strikerX, angleDeg, power);
    player.score = Math.max(0, player.score + outcome.pointsAwarded);

    if (carrom.winnerSide) {
      const winnerPlayers = room.players.filter(
        (p) => (carrom.colorByUid[p.uid] || 'WHITE') === carrom.winnerSide
      );
      const topWinner = winnerPlayers.sort((a, b) => b.score - a.score)[0] || player;
      if (winnerPlayers.length > 1) {
        payoutWinner(room, topWinner.uid, { tiedWinnerUids: winnerPlayers.map((w) => w.uid) });
      } else {
        payoutWinner(room, topWinner.uid, { singleWinnerOnly: true });
      }
      return room;
    }

    if (!outcome.keepTurn) {
      carrom.turnIndex = (carrom.turnIndex + 1) % room.players.length;
    }
    carrom.strikerBaseline = getCarromBaselineForPlayer(carrom.turnIndex, room.players.length);
    bumpRoomSync(room, now);
    return room;
  }

  // ---- 6. KART SMASH POWER-UP ITEM USE ----
  if (room.gameId === 'kart_smash' && room.kartRace) {
    const type = String(action.type || '').toUpperCase();
    if (type === 'USE_ITEM') {
      useKartRaceItem(room, actorUid);
      bumpRoomSync(room, now);
      return room;
    }
    throw new Error('Kart Smash uses real-time telemetry updates.');
  }

  // ---- 7-8. ARCADE / TABLETOP 3D GAMES (POOL 8-BALL & LUCKY FISHING) ----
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
        bumpRoomSync(room, now);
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
        bumpRoomSync(room, now);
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
      bumpRoomSync(room, now);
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
      bumpRoomSync(room, now);
      return room;
    }

    if (room.gameId === 'pool_8ball') {
      if (!Array.isArray(arcade.data.balls) || arcade.data.balls.length < 16) {
        arcade.data.balls = createStandard16PoolBalls();
      }
      if (!arcade.data.groupsByUid) {
        arcade.data.groupsByUid = {};
      }
      const balls = arcade.data.balls as PoolBallState[];

      if (type === 'PLACE_CUE_BALL') {
        if (arcade.data.ballInHandUid && arcade.data.ballInHandUid !== player.uid) {
          throw new Error('Only the player with ball-in-hand can place the cue ball.');
        }
        const desiredX = Number(action.x);
        const desiredY = Number(action.y);
        if (!Number.isFinite(desiredX) || !Number.isFinite(desiredY)) {
          throw new Error('Invalid cue ball coordinates.');
        }
        const clamped = findSafePoolCueSpot(balls, desiredX, desiredY);
        const cue = balls.find((b) => b.num === 0);
        if (cue) {
          cue.x = clamped.x;
          cue.y = clamped.y;
          cue.pocketed = false;
        }
        arcade.data.ballInHandUid = null;
        arcade.data.foulReason = null;
        arcade.lastAction = `${player.username} placed the cue ball. Aim & shoot!`;
        room.syncSeq = (room.syncSeq || 1) + 1;
        room.updatedAt = now;
        return room;
      }

      const hasPhysicsShot =
        typeof action.angle === 'number' &&
        Number.isFinite(action.angle) &&
        typeof action.power === 'number' &&
        Number.isFinite(action.power);

      if (!hasPhysicsShot) {
        // Legacy fallback for simplified round-based progression tests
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
        arcade.data.ballsLeft = Math.max(0, (arcade.data.ballsLeft ?? 15) - 1);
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
        room.syncSeq = (room.syncSeq || 1) + 1;
        room.updatedAt = now;
        return room;
      }

      // Full 16-ball deterministic 8-ball physics simulation (no artificial round cap)
      arcade.maxRounds = Math.max(arcade.maxRounds, 999);
      const shotType = String(action.shotType || 'CLEAN');
      const angle = Number(action.angle);
      const power = Math.max(20, Math.min(100, Number(action.power)));
      const spinX = Number.isFinite(Number(action.spinX))
        ? Math.max(-1, Math.min(1, Number(action.spinX)))
        : 0;
      const spinY = Number.isFinite(Number(action.spinY))
        ? Math.max(-1, Math.min(1, Number(action.spinY)))
        : 0;

      const shotsBefore = Number(arcade.data.shotsTaken || 0);
      const isBreakShot = shotsBefore === 0;
      const groupsByUid = arcade.data.groupsByUid as Record<string, 'SOLIDS' | 'STRIPES' | null>;
      const myGroupBefore = groupsByUid[player.uid] || null;
      const ownRemainingBefore = myGroupBefore
        ? balls.filter(
            (b) =>
              !b.pocketed &&
              (myGroupBefore === 'SOLIDS' ? b.num >= 1 && b.num <= 7 : b.num >= 9 && b.num <= 15)
          ).length
        : 7;

      const sim = simulatePoolPhysicsShot(balls, angle, power, spinX, spinY);
      arcade.data.balls = sim.balls;
      arcade.data.shotsTaken = shotsBefore + 1;
      arcade.data.ballInHandUid = null;
      arcade.data.foulReason = null;

      const solidsLeft = sim.balls.filter((b) => !b.pocketed && b.num >= 1 && b.num <= 7).length;
      const stripesLeft = sim.balls.filter((b) => !b.pocketed && b.num >= 9 && b.num <= 15).length;
      const eightBallAlive = sim.balls.some((b) => b.num === 8 && !b.pocketed);
      arcade.data.solidsLeft = solidsLeft;
      arcade.data.stripesLeft = stripesLeft;
      arcade.data.ballsLeft = solidsLeft + stripesLeft + (eightBallAlive ? 1 : 0);

      arcade.data.lastShot = {
        seq: Number(arcade.data.lastShot?.seq || 0) + 1,
        uid: player.uid,
        angle,
        power,
        spinX,
        spinY,
        shotType,
        pocketedNums: sim.pocketedNums,
        scratched: sim.scratched,
        resultBalls: sim.balls,
      };

      const opponent = room.players.find((p) => p.uid !== player.uid) || player;
      const pottedObjectNums = sim.pocketedNums.filter((n) => n >= 1 && n <= 15);
      const potted8 = sim.pocketedNums.includes(8);

      // 1. Check 8-ball pocketed (legal win vs early/scratch foul loss)
      if (potted8) {
        const legalEight = !sim.scratched && myGroupBefore !== null && ownRemainingBefore === 0;
        if (legalEight) {
          player.score += 120;
          arcade.data.eightBallUnlocked = true;
          arcade.phase = 'FINISHED';
          arcade.winnerUid = player.uid;
          arcade.lastAction = `${player.username} sank the 8-ball cleanly to WIN the rack! (+120 pts)`;
          payoutWinner(room, player.uid);
        } else {
          opponent.score += 100;
          arcade.phase = 'FINISHED';
          arcade.winnerUid = opponent.uid;
          arcade.lastAction = sim.scratched
            ? `${player.username} scratched while sinking the 8-ball — ${opponent.username} wins!`
            : `${player.username} sank the 8-ball early — ${opponent.username} wins!`;
          payoutWinner(room, opponent.uid);
        }
        room.syncSeq = (room.syncSeq || 1) + 1;
        room.updatedAt = now;
        return room;
      }

      // 2. Check fouls (scratch, no ball contacted, legal break cushion rule, wrong group hit)
      let foulReason: string | null = null;
      if (sim.scratched) {
        foulReason = 'Cue ball scratch — opponent gets Ball in Hand!';
      } else if (sim.firstHitNum === null) {
        foulReason = 'Cue missed all balls — opponent gets Ball in Hand!';
      } else if (isBreakShot && pottedObjectNums.length === 0 && sim.cushionsHitCount < 4) {
        foulReason = 'Illegal break (<4 rail hits & no ball potted) — Ball in Hand!';
      } else if (!isBreakShot && myGroupBefore !== null && ownRemainingBefore > 0) {
        const hitOwn =
          myGroupBefore === 'SOLIDS'
            ? sim.firstHitNum >= 1 && sim.firstHitNum <= 7
            : sim.firstHitNum >= 9 && sim.firstHitNum <= 15;
        if (!hitOwn) {
          foulReason = `Wrong ball hit first (#${sim.firstHitNum}) — Ball in Hand to ${opponent.username}!`;
        }
      }

      // 3. Assign Solids / Stripes after break on first legal colored ball pot
      let assignedGroup = myGroupBefore;
      if (!isBreakShot && !foulReason && assignedGroup === null) {
        const firstColored = pottedObjectNums.find((n) => n !== 8);
        if (firstColored !== undefined) {
          assignedGroup = firstColored <= 7 ? 'SOLIDS' : 'STRIPES';
          const oppGroup = assignedGroup === 'SOLIDS' ? 'STRIPES' : 'SOLIDS';
          groupsByUid[player.uid] = assignedGroup;
          for (const pl of room.players) {
            if (pl.uid !== player.uid) groupsByUid[pl.uid] = oppGroup;
          }
        }
      }

      const myOwnLeftAfter = assignedGroup
        ? assignedGroup === 'SOLIDS'
          ? solidsLeft
          : stripesLeft
        : Math.min(solidsLeft, stripesLeft);
      arcade.data.eightBallUnlocked = assignedGroup !== null && myOwnLeftAfter === 0;

      const pottedOwnBalls = pottedObjectNums.filter((n) => {
        if (n === 8) return false;
        if (!assignedGroup) return true;
        return assignedGroup === 'SOLIDS' ? n <= 7 : n >= 9;
      });

      if (foulReason) {
        arcade.data.foulReason = foulReason;
        if (room.players.length > 1) {
          arcade.data.ballInHandUid = opponent.uid;
        }
        arcade.lastAction = `${player.username}: ${foulReason}`;
        advanceArcadeTurnOrFinish(room, arcade);
      } else if (pottedOwnBalls.length > 0) {
        const bonus = shotType === 'BANK' ? 10 : 0;
        const pts = pottedOwnBalls.length * 25 + bonus;
        player.score += pts;
        arcade.lastAction = `${player.username} potted #${pottedOwnBalls.join(', #')} (+${pts} pts) — Shoot again!`;
        if (room.players.length <= 1) {
          advanceArcadeTurnOrFinish(room, arcade);
        }
      } else if (pottedObjectNums.length > 0) {
        player.score += 10;
        arcade.lastAction = `${player.username} sank opponent ball #${pottedObjectNums.join(', #')} — turn passes.`;
        advanceArcadeTurnOrFinish(room, arcade);
      } else {
        player.score += 5;
        arcade.lastAction = isBreakShot
          ? `${player.username} broke the 16-ball rack! (+5 pts)`
          : `${player.username} played a safety shot (+5 pts).`;
        advanceArcadeTurnOrFinish(room, arcade);
      }

      room.syncSeq = (room.syncSeq || 1) + 1;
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
      bumpRoomSync(room, now);
      return room;
    }

    if (room.gameId === 'lucky_fishing') {
      const requestedLoc = String(action.locationId || arcade.data.locationId || room.settings?.fishingLocationId || 'coral_lagoon');
      const locSpec = FISHING_LOCATION_CATALOG.find((l) => l.id === requestedLoc) || FISHING_LOCATION_CATALOG[0];
      const requestedRod = String(action.rodId || arcade.data.rodId || room.settings?.fishingRodId || 'bamboo');
      const rodSpec = FISHING_ROD_CATALOG.find((r) => r.id === requestedRod) || FISHING_ROD_CATALOG[0];
      const timingRaw = Number(action.timingAccuracy);
      const timingAccuracy = Number.isFinite(timingRaw) ? Math.max(0, Math.min(1, timingRaw)) : 0.72;
      const isPerfect = timingAccuracy >= 0.85;

      // Rarity roll using published base odds + small transparent location/rod bonus
      const rareShift = locSpec.rareBonusPct + rodSpec.sweetSpotBonusPct + (isPerfect ? 6 : 0);
      const roll = crypto.randomInt(0, 100);
      let targetRarity: 'COMMON' | 'UNCOMMON' | 'RARE' | 'EPIC' | 'MYTHIC' = 'COMMON';
      if (roll < Math.min(4, 1 + Math.floor(rareShift * 0.1))) targetRarity = 'MYTHIC';
      else if (roll < Math.min(12, 5 + Math.floor(rareShift * 0.25))) targetRarity = 'EPIC';
      else if (roll < Math.min(28, 17 + Math.floor(rareShift * 0.4))) targetRarity = 'RARE';
      else if (roll < Math.min(54, 42 + Math.floor(rareShift * 0.5))) targetRarity = 'UNCOMMON';

      const locPool = FISHING_SPECIES_CATALOG.filter((s) => s.locations.includes(locSpec.id));
      const rarityPool = locPool.filter((s) => s.rarity === targetRarity);
      const pool = rarityPool.length > 0 ? rarityPool : locPool.length > 0 ? locPool : FISHING_SPECIES_CATALOG;
      const species = pool[crypto.randomInt(0, pool.length)];

      const weightRatio = 0.2 + timingAccuracy * 0.6 + Math.random() * 0.2;
      const weightKg = Math.round((species.weightKgMin + (species.weightKgMax - species.weightKgMin) * weightRatio) * 10) / 10;
      const timingBonus = isPerfect ? 1.25 : 0.85 + timingAccuracy * 0.35;
      const pts = Math.max(10, Math.round(species.basePoints * rodSpec.pointsMultiplier * timingBonus));

      // Update player's personal Fish Encyclopedia record
      const prof = getOrCreateUserGameProfile(player.uid);
      if (!prof.fishingRecords) prof.fishingRecords = {};
      const prevRec = prof.fishingRecords[species.id];
      const isNewRecord = !prevRec || weightKg > prevRec.maxWeightKg;
      prof.fishingRecords[species.id] = {
        caughtCount: (prevRec?.caughtCount || 0) + 1,
        maxWeightKg: Math.max(prevRec?.maxWeightKg || 0, weightKg),
        name: species.name,
        rarity: species.rarity,
      };
      persistStore();

      player.score += pts;
      arcade.data.locationId = locSpec.id;
      arcade.data.rodId = rodSpec.id;
      arcade.data.lastCatch = `${species.name} · ${weightKg} kg (${species.rarity}) +${pts} pts`;
      const castDepth =
        typeof action.depth === 'string' && action.depth.trim()
          ? action.depth.trim()
          : species.rarity === 'MYTHIC' || species.rarity === 'EPIC'
            ? 'DEEP_GOLD'
            : 'REEF';
      arcade.data.lastCast = {
        seq: Number(arcade.data.lastCast?.seq || 0) + 1,
        uid: player.uid,
        depth: castDepth,
        locationId: locSpec.id,
        rodId: rodSpec.id,
        speciesId: species.id,
        catchName: species.name,
        rarity: species.rarity,
        weightKg,
        isPerfect,
        isNewRecord,
        pts,
        color: species.color,
      };
      if (!Array.isArray(arcade.data.catchesLog)) arcade.data.catchesLog = [];
      arcade.data.catchesLog.unshift({
        uid: player.uid,
        username: player.username,
        speciesId: species.id,
        name: species.name,
        rarity: species.rarity,
        weightKg,
        pts,
        color: species.color,
      });
      if (arcade.data.catchesLog.length > 16) arcade.data.catchesLog.length = 16;

      arcade.lastAction = `${player.username} landed a ${weightKg} kg ${species.rarity} ${species.name}${isPerfect ? ' · PERFECT REEL' : ''}${isNewRecord ? ' · PB!' : ''} (+${pts} pts)!`;
      advanceArcadeTurnOrFinish(room, arcade);
      room.syncSeq = (room.syncSeq || 1) + 1;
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
      bumpRoomSync(room, now);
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

    if (room.status !== 'PLAYING' || room.isPaused) continue;

    const ruleForRoom = getResolvedGameRule(room.gameId, getStore().gameConfig);
    const effectiveForfeitMs = ruleForRoom.offlineForfeitSec * 1000;
    let changed = false;

    // 1. Offline forfeit check across ALL 8 games
    for (const p of room.players) {
      if (p.isBot || p.forfeited || !p.isOffline || !p.offlineSinceMs) continue;
      if (nowMs - p.offlineSinceMs >= effectiveForfeitMs) {
        p.forfeited = true;
        changed = true;
        if (room.ludo) {
          room.ludo.lastAction = `${p.username} forfeited after ${ruleForRoom.offlineForfeitSec}s offline.`;
        }
        const activeRemaining = room.players.filter((pl) => !pl.forfeited);
        if (activeRemaining.length === 1) {
          const winner = activeRemaining[0];
          if (room.ludo) {
            room.ludo.phase = 'FINISHED';
            room.ludo.winnerUid = winner.uid;
            room.ludo.movableTokenIndices = [];
            room.ludo.lastAction = `${winner.username} wins by forfeit!`;
          }
          if (room.chess) {
            room.chess.status = 'TIMEOUT';
            room.chess.winnerColor = room.chess.whiteUid === winner.uid ? 'w' : 'b';
            room.chess.endReason = `${p.username} disconnected & forfeited`;
            room.chess.legalMoves = {};
          }
          payoutWinner(room, winner.uid, { singleWinnerOnly: true });
          finishedWinnerUids.push(winner.uid);
          break;
        } else if (room.ludo && room.players[room.ludo.turnIndex]?.uid === p.uid) {
          room.ludo.phase = 'ROLL';
          room.ludo.movableTokenIndices = [];
          room.ludo.consecutiveSixes = 0;
          room.ludo.turnIndex = getNextActiveLudoTurnIndex(room, room.ludo.turnIndex);
          room.ludo.turnStartedAtMs = nowMs;
        } else if (room.carrom && room.players[room.carrom.turnIndex]?.uid === p.uid) {
          room.carrom.turnIndex = (room.carrom.turnIndex + 1) % room.players.length;
          room.carrom.strikerBaseline = getCarromBaselineForPlayer(room.carrom.turnIndex, room.players.length);
        } else if (room.arcade && room.players[room.arcade.turnIndex]?.uid === p.uid) {
          room.arcade.turnIndex = (room.arcade.turnIndex + 1) % room.players.length;
        }
      }
    }

    if ((room.status as GameRoomStatus) !== 'PLAYING') {
      if (changed) updatedRoomIds.push(room.id);
      continue;
    }

    // 2. Chess Duel live clock expiration check
    if (room.gameId === 'chess_duel' && room.chess && room.chess.status === 'ACTIVE') {
      const { timedOutColor } = syncChessClockTick(room.chess, nowMs);
      if (timedOutColor) {
        const winUid = timedOutColor === 'w' ? room.chess.blackUid : room.chess.whiteUid;
        payoutWinner(room, winUid, { singleWinnerOnly: true });
        finishedWinnerUids.push(winUid);
        updatedRoomIds.push(room.id);
        continue;
      }
    }

    // 3. Quiz Battle automatic reveal when round timer expires
    if (room.gameId === 'quiz_battle' && room.quiz && room.quiz.phase === 'QUESTION') {
      const elapsed = nowMs - (room.quiz.roundStartedAtMs || nowMs);
      if (elapsed >= room.quiz.roundDurationMs) {
        const q = room.quiz.questions[room.quiz.currentRound];
        room.quiz.phase = 'REVEAL';
        room.quiz.lastSummary = q
          ? `Time up! Correct answer: ${q.options[q.correctIndex]}.`
          : 'Time up!';
        changed = true;
      }
    }

    // 4. Ludo Royale 15-second turn auto-play
    if (room.gameId === 'ludo_royale' && room.ludo && room.ludo.phase !== 'FINISHED') {
      const ludo = room.ludo;
      const turnDuration = ludo.turnDurationMs || LUDO_RULES_CONFIG.turnTimeoutSec * 1000;
      const elapsed = nowMs - (ludo.turnStartedAtMs || nowMs);
      if (elapsed >= turnDuration) {
        const activePlayer = room.players[ludo.turnIndex];
        if (activePlayer && !activePlayer.forfeited) {
          try {
            const currentPhase: LudoGameState['phase'] = ludo.phase;
            if (currentPhase === 'ROLL') {
              executeSingleGameAction(room, activePlayer.uid, { type: 'ROLL', autoPlayed: true });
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
      bumpRoomSync(room, new Date(nowMs).toISOString());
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
  if (room.gameId !== 'kart_smash' || room.status !== 'PLAYING' || room.isPaused || !room.kartRace) {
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

  // Anti-teleport velocity guard (log suspicious speed spikes for admin review)
  const dtSec = Math.max(0.03, Math.min(1.0, (nowMs - racer.lastUpdateMs) / 1000));
  const distMoved = Math.hypot(nextX - racer.x, nextZ - racer.z);
  const maxAllowedDist = (nowMs < racer.turboUntilMs ? 140 : 115) * dtSec + 8;
  if (distMoved > maxAllowedDist) {
    recordGameSuspiciousActivity({
      uid: actorUid,
      username: racer.username,
      gameId: 'kart_smash',
      roomId: room.id,
      roomCode: room.roomCode,
      reason: 'SPEED_TELEPORT_SPIKE',
      severity: distMoved > maxAllowedDist * 2 ? 'HIGH' : 'MEDIUM',
      details: `Moved ${distMoved.toFixed(1)}m in ${dtSec.toFixed(2)}s (max ${maxAllowedDist.toFixed(1)}m)`,
    });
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
  const speedCap = nowMs < racer.slowedUntilMs ? 44 : nowMs < racer.turboUntilMs ? 118 : 105;
  racer.speed = Math.max(-25, Math.min(speedCap, nextSpeed));
  racer.steer = Math.max(-1, Math.min(1, Number(packet.steer) || 0));
  racer.drifting = Boolean(packet.drifting);
  racer.nitroActive = Boolean(packet.nitroActive) || nowMs < racer.turboUntilMs;
  racer.lastUpdateMs = nowMs;

  // Mystery Item Box pickup check
  if (Array.isArray(kr.itemBoxes) && !racer.heldItem) {
    const powerupPool: KartPowerupType[] = ['TURBO', 'SHIELD', 'SHOCKWAVE'];
    for (const box of kr.itemBoxes) {
      if (!box.active) continue;
      if (Math.hypot(racer.x - box.x, racer.z - box.z) <= 5.8) {
        box.active = false;
        box.respawnAtMs = nowMs + 9000;
        racer.heldItem = powerupPool[crypto.randomInt(0, powerupPool.length)];
        break;
      }
    }
  }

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

export function useKartRaceItem(
  room: GameRoomRecord,
  actorUid: string
): { usedItem: KartPowerupType } {
  if (room.gameId !== 'kart_smash' || room.status !== 'PLAYING' || !room.kartRace) {
    throw new Error('Kart Smash race is not active.');
  }
  const kr = room.kartRace;
  const racer = kr.racers[actorUid];
  if (!racer || !racer.heldItem) {
    throw new Error('You are not holding a power-up item.');
  }
  const item = racer.heldItem;
  const spec = KART_POWERUP_CATALOG[item];
  const nowMs = Date.now();
  racer.heldItem = null;
  racer.itemsUsed += 1;

  if (item === 'TURBO') {
    racer.turboUntilMs = nowMs + spec.durationMs;
    racer.nitroActive = true;
  } else if (item === 'SHIELD') {
    racer.shieldUntilMs = nowMs + spec.durationMs;
  } else if (item === 'SHOCKWAVE') {
    for (const opp of Object.values(kr.racers)) {
      if (opp.uid === actorUid || opp.finishRank !== null) continue;
      if (nowMs < opp.shieldUntilMs) continue;
      if (Math.hypot(opp.x - racer.x, opp.z - racer.z) <= 55) {
        opp.slowedUntilMs = nowMs + spec.durationMs;
      }
    }
  }

  kr.lastItemEvent = {
    seq: (kr.lastItemEvent?.seq || 0) + 1,
    uid: actorUid,
    username: racer.username,
    item,
    atMs: nowMs,
  };
  return { usedItem: item };
}

/**
 * 15 Hz server tick for active Kart Smash races (real registered racers only — zero bots).
 */
export function tickActiveKartRaces(): {
  snapshots: {
    roomId: string;
    trackId: string;
    phase: KartRaceRoomState['phase'];
    countdownEndsAtMs: number;
    liveOrder: string[];
    finishOrder: string[];
    itemBoxes: KartItemBoxState[];
    lastItemEvent: KartRaceRoomState['lastItemEvent'];
    racers: {
      uid: string;
      x: number;
      z: number;
      yaw: number;
      speed: number;
      steer: number;
      drifting: boolean;
      nitroActive: boolean;
      heldItem: KartPowerupType | null;
      turboActive: boolean;
      shieldActive: boolean;
      slowedActive: boolean;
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
    trackId: string;
    phase: KartRaceRoomState['phase'];
    countdownEndsAtMs: number;
    liveOrder: string[];
    finishOrder: string[];
    itemBoxes: KartItemBoxState[];
    lastItemEvent: KartRaceRoomState['lastItemEvent'];
    racers: {
      uid: string;
      x: number;
      z: number;
      yaw: number;
      speed: number;
      steer: number;
      drifting: boolean;
      nitroActive: boolean;
      heldItem: KartPowerupType | null;
      turboActive: boolean;
      shieldActive: boolean;
      slowedActive: boolean;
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
    if (room.gameId !== 'kart_smash' || room.status !== 'PLAYING' || room.isPaused || !room.kartRace) {
      continue;
    }
    const kr = room.kartRace;
    if (kr.phase === 'COUNTDOWN' && nowMs >= kr.countdownEndsAtMs) {
      kr.phase = 'RACING';
    }

    if (kr.phase === 'RACING') {
      // Respawn collected item boxes after 9 seconds
      for (const box of kr.itemBoxes || []) {
        if (!box.active && box.respawnAtMs > 0 && nowMs >= box.respawnAtMs) {
          box.active = true;
          box.respawnAtMs = 0;
        }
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
      trackId: kr.trackId || 'golden_circuit',
      phase: kr.phase,
      countdownEndsAtMs: kr.countdownEndsAtMs,
      liveOrder: kr.liveOrder,
      finishOrder: kr.finishOrder,
      itemBoxes: kr.itemBoxes || [],
      lastItemEvent: kr.lastItemEvent || null,
      racers: Object.values(kr.racers).map((r) => ({
        uid: r.uid,
        x: Math.round(r.x * 100) / 100,
        z: Math.round(r.z * 100) / 100,
        yaw: Math.round(r.yaw * 1000) / 1000,
        speed: Math.round(r.speed * 10) / 10,
        steer: Math.round(r.steer * 100) / 100,
        drifting: r.drifting,
        nitroActive: r.nitroActive || nowMs < r.turboUntilMs,
        heldItem: r.heldItem || null,
        turboActive: nowMs < r.turboUntilMs,
        shieldActive: nowMs < r.shieldUntilMs,
        slowedActive: nowMs < r.slowedUntilMs,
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
  if (room.gameId !== 'space_traitor' || room.status !== 'PLAYING' || room.isPaused || !room.spaceTraitor) {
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
    if (room.gameId !== 'space_traitor' || room.status !== 'PLAYING' || room.isPaused || !room.spaceTraitor) {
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


