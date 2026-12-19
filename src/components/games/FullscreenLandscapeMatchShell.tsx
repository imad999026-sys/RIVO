import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Maximize2,
  MessageSquare,
  Pause,
  Play,
  RotateCcw,
  Send,
  Settings,
  SlidersHorizontal,
  Smartphone,
  Smile,
  Sparkles,
  Trophy,
  Vibrate,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { GAME_QUICK_CHAT_PRESETS } from '../../config/gamesConfig';
import { EMOTES_CATALOG } from '../../config/emotesConfig';
import {
  useGraphicsQuality,
  type GraphicsQualityTier,
} from '../../lib/graphicsSettings';
import {
  isGameHapticsEnabled,
  isGameSoundEnabled,
  playGameCue,
  setGameHapticsEnabled,
  setGameSoundEnabled,
} from '../../lib/sound';
import type { GameMatchVoiceController, GameVoicePlayerRef } from '../../lib/useGameMatchVoice';
import { GameVoiceControls } from './GameVoiceControls';
import { CoinIcon } from '../CoinIcon';
import { EmoteImage } from '../EmoteSystem';

export interface LandscapeMatchMessage {
  id: string;
  uid: string;
  username: string;
  text: string;
  createdAt: string;
}

export interface LandscapeMatchEmote {
  id: string;
  uid: string;
  username: string;
  emoteId: string;
  createdAt: number;
}

interface FullscreenLandscapeMatchShellProps {
  gameName: string;
  roomCode?: string;
  mode: 'FREE' | 'PAID';
  prizeCoins: number;
  isFinished: boolean;
  busy?: boolean;
  messages?: LandscapeMatchMessage[];
  emotes?: LandscapeMatchEmote[];
  voice?: GameMatchVoiceController;
  players?: GameVoicePlayerRef[];
  myUid?: string;
  showQualityControl?: boolean;
  isPaused?: boolean;
  isHost?: boolean;
  onPauseMatch?: () => void;
  onResumeMatch?: () => void;
  onRestartMatch?: () => void;
  onLeaveConfirm: () => void;
  onSendChat?: (text: string) => void;
  onSendEmote?: (emoteId: string) => void;
  children: React.ReactNode;
}

/**
 * Full-screen landscape container shared by all 8 RIVO games.
 * - Strict 8px grid slim top bar (40px height, 32px controls, 8px gaps) with notch-safe insets.
 * - Top bar includes Menu/Leave X, Room Code chip, Prize/Practice chip, Voice HUD (MIC, SPEAKER,
 *   Team-only for team board games, Players sheet), Quality selector, Sound, Settings, and Chat/Emote.
 * - No backdrop-filter over WebGL canvas.
 */
