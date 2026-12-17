import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { RivoUsername } from './RivoBrand';
import { VipBadge } from './VipBadge';
import { useDocumentVisibility } from '../hooks/useDocumentVisibility';

export type VipEntranceTierId =
  | 'BLUE_SILVER'
  | 'TEAL_RIBBON'
  | 'PURPLE_GOLD_FLAME'
  | 'RED_GOLD_FIRE'
  | 'ROYAL_RAINBOW_BURST';

export interface VipEntranceTierConfig {
  tierId: VipEntranceTierId;
  minLevel: number;
  maxLevel: number;
  label: string;
  description: string;
  /** Primary streak, metallic badge, and sparkle colors (easy to edit) */
  colors: string[];
  /** Number of canvas sparkles/stars/particles */
  particleCount: number;
  /** Total effect duration in milliseconds */
  duration: number;
  /** Sequence timings (ms): streak -> badge -> username (~600ms) -> hold (~1500ms+) -> fade out right */
  badgeDelayMs: number;
  usernameDelayMs: number;
  fadeOutDurationMs: number;
  hasBadgeShine: boolean;
  hasBadgePulse: boolean;
  hasWideSpread: boolean;
  hasScreenGlow: boolean;
  hasCrown: boolean;
  isFullWidth: boolean;
}

/**
 * Editable VIP Entrance Effect configuration (VIP 3–15).
 * VIP 1–2 intentionally have no entrance effect.
 */
export const VIP_ENTRANCE_CONFIG: VipEntranceTierConfig[] = [
  {
    tierId: 'BLUE_SILVER',
    minLevel: 3,
    maxLevel: 4,
    label: 'Silver Streak',
    description: 'Blue + silver soft light streak with calm white/blue sparkles',
    colors: ['#38B6FF', '#C0D6F0', '#E2E8F0', '#FFFFFF'],
    particleCount: 22,
    duration: 2500,
    badgeDelayMs: 180,
    usernameDelayMs: 600,
    fadeOutDurationMs: 360,
    hasBadgeShine: true,
    hasBadgePulse: false,
    hasWideSpread: false,
    hasScreenGlow: false,
    hasCrown: false,
    isFullWidth: false,
  },
  {
    tierId: 'TEAL_RIBBON',
    minLevel: 5,
    maxLevel: 7,
    label: 'Emerald Ribbon',
    description: 'Teal-green ribbon streak, small stars & metallic badge shine',
    colors: ['#14B8A6', '#34D399', '#99F6E4', '#FEF08A'],
    particleCount: 34,
    duration: 3000,
    badgeDelayMs: 180,
    usernameDelayMs: 600,
    fadeOutDurationMs: 380,
    hasBadgeShine: true,
    hasBadgePulse: false,
    hasWideSpread: false,
    hasScreenGlow: false,
    hasCrown: false,
    isFullWidth: false,
  },
  {
    tierId: 'PURPLE_GOLD_FLAME',
    minLevel: 8,
    maxLevel: 11,
    label: 'Imperial Flame',
    description: 'Purple + gold flame streak with pulsing VIP badge glow',
    colors: ['#A855F7', '#F59E0B', '#FDE68A', '#D8B4FE'],
    particleCount: 48,
    duration: 3500,
    badgeDelayMs: 180,
    usernameDelayMs: 600,
    fadeOutDurationMs: 400,
    hasBadgeShine: true,
    hasBadgePulse: true,
    hasWideSpread: false,
    hasScreenGlow: false,
    hasCrown: false,
    isFullWidth: false,
  },
  {
    tierId: 'RED_GOLD_FIRE',
    minLevel: 12,
    maxLevel: 14,
    label: 'Phoenix Fire',
    description: 'Wide red-gold fire streak spreading past the banner with soft screen glow',
    colors: ['#EF4444', '#F97316', '#FACC15', '#FEF08A'],
    particleCount: 72,
    duration: 4000,
    badgeDelayMs: 180,
    usernameDelayMs: 600,
    fadeOutDurationMs: 420,
    hasBadgeShine: true,
    hasBadgePulse: true,
    hasWideSpread: true,
    hasScreenGlow: true,
    hasCrown: false,
    isFullWidth: false,
  },
  {
    tierId: 'ROYAL_RAINBOW_BURST',
    minLevel: 15,
    maxLevel: 15,
    label: 'Royal Rainbow Burst',
    description: 'Full-width gold + rainbow royal burst, crowned badge & heavy particles',
    colors: ['#FACC15', '#FF6B6B', '#F472B6', '#A855F7', '#38BDF8', '#34D399'],
    particleCount: 110,
    duration: 4500,
    badgeDelayMs: 180,
    usernameDelayMs: 600,
    fadeOutDurationMs: 440,
    hasBadgeShine: true,
    hasBadgePulse: true,
    hasWideSpread: true,
    hasScreenGlow: true,
    hasCrown: true,
    isFullWidth: true,
  },
];

