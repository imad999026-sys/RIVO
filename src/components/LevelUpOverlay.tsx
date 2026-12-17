import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Sparkles, TrendingUp, X } from 'lucide-react';
import type { LevelUpEventPayload } from '../types/rivo';
import { LevelCrownIcon } from './LevelBadge';

export function LevelUpOverlay({
  event,
  onDismiss,
}: {
  event: LevelUpEventPayload | null;
  onDismiss: () => void;
}) {
  useEffect(() => {
    if (!event) return;
    const timer = window.setTimeout(onDismiss, 4000);
    return () => window.clearTimeout(timer);
  }, [event, onDismiss]);

  const levelsGained = event ? Math.max(1, event.newLevel - event.previousLevel) : 1;
  const pointsAdded = Math.max(0, Number(event?.pointsAdded ?? 0));
  const totalPoints = Math.max(0, Number(event?.totalPoints ?? 0));

  return (
    <AnimatePresence>
      {event && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 top-16 sm:top-20 z-[75] flex justify-center px-4 pointer-events-none"
        >
          <motion.div
            key={event.id}
            initial={{ opacity: 0, y: -24, scale: 0.88 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -18, scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 360, damping: 26 }}
            className="pointer-events-auto relative w-full max-w-sm rounded-2xl border border-[#38B6FF]/65 bg-gradient-to-r from-[#0E1B36]/95 via-[#13254A]/95 to-[#0D172E]/95 backdrop-blur-xl px-4 py-3.5 shadow-[0_14px_44px_rgba(8,127,255,0.42)] overflow-hidden"
          >
            {/* Ambient sweep shimmer */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-[#38B6FF]/15 to-transparent"
            />

            <div className="relative flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#087FFF] via-[#38B6FF] to-[#F5C451] p-[1.5px] shrink-0 shadow-[0_0_24px_rgba(56,182,255,0.55)]">
                <div className="w-full h-full rounded-[14px] bg-[#091224] flex flex-col items-center justify-center">
                  <TrendingUp className="w-4 h-4 text-[#F5C451]" />
                  <span className="text-[11px] font-black font-mono-num text-white leading-none mt-0.5">
                    Lv.{event.newLevel}
                  </span>
                </div>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#F5C451] shrink-0" />
                  <p className="text-xs font-extrabold uppercase tracking-wider text-[#F5C451]">
                    Level Up! {levelsGained > 1 ? `(+${levelsGained} Levels)` : ''}
                  </p>
                </div>
                <p className="text-sm font-bold text-white truncate mt-0.5 inline-flex items-center gap-1.5 max-w-full">
                  <span className="truncate">
                    {event.username} reached Lv.{event.newLevel}
                  </span>
                  <LevelCrownIcon level={event.newLevel} size={13} />
                </p>
                <p className="text-[11px] text-[#C7D0DA] font-mono-num mt-0.5">
                  Lv.{event.previousLevel} → Lv.{event.newLevel}
                  {pointsAdded > 0 ? ` · +${pointsAdded.toLocaleString()} pts` : ''} ·{' '}
                  {totalPoints.toLocaleString()} pts
                </p>
              </div>

              <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss level up notice"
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
