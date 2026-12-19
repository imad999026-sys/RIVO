/**
 * RIVO Unified Gift Catalog, Economy Rules & 5-Tier Animation Config
 *
 * Single source of truth for all 20 premium RIVO gifts (10 Normal + 10 VIP)
 * plus the 8 Relationship Tag gifts for the Tags tab.
 *
 * Economy Defaults (shown ONLY in chat cards — NEVER in gift animations):
 * - Receiver RIVO Coins = fixed 35% of total send price (for unit price > 50), capped at 5,000 per send (deterministic, non-random)
 * - Receiver Charm = floor(totalPrice * 0.2) (10 charm per 50 coins)
 * - CP / Marriage Partner gifts: 0 RIVO Coins, 0 Charm (Love points + CP level only)
 */

import { GIFT_ASSET_MAP } from './assetMap';
import { RIVO_ECONOMY_CONFIG, calculateGiftReturnBounds } from './economyConfig';

export const DEFAULT_GIFT_CHARM_MULTIPLIER = RIVO_ECONOMY_CONFIG.giftReturns.charmMultiplier;
export const DEFAULT_RECEIVER_COIN_RATE = RIVO_ECONOMY_CONFIG.giftReturns.coinReturnFixedPct;

/**
 * Multi-send combo multipliers shown across Voice Rooms, Private Chats, and Profile Gift Sheets.
 */
export const GIFT_COMBO_QUANTITIES = [1, 10, 66, 99] as const;

export type GiftRarity = 'COMMON' | 'RARE' | 'EPIC' | 'LEGENDARY' | 'MYTHIC';
export type GiftRingTier = 'Basic' | 'Rare' | 'Epic' | 'Legendary';

export type GiftMotionKey =
  | 'rose'
  | 'heart_balloons'
  | 'crystal_teddy'
  | 'music_box'
  | 'blue_phoenix'
  | 'neon_car'
  | 'golden_dragon'
  | 'crystal_castle'
  | 'galaxy_crown'
  | 'celestial_throne'
  | 'silver_moon_lantern'
  | 'sapphire_bouquet'
  | 'jade_swan'
  | 'teal_lotus_fountain'
  | 'amethyst_unicorn'
  | 'royal_carriage'
  | 'crimson_fire_lion'
  | 'ruby_jet'
  | 'celestial_pegasus'
  | 'emperor_palace';

export type GiftSoundKey =
  | 'chime'
  | 'shimmer'
  | 'music_box'
  | 'turbo'
  | 'epic_boom'
  | 'royal_finale';

/**
 * Exact 5-Tier Animation Classification by TOTAL Send Value (`price * quantity`):
 * - < 100          -> SMALL_FLOAT          (small gift floats up from Send button to seat, 1.5s)
 * - 100 – 999      -> MEDIUM_CENTER        (center scale-in with glow + particles, 2s)
 * - 1,000 – 9,999  -> LARGE_PARTICLES      (large animation + particle trails + light burst + thin room banner, 3s)
 * - 10,000–49,999  -> FULLSCREEN_CINEMATIC (full-screen dimmed backdrop, rotating rays, custom motion, Canvas 2D fireworks, sound, 4–5s, skippable)
 * - >= 50,000      -> SERVER_EPIC          (full-screen cinematic + server-wide banner with Join button)
 */
export type GiftAnimationTier5 =
  | 'SMALL_FLOAT'
  | 'MEDIUM_CENTER'
  | 'LARGE_PARTICLES'
  | 'FULLSCREEN_CINEMATIC'
  | 'SERVER_EPIC';

export function resolveGiftAnimationTier5(totalCoins: number): GiftAnimationTier5 {
  const safe = Math.max(0, Math.floor(Number(totalCoins) || 0));
  if (safe >= 50_000) return 'SERVER_EPIC';
  if (safe >= 10_000) return 'FULLSCREEN_CINEMATIC';
  if (safe >= 1_000) return 'LARGE_PARTICLES';
  if (safe >= 100) return 'MEDIUM_CENTER';
  return 'SMALL_FLOAT';
}

export function resolveGiftRingTier(price: number, vipLevel = 0): GiftRingTier {
  if (price >= 9_999 || vipLevel >= 12) return 'Legendary';
  if (price >= 1_000 || vipLevel >= 8) return 'Epic';
  if (price >= 100 || vipLevel >= 3) return 'Rare';
  return 'Basic';
}

export function resolveGiftRarity(price: number, minVipLevel = 0): GiftRarity {
  if (price >= 29_999 || minVipLevel >= 15) return 'MYTHIC';
  if (price >= 9_999 || minVipLevel >= 12) return 'LEGENDARY';
  if (price >= 1_000 || minVipLevel >= 8) return 'EPIC';
  if (price >= 100 || minVipLevel >= 3) return 'RARE';
  return 'COMMON';
}