export const MAX_VIP_ENTRANCE_QUEUE = 5;

export function getVipEntranceConfig(vipLevel: number): VipEntranceTierConfig | null {
  const lvl = Math.floor(Number(vipLevel) || 0);
  if (lvl < 3) return null;
  for (let i = VIP_ENTRANCE_CONFIG.length - 1; i >= 0; i--) {
    if (lvl >= VIP_ENTRANCE_CONFIG[i].minLevel) {
      return VIP_ENTRANCE_CONFIG[i];
    }
  }
  return null;
}

export interface VipEntranceItem {
  id: string;
  username: string;
  vipLevel: number;
  nameColor?: string | null;
}

/**
 * Sequential non-overlapping VIP entrance queue hook.
 * - Ignores VIP 1–2 entrances.
 * - Deduplicates by event id so an entrance never plays twice or replays on re-render.
 * - Caps queue at 5 items, skipping older waiting entries while keeping the currently playing one intact.
 */
export function useVipEntranceQueue() {
  const [queue, setQueue] = useState<VipEntranceItem[]>([]);
  const seenIdsRef = useRef<Set<string>>(new Set());

  const capQueuePreservingActive = (items: VipEntranceItem[]): VipEntranceItem[] => {
    if (items.length <= MAX_VIP_ENTRANCE_QUEUE) return items;
    const [active, ...waiting] = items;
    return [active, ...waiting.slice(-(MAX_VIP_ENTRANCE_QUEUE - 1))];
  };

  const rememberId = (id: string) => {
    seenIdsRef.current.add(id);
    if (seenIdsRef.current.size > 200) {
      const oldest = seenIdsRef.current.values().next().value;
      if (oldest) seenIdsRef.current.delete(oldest);
    }
  };

  const enqueue = useCallback((item: VipEntranceItem) => {
    if (!getVipEntranceConfig(item.vipLevel)) return;
    if (seenIdsRef.current.has(item.id)) return;
    rememberId(item.id);
    setQueue((prev) => {
      if (prev.some((x) => x.id === item.id)) return prev;
      return capQueuePreservingActive([...prev, item]);
    });
  }, []);

  const enqueueMany = useCallback((items: VipEntranceItem[]) => {
    const eligible = items.filter(
      (it) => Boolean(getVipEntranceConfig(it.vipLevel)) && !seenIdsRef.current.has(it.id)
    );
    if (!eligible.length) return;
    eligible.forEach((it) => rememberId(it.id));
    setQueue((prev) => {
      const inQueue = new Set(prev.map((x) => x.id));
      const added = eligible.filter((x) => !inQueue.has(x.id));
      if (!added.length) return prev;
      return capQueuePreservingActive([...prev, ...added]);
    });
  }, []);

  const handleComplete = useCallback((completedId?: string) => {
    setQueue((prev) => {
      if (!prev.length) return prev;
      if (!completedId) return prev.slice(1);
      return prev[0].id === completedId
        ? prev.slice(1)
        : prev.filter((x) => x.id !== completedId);
    });
  }, []);

  const clearQueue = useCallback(() => {
    setQueue([]);
    seenIdsRef.current.clear();
  }, []);

  return {
    currentItem: queue[0] ?? null,
    queue,
    enqueue,
    enqueueMany,
    handleComplete,
    clearQueue,
  };
}

