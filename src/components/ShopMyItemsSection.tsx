import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Crown,
  Gem,
  Image as ImageIcon,
  MessageSquare,
  Package,
  Play,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatShopTimeLeft } from '../config/shopCatalog';
import {
  ShopBannerEntranceOverlay,
  ShopFullScreenEntranceOverlay,
  type ShopEntranceRenderData,
} from './ShopEntranceEffects';
import { AvatarWithFrame } from './AvatarWithFrame';
import type { RoomBackgroundConfig } from '../types/rivo';

interface MyItemsResponse {
  frames: {
    frameId: string;
    name: string;
    expiresAt: string;
    remainingMs: number;
    isEquipped: boolean;
  }[];
  entrances: {
    entranceId: string;
    kind: 'BANNER' | 'FULL_SCREEN';
    name: string;
    colors: [string, string, string];
    artworkUrl: string | null;
    expiresAt: string;
    remainingMs: number;
    isEquipped: boolean;
  }[];
  wallpapers: {
    wallpaperId: string;
    name: string;
    image: string;
    accentHex: string;
    expiresAt: string;
    remainingMs: number;
    appliedRooms: { id: string; title: string }[];
    isEquipped: boolean;
  }[];
  bubbles: {
    bubbleId: string;
    name: string;
    image: string;
    expiresAt: string | null;
    remainingMs: number | null;
    isEquipped: boolean;
  }[];
  rings: {
    ringId: string;
    name: string;
    priceCoins: number;
    expiresAt: string | null;
    remainingMs: number | null;
    isEquipped: boolean;
  }[];
  ownedRooms: {
    id: string;
    title: string;
    roomCode: string;
    background?: RoomBackgroundConfig;
  }[];
  equippedFrameId: string;
  equippedEntranceId: string;
  equippedBubbleId: string;
  equippedRingId: string | null;
  vipActive: boolean;
  effectiveVipLevel: number;
  walletBalance: number;
  totalOwnedCount: number;
}

type CategoryFilter = 'ALL' | 'FRAMES' | 'ENTRANCES' | 'WALLPAPERS' | 'BUBBLES' | 'RINGS';

