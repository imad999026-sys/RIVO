import {
  DEFAULT_FALLBACK_INNER_RATIO,
  type FrameCalibrationOverride,
  type FrameOpaqueBounds,
} from '../config/frameCalibration';

export interface FrameOverflowSides {
  top: number;
  right: number;
  bottom: number;
  left: number;
  max: number;
}

export const FULL_OPAQUE_BOUNDS: FrameOpaqueBounds = {
  minX: 0,
  maxX: 1,
  minY: 0,
  maxY: 1,
};

export interface FrameAutoFitResult {
  /** Transparent circular hole diameter divided by frame image width */
  innerRatio: number;
  /** Hole center horizontal offset from image center, normalized to image width (-0.25..0.25) */
  offsetX: number;
  /** Hole center vertical offset from image center, normalized to image height (-0.25..0.25) */
  offsetY: number;
  /** Normalized hole center X [0..1] in image space */
  holeCenterX: number;
  /** Normalized hole center Y [0..1] in image space */
  holeCenterY: number;
  /** Detected transparent hole diameter in analysis canvas pixels */
  holeDiameterPx: number;
  /** Analysis canvas width (<= 256px) */
  canvasWidth: number;
  /** Analysis canvas height (<= 256px) */
  canvasHeight: number;
  /** Original image natural width in px */
  naturalWidth: number;
  /** Original image natural height in px */
  naturalHeight: number;
  /** Image aspect ratio (height / width) */
  aspectRatio: number;
  /** Normalized opaque artwork bounding box [0..1] inside the frame image */
  opaqueBounds: FrameOpaqueBounds;
  /** Dominant opaque RGB color extracted from frame artwork */
  dominantRgb: [number, number, number];
  /** Complementary secondary RGB accent extracted from frame artwork */
  secondaryRgb: [number, number, number];
  /** True when the 72-ray detector succeeded; false when fallback was used */
  detected: boolean;
}

export interface CornerFitSafeBox {
  /** Minimum distance (px) from container/viewport left edge to the frame artwork's left edge (default 16) */
  minLeft?: number;
  /** Base horizontal padding (px) already present on the parent container's left side (default 16) */
  baseLeft?: number;
  /** Desired avatar overlap upward into the cover above the sheet (px, default 0) */
  desiredOverlapTop?: number;
  /** Maximum distance (px) the frame artwork's top edge may extend above the sheet without hitting the top bar or leaving the cover */
  maxArtAboveSheet?: number;
  /** Maximum total horizontal width (px) available for [leftOverflow + avatar + rightOverflow] */
  maxTotalWidth?: number;
  /** Maximum total vertical height (px) available for [topOverflow + avatar + bottomOverflow] */
  maxTotalHeight?: number;
  /** Minimum scale factor allowed in fit mode (default 0.55) */
  minScale?: number;
}

export interface CornerFitResult {
  /** Final scale applied to the avatar + frame group (1 when no downscaling needed) */
  scale: number;
  /** Effective avatar diameter after fit-mode scaling */
  effectiveAvatarSize: number;
  /** Final 4-sided overflow after fit-mode scaling */
  overflow: FrameOverflowSides;
  /** Extra inward horizontal shift (px) applied so artLeft >= minLeft */
  shiftLeft: number;
  /** Inward downward shift (px) applied when top overflow exceeds safe cover headroom */
  shiftTop: number;
  /** Final upward overlap of the avatar circle into the cover (px) */
  effectiveOverlapTop: number;
  /** Distance from avatar right edge to start of name block (scaledOverflow.right + 12) */
  nameOffsetLeft: number;
  /** True when inward shift was needed */
  shiftedInward: boolean;
  /** True when fit-mode downscaling was needed */
  scaledDown: boolean;
}

const fitCache = new Map<string, FrameAutoFitResult>();
const pendingMap = new Map<string, Promise<FrameAutoFitResult>>();

