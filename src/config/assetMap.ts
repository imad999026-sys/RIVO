/**
 * RIVO Central Asset Map
 *
 * Drop your custom 3D artwork into `/public/assets/...` using the exact paths below
 * (supports both `.webp` and `.png` automatically — `.webp` is tried first, then `.png`).
 * Until an image file exists at the path, RIVO renders a crisp bespoke 3D/SVG illustration
 * automatically with zero broken-image icons.
 */

export const GAME_HERO_ASSET_MAP: Record<string, string> = {
  space_traitor: '/assets/games/space_traitor_hero.webp',
};

export const GAME_ASSET_MAP: Record<string, string> = {
  space_traitor: '/assets/games/space_traitor.webp',
  ludo_royale: '/assets/games/ludo.webp',
  carrom_adda: '/assets/games/carrom.webp',
  pool_8ball: '/assets/games/pool.webp',
  chess_duel: '/assets/games/chess.webp',
  lucky_fishing: '/assets/games/fishing.webp',
  kart_smash: '/assets/games/kart.webp',
  quiz_battle: '/assets/games/quiz.webp',
};

export const GIFT_ASSET_MAP: Record<string, string> = {
  // 10 Standard Gifts (/assets/gifts/{name}.webp)
  gift_rose: '/assets/gifts/rose.webp',
  rose: '/assets/gifts/rose.webp',
  gift_heart_balloons: '/assets/gifts/heart_balloons.webp',
  heart_balloons: '/assets/gifts/heart_balloons.webp',
  gift_crystal_teddy: '/assets/gifts/crystal_teddy.webp',
  crystal_teddy: '/assets/gifts/crystal_teddy.webp',
  gift_golden_music_box: '/assets/gifts/music_box.webp',
  music_box: '/assets/gifts/music_box.webp',
  gift_blue_phoenix: '/assets/gifts/blue_phoenix.webp',
  blue_phoenix: '/assets/gifts/blue_phoenix.webp',
  gift_neon_sports_car: '/assets/gifts/neon_car.webp',
  neon_car: '/assets/gifts/neon_car.webp',
  gift_golden_dragon: '/assets/gifts/golden_dragon.webp',
  golden_dragon: '/assets/gifts/golden_dragon.webp',
  gift_crystal_sky_castle: '/assets/gifts/crystal_castle.webp',
  crystal_castle: '/assets/gifts/crystal_castle.webp',
  gift_galaxy_crown: '/assets/gifts/galaxy_crown.webp',
  galaxy_crown: '/assets/gifts/galaxy_crown.webp',
  gift_celestial_throne: '/assets/gifts/celestial_throne.webp',
  celestial_throne: '/assets/gifts/celestial_throne.webp',

  // 10 VIP Gifts (VIP 3, 5, 8, 12, 15) (/assets/gifts/{name}.webp)
  gift_vip_silver_moon_lantern: '/assets/gifts/silver_moon_lantern.webp',
  silver_moon_lantern: '/assets/gifts/silver_moon_lantern.webp',
  gift_vip_sapphire_star_bouquet: '/assets/gifts/sapphire_bouquet.webp',
  sapphire_bouquet: '/assets/gifts/sapphire_bouquet.webp',
  gift_vip_jade_swan: '/assets/gifts/jade_swan.webp',
  jade_swan: '/assets/gifts/jade_swan.webp',
  gift_vip_teal_lotus_fountain: '/assets/gifts/teal_lotus_fountain.webp',
  teal_lotus_fountain: '/assets/gifts/teal_lotus_fountain.webp',
  gift_vip_amethyst_unicorn: '/assets/gifts/amethyst_unicorn.webp',
  amethyst_unicorn: '/assets/gifts/amethyst_unicorn.webp',
  gift_vip_royal_carriage: '/assets/gifts/royal_carriage.webp',
  royal_carriage: '/assets/gifts/royal_carriage.webp',
  gift_vip_crimson_fire_lion: '/assets/gifts/crimson_fire_lion.webp',
  crimson_fire_lion: '/assets/gifts/crimson_fire_lion.webp',
  gift_vip_ruby_diamond_jet: '/assets/gifts/ruby_jet.webp',
  ruby_jet: '/assets/gifts/ruby_jet.webp',
  gift_vip_celestial_pegasus: '/assets/gifts/celestial_pegasus.webp',
  celestial_pegasus: '/assets/gifts/celestial_pegasus.webp',
  gift_vip_emperor_galaxy_palace: '/assets/gifts/emperor_palace.webp',
  emperor_palace: '/assets/gifts/emperor_palace.webp',
};

