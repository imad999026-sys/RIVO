import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  Crown,
  Eye,
  Flame,
  Flower2,
  Gem,
  Mic,
  RotateCcw,
  Ship,
  Sparkles,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import {
  resolveGiftAnimationTier5,
  resolveGiftCatalogSpec,
  type GiftAnimationTier5,
  type GiftMotionKey,
} from '../config/giftsConfig';
import {
  isGiftSoundMuted,
  playTieredGiftSfx,
  setGiftSoundMuted,
  unlockGiftAudio,
} from '../lib/giftSoundEffects';
import { useLowGraphicsMode } from '../lib/graphicsSettings';
import { useDocumentVisibility } from '../hooks/useDocumentVisibility';
import { BIG_GIFT_CONFIG } from '../config/bigGiftConfig';
import { RivoAvatar, getGiftArtwork } from './RivoBrand';
import { CoinIcon } from './CoinIcon';
import { GiftArtworkView } from './MappedAssetArt';
import { GiftParticleCanvas } from './GiftParticleCanvas';
import type {
  CharmTier,
  GiftAnimationTier,
  GiftItem,
  GiftNotificationEvent,
  GiftReturnRewardRecord,
} from '../types/rivo';

export interface ActiveGiftVisual {
  id: string;
  baseTransactionId?: string;
  gift: GiftItem;
  isCinematic: boolean;
  animationTier?: GiftAnimationTier;
  senderName?: string;
  receiverName?: string;
  recipientMode?: 'SINGLE' | 'ALL_ON_MIC';
  quantity?: number;
  unitIndex?: number;
  totalUnits?: number;
  sendTotalCoins?: number;
  comboCount?: number;
  isShortCombo?: boolean;
  // Kept strictly for backwards type compatibility with callers; NEVER displayed in animation UI
  charmAwarded?: number;
  rivoCoinsAwarded?: number;
}

export interface ServerGiftBannerPayload {
  id: string;
  comboIdempotencyKey?: string;
  senderUid: string;
  senderName: string;
  senderAvatar?: string;
  senderVipLevel?: number;
  receiverUid: string;
  receiverName: string;
  recipientMode?: 'SINGLE' | 'ALL_ON_MIC';
  giftId: string;
  giftName: string;
  giftImageUrl?: string | null;
  giftIconKey?: string | null;
  giftPrice: number;
  quantity: number;
  totalCoins?: number;
  roomId?: string | null;
  roomTitle?: string | null;
  roomIsPrivate?: boolean;
  roomHasPassword?: boolean;
  roomStatus?: 'OPEN' | 'CLOSED' | null;
  invitedUids?: string[];
  targetType?: 'ROOM' | 'PROFILE';
  customMessage?: string | null;
  comboTriggered?: boolean;
  isTest?: boolean;
  createdAt: string;
  updatedAt?: string;
  lastSendAtMs?: number;
  updateSeq?: number;
}

export interface DeliveredReturnRewardPayload {
  reward: GiftReturnRewardRecord;
  receiverCharm?: {
    charmPoints: number;
    charmTier: CharmTier;
    charmLevel: number;
  } | null;
}

/**
 * Exact 5-Tier Gift Animation Classification by TOTAL Send Value (`price * quantity`):
 * - < 100           -> SMALL_FLOAT          (1.5s)
 * - 100 – 999       -> MEDIUM_CENTER        (2s)
 * - 1,000 – 9,999   -> LARGE_PARTICLES      (3s)
 * - 10,000 – 49,999 -> FULLSCREEN_CINEMATIC (4.5s, skippable)
 * - >= 50,000       -> SERVER_EPIC          (5s, skippable + server-wide banner)
 */
export function resolveGiftAnimationTier(
  price: number,
  explicit?: GiftAnimationTier,
  _isVipGift?: boolean,
  totalCoins?: number
): GiftAnimationTier5 {
  const effectiveCoins = Math.max(Number(price) || 0, Number(totalCoins) || 0);
  if (effectiveCoins > 0) {
    return resolveGiftAnimationTier5(effectiveCoins);
  }
  if (
    explicit === 'SMALL_FLOAT' ||
    explicit === 'MEDIUM_CENTER' ||
    explicit === 'LARGE_PARTICLES' ||
    explicit === 'FULLSCREEN_CINEMATIC' ||
    explicit === 'SERVER_EPIC'
  ) {
    return explicit;
  }
  return resolveGiftAnimationTier5(0);
}

function resolveTier5(activeGift: ActiveGiftVisual): GiftAnimationTier5 {
  const unitPrice = Number(activeGift.gift?.price || 0);
  // Small unit gifts (< 100 coins, e.g., Rose 10, Heart Balloons 50) stay SMALL_FLOAT
  // so multi-unit sends (x10 / x99) float up cleanly with 250ms stagger overlap.
  if (unitPrice > 0 && unitPrice < 100) {
    return 'SMALL_FLOAT';
  }
  const effectiveTotal =
    activeGift.sendTotalCoins ?? unitPrice * (activeGift.quantity || 1);
  const resolved = resolveGiftAnimationTier(unitPrice, activeGift.animationTier, false, effectiveTotal);
  // Community gifts are strictly capped below FULLSCREEN_CINEMATIC / SERVER_EPIC
  if (
    activeGift.gift?.isCommunityGift &&
    (resolved === 'FULLSCREEN_CINEMATIC' || resolved === 'SERVER_EPIC')
  ) {
    return 'LARGE_PARTICLES';
  }
  return resolved;
}

function GiftStageMedia({
  gift,
  className,
}: {
  gift: GiftItem;
  className: string;
}) {
  const [animFailed, setAnimFailed] = useState(false);
  const animUrl = gift.animationUrl || null;
  const isWebm =
    Boolean(animUrl) &&
    (gift.animationMimeType === 'video/webm' || /\.webm(\?|$)/i.test(animUrl || ''));

  useEffect(() => {
    setAnimFailed(false);
  }, [animUrl]);

  if (animUrl && !animFailed) {
    if (isWebm) {
      return (
        <video
          src={animUrl}
          autoPlay
          loop
          muted
          playsInline
          onError={() => setAnimFailed(true)}
          className={`w-full h-full object-contain bg-transparent ${className}`}
        />
      );
    }
    return (
      <img
        src={animUrl}
        alt={gift.name}
        onError={() => setAnimFailed(true)}
        className={`w-full h-full object-contain ${className}`}
      />
    );
  }

  return <GiftArtworkView gift={gift} eager className={`w-full h-full ${className}`} />;
}

function resolveMotionKey(gift: GiftItem): GiftMotionKey {
  const spec = resolveGiftCatalogSpec(gift);
  return spec?.motion || 'rose';
}

function formatReceiverTag(activeGift: ActiveGiftVisual): string {
  const raw = (activeGift.receiverName || '').trim();
  if (
    activeGift.recipientMode === 'ALL_ON_MIC' ||
    raw.toLowerCase().startsWith('all on mic') ||
    raw.toLowerCase() === 'to all'
  ) {
    return 'to all';
  }
  return raw || 'room';
}

