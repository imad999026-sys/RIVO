export interface ParentalControlRules {
  blockPurchases: boolean;
  blockStrangerChats: boolean;
  blockMatureRooms: boolean;
  dailyLimitMinutes: number; // 0 = off, else 30 | 60 | 90 | 120
}

export const DEFAULT_PARENTAL_RULES: ParentalControlRules = {
  blockPurchases: true,
  blockStrangerChats: true,
  blockMatureRooms: true,
  dailyLimitMinutes: 60,
};

const RULES_PREFIX = 'rivo_parental_rules_v1_';
const USAGE_PREFIX = 'rivo_parental_usage_v1_';
const VISITORS_SEEN_PREFIX = 'rivo_visitors_seen_v1_';
const OFFER_DISMISSED_PREFIX = 'rivo_me_offer_dismissed_v1_';

function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadParentalRules(uid: string): ParentalControlRules {
  if (typeof window === 'undefined' || !uid) return { ...DEFAULT_PARENTAL_RULES };
  try {
    const raw = window.localStorage.getItem(`${RULES_PREFIX}${uid}`);
    if (!raw) return { ...DEFAULT_PARENTAL_RULES };
    const parsed = JSON.parse(raw);
    return {
      blockPurchases:
        typeof parsed.blockPurchases === 'boolean'
          ? parsed.blockPurchases
          : DEFAULT_PARENTAL_RULES.blockPurchases,
      blockStrangerChats:
        typeof parsed.blockStrangerChats === 'boolean'
          ? parsed.blockStrangerChats
          : DEFAULT_PARENTAL_RULES.blockStrangerChats,
      blockMatureRooms:
        typeof parsed.blockMatureRooms === 'boolean'
          ? parsed.blockMatureRooms
          : DEFAULT_PARENTAL_RULES.blockMatureRooms,
      dailyLimitMinutes:
        typeof parsed.dailyLimitMinutes === 'number' && parsed.dailyLimitMinutes >= 0
          ? Math.min(720, Math.floor(parsed.dailyLimitMinutes))
          : DEFAULT_PARENTAL_RULES.dailyLimitMinutes,
    };
  } catch {
    return { ...DEFAULT_PARENTAL_RULES };
  }
}

export function saveParentalRules(uid: string, rules: ParentalControlRules): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(`${RULES_PREFIX}${uid}`, JSON.stringify(rules));
  } catch {
    // Ignore storage quota errors
  }
}

export function getTodayUsageMinutes(uid: string): number {
  if (typeof window === 'undefined' || !uid) return 0;
  try {
    const raw = window.localStorage.getItem(`${USAGE_PREFIX}${uid}`);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { date?: string; minutes?: number };
    if (parsed.date !== getTodayDateKey()) return 0;
    return Math.max(0, Number(parsed.minutes || 0));
  } catch {
    return 0;
  }
}

export function addTodayUsageMinutes(uid: string, deltaMinutes: number): number {
  if (typeof window === 'undefined' || !uid) return 0;
  const current = getTodayUsageMinutes(uid);
  const next = Math.max(0, Math.round((current + deltaMinutes) * 10) / 10);
  try {
    window.localStorage.setItem(
      `${USAGE_PREFIX}${uid}`,
      JSON.stringify({ date: getTodayDateKey(), minutes: next })
    );
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function countNewVisitors(
  uid: string,
  visitors: Array<{ visitedAt?: string }>
): number {
  if (!visitors || visitors.length === 0) return 0;
  if (typeof window === 'undefined' || !uid) return visitors.length;
  try {
    const raw = window.localStorage.getItem(`${VISITORS_SEEN_PREFIX}${uid}`);
    if (!raw) return visitors.length;
    const seenAtMs = Number(raw);
    if (!Number.isFinite(seenAtMs) || seenAtMs <= 0) return visitors.length;
    return visitors.filter((v) => {
      const ts = v.visitedAt ? Date.parse(v.visitedAt) : 0;
      return ts > seenAtMs;
    }).length;
  } catch {
    return 0;
  }
}

export function markVisitorsSeen(
  uid: string,
  visitors: Array<{ visitedAt?: string }>
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    let maxMs = Date.now();
    for (const v of visitors) {
      const ts = v.visitedAt ? Date.parse(v.visitedAt) : 0;
      if (ts > maxMs) maxMs = ts;
    }
    window.localStorage.setItem(`${VISITORS_SEEN_PREFIX}${uid}`, String(maxMs));
  } catch {
    // Ignore storage quota errors
  }
}

export function isMeOfferDismissed(uid: string): boolean {
  if (typeof window === 'undefined' || !uid) return false;
  try {
    return window.localStorage.getItem(`${OFFER_DISMISSED_PREFIX}${uid}`) === getTodayDateKey();
  } catch {
    return false;
  }
}

export function dismissMeOffer(uid: string): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(`${OFFER_DISMISSED_PREFIX}${uid}`, getTodayDateKey());
  } catch {
    // Ignore storage quota errors
  }
}

export function emitMeUnreadDot(hasDot: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('rivo:me-unread-dot', { detail: { hasDot } })
  );
}
