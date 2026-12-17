export type ErrorChannel =
  | 'auth'
  | 'room'
  | 'item'
  | 'api'
  | 'config'
  | 'sw'
  | 'system';

export interface DebugLogEntry {
  id: string;
  time: string;
  ts: number;
  screen: string;
  channel?: ErrorChannel;
  url?: string;
  method?: string;
  status?: number | null;
  responseBody?: string;
  message: string;
  stack?: string;
}

const STORAGE_KEY = 'rivo_debug_log_v1';
const MAX_ENTRIES = 50;

let currentScreen = 'Home';
let debugAdminAccess = false;
let entries: DebugLogEntry[] = loadStoredEntries();
const listeners = new Set<() => void>();

export function setDebugAdminAccess(isAdmin: boolean) {
  const next = Boolean(isAdmin);
  if (debugAdminAccess === next) return;
  debugAdminAccess = next;
  if (debugAdminAccess) {
    // Persist any pre-login diagnostic entries captured in memory once an admin authenticates
    persistEntries();
    notifyListeners();
  }
  for (const listener of forceLinkListeners) {
    try {
      listener();
    } catch {
      // ignore
    }
  }
  for (const listener of frameDebugOverlayListeners) {
    try {
      listener();
    } catch {
      // ignore
    }
  }
}

export function isDebugAdminAccess(): boolean {
  return debugAdminAccess;
}

function loadStoredEntries(): DebugLogEntry[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

function persistEntries() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  } catch {
    // ignore storage quota errors
  }
}

function notifyListeners() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  }
}

export function setCurrentDebugScreen(screen: string) {
  if (screen && screen.trim()) {
    currentScreen = screen.trim();
  }
}

export function getCurrentDebugScreen(): string {
  return currentScreen;
}

export function logDebugError(input: {
  screen?: string;
  channel?: ErrorChannel;
  url?: string;
  method?: string;
  status?: number | null;
  responseBody?: string;
  message: string;
  stack?: string;
}): DebugLogEntry {
  const now = Date.now();
  const entry: DebugLogEntry = {
    id: `dbg_${now}_${Math.random().toString(36).slice(2, 7)}`,
    time: new Date(now).toISOString(),
    ts: now,
    screen: input.screen || currentScreen || 'App',
    channel: input.channel || 'system',
    url: input.url,
    method: input.method,
    status: typeof input.status === 'number' ? input.status : null,
    responseBody: input.responseBody ? String(input.responseBody).slice(0, 600) : undefined,
    message: String(input.message || 'Unknown error').slice(0, 1200),
    stack: input.stack ? String(input.stack).slice(0, 2400) : undefined,
  };

  // Always retain in-memory ring buffer so pre-login auth/config diagnostics remain available
  // once an admin opens Debug Log or /#/diag, while avoiding localStorage writes for non-admins in prod.
  entries = [entry, ...entries].slice(0, MAX_ENTRIES);

  const isProd = typeof import.meta !== 'undefined' && Boolean((import.meta as any).env?.PROD);
  if (!isProd || debugAdminAccess) {
    persistEntries();
    notifyListeners();
  }
  return entry;
}

export function getDebugErrors(): DebugLogEntry[] {
  return debugAdminAccess ? entries : [];
}

export function clearDebugErrors() {
  entries = [];
  persistEntries();
  notifyListeners();
}

