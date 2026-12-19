import { CHESS_TIME_CONTROLS } from '../src/config/gamesConfig.ts';

export type ChessColor = 'w' | 'b';
export type ChessPieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type ChessPieceChar =
  | 'P' | 'N' | 'B' | 'R' | 'Q' | 'K'
  | 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export type ChessGameStatus =
  | 'ACTIVE'
  | 'CHECKMATE'
  | 'STALEMATE'
  | 'RESIGNED'
  | 'TIMEOUT'
  | 'DRAW_AGREED'
  | 'DRAW_REPETITION'
  | 'DRAW_50_MOVE'
  | 'DRAW_INSUFFICIENT';

export interface ChessMoveRecord {
  ply: number;
  color: ChessColor;
  san: string;
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
  captured?: ChessPieceChar | null;
}

export interface ChessCastlingRights {
  wK: boolean;
  wQ: boolean;
  bK: boolean;
  bQ: boolean;
}

export interface ChessUndoSnapshot {
  board: (ChessPieceChar | null)[][];
  turn: ChessColor;
  castling: ChessCastlingRights;
  enPassantSquare: string | null;
  halfmoveClock: number;
  fullmoveNumber: number;
  capturedByWhite: ChessPieceChar[];
  capturedByBlack: ChessPieceChar[];
  historyLen: number;
  lastMove: { from: string; to: string; san: string; seq: number } | null;
}

export interface ChessEngineState {
  board: (ChessPieceChar | null)[][];
  turn: ChessColor;
  whiteUid: string;
  blackUid: string;
  castling: ChessCastlingRights;
  enPassantSquare: string | null;
  halfmoveClock: number;
  fullmoveNumber: number;
  positionCounts: Record<string, number>;
  legalMoves: Record<string, string[]>;
  inCheck: boolean;
  clocksMs: { w: number; b: number };
  incrementMs: number;
  timeControlId: string;
  lastTurnStartedAtMs: number;
  history: ChessMoveRecord[];
  capturedByWhite: ChessPieceChar[];
  capturedByBlack: ChessPieceChar[];
  materialAdvantageWhite: number;
  drawOfferFromUid: string | null;
  undoRequestFromUid: string | null;
  allowUndo: boolean;
  undoStack: ChessUndoSnapshot[];
  status: ChessGameStatus;
  winnerColor: ChessColor | 'DRAW' | null;
  endReason: string | null;
  lastMove: { from: string; to: string; san: string; seq: number } | null;
  boardTheme: string;
}

const PIECE_VALUES: Record<ChessPieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

function isUpperCasePiece(p: ChessPieceChar): boolean {
  return p === p.toUpperCase();
}

export function pieceColor(p: ChessPieceChar | null): ChessColor | null {
  if (!p) return null;
  return isUpperCasePiece(p) ? 'w' : 'b';
}

export function pieceType(p: ChessPieceChar): ChessPieceType {
  return p.toLowerCase() as ChessPieceType;
}

export function parseSquare(sq: string): { r: number; c: number } | null {
  if (typeof sq !== 'string' || sq.length !== 2) return null;
  const c = sq.charCodeAt(0) - 97; // 'a' = 97 -> 0
  const rank = Number(sq[1]);
  if (c < 0 || c > 7 || !Number.isInteger(rank) || rank < 1 || rank > 8) return null;
  return { r: 8 - rank, c };
}

export function formatSquare(r: number, c: number): string {
  return `${String.fromCharCode(97 + c)}${8 - r}`;
}

function cloneBoard(board: (ChessPieceChar | null)[][]): (ChessPieceChar | null)[][] {
  return board.map((row) => [...row]);
}

export function buildInitialChessBoard(): (ChessPieceChar | null)[][] {
  return [
    ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'],
    ['p', 'p', 'p', 'p', 'p', 'p', 'p', 'p'],
    [null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null],
    ['P', 'P', 'P', 'P', 'P', 'P', 'P', 'P'],
    ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'],
  ];
}