export const GIFT_RING_TIER_STYLES: Record<
  GiftRingTier,
  {
    label: GiftRingTier;
    ringClass: string;
    selectedRingClass: string;
    accentColor: string;
    shimmer: boolean;
  }
> = {
  Basic: {
    label: 'Basic',
    ringClass: 'ring-1 ring-[#D4D8E2]',
    selectedRingClass: 'ring-2 ring-[#FF4D8D] shadow-[0_6px_18px_rgba(255,77,141,0.22)]',
    accentColor: '#94A3B8',
    shimmer: false,
  },
  Rare: {
    label: 'Rare',
    ringClass: 'ring-[1.5px] ring-[#3B82F6]/65',
    selectedRingClass: 'ring-2 ring-[#2563EB] shadow-[0_6px_20px_rgba(59,130,246,0.28)]',
    accentColor: '#3B82F6',
    shimmer: false,
  },
  Epic: {
    label: 'Epic',
    ringClass: 'ring-[1.5px] ring-[#9333EA]/70',
    selectedRingClass: 'ring-2 ring-[#7C3AED] shadow-[0_6px_22px_rgba(147,51,234,0.3)]',
    accentColor: '#9333EA',
    shimmer: false,
  },
  Legendary: {
    label: 'Legendary',
    ringClass: 'ring-2 ring-[#F59E0B]/85 rivo-gift-legendary-ring',
    selectedRingClass: 'ring-2 ring-[#D97706] shadow-[0_8px_24px_rgba(245,158,11,0.38)] rivo-gift-legendary-ring',
    accentColor: '#F59E0B',
    shimmer: true,
  },
};

export const GIFT_RARITY_STYLES: Record<
  GiftRarity,
  {
    label: string;
    border: string;
    bg: string;
    glow: string;
    badgeBg: string;
    badgeText: string;
  }
> = {
  COMMON: {
    label: 'Basic',
    border: 'border-slate-300',
    bg: 'bg-[#F4F5F8]',
    glow: 'shadow-sm',
    badgeBg: 'bg-slate-200',
    badgeText: 'text-slate-700',
  },
  RARE: {
    label: 'Rare',
    border: 'border-blue-400',
    bg: 'bg-[#F4F5F8]',
    glow: 'shadow-[0_4px_14px_rgba(59,130,246,0.18)]',
    badgeBg: 'bg-blue-100',
    badgeText: 'text-blue-700',
  },
  EPIC: {
    label: 'Epic',
    border: 'border-purple-400',
    bg: 'bg-[#F4F5F8]',
    glow: 'shadow-[0_4px_16px_rgba(147,51,234,0.2)]',
    badgeBg: 'bg-purple-100',
    badgeText: 'text-purple-700',
  },
  LEGENDARY: {
    label: 'Legendary',
    border: 'border-amber-400',
    bg: 'bg-[#F4F5F8]',
    glow: 'shadow-[0_6px_20px_rgba(245,158,11,0.28)]',
    badgeBg: 'bg-amber-100',
    badgeText: 'text-amber-800',
  },
  MYTHIC: {
    label: 'Legendary',
    border: 'border-amber-500',
    bg: 'bg-[#F4F5F8]',
    glow: 'shadow-[0_6px_22px_rgba(245,158,11,0.34)]',
    badgeBg: 'bg-amber-100',
    badgeText: 'text-amber-800',
  },
};

export interface MasterGiftSpec {
  id: string;
  slug: string;
  sortOrder: number;
  name: string;
  price: number;
  tier: GiftRingTier;
  vipLevel: number;
  file: string;
  motion: GiftMotionKey;
  sound: GiftSoundKey;
  // Compatibility & store economy fields
  charmValue: number;
  storeCategory: 'Gift' | 'Tags' | 'Market' | 'VIP';
  category: 'Classic' | 'Luxury' | 'Cosmic' | 'Royal';
  rarity: GiftRarity;
  minVipLevel: number;
  iconKey: string;
  accentColor: string;
  animationEffectKey: string;
  imageUrl: string;
  description: string;
  relationshipTagId?: string | null;
  triggersServerBanner?: boolean;
}

