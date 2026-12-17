import React from 'react';
import { Crown } from 'lucide-react';
import {
  LEVEL_SYSTEM_CONFIG,
  getLevelCrownTier,
  type LevelCrownTier,
} from '../config/levelConfig';

const CROWN_TIER_STYLES: Record<
  Exclude<LevelCrownTier, 'NONE'>,
  { colorClass: string; label: string }
> = {
  BRONZE: {
    colorClass: 'text-[#CD7F32] drop-shadow-[0_0_4px_rgba(205,127,50,0.45)]',
    label: 'Bronze Level Crown (Lv.10+)',
  },
  SILVER: {
    colorClass: 'text-[#E2E8F0] drop-shadow-[0_0_5px_rgba(226,232,240,0.5)]',
    label: 'Silver Level Crown (Lv.30+)',
  },
  GOLD: {
    colorClass: 'text-[#F5C451] drop-shadow-[0_0_6px_rgba(245,196,81,0.55)]',
    label: 'Gold Level Crown (Lv.60+)',
  },
  DIAMOND: {
    colorClass: 'text-[#67E8F9] drop-shadow-[0_0_7px_rgba(103,232,249,0.65)]',
    label: 'Diamond Level Crown (Lv.100+)',
  },
};

/**
 * Optional level crown rendered beside "Lv.N".
 * Controlled by `LEVEL_SYSTEM_CONFIG.levelCrownEnabled` (default false):
 * Lv.10+ Bronze, Lv.30+ Silver, Lv.60+ Gold, Lv.100+ Diamond.
 */
export function LevelCrownIcon({
  level,
  size = 14,
  className = '',
  forceEnabled,
}: {
  level: number;
  size?: number;
  className?: string;
  forceEnabled?: boolean;
}) {
  const enabled =
    typeof forceEnabled === 'boolean' ? forceEnabled : LEVEL_SYSTEM_CONFIG.levelCrownEnabled;
  if (!enabled) return null;

  const tier = getLevelCrownTier(level);
  if (tier === 'NONE') return null;

  const style = CROWN_TIER_STYLES[tier];
  return (
    <span
      title={style.label}
      aria-label={style.label}
      className={`inline-flex items-center justify-center shrink-0 ${style.colorClass} ${className}`}
    >
      <Crown
        width={size}
        height={size}
        strokeWidth={2.25}
        className="fill-current"
        aria-hidden="true"
      />
    </span>
  );
}
