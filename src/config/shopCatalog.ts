/**
 * RIVO Shop Catalog — Single Source of Truth
 *
 * Covers:
 * 1) 10 Coded Banner Entrance Effects (3, 7, 15 days; base 800–3,000 coins)
 * 2) 6 Full-Screen Entrance Animations (3, 7, 15 days; base 3,000–8,000 coins)
 * 3) 20 Voice Room Wallpapers (3 days only; deterministic seeded random price 1,000–5,000 coins)
 */

export type EntranceDurationDays = 3 | 7 | 15;
export const ENTRANCE_DURATIONS: readonly EntranceDurationDays[] = [3, 7, 15] as const;

export const WALLPAPER_DURATION_DAYS = 3 as const;

/** Maximum 1 full-screen entrance per voice room every 10 seconds (rest downgrade to normal banner) */
export const FULL_SCREEN_ENTRANCE_COOLDOWN_MS = 10_000;

export type EntranceVisualStyle =
  | 'neon_streak'
  | 'golden_rush'
  | 'rose_petal_rain'
  | 'frost_burst'
  | 'thunder_strike'
  | 'galaxy_warp'
  | 'sakura_wind'
  | 'fire_trail'
  | 'aurora_wave'
  | 'royal_sparkle'
  | 'dragon_flight'
  | 'neon_drive'
  | 'phoenix_rise'
  | 'royal_throne'
  | 'galaxy_crown'
  | 'pegasus_flight';

export interface ShopEntrancePriceMap {
  3: number;
  7: number;
  15: number;
}

export interface ShopEntranceItemConfig {
  id: string;
  name: string;
  kind: 'BANNER' | 'FULL_SCREEN';
  style: EntranceVisualStyle;
  tagline: string;
  /** Primary & accent colors for preview cards, beams, and canvas particles */
  colors: [string, string, string];
  /** Duration of the entrance playback animation in milliseconds */
  animationDurationMs: number;
  /** Gift asset path under /assets/gifts/*.webp for full-screen entrances (null for pure coded banners) */
  artworkUrl: string | null;
  /** Editable RIVO Coin prices for 3, 7, and 15 day durations */
  price: ShopEntrancePriceMap;
  /** Badge short text shown in entrance banner */
  badgeLabel: string;
}

export interface ShopWallpaperConfig {
  id: string;
  name: string;
  subtitle: string;
  image: string;
  accentHex: string;
  /** Fixed price assigned once via seeded PRNG (1,000–5,000 coins), 3 days only */
  priceCoins: number;
  durationDays: 3;
}

function makeEntrancePrices(base3Days: number): ShopEntrancePriceMap {
  return {
    3: base3Days,
    7: Math.round((base3Days * 2.1) / 50) * 50,
    15: Math.round((base3Days * 4.0) / 50) * 50,
  };
}

/**
 * 10 Distinct Coded Banner Entrance Effects (800 – 3,000 coins for 3 days)
 */
