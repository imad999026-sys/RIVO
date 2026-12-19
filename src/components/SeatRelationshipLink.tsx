import React, { useEffect, useState } from 'react';
import {
  ROOM_SEAT_CONFIG,
  getCpHeartSizePx,
  getRelationshipLinkPalette,
} from '../config/roomConfig';
import { resolveCpHeartAsset } from '../config/tagAssets';
import { BffTagVisualEffects } from './BffTagVisualEffects';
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
 * Clean, transparent floating Relationship Tag (or Lv.1-10 CP Heart) centered between
 * connected neighbor avatars on the seat stage.
 * - Zero ECG / heartbeat waveform lines
 * - Zero pulsing or rectangular background containers
 * - Progressive 10-level BFF visual effects (soft glow -> sparkles -> floating motifs -> wings -> legendary gold)
 * - Only the center emblem itself is tappable (`pointer-events-auto`)
 */
export function SeatRelationshipLink({
  link,
  variant,
  onClick,
  onImageMissing,
}: SeatRelationshipLinkProps) {
  const isCp = link.kind === 'CP';
  const cpLevel = Math.max(1, Math.min(10, Number(link.cpLevel || 1)));
  const tagLevel = Math.max(1, Math.min(10, Number(link.tagLevel || 1)));

  const baseEmblemSize = isCp
    ? getCpHeartSizePx(cpLevel)
    : ROOM_SEAT_CONFIG.tagEmblemSizePx;
  const emblemSize =
    variant === 'extra' ? Math.round(baseEmblemSize * 0.88) : baseEmblemSize;

  return (
    <div
      className="pointer-events-none relative w-full h-12 flex items-center justify-center select-none overflow-visible bg-transparent"
      style={{ minWidth: `${ROOM_SEAT_CONFIG.minNeighborGapPx}px` }}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick?.(link);
        }}
        title={isCp ? `${link.label} · CP Lv.${cpLevel}` : `${link.label} · Lv.${tagLevel}`}
        aria-label={`Open ${link.label} relationship`}
        className="pointer-events-auto relative z-10 flex items-center justify-center cursor-pointer transition-transform duration-150 hover:scale-110 active:scale-95 focus:outline-none bg-transparent border-0 p-0"
      >
        <span className="pointer-events-none relative z-10 flex items-center justify-center bg-transparent">
          {isCp ? (
            <CpHeartArtwork
              cpLevel={cpLevel}
              size={emblemSize}
              onMissing={(src) => onImageMissing?.({ link, src })}
            />
          ) : (
            <BffTagVisualEffects level={tagLevel} tagId={link.tagId} size="seat">
              <RelationshipTagIconSvg
                tagId={link.tagId || 'friend'}
                size={emblemSize}
                variant="seat"
                onImageMissing={({ src }) => onImageMissing?.({ link, src })}
              />
            </BffTagVisualEffects>
          )}
        </span>
      </button>
    </div>
  );
}
