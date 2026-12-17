import type { EmoteRollResult } from '../types/rivo';

export interface EmoteItem {
  id: string;
  name: string;
  imageUrl: string;
  accentColor: string;
  rollKind?: 'DICE' | 'COIN';
}

export const EMOTE_COOLDOWN_MS = 2000;
export const EMOTE_DISPLAY_MS = 3000;
export const EMOTE_STALE_MS = 5000;
export const EMOTE_MAX_CONCURRENT = 6;

/**
 * Single unified set of 14 transparent WebP emotes — identical for every user,
 * zero VIP locks, zero tabs, zero old emotes.
 */
export const EMOTES_CATALOG: EmoteItem[] = [
  {
    id: 'bear_kiss',
    name: 'Kiss',
    imageUrl: '/assets/emotes/bear_kiss.webp',
    accentColor: '#FB7185',
  },
  {
    id: 'panda_laugh',
    name: 'Laugh',
    imageUrl: '/assets/emotes/panda_laugh.webp',
    accentColor: '#F59E0B',
  },
  {
    id: 'kitten_cry',
    name: 'Cry',
    imageUrl: '/assets/emotes/kitten_cry.webp',
    accentColor: '#38BDF8',
  },
  {
    id: 'owl_shock',
    name: 'Shock',
    imageUrl: '/assets/emotes/owl_shock.webp',
    accentColor: '#F97316',
  },
  {
    id: 'fox_cool',
    name: 'Cool',
    imageUrl: '/assets/emotes/fox_cool.webp',
    accentColor: '#F59E0B',
  },
  {
    id: 'rose_bouquet',
    name: 'Roses',
    imageUrl: '/assets/emotes/rose_bouquet.webp',
    accentColor: '#F43F5E',
  },
  {
    id: 'champagne_cheers',
    name: 'Cheers',
    imageUrl: '/assets/emotes/champagne_cheers.webp',
    accentColor: '#FBBF24',
  },
  {
    id: 'firework_burst',
    name: 'Fireworks',
    imageUrl: '/assets/emotes/firework_burst.webp',
    accentColor: '#EC4899',
  },
  {
    id: 'trophy_gold',
    name: 'Winner',
    imageUrl: '/assets/emotes/trophy_gold.webp',
    accentColor: '#F5C542',
  },
  {
    id: 'ruby_gem',
    name: 'Gem',
    imageUrl: '/assets/emotes/ruby_gem.webp',
    accentColor: '#E11D48',
  },
  {
    id: 'crown_gold',
    name: 'Crown',
    imageUrl: '/assets/emotes/crown_gold.webp',
    accentColor: '#F5C542',
  },
  {
    id: 'wings_golden',
    name: 'Wings',
    imageUrl: '/assets/emotes/wings_golden.webp',
    accentColor: '#FBBF24',
  },
  {
    id: 'dice_red',
    name: 'Dice',
    imageUrl: '/assets/emotes/dice_red.webp',
    accentColor: '#EF4444',
    rollKind: 'DICE',
  },
  {
    id: 'coin_crown',
    name: 'Coin',
    imageUrl: '/assets/emotes/coin_crown.webp',
    accentColor: '#F5C542',
    rollKind: 'COIN',
  },
];

export const EMOTE_BY_ID: Record<string, EmoteItem> = Object.fromEntries(
  EMOTES_CATALOG.map((item) => [item.id, item])
);

export function getEmoteById(id: string | null | undefined): EmoteItem | null {
  if (!id) return null;
  return EMOTE_BY_ID[id] || null;
}

const RECENT_EMOTES_STORAGE_KEY = 'rivo_recent_emotes_v2';
const MAX_RECENT_EMOTES = 4;

export function getRecentEmoteIds(): string[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(RECENT_EMOTES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && Boolean(EMOTE_BY_ID[id])).slice(0, MAX_RECENT_EMOTES);
  } catch {
    return [];
  }
}

export function recordRecentEmoteId(emoteId: string): string[] {
  if (!EMOTE_BY_ID[emoteId]) return getRecentEmoteIds();
  const prev = getRecentEmoteIds();
  const next = [emoteId, ...prev.filter((id) => id !== emoteId)].slice(0, MAX_RECENT_EMOTES);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(RECENT_EMOTES_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage errors
  }
  return next;
}

/**
 * Token helper so private chats, group/family chats, and room chats render emotes
 * (including server-generated Dice/Coin results) as animated transparent bubbles.
 */
export function encodeEmoteMessage(emoteId: string, result?: EmoteRollResult | null): string {
  if (result) {
    return `[[RIVO_EMOTE:${emoteId}:${result.value}]]`;
  }
  return `[[RIVO_EMOTE:${emoteId}]]`;
}

export function parseEmoteMessage(
  content: string | null | undefined
): { emote: EmoteItem; result: EmoteRollResult | null } | null {
  if (!content) return null;
  const trimmed = content.trim();
  const match = trimmed.match(/^\[\[RIVO_EMOTE:([a-z0-9_-]+)(?::([A-Z0-9]+))?\]\]$/i);
  if (!match) return null;
  const emote = getEmoteById(match[1].toLowerCase());
  if (!emote) return null;

  let result: EmoteRollResult | null = null;
  if (match[2]) {
    const rawVal = match[2].toUpperCase();
    if (emote.rollKind === 'DICE') {
      const n = Number(rawVal);
      if (Number.isInteger(n) && n >= 1 && n <= 6) {
        result = { kind: 'DICE', value: n };
      }
    } else if (emote.rollKind === 'COIN' && (rawVal === 'HEADS' || rawVal === 'TAILS')) {
      result = { kind: 'COIN', value: rawVal };
    }
  }
  return { emote, result };
}
