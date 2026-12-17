import { EMOTES_CATALOG } from '../config/emotesConfig';
import { getPlayTogetherGame, type PlayTogetherGameId } from '../config/gamesConfig';

const CACHE_NAME = 'rivo-game-assets-v1';
const CACHED_GAMES_KEY = 'rivo_cached_games_v1';

function readCachedGameMap(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CACHED_GAMES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function markGameAssetsCached(gameId: PlayTogetherGameId): void {
  if (typeof window === 'undefined') return;
  try {
    const map = readCachedGameMap();
    map[gameId] = Date.now();
    window.localStorage.setItem(CACHED_GAMES_KEY, JSON.stringify(map));
  } catch {
    // Ignore private browsing storage limits
  }
}

export function isGameAssetsCached(gameId: PlayTogetherGameId): boolean {
  const map = readCachedGameMap();
  return Boolean(map[gameId]);
}

function getGameAssetUrls(gameId: PlayTogetherGameId): string[] {
  const spec = getPlayTogetherGame(gameId);
  const urls: string[] = [];
  if (spec?.assetPath) urls.push(spec.assetPath);
  if (spec?.heroAssetPath) urls.push(spec.heroAssetPath);

  // Include core transparent lobby emote art so emotes appear instantly without flicker
  for (const em of EMOTES_CATALOG.slice(0, 8)) {
    if (em.imageUrl) urls.push(em.imageUrl);
  }
  return Array.from(new Set(urls));
}

function preloadImageUrl(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof Image === 'undefined') {
      resolve();
      return;
    }
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(`Failed to load ${url}`));
    img.src = url;
  });
}

export interface PrepareGameFilesOptions {
  gameId: PlayTogetherGameId;
  onProgress: (percent: number) => void;
  signal?: AbortSignal;
}

/**
 * Prepares & caches a game's visual assets in the browser Cache API on first launch
 * so subsequent launches are near-instant. Reports granular 0..100 progress.
 */
export async function prepareGameAssets({
  gameId,
  onProgress,
  signal,
}: PrepareGameFilesOptions): Promise<{ fromCache: boolean }> {
  const alreadyCached = isGameAssetsCached(gameId);
  const urls = getGameAssetUrls(gameId);

  if (alreadyCached) {
    onProgress(55);
    await new Promise((r) => window.setTimeout(r, 140));
    if (signal?.aborted) throw new Error('Cancelled');
    onProgress(100);
    return { fromCache: true };
  }

  onProgress(8);
  const canUseCacheApi = typeof window !== 'undefined' && 'caches' in window;
  let cache: Cache | null = null;
  if (canUseCacheApi) {
    try {
      cache = await window.caches.open(CACHE_NAME);
    } catch {
      cache = null;
    }
  }

  const totalSteps = Math.max(1, urls.length);
  let completed = 0;

  for (const url of urls) {
    if (signal?.aborted) throw new Error('Cancelled');

    let fetched = false;
    if (cache) {
      try {
        const hit = await cache.match(url);
        if (hit && hit.ok) {
          fetched = true;
        } else {
          const resp = await fetch(url, { cache: 'force-cache', signal });
          if (!resp.ok) {
            throw new Error(`Asset unavailable (${resp.status})`);
          }
          await cache.put(url, resp.clone());
          fetched = true;
        }
      } catch (err) {
        if (signal?.aborted) throw new Error('Cancelled');
        // Fall through to Image preload if Cache API rejected (e.g. opaque response or quota)
        if (err instanceof TypeError) {
          throw new Error('Network error while preparing game files.');
        }
      }
    }

    if (!fetched) {
      await preloadImageUrl(url);
    }

    completed += 1;
    const pct = Math.min(96, Math.round(10 + (completed / totalSteps) * 86));
    onProgress(pct);
    // Short breathing frame so the progress bar updates smoothly on fast connections
    await new Promise((r) => window.setTimeout(r, 55));
  }

  if (signal?.aborted) throw new Error('Cancelled');
  markGameAssetsCached(gameId);
  onProgress(100);
  await new Promise((r) => window.setTimeout(r, 140));
  return { fromCache: false };
}
