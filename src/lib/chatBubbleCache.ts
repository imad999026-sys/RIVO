import { useEffect, useState } from 'react';
import {
  CHAT_BUBBLE_MAX_IMAGE_WIDTH_PX,
  pickAutoTextColor,
  type ChatBubbleSkinConfig,
} from '../config/chatBubbles';

export type BubbleLoadStatus = 'idle' | 'loading' | 'ready' | 'fallback';

export interface ResolvedChatBubbleAsset {
  id: string;
  status: BubbleLoadStatus;
  imageUrl: string;
  textColor: '#000000' | '#FFFFFF';
  contrastRatio: number;
  naturalWidth: number;
  naturalHeight: number;
}

const SHOW_BUBBLES_STORAGE_KEY = 'rivo_show_chat_bubbles_v1';
const settingListeners = new Set<(enabled: boolean) => void>();

export function getShowChatBubblesSetting(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SHOW_BUBBLES_STORAGE_KEY);
    if (raw === null) return true; // Default ON
    return raw !== '0' && raw !== 'false';
  } catch {
    return true;
  }
}

export function setShowChatBubblesSetting(enabled: boolean): void {
  const next = Boolean(enabled);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SHOW_BUBBLES_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // Ignore storage quota errors
    }
  }
  for (const fn of settingListeners) {
    try {
      fn(next);
    } catch {
      // Non-blocking
    }
  }
}

export function subscribeShowChatBubblesSetting(listener: (enabled: boolean) => void): () => void {
  settingListeners.add(listener);
  return () => {
    settingListeners.delete(listener);
  };
}

export function useShowChatBubblesSetting(): [boolean, (next: boolean) => void] {
  const [enabled, setEnabled] = useState<boolean>(() => getShowChatBubblesSetting());

  useEffect(() => {
    const unsub = subscribeShowChatBubblesSetting(setEnabled);
    const onStorage = (e: StorageEvent) => {
      if (e.key === SHOW_BUBBLES_STORAGE_KEY) {
        setEnabled(getShowChatBubblesSetting());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsub();
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return [enabled, setShowChatBubblesSetting];
}

// ============================================================================
// IN-MEMORY LAZY LOADER + CENTER LUMINANCE CONTRAST CACHE
// ============================================================================
const assetCache = new Map<string, ResolvedChatBubbleAsset>();
const inFlightLoads = new Map<string, Promise<ResolvedChatBubbleAsset>>();

function isSafeBubbleAssetUrl(url: string): boolean {
  return typeof url === 'string' && url.startsWith('/assets/bubbles/') && !url.includes('..');
}

function measureCenterRgb(img: HTMLImageElement, fallbackRgb: readonly [number, number, number]): [number, number, number] {
  try {
    const sampleW = 48;
    const sampleH = 24;
    const canvas = document.createElement('canvas');
    canvas.width = sampleW;
    canvas.height = sampleH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return [fallbackRgb[0], fallbackRgb[1], fallbackRgb[2]];
    ctx.drawImage(img, 0, 0, sampleW, sampleH);
    const x0 = Math.floor(sampleW * 0.3);
    const x1 = Math.ceil(sampleW * 0.7);
    const y0 = Math.floor(sampleH * 0.3);
    const y1 = Math.ceil(sampleH * 0.7);
    const data = ctx.getImageData(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0)).data;
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 200) continue; // Ignore transparent border pixels
      rSum += data[i];
      gSum += data[i + 1];
      bSum += data[i + 2];
      count += 1;
    }
    if (count === 0) return [fallbackRgb[0], fallbackRgb[1], fallbackRgb[2]];
    return [Math.round(rSum / count), Math.round(gSum / count), Math.round(bSum / count)];
  } catch {
    return [fallbackRgb[0], fallbackRgb[1], fallbackRgb[2]];
  }
}

export function getCachedChatBubbleAsset(skinId: string): ResolvedChatBubbleAsset | null {
  return assetCache.get(skinId) || null;
}

export function resetChatBubbleCacheForTests(): void {
  assetCache.clear();
  inFlightLoads.clear();
}

export function loadChatBubbleAsset(skin: ChatBubbleSkinConfig): Promise<ResolvedChatBubbleAsset> {
  const existing = assetCache.get(skin.id);
  if (existing && (existing.status === 'ready' || existing.status === 'fallback')) {
    return Promise.resolve(existing);
  }
  const pending = inFlightLoads.get(skin.id);
  if (pending) return pending;

  if (!isSafeBubbleAssetUrl(skin.image) || typeof window === 'undefined' || typeof Image === 'undefined') {
    const fallback: ResolvedChatBubbleAsset = {
      id: skin.id,
      status: 'fallback',
      imageUrl: skin.image,
      textColor: '#FFFFFF',
      contrastRatio: 1,
      naturalWidth: 0,
      naturalHeight: 0,
    };
    assetCache.set(skin.id, fallback);
    return Promise.resolve(fallback);
  }

  const promise = new Promise<ResolvedChatBubbleAsset>((resolve) => {
    const img = new Image();
    img.decoding = 'async';

    const finalizeFallback = () => {
      const result: ResolvedChatBubbleAsset = {
        id: skin.id,
        status: 'fallback',
        imageUrl: skin.image,
        textColor: '#FFFFFF',
        contrastRatio: 1,
        naturalWidth: 0,
        naturalHeight: 0,
      };
      assetCache.set(skin.id, result);
      inFlightLoads.delete(skin.id);
      resolve(result);
    };

    img.onload = () => {
      const nw = img.naturalWidth || 0;
      const nh = img.naturalHeight || 0;
      if (nw <= 0 || nh <= 0 || nw > CHAT_BUBBLE_MAX_IMAGE_WIDTH_PX) {
        finalizeFallback();
        return;
      }

      const rgb = measureCenterRgb(img, skin.centerRgb);
      const autoPick = pickAutoTextColor(rgb);
      const chosenColor =
        skin.textColor === 'auto' ? autoPick.color : skin.textColor;

      // Enforce >= 4.5:1 WCAG contrast safety rule — fallback to plain bubble if unreadable
      if (!autoPick.passesContrast) {
        finalizeFallback();
        return;
      }

      const ready: ResolvedChatBubbleAsset = {
        id: skin.id,
        status: 'ready',
        imageUrl: skin.image,
        textColor: chosenColor,
        contrastRatio: autoPick.contrast,
        naturalWidth: nw,
        naturalHeight: nh,
      };
      assetCache.set(skin.id, ready);
      inFlightLoads.delete(skin.id);
      resolve(ready);
    };

    img.onerror = () => {
      finalizeFallback();
    };

    img.src = skin.image;
  });

  inFlightLoads.set(skin.id, promise);
  return promise;
}
