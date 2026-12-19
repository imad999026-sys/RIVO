import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Copy,
  Check,
  LogOut,
  Menu,
  MessageSquare,
  Pause,
  Play,
  RotateCcw,
  Send,
  Smartphone,
  Smile,
  Sparkles,
  Trophy,
  Vibrate,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  isGameHapticsEnabled,
  isGameSoundEnabled,
  playGameCue,
  setGameHapticsEnabled,
  setGameSoundEnabled,
  triggerHaptic,
} from '../../lib/sound';
import { CoinIcon } from '../CoinIcon';
import { GameVoiceControls } from './GameVoiceControls';
import type { GameMatchVoiceController, GameVoicePlayerRef } from '../../lib/useGameMatchVoice';

export interface PortraitChatMessage {
  id: string;
  uid: string;
  username: string;
  text: string;
  createdAt: string;
}

export interface PortraitShellControls {
  openChat: () => void;
  openEmotes: () => void;
  openLeaveConfirm: () => void;
  openMenu: () => void;
  unreadChatCount: number;
  renderVoiceControls: (compact?: boolean) => React.ReactNode;
}

interface FullscreenPortraitBoardShellProps {
  gameTitle: string;
  roomCode: string;
  mode: 'FREE' | 'PAID';
  prizePoolCoins: number;
  timerText: string;
  timerUrgent?: boolean;
  roundLabel?: string;
  chatMessages: PortraitChatMessage[];
  myUid: string;
  onSendChat: (text: string) => void | Promise<void>;
  onLeaveMatch: () => void | Promise<void>;
  voice?: GameMatchVoiceController;
  voicePlayers?: GameVoicePlayerRef[];
  matchEnded?: boolean;
  isPaused?: boolean;
  isHost?: boolean;
  onPauseMatch?: () => void | Promise<void>;
  onResumeMatch?: () => void | Promise<void>;
  onRestartMatch?: () => void | Promise<void>;
  children: (controls: PortraitShellControls) => React.ReactNode;
}

const QUICK_EMOTES = ['🔥', '👏', '😂', '😮', '👑', '🎯', '🤝', '💥'];
const QUICK_CHATS = ['Nice move!', 'Good luck!', 'My turn!', 'Well played!', 'Close one!'];

function detectLandscapeOverlayNeeded(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (w <= h + 24) return false;
  // Trigger on touch phones in landscape or compact landscape heights (phones/tablets held sideways)
  const coarsePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  return h <= 560 || (coarsePointer && w > h + 40);
}

