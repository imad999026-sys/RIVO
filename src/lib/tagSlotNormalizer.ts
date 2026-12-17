import { PROFILE_UI_CONFIG } from '../config/profileConfig';

export interface ProfileTagCatalogEntry {
  id: string;
  name: string;
  artKey: string;
  category: string;
  imageUrl: string;
}

/** Complete catalog of all 32 active RIVO achievement, official role, VIP, and special tags */
export const ALL_PROFILE_TAG_DEFINITIONS: readonly ProfileTagCatalogEntry[] = [
  // Official Role (3)
  { id: 'role_super_admin', name: 'Super Admin', artKey: 'super_admin', category: 'Official Role', imageUrl: '/assets/batches/super_admin.png' },
  { id: 'role_admin', name: 'Admin', artKey: 'admin', category: 'Official Role', imageUrl: '/assets/batches/admin.png' },
  { id: 'role_moderator', name: 'Moderator', artKey: 'moderator', category: 'Official Role', imageUrl: '/assets/batches/moderator.png' },
  // Achievement (20)
  { id: 'ach_shining_shot', name: 'Shining Shot', artKey: 'shining_shot', category: 'Achievement', imageUrl: '/assets/batches/shining_shot.png' },
  { id: 'ach_shining_king', name: 'Shining King', artKey: 'shining_king', category: 'Achievement', imageUrl: '/assets/batches/shining_king.png' },
  { id: 'ach_all_eyes_on', name: 'All Eyes On', artKey: 'all_eyes_on', category: 'Achievement', imageUrl: '/assets/batches/all_eyes_on.png' },
  { id: 'ach_richie_rich', name: 'Richie Rich', artKey: 'richie_rich', category: 'Achievement', imageUrl: '/assets/batches/richie_rich.png' },
  { id: 'ach_vast_wealth', name: 'Vast Wealth', artKey: 'vast_wealth', category: 'Achievement', imageUrl: '/assets/batches/vast_wealth.png' },
  { id: 'ach_popular_idol', name: 'Popular Idol', artKey: 'popular_idol', category: 'Achievement', imageUrl: '/assets/batches/popular_idol.png' },
  { id: 'ach_pk_queen', name: 'PK Queen', artKey: 'pk_queen', category: 'Achievement', imageUrl: '/assets/batches/pk_queen.png' },
  { id: 'ach_high_noble', name: 'High Noble', artKey: 'high_noble', category: 'Achievement', imageUrl: '/assets/batches/high_noble.png' },
  { id: 'ach_room_prince', name: 'Room Prince', artKey: 'room_prince', category: 'Achievement', imageUrl: '/assets/batches/room_prince.png' },
  { id: 'ach_destiny_chosen', name: 'Destiny Chosen', artKey: 'destiny_chosen', category: 'Achievement', imageUrl: '/assets/batches/destiny_chosen.png' },
  { id: 'ach_pk_legend', name: 'PK Legend', artKey: 'pk_legend', category: 'Achievement', imageUrl: '/assets/batches/pk_legend.png' },
  { id: 'ach_fortune_blessed', name: 'Fortune Blessed', artKey: 'fortune_blessed', category: 'Achievement', imageUrl: '/assets/batches/fortune_blessed.png' },
  { id: 'ach_best_friend', name: 'Best Friend', artKey: 'best_friend', category: 'Achievement', imageUrl: '/assets/batches/best_friend.png' },
  { id: 'ach_gold_king', name: 'Gold King', artKey: 'gold_king', category: 'Achievement', imageUrl: '/assets/batches/gold_king.png' },
  { id: 'ach_dream_weaver', name: 'Dream Weaver', artKey: 'dream_weaver', category: 'Achievement', imageUrl: '/assets/batches/dream_weaver.png' },
  { id: 'ach_monster_hunter', name: 'Monster Hunter', artKey: 'monster_hunter', category: 'Achievement', imageUrl: '/assets/batches/monster_hunter.png' },
  { id: 'ach_magic_couple', name: 'Magic Couple', artKey: 'magic_couple', category: 'Achievement', imageUrl: '/assets/batches/magic_couple.png' },
  { id: 'ach_pk_overlord', name: 'PK Overlord', artKey: 'pk_overlord', category: 'Achievement', imageUrl: '/assets/batches/pk_overlord.png' },
  { id: 'ach_pk_sovereign', name: 'PK Sovereign', artKey: 'pk_sovereign', category: 'Achievement', imageUrl: '/assets/batches/pk_sovereign.png' },
  { id: 'ach_royal_patron', name: 'Royal Patron', artKey: 'royal_patron', category: 'Achievement', imageUrl: '/assets/batches/royal_patron.png' },
  // VIP (4)
  { id: 'vip_1_5', name: 'VIP 1–5', artKey: 'vip_1_5', category: 'VIP', imageUrl: '/assets/batches/vip_1_5.png' },
  { id: 'vip_6_10', name: 'VIP 6–10', artKey: 'vip_6_10', category: 'VIP', imageUrl: '/assets/batches/vip_6_10.png' },
  { id: 'vip_11_14', name: 'VIP 11–14', artKey: 'vip_11_14', category: 'VIP', imageUrl: '/assets/batches/vip_11_14.png' },
  { id: 'vip_15', name: 'VIP 15', artKey: 'vip_15', category: 'VIP', imageUrl: '/assets/batches/vip_15.png' },
  // Special (5)
  { id: 'spec_top_gifter', name: 'Top Gifter', artKey: 'top_gifter', category: 'Special', imageUrl: '/assets/batches/top_gifter.png' },
  { id: 'spec_charm_king', name: 'Charm King', artKey: 'charm_king', category: 'Special', imageUrl: '/assets/batches/charm_king.png' },
  { id: 'spec_guard_master', name: 'Guard Master', artKey: 'guard_master', category: 'Special', imageUrl: '/assets/batches/guard_master.png' },
  { id: 'spec_daily_star', name: 'Daily Star', artKey: 'daily_star', category: 'Special', imageUrl: '/assets/batches/daily_star.png' },
  { id: 'spec_event_winner', name: 'Event Winner', artKey: 'event_winner', category: 'Special', imageUrl: '/assets/batches/event_winner.png' },
];

