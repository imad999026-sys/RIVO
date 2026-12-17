/**
 * RIVO Frame Catalog & Calibration Config (Single Source of Truth)
 *
 * - Lists every official VIP and Shop profile frame with image path, animation flag,
 *   and default VIP effect tier (1..15) when animated.
 * - Optional manual calibration overrides `{ id, innerRatio, offsetX, offsetY }`
 *   override the automatic 72-ray hole detector when specified.
 * - Developer live overrides (Settings > Developer > Frame calibration) are stored
 *   locally in localStorage so you can tune any frame in real time and copy the config.
 */

export type FrameEffectTier = 0 | 1 | 2 | 3 | 4;

export interface FrameOpaqueBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface FrameCalibrationOverride {
  id: string;
  innerRatio: number;
  offsetX: number;
  offsetY: number;
  /** Optional normalized opaque artwork bounding box [0..1] measured from transparent PNG */
  opaqueBounds?: FrameOpaqueBounds;
}

export interface FrameRegistryEntry {
  id: string;
  name: string;
  imageUrl: string;
  category: 'VIP' | 'ANIMATED_SHOP' | 'STATIC_SHOP';
  animated: boolean;
  /** Default VIP level (1–15) used to determine effect tier when user vipLevel is not provided */
  defaultVipTierLevel: number;
  fallbackRgb: [number, number, number];
  fallbackSecondaryRgb: [number, number, number];
}

export const DEFAULT_FALLBACK_INNER_RATIO = 0.62;
export const HOLE_OVERLAP_FACTOR = 0.98;
/** 2% avatar diameter overlap behind the frame hole rim so anti-aliased edges never show a gap */
export const HOLE_OVERLAP_SCALE = 1.02;

export interface FrameManualOverride {
  innerRatio: number;
  offsetX: number;
  offsetY: number;
  opaqueBounds?: FrameOpaqueBounds;
}

