/**
 * Unified Community Gifts ("Create a Gift") configuration.
 * Shared across client validation, server-side enforcement, and Admin Gift Review.
 */
export type CommunityGiftCategory = 'Gift';

export const COMMUNITY_GIFT_CONFIG = {
  /** Creator revenue share percentage (0% for now). */
  creatorSharePct: 0,
  /** Optional submission fee in RIVO Coins (0 = free). */
  submissionFeeCoins: 0,
  /** Allowed name length (inclusive). */
  nameMinLength: 3,
  nameMaxLength: 20,
  /** Allowed categories for community gifts. */
  categories: ['Gift'] as readonly CommunityGiftCategory[],
  /** Suggested price tiers users can pick when submitting. */
  suggestedPrices: [10, 50, 100, 500, 1000, 5000] as readonly number[],
  /** Allowed final price tiers admins can pick on approval (capped at 9,999). */
  adminAllowedPrices: [10, 50, 100, 500, 1000, 2000, 5000, 9999] as readonly number[],
  /** Hard cap on final community gift price so they never trigger full-screen / server banners. */
  maxFinalPrice: 9999,
  /** Preview image constraints: PNG or WebP with alpha, max 1 MB, max 1024x1024. */
  previewImage: {
    maxBytes: 1 * 1024 * 1024,
    minDimension: 64,
    maxDimension: 1024,
    allowedMimes: ['image/png', 'image/webp'] as readonly string[],
  },
  /** Optional animation constraints: animated WebP, APNG, or WebM (VP9+alpha). */
  animation: {
    maxBytes: 3 * 1024 * 1024,
    minDimension: 64,
    maxDimension: 720,
    maxDurationSec: 5,
    maxFps: 30,
    allowedMimes: ['image/webp', 'image/png', 'image/apng', 'video/webm'] as readonly string[],
  },
  /** Transparency requirements enforced on both client and server. */
  transparency: {
    /** All four corner pixels must have alpha strictly under this value (0..255). */
    maxCornerAlpha: 10,
    /** At least this percentage of all pixels must be transparent (alpha < maxCornerAlpha). */
    minTransparentPct: 15,
  },
  /** Anti-spam & queue limits. */
  limits: {
    maxSubmissionsPerDay: 3,
    maxPendingAtOnce: 10,
    spamCooldownMs: 60_000, // 60 seconds between submissions
    signedUploadTtlMs: 10 * 60_000, // 10 minutes
  },
  /** Required ownership / content attestation copy. */
  ownershipStatement:
    'I own this artwork or have permission to use it. It has no copyrighted characters or logos, no sexual, hateful or violent content.',
} as const;

export function isValidSuggestedPrice(price: number): boolean {
  return (COMMUNITY_GIFT_CONFIG.suggestedPrices as readonly number[]).includes(price);
}

export function isValidAdminCommunityPrice(price: number): boolean {
  return (
    (COMMUNITY_GIFT_CONFIG.adminAllowedPrices as readonly number[]).includes(price) &&
    price <= COMMUNITY_GIFT_CONFIG.maxFinalPrice
  );
}
