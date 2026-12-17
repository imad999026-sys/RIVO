import React, { useEffect, useState } from 'react';
import { getRelationshipLinkPalette } from '../config/roomConfig';
import {
  cropPedestalFromTagImage,
  normalizeTagAssetId,
  resolveTagAsset,
} from '../config/tagAssets';

interface RelationshipTagIconSvgProps {
  tagId: string;
  size?: number;
  className?: string;
  /** Seat variant prefers `{id}_seat` or crops pedestals off normal tag images */
  variant?: 'default' | 'seat';
  /** Optional callback fired when an asset is missing or fails to load */
  onImageMissing?: (info: { tagId: string; src: string }) => void;
}

const TAG_DISPLAY_LABEL_MAP: Record<string, string> = {
  buddy: 'Buddy',
  master: 'Master',
  healer: 'Healer',
  friend: 'Friend',
  bro: 'Bro',
  bestie: 'Bestie',
  sis: 'Sis',
  siblings: 'Sis',
  confident: 'Confidant',
  confidant: 'Confidant',
};

export function normalizeRelationshipTagKey(tagId: string): string {
  return normalizeTagAssetId(tagId);
}

export function getRelationshipTagImagePath(
  tagId: string,
  variant: 'default' | 'seat' = 'default'
): string | null {
  return resolveTagAsset(tagId, variant).src;
}

export function getRelationshipTagLabel(tagId: string, fallback?: string): string {
  const key = normalizeTagAssetId(tagId);
  return TAG_DISPLAY_LABEL_MAP[key] || fallback || 'Friend';
}

function GlassTagGlyph({ tagKey, iconSize }: { tagKey: string; iconSize: number }) {
  const commonProps = {
    width: iconSize,
    height: iconSize,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: '#FFFFFF',
    strokeWidth: 1.9,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  };

  switch (tagKey) {
    case 'bro':
      return (
        <svg {...commonProps}>
          <polygon points="12 3 20 9 12 21 4 9" fill="rgba(255,255,255,0.22)" />
          <path d="M4 9h16M9 3l-2 6 5 12 5-12-2-6" />
        </svg>
      );
    case 'bestie':
      return (
        <svg {...commonProps}>
          <path
            d="M12 20.5s-7-4.35-7-9.6A4.4 4.4 0 0 1 12 7.7a4.4 4.4 0 0 1 7 3.2c0 5.25-7 9.6-7 9.6Z"
            fill="rgba(255,255,255,0.24)"
          />
        </svg>
      );
    case 'sis':
    case 'siblings':
      return (
        <svg {...commonProps}>
          <circle cx="9.2" cy="9.2" r="3.2" fill="rgba(255,255,255,0.2)" />
          <circle cx="14.8" cy="9.2" r="3.2" fill="rgba(255,255,255,0.2)" />
          <circle cx="9.2" cy="14.8" r="3.2" fill="rgba(255,255,255,0.2)" />
          <circle cx="14.8" cy="14.8" r="3.2" fill="rgba(255,255,255,0.2)" />
        </svg>
      );
    case 'master':
      return (
        <svg {...commonProps}>
          <path d="M4 17l2-9 6 4 6-4 2 9H4Z" fill="rgba(255,255,255,0.22)" />
        </svg>
      );
    case 'healer':
      return (
        <svg {...commonProps}>
          <path d="M4 13a8 8 0 0 1 16 0" />
          <rect x="4" y="13" width="3.5" height="6" rx="1.5" fill="rgba(255,255,255,0.24)" />
          <rect x="16.5" y="13" width="3.5" height="6" rx="1.5" fill="rgba(255,255,255,0.24)" />
        </svg>
      );
    case 'buddy':
      return (
        <svg {...commonProps}>
          <path d="M12 3l2.5 5.5L20 11l-5.5 2.5L12 19l-2.5-5.5L4 11l5.5-2.5L12 3Z" fill="rgba(255,255,255,0.24)" />
        </svg>
      );
    case 'confident':
    case 'confidant':
      return (
        <svg {...commonProps}>
          <circle cx="12" cy="12" r="7" fill="rgba(255,255,255,0.18)" />
          <path d="M9.5 12.2l1.8 1.8 3.6-3.8" />
        </svg>
      );
    default:
      return (
        <svg {...commonProps}>
          <circle cx="9" cy="12" r="4" fill="rgba(255,255,255,0.2)" />
          <circle cx="15" cy="12" r="4" fill="rgba(255,255,255,0.2)" />
        </svg>
      );
  }
}