const RAY_COUNT = 72;
const ALPHA_HIT_THRESHOLD = 40;
const OPAQUE_BBOX_ALPHA_THRESHOLD = 24;
const MAX_CANVAS_SIDE = 256;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function extractDominantColors(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  fallbackPrimary: [number, number, number],
  fallbackSecondary: [number, number, number]
): { dominantRgb: [number, number, number]; secondaryRgb: [number, number, number] } {
  // Bucket opaque pixels into 24-step quantized RGB bins, favoring vivid saturated pixels
  const buckets = new Map<
    string,
    { weight: number; rSum: number; gSum: number; bSum: number; count: number; hueKey: number }
  >();
  const step = Math.max(1, Math.floor((width * height) / 14_000));

  for (let i = 0; i < data.length; i += 4 * step) {
    const a = data[i + 3];
    if (a < 130) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const delta = maxC - minC;
    const lum = (maxC + minC) / 2;

    // Skip near-black shadows & pure white specular highlights unless nothing else exists
    if (lum < 26 || lum > 246) continue;
    const sat = maxC === 0 ? 0 : delta / maxC;
    const weight = (0.25 + sat * 2.2) * (a / 255);

    const qr = Math.floor(r / 24);
    const qg = Math.floor(g / 24);
    const qb = Math.floor(b / 24);
    const key = `${qr}_${qg}_${qb}`;

    // Approximate hue bucket (0..11) to pick a distinct secondary color
    let hue = 0;
    if (delta > 12) {
      if (maxC === r) hue = ((g - b) / delta) % 6;
      else if (maxC === g) hue = (b - r) / delta + 2;
      else hue = (r - g) / delta + 4;
      if (hue < 0) hue += 6;
    }
    const hueKey = Math.floor((hue / 6) * 12) % 12;

    const existing = buckets.get(key);
    if (existing) {
      existing.weight += weight;
      existing.rSum += r;
      existing.gSum += g;
      existing.bSum += b;
      existing.count += 1;
    } else {
      buckets.set(key, { weight, rSum: r, gSum: g, bSum: b, count: 1, hueKey });
    }
  }

  const ranked = Array.from(buckets.values()).sort((a, b) => b.weight - a.weight);
  if (ranked.length === 0) {
    return { dominantRgb: fallbackPrimary, secondaryRgb: fallbackSecondary };
  }

  const primary = ranked[0];
  const dominantRgb: [number, number, number] = [
    Math.round(primary.rSum / primary.count),
    Math.round(primary.gSum / primary.count),
    Math.round(primary.bSum / primary.count),
  ];

  // Pick a second prominent bucket with a visually distinct hue for two-color auras
  let secondaryBucket = ranked.find((b) => {
    const dist = Math.min(
      Math.abs(b.hueKey - primary.hueKey),
      12 - Math.abs(b.hueKey - primary.hueKey)
    );
    return dist >= 2;
  });

  if (!secondaryBucket) {
    // Shift primary slightly brighter/warmer if frame is monochromatic
    const shifted: [number, number, number] = [
      clamp(Math.round(dominantRgb[0] * 0.78 + 68), 0, 255),
      clamp(Math.round(dominantRgb[1] * 0.78 + 58), 0, 255),
      clamp(Math.round(dominantRgb[2] * 0.78 + 76), 0, 255),
    ];
    return { dominantRgb, secondaryRgb: shifted };
  }

  const secondaryRgb: [number, number, number] = [
    Math.round(secondaryBucket.rSum / secondaryBucket.count),
    Math.round(secondaryBucket.gSum / secondaryBucket.count),
    Math.round(secondaryBucket.bSum / secondaryBucket.count),
  ];

  return { dominantRgb, secondaryRgb };
}

/**
 * If the geometric center (width/2, height/2) falls on opaque artwork (e.g., extreme tall
 * crown/ears or asymmetric wide art), locate the best interior transparent seed pixel first.
 */
