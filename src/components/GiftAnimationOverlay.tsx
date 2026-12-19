import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Crown,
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
import { Gift3DStageCanvas, resolveGiftStageDurationMs } from './Gift3DStageCanvas';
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
  isTabVisible,
  lowGraphics,
  onComplete,
  replayKey = 0,
  forceFullShowcase = false,
  zIndexOverride,
}: {
  item: ActiveGiftVisual;
  isTabVisible: boolean;
  lowGraphics: boolean;
  onComplete: (id: string) => void;
  replayKey?: number;
  forceFullShowcase?: boolean;
  zIndexOverride?: string;
}) {
  const tier5 = resolveTier5(item);
  const spec = resolveGiftCatalogSpec(item.gift);
  const isShort = Boolean(item.isShortCombo) && !forceFullShowcase;
  const durationMs = resolveGiftStageDurationMs(
    item.gift,
    isShort,
    forceFullShowcase ? resolveGiftAnimationTier5(Number(item.gift?.price || 0)) : tier5
  );
  const completedRef = useRef(false);

  const finishOnce = React.useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onComplete(item.id);
  }, [item.id, onComplete]);

  useEffect(() => {
    completedRef.current = false;
  }, [item.id, replayKey]);

  useEffect(() => {
    if (!isTabVisible) return;
    playTieredGiftSfx({
      tier: tier5,
      sound: spec?.sound || null,
      shortCombo: isShort,
      customSoundUrl: item.gift.soundUrl || null,
    });
    // Safety watchdog so queue can never hang if WebGL is throttled in background
    const watchdog = window.setTimeout(finishOnce, durationMs + 700);
    return () => window.clearTimeout(watchdog);
  }, [item.id, replayKey, item.gift.soundUrl, tier5, spec?.sound, isShort, durationMs, isTabVisible, finishOnce]);

  const resolvedZClass = zIndexOverride || 'z-[140]';

  return (
    <motion.div
      key={`${item.id}_${replayKey}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className={`fixed inset-0 w-screen h-dvh pointer-events-none overflow-hidden ${resolvedZClass}`}
    >
      <Gift3DStageCanvas
        gift={item.gift}
        durationMs={durationMs}
        replayKey={replayKey}
        lowGraphics={lowGraphics}
        paused={!isTabVisible}
        onComplete={finishOnce}
      />
    </motion.div>
  );
}

/**
 * RIVO ULTRA-HD FULL-SCREEN 3D GIFT ANIMATION STAGE (100% TEXT-FREE)
 *
 * - Plays strictly ONE WebGL gift stage at a time so Android WebView never hits context limits.
 * - Strictly zero text, gift names, coin prices, usernames, labels, logos, banners, notifications,
 *   watermarks, Skip/Mute buttons, or UI overlays during live full-screen playback.
 */
export function GiftAnimationOverlay({
  queue,
  activeGift,
  onComplete,
  onCompleteItem,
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

  const items = queue ?? (activeGift ? [activeGift] : []);
  const headItem = items[0] || null;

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

  if (!isTabVisible || !headItem) return null;

  return (
    <AnimatePresence>
      <SingleGiftAnimationStage
        key={headItem.id}
        item={headItem}
        isTabVisible={isTabVisible}
        lowGraphics={lowGraphics}
        onComplete={handleCompleteOne}
      />
    </AnimatePresence>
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
 * Plays the selected gift's exact same Three.js 3D stage animation as real sending
 * without deducting any coins or making any backend call.
 * Controls are pinned to the bottom safe-area edge with solid translucent surfaces
 * (zero backdrop-blur over WebGL) so the center 3D viewport stays 100% unobstructed.
 */
export function GiftPreviewStageOverlay({
  gift,
  giftList,
  onSelectGift,
  onClose,
}: {
  gift: GiftItem | null;
  giftList?: GiftItem[];
  onSelectGift?: (nextGift: GiftItem) => void;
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

  const list = giftList && giftList.length > 0 ? giftList : [];
  const currentIndex = gift ? list.findIndex((g) => g.id === gift.id) : -1;
  const canCycle = list.length > 1 && Boolean(onSelectGift);

  const goPrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canCycle || !onSelectGift) return;
    unlockGiftAudio();
    const prevIdx = currentIndex <= 0 ? list.length - 1 : currentIndex - 1;
    onSelectGift(list[prevIdx]);
  };

  const goNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canCycle || !onSelectGift) return;
    unlockGiftAudio();
    const nextIdx = currentIndex < 0 || currentIndex >= list.length - 1 ? 0 : currentIndex + 1;
    onSelectGift(list[nextIdx]);
  };

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    unlockGiftAudio();
    const next = !muted;
    setMuted(next);
    setGiftSoundMuted(next);
  };

  const handleReplay = (e: React.MouseEvent) => {
    e.stopPropagation();
    unlockGiftAudio();
    setReplaySeq((s) => s + 1);
  };

  return (
    <AnimatePresence>
      {gift && (
        <motion.div
          key="gift_preview_overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22 }}
          className="fixed inset-0 w-screen h-dvh z-[145] pointer-events-auto bg-[#05030e]"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
        >
          <SingleGiftAnimationStage
            item={{
              id: `preview_${gift.id}`,
              gift,
              isCinematic: true,
              animationTier: gift.animationTier,
              quantity: 1,
              sendTotalCoins: gift.price,
            }}
            replayKey={replaySeq}
            isTabVisible={isTabVisible}
            lowGraphics={lowGraphics}
            forceFullShowcase
            zIndexOverride="z-[146]"
            onComplete={() => {
              // Automatically loop cleanly so the preview stage never sits dark
              setReplaySeq((s) => s + 1);
            }}
          />

          {/* Compact bottom-edge control dock (no backdrop-blur over WebGL, center stays unobstructed) */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="fixed bottom-[max(env(safe-area-inset-bottom),16px)] inset-x-0 z-[148] px-3 flex justify-center pointer-events-none"
          >
            <div className="pointer-events-auto max-w-[96vw] flex items-center gap-1.5 px-2.5 py-2 rounded-2xl bg-[#0b0816]/90 border border-white/15 shadow-[0_12px_32px_rgba(0,0,0,0.65)]">
              {canCycle && (
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label="Previous gift preview"
                  className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer shrink-0 transition active:scale-95"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              )}

              <div className="px-1.5 min-w-0 max-w-[140px] sm:max-w-[200px]">
                <p className="text-[11px] font-bold text-white truncate leading-tight">
                  {gift.name}
                </p>
                <p className="text-[10px] text-white/60 leading-tight font-mono-num">
                  {canCycle && currentIndex >= 0
                    ? `${currentIndex + 1}/${list.length} · Preview`
                    : 'Preview'}
                </p>
              </div>

              {canCycle && (
                <button
                  type="button"
                  onClick={goNext}
                  aria-label="Next gift preview"
                  className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer shrink-0 transition active:scale-95"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}

              <div className="w-px h-6 bg-white/15 mx-0.5 shrink-0" />

              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute preview sound' : 'Mute preview sound'}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer shrink-0 transition active:scale-95"
              >
                {muted ? (
                  <VolumeX className="w-4 h-4 text-rose-300" />
                ) : (
                  <Volume2 className="w-4 h-4 text-amber-300" />
                )}
              </button>

              <button
                type="button"
                onClick={handleReplay}
                aria-label="Replay gift preview"
                className="h-9 px-3 rounded-xl bg-white/12 hover:bg-white/22 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition active:scale-95"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Replay</span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose();
                }}
                aria-label="Close gift preview"
                className="h-9 px-3 rounded-xl bg-white text-slate-950 hover:bg-slate-100 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer shrink-0 transition active:scale-95"
              >
                <X className="w-3.5 h-3.5" />
                <span>Close</span>
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export { GiftIconGlyph };
