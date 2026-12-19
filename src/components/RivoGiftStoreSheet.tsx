import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Crown,
  Eye,
  Flag,
  Gift,
  History,
  Lock,
  Package,
  Plus,
  Search,
  Sparkles,
  Tag,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, createIdempotencyKey } from '../lib/api';
import {
  ALL_PREMIUM_GIFT_FILES,
  GIFT_COMBO_QUANTITIES,
  GIFT_RING_TIER_STYLES,
  calculateGiftSendTotals,
  resolveGiftAnimationTier5,
  resolveGiftCatalogSpec,
  resolveGiftRingTier,
  type GiftMotionKey,
} from '../config/giftsConfig';
import {
  formatReceiverGetsRangeText,
  getEffectiveVipLevel,
  hasActiveVip,
} from '../config/economyConfig';
import { BIG_GIFT_CONFIG, type BigGiftDebugEvent } from '../config/bigGiftConfig';
import { preloadGiftAssets } from '../lib/giftTransparency';
import { isGiftSoundMuted, setGiftSoundMuted, unlockGiftAudio } from '../lib/giftSoundEffects';
import { useLowGraphicsMode } from '../lib/graphicsSettings';
import { useToast } from './ToastAndErrorBoundary';
import { VirtualList } from './VirtualList';
import { RivoAvatar } from './RivoBrand';
import { CoinIcon } from './CoinIcon';
import { VipBadge } from './VipBadge';
import { GiftArtworkView } from './MappedAssetArt';
import { GiftPreviewStageOverlay } from './GiftAnimationOverlay';
import type {
  GiftAnimationTier,
  GiftItem,
  GiftReturnRewardRecord,
  GiftTransaction,
  PackageInventoryItem,
  RivoUserRecord,
  VoiceRoom,
  WalletRecord,
} from '../types/rivo';

const ALL_ON_MIC_ID = '__ALL_ON_MIC__';

export interface GiftRecipientOption {
  uid: string;
  username: string;
  rivoId?: string;
  avatarUrl?: string;
  frameId?: string | null;
  roleLabel?: string;
  seatNumber?: number | null;
  isSeated?: boolean;
  isOnline?: boolean;
  isSelf?: boolean;
}

type StoreFilterTab = 'Gift' | 'Community' | 'VIP' | 'Tags' | 'Package';

const STORE_TABS: {
  id: StoreFilterTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'Gift', label: 'Gift', icon: Gift },
  { id: 'Community', label: 'Community', icon: Sparkles },
  { id: 'VIP', label: 'VIP', icon: Crown },
  { id: 'Tags', label: 'Tags', icon: Tag },
  { id: 'Package', label: 'Package', icon: Package },
];

function resolveStoreCategory(gift: GiftItem): StoreFilterTab {
  const raw = gift.storeCategory as string | undefined;
  if (gift.isCommunityGift || raw === 'Community' || raw === 'Meme') {
    return 'Community';
  }
  if (raw === 'VIP' || (typeof gift.minVipLevel === 'number' && gift.minVipLevel > 0)) {
    return 'VIP';
  }
  if (
    raw === 'Tags' ||
    raw === 'Market' ||
    Boolean(gift.relationshipTagId) ||
    gift.id.startsWith('gift_rel_')
  ) {
    return 'Tags';
  }
  if (raw === 'Package') return 'Package';
  return 'Gift';
}

function getTilePreviewClass(motionKey?: GiftMotionKey | null): string {
  switch (motionKey) {
    case 'rose':
    case 'sapphire_bouquet':
      return 'rivo-tile-preview-bloom';
    case 'heart_balloons':
    case 'silver_moon_lantern':
    case 'jade_swan':
      return 'rivo-tile-preview-float';
    case 'crystal_teddy':
    case 'music_box':
      return 'rivo-tile-preview-bounce';
    case 'blue_phoenix':
    case 'celestial_pegasus':
      return 'rivo-tile-preview-swoop';
    case 'neon_car':
    case 'ruby_jet':
    case 'royal_carriage':
      return 'rivo-tile-preview-zoom';
    case 'golden_dragon':
      return 'rivo-tile-preview-coil';
    case 'crystal_castle':
    case 'teal_lotus_fountain':
    case 'emperor_palace':
      return 'rivo-tile-preview-rise';
    case 'galaxy_crown':
    case 'celestial_throne':
      return 'rivo-tile-preview-drop';
    case 'amethyst_unicorn':
    case 'crimson_fire_lion':
      return 'rivo-tile-preview-leap';
    default:
      return 'rivo-tile-preview-bounce';
  }
}

