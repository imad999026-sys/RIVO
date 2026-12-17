/**
 * RIVO Central Relationship Tag & CP Heart Asset Mapping (`tagAssets`)
 *
 * Single source of truth mapping every relationship tag ID (`buddy`, `master`,
 * `healer`, `friend`, `bro`, `bestie`, `sis`, `confident` and optional `*_seat`
 * variants) and CP heart (`heart_1` .. `heart_10`) to its public path under
 * `/assets/tags` or `/assets/cp`.
 *
 * - Found assets are mapped directly to their compressed transparent `/assets/...` path.
 * - Missing assets are mapped to `null` so components immediately render a frosted
 *   glass placeholder displaying the tag name (never a code-drawn star or broken image).
 * - Whenever a `*_seat` variant is present, seat links use it directly.
 * - Whenever only a normal tag image is present, seat links automatically crop its
 *   bottom pedestal region via `cropPedestalFromTagImage()`.
 */

export type CanonicalRelationshipTagId =
  | 'buddy'
  | 'master'
  | 'healer'
  | 'friend'
  | 'bro'
  | 'bestie'
  | 'sis'
  | 'confident';

export const CANONICAL_TAG_IDS: readonly CanonicalRelationshipTagId[] = [
  'buddy',
  'master',
  'healer',
  'friend',
  'bro',
  'bestie',
  'sis',
  'confident',
] as const;

/**
 * Unified `{ id -> path | null }` mapping for all relationship tags, optional
 * `*_seat` variants, and CP hearts (`heart_1`..`heart_10`).
 */
export const tagAssets: Record<string, string | null> = {
  // Relationship tags (3D transparent images extracted into /public/assets/tags/{id}.webp)
  buddy: '/assets/tags/buddy.webp',
  buddy_seat: null,
  master: '/assets/tags/master.webp',
  master_seat: null,
  healer: '/assets/tags/healer.webp',
  healer_seat: null,
  friend: '/assets/tags/friend.webp',
  friend_seat: null,
  bro: '/assets/tags/bro.webp',
  bro_seat: null,
  bestie: '/assets/tags/bestie.webp',
  bestie_seat: null,
  sis: '/assets/tags/sis.webp',
  sis_seat: null,
  confident: '/assets/tags/confident.webp',
  confident_seat: null,

  // Legacy/canonical aliases
  siblings: '/assets/tags/sis.webp',
  siblings_seat: null,
  confidant: '/assets/tags/confident.webp',
  confidant_seat: null,

  // CP Hearts Lv.1 - Lv.10 (extracted from uploaded 3D assets in public/assets/aistudio/)
  heart_1: '/assets/cp/heart_1.webp',
  heart_2: '/assets/cp/heart_2.webp',
  heart_3: '/assets/cp/heart_3.webp',
  heart_4: '/assets/cp/heart_4.webp',
  heart_5: '/assets/cp/heart_5.webp',
  heart_6: '/assets/cp/heart_6.webp',
  heart_7: '/assets/cp/heart_7.webp',
  heart_8: '/assets/cp/heart_8.webp',
  heart_9: '/assets/cp/heart_9.webp',
  heart_10: '/assets/cp/heart_10.webp',
};

export const TAG_ASSET_INVENTORY = {
  found: Object.entries(tagAssets)
    .filter(([k, v]) => v !== null && k !== 'siblings' && k !== 'siblings_seat' && k !== 'confidant' && k !== 'confidant_seat')
    .map(([k, v]) => ({ id: k, path: v as string })),
  missing: CANONICAL_TAG_IDS.filter((id) => !tagAssets[id] && !tagAssets[`${id}_seat`]),
} as const;

export function normalizeTagAssetId(rawTagId?: string | null): CanonicalRelationshipTagId {
  const raw = String(rawTagId || '')
    .trim()
    .toLowerCase()
    .replace(/^gift_rel_/, '')
    .replace(/_seat$/, '');
  if (raw === 'siblings' || raw === 'sis') return 'sis';
  if (raw === 'confidant' || raw === 'confident') return 'confident';
  if ((CANONICAL_TAG_IDS as readonly string[]).includes(raw)) {
    return raw as CanonicalRelationshipTagId;
  }
  return 'friend';
}

export interface ResolvedTagAsset {
  id: CanonicalRelationshipTagId;
  src: string | null;
  expectedPath: string;
  isSeatVariant: boolean;
  needsPedestalCrop: boolean;
}

