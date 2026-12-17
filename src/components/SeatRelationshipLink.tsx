import React, { useEffect, useState } from 'react';
import {
  ROOM_SEAT_CONFIG,
  getCpHeartSizePx,
  getRelationshipLinkPalette,
} from '../config/roomConfig';
import { resolveCpHeartAsset } from '../config/tagAssets';
import { RelationshipTagIconSvg } from './RelationshipTagIconSvg';
import type { RoomSeatLink } from '../types/rivo';

interface SeatRelationshipLinkProps {
  link: RoomSeatLink;
  /** Top gap spans Seat 1 <-> Seat 2; row spans horizontally adjacent seats in a 4-col row; extra spans adjacent lower seats */
  variant: 'top' | 'row' | 'extra';
  onClick?: (link: RoomSeatLink) => void;
  onImageMissing?: (info: { link: RoomSeatLink; src: string }) => void;
}

function CpHeartFallbackSvg({
  cpLevel = 1,
  size = 36,
}: {
  cpLevel?: number;
  size?: number;
}) {
  const palette = getRelationshipLinkPalette('CP');
  const gradId = `cpHeartFallback_${cpLevel}_${size}`;
  const isRoyal = cpLevel >= 7;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      style={{
        filter: `drop-shadow(0 0 8px ${palette.glowRgba}) drop-shadow(0 2px 6px rgba(0,0,0,0.45))`,
      }}
    >
      <defs>
        <linearGradient id={gradId} x1="5" y1="5" x2="35" y2="35" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={isRoyal ? '#FFF2C2' : palette.light} />
          <stop offset="50%" stopColor={palette.primary} />
          <stop offset="100%" stopColor={palette.secondary} />
        </linearGradient>
      </defs>
      <path
        d="M20 34.5C19.3 34.5 5 25.5 5 14.8C5 9.5 9.1 5.6 14 5.6C16.9 5.6 19 7.1 20 9.1C21 7.1 23.1 5.6 26 5.6C30.9 5.6 35 9.5 35 14.8C35 25.5 20.7 34.5 20 34.5Z"
        fill={`url(#${gradId})`}
        stroke={isRoyal ? '#FDE047' : '#FFE8F0'}
        strokeWidth="1.6"
      />
      <ellipse
        cx="13.8"
        cy="12.8"
        rx="3.4"
        ry="2"
        transform="rotate(-28 13.8 12.8)"
        fill="#FFFFFF"
        fillOpacity="0.65"
      />
      <circle cx="26.5" cy="12" r="1.4" fill="#FFF7D6" fillOpacity="0.9" />
    </svg>
  );
}

function CpHeartArtwork({
  cpLevel = 1,
  size,
  onMissing,
}: {
  cpLevel?: number;
  size: number;
  onMissing?: (src: string) => void;
}) {
  const resolved = resolveCpHeartAsset(cpLevel);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const palette = getRelationshipLinkPalette('CP');

  useEffect(() => {
    setFailedSrc(null);
    if (!resolved.src) {
      onMissing?.(resolved.expectedPath);
    }
  }, [resolved.src, resolved.expectedPath]);

  if (!resolved.src || failedSrc === resolved.src) {
    return <CpHeartFallbackSvg cpLevel={cpLevel} size={size} />;
  }

  return (
    <img
      src={resolved.src}
      alt={`CP Level ${cpLevel}`}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => {
        setFailedSrc(resolved.src);
        onMissing?.(resolved.src || resolved.expectedPath);
      }}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        filter: `drop-shadow(0 0 8px ${palette.glowRgba}) drop-shadow(0 2px 6px rgba(0,0,0,0.4))`,
      }}
      className="object-contain block select-none pointer-events-none"
    />
  );
}

/**
 * Glowing white-and-colored HEARTBEAT (ECG) line + travelling light pulse +
 * floating center Relationship Tag (or Lv.1-10 CP Heart — no ribbon bow or tails)
 * + soft glow + twinkling sparkles.
 *
 * Rendered strictly in the link layer ABOVE frames and BELOW seat names, centered vertically
 * on the avatars' center line, never changing avatar size. Only the center tag/heart itself
 * is tappable (`pointer-events-auto`).
 */