function computePositionKey(
  board: (ChessPieceChar | null)[][],
  turn: ChessColor,
  castling: ChessCastlingRights,
  enPassantSquare: string | null
): string {
  const rows = board.map((r) => r.map((c) => c || '.').join('')).join('/');
  const cr = `${castling.wK ? 'K' : ''}${castling.wQ ? 'Q' : ''}${castling.bK ? 'k' : ''}${castling.bQ ? 'q' : ''}` || '-';
  return `${rows} ${turn} ${cr} ${enPassantSquare || '-'}`;
}

export function findKingSquare(board: (ChessPieceChar | null)[][], color: ChessColor): { r: number; c: number } | null {
  const target: ChessPieceChar = color === 'w' ? 'K' : 'k';
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (board[r][c] === target) return { r, c };
    }
  }
  return null;
}

export function isSquareAttacked(
  board: (ChessPieceChar | null)[][],
  targetR: number,
  targetC: number,
  byColor: ChessColor
): boolean {
  // 1. Pawns
  const pawnDir = byColor === 'w' ? 1 : -1; // white pawns attack upward (from targetR + 1 to targetR)
  const pawnChar: ChessPieceChar = byColor === 'w' ? 'P' : 'p';
  const pr = targetR + pawnDir;
  if (pr >= 0 && pr < 8) {
    if (targetC - 1 >= 0 && board[pr][targetC - 1] === pawnChar) return true;
    if (targetC + 1 < 8 && board[pr][targetC + 1] === pawnChar) return true;
  }

  // 2. Knights
  const knightChar: ChessPieceChar = byColor === 'w' ? 'N' : 'n';
  const knightOffsets = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
  ];
  for (const [dr, dc] of knightOffsets) {
    const nr = targetR + dr;
    const nc = targetC + dc;
    if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && board[nr][nc] === knightChar) {
      return true;
    }
  }

  // 3. King adjacency
  const kingChar: ChessPieceChar = byColor === 'w' ? 'K' : 'k';
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = targetR + dr;
      const nc = targetC + dc;
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && board[nr][nc] === kingChar) {
        return true;
      }
    }
  }

  // 4. Orthogonal sliders (Rook / Queen)
  const rookChar: ChessPieceChar = byColor === 'w' ? 'R' : 'r';
  const queenChar: ChessPieceChar = byColor === 'w' ? 'Q' : 'q';
  const orthoDirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (const [dr, dc] of orthoDirs) {
    let nr = targetR + dr;
    let nc = targetC + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr][nc];
      if (p) {
        if (p === rookChar || p === queenChar) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  // 5. Diagonal sliders (Bishop / Queen)
  const bishopChar: ChessPieceChar = byColor === 'w' ? 'B' : 'b';
  const diagDirs = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  for (const [dr, dc] of diagDirs) {
    let nr = targetR + dr;
    let nc = targetC + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr][nc];
      if (p) {
        if (p === bishopChar || p === queenChar) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  return false;
}

export function isKingInCheck(board: (ChessPieceChar | null)[][], color: ChessColor): boolean {
  const k = findKingSquare(board, color);
  if (!k) return false;
  return isSquareAttacked(board, k.r, k.c, color === 'w' ? 'b' : 'w');
}

interface InternalMove {
  fromR: number;
  fromC: number;
  toR: number;
  toC: number;
  isCastleKing?: boolean;
  isCastleQueen?: boolean;
  isEnPassant?: boolean;
}

function generatePseudoMovesForSquare(
  board: (ChessPieceChar | null)[][],
  r: number,
  c: number,
  castling: ChessCastlingRights,
  enPassantSquare: string | null
): InternalMove[] {
  const piece = board[r][c];
  if (!piece) return [];
  const color = pieceColor(piece)!;
  const enemy: ChessColor = color === 'w' ? 'b' : 'w';
  const type = pieceType(piece);
  const moves: InternalMove[] = [];

  if (type === 'p') {
    const dir = color === 'w' ? -1 : 1;
    const startRank = color === 'w' ? 6 : 1;
    const r1 = r + dir;
    if (r1 >= 0 && r1 < 8 && !board[r1][c]) {
      moves.push({ fromR: r, fromC: c, toR: r1, toC: c });
      const r2 = r + dir * 2;
      if (r === startRank && !board[r2][c]) {
        moves.push({ fromR: r, fromC: c, toR: r2, toC: c });
      }
    }
    for (const dc of [-1, 1]) {
      const nc = c + dc;
      if (r1 >= 0 && r1 < 8 && nc >= 0 && nc < 8) {
        const target = board[r1][nc];
        if (target && pieceColor(target) === enemy) {
          moves.push({ fromR: r, fromC: c, toR: r1, toC: nc });
        } else if (!target && enPassantSquare && formatSquare(r1, nc) === enPassantSquare) {
          moves.push({ fromR: r, fromC: c, toR: r1, toC: nc, isEnPassant: true });
        }
      }
    }
    return moves;
  }

  if (type === 'n') {
    const knightOffsets = [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ];
    for (const [dr, dc] of knightOffsets) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        if (pieceColor(board[nr][nc]) !== color) {
          moves.push({ fromR: r, fromC: c, toR: nr, toC: nc });
        }
      }
    }
    return moves;
  }

  if (type === 'b' || type === 'r' || type === 'q') {
    const dirs: number[][] = [];
    if (type === 'b' || type === 'q') dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
    if (type === 'r' || type === 'q') dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
    for (const [dr, dc] of dirs) {
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const target = board[nr][nc];
        if (!target) {
          moves.push({ fromR: r, fromC: c, toR: nr, toC: nc });
        } else {
          if (pieceColor(target) === enemy) {
            moves.push({ fromR: r, fromC: c, toR: nr, toC: nc });
          }
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
    return moves;
  }

  if (type === 'k') {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && pieceColor(board[nr][nc]) !== color) {
          moves.push({ fromR: r, fromC: c, toR: nr, toC: nc });
        }
      }
    }
    // Castling
    const homeRow = color === 'w' ? 7 : 0;
    const expectedRook: ChessPieceChar = color === 'w' ? 'R' : 'r';
    if (r === homeRow && c === 4 && !isSquareAttacked(board, homeRow, 4, enemy)) {
      const canK = color === 'w' ? castling.wK : castling.bK;
      if (
        canK &&
        board[homeRow][7] === expectedRook &&
        !board[homeRow][5] &&
        !board[homeRow][6] &&
        !isSquareAttacked(board, homeRow, 5, enemy) &&
        !isSquareAttacked(board, homeRow, 6, enemy)
      ) {
        moves.push({ fromR: r, fromC: c, toR: homeRow, toC: 6, isCastleKing: true });
      }
      const canQ = color === 'w' ? castling.wQ : castling.bQ;
      if (
        canQ &&
        board[homeRow][0] === expectedRook &&
        !board[homeRow][1] &&
        !board[homeRow][2] &&
        !board[homeRow][3] &&
        !isSquareAttacked(board, homeRow, 3, enemy) &&
        !isSquareAttacked(board, homeRow, 2, enemy)
      ) {
        moves.push({ fromR: r, fromC: c, toR: homeRow, toC: 2, isCastleQueen: true });
      }
    }
  }
  return moves;
}

