import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Crown, Zap } from 'lucide-react';
import { playGameCue, triggerHaptic } from '../../lib/sound';
import { RivoAvatar } from '../RivoBrand';
import type { CarromPiece, LiveGameSession } from './types';

interface CarromArenaProps {
  session: LiveGameSession;
  currentUid: string;
  aimGuide: boolean;
  busy: boolean;
  onAction: (payload: Record<string, unknown>) => Promise<void>;
  onOpenUserProfile: (uid: string) => void;
}

const POCKETS = [
  { x: 24, y: 24 },
  { x: 376, y: 24 },
  { x: 24, y: 376 },
  { x: 376, y: 376 },
];

export function CarromArena({
  session,
  currentUid,
  aimGuide,
  busy,
  onAction,
  onOpenUserProfile,
}: CarromArenaProps) {
  const carrom = session.carrom!;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [strikerX, setStrikerX] = useState(200);
  const [aimAngle, setAimAngle] = useState(-Math.PI / 2);
  const [power, setPower] = useState(15);
  const [isDraggingAim, setIsDraggingAim] = useState(false);

  // Physics playback state (server-validated frames)
  const [animPieces, setAnimPieces] = useState<CarromPiece[] | null>(null);
  const [isAnimating, setIsAnimating] = useState(false);
  const lastPlayedShotIdRef = useRef<number>(carrom.shotId ?? 0);

  const activePlayer = session.players[carrom.turnIndex];
  const isMyTurn = activePlayer?.uid === currentUid && session.status === 'PLAYING';
  const mySeatIndex = session.players.findIndex((p) => p.uid === currentUid);
  const baselineY = carrom.turnIndex === 0 ? 332 : 68;

  // Reset default aim direction when turn changes
  useEffect(() => {
    setAimAngle(carrom.turnIndex === 0 ? -Math.PI / 2 : Math.PI / 2);
    setStrikerX(200);
  }, [carrom.turnIndex, carrom.shotId]);

  // Smooth 60fps requestAnimationFrame interpolation over server-authoritative trajectory frames
  useEffect(() => {
    const shotId = carrom.shotId ?? 0;
    const frames = carrom.lastShotFrames;
    if (!shotId || shotId === lastPlayedShotIdRef.current || !frames || frames.length < 2) {
      lastPlayedShotIdRef.current = shotId;
      return;
    }
    lastPlayedShotIdRef.current = shotId;
    setIsAnimating(true);
    playGameCue('strike');
    triggerHaptic(16);

    const pieceTypes = new Map(carrom.pieces.map((p) => [p.id, p.type]));
    const frameDurationMs = 34;
    const totalDurationMs = Math.min(1850, (frames.length - 1) * frameDurationMs);
    const startTs = performance.now();
    let pocketCuePlayed = false;
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTs;
      const tNorm = Math.min(1, elapsed / totalDurationMs);
      const exactIdx = tNorm * (frames.length - 1);
      const idx0 = Math.floor(exactIdx);
      const idx1 = Math.min(frames.length - 1, idx0 + 1);
      const alpha = exactIdx - idx0;

      const f0 = frames[idx0];
      const f1 = frames[idx1];
      const f1Map = new Map(f1.map((p) => [p.id, p]));

      const blended: CarromPiece[] = f0.map((p0) => {
        const p1 = f1Map.get(p0.id) || p0;
        const pocketed = p0.pocketed || (alpha > 0.5 && p1.pocketed);
        return {
          id: p0.id,
          type: pieceTypes.get(p0.id) || 'white',
          x: p0.x + (p1.x - p0.x) * alpha,
          y: p0.y + (p1.y - p0.y) * alpha,
          vx: 0,
          vy: 0,
          pocketed,
        };
      });

      if (!pocketCuePlayed && (carrom.lastPocketedCount ?? 0) > 0 && tNorm > 0.35) {
        pocketCuePlayed = true;
        playGameCue('pocket');
        triggerHaptic(22);
      }

      setAnimPieces(blended);

      if (tNorm < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setAnimPieces(null);
        setIsAnimating(false);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      setAnimPieces(null);
      setIsAnimating(false);
    };
  }, [carrom.shotId, carrom.lastShotFrames, carrom.lastPocketedCount, carrom.pieces]);

  const renderedPieces = animPieces || carrom.pieces;

  const remainingCounts = useMemo(() => {
    const white = carrom.pieces.filter((p) => p.type === 'white' && !p.pocketed).length;
    const black = carrom.pieces.filter((p) => p.type === 'black' && !p.pocketed).length;
    return {
      whiteLeft: white,
      blackLeft: black,
      whitePocketed: 9 - white,
      blackPocketed: 9 - black,
    };
  }, [carrom.pieces]);

  const updateAimFromClientPoint = (clientX: number, clientY: number) => {
    if (!svgRef.current || !isMyTurn || isAnimating) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * 400;
    const y = ((clientY - rect.top) / rect.height) * 400;
    const dx = x - strikerX;
    const dy = y - baselineY;
    if (Math.hypot(dx, dy) > 8) {
      setAimAngle(Math.atan2(dy, dx));
      const distPower = Math.max(5, Math.min(22, Math.round(Math.hypot(dx, dy) / 10)));
      setPower(distPower);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isMyTurn || isAnimating) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingAim(true);
    updateAimFromClientPoint(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isDraggingAim) return;
    updateAimFromClientPoint(e.clientX, e.clientY);
  };

  const handlePointerUp = () => {
    setIsDraggingAim(false);
  };

  const handleStrike = async () => {
    if (!isMyTurn || busy || isAnimating) return;
    triggerHaptic(18);
    await onAction({
      strikerX,
      angleRad: aimAngle,
      power,
    });
  };

  const aimLen = 42 + power * 6.5;
  const aimEndX = Math.max(20, Math.min(380, strikerX + Math.cos(aimAngle) * aimLen));
  const aimEndY = Math.max(20, Math.min(380, baselineY + Math.sin(aimAngle) * aimLen));

  const p0 = session.players[0];
  const p1 = session.players[1];

  return (
    <div className="space-y-3.5">
      {/* Players Scoreboard HUD */}
      <div className="grid grid-cols-2 gap-2.5">
        {[p0, p1].map((p, idx) => {
          if (!p) return null;
          const isTurn = carrom.turnIndex === idx && session.status === 'PLAYING';
          const isWhite = idx === 0;
          const pocketed = isWhite ? remainingCounts.whitePocketed : remainingCounts.blackPocketed;
          const hasQueen = carrom.queenHolder === idx;
          return (
            <div
              key={p.uid}
              className={`rounded-2xl p-3 border transition-all ${
                isTurn
                  ? 'bg-gradient-to-br from-[#0F2442] to-[#0B1424] border-[#38B6FF] shadow-[0_0_20px_rgba(8,127,255,0.25)]'
                  : 'bg-[#0D1522] border-[#24364A]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={p.isBot}
                  onClick={() => !p.isBot && onOpenUserProfile(p.uid)}
                  className={`flex items-center gap-2 min-w-0 text-left ${
                    p.isBot ? 'cursor-default' : 'cursor-pointer group'
                  }`}
                >
                  <RivoAvatar name={p.username} size="xs" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate group-hover:text-[#38B6FF]">
                      {p.username}
                      {p.uid === currentUid ? ' (You)' : ''}
                    </p>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span
                        className={`w-2.5 h-2.5 rounded-full border ${
                          isWhite
                            ? 'bg-[#F5EBD6] border-[#B89A67]'
                            : 'bg-[#1D2432] border-[#64748B]'
                        }`}
                      />
                      <span className="text-[10px] text-[#91A1B5]">
                        {isWhite ? 'White' : 'Black'} · {pocketed}/9
                      </span>
                      {hasQueen && (
                        <Crown className="w-3 h-3 text-rose-400" aria-label="Queen holder" />
                      )}
                    </div>
                  </div>
                </button>

                <div className="text-right shrink-0">
                  <p className="text-base font-bold font-mono-num text-[#38B6FF]">{p.score}</p>
                  {isTurn && (
                    <span className="text-[9px] font-bold uppercase tracking-wider text-emerald-400">
                      Turn
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Realistic Carrom Board & Controls */}
      <div className="grid lg:grid-cols-12 gap-4 items-center">
        <div className="lg:col-span-7 flex flex-col items-center">
          <div className="w-full max-w-[440px] rounded-[26px] p-2.5 bg-gradient-to-br from-[#2C1A12] via-[#171110] to-[#0D0B0E] border-2 border-[#3C2B22] shadow-[0_18px_48px_rgba(0,0,0,0.7)] relative">
            {/* Subtle metallic RIVO rim highlights */}
            <div className="absolute inset-0 rounded-[26px] border border-[#38B6FF]/20 pointer-events-none" />

            <svg
              ref={svgRef}
              viewBox="0 0 400 400"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className={`w-full aspect-square rounded-[18px] select-none touch-none ${
                isMyTurn && !isAnimating ? 'cursor-crosshair' : 'cursor-default'
              }`}
            >
              <defs>
                {/* Tournament maple wood radial gradient */}
                <radialGradient id="carromWood" cx="50%" cy="50%" r="72%">
                  <stop offset="0%" stopColor="#F3DFB9" />
                  <stop offset="68%" stopColor="#DFBE8B" />
                  <stop offset="100%" stopColor="#C39A63" />
                </radialGradient>
                {/* Outer hardwood frame */}
                <linearGradient id="carromFrame" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#261710" />
                  <stop offset="50%" stopColor="#140D0B" />
                  <stop offset="100%" stopColor="#1F1410" />
                </linearGradient>
                {/* Coin gradients */}
                <radialGradient id="whiteCoin" cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stopColor="#FFFFFF" />
                  <stop offset="65%" stopColor="#EFE0BE" />
                  <stop offset="100%" stopColor="#B89B6B" />
                </radialGradient>
                <radialGradient id="blackCoin" cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stopColor="#4B5565" />
                  <stop offset="55%" stopColor="#1A2230" />
                  <stop offset="100%" stopColor="#090D14" />
                </radialGradient>
                <radialGradient id="queenCoin" cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stopColor="#FF6B8A" />
                  <stop offset="60%" stopColor="#C81E4A" />
                  <stop offset="100%" stopColor="#720D28" />
                </radialGradient>
                <radialGradient id="strikerGrad" cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stopColor="#D6F0FF" />
                  <stop offset="45%" stopColor="#38B6FF" />
                  <stop offset="100%" stopColor="#064A9E" />
                </radialGradient>
                <radialGradient id="pocketGrad" cx="50%" cy="50%" r="55%">
                  <stop offset="0%" stopColor="#020305" />
                  <stop offset="78%" stopColor="#0C1119" />
                  <stop offset="100%" stopColor="#2A1D16" />
                </radialGradient>
              </defs>

              {/* Outer Border */}
              <rect x="0" y="0" width="400" height="400" rx="18" fill="url(#carromFrame)" />
              {/* Playing Surface */}
              <rect
                x="14"
                y="14"
                width="372"
                height="372"
                rx="12"
                fill="url(#carromWood)"
                stroke="#6C492A"
                strokeWidth="2.5"
              />
              {/* Subtle inlaid wood border line */}
              <rect
                x="20"
                y="20"
                width="360"
                height="360"
                rx="8"
                fill="none"
                stroke="#8D613B"
                strokeOpacity="0.32"
                strokeWidth="1"
              />

              {/* Diagonal foul arrows toward 4 corners */}
              {[
                { x1: 54, y1: 54, x2: 148, y2: 148 },
                { x1: 346, y1: 54, x2: 252, y2: 148 },
                { x1: 54, y1: 346, x2: 148, y2: 252 },
                { x1: 346, y1: 346, x2: 252, y2: 252 },
              ].map((ln, idx) => (
                <g key={idx} opacity="0.52">
                  <line
                    x1={ln.x1}
                    y1={ln.y1}
                    x2={ln.x2}
                    y2={ln.y2}
                    stroke="#3C2415"
                    strokeWidth="1.4"
                  />
                  <circle cx={ln.x1} cy={ln.y1} r="3" fill="#B91C1C" />
                </g>
              ))}

              {/* Center Ornate Carrom Lotus & Circles */}
              <circle cx="200" cy="200" r="62" fill="none" stroke="#3C2415" strokeWidth="1.6" opacity="0.7" />
              <circle cx="200" cy="200" r="56" fill="none" stroke="#B91C1C" strokeWidth="1" opacity="0.5" />
              <circle cx="200" cy="200" r="14" fill="#B91C1C" fillOpacity="0.18" stroke="#B91C1C" strokeWidth="1.5" />
              {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
                const rad = (deg * Math.PI) / 180;
                return (
                  <line
                    key={deg}
                    x1={200 + Math.cos(rad) * 14}
                    y1={200 + Math.sin(rad) * 14}
                    x2={200 + Math.cos(rad) * 52}
                    y2={200 + Math.sin(rad) * 52}
                    stroke="#4E2B18"
                    strokeOpacity="0.3"
                    strokeWidth="1"
                  />
                );
              })}

              {/* 4 Baselines with Crimson End Circles */}
              {[
                { x1: 72, y1: 325, x2: 328, y2: 325, x1b: 72, y1b: 339, x2b: 328, y2b: 339, cy: 332 },
                { x1: 72, y1: 61, x2: 328, y2: 61, x1b: 72, y1b: 75, x2b: 328, y2b: 75, cy: 68 },
              ].map((b, i) => (
                <g key={i}>
                  <line x1={b.x1} y1={b.y1} x2={b.x2} y2={b.y2} stroke="#3B2314" strokeWidth="1.5" />
                  <line x1={b.x1b} y1={b.y1b} x2={b.x2b} y2={b.y2b} stroke="#3B2314" strokeWidth="1.2" />
                  <circle cx={72} cy={b.cy} r="7.5" fill="#B91C1C" stroke="#2D180F" strokeWidth="1.2" />
                  <circle cx={328} cy={b.cy} r="7.5" fill="#B91C1C" stroke="#2D180F" strokeWidth="1.2" />
                </g>
              ))}
              {/* Vertical side baselines */}
              {[
                { x: 61, xb: 75, cx: 68 },
                { x: 325, xb: 339, cx: 332 },
              ].map((b, i) => (
                <g key={`v_${i}`} opacity="0.6">
                  <line x1={b.x} y1={84} x2={b.x} y2={316} stroke="#3B2314" strokeWidth="1.2" />
                  <line x1={b.xb} y1={84} x2={b.xb} y2={316} stroke="#3B2314" strokeWidth="1" />
                  <circle cx={b.cx} cy={84} r="6" fill="#B91C1C" stroke="#2D180F" strokeWidth="1" />
                  <circle cx={b.cx} cy={316} r="6" fill="#B91C1C" stroke="#2D180F" strokeWidth="1" />
                </g>
              ))}

              {/* Active Baseline Highlight */}
              {isMyTurn && !isAnimating && (
                <rect
                  x="70"
                  y={baselineY - 8}
                  width="260"
                  height="16"
                  rx="8"
                  fill="#087FFF"
                  fillOpacity="0.16"
                  stroke="#38B6FF"
                  strokeOpacity="0.7"
                  strokeWidth="1.2"
                />
              )}

              {/* 4 Corner Pockets */}
              {POCKETS.map((p, idx) => (
                <g key={idx}>
                  <circle cx={p.x} cy={p.y} r="18.5" fill="url(#pocketGrad)" stroke="#4C3323" strokeWidth="2" />
                  <circle cx={p.x} cy={p.y} r="14" fill="#030508" />
                </g>
              ))}

              {/* Aim Guide Line + Power Ring */}
              {isMyTurn && !isAnimating && (
                <g>
                  <circle
                    cx={strikerX}
                    cy={baselineY}
                    r={16 + power * 0.9}
                    fill="#087FFF"
                    fillOpacity="0.09"
                    stroke="#38B6FF"
                    strokeOpacity="0.55"
                    strokeWidth="1.2"
                    strokeDasharray="4 4"
                  />
                  {aimGuide && (
                    <>
                      <line
                        x1={strikerX}
                        y1={baselineY}
                        x2={aimEndX}
                        y2={aimEndY}
                        stroke="#087FFF"
                        strokeWidth="3.5"
                        strokeOpacity="0.35"
                        strokeLinecap="round"
                      />
                      <line
                        x1={strikerX}
                        y1={baselineY}
                        x2={aimEndX}
                        y2={aimEndY}
                        stroke="#38B6FF"
                        strokeWidth="1.8"
                        strokeDasharray="6 4"
                        strokeLinecap="round"
                      />
                      <circle
                        cx={aimEndX}
                        cy={aimEndY}
                        r="4.5"
                        fill="#38B6FF"
                        stroke="#FFFFFF"
                        strokeWidth="1.5"
                      />
                    </>
                  )}
                </g>
              )}

              {/* Carrom Coins & Striker */}
              {renderedPieces
                .filter((p) => !p.pocketed)
                .map((p) => {
                  const isStriker = p.type === 'striker';
                  const cx = isStriker && isMyTurn && !isAnimating ? strikerX : p.x;
                  const cy = isStriker && isMyTurn && !isAnimating ? baselineY : p.y;
                  const r = isStriker ? 12.2 : 9.4;
                  const fill =
                    p.type === 'queen'
                      ? 'url(#queenCoin)'
                      : p.type === 'white'
                        ? 'url(#whiteCoin)'
                        : p.type === 'black'
                          ? 'url(#blackCoin)'
                          : 'url(#strikerGrad)';
                  const ringColor =
                    p.type === 'queen'
                      ? '#FDE047'
                      : p.type === 'white'
                        ? '#B08C54'
                        : p.type === 'black'
                          ? '#64748B'
                          : '#E0F2FE';

                  return (
                    <g key={p.id}>
                      {/* Contact shadow */}
                      <circle cx={cx + 1.5} cy={cy + 2} r={r} fill="#000000" fillOpacity="0.32" />
                      {/* Coin body */}
                      <circle
                        cx={cx}
                        cy={cy}
                        r={r}
                        fill={fill}
                        stroke={isStriker ? '#FFFFFF' : '#231710'}
                        strokeWidth={isStriker ? 1.8 : 1.1}
                      />
                      {/* Concentric lathe ring */}
                      <circle
                        cx={cx}
                        cy={cy}
                        r={r * 0.62}
                        fill="none"
                        stroke={ringColor}
                        strokeOpacity="0.65"
                        strokeWidth="1"
                      />
                      {isStriker && (
                        <circle cx={cx} cy={cy} r="3" fill="#FFFFFF" fillOpacity="0.9" />
                      )}
                      {p.type === 'queen' && (
                        <circle cx={cx} cy={cy} r="2.6" fill="#FDE047" />
                      )}
                    </g>
                  );
                })}
            </svg>
          </div>
        </div>

        {/* Right Controls Panel */}
        <div className="lg:col-span-5 space-y-3.5">
          {/* Status / Queen Banner */}
          <div className="rounded-2xl bg-[#0D1522] border border-[#24364A] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#38B6FF]">
                {isAnimating
                  ? 'Shot In Motion'
                  : isMyTurn
                    ? 'Your Turn To Strike'
                    : `${activePlayer?.username || 'Opponent'}'s Turn`}
              </span>
              <span className="text-[11px] font-mono-num text-[#91A1B5]">
                Shot #{carrom.shotCount + 1}
              </span>
            </div>
            <p className="text-xs text-[#C7D0DA] leading-relaxed">{carrom.lastSummary}</p>
            {carrom.queenState === 'NEEDS_COVER' && (
              <div className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs font-semibold text-rose-200 flex items-center gap-1.5">
                <Crown className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span>Red Queen pocketed — sink your own coin next to cover (+30)!</span>
              </div>
            )}
          </div>

          {/* Interactive Shot Controls */}
          <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-4">
            <div className="flex items-center justify-between text-xs text-[#C7D0DA]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <Crosshair className="w-4 h-4 text-[#38B6FF]" />
                Tap or Drag Board to Aim
              </span>
              <span className="font-mono-num text-[#91A1B5]">
                {mySeatIndex === 0 ? 'White Coins' : 'Black Coins'}
              </span>
            </div>

            {/* Striker Position Slider */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#91A1B5]">Striker Baseline Position</span>
                <span className="font-mono-num text-white">{Math.round(strikerX)}</span>
              </div>
              <input
                type="range"
                min={76}
                max={324}
                value={strikerX}
                disabled={!isMyTurn || isAnimating}
                onChange={(e) => setStrikerX(Number(e.target.value))}
                className="w-full h-2 rounded-lg accent-[#087FFF] cursor-pointer disabled:opacity-40"
              />
            </div>

            {/* Power Meter Slider */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#91A1B5]">Strike Power</span>
                <span className="font-mono-num font-bold text-[#38B6FF]">
                  {Math.round(((power - 5) / 17) * 100)}%
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-[#070A10] border border-[#24364A] overflow-hidden mb-1">
                <div
                  className="h-full rounded-full transition-all duration-100"
                  style={{
                    width: `${Math.max(8, Math.round(((power - 5) / 17) * 100))}%`,
                    background:
                      power >= 18
                        ? 'linear-gradient(90deg,#087FFF,#F59E0B,#EF4444)'
                        : 'linear-gradient(90deg,#087FFF,#38B6FF)',
                  }}
                />
              </div>
              <input
                type="range"
                min={5}
                max={22}
                value={power}
                disabled={!isMyTurn || isAnimating}
                onChange={(e) => setPower(Number(e.target.value))}
                className="w-full h-2 rounded-lg accent-[#38B6FF] cursor-pointer disabled:opacity-40"
              />
            </div>

            <button
              type="button"
              disabled={!isMyTurn || busy || isAnimating}
              onClick={handleStrike}
              className="w-full min-h-[48px] rounded-xl rivo-electric-gradient hover:brightness-110 active:scale-[0.98] disabled:opacity-40 text-white font-bold text-sm tracking-wide flex items-center justify-center gap-2 shadow-lg shadow-[#087FFF]/30 cursor-pointer transition-all"
            >
              <Zap className="w-4 h-4" />
              <span>
                {isAnimating
                  ? 'Simulating Physics...'
                  : busy
                    ? 'Sending Shot...'
                    : isMyTurn
                      ? 'STRIKE'
                      : 'Waiting for Opponent...'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