export function ShopMyItemsSection({
  onBrowseTab,
  onNeedCoins,
  onChanged,
}: {
  onBrowseTab: (tab: 'FRAMES' | 'ENTRANCES' | 'BACKGROUNDS' | 'BUBBLES' | 'RINGS') => void;
  onNeedCoins?: () => void;
  onChanged?: () => void;
}) {
  const { rivoUser, refreshAccount } = useAuth();
  const [data, setData] = useState<MyItemsResponse | null>(null);
  const [filter, setFilter] = useState<CategoryFilter>('ALL');
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [livePreview, setLivePreview] = useState<{
    kind: 'BANNER' | 'FULL_SCREEN';
    render: ShopEntranceRenderData;
  } | null>(null);

  const loadMyItems = useCallback(async () => {
    if (!rivoUser?.uid) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiRequest<MyItemsResponse>('/api/shop/my-items');
      setData(res);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Could not load your items.');
    } finally {
      setLoading(false);
    }
  }, [rivoUser?.uid]);

  useEffect(() => {
    void loadMyItems();
  }, [loadMyItems]);

  const runAction = async (key: string, fn: () => Promise<void>, successMessage: string) => {
    if (busyKey) return;
    setBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(successMessage);
      await Promise.all([loadMyItems(), refreshAccount()]);
      onChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Action failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const showCategory = (cat: CategoryFilter) => filter === 'ALL' || filter === cat;

  return (
    <div className="space-y-4 w-full min-w-0">
      <div className="rounded-2xl bg-[#0D1627] border border-[#22324A] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
              <Package className="w-4 h-4 text-[#38B6FF]" />
              <span>My Owned Items</span>
            </h2>
            <p className="text-xs text-[#91A1B5] mt-0.5">
              All active frames, entrances, room wallpapers, chat bubbles, and rings with time left.
            </p>
          </div>
          {onNeedCoins && (
            <button
              type="button"
              onClick={onNeedCoins}
              className="min-h-[36px] px-3 rounded-xl bg-[#111A28] border border-[#F5C542]/40 text-xs font-semibold text-[#F5C542] hover:bg-[#182438] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>Recharge</span>
            </button>
          )}
        </div>

        {/* Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {[
            { id: 'ALL' as const, label: `All (${data?.totalOwnedCount ?? 0})` },
            { id: 'FRAMES' as const, label: `Frames (${data?.frames.length ?? 0})` },
            { id: 'ENTRANCES' as const, label: `Entrances (${data?.entrances.length ?? 0})` },
            { id: 'WALLPAPERS' as const, label: `Backgrounds (${data?.wallpapers.length ?? 0})` },
            { id: 'BUBBLES' as const, label: `Bubbles (${data?.bubbles.length ?? 0})` },
            { id: 'RINGS' as const, label: `Rings (${data?.rings.length ?? 0})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition ${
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
        <div className="rounded-xl bg-red-500/12 border border-red-500/40 px-3.5 py-2.5 text-xs text-red-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/40 px-3.5 py-2.5 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-20 rounded-2xl bg-[#0D1627] border border-[#1E2E47] animate-pulse" />
          ))}
        </div>
      ) : (data?.totalOwnedCount || 0) === 0 ? (
        <div className="rounded-2xl bg-[#0D1627] border border-[#22324A] p-8 text-center space-y-3">
          <Package className="w-9 h-9 text-[#38B6FF] mx-auto opacity-80" />
          <p className="text-sm font-bold text-white">No owned Shop items yet</p>
          <p className="text-xs text-[#91A1B5] max-w-sm mx-auto">
            Items you purchase across Frames, Entrances, Backgrounds, Bubbles, and Rings appear here with their remaining time and quick equip switches.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onBrowseTab('ENTRANCES')}
              className="min-h-[38px] px-4 rounded-xl bg-[#087FFF] text-xs font-bold text-white cursor-pointer"
            >
              Browse Entrances
            </button>
            <button
              type="button"
              onClick={() => onBrowseTab('BACKGROUNDS')}
              className="min-h-[38px] px-4 rounded-xl bg-[#111A28] border border-[#24364A] text-xs font-semibold text-white cursor-pointer"
            >
              Browse Backgrounds
            </button>
            <button
              type="button"
              onClick={() => onBrowseTab('BUBBLES')}
              className="min-h-[38px] px-4 rounded-xl bg-[#111A28] border border-[#24364A] text-xs font-semibold text-white cursor-pointer"
            >
              Browse Bubbles
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* ENTRANCES */}
          {showCategory('ENTRANCES') && (data?.entrances.length || 0) > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-[#C7D0DA] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#38B6FF]" />
                  <span>Entrance Effects ({data?.entrances.length})</span>
                </h3>
                {data?.vipActive && data.effectiveVipLevel >= 3 && (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() =>
                      void runAction(
                        'ent:vip_default',
                        async () => {
                          await apiRequest('/api/shop/entrances/equip', {
                            method: 'POST',
                            body: { entranceId: 'vip_default' },
                          });
                        },
                        `Switched back to VIP ${data.effectiveVipLevel} entrance effect.`
                      )
                    }
                    className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer border ${
                      data.equippedEntranceId === 'vip_default'
                        ? 'bg-[#F5C451]/20 border-[#F5C451] text-[#FDE68A]'
                        : 'bg-[#111A28] border-[#24364A] text-[#C7D0DA] hover:text-white'
                    }`}
                  >
                    <Crown className="w-3 h-3 text-[#F5C451]" />
                    <span>
                      {data.equippedEntranceId === 'vip_default'
                        ? 'Using VIP Default'
                        : 'Switch to VIP Default'}
                    </span>
                  </button>
                )}
              </div>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {data!.entrances.map((item) => (
                  <div
                    key={item.entranceId}
                    className={`rounded-2xl border p-3 flex items-center justify-between gap-3 ${
                      item.isEquipped
                        ? 'bg-[#101C32] border-[#38B6FF]'
                        : 'bg-[#0D1627] border-[#1E2E47]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 overflow-hidden border border-white/15"
                        style={{
                          background: `radial-gradient(circle, ${item.colors[0]}44 0%, #070B14 100%)`,
                        }}
                      >
                        {item.artworkUrl ? (
                          <img
                            src={item.artworkUrl}
                            alt={item.name}
                            referrerPolicy="no-referrer"
                            className="w-9 h-9 object-contain"
                          />
                        ) : (
                          <Sparkles className="w-5 h-5" style={{ color: item.colors[0] }} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold text-white truncate">{item.name}</p>
                          {item.isEquipped && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#38B6FF] shrink-0" />
                          )}
                        </div>
                        <p className="text-[11px] text-[#91A1B5] flex items-center gap-1 mt-0.5">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>
                            {item.kind === 'FULL_SCREEN' ? 'Full-Screen' : 'Banner'} ·{' '}
                            {formatShopTimeLeft(item.expiresAt)}
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          const vipLvl =
                            rivoUser?.vipSubscriptionStatus === 'ACTIVE'
                              ? Math.max(0, rivoUser.vipLevel || 0)
                              : 0;
                          setLivePreview({
                            kind: item.kind,
                            render: {
                              eventId: `my_prev_${item.entranceId}_${Date.now()}`,
                              entranceEffectId: item.entranceId,
                              username: rivoUser?.username || 'RIVO Member',
                              avatarUrl: rivoUser?.avatarUrl || '',
                              frameId: rivoUser?.frameId || 'default',
                              nameColor: vipLvl > 0 ? rivoUser?.nameColor || '#F5C451' : '#FFFFFF',
                              vipLevel: vipLvl,
                            },
                          });
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg bg-[#162336] border border-[#24364A] text-[11px] font-semibold text-white cursor-pointer"
                        aria-label={`Preview ${item.name}`}
                      >
                        <Play className="w-3.5 h-3.5 text-[#38B6FF]" />
                      </button>
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void runAction(
                            `ent:${item.entranceId}`,
                            async () => {
                              await apiRequest('/api/shop/entrances/equip', {
                                method: 'POST',
                                body: {
                                  entranceId: item.isEquipped
                                    ? data?.vipActive && data.effectiveVipLevel >= 3
                                      ? 'vip_default'
                                      : 'none'
                                    : item.entranceId,
                                },
                              });
                            },
                            item.isEquipped ? `${item.name} unequipped.` : `${item.name} equipped!`
                          )
                        }
                        className={`min-h-[34px] px-3 rounded-lg text-[11px] font-bold cursor-pointer ${
                          item.isEquipped
                            ? 'bg-[#162336] border border-[#24364A] text-[#C7D0DA]'
                            : 'bg-[#087FFF] text-white'
                        }`}
                      >
                        {item.isEquipped ? 'Remove' : 'Equip'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* ROOM WALLPAPERS */}
          {showCategory('WALLPAPERS') && (data?.wallpapers.length || 0) > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-xs font-bold text-[#C7D0DA] flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-[#38B6FF]" />
                <span>Voice Room Wallpapers ({data?.wallpapers.length})</span>
              </h3>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {data!.wallpapers.map((wp) => (
                  <div
                    key={wp.wallpaperId}
                    className={`rounded-2xl border p-3 flex items-center justify-between gap-3 ${
                      wp.isEquipped
                        ? 'bg-[#101C32] border-[#38B6FF]'
                        : 'bg-[#0D1627] border-[#1E2E47]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={wp.image}
                        alt={wp.name}
                        referrerPolicy="no-referrer"
                        className="w-11 h-14 rounded-lg object-cover border border-white/15 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold text-white truncate">{wp.name}</p>
                          {wp.isEquipped && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#38B6FF] shrink-0" />
                          )}
                        </div>
                        <p className="text-[11px] text-[#91A1B5] flex items-center gap-1 mt-0.5">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>{formatShopTimeLeft(wp.expiresAt)}</span>
                        </p>
                        {wp.appliedRooms.length > 0 && (
                          <p className="text-[10px] text-emerald-300 truncate mt-0.5">
                            Applied in {wp.appliedRooms.map((r) => r.title).join(', ')}
                          </p>
                        )}
                      </div>
                    </div>
                    {data!.ownedRooms.length > 0 && (
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void runAction(
                            `wp:${wp.wallpaperId}`,
                            async () => {
                              await apiRequest(
                                `/api/rooms/${encodeURIComponent(data!.ownedRooms[0].id)}/background/wallpaper`,
                                {
                                  method: 'POST',
                                  body: { wallpaperId: wp.wallpaperId },
                                }
                              );
                            },
                            `Applied "${wp.name}" to ${data!.ownedRooms[0].title}!`
                          )
                        }
                        className="min-h-[34px] px-3 rounded-lg bg-[#087FFF] text-[11px] font-bold text-white whitespace-nowrap cursor-pointer shrink-0"
                      >
                        {wp.isEquipped ? 'Re-apply' : 'Apply'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* CHAT BUBBLES */}
          {showCategory('BUBBLES') && (data?.bubbles.length || 0) > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-xs font-bold text-[#C7D0DA] flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-[#38B6FF]" />
                <span>Chat Bubbles ({data?.bubbles.length})</span>
              </h3>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {data!.bubbles.map((b) => (
                  <div
                    key={b.bubbleId}
                    className={`rounded-2xl border p-3 flex items-center justify-between gap-3 ${
                      b.isEquipped
                        ? 'bg-[#101C32] border-[#38B6FF]'
                        : 'bg-[#0D1627] border-[#1E2E47]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={b.image}
                        alt={b.name}
                        referrerPolicy="no-referrer"
                        className="w-16 h-9 object-contain shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold text-white truncate">{b.name}</p>
                          {b.isEquipped && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#38B6FF] shrink-0" />
                          )}
                        </div>
                        <p className="text-[11px] text-[#91A1B5] flex items-center gap-1 mt-0.5">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>{formatShopTimeLeft(b.expiresAt)}</span>
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() =>
                        void runAction(
                          `bbl:${b.bubbleId}`,
                          async () => {
                            await apiRequest('/api/bubbles/equip', {
                              method: 'POST',
                              body: { bubbleId: b.isEquipped ? 'default' : b.bubbleId },
                            });
                          },
                          b.isEquipped ? `${b.name} removed.` : `${b.name} equipped!`
                        )
                      }
                      className={`min-h-[34px] px-3 rounded-lg text-[11px] font-bold cursor-pointer shrink-0 ${
                        b.isEquipped
                          ? 'bg-[#162336] border border-[#24364A] text-[#C7D0DA]'
                          : 'bg-[#087FFF] text-white'
                      }`}
                    >
                      {b.isEquipped ? 'Remove' : 'Equip'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* AVATAR FRAMES */}
          {showCategory('FRAMES') && (data?.frames.length || 0) > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-xs font-bold text-[#C7D0DA] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#F5C451]" />
                <span>Avatar Frames ({data?.frames.length})</span>
              </h3>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {data!.frames.map((f) => (
                  <div
                    key={f.frameId}
                    className={`rounded-2xl border p-3 flex items-center justify-between gap-3 ${
                      f.isEquipped
                        ? 'bg-[#101C32] border-[#38B6FF]'
                        : 'bg-[#0D1627] border-[#1E2E47]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <AvatarWithFrame
                        avatar={rivoUser?.avatarUrl || ''}
                        name={rivoUser?.username || 'You'}
                        frame={f.frameId}
                        size={40}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold text-white truncate">{f.name}</p>
                          {f.isEquipped && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#38B6FF] shrink-0" />
                          )}
                        </div>
                        <p className="text-[11px] text-[#91A1B5] flex items-center gap-1 mt-0.5">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>{formatShopTimeLeft(f.expiresAt)}</span>
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() =>
                        void runAction(
                          `frm:${f.frameId}`,
                          async () => {
                            await apiRequest('/api/frames/equip', {
                              method: 'POST',
                              body: { frameId: f.isEquipped ? 'default' : f.frameId },
                            });
                          },
                          f.isEquipped ? `${f.name} removed.` : `${f.name} equipped!`
                        )
                      }
                      className={`min-h-[34px] px-3 rounded-lg text-[11px] font-bold cursor-pointer shrink-0 ${
                        f.isEquipped
                          ? 'bg-[#162336] border border-[#24364A] text-[#C7D0DA]'
                          : 'bg-[#087FFF] text-white'
                      }`}
                    >
                      {f.isEquipped ? 'Remove' : 'Equip'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* WEDDING RINGS */}
          {showCategory('RINGS') && (data?.rings.length || 0) > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-xs font-bold text-[#C7D0DA] flex items-center gap-1.5">
                <Gem className="w-3.5 h-3.5 text-[#F5C451]" />
                <span>Wedding Rings ({data?.rings.length})</span>
              </h3>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {data!.rings.map((ring) => (
                  <div
                    key={ring.ringId}
                    className={`rounded-2xl border p-3 flex items-center justify-between gap-3 ${
                      ring.isEquipped
                        ? 'bg-[#101C32] border-[#F5C451]/80'
                        : 'bg-[#0D1627] border-[#1E2E47]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-bold text-white truncate">{ring.name}</p>
                        {ring.isEquipped && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#F5C451] shrink-0" />
                        )}
                      </div>
                      <p className="text-[11px] text-[#91A1B5] mt-0.5">Permanent · Marriage Ring</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onBrowseTab('RINGS')}
                      className="min-h-[34px] px-3 rounded-lg bg-[#162336] border border-[#24364A] text-[11px] font-semibold text-white cursor-pointer shrink-0"
                    >
                      {ring.isEquipped ? 'Active' : 'Manage'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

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
