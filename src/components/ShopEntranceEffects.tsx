import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Crown, FastForward, Sparkles } from 'lucide-react';
import {
  getShopEntranceById,
  type EntranceVisualStyle,
  type ShopEntranceItemConfig,
} from '../config/shopCatalog';
import { AvatarWithFrame } from './AvatarWithFrame';
import { RivoUsername } from './RivoBrand';
import { VipBadge } from './VipBadge';
import { useDocumentVisibility } from '../hooks/useDocumentVisibility';

export interface ShopEntranceRenderData {
  eventId: string;
  entranceEffectId: string;
  username: string;
  avatarUrl?: string;
  frameId?: string | null;
  nameColor?: string | null;
  vipLevel?: number;
  downgradedFromFullScreen?: boolean;
}

/**
 * Synthesizes a subtle, pleasant Web Audio entrance sound for Full-Screen Entrances.
 * Fails silently if browser autoplay policy blocks AudioContext before user gesture.
 */
function playFullScreenEntranceSound(style: EntranceVisualStyle) {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.001, now);
    master.gain.exponentialRampToValueAtTime(0.14, now + 0.14);
    master.gain.exponentialRampToValueAtTime(0.0008, now + 1.9);
    master.connect(ctx.destination);

    const chordSets: Record<string, number[]> = {
      dragon_flight: [146.83, 220.0, 293.66, 440.0],
      neon_drive: [196.0, 293.66, 392.0, 587.33],
      phoenix_rise: [261.63, 329.63, 392.0, 523.25, 659.25],
      royal_throne: [220.0, 277.18, 329.63, 440.0, 554.37],
      galaxy_crown: [246.94, 369.99, 493.88, 739.99],
      pegasus_flight: [293.66, 369.99, 440.0, 587.33, 739.99],
    };
    const notes = chordSets[style] || [261.63, 329.63, 392.0, 523.25];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = style === 'neon_drive' ? 'sawtooth' : idx % 2 === 0 ? 'triangle' : 'sine';
      const start = now + idx * 0.085;
      osc.frequency.setValueAtTime(freq * (style === 'neon_drive' ? 0.72 : 1), start);
      if (style === 'neon_drive') {
        osc.frequency.exponentialRampToValueAtTime(freq * 1.35, start + 0.55);
      } else if (style === 'dragon_flight') {
        osc.frequency.exponentialRampToValueAtTime(freq * 1.08, start + 0.7);
      }
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.28 / notes.length, start + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.35);
      osc.connect(gain);
      gain.connect(master);
      osc.start(start);
      osc.stop(start + 1.45);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 2200);
  } catch {
    // Non-blocking audio fallback
  }
}

interface BannerParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vRot: number;
  life: number;
  maxLife: number;
  color: string;
  alpha: number;
}