export const OFFICIAL_STANDARD_10_GIFTS: MasterGiftSpec[] = [
  {
    id: 'gift_rose',
    slug: 'rose',
    sortOrder: 1,
    name: 'Rose',
    price: 10,
    tier: 'Basic',
    vipLevel: 0,
    file: '/assets/gifts/rose.webp',
    motion: 'rose',
    sound: 'chime',
    charmValue: 10,
    storeCategory: 'Gift',
    category: 'Classic',
    rarity: 'COMMON',
    minVipLevel: 0,
    iconKey: 'rose',
    accentColor: '#FB7185',
    animationEffectKey: 'rose',
    imageUrl: GIFT_ASSET_MAP.gift_rose,
    description: 'Velvet crimson rose with drifting petals.',
  },
  {
    id: 'gift_heart_balloons',
    slug: 'heart_balloons',
    sortOrder: 2,
    name: 'Heart Balloons',
    price: 50,
    tier: 'Basic',
    vipLevel: 0,
    file: '/assets/gifts/heart_balloons.webp',
    motion: 'heart_balloons',
    sound: 'chime',
    charmValue: 50,
    storeCategory: 'Gift',
    category: 'Classic',
    rarity: 'COMMON',
    minVipLevel: 0,
    iconKey: 'heart_balloons',
    accentColor: '#F472B6',
    animationEffectKey: 'heart_balloons',
    imageUrl: GIFT_ASSET_MAP.gift_heart_balloons,
    description: 'Floating glossy ruby & rose-gold heart balloons.',
  },
  {
    id: 'gift_crystal_teddy',
    slug: 'crystal_teddy',
    sortOrder: 3,
    name: 'Crystal Teddy',
    price: 199,
    tier: 'Rare',
    vipLevel: 0,
    file: '/assets/gifts/crystal_teddy.webp',
    motion: 'crystal_teddy',
    sound: 'shimmer',
    charmValue: 199,
    storeCategory: 'Gift',
    category: 'Classic',
    rarity: 'RARE',
    minVipLevel: 0,
    iconKey: 'crystal_teddy',
    accentColor: '#C084FC',
    animationEffectKey: 'crystal_teddy',
    imageUrl: GIFT_ASSET_MAP.gift_crystal_teddy,
    description: 'Faceted crystal teddy holding a radiant pink heart.',
  },
  {
    id: 'gift_golden_music_box',
    slug: 'music_box',
    sortOrder: 4,
    name: 'Music Box',
    price: 499,
    tier: 'Rare',
    vipLevel: 0,
    file: '/assets/gifts/music_box.webp',
    motion: 'music_box',
    sound: 'music_box',
    charmValue: 499,
    storeCategory: 'Gift',
    category: 'Luxury',
    rarity: 'RARE',
    minVipLevel: 0,
    iconKey: 'music_box',
    accentColor: '#F5C451',
    animationEffectKey: 'music_box',
    imageUrl: GIFT_ASSET_MAP.gift_golden_music_box,
    description: 'Ornate golden music box radiating floating celesta notes.',
  },
  {
    id: 'gift_blue_phoenix',
    slug: 'blue_phoenix',
    sortOrder: 5,
    name: 'Blue Phoenix',
    price: 1999,
    tier: 'Epic',
    vipLevel: 0,
    file: '/assets/gifts/blue_phoenix.webp',
    motion: 'blue_phoenix',
    sound: 'shimmer',
    charmValue: 1999,
    storeCategory: 'Gift',
    category: 'Cosmic',
    rarity: 'EPIC',
    minVipLevel: 0,
    iconKey: 'blue_phoenix',
    accentColor: '#38B6FF',
    animationEffectKey: 'blue_phoenix',
    imageUrl: GIFT_ASSET_MAP.gift_blue_phoenix,
    description: 'Sapphire plasma phoenix swooping across with icy flame trails.',
  },
  {
    id: 'gift_neon_sports_car',
    slug: 'neon_car',
    sortOrder: 6,
    name: 'Neon Car',
    price: 4999,
    tier: 'Epic',
    vipLevel: 0,
    file: '/assets/gifts/neon_car.webp',
    motion: 'neon_car',
    sound: 'turbo',
    charmValue: 4999,
    storeCategory: 'Gift',
    category: 'Luxury',
    rarity: 'EPIC',
    minVipLevel: 0,
    iconKey: 'neon_car',
    accentColor: '#06B6D4',
    animationEffectKey: 'neon_car',
    imageUrl: GIFT_ASSET_MAP.gift_neon_sports_car,
    description: 'Cyber-neon hypercar speeding across with glowing streaks.',
  },
  {
    id: 'gift_golden_dragon',
    slug: 'golden_dragon',
    sortOrder: 7,
    name: 'Golden Dragon',
    price: 9999,
    tier: 'Legendary',
    vipLevel: 0,
    file: '/assets/gifts/golden_dragon.webp',
    motion: 'golden_dragon',
    sound: 'shimmer',
    charmValue: 9999,
    storeCategory: 'Gift',
    category: 'Royal',
    rarity: 'LEGENDARY',
    minVipLevel: 0,
    iconKey: 'golden_dragon',
    accentColor: '#F59E0B',
    animationEffectKey: 'golden_dragon',
    imageUrl: GIFT_ASSET_MAP.gift_golden_dragon,
    description: 'Imperial golden dragon coiling in an S-curve with golden sparks.',
  },
  {
    id: 'gift_crystal_sky_castle',
    slug: 'crystal_castle',
    sortOrder: 8,
    name: 'Crystal Castle',
    price: 19999,
    tier: 'Legendary',
    vipLevel: 0,
    file: '/assets/gifts/crystal_castle.webp',
    motion: 'crystal_castle',
    sound: 'epic_boom',
    charmValue: 19999,
    storeCategory: 'Gift',
    category: 'Royal',
    rarity: 'LEGENDARY',
    minVipLevel: 0,
    iconKey: 'crystal_castle',
    accentColor: '#60A5FA',
    animationEffectKey: 'crystal_castle',
    imageUrl: GIFT_ASSET_MAP.gift_crystal_sky_castle,
    description: 'Floating crystal citadel rising from clouds beneath a rainbow arc.',
  },
  {
    id: 'gift_galaxy_crown',
    slug: 'galaxy_crown',
    sortOrder: 9,
    name: 'Galaxy Crown',
    price: 29999,
    tier: 'Legendary',
    vipLevel: 0,
    file: '/assets/gifts/galaxy_crown.webp',
    motion: 'galaxy_crown',
    sound: 'epic_boom',
    charmValue: 29999,
    storeCategory: 'Gift',
    category: 'Cosmic',
    rarity: 'MYTHIC',
    minVipLevel: 0,
    iconKey: 'galaxy_crown',
    accentColor: '#C084FC',
    animationEffectKey: 'galaxy_crown',
    imageUrl: GIFT_ASSET_MAP.gift_galaxy_crown,
    description: 'Cosmic nebula crown descending with galaxy swirl and fireworks.',
  },
  {
    id: 'gift_celestial_throne',
    slug: 'celestial_throne',
    sortOrder: 10,
    name: 'Celestial Throne',
    price: 59999,
    tier: 'Legendary',
    vipLevel: 0,
    file: '/assets/gifts/celestial_throne.webp',
    motion: 'celestial_throne',
    sound: 'royal_finale',
    charmValue: 59999,
    storeCategory: 'Gift',
    category: 'Royal',
    rarity: 'MYTHIC',
    minVipLevel: 0,
    iconKey: 'celestial_throne',
    accentColor: '#F5C451',
    animationEffectKey: 'celestial_throne',
    imageUrl: GIFT_ASSET_MAP.gift_celestial_throne,
    description: 'Sovereign winged golden throne with gold rain and server-wide broadcast.',
    triggersServerBanner: true,
  },
];

