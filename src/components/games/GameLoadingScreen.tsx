import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, RefreshCw } from 'lucide-react';
import { getPlayTogetherGame, type PlayTogetherGameId } from '../../config/gamesConfig';
import { isGameAssetsCached, prepareGameAssets } from '../../lib/gameAssetCache';
import { GameThumbnailArt } from '../MappedAssetArt';

interface GameLoadingScreenProps {
  gameId: PlayTogetherGameId;
  /** Optional async task (e.g., creating/joining the room) executed alongside asset preparation */
  onLaunchTask?: () => Promise<void>;
  onReady: () => void;
  onCancel: () => void;
}

export function GameLoadingScreen({
  gameId,
  onLaunchTask,
  onReady,
  onCancel,
}: GameLoadingScreenProps) {
  const spec = getPlayTogetherGame(gameId);
  const [fromCache] = useState<boolean>(() => isGameAssetsCached(gameId));
  const [progress, setProgress] = useState<number>(fromCache ? 35 : 4);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<number>(0);

  const onLaunchTaskRef = useRef(onLaunchTask);
  const onReadyRef = useRef(onReady);
  onLaunchTaskRef.current = onLaunchTask;
  onReadyRef.current = onReady;

  const runLoad = useCallback(async (signal: AbortSignal) => {
    setErrorMsg(null);
    setProgress(fromCache ? 35 : 6);
    try {
      let assetPct = fromCache ? 40 : 6;
      let taskDone = !onLaunchTaskRef.current;

      const updateCombined = () => {
        if (signal.aborted) return;
        const pct = taskDone ? assetPct : Math.min(92, Math.round(assetPct * 0.85));
        setProgress((prev) => Math.max(prev, pct));
      };

      const assetPromise = prepareGameAssets({
        gameId,
        signal,
        onProgress: (p) => {
          assetPct = p;
          updateCombined();
        },
      });

      const taskPromise = onLaunchTaskRef.current
        ? onLaunchTaskRef.current().then(() => {
            taskDone = true;
            updateCombined();
          })
        : Promise.resolve();

      await Promise.all([assetPromise, taskPromise]);

      if (signal.aborted) return;
      setProgress(100);
      window.setTimeout(() => {
        if (!signal.aborted) {
          onReadyRef.current();
        }
      }, 120);
    } catch (err: any) {
      if (signal.aborted) return;
      setErrorMsg(err?.message || 'Unable to load game files. Please check your connection and retry.');
    }
  }, [gameId, fromCache]);

  useEffect(() => {
    const controller = new AbortController();
    void runLoad(controller.signal);
    return () => {
      controller.abort();
    };
  }, [runLoad, attempt]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 h-[100dvh] bg-[#050811] flex flex-col items-center justify-center px-6 overflow-y-auto"
      style={{
        paddingTop: 'calc(env(safe-area-inset-top) + 64px)',
        paddingBottom: 'calc(env(safe-area-inset-bottom) + 24px)',
      }}
    >
      {/* Subtle full-bleed dark art backdrop */}
      {spec && (
        <div className="absolute inset-0 opacity-20 pointer-events-none">
          <GameThumbnailArt
            gameId={spec.id}
            variant={spec.heroAssetPath ? 'hero' : 'card'}
            alt={spec.name}
            priority
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 50% 42%, rgba(5, 8, 17, 0.45) 0%, rgba(5, 8, 17, 0.96) 72%)',
            }}
          />
        </div>
      )}

      {/* Top back button */}
      <div
        className="absolute left-4 z-10"
        style={{ top: 'calc(env(safe-area-inset-top) + 12px)' }}
      >
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[44px] min-w-[44px] px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-xs font-bold text-[#CBD5E1] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>
      </div>

      {/* Center loading card */}
      <div className="relative z-10 w-full max-w-sm text-center space-y-6">
        {spec && (
          <div className="mx-auto w-24 h-24 rounded-3xl overflow-hidden border border-white/15 shadow-[0_18px_50px_rgba(0,0,0,0.65)]">
            <GameThumbnailArt gameId={spec.id} alt={spec.name} priority />
          </div>
        )}

        <div className="space-y-1.5">
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#38B6FF]">
            {spec?.lobbyInteriorName || 'Game Arena'}
          </p>
          <h2 className="text-2xl sm:text-3xl font-display font-black text-white tracking-tight">
            {spec?.name || 'RIVO Game'}
          </h2>
        </div>

        {errorMsg ? (
          <div className="rounded-2xl bg-rose-500/10 border border-rose-400/35 p-4 space-y-3 text-left">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <p className="text-sm font-bold text-rose-200">Loading interrupted</p>
                <p className="text-xs text-rose-200/80 leading-relaxed">{errorMsg}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setAttempt((a) => a + 1)}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#F5C542] hover:bg-[#FFE07D] text-[#070A10] text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Retry</span>
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[44px] px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-bold text-white cursor-pointer"
              >
                Back
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="w-full h-2.5 rounded-full bg-white/[0.08] border border-white/10 overflow-hidden">
              <div
                className="h-full rounded-full transition-[width] duration-200 ease-out"
                style={{
                  width: `${Math.max(4, Math.min(100, progress))}%`,
                  background: 'linear-gradient(90deg, #087FFF 0%, #38B6FF 55%, #F5C542 100%)',
                }}
              />
            </div>

            <p className="text-xs font-mono-num tabular-nums font-semibold text-[#CBD5E1]">
              {fromCache ? 'Loading...' : `Preparing game files... ${Math.round(progress)}%`}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
