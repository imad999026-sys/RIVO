export type CarromCoinColor = 'WHITE' | 'BLACK' | 'QUEEN';

export interface CarromCoinState {
  id: string;
  color: CarromCoinColor;
  x: number;
  y: number;
  pocketed: boolean;
}

export interface CarromState {
  boardSize: number;
  turnIndex: number;
  colorByUid: Record<string, 'WHITE' | 'BLACK'>;
  coins: CarromCoinState[];
  whiteRemaining: number;
  blackRemaining: number;
  queenStatus: 'ON_BOARD' | 'PENDING_COVER' | 'COVERED';
  queenHolderUid: string | null;
  queenHolderColor: 'WHITE' | 'BLACK' | null;
  foulCountByUid: Record<string, number>;
  strikerBaseline: 'BOTTOM' | 'TOP' | 'RIGHT' | 'LEFT';
  boardTheme: string;
  lastShot: {
    seq: number;
    uid: string;
    strikerX: number;
    angleDeg: number;
    power: number;
    pocketedIds: string[];
    scratched: boolean;
    queenCovered: boolean;
    queenReturned: boolean;
    resultCoins: CarromCoinState[];
  } | null;
  winnerSide: 'WHITE' | 'BLACK' | 'DRAW' | null;
  lastAction: string;
}

export const CARROM_BOARD_SIZE = 500;
const CARROM_MARGIN = 38;
const CARROM_COIN_R = 11.2;
const CARROM_STRIKER_R = 14.2;
const CARROM_POCKET_R = 21.5;

const CARROM_POCKETS: [number, number][] = [
  [CARROM_MARGIN + 18, CARROM_MARGIN + 18],
  [CARROM_BOARD_SIZE - CARROM_MARGIN - 18, CARROM_MARGIN + 18],
  [CARROM_MARGIN + 18, CARROM_BOARD_SIZE - CARROM_MARGIN - 18],
  [CARROM_BOARD_SIZE - CARROM_MARGIN - 18, CARROM_BOARD_SIZE - CARROM_MARGIN - 18],
];

export function createInitialCarromCoins(): CarromCoinState[] {
  const cx = CARROM_BOARD_SIZE / 2;
  const cy = CARROM_BOARD_SIZE / 2;
  const coins: CarromCoinState[] = [
    { id: 'queen', color: 'QUEEN', x: cx, y: cy, pocketed: false },
  ];

  // Classic 19-coin concentric hexagonal break rack
  let whiteIdx = 1;
  let blackIdx = 1;
  const ring1Dist = CARROM_COIN_R * 2.08;
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3 - Math.PI / 2;
    const isWhite = i % 2 === 0;
    coins.push({
      id: isWhite ? `w${whiteIdx++}` : `b${blackIdx++}`,
      color: isWhite ? 'WHITE' : 'BLACK',
      x: Math.round((cx + Math.cos(angle) * ring1Dist) * 100) / 100,
      y: Math.round((cy + Math.sin(angle) * ring1Dist) * 100) / 100,
      pocketed: false,
    });
  }

  const ring2Dist = CARROM_COIN_R * 4.16;
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI) / 6 - Math.PI / 2;
    const isWhite = i % 2 === 0;
    coins.push({
      id: isWhite ? `w${whiteIdx++}` : `b${blackIdx++}`,
      color: isWhite ? 'WHITE' : 'BLACK',
      x: Math.round((cx + Math.cos(angle) * ring2Dist) * 100) / 100,
      y: Math.round((cy + Math.sin(angle) * ring2Dist) * 100) / 100,
      pocketed: false,
    });
  }

  return coins;
}

export function getCarromBaselineForPlayer(
  seatIndex: number,
  playerCount: number
): 'BOTTOM' | 'TOP' | 'RIGHT' | 'LEFT' {
  if (playerCount <= 2) {
    return seatIndex % 2 === 0 ? 'BOTTOM' : 'TOP';
  }
  const order: ('BOTTOM' | 'RIGHT' | 'TOP' | 'LEFT')[] = ['BOTTOM', 'RIGHT', 'TOP', 'LEFT'];
  return order[seatIndex % 4];
}