export const RING_ASSET_MAP: Record<string, string> = {
  ring_celestial_crown: '/assets/rings/ring_celestial_crown.png',
  ring_rose_love: '/assets/rings/ring_rose_love.png',
  ring_moonlight_wings: '/assets/rings/ring_moonlight_wings.png',
  ring_royal_infinity: '/assets/rings/ring_royal_infinity.png',
  ring_black_dragon: '/assets/rings/ring_black_dragon.png',
  ring_ocean_heart: '/assets/rings/ring_ocean_heart.png',
  ring_sakura_bloom: '/assets/rings/ring_sakura_bloom.png',
  ring_phoenix_flame: '/assets/rings/ring_phoenix_flame.png',
  ring_galaxy_orbit: '/assets/rings/ring_galaxy_orbit.png',
  ring_emerald_royal: '/assets/rings/ring_emerald_royal.png',
  ring_angel_halo: '/assets/rings/ring_angel_halo.png',
  ring_crimson_heart: '/assets/rings/ring_crimson_heart.png',
  ring_ice_diamond: '/assets/rings/ring_ice_diamond.png',
  ring_lotus_queen: '/assets/rings/ring_lotus_queen.png',
  ring_starry_orbit: '/assets/rings/ring_starry_orbit.png',
  ring_shadow_wolf: '/assets/rings/ring_shadow_wolf.png',
  ring_royal_peacock: '/assets/rings/ring_royal_peacock.png',
  ring_crystal_butterfly: '/assets/rings/ring_crystal_butterfly.png',
  ring_emperor_crown: '/assets/rings/ring_emperor_crown.png',
  ring_divine_couple: '/assets/rings/ring_divine_couple.png',
  ring_lunar_dragon: '/assets/rings/ring_lunar_dragon.png',
  ring_eternal_galaxy: '/assets/rings/ring_eternal_galaxy.png',
  ring_heavenly_wings: '/assets/rings/ring_heavenly_wings.png',
  ring_rivo_legend: '/assets/rings/ring_rivo_legend.png',
  ring_soul_bond: '/assets/rings/ring_soul_bond.png',
};

export const EMOTE_ASSET_MAP: Record<string, string> = {
  // Canonical 14 RIVO transparent WebP emotes
  bear_kiss: '/assets/emotes/bear_kiss.webp',
  panda_laugh: '/assets/emotes/panda_laugh.webp',
  kitten_cry: '/assets/emotes/kitten_cry.webp',
  owl_shock: '/assets/emotes/owl_shock.webp',
  fox_cool: '/assets/emotes/fox_cool.webp',
  rose_bouquet: '/assets/emotes/rose_bouquet.webp',
  champagne_cheers: '/assets/emotes/champagne_cheers.webp',
  firework_burst: '/assets/emotes/firework_burst.webp',
  trophy_gold: '/assets/emotes/trophy_gold.webp',
  ruby_gem: '/assets/emotes/ruby_gem.webp',
  crown_gold: '/assets/emotes/crown_gold.webp',
  wings_golden: '/assets/emotes/wings_golden.webp',
  dice_red: '/assets/emotes/dice_red.webp',
  coin_crown: '/assets/emotes/coin_crown.webp',
  // Legacy alias mappings -> verified existing .webp assets
  emote_laugh: '/assets/emotes/panda_laugh.webp',
  emote_cry: '/assets/emotes/kitten_cry.webp',
  emote_clap: '/assets/emotes/champagne_cheers.webp',
  emote_kiss: '/assets/emotes/bear_kiss.webp',
  emote_heart: '/assets/emotes/ruby_gem.webp',
  emote_fire: '/assets/emotes/firework_burst.webp',
  emote_rose: '/assets/emotes/rose_bouquet.webp',
  emote_crown: '/assets/emotes/crown_gold.webp',
  emote_party: '/assets/emotes/firework_burst.webp',
  emote_angry: '/assets/emotes/owl_shock.webp',
  emote_shock: '/assets/emotes/owl_shock.webp',
  emote_cool: '/assets/emotes/fox_cool.webp',
  emote_sleep: '/assets/emotes/kitten_cry.webp',
  emote_dance: '/assets/emotes/trophy_gold.webp',
  emote_hug: '/assets/emotes/bear_kiss.webp',
  emote_mic: '/assets/emotes/wings_golden.webp',
};

export function getMappedGameAsset(
  gameId: string,
  variant: 'card' | 'hero' = 'card'
): string | null {
  if (variant === 'hero' && GAME_HERO_ASSET_MAP[gameId]) {
    return GAME_HERO_ASSET_MAP[gameId];
  }
  return GAME_ASSET_MAP[gameId] || null;
}

export function getMappedGiftAsset(giftId: string): string | null {
  return GIFT_ASSET_MAP[giftId] || null;
}

export function getMappedRingAsset(ringId: string): string | null {
  return RING_ASSET_MAP[ringId] || null;
}

export function getMappedEmoteAsset(emoteId: string): string | null {
  return EMOTE_ASSET_MAP[emoteId] || null;
}

/**
 * Given a mapped path like `/assets/games/ludo.webp`, returns ordered candidate URLs
 * trying `.webp` first and `.png` second so dropping either format works automatically.
 */
export function getAssetCandidateUrls(primaryPath?: string | null): string[] {
  if (!primaryPath) return [];
  const trimmed = primaryPath.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return [trimmed];
  if (trimmed.endsWith('.png')) {
    return [trimmed.replace(/\.png$/i, '.webp'), trimmed];
  }
  if (trimmed.endsWith('.webp')) {
    return [trimmed, trimmed.replace(/\.webp$/i, '.png')];
  }
  return [trimmed];
}
