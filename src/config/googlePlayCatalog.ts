/**
 * Official Google Play In-App Purchase Product Catalog for RIVO Coins.
 *
 * Derived directly from the single master economy config (`economyConfig.ts`).
 * - Play Billing SKUs: rivo_coins_99, rivo_coins_199, rivo_coins_299, rivo_coins_499,
 *   rivo_coins_999, rivo_coins_4999, rivo_coins_9999
 * - Client never trusts hardcoded or client-submitted coin amounts:
 *   after Google Play completes a purchase, the client sends `{ productId, purchaseToken }`
 *   to `/api/play-billing/verify` and ONLY the server verifies the receipt and credits coins.
 */

import {
  OFFICIAL_RECHARGE_PACKS,
  findOfficialRechargePack,
} from './economyConfig';

export interface GooglePlayCoinProductSpec {
  productId: string;
  packId: string;
  title: string;
  coins: number;
  bonusCoins: number;
  priceInr: number;
  priceAmountMicros: number;
  displayPrice: string;
  currencyCode: string;
  imageUrl: string;
  popular?: boolean;
  badge?: string;
}

export type GooglePlayCoinProduct = GooglePlayCoinProductSpec;

export const GOOGLE_PLAY_COIN_CATALOG: readonly GooglePlayCoinProductSpec[] =
  OFFICIAL_RECHARGE_PACKS.map((pack) => ({
    productId: pack.productId,
    packId: pack.id,
    title: pack.label,
    coins: pack.coins,
    bonusCoins: 0,
    priceInr: pack.priceInr,
    priceAmountMicros: pack.priceInr * 1_000_000,
    displayPrice: `₹${pack.priceInr.toLocaleString('en-IN')}`,
    currencyCode: 'INR',
    imageUrl: pack.imageUrl,
    popular: pack.popular,
    badge: pack.badge,
  }));

export function findGooglePlayCoinProduct(
  productIdOrPackId: string
): GooglePlayCoinProductSpec | undefined {
  const direct = GOOGLE_PLAY_COIN_CATALOG.find(
    (p) => p.productId === productIdOrPackId || p.packId === productIdOrPackId
  );
  if (direct) return direct;
  const migrated = findOfficialRechargePack(productIdOrPackId);
  if (!migrated) return undefined;
  return GOOGLE_PLAY_COIN_CATALOG.find((p) => p.packId === migrated.id);
}
