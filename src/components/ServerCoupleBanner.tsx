import React, { useEffect } from 'react';
import { Heart, Sparkles, X } from 'lucide-react';
import type { ServerCoupleBannerPayload } from '../types/rivo';
import { RingCollectionArtwork } from './RingCollectionArtwork';
import { AvatarWithFrame } from './AvatarWithFrame';

interface ServerCoupleBannerProps {
  banner: ServerCoupleBannerPayload | null;
  onDismiss: () => void;
  onOpenCoupleHome?: (marriageId: string) => void;
}

/**
 * Server-wide floating couple announcement banner ("X and Y are now a couple")
 * played across the entire app & voice rooms whenever a proposal is accepted.
 */
export const ServerCoupleBanner: React.FC<ServerCoupleBannerProps> = ({
  banner,
  onDismiss,
  onOpenCoupleHome,
}) => {
  useEffect(() => {
    if (!banner) return;
    const t = window.setTimeout(onDismiss, 6500);
    return () => window.clearTimeout(t);
  }, [banner, onDismiss]);

  if (!banner) return null;

  return (
    <div className="fixed top-16 inset-x-0 z-[125] flex justify-center px-3 pointer-events-none">
      <div
        onClick={() => onOpenCoupleHome?.(banner.marriageId)}
        className="pointer-events-auto relative max-w-md w-full rounded-full p-[1.5px] cursor-pointer shadow-[0_14px_40px_rgba(244,63,94,0.45)] animate-in fade-in slide-in-from-top-3 duration-300"
        style={{
          background:
            'linear-gradient(90deg, #FDE047 0%, #FB7185 38%, #A855F7 70%, #38BDF8 100%)',
        }}
      >
        <div
          className="relative flex items-center gap-2.5 px-3 py-2 rounded-full overflow-hidden"
          style={{
            background:
              'linear-gradient(135deg, rgba(20,12,38,0.96) 0%, rgba(46,14,48,0.95) 55%, rgba(12,24,48,0.96) 100%)',
          }}
        >
          <div
            className="rivo-blessing-shimmer pointer-events-none absolute inset-y-0 w-16"
            style={{
              background:
                'linear-gradient(90deg, transparent, rgba(255,255,255,0.35), transparent)',
            }}
          />

          {/* Partner 1 Avatar */}
          <div className="relative z-10 rounded-full p-[1.5px] bg-gradient-to-tr from-amber-300 to-rose-400 shrink-0 overflow-visible">
            <AvatarWithFrame
              avatar={banner.partnerOneAvatar}
              name={banner.partnerOneName}
              frame={(banner as ServerCoupleBannerPayload & { partnerOneFrameId?: string }).partnerOneFrameId}
              size={30}
              noRing
              reserveMargin={false}
            />
          </div>

          {/* Real Ring in Middle */}
          <div className="relative z-10 shrink-0 -mx-1">
            <RingCollectionArtwork ring={banner.ring} size="xs" animate={false} />
          </div>

          {/* Partner 2 Avatar */}
          <div className="relative z-10 rounded-full p-[1.5px] bg-gradient-to-tr from-sky-300 to-rose-400 shrink-0 overflow-visible">
            <AvatarWithFrame
              avatar={banner.partnerTwoAvatar}
              name={banner.partnerTwoName}
              frame={(banner as ServerCoupleBannerPayload & { partnerTwoFrameId?: string }).partnerTwoFrameId}
              size={30}
              noRing
              reserveMargin={false}
            />
          </div>

          {/* Headline */}
          <div className="relative z-10 min-w-0 flex-1 leading-tight">
            <div className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-200">
              <Sparkles className="w-3 h-3 text-amber-300 shrink-0" />
              <span className="truncate">{banner.headline || 'New RIVO Couple'}</span>
            </div>
            <p className="text-xs font-bold text-white truncate">
              {banner.subline ? (
                banner.subline
              ) : (
                <>
                  <span className="text-amber-200">{banner.partnerOneName}</span> &amp;{' '}
                  <span className="text-rose-200">{banner.partnerTwoName}</span> are now a couple!
                </>
              )}
            </p>
          </div>

          <Heart className="relative z-10 w-4 h-4 text-rose-400 fill-rose-400 shrink-0 animate-pulse" />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDismiss();
            }}
            aria-label="Dismiss announcement"
            className="relative z-10 w-6 h-6 rounded-full bg-white/10 flex items-center justify-center text-white/75 hover:bg-white/20 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
