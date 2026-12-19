import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  BarChart3,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Crown,
  Download,
  Eye,
  Gift,
  Heart,
  Image as ImageIcon,
  KeyRound,
  Laptop,
  LifeBuoy,
  Lock,
  LogOut,
  MessageSquarePlus,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Trash2,
  Unlock,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { AvatarWithFrame, type AvatarFrameLayoutMetrics } from './AvatarWithFrame';
import { RivoUsername } from './RivoBrand';
import { RivoCharmShowcase } from './RivoBadges';
import { VipBadge } from './VipBadge';
import { CollectibleMedalArt } from './CollectibleMedalArt';
import { usePWAInstall } from './PWAComponents';
import type { CharmTier, CollectibleBadgePreview, UserGender } from '../types/rivo';
import {
  addTodayUsageMinutes,
  getTodayUsageMinutes,
  loadParentalRules,
  saveParentalRules,
  type ParentalControlRules,
} from '../lib/parentalControl';

export const RIVO_APP_VERSION = 'v1.4.0';
export const RIVO_APP_BUILD = 'Build 140';
export const RIVO_ANDROID_SIZE = '24.8 MB';

export interface MeHubScreenProps {
  loading: boolean;
  showBackButton?: boolean;
  uid: string;
  rivoId: string;
  username: string;
  nameColor?: string | null;
  avatarUrl?: string | null;
  coverImageUrl?: string | null;
  frameId?: string | null;
  gender?: UserGender;
  age?: number | null;
  charmPoints: number;
  charmLevel: number;
  charmTier: CharmTier;
  vipLevel?: number;
  hasActiveVip?: boolean;
  newVisitorsCount: number;
  latestLitBadges: CollectibleBadgePreview[];
  photoProtectionEnabled: boolean;
  photoProtectionSaving?: boolean;
  isAdmin: boolean;
  onBack?: () => void;
  onEditCover: () => void;
  onEditAvatar: () => void;
  onCopyRivoId: (idText: string) => void;
  onOpenFullProfile: () => void;
  onOpenMyHome: () => void;
  onOpenVip: () => void;
  onOpenShop: () => void;
  onOpenWallet: () => void;
  onOpenFamily: () => void;
  onOpenMoments: () => void;
  onOpenStats: () => void;
  onOpenVisitors: () => void;
  onOpenInvite: () => void;
  onOpenBadge: () => void;
  onOpenContributions: () => void;
  onOpenHelp: () => void;
  onTogglePhotoProtection: () => void;
  onSignOutOtherDevices: () => Promise<void>;
  onOpenDeleteAccount: () => void;
  onClearCache: () => Promise<string>;
  onOpenSettings: () => void;
  onOpenAdmin?: () => void;
  onOpenCreateGift?: () => void;
  onOpenMyGifts?: () => void;
}

interface MeListRowProps {
  icon: React.ReactNode;
  iconBg: string;
  title: string;
  subtitle: string;
  rightSlot?: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}

