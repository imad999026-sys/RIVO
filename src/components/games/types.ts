import type { GameType, GameVisibility } from '../../types/rivo';

export interface GamePlayerSeat {
  uid: string;
  rivoId?: string;
  username: string;
  avatarUrl?: string;
  frameId?: string;
  isBot: false;
  isConnected: boolean;
  isReady: boolean;
  score: number;
}

export interface CarromPiece {
  id: string;
  type: 'white' | 'black' | 'queen' | 'striker';
  x: number;
  y: number;
  vx: number;
  vy: number;
  pocketed: boolean;
}

export interface CarromFramePiece {
  id: string;
  x: number;
  y: number;
  pocketed: boolean;
}

export interface CarromClientState {
  boardSize: 400;
  pieces: CarromPiece[];
  turnIndex: number;
  queenState: 'ON_BOARD' | 'NEEDS_COVER' | 'COVERED';
  queenHolder: number | null;
  lastSummary: string;
  shotCount: number;
  shotId?: number;
  lastPocketedCount?: number;
  lastShotFrames?: CarromFramePiece[][];
}

export interface PoolBall {
  num: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pocketed: boolean;
}

export interface PoolFrameBall {
  num: number;
  x: number;
  y: number;
  pocketed: boolean;
}

export interface PoolClientState {
  width: 560;
  height: 280;
  balls: PoolBall[];
  turnIndex: number;
  playerGroups: Record<string, 'solids' | 'stripes' | null>;
  ballInHand: boolean;
  lastSummary: string;
  shotId?: number;
  lastPocketedCount?: number;
  lastShotFrames?: PoolFrameBall[][];
}

export type UnoColor = 'red' | 'blue' | 'green' | 'yellow' | 'wild';

export interface UnoCard {
  id: string;
  color: UnoColor;
  value: string;
}

export interface UnoClientState {
  topCard: UnoCard;
  deckCount: number;
  activeColor: Exclude<UnoColor, 'wild'>;
  turnIndex: number;
  direction: 1 | -1;
  unoCalledBy: Record<string, boolean>;
  lastAction: string;
  myHand: UnoCard[];
  handCounts: Record<string, number>;
}

export interface SpyClientState {
  round: number;
  phase: 'CLUE' | 'VOTE' | 'FINISHED';
  myWord: string;
  myRole: 'SECRET' | 'SPY' | 'CIVILIAN';
  eliminatedUids: string[];
  clues: { round: number; uid: string; username: string; clue: string }[];
  votesCount: number;
  hasVoted: boolean;
  lastAnnouncement: string;
  phaseStartedAt?: string;
  phaseDurationSec?: number;
  lastEliminated?: { uid: string; username: string; wasSpy: boolean; round: number } | null;
  revealedSpyUid: string | null;
  revealedWords: { civilian: string; spy: string } | null;
}

export interface SpaceMafiaClientState {
  phase: 'TASKS' | 'MEETING' | 'FINISHED';
  round: number;
  myRole: 'IMPOSTOR' | 'CREWMATE';
  stations: { id: string; label: string; desc: string }[];
  tasksTargetPerCrew: number;
  completedTasksByUid: Record<string, string[]>;
  sabotageActive: boolean;
  sabotageStation: string | null;
  eliminatedUids: string[];
  votesCount: number;
  hasVoted: boolean;
  meetingMessages: { uid: string; username: string; text: string; createdAt: string }[];
  lastAnnouncement: string;
  winnerTeam: 'CREWMATES' | 'IMPOSTOR' | null;
  revealedImpostorUid: string | null;
}

export interface TreasureRushClientState {
  turnIndex: number;
  turnsRemaining: number;
  myRadarUsed: boolean;
  myRadarHint: string | null;
  lastAnnouncement: string;
  tiles: {
    index: number;
    revealed: boolean;
    kind: 'HIDDEN' | 'DIAMOND' | 'GOLD' | 'GEM' | 'COIN' | 'TRAP';
    points: number;
    revealedByUid: string | null;
    revealedByName: string | null;
  }[];
}

export interface BattleQuizClientState {
  round: number;
  totalRounds: number;
  question: {
    id: string;
    category: string;
    prompt: string;
    options: string[];
  } | null;
  myAnswer: { optionIndex: number; isCorrect: boolean; pointsAwarded: number } | null;
  answeredUids: string[];
  lastAnnouncement: string;
}

export interface LuckyCatchClientState {
  round: number;
  totalRounds: number;
  targetCenter: number;
  zoneWidth: number;
  fishName: string;
  fishMaxPoints: number;
  myCast: { value: number; catchLabel: string; points: number } | null;
  castedUids: string[];
  castsThisRound: Record<string, { value: number; catchLabel: string; points: number }>;
  lastAnnouncement: string;
}

export interface WordRoyaleClientState {
  round: number;
  totalRounds: number;
  scrambled: string;
  hint: string;
  wordLength: number;
  solvedOrderThisRound: { uid: string; username: string; points: number }[];
  hasSolved: boolean;
  revealedWord: string | null;
  lastAnnouncement: string;
}

export interface MysteryEscapeClientState {
  maxAttempts: number;
  myGuesses: { code: string; exact: number; misplaced: number }[];
  attemptsByUid: Record<string, number>;
  bestScoreByUid: Record<string, number>;
  revealedCode: string | null;
  lastAnnouncement: string;
}

export interface LiveGameSession {
  id: string;
  gameType: GameType;
  roomCode: string;
  isPrivate: boolean;
  visibility?: GameVisibility;
  hostUid: string;
  status: 'WAITING' | 'PLAYING' | 'FINISHED' | 'CANCELLED';
  minPlayers: number;
  maxPlayers: number;
  entryFeeCoins: number;
  winningPrizeCoins: number;
  collectedPotCoins?: number;
  payoutPerWinnerCoins?: number;
  players: GamePlayerSeat[];
  winnerUid: string | null;
  winnerName: string | null;
  winnerUids?: string[];
  carrom?: CarromClientState;
  uno?: UnoClientState;
  pool?: PoolClientState;
  spy?: SpyClientState;
  spaceMafia?: SpaceMafiaClientState;
  treasureRush?: TreasureRushClientState;
  battleQuiz?: BattleQuizClientState;
  luckyCatch?: LuckyCatchClientState;
  wordRoyale?: WordRoyaleClientState;
  mysteryEscape?: MysteryEscapeClientState;
  createdAt: string;
  finishedAt: string | null;
}