export function RivoGiftStoreSheet({
  open,
  onClose,
  walletBalance,
  onWalletUpdate,
  onOpenRecharge,
  onOpenVipCenter,
  roomId = null,
  recipients,
  defaultRecipientUid,
  lockedRecipient,
  initialTab,
  initialTagId,
  onGiftSent,
}: {
  open: boolean;
  onClose: () => void;
  walletBalance: number;
  onWalletUpdate?: (wallet: WalletRecord) => void;
  onOpenRecharge?: () => void;
  onOpenVipCenter?: () => void;
  roomId?: string | null;
  recipients?: GiftRecipientOption[];
  defaultRecipientUid?: string | null;
  lockedRecipient?: GiftRecipientOption | null;
  initialTab?: StoreFilterTab;
  initialTagId?: string | null;
  onGiftSent?: (payload: {
    gift: GiftItem;
    quantity: number;
    totalCoins: number;
    charmAwarded: number;
    rivoCoinsAwarded: number;
    recipientUid: string;
    recipientName: string;
    recipientMode?: 'SINGLE' | 'ALL_ON_MIC';
    animationTier: GiftAnimationTier;
    customMessage: string | null;
    returnReward: GiftReturnRewardRecord | null;
    transactionId: string;
    room?: VoiceRoom | null;
  }) => void;
}) {
  const { rivoUser, refreshAccount, applyUserUpdate } = useAuth();
  const toast = useToast();
  const lowGraphics = useLowGraphicsMode();
  const sendBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastSendTapAtRef = useRef<number>(0);

  const [gifts, setGifts] = useState<GiftItem[]>([]);
  const [history, setHistory] = useState<GiftTransaction[]>([]);
  const [packageItems, setPackageItems] = useState<PackageInventoryItem[]>([]);
  const [packageLoading, setPackageLoading] = useState(false);
  const [usingPackageId, setUsingPackageId] = useState<string | null>(null);
  const [serverVipLevel, setServerVipLevel] = useState<number | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeCategory, setActiveCategory] = useState<StoreFilterTab>(initialTab || 'Gift');
  const [selectedGiftId, setSelectedGiftId] = useState<string>('');
  const [previewTick, setPreviewTick] = useState<{ id: string; seq: number }>({ id: '', seq: 0 });
  const [previewModalGift, setPreviewModalGift] = useState<GiftItem | null>(null);
  const [selectedRecipientUid, setSelectedRecipientUid] = useState<string>(
    lockedRecipient?.uid || defaultRecipientUid || ''
  );
  const [recipientSearch, setRecipientSearch] = useState('');
  const [quantity, setQuantity] = useState<number>(1);
  const [showCustomQty, setShowCustomQty] = useState(false);
  const [customQtyInput, setCustomQtyInput] = useState('');
  const [customMessage, setCustomMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [giftMuted, setGiftMutedState] = useState<boolean>(() => isGiftSoundMuted());
  const [reportTargetGift, setReportTargetGift] = useState<GiftItem | null>(null);
  const [reportReason, setReportReason] = useState<string>('Copyright / Trademark');
  const [reportingGift, setReportingGift] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    text: string;
    showRecharge?: boolean;
  } | null>(null);

  // Strict VIP lock: only active purchased VIP plan unlocks VIP gifts
  const userVipActive = hasActiveVip(rivoUser);
  const currentUserVipLevel = userVipActive
    ? Math.max(0, serverVipLevel ?? getEffectiveVipLevel(rivoUser))
    : 0;

  const openVipCenter = () => {
    onClose();
    if (onOpenVipCenter) {
      onOpenVipCenter();
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rivo:open-vip-center'));
    }
  };

  const openRechargeShortcut = () => {
    onClose();
    if (onOpenRecharge) {
      onOpenRecharge();
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rivo:open-wallet'));
    }
  };

  const toggleGiftMute = () => {
    unlockGiftAudio();
    const next = !giftMuted;
    setGiftMutedState(next);
    setGiftSoundMuted(next);
    toast.info(
      next ? 'Gift Sound Muted' : 'Gift Sound On',
      next ? 'Gift sound effects muted.' : 'Gift sound effects enabled.'
    );
  };

  const loadPackageInventory = React.useCallback(async () => {
    if (!rivoUser?.uid) {
      setPackageItems([]);
      return;
    }
    setPackageLoading(true);
    try {
      const res = await apiRequest<{ items: PackageInventoryItem[] }>('/api/package/inventory', {
        suppressDebugLogOn404: true,
      });
      setPackageItems(res.items || []);
    } catch {
      setPackageItems([]);
    } finally {
      setPackageLoading(false);
    }
  }, [rivoUser?.uid]);

  useEffect(() => {
    if (!open) {
      setPreviewModalGift(null);
      return;
    }
    if (!rivoUser?.uid) return;
    preloadGiftAssets(ALL_PREMIUM_GIFT_FILES);
    void loadPackageInventory();
  }, [open, rivoUser?.uid, loadPackageInventory]);

  const isPackageGiftItem = (item: PackageInventoryItem): boolean =>
    Boolean(
      item.giftId ||
        (item.category === 'SPECIAL_ITEM' &&
          typeof item.cosmeticId === 'string' &&
          item.cosmeticId.startsWith('gift_'))
    );

  const handleUsePackageItem = async (item: PackageInventoryItem) => {
    if (usingPackageId) return;
    const isFreeGift = isPackageGiftItem(item);
    const resolvedRecipientUid =
      lockedRecipient?.uid ||
      (selectedRecipientUid && selectedRecipientUid !== ALL_ON_MIC_ID
        ? selectedRecipientUid
        : '');

    if (isFreeGift && !resolvedRecipientUid) {
      const msg = 'Select a recipient above to send this free gift.';
      setFeedback({ type: 'error', text: msg });
      toast.info('Choose Recipient', msg);
      return;
    }

    setUsingPackageId(item.id);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        message: string;
        items: PackageInventoryItem[];
        charmAwarded?: number;
      }>('/api/package/use', {
        method: 'POST',
        body: isFreeGift
          ? {
              itemId: item.id,
              recipientUid: resolvedRecipientUid,
              roomId: roomId || undefined,
            }
          : { itemId: item.id },
      });
      setPackageItems(res.items || []);
      const msg = res.message || (isFreeGift ? `Sent ${item.name}!` : `Activated ${item.name}!`);
      setFeedback({ type: 'success', text: msg });
      toast.success(isFreeGift ? 'Free Gift Sent' : 'Package Activated', msg);
      void refreshAccount();
    } catch (err: any) {
      const msg = err.message || 'Could not use package item.';
      setFeedback({ type: 'error', text: msg });
      toast.error('Package Error', msg);
    } finally {
      setUsingPackageId(null);
    }
  };

  useEffect(() => {
    if (!open || !rivoUser?.uid) return;
    let active = true;
    setLoading(true);
    setFeedback(null);
    setShowHistory(false);
    setShowCustomQty(false);
    setGiftMutedState(isGiftSoundMuted());
    apiRequest<{
      gifts: GiftItem[];
      userVipLevel?: number;
      history?: GiftTransaction[];
    }>('/api/gifts', { suppressDebugLogOn404: true })
      .then((res) => {
        if (!active) return;
        const approved = (res.gifts || [])
          .filter((g) => g.status === 'APPROVED' && g.isActive !== false)
          .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.price - b.price);
        setGifts(approved);
        setHistory(res.history || []);
        if (typeof res.userVipLevel === 'number') {
          setServerVipLevel(res.userVipLevel);
        }
        if (approved.length > 0) {
          const normalizedInitialTag = initialTagId
            ? initialTagId.toLowerCase().replace(/^gift_rel_/, '')
            : '';
          const matchedTagGift = normalizedInitialTag
            ? approved.find((g) => {
                const tagKey = String(g.relationshipTagId || '').toLowerCase();
                if (tagKey === normalizedInitialTag) return true;
                if (
                  (normalizedInitialTag === 'sis' && tagKey === 'siblings') ||
                  (normalizedInitialTag === 'siblings' && tagKey === 'sis')
                ) {
                  return true;
                }
                if (
                  (normalizedInitialTag === 'confidant' && tagKey === 'confident') ||
                  (normalizedInitialTag === 'confident' && tagKey === 'confidant')
                ) {
                  return true;
                }
                return g.id.toLowerCase().includes(normalizedInitialTag);
              })
            : null;
          if (matchedTagGift) {
            setSelectedGiftId(matchedTagGift.id);
          } else {
            setSelectedGiftId((prev) =>
              prev && approved.some((g) => g.id === prev) ? prev : approved[0].id
            );
          }
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err?.isNotFound || err?.status === 404 || err?.isEndpointMissing) {
          setGifts([]);
          setHistory([]);
        } else {
          setFeedback({ type: 'error', text: err.message || 'Unable to load Gifts.' });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, rivoUser?.uid, initialTagId]);

  useEffect(() => {
    if (!open) return;
    if (initialTab) {
      setActiveCategory(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    setRecipientSearch('');
    if (lockedRecipient?.uid) {
      setSelectedRecipientUid(lockedRecipient.uid);
      return;
    }
    if (defaultRecipientUid) {
      setSelectedRecipientUid(defaultRecipientUid);
      return;
    }
    if (recipients && recipients.length > 0) {
      const seatedOther = recipients.find((r) => r.isSeated && !r.isSelf);
      const firstSeated = recipients.find((r) => r.isSeated);
      setSelectedRecipientUid(seatedOther?.uid || firstSeated?.uid || recipients[0].uid);
    } else if (roomId) {
      setSelectedRecipientUid('');
    }
  }, [open, lockedRecipient?.uid, defaultRecipientUid, roomId, recipients]);

  const seatedRecipients = useMemo(
    () => (recipients || []).filter((r) => Boolean(r.isSeated)),
    [recipients]
  );

  const isAllOnMic = !lockedRecipient && Boolean(roomId) && selectedRecipientUid === ALL_ON_MIC_ID;

  useEffect(() => {
    if (lockedRecipient?.uid) {
      setSelectedRecipientUid(lockedRecipient.uid);
      return;
    }
    if (selectedRecipientUid === ALL_ON_MIC_ID) {
      if (!roomId || seatedRecipients.length === 0) {
        setSelectedRecipientUid('');
      }
      return;
    }
    if (
      selectedRecipientUid &&
      recipients &&
      !recipients.some((r) => r.uid === selectedRecipientUid)
    ) {
      setSelectedRecipientUid('');
    }
  }, [lockedRecipient?.uid, recipients, selectedRecipientUid, roomId, seatedRecipients.length]);

  const filteredRecipients = useMemo(() => {
    const list = recipients || [];
    const q = recipientSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (r) =>
        r.username.toLowerCase().includes(q) ||
        (r.rivoId || '').toLowerCase().includes(q)
    );
  }, [recipients, recipientSearch]);

  const filteredGifts = useMemo(() => {
    if (activeCategory === 'Package') return [];
    return gifts.filter((g) => resolveStoreCategory(g) === activeCategory);
  }, [gifts, activeCategory]);

  // All official existing gifts ordered cleanly (Normal then VIP by price) so users can cycle all 20 previews
  const previewableGiftList = useMemo(() => {
    const official = gifts.filter((g) => Boolean(resolveGiftCatalogSpec(g)));
    const source = official.length > 0 ? official : gifts;
    return [...source].sort((a, b) => {
      const aVip = a.minVipLevel || resolveGiftCatalogSpec(a)?.vipLevel || 0;
      const bVip = b.minVipLevel || resolveGiftCatalogSpec(b)?.vipLevel || 0;
      if ((aVip > 0) !== (bVip > 0)) return aVip > 0 ? 1 : -1;
      return a.price - b.price;
    });
  }, [gifts]);

  useEffect(() => {
    if (filteredGifts.length > 0 && !filteredGifts.some((g) => g.id === selectedGiftId)) {
      // Pick first unlocked gift in the active tab when switching tabs
      const firstUnlocked = filteredGifts.find((g) => {
        const reqVip = Math.max(0, Math.floor(g.minVipLevel || 0));
        return reqVip === 0 || (userVipActive && currentUserVipLevel >= reqVip);
      });
      setSelectedGiftId((firstUnlocked || filteredGifts[0]).id);
    }
  }, [filteredGifts, selectedGiftId, userVipActive, currentUserVipLevel]);

  const selectedGift = useMemo(
    () => gifts.find((g) => g.id === selectedGiftId) || filteredGifts[0] || null,
    [gifts, filteredGifts, selectedGiftId]
  );

  const activeRecipient = useMemo<GiftRecipientOption | null>(() => {
    if (lockedRecipient) return lockedRecipient;
    if (isAllOnMic && seatedRecipients.length > 0) {
      return {
        uid: ALL_ON_MIC_ID,
        username: `All on mic (${seatedRecipients.length})`,
        isSeated: true,
        isOnline: true,
      };
    }
    return (recipients || []).find((r) => r.uid === selectedRecipientUid) || null;
  }, [lockedRecipient, isAllOnMic, seatedRecipients.length, recipients, selectedRecipientUid]);

  const recipientMultiplier = isAllOnMic ? Math.max(1, seatedRecipients.length) : 1;
  const selectedMinVip = Math.max(0, Math.floor(selectedGift?.minVipLevel || 0));
  const selectedLockedByVip =
    selectedMinVip > 0 && (!userVipActive || currentUserVipLevel < selectedMinVip);

  const sendTotals = selectedGift
    ? calculateGiftSendTotals(selectedGift, quantity)
    : {
        totalCoins: 0,
        totalCharm: 0,
        totalCoinReward: 0,
        unitPrice: 0,
        unitCharm: 0,
        unitCoinReward: 0,
        quantity,
      };
  const totalCost = sendTotals.totalCoins * recipientMultiplier;
  const requiresCustomBannerMsg = Boolean(
    selectedGift && selectedGift.price > BIG_GIFT_CONFIG.bigGiftUnitPrice
  );
  const insufficientBalance = totalCost > walletBalance;

  const applyCustomQuantity = () => {
    const parsed = Math.floor(Number(customQtyInput));
    if (!Number.isFinite(parsed) || parsed < 1) {
      setFeedback({ type: 'error', text: 'Enter a quantity between 1 and 999.' });
      return;
    }
    setQuantity(Math.max(1, Math.min(999, parsed)));
    setShowCustomQty(false);
    setFeedback(null);
  };

  const handleTileTap = (gift: GiftItem, isLockedVip: boolean) => {
    unlockGiftAudio();
    setFeedback(null);
    if (isLockedVip) {
      openVipCenter();
      return;
    }
    setSelectedGiftId(gift.id);
    setPreviewTick((prev) => ({ id: gift.id, seq: prev.seq + 1 }));
  };

  const handleSend = async () => {
    unlockGiftAudio();
    if (!selectedGift || sending) return;
    const now = Date.now();
    // 250ms double-tap debounce guard alongside idempotency key (allows smooth 3s combos)
    if (now - lastSendTapAtRef.current < 250) return;
    lastSendTapAtRef.current = now;

    if (selectedLockedByVip) {
      openVipCenter();
      return;
    }
    if (!activeRecipient) {
      setFeedback({ type: 'error', text: 'Select a receiver above to send a gift.' });
      return;
    }
    if (insufficientBalance) {
      const msg = `Need ${totalCost.toLocaleString()} coins (balance ${walletBalance.toLocaleString()}).`;
      setFeedback({ type: 'error', text: msg, showRecharge: true });
      toast.error('Insufficient Coins', msg, {
        label: 'Recharge',
        onClick: openRechargeShortcut,
      });
      return;
    }

    // Store Send button screen origin so Tier 1 floating gifts launch right from the Send button
    if (typeof window !== 'undefined' && sendBtnRef.current) {
      const rect = sendBtnRef.current.getBoundingClientRect();
      (window as unknown as { __rivoGiftSendOrigin?: { x: number; y: number } }).__rivoGiftSendOrigin = {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      };
    }

    setSending(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        transaction: {
          id: string;
          totalCoins: number;
          charmAwarded?: number;
          rivoCoinsAwarded?: number;
        };
        gift: GiftItem;
        animationTier: GiftAnimationTier;
        charmAwarded?: number;
        rivoCoinsAwarded?: number;
        receiverCoinsAwarded?: number;
        recipientCount?: number;
        recipientMode?: 'SINGLE' | 'ALL_ON_MIC';
        isCpPartnerGift?: boolean;
        lovePointsAwarded?: number;
        customMessage: string | null;
        messageBlocked?: boolean;
        messageBlockedReason?: string | null;
        bigGiftDebug?: BigGiftDebugEvent | null;
        returnReward: GiftReturnRewardRecord | null;
        packageReward?: PackageInventoryItem | null;
        tagRequest?: { id: string; tagLabel: string; receiverName: string } | null;
        wallet: WalletRecord;
        sender?: RivoUserRecord | null;
        room?: VoiceRoom | null;
      }>('/api/gifts/send', {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('gift_sheet'),
        body: {
          giftId: selectedGift.id,
          receiverUid: isAllOnMic ? undefined : activeRecipient.uid,
          recipientMode: isAllOnMic ? 'ALL_ON_MIC' : 'SINGLE',
          roomId,
          quantity,
          customMessage: requiresCustomBannerMsg ? customMessage.trim() : undefined,
        },
      });
      if (res.wallet && onWalletUpdate) {
        onWalletUpdate(res.wallet);
      }
      if (res.sender && res.sender.uid === rivoUser?.uid) {
        void applyUserUpdate(res.sender);
      }
      if (res.messageBlocked) {
        toast.info(
          'Message Not Included',
          res.messageBlockedReason === 'MESSAGE_RATE_LIMITED'
            ? 'Your gift was sent without the message because you reached the message rate limit.'
            : 'Your gift was sent without the message — profanity, links, and phone numbers are not allowed.'
        );
      }
      const paidCoins = res.transaction?.totalCoins || totalCost;
      const resolvedTier = res.animationTier || resolveGiftAnimationTier5(paidCoins);
      const charmAwarded = res.charmAwarded ?? res.transaction?.charmAwarded ?? 0;
      const rivoCoinsAwarded =
        res.receiverCoinsAwarded ??
        res.rivoCoinsAwarded ??
        res.transaction?.rivoCoinsAwarded ??
        res.returnReward?.coinsAwarded ??
        0;

      onGiftSent?.({
        gift: res.gift || selectedGift,
        quantity,
        totalCoins: paidCoins,
        charmAwarded,
        rivoCoinsAwarded,
        recipientUid: activeRecipient.uid,
        recipientName: isAllOnMic ? 'to all' : activeRecipient.username,
        recipientMode: isAllOnMic ? 'ALL_ON_MIC' : 'SINGLE',
        animationTier: resolvedTier,
        customMessage: res.customMessage || null,
        returnReward: res.returnReward || null,
        transactionId: res.transaction?.id || `gtx_${Date.now()}`,
        room: res.room || null,
      });
      setCustomMessage('');
      void Promise.all([loadPackageInventory(), refreshAccount()]);
      if (res.tagRequest) {
        toast.success(
          'Tag Request Sent',
          `Sent ${selectedGift.name} tag request to ${res.tagRequest.receiverName}.`
        );
        onClose();
      } else if (paidCoins >= 10_000) {
        // Close sheet immediately for full-screen / server-wide gifts so animation & banner are clearly visible
        onClose();
      }
    } catch (err: any) {
      const errMsg = err.message || 'Could not send gift.';
      setFeedback({ type: 'error', text: errMsg });
      toast.error('Gift Failed', errMsg);
    } finally {
      setSending(false);
    }
  };

  const handleSubmitGiftReport = async () => {
    if (!reportTargetGift || reportingGift) return;
    setReportingGift(true);
    try {
      await apiRequest(`/api/gifts/${encodeURIComponent(reportTargetGift.id)}/report`, {
        method: 'POST',
        body: { reason: reportReason },
      });
      toast.success('Report Sent', `Thanks — our moderation team will review "${reportTargetGift.name}".`);
      setReportTargetGift(null);
    } catch (err: any) {
      toast.error('Report Failed', err?.message || 'Could not submit report right now.');
    } finally {
      setReportingGift(false);
    }
  };

  const showGiftGridFooter = !showHistory && activeCategory !== 'Package';
  const showReceiverSelector =
    showGiftGridFooter ||
    (!showHistory &&
      activeCategory === 'Package' &&
      packageItems.some((item) => isPackageGiftItem(item)));

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[75] flex flex-col justify-end bg-black/45 backdrop-blur-[2px]"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 340 }}
            onClick={(e) => {
              e.stopPropagation();
              unlockGiftAudio();
            }}
            className="w-full max-w-xl mx-auto rounded-t-[26px] bg-white text-slate-900 shadow-[0_-18px_50px_rgba(15,23,42,0.22)] flex flex-col max-h-[84dvh] overflow-hidden"
          >
            {/* Grab Handle + Top Header */}
            <div className="pt-2.5 pb-2 px-4 border-b border-slate-100">
              <div className="w-10 h-1 rounded-full bg-slate-200 mx-auto mb-2.5" />

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
                    Gifts
                  </h2>
                  {currentUserVipLevel > 0 && (
                    <VipBadge level={currentUserVipLevel} size={22} />
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={toggleGiftMute}
                    aria-label={giftMuted ? 'Unmute gift sound' : 'Mute gift sound'}
                    className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition ${
                      giftMuted
                        ? 'bg-rose-50 text-rose-500'
                        : 'bg-[#F4F5F8] text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {giftMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowHistory((prev) => !prev)}
                    aria-label="Gift history"
                    className={`h-9 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition ${
                      showHistory
                        ? 'bg-slate-900 text-white'
                        : 'bg-[#F4F5F8] text-slate-700 hover:bg-slate-200/70'
                    }`}
                  >
                    <History className="w-3.5 h-3.5" />
                    <span className="hidden min-[380px]:inline">History</span>
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close gift panel"
                    className="w-9 h-9 rounded-full bg-[#F4F5F8] hover:bg-slate-200/70 text-slate-600 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Receiver Selector Row */}
              {!lockedRecipient && showReceiverSelector && (
                <div className="mt-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-500 shrink-0">
                      Send to
                    </span>
                    {recipients && recipients.length > 3 && (
                      <div className="relative flex-1 max-w-[190px]">
                        <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={recipientSearch}
                          onChange={(e) => setRecipientSearch(e.target.value)}
                          placeholder="Search user..."
                          className="w-full h-7 pl-7 pr-2.5 rounded-full bg-[#F4F5F8] text-[11px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-pink-400/50"
                        />
                      </div>
                    )}
                  </div>

                  {!recipients || recipients.length === 0 ? (
                    <p className="text-xs text-slate-400 py-1">No users in room right now.</p>
                  ) : (
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                      {roomId && seatedRecipients.length > 0 && !recipientSearch.trim() && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRecipientUid(ALL_ON_MIC_ID);
                            setFeedback(null);
                          }}
                          className={`flex items-center gap-1.5 px-2.5 h-9 rounded-xl text-xs font-semibold shrink-0 transition cursor-pointer ${
                            isAllOnMic
                              ? 'bg-[#FF4D8D] text-white shadow-sm'
                              : 'bg-[#F4F5F8] text-slate-700 hover:bg-slate-200/70'
                          }`}
                        >
                          <Users className="w-3.5 h-3.5 shrink-0" />
                          <span className="whitespace-nowrap">All on mic</span>
                          <span
                            className={`text-[10px] font-mono-num tabular-nums ${
                              isAllOnMic ? 'text-white/90' : 'text-slate-500'
                            }`}
                          >
                            ({seatedRecipients.length})
                          </span>
                        </button>
                      )}

                      {filteredRecipients.map((person) => {
                        const isSelected = person.uid === selectedRecipientUid;
                        const isSelf = Boolean(person.isSelf || person.uid === rivoUser?.uid);
                        return (
                          <button
                            key={person.uid}
                            type="button"
                            onClick={() => {
                              setSelectedRecipientUid(person.uid);
                              setFeedback(null);
                            }}
                            className={`flex items-center gap-1.5 pl-1.5 pr-2.5 h-9 rounded-xl text-left shrink-0 transition cursor-pointer ${
                              isSelected
                                ? 'bg-pink-50 ring-1.5 ring-[#FF4D8D] text-slate-900'
                                : 'bg-[#F4F5F8] text-slate-700 hover:bg-slate-200/70'
                            }`}
                          >
                            <RivoAvatar
                              name={person.username}
                              src={person.avatarUrl}
                              frameId={person.frameId}
                              size="xs"
                              noRing
                            />
                            <span className="max-w-[82px] truncate text-xs font-semibold">
                              {isSelf ? `${person.username} (You)` : person.username}
                            </span>
                            {person.isSeated && person.seatNumber ? (
                              <span className="text-[10px] font-mono-num text-slate-400">
                                #{person.seatNumber}
                              </span>
                            ) : null}
                            {isSelected && <Check className="w-3.5 h-3.5 text-[#FF4D8D] shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {lockedRecipient && showReceiverSelector && (
                <div className="mt-2 flex items-center gap-2 text-xs text-slate-600">
                  <span>Sending to</span>
                  <span className="font-bold text-slate-900">{lockedRecipient.username}</span>
                </div>
              )}

              {/* Tabs: Gift | Community | VIP | Tags | Package */}
              <div className="mt-2.5 flex items-center gap-1 bg-[#F4F5F8] p-1 rounded-xl">
                {STORE_TABS.map((tab) => {
                  const active = !showHistory && activeCategory === tab.id;
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setShowHistory(false);
                        setActiveCategory(tab.id);
                        setFeedback(null);
                      }}
                      className={`flex-1 h-8 px-1.5 rounded-lg text-xs font-semibold whitespace-nowrap inline-flex items-center justify-center gap-1 transition cursor-pointer ${
                        active
                          ? tab.id === 'VIP'
                            ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 shadow-sm'
                            : 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          active && tab.id === 'VIP'
                            ? 'text-slate-950'
                            : active
                              ? 'text-[#FF4D8D]'
                              : 'text-slate-400'
                        }`}
                      />
                      <span className="truncate">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-3.5 py-3">
              {showHistory ? (
                <div className="space-y-2.5">
                  {history.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-400">
                      No gift transactions yet.
                    </div>
                  ) : history.length > 20 ? (
                    <VirtualList
                      items={history}
                      itemHeight={62}
                      height={270}
                      getKey={(tx) => tx.id}
                      renderItem={(tx) => (
                        <div className="pb-2">
                          <div className="rounded-2xl bg-[#F4F5F8] p-2.5 flex items-center justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900 truncate">
                                {tx.quantity}× {tx.giftName}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {tx.senderName} → {tx.receiverName}
                              </p>
                            </div>
                            <div className="text-right font-mono-num shrink-0">
                              <p className="font-bold text-amber-600 tabular-nums">
                                {tx.totalCoins.toLocaleString()}
                              </p>
                              <p className="text-[10px] text-slate-500 tabular-nums">
                                Charm +{(tx.charmAwarded ?? Math.floor(tx.totalCoins * 0.2)).toLocaleString()}
                                {(tx.rivoCoinsAwarded ?? 0) > 0 && (
                                  <span className="ml-1.5 font-bold text-emerald-600">
                                    · Coins +{Number(tx.rivoCoinsAwarded).toLocaleString()}
                                  </span>
                                )}
                              </p>
                            </div>
                          </div>
                        </div>
                      )}
                    />
                  ) : (
                    <div className="space-y-2">
                      {history.map((tx) => (
                        <div
                          key={tx.id}
                          className="rounded-2xl bg-[#F4F5F8] p-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 truncate">
                              {tx.quantity}× {tx.giftName}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {tx.senderName} → {tx.receiverName}
                            </p>
                          </div>
                          <div className="text-right font-mono-num shrink-0">
                            <p className="font-bold text-amber-600 tabular-nums">
                              {tx.totalCoins.toLocaleString()}
                            </p>
                            <p className="text-[10px] text-slate-500 tabular-nums">
                              Charm +{(tx.charmAwarded ?? Math.floor(tx.totalCoins * 0.2)).toLocaleString()}
                              {(tx.rivoCoinsAwarded ?? 0) > 0 && (
                                <span className="ml-1.5 font-bold text-emerald-600">
                                  · Coins +{Number(tx.rivoCoinsAwarded).toLocaleString()}
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : activeCategory === 'Package' ? (
                <div className="space-y-2.5">
                  {packageLoading ? (
                    <div className="grid grid-cols-2 gap-2">
                      {Array.from({ length: 4 }).map((_, i) => (
                        <div key={i} className="h-24 rounded-2xl bg-[#F4F5F8] animate-pulse" />
                      ))}
                    </div>
                  ) : packageItems.length === 0 ? (
                    <div className="py-12 px-4 text-center space-y-2 rounded-2xl bg-[#F4F5F8]">
                      <Package className="w-8 h-8 text-slate-400 mx-auto" />
                      <p className="text-sm font-bold text-slate-800">Package is empty</p>
                      <p className="text-xs text-slate-500 max-w-xs mx-auto">
                        Gift reward items, avatar frames, and boosts you receive appear here.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {packageItems.map((item) => {
                        const isExpired = item.expiresAt
                          ? Date.parse(item.expiresAt) < Date.now()
                          : false;
                        const isBusy = usingPackageId === item.id;
                        const isFreeGift = isPackageGiftItem(item);
                        return (
                          <div
                            key={item.id}
                            className="rounded-2xl bg-[#F4F5F8] p-3 flex items-center gap-3"
                          >
                            <div className="w-12 h-12 flex items-center justify-center shrink-0">
                              <img
                                src={item.imageUrl}
                                alt={item.name}
                                className="w-full h-full object-contain drop-shadow-sm"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-900 truncate">
                                {item.name}{' '}
                                <span className="text-slate-500 font-mono-num">×{item.quantity}</span>
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {isFreeGift
                                  ? `Free Gift · +${item.charmValue || 10} Charm · 0 Coins`
                                  : `From ${item.sourceGiftName}`}
                              </p>
                              <button
                                type="button"
                                disabled={isBusy || isExpired}
                                onClick={() => void handleUsePackageItem(item)}
                                className="mt-1.5 px-3 py-1 rounded-lg bg-[#FF4D8D] hover:bg-[#F43F80] disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                              >
                                {isExpired
                                  ? 'Expired'
                                  : isBusy
                                    ? isFreeGift
                                      ? 'Sending...'
                                      : 'Using...'
                                    : isFreeGift
                                      ? 'Send Gift'
                                      : 'Use'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : loading ? (
                <div className="grid grid-cols-4 gap-2">
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <div key={idx} className="h-28 rounded-2xl bg-[#F4F5F8] animate-pulse" />
                  ))}
                </div>
              ) : filteredGifts.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  No gifts available in this tab.
                </div>
              ) : (
                <div className="grid grid-cols-4 gap-2">
                  {filteredGifts.map((gift) => {
                    const spec = resolveGiftCatalogSpec(gift);
                    const reqVip = Math.max(0, Math.floor(gift.minVipLevel || spec?.vipLevel || 0));
                    const isLockedVip =
                      reqVip > 0 && (!userVipActive || currentUserVipLevel < reqVip);
                    const isSelected = !isLockedVip && selectedGift?.id === gift.id;
                    const ringTier = spec?.tier || resolveGiftRingTier(gift.price, reqVip);
                    const ringStyle = GIFT_RING_TIER_STYLES[ringTier];
                    const isPreviewing = previewTick.id === gift.id && !lowGraphics;
                    const previewClass = isPreviewing
                      ? getTilePreviewClass(spec?.motion)
                      : '';

                    return (
                      <button
                        key={gift.id}
                        type="button"
                        onClick={() => handleTileTap(gift, isLockedVip)}
                        aria-label={
                          isLockedVip
                            ? `${gift.name}, locked, requires VIP ${reqVip}`
                            : `${gift.name}, ${gift.price.toLocaleString()} coins`
                        }
                        className={`relative overflow-hidden rounded-2xl bg-[#F4F5F8] px-1.5 pt-2.5 pb-2 flex flex-col items-center text-center transition cursor-pointer active:scale-[0.97] ${
                          isSelected ? ringStyle.selectedRingClass : ringStyle.ringClass
                        } ${isLockedVip ? 'opacity-60' : 'hover:bg-[#ECEEF3]'}`}
                      >
                        {/* Slow Legendary Gold Shimmer */}
                        {ringStyle.shimmer && !isLockedVip && !lowGraphics && (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 bg-gradient-to-r from-transparent via-amber-200/45 to-transparent rivo-gift-legendary-sheen"
                          />
                        )}

                        {/* Locked VIP indicator: preview eye + unified VipBadge (zero coin deduction preview) */}
                        {isLockedVip && reqVip > 0 && (
                          <>
                            <span
                              role="button"
                              tabIndex={0}
                              aria-label={`Preview ${gift.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                unlockGiftAudio();
                                setPreviewModalGift(gift);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  unlockGiftAudio();
                                  setPreviewModalGift(gift);
                                }
                              }}
                              className="absolute top-1.5 left-1.5 w-5 h-5 rounded-full bg-slate-900/80 hover:bg-slate-800 text-amber-300 flex items-center justify-center z-10 cursor-pointer"
                            >
                              <Eye className="w-2.5 h-2.5" />
                            </span>
                            <span className="absolute top-1 right-1 z-10">
                              <VipBadge level={reqVip} size={24} />
                            </span>
                          </>
                        )}

                        {/* Unlocked VIP level indicator */}
                        {!isLockedVip && reqVip > 0 && (
                          <span className="absolute top-1 right-1 z-10">
                            <VipBadge level={reqVip} size={24} />
                          </span>
                        )}

                        {/* Transparent Gift Artwork (ZERO white box, soft drop-shadow) */}
                        <div
                          key={isPreviewing ? `${gift.id}_${previewTick.seq}` : gift.id}
                          className={`relative w-14 h-14 flex items-center justify-center bg-transparent ${previewClass}`}
                        >
                          <GiftArtworkView
                            gift={gift}
                            eager
                            className="w-full h-full drop-shadow-[0_6px_10px_rgba(15,23,42,0.18)]"
                          />
                        </div>

                        <p className="mt-1.5 text-[11px] font-semibold text-slate-800 truncate w-full leading-tight">
                          {gift.name}
                        </p>

                        {gift.isCommunityGift && gift.submittedByName && (
                          <p className="text-[9px] text-slate-500 truncate w-full leading-tight">
                            by {gift.submittedByName}
                          </p>
                        )}

                        <div className="mt-0.5 inline-flex items-center justify-center gap-1 text-[11px] font-bold font-mono-num tabular-nums text-slate-700">
                          <CoinIcon size="xs" />
                          <span>{gift.price.toLocaleString()}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Optional server-wide message strictly for gifts with unit price > 49,000 coins (max 30 letters) */}
              {showGiftGridFooter && requiresCustomBannerMsg && selectedGift && !selectedLockedByVip && (
                <div className="mt-3 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-600">
                      Add a message for everyone (optional, 30 letters)
                    </span>
                    <span className="font-mono-num text-slate-400">
                      {customMessage.length}/{BIG_GIFT_CONFIG.customMessageMaxChars}
                    </span>
                  </div>
                  <input
                    type="text"
                    maxLength={BIG_GIFT_CONFIG.customMessageMaxChars}
                    value={customMessage}
                    onChange={(e) =>
                      setCustomMessage(e.target.value.slice(0, BIG_GIFT_CONFIG.customMessageMaxChars))
                    }
                    placeholder="Add a message for everyone (optional, 30 letters)"
                    className="w-full h-9 px-3 rounded-xl bg-[#F4F5F8] text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400/60"
                  />
                </div>
              )}

              {feedback && (
                <div
                  className={`mt-2.5 px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-between gap-2 ${
                    feedback.type === 'error'
                      ? 'bg-rose-50 text-rose-600'
                      : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  <span className="min-w-0 flex-1">{feedback.text}</span>
                  {feedback.showRecharge && (
                    <button
                      type="button"
                      onClick={openRechargeShortcut}
                      className="px-2.5 py-1 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-extrabold shrink-0 cursor-pointer"
                    >
                      Recharge
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Footer Controls: Quantity selector (1, 10, 66, 99, custom), Balance + Recharge, Pink Send */}
            {showGiftGridFooter && (
              <div className="px-3.5 pt-2.5 pb-3 pb-safe border-t border-slate-100 bg-white space-y-2.5">
                {/* Quantity Selector Row */}
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {GIFT_COMBO_QUANTITIES.map((qty) => {
                      const active = quantity === qty && !showCustomQty;
                      return (
                        <button
                          key={qty}
                          type="button"
                          onClick={() => {
                            setQuantity(qty);
                            setShowCustomQty(false);
                          }}
                          className={`h-7 px-2.5 rounded-lg text-xs font-bold font-mono-num tabular-nums transition cursor-pointer ${
                            active
                              ? 'bg-pink-50 text-[#FF4D8D] ring-1.5 ring-[#FF4D8D]'
                              : 'bg-[#F4F5F8] text-slate-600 hover:bg-slate-200/70'
                          }`}
                        >
                          ×{qty}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        setCustomQtyInput(String(quantity));
                        setShowCustomQty((prev) => !prev);
                      }}
                      className={`h-7 px-2.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        showCustomQty ||
                        !(GIFT_COMBO_QUANTITIES as readonly number[]).includes(quantity)
                          ? 'bg-pink-50 text-[#FF4D8D] ring-1.5 ring-[#FF4D8D]'
                          : 'bg-[#F4F5F8] text-slate-600 hover:bg-slate-200/70'
                      }`}
                    >
                      Custom
                    </button>
                  </div>

                  {showCustomQty && (
                    <div className="flex items-center gap-1 shrink-0">
                      <input
                        type="number"
                        min={1}
                        max={999}
                        value={customQtyInput}
                        onChange={(e) => setCustomQtyInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') applyCustomQuantity();
                        }}
                        placeholder="1-999"
                        className="w-16 h-7 px-2 rounded-lg bg-[#F4F5F8] text-xs font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FF4D8D]/50"
                      />
                      <button
                        type="button"
                        onClick={applyCustomQuantity}
                        className="h-7 px-2.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                      >
                        Set
                      </button>
                    </div>
                  )}
                </div>

                {/* Receiver gets range preview (<= 50 coins -> 0 coin return) + Report option */}
                {selectedGift && (
                  <div className="flex items-center justify-between gap-2">
                    {sendTotals.totalCoins > 0 && !selectedLockedByVip ? (
                      <p className="text-[11px] font-medium text-slate-600 leading-snug truncate">
                        {selectedGift.price <= 50 ? (
                          <>
                            Receiver gets{' '}
                            <span className="font-semibold text-slate-800">
                              {sendTotals.totalCharm.toLocaleString()} Charm · 0 coin return
                            </span>
                            {isAllOnMic && seatedRecipients.length > 1 ? ' each' : ''}
                          </>
                        ) : (
                          <>
                            Receiver gets{' '}
                            <span className="font-semibold text-slate-800">
                              {formatReceiverGetsRangeText(sendTotals.totalCoins, selectedGift.price)}
                            </span>
                            {isAllOnMic && seatedRecipients.length > 1 ? ' each' : ''}
                          </>
                        )}
                      </p>
                    ) : (
                      <span />
                    )}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          unlockGiftAudio();
                          setPreviewModalGift(selectedGift);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-900 hover:bg-slate-800 text-[11px] font-bold text-white transition cursor-pointer"
                      >
                        <Eye className="w-3 h-3 text-amber-300" />
                        <span>Preview</span>
                      </button>
                      {selectedGift.isCommunityGift && (
                        <button
                          type="button"
                          onClick={() => {
                            setReportReason('Copyright / Trademark');
                            setReportTargetGift(selectedGift);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 hover:bg-rose-50 text-[10px] font-semibold text-slate-500 hover:text-rose-600 transition cursor-pointer"
                        >
                          <Flag className="w-3 h-3" />
                          Report
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {reportTargetGift && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 p-2.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-rose-800 truncate">
                        Report &ldquo;{reportTargetGift.name}&rdquo;
                      </span>
                      <button
                        type="button"
                        onClick={() => setReportTargetGift(null)}
                        className="text-rose-500 hover:text-rose-700 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={reportReason}
                        onChange={(e) => setReportReason(e.target.value)}
                        className="flex-1 h-8 rounded-lg bg-white border border-rose-200 px-2 text-xs text-slate-800"
                      >
                        <option value="Copyright / Trademark">Copyright / Trademark</option>
                        <option value="Sexual / Adult Content">Sexual / Adult Content</option>
                        <option value="Hate / Harassment">Hate / Harassment</option>
                        <option value="Violence / Gore">Violence / Gore</option>
                        <option value="Spam / Low Quality">Spam / Low Quality</option>
                      </select>
                      <button
                        type="button"
                        disabled={reportingGift}
                        onClick={() => void handleSubmitGiftReport()}
                        className="h-8 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer shrink-0"
                      >
                        {reportingGift ? 'Sending...' : 'Submit'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Balance + Pink Send CTA */}
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="inline-flex items-center gap-1.5 bg-[#F4F5F8] h-10 px-3 rounded-full">
                      <CoinIcon size="sm" />
                      <span className="text-sm font-extrabold font-mono-num tabular-nums text-slate-900">
                        {walletBalance.toLocaleString()}
                      </span>
                    </div>
                    {onOpenRecharge && (
                      <button
                        type="button"
                        onClick={onOpenRecharge}
                        aria-label="Recharge coins"
                        className="w-8 h-8 rounded-full bg-amber-100 hover:bg-amber-200 text-amber-700 flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Plus className="w-4 h-4 stroke-[2.5]" />
                      </button>
                    )}
                  </div>

                  <button
                    ref={sendBtnRef}
                    type="button"
                    disabled={sending || !selectedGift}
                    onClick={() => void handleSend()}
                    className={`h-11 px-6 rounded-full text-sm font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer shrink-0 active:scale-[0.98] ${
                      selectedLockedByVip
                        ? 'bg-amber-400 hover:bg-amber-500 text-slate-950'
                        : 'bg-gradient-to-r from-[#FF4D8D] to-[#EC4899] hover:from-[#F43F80] hover:to-[#DB2777] text-white shadow-[0_6px_20px_rgba(236,72,153,0.34)] disabled:opacity-50'
                    }`}
                  >
                    {selectedLockedByVip ? (
                      <>
                        <Crown className="w-4 h-4" />
                        <span>Unlock VIP {selectedMinVip}</span>
                      </>
                    ) : sending ? (
                      <span>Sending...</span>
                    ) : (
                      <>
                        <span>Send</span>
                        {totalCost > 0 && (
                          <span className="inline-flex items-center gap-1 text-xs font-mono-num tabular-nums bg-white/20 px-2 py-0.5 rounded-full">
                            <CoinIcon size="xs" />
                            <span>{totalCost.toLocaleString()}</span>
                          </span>
                        )}
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </motion.div>

          {/* Full-screen 3D Animation Preview before sending (exact live parity, zero coin deduction) */}
          <GiftPreviewStageOverlay
            gift={previewModalGift}
            giftList={previewableGiftList}
            onSelectGift={(nextGift) => setPreviewModalGift(nextGift)}
            onClose={() => setPreviewModalGift(null)}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
