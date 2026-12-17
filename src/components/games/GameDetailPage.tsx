import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Car,
  ChevronDown,
  ChevronUp,
  Clock,
  Crown,
  Dices,
  Fish,
  Flag,
  Heart,
  KeyRound,
  Lock,
  Play,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trophy,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import {
  FREE_GAME_WIN_REWARD_COINS,
  GAME_TIME_LIMIT_OPTIONS,
  PAID_ENTRY_FEE_OPTIONS,
  calculateGamePrizePool,
  type HowToPlayIcon,
  type PlayTogetherGameId,
  type PlayTogetherGameSpec,
} from '../../config/gamesConfig';
import { apiRequest } from '../../lib/api';
import { GameThumbnailArt } from '../MappedAssetArt';
import { CoinIcon } from '../CoinIcon';
import { RivoAvatar } from '../RivoBrand';

export interface GameLeaderboardEntry {
  uid: string;
  username: string;
  avatarUrl: string;
  wins: number;
  points: number;
  bestScore: number;
  prizesWonCoins: number;
}

export interface CustomRoomLaunchOptions {
  gameId: PlayTogetherGameId;
  mode: 'FREE' | 'PAID';
  entryFeeCoins: number;
  maxPlayers: number;
  timeLimitSec: number;
  isPrivate: boolean;
  password?: string;
}

interface GameDetailPageProps {
  game: PlayTogetherGameSpec;
  walletBalance: number;
  onlineCount: number;
  isFavorite: boolean;
  busy?: boolean;
  onBack: () => void;
  onToggleFavorite: (gameId: PlayTogetherGameId) => void;
  onCreateFriendsRoom: (gameId: PlayTogetherGameId) => void;
  onQuickMatch: (gameId: PlayTogetherGameId, mode: 'FREE' | 'PAID', entryFeeCoins: number) => void;
  onJoinWithCode: (code: string, password?: string) => void;
  onCreateCustomRoom: (options: CustomRoomLaunchOptions) => void;
  onStartPractice: (gameId: PlayTogetherGameId) => void;
  onOpenUserProfile?: (uid: string) => void;
  onOpenGarage?: () => void;
}

type DetailTab = 'PLAY' | 'LEADERBOARD' | 'HOW_TO_PLAY';

function StepIllustration({ icon, accentFrom, accentTo }: { icon: HowToPlayIcon; accentFrom: string; accentTo: string }) {
  const IconComp =
    icon === 'dice'
      ? Dices
      : icon === 'target'
        ? Target
        : icon === 'users'
          ? Users
          : icon === 'shield'
            ? Shield
            : icon === 'trophy'
              ? Trophy
              : icon === 'clock'
                ? Clock
                : icon === 'fish'
                  ? Fish
                  : icon === 'zap'
                    ? Zap
                    : icon === 'crown'
                      ? Crown
                      : Flag;

  return (
    <div
      className="relative w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 overflow-hidden border border-white/15 shadow-lg"
      style={{
        background: `linear-gradient(135deg, ${accentFrom} 0%, ${accentTo} 100%)`,
      }}
    >
      {/* Decorative geometric rings inside illustration tile */}
      <svg
        viewBox="0 0 56 56"
        aria-hidden="true"
        className="absolute inset-0 w-full h-full opacity-25 pointer-events-none"
      >
        <circle cx="48" cy="10" r="18" fill="none" stroke="#FFFFFF" strokeWidth="1.5" />
        <circle cx="8" cy="48" r="14" fill="none" stroke="#FFFFFF" strokeWidth="1.2" />
      </svg>
      <IconComp className="relative z-10 w-6 h-6 text-white drop-shadow" />
    </div>
  );
}

