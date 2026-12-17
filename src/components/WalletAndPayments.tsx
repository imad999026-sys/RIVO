import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Crown,
  Film,
  Gem,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  Package,
  QrCode,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest, rivoSocket } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { CoinIcon } from './CoinIcon';
import { useAnimatedCoinBalance } from './CoinFlyAnimation';
import { VipCenterScreen } from './VipCenterScreen';
import { RingCollectionArtwork } from './RingCollectionArtwork';
import { AnimatedFramesSection } from './AnimatedFramesSection';
import { ChatBubblesSection } from './ChatBubblesSection';
import { ShopEntrancesSection } from './ShopEntrancesSection';
import { ShopWallpapersSection } from './ShopWallpapersSection';
import { ShopMyItemsSection } from './ShopMyItemsSection';
import { CHAT_BUBBLE_SKINS } from '../config/chatBubbles';
import { useToast } from './ToastAndErrorBoundary';
import {
  googlePlayBilling,
  type GooglePlayCoinProduct,
} from '../services/googlePlayBilling';
import {
  createUnifiedOrder,
  fetchMyCoinLedger,
  fetchMyUnifiedOrders,
  fetchUnifiedOrderStatus,
  initializePaymentGateway,
  submitOrderUtrProof,
  verifyPlayBillingPurchase,
} from '../services/paymentGateway';
import {
  OFFICIAL_RECHARGE_PACKS,
  formatCoinsPerInrLine,
  getPackAchievementTagForPack,
  type PaymentMode,
  type RechargeCoinPack,
} from '../config/economyConfig';
import type {
  CoinLedgerEntry,
  UnifiedOrderStatus,
  UnifiedPaymentOrder,
  WalletRecord,
  WeddingRingItem,
} from '../types/rivo';

type HubMode = 'WALLET' | 'VIP' | 'GIFTS';
type WalletSubTab = 'BUY' | 'ORDERS' | 'LEDGER';
type ShopSubTab = 'FRAMES' | 'ENTRANCES' | 'BACKGROUNDS' | 'BUBBLES' | 'RINGS' | 'MY_ITEMS';

const MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024;

