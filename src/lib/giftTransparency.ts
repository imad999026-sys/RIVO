/**
 * Gift Image Transparency Processor & Preloader
 *
 * - Never renders white or solid boxes behind gift artwork.
 * - If a loaded gift image still has a white/light opaque background (checked at corners),
 *   automatically runs a corner flood-fill with color tolerance + feathered edge alpha,
 *   caches the transparent result per URL, and releases canvas memory immediately.
 * - Already-transparent WebP/PNG artwork short-circuits with zero pixel rewrite.
 */

import { useEffect, useState } from 'react';

const processedUrlCache = new Map<string, string>();
const inFlightCache = new Map<string, Promise<string>>();
const failedUrlCache = new Set<string>();
const preloadedImages = new Map<string, HTMLImageElement>();

const MAX_PROCESS_DIM = 512;

function isLightBackgroundPixel(r: number, g: number, b: number, a: number): boolean {
  if (a < 28) return true;
  // Bright near-white/light-grey background check
  const minC = Math.min(r, g, b);
  const maxC = Math.max(r, g, b);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum >= 224 && maxC - minC <= 34;
}

function colorDist(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Flood-fills white/light opaque backgrounds from image corners with tolerance + feathered edge.
 * Exported as a pure pixel helper for automated QA verification as well as runtime canvas processing.
 */
export function floodFillRemoveLightBackground(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance = 42,
  featherRange = 28
): boolean {
  const total = width * height;
  if (total === 0) return false;

  const corners: [number, number][] = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ];

  // Check if at least 2 corners have an opaque light background
  let opaqueLightCorners = 0;
  let refR = 0;
  let refG = 0;
  let refB = 0;
  for (const [cx, cy] of corners) {
    const idx = (cy * width + cx) * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const a = data[idx + 3];
    if (a >= 160 && isLightBackgroundPixel(r, g, b, a)) {
      opaqueLightCorners++;
      refR += r;
      refG += g;
      refB += b;
    }
  }

  if (opaqueLightCorners < 2) {
    return false;
  }

  refR /= opaqueLightCorners;
  refG /= opaqueLightCorners;
  refB /= opaqueLightCorners;

  const visited = new Uint8Array(total);
  const removed = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const trySeed = (x: number, y: number) => {
    const pos = y * width + x;
    if (visited[pos]) return;
    const idx = pos * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const a = data[idx + 3];
    if (a < 20 || (isLightBackgroundPixel(r, g, b, a) && colorDist(r, g, b, refR, refG, refB) <= tolerance)) {
      visited[pos] = 1;
      queue[tail++] = pos;
    }
  };

  // Seed along all 4 corners and perimeter edges that match the light background
  for (let x = 0; x < width; x++) {
    trySeed(x, 0);
    trySeed(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    trySeed(0, y);
    trySeed(width - 1, y);
  }

  // BFS flood-fill
  while (head < tail) {
    const pos = queue[head++];
    removed[pos] = 1;
    data[pos * 4 + 3] = 0;

    const x = pos % width;
    const y = (pos - x) / width;

    const neighbors = [
      x > 0 ? pos - 1 : -1,
      x < width - 1 ? pos + 1 : -1,
      y > 0 ? pos - width : -1,
      y < height - 1 ? pos + width : -1,
    ];

    for (let i = 0; i < 4; i++) {
      const nPos = neighbors[i];
      if (nPos < 0 || visited[nPos]) continue;
      const idx = nPos * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];
      if (a < 20) {
        visited[nPos] = 1;
        queue[tail++] = nPos;
        continue;
      }
      const dist = colorDist(r, g, b, refR, refG, refB);
      if (dist <= tolerance && isLightBackgroundPixel(r, g, b, a)) {
        visited[nPos] = 1;
        queue[tail++] = nPos;
      }
    }
  }

  // Feathered edge pass: soften 1–2px fringe pixels touching the removed background
  const maxFeatherDist = tolerance + featherRange;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const pos = y * width + x;
      if (removed[pos]) continue;
      const touchesRemoved =
        removed[pos - 1] ||
        removed[pos + 1] ||
        removed[pos - width] ||
        removed[pos + width] ||
        removed[pos - width - 1] ||
        removed[pos - width + 1] ||
        removed[pos + width - 1] ||
        removed[pos + width + 1];
      if (!touchesRemoved) continue;
      const idx = pos * 4;
      const a = data[idx + 3];
      if (a === 0) continue;
      const dist = colorDist(data[idx], data[idx + 1], data[idx + 2], refR, refG, refB);
      if (dist < maxFeatherDist) {
        const factor = Math.max(0, Math.min(1, (dist - tolerance * 0.65) / (featherRange + tolerance * 0.35)));
        data[idx + 3] = Math.round(a * factor * factor);
      }
    }
  }

  return true;
}

export function getCachedGiftImageUrl(url?: string | null): string | null {
  if (!url) return null;
  return processedUrlCache.get(url) ?? null;
}

