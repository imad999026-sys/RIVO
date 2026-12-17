import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Eye,
  Image as ImageIcon,
  Mic,
  Wallet,
  X,
} from 'lucide-react';
import { apiRequest, createIdempotencyKey } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  SHOP_ROOM_WALLPAPERS,
  formatShopTimeLeft,
  type ShopWallpaperConfig,
} from '../config/shopCatalog';
import { CoinIcon } from './CoinIcon';
import type { OwnedShopWallpaperRecord, RoomBackgroundConfig } from '../types/rivo';

interface OwnedWallpaperWithState extends OwnedShopWallpaperRecord {
  isActive: boolean;
  remainingMs: number;
}

interface OwnedRoomSummary {
  id: string;
  title: string;
  roomCode: string;
  permanentRoomId?: string | null;
  roomType: string;
  background?: RoomBackgroundConfig;
}

interface WallpapersCatalogResponse {
  wallpapers: ShopWallpaperConfig[];
  ownedWallpapers: OwnedWallpaperWithState[];
  ownedRooms: OwnedRoomSummary[];
  durationDays: number;
  walletBalance: number;
}

export function ShopWallpapersSection({
  onNeedCoins,
  onChanged,
}: {
  onNeedCoins?: () => void;
  onChanged?: () => void;
}) {
  const { rivoUser, refreshAccount } = useAuth();
  const [data, setData] = useState<WallpapersCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedWp, setSelectedWp] = useState<ShopWallpaperConfig | null>(null);
  const [targetRoomId, setTargetRoomId] = useState<string>('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadCatalog = useCallback(async () => {
    if (!rivoUser?.uid) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiRequest<WallpapersCatalogResponse>('/api/shop/wallpapers/catalog');
      setData(res);
      if (res.ownedRooms?.length && !targetRoomId) {
        setTargetRoomId(res.ownedRooms[0].id);
      }
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Could not load room wallpapers.');
    } finally {
      setLoading(false);
    }
  }, [rivoUser?.uid, targetRoomId]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const wallpapers = useMemo(
    () => (data?.wallpapers?.length ? data.wallpapers : [...SHOP_ROOM_WALLPAPERS]),
    [data?.wallpapers]
  );

  const ownedMap = useMemo(() => {
    const map = new Map<string, OwnedWallpaperWithState>();
    for (const item of data?.ownedWallpapers || []) {
      if (item.isActive) map.set(item.wallpaperId, item);
    }
    return map;
  }, [data?.ownedWallpapers]);

  const appliedWallpaperIds = useMemo(() => {
    const set = new Set<string>();
    for (const room of data?.ownedRooms || []) {
      if (room.background?.mode === 'SHOP_WALLPAPER' && room.background.shopWallpaperId) {
        set.add(room.background.shopWallpaperId);
      }
    }
    return set;
  }, [data?.ownedRooms]);

  const balance = data?.walletBalance ?? 0;

  const handlePurchase = async (wp: ShopWallpaperConfig) => {
    if (busyId) return;
    setBusyId(wp.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ catalog?: WallpapersCatalogResponse }>(
        '/api/shop/wallpapers/purchase',
        {
          method: 'POST',
          body: {
            wallpaperId: wp.id,
            idempotencyKey: createIdempotencyKey(`wp_${wp.id}`),
          },
        }
      );
      if (res.catalog) setData(res.catalog);
      setNotice(
        `${wp.name} unlocked for 3 days! Apply it anytime in Room Settings > Wallpaper or below.`
      );
      await Promise.all([loadCatalog(), refreshAccount()]);
      onChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Could not purchase wallpaper.');
    } finally {
      setBusyId(null);
    }
  };

  const handleApplyToRoom = async (wp: ShopWallpaperConfig, roomId: string) => {
    if (!roomId || busyId) return;
    setBusyId(`apply:${wp.id}`);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/rooms/${encodeURIComponent(roomId)}/background/wallpaper`, {
        method: 'POST',
        body: { wallpaperId: wp.id },
      });
      const room = (data?.ownedRooms || []).find((r) => r.id === roomId);
      setNotice(`Applied "${wp.name}" to ${room?.title || 'your room'}! Guests see it live now.`);
      await loadCatalog();
      onChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Could not apply wallpaper to room.');
    } finally {
      setBusyId(null);
    }
  };

  const selectedOwned = selectedWp ? ownedMap.get(selectedWp.id) : undefined;
  const selectedInsufficient = Boolean(selectedWp && balance < selectedWp.priceCoins);

  return (
    <div className="space-y-4 w-full min-w-0">
      <div className="rounded-2xl bg-[#0D1627] border border-[#22324A] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-[#38B6FF] shrink-0" />
            <span>Voice Room Backgrounds</span>
          </h2>
          <p className="text-xs text-[#91A1B5] mt-0.5">
            Exclusive room owner wallpapers (3 days). Apply from Room Settings &gt; Wallpaper; rooms automatically revert to their previous theme when expired.
          </p>
        </div>
        <span className="text-xs font-mono-num font-semibold text-[#38B6FF] shrink-0">
          {ownedMap.size} / {wallpapers.length} Active
        </span>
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
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="aspect-[9/14] rounded-2xl bg-[#0D1627] border border-[#1E2E47] animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 sm:gap-3.5">
          {wallpapers.map((wp) => {
            const owned = ownedMap.get(wp.id);
            const isApplied = appliedWallpaperIds.has(wp.id);

            return (
              <button
                key={wp.id}
                type="button"
                onClick={() => {
                  setSelectedWp(wp);
                  setError(null);
                }}
                className={`group text-left rounded-2xl overflow-hidden border transition flex flex-col cursor-pointer ${
                  isApplied
                    ? 'border-[#38B6FF] ring-2 ring-[#087FFF]/35 bg-[#101C32]'
                    : owned
                      ? 'border-emerald-500/45 bg-[#0D1627]'
                      : 'border-[#1E2E47] bg-[#0C1424] hover:border-[#38B6FF]/55'
                }`}
              >
                <div className="relative aspect-[9/13] w-full overflow-hidden bg-[#070B14]">
                  <img
                    src={wp.image}
                    alt={wp.name}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  {/* Subtle scrim for readability */}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#070B14]/90 via-transparent to-[#070B14]/35" />

                  {isApplied ? (
                    <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#087FFF] text-white flex items-center justify-center shadow">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    </span>
                  ) : owned ? (
                    <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    </span>
                  ) : null}

                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/60 text-[10px] font-semibold text-white inline-flex items-center gap-1">
                    <Eye className="w-3 h-3 text-[#38B6FF]" />
                    <span>Preview</span>
                  </span>

                  <div className="absolute inset-x-2.5 bottom-2.5">
                    <p className="text-xs font-bold text-white truncate">{wp.name}</p>
                    <div className="flex items-center justify-between gap-1 mt-1">
                      <span className="inline-flex items-center gap-1 font-mono-num tabular-nums text-[11px] font-bold text-[#F5C542]">
                        <CoinIcon size="xs" />
                        <span>{wp.priceCoins.toLocaleString('en-IN')}</span>
                      </span>
                      <span className="text-[10px] font-semibold text-[#C7D0DA]">
                        {owned ? formatShopTimeLeft(owned.expiresAt) : '3 Days'}
                      </span>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Room Layout Preview + Scrims + Buy / Apply Modal */}
      {selectedWp && (
        <div
          className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedWp(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#0B1220] border border-[#24364A] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#38B6FF]">
                  Room Owner Wallpaper · 3 Days
                </p>
                <h3 className="text-base font-bold text-white truncate">{selectedWp.name}</h3>
                <p className="text-xs text-[#91A1B5]">{selectedWp.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedWp(null)}
                aria-label="Close"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-[#111A28] border border-[#24364A] text-[#C7D0DA] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Voice Room Layout Preview Over Wallpaper with Readability Scrims */}
            <div className="relative mx-auto w-full max-w-[260px] aspect-[9/16] rounded-2xl overflow-hidden border border-[#38B6FF]/50 bg-[#070B14] shadow-2xl select-none">
              <img
                src={selectedWp.image}
                alt={selectedWp.name}
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover"
              />
              {/* Top readability scrim */}
              <div
                className="absolute inset-x-0 top-0 h-24 pointer-events-none"
                style={{
                  background: 'linear-gradient(180deg, rgba(7,10,16,0.78) 0%, rgba(7,10,16,0) 100%)',
                }}
              />
              {/* Center subtle radial scrim */}
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  background:
                    'radial-gradient(ellipse 85% 65% at 50% 42%, rgba(7,10,16,0.18) 0%, rgba(7,10,16,0.48) 72%, rgba(7,10,16,0.74) 100%)',
                }}
              />
              {/* Bottom chat readability scrim */}
              <div
                className="absolute inset-x-0 bottom-0 h-44 pointer-events-none"
                style={{
                  background:
                    'linear-gradient(0deg, rgba(7,10,16,0.88) 0%, rgba(7,10,16,0.42) 60%, rgba(7,10,16,0) 100%)',
                }}
              />

              {/* Miniature Room Top Header */}
              <div className="relative z-10 px-3 pt-3 flex items-center justify-between">
                <div className="px-2 py-1 rounded-full bg-black/55 border border-white/15 backdrop-blur-sm">
                  <p className="text-[10px] font-bold text-white leading-none">
                    {rivoUser?.username || 'Your'}&apos;s Lounge
                  </p>
                  <p className="text-[8px] text-[#CBD5E1] mt-0.5">ID 80421 · 12 Online</p>
                </div>
                <span className="px-2 py-1 rounded-full bg-black/55 border border-white/15 text-[9px] font-semibold text-[#F5C451]">
                  Live
                </span>
              </div>

              {/* Miniature 10-Seat Grid Preview */}
              <div className="relative z-10 px-3 pt-4 flex flex-col items-center gap-3">
                <div className="flex items-center justify-center gap-4">
                  {['Host', 'Co-Host'].map((role) => (
                    <div key={role} className="flex flex-col items-center gap-1">
                      <div className="w-10 h-10 rounded-full border-2 border-[#F5C451]/90 bg-black/45 flex items-center justify-center">
                        <Mic className="w-3.5 h-3.5 text-[#F5C451]" />
                      </div>
                      <span className="text-[9px] font-semibold text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
                        {role}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-4 gap-2.5 w-full">
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <div key={idx} className="flex flex-col items-center gap-0.5">
                      <div className="w-8 h-8 rounded-full border border-white/35 bg-black/40 flex items-center justify-center text-[9px] text-white/75">
                        {idx + 3}
                      </div>
                      <span className="text-[8px] text-white/85 [text-shadow:0_1px_2px_rgba(0,0,0,0.9)]">
                        Seat
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Miniature Chat Readability Check */}
              <div className="absolute inset-x-3 bottom-11 z-10 space-y-1.5">
                <div className="inline-block max-w-[90%] rounded-xl bg-black/55 border border-white/12 px-2.5 py-1 text-[9px] text-white backdrop-blur-sm">
                  <span className="font-bold text-[#38B6FF]">Aanya:</span> Love this room vibe!
                </div>
                <div className="inline-block max-w-[90%] rounded-xl bg-black/55 border border-white/12 px-2.5 py-1 text-[9px] text-white backdrop-blur-sm">
                  <span className="font-bold text-[#F5C451]">Rohan:</span> Text stays super clear.
                </div>
              </div>

              {/* Miniature Bottom Controls */}
              <div className="absolute inset-x-3 bottom-2.5 z-10 h-7 rounded-full bg-black/65 border border-white/15 px-3 flex items-center justify-between text-[9px] text-[#CBD5E1]">
                <span>Say something...</span>
                <span className="text-[#F5C451] font-bold">Gift</span>
              </div>
            </div>

            {selectedOwned && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-3.5 py-2.5 flex items-center justify-between text-xs text-emerald-200">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Owned · {formatShopTimeLeft(selectedOwned.expiresAt)}</span>
                </span>
                <span>Re-buying adds +3 days</span>
              </div>
            )}

            {/* Quick Apply to Owned Room (if user owns wallpaper and owns at least 1 room) */}
            {selectedOwned && (data?.ownedRooms?.length || 0) > 0 && (
              <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-3 space-y-2">
                <p className="text-xs font-semibold text-white">Apply to Your Voice Room</p>
                <div className="flex items-center gap-2">
                  <select
                    value={targetRoomId || data?.ownedRooms[0]?.id || ''}
                    onChange={(e) => setTargetRoomId(e.target.value)}
                    className="flex-1 min-h-[40px] rounded-xl bg-[#070B14] border border-[#24364A] px-3 text-xs text-white"
                  >
                    {(data?.ownedRooms || []).map((rm) => (
                      <option key={rm.id} value={rm.id}>
                        {rm.title} ({rm.permanentRoomId || `#${rm.roomCode}`})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() =>
                      void handleApplyToRoom(
                        selectedWp,
                        targetRoomId || data?.ownedRooms[0]?.id || ''
                      )
                    }
                    className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white whitespace-nowrap cursor-pointer"
                  >
                    {busyId === `apply:${selectedWp.id}` ? 'Applying...' : 'Apply'}
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between text-xs text-[#91A1B5]">
              <span>Your balance</span>
              <span className="font-mono-num tabular-nums font-bold text-[#F5C542] inline-flex items-center gap-1">
                <CoinIcon size="xs" />
                <span>{balance.toLocaleString('en-IN')}</span>
              </span>
            </div>

            {selectedInsufficient ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedWp(null);
                  onNeedCoins?.();
                }}
                className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-[#F59E0B] to-[#F5C542] text-[#0B101A] text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Wallet className="w-4 h-4" />
                <span>
                  Low Balance · Recharge ({(selectedWp.priceCoins - balance).toLocaleString('en-IN')} more needed)
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => void handlePurchase(selectedWp)}
                className="w-full min-h-[46px] rounded-xl rivo-electric-gradient hover:brightness-110 text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <CoinIcon size="xs" />
                <span>
                  {busyId === selectedWp.id
                    ? 'Processing...'
                    : selectedOwned
                      ? `Extend +3 Days · ${selectedWp.priceCoins.toLocaleString('en-IN')} Coins`
                      : `Buy Wallpaper (3 Days) · ${selectedWp.priceCoins.toLocaleString('en-IN')} Coins`}
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
