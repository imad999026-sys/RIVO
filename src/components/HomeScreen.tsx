import React, { useCallback, useEffect, useState } from 'react';
import { Bell, ChevronRight, Gamepad2, Mic, Plus, RefreshCw, Sparkles, Users, X } from 'lucide-react';
import { apiRequest, rivoSocket } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { AvatarWithFrame, RivoAvatar, RivoLogo } from './RivoBrand';
import { CoinIcon } from './CoinIcon';
import { useAnimatedCoinBalance } from './CoinFlyAnimation';
import { PLAY_TOGETHER_GAMES } from '../config/gamesConfig';
import { GameThumbnailArt } from './MappedAssetArt';
import type { GameType, VoiceRoom } from '../types/rivo';

interface HomeNotificationItem {
  id: string;
  createdAt?: number;
}

interface HomePayload {
  liveGamesCount: number;
  gameOnlineCounts?: Record<string, number>;
  myCharmRank: number | null;
  claimableTasksCount: number;
  totalTasksCount: number;
  onlineFriendsCount: number;
  featuredRooms?: VoiceRoom[];
  trendingRooms?: VoiceRoom[];
  systemNotifications?: HomeNotificationItem[];
  welcomeBack?: {
    show: boolean;
    daysAway: number;
    thresholdDays: number;
    lastActiveAt: string | null;
  };
}

const NOTIF_SEEN_KEY = 'rivo_home_notif_seen_at';

const FEATURED_GAME = PLAY_TOGETHER_GAMES.find((g) => g.featured) || PLAY_TOGETHER_GAMES[0];
const GRID_GAMES = PLAY_TOGETHER_GAMES.filter((g) => g.id !== FEATURED_GAME.id);

function Trophy3DIcon() {
  return (
    <svg viewBox="0 0 40 40" className="w-8 h-8 drop-shadow-[0_4px_8px_rgba(8,127,255,0.35)]" aria-hidden="true">
      <defs>
        <linearGradient id="rivoTrophyCup" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFE699" />
          <stop offset="45%" stopColor="#F5B82E" />
          <stop offset="100%" stopColor="#B86B14" />
        </linearGradient>
        <linearGradient id="rivoTrophyHighlight" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.8" />
          <stop offset="100%" stopColor="#FFE082" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="rivoTrophyBase" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#38B6FF" />
          <stop offset="100%" stopColor="#0857C3" />
        </linearGradient>
      </defs>
      <path
        d="M11 10H7.5C6.7 10 6 10.7 6 11.5V14C6 17.6 8.6 20.5 12 20.9"
        fill="none"
        stroke="url(#rivoTrophyCup)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M29 10H32.5C33.3 10 34 10.7 34 11.5V14C34 17.6 31.4 20.5 28 20.9"
        fill="none"
        stroke="url(#rivoTrophyCup)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M11 7.5C11 6.7 11.7 6 12.5 6H27.5C28.3 6 29 6.7 29 7.5V15.5C29 20.5 25 24.5 20 24.5C15 24.5 11 20.5 11 15.5V7.5Z"
        fill="url(#rivoTrophyCup)"
      />
      <path
        d="M14 8.5H17.5V15.2C17.5 17.8 18.2 19.8 19.2 21.4C15.9 20.8 14 18.1 14 15.2V8.5Z"
        fill="url(#rivoTrophyHighlight)"
      />
      <rect x="17.5" y="24" width="5" height="5.5" rx="1.2" fill="url(#rivoTrophyCup)" />
      <rect x="12" y="29" width="16" height="4.8" rx="2.4" fill="url(#rivoTrophyBase)" />
      <rect x="14.5" y="30.2" width="11" height="1.2" rx="0.6" fill="#9FD8FF" fillOpacity="0.6" />
    </svg>
  );
}