export const SHOP_BANNER_ENTRANCES: readonly ShopEntranceItemConfig[] = [
  {
    id: 'ent_banner_neon_streak',
    name: 'Neon Streak',
    kind: 'BANNER',
    style: 'neon_streak',
    tagline: 'Electric cyan & magenta hyper-laser streak across the stage',
    colors: ['#06B6D4', '#EC4899', '#A5F3FC'],
    animationDurationMs: 3200,
    artworkUrl: null,
    price: makeEntrancePrices(800),
    badgeLabel: 'NEON',
  },
  {
    id: 'ent_banner_golden_rush',
    name: 'Golden Rush',
    kind: 'BANNER',
    style: 'golden_rush',
    tagline: 'Molten bullion ribbon bursting with gleaming gold dust',
    colors: ['#F5C451', '#F59E0B', '#FEF3C7'],
    animationDurationMs: 3300,
    artworkUrl: null,
    price: makeEntrancePrices(1200),
    badgeLabel: 'GOLD',
  },
  {
    id: 'ent_banner_rose_petal_rain',
    name: 'Rose Petal Rain',
    kind: 'BANNER',
    style: 'rose_petal_rain',
    tagline: 'Velvet crimson rose petals drifting in a romantic breeze',
    colors: ['#F43F5E', '#FB7185', '#FFE4E6'],
    animationDurationMs: 3400,
    artworkUrl: null,
    price: makeEntrancePrices(1400),
    badgeLabel: 'ROSE',
  },
  {
    id: 'ent_banner_frost_burst',
    name: 'Frost Burst',
    kind: 'BANNER',
    style: 'frost_burst',
    tagline: 'Crystalline glacial shockwave with shimmering ice shards',
    colors: ['#38BDF8', '#7DD3FC', '#E0F2FE'],
    animationDurationMs: 3300,
    artworkUrl: null,
    price: makeEntrancePrices(1600),
    badgeLabel: 'FROST',
  },
  {
    id: 'ent_banner_thunder_strike',
    name: 'Thunder Strike',
    kind: 'BANNER',
    style: 'thunder_strike',
    tagline: 'High-voltage storm banner with crackling lightning arcs',
    colors: ['#60A5FA', '#FACC15', '#DBEAFE'],
    animationDurationMs: 3400,
    artworkUrl: null,
    price: makeEntrancePrices(1900),
    badgeLabel: 'STORM',
  },
  {
    id: 'ent_banner_galaxy_warp',
    name: 'Galaxy Warp',
    kind: 'BANNER',
    style: 'galaxy_warp',
    tagline: 'Deep cosmic starlight tunnel with indigo nebula rings',
    colors: ['#8B5CF6', '#38BDF8', '#E9D5FF'],
    animationDurationMs: 3500,
    artworkUrl: null,
    price: makeEntrancePrices(2200),
    badgeLabel: 'GALAXY',
  },
  {
    id: 'ent_banner_sakura_wind',
    name: 'Sakura Wind',
    kind: 'BANNER',
    style: 'sakura_wind',
    tagline: 'Swirling spring cherry blossoms over soft ivory silk',
    colors: ['#F472B6', '#FBCFE8', '#FFF1F2'],
    animationDurationMs: 3400,
    artworkUrl: null,
    price: makeEntrancePrices(1500),
    badgeLabel: 'SAKURA',
  },
  {
    id: 'ent_banner_fire_trail',
    name: 'Fire Trail',
    kind: 'BANNER',
    style: 'fire_trail',
    tagline: 'Blazing solar flare trail with rising cinder sparks',
    colors: ['#EF4444', '#F97316', '#FDE047'],
    animationDurationMs: 3500,
    artworkUrl: null,
    price: makeEntrancePrices(2500),
    badgeLabel: 'BLAZE',
  },
  {
    id: 'ent_banner_aurora_wave',
    name: 'Aurora Wave',
    kind: 'BANNER',
    style: 'aurora_wave',
    tagline: 'Flowing northern-lights curtain in emerald and violet',
    colors: ['#10B981', '#22D3EE', '#A855F7'],
    animationDurationMs: 3500,
    artworkUrl: null,
    price: makeEntrancePrices(2700),
    badgeLabel: 'AURORA',
  },
  {
    id: 'ent_banner_royal_sparkle',
    name: 'Royal Sparkle',
    kind: 'BANNER',
    style: 'royal_sparkle',
    tagline: 'Imperial velvet and champagne diamond crest sparkle',
    colors: ['#FACC15', '#C084FC', '#FFFBEB'],
    animationDurationMs: 3600,
    artworkUrl: null,
    price: makeEntrancePrices(3000),
    badgeLabel: 'ROYAL',
  },
] as const;

/**
 * 6 Full-Screen Cinematic Entrance Animations (3,000 – 8,000 coins for 3 days)
 * Uses existing /assets/gifts/*.webp assets with code-drawn SVG fallback if missing.
 */
export const SHOP_FULLSCREEN_ENTRANCES: readonly ShopEntranceItemConfig[] = [
  {
    id: 'ent_full_neon_drive',
    name: 'Neon Drive',
    kind: 'FULL_SCREEN',
    style: 'neon_drive',
    tagline: 'Neon supercar drifts across the room with cyber light streaks',
    colors: ['#06B6D4', '#EC4899', '#38BDF8'],
    animationDurationMs: 3600,
    artworkUrl: '/assets/gifts/neon_car.webp',
    price: makeEntrancePrices(3000),
    badgeLabel: 'DRIVE',
  },
  {
    id: 'ent_full_pegasus_flight',
    name: 'Pegasus Flight',
    kind: 'FULL_SCREEN',
    style: 'pegasus_flight',
    tagline: 'Celestial winged pegasus glides across a starry silver arc',
    colors: ['#A5F3FC', '#C084FC', '#FFFBEB'],
    animationDurationMs: 3700,
    artworkUrl: '/assets/gifts/celestial_pegasus.webp',
    price: makeEntrancePrices(4200),
    badgeLabel: 'PEGASUS',
  },
  {
    id: 'ent_full_phoenix_rise',
    name: 'Phoenix Rise',
    kind: 'FULL_SCREEN',
    style: 'phoenix_rise',
    tagline: 'Radiant phoenix ascends in a storm of sapphire and gold feathers',
    colors: ['#38BDF8', '#F59E0B', '#FDE68A'],
    animationDurationMs: 3800,
    artworkUrl: '/assets/gifts/blue_phoenix.webp',
    price: makeEntrancePrices(5200),
    badgeLabel: 'PHOENIX',
  },
  {
    id: 'ent_full_galaxy_crown',
    name: 'Galaxy Crown',
    kind: 'FULL_SCREEN',
    style: 'galaxy_crown',
    tagline: 'Cosmic vortex unveils the sovereign nebula crown with starlight',
    colors: ['#A855F7', '#38BDF8', '#FACC15'],
    animationDurationMs: 3800,
    artworkUrl: '/assets/gifts/galaxy_crown.webp',
    price: makeEntrancePrices(6000),
    badgeLabel: 'CROWN',
  },
  {
    id: 'ent_full_royal_throne',
    name: 'Royal Throne',
    kind: 'FULL_SCREEN',
    style: 'royal_throne',
    tagline: 'Golden imperial throne descends through radiant cathedral light rays',
    colors: ['#F5C451', '#FDE68A', '#A855F7'],
    animationDurationMs: 3900,
    artworkUrl: '/assets/gifts/celestial_throne.webp',
    price: makeEntrancePrices(7000),
    badgeLabel: 'THRONE',
  },
  {
    id: 'ent_full_dragon_flight',
    name: 'Dragon Flight',
    kind: 'FULL_SCREEN',
    style: 'dragon_flight',
    tagline: 'Sovereign golden dragon sweeps across the room in blazing embers',
    colors: ['#F59E0B', '#EF4444', '#FEF08A'],
    animationDurationMs: 4000,
    artworkUrl: '/assets/gifts/golden_dragon.webp',
    price: makeEntrancePrices(8000),
    badgeLabel: 'DRAGON',
  },
] as const;