interface CanvasParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  color: string;
  shape: 'sparkle' | 'star' | 'ember' | 'confetti';
  rotation: number;
  vRot: number;
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rot: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rad = i % 2 === 0 ? r : r * 0.34;
    const angle = (i * Math.PI) / 4;
    const px = Math.cos(angle) * rad;
    const py = Math.sin(angle) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function VipParticlesCanvas({
  config,
  burstKey,
}: {
  config: VipEntranceTierConfig;
  burstKey: string;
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
    const updateSize = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w: rect.width, h: rect.height };
    };
    let { w, h } = updateSize();

    const makeParticle = (initialSweep: boolean): CanvasParticle => {
      const color = config.colors[Math.floor(Math.random() * config.colors.length)];
      const centerY = h * 0.5;
      // Start sparkles along the left-to-center incoming streak path
      const startX = initialSweep
        ? w * (0.04 + Math.random() * 0.44)
        : w * (0.1 + Math.random() * 0.8);

      if (config.tierId === 'ROYAL_RAINBOW_BURST') {
        const angle = Math.random() * Math.PI * 2;
        const speed = initialSweep ? 1.2 + Math.random() * 3.1 : 0.45 + Math.random() * 1.5;
        return {
          x: initialSweep ? w * (0.18 + Math.random() * 0.55) : startX,
          y: centerY + (Math.random() - 0.5) * 30,
          vx: Math.cos(angle) * speed + (initialSweep ? 0.8 : 0.2),
          vy: Math.sin(angle) * speed - 0.25,
          size: 2.2 + Math.random() * 3.4,
          alpha: 0.95,
          life: 0,
          maxLife: 45 + Math.random() * 55,
          color,
          shape: Math.random() > 0.42 ? 'star' : 'confetti',
          rotation: Math.random() * Math.PI,
          vRot: (Math.random() - 0.5) * 0.14,
        };
      }

      if (config.tierId === 'RED_GOLD_FIRE') {
        return {
          x: startX,
          y: centerY + (Math.random() - 0.5) * 28,
          vx: (initialSweep ? 1.4 : 0.6) + Math.random() * 1.8,
          vy: -0.45 - Math.random() * 1.1,
          size: 2 + Math.random() * 3.1,
          alpha: 0.92,
          life: 0,
          maxLife: 38 + Math.random() * 44,
          color,
          shape: Math.random() > 0.35 ? 'ember' : 'star',
          rotation: Math.random() * Math.PI,
          vRot: (Math.random() - 0.5) * 0.1,
        };
      }

      if (config.tierId === 'PURPLE_GOLD_FLAME') {
        return {
          x: startX,
          y: centerY + 4 + (Math.random() - 0.5) * 24,
          vx: (initialSweep ? 1.1 : 0.45) + Math.random() * 1.15,
          vy: -0.5 - Math.random() * 1.0,
          size: 1.8 + Math.random() * 2.7,
          alpha: 0.9,
          life: 0,
          maxLife: 35 + Math.random() * 40,
          color,
          shape: Math.random() > 0.38 ? 'ember' : 'sparkle',
          rotation: Math.random() * Math.PI,
          vRot: 0.06,
        };
      }

      if (config.tierId === 'TEAL_RIBBON') {
        return {
          x: startX,
          y: centerY + (Math.random() - 0.5) * 26,
          vx: (initialSweep ? 1.0 : 0.45) + Math.random() * 0.95,
          vy: -0.22 - Math.random() * 0.55,
          size: 2.1 + Math.random() * 2.6,
          alpha: 0.9,
          life: 0,
          maxLife: 38 + Math.random() * 38,
          color,
          shape: 'star',
          rotation: Math.random() * Math.PI,
          vRot: (Math.random() - 0.5) * 0.08,
        };
      }

      // BLUE_SILVER (VIP 3–4)
      return {
        x: startX,
        y: centerY + (Math.random() - 0.5) * 22,
        vx: (initialSweep ? 0.9 : 0.4) + Math.random() * 0.75,
        vy: (Math.random() - 0.5) * 0.35,
        size: 1.5 + Math.random() * 2.1,
        alpha: 0.85,
        life: 0,
        maxLife: 30 + Math.random() * 28,
        color,
        shape: 'sparkle',
        rotation: Math.random() * Math.PI,
        vRot: 0.04,
      };
    };

    const particles: CanvasParticle[] = Array.from(
      { length: config.particleCount },
      (_, idx) => makeParticle(idx < Math.floor(config.particleCount * 0.65))
    );

    let rafId = 0;
    const startTs = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTs;
      const progress = Math.min(1, elapsed / config.duration);
      const fadeEnvelope =
        progress > 0.82 ? Math.max(0, 1 - (progress - 0.82) / 0.18) : 1;

      ctx.clearRect(0, 0, w, h);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.rotation += p.vRot;
        p.life += 1;

        if (p.life >= p.maxLife) {
          if (progress < 0.76) {
            particles[i] = makeParticle(false);
          }
          continue;
        }

        const lifeRatio = p.life / p.maxLife;
        const alpha = Math.sin(lifeRatio * Math.PI) * p.alpha * fadeEnvelope;
        if (alpha <= 0.01) continue;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;

        if (p.shape === 'star' || p.shape === 'sparkle') {
          drawFourPointStar(ctx, p.x, p.y, p.size, p.rotation);
        } else if (p.shape === 'confetti') {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.fillRect(-p.size * 0.7, -p.size * 0.38, p.size * 1.4, p.size * 0.76);
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 0.65, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      if (elapsed < config.duration + 120) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    const onResize = () => {
      const dims = updateSize();
      w = dims.w;
      h = dims.h;
    };
    window.addEventListener('resize', onResize);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, [config, burstKey]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute -inset-y-8 z-20 ${
        config.hasWideSpread
          ? '-inset-x-12 w-[calc(100%+6rem)]'
          : '-inset-x-6 w-[calc(100%+3rem)]'
      } h-[calc(100%+4rem)]`}
    />
  );
}

/**
 * Centered VIP Entrance Effect (VIP 3–15).
 * Strict sequence:
 *   1) Glowing light streak sweeps in from left -> center with sparkles.
 *   2) Metallic VIP badge appears FIRST at the left (scale-in + shine).
 *   3) After ~0.6s, username slides/fades in from badge's right side with "entered the room".
 *   4) Hold (~1.5s+), then whole banner fades out to the right.
 *
 * Strictly `pointer-events-none`, 60fps `transform`/`opacity` animations only,
 * centered in the middle area of the room screen (above seats/chat, below top bar).
 */
export function VipEntranceBanner({
  entrance,
  queue,
  onComplete,
  positionClass = 'top-[42%] -translate-y-1/2',
}: {
  entrance?: VipEntranceItem | null;
  queue?: VipEntranceItem[];
  onComplete?: (completedId: string) => void;
  positionClass?: string;
}) {
  const activeItem = useMemo<VipEntranceItem | null>(() => {
    if (queue && queue.length > 0) return queue[0];
    return entrance ?? null;
  }, [entrance, queue]);

  const config = useMemo(
    () => (activeItem ? getVipEntranceConfig(activeItem.vipLevel) : null),
    [activeItem]
  );

  // Store callback in ref so parent re-renders never reset timers or replay the effect
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const isTabVisible = useDocumentVisibility();
  const activeId = activeItem?.id ?? null;
  const activeDuration = config?.duration ?? 0;

  useEffect(() => {
    if (!activeId || !isTabVisible) return;
    if (!activeDuration) {
      onCompleteRef.current?.(activeId);
      return;
    }
    const timer = window.setTimeout(() => {
      onCompleteRef.current?.(activeId);
    }, activeDuration);
    return () => window.clearTimeout(timer);
  }, [activeId, activeDuration, isTabVisible]);

  const primary = config?.colors[0] ?? '#38B6FF';
  const secondary = config?.colors[1] ?? '#C0D6F0';
  const tertiary = config?.colors[2] ?? '#FFFFFF';

  const totalSec = (config?.duration ?? 2500) / 1000;
  const fadeOutSec = (config?.fadeOutDurationMs ?? 380) / 1000;
  const holdEndRatio = Math.max(0.75, Math.min(0.92, (totalSec - fadeOutSec) / totalSec));

  const streakGradient = useMemo(() => {
    if (!config) return '';
    if (config.isFullWidth) {
      return 'linear-gradient(90deg, rgba(250,204,21,0) 0%, rgba(250,204,21,0.58) 18%, rgba(244,114,182,0.52) 40%, rgba(168,85,247,0.52) 60%, rgba(56,189,248,0.52) 82%, rgba(52,211,153,0) 100%)';
    }
    return `linear-gradient(90deg, ${primary}00 0%, ${primary}88 22%, ${secondary}77 56%, ${tertiary}44 82%, ${primary}00 100%)`;
  }, [config, primary, secondary, tertiary]);

  if (!isTabVisible) return null;

  return (
    <AnimatePresence mode="wait">
      {activeItem && config && (
        <React.Fragment key={activeItem.id}>
          {/* Soft Screen Glow for VIP 12–14 & VIP 15 */}
          {config.hasScreenGlow && (
            <motion.div
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: [0, 0.85, 0.65, 0] }}
              exit={{ opacity: 0 }}
              transition={{
                duration: totalSec,
                times: [0, 0.16, holdEndRatio, 1],
                ease: 'easeOut',
              }}
              className="fixed inset-0 z-[64] pointer-events-none"
              style={{
                background: config.isFullWidth
                  ? 'radial-gradient(ellipse at 50% 42%, rgba(250,204,21,0.22) 0%, rgba(168,85,247,0.14) 36%, rgba(56,189,248,0.08) 60%, transparent 78%)'
                  : 'radial-gradient(ellipse at 50% 42%, rgba(249,115,22,0.20) 0%, rgba(239,68,68,0.11) 42%, transparent 72%)',
              }}
            />
          )}

          {/* Centered VC Room Entrance Container (pointer-events-none, non-blocking) */}
          <div
            role="status"
            aria-live="polite"
            className={`fixed ${positionClass} left-1/2 -translate-x-1/2 z-[66] pointer-events-none flex items-center justify-center px-3 ${
              config.isFullWidth ? 'w-full max-w-[460px]' : 'w-auto'
            }`}
          >
            {/* Outer Fade-Out-To-Right Wrapper (runs at end of hold) */}
            <motion.div
              initial={{ opacity: 1, x: 0 }}
              animate={{
                opacity: [1, 1, 0],
                x: [0, 0, 64],
              }}
              exit={{ opacity: 0, x: 64 }}
              transition={{
                duration: totalSec,
                times: [0, holdEndRatio, 1],
                ease: [0.4, 0, 0.2, 1],
              }}
              className={`relative overflow-visible pointer-events-none ${
                config.isFullWidth
                  ? 'w-full max-w-[436px]'
                  : 'w-[320px] min-[390px]:w-[348px] max-w-[calc(100vw-24px)]'
              }`}
            >
              {/* Wide-Spread Outer Fire / Royal Aura Behind Pill (VIP 12–15) */}
              {config.hasWideSpread && (
                <motion.div
                  aria-hidden="true"
                  initial={{ opacity: 0, scaleX: 0.25, x: -90 }}
                  animate={{ opacity: [0, 0.9, 0.72, 0.72], scaleX: [0.25, 1.18, 1.08, 1.08], x: [-90, 0, 0, 0] }}
                  transition={{
                    duration: Math.min(0.65, totalSec * 0.28),
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="pointer-events-none absolute -inset-x-10 -inset-y-3 rounded-full blur-xl z-0"
                  style={{
                    background: streakGradient,
                    willChange: 'transform, opacity',
                  }}
                />
              )}

              {/* Step 1: Glowing Light Streak Sweeping Left -> Center */}
              <motion.div
                aria-hidden="true"
                initial={{ opacity: 0, x: -160, scaleX: 0.35 }}
                animate={{ opacity: [0, 1, 0.92], x: [-160, 0, 0], scaleX: [0.35, 1.06, 1] }}
                transition={{
                  duration: 0.38,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="pointer-events-none absolute -inset-x-4 inset-y-1 rounded-full blur-md z-0"
                style={{
                  background: streakGradient,
                  willChange: 'transform, opacity',
                }}
              />

              {/* Live 60fps Canvas Sparkles / Stars / Flame Particles */}
              <VipParticlesCanvas config={config} burstKey={activeItem.id} />

              {/* Main Rounded Pill (~320x70px on mobile, translucent dark background) */}
              <motion.div
                initial={{ opacity: 0, x: -72, scaleX: 0.84 }}
                animate={{ opacity: 1, x: 0, scaleX: 1 }}
                transition={{
                  duration: 0.34,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="relative z-10 h-[70px] w-full rounded-full overflow-hidden flex items-center gap-3 px-4 border backdrop-blur-md pointer-events-none"
                style={{
                  background:
                    'linear-gradient(95deg, rgba(10, 14, 26, 0.88) 0%, rgba(14, 20, 36, 0.84) 55%, rgba(8, 12, 22, 0.86) 100%)',
                  borderColor: config.isFullWidth ? 'rgba(250, 204, 21, 0.85)' : `${primary}88`,
                  boxShadow: config.isFullWidth
                    ? '0 12px 34px rgba(0, 0, 0, 0.58), 0 0 28px rgba(250, 204, 21, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.28)'
                    : `0 12px 30px rgba(0, 0, 0, 0.55), 0 0 22px ${primary}44, inset 0 1px 0 rgba(255, 255, 255, 0.22)`,
                  willChange: 'transform, opacity',
                }}
              >
                {/* Blurred Gradient Light Streak Inside Pill Behind Badge & Username */}
                <motion.div
                  aria-hidden="true"
                  initial={{ x: '-110%', opacity: 0 }}
                  animate={{ x: ['-110%', '0%', '12%'], opacity: [0, 0.95, 0.65] }}
                  transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                  className="pointer-events-none absolute inset-y-1.5 -inset-x-6 rounded-full blur-lg z-0"
                  style={{
                    background: streakGradient,
                    willChange: 'transform, opacity',
                  }}
                />

                {/* Secondary Shimmer Light Beam */}
                <div
                  aria-hidden="true"
                  className="rivo-vip-streak pointer-events-none absolute inset-y-0 -left-1/3 w-1/2 skew-x-[-22deg] z-0"
                  style={{
                    background: `linear-gradient(90deg, transparent 0%, ${secondary}3d 50%, transparent 100%)`,
                  }}
                />

                {/* Step 2: VIP Badge Appears FIRST at Left of Streak (scale-in + metallic shine) */}
                <motion.div
                  initial={{ opacity: 0, scale: 0.45, x: -16 }}
                  animate={{ opacity: 1, scale: 1, x: 0 }}
                  transition={{
                    duration: 0.34,
                    delay: config.badgeDelayMs / 1000,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  className="relative z-10 shrink-0 pointer-events-none"
                  style={{ willChange: 'transform, opacity' }}
                >
                  {/* VIP 15 Crown on top of the badge */}
                  {config.hasCrown && (
                    <svg
                      viewBox="0 0 28 18"
                      aria-hidden="true"
                      className="w-5 h-3.5 absolute -top-2.5 left-1/2 -translate-x-1/2 z-20"
                    >
                      <defs>
                        <linearGradient id={`vip15Crown_${activeItem.id}`} x1="0%" y1="0%" x2="100%" y2="100%">
                          <stop offset="0%" stopColor="#FFFBEB" />
                          <stop offset="50%" stopColor="#FACC15" />
                          <stop offset="100%" stopColor="#EA580C" />
                        </linearGradient>
                      </defs>
                      <path
                        d="M3 15L1.5 5.5L8.5 9.5L14 2L19.5 9.5L26.5 5.5L25 15H3Z"
                        fill={`url(#vip15Crown_${activeItem.id})`}
                        stroke="#FFFBEB"
                        strokeWidth="1.2"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}

                  {/* Outer Pulse Ring (transform/opacity only for VIP 8+) */}
                  {config.hasBadgePulse && (
                    <span
                      aria-hidden="true"
                      className="rivo-vip-badge-halo pointer-events-none absolute -inset-1 rounded-full"
                      style={{
                        background: `radial-gradient(circle, ${primary}88 0%, transparent 72%)`,
                      }}
                    />
                  )}

                  {/* Unified VIP Badge with level number inside metallic plate */}
                  <div
                    className={`relative inline-flex items-center justify-center overflow-visible ${
                      config.hasBadgePulse ? 'rivo-vip-badge-pulse-gpu' : ''
                    }`}
                  >
                    <VipBadge level={activeItem.vipLevel} size={40} />
                  </div>
                </motion.div>

                {/* Step 3: After ~0.6s, Username Slides/Fades In from Badge's Right Side + "entered the room" */}
                <motion.div
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{
                    duration: 0.36,
                    delay: config.usernameDelayMs / 1000,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="relative z-10 min-w-0 flex-1 flex flex-col justify-center pointer-events-none"
                  style={{ willChange: 'transform, opacity' }}
                >
                  <p className="text-sm sm:text-[15px] font-extrabold text-white leading-tight truncate [text-shadow:0_1px_4px_rgba(0,0,0,0.75)]">
                    <RivoUsername
                      name={activeItem.username}
                      nameColor={activeItem.nameColor}
                      vipLevel={activeItem.vipLevel}
                    />
                  </p>
                  <p className="text-[11px] font-medium text-[#D6E4F5]/90 leading-tight mt-0.5 truncate">
                    entered the room
                  </p>
                </motion.div>
              </motion.div>
            </motion.div>
          </div>
        </React.Fragment>
      )}
    </AnimatePresence>
  );
}
