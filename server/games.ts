import crypto from 'crypto';
import type { GameMatchRecord, GameType, GameVisibility } from '../src/types/rivo.ts';
import { getStore, getWallet, persistStore } from './store.ts';

export const ALL_GAME_TYPES: GameType[] = [
  'space_mafia',
  'treasure_rush',
  'battle_quiz',
  'lucky_catch',
  'word_royale',
  'mystery_escape',
  'carrom',
  'uno',
  'pool',
  'spy',
];

export interface GamePlayerSeat {
  uid: string;
  rivoId: string;
  username: string;
  avatarUrl: string;
  frameId: string;
  isBot: false;
  isConnected: boolean;
  isReady: boolean;
  entryPaidCoins: number;
  score: number;
}

// ============================================================================
// 1. CARROM ENGINE (Server-Authoritative 2D Physics & Rules)
// ============================================================================
export interface CarromPiece {
  id: string;
  type: 'white' | 'black' | 'queen' | 'striker';
  x: number; // 0..400 board space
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

export interface CarromState {
  boardSize: 400;
  pieces: CarromPiece[];
  turnIndex: number;
  queenState: 'ON_BOARD' | 'NEEDS_COVER' | 'COVERED';
  queenHolder: number | null;
  lastSummary: string;
  shotCount: number;
  shotId: number;
  lastPocketedCount: number;
  lastShotFrames: CarromFramePiece[][];
}

const CARROM_POCKETS = [
  { x: 24, y: 24 },
  { x: 376, y: 24 },
  { x: 24, y: 376 },
  { x: 376, y: 376 },
];

function sampleFrames<T>(raw: T[], maxFrames: number): T[] {
  if (raw.length <= maxFrames) return raw;
  const out: T[] = [];
  const lastIdx = raw.length - 1;
  for (let i = 0; i < maxFrames; i++) {
    const idx = Math.round((i * lastIdx) / (maxFrames - 1));
    out.push(raw[idx]);
  }
  return out;
}

function createInitialCarromState(): CarromState {
  const pieces: CarromPiece[] = [
    { id: 'queen', type: 'queen', x: 200, y: 200, vx: 0, vy: 0, pocketed: false },
  ];
  // Inner ring (6 pieces) + outer ring (12 pieces) alternating white & black
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    pieces.push({
      id: `p_in_${i}`,
      type: i % 2 === 0 ? 'white' : 'black',
      x: 200 + Math.cos(angle) * 20,
      y: 200 + Math.sin(angle) * 20,
      vx: 0,
      vy: 0,
      pocketed: false,
    });
  }
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI) / 6;
    pieces.push({
      id: `p_out_${i}`,
      type: i % 2 === 0 ? 'black' : 'white',
      x: 200 + Math.cos(angle) * 39,
      y: 200 + Math.sin(angle) * 39,
      vx: 0,
      vy: 0,
      pocketed: false,
    });
  }
  pieces.push({
    id: 'striker',
    type: 'striker',
    x: 200,
    y: 332,
    vx: 0,
    vy: 0,
    pocketed: false,
  });
  return {
    boardSize: 400,
    pieces,
    turnIndex: 0,
    queenState: 'ON_BOARD',
    queenHolder: null,
    lastSummary: 'Player 1 (White) breaks first. Position striker and aim.',
    shotCount: 0,
    shotId: 0,
    lastPocketedCount: 0,
    lastShotFrames: [],
  };
}

function snapshotCarromPieces(pieces: CarromPiece[]): CarromFramePiece[] {
  return pieces.map((p) => ({
    id: p.id,
    x: Math.round(p.x * 10) / 10,
    y: Math.round(p.y * 10) / 10,
    pocketed: p.pocketed,
  }));
}

function simulateCarromShot(
  state: CarromState,
  players: GamePlayerSeat[],
  strikerX: number,
  angleRad: number,
  power: number,
  frameCollector?: CarromFramePiece[][]
): { finished: boolean; winnerUid: string | null; pocketedCount: number } {
  const safeX = Number.isFinite(strikerX) ? strikerX : 200;
  const safeAngle = Number.isFinite(angleRad) ? angleRad : -Math.PI / 2;
  const safePower = Number.isFinite(power) ? power : 14;
  const clampedX = Math.max(70, Math.min(330, safeX));
  const clampedPower = Math.max(3, Math.min(22, safePower));
  const baselineY = state.turnIndex === 0 ? 332 : 68;

  const striker = state.pieces.find((p) => p.type === 'striker')!;
  striker.pocketed = false;
  striker.x = clampedX;
  striker.y = baselineY;
  striker.vx = Math.cos(safeAngle) * clampedPower;
  striker.vy = Math.sin(safeAngle) * clampedPower;

  const pocketedThisTurn: CarromPiece['type'][] = [];
  const radius = (t: CarromPiece['type']) => (t === 'striker' ? 12 : 9.5);
  const rawFrames: CarromFramePiece[][] = [snapshotCarromPieces(state.pieces)];

  for (let step = 0; step < 190; step++) {
    let moving = false;
    for (const p of state.pieces) {
      if (p.pocketed) continue;
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.968;
      p.vy *= 0.968;
      if (Math.hypot(p.vx, p.vy) < 0.08) {
        p.vx = 0;
        p.vy = 0;
      } else {
        moving = true;
      }

      const r = radius(p.type);
      if (p.x < 16 + r) { p.x = 16 + r; p.vx = Math.abs(p.vx) * 0.82; }
      if (p.x > 384 - r) { p.x = 384 - r; p.vx = -Math.abs(p.vx) * 0.82; }
      if (p.y < 16 + r) { p.y = 16 + r; p.vy = Math.abs(p.vy) * 0.82; }
      if (p.y > 384 - r) { p.y = 384 - r; p.vy = -Math.abs(p.vy) * 0.82; }

      for (const pocket of CARROM_POCKETS) {
        if (Math.hypot(p.x - pocket.x, p.y - pocket.y) < 20) {
          p.pocketed = true;
          p.vx = 0;
          p.vy = 0;
          pocketedThisTurn.push(p.type);
          break;
        }
      }
    }

    // Elastic collisions
    for (let i = 0; i < state.pieces.length; i++) {
      const a = state.pieces[i];
      if (a.pocketed) continue;
      for (let j = i + 1; j < state.pieces.length; j++) {
        const b = state.pieces[j];
        if (b.pocketed) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minDist = radius(a.type) + radius(b.type);
        if (dist > 0 && dist < minDist) {
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = (minDist - dist) / 2;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;

          const dvx = a.vx - b.vx;
          const dvy = a.vy - b.vy;
          const impact = dvx * nx + dvy * ny;
          if (impact > 0) {
            const impulse = impact * 0.92;
            a.vx -= impulse * nx;
            a.vy -= impulse * ny;
            b.vx += impulse * nx;
            b.vy += impulse * ny;
          }
        }
      }
    }

    if (step % 2 === 0 || !moving) {
      rawFrames.push(snapshotCarromPieces(state.pieces));
    }
    if (!moving) break;
  }

  if (frameCollector) {
    frameCollector.push(...sampleFrames(rawFrames, 24));
  }

  const activePlayer = players[state.turnIndex];
  const ownColor = state.turnIndex === 0 ? 'white' : 'black';
  const fouled = pocketedThisTurn.includes('striker');
  let keepTurn = false;
  let notes: string[] = [];

  for (const t of pocketedThisTurn) {
    if (t === 'white') {
      players[0].score += 10;
      if (ownColor === 'white') keepTurn = true;
      notes.push('White pocketed (+10)');
    } else if (t === 'black') {
      players[1].score += 10;
      if (ownColor === 'black') keepTurn = true;
      notes.push('Black pocketed (+10)');
    } else if (t === 'queen') {
      state.queenState = 'NEEDS_COVER';
      state.queenHolder = state.turnIndex;
      keepTurn = true;
      notes.push('Red Queen pocketed! Cover on next shot.');
    }
  }

  if (state.queenState === 'NEEDS_COVER' && state.queenHolder === state.turnIndex) {
    if (pocketedThisTurn.includes(ownColor) && !fouled) {
      state.queenState = 'COVERED';
      activePlayer.score += 30;
      notes.push('Queen covered (+30)!');
    } else if (!pocketedThisTurn.includes('queen')) {
      // Return queen to center
      const q = state.pieces.find((p) => p.type === 'queen')!;
      q.pocketed = false;
      q.x = 200;
      q.y = 200;
      state.queenState = 'ON_BOARD';
      state.queenHolder = null;
      notes.push('Queen not covered and returned to center.');
    }
  }

  if (fouled) {
    activePlayer.score = Math.max(0, activePlayer.score - 10);
    keepTurn = false;
    notes.push('Striker foul (-10).');
  }

  state.shotCount += 1;
  if (!keepTurn) {
    state.turnIndex = (state.turnIndex + 1) % players.length;
  }
  striker.pocketed = false;
  striker.x = 200;
  striker.y = state.turnIndex === 0 ? 332 : 68;
  striker.vx = 0;
  striker.vy = 0;

  const remainingWhite = state.pieces.filter((p) => p.type === 'white' && !p.pocketed).length;
  const remainingBlack = state.pieces.filter((p) => p.type === 'black' && !p.pocketed).length;

  state.lastSummary = notes.length ? `${activePlayer.username}: ${notes.join(' · ')}` : `${activePlayer.username} missed. Next turn.`;

  const nonStrikerPocketed = pocketedThisTurn.filter((t) => t !== 'striker').length;

  if (remainingWhite === 0 || remainingBlack === 0) {
    const winner = players[0].score >= players[1].score ? players[0] : players[1];
    state.lastSummary = `Board cleared! ${winner.username} wins (${players[0].score} - ${players[1].score}).`;
    return { finished: true, winnerUid: winner.uid, pocketedCount: nonStrikerPocketed };
  }

  return { finished: false, winnerUid: null, pocketedCount: nonStrikerPocketed };
}

// ============================================================================
// 2. UNO ENGINE (Server-Authoritative 108-Card Deck & Turn Logic)
// ============================================================================
export type UnoColor = 'red' | 'blue' | 'green' | 'yellow' | 'wild';
export interface UnoCard {
  id: string;
  color: UnoColor;
  value: string; // '0'..'9' | 'skip' | 'reverse' | '+2' | 'wild' | '+4'
}

export interface UnoState {
  deck: UnoCard[];
  discard: UnoCard[];
  hands: Record<string, UnoCard[]>;
  activeColor: Exclude<UnoColor, 'wild'>;
  turnIndex: number;
  direction: 1 | -1;
  pendingDraw: number;
  unoCalledBy: Record<string, boolean>;
  lastAction: string;
}

function buildUnoDeck(): UnoCard[] {
  const colors: Exclude<UnoColor, 'wild'>[] = ['red', 'blue', 'green', 'yellow'];
  const cards: UnoCard[] = [];
  let seq = 0;
  for (const color of colors) {
    cards.push({ id: `u_${seq++}`, color, value: '0' });
    const vals = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'reverse', '+2'];
    for (const v of vals) {
      cards.push({ id: `u_${seq++}`, color, value: v });
      cards.push({ id: `u_${seq++}`, color, value: v });
    }
  }
  for (let i = 0; i < 4; i++) {
    cards.push({ id: `u_${seq++}`, color: 'wild', value: 'wild' });
    cards.push({ id: `u_${seq++}`, color: 'wild', value: '+4' });
  }
  // Fisher-Yates shuffle
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

