import React, { useState } from 'react';
import { AvatarWithFrame, type AvatarWithFrameProps } from './AvatarWithFrame';
export { AvatarWithFrame };

export const RIVO_ASSETS = {
  heroStage: '/assets/images/rivo_hero_stage_1795589402836.jpg',
  loungeCover: '/assets/images/rivo_lounge_cover_1795605509115.jpg',
  carrom: '/assets/images/game_carrom_art_1795589399701.jpg',
  uno: '/assets/images/game_uno_art_1795589402372.jpg',
  pool: '/assets/images/game_pool_art_1795589402295.jpg',
  spy: '/assets/images/game_spy_art_1795589402725.jpg',
  profileCoverDefault: '/assets/images/rivo_profile_cover_default_1795608069917.jpg',
  giftSapphireRose: '/assets/images/rivo_gift_sapphire_rose_1795608069442.jpg',
  giftSovereignCrown: '/assets/images/rivo_gift_sovereign_crown_1795608069577.jpg',
  giftCosmicPhoenix: '/assets/images/rivo_gift_cosmic_phoenix_1795608070721.jpg',
  luxuryRoomPortrait: '/assets/images/rivo_luxury_room_bg_portrait_1795618462482.jpg',
  luxuryRoomWide: '/assets/images/rivo_luxury_room_bg_wide_1795618467602.jpg',
  weddingRoyalStage: '/assets/images/wedding_hall_royal_stage_1795690802342.jpg',
  coupleBgRomantic: '/assets/images/couple_bg_romantic_blossom_1795690802531.jpg',
  coupleBgPurpleGalaxy: '/assets/images/couple_bg_purple_galaxy_1795690804101.jpg',
  coupleBgBlackGold: '/assets/images/couple_bg_black_gold_1795690805692.jpg',
  weddingRingEternal: '/assets/images/wedding_ring_eternal_1795690805190.jpg',
  spaceMafia: '/assets/images/game_space_mafia_hero_1795795036484.jpg',
  treasureRush: '/assets/images/game_treasure_rush_1795795036240.jpg',
  battleQuiz: '/assets/images/game_battle_quiz_1795795037633.jpg',
  luckyCatch: '/assets/images/game_lucky_catch_1795795037975.jpg',
  wordRoyale: '/assets/images/game_word_royale_1795795039469.jpg',
  mysteryEscape: '/assets/images/game_mystery_escape_1795795042294.jpg',
};



