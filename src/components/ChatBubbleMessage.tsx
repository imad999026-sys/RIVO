import React, { useEffect, useRef, useState } from 'react';
import { getChatBubbleSkin, type ChatBubbleSkinConfig } from '../config/chatBubbles';
import {
  getCachedChatBubbleAsset,
  loadChatBubbleAsset,
  type ResolvedChatBubbleAsset,
} from '../lib/chatBubbleCache';

export interface ChatBubbleMessageProps {
  /** Equipped bubble skin ID (e.g. 'bubble_01'), or null/undefined/'default' for plain bubble */
  bubbleId?: string | null;
  /** Optional direct skin config (useful for shop previews) */
  skinOverride?: ChatBubbleSkinConfig | null;
  /** Whether skin rendering is enabled (e.g. user's "Show chat bubbles" preference) */
  enabled?: boolean;
  /** Sender side: 'left' keeps tail on left; 'right' flips border horizontally so tail points right */
  align?: 'left' | 'right';
  /** Skip IntersectionObserver (e.g. inside preview popups) */
  eager?: boolean;
  /** Compact density for voice room chat vs standard for private/group chat */
  compact?: boolean;
  /** Optional max width override (defaults to max-w-[78%] per spec) */
  maxWidthClass?: string;
  /** Fallback className when plain bubble is rendered */
  plainClassName?: string;
  /** Additional classes for outer container */
  className?: string;
  children: React.ReactNode;
}

/**
 * 9-slice CSS border-image chat bubble renderer.
 * - Zero animations (never animates bubbles for smooth 100+ message scrolling)
 * - Lazy-loads visible skins via IntersectionObserver & caches decoded skins in memory
 * - Auto text color (black or white by center luminance) with >= 4.5:1 contrast
 * - Falls back cleanly to a plain bubble if image is missing, >512px, or fails contrast
 * - Mirrors border layer horizontally when align="right" so tail points to sender's side
 */
export const ChatBubbleMessage = React.memo(function ChatBubbleMessage({
  bubbleId,
  skinOverride,
  enabled = true,
  align = 'left',
  eager = false,
  compact = false,
  maxWidthClass = 'max-w-[78%]',
  plainClassName,
  className = '',
  children,
}: ChatBubbleMessageProps) {
  const skin = enabled ? skinOverride || getChatBubbleSkin(bubbleId) : null;
  const rootRef = useRef<HTMLDivElement | null>(null);

  const [asset, setAsset] = useState<ResolvedChatBubbleAsset | null>(() =>
    skin ? getCachedChatBubbleAsset(skin.id) : null
  );
  const [isVisible, setIsVisible] = useState<boolean>(() =>
    Boolean(eager || (skin && getCachedChatBubbleAsset(skin.id)))
  );

  useEffect(() => {
    if (!skin) {
      setAsset(null);
      return;
    }
    const cached = getCachedChatBubbleAsset(skin.id);
    if (cached) {
      setAsset(cached);
      setIsVisible(true);
      return;
    }
    setAsset(null);
    if (eager) {
      setIsVisible(true);
      return;
    }
    if (typeof IntersectionObserver === 'undefined' || !rootRef.current) {
      setIsVisible(true);
      return;
    }
    const node = rootRef.current;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setIsVisible(true);
          obs.disconnect();
        }
      },
      { rootMargin: '160px 0px' }
    );
    obs.observe(node);
    return () => obs.disconnect();
  }, [skin?.id, eager]);

  useEffect(() => {
    if (!skin || !isVisible) return;
    const cached = getCachedChatBubbleAsset(skin.id);
    if (cached && (cached.status === 'ready' || cached.status === 'fallback')) {
      setAsset(cached);
      return;
    }
    let cancelled = false;
    void loadChatBubbleAsset(skin).then((resolved) => {
      if (!cancelled) setAsset(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [skin?.id, isVisible]);

  // Fallback to plain bubble if no skin, disabled, missing image, or contrast < 4.5:1
  if (!skin || !asset || asset.status !== 'ready') {
    const fallbackClasses =
      plainClassName ||
      (align === 'right'
        ? 'rounded-2xl rounded-br-sm bg-gradient-to-r from-[#087FFF] to-[#2196FF] text-white px-3.5 py-2.5 text-sm'
        : 'rounded-2xl rounded-bl-sm bg-[#0B1220] border border-[#24364A] text-[#E8EEF5] px-3.5 py-2.5 text-sm');

    return (
      <div
        ref={rootRef}
        data-bubble-mode="plain"
        className={`${maxWidthClass} break-words [overflow-wrap:anywhere] ${fallbackClasses} ${className}`}
      >
        {children}
      </div>
    );
  }

  // Scale border-image-width proportionally from the 320x112 9-slice insets for crisp, non-bulky corners
  const bwTop = compact ? 13 : 16;
  const bwBottom = compact ? 13 : 16;
  const bwTailSide = compact ? 20 : 24;
  const bwOtherSide = compact ? 16 : 20;

  const padTop = compact ? Math.max(7, skin.padding.top - 2) : skin.padding.top;
  const padBottom = compact ? Math.max(7, skin.padding.bottom - 2) : skin.padding.bottom;
  const padTailSide = compact ? Math.max(15, skin.padding.left - 3) : skin.padding.left;
  const padOtherSide = compact ? Math.max(12, skin.padding.right - 2) : skin.padding.right;

  const isRight = align === 'right';
  const paddingLeft = isRight ? padOtherSide : padTailSide;
  const paddingRight = isRight ? padTailSide : padOtherSide;

  // CSS border-image 9-slice layer: border-image-slice in image pixels with `fill`
  const borderSliceValue = `${skin.slice.top} ${skin.slice.right} ${skin.slice.bottom} ${skin.slice.left} fill`;
  const borderWidthValue = `${bwTop}px ${bwOtherSide}px ${bwBottom}px ${bwTailSide}px`;

  return (
    <div
      ref={rootRef}
      data-bubble-mode="skin"
      data-bubble-id={skin.id}
      data-bubble-text-color={asset.textColor}
      className={`relative inline-block ${maxWidthClass} min-w-[64px] break-words [overflow-wrap:anywhere] ${className}`}
      style={{
        paddingTop: `${padTop}px`,
        paddingBottom: `${padBottom}px`,
        paddingLeft: `${paddingLeft}px`,
        paddingRight: `${paddingRight}px`,
        color: asset.textColor,
      }}
    >
      {/* 9-slice border-image background layer (no animation; mirrored horizontally for right-aligned senders) */}
      <span
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0"
        style={{
          borderStyle: 'solid',
          borderColor: 'transparent',
          borderWidth: borderWidthValue,
          borderImageSource: `url("${asset.imageUrl}")`,
          borderImageSlice: borderSliceValue,
          borderImageWidth: borderWidthValue,
          borderImageRepeat: 'stretch',
          transform: isRight ? 'scaleX(-1)' : undefined,
          willChange: 'auto',
        }}
      />
      {/* Actual message content above 9-slice surface */}
      <div className="relative z-10 break-words [overflow-wrap:anywhere] leading-snug">
        {children}
      </div>
    </div>
  );
});