function getHeroMotionPreset(motionKey: GiftMotionKey, isFullScreen: boolean) {
  switch (motionKey) {
    case 'rose':
      return {
        initial: { opacity: 0, scale: 0.45, rotate: -14, rotateY: -24, y: 24 },
        animate: {
          opacity: [0, 1, 1, 0],
          scale: [0.45, 1.1, 1.0, 0.94],
          rotate: [-14, 6, -4, 4],
          rotateY: [-24, 14, -8, 12],
          y: [24, -6, -12, -28],
        },
        times: [0, 0.25, 0.78, 1],
      };
    case 'heart_balloons':
      return {
        initial: { opacity: 0, scale: 0.55, y: 80, x: 0, rotateX: 14 },
        animate: {
          opacity: [0, 1, 1, 0],
          scale: [0.55, 1.08, 1.02, 0.92],
          y: [80, 10, -28, -96],
          x: [0, -12, 14, -6],
          rotateX: [14, -6, 6, -10],
        },
        times: [0, 0.22, 0.75, 1],
      };
    case 'crystal_teddy':
      return {
        initial: { opacity: 0, scale: 0.3, y: 48, rotateY: -22 },
        animate: {
          opacity: [0, 1, 1, 1, 0],
          scale: [0.3, 1.18, 0.96, 1.06, 0.9],
          rotateY: [-22, 10, -10, 6, 0],
          y: [48, -16, 4, -8, -18],
        },
        times: [0, 0.22, 0.42, 0.8, 1],
      };
    case 'music_box':
      return {
        initial: { opacity: 0, scale: 0.5, rotate: -6, rotateY: -28, y: 22 },
        animate: {
          opacity: [0, 1, 1, 1, 0],
          scale: [0.5, 1.08, 1.0, 1.04, 0.92],
          rotate: [-6, 4, -4, 3, 0],
          rotateY: [-28, 16, -14, 10, 0],
          y: [22, 0, -4, 0, -14],
        },
        times: [0, 0.2, 0.48, 0.8, 1],
      };
    case 'blue_phoenix':
      return {
        initial: { opacity: 0, x: '-52vw', y: 90, scale: 0.5, rotate: -18, rotateY: -25 },
        animate: {
          opacity: [0, 1, 1, 1, 0],
          x: ['-52vw', '-6vw', '4vw', '14vw', '56vw'],
          y: [90, -28, -8, -32, -110],
          scale: [0.5, 1.14, 1.06, 1.08, 0.78],
          rotate: [-18, 6, -3, 8, 18],
          rotateY: [-25, 12, -8, 14, 24],
        },
        times: [0, 0.28, 0.55, 0.82, 1],
      };
    case 'neon_car':
      return {
        initial: { opacity: 0, x: '-65vw', y: 12, scale: 0.72, rotateY: -22 },
        animate: {
          opacity: [0, 1, 1, 1, 0],
          x: ['-65vw', '3vw', '0vw', '6vw', '68vw'],
          y: [12, 0, -2, 0, -8],
          scale: [0.72, 1.14, 1.05, 1.08, 0.86],
          rotateY: [-22, 10, -4, 8, 20],
        },
        times: [0, 0.22, 0.54, 0.82, 1],
      };
    case 'golden_dragon':
      return {
        initial: { opacity: 0, x: '-44vw', y: 60, scale: 0.55, rotate: -14, rotateY: -28 },
        animate: {
          opacity: [0, 1, 1, 1, 0],
          x: ['-44vw', '16vw', '-12vw', '8vw', '44vw'],
          y: [60, -34, 18, -14, -56],
          scale: [0.55, 1.14, 1.08, 1.1, 0.82],
          rotate: [-14, 10, -8, 6, 14],
          rotateY: [-28, 18, -14, 12, 22],
        },
        times: [0, 0.26, 0.54, 0.8, 1],
      };
    case 'crystal_castle':
      return {
        initial: { opacity: 0, y: 130, scale: 0.65, rotateX: 20 },
        animate: {
          opacity: [0, 1, 1, 1, 0],
          y: [130, -8, 0, -10, -22],
          scale: [0.65, 1.1, 1.02, 1.06, 0.94],
          rotateX: [20, -4, 2, -3, 0],
        },
        times: [0, 0.24, 0.45, 0.85, 1],
      };
    case 'galaxy_crown':
      return {
        initial: { opacity: 0, y: -155, scale: 0.55, rotate: -10, rotateY: -35 },
        animate: {
          opacity: [0, 1, 1, 1, 0],
          y: [-155, 10, 0, -8, -22],
          scale: [0.55, 1.15, 1.02, 1.08, 0.94],
          rotate: [-10, 4, 0, -2, 0],
          rotateY: [-35, 18, -10, 12, 0],
        },
        times: [0, 0.22, 0.4, 0.84, 1],
      };
    case 'celestial_throne':
      return {
        initial: { opacity: 0, y: -135, scale: 0.62, rotateX: -18 },
        animate: {
          opacity: [0, 1, 1, 1, 0],
          y: [-135, 8, -4, -12, -26],
          scale: [0.62, 1.14, 1.04, 1.08, 0.96],
          rotateX: [-18, 6, -3, 4, 0],
        },
        times: [0, 0.22, 0.44, 0.85, 1],
      };
    case 'silver_moon_lantern':
      return {
        initial: { opacity: 0, y: 58, scale: 0.65, rotate: -7, rotateY: -18 },
        animate: {
          opacity: [0, 1, 1, 0],
          y: [58, 0, -18, -56],
          scale: [0.65, 1.08, 1.02, 0.94],
          rotate: [-7, 5, -5, 4],
          rotateY: [-18, 12, -12, 8],
        },
        times: [0, 0.26, 0.78, 1],
      };
    case 'sapphire_bouquet':
      return {
        initial: { opacity: 0, scale: 0.35, rotate: -18, rotateY: -24 },
        animate: {
          opacity: [0, 1, 1, 0],
          scale: [0.35, 1.14, 1.02, 0.92],
          rotate: [-18, 6, 0, 8],
          rotateY: [-24, 14, -8, 10],
        },
        times: [0, 0.26, 0.78, 1],
      };
    case 'jade_swan':
      return {
        initial: { opacity: 0, x: '-36vw', y: 12, scale: 0.72, rotateY: -16 },
        animate: {
          opacity: [0, 1, 1, 0],
          x: ['-36vw', '-2vw', '4vw', '36vw'],
          y: [12, -4, 2, -6],
          scale: [0.72, 1.08, 1.02, 0.86],
          rotateY: [-16, 8, -4, 14],
        },
        times: [0, 0.28, 0.76, 1],
      };
    case 'teal_lotus_fountain':
      return {
        initial: { opacity: 0, y: 95, scale: 0.55, rotateX: 16 },
        animate: {
          opacity: [0, 1, 1, 0],
          y: [95, -6, 0, -14],
          scale: [0.55, 1.12, 1.03, 0.94],
          rotateX: [16, -4, 2, -4],
        },
        times: [0, 0.26, 0.8, 1],
      };
    case 'amethyst_unicorn':
      return {
        initial: { opacity: 0, x: '-50vw', y: 40, scale: 0.6, rotate: -10, rotateY: -20 },
        animate: {
          opacity: [0, 1, 1, 1, 0],
          x: ['-50vw', '-12vw', '4vw', '18vw', '52vw'],
          y: [40, -44, 6, -34, 12],
          scale: [0.6, 1.14, 1.04, 1.08, 0.82],
          rotate: [-10, -4, 6, -4, 8],
          rotateY: [-20, 12, -10, 10, 20],
        },
        times: [0, 0.26, 0.52, 0.78, 1],
      };
    case 'royal_carriage':
      return {
        initial: { opacity: 0, x: '-58vw', y: 8, scale: 0.72, rotateY: -18 },
        animate: {
          opacity: [0, 1, 1, 1, 0],
          x: ['-58vw', '-4vw', '2vw', '8vw', '58vw'],
          y: [8, 0, -4, 0, 6],
          scale: [0.72, 1.1, 1.04, 1.05, 0.86],
          rotateY: [-18, 8, -4, 6, 16],
        },
        times: [0, 0.26, 0.56, 0.82, 1],
      };
    case 'crimson_fire_lion':
      return {
        initial: { opacity: 0, scale: 0.32, y: 64, rotateX: 14 },
        animate: {
          opacity: [0, 1, 1, 1, 0],
          scale: [0.32, 1.24, 1.06, 1.12, 0.92],
          y: [64, -22, 0, -8, -18],
          rotateX: [14, -8, 4, -4, 0],
        },
        times: [0, 0.24, 0.44, 0.82, 1],
      };
    case 'ruby_jet':
      return {
        initial: { opacity: 0, x: '-68vw', y: 120, scale: 0.62, rotate: -8, rotateY: -22 },
        animate: {
          opacity: [0, 1, 1, 1, 0],
          x: ['-68vw', '-4vw', '4vw', '14vw', '72vw'],
          y: [120, -4, -14, -26, -145],
          scale: [0.62, 1.16, 1.08, 1.1, 0.84],
          rotate: [-8, -2, -4, -8, -14],
          rotateY: [-22, 10, -6, 10, 22],
        },
        times: [0, 0.24, 0.55, 0.82, 1],
      };
    case 'celestial_pegasus':
      return {
        initial: { opacity: 0, x: '-56vw', y: 72, scale: 0.58, rotate: -14, rotateY: -24 },
        animate: {
          opacity: [0, 1, 1, 1, 0],
          x: ['-56vw', '-4vw', '4vw', '16vw', '58vw'],
          y: [72, -46, -12, -38, -96],
          scale: [0.58, 1.14, 1.06, 1.08, 0.82],
          rotate: [-14, 4, -4, 6, 14],
          rotateY: [-24, 14, -10, 12, 24],
        },
        times: [0, 0.26, 0.55, 0.82, 1],
      };
    case 'emperor_palace':
      return {
        initial: { opacity: 0, y: 145, scale: 0.58, rotateX: 22 },
        animate: {
          opacity: [0, 1, 1, 1, 0],
          y: [145, -10, 0, -12, -26],
          scale: [0.58, 1.14, 1.04, 1.08, 0.95],
          rotateX: [22, -6, 3, -3, 0],
        },
        times: [0, 0.24, 0.45, 0.85, 1],
      };
    default:
      return {
        initial: { opacity: 0, scale: isFullScreen ? 0.5 : 0.6, y: 36, rotateY: -20 },
        animate: {
          opacity: [0, 1, 1, 0],
          scale: [0.55, 1.1, 1.0, 0.92],
          rotateY: [-20, 12, -8, 10],
          y: [36, -6, 0, -16],
        },
        times: [0, 0.24, 0.8, 1],
      };
  }
}