export function createCarromState(
  players: { uid: string; username: string }[],
  boardTheme = 'rosewood_gold'
): CarromState {
  const colorByUid: Record<string, 'WHITE' | 'BLACK'> = {};
  const foulCountByUid: Record<string, number> = {};
  players.forEach((p, idx) => {
    colorByUid[p.uid] = idx % 2 === 0 ? 'WHITE' : 'BLACK';
    foulCountByUid[p.uid] = 0;
  });
  const coins = createInitialCarromCoins();
  return {
    boardSize: CARROM_BOARD_SIZE,
    turnIndex: 0,
    colorByUid,
    coins,
    whiteRemaining: 9,
    blackRemaining: 9,
    queenStatus: 'ON_BOARD',
    queenHolderUid: null,
    queenHolderColor: null,
    foulCountByUid,
    strikerBaseline: getCarromBaselineForPlayer(0, players.length),
    boardTheme,
    lastShot: null,
    winnerSide: null,
    lastAction: `Carrom break ready! ${players[0]?.username || 'White'} shoots first.`,
  };
}

function findSafeCenterSpot(coins: CarromCoinState[]): { x: number; y: number } {
  const cx = CARROM_BOARD_SIZE / 2;
  const cy = CARROM_BOARD_SIZE / 2;
  const isClear = (x: number, y: number) =>
    coins.every((c) => c.pocketed || Math.hypot(c.x - x, c.y - y) >= CARROM_COIN_R * 2.1);

  if (isClear(cx, cy)) return { x: cx, y: cy };
  for (let r = CARROM_COIN_R * 2.2; r <= 90; r += CARROM_COIN_R * 1.4) {
    for (let step = 0; step < 12; step++) {
      const a = (step / 12) * Math.PI * 2;
      const nx = cx + Math.cos(a) * r;
      const ny = cy + Math.sin(a) * r;
      if (isClear(nx, ny)) {
        return { x: Math.round(nx * 100) / 100, y: Math.round(ny * 100) / 100 };
      }
    }
  }
  return { x: cx, y: cy };
}

function resolveStrikerOrigin(
  baseline: 'BOTTOM' | 'TOP' | 'RIGHT' | 'LEFT',
  strikerPos01: number,
  coins: CarromCoinState[]
): { x: number; y: number } {
  const clamped = Math.max(0.05, Math.min(0.95, strikerPos01));
  const minSpan = 122;
  const maxSpan = CARROM_BOARD_SIZE - 122;
  const along = minSpan + clamped * (maxSpan - minSpan);

  let sx = along;
  let sy = 398;
  if (baseline === 'BOTTOM') {
    sx = along;
    sy = 398;
  } else if (baseline === 'TOP') {
    sx = maxSpan - (along - minSpan);
    sy = 102;
  } else if (baseline === 'RIGHT') {
    sx = 398;
    sy = maxSpan - (along - minSpan);
  } else {
    sx = 102;
    sy = along;
  }

  // Nudge slightly along baseline if blocked directly by a stationary coin
  const clear = (x: number, y: number) =>
    coins.every((c) => c.pocketed || Math.hypot(c.x - x, c.y - y) >= CARROM_COIN_R + CARROM_STRIKER_R - 1);

  if (clear(sx, sy)) return { x: sx, y: sy };
  for (let delta = 8; delta <= 120; delta += 8) {
    for (const sign of [1, -1]) {
      const testAlong = Math.max(minSpan, Math.min(maxSpan, along + sign * delta));
      const tx = baseline === 'BOTTOM' ? testAlong : baseline === 'TOP' ? maxSpan - (testAlong - minSpan) : sx;
      const ty = baseline === 'RIGHT' ? maxSpan - (testAlong - minSpan) : baseline === 'LEFT' ? testAlong : sy;
      if (clear(tx, ty)) return { x: tx, y: ty };
    }
  }
  return { x: sx, y: sy };
}

