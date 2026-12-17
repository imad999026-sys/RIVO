/**
 * RIVO Unified Payment Gateway Service
 *
 * Feature Flag (`PAYMENT_MODE`):
 * - `upi_admin`: Website / PWA testing build — shows QR code ONLY (zero UPI ID / phone text),
 *   exact amount, Order ID, 15-min countdown, UTR submission + optional payment screenshot upload,
 *   and Admin-only verification.
 * - `play_billing`: Play Store build — hides QR/UTR completely and uses Google Play Billing
 *   with server-side Google Play Developer API receipt verification.
 *
 * Security: Client NEVER credits RIVO Coins or activates VIP directly.
 * Only verified server-side Admin approval (upi_admin) or Play Billing verification (play_billing)
 * updates wallets, VIP status, coin ledger, and RIVO Official messages.
 */

import { apiRequest } from '../lib/api';
import { googlePlayBilling, type GooglePlayCoinProduct } from './googlePlayBilling';
import {
  DEFAULT_PAYMENT_MODE,
  OFFICIAL_RECHARGE_PACKS,
  type PaymentMode,
  type RechargeCoinPack,
} from '../config/economyConfig';
import type {
  CoinLedgerEntry,
  OfficialMessageRecord,
  PaymentOrderType,
  UnifiedPaymentOrder,
  WalletRecord,
} from '../types/rivo';

export interface PaymentGatewayInitState {
  paymentMode: PaymentMode;
  packs: RechargeCoinPack[];
  playProducts: GooglePlayCoinProduct[];
}

export interface CreateUnifiedOrderResult {
  order: UnifiedPaymentOrder;
  qrDataUrl: string | null;
  paymentMode: PaymentMode;
}

export async function initializePaymentGateway(): Promise<PaymentGatewayInitState> {
  const [billingInit, serverPacksRes] = await Promise.all([
    googlePlayBilling.initialize(),
    apiRequest<{
      packs: RechargeCoinPack[];
      paymentMode: PaymentMode;
    }>('/api/payments/packs').catch(() => ({
      packs: [...OFFICIAL_RECHARGE_PACKS],
      paymentMode: DEFAULT_PAYMENT_MODE,
    })),
  ]);

  const paymentMode: PaymentMode =
    serverPacksRes.paymentMode === 'play_billing' || billingInit.mode === 'ANDROID_PLAY'
      ? 'play_billing'
      : 'upi_admin';

  const playProducts =
    paymentMode === 'play_billing' ? await googlePlayBilling.getProducts() : [];

  return {
    paymentMode,
    packs: serverPacksRes.packs?.length ? serverPacksRes.packs : [...OFFICIAL_RECHARGE_PACKS],
    playProducts,
  };
}

export async function createUnifiedOrder(params: {
  orderType: PaymentOrderType;
  itemId: string;
  idempotencyKey: string;
}): Promise<CreateUnifiedOrderResult> {
  return apiRequest<CreateUnifiedOrderResult>('/api/orders/create', {
    method: 'POST',
    idempotencyKey: params.idempotencyKey,
    body: {
      orderType: params.orderType,
      itemId: params.itemId,
      idempotencyKey: params.idempotencyKey,
    },
  });
}

export async function submitOrderUtrProof(params: {
  orderId: string;
  utrNumber: string;
  screenshotDataUrl?: string | null;
  proofNote?: string;
}): Promise<{ order: UnifiedPaymentOrder; officialMessage?: OfficialMessageRecord }> {
  return apiRequest(`/api/orders/${encodeURIComponent(params.orderId)}/submit-utr`, {
    method: 'POST',
    body: {
      utrNumber: params.utrNumber,
      screenshotDataUrl: params.screenshotDataUrl || null,
      proofNote: params.proofNote || '',
    },
  });
}

export async function fetchMyUnifiedOrders(orderType?: PaymentOrderType): Promise<UnifiedPaymentOrder[]> {
  const qs = orderType ? `?orderType=${encodeURIComponent(orderType)}` : '';
  const res = await apiRequest<{ orders: UnifiedPaymentOrder[] }>(`/api/orders/me${qs}`);
  return res.orders || [];
}

export async function fetchUnifiedOrderStatus(
  orderId: string
): Promise<{ order: UnifiedPaymentOrder; wallet: WalletRecord }> {
  return apiRequest(`/api/orders/${encodeURIComponent(orderId)}/status`);
}

export async function fetchMyCoinLedger(limit = 50): Promise<CoinLedgerEntry[]> {
  const res = await apiRequest<{ ledger: CoinLedgerEntry[] }>(`/api/wallet/ledger?limit=${limit}`);
  return res.ledger || [];
}

export async function fetchOfficialMessages(): Promise<{
  messages: OfficialMessageRecord[];
  unreadCount: number;
}> {
  return apiRequest('/api/official-messages');
}

export async function markOfficialMessagesAsRead(): Promise<{ updated: number }> {
  return apiRequest('/api/official-messages/read', { method: 'POST' });
}

export async function verifyPlayBillingPurchase(params: {
  orderType: PaymentOrderType;
  productId: string;
  purchaseToken: string;
  orderId?: string;
  idempotencyKey: string;
}): Promise<{
  ok: boolean;
  wallet: WalletRecord;
  order: UnifiedPaymentOrder;
  officialMessage?: OfficialMessageRecord;
}> {
  return apiRequest('/api/play-billing/verify', {
    method: 'POST',
    idempotencyKey: params.idempotencyKey,
    body: params,
  });
}
