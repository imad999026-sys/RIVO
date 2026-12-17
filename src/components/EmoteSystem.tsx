import React, { useEffect, useState } from 'react';
import { Clock, Smile, X } from 'lucide-react';
import {
  EMOTES_CATALOG,
  EMOTE_COOLDOWN_MS,
  getEmoteById,
  getRecentEmoteIds,
  recordRecentEmoteId,
  type EmoteItem,
} from '../config/emotesConfig';
import type { EmoteRollResult, RoomEmoteEvent } from '../types/rivo';

/**
 * Transparent WebP emote image renderer.
 * Always enforces transparent background + object-fit: contain + explicit width/height.
 * On error, falls back to a clean dark-glass tile showing the emote name (never blank or broken).
 */
export function EmoteImage({
  emote,
  size = 56,
  className = '',
  animated = false,
}: {
  emote: EmoteItem;
  size?: number;
  className?: string;
  animated?: boolean;
}) {
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    setErrored(false);
  }, [emote.imageUrl]);

  if (errored) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`rounded-xl bg-white/[0.08] border border-white/15 backdrop-blur-md flex items-center justify-center px-1 text-center select-none ${className}`}
      >
        <span className="text-[10px] font-bold text-white/90 leading-tight truncate">
          {emote.name}
        </span>
      </div>
    );
  }

  return (
    <img
      src={emote.imageUrl}
      alt={emote.name}
      width={size}
      height={size}
      draggable={false}
      loading="eager"
      decoding="async"
      onError={() => setErrored(true)}
      style={{
        width: size,
        height: size,
        objectFit: 'contain',
        background: 'transparent',
      }}
      className={`select-none pointer-events-none block ${
        animated ? 'emote-float-gentle' : ''
      } ${className}`}
    />
  );
}

/**
 * Emote trigger button with a thin SVG circular cooldown ring (replaces numeric 1.7s / 0.4s labels).
 * Allows 1 emote per 2 seconds per user.
 */
export function EmoteTriggerButton({
  cooldownUntilMs,
  onClick,
  active = false,
  className = '',
  title = 'Emotes',
  size = 38,
}: {
  cooldownUntilMs: number;
  onClick: () => void;
  active?: boolean;
  className?: string;
  title?: string;
  size?: number;
}) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const remaining = cooldownUntilMs - Date.now();
    if (remaining <= 0) {
      setProgress(0);
      return;
    }

    let rafId = 0;
    const tick = () => {
      const left = cooldownUntilMs - Date.now();
      if (left <= 0) {
        setProgress(0);
        return;
      }
      setProgress(Math.min(1, left / EMOTE_COOLDOWN_MS));
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [cooldownUntilMs]);

  const radius = (size - 4) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);
  const isCoolingDown = progress > 0;

  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      style={{ width: size, height: size }}
      className={`relative rounded-full flex items-center justify-center transition-all cursor-pointer shrink-0 ${
        active
          ? 'bg-gradient-to-br from-[#F5C542]/30 to-[#F97316]/25 border border-[#F5C542]/65 text-[#FDE68A]'
          : 'bg-black/45 hover:bg-black/65 border border-white/15 text-amber-300'
      } ${className}`}
    >
      <Smile className="w-4 h-4" />
      {isCoolingDown && (
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="absolute inset-0 -rotate-90 pointer-events-none"
          aria-hidden="true"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.14)"
            strokeWidth="2"
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#F5C542"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        </svg>
      )}
    </button>
  );
}

/**
 * Single unified Emote Bottom Sheet — identical for every user.
 * - Optional "Recent" row at the top ONLY if the user has already used emotes.
 * - Single scrollable 4-column grid of all 14 transparent WebP emotes.
 * - Dark glass tiles, zero tabs, zero VIP locks, zero white boxes.
 */
