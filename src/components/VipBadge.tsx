import React, { useEffect, useState } from 'react';
import {
  getEffectiveVipBadgeCalibration,
  subscribeVipBadgeCalibration,
  type VipBadgeCalibrationEntry,
} from '../config/vipBadgeCalibration';

export type VipBadgeSizePreset = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const PRESET_TO_PX: Record<VipBadgeSizePreset, number> = {
  xs: 24,
  sm: 28,
  md: 36,
  lg: 44,
  xl: 56,
};

export interface VipBadgeProps {
  /** Active VIP level (1–15). Values <= 0 render nothing. */
  level: number;
  /** Rendered badge size in px (e.g. 24, 32, 40, 56) or preset ('xs' | 'sm' | 'md' | 'lg' | 'xl'). */
  size?: number | VipBadgeSizePreset;
  /** Optional explicit guard: if false, badge is hidden (active purchased VIP only). */
  active?: boolean;
  /** Optional live calibration override (used by Developer VIP badge calibration). */
  overrideCalibration?: Partial<Pick<VipBadgeCalibrationEntry, 'offsetX' | 'offsetY' | 'scale'>> | null;
  className?: string;
}

function getMetallicPlatePalette(level: number): {
  background: string;
  borderColor: string;
  glow: string;
} {
  if (level >= 13) {
    // Imperial Royal Gold & Amethyst
    return {
      background:
        'linear-gradient(180deg, #FFF3B0 0%, #F5B82E 38%, #A65E00 72%, #5A2875 100%)',
      borderColor: 'rgba(255, 241, 184, 0.92)',
      glow: '0 1px 4px rgba(0, 0, 0, 0.9), 0 0 6px rgba(245, 196, 81, 0.55)',
    };
  }
  if (level >= 9) {
    // Sovereign Gold
    return {
      background:
        'linear-gradient(180deg, #FFF0A8 0%, #F0B429 45%, #9B5D08 100%)',
      borderColor: 'rgba(255, 232, 160, 0.88)',
      glow: '0 1px 4px rgba(0, 0, 0, 0.88), 0 0 5px rgba(245, 196, 81, 0.42)',
    };
  }
  if (level >= 5) {
    // Sapphire & Gold Steel
    return {
      background:
        'linear-gradient(180deg, #CFEAFF 0%, #2C88FF 45%, #12367A 100%)',
      borderColor: 'rgba(202, 234, 255, 0.85)',
      glow: '0 1px 4px rgba(0, 0, 0, 0.88), 0 0 5px rgba(56, 182, 255, 0.4)',
    };
  }
  // Brushed Platinum / Cobalt Steel (VIP 1–4)
  return {
    background:
      'linear-gradient(180deg, #EEF4FA 0%, #8FA3BE 48%, #3A4B66 100%)',
    borderColor: 'rgba(226, 236, 248, 0.82)',
    glow: '0 1px 3px rgba(0, 0, 0, 0.85)',
  };
}

/**
 * Single unified VIP badge component used everywhere in RIVO.
 * Draws the VIP emblem image and stamps the level number directly ON a small
 * metallic plate overlapping the badge's lower edge, eliminating any separate
 * "VIP N" chip or text.
 */
export const VipBadge: React.FC<VipBadgeProps> = ({
  level,
  size = 32,
  active = true,
  overrideCalibration = null,
  className = '',
}) => {
  const [calVersion, setCalVersion] = useState(0);
  const [srcFallbackStep, setSrcFallbackStep] = useState(0);

  useEffect(() => {
    return subscribeVipBadgeCalibration(() => {
      setCalVersion((v) => v + 1);
    });
  }, []);

  const numericLevel = Math.floor(Number(level) || 0);
  useEffect(() => {
    setSrcFallbackStep(0);
  }, [numericLevel]);

  if (!active || numericLevel < 1) return null;

  const clamped = Math.min(15, numericLevel);
  const pxSize =
    typeof size === 'number'
      ? Math.max(18, Math.round(size))
      : PRESET_TO_PX[size] ?? 32;

  // Read reactive calibration entry (re-evaluated on calVersion bump)
  void calVersion;
  const baseCal = getEffectiveVipBadgeCalibration(clamped);
  const offsetX = overrideCalibration?.offsetX ?? baseCal.offsetX;
  const offsetY = overrideCalibration?.offsetY ?? baseCal.offsetY;
  const scale = Math.max(0.6, Math.min(1.5, overrideCalibration?.scale ?? baseCal.scale));

  const candidateSrcs = [
    `/assets/badges/vip/vip_${clamped}.png`,
    `/assets/vip/vip_${clamped}.webp`,
    `/assets/vip/vip_${clamped}.png`,
  ];
  const imgSrc = candidateSrcs[Math.min(srcFallbackStep, candidateSrcs.length - 1)];

  // Metallic plate geometry: ~45% badge width, font ~26% badge size (min 9px), bold with dark outline
  const isDoubleDigit = clamped >= 10;
  const plateWidthPx = Math.max(
    isDoubleDigit ? 16 : 13,
    Math.round(pxSize * (isDoubleDigit ? 0.48 : 0.45))
  );
  const plateHeightPx = Math.max(11, Math.round(pxSize * 0.3));
  const fontSizePx = Math.max(9, Math.round(pxSize * 0.26));
  const palette = getMetallicPlatePalette(clamped);

  const shiftX = Math.round(offsetX * pxSize);
  const shiftY = Math.round(offsetY * pxSize);

  return (
    <span
      title={`VIP ${clamped}`}
      aria-label={`VIP ${clamped}`}
      style={{
        width: `${pxSize}px`,
        height: `${pxSize}px`,
      }}
      className={`relative inline-flex items-center justify-center shrink-0 overflow-visible select-none align-middle ${className}`}
    >
      <img
        src={imgSrc}
        alt={`VIP ${clamped}`}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => {
          if (srcFallbackStep < candidateSrcs.length - 1) {
            setSrcFallbackStep((s) => s + 1);
          }
        }}
        className="w-full h-full object-contain block pointer-events-none select-none drop-shadow-[0_2px_5px_rgba(0,0,0,0.55)]"
      />

      {/* Small metallic plate at bottom center overlapping the badge's lower edge */}
      <span
        aria-hidden="true"
        style={{
          minWidth: `${plateWidthPx}px`,
          height: `${plateHeightPx}px`,
          paddingLeft: `${Math.max(2, Math.round(pxSize * 0.05))}px`,
          paddingRight: `${Math.max(2, Math.round(pxSize * 0.05))}px`,
          background: palette.background,
          borderColor: palette.borderColor,
          boxShadow: `${palette.glow}, inset 0 1px 0 rgba(255,255,255,0.68)`,
          transform: `translate(-50%, ${shiftY}px) translateX(${shiftX}px) scale(${scale})`,
          bottom: `${-Math.max(1, Math.round(pxSize * 0.04))}px`,
        }}
        className="pointer-events-none absolute left-1/2 z-10 inline-flex items-center justify-center rounded-[4px] border leading-none"
      >
        <span
          style={{
            fontSize: `${fontSizePx}px`,
            lineHeight: 1,
            textShadow:
              '0 1px 1px #000000, 0 -1px 1px #000000, 1px 0 1px #000000, -1px 0 1px #000000, 0 1px 2px rgba(0,0,0,0.95)',
            WebkitTextStroke: '0.45px rgba(0,0,0,0.9)',
          }}
          className="font-black font-mono-num tabular-nums text-white tracking-tight"
        >
          {clamped}
        </span>
      </span>
    </span>
  );
};

export default VipBadge;
