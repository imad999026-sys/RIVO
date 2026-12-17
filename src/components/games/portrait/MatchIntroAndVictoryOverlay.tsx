import React, { useEffect, useRef } from 'react';
import { Crown, RotateCcw, Sparkles, Trophy } from 'lucide-react';
import { AvatarWithFrame } from '../../AvatarWithFrame';
import { CoinIcon } from '../../CoinIcon';
import { playGameCue } from '../../../lib/sound';
import type { PortraitBoardPlayer } from './PortraitPlayerCard';

interface MatchIntroOverlayProps {
  visible: boolean;
  gameTitle: string;
  subtitle: string;
  players: PortraitBoardPlayer[];
  mode: 'FREE' | 'PAID';
  prizePoolCoins: number;
  onDismiss: () => void;
}

export function MatchIntroOverlay({
  visible,
  gameTitle,
  subtitle,
  players,
  mode,
  prizePoolCoins,
  onDismiss,
}: MatchIntroOverlayProps) {
  useEffect(() => {
    if (!visible) return;
    playGameCue('start');
    const t = window.setTimeout(onDismiss, 1350);
    return () => window.clearTimeout(t);
  }, [visible, onDismiss]);

  if (!visible) return null;

  return (
    <div
      onClick={onDismiss}
      className="absolute inset-0 z-[55] bg-[#040914]/88 backdrop-blur-md flex flex-col items-center justify-center px-6 text-center cursor-pointer animate-[fadeIn_180ms_ease-out]"
    >
      <p className="text-[11px] font-extrabold uppercase tracking-[0.24em] text-amber-300/90">
        {mode === 'PAID' ? 'Match Stakes Locked' : 'Practice Table Ready'}
      </p>
      <h2 className="mt-1.5 text-2xl font-black tracking-tight text-white drop-shadow-[0_4px_16px_rgba(0,0,0,0.6)]">
        {gameTitle}
      </h2>
      <p className="text-xs text-slate-300 mt-1">{subtitle}</p>

      <div className="mt-6 flex items-center justify-center gap-3 flex-wrap">
        {players.slice(0, 4).map((p, idx) => (
          <React.Fragment key={p.uid}>
            <div className="flex flex-col items-center gap-1.5 overflow-visible">
              <div className="overflow-visible">
                <AvatarWithFrame
                  avatar={p.avatarUrl}
                  name={p.username}
                  frame={p.frameId}
                  size={52}
                  reserveMargin={false}
                />
              </div>
              <span className="text-[11px] font-extrabold text-white max-w-[78px] truncate">
                {p.username}
              </span>
            </div>
            {idx < Math.min(players.length, 4) - 1 && players.length === 2 && (
              <span className="px-2.5 py-1 rounded-xl bg-amber-400/20 border border-amber-300/60 text-xs font-black text-amber-200 tracking-wider">
                VS
              </span>
            )}
          </React.Fragment>
        ))}
      </div>

      {mode === 'PAID' && prizePoolCoins > 0 && (
        <div className="mt-5 px-3.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/45 inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-200">
          <Trophy className="w-3.5 h-3.5 text-amber-300" />
          <span>Prize Pool:</span>
          <CoinIcon size="xs" />
          <span className="font-mono-num">{prizePoolCoins.toLocaleString()}</span>
        </div>
      )}
    </div>
  );
}

interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  rotation: number;
  vRot: number;
  shape: 'rect' | 'circle';
}

interface VictoryOverlayProps {
  visible: boolean;
  gameTitle: string;
  players: PortraitBoardPlayer[];
  winnerUid: string | null;
  myUid: string;
  mode: 'FREE' | 'PAID';
  prizePoolCoins: number;
  payouts?: { uid: string; username: string; position?: number; rank?: number; coins: number }[];
  onPlayAgain: () => void;
  onBackToHub: () => void;
}

