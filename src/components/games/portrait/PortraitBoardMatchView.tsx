import React, { useEffect, useMemo, useState } from 'react';
import { MessageSquare, Smile } from 'lucide-react';
import type { LudoColor, LudoStateView } from '../LudoRoyaleBoard';
import type { ArcadeGameStateView } from '../ArcadeGameArenas';
import type { PortraitShellControls } from '../FullscreenPortraitBoardShell';
import { PortraitPlayerCard, type PortraitBoardPlayer } from './PortraitPlayerCard';
import {
  MatchIntroOverlay,
  MatchVictoryOverlay,
} from './MatchIntroAndVictoryOverlay';
import { PortraitLudoBoard, LUDO_COLOR_PALETTE } from './PortraitLudoBoard';
import { PortraitCarromBoard } from './PortraitCarromBoard';
import { PortraitPoolBoard } from './PortraitPoolBoard';
import { PortraitChessBoard } from './PortraitChessBoard';

export type PortraitBoardGameId =
  | 'ludo_royale'
  | 'carrom_adda'
  | 'pool_8ball'
  | 'chess_duel';

interface PortraitBoardMatchViewProps {
  gameId: PortraitBoardGameId;
  gameTitle: string;
  mode: 'FREE' | 'PAID';
  players: PortraitBoardPlayer[];
  myUid: string;
  ludo?: LudoStateView | null;
  arcade?: ArcadeGameStateView | null;
  chess?: Record<string, any> | null;
  carrom?: Record<string, any> | null;
  roomSettings?: {
    boardTheme?: string;
    ludoExitRule?: 'SIX_ONLY' | 'ONE_OR_SIX';
    ludoFastCaptureBonus?: boolean;
  };
  speakingUids?: string[];
  busy: boolean;
  isFinished: boolean;
  winnerUid: string | null;
  prizePoolCoins: number;
  payouts?: { uid: string; username: string; position?: number; rank?: number; coins: number }[];
  shellControls: PortraitShellControls;
  onAction: (type: string, extra?: Record<string, unknown>) => Promise<void> | void;
  onPlayAgain: () => void;
  onBackToHub: () => void;
  onTimerUpdate?: (text: string, urgent: boolean, roundLabel?: string) => void;
}

const DEFAULT_TURN_MS = 25000;