export const FRAME_REGISTRY: FrameRegistryEntry[] = [
  // VIP Exclusive Frames
  {
    id: 'vip_royal_lion_crown',
    name: 'Imperial VIP Lion Crown',
    imageUrl: '/assets/frames/vip_royal_lion_crown.png',
    category: 'VIP',
    animated: true,
    defaultVipTierLevel: 15,
    fallbackRgb: [245, 196, 81],
    fallbackSecondaryRgb: [168, 85, 247],
  },
  {
    id: 'vip_gold_laurel',
    name: 'VIP Sovereign Laurel',
    imageUrl: '/assets/frames/vip_gold_laurel.png',
    category: 'VIP',
    animated: true,
    defaultVipTierLevel: 6,
    fallbackRgb: [251, 191, 36],
    fallbackSecondaryRgb: [192, 132, 252],
  },
  // Animated Shop Frames (11 official frames)
  {
    id: 'frame_ocean_wave',
    name: 'Ocean Wave Crest',
    imageUrl: '/assets/frames/frame_ocean_wave.png',
    category: 'ANIMATED_SHOP',
    animated: true,
    defaultVipTierLevel: 2,
    fallbackRgb: [56, 182, 255],
    fallbackSecondaryRgb: [245, 196, 81],
  },
  {
    id: 'frame_tropical_sunset',
    name: 'Tropical Sunset Halo',
    imageUrl: '/assets/frames/frame_tropical_sunset.png',
    category: 'ANIMATED_SHOP',
    animated: true,
    defaultVipTierLevel: 3,
    fallbackRgb: [245, 158, 11],
    fallbackSecondaryRgb: [244, 63, 94],
  },
  {
    id: 'frame_frost_crystal',
    name: 'Glacial Frost Crystal',
    imageUrl: '/assets/frames/frame_frost_crystal.png',
    category: 'ANIMATED_SHOP',
    animated: true,
    defaultVipTierLevel: 4,
    fallbackRgb: [96, 165, 250],
    fallbackSecondaryRgb: [224, 242, 254],
  },
  {
    id: 'frame_pink_heart_rose',
    name: 'Velvet Rose Hearts',
    imageUrl: '/assets/frames/frame_pink_heart_rose.png',
    category: 'ANIMATED_SHOP',
    animated: true,
    defaultVipTierLevel: 6,
    fallbackRgb: [236, 72, 153],
    fallbackSecondaryRgb: [251, 113, 133],
  },
  {
    id: 'frame_neon_headphone',
    name: 'Neon Pulse DJ',
    imageUrl: '/assets/frames/frame_neon_headphone.png',
    category: 'ANIMATED_SHOP',
    animated: true,
    defaultVipTierLevel: 7,
    fallbackRgb: [168, 85, 247],
    fallbackSecondaryRgb: [56, 189, 248],
  },
  {
    id: 'frame_crescent_starlight',
    name: 'Crescent Starlight',
    imageUrl: '/assets/frames/frame_crescent_starlight.png',
    category: 'ANIMATED_SHOP',
    animated: true,
    defaultVipTierLevel: 8,
    fallbackRgb: [56, 189, 248],
    fallbackSecondaryRgb: [250, 204, 21],
  },
  {
    id: 'frame_butterfly_crystal',
    name: 'Amethyst Butterfly',
    imageUrl: '/assets/frames/frame_butterfly_crystal.png',
    category: 'ANIMATED_SHOP',
    animated: true,
    defaultVipTierLevel: 10,
    fallbackRgb: [192, 132, 252],
    fallbackSecondaryRgb: [244, 114, 182],
  },
  {
    id: 'frame_silver_angel_wings',
    name: 'Silver Angel Wings',
    imageUrl: '/assets/frames/frame_silver_angel_wings.png',
    category: 'ANIMATED_SHOP',
    animated: true,
    defaultVipTierLevel: 11,
    fallbackRgb: [147, 197, 253],
    fallbackSecondaryRgb: [226, 232, 240],
  },
  {
    id: 'frame_ice_dragon',
    name: 'Frost Dragon Coil',
    imageUrl: '/assets/frames/frame_ice_dragon.png',
    category: 'ANIMATED_SHOP',
    animated: true,
    defaultVipTierLevel: 12,
    fallbackRgb: [56, 182, 255],
    fallbackSecondaryRgb: [129, 140, 248],
  },
  {
    id: 'frame_phoenix_flame',
    name: 'Solar Phoenix Flame',
    imageUrl: '/assets/frames/frame_phoenix_flame.png',
    category: 'ANIMATED_SHOP',
    animated: true,
    defaultVipTierLevel: 14,
    fallbackRgb: [249, 115, 22],
    fallbackSecondaryRgb: [244, 63, 94],
  },
  {
    id: 'frame_royal_lion',
    name: 'RIVO Crowned Lions',
    imageUrl: '/assets/frames/frame_royal_lion.png',
    category: 'ANIMATED_SHOP',
    animated: true,
    defaultVipTierLevel: 15,
    fallbackRgb: [245, 196, 81],
    fallbackSecondaryRgb: [239, 68, 68],
  },
];

export const FRAME_REGISTRY_BY_ID: Record<string, FrameRegistryEntry> = Object.fromEntries(
  FRAME_REGISTRY.map((f) => [f.id, f])
);

/**
 * Per-frame verified calibration overrides (fallback when runtime hole detection fails).
 * Measured from the official transparent frame PNGs in /public/assets/frames/.
 */