function applyInternalMove(
  board: (ChessPieceChar | null)[][],
  mv: InternalMove,
  promotion?: 'q' | 'r' | 'b' | 'n'
): { nextBoard: (ChessPieceChar | null)[][]; capturedPiece: ChessPieceChar | null } {
  const nextBoard = cloneBoard(board);
  const moving = nextBoard[mv.fromR][mv.fromC]!;
  const color = pieceColor(moving)!;
  let capturedPiece = nextBoard[mv.toR][mv.toC];

  nextBoard[mv.fromR][mv.fromC] = null;
  if (mv.isEnPassant) {
    const capR = color === 'w' ? mv.toR + 1 : mv.toR - 1;
    capturedPiece = nextBoard[capR][mv.toC];
    nextBoard[capR][mv.toC] = null;
  }

  let placedPiece = moving;
  if (pieceType(moving) === 'p' && (mv.toR === 0 || mv.toR === 7)) {
    const prom = promotion && ['q', 'r', 'b', 'n'].includes(promotion) ? promotion : 'q';
    placedPiece = (color === 'w' ? prom.toUpperCase() : prom) as ChessPieceChar;
  }
  nextBoard[mv.toR][mv.toC] = placedPiece;

  if (mv.isCastleKing) {
    nextBoard[mv.toR][5] = nextBoard[mv.toR][7];
    nextBoard[mv.toR][7] = null;
  } else if (mv.isCastleQueen) {
    nextBoard[mv.toR][3] = nextBoard[mv.toR][0];
    nextBoard[mv.toR][0] = null;
  }

  return { nextBoard, capturedPiece };
}

