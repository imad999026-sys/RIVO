import React, { useMemo, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  Crown,
  Lock,
  LogOut,
  MessageSquare,
  Play,
  Send,
  Smile,
  Sparkles,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  GAME_QUICK_CHAT_PRESETS,
  calculateGamePrizePool,
  getPlayTogetherGame,
  type PlayTogetherGameId,
} from '../../config/gamesConfig';
import { EMOTES_CATALOG } from '../../config/emotesConfig';
import type { GameMatchVoiceController } from '../../lib/useGameMatchVoice';
import { GameVoiceControls } from './GameVoiceControls';
import { RivoAvatar } from '../RivoBrand';
import { CoinIcon } from '../CoinIcon';
import { GameThumbnailArt } from '../MappedAssetArt';
import { EmoteImage } from '../EmoteSystem';

export interface BoardWaitingPlayer {
  uid: string;
  rivoId: string;
  username: string;
  avatarUrl: string;
  frameId: string;
  vipLevel: number;
  level?: number;
  isReady: boolean;
  isHost: boolean;
  isBot?: boolean;
  botLabel?: string;
  teamId?: 'A' | 'B';
  paidCoins: number;
}

export interface BoardWaitingMessage {
  id: string;
  uid: string;
  username: string;
  text: string;
  createdAt: string;
}

export interface BoardWaitingEmote {
  id: string;
  uid: string;
  username: string;
  emoteId: string;
  createdAt: number;
}

interface BoardGameWaitingRoomProps {
  gameId: PlayTogetherGameId;
  roomTitle: string;
  roomCode: string;
  mode: 'FREE' | 'PAID';
  entryFeeCoins: number;
  prizePoolCoins: number;
  minPlayers: number;
  maxPlayers: number;
  isPractice?: boolean;
  hasPassword: boolean;
  players: BoardWaitingPlayer[];
  myUid: string;
  isHost: boolean;
  myReady: boolean;
  busy: boolean;
  copiedCode: boolean;
  messages: BoardWaitingMessage[];
  emotes: BoardWaitingEmote[];
  voice?: GameMatchVoiceController;
  onCopyCode: () => void;
  onInvite: () => void;
  onToggleReady: () => void;
  onStartMatch: () => void;
  onFillPracticeBots?: () => void;
  onCancelRoom: () => void;
  onLeaveRoom: () => void;
  onSendChat: (text: string) => void;
  onSendEmote: (emoteId: string) => void;
  onOpenUserProfile?: (uid: string) => void;
}

/**
 * Clean portrait waiting room for board & trivia games (Ludo Royale, Carrom Adda,
 * 8 Ball Pool, Chess Duel, Quiz Battle).
 * - Zero Three.js, zero 3D characters, zero joystick.
 * - Strictly box-sizing: border-box, w-full, min-w-0, no horizontal overflow on 360px+ phones.
 */
