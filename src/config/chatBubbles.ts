/**
 * RIVO Chat Bubble Skins — Single Source of Truth Config
 *
 * Shared by server (purchase/equip/VIP/event grant validation) and client
 * (9-slice border-image rendering, Shop > Bubbles, My Items, Admin Grant).
 *
 * All skin PNGs live in /public/assets/bubbles/{id}.png (transparent RGBA,
 * <= 512px wide, zero baked-in text, stretchable 9-slice center).
 */

export type ChatBubbleSource = 'shop' | 'event' | 'vip';
export type ChatBubbleDurationDays = 3 | 7 | 15;

export interface ChatBubbleInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ChatBubblePriceMap {
  3: number;
  7: number;
  15: number;
}

export interface ChatBubbleSkinConfig {
  id: string;
  name: string;
  image: string;
  /** Image pixel insets for CSS border-image-slice (non-stretching border area) */
  slice: ChatBubbleInsets;
  /** Inner content padding (CSS px) inside the bubble */
  padding: ChatBubbleInsets;
  /** 'auto' picks #000000 or #FFFFFF from center luminance (>= 4.5:1 contrast) */
  textColor: 'auto' | '#000000' | '#FFFFFF';
  /** Tail points toward the sender side ('left' in base PNG, mirrored when right-aligned) */
  tailSide: 'left';
  /** Editable RIVO Coin prices for 3, 7, and 15 day durations */
  price: ChatBubblePriceMap;
  source: ChatBubbleSource;
  /** Minimum active VIP level required to equip free when source === 'vip' */
  minVipLevel?: number;
  /** Reference center RGB of the PNG for immediate contrast resolution prior to canvas decode */
  centerRgb: [number, number, number];
  /** Short flavor note shown in preview popup */
  tagline: string;
}

export interface OwnedChatBubbleRecord {
  bubbleId: string;
  source: ChatBubbleSource;
  acquiredAt: string;
  /** ISO expiry timestamp, or null for permanent admin-granted event skins */
  expiresAt: string | null;
  totalPurchases?: number;
  grantedByName?: string | null;
  grantReason?: string | null;
}

export const CHAT_BUBBLE_DURATIONS: readonly ChatBubbleDurationDays[] = [3] as const;

/** VIP 5 and above can equip two VIP skins free (configurable here) */
export const VIP_FREE_BUBBLE_MIN_LEVEL = 5;

/** Hard safety cap on bubble texture width in pixels */
export const CHAT_BUBBLE_MAX_IMAGE_WIDTH_PX = 512;

/** Minimum WCAG AA contrast ratio required to render a bubble skin instead of plain fallback */
export const CHAT_BUBBLE_MIN_CONTRAST_RATIO = 4.5;

/** Default editable price table in RIVO Coins (3 days only in Shop) */
export const DEFAULT_CHAT_BUBBLE_PRICE: ChatBubblePriceMap = {
  3: 900,
  7: 1800,
  15: 3600,
};

function makeBubblePrice(coins3Days: number): ChatBubblePriceMap {
  return {
    3: coins3Days,
    7: coins3Days * 2,
    15: coins3Days * 4,
  };
}

/** Standard 9-slice insets for our 320x112 transparent bubble textures */
const STD_SLICE: ChatBubbleInsets = { top: 34, right: 44, bottom: 34, left: 52 };
const STD_PADDING: ChatBubbleInsets = { top: 10, right: 16, bottom: 10, left: 20 };

/**
 * 20 Chat Bubble Skins (bubble_01 .. bubble_20).
 * Matched to the 20 clean transparent PNGs in /public/assets/bubbles/.
 */
