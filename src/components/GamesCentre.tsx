import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Car,
  Check,
  Copy,
  Crown,
  Flame,
  Gamepad2,
  KeyRound,
  Lock,
  LogOut,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  Send,
  Smile,
  Sparkles,
  Target,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, rivoSocket } from '../lib/api';
import {
  DEFAULT_VOXEL_PRESETS,
  FREE_GAME_WIN_REWARD_COINS,
  GAME_QUICK_CHAT_PRESETS,
  PAID_ENTRY_FEE_OPTIONS,
  PLAY_TOGETHER_GAMES,
  calculateGamePrizePool,
  getPlayTogetherGame,
  getPresetVoxelForSlot,
  isBoardNo3DGame,
  isLandscapeMatchGame,
  isPortraitMatchGame,
  sanitizeVoxelCharacterConfig,
  type PaidPrizePayoutEntry,
  type PlayTogetherGameId,
  type VoxelCharacterConfig,
} from '../config/gamesConfig';
import { EMOTES_CATALOG, getEmoteById } from '../config/emotesConfig';
import { useGameMatchVoice } from '../lib/useGameMatchVoice';
import { EmoteImage } from './EmoteSystem';
import { GameThumbnailArt } from './MappedAssetArt';
import type { LudoStateView } from './games/LudoRoyaleBoard';
import type { TabletopGameId } from './games/Tabletop3DMatchView';
import type { KartRaceRoomStateView } from './games/KartSmashRaceView';
import type { SafeSpaceTraitorView } from './games/SpaceTraitor3DView';
import type { RaceCarSelection } from '../config/kartGarageConfig';
import { QuizBattleBoard, type QuizStateView } from './games/QuizBattleBoard';
import { ArcadeGameArenas, type ArcadeGameStateView } from './games/ArcadeGameArenas';
import { BoardGameWaitingRoom } from './games/BoardGameWaitingRoom';
import { FullscreenLandscapeMatchShell } from './games/FullscreenLandscapeMatchShell';
import { FullscreenPortraitBoardShell } from './games/FullscreenPortraitBoardShell';
import {
  PortraitBoardMatchView,
  type PortraitBoardGameId,
} from './games/portrait/PortraitBoardMatchView';
import { GameDetailPage, type CustomRoomLaunchOptions } from './games/GameDetailPage';
import { GameLoadingScreen } from './games/GameLoadingScreen';
import { PortraitLockOverlay } from './games/PortraitLockOverlay';
import { RivoAvatar } from './RivoBrand';
import { CoinIcon } from './CoinIcon';
import { triggerCoinFly } from './CoinFlyAnimation';
import { ScreenErrorBoundary, useToast } from './ToastAndErrorBoundary';
import type { GameType, OnlineFriendEntry } from '../types/rivo';

// Strictly lazy-load Three.js modules ONLY when a game stage, tabletop scene, racing stage, 3D lobby, Garage, or Character Editor opens
const Tabletop3DMatchView = lazy(() => import('./games/Tabletop3DMatchView'));
const KartSmashRaceView = lazy(() => import('./games/KartSmashRaceView'));
const SpaceTraitor3DView = lazy(() => import('./games/SpaceTraitor3DView'));
const KartGarageModal = lazy(() => import('./games/KartGarageModal'));
const GameStageShell = lazy(() => import('./games/GameStageShell'));
const GameLobby3D = lazy(() => import('./games/GameLobby3D'));
const VoxelCharacterEditor = lazy(() => import('./games/VoxelCharacterEditor'));

const LOCAL_CHARACTER_KEY = 'rivo_voxel_character_v1';

interface GameRoomPlayerView {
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
  isOffline?: boolean;
  offlineSinceMs?: number | null;
  forfeited?: boolean;
  paidCoins: number;
  score: number;
  color?: 'red' | 'blue' | 'green' | 'yellow';
  voxelCharacter?: VoxelCharacterConfig;
  selectedCar?: RaceCarSelection;
}

interface GameLobbyChatView {
  id: string;
  uid: string;
  username: string;
  text: string;
  createdAt: string;
}

interface GameLobbyEmoteView {
  id: string;
  uid: string;
  username: string;
  emoteId: string;
  createdAt: number;
}

interface WeeklyLeaderEntry {
  uid: string;
  username: string;
  avatarUrl: string;
  wins: number;
  points: number;
  bestScore: number;
}

interface GameRoomView {
  id: string;
  roomCode: string;
  title: string;
  gameId: PlayTogetherGameId;
  mode: 'FREE' | 'PAID';
  entryFeeCoins: number;
  platformFeeRate: number;
  totalEscrowCoins: number;
  prizePoolCoins: number;
  platformFeeCoins: number;
  minPlayers: number;
  maxPlayers: number;
  timeLimitSec?: number;
  isPractice?: boolean;
  isPrivate: boolean;
  hasPassword: boolean;
  hostUid: string;
  status: 'WAITING' | 'PLAYING' | 'COMING_SOON' | 'FINISHED' | 'CANCELLED';
  players: GameRoomPlayerView[];
  invitedUids: string[];
  lobbyMessages?: GameLobbyChatView[];
  lobbyEmotes?: GameLobbyEmoteView[];
  ludo: LudoStateView | null;
  quiz: QuizStateView | null;
  arcade?: ArcadeGameStateView | null;
  kartRace?: KartRaceRoomStateView | null;
  spaceTraitor?: SafeSpaceTraitorView | null;
  winnerUid: string | null;
  winnerName: string | null;
  payoutCoins: number;
  payouts?: PaidPrizePayoutEntry[];
  xpAwardedByUid?: Record<string, number>;
  streakBonusCoins?: number;
  winnerStreakCount?: number;
  weeklyTop3?: WeeklyLeaderEntry[];
  cancelReason: string | null;
  createdAt: string;
}

interface DailyMissionView {
  id: string;
  title: string;
  description: string;
  metric: 'played' | 'won';
  target: number;
  rewardCoins: number;
  progress: number;
  claimed: boolean;
  claimable: boolean;
}

interface GameHubMetaPayload {
  playedToday: number;
  wonToday: number;
  currentWinStreak: number;
  bestWinStreak: number;
  streakBonusEarnedToday: number;
  streakBonusDailyCap: number;
  missions: DailyMissionView[];
  favoriteGameIds?: string[];
  voxelCharacter: VoxelCharacterConfig;
  weeklyLeaderboards: Record<PlayTogetherGameId, WeeklyLeaderEntry[]>;
  gameOnlineCounts?: Record<string, number>;
}

const FEATURED_GAME = PLAY_TOGETHER_GAMES.find((g) => g.id === 'space_traitor') || PLAY_TOGETHER_GAMES[0];
const GRID_GAMES = PLAY_TOGETHER_GAMES.filter((g) => g.id !== FEATURED_GAME.id);

function normalizeInitialGameId(initialGame?: GameType | null): PlayTogetherGameId | null {
  if (!initialGame) return null;
  if (getPlayTogetherGame(initialGame)) return initialGame as PlayTogetherGameId;
  if (initialGame === 'carrom') return 'carrom_adda';
  if (initialGame === 'pool') return 'pool_8ball';
  if (initialGame === 'battle_quiz') return 'quiz_battle';
  if (initialGame === 'space_mafia' || initialGame === 'spy') return 'space_traitor';
  if (initialGame === 'lucky_catch') return 'lucky_fishing';
  return 'ludo_royale';
}

function readLocalVoxelCharacter(): VoxelCharacterConfig {
  try {
    const raw = window.localStorage.getItem(LOCAL_CHARACTER_KEY);
    if (raw) return sanitizeVoxelCharacterConfig(JSON.parse(raw));
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_VOXEL_PRESETS[0].config };
}

