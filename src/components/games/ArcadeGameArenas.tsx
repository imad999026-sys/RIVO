import React, { useState } from 'react';
import {
  AlertTriangle,
  Crown,
  Crosshair,
  Fish,
  Flag,
  Flame,
  Shield,
  Sparkles,
  Swords,
  Target,
  Wrench,
  Zap,
} from 'lucide-react';
import type { PlayTogetherGameId } from '../../config/gamesConfig';
import { playGameCue } from '../../lib/sound';
import { RivoAvatar } from '../RivoBrand';

export interface ArcadePlayerInfo {
  uid: string;
  username: string;
  avatarUrl: string;
  score: number;
}

export interface ArcadeGameStateView {
  kind: PlayTogetherGameId;
  round: number;
  maxRounds: number;
  turnIndex: number;
  phase: 'ACTIVE' | 'MEETING' | 'FINISHED';
  lastAction: string;
  winnerUid: string | null;
  /** Game-specific payload synced from server */
  data: Record<string, any>;
}

export function ArcadeGameArenas({
  gameType,
  players,
  state,
  myUid,
  busy,
  onBigMoment,
  onAction,
}: {
  gameType: PlayTogetherGameId;
  players: ArcadePlayerInfo[];
  state: ArcadeGameStateView;
  myUid: string;
  busy: boolean;
  onBigMoment?: (color?: string) => void;
  onAction: (action: string, payload?: Record<string, unknown>) => Promise<void>;
}) {
  const [power, setPower] = useState(74);
  const [angle, setAngle] = useState(0);

  const activePlayer = players[state.turnIndex] || players[0];
  const isMyTurn = activePlayer?.uid === myUid && state.phase !== 'FINISHED';
  const sortedPlayers = [...players].sort((a, b) => b.score - a.score);

  const fireAction = async (
    action: string,
    payload?: Record<string, unknown>,
    burstColor?: string
  ) => {
    if (busy || state.phase === 'FINISHED') return;
    playGameCue('card');
    if (burstColor) {
      onBigMoment?.(burstColor);
    }
    await onAction(action, payload);
  };

  return (
    <div className="space-y-3">
      {/* Live Scoreboard Strip */}
      <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-bold text-[#38B6FF] inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              Round {Math.min(state.round, state.maxRounds)} / {state.maxRounds}
            </span>
          </span>
          <span className="font-bold text-white truncate">
            {state.phase === 'FINISHED'
              ? 'Match Complete'
              : isMyTurn
                ? 'Your Turn!'
                : `${activePlayer?.username || 'Player'}'s Turn`}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {sortedPlayers.map((p, idx) => {
            const active = p.uid === activePlayer?.uid && state.phase !== 'FINISHED';
            return (
              <div
                key={p.uid}
                className={`rounded-xl px-2.5 py-2 border flex items-center justify-between gap-2 ${
                  active
                    ? 'bg-[#087FFF]/20 border-[#38B6FF]'
                    : 'bg-[#0B1220] border-[#24364A]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <RivoAvatar name={p.username} src={p.avatarUrl} size="xs" />
                  <span className="text-[11px] font-bold text-white truncate">
                    {idx === 0 && p.score > 0 ? '👑 ' : ''}
                    {p.username}
                  </span>
                </div>
                <span className="text-xs font-mono-num tabular-nums font-black text-[#F5C542] shrink-0">
                  {p.score}
                </span>
              </div>
            );
          })}
        </div>

        {state.lastAction && (
          <p className="text-xs text-[#CBD5E1] bg-[#070B14] border border-[#1E2E44] rounded-xl px-3 py-2">
            {state.lastAction}
          </p>
        )}
      </div>

      {/* GAME-SPECIFIC INTERACTIVE CONTROLS */}
      {gameType === 'space_traitor' && (
        <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-1.5">
                <Shield className="w-4 h-4 text-[#38BDF8]" />
                <span>
                  {state.data?.roleByUid?.[myUid] === 'TRAITOR'
                    ? 'Secret Role: Space Traitor'
                    : 'Secret Role: Starship Crew'}
                </span>
              </h4>
              <p className="text-[11px] text-[#91A1B5]">
                Ship Integrity: {state.data?.shipIntegrity ?? 100}% · Tasks Done:{' '}
                {state.data?.tasksCompleted ?? 0}/{state.data?.tasksGoal ?? 6}
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-[#087FFF]/20 border border-[#38B6FF]/40 text-[11px] font-bold text-[#38B6FF]">
              {state.phase === 'MEETING' ? 'Vote Now' : 'Deck Active'}
            </span>
          </div>

          {state.phase === 'MEETING' ? (
            <div className="grid grid-cols-2 gap-2">
              {players.map((p) => (
                <button
                  key={p.uid}
                  type="button"
                  disabled={busy}
                  onClick={() => void fireAction('VOTE', { targetUid: p.uid }, '#EF4444')}
                  className="min-h-[46px] px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/40 text-xs font-bold text-white flex items-center justify-between cursor-pointer active:scale-[0.97]"
                >
                  <span className="truncate">Accuse {p.username}</span>
                  <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
                </button>
              ))}
            </div>
          ) : (
            <div className="grid sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                disabled={busy || !isMyTurn}
                onClick={() => void fireAction('REPAIR_TASK', { station: 'Reactor' }, '#38BDF8')}
                className="min-h-[50px] px-4 rounded-xl rivo-electric-gradient hover:brightness-110 disabled:opacity-45 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
              >
                <Wrench className="w-4 h-4" />
                <span>Repair Ship (+20)</span>
              </button>
              <button
                type="button"
                disabled={busy || !isMyTurn}
                onClick={() => void fireAction('SCAN_CREW', {}, '#34D399')}
                className="min-h-[50px] px-4 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 disabled:opacity-45 text-emerald-200 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
              >
                <Crosshair className="w-4 h-4" />
                <span>Scan Suspect</span>
              </button>
              <button
                type="button"
                disabled={busy || !isMyTurn}
                onClick={() => void fireAction('CALL_MEETING', {}, '#EF4444')}
                className="min-h-[50px] px-4 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 disabled:opacity-45 text-rose-200 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
              >
                <AlertTriangle className="w-4 h-4" />
                <span>Emergency Vote</span>
              </button>
            </div>
          )}
        </div>
      )}

      {gameType === 'carrom_adda' && (
        <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-[#F5C542]">
              Coins Remaining: {state.data?.coinsLeft ?? 9} · Queen:{' '}
              {state.data?.queenPocketed ? 'Pocketed' : 'On Board'}
            </span>
            <span className="font-mono-num text-[#CBD5E1]">Power {power}%</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="text-[11px] font-bold text-[#91A1B5] space-y-1">
              <span>Aim Angle ({angle}°)</span>
              <input
                type="range"
                min={-45}
                max={45}
                value={angle}
                onChange={(e) => setAngle(Number(e.target.value))}
                className="w-full accent-[#F5C542]"
              />
            </label>
            <label className="text-[11px] font-bold text-[#91A1B5] space-y-1">
              <span>Strike Power ({power}%)</span>
              <input
                type="range"
                min={25}
                max={100}
                value={power}
                onChange={(e) => setPower(Number(e.target.value))}
                className="w-full accent-[#38B6FF]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('STRIKE', { angle, power, target: 'COIN' }, '#F5C542')}
              className="min-h-[48px] rounded-xl rivo-electric-gradient hover:brightness-110 disabled:opacity-45 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
            >
              <Target className="w-4 h-4" />
              <span>Strike Coin</span>
            </button>
            <button
              type="button"
              disabled={busy || !isMyTurn || Boolean(state.data?.queenPocketed)}
              onClick={() => void fireAction('STRIKE', { angle, power, target: 'QUEEN' }, '#E11D48')}
              className="min-h-[48px] rounded-xl bg-rose-500/25 hover:bg-rose-500/35 border border-rose-400/50 disabled:opacity-45 text-rose-100 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
            >
              <Crown className="w-4 h-4 text-[#F5C542]" />
              <span>Aim Red Queen (+50)</span>
            </button>
          </div>
        </div>
      )}

      {gameType === 'pool_8ball' && (
        <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-emerald-300">
              Balls Left: {state.data?.ballsLeft ?? 7} · 8-Ball:{' '}
              {state.data?.eightBallUnlocked ? 'Unlocked!' : 'Locked'}
            </span>
            <span className="font-mono-num text-[#CBD5E1]">Cue Power {power}%</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="text-[11px] font-bold text-[#91A1B5] space-y-1">
              <span>Cue Aim ({angle}°)</span>
              <input
                type="range"
                min={-40}
                max={40}
                value={angle}
                onChange={(e) => setAngle(Number(e.target.value))}
                className="w-full accent-emerald-400"
              />
            </label>
            <label className="text-[11px] font-bold text-[#91A1B5] space-y-1">
              <span>Shot Power ({power}%)</span>
              <input
                type="range"
                min={30}
                max={100}
                value={power}
                onChange={(e) => setPower(Number(e.target.value))}
                className="w-full accent-[#38B6FF]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('SHOOT', { angle, power, shotType: 'CLEAN' }, '#34D399')}
              className="min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-[#052E16] text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
            >
              <Crosshair className="w-4 h-4" />
              <span>Pocket Shot</span>
            </button>
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('SHOOT', { angle, power, shotType: 'BANK' }, '#F5C542')}
              className="min-h-[48px] rounded-xl rivo-electric-gradient hover:brightness-110 disabled:opacity-45 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
            >
              <Zap className="w-4 h-4" />
              <span>Power Bank (+35)</span>
            </button>
          </div>
        </div>
      )}

      {gameType === 'chess_duel' && (
        <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-[#38B6FF]">
              Material Advantage · Tactical Rapid Duel
            </span>
            <span className="font-mono-num text-[#F5C542]">
              Moves Played: {state.data?.movesCount ?? 0}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('CHESS_MOVE', { tactic: 'DEVELOP' }, '#38BDF8')}
              className="min-h-[50px] px-3 rounded-xl bg-[#0B1220] hover:bg-[#17253B] border border-[#38B6FF]/40 disabled:opacity-45 text-white text-xs font-bold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.97]"
            >
              <Shield className="w-4 h-4 text-[#38BDF8]" />
              <span>Center Control</span>
            </button>
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('CHESS_MOVE', { tactic: 'FORK' }, '#F5C542')}
              className="min-h-[50px] px-3 rounded-xl rivo-electric-gradient hover:brightness-110 disabled:opacity-45 text-white text-xs font-extrabold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.97]"
            >
              <Swords className="w-4 h-4" />
              <span>Knight Fork</span>
            </button>
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('CHESS_MOVE', { tactic: 'CHECK' }, '#EC4899')}
              className="min-h-[50px] px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 disabled:opacity-45 text-amber-200 text-xs font-extrabold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.97]"
            >
              <Crown className="w-4 h-4 text-[#F5C542]" />
              <span>Royal Check</span>
            </button>
          </div>
        </div>
      )}

      {gameType === 'lucky_fishing' && (
        <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-cyan-300">
              Latest Catch: {state.data?.lastCatch || 'Cast your line!'}
            </span>
            <span className="font-mono-num text-[#F5C542]">
              Casts Left: {Math.max(0, state.maxRounds - state.round + 1)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('CAST', { depth: 'REEF' }, '#38BDF8')}
              className="min-h-[50px] rounded-xl rivo-electric-gradient hover:brightness-110 disabled:opacity-45 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
            >
              <Fish className="w-4 h-4" />
              <span>Cast Shallow Reef</span>
            </button>
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('CAST', { depth: 'DEEP_GOLD' }, '#F5C542')}
              className="min-h-[50px] rounded-xl bg-amber-500/25 hover:bg-amber-500/35 border border-amber-400/50 disabled:opacity-45 text-amber-100 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
            >
              <Sparkles className="w-4 h-4 text-[#F5C542]" />
              <span>Deep Golden Lure</span>
            </button>
          </div>
        </div>
      )}

      {gameType === 'kart_smash' && (
        <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-orange-300 flex items-center gap-1">
              <Flag className="w-3.5 h-3.5" />
              <span>Voxel Skyway · 3 Laps</span>
            </span>
            <span className="font-mono-num text-[#F5C542]">
              Turbo Ready
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('RACE_MOVE', { maneuver: 'DRIFT' }, '#38BDF8')}
              className="min-h-[50px] px-3 rounded-xl bg-[#0B1220] hover:bg-[#17253B] border border-[#38B6FF]/40 disabled:opacity-45 text-white text-xs font-bold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.97]"
            >
              <Zap className="w-4 h-4 text-[#38BDF8]" />
              <span>Apex Drift</span>
            </button>
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('RACE_MOVE', { maneuver: 'BOOST' }, '#F97316')}
              className="min-h-[50px] px-3 rounded-xl rivo-electric-gradient hover:brightness-110 disabled:opacity-45 text-white text-xs font-extrabold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.97]"
            >
              <Flame className="w-4 h-4 text-[#FFE07D]" />
              <span>Nitro Boost</span>
            </button>
            <button
              type="button"
              disabled={busy || !isMyTurn}
              onClick={() => void fireAction('RACE_MOVE', { maneuver: 'SMASH' }, '#EC4899')}
              className="min-h-[50px] px-3 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 disabled:opacity-45 text-rose-100 text-xs font-extrabold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.97]"
            >
              <Sparkles className="w-4 h-4 text-rose-300" />
              <span>Star Smash</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