export const OFFICIAL_VIP_10_GIFTS: MasterGiftSpec[] = [
  {
    id: 'gift_vip_silver_moon_lantern',
    slug: 'silver_moon_lantern',
    sortOrder: 11,
    name: 'Silver Moon Lantern',
    price: 399,
    tier: 'Rare',
    vipLevel: 3,
    file: '/assets/gifts/silver_moon_lantern.webp',
    motion: 'silver_moon_lantern',
    sound: 'shimmer',
    charmValue: 399,
    storeCategory: 'VIP',
    category: 'Luxury',
    rarity: 'RARE',
    minVipLevel: 3,
    iconKey: 'silver_moon_lantern',
    accentColor: '#93C5FD',
    animationEffectKey: 'silver_moon_lantern',
    imageUrl: GIFT_ASSET_MAP.gift_vip_silver_moon_lantern,
    description: 'Luminous silver-crescent lantern unlocked at VIP 3.',
  },
  {
    id: 'gift_vip_sapphire_star_bouquet',
    slug: 'sapphire_bouquet',
    sortOrder: 12,
    name: 'Sapphire Bouquet',
    price: 599,
    tier: 'Rare',
    vipLevel: 3,
    file: '/assets/gifts/sapphire_bouquet.webp',
    motion: 'sapphire_bouquet',
    sound: 'shimmer',
    charmValue: 599,
    storeCategory: 'VIP',
    category: 'Luxury',
    rarity: 'RARE',
    minVipLevel: 3,
    iconKey: 'sapphire_bouquet',
    accentColor: '#38BDF8',
    animationEffectKey: 'sapphire_bouquet',
    imageUrl: GIFT_ASSET_MAP.gift_vip_sapphire_star_bouquet,
    description: 'Crystalline blue-star floral bouquet unlocked at VIP 3.',
  },
  {
    id: 'gift_vip_jade_swan',
    slug: 'jade_swan',
    sortOrder: 13,
    name: 'Jade Swan',
    price: 999,
    tier: 'Rare',
    vipLevel: 5,
    file: '/assets/gifts/jade_swan.webp',
    motion: 'jade_swan',
    sound: 'shimmer',
    charmValue: 999,
    storeCategory: 'VIP',
    category: 'Luxury',
    rarity: 'RARE',
    minVipLevel: 5,
    iconKey: 'jade_swan',
    accentColor: '#10B981',
    animationEffectKey: 'jade_swan',
    imageUrl: GIFT_ASSET_MAP.gift_vip_jade_swan,
    description: 'Sculpted emerald-jade swan gliding on ripples unlocked at VIP 5.',
  },
  {
    id: 'gift_vip_teal_lotus_fountain',
    slug: 'teal_lotus_fountain',
    sortOrder: 14,
    name: 'Teal Lotus Fountain',
    price: 1299,
    tier: 'Epic',
    vipLevel: 5,
    file: '/assets/gifts/teal_lotus_fountain.webp',
    motion: 'teal_lotus_fountain',
    sound: 'shimmer',
    charmValue: 1299,
    storeCategory: 'VIP',
    category: 'Luxury',
    rarity: 'EPIC',
    minVipLevel: 5,
    iconKey: 'teal_lotus_fountain',
    accentColor: '#14B8A6',
    animationEffectKey: 'teal_lotus_fountain',
    imageUrl: GIFT_ASSET_MAP.gift_vip_teal_lotus_fountain,
    description: 'Glowing teal lotus sanctuary fountain unlocked at VIP 5.',
  },
  {
    id: 'gift_vip_amethyst_unicorn',
    slug: 'amethyst_unicorn',
    sortOrder: 15,
    name: 'Amethyst Unicorn',
    price: 2999,
    tier: 'Epic',
    vipLevel: 8,
    file: '/assets/gifts/amethyst_unicorn.webp',
    motion: 'amethyst_unicorn',
    sound: 'shimmer',
    charmValue: 2999,
    storeCategory: 'VIP',
    category: 'Cosmic',
    rarity: 'EPIC',
    minVipLevel: 8,
    iconKey: 'amethyst_unicorn',
    accentColor: '#A855F7',
    animationEffectKey: 'amethyst_unicorn',
    imageUrl: GIFT_ASSET_MAP.gift_vip_amethyst_unicorn,
    description: 'Violet crystal unicorn galloping with starlight trails unlocked at VIP 8.',
  },
  {
    id: 'gift_vip_royal_carriage',
    slug: 'royal_carriage',
    sortOrder: 16,
    name: 'Royal Carriage',
    price: 3999,
    tier: 'Epic',
    vipLevel: 8,
    file: '/assets/gifts/royal_carriage.webp',
    motion: 'royal_carriage',
    sound: 'shimmer',
    charmValue: 3999,
    storeCategory: 'VIP',
    category: 'Royal',
    rarity: 'EPIC',
    minVipLevel: 8,
    iconKey: 'royal_carriage',
    accentColor: '#F5C451',
    animationEffectKey: 'royal_carriage',
    imageUrl: GIFT_ASSET_MAP.gift_vip_royal_carriage,
    description: 'Gilded royal carriage rolling across with golden dust unlocked at VIP 8.',
  },
  {
    id: 'gift_vip_crimson_fire_lion',
    slug: 'crimson_fire_lion',
    sortOrder: 17,
    name: 'Crimson Fire Lion',
    price: 9999,
    tier: 'Legendary',
    vipLevel: 12,
    file: '/assets/gifts/crimson_fire_lion.webp',
    motion: 'crimson_fire_lion',
    sound: 'epic_boom',
    charmValue: 9999,
    storeCategory: 'VIP',
    category: 'Royal',
    rarity: 'LEGENDARY',
    minVipLevel: 12,
    iconKey: 'crimson_fire_lion',
    accentColor: '#EF4444',
    animationEffectKey: 'crimson_fire_lion',
    imageUrl: GIFT_ASSET_MAP.gift_vip_crimson_fire_lion,
    description: 'Blazing ruby-maned lion leaping forward with fire burst unlocked at VIP 12.',
  },
  {
    id: 'gift_vip_ruby_diamond_jet',
    slug: 'ruby_jet',
    sortOrder: 18,
    name: 'Ruby Jet',
    price: 14999,
    tier: 'Legendary',
    vipLevel: 12,
    file: '/assets/gifts/ruby_jet.webp',
    motion: 'ruby_jet',
    sound: 'turbo',
    charmValue: 14999,
    storeCategory: 'VIP',
    category: 'Royal',
    rarity: 'LEGENDARY',
    minVipLevel: 12,
    iconKey: 'ruby_jet',
    accentColor: '#F43F5E',
    animationEffectKey: 'ruby_jet',
    imageUrl: GIFT_ASSET_MAP.gift_vip_ruby_diamond_jet,
    description: 'Supersonic ruby private jet streaking across with flame trails unlocked at VIP 12.',
  },
  {
    id: 'gift_vip_celestial_pegasus',
    slug: 'celestial_pegasus',
    sortOrder: 19,
    name: 'Celestial Pegasus',
    price: 29999,
    tier: 'Legendary',
    vipLevel: 15,
    file: '/assets/gifts/celestial_pegasus.webp',
    motion: 'celestial_pegasus',
    sound: 'epic_boom',
    charmValue: 29999,
    storeCategory: 'VIP',
    category: 'Cosmic',
    rarity: 'MYTHIC',
    minVipLevel: 15,
    iconKey: 'celestial_pegasus',
    accentColor: '#E879F9',
    animationEffectKey: 'celestial_pegasus',
    imageUrl: GIFT_ASSET_MAP.gift_vip_celestial_pegasus,
    description: 'Rainbow-winged pegasus soaring in an arc with starlight trails — VIP 15 exclusive.',
  },
  {
    id: 'gift_vip_emperor_galaxy_palace',
    slug: 'emperor_palace',
    sortOrder: 20,
    name: 'Emperor Palace',
    price: 99999,
    tier: 'Legendary',
    vipLevel: 15,
    file: '/assets/gifts/emperor_palace.webp',
    motion: 'emperor_palace',
    sound: 'royal_finale',
    charmValue: 99999,
    storeCategory: 'VIP',
    category: 'Royal',
    rarity: 'MYTHIC',
    minVipLevel: 15,
    iconKey: 'emperor_palace',
    accentColor: '#F5C451',
    animationEffectKey: 'emperor_palace',
    imageUrl: GIFT_ASSET_MAP.gift_vip_emperor_galaxy_palace,
    description: 'Ultimate VIP 15 imperial galaxy palace — full-screen epic + server-wide banner.',
    triggersServerBanner: true,
  },
];

