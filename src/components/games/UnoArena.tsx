import React, { useState } from 'react';
import { BellRing, Layers, RotateCcw, RotateCw } from 'lucide-react';
import { playGameCue, triggerHaptic } from '../../lib/sound';
import { RivoAvatar } from '../RivoBrand';
import type { LiveGameSession, UnoCard, UnoColor } from './types';

interface UnoArenaProps {
  session: LiveGameSession;
  currentUid: string;
  busy: boolean;
  onAction: (payload: Record<string, unknown>) => Promise<void>;
  onOpenUserProfile: (uid: string) => void;
}

const COLOR_STYLES: Record<
  UnoColor,
  { bg: string; ring: string; glow: string; label: string }
> = {
  red: {
    bg: 'from-[#EF4444] via-[#DC2626] to-[#991B1B]',
    ring: 'border-[#FCA5A5]',
    glow: 'rgba(239,68,68,0.38)',
    label: 'Red',
  },
  blue: {
    bg: 'from-[#38B6FF] via-[#087FFF] to-[#1D4ED8]',
    ring: 'border-[#93C5FD]',
    glow: 'rgba(8,127,255,0.45)',
    label: 'Blue',
  },
  green: {
    bg: 'from-[#34D399] via-[#10B981] to-[#047857]',
    ring: 'border-[#6EE7B7]',
    glow: 'rgba(16,185,129,0.38)',
    label: 'Green',
  },
  yellow: {
    bg: 'from-[#FDE047] via-[#EAB308] to-[#B45309]',
    ring: 'border-[#FEF08A]',
    glow: 'rgba(234,179,8,0.38)',
    label: 'Yellow',
  },
  wild: {
    bg: 'from-[#1E293B] via-[#0F172A] to-[#020617]',
    ring: 'border-[#C7D0DA]',
    glow: 'rgba(56,182,255,0.4)',
    label: 'Wild',
  },
};

function formatCardSymbol(value: string): string {
  if (value === 'skip') return '⊘';
  if (value === 'reverse') return '⇄';
  if (value === 'wild') return 'W';
  return value.toUpperCase();
}

function UnoPlayingCard({
  card,
  size = 'md',
  playable = false,
  disabled = false,
  onClick,
}: {
  card: UnoCard;
  size?: 'md' | 'lg';
  playable?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}) {
  const style = COLOR_STYLES[card.color] || COLOR_STYLES.wild;
  const symbol = formatCardSymbol(card.value);
  const isWild = card.color === 'wild';
  const dim = size === 'lg' ? 'w-[92px] h-[132px]' : 'w-[74px] h-[108px] sm:w-[82px] sm:h-[118px]';
  const centerFont = size === 'lg' ? 'text-3xl' : 'text-2xl';

  return (
    <button
      type="button"
      disabled={disabled || !onClick}
      onClick={onClick}
      className={`${dim} relative rounded-2xl p-[3px] bg-white/95 shadow-xl select-none transition-all duration-150 shrink-0 ${
        playable
          ? 'cursor-pointer hover:-translate-y-3 active:scale-95 ring-2 ring-[#38B6FF] shadow-[0_12px_26px_rgba(8,127,255,0.45)]'
          : onClick
            ? 'opacity-50 cursor-not-allowed'
            : 'cursor-default'
      }`}
    >
      <div
        className={`w-full h-full rounded-[13px] bg-gradient-to-br ${style.bg} relative overflow-hidden flex items-center justify-center border border-white/25`}
      >
        {/* Angled authentic UNO inner oval */}
        <div className="absolute inset-x-1.5 inset-y-2.5 rounded-full border-2 border-white/80 bg-white/10 -rotate-[22deg] pointer-events-none" />

        {/* Wild 4-color core */}
        {isWild && (
          <div className="w-10 h-10 rounded-full overflow-hidden grid grid-cols-2 grid-rows-2 border-2 border-white/90 shadow-inner">
            <div className="bg-[#EF4444]" />
            <div className="bg-[#087FFF]" />
            <div className="bg-[#EAB308]" />
            <div className="bg-[#10B981]" />
          </div>
        )}

        {/* Center symbol */}
        {!isWild && (
          <span
            className={`relative z-10 font-black ${centerFont} text-white drop-shadow-[0_2px_3px_rgba(0,0,0,0.75)]`}
          >
            {symbol}
          </span>
        )}

        {/* Wild +4 badge */}
        {isWild && card.value === '+4' && (
          <span className="absolute z-10 font-black text-lg text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
            +4
          </span>
        )}

        {/* Corner indices */}
        <span className="absolute top-1 left-1.5 text-[11px] font-black text-white drop-shadow">
          {symbol}
        </span>
        <span className="absolute bottom-1 right-1.5 text-[11px] font-black text-white drop-shadow rotate-180">
          {symbol}
        </span>
      </div>
    </button>
  );
}

