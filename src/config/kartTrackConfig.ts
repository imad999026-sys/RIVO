/**
 * Shared Golden-Hour City Circuit track geometry math (client + server).
 * Both the Three.js renderer and the server-authoritative checkpoint/lap
 * validator import this exact closed-loop spline so shortcut prevention,
 * lap counting, and minimap coordinates are 100% deterministic.
 */

export interface TrackPoint2D {
  x: number;
  z: number;
}

export interface TrackSample {
  /** Normalized progress along closed circuit [0, 1) */
  t: number;
  x: number;
  z: number;
  /** Unit forward tangent along track */
  tx: number;
  tz: number;
  /** Unit right normal (perpendicular to tangent on XZ plane) */
  rx: number;
  rz: number;
  /** Cumulative arc length in meters from start/finish line */
  dist: number;
}

export interface TrackCheckpoint {
  index: number;
  t: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  radius: number;
}

export interface TrackNitroPad {
  id: string;
  t: number;
  laneOffset: number;
  x: number;
  z: number;
  yaw: number;
}

export const KART_RACE_TOTAL_LAPS = 3;
export const KART_TRACK_ROAD_WIDTH = 16; // 16m wide city boulevard circuit
export const KART_TRACK_HALF_WIDTH = KART_TRACK_ROAD_WIDTH / 2;
export const KART_TRACK_CHECKPOINT_COUNT = 12;

/**
 * Control points for a sweeping, scenic closed city circuit (~1,150m per lap):
 * - Long start/finish main straight along +Z
 * - Fast sweeping Turn 1-2 waterfront bend
 * - Technical mid-city chicane
 * - Back straight with overtake width
 * - Stadium hairpin leading back onto the start/finish gantry
 */
export const KART_CIRCUIT_CONTROL_POINTS: readonly TrackPoint2D[] = [
  { x: 0, z: -70 },
  { x: 0, z: 55 },
  { x: 18, z: 120 },
  { x: 75, z: 148 },
  { x: 142, z: 132 },
  { x: 174, z: 76 },
  { x: 148, z: 18 },
  { x: 108, z: -12 },
  { x: 136, z: -72 },
  { x: 122, z: -135 },
  { x: 56, z: -158 },
  { x: -18, z: -142 },
  { x: -34, z: -108 },
] as const;

function catmullRom(p0: number, p1: number, p2: number, p3: number, u: number): number {
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * u +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * u3)
  );
}

export function evaluateCircuitPoint(tRaw: number): TrackPoint2D {
  const pts = KART_CIRCUIT_CONTROL_POINTS;
  const n = pts.length;
  const t = ((tRaw % 1) + 1) % 1;
  const scaled = t * n;
  const seg = Math.floor(scaled) % n;
  const u = scaled - Math.floor(scaled);

  const p0 = pts[(seg - 1 + n) % n];
  const p1 = pts[seg];
  const p2 = pts[(seg + 1) % n];
  const p3 = pts[(seg + 2) % n];

  return {
    x: catmullRom(p0.x, p1.x, p2.x, p3.x, u),
    z: catmullRom(p0.z, p1.z, p2.z, p3.z, u),
  };
}

const SAMPLE_COUNT = 360;

function buildTrackSamples(): { samples: TrackSample[]; totalLength: number } {
  const raw: { t: number; x: number; z: number }[] = [];
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const t = i / SAMPLE_COUNT;
    const pt = evaluateCircuitPoint(t);
    raw.push({ t, x: pt.x, z: pt.z });
  }

  let totalLength = 0;
  const samples: TrackSample[] = [];
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const prev = raw[(i - 1 + SAMPLE_COUNT) % SAMPLE_COUNT];
    const curr = raw[i];
    const next = raw[(i + 1) % SAMPLE_COUNT];
    if (i > 0) {
      totalLength += Math.hypot(curr.x - prev.x, curr.z - prev.z);
    }
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    // Right normal in XZ plane (clockwise right of forward tangent)
    const rx = -tz;
    const rz = tx;
    samples.push({
      t: curr.t,
      x: curr.x,
      z: curr.z,
      tx,
      tz,
      rx,
      rz,
      dist: totalLength,
    });
  }
  const last = raw[SAMPLE_COUNT - 1];
  const first = raw[0];
  totalLength += Math.hypot(first.x - last.x, first.z - last.z);

  return { samples, totalLength };
}

const BUILT_CIRCUIT = buildTrackSamples();

export const KART_TRACK_SAMPLES: readonly TrackSample[] = BUILT_CIRCUIT.samples;
export const KART_TRACK_LENGTH_METERS: number = BUILT_CIRCUIT.totalLength;

export function getTrackSampleAtT(tRaw: number): TrackSample {
  const t = ((tRaw % 1) + 1) % 1;
  const idx = Math.floor(t * KART_TRACK_SAMPLES.length) % KART_TRACK_SAMPLES.length;
  return KART_TRACK_SAMPLES[idx];
}

