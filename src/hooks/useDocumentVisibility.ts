import { useEffect, useRef, useState } from 'react';

/**
 * Tracks browser tab visibility so heavy animations (gifts, VIP entrance banners)
 * pause cleanly when the tab is hidden (`document.hidden === true`) and resume on focus.
 */
export function useDocumentVisibility(): boolean {
  const [isVisible, setIsVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : !document.hidden
  );

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const handleVisibility = () => {
      setIsVisible(!document.hidden);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  return isVisible;
}

/**
 * Debounces rapid realtime updates (WebSocket bursts, search filters) without leaking timers.
 */
export function useDebouncedCallback<T extends (...args: any[]) => void>(
  callback: T,
  delayMs: number
): (...args: Parameters<T>) => void {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  return (...args: Parameters<T>) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      callbackRef.current(...args);
    }, delayMs);
  };
}

// Bounded preload cache to avoid memory leaks under high traffic
const preloadedUrlSet = new Set<string>();
const MAX_PRELOADED_URLS = 150;

/**
 * Preloads gift/badge/frame images cleanly with an upper bound so memory stays flat.
 */
export function preloadImages(urls: readonly (string | null | undefined)[]): void {
  if (typeof window === 'undefined') return;
  for (const raw of urls) {
    const url = typeof raw === 'string' ? raw.trim() : '';
    if (!url || preloadedUrlSet.has(url)) continue;
    if (preloadedUrlSet.size >= MAX_PRELOADED_URLS) {
      const oldest = preloadedUrlSet.values().next().value;
      if (oldest) preloadedUrlSet.delete(oldest);
    }
    preloadedUrlSet.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
  }
}