function findTransparentHoleSeed(
  data: Uint8ClampedArray,
  width: number,
  height: number
): { cx: number; cy: number } {
  const defaultCx = width / 2;
  const defaultCy = height / 2;
  const centerIdx = (Math.floor(defaultCy) * width + Math.floor(defaultCx)) * 4 + 3;
  if (data[centerIdx] <= ALPHA_HIT_THRESHOLD) {
    return { cx: defaultCx, cy: defaultCy };
  }

  // Coarse grid scan in central [18%..82%] region for a transparent pixel closest to center
  let bestX = defaultCx;
  let bestY = defaultCy;
  let bestScore = Infinity;
  const step = Math.max(2, Math.floor(Math.min(width, height) / 32));
  const minX = Math.floor(width * 0.18);
  const maxX = Math.ceil(width * 0.82);
  const minY = Math.floor(height * 0.18);
  const maxY = Math.ceil(height * 0.82);

  for (let y = minY; y < maxY; y += step) {
    for (let x = minX; x < maxX; x += step) {
      if (data[(y * width + x) * 4 + 3] <= ALPHA_HIT_THRESHOLD) {
        const distSq = (x - defaultCx) ** 2 + (y - defaultCy) ** 2;
        if (distSq < bestScore) {
          bestScore = distSq;
          bestX = x;
          bestY = y;
        }
      }
    }
  }
  return { cx: bestX, cy: bestY };
}

/**
 * Casts 72 rays outward from the hole center until alpha > 40, computes median radius
 * and centroid of hit endpoints, moves center to centroid, and repeats once.
 */
