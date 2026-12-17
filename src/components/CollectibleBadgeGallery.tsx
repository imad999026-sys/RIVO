import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Lock,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import {
  COLLECTIBLE_BADGE_CATEGORIES,
  type CollectibleBadgeCategory,
  type CollectibleBadgeTierNumber,
} from '../config/collectibleBadgesConfig';
import { AvatarWithFrame } from './AvatarWithFrame';
import {
  CollectibleBadgeIcon,
  CollectibleMedalArt,
  MEDAL_TIER_PALETTES,
  renderBadgeShareCardBlob,
} from './CollectibleMedalArt';
import { CoinIcon } from './CoinIcon';
import { showGlobalToast } from './ToastAndErrorBoundary';
import type {
  CollectibleBadgeLightingEvent,
  CollectibleBadgeProgressView,
  CollectibleBadgesMeResponse,
  CollectibleEventBadgeGrant,
} from '../types/rivo';

type GalleryModeTab = 'MY_BADGES' | 'ALL_BADGES';

type SpotlightItem =
  | { kind: 'TIERED'; badge: CollectibleBadgeProgressView }
  | { kind: 'EVENT'; grant: CollectibleEventBadgeGrant };

interface BadgeSectionGroup {
  sectionTitle: string;
  items: SpotlightItem[];
}

