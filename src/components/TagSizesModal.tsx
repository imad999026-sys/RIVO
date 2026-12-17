import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Grid3X3,
  Ruler,
  Scissors,
  X,
} from 'lucide-react';
import { PROFILE_UI_CONFIG } from '../config/profileConfig';
import {
  ALL_PROFILE_TAG_DEFINITIONS,
  computeFixedTagSlotForContainerWidth,
  renderTagBitmapToFixedSlot,
  type RenderedTagSlotBitmap,
} from '../lib/tagSlotNormalizer';

interface TagSizesModalProps {
  onClose: () => void;
}

const VIEWPORT_PRESETS = [360, 393, 430] as const;
const PREVIEW_COUNTS = [3, 6, 9, 16] as const;

export function TagSizesModal({ onClose }: TagSizesModalProps) {
  const [viewportWidth, setViewportWidth] = useState<number>(393);
  const [previewCount, setPreviewCount] = useState<number>(9);
  const [sortByStretch, setSortByStretch] = useState<boolean>(false);
  const [renderedById, setRenderedById] = useState<Record<string, RenderedTagSlotBitmap>>({});

  const slot = useMemo(
    () =>
      computeFixedTagSlotForContainerWidth(
        viewportWidth,
        PROFILE_UI_CONFIG.tagSlotRatio
      ),
    [viewportWidth]
  );

  useEffect(() => {
    let cancelled = false;

    const loadAll = async () => {
      const results = await Promise.all(
        ALL_PROFILE_TAG_DEFINITIONS.map(async (tag) => {
          const rendered = await renderTagBitmapToFixedSlot({
            tagId: `dev_slot_${viewportWidth}_${tag.id}`,
            tagName: tag.name,
            srcUrl: tag.imageUrl,
            slotWidth: slot.width,
            slotHeight: slot.height,
          });
          return [tag.id, rendered] as const;
        })
      );
      if (cancelled) return;
      const next: Record<string, RenderedTagSlotBitmap> = {};
      for (const [id, item] of results) {
        if (item) next[id] = item;
      }
      setRenderedById(next);
    };

    void loadAll();
    return () => {
      cancelled = true;
    };
  }, [viewportWidth, slot.width, slot.height]);

  const visibleTags = useMemo(() => {
    const list = [...ALL_PROFILE_TAG_DEFINITIONS];
    if (sortByStretch) {
      list.sort((a, b) => {
        const da = Math.abs((renderedById[a.id]?.stretchFactor ?? 1) - 1);
        const db = Math.abs((renderedById[b.id]?.stretchFactor ?? 1) - 1);
        return db - da;
      });
    }
    return list;
  }, [renderedById, sortByStretch]);

  const previewTags = useMemo(
    () => ALL_PROFILE_TAG_DEFINITIONS.slice(0, previewCount),
    [previewCount]
  );

  const summary = useMemo(() => {
    const items = Object.values(renderedById);
    let splitCount = 0;
    let flaggedCount = 0;
    let maxStretch = 1;
    let minStretch = 1;
    if (items.length > 0) {
      maxStretch = items[0].stretchFactor;
      minStretch = items[0].stretchFactor;
      for (const item of items) {
        if (item.renderMode === 'split_icon_text') splitCount += 1;
        if (item.needsNewImage) flaggedCount += 1;
        if (item.stretchFactor > maxStretch) maxStretch = item.stretchFactor;
        if (item.stretchFactor < minStretch) minStretch = item.stretchFactor;
      }
    }
    return {
      measured: items.length,
      splitCount,
      flaggedCount,
      minStretch,
      maxStretch,
    };
  }, [renderedById]);

  return (
    <div
      className="fixed inset-0 z-[96] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[#0B111D] border border-[#24364A] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3.5 border-b border-[#24364A] bg-[#10192A]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Ruler className="w-4 h-4 text-[#38B6FF] shrink-0" />
              <h3 className="text-sm font-bold text-white truncate">
                Developer · Tag sizes
              </h3>
              <span className="text-[11px] font-mono-num text-[#91A1B5]">
                ({ALL_PROFILE_TAG_DEFINITIONS.length} tags)
              </span>
            </div>
            <p className="text-[11px] text-[#91A1B5] mt-0.5">
              Fixed 3-col slot ·{' '}
              <span className="text-white font-mono-num font-semibold">
                tagSlotRatio = {PROFILE_UI_CONFIG.tagSlotRatio}
              </span>{' '}
              · trim alpha &gt; {PROFILE_UI_CONFIG.tagAlphaThreshold} ·{' '}
              {PROFILE_UI_CONFIG.tagCanvasResolutionScale}× bitmap
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Tag sizes"
            className="w-8 h-8 rounded-lg bg-[#070A10] border border-[#24364A] text-[#C7D0DA] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Viewport Simulator & Live 3-Column Fixed-Slot Preview */}
        <div className="px-4 py-3 border-b border-[#24364A]/80 bg-[#0D1524] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] text-[#91A1B5]">Viewport:</span>
              {VIEWPORT_PRESETS.map((vw) => (
                <button
                  key={vw}
                  type="button"
                  onClick={() => setViewportWidth(vw)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-mono-num font-semibold border cursor-pointer transition-colors ${
                    viewportWidth === vw
                      ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                      : 'bg-[#070A10] border-[#24364A] text-[#91A1B5] hover:text-white'
                  }`}
                >
                  {vw}px
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-[11px] font-mono-num">
              <span className="text-[#91A1B5]">
                Slot{' '}
                <strong className="text-[#38B6FF]">
                  {slot.width.toFixed(1)} × {slot.height.toFixed(1)}px
                </strong>
              </span>
              <span className="text-[#91A1B5]">
                · inner {slot.innerWidth}px
              </span>
            </div>
          </div>

          {/* Live 3-Column Grid Preview at exact simulated viewport width */}
          <div className="rounded-xl bg-[#070A10] border border-[#24364A]/80 py-3 px-3 space-y-2 overflow-x-auto">
            <div className="flex items-center justify-between gap-2 text-[10px] text-[#91A1B5]">
              <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-wider">
                <Grid3X3 className="w-3 h-3 text-[#38B6FF]" />
                <span>
                  Live 3-Col Grid ({viewportWidth}px · 16px pad · 8px gap)
                </span>
              </span>
              <div className="flex items-center gap-1">
                {PREVIEW_COUNTS.map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setPreviewCount(cnt)}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono-num font-semibold border cursor-pointer ${
                      previewCount === cnt
                        ? 'bg-[#087FFF]/25 border-[#38B6FF] text-white'
                        : 'bg-[#0B111D] border-[#24364A] text-[#91A1B5] hover:text-white'
                    }`}
                  >
                    {cnt} tags
                  </button>
                ))}
              </div>
            </div>

            <div
              style={{ width: `${viewportWidth}px` }}
              className="mx-auto px-4 py-2 rounded-lg bg-[#0A0F1A] border border-[#24364A]/60"
            >
              <div className="grid grid-cols-3 gap-2">
                {previewTags.map((tag) => {
                  const m = renderedById[tag.id];
                  return (
                    <div
                      key={tag.id}
                      title={`${tag.name} — Slot ${slot.width.toFixed(1)}×${slot.height.toFixed(1)}px${m ? ` · Stretch ${m.stretchFactor.toFixed(2)}×` : ''}`}
                      style={{ width: '100%', height: `${slot.height}px` }}
                      className="block p-0 m-0 border-0 bg-transparent overflow-hidden"
                    >
                      <img
                        src={m?.bitmapUrl || tag.imageUrl}
                        alt={tag.name}
                        draggable={false}
                        className="w-full h-full object-fill block select-none"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Summary Bar & Sort Toggle */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap text-[11px] font-mono-num text-[#91A1B5]">
              <span>
                Stretch range:{' '}
                <strong className="text-white">
                  {summary.minStretch.toFixed(2)}× – {summary.maxStretch.toFixed(2)}×
                </strong>
              </span>
              {summary.splitCount > 0 && (
                <span className="text-sky-300">
                  · {summary.splitCount} icon/text split
                </span>
              )}
              {summary.flaggedCount > 0 && (
                <span className="text-amber-300">
                  · {summary.flaggedCount} needs new image
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSortByStretch((v) => !v)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border inline-flex items-center gap-1 cursor-pointer transition-colors shrink-0 ${
                sortByStretch
                  ? 'bg-[#087FFF]/20 border-[#087FFF]/50 text-[#7CC4FF]'
                  : 'bg-[#070A10] border-[#24364A] text-[#91A1B5] hover:text-white'
              }`}
            >
              <ArrowUpDown className="w-3 h-3" />
              <span>{sortByStretch ? 'Sorted: Most stretched' : 'Sort by stretch'}</span>
            </button>
          </div>
        </div>

        {/* Full Tag Measurement Table */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2">
          {visibleTags.map((tag) => {
            const m = renderedById[tag.id];
            const isFlagged = Boolean(m?.needsNewImage);
            const isSplit = m?.renderMode === 'split_icon_text';
            const deviationPct = m ? Math.round(m.ratioDeviation * 100) : 0;

            return (
              <div
                key={tag.id}
                className={`rounded-xl border p-2.5 flex items-center gap-3 ${
                  isFlagged
                    ? 'bg-amber-500/[0.08] border-amber-400/45'
                    : isSplit
                      ? 'bg-sky-500/[0.08] border-sky-400/45'
                      : 'bg-[#111A28] border-[#24364A]'
                }`}
              >
                {/* Live Fixed W x H Slot Preview */}
                <div
                  style={{
                    width: `${slot.width}px`,
                    height: `${slot.height}px`,
                  }}
                  className="shrink-0 block p-0 m-0 border-0 bg-transparent overflow-hidden"
                >
                  <img
                    src={m?.bitmapUrl || tag.imageUrl}
                    alt={tag.name}
                    loading="lazy"
                    draggable={false}
                    className="w-full h-full object-fill block select-none"
                  />
                </div>

                {/* Measurements: Slot Size, Trimmed Size & Ratio, Stretch Factor */}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-semibold text-white truncate">
                      {tag.name}
                    </span>
                    <span className="text-[10px] text-[#91A1B5]">{tag.category}</span>
                    {isSplit && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/40 text-sky-300 text-[10px] font-semibold">
                        <Scissors className="w-2.5 h-2.5" />
                        <span>Icon/Text Split</span>
                      </span>
                    )}
                    {isFlagged && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[10px] font-semibold">
                        <AlertTriangle className="w-2.5 h-2.5" />
                        <span>needs a new image</span>
                      </span>
                    )}
                  </div>

                  {m ? (
                    <div className="flex items-center gap-x-3 gap-y-0.5 flex-wrap text-[11px] font-mono-num text-[#C7D0DA]">
                      <span>
                        Trimmed:{' '}
                        <strong className="text-white">
                          {m.trimmedWidth}×{m.trimmedHeight}
                        </strong>{' '}
                        <span className="text-[#91A1B5]">
                          (ratio {m.trimmedRatio.toFixed(3)})
                        </span>
                      </span>
                      <span>
                        Stretch:{' '}
                        <strong
                          className={
                            isFlagged
                              ? 'text-amber-300'
                              : Math.abs(m.stretchFactor - 1) <= 0.15
                                ? 'text-emerald-300'
                                : 'text-[#38B6FF]'
                          }
                        >
                          {m.stretchFactor.toFixed(2)}×
                        </strong>
                        <span className="text-[#91A1B5]"> ({deviationPct}% diff)</span>
                      </span>
                      {isSplit && (
                        <span>
                          Text stretch:{' '}
                          <strong className="text-sky-300">
                            {m.textStretchFactor.toFixed(2)}×
                          </strong>
                        </span>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#91A1B5]">Rendering 2× slot bitmap…</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