export function PortraitBoardMatchView({
  gameId,
  gameTitle,
  mode,
  players,
  myUid,
  ludo,
  arcade,
  chess = null,
  carrom = null,
  roomSettings,
  speakingUids = [],
  busy,
  isFinished,
  winnerUid,
  prizePoolCoins,
  payouts,
  shellControls,
  onAction,
  onPlayAgain,
  onBackToHub,
  onTimerUpdate,
}: PortraitBoardMatchViewProps) {
  const [showIntro, setShowIntro] = useState(!isFinished);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [turnClockStartMs, setTurnClockStartMs] = useState(() => Date.now());

  const turnIndex =
    gameId === 'ludo_royale'
      ? ludo?.turnIndex ?? 0
      : gameId === 'carrom_adda' && carrom
        ? Number(carrom.turnIndex ?? 0)
        : gameId === 'chess_duel' && chess
          ? chess.turn === 'b'
            ? 1
            : 0
          : arcade?.turnIndex ?? 0;

  const activePlayer = players[turnIndex % Math.max(1, players.length)] || players[0];
  const activeUid = activePlayer?.uid || '';
  const isMyTurn = Boolean(!isFinished && activeUid === myUid);

  // Reset local turn timer whenever active turn or round/roll changes
  const turnSignature =
    gameId === 'ludo_royale'
      ? `ludo-${turnIndex}-${ludo?.rollCount ?? 0}-${ludo?.phase ?? ''}`
      : `arc-${turnIndex}-${arcade?.round ?? 1}-${arcade?.lastAction ?? ''}`;

  useEffect(() => {
    setTurnClockStartMs(
      gameId === 'ludo_royale' && ludo?.turnStartedAtMs
        ? ludo.turnStartedAtMs
        : Date.now()
    );
  }, [turnSignature, gameId, ludo?.turnStartedAtMs]);

  useEffect(() => {
    if (isFinished) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [isFinished]);

  const turnDurationMs =
    gameId === 'ludo_royale' && ludo?.turnDurationMs
      ? ludo.turnDurationMs
      : DEFAULT_TURN_MS;

  const elapsed = Math.max(0, nowMs - turnClockStartMs);
  const remainingMs = Math.max(0, turnDurationMs - elapsed);
  const turnProgress = isFinished ? 0 : remainingMs / turnDurationMs;
  const turnSecondsLeft = Math.ceil(remainingMs / 1000);
  const urgent = !isFinished && turnSecondsLeft <= 5;

  const roundLabel = useMemo(() => {
    if (gameId === 'ludo_royale') {
      return `Turn ${Math.max(1, ludo?.rollCount || 1)}`;
    }
    if (arcade) {
      return `Round ${arcade.round}/${arcade.maxRounds}`;
    }
    return undefined;
  }, [gameId, ludo?.rollCount, arcade]);

  useEffect(() => {
    const mins = Math.floor(turnSecondsLeft / 60);
    const secs = turnSecondsLeft % 60;
    const text = isFinished ? 'DONE' : `${mins}:${String(secs).padStart(2, '0')}`;
    onTimerUpdate?.(text, urgent, roundLabel);
  }, [turnSecondsLeft, urgent, isFinished, roundLabel, onTimerUpdate]);

  const mePlayer = useMemo(
    () => players.find((p) => p.uid === myUid) || players[0],
    [players, myUid]
  );
  const opponents = useMemo(
    () => players.filter((p) => p.uid !== mePlayer?.uid),
    [players, mePlayer?.uid]
  );

  const getAccentForPlayer = (p: PortraitBoardPlayer, idx: number): string => {
    if (gameId === 'ludo_royale' && ludo) {
      const col = (ludo.colorsByUid[p.uid] || p.color || 'red') as LudoColor;
      return LUDO_COLOR_PALETTE[col]?.accent || '#F5C542';
    }
    if (gameId === 'chess_duel') {
      return idx === 0 ? '#F8FAFC' : '#94A3B8';
    }
    if (gameId === 'pool_8ball') {
      return idx === 0 ? '#34D399' : '#38BDF8';
    }
    return idx === 0 ? '#F5C542' : '#FB7185';
  };

  const getPlayerStat = (p: PortraitBoardPlayer): { label?: string; value: string } => {
    if (gameId === 'ludo_royale' && ludo) {
      const tokens = ludo.tokensByUid[p.uid] || [-1, -1, -1, -1];
      const home = tokens.filter((pos) => pos >= 57).length;
      return { label: 'Home', value: `${home}/4` };
    }
    if (gameId === 'chess_duel') {
      const pIdx = players.findIndex((pl) => pl.uid === p.uid);
      return { label: pIdx === 0 ? 'White' : 'Black', value: `${p.score}` };
    }
    if (gameId === 'pool_8ball') {
      const grp = arcade?.data?.groupsByUid?.[p.uid] as 'SOLIDS' | 'STRIPES' | null | undefined;
      const grpLabel = grp === 'SOLIDS' ? 'Solids' : grp === 'STRIPES' ? 'Stripes' : 'Open';
      return { label: grpLabel, value: `${p.score}` };
    }
    return { label: 'Score', value: `${p.score}` };
  };

  const myChessColor: 'w' | 'b' =
    players.findIndex((p) => p.uid === myUid) === 1 ? 'b' : 'w';
  const activeChessColor: 'w' | 'b' = turnIndex % 2 === 0 ? 'w' : 'b';

  const introSubtitle =
    gameId === 'ludo_royale'
      ? 'Race all 4 tokens home to claim the crown'
      : gameId === 'carrom_adda'
        ? 'Pocket coins & cover the Red Queen'
        : gameId === 'pool_8ball'
          ? 'Clear your balls & sink the 8-ball cleanly'
          : 'Outsmart your rival on the 8x8 board';

  const speakingSet = useMemo(() => new Set(speakingUids), [speakingUids]);

  return (
    <div className="relative w-full h-full flex flex-col justify-between px-2.5 py-2 gap-1.5 overflow-hidden">
      {/* 1. OPPONENTS' PLAYER CARDS AT THE TOP (overflow-visible so avatar frames never clip) */}
      <section
        aria-label="Opponents"
        className="shrink-0 w-full flex items-center justify-center gap-2 overflow-visible z-20 pt-0.5"
      >
        {opponents.map((opp) => {
          const origIdx = Math.max(
            0,
            players.findIndex((pl) => pl.uid === opp.uid)
          );
          const isTurn = !isFinished && activeUid === opp.uid;
          const stat = getPlayerStat(opp);
          return (
            <PortraitPlayerCard
              key={opp.uid}
              player={opp}
              isTurn={isTurn}
              turnProgress={isTurn ? turnProgress : 0}
              turnSecondsLeft={isTurn ? turnSecondsLeft : undefined}
              accentColor={getAccentForPlayer(opp, origIdx)}
              isSpeaking={speakingSet.has(opp.uid)}
              compact={opponents.length > 1}
              statLabel={stat.label}
              statValue={stat.value}
            />
          );
        })}
      </section>

      {/* 2. BOARD CENTERED AND SCALED TO FULL PORTRAIT WIDTH */}
      <section className="flex-1 min-h-0 w-full flex flex-col items-center justify-center z-10">
        {gameId === 'ludo_royale' && ludo && (
          <PortraitLudoBoard
            players={players}
            ludo={ludo}
            myUid={myUid}
            isMyTurn={isMyTurn}
            busy={busy}
            exitRule={roomSettings?.ludoExitRule}
            fastCaptureBonus={roomSettings?.ludoFastCaptureBonus}
            onAction={onAction}
          />
        )}

        {gameId === 'carrom_adda' && (
          <PortraitCarromBoard
            arcadeData={arcade?.data || {}}
            carrom={carrom}
            myUid={myUid}
            boardTheme={roomSettings?.boardTheme}
            lastAction={carrom?.lastSummary || arcade?.lastAction || 'Drag back from the striker to aim & shoot.'}
            isMyTurn={isMyTurn}
            busy={busy}
            activePlayerName={activePlayer?.username || 'Opponent'}
            onAction={onAction}
          />
        )}

        {gameId === 'pool_8ball' && (
          <PortraitPoolBoard
            arcadeData={arcade?.data || {}}
            boardTheme={roomSettings?.boardTheme}
            lastAction={arcade?.lastAction || 'Drag on the felt to line up your shot.'}
            isMyTurn={isMyTurn}
            myUid={myUid}
            busy={busy}
            activePlayerName={activePlayer?.username || 'Opponent'}
            onAction={onAction}
          />
        )}

        {gameId === 'chess_duel' && (
          <PortraitChessBoard
            arcadeData={arcade?.data || {}}
            chess={chess}
            myUid={myUid}
            boardTheme={roomSettings?.boardTheme}
            lastAction={chess?.lastAction || arcade?.lastAction || 'Tap a piece to see legal moves.'}
            isMyTurn={isMyTurn}
            myColor={myChessColor}
            activeTurnColor={activeChessColor}
            busy={busy}
            activePlayerName={activePlayer?.username || 'Opponent'}
            onAction={onAction}
          />
        )}
      </section>

      {/* 3. MY PLAYER CARD + COMPACT VOICE / CHAT / EMOTE ROW AT THE BOTTOM */}
      <section className="shrink-0 w-full space-y-1.5 z-20 overflow-visible pb-0.5">
        {mePlayer && (
          <div className="overflow-visible">
            <PortraitPlayerCard
              player={mePlayer}
              isTurn={isMyTurn}
              turnProgress={isMyTurn ? turnProgress : 0}
              turnSecondsLeft={isMyTurn ? turnSecondsLeft : undefined}
              accentColor={getAccentForPlayer(
                mePlayer,
                Math.max(0, players.findIndex((pl) => pl.uid === mePlayer.uid))
              )}
              isMe
              isSpeaking={speakingSet.has(mePlayer.uid)}
              statLabel={getPlayerStat(mePlayer).label}
              statValue={getPlayerStat(mePlayer).value}
            />
          </div>
        )}

        {/* Compact Row: Mic, Speaker, Team/Players Voice + Chat + Emote */}
        <div className="w-full rounded-xl bg-[#0A1324]/95 border border-white/[0.09] px-2 py-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {shellControls.renderVoiceControls(true)}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={shellControls.openChat}
              aria-label="Open match chat"
              className="relative h-8 px-2.5 rounded-lg bg-[#121D30] hover:bg-[#1B2B45] border border-[#2C425E] text-[#E8EEF5] inline-flex items-center gap-1.5 text-[11px] font-bold cursor-pointer active:scale-95"
            >
              <MessageSquare className="w-3.5 h-3.5 text-sky-300" />
              <span>Chat</span>
              {shellControls.unreadChatCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-extrabold flex items-center justify-center">
                  {shellControls.unreadChatCount > 9 ? '9+' : shellControls.unreadChatCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={shellControls.openEmotes}
              aria-label="Send emote"
              className="h-8 px-2.5 rounded-lg bg-[#121D30] hover:bg-[#1B2B45] border border-[#2C425E] text-[#FFE07D] inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer active:scale-95"
            >
              <Smile className="w-3.5 h-3.5 text-amber-300" />
              <span>Emote</span>
            </button>
          </div>
        </div>
      </section>

      {/* BRIEF MATCH INTRO OVERLAY */}
      <MatchIntroOverlay
        visible={showIntro && !isFinished}
        gameTitle={gameTitle}
        subtitle={introSubtitle}
        players={players}
        mode={mode}
        prizePoolCoins={prizePoolCoins}
        onDismiss={() => setShowIntro(false)}
      />

      {/* CELEBRATORY WIN SCREEN WITH CONFETTI & PRIZE BREAKDOWN */}
      <MatchVictoryOverlay
        visible={isFinished}
        gameTitle={gameTitle}
        players={players}
        winnerUid={winnerUid}
        myUid={myUid}
        mode={mode}
        prizePoolCoins={prizePoolCoins}
        payouts={payouts}
        onPlayAgain={onPlayAgain}
        onBackToHub={onBackToHub}
      />
    </div>
  );
}
