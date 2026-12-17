import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Crown, Shield, Sparkles } from 'lucide-react';
import { RivoAvatar, RivoUsername } from './RivoBrand';
import { VipEntranceBanner } from './VipEntranceBanner';
import {
  ShopBannerEntranceOverlay,
  ShopFullScreenEntranceOverlay,
} from './ShopEntranceEffects';
import type { RoomEntranceEvent } from '../types/rivo';

/**
 * Renders Owner Entrance, Purchased Shop Banner & Full-Screen Entrances,
 * and delegates VIP 3–15 entrances to the reusable <VipEntranceBanner />.
 */
export function RoomEntranceBanner({
  event,
  onComplete,
}: {
  event: RoomEntranceEvent | null;
  onComplete: () => void;
}) {
  useEffect(() => {
    if (!event || event.kind !== 'OWNER') return;
    const timer = window.setTimeout(onComplete, 3000);
    return () => window.clearTimeout(timer);
  }, [event, onComplete]);

  if (event && event.kind === 'SHOP_FULLSCREEN' && event.entranceEffectId) {
    return (
      <ShopFullScreenEntranceOverlay
        data={{
          eventId: event.eventId,
          entranceEffectId: event.entranceEffectId,
          username: event.username,
          avatarUrl: event.avatarUrl,
          frameId: event.frameId,
          nameColor: event.nameColor,
          vipLevel: event.vipLevel,
          downgradedFromFullScreen: event.downgradedFromFullScreen,
        }}
        onComplete={onComplete}
      />
    );
  }

  if (event && event.kind === 'SHOP_BANNER' && event.entranceEffectId) {
    return (
      <ShopBannerEntranceOverlay
        data={{
          eventId: event.eventId,
          entranceEffectId: event.entranceEffectId,
          username: event.username,
          avatarUrl: event.avatarUrl,
          frameId: event.frameId,
          nameColor: event.nameColor,
          vipLevel: event.vipLevel,
          downgradedFromFullScreen: event.downgradedFromFullScreen,
        }}
        onComplete={onComplete}
      />
    );
  }

  if (event && event.kind === 'VIP') {
    return (
      <VipEntranceBanner
        entrance={{
          id: event.eventId,
          username: event.username,
          vipLevel: event.vipLevel,
          nameColor: event.nameColor,
        }}
        onComplete={() => onComplete()}
      />
    );
  }

  return (
    <AnimatePresence>
      {event && event.kind === 'OWNER' && (
        <motion.div
          key={event.eventId}
          initial={{ opacity: 0, x: -70, scale: 0.94 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: 70, scale: 0.94 }}
          transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
          className="fixed top-20 left-1/2 -translate-x-1/2 z-[64] w-[calc(100%-28px)] max-w-[420px] pointer-events-none"
        >
          <div className="relative overflow-hidden rounded-2xl border border-[#F5C451]/80 bg-gradient-to-r from-[#1F0B38]/95 via-[#3B1464]/95 to-[#121936]/95 px-4 py-3 shadow-[0_14px_40px_rgba(0,0,0,0.65),0_0_24px_rgba(245,196,81,0.35)]">
            <motion.div
              initial={{ x: '-120%' }}
              animate={{ x: '220%' }}
              transition={{ duration: 1.8, ease: 'easeInOut' }}
              className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-[#F5C451]/25 to-transparent skew-x-[-20deg]"
            />
            <div className="relative flex items-center gap-3.5">
              <div className="relative shrink-0 p-1">
                <RivoAvatar
                  name={event.username}
                  src={event.avatarUrl}
                  frameId={event.frameId}
                  vipLevel={event.vipLevel}
                  size={44}
                />
                <span className="absolute -top-0.5 -right-0.5 w-5 h-5 rounded-full bg-gradient-to-br from-[#F5C451] to-[#B47B17] text-[#140724] flex items-center justify-center shadow z-20">
                  <Crown className="w-3 h-3" />
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-[#F5C451] shrink-0" />
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#FDE68A]">
                    Room Owner Entered
                  </span>
                </div>
                <p className="text-sm sm:text-base font-extrabold text-white truncate mt-0.5">
                  <RivoUsername
                    name={event.username}
                    nameColor={event.nameColor}
                    vipLevel={event.vipLevel}
                  />
                </p>
              </div>
              <Sparkles className="w-5 h-5 text-[#F5C451] shrink-0" />
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
