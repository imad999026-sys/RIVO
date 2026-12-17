import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Crown,
  Film,
  Play,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { apiRequest, createIdempotencyKey } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  ENTRANCE_DURATIONS,
  SHOP_BANNER_ENTRANCES,
  SHOP_FULLSCREEN_ENTRANCES,
  formatShopTimeLeft,
  type EntranceDurationDays,
  type ShopEntranceItemConfig,
} from '../config/shopCatalog';
import {
  ShopBannerEntranceOverlay,
  ShopFullScreenEntranceOverlay,
  type ShopEntranceRenderData,
} from './ShopEntranceEffects';
import { CoinIcon } from './CoinIcon';
import type { OwnedShopEntranceRecord } from '../types/rivo';

interface OwnedEntranceWithState extends OwnedShopEntranceRecord {
  isActive: boolean;
  remainingMs: number;
}

interface EntrancesCatalogResponse {
  bannerEntrances: ShopEntranceItemConfig[];
  fullScreenEntrances: ShopEntranceItemConfig[];
  ownedEntrances: OwnedEntranceWithState[];
  equippedEntranceId: string;
  vipActive: boolean;
  effectiveVipLevel: number;
  walletBalance: number;
  cooldownMs: number;
}

export function ShopEntrancesSection({
  onNeedCoins,
  onChanged,
}: {
  onNeedCoins?: () => void;
  onChanged?: () => void;
}) {
  const { rivoUser, refreshAccount } = useAuth();
  const [filter, setFilter] = useState<'ALL' | 'BANNER' | 'FULL_SCREEN'>('ALL');
  const [data, setData] = useState<EntrancesCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedItem, setSelectedItem] = useState<ShopEntranceItemConfig | null>(null);
  const [durationDays, setDurationDays] = useState<EntranceDurationDays>(3);
  const [livePreview, setLivePreview] = useState<{
    kind: 'BANNER' | 'FULL_SCREEN';
    render: ShopEntranceRenderData;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadCatalog = useCallback(async () => {
    if (!rivoUser?.uid) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiRequest<EntrancesCatalogResponse>('/api/shop/entrances/catalog');
      setData(res);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Could not load entrance effects.');
    } finally {
      setLoading(false);
    }
  }, [rivoUser?.uid]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const bannerItems = useMemo(
    () => (data?.bannerEntrances?.length ? data.bannerEntrances : [...SHOP_BANNER_ENTRANCES]),
    [data?.bannerEntrances]
  );
  const fullScreenItems = useMemo(
    () =>
      data?.fullScreenEntrances?.length
        ? data.fullScreenEntrances
        : [...SHOP_FULLSCREEN_ENTRANCES],
    [data?.fullScreenEntrances]
  );

  const ownedMap = useMemo(() => {
    const map = new Map<string, OwnedEntranceWithState>();
    for (const item of data?.ownedEntrances || []) {
      if (item.isActive) map.set(item.entranceId, item);
    }
    return map;
  }, [data?.ownedEntrances]);

  const equippedId = data?.equippedEntranceId || 'none';
  const balance = data?.walletBalance ?? 0;

  const triggerPreview = (item: ShopEntranceItemConfig) => {
    const username = rivoUser?.username || 'RIVO Member';
    const vipLvl =
      rivoUser?.vipSubscriptionStatus === 'ACTIVE' ? Math.max(0, rivoUser.vipLevel || 0) : 0;
    setLivePreview({
      kind: item.kind,
      render: {
        eventId: `preview_${item.id}_${Date.now()}`,
        entranceEffectId: item.id,
        username,
        avatarUrl: rivoUser?.avatarUrl || '',
        frameId: rivoUser?.frameId || 'default',
        nameColor: vipLvl > 0 ? rivoUser?.nameColor || '#F5C451' : '#FFFFFF',
        vipLevel: vipLvl,
      },
    });
  };

  const handlePurchase = async (item: ShopEntranceItemConfig, dur: EntranceDurationDays) => {
    if (busyId) return;
    setBusyId(item.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        catalog?: EntrancesCatalogResponse;
      }>('/api/shop/entrances/purchase', {
        method: 'POST',
        body: {
          entranceId: item.id,
          durationDays: dur,
          idempotencyKey: createIdempotencyKey(`ent_${item.id}_${dur}`),
        },
      });
      if (res.catalog) setData(res.catalog);
      setNotice(`${item.name} unlocked for ${dur} days and equipped for room entrances.`);
      setSelectedItem(null);
      await Promise.all([loadCatalog(), refreshAccount()]);
      onChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Could not purchase entrance effect.');
    } finally {
      setBusyId(null);
    }
  };

  const handleEquip = async (entranceId: string, label: string) => {
    if (busyId) return;
    setBusyId(entranceId);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ catalog?: EntrancesCatalogResponse }>(
        '/api/shop/entrances/equip',
        {
          method: 'POST',
          body: { entranceId },
        }
      );
      if (res.catalog) setData(res.catalog);
      setNotice(
        entranceId === 'none'
          ? 'Entrance effect removed.'
          : entranceId === 'vip_default'
            ? 'Switched back to your VIP tier entrance effect.'
            : `${label} is now equipped for room entrances.`
      );
      setSelectedItem(null);
      await refreshAccount();
      onChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Could not update entrance effect.');
    } finally {
      setBusyId(null);
    }
  };

  const visibleItems = useMemo(() => {
    if (filter === 'BANNER') return bannerItems;
    if (filter === 'FULL_SCREEN') return fullScreenItems;
    return [...fullScreenItems, ...bannerItems];
  }, [filter, bannerItems, fullScreenItems]);

  const selectedOwned = selectedItem ? ownedMap.get(selectedItem.id) : undefined;
  const selectedPrice = selectedItem ? selectedItem.price[durationDays] : 0;
  const selectedInsufficient = Boolean(selectedItem && balance < selectedPrice);

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Header Banner */}
      <div className="rounded-2xl bg-[#0D1627] border border-[#22324A] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#38B6FF] shrink-0" />
              <span>Room Entrance Effects</span>
            </h2>
            <p className="text-xs text-[#91A1B5] mt-0.5">
              10 coded banner entrances and 6 skippable full-screen animations. Active purchased entrances override VIP effects; full-screen entrances play up to once per room every 10 seconds.
            </p>
          </div>
          {data?.vipActive && (data?.effectiveVipLevel || 0) >= 3 && (
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => void handleEquip('vip_default', 'VIP Entrance')}
              className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer border transition ${
                equippedId === 'vip_default'
                  ? 'bg-[#F5C451]/20 border-[#F5C451] text-[#FDE68A]'
                  : 'bg-[#111A28] border-[#24364A] text-[#C7D0DA] hover:text-white'
              }`}
            >
              <Crown className="w-3.5 h-3.5 text-[#F5C451]" />
              <span>
                {equippedId === 'vip_default'
                  ? `VIP ${data.effectiveVipLevel} Active`
                  : `Use VIP ${data.effectiveVipLevel} Effect`}
              </span>
            </button>
          )}
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {[
            { id: 'ALL' as const, label: `All (${bannerItems.length + fullScreenItems.length})` },
            { id: 'FULL_SCREEN' as const, label: `Full-Screen (${fullScreenItems.length})` },
            { id: 'BANNER' as const, label: `Banner Effects (${bannerItems.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition ${
                filter === tab.id
                  ? 'bg-[#087FFF] text-white'
                  : 'bg-[#09101D] border border-[#22324A] text-[#91A1B5] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-red-500/12 border border-red-500/40 px-3.5 py-2.5 text-xs text-red-200 flex items-center justify-between gap-2">
          <span>{error}</span>
          {error.toLowerCase().includes('insufficient') && onNeedCoins && (
            <button
              type="button"
              onClick={onNeedCoins}
              className="px-3 py-1.5 rounded-lg bg-[#F5C542] text-[#0B101A] font-bold whitespace-nowrap cursor-pointer"
            >
              Recharge
            </button>
          )}
        </div>
      )}

      {notice && (
        <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/40 px-3.5 py-2.5 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-48 rounded-2xl bg-[#0D1627] border border-[#1E2E47] animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3.5">
          {visibleItems.map((item) => {
            const owned = ownedMap.get(item.id);
            const isEquipped = equippedId === item.id;
            const [c1, c2] = item.colors;

            return (
              <div
                key={item.id}
                className={`rounded-2xl border overflow-hidden flex flex-col transition ${
                  isEquipped
                    ? 'bg-[#101C32] border-[#38B6FF]'
                    : owned
                      ? 'bg-[#0D1627] border-emerald-500/45'
                      : 'bg-[#0C1424] border-[#1E2E47] hover:border-[#38B6FF]/55'
                }`}
              >
                {/* Visual Stage Thumbnail */}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedItem(item);
                    setDurationDays(3);
                    setError(null);
                  }}
                  className="relative h-28 sm:h-32 w-full overflow-hidden flex items-center justify-center cursor-pointer text-left"
                  style={{
                    background: `radial-gradient(circle at 50% 45%, ${c1}3A 0%, ${c2}22 50%, #070B14 100%)`,
                  }}
                >
                  {item.kind === 'FULL_SCREEN' && item.artworkUrl ? (
                    <img
                      src={item.artworkUrl}
                      alt={item.name}
                      referrerPolicy="no-referrer"
                      className="w-20 h-20 sm:w-24 sm:h-24 object-contain drop-shadow-[0_8px_18px_rgba(0,0,0,0.65)]"
                    />
                  ) : (
                    <div
                      className="w-[86%] h-11 rounded-full border flex items-center gap-2 px-3 shadow-lg"
                      style={{
                        background: `linear-gradient(95deg, rgba(10,14,26,0.92), ${c1}35, rgba(10,14,26,0.92))`,
                        borderColor: `${c1}AA`,
                      }}
                    >
                      <span
                        className="w-6 h-6 rounded-full shrink-0 flex items-center justify-center"
                        style={{ backgroundColor: `${c1}33`, color: c1 }}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="h-2 w-16 rounded bg-white/80" />
                        <div
                          className="h-1.5 w-11 rounded mt-1 opacity-75"
                          style={{ backgroundColor: c1 }}
                        />
                      </div>
                    </div>
                  )}

                  {isEquipped && (
                    <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#087FFF] text-white flex items-center justify-center shadow">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    </span>
                  )}
                  {item.kind === 'FULL_SCREEN' && (
                    <span className="absolute top-2 left-2 text-[10px] font-bold text-[#FDE68A] inline-flex items-center gap-1 bg-black/55 px-2 py-0.5 rounded-md">
                      <Film className="w-3 h-3" />
                      <span>Full</span>
                    </span>
                  )}
                </button>

                {/* Info + Actions */}
                <div className="p-2.5 sm:p-3 flex-1 flex flex-col justify-between gap-2">
                  <div>
                    <p className="text-xs sm:text-sm font-bold text-white truncate">{item.name}</p>
                    <p className="text-[11px] text-[#91A1B5] mt-0.5 truncate">
                      {item.kind === 'FULL_SCREEN' ? 'Full-Screen' : 'Banner'} ·{' '}
                      {owned ? formatShopTimeLeft(owned.expiresAt) : '3 / 7 / 15 days'}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1 font-mono-num tabular-nums text-xs font-bold text-[#F5C542]">
                      <CoinIcon size="xs" />
                      <span>{item.price[3].toLocaleString('en-IN')}</span>
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => triggerPreview(item)}
                        title={`Preview ${item.name} with your name`}
                        className="min-h-[32px] px-2 rounded-lg bg-[#162336] hover:bg-[#1E314A] border border-[#24364A] text-[11px] font-semibold text-[#C7D0DA] hover:text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3 h-3 text-[#38B6FF]" />
                        <span>Preview</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedItem(item);
                          setDurationDays(3);
                          setError(null);
                        }}
                        className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                          isEquipped
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : owned
                              ? 'bg-[#087FFF] text-white'
                              : 'bg-gradient-to-r from-[#087FFF] to-[#38B6FF] text-white'
                        }`}
                      >
                        {isEquipped ? 'Active' : owned ? 'Equip' : 'Buy'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Detail / Purchase / Equip Modal */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedItem(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[#0B1220] border border-[#24364A] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-[#38B6FF] font-semibold">
                  {selectedItem.kind === 'FULL_SCREEN'
                    ? 'Full-Screen Room Entrance (3–4s, skippable)'
                    : 'Coded Banner Entrance Effect'}
                </p>
                <h3 className="text-lg font-bold text-white truncate">{selectedItem.name}</h3>
                <p className="text-xs text-[#91A1B5] mt-0.5">{selectedItem.tagline}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                aria-label="Close"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-[#111A28] border border-[#24364A] text-[#C7D0DA] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedOwned && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-3.5 py-2.5 flex items-center justify-between text-xs text-emerald-200">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Owned · {formatShopTimeLeft(selectedOwned.expiresAt)}</span>
                </span>
                <span>Buying again extends time</span>
              </div>
            )}

            {/* Preview Button */}
            <button
              type="button"
              onClick={() => triggerPreview(selectedItem)}
              className="w-full min-h-[44px] rounded-xl bg-[#132036] hover:bg-[#1B2C4A] border border-[#38B6FF]/50 text-xs font-bold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Play className="w-4 h-4 text-[#38B6FF]" />
              <span>Preview on &ldquo;{rivoUser?.username || 'Your Name'}&rdquo;</span>
            </button>

            {/* Duration Selector (3, 7, 15 days) */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#C7D0DA]">Select Duration</p>
              <div className="grid grid-cols-3 gap-2">
                {ENTRANCE_DURATIONS.map((d) => {
                  const active = durationDays === d;
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDurationDays(d)}
                      className={`min-h-[54px] rounded-xl border p-2 text-center transition cursor-pointer ${
                        active
                          ? 'bg-[#087FFF]/20 border-[#38B6FF] text-white'
                          : 'bg-[#111A28] border-[#24364A] text-[#91A1B5] hover:text-white'
                      }`}
                    >
                      <p className="text-xs font-bold">{d} Days</p>
                      <p className="mt-0.5 text-xs font-mono-num tabular-nums font-bold text-[#F5C542] inline-flex items-center justify-center gap-1">
                        <CoinIcon size="xs" />
                        <span>{selectedItem.price[d].toLocaleString('en-IN')}</span>
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Balance & Low Balance Recharge Shortcut */}
            <div className="flex items-center justify-between text-xs text-[#91A1B5] pt-1">
              <span>Your balance</span>
              <span className="font-mono-num tabular-nums font-bold text-[#F5C542] inline-flex items-center gap-1">
                <CoinIcon size="xs" />
                <span>{balance.toLocaleString('en-IN')}</span>
              </span>
            </div>

            <div className="flex flex-col gap-2">
              {selectedOwned && equippedId !== selectedItem.id && (
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void handleEquip(selectedItem.id, selectedItem.name)}
                  className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white cursor-pointer"
                >
                  Equip Now
                </button>
              )}
              {equippedId === selectedItem.id && (
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() =>
                    void handleEquip(
                      data?.vipActive && (data?.effectiveVipLevel || 0) >= 3 ? 'vip_default' : 'none',
                      'Default'
                    )
                  }
                  className="w-full min-h-[44px] rounded-xl bg-[#162336] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white cursor-pointer"
                >
                  Remove / Unequip
                </button>
              )}

              {selectedInsufficient ? (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedItem(null);
                    onNeedCoins?.();
                  }}
                  className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-[#F59E0B] to-[#F5C542] text-[#0B101A] text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Wallet className="w-4 h-4" />
                  <span>
                    Low Balance · Recharge ({(selectedPrice - balance).toLocaleString('en-IN')} more needed)
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void handlePurchase(selectedItem, durationDays)}
                  className="w-full min-h-[46px] rounded-xl rivo-electric-gradient hover:brightness-110 text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <CoinIcon size="xs" />
                  <span>
                    {busyId === selectedItem.id
                      ? 'Processing...'
                      : selectedOwned
                        ? `Extend +${durationDays} Days · ${selectedPrice.toLocaleString('en-IN')} Coins`
                        : `Buy for ${durationDays} Days · ${selectedPrice.toLocaleString('en-IN')} Coins`}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Live Preview Overlays (plays with user's own name & avatar!) */}
      {livePreview?.kind === 'BANNER' && (
        <ShopBannerEntranceOverlay
          data={livePreview.render}
          onComplete={() => setLivePreview(null)}
          zIndexClass="z-[98]"
        />
      )}
      {livePreview?.kind === 'FULL_SCREEN' && (
        <ShopFullScreenEntranceOverlay
          data={livePreview.render}
          onComplete={() => setLivePreview(null)}
          zIndexClass="z-[98]"
        />
      )}
    </div>
  );
}