function formatBadgeDate(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '';
  const d = new Date(isoOrDate);
  if (!Number.isFinite(d.getTime())) return String(isoOrDate);
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

const SPOTLIGHT_DUST_MOTES = Array.from({ length: 18 }, (_, i) => ({
  id: i,
  leftPct: ((i * 19 + 7) % 88) + 6,
  topPct: ((i * 23 + 11) % 68) + 8,
  sizePx: (i % 3) + 2,
  delaySec: (i % 6) * 0.65,
  durationSec: 4.5 + (i % 4) * 1.1,
}));

// ============================================================================
// FULL-SCREEN DARK SPOTLIGHT DETAIL VIEW (WITH RAYS, DUST, SWIPE & SHARE)
// ============================================================================
function CollectibleBadgeDetailModal({
  sectionTitle,
  items,
  initialIndex,
  user,
  onClose,
}: {
  sectionTitle: string;
  items: SpotlightItem[];
  initialIndex: number;
  user: CollectibleBadgesMeResponse['user'];
  onClose: () => void;
}) {
  const [currentIndex, setCurrentIndex] = useState(
    Math.max(0, Math.min(items.length - 1, initialIndex))
  );
  const currentItem = items[currentIndex] || items[0];

  const resolveDefaultTier = (item: SpotlightItem): CollectibleBadgeTierNumber => {
    if (item.kind === 'EVENT') return 3;
    const t = item.badge.highestLitTier;
    return t === 1 || t === 2 || t === 3 ? t : 1;
  };

  const [selectedTier, setSelectedTier] = useState<CollectibleBadgeTierNumber>(() =>
    resolveDefaultTier(currentItem)
  );
  const [sharing, setSharing] = useState(false);

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setSelectedTier(resolveDefaultTier(currentItem));
  }, [currentIndex, currentItem]);

  const goPrev = useCallback(() => {
    if (items.length <= 1) return;
    setCurrentIndex((prev) => (prev - 1 + items.length) % items.length);
  }, [items.length]);

  const goNext = useCallback(() => {
    if (items.length <= 1) return;
    setCurrentIndex((prev) => (prev + 1) % items.length);
  }, [items.length]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === 'ArrowRight') goNext();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, goPrev, goNext]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    if (Math.abs(dx) >= 44 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (dx < 0) goNext();
      else goPrev();
    }
  };

  const isEvent = currentItem.kind === 'EVENT';
  const activeTierView =
    currentItem.kind === 'TIERED'
      ? currentItem.badge.tiers.find((t) => t.tier === selectedTier) || currentItem.badge.tiers[0]
      : null;

  const isLit = isEvent ? true : Boolean(activeTierView?.isLit);
  const badgeId = isEvent ? currentItem.grant.badgeId : currentItem.badge.id;
  const badgeName = isEvent ? currentItem.grant.name : currentItem.badge.name;
  const iconKey = isEvent ? 'event' : currentItem.badge.iconKey;
  const accentHex = isEvent ? '#F5C451' : currentItem.badge.accentHex;
  const imageUrl = isEvent ? currentItem.grant.imageUrl : activeTierView?.assetUrl;

  const description = isEvent
    ? currentItem.grant.reason
    : activeTierView?.description || '';

  const litDateFormatted = isEvent
    ? formatBadgeDate(currentItem.grant.grantedAt)
    : formatBadgeDate(activeTierView?.litAt);

  const statusLine = isLit
    ? litDateFormatted
      ? `Has been lit up · ${litDateFormatted}`
      : 'Has been lit up'
    : 'Not lit up';

  const currentVal = currentItem.kind === 'TIERED' ? currentItem.badge.currentValue : 1;
  const targetVal = activeTierView ? activeTierView.target : 1;
  const remaining = Math.max(0, targetVal - currentVal);
  const barPct =
    targetVal > 0 ? Math.min(100, Math.round((Math.min(currentVal, targetVal) / targetVal) * 100)) : 100;

  const palette = isEvent
    ? MEDAL_TIER_PALETTES.event
    : MEDAL_TIER_PALETTES[selectedTier] || MEDAL_TIER_PALETTES[1];

  const handleShare = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      const blob = await renderBadgeShareCardBlob({
        badgeId,
        badgeName,
        tier: selectedTier,
        tierLabel: isEvent
          ? `Event Badge · ${currentItem.grant.eventDate}`
          : `Tier ${selectedTier} · ${activeTierView?.label || 'Bronze'}`,
        isEventBadge: isEvent,
        isLit,
        description,
        statusLine,
        username: user.username,
        rivoId: user.rivoId,
        imageUrl,
      });

      const fileName = `rivo-badge-${badgeId.replace(/[^a-z0-9_-]/gi, '')}.png`;
      const file = new File([blob], fileName, { type: 'image/png' });
      const nav = navigator as Navigator & {
        canShare?: (data?: ShareData) => boolean;
      };

      if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }))) {
        try {
          await nav.share({
            title: `${badgeName} — RIVO Badge`,
            text: isLit
              ? `${user.username} lit up ${badgeName} on RIVO!`
              : `Collecting ${badgeName} on RIVO!`,
            files: [file],
          });
          return;
        } catch (shareErr: any) {
          if (shareErr?.name === 'AbortError') return;
          // Fall through to clean PNG download if Web Share declines files
        }
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      showGlobalToast('success', 'Badge card downloaded');
    } catch {
      showGlobalToast('info', 'Unable to create share card right now');
    } finally {
      setSharing(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${badgeName} badge details`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="fixed inset-0 z-[95] bg-[#05070D] text-white flex flex-col justify-between overflow-hidden"
    >
      {/* Inline scoped keyframes for gentle float & dust drift (compositor-only, respects reduced motion) */}
      <style>{`
        @keyframes rivoBadgeFloat {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-9px); }
        }
        @keyframes rivoDustDrift {
          0% { transform: translateY(10px) scale(0.85); opacity: 0.15; }
          50% { transform: translateY(-14px) scale(1.1); opacity: 0.55; }
          100% { transform: translateY(-34px) scale(0.85); opacity: 0.12; }
        }
        .rivo-badge-float {
          animation: rivoBadgeFloat 3.8s ease-in-out infinite;
        }
        .rivo-dust-mote {
          animation-name: rivoDustDrift;
          animation-timing-function: ease-in-out;
          animation-iteration-count: infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .rivo-badge-float, .rivo-dust-mote { animation: none !important; }
        }
      `}</style>

      {/* Volumetric Spotlight Light Rays */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div
          style={{
            background: `radial-gradient(ellipse 72% 52% at 50% 0%, ${
              isLit ? palette.glowRgba : 'rgba(148,163,184,0.16)'
            } 0%, transparent 72%)`,
          }}
          className="absolute inset-0"
        />
        <div
          style={{
            background: `conic-gradient(from 165deg at 50% -12%, transparent 0deg, ${
              isLit ? palette.glowRgba : 'rgba(148,163,184,0.10)'
            } 12deg, transparent 24deg, ${
              isLit ? palette.glowRgba : 'rgba(148,163,184,0.08)'
            } 34deg, transparent 48deg)`,
            opacity: isLit ? 0.52 : 0.25,
          }}
          className="absolute inset-0"
        />
        {SPOTLIGHT_DUST_MOTES.map((m) => (
          <span
            key={m.id}
            style={{
              left: `${m.leftPct}%`,
              top: `${m.topPct}%`,
              width: m.sizePx,
              height: m.sizePx,
              backgroundColor: isLit ? palette.rimLight : '#94A3B8',
              animationDelay: `${m.delaySec}s`,
              animationDuration: `${m.durationSec}s`,
            }}
            className="rivo-dust-mote absolute rounded-full opacity-35"
          />
        ))}
      </div>

      {/* Top Bar: Section Title / Index + Close X */}
      <header className="relative z-10 flex items-center justify-between px-4 sm:px-6 pt-4 pb-2">
        <div className="flex items-center gap-2 text-xs text-[#91A1B5] min-w-0">
          <span className="font-semibold text-white truncate">{sectionTitle}</span>
          {items.length > 1 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num tabular-nums">
                {currentIndex + 1} / {items.length}
              </span>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close badge detail"
          className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 flex items-center justify-center text-white cursor-pointer transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* Main Spotlight Center Area */}
      <main className="relative z-10 flex-1 overflow-y-auto overscroll-contain flex flex-col items-center justify-center px-5 py-2 max-w-lg w-full mx-auto">
        {/* Big Medal + Left/Right Browse Arrows */}
        <div className="relative w-full flex items-center justify-center py-3">
          {items.length > 1 && (
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous badge"
              className="absolute left-0 sm:left-2 w-11 h-11 rounded-full bg-white/8 hover:bg-white/15 border border-white/12 flex items-center justify-center text-[#C7D0DA] hover:text-white cursor-pointer transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}

          <div className="relative flex flex-col items-center">
            <div className="rivo-badge-float">
              <CollectibleMedalArt
                badgeId={badgeId}
                name={badgeName}
                tier={selectedTier}
                isLit={isLit}
                isEventBadge={isEvent}
                iconKey={iconKey}
                accentHex={accentHex}
                imageUrl={imageUrl}
                size={172}
                showLockWhenUnlit={true}
                showGlow={true}
              />
            </div>
            {/* Subtle spotlight pedestal reflection */}
            <div
              aria-hidden="true"
              style={{
                background: `radial-gradient(ellipse at center, ${
                  isLit ? palette.glowRgba : 'rgba(148,163,184,0.18)'
                } 0%, transparent 72%)`,
              }}
              className="w-40 h-5 -mt-2 rounded-full blur-md opacity-70"
            />
          </div>

          {items.length > 1 && (
            <button
              type="button"
              onClick={goNext}
              aria-label="Next badge"
              className="absolute right-0 sm:right-2 w-11 h-11 rounded-full bg-white/8 hover:bg-white/15 border border-white/12 flex items-center justify-center text-[#C7D0DA] hover:text-white cursor-pointer transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Three Small Interactive Tier Icons Under the Medal (Tier 1, 2, 3) */}
        {currentItem.kind === 'TIERED' && (
          <div className="flex items-center justify-center gap-4 mt-3">
            {currentItem.badge.tiers.map((t) => {
              const isSelected = t.tier === selectedTier;
              return (
                <button
                  key={t.tier}
                  type="button"
                  onClick={() => setSelectedTier(t.tier)}
                  className={`flex flex-col items-center gap-1 px-2.5 py-1.5 rounded-xl transition-all cursor-pointer min-w-[68px] ${
                    isSelected
                      ? 'bg-white/10 ring-1 ring-white/30'
                      : 'hover:bg-white/5 opacity-80'
                  }`}
                >
                  <CollectibleMedalArt
                    badgeId={currentItem.badge.id}
                    name={`${currentItem.badge.name} Tier ${t.tier}`}
                    tier={t.tier}
                    isLit={t.isLit}
                    iconKey={currentItem.badge.iconKey}
                    accentHex={currentItem.badge.accentHex}
                    imageUrl={t.assetUrl}
                    size={38}
                    showLockWhenUnlit={false}
                    showGlow={t.isLit}
                  />
                  <span
                    className={`text-[11px] font-semibold whitespace-nowrap ${
                      t.isLit ? 'text-white' : 'text-[#91A1B5]'
                    }`}
                  >
                    Tier {t.tier}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Badge Name with Icon + Description */}
        <div className="mt-5 text-center space-y-2 max-w-sm">
          <div className="inline-flex items-center justify-center gap-2">
            <CollectibleBadgeIcon
              iconKey={iconKey}
              className="w-5 h-5 shrink-0"
              style={{ color: isLit ? palette.rimLight : '#91A1B5' }}
            />
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              {badgeName}
            </h2>
          </div>

          <p className="text-sm text-[#C7D0DA] leading-relaxed">{description}</p>

          {/* Status: "Not lit up" or "Has been lit up" (with date) */}
          <div className="pt-1 flex items-center justify-center gap-1.5 text-xs font-semibold">
            {isLit ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-emerald-300">{statusLine}</span>
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5 text-[#91A1B5] shrink-0" />
                <span className="text-[#91A1B5]">Not lit up</span>
              </>
            )}
          </div>
        </div>

        {/* Progress Bar & "You need N more to light up" (or Event Metadata) */}
        <div className="w-full max-w-sm mt-5 space-y-2">
          {currentItem.kind === 'TIERED' && activeTierView ? (
            <>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#C7D0DA]">
                  {activeTierView.isLit
                    ? `Reward earned: +${activeTierView.rewardCoins} coins · +${activeTierView.points} pts`
                    : `You need ${remaining.toLocaleString()} more to light up`}
                </span>
                <span className="font-mono-num tabular-nums font-semibold text-white">
                  {Math.min(currentVal, targetVal).toLocaleString()} / {targetVal.toLocaleString()}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                <div
                  style={{
                    width: `${barPct}%`,
                    background: activeTierView.isLit
                      ? `linear-gradient(90deg, ${palette.rimMid}, ${palette.rimLight})`
                      : 'linear-gradient(90deg, #087FFF, #38B6FF)',
                  }}
                  className="h-full rounded-full transition-all duration-300"
                />
              </div>
              {!activeTierView.isLit && (
                <p className="text-[11px] text-[#91A1B5] text-center pt-0.5">
                  First lighting grants +{activeTierView.rewardCoins} RIVO Coins and +{activeTierView.points} Badge Points
                </p>
              )}
            </>
          ) : (
            currentItem.kind === 'EVENT' && (
              <div className="rounded-xl bg-white/5 border border-white/10 px-4 py-3 text-center space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs text-[#F5C451] font-medium">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Event Date: {currentItem.grant.eventDate}</span>
                </div>
                <p className="text-[11px] text-[#91A1B5]">
                  Granted by {currentItem.grant.grantedByName} · +{currentItem.grant.points} Badge Points
                </p>
              </div>
            )
          )}
        </div>
      </main>

      {/* Bottom Action Bar: Share Button */}
      <footer className="relative z-10 px-5 pb-6 pt-2 max-w-sm w-full mx-auto space-y-2">
        <button
          type="button"
          disabled={sharing}
          onClick={() => void handleShare()}
          className="w-full min-h-[48px] px-5 py-3 rounded-xl rivo-electric-gradient hover:brightness-110 active:scale-[0.99] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition"
        >
          <Share2 className="w-4 h-4" />
          <span>{sharing ? 'Preparing Card...' : 'Share'}</span>
        </button>
        {items.length > 1 && (
          <p className="text-[11px] text-[#6B7E95] text-center">
            Swipe or use arrows to browse {sectionTitle}
          </p>
        )}
      </footer>
    </div>
  );
}

// ============================================================================
// CELEBRATION OVERLAY WHEN A BADGE TIER LIGHTS UP
// ============================================================================
export function BadgeLitCelebrationModal({
  event,
  onClose,
  onViewGallery,
}: {
  event: CollectibleBadgeLightingEvent | null;
  onClose: () => void;
  onViewGallery?: () => void;
}) {
  if (!event) return null;
  const palette = event.isEventBadge
    ? MEDAL_TIER_PALETTES.event
    : MEDAL_TIER_PALETTES[event.tier] || MEDAL_TIER_PALETTES[1];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Badge Lit Up Celebration"
      className="fixed inset-0 z-[105] bg-black/80 backdrop-blur-sm flex items-center justify-center p-5"
    >
      <style>{`
        @keyframes rivoCelebratePop {
          0% { transform: scale(0.72); opacity: 0; }
          65% { transform: scale(1.06); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes rivoCelebrateBurst {
          0% { transform: scale(0.6); opacity: 0.7; }
          100% { transform: scale(1.45); opacity: 0; }
        }
        .rivo-celebrate-pop {
          animation: rivoCelebratePop 480ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .rivo-celebrate-burst {
          animation: rivoCelebrateBurst 1.3s ease-out infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .rivo-celebrate-pop, .rivo-celebrate-burst { animation: none !important; }
        }
      `}</style>
      <div className="rivo-celebrate-pop relative w-full max-w-sm rounded-3xl bg-gradient-to-b from-[#131D30] via-[#0B111E] to-[#070A10] border border-white/15 p-6 text-center space-y-5 overflow-hidden shadow-2xl">
        <div
          aria-hidden="true"
          style={{
            background: `radial-gradient(circle at 50% 25%, ${palette.glowRgba} 0%, transparent 70%)`,
          }}
          className="pointer-events-none absolute inset-0"
        />

        <button
          type="button"
          onClick={onClose}
          aria-label="Close celebration"
          className="absolute top-3 right-3 w-11 h-11 rounded-full bg-white/8 hover:bg-white/15 flex items-center justify-center text-[#C7D0DA] hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="relative z-10 flex flex-col items-center gap-2 pt-2">
          <Sparkles className="w-5 h-5 text-[#F5C451]" />
          <p className="text-xs font-semibold tracking-wider text-[#F5C451]">
            {event.isEventBadge ? 'Event Badge Granted' : 'New Badge Lit Up'}
          </p>
        </div>

        <div className="relative z-10 flex justify-center py-1">
          <div className="relative flex items-center justify-center">
            <span
              aria-hidden="true"
              style={{ borderColor: palette.rimLight }}
              className="rivo-celebrate-burst pointer-events-none absolute w-28 h-28 rounded-full border-2 opacity-50"
            />
            <CollectibleMedalArt
              badgeId={event.badgeId}
              name={event.badgeName}
              tier={event.tier}
              isLit={true}
              isEventBadge={Boolean(event.isEventBadge)}
              iconKey={event.iconKey}
              accentHex={event.accentHex}
              imageUrl={event.imageUrl}
              size={128}
              showLockWhenUnlit={false}
              showGlow={true}
            />
          </div>
        </div>

        <div className="relative z-10 space-y-1.5">
          <h3 className="text-lg font-bold text-white">{event.message}</h3>
          <div className="flex items-center justify-center gap-3 text-xs text-[#C7D0DA] pt-1">
            {event.rewardCoins > 0 && (
              <span className="inline-flex items-center gap-1 font-semibold text-[#F5C451] font-mono-num tabular-nums">
                <CoinIcon size="sm" />
                +{event.rewardCoins} Coins
              </span>
            )}
            <span className="text-[#91A1B5] font-mono-num tabular-nums">
              +{event.points} Badge Points
            </span>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-2.5 pt-1">
          {onViewGallery && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onViewGallery();
              }}
              className="flex-1 min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white cursor-pointer"
            >
              Open Gallery
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[44px] rounded-xl rivo-electric-gradient text-xs font-semibold text-white cursor-pointer"
          >
            Awesome
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// MAIN BADGE GALLERY SCREEN (OPENED FROM ME TAB > BADGE ROW)
// ============================================================================
export function CollectibleBadgeGallery({
  data,
  loading,
  onBack,
  onRefresh,
  onAckCelebrations,
}: {
  data: CollectibleBadgesMeResponse | null;
  loading: boolean;
  onBack: () => void;
  onRefresh: () => void;
  onAckCelebrations?: (eventIds: string[]) => void;
}) {
  const [modeTab, setModeTab] = useState<GalleryModeTab>('ALL_BADGES');
  const [category, setCategory] = useState<CollectibleBadgeCategory>('ACHIEVEMENT');
  const [spotlight, setSpotlight] = useState<{
    sectionTitle: string;
    items: SpotlightItem[];
    initialIndex: number;
  } | null>(null);
  const [celebrationQueue, setCelebrationQueue] = useState<CollectibleBadgeLightingEvent[]>([]);

  useEffect(() => {
    if (data?.unseenLightingEvents && data.unseenLightingEvents.length > 0) {
      setCelebrationQueue(data.unseenLightingEvents);
    }
  }, [data?.unseenLightingEvents]);

  const dismissCurrentCelebration = () => {
    const first = celebrationQueue[0];
    setCelebrationQueue((prev) => prev.slice(1));
    if (first && onAckCelebrations) {
      onAckCelebrations([first.id]);
    }
  };

  // Group badges into titled sections based on active tab & category chip
  const sections = useMemo<BadgeSectionGroup[]>(() => {
    if (!data) return [];

    const filteredTiered = data.badges.filter((b) => {
      if (b.category !== category) return false;
      if (modeTab === 'MY_BADGES') return b.isLit;
      return true;
    });

    const sectionOrder: string[] = [];
    const bySection = new Map<string, SpotlightItem[]>();
    for (const badge of filteredTiered) {
      if (!bySection.has(badge.section)) {
        sectionOrder.push(badge.section);
        bySection.set(badge.section, []);
      }
      bySection.get(badge.section)!.push({ kind: 'TIERED', badge });
    }

    const result: BadgeSectionGroup[] = sectionOrder.map((title) => ({
      sectionTitle: title,
      items: bySection.get(title) || [],
    }));

    // Include Events section under Achievement (or in My Badges whenever the user has Event badges)
    const eventGrants = data.eventBadges || [];
    if (category === 'ACHIEVEMENT' && (eventGrants.length > 0 || modeTab === 'ALL_BADGES')) {
      result.push({
        sectionTitle: 'Events',
        items: eventGrants.map((grant) => ({ kind: 'EVENT', grant })),
      });
    }

    return result;
  }, [data, modeTab, category]);

  const totalCategoryLit = useMemo(() => {
    if (!data) return 0;
    const tieredLit = data.badges.filter((b) => b.category === category && b.isLit).length;
    const evLit = category === 'ACHIEVEMENT' ? (data.eventBadges || []).length : 0;
    return tieredLit + evLit;
  }, [data, category]);

  return (
    <div className="w-full max-w-[430px] sm:max-w-2xl mx-auto pb-16 space-y-5">
      {/* Dark Spotlight Header with Avatar, Name, LIT Count & Points */}
      <div className="relative rounded-3xl bg-gradient-to-b from-[#141E32] via-[#0E1626] to-[#090E18] border border-[#24364A] p-4 sm:p-5 overflow-hidden">
        <div
          aria-hidden="true"
          style={{
            background:
              'radial-gradient(ellipse 70% 60% at 50% 0%, rgba(245,196,81,0.16) 0%, transparent 72%)',
          }}
          className="pointer-events-none absolute inset-0"
        />

        <div className="relative z-10 flex items-center justify-between gap-2 mb-4">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Me"
            className="w-11 h-11 -ml-1 rounded-full bg-white/6 hover:bg-white/12 border border-white/10 flex items-center justify-center text-white cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-base font-bold text-white tracking-tight">Badge Gallery</h1>
          <button
            type="button"
            onClick={onRefresh}
            className="min-h-[40px] px-3 rounded-xl text-xs font-medium text-[#91A1B5] hover:text-white cursor-pointer"
          >
            Refresh
          </button>
        </div>

        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0 overflow-visible">
            <AvatarWithFrame
              avatar={data?.user.avatarUrl}
              name={data?.user.username || 'RIVO'}
              frame={data?.user.frameId}
              vipLevel={data?.user.vipLevel || 0}
              size={54}
            />
            <div className="min-w-0">
              <p className="text-base font-bold text-white truncate">
                {data?.user.username || 'Collector'}
              </p>
              <div className="flex items-center gap-2 text-xs text-[#91A1B5] mt-1 tabular-nums">
                <span>
                  <strong className="text-[#F5C451] font-mono-num">
                    {data?.totalLitBadgesCount ?? 0}
                  </strong>{' '}
                  lit
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-white font-mono-num">
                    {(data?.totalBadgePoints ?? 0).toLocaleString()}
                  </strong>{' '}
                  points
                </span>
              </div>
            </div>
          </div>

          <div className="text-right shrink-0">
            <p className="text-[11px] text-[#91A1B5]">Tiers Lit</p>
            <p className="text-lg font-bold font-mono-num tabular-nums text-white leading-tight">
              {data?.totalLitTiersCount ?? 0}
            </p>
          </div>
        </div>
      </div>

      {/* Primary Segmented Tabs: "My Badges" and "All Badges" */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#0D1422] border border-[#24364A]">
        <button
          type="button"
          onClick={() => setModeTab('MY_BADGES')}
          className={`min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
            modeTab === 'MY_BADGES'
              ? 'bg-[#19283F] text-white shadow-sm'
              : 'text-[#91A1B5] hover:text-white'
          }`}
        >
          My Badges ({data?.totalLitBadgesCount ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setModeTab('ALL_BADGES')}
          className={`min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
            modeTab === 'ALL_BADGES'
              ? 'bg-[#19283F] text-white shadow-sm'
              : 'text-[#91A1B5] hover:text-white'
          }`}
        >
          All Badges
        </button>
      </div>

      {/* Category Filter Controls: Achievement | Growth | Game */}
      <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
        {COLLECTIBLE_BADGE_CATEGORIES.map((cat) => {
          const active = category === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer border ${
                active
                  ? 'bg-[#087FFF] border-[#38B6FF]/60 text-white'
                  : 'bg-[#111A28] border-[#24364A] text-[#C7D0DA] hover:text-white'
              }`}
            >
              {cat.label}
            </button>
          );
        })}
        <span className="ml-auto text-[11px] text-[#91A1B5] font-mono-num tabular-nums whitespace-nowrap pr-1">
          {totalCategoryLit} lit
        </span>
      </div>

      {/* Loading Skeleton */}
      {loading && !data && (
        <div className="grid grid-cols-3 gap-3 animate-pulse" aria-hidden="true">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-2xl bg-[#111A28] border border-[#24364A] p-3 flex flex-col items-center gap-2.5"
            >
              <div className="w-[68px] h-[68px] rounded-full bg-[#1C2A40]" />
              <div className="w-16 h-3 rounded bg-[#1C2A40]" />
              <div className="w-10 h-2 rounded bg-[#1C2A40]" />
            </div>
          ))}
        </div>
      )}

      {/* Empty State for My Badges when nothing is lit in this category */}
      {!loading &&
        data &&
        modeTab === 'MY_BADGES' &&
        sections.every((sec) => sec.items.length === 0) && (
          <div className="rounded-2xl bg-[#111A28] border border-[#24364A] px-5 py-10 text-center space-y-3">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-[#91A1B5]">
              <Award className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-white">No lit badges here yet</p>
              <p className="text-xs text-[#91A1B5] max-w-xs mx-auto">
                Explore All Badges to check your progress and light up your first hexagon medal.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setModeTab('ALL_BADGES')}
              className="min-h-[42px] px-5 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              Browse All Badges
            </button>
          </div>
        )}

      {/* Titled Sections with 3-Column Grid of Hexagon Medals */}
      {!loading &&
        sections.map((section) => {
          if (section.items.length === 0 && section.sectionTitle !== 'Events') return null;

          return (
            <section key={section.sectionTitle} className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-sm font-bold text-white tracking-tight">
                  {section.sectionTitle}
                </h2>
                <span className="text-[11px] text-[#91A1B5] font-mono-num tabular-nums">
                  {section.items.length}
                </span>
              </div>

              {section.items.length === 0 ? (
                <div className="rounded-2xl bg-[#0E1626] border border-[#24364A]/80 px-4 py-5 text-center text-xs text-[#91A1B5]">
                  Limited-time event badges granted during special RIVO events will appear here.
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5">
                  {section.items.map((item, idx) => {
                    if (item.kind === 'EVENT') {
                      const ev = item.grant;
                      return (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() =>
                            setSpotlight({
                              sectionTitle: section.sectionTitle,
                              items: section.items,
                              initialIndex: idx,
                            })
                          }
                          className="group rounded-2xl bg-[#111A28] hover:bg-[#162338] border border-[#F5C451]/30 px-2 py-3.5 flex flex-col items-center text-center gap-2 transition-colors cursor-pointer"
                        >
                          <CollectibleMedalArt
                            badgeId={ev.badgeId}
                            name={ev.name}
                            tier={3}
                            isLit={true}
                            isEventBadge={true}
                            iconKey="event"
                            accentHex="#F5C451"
                            imageUrl={ev.imageUrl}
                            size={72}
                            showLockWhenUnlit={false}
                            showGlow={true}
                          />
                          <p className="text-[12px] font-semibold text-white leading-tight line-clamp-2 min-h-[28px] flex items-center">
                            {ev.name}
                          </p>
                          <div className="flex items-center justify-center gap-1.5" aria-label="Event badge">
                            <span className="w-2 h-2 rounded-full bg-[#E2A9FF] shadow-[0_0_6px_rgba(226,169,255,0.85)]" />
                          </div>
                        </button>
                      );
                    }

                    const badge = item.badge;
                    const displayTier: CollectibleBadgeTierNumber =
                      badge.highestLitTier === 1 ||
                      badge.highestLitTier === 2 ||
                      badge.highestLitTier === 3
                        ? badge.highestLitTier
                        : 1;
                    const displayAssetUrl =
                      badge.tiers.find((t) => t.tier === displayTier)?.assetUrl || null;

                    return (
                      <button
                        key={badge.id}
                        type="button"
                        onClick={() =>
                          setSpotlight({
                            sectionTitle: section.sectionTitle,
                            items: section.items,
                            initialIndex: idx,
                          })
                        }
                        className={`group rounded-2xl px-2 py-3.5 flex flex-col items-center text-center gap-2 transition-colors cursor-pointer border ${
                          badge.isLit
                            ? 'bg-[#111A28] hover:bg-[#162338] border-[#2E4460]'
                            : 'bg-[#0C1320] hover:bg-[#121C2E] border-[#1E2E42]'
                        }`}
                      >
                        <CollectibleMedalArt
                          badgeId={badge.id}
                          name={badge.name}
                          tier={displayTier}
                          isLit={badge.isLit}
                          iconKey={badge.iconKey}
                          accentHex={badge.accentHex}
                          imageUrl={displayAssetUrl}
                          size={72}
                          showLockWhenUnlit={true}
                          showGlow={badge.isLit}
                        />
                        <p
                          className={`text-[12px] font-semibold leading-tight line-clamp-2 min-h-[28px] flex items-center ${
                            badge.isLit ? 'text-white' : 'text-[#91A1B5]'
                          }`}
                        >
                          {badge.name}
                        </p>
                        {/* 3 Tier Dots (Bronze, Silver, Gold) */}
                        <div
                          className="flex items-center justify-center gap-1.5"
                          aria-label={`${badge.highestLitTier} of 3 tiers lit`}
                        >
                          {badge.tiers.map((t) => (
                            <span
                              key={t.tier}
                              style={{
                                backgroundColor: t.isLit
                                  ? MEDAL_TIER_PALETTES[t.tier].dotColor
                                  : 'rgba(148,163,184,0.28)',
                              }}
                              className="w-1.5 h-1.5 rounded-full"
                            />
                          ))}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}

      {/* Full-Screen Spotlight Detail Modal */}
      {spotlight && data && (
        <CollectibleBadgeDetailModal
          sectionTitle={spotlight.sectionTitle}
          items={spotlight.items}
          initialIndex={spotlight.initialIndex}
          user={data.user}
          onClose={() => setSpotlight(null)}
        />
      )}

      {/* Newly Lit Badge Celebration Modal */}
      <BadgeLitCelebrationModal
        event={celebrationQueue[0] || null}
        onClose={dismissCurrentCelebration}
      />
    </div>
  );
}
