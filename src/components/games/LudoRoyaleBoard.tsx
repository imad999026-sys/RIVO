import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, RotateCcw, Sparkles, Trophy, WifiOff } from 'lucide-react';
import { LUDO_RULES_CONFIG } from '../../config/gamesConfig';
import { playGameCue, triggerHaptic } from '../../lib/sound';
import { RivoAvatar } from '../RivoBrand';
import { CoinIcon } from '../CoinIcon';

export type LudoColor = 'red' | 'blue' | 'green' | 'yellow';

export interface LudoPlayerInfo {
  uid: string;
  username: string;
  avatarUrl: string;
  frameId: string;
  level?: number;
  score: number;
  color?: LudoColor;
  isOffline?: boolean;
  offlineSinceMs?: number | null;
  forfeited?: boolean;
}

export interface LudoLastMoveView {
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

export interface LudoStateView {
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
  turnStartedAtMs?: number;
  turnDurationMs?: number;
  lastMove?: LudoLastMoveView | null;
}

/**
 * Safely discovers optional `/public/assets/games/ui/bg_ludo.{webp,png,jpg}`
 * without ever firing a 404 fetch when absent.
 */
const OPTIONAL_LUDO_BG_MODULES = import.meta.glob(
  '/public/assets/games/ui/bg_ludo.{webp,png,jpg}',
  { eager: true, query: '?url', import: 'default' }
) as Record<string, string>;

const OPTIONAL_LUDO_BG_URL: string | null =
  Object.values(OPTIONAL_LUDO_BG_MODULES)[0] || null;

// Standard 52-square clockwise cross path matching server LUDO_START_OFFSETS (0, 13, 26, 39)
const OUTER_PATH: [number, number][] = [
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7], [0, 8],
  [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14], [8, 14],
  [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7], [14, 6],
  [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0], [6, 0],
];

const START_OFFSET: Record<LudoColor, number> = {
  red: 0,
  blue: 13,
  green: 26,
  yellow: 39,
};

const SAFE_TILES = new Set<number>([0, 8, 13, 21, 26, 34, 39, 47]);

const HOME_COLUMNS: Record<LudoColor, [number, number][]> = {
  red: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5], [7, 6]],
  blue: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7], [6, 7]],
  green: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9], [7, 8]],
  yellow: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7], [8, 7]],
};

const YARD_SLOTS: Record<LudoColor, [number, number][]> = {
  red: [[1.85, 1.85], [1.85, 4.15], [4.15, 1.85], [4.15, 4.15]],
  blue: [[1.85, 10.85], [1.85, 13.15], [4.15, 10.85], [4.15, 13.15]],
  green: [[10.85, 10.85], [10.85, 13.15], [13.15, 10.85], [13.15, 13.15]],
  yellow: [[10.85, 1.85], [10.85, 4.15], [13.15, 1.85], [13.15, 4.15]],
};

const HOME_FINISH_POS: Record<LudoColor, [number, number]> = {
  red: [7.5, 6.65],
  blue: [6.65, 7.5],
  green: [7.5, 8.35],
  yellow: [8.35, 7.5],
};

const COLOR_THEME: Record<
  LudoColor,
  {
    fill: string;
    dark: string;
    light: string;
    boardBg: string;
    laneBg: string;
    glow: string;
    panelRing: string;
    label: string;
  }
> = {
  red: {
    fill: '#DC2626',
    dark: '#7F1D1D',
    light: '#FCA5A5',
    boardBg: '#C81E1E',
    laneBg: '#F87171',
    glow: 'rgba(239,68,68,0.65)',
    panelRing: '#EF4444',
    label: 'Ruby',
  },
  blue: {
    fill: '#2563EB',
    dark: '#1E3A8A',
    light: '#93C5FD',
    boardBg: '#1D4ED8',
    laneBg: '#60A5FA',
    glow: 'rgba(59,130,246,0.65)',
    panelRing: '#3B82F6',
    label: 'Sapphire',
  },
  green: {
    fill: '#16A34A',
    dark: '#14532D',
    light: '#86EFAC',
    boardBg: '#15803D',
    laneBg: '#4ADE80',
    glow: 'rgba(34,197,94,0.65)',
    panelRing: '#22C55E',
    label: 'Emerald',
  },
  yellow: {
    fill: '#EAB308',
    dark: '#854D0E',
    light: '#FEF08A',
    boardBg: '#CA8A04',
    laneBg: '#FACC15',
    glow: 'rgba(234,179,8,0.7)',
    panelRing: '#F5C542',
    label: 'Gold',
  },
};

function getTokenCenter(color: LudoColor, pos: number, tokenIdx: number): [number, number] {
  if (pos === -1) {
    const [r, c] = YARD_SLOTS[color][tokenIdx % 4];
    return [c, r];
  }
  if (pos === 57) {
    const [r, c] = HOME_FINISH_POS[color];
    const jitter: [number, number][] = [
      [-0.22, -0.22],
      [0.22, -0.22],
      [-0.22, 0.22],
      [0.22, 0.22],
    ];
    const [dx, dy] = jitter[tokenIdx % 4];
    return [c + dx, r + dy];
  }
  if (pos >= 51 && pos <= 56) {
    const lane = HOME_COLUMNS[color];
    const [r, c] = lane[Math.min(lane.length - 1, pos - 51)];
    return [c + 0.5, r + 0.5];
  }
  const globalIdx = (START_OFFSET[color] + pos) % 52;
  const [r, c] = OUTER_PATH[globalIdx];
  return [c + 0.5, r + 0.5];
}

