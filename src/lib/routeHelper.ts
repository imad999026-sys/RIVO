export type ParsedRouteTab = 'HOME' | 'ROOMS' | 'CHATS' | 'DISCOVER' | 'PROFILE';

export interface PendingRoomDeepLink {
  roomId?: string;
  code?: string;
  inviteToken?: string;
  source: 'url' | 'storage';
}

export interface ParsedAppRoute {
  isDiagnostics: boolean;
  tab: ParsedRouteTab | null;
  roomId: string | null;
  roomCode: string | null;
  inviteToken: string | null;
  gameRoomCode: string | null;
}

const PENDING_DEEP_LINK_KEY = 'rivo_pending_deep_link_v1';
const LAST_ROOM_STORAGE_KEY = 'rivo_last_room_id';
const LEGACY_ROOM_STORAGE_KEYS = [
  'rivo_last_room_id',
  'lastRoomId',
  'rivo_active_room_id',
  'rivo_pending_room_id',
  'rivo_pending_invite',
  'pendingInvite',
];

function normalizeHashOrPath(raw: string): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '/';
  const withoutHash = cleaned.startsWith('#') ? cleaned.slice(1) : cleaned;
  const pathOnly = withoutHash.split('?')[0] || '/';
  return pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`;
}

export function parseAppLocation(loc: {
  pathname?: string;
  search?: string;
  hash?: string;
}): ParsedAppRoute {
  const pathname = normalizeHashOrPath(loc.pathname || '/');
  const hashRaw = String(loc.hash || '');
  const hashPath = hashRaw ? normalizeHashOrPath(hashRaw) : '';
  const hashQueryString = hashRaw.includes('?') ? hashRaw.slice(hashRaw.indexOf('?') + 1) : '';

  const searchParams = new URLSearchParams(loc.search || '');
  const hashParams = new URLSearchParams(hashQueryString);

  const getParam = (key: string): string =>
    (searchParams.get(key) || hashParams.get(key) || '').trim();

  const isDiagnostics =
    /^\/diag\/?$/i.test(hashPath) || /^\/diag\/?$/i.test(pathname);

  let roomId: string | null = getParam('room') || null;
  const roomCode: string | null = getParam('code') || null;
  const inviteToken: string | null = getParam('inviteToken') || null;
  const gameRoomCode: string | null = getParam('gameRoom') || null;

  const candidatePaths = [hashPath, pathname].filter(Boolean);
  let tab: ParsedRouteTab | null = null;

  for (const p of candidatePaths) {
    const roomMatch = p.match(/^\/rooms\/([^/?#]+)\/?$/i);
    if (roomMatch && roomMatch[1] && !roomId) {
      try {
        roomId = decodeURIComponent(roomMatch[1]).trim() || null;
      } catch {
        roomId = roomMatch[1].trim() || null;
      }
      tab = 'ROOMS';
      break;
    }
    if (!tab) {
      if (/^\/home\/?$/i.test(p)) tab = 'HOME';
      else if (/^\/rooms\/?$/i.test(p)) tab = 'ROOMS';
      else if (/^\/chats\/?$/i.test(p)) tab = 'CHATS';
      else if (/^\/discover\/?$/i.test(p)) tab = 'DISCOVER';
      else if (/^\/(me|profile)\/?$/i.test(p)) tab = 'PROFILE';
    }
  }

  return {
    isDiagnostics,
    tab,
    roomId,
    roomCode,
    inviteToken,
    gameRoomCode,
  };
}

export function isCurrentLocationDiagnostics(): boolean {
  if (typeof window === 'undefined') return false;
  return parseAppLocation(window.location).isDiagnostics;
}

/**
 * Captures any room / invite deep link from the current URL into sessionStorage BEFORE auth finishes,
 * without issuing any API calls before login.
 */
export function capturePendingDeepLinkFromWindow(): PendingRoomDeepLink | null {
  if (typeof window === 'undefined') return null;
  const parsed = parseAppLocation(window.location);
  if (!parsed.roomId && !parsed.roomCode) {
    return readPendingDeepLink();
  }
  const link: PendingRoomDeepLink = {
    roomId: parsed.roomId || undefined,
    code: parsed.roomCode || undefined,
    inviteToken: parsed.inviteToken || undefined,
    source: 'url',
  };
  try {
    window.sessionStorage.setItem(PENDING_DEEP_LINK_KEY, JSON.stringify(link));
  } catch {
    // ignore storage restrictions
  }
  return link;
}

export function readPendingDeepLink(): PendingRoomDeepLink | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(PENDING_DEEP_LINK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && (parsed.roomId || parsed.code)) {
      return {
        roomId: typeof parsed.roomId === 'string' ? parsed.roomId.trim() : undefined,
        code: typeof parsed.code === 'string' ? parsed.code.trim() : undefined,
        inviteToken: typeof parsed.inviteToken === 'string' ? parsed.inviteToken.trim() : undefined,
        source: parsed.source === 'storage' ? 'storage' : 'url',
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export function clearPendingDeepLink(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PENDING_DEEP_LINK_KEY);
  } catch {
    // ignore
  }
}

export function getStoredLastRoomId(): string | null {
  if (typeof window === 'undefined') return null;
  for (const key of LEGACY_ROOM_STORAGE_KEYS) {
    try {
      const fromLocal = window.localStorage.getItem(key)?.trim();
      if (fromLocal) return fromLocal;
    } catch {
      // ignore
    }
    try {
      const fromSession = window.sessionStorage.getItem(key)?.trim();
      if (fromSession) return fromSession;
    } catch {
      // ignore
    }
  }
  return null;
}

export function setStoredLastRoomId(roomId: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (roomId && roomId.trim()) {
      window.localStorage.setItem(LAST_ROOM_STORAGE_KEY, roomId.trim());
    } else {
      clearAllStaleRoomStorage();
    }
  } catch {
    // ignore
  }
}

export function clearAllStaleRoomStorage(): void {
  if (typeof window === 'undefined') return;
  for (const key of LEGACY_ROOM_STORAGE_KEYS) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // ignore
    }
  }
  clearPendingDeepLink();
}

export function replaceUrlCleanly(nextPath: string): void {
  if (typeof window === 'undefined') return;
  try {
    const normalized = nextPath.startsWith('/') || nextPath.startsWith('#') ? nextPath : `/${nextPath}`;
    window.history.replaceState({}, '', normalized);
  } catch {
    // ignore in restricted history contexts
  }
}