function GiftIconGlyph({ iconKey, className }: { iconKey: string; className?: string }) {
  switch (iconKey) {
    case 'flower':
    case 'rose':
      return <Flower2 className={className} />;
    case 'mic':
      return <Mic className={className} />;
    case 'crown':
      return <Crown className={className} />;
    case 'ship':
      return <Ship className={className} />;
    case 'flame':
      return <Flame className={className} />;
    case 'zap':
      return <Zap className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    default:
      return <Gem className={className} />;
  }
}

/**
 * THIN ROOM BANNER STRIP (Tier 3: 1,000–9,999 coins)
 * Minimal clean strip — ZERO charm, coins, or XP reward text.
 */
export function TopGiftNotificationBannerStack({
  banners,
  currentRoomId,
  onJoinRoom,
  onDismiss,
}: {
  banners: GiftNotificationEvent[];
  currentRoomId?: string | null;
  onJoinRoom?: (roomId: string) => void;
  onDismiss: (id: string) => void;
}) {
  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[60] w-[92vw] max-w-md flex flex-col gap-1.5 pointer-events-none">
      <AnimatePresence initial={false}>
        {banners.slice(0, 2).map((item) => {
          const showJoinAction = Boolean(
            item.roomId && onJoinRoom && currentRoomId !== item.roomId
          );
          const receiverDisplay =
            item.receiverName && item.receiverName.toLowerCase().startsWith('all on mic')
              ? 'to all'
              : item.receiverName;

          return (
            <motion.div
              key={item.id}
              initial={{ opacity: 0, y: -18, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -18, scale: 0.96 }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-auto flex items-center gap-2.5 px-3 py-1.5 rounded-full bg-slate-950/78 backdrop-blur-md border border-white/15 shadow-lg"
            >
              <RivoAvatar src={item.senderAvatar} name={item.senderName} size="xs" noRing />
              <p className="min-w-0 flex-1 text-xs text-white/95 truncate">
                <span className="font-bold">{item.senderName}</span>
                <span className="text-white/70"> → </span>
                <span className="font-semibold text-white/95">{receiverDisplay}</span>
                <span className="text-white/65"> · </span>
                <span className="font-bold text-amber-300">
                  {item.quantity > 1 ? `${item.quantity}× ` : ''}
                  {item.giftName}
                </span>
              </p>
              <div className="w-7 h-7 shrink-0 flex items-center justify-center bg-transparent">
                <GiftArtworkView
                  gift={{
                    id: item.giftId,
                    name: item.giftName,
                    iconKey: item.giftIconKey,
                    imageUrl: item.giftImageUrl,
                  }}
                  eager
                  className="w-full h-full drop-shadow-md"
                />
              </div>
              {showJoinAction && item.roomId && (
                <button
                  type="button"
                  onClick={() => {
                    onJoinRoom?.(item.roomId!);
                    onDismiss(item.id);
                  }}
                  className="px-2.5 py-1 rounded-full bg-[#FF4D8D] hover:bg-[#F43F80] text-white text-[11px] font-bold inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
                >
                  <span>Join</span>
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

function getTierDurationMs(tier5: GiftAnimationTier5, isShort: boolean): number {
  if (tier5 === 'SERVER_EPIC') return isShort ? 2500 : 5000;
  if (tier5 === 'FULLSCREEN_CINEMATIC') return isShort ? 2200 : 4500;
  if (tier5 === 'LARGE_PARTICLES') return isShort ? 1800 : 3000;
  if (tier5 === 'MEDIUM_CENTER') return isShort ? 1350 : 2000;
  return isShort ? 1200 : 1500;
}

function SingleGiftAnimationStage({
  item,
  staggerSlot,
  isTabVisible,
  lowGraphics,
  onComplete,
  forceFullShowcase = false,
  zIndexOverride,
}: {
  item: ActiveGiftVisual;
  staggerSlot: number;
  isTabVisible: boolean;
  lowGraphics: boolean;
  onComplete: (id: string) => void;
  forceFullShowcase?: boolean;
  zIndexOverride?: string;
}) {
  const tier5 = forceFullShowcase
    ? item.gift.price >= 50_000
      ? 'SERVER_EPIC'
      : item.gift.price >= 1_000
        ? 'FULLSCREEN_CINEMATIC'
        : 'LARGE_PARTICLES'
    : resolveTier5(item);
  const spec = resolveGiftCatalogSpec(item.gift);
  const giftCategory = spec?.category || item.gift.category || 'Classic';
  const motionKey = resolveMotionKey(item.gift);
  const isFullScreen = tier5 === 'FULLSCREEN_CINEMATIC' || tier5 === 'SERVER_EPIC';
  const isLarge = tier5 === 'LARGE_PARTICLES';
  const isMedium = tier5 === 'MEDIUM_CENTER';
  const isSmallFloat = tier5 === 'SMALL_FLOAT' && !forceFullShowcase;
  const isShort = Boolean(item.isShortCombo);
  const accentColor = spec?.accentColor || item.gift.accentColor || '#F5C451';
  const secondaryColor =
    giftCategory === 'Cosmic'
      ? '#C084FC'
      : giftCategory === 'Royal'
        ? '#FDE047'
        : giftCategory === 'Luxury'
          ? '#F59E0B'
          : '#38BDF8';
  const needsShake = motionKey === 'crimson_fire_lion' && !lowGraphics;
  const needsFlash = motionKey === 'ruby_jet' && !lowGraphics;
  const durationMs = forceFullShowcase ? Math.max(3200, getTierDurationMs(tier5, false)) : getTierDurationMs(tier5, isShort);
  const durationSec = durationMs / 1000;
  const heroPreset = getHeroMotionPreset(motionKey, isFullScreen);

  useEffect(() => {
    if (!isTabVisible) return;
    // Play SFX for every non-staggered unit or every 2nd overlapping small unit so rapid x99 stays crisp
    if (!isSmallFloat || staggerSlot === 0 || (item.unitIndex || 1) % 2 === 1) {
      playTieredGiftSfx({
        tier: tier5,
        sound: spec?.sound || null,
        shortCombo: isShort || staggerSlot > 0,
        customSoundUrl: item.gift.soundUrl || null,
      });
    }
    const timer = window.setTimeout(() => onComplete(item.id), durationMs);
    return () => window.clearTimeout(timer);
  }, [
    item.id,
    item.unitIndex,
    item.gift.soundUrl,
    tier5,
    spec?.sound,
    isShort,
    isSmallFloat,
    staggerSlot,
    durationMs,
    onComplete,
    isTabVisible,
  ]);

  // For Tier 1 (< 100), launch smoothly from Send button origin toward receiver seat with subtle fan-out
  const sendOrigin =
    typeof window !== 'undefined'
      ? (window as unknown as { __rivoGiftSendOrigin?: { x: number; y: number } })
          .__rivoGiftSendOrigin
      : undefined;
  const fanIndex = ((item.unitIndex ?? staggerSlot + 1) - 1) % 5;
  const fanSpreadX = (fanIndex - 2) * 28;
  const startOffsetX =
    (sendOrigin && typeof window !== 'undefined'
      ? Math.max(-160, Math.min(160, sendOrigin.x - window.innerWidth * 0.5))
      : 60) + fanSpreadX * 0.45;

  const resolvedZClass = zIndexOverride || (isFullScreen ? 'z-[58]' : 'z-[45]');

  return (
    <motion.div
      key={item.id}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className={`fixed inset-0 pointer-events-none overflow-hidden ${resolvedZClass} ${
        needsShake ? 'rivo-gift-shake' : ''
      }`}
    >
      {/* TIER 1 (< 100): Small gift art floats up from Send button toward receiver's seat (1.5s) */}
      {isSmallFloat ? (
        <div
          className="absolute inset-0 flex items-end justify-center pb-24"
          style={lowGraphics ? undefined : { perspective: '900px' }}
        >
          {!lowGraphics && staggerSlot === 0 && (
            <GiftParticleCanvas
              layer="front"
              motionKey={motionKey}
              tier={tier5}
              paused={!isTabVisible}
              lowGraphics={lowGraphics}
            />
          )}
          <motion.div
            initial={{ opacity: 0, x: startOffsetX, y: 24, scale: 0.55, rotateY: -22 }}
            animate={{
              opacity: [0, 1, 1, 0],
              x: [startOffsetX, startOffsetX * 0.4 + fanSpreadX * 0.5, fanSpreadX * 0.65, fanSpreadX * 0.45],
              y: [24, -100, -255, -355],
              scale: [0.55, 1.1, 1.0, 0.78],
              rotateY: [-22, 14, -10, 12],
            }}
            transition={{
              duration: durationSec,
              times: [0, 0.24, 0.76, 1],
              ease: [0.22, 1, 0.36, 1],
            }}
            style={lowGraphics ? undefined : { transformStyle: 'preserve-3d' }}
            className="w-20 h-20 flex items-center justify-center bg-transparent"
          >
            <GiftStageMedia
              gift={item.gift}
              className="drop-shadow-[0_12px_24px_rgba(0,0,0,0.48)]"
            />
          </motion.div>
        </div>
      ) : (
        <div
          className="absolute inset-0 flex items-center justify-center"
          style={lowGraphics ? undefined : { perspective: '1100px' }}
        >
          {/* TIER 4 & 5 / Preview Backdrop + Volumetric Rays */}
          {(isFullScreen || forceFullShowcase) && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: forceFullShowcase ? [0, 0.84, 0.82, 0.75] : [0, 0.72, 0.66, 0] }}
                transition={{ duration: durationSec, times: [0, 0.14, 0.84, 1] }}
                className="absolute inset-0 bg-slate-950"
              />
              {!lowGraphics && (
                <motion.div
                  initial={{ opacity: 0, rotate: 0, scale: 0.85 }}
                  animate={{
                    opacity: [0, giftCategory === 'Royal' ? 0.5 : 0.4, 0.3, 0],
                    rotate: 95,
                    scale: [0.85, 1.15, 1.25],
                  }}
                  transition={{ duration: durationSec, ease: 'linear' }}
                  className="absolute w-[135vmax] h-[135vmax] rounded-full"
                  style={{
                    background: `repeating-conic-gradient(from 0deg, ${accentColor}38 0deg 8deg, ${secondaryColor}18 8deg 14deg, transparent 14deg 26deg)`,
                  }}
                />
              )}
            </>
          )}

          {/* 3D Tilted Orbital Stage Halo Rings (differentiated by Luxury / Cosmic / Royal) */}
          {!lowGraphics && (isLarge || isFullScreen) && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute flex items-center justify-center"
              style={{ transformStyle: 'preserve-3d' }}
            >
              <div
                className={`rounded-full border-2 rivo-gift-3d-orbit ${
                  isFullScreen ? 'w-72 h-72 sm:w-96 sm:h-96' : 'w-56 h-56'
                }`}
                style={{
                  borderColor: `${accentColor}AA`,
                  boxShadow: `0 0 28px ${accentColor}66, inset 0 0 24px ${accentColor}33`,
                }}
              />
              {(giftCategory === 'Cosmic' || giftCategory === 'Royal' || isFullScreen) && (
                <div
                  className={`absolute rounded-full border rivo-gift-3d-orbit-reverse ${
                    isFullScreen ? 'w-60 h-60 sm:w-80 sm:h-80' : 'w-44 h-44'
                  }`}
                  style={{
                    borderColor: `${secondaryColor}99`,
                    boxShadow: `0 0 20px ${secondaryColor}55`,
                  }}
                />
              )}
            </div>
          )}

          {/* Dual expanding luminous shockwave rings (Tier 2+) */}
          {!lowGraphics && (
            <>
              <motion.div
                initial={{ opacity: 0, scale: 0.28 }}
                animate={{
                  opacity: [0, isFullScreen ? 0.65 : isLarge ? 0.5 : 0.36, 0],
                  scale: [0.28, isFullScreen ? 2.2 : isLarge ? 1.85 : 1.5],
                }}
                transition={{ duration: Math.min(1.4, durationSec * 0.65), ease: [0.16, 1, 0.3, 1] }}
                className={`absolute rounded-full border-2 ${
                  isFullScreen ? 'w-72 h-72' : isLarge ? 'w-56 h-56' : 'w-36 h-36'
                }`}
                style={{
                  borderColor: accentColor,
                  boxShadow: `0 0 28px ${accentColor}66, inset 0 0 20px ${accentColor}33`,
                }}
              />
              {(isLarge || isFullScreen) && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.25 }}
                  animate={{
                    opacity: [0, 0.45, 0],
                    scale: [0.25, isFullScreen ? 2.65 : 2.15],
                  }}
                  transition={{
                    duration: Math.min(1.65, durationSec * 0.72),
                    delay: 0.16,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className={`absolute rounded-full border ${
                    isFullScreen ? 'w-72 h-72' : 'w-56 h-56'
                  }`}
                  style={{
                    borderColor: '#FFFFFF',
                    boxShadow: `0 0 18px ${accentColor}55`,
                  }}
                />
              )}
            </>
          )}

          {/* Volumetric 3D radial aura behind gift */}
          <motion.div
            initial={{ opacity: 0, scale: 0.5 }}
            animate={{
              opacity: [0, isFullScreen ? 0.78 : isLarge ? 0.6 : 0.45, 0.34, 0],
              scale: [0.5, 1.2, 1.04, 1.3],
            }}
            transition={{ duration: durationSec, times: [0, 0.22, 0.78, 1] }}
            className={`absolute rounded-full blur-3xl ${
              isFullScreen ? 'w-80 h-80' : isLarge ? 'w-60 h-60' : 'w-40 h-40'
            }`}
            style={{
              background: `radial-gradient(circle, ${accentColor}AA 0%, ${secondaryColor}40 46%, transparent 76%)`,
            }}
          />

          {/* Bright supersonic flash for Ruby Jet */}
          {needsFlash && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: [0, 0.45, 0] }}
              transition={{ duration: 0.55, delay: 0.28 }}
              className="absolute inset-0 bg-white"
            />
          )}

          {/* Canvas 2D Back Layer */}
          {(isFullScreen || isLarge) && (
            <GiftParticleCanvas
              layer="back"
              motionKey={motionKey}
              tier={tier5}
              paused={!isTabVisible}
              lowGraphics={lowGraphics}
            />
          )}

          {/* 3D HERO GIFT ARTWORK ONLY (custom per-gift motion + 3D tilt & sheen, ZERO reward text) */}
          <motion.div
            initial={heroPreset.initial}
            animate={heroPreset.animate}
            transition={{
              duration: durationSec,
              times: heroPreset.times,
              ease: [0.16, 1, 0.3, 1],
            }}
            style={lowGraphics ? undefined : { transformStyle: 'preserve-3d' }}
            className={`relative z-10 flex items-center justify-center bg-transparent ${
              isFullScreen
                ? 'w-64 h-64 sm:w-80 sm:h-80'
                : isLarge
                  ? 'w-52 h-52 sm:w-60 sm:h-60'
                  : isMedium
                    ? 'w-36 h-36 sm:w-44 sm:h-44'
                    : 'w-24 h-24'
            }`}
          >
            {!lowGraphics && (isLarge || isFullScreen) && (
              <>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-4 rounded-full rivo-gift-halo-sweep opacity-65"
                  style={{
                    background: `radial-gradient(circle, rgba(255,255,255,0.48) 0%, ${accentColor}35 42%, transparent 72%)`,
                  }}
                />
                {(giftCategory === 'Luxury' || giftCategory === 'Royal' || giftCategory === 'Cosmic') && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-2 overflow-hidden rounded-full"
                  >
                    <div
                      className="w-1/2 h-[140%] -top-1/5 bg-gradient-to-r from-transparent via-white/30 to-transparent rivo-gift-holo-sweep"
                    />
                  </div>
                )}
              </>
            )}
            <GiftStageMedia
              gift={item.gift}
              className="drop-shadow-[0_22px_42px_rgba(0,0,0,0.65)]"
            />
          </motion.div>

          {/* Canvas 2D Front Layer */}
          <div className="absolute inset-0 z-20 pointer-events-none">
            <GiftParticleCanvas
              layer="front"
              motionKey={motionKey}
              tier={tier5}
              paused={!isTabVisible}
              lowGraphics={lowGraphics}
            />
          </div>
        </div>
      )}
    </motion.div>
  );
}