export interface FixedTagSlotDimensions {
  width: number;
  height: number;
  ratio: number;
  innerWidth: number;
}

export interface TrimmedTagSource {
  srcUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  minX: number;
  minY: number;
  trimmedWidth: number;
  trimmedHeight: number;
  trimmedRatio: number;
  /** Optional x-offset (relative to minX) where a clean vertical seam separates left icon from right text/banner */
  iconSplitOffsetX: number | null;
  sourceCanvas: HTMLCanvasElement;
}

export type TagSlotRenderMode = 'fill' | 'split_icon_text' | 'fill_needs_new_image';

export interface RenderedTagSlotBitmap {
  tagId: string;
  tagName: string;
  srcUrl: string;
  bitmapUrl: string;
  slotWidth: number;
  slotHeight: number;
  slotRatio: number;
  canvasWidth: number;
  canvasHeight: number;
  trimmedWidth: number;
  trimmedHeight: number;
  trimmedRatio: number;
  /** Horizontal stretch factor applied to fill the slot: slotRatio / trimmedRatio (1.00 = exact fit) */
  stretchFactor: number;
  /** Relative aspect-ratio difference: |trimmedRatio - slotRatio| / slotRatio */
  ratioDeviation: number;
  /** Effective stretch factor on the text portion (lower when icon/text split is used) */
  textStretchFactor: number;
  renderMode: TagSlotRenderMode;
  needsNewImage: boolean;
}

const ALPHA_THRESHOLD = PROFILE_UI_CONFIG.tagAlphaThreshold; // 24
const SLOT_RATIO = PROFILE_UI_CONFIG.tagSlotRatio; // 3.6
const RESOLUTION_SCALE = PROFILE_UI_CONFIG.tagCanvasResolutionScale; // 2