export const CHAT_BUBBLE_SKINS: readonly ChatBubbleSkinConfig[] = [
  {
    id: 'bubble_01',
    name: 'Imperial Crown Ruby',
    image: '/assets/bubbles/bubble_01.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(500),
    source: 'vip',
    minVipLevel: VIP_FREE_BUBBLE_MIN_LEVEL,
    centerRgb: [146, 5, 2],
    tagline: 'Gilded royal crown crest in imperial crimson and gold. Free for VIP 5+ or buy for 3 days.',
  },
  {
    id: 'bubble_02',
    name: 'Frost Crystal Blue',
    image: '/assets/bubbles/bubble_02.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(750),
    source: 'shop',
    centerRgb: [1, 47, 178],
    tagline: 'Crystalline glacial crown framed in radiant ice blue.',
  },
  {
    id: 'bubble_03',
    name: 'Golden Angel Wings',
    image: '/assets/bubbles/bubble_03.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(1200),
    source: 'shop',
    centerRgb: [140, 43, 1],
    tagline: 'Sculpted sovereign gold wings crowned in warm amber.',
  },
  {
    id: 'bubble_04',
    name: 'Inferno Flame Dragon',
    image: '/assets/bubbles/bubble_04.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(1800),
    source: 'shop',
    centerRgb: [70, 10, 9],
    tagline: 'Blazing magma dragon coiling around molten solar fire.',
  },
  {
    id: 'bubble_05',
    name: 'Pink Heart Crown',
    image: '/assets/bubbles/bubble_05.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(800),
    source: 'shop',
    centerRgb: [203, 7, 95],
    tagline: 'Glossy ruby-pink crown adorned with floating jewel hearts.',
  },
  {
    id: 'bubble_06',
    name: 'Violet Butterfly',
    image: '/assets/bubbles/bubble_06.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(1000),
    source: 'shop',
    centerRgb: [46, 1, 139],
    tagline: 'Luminous neon-orchid butterflies over deep royal violet.',
  },
  {
    id: 'bubble_07',
    name: 'Emerald Crown & Gems',
    image: '/assets/bubbles/bubble_07.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(1500),
    source: 'shop',
    centerRgb: [1, 92, 11],
    tagline: 'Faceted emerald gemstones and gilded royal laurel crown.',
  },
  {
    id: 'bubble_08',
    name: 'Cosmic Saturn Diamond',
    image: '/assets/bubbles/bubble_08.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(2000),
    source: 'shop',
    centerRgb: [7, 1, 104],
    tagline: 'Orbiting cosmic Saturn rings accented with astral diamond.',
  },
  {
    id: 'bubble_09',
    name: 'Golden Star Trail',
    image: '/assets/bubbles/bubble_09.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(600),
    source: 'shop',
    centerRgb: [120, 51, 1],
    tagline: 'Gleaming shooting star arcing around polished gold trim.',
  },
  {
    id: 'bubble_10',
    name: 'Obsidian Violet Crown',
    image: '/assets/bubbles/bubble_10.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(1100),
    source: 'shop',
    centerRgb: [41, 1, 94],
    tagline: 'Dark amethyst crown etched with twilight crystal facets.',
  },
  {
    id: 'bubble_11',
    name: 'Sakura Petal Silk',
    image: '/assets/bubbles/bubble_11.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(1400),
    source: 'shop',
    centerRgb: [236, 43, 119],
    tagline: 'Spring cherry blossoms framed in rose satin and pearl trim.',
  },
  {
    id: 'bubble_12',
    name: 'Crimson Dragon Blaze',
    image: '/assets/bubbles/bubble_12.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(1700),
    source: 'shop',
    centerRgb: [76, 8, 9],
    tagline: 'Armored obsidian crimson dragon coiled around golden fire.',
  },
  {
    id: 'bubble_13',
    name: 'Thunder Lightning Bolt',
    image: '/assets/bubbles/bubble_13.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(700),
    source: 'shop',
    centerRgb: [0, 27, 164],
    tagline: 'Crackling cobalt lightning crest charged with storm energy.',
  },
  {
    id: 'bubble_14',
    name: 'Gold Winged Laurel',
    image: '/assets/bubbles/bubble_14.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(1300),
    source: 'shop',
    centerRgb: [108, 40, 1],
    tagline: 'Imperial championship laurel wings crowned in burnished gold.',
  },
  {
    id: 'bubble_15',
    name: 'Royal Purple Rose',
    image: '/assets/bubbles/bubble_15.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(1600),
    source: 'shop',
    centerRgb: [51, 3, 124],
    tagline: 'Velvet ultraviolet rosebloom wrapped in luminous ribbons.',
  },
  {
    id: 'bubble_16',
    name: 'Lucky Four-Leaf Clover',
    image: '/assets/bubbles/bubble_16.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(900),
    source: 'shop',
    centerRgb: [3, 74, 9],
    tagline: 'Emerald lucky four-leaf clover woven in golden foliage.',
  },
  {
    id: 'bubble_17',
    name: 'Champagne Rose Heart',
    image: '/assets/bubbles/bubble_17.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(1200),
    source: 'vip',
    minVipLevel: VIP_FREE_BUBBLE_MIN_LEVEL,
    centerRgb: [249, 227, 187],
    tagline: 'Warm ivory rose & gilded heart crest. Free for VIP 5+ or buy for 3 days.',
  },
  {
    id: 'bubble_18',
    name: 'Nebula Planet & Star',
    image: '/assets/bubbles/bubble_18.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(1500),
    source: 'shop',
    centerRgb: [58, 6, 109],
    tagline: 'Midnight indigo cosmos orbited by golden astral rings.',
  },
  {
    id: 'bubble_19',
    name: 'Sovereign Ruby Laurel',
    image: '/assets/bubbles/bubble_19.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(1900),
    source: 'shop',
    centerRgb: [118, 10, 1],
    tagline: 'Emperor crimson laurel frame set with faceted rubies.',
  },
  {
    id: 'bubble_20',
    name: 'Glacial Wing Diamond',
    image: '/assets/bubbles/bubble_20.png',
    slice: STD_SLICE,
    padding: STD_PADDING,
    textColor: 'auto',
    tailSide: 'left',
    price: makeBubblePrice(1000),
    source: 'vip',
    minVipLevel: 10,
    centerRgb: [0, 52, 213],
    tagline: 'Frosted sapphire crystal wings. Free for VIP 10+ or buy for 3 days.',
  },
] as const;