function formatCountdown(expiresAtIso: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getOrderStatusMeta(status: UnifiedOrderStatus): {
  label: string;
  chipClass: string;
} {
  switch (status) {
    case 'APPROVED':
      return {
        label: 'Approved',
        chipClass: 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300',
      };
    case 'PENDING_VERIFICATION':
      return {
        label: 'Pending Verification',
        chipClass: 'bg-sky-500/15 border-sky-400/45 text-sky-300',
      };
    case 'PENDING':
      return {
        label: 'Awaiting Payment',
        chipClass: 'bg-amber-500/15 border-amber-400/40 text-amber-300',
      };
    case 'REJECTED':
      return {
        label: 'Rejected',
        chipClass: 'bg-rose-500/15 border-rose-400/40 text-rose-300',
      };
    case 'EXPIRED':
    default:
      return {
        label: 'Expired',
        chipClass: 'bg-slate-500/15 border-slate-400/35 text-slate-300',
      };
  }
}

export function WalletAndPayments({
  initialMode = 'WALLET',
  onBack,
}: {
  initialMode?: HubMode;
  onBack: () => void;
}) {
  const { rivoUser, refreshAccount } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState<HubMode>(initialMode);
  const [walletTab, setWalletTab] = useState<WalletSubTab>('BUY');
  const [shopTab, setShopTab] = useState<ShopSubTab>('FRAMES');
  const [framesCount, setFramesCount] = useState<number>(13);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Unified RIVO Coins Wallet & Payment state
  const [wallet, setWallet] = useState<WalletRecord | null>(null);
  const { displayBalance, isPulsing } = useAnimatedCoinBalance(wallet?.balance ?? 0);
  const [walletLoading, setWalletLoading] = useState(true);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('upi_admin');
  const [packs, setPacks] = useState<RechargeCoinPack[]>([...OFFICIAL_RECHARGE_PACKS]);
  const [playProducts, setPlayProducts] = useState<GooglePlayCoinProduct[]>([]);
  const [orders, setOrders] = useState<UnifiedPaymentOrder[]>([]);
  const [ledger, setLedger] = useState<CoinLedgerEntry[]>([]);

  // Active Checkout Modal State (upi_admin)
  const [creatingPackId, setCreatingPackId] = useState<string | null>(null);
  const [activeOrder, setActiveOrder] = useState<UnifiedPaymentOrder | null>(null);
  const [activeQrDataUrl, setActiveQrDataUrl] = useState<string | null>(null);
  const [utrInput, setUtrInput] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | null>(null);
  const [screenshotName, setScreenshotName] = useState<string | null>(null);
  const [submittingProof, setSubmittingProof] = useState(false);
  const [checkingOrder, setCheckingOrder] = useState(false);
  const [clockMs, setClockMs] = useState<number>(() => Date.now());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Play Store Billing state
  const [purchasingProductId, setPurchasingProductId] = useState<string | null>(null);
  const [restoringPurchases, setRestoringPurchases] = useState(false);

  // Wedding Rings Shop (25-ring RIVO Premium Ring Collection)
  const [rings, setRings] = useState<WeddingRingItem[]>([]);
  const [ownedRingIds, setOwnedRingIds] = useState<string[]>([]);
  const [equippedRingId, setEquippedRingId] = useState<string | null>(null);
  const [hasActiveMarriage, setHasActiveMarriage] = useState(false);
  const [previewRing, setPreviewRing] = useState<WeddingRingItem | null>(null);
  const [ringActionBusy, setRingActionBusy] = useState(false);
  const [bubblesCount, setBubblesCount] = useState<number>(CHAT_BUBBLE_SKINS.length);

  const loadWallet = useCallback(async () => {
    if (!rivoUser?.uid) {
      setWalletLoading(false);
      return;
    }
    setWalletLoading(true);
    try {
      const [walletRes, gwInit, myOrders, myLedger] = await Promise.all([
        apiRequest<{ wallet: WalletRecord }>('/api/wallet'),
        initializePaymentGateway(),
        fetchMyUnifiedOrders().catch(() => [] as UnifiedPaymentOrder[]),
        fetchMyCoinLedger(60).catch(() => [] as CoinLedgerEntry[]),
      ]);
      setWallet(walletRes.wallet);
      setPaymentMode(gwInit.paymentMode);
      setPacks(gwInit.packs?.length ? gwInit.packs : [...OFFICIAL_RECHARGE_PACKS]);
      setPlayProducts(gwInit.playProducts || []);
      setOrders(myOrders);
      setLedger(myLedger);
      setError(null);
    } catch (err: any) {
      if (err?.isNotFound || err?.status === 404 || err?.isEndpointMissing) {
        setError(null);
      } else {
        setError(err.message || 'Unable to load wallet right now.');
      }
    } finally {
      setWalletLoading(false);
    }
  }, [rivoUser?.uid]);

  const loadRings = useCallback(async () => {
    if (!rivoUser?.uid) return;
    try {
      const res = await apiRequest<{
        rings: WeddingRingItem[];
        ownedRingIds: string[];
        equippedRingId: string | null;
        hasActiveMarriage: boolean;
      }>('/api/shop/rings', { suppressDebugLogOn404: true });
      setRings(res.rings || []);
      setOwnedRingIds(res.ownedRingIds || []);
      setEquippedRingId(res.equippedRingId || null);
      setHasActiveMarriage(Boolean(res.hasActiveMarriage));
    } catch {
      // Non-blocking
    }
  }, [rivoUser?.uid]);

  useEffect(() => {
    if (!rivoUser?.uid) return;
    void loadWallet();
    void loadRings();
  }, [rivoUser?.uid, loadWallet, loadRings]);

  // Live countdown ticker while order is PENDING
  useEffect(() => {
    if (!activeOrder || activeOrder.status !== 'PENDING') return undefined;
    const tick = window.setInterval(() => setClockMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [activeOrder]);

  // Real-time WebSocket sync for Admin approval/rejection & wallet updates
  useEffect(() => {
    const unsub = rivoSocket.subscribe((msg) => {
      if (msg.type === 'order:updated' && msg.order) {
        const updated = msg.order as UnifiedPaymentOrder;
        setOrders((prev) => [
          updated,
          ...prev.filter((o) => o.orderId !== updated.orderId),
        ]);
        setActiveOrder((curr) =>
          curr && curr.orderId === updated.orderId ? updated : curr
        );
        if (updated.status === 'APPROVED') {
          void loadWallet();
          void refreshAccount();
        }
      } else if (msg.type === 'wallet:updated') {
        void loadWallet();
      }
    });
    return unsub;
  }, [loadWallet, refreshAccount]);

  const activePendingCount = useMemo(
    () =>
      orders.filter(
        (o) => o.status === 'PENDING' || o.status === 'PENDING_VERIFICATION'
      ).length,
    [orders]
  );

  const handleSelectPack = async (pack: RechargeCoinPack) => {
    if (paymentMode === 'play_billing') {
      const matchedProduct = playProducts.find(
        (p) => p.productId === pack.productId
      );
      if (matchedProduct) {
        await handleGooglePlayPurchase(matchedProduct);
      } else {
        toast.info(
          'Google Play Billing',
          'Loading Play Store product details. Please retry in a moment.'
        );
      }
      return;
    }

    if (creatingPackId) return;
    setCreatingPackId(pack.id);
    setError(null);
    setNotice(null);
    try {
      const idempotencyKey = `coin_ord_${pack.id}_${Date.now()}`;
      const res = await createUnifiedOrder({
        orderType: 'COIN',
        itemId: pack.id,
        idempotencyKey,
      });
      setActiveOrder(res.order);
      setActiveQrDataUrl(res.qrDataUrl);
      setUtrInput('');
      setProofNote('');
      setScreenshotDataUrl(null);
      setScreenshotName(null);
      setClockMs(Date.now());
      setOrders((prev) => [
        res.order,
        ...prev.filter((o) => o.orderId !== res.order.orderId),
      ]);
    } catch (err: any) {
      const msg = err.message || 'Could not create payment order.';
      setError(msg);
      toast.error('Order Failed', msg);
    } finally {
      setCreatingPackId(null);
    }
  };

  const handleScreenshotChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Invalid File', 'Please select a PNG, JPG, or WebP screenshot.');
      return;
    }
    if (file.size > MAX_SCREENSHOT_BYTES) {
      toast.error('File Too Large', 'Screenshot must be smaller than 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setScreenshotDataUrl(reader.result);
        setScreenshotName(file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder || submittingProof) return;
    const cleanUtr = utrInput.trim().toUpperCase();
    if (!/^[A-Z0-9]{10,22}$/.test(cleanUtr)) {
      toast.error(
        'Invalid UTR Number',
        'Enter a valid 10–22 character alphanumeric UTR / reference ID.'
      );
      return;
    }
    setSubmittingProof(true);
    setError(null);
    try {
      const res = await submitOrderUtrProof({
        orderId: activeOrder.orderId,
        utrNumber: cleanUtr,
        screenshotDataUrl,
        proofNote: proofNote.trim(),
      });
      setActiveOrder(res.order);
      setOrders((prev) => [
        res.order,
        ...prev.filter((o) => o.orderId !== res.order.orderId),
      ]);
      setNotice(
        `Payment proof submitted for order ${res.order.orderId}. You will receive a RIVO Official message as soon as an admin verifies it.`
      );
      toast.success(
        'Submitted for Verification',
        'RIVO Official will notify you once approved.'
      );
    } catch (err: any) {
      const msg = err.message || 'Could not submit payment proof.';
      setError(msg);
      toast.error('Submission Failed', msg);
    } finally {
      setSubmittingProof(false);
    }
  };

  const handleRefreshOrderStatus = async (orderId: string) => {
    if (checkingOrder) return;
    setCheckingOrder(true);
    try {
      const res = await fetchUnifiedOrderStatus(orderId);
      setActiveOrder(res.order);
      setWallet(res.wallet);
      setOrders((prev) => [
        res.order,
        ...prev.filter((o) => o.orderId !== res.order.orderId),
      ]);
      if (res.order.status === 'APPROVED') {
        toast.success(
          'Payment Approved!',
          `+${(res.order.coins + (res.order.bonusCoins || 0)).toLocaleString()} RIVO Coins added to your wallet.`
        );
        await Promise.all([loadWallet(), refreshAccount()]);
      } else if (res.order.status === 'REJECTED') {
        toast.error(
          'Payment Rejected',
          res.order.rejectionReason || 'Please check RIVO Official messages for details.'
        );
      } else if (res.order.status === 'EXPIRED') {
        toast.error('Order Expired', 'Please create a fresh order to continue.');
      } else {
        toast.info('Status Checked', 'Your order is currently pending admin verification.');
      }
    } catch (err: any) {
      toast.error('Check Failed', err.message || 'Could not check order status.');
    } finally {
      setCheckingOrder(false);
    }
  };

  const handleGooglePlayPurchase = async (product: GooglePlayCoinProduct) => {
    if (purchasingProductId) return;
    setPurchasingProductId(product.productId);
    setError(null);
    setNotice(null);
    try {
      const result = await googlePlayBilling.purchaseCoinProduct(product);
      if (result.status === 'VERIFIED') {
        if (result.purchaseToken) {
          await verifyPlayBillingPurchase({
            orderType: 'COIN',
            productId: product.productId,
            purchaseToken: result.purchaseToken,
            orderId: result.orderId,
            idempotencyKey: `gp_${product.productId}_${Date.now()}`,
          }).catch(() => {});
        }
        setNotice(result.message);
        toast.success('RIVO Coins Added', result.message);
        await Promise.all([loadWallet(), refreshAccount()]);
      } else if (result.status === 'CANCELLED') {
        toast.info('Purchase Cancelled', result.message);
      } else {
        setError(result.message);
        toast.error('Billing Error', result.message);
      }
    } catch (err: any) {
      setError(err.message || 'Google Play Billing purchase could not be completed.');
      toast.error('Billing Error', err.message || 'Purchase failed.');
    } finally {
      setPurchasingProductId(null);
    }
  };

  const handleRestorePurchases = async () => {
    if (restoringPurchases) return;
    setRestoringPurchases(true);
    setError(null);
    setNotice(null);
    try {
      const res = await googlePlayBilling.restoreUnconsumedPurchases();
      setNotice(res.message);
      toast.info('Restore Complete', res.message);
      if (res.restoredCount > 0) {
        await Promise.all([loadWallet(), refreshAccount()]);
      }
    } catch (err: any) {
      setError(err.message || 'Could not restore Google Play purchases.');
      toast.error('Restore Failed', err.message || 'Could not restore purchases.');
    } finally {
      setRestoringPurchases(false);
    }
  };

  const handlePurchaseRing = async (ring: WeddingRingItem) => {
    setRingActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/marriage/rings/purchase', {
        method: 'POST',
        idempotencyKey: `ring_buy_${ring.ringId}_${Date.now()}`,
        body: { ringId: ring.ringId },
      });
      setNotice(`Purchased ${ring.name}! It is now added to your Wedding Ring collection.`);
      toast.success('Ring Purchased', `${ring.name} added to your collection.`);
      await Promise.all([loadRings(), loadWallet(), refreshAccount()]);
    } catch (err: any) {
      setError(err.message || 'Could not purchase wedding ring.');
      toast.error('Purchase Failed', err.message || 'Could not purchase ring.');
    } finally {
      setRingActionBusy(false);
    }
  };

  const handleEquipRing = async (ring: WeddingRingItem) => {
    setRingActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/marriage/rings/equip', {
        method: 'POST',
        body: { ringId: ring.ringId },
      });
      setNotice(`Equipped ${ring.name} for your couple profile!`);
      toast.success('Ring Equipped', `${ring.name} is now active.`);
      await Promise.all([loadRings(), refreshAccount()]);
    } catch (err: any) {
      setError(err.message || 'Could not equip wedding ring.');
      toast.error('Equip Failed', err.message || 'Could not equip ring.');
    } finally {
      setRingActionBusy(false);
    }
  };

  return (
    <div className="space-y-6 pb-28 lg:pb-12 overflow-x-hidden">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#24364A]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Go back"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-[#111A28] border border-[#24364A] flex items-center justify-center text-[#C7D0DA] hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-2xl font-bold text-white">RIVO Coins Wallet &amp; Shop</h1>
            <p className="text-xs text-[#91A1B5]">
              One unified RIVO Coins balance · Recharge Packs · VIP · Rings &amp; Frames
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 bg-[#111A28] border border-[#24364A] p-1 rounded-xl">
          {(
            [
              ['WALLET', 'RIVO Coins'],
              ['VIP', 'VIP Center'],
              ['GIFTS', 'Shop'],
            ] as [HubMode, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                mode === id ? 'bg-[#087FFF] text-white' : 'text-[#91A1B5] hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {(error || notice) && (
        <div
          className={`p-3.5 rounded-xl border text-sm flex items-center justify-between gap-3 ${
            error
              ? 'bg-red-500/10 border-red-500/30 text-red-200'
              : 'bg-[#087FFF]/15 border-[#087FFF]/40 text-[#C7D0DA]'
          }`}
        >
          <span>{error || notice}</span>
          {error ? (
            <button
              type="button"
              onClick={() => void loadWallet()}
              className="shrink-0 px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-xs font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="shrink-0 text-[#91A1B5] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* UNIFIED RIVO COINS WALLET, 6 COIN PACKS, ORDERS & LEDGER           */}
      {/* ================================================================== */}
      {mode === 'WALLET' && (
        <div className="space-y-6">
          {/* Unified Balance Hero */}
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#1A1610] via-[#11192B] to-[#0A101E] border border-[#F5C542]/40 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5 shadow-[0_14px_38px_rgba(245,197,66,0.16)]">
            <div className="pointer-events-none absolute -top-16 -left-10 w-56 h-56 rounded-full bg-[#F5C542]/14 blur-3xl" />
            <div className="relative z-10 space-y-1.5">
              <p className="text-xs font-bold uppercase tracking-wider text-[#F5C542]">
                Available RIVO Coins
              </p>
              <p
                data-rivo-coin-target="balance"
                className={`text-3xl sm:text-4xl font-display font-black font-mono-num tabular-nums text-[#F5C542] flex items-center gap-3 transition-transform duration-200 origin-left ${
                  isPulsing ? 'scale-105 brightness-110' : ''
                }`}
              >
                <CoinIcon size="lg" />
                <span>{walletLoading ? '—' : displayBalance.toLocaleString('en-IN')}</span>
              </p>
              <p className="text-xs text-[#91A1B5]">
                Earn RIVO Coins from received gifts (60%) &amp; games, or recharge below.
              </p>
            </div>

            <div className="relative z-10 grid grid-cols-2 gap-3 shrink-0">
              <div className="rounded-2xl bg-[#070B14]/85 border border-[#F5C542]/25 px-4 py-3">
                <p className="text-[11px] text-[#91A1B5]">Lifetime Recharged</p>
                <p className="text-base font-mono-num tabular-nums font-bold text-[#F5C542] mt-0.5 inline-flex items-center gap-1.5">
                  <CoinIcon size="xs" />
                  <span>{(wallet?.totalRecharged ?? 0).toLocaleString('en-IN')}</span>
                </p>
              </div>
              <div className="rounded-2xl bg-[#070B14]/85 border border-[#F5C542]/20 px-4 py-3">
                <p className="text-[11px] text-[#91A1B5]">Lifetime Spent</p>
                <p className="text-base font-mono-num tabular-nums font-bold text-[#F5C542]/90 mt-0.5 inline-flex items-center gap-1.5">
                  <CoinIcon size="xs" />
                  <span>{(wallet?.totalSpent ?? 0).toLocaleString('en-IN')}</span>
                </p>
              </div>
            </div>
          </div>

          {/* Wallet Sub-Tabs: Buy Coins | Orders | Ledger */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1.5 bg-[#111A28] border border-[#24364A] p-1 rounded-xl">
              {(
                [
                  { id: 'BUY', label: 'Buy Coins' },
                  {
                    id: 'ORDERS',
                    label:
                      activePendingCount > 0
                        ? `Orders (${activePendingCount} pending)`
                        : `Orders (${orders.length})`,
                  },
                  { id: 'LEDGER', label: `Ledger (${ledger.length})` },
                ] as { id: WalletSubTab; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setWalletTab(tab.id)}
                  className={`min-h-[36px] px-4 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    walletTab === tab.id
                      ? 'bg-[#087FFF] text-white'
                      : 'text-[#91A1B5] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {paymentMode === 'play_billing' && (
              <button
                type="button"
                disabled={restoringPurchases}
                onClick={() => void handleRestorePurchases()}
                className="min-h-[36px] px-3.5 rounded-xl bg-[#111A28] hover:bg-[#17253B] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-[#38B6FF] ${restoringPurchases ? 'animate-spin' : ''}`}
                />
                <span>{restoringPurchases ? 'Restoring...' : 'Restore Purchases'}</span>
              </button>
            )}
          </div>

          {/* TAB 1: BUY RIVO COINS — 7 TIER PACK GRID (2 COLUMNS; ODD LAST CARD SPANS BOTH) */}
          {walletTab === 'BUY' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  {paymentMode === 'play_billing' ? (
                    <Smartphone className="w-4 h-4 text-[#38B6FF]" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-[#38B6FF]" />
                  )}
                  <span>Select a RIVO Coins Pack</span>
                </h2>
                <span className="text-xs text-[#91A1B5]">
                  {paymentMode === 'play_billing'
                    ? 'Google Play Billing · Instant verified credit'
                    : 'Scan QR & submit UTR · Verified by RIVO Admin'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3.5 sm:gap-5">
                {packs.map((pack, idx) => {
                  const isBusy =
                    creatingPackId === pack.id || purchasingProductId === pack.productId;
                  const isTopPack = Boolean(pack.animatedBorder);
                  const isFullSpanLast =
                    packs.length % 2 === 1 && idx === packs.length - 1;
                  const packTag = getPackAchievementTagForPack(pack);
                  const coinsPerInrLine = formatCoinsPerInrLine(pack);

                  return (
                    <div
                      key={pack.id}
                      className={`relative rounded-3xl p-[1.5px] transition-transform duration-200 hover:-translate-y-1 ${
                        isFullSpanLast ? 'col-span-2' : ''
                      } ${
                        isTopPack
                          ? 'bg-gradient-to-br from-[#FEF08A] via-[#F5C451] via-50% to-[#EA580C] shadow-[0_18px_46px_rgba(245,196,81,0.34)]'
                          : 'bg-transparent'
                      }`}
                    >
                      {/* Animated Gold Border Aura for VIP Choice & Best Value Packs */}
                      {isTopPack && (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute -inset-[1px] rounded-3xl bg-gradient-to-r from-[#FDE68A]/70 via-[#F59E0B]/40 to-[#FDE68A]/70 blur-[5px] opacity-65 animate-pulse"
                        />
                      )}

                      <div
                        className={`relative h-full rounded-[22px] bg-gradient-to-b from-[#131F36] via-[#0E1729] to-[#09101E] border ${pack.tierBorderClass} ${
                          isTopPack ? 'border-transparent' : pack.tierGlowClass
                        } p-3.5 sm:p-5 flex flex-col justify-between gap-3 overflow-hidden`}
                      >
                        {/* Ambient Glow Behind Artwork */}
                        <div
                          className={`pointer-events-none absolute -top-10 left-1/2 -translate-x-1/2 w-36 h-36 rounded-full blur-3xl ${
                            isTopPack ? 'opacity-45 bg-[#F5C542]' : 'opacity-28 bg-[#F5C542]'
                          }`}
                        />

                        {/* Top Row: Tag Badge */}
                        <div className="relative z-10 flex items-start justify-between gap-1.5 min-h-[24px]">
                          {pack.badge ? (
                            <span
                              className={`px-2.5 py-0.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wide whitespace-nowrap ${
                                isTopPack
                                  ? 'bg-gradient-to-r from-[#FDE68A] to-[#F59E0B] text-[#1A0D02]'
                                  : pack.badge === 'Popular'
                                    ? 'bg-cyan-400/20 border border-cyan-300/45 text-cyan-200'
                                    : 'bg-fuchsia-500/20 border border-fuchsia-300/45 text-fuchsia-200'
                              }`}
                            >
                              {pack.badge}
                            </span>
                          ) : (
                            <span />
                          )}
                        </div>

                        {/* Pack Body (Centered for standard cards, spacious showcase for full-span last card) */}
                        <div
                          className={`relative z-10 flex ${
                            isFullSpanLast
                              ? 'flex-col sm:flex-row sm:items-center sm:justify-center sm:gap-6'
                              : 'flex-col items-center'
                          } gap-2.5`}
                        >
                          {/* Pack 512px WebP Artwork */}
                          <div className="flex items-center justify-center py-1 shrink-0">
                            <img
                              src={pack.imageUrl}
                              alt={pack.label}
                              loading="lazy"
                              className={`${
                                isFullSpanLast
                                  ? 'w-28 h-28 sm:w-36 sm:h-36'
                                  : 'w-24 h-24 sm:w-32 sm:h-32'
                              } object-contain drop-shadow-[0_12px_22px_rgba(0,0,0,0.6)] transition-transform duration-300 hover:scale-105`}
                            />
                          </div>

                          {/* Full Pack Name (never truncated), Total Coins, Value Line & Tag Perk */}
                          <div
                            className={`space-y-1.5 ${
                              isFullSpanLast ? 'text-center sm:text-left' : 'text-center'
                            }`}
                          >
                            <h3 className="text-sm sm:text-base font-display font-bold text-white leading-snug whitespace-normal break-words">
                              {pack.label}
                            </h3>
                            <div
                              className={`flex items-center ${
                                isFullSpanLast ? 'justify-center sm:justify-start' : 'justify-center'
                              } gap-1.5 font-mono-num tabular-nums font-black ${
                                isFullSpanLast ? 'text-2xl sm:text-3xl' : 'text-lg sm:text-2xl'
                              } text-[#F5C542]`}
                            >
                              <CoinIcon size="md" />
                              <span>{pack.coins.toLocaleString('en-IN')}</span>
                            </div>
                            <p className="text-[11px] font-mono-num tabular-nums text-[#9FB0C7]">
                              {coinsPerInrLine}
                            </p>
                            {packTag && (
                              <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#F5C451]/15 border border-[#F5C451]/50 text-[#FDE68A] text-[10px] font-bold">
                                <Crown className="w-3 h-3 text-[#F5C451] shrink-0" />
                                <span className="whitespace-normal">
                                  {packTag.name} Tag · {packTag.durationDays} days
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Gradient Buy Button */}
                        <button
                          type="button"
                          disabled={Boolean(creatingPackId) || Boolean(purchasingProductId)}
                          onClick={() => void handleSelectPack(pack)}
                          className={`relative z-10 w-full min-h-[42px] rounded-2xl bg-gradient-to-r ${pack.buttonGradientClass} text-xs sm:text-sm font-extrabold font-mono-num shadow-lg hover:brightness-110 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-55`}
                        >
                          {isBusy
                            ? 'Opening...'
                            : `₹${pack.priceInr.toLocaleString('en-IN')}`}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: ORDER HISTORY */}
          {walletTab === 'ORDERS' && (
            <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#38B6FF]" />
                  <span>Payment Orders</span>
                </h3>
                <button
                  type="button"
                  onClick={() => void loadWallet()}
                  className="px-3 py-1.5 rounded-lg bg-[#0B1220] border border-[#24364A] text-xs text-[#C7D0DA] hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh</span>
                </button>
              </div>

              {orders.length === 0 ? (
                <p className="text-xs text-[#91A1B5] py-6 text-center">
                  Your RIVO Coins and VIP payment orders will appear here with live verification status.
                </p>
              ) : (
                <div className="space-y-3">
                  {orders.map((ord) => {
                    const st = getOrderStatusMeta(ord.status);
                    return (
                      <div
                        key={ord.orderId}
                        className="rounded-2xl bg-[#070B14] border border-[#24364A] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-white text-sm">
                              {ord.itemLabel}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold uppercase ${st.chipClass}`}
                            >
                              {st.label}
                            </span>
                          </div>
                          <p className="font-mono-num tabular-nums text-[#C7D0DA] flex flex-wrap items-center gap-1.5">
                            <span>₹{ord.amountInr.toLocaleString('en-IN')}</span>
                            {ord.orderType === 'COIN' && ord.coins + (ord.bonusCoins || 0) > 0 ? (
                              <span className="inline-flex items-center gap-1 text-[#F5C542] font-bold">
                                <span>·</span>
                                <CoinIcon size="xs" />
                                <span>{(ord.coins + (ord.bonusCoins || 0)).toLocaleString('en-IN')}</span>
                              </span>
                            ) : ord.vipDurationDays ? (
                              <span>· {ord.vipDurationDays} days VIP</span>
                            ) : null}
                          </p>
                          <p className="font-mono-num text-[11px] text-[#91A1B5] break-all">
                            Order {ord.orderId}
                            {ord.utrNumber ? ` · UTR: ${ord.utrNumber}` : ''}
                            {' · '}
                            {new Date(ord.createdAt).toLocaleString('en-IN')}
                          </p>
                          {ord.status === 'REJECTED' && ord.rejectionReason && (
                            <p className="text-rose-300 text-[11px]">
                              Reason: {ord.rejectionReason}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {ord.status === 'PENDING' && paymentMode === 'upi_admin' && (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveOrder(ord);
                                setActiveQrDataUrl(null);
                                setUtrInput(ord.utrNumber || '');
                                setProofNote(ord.proofNote || '');
                                setScreenshotDataUrl(null);
                                setScreenshotName(null);
                              }}
                              className="px-3.5 py-2 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] text-white font-semibold cursor-pointer"
                            >
                              Enter UTR
                            </button>
                          )}
                          {(ord.status === 'PENDING' || ord.status === 'PENDING_VERIFICATION') && (
                            <button
                              type="button"
                              onClick={() => void handleRefreshOrderStatus(ord.orderId)}
                              className="px-3 py-2 rounded-xl bg-[#111A28] border border-[#24364A] text-[#38B6FF] hover:text-white font-semibold cursor-pointer"
                            >
                              Check Status
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: COIN LEDGER */}
          {walletTab === 'LEDGER' && (
            <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-[#38B6FF]" />
                  <span>RIVO Coins Ledger</span>
                </h3>
                <span className="text-xs font-mono-num text-[#91A1B5]">
                  {ledger.length} entries
                </span>
              </div>

              {walletLoading ? (
                <div className="space-y-2">
                  <div className="h-14 rounded-xl bg-[#070A10] animate-pulse" />
                  <div className="h-14 rounded-xl bg-[#070A10] animate-pulse" />
                </div>
              ) : ledger.length === 0 ? (
                <p className="text-xs text-[#91A1B5] py-6 text-center">
                  Every RIVO Coins top-up, gift reward, game prize, and spend is permanently recorded here.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-[480px] overflow-y-auto">
                  {ledger.map((entry) => (
                    <div
                      key={entry.id}
                      className="p-3.5 rounded-xl bg-[#070B14] border border-[#24364A] flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="text-white font-semibold truncate">{entry.description}</p>
                        <p className="text-[11px] text-[#91A1B5] font-mono-num tabular-nums mt-0.5 flex flex-wrap items-center gap-1">
                          <span>{entry.type} · Bal:</span>
                          <CoinIcon size="xs" />
                          <span className="text-[#F5C542]/90 font-semibold">
                            {entry.balanceAfter.toLocaleString('en-IN')}
                          </span>
                          <span>· {new Date(entry.time).toLocaleString('en-IN')}</span>
                        </p>
                      </div>
                      <span
                        className={`font-mono-num tabular-nums font-bold text-sm shrink-0 inline-flex items-center gap-1 ${
                          entry.amount >= 0 ? 'text-[#F5C542]' : 'text-[#E5B95C]/80'
                        }`}
                      >
                        <CoinIcon size="xs" />
                        <span>
                          {entry.amount >= 0 ? '+' : ''}
                          {entry.amount.toLocaleString('en-IN')}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* VIP CENTER                                                         */}
      {/* ================================================================== */}
      {mode === 'VIP' && <VipCenterScreen embedded />}

      {/* ================================================================== */}
      {/* SHOP: FRAMES | ENTRANCES | BACKGROUNDS | BUBBLES | RINGS | MY ITEMS */}
      {/* ================================================================== */}
      {mode === 'GIFTS' && (() => {
        const shopTabs: { id: ShopSubTab; label: string }[] = [
          { id: 'FRAMES', label: framesCount > 0 ? `Frames` : 'Frames' },
          { id: 'ENTRANCES', label: 'Entrances' },
          { id: 'BACKGROUNDS', label: 'Backgrounds' },
          { id: 'BUBBLES', label: bubblesCount > 0 ? 'Bubbles' : 'Bubbles' },
          { id: 'RINGS', label: 'Rings' },
          { id: 'MY_ITEMS', label: 'My Items' },
        ];
        const activeShopTab: ShopSubTab = shopTabs.some((t) => t.id === shopTab)
          ? shopTab
          : 'FRAMES';
        return (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 bg-[#111A28] border border-[#24364A] p-1 rounded-xl overflow-x-auto max-w-full">
              {shopTabs.map((tab) => {
                const active = activeShopTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setShopTab(tab.id)}
                    className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                      active
                        ? tab.id === 'RINGS'
                          ? 'bg-gradient-to-r from-[#7C3AED] to-[#087FFF] text-white'
                          : tab.id === 'FRAMES'
                            ? 'bg-gradient-to-r from-[#087FFF] to-[#38B6FF] text-white'
                            : tab.id === 'ENTRANCES'
                              ? 'bg-gradient-to-r from-[#D99B26] to-[#F5C451] text-[#070A10]'
                              : tab.id === 'BACKGROUNDS'
                                ? 'bg-gradient-to-r from-[#0EA5E9] to-[#6366F1] text-white'
                                : tab.id === 'BUBBLES'
                                  ? 'bg-gradient-to-r from-[#087FFF] to-[#6D28D9] text-white'
                                  : 'bg-[#087FFF] text-white'
                        : 'text-[#91A1B5] hover:text-white'
                    }`}
                  >
                    {tab.id === 'FRAMES' && <Sparkles className="w-3.5 h-3.5" />}
                    {tab.id === 'ENTRANCES' && <Film className="w-3.5 h-3.5" />}
                    {tab.id === 'BACKGROUNDS' && <ImageIcon className="w-3.5 h-3.5" />}
                    {tab.id === 'BUBBLES' && <MessageSquare className="w-3.5 h-3.5" />}
                    {tab.id === 'RINGS' && <Gem className="w-3.5 h-3.5" />}
                    {tab.id === 'MY_ITEMS' && <Package className="w-3.5 h-3.5" />}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 rounded-xl bg-[#111A28] border border-[#F5C542]/35 px-3.5 py-2 text-xs">
              <CoinIcon size="sm" />
              <span className="font-mono-num tabular-nums font-bold text-[#F5C542]">
                {displayBalance.toLocaleString('en-IN')}
              </span>
              <button
                type="button"
                onClick={() => setMode('WALLET')}
                className="ml-1 text-[11px] font-semibold text-[#38B6FF] hover:text-white cursor-pointer"
              >
                + Recharge
              </button>
            </div>
          </div>

          {activeShopTab === 'FRAMES' && (
            <AnimatedFramesSection
              mode="SHOP"
              onNeedCoins={() => setMode('WALLET')}
              onNeedVipRenew={() => setMode('VIP')}
              onCountLoaded={setFramesCount}
              onChanged={() => {
                void loadWallet();
              }}
            />
          )}

          {activeShopTab === 'ENTRANCES' && (
            <ShopEntrancesSection
              onNeedCoins={() => setMode('WALLET')}
              onChanged={() => {
                void loadWallet();
              }}
            />
          )}

          {activeShopTab === 'BACKGROUNDS' && (
            <ShopWallpapersSection
              onNeedCoins={() => setMode('WALLET')}
              onChanged={() => {
                void loadWallet();
              }}
            />
          )}

          {activeShopTab === 'BUBBLES' && (
            <ChatBubblesSection
              initialView="SHOP"
              hideViewTabs
              onNeedCoins={() => setMode('WALLET')}
              onNeedVipRenew={() => setMode('VIP')}
              onCountLoaded={setBubblesCount}
              onChanged={() => {
                void loadWallet();
              }}
            />
          )}

          {activeShopTab === 'RINGS' && (
            <div className="space-y-4 w-full min-w-0">
              <div className="rounded-2xl bg-[#0D1627] border border-[#22324A] p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <h2 className="text-sm sm:text-lg font-bold text-white flex items-center gap-2">
                    <Gem className="w-4 h-4 text-[#F5C451] shrink-0" />
                    <span>RIVO Premium Wedding Ring Collection</span>
                  </h2>
                  <p className="text-[11px] sm:text-xs text-[#91A1B5]">
                    Tap any ring to preview, purchase with RIVO Coins, or equip for your marriage.
                  </p>
                </div>
                <span className="text-xs font-mono-num font-semibold text-[#F5C451] shrink-0">
                  {ownedRingIds.length} / {rings.length} Owned
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 sm:gap-3.5 w-full">
                {rings.map((ring) => {
                  const isOwned = ownedRingIds.includes(ring.ringId);
                  const isEquipped = equippedRingId === ring.ringId;
                  return (
                    <button
                      key={ring.ringId}
                      type="button"
                      onClick={() => setPreviewRing(ring)}
                      className={`group relative min-w-0 w-full rounded-2xl px-2 pt-3 pb-2.5 sm:px-3.5 sm:pt-4 sm:pb-3.5 border text-center flex flex-col items-center transition-colors active:scale-[0.98] cursor-pointer ${
                        isEquipped
                          ? 'bg-[#0F1B30] border-[#F5C451]/80'
                          : isOwned
                            ? 'bg-[#0D1627] border-emerald-500/45 hover:bg-[#111D33] hover:border-[#38B6FF]/65'
                            : 'bg-[#0C1424] border-[#1E2E47] hover:bg-[#101B30] hover:border-[#38B6FF]/50'
                      }`}
                    >
                      <span className="absolute top-2 right-2 z-10 flex items-center justify-center">
                        {isEquipped ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#F5C451]" aria-label="Equipped" />
                        ) : isOwned ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" aria-label="Owned" />
                        ) : (
                          <Lock className="w-3 h-3 text-[#64748B]" aria-label="Locked" />
                        )}
                      </span>

                      <div className="w-full aspect-square max-w-[74px] min-[380px]:max-w-[82px] sm:max-w-[96px] mx-auto mt-1 mb-2 flex items-center justify-center p-1 overflow-hidden">
                        <RingCollectionArtwork
                          ring={ring}
                          size="fluid"
                          className="group-hover:scale-105 transition-transform duration-200"
                        />
                      </div>

                      <div className="w-full min-w-0 min-h-[2.125rem] sm:min-h-[2.35rem] flex items-center justify-center px-0.5">
                        <p className="text-[11px] sm:text-xs font-semibold text-white leading-tight line-clamp-2 text-center break-words">
                          {ring.name}
                        </p>
                      </div>

                      <div className="mt-1.5 w-full flex items-center justify-center gap-1 whitespace-nowrap font-mono-num tabular-nums text-[10px] sm:text-xs font-bold text-[#F5C542]">
                        <CoinIcon size="xs" />
                        <span className="truncate">
                          {ring.priceCoins.toLocaleString('en-IN')}
                        </span>
                      </div>

                      <p
                        className={`mt-1.5 text-[9px] sm:text-[10px] font-semibold uppercase tracking-wider leading-none ${
                          isEquipped
                            ? 'text-[#F5C451]'
                            : isOwned
                              ? 'text-emerald-400'
                              : 'text-[#8A9BB2]'
                        }`}
                      >
                        {isEquipped ? 'Active Ring' : isOwned ? 'Owned' : 'Not Owned'}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeShopTab === 'MY_ITEMS' && (
            <ShopMyItemsSection
              onBrowseTab={(tab) => setShopTab(tab)}
              onNeedCoins={() => setMode('WALLET')}
              onChanged={() => {
                void loadWallet();
                void loadRings();
              }}
            />
          )}
        </div>
        );
      })()}

      {/* ================================================================== */}
      {/* UPI_ADMIN CHECKOUT MODAL (STRICTLY QR ONLY — ZERO UPI ID / PHONE)  */}
      {/* ================================================================== */}
      {activeOrder && paymentMode === 'upi_admin' && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => {
            if (!submittingProof) {
              setActiveOrder(null);
              setActiveQrDataUrl(null);
            }
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-3xl bg-[#0D1627] border border-[#087FFF]/50 p-5 sm:p-6 space-y-5 shadow-2xl my-auto"
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                {activeOrder.status === 'APPROVED' ? (
                  <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />
                ) : activeOrder.status === 'REJECTED' || activeOrder.status === 'EXPIRED' ? (
                  <XCircle className="w-6 h-6 text-rose-400 shrink-0" />
                ) : (
                  <QrCode className="w-6 h-6 text-[#38B6FF] shrink-0" />
                )}
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-white">
                    {activeOrder.status === 'APPROVED'
                      ? 'Payment Approved'
                      : activeOrder.status === 'PENDING_VERIFICATION'
                        ? 'Pending Admin Verification'
                        : activeOrder.status === 'REJECTED'
                          ? 'Payment Rejected'
                          : activeOrder.status === 'EXPIRED'
                            ? 'Order Expired'
                            : 'Complete Payment'}
                  </h3>
                  <p className="text-xs text-[#91A1B5] inline-flex items-center gap-1.5 font-mono-num tabular-nums">
                    <span>{activeOrder.itemLabel} ·</span>
                    <CoinIcon size="xs" />
                    <span className="text-[#F5C542] font-bold">
                      {(activeOrder.coins + (activeOrder.bonusCoins || 0)).toLocaleString('en-IN')} RIVO Coins
                    </span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveOrder(null);
                  setActiveQrDataUrl(null);
                }}
                aria-label="Close payment modal"
                className="w-8 h-8 rounded-full bg-[#111A28] border border-[#24364A] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* PENDING: QR IMAGE ONLY + UTR & OPTIONAL SCREENSHOT SUBMISSION */}
            {activeOrder.status === 'PENDING' && (
              <div className="grid md:grid-cols-12 gap-5 items-start">
                {/* STRICT QR-ONLY CARD: NO UPI ID, NO PHONE NUMBER, NO NUMBER TEXT UNDER QR */}
                <div className="md:col-span-5 flex flex-col items-center rounded-2xl bg-[#070B14] border border-[#24364A] p-4 space-y-4">
                  {activeQrDataUrl ? (
                    <div className="p-3 rounded-2xl bg-white shadow-lg">
                      <img
                        src={activeQrDataUrl}
                        alt="Scan QR code to pay"
                        className="w-48 h-48 block select-none"
                      />
                    </div>
                  ) : (
                    <div className="w-48 h-48 rounded-2xl bg-[#111A28] border border-[#24364A] flex flex-col items-center justify-center text-center p-4 text-xs text-[#91A1B5]">
                      <QrCode className="w-8 h-8 text-[#38B6FF] mb-2" />
                      <span>Already paid? Enter your UTR reference on the right.</span>
                    </div>
                  )}

                  <div className="w-full space-y-1.5 text-xs pt-1 border-t border-[#24364A]">
                    <div className="flex items-center justify-between">
                      <span className="text-[#91A1B5]">Amount</span>
                      <span className="font-mono-num font-extrabold text-base text-white">
                        ₹{activeOrder.amountInr.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#91A1B5]">Order ID</span>
                      <span className="font-mono-num font-semibold text-[#38B6FF] truncate">
                        {activeOrder.orderId}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#91A1B5]">Expires in</span>
                      <span className="font-mono-num font-bold text-amber-300">
                        {formatCountdown(activeOrder.expiresAt, clockMs)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* UTR + OPTIONAL SCREENSHOT PROOF FORM */}
                <form onSubmit={handleSubmitUtr} className="md:col-span-7 space-y-3.5">
                  <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-3.5 text-xs space-y-1">
                    <p className="font-semibold text-white">How to complete</p>
                    <p className="text-[#91A1B5] leading-relaxed">
                      1. Scan the QR code and pay the exact amount of{' '}
                      <strong className="text-white">
                        ₹{activeOrder.amountInr.toLocaleString('en-IN')}
                      </strong>
                      .<br />
                      2. Enter your 12-digit UTR / transaction reference below and submit for admin verification.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#C7D0DA] mb-1">
                      UTR / Transaction Reference Number *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={10}
                      maxLength={22}
                      value={utrInput}
                      onChange={(e) =>
                        setUtrInput(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase())
                      }
                      placeholder="Enter 10–22 character UTR number"
                      className="w-full h-11 px-3.5 rounded-xl bg-[#070B14] border border-[#24364A] focus:border-[#087FFF] focus:outline-none text-sm font-mono-num uppercase text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#C7D0DA] mb-1">
                      Payment Screenshot (Optional, max 2 MB)
                    </label>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleScreenshotChange}
                      className="hidden"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[40px] px-3.5 rounded-xl bg-[#111A28] hover:bg-[#17253B] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] inline-flex items-center gap-2 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#38B6FF]" />
                        <span>{screenshotName ? 'Change Screenshot' : 'Upload Screenshot'}</span>
                      </button>
                      {screenshotName && (
                        <div className="flex items-center gap-1.5 text-xs text-emerald-300 min-w-0">
                          <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{screenshotName}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setScreenshotDataUrl(null);
                              setScreenshotName(null);
                            }}
                            className="text-[#91A1B5] hover:text-white cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#C7D0DA] mb-1">
                      Optional Note
                    </label>
                    <input
                      type="text"
                      maxLength={180}
                      value={proofNote}
                      onChange={(e) => setProofNote(e.target.value)}
                      placeholder="Optional note for admin review"
                      className="w-full h-10 px-3.5 rounded-xl bg-[#070B14] border border-[#24364A] focus:border-[#087FFF] focus:outline-none text-xs text-white"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submittingProof || utrInput.trim().length < 10}
                    className="w-full min-h-[44px] rounded-xl rivo-electric-gradient text-white text-sm font-bold cursor-pointer disabled:opacity-50"
                  >
                    {submittingProof ? 'Submitting Proof...' : 'Submit UTR for Verification'}
                  </button>
                </form>
              </div>
            )}

            {/* PENDING VERIFICATION */}
            {activeOrder.status === 'PENDING_VERIFICATION' && (
              <div className="rounded-2xl bg-sky-500/10 border border-sky-400/35 p-5 space-y-4">
                <div className="space-y-1.5">
                  <p className="text-sm font-bold text-sky-200">
                    Payment Submitted — Awaiting Admin Verification
                  </p>
                  <p className="text-xs text-[#C7D0DA]">
                    Order <span className="font-mono-num text-white">{activeOrder.orderId}</span> ·
                    UTR <span className="font-mono-num text-[#38B6FF]">{activeOrder.utrNumber}</span> ·
                    ₹{activeOrder.amountInr.toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-[#91A1B5]">
                    Only an authorized RIVO Admin can verify and approve payments. Your RIVO Coins will be credited automatically and confirmed in your RIVO Official chat once approved.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={checkingOrder}
                    onClick={() => void handleRefreshOrderStatus(activeOrder.orderId)}
                    className="min-h-[40px] px-4 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${checkingOrder ? 'animate-spin' : ''}`} />
                    <span>{checkingOrder ? 'Checking...' : 'Check Status'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveOrder(null);
                      setActiveQrDataUrl(null);
                      setWalletTab('ORDERS');
                    }}
                    className="min-h-[40px] px-4 rounded-xl bg-[#111A28] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white cursor-pointer"
                  >
                    View My Orders
                  </button>
                </div>
              </div>
            )}

            {/* APPROVED */}
            {activeOrder.status === 'APPROVED' && (
              <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/35 p-5 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-sm font-bold text-[#F5C542] font-mono-num tabular-nums inline-flex items-center gap-1.5">
                    <CoinIcon size="sm" />
                    <span>+{(activeOrder.coins + (activeOrder.bonusCoins || 0)).toLocaleString('en-IN')} RIVO Coins Added!</span>
                  </p>
                  <p className="text-xs text-[#C7D0DA] font-mono-num">
                    Order {activeOrder.orderId} · ₹{activeOrder.amountInr.toLocaleString('en-IN')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveOrder(null);
                    setActiveQrDataUrl(null);
                  }}
                  className="min-h-[40px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#070A10] text-xs font-bold cursor-pointer"
                >
                  Done
                </button>
              </div>
            )}

            {/* REJECTED OR EXPIRED */}
            {(activeOrder.status === 'REJECTED' || activeOrder.status === 'EXPIRED') && (
              <div className="rounded-2xl bg-rose-500/10 border border-rose-400/35 p-5 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-sm font-bold text-rose-300">
                    {activeOrder.status === 'EXPIRED' ? 'Order Timed Out' : 'Order Rejected'}
                  </p>
                  <p className="text-xs text-[#C7D0DA]">
                    {activeOrder.rejectionReason || 'No RIVO Coins were credited for this order.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveOrder(null);
                    setActiveQrDataUrl(null);
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] text-white text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* WEDDING RING PREVIEW, PURCHASE & EQUIP MODAL */}
      {previewRing && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewRing(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-[#0D1627] border border-[#24364A] p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-[#F5C451]">
                  {previewRing.tier} Ring
                </p>
                <h3 className="text-xl font-display font-bold text-white">{previewRing.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewRing(null)}
                aria-label="Close ring preview"
                className="w-8 h-8 rounded-full bg-[#111A28] border border-[#24364A] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col items-center py-2 space-y-3">
              <div className="w-36 h-36 flex items-center justify-center p-2">
                <RingCollectionArtwork ring={previewRing} size="fluid" />
              </div>
              <p className="text-xs text-[#C7D0DA] text-center">{previewRing.description}</p>
              <div className="inline-flex items-center gap-2 text-sm font-mono-num tabular-nums font-bold text-[#F5C542]">
                <CoinIcon size="sm" />
                <span>{previewRing.priceCoins.toLocaleString('en-IN')} RIVO Coins</span>
              </div>
            </div>

            {(() => {
              const isOwned = ownedRingIds.includes(previewRing.ringId);
              const isEquipped = equippedRingId === previewRing.ringId;
              const canAfford = (wallet?.balance ?? 0) >= previewRing.priceCoins;
              return (
                <div className="space-y-2.5">
                  {!isOwned ? (
                    <>
                      <button
                        type="button"
                        disabled={ringActionBusy || !canAfford}
                        onClick={() => void handlePurchaseRing(previewRing)}
                        className="w-full min-h-[46px] rounded-2xl rivo-electric-gradient disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
                      >
                        {ringActionBusy
                          ? 'Purchasing...'
                          : canAfford
                            ? `Purchase Ring · ${previewRing.priceCoins.toLocaleString('en-IN')} RIVO Coins`
                            : 'Insufficient RIVO Coins'}
                      </button>
                      {!canAfford && (
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewRing(null);
                            setMode('WALLET');
                          }}
                          className="w-full min-h-[40px] rounded-xl bg-[#111A28] border border-[#087FFF]/50 text-[#38B6FF] text-xs font-semibold cursor-pointer"
                        >
                          Buy RIVO Coins
                        </button>
                      )}
                    </>
                  ) : isEquipped ? (
                    <div className="w-full min-h-[44px] rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center justify-center gap-2">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Currently Equipped on Your Couple Profile</span>
                    </div>
                  ) : hasActiveMarriage ? (
                    <button
                      type="button"
                      disabled={ringActionBusy}
                      onClick={() => void handleEquipRing(previewRing)}
                      className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#F59E0B] text-white text-sm font-bold cursor-pointer"
                    >
                      {ringActionBusy ? 'Equipping...' : 'Equip as Active Marriage Ring'}
                    </button>
                  ) : (
                    <div className="rounded-xl bg-[#090E1B] border border-[#24364A] p-3 text-[11px] text-[#91A1B5] text-center">
                      Owned! Marriage rings can be equipped once your marriage proposal is accepted in Marriage Hall.
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
