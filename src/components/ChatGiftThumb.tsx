import React, { useEffect, useMemo, useState } from 'react';
import { resolveGiftCatalogSpec } from '../config/giftsConfig';
import { getGiftArtwork } from './RivoBrand';
import { useProcessedGiftImage } from '../lib/giftTransparency';

interface ChatGiftThumbProps {
  giftId?: string | null;
  giftName: string;
  giftImageUrl?: string | null;
  giftIconKey?: string | null;
  sizeClass?: string;
}

/**
 * Safe chat-card gift thumbnail:
 * - Resolves to `/assets/gifts/{id}.webp` via the unified catalog when available.
 * - If the file is missing or fails to load, renders a dark glass tile with the gift
 *   name centered inside (NEVER a broken image icon or clipped alt text).
 */
export function ChatGiftThumb({
  giftId,
  giftName,
  giftImageUrl,
  giftIconKey,
  sizeClass = 'w-10 h-10',
}: ChatGiftThumbProps) {
  const [imgError, setImgError] = useState(false);

  const resolvedUrl = useMemo(() => {
    const spec = resolveGiftCatalogSpec({
      id: giftId || undefined,
      iconKey: giftIconKey || undefined,
      name: giftName,
    });
    if (spec?.file) return spec.file;
    if (giftImageUrl && !giftImageUrl.endsWith('.png')) return giftImageUrl;
    const mapped = getGiftArtwork(giftIconKey || giftId || giftName, giftName);
    if (mapped) return mapped;
    return giftImageUrl || null;
  }, [giftId, giftName, giftImageUrl, giftIconKey]);

  useEffect(() => {
    setImgError(false);
  }, [resolvedUrl]);

  const { resolvedSrc, failed } = useProcessedGiftImage(resolvedUrl);

  if (!resolvedSrc || failed || imgError) {
    return (
      <div
        role="img"
        aria-label={giftName}
        className={`${sizeClass} rounded-xl bg-[#140A24]/92 border border-white/18 backdrop-blur-md flex items-center justify-center p-1 shrink-0 overflow-hidden shadow-inner`}
      >
        <span className="text-[8px] font-bold text-white/90 text-center leading-[1.1] line-clamp-2 break-words">
          {giftName}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-xl bg-black/25 border border-[#F5C451]/35 flex items-center justify-center p-0.5 shrink-0 overflow-hidden`}
    >
      <img
        src={resolvedSrc}
        alt=""
        aria-label={giftName}
        onError={() => setImgError(true)}
        className="w-full h-full object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
      />
    </div>
  );
}
