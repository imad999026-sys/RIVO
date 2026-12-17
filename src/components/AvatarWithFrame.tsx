import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_FALLBACK_INNER_RATIO,
  HOLE_OVERLAP_SCALE,
  getConfigFallbackFrameOverride,
  getDevFrameOverride,
  getManualFrameOverride,
  resolveFrameDescriptor,
  subscribeFrameCalibration,
  type FrameCalibrationOverride,
  type FrameEffectTier,
  type FrameOpaqueBounds,
  type FramePropInput,
} from '../config/frameCalibration';
import {
  FULL_OPAQUE_BOUNDS,
  analyzeFrameImage,
  computeCornerFitLayout,
  getCachedFrameAutoFit,
  isFrameDetectionPlausible,
  type CornerFitSafeBox,
  type FrameAutoFitResult,
} from '../lib/frameAutoFit';
import {
  getCurrentDebugScreen,
  getFrameDebugOverlay,
  isDebugAdminAccess,
  logDebugError,
  subscribeFrameDebugOverlay,
} from '../lib/debugLog';
import { useFrameAnimationSlot } from '../lib/frameAnimationBudget';

const AVATAR_SIZE_PX: Record<'xs' | 'sm' | 'md' | 'lg' | 'xl', number> = {
  xs: 28,
  sm: 36,
  md: 48,
  lg: 56,
  xl: 80,
};

const RISING_PARTICLES = [
  { left: '16%', bottom: '18%', delay: '0s', size: 0.065 },
  { left: '84%', bottom: '22%', delay: '0.45s', size: 0.06 },
  { left: '28%', bottom: '8%', delay: '0.95s', size: 0.055 },
  { left: '72%', bottom: '10%', delay: '1.4s', size: 0.07 },
  { left: '8%', bottom: '46%', delay: '1.85s', size: 0.055 },
  { left: '92%', bottom: '44%', delay: '2.25s', size: 0.06 },
];

export type FrameCalibrationSource =
  | 'none'
  | 'prop-override'
  | 'dev-override'
  | 'config-manual-override'
  | '72-ray-auto'
  | 'config-fallback'
  | 'default-0.62';

export interface AvatarFrameLayoutMetrics {
  frameId: string | null;
  hasValidFrame: boolean;
  frameLoaded: boolean;
  detected: boolean;
  source: FrameCalibrationSource;
  innerRatio: number;
  offsetX: number;
  offsetY: number;
  holeCenterX: number;
  holeCenterY: number;
  holeDiameterPx: number;
  canvasWidth: number;
  canvasHeight: number;
  opaqueBounds: FrameOpaqueBounds;
  frameWidthPx: number;
  effectiveAvatarSize: number;
  fitScale: number;
  shiftLeft: number;
  shiftTop: number;
  effectiveOverlapTop: number;
  nameOffsetLeft: number;
  overflowPx: number;
  overflowTop: number;
  overflowRight: number;
  overflowBottom: number;
  overflowLeft: number;
}

export interface AvatarWithFrameProps {
  /** Avatar image URL (alias: `src`) */
  avatar?: string | null;
  /** Backwards-compatible alias for `avatar` */
  src?: string | null;
  /** Display name for alt text and monogram initials fallback */
  name?: string;
  /** Frame ID string, image URL, or frame object (alias: `frameId`) */
  frame?: FramePropInput;
  /** Backwards-compatible alias for `frame` */
  frameId?: string | null;
  /** Avatar diameter in px (24..120+) or preset ('xs' | 'sm' | 'md' | 'lg' | 'xl' | 'full') */
  size?: number | 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'full';
  /** User's active VIP level (1–15) to drive VIP frame effect tiers */
  vipLevel?: number;
  /** Hide default subtle border ring when no frame is equipped */
  noRing?: boolean;
  /** Reserve 4-sided overflow margins computed from the frame opaque bounding box (default true for fixed sizes, false for 'full') */
  reserveMargin?: boolean;
  /** Optional corner safe box: shifts group inward first, then scales down (fit mode) so frame never clips or crowds name */
  cornerFit?: CornerFitSafeBox | null;
  /** Optional explicit calibration override (used by Frame Calibration & Frame Lab) */
  overrideCalibration?: Partial<FrameCalibrationOverride> | null;
  /** Optional explicit effect tier override (0..4, used for VIP tier QA & calibration) */
  forceEffectTier?: FrameEffectTier;
  /** Show calibration green/red circle overlay (also controlled globally via Settings > Developer > Frame debug overlay) */
  showGuides?: boolean;
  /** Optional screen label: when provided, logs equipped frame id, image load status, innerRatio, hole center & overflow to the Debug log */
  debugLogContext?: string;
  /** Force writing metrics to Debug log when used in Developer Frame Lab */
  forceDebugLog?: boolean;
  /** Optional callback invoked whenever computed frame layout & overflow change */
  onFrameLayout?: (metrics: AvatarFrameLayoutMetrics) => void;
  /** Explicitly opt-in to showing a level pill on the avatar (OFF by default) */
  showLevel?: boolean;
  /** Numeric user level rendered only when showLevel={true} */
  level?: number;
  className?: string;
}