export function FullscreenLandscapeMatchShell({
  gameName,
  roomCode,
  mode,
  prizeCoins,
  isFinished,
  busy = false,
  messages = [],
  emotes = [],
  voice,
  players = [],
  myUid = '',
  showQualityControl = true,
  isPaused = false,
  isHost = false,
  onPauseMatch,
  onResumeMatch,
  onRestartMatch,
  onLeaveConfirm,
  onSendChat,
  onSendEmote,
  children,
}: FullscreenLandscapeMatchShellProps) {
  const { effectiveQuality: quality, setPreference: setQuality } = useGraphicsQuality();
  const [isLandscape, setIsLandscape] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.innerWidth > window.innerHeight;
  });
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return Boolean(document.fullscreenElement);
  });
  const [fullscreenSupported] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return typeof document.documentElement?.requestFullscreen === 'function';
  });
  const [needsTapForFullscreen, setNeedsTapForFullscreen] = useState(false);

  const [soundOn, setSoundOn] = useState<boolean>(() => isGameSoundEnabled());
  const [hapticsOn, setHapticsOn] = useState<boolean>(() => isGameHapticsEnabled());
  const [copiedCode, setCopiedCode] = useState(false);

  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatTab, setChatTab] = useState<'EMOTES' | 'CHAT'>('EMOTES');
  const [chatDraft, setChatDraft] = useState('');

  const wakeLockRef = useRef<any>(null);

  const releaseWakeLock = useCallback(async () => {
    const sentinel = wakeLockRef.current;
    wakeLockRef.current = null;
    if (sentinel && typeof sentinel.release === 'function') {
      try {
        await sentinel.release();
      } catch {
        // Ignore wake lock release errors
      }
    }
  }, []);

  const exitLandscapeAndFullscreen = useCallback(async () => {
    await releaseWakeLock();
    try {
      const orientation = (window.screen as any)?.orientation;
      if (orientation && typeof orientation.unlock === 'function') {
        orientation.unlock();
      }
    } catch {
      // Orientation unlock not supported
    }
    try {
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen exit errors
    }
  }, [releaseWakeLock]);

  const enterLandscapeAndFullscreen = useCallback(async (fromUserGesture = false) => {
    if (typeof document === 'undefined') return;

    if (
      typeof document.documentElement?.requestFullscreen === 'function' &&
      !document.fullscreenElement
    ) {
      try {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' } as any);
        setIsFullscreen(true);
        setNeedsTapForFullscreen(false);
      } catch {
        setNeedsTapForFullscreen(true);
      }
    }

    try {
      const orientation = (window.screen as any)?.orientation;
      if (orientation && typeof orientation.lock === 'function') {
        await orientation.lock('landscape');
      }
    } catch {
      // Blocked in iframe / iOS — graceful rotate overlay handles it
    }

    try {
      const nav = navigator as any;
      if (nav?.wakeLock && typeof nav.wakeLock.request === 'function' && !wakeLockRef.current) {
        const sentinel = await nav.wakeLock.request('screen');
        wakeLockRef.current = sentinel;
        sentinel.addEventListener?.('release', () => {
          if (wakeLockRef.current === sentinel) {
            wakeLockRef.current = null;
          }
        });
      }
    } catch {
      // Wake lock unavailable
    }

    if (fromUserGesture && typeof window !== 'undefined') {
      setIsLandscape(window.innerWidth > window.innerHeight);
    }
  }, []);

  useEffect(() => {
    const syncLayout = () => {
      setIsLandscape(window.innerWidth > window.innerHeight);
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    syncLayout();
    window.addEventListener('resize', syncLayout);
    window.addEventListener('orientationchange', syncLayout);
    document.addEventListener('fullscreenchange', syncLayout);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncLayout);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && !isFinished) {
        void enterLandscapeAndFullscreen(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('resize', syncLayout);
      window.removeEventListener('orientationchange', syncLayout);
      document.removeEventListener('fullscreenchange', syncLayout);
      vv?.removeEventListener('resize', syncLayout);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [enterLandscapeAndFullscreen, isFinished]);

  useEffect(() => {
    if (isFinished) {
      void exitLandscapeAndFullscreen();
      return;
    }
    void enterLandscapeAndFullscreen(false);
    return () => {
      void exitLandscapeAndFullscreen();
    };
  }, [isFinished, enterLandscapeAndFullscreen, exitLandscapeAndFullscreen]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  const handleToggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setGameSoundEnabled(next);
    if (next) playGameCue('ready');
  };

  const handleToggleHaptics = () => {
    const next = !hapticsOn;
    setHapticsOn(next);
    setGameHapticsEnabled(next);
  };

  const handleCopyCode = () => {
    if (!roomCode) return;
    navigator.clipboard?.writeText(roomCode).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1600);
  };

  const handleSendChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatDraft.trim();
    if (!trimmed || !onSendChat) return;
    onSendChat(trimmed);
    setChatDraft('');
  };

  const latestEmote = emotes.length > 0 ? emotes[emotes.length - 1] : null;
  const recentEmoteSpec =
    latestEmote && Date.now() - latestEmote.createdAt < 4500
      ? EMOTES_CATALOG.find((e) => e.id === latestEmote.emoteId) || null
      : null;

  const showRotateOverlay = !isLandscape && !isFinished;

  return (
    <div
      className="fixed inset-0 z-[75] w-[100dvw] h-[100dvh] bg-[#0B0E14] text-white overflow-hidden select-none flex flex-col"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
      }}
    >
      <style>{`
        @keyframes rivoPhoneRotate {
          0%, 15% { transform: rotate(0deg); }
          45%, 70% { transform: rotate(-90deg); }
          90%, 100% { transform: rotate(0deg); }
        }
        .rivo-rotate-phone-anim {
          animation: rivoPhoneRotate 2.4s ease-in-out infinite;
        }
      `}</style>

      {/* Slim 40px Landscape Top HUD Bar (Strict 8px Grid, No backdrop-blur over WebGL) */}
      <header className="relative z-30 shrink-0 h-10 px-2 flex items-center justify-between gap-2 bg-[#0B1220] border-b border-[#1E2E44]">
        {/* Left: Leave X, Game Name, Room Code Chip */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmLeaveOpen(true)}
            aria-label="Leave match"
            className="w-8 h-8 rounded-lg bg-[#162336] hover:bg-rose-500/35 border border-[#2C425E] hover:border-rose-400/60 text-white inline-flex items-center justify-center cursor-pointer transition active:scale-95 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>

          <span className="hidden md:inline-block text-xs font-extrabold tracking-wide text-amber-100 truncate">
            {gameName}
          </span>

          {roomCode && (
            <button
              type="button"
              onClick={handleCopyCode}
              title="Copy room code"
              className="h-8 px-2 rounded-lg bg-[#121D30] border border-[#24364A] text-[11px] font-mono-num font-bold text-[#CBD5E1] hover:text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <span>{roomCode}</span>
              {copiedCode ? (
                <Check className="w-3 h-3 text-emerald-400" />
              ) : (
                <Copy className="w-3 h-3 text-[#91A1B5]" />
              )}
            </button>
          )}
        </div>

        {/* Center: Prize / Practice Chip + Optional Tap-for-Fullscreen */}
        <div className="flex items-center gap-2 min-w-0">
          {mode === 'PAID' ? (
            <div className="h-8 px-2.5 rounded-lg bg-[#1E1409] border border-[#F5C542]/50 inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#FFE28A] shrink-0">
              <Trophy className="w-3.5 h-3.5 text-[#F5C542] shrink-0" />
              <CoinIcon size="xs" />
              <span className="font-mono-num tabular-nums text-[#F5C542]">
                {prizeCoins.toLocaleString()}
              </span>
            </div>
          ) : (
            <div className="h-8 px-2.5 rounded-lg bg-[#0F1E33] border border-[#38B6FF]/40 inline-flex items-center gap-1 text-[11px] font-extrabold text-[#BAE6FD] shrink-0">
              <Sparkles className="w-3.5 h-3.5 text-[#38B6FF] shrink-0" />
              <span>Practice · XP</span>
            </div>
          )}

          {fullscreenSupported && !isFullscreen && !isFinished && (needsTapForFullscreen || isLandscape) && (
            <button
              type="button"
              onClick={() => void enterLandscapeAndFullscreen(true)}
              aria-label="Enter full screen"
              className="h-8 px-2 rounded-lg bg-[#087FFF]/25 hover:bg-[#087FFF]/40 border border-[#38B6FF]/50 text-[11px] font-extrabold text-[#DFF3FF] inline-flex items-center gap-1 cursor-pointer transition shrink-0"
            >
              <Maximize2 className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">Full Screen</span>
            </button>
          )}
        </div>

        {/* Right: Match Voice HUD + Pause/Resume + Settings + Chat/Emote */}
        <div className="flex items-center gap-2 shrink-0">
          {voice && (
            <GameVoiceControls
              voice={voice}
              players={players}
              myUid={myUid}
              compact
            />
          )}

          {!isFinished && isHost && (onPauseMatch || onResumeMatch) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => (isPaused ? onResumeMatch?.() : onPauseMatch?.())}
              aria-label={isPaused ? 'Resume match' : 'Pause match'}
              className={`w-8 h-8 rounded-lg border inline-flex items-center justify-center cursor-pointer transition active:scale-95 ${
                isPaused
                  ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                  : 'bg-[#121D30] hover:bg-[#1B2B45] border-[#2C425E] text-amber-200'
              }`}
            >
              {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setSettingsOpen((v) => !v);
              setChatOpen(false);
            }}
            aria-label="Match settings"
            className={`w-8 h-8 rounded-lg border inline-flex items-center justify-center cursor-pointer transition active:scale-95 ${
              settingsOpen
                ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                : 'bg-[#121D30] hover:bg-[#1B2B45] border-[#2C425E] text-white'
            }`}
          >
            <Settings className="w-4 h-4" />
          </button>

          {(onSendChat || onSendEmote) && (
            <button
              type="button"
              onClick={() => {
                setChatOpen((v) => !v);
                setSettingsOpen(false);
              }}
              aria-label="Chat and emotes"
              className={`w-8 h-8 rounded-lg border inline-flex items-center justify-center cursor-pointer transition active:scale-95 ${
                chatOpen
                  ? 'bg-[#F5C542] border-[#FFE28A] text-[#140D08]'
                  : 'bg-[#121D30] hover:bg-[#1B2B45] border-[#2C425E] text-amber-200'
              }`}
            >
              <Smile className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Live Floating Emote Toast */}
      {recentEmoteSpec && latestEmote && (
        <div className="pointer-events-none fixed top-12 right-3 z-40 px-3 py-1.5 rounded-xl bg-[#0D1524] border border-amber-300/40 flex items-center gap-2 shadow-xl animate-bounce">
          <EmoteImage emote={recentEmoteSpec} size={26} />
          <span className="text-xs font-extrabold text-amber-100">{latestEmote.username}</span>
        </div>
      )}

      {/* Main Landscape Match Stage */}
      <main className="relative flex-1 min-h-0 min-w-0 w-full h-full overflow-hidden">
        {children}

        {isPaused && !isFinished && (
          <div className="absolute inset-0 z-40 bg-black/75 flex items-center justify-center p-4">
            <div className="w-full max-w-xs rounded-2xl bg-[#0D1524] border border-[#F5C542]/50 p-5 text-center shadow-2xl space-y-3">
              <div className="w-11 h-11 mx-auto rounded-xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center">
                <Pause className="w-5 h-5 text-amber-300" />
              </div>
              <h3 className="text-base font-extrabold text-white">Match Paused</h3>
              <p className="text-xs text-[#9BB0C9]">
                {isHost
                  ? 'Timers are frozen. Resume when everyone is ready.'
                  : 'Waiting for the room host to resume the match.'}
              </p>
              {isHost && onResumeMatch && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onResumeMatch}
                  className="w-full h-10 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-400 text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Resume Match</span>
                </button>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Settings Popover (Sound, Haptics, 3D Quality Preset) */}
      {settingsOpen && (
        <div className="fixed inset-0 z-40" onClick={() => setSettingsOpen(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute top-12 right-2 w-64 rounded-2xl bg-[#0D1524] border border-[#2C425E] p-3 shadow-2xl space-y-2"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-extrabold text-white">Match Settings</p>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close settings"
                className="w-8 h-8 rounded-lg hover:bg-white/10 inline-flex items-center justify-center text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {showQualityControl && (
              <div className="rounded-xl bg-[#080E1A] border border-[#24364A] p-2 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#CBD5E1]">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#F5C542]" />
                  <span>3D Graphics Quality</span>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {(['low', 'medium', 'high', 'ultra'] as GraphicsQualityTier[]).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setQuality(tier)}
                      className={`h-8 rounded-lg text-[10px] font-extrabold capitalize cursor-pointer border ${
                        quality === tier
                          ? 'bg-[#F5C542] border-[#FFE07D] text-[#0B1018]'
                          : 'bg-[#121D30] border-[#24364A] text-[#CBD5E1]'
                      }`}
                    >
                      {tier === 'medium' ? 'Med' : tier}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleToggleSound}
              className="w-full h-10 px-3 rounded-xl bg-[#080E1A] border border-[#24364A] flex items-center justify-between text-xs font-bold text-white cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                {soundOn ? (
                  <Volume2 className="w-4 h-4 text-emerald-400" />
                ) : (
                  <VolumeX className="w-4 h-4 text-rose-400" />
                )}
                <span>Sound & Ambience</span>
              </span>
              <span className={soundOn ? 'text-emerald-300' : 'text-slate-400'}>
                {soundOn ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleToggleHaptics}
              className="w-full h-10 px-3 rounded-xl bg-[#080E1A] border border-[#24364A] flex items-center justify-between text-xs font-bold text-white cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <Vibrate className="w-4 h-4 text-[#38B6FF]" />
                <span>Vibration</span>
              </span>
              <span className={hapticsOn ? 'text-emerald-300' : 'text-slate-400'}>
                {hapticsOn ? 'ON' : 'OFF'}
              </span>
            </button>

            {!isFinished && isHost && mode === 'FREE' && onRestartMatch && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setSettingsOpen(false);
                  onRestartMatch();
                }}
                className="w-full h-10 px-3 rounded-xl bg-[#080E1A] hover:bg-[#132036] border border-[#24364A] flex items-center justify-center gap-2 text-xs font-bold text-amber-200 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Restart Match</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Chat & Emote Popover */}
      {chatOpen && (
        <div className="fixed inset-0 z-40" onClick={() => setChatOpen(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute top-12 right-2 w-[min(320px,calc(100dvw-16px))] max-h-[calc(100dvh-64px)] flex flex-col rounded-2xl bg-[#0D1524] border border-[#2C425E] shadow-2xl overflow-hidden"
          >
            <div className="shrink-0 flex items-center justify-between px-3 py-2 border-b border-[#1E2E44] gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setChatTab('EMOTES')}
                  className={`h-8 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                    chatTab === 'EMOTES'
                      ? 'bg-[#F5C542] text-[#140D08]'
                      : 'bg-[#080E1A] text-[#CBD5E1]'
                  }`}
                >
                  <Smile className="w-3.5 h-3.5" />
                  <span>Emotes</span>
                </button>
                <button
                  type="button"
                  onClick={() => setChatTab('CHAT')}
                  className={`h-8 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                    chatTab === 'CHAT'
                      ? 'bg-[#087FFF] text-white'
                      : 'bg-[#080E1A] text-[#CBD5E1]'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Chat</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setChatOpen(false)}
                aria-label="Close chat"
                className="w-8 h-8 rounded-lg hover:bg-white/10 inline-flex items-center justify-center text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {chatTab === 'EMOTES' ? (
              <div className="p-2 overflow-y-auto grid grid-cols-4 gap-2">
                {EMOTES_CATALOG.map((em) => (
                  <button
                    key={em.id}
                    type="button"
                    onClick={() => {
                      onSendEmote?.(em.id);
                      setChatOpen(false);
                    }}
                    className="h-12 flex flex-col items-center justify-center gap-0.5 p-1 rounded-xl bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 cursor-pointer active:scale-95 transition"
                  >
                    <EmoteImage emote={em} size={24} />
                    <span className="text-[9px] font-bold text-[#CBD5E1] truncate max-w-full">
                      {em.name}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="p-2 flex flex-col gap-2 min-h-0 overflow-y-auto">
                <div className="flex flex-wrap gap-1.5">
                  {GAME_QUICK_CHAT_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        onSendChat?.(preset);
                        setChatOpen(false);
                      }}
                      className="h-8 px-2.5 rounded-lg bg-[#080E1A] hover:bg-[#1A2940] border border-[#24364A] text-[11px] font-semibold text-[#E2E8F0] cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                {messages.length > 0 && (
                  <div className="max-h-24 overflow-y-auto space-y-1 bg-[#080D17] rounded-xl p-2 border border-[#1D2D44]">
                    {messages.slice(-6).map((m) => (
                      <p key={m.id} className="text-[11px] text-[#E2E8F0] break-words">
                        <span className="font-bold text-[#38B6FF]">{m.username}: </span>
                        <span>{m.text}</span>
                      </p>
                    ))}
                  </div>
                )}

                {onSendChat && (
                  <form onSubmit={handleSendChatSubmit} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={chatDraft}
                      onChange={(e) => setChatDraft(e.target.value)}
                      placeholder="Type message..."
                      maxLength={120}
                      className="flex-1 min-w-0 h-9 px-2.5 rounded-lg bg-[#070A10] border border-[#24364A] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#38B6FF]"
                    />
                    <button
                      type="submit"
                      disabled={!chatDraft.trim()}
                      aria-label="Send message"
                      className="w-9 h-9 rounded-lg bg-[#087FFF] disabled:opacity-40 text-white inline-flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Leave Match Confirmation Dialog */}
      {confirmLeaveOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setConfirmLeaveOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-2xl bg-[#111A28] border border-[#2C425E] p-4 shadow-2xl space-y-3"
          >
            <h3 className="text-base font-extrabold text-white">Leave this match?</h3>
            <p className="text-xs text-[#A7B5C6] leading-relaxed">
              {isFinished
                ? 'Return to the games hub in portrait mode.'
                : 'Leaving a live multiplayer match forfeits your seat.'}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmLeaveOpen(false)}
                className="flex-1 h-10 rounded-xl bg-[#1B283C] hover:bg-[#23344F] border border-[#2C425E] text-xs font-bold text-white cursor-pointer"
              >
                Stay
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirmLeaveOpen(false);
                  void exitLandscapeAndFullscreen().finally(() => {
                    onLeaveConfirm();
                  });
                }}
                className="flex-1 h-10 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-extrabold text-white cursor-pointer"
              >
                Leave Match
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Rotate Overlay when screen is portrait */}
      {showRotateOverlay && (
        <div className="fixed inset-0 z-[80] bg-[#0B101B]/98 flex flex-col items-center justify-center p-6 text-center">
          <div className="max-w-xs w-full rounded-3xl bg-[#121B2B] border border-[#2A3F5B] p-6 shadow-2xl flex flex-col items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center">
              <Smartphone className="w-9 h-9 text-[#F5C542] rivo-rotate-phone-anim" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-extrabold text-white">Rotate your phone to play</h2>
              <p className="text-xs text-[#9BB0C9] leading-relaxed">
                Turn your device sideways into landscape mode for {gameName}.
              </p>
            </div>
            <div className="w-full flex flex-col gap-2">
              {fullscreenSupported && !isFullscreen && (
                <button
                  type="button"
                  onClick={() => void enterLandscapeAndFullscreen(true)}
                  className="w-full h-11 px-4 rounded-xl bg-gradient-to-r from-[#F5C542] to-[#F59E0B] text-[#0C1018] text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Maximize2 className="w-4 h-4 shrink-0" />
                  <span>Enter full screen</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setConfirmLeaveOpen(true)}
                className="w-full h-10 px-4 rounded-xl bg-[#1A2538] border border-[#2C425E] text-xs font-bold text-[#CBD5E1] cursor-pointer"
              >
                Leave Match
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
