import React, { useId } from 'react';
import { getBffLevelEffectSpec, getBffTagPalette } from '../config/bffConfig';

export interface BffTagVisualEffectsProps {
  level?: number | null;
  tagId?: string | null;
  size?: 'seat' | 'sm' | 'md' | 'lg';
  className?: string;
  children: React.ReactNode;
}

/**
 * Progressive 10-Level BFF Tag Visual Effects wrapper.
 * Strictly transparent floating artwork — NO solid boxes, NO heartbeat ECG lines,
 * NO pulsing background containers. Effects use GPU-composited transform/opacity/SVG.
 */
export const BffTagVisualEffects: React.FC<BffTagVisualEffectsProps> = ({
  level = 1,
  tagId,
  size = 'md',
  className = '',
  children,
}) => {
  const uid = useId().replace(/:/g, '');
  const safeLevel = Math.max(1, Math.min(10, Math.floor(Number(level) || 1)));
  const spec = getBffLevelEffectSpec(safeLevel);
  const palette = getBffTagPalette(tagId);

  const dims =
    size === 'seat'
      ? { box: 46, wingW: 68, wingH: 34, crownSize: 16, sparkleScale: 0.72 }
      : size === 'sm'
        ? { box: 56, wingW: 82, wingH: 40, crownSize: 18, sparkleScale: 0.86 }
        : size === 'lg'
          ? { box: 84, wingW: 126, wingH: 58, crownSize: 26, sparkleScale: 1.15 }
          : { box: 68, wingW: 98, wingH: 46, crownSize: 22, sparkleScale: 1 };

  const primaryTint = spec.hasGoldGlow ? '#F5C451' : palette.sparkleColor;
  const accentTint = spec.hasGoldParticles ? '#FFE58F' : palette.borderColor;
  const dropGlow = spec.isLegendary
    ? 'drop-shadow(0 0 12px rgba(255,216,107,0.88)) drop-shadow(0 2px 10px rgba(245,158,11,0.55))'
    : spec.hasGoldGlow
      ? 'drop-shadow(0 0 10px rgba(245,196,81,0.72)) drop-shadow(0 2px 8px rgba(0,0,0,0.45))'
      : spec.hasEnhancedGlow
        ? `drop-shadow(0 0 9px ${palette.glowColor}) drop-shadow(0 2px 6px rgba(0,0,0,0.4))`
        : spec.hasSoftGlow
          ? `drop-shadow(0 0 6px ${palette.glowColor})`
          : 'drop-shadow(0 3px 6px rgba(0,0,0,0.42))';

  return (
    <div
      className={`relative inline-flex items-center justify-center overflow-visible select-none bg-transparent ${className}`}
      style={{ minWidth: dims.box, minHeight: dims.box }}
    >
      {/* Level 10: Celestial rotating golden light rays (transparent radial aura, zero box) */}
      {spec.isLegendary && (
        <svg
          aria-hidden="true"
          viewBox="0 0 120 120"
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-visible rivo-bff-orbit-spin"
          style={{ width: dims.box * 1.55, height: dims.box * 1.55 }}
        >
          <defs>
            <linearGradient id={`bffLegRay_${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FFF7D6" stopOpacity="0.88" />
              <stop offset="50%" stopColor="#F5C451" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
            <path
              key={deg}
              d="M60 60 L56 10 L64 10 Z"
              fill={`url(#bffLegRay_${uid})`}
              transform={`rotate(${deg} 60 60)`}
              opacity="0.55"
            />
          ))}
          <circle
            cx="60"
            cy="60"
            r="46"
            fill="none"
            stroke="#FFE58F"
            strokeWidth="1.2"
            strokeDasharray="6 6"
            strokeOpacity="0.65"
          />
        </svg>
      )}

      {/* Level 5 / 9: Translucent luminous aura halo ring (no solid fill box) */}
      {(spec.hasEnhancedGlow || spec.hasRoyalCrownCrest) && (
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-visible rivo-bff-orbit-spin-slow"
          style={{ width: dims.box * 1.25, height: dims.box * 1.25 }}
        >
          <circle
            cx="50"
            cy="50"
            r="42"
            fill="none"
            stroke={spec.hasGoldGlow ? '#FFE58F' : primaryTint}
            strokeWidth={spec.hasRoyalCrownCrest ? '1.35' : '1'}
            strokeDasharray={spec.hasRoyalCrownCrest ? '10 5 3 5' : '8 7'}
            strokeOpacity={spec.hasGoldGlow ? '0.68' : '0.45'}
          />
        </svg>
      )}

      {/* Level 6+: Magical Wings framing the floating tag */}
      {spec.hasWings && (
        <svg
          aria-hidden="true"
          viewBox="0 0 140 68"
          fill="none"
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-visible"
          style={{ width: dims.wingW, height: dims.wingH }}
        >
          <defs>
            <linearGradient id={`bffWingGrad_${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop
                offset="0%"
                stopColor={spec.hasGoldGlow ? '#FFF7D6' : '#FFFFFF'}
                stopOpacity="0.96"
              />
              <stop
                offset="55%"
                stopColor={spec.hasGoldGlow ? '#F6C85E' : palette.sparkleColor}
                stopOpacity="0.72"
              />
              <stop
                offset="100%"
                stopColor={spec.hasGoldGlow ? '#D97706' : palette.glowColor}
                stopOpacity="0.28"
              />
            </linearGradient>
          </defs>

          {/* Left Wing */}
          <g className="rivo-bff-wing-left">
            <path
              d="M52 38 C36 22, 16 10, 4 16 C12 24, 18 30, 32 34 C19 32, 10 34, 8 40 C18 42, 27 42, 39 42 C27 45, 20 49, 20 54 C31 53, 43 49, 53 43 Z"
              fill={`url(#bffWingGrad_${uid})`}
              stroke={spec.hasGoldGlow ? '#FFE9A3' : '#FFFFFF'}
              strokeOpacity="0.82"
              strokeWidth="0.9"
            />
            {spec.isLegendary && (
              <path
                d="M49 34 C34 18, 17 6, 7 10"
                stroke="#FFF7D6"
                strokeWidth="1.2"
                strokeLinecap="round"
                strokeOpacity="0.8"
              />
            )}
          </g>

          {/* Right Wing */}
          <g className="rivo-bff-wing-right">
            <path
              d="M88 38 C104 22, 124 10, 136 16 C128 24, 122 30, 108 34 C121 32, 130 34, 132 40 C122 42, 113 42, 101 42 C113 45, 120 49, 120 54 C109 53, 97 49, 87 43 Z"
              fill={`url(#bffWingGrad_${uid})`}
              stroke={spec.hasGoldGlow ? '#FFE9A3' : '#FFFFFF'}
              strokeOpacity="0.82"
              strokeWidth="0.9"
            />
            {spec.isLegendary && (
              <path
                d="M91 34 C106 18, 123 6, 133 10"
                stroke="#FFF7D6"
                strokeWidth="1.2"
                strokeLinecap="round"
                strokeOpacity="0.8"
              />
            )}
          </g>
        </svg>
      )}

      {/* Level 9+: Royal Crown / Crest accent poised cleanly above the tag */}
      {spec.hasRoyalCrownCrest && (
        <svg
          aria-hidden="true"
          viewBox="0 0 32 22"
          fill="none"
          className="pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 z-20 rivo-bff-mote-float"
          style={{ width: dims.crownSize, height: Math.round(dims.crownSize * 0.72) }}
        >
          <path
            d="M4 17 L2 6 L10 11 L16 3 L22 11 L30 6 L28 17 Z"
            fill={spec.isLegendary ? '#FFE484' : '#F6C85E'}
            stroke="#FFF8DB"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <circle cx="16" cy="12" r="1.8" fill={spec.isLegendary ? '#FFFFFF' : '#F43F5E'} />
        </svg>
      )}

      {/* Core Transparent Tag Artwork */}
      <div
        className="relative z-10 inline-flex items-center justify-center bg-transparent"
        style={{ filter: dropGlow }}
      >
        {children}
      </div>

      {/* Level 3+: Sparkling Starlight Particles (Gold-upgraded at Lv7+) */}
      {spec.hasSparkles && (
        <svg
          aria-hidden="true"
          viewBox="0 0 88 88"
          fill="none"
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 overflow-visible"
          style={{ width: dims.box * 1.24, height: dims.box * 1.24 }}
        >
          {/* Top-left 4-point star */}
          <path
            d="M15 15 L16.8 19.2 L21 21 L16.8 22.8 L15 27 L13.2 22.8 L9 21 L13.2 19.2 Z"
            fill={spec.hasGoldParticles ? '#FFF4B8' : '#FFFFFF'}
            className="rivo-bff-sparkle"
          />
          {/* Top-right 4-point star */}
          <path
            d="M73 14 L74.6 17.8 L78.4 19.4 L74.6 21 L73 24.8 L71.4 21 L67.6 19.4 L71.4 17.8 Z"
            fill={spec.hasGoldParticles ? '#F5C451' : accentTint}
            className="rivo-bff-sparkle-delayed"
          />
          {/* Bottom-left sparkle dot */}
          <circle
            cx="14"
            cy="68"
            r={spec.hasGoldParticles ? 2.1 : 1.7}
            fill={spec.hasGoldParticles ? '#FFE58F' : primaryTint}
            className="rivo-bff-sparkle-delayed"
          />
          {/* Bottom-right star */}
          <path
            d="M72 64 L73.3 67.2 L76.5 68.5 L73.3 69.8 L72 73 L70.7 69.8 L67.5 68.5 L70.7 67.2 Z"
            fill={spec.hasGoldParticles ? '#FFF8DB' : '#FFFFFF'}
            className="rivo-bff-sparkle"
          />

          {/* Level 4+: Floating decorative diamond / orb motes */}
          {spec.hasFloatingDecor && (
            <>
              <path
                d="M44 4 L46.5 8 L44 12 L41.5 8 Z"
                fill={spec.hasGoldParticles ? '#FFE58F' : accentTint}
                className="rivo-bff-mote-float"
              />
              <circle
                cx="6"
                cy="44"
                r={1.7 * dims.sparkleScale}
                fill={spec.hasGoldParticles ? '#F5C451' : '#FFFFFF'}
                className="rivo-bff-mote-float-delayed"
              />
              <circle
                cx="82"
                cy="44"
                r={1.7 * dims.sparkleScale}
                fill={spec.hasGoldParticles ? '#FFF2B2' : primaryTint}
                className="rivo-bff-mote-float"
              />
            </>
          )}

          {/* Level 7+: Extra Golden Stardust Particles */}
          {spec.hasGoldParticles && (
            <>
              <circle cx="28" cy="10" r="1.4" fill="#FDE047" className="rivo-bff-sparkle" />
              <circle cx="62" cy="76" r="1.5" fill="#FFF7D6" className="rivo-bff-sparkle-delayed" />
              <path
                d="M27 72 L28.2 74.8 L31 76 L28.2 77.2 L27 80 L25.8 77.2 L23 76 L25.8 74.8 Z"
                fill="#F5C451"
                className="rivo-bff-mote-float-delayed"
              />
            </>
          )}
        </svg>
      )}
    </div>
  );
};