const OFFICIAL_GIFT_SLUGS: Record<string, string> = {
  // 10 Normal Gifts
  rose: '/assets/gifts/rose.webp',
  gift_rose: '/assets/gifts/rose.webp',
  heart_balloons: '/assets/gifts/heart_balloons.webp',
  'heart-balloons': '/assets/gifts/heart_balloons.webp',
  'heart balloons': '/assets/gifts/heart_balloons.webp',
  gift_heart_balloons: '/assets/gifts/heart_balloons.webp',
  crystal_teddy: '/assets/gifts/crystal_teddy.webp',
  'crystal-teddy': '/assets/gifts/crystal_teddy.webp',
  'crystal teddy': '/assets/gifts/crystal_teddy.webp',
  'crystal teddy bear': '/assets/gifts/crystal_teddy.webp',
  gift_crystal_teddy: '/assets/gifts/crystal_teddy.webp',
  music_box: '/assets/gifts/music_box.webp',
  'music-box': '/assets/gifts/music_box.webp',
  'music box': '/assets/gifts/music_box.webp',
  'golden music box': '/assets/gifts/music_box.webp',
  gift_golden_music_box: '/assets/gifts/music_box.webp',
  blue_phoenix: '/assets/gifts/blue_phoenix.webp',
  'blue-phoenix': '/assets/gifts/blue_phoenix.webp',
  'blue phoenix': '/assets/gifts/blue_phoenix.webp',
  phoenix: '/assets/gifts/blue_phoenix.webp',
  gift_blue_phoenix: '/assets/gifts/blue_phoenix.webp',
  neon_car: '/assets/gifts/neon_car.webp',
  'neon-car': '/assets/gifts/neon_car.webp',
  'neon car': '/assets/gifts/neon_car.webp',
  'neon sports car': '/assets/gifts/neon_car.webp',
  'sports-car': '/assets/gifts/neon_car.webp',
  'sports car': '/assets/gifts/neon_car.webp',
  gift_neon_sports_car: '/assets/gifts/neon_car.webp',
  golden_dragon: '/assets/gifts/golden_dragon.webp',
  'golden-dragon': '/assets/gifts/golden_dragon.webp',
  'golden dragon': '/assets/gifts/golden_dragon.webp',
  dragon: '/assets/gifts/golden_dragon.webp',
  gift_golden_dragon: '/assets/gifts/golden_dragon.webp',
  crystal_castle: '/assets/gifts/crystal_castle.webp',
  'crystal-castle': '/assets/gifts/crystal_castle.webp',
  'crystal castle': '/assets/gifts/crystal_castle.webp',
  'crystal sky castle': '/assets/gifts/crystal_castle.webp',
  'sky-castle': '/assets/gifts/crystal_castle.webp',
  gift_crystal_sky_castle: '/assets/gifts/crystal_castle.webp',
  galaxy_crown: '/assets/gifts/galaxy_crown.webp',
  'galaxy-crown': '/assets/gifts/galaxy_crown.webp',
  'galaxy crown': '/assets/gifts/galaxy_crown.webp',
  gift_galaxy_crown: '/assets/gifts/galaxy_crown.webp',
  celestial_throne: '/assets/gifts/celestial_throne.webp',
  'celestial-throne': '/assets/gifts/celestial_throne.webp',
  'celestial throne': '/assets/gifts/celestial_throne.webp',
  gift_celestial_throne: '/assets/gifts/celestial_throne.webp',

  // 10 VIP Gifts
  silver_moon_lantern: '/assets/gifts/silver_moon_lantern.webp',
  'silver-moon-lantern': '/assets/gifts/silver_moon_lantern.webp',
  'silver moon lantern': '/assets/gifts/silver_moon_lantern.webp',
  'moon-lantern': '/assets/gifts/silver_moon_lantern.webp',
  gift_vip_silver_moon_lantern: '/assets/gifts/silver_moon_lantern.webp',
  sapphire_bouquet: '/assets/gifts/sapphire_bouquet.webp',
  'sapphire-bouquet': '/assets/gifts/sapphire_bouquet.webp',
  'sapphire bouquet': '/assets/gifts/sapphire_bouquet.webp',
  'sapphire star bouquet': '/assets/gifts/sapphire_bouquet.webp',
  gift_vip_sapphire_star_bouquet: '/assets/gifts/sapphire_bouquet.webp',
  jade_swan: '/assets/gifts/jade_swan.webp',
  'jade-swan': '/assets/gifts/jade_swan.webp',
  'jade swan': '/assets/gifts/jade_swan.webp',
  gift_vip_jade_swan: '/assets/gifts/jade_swan.webp',
  teal_lotus_fountain: '/assets/gifts/teal_lotus_fountain.webp',
  'teal-lotus-fountain': '/assets/gifts/teal_lotus_fountain.webp',
  'teal lotus fountain': '/assets/gifts/teal_lotus_fountain.webp',
  'lotus-fountain': '/assets/gifts/teal_lotus_fountain.webp',
  gift_vip_teal_lotus_fountain: '/assets/gifts/teal_lotus_fountain.webp',
  amethyst_unicorn: '/assets/gifts/amethyst_unicorn.webp',
  'amethyst-unicorn': '/assets/gifts/amethyst_unicorn.webp',
  'amethyst unicorn': '/assets/gifts/amethyst_unicorn.webp',
  gift_vip_amethyst_unicorn: '/assets/gifts/amethyst_unicorn.webp',
  royal_carriage: '/assets/gifts/royal_carriage.webp',
  'royal-carriage': '/assets/gifts/royal_carriage.webp',
  'royal carriage': '/assets/gifts/royal_carriage.webp',
  gift_vip_royal_carriage: '/assets/gifts/royal_carriage.webp',
  crimson_fire_lion: '/assets/gifts/crimson_fire_lion.webp',
  'crimson-fire-lion': '/assets/gifts/crimson_fire_lion.webp',
  'crimson fire lion': '/assets/gifts/crimson_fire_lion.webp',
  'fire-lion': '/assets/gifts/crimson_fire_lion.webp',
  gift_vip_crimson_fire_lion: '/assets/gifts/crimson_fire_lion.webp',
  ruby_jet: '/assets/gifts/ruby_jet.webp',
  'ruby-jet': '/assets/gifts/ruby_jet.webp',
  'ruby jet': '/assets/gifts/ruby_jet.webp',
  'ruby diamond jet': '/assets/gifts/ruby_jet.webp',
  'diamond-jet': '/assets/gifts/ruby_jet.webp',
  gift_vip_ruby_diamond_jet: '/assets/gifts/ruby_jet.webp',
  celestial_pegasus: '/assets/gifts/celestial_pegasus.webp',
  'celestial-pegasus': '/assets/gifts/celestial_pegasus.webp',
  'celestial pegasus': '/assets/gifts/celestial_pegasus.webp',
  gift_vip_celestial_pegasus: '/assets/gifts/celestial_pegasus.webp',
  emperor_palace: '/assets/gifts/emperor_palace.webp',
  'emperor-palace': '/assets/gifts/emperor_palace.webp',
  'emperor palace': '/assets/gifts/emperor_palace.webp',
  'emperor galaxy palace': '/assets/gifts/emperor_palace.webp',
  gift_vip_emperor_galaxy_palace: '/assets/gifts/emperor_palace.webp',
};