export function UnoArena({
  session,
  currentUid,
  busy,
  onAction,
  onOpenUserProfile,
}: UnoArenaProps) {
  const uno = session.uno!;
  const [wildModalCard, setWildModalCard] = useState<UnoCard | null>(null);

  const activePlayer = session.players[uno.turnIndex];
  const isMyTurn = activePlayer?.uid === currentUid && session.status === 'PLAYING';
  const opponents = session.players.filter((p) => p.uid !== currentUid);
  const myHand = uno.myHand || [];

  const isPlayable = (card: UnoCard) =>
    card.color === 'wild' ||
    card.color === uno.activeColor ||
    card.value === uno.topCard.value;

  const hasAnyPlayable = myHand.some(isPlayable);
  const canCallUno =
    session.status === 'PLAYING' &&
    myHand.length > 0 &&
    myHand.length <= 2 &&
    !uno.unoCalledBy[currentUid];

  const handleCardTap = async (card: UnoCard) => {
    if (!isMyTurn || busy || !isPlayable(card)) return;
    if (card.color === 'wild') {
      setWildModalCard(card);
      return;
    }
    playGameCue('card');
    triggerHaptic(14);
    await onAction({ moveType: 'PLAY', cardId: card.id });
  };

  const handlePickWildColor = async (color: Exclude<UnoColor, 'wild'>) => {
    if (!wildModalCard || busy) return;
    const cardId = wildModalCard.id;
    setWildModalCard(null);
    playGameCue('card');
    triggerHaptic(18);
    await onAction({ moveType: 'PLAY', cardId, chosenColor: color });
  };

  const handleDrawCard = async () => {
    if (!isMyTurn || busy) return;
    playGameCue('move');
    triggerHaptic(12);
    await onAction({ moveType: 'DRAW' });
  };

  const handleCallUno = async () => {
    if (!canCallUno || busy) return;
    playGameCue('uno');
    triggerHaptic(30);
    await onAction({ moveType: 'CALL_UNO' });
  };

  const activeColorMeta = COLOR_STYLES[uno.activeColor];

  return (
    <div className="space-y-4">
      {/* Opponents Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {opponents.map((p) => {
          const isTurn = activePlayer?.uid === p.uid && session.status === 'PLAYING';
          const count = uno.handCounts[p.uid] ?? 0;
          const shoutedUno = Boolean(uno.unoCalledBy[p.uid]) && count <= 2;

          return (
            <div
              key={p.uid}
              className={`rounded-2xl p-3 border flex items-center justify-between gap-2 transition-all ${
                isTurn
                  ? 'bg-gradient-to-r from-[#0F2442] to-[#0B1424] border-[#38B6FF] shadow-[0_0_18px_rgba(8,127,255,0.28)]'
                  : 'bg-[#0D1522] border-[#24364A]'
              }`}
            >
              <button
                type="button"
                disabled={p.isBot}
                onClick={() => !p.isBot && onOpenUserProfile(p.uid)}
                className={`flex items-center gap-2.5 min-w-0 text-left ${
                  p.isBot ? 'cursor-default' : 'cursor-pointer group'
                }`}
              >
                <RivoAvatar name={p.username} size="xs" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate group-hover:text-[#38B6FF]">
                    {p.username}
                  </p>
                  <p className="text-[10px] text-[#91A1B5]">
                    {isTurn ? 'Thinking...' : `${count} cards`}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-2 shrink-0">
                {shoutedUno && (
                  <span className="px-2 py-0.5 rounded-md bg-rose-500 text-white text-[10px] font-black tracking-wider">
                    UNO!
                  </span>
                )}
                {/* Mini card-back stack */}
                <div className="flex items-center -space-x-2">
                  {Array.from({ length: Math.min(4, count) }).map((_, i) => (
                    <div
                      key={i}
                      className="w-4 h-6 rounded-[4px] bg-gradient-to-br from-[#087FFF] to-[#0B1424] border border-white/50 shadow"
                    />
                  ))}
                </div>
                <span className="text-xs font-mono-num font-bold text-white min-w-[18px] text-right">
                  {count}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Center Luxury UNO Arena Table */}
      <div
        className="rounded-3xl p-5 sm:p-7 border border-[#24364A] relative overflow-hidden"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, #122138 0%, #0A111D 62%, #070A10 100%)',
        }}
      >
        {/* Ambient Active Color Halo */}
        <div
          className="w-64 h-64 rounded-full blur-3xl opacity-35 absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none transition-colors duration-300"
          style={{ backgroundColor: activeColorMeta.glow }}
        />

        {/* Direction & Active Color Top Strip */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 mb-5">
          <div className="flex items-center gap-2 text-xs text-[#C7D0DA]">
            {uno.direction === 1 ? (
              <RotateCw className="w-4 h-4 text-[#38B6FF]" />
            ) : (
              <RotateCcw className="w-4 h-4 text-[#38B6FF]" />
            )}
            <span className="font-medium">
              {uno.direction === 1 ? 'Clockwise' : 'Counter-Clockwise'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-[#91A1B5]">Active Color</span>
            <span
              className={`px-2.5 py-0.5 rounded-md bg-gradient-to-r ${activeColorMeta.bg} text-[11px] font-bold uppercase text-white border border-white/30`}
            >
              {activeColorMeta.label}
            </span>
          </div>
        </div>

        {/* Center Draw Pile + Discard Pile */}
        <div className="relative z-10 flex items-center justify-center gap-6 sm:gap-10 py-2">
          {/* Draw Pile */}
          <button
            type="button"
            disabled={!isMyTurn || busy}
            onClick={handleDrawCard}
            className={`group relative w-[92px] h-[132px] rounded-2xl p-[3px] bg-white/90 shadow-xl transition-all ${
              isMyTurn
                ? hasAnyPlayable
                  ? 'cursor-pointer hover:-translate-y-1.5 active:scale-95'
                  : 'cursor-pointer ring-2 ring-[#38B6FF] animate-pulse hover:-translate-y-1.5'
                : 'opacity-70 cursor-not-allowed'
            }`}
          >
            <div className="w-full h-full rounded-[13px] bg-gradient-to-br from-[#0F1E36] via-[#070E1A] to-[#0B1628] border border-[#38B6FF]/50 flex flex-col items-center justify-center gap-1.5 relative overflow-hidden">
              <div className="absolute inset-2 rounded-full border border-[#38B6FF]/35 -rotate-12 pointer-events-none" />
              <Layers className="w-6 h-6 text-[#38B6FF]" />
              <span className="text-[11px] font-black tracking-wider text-white">DRAW</span>
              <span className="text-[10px] font-mono-num text-[#91A1B5]">
                {uno.deckCount} left
              </span>
            </div>
          </button>

          {/* Top Discard Card */}
          <div className="relative">
            <div className="rotate-[-4deg] transition-transform">
              <UnoPlayingCard card={uno.topCard} size="lg" />
            </div>
          </div>
        </div>

        {/* Turn Status Banner */}
        <div className="relative z-10 mt-5 text-center space-y-1">
          <p
            className={`text-xs font-bold uppercase tracking-wider ${
              isMyTurn ? 'text-[#38B6FF]' : 'text-[#91A1B5]'
            }`}
          >
            {isMyTurn ? 'Your Turn — Tap a highlighted card or Draw' : `${activePlayer?.username}'s Turn`}
          </p>
          <p className="text-xs text-[#C7D0DA]">{uno.lastAction}</p>
        </div>
      </div>

      {/* Player Hand & UNO Shout Button */}
      <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-white">
              Your Hand ({myHand.length})
            </p>
            <p className="text-[11px] text-[#91A1B5]">
              {isMyTurn
                ? hasAnyPlayable
                  ? 'Glowing cards match the current color or value'
                  : 'No playable card — tap DRAW pile'
                : 'Wait for your turn'}
            </p>
          </div>

          <button
            type="button"
            disabled={!canCallUno || busy}
            onClick={handleCallUno}
            className={`min-h-[44px] px-4 rounded-xl font-black text-xs tracking-wider inline-flex items-center gap-1.5 transition-all ${
              canCallUno
                ? 'bg-gradient-to-r from-[#EF4444] via-[#F97316] to-[#EAB308] text-white shadow-lg shadow-rose-500/35 cursor-pointer hover:brightness-110 active:scale-95 animate-pulse'
                : uno.unoCalledBy[currentUid] && myHand.length <= 2
                  ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 cursor-default'
                  : 'bg-[#0B121F] border border-[#24364A] text-[#91A1B5]/50 cursor-not-allowed'
            }`}
          >
            <BellRing className="w-4 h-4" />
            <span>{uno.unoCalledBy[currentUid] && myHand.length <= 2 ? 'UNO CALLED!' : 'UNO!'}</span>
          </button>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 overflow-x-auto pb-2 pt-3 px-1">
          {myHand.map((card) => {
            const playable = isMyTurn && isPlayable(card);
            return (
              <UnoPlayingCard
                key={card.id}
                card={card}
                playable={playable}
                disabled={!playable || busy}
                onClick={() => handleCardTap(card)}
              />
            );
          })}
        </div>
      </div>

      {/* Wild Color Selector Modal */}
      {wildModalCard && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xs rounded-3xl bg-[#111A28] border border-[#38B6FF]/50 p-5 space-y-4 shadow-2xl">
            <div className="text-center">
              <h3 className="text-base font-bold text-white">Choose Wild Color</h3>
              <p className="text-xs text-[#91A1B5] mt-1">
                Set the active color for the next player
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {(['red', 'blue', 'green', 'yellow'] as const).map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => handlePickWildColor(color)}
                  className={`min-h-[54px] rounded-2xl bg-gradient-to-br ${COLOR_STYLES[color].bg} border border-white/30 text-white font-bold text-sm uppercase tracking-wider hover:brightness-110 active:scale-95 cursor-pointer transition-all shadow-lg`}
                >
                  {COLOR_STYLES[color].label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setWildModalCard(null)}
              className="w-full min-h-[40px] rounded-xl bg-[#0B121F] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
