import React from 'react';
import type { CharmTier, RoomType } from '../types/rivo';
import { VipBadge, type VipBadgeProps } from './VipBadge';
export { VipBadge, type VipBadgeProps };

/**
 * Approved individual transparent PNG badge assets extracted from the 3 official
 * RIVO badge collection sheets. Original aspect ratios, decorative wings, crowns,
 * shields, and dragons are preserved with genuine alpha transparency.
 *
 * Room Level Badges 11–15 are stored on disk under /assets/badges/room/room_11..15.png
 * and kept strictly locked/unused until room progression is expanded beyond Level 10.
 */
export const LOCKED_FUTURE_ROOM_LEVEL_BADGES = [11, 12, 13, 14, 15] as const;

export type BadgeSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const HEIGHT_CLASS: Record<BadgeSize, string> = {
  xs: 'h-5',
  sm: 'h-7',
  md: 'h-9',
  lg: 'h-11',
  xl: 'h-14',
};

const CHARM_NUM_TEXT_CLASS: Record<BadgeSize, string> = {
  xs: 'text-[9px]',
  sm: 'text-[11px]',
  md: 'text-[12.5px]',
  lg: 'text-[14px]',
  xl: 'text-[16px]',
};

export function getVipBadgePath(vipLevel: number): string | null {
  const lvl = Math.floor(vipLevel || 0);
  if (lvl < 1) return null;
  const clamped = Math.min(15, lvl);
  return `/assets/badges/vip/vip_${clamped}.png`;
}

export function getCharmTierForBatch(batch: number): CharmTier {
  const clamped = Math.max(1, Math.min(25, Math.floor(batch || 1)));
  if (clamped <= 3) return 'STAR';
  if (clamped <= 7) return 'CROWN';
  if (clamped <= 11) return 'LEGEND';
  return 'LEGENDARY';
}

export function getCharmTierLabel(tier: CharmTier): string {
  switch (tier) {
    case 'STAR':
      return 'Star';
    case 'CROWN':
      return 'Crown';
    case 'LEGEND':
      return 'Legend';
    case 'LEGENDARY':
      return 'Legendary';
  }
}

export function getCharmBatchInfo(charmBatch: number, explicitTier?: CharmTier): {
  batch: number;
  tier: CharmTier;
  tierLabel: string;
  path: string;
} {
  const batch = Math.max(1, Math.min(25, Math.floor(charmBatch || 1)));
  const tier = explicitTier || getCharmTierForBatch(batch);
  return {
    batch,
    tier,
    tierLabel: getCharmTierLabel(tier),
    path: `/assets/badges/charm/charm_${batch}.png`,
  };
}

/**
 * All rooms start at Level 1 and progress upward infinitely (Levels 1 -> ∞).
 * Artwork files exist for room_1.png .. room_15.png; levels > 15 reuse room_15.png.
 */
export function getRoomLevelBadgePath(
  roomLevel: number,
  _roomType: RoomType = 'ADVANCED'
): string | null {
  const lvl = Math.max(1, Math.floor(roomLevel || 1));
  const artLevel = Math.min(15, lvl);
  return `/assets/badges/room/room_${artLevel}.png`;
}

export const RivoVipBadge: React.FC<{
  level: number;
  size?: number | BadgeSize;
  active?: boolean;
  className?: string;
}> = ({ level, size = 'md', active = true, className = '' }) => {
  return <VipBadge level={level} size={size} active={active} className={className} />;
};

const CHARM_SHORT_TIERS: readonly { threshold: number; suffix: string }[] = [
  { threshold: 1e18, suffix: 'Qi' },
  { threshold: 1e15, suffix: 'Q' },
  { threshold: 1e12, suffix: 'T' },
  { threshold: 1e9, suffix: 'B' },
  { threshold: 1e6, suffix: 'M' },
  { threshold: 1e3, suffix: 'K' },
];

/**
 * Formats Charm Points in compact notation:
 * - Below 1,000: exact integer (e.g. 450)
 * - 1,000+: automatic short notation (95K, 1M, 1.5M, 10M, 100M, 1B, 1T, ...)
 */
export function formatCharmCountShort(charmPoints: number): string {
  const safe = Math.max(0, Math.floor(Number(charmPoints) || 0));
  if (safe < 1_000) {
    return safe.toLocaleString('en-US');
  }
  for (const tier of CHARM_SHORT_TIERS) {
    if (safe >= tier.threshold) {
      const scaled = Math.floor((safe / tier.threshold) * 10) / 10;
      const cleanNum = Number.isInteger(scaled)
        ? String(scaled)
        : scaled.toFixed(1).replace(/\.0$/, '');
      return `${cleanNum}${tier.suffix}`;
    }
  }
  return safe.toLocaleString('en-US');
}

