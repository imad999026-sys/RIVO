/**
 * RIVO Profile Screen Layout Configuration
 * Single source of truth for fixed-slot achievement tag normalization (tagSlotRatio = 3.6),
 * removed legacy tag filtering, and profile header alignment metrics.
 */

/** Permanently removed Charm & Guard achievement tags (ignored safely on legacy records) */
export const REMOVED_PROFILE_TAG_IDS = new Set<string>([
  'charm_star',
  'charm_crown',
  'charm_legend',
  'charm_legendary',
  'guard_bronze',
  'guard_silver',
  'guard_gold',
  'guard_royal',
]);

export function isRemovedProfileTagId(
  id?: string | null,
  artKey?: string | null
): boolean {
  const cleanId = String(id || '').trim().toLowerCase();
  const cleanArtKey = String(artKey || '').trim().toLowerCase();
  return (
    (cleanId.length > 0 && REMOVED_PROFILE_TAG_IDS.has(cleanId)) ||
    (cleanArtKey.length > 0 && REMOVED_PROFILE_TAG_IDS.has(cleanArtKey))
  );
}

export const PROFILE_UI_CONFIG = {
  /**
   * Fixed achievement tag slot ratio (W / H):
   * - Grid: 3 equal columns, 8px column gap, 8px row gap, 16px side padding.
   * - Slot width W = (containerWidth - 32px - 16px) / 3.
   * - Slot height H = W / tagSlotRatio (3.6 keeps text readable while every tag is identical W x H).
   */
  tagSlotRatio: 3.6,
  /** Number of equal columns in the profile achievement tags grid */
  tagColumns: 3,
  /** Alpha threshold (0-255) for trimming transparent margins so soft outer glow is ignored */
  tagAlphaThreshold: 24,
  /** Horizontal side padding on each side of the profile tag grid (px) */
  tagSidePaddingPx: 16,
  /** Column and row gap between slots in the profile tag grid (px) */
  tagGapPx: 8,
  /** Offscreen canvas resolution multiplier for sharp rendering */
  tagCanvasResolutionScale: 2,
  /** Maximum aspect-ratio deviation (35%) before applying icon/text split or logging "needs a new image" */
  tagMaxRatioDeviation: 0.35,
  /** Minimum single-line font size (px) for missing-image fallback pills */
  tagFallbackMinFontPx: 11,
  /** Uniform height for all profile header badges (Charm, VIP, Family) */
  headerBadgeHeightPx: 40,
  headerRowHeightPx: 40,
  headerRowGapPx: 12,
  headerRowMarginBottomPx: 12,
  headerCharmNumberGapPx: 8,
  /** Charm numbers with >= 7 digits step down from 20px to 18px to prevent clipping */
  headerCharmCompactThreshold: 1_000_000,
  headerNarrowWrapMaxWidthPx: 330,
} as const;
