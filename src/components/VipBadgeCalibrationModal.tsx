import React, { useEffect, useState } from 'react';
import { Check, Copy, Crown, RotateCcw, X } from 'lucide-react';
import {
  VIP_BADGE_LEVELS,
  clearDevVipBadgeCalibrationOverride,
  getAllEffectiveVipBadgeCalibrations,
  getDevVipBadgeOverrides,
  setDevVipBadgeCalibrationOverride,
  subscribeVipBadgeCalibration,
  type VipBadgeCalibrationEntry,
} from '../config/vipBadgeCalibration';
import { VipBadge } from './VipBadge';

interface VipBadgeCalibrationModalProps {
  onClose: () => void;
}

const PREVIEW_SIZES = [24, 32, 40, 56] as const;

export function VipBadgeCalibrationModal({ onClose }: VipBadgeCalibrationModalProps) {
  const [selectedLevel, setSelectedLevel] = useState<number>(6);
  const [allCalibrations, setAllCalibrations] = useState<Record<number, VipBadgeCalibrationEntry>>(
    () => getAllEffectiveVipBadgeCalibrations()
  );
  const [devOverrides, setDevOverrides] = useState<Record<number, VipBadgeCalibrationEntry>>(() =>
    getDevVipBadgeOverrides()
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const sync = () => {
      setAllCalibrations(getAllEffectiveVipBadgeCalibrations());
      setDevOverrides(getDevVipBadgeOverrides());
    };
    sync();
    return subscribeVipBadgeCalibration(sync);
  }, []);

  const current = allCalibrations[selectedLevel] || {
    level: selectedLevel,
    offsetX: 0,
    offsetY: 0.04,
    scale: 1,
  };

  const updateSlider = (
    patch: Partial<Pick<VipBadgeCalibrationEntry, 'offsetX' | 'offsetY' | 'scale'>>
  ) => {
    setDevVipBadgeCalibrationOverride({
      level: selectedLevel,
      offsetX: Number((patch.offsetX ?? current.offsetX).toFixed(4)),
      offsetY: Number((patch.offsetY ?? current.offsetY).toFixed(4)),
      scale: Number((patch.scale ?? current.scale).toFixed(3)),
    });
  };

  const handleCopyConfig = async () => {
    const payload: Record<number, { offsetX: number; offsetY: number; scale: number }> = {};
    for (const lvl of VIP_BADGE_LEVELS) {
      const entry = allCalibrations[lvl];
      payload[lvl] = {
        offsetX: Number((entry?.offsetX ?? 0).toFixed(4)),
        offsetY: Number((entry?.offsetY ?? 0.04).toFixed(4)),
        scale: Number((entry?.scale ?? 1).toFixed(3)),
      };
    }
    const text = JSON.stringify(payload, null, 2);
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
              <Crown className="w-4 h-4 text-[#F5C451] shrink-0" />
              <h3 className="text-sm sm:text-base font-bold text-white truncate">
                Developer · VIP badge calibration (VIP 1–15)
              </h3>
            </div>
            <p className="text-[11px] text-[#91A1B5] mt-0.5">
              Fine-tune per-level metallic plate offsetX, offsetY and scale across 24, 32, 40 and 56px.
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
              aria-label="Close VIP badge calibration"
              className="w-8 h-8 rounded-lg bg-[#070A10] border border-[#24364A] text-[#C7D0DA] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {/* Selected Level Live Sliders + 4-Size Preview */}
          <div className="rounded-2xl bg-[#10192A] border border-[#24364A] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <VipBadge level={selectedLevel} size={40} />
                <div>
                  <h4 className="text-sm font-bold text-white">Selected: Level {selectedLevel}</h4>
                  <p className="text-[11px] font-mono-num text-[#91A1B5]">
                    offsetX={current.offsetX.toFixed(3)} · offsetY={current.offsetY.toFixed(3)} · scale={current.scale.toFixed(2)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => clearDevVipBadgeCalibrationOverride(selectedLevel)}
                  className="min-h-[30px] px-2.5 rounded-lg bg-[#111A28] hover:bg-[#192840] border border-[#24364A] text-[11px] font-semibold text-[#C7D0DA] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Lv.{selectedLevel}</span>
                </button>
                <button
                  type="button"
                  onClick={() => clearDevVipBadgeCalibrationOverride()}
                  className="min-h-[30px] px-2.5 rounded-lg bg-[#111A28] hover:bg-rose-500/20 border border-[#24364A] hover:border-rose-400/40 text-[11px] font-semibold text-[#C7D0DA] hover:text-rose-200 cursor-pointer"
                >
                  Reset All
                </button>
              </div>
            </div>

            {/* Selected Level at 24 / 32 / 40 / 56px */}
            <div className="rounded-xl bg-[#070B14] border border-[#24364A] p-4">
              <div className="flex flex-wrap items-end justify-around gap-5">
                {PREVIEW_SIZES.map((sz) => (
                  <div key={sz} className="flex flex-col items-center gap-2">
                    <VipBadge
                      level={selectedLevel}
                      size={sz}
                      overrideCalibration={current}
                    />
                    <span className="text-[10px] font-mono-num text-[#91A1B5]">{sz}px</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Sliders */}
            <div className="grid sm:grid-cols-3 gap-4">
              <label className="block space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">offsetX</span>
                  <span className="font-mono-num text-[#38B6FF] font-bold">
                    {current.offsetX.toFixed(3)}
                  </span>
                </div>
                <input
                  type="range"
                  min={-0.25}
                  max={0.25}
                  step={0.005}
                  value={current.offsetX}
                  onChange={(e) => updateSlider({ offsetX: Number(e.target.value) })}
                  className="w-full accent-[#38B6FF] cursor-pointer"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">offsetY</span>
                  <span className="font-mono-num text-[#38B6FF] font-bold">
                    {current.offsetY.toFixed(3)}
                  </span>
                </div>
                <input
                  type="range"
                  min={-0.25}
                  max={0.25}
                  step={0.005}
                  value={current.offsetY}
                  onChange={(e) => updateSlider({ offsetY: Number(e.target.value) })}
                  className="w-full accent-[#38B6FF] cursor-pointer"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">scale</span>
                  <span className="font-mono-num text-[#38B6FF] font-bold">
                    {current.scale.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.6}
                  max={1.5}
                  step={0.01}
                  value={current.scale}
                  onChange={(e) => updateSlider({ scale: Number(e.target.value) })}
                  className="w-full accent-[#38B6FF] cursor-pointer"
                />
              </label>
            </div>
          </div>

          {/* All 15 Badges Matrix at 24 / 32 / 40 / 56px */}
          <div className="space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#91A1B5]">
              All 15 VIP Badges · Tap any row to fine-tune (24px / 32px / 40px / 56px)
            </p>
            <div className="grid gap-2">
              {VIP_BADGE_LEVELS.map((lvl) => {
                const isSelected = lvl === selectedLevel;
                const entry = allCalibrations[lvl];
                const isTuned = Boolean(devOverrides[lvl]);
                return (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setSelectedLevel(lvl)}
                    className={`w-full rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#13223A] border-[#38B6FF]'
                        : 'bg-[#0D1627] border-[#1E2E47] hover:border-[#38B6FF]/50'
                    }`}
                  >
                    <div className="min-w-[110px]">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-white">Level {lvl}</span>
                        {isTuned && (
                          <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200">
                            Tuned
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] font-mono-num text-[#91A1B5]">
                        x:{(entry?.offsetX ?? 0).toFixed(2)} y:{(entry?.offsetY ?? 0.04).toFixed(2)} s:{(entry?.scale ?? 1).toFixed(2)}
                      </p>
                    </div>

                    <div className="flex items-end gap-4 sm:gap-6">
                      {PREVIEW_SIZES.map((sz) => (
                        <div key={sz} className="flex flex-col items-center gap-1">
                          <VipBadge level={lvl} size={sz} overrideCalibration={entry} />
                          <span className="text-[9px] font-mono-num text-[#7B8FA8]">{sz}</span>
                        </div>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default VipBadgeCalibrationModal;
