import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Layers, Sparkles } from 'lucide-react';
import { playGameCue, triggerHaptic } from '../../../lib/sound';
import { getOptionalGameUiTexture } from './boardTextures';

type PieceColor = 'w' | 'b';
type PieceType = 'K' | 'Q' | 'R' | 'B' | 'N' | 'P';

interface ChessPiece {
  color: PieceColor;
  type: PieceType;
}

interface ChessMoveRecord {
  from: string;
  to: string;
  san?: string;
}

interface PortraitChessBoardProps {
  arcadeData: Record<string, any>;
  chess?: Record<string, any> | null;
  myUid?: string;
  boardTheme?: string;
  lastAction: string;
  isMyTurn: boolean;
  myColor: PieceColor;
  activeTurnColor: PieceColor;
  busy: boolean;
  activePlayerName: string;
  onAction: (type: string, extra?: Record<string, unknown>) => Promise<void> | void;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const PIECE_VALUE: Record<PieceType, number> = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };

function createStartingBoard(): (ChessPiece | null)[][] {
  const backRow: PieceType[] = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
  const grid: (ChessPiece | null)[][] = Array.from({ length: 8 }, () =>
    Array.from({ length: 8 }, () => null)
  );
  for (let c = 0; c < 8; c++) {
    grid[0][c] = { color: 'b', type: backRow[c] };
    grid[1][c] = { color: 'b', type: 'P' };
    grid[6][c] = { color: 'w', type: 'P' };
    grid[7][c] = { color: 'w', type: backRow[c] };
  }
  return grid;
}

function sqName(r: number, c: number): string {
  return `${FILES[c]}${8 - r}`;
}

function parseSq(sq: string): [number, number] | null {
  if (!sq || sq.length < 2) return null;
  const c = FILES.indexOf(sq[0].toLowerCase() as (typeof FILES)[number]);
  const rank = Number(sq[1]);
  if (c < 0 || Number.isNaN(rank) || rank < 1 || rank > 8) return null;
  return [8 - rank, c];
}

function getPseudoMoves(
  board: (ChessPiece | null)[][],
  r: number,
  c: number
): [number, number][] {
  const piece = board[r][c];
  if (!piece) return [];
  const moves: [number, number][] = [];
  const inBounds = (nr: number, nc: number) => nr >= 0 && nr < 8 && nc >= 0 && nc < 8;

  if (piece.type === 'P') {
    const dir = piece.color === 'w' ? -1 : 1;
    const startRow = piece.color === 'w' ? 6 : 1;
    if (inBounds(r + dir, c) && !board[r + dir][c]) {
      moves.push([r + dir, c]);
      if (r === startRow && !board[r + dir * 2][c]) {
        moves.push([r + dir * 2, c]);
      }
    }
    for (const dc of [-1, 1]) {
      const nr = r + dir;
      const nc = c + dc;
      if (inBounds(nr, nc) && board[nr][nc] && board[nr][nc]!.color !== piece.color) {
        moves.push([nr, nc]);
      }
    }
    return moves;
  }

  if (piece.type === 'N') {
    const jumps = [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ];
    for (const [dr, dc] of jumps) {
      const nr = r + dr;
      const nc = c + dc;
      if (inBounds(nr, nc) && board[nr][nc]?.color !== piece.color) {
        moves.push([nr, nc]);
      }
    }
    return moves;
  }

  if (piece.type === 'K') {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (inBounds(nr, nc) && board[nr][nc]?.color !== piece.color) {
          moves.push([nr, nc]);
        }
      }
    }
    return moves;
  }

  const dirs: [number, number][] = [];
  if (piece.type === 'R' || piece.type === 'Q') {
    dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
  }
  if (piece.type === 'B' || piece.type === 'Q') {
    dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
  }
  for (const [dr, dc] of dirs) {
    let nr = r + dr;
    let nc = c + dc;
    while (inBounds(nr, nc)) {
      const occ = board[nr][nc];
      if (!occ) {
        moves.push([nr, nc]);
      } else {
        if (occ.color !== piece.color) moves.push([nr, nc]);
        break;
      }
      nr += dr;
      nc += dc;
    }
  }
  return moves;
}