const trimmedSourceCache = new Map<string, TrimmedTagSource>();
const trimmedSourceInFlight = new Map<string, Promise<TrimmedTagSource | null>>();
/** Per-tagId bitmap cache so each tag is rendered once at 2x resolution for the active slot size */
const renderedTagSlotCache = new Map<string, RenderedTagSlotBitmap>();

function loadImageElement(srcUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(srcUrl)) {
      img.crossOrigin = 'anonymous';
    }
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = srcUrl;
  });
}

/**
 * Compute exact fixed slot dimensions from the inner grid width (already inside 16px left + 16px right padding):
 *   W = (innerWidth - 16px) / 3
 *   H = W / tagSlotRatio (3.6)
 */
export function computeFixedTagSlotForInnerWidth(
  innerGridWidth: number,
  slotRatio: number = SLOT_RATIO
): FixedTagSlotDimensions {
  const safeInner = Math.max(120, Number.isFinite(innerGridWidth) ? innerGridWidth : 361);
  const safeRatio = Math.max(0.5, Number.isFinite(slotRatio) ? slotRatio : SLOT_RATIO);
  const totalGaps = (PROFILE_UI_CONFIG.tagColumns - 1) * PROFILE_UI_CONFIG.tagGapPx; // 2 * 8 = 16px
  const width = Math.max(40, (safeInner - totalGaps) / PROFILE_UI_CONFIG.tagColumns);
  const height = width / safeRatio;
  return {
    width,
    height,
    ratio: safeRatio,
    innerWidth: safeInner,
  };
}

/**
 * Compute exact fixed slot dimensions from the full container / viewport width:
 *   W = (containerWidth - 32px - 16px) / 3
 *   H = W / tagSlotRatio (3.6)
 */
export function computeFixedTagSlotForContainerWidth(
  containerWidth: number,
  slotRatio: number = SLOT_RATIO
): FixedTagSlotDimensions {
  const innerWidth = Math.max(
    120,
    containerWidth - 2 * PROFILE_UI_CONFIG.tagSidePaddingPx
  );
  return computeFixedTagSlotForInnerWidth(innerWidth, slotRatio);
}

/**
 * Detect whether the trimmed tag image has a clean vertical separation between a left icon/emblem
 * and a right text banner (checked between 18% and 46% of trimmedWidth).
 * Returns the x-offset relative to minX if a clean low-opacity seam exists, otherwise null.
 */
function detectIconTextSplitOffsetX(
  data: Uint8ClampedArray,
  naturalWidth: number,
  minX: number,
  minY: number,
  trimmedWidth: number,
  trimmedHeight: number,
  alphaThreshold: number
): number | null {
  if (trimmedWidth < 48 || trimmedHeight < 16) return null;

  const startX = Math.floor(trimmedWidth * 0.18);
  const endX = Math.floor(trimmedWidth * 0.46);
  if (endX <= startX + 2) return null;

  let bestOffsetX = -1;
  let bestOpaqueFraction = 1;

  for (let relX = startX; relX <= endX; relX += 1) {
    const absX = minX + relX;
    let opaqueCount = 0;
    for (let relY = 0; relY < trimmedHeight; relY += 1) {
      const absY = minY + relY;
      const alpha = data[(absY * naturalWidth + absX) * 4 + 3];
      if (alpha > alphaThreshold) {
        opaqueCount += 1;
      }
    }
    const frac = opaqueCount / trimmedHeight;
    if (frac < bestOpaqueFraction) {
      bestOpaqueFraction = frac;
      bestOffsetX = relX;
    }
  }

  // Only treat as a safe separable icon + text layout if a very clear seam (<= 14% opaque pixels) exists
  if (bestOffsetX > 0 && bestOpaqueFraction <= 0.14) {
    return bestOffsetX;
  }
  return null;
}

/**
 * Trims transparent margins using alpha threshold 24 (pixels with alpha <= 24 are ignored
 * so soft outer glow does not skew the bounding box).
 */