export function GamesCentre({
  initialGame = null,
  onClearInitialGame,
  onOpenUserProfile,
}: {
  initialGame?: GameType | null;
  onClearInitialGame?: () => void;
  onOpenUserProfile?: (uid: string) => void;
}) {
  const { rivoUser, wallet, refreshAccount } = useAuth();
  const toast = useToast();

  const [hubTab, setHubTab] = useState<'PLAY_TOGETHER' | 'GAME_ROOMS'>('PLAY_TOGETHER');
  const [rooms, setRooms] = useState<GameRoomView[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [filterGameId, setFilterGameId] = useState<string>('ALL');
  const [activeRoom, setActiveRoom] = useState<GameRoomView | null>(null);
  const [busy, setBusy] = useState(false);

  // Hide floating mini voice room bubble while inside an active game match
  useEffect(() => {
    const active = Boolean(
      activeRoom && (activeRoom.status === 'PLAYING' || activeRoom.status === 'FINISHED')
    );
    (window as unknown as { __rivoGameMatchActive?: boolean }).__rivoGameMatchActive = active;
    window.dispatchEvent(new CustomEvent('rivo:game-match-active', { detail: { active } }));
    return () => {
      (window as unknown as { __rivoGameMatchActive?: boolean }).__rivoGameMatchActive = false;
      window.dispatchEvent(new CustomEvent('rivo:game-match-active', { detail: { active: false } }));
    };
  }, [activeRoom?.id, activeRoom?.status]);

  // Selected Game Detail Page, Favorites & Loading Screen Launch State
  const [selectedGameId, setSelectedGameId] = useState<PlayTogetherGameId | null>(null);
  const [favoriteGameIds, setFavoriteGameIds] = useState<string[]>([]);
  const [pendingLaunch, setPendingLaunch] = useState<{
    gameId: PlayTogetherGameId;
    run: () => Promise<GameRoomView>;
    toastTitle: string;
    toastBody: (room: GameRoomView) => string;
  } | null>(null);
  const stagedRoomRef = useRef<GameRoomView | null>(null);

  // Missions, Streaks, Leaderboards & Custom Voxel Character
  const [hubMeta, setHubMeta] = useState<GameHubMetaPayload | null>(null);
  const [myCharacter, setMyCharacter] = useState<VoxelCharacterConfig>(() => readLocalVoxelCharacter());
  const [editorOpen, setEditorOpen] = useState(false);
  const [kartGarageOpen, setKartGarageOpen] = useState(false);
  const [savingCharacter, setSavingCharacter] = useState(false);
  const [claimingMissionId, setClaimingMissionId] = useState<string | null>(null);

  // Lobby Chat & Transparent Emotes
  const [lobbyChatText, setLobbyChatText] = useState('');
  const [showLobbyEmotes, setShowLobbyEmotes] = useState(false);

  // Create Game Room Modal State
  const [createOpen, setCreateOpen] = useState(false);
  const [createGameId, setCreateGameId] = useState<PlayTogetherGameId>('space_traitor');
  const [createMode, setCreateMode] = useState<'FREE' | 'PAID'>('FREE');
  const [createEntryFee, setCreateEntryFee] = useState<number>(100);
  const [createMaxPlayers, setCreateMaxPlayers] = useState<number>(4);
  const [createPrivate, setCreatePrivate] = useState<boolean>(false);
  const [createPassword, setCreatePassword] = useState<string>('');
  const [createTitle, setCreateTitle] = useState<string>('');

  // Join by Code / Password Gate
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [passwordPromptRoom, setPasswordPromptRoom] = useState<GameRoomView | null>(null);
  const [passwordAttempt, setPasswordAttempt] = useState('');

  // Invite Friends Modal
  const [inviteOpen, setInviteOpen] = useState(false);
  const [friendsList, setFriendsList] = useState<OnlineFriendEntry[]>([]);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const selectedCreateGame = useMemo(
    () => getPlayTogetherGame(createGameId) || PLAY_TOGETHER_GAMES[0],
    [createGameId]
  );

  // Shared live match voice engine (reuses voice rooms engine, channelId = activeRoom.id)
  const activeGameSpec = activeRoom ? getPlayTogetherGame(activeRoom.gameId) : null;
  const matchVoice = useGameMatchVoice({
    matchId: activeRoom ? activeRoom.id : null,
    myUid: rivoUser?.uid || null,
    players: activeRoom?.players || [],
    supportsTeams: Boolean(activeGameSpec?.supportsTeams),
  });

  const loadRooms = useCallback(async () => {
    try {
      const res = await apiRequest<{ rooms: GameRoomView[] }>('/api/game-rooms');
      setRooms(res.rooms || []);
    } catch {
      // keep existing state
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  const loadHubMeta = useCallback(async () => {
    try {
      const meta = await apiRequest<GameHubMetaPayload>('/api/games/hub-meta');
      setHubMeta(meta);
      if (Array.isArray(meta.favoriteGameIds)) {
        setFavoriteGameIds(meta.favoriteGameIds);
      }
      if (meta.voxelCharacter) {
        const clean = sanitizeVoxelCharacterConfig(meta.voxelCharacter);
        setMyCharacter(clean);
        try {
          window.localStorage.setItem(LOCAL_CHARACTER_KEY, JSON.stringify(clean));
        } catch {
          // ignore
        }
      }
    } catch {
      // non-blocking
    }
  }, []);

  useEffect(() => {
    void Promise.all([loadRooms(), loadHubMeta()]);
  }, [loadRooms, loadHubMeta]);

  // Reconnect automatically if the user already has a live running match
  const checkedReconnectRef = useRef(false);
  useEffect(() => {
    if (!rivoUser?.uid || checkedReconnectRef.current) return;
    checkedReconnectRef.current = true;
    void apiRequest<{ room: GameRoomView | null }>('/api/game-rooms/active/me')
      .then((res) => {
        if (res.room && (res.room.status === 'PLAYING' || res.room.status === 'WAITING')) {
          setActiveRoom((prev) => prev || res.room);
          if (res.room.status === 'PLAYING') {
            toast.info('Reconnected to Match', `Resumed ${res.room.title}.`);
          }
        }
      })
      .catch(() => {
        // non-blocking
      });
  }, [rivoUser?.uid, toast]);

  useEffect(() => {
    const normalized = normalizeInitialGameId(initialGame);
    if (!normalized) return;
    const spec = getPlayTogetherGame(normalized);
    if (spec) {
      setSelectedGameId(spec.id);
    }
    onClearInitialGame?.();
  }, [initialGame, onClearInitialGame]);

  useEffect(() => {
    const unsub = rivoSocket.subscribe((msg: any) => {
      if (msg.type === 'game_room:updated' && msg.room) {
        const updated = msg.room as GameRoomView;
        setActiveRoom((prev) => {
          if (
            prev &&
            prev.id === updated.id &&
            prev.status !== 'FINISHED' &&
            updated.status === 'FINISHED'
          ) {
            if (updated.winnerUid === rivoUser?.uid) {
              const totalWon = (updated.payoutCoins || 0) + (updated.streakBonusCoins || 0);
              if (totalWon > 0) {
                triggerCoinFly({ amount: totalWon });
              }
            }
            void loadHubMeta();
          }
          return prev && prev.id === updated.id ? updated : prev;
        });
        setRooms((prev) => {
          const exists = prev.some((r) => r.id === updated.id);
          if (updated.status === 'CANCELLED') {
            return prev.filter((r) => r.id !== updated.id);
          }
          return exists ? prev.map((r) => (r.id === updated.id ? updated : r)) : [updated, ...prev];
        });
      } else if (msg.type === 'game_room:list_updated') {
        void loadRooms();
      }
    });
    return unsub;
  }, [loadRooms, loadHubMeta, rivoUser?.uid]);

  const openGamePage = (gameId: PlayTogetherGameId) => {
    setSelectedGameId(gameId);
  };

  const handleToggleFavorite = async (gameId: PlayTogetherGameId) => {
    const wasFav = favoriteGameIds.includes(gameId);
    setFavoriteGameIds((prev) =>
      wasFav ? prev.filter((id) => id !== gameId) : [...prev, gameId]
    );
    try {
      const res = await apiRequest<{ favoriteGameIds: string[]; isFavorite: boolean }>(
        '/api/games/favorite',
        { method: 'POST', body: { gameId } }
      );
      if (Array.isArray(res.favoriteGameIds)) {
        setFavoriteGameIds(res.favoriteGameIds);
      }
    } catch {
      // Revert on failure
      setFavoriteGameIds((prev) =>
        wasFav ? [...prev, gameId] : prev.filter((id) => id !== gameId)
      );
    }
  };

  const launchViaLoadingScreen = (
    gameId: PlayTogetherGameId,
    run: () => Promise<GameRoomView>,
    toastTitle: string,
    toastBody: (room: GameRoomView) => string
  ) => {
    stagedRoomRef.current = null;
    setPendingLaunch({ gameId, run, toastTitle, toastBody });
  };

  const handleCreateFriendsRoom = (gameId: PlayTogetherGameId) => {
    const spec = getPlayTogetherGame(gameId);
    launchViaLoadingScreen(
      gameId,
      async () => {
        const res = await apiRequest<{ room: GameRoomView }>('/api/game-rooms', {
          method: 'POST',
          body: {
            gameId,
            mode: 'FREE',
            entryFeeCoins: 0,
            maxPlayers: spec?.maxPlayers || 4,
            timeLimitSec: spec?.defaultTimeLimitSec || 30,
            isPrivate: true,
          },
        });
        return res.room;
      },
      'Private Room Ready',
      (room) => `Share code ${room.roomCode} with your friends to start.`
    );
  };

  const handleQuickMatch = (gameId: PlayTogetherGameId, mode: 'FREE' | 'PAID', entryFeeCoins: number) => {
    launchViaLoadingScreen(
      gameId,
      async () => {
        const res = await apiRequest<{ room: GameRoomView; joinedExisting?: boolean }>(
          '/api/game-rooms/quick-match',
          {
            method: 'POST',
            body: { gameId, mode, entryFeeCoins },
          }
        );
        return res.room;
      },
      'Quick Match Found',
      (room) => `Entered ${room.title} (${room.roomCode}).`
    );
  };

  const handleCreateCustomRoomFromDetail = (opts: CustomRoomLaunchOptions) => {
    launchViaLoadingScreen(
      opts.gameId,
      async () => {
        const res = await apiRequest<{ room: GameRoomView }>('/api/game-rooms', {
          method: 'POST',
          body: {
            gameId: opts.gameId,
            mode: opts.mode,
            entryFeeCoins: opts.mode === 'PAID' ? opts.entryFeeCoins : 0,
            maxPlayers: opts.maxPlayers,
            timeLimitSec: opts.timeLimitSec,
            isPrivate: opts.isPrivate,
            password: opts.password || undefined,
          },
        });
        return res.room;
      },
      'Custom Room Created',
      (room) => `Room ${room.roomCode} is open (${room.timeLimitSec || opts.timeLimitSec}s timer).`
    );
  };

  const handleStartPractice = (gameId: PlayTogetherGameId) => {
    const spec = getPlayTogetherGame(gameId);
    launchViaLoadingScreen(
      gameId,
      async () => {
        const res = await apiRequest<{ room: GameRoomView }>('/api/game-rooms', {
          method: 'POST',
          body: {
            gameId,
            mode: 'FREE',
            entryFeeCoins: 0,
            maxPlayers: spec?.minPlayers || 2,
            timeLimitSec: spec?.defaultTimeLimitSec || 30,
            isPrivate: true,
            isPractice: true,
          },
        });
        return res.room;
      },
      'Practice Mode Ready',
      () => 'Practice match — 0 coins, XP & daily tasks count.'
    );
  };

  const handleFillPracticeBots = async () => {
    if (!activeRoom || busy) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ room: GameRoomView }>(
        `/api/game-rooms/${activeRoom.id}/fill-bots`,
        { method: 'POST' }
      );
      setActiveRoom(res.room);
      toast.success('Practice Bots Added', 'Empty seats filled with Practice bots. Ready to start!');
    } catch (err: any) {
      toast.error('Cannot Add Bots', err.message || 'Bots are allowed in Free mode only.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setCreateOpen(false);
    launchViaLoadingScreen(
      createGameId,
      async () => {
        const res = await apiRequest<{ room: GameRoomView }>('/api/game-rooms', {
          method: 'POST',
          body: {
            gameId: createGameId,
            mode: createMode,
            entryFeeCoins: createMode === 'PAID' ? createEntryFee : 0,
            maxPlayers: createMaxPlayers,
            isPrivate: createPrivate || createPassword.trim().length > 0,
            password: createPassword.trim() || undefined,
            title: createTitle.trim() || undefined,
          },
        });
        return res.room;
      },
      'Game Room Created',
      (room) => `Room ${room.roomCode} is ready. Share the code or tap Start!`
    );
  };

  const handleJoinRoom = async (
    idOrCode: string,
    password?: string,
    hintGameId?: PlayTogetherGameId
  ) => {
    const trimmed = idOrCode.trim();
    if (!trimmed || busy) return;
    const knownRoom = rooms.find(
      (r) => r.id === trimmed || r.roomCode.toUpperCase() === trimmed.toUpperCase()
    );
    const targetGameId: PlayTogetherGameId =
      hintGameId || knownRoom?.gameId || selectedGameId || 'space_traitor';

    setPasswordPromptRoom(null);
    setPasswordAttempt('');
    setJoinCodeInput('');

    launchViaLoadingScreen(
      targetGameId,
      async () => {
        const res = await apiRequest<{ room: GameRoomView }>(
          `/api/game-rooms/${encodeURIComponent(trimmed)}/join`,
          {
            method: 'POST',
            body: { password: password || undefined },
          }
        );
        return res.room;
      },
      'Joined Game Room',
      (room) => `Entered ${room.title} (${room.roomCode})`
    );
  };

  const openCreateForGame = (gameId: PlayTogetherGameId) => {
    const spec = getPlayTogetherGame(gameId);
    if (!spec) return;
    setCreateGameId(spec.id);
    setCreateMaxPlayers(Math.min(4, spec.maxPlayers));
    setCreateTitle('');
    setCreatePassword('');
    setCreateOpen(true);
  };

  const handleSaveCharacter = async (config: VoxelCharacterConfig) => {
    setSavingCharacter(true);
    try {
      const res = await apiRequest<{ voxelCharacter: VoxelCharacterConfig }>('/api/games/character', {
        method: 'POST',
        body: { character: config },
      });
      const clean = sanitizeVoxelCharacterConfig(res.voxelCharacter || config);
      setMyCharacter(clean);
      try {
        window.localStorage.setItem(LOCAL_CHARACTER_KEY, JSON.stringify(clean));
      } catch {
        // ignore
      }
      setEditorOpen(false);
      toast.success('Character Saved', 'Your 3D voxel hero is equipped for all games!');
      void loadHubMeta();
    } catch (err: any) {
      toast.error('Save Failed', err.message || 'Could not save character.');
    } finally {
      setSavingCharacter(false);
    }
  };

  const handleClaimMission = async (missionId: string) => {
    if (claimingMissionId) return;
    setClaimingMissionId(missionId);
    try {
      const res = await apiRequest<{ rewardCoins: number; meta: GameHubMetaPayload }>(
        `/api/games/missions/${encodeURIComponent(missionId)}/claim`,
        { method: 'POST' }
      );
      if (res.meta) setHubMeta(res.meta);
      if (res.rewardCoins > 0) {
        triggerCoinFly({ amount: res.rewardCoins });
      }
      toast.success('Mission Reward Claimed', `+${res.rewardCoins} RIVO Coins added to your wallet!`);
      void refreshAccount();
    } catch (err: any) {
      toast.error('Claim Failed', err.message || 'Mission not ready yet.');
    } finally {
      setClaimingMissionId(null);
    }
  };

  const handleToggleReady = async () => {
    if (!activeRoom || busy) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ room: GameRoomView }>(`/api/game-rooms/${activeRoom.id}/ready`, {
        method: 'POST',
      });
      setActiveRoom(res.room);
    } catch (err: any) {
      toast.error('Ready Failed', err.message || 'Could not update ready state.');
    } finally {
      setBusy(false);
    }
  };

  const [portraitHudTimer, setPortraitHudTimer] = useState<{
    text: string;
    urgent: boolean;
    roundLabel?: string;
  }>({ text: '0:25', urgent: false });

  const handlePortraitTimerUpdate = useCallback(
    (text: string, urgent: boolean, roundLabel?: string) => {
      setPortraitHudTimer((prev) =>
        prev.text === text && prev.urgent === urgent && prev.roundLabel === roundLabel
          ? prev
          : { text, urgent, roundLabel }
      );
    },
    []
  );

  const handleStartGame = async () => {
    if (!activeRoom || busy) return;
    const willBePortrait = isPortraitMatchGame(activeRoom.gameId);
    const willBeLandscape = isLandscapeMatchGame(activeRoom.gameId);
    const hasEnoughPlayers =
      activeRoom.players.length >= Math.max(2, activeRoom.minPlayers || 2);
    // Request fullscreen synchronously inside the tap gesture so Android Chrome allows it cleanly
    if (
      (willBePortrait || willBeLandscape) &&
      hasEnoughPlayers &&
      typeof document !== 'undefined'
    ) {
      try {
        if (
          !document.fullscreenElement &&
          typeof document.documentElement?.requestFullscreen === 'function'
        ) {
          void document.documentElement
            .requestFullscreen({ navigationUI: 'hide' } as any)
            .then(() => {
              const orientation = (window.screen as any)?.orientation;
              if (orientation && typeof orientation.lock === 'function') {
                return orientation
                  .lock(willBePortrait ? 'portrait' : 'landscape')
                  .catch(() => {});
              }
            })
            .catch(() => {});
        }
      } catch {
        // Match shell provides the graceful rotate overlay fallback
      }
    }
    setBusy(true);
    try {
      const res = await apiRequest<{ room: GameRoomView }>(`/api/game-rooms/${activeRoom.id}/start`, {
        method: 'POST',
      });
      setActiveRoom(res.room);
    } catch (err: any) {
      if (
        (willBePortrait || willBeLandscape) &&
        typeof document !== 'undefined' &&
        document.fullscreenElement
      ) {
        void document.exitFullscreen?.().catch(() => {});
      }
      toast.error('Cannot Start Yet', err.message || 'Waiting for players to ready up.');
    } finally {
      setBusy(false);
    }
  };

  const handlePlayAgain = async () => {
    if (!activeRoom || busy) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ room: GameRoomView }>(`/api/game-rooms/${activeRoom.id}/play-again`, {
        method: 'POST',
      });
      setActiveRoom(res.room);
      void refreshAccount();
    } catch (err: any) {
      toast.error('Rematch Failed', err.message || 'Could not start rematch.');
    } finally {
      setBusy(false);
    }
  };

  const handleLeaveRoom = async () => {
    if (!activeRoom || busy) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ refundedCoins?: number }>(
        `/api/game-rooms/${activeRoom.id}/leave`,
        { method: 'POST' }
      );
      setActiveRoom(null);
      if (res.refundedCoins && res.refundedCoins > 0) {
        toast.success('Left Room & Refunded', `${res.refundedCoins.toLocaleString()} coins refunded to your wallet.`);
      } else {
        toast.info('Left Game Room', 'Returned to Game Hub.');
      }
      void Promise.all([loadRooms(), loadHubMeta(), refreshAccount()]);
    } catch (err: any) {
      toast.error('Leave Failed', err.message || 'Unable to leave room.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelRoom = async () => {
    if (!activeRoom || busy) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ totalRefundedCoins?: number }>(
        `/api/game-rooms/${activeRoom.id}/cancel`,
        { method: 'POST', body: { reason: 'Cancelled by host' } }
      );
      setActiveRoom(null);
      if (res.totalRefundedCoins && res.totalRefundedCoins > 0) {
        toast.success(
          'Room Cancelled · Full Refund Issued',
          `${res.totalRefundedCoins.toLocaleString()} coins refunded across all paid players.`
        );
      } else {
        toast.info('Room Cancelled', 'The lobby has been closed.');
      }
      void Promise.all([loadRooms(), refreshAccount()]);
    } catch (err: any) {
      toast.error('Cancel Failed', err.message || 'Only host can cancel.');
    } finally {
      setBusy(false);
    }
  };

  const handleGameAction = async (payload: Record<string, unknown>) => {
    if (!activeRoom || busy) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ room: GameRoomView }>(
        `/api/game-rooms/${activeRoom.id}/action`,
        { method: 'POST', body: payload }
      );
      const prevStatus = activeRoom.status;
      setActiveRoom(res.room);
      if (prevStatus !== 'FINISHED' && res.room.status === 'FINISHED') {
        if (res.room.winnerUid === rivoUser?.uid) {
          const totalWon = (res.room.payoutCoins || 0) + (res.room.streakBonusCoins || 0);
          if (totalWon > 0) triggerCoinFly({ amount: totalWon });
        }
        void Promise.all([refreshAccount(), loadHubMeta()]);
      }
    } catch (err: any) {
      toast.error('Move Rejected', err.message || 'Invalid move.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendLobbyChat = async (textToSend?: string) => {
    const clean = (textToSend ?? lobbyChatText).trim();
    if (!activeRoom || !clean) return;
    try {
      const res = await apiRequest<{ room: GameRoomView }>(`/api/game-rooms/${activeRoom.id}/chat`, {
        method: 'POST',
        body: { text: clean },
      });
      setActiveRoom(res.room);
      if (!textToSend) setLobbyChatText('');
    } catch (err: any) {
      toast.error('Chat Error', err.message || 'Could not send message.');
    }
  };

  const handleSendLobbyEmote = async (emoteId: string) => {
    if (!activeRoom) return;
    try {
      const res = await apiRequest<{ room: GameRoomView }>(`/api/game-rooms/${activeRoom.id}/emote`, {
        method: 'POST',
        body: { emoteId },
      });
      setActiveRoom(res.room);
      setShowLobbyEmotes(false);
    } catch (err: any) {
      toast.error('Emote Error', err.message || 'Could not send emote.');
    }
  };

  const handleOpenInviteFriends = async () => {
    setInviteOpen(true);
    setLoadingFriends(true);
    try {
      const res = await apiRequest<{ friends?: OnlineFriendEntry[]; onlineFriends?: OnlineFriendEntry[] }>(
        '/api/friends/online'
      );
      setFriendsList(res.friends || res.onlineFriends || []);
    } catch {
      setFriendsList([]);
    } finally {
      setLoadingFriends(false);
    }
  };

  const handleSendFriendInvite = async (targetUid: string, username: string) => {
    if (!activeRoom) return;
    try {
      await apiRequest(`/api/game-rooms/${activeRoom.id}/invite`, {
        method: 'POST',
        body: { targetUid },
      });
      toast.success('Invite Sent', `Invited ${username} to join ${activeRoom.roomCode}`);
    } catch (err: any) {
      toast.error('Invite Failed', err.message || 'Unable to send invite.');
    }
  };

  const handleCopyInviteLink = () => {
    if (!activeRoom || typeof window === 'undefined') return;
    const shareUrl = `${window.location.origin}/?gameRoom=${activeRoom.roomCode}`;
    navigator.clipboard?.writeText(shareUrl).catch(() => {});
    setCopiedLink(true);
    toast.success('Invite Link Copied', `Code ${activeRoom.roomCode} copied to clipboard.`);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  const filteredRooms = useMemo(() => {
    if (filterGameId === 'ALL') return rooms;
    return rooms.filter((r) => r.gameId === filterGameId);
  }, [rooms, filterGameId]);

  const getOnlineCount = (gameId: PlayTogetherGameId, idx: number): number => {
    const live = hubMeta?.gameOnlineCounts?.[gameId];
    if (typeof live === 'number') return live;
    return [42, 38, 29, 24, 19, 16, 22, 31][idx % 8];
  };

  // =========================================================================
  // GAME LOADING SCREEN (FIRST-TIME ASSET CACHE + ROOM LAUNCH)
  // =========================================================================
  if (pendingLaunch) {
    return (
      <>
        <PortraitLockOverlay />
        <GameLoadingScreen
          gameId={pendingLaunch.gameId}
          onLaunchTask={async () => {
            const room = await pendingLaunch.run();
            stagedRoomRef.current = room;
          }}
          onReady={() => {
            const readyRoom = stagedRoomRef.current;
            if (readyRoom) {
              setActiveRoom(readyRoom);
              toast.success(pendingLaunch.toastTitle, pendingLaunch.toastBody(readyRoom));
              void Promise.all([loadRooms(), refreshAccount()]);
            }
            stagedRoomRef.current = null;
            setPendingLaunch(null);
          }}
          onCancel={() => {
            stagedRoomRef.current = null;
            setPendingLaunch(null);
          }}
        />
      </>
    );
  }

  // =========================================================================
  // ACTIVE ROOM VIEW (BOARD GAMES: NO 3D / FULLSCREEN LANDSCAPE | 3D GAMES: 3D LOBBY)
  // =========================================================================
  if (activeRoom && rivoUser) {
    const spec = getPlayTogetherGame(activeRoom.gameId);
    const isHost = activeRoom.hostUid === rivoUser.uid;
    const mySeat = activeRoom.players.find((p) => p.uid === rivoUser.uid);
    const projectedFullPrize = calculateGamePrizePool(activeRoom.entryFeeCoins, activeRoom.maxPlayers);
    const isPlayingOrFinished = activeRoom.status === 'PLAYING' || activeRoom.status === 'FINISHED';
    const isNo3D = isBoardNo3DGame(activeRoom.gameId);
    const isPortraitMatch = isPortraitMatchGame(activeRoom.gameId);
    const isLandscapeMatch = isLandscapeMatchGame(activeRoom.gameId);
    const weeklyTop3 =
      activeRoom.weeklyTop3 || hubMeta?.weeklyLeaderboards?.[activeRoom.gameId] || [];

    const effectivePrizeCoins =
      activeRoom.mode === 'PAID'
        ? activeRoom.prizePoolCoins || projectedFullPrize.winnerPrize
        : FREE_GAME_WIN_REWARD_COINS;

    const stagePlayers = activeRoom.players.map((p, idx) => ({
      uid: p.uid,
      username: p.username,
      config: p.voxelCharacter
        ? sanitizeVoxelCharacterConfig(p.voxelCharacter)
        : p.uid === rivoUser.uid
          ? myCharacter
          : getPresetVoxelForSlot(idx),
      isWinner: activeRoom.winnerUid === p.uid,
    }));

    const latestEmote = activeRoom.lobbyEmotes?.[activeRoom.lobbyEmotes.length - 1] || null;
    const myXpAwarded = activeRoom.xpAwardedByUid?.[rivoUser.uid];

    // -----------------------------------------------------------------------
    // A0. FULL-SCREEN PORTRAIT BOARD GAMES (Ludo, Carrom, 8 Ball Pool, Chess)
    //     Vertical mobile layout, player cards only (NO characters), safe areas
    // -----------------------------------------------------------------------
    if (isPlayingOrFinished && isPortraitMatch) {
      return (
        <ScreenErrorBoundary screenName={`${spec?.name || 'Board Game'} Match`}>
          <FullscreenPortraitBoardShell
            gameTitle={spec?.name || 'RIVO Board Match'}
            roomCode={activeRoom.roomCode}
            mode={activeRoom.mode}
            prizePoolCoins={effectivePrizeCoins}
            timerText={portraitHudTimer.text}
            timerUrgent={portraitHudTimer.urgent}
            roundLabel={portraitHudTimer.roundLabel}
            chatMessages={activeRoom.lobbyMessages || []}
            myUid={rivoUser.uid}
            voice={matchVoice}
            voicePlayers={activeRoom.players}
            matchEnded={activeRoom.status === 'FINISHED'}
            onSendChat={(text) => void handleSendLobbyChat(text)}
            onLeaveMatch={() => void handleLeaveRoom()}
          >
            {(shellControls) => (
              <PortraitBoardMatchView
                gameId={activeRoom.gameId as PortraitBoardGameId}
                gameTitle={spec?.name || 'Board Match'}
                mode={activeRoom.mode}
                players={activeRoom.players}
                myUid={rivoUser.uid}
                ludo={activeRoom.ludo || null}
                arcade={activeRoom.arcade || null}
                speakingUids={matchVoice.speakingUids}
                busy={busy}
                isFinished={activeRoom.status === 'FINISHED'}
                winnerUid={activeRoom.winnerUid}
                prizePoolCoins={effectivePrizeCoins}
                payouts={activeRoom.payouts}
                shellControls={shellControls}
                onAction={(action, payload) =>
                  handleGameAction({ type: action, ...(payload || {}) })
                }
                onPlayAgain={() => void handlePlayAgain()}
                onBackToHub={() => {
                  setActiveRoom(null);
                  void Promise.all([loadRooms(), loadHubMeta(), refreshAccount()]);
                }}
                onTimerUpdate={handlePortraitTimerUpdate}
              />
            )}
          </FullscreenPortraitBoardShell>
        </ScreenErrorBoundary>
      );
    }

    // -----------------------------------------------------------------------
    // A. FULL-SCREEN LANDSCAPE ACTIVE MATCH (Space Traitor, Kart Smash,
    //    Lucky Fishing, Quiz Battle) — landscape rule preserved untouched
    // -----------------------------------------------------------------------
    if (isPlayingOrFinished && isLandscapeMatch) {
      return (
        <ScreenErrorBoundary screenName={`${spec?.name || 'Game'} Match`}>
          <FullscreenLandscapeMatchShell
            gameName={spec?.name || 'RIVO Match'}
            roomCode={activeRoom.roomCode}
            mode={activeRoom.mode}
            prizeCoins={effectivePrizeCoins}
            isFinished={activeRoom.status === 'FINISHED'}
            busy={busy}
            messages={activeRoom.lobbyMessages || []}
            emotes={activeRoom.lobbyEmotes || []}
            voice={matchVoice}
            players={activeRoom.players}
            myUid={rivoUser.uid}
            showQualityControl
            onLeaveConfirm={() => void handleLeaveRoom()}
            onSendChat={(text) => void handleSendLobbyChat(text)}
            onSendEmote={(emoteId) => void handleSendLobbyEmote(emoteId)}
          >
            {isNo3D ? (
              <Suspense
                fallback={
                  <div className="w-full h-full bg-[#0A090B] flex items-center justify-center text-xs font-bold text-[#9BB0C9]">
                    Loading 3D {spec?.name || 'Tabletop'} Scene...
                  </div>
                }
              >
                <Tabletop3DMatchView
                  gameType={activeRoom.gameId as TabletopGameId}
                  mode={activeRoom.mode}
                  players={activeRoom.players}
                  myUid={rivoUser.uid}
                  ludo={activeRoom.ludo || undefined}
                  arcade={activeRoom.arcade || undefined}
                  speakingUids={matchVoice.speakingUids}
                  busy={busy}
                  prizeCoins={effectivePrizeCoins}
                  payouts={activeRoom.payouts}
                  xpAwarded={myXpAwarded}
                  winnerUid={activeRoom.winnerUid}
                  onAction={(action, payload) =>
                    handleGameAction({ type: action, ...(payload || {}) })
                  }
                  onPlayAgain={() => void handlePlayAgain()}
                  onExit={() => {
                    setActiveRoom(null);
                    void Promise.all([loadRooms(), loadHubMeta()]);
                  }}
                />
              </Suspense>
            ) : activeRoom.gameId === 'kart_smash' && activeRoom.kartRace ? (
              <Suspense
                fallback={
                  <div className="w-full h-full bg-[#090B12] flex items-center justify-center text-xs font-bold text-[#F5C542]">
                    Loading 3D Golden-Hour City Circuit...
                  </div>
                }
              >
                <KartSmashRaceView
                  roomId={activeRoom.id}
                  mode={activeRoom.mode}
                  myUid={rivoUser.uid}
                  kartRace={activeRoom.kartRace}
                  isFinished={activeRoom.status === 'FINISHED'}
                  speakingUids={matchVoice.speakingUids}
                  prizeCoins={effectivePrizeCoins}
                  payouts={activeRoom.payouts}
                  xpAwarded={myXpAwarded}
                  busy={busy}
                  onPlayAgain={() => void handlePlayAgain()}
                  onExit={() => {
                    setActiveRoom(null);
                    void Promise.all([loadRooms(), loadHubMeta(), refreshAccount()]);
                  }}
                />
              </Suspense>
            ) : activeRoom.gameId === 'space_traitor' && activeRoom.spaceTraitor ? (
              <Suspense
                fallback={
                  <div className="w-full h-full bg-[#050A14] flex items-center justify-center text-xs font-bold text-cyan-300">
                    Loading 3D Starship Orion-IX...
                  </div>
                }
              >
                <SpaceTraitor3DView
                  roomId={activeRoom.id}
                  mode={activeRoom.mode}
                  myUid={rivoUser.uid}
                  spaceTraitor={activeRoom.spaceTraitor}
                  isFinished={activeRoom.status === 'FINISHED'}
                  speakingUids={matchVoice.speakingUids}
                  prizeCoins={effectivePrizeCoins}
                  payouts={activeRoom.payouts}
                  xpAwarded={myXpAwarded}
                  busy={busy}
                  onAction={(action, payload) =>
                    handleGameAction({ type: action, ...(payload || {}) })
                  }
                  onPlayAgain={() => void handlePlayAgain()}
                  onExit={() => {
                    setActiveRoom(null);
                    void Promise.all([loadRooms(), loadHubMeta(), refreshAccount()]);
                  }}
                />
              </Suspense>
            ) : (
              <Suspense
                fallback={
                  <div className="w-full h-full bg-[#070B14] flex items-center justify-center text-xs font-bold text-[#91A1B5]">
                    Loading 3D {spec?.name || 'Game'} Arena...
                  </div>
                }
              >
                <GameStageShell
                  gameId={activeRoom.gameId}
                  roomId={activeRoom.id}
                  players={stagePlayers}
                  myUid={rivoUser.uid}
                  isFinished={activeRoom.status === 'FINISHED'}
                  winnerUid={activeRoom.winnerUid}
                  winnerName={activeRoom.winnerName}
                  payoutCoins={activeRoom.payoutCoins}
                  mode={activeRoom.mode}
                  payouts={activeRoom.payouts}
                  xpAwarded={myXpAwarded}
                  speakingUids={matchVoice.speakingUids}
                  landscapeEmbedded
                  streakBonusCoins={activeRoom.streakBonusCoins || 0}
                  winStreak={activeRoom.winnerStreakCount || 0}
                  playAgainBusy={busy}
                  onPlayAgain={() => void handlePlayAgain()}
                  onExit={() => {
                    setActiveRoom(null);
                    void Promise.all([loadRooms(), loadHubMeta()]);
                  }}
                >
                  {({ triggerBigMoment }) =>
                    activeRoom.gameId === 'quiz_battle' && activeRoom.quiz ? (
                      <QuizBattleBoard
                        players={activeRoom.players}
                        quiz={activeRoom.quiz}
                        myUid={rivoUser.uid}
                        isHost={isHost}
                        mode={activeRoom.mode}
                        prizePoolCoins={effectivePrizeCoins}
                        winnerName={activeRoom.winnerName}
                        payoutCoins={activeRoom.payoutCoins}
                        busy={busy}
                        hideFinishCard
                        onPlayAgain={() => void handlePlayAgain()}
                        onAnswer={(optionIndex) => {
                          triggerBigMoment('#38B6FF');
                          return handleGameAction({ type: 'ANSWER', optionIndex });
                        }}
                        onNextRound={() => handleGameAction({ type: 'NEXT_ROUND' })}
                        onExit={() => {
                          setActiveRoom(null);
                          void Promise.all([loadRooms(), loadHubMeta()]);
                        }}
                      />
                    ) : activeRoom.arcade ? (
                      <ArcadeGameArenas
                        gameType={activeRoom.gameId}
                        players={activeRoom.players}
                        state={activeRoom.arcade}
                        myUid={rivoUser.uid}
                        busy={busy}
                        onBigMoment={triggerBigMoment}
                        onAction={(action, payload) =>
                          handleGameAction({ type: action, ...(payload || {}) })
                        }
                      />
                    ) : null
                  }
                </GameStageShell>
              </Suspense>
            )}
          </FullscreenLandscapeMatchShell>
        </ScreenErrorBoundary>
      );
    }

    // -----------------------------------------------------------------------
    // B. CLEAN PORTRAIT WAITING ROOM FOR BOARD GAMES (Ludo, Carrom, Pool, Chess — No Characters)
    // -----------------------------------------------------------------------
    if (!isPlayingOrFinished && isNo3D) {
      return (
        <div className="box-border w-full min-w-0 max-w-full min-h-0 overflow-x-hidden">
          <PortraitLockOverlay />
          <ScreenErrorBoundary screenName={`${spec?.name || 'Game'} Waiting Room`}>
            <BoardGameWaitingRoom
              gameId={activeRoom.gameId}
              roomTitle={activeRoom.title}
              roomCode={activeRoom.roomCode}
              mode={activeRoom.mode}
              entryFeeCoins={activeRoom.entryFeeCoins}
              prizePoolCoins={activeRoom.prizePoolCoins}
              minPlayers={activeRoom.minPlayers}
              maxPlayers={activeRoom.maxPlayers}
              isPractice={activeRoom.isPractice}
              hasPassword={activeRoom.hasPassword}
              players={activeRoom.players}
              myUid={rivoUser.uid}
              isHost={isHost}
              myReady={Boolean(mySeat?.isReady)}
              busy={busy}
              copiedCode={copiedLink}
              messages={activeRoom.lobbyMessages || []}
              emotes={activeRoom.lobbyEmotes || []}
              voice={matchVoice}
              onCopyCode={handleCopyInviteLink}
              onInvite={() => void handleOpenInviteFriends()}
              onToggleReady={() => void handleToggleReady()}
              onStartMatch={() => void handleStartGame()}
              onFillPracticeBots={
                activeRoom.mode === 'FREE' ? () => void handleFillPracticeBots() : undefined
              }
              onCancelRoom={() => void handleCancelRoom()}
              onLeaveRoom={() => void handleLeaveRoom()}
              onSendChat={(text) => void handleSendLobbyChat(text)}
              onSendEmote={(emoteId) => void handleSendLobbyEmote(emoteId)}
              onOpenUserProfile={onOpenUserProfile}
            />
          </ScreenErrorBoundary>

          {/* Invite Friends Modal (shared bottom sheet) */}
          {inviteOpen && (
            <div
              className="fixed inset-0 z-50 h-[100dvh] bg-black/75 flex items-end sm:items-center justify-center p-3 sm:p-4"
              style={{
                paddingTop: 'calc(env(safe-area-inset-top) + 12px)',
                paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)',
              }}
              onClick={() => setInviteOpen(false)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md max-h-[88dvh] flex flex-col min-h-0 rounded-3xl bg-[#111A28] border border-[#2C425E] shadow-2xl overflow-hidden"
              >
                <div className="shrink-0 flex items-center justify-between px-5 pt-4 pb-3 border-b border-[#1E2E44]">
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <UserPlus className="w-4 h-4 text-[#38B6FF]" />
                    <span>Invite Friends</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => setInviteOpen(false)}
                    aria-label="Close invite friends"
                    className="w-11 h-11 rounded-xl hover:bg-white/10 inline-flex items-center justify-center text-[#91A1B5] cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3">
                  <div className="rounded-xl bg-[#0B1220] border border-[#24364A] p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] uppercase font-bold text-[#91A1B5]">Room Code</p>
                      <p className="text-sm font-mono-num font-extrabold text-[#38B6FF]">
                        {activeRoom.roomCode}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyInviteLink}
                      className="min-h-[44px] px-3 rounded-xl bg-[#087FFF]/20 border border-[#38B6FF]/50 text-xs font-bold text-[#38B6FF] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
                    </button>
                  </div>

                  {loadingFriends ? (
                    <div className="space-y-2">
                      {[1, 2, 3].map((n) => (
                        <div key={n} className="h-14 rounded-xl rivo-skeleton-shimmer" />
                      ))}
                    </div>
                  ) : friendsList.length === 0 ? (
                    <p className="text-xs text-[#91A1B5] text-center py-6">
                      No mutual friends online right now. Share your room code above!
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {friendsList.map((f) => {
                        const alreadyIn = activeRoom.players.some((p) => p.uid === f.uid);
                        return (
                          <div
                            key={f.uid}
                            className="rounded-xl bg-[#0B1220] border border-[#24364A] p-2.5 flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <RivoAvatar name={f.username} src={f.avatarUrl} frameId={f.frameId} size="xs" />
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-white truncate">{f.username}</p>
                                <p className="text-[10px] text-[#91A1B5] font-mono-num">{f.rivoId}</p>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={alreadyIn}
                              onClick={() => void handleSendFriendInvite(f.uid, f.username)}
                              className="min-h-[44px] px-3 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] disabled:opacity-40 text-xs font-bold text-white cursor-pointer shrink-0"
                            >
                              {alreadyIn ? 'Joined' : 'Invite'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      );
    }

    // -----------------------------------------------------------------------
    // D. 3D AVATAR GAMES ONLY (Kart Smash, Space Traitor, Lucky Fishing)
    // -----------------------------------------------------------------------
    return (
      <div
        className="space-y-4 min-h-0"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 96px)' }}
      >
        <PortraitLockOverlay />
        {/* Top Room Header */}
        <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative w-12 h-12 rounded-2xl overflow-hidden border border-[#2C425E] shrink-0">
              <GameThumbnailArt gameId={activeRoom.gameId} alt={spec?.name || 'Game'} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="text-sm sm:text-base font-bold text-white break-words">
                  {activeRoom.title}
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-[#087FFF]/20 border border-[#38B6FF]/40 text-[10px] font-mono-num font-bold text-[#38B6FF]">
                  {activeRoom.roomCode}
                </span>
                {activeRoom.hasPassword && <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
              </div>
              <p className="text-[11px] text-[#91A1B5] mt-0.5 break-words">
                {spec?.name} ·{' '}
                {activeRoom.mode === 'PAID' ? `Paid (${activeRoom.entryFeeCoins} Coins)` : 'Free Mode'} ·{' '}
                {activeRoom.players.length}/{activeRoom.maxPlayers} players
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeRoom.status === 'WAITING' && (
              <>
                {activeRoom.gameId === 'kart_smash' && (
                  <button
                    type="button"
                    onClick={() => setKartGarageOpen(true)}
                    aria-label="Open Kart Smash Garage and Car Shop"
                    className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-gradient-to-r from-[#F5C542] to-[#EA580C] hover:brightness-110 text-xs font-black text-[#070A10] inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-[0_6px_16px_rgba(245,158,11,0.3)]"
                  >
                    <Car className="w-4 h-4" />
                    <span>Garage</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditorOpen(true)}
                  aria-label="Customize 3D character"
                  className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#162336] hover:bg-[#1E2F47] border border-[#24364A] text-xs font-semibold text-[#F5C542] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <UserCheck className="w-4 h-4" />
                  <span className="hidden sm:inline">Character</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyInviteLink}
                  className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#0B1220] hover:bg-[#17253B] border border-[#24364A] text-xs font-semibold text-[#E8EEF5] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedLink ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Copy className="w-4 h-4 text-[#38B6FF]" />
                  )}
                  <span>{copiedLink ? 'Copied' : 'Code'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleOpenInviteFriends()}
                  aria-label="Invite friends"
                  className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#087FFF]/15 hover:bg-[#087FFF]/25 border border-[#38B6FF]/40 text-xs font-semibold text-[#38B6FF] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span className="hidden sm:inline">Invite</span>
                </button>
              </>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleLeaveRoom()}
              className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/40 text-xs font-semibold text-rose-200 inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Leave</span>
            </button>
          </div>
        </div>

        {/* LIVE 3D MATCH STAGE (Kart Smash, Space Traitor, Lucky Fishing) */}
        {isPlayingOrFinished ? (
          <Suspense
            fallback={
              <div className="h-60 rounded-[22px] rivo-skeleton-shimmer border border-[#24364A] flex items-center justify-center text-xs font-bold text-[#91A1B5]">
                Loading 3D {spec?.name || 'Game'} Arena...
              </div>
            }
          >
            <GameStageShell
              gameId={activeRoom.gameId}
              roomId={activeRoom.id}
              players={stagePlayers}
              myUid={rivoUser.uid}
              isFinished={activeRoom.status === 'FINISHED'}
              winnerUid={activeRoom.winnerUid}
              winnerName={activeRoom.winnerName}
              payoutCoins={activeRoom.payoutCoins}
              streakBonusCoins={activeRoom.streakBonusCoins || 0}
              winStreak={activeRoom.winnerStreakCount || 0}
              playAgainBusy={busy}
              onPlayAgain={() => void handlePlayAgain()}
              onExit={() => {
                setActiveRoom(null);
                void Promise.all([loadRooms(), loadHubMeta()]);
              }}
            >
              {({ triggerBigMoment }) =>
                activeRoom.arcade ? (
                  <ArcadeGameArenas
                    gameType={activeRoom.gameId}
                    players={activeRoom.players}
                    state={activeRoom.arcade}
                    myUid={rivoUser.uid}
                    busy={busy}
                    onBigMoment={triggerBigMoment}
                    onAction={(action, payload) =>
                      handleGameAction({ type: action, ...(payload || {}) })
                    }
                  />
                ) : null
              }
            </GameStageShell>
          </Suspense>
        ) : (
          /* PRE-MATCH 3D LOBBY + PLAYERS, CHAT, WEEKLY TOP 3 & MATCH ECONOMY */
          <div className="space-y-4">
            <ScreenErrorBoundary screenName="3D Game Lobby">
              <Suspense
                fallback={
                  <div className="h-[64dvh] min-h-[430px] max-h-[660px] rounded-[22px] rivo-skeleton-shimmer border border-[#24364A] flex items-center justify-center text-xs font-bold text-[#91A1B5]">
                    Loading 3D Lobby...
                  </div>
                }
              >
                <GameLobby3D
                  gameId={activeRoom.gameId}
                  roomCode={activeRoom.roomCode}
                  gameName={spec?.name || 'Match'}
                  players={activeRoom.players.map((p, idx) => ({
                    uid: p.uid,
                    username: p.username,
                    avatarUrl: p.avatarUrl,
                    frameId: p.frameId,
                    level: p.level,
                    isReady: p.isReady,
                    isHost: p.isHost,
                    isBot: p.isBot,
                    botLabel: p.botLabel,
                    config: p.voxelCharacter
                      ? sanitizeVoxelCharacterConfig(p.voxelCharacter)
                      : p.uid === rivoUser.uid
                        ? myCharacter
                        : getPresetVoxelForSlot(idx),
                  }))}
                  localUid={rivoUser.uid}
                  minPlayers={activeRoom.minPlayers}
                  maxPlayers={activeRoom.maxPlayers}
                  isHost={isHost}
                  myReady={Boolean(mySeat?.isReady)}
                  busy={busy}
                  copiedCode={copiedLink}
                  latestEmote={latestEmote}
                  myCharacter={myCharacter}
                  savingCharacter={savingCharacter}
                  mode={activeRoom.mode}
                  voice={matchVoice}
                  onCopyCode={handleCopyInviteLink}
                  onStartMatch={() => void handleStartGame()}
                  onFillPracticeBots={
                    activeRoom.mode === 'FREE' ? () => void handleFillPracticeBots() : undefined
                  }
                  onToggleReady={() => void handleToggleReady()}
                  onInvite={() => void handleOpenInviteFriends()}
                  onSendEmote={(emoteId) => void handleSendLobbyEmote(emoteId)}
                  onSaveCharacter={handleSaveCharacter}
                />
              </Suspense>
            </ScreenErrorBoundary>

            <div className="grid lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 space-y-4">

              {/* Lobby Players & Start Controls */}
              <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#38B6FF]" />
                    <span>
                      Lobby Players ({activeRoom.players.length}/{activeRoom.maxPlayers})
                    </span>
                  </h3>
                  <span className="text-[11px] text-[#91A1B5]">
                    {activeRoom.isPractice
                      ? 'Practice · No rewards'
                      : `Min ${Math.max(2, activeRoom.minPlayers || 2)} to start`}
                  </span>
                </div>

                <div className="grid sm:grid-cols-2 gap-2.5">
                  {activeRoom.players.map((p) => (
                    <div
                      key={p.uid}
                      onClick={() => {
                        if (!p.isBot) onOpenUserProfile?.(p.uid);
                      }}
                      className="rounded-xl bg-[#0B1220] border border-[#24364A] hover:border-[#38B6FF]/50 p-3 flex items-center justify-between gap-2.5 cursor-pointer transition"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <RivoAvatar name={p.username} src={p.avatarUrl} frameId={p.frameId} size="sm" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate flex items-center gap-1">
                            <span>{p.username}</span>
                            {p.isHost && <Crown className="w-3.5 h-3.5 text-[#F5C451] shrink-0" />}
                          </p>
                          <p className="text-[10px] text-[#91A1B5] font-mono-num">
                            {p.isBot ? 'AI Practice Bot' : p.rivoId}
                            {p.paidCoins > 0 ? ` · Paid ${p.paidCoins.toLocaleString()}` : ''}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`px-2 py-1 rounded-lg text-[10px] font-extrabold uppercase tracking-wider shrink-0 ${
                          p.isReady
                            ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300'
                            : 'bg-slate-700/50 border border-slate-600 text-slate-300'
                        }`}
                      >
                        {p.isHost ? 'Host' : p.isBot ? 'Bot Ready' : p.isReady ? 'Ready' : 'Waiting'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* In-Lobby Quick Chat & Transparent 14-Emote Picker */}
              <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-white flex items-center gap-1.5">
                    <MessageSquare className="w-4 h-4 text-[#38B6FF]" />
                    <span>Lobby Chat &amp; Emotes</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowLobbyEmotes((v) => !v)}
                    className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                      showLobbyEmotes
                        ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                        : 'bg-[#0B1220] border-[#24364A] text-[#CBD5E1]'
                    }`}
                  >
                    <Smile className="w-4 h-4" />
                    <span>Emotes</span>
                  </button>
                </div>

                {/* Transparent 14-emote grid */}
                {showLobbyEmotes && (
                  <div className="grid grid-cols-4 sm:grid-cols-7 gap-2 p-2.5 rounded-2xl bg-[#070B14] border border-[#24364A]">
                    {EMOTES_CATALOG.map((em) => (
                      <button
                        key={em.id}
                        type="button"
                        onClick={() => void handleSendLobbyEmote(em.id)}
                        className="min-h-[44px] flex flex-col items-center justify-center gap-1 p-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 active:scale-95 transition cursor-pointer"
                      >
                        <EmoteImage emote={em} size={36} />
                        <span className="text-[9px] font-bold text-[#CBD5E1] truncate max-w-full">
                          {em.name}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Quick chat preset chips (snap-x + edge fade) */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar snap-x snap-mandatory rivo-scroll-fade-x pb-0.5 px-1">
                  {GAME_QUICK_CHAT_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => void handleSendLobbyChat(preset)}
                      className="snap-start shrink-0 min-h-[44px] px-3 rounded-xl bg-[#0B1220] hover:bg-[#162336] border border-[#24364A] text-[11px] font-semibold text-[#CBD5E1] cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                {/* Recent Lobby Messages */}
                {(activeRoom.lobbyMessages?.length || 0) > 0 && (
                  <div className="max-h-32 overflow-y-auto space-y-1.5 bg-[#090F1A] rounded-xl p-2.5 border border-[#1E2E44]">
                    {activeRoom.lobbyMessages!.slice(-8).map((m) => (
                      <p key={m.id} className="text-xs text-[#E2E8F0] leading-snug break-words">
                        <span className="font-bold text-[#38B6FF]">{m.username}: </span>
                        <span>{m.text}</span>
                      </p>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSendLobbyChat();
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={lobbyChatText}
                    onChange={(e) => setLobbyChatText(e.target.value)}
                    placeholder="Say something to the lobby..."
                    maxLength={120}
                    className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white placeholder:text-[#64748B] focus:outline-none focus:border-[#38B6FF]"
                  />
                  <button
                    type="submit"
                    disabled={!lobbyChatText.trim()}
                    aria-label="Send lobby message"
                    className="min-h-[44px] min-w-[44px] px-3.5 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] disabled:opacity-40 text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </div>
            </div>

            {/* Right Sidebar: Match Economy + Weekly Top 3 Leaderboard for this Game */}
            <div className="space-y-3">
              {/* Weekly Top 3 Leaderboard */}
              <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Crown className="w-4 h-4 text-[#F5C542]" />
                    <span>Weekly Top 3 · {spec?.name}</span>
                  </span>
                </div>
                {weeklyTop3.length === 0 ? (
                  <p className="text-xs text-[#91A1B5]">
                    Be the first champion on this week&apos;s {spec?.name} leaderboard!
                  </p>
                ) : (
                  <div className="space-y-2">
                    {weeklyTop3.map((entry, idx) => (
                      <div
                        key={entry.uid}
                        className="rounded-xl bg-[#0B1220] border border-[#24364A] px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-5 text-xs font-mono-num font-black ${
                              idx === 0
                                ? 'text-[#F5C542]'
                                : idx === 1
                                  ? 'text-slate-300'
                                  : 'text-amber-500'
                            }`}
                          >
                            #{idx + 1}
                          </span>
                          <RivoAvatar name={entry.username} src={entry.avatarUrl} size="xs" noRing />
                          <span className="text-xs font-bold text-white truncate">
                            {entry.username}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono-num tabular-nums font-bold text-[#F5C542] shrink-0">
                          {entry.wins}W · {entry.points}pt
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Match Economy Card */}
              <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Trophy className="w-4 h-4 text-[#F5C542]" />
                    <span>Match Economy</span>
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                      activeRoom.mode === 'PAID'
                        ? 'bg-[#F5C542]/20 text-[#FFE07D] border border-[#F5C542]/50'
                        : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                    }`}
                  >
                    {activeRoom.mode === 'PAID' ? 'Paid Mode' : 'Free Mode'}
                  </span>
                </div>

                {activeRoom.mode === 'PAID' ? (
                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between text-[#C7D0DA]">
                      <span>Entry Fee</span>
                      <span className="font-mono-num tabular-nums font-bold text-[#F5C542] inline-flex items-center gap-1">
                        <CoinIcon size="xs" />
                        <span>{activeRoom.entryFeeCoins.toLocaleString()}</span>
                      </span>
                    </div>
                    <div className="flex justify-between text-[#C7D0DA]">
                      <span>Current Escrow</span>
                      <span className="font-mono-num tabular-nums font-bold text-[#F5C542] inline-flex items-center gap-1">
                        <CoinIcon size="xs" />
                        <span>{activeRoom.totalEscrowCoins.toLocaleString()}</span>
                      </span>
                    </div>
                    <div className="pt-2 border-t border-[#24364A] flex justify-between text-sm font-extrabold text-[#F5C542]">
                      <span>Live Winner Prize</span>
                      <span className="font-mono-num tabular-nums inline-flex items-center gap-1">
                        <CoinIcon size="xs" />
                        <span>{activeRoom.prizePoolCoins.toLocaleString()}</span>
                      </span>
                    </div>
                    <p className="text-[11px] text-[#91A1B5]">
                      Full room ({activeRoom.maxPlayers} players) prize:{' '}
                      {projectedFullPrize.winnerPrize.toLocaleString()} RIVO Coins.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1.5 text-xs text-[#C7D0DA] leading-relaxed">
                    <p>
                      Practice mode — zero entry fee and zero coin prizes.{' '}
                      <strong className="text-emerald-300">XP and daily tasks still count</strong>, and
                      Practice bots can fill open seats.
                    </p>
                  </div>
                )}
              </div>
            </div>
            </div>
          </div>
        )}

        {/* Sticky Safe-Area Bottom Action Bar for 3D Waiting Lobby (START / INVITE / READY) */}
        {!isPlayingOrFinished && (
          <div
            className="sticky bottom-0 z-20 rounded-2xl bg-[#0A111E]/95 border border-[#24364A] px-3 pt-2.5 flex flex-wrap items-center gap-2 shadow-[0_-8px_24px_rgba(0,0,0,0.45)]"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)' }}
          >
            {isHost ? (
              (() => {
                const requiredPlayers = Math.max(2, activeRoom.minPlayers || 2);
                const missingPlayers = Math.max(0, requiredPlayers - activeRoom.players.length);
                const canStartNow = missingPlayers === 0 && !busy;
                return (
                  <>
                    <button
                      type="button"
                      disabled={!canStartNow}
                      onClick={() => void handleStartGame()}
                      className={`flex-1 min-w-[160px] min-h-[48px] px-4 rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 transition ${
                        canStartNow
                          ? 'bg-gradient-to-r from-[#F5C542] via-[#F59E0B] to-[#F5C542] hover:brightness-105 text-[#070A10] shadow-[0_8px_24px_rgba(245,197,66,0.35)] cursor-pointer active:scale-[0.97]'
                          : 'bg-[#1A2538] border border-[#2C3E57] text-[#91A1B5] cursor-not-allowed'
                      }`}
                    >
                      <Play className="w-4 h-4 fill-current shrink-0" />
                      <span className="truncate">
                        {missingPlayers > 0
                          ? `Need ${missingPlayers} more ${missingPlayers === 1 ? 'player' : 'players'} to start`
                          : `START ${spec?.name || 'Match'}`}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleOpenInviteFriends()}
                      className="min-h-[48px] px-3.5 rounded-xl bg-[#087FFF]/15 hover:bg-[#087FFF]/25 border border-[#38B6FF]/40 text-[#38B6FF] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4 shrink-0" />
                      <span>INVITE</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleCancelRoom()}
                      className="min-h-[48px] px-3.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/40 text-rose-200 text-xs font-bold cursor-pointer"
                    >
                      Cancel{activeRoom.mode === 'PAID' ? ' (Refund)' : ''}
                    </button>
                  </>
                );
              })()
            ) : (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleReady()}
                  className={`flex-1 min-h-[48px] px-4 rounded-xl text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition ${
                    mySeat?.isReady
                      ? 'bg-emerald-500/20 border border-emerald-400 text-emerald-200'
                      : 'rivo-electric-gradient text-white'
                  }`}
                >
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{mySeat?.isReady ? 'Ready! (Tap to Unready)' : 'Tap to Ready Up'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleOpenInviteFriends()}
                  className="min-h-[48px] px-3.5 rounded-xl bg-[#087FFF]/15 hover:bg-[#087FFF]/25 border border-[#38B6FF]/40 text-[#38B6FF] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4 shrink-0" />
                  <span>INVITE</span>
                </button>
              </>
            )}
          </div>
        )}

        {/* Invite Friends Modal (88dvh bottom sheet with internal scroll) */}
        {inviteOpen && (
          <div
            className="fixed inset-0 z-50 h-[100dvh] bg-black/75 flex items-end sm:items-center justify-center p-3 sm:p-4"
            style={{
              paddingTop: 'calc(env(safe-area-inset-top) + 12px)',
              paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)',
            }}
            onClick={() => setInviteOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md max-h-[88dvh] flex flex-col min-h-0 rounded-3xl bg-[#111A28] border border-[#2C425E] shadow-2xl overflow-hidden"
            >
              <div className="shrink-0 flex items-center justify-between px-5 pt-4 pb-3 border-b border-[#1E2E44]">
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-[#38B6FF]" />
                  <span>Invite Friends</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setInviteOpen(false)}
                  aria-label="Close invite friends"
                  className="min-w-[44px] min-h-[44px] rounded-xl text-[#91A1B5] hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-3">
                <button
                  type="button"
                  onClick={handleCopyInviteLink}
                  className="w-full min-h-[44px] rounded-xl bg-[#087FFF]/15 hover:bg-[#087FFF]/25 border border-[#38B6FF]/45 text-xs font-bold text-[#38B6FF] inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Copy className="w-4 h-4" />
                  <span>Copy Room Link ({activeRoom.roomCode})</span>
                </button>

                <div className="space-y-2">
                  {loadingFriends ? (
                    <div className="space-y-2">
                      {[0, 1, 2].map((i) => (
                        <div key={i} className="h-12 rounded-xl rivo-skeleton-shimmer" />
                      ))}
                    </div>
                  ) : friendsList.length === 0 ? (
                    <p className="text-xs text-[#91A1B5] text-center py-6">
                      No online friends found right now. Share the room link above!
                    </p>
                  ) : (
                    friendsList.map((f) => (
                      <div
                        key={f.uid}
                        className="rounded-xl bg-[#0B1220] border border-[#24364A] p-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <RivoAvatar name={f.username} src={f.avatarUrl} size="xs" noRing />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{f.username}</p>
                            <p className="text-[10px] text-[#91A1B5] font-mono-num">{f.rivoId}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleSendFriendInvite(f.uid, f.username)}
                          className="min-h-[44px] px-3.5 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Invite</span>
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Lazy-loaded 3D Character Editor Modal */}
        {editorOpen && (
          <Suspense fallback={null}>
            <VoxelCharacterEditor
              initialConfig={myCharacter}
              saving={savingCharacter}
              onSave={handleSaveCharacter}
              onClose={() => setEditorOpen(false)}
            />
          </Suspense>
        )}

        {/* Lazy-loaded 3D Kart Smash Garage & Car Shop Modal */}
        {kartGarageOpen && (
          <Suspense fallback={null}>
            <KartGarageModal
              walletBalance={wallet?.balance ?? 0}
              onClose={() => setKartGarageOpen(false)}
              onGarageUpdated={() => {
                void refreshAccount();
              }}
            />
          </Suspense>
        )}
      </div>
    );
  }

  // =========================================================================
  // GAME DETAIL PAGE (PLAY | LEADERBOARD | HOW TO PLAY)
  // =========================================================================
  if (selectedGameId) {
    const detailSpec = getPlayTogetherGame(selectedGameId);
    if (detailSpec) {
      const gameIdx = PLAY_TOGETHER_GAMES.findIndex((g) => g.id === detailSpec.id);
      return (
        <ScreenErrorBoundary screenName={detailSpec.name}>
          <PortraitLockOverlay />
          <GameDetailPage
            game={detailSpec}
            walletBalance={wallet?.balance ?? 0}
            onlineCount={getOnlineCount(detailSpec.id, Math.max(0, gameIdx))}
            isFavorite={favoriteGameIds.includes(detailSpec.id)}
            busy={busy}
            onBack={() => setSelectedGameId(null)}
            onToggleFavorite={(gid) => void handleToggleFavorite(gid)}
            onCreateFriendsRoom={handleCreateFriendsRoom}
            onQuickMatch={handleQuickMatch}
            onJoinWithCode={(code, pwd) => void handleJoinRoom(code, pwd, detailSpec.id)}
            onCreateCustomRoom={handleCreateCustomRoomFromDetail}
            onStartPractice={handleStartPractice}
            onOpenUserProfile={onOpenUserProfile}
            onOpenGarage={
              detailSpec.id === 'kart_smash' ? () => setKartGarageOpen(true) : undefined
            }
          />
          {kartGarageOpen && (
            <Suspense fallback={null}>
              <KartGarageModal
                walletBalance={wallet?.balance ?? 0}
                onClose={() => setKartGarageOpen(false)}
                onGarageUpdated={() => {
                  void refreshAccount();
                }}
              />
            </Suspense>
          )}
        </ScreenErrorBoundary>
      );
    }
  }

  // =========================================================================
  // MAIN GAMES HUB (HERO + 2-COL 7-GAME GRID + MISSIONS + CHARACTER EDITOR)
  // =========================================================================
  const previewPrize = calculateGamePrizePool(createEntryFee, createMaxPlayers);

  return (
    <div
      className="space-y-4 min-h-0"
      style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 92px)' }}
    >
      <PortraitLockOverlay />
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-display font-black text-white tracking-tight flex items-center gap-2">
            <Gamepad2 className="w-6 h-6 text-[#38B6FF]" />
            <span>Play together</span>
          </h1>
          <p className="text-xs text-[#91A1B5] mt-0.5">
            All 8 3D arenas · Daily coin missions · Win streaks
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setEditorOpen(true)}
            className="min-h-[44px] px-3 rounded-xl bg-[#131F33] hover:bg-[#1A2B45] border border-[#F5C542]/45 text-xs font-bold text-[#F5C542] inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform"
          >
            <UserCheck className="w-4 h-4" />
            <span>Character</span>
          </button>
          <div
            data-rivo-coin-target="balance"
            className="min-h-[44px] px-3 rounded-xl bg-[#111A28] border border-[#F5C542]/40 inline-flex items-center gap-1.5 text-xs font-mono-num tabular-nums font-bold text-[#F5C542]"
          >
            <CoinIcon size="xs" />
            <span>{(wallet?.balance ?? 0).toLocaleString()}</span>
          </div>
          <button
            type="button"
            onClick={() => openCreateForGame('space_traitor')}
            className="min-h-[44px] px-3.5 rounded-xl rivo-electric-gradient hover:brightness-110 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-[0_8px_22px_rgba(8,127,255,0.32)] cursor-pointer active:scale-95 transition-transform"
          >
            <Plus className="w-4 h-4" />
            <span>Create</span>
          </button>
        </div>
      </div>

      {/* Daily Game Missions & Win Streak Strip */}
      {hubMeta && (
        <section
          aria-label="Daily game missions"
          className="rounded-[20px] bg-gradient-to-br from-[#131F33] to-[#0C1422] border border-[#24364A] p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-[#F5C542]" />
              <span className="text-xs font-bold text-white">Daily Game Missions</span>
            </div>
            <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-[11px] font-mono-num font-bold text-amber-300">
              <Flame className="w-3.5 h-3.5 text-amber-400" />
              <span>Streak {hubMeta.currentWinStreak}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {hubMeta.missions.map((m) => (
              <div
                key={m.id}
                className="rounded-xl bg-[#0B1220] border border-[#24364A] p-2.5 flex flex-col justify-between gap-2"
              >
                <div>
                  <p className="text-[11px] font-bold text-white truncate">{m.title}</p>
                  <p className="text-[10px] text-[#91A1B5] mt-0.5">
                    {m.progress}/{m.target} ·{' '}
                    <span className="font-mono-num tabular-nums text-[#F5C542] font-bold">
                      +{m.rewardCoins}
                    </span>
                  </p>
                </div>
                {m.claimed ? (
                  <span className="px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 text-[10px] font-bold text-center">
                    Claimed ✓
                  </span>
                ) : m.claimable ? (
                  <button
                    type="button"
                    disabled={claimingMissionId === m.id}
                    onClick={() => void handleClaimMission(m.id)}
                    className="w-full min-h-[44px] py-1 rounded-xl bg-[#F5C542] hover:bg-[#FFE07D] text-[#070A10] text-xs font-black cursor-pointer"
                  >
                    {claimingMissionId === m.id ? '...' : `Claim +${m.rewardCoins}`}
                  </button>
                ) : (
                  <div className="h-1.5 rounded-full bg-[#162336] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#38B6FF]"
                      style={{ width: `${Math.min(100, (m.progress / m.target) * 100)}%` }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Hub Tabs */}
      <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-[#0D1524] border border-[#24364A]">
        <button
          type="button"
          onClick={() => setHubTab('PLAY_TOGETHER')}
          className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
            hubTab === 'PLAY_TOGETHER'
              ? 'bg-[#087FFF] text-white shadow'
              : 'text-[#91A1B5] hover:text-white'
          }`}
        >
          Play together (8)
        </button>
        <button
          type="button"
          onClick={() => {
            setHubTab('GAME_ROOMS');
            void loadRooms();
          }}
          className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer inline-flex items-center justify-center gap-1.5 ${
            hubTab === 'GAME_ROOMS'
              ? 'bg-[#087FFF] text-white shadow'
              : 'text-[#91A1B5] hover:text-white'
          }`}
        >
          <span>Game rooms</span>
          {rooms.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-md bg-white/15 text-[10px] font-mono-num">
              {rooms.length}
            </span>
          )}
        </button>
      </div>

      {hubTab === 'PLAY_TOGETHER' ? (
        <div className="space-y-3">
          {/* Hero Card: Space Traitor (2:1) */}
          <button
            type="button"
            onClick={() => openGamePage(FEATURED_GAME.id)}
            className="group relative block w-full aspect-[2/1] rounded-[20px] overflow-hidden bg-[#0C1422] border border-[#24364A] hover:border-[#38B6FF]/80 text-left transition-transform duration-150 active:scale-[0.97] cursor-pointer shadow-[0_14px_34px_rgba(0,0,0,0.48)]"
          >
            <GameThumbnailArt
              gameId={FEATURED_GAME.id}
              variant="hero"
              alt={FEATURED_GAME.name}
              priority
              className="group-hover:scale-[1.03] transition-transform duration-300"
            />
            <div
              className="absolute inset-x-0 bottom-0 h-[55%] pointer-events-none"
              style={{
                background:
                  'linear-gradient(to top, rgba(5, 8, 15, 0.96) 0%, rgba(7, 10, 16, 0.72) 55%, rgba(7, 10, 16, 0) 100%)',
              }}
            />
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
                <h2 className="text-base sm:text-xl font-display font-black text-white leading-tight truncate">
                  {FEATURED_GAME.name}
                </h2>
                <p className="text-[11px] sm:text-xs text-[#CBD5E1] mt-0.5 truncate">
                  {FEATURED_GAME.playersLabel}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#070A10]/80 border border-[#F5C542]/30 text-[10px] font-mono-num tabular-nums font-bold text-[#F5C542]">
                    <CoinIcon size="xs" />
                    <span>Entry {FEATURED_GAME.defaultEntryCoins}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#070A10]/80 border border-[#F5C542]/45 text-[10px] font-mono-num tabular-nums font-bold text-[#FFE07D]">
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

          {/* 2-Column Grid of 7 Games (last odd card spans 2 cols as 2:1) */}
          <div className="grid grid-cols-2 gap-3">
            {GRID_GAMES.map((game, idx) => {
              const isOddLastCard = GRID_GAMES.length % 2 === 1 && idx === GRID_GAMES.length - 1;
              return (
                <button
                  key={game.id}
                  type="button"
                  onClick={() => openGamePage(game.id)}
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
                    className="absolute inset-x-0 bottom-0 h-[48%] pointer-events-none"
                    style={{
                      background:
                        'linear-gradient(to top, rgba(5, 8, 15, 0.97) 0%, rgba(7, 10, 16, 0.72) 55%, rgba(7, 10, 16, 0) 100%)',
                    }}
                  />
                  <div className="absolute top-2.5 left-2.5">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#070A10]/80 border border-white/12 text-[10px] font-bold text-white">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34D399]" />
                      <span className="tracking-wide text-emerald-300">LIVE</span>
                      <span className="font-mono-num tabular-nums text-[#E2E8F0]">
                        {getOnlineCount(game.id, idx + 1)}
                      </span>
                    </span>
                  </div>
                  <div className="absolute inset-x-0 bottom-0 p-2.5 sm:p-3">
                    <h3 className="text-sm sm:text-base font-display font-black text-white leading-tight truncate">
                      {game.name}
                    </h3>
                    <p className="text-[11px] text-[#CBD5E1] mt-0.5 truncate">{game.playersLabel}</p>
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
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        /* OPEN GAME ROOMS TAB */
        <div className="space-y-4">
          <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-3 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <KeyRound className="w-4 h-4 text-[#91A1B5] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={joinCodeInput}
                onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                placeholder="Enter 6-character room code..."
                className="w-full h-11 pl-9 pr-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs font-mono-num text-white placeholder:text-[#64748B] focus:outline-none focus:border-[#38B6FF]"
              />
            </div>
            <button
              type="button"
              disabled={!joinCodeInput.trim() || busy}
              onClick={() => void handleJoinRoom(joinCodeInput)}
              className="min-h-[44px] px-4 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
            >
              Join Code
            </button>
            <button
              type="button"
              onClick={() => void loadRooms()}
              aria-label="Refresh game rooms"
              className="min-h-[44px] min-w-[44px] rounded-xl bg-[#0B1220] border border-[#24364A] text-[#C7D0DA] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar snap-x snap-mandatory rivo-scroll-fade-x pb-1 px-1">
            <button
              type="button"
              onClick={() => setFilterGameId('ALL')}
              className={`snap-start min-h-[44px] px-3.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer border ${
                filterGameId === 'ALL'
                  ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                  : 'bg-[#111A28] border-[#24364A] text-[#91A1B5]'
              }`}
            >
              All Games
            </button>
            {PLAY_TOGETHER_GAMES.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setFilterGameId(g.id)}
                className={`snap-start min-h-[44px] px-3.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer border ${
                  filterGameId === g.id
                    ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                    : 'bg-[#111A28] border-[#24364A] text-[#91A1B5]'
                }`}
              >
                {g.name}
              </button>
            ))}
          </div>

          {loadingRooms ? (
            <div className="grid sm:grid-cols-2 gap-3">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-28 rounded-[20px] rivo-skeleton-shimmer border border-[#24364A]" />
              ))}
            </div>
          ) : filteredRooms.length === 0 ? (
            <div className="rounded-[20px] bg-[#111A28] border border-[#24364A] p-8 text-center space-y-3">
              <Gamepad2 className="w-9 h-9 text-[#38B6FF] mx-auto opacity-80" />
              <p className="text-sm font-bold text-white">No open game rooms right now</p>
              <p className="text-xs text-[#91A1B5]">
                Create a Free or Paid game room and jump straight into 3D gameplay!
              </p>
              <button
                type="button"
                onClick={() => openCreateForGame('space_traitor')}
                className="min-h-[44px] px-5 rounded-xl rivo-electric-gradient text-white text-xs font-extrabold cursor-pointer"
              >
                Create Game Room
              </button>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-3">
              {filteredRooms.map((room) => {
                const spec = getPlayTogetherGame(room.gameId);
                return (
                  <div
                    key={room.id}
                    className="rounded-[20px] bg-[#111A28] border border-[#24364A] hover:border-[#38B6FF]/50 p-3.5 flex items-center gap-3 transition"
                  >
                    <div className="relative w-16 h-16 rounded-2xl overflow-hidden border border-[#2C425E] shrink-0">
                      <GameThumbnailArt gameId={room.gameId} alt={spec?.name || 'Game'} />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-bold text-white truncate">{room.title}</p>
                        {room.hasPassword && <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
                      </div>
                      <p className="text-[11px] text-[#91A1B5] truncate">
                        {spec?.name} · {room.players.length}/{room.maxPlayers} · Code {room.roomCode}
                      </p>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {room.mode === 'PAID' ? (
                          <span className="px-2 py-0.5 rounded-md bg-[#F5C542]/15 border border-[#F5C542]/45 text-[#F5C542] text-[10px] font-mono-num tabular-nums font-bold inline-flex items-center gap-1">
                            <CoinIcon size="xs" />
                            <span>
                              Entry {room.entryFeeCoins} · Prize {room.prizePoolCoins}
                            </span>
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-[10px] font-bold">
                            Free Mode
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy || room.status !== 'WAITING'}
                      onClick={() => {
                        if (room.hasPassword) {
                          setPasswordPromptRoom(room);
                          setPasswordAttempt('');
                        } else {
                          void handleJoinRoom(room.id);
                        }
                      }}
                      className="min-h-[44px] min-w-[60px] px-3.5 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] disabled:opacity-40 text-white text-xs font-extrabold cursor-pointer shrink-0"
                    >
                      Join
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* CREATE GAME ROOM MODAL (88dvh Android-safe bottom sheet with internal scroll & sticky footer) */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 h-[100dvh] bg-black/75 flex items-end sm:items-center justify-center p-2.5 sm:p-4"
          style={{
            paddingTop: 'calc(env(safe-area-inset-top) + 10px)',
            paddingBottom: 'calc(env(safe-area-inset-bottom) + 10px)',
          }}
          onClick={() => setCreateOpen(false)}
        >
          <form
            onSubmit={(e) => void handleCreateRoom(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[88dvh] flex flex-col min-h-0 rounded-[24px] bg-[#0D1524] border border-[#24364A] shadow-2xl overflow-hidden"
          >
            {/* Fixed Modal Header */}
            <div className="shrink-0 flex items-center justify-between gap-2 px-5 pt-4 pb-3 border-b border-[#1E2E44]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="relative w-12 h-12 rounded-2xl overflow-hidden border border-[#2C425E] shrink-0">
                  <GameThumbnailArt gameId={selectedCreateGame.id} alt={selectedCreateGame.name} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-display font-black text-white break-words">
                    {selectedCreateGame.name}
                  </h2>
                  <p className="text-[11px] text-[#91A1B5] break-words leading-snug">
                    {selectedCreateGame.tagline}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close create room modal"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-[#162336] text-[#CBD5E1] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Internal Scrollable Body */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4">
              {/* Mode Switch */}
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#070B14] border border-[#24364A]">
                <button
                  type="button"
                  onClick={() => setCreateMode('FREE')}
                  className={`min-h-[44px] px-2 rounded-lg text-xs font-bold cursor-pointer ${
                    createMode === 'FREE' ? 'bg-emerald-500 text-[#052E16]' : 'text-[#91A1B5]'
                  }`}
                >
                  Free Mode
                </button>
                <button
                  type="button"
                  onClick={() => setCreateMode('PAID')}
                  className={`min-h-[44px] px-2 rounded-lg text-xs font-bold cursor-pointer ${
                    createMode === 'PAID' ? 'bg-[#F5C542] text-[#070A10]' : 'text-[#91A1B5]'
                  }`}
                >
                  Paid Coin Match
                </button>
              </div>

              {createMode === 'PAID' && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#CBD5E1]">Entry Fee (RIVO Coins)</p>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                    {PAID_ENTRY_FEE_OPTIONS.map((fee) => (
                      <button
                        key={fee}
                        type="button"
                        onClick={() => setCreateEntryFee(fee)}
                        className={`min-h-[44px] rounded-xl border text-xs font-mono-num font-bold cursor-pointer ${
                          createEntryFee === fee
                            ? 'bg-[#F5C542]/20 border-[#F5C542] text-[#F5C542]'
                            : 'bg-[#111A28] border-[#24364A] text-[#91A1B5]'
                        }`}
                      >
                        {fee}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-[#F5C542] font-mono-num">
                    Winner prize ({createMaxPlayers} players): {previewPrize.winnerPrize.toLocaleString()} RIVO Coins
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[#91A1B5] mb-1">Max Players</label>
                  <input
                    type="number"
                    min={selectedCreateGame.minPlayers}
                    max={selectedCreateGame.maxPlayers}
                    value={createMaxPlayers}
                    onChange={(e) => setCreateMaxPlayers(Number(e.target.value) || selectedCreateGame.minPlayers)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#91A1B5] mb-1">Room Title</label>
                  <input
                    type="text"
                    value={createTitle}
                    onChange={(e) => setCreateTitle(e.target.value)}
                    placeholder={`${selectedCreateGame.name} Room`}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="min-h-[44px] flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createPrivate}
                    onChange={(e) => setCreatePrivate(e.target.checked)}
                    className="w-4 h-4 rounded"
                  />
                  <span>Private lobby</span>
                </label>
                <input
                  type="password"
                  value={createPassword}
                  onChange={(e) => setCreatePassword(e.target.value)}
                  placeholder="Optional passcode"
                  className="flex-1 min-w-[140px] min-h-[44px] px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
                />
              </div>
            </div>

            {/* Sticky Safe-Area Modal Footer */}
            <div
              className="shrink-0 px-5 pt-3 border-t border-[#1E2E44] bg-[#0B1220]"
              style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)' }}
            >
              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[48px] rounded-2xl rivo-electric-gradient hover:brightness-110 active:scale-[0.98] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_10px_24px_rgba(8,127,255,0.4)] cursor-pointer disabled:opacity-60"
              >
                <Sparkles className="w-4 h-4" />
                <span>{busy ? 'Creating Lobby...' : `Create ${selectedCreateGame.name} Lobby`}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Password Prompt Modal (88dvh Android-safe dialog) */}
      {passwordPromptRoom && (
        <div
          className="fixed inset-0 z-50 h-[100dvh] bg-black/75 flex items-end sm:items-center justify-center p-4"
          style={{
            paddingTop: 'calc(env(safe-area-inset-top) + 12px)',
            paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)',
          }}
          onClick={() => setPasswordPromptRoom(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm max-h-[88dvh] overflow-y-auto rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-3"
          >
            <h3 className="text-sm font-bold text-white flex items-center gap-2 break-words">
              <Lock className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Enter Passcode for {passwordPromptRoom.title}</span>
            </h3>
            <input
              type="password"
              value={passwordAttempt}
              onChange={(e) => setPasswordAttempt(e.target.value)}
              placeholder="Room passcode..."
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPasswordPromptRoom(null)}
                className="min-h-[44px] px-4 rounded-xl bg-[#162336] text-xs font-bold text-[#CBD5E1] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleJoinRoom(passwordPromptRoom.id, passwordAttempt)}
                className="min-h-[44px] px-4 rounded-xl bg-[#087FFF] text-xs font-bold text-white cursor-pointer"
              >
                Join Room
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lazy-loaded 3D Character Editor Modal */}
      {editorOpen && (
        <Suspense fallback={null}>
          <VoxelCharacterEditor
            initialConfig={myCharacter}
            saving={savingCharacter}
            onSave={handleSaveCharacter}
            onClose={() => setEditorOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
