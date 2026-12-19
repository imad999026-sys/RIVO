import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Dices, Sparkles } from 'lucide-react';
import { playGameCue, triggerHaptic } from '../../../lib/sound';
import { getOptionalGameUiTexture } from './boardTextures';
import type { LudoColor, LudoStateView } from '../LudoRoyaleBoard';
import type { PortraitBoardPlayer } from './PortraitPlayerCard';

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
  red: [[1.9, 1.9], [1.9, 4.1], [4.1, 1.9], [4.1, 4.1]],
  blue: [[1.9, 10.9], [1.9, 13.1], [4.1, 10.9], [4.1, 13.1]],
  green: [[10.9, 10.9], [10.9, 13.1], [13.1, 10.9], [13.1, 13.1]],
  yellow: [[10.9, 1.9], [10.9, 4.1], [13.1, 1.9], [13.1, 4.1]],
};

const HOME_FINISH_POS: Record<LudoColor, [number, number]> = {
  red: [7.5, 6.6],
  blue: [6.6, 7.5],
  green: [7.5, 8.4],
  yellow: [8.4, 7.5],
};

export const LUDO_COLOR_PALETTE: Record<
  LudoColor,
  {
    fill: string;
    dark: string;
    light: string;
    rim: string;
    baseBg: string;
    laneBg: string;
    accent: string;
  }
> = {
  red: {
    fill: '#DC2626',
    dark: '#7F1D1D',
    light: '#FCA5A5',
    rim: '#FECACA',
    baseBg: '#B91C1C',
    laneBg: '#EF4444',
    accent: '#EF4444',
  },
  blue: {
    fill: '#2563EB',
    dark: '#1E3A8A',
    light: '#93C5FD',
    rim: '#BFDBFE',
    baseBg: '#1D4ED8',
    laneBg: '#3B82F6',
    accent: '#3B82F6',
  },
  green: {
    fill: '#16A34A',
    dark: '#14532D',
    light: '#86EFAC',
    rim: '#BBF7D0',
    baseBg: '#15803D',
    laneBg: '#22C55E',
    accent: '#22C55E',
  },
  yellow: {
    fill: '#EAB308',
    dark: '#854D0E',
    light: '#FEF08A',
    rim: '#FEF9C3',
    baseBg: '#CA8A04',
    laneBg: '#FACC15',
    accent: '#F5C542',
  },
};