function createInitialUnoState(players: GamePlayerSeat[]): UnoState {
  const deck = buildUnoDeck();
  const hands: Record<string, UnoCard[]> = {};
  for (const p of players) {
    hands[p.uid] = deck.splice(0, 7);
  }
  // Start with a non-wild card
  let firstIdx = deck.findIndex((c) => c.color !== 'wild');
  if (firstIdx < 0) firstIdx = 0;
  const [starter] = deck.splice(firstIdx, 1);

  return {
    deck,
    discard: [starter],
    hands,
    activeColor: starter.color === 'wild' ? 'blue' : starter.color,
    turnIndex: 0,
    direction: 1,
    pendingDraw: 0,
    unoCalledBy: {},
    lastAction: `Match started. Top card is ${starter.color.toUpperCase()} ${starter.value.toUpperCase()}.`,
  };
}

function drawFromUnoDeck(state: UnoState, count: number): UnoCard[] {
  const drawn: UnoCard[] = [];
  for (let i = 0; i < count; i++) {
    if (state.deck.length === 0 && state.discard.length > 1) {
      const top = state.discard.pop()!;
      state.deck = state.discard;
      state.discard = [top];
      for (let k = state.deck.length - 1; k > 0; k--) {
        const j = Math.floor(Math.random() * (k + 1));
        [state.deck[k], state.deck[j]] = [state.deck[j], state.deck[k]];
      }
    }
    const card = state.deck.pop();
    if (card) drawn.push(card);
  }
  return drawn;
}

function isUnoCardPlayable(card: UnoCard, top: UnoCard, activeColor: Exclude<UnoColor, 'wild'>): boolean {
  if (card.color === 'wild') return true;
  return card.color === activeColor || card.value === top.value;
}

// ============================================================================
// 3. 8 BALL POOL ENGINE (Server-Authoritative Billiards Physics)
// ============================================================================
export interface PoolBall {
  num: number; // 0 = cue, 1..7 solids, 8 = eight, 9..15 stripes
  x: number; // 0..560
  y: number; // 0..280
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

export interface PoolState {
  width: 560;
  height: 280;
  balls: PoolBall[];
  turnIndex: number;
  playerGroups: Record<string, 'solids' | 'stripes' | null>;
  ballInHand: boolean;
  lastSummary: string;
  shotId: number;
  lastPocketedCount: number;
  lastShotFrames: PoolFrameBall[][];
}

const POOL_POCKETS = [
  { x: 18, y: 18 },
  { x: 280, y: 12 },
  { x: 542, y: 18 },
  { x: 18, y: 262 },
  { x: 280, y: 268 },
  { x: 542, y: 262 },
];

function createInitialPoolState(players: GamePlayerSeat[]): PoolState {
  const balls: PoolBall[] = [{ num: 0, x: 145, y: 140, vx: 0, vy: 0, pocketed: false }];
  const rackOrder = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];
  let idx = 0;
  const startX = 395;
  const startY = 140;
  const d = 17.2;

  for (let row = 0; row < 5; row++) {
    for (let col = 0; col <= row; col++) {
      const num = rackOrder[idx++];
      balls.push({
        num,
        x: startX + row * (d * 0.88),
        y: startY + (col - row / 2) * d,
        vx: 0,
        vy: 0,
        pocketed: false,
      });
    }
  }

  return {
    width: 560,
    height: 280,
    balls,
    turnIndex: 0,
    playerGroups: Object.fromEntries(players.map((p) => [p.uid, null])),
    ballInHand: false,
    lastSummary: `${players[0].username} to break! Aim cue stick and adjust shot power.`,
    shotId: 0,
    lastPocketedCount: 0,
    lastShotFrames: [],
  };
}

function snapshotPoolBalls(balls: PoolBall[]): PoolFrameBall[] {
  return balls.map((b) => ({
    num: b.num,
    x: Math.round(b.x * 10) / 10,
    y: Math.round(b.y * 10) / 10,
    pocketed: b.pocketed,
  }));
}

function simulatePoolShot(
  state: PoolState,
  players: GamePlayerSeat[],
  angleRad: number,
  power: number,
  cuePlacement?: { x: number; y: number },
  frameCollector?: PoolFrameBall[][]
): { finished: boolean; winnerUid: string | null; pocketedCount: number } {
  const cue = state.balls.find((b) => b.num === 0)!;
  if (state.ballInHand && cuePlacement && Number.isFinite(cuePlacement.x) && Number.isFinite(cuePlacement.y)) {
    cue.x = Math.max(30, Math.min(530, cuePlacement.x));
    cue.y = Math.max(30, Math.min(250, cuePlacement.y));
    cue.pocketed = false;
  }
  state.ballInHand = false;

  const safeAngle = Number.isFinite(angleRad) ? angleRad : 0;
  const safePower = Number.isFinite(power) ? power : 16;
  const clampedPower = Math.max(3, Math.min(24, safePower));
  cue.vx = Math.cos(safeAngle) * clampedPower;
  cue.vy = Math.sin(safeAngle) * clampedPower;

  const pocketedNums: number[] = [];
  const r = 8.2;
  const rawFrames: PoolFrameBall[][] = [snapshotPoolBalls(state.balls)];

  for (let step = 0; step < 220; step++) {
    let moving = false;
    for (const b of state.balls) {
      if (b.pocketed) continue;
      b.x += b.vx;
      b.y += b.vy;
      b.vx *= 0.978;
      b.vy *= 0.978;
      if (Math.hypot(b.vx, b.vy) < 0.08) {
        b.vx = 0;
        b.vy = 0;
      } else {
        moving = true;
      }

      if (b.x < 16 + r) { b.x = 16 + r; b.vx = Math.abs(b.vx) * 0.85; }
      if (b.x > 544 - r) { b.x = 544 - r; b.vx = -Math.abs(b.vx) * 0.85; }
      if (b.y < 16 + r) { b.y = 16 + r; b.vy = Math.abs(b.vy) * 0.85; }
      if (b.y > 264 - r) { b.y = 264 - r; b.vy = -Math.abs(b.vy) * 0.85; }

      for (const p of POOL_POCKETS) {
        if (Math.hypot(b.x - p.x, b.y - p.y) < 17) {
          b.pocketed = true;
          b.vx = 0;
          b.vy = 0;
          pocketedNums.push(b.num);
          break;
        }
      }
    }

    for (let i = 0; i < state.balls.length; i++) {
      const a = state.balls[i];
      if (a.pocketed) continue;
      for (let j = i + 1; j < state.balls.length; j++) {
        const b = state.balls[j];
        if (b.pocketed) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minDist = r * 2;
        if (dist > 0 && dist < minDist) {
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = (minDist - dist) / 2;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;

          const dvx = a.vx - b.vx;
          const dvy = a.vy - b.vy;
          const impact = dvx * nx + dvy * ny;
          if (impact > 0) {
            const impulse = impact * 0.94;
            a.vx -= impulse * nx;
            a.vy -= impulse * ny;
            b.vx += impulse * nx;
            b.vy += impulse * ny;
          }
        }
      }
    }

    if (step % 2 === 0 || !moving) {
      rawFrames.push(snapshotPoolBalls(state.balls));
    }
    if (!moving) break;
  }

  if (frameCollector) {
    frameCollector.push(...sampleFrames(rawFrames, 26));
  }

  const active = players[state.turnIndex];
  const opponent = players[(state.turnIndex + 1) % players.length];
  const scratched = pocketedNums.includes(0);
  const eightPocketed = pocketedNums.includes(8);
  const objPocketed = pocketedNums.filter((n) => n !== 0 && n !== 8);

  if (!state.playerGroups[active.uid] && objPocketed.length > 0 && !scratched) {
    const first = objPocketed[0];
    const group: 'solids' | 'stripes' = first <= 7 ? 'solids' : 'stripes';
    state.playerGroups[active.uid] = group;
    state.playerGroups[opponent.uid] = group === 'solids' ? 'stripes' : 'solids';
  }

  const activeGroup = state.playerGroups[active.uid];
  let ownPocketed = 0;
  for (const n of objPocketed) {
    const ballGroup = n <= 7 ? 'solids' : 'stripes';
    if (!activeGroup || ballGroup === activeGroup) {
      active.score += 1;
      ownPocketed += 1;
    } else {
      opponent.score += 1;
    }
  }

  if (eightPocketed) {
    const remainingOwn = state.balls.filter((b) => {
      if (b.pocketed || b.num === 0 || b.num === 8) return false;
      if (activeGroup === 'solids') return b.num <= 7;
      if (activeGroup === 'stripes') return b.num >= 9;
      return true;
    }).length;

    if (remainingOwn === 0 && !scratched) {
      active.score += 5;
      state.lastSummary = `${active.username} legally pocketed the 8-ball and wins the rack!`;
      return { finished: true, winnerUid: active.uid, pocketedCount: objPocketed.length + 1 };
    } else {
      opponent.score += 5;
      state.lastSummary = `${active.username} pocketed the 8-ball illegally! ${opponent.username} wins.`;
      return { finished: true, winnerUid: opponent.uid, pocketedCount: objPocketed.length };
    }
  }

  if (scratched) {
    cue.pocketed = false;
    cue.x = 145;
    cue.y = 140;
    state.ballInHand = true;
    state.turnIndex = (state.turnIndex + 1) % players.length;
    state.lastSummary = `${active.username} scratched! ${opponent.username} receives Ball-in-Hand.`;
    return { finished: false, winnerUid: null, pocketedCount: 0 };
  }

  if (ownPocketed > 0) {
    state.lastSummary = `${active.username} pocketed ${ownPocketed} ball(s) and continues!`;
  } else {
    state.turnIndex = (state.turnIndex + 1) % players.length;
    state.lastSummary = `${active.username} ended turn. ${opponent.username} is up.`;
  }

  return { finished: false, winnerUid: null, pocketedCount: objPocketed.length };
}

// ============================================================================
// 4. WHO IS SPY ENGINE (Server-Authoritative Social Deduction)
// ============================================================================
const SPY_WORD_PAIRS: [string, string][] = [
  ['Espresso', 'Cappuccino'],
  ['Violin', 'Cello'],
  ['Submarine', 'Yacht'],
  ['Sahara', 'Arctic'],
  ['Chess', 'Checkers'],
  ['Eclipse', 'Comet'],
  ['Diamond', 'Sapphire'],
  ['Orchestra', 'Choir'],
];

export interface SpyState {
  round: number;
  phase: 'CLUE' | 'VOTE' | 'FINISHED';
  civilianWord: string;
  spyWord: string;
  spyUid: string;
  eliminatedUids: string[];
  clues: { round: number; uid: string; username: string; clue: string }[];
  votes: Record<string, string>; // voterUid -> targetUid
  lastAnnouncement: string;
  phaseStartedAt: string;
  phaseDurationSec: number;
  lastEliminated: { uid: string; username: string; wasSpy: boolean; round: number } | null;
}