function drawBannerParticleCanvas(
  ctx: CanvasRenderingContext2D,
  style: EntranceVisualStyle,
  p: BannerParticle,
  alpha: number
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rot);
  ctx.fillStyle = p.color;
  ctx.strokeStyle = p.color;

  if (style === 'rose_petal_rain' || style === 'sakura_wind') {
    ctx.beginPath();
    ctx.ellipse(0, 0, p.size * 1.3, p.size * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (style === 'frost_burst') {
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(-Math.cos(a) * p.size * 1.4, -Math.sin(a) * p.size * 1.4);
      ctx.lineTo(Math.cos(a) * p.size * 1.4, Math.sin(a) * p.size * 1.4);
      ctx.stroke();
    }
  } else if (style === 'neon_streak' || style === 'galaxy_warp' || style === 'neon_drive') {
    ctx.fillRect(-p.size * 2.4, -p.size * 0.35, p.size * 4.8, p.size * 0.7);
  } else if (style === 'thunder_strike') {
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-p.size * 2, -p.size);
    ctx.lineTo(0, 0);
    ctx.lineTo(-p.size * 0.5, p.size * 0.6);
    ctx.lineTo(p.size * 2.1, p.size * 1.4);
    ctx.stroke();
  } else if (style === 'royal_sparkle' || style === 'galaxy_crown' || style === 'royal_throne') {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? p.size * 1.5 : p.size * 0.42;
      const a = (i * Math.PI) / 4;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, p.size * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function EntranceParticlesLayer({
  style,
  colors,
  durationMs,
  burstKey,
  particleCount,
  fullScreen = false,
}: {
  style: EntranceVisualStyle;
  colors: [string, string, string];
  durationMs: number;
  burstKey: string;
  particleCount: number;
  fullScreen?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w: rect.width, h: rect.height };
    };
    let { w, h } = resize();

    const spawn = (): BannerParticle => {
      const color = colors[Math.floor(Math.random() * colors.length)];
      if (style === 'rose_petal_rain' || style === 'sakura_wind') {
        return {
          x: Math.random() * w,
          y: Math.random() * (h * 0.4),
          vx: (style === 'sakura_wind' ? 1.8 : 0.6) + Math.random() * 1.4,
          vy: 0.7 + Math.random() * 1.4,
          size: fullScreen ? 4 + Math.random() * 5 : 2.6 + Math.random() * 3.2,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.12,
          life: 0,
          maxLife: 50 + Math.random() * 50,
          color,
          alpha: 0.92,
        };
      }
      if (style === 'fire_trail' || style === 'dragon_flight' || style === 'phoenix_rise') {
        return {
          x: Math.random() * w,
          y: h * (0.45 + Math.random() * 0.55),
          vx: (Math.random() - 0.3) * (fullScreen ? 3.5 : 1.6),
          vy: -(1.2 + Math.random() * (fullScreen ? 3.4 : 1.8)),
          size: fullScreen ? 3 + Math.random() * 5 : 2 + Math.random() * 3,
          rot: Math.random() * Math.PI,
          vRot: (Math.random() - 0.5) * 0.14,
          life: 0,
          maxLife: 42 + Math.random() * 44,
          color,
          alpha: 0.94,
        };
      }
      if (style === 'neon_streak' || style === 'neon_drive') {
        return {
          x: Math.random() * w * 0.5,
          y: Math.random() * h,
          vx: (fullScreen ? 7.5 : 4.2) + Math.random() * 5.2,
          vy: (Math.random() - 0.5) * 0.5,
          size: fullScreen ? 3.2 + Math.random() * 4.2 : 2 + Math.random() * 2.5,
          rot: 0,
          vRot: 0,
          life: 0,
          maxLife: 28 + Math.random() * 26,
          color,
          alpha: 0.95,
        };
      }
      if (style === 'galaxy_warp' || style === 'galaxy_crown') {
        const angle = Math.random() * Math.PI * 2;
        const speed = (fullScreen ? 2.4 : 1.3) + Math.random() * 2.8;
        return {
          x: w * 0.5 + (Math.random() - 0.5) * 40,
          y: h * 0.5 + (Math.random() - 0.5) * 28,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: fullScreen ? 2.6 + Math.random() * 4 : 1.8 + Math.random() * 2.6,
          rot: angle,
          vRot: 0.04,
          life: 0,
          maxLife: 42 + Math.random() * 42,
          color,
          alpha: 0.92,
        };
      }
      return {
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * (fullScreen ? 2.6 : 1.4),
        vy: -0.4 + (Math.random() - 0.5) * (fullScreen ? 2.2 : 1.2),
        size: fullScreen ? 3 + Math.random() * 4.5 : 2 + Math.random() * 2.8,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.1,
        life: 0,
        maxLife: 42 + Math.random() * 48,
        color,
        alpha: 0.9,
      };
    };

    const particles = Array.from({ length: particleCount }, () => spawn());
    const startTs = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTs;
      const progress = Math.min(1, elapsed / durationMs);
      const env = progress > 0.82 ? Math.max(0, 1 - (progress - 0.82) / 0.18) : 1;

      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vRot;
        p.life += 1;
        if (p.life >= p.maxLife) {
          if (progress < 0.78) particles[i] = spawn();
          continue;
        }
        const a = Math.sin((p.life / p.maxLife) * Math.PI) * p.alpha * env;
        if (a <= 0.01) continue;
        drawBannerParticleCanvas(ctx, style, p, a);
      }

      if (elapsed < durationMs + 120) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    const onResize = () => {
      const dims = resize();
      w = dims.w;
      h = dims.h;
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, [style, colors, durationMs, burstKey, particleCount, fullScreen]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={
        fullScreen
          ? 'pointer-events-none absolute inset-0 w-full h-full z-10'
          : 'pointer-events-none absolute -inset-x-8 -inset-y-8 w-[calc(100%+4rem)] h-[calc(100%+4rem)] z-20'
      }
    />
  );
}