export const FRAME_CALIBRATION_OVERRIDES: Record<string, FrameCalibrationOverride> = {
  vip_royal_lion_crown: {
    id: 'vip_royal_lion_crown',
    innerRatio: 0.4707,
    offsetX: 0.0005,
    offsetY: -0.0033,
    opaqueBounds: { minX: 0.06, maxX: 0.95, minY: 0.11, maxY: 0.99 },
  },
  vip_gold_laurel: {
    id: 'vip_gold_laurel',
    innerRatio: 0.6143,
    offsetX: -0.001,
    offsetY: -0.0019,
    opaqueBounds: { minX: 0.01, maxX: 0.98, minY: 0.02, maxY: 0.94 },
  },
  frame_ocean_wave: {
    id: 'frame_ocean_wave',
    innerRatio: 0.5381,
    offsetX: 0.0042,
    offsetY: -0.0082,
    opaqueBounds: { minX: 0.02, maxX: 0.87, minY: 0.19, maxY: 0.94 },
  },
  frame_tropical_sunset: {
    id: 'frame_tropical_sunset',
    innerRatio: 0.5645,
    offsetX: 0.0057,
    offsetY: -0.0093,
    opaqueBounds: { minX: 0.02, maxX: 0.97, minY: 0.18, maxY: 0.96 },
  },
  frame_frost_crystal: {
    id: 'frame_frost_crystal',
    innerRatio: 0.6172,
    offsetX: -0.0013,
    offsetY: -0.0025,
    opaqueBounds: { minX: 0.01, maxX: 0.97, minY: 0.03, maxY: 0.95 },
  },
  frame_pink_heart_rose: {
    id: 'frame_pink_heart_rose',
    innerRatio: 0.6582,
    offsetX: 0,
    offsetY: -0.0013,
    opaqueBounds: { minX: 0.02, maxX: 0.98, minY: 0.03, maxY: 0.96 },
  },
  frame_neon_headphone: {
    id: 'frame_neon_headphone',
    innerRatio: 0.5352,
    offsetX: 0.0007,
    offsetY: -0.0093,
    opaqueBounds: { minX: 0.07, maxX: 0.94, minY: 0.18, maxY: 0.99 },
  },
  frame_crescent_starlight: {
    id: 'frame_crescent_starlight',
    innerRatio: 0.5557,
    offsetX: 0.0049,
    offsetY: -0.0001,
    opaqueBounds: { minX: 0.01, maxX: 0.88, minY: 0.14, maxY: 0.95 },
  },
  frame_butterfly_crystal: {
    id: 'frame_butterfly_crystal',
    innerRatio: 0.5645,
    offsetX: -0.0027,
    offsetY: -0.0058,
    opaqueBounds: { minX: 0.02, maxX: 0.98, minY: 0.14, maxY: 0.99 },
  },
  frame_silver_angel_wings: {
    id: 'frame_silver_angel_wings',
    innerRatio: 0.6406,
    offsetX: 0.0001,
    offsetY: -0.0001,
    opaqueBounds: { minX: 0.02, maxX: 0.98, minY: 0.14, maxY: 0.99 },
  },
  frame_ice_dragon: {
    id: 'frame_ice_dragon',
    innerRatio: 0.5938,
    offsetX: -0.0003,
    offsetY: 0.0002,
    opaqueBounds: { minX: 0.04, maxX: 0.91, minY: 0.02, maxY: 0.92 },
  },
  frame_phoenix_flame: {
    id: 'frame_phoenix_flame',
    innerRatio: 0.5469,
    offsetX: -0.0015,
    offsetY: 0.0039,
    opaqueBounds: { minX: 0.02, maxX: 0.98, minY: 0.1, maxY: 0.95 },
  },
  frame_royal_lion: {
    id: 'frame_royal_lion',
    innerRatio: 0.5879,
    offsetX: -0.0015,
    offsetY: -0.0039,
    opaqueBounds: { minX: 0.05, maxX: 0.95, minY: 0.01, maxY: 0.92 },
  },
};

/**
 * Maps any VIP level (1–15) to one of the 4 animated effect tiers:
 * - 0: Static (no animation)
 * - 1: VIP 1–4  (breathing glow + 4s masked sheen)
 * - 2: VIP 5–9  (+ rotating shimmer ring + 4 orbiting sparkles)
 * - 3: VIP 10–12 (+ rising golden/tinted particles + breathing colored aura)
 * - 4: VIP 13–15 (+ rotating light rays, two-color aura, crown twinkle, 1->1.03 breathe, rim flare)
 */
export function vipLevelToEffectTier(level: number): FrameEffectTier {
  if (!Number.isFinite(level) || level <= 0) return 0;
  if (level >= 13) return 4;
  if (level >= 10) return 3;
  if (level >= 5) return 2;
  return 1;
}

export interface ResolvedFrameDescriptor {
  id: string;
  name: string;
  imageUrl: string;
  isVipFrame: boolean;
  animated: boolean;
  effectTier: FrameEffectTier;
  fallbackRgb: [number, number, number];
  fallbackSecondaryRgb: [number, number, number];
}

export type FramePropInput =
  | string
  | null
  | undefined
  | {
      id?: string;
      imageUrl?: string;
      name?: string;
      animated?: boolean;
      tier?: 'VIP' | 'SHOP' | string;
      vipLevel?: number;
      minVipLevel?: number;
    };

/**
 * Resolves any frame prop (frame ID string, direct image URL, or frame object)
 * into a unified frame descriptor with exact artwork URL and effect tier.
 */
