import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crown, Crosshair, Zap } from 'lucide-react';
import { useGraphicsQuality } from '../../../lib/graphicsSettings';
import { playGameCue, triggerHaptic } from '../../../lib/sound';
import { createWoodCanvas, loadOptionalTextureImage } from './boardTextures';

interface CarromCoin {
  id: string;
  kind: 'white' | 'black' | 'queen';
  x: number;
  y: number;
  vx: number;
  vy: number;
  pocketed: boolean;
}

interface PortraitCarromBoardProps {
  arcadeData: Record<string, any>;
  carrom?: Record<string, any> | null;
  myUid?: string;
  boardTheme?: string;
  lastAction: string;
  isMyTurn: boolean;
  busy: boolean;
  activePlayerName: string;
  onAction: (type: string, extra?: Record<string, unknown>) => Promise<void> | void;
}

const BOARD_SIZE = 520;
const FRAME_THICK = 38;
const PLAY_MIN = FRAME_THICK;
const PLAY_MAX = BOARD_SIZE - FRAME_THICK;
const PLAY_SPAN = PLAY_MAX - PLAY_MIN;
const POCKET_RADIUS = 22;
const POCKETS: [number, number][] = [
  [PLAY_MIN + 18, PLAY_MIN + 18],
  [PLAY_MAX - 18, PLAY_MIN + 18],
  [PLAY_MIN + 18, PLAY_MAX - 18],
  [PLAY_MAX - 18, PLAY_MAX - 18],
];
const BASELINE_Y = PLAY_MAX - 62;
const BASELINE_MIN_X = PLAY_MIN + 78;
const BASELINE_MAX_X = PLAY_MAX - 78;
const COIN_R = 13.5;
const STRIKER_R = 18.5;

function createInitialCoins(coinsLeft: number, queenPocketed: boolean): CarromCoin[] {
  const cx = BOARD_SIZE / 2;
  const cy = BOARD_SIZE / 2;
  const list: CarromCoin[] = [];

  if (!queenPocketed) {
    list.push({ id: 'queen', kind: 'queen', x: cx, y: cy, vx: 0, vy: 0, pocketed: false });
  }

  // Inner floral ring (6 coins) + outer ring (up to 12 coins), trimmed to reflect coinsLeft
  const totalRegular = Math.max(2, Math.min(18, Math.round(coinsLeft * 2)));
  const ring1Count = Math.min(6, totalRegular);
  for (let i = 0; i < ring1Count; i++) {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
    list.push({
      id: `r1-${i}`,
      kind: i % 2 === 0 ? 'white' : 'black',
      x: cx + Math.cos(a) * (COIN_R * 2.18),
      y: cy + Math.sin(a) * (COIN_R * 2.18),
      vx: 0,
      vy: 0,
      pocketed: false,
    });
  }

  const ring2Count = Math.max(0, totalRegular - ring1Count);
  for (let i = 0; i < ring2Count; i++) {
    const a = (i / Math.max(1, ring2Count)) * Math.PI * 2;
    list.push({
      id: `r2-${i}`,
      kind: i % 2 === 0 ? 'black' : 'white',
      x: cx + Math.cos(a) * (COIN_R * 4.25),
      y: cy + Math.sin(a) * (COIN_R * 4.25),
      vx: 0,
      vy: 0,
      pocketed: false,
    });
  }

  return list;
}

