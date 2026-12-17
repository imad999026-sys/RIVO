import React, { useState } from 'react';
import { Award, Crown, Lock, Shield, Sparkles, Star } from 'lucide-react';
import type { ProfileBatchRecord } from '../types/rivo';

const OFFICIAL_BATCH_IMAGE_MAP: Record<string, string> = {
  // 1. Achievement Batches (20)
  shining_king: '/assets/batches/shining_king.png',
  all_eyes_on: '/assets/batches/all_eyes_on.png',
  richie_rich: '/assets/batches/richie_rich.png',
  vast_wealth: '/assets/batches/vast_wealth.png',
  shining_shot: '/assets/batches/shining_shot.png',
  popular_idol: '/assets/batches/popular_idol.png',
  pk_queen: '/assets/batches/pk_queen.png',
  high_noble: '/assets/batches/high_noble.png',
  room_prince: '/assets/batches/room_prince.png',
  destiny_chosen: '/assets/batches/destiny_chosen.png',
  pk_legend: '/assets/batches/pk_legend.png',
  fortune_blessed: '/assets/batches/fortune_blessed.png',
  best_friend: '/assets/batches/best_friend.png',
  gold_king: '/assets/batches/gold_king.png',
  dream_weaver: '/assets/batches/dream_weaver.png',
  monster_hunter: '/assets/batches/monster_hunter.png',
  magic_couple: '/assets/batches/magic_couple.png',
  pk_overlord: '/assets/batches/pk_overlord.png',
  pk_sovereign: '/assets/batches/pk_sovereign.png',
  royal_patron: '/assets/batches/royal_patron.png',

  // 2. Official Role Batches (3)
  super_admin: '/assets/batches/super_admin.png',
  admin: '/assets/batches/admin.png',
  moderator: '/assets/batches/moderator.png',

  // 3. VIP Batches (4)
  vip_1_5: '/assets/batches/vip_1_5.png',
  vip_6_10: '/assets/batches/vip_6_10.png',
  vip_11_14: '/assets/batches/vip_11_14.png',
  vip_15: '/assets/batches/vip_15.png',

  // 4. Special Batches (5)
  top_gifter: '/assets/batches/top_gifter.png',
  charm_king: '/assets/batches/charm_king.png',
  guard_master: '/assets/batches/guard_master.png',
  daily_star: '/assets/batches/daily_star.png',
  event_winner: '/assets/batches/event_winner.png',
};

const RARITY_FALLBACK_STYLE: Record<
  string,
  { bg: string; border: string; glow: string; iconColor: string }
> = {
  MYTHIC: {
    bg: 'linear-gradient(135deg, #6B0E38 0%, #B91C4A 50%, #581C87 100%)',
    border: '#FBBF24',
    glow: 'rgba(251, 191, 36, 0.45)',
    iconColor: '#FDE68A',
  },
  LEGENDARY: {
    bg: 'linear-gradient(135deg, #7C2D12 0%, #B45309 50%, #581C87 100%)',
    border: '#F59E0B',
    glow: 'rgba(245, 158, 11, 0.4)',
    iconColor: '#FDE68A',
  },
  EPIC: {
    bg: 'linear-gradient(135deg, #3B0764 0%, #6D28D9 52%, #1E1B4B 100%)',
    border: '#C084FC',
    glow: 'rgba(192, 132, 252, 0.4)',
    iconColor: '#F3E8FF',
  },
  RARE: {
    bg: 'linear-gradient(135deg, #0C4A6E 0%, #1D4ED8 55%, #1E1B4B 100%)',
    border: '#38BDF8',
    glow: 'rgba(56, 189, 248, 0.38)',
    iconColor: '#BAE6FD',
  },
  OFFICIAL: {
    bg: 'linear-gradient(135deg, #7F1D1D 0%, #B91C1C 50%, #450A0A 100%)',
    border: '#FDE047',
    glow: 'rgba(253, 224, 71, 0.45)',
    iconColor: '#FEF08A',
  },
};

export function resolveBatchArtworkUrl(batch: Pick<ProfileBatchRecord, 'artKey' | 'imageUrl'>): string | null {
  if (batch.imageUrl) return batch.imageUrl;
  return OFFICIAL_BATCH_IMAGE_MAP[batch.artKey] || null;
}