/**
 * RIVO 5-TIER PER-UNIT GIFT ANIMATION ENGINE (ONLY THE GIFT)
 *
 * - Plays once for every unit sent (x10 -> 10 plays, x99 -> 99 plays) in queue.
 * - < 100 coin gifts may overlap with a 250ms stagger; >= 100 coin gifts play sequentially.
 * - Strictly zero reward text (NO charm, NO received coins, NO XP, NO coin prices).
 * - Allowed chrome ONLY:
 *   - Small "Sender -> Receiver" (or "Sender -> to all") tag at top-left
 *   - "COMBO xN" badge when repeated within 3s
 *   - "Skip" button for current animation, and "Skip all" when > 3 waiting
 * - Queue NEVER blocks tapping the room UI (pointer-events-none except tiny Skip/Mute cluster).
 */
export function GiftAnimationOverlay({
  queue,
  activeGift,
  onComplete,
  onCompleteItem,
  onSkipCurrent,
  onSkipAll,
}: {
  queue?: ActiveGiftVisual[];
  activeGift?: ActiveGiftVisual | null;
  onComplete?: () => void;
  onCompleteItem?: (id: string) => void;
  onSkipCurrent?: () => void;
  onSkipAll?: () => void;
}) {
  const isTabVisible = useDocumentVisibility();
  const [lowGraphics] = useLowGraphicsMode();
  const [muted, setMuted] = useState<boolean>(() => isGiftSoundMuted());
  const [smallActiveSlots, setSmallActiveSlots] = useState(1);

  const items = queue ?? (activeGift ? [activeGift] : []);
  const headItem = items[0] || null;
  const headIsSmall = headItem ? resolveTier5(headItem) === 'SMALL_FLOAT' : false;

  // Count consecutive leading < 100 coin items eligible to overlap with 250ms stagger
  let consecutiveSmallCount = 0;
  if (headIsSmall) {
    for (let i = 0; i < Math.min(items.length, 6); i++) {
      if (resolveTier5(items[i]) === 'SMALL_FLOAT') {
        consecutiveSmallCount += 1;
      } else {
        break;
      }
    }
  }

  useEffect(() => {
    if (!headItem || !headIsSmall) {
      setSmallActiveSlots(1);
      return;
    }
    if (smallActiveSlots > consecutiveSmallCount) {
      setSmallActiveSlots(Math.max(1, consecutiveSmallCount));
      return;
    }
    if (smallActiveSlots < consecutiveSmallCount) {
      const timer = window.setTimeout(() => {
        setSmallActiveSlots((prev) => Math.min(consecutiveSmallCount, prev + 1));
      }, 250);
      return () => window.clearTimeout(timer);
    }
  }, [headItem?.id, headIsSmall, smallActiveSlots, consecutiveSmallCount]);

  const activeItems = !headItem
    ? []
    : headIsSmall
      ? items.slice(0, Math.max(1, Math.min(smallActiveSlots, consecutiveSmallCount)))
      : [headItem];

  const waitingCount = Math.max(0, items.length - activeItems.length);
  const showSkipAll = waitingCount > 3 && Boolean(onSkipAll);

  useEffect(() => {
    setMuted(isGiftSoundMuted());
  }, [headItem?.id]);

  const handleCompleteOne = React.useCallback(
    (id: string) => {
      if (onCompleteItem) {
        onCompleteItem(id);
      } else {
        onComplete?.();
      }
    },
    [onCompleteItem, onComplete]
  );

  const handleSkipOne = () => {
    if (onSkipCurrent) {
      onSkipCurrent();
    } else if (headItem && onCompleteItem) {
      onCompleteItem(headItem.id);
    } else {
      onComplete?.();
    }
  };

  const toggleMute = () => {
    unlockGiftAudio();
    const next = !muted;
    setMuted(next);
    setGiftSoundMuted(next);
  };

  if (!isTabVisible || activeItems.length === 0 || !headItem) return null;

  const senderLabel = headItem.senderName || '';
  const receiverLabel = formatReceiverTag(headItem);
  const comboCount = headItem.comboCount || 1;

  return (
    <>
      <AnimatePresence>
        {activeItems.map((item, idx) => (
          <SingleGiftAnimationStage
            key={item.id}
            item={item}
            staggerSlot={idx}
            isTabVisible={isTabVisible}
            lowGraphics={lowGraphics}
            onComplete={handleCompleteOne}
          />
        ))}
      </AnimatePresence>

      {/* ALLOWED CHROME #1: Small "Sender -> Receiver" (or "to all") tag at top-left */}
      {senderLabel && (
        <motion.div
          key={`tag_${headItem.baseTransactionId || headItem.id}`}
          initial={{ opacity: 0, x: -16 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -16 }}
          transition={{ duration: 0.2 }}
          className="pointer-events-none fixed top-4 left-4 z-[66] max-w-[58vw] px-3 py-1.5 rounded-full bg-slate-950/65 backdrop-blur-md border border-white/15 shadow-lg flex items-center gap-1.5 text-xs font-semibold text-white"
        >
          <span className="truncate font-bold">{senderLabel}</span>
          <span className="text-white/60 shrink-0">→</span>
          <span className="truncate text-white/95">{receiverLabel}</span>
        </motion.div>
      )}

      {/* ALLOWED CHROME #2: "COMBO xN" badge when repeated within 3 seconds */}
      {comboCount >= 2 && (
        <motion.div
          key={`combo_${comboCount}`}
          initial={{ scale: 0.65, opacity: 0 }}
          animate={{ scale: [0.65, 1.2, 1], opacity: 1 }}
          transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
          className="pointer-events-none fixed top-14 left-4 z-[66] px-3 py-1 rounded-full bg-gradient-to-r from-[#FF4D8D] to-[#F59E0B] text-white text-xs font-black tracking-wider shadow-[0_6px_20px_rgba(255,77,141,0.45)]"
        >
          COMBO x{comboCount}
        </motion.div>
      )}

      {/* ALLOWED CHROME #3: Mute + "Skip" + "Skip all" (when > 3 waiting); never blocks screen taps */}
      <div className="pointer-events-auto fixed top-4 right-4 z-[68] flex items-center gap-1.5">
        <button
          type="button"
          onClick={toggleMute}
          aria-label={muted ? 'Unmute gift sound' : 'Mute gift sound'}
          className="w-8 h-8 rounded-full bg-slate-950/75 hover:bg-slate-900 border border-white/20 text-white flex items-center justify-center backdrop-blur-md cursor-pointer"
        >
          {muted ? (
            <VolumeX className="w-3.5 h-3.5 text-rose-300" />
          ) : (
            <Volume2 className="w-3.5 h-3.5 text-amber-300" />
          )}
        </button>
        <button
          type="button"
          onClick={handleSkipOne}
          aria-label="Skip current gift animation"
          className="h-8 px-3 rounded-full bg-slate-950/75 hover:bg-slate-900 border border-white/25 text-white text-[11px] font-bold inline-flex items-center gap-1 backdrop-blur-md cursor-pointer"
        >
          <span>Skip</span>
          <X className="w-3 h-3" />
        </button>
        {showSkipAll && (
          <button
            type="button"
            onClick={onSkipAll}
            aria-label="Skip all queued gift animations"
            className="h-8 px-3 rounded-full bg-rose-600/85 hover:bg-rose-500 border border-rose-300/40 text-white text-[11px] font-bold inline-flex items-center gap-1 backdrop-blur-md cursor-pointer"
          >
            <span>Skip all</span>
            <span className="text-[10px] font-mono-num text-white/90">({waitingCount})</span>
          </button>
        )}
      </div>
    </>
  );
}

