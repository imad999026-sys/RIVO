import React, { useEffect, useState } from 'react';
import type { WeddingRingItem } from '../types/rivo';

interface RingCollectionArtworkProps {
  ring: WeddingRingItem | null | undefined;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'fluid';
  className?: string;
  animate?: boolean;
}

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'fluid', string> = {
  xs: 'w-8 h-8',
  sm: 'w-11 h-11',
  md: 'w-16 h-16',
  lg: 'w-20 h-20',
  xl: 'w-28 h-28',
  fluid: 'w-full h-full',
};

/**
 * The 25 verified real-artwork RIVO Wedding Ring PNGs in /public/assets/rings/{ringId}.png.
 * Any legacy or removed ring ID safely resolves to the default real-artwork ring.
 */
export const REAL_ARTWORK_RING_IDS = new Set<string>([
  'ring_celestial_crown',
  'ring_rose_love',
  'ring_moonlight_wings',
  'ring_royal_infinity',
  'ring_black_dragon',
  'ring_ocean_heart',
  'ring_sakura_bloom',
  'ring_phoenix_flame',
  'ring_galaxy_orbit',
  'ring_emerald_royal',
  'ring_angel_halo',
  'ring_crimson_heart',
  'ring_ice_diamond',
  'ring_lotus_queen',
  'ring_starry_orbit',
  'ring_shadow_wolf',
  'ring_royal_peacock',
  'ring_crystal_butterfly',
  'ring_emperor_crown',
  'ring_divine_couple',
  'ring_lunar_dragon',
  'ring_eternal_galaxy',
  'ring_heavenly_wings',
  'ring_rivo_legend',
  'ring_soul_bond',
]);

export const SAFE_DEFAULT_RING: WeddingRingItem = {
  ringId: 'ring_celestial_crown',
  name: 'Celestial Crown',
  tier: 'Classic',
  accentColor: '#38B6FF',
  secondaryColor: '#E2E8F0',
  gemStyle: 'CROWN',
  priceCoins: 50000,
  description: 'Sapphire crystal tiara band forged in platinum.',
  defaultUnlocked: false,
  spriteIndex: 0,
};

/**
 * Renders the real transparent PNG artwork for RIVO's 25 authentic Wedding Rings.
 * Any missing, legacy, or removed ring ID automatically falls back to Celestial Crown's real PNG.
 */
export const RingCollectionArtwork: React.FC<RingCollectionArtworkProps> = ({
  ring,
  size = 'md',
  className = '',
  animate = true,
}) => {
  const safeRing: WeddingRingItem =
    ring && REAL_ARTWORK_RING_IDS.has(ring.ringId) ? ring : SAFE_DEFAULT_RING;

  const primarySrc = `/assets/rings/${safeRing.ringId}.png`;
  const fallbackSrc = `/assets/rings/${SAFE_DEFAULT_RING.ringId}.png`;
  const [imgSrc, setImgSrc] = useState(primarySrc);

  useEffect(() => {
    setImgSrc(primarySrc);
  }, [primarySrc]);

  const accentColor = safeRing.accentColor || '#38B6FF';

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${SIZE_CLASSES[size]} ${className}`}
      title={safeRing.name}
    >
      <div
        className={`absolute inset-1 rounded-full blur-md pointer-events-none ${
          animate ? 'animate-pulse' : ''
        }`}
        style={{
          background: `radial-gradient(circle, ${accentColor}66 0%, transparent 72%)`,
        }}
      />
      <img
        src={imgSrc}
        alt={safeRing.name}
        draggable={false}
        referrerPolicy="no-referrer"
        onError={() => {
          if (imgSrc !== fallbackSrc) {
            setImgSrc(fallbackSrc);
          }
        }}
        className="relative z-10 w-full h-full object-contain drop-shadow-[0_4px_12px_rgba(0,0,0,0.65)]"
      />
    </div>
  );
};