/**
 * The 20 Premium Gifts (10 Normal + 10 VIP), each with { id, name, price, tier, vipLevel, file, motion, sound }.
 */
export const PREMIUM_GIFTS_CATALOG: MasterGiftSpec[] = [
  ...OFFICIAL_STANDARD_10_GIFTS,
  ...OFFICIAL_VIP_10_GIFTS,
];

export const OFFICIAL_RELATIONSHIP_8_GIFTS: MasterGiftSpec[] = [
  {
    id: 'gift_rel_buddy',
    slug: 'buddy',
    sortOrder: 21,
    name: 'Buddy',
    price: 199,
    tier: 'Rare',
    vipLevel: 0,
    file: '',
    motion: 'heart_balloons',
    sound: 'shimmer',
    charmValue: 199,
    storeCategory: 'Tags',
    category: 'Classic',
    rarity: 'RARE',
    minVipLevel: 0,
    iconKey: 'buddy',
    accentColor: '#38BDF8',
    animationEffectKey: 'rel-buddy',
    imageUrl: '',
    description: 'Send a Buddy tag request to celebrate your day-one squad.',
    relationshipTagId: 'buddy',
  },
  {
    id: 'gift_rel_master',
    slug: 'master',
    sortOrder: 22,
    name: 'Master',
    price: 299,
    tier: 'Rare',
    vipLevel: 0,
    file: '',
    motion: 'music_box',
    sound: 'shimmer',
    charmValue: 299,
    storeCategory: 'Tags',
    category: 'Luxury',
    rarity: 'RARE',
    minVipLevel: 0,
    iconKey: 'master',
    accentColor: '#F97316',
    animationEffectKey: 'rel-master',
    imageUrl: '',
    description: 'Send a Master tag request honoring a respected mentor.',
    relationshipTagId: 'master',
  },
  {
    id: 'gift_rel_healer',
    slug: 'healer',
    sortOrder: 23,
    name: 'Healer',
    price: 199,
    tier: 'Rare',
    vipLevel: 0,
    file: '',
    motion: 'silver_moon_lantern',
    sound: 'shimmer',
    charmValue: 199,
    storeCategory: 'Tags',
    category: 'Classic',
    rarity: 'RARE',
    minVipLevel: 0,
    iconKey: 'healer',
    accentColor: '#10B981',
    animationEffectKey: 'rel-healer',
    imageUrl: '',
    description: 'Send a Healer tag request to your favorite calm voice.',
    relationshipTagId: 'healer',
  },
  {
    id: 'gift_rel_friend',
    slug: 'friend',
    sortOrder: 24,
    name: 'Friend',
    price: 99,
    tier: 'Basic',
    vipLevel: 0,
    file: '',
    motion: 'rose',
    sound: 'chime',
    charmValue: 99,
    storeCategory: 'Tags',
    category: 'Classic',
    rarity: 'COMMON',
    minVipLevel: 0,
    iconKey: 'friend',
    accentColor: '#F59E0B',
    animationEffectKey: 'rel-friend',
    imageUrl: '',
    description: 'Send a Friend tag request to toast great company.',
    relationshipTagId: 'friend',
  },
  {
    id: 'gift_rel_bro',
    slug: 'bro',
    sortOrder: 25,
    name: 'Bro',
    price: 499,
    tier: 'Rare',
    vipLevel: 0,
    file: '',
    motion: 'sapphire_bouquet',
    sound: 'shimmer',
    charmValue: 499,
    storeCategory: 'Tags',
    category: 'Luxury',
    rarity: 'RARE',
    minVipLevel: 0,
    iconKey: 'bro',
    accentColor: '#0EA5E9',
    animationEffectKey: 'rel-bro',
    imageUrl: '',
    description: 'Send a Bro tag request honoring lifelong brotherhood.',
    relationshipTagId: 'bro',
  },
  {
    id: 'gift_rel_bestie',
    slug: 'bestie',
    sortOrder: 26,
    name: 'Bestie',
    price: 299,
    tier: 'Rare',
    vipLevel: 0,
    file: '',
    motion: 'crystal_teddy',
    sound: 'shimmer',
    charmValue: 299,
    storeCategory: 'Tags',
    category: 'Classic',
    rarity: 'RARE',
    minVipLevel: 0,
    iconKey: 'bestie',
    accentColor: '#EC4899',
    animationEffectKey: 'rel-bestie',
    imageUrl: '',
    description: 'Send a Bestie tag request to your unstoppable bestie.',
    relationshipTagId: 'bestie',
  },
  {
    id: 'gift_rel_siblings',
    slug: 'siblings',
    sortOrder: 27,
    name: 'Sis',
    price: 199,
    tier: 'Rare',
    vipLevel: 0,
    file: '',
    motion: 'heart_balloons',
    sound: 'shimmer',
    charmValue: 199,
    storeCategory: 'Tags',
    category: 'Classic',
    rarity: 'RARE',
    minVipLevel: 0,
    iconKey: 'siblings',
    accentColor: '#22C55E',
    animationEffectKey: 'rel-siblings',
    imageUrl: '',
    description: 'Send a Sis tag request for your lucky sibling bond.',
    relationshipTagId: 'siblings',
  },
  {
    id: 'gift_rel_confident',
    slug: 'confident',
    sortOrder: 28,
    name: 'Confident',
    price: 299,
    tier: 'Rare',
    vipLevel: 0,
    file: '',
    motion: 'silver_moon_lantern',
    sound: 'shimmer',
    charmValue: 299,
    storeCategory: 'Tags',
    category: 'Luxury',
    rarity: 'RARE',
    minVipLevel: 0,
    iconKey: 'confident',
    accentColor: '#8B5CF6',
    animationEffectKey: 'rel-confident',
    imageUrl: '',
    description: 'Send a Confident tag request to your closest confidant.',
    relationshipTagId: 'confident',
  },
];