/**
 * Helper determining whether the gold "Join" or "View" CTA should be shown on a big-gift banner.
 * Exported for unit/QA verification.
 */
export function resolveBigGiftBannerAction(
  banner: ServerGiftBannerPayload,
  currentRoomId?: string | null,
  currentUid?: string | null
): 'JOIN' | 'VIEW' | 'NONE' {
  const isRoomGift = banner.targetType !== 'PROFILE' && Boolean(banner.roomId);
  if (isRoomGift && banner.roomId) {
    if (currentRoomId && currentRoomId === banner.roomId) return 'NONE';
    if (banner.roomIsPrivate) return 'NONE';
    if (banner.roomStatus === 'CLOSED') return 'NONE';
    if (banner.roomHasPassword) {
      const isInvited =
        Boolean(currentUid) &&
        ((banner.invitedUids || []).includes(currentUid!) || banner.senderUid === currentUid);
      if (!isInvited) return 'NONE';
    }
    return 'JOIN';
  }
  if (banner.receiverUid || banner.senderUid) {
    return 'VIEW';
  }
  return 'NONE';
}

/**
 * Pure queue upsert helper for server-wide big-gift banners:
 * - If a banner with the same id or comboIdempotencyKey is already active or queued,
 *   updates it IN PLACE (monotonically preserving the highest count/coins/updateSeq).
 * - Otherwise enqueues it at the tail (1 active + up to maxQueuedBanners waiting).
 * Exported for shared use in App.tsx and QA tests.
 */