/**
 * Resolves the best available asset for a relationship tag.
 * - For `variant === 'seat'`: prefers `{id}_seat` if mapped; otherwise uses `{id}`
 *   with `needsPedestalCrop: true` so any decorative pedestal is cropped away.
 * - If missing (`null`), returns `src: null` so callers draw the glowing code icon
 *   without triggering broken images or 404 errors.
 */
export function resolveTagAsset(
  rawTagId?: string | null,
  variant: 'default' | 'seat' = 'default'
): ResolvedTagAsset {
  const id = normalizeTagAssetId(rawTagId);
  const seatSrc = tagAssets[`${id}_seat`] || null;
  const normalSrc = tagAssets[id] || null;

  if (variant === 'seat') {
    if (seatSrc) {
      return {
        id,
        src: seatSrc,
        expectedPath: `/assets/tags/${id}_seat.webp`,
        isSeatVariant: true,
        needsPedestalCrop: false,
      };
    }
    if (normalSrc) {
      return {
        id,
        src: normalSrc,
        expectedPath: `/assets/tags/${id}.webp`,
        isSeatVariant: false,
        needsPedestalCrop: true,
      };
    }
    return {
      id,
      src: null,
      expectedPath: `/assets/tags/${id}.webp`,
      isSeatVariant: false,
      needsPedestalCrop: false,
    };
  }

  return {
    id,
    src: normalSrc || seatSrc,
    expectedPath: `/assets/tags/${id}.webp`,
    isSeatVariant: !normalSrc && Boolean(seatSrc),
    needsPedestalCrop: false,
  };
}

export function resolveCpHeartAsset(cpLevel: number = 1): {
  id: string;
  src: string | null;
  expectedPath: string;
} {
  const clamped = Math.max(1, Math.min(10, Math.round(Number(cpLevel) || 1)));
  const id = `heart_${clamped}`;
  return {
    id,
    src: tagAssets[id] || null,
    expectedPath: `/assets/cp/${id}.webp`,
  };
}

/**
 * Client-side cached pedestal cropper for non-`_seat` 3D tag images:
 * trims transparent borders (alpha > 20) and removes the bottom pedestal zone
 * (lower 22% of the opaque bounding box) so only the floating 3D emblem appears
 * on voice-room seat links.
 */
const croppedPedestalCache = new Map<string, string>();
const croppedPedestalPending = new Map<string, Promise<string>>();

export function cropPedestalFromTagImage(src: string): Promise<string> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(src);
  }
  const cached = croppedPedestalCache.get(src);
  if (cached) return Promise.resolve(cached);
  const inflight = croppedPedestalPending.get(src);
  if (inflight) return inflight;

  const task = new Promise<string>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(src);
          return;
        }
        const probe = document.createElement('canvas');
        probe.width = w;
        probe.height = h;
        const pCtx = probe.getContext('2d', { willReadFrequently: true });
        if (!pCtx) {
          resolve(src);
          return;
        }
        pCtx.drawImage(img, 0, 0);
        const pixels = pCtx.getImageData(0, 0, w, h).data;

        let minX = w;
        let minY = h;
        let maxX = 0;
        let maxY = 0;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            if (pixels[(y * w + x) * 4 + 3] > 20) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX <= minX || maxY <= minY) {
          resolve(src);
          return;
        }

        const trimW = maxX - minX + 1;
        const trimH = maxY - minY + 1;
        // Crop away the bottom 22% pedestal band and re-center in a clean square
        const croppedH = Math.max(1, Math.round(trimH * 0.78));
        const side = Math.max(trimW, croppedH);
        const out = document.createElement('canvas');
        out.width = 128;
        out.height = 128;
        const oCtx = out.getContext('2d');
        if (!oCtx) {
          resolve(src);
          return;
        }
        oCtx.imageSmoothingEnabled = true;
        oCtx.imageSmoothingQuality = 'high';
        const scale = 120 / side;
        const drawW = trimW * scale;
        const drawH = croppedH * scale;
        const dx = (128 - drawW) / 2;
        const dy = (128 - drawH) / 2;
        oCtx.drawImage(probe, minX, minY, trimW, croppedH, dx, dy, drawW, drawH);

        const dataUrl = out.toDataURL('image/png');
        croppedPedestalCache.set(src, dataUrl);
        resolve(dataUrl);
      } catch {
        resolve(src);
      }
    };
    img.onerror = () => resolve(src);
    img.src = src;
  }).finally(() => {
    croppedPedestalPending.delete(src);
  });

  croppedPedestalPending.set(src, task);
  return task;
}