export function getGiftArtwork(iconKey?: string, categoryOrName?: string): string {
  const k1 = (iconKey || '').trim().toLowerCase();
  if (k1 && OFFICIAL_GIFT_SLUGS[k1]) return OFFICIAL_GIFT_SLUGS[k1];
  const k2 = (categoryOrName || '').trim().toLowerCase();
  if (k2 && OFFICIAL_GIFT_SLUGS[k2]) return OFFICIAL_GIFT_SLUGS[k2];
  const blob = `${k1} ${k2}`;
  if (blob.includes('palace') || blob.includes('emperor')) return '/assets/gifts/emperor_palace.webp';
  if (blob.includes('pegasus')) return '/assets/gifts/celestial_pegasus.webp';
  if (blob.includes('jet')) return '/assets/gifts/ruby_jet.webp';
  if (blob.includes('lion')) return '/assets/gifts/crimson_fire_lion.webp';
  if (blob.includes('carriage')) return '/assets/gifts/royal_carriage.webp';
  if (blob.includes('unicorn')) return '/assets/gifts/amethyst_unicorn.webp';
  if (blob.includes('fountain') || blob.includes('lotus')) return '/assets/gifts/teal_lotus_fountain.webp';
  if (blob.includes('swan')) return '/assets/gifts/jade_swan.webp';
  if (blob.includes('bouquet') || blob.includes('sapphire')) return '/assets/gifts/sapphire_bouquet.webp';
  if (blob.includes('lantern') || blob.includes('moon')) return '/assets/gifts/silver_moon_lantern.webp';
  if (blob.includes('throne')) return '/assets/gifts/celestial_throne.webp';
  if (blob.includes('crown') || blob.includes('galaxy')) return '/assets/gifts/galaxy_crown.webp';
  if (blob.includes('castle')) return '/assets/gifts/crystal_castle.webp';
  if (blob.includes('dragon')) return '/assets/gifts/golden_dragon.webp';
  if (blob.includes('car') || blob.includes('bike')) return '/assets/gifts/neon_car.webp';
  if (blob.includes('phoenix') || blob.includes('flame')) return '/assets/gifts/blue_phoenix.webp';
  if (blob.includes('music')) return '/assets/gifts/music_box.webp';
  if (blob.includes('teddy')) return '/assets/gifts/crystal_teddy.webp';
  if (blob.includes('balloon')) return '/assets/gifts/heart_balloons.webp';
  return '/assets/gifts/rose.webp';
}

export function RivoLogo({
  size = 'md',
  showWordmark = true,
  showIcon = true,
}: {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  showIcon?: boolean;
}) {
  const iconClass = size === 'lg' ? 'w-11 h-11' : size === 'sm' ? 'w-7 h-7' : 'w-9 h-9';
  const textClass = size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-base' : 'text-xl';

  return (
    <div className="inline-flex items-center gap-2.5 select-none shrink-0">
      {showIcon && (
        <svg
          viewBox="0 0 40 40"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={iconClass}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="rivoGrad" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
              <stop stopColor="#38B6FF" />
              <stop offset="0.55" stopColor="#087FFF" />
              <stop offset="1" stopColor="#0652B5" />
            </linearGradient>
            <linearGradient id="rivoSilver" x1="10" y1="8" x2="30" y2="32" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FFFFFF" />
              <stop offset="1" stopColor="#C7D0DA" />
            </linearGradient>
          </defs>
          <rect x="2" y="2" width="36" height="36" rx="11" fill="#111A28" stroke="#24364A" strokeWidth="1.5" />
          <path
            d="M12.5 29V11H21.2C25.3 11 27.8 13.1 27.8 16.6C27.8 19.4 26 21.3 23.2 21.9L28.5 29H23.7L19 22.3H16.5V29H12.5ZM16.5 19H20.8C22.7 19 23.8 18.1 23.8 16.6C23.8 15.1 22.7 14.2 20.8 14.2H16.5V19Z"
            fill="url(#rivoSilver)"
          />
          <circle cx="29.5" cy="11.5" r="3" fill="url(#rivoGrad)" />
        </svg>
      )}
      {showWordmark && (
        <span
          className={`font-display font-bold tracking-[0.16em] whitespace-nowrap rivo-silver-text ${textClass}`}
        >
          RIVO
        </span>
      )}
    </div>
  );
}

