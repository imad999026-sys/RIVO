import React, { useEffect, useRef } from 'react';
import type { GiftAnimationTier5, GiftMotionKey } from '../config/giftsConfig';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  color: string;
  shape: 'dot' | 'star' | 'petal' | 'heart' | 'note' | 'streak' | 'ring' | 'flame' | 'drop' | 'diamond';
  rotation: number;
  vRot: number;
  gravity: number;
  drag: number;
  glow?: boolean;
}

interface MotionPalette {
  colors: string[];
  shape: Particle['shape'];
  fireworks: boolean;
  rain: boolean;
  ripples: boolean;
  rainbowArc: boolean;
  galaxySwirl: boolean;
  speedStreaks: boolean;
}

function getMotionPalette(motion: GiftMotionKey): MotionPalette {
  switch (motion) {
    case 'rose':
      return {
        colors: ['#FB7185', '#F43F5E', '#FDA4AF', '#FDE047'],
        shape: 'petal',
        fireworks: false,
        rain: false,
        ripples: false,
        rainbowArc: false,
        galaxySwirl: false,
        speedStreaks: false,
      };
    case 'heart_balloons':
      return {
        colors: ['#F472B6', '#FB7185', '#FBCFE8', '#FF4D8D'],
        shape: 'heart',
        fireworks: false,
        rain: false,
        ripples: false,
        rainbowArc: false,
        galaxySwirl: false,
        speedStreaks: false,
      };
    case 'crystal_teddy':
      return {
        colors: ['#E879F9', '#F472B6', '#C084FC', '#FFFFFF'],
        shape: 'heart',
        fireworks: false,
        rain: false,
        ripples: false,
        rainbowArc: false,
        galaxySwirl: false,
        speedStreaks: false,
      };
    case 'music_box':
      return {
        colors: ['#F5C451', '#FEF08A', '#FBBF24', '#FFFFFF'],
        shape: 'note',
        fireworks: false,
        rain: false,
        ripples: false,
        rainbowArc: false,
        galaxySwirl: false,
        speedStreaks: false,
      };
    case 'blue_phoenix':
      return {
        colors: ['#38BDF8', '#0EA5E9', '#BAE6FD', '#60A5FA'],
        shape: 'flame',
        fireworks: false,
        rain: false,
        ripples: false,
        rainbowArc: false,
        galaxySwirl: false,
        speedStreaks: false,
      };
    case 'neon_car':
      return {
        colors: ['#22D3EE', '#EC4899', '#38BDF8', '#F472B6'],
        shape: 'streak',
        fireworks: false,
        rain: false,
        ripples: false,
        rainbowArc: false,
        galaxySwirl: false,
        speedStreaks: true,
      };
    case 'golden_dragon':
      return {
        colors: ['#F59E0B', '#FDE047', '#FBBF24', '#FFFBEB'],
        shape: 'star',
        fireworks: false,
        rain: false,
        ripples: false,
        rainbowArc: false,
        galaxySwirl: false,
        speedStreaks: false,
      };
    case 'crystal_castle':
      return {
        colors: ['#93C5FD', '#C4B5FD', '#F9A8D4', '#FDE68A', '#FFFFFF'],
        shape: 'star',
        fireworks: true,
        rain: false,
        ripples: false,
        rainbowArc: true,
        galaxySwirl: false,
        speedStreaks: false,
      };
    case 'galaxy_crown':
      return {
        colors: ['#C084FC', '#38BDF8', '#F472B6', '#FDE047', '#FFFFFF'],
        shape: 'star',
        fireworks: true,
        rain: false,
        ripples: false,
        rainbowArc: false,
        galaxySwirl: true,
        speedStreaks: false,
      };
    case 'celestial_throne':
      return {
        colors: ['#F5C451', '#FEF08A', '#F59E0B', '#FFFFFF'],
        shape: 'star',
        fireworks: true,
        rain: true,
        ripples: false,
        rainbowArc: false,
        galaxySwirl: false,
        speedStreaks: false,
      };
    case 'silver_moon_lantern':
      return {
        colors: ['#E0F2FE', '#93C5FD', '#FFFFFF', '#BAE6FD'],
        shape: 'star',
        fireworks: false,
        rain: false,
        ripples: false,
        rainbowArc: false,
        galaxySwirl: false,
        speedStreaks: false,
      };
    case 'sapphire_bouquet':
      return {
        colors: ['#38BDF8', '#60A5FA', '#93C5FD', '#FFFFFF'],
        shape: 'petal',
        fireworks: false,
        rain: false,
        ripples: false,
        rainbowArc: false,
        galaxySwirl: false,
        speedStreaks: false,
      };
    case 'jade_swan':
      return {
        colors: ['#34D399', '#10B981', '#A7F3D0', '#E0F2FE'],
        shape: 'ring',
        fireworks: false,
        rain: false,
        ripples: true,
        rainbowArc: false,
        galaxySwirl: false,
        speedStreaks: false,
      };
    case 'teal_lotus_fountain':
      return {
        colors: ['#2DD4BF', '#14B8A6', '#99F6E4', '#E0F2FE'],
        shape: 'drop',
        fireworks: false,
        rain: false,
        ripples: true,
        rainbowArc: false,
        galaxySwirl: false,
        speedStreaks: false,
      };
    case 'amethyst_unicorn':
      return {
        colors: ['#A855F7', '#D8B4FE', '#FDE047', '#F472B6'],
        shape: 'star',
        fireworks: false,
        rain: false,
        ripples: false,
        rainbowArc: false,
        galaxySwirl: false,
        speedStreaks: false,
      };
    case 'royal_carriage':
      return {
        colors: ['#F5C451', '#C084FC', '#FEF08A', '#FFFFFF'],
        shape: 'star',
        fireworks: false,
        rain: false,
        ripples: false,
        rainbowArc: false,
        galaxySwirl: false,
        speedStreaks: false,
      };
    case 'crimson_fire_lion':
      return {
        colors: ['#EF4444', '#F97316', '#FDE047', '#FCA5A5'],
        shape: 'flame',
        fireworks: true,
        rain: false,
        ripples: false,
        rainbowArc: false,
        galaxySwirl: false,
        speedStreaks: false,
      };
    case 'ruby_jet':
      return {
        colors: ['#F43F5E', '#FB923C', '#FDE047', '#FFFFFF'],
        shape: 'flame',
        fireworks: true,
        rain: false,
        ripples: false,
        rainbowArc: false,
        galaxySwirl: false,
        speedStreaks: true,
      };
    case 'celestial_pegasus':
      return {
        colors: ['#F472B6', '#38BDF8', '#FDE047', '#34D399', '#C084FC'],
        shape: 'star',
        fireworks: true,
        rain: false,
        ripples: false,
        rainbowArc: true,
        galaxySwirl: false,
        speedStreaks: false,
      };
    case 'emperor_palace':
      return {
        colors: ['#F5C451', '#C084FC', '#38BDF8', '#F472B6', '#FEF08A'],
        shape: 'star',
        fireworks: true,
        rain: true,
        ripples: false,
        rainbowArc: true,
        galaxySwirl: true,
        speedStreaks: false,
      };
  }
}