/**
 * Distinct banner surface styling for each of the 10 coded Banner Entrance effects
 */
function getBannerChassisStyle(item: ShopEntranceItemConfig): {
  bg: string;
  border: string;
  glow: string;
  stripe: string;
} {
  const [c1, c2, c3] = item.colors;
  switch (item.style) {
    case 'neon_streak':
      return {
        bg: 'linear-gradient(100deg, rgba(6,16,32,0.94) 0%, rgba(18,12,48,0.92) 55%, rgba(8,26,42,0.92) 100%)',
        border: '#06B6D4',
        glow: '0 10px 32px rgba(6,182,212,0.42), 0 0 24px rgba(236,72,153,0.32)',
        stripe: 'linear-gradient(90deg, transparent, rgba(6,182,212,0.55), rgba(236,72,153,0.55), transparent)',
      };
    case 'golden_rush':
      return {
        bg: 'linear-gradient(100deg, rgba(28,18,4,0.95) 0%, rgba(68,42,8,0.93) 50%, rgba(24,15,4,0.95) 100%)',
        border: '#F5C451',
        glow: '0 12px 34px rgba(245,196,81,0.45), inset 0 1px 0 rgba(254,243,199,0.45)',
        stripe: 'linear-gradient(90deg, transparent, rgba(254,243,199,0.6), rgba(245,158,11,0.5), transparent)',
      };
    case 'rose_petal_rain':
      return {
        bg: 'linear-gradient(100deg, rgba(38,8,20,0.94) 0%, rgba(84,16,40,0.92) 55%, rgba(30,8,18,0.94) 100%)',
        border: '#FB7185',
        glow: '0 12px 32px rgba(244,63,94,0.42)',
        stripe: 'linear-gradient(90deg, transparent, rgba(251,113,133,0.48), transparent)',
      };
    case 'frost_burst':
      return {
        bg: 'linear-gradient(100deg, rgba(7,24,44,0.93) 0%, rgba(16,52,84,0.9) 52%, rgba(9,26,46,0.93) 100%)',
        border: '#7DD3FC',
        glow: '0 12px 34px rgba(56,189,248,0.45), inset 0 1px 0 rgba(224,242,254,0.45)',
        stripe: 'linear-gradient(90deg, transparent, rgba(224,242,254,0.55), rgba(56,189,248,0.45), transparent)',
      };
    case 'thunder_strike':
      return {
        bg: 'linear-gradient(100deg, rgba(8,14,34,0.95) 0%, rgba(24,36,78,0.92) 50%, rgba(12,18,40,0.95) 100%)',
        border: '#FACC15',
        glow: '0 12px 36px rgba(96,165,250,0.45), 0 0 22px rgba(250,204,21,0.36)',
        stripe: 'linear-gradient(90deg, transparent, rgba(250,204,21,0.65), rgba(96,165,250,0.55), transparent)',
      };
    case 'galaxy_warp':
      return {
        bg: 'linear-gradient(100deg, rgba(12,6,34,0.95) 0%, rgba(36,16,84,0.92) 50%, rgba(10,18,48,0.95) 100%)',
        border: '#A855F7',
        glow: '0 12px 36px rgba(139,92,246,0.48), 0 0 20px rgba(56,189,248,0.3)',
        stripe: 'linear-gradient(90deg, transparent, rgba(192,132,252,0.55), rgba(56,189,248,0.45), transparent)',
      };
    case 'sakura_wind':
      return {
        bg: 'linear-gradient(100deg, rgba(44,14,32,0.93) 0%, rgba(92,28,62,0.9) 55%, rgba(40,14,30,0.93) 100%)',
        border: '#F9A8D4',
        glow: '0 12px 32px rgba(244,114,182,0.42)',
        stripe: 'linear-gradient(90deg, transparent, rgba(251,207,232,0.58), transparent)',
      };
    case 'fire_trail':
      return {
        bg: 'linear-gradient(100deg, rgba(36,8,6,0.95) 0%, rgba(88,24,10,0.93) 50%, rgba(32,10,6,0.95) 100%)',
        border: '#F97316',
        glow: '0 12px 36px rgba(239,68,68,0.48), 0 0 24px rgba(249,115,22,0.4)',
        stripe: 'linear-gradient(90deg, transparent, rgba(253,224,71,0.6), rgba(239,68,68,0.55), transparent)',
      };
    case 'aurora_wave':
      return {
        bg: 'linear-gradient(100deg, rgba(4,24,26,0.94) 0%, rgba(14,58,64,0.9) 48%, rgba(34,18,64,0.94) 100%)',
        border: '#34D399',
        glow: '0 12px 34px rgba(16,185,129,0.42), 0 0 24px rgba(168,85,247,0.32)',
        stripe: 'linear-gradient(90deg, transparent, rgba(52,211,153,0.55), rgba(56,189,248,0.5), rgba(168,85,247,0.5), transparent)',
      };
    case 'royal_sparkle':
    default:
      return {
        bg: `linear-gradient(100deg, rgba(24,10,44,0.95) 0%, rgba(56,22,86,0.93) 50%, rgba(20,12,38,0.95) 100%)`,
        border: c1,
        glow: `0 12px 38px ${c1}66, 0 0 24px ${c2}44`,
        stripe: `linear-gradient(90deg, transparent, ${c3}88, ${c1}77, transparent)`,
      };
  }
}