/**
 * Small circular frosted glass icon fallback when a 3D tag image is missing.
 * NEVER renders a text pill like "Bestie" or "Bro".
 */
export function RelationshipTagFallbackSvg({
  tagId,
  size = 34,
  className = '',
}: {
  tagId: string;
  size?: number;
  className?: string;
}) {
  const key = normalizeTagAssetId(tagId);
  const label = getRelationshipTagLabel(key);
  const palette = getRelationshipLinkPalette('TAG', key);
  const orbSize = Math.max(24, Math.min(40, Math.round(size * 0.86)));
  const iconSize = Math.max(13, Math.round(orbSize * 0.56));

  return (
    <span
      role="img"
      aria-label={label}
      className={`inline-flex items-center justify-center shrink-0 select-none pointer-events-none rounded-full backdrop-blur-md border border-white/40 ${className}`}
      style={{
        width: `${orbSize}px`,
        height: `${orbSize}px`,
        background: `radial-gradient(circle at 30% 25%, rgba(255,255,255,0.42) 0%, ${palette.glowRgba} 56%, rgba(15,23,42,0.45) 100%)`,
        boxShadow: `inset 0 1px 1.5px rgba(255,255,255,0.65), 0 3px 10px rgba(0,0,0,0.35), 0 0 10px ${palette.glowRgba}`,
      }}
    >
      <GlassTagGlyph tagKey={key} iconSize={iconSize} />
    </span>
  );
}

/**
 * Renders the real 3D relationship tag artwork from `tagAssets` (`/assets/tags/{id}.webp`
 * or `/assets/tags/{id}_seat.webp` / pedestal-cropped for seats).
 * When an asset is missing or fails to load, renders a small circular frosted glass icon
 * — NEVER a text pill.
 */
export const RelationshipTagIconSvg: React.FC<RelationshipTagIconSvgProps> = ({
  tagId,
  size = 38,
  className = '',
  variant = 'default',
  onImageMissing,
}) => {
  const resolved = resolveTagAsset(tagId, variant);
  const label = getRelationshipTagLabel(resolved.id);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [croppedSrc, setCroppedSrc] = useState<string | null>(null);

  useEffect(() => {
    setFailedSrc(null);
    setCroppedSrc(null);
    if (!resolved.src) {
      onImageMissing?.({ tagId: resolved.id, src: resolved.expectedPath });
      return;
    }
    if (!resolved.needsPedestalCrop) return;
    let cancelled = false;
    void cropPedestalFromTagImage(resolved.src).then((out) => {
      if (!cancelled) setCroppedSrc(out);
    });
    return () => {
      cancelled = true;
    };
  }, [resolved.id, resolved.src, resolved.expectedPath, resolved.needsPedestalCrop]);

  if (!resolved.src || failedSrc === resolved.src) {
    return <RelationshipTagFallbackSvg tagId={resolved.id} size={size} className={className} />;
  }

  const displaySrc = resolved.needsPedestalCrop ? croppedSrc || resolved.src : resolved.src;

  return (
    <img
      src={displaySrc}
      alt={label}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => {
        setFailedSrc(resolved.src);
        onImageMissing?.({ tagId: resolved.id, src: resolved.src || resolved.expectedPath });
      }}
      style={{ width: size, height: size }}
      className={`object-contain bg-transparent shrink-0 select-none pointer-events-none ${className}`}
    />
  );
};