export function BoardGameWaitingRoom({
  gameId,
  roomTitle,
  roomCode,
  mode,
  entryFeeCoins,
  prizePoolCoins,
  minPlayers,
  maxPlayers,
  isPractice,
  hasPassword,
  players,
  myUid,
  isHost,
  myReady,
  busy,
  copiedCode,
  messages,
  emotes,
  voice,
  onCopyCode,
  onInvite,
  onToggleReady,
  onStartMatch,
  onFillPracticeBots,
  onCancelRoom,
  onLeaveRoom,
  onSendChat,
  onSendEmote,
  onOpenUserProfile,
}: BoardGameWaitingRoomProps) {
  const spec = getPlayTogetherGame(gameId);
  const [chatText, setChatText] = useState('');
  const [showEmotes, setShowEmotes] = useState(false);

  const requiredPlayers = Math.max(2, minPlayers || spec?.minPlayers || 2);
  const missingPlayers = Math.max(0, requiredPlayers - players.length);
  const canStartNow = missingPlayers === 0 && !busy;

  const projectedPrize = useMemo(() => {
    if (mode !== 'PAID') return 0;
    if (prizePoolCoins > 0) return prizePoolCoins;
    return calculateGamePrizePool(entryFeeCoins, Math.max(requiredPlayers, players.length)).winnerPrize;
  }, [mode, prizePoolCoins, entryFeeCoins, requiredPlayers, players.length]);

  const emptySlotsCount = Math.max(0, maxPlayers - players.length);

  const latestEmoteByUid = useMemo(() => {
    const map = new Map<string, BoardWaitingEmote>();
    const cutoff = Date.now() - 8000;
    for (const em of emotes) {
      if (em.createdAt >= cutoff) {
        map.set(em.uid, em);
      }
    }
    return map;
  }, [emotes]);

  const handleSubmitChat = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatText.trim();
    if (!trimmed) return;
    onSendChat(trimmed);
    setChatText('');
  };

  return (
    <div
      className="box-border w-full min-w-0 max-w-full flex flex-col gap-3 overflow-x-hidden"
      style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)' }}
    >
      {/* 1. Game Banner */}
      <div className="box-border w-full min-w-0 relative rounded-[22px] overflow-hidden border border-[#24364A] bg-[#0D1625] shadow-[0_14px_32px_rgba(0,0,0,0.45)]">
        <div className="relative h-32 sm:h-36 w-full overflow-hidden">
          <GameThumbnailArt gameId={gameId} alt={spec?.name || 'Game'} />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B1220] via-[#0B1220]/65 to-black/25" />

          {/* Top-right Leave button */}
          <div className="absolute top-2.5 right-2.5 flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onLeaveRoom}
              className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-black/65 hover:bg-rose-500/30 border border-rose-400/45 text-rose-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Leave</span>
            </button>
          </div>

          {/* Banner Title & Subtitle */}
          <div className="absolute inset-x-3.5 bottom-3 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="px-2 py-0.5 rounded-md bg-white/12 border border-white/20 text-[10px] font-extrabold uppercase tracking-wider text-white">
                {spec?.name || 'Board Match'}
              </span>
              {hasPassword && (
                <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/40 text-[10px] font-bold text-amber-200 inline-flex items-center gap-1">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>Private</span>
                </span>
              )}
              {isPractice && (
                <span className="px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-400/40 text-[10px] font-bold text-sky-200">
                  Practice
                </span>
              )}
            </div>
            <h2 className="mt-1 text-base sm:text-lg font-extrabold text-white leading-tight break-words">
              {roomTitle}
            </h2>
          </div>
        </div>

        {/* Room Code Chip + Entry Fee & Prize Chips (wraps cleanly into 2 lines, zero overflow) */}
        <div className="box-border w-full min-w-0 px-3.5 py-3 bg-[#0E1726] border-t border-[#1D2D44] flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onCopyCode}
            aria-label="Copy room code"
            className="box-border min-h-[44px] max-w-full px-3 py-1.5 rounded-xl bg-[#087FFF]/18 hover:bg-[#087FFF]/28 border border-[#38B6FF]/45 text-xs font-bold text-white inline-flex items-center gap-2 cursor-pointer transition"
          >
            <span className="text-[10px] uppercase tracking-wider text-[#9BD8FF] font-bold">
              Code
            </span>
            <span className="font-mono-num tabular-nums tracking-wider font-black text-[#E8F6FF]">
              {roomCode}
            </span>
            {copiedCode ? (
              <Check className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <Copy className="w-4 h-4 text-[#38B6FF] shrink-0" />
            )}
          </button>

          <div className="box-border min-h-[44px] max-w-full px-3 py-1.5 rounded-xl bg-[#131F32] border border-[#24364A] inline-flex items-center gap-1.5 text-xs font-bold text-[#D7E2EE]">
            <span className="text-[#91A1B5] font-semibold">Entry:</span>
            {mode === 'PAID' ? (
              <span className="inline-flex items-center gap-1 font-mono-num tabular-nums text-[#F5C542] font-extrabold">
                <CoinIcon size="xs" />
                <span>{entryFeeCoins.toLocaleString()}</span>
              </span>
            ) : (
              <span className="text-emerald-300 font-extrabold">FREE</span>
            )}
          </div>

          <div className="box-border min-h-[44px] max-w-full px-3 py-1.5 rounded-xl bg-[#1A160B] border border-[#F5C542]/45 inline-flex items-center gap-1.5 text-xs font-bold text-[#FFE28A]">
            {mode === 'PAID' ? (
              <>
                <Trophy className="w-3.5 h-3.5 text-[#F5C542] shrink-0" />
                <span className="text-[#E6C76A] font-semibold">Prize Pool:</span>
                <span className="inline-flex items-center gap-1 font-mono-num tabular-nums text-[#F5C542] font-extrabold">
                  <CoinIcon size="xs" />
                  <span>{projectedPrize.toLocaleString()}</span>
                </span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5 text-[#38B6FF] shrink-0" />
                <span className="text-[#BAE6FD] font-bold">Practice · XP &amp; Tasks (0 Coins)</span>
              </>
            )}
          </div>

          {voice && (
            <div className="ml-auto flex items-center gap-2 flex-wrap">
              <GameVoiceControls
                voice={voice}
                players={players}
                myUid={myUid}
                compact
              />
            </div>
          )}
        </div>
      </div>

      {/* 2. Players 2-Column Grid (strictly inside screen width) */}
      <div className="box-border w-full min-w-0 rounded-[20px] bg-[#111A28] border border-[#24364A] p-3 sm:p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2 min-w-0 flex-wrap">
          <h3 className="text-xs sm:text-sm font-extrabold text-white flex items-center gap-1.5 min-w-0">
            <Users className="w-4 h-4 text-[#38B6FF] shrink-0" />
            <span className="break-words">
              Players ({players.length}/{maxPlayers})
            </span>
          </h3>
          <span className="text-[11px] font-semibold text-[#91A1B5]">
            {isPractice ? 'Practice Mode' : `Min ${requiredPlayers} to start`}
          </span>
        </div>

        <div className="box-border w-full min-w-0 grid grid-cols-2 gap-2.5">
          {players.map((p) => {
            const activeEmote = latestEmoteByUid.get(p.uid);
            const emoteSpec = activeEmote
              ? EMOTES_CATALOG.find((e) => e.id === activeEmote.emoteId)
              : null;
            const isMe = p.uid === myUid;
            const isSpeaking = Boolean(voice?.speakingUids.includes(p.uid));

            return (
              <button
                key={p.uid}
                type="button"
                onClick={() => {
                  if (!p.isBot) onOpenUserProfile?.(p.uid);
                }}
                className={`box-border w-full min-w-0 max-w-full overflow-hidden rounded-2xl p-2.5 text-left flex flex-col items-center gap-2 border transition cursor-pointer relative ${
                  isSpeaking
                    ? 'bg-emerald-500/12 border-emerald-400 shadow-[0_0_16px_rgba(16,185,129,0.42)]'
                    : isMe
                      ? 'bg-[#13233B] border-[#38B6FF]/60 shadow-[0_0_0_1px_rgba(56,182,255,0.2)]'
                      : 'bg-[#0B1220] border-[#24364A] hover:border-[#38B6FF]/40'
                }`}
              >
                {/* Floating emote reaction */}
                {emoteSpec && (
                  <div className="absolute top-1.5 right-1.5 z-10 pointer-events-none animate-bounce">
                    <EmoteImage emote={emoteSpec} size={28} />
                  </div>
                )}

                {/* Profile photo with its frame + speaking ring */}
                <div
                  className={`relative shrink-0 pt-0.5 rounded-full transition ${
                    isSpeaking ? 'ring-2 ring-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.85)]' : ''
                  }`}
                >
                  <RivoAvatar
                    name={p.username}
                    src={p.avatarUrl}
                    frameId={p.frameId}
                    size="md"
                  />
                  {p.isHost && (
                    <span
                      title="Room Host"
                      className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-[#F5C542] text-[#0B1220] flex items-center justify-center shadow-md"
                    >
                      <Crown className="w-3 h-3" />
                    </span>
                  )}
                </div>

                {/* Name + Level + Team/Practice badges */}
                <div className="box-border w-full min-w-0 text-center space-y-0.5">
                  <p className="text-xs font-extrabold text-white leading-snug break-words line-clamp-2">
                    {p.username}
                  </p>
                  <div className="flex items-center justify-center gap-1 flex-wrap text-[10px] font-mono-num font-bold text-[#91A1B5]">
                    <span>{p.isBot ? p.botLabel || 'Practice' : `Lv.${p.level || 1}`}</span>
                    {p.teamId && (
                      <span className="px-1 rounded bg-[#F5C542]/18 text-[#FFE07D] text-[9px]">
                        Team {p.teamId}
                      </span>
                    )}
                  </div>
                </div>

                {/* Ready State Pill */}
                <span
                  className={`box-border max-w-full px-2.5 py-0.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider truncate ${
                    p.isHost
                      ? 'bg-[#F5C542]/20 border border-[#F5C542]/50 text-[#FFE28A]'
                      : p.isReady
                        ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300'
                        : 'bg-slate-700/50 border border-slate-600 text-slate-300'
                  }`}
                >
                  {p.isHost ? 'Host' : p.isBot ? 'Ready' : p.isReady ? 'Ready' : 'Waiting'}
                </span>
              </button>
            );
          })}

          {/* Open Seat Cards */}
          {Array.from({ length: emptySlotsCount }).map((_, idx) => (
            <button
              key={`empty-${idx}`}
              type="button"
              onClick={onInvite}
              className="box-border w-full min-w-0 max-w-full min-h-[126px] rounded-2xl border border-dashed border-[#2C425E] bg-[#0A111D]/70 hover:bg-[#101C30] p-2.5 flex flex-col items-center justify-center gap-1.5 text-[#7E92AA] hover:text-[#38B6FF] transition cursor-pointer"
            >
              <div className="w-10 h-10 rounded-full bg-[#152236] border border-[#24364A] flex items-center justify-center">
                <UserPlus className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-bold text-center break-words">
                Invite Player
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* 3. Compact Lobby Chat with Quick Messages & Emote Button */}
      <div className="box-border w-full min-w-0 rounded-[20px] bg-[#111A28] border border-[#24364A] p-3 sm:p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <p className="text-xs font-extrabold text-white flex items-center gap-1.5 min-w-0">
            <MessageSquare className="w-4 h-4 text-[#38B6FF] shrink-0" />
            <span className="truncate">Table Chat</span>
          </p>
          <button
            type="button"
            onClick={() => setShowEmotes((v) => !v)}
            className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition ${
              showEmotes
                ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                : 'bg-[#0B1220] border-[#24364A] text-[#CBD5E1]'
            }`}
          >
            <Smile className="w-4 h-4 shrink-0" />
            <span>Emote</span>
          </button>
        </div>

        {/* My Emote Picker Grid */}
        {showEmotes && (
          <div className="box-border w-full min-w-0 grid grid-cols-4 sm:grid-cols-7 gap-1.5 p-2 rounded-2xl bg-[#070B14] border border-[#24364A]">
            {EMOTES_CATALOG.map((em) => (
              <button
                key={em.id}
                type="button"
                onClick={() => {
                  onSendEmote(em.id);
                  setShowEmotes(false);
                }}
                className="box-border min-w-0 min-h-[44px] flex flex-col items-center justify-center gap-0.5 p-1 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 active:scale-95 transition cursor-pointer"
              >
                <EmoteImage emote={em} size={30} />
                <span className="text-[9px] font-bold text-[#CBD5E1] truncate max-w-full">
                  {em.name}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Quick Messages (wraps cleanly into lines, zero horizontal overflow) */}
        <div className="box-border w-full min-w-0 flex flex-wrap gap-1.5">
          {GAME_QUICK_CHAT_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => onSendChat(preset)}
              className="min-h-[44px] px-3 py-1.5 rounded-xl bg-[#0B1220] hover:bg-[#162336] border border-[#24364A] text-[11px] font-semibold text-[#D7E2EE] cursor-pointer transition"
            >
              {preset}
            </button>
          ))}
        </div>

        {/* Recent Messages */}
        {messages.length > 0 && (
          <div className="box-border w-full min-w-0 max-h-28 overflow-y-auto space-y-1 bg-[#090F1A] rounded-xl p-2.5 border border-[#1E2E44]">
            {messages.slice(-8).map((m) => (
              <p key={m.id} className="text-xs text-[#E2E8F0] leading-snug break-words">
                <span className="font-bold text-[#38B6FF]">{m.username}: </span>
                <span>{m.text}</span>
              </p>
            ))}
          </div>
        )}

        {/* Chat Input */}
        <form onSubmit={handleSubmitChat} className="box-border w-full min-w-0 flex items-center gap-2">
          <input
            type="text"
            value={chatText}
            onChange={(e) => setChatText(e.target.value)}
            placeholder="Message players..."
            maxLength={120}
            className="box-border flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white placeholder:text-[#64748B] focus:outline-none focus:border-[#38B6FF]"
          />
          <button
            type="submit"
            disabled={!chatText.trim()}
            aria-label="Send message"
            className="min-h-[44px] min-w-[44px] px-3.5 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] disabled:opacity-40 text-white text-xs font-bold inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>

      {/* 4. Sticky Safe-Area Action Bar (START / Ready / INVITE) */}
      <div
        className="box-border w-full min-w-0 sticky bottom-0 z-20 rounded-2xl bg-[#0A111E]/95 border border-[#24364A] p-2.5 flex flex-wrap items-center gap-2 shadow-[0_-8px_24px_rgba(0,0,0,0.45)]"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)' }}
      >
        {isHost ? (
          <>
            <button
              type="button"
              disabled={!canStartNow}
              onClick={onStartMatch}
              className={`box-border flex-1 min-w-[180px] min-h-[48px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 transition text-center ${
                canStartNow
                  ? 'bg-gradient-to-r from-[#F5C542] via-[#F59E0B] to-[#F5C542] hover:brightness-105 text-[#070A10] shadow-[0_8px_24px_rgba(245,197,66,0.35)] cursor-pointer active:scale-[0.98]'
                  : 'bg-[#1A2538] border border-[#2C3E57] text-[#91A1B5] cursor-not-allowed'
              }`}
            >
              <Play className="w-4 h-4 fill-current shrink-0" />
              <span className="break-words leading-tight">
                {missingPlayers > 0
                  ? `Need ${missingPlayers} more ${missingPlayers === 1 ? 'player' : 'players'} to start`
                  : 'START'}
              </span>
            </button>

            {mode === 'FREE' && missingPlayers > 0 && onFillPracticeBots && (
              <button
                type="button"
                disabled={busy}
                onClick={onFillPracticeBots}
                className="min-h-[48px] px-3.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-sky-100 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-45"
              >
                <Bot className="w-4 h-4 shrink-0" />
                <span>Fill Practice</span>
              </button>
            )}

            <button
              type="button"
              onClick={onInvite}
              className="min-h-[48px] px-3.5 rounded-xl bg-[#087FFF]/18 hover:bg-[#087FFF]/28 border border-[#38B6FF]/45 text-[#38B6FF] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>INVITE</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={onCancelRoom}
              className="min-h-[48px] px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/40 text-rose-200 text-xs font-bold cursor-pointer shrink-0"
            >
              Cancel{mode === 'PAID' ? ' (Refund)' : ''}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={onToggleReady}
              className={`box-border flex-1 min-w-[160px] min-h-[48px] px-4 py-2 rounded-xl text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition ${
                myReady
                  ? 'bg-emerald-500/20 border border-emerald-400 text-emerald-200'
                  : 'rivo-electric-gradient text-white'
              }`}
            >
              <Check className="w-4 h-4 shrink-0" />
              <span>{myReady ? 'Ready' : 'Ready Up'}</span>
            </button>

            <button
              type="button"
              onClick={onInvite}
              className="min-h-[48px] px-3.5 rounded-xl bg-[#087FFF]/18 hover:bg-[#087FFF]/28 border border-[#38B6FF]/45 text-[#38B6FF] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>INVITE</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
