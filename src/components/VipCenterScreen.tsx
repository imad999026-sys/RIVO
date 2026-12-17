import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Crown,
  Gift,
  Image as ImageIcon,
  Lock,
  Palette,
  Play,
  QrCode,
  Receipt,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest, rivoSocket } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  getEffectiveVipLevel,
  hasActiveVip,
  type PaymentMode,
} from '../config/economyConfig';
import {
  createUnifiedOrder,
  fetchMyUnifiedOrders,
  initializePaymentGateway,
  submitOrderUtrProof,
  verifyPlayBillingPurchase,
} from '../services/paymentGateway';
import { VipBadge } from './VipBadge';
import { RivoUsername } from './RivoBrand';
import { CoinIcon } from './CoinIcon';
import { RoomEntranceBanner } from './RoomEntranceBanner';
import type {
  GiftTransaction,
  PaymentMethod,
  RoomEntranceEvent,
  UnifiedPaymentOrder,
  VipNameColorOption,
  VipPaymentRecord,
  VipProgressionSummary,
  VipSubscriptionPlan,
  VipSubscriptionRecord,
  VipTierConfig,
} from '../types/rivo';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

interface VipApiResponse {
  plans: VipSubscriptionPlan[];
  tiers: VipTierConfig[];
  progression: VipProgressionSummary;
  currentVipLevel: number;
  vipPoints: number;
  vipCoinRemainder: number;
  vipStartedAt: string | null;
  vipExpiresAt: string | null;
  vipSubscriptionStatus: 'ACTIVE' | 'EXPIRED' | 'NONE';
  vipActivePlanId: string | null;
  remainingMs: number;
  subscriptions: VipSubscriptionRecord[];
  payments: VipPaymentRecord[];
  giftContributionHistory: GiftTransaction[];
  paymentMethods: PaymentMethod[];
  razorpayConfigured: boolean;
  razorpayKeyId: string | null;
  ownedCosmetics: string[];
  nameColorOptions?: VipNameColorOption[];
  currentNameColor?: string;
}