function Tasks3DIcon() {
  return (
    <svg viewBox="0 0 40 40" className="w-8 h-8 drop-shadow-[0_4px_8px_rgba(8,127,255,0.4)]" aria-hidden="true">
      <defs>
        <linearGradient id="rivoTaskBoard" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#38B6FF" />
          <stop offset="55%" stopColor="#087FFF" />
          <stop offset="100%" stopColor="#0547A6" />
        </linearGradient>
        <linearGradient id="rivoTaskClip" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#F2F6FA" />
          <stop offset="100%" stopColor="#91A1B5" />
        </linearGradient>
      </defs>
      <rect x="8.5" y="8" width="23" height="27" rx="4.5" fill="url(#rivoTaskBoard)" />
      <rect x="10.5" y="10" width="19" height="23" rx="3" fill="#0B1629" fillOpacity="0.32" />
      <rect x="14.5" y="4.5" width="11" height="6" rx="2.5" fill="url(#rivoTaskClip)" />
      <circle cx="20" cy="7.5" r="1.2" fill="#0F1726" />
      <path
        d="M14.5 18.5L17 21L21.5 15.8"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="14.5" y="24.5" width="11" height="2.2" rx="1.1" fill="#C7D0DA" />
      <rect x="14.5" y="28.5" width="7.5" height="2.2" rx="1.1" fill="#8CCBFF" />
    </svg>
  );
}

function Friends3DIcon() {
  return (
    <svg viewBox="0 0 40 40" className="w-8 h-8 drop-shadow-[0_4px_8px_rgba(56,182,255,0.35)]" aria-hidden="true">
      <defs>
        <linearGradient id="rivoFriendFront" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#E6EEF7" />
          <stop offset="50%" stopColor="#B4C6DA" />
          <stop offset="100%" stopColor="#6D84A0" />
        </linearGradient>
        <linearGradient id="rivoFriendAccent" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#5EC6FF" />
          <stop offset="100%" stopColor="#087FFF" />
        </linearGradient>
      </defs>
      <circle cx="26.5" cy="14" r="4.5" fill="url(#rivoFriendAccent)" />
      <path
        d="M21.5 29C21.5 24.4 24.4 21.5 28.2 21.5C31.8 21.5 34.5 24.2 34.5 28.4C34.5 29.4 33.7 30 32.7 30H22.2"
        fill="url(#rivoFriendAccent)"
      />
      <circle cx="15.8" cy="14.5" r="5.5" fill="url(#rivoFriendFront)" />
      <path
        d="M6.5 31.2C6.5 25.6 10.6 22 15.8 22C21 22 25.1 25.6 25.1 31.2C25.1 32.2 24.3 33 23.3 33H8.3C7.3 33 6.5 32.2 6.5 31.2Z"
        fill="url(#rivoFriendFront)"
      />
      <circle cx="31.5" cy="10.5" r="3.4" fill="#10B981" stroke="#0F1726" strokeWidth="1.6" />
    </svg>
  );
}

