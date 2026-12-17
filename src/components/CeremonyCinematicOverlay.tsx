import React, { useEffect } from 'react';
import { Heart, Sparkles, X } from 'lucide-react';
import type { ServerCoupleBannerPayload } from '../types/rivo';
import { RivoAvatar } from './RivoBrand';
import { RingCollectionArtwork } from './RingCollectionArtwork';

const PETALS = Array.from({ length: 18 }, (_, i) => ({
  id: i,
  leftPct: ((i * 17 + 5) % 92) + 4,
  delaySec: (i % 6) * 0.35,
  durationSec: 3.4 + (i % 4) * 0.55,
  sizePx: 10 + (i % 3) * 4,
  hue: i % 3 === 0 ? '#f472b6' : i % 3 === 1 ? '#fbbf24' : '#fda4af',
}));

const FIREWORK_BURSTS = [
  { id: 0, left: '18%', top: '22%', color: '#fbbf24', delay: '0.2s' },
  { id: 1, left: '82%', top: '24%', color: '#f472b6', delay: '0.7s' },
  { id: 2, left: '24%', top: '72%', color: '#38bdf8', delay: '1.2s' },
  { id: 3, left: '78%', top: '68%', color: '#fde047', delay: '1.6s' },
];

export const CeremonyCinematicOverlay: React.FC<{
  ceremony: ServerCoupleBannerPayload | null;
  onClose: () => void;
}> = ({ ceremony, onClose }) => {
  useEffect(() => {
    if (!ceremony) return;
    const timer = window.setTimeout(() => {
      onClose();
    }, 5800);
    return () => window.clearTimeout(timer);
  }, [ceremony, onClose]);

  if (!ceremony) return null;

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-950/92 backdrop-blur-md flex items-center justify-center p-4 overflow-hidden select-none"
      role="dialog"
      aria-label="Wedding Ceremony Cinematic"
    >
      <style>{`
        @keyframes rivoCeremonyRingZoom {
          0% { transform: scale(0.35) rotate(-14deg); opacity: 0; }
          35% { transform: scale(1.12) rotate(4deg); opacity: 1; }
          65% { transform: scale(1.0) rotate(0deg); opacity: 1; }
          100% { transform: scale(1.06) rotate(0deg); opacity: 1; }
        }
        @keyframes rivoCeremonyPetalFall {
          0% { transform: translate3d(0, -10vh, 0) rotate(0deg); opacity: 0; }
          15% { opacity: 0.95; }
          85% { opacity: 0.9; }
          100% { transform: translate3d(24px, 108vh, 0) rotate(320deg); opacity: 0; }
        }
        @keyframes rivoCeremonyFirework {
          0% { transform: scale(0.15); opacity: 0; }
          30% { transform: scale(1.1); opacity: 1; }
          100% { transform: scale(1.9); opacity: 0; }
        }
        @keyframes rivoCeremonyGlowPulse {
          0%, 100% { transform: scale(0.95); opacity: 0.45; }
          50% { transform: scale(1.18); opacity: 0.85; }
        }
      `}</style>

      {/* Radial spotlight backdrop */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(244,114,182,0.34), rgba(245,196,81,0.14) 36%, rgba(11,16,32,0.94) 76%)',
        }}
      />

      {/* Falling romantic petals */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {PETALS.map((petal) => (
          <span
            key={petal.id}
            style={{
              position: 'absolute',
              left: `${petal.leftPct}%`,
              top: '-24px',
              width: `${petal.sizePx}px`,
              height: `${Math.round(petal.sizePx * 0.65)}px`,
              borderRadius: '65% 35% 70% 30%',
              backgroundColor: petal.hue,
              boxShadow: `0 0 10px ${petal.hue}`,
              animation: `rivoCeremonyPetalFall ${petal.durationSec}s linear ${petal.delaySec}s infinite`,
            }}
          />
        ))}
      </div>

      {/* Fireworks bursts */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {FIREWORK_BURSTS.map((fw) => (
          <div
            key={fw.id}
            style={{
              position: 'absolute',
              left: fw.left,
              top: fw.top,
              width: '120px',
              height: '120px',
              marginLeft: '-60px',
              marginTop: '-60px',
              borderRadius: '9999px',
              border: `2px dashed ${fw.color}`,
              boxShadow: `0 0 28px ${fw.color}, inset 0 0 22px ${fw.color}`,
              animation: `rivoCeremonyFirework 1.9s ease-out ${fw.delay} infinite`,
            }}
          />
        ))}
      </div>

      {/* Skip / Close button */}
      <button
        type="button"
        onClick={onClose}
        aria-label="Close ceremony"
        className="absolute top-4 right-4 z-20 min-h-[40px] px-3.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
      >
        <span>Skip</span>
        <X className="w-4 h-4" />
      </button>

      {/* Center Stage */}
      <div className="relative z-10 w-full max-w-md text-center space-y-5">
        <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-500/20 border border-amber-300/45 text-[11px] font-extrabold uppercase tracking-widest text-amber-200">
          <Sparkles className="w-3.5 h-3.5 text-amber-300" />
          <span>{ceremony.headline || 'Royal Wedding Ceremony'}</span>
        </div>

        {/* Zooming Wedding Ring */}
        <div className="relative flex items-center justify-center py-2">
          <div
            className="absolute w-44 h-44 rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(251,191,36,0.45) 0%, rgba(244,114,182,0.22) 55%, transparent 75%)',
              animation: 'rivoCeremonyGlowPulse 2.2s ease-in-out infinite',
            }}
          />
          <div style={{ animation: 'rivoCeremonyRingZoom 1.25s cubic-bezier(0.22, 1, 0.36, 1) forwards' }}>
            <RingCollectionArtwork ring={ceremony.ring} size="xl" />
          </div>
        </div>

        {/* Couple Avatars + Names */}
        <div className="flex items-center justify-center gap-4">
          <div className="flex flex-col items-center gap-1.5 min-w-0 max-w-[120px]">
            <div className="p-0.5 rounded-full bg-gradient-to-tr from-amber-400 to-pink-500">
              <RivoAvatar src={ceremony.partnerOneAvatar} name={ceremony.partnerOneName} size="lg" />
            </div>
            <p className="text-sm font-extrabold text-white truncate w-full">
              {ceremony.partnerOneName}
            </p>
          </div>

          <Heart className="w-7 h-7 text-pink-400 fill-pink-400 shrink-0 animate-pulse" />

          <div className="flex flex-col items-center gap-1.5 min-w-0 max-w-[120px]">
            <div className="p-0.5 rounded-full bg-gradient-to-tr from-pink-500 to-amber-400">
              <RivoAvatar src={ceremony.partnerTwoAvatar} name={ceremony.partnerTwoName} size="lg" />
            </div>
            <p className="text-sm font-extrabold text-white truncate w-full">
              {ceremony.partnerTwoName}
            </p>
          </div>
        </div>

        <div className="space-y-1">
          <p className="text-base font-extrabold text-amber-200">{ceremony.ringName}</p>
          <p className="text-xs text-pink-100/90 leading-relaxed max-w-xs mx-auto">
            {ceremony.subline ||
              `${ceremony.partnerOneName} & ${ceremony.partnerTwoName} are celebrating their Wedding Ceremony!`}
          </p>
          <p className="text-[11px] text-amber-300/80 pt-1">
            Server-wide wedding banner broadcast live across RIVO
          </p>
        </div>
      </div>
    </div>
  );
};
