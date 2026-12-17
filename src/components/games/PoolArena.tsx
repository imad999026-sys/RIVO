import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Hand, Zap } from 'lucide-react';
import { playGameCue, triggerHaptic } from '../../lib/sound';
import { RivoAvatar } from '../RivoBrand';
import type { LiveGameSession, PoolBall } from './types';

interface PoolArenaProps {
  session: LiveGameSession;
  currentUid: string;
  aimGuide: boolean;
  busy: boolean;
  onAction: (payload: Record<string, unknown>) => Promise<void>;
  onOpenUserProfile: (uid: string) => void;
}

const BALL_COLORS: Record<number, string> = {
  0: '#F8FAFC',
  1: '#FACC15',
  2: '#2563EB',
  3: '#DC2626',
  4: '#7C3AED',
  5: '#F97316',
  6: '#16A34A',
  7: '#991B1B',
  8: '#111827',
  9: '#FACC15',
  10: '#2563EB',
  11: '#DC2626',
  12: '#7C3AED',
  13: '#F97316',
  14: '#16A34A',
  15: '#991B1B',
};

const POCKETS = [
  { x: 18, y: 18 },
  { x: 280, y: 12 },
  { x: 542, y: 18 },
  { x: 18, y: 262 },
  { x: 280, y: 268 },
  { x: 542, y: 262 },
];