function drawStar(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rad = (i * Math.PI) / 4;
    const dist = i % 2 === 0 ? r : r * 0.36;
    const px = Math.cos(rad) * dist;
    const py = Math.sin(rad) * dist;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

function drawHeart(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  ctx.moveTo(0, r * 0.35);
  ctx.bezierCurveTo(-r, -r * 0.35, -r * 0.55, -r * 1.15, 0, -r * 0.45);
  ctx.bezierCurveTo(r * 0.55, -r * 1.15, r, -r * 0.35, 0, r * 0.35);
  ctx.closePath();
  ctx.fill();
}

function drawPetal(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.15, r * 0.58, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawDiamond(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.3);
  ctx.lineTo(r * 0.42, -r * 0.42);
  ctx.lineTo(r * 1.3, 0);
  ctx.lineTo(r * 0.42, r * 0.42);
  ctx.lineTo(0, r * 1.3);
  ctx.lineTo(-r * 0.42, r * 0.42);
  ctx.lineTo(-r * 1.3, 0);
  ctx.lineTo(-r * 0.42, -r * 0.42);
  ctx.closePath();
  ctx.fill();
}

function drawNote(ctx: CanvasRenderingContext2D, r: number) {
  ctx.font = `700 ${Math.round(r * 2.4)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(r > 5 ? '♫' : '♪', 0, 0);
}

/**
 * High-performance Canvas 2D Particle & Fireworks Layer (back or front of gift artwork).
 * - DPR capped at 2x
 * - Adaptive quality: drops emission & max particles when rolling FPS < 45
 * - Pauses automatically on document.hidden
 * - Respects Low Graphics mode
 * - Frees canvas GPU/RAM memory (width = 0; height = 0) on unmount
 */
export function GiftParticleCanvas({
  layer,
  motionKey,
  tier,
  paused,
  lowGraphics,
}: {
  layer: 'back' | 'front';
  motionKey: GiftMotionKey;
  tier: GiftAnimationTier5;
  paused: boolean;
  lowGraphics: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (lowGraphics && layer === 'back') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const palette = getMotionPalette(motionKey);
    const isFull = tier === 'FULLSCREEN_CINEMATIC' || tier === 'SERVER_EPIC';
    const isLarge = tier === 'LARGE_PARTICLES';
    const isMedium = tier === 'MEDIUM_CENTER';

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    const baseCap = lowGraphics
      ? 14
      : isFull
        ? layer === 'front'
          ? 95
          : 75
        : isLarge
          ? 52
          : isMedium
            ? 24
            : 14;

    const particles: Particle[] = [];
    const pickColor = () => palette.colors[Math.floor(Math.random() * palette.colors.length)];

    const spawnShockwaveRing = (cx: number, cy: number, size: number, color?: string) => {
      if (lowGraphics || particles.length >= maxCap) return;
      particles.push({
        x: cx,
        y: cy,
        vx: 0,
        vy: 0,
        size,
        alpha: 0.72,
        life: 0,
        maxLife: 0.78,
        color: color || palette.colors[0],
        shape: 'ring',
        rotation: 0,
        vRot: 0,
        gravity: 0,
        drag: 1,
      });
    };

    const spawnBurst = (cx: number, cy: number, count: number, speed = 220, shape?: Particle['shape']) => {
      if (isLarge || isFull) {
        spawnShockwaveRing(cx, cy, isFull ? 46 : 32, palette.colors[0]);
      }
      for (let i = 0; i < count; i++) {
        if (particles.length >= maxCap) break;
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
        const vel = speed * (0.45 + Math.random() * 0.75);
        const chosenShape =
          shape || (i % 4 === 0 && (isLarge || isFull) ? 'diamond' : palette.shape);
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * vel,
          vy: Math.sin(angle) * vel,
          size: (isFull ? 5.2 : 4) + Math.random() * 5.5,
          alpha: 1,
          life: 0,
          maxLife: 0.9 + Math.random() * 0.9,
          color: pickColor(),
          shape: chosenShape,
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 4,
          gravity: chosenShape === 'petal' ? 36 : chosenShape === 'heart' || chosenShape === 'note' ? -38 : 110,
          drag: 0.96,
          glow: !lowGraphics && (i % 3 === 0 || chosenShape === 'diamond'),
        });
      }
    };

    let maxCap = baseCap;
    const cx = width * 0.5;
    const cy = height * 0.48;

    // Initial choreography burst
    if (layer === 'front') {
      spawnBurst(cx, cy, Math.min(maxCap, isFull ? 36 : isLarge ? 24 : 12), isFull ? 265 : 165);
    } else if (isFull && palette.fireworks && !lowGraphics) {
      spawnBurst(width * 0.24, height * 0.28, 24, 200, 'star');
      spawnBurst(width * 0.76, height * 0.28, 24, 200, 'diamond');
    }

    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let emitAccum = 0;
    let fireworkTimer = 0.65;
    let fpsFrames = 0;
    let fpsAccum = 0;
    let qualityFactor = lowGraphics ? 0.45 : 1;

    const step = (now: number) => {
      rafId = window.requestAnimationFrame(step);
      if (paused || document.hidden) {
        lastTime = now;
        return;
      }

      const rawDt = Math.min(0.05, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += rawDt;

      // Adaptive FPS throttle (<45fps reduces particle budget cleanly)
      fpsFrames++;
      fpsAccum += rawDt;
      if (fpsAccum >= 0.45) {
        const currentFps = fpsFrames / fpsAccum;
        if (currentFps < 45) {
          qualityFactor = Math.max(0.35, qualityFactor * 0.65);
          maxCap = Math.max(12, Math.floor(baseCap * qualityFactor));
        }
        fpsFrames = 0;
        fpsAccum = 0;
      }

      ctx.clearRect(0, 0, width, height);

      // Back-layer atmospheric effects (rainbow arc, galaxy swirl, water ripples, speed streaks)
      if (layer === 'back' && !lowGraphics) {
        if (palette.rainbowArc) {
          const arcAlpha = Math.min(0.42, elapsed * 0.35) * Math.max(0, 1 - Math.max(0, elapsed - 3.6) * 0.8);
          if (arcAlpha > 0.01) {
            const bandColors = ['#F43F5E', '#FB923C', '#FDE047', '#34D399', '#38BDF8', '#A855F7'];
            const baseR = Math.min(width, height) * 0.34;
            ctx.save();
            ctx.globalAlpha = arcAlpha;
            bandColors.forEach((col, i) => {
              ctx.beginPath();
              ctx.strokeStyle = col;
              ctx.lineWidth = 7;
              ctx.arc(width * 0.5, height * 0.56, baseR + i * 7, Math.PI * 1.08, Math.PI * 1.92);
              ctx.stroke();
            });
            ctx.restore();
          }
        }

        if (palette.galaxySwirl) {
          const swirlAlpha = Math.min(0.55, elapsed * 0.45);
          ctx.save();
          ctx.translate(width * 0.5, height * 0.48);
          ctx.rotate(elapsed * 0.7);
          ctx.globalAlpha = swirlAlpha;
          for (let arm = 0; arm < 3; arm++) {
            ctx.rotate((Math.PI * 2) / 3);
            ctx.beginPath();
            for (let t = 0; t < 24; t++) {
              const r = 18 + t * 8;
              const a = t * 0.22;
              const px = Math.cos(a) * r;
              const py = Math.sin(a) * r * 0.62;
              if (t === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.strokeStyle = arm % 2 === 0 ? 'rgba(192,132,252,0.55)' : 'rgba(56,189,248,0.5)';
            ctx.lineWidth = 3;
            ctx.stroke();
          }
          ctx.restore();
        }

        if (palette.ripples) {
          ctx.save();
          for (let i = 0; i < 3; i++) {
            const phase = (elapsed * 0.75 + i * 0.33) % 1;
            const rx = 40 + phase * Math.min(width * 0.36, 170);
            const ry = rx * 0.28;
            ctx.beginPath();
            ctx.ellipse(width * 0.5, height * 0.58, rx, ry, 0, 0, Math.PI * 2);
            ctx.strokeStyle = palette.colors[i % palette.colors.length];
            ctx.globalAlpha = (1 - phase) * 0.55;
            ctx.lineWidth = 2.5;
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // Ongoing themed particle emission
      emitAccum += rawDt * (isFull ? 32 : isLarge ? 20 : 10) * qualityFactor;
      while (emitAccum >= 1 && particles.length < maxCap) {
        emitAccum -= 1;
        if (palette.speedStreaks && layer === 'back') {
          particles.push({
            x: -40,
            y: height * (0.25 + Math.random() * 0.5),
            vx: 680 + Math.random() * 520,
            vy: (Math.random() - 0.5) * 40,
            size: 65 + Math.random() * 90,
            alpha: 0.85,
            life: 0,
            maxLife: 0.55 + Math.random() * 0.3,
            color: pickColor(),
            shape: 'streak',
            rotation: 0,
            vRot: 0,
            gravity: 0,
            drag: 1,
          });
        } else if (palette.rain && layer === 'front') {
          particles.push({
            x: Math.random() * width,
            y: -15,
            vx: (Math.random() - 0.5) * 40,
            vy: 170 + Math.random() * 140,
            size: 4 + Math.random() * 4.5,
            alpha: 0.95,
            life: 0,
            maxLife: 1.8 + Math.random() * 0.8,
            color: pickColor(),
            shape: 'star',
            rotation: Math.random() * Math.PI * 2,
            vRot: (Math.random() - 0.5) * 5,
            gravity: 45,
            drag: 0.99,
          });
        } else if (motionKey === 'teal_lotus_fountain') {
          const side = Math.random() < 0.5 ? -1 : 1;
          particles.push({
            x: width * 0.5 + (Math.random() - 0.5) * 32,
            y: height * 0.56,
            vx: side * (55 + Math.random() * 95),
            vy: -(180 + Math.random() * 130),
            size: 4 + Math.random() * 3.5,
            alpha: 0.92,
            life: 0,
            maxLife: 1.15 + Math.random() * 0.5,
            color: pickColor(),
            shape: 'drop',
            rotation: 0,
            vRot: 0,
            gravity: 340,
            drag: 0.985,
          });
        } else {
          const spreadX = isFull ? width * 0.34 : isLarge ? width * 0.24 : 90;
          const spreadY = isFull ? height * 0.24 : isLarge ? height * 0.16 : 65;
          particles.push({
            x: width * 0.5 + (Math.random() - 0.5) * spreadX * 2,
            y: height * 0.48 + (Math.random() - 0.5) * spreadY * 2,
            vx: (Math.random() - 0.5) * 85,
            vy:
              palette.shape === 'heart' || palette.shape === 'note' || palette.shape === 'flame'
                ? -(55 + Math.random() * 95)
                : palette.shape === 'petal'
                  ? 35 + Math.random() * 65
                  : (Math.random() - 0.5) * 90,
            size: 4 + Math.random() * 5,
            alpha: 0.95,
            life: 0,
            maxLife: 1.0 + Math.random() * 0.9,
            color: pickColor(),
            shape: palette.shape,
            rotation: Math.random() * Math.PI * 2,
            vRot: (Math.random() - 0.5) * 3.5,
            gravity: palette.shape === 'petal' ? 28 : palette.shape === 'heart' ? -24 : 18,
            drag: 0.98,
          });
        }
      }

      // Periodic full-screen fireworks bursts
      if (isFull && palette.fireworks && !lowGraphics) {
        fireworkTimer -= rawDt;
        if (fireworkTimer <= 0) {
          fireworkTimer = layer === 'back' ? 0.95 : 1.25;
          const fx = width * (0.16 + Math.random() * 0.68);
          const fy = height * (0.16 + Math.random() * 0.42);
          spawnBurst(fx, fy, Math.round(22 * qualityFactor), 210, 'star');
        }
      }

      // Update & draw particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += rawDt;
        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        p.vx *= p.drag;
        p.vy = p.vy * p.drag + p.gravity * rawDt;
        p.x += p.vx * rawDt;
        p.y += p.vy * rawDt;
        p.rotation += p.vRot * rawDt;

        const t = p.life / p.maxLife;
        const alpha = t < 0.15 ? (t / 0.15) * p.alpha : (1 - (t - 0.15) / 0.85) * p.alpha;
        if (alpha <= 0.01) continue;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.strokeStyle = p.color;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);

        // Lightweight concentric bokeh halo (no expensive GPU shadowBlur)
        if (p.glow && p.shape !== 'ring' && p.shape !== 'streak') {
          ctx.save();
          ctx.globalAlpha = alpha * 0.24;
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 1.9, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        switch (p.shape) {
          case 'streak': {
            const grad = ctx.createLinearGradient(-p.size, 0, 0, 0);
            grad.addColorStop(0, 'transparent');
            grad.addColorStop(1, p.color);
            ctx.fillStyle = grad;
            ctx.fillRect(-p.size, -1.6, p.size, 3.2);
            break;
          }
          case 'star':
            drawStar(ctx, p.size);
            break;
          case 'diamond':
            drawDiamond(ctx, p.size);
            break;
          case 'heart':
            drawHeart(ctx, p.size);
            break;
          case 'petal':
            drawPetal(ctx, p.size);
            break;
          case 'note':
            drawNote(ctx, p.size);
            break;
          case 'ring':
            ctx.beginPath();
            ctx.lineWidth = Math.max(1, 2.5 * (1 - t));
            ctx.arc(0, 0, p.size * (1 + t * 2.8), 0, Math.PI * 2);
            ctx.stroke();
            break;
          case 'flame':
            ctx.beginPath();
            ctx.ellipse(0, 0, p.size * 0.65, p.size * 1.35, 0, 0, Math.PI * 2);
            ctx.fill();
            break;
          case 'drop':
            ctx.beginPath();
            ctx.arc(0, 0, p.size * 0.62, 0, Math.PI * 2);
            ctx.fill();
            break;
          default:
            ctx.beginPath();
            ctx.arc(0, 0, p.size * 0.6, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
      }
    };

    rafId = window.requestAnimationFrame(step);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      // Free GPU/RAM canvas buffer immediately after animation finishes
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [layer, motionKey, tier, paused, lowGraphics]);

  if (lowGraphics && layer === 'back') return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full"
    />
  );
}
