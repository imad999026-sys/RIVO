import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Flame, Target } from 'lucide-react';
import { useGraphicsQuality } from '../../../lib/graphicsSettings';
import { playGameCue, triggerHaptic } from '../../../lib/sound';
import {
  createFeltCanvas,
  createWoodCanvas,
  loadOptionalTextureImage,
} from './boardTextures';

interface PoolBall {
  num: number; // 0 = cue, 1..7 solids, 8 = eight, 9..15 stripes
  color: string;
  stripe: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pocketed: boolean;
}

interface PortraitPoolBoardProps {
  arcadeData: Record<string, any>;
  boardTheme?: string;
  lastAction: string;
  isMyTurn: boolean;
  myUid?: string;
  busy: boolean;
  activePlayerName: string;
  onAction: (type: string, extra?: Record<string, unknown>) => Promise<void> | void;
}

// Vertical 6-pocket pool table coordinate system
const TABLE_W = 360;
const TABLE_H = 540;
const RAIL = 28;
const FELT_X = RAIL;
const FELT_Y = RAIL;
const FELT_W = TABLE_W - RAIL * 2;
const FELT_H = TABLE_H - RAIL * 2;
const BALL_R = 11.2;
const POCKET_R = 17.5;

// 6 pockets on vertical table: 2 top corners, 2 middle side pockets, 2 bottom corners
const POCKETS: [number, number][] = [
  [FELT_X + 4, FELT_Y + 4],
  [FELT_X + FELT_W - 4, FELT_Y + 4],
  [FELT_X - 2, TABLE_H / 2],
  [FELT_X + FELT_W + 2, TABLE_H / 2],
  [FELT_X + 4, FELT_Y + FELT_H - 4],
  [FELT_X + FELT_W - 4, FELT_Y + FELT_H - 4],
];

const BALL_COLORS: Record<number, { color: string; stripe: boolean }> = {
  0: { color: '#FFFDF8', stripe: false },
  1: { color: '#FACC15', stripe: false },
  2: { color: '#2563EB', stripe: false },
  3: { color: '#DC2626', stripe: false },
  4: { color: '#7C3AED', stripe: false },
  5: { color: '#EA580C', stripe: false },
  6: { color: '#16A34A', stripe: false },
  7: { color: '#991B1B', stripe: false },
  8: { color: '#111827', stripe: false },
  9: { color: '#FACC15', stripe: true },
  10: { color: '#2563EB', stripe: true },
  11: { color: '#DC2626', stripe: true },
  12: { color: '#7C3AED', stripe: true },
  13: { color: '#EA580C', stripe: true },
  14: { color: '#16A34A', stripe: true },
  15: { color: '#991B1B', stripe: true },
};

function createVerticalRack(): PoolBall[] {
  const cx = TABLE_W / 2;
  const rackApexY = FELT_Y + FELT_H * 0.3;
  const cueY = FELT_Y + FELT_H * 0.76;
  const spacing = BALL_R * 2.08;

  const balls: PoolBall[] = [
    {
      num: 0,
      color: BALL_COLORS[0].color,
      stripe: false,
      x: cx,
      y: cueY,
      vx: 0,
      vy: 0,
      pocketed: false,
    },
  ];

  // Classic 15-ball triangle rack pointing downward toward the cue ball (8-ball center, solid & stripe back corners)
  const order = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 15, 7];
  let idx = 0;

  for (let row = 0; row < 5; row++) {
    for (let col = 0; col <= row; col++) {
      if (idx >= order.length) break;
      const num = order[idx++];
      const bx = cx + (col - row / 2) * spacing;
      const by = rackApexY - row * (spacing * 0.87);
      const spec = BALL_COLORS[num];
      balls.push({
        num,
        color: spec.color,
        stripe: spec.stripe,
        x: bx,
        y: by,
        vx: 0,
        vy: 0,
        pocketed: false,
      });
    }
  }
  return balls;
}

