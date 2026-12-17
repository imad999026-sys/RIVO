import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Camera,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Crown,
  Edit3,
  Flag,
  Gift,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Share2,
  Shield,
  ShoppingBag,
  Sparkles,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { resolveUserLevelProgress } from '../config/levelConfig';
import { LevelCrownIcon } from './LevelBadge';
import { getEffectiveVipLevel, getSafeFrameId, hasActiveVip } from '../config/economyConfig';
import { PROFILE_UI_CONFIG, isRemovedProfileTagId } from '../config/profileConfig';
import {
  computeFixedTagSlotForInnerWidth,
  getCachedRenderedTagSlotBitmap,
  renderTagBitmapToFixedSlot,
  type RenderedTagSlotBitmap,
} from '../lib/tagSlotNormalizer';
import {
  RELATIONSHIP_TAG_DEFS,
  computeRelationshipTagLevel,
} from '../config/roomConfig';
import {
  AvatarWithFrame,
  RIVO_ASSETS,
  RivoAvatar,
  RivoUsername,
  getGiftArtwork,
  getVipNameColorClass,
} from './RivoBrand';
import {
  RivoCharmBadge,
  getCharmBatchInfo,
} from './RivoBadges';
import { VipBadge } from './VipBadge';
import type { AvatarFrameLayoutMetrics } from './AvatarWithFrame';
import { CoupleRingBlessingBadge } from './CoupleRingBlessingBadge';
import { RingCollectionArtwork } from './RingCollectionArtwork';
import {
  RelationshipTagIconSvg,
  normalizeRelationshipTagKey,
} from './RelationshipTagIconSvg';
import { resolveBatchArtworkUrl } from './BatchCrestArtwork';
import { FamilyProfileTag } from './FamilyEmblemArt';
import { GuardPage } from './GuardPage';
import {
  BffCrystalCard,
  BffFadedEmptyProfileCard,
  BffFullPageModal,
  BffRelationshipPageModal,
  buildSortedBffEntries,
  type BffDisplayEntry,
} from './BffCardsAndPage';
import { CoinIcon } from './CoinIcon';
import type {
  ProfileBatchRarity,
  ProfileBatchRecord,
  PublicProfileGiftSummary,
  PublicUserProfilePayload,
  UserGender,
  UserSavedRelationshipTag,
} from '../types/rivo';

export interface ProfileMomentPreview {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  content: string;
  mediaType: 'NONE' | 'IMAGE' | 'VIDEO' | 'VOICE';
  mediaUrl: string;
  isStory?: boolean;
  likesCount: number;
  commentsCount: number;
  visibility?: 'PUBLIC' | 'FRIENDS';
  createdAt?: { seconds?: number };
}

export interface TagPickerFriendOption {
  uid: string;
  username: string;
  avatarUrl?: string;
  rivoId?: string;
}

const COUNTRY_FLAG_MAP: Record<string, { flag: string; name: string }> = {
  IN: { flag: '🇮🇳', name: 'India' },
  US: { flag: '🇺🇸', name: 'United States' },
  GB: { flag: '🇬🇧', name: 'United Kingdom' },
  AE: { flag: '🇦🇪', name: 'UAE' },
  SG: { flag: '🇸🇬', name: 'Singapore' },
  CA: { flag: '🇨🇦', name: 'Canada' },
  AU: { flag: '🇦🇺', name: 'Australia' },
  DE: { flag: '🇩🇪', name: 'Germany' },
  JP: { flag: '🇯🇵', name: 'Japan' },
  KR: { flag: '🇰🇷', name: 'South Korea' },
  ID: { flag: '🇮🇩', name: 'Indonesia' },
  SA: { flag: '🇸🇦', name: 'Saudi Arabia' },
  GLOBAL: { flag: '🌐', name: 'Global' },
};

const DAY_MS = 86_400_000;

