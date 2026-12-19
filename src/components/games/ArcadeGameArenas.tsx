import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Crown,
  Crosshair,
  Fish,
  Flag,
  Flame,
  Shield,
  Sparkles,
  Swords,
  Target,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  FISHING_LOCATION_CATALOG,
  FISHING_RARITY_ODDS_DISPLAY,
  FISHING_ROD_CATALOG,
  type PlayTogetherGameId,
} from '../../config/gamesConfig';
import { playGameCue } from '../../lib/sound';
import { RivoAvatar } from '../RivoBrand';

export interface FishingTargetFish {
  id: string;
  x: number;
  y: number;
  /** Exact vertically bobbed position rendered on screen (used for accurate hit testing). */
  renderY?: number;
  vx: number;
  hitRadius: number;
  depth: 'REEF' | 'DEEP_GOLD';
  color: string;
  accent: string;
  name: string;
}

export function resolveLuckyFishingCanvasTap(
  tapX: number,
  tapY: number,
  fishes: readonly FishingTargetFish[]
): FishingTargetFish | null {
  if (!Number.isFinite(tapX) || !Number.isFinite(tapY)) return null;
  let closest: FishingTargetFish | null = null;
  let bestDist = Infinity;
  for (const fish of fishes) {
    const visualY = Number.isFinite(fish.renderY) ? (fish.renderY as number) : fish.y;
    const d = Math.hypot(tapX - fish.x, tapY - visualY);
    if (d <= fish.hitRadius && d < bestDist) {
      bestDist = d;
      closest = fish;
    }
  }
  return closest;
}

const POND_W = 360;
const POND_H = 160;
const ROD_TIP_X = 48;
const ROD_TIP_Y = 18;

function createInitialPondFishes(): FishingTargetFish[] {
  return [
    { id: 'f1', x: 110, y: 62, vx: 0.75, hitRadius: 24, depth: 'REEF', color: '#FB923C', accent: '#FFF7ED', name: 'Clownfish' },
    { id: 'f2', x: 240, y: 74, vx: -0.9, hitRadius: 24, depth: 'REEF', color: '#38BDF8', accent: '#E0F2FE', name: 'Sapphire Tang' },
    { id: 'f3', x: 170, y: 92, vx: 0.65, hitRadius: 23, depth: 'REEF', color: '#F472B6', accent: '#FCE7F3', name: 'Pearl Puffer' },
    { id: 'f4', x: 145, y: 126, vx: 1.05, hitRadius: 26, depth: 'DEEP_GOLD', color: '#FACC15', accent: '#FEF08A', name: 'Golden Koi' },
    { id: 'f5', x: 280, y: 138, vx: -1.15, hitRadius: 26, depth: 'DEEP_GOLD', color: '#2DD4BF', accent: '#CCFBF1', name: 'Crystal Marlin' },
  ];
}

