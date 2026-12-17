import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bug,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Crown,
  FlaskConical,
  Ruler,
  Sliders,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { FrameCalibrationModal } from './FrameCalibrationModal';
import { FrameLabModal } from './FrameLabModal';
import { VipBadgeCalibrationModal } from './VipBadgeCalibrationModal';
import { TagSizesModal } from './TagSizesModal';
import { VoiceDiagnosticsModal } from './VoiceDiagnosticsModal';
import {
  clearDebugErrors,
  formatDebugLogText,
  getDebugErrors,
  getFrameDebugOverlay,
  getSeatGridOverlay,
  setFrameDebugOverlay,
  setSeatGridOverlay,
  subscribeDebugErrors,
  subscribeFrameDebugOverlay,
  subscribeSeatGridOverlay,
  type DebugLogEntry,
} from '../lib/debugLog';

export function DeveloperDebugLogCard() {
  const [entries, setEntries] = useState<DebugLogEntry[]>(() => getDebugErrors());
  const [open, setOpen] = useState(false);
  const [showFrameCalibration, setShowFrameCalibration] = useState(false);
  const [showFrameLab, setShowFrameLab] = useState(false);
  const [showVipBadgeCalibration, setShowVipBadgeCalibration] = useState(false);
  const [showTagSizes, setShowTagSizes] = useState(false);
  const [showVoiceDiagnostics, setShowVoiceDiagnostics] = useState(false);
  const [testingBigGift, setTestingBigGift] = useState(false);
  const [testBigGiftStatus, setTestBigGiftStatus] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [frameDebugOverlay, setFrameDebugOverlayState] = useState<boolean>(() =>
    getFrameDebugOverlay()
  );
  const [seatGridOverlay, setSeatGridOverlayState] = useState<boolean>(() =>
    getSeatGridOverlay()
  );

  const handleTestBigGiftBanner = async () => {
    if (testingBigGift) return;
    setTestingBigGift(true);
    setTestBigGiftStatus(null);
    try {
      const res = await apiRequest<{ deliveredCount: number; banner?: { id: string } }>(
        '/api/admin/dev/test-big-gift-banner',
        { method: 'POST', body: {} }
      );
      setTestBigGiftStatus(`Delivered to ${res.deliveredCount} online client(s)`);
      window.setTimeout(() => setTestBigGiftStatus(null), 4000);
    } catch (err: any) {
      setTestBigGiftStatus(err?.message || 'Failed to send test banner');
    } finally {
      setTestingBigGift(false);
    }
  };

  useEffect(() => {
    setEntries(getDebugErrors());
    const unsubErr = subscribeDebugErrors(() => {
      setEntries(getDebugErrors());
    });
    const unsubFrameDbg = subscribeFrameDebugOverlay(() => {
      setFrameDebugOverlayState(getFrameDebugOverlay());
    });
    const unsubSeatGrid = subscribeSeatGridOverlay(() => {
      setSeatGridOverlayState(getSeatGridOverlay());
    });
    return () => {
      unsubErr();
      unsubFrameDbg();
      unsubSeatGrid();
    };
  }, []);

  const handleCopy = async () => {
    const text = formatDebugLogText();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback copy via textarea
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
    <>
      <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Terminal className="w-4 h-4 text-[#38B6FF]" />
            <span>Developer</span>
          </h3>
          <span className="text-[11px] font-mono-num text-[#91A1B5]">
            {entries.length}/50 logged
          </span>
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="w-full py-2.5 px-3 rounded-xl bg-[#070A10] hover:bg-[#0D1524] border border-[#24364A] flex items-center justify-between text-xs text-[#C7D0DA] hover:text-white transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 font-semibold">
            <Bug className="w-4 h-4 text-amber-400" />
            <span>Debug log</span>
            {entries.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-rose-500/20 border border-rose-400/35 text-rose-200 text-[10px] font-mono-num">
                {entries.length}
              </span>
            )}
          </span>
          <ChevronRight className="w-4 h-4 text-[#91A1B5]" />
        </button>

        <button
          type="button"
          onClick={() => setShowFrameLab(true)}
          className="w-full py-2.5 px-3 rounded-xl bg-[#070A10] hover:bg-[#0D1524] border border-[#24364A] flex items-center justify-between text-xs text-[#C7D0DA] hover:text-white transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 font-semibold">
            <FlaskConical className="w-4 h-4 text-emerald-400" />
            <span>Frame lab</span>
          </span>
          <ChevronRight className="w-4 h-4 text-[#91A1B5]" />
        </button>

        <button
          type="button"
          onClick={() => setShowFrameCalibration(true)}
          className="w-full py-2.5 px-3 rounded-xl bg-[#070A10] hover:bg-[#0D1524] border border-[#24364A] flex items-center justify-between text-xs text-[#C7D0DA] hover:text-white transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 font-semibold">
            <Sliders className="w-4 h-4 text-[#38B6FF]" />
            <span>Frame calibration</span>
          </span>
          <ChevronRight className="w-4 h-4 text-[#91A1B5]" />
        </button>

        <button
          type="button"
          onClick={() => setShowVipBadgeCalibration(true)}
          className="w-full py-2.5 px-3 rounded-xl bg-[#070A10] hover:bg-[#0D1524] border border-[#24364A] flex items-center justify-between text-xs text-[#C7D0DA] hover:text-white transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 font-semibold">
            <Crown className="w-4 h-4 text-[#F5C451]" />
            <span>VIP badge calibration</span>
          </span>
          <ChevronRight className="w-4 h-4 text-[#91A1B5]" />
        </button>

        <button
          type="button"
          onClick={() => setShowTagSizes(true)}
          className="w-full py-2.5 px-3 rounded-xl bg-[#070A10] hover:bg-[#0D1524] border border-[#24364A] flex items-center justify-between text-xs text-[#C7D0DA] hover:text-white transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 font-semibold">
            <Ruler className="w-4 h-4 text-emerald-400" />
            <span>Tag sizes</span>
          </span>
          <ChevronRight className="w-4 h-4 text-[#91A1B5]" />
        </button>

        <button
          type="button"
          onClick={() => setShowVoiceDiagnostics(true)}
          className="w-full py-2.5 px-3 rounded-xl bg-[#070A10] hover:bg-[#0D1524] border border-[#24364A] flex items-center justify-between text-xs text-[#C7D0DA] hover:text-white transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 font-semibold">
            <Activity className="w-4 h-4 text-sky-400" />
            <span>Voice diagnostics</span>
          </span>
          <ChevronRight className="w-4 h-4 text-[#91A1B5]" />
        </button>

        {!import.meta.env.PROD && (
          <button
            type="button"
            disabled={testingBigGift}
            onClick={() => void handleTestBigGiftBanner()}
            className="w-full py-2.5 px-3 rounded-xl bg-[#070A10] hover:bg-[#0D1524] border border-[#F5C451]/45 flex items-center justify-between gap-2 text-xs text-[#FCE3A1] hover:text-white transition-colors disabled:opacity-55 cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 font-semibold">
              <Sparkles className="w-4 h-4 text-[#F5C451]" />
              <span>{testingBigGift ? 'Sending test banner...' : 'Test big-gift banner'}</span>
            </span>
            <span className="text-[10px] font-mono-num text-[#91A1B5] truncate">
              {testBigGiftStatus || '50K broadcast'}
            </span>
          </button>
        )}

        <div className="w-full py-2.5 px-3 rounded-xl bg-[#070A10] border border-[#24364A] flex items-center justify-between gap-3 text-xs">
          <div className="min-w-0">
            <p className="font-semibold text-[#C7D0DA]">Frame debug overlay</p>
            <p className="text-[10px] text-[#91A1B5]">
              Draws hole (green) &amp; avatar (red) circles and logs frame id, loaded, ratio, center &amp; overflow to Debug log
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={frameDebugOverlay}
            onClick={() => setFrameDebugOverlay(!frameDebugOverlay)}
            className={`relative w-10 h-5.5 rounded-full transition-colors cursor-pointer shrink-0 ${
              frameDebugOverlay ? 'bg-emerald-500' : 'bg-[#24364A]'
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white shadow transition-transform ${
                frameDebugOverlay ? 'translate-x-4.5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="w-full py-2.5 px-3 rounded-xl bg-[#070A10] border border-[#24364A] flex items-center justify-between gap-3 text-xs">
          <div className="min-w-0">
            <p className="font-semibold text-[#C7D0DA]">Seat grid overlay</p>
            <p className="text-[10px] text-[#91A1B5]">
              Draws target seat circles and center guidelines over the voice room stage (resets OFF on every restart)
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={seatGridOverlay}
            onClick={() => setSeatGridOverlay(!seatGridOverlay)}
            className={`relative w-10 h-5.5 rounded-full transition-colors cursor-pointer shrink-0 ${
              seatGridOverlay ? 'bg-emerald-500' : 'bg-[#24364A]'
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white shadow transition-transform ${
                seatGridOverlay ? 'translate-x-4.5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {showFrameLab && (
        <FrameLabModal onClose={() => setShowFrameLab(false)} />
      )}

      {showFrameCalibration && (
        <FrameCalibrationModal onClose={() => setShowFrameCalibration(false)} />
      )}

      {showVipBadgeCalibration && (
        <VipBadgeCalibrationModal onClose={() => setShowVipBadgeCalibration(false)} />
      )}

      {showTagSizes && (
        <TagSizesModal onClose={() => setShowTagSizes(false)} />
      )}

      <VoiceDiagnosticsModal
        open={showVoiceDiagnostics}
        onClose={() => setShowVoiceDiagnostics(false)}
      />

      {open && (
        <div
          className="fixed inset-0 z-[95] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[#0B111D] border border-[#24364A] shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 px-4 py-3.5 border-b border-[#24364A] bg-[#10192A]">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Bug className="w-4 h-4 text-amber-400 shrink-0" />
                  <h3 className="text-sm font-bold text-white truncate">
                    Developer · Debug Log
                  </h3>
                  <span className="text-[11px] font-mono-num text-[#91A1B5]">
                    ({entries.length}/50)
                  </span>
                </div>
                <p className="text-[11px] text-[#91A1B5] mt-0.5">
                  Captures the last 50 API &amp; runtime errors with URL, status, screen, and stack.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close Debug Log"
                className="w-8 h-8 rounded-lg bg-[#070A10] border border-[#24364A] text-[#C7D0DA] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Action bar */}
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[#24364A]/70 bg-[#0D1524]">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="min-h-[36px] px-3.5 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied Debug Log' : 'Copy Log'}</span>
              </button>
              <button
                type="button"
                disabled={entries.length === 0}
                onClick={() => {
                  clearDebugErrors();
                  setExpandedId(null);
                }}
                className="min-h-[36px] px-3 rounded-xl bg-[#111A28] hover:bg-rose-500/20 disabled:opacity-40 border border-[#24364A] hover:border-rose-400/40 text-xs font-semibold text-[#C7D0DA] hover:text-rose-200 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            </div>

            {/* Scrollable entries */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5">
              {entries.length === 0 ? (
                <div className="py-12 text-center space-y-1.5">
                  <p className="text-sm font-semibold text-white">No errors recorded</p>
                  <p className="text-xs text-[#91A1B5]">
                    Failed API requests and runtime errors will appear here automatically.
                  </p>
                </div>
              ) : (
                entries.map((entry) => {
                  const isExpanded = expandedId === entry.id;
                  const timeShort = (() => {
                    try {
                      return new Date(entry.ts).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      });
                    } catch {
                      return entry.time;
                    }
                  })();
                  return (
                    <div
                      key={entry.id}
                      className="rounded-xl bg-[#111A28] border border-[#24364A] p-3 space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono-num text-[10px] text-[#91A1B5]">
                            {timeShort}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-[#087FFF]/15 border border-[#087FFF]/35 text-[#7CC4FF] text-[10px] font-semibold">
                            {entry.screen}
                          </span>
                          {entry.channel && (
                            <span className="px-1.5 py-0.5 rounded bg-[#1A2639] border border-[#2D405B] text-[#C7D0DA] text-[10px] font-mono uppercase">
                              {entry.channel}
                            </span>
                          )}
                          {entry.status !== null && entry.status !== undefined && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono-num font-bold ${
                                entry.status >= 500 || entry.status === 0
                                  ? 'bg-rose-500/20 text-rose-200 border border-rose-400/40'
                                  : 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
                              }`}
                            >
                              HTTP {entry.status}
                            </span>
                          )}
                        </div>
                        {(entry.stack || entry.responseBody) && (
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#38B6FF] hover:text-white cursor-pointer"
                          >
                            <span>{isExpanded ? 'Hide details' : 'Details'}</span>
                            <ChevronDown
                              className={`w-3 h-3 transition-transform ${
                                isExpanded ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                        )}
                      </div>

                      {entry.url && (
                        <p className="font-mono text-[11px] text-[#91A1B5] break-all">
                          {entry.method ? `${entry.method} ` : ''}
                          {entry.url}
                        </p>
                      )}

                      <p className="text-rose-200 font-medium leading-snug break-words">
                        {entry.message}
                      </p>

                      {isExpanded && entry.responseBody && (
                        <pre className="mt-1.5 p-2.5 rounded-lg bg-[#070A10] border border-amber-400/30 text-[10px] text-amber-100/90 font-mono overflow-x-auto whitespace-pre-wrap break-words max-h-36">
                          {entry.responseBody}
                        </pre>
                      )}

                      {isExpanded && entry.stack && (
                        <pre className="mt-1.5 p-2.5 rounded-lg bg-[#070A10] border border-[#24364A]/80 text-[10px] text-[#91A1B5] font-mono overflow-x-auto whitespace-pre-wrap break-words max-h-48">
                          {entry.stack}
                        </pre>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