const BOT_CLUE_BANK: Record<string, string[]> = {
  Espresso: ['Strong dark morning boost', 'Served in a tiny porcelain cup', 'Bitter roasted energy'],
  Cappuccino: ['Foamy warm cafe classic', 'Steamed milk with rich aroma', 'Dusting of cocoa on top'],
  Violin: ['High pitched wooden strings', 'Tucked neatly under the chin', 'Lead melody with a bow'],
  Cello: ['Deep resonant string instrument', 'Played seated between the knees', 'Warm rich bass harmony'],
  Submarine: ['Travels silently beneath the waves', 'Uses sonar in deep oceans', 'Pressurized steel hull'],
  Yacht: ['Luxury vessel across open seas', 'Sunlit deck over the water', 'Anchored in coastal marinas'],
  Sahara: ['Vast endless golden expanse', 'Extreme arid horizon', 'Shifting wind-sculpted landscape'],
  Arctic: ['Frozen polar wilderness', 'Glacial ice under northern skies', 'Sub-zero horizon'],
  Chess: ['Sixty-four squares of grand strategy', 'Protect the royal piece', 'Opening gambits and checkmate'],
  Checkers: ['Diagonal jumps across the board', 'Crowning pieces on the far edge', 'Classic wooden disc captures'],
  Eclipse: ['Celestial shadow across the sky', 'Rare alignment of sun and moon', 'Brief midday twilight'],
  Comet: ['Icy traveler with a luminous tail', 'Orbits far past the planets', 'Streaks across the night cosmos'],
  Diamond: ['Hardest faceted gemstone', 'Pure brilliant light refraction', 'Timeless luxury crystal'],
  Sapphire: ['Deep royal blue precious stone', 'Prized crystalline cobalt gleam', 'Regal jewel in platinum'],
  Orchestra: ['Symphony hall ensemble with conductor', 'Brass, woodwinds, and strings united', 'Classical score in harmony'],
  Choir: ['Layered human voices in unison', 'Soprano and baritone harmonies', 'Vocal arrangement without instruments'],
};

function createInitialSpyState(players: GamePlayerSeat[]): SpyState {
  const [civilianWord, spyWord] = SPY_WORD_PAIRS[Math.floor(Math.random() * SPY_WORD_PAIRS.length)];
  const spyPlayer = players[Math.floor(Math.random() * players.length)];

  return {
    round: 1,
    phase: 'CLUE',
    civilianWord,
    spyWord,
    spyUid: spyPlayer.uid,
    eliminatedUids: [],
    clues: [],
    votes: {},
    lastAnnouncement: 'Secret words distributed. Submit a subtle 1-line clue without saying your word.',
    phaseStartedAt: new Date().toISOString(),
    phaseDurationSec: 60,
    lastEliminated: null,
  };
}

// ============================================================================
// 5. SPACE MAFIA ENGINE (Real-Time Social Deduction — 2 to 4 Real Players)
// ============================================================================
export interface SpaceMafiaState {
  phase: 'TASKS' | 'MEETING' | 'FINISHED';
  round: number;
  impostorUid: string;
  tasksTargetPerCrew: number;
  completedTasksByUid: Record<string, string[]>;
  sabotageActive: boolean;
  sabotageStation: string | null;
  eliminatedUids: string[];
  votes: Record<string, string>; // voterUid -> targetUid | 'SKIP'
  meetingMessages: { uid: string; username: string; text: string; createdAt: string }[];
  lastAnnouncement: string;
  winnerTeam: 'CREWMATES' | 'IMPOSTOR' | null;
}

const SPACE_STATIONS = [
  { id: 'reactor', label: 'Reactor Core', code: 'A7' },
  { id: 'oxygen', label: 'O2 Filter', code: 'O2' },
  { id: 'nav', label: 'Nav Relay', code: 'N4' },
  { id: 'shields', label: 'Hull Shields', code: 'S9' },
  { id: 'comms', label: 'Deep Comms', code: 'C3' },
];

function createInitialSpaceMafiaState(players: GamePlayerSeat[]): SpaceMafiaState {
  const impIdx = crypto.randomInt(0, players.length);
  const completedTasksByUid: Record<string, string[]> = {};
  for (const p of players) completedTasksByUid[p.uid] = [];
  return {
    phase: 'TASKS',
    round: 1,
    impostorUid: players[impIdx].uid,
    tasksTargetPerCrew: 3,
    completedTasksByUid,
    sabotageActive: false,
    sabotageStation: null,
    eliminatedUids: [],
    votes: {},
    meetingMessages: [],
    lastAnnouncement: 'Station alert! Crewmates complete 3 tasks or call an Emergency Meeting to expose the Impostor.',
    winnerTeam: null,
  };
}

// ============================================================================
// 6. TREASURE RUSH ENGINE (5x5 Hidden Grid Treasure Hunt — 2 to 4 Real Players)
// ============================================================================
export interface TreasureTile {
  index: number;
  kind: 'DIAMOND' | 'GOLD' | 'GEM' | 'COIN' | 'TRAP';
  points: number;
  revealedByUid: string | null;
  revealedByName: string | null;
}

export interface TreasureRushState {
  tiles: TreasureTile[];
  turnIndex: number;
  turnsRemaining: number;
  radarUsedByUid: Record<string, boolean>;
  radarHintsByUid: Record<string, string>;
  lastAnnouncement: string;
}

function createInitialTreasureRushState(players: GamePlayerSeat[]): TreasureRushState {
  const kinds: Array<{ kind: TreasureTile['kind']; points: number }> = [
    ...Array.from({ length: 4 }, () => ({ kind: 'DIAMOND' as const, points: 50 })),
    ...Array.from({ length: 6 }, () => ({ kind: 'GOLD' as const, points: 30 })),
    ...Array.from({ length: 6 }, () => ({ kind: 'GEM' as const, points: 15 })),
    ...Array.from({ length: 5 }, () => ({ kind: 'COIN' as const, points: 10 })),
    ...Array.from({ length: 4 }, () => ({ kind: 'TRAP' as const, points: -15 })),
  ];
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
  }
  const tiles: TreasureTile[] = kinds.map((k, index) => ({
    index,
    kind: k.kind,
    points: k.points,
    revealedByUid: null,
    revealedByName: null,
  }));
  return {
    tiles,
    turnIndex: 0,
    turnsRemaining: Math.min(20, players.length * 5),
    radarUsedByUid: {},
    radarHintsByUid: {},
    lastAnnouncement: `${players[0].username} moves first! Uncover gems & chests while avoiding cursed traps.`,
  };
}

// ============================================================================
// 7. BATTLE QUIZ ENGINE (6-Round Live Trivia — 2 to 4 Real Players)
// ============================================================================
export interface BattleQuizQuestion {
  id: string;
  category: string;
  prompt: string;
  options: string[];
  correctIndex: number;
}

export interface BattleQuizState {
  round: number;
  totalRounds: number;
  questions: BattleQuizQuestion[];
  answersThisRound: Record<string, { optionIndex: number; isCorrect: boolean; pointsAwarded: number }>;
  roundStartedAt: number;
  lastAnnouncement: string;
}

const BATTLE_QUIZ_BANK: BattleQuizQuestion[] = [
  { id: 'q1', category: 'Space', prompt: 'Which planet in our solar system has the most confirmed moons?', options: ['Jupiter', 'Saturn', 'Uranus', 'Neptune'], correctIndex: 1 },
  { id: 'q2', category: 'Gaming', prompt: 'In chess, which piece can jump over other pieces?', options: ['Rook', 'Bishop', 'Knight', 'Queen'], correctIndex: 2 },
  { id: 'q3', category: 'Science', prompt: 'What is the chemical symbol for Gold?', options: ['Ag', 'Gd', 'Au', 'Go'], correctIndex: 2 },
  { id: 'q4', category: 'Geography', prompt: 'Which ocean is the deepest on Earth?', options: ['Atlantic', 'Indian', 'Arctic', 'Pacific'], correctIndex: 3 },
  { id: 'q5', category: 'Tech', prompt: 'How many bits make one byte?', options: ['4', '8', '16', '32'], correctIndex: 1 },
  { id: 'q6', category: 'Music', prompt: 'How many strings does a standard concert violin have?', options: ['4', '5', '6', '8'], correctIndex: 0 },
  { id: 'q7', category: 'Space', prompt: 'What is the closest star to Earth?', options: ['Proxima Centauri', 'Sirius', 'The Sun', 'Alpha Centauri'], correctIndex: 2 },
  { id: 'q8', category: 'Nature', prompt: 'Which mammal is capable of true sustained flight?', options: ['Flying Squirrel', 'Bat', 'Sugar Glider', 'Colugo'], correctIndex: 1 },
  { id: 'q9', category: 'Sports', prompt: 'How many players are on a standard basketball team on court?', options: ['5', '6', '7', '11'], correctIndex: 0 },
  { id: 'q10', category: 'World', prompt: 'Which country is home to Mount Fuji?', options: ['South Korea', 'China', 'Japan', 'Thailand'], correctIndex: 2 },
  { id: 'q11', category: 'Science', prompt: 'Water boils at what temperature at standard sea-level pressure?', options: ['90°C', '100°C', '110°C', '120°C'], correctIndex: 1 },
  { id: 'q12', category: 'History', prompt: 'Which ancient wonder was located in Egypt?', options: ['Colossus of Rhodes', 'Hanging Gardens', 'Great Pyramid of Giza', 'Temple of Artemis'], correctIndex: 2 },
];

function createInitialBattleQuizState(): BattleQuizState {
  const pool = [...BATTLE_QUIZ_BANK];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return {
    round: 1,
    totalRounds: 6,
    questions: pool.slice(0, 6),
    answersThisRound: {},
    roundStartedAt: Date.now(),
    lastAnnouncement: 'Round 1 live! Answer fast for speed bonus points.',
  };
}

// ============================================================================
// 8. LUCKY CATCH ENGINE (5-Round Precision Fishing — 2 to 4 Real Players)
// ============================================================================
export interface LuckyCatchState {
  round: number;
  totalRounds: number;
  targetCenter: number; // 18..82
  zoneWidth: number; // 10..16
  fishName: string;
  fishMaxPoints: number;
  castsThisRound: Record<string, { value: number; catchLabel: string; points: number }>;
  lastAnnouncement: string;
}

const LUCKY_FISH_POOL = [
  { name: 'Golden Imperial Koi', maxPoints: 140, width: 10 },
  { name: 'Sapphire Marlin', maxPoints: 110, width: 12 },
  { name: 'Neon Reef Squid', maxPoints: 90, width: 14 },
  { name: 'Royal Pearl Snapper', maxPoints: 80, width: 15 },
  { name: 'Crystal Starfish', maxPoints: 120, width: 11 },
];

function createLuckyCatchRound(round: number): LuckyCatchState {
  const fish = LUCKY_FISH_POOL[(round - 1 + crypto.randomInt(0, LUCKY_FISH_POOL.length)) % LUCKY_FISH_POOL.length];
  return {
    round,
    totalRounds: 5,
    targetCenter: crypto.randomInt(20, 81),
    zoneWidth: fish.width,
    fishName: fish.name,
    fishMaxPoints: fish.maxPoints,
    castsThisRound: {},
    lastAnnouncement: `Round ${round}/5: Aim for the ${fish.name} golden zone!`,
  };
}

// ============================================================================
// 9. WORD ROYALE ENGINE (6-Round Live Scramble — 2 to 4 Real Players)
// ============================================================================
export interface WordRoyaleState {
  round: number;
  totalRounds: number;
  words: { word: string; scrambled: string; hint: string }[];
  solvedOrderThisRound: { uid: string; username: string; points: number }[];
  lastAnnouncement: string;
}

const WORD_ROYALE_BANK: { word: string; hint: string }[] = [
  { word: 'GALAXY', hint: 'Cosmic star system' },
  { word: 'DIAMOND', hint: 'Precious sparkling gem' },
  { word: 'PHOENIX', hint: 'Mythical firebird' },
  { word: 'KINGDOM', hint: 'Royal realm' },
  { word: 'CRYSTAL', hint: 'Clear mineral prism' },
  { word: 'THUNDER', hint: 'Storm sound' },
  { word: 'CAPTAIN', hint: 'Ship commander' },
  { word: 'HORIZON', hint: 'Where sky meets sea' },
  { word: 'VICTORY', hint: 'Winning triumph' },
  { word: 'MYSTERY', hint: 'Hidden secret' },
  { word: 'PALACE', hint: 'Grand royal castle' },
  { word: 'TROPHY', hint: 'Champion prize' },
];