function formatCompactCount(n: number): string {
  const safe = Math.max(0, Math.floor(Number(n) || 0));
  if (safe >= 1_000_000) return `${(safe / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (safe >= 10_000) return `${(safe / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return safe.toLocaleString();
}

function getCountryInfo(code?: string, fallbackName?: string): { flag: string; name: string } {
  const upper = String(code || '').toUpperCase();
  const matched = COUNTRY_FLAG_MAP[upper];
  if (matched) {
    return { flag: matched.flag, name: fallbackName || matched.name };
  }
  return { flag: '🌐', name: fallbackName || 'Global' };
}

/**
 * Achievement badge active timer window:
 * - COMMON / RARE -> 3 days
 * - EPIC / LEGENDARY / MYTHIC -> 6 days
 */
function getBatchDurationDays(rarity: ProfileBatchRarity): number {
  if (rarity === 'EPIC' || rarity === 'LEGENDARY' || rarity === 'MYTHIC') {
    return 6;
  }
  return 3;
}

interface ActiveProfileTag {
  batch: ProfileBatchRecord;
  isOfficialRole: boolean;
  durationDays: number;
  earnedAtMs: number;
  expiresAtMs: number | null;
}

function isVipLevelChip(batch: ProfileBatchRecord): boolean {
  if (!batch) return true;
  if (batch.category === 'VIP') return true;
  const idLower = String(batch.id || '').toLowerCase();
  const nameLower = String(batch.name || '').toLowerCase().trim();
  if (idLower.startsWith('vip_') && !nameLower.includes('pass')) return true;
  if (/^vip\s*\d/.test(nameLower)) return true;
  return false;
}

function resolveActiveProfileTags(
  batches: ProfileBatchRecord[] | undefined,
  nowMs: number
): ActiveProfileTag[] {
  if (!Array.isArray(batches) || batches.length === 0) return [];
  const results: ActiveProfileTag[] = [];
  for (const batch of batches) {
    if (!batch || !batch.earned || !batch.enabled) continue;
    if (isRemovedProfileTagId(batch.id, batch.artKey)) continue;
    if (isVipLevelChip(batch)) continue;

    const isOfficialRole = batch.category === 'OFFICIAL_ROLE';
    const durationDays = getBatchDurationDays(batch.rarity);
    const parsedEarned = batch.earnedAt ? new Date(batch.earnedAt).getTime() : NaN;
    const earnedAtMs = Number.isFinite(parsedEarned) ? parsedEarned : nowMs;
    const explicitExpires = (batch as ProfileBatchRecord & { expiresAt?: string | null }).expiresAt;
    const parsedExpires = explicitExpires ? new Date(explicitExpires).getTime() : NaN;

    let expiresAtMs: number | null;
    if (Number.isFinite(parsedExpires)) {
      expiresAtMs = parsedExpires;
    } else if (isOfficialRole) {
      expiresAtMs = null;
    } else {
      expiresAtMs = earnedAtMs + durationDays * DAY_MS;
    }

    if (expiresAtMs !== null && expiresAtMs <= nowMs) {
      continue;
    }

    results.push({
      batch,
      isOfficialRole,
      durationDays,
      earnedAtMs,
      expiresAtMs,
    });
  }

  // Order: official role tags first (e.g. Super Admin), then achievements newest-earned first
  return results.sort((a, b) => {
    if (a.isOfficialRole !== b.isOfficialRole) {
      return a.isOfficialRole ? -1 : 1;
    }
    return b.earnedAtMs - a.earnedAtMs;
  });
}

function formatTagTimeLeft(expiresAtMs: number | null, nowMs: number): string {
  if (expiresAtMs === null) return 'Active Official Role';
  const remainingSec = Math.max(0, Math.floor((expiresAtMs - nowMs) / 1000));
  if (remainingSec <= 0) return 'Expired';
  const days = Math.floor(remainingSec / 86400);
  const hours = Math.floor((remainingSec % 86400) / 3600);
  const mins = Math.floor((remainingSec % 3600) / 60);
  const secs = remainingSec % 60;
  if (days > 0) {
    return `${days}d ${hours}h left`;
  }
  if (hours > 0) {
    return `${hours}h ${mins}m left`;
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s left`;
}

function truncateFamilyName(name: string): string {
  const trimmed = String(name || '').trim();
  if (trimmed.length <= 12) return trimmed;
  return `${trimmed.slice(0, 12)}…`;
}

function HeaderGenderIcon({ gender }: { gender?: UserGender }) {
  if (gender === 'MALE') {
    return (
      <span
        aria-label="Male"
        className="w-7 h-7 rounded-full bg-sky-500/20 border border-sky-400/45 text-sky-300 text-[13px] font-bold inline-flex items-center justify-center shrink-0"
      >
        ♂
      </span>
    );
  }
  if (gender === 'FEMALE') {
    return (
      <span
        aria-label="Female"
        className="w-7 h-7 rounded-full bg-pink-500/20 border border-pink-400/45 text-pink-300 text-[13px] font-bold inline-flex items-center justify-center shrink-0"
      >
        ♀
      </span>
    );
  }
  if (gender === 'NON_BINARY') {
    return (
      <span
        aria-label="Non-Binary"
        className="w-7 h-7 rounded-full bg-purple-500/20 border border-purple-400/45 text-purple-300 text-[12px] font-bold inline-flex items-center justify-center shrink-0"
      >
        ◈
      </span>
    );
  }
  return null;
}

function buildTagImageCandidates(batch: ProfileBatchRecord): string[] {
  const candidates: string[] = [];
  const artKey = String(batch.artKey || '').trim();
  const id = String(batch.id || '').trim();
  const resolved = resolveBatchArtworkUrl(batch);

  if (resolved) candidates.push(resolved);
  if (artKey) {
    const webpByKey = `/assets/achievements/${artKey}.webp`;
    if (!candidates.includes(webpByKey)) candidates.push(webpByKey);
  }
  if (id) {
    const webpById = `/assets/achievements/${id}.webp`;
    if (!candidates.includes(webpById)) candidates.push(webpById);
  }
  return candidates;
}

/**
 * Missing-image fallback pill: exact height H, single line only (never wraps to two lines),
 * auto-reducing font size until it fits the slot width down to minimum 11px.
 */
function FallbackTagPill({
  name,
  width,
  height,
  fillSlotWidth = false,
}: {
  name: string;
  width: number;
  height: number;
  fillSlotWidth?: boolean;
}) {
  const minFont = PROFILE_UI_CONFIG.tagFallbackMinFontPx; // 11
  const initialFont = Math.max(minFont, Math.min(13, Math.floor(height * 0.48)));
  const [fontSize, setFontSize] = useState<number>(initialFont);
  const pillRef = useRef<HTMLSpanElement | null>(null);

  useLayoutEffect(() => {
    const startSize = Math.max(minFont, Math.min(13, Math.floor(height * 0.48)));
    const el = pillRef.current;
    const availableW = Math.max(24, width - 12);
    if (!el || availableW <= 0) {
      setFontSize(startSize);
      return;
    }

    let current = startSize;
    el.style.fontSize = `${current}px`;
    while (el.scrollWidth > availableW && current > minFont) {
      current = Math.max(minFont, Number((current - 0.5).toFixed(1)));
      el.style.fontSize = `${current}px`;
    }
    setFontSize(current);
  }, [name, width, height, minFont]);

  return (
    <span
      ref={pillRef}
      style={{
        width: fillSlotWidth ? '100%' : `${width}px`,
        height: `${height}px`,
        fontSize: `${fontSize}px`,
        lineHeight: 1,
      }}
      className="px-1.5 rounded-full bg-rivo-card text-white font-semibold inline-flex items-center justify-center whitespace-nowrap overflow-hidden text-ellipsis shrink-0 select-none"
    >
      {name}
    </span>
  );
}

/**
 * Fixed-slot achievement/role tag:
 * - Every tag fills an identical W x H slot (H = W / tagSlotRatio, zero padding/border/background).
 * - Trimmed at alpha > 24 and drawn onto a 2x offscreen canvas at exact slot size (cached per tagId).
 * - Text protection handles >35% ratio deviations by splitting icon/text when separable or logging "needs a new image".
 */
function AchievementTagImage({
  batch,
  slotWidth,
  slotHeight,
  fillSlotWidth = false,
  onClick,
  className = '',
}: {
  batch: ProfileBatchRecord;
  slotWidth: number;
  slotHeight: number;
  fillSlotWidth?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const candidates = useMemo(() => buildTagImageCandidates(batch), [batch]);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const currentSrc = candidateIdx < candidates.length ? candidates[candidateIdx] : null;
  const tagId = String(batch.id || batch.artKey || currentSrc || 'tag');

  const [rendered, setRendered] = useState<RenderedTagSlotBitmap | null>(() =>
    currentSrc
      ? getCachedRenderedTagSlotBitmap(tagId, currentSrc, slotWidth, slotHeight)
      : null
  );

  useEffect(() => {
    setCandidateIdx(0);
  }, [candidates]);

  useEffect(() => {
    if (!currentSrc) {
      setRendered(null);
      return;
    }

    const cached = getCachedRenderedTagSlotBitmap(tagId, currentSrc, slotWidth, slotHeight);
    if (cached) {
      setRendered(cached);
      return;
    }

    let cancelled = false;
    void renderTagBitmapToFixedSlot({
      tagId,
      tagName: batch.name,
      srcUrl: currentSrc,
      slotWidth,
      slotHeight,
    }).then((result) => {
      if (cancelled) return;
      if (result) {
        setRendered(result);
      } else {
        setRendered(null);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [tagId, batch.name, currentSrc, slotWidth, slotHeight]);

  const handleError = useCallback(() => {
    setCandidateIdx((idx) => idx + 1);
  }, []);

  const displaySrc = rendered?.bitmapUrl || currentSrc;
  const isRemoteUrl = Boolean(displaySrc && /^https?:\/\//i.test(displaySrc));

  const wrapperStyle: React.CSSProperties = {
    width: fillSlotWidth ? '100%' : `${slotWidth}px`,
    height: `${slotHeight}px`,
  };

  const content = displaySrc ? (
    <img
      src={displaySrc}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      crossOrigin={isRemoteUrl ? 'anonymous' : undefined}
      referrerPolicy="no-referrer"
      draggable={false}
      onError={handleError}
      className="max-w-full max-h-full w-full h-full object-contain object-center block select-none"
    />
  ) : (
    <FallbackTagPill
      name={batch.name}
      width={slotWidth}
      height={slotHeight}
      fillSlotWidth={fillSlotWidth}
    />
  );

  if (!onClick) {
    return (
      <div
        aria-label={batch.name}
        style={wrapperStyle}
        className={`flex items-center justify-center p-0 m-0 border-0 bg-transparent shadow-none overflow-hidden shrink-0 ${className}`}
      >
        {content}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={batch.name}
      style={wrapperStyle}
      className={`flex items-center justify-center p-0 m-0 border-0 bg-transparent shadow-none overflow-hidden shrink-0 cursor-pointer active:opacity-80 transition-opacity focus:outline-none ${className}`}
    >
      {content}
    </button>
  );
}

function GiftIconThumb({ gift }: { gift: PublicProfileGiftSummary }) {
  const [failed, setFailed] = useState(false);
  const src = getGiftArtwork(gift.giftId, gift.iconKey);

  return (
    <div
      title={`${gift.giftName} ×${gift.totalCount}`}
      className="w-10 h-10 rounded-xl bg-rivo-elevated border border-rivo-border flex items-center justify-center p-1 shrink-0 overflow-hidden"
    >
      {src && !failed ? (
        <img
          src={src}
          alt={gift.giftName}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-contain"
        />
      ) : (
        <Gift className="w-4 h-4 text-pink-400" />
      )}
    </div>
  );
}

/** Dark-theme skeleton loader matching the exact compact dark profile layout */
export function ProfileLightSkeleton({ onBack }: { onBack?: () => void }) {
  return (
    <div className="min-h-screen bg-rivo-bg text-white relative overflow-hidden">
      {onBack && (
        <div className="fixed top-3 left-4 z-30">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="w-11 h-11 rounded-full bg-black/40 backdrop-blur-md text-white flex items-center justify-center cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        </div>
      )}
      <div className="h-[34vh] min-h-[210px] max-h-[300px] w-full bg-rivo-elevated animate-pulse" />
      <div className="relative -mt-7 rounded-t-[28px] bg-rivo-bg border-t border-rivo-border/60 px-4 pb-32 max-w-xl mx-auto">
        <div className="flex items-start gap-3 pt-2">
          <div className="-mt-[40px] w-[104px] h-[104px] rounded-full bg-rivo-card border-4 border-rivo-bg animate-pulse shrink-0" />
          <div className="flex-1 pt-1 space-y-2 min-w-0">
            <div className="flex items-center gap-2">
              <div className="h-7 w-36 rounded-lg bg-rivo-card animate-pulse" />
              <div className="h-8 w-14 rounded-lg bg-rivo-elevated animate-pulse" />
            </div>
            <div className="h-4 w-24 rounded bg-rivo-card animate-pulse" />
          </div>
        </div>
        <div className="mt-3 space-y-3">
          <div className="flex items-center gap-3 h-10">
            <div className="h-6 w-14 rounded bg-rivo-elevated animate-pulse" />
            <div className="h-10 w-10 rounded-lg bg-rivo-card animate-pulse" />
            <div className="h-6 w-20 rounded bg-rivo-card animate-pulse" />
            <div className="h-10 w-28 rounded-full bg-rivo-card animate-pulse" />
          </div>
          <div className="h-4 w-32 rounded bg-rivo-card animate-pulse" />
          <div className="h-px bg-rivo-border/60 my-4" />
          <div className="h-16 w-full rounded-2xl bg-rivo-card animate-pulse" />
          <div className="h-px bg-rivo-border/60 my-4" />
          <div className="grid grid-cols-4 gap-2">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-[112px] rounded-2xl bg-rivo-card border border-rivo-border/50 animate-pulse"
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export interface UnifiedLightProfileViewProps {
  profile: PublicUserProfilePayload | null;
  loading: boolean;
  error: string | null;
  isOwnProfile: boolean;
  /** When true, sits inside the main 5-tab app shell (leaves room above mobile bottom nav) */
  embeddedInTab?: boolean;
  moments: ProfileMomentPreview[];
  isFollowing?: boolean;
  followBusy?: boolean;
  walletBalance?: number;
  isAdmin?: boolean;
  friendOptionsForTagPicker?: TagPickerFriendOption[];
  onRefresh: () => Promise<void> | void;
  onBack?: () => void;
  onShareProfile: () => void;
  onOpenSettings?: () => void;
  onEditProfile?: () => void;
  onEditCover?: () => void;
  onEditAvatar?: () => void;
  onSaveSignature?: (nextSignature: string) => Promise<void>;
  onOpenMoments?: () => void;
  onSelectMoment?: (moment: ProfileMomentPreview) => void;
  onOpenSendGift: (opts?: {
    recipientUid?: string;
    recipientName?: string;
    recipientAvatar?: string;
    initialTab?: 'Gift' | 'Tags';
    initialTagId?: string | null;
  }) => void;
  onStartChat?: () => void;
  onToggleFollow?: () => void;
  onOpenCoupleHome?: () => void;
  onOpenUserProfile: (uid: string) => void;
  onOpenRoom?: (roomId: string) => void;
  onOpenFamily?: (familyId: string) => void;
  onOpenVipCenter?: () => void;
  onOpenWallet?: () => void;
  onOpenShop?: () => void;
  onOpenVisitors?: () => void;
  onOpenAdmin?: () => void;
  onOpenPropose?: () => void;
  onOpenReport?: () => void;
  onToggleBlock?: () => void;
  blockingBusy?: boolean;
  toastMessage?: string | null;
}

export const UnifiedLightProfileView: React.FC<UnifiedLightProfileViewProps> = ({
  profile,
  loading,
  error,
  isOwnProfile,
  embeddedInTab = false,
  moments = [],
  isFollowing = false,
  followBusy = false,
  walletBalance,
  isAdmin = false,
  friendOptionsForTagPicker = [],
  onRefresh,
  onBack,
  onShareProfile,
  onOpenSettings,
  onEditProfile,
  onEditCover,
  onEditAvatar,
  onOpenMoments,
  onSelectMoment,
  onOpenSendGift,
  onStartChat,
  onToggleFollow,
  onOpenCoupleHome,
  onOpenUserProfile,
  onOpenRoom,
  onOpenFamily,
  onOpenVipCenter,
  onOpenWallet,
  onOpenShop,
  onOpenVisitors,
  onOpenAdmin,
  onOpenPropose,
  onOpenReport,
  onToggleBlock,
  blockingBusy = false,
  toastMessage,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const tagContainerRef = useRef<HTMLDivElement | null>(null);
  const [tagContainerWidth, setTagContainerWidth] = useState<number>(() =>
    typeof window !== 'undefined'
      ? Math.max(240, Math.min(window.innerWidth, 576) - 2 * PROFILE_UI_CONFIG.tagSidePaddingPx)
      : 361
  );
  const tagSlot = useMemo(
    () => computeFixedTagSlotForInnerWidth(tagContainerWidth, PROFILE_UI_CONFIG.tagSlotRatio),
    [tagContainerWidth]
  );
  const [scrollY, setScrollY] = useState(0);
  const [copiedId, setCopiedId] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const profileCornerFit = useMemo(
    () => ({
      minLeft: 16,
      baseLeft: 16,
      desiredOverlapTop: 28,
      // Cover min-height is 210px, top bar is 56px, sheet overlaps cover by 28px (-mt-7) -> 126px visible cover below top bar.
      // Clamp art top to 118px above sheet so frame never touches top bar or leaves cover.
      maxArtAboveSheet: 118,
      // tagContainerWidth is inner content width inside px-4; reserve 12px gap + >=156px for Name + VIP badge
      maxTotalWidth: Math.max(120, tagContainerWidth - 168),
    }),
    [tagContainerWidth]
  );

  const [avatarFrameOverflow, setAvatarFrameOverflow] = useState<{
    hasValidFrame: boolean;
    top: number;
    right: number;
    bottom: number;
    left: number;
    effectiveOverlapTop: number;
  }>({ hasValidFrame: false, top: 0, right: 0, bottom: 0, left: 0, effectiveOverlapTop: 28 });
  const handleAvatarFrameLayout = useCallback((metrics: AvatarFrameLayoutMetrics) => {
    const next = {
      hasValidFrame: metrics.hasValidFrame,
      top: metrics.hasValidFrame ? Math.max(0, metrics.overflowTop) : 0,
      right: metrics.hasValidFrame ? Math.max(0, metrics.overflowRight) : 0,
      bottom: metrics.hasValidFrame ? Math.max(0, metrics.overflowBottom) : 0,
      left: metrics.hasValidFrame ? Math.max(0, metrics.overflowLeft) : 0,
      effectiveOverlapTop: metrics.effectiveOverlapTop,
    };
    setAvatarFrameOverflow((prev) =>
      prev.hasValidFrame === next.hasValidFrame &&
      prev.top === next.top &&
      prev.right === next.right &&
      prev.bottom === next.bottom &&
      prev.left === next.left &&
      prev.effectiveOverlapTop === next.effectiveOverlapTop
        ? prev
        : next
    );
  }, []);

  // Pull-to-refresh state
  const touchStartYRef = useRef<number | null>(null);
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  // Live clock for active achievement badge countdowns
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Dark sub-sheets
  const [showAllTagsSheet, setShowAllTagsSheet] = useState(false);
  const [selectedBffEntry, setSelectedBffEntry] = useState<BffDisplayEntry | null>(null);
  const [showOwnTagPicker, setShowOwnTagPicker] = useState(false);
  const [pickerSelectedTagId, setPickerSelectedTagId] = useState<string>('buddy');
  const [pickerFriendSearch, setPickerFriendSearch] = useState('');
  const [showGiftWallSheet, setShowGiftWallSheet] = useState(false);
  const [showGuardsSheet, setShowGuardsSheet] = useState(false);
  const [showStatsSheet, setShowStatsSheet] = useState(false);
  const [selectedProfileTag, setSelectedProfileTag] = useState<ActiveProfileTag | null>(null);

  // Tick every 1s while viewing a tag countdown
  useEffect(() => {
    if (!selectedProfileTag) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [selectedProfileTag]);

  // Smooth cover collapse & solid dark header bar on scroll
  useEffect(() => {
    if (embeddedInTab) {
      let raf = 0;
      const onWinScroll = () => {
        if (raf) return;
        raf = window.requestAnimationFrame(() => {
          raf = 0;
          setScrollY(window.scrollY || 0);
        });
      };
      window.addEventListener('scroll', onWinScroll, { passive: true });
      return () => {
        window.removeEventListener('scroll', onWinScroll);
        if (raf) window.cancelAnimationFrame(raf);
      };
    }

    const el = scrollContainerRef.current;
    if (!el) return;
    let raf = 0;
    const onElScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        setScrollY(el.scrollTop || 0);
      });
    };
    el.addEventListener('scroll', onElScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', onElScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [embeddedInTab]);

  // Pull-to-refresh handlers
  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      const top = embeddedInTab ? window.scrollY : scrollContainerRef.current?.scrollTop ?? 0;
      if (top <= 2 && e.touches.length === 1) {
        touchStartYRef.current = e.touches[0].clientY;
      } else {
        touchStartYRef.current = null;
      }
    },
    [embeddedInTab]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (touchStartYRef.current === null || refreshing) return;
      const delta = e.touches[0].clientY - touchStartYRef.current;
      if (delta > 6) {
        setPullDistance(Math.min(84, Math.round(delta * 0.48)));
      } else {
        setPullDistance(0);
      }
    },
    [refreshing]
  );

  const handleTouchEnd = useCallback(async () => {
    if (touchStartYRef.current === null) return;
    touchStartYRef.current = null;
    if (pullDistance >= 52 && !refreshing) {
      setRefreshing(true);
      setPullDistance(48);
      try {
        await onRefresh();
      } finally {
        setRefreshing(false);
        setPullDistance(0);
      }
    } else {
      setPullDistance(0);
    }
  }, [pullDistance, refreshing, onRefresh]);

  // Earned & active role + achievement tags: official roles first, then newest earned first (show ALL)
  const activeProfileTags = useMemo(
    () => resolveActiveProfileTags(profile?.batches, nowMs),
    [profile?.batches, nowMs]
  );

  // Measure actual inner tag flex container width so common height H tracks 360px / 393px / 430px / desktop accurately
  useEffect(() => {
    const el = tagContainerRef.current;
    if (!el) return;

    const syncWidth = () => {
      const w = el.clientWidth;
      if (w > 0) {
        setTagContainerWidth((prev) => (Math.abs(prev - w) >= 0.5 ? w : prev));
      }
    };
    syncWidth();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => syncWidth());
      ro.observe(el);
      return () => ro.disconnect();
    }

    window.addEventListener('resize', syncWidth);
    return () => window.removeEventListener('resize', syncWidth);
  }, [activeProfileTags.length]);

  // Deduplicated relationship tags sorted by level desc then coins desc
  const sortedTags = useMemo(() => {
    const raw = profile?.user?.savedRelationshipTags || [];
    const seen = new Set<string>();
    const list: UserSavedRelationshipTag[] = [];
    for (const tag of raw) {
      if (!tag) continue;
      const key = `${normalizeRelationshipTagKey(tag.tagId)}:${tag.partnerUid || tag.partnerName}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(tag);
    }
    return list.sort((a, b) => {
      const la = a.tagLevel || computeRelationshipTagLevel(a.giftCoinsTotal || a.winningBid || 0).level;
      const lb = b.tagLevel || computeRelationshipTagLevel(b.giftCoinsTotal || b.winningBid || 0).level;
      if (lb !== la) return lb - la;
      const ta = new Date(a.updatedAt || a.wonAt || 0).getTime();
      const tb = new Date(b.updatedAt || b.wonAt || 0).getTime();
      return tb - ta;
    });
  }, [profile?.user?.savedRelationshipTags]);

  // Loading state
  if (loading && !profile) {
    return <ProfileLightSkeleton onBack={onBack} />;
  }

  // Missing user or error state (dark themed)
  if (!profile || error) {
    return (
      <div className="min-h-screen bg-rivo-bg text-white flex flex-col items-center justify-center px-6 text-center">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="fixed top-4 left-4 w-11 h-11 rounded-full bg-rivo-card border border-rivo-border flex items-center justify-center text-white cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        )}
        <div className="w-16 h-16 rounded-full bg-rivo-card border border-rivo-border flex items-center justify-center mb-4">
          <Users className="w-7 h-7 text-rivo-muted" />
        </div>
        <h2 className="text-lg font-bold font-display">Profile unavailable</h2>
        <p className="text-[13px] text-rivo-muted mt-1.5 max-w-xs">
          {error || 'This RIVO user could not be found or is no longer available.'}
        </p>
        <div className="mt-5 flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="min-h-[44px] px-5 rounded-full bg-rivo-card border border-rivo-border text-sm font-semibold text-white cursor-pointer"
            >
              Go Back
            </button>
          )}
          <button
            type="button"
            onClick={() => void onRefresh()}
            className="min-h-[44px] px-5 rounded-full rivo-electric-gradient text-sm font-semibold text-white cursor-pointer"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  // Blocked user state (dark themed)
  if (!isOwnProfile && (profile.privacy.hasBlockedMe || profile.privacy.isBlockedByMe)) {
    return (
      <div className="min-h-screen bg-rivo-bg text-white flex flex-col items-center justify-center px-6 text-center">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="fixed top-4 left-4 w-11 h-11 rounded-full bg-rivo-card border border-rivo-border flex items-center justify-center text-white cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        )}
        <div className="w-16 h-16 rounded-full bg-rivo-card border border-rivo-border flex items-center justify-center mb-4">
          <Ban className="w-7 h-7 text-rose-400" />
        </div>
        <h2 className="text-lg font-bold font-display">{profile.user.username}</h2>
        <p className="text-[13px] text-rivo-muted mt-1.5 max-w-xs">
          {profile.privacy.isBlockedByMe
            ? 'You have blocked this user. Unblock them to view their profile again.'
            : 'You cannot view this profile due to privacy settings.'}
        </p>
        <div className="mt-5 flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="min-h-[44px] px-5 rounded-full bg-rivo-card border border-rivo-border text-sm font-semibold text-white cursor-pointer"
            >
              Back
            </button>
          )}
          {profile.privacy.isBlockedByMe && onToggleBlock && (
            <button
              type="button"
              disabled={blockingBusy}
              onClick={onToggleBlock}
              className="min-h-[44px] px-5 rounded-full rivo-electric-gradient text-sm font-semibold text-white cursor-pointer disabled:opacity-50"
            >
              {blockingBusy ? 'Unblocking...' : 'Unblock User'}
            </button>
          )}
        </div>
      </div>
    );
  }

  const { user } = profile;
  const charmCount = Math.max(0, Number(profile.stats?.charmTotal ?? user.charmPoints ?? 0));
  const levelInfo = resolveUserLevelProgress(user);
  const displayLevel = levelInfo.level;
  const isActiveVip = hasActiveVip(user);
  const effectiveVipLevel = isActiveVip ? getEffectiveVipLevel(user) : 0;
  const safeFrameId = getSafeFrameId(user);
  const countryInfo = getCountryInfo(user.countryCode, user.countryName);
  const cleanRivoId = String(user.rivoId || '').replace(/^ID:\s*/i, '');
  const coverSrc = user.coverImageUrl || RIVO_ASSETS.profileCoverDefault;

  const marriage = profile.marriageSummary || null;
  const bffEntries = buildSortedBffEntries(marriage, sortedTags);
  const bffPreviewCards = bffEntries.slice(0, 4);
  const totalOwnedRelationshipTags = Math.max(
    sortedTags.length,
    Number(profile.bffDisplaySummary?.totalOwnedTags ?? user.totalOwnedBffTagsCount ?? 0)
  );
  const totalTagsCount = totalOwnedRelationshipTags + (marriage ? 1 : 0);
  const hiddenBffTagsCount = Math.max(
    0,
    Number(
      profile.bffDisplaySummary?.hiddenTagsCount ??
        user.hiddenBffTagsCount ??
        totalOwnedRelationshipTags - sortedTags.length
    )
  );
  const bffExtendedUnlocked = Boolean(
    profile.bffDisplaySummary?.extendedDisplayUnlocked ?? user.bffExtendedDisplayUnlocked
  );

  const topGuards = profile.topGuards || [];
  const totalGuardPoints = Math.max(
    Number(user.guardPoints || 0),
    topGuards.reduce((sum, g) => sum + (g.totalCoins || 0), 0)
  );
  const photoProtected = Boolean(profile.privacy.photoProtection) && !isOwnProfile;
  const giftItems = profile.giftWall?.items || [];
  const totalGifts = profile.giftWall?.totalGiftCount ?? 0;
  const totalStars = profile.giftWall?.totalStarValue ?? 0;
  const friendsCount = profile.stats?.friendsCount ?? user.friendsCount ?? user.followersCount ?? 0;
  const followingCount = user.followingCount ?? 0;
  const giftsReceivedCount = profile.stats?.giftsReceivedCount ?? user.giftsReceivedCount ?? totalGifts;
  const giftsGivenCount = profile.stats?.giftsGivenCount ?? user.giftsGivenCount ?? 0;

  // Scroll-driven cover collapse & solid header transition
  const headerSolid = scrollY > 140;
  const coverCollapseOffset = Math.min(scrollY * 0.4, 96);

  const handleCopyId = () => {
    if (!cleanRivoId) return;
    void navigator.clipboard?.writeText(cleanRivoId);
    setCopiedId(true);
    window.setTimeout(() => setCopiedId(false), 1800);
  };

  const handleTagSlotPlusClick = () => {
    if (isOwnProfile) {
      setShowOwnTagPicker(true);
    } else {
      onOpenSendGift({
        recipientUid: user.uid,
        recipientName: user.username,
        recipientAvatar: user.avatarUrl,
        initialTab: 'Tags',
        initialTagId: 'buddy',
      });
    }
  };

  const filteredPickerFriends = friendOptionsForTagPicker.filter((f) => {
    if (!pickerFriendSearch.trim()) return true;
    const q = pickerFriendSearch.trim().toLowerCase();
    return (
      f.username.toLowerCase().includes(q) ||
      String(f.rivoId || '').toLowerCase().includes(q)
    );
  });

  const contentInner = (
    <div
      className={`min-h-full bg-rivo-bg text-white relative select-none ${
        embeddedInTab ? 'pb-40 lg:pb-24' : 'pb-24'
      }`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={() => void handleTouchEnd()}
    >
      {/* Pull-to-refresh indicator */}
      {(pullDistance > 8 || refreshing) && (
        <div
          className="fixed top-14 left-1/2 -translate-x-1/2 z-40 px-3 py-1.5 rounded-full bg-rivo-card border border-rivo-border shadow-lg flex items-center gap-2 text-xs text-rivo-silver"
          style={{ transform: `translate(-50%, ${Math.min(28, pullDistance * 0.4)}px)` }}
        >
          <RefreshCw className={`w-3.5 h-3.5 text-rivo-secondary ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? 'Refreshing...' : 'Release to refresh'}</span>
        </div>
      )}

      {/* Toast message */}
      {toastMessage && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[95] px-4 py-2 rounded-full bg-rivo-elevated/95 border border-rivo-border text-xs font-semibold text-white shadow-xl backdrop-blur-md">
          {toastMessage}
        </div>
      )}

      {/* Sticky Top Header Bar (z-40: strictly above cover z-0 and avatar frame z-20) */}
      <header
        className={`fixed top-0 left-0 right-0 z-40 transition-colors duration-200 ${
          embeddedInTab ? 'lg:left-64' : ''
        } ${
          headerSolid
            ? 'bg-rivo-bg/95 backdrop-blur-md border-b border-rivo-border/80'
            : 'bg-gradient-to-b from-black/55 via-black/20 to-transparent'
        }`}
      >
        <div className="max-w-xl mx-auto px-4 h-14 flex items-center justify-between gap-2">
          {/* Top-left Back Arrow */}
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
              headerSolid
                ? 'bg-rivo-card/80 hover:bg-rivo-elevated text-white'
                : 'bg-black/35 hover:bg-black/50 backdrop-blur-md text-white'
            }`}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          {/* Centered Username when collapsed */}
          <div
            className={`min-w-0 flex-1 text-center transition-opacity duration-200 ${
              headerSolid ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            <p className="text-[16px] font-bold font-display text-white truncate px-2">
              {user.username}
            </p>
          </div>

          {/* Top-right Share & More/Settings round translucent buttons */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onShareProfile}
              aria-label="Share Profile"
              className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                headerSolid
                  ? 'bg-rivo-card/80 hover:bg-rivo-elevated text-white'
                  : 'bg-black/35 hover:bg-black/50 backdrop-blur-md text-white'
              }`}
            >
              <Share2 className="w-4 h-4" />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  if (isOwnProfile && onOpenSettings) {
                    setShowMoreMenu((prev) => !prev);
                  } else {
                    setShowMoreMenu((prev) => !prev);
                  }
                }}
                aria-label={isOwnProfile ? 'Settings & More' : 'More options'}
                className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  headerSolid
                    ? 'bg-rivo-card/80 hover:bg-rivo-elevated text-white'
                    : 'bg-black/35 hover:bg-black/50 backdrop-blur-md text-white'
                }`}
              >
                <MoreHorizontal className="w-5 h-5" />
              </button>

              {showMoreMenu && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setShowMoreMenu(false)}
                  />
                  <div className="absolute right-0 mt-2 w-52 rounded-2xl bg-rivo-card border border-rivo-border shadow-2xl py-1.5 z-50 text-sm text-white">
                    {isOwnProfile ? (
                      <>
                        {onOpenSettings && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowMoreMenu(false);
                              onOpenSettings();
                            }}
                            className="w-full min-h-[44px] px-4 flex items-center gap-3 hover:bg-rivo-elevated text-left cursor-pointer"
                          >
                            <Settings className="w-4 h-4 text-rivo-secondary" />
                            <span>Settings</span>
                          </button>
                        )}
                        {onOpenVipCenter && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowMoreMenu(false);
                              onOpenVipCenter();
                            }}
                            className="w-full min-h-[44px] px-4 flex items-center gap-3 hover:bg-rivo-elevated text-left cursor-pointer"
                          >
                            <Crown className="w-4 h-4 text-amber-400" />
                            <span>VIP Center</span>
                          </button>
                        )}
                        {onOpenWallet && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowMoreMenu(false);
                              onOpenWallet();
                            }}
                            className="w-full min-h-[44px] px-4 flex items-center gap-3 hover:bg-rivo-elevated text-left cursor-pointer"
                          >
                            <Wallet className="w-4 h-4 text-rivo-secondary" />
                            <span>Wallet</span>
                          </button>
                        )}
                        {onOpenShop && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowMoreMenu(false);
                              onOpenShop();
                            }}
                            className="w-full min-h-[44px] px-4 flex items-center gap-3 hover:bg-rivo-elevated text-left cursor-pointer"
                          >
                            <ShoppingBag className="w-4 h-4 text-rivo-secondary" />
                            <span>RIVO Shop</span>
                          </button>
                        )}
                        {onOpenVisitors && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowMoreMenu(false);
                              onOpenVisitors();
                            }}
                            className="w-full min-h-[44px] px-4 flex items-center gap-3 hover:bg-rivo-elevated text-left cursor-pointer"
                          >
                            <Users className="w-4 h-4 text-rivo-secondary" />
                            <span>Recent Visitors</span>
                          </button>
                        )}
                        {isAdmin && onOpenAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowMoreMenu(false);
                              onOpenAdmin();
                            }}
                            className="w-full min-h-[44px] px-4 flex items-center gap-3 hover:bg-rivo-elevated text-left text-rivo-secondary cursor-pointer"
                          >
                            <Shield className="w-4 h-4" />
                            <span>Admin Console</span>
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setShowMoreMenu(false);
                            onOpenSendGift({
                              recipientUid: user.uid,
                              recipientName: user.username,
                              recipientAvatar: user.avatarUrl,
                              initialTab: 'Gift',
                            });
                          }}
                          className="w-full min-h-[44px] px-4 flex items-center gap-3 hover:bg-rivo-elevated text-left cursor-pointer"
                        >
                          <Gift className="w-4 h-4 text-pink-400" />
                          <span>Send Gift</span>
                        </button>
                        {onStartChat && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowMoreMenu(false);
                              onStartChat();
                            }}
                            className="w-full min-h-[44px] px-4 flex items-center gap-3 hover:bg-rivo-elevated text-left cursor-pointer"
                          >
                            <MessageCircle className="w-4 h-4 text-rivo-secondary" />
                            <span>Send Message</span>
                          </button>
                        )}
                        {onToggleFollow && (
                          <button
                            type="button"
                            disabled={followBusy}
                            onClick={() => {
                              setShowMoreMenu(false);
                              onToggleFollow();
                            }}
                            className="w-full min-h-[44px] px-4 flex items-center gap-3 hover:bg-rivo-elevated text-left cursor-pointer"
                          >
                            <UserPlus className="w-4 h-4 text-rivo-secondary" />
                            <span>{isFollowing ? 'Remove Friend' : 'Add Friend'}</span>
                          </button>
                        )}
                        {onOpenPropose && !marriage && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowMoreMenu(false);
                              onOpenPropose();
                            }}
                            className="w-full min-h-[44px] px-4 flex items-center gap-3 hover:bg-rivo-elevated text-left cursor-pointer"
                          >
                            <Heart className="w-4 h-4 text-pink-400" />
                            <span>Propose CP</span>
                          </button>
                        )}
                        <div className="my-1 h-px bg-rivo-border/70" />
                        {onOpenReport && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowMoreMenu(false);
                              onOpenReport();
                            }}
                            className="w-full min-h-[44px] px-4 flex items-center gap-3 hover:bg-rivo-elevated text-left text-amber-300 cursor-pointer"
                          >
                            <Flag className="w-4 h-4" />
                            <span>Report User</span>
                          </button>
                        )}
                        {onToggleBlock && (
                          <button
                            type="button"
                            disabled={blockingBusy}
                            onClick={() => {
                              setShowMoreMenu(false);
                              onToggleBlock();
                            }}
                            className="w-full min-h-[44px] px-4 flex items-center gap-3 hover:bg-rivo-elevated text-left text-rose-400 cursor-pointer"
                          >
                            <Ban className="w-4 h-4" />
                            <span>Block User</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* ================================================================= */}
      {/* FULL-WIDTH COVER (~34% SCREEN HEIGHT)                             */}
      {/* ================================================================= */}
      <div
        className={`relative z-0 w-full h-[34vh] min-h-[210px] max-h-[300px] overflow-hidden bg-rivo-elevated ${
          photoProtected ? 'select-none' : ''
        }`}
        onContextMenu={photoProtected ? (e) => e.preventDefault() : undefined}
      >
        <img
          src={coverSrc}
          alt={`${user.username} cover`}
          referrerPolicy="no-referrer"
          draggable={!photoProtected}
          className={`w-full h-full object-cover will-change-transform ${
            photoProtected ? 'pointer-events-none select-none' : ''
          }`}
          style={{
            transform: `translateY(${coverCollapseOffset}px) scale(${1 + Math.min(0.08, scrollY / 1600)})`,
          }}
        />
        {/* Subtle bottom scrim into dark sheet */}
        <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-transparent to-rivo-bg/85 pointer-events-none" />

        {/* Own profile: "Edit Cover" chip (moves to top-right below icons if CP Blessing occupies bottom-right) */}
        {isOwnProfile && onEditCover && (
          <button
            type="button"
            onClick={onEditCover}
            className={`absolute right-4 z-20 min-h-[34px] px-3 rounded-full bg-black/55 hover:bg-black/70 backdrop-blur-md border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer ${
              marriage ? 'top-16' : 'bottom-10'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Edit Cover</span>
          </button>
        )}

        {/* CP Blessing Capsule at bottom-right of cover (just above sheet) ONLY when user has an active CP */}
        {marriage && (
          <div className="absolute bottom-10 right-4 z-20">
            <CoupleRingBlessingBadge
              marriageSummary={marriage}
              onOpenCoupleHome={() => {
                if (onOpenCoupleHome) onOpenCoupleHome();
              }}
            />
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* ROUNDED-TOP SHEET (z-20: above cover z-0, below top bar z-40)     */}
      {/* ================================================================= */}
      <div className="relative z-20 -mt-7 rounded-t-[28px] bg-rivo-bg border-t border-rivo-border/60 max-w-xl mx-auto overflow-visible">
        <div className="px-4 overflow-visible">
          {/* Top Header Row: 96px Corner-Fit Avatar on LEFT overlapping cover + Name/Lion Badge & Country cleanly inside dark sheet on RIGHT */}
          <div className="flex items-start gap-3 sm:gap-3.5 overflow-visible">
            <div
              className="relative shrink-0 inline-flex overflow-visible"
              style={{
                marginTop: `-${avatarFrameOverflow.effectiveOverlapTop + (avatarFrameOverflow.hasValidFrame ? avatarFrameOverflow.top : 0)}px`,
              }}
            >
              <AvatarWithFrame
                avatar={user.avatarUrl}
                name={user.username}
                frame={safeFrameId}
                vipLevel={effectiveVipLevel}
                size={96}
                reserveMargin={true}
                cornerFit={profileCornerFit}
                debugLogContext="Public Profile"
                onFrameLayout={handleAvatarFrameLayout}
                className={!avatarFrameOverflow.hasValidFrame ? 'ring-[3px] ring-rivo-bg rounded-full' : ''}
              />
              {isOwnProfile && onEditAvatar && (
                <button
                  type="button"
                  onClick={onEditAvatar}
                  aria-label="Edit profile picture"
                  style={{
                    bottom: `${(avatarFrameOverflow.hasValidFrame ? avatarFrameOverflow.bottom : 0) + 2}px`,
                    right: `${(avatarFrameOverflow.hasValidFrame ? avatarFrameOverflow.right : 0) + 2}px`,
                  }}
                  className="absolute z-40 w-8 h-8 rounded-full bg-rivo-primary hover:bg-rivo-secondary text-white border-2 border-rivo-bg flex items-center justify-center shadow-lg cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Right of Avatar: Bold Username + vertically centered Lion/VIP Badge, Country directly below */}
            <div className="flex-1 min-w-0 pt-2.5 pb-0.5 flex flex-col justify-center min-h-[68px] overflow-visible">
              {(() => {
                const hasVipColorEffect =
                  isActiveVip &&
                  (Boolean(getVipNameColorClass(user.nameColor)) ||
                    (!user.nameColor && effectiveVipLevel >= 3) ||
                    (typeof user.nameColor === 'string' &&
                      user.nameColor.trim().toUpperCase() !== '#FFFFFF' &&
                      user.nameColor.trim().length > 0));
                const showHeaderBadge = isActiveVip && effectiveVipLevel > 0;
                return (
                  <>
                    <div className="flex flex-row items-center gap-2 sm:gap-2.5 min-w-0 w-full flex-nowrap overflow-visible">
                      <h1
                        className={`m-0 text-[22px] sm:text-[24px] font-bold font-display leading-[1.15] tracking-tight text-white min-w-0 max-w-full flex-initial truncate py-[1px] ${
                          hasVipColorEffect ? '' : '[text-shadow:0_1px_4px_rgba(0,0,0,0.55)]'
                        }`}
                      >
                        <RivoUsername
                          name={user.username}
                          nameColor={user.nameColor}
                          vipLevel={effectiveVipLevel}
                          vipActive={isActiveVip}
                          className="block truncate max-w-full leading-[1.15]"
                        />
                      </h1>
                      {showHeaderBadge && (
                        <span className="inline-flex items-center justify-center shrink-0 self-center leading-none">
                          <VipBadge level={effectiveVipLevel} size={36} active={isActiveVip} />
                        </span>
                      )}
                    </div>

                    <div className="mt-1.5 flex items-center gap-1.5 text-[13px] leading-none text-rivo-silver min-w-0 max-w-full">
                      <HeaderGenderIcon gender={user.gender} />
                      <span aria-hidden="true" className="shrink-0 leading-none">
                        {countryInfo.flag}
                      </span>
                      <span className="truncate leading-snug">{countryInfo.name}</span>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>

          {/* Header Stats Row: Lv.N + Crown/Charm Badge + Charm Points aligned in one row + Optional Family Tag */}
          {(() => {
            const charmBadgeInfo = getCharmBatchInfo(user.charmLevel || 1, user.charmTier);
            const isLongCharm = charmCount >= PROFILE_UI_CONFIG.headerCharmCompactThreshold;
            const familyIcon = profile.familySummary?.iconKey;
            const familyHasImageIcon = Boolean(
              familyIcon && (familyIcon.startsWith('/') || /^https?:\/\//i.test(familyIcon))
            );
            return (
              <div className="profile-header-stats-row">
                <div className="inline-flex items-center gap-2.5 sm:gap-3 flex-nowrap shrink-0 min-w-0">
                  <span className="flex-none inline-flex items-center gap-1 text-[19px] sm:text-[20px] font-bold leading-none text-white tabular-nums whitespace-nowrap">
                    <span>Lv.{displayLevel}</span>
                    <LevelCrownIcon level={displayLevel} size={16} />
                  </span>

                  <div className="inline-flex items-center gap-1.5 sm:gap-2 flex-none">
                    <span className="h-9 sm:h-10 w-auto flex-none inline-flex items-center justify-center">
                      <img
                        src={charmBadgeInfo.path}
                        alt={`Charm tier ${charmBadgeInfo.tierLabel}`}
                        draggable={false}
                        className="h-full w-auto max-w-[60px] object-contain object-center block select-none"
                      />
                    </span>
                    <span
                      className={`${
                        isLongCharm ? 'text-[17px] sm:text-[18px]' : 'text-[19px] sm:text-[20px]'
                      } font-semibold leading-none whitespace-nowrap text-left tabular-nums text-[#F5C542] flex-none`}
                    >
                      {charmCount.toLocaleString()}
                    </span>
                  </div>
                </div>

                {profile.familySummary && (
                  <FamilyProfileTag
                    familyId={profile.familySummary.id}
                    name={profile.familySummary.name}
                    customTagLabel={profile.familySummary.customTagLabel || profile.familySummary.tag}
                    emblemId={profile.familySummary.emblemId || profile.familySummary.iconKey || undefined}
                    emblemImageUrl={
                      profile.familySummary.emblemImageUrl ||
                      (familyHasImageIcon ? familyIcon : null)
                    }
                    level={profile.familySummary.level || 1}
                    tagTier={profile.familySummary.tagTier}
                    onClick={(fid) => onOpenFamily?.(fid)}
                  />
                )}
              </div>
            );
          })()}

          {/* ID Row (clear below stats row): ID:xxxxxxxx in grey with copy icon */}
          <div className="relative z-10 flex items-center mt-0.5">
            <button
              type="button"
              onClick={handleCopyId}
              className="inline-flex items-center gap-1.5 min-h-[28px] py-1 text-[13px] leading-none font-mono-num text-rivo-muted hover:text-white transition-colors cursor-pointer"
              aria-label="Copy RIVO ID"
            >
              <span className="leading-none">ID:{cleanRivoId}</span>
              {copiedId ? (
                <Check className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5 shrink-0" />
              )}
            </button>
          </div>

          {/* =============================================================== */}
          {/* ACHIEVEMENT & ROLE TAGS (FIXED 3-COL GRID, PROPORTIONAL & CENTERED) */}
          {/* Official role tags first, then newest earned; renders nothing if 0 */}
          {/* =============================================================== */}
          {activeProfileTags.length > 0 && (
            <div
              ref={tagContainerRef}
              className="mt-3 grid grid-cols-3 gap-2 items-center justify-items-center"
            >
              {activeProfileTags.map((item) => (
                <AchievementTagImage
                  key={item.batch.id}
                  batch={item.batch}
                  slotWidth={tagSlot.width}
                  slotHeight={tagSlot.height}
                  fillSlotWidth
                  onClick={() => setSelectedProfileTag(item)}
                />
              ))}
            </div>
          )}

          {/* =============================================================== */}
          {/* PLAIN SECTIONS BELOW HEADER (20px spacing, thin dividers)       */}
          {/* Exact Order: Gift Wall -> Tags -> Guard -> Stats                */}
          {/* =============================================================== */}
          <div className="mt-5 divide-y divide-rivo-border/60">
            {/* 1) Gift Wall (rounded strip with latest received gifts and "N Gift" "N Star") */}
            <section className="py-5 first:pt-4">
              <button
                type="button"
                onClick={() => setShowGiftWallSheet(true)}
                className="w-full min-h-[44px] flex items-center justify-between text-left cursor-pointer group"
              >
                <span className="text-[16px] font-semibold text-white">Gift Wall</span>
                <span className="inline-flex items-center gap-0.5 text-[11px] font-bold tracking-wider text-rivo-muted group-hover:text-white transition-colors">
                  <span>VIEW ALL</span>
                  <ChevronRight className="w-4 h-4" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowGiftWallSheet(true)}
                className="mt-2 w-full rounded-2xl bg-rivo-card border border-rivo-border/70 hover:border-rivo-border px-3.5 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0 overflow-hidden">
                  {giftItems.length > 0 ? (
                    giftItems.slice(0, 4).map((g) => (
                      <GiftIconThumb key={g.giftId} gift={g} />
                    ))
                  ) : (
                    <div className="flex items-center gap-2 text-[13px] text-rivo-muted">
                      <div className="w-10 h-10 rounded-xl bg-rivo-elevated border border-rivo-border flex items-center justify-center shrink-0">
                        <Gift className="w-4 h-4 text-rivo-muted" />
                      </div>
                      <span>No gifts received yet</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-4 shrink-0 text-right">
                  <div>
                    <p className="text-[18px] font-bold font-mono-num leading-tight text-white tabular-nums">
                      {formatCompactCount(totalGifts)}
                    </p>
                    <p className="text-[12px] text-rivo-muted">Gift</p>
                  </div>
                  <div>
                    <p className="text-[18px] font-bold font-mono-num leading-tight text-white tabular-nums">
                      {formatCompactCount(totalStars)}
                    </p>
                    <p className="text-[12px] text-rivo-muted">Star</p>
                  </div>
                </div>
              </button>
            </section>

            {/* 2) BFF (4 cards in a row ~84x112px, CP first, sorted level desc -> newest desc, faded placeholders for empty slots, VIEW ALL >) */}
            <section className="py-5">
              <button
                type="button"
                onClick={() => setShowAllTagsSheet(true)}
                className="w-full min-h-[44px] flex items-center justify-between text-left cursor-pointer group"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[16px] font-semibold text-white">BFF</span>
                  <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#FF6BAA] font-mono-num">
                    <Heart className="w-3.5 h-3.5 fill-[#FF6BAA] text-[#FF6BAA]" />
                    <span>{totalTagsCount}</span>
                  </span>
                  <span className="text-[11px] font-medium font-mono-num text-rivo-muted truncate">
                    {bffExtendedUnlocked
                      ? 'Extended'
                      : hiddenBffTagsCount > 0
                        ? `50/50 Free · ${hiddenBffTagsCount} hidden`
                        : `${Math.min(50, totalOwnedRelationshipTags)}/50 Free`}
                  </span>
                </div>
                <span className="inline-flex items-center gap-0.5 text-[11px] font-bold tracking-wider text-rivo-muted group-hover:text-white transition-colors shrink-0">
                  <span>VIEW ALL</span>
                  <ChevronRight className="w-4 h-4" />
                </span>
              </button>

              <div className="mt-2.5 grid grid-cols-4 gap-1.5 sm:gap-2">
                {bffPreviewCards.map((entry) => (
                  <BffCrystalCard
                    key={entry.id}
                    entry={entry}
                    variant="profile"
                    onClick={() => setSelectedBffEntry(entry)}
                  />
                ))}
                {Array.from({ length: Math.max(0, 4 - bffPreviewCards.length) }, (_, idx) => (
                  <BffFadedEmptyProfileCard
                    key={`bff_faded_${idx}`}
                    isOwnProfile={isOwnProfile}
                    onClick={() => setShowAllTagsSheet(true)}
                  />
                ))}
              </div>
            </section>

            {/* 3) Guard row: "Guard" + top 3 guards' avatars + ">" opening the Guard page */}
            <section className="py-4">
              <button
                type="button"
                onClick={() => setShowGuardsSheet(true)}
                className="w-full min-h-[48px] flex items-center justify-between gap-3 text-left cursor-pointer group"
              >
                <span className="text-[16px] font-semibold text-white">Guard</span>

                <div className="flex items-center gap-2.5 shrink-0">
                  {topGuards.length > 0 ? (
                    <div className="flex items-center -space-x-2">
                      {topGuards.slice(0, 3).map((g, idx) => (
                        <div
                          key={g.entryKey || g.uid || `top_guard_${idx}`}
                          className="rounded-full ring-2 ring-rivo-bg overflow-hidden bg-rivo-card"
                        >
                          {g.isAnonymous ? (
                            <div
                              className="w-8 h-8 rounded-full bg-[#1C273B] flex items-center justify-center text-rivo-muted"
                              aria-label="Anonymous guard"
                            >
                              <Shield className="w-3.5 h-3.5" />
                            </div>
                          ) : (
                            <RivoAvatar src={g.avatarUrl} name={g.username} size={32} noRing />
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <span className="text-xs text-rivo-muted">No guards yet</span>
                  )}
                  <ChevronRight className="w-4 h-4 text-rivo-muted group-hover:text-white transition-colors" />
                </div>
              </button>
            </section>

            {/* 4) Stats */}
            <section className="py-5">
              <button
                type="button"
                onClick={() => setShowStatsSheet(true)}
                className="w-full min-h-[44px] flex items-center justify-between gap-3 text-left cursor-pointer group"
              >
                <div className="flex items-center gap-2">
                  <span className="text-[16px] font-semibold text-white">Stats</span>
                  <span className="inline-flex items-center gap-1 text-[12px] font-semibold font-mono-num text-rivo-muted">
                    <span>Lv.{displayLevel}</span>
                    <LevelCrownIcon level={displayLevel} size={12} />
                  </span>
                </div>
                <span className="inline-flex items-center gap-0.5 text-[11px] font-bold tracking-wider text-rivo-muted group-hover:text-white transition-colors">
                  <span>VIEW ALL</span>
                  <ChevronRight className="w-4 h-4" />
                </span>
              </button>

              {/* Level Points Progress Bar */}
              <div className="mt-2 rounded-xl bg-rivo-card border border-rivo-border/70 px-3.5 py-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-bold font-mono-num text-white">
                    <span>Lv.{displayLevel}</span>
                    <LevelCrownIcon level={displayLevel} size={13} />
                  </span>
                  <span className="font-mono-num text-[11px] text-rivo-silver tabular-nums">
                    {levelInfo.pointsInLevel.toLocaleString()} /{' '}
                    {levelInfo.pointsNeededForNext.toLocaleString()}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-rivo-elevated overflow-hidden">
                  <div
                    className="h-full rounded-full rivo-electric-gradient transition-all"
                    style={{
                      width: `${Math.max(0, Math.min(100, levelInfo.progressPct || 0))}%`,
                    }}
                  />
                </div>
              </div>

              <div className="mt-2 grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-rivo-card border border-rivo-border/70 px-3 py-2 text-center">
                  <p className="text-sm font-bold font-mono-num text-white tabular-nums">
                    {formatCompactCount(friendsCount)}
                  </p>
                  <p className="text-[11px] text-rivo-muted">Friends</p>
                </div>
                <div className="rounded-xl bg-rivo-card border border-rivo-border/70 px-3 py-2 text-center">
                  <p className="text-sm font-bold font-mono-num text-white tabular-nums">
                    {formatCompactCount(giftsReceivedCount)}
                  </p>
                  <p className="text-[11px] text-rivo-muted">Received</p>
                </div>
                <div className="rounded-xl bg-rivo-card border border-rivo-border/70 px-3 py-2 text-center">
                  <p className="text-sm font-bold font-mono-num text-white tabular-nums">
                    {formatCompactCount(giftsGivenCount)}
                  </p>
                  <p className="text-[11px] text-rivo-muted">Sent</p>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* STICKY BOTTOM BAR                                                 */}
      {/* Own: Edit Profile + Share                                         */}
      {/* Other (not friends): round Send Gift + Add Friend (outlined) + Message (filled) */}
      {/* Other (friends): Message + Send Gift                              */}
      {/* ================================================================= */}
      <div
        className={`fixed left-0 right-0 z-30 bg-rivo-bg/95 backdrop-blur-md border-t border-rivo-border/80 ${
          embeddedInTab ? 'bottom-[68px] lg:bottom-0 lg:left-64' : 'bottom-0'
        }`}
      >
        <div className="max-w-xl mx-auto px-4 py-3">
          {isOwnProfile ? (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={onEditProfile}
                className="h-12 rounded-full rivo-electric-gradient text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer active:scale-[0.98] transition-transform"
              >
                <Edit3 className="w-4 h-4" />
                <span>Edit Profile</span>
              </button>
              <button
                type="button"
                onClick={onShareProfile}
                className="h-12 rounded-full bg-rivo-card hover:bg-rivo-elevated border border-rivo-border text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-transform"
              >
                <Share2 className="w-4 h-4" />
                <span>Share</span>
              </button>
            </div>
          ) : isFollowing ? (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={onStartChat}
                className="h-12 rounded-full rivo-electric-gradient hover:brightness-110 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer active:scale-[0.98] transition-transform"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Message</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onOpenSendGift({
                    recipientUid: user.uid,
                    recipientName: user.username,
                    recipientAvatar: user.avatarUrl,
                    initialTab: 'Gift',
                  })
                }
                className="h-12 rounded-full bg-gradient-to-r from-pink-500 to-rose-500 hover:brightness-110 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer active:scale-[0.98] transition-transform"
              >
                <Gift className="w-4 h-4" />
                <span>Send Gift</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                aria-label="Send Gift"
                onClick={() =>
                  onOpenSendGift({
                    recipientUid: user.uid,
                    recipientName: user.username,
                    recipientAvatar: user.avatarUrl,
                    initialTab: 'Gift',
                  })
                }
                className="w-12 h-12 rounded-full bg-gradient-to-br from-pink-500 to-rose-500 hover:brightness-110 text-white flex items-center justify-center shadow-lg shrink-0 cursor-pointer active:scale-95 transition-transform"
              >
                <Gift className="w-5 h-5" />
              </button>
              <button
                type="button"
                disabled={followBusy}
                onClick={onToggleFollow}
                className="flex-1 h-12 rounded-full bg-transparent hover:bg-rivo-card border border-[#38B6FF]/75 text-[#38B6FF] text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition-all disabled:opacity-50"
              >
                <UserPlus className="w-4 h-4" />
                <span>{followBusy ? 'Adding...' : 'Add Friend'}</span>
              </button>
              <button
                type="button"
                onClick={onStartChat}
                className="flex-1 h-12 rounded-full rivo-electric-gradient hover:brightness-110 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 shadow-lg cursor-pointer active:scale-[0.98] transition-transform"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Message</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ================================================================= */}
      {/* SUB-SHEETS (ALL DARK THEME USING RIVO TOKENS)                     */}
      {/* ================================================================= */}

      {/* 1) Single Achievement / Role Tag Detail Bottom Sheet */}
      {selectedProfileTag && (
        <div
          className="fixed inset-0 z-[85] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setSelectedProfileTag(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-rivo-card border border-rivo-border p-5 space-y-4 text-white shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-rivo-muted">
                {selectedProfileTag.isOfficialRole ? 'Official Role Tag' : 'Achievement Tag'}
              </span>
              <button
                type="button"
                onClick={() => setSelectedProfileTag(null)}
                aria-label="Close"
                className="w-9 h-9 rounded-full bg-rivo-elevated hover:bg-rivo-border/60 flex items-center justify-center text-rivo-silver cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col items-center gap-2 py-1">
              <div className="max-w-full flex items-center justify-center">
                <AchievementTagImage
                  batch={selectedProfileTag.batch}
                  slotWidth={180}
                  slotHeight={180 / PROFILE_UI_CONFIG.tagSlotRatio}
                />
              </div>
              <h3 className="text-base font-bold font-display text-white text-center">
                {selectedProfileTag.batch.name}
              </h3>
            </div>

            <div className="rounded-2xl bg-rivo-bg border border-rivo-border/70 p-3.5 space-y-2.5 text-[13px]">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-rivo-muted">
                  How it was earned
                </p>
                <p className="text-rivo-silver mt-0.5 leading-relaxed">
                  {selectedProfileTag.batch.earningDetails ||
                    selectedProfileTag.batch.requirementText}
                </p>
              </div>

              <div className="h-px bg-rivo-border/60" />

              <div className="flex items-center justify-between">
                <span className="text-rivo-muted">Earned on</span>
                <span className="font-mono-num text-white font-semibold">
                  {new Date(selectedProfileTag.earnedAtMs).toLocaleDateString(undefined, {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-rivo-muted inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-rivo-secondary" />
                  <span>Status</span>
                </span>
                <span className="font-mono-num font-bold text-rivo-secondary tabular-nums">
                  {formatTagTimeLeft(selectedProfileTag.expiresAtMs, nowMs)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2) Gift Wall Sheet */}
      {showGiftWallSheet && (
        <div
          className="fixed inset-0 z-[85] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setShowGiftWallSheet(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[85vh] rounded-t-[28px] sm:rounded-[28px] bg-rivo-card border border-rivo-border flex flex-col overflow-hidden text-white shadow-2xl"
          >
            <div className="px-5 py-4 border-b border-rivo-border flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold font-display">Gift Wall</h3>
                <p className="text-xs text-rivo-muted font-mono-num">
                  {totalGifts.toLocaleString()} Gifts · {totalStars.toLocaleString()} Stars
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGiftWallSheet(false)}
                aria-label="Close"
                className="w-9 h-9 rounded-full bg-rivo-elevated flex items-center justify-center text-rivo-silver cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              {giftItems.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <Gift className="w-8 h-8 text-rivo-muted mx-auto" />
                  <p className="text-sm font-semibold text-rivo-silver">No gifts received yet</p>
                  {!isOwnProfile && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowGiftWallSheet(false);
                        onOpenSendGift({
                          recipientUid: user.uid,
                          recipientName: user.username,
                          recipientAvatar: user.avatarUrl,
                          initialTab: 'Gift',
                        });
                      }}
                      className="mt-2 min-h-[44px] px-5 rounded-full bg-gradient-to-r from-pink-500 to-rose-500 text-xs font-semibold text-white cursor-pointer"
                    >
                      Send First Gift
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2.5">
                  {giftItems.map((gift) => (
                    <div
                      key={gift.giftId}
                      className="rounded-2xl bg-rivo-bg border border-rivo-border/70 p-3 flex flex-col items-center text-center gap-1.5"
                    >
                      <GiftIconThumb gift={gift} />
                      <p className="text-xs font-semibold text-white truncate w-full">
                        {gift.giftName}
                      </p>
                      <p className="text-[11px] font-mono-num text-rivo-secondary font-bold">
                        ×{gift.totalCount.toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4) Full BFF Page ("VIEW ALL" — Floating Transparent BFF Tags Showcase) */}
      <BffFullPageModal
        open={showAllTagsSheet}
        onClose={() => setShowAllTagsSheet(false)}
        isOwnProfile={isOwnProfile}
        targetUser={{
          uid: user.uid,
          username: user.username,
          avatarUrl: user.avatarUrl,
          frameId: safeFrameId,
          vipLevel: effectiveVipLevel,
        }}
        entries={bffEntries}
        initialUnlockedSlots={user.bffUnlockedSlots}
        totalOwnedTagsCount={totalOwnedRelationshipTags}
        extendedDisplayUnlockedProp={bffExtendedUnlocked}
        friendOptions={friendOptionsForTagPicker}
        onOpenUserProfile={onOpenUserProfile}
        onOpenCoupleHome={onOpenCoupleHome}
        onOpenLevelUpGift={(opts) => {
          setShowAllTagsSheet(false);
          onOpenSendGift({
            recipientUid: opts.recipientUid,
            recipientName: opts.recipientName,
            recipientAvatar: opts.recipientAvatar,
            initialTab: opts.initialTab || 'Tags',
            initialTagId: opts.initialTagId,
          });
        }}
        onOpenVipCenter={onOpenVipCenter}
        onOpenWallet={onOpenWallet}
        onChanged={() => {
          void onRefresh();
        }}
      />

      {/* 5) Relationship Page Modal (opened directly from Profile BFF Row card tap) */}
      <BffRelationshipPageModal
        entry={selectedBffEntry}
        ownerUser={{
          uid: user.uid,
          username: user.username,
          avatarUrl: user.avatarUrl,
          frameId: safeFrameId,
          vipLevel: effectiveVipLevel,
        }}
        onClose={() => setSelectedBffEntry(null)}
        onOpenUserProfile={onOpenUserProfile}
        onOpenCoupleHome={onOpenCoupleHome}
        onOpenSendGift={(opts) => {
          setSelectedBffEntry(null);
          onOpenSendGift({
            recipientUid: opts.recipientUid,
            recipientName: opts.recipientName,
            recipientAvatar: opts.recipientAvatar,
            initialTab: opts.initialTab || 'Tags',
            initialTagId: opts.initialTagId,
          });
        }}
        onOpenWallet={onOpenWallet}
        onVisibilityChanged={() => {
          void onRefresh();
        }}
        onBroken={() => {
          setSelectedBffEntry(null);
          void onRefresh();
        }}
      />

      {/* 6) Own Profile Tag Picker Sheet */}
      {showOwnTagPicker && isOwnProfile && (
        <div
          className="fixed inset-0 z-[85] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setShowOwnTagPicker(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[85vh] rounded-t-[28px] sm:rounded-[28px] bg-rivo-card border border-rivo-border flex flex-col overflow-hidden text-white shadow-2xl"
          >
            <div className="px-5 py-4 border-b border-rivo-border flex items-center justify-between">
              <h3 className="text-base font-bold font-display">Send a Relationship Tag</h3>
              <button
                type="button"
                onClick={() => setShowOwnTagPicker(false)}
                aria-label="Close"
                className="w-9 h-9 rounded-full bg-rivo-elevated flex items-center justify-center text-rivo-silver cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <div className="grid grid-cols-4 gap-2">
                {RELATIONSHIP_TAG_DEFS.map((def) => {
                  const active = pickerSelectedTagId === def.id;
                  return (
                    <button
                      key={def.id}
                      type="button"
                      onClick={() => setPickerSelectedTagId(def.id)}
                      className={`rounded-2xl p-2 flex flex-col items-center gap-1 border cursor-pointer transition-colors ${
                        active
                          ? 'bg-rivo-primary/20 border-rivo-secondary text-white'
                          : 'bg-rivo-bg border-rivo-border text-rivo-silver'
                      }`}
                    >
                      <RelationshipTagIconSvg tagId={def.id} size={36} />
                      <span className="text-[11px] font-semibold truncate w-full text-center">
                        {def.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-rivo-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={pickerFriendSearch}
                  onChange={(e) => setPickerFriendSearch(e.target.value)}
                  placeholder="Search a friend..."
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-rivo-bg border border-rivo-border text-sm text-white placeholder:text-rivo-muted focus:outline-none focus:border-rivo-secondary"
                />
              </div>

              <div className="space-y-2">
                {filteredPickerFriends.length === 0 ? (
                  <p className="text-xs text-rivo-muted text-center py-6">
                    Visit a friend&apos;s profile to send them a relationship tag.
                  </p>
                ) : (
                  filteredPickerFriends.map((friend) => (
                    <button
                      key={friend.uid}
                      type="button"
                      onClick={() => {
                        setShowOwnTagPicker(false);
                        onOpenSendGift({
                          recipientUid: friend.uid,
                          recipientName: friend.username,
                          recipientAvatar: friend.avatarUrl,
                          initialTab: 'Tags',
                          initialTagId: pickerSelectedTagId,
                        });
                      }}
                      className="w-full min-h-[52px] px-3 py-2 rounded-2xl bg-rivo-bg border border-rivo-border/70 hover:border-rivo-secondary/50 flex items-center justify-between gap-3 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <RivoAvatar src={friend.avatarUrl} name={friend.username} size={36} />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">
                            {friend.username}
                          </p>
                          {friend.rivoId && (
                            <p className="text-[11px] font-mono-num text-rivo-muted">
                              {friend.rivoId}
                            </p>
                          )}
                        </div>
                      </div>
                      <span className="px-3 py-1.5 rounded-full rivo-electric-gradient text-xs font-semibold text-white shrink-0">
                        Send
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 7) Full-Screen Guard Page */}
      {showGuardsSheet && (
        <GuardPage
          targetUid={user.uid}
          onClose={() => setShowGuardsSheet(false)}
          onOpenUserProfile={onOpenUserProfile}
          onOpenSendGift={onOpenSendGift}
        />
      )}

      {/* 8) Stats Sheet (Holds ALL detailed stats removed from profile front page) */}
      {showStatsSheet && (
        <div
          className="fixed inset-0 z-[85] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setShowStatsSheet(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[88vh] rounded-t-[28px] sm:rounded-[28px] bg-rivo-card border border-rivo-border flex flex-col overflow-hidden text-white shadow-2xl"
          >
            <div className="px-5 py-4 border-b border-rivo-border flex items-center justify-between">
              <h3 className="text-base font-bold font-display">{user.username}&apos;s Stats</h3>
              <button
                type="button"
                onClick={() => setShowStatsSheet(false)}
                aria-label="Close"
                className="w-9 h-9 rounded-full bg-rivo-elevated flex items-center justify-center text-rivo-silver cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* User Level + Points Progress Bar */}
              <div className="rounded-2xl bg-rivo-bg border border-rivo-border/70 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-rivo-muted">
                    User Level
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 text-xs font-bold font-mono-num text-white">
                    <span>Lv.{displayLevel}</span>
                    <LevelCrownIcon level={displayLevel} size={12} />
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-rivo-elevated overflow-hidden">
                  <div
                    className="h-full rounded-full rivo-electric-gradient transition-all"
                    style={{
                      width: `${Math.max(0, Math.min(100, levelInfo.progressPct || 0))}%`,
                    }}
                  />
                </div>
                <p className="text-xs font-mono-num text-rivo-silver">
                  {levelInfo.pointsInLevel.toLocaleString()} / {levelInfo.pointsNeededForNext.toLocaleString()} pts ·{' '}
                  {levelInfo.pointsRemainingToNext.toLocaleString()} to Lv.{displayLevel + 1}
                </p>
              </div>

              {/* Charm & VIP Summary */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-rivo-bg border border-rivo-border/70 p-3.5 space-y-2">
                  <span className="text-[11px] uppercase tracking-wider text-rivo-muted block">
                    Charm
                  </span>
                  <div className="flex items-center gap-2">
                    <RivoCharmBadge
                      batch={user.charmLevel || 1}
                      tier={user.charmTier}
                      size="sm"
                    />
                    <span className="text-base font-bold font-mono-num text-white tabular-nums">
                      {charmCount.toLocaleString()}
                    </span>
                  </div>
                </div>

                <div className="rounded-2xl bg-rivo-bg border border-rivo-border/70 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] uppercase tracking-wider text-rivo-muted">
                      VIP Status
                    </span>
                    {isOwnProfile && onOpenVipCenter && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowStatsSheet(false);
                          onOpenVipCenter();
                        }}
                        className="text-[11px] font-semibold text-rivo-secondary cursor-pointer"
                      >
                        Center
                      </button>
                    )}
                  </div>
                  {isActiveVip && effectiveVipLevel > 0 ? (
                    <div className="flex items-center gap-2">
                      <VipBadge level={effectiveVipLevel} size={28} active={isActiveVip} />
                      <span className="text-xs font-mono-num text-rivo-silver">
                        {(user.vipPoints || 0).toLocaleString()} pts
                      </span>
                    </div>
                  ) : (
                    <p className="text-xs text-rivo-muted">No active VIP plan</p>
                  )}
                </div>
              </div>

              {/* Community & Gift Counters */}
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { label: 'Friends', value: friendsCount },
                  { label: 'Following', value: followingCount },
                  { label: 'Gifts Received', value: giftsReceivedCount },
                  { label: 'Gifts Given', value: giftsGivenCount },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-2xl bg-rivo-bg border border-rivo-border/70 px-3.5 py-3 flex items-center justify-between"
                  >
                    <span className="text-xs text-rivo-muted">{stat.label}</span>
                    <span className="text-sm font-bold font-mono-num text-white tabular-nums">
                      {stat.value.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>

              {/* Couple / Love Points (if married) */}
              {marriage && (
                <button
                  type="button"
                  onClick={() => {
                    setShowStatsSheet(false);
                    if (onOpenCoupleHome) onOpenCoupleHome();
                  }}
                  className="w-full rounded-2xl bg-rivo-bg border border-pink-400/35 px-4 py-3 flex items-center justify-between text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <Sparkles className="w-4 h-4 text-pink-400" />
                    <div>
                      <p className="text-xs font-bold text-white">
                        CP with {marriage.partner?.username || 'Partner'}
                      </p>
                      <p className="text-[11px] text-rivo-muted font-mono-num">
                        Love Lv.{marriage.loveLevel || 1} · {(marriage.lovePoints || 0).toLocaleString()} Love pts
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-rivo-muted" />
                </button>
              )}

              {/* Owned Rooms if any */}
              {profile.ownedRooms && profile.ownedRooms.length > 0 && (
                <div className="rounded-2xl bg-rivo-bg border border-rivo-border/70 p-3.5 space-y-2">
                  <p className="text-[11px] uppercase tracking-wider text-rivo-muted">
                    Owned Rooms ({profile.ownedRooms.length})
                  </p>
                  <div className="space-y-1.5">
                    {profile.ownedRooms.slice(0, 3).map((room) => (
                      <button
                        key={room.id}
                        type="button"
                        onClick={() => {
                          setShowStatsSheet(false);
                          if (onOpenRoom) onOpenRoom(room.id);
                        }}
                        className="w-full flex items-center justify-between gap-2 py-1.5 text-left hover:text-rivo-secondary cursor-pointer"
                      >
                        <span className="text-xs font-semibold truncate">{room.title}</span>
                        <span className="text-[11px] font-mono-num text-rivo-muted shrink-0">
                          {room.participantCount} online
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Wallet & Own-Profile Shortcuts */}
              {isOwnProfile && (
                <div className="rounded-2xl bg-rivo-bg border border-rivo-border/70 p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-rivo-muted">Wallet Balance</span>
                    <span className="inline-flex items-center gap-1.5 text-sm font-bold font-mono-num text-amber-300">
                      <CoinIcon size="xs" />
                      <span>{(walletBalance ?? 0).toLocaleString()}</span>
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {onOpenWallet && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowStatsSheet(false);
                          onOpenWallet();
                        }}
                        className="h-10 rounded-xl bg-rivo-elevated border border-rivo-border text-xs font-semibold text-white cursor-pointer"
                      >
                        Wallet
                      </button>
                    )}
                    {onOpenShop && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowStatsSheet(false);
                          onOpenShop();
                        }}
                        className="h-10 rounded-xl bg-rivo-elevated border border-rivo-border text-xs font-semibold text-white cursor-pointer"
                      >
                        Shop
                      </button>
                    )}
                    {onOpenVisitors && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowStatsSheet(false);
                          onOpenVisitors();
                        }}
                        className="h-10 rounded-xl bg-rivo-elevated border border-rivo-border text-xs font-semibold text-white cursor-pointer"
                      >
                        Visitors
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (embeddedInTab) {
    return contentInner;
  }

  return (
    <div
      ref={scrollContainerRef}
      className="h-full w-full overflow-y-auto overscroll-y-contain bg-rivo-bg"
    >
      {contentInner}
    </div>
  );
};
