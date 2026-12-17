import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Crosshair,
  RotateCcw,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import {
  DEFAULT_FALLBACK_INNER_RATIO,
  FRAME_REGISTRY,
  clearDevFrameCalibrationOverride,
  getAllEffectiveFrameOverrides,
  setDevFrameCalibrationOverride,
  subscribeFrameCalibration,
  type FrameCalibrationOverride,
  type FrameEffectTier,
} from '../config/frameCalibration';
import {
  analyzeFrameImage,
  getCachedFrameAutoFit,
  type FrameAutoFitResult,
} from '../lib/frameAutoFit';
import { AvatarWithFrame } from './AvatarWithFrame';
import { useAuth } from '../context/AuthContext';

interface FrameCalibrationModalProps {
  onClose: () => void;
}

const PREVIEW_SIZES = [24, 40, 56, 96, 120] as const;

export function FrameCalibrationModal({ onClose }: FrameCalibrationModalProps) {
  const { rivoUser } = useAuth();
  const [selectedId, setSelectedId] = useState<string>(FRAME_REGISTRY[0]?.id || 'vip_royal_lion_crown');
  const [autoFits, setAutoFits] = useState<Record<string, FrameAutoFitResult>>({});
  const [overrides, setOverrides] = useState<Record<string, FrameCalibrationOverride>>(() =>
    getAllEffectiveFrameOverrides()
  );
  const [showGuides, setShowGuides] = useState(true);
  const [tierPreview, setTierPreview] = useState<'AUTO' | FrameEffectTier>('AUTO');
  const [copied, setCopied] = useState(false);

  // Sync developer calibration overrides live
  useEffect(() => {
    setOverrides(getAllEffectiveFrameOverrides());
    return subscribeFrameCalibration(() => {
      setOverrides(getAllEffectiveFrameOverrides());
    });
  }, []);

  // Pre-analyze all frames so every row shows its detected innerRatio & dominant color
  useEffect(() => {
    let cancelled = false;
    for (const frame of FRAME_REGISTRY) {
      const cacheKey = `${frame.id}|${frame.imageUrl}`;
      const cached = getCachedFrameAutoFit(cacheKey);
      if (cached) {
        setAutoFits((prev) => (prev[frame.id] ? prev : { ...prev, [frame.id]: cached }));
        continue;
      }
      void analyzeFrameImage(
        cacheKey,
        frame.imageUrl,
        frame.fallbackRgb,
        frame.fallbackSecondaryRgb
      ).then((res) => {
        if (!cancelled) {
          setAutoFits((prev) => ({ ...prev, [frame.id]: res }));
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const activeFrame = useMemo(
    () => FRAME_REGISTRY.find((f) => f.id === selectedId) || FRAME_REGISTRY[0],
    [selectedId]
  );

  const detected = activeFrame ? autoFits[activeFrame.id] : undefined;
  const savedOverride = activeFrame ? overrides[activeFrame.id] : undefined;

  const currentInnerRatio =
    savedOverride?.innerRatio ?? detected?.innerRatio ?? DEFAULT_FALLBACK_INNER_RATIO;
  const currentOffsetX = savedOverride?.offsetX ?? detected?.offsetX ?? 0;
  const currentOffsetY = savedOverride?.offsetY ?? detected?.offsetY ?? 0;

  const updateActiveSlider = (patch: Partial<Pick<FrameCalibrationOverride, 'innerRatio' | 'offsetX' | 'offsetY'>>) => {
    if (!activeFrame) return;
    setDevFrameCalibrationOverride({
      id: activeFrame.id,
      innerRatio: Number((patch.innerRatio ?? currentInnerRatio).toFixed(4)),
      offsetX: Number((patch.offsetX ?? currentOffsetX).toFixed(4)),
      offsetY: Number((patch.offsetY ?? currentOffsetY).toFixed(4)),
    });
  };

  const buildExportConfigText = () => {
    const entries: Record<string, FrameCalibrationOverride> = {};
    for (const f of FRAME_REGISTRY) {
      const ov = overrides[f.id];
      const auto = autoFits[f.id];
      entries[f.id] = {
        id: f.id,
        innerRatio: Number((ov?.innerRatio ?? auto?.innerRatio ?? DEFAULT_FALLBACK_INNER_RATIO).toFixed(4)),
        offsetX: Number((ov?.offsetX ?? auto?.offsetX ?? 0).toFixed(4)),
        offsetY: Number((ov?.offsetY ?? auto?.offsetY ?? 0).toFixed(4)),
      };
    }
    return JSON.stringify(entries, null, 2);
  };

  const handleCopyConfig = async () => {
    const text = buildExportConfigText();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2200);
      } catch {
        // ignore
      }
    }
  };

  const forcedTierProp: FrameEffectTier | undefined =
    tierPreview === 'AUTO' ? undefined : tierPreview;

  return (
    <div
      className="fixed inset-0 z-[96] bg-black/82 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[#0B111D] border border-[#24364A] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-[#24364A] bg-[#10192A]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[#38B6FF] shrink-0" />
              <h3 className="text-sm sm:text-base font-bold text-white truncate">
                Developer · Frame Calibration ({FRAME_REGISTRY.length} Frames)
              </h3>
            </div>
            <p className="text-[11px] text-[#91A1B5] mt-0.5">
              72-ray auto-fit + live sliders for innerRatio and hole offsets. Changes preview instantly across all sizes.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyConfig()}
              className="min-h-[34px] px-3 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied Config' : 'Copy config'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Frame Calibration"
              className="w-8 h-8 rounded-lg bg-[#070A10] border border-[#24364A] text-[#C7D0DA] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto grid md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-[#24364A]">
          {/* Left: Frame List */}
          <div className="md:col-span-5 p-3 sm:p-4 space-y-2 max-h-[34vh] md:max-h-none overflow-y-auto bg-[#090F1A]">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#91A1B5] px-1">
              All Registered Frames
            </p>
            {FRAME_REGISTRY.map((frame) => {
              const isSelected = frame.id === activeFrame?.id;
              const auto = autoFits[frame.id];
              const ov = overrides[frame.id];
              const rgb = auto?.dominantRgb || frame.fallbackRgb;
              return (
                <button
                  key={frame.id}
                  type="button"
                  onClick={() => setSelectedId(frame.id)}
                  className={`w-full p-2.5 rounded-xl border flex items-center gap-3 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#13223A] border-[#38B6FF]'
                      : 'bg-[#0D1627] border-[#1E2E47] hover:border-[#38B6FF]/50'
                  }`}
                >
                  <div className="shrink-0 overflow-visible">
                    <AvatarWithFrame
                      avatar={rivoUser?.avatarUrl}
                      name={rivoUser?.username || 'RIVO'}
                      frame={frame.id}
                      size={36}
                      forceEffectTier={0}
                      reserveMargin={false}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="text-xs font-bold text-white truncate">{frame.name}</p>
                      {ov && (
                        <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 shrink-0">
                          Tuned
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] font-mono-num text-[#91A1B5] truncate">
                      {frame.id} · r={((ov?.innerRatio ?? auto?.innerRatio ?? DEFAULT_FALLBACK_INNER_RATIO)).toFixed(3)}
                    </p>
                  </div>
                  <span
                    className="w-3.5 h-3.5 rounded-full border border-white/30 shrink-0"
                    title={`Dominant RGB(${rgb.join(', ')})`}
                    style={{ backgroundColor: `rgb(${rgb.join(',')})` }}
                  />
                </button>
              );
            })}
          </div>

          {/* Right: Live Preview + Sliders */}
          {activeFrame && (
            <div className="md:col-span-7 p-4 sm:p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-[#38B6FF]">
                    {activeFrame.category === 'VIP' ? 'VIP Exclusive Frame' : 'Shop Animated Frame'}
                  </p>
                  <h4 className="text-base font-bold text-white">{activeFrame.name}</h4>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowGuides((g) => !g)}
                    className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                      showGuides
                        ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                        : 'bg-[#111A28] border-[#24364A] text-[#91A1B5]'
                    }`}
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span>Guides</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => clearDevFrameCalibrationOverride(activeFrame.id)}
                    className="min-h-[30px] px-2.5 rounded-lg bg-[#111A28] hover:bg-[#192840] border border-[#24364A] text-[11px] font-semibold text-[#C7D0DA] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Auto-Fit</span>
                  </button>
                </div>
              </div>

              {/* Effect Tier Preview Selector */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#91A1B5] inline-flex items-center gap-1 mr-1">
                  <Sparkles className="w-3.5 h-3.5 text-[#F5C451]" />
                  <span>Effect Tier:</span>
                </span>
                {(
                  [
                    ['AUTO', 'Auto'],
                    [0, 'Static'],
                    [1, 'VIP 1–4'],
                    [2, 'VIP 5–9'],
                    [3, 'VIP 10–12'],
                    [4, 'VIP 13–15'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={String(val)}
                    type="button"
                    onClick={() => setTierPreview(val)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-semibold border cursor-pointer ${
                      tierPreview === val
                        ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                        : 'bg-[#111A28] border-[#24364A] text-[#91A1B5] hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Multi-Size Live Alignment Strip (24 / 40 / 56 / 120px) */}
              <div className="rounded-2xl bg-[#070B14] border border-[#24364A] p-4 sm:p-5">
                <div className="flex flex-wrap items-end justify-around gap-4 py-2 overflow-visible">
                  {PREVIEW_SIZES.map((sz) => (
                    <div key={sz} className="flex flex-col items-center gap-2 overflow-visible">
                      <AvatarWithFrame
                        avatar={rivoUser?.avatarUrl}
                        name={rivoUser?.username || 'RIVO'}
                        frame={activeFrame.id}
                        size={sz}
                        overrideCalibration={{
                          id: activeFrame.id,
                          innerRatio: currentInnerRatio,
                          offsetX: currentOffsetX,
                          offsetY: currentOffsetY,
                        }}
                        forceEffectTier={forcedTierProp}
                        showGuides={showGuides}
                      />
                      <span className="text-[10px] font-mono-num text-[#91A1B5]">{sz}px</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Auto-fit telemetry + extracted dominant colors */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-2.5">
                  <p className="text-[10px] text-[#91A1B5]">Detector</p>
                  <p className="font-mono-num font-bold text-white">
                    {detected?.detected ? '72-Ray OK' : 'Config Override'}
                  </p>
                </div>
                <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-2.5">
                  <p className="text-[10px] text-[#91A1B5]">Auto innerRatio</p>
                  <p className="font-mono-num font-bold text-[#38B6FF]">
                    {(detected?.innerRatio ?? DEFAULT_FALLBACK_INNER_RATIO).toFixed(3)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-2.5">
                  <p className="text-[10px] text-[#91A1B5]">Auto Offset</p>
                  <p className="font-mono-num font-bold text-white">
                    {(detected?.offsetX ?? 0).toFixed(3)}, {(detected?.offsetY ?? 0).toFixed(3)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-2.5">
                  <p className="text-[10px] text-[#91A1B5]">Dominant Tint</p>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-white/30"
                      style={{
                        backgroundColor: `rgb(${(detected?.dominantRgb || activeFrame.fallbackRgb).join(',')})`,
                      }}
                    />
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-white/30"
                      style={{
                        backgroundColor: `rgb(${(detected?.secondaryRgb || activeFrame.fallbackSecondaryRgb).join(',')})`,
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Calibration Sliders */}
              <div className="space-y-3.5 rounded-2xl bg-[#111A28] border border-[#24364A] p-4">
                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">innerRatio (hole diameter / frame width)</span>
                    <span className="font-mono-num text-[#38B6FF] font-bold">
                      {currentInnerRatio.toFixed(3)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.35}
                    max={0.88}
                    step={0.005}
                    value={currentInnerRatio}
                    onChange={(e) => updateActiveSlider({ innerRatio: Number(e.target.value) })}
                    className="w-full accent-[#38B6FF] cursor-pointer"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">offsetX (horizontal hole center)</span>
                    <span className="font-mono-num text-[#38B6FF] font-bold">
                      {currentOffsetX.toFixed(3)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-0.2}
                    max={0.2}
                    step={0.005}
                    value={currentOffsetX}
                    onChange={(e) => updateActiveSlider({ offsetX: Number(e.target.value) })}
                    className="w-full accent-[#38B6FF] cursor-pointer"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">offsetY (vertical hole center)</span>
                    <span className="font-mono-num text-[#38B6FF] font-bold">
                      {currentOffsetY.toFixed(3)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-0.2}
                    max={0.2}
                    step={0.005}
                    value={currentOffsetY}
                    onChange={(e) => updateActiveSlider({ offsetY: Number(e.target.value) })}
                    className="w-full accent-[#38B6FF] cursor-pointer"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
