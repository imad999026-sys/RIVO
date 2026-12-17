/**
 * RIVO Google Play Billing Service Layer
 *
 * Play Store Policy Compliance:
 * All digital coin purchases in the Android release MUST be processed exclusively
 * through Google Play Billing (In-App Billing Library v7+ via Capacitor plugin).
 *
 * Production Packaging:
 * When packaged with Capacitor (`@capawesome/capacitor-android-play-billing` or
 * `cordova-plugin-purchase`), this service delegates directly to the native Android
 * Play Billing client and sends the returned `purchaseToken` to the RIVO backend
 * (`POST /api/billing/google-play/verify`) for server-side receipt verification
 * via the Google Play Developer API before crediting coins.
 */

import { apiRequest, createIdempotencyKey } from '../lib/api';
import {
  GOOGLE_PLAY_COIN_CATALOG,
  type GooglePlayCoinProduct,
} from '../config/googlePlayCatalog';

export { GOOGLE_PLAY_COIN_CATALOG, type GooglePlayCoinProduct };

export interface GooglePlayPurchaseResult {
  status: 'VERIFIED' | 'CANCELLED' | 'UNAVAILABLE_ON_WEB' | 'PENDING_STORE_SETUP' | 'ERROR';
  productId: string;
  purchaseToken?: string;
  orderId?: string;
  coinsCredited?: number;
  newBalance?: number;
  message: string;
}

interface NativePlayBillingBridge {
  initialize?: () => Promise<void>;
  getProducts?: (opts: { productIds: string[]; type: 'INAPP' }) => Promise<{
    products?: {
      productId: string;
      title?: string;
      formattedPrice?: string;
      priceAmountMicros?: number;
      priceCurrencyCode?: string;
    }[];
  }>;
  purchaseProduct?: (opts: { productId: string; type: 'INAPP' }) => Promise<{
    purchaseToken: string;
    orderId?: string;
    productId: string;
    purchaseState?: number;
  }>;
  consumePurchase?: (opts: { purchaseToken: string }) => Promise<void>;
  getPurchases?: (opts: { type: 'INAPP' }) => Promise<{
    purchases?: { purchaseToken: string; productId: string; orderId?: string }[];
  }>;
}

declare global {
  interface Window {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
      Plugins?: {
        PlayBilling?: NativePlayBillingBridge;
        App?: {
          addListener?: (
            eventName: string,
            cb: (data: { canGoBack?: boolean }) => void
          ) => Promise<{ remove: () => void }> | { remove: () => void };
          exitApp?: () => void;
        };
      };
    };
  }
}


class GooglePlayBillingService {
  private initialized = false;

  isAndroidPlayEnvironment(): boolean {
    if (typeof window === 'undefined') return false;
    const cap = window.Capacitor;
    return Boolean(
      cap?.isNativePlatform?.() &&
        cap?.getPlatform?.() === 'android' &&
        cap?.Plugins?.PlayBilling
    );
  }

  private getNativeBridge(): NativePlayBillingBridge | null {
    if (typeof window === 'undefined') return null;
    return window.Capacitor?.Plugins?.PlayBilling || null;
  }

  async initialize(): Promise<{ ready: boolean; mode: 'ANDROID_PLAY' | 'WEB_PLACEHOLDER' }> {
    const bridge = this.getNativeBridge();
    if (bridge && this.isAndroidPlayEnvironment()) {
      if (!this.initialized && bridge.initialize) {
        await bridge.initialize();
      }
      this.initialized = true;
      return { ready: true, mode: 'ANDROID_PLAY' };
    }
    this.initialized = true;
    return { ready: true, mode: 'WEB_PLACEHOLDER' };
  }

  async getProducts(): Promise<GooglePlayCoinProduct[]> {
    await this.initialize();
    const bridge = this.getNativeBridge();
    if (bridge?.getProducts && this.isAndroidPlayEnvironment()) {
      try {
        const res = await bridge.getProducts({
          productIds: GOOGLE_PLAY_COIN_CATALOG.map((p) => p.productId),
          type: 'INAPP',
        });
        if (res?.products?.length) {
          const map = new Map(res.products.map((p) => [p.productId, p]));
          return GOOGLE_PLAY_COIN_CATALOG.map((item) => {
            const live = map.get(item.productId);
            if (!live) return item;
            return {
              ...item,
              title: live.title || item.title,
              displayPrice: live.formattedPrice || item.displayPrice,
              priceAmountMicros: live.priceAmountMicros ?? item.priceAmountMicros,
              currencyCode: live.priceCurrencyCode || item.currencyCode,
            };
          });
        }
      } catch {
        // Fall back to static SKU catalog if Play Store metadata query fails
      }
    }
    return [...GOOGLE_PLAY_COIN_CATALOG];
  }