const DICE_PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]],
};

function IvoryDice3D({
  value,
  rolling,
  canRoll,
  active,
  disabled,
  onClick,
}: {
  value: number;
  rolling: boolean;
  canRoll: boolean;
  active: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const safeValue = Math.max(1, Math.min(6, value || 6));
  const pips = DICE_PIPS[safeValue] || DICE_PIPS[6];

  return (
    <button
      type="button"
      disabled={disabled || !canRoll}
      onClick={onClick}
      aria-label={canRoll ? 'Roll dice' : `Dice showing ${safeValue}`}
      className={`relative w-12 h-12 sm:w-14 sm:h-14 rounded-2xl shrink-0 transition-transform select-none ${
        canRoll
          ? 'cursor-pointer hover:scale-105 active:scale-95'
          : 'cursor-default'
      } ${rolling ? 'rivo-dice-tumble' : ''}`}
      style={{
        opacity: active ? 1 : 0.45,
        filter: canRoll
          ? 'drop-shadow(0 0 12px rgba(245, 197, 66, 0.75))'
          : 'drop-shadow(0 4px 8px rgba(0, 0, 0, 0.45))',
      }}
    >
      {/* 3D ivory die SVG with beveled lip, warm specular highlight, and recessed pips */}
      <svg viewBox="0 0 100 100" className="w-full h-full">
        <defs>
          <linearGradient id="ivoryFace" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFDF7" />
            <stop offset="55%" stopColor="#F5EAD6" />
            <stop offset="100%" stopColor="#DCC7A1" />
          </linearGradient>
          <linearGradient id="ivoryEdge" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#CBB184" />
            <stop offset="100%" stopColor="#8D6E42" />
          </linearGradient>
        </defs>
        {/* 3D bottom extrusion */}
        <rect x="6" y="10" width="88" height="86" rx="20" fill="url(#ivoryEdge)" />
        {/* Top ivory face */}
        <rect
          x="6"
          y="4"
          width="88"
          height="84"
          rx="18"
          fill="url(#ivoryFace)"
          stroke={canRoll ? '#F5C542' : '#FFFDF8'}
          strokeWidth={canRoll ? 3.5 : 1.5}
        />
        {/* Inner subtle recessed shine */}
        <rect
          x="12"
          y="10"
          width="76"
          height="72"
          rx="14"
          fill="none"
          stroke="rgba(255,255,255,0.65)"
          strokeWidth="1.5"
        />
        {pips.map(([cx, cy], idx) => (
          <g key={idx}>
            <circle cx={cx} cy={cy + 1.4} r="7.4" fill="rgba(255,255,255,0.7)" />
            <circle
              cx={cx}
              cy={cy}
              r="7.4"
              fill={safeValue === 6 || safeValue === 1 ? '#B91C1C' : '#1E140D'}
            />
          </g>
        ))}
      </svg>

      {canRoll && !rolling && (
        <span className="pointer-events-none absolute -bottom-1.5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-md bg-[#F5C542] text-[#1A1107] text-[9px] font-black uppercase tracking-wider shadow">
          ROLL
        </span>
      )}
    </button>
  );
}

function PlayerSeatPanel({
  player,
  color,
  tokens,
  isActive,
  isMe,
  side,
  remainingSec,
  totalSec,
  diceValue,
  diceRolling,
  canRoll,
  busy,
  onRoll,
}: {
  player: LudoPlayerInfo | null;
  color: LudoColor;
  tokens: [number, number, number, number];
  isActive: boolean;
  isMe: boolean;
  side: 'left' | 'right';
  remainingSec: number;
  totalSec: number;
  diceValue: number;
  diceRolling: boolean;
  canRoll: boolean;
  busy: boolean;
  onRoll: () => void;
}) {
  const theme = COLOR_THEME[color];
  if (!player) {
    return <div className="h-[88px] sm:h-[96px] opacity-0 pointer-events-none" />;
  }

  const finishedCount = tokens.filter((t) => t === 57).length;
  const pct = isActive ? Math.max(0, Math.min(1, remainingSec / Math.max(1, totalSec))) : 0;
  const ringRadius = 23;
  const ringCirc = 2 * Math.PI * ringRadius;
  const strokeOffset = ringCirc * (1 - pct);
  const timerColor =
    remainingSec <= 3 ? '#EF4444' : remainingSec <= 6 ? '#F59E0B' : '#34D399';

  const offlineRemainingSec =
    player.isOffline && player.offlineSinceMs
      ? Math.max(
          0,
          Math.ceil(
            (LUDO_RULES_CONFIG.offlineForfeitSec * 1000 - (Date.now() - player.offlineSinceMs)) /
              1000
          )
        )
      : null;

  const diceNode = (
    <IvoryDice3D
      value={diceValue}
      rolling={diceRolling}
      canRoll={canRoll}
      active={isActive}
      disabled={busy}
      onClick={onRoll}
    />
  );

  const cardNode = (
    <div
      className={`relative flex-1 min-w-0 rounded-2xl px-2.5 py-2 border transition-all duration-200 ${
        player.forfeited
          ? 'bg-[#171110]/70 border-rose-500/30 opacity-55'
          : isActive
            ? 'bg-[#26180F]/95 border-[#F5C542] shadow-[0_0_24px_rgba(245,197,66,0.35)] scale-[1.02]'
            : 'bg-[#1B120C]/88 border-[#5C3D26]/65'
      }`}
    >
      {/* Top accent color bar */}
      <div
        className="absolute inset-x-3 top-0 h-1 rounded-b-full"
        style={{ backgroundColor: theme.fill }}
      />

      <div className="flex items-center gap-2 min-w-0">
        {/* Avatar with Frame + 15-second Circular Countdown Ring */}
        <div className="relative w-12 h-12 shrink-0 flex items-center justify-center">
          <svg
            viewBox="0 0 54 54"
            className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
          >
            <circle
              cx="27"
              cy="27"
              r={ringRadius}
              fill="none"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="3.2"
            />
            {isActive && (
              <circle
                cx="27"
                cy="27"
                r={ringRadius}
                fill="none"
                stroke={timerColor}
                strokeWidth="3.6"
                strokeLinecap="round"
                strokeDasharray={ringCirc}
                strokeDashoffset={strokeOffset}
                style={{ transition: 'stroke-dashoffset 0.25s linear' }}
              />
            )}
          </svg>
          <RivoAvatar
            name={player.username}
            src={player.avatarUrl}
            frameId={player.frameId}
            size="sm"
          />
          {isActive && (
            <span
              className="absolute -bottom-1 right-0 px-1 rounded-md text-[9px] font-mono-num font-black leading-tight shadow"
              style={{
                backgroundColor: timerColor,
                color: '#090D14',
              }}
            >
              {Math.ceil(remainingSec)}s
            </span>
          )}
        </div>

        {/* Name, Home Tokens Count, Offline/Forfeit Badge */}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-1 min-w-0">
            <p className="text-[11px] sm:text-xs font-extrabold text-amber-50 truncate">
              {player.username}
            </p>
            {isMe && (
              <span className="px-1 py-0.5 rounded bg-[#F5C542]/20 text-[8px] font-black text-[#FFE28A] shrink-0">
                YOU
              </span>
            )}
          </div>

          {/* Tokens Home Indicator */}
          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-1">
              {[0, 1, 2, 3].map((idx) => {
                const isHome = idx < finishedCount;
                return (
                  <span
                    key={idx}
                    className="w-2.5 h-2.5 rounded-full border"
                    style={{
                      backgroundColor: isHome ? theme.fill : 'rgba(255,255,255,0.08)',
                      borderColor: isHome ? '#FFF7D6' : 'rgba(255,255,255,0.2)',
                      boxShadow: isHome ? `0 0 6px ${theme.glow}` : 'none',
                    }}
                  />
                );
              })}
            </div>
            <span className="text-[10px] font-mono-num tabular-nums font-bold text-amber-200/85">
              {finishedCount}/4
            </span>
          </div>

          {player.forfeited ? (
            <span className="inline-flex items-center gap-1 text-[9px] font-extrabold text-rose-300">
              Forfeited
            </span>
          ) : player.isOffline ? (
            <span className="inline-flex items-center gap-1 text-[9px] font-bold text-amber-300">
              <WifiOff className="w-2.5 h-2.5 shrink-0" />
              <span>
                Offline{offlineRemainingSec !== null ? ` · ${offlineRemainingSec}s` : ''}
              </span>
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );

  return (
    <div
      className={`flex items-center gap-2 min-w-0 w-full ${
        side === 'left' ? 'flex-row' : 'flex-row-reverse'
      }`}
    >
      {cardNode}
      {diceNode}
    </div>
  );
}

const CONFETTI_PIECES = Array.from({ length: 36 }).map((_, idx) => ({
  id: idx,
  left: `${(idx * 29) % 100}%`,
  delay: `${((idx * 17) % 24) * 0.1}s`,
  duration: `${2.2 + ((idx * 13) % 14) * 0.12}s`,
  color: ['#F5C542', '#EF4444', '#38B6FF', '#22C55E', '#F97316', '#E879F9'][idx % 6],
  size: 6 + (idx % 5) * 2,
}));

export function LudoRoyaleBoard({
  players,
  ludo,
  myUid,
  mode,
  prizePoolCoins,
  winnerName,
  payoutCoins,
  streakBonusCoins = 0,
  busy,
  hideFinishCard = false,
  onBigMoment,
  onPlayAgain,
  onRoll,
  onMoveToken,
  onExit,
}: {
  players: LudoPlayerInfo[];
  ludo: LudoStateView;
  myUid: string;
  mode: 'FREE' | 'PAID';
  prizePoolCoins: number;
  winnerName: string | null;
  payoutCoins: number;
  streakBonusCoins?: number;
  busy: boolean;
  hideFinishCard?: boolean;
  onBigMoment?: (kind: 'capture' | 'six' | 'score' | 'win') => void;
  onPlayAgain?: () => void;
  onRoll: () => Promise<void>;
  onMoveToken: (tokenIndex: number) => Promise<void>;
  onExit: () => void;
}) {
  const activePlayer = players[ludo.turnIndex];
  const isMyTurn = activePlayer?.uid === myUid && ludo.phase !== 'FINISHED';

  // Smooth 15-second turn countdown timer (ticks every 150ms for silky SVG ring)
  const totalTurnSec = Math.max(
    5,
    Math.round((ludo.turnDurationMs || LUDO_RULES_CONFIG.turnTimeoutSec * 1000) / 1000)
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (ludo.phase === 'FINISHED') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 150);
    return () => window.clearInterval(id);
  }, [ludo.phase]);

  const remainingSec = useMemo(() => {
    if (ludo.phase === 'FINISHED') return 0;
    const started = ludo.turnStartedAtMs || nowMs;
    const duration = ludo.turnDurationMs || totalTurnSec * 1000;
    return Math.max(0, (duration - (nowMs - started)) / 1000);
  }, [ludo.phase, ludo.turnStartedAtMs, ludo.turnDurationMs, totalTurnSec, nowMs]);

  // 3D Ivory Dice tumble animation + server roll sound
  const [rollingAnim, setRollingAnim] = useState(false);
  const [displayDiceValue, setDisplayDiceValue] = useState<number>(ludo.diceValue || 6);
  const lastRollCountRef = useRef<number>(ludo.rollCount);

  useEffect(() => {
    if (ludo.rollCount !== lastRollCountRef.current) {
      lastRollCountRef.current = ludo.rollCount;
      setRollingAnim(true);
      playGameCue('dice');
      triggerHaptic(18);
      if (ludo.diceValue === 6) {
        onBigMoment?.('six');
      }
      const cycle = window.setInterval(() => {
        setDisplayDiceValue((v) => ((v % 6) + 1));
      }, 70);
      const stop = window.setTimeout(() => {
        window.clearInterval(cycle);
        setDisplayDiceValue(ludo.diceValue || 6);
        setRollingAnim(false);
      }, 420);
      return () => {
        window.clearInterval(cycle);
        window.clearTimeout(stop);
      };
    } else if (ludo.diceValue) {
      setDisplayDiceValue(ludo.diceValue);
    }
  }, [ludo.rollCount, ludo.diceValue, onBigMoment]);

  // Square-by-square token hopping animation + capture/finish FX
  const [hopOverride, setHopOverride] = useState<{
    uid: string;
    tokenIndex: number;
    pos: number;
    lifted: boolean;
  } | null>(null);
  const [captureBurstTile, setCaptureBurstTile] = useState<[number, number] | null>(null);
  const [finishBurst, setFinishBurst] = useState(false);
  const lastMoveSeqRef = useRef<number>(ludo.lastMove?.seq || 0);
  const lastWinnerRef = useRef<string | null>(ludo.winnerUid);

  useEffect(() => {
    const move = ludo.lastMove;
    if (!move || move.seq === lastMoveSeqRef.current) return;
    lastMoveSeqRef.current = move.seq;

    const steps: number[] = [];
    if (move.fromPos === -1) {
      steps.push(0);
    } else {
      for (let p = move.fromPos + 1; p <= move.toPos; p++) {
        steps.push(p);
      }
    }

    if (steps.length === 0) return;

    const timers: number[] = [];
    steps.forEach((stepPos, idx) => {
      const t = window.setTimeout(() => {
        setHopOverride({
          uid: move.uid,
          tokenIndex: move.tokenIndex,
          pos: stepPos,
          lifted: true,
        });
        playGameCue('hop');
        const settle = window.setTimeout(() => {
          setHopOverride((cur) =>
            cur && cur.uid === move.uid && cur.tokenIndex === move.tokenIndex
              ? { ...cur, lifted: false }
              : cur
          );
        }, 70);
        timers.push(settle);
      }, idx * 125);
      timers.push(t);
    });

    const endMs = steps.length * 125 + 90;
    const endTimer = window.setTimeout(() => {
      setHopOverride(null);
      if (move.captured && move.captured.length > 0) {
        const moverColor = ludo.colorsByUid[move.uid] || 'red';
        const [cx, cy] = getTokenCenter(moverColor, move.toPos, move.tokenIndex);
        setCaptureBurstTile([cx, cy]);
        playGameCue('capture');
        triggerHaptic(32);
        onBigMoment?.('capture');
        const clearCap = window.setTimeout(() => setCaptureBurstTile(null), 950);
        timers.push(clearCap);
      }
      if (move.reachedHome) {
        setFinishBurst(true);
        playGameCue('win');
        triggerHaptic(28);
        onBigMoment?.('score');
        const clearFin = window.setTimeout(() => setFinishBurst(false), 1100);
        timers.push(clearFin);
      }
    }, endMs);
    timers.push(endTimer);

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [ludo.lastMove, ludo.colorsByUid, onBigMoment]);

  useEffect(() => {
    if (ludo.winnerUid && ludo.winnerUid !== lastWinnerRef.current) {
      lastWinnerRef.current = ludo.winnerUid;
      playGameCue(ludo.winnerUid === myUid ? 'win' : 'lose');
      onBigMoment?.('win');
    }
  }, [ludo.winnerUid, myUid, onBigMoment]);

  const handleRollTrigger = () => {
    if (busy || !isMyTurn || ludo.phase !== 'ROLL') return;
    setRollingAnim(true);
    playGameCue('dice');
    triggerHaptic(16);
    void onRoll();
  };

  // Map seats cleanly to 4 corners (Left: Red top + Yellow bottom; Right: Blue top + Green bottom)
  const seatByColor = useMemo(() => {
    const map: Record<LudoColor, LudoPlayerInfo | null> = {
      red: null,
      blue: null,
      green: null,
      yellow: null,
    };
    players.forEach((p, idx) => {
      const c = ludo.colorsByUid[p.uid] || p.color || (['red', 'blue', 'green', 'yellow'][idx] as LudoColor);
      map[c] = p;
    });
    return map;
  }, [players, ludo.colorsByUid]);

  // Flatten all tokens with hop overrides & slight overlap offset when multiple tokens share a square
  const renderedTokens = useMemo(() => {
    type TokenItem = {
      uid: string;
      color: LudoColor;
      tokenIndex: number;
      pos: number;
      x: number;
      y: number;
      lifted: boolean;
      canMove: boolean;
    };

    const raw: TokenItem[] = [];
    for (const p of players) {
      const color = ludo.colorsByUid[p.uid] || p.color || 'red';
      const tokens = ludo.tokensByUid[p.uid] || [-1, -1, -1, -1];
      tokens.forEach((serverPos, tokenIndex) => {
        const isHopping =
          hopOverride && hopOverride.uid === p.uid && hopOverride.tokenIndex === tokenIndex;
        const pos = isHopping ? hopOverride.pos : serverPos;
        const [x, y] = getTokenCenter(color, pos, tokenIndex);
        const canMove =
          isMyTurn &&
          ludo.phase === 'MOVE' &&
          p.uid === myUid &&
          ludo.movableTokenIndices.includes(tokenIndex) &&
          !busy;
        raw.push({
          uid: p.uid,
          color,
          tokenIndex,
          pos,
          x,
          y,
          lifted: Boolean(isHopping && hopOverride?.lifted),
          canMove,
        });
      });
    }

    // Spread tokens sharing the same tile so every token remains clearly visible & clickable
    const bucket = new Map<string, TokenItem[]>();
    raw.forEach((item) => {
      const key = `${Math.round(item.x * 10)}:${Math.round(item.y * 10)}`;
      const arr = bucket.get(key) || [];
      arr.push(item);
      bucket.set(key, arr);
    });
    bucket.forEach((group) => {
      if (group.length <= 1) return;
      const spread = 0.19;
      group.forEach((item, idx) => {
        const angle = (idx / group.length) * Math.PI * 2;
        item.x += Math.cos(angle) * spread;
        item.y += Math.sin(angle) * spread;
      });
    });

    // Draw movable tokens last so they sit on top for effortless tapping
    raw.sort((a, b) => Number(a.canMove) - Number(b.canMove));
    return raw;
  }, [players, ludo, hopOverride, isMyTurn, myUid, busy]);

  const renderSeatPanel = (color: LudoColor, side: 'left' | 'right') => {
    const p = seatByColor[color];
    const isActive = Boolean(p && activePlayer?.uid === p.uid && ludo.phase !== 'FINISHED');
    const canRoll = Boolean(isActive && isMyTurn && ludo.phase === 'ROLL' && !busy);
    return (
      <PlayerSeatPanel
        player={p}
        color={color}
        tokens={p ? ludo.tokensByUid[p.uid] || [-1, -1, -1, -1] : [-1, -1, -1, -1]}
        isActive={isActive}
        isMe={Boolean(p && p.uid === myUid)}
        side={side}
        remainingSec={remainingSec}
        totalSec={totalTurnSec}
        diceValue={displayDiceValue}
        diceRolling={isActive && rollingAnim}
        canRoll={canRoll}
        busy={busy}
        onRoll={handleRollTrigger}
      />
    );
  };

  const winnerPlayer = players.find((p) => p.uid === ludo.winnerUid) || null;
  const totalWonCoins = (payoutCoins || 0) + (streakBonusCoins || 0);

  return (
    <div className="relative w-full h-full overflow-hidden flex items-center justify-center px-2 sm:px-3 pb-2">
      {/* Custom animations for dice tumble, confetti & burst */}
      <style>{`
        @keyframes rivoDiceTumble {
          0% { transform: translateY(0) rotate(0deg) scale(1); }
          25% { transform: translateY(-9px) rotate(-18deg) scale(1.08); }
          50% { transform: translateY(-3px) rotate(16deg) scale(0.96); }
          75% { transform: translateY(-7px) rotate(-10deg) scale(1.05); }
          100% { transform: translateY(0) rotate(0deg) scale(1); }
        }
        .rivo-dice-tumble {
          animation: rivoDiceTumble 0.4s cubic-bezier(0.34, 1.56, 0.64, 1) infinite;
        }
        @keyframes rivoConfettiFall {
          0% { transform: translateY(-10vh) rotate(0deg); opacity: 1; }
          100% { transform: translateY(105dvh) rotate(540deg); opacity: 0.7; }
        }
        .rivo-confetti-piece {
          animation-name: rivoConfettiFall;
          animation-timing-function: linear;
          animation-iteration-count: infinite;
        }
        @keyframes rivoTokenPulse {
          0%, 100% { transform: scale(1); opacity: 0.85; }
          50% { transform: scale(1.32); opacity: 0.25; }
        }
        .rivo-token-pulse {
          transform-box: fill-box;
          transform-origin: center;
          animation: rivoTokenPulse 1.05s ease-in-out infinite;
        }
      `}</style>

      {/* Warm Wooden Table Background (optional /assets/games/ui/bg_ludo.webp OR rich warm walnut wood grain fallback) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {OPTIONAL_LUDO_BG_URL ? (
          <img
            src={OPTIONAL_LUDO_BG_URL}
            alt=""
            className="w-full h-full object-cover scale-105 blur-[4px] brightness-[0.62]"
          />
        ) : (
          <div
            className="w-full h-full"
            style={{
              backgroundImage: `
                radial-gradient(ellipse at 50% 45%, rgba(168, 102, 48, 0.42) 0%, rgba(56, 29, 13, 0.92) 68%, #160A05 100%),
                repeating-linear-gradient(
                  8deg,
                  rgba(255, 198, 135, 0.045) 0px,
                  rgba(255, 198, 135, 0.045) 3px,
                  rgba(24, 10, 4, 0.14) 3px,
                  rgba(24, 10, 4, 0.14) 11px
                ),
                linear-gradient(135deg, #4B2814 0%, #2D160B 50%, #1C0D06 100%)
              `,
            }}
          />
        )}
        <div className="absolute inset-0 bg-radial from-transparent via-black/15 to-black/55" />
      </div>

      {/* Landscape 3-Column Layout: Left 2 Player Panels | Large Center Wooden Board | Right 2 Player Panels */}
      <div className="relative z-10 w-full h-full max-w-[1180px] flex items-center justify-between gap-2 sm:gap-3 min-w-0 min-h-0">
        {/* LEFT COLUMN (Red Top, Yellow Bottom) */}
        <div className="w-[26%] min-w-[146px] max-w-[248px] h-full py-1.5 flex flex-col justify-between gap-2 shrink-0">
          {renderSeatPanel('red', 'left')}

          {/* Live Action Feed Pill */}
          <div className="rounded-xl bg-[#160E09]/85 border border-[#6E482C]/55 px-2.5 py-2 text-center shadow-inner">
            <p className="text-[10px] sm:text-[11px] font-bold text-amber-100/90 leading-snug line-clamp-3">
              {ludo.lastAction}
            </p>
            {ludo.consecutiveSixes > 0 && ludo.phase !== 'FINISHED' && (
              <p className="mt-1 text-[9px] font-extrabold uppercase tracking-wider text-[#F5C542]">
                Six streak: {ludo.consecutiveSixes}/{LUDO_RULES_CONFIG.maxConsecutiveSixes}
              </p>
            )}
          </div>

          {renderSeatPanel('yellow', 'left')}
        </div>

        {/* CENTER: REALISTIC WOODEN LUDO BOARD (as large as fits viewport height) */}
        <div className="flex-1 min-w-0 h-full flex items-center justify-center py-0.5">
          <div
            className="relative aspect-square h-full max-h-[calc(100dvh-58px)] max-w-full rounded-[22px] p-[7px] sm:p-[10px] shadow-[0_22px_50px_rgba(0,0,0,0.72)]"
            style={{
              background:
                'linear-gradient(145deg, #9A6338 0%, #6B3E1E 42%, #472510 100%)',
              boxShadow:
                '0 20px 44px rgba(0,0,0,0.68), inset 0 2px 3px rgba(255,222,175,0.45), inset 0 -3px 6px rgba(20,9,3,0.75)',
            }}
          >
            {/* Brass Corner Accents */}
            <span className="pointer-events-none absolute top-1.5 left-1.5 w-2 h-2 rounded-full bg-gradient-to-br from-[#FDE68A] to-[#B45309] shadow" />
            <span className="pointer-events-none absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-gradient-to-br from-[#FDE68A] to-[#B45309] shadow" />
            <span className="pointer-events-none absolute bottom-1.5 left-1.5 w-2 h-2 rounded-full bg-gradient-to-br from-[#FDE68A] to-[#B45309] shadow" />
            <span className="pointer-events-none absolute bottom-1.5 right-1.5 w-2 h-2 rounded-full bg-gradient-to-br from-[#FDE68A] to-[#B45309] shadow" />

            {/* Inner Wooden Bevel + 15x15 SVG Board */}
            <div className="w-full h-full rounded-[15px] overflow-hidden border-[2px] border-[#381C0B] bg-[#FBF4E4] shadow-inner">
              <svg viewBox="0 0 15 15" className="w-full h-full block">
                <defs>
                  {/* Subtle wood & parchment board texture */}
                  <linearGradient id="boardIvory" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#FFFDF7" />
                    <stop offset="100%" stopColor="#F3E5CA" />
                  </linearGradient>
                  <radialGradient id="tokenGloss" cx="35%" cy="28%" r="68%">
                    <stop offset="0%" stopColor="rgba(255,255,255,0.88)" />
                    <stop offset="35%" stopColor="rgba(255,255,255,0.2)" />
                    <stop offset="100%" stopColor="rgba(0,0,0,0.3)" />
                  </radialGradient>
                  <filter id="tokenDropShadow" x="-30%" y="-30%" width="160%" height="160%">
                    <feDropShadow dx="0" dy="0.09" stdDeviation="0.07" floodColor="#1A0D06" floodOpacity="0.52" />
                  </filter>
                </defs>

                {/* Ivory Board Surface */}
                <rect x="0" y="0" width="15" height="15" fill="url(#boardIvory)" />

                {/* 4 Colored Home Yards with Recessed White Inner Court */}
                {(
                  [
                    { color: 'red' as LudoColor, x: 0, y: 0 },
                    { color: 'blue' as LudoColor, x: 9, y: 0 },
                    { color: 'green' as LudoColor, x: 9, y: 9 },
                    { color: 'yellow' as LudoColor, x: 0, y: 9 },
                  ] as const
                ).map(({ color, x, y }) => {
                  const th = COLOR_THEME[color];
                  return (
                    <g key={color}>
                      <rect
                        x={x}
                        y={y}
                        width="6"
                        height="6"
                        fill={th.boardBg}
                        stroke="#4A2B16"
                        strokeWidth="0.09"
                      />
                      {/* Carved inner wooden-ivory yard court */}
                      <rect
                        x={x + 0.72}
                        y={y + 0.72}
                        width="4.56"
                        height="4.56"
                        rx="0.55"
                        fill="#FFFBF2"
                        stroke={th.dark}
                        strokeWidth="0.08"
                      />
                      {/* 4 Glossy Recessed Token Wells */}
                      {YARD_SLOTS[color].map(([r, c], idx) => (
                        <g key={idx}>
                          <circle
                            cx={c}
                            cy={r}
                            r="0.56"
                            fill={th.fill}
                            fillOpacity="0.18"
                            stroke={th.fill}
                            strokeWidth="0.08"
                          />
                          <circle
                            cx={c}
                            cy={r}
                            r="0.32"
                            fill="#FFFDF8"
                            stroke={th.fill}
                            strokeOpacity="0.45"
                            strokeWidth="0.04"
                          />
                        </g>
                      ))}
                    </g>
                  );
                })}

                {/* Outer 52-Tile Cross Path */}
                {OUTER_PATH.map(([r, c], idx) => {
                  const isSafe = SAFE_TILES.has(idx);
                  const startFill =
                    idx === 0
                      ? COLOR_THEME.red.fill
                      : idx === 13
                        ? COLOR_THEME.blue.fill
                        : idx === 26
                          ? COLOR_THEME.green.fill
                          : idx === 39
                            ? COLOR_THEME.yellow.fill
                            : null;
                  return (
                    <g key={`track-${idx}`}>
                      <rect
                        x={c}
                        y={r}
                        width="1"
                        height="1"
                        fill={startFill || (isSafe ? '#FDECC8' : '#FFFDF8')}
                        stroke="#8B6849"
                        strokeWidth="0.05"
                      />
                      {isSafe && (
                        <text
                          x={c + 0.5}
                          y={r + 0.7}
                          textAnchor="middle"
                          fontSize="0.58"
                          fill={startFill ? '#FFFDF8' : '#B45309'}
                          style={{ pointerEvents: 'none', userSelect: 'none' }}
                        >
                          ★
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Colored Home Columns (5 tiles leading into the center crown) */}
                {(Object.keys(HOME_COLUMNS) as LudoColor[]).map((color) =>
                  HOME_COLUMNS[color].slice(0, 5).map(([r, c], idx) => (
                    <rect
                      key={`home-${color}-${idx}`}
                      x={c}
                      y={r}
                      width="1"
                      height="1"
                      fill={COLOR_THEME[color].laneBg}
                      stroke="#7C583B"
                      strokeWidth="0.05"
                    />
                  ))
                )}

                {/* Center Home Crown Triangles */}
                <polygon points="6,6 9,6 7.5,7.5" fill={COLOR_THEME.blue.boardBg} stroke="#4A2B16" strokeWidth="0.06" />
                <polygon points="9,6 9,9 7.5,7.5" fill={COLOR_THEME.green.boardBg} stroke="#4A2B16" strokeWidth="0.06" />
                <polygon points="9,9 6,9 7.5,7.5" fill={COLOR_THEME.yellow.boardBg} stroke="#4A2B16" strokeWidth="0.06" />
                <polygon points="6,9 6,6 7.5,7.5" fill={COLOR_THEME.red.boardBg} stroke="#4A2B16" strokeWidth="0.06" />

                {/* Center Royal Emblem */}
                <circle
                  cx="7.5"
                  cy="7.5"
                  r="0.54"
                  fill="#FFF8E1"
                  stroke="#B45309"
                  strokeWidth="0.09"
                />
                <text
                  x="7.5"
                  y="7.72"
                  textAnchor="middle"
                  fontSize="0.58"
                  fill="#B45309"
                  style={{ pointerEvents: 'none' }}
                >
                  ♛
                </text>

                {/* Capture Burst Ring */}
                {captureBurstTile && (
                  <g>
                    <circle
                      cx={captureBurstTile[0]}
                      cy={captureBurstTile[1]}
                      r="0.72"
                      fill="rgba(239, 68, 68, 0.25)"
                      stroke="#F5C542"
                      strokeWidth="0.12"
                      className="rivo-token-pulse"
                    />
                  </g>
                )}

                {/* Finish Sparkle Ring */}
                {finishBurst && (
                  <circle
                    cx="7.5"
                    cy="7.5"
                    r="1.35"
                    fill="rgba(245, 197, 66, 0.2)"
                    stroke="#F5C542"
                    strokeWidth="0.14"
                    className="rivo-token-pulse"
                  />
                )}

                {/* Glossy Beveled Hopping Tokens */}
                {renderedTokens.map((tok) => {
                  const th = COLOR_THEME[tok.color];
                  const liftY = tok.lifted ? -0.32 : 0;
                  const scale = tok.lifted ? 1.14 : tok.canMove ? 1.08 : 1;

                  return (
                    <g
                      key={`${tok.uid}-${tok.tokenIndex}`}
                      onClick={() => {
                        if (tok.canMove) {
                          triggerHaptic(16);
                          void onMoveToken(tok.tokenIndex);
                        }
                      }}
                      style={{
                        cursor: tok.canMove ? 'pointer' : 'default',
                        transition: 'transform 115ms cubic-bezier(0.34, 1.56, 0.64, 1)',
                        transform: `translate(${tok.x}px, ${tok.y}px)`,
                      }}
                    >
                      {/* Glowing Movable Selection Halo */}
                      {tok.canMove && (
                        <>
                          <circle
                            cx={0}
                            cy={0}
                            r="0.58"
                            fill="rgba(245, 197, 66, 0.28)"
                            stroke="#F5C542"
                            strokeWidth="0.1"
                            className="rivo-token-pulse"
                          />
                          {/* Generous invisible hit area for effortless finger tapping */}
                          <circle cx={0} cy={0} r="0.68" fill="transparent" />
                        </>
                      )}

                      {/* Soft Contact Shadow on Board (shrinks slightly when token hops upward) */}
                      <ellipse
                        cx={0}
                        cy={0.26}
                        rx={tok.lifted ? 0.28 : 0.34}
                        ry={tok.lifted ? 0.1 : 0.13}
                        fill="rgba(22, 10, 4, 0.42)"
                      />

                      {/* Glossy Beveled Pawn Body */}
                      <g
                        filter="url(#tokenDropShadow)"
                        style={{
                          transform: `translateY(${liftY}px) scale(${scale})`,
                          transition: 'transform 95ms ease-out',
                        }}
                      >
                        {/* Outer dark bevel base */}
                        <circle
                          cx={0}
                          cy={0}
                          r="0.39"
                          fill={th.dark}
                          stroke={tok.canMove ? '#FEF08A' : '#FFFDF8'}
                          strokeWidth={tok.canMove ? 0.08 : 0.055}
                        />
                        {/* Rich colored dome */}
                        <circle cx={0} cy={-0.02} r="0.32" fill={th.fill} />
                        {/* Specular gloss overlay */}
                        <circle cx={0} cy={-0.02} r="0.32" fill="url(#tokenGloss)" />
                        {/* Inner white royal ring */}
                        <circle
                          cx={0}
                          cy={-0.03}
                          r="0.15"
                          fill="#FFFDF8"
                          fillOpacity="0.92"
                        />
                        <circle cx={0} cy={-0.03} r="0.075" fill={th.fill} />
                      </g>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (Blue Top, Green Bottom) */}
        <div className="w-[26%] min-w-[146px] max-w-[248px] h-full py-1.5 flex flex-col justify-between gap-2 shrink-0">
          {renderSeatPanel('blue', 'right')}

          {/* Turn Prompt Indicator */}
          <div className="rounded-xl bg-[#160E09]/85 border border-[#6E482C]/55 px-2.5 py-2 text-center shadow-inner">
            <p className="text-[10px] uppercase tracking-wider font-extrabold text-amber-300/80">
              {ludo.phase === 'FINISHED'
                ? 'Match Complete'
                : isMyTurn
                  ? ludo.phase === 'ROLL'
                    ? 'Your Turn — Roll!'
                    : 'Tap a Glowing Token'
                  : `${activePlayer?.username || 'Player'}'s Turn`}
            </p>
            <p className="mt-0.5 text-[10px] font-mono-num text-amber-100/75">
              Auto-play in {Math.ceil(remainingSec)}s
            </p>
          </div>

          {renderSeatPanel('green', 'right')}
        </div>
      </div>

      {/* VICTORY SCREEN WITH CONFETTI & RIVO COINS PRIZE */}
      {!hideFinishCard && ludo.phase === 'FINISHED' && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-hidden">
          {/* Confetti Rain */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            {CONFETTI_PIECES.map((c) => (
              <span
                key={c.id}
                className="rivo-confetti-piece absolute top-0 rounded-sm"
                style={{
                  left: c.left,
                  width: `${c.size}px`,
                  height: `${Math.round(c.size * 1.4)}px`,
                  backgroundColor: c.color,
                  animationDelay: c.delay,
                  animationDuration: c.duration,
                }}
              />
            ))}
          </div>

          <div className="relative z-10 w-full max-w-sm rounded-3xl bg-gradient-to-b from-[#23160E] to-[#120B07] border border-[#F5C542]/60 p-5 text-center shadow-[0_24px_60px_rgba(0,0,0,0.8)] space-y-4">
            <div className="flex flex-col items-center gap-2">
              <div className="relative">
                <span className="absolute -top-4 left-1/2 -translate-x-1/2 text-[#F5C542]">
                  <Crown className="w-7 h-7 fill-[#F5C542]" />
                </span>
                <RivoAvatar
                  name={winnerPlayer?.username || winnerName || 'Champion'}
                  src={winnerPlayer?.avatarUrl || ''}
                  frameId={winnerPlayer?.frameId || 'none'}
                  size="lg"
                />
              </div>

              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F5C542]/18 border border-[#F5C542]/45 text-[11px] font-extrabold text-[#FFE28A]">
                <Sparkles className="w-3.5 h-3.5 text-[#F5C542]" />
                <span>
                  {ludo.winnerUid === myUid ? 'Victory!' : 'Match Finished'}
                </span>
              </div>

              <h3 className="text-xl font-black text-white">
                {winnerName || winnerPlayer?.username || 'Winner'} Wins!
              </h3>
            </div>

            {/* RIVO Coins Prize Card */}
            <div className="rounded-2xl bg-[#1A120A] border border-[#F5C542]/40 px-4 py-3 flex items-center justify-between">
              <span className="text-xs font-bold text-amber-100/80 flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-[#F5C542]" />
                <span>RIVO Coins Prize</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-lg font-mono-num tabular-nums font-black text-[#F5C542]">
                <CoinIcon size="sm" />
                <span>
                  +{(totalWonCoins > 0 ? totalWonCoins : prizePoolCoins).toLocaleString()}
                </span>
              </span>
            </div>

            {mode === 'FREE' && streakBonusCoins > 0 && (
              <p className="text-[11px] font-bold text-emerald-300">
                Includes +{streakBonusCoins} Win-Streak Bonus Coins!
              </p>
            )}

            {/* Actions */}
            <div className="flex items-center gap-2.5 pt-1">
              {onPlayAgain && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onPlayAgain}
                  className="flex-1 min-h-[48px] px-4 rounded-xl bg-gradient-to-r from-[#F5C542] via-[#F59E0B] to-[#F5C542] text-[#140D08] text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" />
                  <span>Play Again</span>
                </button>
              )}
              <button
                type="button"
                onClick={onExit}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#241811] hover:bg-[#322218] border border-[#6E482C]/60 text-amber-100 text-sm font-bold cursor-pointer transition"
              >
                Back to Hub
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