export function subscribeDebugErrors(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function formatDebugLogText(): string {
  if (!debugAdminAccess || entries.length === 0) {
    return 'RIVO Debug Log — No errors recorded.';
  }
  return entries
    .map((e, idx) => {
      const parts = [
        `#${idx + 1} [${e.time}] Screen: ${e.screen}${e.channel ? ` · Channel: ${e.channel}` : ''}`,
        e.url ? `Request: ${e.method ? `${e.method} ` : ''}${e.url}${e.status !== null && e.status !== undefined ? ` (HTTP ${e.status})` : ''}` : null,
        `Message: ${e.message}`,
        e.responseBody ? `Response Body: ${e.responseBody}` : null,
        e.stack ? `Stack:\n${e.stack}` : null,
      ].filter(Boolean);
      return parts.join('\n');
    })
    .join('\n\n----------------------------------------\n\n');
}

function isProdBuild(): boolean {
  try {
    return Boolean(typeof import.meta !== 'undefined' && (import.meta as any).env?.PROD);
  } catch {
    return false;
  }
}

// ============================================================================
// DEVELOPER TOGGLE: "Force link preview" — permanently OFF in production & never persisted
// ============================================================================
const FORCE_LINK_PREVIEW_KEY = 'rivo_dev_force_link_preview_v1';
const forceLinkListeners = new Set<() => void>();
let forceLinkPreviewMemory = false;

// Purge any stale localStorage key from earlier builds so sample links never reappear
try {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(FORCE_LINK_PREVIEW_KEY);
    if (isProdBuild()) {
      window.localStorage.removeItem('rivo_dev_frame_debug_overlay_v1');
    }
  }
} catch {
  // ignore
}

export function getForceLinkPreview(): boolean {
  if (isProdBuild() || !debugAdminAccess) return false;
  return forceLinkPreviewMemory;
}

export function setForceLinkPreview(enabled: boolean): void {
  if (isProdBuild() || !debugAdminAccess) return;
  forceLinkPreviewMemory = Boolean(enabled);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(FORCE_LINK_PREVIEW_KEY);
    }
  } catch {
    // ignore
  }
  for (const listener of forceLinkListeners) {
    try {
      listener();
    } catch {
      // ignore
    }
  }
}

export function subscribeForceLinkPreview(listener: () => void): () => void {
  forceLinkListeners.add(listener);
  return () => {
    forceLinkListeners.delete(listener);
  };
}

// ============================================================================
// DEVELOPER TOGGLE (ADMIN ONLY, OFF BY DEFAULT): "Frame debug overlay"
// ============================================================================
const FRAME_DEBUG_OVERLAY_KEY = 'rivo_dev_frame_debug_overlay_v1';
const frameDebugOverlayListeners = new Set<() => void>();
let frameDebugOverlayMemory: boolean | null = null;

export function getFrameDebugOverlay(): boolean {
  if (!debugAdminAccess) return false;
  if (frameDebugOverlayMemory !== null) return frameDebugOverlayMemory;
  // Never auto-enable from localStorage in production builds (must be explicitly toggled by admin)
  if (isProdBuild()) {
    frameDebugOverlayMemory = false;
    return false;
  }
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    frameDebugOverlayMemory = window.localStorage.getItem(FRAME_DEBUG_OVERLAY_KEY) === 'true';
    return frameDebugOverlayMemory;
  } catch {
    return false;
  }
}

export function setFrameDebugOverlay(enabled: boolean): void {
  if (!debugAdminAccess) return;
  frameDebugOverlayMemory = Boolean(enabled);
  try {
    if (!isProdBuild() && typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(FRAME_DEBUG_OVERLAY_KEY, enabled ? 'true' : 'false');
    }
  } catch {
    // ignore
  }
  for (const listener of frameDebugOverlayListeners) {
    try {
      listener();
    } catch {
      // ignore
    }
  }
}

export function subscribeFrameDebugOverlay(listener: () => void): () => void {
  frameDebugOverlayListeners.add(listener);
  return () => {
    frameDebugOverlayListeners.delete(listener);
  };
}

// ============================================================================
// DEVELOPER TOGGLE (OFF BY DEFAULT AFTER EVERY START, NEVER PERSISTED):
// "Seat grid overlay" — draws target circles & center lines over voice room seats
// ============================================================================
const seatGridOverlayListeners = new Set<() => void>();
let seatGridOverlayMemory = false;

export function getSeatGridOverlay(): boolean {
  return seatGridOverlayMemory;
}

export function setSeatGridOverlay(enabled: boolean): void {
  seatGridOverlayMemory = Boolean(enabled);
  for (const listener of seatGridOverlayListeners) {
    try {
      listener();
    } catch {
      // ignore
    }
  }
}

export function subscribeSeatGridOverlay(listener: () => void): () => void {
  seatGridOverlayListeners.add(listener);
  return () => {
    seatGridOverlayListeners.delete(listener);
  };
}