export function computeAllLegalMoves(
  board: (ChessPieceChar | null)[][],
  color: ChessColor,
  castling: ChessCastlingRights,
  enPassantSquare: string | null
): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || pieceColor(p) !== color) continue;
      const pseudo = generatePseudoMovesForSquare(board, r, c, castling, enPassantSquare);
      const legalTargets: string[] = [];
      for (const mv of pseudo) {
        const { nextBoard } = applyInternalMove(board, mv);
        if (!isKingInCheck(nextBoard, color)) {
          legalTargets.push(formatSquare(mv.toR, mv.toC));
        }
      }
      if (legalTargets.length > 0) {
        map[formatSquare(r, c)] = legalTargets;
      }
    }
  }
  return map;
}

export function isInsufficientMaterial(board: (ChessPieceChar | null)[][]): boolean {
  const minors: { type: ChessPieceType; color: ChessColor; sqColor: number }[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      const t = pieceType(p);
      if (t === 'k') continue;
      if (t === 'p' || t === 'r' || t === 'q') return false;
      minors.push({ type: t, color: pieceColor(p)!, sqColor: (r + c) % 2 });
    }
  }
  if (minors.length === 0) return true; // K vs K
  if (minors.length === 1) return true; // K+B vs K or K+N vs K
  if (
    minors.length === 2 &&
    minors[0].type === 'b' &&
    minors[1].type === 'b' &&
    minors[0].color !== minors[1].color &&
    minors[0].sqColor === minors[1].sqColor
  ) {
    return true; // Same-colored bishops only
  }
  return false;
}

function computeMaterialAdvantageWhite(board: (ChessPieceChar | null)[][]): number {
  let sum = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      const val = PIECE_VALUES[pieceType(p)];
      sum += pieceColor(p) === 'w' ? val : -val;
    }
  }
  return sum;
}

function buildSanNotation(
  boardBefore: (ChessPieceChar | null)[][],
  castling: ChessCastlingRights,
  enPassantSquare: string | null,
  mv: InternalMove,
  movingPiece: ChessPieceChar,
  capturedPiece: ChessPieceChar | null,
  promotion: 'q' | 'r' | 'b' | 'n' | undefined,
  opponentInCheck: boolean,
  opponentNoMoves: boolean
): string {
  const fromSq = formatSquare(mv.fromR, mv.fromC);
  const toSq = formatSquare(mv.toR, mv.toC);
  let san = '';
  const pType = pieceType(movingPiece);
  const color = pieceColor(movingPiece)!;

  if (mv.isCastleKing) {
    san = 'O-O';
  } else if (mv.isCastleQueen) {
    san = 'O-O-O';
  } else if (pType === 'p') {
    if (capturedPiece) {
      san = `${fromSq[0]}x${toSq}`;
    } else {
      san = toSq;
    }
    if (mv.toR === 0 || mv.toR === 7) {
      san += `=${(promotion || 'q').toUpperCase()}`;
    }
  } else {
    const letter = pType.toUpperCase();
    // Disambiguation among identical friendly pieces that can legally reach (toR, toC)
    let sameFile = false;
    let sameRank = false;
    let otherExists = false;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (r === mv.fromR && c === mv.fromC) continue;
        if (boardBefore[r][c] !== movingPiece) continue;
        const candMoves = generatePseudoMovesForSquare(boardBefore, r, c, castling, enPassantSquare);
        const hitsTarget = candMoves.some((cm) => {
          if (cm.toR !== mv.toR || cm.toC !== mv.toC) return false;
          const { nextBoard } = applyInternalMove(boardBefore, cm);
          return !isKingInCheck(nextBoard, color);
        });
        if (hitsTarget) {
          otherExists = true;
          if (c === mv.fromC) sameFile = true;
          if (r === mv.fromR) sameRank = true;
        }
      }
    }
    let disambig = '';
    if (otherExists) {
      if (!sameFile) disambig = fromSq[0];
      else if (!sameRank) disambig = fromSq[1];
      else disambig = fromSq;
    }
    san = `${letter}${disambig}${capturedPiece ? 'x' : ''}${toSq}`;
  }

  if (opponentInCheck) {
    san += opponentNoMoves ? '#' : '+';
  }
  return san;
}