function scrambleWord(word: string): string {
  const arr = word.split('');
  for (let tries = 0; tries < 6; tries++) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = crypto.randomInt(0, i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    if (arr.join('') !== word) return arr.join('');
  }
  return arr.reverse().join('');
}

function createInitialWordRoyaleState(): WordRoyaleState {
  const pool = [...WORD_ROYALE_BANK];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return {
    round: 1,
    totalRounds: 6,
    words: pool.slice(0, 6).map((w) => ({
      word: w.word,
      scrambled: scrambleWord(w.word),
      hint: w.hint,
    })),
    solvedOrderThisRound: [],
    lastAnnouncement: 'Round 1/6: Unscramble the word fastest for maximum points!',
  };
}

// ============================================================================
// 10. MYSTERY ESCAPE ENGINE (Vault Code-Breaker Race — 2 to 4 Real Players)
// ============================================================================
export interface MysteryEscapeGuess {
  code: string;
  exact: number;
  misplaced: number;
}

export interface MysteryEscapeState {
  secretCode: string; // 4 distinct digits from 1..6
  maxAttempts: number;
  guessesByUid: Record<string, MysteryEscapeGuess[]>;
  bestScoreByUid: Record<string, number>;
  lastAnnouncement: string;
}

function createInitialMysteryEscapeState(players: GamePlayerSeat[]): MysteryEscapeState {
  const digits = ['1', '2', '3', '4', '5', '6'];
  for (let i = digits.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [digits[i], digits[j]] = [digits[j], digits[i]];
  }
  const guessesByUid: Record<string, MysteryEscapeGuess[]> = {};
  const bestScoreByUid: Record<string, number> = {};
  for (const p of players) {
    guessesByUid[p.uid] = [];
    bestScoreByUid[p.uid] = 0;
  }
  return {
    secretCode: digits.slice(0, 4).join(''),
    maxAttempts: 8,
    guessesByUid,
    bestScoreByUid,
    lastAnnouncement: 'Crack the 4-digit vault code (unique digits 1–6) before your rivals!',
  };
}

// ============================================================================
// LIVE SESSION REGISTRY (ZERO BOTS, STRICT 2–4 REAL PLAYERS, FUNDED COIN ESCROW)
// ============================================================================
export interface LiveGameSession {
  id: string;
  gameType: GameType;
  roomCode: string;
  isPrivate: boolean;
  visibility: GameVisibility;
  hostUid: string;
  status: 'WAITING' | 'PLAYING' | 'FINISHED' | 'CANCELLED';
  minPlayers: number;
  maxPlayers: number;
  entryFeeCoins: number;
  winningPrizeCoins: number;
  collectedPotCoins: number;
  platformPoolContributionCoins: number;
  escrowByUid: Record<string, number>;
  invitedUids: string[];
  players: GamePlayerSeat[];
  winnerUid: string | null;
  winnerName: string | null;
  winnerUids: string[];
  payoutPerWinnerCoins: number;
  settled: boolean;
  carrom?: CarromState;
  uno?: UnoState;
  pool?: PoolState;
  spy?: SpyState;
  spaceMafia?: SpaceMafiaState;
  treasureRush?: TreasureRushState;
  battleQuiz?: BattleQuizState;
  luckyCatch?: LuckyCatchState;
  wordRoyale?: WordRoyaleState;
  mysteryEscape?: MysteryEscapeState;
  createdAt: string;
  finishedAt: string | null;
}

const activeSessions = new Map<string, LiveGameSession>();