function MeListRow({
  icon,
  iconBg,
  title,
  subtitle,
  rightSlot,
  onClick,
  disabled,
}: MeListRowProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="w-full h-16 px-4 flex items-center justify-between gap-3 text-left hover:bg-[#152133] active:bg-[#19283D] transition-colors cursor-pointer disabled:opacity-60"
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <span
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconBg}`}
        >
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-white leading-tight truncate">{title}</p>
          <p className="text-[12px] text-[#91A1B5] leading-snug truncate mt-0.5">{subtitle}</p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {rightSlot}
        <ChevronRight className="w-4 h-4 text-[#6B7E95] shrink-0" />
      </div>
    </button>
  );
}

export function MeHubSkeleton() {
  return (
    <div className="w-full max-w-[430px] sm:max-w-xl mx-auto space-y-4 animate-pulse" aria-hidden="true">
      {/* Top Bar */}
      <div className="h-12 flex items-center justify-between">
        <div className="w-12 h-6 rounded-lg bg-[#152133]" />
        <div className="w-10 h-10 rounded-full bg-[#152133]" />
      </div>

      {/* Cover + Profile Identity */}
      <div className="rounded-2xl bg-[#111A28] border border-[#24364A] overflow-hidden">
        <div className="h-[136px] bg-gradient-to-r from-[#9B6BFF]/25 via-[#C855A5]/20 to-[#FF6BAA]/25" />
        <div className="px-4 pb-4 -mt-12 flex items-end gap-4">
          <div className="w-24 h-24 rounded-full bg-[#152133] border-4 border-[#111A28] shrink-0" />
          <div className="flex-1 min-w-0 pt-12 space-y-2">
            <div className="h-5 w-36 rounded-md bg-[#1C2A40]" />
            <div className="h-3.5 w-28 rounded-md bg-[#152133]" />
            <div className="h-6 w-24 rounded-full bg-[#152133]" />
          </div>
        </div>
      </div>

      {/* 4 Round Shortcuts */}
      <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 grid grid-cols-4 gap-2 h-[108px] items-center">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex flex-col items-center gap-2">
            <div className="w-12 h-12 rounded-full bg-[#1C2A40]" />
            <div className="h-3 w-12 rounded bg-[#152133]" />
          </div>
        ))}
      </div>

      {/* FAMILY */}
      <div className="space-y-2">
        <div className="h-3 w-14 rounded bg-[#152133] ml-1" />
        <div className="rounded-2xl bg-[#111A28] border border-[#24364A] h-16 px-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#1C2A40]" />
          <div className="space-y-1.5 flex-1">
            <div className="h-3.5 w-28 rounded bg-[#1C2A40]" />
            <div className="h-3 w-48 rounded bg-[#152133]" />
          </div>
        </div>
      </div>

      {/* ACTIVITY */}
      <div className="space-y-2">
        <div className="h-3 w-16 rounded bg-[#152133] ml-1" />
        <div className="rounded-2xl bg-[#111A28] border border-[#24364A] divide-y divide-[#24364A]/65 overflow-hidden">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 px-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#1C2A40]" />
              <div className="space-y-1.5 flex-1">
                <div className="h-3.5 w-24 rounded bg-[#1C2A40]" />
                <div className="h-3 w-40 rounded bg-[#152133]" />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* MORE */}
      <div className="space-y-2">
        <div className="h-3 w-12 rounded bg-[#152133] ml-1" />
        <div className="rounded-2xl bg-[#111A28] border border-[#24364A] divide-y divide-[#24364A]/65 overflow-hidden">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-16 px-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#1C2A40]" />
              <div className="space-y-1.5 flex-1">
                <div className="h-3.5 w-32 rounded bg-[#1C2A40]" />
                <div className="h-3 w-44 rounded bg-[#152133]" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function MeHubScreen({
  loading,
  showBackButton = false,
  rivoId,
  username,
  nameColor,
  avatarUrl,
  coverImageUrl,
  frameId,
  gender,
  age,
  charmPoints,
  charmLevel,
  charmTier,
  vipLevel = 0,
  hasActiveVip = false,
  newVisitorsCount,
  latestLitBadges,
  photoProtectionEnabled,
  photoProtectionSaving = false,
  isAdmin,
  onBack,
  onEditCover,
  onEditAvatar,
  onCopyRivoId,
  onOpenFullProfile,
  onOpenMyHome,
  onOpenVip,
  onOpenShop,
  onOpenWallet,
  onOpenFamily,
  onOpenMoments,
  onOpenStats,
  onOpenVisitors,
  onOpenInvite,
  onOpenBadge,
  onOpenContributions,
  onOpenHelp,
  onTogglePhotoProtection,
  onSignOutOtherDevices,
  onOpenDeleteAccount,
  onClearCache,
  onOpenSettings,
  onOpenAdmin,
  onOpenCreateGift,
  onOpenMyGifts,
}: MeHubScreenProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [copiedId, setCopiedId] = useState(false);
  const [signingOutOthers, setSigningOutOthers] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheSubtitle, setCacheSubtitle] = useState('Free up temporary app data');
  const [showDownloadSheet, setShowDownloadSheet] = useState(false);
  const identityCardRef = useRef<HTMLDivElement | null>(null);
  const [identityCardWidth, setIdentityCardWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.max(300, Math.min(window.innerWidth - 24, 576)) : 360
  );

  useEffect(() => {
    const el = identityCardRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setIdentityCardWidth(w);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const meCornerFit = useMemo(
    () => ({
      minLeft: 16,
      baseLeft: 16,
      desiredOverlapTop: 28,
      // Cover is 124px tall below the top bar; keep >= 8px inside cover & strictly below top bar
      maxArtAboveSheet: 116,
      // Reserve 16px left + 16px right + 12px gap + >=148px for Name + VIP badge even on 360px
      maxTotalWidth: Math.max(120, identityCardWidth - 192),
    }),
    [identityCardWidth]
  );

  const [frameOverflow, setFrameOverflow] = useState<{
    hasValidFrame: boolean;
    top: number;
    right: number;
    bottom: number;
    left: number;
    effectiveOverlapTop: number;
  }>({ hasValidFrame: false, top: 0, right: 0, bottom: 0, left: 0, effectiveOverlapTop: 28 });

  const handleFrameLayout = useCallback((metrics: AvatarFrameLayoutMetrics) => {
    const next = {
      hasValidFrame: metrics.hasValidFrame,
      top: metrics.hasValidFrame ? Math.max(0, metrics.overflowTop) : 0,
      right: metrics.hasValidFrame ? Math.max(0, metrics.overflowRight) : 0,
      bottom: metrics.hasValidFrame ? Math.max(0, metrics.overflowBottom) : 0,
      left: metrics.hasValidFrame ? Math.max(0, metrics.overflowLeft) : 0,
      effectiveOverlapTop: metrics.effectiveOverlapTop,
    };
    setFrameOverflow((prev) =>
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

  if (loading) {
    return <MeHubSkeleton />;
  }

  const isActiveVip = Boolean(hasActiveVip && vipLevel > 0);
  const effectiveVipLevel = isActiveVip ? vipLevel : 0;
  const resolvedVipNameColor = isActiveVip
    ? nameColor && nameColor !== '#FFFFFF'
      ? nameColor
      : 'vip_metallic_gold'
    : undefined;
  const cleanShortId = (rivoId || '').replace(/^@+/, '');
  const genderMeta =
    gender === 'MALE'
      ? { symbol: '♂', tone: 'bg-sky-500/15 text-sky-300 border-sky-400/30' }
      : gender === 'FEMALE'
        ? { symbol: '♀', tone: 'bg-pink-500/15 text-pink-300 border-pink-400/30' }
        : gender === 'NON_BINARY'
          ? { symbol: '✦', tone: 'bg-violet-500/15 text-violet-300 border-violet-400/30' }
          : null;
  const hasAge = typeof age === 'number' && Number.isFinite(age) && age > 0;
  const topThreeBadges = (latestLitBadges || []).slice(0, 3);

  const handleCopyId = () => {
    if (!cleanShortId) return;
    onCopyRivoId(cleanShortId);
    setCopiedId(true);
    window.setTimeout(() => setCopiedId(false), 1800);
  };

  const handleClearCacheClick = async () => {
    if (clearingCache) return;
    setClearingCache(true);
    try {
      const msg = await onClearCache();
      setCacheSubtitle(msg || 'Cache cleared');
    } finally {
      setClearingCache(false);
    }
  };

  const handleDownloadAppClick = async () => {
    if (isInstallable) {
      const installed = await install();
      if (!installed) {
        setShowDownloadSheet(true);
      }
      return;
    }
    setShowDownloadSheet(true);
  };

  const SHORTCUTS = [
    {
      id: 'cp_life',
      label: 'CP Life',
      icon: Heart,
      circleBg: 'bg-pink-500/15 border-pink-400/30 text-[#FF6BAA]',
      showCrownMark: false,
      onClick: onOpenMyHome,
    },
    {
      id: 'vip_center',
      label: 'VIP Center',
      icon: Crown,
      circleBg: 'bg-amber-500/15 border-amber-400/30 text-[#F5C451]',
      showCrownMark: Boolean(hasActiveVip && vipLevel > 0),
      onClick: onOpenVip,
    },
    {
      id: 'shop',
      label: 'Shop',
      icon: ShoppingBag,
      circleBg: 'bg-violet-500/15 border-violet-400/30 text-[#B48BFF]',
      showCrownMark: false,
      onClick: onOpenShop,
    },
    {
      id: 'wallet',
      label: 'Wallet',
      icon: Wallet,
      circleBg: 'bg-sky-500/15 border-sky-400/30 text-[#38B6FF]',
      showCrownMark: false,
      onClick: onOpenWallet,
    },
  ];

  return (
    <div className="w-full max-w-[430px] sm:max-w-xl mx-auto space-y-4">
      {/* 1. TOP BAR (z-30: always above cover z-0 and avatar frame z-20) */}
      <header className="relative z-30 h-12 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {showBackButton && onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="w-10 h-10 -ml-1 rounded-full bg-[#111A28] hover:bg-[#17253B] border border-[#24364A] flex items-center justify-center text-[#C7D0DA] hover:text-white transition-colors shrink-0 cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
          <h1 className="font-display text-[20px] font-bold not-italic text-white tracking-tight">
            Me
          </h1>
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Settings"
          className="w-10 h-10 rounded-full bg-[#111A28] hover:bg-[#17253B] border border-[#24364A] flex items-center justify-center text-[#C7D0DA] hover:text-white transition-colors shrink-0 cursor-pointer"
        >
          <Settings className="w-[18px] h-[18px]" />
        </button>
      </header>

      {/* 2. SOFT GRADIENT COVER + PROFILE IDENTITY CARD */}
      <section
        ref={identityCardRef}
        className="relative rounded-2xl bg-[#111A28] border border-[#24364A] overflow-visible shadow-[0_10px_28px_rgba(0,0,0,0.34)]"
      >
        {/* Soft Purple-to-Pink Glow Cover sitting behind card top (z-0 sibling, never wraps avatar) */}
        <div className="relative z-0 h-[124px] w-full rounded-t-2xl overflow-hidden bg-gradient-to-br from-[#6B3FA0] via-[#A84E9C] to-[#FF6BAA]">
          {coverImageUrl ? (
            <img
              src={coverImageUrl}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover opacity-55"
            />
          ) : null}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-br from-[#9B6BFF]/65 via-[#C458A8]/45 to-[#FF6BAA]/65"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#111A28] via-[#111A28]/45 to-transparent"
          />

          {/* Small Camera Button at the Right to Change Cover */}
          <button
            type="button"
            onClick={onEditCover}
            aria-label="Change cover photo"
            className="absolute top-3 right-3 z-20 w-9 h-9 rounded-full bg-[#070A10]/65 hover:bg-[#070A10]/85 backdrop-blur-md border border-white/20 flex items-center justify-center text-white transition-colors cursor-pointer"
          >
            <Camera className="w-4 h-4" />
          </button>
        </div>

        {/* Profile Identity Row (z-20: above cover z-0, below top bar z-30) — Corner Fit + Name vertically centered at right overflow + 12px */}
        <div className="relative z-20 px-4 pb-4 overflow-visible">
          <div className="flex items-start gap-3 overflow-visible">
            {/* 96px Avatar with Equipped Frame reserving exact 4-sided opaque overflow margins + Corner Fit */}
            <div
              className="relative shrink-0 inline-flex overflow-visible"
              style={{
                marginTop: `-${frameOverflow.effectiveOverlapTop + frameOverflow.top}px`,
              }}
            >
              <button
                type="button"
                onClick={onOpenFullProfile}
                aria-label="Open full public profile"
                className="inline-flex overflow-visible focus:outline-none cursor-pointer"
              >
                <AvatarWithFrame
                  avatar={avatarUrl}
                  name={username}
                  frame={frameId}
                  vipLevel={effectiveVipLevel}
                  size={96}
                  reserveMargin={true}
                  cornerFit={meCornerFit}
                  debugLogContext="Me Header"
                  onFrameLayout={handleFrameLayout}
                  className={!frameOverflow.hasValidFrame ? 'ring-4 ring-[#111A28] bg-[#111A28] rounded-full' : ''}
                />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditAvatar();
                }}
                aria-label="Change profile photo"
                style={{
                  bottom: `${frameOverflow.bottom + 2}px`,
                  right: `${frameOverflow.right + 2}px`,
                }}
                className="absolute z-40 w-7 h-7 rounded-full bg-[#152133] hover:bg-[#1E2E47] border-2 border-[#111A28] text-white flex items-center justify-center shadow-md cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Info Block: sits neatly inside the dark card to the right of the avatar */}
            <div className="min-w-0 flex-1 space-y-1.5 pt-2">
              {/* Name (ellipsis before badge) + VIP Badge vertically centered on exact horizontal line */}
              <div className="flex flex-row items-center gap-2 min-w-0 w-full flex-nowrap overflow-visible">
                <button
                  type="button"
                  onClick={onOpenFullProfile}
                  className="min-w-0 max-w-full flex-initial text-left focus:outline-none cursor-pointer group inline-flex items-center"
                >
                  <h2 className="m-0 font-display text-[20px] font-bold not-italic text-white leading-[1.15] py-[1px] truncate">
                    <RivoUsername
                      name={username}
                      nameColor={resolvedVipNameColor}
                      vipLevel={effectiveVipLevel}
                      vipActive={isActiveVip}
                      className="block truncate max-w-full leading-[1.15]"
                    />
                  </h2>
                </button>
                {isActiveVip && effectiveVipLevel > 0 && (
                  <span className="inline-flex items-center justify-center shrink-0 self-center leading-none">
                    <VipBadge level={effectiveVipLevel} size={34} active={isActiveVip} />
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                <div className="inline-flex items-center gap-1 text-[12px] font-mono-num text-[#91A1B5] min-w-0 max-w-full">
                  <span className="truncate">@{cleanShortId}</span>
                  <button
                    type="button"
                    onClick={handleCopyId}
                    aria-label="Copy RIVO ID"
                    className="w-6 h-6 shrink-0 rounded-md hover:bg-[#152133] inline-flex items-center justify-center text-[#91A1B5] hover:text-white transition-colors cursor-pointer"
                  >
                    {copiedId ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {(genderMeta || hasAge) && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold leading-none shrink-0 ${
                      genderMeta?.tone || 'bg-[#152133] text-[#C7D0DA] border-[#24364A]'
                    }`}
                  >
                    {genderMeta ? <span>{genderMeta.symbol}</span> : null}
                    {hasAge ? <span className="font-mono-num">{age}</span> : null}
                  </span>
                )}
              </div>

              {/* Charm Badge + Centered Level + Compact Charm Count (Box-Free) */}
              <div className="pt-1.5">
                <button
                  type="button"
                  onClick={onOpenFullProfile}
                  className="inline-flex items-center py-0.5 bg-transparent hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C542]/60 rounded-lg"
                >
                  <RivoCharmShowcase
                    charmLevel={charmLevel}
                    charmPoints={charmPoints}
                    charmTier={charmTier}
                    variant="me"
                  />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. SHORTCUT CARD — 4 ROUND ICON BUTTONS */}
      <section
        aria-label="Quick Shortcuts"
        className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 grid grid-cols-4 gap-2"
      >
        {SHORTCUTS.map((sc) => {
          const Icon = sc.icon;
          return (
            <button
              key={sc.id}
              type="button"
              onClick={sc.onClick}
              className="flex flex-col items-center justify-center gap-2 py-1 rounded-xl hover:bg-[#152133] active:scale-[0.97] transition-all cursor-pointer"
            >
              <span
                className={`relative w-12 h-12 rounded-full border flex items-center justify-center ${sc.circleBg}`}
              >
                <Icon className="w-5 h-5" strokeWidth={2} />
                {sc.showCrownMark && (
                  <span
                    aria-label="Active VIP"
                    className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-gradient-to-br from-[#FFD966] to-[#E59A1B] border-2 border-[#111A28] flex items-center justify-center shadow"
                  >
                    <Crown className="w-2.5 h-2.5 text-[#1A1204]" strokeWidth={2.5} />
                  </span>
                )}
              </span>
              <span className="text-[12px] font-medium text-[#C7D0DA] leading-tight text-center truncate max-w-full">
                {sc.label}
              </span>
            </button>
          );
        })}
      </section>

      {/* 4. SECTION: FAMILY */}
      <section className="space-y-2">
        <h3 className="px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#91A1B5]">
          FAMILY
        </h3>
        <div className="rounded-2xl bg-[#111A28] border border-[#24364A] overflow-hidden divide-y divide-[#24364A]/65">
          <MeListRow
            icon={<Users className="w-5 h-5 text-[#FF6BAA]" />}
            iconBg="bg-[#FF6BAA]/15"
            title="Join a Family"
            subtitle="Find your community or create your own"
            onClick={onOpenFamily}
          />
        </div>
      </section>

      {/* 5. SECTION: ACTIVITY (All 10 Activity options consolidated, zero duplicates) */}
      <section className="space-y-2">
        <h3 className="px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#91A1B5]">
          ACTIVITY
        </h3>
        <div className="rounded-2xl bg-[#111A28] border border-[#24364A] overflow-hidden divide-y divide-[#24364A]/65">
          <MeListRow
            icon={<ImageIcon className="w-5 h-5 text-[#38B6FF]" />}
            iconBg="bg-[#38B6FF]/15"
            title="My Moments"
            subtitle="Share your journey"
            onClick={onOpenMoments}
          />
          <MeListRow
            icon={<BarChart3 className="w-5 h-5 text-[#9B6BFF]" />}
            iconBg="bg-[#9B6BFF]/15"
            title="My Stats"
            subtitle="Your level, points and records"
            onClick={onOpenStats}
          />
          <MeListRow
            icon={<Eye className="w-5 h-5 text-amber-400" />}
            iconBg="bg-amber-400/15"
            title="Visitors"
            subtitle="See who visited your profile"
            rightSlot={
              newVisitorsCount > 0 ? (
                <span className="text-[12px] font-semibold text-[#FF8A2B] whitespace-nowrap">
                  {newVisitorsCount} new
                </span>
              ) : null
            }
            onClick={onOpenVisitors}
          />
          <MeListRow
            icon={<Award className="w-5 h-5 text-[#F5C451]" />}
            iconBg="bg-[#F5C451]/15"
            title="My Achievements / Badges"
            subtitle="Collect and light up badges"
            rightSlot={
              topThreeBadges.length > 0 ? (
                <span className="inline-flex items-center gap-1" aria-label="Latest lit badges">
                  {topThreeBadges.map((b) => (
                    <CollectibleMedalArt
                      key={`${b.id}_${b.tier}`}
                      badgeId={b.id}
                      name={b.name}
                      tier={b.tier}
                      isLit={true}
                      isEventBadge={Boolean(b.isEventBadge)}
                      iconKey={b.iconKey}
                      accentHex={b.accentHex}
                      imageUrl={b.imageUrl}
                      size={28}
                      showLockWhenUnlit={false}
                      showGlow={false}
                    />
                  ))}
                </span>
              ) : null
            }
            onClick={onOpenBadge}
          />
          <MeListRow
            icon={<UserPlus className="w-5 h-5 text-emerald-400" />}
            iconBg="bg-emerald-400/15"
            title="Invite Friends"
            subtitle="Share RIVO & earn rewards"
            onClick={onOpenInvite}
          />
          <MeListRow
            icon={<MessageSquarePlus className="w-5 h-5 text-pink-400" />}
            iconBg="bg-pink-400/15"
            title="Contribution"
            subtitle="Suggestion box"
            onClick={onOpenContributions}
          />
          <MeListRow
            icon={<LifeBuoy className="w-5 h-5 text-sky-400" />}
            iconBg="bg-sky-400/15"
            title="Help and Support"
            subtitle="FAQ and chat with the RIVO team"
            onClick={onOpenHelp}
          />
          <MeListRow
            icon={<ShieldCheck className="w-5 h-5 text-cyan-400" />}
            iconBg="bg-cyan-400/15"
            title="Photo Protection"
            subtitle="Protect your profile photos"
            disabled={photoProtectionSaving}
            rightSlot={
              <span
                className={`text-[12px] font-semibold ${
                  photoProtectionEnabled ? 'text-emerald-400' : 'text-[#91A1B5]'
                }`}
              >
                {photoProtectionSaving ? '...' : photoProtectionEnabled ? 'ON' : 'Off'}
              </span>
            }
            onClick={onTogglePhotoProtection}
          />
          <MeListRow
            icon={<ShieldCheck className="w-5 h-5 text-indigo-400" />}
            iconBg="bg-indigo-400/15"
            title="Sign out of other devices"
            subtitle={signingOutOthers ? 'Signing out other devices...' : 'Keep only this device active'}
            disabled={signingOutOthers}
            onClick={() => {
              if (signingOutOthers) return;
              setSigningOutOthers(true);
              void onSignOutOtherDevices().finally(() => setSigningOutOthers(false));
            }}
          />
          <MeListRow
            icon={<ShieldAlert className="w-5 h-5 text-red-400" />}
            iconBg="bg-red-500/15"
            title="Delete account"
            subtitle="Permanently delete your RIVO account"
            onClick={onOpenDeleteAccount}
          />
          <MeListRow
            icon={<Trash2 className="w-5 h-5 text-slate-300" />}
            iconBg="bg-slate-400/15"
            title="Clear Cache"
            subtitle={clearingCache ? 'Clearing temporary files...' : cacheSubtitle}
            disabled={clearingCache}
            onClick={() => void handleClearCacheClick()}
          />
        </div>
      </section>

      {/* 6. SECTION: MORE (Non-duplicate platform & creator tools only) */}
      {(!isInstalled || Boolean(isAdmin && onOpenAdmin) || Boolean(onOpenCreateGift) || Boolean(onOpenMyGifts)) && (
        <section className="space-y-2">
          <h3 className="px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#91A1B5]">
            MORE
          </h3>
          <div className="rounded-2xl bg-[#111A28] border border-[#24364A] overflow-hidden divide-y divide-[#24364A]/65">
            {!isInstalled && (
              <MeListRow
                icon={<Download className="w-5 h-5 text-[#FF6BAA]" />}
                iconBg="bg-gradient-to-br from-[#FF6BAA]/20 to-[#9B6BFF]/20"
                title="Download App"
                subtitle={`Android ${RIVO_APP_VERSION} (${RIVO_APP_BUILD}) · ${RIVO_ANDROID_SIZE}`}
                onClick={() => void handleDownloadAppClick()}
              />
            )}
            {onOpenCreateGift && (
              <MeListRow
                icon={<Sparkles className="w-5 h-5 text-[#FF6BAA]" />}
                iconBg="bg-gradient-to-br from-[#FF6BAA]/20 to-[#9B6BFF]/20"
                title="Create a Gift"
                subtitle="Design a gift for the community"
                onClick={onOpenCreateGift}
              />
            )}
            {onOpenMyGifts && (
              <MeListRow
                icon={<Gift className="w-5 h-5 text-[#B48BFF]" />}
                iconBg="bg-[#9B6BFF]/15"
                title="My Gifts"
                subtitle="Your submitted gifts & review status"
                onClick={onOpenMyGifts}
              />
            )}
            {isAdmin && onOpenAdmin && (
              <MeListRow
                icon={<Shield className="w-5 h-5 text-[#38B6FF]" />}
                iconBg="bg-[#087FFF]/20"
                title="Admin Console"
                subtitle="Platform moderation & controls"
                onClick={onOpenAdmin}
              />
            )}
          </div>
        </section>
      )}

      {/* 7. QUIET VERSION FOOTER */}
      <footer className="pt-2 pb-4 text-center">
        <p className="text-[11px] font-mono-num text-[#6B7E95]">
          RIVO {RIVO_APP_VERSION} · {RIVO_APP_BUILD}
        </p>
      </footer>

      {/* Download / Install App Sheet (Browser Only) */}
      {showDownloadSheet && !isInstalled && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
          onClick={() => setShowDownloadSheet(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#FF6BAA] to-[#9B6BFF] text-white flex items-center justify-center shrink-0">
                  <Download className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-white">Install RIVO App</h3>
                  <p className="text-xs text-[#91A1B5]">
                    Android {RIVO_APP_VERSION} ({RIVO_APP_BUILD}) · {RIVO_ANDROID_SIZE}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDownloadSheet(false)}
                aria-label="Close"
                className="w-8 h-8 rounded-full bg-[#152133] hover:bg-[#1E2E47] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-4 space-y-2 text-xs text-[#C7D0DA]">
                <p className="font-semibold text-white">Install on iPhone / iPad:</p>
                <p>1. Tap the Share icon at the bottom of Safari.</p>
                <p>2. Scroll down and select &ldquo;Add to Home Screen&rdquo;.</p>
                <p>3. Tap &ldquo;Add&rdquo; to launch RIVO fullscreen.</p>
              </div>
            ) : (
              <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-4 space-y-2 text-xs text-[#C7D0DA]">
                <p className="font-semibold text-white">Install on Android / Desktop Browser:</p>
                <p>1. Open your browser menu (⋮) in the top corner.</p>
                <p>2. Tap &ldquo;Install app&rdquo; or &ldquo;Add to Home screen&rdquo;.</p>
                <p>3. Launch RIVO from your home screen with fullscreen voice rooms.</p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowDownloadSheet(false)}
              className="w-full h-11 rounded-xl bg-gradient-to-r from-[#FF6BAA] to-[#9B6BFF] text-white text-sm font-bold cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================ */
/* PARENTAL CONTROL MODE SUB-SCREEN                                             */
/* ============================================================================ */

interface ParentalControlScreenProps {
  uid: string;
  enabled: boolean;
  onBack: () => void;
  onRefreshAccount: () => Promise<void>;
  onNotice: (msg: string) => void;
}

const DAILY_LIMIT_OPTIONS = [
  { minutes: 0, label: 'No Limit' },
  { minutes: 30, label: '30m' },
  { minutes: 60, label: '60m' },
  { minutes: 90, label: '90m' },
  { minutes: 120, label: '120m' },
];

export function ParentalControlScreen({
  uid,
  enabled,
  onBack,
  onRefreshAccount,
  onNotice,
}: ParentalControlScreenProps) {
  const [rules, setRules] = useState<ParentalControlRules>(() => loadParentalRules(uid));
  const [todayUsedMinutes, setTodayUsedMinutes] = useState<number>(() =>
    getTodayUsageMinutes(uid)
  );
  const [pinInput, setPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setRules(loadParentalRules(uid));
    setTodayUsedMinutes(getTodayUsageMinutes(uid));
  }, [uid]);

  // Increment active usage while Parental Control Mode + daily limit are on
  useEffect(() => {
    if (!enabled || rules.dailyLimitMinutes <= 0) return;
    const timer = window.setInterval(() => {
      setTodayUsedMinutes(addTodayUsageMinutes(uid, 1));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [enabled, rules.dailyLimitMinutes, uid]);

  const updateRule = <K extends keyof ParentalControlRules>(
    key: K,
    val: ParentalControlRules[K]
  ) => {
    if (enabled) {
      setLocalError('Enter your 4-digit PIN below to disable Parental Control before editing rules.');
      return;
    }
    setLocalError(null);
    const next = { ...rules, [key]: val };
    setRules(next);
    saveParentalRules(uid, next);
  };

  const handleToggleParental = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const cleanPin = pinInput.trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      setLocalError('Please enter a 4-digit numeric PIN.');
      return;
    }
    if (!enabled && cleanPin !== confirmPinInput.trim()) {
      setLocalError('Both 4-digit PIN fields must match.');
      return;
    }

    setSubmitting(true);
    try {
      saveParentalRules(uid, rules);
      await apiRequest('/api/profile/parental-control', {
        method: 'POST',
        body: { enabled: !enabled, pin: cleanPin },
      });
      await onRefreshAccount();
      setPinInput('');
      setConfirmPinInput('');
      onNotice(
        !enabled
          ? 'Parental control mode enabled and locked with your 4-digit PIN.'
          : 'Parental control mode turned off.'
      );
    } catch (err: any) {
      setLocalError(err?.message || 'Could not update Parental control mode.');
    } finally {
      setSubmitting(false);
    }
  };

  const usagePct =
    rules.dailyLimitMinutes > 0
      ? Math.min(100, Math.round((todayUsedMinutes / rules.dailyLimitMinutes) * 100))
      : 0;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 pb-3 border-b border-[#24364A]/80">
        <button
          type="button"
          onClick={onBack}
          className="w-10 h-10 rounded-xl bg-[#111A28] hover:bg-[#17253B] border border-[#24364A] flex items-center justify-center text-[#C7D0DA] hover:text-white transition-colors shrink-0 cursor-pointer"
          aria-label="Back to Me"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="min-w-0">
          <h1 className="font-display text-lg sm:text-xl font-bold text-white truncate">
            Parental control mode
          </h1>
          <p className="text-xs text-[#91A1B5] truncate">
            PIN-protected safeguards for purchases, chats, rooms & daily time
          </p>
        </div>
      </div>

      {/* Status Banner */}
      <div
        className={`rounded-2xl border p-4 flex items-center justify-between gap-3 ${
          enabled
            ? 'bg-[#FF8A2B]/10 border-[#FF8A2B]/40'
            : 'bg-[#111A28] border-[#24364A]'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              enabled ? 'bg-[#FF8A2B]/20 text-[#FF8A2B]' : 'bg-[#152133] text-[#91A1B5]'
            }`}
          >
            {enabled ? <Lock className="w-5 h-5" /> : <Unlock className="w-5 h-5" />}
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-white">
              {enabled ? 'Parental Control is ON' : 'Parental Control is Off'}
            </p>
            <p className="text-xs text-[#91A1B5]">
              {enabled
                ? 'Active protections are locked behind your 4-digit PIN.'
                : 'Choose restrictions below, then set a 4-digit PIN to lock them.'}
            </p>
          </div>
        </div>
        <span
          className={`text-xs font-bold uppercase tracking-wider shrink-0 ${
            enabled ? 'text-[#FF8A2B]' : 'text-[#91A1B5]'
          }`}
        >
          {enabled ? 'Locked' : 'Unlocked'}
        </span>
      </div>

      {localError && (
        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/35 text-xs text-red-200">
          {localError}
        </div>
      )}

      {/* Protection Rules */}
      <div className="rounded-2xl bg-[#111A28] border border-[#24364A] divide-y divide-[#24364A]/65 overflow-hidden">
        {(
          [
            {
              key: 'blockPurchases',
              title: 'Block purchases',
              desc: 'Prevent coin top-ups, VIP plans, and shop purchases',
            },
            {
              key: 'blockStrangerChats',
              title: 'Block chats with strangers',
              desc: 'Allow private messages from mutual friends only',
            },
            {
              key: 'blockMatureRooms',
              title: 'Block mature rooms',
              desc: 'Hide and restrict entry into mature voice rooms',
            },
          ] as const
        ).map((item) => {
          const checked = rules[item.key];
          return (
            <div
              key={item.key}
              className="min-h-[68px] px-4 py-3 flex items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">{item.title}</p>
                <p className="text-xs text-[#91A1B5] mt-0.5">{item.desc}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={checked}
                onClick={() => updateRule(item.key, !checked)}
                className={`relative w-12 h-7 rounded-full transition-colors shrink-0 cursor-pointer ${
                  checked ? 'bg-[#FF8A2B]' : 'bg-[#24364A]'
                } ${enabled ? 'opacity-70' : ''}`}
              >
                <span
                  className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    checked ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          );
        })}

        {/* Daily Time Limit */}
        <div className="px-4 py-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#FF8A2B]" />
              <p className="text-sm font-semibold text-white">Daily time limit</p>
            </div>
            <span className="text-xs font-mono-num text-[#91A1B5]">
              {rules.dailyLimitMinutes > 0
                ? `${Math.floor(todayUsedMinutes)}m / ${rules.dailyLimitMinutes}m today`
                : 'No daily limit'}
            </span>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {DAILY_LIMIT_OPTIONS.map((opt) => {
              const selected = rules.dailyLimitMinutes === opt.minutes;
              return (
                <button
                  key={opt.minutes}
                  type="button"
                  onClick={() => updateRule('dailyLimitMinutes', opt.minutes)}
                  className={`h-10 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#FF8A2B]/20 border-[#FF8A2B] text-[#FFB84D]'
                      : 'bg-[#070A10] border-[#24364A] text-[#C7D0DA] hover:text-white'
                  } ${enabled ? 'opacity-70' : ''}`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {rules.dailyLimitMinutes > 0 && (
            <div className="w-full h-1.5 rounded-full bg-[#070A10] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#FF6B1A] to-[#FFB84D]"
                style={{ width: `${usagePct}%` }}
              />
            </div>
          )}
        </div>
      </div>

      {/* 4-Digit PIN Form */}
      <form
        onSubmit={handleToggleParental}
        className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[#38B6FF]" />
          <h2 className="text-sm font-bold text-white">
            {enabled ? 'Verify PIN to Turn Off' : 'Set 4-Digit PIN to Enable'}
          </h2>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-[#91A1B5] mb-1.5">
              {enabled ? 'Current 4-digit PIN' : 'New 4-digit PIN'}
            </label>
            <input
              type="password"
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="••••"
              className="w-full h-12 px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-white tracking-[0.4em] font-mono-num text-center text-lg focus:outline-none focus:border-[#087FFF]"
              required
            />
          </div>
          {!enabled && (
            <div>
              <label className="block text-xs text-[#91A1B5] mb-1.5">Confirm 4-digit PIN</label>
              <input
                type="password"
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                value={confirmPinInput}
                onChange={(e) => setConfirmPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="••••"
                className="w-full h-12 px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-white tracking-[0.4em] font-mono-num text-center text-lg focus:outline-none focus:border-[#087FFF]"
                required
              />
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={submitting || pinInput.length !== 4}
          className={`w-full h-12 rounded-xl text-sm font-bold transition-all cursor-pointer disabled:opacity-50 ${
            enabled
              ? 'bg-[#152133] hover:bg-[#1D2D45] border border-[#24364A] text-white'
              : 'rivo-electric-gradient text-white shadow-[0_6px_20px_rgba(8,127,255,0.35)]'
          }`}
        >
          {submitting
            ? 'Updating...'
            : enabled
              ? 'Turn Off Parental Control Mode'
              : 'Enable & Lock Parental Control Mode'}
        </button>
      </form>
    </div>
  );
}

/* ============================================================================ */
/* SECURITY CENTER SUB-SCREEN                                                   */
/* ============================================================================ */

interface SecurityCenterScreenProps {
  email: string;
  emailVerified: boolean;
  rivoId: string;
  onBack: () => void;
  onSignOut: () => Promise<void>;
  onRequestDeleteAccount: () => void;
  onNotice: (msg: string) => void;
}

function detectDeviceSummary(): { label: string; isMobile: boolean; detail: string } {
  if (typeof navigator === 'undefined') {
    return { label: 'Current Browser', isMobile: false, detail: 'Active session' };
  }
  const ua = navigator.userAgent || '';
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const os = /iPhone|iPad|iPod/i.test(ua)
    ? 'iOS'
    : /Android/i.test(ua)
      ? 'Android'
      : /Mac OS X/i.test(ua)
        ? 'macOS'
        : /Windows/i.test(ua)
          ? 'Windows'
          : 'Linux';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua)
      ? 'Chrome'
      : /Safari\//i.test(ua)
        ? 'Safari'
        : /Firefox\//i.test(ua)
          ? 'Firefox'
          : 'Web Browser';
  return {
    label: `${os} · ${browser}`,
    isMobile,
    detail: `RIVO Web App · Signed in now`,
  };
}

function formatLastActiveLabel(tsMs?: number | null): string {
  if (!tsMs || !Number.isFinite(tsMs)) return 'Active now';
  const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
  if (diffSec < 60) return 'Active just now';
  if (diffSec < 3600) {
    const mins = Math.floor(diffSec / 60);
    return `Active ${mins}m ago`;
  }
  try {
    return `Last active ${new Date(tsMs).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })}`;
  } catch {
    return 'Active now';
  }
}

export function SecurityCenterScreen({
  email,
  emailVerified,
  rivoId,
  onBack,
  onSignOut,
  onRequestDeleteAccount,
  onNotice,
}: SecurityCenterScreenProps) {
  const {
    currentSession,
    refreshCurrentSession,
    signOutOtherDevices,
  } = useAuth();
  const [actionError, setActionError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [signingOutOthers, setSigningOutOthers] = useState(false);
  const [othersNotice, setOthersNotice] = useState<string | null>(null);

  const fallbackDevice = useMemo(() => detectDeviceSummary(), []);

  useEffect(() => {
    void refreshCurrentSession();
  }, [refreshCurrentSession]);

  const deviceLabel = currentSession?.deviceLabel || fallbackDevice.label;
  const deviceIsMobile = currentSession ? currentSession.isMobile : fallbackDevice.isMobile;
  const deviceCountry = currentSession?.country || 'Detecting location...';
  const deviceLastActive = formatLastActiveLabel(currentSession?.lastActiveAtMs);

  const handleSignOutOthers = async () => {
    setSigningOutOthers(true);
    setOthersNotice(null);
    setActionError(null);
    try {
      await signOutOtherDevices();
      const msg = 'Signed out of all other devices. Only this device remains active.';
      setOthersNotice(msg);
      onNotice(msg);
    } catch (err: any) {
      setActionError(err?.message || 'Could not sign out of other devices right now.');
    } finally {
      setSigningOutOthers(false);
    }
  };

  const handleSignOutDevice = async () => {
    setSigningOut(true);
    try {
      await onSignOut();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 pb-3 border-b border-[#24364A]/80">
        <button
          type="button"
          onClick={onBack}
          className="w-10 h-10 rounded-xl bg-[#111A28] hover:bg-[#17253B] border border-[#24364A] flex items-center justify-center text-[#C7D0DA] hover:text-white transition-colors shrink-0 cursor-pointer"
          aria-label="Back to Me"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="min-w-0">
          <h1 className="font-display text-lg sm:text-xl font-bold text-white truncate">
            Security Center
          </h1>
          <p className="text-xs text-[#91A1B5] truncate">
            One active device at a time · ID {rivoId}
          </p>
        </div>
      </div>

      {/* 1. Google Sign-In Account */}
      <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 sm:p-5 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#087FFF]/15 text-[#38B6FF] flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white">Google Sign-In Account</h2>
              <p className="text-xs text-[#91A1B5] truncate mt-0.5">
                {email || 'Linked Google account'}
              </p>
            </div>
          </div>
          <span
            className={`text-[11px] font-semibold shrink-0 ${
              emailVerified ? 'text-emerald-400' : 'text-amber-300'
            }`}
          >
            {emailVerified ? 'Google Verified' : 'Pending'}
          </span>
        </div>
        <p className="text-xs text-[#91A1B5] leading-relaxed">
          Your RIVO account is protected by Google Sign-In. Signing in on a new device automatically signs out any earlier device.
        </p>
      </div>

      {/* 2. Active Device & Single-Device Protection */}
      <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-bold text-white">Active Device</h2>
          </div>
          <span className="text-[11px] font-medium text-[#91A1B5]">1 device allowed</span>
        </div>

        <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#111A28] border border-[#24364A] text-[#38B6FF] flex items-center justify-center shrink-0">
              {deviceIsMobile ? (
                <Smartphone className="w-5 h-5" />
              ) : (
                <Laptop className="w-5 h-5" />
              )}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">{deviceLabel}</p>
              <p className="text-xs text-[#91A1B5] truncate">
                {deviceCountry} · {deviceLastActive}
              </p>
            </div>
          </div>
          <span className="text-[11px] font-semibold text-emerald-400 shrink-0">This device</span>
        </div>

        {actionError && (
          <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl px-3 py-2">
            {actionError}
          </p>
        )}

        {othersNotice && (
          <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3 py-2">
            {othersNotice}
          </p>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={signingOutOthers}
            onClick={() => void handleSignOutOthers()}
            className="w-full h-11 rounded-xl bg-[#087FFF]/15 hover:bg-[#087FFF]/25 border border-[#087FFF]/45 text-sm font-semibold text-[#60C3FF] flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{signingOutOthers ? 'Signing out of other devices...' : 'Sign out of other devices'}</span>
          </button>

          <button
            type="button"
            disabled={signingOut}
            onClick={() => void handleSignOutDevice()}
            className="w-full h-11 rounded-xl bg-[#152133] hover:bg-[#1C2C44] border border-[#24364A] text-sm font-semibold text-[#C7D0DA] hover:text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>{signingOut ? 'Signing out...' : 'Sign Out This Device'}</span>
          </button>
        </div>
      </div>

      {/* 3. Delete Account */}
      <div className="rounded-2xl bg-[#111A28] border border-red-500/30 p-4 sm:p-5 space-y-3">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-xl bg-red-500/15 text-red-400 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-white">Delete account</h2>
            <p className="text-xs text-[#91A1B5] mt-0.5">
              Permanently erase your RIVO profile, moments, relationships, and remaining coin
              balance. This cannot be undone.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onRequestDeleteAccount}
          className="w-full h-11 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-sm font-bold text-red-300 flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <Trash2 className="w-4 h-4" />
          <span>Delete account</span>
        </button>
      </div>
    </div>
  );
}
