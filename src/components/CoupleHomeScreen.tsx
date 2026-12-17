import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  Crown,
  Gift,
  Heart,
  Image as ImageIcon,
  Loader2,
  Lock,
  Palette,
  RotateCcw,
  Send,
  Sparkles,
  Tag,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest, createIdempotencyKey, rivoSocket } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  RivoAvatar,
  RivoImage,
  getGiftArtwork,
} from './RivoBrand';
import { CoinIcon } from './CoinIcon';
import { VipBadge } from './VipBadge';
import { RingCollectionArtwork } from './RingCollectionArtwork';
import { CpTagsView } from './CpTagsView';
import coupleHomeRomanticNight from '../assets/images/couple_home_romantic_night_1795944970061.jpg';
import type {
  ActiveMarriageProfileBadge,
  CoupleProfilePayload,
  GiftItem,
  MarriageHallOverview,
  PublicUserProfilePayload,
  UserSavedRelationshipTag,
  WeddingRingItem,
} from '../types/rivo';

type CoupleBottomTab = 'RING_BOX' | 'RECENT_GIFTS' | 'CP_TAGS';
type RingBoxFilter = 'OWNED' | 'ALL' | 'Classic' | 'Royal' | 'Celestial' | 'Imperial' | 'Mythic';

async function fileToOptimizedJpegDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        const maxDim = 1440;
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.max(1, Math.round(w * ratio));
          h = Math.max(1, Math.round(h * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function CoupleHomeScreen({
  mode,
  marriageId,
  initialTab = 'RING_BOX',
  onClose,
  onOpenUserProfile,
  onEnterWeddingRoom,
  onOpenMarriageHall,
  onOpenWallet,
}: {
  mode: 'HOME' | 'PROFILE';
  marriageId?: string | null;
  initialTab?: CoupleBottomTab;
  onClose: () => void;
  onOpenUserProfile: (uid: string) => void;
  onEnterWeddingRoom: (weddingId: string) => void;
  onOpenMarriageHall: () => void;
  onOpenWallet: () => void;
}) {
  const { rivoUser, wallet, refreshAccount } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [couple, setCouple] = useState<CoupleProfilePayload | null>(null);
  const [ownerTags, setOwnerTags] = useState<UserSavedRelationshipTag[]>([]);
  const [loading, setLoading] = useState(true);
  const [bottomTab, setBottomTab] = useState<CoupleBottomTab>(initialTab);
  const [ringFilter, setRingFilter] = useState<RingBoxFilter>('OWNED');
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Ring Box action state
  const [ringBusyId, setRingBusyId] = useState<string | null>(null);

  // Direct Partner Gift Sheet state
  const [showGiftModal, setShowGiftModal] = useState(false);
  const [giftCatalog, setGiftCatalog] = useState<GiftItem[]>([]);
  const [selectedGift, setSelectedGift] = useState<GiftItem | null>(null);
  const [giftQty, setGiftQty] = useState<number>(1);
  const [sendingGift, setSendingGift] = useState(false);

  // Background Customizer modal state
  const [showBgModal, setShowBgModal] = useState(false);
  const [previewBgUrl, setPreviewBgUrl] = useState<string | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [customUploadDataUrl, setCustomUploadDataUrl] = useState<string | null>(null);
  const [savingBg, setSavingBg] = useState(false);

  const showToastMsg = useCallback((msg: string) => {
    setError(null);
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  const loadCouple = useCallback(async () => {
    if (!rivoUser?.uid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      let loadedCouple: CoupleProfilePayload | null = null;
      if (marriageId) {
        const res = await apiRequest<{ couple: CoupleProfilePayload }>(
          `/api/marriage/couples/${encodeURIComponent(marriageId)}`,
          { suppressDebugLogOn404: true }
        );
        loadedCouple = res.couple;
      } else {
        const hall = await apiRequest<MarriageHallOverview>('/api/marriage/hall', {
          suppressDebugLogOn404: true,
        });
        loadedCouple = hall.myMarriage || null;
      }
      setCouple(loadedCouple);

      // Load partner's saved relationship tags for the CP & Tags tab
      const ownerUid =
        loadedCouple && rivoUser?.uid === loadedCouple.partnerTwo.uid
          ? loadedCouple.partnerTwo.uid
          : loadedCouple?.partnerOne.uid || rivoUser?.uid;
      if (ownerUid) {
        try {
          const pub = await apiRequest<PublicUserProfilePayload>(
            `/api/users/${encodeURIComponent(ownerUid)}/public-profile`,
            { suppressDebugLogOn404: true }
          );
          setOwnerTags(pub.user?.savedRelationshipTags || []);
        } catch {
          setOwnerTags([]);
        }
      }
    } catch (err: any) {
      setCouple(null);
      if (err?.isNotFound || err?.status === 404 || err?.isEndpointMissing) {
        setError(null);
      } else {
        setError(err.message || 'Unable to load couple profile.');
      }
    } finally {
      setLoading(false);
    }
  }, [marriageId, rivoUser?.uid]);

  useEffect(() => {
    if (!rivoUser?.uid) return;
    void loadCouple();
  }, [rivoUser?.uid, loadCouple]);

  useEffect(() => {
    const unsub = rivoSocket.subscribe((msg) => {
      if (
        msg.type === 'couple:background_updated' ||
        msg.type === 'marriage:updated' ||
        msg.type === 'wedding:updated' ||
        msg.type === 'gift:received'
      ) {
        void loadCouple();
      }
    });
    return unsub;
  }, [loadCouple]);

  const openPartnerGiftSheet = async () => {
    setShowGiftModal(true);
    if (giftCatalog.length === 0) {
      try {
        const res = await apiRequest<{ gifts: GiftItem[] }>('/api/gifts');
        const approved = (res.gifts || []).filter(
          (g) => g.status === 'APPROVED' && g.isActive !== false && (g.minVipLevel ?? 0) === 0
        );
        setGiftCatalog(approved);
        if (approved.length > 0) setSelectedGift(approved[0]);
      } catch {
        // handled silently
      }
    }
  };

  const partnerForGift = useMemo(() => {
    if (!couple) return null;
    if (rivoUser?.uid === couple.partnerOne.uid) return couple.partnerTwo;
    return couple.partnerOne;
  }, [couple, rivoUser?.uid]);

  const handleSendPartnerGift = async () => {
    if (!selectedGift || !partnerForGift || sendingGift) return;
    const totalCost = selectedGift.price * giftQty;
    if ((wallet?.balance ?? 0) < totalCost) {
      setError(
        `Insufficient balance. Need ${totalCost.toLocaleString()} coins (available ${(wallet?.balance ?? 0).toLocaleString()}).`
      );
      return;
    }
    setSendingGift(true);
    setError(null);
    try {
      const idempotencyKey = createIdempotencyKey('couple_gift');
      await apiRequest('/api/gifts/send', {
        method: 'POST',
        idempotencyKey,
        body: {
          giftId: selectedGift.id,
          receiverUid: partnerForGift.uid,
          quantity: giftQty,
          idempotencyKey,
        },
      });
      await Promise.all([refreshAccount(), loadCouple()]);
      setShowGiftModal(false);
      showToastMsg(`Sent ${giftQty}x ${selectedGift.name} to ${partnerForGift.username}! Love points updated.`);
    } catch (err: any) {
      setError(err.message || 'Could not send gift.');
    } finally {
      setSendingGift(false);
    }
  };

  const handleEquipRing = async (ring: WeddingRingItem) => {
    if (!couple?.isViewerPartner || ringBusyId) return;
    setRingBusyId(ring.ringId);
    setError(null);
    try {
      const res = await apiRequest<{ couple: CoupleProfilePayload }>('/api/marriage/rings/equip', {
        method: 'POST',
        body: { ringId: ring.ringId },
      });
      if (res.couple) setCouple(res.couple);
      showToastMsg(`Equipped ${ring.name} for both partners!`);
    } catch (err: any) {
      setError(err.message || 'Could not equip wedding ring.');
    } finally {
      setRingBusyId(null);
    }
  };

  const handlePurchaseRing = async (ring: WeddingRingItem) => {
    if (ringBusyId) return;
    if ((wallet?.balance ?? 0) < ring.priceCoins) {
      setError(`Insufficient coins. ${ring.name} requires ${ring.priceCoins.toLocaleString()} coins.`);
      return;
    }
    setRingBusyId(ring.ringId);
    setError(null);
    try {
      const idempotencyKey = createIdempotencyKey('buy_ring');
      await apiRequest('/api/marriage/rings/purchase', {
        method: 'POST',
        idempotencyKey,
        body: { ringId: ring.ringId, idempotencyKey },
      });
      await Promise.all([refreshAccount(), loadCouple()]);
      showToastMsg(`Unlocked ${ring.name} in your Couple Ring Box!`);
    } catch (err: any) {
      setError(err.message || 'Could not purchase ring.');
    } finally {
      setRingBusyId(null);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await fileToOptimizedJpegDataUrl(file);
      setCustomUploadDataUrl(dataUrl);
      setSelectedPresetId(null);
      setPreviewBgUrl(dataUrl);
    } catch (err: any) {
      setError(err.message || 'Could not prepare custom background image.');
    } finally {
      e.target.value = '';
    }
  };

  const handleApplyBackground = async () => {
    if (!couple?.isViewerPartner || savingBg) return;
    setSavingBg(true);
    setError(null);
    try {
      if (customUploadDataUrl) {
        const res = await apiRequest<{ couple: CoupleProfilePayload }>(
          '/api/marriage/background/upload',
          {
            method: 'POST',
            body: { imageDataUrl: customUploadDataUrl },
          }
        );
        if (res.couple) setCouple(res.couple);
        showToastMsg('Custom Couple Background approved & synced for both partners!');
      } else if (selectedPresetId) {
        const res = await apiRequest<{ couple: CoupleProfilePayload }>('/api/marriage/background', {
          method: 'PATCH',
          body: { mode: 'PRESET', backgroundId: selectedPresetId },
        });
        if (res.couple) setCouple(res.couple);
        showToastMsg('Couple Background updated for both partners!');
      }
      setShowBgModal(false);
      setCustomUploadDataUrl(null);
      setPreviewBgUrl(null);
    } catch (err: any) {
      setError(err.message || 'Could not update couple background.');
    } finally {
      setSavingBg(false);
    }
  };

  const handleResetBackground = async () => {
    if (!couple?.isViewerPartner || savingBg) return;
    setSavingBg(true);
    setError(null);
    try {
      const res = await apiRequest<{ couple: CoupleProfilePayload }>('/api/marriage/background', {
        method: 'PATCH',
        body: { mode: 'RESET' },
      });
      if (res.couple) setCouple(res.couple);
      setShowBgModal(false);
      setCustomUploadDataUrl(null);
      setPreviewBgUrl(null);
      showToastMsg('Couple Background reset to Starlit Penthouse Suite.');
    } catch (err: any) {
      setError(err.message || 'Could not reset background.');
    } finally {
      setSavingBg(false);
    }
  };

  // Loading state
  if (loading) {
    return (
      <div className="fixed inset-0 z-50 bg-[#0B0613] flex flex-col items-center justify-center p-6">
        <RingCollectionArtwork ring={null} size="lg" />
        <p className="text-xs text-[#E9D5FF] mt-4">Loading Couple Sanctuary...</p>
      </div>
    );
  }

  // Allow ACTIVE and PENDING_WEDDING couples into Couple Home immediately
  if (!couple || (mode === 'HOME' && couple.marriage.status === 'DIVORCED')) {
    return (
      <div className="fixed inset-0 z-50 bg-[#070A10] text-white flex flex-col items-center justify-center p-6">
        <div className="max-w-md w-full rounded-[28px] bg-[#111A28] border border-[#24364A] p-7 text-center space-y-5 shadow-2xl">
          <div className="w-16 h-16 rounded-full bg-[#2B1045] border border-[#F472B6]/40 flex items-center justify-center mx-auto">
            <Lock className="w-7 h-7 text-[#FBCFE8]" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-xl font-bold text-white">
              Couple Home Requires an Active Couple
            </h2>
            <p className="text-xs sm:text-sm text-[#91A1B5]">
              Propose with a Ring from our 32-ring Ring Shop in Marriage Hall. The moment your partner accepts, your Couple Home &amp; Blessing Badge unlock automatically!
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] cursor-pointer"
            >
              Go Back
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenMarriageHall();
              }}
              className="min-h-[42px] px-5 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#D946EF] to-[#F59E0B] text-white text-xs font-bold cursor-pointer"
            >
              Open Marriage Hall
            </button>
          </div>
        </div>
      </div>
    );
  }

  const ownedSet = new Set(couple.ownedRings.map((r) => r.ringId));
  const activeBgUrl = previewBgUrl || couple.backgroundUrl || coupleHomeRomanticNight;
  const isArchived = couple.marriage.status === 'DIVORCED';
  const daysMarried = Math.max(1, couple.durationDays || 1);

  const displayedRings = couple.ringCatalog.filter((ring) => {
    const isOwned = ring.defaultUnlocked || ownedSet.has(ring.ringId);
    if (ringFilter === 'OWNED') return isOwned;
    if (ringFilter === 'ALL') return true;
    return ring.tier === ringFilter;
  });

  // Synthesize ActiveMarriageProfileBadge for CpTagsView
  const selfIsPartnerTwo = rivoUser?.uid === couple.partnerTwo.uid;
  const primarySelf = selfIsPartnerTwo ? couple.partnerTwo : couple.partnerOne;
  const primaryOther = selfIsPartnerTwo ? couple.partnerOne : couple.partnerTwo;
  const cpBadgeSummary: ActiveMarriageProfileBadge = {
    marriageId: couple.marriage.marriageId,
    status: couple.marriage.status,
    marriedAt: couple.marriage.marriedAt || couple.marriage.acceptedAt,
    weddingDate: couple.marriage.weddingDate,
    ring: couple.ring,
    partner: primaryOther,
    loveLevel: couple.loveProgress.level,
    lovePoints: couple.marriage.lovePoints,
    blessingPoints: couple.marriage.blessingPoints,
    backgroundUrl: activeBgUrl,
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0A0512] text-white overflow-y-auto">
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[80] px-4 py-2.5 rounded-xl bg-[#1A0D2E]/95 border border-[#F5C451]/60 text-xs font-semibold text-[#FCE3A1] shadow-2xl">
          {toast}
        </div>
      )}

      {/* FULL-BLEED ROMANTIC NIGHT ROOM INTERIOR HEADER */}
      <div className="relative min-h-[420px] sm:min-h-[455px] w-full overflow-hidden">
        <RivoImage
          src={activeBgUrl}
          alt="Couple Home Interior"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-[#150826]/45 to-[#0A0512]" />

        {/* Header Bar */}
        <header className="relative z-20 max-w-4xl mx-auto px-4 sm:px-6 pt-4 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="min-h-[44px] min-w-[44px] rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md border border-white/15 text-white flex items-center justify-center cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="text-center">
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#FCE3A1]">
              {isArchived
                ? 'Archived Couple Memory'
                : mode === 'HOME'
                  ? 'My Home'
                  : 'Couple Profile'}
            </p>
            <p className="text-xs font-bold text-white/95 font-mono-num">
              Married for {daysMarried} {daysMarried === 1 ? 'day' : 'days'}
            </p>
          </div>

          {couple.isViewerPartner && !isArchived ? (
            <button
              type="button"
              onClick={() => {
                setSelectedPresetId(couple.marriage.backgroundId);
                setCustomUploadDataUrl(null);
                setPreviewBgUrl(null);
                setShowBgModal(true);
              }}
              className="min-h-[42px] px-3.5 rounded-full bg-black/55 hover:bg-black/80 backdrop-blur-md border border-[#F5C451]/45 text-xs font-semibold text-[#FCE3A1] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Palette className="w-4 h-4" />
              <span className="hidden sm:inline">Room Theme</span>
            </button>
          ) : (
            <div className="w-11" />
          )}
        </header>

        {/* Center Couple Avatars + REAL Purchased/Equipped Ring in Exact Middle */}
        <div className="relative z-10 max-w-3xl mx-auto px-5 pt-9 pb-8 text-center space-y-5">
          <div className="flex items-center justify-center gap-4 sm:gap-9">
            {/* Partner 1 */}
            <button
              type="button"
              onClick={() => onOpenUserProfile(couple.partnerOne.uid)}
              className="group flex flex-col items-center gap-2 min-w-0 w-28 sm:w-36 cursor-pointer"
            >
              <div className="p-1 rounded-full bg-gradient-to-tr from-[#F5C451] via-[#F472B6] to-[#C084FC] shadow-[0_0_30px_rgba(244,114,182,0.45)] group-hover:scale-105 transition-transform overflow-visible">
                <RivoAvatar
                  src={couple.partnerOne.avatarUrl}
                  name={couple.partnerOne.username}
                  frameId={couple.partnerOne.frameId}
                  vipLevel={couple.partnerOne.vipLevel}
                  size={80}
                  noRing
                  reserveMargin={false}
                />
              </div>
              <p className="font-display text-sm sm:text-base font-bold text-white truncate max-w-full group-hover:text-[#FCE3A1]">
                {couple.partnerOne.username}
              </p>
              {couple.partnerOne.vipLevel > 0 && (
                <VipBadge level={couple.partnerOne.vipLevel} size={28} />
              )}
            </button>

            {/* REAL Equipped Wedding Ring in the EXACT center */}
            <div className="flex flex-col items-center gap-2 shrink-0">
              <div className="relative w-24 h-24 rounded-full bg-white/[0.06] border border-amber-300/45 flex items-center justify-center shadow-[0_0_32px_rgba(251,191,36,0.42)]">
                <RingCollectionArtwork ring={couple.ring} size="lg" animate={!isArchived} />
              </div>
              <span className="text-[11px] font-bold text-[#FCE3A1] bg-black/55 backdrop-blur-md border border-[#F5C451]/40 px-3 py-0.5 rounded-full">
                {couple.ring.name}
              </span>
            </div>

            {/* Partner 2 */}
            <button
              type="button"
              onClick={() => onOpenUserProfile(couple.partnerTwo.uid)}
              className="group flex flex-col items-center gap-2 min-w-0 w-28 sm:w-36 cursor-pointer"
            >
              <div className="p-1 rounded-full bg-gradient-to-tr from-[#F472B6] via-[#F5C451] to-[#C084FC] shadow-[0_0_30px_rgba(245,196,81,0.45)] group-hover:scale-105 transition-transform overflow-visible">
                <RivoAvatar
                  src={couple.partnerTwo.avatarUrl}
                  name={couple.partnerTwo.username}
                  frameId={couple.partnerTwo.frameId}
                  vipLevel={couple.partnerTwo.vipLevel}
                  size={80}
                  noRing
                  reserveMargin={false}
                />
              </div>
              <p className="font-display text-sm sm:text-base font-bold text-white truncate max-w-full group-hover:text-[#FCE3A1]">
                {couple.partnerTwo.username}
              </p>
              {couple.partnerTwo.vipLevel > 0 && (
                <VipBadge level={couple.partnerTwo.vipLevel} size={28} />
              )}
            </button>
          </div>

          {/* Pills: Love <points> with CP Lv.N + Blessing <count> */}
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-rose-400/45 shadow-[0_0_18px_rgba(244,63,94,0.3)]">
              <Heart className="w-3.5 h-3.5 text-rose-400 fill-rose-400" />
              <span className="text-xs font-bold text-white">
                Love <span className="font-mono-num text-rose-200">{couple.marriage.lovePoints.toLocaleString()}</span>
              </span>
              <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-rose-500 to-amber-400 text-[10px] font-extrabold text-white">
                CP Lv.{couple.loveProgress.level}
              </span>
            </div>

            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-amber-300/45 shadow-[0_0_18px_rgba(251,191,36,0.28)]">
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              <span className="text-xs font-bold text-white">
                Blessing{' '}
                <span className="font-mono-num text-amber-200">
                  {couple.marriage.blessingPoints.toLocaleString()}
                </span>
              </span>
            </div>
          </div>

          {/* Love Progress Bar */}
          <div className="max-w-lg mx-auto rounded-2xl bg-black/50 backdrop-blur-xl border border-white/10 px-4 py-3 space-y-2">
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#EC4899] via-[#F472B6] to-[#F5C451] transition-all duration-500"
                style={{ width: `${Math.max(5, couple.loveProgress.progressPct)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono-num text-white/75">
              <span>{couple.loveProgress.tierTitle}</span>
              <span>
                {couple.loveProgress.nextLevelRequiredPoints !== null
                  ? `${couple.loveProgress.pointsToNextLevel.toLocaleString()} Love to CP Lv.${couple.loveProgress.level + 1}`
                  : 'Max CP Level'}
              </span>
            </div>

            {couple.wedding &&
              (couple.wedding.status === 'LIVE' || couple.wedding.status === 'SCHEDULED') &&
              !isArchived && (
                <button
                  type="button"
                  onClick={() => onEnterWeddingRoom(couple.wedding!.weddingId)}
                  className="w-full min-h-[38px] rounded-xl bg-gradient-to-r from-[#D946EF] via-[#EC4899] to-[#F59E0B] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Enter Wedding Ceremony Room</span>
                </button>
              )}
          </div>
        </div>
      </div>

      {/* LOWER 3-TAB PANEL: RING BOX | RECENT GIFTS | CP & TAGS */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 pb-28 -mt-3 relative z-10 space-y-5">
        {error && (
          <div className="p-3.5 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-200 flex items-center justify-between gap-2">
            <span>{error}</span>
            {error.toLowerCase().includes('insufficient') && (
              <button
                type="button"
                onClick={onOpenWallet}
                className="px-3 py-1 rounded-lg bg-[#087FFF] text-white font-bold shrink-0 cursor-pointer"
              >
                Buy Coins
              </button>
            )}
          </div>
        )}

        <div className="rounded-[26px] bg-[#120A1E] border border-[#F5C451]/25 overflow-hidden shadow-2xl">
          {/* 3 Tabs */}
          <div className="grid grid-cols-3 border-b border-white/10 bg-[#180E29]">
            <button
              type="button"
              onClick={() => setBottomTab('RING_BOX')}
              className={`min-h-[50px] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                bottomTab === 'RING_BOX'
                  ? 'text-[#FCE3A1] border-b-2 border-[#F5C451] bg-[#F5C451]/10'
                  : 'text-[#C4B5D6] hover:text-white'
              }`}
            >
              <Crown className="w-4 h-4 shrink-0" />
              <span className="truncate">Ring Box ({couple.ownedRings.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setBottomTab('RECENT_GIFTS')}
              className={`min-h-[50px] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                bottomTab === 'RECENT_GIFTS'
                  ? 'text-[#FBCFE8] border-b-2 border-[#F472B6] bg-[#F472B6]/10'
                  : 'text-[#C4B5D6] hover:text-white'
              }`}
            >
              <Gift className="w-4 h-4 shrink-0" />
              <span className="truncate">Recent Gifts ({couple.recentGifts.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setBottomTab('CP_TAGS')}
              className={`min-h-[50px] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                bottomTab === 'CP_TAGS'
                  ? 'text-sky-200 border-b-2 border-sky-400 bg-sky-400/10'
                  : 'text-[#C4B5D6] hover:text-white'
              }`}
            >
              <Tag className="w-4 h-4 shrink-0" />
              <span className="truncate">CP &amp; Tags</span>
            </button>
          </div>

          <div className="p-5">
            {bottomTab === 'RING_BOX' && (
              <div className="space-y-4">
                {/* Owned vs Ring Shop Filter Bar */}
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                  {(
                    [
                      { id: 'OWNED', label: `Owned (${couple.ownedRings.length})` },
                      { id: 'ALL', label: `Ring Shop (${couple.ringCatalog.length})` },
                      { id: 'Classic', label: 'Classic' },
                      { id: 'Royal', label: 'Royal' },
                      { id: 'Celestial', label: 'Celestial' },
                      { id: 'Imperial', label: 'Imperial' },
                      { id: 'Mythic', label: 'Mythic' },
                    ] as { id: RingBoxFilter; label: string }[]
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setRingFilter(f.id)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap border transition-colors cursor-pointer ${
                        ringFilter === f.id
                          ? 'bg-gradient-to-r from-amber-400/25 to-rose-500/25 border-amber-300/60 text-amber-100'
                          : 'bg-white/[0.04] border-white/10 text-[#C4B5D6] hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {displayedRings.length === 0 ? (
                  <div className="py-10 text-center space-y-2">
                    <p className="text-sm font-semibold text-white">No rings in this filter yet</p>
                    <button
                      type="button"
                      onClick={() => setRingFilter('ALL')}
                      className="px-4 py-2 rounded-xl bg-amber-400/20 border border-amber-300/40 text-xs font-bold text-amber-100"
                    >
                      Browse All {couple.ringCatalog.length} Rings
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {displayedRings.map((ring) => {
                      const isOwned = ring.defaultUnlocked || ownedSet.has(ring.ringId);
                      const isEquipped = couple.marriage.selectedRingId === ring.ringId;
                      const busy = ringBusyId === ring.ringId;

                      return (
                        <div
                          key={ring.ringId}
                          onClick={() => {
                            if (isOwned && !isEquipped && couple.isViewerPartner && !isArchived) {
                              void handleEquipRing(ring);
                            }
                          }}
                          className={`relative rounded-2xl p-3.5 border flex flex-col justify-between gap-2.5 transition-all ${
                            isEquipped
                              ? 'bg-gradient-to-br from-[#471D69]/90 via-[#281040] to-[#170924] border-[#F5C451] shadow-[0_0_24px_rgba(245,196,81,0.35)]'
                              : isOwned
                                ? 'bg-[#110A1E] border-amber-300/25 hover:border-amber-300/60 cursor-pointer'
                                : 'bg-[#0C0715] border-white/10'
                          }`}
                        >
                          {isEquipped && (
                            <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-amber-400 text-[#1A0B24] text-[9px] font-extrabold uppercase tracking-wider inline-flex items-center gap-0.5">
                              <Check className="w-2.5 h-2.5" strokeWidth={3} />
                              Equipped
                            </span>
                          )}

                          <div className="flex flex-col items-center text-center pt-1">
                            <RingCollectionArtwork ring={ring} size="md" animate={isEquipped} />
                            <p className="mt-2 text-xs font-extrabold text-white truncate max-w-full">
                              {ring.name}
                            </p>
                            <span className="text-[10px] font-bold text-[#F5C451]">{ring.tier}</span>
                          </div>

                          <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-white/10">
                            <span className="text-[10px] font-mono-num tabular-nums font-bold text-[#F5C542] inline-flex items-center gap-1">
                              <CoinIcon size="xs" />
                              <span>{ring.priceCoins.toLocaleString()}</span>
                            </span>

                            {isEquipped ? (
                              <span className="text-[10px] font-bold text-emerald-300">Active</span>
                            ) : couple.isViewerPartner && !isArchived ? (
                              isOwned ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleEquipRing(ring);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-[#F5C451]/20 hover:bg-[#F5C451]/35 border border-[#F5C451]/55 text-[#FCE3A1] text-[10px] font-bold cursor-pointer"
                                >
                                  {busy ? '...' : 'Equip'}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handlePurchaseRing(ring);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-[#EC4899] to-[#F59E0B] text-white text-[10px] font-bold cursor-pointer"
                                >
                                  {busy ? '...' : 'Buy'}
                                </button>
                              )
                            ) : (
                              <span className="text-[10px] text-white/45">
                                {isOwned ? 'Owned' : 'Locked'}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {bottomTab === 'RECENT_GIFTS' && (
              <div className="space-y-3">
                {couple.recentGifts.length === 0 ? (
                  <div className="py-10 text-center space-y-2">
                    <Gift className="w-8 h-8 text-[#F472B6] mx-auto opacity-75" />
                    <p className="text-sm font-semibold text-white">No couple gifts exchanged yet</p>
                    <p className="text-xs text-[#C4B5D6]">
                      Tap &ldquo;Send Gift&rdquo; below to send a romantic gift to your partner and grow your Love Points &amp; CP Level!
                    </p>
                  </div>
                ) : (
                  couple.recentGifts.map((cg) => (
                    <div
                      key={cg.id}
                      className="rounded-2xl bg-[#0C0715] border border-white/10 p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {/* Sender Avatar */}
                        <div className="relative shrink-0">
                          {cg.senderAvatar ? (
                            <img
                              src={cg.senderAvatar}
                              alt={cg.senderName}
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 rounded-full object-cover border border-rose-400/45"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-[#1C1230] border border-rose-400/40 flex items-center justify-center text-xs font-bold text-white">
                              {cg.senderName.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                        </div>

                        {/* Gift Icon + Details */}
                        <img
                          src={getGiftArtwork(cg.giftIconKey, cg.giftCategory)}
                          alt={cg.giftName}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-xl object-cover border border-[#F5C451]/35 shrink-0"
                        />

                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-white truncate">
                            {cg.senderName}{' '}
                            <span className="font-normal text-[#C4B5D6]">sent</span> {cg.giftName}
                          </p>
                          <p className="text-[10px] font-mono-num text-white/55 mt-0.5 inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            {new Date(cg.createdAt).toLocaleString()}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0 space-y-0.5">
                        <p className="text-xs font-mono-num font-extrabold text-[#F472B6]">
                          +{cg.lovePointsEarned} Love
                        </p>
                        {cg.blessingPointsEarned > 0 && (
                          <p className="text-[10px] font-mono-num font-semibold text-[#F5C451]">
                            +{cg.blessingPointsEarned} Blessing
                          </p>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {bottomTab === 'CP_TAGS' && (
              <CpTagsView
                ownerUsername={primarySelf.username}
                ownerAvatarUrl={primarySelf.avatarUrl}
                marriageSummary={cpBadgeSummary}
                savedRelationshipTags={ownerTags}
                onOpenUserProfile={onOpenUserProfile}
              />
            )}
          </div>
        </div>
      </main>

      {/* STICKY BOTTOM "SEND GIFT" BUTTON */}
      {couple.isViewerPartner && !isArchived && partnerForGift && (
        <div className="fixed bottom-0 inset-x-0 z-30 p-3 bg-gradient-to-t from-[#07040E] via-[#0A0512]/95 to-transparent pb-safe">
          <div className="max-w-4xl mx-auto">
            <button
              type="button"
              onClick={() => void openPartnerGiftSheet()}
              className="w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-[#EC4899] via-[#D946EF] to-[#F59E0B] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_12px_32px_rgba(236,72,153,0.45)] hover:brightness-110 cursor-pointer"
            >
              <Gift className="w-4 h-4" />
              <span>Send Gift to {partnerForGift.username} (+Love Points)</span>
            </button>
          </div>
        </div>
      )}

      {/* IN-SCREEN PARTNER GIFT MODAL */}
      {showGiftModal && partnerForGift && (
        <div
          className="fixed inset-0 z-[75] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowGiftModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[#111629] border border-rose-400/35 p-5 space-y-4 max-h-[85vh] flex flex-col"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Send Gift to {partnerForGift.username}
                </h3>
                <p className="text-[11px] text-[#91A1B5]">
                  Balance:{' '}
                  <span className="text-amber-200 font-mono-num font-bold">
                    {(wallet?.balance ?? 0).toLocaleString()} coins
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGiftModal(false)}
                className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2.5 overflow-y-auto pr-1 flex-1">
              {giftCatalog.slice(0, 24).map((g) => {
                const active = selectedGift?.id === g.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setSelectedGift(g)}
                    className={`rounded-2xl p-2.5 border flex flex-col items-center text-center gap-1 transition-all cursor-pointer ${
                      active
                        ? 'bg-rose-500/20 border-rose-400 ring-1 ring-rose-400/50'
                        : 'bg-[#0B1020] border-white/10 hover:border-white/25'
                    }`}
                  >
                    <img
                      src={g.imageUrl || getGiftArtwork(g.iconKey, g.category)}
                      alt={g.name}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 object-contain"
                    />
                    <span className="text-[10px] font-bold text-white truncate max-w-full">
                      {g.name}
                    </span>
                    <span className="text-[10px] font-mono-num text-amber-200">
                      {g.price.toLocaleString()}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
              <div className="flex items-center gap-1.5">
                {[1, 5, 10, 66].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setGiftQty(q)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold font-mono-num border cursor-pointer ${
                      giftQty === q
                        ? 'bg-amber-400 text-[#140B20] border-amber-300'
                        : 'bg-white/5 text-[#C7D0DA] border-white/10'
                    }`}
                  >
                    x{q}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={!selectedGift || sendingGift}
                onClick={() => void handleSendPartnerGift()}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-rose-500 to-amber-400 text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {sendingGift ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>
                  Send ({selectedGift ? (selectedGift.price * giftQty).toLocaleString() : 0})
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* COUPLE BACKGROUND CUSTOMIZER MODAL */}
      {showBgModal && (
        <div
          className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            setShowBgModal(false);
            setPreviewBgUrl(null);
            setCustomUploadDataUrl(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-[26px] bg-[#130A20] border border-[#F5C451]/45 p-5 sm:p-6 space-y-4 max-h-[88vh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-[#FCE3A1]">
                  Customize Couple Background
                </h3>
                <p className="text-xs text-[#C4B5D6]">
                  Synced live for both {couple.partnerOne.username} &amp; {couple.partnerTwo.username}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowBgModal(false);
                  setPreviewBgUrl(null);
                  setCustomUploadDataUrl(null);
                }}
                className="min-h-[38px] min-w-[38px] rounded-xl bg-black/40 border border-white/15 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative h-40 rounded-2xl overflow-hidden border border-[#F5C451]/40">
              <RivoImage
                src={
                  previewBgUrl ||
                  couple.defaultBackgrounds.find((b) => b.id === selectedPresetId)?.imageUrl ||
                  couple.backgroundUrl
                }
                alt="Background preview"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent flex items-end p-3">
                <span className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-[#F5C451]" />
                  {customUploadDataUrl
                    ? 'Custom Uploaded Image Preview'
                    : couple.defaultBackgrounds.find((b) => b.id === selectedPresetId)?.name ||
                      couple.backgroundName}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {couple.defaultBackgrounds.map((bg) => {
                const active = !customUploadDataUrl && selectedPresetId === bg.id;
                return (
                  <button
                    key={bg.id}
                    type="button"
                    onClick={() => {
                      setCustomUploadDataUrl(null);
                      setSelectedPresetId(bg.id);
                      setPreviewBgUrl(bg.imageUrl);
                    }}
                    className={`relative h-20 rounded-xl overflow-hidden border text-left cursor-pointer ${
                      active ? 'border-[#F5C451] ring-2 ring-[#F5C451]/40' : 'border-white/15'
                    }`}
                  >
                    <img
                      src={bg.imageUrl}
                      alt={bg.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-black/45 flex items-end p-2">
                      <span className="text-xs font-semibold text-white truncate">{bg.name}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileSelected}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[40px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-4 h-4 text-[#F472B6]" />
                <span>Upload Custom Photo</span>
              </button>

              <button
                type="button"
                disabled={savingBg}
                onClick={() => void handleResetBackground()}
                className="min-h-[40px] px-3.5 rounded-xl bg-black/40 hover:bg-black/60 border border-white/15 text-xs font-semibold text-[#C4B5D6] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Default</span>
              </button>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => {
                  setShowBgModal(false);
                  setPreviewBgUrl(null);
                  setCustomUploadDataUrl(null);
                }}
                className="min-h-[42px] px-4 rounded-xl bg-black/40 border border-white/15 text-xs font-semibold text-[#C4B5D6] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingBg || (!customUploadDataUrl && !selectedPresetId)}
                onClick={() => void handleApplyBackground()}
                className="min-h-[42px] px-5 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#D946EF] to-[#F59E0B] text-white text-xs font-bold disabled:opacity-45 cursor-pointer"
              >
                {savingBg ? 'Saving & Verifying...' : 'Apply Background'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
