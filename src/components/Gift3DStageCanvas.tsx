import React, { useEffect, useRef, useState } from 'react';
import {
  resolveGiftAnimationTier5,
  resolveGiftCatalogSpec,
  type GiftAnimationTier5,
  type GiftMotionKey,
} from '../config/giftsConfig';
import { buildGift3DModel } from '../game3d/gifts/giftModelBuilders';
import { mountGift3DStage, type Gift3DStageController } from '../game3d/gifts/giftStageEngine';
import { GiftArtworkView } from './MappedAssetArt';
import type { GiftAnimationTier, GiftItem } from '../types/rivo';

/**
 * Resolves the canonical motion key for any gift, strictly falling back to 'rose'
 * only when no catalog spec matches.
 */
export function resolveGiftMotionKey(gift: GiftItem): GiftMotionKey {
  const spec = resolveGiftCatalogSpec(gift);
  return spec?.motion || 'rose';
}

/**
 * Single source of truth for gift animation playback duration (ms).
 * Used identically by both live full-screen gift playback and gift preview.
 */
export function resolveGiftStageDurationMs(
  gift: GiftItem,
  isShort = false,
  tierOverride?: GiftAnimationTier5 | GiftAnimationTier
): number {
  const tier5: GiftAnimationTier5 =
    tierOverride === 'SMALL_FLOAT' ||
    tierOverride === 'MEDIUM_CENTER' ||
    tierOverride === 'LARGE_PARTICLES' ||
    tierOverride === 'FULLSCREEN_CINEMATIC' ||
    tierOverride === 'SERVER_EPIC'
      ? tierOverride
      : resolveGiftAnimationTier5(Number(gift?.price || 0));

  if (tier5 === 'SERVER_EPIC') return isShort ? 3400 : 5600;
  if (tier5 === 'FULLSCREEN_CINEMATIC') return isShort ? 3000 : 4800;
  if (tier5 === 'LARGE_PARTICLES') return isShort ? 2600 : 4200;
  if (tier5 === 'MEDIUM_CENTER') return isShort ? 2200 : 3400;
  return isShort ? 2000 : 2800;
}

export interface Gift3DStageCanvasProps {
  gift: GiftItem;
  durationMs: number;
  replayKey?: number;
  lowGraphics?: boolean;
  paused?: boolean;
  onComplete?: () => void;
  className?: string;
}

/**
 * Pure, strictly text-free full-screen Three.js WebGL gift animation stage.
 * Shared 1:1 between live gift sending and gift preview so preview always matches
 * the exact model, lighting, camera choreography, particles, and timing.
 */
export function Gift3DStageCanvas({
  gift,
  durationMs,
  replayKey = 0,
  lowGraphics = false,
  paused = false,
  onComplete,
  className = '',
}: Gift3DStageCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<Gift3DStageController | null>(null);
  const onCompleteRef = useRef(onComplete);
  const [webglFallback, setWebglFallback] = useState(false);

  const motionKey = resolveGiftMotionKey(gift);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    setWebglFallback(false);

    const controller = mountGift3DStage({
      container,
      durationMs,
      lowGraphics,
      isPaused: paused,
      buildModel: (textures) => buildGift3DModel(motionKey, textures),
      onComplete: () => {
        onCompleteRef.current?.();
      },
      onFallback: () => {
        setWebglFallback(true);
      },
    });
    controllerRef.current = controller;

    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, [motionKey, durationMs, lowGraphics, replayKey]);

  useEffect(() => {
    controllerRef.current?.setPaused(paused);
  }, [paused]);

  useEffect(() => {
    if (!webglFallback) return;
    if (paused) return;
    const t = window.setTimeout(() => {
      onCompleteRef.current?.();
    }, durationMs);
    return () => window.clearTimeout(t);
  }, [webglFallback, paused, durationMs, replayKey]);

  return (
    <div
      aria-hidden="true"
      className={`relative w-full h-full pointer-events-none select-none overflow-hidden ${className}`}
    >
      {/* Dedicated empty mount node outside sibling fallback nodes */}
      <div ref={mountRef} className="w-full h-full pointer-events-none" />

      {/* Graceful software/no-WebGL fallback: strictly artwork only, zero text */}
      {webglFallback && (
        <div
          className="absolute inset-0 flex items-center justify-center pointer-events-none"
          style={{
            background: 'radial-gradient(circle at 50% 45%, #22124d 0%, #05030e 72%)',
          }}
        >
          <div className="w-56 h-56 sm:w-72 sm:h-72 flex items-center justify-center">
            <GiftArtworkView
              gift={gift}
              eager
              className="w-full h-full object-contain drop-shadow-[0_24px_48px_rgba(0,0,0,0.7)]"
            />
          </div>
        </div>
      )}
    </div>
  );
}
