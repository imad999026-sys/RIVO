import React from 'react';
import type { ActiveMarriageProfileBadge } from '../types/rivo';
import { RingCollectionArtwork } from './RingCollectionArtwork';
import { AvatarWithFrame } from './AvatarWithFrame';

interface CoupleRingBlessingBadgeProps {
  marriageSummary: ActiveMarriageProfileBadge;
  onOpenCoupleHome: () => void;
  className?: string;
}

/**
 * Bottom-right cover "Blessing" capsule (shown ONLY when user has an active CP):
 * - Rounded translucent blue capsule with a glowing dotted border
 * - Real purchased/equipped ring artwork on the left
 * - "Blessing" label over the live formatted count
 * - Partner's avatar with a delicate wing frame on the right
 * - Tapping opens Couple Home
 */
export const CoupleRingBlessingBadge: React.FC<CoupleRingBlessingBadgeProps> = ({
  marriageSummary,
  onOpenCoupleHome,
  className = '',
}) => {
  const blessingCount = Math.max(
    0,
    Number(marriageSummary.blessingPoints ?? marriageSummary.lovePoints ?? 0)
  );
  const partnerName = marriageSummary.partner?.username || 'Partner';
  const partnerAvatar = marriageSummary.partner?.avatarUrl || '';

  return (
    <button
      type="button"
      onClick={onOpenCoupleHome}
      title={`${marriageSummary.ring?.name || 'Couple Ring'} · Married to ${partnerName}`}
      className={`group relative inline-flex items-center gap-2 pl-2 pr-2.5 py-1.5 rounded-full bg-sky-900/55 hover:bg-sky-900/70 backdrop-blur-md border-2 border-dotted border-sky-300/85 shadow-[0_0_18px_rgba(56,189,248,0.48),inset_0_0_10px_rgba(125,211,252,0.2)] transition-transform duration-200 active:scale-95 cursor-pointer ${className}`}
    >
      {/* Real purchased ring artwork on the left */}
      <div className="relative z-10 w-8 h-8 rounded-full bg-sky-400/15 border border-sky-200/35 flex items-center justify-center shrink-0">
        <RingCollectionArtwork ring={marriageSummary.ring} size="xs" animate={false} />
      </div>

      {/* Center "Blessing" over the live count */}
      <div className="relative z-10 flex flex-col items-start leading-tight">
        <span className="text-[10px] font-bold tracking-wide text-sky-100/95">
          Blessing
        </span>
        <span className="text-[13px] font-extrabold text-white font-mono-num tabular-nums">
          {blessingCount.toLocaleString()}
        </span>
      </div>

      {/* Partner's avatar with small wing frame on the right */}
      <div className="relative z-10 flex items-center justify-center shrink-0 px-1.5">
        {/* Left mini wing */}
        <svg
          viewBox="0 0 16 20"
          aria-hidden="true"
          className="w-3.5 h-4 -mr-1 text-sky-200 drop-shadow-[0_0_6px_rgba(186,230,253,0.9)] shrink-0"
          fill="currentColor"
        >
          <path d="M15 11.5C11.5 11.2 8.2 9.4 5.5 6.8C4 5.4 2.5 3.6 1.5 2C1.2 5.4 2.8 8.9 5.5 11.1C3.2 10.6 1.8 9.6 1 8.5C1.8 11.8 4.4 14.3 7.7 15.1C5.9 15.2 4.3 14.9 3.2 14.4C4.9 16.9 8.2 18.2 11.7 17.6C13.3 17.3 14.4 16.2 15 15V11.5Z" />
        </svg>

        {/* Circular avatar */}
        <div className="relative z-10 rounded-full p-[1.5px] bg-gradient-to-tr from-sky-300 via-white to-sky-400 shadow-[0_0_10px_rgba(125,211,252,0.55)] shrink-0 overflow-visible">
          <AvatarWithFrame
            avatar={partnerAvatar}
            name={partnerName}
            frame={marriageSummary.partner?.frameId}
            vipLevel={marriageSummary.partner?.vipLevel}
            size={30}
            noRing
            reserveMargin={false}
          />
        </div>

        {/* Right mini wing (mirrored) */}
        <svg
          viewBox="0 0 16 20"
          aria-hidden="true"
          className="w-3.5 h-4 -ml-1 text-sky-200 drop-shadow-[0_0_6px_rgba(186,230,253,0.9)] scale-x-[-1] shrink-0"
          fill="currentColor"
        >
          <path d="M15 11.5C11.5 11.2 8.2 9.4 5.5 6.8C4 5.4 2.5 3.6 1.5 2C1.2 5.4 2.8 8.9 5.5 11.1C3.2 10.6 1.8 9.6 1 8.5C1.8 11.8 4.4 14.3 7.7 15.1C5.9 15.2 4.3 14.9 3.2 14.4C4.9 16.9 8.2 18.2 11.7 17.6C13.3 17.3 14.4 16.2 15 15V11.5Z" />
        </svg>
      </div>
    </button>
  );
};