export function detectCircularHoleTwoPass(
  data: Uint8ClampedArray,
  width: number,
  height: number
): {
  innerRatio: number;
  offsetX: number;
  offsetY: number;
  holeCenterX: number;
  holeCenterY: number;
  holeDiameterPx: number;
  detected: boolean;
} {
  const maxDist = Math.hypot(width, height) * 0.55;
  const seed = findTransparentHoleSeed(data, width, height);
  let cx = seed.cx;
  let cy = seed.cy;

  const sampleAlpha = (x: number, y: number): number => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= width || iy >= height) return 0;
    return data[(iy * width + ix) * 4 + 3];
  };

  let finalMedianRadius = 0;

  for (let pass = 0; pass < 2; pass += 1) {
    const hitsByRay: Array<{ dist: number; hx: number; hy: number; dx: number; dy: number } | null> =
      new Array(RAY_COUNT).fill(null);
    const hits: { dist: number; hx: number; hy: number }[] = [];

    for (let i = 0; i < RAY_COUNT; i += 1) {
      const angle = (i / RAY_COUNT) * Math.PI * 2;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);

      let hitDist = -1;
      for (let d = 1; d <= maxDist; d += 0.75) {
        const px = cx + dx * d;
        const py = cy + dy * d;
        if (px < 0 || py < 0 || px >= width || py >= height) {
          break;
        }
        if (sampleAlpha(px, py) > ALPHA_HIT_THRESHOLD) {
          hitDist = d;
          break;
        }
      }

      if (hitDist > 0) {
        const hit = {
          dist: hitDist,
          hx: cx + dx * hitDist,
          hy: cy + dy * hitDist,
          dx,
          dy,
        };
        hitsByRay[i] = hit;
        hits.push({ dist: hit.dist, hx: hit.hx, hy: hit.hy });
      }
    }

    // Need enough rays hitting opaque frame border to trust detection
    if (hits.length < 24) {
      return {
        innerRatio: DEFAULT_FALLBACK_INNER_RATIO,
        offsetX: 0,
        offsetY: 0,
        holeCenterX: 0.5,
        holeCenterY: 0.5,
        holeDiameterPx: Number((DEFAULT_FALLBACK_INNER_RATIO * width).toFixed(2)),
        detected: false,
      };
    }

    const medR = median(hits.map((h) => h.dist));
    finalMedianRadius = medR;

    // Refine hole center using opposite-ray chord bisectors:
    // For any interior point (cx, cy) inside a circle, every opposite ray pair (P_i, Q_i) along
    // unit direction u_i satisfies (holeCenter - midpoint_i) · u_i = 0, solving the exact center
    // in a single step even when tall ears/horns shift the hole far off the image center.
    const halfRays = RAY_COUNT / 2;
    const chords: Array<{ mx: number; my: number; ux: number; uy: number; len: number }> = [];
    for (let i = 0; i < halfRays; i += 1) {
      const a = hitsByRay[i];
      const b = hitsByRay[i + halfRays];
      if (!a || !b) continue;
      chords.push({
        mx: (a.hx + b.hx) / 2,
        my: (a.hy + b.hy) / 2,
        ux: a.dx,
        uy: a.dy,
        len: a.dist + b.dist,
      });
    }

    let refined = false;
    if (chords.length >= 12) {
      const medChordLen = median(chords.map((c) => c.len));
      const inlierChords = chords.filter(
        (c) => c.len <= medChordLen * 1.35 && c.len >= medChordLen * 0.65
      );
      const sourceChords = inlierChords.length >= 8 ? inlierChords : chords;

      let a11 = 0;
      let a12 = 0;
      let a22 = 0;
      let b1 = 0;
      let b2 = 0;
      for (const ch of sourceChords) {
        const proj = ch.mx * ch.ux + ch.my * ch.uy;
        a11 += ch.ux * ch.ux;
        a12 += ch.ux * ch.uy;
        a22 += ch.uy * ch.uy;
        b1 += proj * ch.ux;
        b2 += proj * ch.uy;
      }
      const det = a11 * a22 - a12 * a12;
      if (Math.abs(det) > 1e-4) {
        const nextCx = (a22 * b1 - a12 * b2) / det;
        const nextCy = (a11 * b2 - a12 * b1) / det;
        if (
          Number.isFinite(nextCx) &&
          Number.isFinite(nextCy) &&
          nextCx > 0 &&
          nextCx < width &&
          nextCy > 0 &&
          nextCy < height
        ) {
          cx = nextCx;
          cy = nextCy;
          refined = true;
        }
      }
    }

    if (!refined) {
      // Fallback: centroid of ray endpoints
      const inliers = hits.filter((h) => h.dist <= medR * 1.45 && h.dist >= medR * 0.55);
      const centroidSource = inliers.length >= 16 ? inliers : hits;
      let sumX = 0;
      let sumY = 0;
      for (const pt of centroidSource) {
        sumX += pt.hx;
        sumY += pt.hy;
      }
      cx = sumX / centroidSource.length;
      cy = sumY / centroidSource.length;
    }
  }

  const holeDiameterPx = 2 * finalMedianRadius;
  const rawInnerRatio = holeDiameterPx / width;
  if (!Number.isFinite(rawInnerRatio) || rawInnerRatio < 0.22 || rawInnerRatio > 0.92) {
    return {
      innerRatio: DEFAULT_FALLBACK_INNER_RATIO,
      offsetX: 0,
      offsetY: 0,
      holeCenterX: 0.5,
      holeCenterY: 0.5,
      holeDiameterPx: Number((DEFAULT_FALLBACK_INNER_RATIO * width).toFixed(2)),
      detected: false,
    };
  }

  const clampedInnerRatio = Number(clamp(rawInnerRatio, 0.25, 0.9).toFixed(4));
  const clampedOffsetX = Number(clamp((cx - width / 2) / width, -0.25, 0.25).toFixed(4));
  const clampedOffsetY = Number(clamp((cy - height / 2) / height, -0.25, 0.25).toFixed(4));

  return {
    innerRatio: clampedInnerRatio,
    offsetX: clampedOffsetX,
    offsetY: clampedOffsetY,
    holeCenterX: Number((0.5 + clampedOffsetX).toFixed(4)),
    holeCenterY: Number((0.5 + clampedOffsetY).toFixed(4)),
    holeDiameterPx: Number(holeDiameterPx.toFixed(2)),
    detected: true,
  };
}

/**
 * Scans the frame image alpha channel to find the tightest bounding box around
 * all opaque artwork pixels (alpha > 24), normalized to [0..1] in image space.
 */
export function detectOpaqueBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number
): FrameOpaqueBounds {
  if (width <= 0 || height <= 0) return FULL_OPAQUE_BOUNDS;
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x += 1) {
      if (data[(rowOffset + x) * 4 + 3] > OPAQUE_BBOX_ALPHA_THRESHOLD) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return FULL_OPAQUE_BOUNDS;
  }

  return {
    minX: Number(clamp(minX / width, 0, 1).toFixed(4)),
    maxX: Number(clamp((maxX + 1) / width, 0, 1).toFixed(4)),
    minY: Number(clamp(minY / height, 0, 1).toFixed(4)),
    maxY: Number(clamp((maxY + 1) / height, 0, 1).toFixed(4)),
  };
}