export function simulateCarromShot(
  state: CarromState,
  actorUid: string,
  strikerPos01: number,
  angleDeg: number,
  power: number
): {
  pocketedCoins: CarromCoinState[];
  scratched: boolean;
  keepTurn: boolean;
  pointsAwarded: number;
  queenCoveredNow: boolean;
  queenReturnedNow: boolean;
  summary: string;
} {
  const myColor = state.colorByUid[actorUid] || 'WHITE';
  const clampedPower = Math.max(18, Math.min(100, Number(power) || 70));
  const safeAngleDeg = Number.isFinite(Number(angleDeg)) ? Number(angleDeg) : 0;

  const strikerStart = resolveStrikerOrigin(state.strikerBaseline, strikerPos01, state.coins);
  // Convention: 0 deg = straight up toward center from BOTTOM; client passes world angleDeg directly
  const rad = ((safeAngleDeg - 90) * Math.PI) / 180;
  const speed = 7.5 + (clampedPower / 100) * 18.5;

  interface Body {
    id: string;
    isStriker: boolean;
    color?: CarromCoinColor;
    x: number;
    y: number;
    vx: number;
    vy: number;
    r: number;
    mass: number;
    pocketed: boolean;
  }

  const bodies: Body[] = [
    {
      id: 'striker',
      isStriker: true,
      x: strikerStart.x,
      y: strikerStart.y,
      vx: Math.cos(rad) * speed,
      vy: Math.sin(rad) * speed,
      r: CARROM_STRIKER_R,
      mass: 2.1,
      pocketed: false,
    },
    ...state.coins.map((c) => ({
      id: c.id,
      isStriker: false,
      color: c.color,
      x: c.x,
      y: c.y,
      vx: 0,
      vy: 0,
      r: CARROM_COIN_R,
      mass: 1.0,
      pocketed: c.pocketed,
    })),
  ];

  const minWall = CARROM_MARGIN;
  const maxWall = CARROM_BOARD_SIZE - CARROM_MARGIN;
  const pocketedIds: string[] = [];
  let scratched = false;

  for (let frame = 0; frame < 170; frame++) {
    let maxV = 0;
    for (const b of bodies) {
      if (b.pocketed) continue;
      b.x += b.vx;
      b.y += b.vy;
      b.vx *= 0.976;
      b.vy *= 0.976;
      if (Math.abs(b.vx) < 0.05) b.vx = 0;
      if (Math.abs(b.vy) < 0.05) b.vy = 0;

      if (b.x - b.r < minWall) {
        b.x = minWall + b.r;
        b.vx = Math.abs(b.vx) * 0.84;
      } else if (b.x + b.r > maxWall) {
        b.x = maxWall - b.r;
        b.vx = -Math.abs(b.vx) * 0.84;
      }
      if (b.y - b.r < minWall) {
        b.y = minWall + b.r;
        b.vy = Math.abs(b.vy) * 0.84;
      } else if (b.y + b.r > maxWall) {
        b.y = maxWall - b.r;
        b.vy = -Math.abs(b.vy) * 0.84;
      }

      for (const [px, py] of CARROM_POCKETS) {
        if (Math.hypot(b.x - px, b.y - py) < CARROM_POCKET_R) {
          b.pocketed = true;
          b.vx = 0;
          b.vy = 0;
          if (b.isStriker) {
            scratched = true;
          } else {
            pocketedIds.push(b.id);
          }
          break;
        }
      }
      maxV = Math.max(maxV, Math.hypot(b.vx, b.vy));
    }

    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      if (a.pocketed) continue;
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        if (b.pocketed) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minD = a.r + b.r;
        if (dist > 0.0001 && dist < minD) {
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = minD - dist;
          const totalM = a.mass + b.mass;
          a.x -= nx * overlap * (b.mass / totalM);
          a.y -= ny * overlap * (b.mass / totalM);
          b.x += nx * overlap * (a.mass / totalM);
          b.y += ny * overlap * (a.mass / totalM);

          const rvx = a.vx - b.vx;
          const rvy = a.vy - b.vy;
          const relVel = rvx * nx + rvy * ny;
          if (relVel > 0) {
            const e = 0.9;
            const jImp = ((1 + e) * relVel) / (1 / a.mass + 1 / b.mass);
            a.vx -= (jImp / a.mass) * nx;
            a.vy -= (jImp / a.mass) * ny;
            b.vx += (jImp / b.mass) * nx;
            b.vy += (jImp / b.mass) * ny;
          }
        }
      }
    }

    if (maxV < 0.14) break;
  }

  // Write updated positions back into CarromState coins
  const pocketedCoins: CarromCoinState[] = [];
  for (const b of bodies) {
    if (b.isStriker) continue;
    const coin = state.coins.find((c) => c.id === b.id);
    if (!coin) continue;
    coin.x = Math.round(b.x * 100) / 100;
    coin.y = Math.round(b.y * 100) / 100;
    if (!coin.pocketed && b.pocketed) {
      coin.pocketed = true;
      pocketedCoins.push(coin);
    }
  }

  const ownPocketed = pocketedCoins.filter((c) => c.color === myColor);
  const oppColor = myColor === 'WHITE' ? 'BLACK' : 'WHITE';
  const oppPocketed = pocketedCoins.filter((c) => c.color === oppColor);
  const queenPocketed = pocketedCoins.some((c) => c.color === 'QUEEN');

  let queenCoveredNow = false;
  let queenReturnedNow = false;
  let pointsAwarded = 0;

  if (scratched) {
    state.foulCountByUid[actorUid] = (state.foulCountByUid[actorUid] || 0) + 1;
    // Penalty: return one previously pocketed coin of shooter's color to center if any exist
    const returnCoin = state.coins.find((c) => c.color === myColor && c.pocketed);
    if (returnCoin) {
      const spot = findSafeCenterSpot(state.coins);
      returnCoin.pocketed = false;
      returnCoin.x = spot.x;
      returnCoin.y = spot.y;
    }
    if (queenPocketed || state.queenStatus === 'PENDING_COVER') {
      const q = state.coins.find((c) => c.color === 'QUEEN');
      if (q) {
        const spot = findSafeCenterSpot(state.coins);
        q.pocketed = false;
        q.x = spot.x;
        q.y = spot.y;
      }
      state.queenStatus = 'ON_BOARD';
      state.queenHolderUid = null;
      state.queenHolderColor = null;
      queenReturnedNow = true;
    }
  } else {
    // Handle Queen logic
    if (state.queenStatus === 'PENDING_COVER' && state.queenHolderUid === actorUid) {
      if (ownPocketed.length > 0) {
        state.queenStatus = 'COVERED';
        queenCoveredNow = true;
        pointsAwarded += 50;
      } else {
        const q = state.coins.find((c) => c.color === 'QUEEN');
        if (q) {
          const spot = findSafeCenterSpot(state.coins);
          q.pocketed = false;
          q.x = spot.x;
          q.y = spot.y;
        }
        state.queenStatus = 'ON_BOARD';
        state.queenHolderUid = null;
        state.queenHolderColor = null;
        queenReturnedNow = true;
      }
    } else if (queenPocketed) {
      if (ownPocketed.length > 0) {
        // Same-shot cover!
        state.queenStatus = 'COVERED';
        state.queenHolderUid = actorUid;
        state.queenHolderColor = myColor;
        queenCoveredNow = true;
        pointsAwarded += 50;
      } else {
        state.queenStatus = 'PENDING_COVER';
        state.queenHolderUid = actorUid;
        state.queenHolderColor = myColor;
      }
    }
    if (ownPocketed.length > 0) {
      pointsAwarded += ownPocketed.length * 15;
    }
  }

  state.whiteRemaining = state.coins.filter((c) => c.color === 'WHITE' && !c.pocketed).length;
  state.blackRemaining = state.coins.filter((c) => c.color === 'BLACK' && !c.pocketed).length;

  const keepTurn = !scratched && (ownPocketed.length > 0 || queenPocketed);

  state.lastShot = {
    seq: (state.lastShot?.seq || 0) + 1,
    uid: actorUid,
    strikerX: strikerPos01,
    angleDeg: safeAngleDeg,
    power: clampedPower,
    pocketedIds,
    scratched,
    queenCovered: queenCoveredNow,
    queenReturned: queenReturnedNow,
    resultCoins: state.coins.map((c) => ({ ...c })),
  };

  let summary = '';
  if (scratched) {
    summary = 'Striker foul! A penalty coin returned to center.';
  } else if (queenCoveredNow) {
    summary = `Pocketed & covered the Red Queen (+50 pts)!`;
  } else if (queenPocketed) {
    summary = `Pocketed the Red Queen! Sink a ${myColor.toLowerCase()} coin on the next shot to cover it.`;
  } else if (ownPocketed.length > 0) {
    summary = `Sank ${ownPocketed.length} ${myColor.toLowerCase()} coin${ownPocketed.length > 1 ? 's' : ''} (+${pointsAwarded} pts)! Shoot again.`;
  } else if (oppPocketed.length > 0) {
    summary = `Sank opponent's ${oppColor.toLowerCase()} coin — turn passes.`;
  } else {
    summary = queenReturnedNow
      ? 'Queen cover missed — Red Queen returned to center.'
      : 'Clean break / positional shot.';
  }

  state.lastAction = summary;
  return {
    pocketedCoins,
    scratched,
    keepTurn,
    pointsAwarded,
    queenCoveredNow,
    queenReturnedNow,
    summary,
  };
}
