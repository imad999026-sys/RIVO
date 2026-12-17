import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Flame, RefreshCw, RotateCcw, Sparkles, Trophy, Volume2, VolumeX, Zap } from 'lucide-react';
import type { PaidPrizePayoutEntry, PlayTogetherGameId } from '../../config/gamesConfig';
import {
  mountGame3DStage,
  type Game3DStageController,
  type StagePlayerSpec,
} from '../../game3d/gameEnvironments';
import {
  runGpuFrameTimeProbe,
  setGraphicsPreference,
  useGraphicsQuality,
} from '../../lib/graphicsSettings';
import { isGameSoundEnabled, playGameCue, setGameSoundEnabled } from '../../lib/sound';
import { CoinIcon } from '../CoinIcon';

export interface GameStageHelperProps {
  triggerBigMoment: (color?: string) => void;
}

export default function GameStageShell({
  gameId,
  roomId,
  players,
  myUid,
  isFinished,
  winnerUid,
  winnerName,
  payoutCoins,
  mode = 'FREE',
  payouts,
  xpAwarded,
  speakingUids = [],
  landscapeEmbedded = false,
  streakBonusCoins = 0,
  winStreak = 0,
  playAgainBusy = false,
  onPlayAgain,
  onExit,
  children,
}: {
  gameId: PlayTogetherGameId;
  roomId: string;
  players: StagePlayerSpec[];
  myUid: string;
  isFinished: boolean;
  winnerUid: string | null;
  winnerName: string | null;
  payoutCoins: number;
  mode?: 'FREE' | 'PAID';
  payouts?: PaidPrizePayoutEntry[];
  xpAwarded?: number;
  speakingUids?: string[];
  landscapeEmbedded?: boolean;
  streakBonusCoins?: number;
  winStreak?: number;
  playAgainBusy?: boolean;
  onPlayAgain: () => void;
  onExit: () => void;
  children: (helpers: GameStageHelperProps) => React.ReactNode;
}) {
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<Game3DStageController | null>(null);

  const { preference, effectiveQuality } = useGraphicsQuality();
  const lowGraphics = effectiveQuality === 'low';

  const [soundOn, setSoundOn] = useState(() => isGameSoundEnabled());
  const [contextLost, setContextLost] = useState(false);
  const [retrySeed, setRetrySeed] = useState(0);
  const [introBanner, setIntroBanner] = useState<'READY' | 'GO' | null>('READY');
  const [shaking, setShaking] = useState(false);

  const playersSignature = JSON.stringify(players.map((p) => ({ u: p.uid, c: p.config })));

  // Run the 1-second GPU frame-time probe lazily only when a 3D scene opens in Auto mode
  useEffect(() => {
    if (preference === 'auto') {
      void runGpuFrameTimeProbe(1000);
    }
  }, [preference]);

  // Mount & cleanly dispose 3D WebGL stage
  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el || contextLost) return;

    const ctrl = mountGame3DStage({
      container: el,
      gameId,
      players,
      qualityTier: effectiveQuality,
      onContextLost: () => {
        setContextLost(true);
      },
    });
    controllerRef.current = ctrl;
    if (isFinished) {
      ctrl.setFinished(winnerUid);
    }
    return () => {
      ctrl.dispose();
      controllerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, roomId, playersSignature, retrySeed, contextLost]);

  useEffect(() => {
    controllerRef.current?.setQualityTier(effectiveQuality);
  }, [effectiveQuality]);

  useEffect(() => {
    controllerRef.current?.setSpeakingUids(speakingUids);
  }, [speakingUids]);

  useEffect(() => {
    controllerRef.current?.setFinished(isFinished ? winnerUid : null);
    if (isFinished) {
      playGameCue(winnerUid === myUid ? 'win' : 'lose');
    }
  }, [isFinished, winnerUid, myUid]);

  // "Ready... Go!" match intro banner
  useEffect(() => {
    if (isFinished) {
      setIntroBanner(null);
      return;
    }
    setIntroBanner('READY');
    const t1 = window.setTimeout(() => {
      setIntroBanner('GO');
      playGameCue('reveal');
    }, 650);
    const t2 = window.setTimeout(() => {
      setIntroBanner(null);
    }, 1350);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [roomId, gameId, isFinished]);

  const triggerBigMoment = useCallback((color = '#F5C542') => {
    controllerRef.current?.triggerBurst(color, true);
    setShaking(true);
    window.setTimeout(() => setShaking(false), 360);
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(25);
      }
    } catch {
      // Ignore haptic errors on unsupported browsers
    }
  }, []);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setGameSoundEnabled(next);
  };

  const cycleGraphicsQuality = () => {
    const next =
      effectiveQuality === 'low'
        ? 'medium'
        : effectiveQuality === 'medium'
          ? 'high'
          : effectiveQuality === 'high'
            ? 'ultra'
            : 'low';
    setGraphicsPreference(next);
  };

  const handleRetryContextLoss = () => {
    // Recreate renderer in Low quality after WebGL context loss
    setGraphicsPreference('low');
    setContextLost(false);
    setRetrySeed((s) => s + 1);
  };

  const didIWin = Boolean(isFinished && winnerUid && winnerUid === myUid);

  return (
    <div
      className={
        landscapeEmbedded
          ? `w-full h-full min-h-0 p-2 grid grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] gap-2 overflow-hidden ${shaking ? 'rivo-game-shake' : ''}`
          : `space-y-3 ${shaking ? 'rivo-game-shake' : ''}`
      }
    >
      {/* 3D WebGL Game Stage Viewport (ZERO backdrop-filter over canvas for mobile GPU perf) */}
      <div
        className={
          landscapeEmbedded
            ? 'relative w-full h-full min-h-0 rounded-2xl overflow-hidden bg-[#070B14] border border-[#24364A] shadow-[0_14px_34px_rgba(0,0,0,0.5)]'
            : 'relative w-full h-48 sm:h-60 rounded-[22px] overflow-hidden bg-[#070B14] border border-[#24364A] shadow-[0_14px_34px_rgba(0,0,0,0.5)]'
        }
      >
        {contextLost ? (
          <div className="w-full h-full flex flex-col items-center justify-center text-center p-4 bg-[#0B1220] space-y-2.5">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-white">Graphics reset</h4>
              <p className="text-[11px] text-[#91A1B5] mt-0.5 max-w-xs">
                Your device reset the 3D view. Tap Retry to resume safely in Low graphics.
              </p>
            </div>
            <button
              type="button"
              onClick={handleRetryContextLoss}
              className="min-h-[44px] px-5 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : (
          <div ref={stageContainerRef} className="w-full h-full" />
        )}

        {/* Stage Controls: Quality + Sound Mute (solid dark surfaces) */}
        <div className="absolute top-2 right-2 flex items-center gap-2 z-10">
          <button
            type="button"
            onClick={cycleGraphicsQuality}
            className={`h-8 px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
              lowGraphics
                ? 'bg-[#F5C542] border-[#FFE07D] text-[#070A10]'
                : 'bg-[#070A10]/90 border-white/15 text-[#E2E8F0]'
            }`}
            title="Cycle graphics quality (Low / Medium / High / Ultra)"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>
              {lowGraphics
                ? 'Low GFX'
                : effectiveQuality === 'medium'
                  ? '3D Med'
                  : effectiveQuality === 'high'
                    ? '3D High'
                    : '3D Ultra'}
            </span>
          </button>
          <button
            type="button"
            onClick={toggleSound}
            aria-label={soundOn ? 'Mute game audio' : 'Unmute game audio'}
            className="w-8 h-8 rounded-lg bg-[#070A10]/90 border border-white/15 text-[#E2E8F0] flex items-center justify-center cursor-pointer"
          >
            {soundOn ? <Volume2 className="w-4 h-4 text-[#38B6FF]" /> : <VolumeX className="w-4 h-4 text-[#94A3B8]" />}
          </button>
        </div>

        {/* Ready... Go! Intro Banner */}
        {introBanner && !contextLost && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10 bg-black/25">
            <span
              key={introBanner}
              className="rivo-ready-pop px-6 py-2 rounded-2xl bg-[#070A10]/90 border-2 border-[#F5C542] text-2xl sm:text-3xl font-display font-black tracking-wider text-[#FFE07D] shadow-2xl"
            >
              {introBanner === 'READY' ? 'READY...' : 'GO!'}
            </span>
          </div>
        )}
      </div>

      {/* Right Column in Landscape (or stacked in portrait): Finish Card + Controls */}
      <div className={landscapeEmbedded ? 'min-h-0 h-full overflow-y-auto space-y-2 pr-0.5' : 'space-y-3'}>
        {isFinished && (
          <div className="rounded-2xl bg-gradient-to-br from-[#142038] via-[#0F172A] to-[#0B1120] border border-[#F5C542]/45 p-3 space-y-2 shadow-[0_14px_34px_rgba(245,197,66,0.16)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#F5C542]/20 border border-[#F5C542]/50 flex items-center justify-center shrink-0">
                  <Trophy className="w-5 h-5 text-[#F5C542]" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#F5C542] flex items-center gap-1">
                    <Sparkles className="w-3 h-3" />
                    <span>{didIWin ? 'Victory!' : 'Match Complete'}</span>
                  </p>
                  <h3 className="text-sm sm:text-base font-display font-black text-white break-words">
                    {winnerName ? `${winnerName} wins!` : 'Match Finished'}
                  </h3>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {mode === 'PAID' && payoutCoins > 0 ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#070A10] border border-[#F5C542]/45 text-xs font-mono-num tabular-nums font-black text-[#F5C542]">
                    <CoinIcon size="xs" />
                    <span>+{payoutCoins.toLocaleString()}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-400/40 text-[11px] font-bold text-sky-200">
                    Practice · +{xpAwarded || 20} XP (0 Coins)
                  </span>
                )}
                {mode === 'PAID' && streakBonusCoins > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/20 border border-amber-400/50 text-[11px] font-mono-num font-bold text-amber-200">
                    <Flame className="w-3 h-3 text-amber-400" />
                    <span>
                      {winStreak}x +{streakBonusCoins}
                    </span>
                  </span>
                )}
              </div>
            </div>

            {mode === 'PAID' && payouts && payouts.length > 0 && (
              <div className="rounded-xl bg-[#070B14] border border-[#24364A] p-2 space-y-1">
                {payouts.map((entry) => (
                  <div
                    key={`${entry.uid}-${entry.position}`}
                    className="flex items-center justify-between text-[11px]"
                  >
                    <span className="font-bold text-[#E2E8F0]">
                      #{entry.position} {entry.username} ({entry.sharePct}%)
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono-num font-black text-[#F5C542]">
                      <CoinIcon size="xs" />
                      <span>+{entry.coins.toLocaleString()}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={playAgainBusy}
                onClick={onPlayAgain}
                className="flex-1 h-10 px-3 rounded-xl rivo-electric-gradient hover:brightness-110 active:scale-[0.98] disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-lg cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{playAgainBusy ? 'Resetting...' : 'Play Again'}</span>
              </button>
              <button
                type="button"
                onClick={onExit}
                className="h-10 px-3 rounded-xl bg-[#0B1220] hover:bg-[#17253B] border border-[#24364A] text-xs font-bold text-[#CBD5E1] cursor-pointer"
              >
                Back to Hub
              </button>
            </div>
          </div>
        )}

        {/* Interactive Game Board / Controls */}
        {children({ triggerBigMoment })}
      </div>
    </div>
  );
}