/**
 * Computes exact non-negative 4-sided overflow margins (top, right, bottom, left in px)
 * extending beyond the circular avatar box [0..avatarSizePx] using the frame image's
 * opaque bounding box and aligned hole center.
 */
export function computeFrameOverflowSides(params: {
  avatarSizePx: number;
  innerRatio: number;
  offsetX: number;
  offsetY: number;
  aspectRatio?: number;
  opaqueBounds?: FrameOpaqueBounds | null;
}): FrameOverflowSides {
  const { avatarSizePx, innerRatio, offsetX, offsetY } = params;
  if (!Number.isFinite(avatarSizePx) || avatarSizePx <= 0 || !Number.isFinite(innerRatio) || innerRatio <= 0) {
    return { top: 0, right: 0, bottom: 0, left: 0, max: 0 };
  }
  const aspectRatio = params.aspectRatio && params.aspectRatio > 0 ? params.aspectRatio : 1;
  const bounds = params.opaqueBounds || FULL_OPAQUE_BOUNDS;

  const frameW = avatarSizePx / innerRatio;
  const frameH = frameW * aspectRatio;
  const imgLeft = avatarSizePx / 2 - (0.5 + offsetX) * frameW;
  const imgTop = avatarSizePx / 2 - (0.5 + offsetY) * frameH;

  const artLeft = imgLeft + clamp(bounds.minX, 0, 1) * frameW;
  const artRight = imgLeft + clamp(bounds.maxX, 0, 1) * frameW;
  const artTop = imgTop + clamp(bounds.minY, 0, 1) * frameH;
  const artBottom = imgTop + clamp(bounds.maxY, 0, 1) * frameH;

  const top = Math.max(0, Math.ceil(-artTop));
  const right = Math.max(0, Math.ceil(artRight - avatarSizePx));
  const bottom = Math.max(0, Math.ceil(artBottom - avatarSizePx));
  const left = Math.max(0, Math.ceil(-artLeft));

  return {
    top,
    right,
    bottom,
    left,
    max: Math.max(top, right, bottom, left),
  };
}

/**
 * Corner Fit Engine: keeps the [avatar + frame] group inside a safe box (e.g. profile top-left corner).
 * 1) First moves the group inward (horizontal shiftLeft so artLeft >= minLeft, and reduces top cover
 *    overlap so the frame's top edge never enters the top bar or leaves the cover).
 * 2) If shifting inward is not enough (e.g. tall ears/horns exceeding cover headroom or wide wings
 *    exceeding horizontal budget at 360px), scales the whole group down cleanly (fit mode).
 */