export function GameDetailPage({
  game,
  walletBalance,
  onlineCount,
  isFavorite,
  busy = false,
  onBack,
  onToggleFavorite,
  onCreateFriendsRoom,
  onQuickMatch,
  onJoinWithCode,
  onCreateCustomRoom,
  onStartPractice,
  onOpenUserProfile,
  onOpenGarage,
}: GameDetailPageProps) {
  const [activeTab, setActiveTab] = useState<DetailTab>('PLAY');

  // Quick Match mode toggle (Free or Paid RIVO Coins)
  const [quickMode, setQuickMode] = useState<'FREE' | 'PAID'>('PAID');

  // Join with 6-character code
  const [joinCode, setJoinCode] = useState('');
  const [joinPassword, setJoinPassword] = useState('');
  const [showJoinPassword, setShowJoinPassword] = useState(false);

  // Custom Room form state
  const [customExpanded, setCustomExpanded] = useState(false);
  const [customMode, setCustomMode] = useState<'FREE' | 'PAID'>('FREE');
  const [customEntryCoins, setCustomEntryCoins] = useState<number>(game.defaultEntryCoins || 100);
  const [customMaxPlayers, setCustomMaxPlayers] = useState<number>(
    Math.max(game.minPlayers, Math.min(4, game.maxPlayers))
  );
  const [customTimeLimit, setCustomTimeLimit] = useState<number>(game.defaultTimeLimitSec || 30);
  const [customPassword, setCustomPassword] = useState('');

  // Leaderboard tab state (Top 20 winners this week)
  const [leaders, setLeaders] = useState<GameLeaderboardEntry[]>([]);
  const [loadingLeaders, setLoadingLeaders] = useState(false);
  const [leadersError, setLeadersError] = useState<string | null>(null);

  useEffect(() => {
    setCustomEntryCoins(game.defaultEntryCoins || 100);
    setCustomMaxPlayers(Math.max(game.minPlayers, Math.min(4, game.maxPlayers)));
    setCustomTimeLimit(game.defaultTimeLimitSec || 30);
    setCustomPassword('');
    setJoinCode('');
    setJoinPassword('');
  }, [game]);

  const loadLeaderboard = useCallback(async () => {
    setLoadingLeaders(true);
    setLeadersError(null);
    try {
      const res = await apiRequest<{ leaders: GameLeaderboardEntry[] }>(
        `/api/games/${encodeURIComponent(game.id)}/leaderboard?limit=20`
      );
      setLeaders(Array.isArray(res.leaders) ? res.leaders : []);
    } catch (err: any) {
      setLeadersError(err?.message || 'Could not load weekly leaderboard.');
    } finally {
      setLoadingLeaders(false);
    }
  }, [game.id]);

  useEffect(() => {
    if (activeTab === 'LEADERBOARD') {
      void loadLeaderboard();
    }
  }, [activeTab, loadLeaderboard]);

  const quickPrizePreview = useMemo(
    () => calculateGamePrizePool(game.defaultEntryCoins, game.maxPlayers),
    [game.defaultEntryCoins, game.maxPlayers]
  );

  const customPrizePreview = useMemo(
    () => calculateGamePrizePool(customEntryCoins, customMaxPlayers),
    [customEntryCoins, customMaxPlayers]
  );

  const playerCountChoices = useMemo(() => {
    const out: number[] = [];
    for (let n = game.minPlayers; n <= game.maxPlayers; n++) {
      out.push(n);
    }
    return out;
  }, [game.minPlayers, game.maxPlayers]);

  const cleanJoinCode = joinCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6);

  const handleSubmitJoinCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (cleanJoinCode.length < 4 || busy) return;
    onJoinWithCode(cleanJoinCode, joinPassword.trim() || undefined);
  };

  const handleSubmitCustomRoom = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    onCreateCustomRoom({
      gameId: game.id,
      mode: customMode,
      entryFeeCoins: customMode === 'PAID' ? customEntryCoins : 0,
      maxPlayers: customMaxPlayers,
      timeLimitSec: customTimeLimit,
      isPrivate: customPassword.trim().length > 0,
      password: customPassword.trim() || undefined,
    });
  };

  return (
    <div
      className="space-y-4 min-h-0"
      style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 96px)' }}
    >
      {/* Top Full-Bleed Banner */}
      <section className="relative rounded-[24px] overflow-hidden bg-[#0A111F] border border-[#24364A] shadow-[0_18px_40px_rgba(0,0,0,0.52)]">
        <div className="relative w-full aspect-[16/10] sm:aspect-[21/9] min-h-[210px]">
          <GameThumbnailArt
            gameId={game.id}
            variant={game.heroAssetPath ? 'hero' : 'card'}
            alt={game.name}
            priority
          />
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(to top, rgba(7, 10, 18, 0.98) 0%, rgba(7, 10, 18, 0.62) 52%, rgba(7, 10, 18, 0.32) 100%)',
            }}
          />

          {/* Top Controls: Back Arrow + Coins + Heart Favorite */}
          <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2 z-10">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to games"
              className="min-h-[44px] min-w-[44px] rounded-xl bg-[#070A12]/80 hover:bg-[#0D1424] border border-white/15 text-white flex items-center justify-center cursor-pointer active:scale-95 transition"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2">
              <div
                data-rivo-coin-target="balance"
                className="h-[44px] px-3 rounded-xl bg-[#070A12]/80 border border-[#F5C542]/40 inline-flex items-center gap-1.5 text-xs font-mono-num tabular-nums font-bold text-[#F5C542]"
              >
                <CoinIcon size="xs" />
                <span>{walletBalance.toLocaleString()}</span>
              </div>

              <button
                type="button"
                onClick={() => onToggleFavorite(game.id)}
                aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                aria-pressed={isFavorite}
                className={`min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center cursor-pointer active:scale-95 transition ${
                  isFavorite
                    ? 'bg-rose-500/25 border-rose-400/70 text-rose-400'
                    : 'bg-[#070A12]/80 hover:bg-[#0D1424] border-white/15 text-white'
                }`}
              >
                <Heart className={`w-5 h-5 ${isFavorite ? 'fill-rose-400 text-rose-400' : ''}`} />
              </button>
            </div>
          </div>

          {/* Banner Bottom Title & Meta */}
          <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5 flex flex-col gap-1.5 z-10">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
              <span className="text-[#38B6FF] uppercase tracking-wider">{game.category}</span>
              <span className="text-white/30">·</span>
              <span className="text-[#CBD5E1]">{game.playersLabel}</span>
              <span className="text-white/30">·</span>
              <span className="inline-flex items-center gap-1 text-emerald-300 font-mono-num tabular-nums">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <span>{onlineCount} online</span>
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-display font-black text-white tracking-tight leading-none">
              {game.name}
            </h1>
            <p className="text-xs sm:text-sm text-[#CBD5E1] max-w-xl leading-snug">
              {game.tagline}
            </p>
          </div>
        </div>

        {/* 3 Clean Tabs: PLAY | LEADERBOARD | HOW TO PLAY */}
        <div
          role="tablist"
          aria-label={`${game.name} sections`}
          className="flex overflow-x-auto no-scrollbar snap-x snap-mandatory rivo-scroll-fade-x sm:grid sm:grid-cols-3 border-t border-[#1E2D42] bg-[#0B1220]"
        >
          {(
            [
              { id: 'PLAY', label: 'PLAY' },
              { id: 'LEADERBOARD', label: 'LEADERBOARD' },
              { id: 'HOW_TO_PLAY', label: 'HOW TO PLAY' },
            ] as { id: DetailTab; label: string }[]
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex-1 min-w-[108px] snap-start min-h-[48px] px-2.5 whitespace-nowrap text-xs font-extrabold tracking-wider transition cursor-pointer ${
                  active ? 'text-white bg-white/[0.04]' : 'text-[#8EA0B8] hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                {active && (
                  <span className="absolute inset-x-4 bottom-0 h-[3px] rounded-t-full bg-gradient-to-r from-[#38B6FF] to-[#F5C542]" />
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* =================================================================== */}
      {/* TAB 1: PLAY                                                         */}
      {/* =================================================================== */}
      {activeTab === 'PLAY' && (
        <div className="space-y-4">
          {/* Kart Smash Exclusive: 3D Garage & Car Shop */}
          {game.id === 'kart_smash' && onOpenGarage && (
            <section className="rounded-[22px] bg-gradient-to-br from-[#2B1710] via-[#1B1626] to-[#0D1626] border border-[#F59E0B]/45 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[0_12px_30px_rgba(245,158,11,0.14)]">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-[#F59E0B]/20 border border-[#F59E0B]/50 flex items-center justify-center shrink-0">
                  <Car className="w-6 h-6 text-[#F5C542]" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-display font-black text-white">
                    3D Garage &amp; Car Shop
                  </h2>
                  <p className="text-xs text-[#CBD5E1] mt-0.5 leading-relaxed">
                    Inspect cars on the 3D showroom turntable, unlock sports cars, and customize metallic paints with RIVO Coins.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenGarage}
                className="shrink-0 min-h-[46px] px-5 rounded-xl bg-gradient-to-r from-[#F5C542] via-[#F59E0B] to-[#EA580C] hover:brightness-110 text-[#070A10] text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 shadow-[0_10px_24px_rgba(245,158,11,0.3)] cursor-pointer active:scale-[0.98] transition"
              >
                <Car className="w-4 h-4" />
                <span>Open Garage</span>
              </button>
            </section>
          )}

          {/* Card 1: Play with Friends */}
          <section className="rounded-[22px] bg-gradient-to-br from-[#13223A] to-[#0D1626] border border-[#2C4666] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-[#087FFF]/20 border border-[#38B6FF]/40 flex items-center justify-center shrink-0">
                <UserPlus className="w-6 h-6 text-[#38B6FF]" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-display font-black text-white">Play with Friends</h2>
                <p className="text-xs text-[#A5B4C7] mt-0.5 leading-relaxed">
                  Create a private room for {game.name} and share your 6-character invite code.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => onCreateFriendsRoom(game.id)}
              className="shrink-0 min-h-[46px] px-5 rounded-xl rivo-electric-gradient hover:brightness-110 disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_10px_24px_rgba(8,127,255,0.3)] cursor-pointer active:scale-[0.98] transition"
            >
              <Users className="w-4 h-4" />
              <span>Create Private Room</span>
            </button>
          </section>

          {/* Matchmaking Section */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <h2 className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#91A1B5]">
                Matchmaking
              </h2>
              <span className="text-[11px] font-semibold text-[#91A1B5]">
                Starts once {game.minPlayers}+ real players join
              </span>
            </div>

            {/* Quick Match Card (Most Popular) */}
            <div className="rounded-[22px] bg-[#111A28] border border-[#F5C542]/45 p-4 sm:p-5 space-y-4 shadow-[0_12px_30px_rgba(0,0,0,0.35)]">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-display font-black text-white">Quick Match</h3>
                    <span className="px-2 py-0.5 rounded-md bg-[#F5C542]/20 border border-[#F5C542]/50 text-[10px] font-black uppercase tracking-wider text-[#FFE07D] inline-flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />
                      <span>Most Popular</span>
                    </span>
                  </div>
                  <p className="text-xs text-[#91A1B5]">
                    Jump straight into an open public lobby or open one for rivals to join.
                  </p>
                </div>

                {/* Player Count Chip */}
                <span className="px-2.5 py-1 rounded-lg bg-[#0B1220] border border-[#24364A] text-[11px] font-bold text-[#CBD5E1] inline-flex items-center gap-1.5 shrink-0">
                  <Users className="w-3.5 h-3.5 text-[#38B6FF]" />
                  <span>{game.playersLabel}</span>
                </span>
              </div>

              {/* Entry / Prize Row + Free/Paid Switch */}
              <div className="grid sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setQuickMode('PAID')}
                  className={`rounded-xl p-3 border text-left transition cursor-pointer ${
                    quickMode === 'PAID'
                      ? 'bg-[#F5C542]/12 border-[#F5C542] text-white'
                      : 'bg-[#0B1220] border-[#24364A] text-[#91A1B5] hover:border-[#3A5270]'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-extrabold">
                    <span>Paid Arena (Real Players Only)</span>
                    <span className="font-mono-num tabular-nums text-[#F5C542] inline-flex items-center gap-1">
                      <CoinIcon size="xs" />
                      <span>{game.defaultEntryCoins.toLocaleString()}</span>
                    </span>
                  </div>
                  <p className="text-[11px] text-[#CBD5E1] mt-1 font-mono-num tabular-nums">
                    Pool up to{' '}
                    <strong className="text-[#FFE07D]">
                      {quickPrizePreview.winnerPrize.toLocaleString()} Coins
                    </strong>{' '}
                    (10% fee · auto-refund if cancelled)
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setQuickMode('FREE')}
                  className={`rounded-xl p-3 border text-left transition cursor-pointer ${
                    quickMode === 'FREE'
                      ? 'bg-emerald-500/12 border-emerald-400 text-white'
                      : 'bg-[#0B1220] border-[#24364A] text-[#91A1B5] hover:border-[#3A5270]'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-extrabold">
                    <span>Free Arena (Practice)</span>
                    <span className="text-emerald-300">0 Coins</span>
                  </div>
                  <p className="text-[11px] text-[#CBD5E1] mt-1">
                    No coin prizes ·{' '}
                    <strong className="text-emerald-300">
                      XP &amp; daily tasks count
                    </strong>
                  </p>
                </button>
              </div>

              <button
                type="button"
                disabled={busy || (quickMode === 'PAID' && walletBalance < game.defaultEntryCoins)}
                onClick={() =>
                  onQuickMatch(game.id, quickMode, quickMode === 'PAID' ? game.defaultEntryCoins : 0)
                }
                className="w-full min-h-[48px] px-5 rounded-xl bg-gradient-to-r from-[#F5C542] via-[#F59E0B] to-[#F5C542] hover:brightness-105 disabled:opacity-45 text-[#070A10] text-sm font-black inline-flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(245,197,66,0.28)] cursor-pointer active:scale-[0.98] transition"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>
                  {quickMode === 'PAID' && walletBalance < game.defaultEntryCoins
                    ? `Need ${game.defaultEntryCoins.toLocaleString()} RIVO Coins`
                    : quickMode === 'PAID'
                      ? `Quick Match · ${game.defaultEntryCoins.toLocaleString()} Coins`
                      : 'Quick Match · Free'}
                </span>
              </button>
            </div>

            {/* Join with Code Card */}
            <form
              onSubmit={handleSubmitJoinCode}
              className="rounded-[22px] bg-[#111A28] border border-[#24364A] p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-display font-black text-white flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#38B6FF]" />
                    <span>Join with Code</span>
                  </h3>
                  <p className="text-xs text-[#91A1B5] mt-0.5">
                    Enter your friend&apos;s 6-character room code to step right into their lobby.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowJoinPassword((v) => !v)}
                  className="min-h-[44px] px-2 text-[11px] font-bold text-[#38B6FF] hover:underline shrink-0 cursor-pointer"
                >
                  {showJoinPassword ? 'Hide password' : 'Has password?'}
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={cleanJoinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  maxLength={6}
                  placeholder="6-CHAR CODE (e.g. R7K4M2)"
                  aria-label="6-character room code"
                  className="flex-1 h-12 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm font-mono-num tracking-[0.2em] uppercase text-white placeholder:text-[#64748B] placeholder:tracking-normal focus:outline-none focus:border-[#38B6FF]"
                />
                {showJoinPassword && (
                  <input
                    type="password"
                    value={joinPassword}
                    onChange={(e) => setJoinPassword(e.target.value)}
                    placeholder="Room password"
                    aria-label="Room password"
                    className="sm:w-44 h-12 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white placeholder:text-[#64748B] focus:outline-none focus:border-[#38B6FF]"
                  />
                )}
                <button
                  type="submit"
                  disabled={cleanJoinCode.length < 4 || busy}
                  className="min-h-[48px] px-6 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] disabled:opacity-40 text-white text-xs font-extrabold cursor-pointer active:scale-[0.98] transition shrink-0"
                >
                  Join Room
                </button>
              </div>
            </form>

            {/* Custom Room Card */}
            <div className="rounded-[22px] bg-[#111A28] border border-[#24364A] overflow-hidden">
              <button
                type="button"
                onClick={() => setCustomExpanded((v) => !v)}
                className="w-full p-4 sm:p-5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-white/[0.02] transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-violet-500/15 border border-violet-400/35 flex items-center justify-center shrink-0">
                    <SlidersHorizontal className="w-5 h-5 text-violet-300" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-display font-black text-white">Custom Room</h3>
                    <p className="text-xs text-[#91A1B5] mt-0.5 break-words leading-snug">
                      Free or Paid entry, max players, optional password &amp; turn timer
                    </p>
                  </div>
                </div>
                {customExpanded ? (
                  <ChevronUp className="w-5 h-5 text-[#91A1B5] shrink-0" />
                ) : (
                  <ChevronDown className="w-5 h-5 text-[#91A1B5] shrink-0" />
                )}
              </button>

              {customExpanded && (
                <form
                  onSubmit={handleSubmitCustomRoom}
                  className="px-4 sm:px-5 pb-5 pt-2 border-t border-[#1E2E44] space-y-4"
                >
                  {/* Entry Mode: Free or Paid */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-[#91A1B5]">
                      Entry Mode
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setCustomMode('FREE')}
                        className={`min-h-[44px] rounded-xl border text-xs font-extrabold cursor-pointer transition ${
                          customMode === 'FREE'
                            ? 'bg-emerald-500/15 border-emerald-400 text-emerald-200'
                            : 'bg-[#0B1220] border-[#24364A] text-[#91A1B5]'
                        }`}
                      >
                        Free Entry
                      </button>
                      <button
                        type="button"
                        onClick={() => setCustomMode('PAID')}
                        className={`min-h-[44px] rounded-xl border text-xs font-extrabold cursor-pointer transition ${
                          customMode === 'PAID'
                            ? 'bg-[#F5C542]/15 border-[#F5C542] text-[#FFE07D]'
                            : 'bg-[#0B1220] border-[#24364A] text-[#91A1B5]'
                        }`}
                      >
                        Paid Entry (RIVO Coins)
                      </button>
                    </div>
                  </div>

                  {/* Paid Entry Fee Selector */}
                  {customMode === 'PAID' && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold uppercase tracking-wider text-[#91A1B5]">
                          Entry Fee (RIVO Coins)
                        </span>
                        <span className="font-mono-num tabular-nums text-[#F5C542] font-bold">
                          Winner Prize: {customPrizePreview.winnerPrize.toLocaleString()} coins
                        </span>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {PAID_ENTRY_FEE_OPTIONS.map((fee) => (
                          <button
                            key={fee}
                            type="button"
                            onClick={() => setCustomEntryCoins(fee)}
                            className={`min-h-[44px] rounded-xl border text-xs font-mono-num tabular-nums font-bold cursor-pointer transition ${
                              customEntryCoins === fee
                                ? 'bg-[#F5C542] border-[#FFE07D] text-[#070A10]'
                                : 'bg-[#0B1220] border-[#24364A] text-[#CBD5E1] hover:border-[#38B6FF]/60'
                            }`}
                          >
                            {fee}
                          </button>
                        ))}
                      </div>
                      <p className="text-[11px] text-[#8EA0B8]">
                        Real players only (no bots). 10% platform fee; split by position (2p 100%, 3p 70/30, 4+p 50/30/20). Full auto-refund if cancelled or minimum players not reached.
                      </p>
                    </div>
                  )}

                  {/* Max Players & Time Limit */}
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold uppercase tracking-wider text-[#91A1B5]">
                        Max Players
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {playerCountChoices.map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setCustomMaxPlayers(n)}
                            className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl border text-xs font-mono-num font-bold cursor-pointer transition ${
                              customMaxPlayers === n
                                ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                                : 'bg-[#0B1220] border-[#24364A] text-[#CBD5E1]'
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold uppercase tracking-wider text-[#91A1B5] flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-[#38B6FF]" />
                        <span>Turn / Round Time Limit</span>
                      </label>
                      <div className="grid grid-cols-4 gap-1.5">
                        {GAME_TIME_LIMIT_OPTIONS.map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => setCustomTimeLimit(sec)}
                            className={`min-h-[44px] rounded-xl border text-xs font-mono-num font-bold cursor-pointer transition ${
                              customTimeLimit === sec
                                ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                                : 'bg-[#0B1220] border-[#24364A] text-[#CBD5E1]'
                            }`}
                          >
                            {sec}s
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Optional Password */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-[#91A1B5] flex items-center gap-1">
                      <Lock className="w-3.5 h-3.5 text-[#91A1B5]" />
                      <span>Optional Password</span>
                    </label>
                    <input
                      type="text"
                      value={customPassword}
                      onChange={(e) => setCustomPassword(e.target.value)}
                      maxLength={24}
                      placeholder="Leave blank for an open public room"
                      className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white placeholder:text-[#64748B] focus:outline-none focus:border-[#38B6FF]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={busy || (customMode === 'PAID' && walletBalance < customEntryCoins)}
                    className="w-full min-h-[48px] rounded-xl rivo-electric-gradient hover:brightness-110 disabled:opacity-45 text-white text-sm font-extrabold cursor-pointer active:scale-[0.98] transition"
                  >
                    {customMode === 'PAID' && walletBalance < customEntryCoins
                      ? `Insufficient Coins (Need ${customEntryCoins.toLocaleString()})`
                      : 'Create Custom Room'}
                  </button>
                </form>
              )}
            </div>
          </section>

          {/* Separate Practice vs Bots Card (Free, Zero Rewards) */}
          <section className="rounded-[22px] bg-[#0D1522] border border-[#24364A] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-slate-700/40 border border-slate-500/35 flex items-center justify-center shrink-0">
                <Bot className="w-5 h-5 text-slate-200" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-display font-black text-white">Practice vs bots</h3>
                  <span className="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/10 text-[10px] font-bold uppercase tracking-wider text-[#91A1B5]">
                    Practice · XP &amp; Tasks Only
                  </span>
                </div>
                <p className="text-xs text-[#8EA0B8] mt-0.5 leading-relaxed">
                  Train with bots labeled &quot;Practice&quot;. Zero entry fee and zero coin prizes — XP and daily tasks still count.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => onStartPractice(game.id)}
              className="shrink-0 min-h-[44px] px-5 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/15 disabled:opacity-45 text-white text-xs font-extrabold cursor-pointer active:scale-[0.98] transition"
            >
              Start Practice
            </button>
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: LEADERBOARD (TOP 20 WINNERS THIS WEEK + PRIZES WON)          */}
      {/* =================================================================== */}
      {activeTab === 'LEADERBOARD' && (
        <section className="rounded-[22px] bg-[#111A28] border border-[#24364A] p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-display font-black text-white flex items-center gap-2">
                <Trophy className="w-4 h-4 text-[#F5C542]" />
                <span>Top 20 Winners This Week</span>
              </h2>
              <p className="text-xs text-[#91A1B5] mt-0.5">
                Ranked by weekly wins and RIVO Coins prizes earned in {game.name}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadLeaderboard()}
              aria-label="Refresh leaderboard"
              className="min-h-[44px] min-w-[44px] rounded-xl bg-[#0B1220] border border-[#24364A] text-[#CBD5E1] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loadingLeaders ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {loadingLeaders ? (
            <div className="space-y-2">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="h-14 rounded-xl rivo-skeleton-shimmer border border-[#1E2E44]" />
              ))}
            </div>
          ) : leadersError ? (
            <div className="rounded-xl bg-rose-500/10 border border-rose-400/35 p-4 text-center space-y-2">
              <p className="text-xs text-rose-200">{leadersError}</p>
              <button
                type="button"
                onClick={() => void loadLeaderboard()}
                className="min-h-[44px] px-4 rounded-lg bg-rose-500/20 text-rose-100 text-xs font-bold cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : leaders.length === 0 ? (
            <div className="rounded-2xl bg-[#0B1220] border border-[#1E2E44] py-10 px-4 text-center space-y-2">
              <Crown className="w-8 h-8 text-[#F5C542] mx-auto opacity-80" />
              <p className="text-sm font-bold text-white">No weekly champions yet</p>
              <p className="text-xs text-[#91A1B5] max-w-xs mx-auto">
                Win a live multiplayer {game.name} match to claim #1 on this week&apos;s leaderboard!
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#1D2B40] rounded-2xl bg-[#0B1220] border border-[#1E2E44] overflow-hidden">
              {leaders.map((entry, idx) => {
                const rank = idx + 1;
                const rankStyle =
                  rank === 1
                    ? 'text-[#F5C542]'
                    : rank === 2
                      ? 'text-slate-200'
                      : rank === 3
                        ? 'text-amber-500'
                        : 'text-[#8EA0B8]';
                return (
                  <button
                    key={entry.uid}
                    type="button"
                    onClick={() => onOpenUserProfile?.(entry.uid)}
                    className="w-full px-3.5 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.03] text-left cursor-pointer transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className={`w-7 text-sm font-mono-num tabular-nums font-black ${rankStyle}`}>
                        #{rank}
                      </span>
                      <RivoAvatar name={entry.username} src={entry.avatarUrl} size="sm" noRing />
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-white truncate">
                          {entry.username}
                        </p>
                        <p className="text-[11px] text-[#8EA0B8] font-mono-num tabular-nums">
                          {entry.wins} {entry.wins === 1 ? 'win' : 'wins'} · {entry.points.toLocaleString()} pts
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F5C542]/12 border border-[#F5C542]/30 text-xs font-mono-num tabular-nums font-extrabold text-[#FFE07D]">
                        <CoinIcon size="xs" />
                        <span>{(entry.prizesWonCoins || 0).toLocaleString()}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* =================================================================== */}
      {/* TAB 3: HOW TO PLAY (3–5 ILLUSTRATED RULE STEPS)                     */}
      {/* =================================================================== */}
      {activeTab === 'HOW_TO_PLAY' && (
        <section className="rounded-[22px] bg-[#111A28] border border-[#24364A] p-4 sm:p-5 space-y-4">
          <div>
            <h2 className="text-base font-display font-black text-white">
              How to Play {game.name}
            </h2>
            <p className="text-xs text-[#91A1B5] mt-0.5">{game.description}</p>
          </div>

          <div className="space-y-3">
            {game.howToPlay.map((step) => (
              <div
                key={step.step}
                className="rounded-2xl bg-[#0B1220] border border-[#1E2E44] p-3.5 sm:p-4 flex items-start gap-3.5"
              >
                <StepIllustration
                  icon={step.icon}
                  accentFrom={game.accentFrom}
                  accentTo={game.accentTo}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono-num font-black tracking-widest uppercase text-[#38B6FF]">
                      Step 0{step.step}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-white mt-0.5">{step.title}</h3>
                  <p className="text-xs text-[#A5B4C7] mt-1 leading-relaxed">{step.detail}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl bg-[#0A111D] border border-[#1E2E44] p-3.5 grid grid-cols-3 gap-2 text-center">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-[#8EA0B8] font-bold">Players</p>
              <p className="text-xs font-mono-num font-extrabold text-white mt-0.5">{game.playersLabel}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-[#8EA0B8] font-bold">Default Timer</p>
              <p className="text-xs font-mono-num font-extrabold text-white mt-0.5">{game.defaultTimeLimitSec}s</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-[#8EA0B8] font-bold">Currency</p>
              <p className="text-xs font-extrabold text-[#F5C542] mt-0.5">RIVO Coins</p>
            </div>
          </div>
        </section>
      )}

      {/* Sticky Safe-Area Bottom Action Bar (Android Chrome toolbar-safe) */}
      <div
        className="sticky bottom-0 z-20 rounded-2xl bg-[#0A111E]/95 border border-[#24364A] px-3 pt-2.5 flex items-center gap-2 shadow-[0_-8px_24px_rgba(0,0,0,0.45)]"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)' }}
      >
        <button
          type="button"
          disabled={busy || (quickMode === 'PAID' && walletBalance < game.defaultEntryCoins)}
          onClick={() =>
            onQuickMatch(game.id, quickMode, quickMode === 'PAID' ? game.defaultEntryCoins : 0)
          }
          className="flex-1 min-h-[46px] px-4 rounded-xl bg-gradient-to-r from-[#F5C542] via-[#F59E0B] to-[#F5C542] hover:brightness-105 disabled:opacity-45 text-[#070A10] text-xs sm:text-sm font-black inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition"
        >
          <Play className="w-4 h-4 fill-current shrink-0" />
          <span className="truncate">
            {quickMode === 'PAID' ? `Play · ${game.defaultEntryCoins} Coins` : 'Play · Free'}
          </span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onCreateFriendsRoom(game.id)}
          className="min-h-[46px] px-4 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] disabled:opacity-45 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
        >
          <UserPlus className="w-4 h-4 shrink-0" />
          <span>Invite</span>
        </button>
      </div>
    </div>
  );
}