export function EmotePickerPanel({
  open,
  onClose,
  onSelectEmote,
  cooldownUntilMs = 0,
  title = 'Emotes',
}: {
  open: boolean;
  onClose: () => void;
  onSelectEmote: (emote: EmoteItem) => void;
  cooldownUntilMs?: number;
  title?: string;
}) {
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [isCoolingDown, setIsCoolingDown] = useState(false);

  useEffect(() => {
    if (open) {
      setRecentIds(getRecentEmoteIds());
    }
  }, [open]);

  useEffect(() => {
    const left = cooldownUntilMs - Date.now();
    if (left <= 0) {
      setIsCoolingDown(false);
      return;
    }
    setIsCoolingDown(true);
    const timer = window.setTimeout(() => setIsCoolingDown(false), left + 20);
    return () => window.clearTimeout(timer);
  }, [cooldownUntilMs]);

  if (!open) return null;

  const recentEmotes = recentIds
    .map((id) => getEmoteById(id))
    .filter((item): item is EmoteItem => Boolean(item));

  const handleTap = (emote: EmoteItem) => {
    if (Date.now() < cooldownUntilMs) return;
    const updated = recordRecentEmoteId(emote.id);
    setRecentIds(updated);
    onSelectEmote(emote);
  };

  return (
    <div
      className="fixed inset-0 z-[72] bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[#0B101D]/96 backdrop-blur-2xl border border-white/12 shadow-2xl overflow-hidden animate-in slide-in-from-bottom-4 duration-200"
      >
        {/* Sheet drag handle */}
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <div className="w-9 h-1 rounded-full bg-white/20" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Smile className="w-4 h-4 text-[#F5C542]" />
            <span className="text-sm font-bold text-white tracking-tight">{title}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close emotes"
            className="w-7 h-7 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-white/75 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="max-h-[54vh] overflow-y-auto px-3.5 py-3 space-y-3.5">
          {/* Optional Recent row — ONLY shown if user already used emotes */}
          {recentEmotes.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 px-0.5 text-[10px] font-semibold uppercase tracking-wider text-white/55">
                <Clock className="w-3 h-3 text-[#F5C542]" />
                <span>Recent</span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {recentEmotes.map((emote) => (
                  <button
                    key={`recent-${emote.id}`}
                    type="button"
                    disabled={isCoolingDown}
                    onClick={() => handleTap(emote)}
                    className={`group flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-2xl bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 hover:border-[#F5C542]/45 backdrop-blur-md transition-all cursor-pointer active:scale-95 ${
                      isCoolingDown ? 'opacity-55' : ''
                    }`}
                  >
                    <EmoteImage emote={emote} size={48} />
                    <span className="text-[10px] font-semibold text-white/85 truncate max-w-full">
                      {emote.name}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Single 4-column grid of all 14 emotes */}
          <div className="grid grid-cols-4 gap-2 pb-1">
            {EMOTES_CATALOG.map((emote) => (
              <button
                key={emote.id}
                type="button"
                disabled={isCoolingDown}
                onClick={() => handleTap(emote)}
                className={`group flex flex-col items-center justify-center gap-1 py-2.5 px-1.5 rounded-2xl bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 hover:border-[#F5C542]/45 backdrop-blur-md transition-all cursor-pointer active:scale-95 ${
                  isCoolingDown ? 'opacity-55' : ''
                }`}
              >
                <div className="relative flex items-center justify-center transition-transform duration-200 group-hover:scale-108">
                  <EmoteImage emote={emote} size={52} />
                </div>
                <span className="text-[10px] font-semibold text-white/85 group-hover:text-white truncate max-w-full">
                  {emote.name}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Roll result badge rendered cleanly for server-generated Dice (1–6) and Coin (HEADS/TAILS).
 */
export function EmoteResultPill({ result }: { result: EmoteRollResult }) {
  if (result.kind === 'DICE') {
    return (
      <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-[#DC2626] to-[#F59E0B] text-white text-[11px] font-extrabold font-mono-num shadow-[0_2px_10px_rgba(239,68,68,0.6)] border border-[#FDE68A]/70 leading-none">
        {result.value}
      </span>
    );
  }
  return (
    <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-[#D97706] to-[#F5C542] text-[#1A1002] text-[10px] font-extrabold tracking-wide shadow-[0_2px_10px_rgba(245,197,66,0.6)] border border-[#FEF08A]/80 leading-none">
      {result.value}
    </span>
  );
}

/**
 * Animated emote floating over a seat avatar (or above chat input for unseated users) for 3s.
 * ~96px transparent artwork, bounce-in, soft float, warm radial glow, subtle sparkles, fade-out.
 * ZERO white/light square box.
 */
export function SeatEmoteOverlay({
  event,
  size = 92,
  showSenderLabel = false,
}: {
  event: RoomEmoteEvent | null | undefined;
  size?: number;
  showSenderLabel?: boolean;
}) {
  if (!event) return null;
  const emote = getEmoteById(event.emoteId);
  if (!emote) return null;

  return (
    <div
      key={event.id}
      className="pointer-events-none select-none flex flex-col items-center justify-center emote-seat-lifecycle"
      style={{ background: 'transparent' }}
    >
      <div className="relative flex items-center justify-center">
        {/* Soft colored radial halo — completely transparent outside */}
        <div
          className="absolute inset-0 rounded-full blur-xl opacity-55 emote-glow-pulse"
          style={{
            background: `radial-gradient(circle, ${emote.accentColor}99 0%, transparent 72%)`,
          }}
        />

        {/* Delicate floating sparkle stars */}
        <span
          className="absolute -top-1 -left-1.5 w-2 h-2 rounded-full emote-sparkle-1"
          style={{ background: '#FDE68A', boxShadow: '0 0 8px #F5C542' }}
        />
        <span
          className="absolute top-1 -right-2 w-1.5 h-1.5 rounded-full emote-sparkle-2"
          style={{ background: emote.accentColor, boxShadow: `0 0 8px ${emote.accentColor}` }}
        />
        <span
          className="absolute -bottom-0.5 right-0 w-1.5 h-1.5 rounded-full emote-sparkle-3"
          style={{ background: '#FFFFFF', boxShadow: '0 0 8px #FDE68A' }}
        />

        <EmoteImage
          emote={emote}
          size={size}
          className="relative z-10 drop-shadow-[0_6px_14px_rgba(0,0,0,0.65)]"
        />

        {event.result && (
          <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 z-20 emote-result-pop">
            <EmoteResultPill result={event.result} />
          </div>
        )}
      </div>

      {showSenderLabel && (
        <span className="mt-1.5 px-2 py-0.5 rounded-full bg-black/65 backdrop-blur-md border border-white/15 text-[10px] font-semibold text-white/95 max-w-[120px] truncate shadow">
          {event.username}
        </span>
      )}
    </div>
  );
}

/**
 * Large transparent animated emote bubble for private chat, group/family chat, and room chat.
 * Dark-glass styling with ZERO white/light square box.
 */
export function ChatEmoteBubble({
  emoteId,
  result,
  compact = false,
}: {
  emoteId: string;
  result?: EmoteRollResult | null;
  compact?: boolean;
}) {
  const emote = getEmoteById(emoteId);
  if (!emote) return null;

  const imgSize = compact ? 56 : 84;

  return (
    <div
      className="inline-flex flex-col items-center gap-1 select-none"
      style={{ background: 'transparent' }}
    >
      <div className="relative flex items-center justify-center p-1">
        <div
          className="absolute inset-1 rounded-full blur-xl opacity-35 pointer-events-none"
          style={{
            background: `radial-gradient(circle, ${emote.accentColor}88 0%, transparent 72%)`,
          }}
        />
        <EmoteImage
          emote={emote}
          size={imgSize}
          animated
          className="relative z-10 drop-shadow-[0_6px_14px_rgba(0,0,0,0.55)]"
        />
        {result && (
          <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 z-20">
            <EmoteResultPill result={result} />
          </div>
        )}
      </div>
      <span className="text-[10px] font-semibold text-white/75 tracking-wide">
        {emote.name}
        {result ? ` · ${result.value}` : ''}
      </span>
    </div>
  );
}