export function computeCornerFitLayout(params: {
  avatarSizePx: number;
  innerRatio: number;
  offsetX: number;
  offsetY: number;
  aspectRatio?: number;
  opaqueBounds?: FrameOpaqueBounds | null;
  hasValidFrame: boolean;
  safeBox?: CornerFitSafeBox | null;
}): CornerFitResult {
  const {
    avatarSizePx,
    innerRatio,
    offsetX,
    offsetY,
    aspectRatio = 1,
    opaqueBounds,
    hasValidFrame,
    safeBox,
  } = params;

  const rawOverflow = hasValidFrame
    ? computeFrameOverflowSides({
        avatarSizePx,
        innerRatio,
        offsetX,
        offsetY,
        aspectRatio,
        opaqueBounds,
      })
    : { top: 0, right: 0, bottom: 0, left: 0, max: 0 };

  if (!safeBox) {
    return {
      scale: 1,
      effectiveAvatarSize: avatarSizePx,
      overflow: rawOverflow,
      shiftLeft: 0,
      shiftTop: 0,
      effectiveOverlapTop: 0,
      nameOffsetLeft: rawOverflow.right + 12,
      shiftedInward: false,
      scaledDown: false,
    };
  }

  const minLeft = safeBox.minLeft ?? 16;
  const baseLeft = safeBox.baseLeft ?? 16;
  const desiredOverlapTop = Math.max(0, safeBox.desiredOverlapTop ?? 0);
  const minScale = clamp(safeBox.minScale ?? 0.55, 0.35, 1);

  // Step 1: Inward horizontal shift so art's left edge is strictly >= minLeft (16px)
  const shiftLeft = Math.max(0, Math.ceil(minLeft - baseLeft));

  // Step 2: Check if fit-mode downscaling is required after inward shift
  const rawTotalWidth = rawOverflow.left + avatarSizePx + rawOverflow.right;
  const rawTotalHeight = rawOverflow.top + avatarSizePx + rawOverflow.bottom;

  let scale = 1;

  if (
    typeof safeBox.maxTotalWidth === 'number' &&
    safeBox.maxTotalWidth > 0 &&
    rawTotalWidth > safeBox.maxTotalWidth
  ) {
    scale = Math.min(scale, safeBox.maxTotalWidth / rawTotalWidth);
  }

  if (
    typeof safeBox.maxTotalHeight === 'number' &&
    safeBox.maxTotalHeight > 0 &&
    rawTotalHeight > safeBox.maxTotalHeight
  ) {
    scale = Math.min(scale, safeBox.maxTotalHeight / rawTotalHeight);
  }

  // If even after shifting all the way down (effectiveOverlapTop = 0), top overflow still
  // exceeds maxArtAboveSheet, scale the group down so the top edge stays inside the cover & below top bar.
  if (
    typeof safeBox.maxArtAboveSheet === 'number' &&
    safeBox.maxArtAboveSheet > 0 &&
    rawOverflow.top > safeBox.maxArtAboveSheet
  ) {
    scale = Math.min(scale, safeBox.maxArtAboveSheet / rawOverflow.top);
  }

  scale = Number(clamp(scale, minScale, 1).toFixed(4));
  const scaledDown = scale < 0.999;

  const effectiveAvatarSize = scaledDown
    ? Math.max(20, Math.floor(avatarSizePx * scale))
    : avatarSizePx;

  const scaledOverflow = hasValidFrame
    ? computeFrameOverflowSides({
        avatarSizePx: effectiveAvatarSize,
        innerRatio,
        offsetX,
        offsetY,
        aspectRatio,
        opaqueBounds,
      })
    : { top: 0, right: 0, bottom: 0, left: 0, max: 0 };

  // Re-evaluate vertical overlap into cover with the scaled overflow:
  // First clamp overlap inward so (effectiveOverlapTop + scaledOverflow.top) <= maxArtAboveSheet.
  const targetOverlap = Math.round(desiredOverlapTop * scale);
  let effectiveOverlapTop = targetOverlap;
  if (typeof safeBox.maxArtAboveSheet === 'number' && safeBox.maxArtAboveSheet >= 0) {
    const maxAllowedOverlap = Math.max(0, safeBox.maxArtAboveSheet - scaledOverflow.top);
    effectiveOverlapTop = Math.min(targetOverlap, maxAllowedOverlap);
  }

  const shiftTop = Math.max(0, desiredOverlapTop - effectiveOverlapTop);
  const shiftedInward = shiftLeft > 0 || shiftTop > 0;

  return {
    scale,
    effectiveAvatarSize,
    overflow: scaledOverflow,
    shiftLeft,
    shiftTop,
    effectiveOverlapTop,
    nameOffsetLeft: scaledOverflow.right + 12,
    shiftedInward,
    scaledDown,
  };
}

/**
 * Validates auto-detected hole geometry against sane physical limits and
 * (when available) the verified per-frame config fallback.
 * If detection looks wrong, returns false so the renderer falls back to the config fallback.
 */
export function isFrameDetectionPlausible(
  fit: FrameAutoFitResult | null | undefined,
  configFallback: FrameCalibrationOverride | null | undefined
): boolean {
  if (!fit || !fit.detected) return false;
  if (!Number.isFinite(fit.innerRatio) || fit.innerRatio < 0.25 || fit.innerRatio > 0.9) {
    return false;
  }
  if (
    !Number.isFinite(fit.offsetX) ||
    !Number.isFinite(fit.offsetY) ||
    Math.abs(fit.offsetX) > 0.25 ||
    Math.abs(fit.offsetY) > 0.25
  ) {
    return false;
  }
  if (configFallback) {
    if (Math.abs(fit.innerRatio - configFallback.innerRatio) > 0.08) return false;
    if (Math.abs(fit.offsetX - configFallback.offsetX) > 0.06) return false;
    if (Math.abs(fit.offsetY - configFallback.offsetY) > 0.06) return false;
  }
  return true;
}