function hydrateBallsFromServer(serverBalls: unknown): PoolBall[] | null {
  if (!Array.isArray(serverBalls) || serverBalls.length < 16) return null;
  const out: PoolBall[] = [];
  for (const item of serverBalls) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as { num?: number; x?: number; y?: number; pocketed?: boolean };
    const num = Number(raw.num);
    if (!Number.isFinite(num) || !BALL_COLORS[num]) continue;
    const spec = BALL_COLORS[num];
    out.push({
      num,
      color: spec.color,
      stripe: spec.stripe,
      x: Number.isFinite(Number(raw.x)) ? Number(raw.x) : TABLE_W / 2,
      y: Number.isFinite(Number(raw.y)) ? Number(raw.y) : TABLE_H / 2,
      vx: 0,
      vy: 0,
      pocketed: Boolean(raw.pocketed),
    });
  }
  return out.length >= 16 ? out : null;
}

export function PortraitPoolBoard({
  arcadeData,
  boardTheme,
  lastAction,
  isMyTurn,
  myUid = '',
  busy,
  activePlayerName,
  onAction,
}: PortraitPoolBoardProps) {
  const { caps } = useGraphicsQuality();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [aimAngle, setAimAngle] = useState(-Math.PI / 2); // pointing up toward rack
  const [power, setPower] = useState(72);
  const [spin, setSpin] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [bankMode, setBankMode] = useState(false);
  const [isDraggingAim, setIsDraggingAim] = useState(false);
  const [isDraggingCueBall, setIsDraggingCueBall] = useState(false);
  const [animating, setAnimating] = useState(false);

  const ballsLeft = Number(arcadeData.ballsLeft ?? 15);
  const eightUnlocked = Boolean(arcadeData.eightBallUnlocked);
  const myGroup =
    myUid && arcadeData.groupsByUid
      ? (arcadeData.groupsByUid[myUid] as 'SOLIDS' | 'STRIPES' | null) ?? null
      : null;
  const hasBallInHand = Boolean(
    isMyTurn && myUid && arcadeData.ballInHandUid && arcadeData.ballInHandUid === myUid
  );

  const ballsRef = useRef<PoolBall[]>(
    hydrateBallsFromServer(arcadeData.balls) || createVerticalRack()
  );
  const lastShotSeqRef = useRef<number>(Number(arcadeData.lastShot?.seq || 0));

  const feltTex = useMemo(() => createFeltCanvas(FELT_W, FELT_H, boardTheme === 'midnight' ? 912 : boardTheme === 'marble' ? 404 : 808), [boardTheme]);
  const railTex = useMemo(
    () =>
      createWoodCanvas(TABLE_W, TABLE_H, {
        base: boardTheme === 'midnight' ? '#1E293B' : boardTheme === 'marble' ? '#334155' : '#4C2412',
        grain: boardTheme === 'midnight' ? '#0F172A' : boardTheme === 'marble' ? '#1E293B' : '#271006',
        highlight: boardTheme === 'midnight' ? '#475569' : boardTheme === 'marble' ? '#64748B' : '#7A3E20',
        seed: 311,
      }),
    [boardTheme]
  );
  const optionalTexRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    optionalTexRef.current = loadOptionalTextureImage('bg_pool');
  }, []);

  const activeShotSpinRef = useRef<{ x: number; y: number; appliedOnContact: boolean }>({
    x: 0,
    y: 0,
    appliedOnContact: false,
  });

  const launchVisualShot = useCallback(
    (angleRad: number, shotPower: number, spinX: number, spinY: number) => {
      const cue = ballsRef.current.find((b) => b.num === 0);
      if (!cue) return;
      cue.pocketed = false;
      const speed = 7 + (shotPower / 100) * 16;
      // Match server simulatePoolPhysicsShot: slight spinX curve at launch, spinY applied on first contact
      const curvedAngle = angleRad + spinX * 0.065;
      cue.vx = Math.cos(curvedAngle) * speed;
      cue.vy = Math.sin(curvedAngle) * speed;
      activeShotSpinRef.current = { x: spinX, y: spinY, appliedOnContact: false };
      setAnimating(true);
      playGameCue('strike');
      triggerHaptic(18);
    },
    []
  );

  // Sync server ball coordinates cleanly when resting (reconciles any drift after physics completes)
  useEffect(() => {
    if (animating || isDraggingCueBall) return;
    const synced = hydrateBallsFromServer(arcadeData.balls);
    if (synced) {
      ballsRef.current = synced;
    }
  }, [arcadeData.balls, animating, isDraggingCueBall]);

  // Sync opponent's or own shot animation when arcadeData.lastShot updates
  useEffect(() => {
    const shot = arcadeData.lastShot;
    if (!shot || !shot.seq || shot.seq === lastShotSeqRef.current) return;
    lastShotSeqRef.current = shot.seq;
    const deg = Number(shot.angle ?? 0);
    const rad = ((deg - 90) * Math.PI) / 180;
    const pwr = Math.max(20, Math.min(100, Number(shot.power ?? 72)));
    const sx = typeof shot.spinX === 'number' ? shot.spinX : 0;
    const sy = typeof shot.spinY === 'number' ? shot.spinY : 0;
    launchVisualShot(rad, pwr, sx, sy);
  }, [arcadeData.lastShot, launchVisualShot]);

  // Main Canvas Render + 2D Billiard Physics Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, caps.maxDpr);
    const targetW = Math.round(TABLE_W * dpr);
    const targetH = Math.round(TABLE_H * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    let rafId = 0;
    let physicsFrames = 0;

    const drawTable = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // 1. Polished wooden rails frame
      ctx.drawImage(railTex, 0, 0, TABLE_W, TABLE_H);

      // Subtle bevel edge on wooden rail
      ctx.strokeStyle = 'rgba(255, 226, 179, 0.25)';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(1.5, 1.5, TABLE_W - 3, TABLE_H - 3);

      // Metallic gold corner & side pocket trim plates
      ctx.fillStyle = '#B88936';
      for (const [px, py] of POCKETS) {
        ctx.beginPath();
        ctx.arc(px, py, POCKET_R + 5, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Emerald felt surface with fibers
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(FELT_X, FELT_Y, FELT_W, FELT_H, 10);
      ctx.clip();

      if (optionalTexRef.current) {
        ctx.drawImage(optionalTexRef.current, FELT_X, FELT_Y, FELT_W, FELT_H);
      } else {
        ctx.drawImage(feltTex, FELT_X, FELT_Y, FELT_W, FELT_H);
      }

      // Cushion lip shadow all around the rails
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.lineWidth = 10;
      ctx.strokeRect(FELT_X, FELT_Y, FELT_W, FELT_H);

      // Head string (baulk line) & foot spot
      const baulkY = FELT_Y + FELT_H * 0.76;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(FELT_X + 6, baulkY);
      ctx.lineTo(FELT_X + FELT_W - 6, baulkY);
      ctx.stroke();

      // Foot spot dot
      ctx.beginPath();
      ctx.arc(TABLE_W / 2, FELT_Y + FELT_H * 0.3, 3, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.fill();

      ctx.restore();

      // 3. Inlaid Ivory Diamond Sights along the polished rails
      const drawDiamond = (x: number, y: number) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#FDE68A';
        ctx.fillRect(-3.2, -3.2, 6.4, 6.4);
        ctx.restore();
      };
      // Vertical rails (left & right): 3 diamonds per half
      [0.14, 0.27, 0.39, 0.61, 0.73, 0.86].forEach((f) => {
        drawDiamond(RAIL / 2, FELT_Y + FELT_H * f);
        drawDiamond(TABLE_W - RAIL / 2, FELT_Y + FELT_H * f);
      });
      // Horizontal rails (top & bottom): 3 diamonds each
      [0.25, 0.5, 0.75].forEach((f) => {
        drawDiamond(FELT_X + FELT_W * f, RAIL / 2);
        drawDiamond(FELT_X + FELT_W * f, TABLE_H - RAIL / 2);
      });

      // 4. Six Deep Leather-Trimmed Pockets
      for (const [px, py] of POCKETS) {
        const pg = ctx.createRadialGradient(px, py, 2, px, py, POCKET_R);
        pg.addColorStop(0, '#020406');
        pg.addColorStop(0.75, '#0A0F14');
        pg.addColorStop(1, '#261710');
        ctx.beginPath();
        ctx.arc(px, py, POCKET_R, 0, Math.PI * 2);
        ctx.fillStyle = pg;
        ctx.fill();
        ctx.strokeStyle = 'rgba(245, 197, 66, 0.45)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // 5. Aiming Guide Line + Ghost Ball Preview (or Ball-in-Hand halo) when resting & my turn
      const cue = ballsRef.current.find((b) => b.num === 0);
      if (cue && !cue.pocketed && hasBallInHand && !animating) {
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(cue.x, cue.y, BALL_R + 7, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.92)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
      if (cue && !cue.pocketed && isMyTurn && !animating && !hasBallInHand) {
        const dx = Math.cos(aimAngle);
        const dy = Math.sin(aimAngle);

        // Raycast to nearest wall or object ball for authentic ghost-ball guide
        let hitDist = 290;
        let hitBall: PoolBall | null = null;

        // Cushion intersection
        if (dx < -0.001) hitDist = Math.min(hitDist, (FELT_X + BALL_R - cue.x) / dx);
        if (dx > 0.001) hitDist = Math.min(hitDist, (FELT_X + FELT_W - BALL_R - cue.x) / dx);
        if (dy < -0.001) hitDist = Math.min(hitDist, (FELT_Y + BALL_R - cue.y) / dy);
        if (dy > 0.001) hitDist = Math.min(hitDist, (FELT_Y + FELT_H - BALL_R - cue.y) / dy);

        // Object ball intersection
        for (const b of ballsRef.current) {
          if (b.num === 0 || b.pocketed) continue;
          const ocx = b.x - cue.x;
          const ocy = b.y - cue.y;
          const proj = ocx * dx + ocy * dy;
          if (proj <= 0) continue;
          const perpSq = ocx * ocx + ocy * ocy - proj * proj;
          const radSum = BALL_R * 2;
          if (perpSq < radSum * radSum) {
            const t = proj - Math.sqrt(radSum * radSum - perpSq);
            if (t > 0 && t < hitDist) {
              hitDist = t;
              hitBall = b;
            }
          }
        }

        const gx = cue.x + dx * hitDist;
        const gy = cue.y + dy * hitDist;

        // Dotted main cue-ball line
        ctx.save();
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(cue.x, cue.y);
        ctx.lineTo(gx, gy);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();

        // Ghost ball contact circle
        ctx.beginPath();
        ctx.arc(gx, gy, BALL_R, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Target ball deflection vector preview
        if (hitBall) {
          const nx = hitBall.x - gx;
          const ny = hitBall.y - gy;
          const nLen = Math.hypot(nx, ny) || 1;
          ctx.beginPath();
          ctx.moveTo(hitBall.x, hitBall.y);
          ctx.lineTo(hitBall.x + (nx / nLen) * 58, hitBall.y + (ny / nLen) * 58);
          ctx.strokeStyle = '#FACC15';
          ctx.lineWidth = 2.4;
          ctx.stroke();
        }
      }

      // 6. Glossy Numbered Billiard Balls with Drop Shadows & Specular Highlights
      for (const b of ballsRef.current) {
        if (b.pocketed) continue;

        // Soft drop shadow on felt
        ctx.beginPath();
        ctx.arc(b.x + 2.4, b.y + 3.2, BALL_R, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
        ctx.fill();

        ctx.save();
        ctx.beginPath();
        ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
        ctx.clip();

        if (b.stripe) {
          ctx.fillStyle = '#FFFDF7';
          ctx.fillRect(b.x - BALL_R, b.y - BALL_R, BALL_R * 2, BALL_R * 2);
          ctx.fillStyle = b.color;
          ctx.fillRect(b.x - BALL_R, b.y - BALL_R * 0.56, BALL_R * 2, BALL_R * 1.12);
        } else {
          ctx.fillStyle = b.color;
          ctx.fillRect(b.x - BALL_R, b.y - BALL_R, BALL_R * 2, BALL_R * 2);
        }

        // 3D spherical shading overlay
        const shade = ctx.createRadialGradient(
          b.x - BALL_R * 0.35,
          b.y - BALL_R * 0.35,
          1,
          b.x,
          b.y,
          BALL_R * 1.15
        );
        shade.addColorStop(0, 'rgba(255,255,255,0.42)');
        shade.addColorStop(0.5, 'rgba(255,255,255,0)');
        shade.addColorStop(1, 'rgba(0,0,0,0.48)');
        ctx.fillStyle = shade;
        ctx.fillRect(b.x - BALL_R, b.y - BALL_R, BALL_R * 2, BALL_R * 2);

        // Number medallion
        if (b.num > 0) {
          ctx.beginPath();
          ctx.arc(b.x, b.y, BALL_R * 0.45, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFDF7';
          ctx.fill();
          ctx.fillStyle = '#0F172A';
          ctx.font = 'bold 7.5px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(b.num), b.x, b.y + 0.4);
        } else if (spin.x !== 0 || spin.y !== 0) {
          // Red chalk dot on cue ball reflecting chosen spin
          ctx.beginPath();
          ctx.arc(b.x + spin.x * 5, b.y + spin.y * 5, 2.2, 0, Math.PI * 2);
          ctx.fillStyle = '#EF4444';
          ctx.fill();
        }

        // Bright specular reflection dot
        ctx.beginPath();
        ctx.ellipse(
          b.x - BALL_R * 0.32,
          b.y - BALL_R * 0.36,
          BALL_R * 0.25,
          BALL_R * 0.14,
          -0.6,
          0,
          Math.PI * 2
        );
        ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
        ctx.fill();

        ctx.restore();
      }

      // 7. Interactive Wooden Cue Stick (pulls back with power)
      if (cue && !cue.pocketed && isMyTurn && !animating && !hasBallInHand) {
        const pullBack = 14 + (power / 100) * 38;
        const cueLen = 175;
        const bx = cue.x - Math.cos(aimAngle) * pullBack;
        const by = cue.y - Math.sin(aimAngle) * pullBack;
        const ex = cue.x - Math.cos(aimAngle) * (pullBack + cueLen);
        const ey = cue.y - Math.sin(aimAngle) * (pullBack + cueLen);

        // Shadow under cue stick
        ctx.beginPath();
        ctx.moveTo(bx + 3, by + 5);
        ctx.lineTo(ex + 3, ey + 5);
        ctx.strokeStyle = 'rgba(0,0,0,0.4)';
        ctx.lineWidth = 6.5;
        ctx.lineCap = 'round';
        ctx.stroke();

        // Maple shaft + dark walnut butt gradient
        const cueGrad = ctx.createLinearGradient(bx, by, ex, ey);
        cueGrad.addColorStop(0, '#38BDF8'); // blue chalk tip
        cueGrad.addColorStop(0.04, '#FFFBEB'); // ivory ferrule
        cueGrad.addColorStop(0.55, '#E7C38A'); // maple wood shaft
        cueGrad.addColorStop(0.62, '#3B1E10'); // walnut grip
        cueGrad.addColorStop(1, '#1A0C06');
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(ex, ey);
        ctx.strokeStyle = cueGrad;
        ctx.lineWidth = 5.6;
        ctx.lineCap = 'round';
        ctx.stroke();
      }
    };

    const stepPhysics = () => {
      if (!animating) return;
      physicsFrames += 1;
      const active = ballsRef.current.filter((b) => !b.pocketed);
      const shotSpin = activeShotSpinRef.current;
      let maxV = 0;

      for (const b of active) {
        b.x += b.vx;
        b.y += b.vy;
        b.vx *= 0.978;
        b.vy *= 0.978;
        if (Math.abs(b.vx) < 0.06) b.vx = 0;
        if (Math.abs(b.vy) < 0.06) b.vy = 0;

        // Cushion bounces (matching server English spinX rail deflection)
        if (b.x - BALL_R < FELT_X) {
          b.x = FELT_X + BALL_R;
          b.vx = Math.abs(b.vx) * 0.85;
          if (b.num === 0 && shotSpin.x !== 0) b.vy += shotSpin.x * 1.4;
        } else if (b.x + BALL_R > FELT_X + FELT_W) {
          b.x = FELT_X + FELT_W - BALL_R;
          b.vx = -Math.abs(b.vx) * 0.85;
          if (b.num === 0 && shotSpin.x !== 0) b.vy -= shotSpin.x * 1.4;
        }
        if (b.y - BALL_R < FELT_Y) {
          b.y = FELT_Y + BALL_R;
          b.vy = Math.abs(b.vy) * 0.85;
          if (b.num === 0 && shotSpin.x !== 0) b.vx += shotSpin.x * 1.4;
        } else if (b.y + BALL_R > FELT_Y + FELT_H) {
          b.y = FELT_Y + FELT_H - BALL_R;
          b.vy = -Math.abs(b.vy) * 0.85;
          if (b.num === 0 && shotSpin.x !== 0) b.vx -= shotSpin.x * 1.4;
        }

        // Check 6 pockets
        for (const [px, py] of POCKETS) {
          if (Math.hypot(b.x - px, b.y - py) < POCKET_R - 2) {
            if (b.num === 0) {
              // Respot cue ball cleanly on baulk spot
              b.x = TABLE_W / 2;
              b.y = FELT_Y + FELT_H * 0.76;
              b.vx = 0;
              b.vy = 0;
            } else {
              b.pocketed = true;
              b.vx = 0;
              b.vy = 0;
              playGameCue('pocket');
            }
            break;
          }
        }
        maxV = Math.max(maxV, Math.hypot(b.vx, b.vy));
      }

      // Elastic ball-to-ball collisions
      for (let i = 0; i < active.length; i++) {
        for (let j = i + 1; j < active.length; j++) {
          const a = active[i];
          const b = active[j];
          if (a.pocketed || b.pocketed) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy);
          const minD = BALL_R * 2;
          if (d > 0 && d < minD) {
            const nx = dx / d;
            const ny = dy / d;
            const ov = (minD - d) / 2;
            a.x -= nx * ov;
            a.y -= ny * ov;
            b.x += nx * ov;
            b.y += ny * ov;
            const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
            if (rel > 0) {
              const imp = rel * 0.94;
              a.vx -= imp * nx;
              a.vy -= imp * ny;
              b.vx += imp * nx;
              b.vy += imp * ny;
              // Match server follow/draw spinY on first cue-ball contact
              if (!shotSpin.appliedOnContact && (a.num === 0 || b.num === 0) && Math.abs(shotSpin.y) > 0.05) {
                shotSpin.appliedOnContact = true;
                const cueBody = a.num === 0 ? a : b;
                const dir = a.num === 0 ? 1 : -1;
                cueBody.vx += nx * dir * shotSpin.y * imp * 0.28;
                cueBody.vy += ny * dir * shotSpin.y * imp * 0.28;
              }
            }
          }
        }
      }

      if (maxV < 0.16 || physicsFrames >= 155) {
        physicsFrames = 0;
        setAnimating(false);
      }
    };

    const FIXED_STEP_MS = 1000 / 60;
    let lastNow = performance.now();
    let accumulatorMs = 0;

    const loop = (now: number) => {
      const dtMs = Math.min(50, Math.max(0, now - lastNow));
      lastNow = now;
      if (animating) {
        accumulatorMs += dtMs;
        while (accumulatorMs >= FIXED_STEP_MS) {
          stepPhysics();
          accumulatorMs -= FIXED_STEP_MS;
        }
      } else {
        accumulatorMs = 0;
      }
      drawTable();
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [aimAngle, power, spin, isMyTurn, hasBallInHand, animating, feltTex, railTex, caps.maxDpr]);

  const placeCuePreviewFromPointer = (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } | null => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rawX = ((e.clientX - rect.left) / rect.width) * TABLE_W;
    const rawY = ((e.clientY - rect.top) / rect.height) * TABLE_H;
    const minX = FELT_X + BALL_R + 2;
    const maxX = FELT_X + FELT_W - BALL_R - 2;
    const minY = FELT_Y + BALL_R + 2;
    const maxY = FELT_Y + FELT_H - BALL_R - 2;
    const x = Math.max(minX, Math.min(maxX, rawX));
    const y = Math.max(minY, Math.min(maxY, rawY));
    const overlaps = ballsRef.current.some(
      (b) => b.num !== 0 && !b.pocketed && Math.hypot(b.x - x, b.y - y) < BALL_R * 2.1
    );
    if (overlaps) return null;
    const cue = ballsRef.current.find((b) => b.num === 0);
    if (cue) {
      cue.x = x;
      cue.y = y;
      cue.pocketed = false;
    }
    return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
  };

  const updateAimFromPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * TABLE_W;
    const y = ((e.clientY - rect.top) / rect.height) * TABLE_H;
    const cue = ballsRef.current.find((b) => b.num === 0);
    if (!cue) return;
    const dx = x - cue.x;
    const dy = y - cue.y;
    if (Math.hypot(dx, dy) > 8) {
      setAimAngle(Math.atan2(dy, dx));
    }
  };

  const handleSpinPadPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    const mag = Math.hypot(nx, ny);
    const scale = mag > 0.85 ? 0.85 / mag : 1;
    setSpin({
      x: Math.round(nx * scale * 100) / 100,
      y: Math.round(ny * scale * 100) / 100,
    });
  };

  const handleShoot = async () => {
    if (!isMyTurn || busy || animating || hasBallInHand) return;
    const angleDeg = Math.round(((aimAngle * 180) / Math.PI + 90) * 10) / 10;
    const prevSeq = lastShotSeqRef.current;
    lastShotSeqRef.current = Number(arcadeData.lastShot?.seq || 0) + 1;
    launchVisualShot(aimAngle, power, spin.x, spin.y);
    try {
      await onAction('SHOOT', {
        angle: angleDeg,
        power,
        spinX: spin.x,
        spinY: spin.y,
        shotType: bankMode ? 'BANK' : 'CLEAN',
      });
    } catch {
      lastShotSeqRef.current = prevSeq;
      const synced = hydrateBallsFromServer(arcadeData.balls);
      if (synced) ballsRef.current = synced;
      setAnimating(false);
    }
  };

  return (
    <div className="w-full flex flex-col items-center gap-2 max-w-full">
      {/* VERTICAL 6-POCKET POOL TABLE + SIDE SPIN/POWER HUD */}
      <div className="w-full flex items-center justify-center gap-1.5 sm:gap-2 px-1">
        {/* Vertical Table Canvas */}
        <div
          className="relative rounded-[20px] overflow-hidden shadow-[0_18px_44px_rgba(0,0,0,0.82)] ring-1 ring-amber-200/25 shrink-0 max-w-[calc(100%-74px)]"
          style={{
            height: 'min(49dvh, 410px)',
            aspectRatio: `${TABLE_W} / ${TABLE_H}`,
          }}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={(e) => {
              if (!isMyTurn || busy || animating) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              if (hasBallInHand) {
                setIsDraggingCueBall(true);
                placeCuePreviewFromPointer(e);
                return;
              }
              setIsDraggingAim(true);
              updateAimFromPointer(e);
            }}
            onPointerMove={(e) => {
              if (isDraggingCueBall) {
                placeCuePreviewFromPointer(e);
                return;
              }
              if (!isDraggingAim) return;
              updateAimFromPointer(e);
            }}
            onPointerUp={(e) => {
              if (isDraggingCueBall) {
                setIsDraggingCueBall(false);
                const placed = placeCuePreviewFromPointer(e);
                const cue = ballsRef.current.find((b) => b.num === 0);
                const finalPt = placed || (cue ? { x: cue.x, y: cue.y } : null);
                if (finalPt) {
                  void onAction('PLACE_CUE_BALL', { x: finalPt.x, y: finalPt.y });
                }
                return;
              }
              setIsDraggingAim(false);
            }}
            onPointerCancel={() => {
              setIsDraggingAim(false);
              setIsDraggingCueBall(false);
            }}
            className="w-full h-full block touch-none cursor-crosshair"
          />

          <div className="pointer-events-none absolute top-1.5 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-md bg-black/70 backdrop-blur-sm border border-emerald-300/30 text-[10px] font-extrabold text-emerald-100 whitespace-nowrap flex items-center gap-1.5">
            {hasBallInHand ? (
              <span className="text-sky-300">Ball in Hand · Tap table to place cue</span>
            ) : (
              <>
                <span>
                  {myGroup === 'SOLIDS'
                    ? 'Solids (1–7)'
                    : myGroup === 'STRIPES'
                      ? 'Stripes (9–15)'
                      : 'Open Table'}
                </span>
                <span className="text-white/40">•</span>
                <span className={eightUnlocked ? 'text-amber-300' : 'text-emerald-200'}>
                  {eightUnlocked ? '8-Ball Ready!' : `${ballsLeft} Balls`}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Right Side Tactile Controls: Spin Selector + Vertical Power Bar */}
        <div className="flex flex-col items-center justify-between gap-2.5 self-stretch py-1 w-[68px] shrink-0">
          {/* Cue-Ball Spin Selector Pad */}
          <div className="flex flex-col items-center gap-1">
            <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-300">
              Spin
            </span>
            <div
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                handleSpinPadPointer(e);
              }}
              onPointerMove={(e) => {
                if (e.buttons === 1) handleSpinPadPointer(e);
              }}
              onDoubleClick={() => setSpin({ x: 0, y: 0 })}
              title="Tap or drag cue-ball spin (double-tap to center)"
              className="relative w-12 h-12 rounded-full bg-gradient-to-br from-white via-[#F1EDE4] to-[#B7B0A1] border-2 border-amber-300/50 shadow-[inset_0_-4px_8px_rgba(0,0,0,0.3),0_4px_12px_rgba(0,0,0,0.5)] touch-none cursor-pointer"
            >
              <div className="pointer-events-none absolute inset-x-2 top-1/2 h-px bg-slate-400/35" />
              <div className="pointer-events-none absolute inset-y-2 left-1/2 w-px bg-slate-400/35" />
              <span
                className="pointer-events-none absolute w-3 h-3 rounded-full bg-rose-600 border border-white shadow"
                style={{
                  left: `${50 + spin.x * 36}%`,
                  top: `${50 + spin.y * 36}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              />
            </div>
          </div>

          {/* Vertical Shot Power Bar */}
          <div className="flex-1 flex flex-col items-center gap-1 min-h-0">
            <span className="text-[9px] font-extrabold uppercase tracking-wider text-amber-200 font-mono-num">
              {power}%
            </span>
            <div className="relative flex-1 w-7 rounded-xl bg-[#0D1729] border border-white/15 p-1 flex flex-col justify-end overflow-hidden shadow-inner">
              <div
                className="w-full rounded-lg transition-all duration-75"
                style={{
                  height: `${power}%`,
                  background:
                    power > 82
                      ? 'linear-gradient(180deg, #EF4444 0%, #F59E0B 60%, #10B981 100%)'
                      : 'linear-gradient(180deg, #F5C542 0%, #38BDF8 100%)',
                }}
              />
              <input
                type="range"
                min={20}
                max={100}
                value={power}
                disabled={!isMyTurn || animating}
                onChange={(e) => setPower(Number(e.target.value))}
                aria-label="Shot power"
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
              />
            </div>
            <span className="text-[9px] font-bold text-slate-400">Power</span>
          </div>
        </div>
      </div>

      {/* BOTTOM ACTION BAR: Status + Bank Toggle + SHOOT */}
      <div className="w-full px-1 flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-extrabold text-emerald-200 truncate flex items-center gap-1">
            <Crosshair className="w-3 h-3 text-emerald-300 shrink-0" />
            <span>
              {hasBallInHand
                ? 'Tap table to place cue ball'
                : isMyTurn
                  ? 'Drag table to aim cue'
                  : `${activePlayerName}'s shot`}
            </span>
          </p>
          <p className="text-[10px] text-slate-300 truncate">
            {/foul|illegal|scratch/i.test(lastAction) ? (
              <span className="text-rose-300 font-bold">{lastAction}</span>
            ) : (
              lastAction
            )}
          </p>
        </div>

        <button
          type="button"
          disabled={!isMyTurn || busy || animating || hasBallInHand}
          onClick={() => {
            setBankMode((v) => !v);
            playGameCue('step');
          }}
          className={`min-h-[44px] h-11 px-3 rounded-xl border text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 transition cursor-pointer active:scale-95 ${
            bankMode
              ? 'bg-sky-500/25 border-sky-400 text-sky-100'
              : 'bg-[#132138] border-white/10 text-slate-300'
          }`}
        >
          <Target className="w-3.5 h-3.5" />
          <span>Bank</span>
        </button>

        <button
          type="button"
          disabled={!isMyTurn || busy || animating || hasBallInHand}
          onClick={() => void handleShoot()}
          className={`min-h-[44px] h-11 px-4 rounded-xl font-black text-xs tracking-wide border inline-flex items-center gap-1.5 shrink-0 transition active:scale-95 ${
            isMyTurn && !busy && !animating && !hasBallInHand
              ? 'bg-gradient-to-b from-emerald-400 to-emerald-600 text-slate-950 border-emerald-200/80 shadow-[0_8px_22px_rgba(16,185,129,0.42)] cursor-pointer'
              : 'bg-[#142238] text-slate-400 border-white/10 cursor-not-allowed'
          }`}
        >
          <Flame className="w-3.5 h-3.5" />
          <span>SHOOT</span>
        </button>
      </div>
    </div>
  );
}