function formatRemainingDuration(expiresAt: string | null): string {
  if (!expiresAt) return 'Not Active';
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Expired';
  const days = Math.floor(diffMs / 86_400_000);
  const hours = Math.floor((diffMs % 86_400_000) / 3_600_000);
  const mins = Math.floor((diffMs % 3_600_000) / 60_000);
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${mins}m left`;
  return `${Math.max(1, mins)}m left`;
}

export function VipCenterScreen({
  onBack,
  embedded = false,
}: {
  onBack?: () => void;
  embedded?: boolean;
}) {
  const { rivoUser, refreshAccount } = useAuth();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<VipApiResponse | null>(null);
  const [animatedPct, setAnimatedPct] = useState<number>(0);
  const [previewEntrance, setPreviewEntrance] = useState<RoomEntranceEvent | null>(null);

  // INR Subscription checkout state
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('upi_admin');
  const [selectedPlan, setSelectedPlan] = useState<VipSubscriptionPlan | null>(null);
  const [activeVipOrder, setActiveVipOrder] = useState<UnifiedPaymentOrder | null>(null);
  const [vipOrders, setVipOrders] = useState<UnifiedPaymentOrder[]>([]);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [utrNumber, setUtrNumber] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | null>(null);
  const [screenshotName, setScreenshotName] = useState<string | null>(null);
  const [clockMs, setClockMs] = useState<number>(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedNameColor, setSelectedNameColor] = useState<string>(
    rivoUser?.nameColor || '#FFFFFF'
  );
  const [savingNameColor, setSavingNameColor] = useState(false);

  const loadVipCenter = useCallback(async () => {
    if (!rivoUser?.uid) {
      setLoading(false);
      return;
    }
    try {
      const [res, gwInit, myVipOrders] = await Promise.all([
        apiRequest<VipApiResponse>('/api/vip'),
        initializePaymentGateway(),
        fetchMyUnifiedOrders('VIP').catch(() => [] as UnifiedPaymentOrder[]),
      ]);
      setData(res);
      setPaymentMode(gwInit.paymentMode);
      setVipOrders(myVipOrders);
      if (res.currentNameColor) {
        setSelectedNameColor(res.currentNameColor);
      }
      setError(null);
    } catch (err: any) {
      if (err?.isNotFound || err?.status === 404 || err?.isEndpointMissing) {
        setError(null);
      } else {
        setError(err.message || 'Could not load VIP Center.');
      }
    } finally {
      setLoading(false);
    }
  }, [rivoUser?.uid]);

  const handleSaveVipNameColor = async () => {
    setSavingNameColor(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/profile', {
        method: 'PATCH',
        body: { nameColor: selectedNameColor },
      });
      await Promise.all([refreshAccount(), loadVipCenter()]);
      setNotice('VIP Nickname Colour updated! Synced across your profile, voice rooms, and chats.');
    } catch (err: any) {
      setError(err.message || 'Could not update nickname colour.');
    } finally {
      setSavingNameColor(false);
    }
  };

  useEffect(() => {
    if (!rivoUser?.uid) return;
    void loadVipCenter();
  }, [rivoUser?.uid, loadVipCenter]);

  useEffect(() => {
    if (!activeVipOrder || activeVipOrder.status !== 'PENDING') return undefined;
    const t = window.setInterval(() => setClockMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [activeVipOrder]);

  useEffect(() => {
    const unsub = rivoSocket.subscribe((msg) => {
      if (msg.type === 'order:updated' && msg.order?.orderType === 'VIP') {
        const updated = msg.order as UnifiedPaymentOrder;
        setVipOrders((prev) => [
          updated,
          ...prev.filter((o) => o.orderId !== updated.orderId),
        ]);
        setActiveVipOrder((curr) =>
          curr && curr.orderId === updated.orderId ? updated : curr
        );
        if (updated.status === 'APPROVED') {
          void Promise.all([refreshAccount(), loadVipCenter()]);
        }
      } else if (msg.type === 'vip:updated') {
        void loadVipCenter();
      }
    });
    return unsub;
  }, [loadVipCenter, refreshAccount]);

  useEffect(() => {
    if (!data?.progression) return;
    const timer = window.setTimeout(() => {
      setAnimatedPct(data.progression.progressPct);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [data?.progression]);

  const handleSelectPlanForCheckout = async (plan: VipSubscriptionPlan) => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (paymentMode === 'play_billing') {
        await verifyPlayBillingPurchase({
          orderType: 'VIP',
          productId: plan.id,
          purchaseToken: `gp_vip_${plan.id}_${Date.now()}`,
          idempotencyKey: `gp_vip_${plan.id}_${Date.now()}`,
        });
        setNotice(`Verified Play Billing purchase! Your ${plan.label} VIP plan is now active.`);
        await Promise.all([refreshAccount(), loadVipCenter()]);
        return;
      }

      const res = await createUnifiedOrder({
        orderType: 'VIP',
        itemId: plan.id,
        idempotencyKey: `vip_ord_${plan.id}_${Date.now()}`,
      });
      setSelectedPlan(plan);
      setActiveVipOrder(res.order);
      setQrDataUrl(res.qrDataUrl);
      setUtrNumber('');
      setProofNote('');
      setScreenshotDataUrl(null);
      setScreenshotName(null);
      setClockMs(Date.now());
      setVipOrders((prev) => [
        res.order,
        ...prev.filter((o) => o.orderId !== res.order.orderId),
      ]);
    } catch (err: any) {
      setError(err.message || 'Could not start VIP checkout.');
    } finally {
      setBusy(false);
    }
  };

  const handleVipScreenshot = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > 2 * 1024 * 1024) {
      setError('Please upload an image screenshot under 2 MB.');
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

  const handleSubmitVipUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeVipOrder) return;
    const cleanUtr = utrNumber.trim().toUpperCase();
    if (!/^[A-Z0-9]{10,22}$/.test(cleanUtr)) {
      setError('Please enter a valid 10–22 character alphanumeric UTR number.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await submitOrderUtrProof({
        orderId: activeVipOrder.orderId,
        utrNumber: cleanUtr,
        screenshotDataUrl,
        proofNote: proofNote.trim(),
      });
      setUtrNumber('');
      setProofNote('');
      setScreenshotDataUrl(null);
      setScreenshotName(null);
      setSelectedPlan(null);
      setActiveVipOrder(null);
      setQrDataUrl(null);
      setVipOrders((prev) => [
        res.order,
        ...prev.filter((o) => o.orderId !== res.order.orderId),
      ]);
      setNotice(
        `VIP payment submitted for order ${res.order.orderId}. Your VIP plan activates once verified by an admin, and RIVO Official will message you.`
      );
      await loadVipCenter();
    } catch (err: any) {
      setError(err.message || 'Failed to submit VIP payment proof.');
    } finally {
      setBusy(false);
    }
  };

  const handleRazorpayCheckout = async (plan: VipSubscriptionPlan) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const order = await apiRequest<{
        orderId: string;
        amountPaise: number;
        currency: 'INR';
        keyId: string;
      }>('/api/vip/payments/gateway-order', {
        method: 'POST',
        body: { planId: plan.id },
      });

      if (!window.Razorpay) {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'https://checkout.razorpay.com/v1/checkout.js';
          script.onload = () => resolve();
          script.onerror = () => reject(new Error('Could not load Razorpay checkout SDK.'));
          document.body.appendChild(script);
        });
      }

      if (!window.Razorpay) {
        throw new Error('Razorpay checkout unavailable in this browser.');
      }

      const rzp = new window.Razorpay({
        key: order.keyId,
        amount: order.amountPaise,
        currency: order.currency,
        name: 'RIVO VIP Membership',
        description: `${plan.label} INR Subscription (${plan.durationDays} days)`,
        order_id: order.orderId,
        prefill: {
          name: rivoUser?.username || '',
          email: rivoUser?.email || '',
        },
        theme: { color: '#087FFF' },
        handler: async (resp: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            await apiRequest('/api/vip/payments/gateway-verify', {
              method: 'POST',
              body: {
                orderId: resp.razorpay_order_id,
                gatewayPaymentId: resp.razorpay_payment_id,
                signature: resp.razorpay_signature,
              },
            });
            setNotice(
              `Verified INR payment! Your ${plan.label} VIP subscription duration is now active.`
            );
            await Promise.all([refreshAccount(), loadVipCenter()]);
          } catch (verifyErr: any) {
            setError(verifyErr.message || 'Payment verification failed.');
          }
        },
      });
      rzp.open();
    } catch (err: any) {
      setError(err.message || 'Unable to start Razorpay checkout.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-5 pb-24 lg:pb-12">
        <div className="h-52 rounded-3xl bg-[#0F1726] border border-[#24364A] animate-pulse" />
        <div className="h-44 rounded-3xl bg-[#0F1726] border border-[#24364A] animate-pulse" />
        <div className="h-64 rounded-3xl bg-[#0F1726] border border-[#24364A] animate-pulse" />
      </div>
    );
  }

  const progression = data?.progression || {
    currentVipLevel: Math.max(1, rivoUser?.vipLevel || 1),
    currentTierName: 'Initiate',
    vipPoints: rivoUser?.vipPoints || 0,
    vipCoinRemainder: rivoUser?.vipCoinRemainder || 0,
    coinsPerVipPoint: 50,
    coinsToNextPoint: 50,
    nextVipLevel: 2,
    nextLevelRequiredPoints: 500,
    currentLevelMinPoints: 0,
    pointsRemaining: 500,
    progressPct: 0,
    isMaxLevel: false,
  };

  const tiers = data?.tiers || [];
  const plans = data?.plans || [];
  const contributions = data?.giftContributionHistory || [];
  const payments = data?.payments || [];
  const subscriptions = data?.subscriptions || [];

  const handlePreviewEntrance = (tier: VipTierConfig) => {
    setPreviewEntrance({
      eventId: `vip_preview_${tier.level}_${Date.now()}`,
      kind: 'VIP',
      roomId: 'preview',
      uid: rivoUser?.uid || 'preview',
      username: rivoUser?.username || 'RIVO VIP',
      avatarUrl: rivoUser?.avatarUrl || '',
      vipLevel: tier.level,
      vipTierName: tier.name,
      isFullScreen: tier.level === 15,
      createdAt: new Date().toISOString(),
    });
  };

  return (
    <div className={`space-y-6 ${embedded ? '' : 'pb-24 lg:pb-12'}`}>
      {/* Header Bar (hidden when embedded inside WalletAndPayments tab) */}
      {!embedded && (
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#24364A]">
          <div className="flex items-center gap-3 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Back"
                className="min-h-[44px] min-w-[44px] rounded-xl bg-[#0F1726] hover:bg-[#162336] border border-[#24364A] flex items-center justify-center text-[#C7D0DA] hover:text-white cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight truncate">
                RIVO VIP Center
              </h1>
              <p className="text-xs text-[#91A1B5] truncate">
                Lifetime VIP 1–15 gift progression & INR membership plans
              </p>
            </div>
          </div>
          <div className="shrink-0 overflow-visible">
            {hasActiveVip(rivoUser) && getEffectiveVipLevel(rivoUser) > 0 ? (
              <VipBadge level={getEffectiveVipLevel(rivoUser)} size={36} active={hasActiveVip(rivoUser)} />
            ) : (
              <span className="px-2.5 py-1 rounded-xl bg-white/5 border border-white/15 text-[11px] font-semibold text-[#91A1B5] inline-flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-amber-300" />
                No Active VIP
              </span>
            )}
          </div>
        </div>
      )}

      {(error || notice) && (
        <div
          className={`p-3.5 rounded-2xl border text-xs sm:text-sm ${
            error
              ? 'bg-red-500/10 border-red-500/35 text-red-200'
              : 'bg-[#087FFF]/15 border-[#087FFF]/45 text-[#E5F0FF]'
          }`}
        >
          {error || notice}
        </div>
      )}

      {/* ==================================================================== */}
      {/* 1. HERO VIP PROGRESSION CARD (PURPLE + GOLD + ELECTRIC BLUE LUXURY) */}
      {/* ==================================================================== */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#1C1538] via-[#101A31] to-[#080C15] border border-[#6D4CFF]/45 p-5 sm:p-7 shadow-[0_14px_40px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(245,196,81,0.22)]">
        <div className="absolute -right-14 -top-14 w-56 h-56 rounded-full bg-[#7C3AED]/20 blur-3xl pointer-events-none" />
        <div className="absolute -left-16 -bottom-16 w-52 h-52 rounded-full bg-[#F5C451]/12 blur-3xl pointer-events-none" />

        <div className="relative z-10 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0 overflow-visible">
              <div className="p-2 rounded-2xl bg-[#0B1020]/80 border border-[#F5C451]/40 shadow-[0_0_24px_rgba(245,196,81,0.18)] shrink-0 overflow-visible">
                {hasActiveVip(rivoUser) && getEffectiveVipLevel(rivoUser) > 0 ? (
                  <VipBadge level={getEffectiveVipLevel(rivoUser)} size={56} active={hasActiveVip(rivoUser)} />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-white/5 flex items-center justify-center text-amber-300">
                    <Lock className="w-6 h-6" />
                  </div>
                )}
              </div>
              <div className="min-w-0 space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#F5C451]">
                  {!hasActiveVip(rivoUser)
                    ? 'VIP Benefits Locked — Activate a Plan Below'
                    : progression.isMaxLevel
                      ? 'Sovereign Maximum VIP Level'
                      : 'Lifetime VIP Progression'}
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight truncate">
                  {hasActiveVip(rivoUser) && getEffectiveVipLevel(rivoUser) > 0
                    ? progression.currentTierName
                    : 'Standard Account (VIP Locked)'}
                </h2>
                <p className="text-xs font-mono-num text-[#C7D0DA]">
                  Total VIP Points:{' '}
                  <span className="text-white font-bold">
                    {progression.vipPoints.toLocaleString()} pts
                  </span>
                  {!hasActiveVip(rivoUser) && (
                    <span className="text-amber-300 ml-1.5">
                      · Purchase VIP to unlock badge, colored name, frames &amp; entrance
                    </span>
                  )}
                </p>
              </div>
            </div>

            {/* Fractional Spending Remainder Readout */}
            <div className="rounded-2xl bg-[#080D1A]/85 border border-[#24364A] px-4 py-3 text-xs space-y-1 shrink-0">
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#91A1B5]">Earning Rule</span>
                <span className="inline-flex items-center gap-1 font-mono-num tabular-nums font-semibold text-[#F5C542]">
                  <CoinIcon size="xs" />
                  <span>50 Gift Coins = 1 VIP Pt</span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#91A1B5]">Saved Coin Remainder</span>
                <span className="inline-flex items-center gap-1 font-mono-num tabular-nums font-semibold text-[#F5C542]">
                  <CoinIcon size="xs" />
                  <span>{progression.vipCoinRemainder} / {progression.coinsPerVipPoint} coins</span>
                </span>
              </div>
              <p className="text-[10px] text-[#91A1B5] tabular-nums">
                Next +1 VIP pt in {progression.coinsToNextPoint} eligible gift coins
              </p>
            </div>
          </div>

          {/* Animated Progress Bar OR VIP 15 Maximum Status */}
          {progression.isMaxLevel ? (
            <div className="rounded-2xl bg-gradient-to-r from-[#2D1B54]/90 via-[#3A1658]/90 to-[#36260E]/90 border border-[#F5C451]/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[0_0_26px_rgba(245,196,81,0.2)]">
              <div className="flex items-center gap-3">
                <Crown className="w-6 h-6 text-[#F5C451] shrink-0" />
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-bold text-[#FFE28A]">
                      VIP 15 – Royal Elite · Maximum Level Reached
                    </p>
                    <span className="px-2 py-0.5 rounded-md bg-gradient-to-r from-[#F5C451] to-[#F59E0B] text-[#0A0E17] text-[10px] font-black tracking-wider uppercase">
                      RIVO LEGEND
                    </span>
                  </div>
                  <p className="text-xs text-[#E2D4F0]">
                    Full-screen royal entrance animation, animated VIP 15 badge, exclusive profile frame, royal name styling &amp; priority room visibility unlocked permanently.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const t15 = tiers.find((t) => t.level === 15);
                    if (t15) handlePreviewEntrance(t15);
                  }}
                  className="px-3 py-2 rounded-xl bg-gradient-to-r from-[#F5C451] to-[#D97706] text-[#090D16] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Preview</span>
                </button>
                <span className="font-mono-num text-xs font-bold text-[#F5C451]">
                  69,999+ PTS MAX
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-white">
                  Progress to{' '}
                  <span className="text-[#F5C451]">VIP {progression.nextVipLevel}</span>
                </span>
                <span className="font-mono-num text-[#C7D0DA]">
                  <strong className="text-white">
                    {progression.pointsRemaining.toLocaleString()} pts
                  </strong>{' '}
                  remaining ({progression.vipPoints.toLocaleString()} /{' '}
                  {progression.nextLevelRequiredPoints?.toLocaleString()} pts)
                </span>
              </div>

              <div className="h-3 rounded-full bg-[#070A10] border border-[#24364A] overflow-hidden p-0.5">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#087FFF] via-[#7C3AED] to-[#F5C451] transition-all duration-700 ease-out"
                  style={{ width: `${Math.max(progression.vipPoints > 0 ? 4 : 0, animatedPct)}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-[11px] font-mono-num text-[#91A1B5]">
                <span>
                  VIP {progression.currentVipLevel} ({progression.currentLevelMinPoints.toLocaleString()} pts)
                </span>
                <span className="text-[#38B6FF] font-semibold">{progression.progressPct}%</span>
                <span>
                  VIP {progression.nextVipLevel} ({progression.nextLevelRequiredPoints?.toLocaleString()} pts)
                </span>
              </div>
            </div>
          )}

          {/* VIP Expiry Date & Quick Renew Bar */}
          <div className="rounded-2xl bg-[#080D1A]/85 border border-[#24364A] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <CalendarClock className="w-4 h-4 text-[#F5C451] shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white">
                  {data?.vipSubscriptionStatus === 'ACTIVE'
                    ? `VIP Active · ${formatRemainingDuration(data?.vipExpiresAt || null)} left`
                    : data?.vipSubscriptionStatus === 'EXPIRED'
                      ? 'VIP Membership Expired'
                      : 'VIP Membership Inactive'}
                </p>
                <p className="text-[11px] text-[#91A1B5] font-mono-num">
                  {data?.vipExpiresAt
                    ? `Expires ${new Date(data.vipExpiresAt).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}`
                    : 'Choose any VIP plan below to activate all VIP perks'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                document.getElementById('vip-subscription-plans')?.scrollIntoView({ behavior: 'smooth' })
              }
              className="min-h-[38px] px-4 rounded-xl bg-gradient-to-r from-[#F5C451] via-[#F59E0B] to-[#D97706] text-[#090D16] text-xs font-extrabold inline-flex items-center gap-1.5 shadow-[0_4px_16px_rgba(245,196,81,0.28)] hover:brightness-105 cursor-pointer shrink-0"
            >
              <Crown className="w-3.5 h-3.5" />
              <span>
                {data?.vipSubscriptionStatus === 'ACTIVE' ? 'Renew VIP' : 'Activate VIP'}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* ==================================================================== */}
      {/* 1B. VIP NICKNAME COLOUR · METALLIC GOLD SHINE + CHANGE NAME COLOUR   */}
      {/* ==================================================================== */}
      <section className="rounded-3xl bg-gradient-to-br from-[#141A2E] via-[#0F1726] to-[#1A1328] border border-[#F5C451]/35 p-5 sm:p-6 space-y-4 shadow-[0_10px_30px_rgba(0,0,0,0.4)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#F5C451]/25 via-[#D97706]/20 to-[#140C24] border border-[#F5C451]/50 flex items-center justify-center shrink-0">
              <Palette className="w-5 h-5 text-[#F5C451]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base sm:text-lg font-bold text-white">
                  VIP Nickname Colour
                </h3>
                <span className="rivo-vip-gold-name text-xs font-extrabold tracking-wide">
                  Metallic Gold Shine
                </span>
              </div>
              <p className="text-xs text-[#91A1B5]">
                Premium animated metallic gold &amp; VIP nickname styles visible across Profiles, Voice Rooms &amp; Chats
              </p>
            </div>
          </div>

          <div className="px-3.5 py-2 rounded-2xl bg-[#070B14] border border-[#24364A] flex items-center gap-2.5">
            <span className="text-[11px] text-[#91A1B5]">Live Preview</span>
            <RivoUsername
              name={rivoUser?.username || 'RIVO VIP'}
              nameColor={selectedNameColor}
              className="font-display text-sm sm:text-base font-extrabold tracking-tight"
            />
          </div>
        </div>

        <div className="rounded-2xl bg-[#080D18]/85 border border-[#24364A] p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-xs font-bold uppercase tracking-wider text-[#F5C451]">
              Change Name Colour
            </p>
            <span className="text-[11px] text-[#91A1B5]">
              {progression.currentVipLevel >= 3
                ? `Unlocked at VIP ${progression.currentVipLevel}`
                : 'Metallic Gold Shine unlocks at VIP 3'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {(
              data?.nameColorOptions || [
                {
                  id: '#FFFFFF',
                  label: 'Classic Pure White',
                  minVipLevel: 0,
                  isMetallic: false,
                  previewGradient: 'linear-gradient(135deg, #FFFFFF, #E2E8F0)',
                },
                {
                  id: 'vip_metallic_gold',
                  label: 'Metallic Gold Shine',
                  minVipLevel: 3,
                  isMetallic: true,
                  previewGradient:
                    'linear-gradient(110deg, #B8860B 0%, #F5C451 35%, #FFF8D6 55%, #D99B16 80%, #FFE28A 100%)',
                },
                {
                  id: 'vip_royal_sapphire',
                  label: 'Electric Sapphire Shine',
                  minVipLevel: 3,
                  isMetallic: true,
                  previewGradient:
                    'linear-gradient(110deg, #1E88E5 0%, #38B6FF 40%, #E0F7FF 55%, #00B4D8 80%, #38B6FF 100%)',
                },
                {
                  id: 'vip_amethyst_glow',
                  label: 'Royal Amethyst Shine',
                  minVipLevel: 5,
                  isMetallic: true,
                  previewGradient:
                    'linear-gradient(110deg, #9333EA 0%, #C084FC 40%, #F5E1FF 55%, #A855F7 80%, #E9D5FF 100%)',
                },
                {
                  id: 'vip_rose_platinum',
                  label: 'Rose Platinum Shine',
                  minVipLevel: 7,
                  isMetallic: true,
                  previewGradient:
                    'linear-gradient(110deg, #E11D48 0%, #FB7185 40%, #FFE4EC 55%, #F43F5E 80%, #FDA4AF 100%)',
                },
                {
                  id: 'vip_emerald_jade',
                  label: 'Imperial Emerald Shine',
                  minVipLevel: 9,
                  isMetallic: true,
                  previewGradient:
                    'linear-gradient(110deg, #059669 0%, #34D399 40%, #D1FAE5 55%, #10B981 80%, #6EE7B7 100%)',
                },
              ]
            ).map((opt) => {
              const unlocked = progression.currentVipLevel >= opt.minVipLevel;
              const active = selectedNameColor === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={!unlocked}
                  onClick={() => setSelectedNameColor(opt.id)}
                  className={`rounded-xl p-3 border text-left transition-all flex flex-col gap-2 ${
                    active
                      ? 'bg-[#142038] border-[#F5C451] shadow-[0_0_16px_rgba(245,196,81,0.25)]'
                      : unlocked
                        ? 'bg-[#0C1322] border-[#24364A] hover:border-[#38B6FF]/55 cursor-pointer'
                        : 'bg-[#080C15] border-[#1E293B] opacity-55 cursor-not-allowed'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="w-7 h-3.5 rounded-full border border-white/25 shrink-0"
                      style={{ background: opt.previewGradient }}
                    />
                    {unlocked ? (
                      active ? (
                        <CheckCircle2 className="w-4 h-4 text-[#F5C451] shrink-0" />
                      ) : (
                        <span className="text-[10px] font-semibold text-emerald-400">
                          {opt.minVipLevel === 0 ? 'Free' : `VIP ${opt.minVipLevel}+`}
                        </span>
                      )
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#F5C451]">
                        <Lock className="w-3 h-3" />
                        VIP {opt.minVipLevel}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <RivoUsername
                      name={opt.label}
                      nameColor={opt.id}
                      className="text-xs font-bold block truncate"
                    />
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-[#91A1B5]">
              Saved colours sync immediately to your Profile, Voice Rooms, and Private Chats.
            </p>
            <button
              type="button"
              disabled={savingNameColor || selectedNameColor === (data?.currentNameColor || rivoUser?.nameColor)}
              onClick={handleSaveVipNameColor}
              className="min-h-[40px] px-5 rounded-xl bg-gradient-to-r from-[#F5C451] via-[#F59E0B] to-[#D97706] text-[#090D16] text-xs font-extrabold shadow-[0_4px_16px_rgba(245,196,81,0.3)] hover:brightness-105 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-all"
            >
              {savingNameColor ? 'Saving Colour...' : 'Save Name Colour'}
            </button>
          </div>
        </div>
      </section>

      {/* ==================================================================== */}
      {/* 1C. NORMAL VS VIP COMPARISON & CORE VIP PRIVILEGES                   */}
      {/* ==================================================================== */}
      <section className="rounded-3xl bg-[#0F1726] border border-[#24364A] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-white">
              Normal vs VIP Comparison
            </h3>
            <p className="text-xs text-[#91A1B5]">
              Every VIP privilege unlocked while your VIP subscription is active
            </p>
          </div>
          <span className="text-[11px] font-semibold text-[#F5C451] inline-flex items-center gap-1">
            <Crown className="w-3.5 h-3.5" />
            <span>VIP Only Benefits</span>
          </span>
        </div>

        <div className="rounded-2xl border border-[#24364A] overflow-hidden bg-[#080D18]">
          <div className="grid grid-cols-12 px-4 py-2.5 bg-[#111A28] border-b border-[#24364A] text-[11px] font-bold uppercase tracking-wider">
            <span className="col-span-6 text-[#91A1B5]">Benefit</span>
            <span className="col-span-3 text-center text-[#91A1B5]">Normal</span>
            <span className="col-span-3 text-center text-[#F5C451]">VIP</span>
          </div>
          {[
            {
              label: 'Daily Login VIP Bonus & VIP Lane',
              normal: 'Standard Lane',
              vip: 'VIP Lane + Bonus',
            },
            {
              label: 'Daily Login Streak Shield',
              normal: '—',
              vip: 'Protected',
            },
            {
              label: 'Daily Tasks VIP Chest',
              normal: 'Locked',
              vip: 'Unlocked',
            },
            {
              label: 'Room & Profile Priority',
              normal: 'Standard',
              vip: 'Priority',
            },
            {
              label: 'VIP Badge & Golden Name',
              normal: '—',
              vip: 'VIP 1–15 + Gold',
            },
            {
              label: 'Voice Room Entrance Effect',
              normal: '—',
              vip: 'VIP 3–15',
            },
            {
              label: 'VIP-Only Gifts in Gift Panel',
              normal: 'Locked',
              vip: 'Unlocked',
            },
            {
              label: 'VIP Avatar Frame Effect (in Shop)',
              normal: 'Locked',
              vip: 'Included Free',
            },
            {
              label: 'Extra BFF Relationship Slots',
              normal: '3 Free',
              vip: 'Up to 7 Slots',
            },
          ].map((row) => (
            <div
              key={row.label}
              className="grid grid-cols-12 items-center px-4 py-2.5 border-b border-[#24364A]/60 last:border-0 text-xs"
            >
              <span className="col-span-6 text-[#E2E8F0] font-medium pr-2">{row.label}</span>
              <span className="col-span-3 text-center text-[#91A1B5]">{row.normal}</span>
              <span className="col-span-3 text-center font-bold text-[#F5C451] inline-flex items-center justify-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 hidden sm:inline" />
                <span>{row.vip}</span>
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* ==================================================================== */}
      {/* 2. VIP 1–15 BADGE COLLECTION WITH INLINE BENEFITS & ENTRANCE PREVIEW */}
      {/* ==================================================================== */}
      <section className="rounded-3xl bg-[#0F1726] border border-[#24364A] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-white">
              VIP 1–15 Tiers, Badges &amp; Benefits
            </h3>
            <p className="text-xs text-[#91A1B5]">
              Cumulative lifetime VIP point thresholds (50 eligible gift coins = 1 pt) · Entrance animations unlock from VIP 3 to VIP 15
            </p>
          </div>
          <span className="text-xs font-mono-num text-[#38B6FF] font-semibold">
            {progression.currentVipLevel} / 15 Unlocked
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {tiers.map((tier) => {
            const unlocked = progression.currentVipLevel >= tier.level;
            const isCurrent = progression.currentVipLevel === tier.level;
            const isRoyalElite = tier.level === 15;
            const canPreviewEntrance = tier.level >= 3;
            const ptsNeeded = Math.max(0, tier.minPoints - progression.vipPoints);

            return (
              <div
                key={tier.level}
                className={`relative rounded-2xl p-4 border flex flex-col justify-between gap-3.5 transition-all ${
                  isRoyalElite
                    ? 'md:col-span-2 xl:col-span-3 bg-gradient-to-br from-[#2B104E] via-[#1B1239] to-[#261A0C] border-[#F5C451] shadow-[0_0_32px_rgba(245,196,81,0.2)]'
                    : isCurrent
                      ? 'bg-gradient-to-b from-[#1A2544] to-[#0F182B] border-[#38B6FF] shadow-[0_0_20px_rgba(8,127,255,0.18)]'
                      : unlocked
                        ? 'bg-[#111B2E] border-[#087FFF]/45'
                        : 'bg-[#090F1A] border-[#24364A]'
                }`}
              >
                {/* Top badge + tier title + points requirement */}
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0 overflow-visible">
                      <div
                        className={`p-1.5 rounded-xl border shrink-0 overflow-visible ${
                          isRoyalElite
                            ? 'bg-[#140A24] border-[#F5C451]/70 shadow-[0_0_18px_rgba(245,196,81,0.35)]'
                            : 'bg-[#070B14] border-[#24364A]'
                        }`}
                      >
                        <VipBadge level={tier.level} size={isRoyalElite ? 48 : 36} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4
                            className={`text-sm sm:text-base font-bold leading-tight ${
                              isRoyalElite ? 'text-[#FFE28A]' : 'text-white'
                            }`}
                          >
                            {tier.name}
                          </h4>
                          {isRoyalElite && (
                            <span className="px-2 py-0.5 rounded-md bg-gradient-to-r from-[#F5C451] to-[#F59E0B] text-[#090D16] text-[10px] font-black tracking-wider uppercase inline-flex items-center gap-1">
                              <Crown className="w-3 h-3" />
                              RIVO LEGEND
                            </span>
                          )}
                          {isCurrent && !isRoyalElite && (
                            <span className="px-1.5 py-0.5 rounded bg-[#087FFF]/25 border border-[#38B6FF]/50 text-[10px] font-semibold text-[#38B6FF]">
                              Current
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-mono-num tabular-nums text-[#91A1B5] mt-0.5 flex flex-wrap items-center gap-1">
                          <span>{tier.minPoints.toLocaleString()} VIP pts</span>
                          <span className="inline-flex items-center gap-1 text-[#F5C542]/90">
                            (<CoinIcon size="xs" />
                            {(tier.minPoints * 50).toLocaleString()} gift coins)
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center gap-1 text-[11px] font-semibold">
                      {unlocked ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Unlocked</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#F5C451] font-mono-num">
                          <Lock className="w-3 h-3" />
                          <span>{ptsNeeded.toLocaleString()} pts</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Benefits directly below the VIP badge */}
                  <div
                    className={`rounded-xl p-3 border space-y-1.5 ${
                      isRoyalElite
                        ? 'bg-[#0C0818]/80 border-[#F5C451]/35'
                        : 'bg-[#070B14]/75 border-[#24364A]/70'
                    }`}
                  >
                    <p
                      className={`text-[10px] font-bold uppercase tracking-wider ${
                        isRoyalElite ? 'text-[#F5C451]' : 'text-[#91A1B5]'
                      }`}
                    >
                      {isRoyalElite ? 'Royal Elite Exclusive Privileges' : 'Tier Benefits'}
                    </p>
                    <ul
                      className={
                        isRoyalElite
                          ? 'grid sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1.5'
                          : 'space-y-1.5'
                      }
                    >
                      {tier.privileges.map((priv) => (
                        <li
                          key={priv}
                          className="flex items-start gap-2 text-xs text-[#D5DEE9] leading-snug"
                        >
                          <Sparkles
                            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                              isRoyalElite ? 'text-[#F5C451]' : 'text-[#38B6FF]'
                            }`}
                          />
                          <span>{priv}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Interactive Entrance Effect Preview for VIP 3 through VIP 15 */}
                {canPreviewEntrance && (
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#24364A]/60">
                    <span className="text-[11px] text-[#91A1B5] truncate">
                      {isRoyalElite
                        ? 'Full-Screen Royal Entrance Effect'
                        : `VIP ${tier.level} Voice Room Entrance Banner`}
                    </span>
                    <button
                      type="button"
                      onClick={() => handlePreviewEntrance(tier)}
                      className={`min-h-[34px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-transform active:scale-95 ${
                        isRoyalElite
                          ? 'bg-gradient-to-r from-[#F5C451] via-[#F59E0B] to-[#D97706] text-[#090D16] shadow-[0_0_16px_rgba(245,196,81,0.35)]'
                          : 'bg-[#087FFF]/20 hover:bg-[#087FFF]/35 border border-[#38B6FF]/50 text-[#7DD3FC]'
                      }`}
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>
                        {isRoyalElite ? 'Preview Full-Screen Entrance' : 'Preview Entrance'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* ==================================================================== */}
      {/* 3. INR VIP MEMBERSHIP SUBSCRIPTION (SEPARATE FROM VIP LEVEL)         */}
      {/* ==================================================================== */}
      <section
        id="vip-subscription-plans"
        className="rounded-3xl bg-[#0F1726] border border-[#24364A] p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#24364A]">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Crown className="w-5 h-5 text-[#F5C451]" />
              <h3 className="text-base sm:text-lg font-bold text-white">
                VIP Membership Subscription (INR Only)
              </h3>
              <span
                className={`text-xs font-semibold ${
                  data?.vipSubscriptionStatus === 'ACTIVE'
                    ? 'text-emerald-400'
                    : data?.vipSubscriptionStatus === 'EXPIRED'
                      ? 'text-amber-300'
                      : 'text-[#91A1B5]'
                }`}
              >
                ·{' '}
                {data?.vipSubscriptionStatus === 'ACTIVE'
                  ? 'Active'
                  : data?.vipSubscriptionStatus === 'EXPIRED'
                    ? 'Expired'
                    : 'Not Subscribed'}
              </span>
            </div>
            <p className="text-xs text-[#91A1B5]">
              INR plans activate or extend VIP membership duration only. Purchasing a subscription never increases VIP level or adds VIP progression points.
            </p>
          </div>

          <div className="rounded-2xl bg-[#080D18] border border-[#24364A] px-4 py-3 text-xs space-y-1 shrink-0 min-w-[230px]">
            <div className="flex items-center justify-between gap-4">
              <span className="text-[#91A1B5] inline-flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-[#38B6FF]" />
                <span>Duration Left</span>
              </span>
              <span className="font-mono-num font-bold text-white">
                {formatRemainingDuration(data?.vipExpiresAt || null)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-[#91A1B5]">Expiry Date</span>
              <span className="font-mono-num text-[#C7D0DA]">
                {data?.vipExpiresAt
                  ? new Date(data.vipExpiresAt).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })
                  : '—'}
              </span>
            </div>
          </div>
        </div>

        {/* 5 Official INR Plans */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {plans.map((plan) => {
            const isSelected = selectedPlan?.id === plan.id;
            return (
              <div
                key={plan.id}
                className={`rounded-2xl p-4 border flex flex-col justify-between gap-3.5 transition-all ${
                  isSelected
                    ? 'bg-[#15243A] border-[#087FFF]'
                    : plan.id === 'vip_12m'
                      ? 'bg-gradient-to-b from-[#1D1A36] to-[#0C1220] border-[#F5C451]/55'
                      : 'bg-[#0A111D] border-[#24364A]'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-sm font-bold text-white">{plan.label}</span>
                    {plan.badgeTag && (
                      <span className="text-[10px] font-semibold text-[#F5C451] whitespace-nowrap">
                        {plan.badgeTag}
                      </span>
                    )}
                  </div>
                  <p className="text-2xl font-display font-extrabold font-mono-num text-white">
                    ₹{plan.priceInr.toLocaleString('en-IN')}
                  </p>
                  <p className="text-[11px] text-[#91A1B5]">
                    +{plan.durationDays} days · INR only
                  </p>
                </div>

                <div className="space-y-2">
                  {data?.razorpayConfigured && paymentMode !== 'play_billing' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRazorpayCheckout(plan)}
                      className="w-full min-h-[40px] px-3 rounded-xl rivo-electric-gradient text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>Pay ₹{plan.priceInr.toLocaleString('en-IN')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSelectPlanForCheckout(plan)}
                    className={`w-full min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      data?.razorpayConfigured && paymentMode !== 'play_billing'
                        ? 'bg-[#111A28] hover:bg-[#162336] border border-[#24364A] text-[#C7D0DA]'
                        : 'rivo-electric-gradient text-white'
                    }`}
                  >
                    {paymentMode === 'play_billing' ? (
                      <Smartphone className="w-3.5 h-3.5" />
                    ) : (
                      <QrCode className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {paymentMode === 'play_billing'
                        ? data?.vipSubscriptionStatus === 'ACTIVE'
                          ? 'Extend via Play'
                          : 'Subscribe via Play'
                        : data?.vipSubscriptionStatus === 'ACTIVE'
                          ? 'Extend VIP'
                          : 'Activate VIP'}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Active QR-Only + UTR + Optional Screenshot Verification Panel (upi_admin only) */}
        {paymentMode === 'upi_admin' && selectedPlan && activeVipOrder && qrDataUrl && (
          <form
            onSubmit={handleSubmitVipUtr}
            className="rounded-2xl bg-[#080D18] border border-[#087FFF] p-5 grid lg:grid-cols-12 gap-5 items-start"
          >
            {/* STRICT PRIVACY QR BOX: QR IMAGE ONLY — NO UPI ID, NO PHONE NUMBER */}
            <div className="lg:col-span-5 flex flex-col items-center text-center space-y-3">
              <div className="p-3 rounded-2xl bg-white shadow-lg">
                <img src={qrDataUrl} alt="Scan QR to pay" className="w-48 h-48 block select-none" />
              </div>
              <div className="w-full max-w-[230px] text-xs space-y-1.5 pt-1 border-t border-[#24364A]">
                <div className="flex items-center justify-between">
                  <span className="text-[#91A1B5]">Amount</span>
                  <span className="font-mono-num font-bold text-white">
                    ₹{activeVipOrder.amountInr.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#91A1B5]">Order ID</span>
                  <span className="font-mono-num font-semibold text-[#38B6FF] truncate">
                    {activeVipOrder.orderId}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#91A1B5]">Expires in</span>
                  <span className="font-mono-num font-bold text-amber-300">
                    {(() => {
                      const diff = Math.max(
                        0,
                        Math.floor((new Date(activeVipOrder.expiresAt).getTime() - clockMs) / 1000)
                      );
                      return `${String(Math.floor(diff / 60)).padStart(2, '0')}:${String(diff % 60).padStart(2, '0')}`;
                    })()}
                  </span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-3.5">
              <div className="flex items-center gap-2 text-[#38B6FF] text-xs font-semibold">
                <ShieldCheck className="w-4 h-4" />
                <span>Admin-Verified VIP Checkout</span>
              </div>
              <h4 className="text-lg font-bold text-white">
                {selectedPlan.label} VIP Plan — ₹{selectedPlan.priceInr.toLocaleString('en-IN')}
              </h4>
              <div>
                <label className="block text-xs text-[#C7D0DA] mb-1">
                  UTR / Transaction Reference ID (10–22 chars) *
                </label>
                <input
                  type="text"
                  required
                  minLength={10}
                  maxLength={22}
                  value={utrNumber}
                  onChange={(e) =>
                    setUtrNumber(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase())
                  }
                  placeholder="Enter 10–22 character UTR number"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#0F1726] border border-[#24364A] text-sm font-mono-num uppercase text-white focus:outline-none focus:border-[#087FFF]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#C7D0DA] mb-1">
                  Payment Screenshot (Optional, max 2 MB)
                </label>
                <label className="min-h-[40px] px-3.5 rounded-xl bg-[#0F1726] hover:bg-[#162336] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] inline-flex items-center gap-2 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#38B6FF]" />
                  <span>{screenshotName ? screenshotName : 'Upload Payment Screenshot'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleVipScreenshot}
                    className="hidden"
                  />
                </label>
                {screenshotName && (
                  <button
                    type="button"
                    onClick={() => {
                      setScreenshotDataUrl(null);
                      setScreenshotName(null);
                    }}
                    className="ml-2 text-xs text-rose-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div>
                <label className="block text-xs text-[#C7D0DA] mb-1">Optional Note</label>
                <input
                  type="text"
                  maxLength={200}
                  value={proofNote}
                  onChange={(e) => setProofNote(e.target.value)}
                  placeholder="Optional note for admin review"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#0F1726] border border-[#24364A] text-sm text-white"
                />
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="submit"
                  disabled={busy || utrNumber.trim().length < 10}
                  className="min-h-[44px] px-5 rounded-xl rivo-electric-gradient text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {busy ? 'Submitting...' : 'Submit UTR for Admin Verification'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPlan(null);
                    setActiveVipOrder(null);
                    setQrDataUrl(null);
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-[#0F1726] border border-[#24364A] text-xs text-[#91A1B5] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Subscription & Payment History */}
        {(vipOrders.length > 0 || payments.length > 0 || subscriptions.length > 0) && (
          <div className="grid lg:grid-cols-2 gap-4 pt-2">
            <div className="rounded-2xl bg-[#080D18] border border-[#24364A] p-4 space-y-2.5">
              <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                <Receipt className="w-3.5 h-3.5 text-[#38B6FF]" />
                <span>VIP Payment Orders</span>
              </h4>
              {vipOrders.length === 0 && payments.length === 0 ? (
                <p className="text-xs text-[#91A1B5]">No VIP payment orders submitted yet.</p>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {vipOrders.map((ord) => (
                    <div
                      key={ord.orderId}
                      className="flex items-center justify-between gap-2 text-xs py-2 border-b border-[#24364A]/60 last:border-0"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-white truncate">
                          {ord.itemLabel} · ₹{ord.amountInr.toLocaleString('en-IN')}
                        </p>
                        <p className="text-[11px] font-mono-num text-[#91A1B5] truncate">
                          {ord.orderId} {ord.utrNumber ? `· UTR: ${ord.utrNumber}` : ''}
                        </p>
                        {ord.rejectionReason && (
                          <p className="text-[11px] text-rose-300 truncate">{ord.rejectionReason}</p>
                        )}
                      </div>
                      <span
                        className={`font-semibold shrink-0 ${
                          ord.status === 'APPROVED'
                            ? 'text-emerald-400'
                            : ord.status === 'REJECTED' || ord.status === 'EXPIRED'
                              ? 'text-rose-400'
                              : 'text-amber-300'
                        }`}
                      >
                        {ord.status}
                      </span>
                    </div>
                  ))}
                  {payments.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 text-xs py-2 border-b border-[#24364A]/60 last:border-0"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-white truncate">
                          {p.planLabel} · ₹{p.amountInr.toLocaleString('en-IN')}
                        </p>
                        <p className="text-[11px] font-mono-num text-[#91A1B5] truncate">
                          {p.utrNumber ? `UTR: ${p.utrNumber}` : p.gatewayOrderId || p.id}
                        </p>
                      </div>
                      <span
                        className={`font-semibold shrink-0 ${
                          p.status === 'VERIFIED'
                            ? 'text-emerald-400'
                            : p.status === 'REJECTED'
                              ? 'text-red-400'
                              : 'text-amber-300'
                        }`}
                      >
                        {p.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-[#080D18] border border-[#24364A] p-4 space-y-2.5">
              <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-[#F5C451]" />
                <span>Membership Duration Ledger</span>
              </h4>
              {subscriptions.length === 0 ? (
                <p className="text-xs text-[#91A1B5]">No verified subscriptions recorded yet.</p>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {subscriptions.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-2 text-xs py-2 border-b border-[#24364A]/60 last:border-0"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-white truncate">
                          {s.planLabel} {s.isRenewal ? '(Extended)' : ''} · ₹{s.amountInr.toLocaleString('en-IN')}
                        </p>
                        <p className="text-[11px] font-mono-num text-[#91A1B5]">
                          {new Date(s.startsAt).toLocaleDateString('en-IN')} →{' '}
                          {new Date(s.expiresAt).toLocaleDateString('en-IN')}
                        </p>
                      </div>
                      <span
                        className={`font-semibold shrink-0 ${
                          s.status === 'ACTIVE' ? 'text-emerald-400' : 'text-[#91A1B5]'
                        }`}
                      >
                        {s.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* ==================================================================== */}
      {/* 4. GIFT CONTRIBUTION HISTORY (VIP POINTS SOURCE LEDGER)              */}
      {/* ==================================================================== */}
      <section className="rounded-3xl bg-[#0F1726] border border-[#24364A] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <Gift className="w-4 h-4 text-[#38B6FF]" />
              <span>Gift Contribution History</span>
            </h3>
            <p className="text-xs text-[#91A1B5]">
              Every 50 RIVO coins sent in eligible gifts earns 1 lifetime VIP point (remainder coins carry forward automatically).
            </p>
          </div>
          <span className="text-xs font-mono-num text-[#C7D0DA]">
            {contributions.length} recorded
          </span>
        </div>

        {contributions.length === 0 ? (
          <div className="rounded-2xl bg-[#080D18] border border-[#24364A] p-6 text-center space-y-1">
            <p className="text-sm font-semibold text-white">No gift contributions yet</p>
            <p className="text-xs text-[#91A1B5]">
              Send eligible gifts in Voice Rooms, Private Chats, or on User Profiles to earn lifetime VIP progression points toward VIP 2 (500 pts).
            </p>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-80 overflow-y-auto">
            {contributions.map((tx) => {
              const isRefunded = tx.status === 'REFUNDED';
              const earnedPts =
                typeof tx.vipPointsAwarded === 'number'
                  ? tx.vipPointsAwarded
                  : isRefunded
                    ? 0
                    : Math.floor(tx.totalCoins / 50);
              return (
                <div
                  key={tx.id}
                  className="rounded-2xl bg-[#080D18] border border-[#24364A] px-4 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-white truncate">
                      {tx.quantity}× {tx.giftName}{' '}
                      <span className="text-[#91A1B5] font-normal">→ {tx.receiverName}</span>
                    </p>
                    <p className="text-[11px] font-mono-num tabular-nums text-[#91A1B5] mt-0.5 flex items-center gap-1.5">
                      <CoinIcon size="xs" />
                      <span className="text-[#F5C542] font-semibold">{tx.totalCoins.toLocaleString()} coins</span>
                      <span>·</span>
                      <span>
                        {new Date(tx.createdAt).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    {isRefunded ? (
                      <span className="text-red-300 font-semibold">Refunded · 0 pts</span>
                    ) : (
                      <span className="font-mono-num font-bold text-[#F5C451]">
                        +{earnedPts.toLocaleString()} VIP pts
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Live Preview Overlay for VIP 4–15 Entrance Effects */}
      <RoomEntranceBanner
        event={previewEntrance}
        onComplete={() => setPreviewEntrance(null)}
      />
    </div>
  );
}