export function createChessState(params: {
  whiteUid: string;
  blackUid: string;
  timeControlId?: string;
  allowUndo?: boolean;
  boardTheme?: string;
}): ChessEngineState {
  const tc =
    CHESS_TIME_CONTROLS.find((t) => t.id === params.timeControlId) ||
    CHESS_TIME_CONTROLS.find((t) => t.id === 'BLITZ_5M')!;
  const board = buildInitialChessBoard();
  const castling: ChessCastlingRights = { wK: true, wQ: true, bK: true, bQ: true };
  const initialKey = computePositionKey(board, 'w', castling, null);
  const legalMoves = computeAllLegalMoves(board, 'w', castling, null);

  return {
    board,
    turn: 'w',
    whiteUid: params.whiteUid,
    blackUid: params.blackUid,
    castling,
    enPassantSquare: null,
    halfmoveClock: 0,
    fullmoveNumber: 1,
    positionCounts: { [initialKey]: 1 },
    legalMoves,
    inCheck: false,
    clocksMs: { w: tc.initialSec * 1000, b: tc.initialSec * 1000 },
    incrementMs: tc.incrementSec * 1000,
    timeControlId: tc.id,
    lastTurnStartedAtMs: Date.now(),
    history: [],
    capturedByWhite: [],
    capturedByBlack: [],
    materialAdvantageWhite: 0,
    drawOfferFromUid: null,
    undoRequestFromUid: null,
    allowUndo: Boolean(params.allowUndo),
    undoStack: [],
    status: 'ACTIVE',
    winnerColor: null,
    endReason: null,
    lastMove: null,
    boardTheme: params.boardTheme || 'classic_emerald',
  };
}

export function syncChessClockTick(state: ChessEngineState, nowMs = Date.now()): { timedOutColor: ChessColor | null } {
  if (state.status !== 'ACTIVE') return { timedOutColor: null };
  // Clock begins running cleanly once White makes their first move or immediately in Blitz — wait until ply >= 1 OR let turn timer run after 1st move so nobody flags on load
  if (state.history.length === 0) {
    state.lastTurnStartedAtMs = nowMs;
    return { timedOutColor: null };
  }
  const elapsed = Math.max(0, nowMs - state.lastTurnStartedAtMs);
  if (elapsed >= state.clocksMs[state.turn]) {
    state.clocksMs[state.turn] = 0;
    const winner: ChessColor = state.turn === 'w' ? 'b' : 'w';
    state.status = 'TIMEOUT';
    state.winnerColor = winner;
    state.endReason = `${state.turn === 'w' ? 'White' : 'Black'} ran out of time`;
    state.legalMoves = {};
    return { timedOutColor: state.turn };
  }
  return { timedOutColor: null };
}

export function getLiveChessRemainingClocks(state: ChessEngineState, nowMs = Date.now()): { w: number; b: number } {
  if (state.status !== 'ACTIVE' || state.history.length === 0) {
    return { ...state.clocksMs };
  }
  const elapsed = Math.max(0, nowMs - state.lastTurnStartedAtMs);
  return {
    w: state.turn === 'w' ? Math.max(0, state.clocksMs.w - elapsed) : state.clocksMs.w,
    b: state.turn === 'b' ? Math.max(0, state.clocksMs.b - elapsed) : state.clocksMs.b,
  };
}