export const ALL_SHOP_ENTRANCES: readonly ShopEntranceItemConfig[] = [
  ...SHOP_BANNER_ENTRANCES,
  ...SHOP_FULLSCREEN_ENTRANCES,
] as const;

const ENTRANCE_BY_ID = new Map<string, ShopEntranceItemConfig>(
  ALL_SHOP_ENTRANCES.map((e) => [e.id, e])
);

export function getShopEntranceById(id?: string | null): ShopEntranceItemConfig | null {
  if (!id || id === 'none' || id === 'vip_default') return null;
  return ENTRANCE_BY_ID.get(id) || null;
}

/**
 * 20 Voice Room Wallpapers (Owner items, 3 days only).
 * Prices were generated once via deterministic seeded PRNG (seed: RIVO_WP_2026)
 * in the exact 1,000–5,000 RIVO Coins range (rounded to nearest 50) and stored
 * explicitly below so they never change.
 */
export const SHOP_ROOM_WALLPAPERS: readonly ShopWallpaperConfig[] = [
  { id: 'wallpaper_01', name: 'Golden Lion Throne Hall', subtitle: 'Gilded imperial lion beside crimson velvet chandelier hall', image: '/assets/wallpapers/wallpaper_01.webp', accentHex: '#F5C451', priceCoins: 3450, durationDays: 3 },
  { id: 'wallpaper_02', name: 'Celestial Clockwork Hall', subtitle: 'Grand brass astronomical dial & rotating armillary spheres', image: '/assets/wallpapers/wallpaper_02.webp', accentHex: '#FBBF24', priceCoins: 2800, durationDays: 3 },
  { id: 'wallpaper_03', name: 'Imperial Crimson Cathedral', subtitle: 'Gothic dark stone vault with royal red staircase banners', image: '/assets/wallpapers/wallpaper_03.webp', accentHex: '#EF4444', priceCoins: 2150, durationDays: 3 },
  { id: 'wallpaper_04', name: 'Midnight Astrolabe Balcony', subtitle: 'Starlit celestial observatory framed in golden brass', image: '/assets/wallpapers/wallpaper_04.webp', accentHex: '#60A5FA', priceCoins: 4200, durationDays: 3 },
  { id: 'wallpaper_05', name: 'Wisteria Moonlit Swing', subtitle: 'Lantern-lit garden arbor draped in violet blossoms', image: '/assets/wallpapers/wallpaper_05.webp', accentHex: '#C084FC', priceCoins: 4850, durationDays: 3 },
  { id: 'wallpaper_06', name: 'Ivory Grand Ballroom', subtitle: 'Sunlit marble twin staircases under a crystal chandelier', image: '/assets/wallpapers/wallpaper_06.webp', accentHex: '#FDE68A', priceCoins: 3600, durationDays: 3 },
  { id: 'wallpaper_07', name: 'Abyssal Ocean Cathedral', subtitle: 'Bioluminescent deep-sea colonnade beneath gliding rays', image: '/assets/wallpapers/wallpaper_07.webp', accentHex: '#22D3EE', priceCoins: 1750, durationDays: 3 },
  { id: 'wallpaper_08', name: 'Sakura Moon Pagoda', subtitle: 'Crimson bridge and cherry blossoms under a glowing moon', image: '/assets/wallpapers/wallpaper_08.webp', accentHex: '#F472B6', priceCoins: 1450, durationDays: 3 },
  { id: 'wallpaper_09', name: 'Magma Obsidian Throne', subtitle: 'Volcanic molten ember steps rising through dark basalt', image: '/assets/wallpapers/wallpaper_09.webp', accentHex: '#F97316', priceCoins: 2950, durationDays: 3 },
  { id: 'wallpaper_10', name: 'Glacial Crystal Citadel', subtitle: 'Translucent sapphire ice spires with mirrored frost floor', image: '/assets/wallpapers/wallpaper_10.webp', accentHex: '#38BDF8', priceCoins: 1900, durationDays: 3 },
  { id: 'wallpaper_11', name: 'Sunlit Emerald Temple', subtitle: 'Moss-draped forest ruins bathed in golden waterfall mist', image: '/assets/wallpapers/wallpaper_11.webp', accentHex: '#4ADE80', priceCoins: 3150, durationDays: 3 },
  { id: 'wallpaper_12', name: 'Onyx Gold Penthouse', subtitle: 'Sleek dark marble sky-lounge with twin gold halo rings', image: '/assets/wallpapers/wallpaper_12.webp', accentHex: '#D4AF37', priceCoins: 1200, durationDays: 3 },
  { id: 'wallpaper_13', name: 'Crimson Rose Conservatory', subtitle: 'Glass botanical palace overflowing with scarlet roses', image: '/assets/wallpapers/wallpaper_13.webp', accentHex: '#FB7185', priceCoins: 3900, durationDays: 3 },
  { id: 'wallpaper_14', name: 'Spiral Galaxy Terrace', subtitle: 'Cosmic vortex horizon above a gilded starlight colonnade', image: '/assets/wallpapers/wallpaper_14.webp', accentHex: '#A855F7', priceCoins: 4550, durationDays: 3 },
  { id: 'wallpaper_15', name: 'Fireside Royal Library', subtitle: 'Warm mahogany bookcases, glowing hearth & crimson velvet', image: '/assets/wallpapers/wallpaper_15.webp', accentHex: '#F59E0B', priceCoins: 2400, durationDays: 3 },
  { id: 'wallpaper_16', name: 'Sunset Coral Veranda', subtitle: 'Marble oceanfront terrace glowing in golden twilight', image: '/assets/wallpapers/wallpaper_16.webp', accentHex: '#FB923C', priceCoins: 4950, durationDays: 3 },
  { id: 'wallpaper_17', name: 'Solar Phoenix Sanctuary', subtitle: 'Radiant golden phoenix ascending inside sacred temple', image: '/assets/wallpapers/wallpaper_17.webp', accentHex: '#FBBF24', priceCoins: 2650, durationDays: 3 },
  { id: 'wallpaper_18', name: 'Silver Moonlit Terrace', subtitle: 'Starlit alabaster balcony framed by white roses & full moon', image: '/assets/wallpapers/wallpaper_18.webp', accentHex: '#93C5FD', priceCoins: 1650, durationDays: 3 },
  { id: 'wallpaper_19', name: 'Cyberpunk Neon Penthouse', subtitle: 'Ultraviolet panoramic lounge overlooking neon skyline', image: '/assets/wallpapers/wallpaper_19.webp', accentHex: '#E879F9', priceCoins: 3750, durationDays: 3 },
  { id: 'wallpaper_20', name: 'Golden Pharaoh Oasis', subtitle: 'Sun-drenched sandstone colonnade facing desert pyramids', image: '/assets/wallpapers/wallpaper_20.webp', accentHex: '#F59E0B', priceCoins: 4400, durationDays: 3 },
] as const;

const WALLPAPER_BY_ID = new Map<string, ShopWallpaperConfig>(
  SHOP_ROOM_WALLPAPERS.map((w) => [w.id, w])
);

export function getShopWallpaperById(id?: string | null): ShopWallpaperConfig | null {
  if (!id) return null;
  return WALLPAPER_BY_ID.get(id) || null;
}

/**
 * Formats remaining time for timed shop items ("2d 18h left", "5h 12m left", etc.)
 */
export function formatShopTimeLeft(expiresAt?: string | null, nowMs: number = Date.now()): string {
  if (expiresAt === null) return 'Permanent';
  if (!expiresAt) return 'Not owned';
  const expMs = new Date(expiresAt).getTime();
  if (!Number.isFinite(expMs)) return 'Not owned';
  const diffMs = expMs - nowMs;
  if (diffMs <= 0) return 'Expired';
  const days = Math.floor(diffMs / 86_400_000);
  const hours = Math.floor((diffMs % 86_400_000) / 3_600_000);
  const mins = Math.floor((diffMs % 3_600_000) / 60_000);
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${mins}m left`;
  return `${Math.max(1, mins)}m left`;
}