export function MatchVictoryOverlay({
  visible,
  gameTitle,
  players,
  winnerUid,
  myUid,
  mode,
  prizePoolCoins,
  payouts,
  onPlayAgain,
  onBackToHub,
}: VictoryOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!visible) return;
    const isMyWin = Boolean(winnerUid && winnerUid === myUid);
    playGameCue(isMyWin ? 'win' : 'lose');

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const resize = () => {
      const parent = canvas.parentElement;
      const w = parent ? parent.clientWidth : 390;
      const h = parent ? parent.clientHeight : 760;
      canvas.width = w;
      canvas.height = h;
    };
    resize();

    const colors = ['#F5C542', '#38B6FF', '#F43F5E', '#34D399', '#A78BFA', '#FFFBEB'];
    const particles: ConfettiParticle[] = Array.from({ length: 85 }, (_, i) => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * canvas.height * 0.75,
      vx: (Math.random() - 0.5) * 2.4,
      vy: 1.8 + Math.random() * 2.8,
      size: 5 + Math.random() * 6,
      color: colors[i % colors.length],
      rotation: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.18,
      shape: i % 3 === 0 ? 'circle' : 'rect',
    }));

    const tick = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of particles) {
        p.x += p.vx + Math.sin(p.y * 0.025) * 0.5;
        p.y += p.vy;
        p.rotation += p.vRot;
        if (p.y > canvas.height + 20) {
          p.y = -15;
          p.x = Math.random() * canvas.width;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.45, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
        }
        ctx.restore();
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    window.addEventListener('resize', resize);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [visible, winnerUid, myUid]);

  if (!visible) return null;

  const ranked = [...players].sort((a, b) => {
    if (a.uid === winnerUid) return -1;
    if (b.uid === winnerUid) return 1;
    return (b.score || 0) - (a.score || 0);
  });
  const winner = ranked[0] || null;
  const didIWin = Boolean(winner && winner.uid === myUid);

  const payoutMap = new Map<string, number>();
  (payouts || []).forEach((p) => payoutMap.set(p.uid, p.coins));

  return (
    <div className="absolute inset-0 z-[60] bg-[#040914]/88 backdrop-blur-md flex items-center justify-center p-4 overflow-hidden">
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 w-full h-full z-0"
      />

      <div className="relative z-10 w-full max-w-[340px] rounded-3xl bg-gradient-to-b from-[#13223A] to-[#0A1324] border border-amber-400/50 shadow-[0_24px_64px_rgba(0,0,0,0.8)] p-5 text-center space-y-4">
        <div className="flex flex-col items-center">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-400/15 border border-amber-300/45 text-[11px] font-extrabold uppercase tracking-widest text-amber-200 mb-3">
            <Crown className="w-3.5 h-3.5 text-amber-300" />
            <span>{didIWin ? 'Victory!' : 'Match Complete'}</span>
          </div>

          {winner && (
            <div className="relative overflow-visible mb-2">
              <div className="pointer-events-none absolute -inset-3 rounded-full bg-amber-400/25 blur-xl" />
              <div className="relative overflow-visible">
                <AvatarWithFrame
                  avatar={winner.avatarUrl}
                  name={winner.username}
                  frame={winner.frameId}
                  size={68}
                  reserveMargin={false}
                />
              </div>
            </div>
          )}

          <h2 className="text-xl font-black text-white mt-1">
            {winner ? `${winner.username} Wins!` : `${gameTitle} Finished`}
          </h2>
          <p className="text-xs text-slate-300 mt-0.5">
            {mode === 'PAID' && prizePoolCoins > 0
              ? `Prize Pool distributed · ${prizePoolCoins.toLocaleString()} RIVO Coins`
              : 'Practice match complete — XP & daily mission progress saved'}
          </p>
        </div>

        {/* Standings & Prize Breakdown */}
        <div className="rounded-2xl bg-[#070F1E]/90 border border-white/10 divide-y divide-white/[0.06] text-left">
          {ranked.map((p, i) => {
            const coinsWon = payoutMap.get(p.uid) || 0;
            const isTop = i === 0;
            return (
              <div
                key={p.uid}
                className={`px-3 py-2 flex items-center justify-between gap-2 ${
                  isTop ? 'bg-amber-400/[0.08]' : ''
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-5 h-5 rounded-md text-[11px] font-black flex items-center justify-center shrink-0 ${
                      isTop
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-white/10 text-slate-300'
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span className="text-xs font-bold text-white truncate">
                    {p.username}
                    {p.uid === myUid ? ' (You)' : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] font-mono-num text-slate-300">
                    {p.score} pts
                  </span>
                  {mode === 'PAID' && coinsWon > 0 && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-400/20 border border-amber-300/40 text-[11px] font-extrabold text-amber-200 font-mono-num">
                      +<CoinIcon size="xs" />
                      {coinsWon.toLocaleString()}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={onBackToHub}
            className="h-11 rounded-xl bg-[#15243C] hover:bg-[#1E3354] border border-white/15 text-xs font-bold text-slate-100 cursor-pointer active:scale-95"
          >
            Back to Hub
          </button>
          <button
            type="button"
            onClick={onPlayAgain}
            className="h-11 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-300 hover:brightness-105 text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 shadow-[0_8px_22px_rgba(245,197,66,0.35)] cursor-pointer active:scale-95"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Play Again
          </button>
        </div>

        {mode === 'FREE' && (
          <p className="text-[10px] text-emerald-300/85 inline-flex items-center justify-center gap-1">
            <Sparkles className="w-3 h-3" />
            Free practice mode — zero coins wagered
          </p>
        )}
      </div>
    </div>
  );
}