function isKingAttacked(board: (ChessPiece | null)[][], kingColor: PieceColor): boolean {
  let kr = -1;
  let kc = -1;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === kingColor && p.type === 'K') {
        kr = r;
        kc = c;
      }
    }
  }
  if (kr < 0) return false;
  const enemy: PieceColor = kingColor === 'w' ? 'b' : 'w';
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === enemy) {
        const ms = getPseudoMoves(board, r, c);
        if (ms.some(([mr, mc]) => mr === kr && mc === kc)) return true;
      }
    }
  }
  return false;
}

function applyMoveClone(
  board: (ChessPiece | null)[][],
  r1: number,
  c1: number,
  r2: number,
  c2: number
): { next: (ChessPiece | null)[][]; captured: ChessPiece | null } {
  const next = board.map((row) => row.slice());
  const moving = next[r1][c1];
  const captured = next[r2][c2];
  next[r1][c1] = null;
  if (moving) {
    const promoted: ChessPiece =
      moving.type === 'P' && (r2 === 0 || r2 === 7)
        ? { color: moving.color, type: 'Q' }
        : moving;
    next[r2][c2] = promoted;
  }
  return { next, captured };
}

function getLegalMoves(
  board: (ChessPiece | null)[][],
  r: number,
  c: number
): [number, number][] {
  const piece = board[r][c];
  if (!piece) return [];
  return getPseudoMoves(board, r, c).filter(([nr, nc]) => {
    const { next } = applyMoveClone(board, r, c, nr, nc);
    return !isKingAttacked(next, piece.color);
  });
}

// Crisp Staunton-style SVG Chess Pieces (high-contrast tournament silhouettes)
function StauntonPieceSvg({
  type,
  color,
  size = '84%',
}: {
  type: PieceType;
  color: PieceColor;
  size?: string;
}) {
  const fill = color === 'w' ? '#FFFDF5' : '#1E2430';
  const stroke = color === 'w' ? '#2B1F16' : '#E2E8F0';
  const detail = color === 'w' ? '#524034' : '#CBD5E1';

  return (
    <svg
      viewBox="0 0 45 45"
      style={{
        width: size,
        height: size,
        filter:
          color === 'w'
            ? 'drop-shadow(0 2.5px 2.2px rgba(0,0,0,0.42))'
            : 'drop-shadow(0 2.5px 2.5px rgba(0,0,0,0.62))',
      }}
      aria-hidden="true"
    >
      {type === 'P' && (
        <path
          d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z"
          fill={fill}
          stroke={stroke}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      )}
      {type === 'R' && (
        <g fill={fill} stroke={stroke} strokeWidth="1.8" strokeLinejoin="round">
          <path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5" />
          <path d="M34 14l-3 3H14l-3-3" />
          <path d="M31 17v12.5H14V17" />
          <path d="M31 29.5l1.5 2.5h-20l1.5-2.5" />
        </g>
      )}
      {type === 'N' && (
        <g fill={fill} stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" />
          <path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" />
          <circle cx="15" cy="15.5" r="1.2" fill={detail} stroke="none" />
        </g>
      )}
      {type === 'B' && (
        <g fill={fill} stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z" />
          <path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z" />
          <circle cx="22.5" cy="8" r="2.5" />
          <path d="M17.5 26h10M15 30h15M22.5 15.5v5M20 18h5" fill="none" stroke={detail} strokeWidth="1.5" />
        </g>
      )}
      {type === 'Q' && (
        <g fill={fill} stroke={stroke} strokeWidth="1.7" strokeLinejoin="round">
          <circle cx="6" cy="12" r="2.3" />
          <circle cx="14" cy="9" r="2.3" />
          <circle cx="22.5" cy="8" r="2.3" />
          <circle cx="31" cy="9" r="2.3" />
          <circle cx="39" cy="12" r="2.3" />
          <path d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z" />
          <path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z" />
        </g>
      )}
      {type === 'K' && (
        <g fill={fill} stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22.5 11.63V6M20 8h5" fill="none" />
          <path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" />
          <path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z" />
          <path d="M11.5 30c5.5-3 15.5-3 21 0M11.5 33.5c5.5-3 15.5-3 21 0" fill="none" stroke={detail} strokeWidth="1.4" />
        </g>
      )}
    </svg>
  );
}

