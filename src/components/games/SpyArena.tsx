import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  MessageSquare,
  Send,
  ShieldAlert,
  Skull,
  Vote,
} from 'lucide-react';
import { playGameCue, triggerHaptic } from '../../lib/sound';
import { RivoAvatar } from '../RivoBrand';
import type { LiveGameSession } from './types';

interface SpyArenaProps {
  session: LiveGameSession;
  currentUid: string;
  busy: boolean;
  onAction: (payload: Record<string, unknown>) => Promise<void>;
  onOpenUserProfile: (uid: string) => void;
}

export function SpyArena({
  session,
  currentUid,
  busy,
  onAction,
  onOpenUserProfile,
}: SpyArenaProps) {
  const spy = session.spy!;
  const [wordVisible, setWordVisible] = useState(true);
  const [clueInput, setClueInput] = useState('');
  const [selectedSuspect, setSelectedSuspect] = useState<string | null>(null);
  const [localWarn, setLocalWarn] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(spy.phaseDurationSec || 60);

  const isEliminated = spy.eliminatedUids.includes(currentUid);
  const myClueSubmitted = spy.clues.some(
    (c) => c.round === spy.round && c.uid === currentUid
  );
  const alivePlayers = session.players.filter(
    (p) => !spy.eliminatedUids.includes(p.uid)
  );
  const roundClues = spy.clues.filter((c) => c.round === spy.round);

  // Live synced phase countdown timer
  useEffect(() => {
    const duration = spy.phaseDurationSec || (spy.phase === 'VOTE' ? 45 : 60);
    const startedMs = spy.phaseStartedAt ? Date.parse(spy.phaseStartedAt) : Date.now();

    const updateTimer = () => {
      const elapsedSec = Math.max(0, Math.floor((Date.now() - startedMs) / 1000));
      setSecondsLeft(Math.max(0, duration - elapsedSec));
    };

    updateTimer();
    if (spy.phase === 'FINISHED') return;
    const id = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(id);
  }, [spy.phase, spy.round, spy.phaseStartedAt, spy.phaseDurationSec]);

  // Play reveal sound on elimination or finale
  useEffect(() => {
    if (spy.lastEliminated || spy.revealedSpyUid) {
      playGameCue('reveal');
      triggerHaptic(22);
    }
  }, [spy.lastEliminated?.uid, spy.revealedSpyUid]);

  const handleSubmitClue = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalWarn(null);
    const text = clueInput.trim();
    if (!text) return;
    if (spy.myWord && text.toLowerCase().includes(spy.myWord.toLowerCase())) {
      setLocalWarn('Your clue cannot contain your secret word verbatim.');
      return;
    }
    playGameCue('move');
    triggerHaptic(14);
    await onAction({ type: 'CLUE', clue: text });
    setClueInput('');
  };

  const handleCastVote = async (targetUid: string) => {
    if (busy || spy.hasVoted || isEliminated) return;
    setSelectedSuspect(targetUid);
    playGameCue('card');
    triggerHaptic(18);
    await onAction({ type: 'VOTE', targetUid });
  };

  const duration = spy.phaseDurationSec || (spy.phase === 'VOTE' ? 45 : 60);
  const timerPct = Math.max(0, Math.min(100, Math.round((secondsLeft / duration) * 100)));
  const revealedSpyPlayer = spy.revealedSpyUid
    ? session.players.find((p) => p.uid === spy.revealedSpyUid)
    : null;

  return (
    <div className="space-y-4">
      {/* Round & Live Countdown Timer Strip */}
      <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="px-2.5 py-1 rounded-lg bg-[#087FFF]/20 border border-[#38B6FF]/40 text-xs font-bold text-[#38B6FF] font-mono-num">
              ROUND {spy.round}
            </span>
            <span className="text-xs font-bold uppercase tracking-wider text-white">
              {spy.phase === 'CLUE'
                ? 'Discussion & Clue Phase'
                : spy.phase === 'VOTE'
                  ? 'Elimination Vote Phase'
                  : 'Identity Revealed'}
            </span>
          </div>

          {spy.phase !== 'FINISHED' && (
            <div className="flex items-center gap-1.5 font-mono-num text-sm font-bold text-white">
              <Clock
                className={`w-4 h-4 ${
                  secondsLeft <= 10 ? 'text-rose-400 animate-pulse' : 'text-[#38B6FF]'
                }`}
              />
              <span className={secondsLeft <= 10 ? 'text-rose-400' : 'text-white'}>
                00:{String(secondsLeft).padStart(2, '0')}
              </span>
            </div>
          )}
        </div>

        {spy.phase !== 'FINISHED' && (
          <div className="h-1.5 w-full rounded-full bg-[#070A10] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                secondsLeft <= 10
                  ? 'bg-gradient-to-r from-rose-500 to-amber-400'
                  : 'bg-gradient-to-r from-[#087FFF] to-[#38B6FF]'
              }`}
              style={{ width: `${timerPct}%` }}
            />
          </div>
        )}

        <p className="text-xs text-[#C7D0DA]">{spy.lastAnnouncement}</p>
      </div>

      {/* Top Grid: Secret Word Card + Spy Reveal Banner */}
      <div className="grid md:grid-cols-12 gap-4">
        {/* Tap-to-Hide Secret Word Card */}
        <div className="md:col-span-5 rounded-2xl bg-gradient-to-br from-[#12223B] via-[#0E1828] to-[#0A101B] border border-[#38B6FF]/40 p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#38B6FF]">
              Classified Dossier
            </span>
            <button
              type="button"
              onClick={() => setWordVisible((v) => !v)}
              className="min-h-[32px] px-2.5 rounded-lg bg-[#0B121F] border border-[#24364A] text-[11px] font-semibold text-[#C7D0DA] hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              {wordVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{wordVisible ? 'Hide Word' : 'Reveal Word'}</span>
            </button>
          </div>

          <div className="py-3 text-center rounded-xl bg-[#070B12]/80 border border-[#24364A]">
            <p className="text-[10px] uppercase tracking-widest text-[#91A1B5]">
              Your Secret Word
            </p>
            <p className="text-2xl font-black tracking-wide text-white mt-1.5">
              {wordVisible ? spy.myWord : '••••••••'}
            </p>
          </div>

          <p className="text-[11px] text-[#91A1B5] leading-relaxed">
            {isEliminated
              ? 'You have been eliminated. Watch the remaining agents deduce the Spy.'
              : 'Give a subtle clue so fellow Civilians trust you—without helping the Spy guess the real word.'}
          </p>
        </div>

        {/* Suspects Grid (Also handles Voting in VOTE phase) */}
        <div className="md:col-span-7 rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-white">
              Agents ({alivePlayers.length}/{session.players.length} Active)
            </h4>
            {spy.phase === 'VOTE' && (
              <span className="text-xs font-mono-num text-[#38B6FF]">
                Votes: {spy.votesCount}/{alivePlayers.length}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {session.players.map((p) => {
              const out = spy.eliminatedUids.includes(p.uid);
              const isMe = p.uid === currentUid;
              const isRevealedSpy = spy.revealedSpyUid === p.uid;
              const gaveClue = roundClues.some((c) => c.uid === p.uid);
              const canVoteTarget =
                spy.phase === 'VOTE' && !out && !isMe && !isEliminated && !spy.hasVoted;

              return (
                <div
                  key={p.uid}
                  className={`rounded-xl p-3 border transition-all flex flex-col justify-between gap-2 ${
                    isRevealedSpy
                      ? 'bg-rose-500/15 border-rose-400 shadow-[0_0_16px_rgba(244,63,94,0.3)]'
                      : out
                        ? 'bg-[#080C14] border-[#24364A]/50 opacity-55'
                        : selectedSuspect === p.uid
                          ? 'bg-[#0F2442] border-[#38B6FF]'
                          : 'bg-[#0D1522] border-[#24364A]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={p.isBot}
                      onClick={() => !p.isBot && onOpenUserProfile(p.uid)}
                      className={`flex items-center gap-2 min-w-0 text-left ${
                        p.isBot ? 'cursor-default' : 'cursor-pointer group'
                      }`}
                    >
                      <RivoAvatar name={p.username} size="xs" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate group-hover:text-[#38B6FF]">
                          {p.username}
                          {isMe ? ' (You)' : ''}
                        </p>
                        <p className="text-[10px] text-[#91A1B5]">
                          {isRevealedSpy
                            ? 'UNDERCOVER SPY'
                            : out
                              ? 'Eliminated'
                              : gaveClue
                                ? 'Clue submitted'
                                : 'Active agent'}
                        </p>
                      </div>
                    </button>

                    {out ? (
                      <Skull className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    ) : gaveClue ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : null}
                  </div>

                  {canVoteTarget && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleCastVote(p.uid)}
                      className="w-full min-h-[34px] rounded-lg bg-rose-500/20 hover:bg-rose-500 border border-rose-400/50 text-rose-100 hover:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Vote className="w-3.5 h-3.5" />
                      <span>Vote Suspect</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Round Elimination or Final Spy Reveal Animation Banner */}
      {(spy.revealedWords || spy.lastEliminated) && (
        <div
          className={`rounded-2xl p-4 border ${
            spy.revealedWords
              ? 'bg-gradient-to-r from-rose-950/70 via-[#111A28] to-[#0E2440] border-rose-400/60 shadow-[0_0_25px_rgba(244,63,94,0.22)]'
              : 'bg-[#0F1B2E] border-[#38B6FF]/40'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-400/40 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5 text-rose-300" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-rose-300">
                  {spy.revealedWords ? 'Spy Identity Unmasked' : `Round ${spy.lastEliminated?.round} Result`}
                </p>
                <p className="text-sm font-semibold text-white mt-0.5">
                  {spy.revealedWords
                    ? `${revealedSpyPlayer?.username || 'Agent'} was the Undercover Spy`
                    : `${spy.lastEliminated?.username} was eliminated (${
                        spy.lastEliminated?.wasSpy ? 'THE SPY!' : 'Civilian'
                      })`}
                </p>
              </div>
            </div>

            {spy.revealedWords && (
              <div className="flex items-center gap-3 text-xs">
                <div className="px-3 py-1.5 rounded-xl bg-[#070B12] border border-[#24364A]">
                  <span className="text-[#91A1B5]">Civilian: </span>
                  <span className="font-bold text-[#38B6FF]">{spy.revealedWords.civilian}</span>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-[#070B12] border border-rose-400/40">
                  <span className="text-[#91A1B5]">Spy: </span>
                  <span className="font-bold text-rose-300">{spy.revealedWords.spy}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Discussion & Clue Transcript + Input */}
      <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-semibold text-white inline-flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[#38B6FF]" />
            <span>Clue Transcript</span>
          </h4>
          <span className="text-xs text-[#91A1B5] font-mono-num">
            {roundClues.length}/{alivePlayers.length} this round
          </span>
        </div>

        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
          {spy.clues.length === 0 ? (
            <p className="text-xs text-[#91A1B5] py-2">
              Waiting for Round 1 clues from all agents...
            </p>
          ) : (
            spy.clues.map((c, idx) => (
              <div
                key={`${c.round}_${c.uid}_${idx}`}
                className="rounded-xl bg-[#0B121F] border border-[#24364A]/80 px-3.5 py-2.5 flex items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#38B6FF]">
                    {c.username}
                    {c.uid === currentUid ? ' (You)' : ''}
                  </p>
                  <p className="text-sm text-white mt-0.5">{c.clue}</p>
                </div>
                <span className="text-[10px] font-mono-num text-[#91A1B5] shrink-0">
                  R{c.round}
                </span>
              </div>
            ))
          )}
        </div>

        {/* Clue Submission Form */}
        {spy.phase === 'CLUE' && !isEliminated && !myClueSubmitted && (
          <form onSubmit={handleSubmitClue} className="space-y-2 pt-1">
            {localWarn && (
              <p className="text-xs text-amber-300">{localWarn}</p>
            )}
            <div className="flex gap-2">
              <input
                type="text"
                value={clueInput}
                onChange={(e) => setClueInput(e.target.value)}
                maxLength={100}
                placeholder="Write a subtle 1-line clue describing your word..."
                className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#070B12] border border-[#24364A] focus:border-[#087FFF] text-sm text-white placeholder-[#91A1B5]/70 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || !clueInput.trim()}
                className="min-h-[44px] px-4 rounded-xl rivo-electric-gradient hover:brightness-110 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Submit</span>
              </button>
            </div>
          </form>
        )}

        {spy.phase === 'VOTE' && spy.hasVoted && (
          <p className="text-xs text-emerald-300 font-medium">
            Your vote has been locked in. Waiting for remaining agents...
          </p>
        )}
      </div>
    </div>
  );
}
