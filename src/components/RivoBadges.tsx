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
  sm: 'h-6',
  md: 'h-8',
  lg: 'h-10',
  xl: 'h-12',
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

export const RivoCharmBadge: React.FC<{
  batch: number;
  tier?: CharmTier;
  size?: BadgeSize;
  className?: string;
}> = ({ batch, tier, size = 'md', className = '' }) => {
  const info = getCharmBatchInfo(batch, tier);

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 overflow-visible select-none ${className}`}
      title={`Charm ${info.tierLabel} · Batch ${info.batch}`}
    >
      <img
        src={info.path}
        alt={`Charm ${info.tierLabel} Batch ${info.batch} Badge`}
        loading="lazy"
        decoding="async"
        draggable={false}
        className={`${HEIGHT_CLASS[size]} w-auto max-w-none object-contain drop-shadow-[0_2px_6px_rgba(56,182,255,0.28)]`}
      />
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