export function SeatRelationshipLink({
  link,
  variant,
  onClick,
  onImageMissing,
}: SeatRelationshipLinkProps) {
  const isCp = link.kind === 'CP';
  const palette = getRelationshipLinkPalette(link.kind, link.tagId);
  const cpLevel = Math.max(1, Math.min(10, Number(link.cpLevel || 1)));

  const baseEmblemSize = isCp
    ? getCpHeartSizePx(cpLevel)
    : ROOM_SEAT_CONFIG.tagEmblemSizePx;
  const emblemSize =
    variant === 'extra' ? Math.round(baseEmblemSize * 0.9) : baseEmblemSize;

  const safeId = link.pairKey.replace(/[^a-zA-Z0-9_-]/g, '_');
  const glowFilterId = `rivoEcgGlow_${safeId}_${variant}`;
  const lineGradId = `rivoEcgGrad_${safeId}_${variant}`;

  // Symmetric ECG heartbeat waveform running from each avatar edge cleanly to the center
  const ecgPath =
    variant === 'top'
      ? 'M 0 24 H 16 L 21 18 L 25 28 L 30 10 L 35 36 L 40 20 L 44 24 H 76 L 80 20 L 85 36 L 90 10 L 95 28 L 99 18 L 104 24 H 120'
      : 'M 0 24 H 10 L 18 11 L 25 35 L 33 17 L 39 24 H 81 L 87 17 L 95 35 L 102 11 L 110 24 H 120';

  return (
    <div
      className="pointer-events-none relative w-full h-12 flex items-center justify-center select-none overflow-visible"
      style={{ minWidth: `${ROOM_SEAT_CONFIG.minNeighborGapPx}px` }}
    >
      {/* Glowing white-and-colored HEARTBEAT (ECG) line + bright travelling pulse */}
      <svg
        width="100%"
        height="48"
        viewBox="0 0 120 48"
        preserveAspectRatio="none"
        fill="none"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full overflow-visible"
      >
        <defs>
          <linearGradient id={lineGradId} x1="0" y1="24" x2="120" y2="24" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={palette.primary} stopOpacity="0.35" />
            <stop offset="20%" stopColor={palette.primary} stopOpacity="0.98" />
            <stop offset="50%" stopColor="#FFFFFF" stopOpacity="1" />
            <stop offset="80%" stopColor={palette.primary} stopOpacity="0.98" />
            <stop offset="100%" stopColor={palette.primary} stopOpacity="0.35" />
          </linearGradient>
          <filter id={glowFilterId} x="-15%" y="-60%" width="130%" height="220%">
            <feGaussianBlur stdDeviation="2.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Colored soft outer glow ECG stroke */}
        <path
          d={ecgPath}
          stroke={palette.primary}
          strokeOpacity="0.9"
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          filter={`url(#${glowFilterId})`}
          className="rivo-seat-link-pulse"
        />

        {/* Crisp white-and-colored ECG core line */}
        <path
          d={ecgPath}
          stroke={`url(#${lineGradId})`}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />

        {/* Bright white light pulse travelling along the ECG waveform */}
        <path
          d={ecgPath}
          stroke="#FFFFFF"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          filter={`url(#${glowFilterId})`}
          className="rivo-ecg-pulse-travel"
        />
      </svg>

      {/* Soft relationship-colored ambient halo behind the floating emblem */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full blur-md rivo-seat-link-pulse"
        style={{
          width: `${Math.round(emblemSize * 1.15)}px`,
          height: `${Math.round(emblemSize * 1.15)}px`,
          background: `radial-gradient(circle, ${palette.glowRgba} 0%, transparent 72%)`,
        }}
      />

      {/* Subtle twinkling sparkles around the center emblem (non-distorting SVG) */}
      <svg
        width="60"
        height="48"
        viewBox="0 0 68 54"
        fill="none"
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-visible"
      >
        <path
          d="M11 10L12.2 13.8L16 15L12.2 16.2L11 20L9.8 16.2L6 15L9.8 13.8L11 10Z"
          fill="#FFFFFF"
          className="rivo-seat-sparkle"
        />
        <path
          d="M57 12L58 15L61 16L58 17L57 20L56 17L53 16L56 15L57 12Z"
          fill={palette.light}
          className="rivo-seat-sparkle-delayed"
        />
        <circle cx="15" cy="40" r="1.7" fill={palette.light} className="rivo-seat-sparkle-delayed" />
        <circle cx="53" cy="39" r="1.5" fill="#FFFFFF" className="rivo-seat-sparkle" />
      </svg>

      {/* ONLY the center tag/heart emblem itself is tappable */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick?.(link);
        }}
        title={link.label}
        aria-label={`Open ${link.label} relationship`}
        className="pointer-events-auto relative z-10 flex items-center justify-center cursor-pointer transition-transform hover:scale-110 active:scale-95 focus:outline-none rivo-seat-emblem-pulse"
      >
        <span className="pointer-events-none relative z-10 flex items-center justify-center">
          {isCp ? (
            <CpHeartArtwork
              cpLevel={cpLevel}
              size={emblemSize}
              onMissing={(src) => onImageMissing?.({ link, src })}
            />
          ) : (
            <span
              className="pointer-events-none inline-flex items-center justify-center"
              style={{ filter: `drop-shadow(0 0 8px ${palette.glowRgba})` }}
            >
              <RelationshipTagIconSvg
                tagId={link.tagId || 'friend'}
                size={emblemSize}
                variant="seat"
                onImageMissing={({ src }) => onImageMissing?.({ link, src })}
              />
            </span>
          )}
        </span>
      </button>
    </div>
  );
}
