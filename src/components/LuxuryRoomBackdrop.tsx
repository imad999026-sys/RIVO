import React, { useEffect, useState } from 'react';
import { Heart } from 'lucide-react';
import { RIVO_ASSETS } from './RivoBrand';
import type { RoomBackgroundConfig, RoomBackgroundPreset } from '../types/rivo';

// 18 lightweight CSS-composited golden sparkle particles (Android GPU-friendly, pointer-events-none)
const SPARKLE_PARTICLES = [
  { left: '7%', top: '20%', size: 3.5, delay: '0s', duration: '5.6s' },
  { left: '14%', top: '58%', size: 2.5, delay: '1.4s', duration: '6.4s' },
  { left: '21%', top: '34%', size: 2.2, delay: '2.7s', duration: '5.2s' },
  { left: '29%', top: '16%', size: 3.2, delay: '0.8s', duration: '6.6s' },
  { left: '38%', top: '44%', size: 2, delay: '3.1s', duration: '5.5s' },
  { left: '46%', top: '22%', size: 2.8, delay: '1.9s', duration: '6.1s' },
  { left: '54%', top: '14%', size: 3, delay: '0.5s', duration: '5.8s' },
  { left: '63%', top: '32%', size: 3.2, delay: '2.3s', duration: '6.2s' },
  { left: '72%', top: '52%', size: 2.5, delay: '1.2s', duration: '6.6s' },
  { left: '80%', top: '20%', size: 3.5, delay: '0.3s', duration: '5.4s' },
  { left: '89%', top: '42%', size: 2.5, delay: '3.5s', duration: '6.0s' },
  { left: '93%', top: '18%', size: 3, delay: '1.7s', duration: '5.7s' },
  { left: '11%', top: '80%', size: 2.8, delay: '0.6s', duration: '5.9s' },
  { left: '26%', top: '74%', size: 2.2, delay: '2.1s', duration: '6.3s' },
  { left: '50%', top: '68%', size: 2.5, delay: '1.0s', duration: '5.4s' },
  { left: '74%', top: '76%', size: 2.4, delay: '2.8s', duration: '6.1s' },
  { left: '87%', top: '82%', size: 3, delay: '0.9s', duration: '5.6s' },
  { left: '42%', top: '86%', size: 2.2, delay: '3.2s', duration: '6.5s' },
];

import { ROOM_THEME_PRESETS } from '../config/roomConfig';

export const ROOM_BACKGROUND_PRESETS: {
  id: RoomBackgroundPreset;
  name: string;
  subtitle: string;
  previewGradient: string;
  accentHex: string;
}[] = ROOM_THEME_PRESETS.map((t) => ({
  id: t.id,
  name: t.name,
  subtitle: t.subtitle,
  previewGradient: t.previewGradient,
  accentHex: t.accentHex,
}));

/**
 * Full-bleed Voice Room Interior Backdrop.
 * Supports:
 * - Room Levels 1–9 & 10 Predefined Themes: Royal Purple, Neon Blue Galaxy, Black Gold Royal
 * - Advanced Room Level 10 Exclusive Custom Background (cropped, repositioned, Android-optimized)
 * Strictly pointer-events-none and z-0 so speaker seats and room controls are NEVER obstructed.
 */
