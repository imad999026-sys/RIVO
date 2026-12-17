import React, { useEffect, useState } from 'react';
import {
  getMappedGameAsset,
  getMappedGiftAsset,
} from '../config/assetMap';
import { resolveGiftCatalogSpec } from '../config/giftsConfig';
import { useProcessedGiftImage } from '../lib/giftTransparency';
import { RelationshipTagIconSvg } from './RelationshipTagIconSvg';

/**
 * Full-bleed WebP thumbnail for all 8 Play Together games (hero 1200x600 or card 800x1000).
 * Displays a smooth skeleton shimmer while loading and a clean dark-glass title fallback on error.
 */
export function GameThumbnailArt({
  gameId,
  variant = 'card',
  alt,
  priority = false,
  className = '',
}: {
  gameId: string;
  variant?: 'card' | 'hero';
  alt: string;
  priority?: boolean;
  className?: string;
}) {
  const mappedPath = getMappedGameAsset(gameId, variant);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(!mappedPath);

  useEffect(() => {
    setLoaded(false);
    setFailed(!mappedPath);
  }, [gameId, variant, mappedPath]);

  const width = variant === 'hero' ? 1200 : 800;
  const height = variant === 'hero' ? 600 : 1000;

  if (failed || !mappedPath) {
    return (
      <div
        className={`absolute inset-0 w-full h-full bg-gradient-to-br from-[#132036] via-[#0C1526] to-[#070B14] flex items-center justify-center p-4 ${className}`}
      >
        <span className="text-sm sm:text-base font-display font-black text-white/75 tracking-tight text-center">
          {alt}
        </span>
      </div>
    );
  }

  return (
    <>
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 w-full h-full rivo-skeleton-shimmer"
        />
      )}
      <img
        src={mappedPath}
        alt={alt}
        width={width}
        height={height}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-300 ${
          loaded ? 'opacity-100' : 'opacity-0'
        } ${className}`}
      />
    </>
  );
}

/**
 * Clean dark glass placeholder tile used ONLY when a gift image file is missing or fails to load.
 * Never shows a broken image icon, cut alt text, or solid white box.
 */
export function GiftGlassPlaceholder({
  label,
  className = 'w-full h-full',
}: {
  label?: string;
  className?: string;
}) {
  const safeLabel = (label || 'Gift').trim() || 'Gift';
  return (
    <div
      role="img"
      aria-label={safeLabel}
      className={`flex items-center justify-center rounded-xl bg-[#140A24]/92 backdrop-blur-md border border-white/18 px-1.5 py-1 text-center shadow-inner overflow-hidden ${className}`}
    >
      <span className="text-[9px] leading-[1.15] font-semibold text-white/90 line-clamp-2 break-words">
        {safeLabel}
      </span>
    </div>
  );
}

export function GiftArtworkView({
  gift,
  giftId,
  giftName,
  imageUrl,
  iconKey,
  relationshipTagId,
  className = 'w-12 h-12',
  eager = false,
}: {
  gift?: {
    id?: string;
    name?: string;
    imageUrl?: string | null;
    iconKey?: string;
    accentColor?: string;
    relationshipTagId?: string | null;
  };
  giftId?: string;
  giftName?: string;
  imageUrl?: string | null;
  iconKey?: string;
  accentColor?: string;
  relationshipTagId?: string | null;
  className?: string;
  eager?: boolean;
}) {
  const resolvedGiftId = giftId ?? gift?.id;
  const resolvedGiftName = giftName ?? gift?.name ?? 'Gift';
  const resolvedImageUrl = imageUrl ?? gift?.imageUrl;
  const resolvedIconKey = iconKey ?? gift?.iconKey;
  const resolvedRelTagId = relationshipTagId ?? gift?.relationshipTagId;

  // Relationship Tag items (Tags tab) keep their dedicated relationship emblem artwork
  if (resolvedRelTagId || (resolvedGiftId && resolvedGiftId.startsWith('gift_rel_'))) {
    const tagId = resolvedRelTagId || resolvedIconKey || 'buddy';
    return (
      <div className={`flex items-center justify-center ${className}`}>
        <RelationshipTagIconSvg tagId={tagId} className="w-full h-full" />
      </div>
    );
  }

  // Resolve primary WebP artwork path (explicit URL -> mapped path -> unified catalog lookup)
  const catalogSpec = resolveGiftCatalogSpec({
    id: resolvedGiftId,
    iconKey: resolvedIconKey,
    name: resolvedGiftName,
  });
  const mappedPath = resolvedGiftId ? getMappedGiftAsset(resolvedGiftId) : null;
  const rawUrl =
    (resolvedImageUrl && !resolvedImageUrl.endsWith('.png') ? resolvedImageUrl : null) ||
    mappedPath ||
    catalogSpec?.file ||
    resolvedImageUrl ||
    null;

  const { resolvedSrc, failed } = useProcessedGiftImage(rawUrl);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [rawUrl, resolvedSrc]);

  if (!rawUrl || failed || imgError || !resolvedSrc) {
    return <GiftGlassPlaceholder label={resolvedGiftName} className={className} />;
  }

  return (
    <img
      src={resolvedSrc}
      alt={resolvedGiftName}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      onError={() => setImgError(true)}
      className={`object-contain select-none bg-transparent ${className}`}
    />
  );
}