export const OFFICIAL_28_GIFTS: MasterGiftSpec[] = [
  ...OFFICIAL_STANDARD_10_GIFTS,
  ...OFFICIAL_VIP_10_GIFTS,
  ...OFFICIAL_RELATIONSHIP_8_GIFTS,
];

const SPEC_BY_KEY = new Map<string, MasterGiftSpec>();
for (const spec of OFFICIAL_28_GIFTS) {
  SPEC_BY_KEY.set(spec.id.toLowerCase(), spec);
  SPEC_BY_KEY.set(spec.slug.toLowerCase(), spec);
  SPEC_BY_KEY.set(spec.iconKey.toLowerCase(), spec);
  SPEC_BY_KEY.set(spec.name.toLowerCase(), spec);
}

/**
 * Resolves any gift item (by id, slug, iconKey, or name) to its unified MasterGiftSpec.
 */
export function resolveGiftCatalogSpec(gift?: {
  id?: string | null;
  iconKey?: string | null;
  animationEffectKey?: string | null;
  name?: string | null;
} | null): MasterGiftSpec | null {
  if (!gift) return null;
  const candidates = [gift.id, gift.iconKey, gift.animationEffectKey, gift.name];
  for (const raw of candidates) {
    if (!raw) continue;
    const key = raw.trim().toLowerCase();
    const direct = SPEC_BY_KEY.get(key) || SPEC_BY_KEY.get(key.replace(/[-\s]+/g, '_'));
    if (direct) return direct;
  }
  const blob = `${gift.id || ''} ${gift.iconKey || ''} ${gift.name || ''}`.toLowerCase();
  if (blob.includes('emperor') || blob.includes('palace')) return SPEC_BY_KEY.get('emperor_palace') || null;
  if (blob.includes('pegasus')) return SPEC_BY_KEY.get('celestial_pegasus') || null;
  if (blob.includes('jet')) return SPEC_BY_KEY.get('ruby_jet') || null;
  if (blob.includes('lion')) return SPEC_BY_KEY.get('crimson_fire_lion') || null;
  if (blob.includes('carriage')) return SPEC_BY_KEY.get('royal_carriage') || null;
  if (blob.includes('unicorn')) return SPEC_BY_KEY.get('amethyst_unicorn') || null;
  if (blob.includes('fountain') || blob.includes('lotus')) return SPEC_BY_KEY.get('teal_lotus_fountain') || null;
  if (blob.includes('swan')) return SPEC_BY_KEY.get('jade_swan') || null;
  if (blob.includes('bouquet') || blob.includes('sapphire')) return SPEC_BY_KEY.get('sapphire_bouquet') || null;
  if (blob.includes('lantern') || blob.includes('moon')) return SPEC_BY_KEY.get('silver_moon_lantern') || null;
  if (blob.includes('throne')) return SPEC_BY_KEY.get('celestial_throne') || null;
  if (blob.includes('crown') || blob.includes('galaxy')) return SPEC_BY_KEY.get('galaxy_crown') || null;
  if (blob.includes('castle')) return SPEC_BY_KEY.get('crystal_castle') || null;
  if (blob.includes('dragon')) return SPEC_BY_KEY.get('golden_dragon') || null;
  if (blob.includes('car') || blob.includes('bike')) return SPEC_BY_KEY.get('neon_car') || null;
  if (blob.includes('phoenix')) return SPEC_BY_KEY.get('blue_phoenix') || null;
  if (blob.includes('music')) return SPEC_BY_KEY.get('music_box') || null;
  if (blob.includes('teddy')) return SPEC_BY_KEY.get('crystal_teddy') || null;
  if (blob.includes('balloon')) return SPEC_BY_KEY.get('heart_balloons') || null;
  if (blob.includes('rose')) return SPEC_BY_KEY.get('rose') || null;
  return null;
}

