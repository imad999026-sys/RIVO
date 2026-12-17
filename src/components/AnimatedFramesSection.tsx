import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Crown,
  Eye,
  Lock,
  Sparkles,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { AvatarWithFrame } from './AvatarWithFrame';
import { CoinIcon } from './CoinIcon';
import { getEffectiveVipLevel } from '../config/economyConfig';
import type { AnimatedFrameItem, OwnedProfileFrame } from '../types/rivo';

interface OwnedFrameWithState extends OwnedProfileFrame {
  isActive?: boolean;
  remainingMs?: number;
}

interface FramesCatalogResponse {
  shopFrames: AnimatedFrameItem[];
  vipFrames: AnimatedFrameItem[];
  ownedFrames: OwnedFrameWithState[];
  equippedFrameId: string;
  vipActive: boolean;
  effectiveVipLevel?: number;
  vipSubscriptionStatus: 'ACTIVE' | 'EXPIRED' | 'NONE';
  vipExpiresAt: string | null;
  walletBalance: number;
}

function formatFrameRemaining(expiresAt?: string | null): string {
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

export function AnimatedFramesSection({
  mode = 'SHOP',
  onNeedCoins,
  onNeedVipRenew,
  onChanged,
  onCountLoaded,
}: {
  mode?: 'SHOP' | 'VIP_BENEFITS';
  onNeedCoins?: () => void;
  onNeedVipRenew?: () => void;
  onChanged?: () => void;
  onCountLoaded?: (count: number) => void;
}) {
  const { rivoUser, refreshAccount } = useAuth();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<FramesCatalogResponse | null>(null);
  const [previewFrame, setPreviewFrame] = useState<AnimatedFrameItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadFrames = useCallback(async () => {
    if (!rivoUser?.uid) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiRequest<FramesCatalogResponse>('/api/frames/catalog', {
        suppressDebugLogOn404: true,
      });
      setData(res);
      setError(null);
      const totalCount = (res.shopFrames?.length || 0) + (res.vipFrames?.length || 0);
      onCountLoaded?.(totalCount);
    } catch (err: any) {
      if (err?.isNotFound || err?.status === 404 || err?.isEndpointMissing) {
        setData(null);
        setError(null);
        onCountLoaded?.(0);
      } else {
        setError(err.message || 'Could not load animated profile frames.');
      }
    } finally {
      setLoading(false);
    }
  }, [rivoUser?.uid, onCountLoaded]);

  useEffect(() => {
    if (!rivoUser?.uid) return;
    void loadFrames();
  }, [rivoUser?.uid, loadFrames]);

  const handlePurchaseShopFrame = async (frame: AnimatedFrameItem) => {
    if (busyId) return;
    setBusyId(frame.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        duplicate: boolean;
        ownership: OwnedProfileFrame;
        walletBalance: number;
        catalog?: FramesCatalogResponse;
      }>('/api/frames/purchase', {
        method: 'POST',
        body: { frameId: frame.id },
      });
      const extended = (res.ownership?.totalPurchases || 1) > 1;
      setNotice(
        extended
          ? `${frame.name} extended by +3 days! Now active until ${new Date(
              res.ownership.expiresAt
            ).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}.`
          : `${frame.name} unlocked for 3 days and equipped on your profile!`
      );
      if (res.catalog) {
        setData(res.catalog);
      }
      await Promise.all([loadFrames(), refreshAccount()]);
      onChanged?.();
    } catch (err: any) {
      setError(err.message || 'Could not purchase profile frame.');
    } finally {
      setBusyId(null);
    }
  };

  const handleEquipFrame = async (frameId: string) => {
    if (busyId) return;
    setBusyId(frameId);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/frames/equip', {
        method: 'POST',
        body: { frameId },
      });
      setNotice(
        frameId === 'default'
          ? 'Profile frame unequipped.'
          : 'Animated profile frame equipped! Synced across your Profile, Voice Rooms, Chats & Games.'
      );
      await Promise.all([loadFrames(), refreshAccount()]);
      onChanged?.();
    } catch (err: any) {
      setError(err.message || 'Could not update equipped frame.');
    } finally {
      setBusyId(null);
    }
  };

  const ownedMap = new Map(
    (data?.ownedFrames || [])
      .filter((o) => o.isActive !== false && new Date(o.expiresAt).getTime() > Date.now())
      .map((o) => [o.frameId, o])
  );
  const activeFrameId = data?.equippedFrameId || rivoUser?.frameId || 'default';
  const vipActive = Boolean(data?.vipActive || data?.vipSubscriptionStatus === 'ACTIVE');
  const effectiveVipLevel =
    typeof data?.effectiveVipLevel === 'number'
      ? data.effectiveVipLevel
      : vipActive
        ? getEffectiveVipLevel(rivoUser)
        : 0;

  // Shop > Frames displays all coin-purchasable frames AND VIP-included frames together
  const framesToShow: AnimatedFrameItem[] =
    mode === 'VIP_BENEFITS'
      ? data?.vipFrames || []
      : [...(data?.vipFrames || []), ...(data?.shopFrames || [])];

  const isVipFrameUnlocked = (frame: AnimatedFrameItem) => {
    const reqLevel = Math.max(1, Number(frame.minVipLevel || 1));
    return vipActive && effectiveVipLevel >= reqLevel;
  };

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Header Banner */}
      <div className="rounded-2xl p-4 border bg-[#0D1627] border-[#22324A] flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Sparkles className="w-4 h-4 text-[#38B6FF] shrink-0" />
            <h3 className="text-sm sm:text-base font-bold text-white">
              Avatar Frames
            </h3>
            <span className="text-[11px] text-[#91A1B5] font-mono-num">
              · {framesToShow.length} frames
            </span>
          </div>
          <p className="text-[11px] sm:text-xs text-[#91A1B5]">
            Purchase animated frames for 3 days (stackable) or equip VIP-included frames free once you reach their VIP level. Preview any frame on your avatar for free.
          </p>
        </div>

        {activeFrameId !== 'default' && (
          <button
            type="button"
            disabled={busyId !== null}
            onClick={() => void handleEquipFrame('default')}
            className="min-h-[34px] px-3 rounded-xl bg-[#111A28] hover:bg-[#192840] border border-[#24364A] text-[11px] font-semibold text-[#C7D0DA] shrink-0 cursor-pointer"
          >
            Unequip Active Frame
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/35 px-3.5 py-2.5 text-xs text-red-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-3.5 py-2.5 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="h-56 rounded-2xl bg-[#0D1627] border border-[#22324A] animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 w-full">
          {framesToShow.map((frame) => {
            const isVipFrame = frame.tier === 'VIP';
            const reqVipLevel = Math.max(1, Number(frame.minVipLevel || 1));
            const vipUnlocked = isVipFrame && isVipFrameUnlocked(frame);
            const vipLocked = isVipFrame && !vipUnlocked;
            const ownedRecord = !isVipFrame ? ownedMap.get(frame.id) : undefined;
            const isOwnedShop = Boolean(ownedRecord);
            const isEquipped = activeFrameId === frame.id;
            const canAfford = (data?.walletBalance ?? 0) >= frame.priceCoins;
            const isBusy = busyId === frame.id;

            return (
              <div
                key={frame.id}
                className={`relative rounded-2xl p-3.5 sm:p-4 border flex flex-col items-center text-center justify-between gap-3 transition-all ${
                  isEquipped
                    ? 'bg-gradient-to-b from-[#172643] to-[#0D1526] border-[#F5C451]/85 shadow-[0_0_24px_rgba(245,196,81,0.18)]'
                    : isVipFrame
                      ? 'bg-gradient-to-b from-[#1F1238] to-[#0E1122] border-[#F5C451]/40 hover:border-[#F5C451]/75'
                      : isOwnedShop
                        ? 'bg-[#0F1B30] border-emerald-500/45'
                        : 'bg-[#0C1424] border-[#1E2E47] hover:border-[#38B6FF]/50'
                }`}
              >
                {/* Top-left Crown Chip for VIP-included frames */}
                {isVipFrame && (
                  <span className="absolute top-2.5 left-2.5 z-20 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gradient-to-r from-[#F5C451]/25 to-[#D97706]/25 border border-[#F5C451]/55 text-[10px] font-bold text-[#FFE28A]">
                    <Crown className="w-3 h-3 text-[#F5C451] shrink-0" />
                    <span>VIP {reqVipLevel}</span>
                  </span>
                )}

                {/* Top-right status icon */}
                <span className="absolute top-2.5 right-2.5 z-20">
                  {isEquipped ? (
                    <CheckCircle2 className="w-4 h-4 text-[#F5C451]" aria-label="Equipped" />
                  ) : vipLocked ? (
                    <Lock className="w-3.5 h-3.5 text-amber-300" aria-label={`Locked until VIP ${reqVipLevel}`} />
                  ) : vipUnlocked || isOwnedShop ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" aria-label="Unlocked" />
                  ) : null}
                </span>

                {/* Live Circular DP Preview Inside Frame */}
                <div className="pt-5 pb-1 flex items-center justify-center overflow-visible">
                  <AvatarWithFrame
                    avatar={rivoUser?.avatarUrl}
                    name={rivoUser?.username || 'RIVO'}
                    frame={frame.id}
                    vipLevel={effectiveVipLevel || reqVipLevel}
                    size={58}
                  />
                </div>

                {/* Title + Meta */}
                <div className="space-y-1 w-full min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-white truncate">
                    {frame.name}
                  </p>
                  <p className="text-[11px] text-[#91A1B5] line-clamp-2 min-h-[2rem]">
                    {frame.description}
                  </p>

                  {isVipFrame ? (
                    <div className="flex flex-col items-center gap-0.5 pt-0.5">
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#F5C451]">
                        <Crown className="w-3.5 h-3.5 shrink-0" />
                        <span>Included with VIP {reqVipLevel}</span>
                      </span>
                      <span className={`text-[10px] font-semibold ${vipUnlocked ? 'text-emerald-400' : 'text-[#91A1B5]'}`}>
                        {vipUnlocked
                          ? `Unlocked · ${formatFrameRemaining(data?.vipExpiresAt)}`
                          : !vipActive
                            ? 'Requires active VIP'
                            : `Locked until VIP ${reqVipLevel}`}
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-center gap-1.5 pt-0.5 font-mono-num tabular-nums text-xs font-bold text-[#F5C542]">
                        <CoinIcon size="xs" />
                        <span>{frame.priceCoins.toLocaleString('en-IN')}</span>
                        <span className="text-[10px] text-[#91A1B5] font-normal">· 3 Days</span>
                      </div>
                      {ownedRecord && (
                        <p className="text-[10px] font-mono-num text-emerald-300 inline-flex items-center justify-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>{formatFrameRemaining(ownedRecord.expiresAt)}</span>
                        </p>
                      )}
                    </>
                  )}
                </div>

                {/* Action Buttons */}
                <div className="w-full space-y-1.5 pt-1">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPreviewFrame(frame)}
                      className="min-h-[34px] px-2.5 rounded-xl bg-[#111A28] hover:bg-[#192840] border border-[#24364A] text-[11px] font-semibold text-[#C7D0DA] inline-flex items-center justify-center gap-1 cursor-pointer shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview</span>
                    </button>

                    {isVipFrame ? (
                      vipUnlocked ? (
                        isEquipped ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleEquipFrame('default')}
                            className="flex-1 min-h-[34px] px-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold cursor-pointer"
                          >
                            Unequip
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleEquipFrame(frame.id)}
                            className="flex-1 min-h-[34px] px-2.5 rounded-xl bg-gradient-to-r from-[#F5C451] to-[#D97706] text-[#090D16] text-[11px] font-extrabold cursor-pointer"
                          >
                            {isBusy ? 'Equipping...' : 'Equip'}
                          </button>
                        )
                      ) : (
                        <button
                          type="button"
                          onClick={onNeedVipRenew}
                          className="flex-1 min-h-[34px] px-2.5 rounded-xl bg-[#F5C451]/15 hover:bg-[#F5C451]/25 border border-[#F5C451]/45 text-[#FCE3A1] text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Lock className="w-3 h-3 shrink-0" />
                          <span>VIP {reqVipLevel}</span>
                        </button>
                      )
                    ) : isOwnedShop ? (
                      isEquipped ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleEquipFrame('default')}
                          className="flex-1 min-h-[34px] px-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold cursor-pointer"
                        >
                          Unequip
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleEquipFrame(frame.id)}
                          className="flex-1 min-h-[34px] px-2.5 rounded-xl rivo-electric-gradient text-white text-[11px] font-bold cursor-pointer"
                        >
                          {isBusy ? 'Equipping...' : 'Equip'}
                        </button>
                      )
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy || !canAfford}
                        onClick={() => void handlePurchaseShopFrame(frame)}
                        className="flex-1 min-h-[34px] px-2.5 rounded-xl rivo-electric-gradient disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                      >
                        {isBusy ? 'Buying...' : canAfford ? 'Buy 3d' : 'Need Coins'}
                      </button>
                    )}
                  </div>

                  {!isVipFrame && isOwnedShop && (
                    <button
                      type="button"
                      disabled={isBusy || !canAfford}
                      onClick={() => void handlePurchaseShopFrame(frame)}
                      className="w-full min-h-[30px] px-2 rounded-lg bg-[#0A111D] hover:bg-[#132238] border border-[#24364A] text-[10px] font-semibold text-[#38B6FF] disabled:opacity-45 cursor-pointer"
                    >
                      Extend +3 Days ({frame.priceCoins.toLocaleString('en-IN')} Coins)
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Free Preview Modal */}
      {previewFrame && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewFrame(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-[#0D1627] border border-[#24364A] p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-[#F5C451] inline-flex items-center gap-1">
                  {previewFrame.tier === 'VIP' ? (
                    <>
                      <Crown className="w-3.5 h-3.5" />
                      <span>Included with VIP {Math.max(1, Number(previewFrame.minVipLevel || 1))}</span>
                    </>
                  ) : (
                    <span>Shop Animated Frame · 3 Days</span>
                  )}
                </p>
                <h4 className="text-lg font-display font-bold text-white">
                  {previewFrame.name}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setPreviewFrame(null)}
                aria-label="Close frame preview"
                className="w-8 h-8 rounded-full bg-[#111A28] border border-[#24364A] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="py-5 flex flex-col items-center justify-center gap-4 overflow-visible">
              <div className="flex items-center justify-center overflow-visible">
                <AvatarWithFrame
                  avatar={rivoUser?.avatarUrl}
                  name={rivoUser?.username || 'RIVO'}
                  frame={previewFrame.id}
                  vipLevel={effectiveVipLevel || previewFrame.minVipLevel}
                  size={120}
                  debugLogContext="Shop Preview"
                />
              </div>
              <p className="text-xs text-[#C7D0DA] text-center">{previewFrame.description}</p>
              {previewFrame.tier === 'SHOP' ? (
                <div className="inline-flex items-center gap-2 text-sm font-mono-num tabular-nums font-bold text-[#F5C542]">
                  <CoinIcon size="sm" />
                  <span>{previewFrame.priceCoins.toLocaleString('en-IN')} Coins · 3 Days</span>
                </div>
              ) : (
                <p className="text-xs text-[#FCE3A1] font-semibold inline-flex items-center gap-1.5">
                  <Crown className="w-3.5 h-3.5 text-[#F5C451]" />
                  <span>
                    Included free with active VIP {Math.max(1, Number(previewFrame.minVipLevel || 1))}+.
                  </span>
                </p>
              )}
            </div>

            <div className="space-y-2">
              {previewFrame.tier === 'SHOP' ? (
                <>
                  <button
                    type="button"
                    disabled={
                      busyId !== null || (data?.walletBalance ?? 0) < previewFrame.priceCoins
                    }
                    onClick={async () => {
                      await handlePurchaseShopFrame(previewFrame);
                      setPreviewFrame(null);
                    }}
                    className="w-full min-h-[44px] rounded-2xl rivo-electric-gradient disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
                  >
                    {ownedMap.has(previewFrame.id)
                      ? `Extend +3 Days · ${previewFrame.priceCoins.toLocaleString('en-IN')} Coins`
                      : `Purchase for 3 Days · ${previewFrame.priceCoins.toLocaleString('en-IN')} Coins`}
                  </button>
                  {(data?.walletBalance ?? 0) < previewFrame.priceCoins && onNeedCoins && (
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewFrame(null);
                        onNeedCoins();
                      }}
                      className="w-full min-h-[40px] rounded-xl bg-[#111A28] border border-[#087FFF]/50 text-[#38B6FF] text-xs font-semibold cursor-pointer"
                    >
                      Recharge Coins
                    </button>
                  )}
                </>
              ) : isVipFrameUnlocked(previewFrame) ? (
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={async () => {
                    await handleEquipFrame(previewFrame.id);
                    setPreviewFrame(null);
                  }}
                  className="w-full min-h-[44px] rounded-2xl bg-gradient-to-r from-[#F5C451] to-[#D97706] text-[#090D16] text-sm font-extrabold cursor-pointer"
                >
                  {activeFrameId === previewFrame.id ? 'Equipped · Keep Active' : 'Equip VIP Frame'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewFrame(null);
                    onNeedVipRenew?.();
                  }}
                  className="w-full min-h-[44px] rounded-2xl bg-[#F5C451]/20 border border-[#F5C451]/60 text-[#FCE3A1] text-sm font-bold cursor-pointer"
                >
                  {!vipActive
                    ? 'Activate VIP in VIP Center'
                    : `Reach VIP ${Math.max(1, Number(previewFrame.minVipLevel || 1))} in VIP Center`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