const SKIN_BY_ID = new Map<string, ChatBubbleSkinConfig>(
  CHAT_BUBBLE_SKINS.map((s) => [s.id, s])
);

export function getChatBubbleSkin(id?: string | null): ChatBubbleSkinConfig | null {
  if (!id || id === 'default' || id === 'none') return null;
  return SKIN_BY_ID.get(id) || null;
}

export function getVipFreeBubbleSkins(vipLevel: number, vipActive: boolean): ChatBubbleSkinConfig[] {
  if (!vipActive || vipLevel < VIP_FREE_BUBBLE_MIN_LEVEL) return [];
  return CHAT_BUBBLE_SKINS.filter(
    (skin) =>
      skin.source === 'vip' &&
      vipLevel >= (skin.minVipLevel ?? VIP_FREE_BUBBLE_MIN_LEVEL)
  );
}

/**
 * WCAG 2.1 relative luminance for an sRGB channel triplet (0..255).
 */
export function relativeLuminance(r: number, g: number, b: number): number {
  const toLinear = (c: number) => {
    const s = Math.max(0, Math.min(255, c)) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/**
 * WCAG 2.1 contrast ratio between two relative luminances (1..21).
 */
export function contrastRatioFromLuminance(l1: number, l2: number): number {
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Picks '#000000' or '#FFFFFF' with the highest WCAG contrast against the
 * bubble's center RGB, and reports whether contrast meets the >= 4.5:1 safety gate.
 */
export function pickAutoTextColor(rgb: readonly [number, number, number]): {
  color: '#000000' | '#FFFFFF';
  contrast: number;
  passesContrast: boolean;
} {
  const lum = relativeLuminance(rgb[0], rgb[1], rgb[2]);
  const whiteContrast = contrastRatioFromLuminance(1.0, lum);
  const blackContrast = contrastRatioFromLuminance(lum, 0.0);
  if (blackContrast >= whiteContrast) {
    return {
      color: '#000000',
      contrast: blackContrast,
      passesContrast: blackContrast >= CHAT_BUBBLE_MIN_CONTRAST_RATIO,
    };
  }
  return {
    color: '#FFFFFF',
    contrast: whiteContrast,
    passesContrast: whiteContrast >= CHAT_BUBBLE_MIN_CONTRAST_RATIO,
  };
}