export const ALL_PREMIUM_GIFT_FILES: string[] = PREMIUM_GIFTS_CATALOG.map((g) => g.file);

/**
 * Optional per-gift charm overrides (giftId -> charm per 1 unit).
 */
export const GIFT_CHARM_OVERRIDES: Record<string, number> = {};

/**
 * Optional per-gift receiver RIVO Coin overrides (giftId -> RIVO Coins per 1 unit).
 */
export const GIFT_COIN_REWARD_OVERRIDES: Record<string, number> = {};

export interface GiftPricingInput {
  id?: string;
  price: number;
  charmValue?: number | null;
  charmReward?: number | null;
  coinRewardValue?: number | null;
}

export interface GiftSendCalculation {
  quantity: number;
  unitPrice: number;
  unitCharm: number;
  unitCoinReward: number;
  totalCoins: number;
  totalCharm: number;
  totalCoinReward: number;
  minCoinReward: number;
  maxCoinReward: number;
}

/**
 * Resolves the charm value awarded to the receiver for 1 unit of a gift:
 * 10 charm per 50 coins -> floor(price * 0.2).
 */
export function resolveGiftUnitCharm(gift: GiftPricingInput): number {
  const safePrice = Math.max(0, Math.floor(Number(gift.price) || 0));

  if (gift.id && typeof GIFT_CHARM_OVERRIDES[gift.id] === 'number') {
    return Math.max(0, Math.floor(GIFT_CHARM_OVERRIDES[gift.id]));
  }

  return Math.max(0, Math.floor(safePrice * DEFAULT_GIFT_CHARM_MULTIPLIER + 1e-9));
}