/**
 * Plays any of the 10 coded Banner Entrances (or a rate-limited Full-Screen Entrance
 * downgraded to banner) in the middle area of the room screen.
 */
export function ShopBannerEntranceOverlay({
  data,
  onComplete,
  zIndexClass = 'z-[68]',
}: {
  data: ShopEntranceRenderData | null;
  onComplete: () => void;
  zIndexClass?: string;
}) {
  const isTabVisible = useDocumentVisibility();
  const item = useMemo(
    () => (data ? getShopEntranceById(data.entranceEffectId) : null),
    [data]
  );
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const activeId = data?.eventId ?? null;
  const durationMs = item?.kind === 'BANNER' ? item.animationDurationMs : 3400;

  useEffect(() => {
    if (!activeId || !isTabVisible) return;
    const t = window.setTimeout(() => onCompleteRef.current(), durationMs);
    return () => window.clearTimeout(t);
  }, [activeId, durationMs, isTabVisible]);

  if (!isTabVisible || !data || !item) return null;
  const chassis = getBannerChassisStyle(item);
  const [c1, c2] = item.colors;

  return (
    <AnimatePresence mode="wait">
      <div
        key={data.eventId}
        role="status"
        aria-live="polite"
        className={`fixed top-[42%] -translate-y-1/2 left-1/2 -translate-x-1/2 ${zIndexClass} pointer-events-none px-3 w-full max-w-[400px] flex items-center justify-center`}
      >
        <motion.div
          initial={{ opacity: 0, x: -90, scale: 0.92 }}
          animate={{ opacity: [0, 1, 1, 0], x: [-90, 0, 0, 72], scale: [0.92, 1, 1, 0.96] }}
          exit={{ opacity: 0, x: 72 }}
          transition={{
            duration: durationMs / 1000,
            times: [0, 0.14, 0.84, 1],
            ease: [0.16, 1, 0.3, 1],
          }}
          className="relative w-full overflow-visible"
        >
          {/* Outer atmospheric aura */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-x-5 -inset-y-2 rounded-full blur-xl opacity-75"
            style={{ background: chassis.stripe }}
          />

          {/* Live coded particle canvas */}
          <EntranceParticlesLayer
            style={item.style}
            colors={item.colors}
            durationMs={durationMs}
            burstKey={data.eventId}
            particleCount={42}
          />

          {/* Royal Sparkle crown topper */}
          {item.style === 'royal_sparkle' && (
            <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#F5C451] to-[#FDE68A] text-[#1A0D05] text-[9px] font-black tracking-widest shadow-lg">
              <Crown className="w-3 h-3" />
              <span>ROYAL</span>
            </div>
          )}

          {/* Main Banner Chassis */}
          <div
            className="relative z-10 min-h-[72px] w-full rounded-full overflow-visible flex items-center gap-3 px-3.5 py-2 border backdrop-blur-md"
            style={{
              background: chassis.bg,
              borderColor: chassis.border,
              boxShadow: chassis.glow,
            }}
          >
            {/* Clipped background effects container so sweep/lightning stay inside pill without clipping AvatarWithFrame */}
            <div className="pointer-events-none absolute inset-0 rounded-full overflow-hidden">
              {/* Sweeping highlight beam */}
              <motion.div
                aria-hidden="true"
                initial={{ x: '-120%' }}
                animate={{ x: '240%' }}
                transition={{ duration: 1.5, repeat: 1, ease: 'easeInOut' }}
                className="pointer-events-none absolute inset-y-0 w-1/2 skew-x-[-22deg] opacity-70"
                style={{ background: chassis.stripe }}
              />

              {/* Thunder lightning SVG accent */}
              {item.style === 'thunder_strike' && (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 360 72"
                  className="pointer-events-none absolute inset-0 w-full h-full opacity-55"
                >
                  <path
                    d="M12 18 L54 12 L46 28 L92 16 M268 54 L310 42 L302 58 L348 48"
                    stroke="#FACC15"
                    strokeWidth="2"
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </div>

            {/* Avatar with equipped frame */}
            <div className="relative z-10 shrink-0 overflow-visible">
              <AvatarWithFrame
                avatar={data.avatarUrl || ''}
                name={data.username}
                frame={data.frameId || 'default'}
                size={46}
              />
            </div>

            {/* Name + VIP badge + Effect line */}
            <div className="relative z-10 min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-sm sm:text-[15px] font-extrabold text-white truncate [text-shadow:0_1px_4px_rgba(0,0,0,0.85)]">
                  <RivoUsername
                    name={data.username}
                    nameColor={data.nameColor}
                    vipLevel={data.vipLevel || 0}
                  />
                </span>
                {(data.vipLevel || 0) > 0 && (
                  <VipBadge level={data.vipLevel || 0} size={22} />
                )}
              </div>
              <div className="flex items-center gap-1.5 mt-0.5 text-[11px] font-medium text-white/85 truncate">
                <span
                  className="font-bold tracking-wide text-[10px]"
                  style={{ color: c1 }}
                >
                  {item.name}
                </span>
                <span aria-hidden="true" className="opacity-50">·</span>
                <span className="truncate">entered the room</span>
              </div>
            </div>

            {/* Right-side glowing emblem */}
            <div
              className="relative z-10 w-8 h-8 rounded-full flex items-center justify-center shrink-0 border"
              style={{
                background: `radial-gradient(circle, ${c1}44 0%, ${c2}22 100%)`,
                borderColor: `${c1}88`,
              }}
            >
              <Sparkles className="w-4 h-4" style={{ color: c1 }} />
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}

/**
 * Code-drawn SVG fallback emblem when a full-screen entrance gift image is missing or fails to load
 */
function FullScreenFallbackArt({ item }: { item: ShopEntranceItemConfig }) {
  const [c1, c2, c3] = item.colors;
  return (
    <svg viewBox="0 0 240 240" className="w-48 h-48 sm:w-56 sm:h-56 drop-shadow-[0_0_32px_rgba(255,255,255,0.4)]">
      <defs>
        <linearGradient id={`fsGrad_${item.id}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={c3} />
          <stop offset="50%" stopColor={c1} />
          <stop offset="100%" stopColor={c2} />
        </linearGradient>
      </defs>
      <circle cx="120" cy="120" r="88" fill={`url(#fsGrad_${item.id})`} opacity="0.24" />
      <circle cx="120" cy="120" r="68" fill="none" stroke={c1} strokeWidth="3" strokeDasharray="8 6" />
      <path
        d="M120 42 L144 96 L202 102 L158 140 L170 198 L120 168 L70 198 L82 140 L38 102 L96 96 Z"
        fill={`url(#fsGrad_${item.id})`}
        stroke={c3}
        strokeWidth="3"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Plays any of the 6 Full-Screen Cinematic Entrances (3.6–4.0s, skippable, with sound,
 * canvas particles, dim overlay, gift artwork, and "<name> has entered" name card).
 */
export function ShopFullScreenEntranceOverlay({
  data,
  onComplete,
  zIndexClass = 'z-[95]',
}: {
  data: ShopEntranceRenderData | null;
  onComplete: () => void;
  zIndexClass?: string;
}) {
  const isTabVisible = useDocumentVisibility();
  const [imgFailed, setImgFailed] = useState(false);
  const item = useMemo(
    () => (data ? getShopEntranceById(data.entranceEffectId) : null),
    [data]
  );

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const activeId = data?.eventId ?? null;
  const durationMs = item?.animationDurationMs ?? 3800;

  useEffect(() => {
    setImgFailed(false);
  }, [activeId]);

  useEffect(() => {
    if (!activeId || !item || !isTabVisible) return;
    playFullScreenEntranceSound(item.style);
    const t = window.setTimeout(() => onCompleteRef.current(), durationMs);
    return () => window.clearTimeout(t);
  }, [activeId, item, durationMs, isTabVisible]);

  if (!isTabVisible || !data || !item) return null;

  const [c1, c2, c3] = item.colors;
  const totalSec = durationMs / 1000;

  // Distinct motion trajectory per full-screen entrance theme
  const heroMotion = (() => {
    switch (item.style) {
      case 'dragon_flight':
        return {
          initial: { x: '-115vw', y: 40, scale: 0.72, rotate: -10, opacity: 0 },
          animate: {
            x: ['-115vw', '-8vw', '8vw', '115vw'],
            y: [40, -18, 12, -50],
            scale: [0.72, 1.16, 1.12, 0.88],
            rotate: [-10, 4, -3, 12],
            opacity: [0, 1, 1, 0],
          },
          times: [0, 0.28, 0.74, 1],
        };
      case 'neon_drive':
        return {
          initial: { x: '-120vw', y: 45, scale: 0.78, skewX: -12, opacity: 0 },
          animate: {
            x: ['-120vw', '-2vw', '4vw', '125vw'],
            y: [45, 10, 10, 0],
            scale: [0.78, 1.14, 1.14, 0.92],
            skewX: [-12, -3, 0, 14],
            opacity: [0, 1, 1, 0],
          },
          times: [0, 0.25, 0.76, 1],
        };
      case 'phoenix_rise':
        return {
          initial: { y: '65vh', scale: 0.52, opacity: 0 },
          animate: {
            y: ['65vh', '-4vh', '-8vh', '-42vh'],
            scale: [0.52, 1.18, 1.12, 0.95],
            opacity: [0, 1, 1, 0],
          },
          times: [0, 0.3, 0.76, 1],
        };
      case 'royal_throne':
        return {
          initial: { y: '-65vh', scale: 0.72, opacity: 0 },
          animate: {
            y: ['-65vh', '0vh', '0vh', '8vh'],
            scale: [0.72, 1.1, 1.14, 1.0],
            opacity: [0, 1, 1, 0],
          },
          times: [0, 0.3, 0.78, 1],
        };
      case 'galaxy_crown':
        return {
          initial: { scale: 0.2, rotate: -35, opacity: 0 },
          animate: {
            scale: [0.2, 1.18, 1.08, 1.35],
            rotate: [-35, 6, -4, 18],
            opacity: [0, 1, 1, 0],
          },
          times: [0, 0.28, 0.78, 1],
        };
      case 'pegasus_flight':
      default:
        return {
          initial: { x: '110vw', y: 70, scale: 0.7, rotate: 8, opacity: 0 },
          animate: {
            x: ['110vw', '4vw', '-6vw', '-115vw'],
            y: [70, -14, -20, -85],
            scale: [0.7, 1.15, 1.12, 0.84],
            rotate: [8, -4, -2, -12],
            opacity: [0, 1, 1, 0],
          },
          times: [0, 0.3, 0.74, 1],
        };
    }
  })();

  return (
    <AnimatePresence>
      <motion.div
        key={data.eventId}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.25 }}
        role="dialog"
        aria-label={`${data.username} entrance animation`}
        className={`fixed inset-0 ${zIndexClass} flex flex-col items-center justify-center overflow-hidden bg-black/72 backdrop-blur-[3px]`}
      >
        {/* Radial themed ambient atmosphere */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(ellipse 75% 58% at 50% 44%, ${c1}38 0%, ${c2}22 45%, rgba(4,7,14,0.92) 85%)`,
          }}
        />

        {/* Volumetric light rays for Royal Throne / Galaxy Crown */}
        {(item.style === 'royal_throne' || item.style === 'galaxy_crown') && (
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, rotate: 0 }}
            animate={{ opacity: [0, 0.65, 0.5, 0], rotate: 45 }}
            transition={{ duration: totalSec, ease: 'linear' }}
            className="pointer-events-none absolute w-[150vmax] h-[150vmax] opacity-40"
            style={{
              background: `repeating-conic-gradient(from 0deg, ${c1}26 0deg 12deg, transparent 12deg 30deg)`,
            }}
          />
        )}

        {/* Full-screen particle canvas */}
        <EntranceParticlesLayer
          style={item.style}
          colors={item.colors}
          durationMs={durationMs}
          burstKey={data.eventId}
          particleCount={90}
          fullScreen
        />

        {/* Skippable button (always tappable >= 44px) */}
        <button
          type="button"
          onClick={() => onCompleteRef.current()}
          className="absolute top-4 right-4 z-30 min-h-[40px] px-3.5 rounded-full bg-black/65 hover:bg-black/85 border border-white/25 text-xs font-semibold text-white inline-flex items-center gap-1.5 backdrop-blur-md cursor-pointer shadow-lg"
        >
          <span>Skip</span>
          <FastForward className="w-3.5 h-3.5" />
        </button>

        {/* Hero Animated Artwork */}
        <motion.div
          initial={heroMotion.initial}
          animate={heroMotion.animate}
          transition={{
            duration: totalSec,
            times: heroMotion.times,
            ease: [0.16, 1, 0.3, 1],
          }}
          className="relative z-20 flex items-center justify-center pointer-events-none select-none mb-6"
        >
          <div
            aria-hidden="true"
            className="absolute w-64 h-64 sm:w-80 sm:h-80 rounded-full blur-3xl opacity-65"
            style={{ background: `radial-gradient(circle, ${c1}99 0%, ${c2}44 55%, transparent 78%)` }}
          />
          {item.artworkUrl && !imgFailed ? (
            <img
              src={item.artworkUrl}
              alt={item.name}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="relative z-10 w-56 h-56 sm:w-72 sm:h-72 object-contain drop-shadow-[0_18px_42px_rgba(0,0,0,0.75)]"
            />
          ) : (
            <div className="relative z-10">
              <FullScreenFallbackArt item={item} />
            </div>
          )}
        </motion.div>

        {/* Dramatic Name Card ("<name> has entered") */}
        <motion.div
          initial={{ opacity: 0, y: 36, scale: 0.92 }}
          animate={{ opacity: [0, 1, 1, 0], y: [36, 0, 0, -12], scale: [0.92, 1, 1, 0.96] }}
          transition={{
            duration: totalSec,
            times: [0, 0.18, 0.84, 1],
            ease: [0.16, 1, 0.3, 1],
          }}
          className="relative z-20 w-[calc(100%-32px)] max-w-[380px] rounded-3xl border px-5 py-4 backdrop-blur-xl pointer-events-none"
          style={{
            background:
              'linear-gradient(135deg, rgba(11,16,30,0.92) 0%, rgba(20,24,46,0.88) 100%)',
            borderColor: `${c1}AA`,
            boxShadow: `0 18px 48px rgba(0,0,0,0.75), 0 0 36px ${c1}55`,
          }}
        >
          <div className="flex items-center gap-3.5">
            <div className="shrink-0">
              <AvatarWithFrame
                avatar={data.avatarUrl || ''}
                name={data.username}
                frame={data.frameId || 'default'}
                size={56}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide" style={{ color: c3 }}>
                <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: c1 }} />
                <span className="truncate">{item.name}</span>
              </div>
              <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                <span className="text-base sm:text-lg font-extrabold text-white truncate">
                  <RivoUsername
                    name={data.username}
                    nameColor={data.nameColor}
                    vipLevel={data.vipLevel || 0}
                  />
                </span>
                {(data.vipLevel || 0) > 0 && (
                  <VipBadge level={data.vipLevel || 0} size={24} />
                )}
              </div>
              <p className="text-xs font-medium text-[#D6E4F5] mt-0.5 truncate">
                {data.username} has entered
              </p>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