export function upsertServerGiftBannerQueue(
  prev: ServerGiftBannerPayload[],
  incoming: ServerGiftBannerPayload,
  dismissedIds?: Set<string>
): ServerGiftBannerPayload[] {
  const existingIdx = prev.findIndex(
    (b) =>
      b.id === incoming.id ||
      (Boolean(incoming.comboIdempotencyKey) &&
        b.comboIdempotencyKey === incoming.comboIdempotencyKey)
  );
  if (existingIdx !== -1) {
    const existing = prev[existingIdx];
    const nextQty = Math.max(Number(existing.quantity || 1), Number(incoming.quantity || 1));
    const nextCoins = Math.max(Number(existing.totalCoins || 0), Number(incoming.totalCoins || 0));
    const nextSeq = Math.max(Number(existing.updateSeq || 1), Number(incoming.updateSeq || 1));
    const merged: ServerGiftBannerPayload = {
      ...existing,
      ...incoming,
      quantity: nextQty,
      totalCoins: nextCoins,
      updateSeq: nextSeq,
      customMessage: incoming.customMessage || existing.customMessage || null,
    };
    const next = [...prev];
    next[existingIdx] = merged;
    return next;
  }

  if (
    dismissedIds &&
    (dismissedIds.has(incoming.id) ||
      (incoming.comboIdempotencyKey ? dismissedIds.has(incoming.comboIdempotencyKey) : false))
  ) {
    return prev;
  }

  if (prev.length === 0) return [incoming];
  const active = prev[0];
  const waiting = [...prev.slice(1), incoming];
  const trimmedWaiting =
    waiting.length > BIG_GIFT_CONFIG.maxQueuedBanners
      ? waiting.slice(waiting.length - BIG_GIFT_CONFIG.maxQueuedBanners)
      : waiting;
  return [active, ...trimmedWaiting];
}