function LuckyFishingPondCanvas({
  disabled,
  lastCatch,
  onFishHit,
}: {
  disabled: boolean;
  lastCatch: string;
  onFishHit: (fish: FishingTargetFish, tapX: number, tapY: number) => Promise<void> | void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fishesRef = useRef<FishingTargetFish[]>(createInitialPondFishes());
  const bobberRef = useRef<{ x: number; y: number; activeUntil: number }>({
    x: 180,
    y: 72,
    activeUntil: 0,
  });
  const rippleRef = useRef<{ x: number; y: number; start: number; hit: boolean } | null>(null);
  const castLockRef = useRef(false);
  const [missHint, setMissHint] = useState<string | null>(null);

  useEffect(() => {
    if (!disabled) {
      castLockRef.current = false;
    }
  }, [disabled]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const tw = Math.round(POND_W * dpr);
    const th = Math.round(POND_H * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }

    let rafId = 0;
    let lastNow = performance.now();
    const render = (now: number) => {
      const dtMs = Math.min(50, Math.max(0, now - lastNow));
      lastNow = now;
      const dtScale = dtMs > 0 ? Math.min(2.5, Math.max(0.25, dtMs / (1000 / 60))) : 1;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Sky & shallow -> deep water gradient
      const waterGrad = ctx.createLinearGradient(0, 0, 0, POND_H);
      waterGrad.addColorStop(0, '#0C233F');
      waterGrad.addColorStop(0.24, '#0D3B66');
      waterGrad.addColorStop(0.58, '#084C61');
      waterGrad.addColorStop(1, '#041C32');
      ctx.fillStyle = waterGrad;
      ctx.fillRect(0, 0, POND_W, POND_H);

      // Surface wave line
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.45)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let x = 0; x <= POND_W; x += 12) {
        const wy = 38 + Math.sin(now * 0.004 + x * 0.05) * 1.8;
        if (x === 0) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.stroke();

      // Depth divider line
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.28)';
      ctx.beginPath();
      ctx.moveTo(8, 105);
      ctx.lineTo(POND_W - 8, 105);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = 'rgba(186, 230, 253, 0.55)';
      ctx.font = 'bold 9px system-ui, sans-serif';
      ctx.fillText('SHALLOW REEF', 10, 52);
      ctx.fillStyle = 'rgba(253, 224, 71, 0.65)';
      ctx.fillText('DEEP GOLD', 10, 118);

      // Wooden Pier + Fishing Rod aligned cleanly to ROD_TIP
      ctx.fillStyle = '#5C3317';
      ctx.fillRect(0, 28, 42, 12);
      ctx.strokeStyle = '#EAB308';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(20, 32);
      ctx.lineTo(ROD_TIP_X, ROD_TIP_Y);
      ctx.stroke();

      // Update & draw animated fishes (frame-rate independent + tracks exact visual renderY)
      for (const f of fishesRef.current) {
        f.x += f.vx * dtScale;
        if (f.x < 34) {
          f.x = 34;
          f.vx = Math.abs(f.vx);
        } else if (f.x > POND_W - 26) {
          f.x = POND_W - 26;
          f.vx = -Math.abs(f.vx);
        }

        const dir = f.vx >= 0 ? 1 : -1;
        const bobY = f.y + Math.sin(now * 0.004 + f.x * 0.03) * 2;
        f.renderY = bobY;

        // Subtle hitbox guide ring when turn active
        if (!disabled) {
          ctx.beginPath();
          ctx.arc(f.x, bobY, f.hitRadius - 2, 0, Math.PI * 2);
          ctx.strokeStyle =
            f.depth === 'DEEP_GOLD' ? 'rgba(250, 204, 21, 0.22)' : 'rgba(56, 189, 248, 0.22)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        ctx.save();
        ctx.translate(f.x, bobY);
        ctx.scale(dir, 1);

        // Tail fin
        ctx.fillStyle = f.accent;
        ctx.beginPath();
        ctx.moveTo(-11, 0);
        ctx.lineTo(-19, -6);
        ctx.lineTo(-19, 6);
        ctx.closePath();
        ctx.fill();

        // Fish body
        ctx.fillStyle = f.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, 13, 7, 0, 0, Math.PI * 2);
        ctx.fill();

        // Eye
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.arc(7, -2, 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Fishing line & bobber
      const bob = bobberRef.current;
      const isCastActive = now < bob.activeUntil;
      const bx = isCastActive ? bob.x : 180;
      const by = isCastActive ? bob.y : 39 + Math.sin(now * 0.005) * 1.5;

      ctx.strokeStyle = 'rgba(241, 245, 249, 0.72)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(ROD_TIP_X, ROD_TIP_Y);
      ctx.lineTo(bx, by);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(bx, by, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = '#EF4444';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(bx, by + 2, 5.2, 0, Math.PI);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();

      // Ripple feedback (hit vs miss on empty water)
      if (rippleRef.current) {
        const age = now - rippleRef.current.start;
        if (age < 550) {
          const prog = age / 550;
          ctx.beginPath();
          ctx.arc(rippleRef.current.x, rippleRef.current.y, 6 + prog * 22, 0, Math.PI * 2);
          ctx.strokeStyle = rippleRef.current.hit
            ? `rgba(250, 204, 21, ${1 - prog})`
            : `rgba(148, 163, 184, ${0.8 * (1 - prog)})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        } else {
          rippleRef.current = null;
        }
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [disabled, lastCatch]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    if (disabled || castLockRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const tapX = ((e.clientX - rect.left) / rect.width) * POND_W;
    const tapY = ((e.clientY - rect.top) / rect.height) * POND_H;

    const hitFish = resolveLuckyFishingCanvasTap(tapX, tapY, fishesRef.current);
    if (!hitFish) {
      // Tapping empty water NEVER triggers a cast or catch
      rippleRef.current = { x: tapX, y: tapY, start: performance.now(), hit: false };
      setMissHint('Tap directly on a fish or use a Cast button!');
      window.setTimeout(() => setMissHint(null), 1500);
      return;
    }

    castLockRef.current = true;
    setMissHint(null);
    const visualY = Number.isFinite(hitFish.renderY) ? (hitFish.renderY as number) : hitFish.y;
    bobberRef.current = { x: hitFish.x, y: visualY, activeUntil: performance.now() + 900 };
    rippleRef.current = { x: hitFish.x, y: visualY, start: performance.now(), hit: true };
    void Promise.resolve(onFishHit(hitFish, Math.round(tapX), Math.round(tapY))).finally(() => {
      window.setTimeout(() => {
        castLockRef.current = false;
      }, 280);
    });
  };

  return (
    <div className="space-y-1.5">
      <div className="relative w-full rounded-2xl overflow-hidden border border-cyan-400/30 bg-[#041C32] shadow-inner">
        <canvas
          ref={canvasRef}
          onPointerDown={handleCanvasPointerDown}
          className={`w-full block touch-none select-none ${
            disabled ? 'opacity-80 cursor-not-allowed' : 'cursor-crosshair'
          }`}
          style={{ aspectRatio: `${POND_W} / ${POND_H}` }}
        />
        {missHint && (
          <div className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-lg bg-slate-950/90 border border-amber-400/40 text-[10px] font-bold text-amber-200 whitespace-nowrap">
            {missHint}
          </div>
        )}
      </div>
      <p className="text-[10px] text-slate-400 text-center">
        Tap a swimming fish directly (tapping empty water will not cast).
      </p>
    </div>
  );
}

export interface ArcadePlayerInfo {
  uid: string;
  username: string;
  avatarUrl: string;
  score: number;
}

export interface ArcadeGameStateView {
  kind: PlayTogetherGameId;
  round: number;
  maxRounds: number;
  turnIndex: number;
  phase: 'ACTIVE' | 'MEETING' | 'FINISHED';
  lastAction: string;
  winnerUid: string | null;
  /** Game-specific payload synced from server */
  data: Record<string, any>;
}

export function ArcadeGameArenas({
  gameType,
  players,
  state,
  myUid,
  busy,
  onBigMoment,
  onAction,
}: {
  gameType: PlayTogetherGameId;
  players: ArcadePlayerInfo[];
  state: ArcadeGameStateView;
  myUid: string;
  busy: boolean;
  onBigMoment?: (color?: string) => void;
  onAction: (action: string, payload?: Record<string, unknown>) => Promise<void>;
}) {
  const [power, setPower] = useState(74);
  const [angle, setAngle] = useState(0);
  const [showOdds, setShowOdds] = useState(false);
  const [timingPos, setTimingPos] = useState(50);

  useEffect(() => {
    if (gameType !== 'lucky_fishing' || state.phase === 'FINISHED') return;
    let dir = 1;
    const t = window.setInterval(() => {
      setTimingPos((p) => {
        const next = p + dir * 4;
        if (next >= 100) {
          dir = -1;
          return 100;
        }
        if (next <= 0) {
          dir = 1;
          return 0;
        }
        return next;
      });
    }, 45);
    return () => window.clearInterval(t);
  }, [gameType, state.phase]);

  const timingAccuracy = Math.max(0.1, Math.min(1, 1 - Math.abs(timingPos - 50) / 50));

  const activePlayer = players[state.turnIndex] || players[0];
  const isMyTurn = activePlayer?.uid === myUid && state.phase !== 'FINISHED';
  const sortedPlayers = [...players].sort((a, b) => b.score - a.score);

  const fireAction = async (
    action: string,
    payload?: Record<string, unknown>,
    burstColor?: string
  ) => {
    if (busy || state.phase === 'FINISHED') return;
    playGameCue('card');
    if (burstColor) {
      onBigMoment?.(burstColor);
    }
    await onAction(action, payload);
  };

  return (
    <div className="space-y-3">
      {/* Live Scoreboard Strip */}
      <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-bold text-[#38B6FF] inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              Round {Math.min(state.round, state.maxRounds)} / {state.maxRounds}
            </span>
          </span>
          <span className="font-bold text-white truncate">
            {state.phase === 'FINISHED'
              ? 'Match Complete'
              : isMyTurn
                ? 'Your Turn!'
                : `${activePlayer?.username || 'Player'}'s Turn`}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {sortedPlayers.map((p, idx) => {
            const active = p.uid === activePlayer?.uid && state.phase !== 'FINISHED';
            return (
              <div
                key={p.uid}
                className={`rounded-xl px-2.5 py-2 border flex items-center justify-between gap-2 ${
                  active
                    ? 'bg-[#087FFF]/20 border-[#38B6FF]'
                    : 'bg-[#0B1220] border-[#24364A]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <RivoAvatar name={p.username} src={p.avatarUrl} size="xs" />
                  <span className="text-[11px] font-bold text-white truncate">
                    {idx === 0 && p.score > 0 ? '👑 ' : ''}
                    {p.username}
                  </span>
                </div>
                <span className="text-xs font-mono-num tabular-nums font-black text-[#F5C542] shrink-0">
                  {p.score}
                </span>
              </div>
            );
          })}
        </div>

        {state.lastAction && (
          <p className="text-xs text-[#CBD5E1] bg-[#070B14] border border-[#1E2E44] rounded-xl px-3 py-2">
            {state.lastAction}
          </p>
        )}
      </div>

      {/* GAME-SPECIFIC INTERACTIVE CONTROLS */}
      {gameType === 'space_traitor' && (
        <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-1.5">
                <Shield className="w-4 h-4 text-[#38BDF8]" />
                <span>
                  {state.data?.roleByUid?.[myUid] === 'TRAITOR'
                    ? 'Secret Role: Space Traitor'
                    : 'Secret Role: Starship Crew'}
                </span>
              </h4>
              <p className="text-[11px] text-[#91A1B5]">
                Ship Integrity: {state.data?.shipIntegrity ?? 100}% · Tasks Done:{' '}
                {state.data?.tasksCompleted ?? 0}/{state.data?.tasksGoal ?? 6}
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-[#087FFF]/20 border border-[#38B6FF]/40 text-[11px] font-bold text-[#38B6FF]">
              {state.phase === 'MEETING' ? 'Vote Now' : 'Deck Active'}
            </span>
          </div>

          {state.phase === 'MEETING' ? (
            <div className="grid grid-cols-2 gap-2">
              {players.map((p) => (
                <button
                  key={p.uid}
                  type="button"
                  disabled={busy}
                  onClick={() => void fireAction('VOTE', { targetUid: p.uid }, '#EF4444')}
                  className="min-h-[46px] px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/40 text-xs font-bold text-white flex items-center justify-between cursor-pointer active:scale-[0.97]"
                >
                  <span className="truncate">Accuse {p.username}</span>
                  <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
                </button>
              ))}
            </div>
          ) : (
            <div className="grid sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                disabled={busy || !isMyTurn}
                onClick={() => void fireAction('REPAIR_TASK', { station: 'Reactor' }, '#38BDF8')}
                className="min-h-[50px] px-4 rounded-xl rivo-electric-gradient hover:brightness-110 disabled:opacity-45 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
              >
                <Wrench className="w-4 h-4" />
                <span>Repair Ship (+20)</span>
              </button>
              <button
                type="button"
                disabled={busy || !isMyTurn}
                onClick={() => void fireAction('SCAN_CREW', {}, '#34D399')}
                className="min-h-[50px] px-4 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 disabled:opacity-45 text-emerald-200 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
              >
                <Crosshair className="w-4 h-4" />
                <span>Scan Suspect</span>
              </button>
              <button
                type="button"
                disabled={busy || !isMyTurn}
                onClick={() => void fireAction('CALL_MEETING', {}, '#EF4444')}
                className="min-h-[50px] px-4 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 disabled:opacity-45 text-rose-200 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
              >
                <AlertTriangle className="w-4 h-4" />
                <span>Emergency Vote</span>
              </button>
            </div>
          )}
        </div>
      )}

      {gameType === 'carrom_adda' && (
        <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-[#F5C542]">
              Coins Remaining: {state.data?.coinsLeft ?? 9} · Queen:{' '}
              {state.data?.queenPocketed ? 'Pocketed' : 'On Board'}
            </span>
            <span className="font-mono-num text-[#CBD5E1]">Power {power}%</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="text-[11px] font-bold text-[#91A1B5] space-y-1">
              <span>Aim Angle ({angle}°)</span>
              <input
                type="range"
                min={-45}
                max={45}
                value={angle}
                onChange={(e) => setAngle(Number(e.target.value))}
                className="w-full accent-[#F5C542]"
              />
            </label>
            <label className="text-[11px] font-bold text-[#91A1B5] space-y-1">
              <span>Strike Power ({power}%)</span>
              <input
                type="range"
                min={25}
                max={100}
                value={power}
                onChange={(e) => setPower(Number(e.target.value))}
                className="w-full accent-[#38B6FF]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('STRIKE', { angle, power, target: 'COIN' }, '#F5C542')}
              className="min-h-[48px] rounded-xl rivo-electric-gradient hover:brightness-110 disabled:opacity-45 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
            >
              <Target className="w-4 h-4" />
              <span>Strike Coin</span>
            </button>
            <button
              type="button"
              disabled={busy || !isMyTurn || Boolean(state.data?.queenPocketed)}
              onClick={() => void fireAction('STRIKE', { angle, power, target: 'QUEEN' }, '#E11D48')}
              className="min-h-[48px] rounded-xl bg-rose-500/25 hover:bg-rose-500/35 border border-rose-400/50 disabled:opacity-45 text-rose-100 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
            >
              <Crown className="w-4 h-4 text-[#F5C542]" />
              <span>Aim Red Queen (+50)</span>
            </button>
          </div>
        </div>
      )}

      {gameType === 'pool_8ball' && (
        <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-emerald-300">
              Balls Left: {state.data?.ballsLeft ?? 15} · 8-Ball:{' '}
              {state.data?.eightBallUnlocked ? 'Unlocked!' : 'Locked'}
            </span>
            <span className="font-mono-num text-[#CBD5E1]">Cue Power {power}%</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="text-[11px] font-bold text-[#91A1B5] space-y-1">
              <span>Cue Aim ({angle}°)</span>
              <input
                type="range"
                min={-40}
                max={40}
                value={angle}
                onChange={(e) => setAngle(Number(e.target.value))}
                className="w-full accent-emerald-400"
              />
            </label>
            <label className="text-[11px] font-bold text-[#91A1B5] space-y-1">
              <span>Shot Power ({power}%)</span>
              <input
                type="range"
                min={30}
                max={100}
                value={power}
                onChange={(e) => setPower(Number(e.target.value))}
                className="w-full accent-[#38B6FF]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('SHOOT', { angle, power, shotType: 'CLEAN' }, '#34D399')}
              className="min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-[#052E16] text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
            >
              <Crosshair className="w-4 h-4" />
              <span>Pocket Shot</span>
            </button>
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('SHOOT', { angle, power, shotType: 'BANK' }, '#F5C542')}
              className="min-h-[48px] rounded-xl rivo-electric-gradient hover:brightness-110 disabled:opacity-45 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
            >
              <Zap className="w-4 h-4" />
              <span>Power Bank (+35)</span>
            </button>
          </div>
        </div>
      )}

      {gameType === 'chess_duel' && (
        <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-[#38B6FF]">
              Material Advantage · Tactical Rapid Duel
            </span>
            <span className="font-mono-num text-[#F5C542]">
              Moves Played: {state.data?.movesCount ?? 0}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('CHESS_MOVE', { tactic: 'DEVELOP' }, '#38BDF8')}
              className="min-h-[50px] px-3 rounded-xl bg-[#0B1220] hover:bg-[#17253B] border border-[#38B6FF]/40 disabled:opacity-45 text-white text-xs font-bold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.97]"
            >
              <Shield className="w-4 h-4 text-[#38BDF8]" />
              <span>Center Control</span>
            </button>
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('CHESS_MOVE', { tactic: 'FORK' }, '#F5C542')}
              className="min-h-[50px] px-3 rounded-xl rivo-electric-gradient hover:brightness-110 disabled:opacity-45 text-white text-xs font-extrabold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.97]"
            >
              <Swords className="w-4 h-4" />
              <span>Knight Fork</span>
            </button>
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('CHESS_MOVE', { tactic: 'CHECK' }, '#EC4899')}
              className="min-h-[50px] px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 disabled:opacity-45 text-amber-200 text-xs font-extrabold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.97]"
            >
              <Crown className="w-4 h-4 text-[#F5C542]" />
              <span>Royal Check</span>
            </button>
          </div>
        </div>
      )}

      {gameType === 'lucky_fishing' && (() => {
        const loc = FISHING_LOCATION_CATALOG.find((l) => l.id === state.data?.locationId) || FISHING_LOCATION_CATALOG[0];
        const rod = FISHING_ROD_CATALOG.find((r) => r.id === state.data?.rodId) || FISHING_ROD_CATALOG[0];
        const catchesLog: any[] = Array.isArray(state.data?.catchesLog) ? state.data.catchesLog : [];
        return (
          <div
            onClick={(e) => e.stopPropagation()}
            className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-3.5 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                <span className="px-2 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-400/35 text-cyan-200 text-[10px] font-bold">
                  {loc?.name || 'Sunset Pier'}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/35 text-amber-200 text-[10px] font-bold">
                  {rod?.name || 'Bamboo Rod'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowOdds((v) => !v)}
                  className="px-2 py-0.5 rounded-md bg-[#0B1220] border border-[#2C425E] text-[10px] font-bold text-slate-300 hover:text-white cursor-pointer"
                >
                  {showOdds ? 'Hide Odds' : 'Rarity Odds'}
                </button>
              </div>
              <span className="font-mono-num text-[#F5C542] shrink-0">
                Casts Left: {Math.max(0, state.maxRounds - state.round + 1)}
              </span>
            </div>

            {showOdds && (
              <div className="rounded-xl bg-[#070B14] border border-cyan-400/30 p-2.5 grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px]">
                {FISHING_RARITY_ODDS_DISPLAY.map((entry) => (
                  <div key={entry.rarity} className="rounded-lg bg-[#0D1626] px-2 py-1 flex items-center justify-between">
                    <span className="font-bold text-slate-200">{entry.rarity}</span>
                    <span className="font-mono-num text-[#F5C542] font-bold">{entry.pct}%</span>
                  </div>
                ))}
              </div>
            )}

            <p className="text-[11px] font-bold text-cyan-300 truncate">
              Latest Catch: {state.data?.lastCatch || 'Tap a fish or time the bar to cast!'}
            </p>

            <LuckyFishingPondCanvas
              disabled={busy || !isMyTurn}
              lastCatch={String(state.data?.lastCatch || '')}
              onFishHit={(fish, tapX, tapY) =>
                fireAction(
                  'CAST',
                  {
                    depth: fish.depth,
                    fishId: fish.id,
                    tapX,
                    tapY,
                    timingAccuracy: Number(timingAccuracy.toFixed(2)),
                  },
                  fish.depth === 'DEEP_GOLD' ? '#F5C542' : '#38BDF8'
                )
              }
            />

            {/* Interactive Timing Gauge */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-bold text-slate-300">
                <span>Reel Timing Gauge</span>
                <span className="font-mono-num text-emerald-300">
                  {Math.round(timingAccuracy * 100)}% Precision
                </span>
              </div>
              <div className="relative h-3 rounded-full bg-[#070B14] border border-white/10 overflow-hidden">
                <div className="absolute inset-y-0 left-[38%] right-[38%] bg-emerald-500/35" />
                <div className="absolute inset-y-0 left-[47%] right-[47%] bg-amber-400/60" />
                <div
                  className="absolute top-0 bottom-0 w-1.5 -ml-0.5 rounded-full bg-white shadow-[0_0_8px_#fff]"
                  style={{ left: `${timingPos}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={busy || !isMyTurn}
                onClick={(e) => {
                  e.stopPropagation();
                  void fireAction(
                    'CAST',
                    { depth: 'REEF', timingAccuracy: Number(timingAccuracy.toFixed(2)) },
                    '#38BDF8'
                  );
                }}
                className="min-h-[46px] px-3 rounded-xl rivo-electric-gradient hover:brightness-110 disabled:opacity-45 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.97]"
              >
                <Fish className="w-4 h-4 shrink-0" />
                <span>Cast Shallow Reef</span>
              </button>
              <button
                type="button"
                disabled={busy || !isMyTurn}
                onClick={(e) => {
                  e.stopPropagation();
                  void fireAction(
                    'CAST',
                    { depth: 'DEEP_GOLD', timingAccuracy: Number(timingAccuracy.toFixed(2)) },
                    '#F5C542'
                  );
                }}
                className="min-h-[46px] px-3 rounded-xl bg-amber-500/25 hover:bg-amber-500/35 border border-amber-400/50 disabled:opacity-45 text-amber-100 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.97]"
              >
                <Sparkles className="w-4 h-4 text-[#F5C542] shrink-0" />
                <span>Deep Golden Lure</span>
              </button>
            </div>

            {catchesLog.length > 0 && (
              <div className="rounded-xl bg-[#070B14] border border-[#1E2E44] p-2 max-h-20 overflow-y-auto space-y-1">
                {catchesLog.slice(-4).reverse().map((c, idx) => (
                  <p key={idx} className="text-[10px] text-slate-300 flex items-center justify-between gap-2">
                    <span className="truncate">
                      <span className="text-white font-bold">{c.username || 'Angler'}</span> caught{' '}
                      <span className="text-cyan-300 font-bold">{c.name}</span> ({c.weightKg}kg)
                    </span>
                    <span className="text-[#F5C542] font-mono-num shrink-0">+{c.points}</span>
                  </p>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {gameType === 'kart_smash' && (
        <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-orange-300 flex items-center gap-1">
              <Flag className="w-3.5 h-3.5" />
              <span>Voxel Skyway · 3 Laps</span>
            </span>
            <span className="font-mono-num text-[#F5C542]">
              Turbo Ready
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('RACE_MOVE', { maneuver: 'DRIFT' }, '#38BDF8')}
              className="min-h-[50px] px-3 rounded-xl bg-[#0B1220] hover:bg-[#17253B] border border-[#38B6FF]/40 disabled:opacity-45 text-white text-xs font-bold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.97]"
            >
              <Zap className="w-4 h-4 text-[#38BDF8]" />
              <span>Apex Drift</span>
            </button>
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('RACE_MOVE', { maneuver: 'BOOST' }, '#F97316')}
              className="min-h-[50px] px-3 rounded-xl rivo-electric-gradient hover:brightness-110 disabled:opacity-45 text-white text-xs font-extrabold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.97]"
            >
              <Flame className="w-4 h-4 text-[#FFE07D]" />
              <span>Nitro Boost</span>
            </button>
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('RACE_MOVE', { maneuver: 'SMASH' }, '#EC4899')}
              className="min-h-[50px] px-3 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 disabled:opacity-45 text-rose-100 text-xs font-extrabold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.97]"
            >
              <Sparkles className="w-4 h-4 text-rose-300" />
              <span>Star Smash</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
