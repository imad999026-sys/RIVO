import React, { useId, useState } from 'react';

export type CoinIconSize = 'xs' | 'sm' | 'md' | 'lg';

export interface CoinIconProps {
  size?: CoinIconSize;
  variant?: 'front' | 'tilt';
  className?: string;
  alt?: string;
}

const COIN_SIZE_PX: Record<CoinIconSize, number> = {
  xs: 14,
  sm: 18,
  md: 24,
  lg: 40,
};

const COIN_SIZE_CLASS: Record<CoinIconSize, string> = {
  xs: 'w-[14px] h-[14px]',
  sm: 'w-[18px] h-[18px]',
  md: 'w-[24px] h-[24px]',
  lg: 'w-[40px] h-[40px]',
};

const COIN_SRC_BY_SIZE: Record<CoinIconSize, string> = {
  xs: '/assets/coins/rivo_coin_48.webp',
  sm: '/assets/coins/rivo_coin_48.webp',
  md: '/assets/coins/rivo_coin_128.webp',
  lg: '/assets/coins/rivo_coin.webp',
};

const COIN_TILT_SRC = '/assets/coins/rivo_coin_tilt.webp';

/**
 * Fallback code-drawn GOLD RIVO Coin SVG (gold radial gradient, thick gold rim,
 * bold white-gold "R", small ruby dot at the top). Shown only if the WebP asset
 * is missing or fails to load.
 */
export const GoldCoinFallbackSvg: React.FC<{
  px: number;
  className?: string;
  label?: string;
}> = ({ px, className = '', label = 'RIVO Coin' }) => {
  const uid = useId().replace(/:/g, '');
  const rimGrad = `rivoGoldRim_${uid}`;
  const faceGrad = `rivoGoldFace_${uid}`;
  const letterGrad = `rivoGoldLetter_${uid}`;
  const rubyGrad = `rivoGoldRuby_${uid}`;

  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 64 64"
      fill="none"
      role="img"
      aria-label={label}
      className={`block w-full h-full shrink-0 ${className}`.trim()}
    >
      <defs>
        <linearGradient id={rimGrad} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF5B8" />
          <stop offset="32%" stopColor="#F7CA44" />
          <stop offset="70%" stopColor="#D99416" />
          <stop offset="100%" stopColor="#9A5B04" />
        </linearGradient>
        <radialGradient id={faceGrad} cx="38%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#FFF9D6" />
          <stop offset="35%" stopColor="#F9D14B" />
          <stop offset="76%" stopColor="#DC9814" />
          <stop offset="100%" stopColor="#A66406" />
        </radialGradient>
        <linearGradient id={letterGrad} x1="20" y1="18" x2="44" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#FFF4C2" />
          <stop offset="100%" stopColor="#F5C542" />
        </linearGradient>
        <radialGradient id={rubyGrad} cx="38%" cy="34%" r="65%">
          <stop offset="0%" stopColor="#FDA4AF" />
          <stop offset="45%" stopColor="#E11D48" />
          <stop offset="100%" stopColor="#881337" />
        </radialGradient>
      </defs>

      {/* Thick sculpted outer gold rim */}
      <circle cx="32" cy="32" r="30" fill={`url(#${rimGrad})`} />
      <circle cx="32" cy="32" r="28.5" stroke="#FFF6C7" strokeOpacity="0.55" strokeWidth="1.2" />

      {/* Recessed inner gold face */}
      <circle cx="32" cy="32" r="23.5" fill={`url(#${faceGrad})`} stroke="#8F5304" strokeWidth="1.8" />
      <circle cx="32" cy="32" r="21.5" stroke="#FFE98A" strokeOpacity="0.6" strokeWidth="1" />

      {/* Bold white-gold R monogram */}
      <text
        x="32"
        y="42.5"
        textAnchor="middle"
        fill={`url(#${letterGrad})`}
        stroke="#8C5105"
        strokeWidth="1.2"
        paintOrder="stroke"
        fontFamily="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
        fontWeight="900"
        fontSize="29"
      >
        R
      </text>

      {/* Small ruby gem dot at the top */}
      <circle cx="32" cy="7.5" r="4.8" fill={`url(#${rimGrad})`} stroke="#7C4403" strokeWidth="0.9" />
      <circle cx="32" cy="7.5" r="3.4" fill={`url(#${rubyGrad})`} />
      <circle cx="30.8" cy="6.4" r="1.1" fill="#FFFFFF" fillOpacity="0.85" />
    </svg>
  );
};

/**
 * Reusable RIVO Gold Coin icon component.
 * - xs: 14px, sm: 18px, md: 24px, lg: 40px
 * - Uses rivo_coin_48.webp (xs/sm), rivo_coin_128.webp (md), rivo_coin.webp (lg),
 *   or rivo_coin_tilt.webp when variant="tilt".
 * - Explicit width/height dimensions prevent layout shift.
 * - Falls back automatically to the code-drawn gold SVG coin if the image fails.
 */
export const CoinIcon: React.FC<CoinIconProps> = ({
  size = 'sm',
  variant = 'front',
  className = '',
  alt = 'RIVO Coin',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const px = COIN_SIZE_PX[size];
  const sizeClass = COIN_SIZE_CLASS[size];
  const src = variant === 'tilt' ? COIN_TILT_SRC : COIN_SRC_BY_SIZE[size];

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 align-middle select-none leading-none ${sizeClass} ${className}`.trim()}
      data-rivo-coin-icon={size}
    >
      {imgFailed ? (
        <GoldCoinFallbackSvg px={px} label={alt} />
      ) : (
        <img
          src={src}
          alt={alt}
          width={px}
          height={px}
          loading="eager"
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="block w-full h-full object-contain pointer-events-none select-none"
        />
      )}
    </span>
  );
};

export default CoinIcon;
