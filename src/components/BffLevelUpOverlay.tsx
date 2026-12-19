import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Crown, Heart, Sparkles, X } from 'lucide-react';
import { getBffLevelEffectSpec, getBffTagPalette } from '../config/bffConfig';
import type { BffLevelUpEventPayload } from '../types/rivo';
import { BffTagVisualEffects } from './BffTagVisualEffects';
import { RelationshipTagIconSvg } from './RelationshipTagIconSvg';
import { RivoAvatar } from './RivoBrand';

export function BffLevelUpOverlay({
  event,
  onDismiss,
}: {
  event: BffLevelUpEventPayload | null;
  onDismiss: () => void;
}) {
  const isLegendary = Boolean(event && event.newLevel >= 10);

  useEffect(() => {
    if (!event) return;
    const timer = window.setTimeout(onDismiss, isLegendary ? 5800 : 4600);
    return () => window.clearTimeout(timer);
  }, [event, isLegendary, onDismiss]);

  const effectSpec = event ? getBffLevelEffectSpec(event.newLevel) : null;
  const palette = event ? getBffTagPalette(event.tagId) : null;

  return (
    <AnimatePresence>
      {event && effectSpec && palette && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 top-32 sm:top-36 z-[76] flex justify-center px-4 pointer-events-none"
        >
          <motion.div
            key={event.id}
            initial={{ opacity: 0, y: -20, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 360, damping: 26 }}
            className={`pointer-events-auto relative w-full max-w-sm rounded-2xl backdrop-blur-xl px-4 py-3.5 overflow-visible border ${
              isLegendary
                ? 'border-[#FFE58F] bg-gradient-to-r from-[#211306]/96 via-[#2E1B08]/96 to-[#190D24]/96 shadow-[0_14px_48px_rgba(245,196,81,0.45)]'
                : 'border-[#F5C451]/45 bg-gradient-to-r from-[#120B24]/95 via-[#1A1233]/95 to-[#0D1528]/95 shadow-[0_12px_38px_rgba(155,107,255,0.34)]'
            }`}
          >
            <div className="relative flex items-center gap-3.5">
              <div className="shrink-0 flex items-center justify-center">
                <BffTagVisualEffects level={event.newLevel} tagId={event.tagId} size="sm">
                  <RelationshipTagIconSvg tagId={event.tagId || 'bestie'} size={46} variant="default" />
                </BffTagVisualEffects>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  {isLegendary ? (
                    <Crown className="w-3.5 h-3.5 text-[#FFE58F] shrink-0" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-[#F5C451] shrink-0" />
                  )}
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#FFE58F]">
                    {isLegendary ? 'Legendary Max Bond Lv.10!' : 'BFF Bond Level Up!'}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                  {event.partnerAvatar && (
                    <RivoAvatar
                      src={event.partnerAvatar}
                      name={event.partnerName}
                      size="xs"
                      className="!w-5 !h-5 shrink-0"
                    />
                  )}
                  <p className="text-sm font-bold text-white truncate">
                    {event.tagLabel} with {event.partnerName}
                  </p>
                </div>

                <p className="text-[11px] text-[#E6EEF8] font-mono-num tabular-nums mt-0.5">
                  Lv.{event.previousLevel} → Lv.{event.newLevel}
                  {event.pointsDelta > 0 ? ` · +${event.pointsDelta.toLocaleString()} pts` : ''} ·{' '}
                  {event.bondPoints.toLocaleString()} pts
                </p>

                <p className="text-[10.5px] text-[#FFE58F]/90 mt-0.5 truncate inline-flex items-center gap-1 max-w-full">
                  <Heart className="w-3 h-3 text-[#FF6BAA] fill-[#FF6BAA] shrink-0" />
                  <span className="truncate">Unlocked: {effectSpec.title}</span>
                </p>
              </div>

              <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss BFF level up notice"
                className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 text-[#C7D0DA] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