export function resolveFrameDescriptor(
  frame: FramePropInput,
  userVipLevel?: number
): ResolvedFrameDescriptor | null {
  if (!frame) return null;

  if (typeof frame === 'string') {
    const trimmed = frame.trim();
    if (!trimmed || trimmed === 'default' || trimmed === 'none') return null;

    const direct = FRAME_REGISTRY_BY_ID[trimmed];
    if (direct) {
      const isVip = direct.category === 'VIP';
      const tierLevel = isVip
        ? typeof userVipLevel === 'number' && userVipLevel > 0
          ? userVipLevel
          : direct.defaultVipTierLevel
        : direct.animated
          ? direct.defaultVipTierLevel
          : 0;
      return {
        id: direct.id,
        name: direct.name,
        imageUrl: direct.imageUrl,
        isVipFrame: isVip,
        animated: isVip || direct.animated,
        effectTier: isVip || direct.animated ? vipLevelToEffectTier(tierLevel) : 0,
        fallbackRgb: direct.fallbackRgb,
        fallbackSecondaryRgb: direct.fallbackSecondaryRgb,
      };
    }

    // Legacy / tier-specific VIP frames: vip_frame_1 .. vip_frame_15
    const vipMatch = /^vip_frame_(\d+)$/i.exec(trimmed);
    if (vipMatch) {
      const lvl = Math.max(1, Math.min(15, Number(vipMatch[1]) || 1));
      const base = lvl >= 10 ? FRAME_REGISTRY_BY_ID.vip_royal_lion_crown : FRAME_REGISTRY_BY_ID.vip_gold_laurel;
      return {
        id: trimmed,
        name: `VIP ${lvl} Frame`,
        imageUrl: base.imageUrl,
        isVipFrame: true,
        animated: true,
        effectTier: vipLevelToEffectTier(lvl),
        fallbackRgb: base.fallbackRgb,
        fallbackSecondaryRgb: base.fallbackSecondaryRgb,
      };
    }

    // Direct URL passed as frame string
    if (trimmed.startsWith('/') || trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('data:')) {
      return {
        id: trimmed,
        name: 'Custom Frame',
        imageUrl: trimmed,
        isVipFrame: false,
        animated: false,
        effectTier: 0,
        fallbackRgb: [245, 196, 81],
        fallbackSecondaryRgb: [56, 182, 255],
      };
    }

    return null;
  }

  // Object form
  const id = String(frame.id || '').trim();
  const registryMatch = id ? FRAME_REGISTRY_BY_ID[id] : undefined;
  const imageUrl = String(frame.imageUrl || registryMatch?.imageUrl || '').trim();
  if (!imageUrl) return null;

  const isVip =
    frame.tier === 'VIP' ||
    registryMatch?.category === 'VIP' ||
    id.startsWith('vip_') ||
    id.startsWith('frame_vip_');

  const isAnimated =
    typeof frame.animated === 'boolean'
      ? frame.animated
      : isVip || Boolean(registryMatch?.animated);

  const tierLevel = isVip
    ? frame.vipLevel ||
      (typeof userVipLevel === 'number' && userVipLevel > 0 ? userVipLevel : 0) ||
      frame.minVipLevel ||
      registryMatch?.defaultVipTierLevel ||
      1
    : isAnimated
      ? frame.vipLevel || registryMatch?.defaultVipTierLevel || 4
      : 0;

  return {
    id: id || imageUrl,
    name: frame.name || registryMatch?.name || id || 'Frame',
    imageUrl,
    isVipFrame: isVip,
    animated: isAnimated,
    effectTier: isAnimated ? vipLevelToEffectTier(tierLevel) : 0,
    fallbackRgb: registryMatch?.fallbackRgb || [245, 196, 81],
    fallbackSecondaryRgb: registryMatch?.fallbackSecondaryRgb || [168, 85, 247],
  };
}

// ============================================================================
// LIVE DEVELOPER CALIBRATION OVERRIDES (localStorage-backed + reactive)
// ============================================================================
const DEV_OVERRIDES_KEY = 'rivo_dev_frame_calibration_v1';
const calibrationListeners = new Set<() => void>();
let cachedDevOverrides: Record<string, FrameCalibrationOverride> | null = null;

