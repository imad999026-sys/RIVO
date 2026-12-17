import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  CheckCircle2,
  Compass,
  Fish,
  Gem,
  HelpCircle,
  KeyRound,
  Lock,
  MessageSquare,
  Radar,
  Send,
  ShieldAlert,
  Sparkles,
  Wrench,
  Zap,
} from 'lucide-react';
import { RivoAvatar } from '../RivoBrand';
import type { LiveGameSession } from './types';

interface ArenaProps {
  session: LiveGameSession;
  myUid: string;
  onAction: (action: Record<string, unknown>) => Promise<void>;
  busy: boolean;
}

// ============================================================================
// 1. SPACE MAFIA ARENA (Featured Hero Game — 2 to 4 Real Players)
// ============================================================================
export function SpaceMafiaArena({ session, myUid, onAction, busy }: ArenaProps) {
  const sm = session.spaceMafia;
  const [chatText, setChatText] = useState('');
  if (!sm) return null;

  const isEliminated = sm.eliminatedUids.includes(myUid);
  const isImpostor = sm.myRole === 'IMPOSTOR';
  const myDone = sm.completedTasksByUid[myUid] || [];
  const alivePlayers = session.players.filter((p) => !sm.eliminatedUids.includes(p.uid));

  return (
    <div className="space-y-4">
      {/* Secret Role Banner & Announcement */}
      <div
        className={`rounded-2xl p-4 border flex flex-wrap items-center justify-between gap-3 ${
          isImpostor
            ? 'bg-gradient-to-r from-[#3B0A1A] via-[#260B22] to-[#140A1E] border-rose-500/60'
            : 'bg-gradient-to-r from-[#0B2342] via-[#101C36] to-[#0B1528] border-[#38B6FF]/55'
        }`}
      >
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <span
              className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${
                isImpostor
                  ? 'bg-rose-500/25 text-rose-200 border border-rose-400/50'
                  : 'bg-[#087FFF]/25 text-[#7DD3FC] border border-[#38B6FF]/50'
              }`}
            >
              {isImpostor ? 'IMPOSTOR' : 'CREWMATE'}
            </span>
            <span className="text-xs font-mono-num text-[#C7D0DA]">
              Round {sm.round} · Phase: {sm.phase}
            </span>
          </div>
          <p className="text-xs sm:text-sm font-semibold text-white">{sm.lastAnnouncement}</p>
        </div>

        {sm.phase === 'TASKS' && !isEliminated && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void onAction({ type: 'EMERGENCY_MEETING' })}
            className="min-h-[38px] px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#120A04] text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <AlertTriangle className="w-4 h-4" />
            <span>Emergency Meeting</span>
          </button>
        )}
      </div>

      {sm.sabotageActive && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-400/60 px-4 py-2.5 flex items-center gap-2 text-xs font-bold text-rose-200 animate-pulse">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>
            SABOTAGE ALERT on {sm.sabotageStation?.toUpperCase()}! Crewmates calibrate it or call an Emergency Meeting!
          </span>
        </div>
      )}

      {sm.phase === 'TASKS' ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-[#91A1B5]">
            <span>
              {isImpostor
                ? 'Blend in by inspecting stations or trigger a Sabotage to seize the ship.'
                : `Calibrate ${sm.tasksTargetPerCrew} stations to win (${myDone.length}/${sm.tasksTargetPerCrew} complete).`}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {sm.stations.map((st) => {
              const completed = myDone.includes(st.id);
              const isSabotaged = sm.sabotageActive && sm.sabotageStation === st.id;
              return (
                <div
                  key={st.id}
                  className={`rounded-2xl p-4 border flex flex-col justify-between gap-3 ${
                    isSabotaged
                      ? 'bg-rose-950/50 border-rose-400'
                      : completed
                        ? 'bg-emerald-950/30 border-emerald-500/50'
                        : 'bg-[#0C1425] border-[#24364A]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-white">{st.label}</p>
                      {completed && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                    </div>
                    <p className="text-[11px] text-[#91A1B5] mt-1">{st.desc}</p>
                  </div>

                  {!isEliminated && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy || completed}
                        onClick={() => void onAction({ type: 'COMPLETE_TASK', stationId: st.id })}
                        className="flex-1 min-h-[36px] px-3 rounded-xl rivo-electric-gradient disabled:opacity-45 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        <span>{completed ? 'Done' : isSabotaged ? 'Repair Now' : 'Calibrate'}</span>
                      </button>
                      {isImpostor && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onAction({ type: 'SABOTAGE', stationId: st.id })}
                          className="min-h-[36px] px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                        >
                          Sabotage
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-4">
          {/* Voting Panel */}
          <div className="lg:col-span-7 rounded-2xl bg-[#0C1425] border border-[#24364A] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-white">Emergency Council Vote</h4>
              <span className="text-xs font-mono-num text-[#F5C451]">
                {sm.votesCount}/{alivePlayers.length} Voted
              </span>
            </div>

            <div className="grid sm:grid-cols-2 gap-2.5">
              {alivePlayers.map((p) => (
                <button
                  key={p.uid}
                  type="button"
                  disabled={busy || isEliminated || sm.hasVoted}
                  onClick={() => void onAction({ type: 'VOTE', targetUid: p.uid })}
                  className="p-3 rounded-xl bg-[#111B30] hover:bg-[#192844] border border-[#24364A] hover:border-rose-400/70 flex items-center justify-between gap-2 text-left disabled:opacity-50 cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <RivoAvatar src={p.avatarUrl} name={p.username} frameId={p.frameId} size="sm" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{p.username}</p>
                      <p className="text-[10px] text-[#91A1B5] font-mono-num">
                        Tasks: {(sm.completedTasksByUid[p.uid] || []).length}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-rose-300 shrink-0">Vote</span>
                </button>
              ))}
            </div>

            {!isEliminated && !sm.hasVoted && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onAction({ type: 'VOTE', targetUid: 'SKIP' })}
                className="w-full min-h-[38px] rounded-xl bg-[#162238] hover:bg-[#1E2E4A] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] cursor-pointer"
              >
                Skip Vote
              </button>
            )}
            {sm.hasVoted && (
              <p className="text-xs text-emerald-300 font-semibold text-center">
                Your vote is locked in. Waiting for other crewmates...
              </p>
            )}
          </div>

          {/* Live Meeting Chat */}
          <div className="lg:col-span-5 rounded-2xl bg-[#0C1425] border border-[#24364A] p-4 flex flex-col justify-between gap-3">
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-[#C7D0DA] flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-[#38B6FF]" />
                <span>Meeting Discussion</span>
              </h4>
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {sm.meetingMessages.length === 0 ? (
                  <p className="text-[11px] text-[#91A1B5]">Share clues and call out suspects!</p>
                ) : (
                  sm.meetingMessages.map((m, idx) => (
                    <div key={idx} className="rounded-lg bg-[#080E1B] px-2.5 py-1.5 text-xs">
                      <span className="font-bold text-[#38B6FF]">{m.username}: </span>
                      <span className="text-[#E8EEF5]">{m.text}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {!isEliminated && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!chatText.trim()) return;
                  const txt = chatText.trim();
                  setChatText('');
                  await onAction({ type: 'CHAT', text: txt });
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  maxLength={140}
                  placeholder="Type your accusation..."
                  className="flex-1 h-9 px-3 rounded-xl bg-[#070B14] border border-[#24364A] text-xs text-white focus:outline-none focus:border-[#087FFF]"
                />
                <button
                  type="submit"
                  disabled={busy || !chatText.trim()}
                  className="h-9 px-3 rounded-xl rivo-electric-gradient text-white cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 2. TREASURE RUSH ARENA (5x5 Expedition Grid — 2 to 4 Real Players)
// ============================================================================
export function TreasureRushArena({ session, myUid, onAction, busy }: ArenaProps) {
  const tr = session.treasureRush;
  const [radarRow, setRadarRow] = useState(0);
  if (!tr) return null;

  const activePlayer = session.players[tr.turnIndex];
  const isMyTurn = activePlayer?.uid === myUid && session.status === 'PLAYING';

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-[#0D1628] border border-[#F5C451]/40 p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold text-[#FCE3A1] flex items-center gap-1.5">
            <Compass className="w-4 h-4 text-[#F5C451]" />
            <span>
              {isMyTurn ? 'YOUR TURN — Pick a tile to dig!' : `${activePlayer?.username}'s Turn`}
            </span>
          </p>
          <p className="text-xs text-[#C7D0DA] mt-0.5">{tr.lastAnnouncement}</p>
        </div>
        <span className="px-3 py-1 rounded-xl bg-[#1A2642] border border-[#38B6FF]/40 text-xs font-mono-num font-bold text-white">
          {tr.turnsRemaining} Digs Left
        </span>
      </div>

      {/* Sonar Radar Helper */}
      <div className="rounded-xl bg-[#0C1425] border border-[#24364A] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <Radar className="w-4 h-4 text-[#38B6FF]" />
          {tr.myRadarHint ? (
            <span className="text-emerald-300 font-semibold">{tr.myRadarHint}</span>
          ) : (
            <span className="text-[#91A1B5]">1× Sonar Radar Scan available per match</span>
          )}
        </div>
        {!tr.myRadarUsed && session.status === 'PLAYING' && (
          <div className="flex items-center gap-1.5">
            <select
              value={radarRow}
              onChange={(e) => setRadarRow(Number(e.target.value))}
              className="h-8 px-2 rounded-lg bg-[#070A10] border border-[#24364A] text-xs text-white"
            >
              {[0, 1, 2, 3, 4].map((r) => (
                <option key={r} value={r}>
                  Row {r + 1}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onAction({ type: 'RADAR_SCAN', row: radarRow })}
              className="h-8 px-3 rounded-lg bg-[#087FFF] text-white text-xs font-bold cursor-pointer"
            >
              Scan Row
            </button>
          </div>
        )}
      </div>

      {/* 5x5 Tile Grid */}
      <div className="grid grid-cols-5 gap-2 max-w-md mx-auto">
        {tr.tiles.map((tile) => {
          const styleByKind =
            tile.kind === 'DIAMOND'
              ? 'bg-gradient-to-br from-sky-500/35 to-indigo-600/40 border-sky-400 text-sky-200'
              : tile.kind === 'GOLD'
                ? 'bg-gradient-to-br from-amber-500/35 to-yellow-600/35 border-[#F5C451] text-[#FCE3A1]'
                : tile.kind === 'GEM'
                  ? 'bg-purple-600/30 border-purple-400 text-purple-200'
                  : tile.kind === 'COIN'
                    ? 'bg-emerald-600/25 border-emerald-400/70 text-emerald-200'
                    : tile.kind === 'TRAP'
                      ? 'bg-rose-900/45 border-rose-500 text-rose-200'
                      : 'bg-[#121D34] hover:bg-[#1B2B4B] border-[#293E5E] text-[#91A1B5]';
          return (
            <button
              key={tile.index}
              type="button"
              disabled={busy || !isMyTurn || tile.revealed}
              onClick={() => void onAction({ type: 'DIG', tileIndex: tile.index })}
              className={`aspect-square rounded-xl border flex flex-col items-center justify-center p-1 text-center transition active:scale-95 ${styleByKind} ${
                !tile.revealed && isMyTurn ? 'cursor-pointer' : 'cursor-default'
              }`}
            >
              {tile.revealed ? (
                <>
                  {tile.kind === 'TRAP' ? (
                    <AlertTriangle className="w-4 h-4 text-rose-300" />
                  ) : (
                    <Gem className="w-4 h-4" />
                  )}
                  <span className="text-[11px] font-mono-num font-black mt-0.5">
                    {tile.points > 0 ? `+${tile.points}` : tile.points}
                  </span>
                </>
              ) : (
                <Sparkles className="w-4 h-4 opacity-50" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================================
// 3. BATTLE QUIZ ARENA (6-Round Live Trivia — 2 to 4 Real Players)
// ============================================================================
export function BattleQuizArena({ session, onAction, busy }: ArenaProps) {
  const bq = session.battleQuiz;
  if (!bq || !bq.question) return null;

  return (
    <div className="space-y-4 max-w-xl mx-auto">
      <div className="rounded-2xl bg-[#0D172B] border border-[#38B6FF]/45 p-4 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="px-2 py-0.5 rounded bg-[#087FFF]/25 border border-[#38B6FF]/50 text-[#7DD3FC] font-bold">
            {bq.question.category}
          </span>
          <span className="font-mono-num font-bold text-[#F5C451]">
            Question {bq.round} / {bq.totalRounds}
          </span>
        </div>
        <h3 className="text-base sm:text-lg font-display font-bold text-white leading-snug">
          {bq.question.prompt}
        </h3>
        <p className="text-xs text-[#91A1B5]">{bq.lastAnnouncement}</p>
      </div>

      <div className="grid sm:grid-cols-2 gap-2.5">
        {bq.question.options.map((opt, idx) => {
          const picked = bq.myAnswer?.optionIndex === idx;
          return (
            <button
              key={idx}
              type="button"
              disabled={busy || Boolean(bq.myAnswer)}
              onClick={() => void onAction({ optionIndex: idx })}
              className={`min-h-[54px] px-4 py-3 rounded-2xl border text-left text-sm font-semibold flex items-center justify-between gap-2 transition cursor-pointer ${
                picked
                  ? bq.myAnswer?.isCorrect
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                    : 'bg-rose-500/20 border-rose-400 text-rose-200'
                  : 'bg-[#111A2C] hover:bg-[#192844] border-[#24364A] text-white disabled:opacity-55'
              }`}
            >
              <span>
                <span className="font-mono-num text-[#38B6FF] mr-2">
                  {String.fromCharCode(65 + idx)}.
                </span>
                {opt}
              </span>
              {picked && (
                <span className="text-xs font-mono-num font-bold">
                  {bq.myAnswer?.isCorrect ? `+${bq.myAnswer.pointsAwarded}` : '0'}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="text-center text-xs text-[#91A1B5] flex items-center justify-center gap-1.5">
        <HelpCircle className="w-3.5 h-3.5 text-[#38B6FF]" />
        <span>
          {bq.answeredUids.length}/{session.players.length} players answered this round
        </span>
      </div>
    </div>
  );
}

// ============================================================================
// 4. LUCKY CATCH ARENA (Precision Fishing Bar — 2 to 4 Real Players)
// ============================================================================
export function LuckyCatchArena({ session, onAction, busy }: ArenaProps) {
  const lc = session.luckyCatch;
  const [cursor, setCursor] = useState(10);

  useEffect(() => {
    if (!lc || lc.myCast || session.status !== 'PLAYING') return;
    let frameId = 0;
    const start = performance.now();
    const speed = 0.085 + lc.round * 0.015;
    const tick = (now: number) => {
      const elapsed = now - start;
      const wave = (Math.sin(elapsed * speed * 0.04) + 1) * 50;
      setCursor(Math.round(wave * 10) / 10);
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [lc?.round, lc?.myCast, session.status]);

  if (!lc) return null;

  const zoneLeft = Math.max(0, lc.targetCenter - lc.zoneWidth);
  const zoneW = Math.min(100 - zoneLeft, lc.zoneWidth * 2);

  return (
    <div className="space-y-5 max-w-xl mx-auto">
      <div className="rounded-2xl bg-gradient-to-br from-[#0B223C] to-[#0B1426] border border-sky-400/45 p-4 text-center space-y-1.5">
        <p className="text-xs font-mono-num font-bold text-[#38B6FF]">
          Round {lc.round} / {lc.totalRounds} · Target Catch
        </p>
        <h3 className="text-xl font-display font-extrabold text-[#FCE3A1] flex items-center justify-center gap-2">
          <Fish className="w-5 h-5 text-[#F5C451]" />
          <span>{lc.fishName}</span>
          <span className="text-sm font-mono-num text-emerald-300">(+{lc.fishMaxPoints} pts)</span>
        </h3>
        <p className="text-xs text-[#C7D0DA]">{lc.lastAnnouncement}</p>
      </div>

      {/* Live Oscillating Precision Gauge */}
      <div className="rounded-2xl bg-[#09111E] border border-[#24364A] p-5 space-y-4">
        <div className="relative h-10 rounded-full bg-[#111D33] border border-[#24364A] overflow-hidden">
          <div
            className="absolute inset-y-0 bg-gradient-to-r from-[#F5C451]/40 via-[#F5C451]/85 to-[#F5C451]/40 border-x-2 border-[#FCE3A1]"
            style={{ left: `${zoneLeft}%`, width: `${zoneW}%` }}
          />
          <div
            className="absolute top-0 bottom-0 w-2 rounded-full bg-white shadow-[0_0_16px_#38B6FF]"
            style={{ left: `calc(${lc.myCast ? lc.myCast.value : cursor}% - 4px)` }}
          />
        </div>

        {lc.myCast ? (
          <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/45 p-3 text-center">
            <p className="text-sm font-bold text-emerald-200">
              {lc.myCast.catchLabel} (+{lc.myCast.points} pts)
            </p>
            <p className="text-[11px] text-[#91A1B5] mt-0.5">
              Waiting for remaining anglers ({lc.castedUids.length}/{session.players.length})...
            </p>
          </div>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void onAction({ value: Math.round(cursor) })}
            className="w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-[#087FFF] via-[#38B6FF] to-[#0EA5E9] text-white text-sm font-black inline-flex items-center justify-center gap-2 shadow-[0_6px_22px_rgba(8,127,255,0.4)] cursor-pointer active:scale-[0.98]"
          >
            <Anchor className="w-4 h-4" />
            <span>CAST LINE NOW!</span>
          </button>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 5. WORD ROYALE ARENA (6-Round Live Scramble — 2 to 4 Real Players)
// ============================================================================
export function WordRoyaleArena({ session, onAction, busy }: ArenaProps) {
  const wr = session.wordRoyale;
  const [guess, setGuess] = useState('');
  if (!wr) return null;

  return (
    <div className="space-y-4 max-w-xl mx-auto">
      <div className="rounded-2xl bg-[#121630] border border-[#A855F7]/45 p-5 text-center space-y-3">
        <div className="flex items-center justify-between text-xs text-[#C7D0DA]">
          <span className="font-mono-num font-bold text-[#F5C451]">
            Round {wr.round} / {wr.totalRounds}
          </span>
          <span>Hint: {wr.hint}</span>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 py-2">
          {wr.scrambled.split('').map((ch, idx) => (
            <span
              key={idx}
              className="w-11 h-12 rounded-xl bg-gradient-to-b from-[#27184A] to-[#150E2D] border border-[#C084FC]/60 text-xl font-display font-black text-white flex items-center justify-center shadow-lg"
            >
              {ch}
            </span>
          ))}
        </div>
        <p className="text-xs text-[#C7D0DA]">{wr.lastAnnouncement}</p>
      </div>

      {wr.hasSolved ? (
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/45 p-3 text-center text-xs text-emerald-200 font-semibold">
          Solved! Waiting for other players to crack this word or host skip.
        </div>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!guess.trim()) return;
            const g = guess.trim();
            await onAction({ guess: g });
            setGuess('');
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={guess}
            onChange={(e) => setGuess(e.target.value.toUpperCase())}
            maxLength={wr.wordLength + 2}
            placeholder={`Type ${wr.wordLength}-letter word...`}
            className="flex-1 h-12 px-4 rounded-xl bg-[#0A1020] border border-[#24364A] text-sm font-mono-num font-bold uppercase tracking-widest text-white focus:outline-none focus:border-[#A855F7]"
          />
          <button
            type="submit"
            disabled={busy || !guess.trim()}
            className="h-12 px-5 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#087FFF] text-white text-xs font-black cursor-pointer"
          >
            Submit
          </button>
        </form>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          disabled={busy}
          onClick={() => void onAction({ type: 'SKIP_ROUND' })}
          className="text-xs text-[#91A1B5] hover:text-white cursor-pointer"
        >
          Skip Round →
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// 6. MYSTERY ESCAPE ARENA (Vault Code-Breaker — 2 to 4 Real Players)
// ============================================================================
export function MysteryEscapeArena({ session, onAction, busy }: ArenaProps) {
  const me = session.mysteryEscape;
  const [digits, setDigits] = useState<string[]>([]);
  if (!me) return null;

  const remaining = Math.max(0, me.maxAttempts - me.myGuesses.length);

  const toggleDigit = (d: string) => {
    if (digits.includes(d)) {
      setDigits((prev) => prev.filter((x) => x !== d));
    } else if (digits.length < 4) {
      setDigits((prev) => [...prev, d]);
    }
  };

  return (
    <div className="space-y-4 max-w-xl mx-auto">
      <div className="rounded-2xl bg-[#0D1628] border border-[#F5C451]/45 p-4 space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-[#FCE3A1] flex items-center gap-1.5">
            <Lock className="w-4 h-4 text-[#F5C451]" />
            <span>Vault Code Breaker (4 unique digits: 1–6)</span>
          </span>
          <span className="font-mono-num text-[#38B6FF] font-bold">
            {remaining} / {me.maxAttempts} Tries Left
          </span>
        </div>
        <p className="text-xs text-[#C7D0DA]">{me.lastAnnouncement}</p>
      </div>

      {/* Current Code Slots */}
      <div className="flex items-center justify-center gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="w-14 h-14 rounded-2xl bg-[#0A1122] border-2 border-[#38B6FF]/55 flex items-center justify-center font-mono-num text-2xl font-black text-white"
          >
            {digits[i] || '•'}
          </div>
        ))}
      </div>

      {/* Keypad 1–6 */}
      <div className="grid grid-cols-6 gap-2">
        {['1', '2', '3', '4', '5', '6'].map((d) => {
          const picked = digits.includes(d);
          return (
            <button
              key={d}
              type="button"
              disabled={busy || remaining <= 0}
              onClick={() => toggleDigit(d)}
              className={`h-12 rounded-xl font-mono-num text-lg font-black border cursor-pointer transition ${
                picked
                  ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                  : 'bg-[#111A2C] hover:bg-[#1B2B49] border-[#24364A] text-white'
              }`}
            >
              {d}
            </button>
          );
        })}
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setDigits([])}
          className="h-11 px-4 rounded-xl bg-[#111A2C] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] cursor-pointer"
        >
          Clear
        </button>
        <button
          type="button"
          disabled={busy || digits.length !== 4 || remaining <= 0}
          onClick={async () => {
            const code = digits.join('');
            await onAction({ code });
            setDigits([]);
          }}
          className="flex-1 h-11 rounded-xl bg-gradient-to-r from-[#F5C451] to-[#D97706] disabled:opacity-45 text-[#110A03] text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <KeyRound className="w-4 h-4" />
          <span>Test Vault Combination</span>
        </button>
      </div>

      {/* Attempt Log */}
      {me.myGuesses.length > 0 && (
        <div className="rounded-xl bg-[#0A101E] border border-[#24364A] p-3 space-y-1.5">
          {me.myGuesses.map((g, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between text-xs py-1 border-b border-[#24364A]/50 last:border-0"
            >
              <span className="font-mono-num font-bold text-white tracking-widest">
                #{idx + 1} · {g.code}
              </span>
              <div className="flex items-center gap-2 font-mono-num text-[11px]">
                <span className="text-emerald-400 font-bold">{g.exact} Exact</span>
                <span className="text-amber-300 font-bold">{g.misplaced} Misplaced</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