export function getCachedFrameAutoFit(cacheKey: string): FrameAutoFitResult | null {
  return fitCache.get(cacheKey) || null;
}

export function analyzeFrameImage(
  cacheKey: string,
  imageUrl: string,
  fallbackRgb: [number, number, number] = [245, 196, 81],
  fallbackSecondaryRgb: [number, number, number] = [168, 85, 247]
): Promise<FrameAutoFitResult> {
  const cached = fitCache.get(cacheKey);
  if (cached) return Promise.resolve(cached);

  const existingPromise = pendingMap.get(cacheKey);
  if (existingPromise) return existingPromise;

  const fallbackResult: FrameAutoFitResult = {
    innerRatio: DEFAULT_FALLBACK_INNER_RATIO,
    offsetX: 0,
    offsetY: 0,
    holeCenterX: 0.5,
    holeCenterY: 0.5,
    holeDiameterPx: Number((DEFAULT_FALLBACK_INNER_RATIO * MAX_CANVAS_SIDE).toFixed(2)),
    canvasWidth: MAX_CANVAS_SIDE,
    canvasHeight: MAX_CANVAS_SIDE,
    naturalWidth: MAX_CANVAS_SIDE,
    naturalHeight: MAX_CANVAS_SIDE,
    aspectRatio: 1,
    opaqueBounds: FULL_OPAQUE_BOUNDS,
    dominantRgb: fallbackRgb,
    secondaryRgb: fallbackSecondaryRgb,
    detected: false,
  };

  if (typeof window === 'undefined' || typeof document === 'undefined' || !imageUrl) {
    return Promise.resolve(fallbackResult);
  }

  const promise = new Promise<FrameAutoFitResult>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';

    img.onload = () => {
      try {
        const natW = img.naturalWidth || 256;
        const natH = img.naturalHeight || 256;
        const scale = Math.min(1, MAX_CANVAS_SIDE / Math.max(natW, natH));
        const cw = Math.max(16, Math.round(natW * scale));
        const ch = Math.max(16, Math.round(natH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          fitCache.set(cacheKey, fallbackResult);
          resolve(fallbackResult);
          return;
        }

        ctx.clearRect(0, 0, cw, ch);
        ctx.drawImage(img, 0, 0, cw, ch);
        const imgData = ctx.getImageData(0, 0, cw, ch);

        const hole = detectCircularHoleTwoPass(imgData.data, cw, ch);
        const opaqueBounds = detectOpaqueBounds(imgData.data, cw, ch);
        const colors = extractDominantColors(
          imgData.data,
          cw,
          ch,
          fallbackRgb,
          fallbackSecondaryRgb
        );

        const result: FrameAutoFitResult = {
          innerRatio: hole.innerRatio,
          offsetX: hole.offsetX,
          offsetY: hole.offsetY,
          holeCenterX: hole.holeCenterX,
          holeCenterY: hole.holeCenterY,
          holeDiameterPx: hole.holeDiameterPx,
          canvasWidth: cw,
          canvasHeight: ch,
          naturalWidth: natW,
          naturalHeight: natH,
          aspectRatio: natW > 0 ? natH / natW : 1,
          opaqueBounds,
          dominantRgb: colors.dominantRgb,
          secondaryRgb: colors.secondaryRgb,
          detected: hole.detected,
        };
        fitCache.set(cacheKey, result);
        resolve(result);
      } catch {
        fitCache.set(cacheKey, fallbackResult);
        resolve(fallbackResult);
      } finally {
        pendingMap.delete(cacheKey);
      }
    };

    img.onerror = () => {
      fitCache.set(cacheKey, fallbackResult);
      pendingMap.delete(cacheKey);
      resolve(fallbackResult);
    };

    img.src = imageUrl;
  });

  pendingMap.set(cacheKey, promise);
  return promise;
}