/**
 * Premium Glowing Batch Plaque — matches the attached RIVO Batches reference artwork.
 * - Earned batches render in full luminous color with subtle metallic glow.
 * - Locked batches render clearly dimmed with an explicit Lock indicator (never appearing earned).
 * - Preserves exact aspect ratio via object-contain so badge artwork is never stretched, cropped, or overlapped.
 */
export function RectangularBatchPlaque({
  batch,
  size = 'md',
  showLockedRequirement = false,
  onClick,
}: {
  batch: ProfileBatchRecord;
  size?: 'sm' | 'md' | 'lg';
  showLockedRequirement?: boolean;
  onClick?: () => void;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const resolvedUrl = resolveBatchArtworkUrl(batch);
  const artworkUrl = resolvedUrl && failedUrl !== resolvedUrl ? resolvedUrl : null;
  const fallbackStyle = RARITY_FALLBACK_STYLE[batch.rarity] || RARITY_FALLBACK_STYLE.EPIC;
  const earned = batch.earned;
  const interactive = Boolean(onClick);

  const heightClass =
    size === 'lg'
      ? 'h-[68px] sm:h-[78px]'
      : size === 'sm'
        ? 'h-[40px] sm:h-[44px]'
        : 'h-[48px] sm:h-[54px]';

  const FallbackIcon =
    batch.category === 'OFFICIAL_ROLE'
      ? Shield
      : batch.category === 'VIP'
        ? Crown
        : batch.category === 'SPECIAL'
          ? Star
          : batch.rarity === 'MYTHIC' || batch.rarity === 'LEGENDARY'
            ? Sparkles
            : Award;

  const content = (
    <div className="w-full flex flex-col items-center gap-1 min-w-0">
      <div
        className={`relative w-full ${heightClass} flex items-center justify-center select-none transition-transform duration-150 ${
          interactive ? 'group-hover:scale-[1.03] group-active:scale-[0.98]' : ''
        }`}
      >
        {artworkUrl ? (
          <img
            src={artworkUrl}
            alt={batch.name}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setFailedUrl(artworkUrl)}
            className={`max-w-full max-h-full w-auto h-full object-contain pointer-events-none transition-all duration-200 ${
              earned
                ? 'opacity-100 drop-shadow-[0_0_10px_rgba(192,132,252,0.42)]'
                : 'opacity-45 grayscale-[78%] brightness-[0.72]'
            }`}
          />
        ) : (
          <div
            className={`w-full h-full max-w-[260px] rounded-full px-3 flex items-center justify-center gap-2 border-2 transition-all duration-200 ${
              earned ? 'opacity-100' : 'opacity-45 grayscale-[75%] brightness-[0.75]'
            }`}
            style={{
              background: fallbackStyle.bg,
              borderColor: earned ? fallbackStyle.border : '#334155',
              boxShadow: earned ? `0 0 14px ${fallbackStyle.glow}` : 'none',
            }}
          >
            <span
              className="w-7 h-7 rounded-full bg-black/35 border border-white/25 flex items-center justify-center shrink-0"
              style={{ color: fallbackStyle.iconColor }}
            >
              <FallbackIcon className="w-4 h-4" />
            </span>
            <span className="text-xs sm:text-sm font-display font-bold text-white truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
              {batch.name}
            </span>
          </div>
        )}

        {/* Explicit Lock Indicator for Locked Batches */}
        {!earned && (
          <span
            aria-label="Locked"
            className="absolute top-0 right-1 z-10 w-5 h-5 rounded-full bg-[#090D18]/92 border border-slate-500/70 flex items-center justify-center shadow-md"
          >
            <Lock className="w-2.5 h-2.5 text-slate-300" />
          </span>
        )}
      </div>

      {/* Concise requirement line shown under locked badges in All view */}
      {showLockedRequirement && !earned && (
        <p className="w-full px-1 text-[10px] leading-tight text-[#A5B4CE] text-center truncate">
          {batch.requirementText}
        </p>
      )}
    </div>
  );

  if (interactive) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={`${batch.name} (${batch.categoryLabel} Batch) — ${
          earned ? 'Earned' : 'Locked'
        }`}
        className="group w-full min-h-[48px] p-1 rounded-xl flex flex-col items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C084FC]/80 cursor-pointer"
      >
        {content}
      </button>
    );
  }

  return <div className="w-full flex flex-col items-center justify-center">{content}</div>;
}