export function extractTrimmedTagSource(
  img: HTMLImageElement,
  srcUrl: string,
  alphaThreshold: number = ALPHA_THRESHOLD
): TrimmedTagSource | null {
  const existing = trimmedSourceCache.get(srcUrl);
  if (existing) return existing;

  try {
    const naturalWidth = img.naturalWidth;
    const naturalHeight = img.naturalHeight;
    if (!naturalWidth || !naturalHeight) return null;

    const canvas = document.createElement('canvas');
    canvas.width = naturalWidth;
    canvas.height = naturalHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, naturalWidth, naturalHeight);

    let minX = naturalWidth;
    let minY = naturalHeight;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < naturalHeight; y += 1) {
      const rowOffset = y * naturalWidth * 4;
      for (let x = 0; x < naturalWidth; x += 1) {
        if (data[rowOffset + x * 4 + 3] > alphaThreshold) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || maxY < minY) {
      minX = 0;
      minY = 0;
      maxX = naturalWidth - 1;
      maxY = naturalHeight - 1;
    }

    const trimmedWidth = Math.max(1, maxX - minX + 1);
    const trimmedHeight = Math.max(1, maxY - minY + 1);
    const trimmedRatio = trimmedWidth / trimmedHeight;
    const iconSplitOffsetX = detectIconTextSplitOffsetX(
      data,
      naturalWidth,
      minX,
      minY,
      trimmedWidth,
      trimmedHeight,
      alphaThreshold
    );

    const result: TrimmedTagSource = {
      srcUrl,
      naturalWidth,
      naturalHeight,
      minX,
      minY,
      trimmedWidth,
      trimmedHeight,
      trimmedRatio,
      iconSplitOffsetX,
      sourceCanvas: canvas,
    };
    trimmedSourceCache.set(srcUrl, result);
    return result;
  } catch {
    return null;
  }
}

export async function loadTrimmedTagSource(srcUrl: string): Promise<TrimmedTagSource | null> {
  const cached = trimmedSourceCache.get(srcUrl);
  if (cached) return cached;

  const inflight = trimmedSourceInFlight.get(srcUrl);
  if (inflight) return inflight;

  const promise = loadImageElement(srcUrl)
    .then((img) => extractTrimmedTagSource(img, srcUrl, ALPHA_THRESHOLD))
    .catch(() => null)
    .finally(() => {
      trimmedSourceInFlight.delete(srcUrl);
    });

  trimmedSourceInFlight.set(srcUrl, promise);
  return promise;
}

export function getCachedRenderedTagSlotBitmap(
  tagId: string,
  srcUrl: string,
  slotWidth: number,
  slotHeight: number
): RenderedTagSlotBitmap | null {
  const existing = renderedTagSlotCache.get(tagId);
  if (!existing || existing.srcUrl !== srcUrl) return null;
  const expectedCanvasW = Math.max(2, Math.round(slotWidth * RESOLUTION_SCALE));
  const expectedCanvasH = Math.max(2, Math.round(slotHeight * RESOLUTION_SCALE));
  if (
    Math.abs(existing.canvasWidth - expectedCanvasW) <= 1 &&
    Math.abs(existing.canvasHeight - expectedCanvasH) <= 1
  ) {
    return existing;
  }
  return null;
}

/**
 * Draws trimmed tag artwork onto a 2x offscreen canvas of EXACTLY the slot size (W x H),
 * stretched to fill the entire canvas edge-to-edge (no letterboxing, no empty margins).
 *
 * Text protection:
 * - If |trimmedRatio - slotRatio| / slotRatio > 0.35:
 *   - When a clean vertical icon/text seam is detected, draws the icon part at its natural aspect ratio
 *     and draws the text part to fill the remaining width so the whole W x H slot stays 100% filled.
 *   - Otherwise keeps the full-slot fill (never shrinks or crops below the slot size) and logs the tag
 *     in the Debug log as "needs a new image".
 */