export function executeChessMove(
  state: ChessEngineState,
  actorUid: string,
  fromSq: string,
  toSq: string,
  promotion?: 'q' | 'r' | 'b' | 'n'
): { san: string; finished: boolean } {
  if (state.status !== 'ACTIVE') {
    throw new Error('This Chess Duel match has already ended.');
  }
  const expectedUid = state.turn === 'w' ? state.whiteUid : state.blackUid;
  if (actorUid !== expectedUid) {
    throw new Error(`It is ${state.turn === 'w' ? 'White' : 'Black'}'s turn to move.`);
  }

  const nowMs = Date.now();
  const clockCheck = syncChessClockTick(state, nowMs);
  if (clockCheck.timedOutColor) {
    return { san: '', finished: true };
  }

  const from = parseSquare(fromSq.toLowerCase());
  const to = parseSquare(toSq.toLowerCase());
  if (!from || !to) {
    throw new Error('Invalid board coordinates.');
  }

  const allowedTargets = state.legalMoves[fromSq.toLowerCase()] || [];
  if (!allowedTargets.includes(toSq.toLowerCase())) {
    throw new Error(`Illegal chess move (${fromSq} → ${toSq}).`);
  }

  const pseudo = generatePseudoMovesForSquare(
    state.board,
    from.r,
    from.c,
    state.castling,
    state.enPassantSquare
  );
  const mv = pseudo.find((m) => m.toR === to.r && m.toC === to.c);
  if (!mv) {
    throw new Error(`Illegal chess move (${fromSq} → ${toSq}).`);
  }

  const movingPiece = state.board[from.r][from.c]!;
  const moverColor = state.turn;

  // Save snapshot for Undo support
  if (state.allowUndo) {
    state.undoStack.push({
      board: cloneBoard(state.board),
      turn: state.turn,
      castling: { ...state.castling },
      enPassantSquare: state.enPassantSquare,
      halfmoveClock: state.halfmoveClock,
      fullmoveNumber: state.fullmoveNumber,
      capturedByWhite: [...state.capturedByWhite],
      capturedByBlack: [...state.capturedByBlack],
      historyLen: state.history.length,
      lastMove: state.lastMove ? { ...state.lastMove } : null,
    });
    if (state.undoStack.length > 20) state.undoStack.shift();
  }

  // Deduct elapsed clock & add Fischer increment
  if (state.history.length > 0) {
    const elapsed = Math.max(0, nowMs - state.lastTurnStartedAtMs);
    state.clocksMs[moverColor] = Math.max(0, state.clocksMs[moverColor] - elapsed) + state.incrementMs;
  } else {
    state.clocksMs[moverColor] += state.incrementMs;
  }
  state.lastTurnStartedAtMs = nowMs;

  const { nextBoard, capturedPiece } = applyInternalMove(state.board, mv, promotion);
  const boardBefore = state.board;
  state.board = nextBoard;

  if (capturedPiece) {
    if (moverColor === 'w') state.capturedByWhite.push(capturedPiece);
    else state.capturedByBlack.push(capturedPiece);
  }

  // Update castling rights
  const pType = pieceType(movingPiece);
  if (pType === 'k') {
    if (moverColor === 'w') { state.castling.wK = false; state.castling.wQ = false; }
    else { state.castling.bK = false; state.castling.bQ = false; }
  }
  if (fromSq.toLowerCase() === 'h1' || toSq.toLowerCase() === 'h1') state.castling.wK = false;
  if (fromSq.toLowerCase() === 'a1' || toSq.toLowerCase() === 'a1') state.castling.wQ = false;
  if (fromSq.toLowerCase() === 'h8' || toSq.toLowerCase() === 'h8') state.castling.bK = false;
  if (fromSq.toLowerCase() === 'a8' || toSq.toLowerCase() === 'a8') state.castling.bQ = false;

  // Update en passant square
  if (pType === 'p' && Math.abs(mv.toR - mv.fromR) === 2) {
    state.enPassantSquare = formatSquare((mv.fromR + mv.toR) / 2, mv.fromC);
  } else {
    state.enPassantSquare = null;
  }

  // Clocks & fullmove
  if (pType === 'p' || capturedPiece) {
    state.halfmoveClock = 0;
  } else {
    state.halfmoveClock += 1;
  }
  if (moverColor === 'b') {
    state.fullmoveNumber += 1;
  }

  const nextColor: ChessColor = moverColor === 'w' ? 'b' : 'w';
  state.turn = nextColor;
  state.drawOfferFromUid = null;
  state.undoRequestFromUid = null;

  const oppLegal = computeAllLegalMoves(state.board, nextColor, state.castling, state.enPassantSquare);
  const oppInCheck = isKingInCheck(state.board, nextColor);
  const oppHasMoves = Object.keys(oppLegal).length > 0;
  state.inCheck = oppInCheck;
  state.legalMoves = oppLegal;
  state.materialAdvantageWhite = computeMaterialAdvantageWhite(state.board);

  const san = buildSanNotation(
    boardBefore,
    state.castling,
    state.enPassantSquare,
    mv,
    movingPiece,
    capturedPiece,
    promotion,
    oppInCheck,
    !oppHasMoves
  );

  state.history.push({
    ply: state.history.length + 1,
    color: moverColor,
    san,
    from: fromSq.toLowerCase(),
    to: toSq.toLowerCase(),
    promotion,
    captured: capturedPiece,
  });
  state.lastMove = {
    from: fromSq.toLowerCase(),
    to: toSq.toLowerCase(),
    san,
    seq: (state.lastMove?.seq || 0) + 1,
  };

  // Track position repetition
  const posKey = computePositionKey(state.board, state.turn, state.castling, state.enPassantSquare);
  state.positionCounts[posKey] = (state.positionCounts[posKey] || 0) + 1;

  // Evaluate end conditions (checkmate, stalemate, insufficient material, 3-fold, 50-move)
  let finished = false;
  if (!oppHasMoves) {
    finished = true;
    state.legalMoves = {};
    if (oppInCheck) {
      state.status = 'CHECKMATE';
      state.winnerColor = moverColor;
      state.endReason = `Checkmate! ${moverColor === 'w' ? 'White' : 'Black'} wins.`;
    } else {
      state.status = 'STALEMATE';
      state.winnerColor = 'DRAW';
      state.endReason = 'Stalemate — Draw!';
    }
  } else if (isInsufficientMaterial(state.board)) {
    finished = true;
    state.legalMoves = {};
    state.status = 'DRAW_INSUFFICIENT';
    state.winnerColor = 'DRAW';
    state.endReason = 'Draw by insufficient checkmating material.';
  } else if (state.positionCounts[posKey] >= 3) {
    finished = true;
    state.legalMoves = {};
    state.status = 'DRAW_REPETITION';
    state.winnerColor = 'DRAW';
    state.endReason = 'Draw by threefold repetition.';
  } else if (state.halfmoveClock >= 100) {
    finished = true;
    state.legalMoves = {};
    state.status = 'DRAW_50_MOVE';
    state.winnerColor = 'DRAW';
    state.endReason = 'Draw by 50-move rule.';
  }

  return { san, finished };
}

export function performChessUndo(state: ChessEngineState): void {
  if (!state.allowUndo) {
    throw new Error('Undo is only available in Free friendly matches.');
  }
  const snap = state.undoStack.pop();
  if (!snap) {
    throw new Error('No previous move available to undo.');
  }
  state.board = cloneBoard(snap.board);
  state.turn = snap.turn;
  state.castling = { ...snap.castling };
  state.enPassantSquare = snap.enPassantSquare;
  state.halfmoveClock = snap.halfmoveClock;
  state.fullmoveNumber = snap.fullmoveNumber;
  state.capturedByWhite = [...snap.capturedByWhite];
  state.capturedByBlack = [...snap.capturedByBlack];
  state.history = state.history.slice(0, snap.historyLen);
  state.lastMove = snap.lastMove ? { ...snap.lastMove } : null;
  state.undoRequestFromUid = null;
  state.drawOfferFromUid = null;
  state.inCheck = isKingInCheck(state.board, state.turn);
  state.legalMoves = computeAllLegalMoves(state.board, state.turn, state.castling, state.enPassantSquare);
  state.materialAdvantageWhite = computeMaterialAdvantageWhite(state.board);
  state.lastTurnStartedAtMs = Date.now();
}