function getTokenCenter(color: LudoColor, pos: number, tokenIdx: number): [number, number] {
  if (pos === -1) {
    const [r, c] = YARD_SLOTS[color][tokenIdx % 4];
    return [c, r];
  }
  if (pos >= 57) {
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

function RollingDie3D({
  value,
  rolling,
  highlight,
}: {
  value: number;
  rolling: boolean;
  highlight: boolean;
}) {
  const safeVal = Math.max(1, Math.min(6, value || 6));
  const pips = DICE_PIPS[safeVal] || DICE_PIPS[6];

  return (
    <div
      className="relative w-12 h-12 shrink-0 flex items-center justify-center"
      style={{ perspective: '240px' }}
    >
      <div
        className="w-11 h-11 rounded-2xl transition-transform duration-150"
        style={{
          transform: rolling
            ? 'rotateX(340deg) rotateY(420deg) scale(1.12)'
            : 'rotateX(8deg) rotateY(-8deg)',
          transformStyle: 'preserve-3d',
          filter: highlight
            ? 'drop-shadow(0 0 12px rgba(245,197,66,0.75)) drop-shadow(0 6px 8px rgba(0,0,0,0.5))'
            : 'drop-shadow(0 6px 8px rgba(0,0,0,0.55))',
        }}
      >
        <svg viewBox="0 0 100 100" className="w-full h-full">
          <defs>
            <linearGradient id="portraitIvoryDie" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="50%" stopColor="#F6ECD9" />
              <stop offset="100%" stopColor="#D6C29D" />
            </linearGradient>
            <linearGradient id="portraitDieEdge" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#FFFDF8" />
              <stop offset="100%" stopColor="#9A835C" />
            </linearGradient>
          </defs>
          <rect
            x="4"
            y="4"
            width="92"
            height="92"
            rx="22"
            fill="url(#portraitIvoryDie)"
            stroke="url(#portraitDieEdge)"
            strokeWidth="4"
          />
          <rect
            x="11"
            y="10"
            width="78"
            height="28"
            rx="14"
            fill="rgba(255,255,255,0.55)"
          />
          {pips.map(([cx, cy], idx) => (
            <g key={idx}>
              <circle
                cx={cx}
                cy={cy + 1.5}
                r="8.4"
                fill="rgba(255,255,255,0.65)"
              />
              <circle
                cx={cx}
                cy={cy}
                r="8.2"
                fill={safeVal === 6 || safeVal === 1 ? '#B91C1C' : '#1E293B'}
              />
              <circle
                cx={cx - 2.3}
                cy={cy - 2.3}
                r="2.2"
                fill="rgba(255,255,255,0.35)"
              />
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

interface PortraitLudoBoardProps {
  players: PortraitBoardPlayer[];
  ludo: LudoStateView;
  myUid: string;
  isMyTurn: boolean;
  busy: boolean;
  exitRule?: 'SIX_ONLY' | 'ONE_OR_SIX';
  fastCaptureBonus?: boolean;
  onAction: (type: string, extra?: Record<string, unknown>) => Promise<void> | void;
}

export function PortraitLudoBoard({
  players,
  ludo,
  myUid,
  isMyTurn,
  busy,
  exitRule,
  fastCaptureBonus,
  onAction,
}: PortraitLudoBoardProps) {
  const [rollingAnim, setRollingAnim] = useState(false);
  const [displayDice, setDisplayDice] = useState<number>(ludo.diceValue || 6);
  const [hopAnim, setHopAnim] = useState<{
    uid: string;
    tokenIndex: number;
    pos: number;
    lifting: boolean;
  } | null>(null);

  const lastSeqRef = useRef<number>(ludo.lastMove?.seq || 0);
  const lastRollCountRef = useRef<number>(ludo.rollCount || 0);
  const optionalBgUrl = useMemo(() => getOptionalGameUiTexture('bg_ludo'), []);

  // Animate dice tumble whenever rollCount increments (including opponent rolls!)
  useEffect(() => {
    if (ludo.rollCount === lastRollCountRef.current) {
      if (ludo.diceValue) setDisplayDice(ludo.diceValue);
      return;
    }
    lastRollCountRef.current = ludo.rollCount;
    setRollingAnim(true);
    playGameCue('dice');

    let step = 0;
    const interval = window.setInterval(() => {
      step += 1;
      setDisplayDice(((step * 5 + Math.floor(Math.random() * 6)) % 6) + 1);
      if (step >= 7) {
        window.clearInterval(interval);
        setDisplayDice(ludo.diceValue || 6);
        setRollingAnim(false);
      }
    }, 60);

    return () => window.clearInterval(interval);
  }, [ludo.rollCount, ludo.diceValue]);

  // Animate token hopping square-by-square when lastMove updates
  useEffect(() => {
    const mv = ludo.lastMove;
    if (!mv || mv.seq === lastSeqRef.current) return;
    lastSeqRef.current = mv.seq;

    const steps: number[] = [];
    if (mv.fromPos === -1 && mv.toPos >= 0) {
      steps.push(0);
      for (let p = 1; p <= mv.toPos; p++) steps.push(p);
    } else if (mv.toPos > mv.fromPos) {
      for (let p = mv.fromPos + 1; p <= mv.toPos; p++) steps.push(p);
    } else {
      steps.push(mv.toPos);
    }

    if (steps.length === 0) return;
    let cancelled = false;
    const timers: number[] = [];

    steps.forEach((stepPos, idx) => {
      const tStart = window.setTimeout(() => {
        if (cancelled) return;
        setHopAnim({ uid: mv.uid, tokenIndex: mv.tokenIndex, pos: stepPos, lifting: true });
        playGameCue('hop');
      }, idx * 145);

      const tLand = window.setTimeout(() => {
        if (cancelled) return;
        setHopAnim({ uid: mv.uid, tokenIndex: mv.tokenIndex, pos: stepPos, lifting: false });
      }, idx * 145 + 95);

      timers.push(tStart, tLand);
    });

    const tEnd = window.setTimeout(() => {
      if (cancelled) return;
      setHopAnim(null);
      if (mv.captured && mv.captured.length > 0) {
        playGameCue('capture');
        triggerHaptic(28);
      } else if (mv.reachedHome) {
        playGameCue('win');
        triggerHaptic(22);
      }
    }, steps.length * 145 + 120);
    timers.push(tEnd);

    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [ludo.lastMove]);

  const canRoll = isMyTurn && ludo.phase === 'ROLL' && !busy && !rollingAnim;
  const canMove = isMyTurn && ludo.phase === 'MOVE' && !busy;
  const movableSet = useMemo(
    () => new Set<number>(canMove ? ludo.movableTokenIndices : []),
    [canMove, ludo.movableTokenIndices]
  );

  const handleRoll = async () => {
    if (!canRoll) return;
    setRollingAnim(true);
    playGameCue('dice');
    triggerHaptic(16);
    await onAction('ROLL');
  };

  const handleTokenTap = async (tokenIndex: number) => {
    if (!movableSet.has(tokenIndex)) return;
    playGameCue('move');
    triggerHaptic(14);
    await onAction('MOVE', { tokenIndex });
  };

  // Compute rendered tokens & stack offsets so overlapping pieces stay cleanly separated
  const renderedTokens = useMemo(() => {
    const raw: {
      key: string;
      uid: string;
      tokenIndex: number;
      color: LudoColor;
      x: number;
      y: number;
      pos: number;
      lifting: boolean;
      movable: boolean;
    }[] = [];

    players.forEach((p) => {
      const color = (ludo.colorsByUid[p.uid] || p.color || 'red') as LudoColor;
      const arr = ludo.tokensByUid[p.uid] || [-1, -1, -1, -1];
      arr.forEach((serverPos, idx) => {
        const isHopping =
          hopAnim && hopAnim.uid === p.uid && hopAnim.tokenIndex === idx;
        const pos = isHopping ? hopAnim.pos : serverPos;
        const [x, y] = getTokenCenter(color, pos, idx);
        raw.push({
          key: `${p.uid}-${idx}`,
          uid: p.uid,
          tokenIndex: idx,
          color,
          x,
          y,
          pos,
          lifting: Boolean(isHopping && hopAnim?.lifting),
          movable: p.uid === myUid && movableSet.has(idx),
        });
      });
    });

    const buckets = new Map<string, typeof raw>();
    raw.forEach((t) => {
      const bk = `${Math.round(t.x * 10)}_${Math.round(t.y * 10)}`;
      const list = buckets.get(bk) || [];
      list.push(t);
      buckets.set(bk, list);
    });

    const clusterOffsets: [number, number][] = [
      [-0.17, -0.14],
      [0.17, -0.14],
      [-0.17, 0.16],
      [0.17, 0.16],
    ];

    return raw.map((t) => {
      const bk = `${Math.round(t.x * 10)}_${Math.round(t.y * 10)}`;
      const group = buckets.get(bk) || [t];
      if (group.length <= 1 || t.pos === -1 || t.pos >= 57) {
        return { ...t, ox: 0, oy: 0, scale: 1 };
      }
      const idxInGroup = group.findIndex((item) => item.key === t.key);
      const [ox, oy] = clusterOffsets[idxInGroup % 4];
      return { ...t, ox, oy, scale: 0.84 };
    });
  }, [players, ludo.colorsByUid, ludo.tokensByUid, hopAnim, myUid, movableSet]);

  const activePlayer = players[ludo.turnIndex % Math.max(1, players.length)];

  return (
    <div className="w-full flex flex-col items-center gap-2">
      {/* FULL-WIDTH SQUARE WOODEN LUDO BOARD */}
      <div
        className="relative w-full aspect-square max-h-[54dvh] max-w-[54dvh] rounded-[20px] p-[9px] shadow-[0_18px_42px_rgba(0,0,0,0.75)]"
        style={{
          background:
            'linear-gradient(145deg, #6E411F 0%, #4A2811 45%, #2D1709 100%)',
          boxShadow:
            '0 18px 40px rgba(0,0,0,0.78), inset 0 2px 3px rgba(255,214,153,0.35), inset 0 -3px 6px rgba(0,0,0,0.65)',
        }}
      >
        {/* Brass corner studs on wooden frame */}
        <span className="pointer-events-none absolute top-1.5 left-1.5 w-1.5 h-1.5 rounded-full bg-amber-300/80 shadow" />
        <span className="pointer-events-none absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-amber-300/80 shadow" />
        <span className="pointer-events-none absolute bottom-1.5 left-1.5 w-1.5 h-1.5 rounded-full bg-amber-300/80 shadow" />
        <span className="pointer-events-none absolute bottom-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-amber-300/80 shadow" />

        {/* Inner Board Surface */}
        <div
          className="relative w-full h-full rounded-[13px] overflow-hidden border border-[#241307]"
          style={{
            backgroundColor: '#FBF5E6',
            backgroundImage: optionalBgUrl ? `url(${optionalBgUrl})` : undefined,
            backgroundSize: 'cover',
            boxShadow: 'inset 0 2px 10px rgba(45,23,9,0.35)',
          }}
        >
          <svg
            viewBox="0 0 15 15"
            className="w-full h-full block"
            aria-label="Ludo Royale Board"
          >
            <defs>
              <linearGradient id="boardGloss" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="rgba(255,255,255,0.22)" />
                <stop offset="45%" stopColor="rgba(255,255,255,0.03)" />
                <stop offset="100%" stopColor="rgba(0,0,0,0.08)" />
              </linearGradient>
              <filter id="tokenDropShadow" x="-40%" y="-40%" width="180%" height="180%">
                <feDropShadow dx="0" dy="0.12" stdDeviation="0.09" floodColor="#000000" floodOpacity="0.45" />
              </filter>
            </defs>

            {/* Warm Ivory Track Base */}
            <rect x="0" y="0" width="15" height="15" fill="#FBF5E6" />

            {/* 52 Track Tiles */}
            {OUTER_PATH.map(([r, c], idx) => {
              let fill = '#FAF3E1';
              if (idx === 0) fill = LUDO_COLOR_PALETTE.red.laneBg;
              else if (idx === 13) fill = LUDO_COLOR_PALETTE.blue.laneBg;
              else if (idx === 26) fill = LUDO_COLOR_PALETTE.green.laneBg;
              else if (idx === 39) fill = LUDO_COLOR_PALETTE.yellow.laneBg;
              const isSafe = SAFE_TILES.has(idx);
              return (
                <g key={`tile-${idx}`}>
                  <rect
                    x={c}
                    y={r}
                    width="1"
                    height="1"
                    fill={fill}
                    stroke="#C7B293"
                    strokeWidth="0.045"
                  />
                  {isSafe && (
                    <path
                      d="M0.5 0.16 L0.6 0.39 L0.84 0.41 L0.65 0.57 L0.71 0.81 L0.5 0.68 L0.29 0.81 L0.35 0.57 L0.16 0.41 L0.4 0.39 Z"
                      transform={`translate(${c}, ${r})`}
                      fill={
                        idx === 0 || idx === 13 || idx === 26 || idx === 39
                          ? 'rgba(255,255,255,0.88)'
                          : '#D97706'
                      }
                      opacity={0.9}
                    />
                  )}
                </g>
              );
            })}

            {/* 4 Colored Home Columns */}
            {(Object.keys(HOME_COLUMNS) as LudoColor[]).map((color) =>
              HOME_COLUMNS[color].slice(0, 5).map(([r, c], idx) => (
                <rect
                  key={`lane-${color}-${idx}`}
                  x={c}
                  y={r}
                  width="1"
                  height="1"
                  fill={LUDO_COLOR_PALETTE[color].laneBg}
                  stroke="#C7B293"
                  strokeWidth="0.045"
                />
              ))
            )}

            {/* 4 Colored Home Yards with Recessed White Pads */}
            {(
              [
                { color: 'red' as LudoColor, x: 0, y: 0 },
                { color: 'blue' as LudoColor, x: 9, y: 0 },
                { color: 'green' as LudoColor, x: 9, y: 9 },
                { color: 'yellow' as LudoColor, x: 0, y: 9 },
              ] as const
            ).map(({ color, x, y }) => {
              const pal = LUDO_COLOR_PALETTE[color];
              return (
                <g key={`yard-${color}`}>
                  <rect
                    x={x}
                    y={y}
                    width="6"
                    height="6"
                    fill={pal.baseBg}
                    stroke="#4A2811"
                    strokeWidth="0.08"
                  />
                  <rect
                    x={x + 0.72}
                    y={y + 0.72}
                    width="4.56"
                    height="4.56"
                    rx="0.55"
                    fill="#FFFDF7"
                    stroke="rgba(0,0,0,0.16)"
                    strokeWidth="0.06"
                  />
                  {YARD_SLOTS[color].map(([sr, sc], sIdx) => (
                    <g key={`slot-${color}-${sIdx}`}>
                      <circle
                        cx={sc}
                        cy={sr}
                        r="0.62"
                        fill={pal.fill}
                        opacity="0.16"
                      />
                      <circle
                        cx={sc}
                        cy={sr}
                        r="0.54"
                        fill="#F8EFE0"
                        stroke={pal.fill}
                        strokeWidth="0.1"
                      />
                    </g>
                  ))}
                </g>
              );
            })}

            {/* Center 3x3 Home Finish Triangles */}
            <g>
              <polygon points="6,6 9,6 7.5,7.5" fill={LUDO_COLOR_PALETTE.blue.fill} stroke="#4A2811" strokeWidth="0.06" />
              <polygon points="9,6 9,9 7.5,7.5" fill={LUDO_COLOR_PALETTE.green.fill} stroke="#4A2811" strokeWidth="0.06" />
              <polygon points="9,9 6,9 7.5,7.5" fill={LUDO_COLOR_PALETTE.yellow.fill} stroke="#4A2811" strokeWidth="0.06" />
              <polygon points="6,9 6,6 7.5,7.5" fill={LUDO_COLOR_PALETTE.red.fill} stroke="#4A2811" strokeWidth="0.06" />
              <circle cx="7.5" cy="7.5" r="0.52" fill="#FFFDF5" stroke="#D97706" strokeWidth="0.09" />
              <path
                d="M7.22 7.66 L7.28 7.36 L7.42 7.52 L7.5 7.32 L7.58 7.52 L7.72 7.36 L7.78 7.66 Z"
                fill="#D97706"
              />
            </g>

            {/* Subtle overhead reflection gloss */}
            <rect x="0" y="0" width="15" height="15" fill="url(#boardGloss)" pointerEvents="none" />

            {/* Glossy Beveled Tokens with Soft Shadows & Square-by-Square Hop */}
            {renderedTokens.map((tok) => {
              const pal = LUDO_COLOR_PALETTE[tok.color];
              const cx = tok.x + tok.ox;
              const cy = tok.y + tok.oy;
              const liftY = tok.lifting ? -0.34 : 0;
              const r = 0.37 * tok.scale * (tok.lifting ? 1.12 : 1);

              return (
                <g
                  key={tok.key}
                  onClick={() => tok.movable && void handleTokenTap(tok.tokenIndex)}
                  style={{
                    cursor: tok.movable ? 'pointer' : 'default',
                    transition: 'transform 130ms cubic-bezier(0.22, 1, 0.36, 1)',
                    transform: `translate(${cx}px, ${cy}px)`,
                  }}
                >
                  {/* Animated selection pulse ring for movable tokens */}
                  {tok.movable && (
                    <circle
                      cx={0}
                      cy={0}
                      r={0.56}
                      fill="rgba(250,204,21,0.28)"
                      stroke="#FDE047"
                      strokeWidth="0.1"
                    >
                      <animate
                        attributeName="r"
                        values="0.46;0.62;0.46"
                        dur="0.9s"
                        repeatCount="indefinite"
                      />
                    </circle>
                  )}

                  {/* Ground contact shadow */}
                  <ellipse
                    cx={0}
                    cy={0.14}
                    rx={r * (tok.lifting ? 0.72 : 0.95)}
                    ry={r * (tok.lifting ? 0.42 : 0.6)}
                    fill="rgba(0,0,0,0.38)"
                  />

                  {/* 3D Beveled Glossy Pawn */}
                  <g
                    style={{
                      transform: `translateY(${liftY}px)`,
                      transition: 'transform 95ms ease-out',
                    }}
                    filter="url(#tokenDropShadow)"
                  >
                    {/* Outer dark base rim */}
                    <circle cx={0} cy={0} r={r} fill={pal.dark} />
                    {/* Mid vibrant body */}
                    <circle cx={0} cy={-0.03} r={r * 0.86} fill={pal.fill} />
                    {/* White ring collar */}
                    <circle
                      cx={0}
                      cy={-0.05}
                      r={r * 0.62}
                      fill="none"
                      stroke="rgba(255,255,255,0.72)"
                      strokeWidth="0.065"
                    />
                    {/* Inner glossy dome */}
                    <circle cx={0} cy={-0.06} r={r * 0.48} fill={pal.light} opacity="0.65" />
                    {/* Specular reflection dot */}
                    <ellipse
                      cx={-r * 0.24}
                      cy={-r * 0.28}
                      rx={r * 0.22}
                      ry={r * 0.13}
                      transform="rotate(-28)"
                      fill="rgba(255,255,255,0.85)"
                    />
                  </g>

                  {/* Generous invisible hit area for mobile taps */}
                  {tok.movable && (
                    <circle cx={0} cy={0} r={0.68} fill="transparent" />
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* COMPACT LIVE STATUS + 3D DICE + BIG ROLL BUTTON */}
      <div className="w-full px-1 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <RollingDie3D
            value={displayDice}
            rolling={rollingAnim}
            highlight={canRoll || (isMyTurn && ludo.phase === 'MOVE')}
          />
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold text-amber-200 truncate">
              {canRoll
                ? 'Your turn — Roll the dice!'
                : canMove
                  ? `Rolled ${ludo.diceValue}! Tap a glowing token`
                  : `${activePlayer?.username || 'Player'}'s turn`}
            </p>
            <p className="text-[10px] text-slate-300/85 truncate">
              {ludo.lastAction || 'First player to bring all 4 tokens home wins.'}
            </p>
            {(exitRule || fastCaptureBonus) && (
              <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                {exitRule && (
                  <span className="px-1.5 py-0.5 rounded bg-white/10 text-[9px] font-bold text-slate-200">
                    Exit: {exitRule === 'ONE_OR_SIX' ? '1 or 6' : '6 Only'}
                  </span>
                )}
                {fastCaptureBonus && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-[9px] font-bold text-emerald-200">
                    Capture +Turn
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Big tactile Roll button (or quick token picker when in MOVE phase) */}
        {canMove && ludo.movableTokenIndices.length === 1 ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleTokenTap(ludo.movableTokenIndices[0])}
            className="shrink-0 h-12 px-5 rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-600 text-slate-950 font-black text-sm tracking-wide shadow-[0_8px_22px_rgba(16,185,129,0.45)] border border-emerald-200/70 flex items-center gap-1.5 cursor-pointer active:scale-95"
          >
            <Sparkles className="w-4 h-4" />
            <span>MOVE</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={!canRoll}
            onClick={() => void handleRoll()}
            className={`shrink-0 h-12 px-5 rounded-2xl font-black text-sm tracking-wide border flex items-center gap-1.5 transition active:scale-95 ${
              canRoll
                ? 'bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 text-slate-950 border-amber-100/80 shadow-[0_8px_24px_rgba(245,197,66,0.48)] cursor-pointer'
                : 'bg-[#142238] text-slate-400 border-white/10 cursor-not-allowed'
            }`}
          >
            <Dices className="w-4 h-4" />
            <span>{rollingAnim ? '...' : 'ROLL'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