/**
 * Single unified Avatar + Frame renderer used everywhere in RIVO:
 * - On load of any frame image, draws it on an offscreen canvas (max 256px) and computes:
 *   (a) inner transparent hole (center & diameter via 72 rays until alpha > 40, median, refined once)
 *   (b) opaque bounding box of the whole artwork.
 * - Per-frame manual overrides { innerRatio, offsetX, offsetY } in config win over detection.
 * - Draws frame with width = size / innerRatio centered on hole center; avatar circle centered
 *   on the same point with a 2% overlap (102%) so there is never a gap.
 * - Outputs an overflow-visible wrapper whose margins equal the 4-sided opaque overflow,
 *   plus optional Corner Fit (shift inward first, then scale down) for profile corners.
 */
export function AvatarWithFrame({
  avatar,
  src,
  name = 'RIVO',
  frame,
  frameId,
  size = 48,
  vipLevel,
  noRing = false,
  reserveMargin,
  cornerFit = null,
  overrideCalibration,
  forceEffectTier,
  showGuides = false,
  debugLogContext,
  forceDebugLog = false,
  onFrameLayout,
  showLevel = false,
  level,
  className = '',
}: AvatarWithFrameProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const avatarSrc = avatar ?? src ?? null;
  const [failedAvatarSrc, setFailedAvatarSrc] = useState<string | null>(null);
  const [failedFrameUrl, setFailedFrameUrl] = useState<string | null>(null);
  const [loadedFrameUrl, setLoadedFrameUrl] = useState<string | null>(null);
  const [calibrationVersion, setCalibrationVersion] = useState(0);
  const [globalDebugOverlay, setGlobalDebugOverlay] = useState<boolean>(() =>
    getFrameDebugOverlay()
  );
  const lastLoggedKeyRef = useRef<string>('');

  useEffect(() => {
    const unsubCal = subscribeFrameCalibration(() => {
      setCalibrationVersion((v) => v + 1);
    });
    const unsubDbg = subscribeFrameDebugOverlay(() => {
      setGlobalDebugOverlay(getFrameDebugOverlay());
    });
    return () => {
      unsubCal();
      unsubDbg();
    };
  }, []);

  const resolvedFrame = useMemo(
    () => resolveFrameDescriptor(frame ?? frameId, vipLevel),
    [frame, frameId, vipLevel]
  );

  const cacheKey = resolvedFrame ? `${resolvedFrame.id}|${resolvedFrame.imageUrl}` : '';

  const [fitMetrics, setFitMetrics] = useState<FrameAutoFitResult | null>(() =>
    cacheKey ? getCachedFrameAutoFit(cacheKey) : null
  );

  useEffect(() => {
    if (!resolvedFrame) {
      setFitMetrics(null);
      return;
    }
    const cached = getCachedFrameAutoFit(cacheKey);
    if (cached) {
      setFitMetrics(cached);
      return;
    }
    let cancelled = false;
    void analyzeFrameImage(
      cacheKey,
      resolvedFrame.imageUrl,
      resolvedFrame.fallbackRgb,
      resolvedFrame.fallbackSecondaryRgb
    ).then((metrics) => {
      if (!cancelled) {
        setFitMetrics(metrics);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [cacheKey, resolvedFrame]);

  // Resolve numeric avatar diameter (null when size === 'full')
  const pixelSize =
    typeof size === 'number'
      ? Math.max(20, Math.round(size))
      : size === 'full'
        ? null
        : AVATAR_SIZE_PX[size] ?? 48;

  const hasValidFrame = Boolean(resolvedFrame && failedFrameUrl !== resolvedFrame.imageUrl);

  // Precedence: explicit prop override -> live developer slider override ->
  // explicit manual config override (WINS over detection) -> auto-detected 72-ray hole ->
  // per-frame config fallback -> default 0.62
  const devOverride = useMemo(
    () => (resolvedFrame ? getDevFrameOverride(resolvedFrame.id) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [resolvedFrame?.id, calibrationVersion]
  );
  const manualConfigOverride = useMemo(
    () => (resolvedFrame ? getManualFrameOverride(resolvedFrame.id) : null),
    [resolvedFrame]
  );
  const configFallback = useMemo(
    () => (resolvedFrame ? getConfigFallbackFrameOverride(resolvedFrame.id) : null),
    [resolvedFrame]
  );

  // Validate auto-detected hole geometry: if detection fails or deviates from verified fallback bounds,
  // automatically fall back to the per-frame config fallback values.
  const detectionPlausible = isFrameDetectionPlausible(fitMetrics, configFallback);
  const detectedMetrics = detectionPlausible ? fitMetrics : null;

  const calibrationSource: FrameCalibrationSource = !resolvedFrame
    ? 'none'
    : overrideCalibration &&
        (overrideCalibration.innerRatio !== undefined ||
          overrideCalibration.offsetX !== undefined ||
          overrideCalibration.offsetY !== undefined)
      ? 'prop-override'
      : devOverride
        ? 'dev-override'
        : manualConfigOverride
          ? 'config-manual-override'
          : detectedMetrics
            ? '72-ray-auto'
            : configFallback
              ? 'config-fallback'
              : 'default-0.62';

  const rawInnerRatio =
    overrideCalibration?.innerRatio ??
    devOverride?.innerRatio ??
    manualConfigOverride?.innerRatio ??
    detectedMetrics?.innerRatio ??
    configFallback?.innerRatio ??
    DEFAULT_FALLBACK_INNER_RATIO;
  const innerRatio = Math.max(
    0.25,
    Math.min(0.9, Number(rawInnerRatio) || DEFAULT_FALLBACK_INNER_RATIO)
  );

  const offsetX = Math.max(
    -0.25,
    Math.min(
      0.25,
      Number(
        overrideCalibration?.offsetX ??
          devOverride?.offsetX ??
          manualConfigOverride?.offsetX ??
          detectedMetrics?.offsetX ??
          configFallback?.offsetX ??
          0
      ) || 0
    )
  );
  const offsetY = Math.max(
    -0.25,
    Math.min(
      0.25,
      Number(
        overrideCalibration?.offsetY ??
          devOverride?.offsetY ??
          manualConfigOverride?.offsetY ??
          detectedMetrics?.offsetY ??
          configFallback?.offsetY ??
          0
      ) || 0
    )
  );

  const aspectRatio = fitMetrics?.aspectRatio && fitMetrics.aspectRatio > 0 ? fitMetrics.aspectRatio : 1;
  const opaqueBounds =
    overrideCalibration?.opaqueBounds ??
    manualConfigOverride?.opaqueBounds ??
    fitMetrics?.opaqueBounds ??
    configFallback?.opaqueBounds ??
    FULL_OPAQUE_BOUNDS;

  // Dominant & secondary colors extracted from frame opaque pixels
  const rgb1 = fitMetrics?.dominantRgb || resolvedFrame?.fallbackRgb || [245, 196, 81];
  const rgb2 = fitMetrics?.secondaryRgb || resolvedFrame?.fallbackSecondaryRgb || [168, 85, 247];
  const color1 = `${rgb1[0]}, ${rgb1[1]}, ${rgb1[2]}`;
  const color2 = `${rgb2[0]}, ${rgb2[1]}, ${rgb2[2]}`;

  // Effective animation tier (0 = static, 1 = VIP 1-4, 2 = VIP 5-9, 3 = VIP 10-12, 4 = VIP 13-15)
  const desiredTier: FrameEffectTier = !hasValidFrame
    ? 0
    : typeof forceEffectTier === 'number'
      ? forceEffectTier
      : resolvedFrame!.effectTier;

  // Corner Fit: computes exact 4-sided overflow margins and, when cornerFit safeBox is provided,
  // shifts inward first and scales the whole [avatar + frame] group down if needed.
  const cornerFitResult = useMemo(() => {
    if (pixelSize === null) {
      return {
        scale: 1,
        effectiveAvatarSize: 0,
        overflow: { top: 0, right: 0, bottom: 0, left: 0, max: 0 },
        shiftLeft: 0,
        shiftTop: 0,
        effectiveOverlapTop: 0,
        nameOffsetLeft: 12,
        shiftedInward: false,
        scaledDown: false,
      };
    }
    return computeCornerFitLayout({
      avatarSizePx: pixelSize,
      innerRatio,
      offsetX,
      offsetY,
      aspectRatio,
      opaqueBounds,
      hasValidFrame,
      safeBox: cornerFit,
    });
  }, [
    pixelSize,
    innerRatio,
    offsetX,
    offsetY,
    aspectRatio,
    opaqueBounds,
    hasValidFrame,
    cornerFit,
  ]);

  const effectiveSize = pixelSize !== null ? cornerFitResult.effectiveAvatarSize : null;
  const overflowSides = cornerFitResult.overflow;
  const overflowPx = overflowSides.max;
  const shouldReserveMargin = hasValidFrame && effectiveSize !== null && (reserveMargin ?? true);

  const priorityScore = (effectiveSize ?? 64) + desiredTier * 20;
  const canAnimate = useFrameAnimationSlot(wrapperRef, desiredTier > 0, priorityScore);
  const activeTier: FrameEffectTier = canAnimate ? desiredTier : 0;

  // Exact frame sizing: width = effectiveSize / innerRatio, centered on hole center
  const frameWidthPct = (1 / innerRatio) * 100;
  const frameHeightPct = frameWidthPct * aspectRatio;
  const frameWidthPx = effectiveSize !== null ? effectiveSize / innerRatio : 0;

  const frameImageLoaded = Boolean(
    resolvedFrame && loadedFrameUrl === resolvedFrame.imageUrl && failedFrameUrl !== resolvedFrame.imageUrl
  );
  const holeCenterX = Number((0.5 + offsetX).toFixed(4));
  const holeCenterY = Number((0.5 + offsetY).toFixed(4));
  const canvasWidth = fitMetrics?.canvasWidth ?? 256;
  const canvasHeight = fitMetrics?.canvasHeight ?? 256;
  const holeDiameterPx = Number(
    (fitMetrics?.detected ? fitMetrics.holeDiameterPx : innerRatio * canvasWidth).toFixed(2)
  );

  // Notify parent (e.g. Me Header / Profile Header / Frame Lab) of exact 4-sided overflow & Corner Fit metrics
  useEffect(() => {
    if (!onFrameLayout) return;
    onFrameLayout({
      frameId: resolvedFrame?.id ?? null,
      hasValidFrame,
      frameLoaded: frameImageLoaded,
      detected: detectionPlausible,
      source: calibrationSource,
      innerRatio,
      offsetX,
      offsetY,
      holeCenterX,
      holeCenterY,
      holeDiameterPx,
      canvasWidth,
      canvasHeight,
      opaqueBounds,
      frameWidthPx: Math.round(frameWidthPx),
      effectiveAvatarSize: effectiveSize ?? 0,
      fitScale: cornerFitResult.scale,
      shiftLeft: cornerFitResult.shiftLeft,
      shiftTop: cornerFitResult.shiftTop,
      effectiveOverlapTop: cornerFitResult.effectiveOverlapTop,
      nameOffsetLeft: cornerFitResult.nameOffsetLeft,
      overflowPx,
      overflowTop: overflowSides.top,
      overflowRight: overflowSides.right,
      overflowBottom: overflowSides.bottom,
      overflowLeft: overflowSides.left,
    });
  }, [
    onFrameLayout,
    resolvedFrame?.id,
    hasValidFrame,
    frameImageLoaded,
    detectionPlausible,
    calibrationSource,
    innerRatio,
    offsetX,
    offsetY,
    holeCenterX,
    holeCenterY,
    holeDiameterPx,
    canvasWidth,
    canvasHeight,
    opaqueBounds,
    frameWidthPx,
    effectiveSize,
    cornerFitResult.scale,
    cornerFitResult.shiftLeft,
    cornerFitResult.shiftTop,
    cornerFitResult.effectiveOverlapTop,
    cornerFitResult.nameOffsetLeft,
    overflowPx,
    overflowSides.top,
    overflowSides.right,
    overflowSides.bottom,
    overflowSides.left,
  ]);

  const showDebugOverlay = showGuides || globalDebugOverlay;

  // Log equipped frame, Frame Lab, & Frame debug overlay metrics into the Developer Debug Log
  useEffect(() => {
    const shouldLog = Boolean(forceDebugLog || debugLogContext || (showDebugOverlay && resolvedFrame));
    if (!shouldLog) return;
    if (!forceDebugLog && !isDebugAdminAccess()) return;
    const fid = resolvedFrame?.id ?? 'none';
    const imgFailed = Boolean(resolvedFrame && failedFrameUrl === resolvedFrame.imageUrl);
    if (resolvedFrame && !frameImageLoaded && !imgFailed) return;
    if (resolvedFrame && frameImageLoaded && !fitMetrics) return;

    const screenLabel = debugLogContext || `Frame Debug Overlay · ${getCurrentDebugScreen()}`;
    const overflowStr = `T:${overflowSides.top}px R:${overflowSides.right}px B:${overflowSides.bottom}px L:${overflowSides.left}px`;
    const bboxStr = `[${opaqueBounds.minX.toFixed(2)},${opaqueBounds.minY.toFixed(2)}..${opaqueBounds.maxX.toFixed(2)},${opaqueBounds.maxY.toFixed(2)}]`;
    const logKey = `${screenLabel}|${fid}|${frameImageLoaded}|${imgFailed}|${calibrationSource}|${innerRatio.toFixed(4)}|${holeCenterX}|${holeCenterY}|${holeDiameterPx}|${bboxStr}|${overflowStr}|${effectiveSize}|${cornerFitResult.scale}|${showDebugOverlay}`;
    if (lastLoggedKeyRef.current === logKey) return;
    lastLoggedKeyRef.current = logKey;

    logDebugError({
      screen: screenLabel,
      channel: 'system',
      url: resolvedFrame?.imageUrl || undefined,
      message: resolvedFrame
        ? `Frame "${fid}" (${effectiveSize ?? 'full'}px, scale=${cornerFitResult.scale.toFixed(2)}) · loaded=${frameImageLoaded ? 'yes' : 'no'} · innerRatio=${innerRatio.toFixed(4)} · holeCenter=(${holeCenterX.toFixed(4)}, ${holeCenterY.toFixed(4)}) · holeDiameter=${holeDiameterPx}px/${canvasWidth}px · opaqueBbox=${bboxStr} · overflow=(${overflowStr}) · source=${calibrationSource}${showDebugOverlay ? ' · overlay=ON' : ''}`
        : `Frame "none" (${effectiveSize ?? 'full'}px) · loaded=no · overflow=(T:0px R:0px B:0px L:0px)`,
    });
  }, [
    forceDebugLog,
    debugLogContext,
    showDebugOverlay,
    resolvedFrame,
    frameImageLoaded,
    failedFrameUrl,
    fitMetrics,
    calibrationSource,
    innerRatio,
    holeCenterX,
    holeCenterY,
    holeDiameterPx,
    canvasWidth,
    opaqueBounds,
    effectiveSize,
    cornerFitResult.scale,
    overflowSides.top,
    overflowSides.right,
    overflowSides.bottom,
    overflowSides.left,
  ]);

  // Hole geometry drawn in green inside the frame box so it can be visually compared to the red avatar circle
  const debugHoleInnerRatio = detectedMetrics?.innerRatio ?? configFallback?.innerRatio ?? innerRatio;
  const debugHoleOffsetX = detectedMetrics?.offsetX ?? configFallback?.offsetX ?? offsetX;
  const debugHoleOffsetY = detectedMetrics?.offsetY ?? configFallback?.offsetY ?? offsetY;

  const textSizeClass =
    effectiveSize === null
      ? 'text-base'
      : effectiveSize >= 96
        ? 'text-3xl'
        : effectiveSize >= 72
          ? 'text-2xl'
          : effectiveSize >= 52
            ? 'text-base'
            : effectiveSize >= 40
              ? 'text-sm'
              : 'text-[10px]';

  const initials = (name || 'R')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'R';

  const showAvatarImg = Boolean(avatarSrc && failedAvatarSrc !== avatarSrc);
  const defaultBorderClass =
    hasValidFrame || noRing ? '' : 'ring-1 ring-[#24364A]';

  const sparklePx = Math.max(3, Math.round((effectiveSize ?? 56) * 0.085));
  const crownStarPx = Math.max(8, Math.round((effectiveSize ?? 56) * 0.19));
  const avatarOverlapPct = hasValidFrame ? `${HOLE_OVERLAP_SCALE * 100}%` : '100%';

  return (
    <div
      ref={wrapperRef}
      data-frame-id={resolvedFrame?.id || 'none'}
      data-fit-scale={cornerFitResult.scale}
      className={`relative shrink-0 inline-flex items-center justify-center overflow-visible select-none ${
        effectiveSize === null ? 'w-full h-full' : ''
      } ${className}`}
      style={{
        overflow: 'visible',
        ...(effectiveSize !== null ? { width: `${effectiveSize}px`, height: `${effectiveSize}px` } : {}),
        ...(shouldReserveMargin
          ? {
              marginTop: `${overflowSides.top}px`,
              marginRight: `${overflowSides.right}px`,
              marginBottom: `${overflowSides.bottom}px`,
              marginLeft: `${overflowSides.left + cornerFitResult.shiftLeft}px`,
            }
          : cornerFitResult.shiftLeft > 0
            ? { marginLeft: `${cornerFitResult.shiftLeft}px` }
            : {}),
      }}
    >
      {/* ===================== BACKGROUND EFFECTS (BEHIND AVATAR, z-0) ===================== */}
      {activeTier >= 1 && (
        <span
          aria-hidden="true"
          className="rivo-fx-glow-pulse pointer-events-none absolute left-1/2 top-1/2 rounded-full z-0"
          style={{
            width: `${Math.min(185, frameWidthPct * 0.96)}%`,
            height: `${Math.min(185, frameHeightPct * 0.96)}%`,
            background: `radial-gradient(circle, rgba(${color1}, 0.42) 40%, rgba(${color1}, 0.14) 68%, transparent 82%)`,
          }}
        />
      )}

      {/* Tier 3 (VIP 10-12): Colored breathing aura behind avatar */}
      {activeTier === 3 && (
        <span
          aria-hidden="true"
          className="rivo-fx-aura-breathe pointer-events-none absolute left-1/2 top-1/2 rounded-full z-0"
          style={{
            width: `${Math.min(205, frameWidthPct * 1.12)}%`,
            height: `${Math.min(205, frameHeightPct * 1.12)}%`,
            background: `radial-gradient(circle, rgba(${color1}, 0.56) 36%, rgba(${color1}, 0.24) 62%, transparent 78%)`,
          }}
        />
      )}

      {/* Tier 4 (VIP 13-15): Stronger two-color breathing aura + rotating soft light rays */}
      {activeTier >= 4 && (
        <>
          <span
            aria-hidden="true"
            className="rivo-fx-aura-breathe pointer-events-none absolute left-1/2 top-1/2 rounded-full z-0"
            style={{
              width: `${Math.min(218, frameWidthPct * 1.18)}%`,
              height: `${Math.min(218, frameHeightPct * 1.18)}%`,
              background: `radial-gradient(circle, rgba(${color1}, 0.62) 32%, rgba(${color2}, 0.36) 58%, transparent 78%)`,
            }}
          />
          <span
            aria-hidden="true"
            className="rivo-fx-rays-spin pointer-events-none absolute left-1/2 top-1/2 rounded-full z-0"
            style={{
              width: `${Math.min(225, frameWidthPct * 1.24)}%`,
              height: `${Math.min(225, frameWidthPct * 1.24)}%`,
              background: `conic-gradient(from 0deg, transparent 0deg, rgba(${color1}, 0.36) 14deg, transparent 32deg, rgba(${color2}, 0.30) 58deg, transparent 84deg, rgba(${color1}, 0.36) 118deg, transparent 148deg, rgba(${color2}, 0.30) 182deg, transparent 212deg, rgba(${color1}, 0.36) 248deg, transparent 282deg, rgba(${color2}, 0.30) 318deg, transparent 360deg)`,
              WebkitMaskImage: 'radial-gradient(circle, black 34%, transparent 74%)',
              maskImage: 'radial-gradient(circle, black 34%, transparent 74%)',
            }}
          />
        </>
      )}

      {/* ===================== CIRCULAR AVATAR WELL (z-10, 2% overlap when framed so zero gap) ===================== */}
      <div
        style={{
          width: avatarOverlapPct,
          height: avatarOverlapPct,
        }}
        className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 rounded-full overflow-hidden flex items-center justify-center font-display font-semibold ${textSizeClass} ${defaultBorderClass} ${
          noRing
            ? 'bg-gradient-to-br from-[#2B0C34] to-[#17061D] text-[#FCE3A1]'
            : 'bg-gradient-to-br from-[#162438] to-[#0D1522] text-[#C7D0DA]'
        }`}
      >
        {showAvatarImg && avatarSrc ? (
          <img
            src={avatarSrc}
            alt={name}
            draggable={false}
            referrerPolicy="no-referrer"
            onError={() => setFailedAvatarSrc(avatarSrc)}
            className="w-full h-full rounded-full object-cover block"
          />
        ) : (
          <span>{initials}</span>
        )}
      </div>

      {/* ===================== AUTO-FIT FRAME IMAGE + MASKED SHEEN (z-20) ===================== */}
      {hasValidFrame && resolvedFrame && (
        <div
          aria-hidden="true"
          className="pointer-events-none select-none absolute z-20"
          style={{
            left: '50%',
            top: '50%',
            width: `${frameWidthPct}%`,
            height: `${frameHeightPct}%`,
            transform: `translate3d(calc(-50% - ${offsetX * 100}%), calc(-50% - ${offsetY * 100}%), 0)`,
          }}
        >
          <div
            className={`relative w-full h-full ${
              activeTier >= 4 ? 'rivo-fx-frame-breathe' : ''
            }`}
          >
            <img
              src={resolvedFrame.imageUrl}
              alt=""
              draggable={false}
              onLoad={() => setLoadedFrameUrl(resolvedFrame.imageUrl)}
              onError={() => setFailedFrameUrl(resolvedFrame.imageUrl)}
              className="w-full h-full max-w-none object-contain block pointer-events-none select-none"
            />

            {/* Developer Frame Debug Overlay: Detected hole circle in GREEN (in frame space) */}
            {showDebugOverlay && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute z-50 rounded-full border-2 border-emerald-400 shadow-[0_0_4px_rgba(16,185,129,0.9)]"
                style={{
                  left: `${(0.5 + debugHoleOffsetX) * 100}%`,
                  top: `${(0.5 + debugHoleOffsetY) * 100}%`,
                  width: `${debugHoleInnerRatio * 100}%`,
                  height: `${(debugHoleInnerRatio / aspectRatio) * 100}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              >
                <span className="absolute left-1/2 top-1/2 w-1.5 h-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-400" />
              </span>
            )}

            {/* Tier 1+ (VIP 1-15 & Animated Shop): Moving light sheen masked strictly to frame pixels */}
            {activeTier >= 1 && (
              <div
                className="pointer-events-none absolute inset-0 overflow-hidden"
                style={{
                  WebkitMaskImage: `url("${resolvedFrame.imageUrl}")`,
                  maskImage: `url("${resolvedFrame.imageUrl}")`,
                  WebkitMaskSize: 'contain',
                  maskSize: 'contain',
                  WebkitMaskRepeat: 'no-repeat',
                  maskRepeat: 'no-repeat',
                  WebkitMaskPosition: 'center',
                  maskPosition: 'center',
                }}
              >
                <div
                  className="rivo-fx-sheen-sweep absolute inset-y-0 -left-1/4 w-[48%]"
                  style={{
                    background: `linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.72) 48%, rgba(${color1}, 0.55) 64%, transparent 100%)`,
                  }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================== FOREGROUND EFFECTS (SHIMMER, SPARKLES, PARTICLES, FLARE, z-30) ===================== */}
      {/* Tier 2+ (VIP 5-15): Slowly rotating shimmer ring + 4 orbiting sparkles */}
      {activeTier >= 2 && (
        <>
          <span
            aria-hidden="true"
            className="rivo-fx-shimmer-ring pointer-events-none absolute left-1/2 top-1/2 rounded-full z-30"
            style={{
              width: `${Math.min(168, frameWidthPct * 0.86)}%`,
              height: `${Math.min(168, frameWidthPct * 0.86)}%`,
              background: `conic-gradient(from 0deg, transparent 0deg, rgba(${color1}, 0.72) 28deg, rgba(255,255,255,0.85) 38deg, transparent 62deg, transparent 180deg, rgba(${color2}, 0.65) 210deg, rgba(255,255,255,0.75) 220deg, transparent 248deg, transparent 360deg)`,
              WebkitMaskImage: 'radial-gradient(farthest-side, transparent calc(100% - 2px), black calc(100% - 1px), black 100%)',
              maskImage: 'radial-gradient(farthest-side, transparent calc(100% - 2px), black calc(100% - 1px), black 100%)',
              opacity: 0.78,
            }}
          />

          <div
            aria-hidden="true"
            className="rivo-fx-sparkle-orbit pointer-events-none absolute left-1/2 top-1/2 z-30"
            style={{
              width: `${Math.min(176, frameWidthPct * 0.92)}%`,
              height: `${Math.min(176, frameWidthPct * 0.92)}%`,
            }}
          >
            {[
              { top: '0%', left: '50%', delay: '0s' },
              { top: '50%', left: '100%', delay: '0.45s' },
              { top: '100%', left: '50%', delay: '0.9s' },
              { top: '50%', left: '0%', delay: '1.35s' },
            ].map((pos, idx) => (
              <span
                key={idx}
                className="absolute -translate-x-1/2 -translate-y-1/2"
                style={{ top: pos.top, left: pos.left }}
              >
                <span
                  className="rivo-fx-sparkle-dot block rounded-full"
                  style={{
                    width: `${sparklePx}px`,
                    height: `${sparklePx}px`,
                    animationDelay: pos.delay,
                    background: `radial-gradient(circle, #FFFFFF 20%, rgba(${color1}, 0.95) 65%, transparent 100%)`,
                  }}
                />
              </span>
            ))}
          </div>
        </>
      )}

      {/* Tier 3+ (VIP 10-15): Golden / dominant-tinted particles rising & fading around the frame */}
      {activeTier >= 3 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-30"
          style={{
            width: `${Math.min(180, frameWidthPct * 0.98)}%`,
            height: `${Math.min(180, frameHeightPct * 0.98)}%`,
          }}
        >
          {RISING_PARTICLES.map((p, idx) => {
            const dotPx = Math.max(2.5, Math.round((effectiveSize ?? 56) * p.size));
            return (
              <span
                key={idx}
                className="rivo-fx-particle-rise absolute rounded-full"
                style={{
                  left: p.left,
                  bottom: p.bottom,
                  width: `${dotPx}px`,
                  height: `${dotPx}px`,
                  animationDelay: p.delay,
                  background: `radial-gradient(circle, #FFF8D6 20%, rgba(${
                    idx % 2 === 0 ? '250, 204, 21' : color1
                  }, 0.92) 70%, transparent 100%)`,
                }}
              />
            );
          })}
        </div>
      )}

      {/* Tier 4 (VIP 13-15): Crown/jewel twinkle at top + flare traveling around the rim */}
      {activeTier >= 4 && (
        <>
          <span
            aria-hidden="true"
            className="rivo-fx-crown-twinkle pointer-events-none absolute left-1/2 z-30"
            style={{
              top: `${Math.max(-36, 50 - frameHeightPct * 0.44)}%`,
              width: `${crownStarPx}px`,
              height: `${crownStarPx}px`,
            }}
          >
            <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
              <path
                d="M12 1L14.4 9.6L23 12L14.4 14.4L12 23L9.6 14.4L1 12L9.6 9.6L12 1Z"
                fill="#FFFFFF"
              />
              <circle cx="12" cy="12" r="4" fill={`rgba(${color1}, 0.72)`} />
            </svg>
          </span>

          <div
            aria-hidden="true"
            className="rivo-fx-rim-flare pointer-events-none absolute left-1/2 top-1/2 z-30"
            style={{
              width: `${Math.min(165, frameWidthPct * 0.82)}%`,
              height: `${Math.min(165, frameWidthPct * 0.82)}%`,
            }}
          >
            <span
              className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{
                width: `${Math.max(6, Math.round((effectiveSize ?? 56) * 0.16))}px`,
                height: `${Math.max(4, Math.round((effectiveSize ?? 56) * 0.09))}px`,
                background: `radial-gradient(ellipse, #FFFFFF 15%, rgba(${color1}, 0.92) 55%, transparent 100%)`,
              }}
            />
          </div>
        </>
      )}

      {/* Optional opt-in level pill (strictly OFF by default; renders only when showLevel={true}) */}
      {showLevel === true && typeof level === 'number' && level > 0 && (
        <span className="pointer-events-none absolute -bottom-1 left-1/2 -translate-x-1/2 z-30 px-1.5 py-[1px] rounded bg-[#087FFF] border border-[#070A10] text-[8px] font-mono-num font-bold text-white leading-tight whitespace-nowrap shadow">
          Lv.{Math.max(1, Math.floor(level))}
        </span>
      )}

      {/* Developer Frame Debug Overlay: Avatar circle in RED (detected hole circle is GREEN above) */}
      {showDebugOverlay && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-40 rounded-full border-2 border-red-500 shadow-[0_0_4px_rgba(239,68,68,0.85)]"
        >
          <span className="absolute left-1/2 top-0 bottom-0 w-px -translate-x-1/2 bg-red-500/60" />
          <span className="absolute top-1/2 left-0 right-0 h-px -translate-y-1/2 bg-red-500/60" />
        </div>
      )}
    </div>
  );
}

export default AvatarWithFrame;
