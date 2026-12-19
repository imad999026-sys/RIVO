import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Armchair,
  CalendarHeart,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crown,
  Gift,
  Heart,
  HelpCircle,
  Inbox,
  Lock,
  Radio,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Unlock,
  UserCheck,
  X,
} from 'lucide-react';
import { apiRequest, createIdempotencyKey, rivoSocket } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  BFF_COINS_PER_BOND_POINT,
  BFF_CP_PALETTE,
  BFF_EXTENDED_DISPLAY_COST,
  BFF_FORCE_BREAK_COST,
  BFF_FREE_DISPLAY_SLOTS,
  BFF_FREE_SLOTS,
  BFF_GUARD_DAILY_CAP_POINTS,
  BFF_GUARD_INTERVAL_MINUTES,
  BFF_GUARD_POINTS_PER_INTERVAL,
  BFF_MAX_BOND_LEVEL,
  BFF_MAX_SLOTS,
  BFF_ORNATE_BORDER_MIN_LEVEL,
  ORDERED_BFF_TAGS,
  computeBffBondLevel,
  getBffDisplaySlotSummary,
  getBffLevelEffectSpec,
  getBffTagEffectiveBondPoints,
  getBffTagPalette,
  type CanonicalTagId,
} from '../config/bffConfig';
import { resolveCpHeartAsset } from '../config/tagAssets';
import { BffTagVisualEffects } from './BffTagVisualEffects';
import { RelationshipTagIconSvg } from './RelationshipTagIconSvg';
import { AvatarWithFrame } from './AvatarWithFrame';
import { RivoAvatar } from './RivoBrand';
import { CoinIcon } from './CoinIcon';
import type {
  ActiveMarriageProfileBadge,
  BffBondActivityRecord,
  BffBreakRequestRecord,
  RelationshipTagRequestRecord,
  UserSavedRelationshipTag,
} from '../types/rivo';

export interface BffFriendOption {
  uid: string;
  username: string;
  avatarUrl?: string;
  rivoId?: string;
  frameId?: string;
  vipLevel?: number;
}

export interface BffSlotState {
  freeBaseSlots: number;
  freeDisplaySlots?: number;
  totalOwnedTags?: number;
  visibleTagsCount?: number;
  hiddenTagsCount?: number;
  extendedDisplayUnlocked?: boolean;
  unlockCostCoins?: number;
  forceBreakCostCoins?: number;
  purchasedSlots: number;
  vipBonusSlots: number;
  unlockedSlots: number;
  usedSlots: number;
  freeSlots: number;
  maxSlots: number;
  effectiveVipLevel: number;
  vipActive: boolean;
  walletBalance: number;
}

export interface BffPairDetailResponse {
  owner: {
    uid: string;
    username: string;
    avatarUrl: string;
    frameId: string;
    vipLevel: number;
  };
  partner: {
    uid: string;
    username: string;
    avatarUrl: string;
    frameId: string;
    vipLevel: number;
    partnerHidden: boolean;
  };
  recentGifts: Array<{
    id: string;
    giftId: string;
    giftName: string;
    senderId: string;
    senderName: string;
    receiverId: string;
    receiverName: string;
    quantity: number;
    totalCoins: number;
    createdAt: string;
  }>;
  bondSummary?: {
    pairKey: string;
    tagId: string;
    tagLabel: string;
    bondPoints: number;
    giftBondPoints: number;
    guardBondPoints: number;
    giftCoinsTotal: number;
    giftCoinRemainder: number;
    coinsToNextGiftPoint: number;
    guardDateKey: string;
    guardPointsToday: number;
    guardDailyCapPoints: number;
    guardAccumulatedSec: number;
    guardIntervalSeconds: number;
    level: number;
    maxLevel: number;
    isMaxLevel: boolean;
    currentLevelMinPoints: number;
    nextLevelPoints: number | null;
    pointsToNextLevel: number;
    progressPct: number;
    effectTier: {
      level: number;
      title: string;
      description: string;
    };
    activityHistory: BffBondActivityRecord[];
  } | null;
  isParticipant: boolean;
  pendingBreakRequest?: BffBreakRequestRecord | null;
  roomVisibility: {
    showTagsInRooms: boolean;
    showCpInRooms: boolean;
    roomLinkPreference: 'CP' | 'TAG';
  } | null;
}

export type BffDisplayEntry =
  | {
      kind: 'CP';
      id: string;
      level: number;
      partnerUid: string;
      partnerName: string;
      partnerAvatar: string;
      partnerHidden: boolean;
      marriage: ActiveMarriageProfileBadge;
    }
  | {
      kind: 'TAG';
      id: string;
      tagId: string;
      tagLabel: string;
      level: number;
      partnerUid: string;
      partnerName: string;
      partnerAvatar: string;
      partnerHidden: boolean;
      tag: UserSavedRelationshipTag;
    };

/** Helper to build the sorted BFF entries list (CP first if present, then tags by level desc -> newest desc). */
export function buildSortedBffEntries(
  marriageSummary?: (ActiveMarriageProfileBadge & { partnerHidden?: boolean }) | null,
  savedTags?: UserSavedRelationshipTag[] | null
): BffDisplayEntry[] {
  const entries: BffDisplayEntry[] = [];

  if (marriageSummary) {
    const hidden = Boolean(
      (marriageSummary as any).partnerHidden || marriageSummary.partner?.username === 'Private'
    );
    entries.push({
      kind: 'CP',
      id: `cp_${marriageSummary.marriageId}`,
      level: Math.max(1, Number(marriageSummary.loveLevel || 1)),
      partnerUid: hidden ? '' : marriageSummary.partner?.uid || '',
      partnerName: hidden ? 'Private' : marriageSummary.partner?.username || 'Partner',
      partnerAvatar: hidden ? '' : marriageSummary.partner?.avatarUrl || '',
      partnerHidden: hidden,
      marriage: marriageSummary,
    });
  }

  const sortedTags = [...(savedTags || [])].sort((a, b) => {
    const ptsA = getBffTagEffectiveBondPoints(a);
    const ptsB = getBffTagEffectiveBondPoints(b);
    const lvlA = a.tagLevel || computeBffBondLevel(ptsA).level;
    const lvlB = b.tagLevel || computeBffBondLevel(ptsB).level;
    if (lvlB !== lvlA) return lvlB - lvlA;
    if (ptsB !== ptsA) return ptsB - ptsA;
    const timeA = new Date(a.updatedAt || a.wonAt || 0).getTime();
    const timeB = new Date(b.updatedAt || b.wonAt || 0).getTime();
    return timeB - timeA;
  });

  for (const tag of sortedTags) {
    const lvl = tag.tagLevel || computeBffBondLevel(getBffTagEffectiveBondPoints(tag)).level;
    const hidden = Boolean(tag.partnerHidden || tag.partnerName === 'Private');
    entries.push({
      kind: 'TAG',
      id: tag.id || `${tag.tagId}_${tag.partnerUid}`,
      tagId: tag.tagId,
      tagLabel: tag.tagLabel || getBffTagPalette(tag.tagId).label,
      level: Math.max(1, Math.min(BFF_MAX_BOND_LEVEL, lvl)),
      partnerUid: hidden ? '' : tag.partnerUid,
      partnerName: hidden ? 'Private' : tag.partnerName || 'Partner',
      partnerAvatar: hidden ? '' : tag.partnerAvatar || '',
      partnerHidden: hidden,
      tag,
    });
  }

  return entries;
}

function computeTogetherDays(dateStr?: string | null): number {
  if (!dateStr) return 1;
  const ms = new Date(dateStr).getTime();
  if (!Number.isFinite(ms)) return 1;
  return Math.max(1, Math.floor((Date.now() - ms) / 86_400_000) + 1);
}

function formatShortGiftDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** CP heart emblem using /assets/cp/heart_{1..10}.webp with glowing fallback */
function CpHeartEmblem({ level, size }: { level: number; size: number }) {
  const [failed, setFailed] = useState(false);
  const src = resolveCpHeartAsset(level).src;
  if (!failed && src) {
    return (
      <img
        src={src}
        alt={`CP Lv.${level}`}
        width={size}
        height={size}
        onError={() => setFailed(true)}
        className="object-contain select-none pointer-events-none drop-shadow-[0_3px_8px_rgba(0,0,0,0.45)]"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <Heart
      className="text-pink-100 fill-pink-300 drop-shadow-[0_0_8px_rgba(255,107,170,0.85)]"
      style={{ width: size * 0.78, height: size * 0.78 }}
    />
  );
}

/**
 * Transparent floating BFF / CP Tag display used in BOTH:
 * - Profile 4-card row (`variant="profile"`)
 * - Full BFF Page 3-column grid (`variant="grid"`)
 * Removes solid rectangular backgrounds and borders so the tag artwork floats cleanly.
 * Tags at level >= 6 receive a subtle golden halo aura & golden ring highlight.
 */
export function BffCrystalCard({
  entry,
  variant = 'profile',
  onClick,
}: {
  entry: BffDisplayEntry;
  variant?: 'profile' | 'grid';
  onClick?: () => void;
}) {
  const isCp = entry.kind === 'CP';
  const isOrnate = entry.level >= BFF_ORNATE_BORDER_MIN_LEVEL;
  const isGrid = variant === 'grid';
  const emblemSize = isGrid ? 62 : 40;
  const avatarSize = isGrid ? 38 : 26;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative bg-transparent border-0 text-center select-none transition-transform hover:scale-[1.03] active:scale-[0.96] cursor-pointer w-full flex flex-col items-center justify-between px-0.5 overflow-visible ${
        isGrid ? 'h-[154px] py-1.5' : 'h-[94px] py-0.5'
      }`}
    >
      {/* Clean unboxed level label */}
      <div className="relative z-20 inline-flex items-center gap-1 max-w-[95%] bg-transparent">
        {isCp ? (
          <Heart className="w-2.5 h-2.5 text-[#FF8EC4] fill-[#FF8EC4] shrink-0" />
        ) : isOrnate ? (
          <Crown className="w-2.5 h-2.5 text-[#FFE58F] shrink-0" />
        ) : null}
        <span
          className={`${isGrid ? 'text-[10px]' : 'text-[9px]'} font-black tracking-wide leading-none whitespace-nowrap font-mono-num tabular-nums [text-shadow:0_1px_4px_rgba(0,0,0,0.92)] ${
            isOrnate ? 'text-[#FFE58F]' : 'text-white/95'
          }`}
        >
          {isCp ? `CP Lv.${entry.level}` : `Lv.${entry.level}`}
        </span>
      </div>

      {/* Transparent Floating 3D Tag + 10-Level Visual Effects (zero rectangular/pulsing box) */}
      <div className="relative flex items-center justify-center pointer-events-none my-auto overflow-visible bg-transparent">
        {isCp ? (
          <CpHeartEmblem level={entry.level} size={emblemSize} />
        ) : (
          <BffTagVisualEffects
            level={entry.level}
            tagId={entry.tagId}
            size={isGrid ? 'md' : 'sm'}
          >
            <RelationshipTagIconSvg
              tagId={entry.tagId}
              size={emblemSize}
              variant="default"
            />
          </BffTagVisualEffects>
        )}
      </div>

      {/* Partner Avatar & Username floating cleanly beneath the artwork */}
      <div className="relative z-10 w-full flex flex-col items-center gap-0.5">
        <div
          className={`rounded-full overflow-hidden bg-[#141D2E] flex items-center justify-center shrink-0 ${
            isOrnate
              ? 'ring-2 ring-[#FFE58F] shadow-[0_0_10px_rgba(248,201,82,0.45)]'
              : 'ring-[1.5px] ring-white/90 shadow-[0_3px_8px_rgba(0,0,0,0.55)]'
          }`}
          style={{ width: avatarSize, height: avatarSize }}
        >
          {entry.partnerHidden ? (
            <Lock className="w-3.5 h-3.5 text-white/80" />
          ) : (
            <RivoAvatar
              src={entry.partnerAvatar}
              name={entry.partnerName}
              size="sm"
              className="!w-full !h-full"
            />
          )}
        </div>
        <p
          className={`w-full text-center ${
            isGrid ? 'text-[11px]' : 'text-[10px]'
          } font-bold text-white leading-tight truncate [text-shadow:0_1px_4px_rgba(0,0,0,0.92)] px-0.5`}
        >
          {entry.partnerHidden ? 'Private' : entry.partnerName}
        </p>
        {isGrid && (
          <span
            className={`text-[9.5px] font-bold tracking-wide leading-none truncate max-w-full [text-shadow:0_1px_3px_rgba(0,0,0,0.9)] ${
              isOrnate ? 'text-[#FFE58F]' : 'text-white/80'
            }`}
          >
            {isCp ? 'Soulmate CP' : entry.tagLabel}
          </span>
        )}
      </div>
    </button>
  );
}

/**
 * Transparent placeholder shown in empty slots of the Profile BFF 4-item row.
 */
export function BffFadedEmptyProfileCard({
  onClick,
  isOwnProfile,
}: {
  onClick?: () => void;
  isOwnProfile?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={isOwnProfile ? 'Open My BFF to invite a friend' : 'View BFF'}
      className="relative w-full h-[94px] bg-transparent border-0 hover:scale-[1.03] transition-transform flex flex-col items-center justify-between py-1 px-1 select-none cursor-pointer group"
    >
      <span className="text-[7.5px] font-bold tracking-wider text-white/35 uppercase">BFF</span>
      <div className="w-8 h-8 rounded-full border border-dashed border-white/20 group-hover:border-[#FF6BAA]/55 bg-white/[0.03] flex items-center justify-center transition-colors">
        <Heart className="w-3.5 h-3.5 text-white/30 group-hover:text-[#FF6BAA]/80 transition-colors" />
      </div>
      <span className="text-[9.5px] font-semibold text-white/40 group-hover:text-white/75 truncate max-w-full transition-colors">
        {isOwnProfile ? 'Invite' : 'Empty'}
      </span>
    </button>
  );
}

/** Transparent ornamental laurel crest header inside BFF Page */
function OrnamentalLaurelCrest({ subtitle }: { subtitle: string }) {
  return (
    <div className="flex flex-col items-center justify-center mb-3 select-none">
      <div className="px-3 py-1 rounded-full bg-white/[0.04] border border-[#D4A548]/45 flex items-center justify-center gap-2">
        <svg width="56" height="18" viewBox="0 0 64 20" fill="none" aria-hidden="true">
          <path d="M60 10 C48 10 38 10 24 10" stroke="#E5B95C" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M40 10 C36 3.5 27 2.5 22 6.5 C26.5 10 34 11 40 10 Z" fill="#F0C86E" stroke="#C9963B" strokeWidth="0.75" />
          <path d="M50 10 C47 15.5 39 17.5 33 14 C38 10 45 9 50 10 Z" fill="#F5D384" stroke="#C9963B" strokeWidth="0.75" />
          <path d="M22 10 C18 5.5 11 5.5 6 9.5 C10.5 12.5 17 12.5 22 10 Z" fill="#F5D384" stroke="#C9963B" strokeWidth="0.75" />
          <circle cx="3" cy="10" r="1.8" fill="#E5B95C" />
        </svg>

        <div className="w-6 h-6 rounded-full bg-gradient-to-br from-[#F7DC8C] via-[#DCAA43] to-[#B57D21] border border-[#FFF3C4] shadow-[0_2px_8px_rgba(181,125,33,0.45)] flex items-center justify-center shrink-0">
          <Heart className="w-3 h-3 text-[#FFF8E1] fill-[#FFF8E1]" />
        </div>

        <svg width="56" height="18" viewBox="0 0 64 20" fill="none" aria-hidden="true" className="-scale-x-100">
          <path d="M60 10 C48 10 38 10 24 10" stroke="#E5B95C" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M40 10 C36 3.5 27 2.5 22 6.5 C26.5 10 34 11 40 10 Z" fill="#F0C86E" stroke="#C9963B" strokeWidth="0.75" />
          <path d="M50 10 C47 15.5 39 17.5 33 14 C38 10 45 9 50 10 Z" fill="#F5D384" stroke="#C9963B" strokeWidth="0.75" />
          <path d="M22 10 C18 5.5 11 5.5 6 9.5 C10.5 12.5 17 12.5 22 10 Z" fill="#F5D384" stroke="#C9963B" strokeWidth="0.75" />
          <circle cx="3" cy="10" r="1.8" fill="#E5B95C" />
        </svg>
      </div>
      <p className="mt-2 text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#F3D185]">
        {subtitle}
      </p>
    </div>
  );
}

/** Subtle translucent gold hairline divider rendered after every row of 3 */
function OrnamentalGoldDivider() {
  return (
    <div className="flex items-center justify-center gap-2 py-2 select-none" aria-hidden="true">
      <div className="h-[1px] flex-1 bg-gradient-to-r from-transparent via-[#D4A548]/35 to-[#C89333]/50" />
      <svg width="22" height="8" viewBox="0 0 26 10" fill="none">
        <path d="M13 1 L17 5 L13 9 L9 5 Z" fill="#D4A548" opacity="0.75" />
      </svg>
      <div className="h-[1px] flex-1 bg-gradient-to-l from-transparent via-[#D4A548]/35 to-[#C89333]/50" />
    </div>
  );
}

/** Transparent Floating Invite Slot inside Own BFF Page */
function EmptyBffSlotCard({ onInvite }: { onInvite: () => void }) {
  return (
    <button
      type="button"
      onClick={onInvite}
      className="w-full h-[148px] bg-transparent border-0 flex flex-col items-center justify-center gap-2 px-1 transition-transform active:scale-[0.96] hover:scale-[1.03] cursor-pointer group"
    >
      <div className="w-12 h-12 rounded-full border border-dashed border-[#E5B95C]/45 group-hover:border-[#FF6BAA]/75 bg-white/[0.03] flex items-center justify-center text-[#E5B95C]/80 group-hover:text-[#FF8EC4] transition-colors">
        <Armchair className="w-5 h-5" />
      </div>
      <span className="px-3 py-0.5 rounded-full bg-white/[0.08] border border-white/15 group-hover:border-[#FF6BAA]/55 text-white/90 text-[10px] font-bold tracking-wide">
        Invite
      </span>
      <span className="text-[10px] font-medium text-[#91A1B5]">Empty Slot</span>
    </button>
  );
}

/**
 * Dedicated Relationship Page Modal opened when tapping ANY BFF / CP card
 * (from Profile Row OR from BFF / My BFF pages).
 * Shows:
 * - Both users with their avatar frames (<AvatarWithFrame />)
 * - 3D tag image / CP heart + level & progress bar
 * - "Together for N days"
 * - Recent gifts exchanged between them
 * - "Send Gift" button (+ View Profile / Couple Home)
 * - "Show in rooms" toggle switches (when viewer is a participant)
 */
export function BffRelationshipPageModal({
  entry,
  ownerUser,
  onClose,
  onOpenUserProfile,
  onOpenCoupleHome,
  onOpenSendGift,
  onOpenWallet,
  onVisibilityChanged,
  onBroken,
}: {
  entry: BffDisplayEntry | null;
  ownerUser: { uid: string; username: string; avatarUrl?: string; frameId?: string; vipLevel?: number };
  onClose: () => void;
  onOpenUserProfile?: (uid: string) => void;
  onOpenCoupleHome?: () => void;
  onOpenSendGift?: (opts: {
    recipientUid: string;
    recipientName: string;
    recipientAvatar?: string;
    initialTab?: 'Gift' | 'Tags';
    initialTagId?: string | null;
  }) => void;
  onOpenWallet?: () => void;
  onVisibilityChanged?: () => void;
  onBroken?: () => void;
}) {
  const { rivoUser, wallet, refreshAccount } = useAuth();
  const [pairData, setPairData] = useState<BffPairDetailResponse | null>(null);
  const [loadingPair, setLoadingPair] = useState(false);
  const [savingSwitch, setSavingSwitch] = useState<'TAG' | 'CP' | null>(null);
  const [localShowTags, setLocalShowTags] = useState<boolean>(rivoUser?.showTagsInRooms !== false);
  const [localShowCp, setLocalShowCp] = useState<boolean>(rivoUser?.showCpInRooms !== false);
  const [breakFeedback, setBreakFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [breakConfirmMode, setBreakConfirmMode] = useState<'FREE' | 'FORCE' | null>(null);
  const [breakBusy, setBreakBusy] = useState(false);

  const loadPair = useCallback(async () => {
    if (!entry || entry.partnerHidden || !entry.partnerUid) return;
    setLoadingPair(true);
    try {
      const res = await apiRequest<BffPairDetailResponse>(
        `/api/bff/pair/${encodeURIComponent(ownerUser.uid)}/${encodeURIComponent(entry.partnerUid)}`
      );
      setPairData(res);
      if (res.roomVisibility) {
        setLocalShowTags(res.roomVisibility.showTagsInRooms);
        setLocalShowCp(res.roomVisibility.showCpInRooms);
      }
    } catch {
      setPairData(null);
    } finally {
      setLoadingPair(false);
    }
  }, [entry, ownerUser.uid]);

  useEffect(() => {
    if (!entry) return;
    setLocalShowTags(rivoUser?.showTagsInRooms !== false);
    setLocalShowCp(rivoUser?.showCpInRooms !== false);
    setBreakFeedback(null);
    setBreakConfirmMode(null);
    setPairData(null);

    if (entry.partnerHidden || !entry.partnerUid) {
      return;
    }

    void loadPair();
  }, [entry, rivoUser?.showTagsInRooms, rivoUser?.showCpInRooms, loadPair]);

  if (!entry) return null;

  const isCp = entry.kind === 'CP';
  const palette = isCp ? BFF_CP_PALETTE : getBffTagPalette(entry.tagId);
  const isOrnate = entry.level >= BFF_ORNATE_BORDER_MIN_LEVEL;
  const togetherDays = computeTogetherDays(
    isCp ? entry.marriage.marriedAt : entry.tag.wonAt || entry.tag.updatedAt
  );

  const ownerDisplay = pairData?.owner || {
    uid: ownerUser.uid,
    username: ownerUser.username,
    avatarUrl: ownerUser.avatarUrl || '',
    frameId: ownerUser.frameId || 'default',
    vipLevel: ownerUser.vipLevel || 0,
  };

  const partnerHidden = Boolean(entry.partnerHidden || pairData?.partner?.partnerHidden);
  const partnerDisplay = partnerHidden
    ? {
        uid: '',
        username: 'Private',
        avatarUrl: '',
        frameId: 'default',
        vipLevel: 0,
      }
    : pairData?.partner || {
        uid: entry.partnerUid,
        username: entry.partnerName,
        avatarUrl: entry.partnerAvatar,
        frameId: 'default',
        vipLevel: 0,
      };

  const isParticipant = Boolean(
    pairData?.isParticipant ??
      (rivoUser && (rivoUser.uid === ownerUser.uid || (!partnerHidden && rivoUser.uid === entry.partnerUid)))
  );

  const handleToggleRoomSwitch = async (kind: 'TAG' | 'CP') => {
    if (savingSwitch) return;
    setSavingSwitch(kind);
    const nextVal = kind === 'TAG' ? !localShowTags : !localShowCp;
    if (kind === 'TAG') setLocalShowTags(nextVal);
    else setLocalShowCp(nextVal);

    try {
      await apiRequest('/api/profile', {
        method: 'PATCH',
        body: kind === 'TAG' ? { showTagsInRooms: nextVal } : { showCpInRooms: nextVal },
      });
      await refreshAccount();
      onVisibilityChanged?.();
    } catch {
      // Revert on failure
      if (kind === 'TAG') setLocalShowTags(!nextVal);
      else setLocalShowCp(!nextVal);
    } finally {
      setSavingSwitch(null);
    }
  };

  const fallbackBondPts = !isCp ? getBffTagEffectiveBondPoints(entry.tag) : 0;
  const tagProgress = !isCp
    ? pairData?.bondSummary || {
        ...computeBffBondLevel(fallbackBondPts),
        giftBondPoints: Number(entry.tag.giftBondPoints ?? fallbackBondPts),
        guardBondPoints: Number(entry.tag.guardBondPoints ?? 0),
        giftCoinsTotal: Number(entry.tag.giftCoinsTotal ?? entry.tag.winningBid ?? 0),
        giftCoinRemainder: Number(entry.tag.giftCoinRemainder ?? 0),
        coinsToNextGiftPoint:
          BFF_COINS_PER_BOND_POINT -
          (Number(entry.tag.giftCoinRemainder ?? 0) % BFF_COINS_PER_BOND_POINT),
        guardPointsToday: Number(entry.tag.guardPointsToday ?? 0),
        guardDailyCapPoints: BFF_GUARD_DAILY_CAP_POINTS,
        effectTier: getBffLevelEffectSpec(entry.level),
        activityHistory: [] as BffBondActivityRecord[],
      }
    : null;
  const effectiveTagLevel = tagProgress ? tagProgress.level : entry.level;
  const effectiveTierSpec = !isCp ? getBffLevelEffectSpec(effectiveTagLevel) : null;

  const giftRecipient =
    rivoUser?.uid === ownerDisplay.uid && !partnerHidden && partnerDisplay.uid
      ? {
          uid: partnerDisplay.uid,
          username: partnerDisplay.username,
          avatarUrl: partnerDisplay.avatarUrl,
        }
      : {
          uid: ownerDisplay.uid,
          username: ownerDisplay.username,
          avatarUrl: ownerDisplay.avatarUrl,
        };

  const partnerOtherUid =
    rivoUser?.uid === ownerDisplay.uid ? partnerDisplay.uid : ownerDisplay.uid;
  const pendingBreakRequest = pairData?.pendingBreakRequest || null;
  const walletCoins = Math.max(0, Number(wallet?.balance ?? 0));
  const hasForceBreakCoins = walletCoins >= BFF_FORCE_BREAK_COST;

  const handleRequestFreeBreak = async () => {
    if (breakBusy || !partnerOtherUid || isCp) return;
    setBreakBusy(true);
    setBreakFeedback(null);
    try {
      await apiRequest('/api/bff/break/request', {
        method: 'POST',
        body: { partnerUid: partnerOtherUid, tagId: entry.tagId },
      });
      setBreakConfirmMode(null);
      setBreakFeedback({
        kind: 'ok',
        text: 'Break request sent. Your BFF tag stays active until your partner approves.',
      });
      await loadPair();
    } catch (err: any) {
      setBreakFeedback({
        kind: 'err',
        text: err?.message || 'Unable to send break request.',
      });
    } finally {
      setBreakBusy(false);
    }
  };

  const handleRespondPendingBreak = async (
    requestId: string,
    decision: 'APPROVE' | 'REJECT'
  ) => {
    if (breakBusy) return;
    setBreakBusy(true);
    setBreakFeedback(null);
    try {
      await apiRequest(`/api/bff/break/requests/${encodeURIComponent(requestId)}/respond`, {
        method: 'POST',
        body: { decision },
      });
      await refreshAccount();
      if (decision === 'APPROVE') {
        onBroken?.();
        onClose();
      } else {
        setBreakFeedback({
          kind: 'ok',
          text: 'Break request declined. Your BFF tag remains active.',
        });
        await loadPair();
      }
    } catch (err: any) {
      setBreakFeedback({
        kind: 'err',
        text: err?.message || 'Unable to respond to break request.',
      });
    } finally {
      setBreakBusy(false);
    }
  };

  const handleForceBreak = async () => {
    if (breakBusy || !partnerOtherUid || isCp) return;
    setBreakBusy(true);
    setBreakFeedback(null);
    try {
      const idempotencyKey = createIdempotencyKey('bff_force_break');
      await apiRequest('/api/bff/break/force', {
        method: 'POST',
        idempotencyKey,
        body: {
          partnerUid: partnerOtherUid,
          tagId: entry.tagId,
          idempotencyKey,
        },
      });
      setBreakConfirmMode(null);
      await refreshAccount();
      onBroken?.();
      onClose();
    } catch (err: any) {
      setBreakFeedback({
        kind: 'err',
        text: err?.message || 'Unable to force break BFF tag.',
      });
    } finally {
      setBreakBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[108] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90vh] rounded-t-[28px] sm:rounded-[28px] bg-[#0E1626] border border-[#24364A] flex flex-col overflow-hidden shadow-2xl text-white"
      >
        {/* Header */}
        <div className="shrink-0 px-5 py-4 border-b border-[#24364A] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Heart className="w-4 h-4 text-[#FF6BAA] fill-[#FF6BAA] shrink-0" />
            <h3 className="text-base font-display font-bold truncate">
              {isCp ? 'Couple Relationship' : `${entry.tagLabel} Relationship`}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close relationship page"
            className="w-8 h-8 rounded-full bg-[#152133] hover:bg-[#1D2D46] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Transparent Floating Bond Hero Showcase */}
          <div className="relative py-2 px-1 overflow-visible">
            <div className="relative z-10 flex items-center justify-between gap-2 overflow-visible">
              {/* Owner Avatar WITH Frame */}
              <div className="flex flex-col items-center gap-1.5 w-[100px] min-w-0">
                <AvatarWithFrame
                  avatar={ownerDisplay.avatarUrl}
                  name={ownerDisplay.username}
                  frameId={ownerDisplay.frameId}
                  vipLevel={ownerDisplay.vipLevel}
                  size={60}
                />
                <p className="text-xs font-bold text-white truncate w-full text-center [text-shadow:0_1px_4px_rgba(0,0,0,0.85)]">
                  {ownerDisplay.username}
                </p>
              </div>

              {/* Center Transparent Floating 3D Tag + 10-Level Effect */}
              <div className="flex flex-col items-center gap-1.5 shrink-0 overflow-visible">
                {isCp ? (
                  <div style={{ filter: 'drop-shadow(0 8px 16px rgba(0,0,0,0.55))' }}>
                    <CpHeartEmblem level={entry.level} size={66} />
                  </div>
                ) : (
                  <BffTagVisualEffects
                    level={effectiveTagLevel}
                    tagId={entry.tagId}
                    size="lg"
                  >
                    <RelationshipTagIconSvg tagId={entry.tagId} size={68} variant="default" />
                  </BffTagVisualEffects>
                )}
                <p
                  className={`text-[11px] font-black tracking-wide font-mono-num tabular-nums ${
                    isOrnate || effectiveTagLevel >= BFF_ORNATE_BORDER_MIN_LEVEL
                      ? 'text-[#FFE58F]'
                      : 'text-white'
                  }`}
                >
                  {isCp
                    ? `CP Lv.${entry.level}`
                    : `${entry.tagLabel} · Lv.${effectiveTagLevel}/${BFF_MAX_BOND_LEVEL}`}
                </p>
                {effectiveTierSpec && (
                  <p className="text-[10px] font-medium text-[#C7D0DA] text-center">
                    {effectiveTierSpec.title}
                  </p>
                )}
              </div>

              {/* Partner Avatar WITH Frame (or Private Lock) */}
              <div className="flex flex-col items-center gap-1.5 w-[100px] min-w-0">
                {partnerHidden ? (
                  <div className="w-[60px] h-[60px] rounded-full bg-black/30 border-2 border-white/30 flex items-center justify-center my-2">
                    <Lock className="w-5 h-5 text-white/80" />
                  </div>
                ) : (
                  <AvatarWithFrame
                    avatar={partnerDisplay.avatarUrl}
                    name={partnerDisplay.username}
                    frameId={partnerDisplay.frameId}
                    vipLevel={partnerDisplay.vipLevel}
                    size={60}
                  />
                )}
                <p className="text-xs font-bold text-white truncate w-full text-center [text-shadow:0_1px_4px_rgba(0,0,0,0.85)]">
                  {partnerHidden ? 'Private' : partnerDisplay.username}
                </p>
              </div>
            </div>

            {/* Together for N days strip */}
            <div className="relative z-10 mt-3 pt-2.5 border-t border-white/10 flex items-center justify-center gap-1.5 text-xs font-bold text-white/95">
              <CalendarHeart className="w-4 h-4 text-[#FFE89C]" />
              <span>Together for {togetherDays.toLocaleString('en-IN')} {togetherDays === 1 ? 'day' : 'days'}</span>
            </div>
          </div>

          {/* 10-Level Bond & Guard Progress */}
          <div className="rounded-2xl bg-[#080D18] border border-[#24364A] p-3.5 space-y-2.5">
            {isCp ? (
              <>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#91A1B5]">CP Love Level</span>
                  <span className="font-mono-num font-bold text-[#FF8EC4]">
                    LV {entry.level}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#152133] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#FF6BAA] to-[#F43F5E]"
                    style={{ width: `${Math.min(100, Math.max(10, entry.level * 10))}%` }}
                  />
                </div>
                <p className="text-[11px] text-[#91A1B5]">
                  {entry.marriage.ring?.name ? `${entry.marriage.ring.name} · ` : ''}
                  {Number(entry.marriage.lovePoints || 0).toLocaleString('en-IN')} Love Points
                </p>
              </>
            ) : tagProgress ? (
              <>
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="text-[#91A1B5]">Shared BFF Bond</span>
                  <span className="font-mono-num tabular-nums font-bold text-white">
                    {tagProgress.nextLevelPoints === null
                      ? `MAX Lv.${BFF_MAX_BOND_LEVEL} · ${tagProgress.bondPoints.toLocaleString('en-IN')} pts`
                      : `Lv.${tagProgress.level} → Lv.${tagProgress.level + 1} · ${tagProgress.bondPoints.toLocaleString('en-IN')} / ${tagProgress.nextLevelPoints.toLocaleString('en-IN')} pts`}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#152133] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      tagProgress.level >= BFF_ORNATE_BORDER_MIN_LEVEL
                        ? 'bg-gradient-to-r from-[#F5C451] to-[#F59E0B]'
                        : 'bg-gradient-to-r from-[#FF6BAA] to-[#9B6BFF]'
                    }`}
                    style={{ width: `${Math.max(4, tagProgress.progressPct)}%` }}
                  />
                </div>
                <p className="text-[11px] text-[#91A1B5] font-mono-num tabular-nums">
                  {tagProgress.nextLevelPoints === null
                    ? 'Exclusive Legendary Level 10 bond unlocked!'
                    : `${tagProgress.pointsToNextLevel.toLocaleString('en-IN')} more bond pts to reach Lv.${tagProgress.level + 1}`}
                </p>

                <div className="pt-2 border-t border-white/10 grid grid-cols-2 gap-2.5 text-[11px]">
                  <div>
                    <p className="text-[#91A1B5]">Gifts ({BFF_COINS_PER_BOND_POINT} coins = 1 pt)</p>
                    <p className="font-mono-num tabular-nums font-bold text-white">
                      {tagProgress.giftBondPoints.toLocaleString('en-IN')} pts
                    </p>
                    <p className="text-[10px] text-[#91A1B5] font-mono-num tabular-nums">
                      {tagProgress.coinsToNextGiftPoint} coins to next pt
                    </p>
                  </div>
                  <div>
                    <p className="text-[#91A1B5]">
                      Guard ({BFF_GUARD_POINTS_PER_INTERVAL} pts / {BFF_GUARD_INTERVAL_MINUTES}m)
                    </p>
                    <p className="font-mono-num tabular-nums font-bold text-white">
                      {tagProgress.guardBondPoints.toLocaleString('en-IN')} pts
                    </p>
                    <p className="text-[10px] text-[#FFE58F] font-mono-num tabular-nums">
                      Today: {tagProgress.guardPointsToday}/{tagProgress.guardDailyCapPoints} pts
                    </p>
                  </div>
                </div>

                {effectiveTierSpec && (
                  <p className="pt-1.5 border-t border-white/10 text-[11px] text-[#C7D0DA]">
                    <span className="font-semibold text-[#FFE58F]">
                      Lv.{effectiveTagLevel} Effect: {effectiveTierSpec.title}
                    </span>
                    {' · '}
                    <span>{effectiveTierSpec.description}</span>
                  </p>
                )}

                {tagProgress.activityHistory && tagProgress.activityHistory.length > 0 && (
                  <div className="pt-2 border-t border-white/10 space-y-1">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#91A1B5]">
                      Recent Bond Activity
                    </p>
                    <div className="space-y-1 max-h-[104px] overflow-y-auto pr-0.5">
                      {tagProgress.activityHistory.slice(0, 6).map((act) => (
                        <div
                          key={act.id}
                          className="flex items-center justify-between gap-2 text-[10.5px]"
                        >
                          <span className="text-[#C7D0DA] truncate">{act.description}</span>
                          <span
                            className={`font-mono-num tabular-nums font-bold shrink-0 ${
                              act.pointsDelta < 0 ? 'text-rose-300' : 'text-emerald-300'
                            }`}
                          >
                            {act.pointsDelta > 0 ? `+${act.pointsDelta}` : act.pointsDelta} pts
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>

          {/* Show in Rooms Switches (only for participants in this bond) */}
          {isParticipant && (
            <div className="rounded-2xl bg-[#080D18] border border-[#24364A] p-3.5 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <Radio className="w-3.5 h-3.5 text-[#38B6FF]" />
                <span>Show in rooms</span>
              </div>

              {isCp ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white">Show CP heart link in rooms</p>
                    <p className="text-[11px] text-[#91A1B5]">
                      Display your glowing CP heart between adjacent voice seats
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={localShowCp}
                    disabled={savingSwitch !== null}
                    onClick={() => void handleToggleRoomSwitch('CP')}
                    className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                      localShowCp ? 'bg-gradient-to-r from-[#FF6BAA] to-[#9B6BFF]' : 'bg-[#1D2B40]'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        localShowCp ? 'left-[22px]' : 'left-0.5'
                      }`}
                    />
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white">Show BFF tag link in rooms</p>
                    <p className="text-[11px] text-[#91A1B5]">
                      Display your BFF tag link when seated beside each other
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={localShowTags}
                    disabled={savingSwitch !== null}
                    onClick={() => void handleToggleRoomSwitch('TAG')}
                    className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                      localShowTags ? 'bg-gradient-to-r from-[#FF6BAA] to-[#9B6BFF]' : 'bg-[#1D2B40]'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        localShowTags ? 'left-[22px]' : 'left-0.5'
                      }`}
                    />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Recent Gifts Between Them */}
          <div className="rounded-2xl bg-[#080D18] border border-[#24364A] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-white flex items-center gap-1.5">
                <Gift className="w-3.5 h-3.5 text-[#FF6BAA]" />
                <span>Recent Gifts Between Them</span>
              </span>
              {pairData?.recentGifts && pairData.recentGifts.length > 0 && (
                <span className="text-[11px] font-mono-num text-[#91A1B5]">
                  {pairData.recentGifts.length} recent
                </span>
              )}
            </div>

            {partnerHidden ? (
              <p className="text-xs text-[#91A1B5] py-2">
                Gift history is hidden because this partner has enabled relationship privacy.
              </p>
            ) : loadingPair ? (
              <p className="text-xs text-[#91A1B5] py-2">Loading recent gifts...</p>
            ) : !pairData || pairData.recentGifts.length === 0 ? (
              <p className="text-xs text-[#91A1B5] py-2">
                No gifts exchanged yet. Send a gift to grow this bond together!
              </p>
            ) : (
              <div className="space-y-1.5 max-h-[168px] overflow-y-auto pr-0.5">
                {pairData.recentGifts.map((g) => (
                  <div
                    key={g.id}
                    className="rounded-xl bg-[#111A28] border border-[#24364A]/75 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">
                        {g.giftName} <span className="text-[#FF8EC4]">×{g.quantity}</span>
                      </p>
                      <p className="text-[10px] text-[#91A1B5] truncate">
                        {g.senderName} → {g.receiverName}
                        {g.createdAt ? ` · ${formatShortGiftDate(g.createdAt)}` : ''}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono-num font-bold text-[#F5C542] shrink-0">
                      <CoinIcon size="xs" />
                      <span>{Number(g.totalCoins || 0).toLocaleString('en-IN')}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* BFF Tag Break Section (Participants only, non-CP) */}
          {!isCp && isParticipant && !partnerHidden && partnerOtherUid && (
            <div className="rounded-2xl bg-[#080D18] border border-[#24364A] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                  <span>Break BFF Tag</span>
                </span>
                <span className="text-[10px] font-semibold text-[#91A1B5]">
                  Free (Approval) or {BFF_FORCE_BREAK_COST} Coins
                </span>
              </div>

              {breakFeedback && (
                <div
                  className={`rounded-xl px-3 py-2 text-[11px] font-medium ${
                    breakFeedback.kind === 'ok'
                      ? 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-200'
                      : 'bg-rose-500/15 border border-rose-500/35 text-rose-200'
                  }`}
                >
                  {breakFeedback.text}
                </div>
              )}

              {pendingBreakRequest ? (
                <div className="rounded-xl bg-[#111A28] border border-amber-400/35 p-3 space-y-2.5">
                  {rivoUser?.uid === pendingBreakRequest.partnerUid ? (
                    <>
                      <p className="text-xs text-white font-semibold">
                        {pendingBreakRequest.requesterName} requested a Free Break for your{' '}
                        <span className="text-[#FF8EC4]">{entry.tagLabel}</span> tag.
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={breakBusy}
                          onClick={() =>
                            void handleRespondPendingBreak(pendingBreakRequest.id, 'APPROVE')
                          }
                          className="min-h-[38px] rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          {breakBusy ? 'Processing...' : 'Approve Break'}
                        </button>
                        <button
                          type="button"
                          disabled={breakBusy}
                          onClick={() =>
                            void handleRespondPendingBreak(pendingBreakRequest.id, 'REJECT')
                          }
                          className="min-h-[38px] rounded-xl bg-[#152133] hover:bg-[#1E2E46] border border-[#24364A] text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                        >
                          Keep Tag
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs text-amber-200 font-semibold">
                          Free Break Pending Approval
                        </p>
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 text-[10px] font-bold">
                          Pending
                        </span>
                      </div>
                      <p className="text-[11px] text-[#91A1B5]">
                        Your tag remains active until {pendingBreakRequest.partnerName} approves, or you can end it immediately with Force Break.
                      </p>
                      <button
                        type="button"
                        disabled={breakBusy}
                        onClick={() => setBreakConfirmMode('FORCE')}
                        className="w-full min-h-[38px] rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/45 text-rose-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Force Break Now ({BFF_FORCE_BREAK_COST} Coins)</span>
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={breakBusy}
                    onClick={() => setBreakConfirmMode('FREE')}
                    className="min-h-[42px] px-3 rounded-xl bg-[#111A28] hover:bg-[#18253A] border border-[#24364A] text-white text-xs font-bold flex flex-col items-center justify-center leading-tight cursor-pointer disabled:opacity-50"
                  >
                    <span>Free Break</span>
                    <span className="text-[10px] font-medium text-[#91A1B5]">Needs Approval</span>
                  </button>
                  <button
                    type="button"
                    disabled={breakBusy}
                    onClick={() => setBreakConfirmMode('FORCE')}
                    className="min-h-[42px] px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/45 text-rose-200 text-xs font-bold flex flex-col items-center justify-center leading-tight cursor-pointer disabled:opacity-50"
                  >
                    <span className="inline-flex items-center gap-1">
                      <Trash2 className="w-3 h-3" />
                      Force Break
                    </span>
                    <span className="text-[10px] font-mono-num text-amber-300">
                      {BFF_FORCE_BREAK_COST} Coins · Instant
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="shrink-0 px-4 sm:px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+16px)] border-t border-[#24364A] bg-[#0B111D] flex items-center gap-2.5">
          {!partnerHidden && onOpenSendGift && giftRecipient.uid && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSendGift({
                  recipientUid: giftRecipient.uid,
                  recipientName: giftRecipient.username,
                  recipientAvatar: giftRecipient.avatarUrl,
                  initialTab: isCp ? 'Gift' : 'Tags',
                  initialTagId: isCp ? null : entry.tagId,
                });
              }}
              className="flex-1 min-h-[46px] rounded-full bg-gradient-to-r from-[#FF7A93] via-[#FF5B82] to-[#FF4778] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 shadow-[0_6px_20px_rgba(255,91,130,0.4)] cursor-pointer active:scale-[0.98] transition-transform"
            >
              <Gift className="w-4 h-4" />
              <span>Send Gift</span>
            </button>
          )}

          {isCp && !partnerHidden && onOpenCoupleHome && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCoupleHome();
              }}
              className="min-h-[46px] px-4 rounded-full bg-[#152133] hover:bg-[#1E2E46] border border-[#24364A] text-xs font-bold text-white cursor-pointer shrink-0"
            >
              Couple Home
            </button>
          )}

          {!partnerHidden && partnerDisplay.uid && partnerDisplay.uid !== rivoUser?.uid && onOpenUserProfile && (
            <button
              type="button"
              onClick={() => {
                const uid = partnerDisplay.uid;
                onClose();
                onOpenUserProfile(uid);
              }}
              className="min-h-[46px] px-4 rounded-full bg-[#152133] hover:bg-[#1E2E46] border border-[#24364A] text-xs font-bold text-white cursor-pointer shrink-0"
            >
              Profile
            </button>
          )}
        </div>
      </div>

      {/* Confirmation Dialog BEFORE Free Break or 500-Coin Force Break */}
      {breakConfirmMode && (
        <div
          className="fixed inset-0 z-[115] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !breakBusy && setBreakConfirmMode(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 shadow-2xl text-white"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display text-base font-bold flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-400" />
                <span>
                  {breakConfirmMode === 'FREE' ? 'Confirm Free Break' : 'Confirm Force Break'}
                </span>
              </h4>
              <button
                type="button"
                disabled={breakBusy}
                onClick={() => setBreakConfirmMode(null)}
                className="w-7 h-7 rounded-full bg-[#152133] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {breakConfirmMode === 'FREE' ? (
              <p className="text-xs text-[#C7D0DA] leading-relaxed">
                Send a free break request to{' '}
                <strong className="text-white">{partnerDisplay.username}</strong>? Your{' '}
                <strong className="text-[#FF8EC4]">{entry.kind === 'TAG' ? entry.tagLabel : 'BFF'}</strong> BFF tag stays active on both profiles until they approve.
              </p>
            ) : (
              <div className="space-y-2.5 text-xs text-[#C7D0DA]">
                <p className="leading-relaxed">
                  Immediately remove your{' '}
                  <strong className="text-[#FF8EC4]">{entry.kind === 'TAG' ? entry.tagLabel : 'BFF'}</strong> BFF tag from{' '}
                  <strong className="text-white">both profiles</strong> without waiting for approval.
                </p>
                <div className="rounded-xl bg-[#080D18] border border-[#24364A] p-3 flex items-center justify-between">
                  <span className="text-[#91A1B5]">Force Break Cost</span>
                  <span className="inline-flex items-center gap-1 font-mono-num font-bold text-[#F5C542]">
                    <CoinIcon size="xs" />
                    {BFF_FORCE_BREAK_COST.toLocaleString()} Coins
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#91A1B5]">
                  <span>Your Balance</span>
                  <span className="font-mono-num font-semibold text-white">
                    {walletCoins.toLocaleString()} Coins
                  </span>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={breakBusy}
                onClick={() => setBreakConfirmMode(null)}
                className="flex-1 min-h-[42px] rounded-xl bg-[#152133] hover:bg-[#1E2E46] border border-[#24364A] text-xs font-bold text-white cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              {breakConfirmMode === 'FREE' ? (
                <button
                  type="button"
                  disabled={breakBusy}
                  onClick={() => void handleRequestFreeBreak()}
                  className="flex-1 min-h-[42px] rounded-xl bg-gradient-to-r from-[#FF7A93] to-[#FF4A78] text-xs font-extrabold text-white cursor-pointer disabled:opacity-50"
                >
                  {breakBusy ? 'Sending...' : 'Send Break Request'}
                </button>
              ) : hasForceBreakCoins ? (
                <button
                  type="button"
                  disabled={breakBusy}
                  onClick={() => void handleForceBreak()}
                  className="flex-1 min-h-[42px] rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-extrabold text-white cursor-pointer disabled:opacity-50"
                >
                  {breakBusy ? 'Breaking...' : `Pay ${BFF_FORCE_BREAK_COST} & Break`}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setBreakConfirmMode(null);
                    onClose();
                    onOpenWallet?.();
                  }}
                  className="flex-1 min-h-[42px] rounded-xl bg-amber-400 hover:bg-amber-300 text-xs font-extrabold text-slate-950 cursor-pointer"
                >
                  Get Coins
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Full-Screen BFF Page ("VIEW ALL")
 * - Own page ("My BFF"):
 *   Back arrow, "My BFF", Requests icon (red dot if pending incoming) with Incoming + Outgoing tabs, Help (?) icon.
 *   Cream-and-gold panel with laurel ornament on top edge, 3-column crystal cards (~152px high) with ornamental dividers,
 *   empty unlocked slots (round icon + Invite pill + Empty), dashed locked slot up to 10 slots,
 *   and sticky pink-coral button "Invite a friend as BFF".
 * - Other user's page ("BFF"):
 *   Back arrow, "BFF", Help (?) icon.
 *   Cream-and-gold panel with laurel ornament on top edge, 3-column crystal cards (~152px high) with ornamental dividers,
 *   and sticky pink-coral button "Invite the other user to be your BFF" (hidden if already related).
 */
export function BffFullPageModal({
  open,
  onClose,
  isOwnProfile,
  targetUser,
  entries,
  initialUnlockedSlots: _initialUnlockedSlots,
  totalOwnedTagsCount,
  extendedDisplayUnlockedProp,
  friendOptions,
  onOpenUserProfile,
  onOpenCoupleHome,
  onOpenLevelUpGift,
  onOpenVipCenter: _onOpenVipCenter,
  onOpenWallet,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  isOwnProfile: boolean;
  targetUser: {
    uid: string;
    username: string;
    avatarUrl?: string;
    frameId?: string;
    vipLevel?: number;
  };
  entries: BffDisplayEntry[];
  initialUnlockedSlots?: number;
  totalOwnedTagsCount?: number;
  extendedDisplayUnlockedProp?: boolean;
  friendOptions: BffFriendOption[];
  onOpenUserProfile?: (uid: string) => void;
  onOpenCoupleHome?: () => void;
  onOpenLevelUpGift?: (opts: {
    recipientUid: string;
    recipientName: string;
    recipientAvatar?: string;
    initialTab?: 'Gift' | 'Tags';
    initialTagId?: string | null;
  }) => void;
  onOpenVipCenter?: () => void;
  onOpenWallet?: () => void;
  onChanged?: () => void;
}) {
  const { rivoUser, wallet, refreshAccount } = useAuth();

  // Live slot state & requests
  const [slotState, setSlotState] = useState<BffSlotState | null>(null);
  const [incomingRequests, setIncomingRequests] = useState<RelationshipTagRequestRecord[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<RelationshipTagRequestRecord[]>([]);
  const [incomingBreakRequests, setIncomingBreakRequests] = useState<BffBreakRequestRecord[]>([]);
  const [outgoingBreakRequests, setOutgoingBreakRequests] = useState<BffBreakRequestRecord[]>([]);
  const [requestsTab, setRequestsTab] = useState<'INCOMING' | 'OUTGOING'>('INCOMING');
  const [respondingReqId, setRespondingReqId] = useState<string | null>(null);
  const [respondingBreakId, setRespondingBreakId] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Sub-modals inside BFF Page
  const [showHelp, setShowHelp] = useState(false);
  const [showRequests, setShowRequests] = useState(false);
  const [showUnlockSheet, setShowUnlockSheet] = useState(false);
  const [unlockBusy, setUnlockBusy] = useState(false);

  // Invite flow: Friend Picker -> Tag Picker
  const [inviteFlowOpen, setInviteFlowOpen] = useState(false);
  const [inviteStep, setInviteStep] = useState<'FRIEND' | 'TAG'>('FRIEND');
  const [inviteTarget, setInviteTarget] = useState<BffFriendOption | null>(null);
  const [selectedTagId, setSelectedTagId] = useState<CanonicalTagId>('bestie');
  const [friendSearch, setFriendSearch] = useState('');
  const [remoteFriends, setRemoteFriends] = useState<BffFriendOption[]>([]);
  const [searchingFriends, setSearchingFriends] = useState(false);
  const [sendingInvite, setSendingInvite] = useState(false);

  // Pair Relationship Page modal
  const [selectedPair, setSelectedPair] = useState<BffDisplayEntry | null>(null);

  const showBanner = useCallback((kind: 'ok' | 'err', text: string) => {
    setBannerMsg({ kind, text });
    window.setTimeout(() => {
      setBannerMsg((cur) => (cur?.text === text ? null : cur));
    }, 3600);
  }, []);

  const loadSlotAndRequests = useCallback(async () => {
    if (!rivoUser) return;
    try {
      const [slotsRes, reqsRes, breakReqsRes] = await Promise.all([
        apiRequest<BffSlotState>('/api/bff/slots'),
        isOwnProfile
          ? apiRequest<{
              incoming: RelationshipTagRequestRecord[];
              outgoing: RelationshipTagRequestRecord[];
            }>('/api/relationship-tags/requests')
          : Promise.resolve({
              incoming: [] as RelationshipTagRequestRecord[],
              outgoing: [] as RelationshipTagRequestRecord[],
            }),
        isOwnProfile
          ? apiRequest<{
              incoming: BffBreakRequestRecord[];
              outgoing: BffBreakRequestRecord[];
            }>('/api/bff/break/requests')
          : Promise.resolve({
              incoming: [] as BffBreakRequestRecord[],
              outgoing: [] as BffBreakRequestRecord[],
            }),
      ]);
      setSlotState(slotsRes);
      setIncomingRequests(reqsRes.incoming || []);
      setOutgoingRequests(reqsRes.outgoing || []);
      setIncomingBreakRequests(breakReqsRes.incoming || []);
      setOutgoingBreakRequests(breakReqsRes.outgoing || []);
    } catch {
      // Keep fallback local count if network momentarily unavailable
    }
  }, [rivoUser, isOwnProfile]);

  useEffect(() => {
    if (!open) return;
    void loadSlotAndRequests();
  }, [open, loadSlotAndRequests]);

  useEffect(() => {
    if (!open) return;
    const unsub = rivoSocket.subscribe((msg) => {
      if (
        msg.type === 'relationship_tag:requested' ||
        msg.type === 'relationship_tag:responded' ||
        msg.type === 'bff_break:requested' ||
        msg.type === 'bff_break:responded' ||
        msg.type === 'bff:broken'
      ) {
        void loadSlotAndRequests();
        onChanged?.();
      }
    });
    return unsub;
  }, [open, loadSlotAndRequests, onChanged]);

  // Live search users by username / RIVO ID in Friend Picker
  useEffect(() => {
    if (!inviteFlowOpen || inviteStep !== 'FRIEND') return;
    const q = friendSearch.trim();
    if (q.length < 2) {
      setRemoteFriends([]);
      return;
    }
    let cancelled = false;
    setSearchingFriends(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiRequest<{ users?: any[] }>(
          `/api/users/search?q=${encodeURIComponent(q)}`
        );
        if (cancelled) return;
        const list = (res.users || [])
          .filter((u) => u && u.uid && u.uid !== rivoUser?.uid)
          .map((u) => ({
            uid: u.uid,
            username: u.username,
            avatarUrl: u.avatarUrl || '',
            rivoId: u.rivoId,
            frameId: u.frameId,
            vipLevel: u.vipLevel,
          }));
        setRemoteFriends(list);
      } catch {
        if (!cancelled) setRemoteFriends([]);
      } finally {
        if (!cancelled) setSearchingFriends(false);
      }
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [inviteFlowOpen, inviteStep, friendSearch, rivoUser?.uid]);

  const combinedFriends = useMemo(() => {
    const map = new Map<string, BffFriendOption>();
    for (const f of [...friendOptions, ...remoteFriends]) {
      if (!f.uid || f.uid === rivoUser?.uid) continue;
      if (!map.has(f.uid)) map.set(f.uid, f);
    }
    const q = friendSearch.trim().toLowerCase();
    const arr = Array.from(map.values());
    if (!q) return arr;
    return arr.filter(
      (f) =>
        f.username.toLowerCase().includes(q) ||
        (f.rivoId && f.rivoId.toLowerCase().includes(q))
    );
  }, [friendOptions, remoteFriends, friendSearch, rivoUser?.uid]);

  if (!open) return null;

  const tagEntriesCount = entries.filter((e) => e.kind === 'TAG').length;
  const effectiveExtendedUnlocked = isOwnProfile
    ? Boolean(slotState?.extendedDisplayUnlocked ?? extendedDisplayUnlockedProp ?? rivoUser?.bffExtendedDisplayUnlocked)
    : Boolean(extendedDisplayUnlockedProp);
  const effectiveOwnedCount = isOwnProfile
    ? Math.max(tagEntriesCount, Number(slotState?.totalOwnedTags ?? totalOwnedTagsCount ?? tagEntriesCount))
    : Math.max(tagEntriesCount, Number(totalOwnedTagsCount ?? tagEntriesCount));
  const displaySummary = getBffDisplaySlotSummary(effectiveOwnedCount, effectiveExtendedUnlocked);

  // Show up to 3 subtle Invite slots on own page when under 50 slots so grid stays clean
  const freeDisplayRemaining = Math.max(0, BFF_FREE_DISPLAY_SLOTS - entries.filter((e) => e.kind === 'TAG').length);
  const emptySlotsCount = isOwnProfile
    ? freeDisplayRemaining > 0
      ? Math.min(freeDisplayRemaining, (3 - (entries.length % 3)) % 3 || 3)
      : 0
    : 0;

  type GridCell =
    | { kind: 'ENTRY'; key: string; entry: BffDisplayEntry }
    | { kind: 'EMPTY'; key: string };

  const gridCells: GridCell[] = [
    ...entries.map((entry) => ({ kind: 'ENTRY' as const, key: entry.id, entry })),
    ...Array.from({ length: emptySlotsCount }, (_, idx) => ({
      kind: 'EMPTY' as const,
      key: `empty_slot_${idx}`,
    })),
  ];

  const rowsOfThree: GridCell[][] = [];
  for (let i = 0; i < gridCells.length; i += 3) {
    rowsOfThree.push(gridCells.slice(i, i + 3));
  }

  // Does the viewer already have a BFF tag with targetUser?
  const viewerAlreadyRelatedToTarget = Boolean(
    !isOwnProfile &&
      rivoUser &&
      (entries.some((e) => e.kind === 'TAG' && e.partnerUid === rivoUser.uid) ||
        (rivoUser.savedRelationshipTags || []).some((t) => t.partnerUid === targetUser.uid))
  );

  // Unlimited collection: inviting friends is NEVER blocked by display slots
  const handleOpenOwnInviteFlow = () => {
    setInviteTarget(null);
    setFriendSearch('');
    setSelectedTagId('bestie');
    setInviteStep('FRIEND');
    setInviteFlowOpen(true);
  };

  const handleOtherUserStickyInvite = () => {
    setInviteTarget({
      uid: targetUser.uid,
      username: targetUser.username,
      avatarUrl: targetUser.avatarUrl,
    });
    setSelectedTagId('bestie');
    setInviteStep('TAG');
    setInviteFlowOpen(true);
  };

  const handleSendInvite = async () => {
    if (!inviteTarget || sendingInvite) return;
    setSendingInvite(true);
    try {
      await apiRequest('/api/relationship-tags/invite', {
        method: 'POST',
        body: {
          receiverUid: inviteTarget.uid,
          tagId: selectedTagId,
        },
      });
      setInviteFlowOpen(false);
      showBanner('ok', `BFF invitation sent to ${inviteTarget.username}!`);
      await loadSlotAndRequests();
      onChanged?.();
    } catch (err: any) {
      showBanner('err', err?.message || 'Unable to send BFF invitation.');
    } finally {
      setSendingInvite(false);
    }
  };

  const handleRespondRequest = async (reqId: string, decision: 'ACCEPT' | 'REJECT') => {
    if (respondingReqId) return;
    setRespondingReqId(reqId);
    try {
      await apiRequest(`/api/relationship-tags/requests/${encodeURIComponent(reqId)}/respond`, {
        method: 'POST',
        body: { decision },
      });
      showBanner(
        'ok',
        decision === 'ACCEPT' ? 'BFF invitation accepted! Bond created at Lv1.' : 'Invitation declined.'
      );
      await Promise.all([loadSlotAndRequests(), refreshAccount()]);
      onChanged?.();
    } catch (err: any) {
      showBanner('err', err?.message || 'Unable to respond to invitation.');
    } finally {
      setRespondingReqId(null);
    }
  };

  const handleRespondBreakRequest = async (reqId: string, decision: 'APPROVE' | 'REJECT') => {
    if (respondingBreakId) return;
    setRespondingBreakId(reqId);
    try {
      await apiRequest(`/api/bff/break/requests/${encodeURIComponent(reqId)}/respond`, {
        method: 'POST',
        body: { decision },
      });
      showBanner(
        'ok',
        decision === 'APPROVE'
          ? 'Break request approved. The BFF tag has been removed from both profiles.'
          : 'Break request declined. Your BFF tag stays active.'
      );
      await Promise.all([loadSlotAndRequests(), refreshAccount()]);
      onChanged?.();
    } catch (err: any) {
      showBanner('err', err?.message || 'Unable to respond to break request.');
    } finally {
      setRespondingBreakId(null);
    }
  };

  const handleUnlockExtendedDisplay = async () => {
    if (unlockBusy) return;
    setUnlockBusy(true);
    try {
      const idempotencyKey = createIdempotencyKey('bff_extended_display');
      const res = await apiRequest<{ duplicate?: boolean; state: BffSlotState }>(
        '/api/bff/slots/unlock',
        {
          method: 'POST',
          idempotencyKey,
          body: { method: 'COINS', idempotencyKey },
        }
      );
      setSlotState(res.state);
      setShowUnlockSheet(false);
      showBanner('ok', 'Extended BFF Profile Display unlocked! All your BFF tags are now visible.');
      await refreshAccount();
      onChanged?.();
    } catch (err: any) {
      showBanner('err', err?.message || 'Unable to unlock Extended BFF Display.');
    } finally {
      setUnlockBusy(false);
    }
  };

  const totalIncomingPending = incomingRequests.length + incomingBreakRequests.length;
  const totalOutgoingCount = outgoingRequests.length + outgoingBreakRequests.length;
  const walletBalance = Math.max(0, Number(slotState?.walletBalance ?? wallet?.balance ?? 0));
  const canUnlockExtendedWithCoins = walletBalance >= BFF_EXTENDED_DISPLAY_COST;
  const showStickyButton = isOwnProfile || !viewerAlreadyRelatedToTarget;

  return (
    <div className="fixed inset-0 z-[95] bg-[#070A10]/95 backdrop-blur-md text-white flex flex-col overflow-hidden">
      {/* TOP BAR */}
      <header className="shrink-0 h-14 px-3 sm:px-4 bg-[#0B111D]/90 border-b border-[#24364A] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="w-10 h-10 rounded-full bg-[#111A28] hover:bg-[#17253B] border border-[#24364A] flex items-center justify-center text-[#C7D0DA] hover:text-white cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-white truncate flex items-center gap-1.5">
              <span>{isOwnProfile ? 'My BFF' : 'BFF'}</span>
              <Heart className="w-4 h-4 text-[#FF6BAA] fill-[#FF6BAA] shrink-0" />
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isOwnProfile && (
            <button
              type="button"
              onClick={() => {
                setRequestsTab(totalIncomingPending > 0 ? 'INCOMING' : 'OUTGOING');
                setShowRequests(true);
              }}
              aria-label="BFF Requests"
              className="relative w-10 h-10 rounded-full bg-[#111A28] hover:bg-[#17253B] border border-[#24364A] flex items-center justify-center text-[#C7D0DA] hover:text-white cursor-pointer"
            >
              <Inbox className="w-[18px] h-[18px]" />
              {totalIncomingPending > 0 && (
                <span
                  aria-label={`${totalIncomingPending} pending requests`}
                  className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-[#111A28]"
                />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowHelp(true)}
            aria-label="BFF Help"
            className="w-10 h-10 rounded-full bg-[#111A28] hover:bg-[#17253B] border border-[#24364A] flex items-center justify-center text-[#C7D0DA] hover:text-white cursor-pointer"
          >
            <HelpCircle className="w-[18px] h-[18px]" />
          </button>
        </div>
      </header>

      {/* Banner Notification */}
      {bannerMsg && (
        <div
          className={`mx-4 mt-3 px-4 py-2.5 rounded-xl border text-xs font-semibold text-center shrink-0 ${
            bannerMsg.kind === 'ok'
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
          }`}
        >
          {bannerMsg.text}
        </div>
      )}

      {/* MAIN SCROLLABLE CONTENT (Transparent Floating BFF Showcase) */}
      <div
        className={`flex-1 overflow-y-auto px-3.5 sm:px-5 pt-5 ${
          showStickyButton ? 'pb-[calc(env(safe-area-inset-bottom)+104px)]' : 'pb-10'
        }`}
      >
        <div className="max-w-lg mx-auto space-y-4">
          {/* Free Display Slots Summary + Extended Display Banner */}
          {isOwnProfile && (
            <div className="rounded-2xl bg-white/[0.04] border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-white flex items-center gap-1.5">
                  <span>
                    Profile Display:{' '}
                    {displaySummary.extendedDisplayUnlocked
                      ? `${displaySummary.visibleTagsCount} Shown (Extended)`
                      : `${Math.min(displaySummary.totalOwnedTags, BFF_FREE_DISPLAY_SLOTS)} / ${BFF_FREE_DISPLAY_SLOTS} Free Slots`}
                  </span>
                </p>
                <p className="text-[11px] text-[#91A1B5]">
                  {displaySummary.hiddenTagsCount > 0
                    ? `${displaySummary.hiddenTagsCount} additional tag${displaySummary.hiddenTagsCount === 1 ? ' is' : 's are'} saved safely beyond 50 free slots`
                    : `${displaySummary.totalOwnedTags} collected · Unlimited collection enabled`}
                </p>
              </div>
              {!displaySummary.extendedDisplayUnlocked && (
                <button
                  type="button"
                  onClick={() => setShowUnlockSheet(true)}
                  className="px-3 py-1.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/45 text-[#FFE58F] text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Unlock className="w-3 h-3" />
                  <span>{displaySummary.hiddenTagsCount > 0 ? 'Show All' : '50+ Unlock'}</span>
                </button>
              )}
            </div>
          )}

          {/* Transparent Floating Grid */}
          <div className="px-1 pt-1 pb-4">
            <OrnamentalLaurelCrest
              subtitle={
                isOwnProfile
                  ? `${effectiveOwnedCount} COLLECTED · ${
                      displaySummary.extendedDisplayUnlocked
                        ? 'UNLIMITED DISPLAY'
                        : `${BFF_FREE_DISPLAY_SLOTS} FREE DISPLAY`
                    }`
                  : `${targetUser.username}'s BFF Circle (${effectiveOwnedCount})`
              }
            />

            {rowsOfThree.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <Heart className="w-8 h-8 text-[#FF6BAA]/55 mx-auto" />
                <p className="text-sm font-bold text-white">
                  {isOwnProfile ? 'No BFF bonds yet' : 'No public BFF bonds yet'}
                </p>
                <p className="text-xs text-[#91A1B5] max-w-[240px] mx-auto">
                  {isOwnProfile
                    ? `Invite your favorite RIVO friends to build Lv1–Lv${BFF_MAX_BOND_LEVEL} BFF bonds.`
                    : `Be the first to invite ${targetUser.username} to be your BFF!`}
                </p>
              </div>
            ) : (
              <div>
                {rowsOfThree.map((row, rowIdx) => (
                  <React.Fragment key={`row_${rowIdx}`}>
                    <div className="grid grid-cols-3 gap-2.5">
                      {row.map((cell) =>
                        cell.kind === 'ENTRY' ? (
                          <BffCrystalCard
                            key={cell.key}
                            entry={cell.entry}
                            variant="grid"
                            onClick={() => setSelectedPair(cell.entry)}
                          />
                        ) : (
                          <EmptyBffSlotCard
                            key={cell.key}
                            onInvite={handleOpenOwnInviteFlow}
                          />
                        )
                      )}
                    </div>
                    <OrnamentalGoldDivider />
                  </React.Fragment>
                ))}
              </div>
            )}

            {/* Extended Display Prompt when > 50 tags are hidden */}
            {isOwnProfile &&
              !displaySummary.extendedDisplayUnlocked &&
              displaySummary.hiddenTagsCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowUnlockSheet(true)}
                  className="mt-2 w-full rounded-2xl border border-dashed border-amber-400/55 bg-amber-400/10 hover:bg-amber-400/15 px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-amber-400/20 border border-amber-300/45 flex items-center justify-center text-[#FFE58F] shrink-0">
                      <Unlock className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-[#FFF3C4]">
                        Display {displaySummary.hiddenTagsCount} More Collected BFF{' '}
                        {displaySummary.hiddenTagsCount === 1 ? 'Tag' : 'Tags'}
                      </p>
                      <p className="text-[11px] text-amber-200/80 mt-0.5">
                        Unlock Extended Display for {BFF_EXTENDED_DISPLAY_COST.toLocaleString('en-IN')} Coins
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#FFE58F] shrink-0" />
                </button>
              )}
          </div>
        </div>
      </div>

      {/* STICKY PINK-CORAL INVITE BUTTON (BOTH OWN AND OTHER USER PAGES) */}
      {showStickyButton && (
        <div className="fixed bottom-0 left-0 right-0 z-[96] px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+14px)] bg-gradient-to-t from-[#070A10] via-[#070A10]/95 to-transparent pointer-events-none">
          <div className="max-w-lg mx-auto pointer-events-auto">
            <button
              type="button"
              onClick={() =>
                isOwnProfile ? handleOpenOwnInviteFlow() : handleOtherUserStickyInvite()
              }
              className="w-full min-h-[50px] rounded-full bg-gradient-to-r from-[#FF7E96] via-[#FF5E84] to-[#FF4A78] hover:brightness-105 text-white text-sm font-extrabold tracking-wide shadow-[0_8px_26px_rgba(255,94,132,0.45)] active:scale-[0.98] transition-transform inline-flex items-center justify-center gap-2 px-5 cursor-pointer"
            >
              <Heart className="w-4 h-4 fill-white shrink-0" />
              <span className="truncate">
                {isOwnProfile
                  ? 'Invite a friend as BFF'
                  : `Invite ${targetUser.username} to be your BFF`}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* SUB-MODAL 1: FULL RELATIONSHIP PAGE                                */}
      {/* ================================================================== */}
      <BffRelationshipPageModal
        entry={selectedPair}
        ownerUser={targetUser}
        onClose={() => setSelectedPair(null)}
        onOpenUserProfile={(uid) => {
          setSelectedPair(null);
          onClose();
          onOpenUserProfile?.(uid);
        }}
        onOpenCoupleHome={() => {
          setSelectedPair(null);
          onClose();
          onOpenCoupleHome?.();
        }}
        onOpenSendGift={(opts) => {
          setSelectedPair(null);
          onOpenLevelUpGift?.(opts);
        }}
        onOpenWallet={() => {
          setSelectedPair(null);
          onClose();
          onOpenWallet?.();
        }}
        onVisibilityChanged={() => {
          onChanged?.();
        }}
        onBroken={() => {
          showBanner('ok', 'BFF tag removed from both profiles.');
          void loadSlotAndRequests();
          onChanged?.();
        }}
      />

      {/* ================================================================== */}
      {/* SUB-MODAL 2: BFF REQUESTS SHEET (INVITES + BREAK APPROVALS)      */}
      {/* ================================================================== */}
      {showRequests && isOwnProfile && (
        <div
          className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowRequests(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[82vh] rounded-t-[28px] sm:rounded-[28px] bg-[#111A28] border border-[#24364A] flex flex-col overflow-hidden shadow-2xl text-white"
          >
            <div className="px-5 py-4 border-b border-[#24364A] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Inbox className="w-4 h-4 text-[#FF6BAA]" />
                <h3 className="text-base font-display font-bold">BFF Requests</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowRequests(false)}
                aria-label="Close requests"
                className="w-8 h-8 rounded-full bg-[#152133] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Incoming / Outgoing Tabs */}
            <div className="px-4 pt-3 pb-2 grid grid-cols-2 gap-2 border-b border-[#24364A]/60">
              <button
                type="button"
                onClick={() => setRequestsTab('INCOMING')}
                className={`h-9 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  requestsTab === 'INCOMING'
                    ? 'bg-gradient-to-r from-[#FF7A93] to-[#FF4A78] text-white'
                    : 'bg-[#080D18] text-[#91A1B5] border border-[#24364A]'
                }`}
              >
                <Inbox className="w-3.5 h-3.5" />
                <span>Incoming ({totalIncomingPending})</span>
              </button>
              <button
                type="button"
                onClick={() => setRequestsTab('OUTGOING')}
                className={`h-9 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  requestsTab === 'OUTGOING'
                    ? 'bg-gradient-to-r from-[#FF7A93] to-[#FF4A78] text-white'
                    : 'bg-[#080D18] text-[#91A1B5] border border-[#24364A]'
                }`}
              >
                <Send className="w-3.5 h-3.5" />
                <span>Outgoing ({totalOutgoingCount})</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {requestsTab === 'INCOMING' ? (
                totalIncomingPending === 0 ? (
                  <div className="py-10 text-center space-y-2">
                    <UserCheck className="w-8 h-8 text-[#91A1B5] mx-auto" />
                    <p className="text-sm font-semibold text-white">No pending incoming requests</p>
                    <p className="text-xs text-[#91A1B5]">
                      BFF invitations and tag break requests appear here.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Incoming BFF Break Approvals */}
                    {incomingBreakRequests.map((req) => {
                      const busy = respondingBreakId === req.id;
                      return (
                        <div
                          key={req.id}
                          className="rounded-2xl bg-[#080D18] border border-rose-500/35 p-3.5 space-y-3"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <RivoAvatar
                                src={req.requesterAvatar}
                                name={req.requesterName}
                                size="md"
                              />
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-white truncate">
                                  {req.requesterName}
                                </p>
                                <p className="text-xs text-rose-200/90">
                                  Requested to break{' '}
                                  <span className="font-bold text-white">{req.tagLabel}</span> (Free Break)
                                </p>
                              </div>
                            </div>
                            <RelationshipTagIconSvg tagId={req.tagId} size={36} variant="default" />
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRespondBreakRequest(req.id, 'APPROVE')}
                              className="flex-1 min-h-[38px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{busy ? 'Breaking...' : 'Approve Break'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRespondBreakRequest(req.id, 'REJECT')}
                              className="flex-1 min-h-[38px] rounded-xl bg-[#152133] hover:bg-[#1E2E46] border border-[#24364A] text-[#C7D0DA] text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Keep Tag
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    {/* Incoming BFF Invitations */}
                    {incomingRequests.map((req) => {
                      const busy = respondingReqId === req.id;
                      return (
                        <div
                          key={req.id}
                          className="rounded-2xl bg-[#080D18] border border-[#24364A] p-3.5 space-y-3"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <RivoAvatar src={req.senderAvatar} name={req.senderName} size="md" />
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-white truncate">
                                  {req.senderName}
                                </p>
                                <p className="text-xs text-[#91A1B5]">
                                  Invited you as{' '}
                                  <span className="text-[#FF8EC4] font-semibold">{req.tagLabel}</span> (Lv1)
                                </p>
                              </div>
                            </div>
                            <RelationshipTagIconSvg tagId={req.tagId} size={38} variant="default" />
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRespondRequest(req.id, 'ACCEPT')}
                              className="flex-1 min-h-[38px] rounded-xl bg-gradient-to-r from-[#FF7A93] to-[#FF4A78] text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{busy ? 'Accepting...' : 'Accept'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRespondRequest(req.id, 'REJECT')}
                              className="flex-1 min-h-[38px] rounded-xl bg-[#152133] hover:bg-[#1E2E46] border border-[#24364A] text-[#C7D0DA] text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </>
                )
              ) : totalOutgoingCount === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <Clock className="w-8 h-8 text-[#91A1B5] mx-auto" />
                  <p className="text-sm font-semibold text-white">No sent requests yet</p>
                  <p className="text-xs text-[#91A1B5]">
                    Invitations and break requests you send appear here.
                  </p>
                </div>
              ) : (
                <>
                  {outgoingBreakRequests.map((req) => (
                    <div
                      key={req.id}
                      className="rounded-2xl bg-[#080D18] border border-rose-500/25 p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <RivoAvatar src={req.partnerAvatar} name={req.partnerName} size="md" />
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate">
                            {req.partnerName}
                          </p>
                          <p className="text-xs text-[#91A1B5]">
                            Break request ·{' '}
                            <span className="text-rose-300 font-semibold">{req.tagLabel}</span>
                          </p>
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          req.status === 'APPROVED'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : req.status === 'REJECTED' || req.status === 'CANCELLED'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-amber-500/20 text-amber-200'
                        }`}
                      >
                        {req.status === 'APPROVED'
                          ? 'Approved'
                          : req.status === 'REJECTED'
                          ? 'Declined'
                          : req.status === 'CANCELLED'
                          ? 'Ended'
                          : 'Pending'}
                      </span>
                    </div>
                  ))}

                  {outgoingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="rounded-2xl bg-[#080D18] border border-[#24364A] p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <RivoAvatar src={req.receiverAvatar} name={req.receiverName} size="md" />
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate">
                            {req.receiverName}
                          </p>
                          <p className="text-xs text-[#91A1B5]">
                            Invited as{' '}
                            <span className="text-[#FF8EC4] font-semibold">{req.tagLabel}</span>
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <RelationshipTagIconSvg tagId={req.tagId} size={32} variant="default" />
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            req.status === 'ACCEPTED'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : req.status === 'REJECTED'
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-amber-500/20 text-amber-200'
                          }`}
                        >
                          {req.status === 'ACCEPTED'
                            ? 'Accepted'
                            : req.status === 'REJECTED'
                            ? 'Declined'
                            : 'Pending'}
                        </span>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* SUB-MODAL 3: INVITE BFF (STEP 1 FRIEND PICKER -> STEP 2 TAG PICKER) */}
      {/* ================================================================== */}
      {inviteFlowOpen && (
        <div
          className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setInviteFlowOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[85vh] rounded-t-[28px] sm:rounded-[28px] bg-[#111A28] border border-[#24364A] flex flex-col overflow-hidden shadow-2xl text-white"
          >
            <div className="px-5 py-4 border-b border-[#24364A] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {inviteStep === 'TAG' && isOwnProfile && (
                  <button
                    type="button"
                    onClick={() => setInviteStep('FRIEND')}
                    aria-label="Back to friend picker"
                    className="w-8 h-8 rounded-full bg-[#152133] flex items-center justify-center text-[#C7D0DA] cursor-pointer shrink-0"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                )}
                <h3 className="text-base font-display font-bold truncate">
                  {inviteStep === 'FRIEND'
                    ? 'Choose a Friend to Invite'
                    : `Pick BFF Tag for ${inviteTarget?.username || 'Friend'}`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInviteFlowOpen(false)}
                aria-label="Close invite picker"
                className="w-8 h-8 rounded-full bg-[#152133] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {inviteStep === 'FRIEND' ? (
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#91A1B5] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={friendSearch}
                    onChange={(e) => setFriendSearch(e.target.value)}
                    placeholder="Search friend by username or RIVO ID..."
                    className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#080D18] border border-[#24364A] text-sm text-white placeholder:text-[#91A1B5] focus:outline-none focus:border-[#FF6BAA]"
                  />
                </div>

                {searchingFriends ? (
                  <p className="text-center text-xs text-[#91A1B5] py-6">Searching RIVO users...</p>
                ) : combinedFriends.length === 0 ? (
                  <p className="text-center text-xs text-[#91A1B5] py-6">
                    Type a username or RIVO ID above to find a friend to invite.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {combinedFriends.map((friend) => (
                      <button
                        key={friend.uid}
                        type="button"
                        onClick={() => {
                          setInviteTarget(friend);
                          setInviteStep('TAG');
                        }}
                        className="w-full p-3 rounded-2xl bg-[#080D18] hover:bg-[#152133] border border-[#24364A] flex items-center justify-between gap-3 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0 overflow-visible">
                          <RivoAvatar
                            src={friend.avatarUrl}
                            name={friend.username}
                            frameId={friend.frameId}
                            vipLevel={friend.vipLevel}
                            size="sm"
                            debugLogContext="BFF Search"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-white truncate">{friend.username}</p>
                            {friend.rivoId && (
                              <p className="text-[11px] font-mono-num text-[#91A1B5]">
                                ID: {friend.rivoId}
                              </p>
                            )}
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[#91A1B5] shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                <div className="grid grid-cols-2 gap-2.5">
                  {ORDERED_BFF_TAGS.map((tag) => {
                    const active = selectedTagId === tag.id;
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        onClick={() => setSelectedTagId(tag.id)}
                        className={`rounded-2xl p-3 border text-left flex items-center gap-2.5 transition-all cursor-pointer ${
                          active
                            ? 'bg-[#17253C] border-[#FF6BAA] shadow-[0_0_16px_rgba(255,107,170,0.28)]'
                            : 'bg-white/[0.03] border-white/10 hover:border-[#38B6FF]/50'
                        }`}
                      >
                        <div className="w-11 h-11 flex items-center justify-center shrink-0 bg-transparent">
                          <RelationshipTagIconSvg tagId={tag.id} size={38} variant="default" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{tag.label}</p>
                          <p className="text-[10px] text-[#91A1B5] truncate">{tag.shortDesc}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={sendingInvite || !inviteTarget}
                  onClick={() => void handleSendInvite()}
                  className="w-full min-h-[48px] rounded-full bg-gradient-to-r from-[#FF7A93] via-[#FF5E84] to-[#FF4A78] text-white text-sm font-extrabold cursor-pointer disabled:opacity-50"
                >
                  {sendingInvite
                    ? 'Sending Invitation...'
                    : `Send ${getBffTagPalette(selectedTagId).label} Invitation (Free · Lv1)`}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* SUB-MODAL 4: EXTENDED BFF DISPLAY UNLOCK (1,000 COINS CONFIRM)     */}
      {/* ================================================================== */}
      {isOwnProfile && showUnlockSheet && (
        <div
          className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !unlockBusy && setShowUnlockSheet(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-[#111A28] border border-[#24364A] flex flex-col overflow-hidden shadow-2xl text-white"
          >
            <div className="px-5 py-4 border-b border-[#24364A] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Crown className="w-5 h-5 text-[#F5C451]" />
                <h3 className="text-base font-display font-bold">Extended BFF Display</h3>
              </div>
              <button
                type="button"
                disabled={unlockBusy}
                onClick={() => setShowUnlockSheet(false)}
                aria-label="Close unlock sheet"
                className="w-8 h-8 rounded-full bg-[#152133] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-2xl bg-[#080D18] border border-[#24364A] p-3.5 space-y-1.5 text-xs">
                <p className="font-bold text-white">
                  Display all BFF tags beyond {BFF_FREE_DISPLAY_SLOTS} free slots
                </p>
                <p className="text-[#91A1B5] leading-relaxed">
                  You can always collect, purchase, and receive unlimited BFF tags. By default,{' '}
                  {BFF_FREE_DISPLAY_SLOTS} tags show on your profile for free. Unlock Extended Display once to show all {effectiveOwnedCount}+ tags permanently.
                </p>
              </div>

              <div className="rounded-2xl bg-[#080D18] border border-[#F5C542]/45 p-3.5 flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-white flex items-center gap-1.5">
                    <CoinIcon size="xs" />
                    <span>One-Time Unlock · {BFF_EXTENDED_DISPLAY_COST.toLocaleString('en-IN')} Coins</span>
                  </p>
                  <p className="text-[11px] text-[#91A1B5] font-mono-num">
                    Your Balance: {walletBalance.toLocaleString('en-IN')} Coins
                  </p>
                </div>
              </div>

              {displaySummary.extendedDisplayUnlocked ? (
                <p className="text-xs text-emerald-300 text-center py-2 font-semibold">
                  Extended BFF Display is already unlocked on your profile!
                </p>
              ) : (
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={unlockBusy}
                    onClick={() => setShowUnlockSheet(false)}
                    className="flex-1 min-h-[44px] rounded-xl bg-[#152133] hover:bg-[#1E2E46] border border-[#24364A] text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  {canUnlockExtendedWithCoins ? (
                    <button
                      type="button"
                      disabled={unlockBusy}
                      onClick={() => void handleUnlockExtendedDisplay()}
                      className="flex-1 min-h-[44px] rounded-xl bg-gradient-to-r from-[#F5C451] to-[#D97706] text-[#090D16] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                    >
                      {unlockBusy
                        ? 'Unlocking...'
                        : `Pay ${BFF_EXTENDED_DISPLAY_COST.toLocaleString('en-IN')} & Unlock`}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setShowUnlockSheet(false);
                        onClose();
                        onOpenWallet?.();
                      }}
                      className="flex-1 min-h-[44px] rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold cursor-pointer"
                    >
                      Get Coins
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* SUB-MODAL 5: BFF HELP MODAL                                        */}
      {/* ================================================================== */}
      {showHelp && (
        <div
          className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowHelp(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-[#111A28] border border-[#24364A] p-5 space-y-3.5 shadow-2xl text-white"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold flex items-center gap-2">
                <HelpCircle className="w-4 h-4 text-[#38B6FF]" />
                <span>How BFF Relationships Work</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowHelp(false)}
                aria-label="Close help"
                className="w-8 h-8 rounded-full bg-[#152133] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ul className="space-y-2 text-xs text-[#C7D0DA] leading-relaxed">
              <li>
                <strong className="text-white">50 Free Display Slots:</strong> Every account gets{' '}
                {BFF_FREE_DISPLAY_SLOTS} free BFF display slots on their profile (CP does not use a BFF slot). You can collect &amp; receive unlimited tags, and unlock Extended Display once for{' '}
                {BFF_EXTENDED_DISPLAY_COST.toLocaleString('en-IN')} coins to show all tags beyond 50.
              </li>
              <li>
                <strong className="text-white">One Bond per Friend:</strong> Hold one BFF tag with each partner. Invitations are free and start at Lv1.
              </li>
              <li>
                <strong className="text-white">10-Level Bond System:</strong> Every {BFF_COINS_PER_BOND_POINT} gift coins exchanged add 1 bond point, and spending {BFF_GUARD_INTERVAL_MINUTES} minutes together in the same voice room awards {BFF_GUARD_POINTS_PER_INTERVAL} guard bond points (up to {BFF_GUARD_DAILY_CAP_POINTS} guard points/day). Level up from Lv.1 to <strong className="text-[#F5C451]">Legendary Lv.{BFF_MAX_BOND_LEVEL}</strong> to unlock progressive glows, sparkles, magical wings, golden particles, and royal crests!
              </li>
              <li>
                <strong className="text-white">Breaking a Tag:</strong> Choose <strong className="text-white">Free Break</strong> (0 coins, waits for partner approval in Requests) or <strong className="text-rose-300">Force Break</strong> ({BFF_FORCE_BREAK_COST} coins, ends instantly on both profiles).
              </li>
            </ul>
            <button
              type="button"
              onClick={() => setShowHelp(false)}
              className="w-full min-h-[42px] rounded-xl rivo-electric-gradient text-white text-xs font-bold cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