export function PoolArena({
  session,
  currentUid,
  aimGuide,
  busy,
  onAction,
  onOpenUserProfile,
}: PoolArenaProps) {
  const pool = session.pool!;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [angle, setAngle] = useState(0);
  const [power, setPower] = useState(16);
  const [cuePlace, setCuePlace] = useState<{ x: number; y: number } | null>(null);
  const [placingCue, setPlacingCue] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Smooth 60fps server-validated shot replay
  const [animBalls, setAnimBalls] = useState<PoolBall[] | null>(null);
  const [isAnimating, setIsAnimating] = useState(false);
  const lastShotIdRef = useRef<number>(pool.shotId ?? 0);

  const activePlayer = session.players[pool.turnIndex];
  const isMyTurn = activePlayer?.uid === currentUid && session.status === 'PLAYING';

  useEffect(() => {
    if (pool.ballInHand && isMyTurn) {
      setPlacingCue(true);
    } else {
      setPlacingCue(false);
      setCuePlace(null);
    }
  }, [pool.ballInHand, isMyTurn, pool.shotId]);

  useEffect(() => {
    const shotId = pool.shotId ?? 0;
    const frames = pool.lastShotFrames;
    if (!shotId || shotId === lastShotIdRef.current || !frames || frames.length < 2) {
      lastShotIdRef.current = shotId;
      return;
    }
    lastShotIdRef.current = shotId;
    setIsAnimating(true);
    playGameCue('strike');
    triggerHaptic(18);

    const frameDurationMs = 32;
    const totalDurationMs = Math.min(2000, (frames.length - 1) * frameDurationMs);
    const startTs = performance.now();
    let pocketPlayed = false;
    let rafId = 0;

    const tick = (now: number) => {
      const tNorm = Math.min(1, (now - startTs) / totalDurationMs);
      const exactIdx = tNorm * (frames.length - 1);
      const idx0 = Math.floor(exactIdx);
      const idx1 = Math.min(frames.length - 1, idx0 + 1);
      const alpha = exactIdx - idx0;

      const f0 = frames[idx0];
      const f1 = frames[idx1];
      const f1Map = new Map(f1.map((b) => [b.num, b]));

      const blended: PoolBall[] = f0.map((b0) => {
        const b1 = f1Map.get(b0.num) || b0;
        return {
          num: b0.num,
          x: b0.x + (b1.x - b0.x) * alpha,
          y: b0.y + (b1.y - b0.y) * alpha,
          vx: 0,
          vy: 0,
          pocketed: b0.pocketed || (alpha > 0.5 && b1.pocketed),
        };
      });

      if (!pocketPlayed && (pool.lastPocketedCount ?? 0) > 0 && tNorm > 0.3) {
        pocketPlayed = true;
        playGameCue('pocket');
        triggerHaptic(24);
      }

      setAnimBalls(blended);
      if (tNorm < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setAnimBalls(null);
        setIsAnimating(false);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      setAnimBalls(null);
      setIsAnimating(false);
    };
  }, [pool.shotId, pool.lastShotFrames, pool.lastPocketedCount]);

  const renderedBalls = animBalls || pool.balls;
  const serverCue = renderedBalls.find((b) => b.num === 0) || { num: 0, x: 145, y: 140, vx: 0, vy: 0, pocketed: false };
  const cueX = cuePlace && !isAnimating ? cuePlace.x : serverCue.x;
  const cueY = cuePlace && !isAnimating ? cuePlace.y : serverCue.y;

  const remainingSolids = useMemo(
    () => pool.balls.filter((b) => b.num >= 1 && b.num <= 7 && !b.pocketed).map((b) => b.num),
    [pool.balls]
  );
  const remainingStripes = useMemo(
    () => pool.balls.filter((b) => b.num >= 9 && b.num <= 15 && !b.pocketed).map((b) => b.num),
    [pool.balls]
  );

  // Compute nearest ghost-ball collision point along aim ray for realistic aim guide
  const aimRay = useMemo(() => {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let maxDist = 230;
    let hitBall: PoolBall | null = null;
    const rSum = 16.4;

    for (const b of renderedBalls) {
      if (b.pocketed || b.num === 0) continue;
      const toX = b.x - cueX;
      const toY = b.y - cueY;
      const proj = toX * dx + toY * dy;
      if (proj <= 0 || proj > maxDist) continue;
      const perpSq = toX * toX + toY * toY - proj * proj;
      if (perpSq < rSum * rSum) {
        const hitDist = proj - Math.sqrt(rSum * rSum - perpSq);
        if (hitDist > 0 && hitDist < maxDist) {
          maxDist = hitDist;
          hitBall = b;
        }
      }
    }

    const endX = Math.max(22, Math.min(538, cueX + dx * maxDist));
    const endY = Math.max(22, Math.min(258, cueY + dy * maxDist));
    return { endX, endY, hitBall };
  }, [angle, cueX, cueY, renderedBalls]);

  const handlePoint = (clientX: number, clientY: number) => {
    if (!svgRef.current || !isMyTurn || isAnimating) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * 560;
    const y = ((clientY - rect.top) / rect.height) * 280;

    if (pool.ballInHand && placingCue) {
      setCuePlace({
        x: Math.max(32, Math.min(528, x)),
        y: Math.max(32, Math.min(248, y)),
      });
      return;
    }

    const dx = x - cueX;
    const dy = y - cueY;
    if (Math.hypot(dx, dy) > 5) {
      setAngle(Math.atan2(dy, dx));
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isMyTurn || isAnimating) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    handlePoint(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isDragging) return;
    handlePoint(e.clientX, e.clientY);
  };

  const handlePointerUp = () => {
    setIsDragging(false);
  };

  const handleShoot = async () => {
    if (!isMyTurn || busy || isAnimating) return;
    triggerHaptic(18);
    await onAction({
      angleRad: angle,
      power,
      cueX: cuePlace?.x,
      cueY: cuePlace?.y,
    });
    setCuePlace(null);
    setPlacingCue(false);
  };

  // Cue stick vector (behind cue ball opposite aim direction)
  const pullback = 14 + (power - 4) * 1.4;
  const stickTipX = cueX - Math.cos(angle) * pullback;
  const stickTipY = cueY - Math.sin(angle) * pullback;
  const stickButtX = cueX - Math.cos(angle) * (pullback + 130);
  const stickButtY = cueY - Math.sin(angle) * (pullback + 130);

  return (
    <div className="space-y-3.5">
      {/* Players + Solids/Stripes Rack HUD */}
      <div className="grid grid-cols-2 gap-2.5">
        {session.players.slice(0, 2).map((p, idx) => {
          const isTurn = pool.turnIndex === idx && session.status === 'PLAYING';
          const group = pool.playerGroups[p.uid];
          const remaining =
            group === 'solids'
              ? remainingSolids
              : group === 'stripes'
                ? remainingStripes
                : [];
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
                    <p className="text-[10px] uppercase tracking-wider text-[#91A1B5]">
                      {group ? group : 'Open Table'}
                    </p>
                  </div>
                </button>
                <div className="text-right shrink-0">
                  <p className="text-base font-bold font-mono-num text-[#38B6FF]">{p.score}</p>
                  {isTurn && (
                    <span className="text-[9px] font-bold uppercase tracking-wider text-emerald-400">
                      Up
                    </span>
                  )}
                </div>
              </div>

              {/* Remaining Balls Mini Rack */}
              {group && (
                <div className="flex items-center gap-1 mt-2 flex-wrap">
                  {remaining.length === 0 ? (
                    <span className="text-[10px] font-bold text-amber-300">
                      Shoot the 8-Ball to win!
                    </span>
                  ) : (
                    remaining.map((num) => (
                      <span
                        key={num}
                        className="w-4 h-4 rounded-full text-[9px] font-bold flex items-center justify-center border border-white/30 text-white shadow-sm"
                        style={{ backgroundColor: BALL_COLORS[num] }}
                      >
                        {num}
                      </span>
                    ))
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Realistic Billiards Table */}
      <div className="rounded-[24px] p-2.5 sm:p-3 bg-gradient-to-br from-[#2B1D16] via-[#131823] to-[#0A0E16] border-2 border-[#3A2B22] shadow-[0_20px_50px_rgba(0,0,0,0.75)] relative">
        <div className="absolute inset-0 rounded-[24px] border border-[#38B6FF]/20 pointer-events-none" />

        <svg
          ref={svgRef}
          viewBox="0 0 560 280"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`w-full aspect-[2/1] rounded-[16px] select-none touch-none ${
            isMyTurn && !isAnimating ? 'cursor-crosshair' : 'cursor-default'
          }`}
        >
          <defs>
            {/* Tournament emerald-teal overhead spotlight felt */}
            <radialGradient id="poolFelt" cx="50%" cy="48%" r="68%">
              <stop offset="0%" stopColor="#13795B" />
              <stop offset="65%" stopColor="#0B5340" />
              <stop offset="100%" stopColor="#07382C" />
            </radialGradient>
            <linearGradient id="railWood" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#3B2418" />
              <stop offset="50%" stopColor="#1D120D" />
              <stop offset="100%" stopColor="#2E1B12" />
            </linearGradient>
            <linearGradient id="cueStick" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#E2E8F0" />
              <stop offset="22%" stopColor="#D6B283" />
              <stop offset="72%" stopColor="#0E2A47" />
              <stop offset="100%" stopColor="#087FFF" />
            </linearGradient>
            <radialGradient id="ballGloss" cx="32%" cy="28%" r="68%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.65" />
              <stop offset="35%" stopColor="#FFFFFF" stopOpacity="0.1" />
              <stop offset="100%" stopColor="#000000" stopOpacity="0.4" />
            </radialGradient>
          </defs>

          {/* Outer Rail Frame */}
          <rect x="0" y="0" width="560" height="280" rx="18" fill="url(#railWood)" />
          {/* Inner cushion rim */}
          <rect
            x="14"
            y="14"
            width="532"
            height="252"
            rx="12"
            fill="#072D23"
            stroke="#593B2A"
            strokeWidth="2"
          />
          {/* Playing Felt */}
          <rect x="18" y="18" width="524" height="244" rx="8" fill="url(#poolFelt)" />

          {/* Sighting Diamonds on Top & Bottom Rails */}
          {[95, 165, 225, 335, 395, 465].map((dx) => (
            <g key={dx} opacity="0.7">
              <circle cx={dx} cy="7.5" r="2" fill="#C7D0DA" />
              <circle cx={dx} cy="272.5" r="2" fill="#C7D0DA" />
            </g>
          ))}
          {[80, 140, 200].map((dy) => (
            <g key={dy} opacity="0.7">
              <circle cx="7.5" cy={dy} r="2" fill="#C7D0DA" />
              <circle cx="552.5" cy={dy} r="2" fill="#C7D0DA" />
            </g>
          ))}

          {/* Break Baulk Line & Foot Spot */}
          <line
            x1="145"
            y1="20"
            x2="145"
            y2="260"
            stroke="#FFFFFF"
            strokeOpacity="0.18"
            strokeWidth="1.2"
          />
          <circle cx="145" cy="140" r="2.2" fill="#FFFFFF" fillOpacity="0.28" />
          <circle cx="395" cy="140" r="2.2" fill="#FFFFFF" fillOpacity="0.28" />

          {/* 6 Drop Pockets */}
          {POCKETS.map((p, idx) => (
            <g key={idx}>
              <circle cx={p.x} cy={p.y} r="15.5" fill="#1F1410" stroke="#64748B" strokeWidth="1.2" />
              <circle cx={p.x} cy={p.y} r="12.5" fill="#030508" />
            </g>
          ))}

          {/* Ball-in-Hand Highlight */}
          {pool.ballInHand && isMyTurn && !isAnimating && (
            <circle
              cx={cueX}
              cy={cueY}
              r="15"
              fill="#38B6FF"
              fillOpacity="0.18"
              stroke="#38B6FF"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
          )}

          {/* Aiming Laser & Ghost Ball Contact Hint */}
          {isMyTurn && !isAnimating && !placingCue && (
            <g>
              {aimGuide && (
                <>
                  <line
                    x1={cueX}
                    y1={cueY}
                    x2={aimRay.endX}
                    y2={aimRay.endY}
                    stroke="#38B6FF"
                    strokeWidth="1.6"
                    strokeDasharray="5 4"
                    strokeOpacity="0.9"
                  />
                  <circle
                    cx={aimRay.endX}
                    cy={aimRay.endY}
                    r="8.2"
                    fill="none"
                    stroke="#38B6FF"
                    strokeOpacity="0.65"
                    strokeWidth="1.2"
                  />
                  {aimRay.hitBall && (
                    <line
                      x1={aimRay.hitBall.x}
                      y1={aimRay.hitBall.y}
                      x2={
                        aimRay.hitBall.x +
                        ((aimRay.hitBall.x - aimRay.endX) /
                          Math.max(1, Math.hypot(aimRay.hitBall.x - aimRay.endX, aimRay.hitBall.y - aimRay.endY))) *
                          44
                      }
                      y2={
                        aimRay.hitBall.y +
                        ((aimRay.hitBall.y - aimRay.endY) /
                          Math.max(1, Math.hypot(aimRay.hitBall.x - aimRay.endX, aimRay.hitBall.y - aimRay.endY))) *
                          44
                      }
                      stroke="#FDE047"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                      strokeOpacity="0.8"
                    />
                  )}
                </>
              )}

              {/* 3D-Styled RIVO Cue Stick */}
              <line
                x1={stickTipX}
                y1={stickTipY}
                x2={stickButtX}
                y2={stickButtY}
                stroke="#020617"
                strokeOpacity="0.45"
                strokeWidth="6.5"
                strokeLinecap="round"
                transform="translate(2, 3)"
              />
              <line
                x1={stickTipX}
                y1={stickTipY}
                x2={stickButtX}
                y2={stickButtY}
                stroke="url(#cueStick)"
                strokeWidth="4.6"
                strokeLinecap="round"
              />
              <circle cx={stickTipX} cy={stickTipY} r="2.2" fill="#38B6FF" />
            </g>
          )}

          {/* Glossy Numbered Billiard Balls */}
          {renderedBalls
            .filter((b) => !b.pocketed)
            .map((b) => {
              const bx = b.num === 0 ? cueX : b.x;
              const by = b.num === 0 ? cueY : b.y;
              const isStripe = b.num >= 9 && b.num <= 15;
              const baseColor = BALL_COLORS[b.num] || '#FFFFFF';

              return (
                <g key={b.num}>
                  {/* Felt drop shadow */}
                  <circle cx={bx + 1.6} cy={by + 2.2} r="8.2" fill="#000000" fillOpacity="0.38" />

                  {isStripe ? (
                    <>
                      <circle cx={bx} cy={by} r="8.2" fill="#F8FAFC" />
                      <rect
                        x={bx - 8}
                        y={by - 4.2}
                        width="16"
                        height="8.4"
                        rx="3"
                        fill={baseColor}
                      />
                      <circle cx={bx} cy={by} r="8.2" fill="none" stroke="#0F172A" strokeWidth="0.8" />
                    </>
                  ) : (
                    <circle
                      cx={bx}
                      cy={by}
                      r="8.2"
                      fill={baseColor}
                      stroke="#0F172A"
                      strokeWidth="0.7"
                    />
                  )}

                  {/* Specular sphere gloss */}
                  <circle cx={bx} cy={by} r="8.2" fill="url(#ballGloss)" />

                  {b.num === 0 ? (
                    <circle cx={bx + 2} cy={by - 1.5} r="1.2" fill="#EF4444" fillOpacity="0.85" />
                  ) : (
                    <>
                      <circle cx={bx} cy={by} r="3.9" fill="#FFFFFF" fillOpacity="0.94" />
                      <text
                        x={bx}
                        y={by + 2.1}
                        textAnchor="middle"
                        fontSize="5.6"
                        fontWeight="800"
                        fill="#090D16"
                      >
                        {b.num}
                      </text>
                    </>
                  )}
                </g>
              );
            })}
        </svg>
      </div>

      {/* Status + Shot Controls Bar */}
      <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[#C7D0DA]">{pool.lastSummary}</p>
          {pool.ballInHand && isMyTurn && !isAnimating && (
            <button
              type="button"
              onClick={() => setPlacingCue((v) => !v)}
              className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                placingCue
                  ? 'bg-[#087FFF] text-white'
                  : 'bg-[#162336] border border-[#38B6FF]/50 text-[#38B6FF]'
              }`}
            >
              <Hand className="w-3.5 h-3.5" />
              <span>{placingCue ? 'Tap Table to Place Cue (Done)' : 'Move Cue Ball'}</span>
            </button>
          )}
        </div>

        <div className="grid sm:grid-cols-12 gap-3 items-center">
          <div className="sm:col-span-7 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#91A1B5]">
                <Crosshair className="w-3.5 h-3.5 text-[#38B6FF]" />
                {placingCue ? 'Tap felt to place cue ball' : 'Drag table to aim · Shot Power'}
              </span>
              <span className="font-mono-num font-bold text-[#38B6FF]">
                {Math.round(((power - 4) / 20) * 100)}%
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-[#070A10] border border-[#24364A] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-100"
                style={{
                  width: `${Math.max(8, Math.round(((power - 4) / 20) * 100))}%`,
                  background:
                    power >= 19
                      ? 'linear-gradient(90deg,#087FFF,#F59E0B,#EF4444)'
                      : 'linear-gradient(90deg,#087FFF,#38B6FF)',
                }}
              />
            </div>
            <input
              type="range"
              min={4}
              max={24}
              value={power}
              disabled={!isMyTurn || isAnimating}
              onChange={(e) => setPower(Number(e.target.value))}
              className="w-full h-2 rounded-lg accent-[#087FFF] cursor-pointer disabled:opacity-40"
            />
          </div>

          <div className="sm:col-span-5">
            <button
              type="button"
              disabled={!isMyTurn || busy || isAnimating}
              onClick={handleShoot}
              className="w-full min-h-[48px] rounded-xl rivo-electric-gradient hover:brightness-110 active:scale-[0.98] disabled:opacity-40 text-white font-bold text-sm tracking-wide flex items-center justify-center gap-2 shadow-lg shadow-[#087FFF]/30 cursor-pointer transition-all"
            >
              <Zap className="w-4 h-4" />
              <span>
                {isAnimating
                  ? 'Balls Rolling...'
                  : busy
                    ? 'Shooting...'
                    : isMyTurn
                      ? 'SHOOT'
                      : 'Opponent Turn'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