export function processTransparentGiftImage(url: string): Promise<string> {
  if (!url) return Promise.reject(new Error('Empty gift URL'));
  const cached = processedUrlCache.get(url);
  if (cached) return Promise.resolve(cached);
  if (failedUrlCache.has(url)) return Promise.reject(new Error('Previously failed gift URL'));

  const pending = inFlightCache.get(url);
  if (pending) return pending;

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(url);
  }

  const promise = new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      preloadedImages.set(url, img);
      let canvas: HTMLCanvasElement | null = null;
      try {
        const nw = img.naturalWidth || img.width;
        const nh = img.naturalHeight || img.height;
        if (!nw || !nh) {
          processedUrlCache.set(url, url);
          resolve(url);
          return;
        }
        const scale = Math.min(1, MAX_PROCESS_DIM / Math.max(nw, nh));
        const cw = Math.max(1, Math.round(nw * scale));
        const ch = Math.max(1, Math.round(nh * scale));
        canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          processedUrlCache.set(url, url);
          resolve(url);
          return;
        }
        ctx.drawImage(img, 0, 0, cw, ch);
        const imgData = ctx.getImageData(0, 0, cw, ch);
        const modified = floodFillRemoveLightBackground(imgData.data, cw, ch);
        if (!modified) {
          processedUrlCache.set(url, url);
          resolve(url);
          return;
        }
        ctx.putImageData(imgData, 0, 0);
        const dataUrl = canvas.toDataURL('image/png');
        processedUrlCache.set(url, dataUrl);
        resolve(dataUrl);
      } catch {
        // Tainted canvas or fallback: still use original URL cleanly
        processedUrlCache.set(url, url);
        resolve(url);
      } finally {
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
      }
    };
    img.onerror = () => {
      failedUrlCache.add(url);
      reject(new Error(`Failed to load gift image: ${url}`));
    };
    img.src = url;
  }).finally(() => {
    inFlightCache.delete(url);
  });

  inFlightCache.set(url, promise);
  return promise;
}

const preloadQueue: string[] = [];
let activePreloadJobs = 0;
const MAX_CONCURRENT_PRELOADS = 2;

function pumpPreloadQueue(): void {
  while (activePreloadJobs < MAX_CONCURRENT_PRELOADS && preloadQueue.length > 0) {
    const nextUrl = preloadQueue.shift();
    if (!nextUrl) continue;
    if (processedUrlCache.has(nextUrl) || inFlightCache.has(nextUrl) || failedUrlCache.has(nextUrl)) {
      continue;
    }
    activePreloadJobs += 1;
    void processTransparentGiftImage(nextUrl)
      .catch(() => {
        // Ignore individual preload failures; component renders glass fallback
      })
      .finally(() => {
        activePreloadJobs = Math.max(0, activePreloadJobs - 1);
        if (preloadQueue.length > 0) {
          window.setTimeout(pumpPreloadQueue, 40);
        }
      });
  }
}

export function preloadGiftAssets(urls: string[]): void {
  if (typeof window === 'undefined') return;
  for (const url of urls) {
    if (
      !url ||
      processedUrlCache.has(url) ||
      inFlightCache.has(url) ||
      failedUrlCache.has(url) ||
      preloadQueue.includes(url)
    ) {
      continue;
    }
    preloadQueue.push(url);
  }
  pumpPreloadQueue();
}

export function getPreloadedGiftImageElement(url?: string | null): HTMLImageElement | null {
  if (!url) return null;
  return preloadedImages.get(url) ?? null;
}

export function useProcessedGiftImage(src?: string | null): {
  resolvedSrc: string | null;
  failed: boolean;
  ready: boolean;
} {
  const initialCached = src ? processedUrlCache.get(src) ?? null : null;
  const initialFailed = Boolean(!src || (src && failedUrlCache.has(src)));
  const [state, setState] = useState<{
    resolvedSrc: string | null;
    failed: boolean;
    ready: boolean;
  }>({
    resolvedSrc: initialCached,
    failed: initialFailed,
    ready: Boolean(initialCached),
  });

  useEffect(() => {
    if (!src) {
      setState({ resolvedSrc: null, failed: true, ready: false });
      return;
    }
    const cached = processedUrlCache.get(src);
    if (cached) {
      setState({ resolvedSrc: cached, failed: false, ready: true });
      return;
    }
    if (failedUrlCache.has(src)) {
      setState({ resolvedSrc: null, failed: true, ready: false });
      return;
    }
    let alive = true;
    setState({ resolvedSrc: src, failed: false, ready: false });
    processTransparentGiftImage(src)
      .then((processed) => {
        if (alive) {
          setState({ resolvedSrc: processed, failed: false, ready: true });
        }
      })
      .catch(() => {
        if (alive) {
          setState({ resolvedSrc: null, failed: true, ready: false });
        }
      });
    return () => {
      alive = false;
    };
  }, [src]);

  return state;
}