export function getInterpolatedTrackPose(tRaw: number): {
  x: number;
  z: number;
  tx: number;
  tz: number;
  rx: number;
  rz: number;
  yaw: number;
} {
  const t = ((tRaw % 1) + 1) % 1;
  const n = KART_TRACK_SAMPLES.length;
  const f = t * n;
  const i0 = Math.floor(f) % n;
  const i1 = (i0 + 1) % n;
  const alpha = f - Math.floor(f);
  const a = KART_TRACK_SAMPLES[i0];
  const b = KART_TRACK_SAMPLES[i1];
  const x = a.x + (b.x - a.x) * alpha;
  const z = a.z + (b.z - a.z) * alpha;
  const tx = a.tx + (b.tx - a.tx) * alpha;
  const tz = a.tz + (b.tz - a.tz) * alpha;
  const len = Math.hypot(tx, tz) || 1;
  const ntx = tx / len;
  const ntz = tz / len;
  return {
    x,
    z,
    tx: ntx,
    tz: ntz,
    rx: -ntz,
    rz: ntx,
    yaw: Math.atan2(ntx, ntz),
  };
}

/**
 * 12 ordered checkpoints spaced evenly along the closed circuit.
 * Checkpoint 0 sits on the Start/Finish gantry.
 */
export const KART_TRACK_CHECKPOINTS: readonly TrackCheckpoint[] = Array.from(
  { length: KART_TRACK_CHECKPOINT_COUNT },
  (_, index) => {
    const t = index / KART_TRACK_CHECKPOINT_COUNT;
    const pose = getInterpolatedTrackPose(t);
    return {
      index,
      t,
      x: pose.x,
      z: pose.z,
      tx: pose.tx,
      tz: pose.tz,
      radius: KART_TRACK_HALF_WIDTH + 6,
    };
  }
);

export interface TrackItemBoxSpot {
  id: string;
  t: number;
  laneOffset: number;
  x: number;
  z: number;
  yaw: number;
}

/**
 * 8 Nitro boost pickups placed along straights & corner exits.
 */
export const KART_TRACK_NITRO_PADS: readonly TrackNitroPad[] = [
  { t: 0.06, laneOffset: -2.4 },
  { t: 0.18, laneOffset: 2.2 },
  { t: 0.31, laneOffset: -1.8 },
  { t: 0.44, laneOffset: 2.5 },
  { t: 0.57, laneOffset: -2.2 },
  { t: 0.7, laneOffset: 0 },
  { t: 0.83, laneOffset: 2.4 },
  { t: 0.93, laneOffset: -2.0 },
].map((pad, idx) => {
  const pose = getInterpolatedTrackPose(pad.t);
  return {
    id: `nitro_${idx}`,
    t: pad.t,
    laneOffset: pad.laneOffset,
    x: pose.x + pose.rx * pad.laneOffset,
    z: pose.z + pose.rz * pad.laneOffset,
    yaw: pose.yaw,
  };
});

/**
 * 5 Mystery Item Box spots synchronized between Three.js arena & server race engine.
 */
export const KART_ITEM_BOX_SPOTS: readonly TrackItemBoxSpot[] = [
  { t: 0.14, laneOffset: 0 },
  { t: 0.36, laneOffset: -1.5 },
  { t: 0.58, laneOffset: 1.6 },
  { t: 0.78, laneOffset: -1.4 },
  { t: 0.92, laneOffset: 1.2 },
].map((box, idx) => {
  const pose = getInterpolatedTrackPose(box.t);
  return {
    id: `box_${idx}`,
    t: box.t,
    laneOffset: box.laneOffset,
    x: pose.x + pose.rx * box.laneOffset,
    z: pose.z + pose.rz * box.laneOffset,
    yaw: pose.yaw,
  };
});

/**
 * Nearest centerline projection on the closed circuit for wall constraints,
 * live rank ordering, and server checkpoint verification.
 */
export function projectPointOntoTrack(x: number, z: number): {
  sampleIndex: number;
  t: number;
  lateralOffset: number;
  distanceSq: number;
  sample: TrackSample;
} {
  let bestIdx = 0;
  let bestDistSq = Infinity;
  const n = KART_TRACK_SAMPLES.length;

  for (let i = 0; i < n; i++) {
    const s = KART_TRACK_SAMPLES[i];
    const dx = x - s.x;
    const dz = z - s.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }

  const sample = KART_TRACK_SAMPLES[bestIdx];
  const dx = x - sample.x;
  const dz = z - sample.z;
  const lateralOffset = dx * sample.rx + dz * sample.rz;

  return {
    sampleIndex: bestIdx,
    t: sample.t,
    lateralOffset,
    distanceSq: bestDistSq,
    sample,
  };
}

/**
 * Staggered F1/GT-style starting grid slots directly behind the start/finish gantry.
 */
export function getStartingGridSlotPose(slotIndex: number): {
  x: number;
  z: number;
  yaw: number;
} {
  const row = Math.floor(slotIndex / 2);
  const col = slotIndex % 2; // 0 = left, 1 = right
  const backMeters = 7 + row * 7.5;
  const tBack = ((1 - backMeters / KART_TRACK_LENGTH_METERS) % 1 + 1) % 1;
  const pose = getInterpolatedTrackPose(tBack);
  const laneOffset = col === 0 ? -3.1 : 3.1;
  return {
    x: pose.x + pose.rx * laneOffset,
    z: pose.z + pose.rz * laneOffset,
    yaw: pose.yaw,
  };
}

/** Bounding box of the circuit for minimap normalization */
export const KART_TRACK_BOUNDS = (() => {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of KART_TRACK_SAMPLES) {
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
    if (s.z < minZ) minZ = s.z;
    if (s.z > maxZ) maxZ = s.z;
  }
  const pad = 22;
  return {
    minX: minX - pad,
    maxX: maxX + pad,
    minZ: minZ - pad,
    maxZ: maxZ + pad,
    width: maxX - minX + pad * 2,
    height: maxZ - minZ + pad * 2,
  };
})();