const VIP_METALLIC_CLASS_MAP: Record<string, string> = {
  vip_metallic_gold: 'rivo-vip-gold-name',
  '#FACC15': 'rivo-vip-gold-name',
  '#EAB308': 'rivo-vip-gold-name',
  '#FDE047': 'rivo-vip-gold-name',
  '#F5C451': 'rivo-vip-gold-name',
  vip_royal_sapphire: 'rivo-vip-sapphire-name',
  vip_amethyst_glow: 'rivo-vip-amethyst-name',
  vip_rose_platinum: 'rivo-vip-rose-name',
  vip_emerald_jade: 'rivo-vip-emerald-name',
};

export function getVipNameColorClass(nameColor?: string | null): string | null {
  if (!nameColor) return null;
  const trimmed = nameColor.trim();
  return VIP_METALLIC_CLASS_MAP[trimmed] || VIP_METALLIC_CLASS_MAP[trimmed.toUpperCase()] || null;
}

export function RivoUsername({
  name,
  nameColor,
  vipLevel,
  vipActive,
  className = '',
}: {
  name: string;
  nameColor?: string | null;
  vipLevel?: number;
  vipActive?: boolean;
  className?: string;
}) {
  // Strict VIP Lock: without an active VIP plan, render plain username only (no golden/colored VIP styling)
  const isVipLocked =
    vipActive === false || (typeof vipLevel === 'number' && vipLevel <= 0);
  if (isVipLocked) {
    return <span className={className}>{name}</span>;
  }
  const metallicClass =
    getVipNameColorClass(nameColor) ||
    (!nameColor && typeof vipLevel === 'number' && vipLevel >= 3 ? 'rivo-vip-gold-name' : null);
  if (metallicClass) {
    return <span className={`${metallicClass} ${className}`}>{name}</span>;
  }
  const safeHex =
    typeof nameColor === 'string' && /^#[0-9A-Fa-f]{6}$/.test(nameColor.trim())
      ? nameColor.trim()
      : undefined;
  return (
    <span className={className} style={safeHex ? { color: safeHex } : undefined}>
      {name}
    </span>
  );
}

/**
 * Backwards-compatible alias delegating 100% to the single unified <AvatarWithFrame /> component.
 */
export function RivoAvatar({
  src,
  avatar,
  name,
  frameId = 'default',
  frame,
  size = 'md',
  vipLevel,
  noRing = false,
  reserveMargin,
  debugLogContext,
  onFrameLayout,
  showLevel = false,
  level,
  className = '',
}: AvatarWithFrameProps & { name: string }) {
  return (
    <AvatarWithFrame
      avatar={avatar ?? src}
      name={name}
      frame={frame ?? frameId}
      size={size}
      vipLevel={vipLevel}
      noRing={noRing}
      reserveMargin={reserveMargin}
      debugLogContext={debugLogContext}
      onFrameLayout={onFrameLayout}
      showLevel={showLevel}
      level={level}
      className={className}
    />
  );
}

export function RivoImage({
  src,
  alt,
  className = '',
  style,
  fallbackTitle,
}: {
  src: string;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
  fallbackTitle?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) {
    return (
      <div
        className={`bg-gradient-to-br from-[#111A28] via-[#0C1422] to-[#070A10] flex items-center justify-center text-[#91A1B5] text-sm font-medium ${className}`}
      >
        <span>{fallbackTitle || alt}</span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(src)}
      className={className}
      style={style}
    />
  );
}

export { CoinIcon, CoinIcon as RivoCoinIcon } from './CoinIcon';