export function renderFixedSlotTagBitmapFromSource(
  trimmed: TrimmedTagSource,
  options: {
    tagId: string;
    tagName: string;
    slotWidth: number;
    slotHeight: number;
  }
): RenderedTagSlotBitmap | null {
  const { tagId, tagName, slotWidth, slotHeight } = options;
  const safeW = Math.max(24, Number.isFinite(slotWidth) ? slotWidth : 115);
  const safeH = Math.max(10, Number.isFinite(slotHeight) ? slotHeight : safeW / SLOT_RATIO);
  const slotRatio = safeW / safeH;

  const canvasWidth = Math.max(2, Math.round(safeW * RESOLUTION_SCALE));
  const canvasHeight = Math.max(2, Math.round(safeH * RESOLUTION_SCALE));

  const existing = renderedTagSlotCache.get(tagId);
  if (
    existing &&
    existing.srcUrl === trimmed.srcUrl &&
    Math.abs(existing.canvasWidth - canvasWidth) <= 1 &&
    Math.abs(existing.canvasHeight - canvasHeight) <= 1
  ) {
    return existing;
  }

  try {
    const outCanvas = document.createElement('canvas');
    outCanvas.width = canvasWidth;
    outCanvas.height = canvasHeight;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) return null;

    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.clearRect(0, 0, canvasWidth, canvasHeight);

    const naturalRatio = Math.max(0.1, trimmed.trimmedRatio);
    const stretchFactor = slotRatio / naturalRatio;
    const ratioDeviation = Math.abs(naturalRatio - slotRatio) / Math.max(0.1, slotRatio);

    // Always preserve exact original image proportions and center within the slot (no stretching or cropping)
    const fitScale = Math.min(
      canvasWidth / Math.max(1, trimmed.trimmedWidth),
      canvasHeight / Math.max(1, trimmed.trimmedHeight)
    );
    const destW = Math.max(1, Math.round(trimmed.trimmedWidth * fitScale));
    const destH = Math.max(1, Math.round(trimmed.trimmedHeight * fitScale));
    const destX = Math.round((canvasWidth - destW) / 2);
    const destY = Math.round((canvasHeight - destH) / 2);

    outCtx.drawImage(
      trimmed.sourceCanvas,
      trimmed.minX,
      trimmed.minY,
      trimmed.trimmedWidth,
      trimmed.trimmedHeight,
      destX,
      destY,
      destW,
      destH
    );

    const renderMode: TagSlotRenderMode = 'fill';
    const textStretchFactor = 1;
    const needsNewImage = false;

    const bitmapUrl = outCanvas.toDataURL('image/png');
    const result: RenderedTagSlotBitmap = {
      tagId,
      tagName,
      srcUrl: trimmed.srcUrl,
      bitmapUrl,
      slotWidth: Number(safeW.toFixed(2)),
      slotHeight: Number(safeH.toFixed(2)),
      slotRatio: Number(slotRatio.toFixed(3)),
      canvasWidth,
      canvasHeight,
      trimmedWidth: trimmed.trimmedWidth,
      trimmedHeight: trimmed.trimmedHeight,
      trimmedRatio: Number(trimmed.trimmedRatio.toFixed(4)),
      stretchFactor: Number(stretchFactor.toFixed(3)),
      ratioDeviation: Number(ratioDeviation.toFixed(4)),
      textStretchFactor: Number(textStretchFactor.toFixed(3)),
      renderMode,
      needsNewImage,
    };

    renderedTagSlotCache.set(tagId, result);
    return result;
  } catch {
    return null;
  }
}

export async function renderTagBitmapToFixedSlot(options: {
  tagId: string;
  tagName: string;
  srcUrl: string;
  slotWidth: number;
  slotHeight: number;
}): Promise<RenderedTagSlotBitmap | null> {
  const cached = getCachedRenderedTagSlotBitmap(
    options.tagId,
    options.srcUrl,
    options.slotWidth,
    options.slotHeight
  );
  if (cached) return cached;

  const trimmed = await loadTrimmedTagSource(options.srcUrl);
  if (!trimmed) return null;

  return renderFixedSlotTagBitmapFromSource(trimmed, {
    tagId: options.tagId,
    tagName: options.tagName,
    slotWidth: options.slotWidth,
    slotHeight: options.slotHeight,
  });
}