/**
 * SERVER-WIDE BIG-GIFT ANNOUNCEMENT BANNER (single gift unit price > 49,000 coins)
 * Slim gold-bordered pill positioned under the top bar (z-[135]), visible on every screen.
 * Left: gift image with live count ("x10") printed on it.
 * Center: scrolling line "<sender> has sent <gift> x10 to <receiver>" + total coins + optional message.
 * Right: gold "Join" (open/invited room) or "View" (profile) button.
 * Slides in from right, holds while combo grows (restarting 6s hold on each update), slides out to left.
 */
export function TopServerGiftBanner({
  banner,
  currentRoomId,
  currentUid,
  onJoinRoom,
  onViewProfile,
  onDismiss,
}: {
  banner: ServerGiftBannerPayload | null;
  currentRoomId?: string | null;
  currentUid?: string | null;
  onJoinRoom?: (roomId: string) => void;
  onViewProfile?: (uid: string) => void;
  onDismiss: () => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLDivElement | null>(null);
  const lastBannerIdRef = useRef<string | null>(null);
  const [marqueeShiftPx, setMarqueeShiftPx] = useState(0);

  // Hold 6 seconds after slide-in, and restart a fresh 6-second hold on every live combo update
  useEffect(() => {
    if (!banner) {
      lastBannerIdRef.current = null;
      return;
    }
    const isNewBanner = lastBannerIdRef.current !== banner.id;
    lastBannerIdRef.current = banner.id;
    const holdDelayMs = isNewBanner
      ? BIG_GIFT_CONFIG.bannerSlideInMs + BIG_GIFT_CONFIG.bannerHoldMs
      : BIG_GIFT_CONFIG.bannerHoldMs;
    const t = window.setTimeout(onDismiss, holdDelayMs);
    return () => window.clearTimeout(t);
  }, [
    banner?.id,
    banner?.quantity,
    banner?.totalCoins,
    banner?.updateSeq,
    banner?.updatedAt,
    onDismiss,
  ]);

  // Measure whether text overflows container to activate smooth marquee scroll
  useEffect(() => {
    if (!banner) {
      setMarqueeShiftPx(0);
      return;
    }
    const measure = () => {
      const trackEl = trackRef.current;
      const textEl = textRef.current;
      if (!trackEl || !textEl) return;
      const overflow = Math.ceil(textEl.scrollWidth - trackEl.clientWidth);
      setMarqueeShiftPx(overflow > 6 ? -(overflow + 16) : 0);
    };
    const raf = window.requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', measure);
    };
  }, [
    banner?.id,
    banner?.quantity,
    banner?.totalCoins,
    banner?.customMessage,
    banner?.senderName,
    banner?.receiverName,
    banner?.giftName,
  ]);

  const actionType = banner
    ? resolveBigGiftBannerAction(banner, currentRoomId, currentUid)
    : 'NONE';

  const displayQuantity = banner ? Math.max(1, Math.floor(Number(banner.quantity || 1))) : 1;

  const displayTotalCoins = banner
    ? Math.max(
        Number(banner.totalCoins || 0),
        Number(banner.giftPrice || 0) * displayQuantity
      )
    : 0;

  const displayReceiver = banner
    ? banner.recipientMode === 'ALL_ON_MIC' ||
      banner.receiverName.toLowerCase().startsWith('all on mic')
      ? 'All on Mic'
      : banner.receiverName
    : '';

  return (
    <AnimatePresence mode="wait">
      {banner && (
        <motion.div
          key={banner.id}
          initial={{ x: '100vw', opacity: 0.92 }}
          animate={{
            x: 0,
            opacity: 1,
            transition: {
              duration: BIG_GIFT_CONFIG.bannerSlideInMs / 1000,
              ease: [0.22, 1, 0.36, 1],
            },
          }}
          exit={{
            x: '-100vw',
            opacity: 0.85,
            transition: {
              duration: BIG_GIFT_CONFIG.bannerSlideOutMs / 1000,
              ease: [0.4, 0, 1, 1],
            },
          }}
          className="fixed top-[calc(env(safe-area-inset-top)+56px)] inset-x-0 z-[135] px-2.5 sm:px-4 flex justify-center pointer-events-none"
        >
          <div
            role="status"
            aria-live="polite"
            onClick={onDismiss}
            title="Tap to dismiss"
            className="pointer-events-auto relative w-full max-w-xl h-11 sm:h-12 rounded-full border-[1.5px] border-[#F5C451]/90 bg-gradient-to-r from-[#1A0826]/94 via-[#2A1040]/94 to-[#1B0928]/94 backdrop-blur-md shadow-[0_8px_28px_rgba(0,0,0,0.55),0_0_16px_rgba(245,196,81,0.32)] px-2 sm:px-2.5 flex items-center gap-2.5 cursor-pointer overflow-hidden"
          >
            {/* Left: Gift Image with live count ("x10") printed directly on it */}
            <div className="relative w-9 h-9 sm:w-10 sm:h-10 shrink-0 flex items-center justify-center">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-black/30 border border-[#F5C451]/55 p-0.5 flex items-center justify-center overflow-hidden">
                <GiftArtworkView
                  gift={{
                    id: banner.giftId,
                    name: banner.giftName,
                    iconKey: banner.giftIconKey || 'celestial_throne',
                    imageUrl:
                      banner.giftImageUrl ||
                      getGiftArtwork(banner.giftIconKey || 'celestial_throne', banner.giftName),
                  }}
                  eager
                  className="w-full h-full object-contain drop-shadow"
                />
              </div>
              <motion.span
                key={`${banner.id}-qty-${displayQuantity}`}
                initial={{ scale: 1.32 }}
                animate={{ scale: 1 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="absolute -bottom-0.5 -right-1 min-w-[20px] h-[16px] px-1 rounded-full bg-gradient-to-r from-[#2D0E42] to-[#1A0726] border border-[#F5C451] text-[#FFE082] text-[9.5px] font-black font-mono-num leading-none inline-flex items-center justify-center shadow-[0_2px_6px_rgba(0,0,0,0.75)]"
              >
                x{displayQuantity}
              </motion.span>
            </div>

            {/* Center: Single Scrolling Marquee Line */}
            <div ref={trackRef} className="min-w-0 flex-1 overflow-hidden whitespace-nowrap">
              <div
                ref={textRef}
                style={
                  marqueeShiftPx < 0
                    ? ({ '--rivo-marquee-shift': `${marqueeShiftPx}px` } as React.CSSProperties)
                    : undefined
                }
                className={`inline-flex items-center gap-1 text-[11.5px] sm:text-xs font-semibold text-white whitespace-nowrap ${
                  marqueeShiftPx < 0 ? 'rivo-banner-marquee' : ''
                }`}
              >
                <span className="text-[#FCE3A1] font-bold">{banner.senderName}</span>
                <span className="text-white/85 font-normal">has sent</span>
                <span className="text-[#FFD97D] font-bold">
                  {banner.giftName} x{displayQuantity}
                </span>
                <span className="text-white/85 font-normal">to</span>
                <span className="text-[#FCE3A1] font-bold">{displayReceiver}</span>
                <span className="inline-flex items-center gap-0.5 font-mono-num font-extrabold text-[#F5C542] mx-1">
                  <CoinIcon size="xs" className="shrink-0" />
                  <span>{displayTotalCoins.toLocaleString()}</span>
                </span>
                {banner.customMessage && (
                  <span className="ml-0.5 italic font-normal text-[#FFF1C7]">
                    “{banner.customMessage}”
                  </span>
                )}
              </div>
            </div>

            {/* Right: Gold "Join" (open/invited room) or Gold "View" (profile gift) */}
            {actionType === 'JOIN' && banner.roomId && onJoinRoom && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onJoinRoom(banner.roomId!);
                  onDismiss();
                }}
                className="h-7 px-3 rounded-full bg-gradient-to-r from-[#FCE3A1] via-[#F5C451] to-[#D99B26] hover:brightness-110 active:scale-95 text-[#1A0D02] text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 shadow-[0_2px_10px_rgba(245,196,81,0.45)] cursor-pointer transition"
              >
                <span>Join</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            )}

            {actionType === 'VIEW' && onViewProfile && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onViewProfile(banner.receiverUid || banner.senderUid);
                  onDismiss();
                }}
                className="h-7 px-3 rounded-full bg-gradient-to-r from-[#FCE3A1] via-[#F5C451] to-[#D99B26] hover:brightness-110 active:scale-95 text-[#1A0D02] text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 shadow-[0_2px_10px_rgba(245,196,81,0.45)] cursor-pointer transition"
              >
                <span>View</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Compatibility export — rewards are shown ONLY inside chat cards, never as floating animation popups.
 */
export function ReturnRewardNotificationBanner(_props: {
  payload: DeliveredReturnRewardPayload | null;
  onDismiss: () => void;
}) {
  return null;
}

export function GiftReturnRewardOverlay(props: {
  delivered: DeliveredReturnRewardPayload | null;
  onDismiss: () => void;
}) {
  return <ReturnRewardNotificationBanner payload={props.delivered} onDismiss={props.onDismiss} />;
}

/**
 * Full-screen Gift Animation Preview Modal (before sending).
 * Plays the selected gift's full 3D stage animation cleanly on top of the Gift Store Sheet
 * without deducting any coins or making any backend call.
 */
export function GiftPreviewStageOverlay({
  gift,
  onClose,
}: {
  gift: GiftItem | null;
  onClose: () => void;
}) {
  const isTabVisible = useDocumentVisibility();
  const [lowGraphics] = useLowGraphicsMode();
  const [muted, setMuted] = useState<boolean>(() => isGiftSoundMuted());
  const [replaySeq, setReplaySeq] = useState(0);

  useEffect(() => {
    setMuted(isGiftSoundMuted());
    setReplaySeq((s) => s + 1);
  }, [gift?.id]);

  if (!gift) return null;

  const previewItem: ActiveGiftVisual = {
    id: `preview_${gift.id}_${replaySeq}`,
    gift,
    isCinematic: true,
    animationTier: gift.animationTier,
    quantity: 1,
    sendTotalCoins: gift.price,
  };

  const toggleMute = () => {
    unlockGiftAudio();
    const next = !muted;
    setMuted(next);
    setGiftSoundMuted(next);
  };

  return (
    <div
      className="fixed inset-0 z-[145] pointer-events-auto"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <SingleGiftAnimationStage
        key={previewItem.id}
        item={previewItem}
        staggerSlot={0}
        isTabVisible={isTabVisible}
        lowGraphics={lowGraphics}
        forceFullShowcase
        zIndexOverride="z-[146]"
        onComplete={() => {
          // Replay automatically once finished until user closes or taps Replay
          setReplaySeq((s) => s + 1);
        }}
      />

      {/* Top Preview Controls (zero reward numbers) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="fixed top-4 inset-x-4 z-[148] flex items-center justify-between gap-2 pointer-events-auto"
      >
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-950/75 border border-white/20 backdrop-blur-md text-xs text-white shadow-lg">
          <Eye className="w-3.5 h-3.5 text-amber-300" />
          <span className="font-bold">Preview</span>
          <span className="text-white/60">·</span>
          <span className="font-semibold text-amber-200 truncate max-w-[140px]">{gift.name}</span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute preview sound' : 'Mute preview sound'}
            className="w-9 h-9 rounded-full bg-slate-950/80 hover:bg-slate-900 border border-white/20 text-white flex items-center justify-center backdrop-blur-md cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-300" /> : <Volume2 className="w-4 h-4 text-amber-300" />}
          </button>
          <button
            type="button"
            onClick={() => setReplaySeq((s) => s + 1)}
            aria-label="Replay gift preview"
            className="h-9 px-3 rounded-full bg-slate-950/80 hover:bg-slate-900 border border-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5 backdrop-blur-md cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Replay</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close gift preview"
            className="h-9 px-3.5 rounded-full bg-white text-slate-950 hover:bg-slate-100 text-xs font-extrabold inline-flex items-center gap-1 shadow-lg cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close</span>
          </button>
        </div>
      </div>

      <div className="fixed bottom-8 inset-x-0 z-[148] flex justify-center pointer-events-none px-4">
        <span className="px-3.5 py-1.5 rounded-full bg-slate-950/70 border border-white/15 text-[11px] font-medium text-white/85 backdrop-blur-md">
          Tap anywhere or Close to return · No coins deducted
        </span>
      </div>
    </div>
  );
}

export { GiftIconGlyph };