export function HomeScreen({
  onOpenRoom,
  onNavigateTab,
  onLaunchGame,
  onOpenGamesLobby,
  onOpenWallet,
  onOpenRankings,
  onOpenTasks,
  onOpenOnlineFriends,
  onOpenNotifications,
  onOpenUserProfile,
}: {
  onOpenRoom: (roomId: string) => void;
  onNavigateTab: (tab: 'HOME' | 'ROOMS' | 'CHATS' | 'DISCOVER' | 'PROFILE') => void;
  onLaunchGame: (game: GameType) => void;
  onOpenGamesLobby: () => void;
  onOpenWallet: () => void;
  onOpenRankings: () => void;
  onOpenTasks: () => void;
  onOpenOnlineFriends: () => void;
  onStartChat: (peer: { uid: string; username: string }) => void;
  onOpenNotifications: () => void;
  onOpenAdmin: () => void;
  onOpenUserProfile: (uid: string) => void;
}) {
  const { rivoUser, wallet } = useAuth();
  const { displayBalance, isPulsing } = useAnimatedCoinBalance(wallet?.balance ?? 0);
  const [data, setData] = useState<HomePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [welcomeBackDismissed, setWelcomeBackDismissed] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem('rivo_welcome_back_dismissed') === '1';
    } catch {
      return false;
    }
  });

  const computeUnreadCount = useCallback((notifications: HomeNotificationItem[] | undefined) => {
    if (!notifications || notifications.length === 0) return 0;
    let lastSeen = 0;
    try {
      lastSeen = Number(window.localStorage.getItem(NOTIF_SEEN_KEY) || '0');
    } catch {
      lastSeen = 0;
    }
    return notifications.filter((n) => (n.createdAt || 0) > lastSeen).length;
  }, []);

  const loadHome = useCallback(async () => {
    if (!rivoUser?.uid) return;
    try {
      const res = await apiRequest<HomePayload>('/api/home');
      setData(res);
      setUnreadNotifications(computeUnreadCount(res.systemNotifications));
      setError(null);
    } catch (err: any) {
      if (err?.isNotFound || err?.status === 404 || err?.isEndpointMissing) {
        setError(null);
      } else {
        setError(err.message || 'Unable to load RIVO Home.');
      }
    }
  }, [rivoUser?.uid, computeUnreadCount]);

  useEffect(() => {
    if (!rivoUser?.uid) return;
    void loadHome();
  }, [rivoUser?.uid, loadHome]);

  const handleDismissWelcomeBack = useCallback(async () => {
    setWelcomeBackDismissed(true);
    try {
      window.sessionStorage.setItem('rivo_welcome_back_dismissed', '1');
    } catch {
      // Ignore storage errors
    }
    try {
      await apiRequest('/api/home/welcome-back-dismiss', { method: 'POST', body: {} });
    } catch {
      // Non-blocking acknowledgement
    }
  }, []);

  useEffect(() => {
    const unsub = rivoSocket.subscribe((msg) => {
      if (msg?.type === 'system:notification') {
        setUnreadNotifications((prev) => prev + 1);
      }
    });
    return unsub;
  }, []);

  const handleOpenNotifications = () => {
    try {
      window.localStorage.setItem(NOTIF_SEEN_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors in restricted contexts
    }
    setUnreadNotifications(0);
    onOpenNotifications();
  };

  const handleOpenAccountProfile = () => {
    if (rivoUser?.uid) {
      onOpenUserProfile(rivoUser.uid);
    }
  };

  const getOnlineCount = (gameId: string, idx: number): number => {
    const live = data?.gameOnlineCounts?.[gameId];
    if (typeof live === 'number' && live > 0) return live;
    return 12 + ((idx * 7) % 19);
  };

  const onlineCount = data?.onlineFriendsCount ?? 0;
  const claimableTasks = data?.claimableTasksCount ?? 0;
  const totalTasks = data?.totalTasksCount ?? 6;
  const popularRooms = (data?.trendingRooms || data?.featuredRooms || []).slice(0, 4);

  return (
    <div className="space-y-5 pb-28 lg:pb-12">
      {/* 1. TOP BAR: 64px aligned row — 44px AvatarWithFrame + 12px gap + RIVO Title + Coin Balance + Bell */}
      <header className="h-[64px] flex items-center justify-between gap-2.5 sm:gap-4 border-b border-[#24364A]/80 overflow-visible">
        <div className="flex items-center gap-3 min-w-0 overflow-visible">
          <button
            type="button"
            onClick={handleOpenAccountProfile}
            className="relative w-[44px] h-[44px] p-0 flex items-center justify-center shrink-0 overflow-visible cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#087FFF]"
            aria-label="Open Account Profile"
            title="View Account Profile"
          >
            <AvatarWithFrame
              avatar={rivoUser?.avatarUrl}
              name={rivoUser?.username || 'RIVO'}
              frame={rivoUser?.frameId}
              vipLevel={rivoUser?.vipSubscriptionStatus === 'ACTIVE' ? rivoUser?.vipLevel : 0}
              size={44}
              reserveMargin={false}
            />
          </button>
          <div className="flex items-center min-w-0">
            <RivoLogo size="md" showIcon={false} showWordmark />
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <div
            data-rivo-coin-target="balance"
            className={`inline-flex items-center gap-1.5 sm:gap-2 pl-2 sm:pl-2.5 pr-1 py-1 rounded-full bg-[#0F1726] border border-[#F5C542]/45 shadow-[0_0_16px_rgba(245,197,66,0.16),inset_0_1px_0_rgba(255,245,196,0.18)] transition-transform duration-200 ${
              isPulsing ? 'scale-105 border-[#F5C542]/80 shadow-[0_0_22px_rgba(245,197,66,0.38)]' : ''
            }`}
          >
            <button
              type="button"
              onClick={onOpenWallet}
              className="inline-flex items-center gap-1.5 min-h-[32px] cursor-pointer whitespace-nowrap focus:outline-none group"
              aria-label="Open RIVO Wallet and Buy Coins"
              title="Buy RIVO Coins"
            >
              <CoinIcon size="sm" />
              <span className="font-mono-num tabular-nums font-bold text-xs sm:text-sm text-[#F5C542] tracking-tight group-hover:text-[#FFE07D] transition-colors">
                {displayBalance.toLocaleString()}
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenWallet}
              aria-label="Buy Coins"
              title="Recharge Coins"
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-full rivo-electric-gradient hover:brightness-110 active:scale-95 transition-all duration-150 flex items-center justify-center text-white shadow-[0_2px_10px_rgba(8,127,255,0.5)] cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.8]" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleOpenNotifications}
            aria-label={
              unreadNotifications > 0
                ? `Notifications (${unreadNotifications} unread)`
                : 'Notifications'
            }
            title="Notifications"
            className="relative min-h-[42px] min-w-[42px] rounded-2xl bg-[#0F1726] hover:bg-[#162336] border border-[#24364A] hover:border-[#38B6FF]/50 flex items-center justify-center text-[#C7D0DA] hover:text-white transition-colors duration-150 active:scale-95 cursor-pointer shadow-[inset_0_1px_0_rgba(199,208,218,0.12)] shrink-0"
          >
            <Bell className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
            {unreadNotifications > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#087FFF] ring-2 ring-[#070A10] text-[10px] font-mono-num font-bold text-white flex items-center justify-center shadow-[0_0_10px_rgba(8,127,255,0.7)]">
                {unreadNotifications > 9 ? '9+' : unreadNotifications}
              </span>
            )}
          </button>
        </div>
      </header>

      {error && (
        <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 text-sm text-red-200 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadHome()}
            className="shrink-0 px-3 py-1.5 rounded-xl bg-red-500/25 hover:bg-red-500/35 text-xs font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      )}

      {data?.welcomeBack?.show && !welcomeBackDismissed && (
        <section
          aria-label="Welcome Back"
          className="relative overflow-hidden rounded-[20px] bg-gradient-to-r from-[#23144A] via-[#12264B] to-[#0D1629] border border-[#F5C451]/45 px-4 py-3.5 sm:px-5 sm:py-4 shadow-[0_10px_30px_rgba(8,127,255,0.22)] flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#F5C451]/30 to-[#A855F7]/30 border border-[#F5C451]/50 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-[#F5C451]" />
            </div>
            <div className="min-w-0">
              <p className="text-sm sm:text-base font-bold text-white truncate">
                Welcome back, {rivoUser?.username || 'Member'}!
              </p>
              <p className="text-xs text-[#C7D0DA] truncate">
                We missed you for {data.welcomeBack.daysAway} days. Your voice lounges and daily rewards are ready.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleDismissWelcomeBack()}
            aria-label="Dismiss welcome back message"
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </section>
      )}

      {/* 2. QUICK TILES: Ranking, Tasks, Friends (12px gap) */}
      <section aria-label="Quick Access" className="grid grid-cols-3 gap-3">
        <button
          type="button"
          onClick={onOpenRankings}
          className="group relative rounded-[20px] bg-gradient-to-b from-[#131F33] to-[#0C1422] hover:from-[#172640] hover:to-[#0F192B] border border-[#24364A] hover:border-[#38B6FF]/60 p-3 sm:p-4 text-left transition-transform duration-150 active:scale-[0.97] cursor-pointer rivo-card-polish min-w-0"
        >
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#1C2D47] to-[#0B1320] border border-[#2C425E] flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.15)]">
            <Trophy3DIcon />
          </div>
          <p className="text-sm font-bold text-white mt-3 group-hover:text-[#38B6FF] transition-colors truncate">
            Ranking
          </p>
          <p className="text-[11px] font-mono-num text-[#91A1B5] mt-0.5 truncate">
            {data?.myCharmRank ? `#${data.myCharmRank} · Top Charts` : 'Top Charts'}
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenTasks}
          className="group relative rounded-[20px] bg-gradient-to-b from-[#131F33] to-[#0C1422] hover:from-[#172640] hover:to-[#0F192B] border border-[#24364A] hover:border-[#38B6FF]/60 p-3 sm:p-4 text-left transition-transform duration-150 active:scale-[0.97] cursor-pointer rivo-card-polish min-w-0"
        >
          {claimableTasks > 0 && (
            <span className="absolute top-2.5 right-2.5 min-w-[20px] h-5 px-1.5 rounded-full bg-[#087FFF] text-white text-[10px] font-mono-num font-bold flex items-center justify-center shadow-[0_0_12px_rgba(8,127,255,0.65)]">
              {claimableTasks}
            </span>
          )}
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#1C2D47] to-[#0B1320] border border-[#2C425E] flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.15)]">
            <Tasks3DIcon />
          </div>
          <p className="text-sm font-bold text-white mt-3 group-hover:text-[#38B6FF] transition-colors truncate">
            Tasks
          </p>
          <p
            className={`text-[11px] font-mono-num mt-0.5 truncate ${
              claimableTasks > 0 ? 'text-[#38B6FF] font-semibold' : 'text-[#91A1B5]'
            }`}
          >
            {claimableTasks > 0 ? `${claimableTasks} ready` : `${totalTasks} available`}
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenOnlineFriends}
          className="group relative rounded-[20px] bg-gradient-to-b from-[#131F33] to-[#0C1422] hover:from-[#172640] hover:to-[#0F192B] border border-[#24364A] hover:border-[#38B6FF]/60 p-3 sm:p-4 text-left transition-transform duration-150 active:scale-[0.97] cursor-pointer rivo-card-polish min-w-0"
        >
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#1C2D47] to-[#0B1320] border border-[#2C425E] flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.15)]">
            <Friends3DIcon />
          </div>
          <p className="text-sm font-bold text-white mt-3 group-hover:text-[#38B6FF] transition-colors truncate">
            Friends
          </p>
          <p className="text-[11px] font-mono-num text-[#C7D0DA] mt-0.5 inline-flex items-center gap-1.5 max-w-full">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                onlineCount > 0 ? 'bg-emerald-400' : 'bg-[#64748B]'
              }`}
            />
            <span className="truncate">{onlineCount} online</span>
          </p>
        </button>
      </section>

      {/* 3. PLAY TOGETHER SECTION — 2:1 Hero Card + 2-Column 7-Game Grid (7th card spans 2 cols as 2:1) */}
      <section aria-label="Play together" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-display font-bold text-white tracking-tight flex items-center gap-2">
              <Gamepad2 className="w-5 h-5 text-[#38B6FF]" />
              <span>Play together</span>
            </h2>
            <p className="text-xs text-[#91A1B5] mt-0.5">
              3D multiplayer matches · Free &amp; RIVO Coin lobbies
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenGamesLobby}
            className="min-h-[40px] px-2 -mr-1 text-xs sm:text-sm font-semibold text-[#38B6FF] hover:text-white inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <span>Game rooms</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Hero Card: Space Traitor (aspect-ratio 2/1) */}
        <button
          type="button"
          onClick={() => onLaunchGame(FEATURED_GAME.id)}
          className="group relative block w-full aspect-[2/1] rounded-[20px] overflow-hidden bg-[#0C1422] border border-[#24364A] hover:border-[#38B6FF]/80 text-left transition-transform duration-150 active:scale-[0.97] cursor-pointer shadow-[0_14px_34px_rgba(0,0,0,0.48)]"
        >
          <GameThumbnailArt
            gameId={FEATURED_GAME.id}
            variant="hero"
            alt={FEATURED_GAME.name}
            priority
            className="group-hover:scale-[1.03] transition-transform duration-300"
          />
          {/* Bottom 40-50% dark legibility gradient */}
          <div
            className="absolute inset-x-0 bottom-0 h-[52%] pointer-events-none"
            style={{
              background:
                'linear-gradient(to top, rgba(5, 8, 15, 0.96) 0%, rgba(7, 10, 16, 0.72) 55%, rgba(7, 10, 16, 0) 100%)',
            }}
          />
          <div className="absolute inset-0 rounded-[20px] ring-1 ring-inset ring-white/12 pointer-events-none" />

          {/* Green LIVE dot + online count */}
          <div className="absolute top-2.5 left-2.5">
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#070A10]/80 border border-white/12 text-[10px] font-bold text-white">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34D399]" />
              <span className="tracking-wide text-emerald-300">LIVE</span>
              <span className="font-mono-num tabular-nums text-[#E2E8F0]">
                {getOnlineCount(FEATURED_GAME.id, 0)}
              </span>
            </span>
          </div>

          <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4 flex items-end justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <h3 className="text-base sm:text-xl font-display font-black text-white leading-tight truncate">
                {FEATURED_GAME.name}
              </h3>
              <p className="text-[11px] sm:text-xs text-[#CBD5E1] mt-0.5 truncate">
                {FEATURED_GAME.playersLabel}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#070A10]/85 border border-[#F5C542]/30 text-[10px] font-mono-num tabular-nums font-bold text-[#F5C542]">
                  <CoinIcon size="xs" />
                  <span>Entry {FEATURED_GAME.defaultEntryCoins}</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#070A10]/85 border border-[#F5C542]/45 text-[10px] font-mono-num tabular-nums font-bold text-[#FFE07D]">
                  <CoinIcon size="xs" />
                  <span>Prize {FEATURED_GAME.defaultPrizeCoins}</span>
                </span>
              </div>
            </div>
            <span className="shrink-0 px-4 py-2 rounded-xl rivo-electric-gradient text-white text-xs sm:text-sm font-extrabold shadow-lg">
              Play
            </span>
          </div>
        </button>

        {/* 2-Column Grid of 7 Games (aspect-ratio 4/5; odd last card spans both columns as 2/1) */}
        <div className="grid grid-cols-2 gap-3">
          {GRID_GAMES.map((game, idx) => {
            const isOddLastCard = GRID_GAMES.length % 2 === 1 && idx === GRID_GAMES.length - 1;
            return (
              <button
                key={game.id}
                type="button"
                onClick={() => onLaunchGame(game.id)}
                className={`group relative block w-full rounded-[20px] overflow-hidden bg-[#0C1422] border border-[#24364A] hover:border-[#38B6FF]/80 text-left transition-transform duration-150 active:scale-[0.97] cursor-pointer shadow-[0_10px_26px_rgba(0,0,0,0.45)] ${
                  isOddLastCard ? 'col-span-2 aspect-[2/1]' : 'aspect-[4/5]'
                }`}
              >
                <GameThumbnailArt
                  gameId={game.id}
                  variant="card"
                  alt={game.name}
                  className="group-hover:scale-[1.04] transition-transform duration-300"
                />
                <div
                  className="absolute inset-x-0 bottom-0 h-[46%] pointer-events-none"
                  style={{
                    background:
                      'linear-gradient(to top, rgba(5, 8, 15, 0.97) 0%, rgba(7, 10, 16, 0.72) 55%, rgba(7, 10, 16, 0) 100%)',
                  }}
                />
                <div className="absolute inset-0 rounded-[20px] ring-1 ring-inset ring-white/10 group-hover:ring-[#38B6FF]/45 pointer-events-none" />

                <div className="absolute top-2.5 left-2.5">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#070A10]/80 border border-white/12 text-[10px] font-bold text-white">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34D399]" />
                    <span className="tracking-wide text-emerald-300">LIVE</span>
                    <span className="font-mono-num tabular-nums text-[#E2E8F0]">
                      {getOnlineCount(game.id, idx + 1)}
                    </span>
                  </span>
                </div>

                <div className="absolute inset-x-0 bottom-0 p-2.5 sm:p-3 flex items-end justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm sm:text-base font-display font-black text-white leading-tight truncate">
                      {game.name}
                    </h3>
                    <p className="text-[11px] text-[#CBD5E1] mt-0.5 truncate">
                      {game.playersLabel}
                    </p>
                    <div className="flex flex-wrap items-center gap-1 mt-1.5">
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#070A10]/85 border border-[#F5C542]/30 text-[10px] font-mono-num tabular-nums font-bold text-[#F5C542]">
                        <CoinIcon size="xs" />
                        <span>Entry {game.defaultEntryCoins}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#070A10]/85 border border-[#F5C542]/45 text-[10px] font-mono-num tabular-nums font-bold text-[#FFE07D]">
                        <CoinIcon size="xs" />
                        <span>Prize {game.defaultPrizeCoins}</span>
                      </span>
                    </div>
                  </div>
                  {isOddLastCard && (
                    <span className="shrink-0 px-3.5 py-1.5 rounded-xl rivo-electric-gradient text-white text-xs font-extrabold shadow-lg">
                      Play
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. POPULAR ROOMS SECTION */}
      {popularRooms.length > 0 && (
        <section aria-label="Popular rooms" className="space-y-3 pt-1">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-display font-bold text-white tracking-tight flex items-center gap-2">
                <Mic className="w-5 h-5 text-[#38B6FF]" />
                <span>Popular rooms</span>
              </h2>
              <p className="text-xs text-[#91A1B5] mt-0.5">
                Live voice lounges happening right now
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('ROOMS')}
              className="min-h-[40px] px-2 -mr-1 text-xs sm:text-sm font-semibold text-[#38B6FF] hover:text-white inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <span>All rooms</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {popularRooms.map((room) => (
              <button
                key={room.id}
                type="button"
                onClick={() => onOpenRoom(room.id)}
                className="group relative rounded-[20px] bg-gradient-to-b from-[#132036] to-[#0B1220] border border-[#24364A] hover:border-[#38B6FF]/70 p-3 text-left transition-transform duration-150 active:scale-[0.97] cursor-pointer rivo-card-polish space-y-2.5 min-w-0"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-bold text-emerald-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    <span>LIVE</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono-num tabular-nums text-[#C7D0DA]">
                    <Users className="w-3 h-3 text-[#38B6FF]" />
                    <span>{room.participants?.length || room.seats?.filter((s) => s.occupantUid).length || 1}</span>
                  </span>
                </div>
                <div className="flex items-center gap-2.5 min-w-0">
                  <RivoAvatar
                    src={room.coverImage || room.ownerAvatar}
                    name={room.title}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs sm:text-sm font-bold text-white group-hover:text-[#38B6FF] transition-colors truncate">
                      {room.title}
                    </p>
                    <p className="text-[10px] text-[#91A1B5] truncate">
                      {room.category || 'Voice Lounge'}
                    </p>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