// Curated opening book fallback moves when an opponent/bot makes a tactic move without coordinates
const BOOK_FALLBACK_MOVES: [string, string][] = [
  ['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3'], ['b8', 'c6'],
  ['f1', 'c4'], ['g8', 'f6'], ['d2', 'd3'], ['f8', 'c5'],
  ['b1', 'c3'], ['d7', 'd6'], ['c1', 'g5'], ['h7', 'h6'],
  ['g5', 'f6'], ['d8', 'f6'], ['c3', 'd5'], ['f6', 'd8'],
];

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function PortraitChessBoard({
  arcadeData,
  chess,
  myUid = '',
  boardTheme,
  lastAction,
  isMyTurn,
  myColor,
  activeTurnColor,
  busy,
  activePlayerName,
  onAction,
}: PortraitChessBoardProps) {
  const initialTheme =
    boardTheme === 'marble' || boardTheme === 'midnight' || boardTheme === 'emerald'
      ? boardTheme
      : 'wood';
  const [boardStyle, setBoardStyle] = useState<'wood' | 'marble' | 'midnight' | 'emerald'>(initialTheme);
  const [selectedSq, setSelectedSq] = useState<[number, number] | null>(null);
  const [pendingPromo, setPendingPromo] = useState<{ from: string; to: string } | null>(null);
  const [clocks, setClocks] = useState<{ w: number; b: number }>({ w: 300, b: 300 });
  const optionalBgUrl = useMemo(() => getOptionalGameUiTexture('bg_chess'), []);

  const hasLiveChess = Boolean(chess && Array.isArray(chess.board) && chess.board.length === 8);
  const effectiveMyColor: PieceColor = hasLiveChess
    ? chess?.blackUid === myUid
      ? 'b'
      : 'w'
    : myColor;
  const effectiveActiveColor: PieceColor = hasLiveChess
    ? chess?.turn === 'b'
      ? 'b'
      : 'w'
    : activeTurnColor;
  const effectiveIsMyTurn = hasLiveChess
    ? chess?.status === 'ACTIVE' && effectiveActiveColor === effectiveMyColor
    : isMyTurn;

  // Sync live server clocks from room.chess.clocksMs
  useEffect(() => {
    if (hasLiveChess && chess?.clocksMs) {
      setClocks({
        w: Math.max(0, Math.round(Number(chess.clocksMs.w ?? 300000) / 1000)),
        b: Math.max(0, Math.round(Number(chess.clocksMs.b ?? 300000) / 1000)),
      });
    }
  }, [hasLiveChess, chess?.clocksMs?.w, chess?.clocksMs?.b]);

  // Tick active player's chess clock every second
  useEffect(() => {
    if (hasLiveChess && chess?.status && chess.status !== 'ACTIVE') return;
    const id = window.setInterval(() => {
      setClocks((prev) => ({
        ...prev,
        [effectiveActiveColor]: Math.max(0, prev[effectiveActiveColor] - 1),
      }));
    }, 1000);
    return () => window.clearInterval(id);
  }, [effectiveActiveColor, hasLiveChess, chess?.status]);

  // Reconstruct synchronized board position + captured trays from authoritative room.chess OR legacy arcadeData
  const { board, capturedByWhite, capturedByBlack, lastMove } = useMemo(() => {
    if (hasLiveChess && chess?.board) {
      const capW: PieceType[] = Array.isArray(chess.capturedByWhite)
        ? chess.capturedByWhite.map((p: any) => String(p).toUpperCase() as PieceType)
        : [];
      const capB: PieceType[] = Array.isArray(chess.capturedByBlack)
        ? chess.capturedByBlack.map((p: any) => String(p).toUpperCase() as PieceType)
        : [];
      const parsedBoard: (ChessPiece | null)[][] = (chess.board as any[][]).map((row) =>
        row.map((cell) => {
          if (!cell) return null;
          if (typeof cell === 'string') {
            const isWhite = cell === cell.toUpperCase();
            return {
              color: isWhite ? 'w' : 'b',
              type: cell.toUpperCase() as PieceType,
            };
          }
          if (typeof cell === 'object' && cell.type && cell.color) {
            return {
              color: cell.color === 'b' ? 'b' : 'w',
              type: String(cell.type).toUpperCase() as PieceType,
            };
          }
          return null;
        })
      );
      const lmFrom = chess.lastMove?.from ? parseSq(String(chess.lastMove.from)) : null;
      const lmTo = chess.lastMove?.to ? parseSq(String(chess.lastMove.to)) : null;
      return {
        board: parsedBoard,
        capturedByWhite: capW,
        capturedByBlack: capB,
        lastMove: lmFrom && lmTo ? { from: lmFrom, to: lmTo } : null,
      };
    }

    let cur = createStartingBoard();
    const capW: PieceType[] = [];
    const capB: PieceType[] = [];
    let last: { from: [number, number]; to: [number, number] } | null = null;

    const history: ChessMoveRecord[] = Array.isArray(arcadeData.moveHistory)
      ? arcadeData.moveHistory
      : [];
    const totalMoves = Math.max(history.length, Number(arcadeData.movesCount || 0));

    for (let i = 0; i < totalMoves; i++) {
      const rec = history[i];
      let fromPos = rec?.from ? parseSq(rec.from) : null;
      let toPos = rec?.to ? parseSq(rec.to) : null;

      if (!fromPos || !toPos || !cur[fromPos[0]][fromPos[1]]) {
        const fb = BOOK_FALLBACK_MOVES[i % BOOK_FALLBACK_MOVES.length];
        fromPos = parseSq(fb[0]);
        toPos = parseSq(fb[1]);
      }

      if (fromPos && toPos && cur[fromPos[0]][fromPos[1]]) {
        const movingColor = cur[fromPos[0]][fromPos[1]]!.color;
        const { next, captured } = applyMoveClone(cur, fromPos[0], fromPos[1], toPos[0], toPos[1]);
        if (captured) {
          if (movingColor === 'w') capW.push(captured.type);
          else capB.push(captured.type);
        }
        cur = next;
        last = { from: fromPos, to: toPos };
      }
    }

    return { board: cur, capturedByWhite: capW, capturedByBlack: capB, lastMove: last };
  }, [hasLiveChess, chess, arcadeData.moveHistory, arcadeData.movesCount]);

  // Clear selection when turn changes
  useEffect(() => {
    setSelectedSq(null);
    setPendingPromo(null);
  }, [arcadeData.movesCount, chess?.moveCount, effectiveIsMyTurn]);

  const legalTargets = useMemo(() => {
    if (!selectedSq || !effectiveIsMyTurn) return new Set<string>();
    const fromSq = sqName(selectedSq[0], selectedSq[1]);
    if (hasLiveChess && Array.isArray(chess?.legalMoves)) {
      const matching = (chess.legalMoves as { from: string; to: string }[])
        .filter((m) => m.from === fromSq)
        .map((m) => parseSq(m.to))
        .filter((p): p is [number, number] => Boolean(p))
        .map(([r, c]) => `${r},${c}`);
      if (matching.length > 0) return new Set(matching);
    }
    const moves = getLegalMoves(board, selectedSq[0], selectedSq[1]);
    return new Set(moves.map(([r, c]) => `${r},${c}`));
  }, [selectedSq, board, effectiveIsMyTurn, hasLiveChess, chess?.legalMoves]);

  const handleSquareTap = async (r: number, c: number) => {
    if (!effectiveIsMyTurn || busy) return;
    const piece = board[r][c];

    if (selectedSq) {
      const key = `${r},${c}`;
      if (legalTargets.has(key)) {
        const [sr, sc] = selectedSq;
        const movingPiece = board[sr][sc];
        const fromSq = sqName(sr, sc);
        const toSq = sqName(r, c);

        // Prompt for promotion piece if a pawn reaches the back rank
        if (
          hasLiveChess &&
          movingPiece?.type === 'P' &&
          (r === 0 || r === 7)
        ) {
          setPendingPromo({ from: fromSq, to: toSq });
          return;
        }

        const { next, captured } = applyMoveClone(board, sr, sc, r, c);
        const enemyColor: PieceColor = effectiveMyColor === 'w' ? 'b' : 'w';
        const givesCheck = isKingAttacked(next, enemyColor);
        const tactic = givesCheck ? 'CHECK' : captured ? 'FORK' : 'DEVELOP';

        setSelectedSq(null);
        playGameCue(captured ? 'capture' : 'move');
        triggerHaptic(captured ? 18 : 10);

        if (hasLiveChess) {
          await onAction('MOVE', { from: fromSq, to: toSq });
        } else {
          await onAction('CHESS_MOVE', {
            tactic,
            from: fromSq,
            to: toSq,
          });
        }
        return;
      }
    }

    if (piece && piece.color === effectiveMyColor) {
      setSelectedSq([r, c]);
      playGameCue('step');
    } else {
      setSelectedSq(null);
    }
  };

  const handlePromotionChoice = async (promo: 'q' | 'r' | 'b' | 'n') => {
    if (!pendingPromo) return;
    const { from, to } = pendingPromo;
    setPendingPromo(null);
    setSelectedSq(null);
    playGameCue('capture');
    await onAction('MOVE', { from, to, promotion: promo });
  };

  // Smart quick move button (picks the highest-value legal move so beginners or quick turns never stall)
  const handleQuickSmartMove = async () => {
    if (!isMyTurn || busy) return;
    const candidates: {
      r1: number;
      c1: number;
      r2: number;
      c2: number;
      score: number;
      tactic: 'CHECK' | 'FORK' | 'DEVELOP';
    }[] = [];

    const enemy: PieceColor = myColor === 'w' ? 'b' : 'w';
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (!p || p.color !== myColor) continue;
        for (const [nr, nc] of getLegalMoves(board, r, c)) {
          const { next, captured } = applyMoveClone(board, r, c, nr, nc);
          const givesCheck = isKingAttacked(next, enemy);
          const centerBonus = nr >= 2 && nr <= 5 && nc >= 2 && nc <= 5 ? 2 : 0;
          const capVal = captured ? PIECE_VALUE[captured.type] * 10 : 0;
          const tactic = givesCheck ? 'CHECK' : captured ? 'FORK' : 'DEVELOP';
          candidates.push({
            r1: r,
            c1: c,
            r2: nr,
            c2: nc,
            score: (givesCheck ? 45 : 0) + capVal + centerBonus + Math.random() * 2,
            tactic,
          });
        }
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    playGameCue(best?.tactic === 'CHECK' || best?.tactic === 'FORK' ? 'capture' : 'move');
    triggerHaptic(14);
    await onAction('CHESS_MOVE', {
      tactic: best?.tactic || 'DEVELOP',
      from: best ? sqName(best.r1, best.c1) : undefined,
      to: best ? sqName(best.r2, best.c2) : undefined,
    });
  };

  const oppColor: PieceColor = effectiveMyColor === 'w' ? 'b' : 'w';
  const rowsOrder = effectiveMyColor === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
  const colsOrder = effectiveMyColor === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];

  const myCaptured = effectiveMyColor === 'w' ? capturedByWhite : capturedByBlack;
  const oppCaptured = oppColor === 'w' ? capturedByWhite : capturedByBlack;
  const myMat = myCaptured.reduce((s, p) => s + PIECE_VALUE[p], 0);
  const oppMat = oppCaptured.reduce((s, p) => s + PIECE_VALUE[p], 0);
  const matDiff = myMat - oppMat;

  const lightSquareBg =
    boardStyle === 'marble'
      ? '#E9EEF4'
      : boardStyle === 'midnight'
        ? '#94A3B8'
        : boardStyle === 'emerald'
          ? '#EAEFD8'
          : '#F0D9B5';
  const darkSquareBg =
    boardStyle === 'marble'
      ? '#5E728A'
      : boardStyle === 'midnight'
        ? '#334155'
        : boardStyle === 'emerald'
          ? '#4D7C52'
          : '#B58863';

  const drawOfferPending = hasLiveChess && chess?.drawOfferBy && chess.drawOfferBy !== myUid;
  const undoRequestPending = hasLiveChess && chess?.undoRequestBy && chess.undoRequestBy !== myUid;
  const sanMoves: string[] = hasLiveChess && Array.isArray(chess?.sanHistory)
    ? chess.sanHistory
    : [];

  return (
    <div className="w-full flex flex-col items-center gap-1.5">
      {/* TOP BAR: Opponent Clock + Opponent Captured Tray + Wood/Marble Toggle */}
      <div className="w-full px-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 min-w-0 flex-1 overflow-hidden">
          <div className="flex items-center -space-x-1.5 min-h-[20px]">
            {oppCaptured.length === 0 ? (
              <span className="text-[10px] text-slate-400">No captures yet</span>
            ) : (
              oppCaptured.slice(0, 10).map((pt, i) => (
                <span key={`oc-${i}`} className="w-5 h-5 inline-flex items-center justify-center">
                  <StauntonPieceSvg type={pt} color={myColor} size="100%" />
                </span>
              ))
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              const order: ('wood' | 'marble' | 'midnight' | 'emerald')[] = [
                'wood',
                'marble',
                'midnight',
                'emerald',
              ];
              setBoardStyle((s) => order[(order.indexOf(s) + 1) % order.length]);
              playGameCue('step');
            }}
            className="h-6 px-2 rounded-lg bg-[#132036] border border-white/10 text-[10px] font-bold text-slate-200 inline-flex items-center gap-1 cursor-pointer capitalize"
          >
            <Layers className="w-3 h-3 text-amber-300" />
            <span>{boardStyle}</span>
          </button>

          <div
            className={`h-6 px-2 rounded-lg border font-mono-num text-[11px] font-extrabold inline-flex items-center gap-1 ${
              effectiveActiveColor === oppColor
                ? 'bg-amber-400/20 border-amber-400/70 text-amber-200'
                : 'bg-[#0E182B] border-white/10 text-slate-300'
            }`}
          >
            <Clock className="w-3 h-3" />
            <span>{formatClock(clocks[oppColor])}</span>
          </div>
        </div>
      </div>

      {/* FULL-WIDTH SQUARE WOOD / MARBLE 8x8 CHESS BOARD */}
      <div
        className="relative w-full aspect-square max-h-[48dvh] max-w-[48dvh] rounded-[18px] p-[8px] shadow-[0_18px_42px_rgba(0,0,0,0.8)]"
        style={{
          background:
            boardStyle === 'wood'
              ? 'linear-gradient(145deg, #5C3418 0%, #381D0C 55%, #231106 100%)'
              : 'linear-gradient(145deg, #334155 0%, #1E293B 55%, #0F172A 100%)',
          boxShadow:
            '0 18px 40px rgba(0,0,0,0.78), inset 0 2px 3px rgba(255,255,255,0.22)',
        }}
      >
        <div
          className="relative w-full h-full rounded-[11px] overflow-hidden grid grid-cols-8 grid-rows-8 border border-black/40"
          style={{
            backgroundImage: optionalBgUrl ? `url(${optionalBgUrl})` : undefined,
            backgroundSize: 'cover',
          }}
        >
          {rowsOrder.map((r, rIdx) =>
            colsOrder.map((c, cIdx) => {
              const isLight = (r + c) % 2 === 0;
              const piece = board[r][c];
              const isSelected = selectedSq && selectedSq[0] === r && selectedSq[1] === c;
              const isLegal = legalTargets.has(`${r},${c}`);
              const isLastFrom = lastMove && lastMove.from[0] === r && lastMove.from[1] === c;
              const isLastTo = lastMove && lastMove.to[0] === r && lastMove.to[1] === c;

              return (
                <button
                  key={`${r}-${c}`}
                  type="button"
                  onClick={() => void handleSquareTap(r, c)}
                  aria-label={`Chess square ${sqName(r, c)}`}
                  className="relative w-full h-full flex items-center justify-center p-0 border-0 focus:outline-none cursor-pointer"
                  style={{
                    backgroundColor: isSelected
                      ? '#EAB308'
                      : isLastFrom || isLastTo
                        ? isLight
                          ? '#F6E58D'
                          : '#C9A94E'
                        : isLight
                          ? lightSquareBg
                          : darkSquareBg,
                  }}
                >
                  {/* Rank number on left edge */}
                  {cIdx === 0 && (
                    <span
                      className="pointer-events-none absolute top-0.5 left-0.5 text-[8px] font-extrabold leading-none opacity-70"
                      style={{ color: isLight ? darkSquareBg : lightSquareBg }}
                    >
                      {8 - r}
                    </span>
                  )}
                  {/* File letter on bottom edge */}
                  {rIdx === 7 && (
                    <span
                      className="pointer-events-none absolute bottom-0.5 right-0.5 text-[8px] font-extrabold leading-none opacity-70"
                      style={{ color: isLight ? darkSquareBg : lightSquareBg }}
                    >
                      {FILES[c]}
                    </span>
                  )}

                  {/* Legal move dot (empty square) or capture ring (occupied enemy square) */}
                  {isLegal && !piece && (
                    <span className="pointer-events-none w-3 h-3 rounded-full bg-slate-900/35 shadow-inner" />
                  )}
                  {isLegal && piece && (
                    <span className="pointer-events-none absolute inset-1 rounded-full border-[3px] border-emerald-500/85 shadow-[0_0_8px_rgba(16,185,129,0.6)]" />
                  )}

                  {/* Staunton Piece */}
                  {piece && <StauntonPieceSvg type={piece.type} color={piece.color} />}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Promotion Picker Modal */}
      {pendingPromo && (
        <div className="w-full px-2 py-1.5 rounded-xl bg-[#0D1626] border border-amber-400/50 flex items-center justify-center gap-2">
          <span className="text-[11px] font-bold text-amber-200 mr-1">Promote to:</span>
          {(['q', 'r', 'b', 'n'] as const).map((pt) => (
            <button
              key={pt}
              type="button"
              onClick={() => void handlePromotionChoice(pt)}
              className="w-9 h-9 rounded-lg bg-[#1B2A44] hover:bg-amber-400/30 border border-amber-300/40 flex items-center justify-center cursor-pointer"
            >
              <StauntonPieceSvg type={pt.toUpperCase() as PieceType} color={effectiveMyColor} size="85%" />
            </button>
          ))}
        </div>
      )}

      {/* Pending Draw Offer / Undo Request Banner */}
      {drawOfferPending && (
        <div className="w-full px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/50 flex items-center justify-between gap-2 text-[11px]">
          <span className="font-bold text-amber-100">Opponent offered a draw</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void onAction('RESPOND_DRAW', { accept: true })}
              className="px-2 py-1 rounded-lg bg-emerald-500 text-slate-950 font-extrabold cursor-pointer"
            >
              Accept
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onAction('RESPOND_DRAW', { accept: false })}
              className="px-2 py-1 rounded-lg bg-rose-500/30 text-rose-100 font-bold cursor-pointer"
            >
              Decline
            </button>
          </div>
        </div>
      )}
      {undoRequestPending && (
        <div className="w-full px-2.5 py-1.5 rounded-xl bg-sky-500/15 border border-sky-400/50 flex items-center justify-between gap-2 text-[11px]">
          <span className="font-bold text-sky-100">Opponent requested an undo</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void onAction('RESPOND_UNDO', { accept: true })}
              className="px-2 py-1 rounded-lg bg-emerald-500 text-slate-950 font-extrabold cursor-pointer"
            >
              Allow
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onAction('RESPOND_UNDO', { accept: false })}
              className="px-2 py-1 rounded-lg bg-rose-500/30 text-rose-100 font-bold cursor-pointer"
            >
              Deny
            </button>
          </div>
        </div>
      )}

      {/* SAN Move Tape */}
      {sanMoves.length > 0 && (
        <div className="w-full px-2 py-1 rounded-lg bg-[#0A1324]/90 border border-white/10 text-[10px] font-mono-num text-slate-300 overflow-x-auto no-scrollbar whitespace-nowrap">
          {sanMoves.slice(-10).map((m, i) => (
            <span key={i} className="mr-2">
              {i % 2 === 0 ? `${Math.floor((sanMoves.length - Math.min(10, sanMoves.length) + i) / 2) + 1}.` : ''}
              <span className="text-amber-200 font-bold">{m}</span>
            </span>
          ))}
        </div>
      )}

      {/* BOTTOM CHESS CLOCK + MY CAPTURED TRAY + ACTION CONTROLS */}
      <div className="w-full px-1 flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <div
              className={`h-6 px-2 rounded-lg border font-mono-num text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 ${
                effectiveActiveColor === effectiveMyColor
                  ? 'bg-emerald-500/20 border-emerald-400/75 text-emerald-200'
                  : 'bg-[#0E182B] border-white/10 text-slate-300'
              }`}
            >
              <Clock className="w-3 h-3" />
              <span>{formatClock(clocks[effectiveMyColor])}</span>
            </div>
            <div className="flex items-center -space-x-1.5 overflow-hidden">
              {myCaptured.slice(0, 8).map((pt, i) => (
                <span key={`mc-${i}`} className="w-5 h-5 inline-flex items-center justify-center">
                  <StauntonPieceSvg type={pt} color={oppColor} size="100%" />
                </span>
              ))}
            </div>
            {matDiff > 0 && (
              <span className="text-[10px] font-mono-num font-extrabold text-emerald-300">
                +{matDiff}
              </span>
            )}
          </div>
          <p className="text-[10px] text-slate-300/90 truncate mt-0.5">
            {hasLiveChess && chess?.inCheck ? 'CHECK! · ' : ''}
            {effectiveIsMyTurn
              ? selectedSq
                ? 'Tap a highlighted square to move'
                : `Your move (${effectiveMyColor === 'w' ? 'White' : 'Black'})`
              : `${activePlayerName} thinking · ${lastAction}`}
          </p>
        </div>

        {hasLiveChess ? (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={() => void onAction('REQUEST_UNDO')}
              className="h-9 px-2 rounded-lg bg-[#142238] hover:bg-[#1E3150] border border-white/10 text-[10px] font-bold text-slate-200 cursor-pointer"
            >
              Undo
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onAction('OFFER_DRAW')}
              className="h-9 px-2 rounded-lg bg-[#142238] hover:bg-amber-500/20 border border-white/10 text-[10px] font-bold text-amber-200 cursor-pointer"
            >
              Draw
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onAction('RESIGN')}
              className="h-9 px-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-400/40 text-[10px] font-bold text-rose-200 cursor-pointer"
            >
              Resign
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={!effectiveIsMyTurn || busy}
            onClick={() => void handleQuickSmartMove()}
            className={`h-10 px-3.5 rounded-xl font-black text-xs border inline-flex items-center gap-1.5 shrink-0 transition active:scale-95 ${
              effectiveIsMyTurn && !busy
                ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-slate-950 border-amber-100/80 shadow-[0_6px_18px_rgba(245,197,66,0.38)] cursor-pointer'
                : 'bg-[#142238] text-slate-400 border-white/10 cursor-not-allowed'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Best Move</span>
          </button>
        )}
      </div>
    </div>
  );
}