export function FullscreenPortraitBoardShell({
  gameTitle,
  roomCode,
  mode,
  prizePoolCoins,
  timerText,
  timerUrgent = false,
  roundLabel,
  chatMessages,
  myUid,
  onSendChat,
  onLeaveMatch,
  voice,
  voicePlayers = [],
  matchEnded = false,
  isPaused = false,
  isHost = false,
  onPauseMatch,
  onResumeMatch,
  onRestartMatch,
  children,
}: FullscreenPortraitBoardShellProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [orientationLocked, setOrientationLocked] = useState(false);
  const [needsPortraitRotate, setNeedsPortraitRotate] = useState<boolean>(() =>
    detectLandscapeOverlayNeeded()
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [emotesOpen, setEmotesOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [seenChatCount, setSeenChatCount] = useState(chatMessages.length);
  const [floatingEmote, setFloatingEmote] = useState<{
    id: string;
    sender: string;
    emote: string;
  } | null>(null);
  const [soundEnabled, setSoundEnabledState] = useState(() => isGameSoundEnabled());
  const [hapticsEnabled, setHapticsEnabledState] = useState(() => isGameHapticsEnabled());
  const lastSeenMsgIdRef = useRef<string | null>(
    chatMessages.length > 0 ? chatMessages[chatMessages.length - 1].id : null
  );

  // Request fullscreen + lock portrait orientation on mount, clean up on unmount
  useEffect(() => {
    let active = true;
    const prevOverflow = document.body.style.overflow;
    const prevOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';

    const lockPortrait = async () => {
      try {
        const el = rootRef.current || document.documentElement;
        if (!document.fullscreenElement && typeof el.requestFullscreen === 'function') {
          await el.requestFullscreen().catch(() => {});
        }
      } catch {
        // Fullscreen may be blocked outside user gesture — still render full viewport cleanly
      }

      try {
        const orientation = (
          screen as Screen & {
            orientation?: { lock?: (o: string) => Promise<void>; unlock?: () => void };
          }
        ).orientation;
        if (orientation && typeof orientation.lock === 'function') {
          await orientation.lock('portrait');
          if (active) setOrientationLocked(true);
        }
      } catch {
        if (active) setOrientationLocked(false);
      }
    };

    void lockPortrait();

    let wakeLockSentinel: { release?: () => Promise<void> } | null = null;
    const requestWakeLock = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request?: (t: 'screen') => Promise<{ release?: () => Promise<void> }> };
        };
        if (nav.wakeLock?.request) {
          wakeLockSentinel = await nav.wakeLock.request('screen');
        }
      } catch {
        // Optional wake lock
      }
    };
    void requestWakeLock();

    const updateOrientation = () => {
      if (!active) return;
      setNeedsPortraitRotate(detectLandscapeOverlayNeeded());
    };
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);

    return () => {
      active = false;
      document.body.style.overflow = prevOverflow;
      document.body.style.overscrollBehavior = prevOverscroll;
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
      try {
        const orientation = (screen as Screen & { orientation?: { unlock?: () => void } })
          .orientation;
        orientation?.unlock?.();
      } catch {
        // Ignore unlock errors
      }
      try {
        if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
          void document.exitFullscreen().catch(() => {});
        }
      } catch {
        // Ignore exit fullscreen errors
      }
      if (wakeLockSentinel?.release) {
        void wakeLockSentinel.release().catch(() => {});
      }
    };
  }, []);

  // Intercept browser/hardware back button inside active match to show "Leave match?" confirm
  useEffect(() => {
    if (matchEnded) return;
    const handlePopState = () => {
      setLeaveConfirmOpen(true);
      try {
        window.history.pushState({ rivoPortraitMatch: true }, '');
      } catch {
        // Ignore history errors in sandboxed iframes
      }
    };
    try {
      window.history.pushState({ rivoPortraitMatch: true }, '');
    } catch {
      // Ignore
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [matchEnded]);

  // Float incoming emoji reactions briefly over the board
  useEffect(() => {
    if (chatMessages.length === 0) return;
    const latest = chatMessages[chatMessages.length - 1];
    if (latest.id === lastSeenMsgIdRef.current) return;
    lastSeenMsgIdRef.current = latest.id;

    if (chatOpen) {
      setSeenChatCount(chatMessages.length);
    }

    const trimmed = latest.text.trim();
    if (QUICK_EMOTES.includes(trimmed)) {
      setFloatingEmote({ id: latest.id, sender: latest.username, emote: trimmed });
      playGameCue('emote');
      const t = window.setTimeout(() => {
        setFloatingEmote((prev) => (prev?.id === latest.id ? null : prev));
      }, 2200);
      return () => window.clearTimeout(t);
    }
  }, [chatMessages, chatOpen]);

  const unreadChatCount = useMemo(
    () => (chatOpen ? 0 : Math.max(0, chatMessages.length - seenChatCount)),
    [chatMessages.length, chatOpen, seenChatCount]
  );

  const handleCopyCode = () => {
    try {
      void navigator.clipboard?.writeText(roomCode);
      setCopiedCode(true);
      triggerHaptic(10);
      window.setTimeout(() => setCopiedCode(false), 1600);
    } catch {
      // Ignore clipboard errors
    }
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setGameSoundEnabled(next);
    setSoundEnabledState(next);
    if (next) playGameCue('step');
  };

  const handleToggleHaptics = () => {
    const next = !hapticsEnabled;
    setGameHapticsEnabled(next);
    setHapticsEnabledState(next);
    if (next) triggerHaptic(12);
  };

  const handleSubmitChat = async (textOverride?: string) => {
    const clean = (textOverride ?? chatInput).trim();
    if (!clean) return;
    setChatInput('');
    playGameCue('step');
    await onSendChat(clean);
  };

  const handleSendEmote = async (emote: string) => {
    setEmotesOpen(false);
    playGameCue('emote');
    triggerHaptic(10);
    await onSendChat(emote);
  };

  const openChat = useCallback(() => {
    setEmotesOpen(false);
    setChatOpen(true);
    setSeenChatCount(chatMessages.length);
    playGameCue('step');
  }, [chatMessages.length]);

  const openEmotes = useCallback(() => {
    setChatOpen(false);
    setEmotesOpen((prev) => !prev);
    playGameCue('step');
  }, []);

  const openLeaveConfirm = useCallback(() => {
    setMenuOpen(false);
    setLeaveConfirmOpen(true);
    playGameCue('step');
  }, []);

  const openMenu = useCallback(() => {
    setMenuOpen((prev) => !prev);
    playGameCue('step');
  }, []);

  const renderVoiceControls = useCallback(
    (compact = true) =>
      voice ? (
        <GameVoiceControls
          voice={voice}
          players={voicePlayers}
          myUid={myUid}
          compact={compact}
        />
      ) : null,
    [voice, voicePlayers, myUid]
  );

  const shellControls: PortraitShellControls = useMemo(
    () => ({
      openChat,
      openEmotes,
      openLeaveConfirm,
      openMenu,
      unreadChatCount,
      renderVoiceControls,
    }),
    [openChat, openEmotes, openLeaveConfirm, openMenu, unreadChatCount, renderVoiceControls]
  );

  return (
    <div
      ref={rootRef}
      data-portrait-board-shell="true"
      data-orientation-locked={orientationLocked ? 'true' : 'false'}
      className="fixed inset-0 z-[95] flex flex-col items-center bg-[#060B15] text-white select-none overflow-hidden"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
        backgroundImage:
          'radial-gradient(circle at 50% 0%, rgba(28, 52, 92, 0.55) 0%, rgba(7, 12, 24, 0.96) 55%, #04070E 100%)',
      }}
    >
      {/* Portrait Phone Stage (360-430px centered on larger viewports, full width on mobile) */}
      <div className="relative w-full max-w-[430px] h-full flex flex-col overflow-hidden">
        {/* SLIM TOP BAR (menu, room chip, prize chip, timer) */}
        <header className="shrink-0 h-12 px-2.5 flex items-center justify-between gap-1.5 bg-[#09111F]/90 border-b border-white/[0.08] backdrop-blur-md z-30">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Match menu"
              className="w-9 h-9 rounded-lg bg-[#132036] hover:bg-[#1B2D4B] border border-white/10 flex items-center justify-center text-slate-200 cursor-pointer active:scale-95 shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleCopyCode}
              title={`Copy room code ${roomCode}`}
              className="h-9 px-2.5 rounded-lg bg-[#111D31] border border-white/10 flex items-center gap-1 text-[11px] font-bold text-slate-200 hover:border-sky-400/40 transition cursor-pointer shrink-0"
            >
              <span className="font-mono-num tracking-wider text-sky-300">{roomCode}</span>
              {copiedCode ? (
                <Check className="w-3 h-3 text-emerald-400" />
              ) : (
                <Copy className="w-3 h-3 text-slate-400" />
              )}
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Prize / Practice chip */}
            <div
              className={`h-7 px-2 rounded-lg border flex items-center gap-1 text-[11px] font-extrabold ${
                mode === 'PAID'
                  ? 'bg-amber-500/15 border-amber-400/45 text-amber-200'
                  : 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
              }`}
            >
              {mode === 'PAID' ? (
                <>
                  <Trophy className="w-3 h-3 text-amber-300 shrink-0" />
                  <CoinIcon size="xs" />
                  <span className="font-mono-num tabular-nums">
                    {prizePoolCoins.toLocaleString()}
                  </span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3 h-3 text-emerald-300 shrink-0" />
                  <span>Practice</span>
                </>
              )}
            </div>

            {/* Host Pause/Resume button */}
            {!matchEnded && isHost && (onPauseMatch || onResumeMatch) && (
              <button
                type="button"
                onClick={() => void (isPaused ? onResumeMatch?.() : onPauseMatch?.())}
                aria-label={isPaused ? 'Resume match' : 'Pause match'}
                className={`w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer active:scale-95 shrink-0 ${
                  isPaused
                    ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                    : 'bg-[#111D31] hover:bg-[#1B2D4B] border-white/10 text-amber-200'
                }`}
              >
                {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              </button>
            )}

            {/* Timer chip */}
            <div
              className={`h-7 px-2 rounded-lg border flex items-center gap-1 text-[11px] font-extrabold font-mono-num tabular-nums ${
                timerUrgent
                  ? 'bg-rose-500/20 border-rose-400/60 text-rose-200 animate-pulse'
                  : 'bg-[#111D31] border-white/10 text-slate-100'
              }`}
            >
              <Clock className="w-3 h-3 text-sky-300 shrink-0" />
              <span>{timerText}</span>
            </div>
          </div>
        </header>

        {/* MAIN PORTRAIT STAGE */}
        <main className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
          {children(shellControls)}

          {/* FLOATING EMOTE TOAST */}
          {floatingEmote && (
            <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-40 px-3.5 py-1.5 rounded-2xl bg-[#0D1729]/95 border border-amber-400/50 shadow-[0_10px_30px_rgba(0,0,0,0.65)] flex items-center gap-2 animate-bounce">
              <span className="text-2xl leading-none">{floatingEmote.emote}</span>
              <span className="text-[11px] font-bold text-amber-100 max-w-[140px] truncate">
                {floatingEmote.sender}
              </span>
            </div>
          )}

          {/* QUICK EMOTES POPOVER */}
          {emotesOpen && (
            <div className="absolute bottom-14 left-2.5 right-2.5 z-40 rounded-2xl bg-[#0D1729]/95 border border-white/15 p-2.5 shadow-2xl backdrop-blur-md">
              <div className="flex items-center justify-between mb-2 px-1">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <Smile className="w-3.5 h-3.5 text-amber-300" />
                  Quick Emotes
                </span>
                <button
                  type="button"
                  onClick={() => setEmotesOpen(false)}
                  className="w-6 h-6 rounded-md bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-8 gap-1">
                {QUICK_EMOTES.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => void handleSendEmote(em)}
                    className="h-9 rounded-lg bg-[#15243D] hover:bg-[#1F3558] text-xl flex items-center justify-center transition active:scale-90 cursor-pointer"
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* GAME PAUSED OVERLAY */}
          {isPaused && !matchEnded && (
            <div className="absolute inset-0 z-40 bg-black/70 backdrop-blur-xs flex items-center justify-center p-5">
              <div className="w-full max-w-[290px] rounded-2xl bg-[#0D172A] border border-amber-400/40 p-5 text-center shadow-2xl space-y-3">
                <div className="w-11 h-11 mx-auto rounded-xl bg-amber-500/20 border border-amber-400/45 flex items-center justify-center">
                  <Pause className="w-5 h-5 text-amber-300" />
                </div>
                <h3 className="text-base font-extrabold text-white">Match Paused</h3>
                <p className="text-xs text-slate-300">
                  {isHost
                    ? 'Timers are frozen. Resume when everyone is ready.'
                    : 'Waiting for the room host to resume the match.'}
                </p>
                {isHost && onResumeMatch && (
                  <button
                    type="button"
                    onClick={() => void onResumeMatch()}
                    className="w-full h-10 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-400 text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    Resume Match
                  </button>
                )}
              </div>
            </div>
          )}
        </main>

        {/* MENU POPOVER */}
        {menuOpen && (
          <div
            className="absolute inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-start justify-start p-2.5 pt-12"
            onClick={() => setMenuOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-64 rounded-2xl bg-[#0D172A] border border-white/15 shadow-2xl p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
                <div>
                  <p className="text-xs font-extrabold text-white">{gameTitle}</p>
                  <p className="text-[10px] text-slate-400">
                    Room {roomCode}
                    {roundLabel ? ` · ${roundLabel}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleToggleSound}
                className="w-full h-9 px-3 rounded-xl bg-[#132138] hover:bg-[#1A2D4B] border border-white/10 flex items-center justify-between text-xs font-bold text-slate-100 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  {soundEnabled ? (
                    <Volume2 className="w-4 h-4 text-sky-300" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-slate-400" />
                  )}
                  Game Sound
                </span>
                <span className={soundEnabled ? 'text-emerald-300' : 'text-slate-400'}>
                  {soundEnabled ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleToggleHaptics}
                className="w-full h-9 px-3 rounded-xl bg-[#132138] hover:bg-[#1A2D4B] border border-white/10 flex items-center justify-between text-xs font-bold text-slate-100 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Vibrate className="w-4 h-4 text-amber-300" />
                  Haptics
                </span>
                <span className={hapticsEnabled ? 'text-emerald-300' : 'text-slate-400'}>
                  {hapticsEnabled ? 'ON' : 'OFF'}
                </span>
              </button>

              {!matchEnded && isHost && mode === 'FREE' && onRestartMatch && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void onRestartMatch();
                  }}
                  className="w-full h-9 px-3 rounded-xl bg-[#132138] hover:bg-[#1A2D4B] border border-white/10 flex items-center justify-center gap-2 text-xs font-bold text-amber-200 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Restart Match
                </button>
              )}

              <button
                type="button"
                onClick={openLeaveConfirm}
                className="w-full h-9 px-3 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 flex items-center justify-center gap-2 text-xs font-extrabold text-rose-200 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Leave Match
              </button>
            </div>
          </div>
        )}

        {/* CHAT BOTTOM SHEET */}
        {chatOpen && (
          <div
            className="absolute inset-0 z-50 bg-black/65 flex items-end"
            onClick={() => setChatOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-h-[68%] rounded-t-2xl bg-[#0B1424] border-t border-white/15 flex flex-col shadow-2xl"
            >
              <div className="shrink-0 flex items-center justify-between px-3.5 py-2.5 border-b border-white/10">
                <span className="text-xs font-extrabold text-white flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-sky-300" />
                  Match Chat
                </span>
                <button
                  type="button"
                  onClick={() => setChatOpen(false)}
                  className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-2 space-y-1.5">
                {chatMessages.length === 0 ? (
                  <p className="text-center text-[11px] text-slate-400 py-5">
                    Send a quick message or emote to the table.
                  </p>
                ) : (
                  chatMessages.slice(-30).map((m) => {
                    const isMine = m.uid === myUid;
                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <span className="text-[10px] text-slate-400 px-1 mb-0.5">
                          {isMine ? 'You' : m.username}
                        </span>
                        <div
                          className={`px-2.5 py-1.5 rounded-xl text-xs max-w-[82%] break-words ${
                            isMine
                              ? 'bg-sky-500/25 border border-sky-400/40 text-sky-50'
                              : 'bg-[#15233A] border border-white/10 text-slate-100'
                          }`}
                        >
                          {m.text}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="shrink-0 px-3 py-1.5 flex items-center gap-1.5 overflow-x-auto border-t border-white/[0.06]">
                {QUICK_CHATS.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    onClick={() => void handleSubmitChat(phrase)}
                    className="shrink-0 px-2.5 py-1 rounded-lg bg-[#14223A] hover:bg-[#1E3354] border border-white/10 text-[11px] font-semibold text-slate-200 cursor-pointer"
                  >
                    {phrase}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSubmitChat();
                }}
                className="shrink-0 p-2.5 pb-safe border-t border-white/10 flex items-center gap-2"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  maxLength={140}
                  placeholder="Type a message..."
                  className="flex-1 h-9 px-3 rounded-xl bg-[#132036] border border-white/10 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-400/60"
                />
                <button
                  type="submit"
                  className="w-9 h-9 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 flex items-center justify-center cursor-pointer active:scale-95 shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        )}

        {/* LEAVE MATCH CONFIRMATION */}
        {leaveConfirmOpen && (
          <div
            className="absolute inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-5"
            onClick={() => setLeaveConfirmOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[310px] rounded-2xl bg-[#0D172A] border border-white/15 p-5 text-center shadow-2xl space-y-3"
            >
              <div className="w-11 h-11 mx-auto rounded-xl bg-rose-500/20 border border-rose-400/40 flex items-center justify-center">
                <LogOut className="w-5 h-5 text-rose-300" />
              </div>
              <h3 className="text-base font-extrabold text-white">Leave match?</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                {matchEnded
                  ? 'Return to the Games Centre hub?'
                  : mode === 'PAID'
                    ? 'Leaving an active paid match forfeits your seat and entry coins.'
                    : 'Leaving now will exit the current match and return you to the Games hub.'}
              </p>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setLeaveConfirmOpen(false)}
                  className="h-10 rounded-xl bg-[#162540] hover:bg-[#1F3356] border border-white/10 text-xs font-bold text-slate-100 cursor-pointer"
                >
                  Stay
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLeaveConfirmOpen(false);
                    void onLeaveMatch();
                  }}
                  className="h-10 rounded-xl bg-rose-500 hover:bg-rose-400 text-xs font-extrabold text-white cursor-pointer"
                >
                  Leave
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* PORTRAIT ROTATION OVERLAY (shown when orientation lock fails and phone is in landscape) */}
      {needsPortraitRotate && (
        <div
          data-rotate-portrait-overlay="true"
          className="fixed inset-0 z-[130] bg-[#050A14]/96 backdrop-blur-md flex flex-col items-center justify-center px-6 text-center"
        >
          <div className="w-16 h-16 rounded-2xl bg-amber-400/15 border border-amber-400/45 flex items-center justify-center mb-4 shadow-[0_0_30px_rgba(245,197,66,0.25)]">
            <Smartphone className="w-8 h-8 text-amber-300 animate-pulse" />
          </div>
          <h2 className="text-lg font-extrabold text-white tracking-tight">
            Rotate your phone to portrait
          </h2>
          <p className="text-xs text-slate-300 mt-1.5 max-w-xs leading-relaxed">
            {gameTitle} plays best vertically in portrait mode. Turn your device upright to
            continue your match.
          </p>
          <button
            type="button"
            onClick={openLeaveConfirm}
            className="mt-5 h-9 px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-slate-200 cursor-pointer"
          >
            Leave match?
          </button>
        </div>
      )}
    </div>
  );
}