  async purchaseCoinProduct(product: GooglePlayCoinProduct): Promise<GooglePlayPurchaseResult> {
    await this.initialize();
    const bridge = this.getNativeBridge();

    // Native Android Play Billing path
    if (bridge?.purchaseProduct && this.isAndroidPlayEnvironment()) {
      try {
        const purchase = await bridge.purchaseProduct({
          productId: product.productId,
          type: 'INAPP',
        });
        if (!purchase?.purchaseToken) {
          return {
            status: 'CANCELLED',
            productId: product.productId,
            message: 'Google Play purchase was cancelled.',
          };
        }

        const verification = await apiRequest<{
          verified: boolean;
          coinsCredited?: number;
          wallet?: { balance: number };
          message?: string;
        }>('/api/billing/google-play/verify', {
          method: 'POST',
          idempotencyKey: createIdempotencyKey(`gplay_${product.productId}`),
          body: {
            productId: product.productId,
            purchaseToken: purchase.purchaseToken,
            orderId: purchase.orderId || null,
          },
        });

        if (verification.verified && bridge.consumePurchase) {
          await bridge.consumePurchase({ purchaseToken: purchase.purchaseToken });
        }

        return {
          status: verification.verified ? 'VERIFIED' : 'PENDING_STORE_SETUP',
          productId: product.productId,
          purchaseToken: purchase.purchaseToken,
          orderId: purchase.orderId,
          coinsCredited: verification.coinsCredited,
          newBalance: verification.wallet?.balance,
          message:
            verification.message ||
            `Credited ${(verification.coinsCredited || product.coins + product.bonusCoins).toLocaleString()} coins via Google Play.`,
        };
      } catch (err: any) {
        const msg = String(err?.message || 'Google Play Billing request failed.');
        if (/cancel/i.test(msg)) {
          return {
            status: 'CANCELLED',
            productId: product.productId,
            message: 'Purchase cancelled in Google Play.',
          };
        }
        return {
          status: 'ERROR',
          productId: product.productId,
          message: msg,
        };
      }
    }

    // Web preview / non-Play environment — cleanly inform user without fake crediting
    return {
      status: 'UNAVAILABLE_ON_WEB',
      productId: product.productId,
      message: `Google Play Billing SKU "${product.productId}" (${(
        product.coins + product.bonusCoins
      ).toLocaleString()} coins · ${product.displayPrice}) is ready for Android Play Store builds. Install the Android AAB via Google Play to complete real in-app purchases.`,
    };
  }

  async restoreUnconsumedPurchases(): Promise<{ restoredCount: number; message: string }> {
    const bridge = this.getNativeBridge();
    if (!bridge?.getPurchases || !this.isAndroidPlayEnvironment()) {
      return {
        restoredCount: 0,
        message: 'Purchase restoration runs automatically on Android devices with Google Play Services.',
      };
    }

    const res = await bridge.getPurchases({ type: 'INAPP' });
    const purchases = res?.purchases || [];
    let restoredCount = 0;

    for (const p of purchases) {
      try {
        const verification = await apiRequest<{ verified: boolean }>(
          '/api/billing/google-play/verify',
          {
            method: 'POST',
            idempotencyKey: `gplay_restore_${p.purchaseToken.slice(0, 24)}`,
            body: {
              productId: p.productId,
              purchaseToken: p.purchaseToken,
              orderId: p.orderId || null,
            },
          }
        );
        if (verification.verified) {
          restoredCount += 1;
          if (bridge.consumePurchase) {
            await bridge.consumePurchase({ purchaseToken: p.purchaseToken });
          }
        }
      } catch {
        // Continue restoring any remaining valid purchases
      }
    }

    return {
      restoredCount,
      message:
        restoredCount > 0
          ? `Restored ${restoredCount} verified Google Play purchase(s).`
          : 'No pending Google Play purchases to restore.',
    };
  }
}

export const googlePlayBilling = new GooglePlayBillingService();