function readDevOverrides(): Record<string, FrameCalibrationOverride> {
  if (cachedDevOverrides) return cachedDevOverrides;
  try {
    if (typeof window === 'undefined') return {};
    const raw = window.localStorage.getItem(DEV_OVERRIDES_KEY);
    if (!raw) {
      cachedDevOverrides = {};
      return cachedDevOverrides;
    }
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      cachedDevOverrides = parsed;
      return cachedDevOverrides!;
    }
  } catch {
    // ignore storage errors
  }
  cachedDevOverrides = {};
  return cachedDevOverrides;
}

function notifyCalibrationListeners() {
  for (const fn of calibrationListeners) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
}

export function subscribeFrameCalibration(listener: () => void): () => void {
  calibrationListeners.add(listener);
  return () => {
    calibrationListeners.delete(listener);
  };
}

/**
 * Explicit per-frame manual overrides `{ innerRatio, offsetX, offsetY }`.
 * Any entry defined here ALWAYS WINS over runtime 72-ray canvas detection.
 */
export const FRAME_MANUAL_OVERRIDES: Record<string, FrameManualOverride> = {};

/** Returns an explicit manual config override if defined for this frame ID (wins over detection). */
export function getManualFrameOverride(frameId: string): FrameCalibrationOverride | null {
  const direct = FRAME_MANUAL_OVERRIDES[frameId];
  if (direct) {
    return { id: frameId, ...direct };
  }
  const vipMatch = /^vip_frame_(\d+)$/i.exec(frameId);
  if (vipMatch) {
    const lvl = Math.max(1, Math.min(15, Number(vipMatch[1]) || 1));
    const baseKey = lvl >= 10 ? 'vip_royal_lion_crown' : 'vip_gold_laurel';
    const base = FRAME_MANUAL_OVERRIDES[baseKey];
    if (base) return { id: frameId, ...base };
  }
  return null;
}

/** Returns ONLY a live Developer slider override if the user tuned this frame locally. */
export function getDevFrameOverride(frameId: string): FrameCalibrationOverride | null {
  return readDevOverrides()[frameId] || null;
}

/** Returns static config fallback override for a frame ID (including vip_frame_N aliases). */
export function getConfigFallbackFrameOverride(frameId: string): FrameCalibrationOverride | null {
  if (FRAME_CALIBRATION_OVERRIDES[frameId]) {
    return FRAME_CALIBRATION_OVERRIDES[frameId];
  }
  const vipMatch = /^vip_frame_(\d+)$/i.exec(frameId);
  if (vipMatch) {
    const lvl = Math.max(1, Math.min(15, Number(vipMatch[1]) || 1));
    const baseKey = lvl >= 10 ? 'vip_royal_lion_crown' : 'vip_gold_laurel';
    const base = FRAME_CALIBRATION_OVERRIDES[baseKey];
    if (base) return { ...base, id: frameId };
  }
  return null;
}

export function getEffectiveFrameOverride(frameId: string): FrameCalibrationOverride | null {
  const dev = readDevOverrides()[frameId];
  if (dev) return dev;
  const manual = getManualFrameOverride(frameId);
  if (manual) return manual;
  return getConfigFallbackFrameOverride(frameId);
}

export function getAllEffectiveFrameOverrides(): Record<string, FrameCalibrationOverride> {
  const manualEntries: Record<string, FrameCalibrationOverride> = {};
  for (const [id, entry] of Object.entries(FRAME_MANUAL_OVERRIDES)) {
    manualEntries[id] = { id, ...entry };
  }
  return {
    ...FRAME_CALIBRATION_OVERRIDES,
    ...manualEntries,
    ...readDevOverrides(),
  };
}

export function setDevFrameCalibrationOverride(override: FrameCalibrationOverride): void {
  const current = { ...readDevOverrides(), [override.id]: override };
  cachedDevOverrides = current;
  try {
    window.localStorage.setItem(DEV_OVERRIDES_KEY, JSON.stringify(current));
  } catch {
    // ignore
  }
  notifyCalibrationListeners();
}

export function clearDevFrameCalibrationOverride(frameId?: string): void {
  if (!frameId) {
    cachedDevOverrides = {};
  } else {
    const next = { ...readDevOverrides() };
    delete next[frameId];
    cachedDevOverrides = next;
  }
  try {
    window.localStorage.setItem(DEV_OVERRIDES_KEY, JSON.stringify(cachedDevOverrides));
  } catch {
    // ignore
  }
  notifyCalibrationListeners();
}
