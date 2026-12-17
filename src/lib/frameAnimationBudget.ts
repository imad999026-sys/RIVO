import { useEffect, useId, useState } from 'react';
import type { RefObject } from 'react';
import { useLowGraphicsMode } from './graphicsSettings';

/**
 * Coordinates animated profile frames globally across the viewport:
 * - Only animates frames visible on screen (IntersectionObserver).
 * - Enforces a strict cap of at most 12 concurrently animated frames (extras stay static).
 * - Prioritizes large / preview avatars (e.g. 120px shop preview & profiles).
 * - Pauses all animations automatically when the browser tab is hidden (`visibilitychange`).
 * - Disables all animations when "Low graphics" mode or prefers-reduced-motion is enabled.
 */

const MAX_ACTIVE_ANIMATED_FRAMES = 12;

interface BudgetSlot {
  id: string;
  priority: number;
  order: number;
  setActive: (active: boolean) => void;
}

let nextOrder = 1;
let isTabVisible =
  typeof document === 'undefined' ? true : document.visibilityState !== 'hidden';
let visibilityListenerAttached = false;
const visibleSlots = new Map<string, BudgetSlot>();
const activeSlotIds = new Set<string>();

function recomputeActiveBudget(): void {
  if (!isTabVisible) {
    for (const slot of visibleSlots.values()) {
      if (activeSlotIds.has(slot.id)) {
        activeSlotIds.delete(slot.id);
        slot.setActive(false);
      }
    }
    return;
  }

  const ranked = Array.from(visibleSlots.values()).sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return a.order - b.order;
  });

  const nextActive = new Set<string>();
  for (let i = 0; i < ranked.length && i < MAX_ACTIVE_ANIMATED_FRAMES; i += 1) {
    nextActive.add(ranked[i].id);
  }

  for (const slot of visibleSlots.values()) {
    const shouldBeActive = nextActive.has(slot.id);
    const wasActive = activeSlotIds.has(slot.id);
    if (shouldBeActive !== wasActive) {
      if (shouldBeActive) activeSlotIds.add(slot.id);
      else activeSlotIds.delete(slot.id);
      slot.setActive(shouldBeActive);
    }
  }
}

function ensureVisibilityListener(): void {
  if (visibilityListenerAttached || typeof document === 'undefined') return;
  visibilityListenerAttached = true;
  document.addEventListener('visibilitychange', () => {
    isTabVisible = document.visibilityState !== 'hidden';
    recomputeActiveBudget();
  });
}

function registerVisibleSlot(id: string, priority: number, setActive: (active: boolean) => void): void {
  ensureVisibilityListener();
  const existing = visibleSlots.get(id);
  if (existing) {
    existing.priority = priority;
    existing.setActive = setActive;
  } else {
    visibleSlots.set(id, { id, priority, order: nextOrder++, setActive });
  }
  recomputeActiveBudget();
}

function unregisterVisibleSlot(id: string): void {
  if (visibleSlots.delete(id)) {
    activeSlotIds.delete(id);
    recomputeActiveBudget();
  }
}

export function useFrameAnimationSlot(
  ref: RefObject<HTMLElement | null>,
  wantsAnimation: boolean,
  priority: number
): boolean {
  const slotId = useId();
  const [lowGraphics] = useLowGraphicsMode();
  const [isVisible, setIsVisible] = useState(false);
  const [budgetGranted, setBudgetGranted] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const eligible = wantsAnimation && !lowGraphics && !reducedMotion;

  useEffect(() => {
    if (!eligible) {
      setIsVisible(false);
      return;
    }
    const el = ref.current;
    if (!el) return;

    if (typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        setIsVisible(Boolean(entry && entry.isIntersecting));
      },
      { rootMargin: '48px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [eligible, ref]);

  useEffect(() => {
    if (!eligible || !isVisible) {
      unregisterVisibleSlot(slotId);
      setBudgetGranted(false);
      return;
    }
    registerVisibleSlot(slotId, priority, setBudgetGranted);
    return () => {
      unregisterVisibleSlot(slotId);
      setBudgetGranted(false);
    };
  }, [eligible, isVisible, priority, slotId]);

  return eligible && budgetGranted;
}
