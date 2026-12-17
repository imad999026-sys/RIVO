import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Crown,
  MessageSquare,
  Package,
  RotateCcw,
  Wallet,
  X,
} from 'lucide-react';
import { apiRequest, createIdempotencyKey } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  CHAT_BUBBLE_SKINS,
  VIP_FREE_BUBBLE_MIN_LEVEL,
  type ChatBubbleSkinConfig,
  type ChatBubbleSource,
  type OwnedChatBubbleRecord,
} from '../config/chatBubbles';
import { ChatBubbleMessage } from './ChatBubbleMessage';
import { CoinIcon } from './CoinIcon';

interface OwnedBubbleWithState extends OwnedChatBubbleRecord {
  isActive?: boolean;
  remainingMs?: number | null;
}

interface BubblesCatalogResponse {
  skins: ChatBubbleSkinConfig[];
  ownedBubbles: OwnedBubbleWithState[];
  equippedBubbleId: string;
  vipActive: boolean;
  effectiveVipLevel: number;
  vipFreeMinLevel: number;
  freeVipBubbleIds: string[];
  walletBalance: number;
}

function formatBubbleTimeLeft(expiresAt?: string | null): string {
  if (expiresAt === null) return 'Permanent';
  if (!expiresAt) return 'Not owned';
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Expired';
  const days = Math.floor(diffMs / 86_400_000);
  const hours = Math.floor((diffMs % 86_400_000) / 3_600_000);
  const mins = Math.floor((diffMs % 3_600_000) / 60_000);
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${mins}m left`;
  return `${Math.max(1, mins)}m left`;
}

export function ChatBubblesSection({
  initialView = 'SHOP',
  hideViewTabs = false,
  onNeedCoins,
  onNeedVipRenew,
  onChanged,
  onCountLoaded,
}: {
  initialView?: 'SHOP' | 'MY_ITEMS';
  hideViewTabs?: boolean;
  onNeedCoins?: () => void;
  onNeedVipRenew?: () => void;
  onChanged?: () => void;
  onCountLoaded?: (count: number) => void;
}) {
  const { rivoUser, refreshAccount } = useAuth();
  const [view, setView] = useState<'SHOP' | 'MY_ITEMS'>(initialView);
  const [sourceFilter, setSourceFilter] = useState<'ALL' | ChatBubbleSource>('ALL');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<BubblesCatalogResponse | null>(null);
  const [previewSkin, setPreviewSkin] = useState<ChatBubbleSkinConfig | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadCatalog = useCallback(async () => {
    if (!rivoUser?.uid) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiRequest<BubblesCatalogResponse>('/api/bubbles/catalog', {
        suppressDebugLogOn404: true,
      });
      setData(res);
      setError(null);
      onCountLoaded?.(res.skins?.length || CHAT_BUBBLE_SKINS.length);
    } catch (err: any) {
      if (err?.isNotFound || err?.status === 404 || err?.isEndpointMissing) {
        setData(null);
        setError(null);
      } else {
        setError(err?.message || 'Could not load chat bubble skins.');
      }
    } finally {
      setLoading(false);
    }
  }, [rivoUser?.uid, onCountLoaded]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const skins = useMemo<ChatBubbleSkinConfig[]>(
    () => (data?.skins && data.skins.length > 0 ? data.skins : [...CHAT_BUBBLE_SKINS]),
    [data?.skins]
  );

  const activeOwnedMap = useMemo(() => {
    const map = new Map<string, OwnedBubbleWithState>();
    const nowMs = Date.now();
    for (const item of data?.ownedBubbles || []) {
      const active =
        item.expiresAt === null ||
        (Number.isFinite(new Date(item.expiresAt).getTime()) &&
          new Date(item.expiresAt).getTime() > nowMs);
      if (active) {
        map.set(item.bubbleId, item);
      }
    }
    return map;
  }, [data?.ownedBubbles]);

  const freeVipSet = useMemo(() => new Set(data?.freeVipBubbleIds || []), [data?.freeVipBubbleIds]);
  const equippedBubbleId = data?.equippedBubbleId || rivoUser?.chatBubbleId || 'default';
  const walletBalance = data?.walletBalance ?? 0;

  const canEquipSkin = useCallback(
    (skin: ChatBubbleSkinConfig) => activeOwnedMap.has(skin.id) || freeVipSet.has(skin.id),
    [activeOwnedMap, freeVipSet]
  );

  const myItemSkins = useMemo(() => {
    return skins.filter((skin) => canEquipSkin(skin));
  }, [skins, canEquipSkin]);

  const filteredShopSkins = useMemo(() => {
    if (sourceFilter === 'ALL') return skins;
    return skins.filter((s) => s.source === sourceFilter);
  }, [skins, sourceFilter]);

  const handlePurchase = async (skin: ChatBubbleSkinConfig) => {
    if (busyId) return;
    const price = skin.price[3];
    if (walletBalance < price) {
      setError(`Insufficient RIVO Coins. You need ${price.toLocaleString('en-IN')} coins for 3 days.`);
      return;
    }
    setBusyId(skin.id);
    setError(null);
    setNotice(null);
    try {
      const wasOwned = activeOwnedMap.has(skin.id);
      const res = await apiRequest<{
        duplicate: boolean;
        ownership: OwnedChatBubbleRecord;
        walletBalance: number;
        catalog?: BubblesCatalogResponse;
      }>('/api/bubbles/purchase', {
        method: 'POST',
        body: {
          bubbleId: skin.id,
          durationDays: 3,
          idempotencyKey: createIdempotencyKey(`bubble_${skin.id}_3d`),
        },
      });
      if (res.catalog) {
        setData(res.catalog);
      }
      setNotice(
        wasOwned
          ? `${skin.name} extended by +3 days and equipped! Visible to everyone in Voice Rooms.`
          : `${skin.name} unlocked for 3 days and equipped! Visible to everyone in Voice Rooms.`
      );
      setPreviewSkin(null);
      await Promise.all([loadCatalog(), refreshAccount()]);
      onChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Could not purchase chat bubble skin.');
    } finally {
      setBusyId(null);
    }
  };

  const handleEquip = async (bubbleId: string) => {
    if (busyId) return;
    setBusyId(bubbleId);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        equippedBubbleId: string;
        catalog?: BubblesCatalogResponse;
      }>('/api/bubbles/equip', {
        method: 'POST',
        body: { bubbleId },
      });
      if (res.catalog) {
        setData(res.catalog);
      }
      setNotice(
        bubbleId === 'default'
          ? 'Chat bubble removed. Reverted to default plain bubble.'
          : 'Chat bubble equipped! Visible to everyone in Voice Rooms.'
      );
      setPreviewSkin(null);
      await Promise.all([loadCatalog(), refreshAccount()]);
      onChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Could not update chat bubble.');
    } finally {
      setBusyId(null);
    }
  };

  const openPreview = (skin: ChatBubbleSkinConfig) => {
    setPreviewSkin(skin);
    setError(null);
  };

  const renderSkinCard = (skin: ChatBubbleSkinConfig, inMyItems: boolean) => {
    const owned = activeOwnedMap.get(skin.id);
    const vipUnlocked = freeVipSet.has(skin.id);
    const equippable = Boolean(owned || vipUnlocked);
    const isEquipped = equippedBubbleId === skin.id;
    const isBusy = busyId === skin.id;
    const minVip = skin.minVipLevel ?? VIP_FREE_BUBBLE_MIN_LEVEL;
    const price3d = skin.price[3];

    return (
      <div
        key={skin.id}
        className={`rounded-2xl bg-[#0D1524] border p-3 flex flex-col justify-between gap-2.5 transition-colors ${
          isEquipped
            ? 'border-[#F5C451] ring-1 ring-[#F5C451]/45'
            : 'border-[#22324A] hover:border-[#38B6FF]/50'
        }`}
      >
        {/* Dark chat preview stage */}
        <button
          type="button"
          onClick={() => openPreview(skin)}
          className="w-full rounded-xl bg-[#060910] border border-[#1A263A] px-2.5 py-3.5 flex flex-col items-start gap-1 text-left cursor-pointer"
        >
          <span className="text-[10px] font-semibold text-[#9ECDFC] pl-1 truncate max-w-full">
            {rivoUser?.username || 'RIVO User'}
          </span>
          <ChatBubbleMessage
            skinOverride={skin}
            align="left"
            compact
            maxWidthClass="max-w-full"
            plainClassName="rounded-2xl rounded-tl-sm bg-[#162336] border border-[#24364A] text-white px-3 py-1.5 text-xs"
          >
            <span className="text-xs font-semibold whitespace-nowrap">Hello RIVO!</span>
          </ChatBubbleMessage>
        </button>

        {/* Name + price/time metadata */}
        <div className="space-y-1 min-w-0">
          <div className="flex items-center justify-between gap-1.5">
            <p className="text-xs sm:text-sm font-bold text-white truncate">{skin.name}</p>
            {isEquipped && (
              <span className="shrink-0 text-[10px] font-bold text-[#F5C451] inline-flex items-center gap-0.5">
                <CheckCircle2 className="w-3 h-3" />
                Equipped
              </span>
            )}
          </div>

          {inMyItems ? (
            <div className="flex items-center gap-1 text-[11px] font-mono-num text-[#91A1B5]">
              <Clock className="w-3 h-3 shrink-0 text-[#38B6FF]" />
              <span className="truncate">
                {owned
                  ? formatBubbleTimeLeft(owned.expiresAt)
                  : `Included with VIP ${minVip}+`}
              </span>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-1.5 text-[11px]">
              {vipUnlocked ? (
                <span className="inline-flex items-center gap-1 font-semibold text-[#F5C451]">
                  <Crown className="w-3 h-3 shrink-0" />
                  <span>Free (VIP {minVip}+)</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-mono-num font-bold text-[#F5C542]">
                  <CoinIcon size="xs" />
                  {price3d.toLocaleString('en-IN')}
                  <span className="text-[10px] font-normal text-[#91A1B5]">· 3 days</span>
                </span>
              )}
              {owned && (
                <span className="text-[10px] font-mono-num text-emerald-400 truncate">
                  {formatBubbleTimeLeft(owned.expiresAt)}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Buy / Extend & Equip / Remove buttons */}
        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => openPreview(skin)}
            disabled={isBusy}
            className="min-h-[34px] px-2 rounded-lg bg-[#162336] hover:bg-[#1E314A] border border-[#2A3F5B] text-[11px] font-bold text-[#F5C542] cursor-pointer disabled:opacity-50"
          >
            {owned ? 'Extend 3d' : vipUnlocked ? 'Preview' : 'Buy 3d'}
          </button>

          {isEquipped ? (
            <button
              type="button"
              onClick={() => void handleEquip('default')}
              disabled={isBusy}
              className="min-h-[34px] px-2 rounded-lg bg-[#2B1F0A] hover:bg-[#3A2A0E] border border-[#F5C451]/60 text-[11px] font-bold text-[#FCE3A1] cursor-pointer disabled:opacity-50"
            >
              Remove
            </button>
          ) : (
            <button
              type="button"
              onClick={() => (equippable ? void handleEquip(skin.id) : openPreview(skin))}
              disabled={isBusy}
              className={`min-h-[34px] px-2 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-50 ${
                equippable
                  ? 'rivo-electric-gradient text-white hover:brightness-110'
                  : 'bg-[#111A28] border border-[#24364A] text-[#91A1B5] hover:text-white'
              }`}
            >
              {isBusy ? '...' : 'Equip'}
            </button>
          )}
        </div>
      </div>
    );
  };

  const previewPrice = previewSkin ? previewSkin.price[3] : 0;
  const previewLowBalance = previewSkin ? walletBalance < previewPrice : false;

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Header */}
      <div className="rounded-2xl bg-[#0D1627] border border-[#22324A] p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[#38B6FF] shrink-0" />
            <span>{view === 'MY_ITEMS' ? 'My Chat Bubbles' : 'Chat Bubble Skins'}</span>
          </h2>
          <p className="text-[11px] sm:text-xs text-[#91A1B5]">
            {view === 'MY_ITEMS'
              ? 'Equip or remove your active chat bubbles. Expired skins revert automatically.'
              : `3-day duration · Visible to everyone in Voice Room chat. Active VIP ${data?.vipFreeMinLevel ?? VIP_FREE_BUBBLE_MIN_LEVEL}+ unlocks VIP skins free.`}
          </p>
        </div>

        {!hideViewTabs && (
          <div className="inline-flex items-center gap-1 bg-[#070B13] border border-[#24364A] p-1 rounded-xl shrink-0">
            <button
              type="button"
              onClick={() => setView('SHOP')}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                view === 'SHOP'
                  ? 'bg-[#087FFF] text-white'
                  : 'text-[#91A1B5] hover:text-white'
              }`}
            >
              Shop ({skins.length})
            </button>
            <button
              type="button"
              onClick={() => setView('MY_ITEMS')}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                view === 'MY_ITEMS'
                  ? 'bg-[#087FFF] text-white'
                  : 'text-[#91A1B5] hover:text-white'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              My Items ({myItemSkins.length})
            </button>
          </div>
        )}
      </div>

      {/* Currently Equipped Strip */}
      {equippedBubbleId !== 'default' && (
        <div className="rounded-xl bg-[#111A28] border border-[#F5C451]/40 px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs min-w-0">
            <CheckCircle2 className="w-4 h-4 text-[#F5C451] shrink-0" />
            <span className="text-[#C7D0DA] truncate">
              Equipped:{' '}
              <strong className="text-white">
                {skins.find((s) => s.id === equippedBubbleId)?.name || equippedBubbleId}
              </strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleEquip('default')}
            disabled={busyId !== null}
            className="shrink-0 min-h-[32px] px-2.5 rounded-lg bg-[#070A10] hover:bg-[#17253B] border border-[#24364A] text-[11px] font-semibold text-[#C7D0DA] hover:text-white inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Remove
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/35 px-3.5 py-2.5 text-xs text-red-200 flex items-center justify-between gap-2">
          <span>{error}</span>
          {error.toLowerCase().includes('insufficient') && onNeedCoins && (
            <button
              type="button"
              onClick={onNeedCoins}
              className="shrink-0 px-2.5 py-1 rounded-lg bg-[#F5C542] text-[#070A10] font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
            >
              <Wallet className="w-3 h-3" />
              Recharge
            </button>
          )}
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-3.5 py-2.5 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {/* Shop Filter Row */}
      {view === 'SHOP' && (
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'ALL', label: `All (${skins.length})` },
              { id: 'shop', label: `Standard (${skins.filter((s) => s.source === 'shop').length})` },
              { id: 'vip', label: `VIP (${skins.filter((s) => s.source === 'vip').length})` },
              { id: 'event', label: `Special (${skins.filter((s) => s.source === 'event').length})` },
            ] as const
          ).map((chip) => {
            const active = sourceFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setSourceFilter(chip.id)}
                className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#087FFF] text-white'
                    : 'bg-[#111A28] border border-[#24364A] text-[#91A1B5] hover:text-white'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Grid */}
      {loading && !data ? (
        <div className="rounded-2xl bg-[#0D1524] border border-[#22324A] p-8 text-center text-xs text-[#91A1B5]">
          Loading chat bubble skins...
        </div>
      ) : view === 'MY_ITEMS' ? (
        myItemSkins.length === 0 ? (
          <div className="rounded-2xl bg-[#0D1524] border border-[#22324A] p-7 text-center space-y-3">
            <p className="text-sm font-semibold text-white">No active chat bubble skins yet</p>
            <p className="text-xs text-[#91A1B5]">
              Buy any skin for 3 days or reach VIP {VIP_FREE_BUBBLE_MIN_LEVEL}+ to unlock VIP skins free.
            </p>
            {!hideViewTabs && (
              <button
                type="button"
                onClick={() => setView('SHOP')}
                className="min-h-[38px] px-4 rounded-xl rivo-electric-gradient text-white text-xs font-bold cursor-pointer"
              >
                Browse Bubble Shop
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {myItemSkins.map((skin) => renderSkinCard(skin, true))}
          </div>
        )
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {filteredShopSkins.map((skin) => renderSkinCard(skin, false))}
        </div>
      )}

      {/* Preview & 3-Day Purchase Modal */}
      {previewSkin && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewSkin(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#0F1726] border border-[#263B57] p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white">{previewSkin.name}</h3>
                <p className="text-xs text-[#91A1B5] mt-0.5">{previewSkin.tagline}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewSkin(null)}
                aria-label="Close preview"
                className="w-8 h-8 rounded-lg bg-[#162336] text-[#91A1B5] hover:text-white inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Live dark chat preview */}
            <div className="rounded-xl bg-[#060910] border border-[#1E2E45] p-4 space-y-3">
              <div className="flex flex-col items-start gap-1">
                <span className="text-[11px] font-semibold text-[#9ECDFC] pl-1">
                  {rivoUser?.username || 'RIVO Star'}
                </span>
                <ChatBubbleMessage
                  skinOverride={previewSkin}
                  align="left"
                  eager
                  maxWidthClass="max-w-[85%]"
                >
                  <span className="text-sm font-medium">Hello RIVO! ✨</span>
                </ChatBubbleMessage>
              </div>
              <div className="flex flex-col items-end gap-1">
                <ChatBubbleMessage
                  skinOverride={previewSkin}
                  align="right"
                  eager
                  maxWidthClass="max-w-[85%]"
                >
                  <span className="text-xs leading-snug">
                    Visible to everyone in Voice Room chat while equipped!
                  </span>
                </ChatBubbleMessage>
              </div>
            </div>

            {/* 3-day fixed duration summary */}
            <div className="rounded-xl bg-[#070B13] border border-[#24364A] px-3.5 py-2.5 flex items-center justify-between text-xs">
              <div className="space-y-0.5">
                <p className="font-semibold text-white">Duration: 3 Days</p>
                <p className="text-[11px] text-[#91A1B5]">
                  Buying again extends your active expiry by +3 days.
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-sm font-mono-num font-bold text-[#F5C542] shrink-0">
                <CoinIcon size="xs" />
                {previewPrice.toLocaleString('en-IN')}
              </span>
            </div>

            {/* Status info */}
            {activeOwnedMap.has(previewSkin.id) && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/35 px-3 py-2 text-xs text-emerald-200 flex items-center justify-between">
                <span>Active Ownership</span>
                <span className="font-mono-num font-semibold">
                  {formatBubbleTimeLeft(activeOwnedMap.get(previewSkin.id)?.expiresAt)}
                </span>
              </div>
            )}

            {/* Low balance Recharge banner */}
            {previewLowBalance && !freeVipSet.has(previewSkin.id) && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 px-3 py-2.5 text-xs text-amber-200 flex items-center justify-between gap-2">
                <span>
                  Balance: <strong className="font-mono-num">{walletBalance.toLocaleString('en-IN')}</strong> · Need{' '}
                  <strong className="font-mono-num">{(previewPrice - walletBalance).toLocaleString('en-IN')}</strong> more
                </span>
                {onNeedCoins && (
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewSkin(null);
                      onNeedCoins();
                    }}
                    className="shrink-0 px-3 py-1.5 rounded-lg bg-[#F5C542] text-[#070A10] font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Wallet className="w-3 h-3" />
                    Recharge
                  </button>
                )}
              </div>
            )}

            {/* Modal actions */}
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {equippedBubbleId === previewSkin.id && (
                <button
                  type="button"
                  onClick={() => void handleEquip('default')}
                  disabled={busyId !== null}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#162336] border border-[#2A3F5B] text-xs font-semibold text-[#C7D0DA] hover:text-white cursor-pointer"
                >
                  Remove
                </button>
              )}

              {canEquipSkin(previewSkin) && equippedBubbleId !== previewSkin.id && (
                <button
                  type="button"
                  onClick={() => void handleEquip(previewSkin.id)}
                  disabled={busyId !== null}
                  className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {busyId === previewSkin.id ? 'Equipping...' : 'Equip Now'}
                </button>
              )}

              {previewSkin.source === 'vip' && !freeVipSet.has(previewSkin.id) && onNeedVipRenew && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewSkin(null);
                    onNeedVipRenew();
                  }}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#231B0E] border border-[#F5C451]/50 text-[#F5C451] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Crown className="w-3.5 h-3.5" />
                  <span>Free w/ VIP {previewSkin.minVipLevel ?? VIP_FREE_BUBBLE_MIN_LEVEL}+</span>
                </button>
              )}

              {!freeVipSet.has(previewSkin.id) && (
                previewLowBalance && onNeedCoins ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewSkin(null);
                      onNeedCoins();
                    }}
                    className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-[#D99B26] to-[#F5C451] text-[#070A10] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>Recharge Coins</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handlePurchase(previewSkin)}
                    disabled={busyId !== null}
                    className="min-h-[40px] px-4 rounded-xl rivo-electric-gradient hover:brightness-110 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <CoinIcon size="xs" />
                    <span>
                      {busyId === previewSkin.id
                        ? 'Processing...'
                        : `${activeOwnedMap.has(previewSkin.id) ? 'Extend 3d' : 'Buy 3d'} · ${previewPrice.toLocaleString('en-IN')}`}
                    </span>
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
