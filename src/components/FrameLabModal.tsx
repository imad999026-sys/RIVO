import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, FlaskConical, RefreshCw, X } from 'lucide-react';
import {
  FRAME_REGISTRY,
  FRAME_REGISTRY_BY_ID,
  getManualFrameOverride,
} from '../config/frameCalibration';
import { AvatarWithFrame, type AvatarFrameLayoutMetrics } from './AvatarWithFrame';
import { logDebugError } from '../lib/debugLog';
import type { CornerFitSafeBox } from '../lib/frameAutoFit';

const LAB_SIZES = [24, 56, 96, 120] as const;
type LabSize = (typeof LAB_SIZES)[number];

const ARCHETYPE_PRESETS: Array<{ label: string; frameId: string }> = [
  { label: 'Round', frameId: 'vip_gold_laurel' },
  { label: 'Top Crown / Ears', frameId: 'vip_royal_lion_crown' },
  { label: 'Side Wings', frameId: 'frame_silver_angel_wings' },
  { label: 'Wide / Wave', frameId: 'frame_ocean_wave' },
];

const SAMPLE_AVATAR_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240">
      <defs>
        <radialGradient id="bg" cx="50%" cy="35%" r="70%">
          <stop offset="0%" stop-color="#38B6FF"/>
          <stop offset="60%" stop-color="#1E3A8A"/>
          <stop offset="100%" stop-color="#0B1324"/>
        </radialGradient>
      </defs>
      <rect width="240" height="240" fill="url(#bg)"/>
      <circle cx="120" cy="96" r="42" fill="#FDE68A"/>
      <path d="M52 214c8-44 38-68 68-68s60 24 68 68" fill="#F59E0B"/>
      <circle cx="105" cy="92" r="5" fill="#1E293B"/>
      <circle cx="135" cy="92" r="5" fill="#1E293B"/>
      <path d="M104 112c6 8 26 8 32 0" stroke="#1E293B" stroke-width="4" stroke-linecap="round" fill="none"/>
    </svg>`
  );

export function FrameLabModal({ onClose }: { onClose: () => void }) {
  const [selectedFrameId, setSelectedFrameId] = useState<string>(
    FRAME_REGISTRY[0]?.id || 'vip_royal_lion_crown'
  );
  const [selectedSize, setSelectedSize] = useState<LabSize>(96);
  const [enableCornerFit, setEnableCornerFit] = useState<boolean>(true);
  const [centerMetrics, setCenterMetrics] = useState<AvatarFrameLayoutMetrics | null>(null);
  const [cornerMetrics, setCornerMetrics] = useState<AvatarFrameLayoutMetrics | null>(null);
  const [copied, setCopied] = useState(false);
  const [loggedNotice, setLoggedNotice] = useState(false);
  const lastAutoLogRef = useRef<string>('');

  const selectedEntry = FRAME_REGISTRY_BY_ID[selectedFrameId] || FRAME_REGISTRY[0];
  const hasManualConfigOverride = Boolean(getManualFrameOverride(selectedFrameId));

  // Safe box applied to the 4 corner test placements inside the lab test card
  const cornerSafeBox: CornerFitSafeBox | null = useMemo(() => {
    if (!enableCornerFit) return null;
    // Card has 16px safe padding; constrain each corner group to <= 165px so all 4 corners + center stay crisp
    return {
      minLeft: 16,
      baseLeft: 16,
      desiredOverlapTop: 0,
      maxTotalWidth: 164,
      maxTotalHeight: 164,
      minScale: 0.45,
    };
  }, [enableCornerFit]);

  const handleCenterMetrics = useCallback((m: AvatarFrameLayoutMetrics) => {
    setCenterMetrics(m);
  }, []);

  const handleCornerMetrics = useCallback((m: AvatarFrameLayoutMetrics) => {
    setCornerMetrics(m);
  }, []);

  const buildSummaryText = useCallback(
    (m: AvatarFrameLayoutMetrics | null, cm: AvatarFrameLayoutMetrics | null) => {
      if (!m) return 'Analyzing frame image...';
      const b = m.opaqueBounds;
      return [
        `Frame Lab · ${selectedEntry?.name || selectedFrameId} (${selectedFrameId})`,
        `Size: ${selectedSize}px · Source: ${m.source} · Loaded: ${m.frameLoaded ? 'yes' : 'no'}`,
        `innerRatio: ${m.innerRatio.toFixed(4)} · offsetX: ${m.offsetX.toFixed(4)} · offsetY: ${m.offsetY.toFixed(4)}`,
        `holeCenter: (${m.holeCenterX.toFixed(4)}, ${m.holeCenterY.toFixed(4)}) · holeDiameter: ${m.holeDiameterPx}px / ${m.canvasWidth}x${m.canvasHeight}px`,
        `opaqueBbox: minX=${b.minX.toFixed(4)}, minY=${b.minY.toFixed(4)}, maxX=${b.maxX.toFixed(4)}, maxY=${b.maxY.toFixed(4)}`,
        `overflow(center): T=${m.overflowTop}px R=${m.overflowRight}px B=${m.overflowBottom}px L=${m.overflowLeft}px · frameWidth=${m.frameWidthPx}px`,
        cm
          ? `cornerFit(${enableCornerFit ? 'ON' : 'OFF'}): scale=${cm.fitScale.toFixed(3)} · effectiveAvatar=${cm.effectiveAvatarSize}px · shift=(L:${cm.shiftLeft}px, T:${cm.shiftTop}px) · nameOffsetLeft=${cm.nameOffsetLeft}px · overflow=(T:${cm.overflowTop} R:${cm.overflowRight} B:${cm.overflowBottom} L:${cm.overflowLeft})`
          : null,
      ]
        .filter(Boolean)
        .join('\n');
    },
    [selectedEntry?.name, selectedFrameId, selectedSize, enableCornerFit]
  );

  // Write the exact detected + computed Frame Lab values to the Debug log whenever frame/size updates
  useEffect(() => {
    if (!centerMetrics || !centerMetrics.frameLoaded) return;
    const cm = cornerMetrics;
    const key = [
      selectedFrameId,
      selectedSize,
      enableCornerFit,
      centerMetrics.source,
      centerMetrics.innerRatio,
      centerMetrics.holeCenterX,
      centerMetrics.holeCenterY,
      centerMetrics.holeDiameterPx,
      centerMetrics.overflowTop,
      centerMetrics.overflowRight,
      centerMetrics.overflowBottom,
      centerMetrics.overflowLeft,
      cm?.fitScale ?? 1,
    ].join('|');
    if (lastAutoLogRef.current === key) return;
    lastAutoLogRef.current = key;

    logDebugError({
      screen: 'Developer · Frame Lab',
      channel: 'system',
      url: selectedEntry?.imageUrl,
      message: buildSummaryText(centerMetrics, cm).replace(/\n/g, ' | '),
    });
  }, [
    centerMetrics,
    cornerMetrics,
    selectedFrameId,
    selectedSize,
    enableCornerFit,
    selectedEntry?.imageUrl,
    buildSummaryText,
  ]);

  const handleLogNow = () => {
    logDebugError({
      screen: 'Developer · Frame Lab',
      channel: 'system',
      url: selectedEntry?.imageUrl,
      message: buildSummaryText(centerMetrics, cornerMetrics).replace(/\n/g, ' | '),
    });
    setLoggedNotice(true);
    window.setTimeout(() => setLoggedNotice(false), 1800);
  };

  const handleCopy = async () => {
    const text = buildSummaryText(centerMetrics, cornerMetrics);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-[96] bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[#0B111D] border border-[#24364A] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3.5 border-b border-[#24364A] bg-[#10192A] shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-emerald-400 shrink-0" />
              <h3 className="text-sm font-bold text-white truncate">Developer · Frame Lab</h3>
            </div>
            <p className="text-[11px] text-[#91A1B5] truncate">
              4 corners + center test card · Green = hole circle · Red = avatar circle · Logged to Debug log
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Frame lab"
            className="w-8 h-8 rounded-lg bg-[#162338] hover:bg-[#1E2E47] border border-[#24364A] text-[#C7D0DA] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Controls: Quick Archetypes + Frame Picker + Size Selector */}
          <div className="space-y-3 rounded-xl bg-[#0F1726] border border-[#24364A] p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#91A1B5] mr-1">
                Quick test:
              </span>
              {ARCHETYPE_PRESETS.map((preset) => (
                <button
                  key={preset.frameId}
                  type="button"
                  onClick={() => setSelectedFrameId(preset.frameId)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                    selectedFrameId === preset.frameId
                      ? 'bg-[#087FFF]/20 border-[#38B6FF] text-white'
                      : 'bg-[#070A10] border-[#24364A] text-[#91A1B5] hover:text-white'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#C7D0DA]">Selected Frame</span>
                <select
                  value={selectedFrameId}
                  onChange={(e) => setSelectedFrameId(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-[#070A10] border border-[#24364A] text-xs text-white focus:outline-none focus:border-[#38B6FF]"
                >
                  {FRAME_REGISTRY.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.id})
                    </option>
                  ))}
                </select>
              </label>

              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-[#C7D0DA]">Avatar Size (px)</span>
                <div className="flex items-center gap-1.5">
                  {LAB_SIZES.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setSelectedSize(sz)}
                      className={`flex-1 h-9 rounded-lg text-xs font-mono-num font-bold border transition-colors cursor-pointer ${
                        selectedSize === sz
                          ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                          : 'bg-[#070A10] border-[#24364A] text-[#C7D0DA] hover:text-white'
                      }`}
                    >
                      {sz}px
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#24364A]/60 text-[11px]">
              <label className="inline-flex items-center gap-2 text-[#C7D0DA] cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableCornerFit}
                  onChange={(e) => setEnableCornerFit(e.target.checked)}
                  className="accent-emerald-400"
                />
                <span>Enable Corner Fit safe box on the 4 corners (left &ge; 16px, shift inward then scale)</span>
              </label>
              <span className="font-mono-num text-[10px] text-[#91A1B5]">
                Manual config override: {hasManualConfigOverride ? 'ACTIVE (wins)' : 'none (auto-detect)'}
              </span>
            </div>
          </div>

          {/* 4 Corners + Center Test Card */}
          <div className="rounded-2xl bg-gradient-to-br from-[#131F33] via-[#0C1423] to-[#161028] border border-[#2B3E57] p-4 overflow-visible">
            <div className="flex items-center justify-between text-[10px] font-mono-num text-[#91A1B5] mb-3">
              <span>TEST CARD · 4 CORNERS + CENTER ({selectedSize}px)</span>
              <span className="inline-flex items-center gap-3">
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
                  Hole circle
                </span>
                <span className="inline-flex items-center gap-1 text-red-400">
                  <span className="w-2 h-2 rounded-full bg-red-500 inline-block" />
                  Avatar circle
                </span>
              </span>
            </div>

            {/* Safe-box visual frame (16px inset dashed guide, strictly overflow-visible) */}
            <div className="relative rounded-xl border border-dashed border-[#38B6FF]/40 bg-[#070B14]/70 p-4 min-h-[380px] flex flex-col justify-between gap-6 overflow-visible">
              {/* Top Row: Top-Left & Top-Right Corners */}
              <div className="flex items-start justify-between gap-4 overflow-visible">
                <div className="flex flex-col items-start gap-1 overflow-visible">
                  <span className="text-[9px] font-mono-num uppercase text-[#91A1B5]">Top-Left</span>
                  <AvatarWithFrame
                    avatar={SAMPLE_AVATAR_SVG}
                    name="TL"
                    frame={selectedFrameId}
                    size={selectedSize}
                    reserveMargin={true}
                    cornerFit={cornerSafeBox}
                    showGuides={true}
                    onFrameLayout={handleCornerMetrics}
                  />
                </div>
                <div className="flex flex-col items-end gap-1 overflow-visible">
                  <span className="text-[9px] font-mono-num uppercase text-[#91A1B5]">Top-Right</span>
                  <AvatarWithFrame
                    avatar={SAMPLE_AVATAR_SVG}
                    name="TR"
                    frame={selectedFrameId}
                    size={selectedSize}
                    reserveMargin={true}
                    cornerFit={cornerSafeBox}
                    showGuides={true}
                  />
                </div>
              </div>

              {/* Center Row: Center Placement (Unscaled reference) */}
              <div className="flex flex-col items-center justify-center gap-1 overflow-visible">
                <span className="text-[9px] font-mono-num uppercase text-emerald-300">
                  Center ({selectedSize}px nominal)
                </span>
                <AvatarWithFrame
                  avatar={SAMPLE_AVATAR_SVG}
                  name="CT"
                  frame={selectedFrameId}
                  size={selectedSize}
                  reserveMargin={true}
                  showGuides={true}
                  onFrameLayout={handleCenterMetrics}
                />
              </div>

              {/* Bottom Row: Bottom-Left & Bottom-Right Corners */}
              <div className="flex items-end justify-between gap-4 overflow-visible">
                <div className="flex flex-col items-start gap-1 overflow-visible">
                  <AvatarWithFrame
                    avatar={SAMPLE_AVATAR_SVG}
                    name="BL"
                    frame={selectedFrameId}
                    size={selectedSize}
                    reserveMargin={true}
                    cornerFit={cornerSafeBox}
                    showGuides={true}
                  />
                  <span className="text-[9px] font-mono-num uppercase text-[#91A1B5]">Bottom-Left</span>
                </div>
                <div className="flex flex-col items-end gap-1 overflow-visible">
                  <AvatarWithFrame
                    avatar={SAMPLE_AVATAR_SVG}
                    name="BR"
                    frame={selectedFrameId}
                    size={selectedSize}
                    reserveMargin={true}
                    cornerFit={cornerSafeBox}
                    showGuides={true}
                  />
                  <span className="text-[9px] font-mono-num uppercase text-[#91A1B5]">Bottom-Right</span>
                </div>
              </div>
            </div>
          </div>

          {/* Printed Detected & Computed Values */}
          <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-white">Detected &amp; Computed Values</h4>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleLogNow}
                  className="px-2.5 py-1 rounded-lg bg-[#111A28] hover:bg-[#18253A] border border-[#24364A] text-[11px] font-semibold text-[#C7D0DA] hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  {loggedNotice ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <RefreshCw className="w-3 h-3" />
                  )}
                  <span>{loggedNotice ? 'Logged' : 'Log to Debug log'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="px-2.5 py-1 rounded-lg bg-[#111A28] hover:bg-[#18253A] border border-[#24364A] text-[11px] font-semibold text-[#C7D0DA] hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  {copied ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            {centerMetrics ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] font-mono-num">
                <div className="rounded-lg bg-[#0F1726] border border-[#1E2E47] p-2">
                  <div className="text-[10px] text-[#91A1B5]">Source / Loaded</div>
                  <div className="text-white font-semibold truncate">
                    {centerMetrics.source} · {centerMetrics.frameLoaded ? 'OK' : 'loading'}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0F1726] border border-[#1E2E47] p-2">
                  <div className="text-[10px] text-[#91A1B5]">innerRatio</div>
                  <div className="text-emerald-300 font-semibold">
                    {centerMetrics.innerRatio.toFixed(4)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0F1726] border border-[#1E2E47] p-2">
                  <div className="text-[10px] text-[#91A1B5]">Hole Center (norm)</div>
                  <div className="text-emerald-300 font-semibold">
                    ({centerMetrics.holeCenterX.toFixed(4)}, {centerMetrics.holeCenterY.toFixed(4)})
                  </div>
                </div>
                <div className="rounded-lg bg-[#0F1726] border border-[#1E2E47] p-2">
                  <div className="text-[10px] text-[#91A1B5]">Hole Diameter (canvas)</div>
                  <div className="text-white font-semibold">
                    {centerMetrics.holeDiameterPx}px / {centerMetrics.canvasWidth}x{centerMetrics.canvasHeight}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0F1726] border border-[#1E2E47] p-2">
                  <div className="text-[10px] text-[#91A1B5]">Opaque BBox (0..1)</div>
                  <div className="text-sky-300 font-semibold">
                    [{centerMetrics.opaqueBounds.minX.toFixed(2)},{centerMetrics.opaqueBounds.minY.toFixed(2)}..
                    {centerMetrics.opaqueBounds.maxX.toFixed(2)},{centerMetrics.opaqueBounds.maxY.toFixed(2)}]
                  </div>
                </div>
                <div className="rounded-lg bg-[#0F1726] border border-[#1E2E47] p-2">
                  <div className="text-[10px] text-[#91A1B5]">Overflow (T / R / B / L)</div>
                  <div className="text-amber-300 font-semibold">
                    {centerMetrics.overflowTop} / {centerMetrics.overflowRight} / {centerMetrics.overflowBottom} / {centerMetrics.overflowLeft}px
                  </div>
                </div>
                <div className="rounded-lg bg-[#0F1726] border border-[#1E2E47] p-2">
                  <div className="text-[10px] text-[#91A1B5]">Frame Draw Width</div>
                  <div className="text-white font-semibold">
                    {centerMetrics.frameWidthPx}px (avatar +2% overlap)
                  </div>
                </div>
                <div className="rounded-lg bg-[#0F1726] border border-[#1E2E47] p-2">
                  <div className="text-[10px] text-[#91A1B5]">Corner Fit Scale</div>
                  <div className="text-violet-300 font-semibold">
                    {cornerMetrics
                      ? `${cornerMetrics.fitScale.toFixed(3)}x (${cornerMetrics.effectiveAvatarSize}px)`
                      : '1.000x'}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0F1726] border border-[#1E2E47] p-2">
                  <div className="text-[10px] text-[#91A1B5]">Name Start Offset</div>
                  <div className="text-white font-semibold">
                    +{cornerMetrics ? cornerMetrics.nameOffsetLeft : centerMetrics.nameOffsetLeft}px (R + 12px)
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#91A1B5]">Measuring frame image...</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
