import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FastForward,
  RotateCcw,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  XCircle,
  Zap,
} from 'lucide-react';
import { isGameSoundEnabled, playGameCue, setGameSoundEnabled } from '../../lib/sound';
import { RivoAvatar } from '../RivoBrand';
import { CoinIcon } from '../CoinIcon';

export interface QuizPlayerInfo {
  uid: string;
  username: string;
  avatarUrl: string;
  score: number;
}

export interface QuizStateView {
  totalRounds: number;
  currentRound: number;
  phase: 'QUESTION' | 'REVEAL' | 'FINISHED';
  roundStartedAtMs: number;
  roundDurationMs: number;
  lastSummary: string;
  winnerUid: string | null;
  answeredUids: string[];
  streakByUid?: Record<string, number>;
  category?: string;
  difficulty?: string;
  dailyChallenge?: boolean;
  myAnswer: {
    optionIndex: number;
    isCorrect: boolean;
    pointsEarned: number;
    elapsedMs: number;
  } | null;
  currentQuestion: {
    id: string;
    category: string;
    difficulty?: string;
    prompt: string;
    options: [string, string, string, string];
    correctIndex: number | null;
  } | null;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export function QuizBattleBoard({
  players,
  quiz,
  myUid,
  isHost,
  mode,
  prizePoolCoins,
  winnerName,
  payoutCoins,
  busy,
  hideFinishCard = false,
  onBigMoment,
  onPlayAgain,
  onAnswer,
  onNextRound,
  onExit,
}: {
  players: QuizPlayerInfo[];
  quiz: QuizStateView;
  myUid: string;
  isHost: boolean;
  mode: 'FREE' | 'PAID';
  prizePoolCoins: number;
  winnerName: string | null;
  payoutCoins: number;
  busy: boolean;
  hideFinishCard?: boolean;
  onBigMoment?: (color?: string) => void;
  onPlayAgain?: () => void;
  onAnswer: (optionIndex: number) => Promise<void>;
  onNextRound: () => Promise<void>;
  onExit: () => void;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [soundOn, setSoundOn] = useState(() => isGameSoundEnabled());

  useEffect(() => {
    if (quiz.phase !== 'QUESTION') return;
    const t = window.setInterval(() => setNowMs(Date.now()), 200);
    return () => window.clearInterval(t);
  }, [quiz.phase, quiz.currentRound]);

  const elapsedMs = Math.max(0, nowMs - quiz.roundStartedAtMs);
  const remainingMs = Math.max(0, quiz.roundDurationMs - elapsedMs);
  const remainingSec = Math.ceil(remainingMs / 1000);
  const timerPct = Math.max(0, Math.min(100, (remainingMs / quiz.roundDurationMs) * 100));

  const sortedPlayers = [...players].sort((a, b) => b.score - a.score);
  const q = quiz.currentQuestion;
  const hasAnswered = Boolean(quiz.myAnswer);

  const handleSelectOption = async (idx: number) => {
    if (hasAnswered || quiz.phase !== 'QUESTION' || busy) return;
    playGameCue('card');
    onBigMoment?.('#A855F7');
    await onAnswer(idx);
  };

  const handleNext = async () => {
    if (busy) return;
    playGameCue('reveal');
    onBigMoment?.('#38BDF8');
    await onNextRound();
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setGameSoundEnabled(next);
  };

  if (quiz.phase === 'FINISHED') {
    if (hideFinishCard) {
      return (
        <div className="max-w-lg mx-auto rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-2">
          <p className="text-xs font-bold text-[#91A1B5] uppercase tracking-wider">Final Standings</p>
          {sortedPlayers.map((p, idx) => (
            <div
              key={p.uid}
              className={`rounded-xl px-3.5 py-2 border flex items-center justify-between gap-2 ${
                idx === 0 ? 'bg-[#F5C542]/15 border-[#F5C542]/50' : 'bg-[#0B1220] border-[#24364A]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-6 text-xs font-black font-mono-num text-[#F5C542]">#{idx + 1}</span>
                <RivoAvatar name={p.username} src={p.avatarUrl} size="xs" noRing />
                <span className="text-xs font-bold text-white truncate">
                  {p.username}
                  {p.uid === myUid ? ' (You)' : ''}
                </span>
              </div>
              <span className="text-sm font-black font-mono-num text-[#38B6FF]">{p.score} pts</span>
            </div>
          ))}
        </div>
      );
    }
    return (
      <div className="max-w-lg mx-auto rounded-3xl bg-gradient-to-br from-[#2B1548] via-[#131E34] to-[#0B1220] border border-[#F5C451]/70 p-6 text-center space-y-4 shadow-2xl">
        <div className="w-16 h-16 rounded-2xl bg-[#F5C451]/20 border border-[#F5C451]/60 flex items-center justify-center mx-auto">
          <Trophy className="w-8 h-8 text-[#F5C451]" />
        </div>
        <div className="space-y-1">
          <h3 className="text-xl font-display font-black text-white">
            {winnerName || sortedPlayers[0]?.username} Wins Quiz Battle!
          </h3>
          {payoutCoins > 0 ? (
            <p className="text-sm font-bold text-[#FCE3A1] font-mono-num">
              Prize Pool Credited: +{payoutCoins.toLocaleString()} Coins
            </p>
          ) : (
            <p className="text-xs text-[#C7D0DA]">Final Standings across {quiz.totalRounds} Rounds</p>
          )}
        </div>

        <div className="space-y-2 text-left">
          {sortedPlayers.map((p, idx) => (
            <div
              key={p.uid}
              className={`rounded-xl px-3.5 py-2.5 border flex items-center justify-between gap-2 ${
                idx === 0
                  ? 'bg-[#F5C451]/15 border-[#F5C451]/60'
                  : 'bg-[#111A28] border-[#24364A]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-6 text-xs font-black font-mono-num text-[#F5C451]">#{idx + 1}</span>
                <RivoAvatar name={p.username} src={p.avatarUrl} size="xs" noRing />
                <span className="text-xs font-bold text-white truncate">
                  {p.username}
                  {p.uid === myUid ? ' (You)' : ''}
                </span>
              </div>
              <span className="text-sm font-black font-mono-num text-[#38B6FF]">{p.score} pts</span>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={onExit}
          className="w-full min-h-[48px] rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Back to Game Hub</span>
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto space-y-4">
      {/* Top Round + Timer + Prize HUD */}
      <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="px-2.5 py-1 rounded-lg bg-purple-500/20 border border-purple-400/45 text-purple-200 text-xs font-extrabold font-mono-num">
              Round {quiz.currentRound + 1} / {quiz.totalRounds}
            </span>
            {q?.category && (
              <span className="px-2 py-1 rounded-lg bg-[#087FFF]/15 border border-[#38B6FF]/35 text-[#38B6FF] text-[11px] font-bold">
                {q.category}
              </span>
            )}
            {(q?.difficulty || quiz.difficulty) && (
              <span className="px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-200 text-[10px] font-bold uppercase">
                {q?.difficulty || quiz.difficulty}
              </span>
            )}
            {quiz.dailyChallenge && (
              <span className="px-2 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 text-[10px] font-bold">
                Daily Challenge
              </span>
            )}
            {(quiz.streakByUid?.[myUid] || 0) >= 2 && (
              <span className="px-2 py-1 rounded-lg bg-orange-500/20 border border-orange-400/45 text-orange-200 text-[10px] font-extrabold">
                🔥 {quiz.streakByUid?.[myUid]} Streak
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {mode === 'PAID' && prizePoolCoins > 0 && (
              <span className="px-2.5 py-1 rounded-lg bg-[#F5C542]/15 border border-[#F5C542]/45 text-[#F5C542] text-xs font-mono-num tabular-nums font-bold inline-flex items-center gap-1">
                <CoinIcon size="xs" />
                <span>{prizePoolCoins.toLocaleString()}</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-xs font-mono-num font-bold text-amber-300">
              <Clock className="w-3.5 h-3.5" />
              {quiz.phase === 'REVEAL' ? 'Done' : `${remainingSec}s`}
            </span>
            <button
              type="button"
              onClick={toggleSound}
              aria-label="Toggle audio"
              className="min-h-[34px] min-w-[34px] rounded-lg bg-[#0B1220] border border-[#24364A] flex items-center justify-center text-[#C7D0DA] cursor-pointer"
            >
              {soundOn ? <Volume2 className="w-3.5 h-3.5 text-[#38B6FF]" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
        {/* Smooth countdown bar */}
        <div className="h-2 rounded-full bg-[#070A10] overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#38B6FF] via-[#A855F7] to-[#EC4899] transition-all duration-200"
            style={{ width: `${quiz.phase === 'REVEAL' ? 0 : timerPct}%` }}
          />
        </div>
      </div>

      {/* Question Card */}
      {q && (
        <div className="rounded-3xl bg-gradient-to-b from-[#17243B] to-[#0E1626] border border-[#2C425E] p-5 space-y-4 shadow-xl">
          <h3 className="text-base sm:text-lg font-bold text-white leading-snug">{q.prompt}</h3>

          <div className="grid sm:grid-cols-2 gap-2.5">
            {q.options.map((opt, idx) => {
              const isMine = quiz.myAnswer?.optionIndex === idx;
              const isCorrect = q.correctIndex !== null && q.correctIndex === idx;
              const isWrongMine = isMine && q.correctIndex !== null && !isCorrect;

              let btnStyle =
                'bg-[#0B1220] border-[#24364A] text-[#E8EEF5] hover:border-[#38B6FF] hover:bg-[#13223A]';
              if (isCorrect) {
                btnStyle = 'bg-emerald-500/20 border-emerald-400 text-emerald-200 shadow-[0_0_16px_rgba(16,185,129,0.28)]';
              } else if (isWrongMine) {
                btnStyle = 'bg-rose-500/20 border-rose-400 text-rose-200';
              } else if (isMine) {
                btnStyle = 'bg-[#087FFF]/25 border-[#38B6FF] text-white';
              }

              return (
                <button
                  key={idx}
                  type="button"
                  disabled={hasAnswered || quiz.phase !== 'QUESTION' || busy}
                  onClick={() => void handleSelectOption(idx)}
                  className={`min-h-[54px] px-3.5 py-3 rounded-2xl border text-left flex items-center gap-3 transition cursor-pointer disabled:cursor-default ${btnStyle}`}
                >
                  <span className="w-7 h-7 rounded-lg bg-white/10 text-xs font-black flex items-center justify-center shrink-0">
                    {OPTION_LETTERS[idx]}
                  </span>
                  <span className="text-xs sm:text-sm font-semibold flex-1 leading-tight">{opt}</span>
                  {isCorrect && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                  {isWrongMine && <XCircle className="w-4 h-4 text-rose-400 shrink-0" />}
                </button>
              );
            })}
          </div>

          {/* Instant Answer Feedback */}
          {quiz.myAnswer && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs font-bold flex items-center justify-between ${
                quiz.myAnswer.isCorrect
                  ? 'bg-emerald-500/15 border border-emerald-400/40 text-emerald-200'
                  : 'bg-rose-500/15 border border-rose-400/40 text-rose-200'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                {quiz.myAnswer.isCorrect ? (
                  <>
                    <Zap className="w-4 h-4 text-[#F5C451]" />
                    <span>Correct! +{quiz.myAnswer.pointsEarned} pts</span>
                  </>
                ) : (
                  <span>Not quite — better luck next round!</span>
                )}
              </span>
              <span className="font-mono-num opacity-80">
                {(quiz.myAnswer.elapsedMs / 1000).toFixed(1)}s
              </span>
            </div>
          )}

          {/* Next Round Trigger */}
          {(quiz.phase === 'REVEAL' || remainingMs <= 0 || (isHost && hasAnswered)) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleNext()}
              className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#087FFF] to-[#7C3AED] hover:brightness-110 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <FastForward className="w-4 h-4" />
              <span>
                {quiz.phase === 'QUESTION'
                  ? 'Reveal Answer'
                  : quiz.currentRound + 1 >= quiz.totalRounds
                    ? 'Show Final Winner'
                    : `Next Question (${quiz.currentRound + 2}/${quiz.totalRounds})`}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Live Scoreboard */}
      <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-3.5 space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold text-[#C7D0DA] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#F5C451]" />
            <span>Live Leaderboard</span>
          </p>
          <span className="text-[11px] text-[#91A1B5]">
            {quiz.answeredUids.length}/{players.length} answered
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {sortedPlayers.map((p, idx) => {
            const lockedIn = quiz.answeredUids.includes(p.uid);
            return (
              <div
                key={p.uid}
                className="rounded-xl bg-[#0B1220] border border-[#24364A] px-2.5 py-2 flex items-center gap-2"
              >
                <span className="text-[11px] font-mono-num font-bold text-[#F5C451]">#{idx + 1}</span>
                <RivoAvatar name={p.username} src={p.avatarUrl} size="xs" noRing />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold text-white truncate">{p.username}</p>
                  <p className="text-[10px] font-mono-num text-[#38B6FF]">
                    {p.score} pts {lockedIn ? '· ✓' : ''}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