export function LuxuryRoomBackdrop({
  background,
}: {
  background?: RoomBackgroundConfig;
}) {
  const [portraitFailed, setPortraitFailed] = useState(false);
  const [wideFailed, setWideFailed] = useState(false);
  const [customFailed, setCustomFailed] = useState(false);
  const [shopWallpaperFailed, setShopWallpaperFailed] = useState(false);

  const customAssetUrl = background?.customAssetUrl || null;
  const shopWallpaperUrl = background?.shopWallpaperUrl || null;
  useEffect(() => {
    setCustomFailed(false);
  }, [customAssetUrl]);
  useEffect(() => {
    setShopWallpaperFailed(false);
  }, [shopWallpaperUrl]);

  const isShopWallpaperActive =
    background?.mode === 'SHOP_WALLPAPER' &&
    Boolean(shopWallpaperUrl) &&
    !shopWallpaperFailed &&
    (!background.shopWallpaperExpiresAt ||
      new Date(background.shopWallpaperExpiresAt).getTime() > Date.now());

  const isCustomActive =
    background?.mode === 'CUSTOM' &&
    Boolean(customAssetUrl) &&
    background.moderationStatus !== 'REMOVED' &&
    !customFailed;

  const preset: RoomBackgroundPreset = background?.preset || 'ROYAL_PURPLE';

  if (isShopWallpaperActive && shopWallpaperUrl) {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden bg-[#070A10]"
      >
        <img
          src={shopWallpaperUrl}
          alt=""
          loading="eager"
          decoding="async"
          onError={() => setShopWallpaperFailed(true)}
          className="absolute inset-0 w-full h-full object-cover object-center"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 80% 62% at 50% 38%, rgba(7, 10, 16, 0.22) 0%, rgba(7, 10, 16, 0.46) 68%, rgba(7, 10, 16, 0.72) 100%)',
          }}
        />
        <div
          className="absolute inset-x-0 top-0 h-32"
          style={{
            background: 'linear-gradient(180deg, rgba(7, 10, 16, 0.74) 0%, rgba(7, 10, 16, 0) 100%)',
          }}
        />
        <div
          className="absolute inset-x-0 bottom-0 h-56"
          style={{
            background:
              'linear-gradient(0deg, rgba(7, 10, 16, 0.88) 0%, rgba(7, 10, 16, 0.36) 60%, rgba(7, 10, 16, 0) 100%)',
          }}
        />
      </div>
    );
  }

  if (isCustomActive && customAssetUrl) {
    const posX = Math.max(0, Math.min(100, background?.cropPositionX ?? 50));
    const posY = Math.max(0, Math.min(100, background?.cropPositionY ?? 50));
    const zoom = Math.max(1, Math.min(2.5, background?.cropZoom ?? 1));

    return (
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden bg-[#070A10]"
      >
        <img
          src={customAssetUrl}
          alt=""
          loading="eager"
          decoding="async"
          onError={() => setCustomFailed(true)}
          className="absolute inset-0 w-full h-full object-cover will-change-transform"
          style={{
            objectPosition: `${posX}% ${posY}%`,
            transform: zoom > 1 ? `scale(${zoom})` : undefined,
            transformOrigin: `${posX}% ${posY}%`,
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 80% 62% at 50% 38%, rgba(7, 10, 16, 0.24) 0%, rgba(7, 10, 16, 0.48) 68%, rgba(7, 10, 16, 0.72) 100%)',
          }}
        />
        <div
          className="absolute inset-x-0 top-0 h-32"
          style={{
            background: 'linear-gradient(180deg, rgba(7, 10, 16, 0.72) 0%, rgba(7, 10, 16, 0) 100%)',
          }}
        />
        <div
          className="absolute inset-x-0 bottom-0 h-56"
          style={{
            background: 'linear-gradient(0deg, rgba(7, 10, 16, 0.86) 0%, rgba(7, 10, 16, 0.35) 60%, rgba(7, 10, 16, 0) 100%)',
          }}
        />
      </div>
    );
  }

  if (preset === 'NEON_NIGHT_LOUNGE') {
    return (
      <div aria-hidden="true" className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden bg-[#070614]">
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 75% 48% at 18% 16%, rgba(168, 85, 247, 0.36) 0%, rgba(88, 28, 135, 0.12) 52%, transparent 78%), radial-gradient(ellipse 70% 50% at 84% 22%, rgba(34, 211, 238, 0.3) 0%, rgba(14, 116, 144, 0.1) 54%, transparent 78%), radial-gradient(ellipse 85% 55% at 50% 88%, rgba(236, 72, 153, 0.2) 0%, rgba(7, 6, 20, 0.94) 70%)',
          }}
        />
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[135%] h-72 rounded-[100%] border border-cyan-400/20 opacity-70" style={{ boxShadow: '0 0 70px rgba(34,211,238,0.18), inset 0 0 60px rgba(168,85,247,0.16)' }} />
        <div className="absolute inset-x-0 bottom-0 h-56" style={{ background: 'linear-gradient(0deg, rgba(7,6,18,0.92) 0%, rgba(13,10,32,0.45) 55%, transparent 100%)' }} />
        <div className="absolute inset-0 overflow-hidden">
          {SPARKLE_PARTICLES.map((p, idx) => (
            <span
              key={idx}
              className="rivo-sparkle-particle absolute rounded-full"
              style={{
                left: p.left,
                top: p.top,
                width: `${p.size}px`,
                height: `${p.size}px`,
                background: idx % 2 === 0
                  ? 'radial-gradient(circle, #FFFFFF 0%, #22D3EE 55%, transparent 100%)'
                  : 'radial-gradient(circle, #FFFFFF 0%, #C084FC 55%, transparent 100%)',
                animationDelay: p.delay,
                animationDuration: p.duration,
              }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (preset === 'LUXURY_PENTHOUSE') {
    return (
      <div aria-hidden="true" className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden bg-[#0A0806]">
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 74% 46% at 50% 8%, rgba(245, 158, 11, 0.34) 0%, rgba(180, 83, 9, 0.14) 50%, transparent 78%), radial-gradient(ellipse 60% 60% at 10% 42%, rgba(251, 191, 36, 0.16) 0%, transparent 70%), radial-gradient(ellipse 60% 60% at 90% 42%, rgba(251, 191, 36, 0.16) 0%, transparent 70%), linear-gradient(180deg, #171109 0%, #0C0907 52%, #070504 100%)',
          }}
        />
        {/* Penthouse skyline glass window vertical mullions */}
        <div className="absolute inset-x-0 top-0 h-56 opacity-20" style={{ backgroundImage: 'repeating-linear-gradient(90deg, rgba(251,191,36,0.35) 0 1px, transparent 1px 68px)' }} />
        <div className="absolute inset-x-0 bottom-0 h-56" style={{ background: 'linear-gradient(0deg, rgba(7,5,4,0.94) 0%, rgba(24,17,8,0.45) 55%, transparent 100%)' }} />
        <div className="absolute inset-0 overflow-hidden">
          {SPARKLE_PARTICLES.map((p, idx) => (
            <span
              key={idx}
              className="rivo-sparkle-particle absolute rounded-full"
              style={{
                left: p.left,
                top: p.top,
                width: `${p.size}px`,
                height: `${p.size}px`,
                background: 'radial-gradient(circle, #FEF3C7 0%, #F59E0B 58%, transparent 100%)',
                animationDelay: p.delay,
                animationDuration: p.duration,
              }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (preset === 'STARRY_SKY') {
    return (
      <div aria-hidden="true" className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden bg-[#040714]">
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 80% 55% at 50% 18%, rgba(99, 102, 241, 0.34) 0%, rgba(49, 46, 129, 0.16) 52%, transparent 80%), radial-gradient(ellipse 65% 50% at 80% 30%, rgba(129, 140, 248, 0.25) 0%, transparent 72%), linear-gradient(180deg, #040714 0%, #0A1130 55%, #050816 100%)',
          }}
        />
        <div className="absolute inset-0 overflow-hidden">
          {SPARKLE_PARTICLES.map((p, idx) => (
            <span
              key={idx}
              className="rivo-sparkle-particle absolute rounded-full"
              style={{
                left: p.left,
                top: p.top,
                width: `${p.size + 0.6}px`,
                height: `${p.size + 0.6}px`,
                background: 'radial-gradient(circle, #FFFFFF 0%, #A5B4FC 55%, transparent 100%)',
                boxShadow: '0 0 8px rgba(165,180,252,0.8)',
                animationDelay: p.delay,
                animationDuration: p.duration,
              }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (preset === 'GARDEN') {
    return (
      <div aria-hidden="true" className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden bg-[#05120E]">
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 75% 48% at 50% 15%, rgba(52, 211, 153, 0.28) 0%, rgba(6, 95, 70, 0.14) 55%, transparent 80%), radial-gradient(ellipse 65% 55% at 15% 75%, rgba(16, 185, 129, 0.22) 0%, transparent 70%), radial-gradient(ellipse 65% 55% at 88% 72%, rgba(45, 212, 191, 0.18) 0%, transparent 72%), linear-gradient(180deg, #061812 0%, #0A251D 52%, #05110E 100%)',
          }}
        />
        <div className="absolute inset-0 overflow-hidden">
          {SPARKLE_PARTICLES.map((p, idx) => (
            <span
              key={idx}
              className="rivo-sparkle-particle absolute rounded-full"
              style={{
                left: p.left,
                top: p.top,
                width: `${p.size + 0.5}px`,
                height: `${p.size + 0.5}px`,
                background: 'radial-gradient(circle, #ECFDF5 0%, #34D399 55%, transparent 100%)',
                boxShadow: '0 0 8px rgba(52,211,153,0.75)',
                animationDelay: p.delay,
                animationDuration: p.duration,
              }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (preset === 'COZY_CAFE') {
    return (
      <div aria-hidden="true" className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden bg-[#120A07]">
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 72% 45% at 30% 16%, rgba(251, 146, 60, 0.3) 0%, rgba(154, 52, 18, 0.14) 52%, transparent 78%), radial-gradient(ellipse 68% 45% at 75% 22%, rgba(245, 158, 11, 0.25) 0%, transparent 75%), linear-gradient(180deg, #1E110B 0%, #160D09 55%, #0D0705 100%)',
          }}
        />
        <div className="absolute inset-0 overflow-hidden">
          {SPARKLE_PARTICLES.map((p, idx) => (
            <span
              key={idx}
              className="rivo-sparkle-particle absolute rounded-full"
              style={{
                left: p.left,
                top: p.top,
                width: `${p.size}px`,
                height: `${p.size}px`,
                background: 'radial-gradient(circle, #FFEDD5 0%, #FB923C 58%, transparent 100%)',
                animationDelay: p.delay,
                animationDuration: p.duration,
              }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (preset === 'NEON_BLUE_GALAXY') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden bg-[#040915]"
      >
        {/* Cosmic Nebula Ribbons */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 72% 48% at 22% 18%, rgba(8, 127, 255, 0.42) 0%, rgba(8, 127, 255, 0.08) 54%, transparent 78%), radial-gradient(ellipse 68% 52% at 82% 24%, rgba(56, 182, 255, 0.36) 0%, rgba(19, 68, 168, 0.14) 55%, transparent 80%), radial-gradient(ellipse 85% 58% at 50% 82%, rgba(8, 70, 178, 0.34) 0%, rgba(5, 13, 30, 0.92) 72%)',
          }}
        />
        {/* Metallic Silver & Sapphire Celestial Arc */}
        <div
          className="absolute -top-28 left-1/2 -translate-x-1/2 w-[140%] max-w-[980px] h-80 rounded-[100%] border border-[#38B6FF]/25 opacity-60"
          style={{
            boxShadow: 'inset 0 0 80px rgba(56, 182, 255, 0.18), 0 0 60px rgba(8, 127, 255, 0.22)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(4, 9, 21, 0.65) 0%, rgba(4, 9, 21, 0.18) 42%, rgba(4, 9, 21, 0.85) 100%)',
          }}
        />
        {/* Electric Silver Stardust Particles */}
        <div className="absolute inset-0 overflow-hidden">
          {SPARKLE_PARTICLES.map((p, idx) => (
            <span
              key={idx}
              className="rivo-sparkle-particle absolute rounded-full"
              style={{
                left: p.left,
                top: p.top,
                width: `${p.size}px`,
                height: `${p.size}px`,
                background:
                  'radial-gradient(circle, #FFFFFF 0%, #38B6FF 55%, rgba(56,182,255,0) 100%)',
                animationDelay: p.delay,
                animationDuration: p.duration,
              }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (preset === 'BLACK_GOLD_ROYAL') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden bg-[#08070B]"
      >
        {/* Obsidian & Burnished Royal Gold Palace Glow */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 68% 42% at 50% 6%, rgba(236, 192, 96, 0.32) 0%, rgba(176, 126, 38, 0.12) 48%, transparent 78%), radial-gradient(ellipse 55% 65% at 6% 35%, rgba(196, 144, 46, 0.22) 0%, transparent 72%), radial-gradient(ellipse 55% 65% at 94% 35%, rgba(196, 144, 46, 0.22) 0%, transparent 72%), linear-gradient(180deg, #110E0A 0%, #09080C 52%, #060507 100%)',
          }}
        />
        {/* Subtle Gold Filigree Framing Columns */}
        <div
          className="absolute inset-y-0 left-0 w-16 sm:w-28 opacity-40"
          style={{
            background:
              'linear-gradient(90deg, rgba(212, 161, 67, 0.26) 0%, rgba(212, 161, 67, 0.04) 55%, transparent 100%)',
          }}
        />
        <div
          className="absolute inset-y-0 right-0 w-16 sm:w-28 opacity-40"
          style={{
            background:
              'linear-gradient(270deg, rgba(212, 161, 67, 0.26) 0%, rgba(212, 161, 67, 0.04) 55%, transparent 100%)',
          }}
        />
        <div
          className="absolute inset-x-0 top-0 h-36"
          style={{
            background:
              'linear-gradient(180deg, rgba(8, 7, 11, 0.72) 0%, rgba(230, 188, 99, 0.08) 55%, transparent 100%)',
          }}
        />
        <div
          className="absolute inset-x-0 bottom-0 h-56"
          style={{
            background:
              'linear-gradient(0deg, rgba(6, 5, 8, 0.92) 0%, rgba(18, 13, 8, 0.45) 58%, transparent 100%)',
          }}
        />
        {/* Warm Champagne Gold Shimmer Particles */}
        <div className="absolute inset-0 overflow-hidden">
          {SPARKLE_PARTICLES.map((p, idx) => (
            <span
              key={idx}
              className="rivo-sparkle-particle absolute rounded-full"
              style={{
                left: p.left,
                top: p.top,
                width: `${p.size}px`,
                height: `${p.size}px`,
                background:
                  'radial-gradient(circle, #FFF8DC 0%, #E6BC63 58%, rgba(230,188,99,0) 100%)',
                animationDelay: p.delay,
                animationDuration: p.duration,
              }}
            />
          ))}
        </div>
      </div>
    );
  }

  // Default: ROYAL_PURPLE — Signature Deep Purple, Burgundy & Golden Chandelier Luxury Theme
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden bg-gradient-to-b from-[#23092C] via-[#340B29] to-[#17061C]"
    >
      {/* Responsive Full-Bleed Luxury Room Artwork (Portrait on mobile, Wide on md+) */}
      {!portraitFailed && (
        <img
          src={RIVO_ASSETS.luxuryRoomPortrait}
          alt=""
          referrerPolicy="no-referrer"
          loading="eager"
          decoding="async"
          onError={() => setPortraitFailed(true)}
          className="md:hidden absolute inset-0 w-full h-full object-cover object-center opacity-95"
        />
      )}
      {!wideFailed && (
        <img
          src={RIVO_ASSETS.luxuryRoomWide}
          alt=""
          referrerPolicy="no-referrer"
          loading="eager"
          decoding="async"
          onError={() => setWideFailed(true)}
          className="hidden md:block absolute inset-0 w-full h-full object-cover object-center opacity-95"
        />
      )}

      {/* Measured Contrast Scrim — preserves curtains, chandeliers, champagne glow while ensuring crisp UI legibility */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 76% 58% at 50% 34%, rgba(36, 9, 44, 0.24) 0%, rgba(24, 6, 30, 0.48) 66%, rgba(13, 3, 19, 0.74) 100%)',
        }}
      />

      {/* Luxury Purple-Burgundy Velvet Curtain Framing Folds (Left & Right) */}
      <div
        className="absolute inset-y-0 left-0 w-16 sm:w-28 opacity-75"
        style={{
          background:
            'linear-gradient(90deg, rgba(46, 8, 44, 0.85) 0%, rgba(84, 15, 56, 0.42) 48%, rgba(217, 164, 65, 0.08) 76%, transparent 100%)',
        }}
      />
      <div
        className="absolute inset-y-0 right-0 w-16 sm:w-28 opacity-75"
        style={{
          background:
            'linear-gradient(270deg, rgba(46, 8, 44, 0.85) 0%, rgba(84, 15, 56, 0.42) 48%, rgba(217, 164, 65, 0.08) 76%, transparent 100%)',
        }}
      />

      {/* Golden Hanging Pendant Lights & Ornate Canopy Filigree */}
      <svg
        viewBox="0 0 420 110"
        preserveAspectRatio="none"
        className="absolute inset-x-0 top-12 w-full h-24 sm:h-28 opacity-70"
      >
        <defs>
          <radialGradient id="rivoGoldBulb" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFF8D6" stopOpacity="1" />
            <stop offset="45%" stopColor="#F6C860" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#F6C860" stopOpacity="0" />
          </radialGradient>
        </defs>
        {/* Decorative golden drapery swag lines */}
        <path
          d="M0 10 Q105 42 210 14 Q315 42 420 10"
          fill="none"
          stroke="#F4C96B"
          strokeOpacity="0.32"
          strokeWidth="1.2"
        />
        {[
          { x: 38, y: 52 },
          { x: 96, y: 36 },
          { x: 210, y: 46 },
          { x: 324, y: 36 },
          { x: 382, y: 52 },
        ].map((lamp, idx) => (
          <g key={idx}>
            <line
              x1={lamp.x}
              y1="0"
              x2={lamp.x}
              y2={lamp.y - 6}
              stroke="#E7BC63"
              strokeOpacity="0.45"
              strokeWidth="1"
            />
            <circle cx={lamp.x} cy={lamp.y} r="13" fill="url(#rivoGoldBulb)" />
            <circle cx={lamp.x} cy={lamp.y} r="2.6" fill="#FFF9DE" />
          </g>
        ))}
      </svg>

      {/* Subtle Warm Golden Chandelier Top Wash & Lower Burgundy Champagne Glow */}
      <div
        className="absolute inset-x-0 top-0 h-44"
        style={{
          background:
            'linear-gradient(180deg, rgba(22, 6, 28, 0.68) 0%, rgba(236, 185, 76, 0.14) 50%, rgba(0, 0, 0, 0) 100%)',
        }}
      />
      <div
        className="absolute inset-x-0 bottom-0 h-60"
        style={{
          background:
            'linear-gradient(0deg, rgba(13, 3, 18, 0.88) 0%, rgba(44, 10, 38, 0.42) 55%, rgba(0, 0, 0, 0) 100%)',
        }}
      />

      {/* Ambient Champagne Bottle & Flutes Silhouette Accent (Lower Sides, Non-Intrusive) */}
      <svg
        viewBox="0 0 120 140"
        className="absolute left-2 sm:left-5 bottom-20 w-16 sm:w-24 h-20 sm:h-28 opacity-28"
      >
        <path
          d="M34 16 h10 v18 c0 8 9 14 9 26 v62 h-28 v-62 c0 -12 9 -18 9 -26 z"
          fill="#EBC066"
          fillOpacity="0.45"
          stroke="#FCE3A1"
          strokeWidth="1.2"
        />
        <path
          d="M72 48 h20 l-4 32 c-1 7 -11 7 -12 0 z M82 85 v32 M71 118 h22"
          fill="none"
          stroke="#FCE3A1"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
      <svg
        viewBox="0 0 120 140"
        className="absolute right-2 sm:right-5 bottom-20 w-16 sm:w-24 h-20 sm:h-28 opacity-25 -scale-x-100"
      >
        <path
          d="M34 16 h10 v18 c0 8 9 14 9 26 v62 h-28 v-62 c0 -12 9 -18 9 -26 z"
          fill="#EBC066"
          fillOpacity="0.4"
          stroke="#FCE3A1"
          strokeWidth="1.2"
        />
        <path
          d="M72 48 h20 l-4 32 c-1 7 -11 7 -12 0 z M82 85 v32 M71 118 h22"
          fill="none"
          stroke="#FCE3A1"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>

      {/* Lightweight Sparkling Gold Particles (Compositor-only, Android-safe) */}
      <div className="absolute inset-0 overflow-hidden">
        {SPARKLE_PARTICLES.map((p, idx) => (
          <span
            key={idx}
            className="rivo-sparkle-particle absolute rounded-full"
            style={{
              left: p.left,
              top: p.top,
              width: `${p.size}px`,
              height: `${p.size}px`,
              background:
                'radial-gradient(circle, #FFF8D6 0%, #F4C96B 55%, rgba(244,201,107,0) 100%)',
              boxShadow: '0 0 6px rgba(252, 227, 161, 0.7)',
              animationDelay: p.delay,
              animationDuration: p.duration,
            }}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Animated Heartbeat Connection between active speakers (or Host & Partner).
 * Pure lightweight SVG + compositor animations, strictly pointer-events-none.
 */
export function ActiveSpeakersHeartbeat({
  variant = 'inline',
  label,
  speakerNames,
  active = true,
}: {
  variant?: 'inline' | 'ribbon';
  label?: string;
  speakerNames?: string[];
  active?: boolean;
}) {
  if (variant === 'inline') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none select-none flex flex-col items-center justify-center shrink-0 px-1"
      >
        <div className="relative flex items-center justify-center w-20 sm:w-28 h-8">
          <svg
            viewBox="0 0 120 32"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="w-full h-full overflow-visible"
          >
            <defs>
              <linearGradient id="rivoHeartGoldRose" x1="0%" y1="50%" x2="100%" y2="50%">
                <stop offset="0%" stopColor="#F6D482" stopOpacity="0.25" />
                <stop offset="35%" stopColor="#FF7AA2" stopOpacity="0.95" />
                <stop offset="50%" stopColor="#FFE4A3" stopOpacity="1" />
                <stop offset="65%" stopColor="#FF7AA2" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#F6D482" stopOpacity="0.25" />
              </linearGradient>
            </defs>
            <path
              d="M2 16 H32 L40 16 L46 6 L53 26 L60 11 L66 21 L72 16 H118"
              stroke="rgba(246, 212, 130, 0.34)"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {active && (
              <path
                d="M2 16 H32 L40 16 L46 6 L53 26 L60 11 L66 21 L72 16 H118"
                stroke="url(#rivoHeartGoldRose)"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="rivo-heartbeat-ecg"
              />
            )}
          </svg>
          <span
            className={`absolute flex items-center justify-center w-6 h-6 rounded-full bg-[#2A0A26]/92 border border-[#F6D482]/75 shadow-[0_0_12px_rgba(255,122,162,0.45)] ${
              active ? 'rivo-heartbeat-icon' : 'opacity-80'
            }`}
          >
            <Heart className="w-3.5 h-3.5 text-[#FF7AA2] fill-[#FF7AA2]" />
          </span>
        </div>
        {label && (
          <span className="text-[10px] font-semibold tracking-wide text-[#FCE3A1] drop-shadow-sm whitespace-nowrap">
            {label}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      aria-live="polite"
      className="pointer-events-none select-none max-w-md mx-auto flex items-center justify-center gap-2.5 px-3.5 py-1.5 rounded-full bg-[#1C0721]/78 border border-[#F6D482]/45 shadow-[0_0_18px_rgba(246,212,130,0.22)]"
    >
      <span className="text-[11px] font-medium text-[#FCE3A1] truncate max-w-[105px]">
        {speakerNames?.[0] || 'Speaker'}
      </span>
      <div className="relative flex items-center justify-center w-24 h-6 shrink-0">
        <svg viewBox="0 0 96 24" fill="none" className="w-full h-full">
          <path
            d="M2 12 H24 L31 12 L37 4 L43 20 L49 8 L55 16 L61 12 H94"
            stroke="rgba(246,212,130,0.32)"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {active && (
            <path
              d="M2 12 H24 L31 12 L37 4 L43 20 L49 8 L55 16 L61 12 H94"
              stroke="#FF86AA"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="rivo-heartbeat-ecg"
            />
          )}
        </svg>
        <Heart
          className={`absolute w-3.5 h-3.5 text-[#FF7AA2] fill-[#FF7AA2] ${
            active ? 'rivo-heartbeat-icon' : 'opacity-75'
          }`}
        />
      </div>
      <span className="text-[11px] font-medium text-[#FCE3A1] truncate max-w-[105px]">
        {speakerNames?.[1] || 'Speaker'}
      </span>
      {speakerNames && speakerNames.length > 2 && (
        <span className="text-[10px] font-mono-num text-[#E9C98A]">
          +{speakerNames.length - 2}
        </span>
      )}
    </div>
  );
}