/**
 * Resolves the exact deterministic receiver RIVO Coins reward for 1 unit of a gift:
 * 0 for gifts priced <= 50 coins, otherwise fixed 35% capped at 5,000 and strictly < price.
 */
export function resolveGiftUnitCoinReward(gift: GiftPricingInput): number {
  const safePrice = Math.max(0, Math.floor(Number(gift.price) || 0));
  if (safePrice <= 50) return 0;

  if (gift.id && typeof GIFT_COIN_REWARD_OVERRIDES[gift.id] === 'number') {
    return Math.min(
      Math.max(0, safePrice - 1),
      Math.max(0, Math.floor(GIFT_COIN_REWARD_OVERRIDES[gift.id]))
    );
  }

  return calculateGiftReturnBounds(safePrice, safePrice).maxCoins;
}

/**
 * Calculates exact total coins deducted from sender, exact receiver Charm (`floor(totalPrice * 0.2)`),
 * and receiver RIVO Coins return range (0 for <= 50 coin gifts, strictly < gift price & <= 5,000 for > 50).
 */
export function calculateGiftSendTotals(
  gift: GiftPricingInput,
  rawQuantity: number
): GiftSendCalculation {
  const quantity = Math.max(1, Math.min(999, Math.floor(Number(rawQuantity) || 1)));
  const unitPrice = Math.max(0, Math.floor(Number(gift.price) || 0));
  const totalCoins = unitPrice * quantity;
  const bounds = calculateGiftReturnBounds(totalCoins, unitPrice);
  const unitCharm = resolveGiftUnitCharm(gift);
  const unitCoinReward = resolveGiftUnitCoinReward(gift);
  const totalCharm =
    gift.id && typeof GIFT_CHARM_OVERRIDES[gift.id] === 'number'
      ? unitCharm * quantity
      : bounds.charm;
  return {
    quantity,
    unitPrice,
    unitCharm,
    unitCoinReward,
    totalCoins,
    totalCharm,
    totalCoinReward: bounds.maxCoins,
    minCoinReward: bounds.minCoins,
    maxCoinReward: bounds.maxCoins,
  };
}