export function listLiveGameSessions(gameType?: GameType, viewerUid?: string): LiveGameSession[] {
  const store = getStore();
  return Array.from(activeSessions.values())
    .filter((s) => {
      if (s.status === 'FINISHED' || s.status === 'CANCELLED') return false;
      if (gameType && s.gameType !== gameType) return false;
      if (!viewerUid) return s.visibility === 'PUBLIC';
      if (s.players.some((p) => p.uid === viewerUid)) return true;
      if (s.invitedUids.includes(viewerUid)) return true;
      if (s.visibility === 'PUBLIC') return true;
      if (s.visibility === 'FRIENDS') {
        const host = store.users[s.hostUid];
        return Boolean(host); // visible to authenticated friends/members
      }
      return false;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getLiveGameSession(idOrCode: string): LiveGameSession | undefined {
  if (activeSessions.has(idOrCode)) return activeSessions.get(idOrCode);
  return Array.from(activeSessions.values()).find((s) => s.roomCode === idOrCode.toUpperCase());
}

function getGamePlayerBounds(gameType: GameType): { minPlayers: number; maxPlayers: number } {
  // Strictly 2 to 4 real human players across ALL games (zero bots!)
  if (gameType === 'carrom' || gameType === 'pool') {
    return { minPlayers: 2, maxPlayers: 2 };
  }
  return { minPlayers: 2, maxPlayers: 4 };
}

function resolveEnabledEntryMode(entryFeeCoins: number): { entryFeeCoins: number; winningPrizeCoins: number } {
  const store = getStore();
  const fee = Math.max(0, Math.floor(Number(entryFeeCoins) || 0));
  const mode = (store.gameConfig?.entryModes || []).find((m) => m.enabled && m.entryFeeCoins === fee);
  if (!mode) {
    throw new Error(`Entry fee mode ${fee} coins is not currently enabled.`);
  }
  return {
    entryFeeCoins: mode.entryFeeCoins,
    winningPrizeCoins: mode.winningPrizeCoins,
  };
}

function debitGameEntryEscrowOnce(session: LiveGameSession, uid: string, username: string): number {
  if (session.entryFeeCoins <= 0) return 0;
  // Idempotent guard: NEVER charge a player twice on reconnect or duplicate join
  if (session.escrowByUid[uid] && session.escrowByUid[uid] >= session.entryFeeCoins) {
    return session.escrowByUid[uid];
  }
  const store = getStore();
  const idempKey = `game_entry:${session.id}:${uid}`;
  if (store.usedIdempotencyKeys[idempKey]) {
    session.escrowByUid[uid] = session.entryFeeCoins;
    return session.entryFeeCoins;
  }

  const wallet = getWallet(uid);
  if (wallet.balance < session.entryFeeCoins) {
    throw new Error(
      `Insufficient RIVO Coins to enter. Need ${session.entryFeeCoins.toLocaleString()} coins, available ${wallet.balance.toLocaleString()}.`
    );
  }

  const nowIso = new Date().toISOString();
  const balanceBefore = wallet.balance;
  wallet.balance -= session.entryFeeCoins;
  wallet.totalSpent += session.entryFeeCoins;
  wallet.updatedAt = nowIso;

  const txId = `tx_gme_${crypto.randomBytes(6).toString('hex')}`;
  store.walletTransactions.unshift({
    id: txId,
    uid,
    type: 'GAME_ENTRY',
    amount: -session.entryFeeCoins,
    balanceBefore,
    balanceAfter: wallet.balance,
    idempotencyKey: idempKey,
    referenceId: session.id,
    description: `Game entry (${session.gameType.replace(/_/g, ' ').toUpperCase()} · Room ${session.roomCode})`,
    createdAt: nowIso,
  });
  store.usedIdempotencyKeys[idempKey] = { resultId: txId, createdAt: nowIso };
  session.escrowByUid[uid] = session.entryFeeCoins;
  session.collectedPotCoins = Object.values(session.escrowByUid).reduce((a, b) => a + b, 0);
  persistStore();
  return session.entryFeeCoins;
}

function refundPlayerGameEntry(session: LiveGameSession, uid: string, reason: string): number {
  const paid = session.escrowByUid[uid] || 0;
  if (paid <= 0) return 0;
  const store = getStore();
  const refundKey = `game_refund:${session.id}:${uid}`;
  if (store.usedIdempotencyKeys[refundKey]) {
    delete session.escrowByUid[uid];
    session.collectedPotCoins = Object.values(session.escrowByUid).reduce((a, b) => a + b, 0);
    return 0;
  }
  const wallet = getWallet(uid);
  const nowIso = new Date().toISOString();
  const balanceBefore = wallet.balance;
  wallet.balance += paid;
  wallet.totalSpent = Math.max(0, wallet.totalSpent - paid);
  wallet.updatedAt = nowIso;

  const txId = `tx_gmr_${crypto.randomBytes(6).toString('hex')}`;
  store.walletTransactions.unshift({
    id: txId,
    uid,
    type: 'GAME_REFUND',
    amount: paid,
    balanceBefore,
    balanceAfter: wallet.balance,
    idempotencyKey: refundKey,
    referenceId: session.id,
    description: `Game entry refund (${session.gameType.replace(/_/g, ' ').toUpperCase()}): ${reason}`,
    createdAt: nowIso,
  });
  store.usedIdempotencyKeys[refundKey] = { resultId: txId, createdAt: nowIso };
  delete session.escrowByUid[uid];
  session.collectedPotCoins = Object.values(session.escrowByUid).reduce((a, b) => a + b, 0);
  persistStore();
  return paid;
}

export function serializeSessionForUser(session: LiveGameSession, viewerUid: string) {
  const base: Record<string, any> = { ...session };

  if (session.gameType === 'uno' && session.uno) {
    base.uno = {
      topCard: session.uno.discard[session.uno.discard.length - 1],
      deckCount: session.uno.deck.length,
      activeColor: session.uno.activeColor,
      turnIndex: session.uno.turnIndex,
      direction: session.uno.direction,
      unoCalledBy: session.uno.unoCalledBy,
      lastAction: session.uno.lastAction,
      myHand: session.uno.hands[viewerUid] || [],
      handCounts: Object.fromEntries(
        Object.entries(session.uno.hands).map(([uid, h]) => [uid, h.length])
      ),
    };
  }

  if (session.gameType === 'spy' && session.spy) {
    const isSpy = session.spy.spyUid === viewerUid;
    base.spy = {
      round: session.spy.round,
      phase: session.spy.phase,
      myWord: isSpy ? session.spy.spyWord : session.spy.civilianWord,
      myRole: session.status === 'FINISHED' ? (isSpy ? 'SPY' : 'CIVILIAN') : 'SECRET',
      eliminatedUids: session.spy.eliminatedUids,
      clues: session.spy.clues,
      votesCount: Object.keys(session.spy.votes).length,
      hasVoted: Boolean(session.spy.votes[viewerUid]),
      lastAnnouncement: session.spy.lastAnnouncement,
      phaseStartedAt: session.spy.phaseStartedAt,
      phaseDurationSec: session.spy.phaseDurationSec,
      lastEliminated: session.spy.lastEliminated,
      revealedSpyUid: session.status === 'FINISHED' ? session.spy.spyUid : null,
      revealedWords:
        session.status === 'FINISHED'
          ? { civilian: session.spy.civilianWord, spy: session.spy.spyWord }
          : null,
    };
  }

  if (session.gameType === 'space_mafia' && session.spaceMafia) {
    const sm = session.spaceMafia;
    const isImpostor = sm.impostorUid === viewerUid;
    base.spaceMafia = {
      phase: sm.phase,
      round: sm.round,
      myRole: isImpostor ? 'IMPOSTOR' : 'CREWMATE',
      stations: SPACE_STATIONS,
      tasksTargetPerCrew: sm.tasksTargetPerCrew,
      completedTasksByUid: sm.completedTasksByUid,
      sabotageActive: sm.sabotageActive,
      sabotageStation: sm.sabotageStation,
      eliminatedUids: sm.eliminatedUids,
      votesCount: Object.keys(sm.votes).length,
      hasVoted: Boolean(sm.votes[viewerUid]),
      meetingMessages: sm.meetingMessages.slice(-30),
      lastAnnouncement: sm.lastAnnouncement,
      winnerTeam: sm.winnerTeam,
      revealedImpostorUid: session.status === 'FINISHED' ? sm.impostorUid : null,
    };
  }

  if (session.gameType === 'treasure_rush' && session.treasureRush) {
    const tr = session.treasureRush;
    base.treasureRush = {
      turnIndex: tr.turnIndex,
      turnsRemaining: tr.turnsRemaining,
      myRadarUsed: Boolean(tr.radarUsedByUid[viewerUid]),
      myRadarHint: tr.radarHintsByUid[viewerUid] || null,
      lastAnnouncement: tr.lastAnnouncement,
      tiles: tr.tiles.map((t) => ({
        index: t.index,
        revealed: Boolean(t.revealedByUid) || session.status === 'FINISHED',
        kind: t.revealedByUid || session.status === 'FINISHED' ? t.kind : 'HIDDEN',
        points: t.revealedByUid || session.status === 'FINISHED' ? t.points : 0,
        revealedByUid: t.revealedByUid,
        revealedByName: t.revealedByName,
      })),
    };
  }

  if (session.gameType === 'battle_quiz' && session.battleQuiz) {
    const bq = session.battleQuiz;
    const q = bq.questions[Math.min(bq.round - 1, bq.questions.length - 1)];
    base.battleQuiz = {
      round: bq.round,
      totalRounds: bq.totalRounds,
      question: q
        ? {
            id: q.id,
            category: q.category,
            prompt: q.prompt,
            options: q.options,
          }
        : null,
      myAnswer: bq.answersThisRound[viewerUid] || null,
      answeredUids: Object.keys(bq.answersThisRound),
      lastAnnouncement: bq.lastAnnouncement,
    };
  }

  if (session.gameType === 'lucky_catch' && session.luckyCatch) {
    const lc = session.luckyCatch;
    base.luckyCatch = {
      round: lc.round,
      totalRounds: lc.totalRounds,
      targetCenter: lc.targetCenter,
      zoneWidth: lc.zoneWidth,
      fishName: lc.fishName,
      fishMaxPoints: lc.fishMaxPoints,
      myCast: lc.castsThisRound[viewerUid] || null,
      castedUids: Object.keys(lc.castsThisRound),
      castsThisRound: lc.castsThisRound,
      lastAnnouncement: lc.lastAnnouncement,
    };
  }

  if (session.gameType === 'word_royale' && session.wordRoyale) {
    const wr = session.wordRoyale;
    const current = wr.words[Math.min(wr.round - 1, wr.words.length - 1)];
    base.wordRoyale = {
      round: wr.round,
      totalRounds: wr.totalRounds,
      scrambled: current?.scrambled || '',
      hint: current?.hint || '',
      wordLength: current?.word.length || 0,
      solvedOrderThisRound: wr.solvedOrderThisRound,
      hasSolved: wr.solvedOrderThisRound.some((s) => s.uid === viewerUid),
      revealedWord: session.status === 'FINISHED' ? current?.word || '' : null,
      lastAnnouncement: wr.lastAnnouncement,
    };
  }

  if (session.gameType === 'mystery_escape' && session.mysteryEscape) {
    const me = session.mysteryEscape;
    base.mysteryEscape = {
      maxAttempts: me.maxAttempts,
      myGuesses: me.guessesByUid[viewerUid] || [],
      attemptsByUid: Object.fromEntries(
        Object.entries(me.guessesByUid).map(([uid, g]) => [uid, g.length])
      ),
      bestScoreByUid: me.bestScoreByUid,
      revealedCode: session.status === 'FINISHED' ? me.secretCode : null,
      lastAnnouncement: me.lastAnnouncement,
    };
  }

  return base;
}

export function createGameSession(params: {
  gameType: GameType;
  hostUid: string;
  hostUsername: string;
  hostRivoId?: string;
  hostAvatarUrl?: string;
  hostFrameId?: string;
  isPrivate?: boolean;
  visibility?: GameVisibility;
  entryFeeCoins?: number;
  withBots?: boolean;
}): LiveGameSession {
  if (params.withBots) {
    throw new Error('Bots and AI players are disabled. RIVO Game Center matches are played with real players only (2–4 players).');
  }
  const store = getStore();
  if (store.gameConfig?.gameRules?.[params.gameType]?.enabled === false) {
    throw new Error('This game is temporarily disabled by admin.');
  }
  const hostUser = store.users[params.hostUid];
  const { minPlayers, maxPlayers } = getGamePlayerBounds(params.gameType);
  const mode = resolveEnabledEntryMode(params.entryFeeCoins ?? 0);
  const visibility: GameVisibility = params.visibility || (params.isPrivate ? 'PRIVATE' : 'PUBLIC');

  const id = `gm_${crypto.randomBytes(6).toString('hex')}`;
  const roomCode = crypto.randomBytes(3).toString('hex').toUpperCase();

  const session: LiveGameSession = {
    id,
    gameType: params.gameType,
    roomCode,
    isPrivate: visibility !== 'PUBLIC',
    visibility,
    hostUid: params.hostUid,
    status: 'WAITING',
    minPlayers,
    maxPlayers,
    entryFeeCoins: mode.entryFeeCoins,
    winningPrizeCoins: mode.winningPrizeCoins,
    collectedPotCoins: 0,
    platformPoolContributionCoins: 0,
    escrowByUid: {},
    invitedUids: [],
    players: [
      {
        uid: params.hostUid,
        rivoId: params.hostRivoId || hostUser?.rivoId || 'RV-000000',
        username: params.hostUsername,
        avatarUrl: params.hostAvatarUrl ?? hostUser?.avatarUrl ?? '',
        frameId: params.hostFrameId || hostUser?.frameId || 'default',
        isBot: false,
        isConnected: true,
        isReady: true,
        entryPaidCoins: 0,
        score: 0,
      },
    ],
    winnerUid: null,
    winnerName: null,
    winnerUids: [],
    payoutPerWinnerCoins: 0,
    settled: false,
    createdAt: new Date().toISOString(),
    finishedAt: null,
  };

  // Atomically escrow host's entry fee once if paid mode
  if (session.entryFeeCoins > 0) {
    const paid = debitGameEntryEscrowOnce(session, params.hostUid, params.hostUsername);
    session.players[0].entryPaidCoins = paid;
  }

  activeSessions.set(id, session);
  return session;
}

export function joinGameSession(
  session: LiveGameSession,
  uid: string,
  username: string,
  meta?: { rivoId?: string; avatarUrl?: string; frameId?: string }
): LiveGameSession {
  const existing = session.players.find((p) => p.uid === uid);
  if (existing) {
    // Reconnecting player: preserve seat & NEVER charge entry fee again!
    existing.isConnected = true;
    return session;
  }
  if (session.status !== 'WAITING') {
    throw new Error('Match already in progress or finished.');
  }
  if (session.players.length >= session.maxPlayers) {
    throw new Error(`Game room is full (max ${session.maxPlayers} real players).`);
  }

  const paid = debitGameEntryEscrowOnce(session, uid, username);
  const store = getStore();
  const userRec = store.users[uid];

  session.players.push({
    uid,
    rivoId: meta?.rivoId || userRec?.rivoId || 'RV-000000',
    username,
    avatarUrl: meta?.avatarUrl ?? userRec?.avatarUrl ?? '',
    frameId: meta?.frameId || userRec?.frameId || 'default',
    isBot: false,
    isConnected: true,
    isReady: true,
    entryPaidCoins: paid,
    score: 0,
  });
  return session;
}

export function togglePlayerReadyState(session: LiveGameSession, uid: string, isReady?: boolean): LiveGameSession {
  if (session.status !== 'WAITING') {
    throw new Error('Ready status can only be changed in the lobby.');
  }
  const seat = session.players.find((p) => p.uid === uid);
  if (!seat) throw new Error('You are not in this game lobby.');
  seat.isReady = typeof isReady === 'boolean' ? isReady : !seat.isReady;
  return session;
}

export function inviteFriendToGameSession(session: LiveGameSession, hostUid: string, targetUid: string): void {
  if (session.hostUid !== hostUid) {
    throw new Error('Only the room host can send invites.');
  }
  if (session.status !== 'WAITING') {
    throw new Error('Invites can only be sent while waiting in the lobby.');
  }
  if (!session.invitedUids.includes(targetUid)) {
    session.invitedUids.push(targetUid);
  }
}

export function leaveGameSession(session: LiveGameSession, uid: string): { cancelled: boolean; refundedCoins: number } {
  const idx = session.players.findIndex((p) => p.uid === uid);
  if (idx < 0) return { cancelled: false, refundedCoins: 0 };

  if (session.status === 'WAITING') {
    const refunded = refundPlayerGameEntry(session, uid, 'Left waiting lobby');
    session.players.splice(idx, 1);

    if (session.players.length === 0) {
      session.status = 'CANCELLED';
      session.finishedAt = new Date().toISOString();
      activeSessions.delete(session.id);
      return { cancelled: true, refundedCoins: refunded };
    }
    if (session.hostUid === uid) {
      session.hostUid = session.players[0].uid;
      session.players[0].isReady = true;
    }
    return { cancelled: false, refundedCoins: refunded };
  }

  if (session.status === 'PLAYING') {
    session.players[idx].isConnected = false;
    const connected = session.players.filter((p) => p.isConnected);
    if (connected.length === 1) {
      // Remaining active human player wins by forfeit
      finalizeMatch(session, connected[0].uid);
    } else if (connected.length === 0) {
      cancelAndRefundSession(session, 'All players disconnected');
      return { cancelled: true, refundedCoins: session.entryFeeCoins };
    }
  }
  return { cancelled: false, refundedCoins: 0 };
}

export function cancelAndRefundSession(session: LiveGameSession, reason = 'Match cancelled'): LiveGameSession {
  if (session.settled) return session;
  session.status = 'CANCELLED';
  session.finishedAt = new Date().toISOString();
  session.settled = true;

  for (const p of session.players) {
    refundPlayerGameEntry(session, p.uid, reason);
  }
  if (session.platformPoolContributionCoins > 0) {
    const store = getStore();
    store.gameConfig.platformRewardPoolBalance += session.platformPoolContributionCoins;
    session.platformPoolContributionCoins = 0;
  }
  persistStore();
  return session;
}

export function matchmakeGameSession(params: {
  gameType: GameType;
  uid: string;
  username: string;
  entryFeeCoins?: number;
}): { session: LiveGameSession; matchedExisting: boolean } {
  if (getStore().gameConfig?.gameRules?.[params.gameType]?.enabled === false) {
    throw new Error('This game is temporarily disabled by admin.');
  }
  const fee = Math.max(0, Math.floor(Number(params.entryFeeCoins ?? 0) || 0));
  const { maxPlayers } = getGamePlayerBounds(params.gameType);
  const openSessions = Array.from(activeSessions.values())
    .filter(
      (s) =>
        s.gameType === params.gameType &&
        s.visibility === 'PUBLIC' &&
        s.entryFeeCoins === fee &&
        s.status === 'WAITING' &&
        s.players.length < maxPlayers &&
        !s.players.some((p) => p.uid === params.uid)
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  if (openSessions.length > 0) {
    const joined = joinGameSession(openSessions[0], params.uid, params.username);
    return { session: joined, matchedExisting: true };
  }

  const created = createGameSession({
    gameType: params.gameType,
    hostUid: params.uid,
    hostUsername: params.username,
    visibility: 'PUBLIC',
    entryFeeCoins: fee,
  });
  return { session: created, matchedExisting: false };
}

export function createRematchSession(
  previousSessionId: string,
  requesterUid: string,
  requesterUsername: string
): LiveGameSession {
  const prevLive = activeSessions.get(previousSessionId);
  if (prevLive) {
    return createGameSession({
      gameType: prevLive.gameType,
      hostUid: requesterUid,
      hostUsername: requesterUsername,
      visibility: prevLive.visibility,
      entryFeeCoins: prevLive.entryFeeCoins,
    });
  }

  const prevStored = getStore().gameMatches.find((m) => m.id === previousSessionId);
  if (prevStored) {
    return createGameSession({
      gameType: prevStored.gameType,
      hostUid: requesterUid,
      hostUsername: requesterUsername,
      visibility: prevStored.visibility || (prevStored.isPrivate ? 'PRIVATE' : 'PUBLIC'),
      entryFeeCoins: prevStored.entryFeeCoins || 0,
    });
  }

  throw new Error('Previous match not found for rematch.');
}

export function startGameSession(session: LiveGameSession): LiveGameSession {
  if (session.status !== 'WAITING') return session;

  // Strictly real human players only: minimum 2, maximum 4, ZERO bots ever!
  const realHumans = session.players.filter((p) => !p.isBot);
  if (realHumans.length < session.minPlayers) {
    throw new Error(
      `At least ${session.minPlayers} real human players are required to start. Invite friends or wait for players to join.`
    );
  }
  if (realHumans.length > session.maxPlayers) {
    throw new Error(`Maximum ${session.maxPlayers} players allowed in this game.`);
  }
  const unready = realHumans.filter((p) => !p.isReady && p.uid !== session.hostUid);
  if (unready.length > 0) {
    throw new Error(`Waiting for ${unready.map((p) => p.username).join(', ')} to mark Ready.`);
  }

  // Strictly verify prize pool funding BEFORE starting (never generate unfunded coins!)
  if (session.entryFeeCoins > 0 && session.winningPrizeCoins > 0) {
    const store = getStore();
    const collected = Object.values(session.escrowByUid).reduce((a, b) => a + b, 0);
    session.collectedPotCoins = collected;
    const neededFromPlatformPool = Math.max(0, session.winningPrizeCoins - collected);
    if (neededFromPlatformPool > store.gameConfig.platformRewardPoolBalance) {
      throw new Error(
        `Platform game reward pool does not currently have enough reserve (${store.gameConfig.platformRewardPoolBalance.toLocaleString()} coins) to fund this ${session.winningPrizeCoins.toLocaleString()}-coin prize. Select a lower entry mode or contact Admin.`
      );
    }
    if (neededFromPlatformPool > 0) {
      store.gameConfig.platformRewardPoolBalance -= neededFromPlatformPool;
      session.platformPoolContributionCoins = neededFromPlatformPool;
      persistStore();
    }
  }

  session.status = 'PLAYING';
  if (session.gameType === 'carrom') {
    session.carrom = createInitialCarromState();
  } else if (session.gameType === 'uno') {
    session.uno = createInitialUnoState(session.players);
  } else if (session.gameType === 'pool') {
    session.pool = createInitialPoolState(session.players);
  } else if (session.gameType === 'spy') {
    session.spy = createInitialSpyState(session.players);
  } else if (session.gameType === 'space_mafia') {
    session.spaceMafia = createInitialSpaceMafiaState(session.players);
  } else if (session.gameType === 'treasure_rush') {
    session.treasureRush = createInitialTreasureRushState(session.players);
  } else if (session.gameType === 'battle_quiz') {
    session.battleQuiz = createInitialBattleQuizState();
  } else if (session.gameType === 'lucky_catch') {
    session.luckyCatch = createLuckyCatchRound(1);
  } else if (session.gameType === 'word_royale') {
    session.wordRoyale = createInitialWordRoyaleState();
  } else if (session.gameType === 'mystery_escape') {
    session.mysteryEscape = createInitialMysteryEscapeState(session.players);
  }
  return session;
}

function finalizeMatch(session: LiveGameSession, winnerUidOrList: string | string[] | null) {
  if (session.settled) return;
  session.settled = true;
  session.status = 'FINISHED';

  const winnerUids = Array.isArray(winnerUidOrList)
    ? Array.from(new Set(winnerUidOrList.filter(Boolean)))
    : winnerUidOrList
      ? [winnerUidOrList]
      : [];

  session.winnerUids = winnerUids;
  session.winnerUid = winnerUids[0] || null;
  session.winnerName =
    winnerUids
      .map((id) => session.players.find((p) => p.uid === id)?.username)
      .filter(Boolean)
      .join(' & ') || null;
  session.finishedAt = new Date().toISOString();

  const store = getStore();
  const nowIso = session.finishedAt;

  // Settle server-verified prize pool strictly from funded escrow + reserved platform contribution
  let payoutPerWinner = 0;
  if (session.entryFeeCoins > 0 && session.winningPrizeCoins > 0) {
    const totalFunded = session.collectedPotCoins + session.platformPoolContributionCoins;
    const distributable = Math.min(session.winningPrizeCoins, totalFunded);

    if (winnerUids.length > 0 && distributable > 0) {
      payoutPerWinner = Math.floor(distributable / winnerUids.length);
      const remainder = distributable - payoutPerWinner * winnerUids.length;
      const surplus = Math.max(0, totalFunded - distributable) + remainder;
      if (surplus > 0) {
        store.gameConfig.platformRewardPoolBalance += surplus;
      }

      for (const wUid of winnerUids) {
        const prizeKey = `game_prize:${session.id}:${wUid}`;
        if (store.usedIdempotencyKeys[prizeKey]) continue;
        const wallet = getWallet(wUid);
        const before = wallet.balance;
        wallet.balance += payoutPerWinner;
        wallet.updatedAt = nowIso;
        const txId = `tx_gmp_${crypto.randomBytes(6).toString('hex')}`;
        store.walletTransactions.unshift({
          id: txId,
          uid: wUid,
          type: 'GAME_PRIZE',
          amount: payoutPerWinner,
          balanceBefore: before,
          balanceAfter: wallet.balance,
          idempotencyKey: prizeKey,
          referenceId: session.id,
          description: `Game victory prize (+${payoutPerWinner.toLocaleString()} coins) · ${session.gameType.replace(/_/g, ' ').toUpperCase()}`,
          createdAt: nowIso,
        });
        store.usedIdempotencyKeys[prizeKey] = { resultId: txId, createdAt: nowIso };
      }
    } else {
      // No verified winner (draw/abandoned) -> refund all players fairly
      for (const p of session.players) {
        refundPlayerGameEntry(session, p.uid, 'Match ended without a winner');
      }
      if (session.platformPoolContributionCoins > 0) {
        store.gameConfig.platformRewardPoolBalance += session.platformPoolContributionCoins;
      }
    }
  }
  session.payoutPerWinnerCoins = payoutPerWinner;

  const record: GameMatchRecord = {
    id: session.id,
    gameType: session.gameType,
    roomCode: session.roomCode,
    isPrivate: session.isPrivate,
    visibility: session.visibility,
    entryFeeCoins: session.entryFeeCoins,
    winningPrizeCoins: session.winningPrizeCoins,
    collectedPotCoins: session.collectedPotCoins,
    platformPoolContributionCoins: session.platformPoolContributionCoins,
    players: session.players.map((p) => ({
      uid: p.uid,
      rivoId: p.rivoId,
      username: p.username,
      avatarUrl: p.avatarUrl,
      score: p.score,
      isBot: false,
    })),
    winnerUid: session.winnerUid,
    winnerName: session.winnerName,
    winnerUids,
    payoutPerWinnerCoins: payoutPerWinner,
    status: 'FINISHED',
    createdAt: session.createdAt,
    finishedAt: session.finishedAt,
  };
  store.gameMatches.unshift(record);
  if (store.gameMatches.length > 250) {
    store.gameMatches = store.gameMatches.slice(0, 250);
  }
  persistStore();
}

function resolveHighestScoreWinners(players: GamePlayerSeat[]): string[] {
  if (players.length === 0) return [];
  const maxScore = Math.max(...players.map((p) => p.score));
  return players.filter((p) => p.score === maxScore).map((p) => p.uid);
}

export function processGameAction(
  session: LiveGameSession,
  actorUid: string,
  action: Record<string, unknown>
): LiveGameSession {
  if (session.status !== 'PLAYING') {
    throw new Error('Match is not currently active.');
  }
  const actorSeat = session.players.find((p) => p.uid === actorUid);
  if (!actorSeat) {
    throw new Error('You are not a participant in this match.');
  }

  // 1. CARROM (2 real players, zero bots)
  if (session.gameType === 'carrom' && session.carrom) {
    const activePlayer = session.players[session.carrom.turnIndex];
    if (activePlayer.uid !== actorUid) throw new Error('Not your turn.');
    const strikerX = Number(action.strikerX ?? 200);
    const angleRad = Number(action.angleRad ?? -Math.PI / 2);
    const power = Number(action.power ?? 14);
    if (!Number.isFinite(strikerX) || !Number.isFinite(angleRad) || !Number.isFinite(power)) {
      throw new Error('Invalid shot parameters.');
    }
    const combinedFrames: CarromFramePiece[][] = [];
    const result = simulateCarromShot(
      session.carrom,
      session.players,
      strikerX,
      angleRad,
      power,
      combinedFrames
    );
    session.carrom.shotId += 1;
    session.carrom.lastPocketedCount = result.pocketedCount;
    session.carrom.lastShotFrames = combinedFrames;
    if (result.finished) {
      finalizeMatch(session, result.winnerUid);
    }
    return session;
  }

  // 2. POOL (2 real players, zero bots)
  if (session.gameType === 'pool' && session.pool) {
    const activePlayer = session.players[session.pool.turnIndex];
    if (activePlayer.uid !== actorUid) throw new Error('Not your turn.');
    const angleRad = Number(action.angleRad ?? 0);
    const power = Number(action.power ?? 16);
    if (!Number.isFinite(angleRad) || !Number.isFinite(power)) {
      throw new Error('Invalid shot parameters.');
    }
    const cuePlacement =
      action.cueX !== undefined && action.cueY !== undefined
        ? { x: Number(action.cueX), y: Number(action.cueY) }
        : undefined;
    if (cuePlacement && (!Number.isFinite(cuePlacement.x) || !Number.isFinite(cuePlacement.y))) {
      throw new Error('Invalid cue ball placement.');
    }
    const combinedFrames: PoolFrameBall[][] = [];
    const result = simulatePoolShot(
      session.pool,
      session.players,
      angleRad,
      power,
      cuePlacement,
      combinedFrames
    );
    session.pool.shotId += 1;
    session.pool.lastPocketedCount = result.pocketedCount;
    session.pool.lastShotFrames = combinedFrames;
    if (result.finished) {
      finalizeMatch(session, result.winnerUid);
    }
    return session;
  }

  // 3. UNO (2–4 real players, zero bots)
  if (session.gameType === 'uno' && session.uno) {
    const uno = session.uno;
    if (action.moveType === 'CALL_UNO') {
      const callerHand = uno.hands[actorUid] || [];
      if (callerHand.length > 2 || callerHand.length === 0) {
        throw new Error('You can call UNO when you have 1 or 2 cards left.');
      }
      uno.unoCalledBy[actorUid] = true;
      uno.lastAction = `${actorSeat.username} shouted UNO!`;
      return session;
    }

    const activePlayer = session.players[uno.turnIndex];
    if (activePlayer.uid !== actorUid) throw new Error('Not your turn.');

    const hand = uno.hands[actorUid];
    const top = uno.discard[uno.discard.length - 1];
    const moveType = action.moveType === 'DRAW' ? 'DRAW' : 'PLAY';
    const chosenColor = (['red', 'blue', 'green', 'yellow'].includes(String(action.chosenColor))
      ? String(action.chosenColor)
      : 'blue') as Exclude<UnoColor, 'wild'>;

    if (moveType === 'DRAW') {
      const drawn = drawFromUnoDeck(uno, 1);
      hand.push(...drawn);
      if (hand.length > 2) uno.unoCalledBy[actorUid] = false;
      uno.lastAction = `${activePlayer.username} drew a card.`;
      uno.turnIndex = (uno.turnIndex + uno.direction + session.players.length) % session.players.length;
      return session;
    }

    const cardIdx = hand.findIndex((c) => c.id === String(action.cardId || ''));
    if (cardIdx < 0) throw new Error('Card not in your hand.');
    const card = hand[cardIdx];
    if (!isUnoCardPlayable(card, top, uno.activeColor)) {
      throw new Error('That card cannot be played on the current top card.');
    }

    hand.splice(cardIdx, 1);
    uno.discard.push(card);
    const nextColor = card.color === 'wild' ? chosenColor : card.color;
    uno.activeColor = nextColor;
    if (hand.length === 1) uno.unoCalledBy[actorUid] = true;

    if (hand.length === 0) {
      activePlayer.score += 100;
      uno.lastAction = `${activePlayer.username} played their final card and won UNO!`;
      finalizeMatch(session, actorUid);
      return session;
    }

    let step = 1;
    if (card.value === 'reverse') {
      if (session.players.length === 2) step = 2;
      else uno.direction = (uno.direction * -1) as 1 | -1;
      uno.lastAction = `${activePlayer.username} reversed direction (${nextColor.toUpperCase()}).`;
    } else if (card.value === 'skip') {
      step = 2;
      uno.lastAction = `${activePlayer.username} skipped the next player!`;
    } else if (card.value === '+2' || card.value === '+4') {
      const penalty = card.value === '+4' ? 4 : 2;
      const victimIdx = (uno.turnIndex + uno.direction + session.players.length) % session.players.length;
      const victim = session.players[victimIdx];
      uno.hands[victim.uid].push(...drawFromUnoDeck(uno, penalty));
      step = 2;
      uno.lastAction = `${activePlayer.username} played ${card.value} — ${victim.username} draws ${penalty}!`;
    } else {
      uno.lastAction = `${activePlayer.username} played ${nextColor.toUpperCase()} ${card.value.toUpperCase()}.`;
    }
    uno.turnIndex = (uno.turnIndex + uno.direction * step + session.players.length * 4) % session.players.length;
    return session;
  }

  // 4. WHO IS SPY (2–4 real players, zero bots)
  if (session.gameType === 'spy' && session.spy) {
    const spy = session.spy;
    if (spy.eliminatedUids.includes(actorUid)) throw new Error('Eliminated players cannot act.');
    if (action.type === 'CLUE' && spy.phase === 'CLUE') {
      const clueText = String(action.clue || '').trim().slice(0, 100);
      if (!clueText) throw new Error('Clue cannot be empty.');
      if (spy.clues.some((c) => c.round === spy.round && c.uid === actorUid)) {
        throw new Error('You already submitted a clue this round.');
      }
      spy.clues.push({ round: spy.round, uid: actorUid, username: actorSeat.username, clue: clueText });
      const alivePlayers = session.players.filter((p) => !spy.eliminatedUids.includes(p.uid));
      if (spy.clues.filter((c) => c.round === spy.round).length >= alivePlayers.length) {
        spy.phase = 'VOTE';
        spy.votes = {};
        spy.phaseStartedAt = new Date().toISOString();
        spy.phaseDurationSec = 45;
        spy.lastAnnouncement = `All Round ${spy.round} clues are in! Vote out the suspected Spy.`;
      }
      return session;
    }
    if (action.type === 'VOTE' && spy.phase === 'VOTE') {
      const targetUid = String(action.targetUid || '');
      const alivePlayers = session.players.filter((p) => !spy.eliminatedUids.includes(p.uid));
      if (!alivePlayers.some((p) => p.uid === targetUid) || targetUid === actorUid) {
        throw new Error('Select a valid active player to vote.');
      }
      spy.votes[actorUid] = targetUid;
      if (Object.keys(spy.votes).length >= alivePlayers.length) {
        const counts = new Map<string, number>();
        for (const t of Object.values(spy.votes)) counts.set(t, (counts.get(t) || 0) + 1);
        const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
        const eliminatedUid = sorted[0][0];
        const eliminatedPlayer = session.players.find((p) => p.uid === eliminatedUid)!;
        spy.eliminatedUids.push(eliminatedUid);
        spy.lastEliminated = { uid: eliminatedUid, username: eliminatedPlayer.username, wasSpy: eliminatedUid === spy.spyUid, round: spy.round };
        if (eliminatedUid === spy.spyUid) {
          const winners = session.players.filter((p) => p.uid !== spy.spyUid).map((p) => { p.score += 100; return p.uid; });
          spy.phase = 'FINISHED';
          spy.lastAnnouncement = `${eliminatedPlayer.username} was the SPY! Civilians win!`;
          finalizeMatch(session, winners);
          return session;
        }
        const remainingAlive = session.players.filter((p) => !spy.eliminatedUids.includes(p.uid));
        if (remainingAlive.length <= 2) {
          const spyPlayer = session.players.find((p) => p.uid === spy.spyUid)!;
          spyPlayer.score += 120;
          spy.phase = 'FINISHED';
          spy.lastAnnouncement = `${eliminatedPlayer.username} was a Civilian. Spy ${spyPlayer.username} wins!`;
          finalizeMatch(session, spy.spyUid);
          return session;
        }
        spy.round += 1;
        spy.phase = 'CLUE';
        spy.votes = {};
        spy.lastAnnouncement = `${eliminatedPlayer.username} was a Civilian! Round ${spy.round} begins.`;
      }
      return session;
    }
    throw new Error('Invalid Who Is Spy action.');
  }

  // 5. SPACE MAFIA (Featured Hero Game — 2–4 real players)
  if (session.gameType === 'space_mafia' && session.spaceMafia) {
    const sm = session.spaceMafia;
    if (sm.eliminatedUids.includes(actorUid)) throw new Error('Ejected crew members cannot perform actions.');
    const isImpostor = sm.impostorUid === actorUid;
    const type = String(action.type || '');

    if (type === 'CHAT') {
      const text = String(action.text || '').trim().slice(0, 140);
      if (!text) throw new Error('Message cannot be empty.');
      sm.meetingMessages.push({ uid: actorUid, username: actorSeat.username, text, createdAt: new Date().toISOString() });
      return session;
    }

    if (sm.phase === 'TASKS') {
      if (type === 'COMPLETE_TASK') {
        const stationId = String(action.stationId || '');
        if (!SPACE_STATIONS.some((s) => s.id === stationId)) throw new Error('Invalid station.');
        const done = sm.completedTasksByUid[actorUid] || [];
        if (done.includes(stationId)) throw new Error('You already calibrated this station.');
        done.push(stationId);
        sm.completedTasksByUid[actorUid] = done;
        if (!isImpostor) {
          actorSeat.score += 40;
          if (sm.sabotageActive && sm.sabotageStation === stationId) {
            sm.sabotageActive = false;
            sm.sabotageStation = null;
            actorSeat.score += 25;
            sm.lastAnnouncement = `${actorSeat.username} repaired the ${stationId.toUpperCase()} sabotage!`;
          } else {
            sm.lastAnnouncement = `${actorSeat.username} completed station ${stationId.toUpperCase()}.`;
          }
          // Check if all alive crewmates finished target tasks
          const aliveCrew = session.players.filter((p) => p.uid !== sm.impostorUid && !sm.eliminatedUids.includes(p.uid));
          const allDone = aliveCrew.length > 0 && aliveCrew.every((c) => (sm.completedTasksByUid[c.uid] || []).length >= sm.tasksTargetPerCrew);
          if (allDone) {
            sm.phase = 'FINISHED';
            sm.winnerTeam = 'CREWMATES';
            sm.lastAnnouncement = 'All ship systems restored! Crewmates win Space Mafia!';
            finalizeMatch(session, aliveCrew.map((c) => c.uid));
          }
        } else {
          sm.lastAnnouncement = `${actorSeat.username} inspected station ${stationId.toUpperCase()}...`;
        }
        return session;
      }
      if (type === 'SABOTAGE') {
        if (!isImpostor) throw new Error('Only the Impostor can trigger sabotage.');
        const stationId = String(action.stationId || 'reactor');
        sm.sabotageActive = true;
        sm.sabotageStation = stationId;
        actorSeat.score += 35;
        sm.lastAnnouncement = `ALERT! ${stationId.toUpperCase()} system sabotaged! Emergency meeting available.`;
        // If impostor sabotages twice cleanly or triggers critical failure in 2-player duel after 2 sabotages
        if ((sm.completedTasksByUid[actorUid]?.length || 0) >= 2) {
          sm.phase = 'FINISHED';
          sm.winnerTeam = 'IMPOSTOR';
          actorSeat.score += 100;
          sm.lastAnnouncement = 'Critical ship meltdown! The Impostor seized control of the station!';
          finalizeMatch(session, sm.impostorUid);
        } else {
          sm.completedTasksByUid[actorUid] = [...(sm.completedTasksByUid[actorUid] || []), `sab_${Date.now()}`];
        }
        return session;
      }
      if (type === 'EMERGENCY_MEETING') {
        sm.phase = 'MEETING';
        sm.votes = {};
        sm.lastAnnouncement = `${actorSeat.username} called an Emergency Meeting! Discuss and vote out the Impostor.`;
        return session;
      }
    }

    if (sm.phase === 'MEETING' && type === 'VOTE') {
      const targetUid = String(action.targetUid || 'SKIP');
      const alive = session.players.filter((p) => !sm.eliminatedUids.includes(p.uid));
      if (targetUid !== 'SKIP' && !alive.some((p) => p.uid === targetUid)) {
        throw new Error('Select a valid crew member or Skip.');
      }
      sm.votes[actorUid] = targetUid;
      if (Object.keys(sm.votes).length >= alive.length) {
        const tally = new Map<string, number>();
        for (const v of Object.values(sm.votes)) tally.set(v, (tally.get(v) || 0) + 1);
        const sorted = Array.from(tally.entries()).sort((a, b) => b[1] - a[1]);
        const topChoice = sorted[0]?.[0] || 'SKIP';
        const isTie = sorted.length > 1 && sorted[0][1] === sorted[1][1];
        if (topChoice === 'SKIP' || isTie) {
          sm.round += 1;
          sm.phase = 'TASKS';
          sm.votes = {};
          sm.lastAnnouncement = 'No one was ejected (vote skipped/tied). Back to station tasks!';
          return session;
        }
        sm.eliminatedUids.push(topChoice);
        const ejected = session.players.find((p) => p.uid === topChoice)!;
        if (topChoice === sm.impostorUid) {
          sm.phase = 'FINISHED';
          sm.winnerTeam = 'CREWMATES';
          const crewWinners = session.players.filter((p) => p.uid !== sm.impostorUid).map((p) => { p.score += 100; return p.uid; });
          sm.lastAnnouncement = `${ejected.username} WAS THE IMPOSTOR! Crewmates win!`;
          finalizeMatch(session, crewWinners);
          return session;
        }
        const remainingCrew = session.players.filter((p) => p.uid !== sm.impostorUid && !sm.eliminatedUids.includes(p.uid));
        if (remainingCrew.length <= 1) {
          const imp = session.players.find((p) => p.uid === sm.impostorUid)!;
          imp.score += 120;
          sm.phase = 'FINISHED';
          sm.winnerTeam = 'IMPOSTOR';
          sm.lastAnnouncement = `${ejected.username} was innocent! Impostor ${imp.username} wins!`;
          finalizeMatch(session, sm.impostorUid);
          return session;
        }
        sm.round += 1;
        sm.phase = 'TASKS';
        sm.votes = {};
        sm.lastAnnouncement = `${ejected.username} was NOT the Impostor. Round ${sm.round} begins!`;
      }
      return session;
    }

    throw new Error('Invalid Space Mafia action for the current phase.');
  }

  // 6. TREASURE RUSH (5x5 Hidden Grid — 2–4 real players)
  if (session.gameType === 'treasure_rush' && session.treasureRush) {
    const tr = session.treasureRush;
    const type = String(action.type || 'DIG');
    if (type === 'RADAR_SCAN') {
      if (tr.radarUsedByUid[actorUid]) throw new Error('You already used your Sonar Radar.');
      const row = Math.max(0, Math.min(4, Math.floor(Number(action.row ?? 0))));
      const rowTiles = tr.tiles.slice(row * 5, row * 5 + 5).filter((t) => !t.revealedByUid);
      const treasureCount = rowTiles.filter((t) => t.kind === 'DIAMOND' || t.kind === 'GOLD').length;
      const trapCount = rowTiles.filter((t) => t.kind === 'TRAP').length;
      tr.radarUsedByUid[actorUid] = true;
      tr.radarHintsByUid[actorUid] = `Row ${row + 1}: ${treasureCount} high-value chest(s), ${trapCount} trap(s).`;
      return session;
    }

    const activePlayer = session.players[tr.turnIndex];
    if (activePlayer.uid !== actorUid) throw new Error('Wait for your turn to dig.');
    const tileIndex = Math.floor(Number(action.tileIndex));
    if (!Number.isInteger(tileIndex) || tileIndex < 0 || tileIndex >= tr.tiles.length) {
      throw new Error('Select a valid grid tile.');
    }
    const tile = tr.tiles[tileIndex];
    if (tile.revealedByUid) throw new Error('That tile has already been dug.');

    tile.revealedByUid = actorUid;
    tile.revealedByName = actorSeat.username;
    actorSeat.score = Math.max(0, actorSeat.score + tile.points);
    tr.turnsRemaining -= 1;

    const label =
      tile.kind === 'DIAMOND' ? 'Diamond Relic (+50)'
      : tile.kind === 'GOLD' ? 'Gold Chest (+30)'
      : tile.kind === 'GEM' ? 'Sapphire Gem (+15)'
      : tile.kind === 'COIN' ? 'Ancient Coins (+10)'
      : 'Cursed Trap (-15)';

    if (tr.turnsRemaining <= 0 || tr.tiles.every((t) => t.revealedByUid)) {
      const winners = resolveHighestScoreWinners(session.players);
      tr.lastAnnouncement = `${actorSeat.username} uncovered ${label}! Expedition complete!`;
      finalizeMatch(session, winners);
      return session;
    }

    tr.turnIndex = (tr.turnIndex + 1) % session.players.length;
    const nextP = session.players[tr.turnIndex];
    tr.lastAnnouncement = `${actorSeat.username} found ${label}! ${nextP.username}'s turn.`;
    return session;
  }

  // 7. BATTLE QUIZ (6-Round Trivia — 2–4 real players)
  if (session.gameType === 'battle_quiz' && session.battleQuiz) {
    const bq = session.battleQuiz;
    const q = bq.questions[bq.round - 1];
    if (!q) throw new Error('Quiz already finished.');
    if (bq.answersThisRound[actorUid]) throw new Error('You already answered this question.');

    const optionIndex = Math.floor(Number(action.optionIndex));
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= q.options.length) {
      throw new Error('Choose a valid answer option.');
    }
    const isCorrect = optionIndex === q.correctIndex;
    const elapsedSec = Math.max(0, (Date.now() - bq.roundStartedAt) / 1000);
    const speedBonus = isCorrect ? Math.max(0, Math.round(50 - elapsedSec * 3)) : 0;
    const pointsAwarded = isCorrect ? 100 + speedBonus : 0;
    actorSeat.score += pointsAwarded;
    bq.answersThisRound[actorUid] = { optionIndex, isCorrect, pointsAwarded };

    const connected = session.players.filter((p) => p.isConnected);
    if (connected.every((p) => Boolean(bq.answersThisRound[p.uid]))) {
      if (bq.round >= bq.totalRounds) {
        const winners = resolveHighestScoreWinners(session.players);
        bq.lastAnnouncement = `Final answer: "${q.options[q.correctIndex]}". Quiz Championship complete!`;
        finalizeMatch(session, winners);
        return session;
      }
      bq.round += 1;
      bq.answersThisRound = {};
      bq.roundStartedAt = Date.now();
      bq.lastAnnouncement = `Correct answer was "${q.options[q.correctIndex]}". Round ${bq.round}/${bq.totalRounds} begins!`;
    } else {
      bq.lastAnnouncement = `${actorSeat.username} locked in their answer! Waiting for remaining players...`;
    }
    return session;
  }

  // 8. LUCKY CATCH (5-Round Fishing — 2–4 real players)
  if (session.gameType === 'lucky_catch' && session.luckyCatch) {
    const lc = session.luckyCatch;
    if (lc.castsThisRound[actorUid]) throw new Error('You already cast your line this round.');
    const value = Math.max(0, Math.min(100, Number(action.value ?? 50)));
    const dist = Math.abs(value - lc.targetCenter);
    let points = 0;
    let catchLabel = 'Missed Splash';
    if (dist <= lc.zoneWidth * 0.45) {
      points = lc.fishMaxPoints;
      catchLabel = `PERFECT ${lc.fishName}!`;
    } else if (dist <= lc.zoneWidth) {
      points = Math.round(lc.fishMaxPoints * 0.7);
      catchLabel = `Great ${lc.fishName}`;
    } else if (dist <= lc.zoneWidth * 1.8) {
      points = Math.round(lc.fishMaxPoints * 0.35);
      catchLabel = 'Silver Minnow';
    }
    actorSeat.score += points;
    lc.castsThisRound[actorUid] = { value: Math.round(value), catchLabel, points };

    const connected = session.players.filter((p) => p.isConnected);
    if (connected.every((p) => Boolean(lc.castsThisRound[p.uid]))) {
      if (lc.round >= lc.totalRounds) {
        const winners = resolveHighestScoreWinners(session.players);
        lc.lastAnnouncement = 'All 5 casts complete! Tournament winner crowned!';
        finalizeMatch(session, winners);
        return session;
      }
      session.luckyCatch = createLuckyCatchRound(lc.round + 1);
      session.luckyCatch.lastAnnouncement = `${actorSeat.username} caught ${catchLabel} (+${points})! Round ${session.luckyCatch.round}/${session.luckyCatch.totalRounds} live!`;
    } else {
      lc.lastAnnouncement = `${actorSeat.username} caught ${catchLabel} (+${points} pts)!`;
    }
    return session;
  }

  // 9. WORD ROYALE (6-Round Live Scramble — 2–4 real players)
  if (session.gameType === 'word_royale' && session.wordRoyale) {
    const wr = session.wordRoyale;
    const current = wr.words[wr.round - 1];
    if (!current) throw new Error('Word Royale already finished.');

    if (action.type === 'SKIP_ROUND') {
      if (wr.round >= wr.totalRounds) {
        finalizeMatch(session, resolveHighestScoreWinners(session.players));
        return session;
      }
      const prevWord = current.word;
      wr.round += 1;
      wr.solvedOrderThisRound = [];
      wr.lastAnnouncement = `Word was ${prevWord}. Round ${wr.round}/${wr.totalRounds} begins!`;
      return session;
    }

    if (wr.solvedOrderThisRound.some((s) => s.uid === actorUid)) {
      throw new Error('You already solved this round!');
    }
    const guess = String(action.guess || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
    if (!guess) throw new Error('Type a word guess.');
    if (guess !== current.word) {
      throw new Error('Not quite! Try unscrambling the letters again.');
    }

    const rankPts = [120, 85, 60, 40][wr.solvedOrderThisRound.length] ?? 30;
    actorSeat.score += rankPts;
    wr.solvedOrderThisRound.push({ uid: actorUid, username: actorSeat.username, points: rankPts });

    const connected = session.players.filter((p) => p.isConnected);
    if (wr.solvedOrderThisRound.length >= connected.length) {
      if (wr.round >= wr.totalRounds) {
        wr.lastAnnouncement = `${actorSeat.username} solved "${current.word}" (+${rankPts})! Final scores tallied!`;
        finalizeMatch(session, resolveHighestScoreWinners(session.players));
        return session;
      }
      const solvedWord = current.word;
      wr.round += 1;
      wr.solvedOrderThisRound = [];
      wr.lastAnnouncement = `Everyone solved "${solvedWord}"! Round ${wr.round}/${wr.totalRounds} live!`;
    } else {
      wr.lastAnnouncement = `${actorSeat.username} cracked the word (+${rankPts} pts)!`;
    }
    return session;
  }

  // 10. MYSTERY ESCAPE (Vault Code-Breaker Race — 2–4 real players)
  if (session.gameType === 'mystery_escape' && session.mysteryEscape) {
    const me = session.mysteryEscape;
    const myGuesses = me.guessesByUid[actorUid] || [];
    if (myGuesses.length >= me.maxAttempts) {
      throw new Error('No vault attempts remaining.');
    }
    const code = String(action.code || '').trim();
    if (!/^[1-6]{4}$/.test(code) || new Set(code.split('')).size !== 4) {
      throw new Error('Enter 4 unique digits using numbers 1 to 6.');
    }

    let exact = 0;
    let misplaced = 0;
    for (let i = 0; i < 4; i++) {
      if (code[i] === me.secretCode[i]) exact += 1;
      else if (me.secretCode.includes(code[i])) misplaced += 1;
    }
    myGuesses.push({ code, exact, misplaced });
    me.guessesByUid[actorUid] = myGuesses;

    const attemptScore = exact * 30 + misplaced * 10;
    me.bestScoreByUid[actorUid] = Math.max(me.bestScoreByUid[actorUid] || 0, attemptScore);
    actorSeat.score = me.bestScoreByUid[actorUid];

    if (exact === 4) {
      actorSeat.score = 250 + (me.maxAttempts - myGuesses.length) * 20;
      me.lastAnnouncement = `${actorSeat.username} CRACKED THE VAULT (${me.secretCode}) and escaped!`;
      finalizeMatch(session, actorUid);
      return session;
    }

    me.lastAnnouncement = `${actorSeat.username} tested a vault sequence (${exact} exact, ${misplaced} misplaced).`;
    const allOut = session.players.every((p) => (me.guessesByUid[p.uid]?.length || 0) >= me.maxAttempts);
    if (allOut) {
      me.lastAnnouncement = `Vault locked! Code was ${me.secretCode}. Closest code-breaker wins!`;
      finalizeMatch(session, resolveHighestScoreWinners(session.players));
    }
    return session;
  }

  throw new Error('Unsupported game state.');
}