export const RivoCharmBadge: React.FC<{
  batch: number;
  tier?: CharmTier;
  size?: BadgeSize;
  showLevel?: boolean;
  levelClassName?: string;
  className?: string;
}> = ({ batch, tier, size = 'md', showLevel = true, levelClassName = '', className = '' }) => {
  const info = getCharmBatchInfo(batch, tier);

  return (
    <span
      className={`relative inline-flex items-center justify-center shrink-0 overflow-visible select-none ${className}`}
      title={`Charm ${info.tierLabel} · ${info.batch}`}
    >
      <img
        src={info.path}
        alt={`Charm ${info.batch} Badge`}
        loading="lazy"
        decoding="async"
        draggable={false}
        className={`${HEIGHT_CLASS[size]} w-auto max-w-none object-contain drop-shadow-[0_3px_10px_rgba(245,197,66,0.38)]`}
      />
      {showLevel && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 flex items-center justify-center font-display font-black tabular-nums leading-none tracking-tight text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.96),0_0_6px_rgba(0,0,0,0.88)] ${CHARM_NUM_TEXT_CLASS[size]} ${levelClassName}`}
        >
          {info.batch}
        </span>
      )}
    </span>
  );
};

export type CharmShowcaseVariant = 'profile' | 'me' | 'modal';

/**
 * Box-free achievement/status display for Profile Charm Badge, Numeric Level, and Compact Charm Count.
 * Intentionally renders without any surrounding border, rectangle, or card container.
 */
export const RivoCharmShowcase: React.FC<{
  charmLevel: number;
  charmPoints: number;
  charmTier?: CharmTier;
  variant?: CharmShowcaseVariant;
  className?: string;
}> = ({ charmLevel, charmPoints, charmTier, variant = 'profile', className = '' }) => {
  const safeLevel = Math.max(1, Math.floor(charmLevel || 1));
  const safePoints = Math.max(0, Math.floor(Number(charmPoints) || 0));
  const info = getCharmBatchInfo(safeLevel, charmTier);
  const compactCount = formatCharmCountShort(safePoints);

  const badgeSize: BadgeSize =
    variant === 'me' ? 'sm' : variant === 'modal' ? 'lg' : 'md';
  const countTextClass =
    variant === 'me'
      ? 'text-[16px] sm:text-[17px]'
      : variant === 'modal'
        ? 'text-[22px]'
        : 'text-[18px] sm:text-[20px]';
  const dividerHeightClass =
    variant === 'me' ? 'h-7' : variant === 'modal' ? 'h-10' : 'h-8';
  const gapClass =
    variant === 'me' ? 'gap-2.5' : variant === 'modal' ? 'gap-3.5' : 'gap-3';

  return (
    <span
      className={`inline-flex items-center ${gapClass} select-none ${className}`}
      title={`Charm ${info.tierLabel} · ${info.batch} · ${safePoints.toLocaleString('en-US')} Charm Points`}
    >
      <span className="relative inline-flex items-center justify-center shrink-0">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-2 rounded-full bg-[radial-gradient(circle,rgba(245,197,66,0.22)_0%,rgba(245,197,66,0)_72%)]"
        />
        <RivoCharmBadge
          batch={safeLevel}
          tier={info.tier}
          size={badgeSize}
          showLevel
          className="relative z-10"
        />
      </span>

      <span
        aria-hidden="true"
        className={`w-px ${dividerHeightClass} bg-gradient-to-b from-transparent via-[#F5C542]/45 to-transparent shrink-0`}
      />

      <span className="inline-flex flex-col items-start justify-center leading-none min-w-[40px]">
        <span
          className={`${countTextClass} font-display font-bold tabular-nums tracking-tight whitespace-nowrap bg-gradient-to-b from-[#FFF7D6] via-[#F5C542] to-[#D4952B] bg-clip-text text-transparent drop-shadow-[0_1px_10px_rgba(245,197,66,0.22)]`}
        >
          {compactCount}
        </span>
        <span className="mt-1 text-[10.5px] font-medium tracking-[0.04em] text-[#91A1B5] whitespace-nowrap">
          Charm
        </span>
      </span>
    </span>
  );
};

export const RivoRoomLevelBadge: React.FC<{
  roomType: RoomType;
  level: number;
  size?: BadgeSize;
  className?: string;
}> = ({ roomType, level, size = 'sm', className = '' }) => {
  const exactLevel = Math.max(1, Math.floor(level || 1));
  const src = getRoomLevelBadgePath(exactLevel, roomType);
  if (!src) return null;

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 overflow-visible select-none ${className}`}
      title={`${roomType === 'ADVANCED' ? 'Advanced ' : ''}Room Level ${exactLevel}`}
    >
      <img
        src={src}
        alt={`Room Level ${exactLevel} Badge`}
        loading="lazy"
        decoding="async"
        draggable={false}
        className={`${HEIGHT_CLASS[size]} w-auto max-w-none object-contain drop-shadow-[0_2px_6px_rgba(8,127,255,0.28)]`}
      />
    </span>
  );
};