export function PortraitCarromBoard({
  arcadeData,
  carrom,
  myUid = '',
  boardTheme,
  lastAction,
  isMyTurn,
  busy,
  activePlayerName,
  onAction,
}: PortraitCarromBoardProps) {
  const { caps } = useGraphicsQuality();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [strikerNormX, setStrikerNormX] = useState(0.5);
  const [aimAngle, setAimAngle] = useState(-Math.PI / 2); // pointing straight up
  const [power, setPower] = useState(74);
  const [targetQueen, setTargetQueen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [animatingShot, setAnimatingShot] = useState(false);

  const hasLiveCarrom = Boolean(carrom && Array.isArray(carrom.coins));
  const serverCoins: CarromCoin[] | null = useMemo(() => {
    if (!hasLiveCarrom || !Array.isArray(carrom?.coins)) return null;
    const scale = BOARD_SIZE / Number(carrom.boardSize || 400);
    return (carrom.coins as any[]).map((c) => ({
      id: String(c.id),
      kind: c.type === 'queen' ? 'queen' : c.type === 'black' ? 'black' : 'white',
      x: Number(c.x) * scale,
      y: Number(c.y) * scale,
      vx: 0,
      vy: 0,
      pocketed: Boolean(c.pocketed),
    }));
  }, [hasLiveCarrom, carrom?.coins, carrom?.boardSize]);

  const queenStateLabel = hasLiveCarrom
    ? String(carrom?.queenState || 'ON_BOARD')
    : arcadeData.queenPocketed
      ? 'COVERED'
      : 'ON_BOARD';
  const myTeamColor = hasLiveCarrom && myUid && carrom?.colorByUid?.[myUid]
    ? String(carrom.colorByUid[myUid]).toUpperCase()
    : null;
  const coinsLeft = serverCoins
    ? serverCoins.filter((c) => !c.pocketed && c.kind !== 'queen').length
    : Number(arcadeData.coinsLeft ?? 9);
  const queenPocketed = queenStateLabel === 'COVERED';

  const coinsRef = useRef<CarromCoin[]>(createInitialCoins(coinsLeft, queenPocketed));
  const strikerRef = useRef<{ x: number; y: number; vx: number; vy: number; active: boolean }>({
    x: BOARD_SIZE / 2,
    y: BASELINE_Y,
    vx: 0,
    vy: 0,
    active: false,
  });
  const lastShotSeqRef = useRef<number>(Number(arcadeData.lastShot?.seq || 0));

  const plywoodTex = useMemo(
    () =>
      createWoodCanvas(PLAY_SPAN, PLAY_SPAN, {
        base: boardTheme === 'emerald' ? '#DCE8D5' : boardTheme === 'midnight' ? '#CBD5E1' : '#EBD3A7',
        grain: boardTheme === 'emerald' ? '#B9CCB0' : boardTheme === 'midnight' ? '#94A3B8' : '#D3B078',
        highlight: boardTheme === 'emerald' ? '#EEF5EA' : boardTheme === 'midnight' ? '#E2E8F0' : '#F8E9C8',
        seed: 104,
      }),
    [boardTheme]
  );
  const frameTex = useMemo(
    () =>
      createWoodCanvas(BOARD_SIZE, BOARD_SIZE, {
        base: '#3D2212',
        grain: '#231107',
        highlight: '#5D371F',
        seed: 207,
      }),
    []
  );
  const optionalTexRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    optionalTexRef.current = loadOptionalTextureImage('bg_carrom');
  }, []);

  // Re-sync coin positions cleanly from authoritative room.carrom or fallback count when not mid-animation
  useEffect(() => {
    if (animatingShot) return;
    if (serverCoins) {
      coinsRef.current = serverCoins;
      return;
    }
    const activeNonQueen = coinsRef.current.filter((c) => !c.pocketed && c.kind !== 'queen').length;
    const expected = Math.max(0, Math.min(18, Math.round(coinsLeft * 2)));
    if (Math.abs(activeNonQueen - expected) > 3) {
      coinsRef.current = createInitialCoins(coinsLeft, queenPocketed);
    } else if (queenPocketed) {
      coinsRef.current = coinsRef.current.map((c) =>
        c.kind === 'queen' ? { ...c, pocketed: true } : c
      );
    }
  }, [serverCoins, coinsLeft, queenPocketed, animatingShot]);

  // Keep resting striker synced with baseline slider
  useEffect(() => {
    if (animatingShot) return;
    strikerRef.current.x = BASELINE_MIN_X + strikerNormX * (BASELINE_MAX_X - BASELINE_MIN_X);
    strikerRef.current.y = BASELINE_Y;
    strikerRef.current.vx = 0;
    strikerRef.current.vy = 0;
  }, [strikerNormX, animatingShot]);

  const launchVisualShot = useCallback(
    (shotAngleRad: number, shotPower: number, startNormX: number) => {
      setAnimatingShot(true);
      playGameCue('strike');
      triggerHaptic(18);

      const startX = BASELINE_MIN_X + startNormX * (BASELINE_MAX_X - BASELINE_MIN_X);
      const speed = 9 + (shotPower / 100) * 18;
      strikerRef.current = {
        x: startX,
        y: BASELINE_Y,
        vx: Math.cos(shotAngleRad) * speed,
        vy: Math.sin(shotAngleRad) * speed,
        active: true,
      };
    },
    []
  );

  // Trigger synchronized shot animation when opponent shoots via server state
  useEffect(() => {
    const shot = arcadeData.lastShot;
    if (!shot || !shot.seq || shot.seq === lastShotSeqRef.current) return;
    lastShotSeqRef.current = shot.seq;
    const deg = Number(shot.angle ?? 0);
    const rad = ((deg - 90) * Math.PI) / 180;
    const pwr = Math.max(25, Math.min(100, Number(shot.power ?? 72)));
    const sx = typeof shot.strikerX === 'number' ? Math.max(0, Math.min(1, shot.strikerX)) : 0.5;
    launchVisualShot(rad, pwr, sx);
  }, [arcadeData.lastShot, launchVisualShot]);

  // Main Canvas Render + Physics Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, caps.maxDpr);
    const targetDim = Math.round(BOARD_SIZE * dpr);
    if (canvas.width !== targetDim || canvas.height !== targetDim) {
      canvas.width = targetDim;
      canvas.height = targetDim;
    }

    let rafId = 0;
    let physicsFrames = 0;

    const drawBoard = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // 1. Dark hardwood outer frame
      ctx.drawImage(frameTex, 0, 0, BOARD_SIZE, BOARD_SIZE);
      ctx.strokeStyle = 'rgba(255, 224, 178, 0.22)';
      ctx.lineWidth = 3;
      ctx.strokeRect(2, 2, BOARD_SIZE - 4, BOARD_SIZE - 4);

      // 2. Polished plywood playing surface
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(PLAY_MIN, PLAY_MIN, PLAY_SPAN, PLAY_SPAN, 16);
      ctx.clip();
      if (optionalTexRef.current) {
        ctx.drawImage(optionalTexRef.current, PLAY_MIN, PLAY_MIN, PLAY_SPAN, PLAY_SPAN);
      } else {
        ctx.drawImage(plywoodTex, PLAY_MIN, PLAY_MIN, PLAY_SPAN, PLAY_SPAN);
      }

      // Soft recessed frame shadow on plywood
      const innerShadow = ctx.createRadialGradient(
        BOARD_SIZE / 2,
        BOARD_SIZE / 2,
        PLAY_SPAN * 0.36,
        BOARD_SIZE / 2,
        BOARD_SIZE / 2,
        PLAY_SPAN * 0.68
      );
      innerShadow.addColorStop(0, 'rgba(255,255,255,0.08)');
      innerShadow.addColorStop(1, 'rgba(42,20,8,0.22)');
      ctx.fillStyle = innerShadow;
      ctx.fillRect(PLAY_MIN, PLAY_MIN, PLAY_SPAN, PLAY_SPAN);

      // 3. Classic Carrom Center Rose & Concentric Circles
      const cx = BOARD_SIZE / 2;
      const cy = BOARD_SIZE / 2;
      ctx.strokeStyle = '#8B2626';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 62, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#2B1B12';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, 56, 0, Math.PI * 2);
      ctx.stroke();

      // 8-point decorative compass star
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * 52, cy + Math.sin(a) * 52);
        ctx.lineTo(cx + Math.cos(a + 0.19) * 18, cy + Math.sin(a + 0.19) * 18);
        ctx.closePath();
        ctx.fillStyle = i % 2 === 0 ? 'rgba(139,38,38,0.58)' : 'rgba(43,27,18,0.52)';
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, 16, 0, Math.PI * 2);
      ctx.fillStyle = '#B91C1C';
      ctx.fill();
      ctx.strokeStyle = '#FDE68A';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // 4. Four Baselines + Crimson End Circles
      const drawBaseline = (
        x1: number,
        y1: number,
        x2: number,
        y2: number,
        vertical: boolean
      ) => {
        ctx.strokeStyle = '#2B1B12';
        ctx.lineWidth = 2;
        ctx.beginPath();
        if (vertical) {
          ctx.moveTo(x1 - 9, y1);
          ctx.lineTo(x2 - 9, y2);
          ctx.moveTo(x1 + 9, y1);
          ctx.lineTo(x2 + 9, y2);
        } else {
          ctx.moveTo(x1, y1 - 9);
          ctx.lineTo(x2, y2 - 9);
          ctx.moveTo(x1, y1 + 9);
          ctx.lineTo(x2, y2 + 9);
        }
        ctx.stroke();

        for (const [ex, ey] of [
          [x1, y1],
          [x2, y2],
        ]) {
          ctx.beginPath();
          ctx.arc(ex, ey, 10, 0, Math.PI * 2);
          ctx.fillStyle = '#B91C1C';
          ctx.fill();
          ctx.strokeStyle = '#2B1B12';
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }
      };

      drawBaseline(BASELINE_MIN_X, BASELINE_Y, BASELINE_MAX_X, BASELINE_Y, false);
      drawBaseline(BASELINE_MIN_X, PLAY_MIN + 62, BASELINE_MAX_X, PLAY_MIN + 62, false);
      drawBaseline(PLAY_MIN + 62, BASELINE_MIN_X, PLAY_MIN + 62, BASELINE_MAX_X, true);
      drawBaseline(PLAY_MAX - 62, BASELINE_MIN_X, PLAY_MAX - 62, BASELINE_MAX_X, true);

      // 5. Diagonal Foul Arrows
      ctx.strokeStyle = 'rgba(43,27,18,0.6)';
      ctx.lineWidth = 1.5;
      for (const [px, py] of POCKETS) {
        const dx = cx - px;
        const dy = cy - py;
        const dist = Math.hypot(dx, dy);
        const ux = dx / dist;
        const uy = dy / dist;
        ctx.beginPath();
        ctx.moveTo(px + ux * 42, py + uy * 42);
        ctx.lineTo(px + ux * 138, py + uy * 138);
        ctx.stroke();
      }

      // 6. Four Woven Net Corner Pockets
      for (const [px, py] of POCKETS) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(px, py, POCKET_RADIUS, 0, Math.PI * 2);
        const pGrad = ctx.createRadialGradient(px - 3, py - 3, 2, px, py, POCKET_RADIUS);
        pGrad.addColorStop(0, '#070403');
        pGrad.addColorStop(0.7, '#1B110B');
        pGrad.addColorStop(1, '#3B2518');
        ctx.fillStyle = pGrad;
        ctx.fill();

        // Woven net mesh inside pocket
        ctx.clip();
        ctx.strokeStyle = 'rgba(218, 190, 146, 0.22)';
        ctx.lineWidth = 1;
        for (let k = -POCKET_RADIUS; k <= POCKET_RADIUS; k += 6) {
          ctx.beginPath();
          ctx.moveTo(px + k, py - POCKET_RADIUS);
          ctx.lineTo(px + k + 10, py + POCKET_RADIUS);
          ctx.moveTo(px - POCKET_RADIUS, py + k);
          ctx.lineTo(px + POCKET_RADIUS, py + k + 10);
          ctx.stroke();
        }
        ctx.restore();

        ctx.beginPath();
        ctx.arc(px, py, POCKET_RADIUS, 0, Math.PI * 2);
        ctx.strokeStyle = '#5D3A22';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }

      // 7. Drag-back Aiming Guide Line (when my turn & striker resting)
      const st = strikerRef.current;
      if (isMyTurn && !st.active) {
        const guideLen = 110 + (power / 100) * 165;
        const tx = st.x + Math.cos(aimAngle) * guideLen;
        const ty = st.y + Math.sin(aimAngle) * guideLen;

        // Power ring around striker
        ctx.beginPath();
        ctx.arc(st.x, st.y, STRIKER_R + 6 + (power / 100) * 16, 0, Math.PI * 2);
        ctx.strokeStyle = isDragging
          ? 'rgba(245, 197, 66, 0.72)'
          : 'rgba(56, 182, 255, 0.45)';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Dotted trajectory ray
        ctx.save();
        ctx.setLineDash([7, 7]);
        ctx.beginPath();
        ctx.moveTo(st.x, st.y);
        ctx.lineTo(tx, ty);
        ctx.strokeStyle = isDragging ? '#F59E0B' : 'rgba(255,255,255,0.88)';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();

        // Target reticle at end of ray
        ctx.beginPath();
        ctx.arc(tx, ty, 7, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(245, 197, 66, 0.25)';
        ctx.fill();
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // 8. Draw Beveled Carrom Coins with Soft Shadows
      for (const coin of coinsRef.current) {
        if (coin.pocketed) continue;
        // Drop shadow
        ctx.beginPath();
        ctx.arc(coin.x + 2.5, coin.y + 3.2, COIN_R, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.fill();

        // Coin body
        const grad = ctx.createRadialGradient(
          coin.x - 4,
          coin.y - 4,
          2,
          coin.x,
          coin.y,
          COIN_R
        );
        if (coin.kind === 'queen') {
          grad.addColorStop(0, '#FB7185');
          grad.addColorStop(0.55, '#BE123C');
          grad.addColorStop(1, '#7F1D1D');
        } else if (coin.kind === 'white') {
          grad.addColorStop(0, '#FFFDF7');
          grad.addColorStop(0.65, '#EFE2C6');
          grad.addColorStop(1, '#BEA67B');
        } else {
          grad.addColorStop(0, '#475569');
          grad.addColorStop(0.5, '#1E293B');
          grad.addColorStop(1, '#090D16');
        }
        ctx.beginPath();
        ctx.arc(coin.x, coin.y, COIN_R, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        // Lathe bevel grooves
        ctx.beginPath();
        ctx.arc(coin.x, coin.y, COIN_R * 0.65, 0, Math.PI * 2);
        ctx.strokeStyle =
          coin.kind === 'white'
            ? 'rgba(130, 96, 52, 0.35)'
            : 'rgba(255, 255, 255, 0.25)';
        ctx.lineWidth = 1.3;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(coin.x, coin.y, COIN_R * 0.3, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 9. Draw Beveled Pearl Striker
      ctx.beginPath();
      ctx.arc(st.x + 3, st.y + 4, STRIKER_R, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.fill();

      const sGrad = ctx.createRadialGradient(
        st.x - 5,
        st.y - 5,
        2,
        st.x,
        st.y,
        STRIKER_R
      );
      sGrad.addColorStop(0, '#FFFFFF');
      sGrad.addColorStop(0.55, '#FEF3C7');
      sGrad.addColorStop(1, '#C28B37');
      ctx.beginPath();
      ctx.arc(st.x, st.y, STRIKER_R, 0, Math.PI * 2);
      ctx.fillStyle = sGrad;
      ctx.fill();
      ctx.strokeStyle = '#92400E';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Decorative striker compass ring
      ctx.beginPath();
      ctx.arc(st.x, st.y, STRIKER_R * 0.56, 0, Math.PI * 2);
      ctx.strokeStyle = '#B91C1C';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.restore();
    };

    const stepPhysics = () => {
      const st = strikerRef.current;
      if (!st.active) return;

      physicsFrames += 1;
      const bodies: {
        x: number;
        y: number;
        vx: number;
        vy: number;
        r: number;
        isStriker?: boolean;
        coin?: CarromCoin;
      }[] = [
        { x: st.x, y: st.y, vx: st.vx, vy: st.vy, r: STRIKER_R, isStriker: true },
        ...coinsRef.current
          .filter((c) => !c.pocketed)
          .map((c) => ({ x: c.x, y: c.y, vx: c.vx, vy: c.vy, r: COIN_R, coin: c })),
      ];

      let maxSpeed = 0;

      for (const b of bodies) {
        b.x += b.vx;
        b.y += b.vy;
        b.vx *= 0.965;
        b.vy *= 0.965;
        if (Math.abs(b.vx) < 0.08) b.vx = 0;
        if (Math.abs(b.vy) < 0.08) b.vy = 0;

        // Cushion bounces
        if (b.x - b.r < PLAY_MIN + 4) {
          b.x = PLAY_MIN + 4 + b.r;
          b.vx = Math.abs(b.vx) * 0.82;
        } else if (b.x + b.r > PLAY_MAX - 4) {
          b.x = PLAY_MAX - 4 - b.r;
          b.vx = -Math.abs(b.vx) * 0.82;
        }
        if (b.y - b.r < PLAY_MIN + 4) {
          b.y = PLAY_MIN + 4 + b.r;
          b.vy = Math.abs(b.vy) * 0.82;
        } else if (b.y + b.r > PLAY_MAX - 4) {
          b.y = PLAY_MAX - 4 - b.r;
          b.vy = -Math.abs(b.vy) * 0.82;
        }

        // Pocket detection for coins
        if (b.coin) {
          for (const [px, py] of POCKETS) {
            if (Math.hypot(b.x - px, b.y - py) < POCKET_RADIUS - 2) {
              b.coin.pocketed = true;
              b.vx = 0;
              b.vy = 0;
              playGameCue('pocket');
              break;
            }
          }
        }
        maxSpeed = Math.max(maxSpeed, Math.hypot(b.vx, b.vy));
      }

      // Elastic pair collisions
      for (let i = 0; i < bodies.length; i++) {
        for (let j = i + 1; j < bodies.length; j++) {
          const a = bodies[i];
          const b = bodies[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          const minDist = a.r + b.r;
          if (dist > 0 && dist < minDist) {
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = (minDist - dist) / 2;
            a.x -= nx * overlap;
            a.y -= ny * overlap;
            b.x += nx * overlap;
            b.y += ny * overlap;

            const dvx = a.vx - b.vx;
            const dvy = a.vy - b.vy;
            const rel = dvx * nx + dvy * ny;
            if (rel > 0) {
              const imp = rel * 0.92;
              a.vx -= imp * nx;
              a.vy -= imp * ny;
              b.vx += imp * nx;
              b.vy += imp * ny;
            }
          }
        }
      }

      // Commit updated positions
      st.x = bodies[0].x;
      st.y = bodies[0].y;
      st.vx = bodies[0].vx;
      st.vy = bodies[0].vy;
      for (let i = 1; i < bodies.length; i++) {
        const c = bodies[i].coin;
        if (c) {
          c.x = bodies[i].x;
          c.y = bodies[i].y;
          c.vx = bodies[i].vx;
          c.vy = bodies[i].vy;
        }
      }

      if (maxSpeed < 0.22 || physicsFrames > 110) {
        st.active = false;
        st.x = BASELINE_MIN_X + strikerNormX * (BASELINE_MAX_X - BASELINE_MIN_X);
        st.y = BASELINE_Y;
        st.vx = 0;
        st.vy = 0;
        physicsFrames = 0;
        setAnimatingShot(false);
      }
    };

    const FIXED_STEP_MS = 1000 / 60;
    let lastNow = performance.now();
    let accumulatorMs = 0;

    const loop = (now: number) => {
      const dtMs = Math.min(50, Math.max(0, now - lastNow));
      lastNow = now;
      if (strikerRef.current.active) {
        accumulatorMs += dtMs;
        while (accumulatorMs >= FIXED_STEP_MS) {
          stepPhysics();
          accumulatorMs -= FIXED_STEP_MS;
        }
      } else {
        accumulatorMs = 0;
      }
      drawBoard();
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [aimAngle, power, isMyTurn, isDragging, strikerNormX, plywoodTex, frameTex, caps.maxDpr]);

  const getBoardCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * BOARD_SIZE;
    const y = ((e.clientY - rect.top) / rect.height) * BOARD_SIZE;
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isMyTurn || busy || animatingShot) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    const { x, y } = getBoardCoords(e);
    const st = strikerRef.current;
    // Slingshot pull-back if dragging behind striker, or direct aim if tapping ahead
    const dx = x - st.x;
    const dy = y - st.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 14) {
      const pullBack = dy > 16;
      const angle = pullBack ? Math.atan2(-dy, -dx) : Math.atan2(dy, dx);
      setAimAngle(angle);
      setPower(Math.max(25, Math.min(100, Math.round((dist / 160) * 100))));
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDragging || !isMyTurn) return;
    const { x, y } = getBoardCoords(e);
    const st = strikerRef.current;
    const dx = x - st.x;
    const dy = y - st.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 10) {
      const pullBack = dy > 10;
      const angle = pullBack ? Math.atan2(-dy, -dx) : Math.atan2(dy, dx);
      setAimAngle(angle);
      setPower(Math.max(25, Math.min(100, Math.round((dist / 150) * 100))));
    }
  };

  const executeStrike = async (targetOverride?: 'COIN' | 'QUEEN') => {
    if (!isMyTurn || busy || animatingShot) return;
    const chosenTarget = targetOverride ?? (targetQueen && !queenPocketed ? 'QUEEN' : 'COIN');
    const angleDeg = Math.round(((aimAngle * 180) / Math.PI + 90) * 10) / 10;
    launchVisualShot(aimAngle, power, strikerNormX);
    await onAction('STRIKE', {
      angle: angleDeg,
      power,
      strikerX: Number(strikerNormX.toFixed(3)),
      target: chosenTarget,
    });
  };

  const handlePointerUp = () => {
    if (!isDragging) return;
    setIsDragging(false);
  };

  return (
    <div className="w-full flex flex-col items-center gap-2">
      {/* FULL-WIDTH SQUARE PLYWOOD CARROM BOARD */}
      <div className="relative w-full aspect-square max-h-[50dvh] max-w-[50dvh] rounded-[20px] overflow-hidden shadow-[0_18px_42px_rgba(0,0,0,0.78)] ring-1 ring-amber-200/20">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full h-full block touch-none cursor-crosshair"
        />
        {/* Subtle coins & Queen cover counter overlay inside top rail */}
        <div className="pointer-events-none absolute top-1.5 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-md bg-black/60 backdrop-blur-sm border border-amber-200/20 flex items-center gap-2 text-[10px] font-bold text-amber-100 whitespace-nowrap">
          {myTeamColor && (
            <>
              <span className="text-sky-200">{myTeamColor}</span>
              <span>·</span>
            </>
          )}
          <span>Coins: {coinsLeft}</span>
          <span>·</span>
          <span
            className={
              queenStateLabel === 'COVERED'
                ? 'text-emerald-300'
                : queenStateLabel === 'PENDING_COVER'
                  ? 'text-amber-300'
                  : 'text-rose-300'
            }
          >
            Queen: {queenStateLabel === 'COVERED' ? 'Covered' : queenStateLabel === 'PENDING_COVER' ? 'Cover Next!' : 'On Board'}
          </span>
        </div>
      </div>

      {/* BASELINE SLIDER + POWER METER + STRIKE CONTROLS */}
      <div className="w-full px-1 space-y-1.5">
        {/* Striker Baseline Slider */}
        <div className="rounded-xl bg-[#0D182B]/90 border border-white/10 px-3 py-1.5 flex items-center gap-2.5">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-200/90 shrink-0">
            Striker
          </span>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(strikerNormX * 100)}
            disabled={!isMyTurn || animatingShot}
            onChange={(e) => setStrikerNormX(Number(e.target.value) / 100)}
            aria-label="Slide carrom striker along baseline"
            className="flex-1 h-2 accent-amber-400 cursor-pointer"
          />
          <span className="text-[10px] font-mono-num font-bold text-slate-300 w-9 text-right shrink-0">
            {power}%
          </span>
        </div>

        {/* Power bar + Strike & Queen Buttons */}
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between text-[10px] font-bold text-slate-300 mb-1">
              <span className="inline-flex items-center gap-1">
                <Crosshair className="w-3 h-3 text-sky-300" />
                {isMyTurn ? 'Drag board to aim' : `${activePlayerName}'s shot`}
              </span>
              <span className="text-amber-300 font-mono-num">Power {power}%</span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-[#101C31] border border-white/10 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-100"
                style={{
                  width: `${power}%`,
                  background:
                    power > 82
                      ? 'linear-gradient(90deg, #F59E0B, #EF4444)'
                      : 'linear-gradient(90deg, #38BDF8, #F5C542)',
                }}
              />
            </div>
            <p className="text-[10px] text-slate-400 truncate mt-0.5">{lastAction}</p>
          </div>

          {!queenPocketed && (
            <button
              type="button"
              disabled={!isMyTurn || busy || animatingShot}
              onClick={() => {
                setTargetQueen((v) => !v);
                playGameCue('step');
              }}
              className={`h-11 px-2.5 rounded-xl border text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 transition cursor-pointer active:scale-95 ${
                targetQueen
                  ? 'bg-rose-500/25 border-rose-400 text-rose-100 shadow-[0_0_12px_rgba(244,63,94,0.35)]'
                  : 'bg-[#132138] border-white/10 text-slate-300'
              }`}
            >
              <Crown className="w-3.5 h-3.5 text-rose-300" />
              <span>Queen</span>
            </button>
          )}

          <button
            type="button"
            disabled={!isMyTurn || busy || animatingShot}
            onClick={() => void executeStrike()}
            className={`h-11 px-4 rounded-xl font-black text-xs tracking-wide border inline-flex items-center gap-1 shrink-0 transition active:scale-95 ${
              isMyTurn && !busy && !animatingShot
                ? 'bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 text-slate-950 border-amber-100/80 shadow-[0_8px_20px_rgba(245,197,66,0.42)] cursor-pointer'
                : 'bg-[#142238] text-slate-400 border-white/10 cursor-not-allowed'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>STRIKE</span>
          </button>
        </div>
      </div>
    </div>
  );
}
