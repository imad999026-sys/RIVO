/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Bell,
  ClipboardCheck,
  Compass,
  Gamepad2,
  Home,
  MessageSquare,
  Mic,
  Shield,
  Trophy,
  User as UserIcon,
  Users,
  Wallet,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  ScreenErrorBoundary,
  ToastProvider,
  installGlobalErrorHandlers,
  setSignInScreenActive,
  showGlobalToast,
} from './components/ToastAndErrorBoundary';
import { AuthProvider, useAuth } from './context/AuthContext';
import { VoiceSessionProvider, useVoiceSession } from './context/VoiceSessionContext';
import { MiniVoicePlayer } from './components/MiniVoicePlayer';
import type { DiscoverSubTab } from './components/DiscoverSocial';
import {
  GiftAnimationOverlay,
  GiftReturnRewardOverlay,
  TopGiftNotificationBannerStack,
  TopServerGiftBanner,
  upsertServerGiftBannerQueue,
  type ActiveGiftVisual,
  type DeliveredReturnRewardPayload,
  type ServerGiftBannerPayload,
} from './components/GiftAnimationOverlay';
import { resolveGiftAnimationTier5 } from './config/giftsConfig';
import { type BigGiftDebugEvent } from './config/bigGiftConfig';
import { logDebugError } from './lib/debugLog';
import { installGiftAudioUnlockListeners } from './lib/giftSoundEffects';
import { consumeCrashLoopRecovery, useGraphicsQuality } from './lib/graphicsSettings';
import {
  enqueueGiftVisualUnits,
  type ComboTrackerMap,
} from './lib/giftAnimationQueue';
import { LevelUpOverlay } from './components/LevelUpOverlay';
import { BffLevelUpOverlay } from './components/BffLevelUpOverlay';
import { BadgeLitCelebrationModal } from './components/CollectibleBadgeGallery';
import { OfflineIndicator, SWUpdatePrompt } from './components/PWAComponents';
import { MissingConfigScreen } from './components/MissingConfigScreen';
import { DiagnosticsPage } from './components/DiagnosticsPage';
import { FIREBASE_RUNTIME_STATUS } from './lib/firebase';
import {
  capturePendingDeepLinkFromWindow,
  clearAllStaleRoomStorage,
  clearPendingDeepLink,
  getStoredLastRoomId,
  isCurrentLocationDiagnostics,
  parseAppLocation,
  readPendingDeepLink,
  replaceUrlCleanly,
} from './lib/routeHelper';
import {
  NotificationsDrawer,
  type NotificationItem,
} from './components/NotificationsDrawer';
import { RivoAvatar, RivoLogo } from './components/RivoBrand';
import { countNewVisitors } from './lib/parentalControl';
import { CoinFlyOverlay, triggerCoinFly } from './components/CoinFlyAnimation';
import { ProposalOverlayModal } from './components/ProposalOverlayModal';
import { RelationshipTagRequestModal } from './components/RelationshipTagRequestModal';
import { ServerCoupleBanner } from './components/ServerCoupleBanner';
import { CeremonyCinematicOverlay } from './components/CeremonyCinematicOverlay';
import { DailyLoginPopup } from './components/DailyLoginPopup';
import { DailyTasksSheet } from './components/DailyTasksSheet';
import { getEffectiveVipLevel, getSafeFrameId } from './config/economyConfig';
import { useDebouncedCallback } from './hooks/useDocumentVisibility';
import { apiRequest, rivoSocket } from './lib/api';
import { setCurrentDebugScreen } from './lib/debugLog';
import type {
  BffLevelUpEventPayload,
  CollectibleBadgeLightingEvent,
  DailyLoginStatusPayload,
  DailyTaskItem,
  GameType,
  GiftNotificationEvent,
  LevelUpEventPayload,
  MarriageHallOverview,
  MarriageProposalRecord,
  RelationshipTagRequestRecord,
  RoomInviteRecord,
  ServerCoupleBannerPayload,
  WeddingRingItem,
} from './types/rivo';

// Core bottom-tab & auth screens imported statically so primary tab navigation
// never fails with "Importing a module script failed" on mobile WebKit / dev restarts.
import { AuthFlow } from './components/AuthFlow';
import { HomeScreen } from './components/HomeScreen';
import { VoiceRoomSystem } from './components/VoiceRoomSystem';
import { ChatsScreen } from './components/ChatsScreen';
import { ProfileAndSettings } from './components/ProfileAndSettings';
import { DiscoverSocial } from './components/DiscoverSocial';

function isModuleImportError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /importing a module script failed|failed to fetch dynamically imported module|error loading dynamically imported module|loading chunk/i.test(
    msg
  );
}

function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await factory();
      } catch (err) {
        lastError = err;
        if (attempt < 2) {
          await new Promise((resolve) => window.setTimeout(resolve, 250 * (attempt + 1)));
        }
      }
    }
    if (isModuleImportError(lastError) && typeof window !== 'undefined') {
      try {
        const key = 'rivo_module_reload_ts';
        const lastReload = Number(window.sessionStorage.getItem(key) || '0');
        if (Date.now() - lastReload > 15_000) {
          window.sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
          return await new Promise<{ default: T }>(() => {});
        }
      } catch {
        // ignore storage errors
      }
    }
    throw lastError;
  });
}

// Secondary hub & modal screens stay code-split with automatic retry + reload recovery
const WalletAndPayments = lazyWithRetry(() =>
  import('./components/WalletAndPayments').then((m) => ({ default: m.WalletAndPayments }))
);
const RankingScreen = lazyWithRetry(() =>
  import('./components/RankingScreen').then((m) => ({ default: m.RankingScreen }))
);
const TasksScreen = lazyWithRetry(() =>
  import('./components/TasksScreen').then((m) => ({ default: m.TasksScreen }))
);
const OnlineFriendsScreen = lazyWithRetry(() =>
  import('./components/OnlineFriendsScreen').then((m) => ({ default: m.OnlineFriendsScreen }))
);
const PublicUserProfileScreen = lazyWithRetry(() =>
  import('./components/PublicUserProfileScreen').then((m) => ({
    default: m.PublicUserProfileScreen,
  }))
);
const GamesCentre = lazyWithRetry(() =>
  import('./components/GamesCentre').then((m) => ({ default: m.GamesCentre }))
);
const VipCenterScreen = lazyWithRetry(() =>
  import('./components/VipCenterScreen').then((m) => ({ default: m.VipCenterScreen }))
);
const AdminDashboard = lazyWithRetry(() =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const CoupleHomeScreen = lazyWithRetry(() =>
  import('./components/CoupleHomeScreen').then((m) => ({ default: m.CoupleHomeScreen }))
);
const WeddingRoomScreen = lazyWithRetry(() =>
  import('./components/WeddingRoomScreen').then((m) => ({ default: m.WeddingRoomScreen }))
);

function ScreenFallback() {
  return (
    <div className="min-h-[45dvh] flex flex-col items-center justify-center gap-3 p-8">
      <div className="w-8 h-8 rounded-full border-2 border-[#087FFF]/30 border-t-[#38B6FF] animate-spin" />
      <p className="text-xs font-medium text-[#91A1B5]">Loading RIVO...</p>
    </div>
  );
}

type MainTab = 'HOME' | 'ROOMS' | 'CHATS' | 'DISCOVER' | 'PROFILE';
type HubMode =
  | 'WALLET'
  | 'VIP'
  | 'GIFTS'
  | 'RANKINGS'
  | 'TASKS'
  | 'ONLINE_FRIENDS'
  | 'GAMES';

const NAV_ITEMS: {
  id: MainTab;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}[] = [
  { id: 'HOME', label: 'Home', icon: Home },
  { id: 'ROOMS', label: 'Rooms', icon: Mic },
  { id: 'CHATS', label: 'Chats', icon: MessageSquare },
  { id: 'DISCOVER', label: 'Discover', icon: Compass },
  { id: 'PROFILE', label: 'Me', icon: UserIcon },
];

function RivoAppShell() {
  const {
    firebaseUser,
    authReady,
    rivoUser,
    wallet,
    adminRole,
    needsProfileSetup,
    sessionReplacedNotice,
    clearSessionReplacedNotice,
    registerEvictionCleanup,
    refreshAccount,
  } = useAuth();
  const {
    activeRoom,
    isMinimized,
    restoreRoom,
    joinRoom,
    leaveRoom,
    pendingRoomSwitch,
    confirmRoomSwitch,
    cancelRoomSwitch,
  } = useVoiceSession();
  const { effectiveQuality } = useGraphicsQuality();

  useEffect(() => {
    return registerEvictionCleanup(() => leaveRoom());
  }, [registerEvictionCleanup, leaveRoom]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.graphics = effectiveQuality;
    }
  }, [effectiveQuality]);

  const [activeTab, setActiveTab] = useState<MainTab>(() => {
    if (typeof window === 'undefined') return 'HOME';
    const parsed = parseAppLocation(window.location);
    if (parsed.roomId || parsed.roomCode) return 'HOME';
    return parsed.tab || 'HOME';
  });
  const [showDiagnostics, setShowDiagnostics] = useState<boolean>(() =>
    isCurrentLocationDiagnostics()
  );
  const [meOpenedFromElsewhere, setMeOpenedFromElsewhere] = useState(false);
  const [meReturnTab, setMeReturnTab] = useState<MainTab>('HOME');
  const [hubMode, setHubMode] = useState<HubMode | null>(null);
  const [showAdmin, setShowAdmin] = useState(false);
  const [initialRoomId, setInitialRoomId] = useState<string | null>(null);
  const [initialGame, setInitialGame] = useState<GameType | null>(null);

  // Capture any incoming room/invite deep link before login WITHOUT making pre-auth API queries
  useEffect(() => {
    capturePendingDeepLinkFromWindow();
    const onLocationChange = () => {
      setShowDiagnostics(isCurrentLocationDiagnostics());
      const parsed = parseAppLocation(window.location);
      if (parsed.roomId || parsed.roomCode) {
        capturePendingDeepLinkFromWindow();
      }
    };
    window.addEventListener('hashchange', onLocationChange);
    window.addEventListener('popstate', onLocationChange);
    return () => {
      window.removeEventListener('hashchange', onLocationChange);
      window.removeEventListener('popstate', onLocationChange);
    };
  }, []);

  // Gate global error toasts while the Sign-In screen is active so only auth errors appear there
  const isShowingSignIn =
    !authReady || !firebaseUser || !firebaseUser.emailVerified || needsProfileSetup || !rivoUser;
  useEffect(() => {
    setSignInScreenActive(isShowingSignIn);
    return () => setSignInScreenActive(false);
  }, [isShowingSignIn]);
  const [giftVisualQueue, setGiftVisualQueue] = useState<ActiveGiftVisual[]>([]);
  const [giftBanners, setGiftBanners] = useState<GiftNotificationEvent[]>([]);
  const [serverGiftBannerQueue, setServerGiftBannerQueue] = useState<ServerGiftBannerPayload[]>([]);
  const dismissedServerBannerIdsRef = useRef<Set<string>>(new Set());
  const [deliveredReturnReward, setDeliveredReturnReward] =
    useState<DeliveredReturnRewardPayload | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [liveAlerts, setLiveAlerts] = useState<NotificationItem[]>([]);
  const [toastAlert, setToastAlert] = useState<{ title: string; body: string } | null>(null);
  const [profileStack, setProfileStack] = useState<string[]>([]);
  const [pendingChatPeer, setPendingChatPeer] = useState<{ uid: string; username: string } | null>(
    null
  );
  const [unreadChatsCount, setUnreadChatsCount] = useState(0);
  const [discoverInitialTab, setDiscoverInitialTab] = useState<DiscoverSubTab | null>(null);
  const [initialFamilyId, setInitialFamilyId] = useState<string | null>(null);
  const [rankingInitialCategory, setRankingInitialCategory] = useState<
    'CHARM' | 'VIP' | 'ROOM' | 'BFF' | 'FAMILY' | null
  >(null);
  const [activeCoupleView, setActiveCoupleView] = useState<{
    mode: 'HOME' | 'PROFILE';
    marriageId?: string | null;
  } | null>(null);
  const [activeWeddingId, setActiveWeddingId] = useState<string | null>(null);
  const [activePrivateChatPeerUid, setActivePrivateChatPeerUid] = useState<string | null>(null);
  const [levelUpQueue, setLevelUpQueue] = useState<LevelUpEventPayload[]>([]);
  const [bffLevelUpQueue, setBffLevelUpQueue] = useState<BffLevelUpEventPayload[]>([]);
  const [badgeLitQueue, setBadgeLitQueue] = useState<CollectibleBadgeLightingEvent[]>([]);
  const [coupleBannerQueue, setCoupleBannerQueue] = useState<ServerCoupleBannerPayload[]>([]);
  const [activeCeremony, setActiveCeremony] = useState<ServerCoupleBannerPayload | null>(null);
  const [incomingProposalPopup, setIncomingProposalPopup] = useState<{
    proposal: MarriageProposalRecord;
    ring: WeddingRingItem;
  } | null>(null);
  const [incomingTagRequests, setIncomingTagRequests] = useState<RelationshipTagRequestRecord[]>([]);
  const [dailyLoginStatus, setDailyLoginStatus] = useState<DailyLoginStatusPayload | null>(null);
  const [dailyLoginOpen, setDailyLoginOpen] = useState(false);
  const [dailyTasksSheetOpen, setDailyTasksSheetOpen] = useState(false);
  const [incomingRoomInvite, setIncomingRoomInvite] = useState<RoomInviteRecord | null>(null);
  const [joiningRoomInvite, setJoiningRoomInvite] = useState(false);
  const [meHasUnreadDot, setMeHasUnreadDot] = useState(false);
  const [discoverDotDismissed, setDiscoverDotDismissed] = useState(false);
  const [appMaintenance, setAppMaintenance] = useState<{
    maintenanceMode: boolean;
    maintenanceMessage: string;
  } | null>(null);
  const seenProposalIdsRef = React.useRef<Set<string>>(new Set());
  const comboTrackerRef = React.useRef<ComboTrackerMap>(new Map());
  const seenGiftTxIdsRef = React.useRef<Set<string>>(new Set());

  // Sync Me tab red dot from unseen visitors & ProfileAndSettings events
  useEffect(() => {
    const onMeDot = (ev: Event) => {
      const detail = (ev as CustomEvent<{ hasDot?: boolean }>).detail;
      setMeHasUnreadDot(Boolean(detail?.hasDot));
    };
    window.addEventListener('rivo:me-unread-dot', onMeDot);
    return () => window.removeEventListener('rivo:me-unread-dot', onMeDot);
  }, []);

  useEffect(() => {
    if (!rivoUser?.uid) {
      setMeHasUnreadDot(false);
      return;
    }
    let cancelled = false;
    apiRequest<{ visitors: { visitedAt?: string }[] }>('/api/profile/visitors')
      .then((res) => {
        if (cancelled) return;
        const unseen = countNewVisitors(rivoUser.uid, res.visitors || []);
        if (unseen > 0) setMeHasUnreadDot(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [rivoUser?.uid]);

  useEffect(() => {
    if (activeTab === 'DISCOVER' && !hubMode) {
      setDiscoverDotDismissed(true);
    }
  }, [activeTab, hubMode]);

  useEffect(() => {
    if (incomingTagRequests.length > 0) {
      setDiscoverDotDismissed(false);
    }
  }, [incomingTagRequests.length]);

  const viewContextRef = React.useRef({
    activeTab,
    hubMode,
    showAdmin,
    activeRoomId: activeRoom?.id || null,
    isMinimized,
    activePrivateChatPeerUid,
  });
  viewContextRef.current = {
    activeTab,
    hubMode,
    showAdmin,
    activeRoomId: activeRoom?.id || null,
    isMinimized,
    activePrivateChatPeerUid,
  };

  // Global uncaught error + unhandledrejection protection, crash-loop guard, audio unlock, and cross-screen shortcuts
  useEffect(() => {
    installGlobalErrorHandlers();
    installGiftAudioUnlockListeners();
    let crashToastTimer = 0;
    if (consumeCrashLoopRecovery()) {
      crashToastTimer = window.setTimeout(() => {
        showGlobalToast(
          'info',
          'We switched to Low graphics because the app crashed last time'
        );
      }, 300);
    }
    const handleOpenVipCenter = () => {
      setShowAdmin(false);
      setProfileStack([]);
      setActiveCoupleView(null);
      setActiveWeddingId(null);
      setHubMode('VIP');
    };
    const handleOpenWalletShortcut = () => {
      setShowAdmin(false);
      setProfileStack([]);
      setActiveCoupleView(null);
      setActiveWeddingId(null);
      setHubMode('WALLET');
    };
    const handleOpenCoupleShortcut = (event: Event) => {
      const detail = (event as CustomEvent<{ marriageId?: string | null }>).detail;
      setShowAdmin(false);
      setProfileStack([]);
      setActiveWeddingId(null);
      setHubMode(null);
      if (detail?.marriageId) {
        setActiveCoupleView({ mode: 'PROFILE', marriageId: detail.marriageId });
      } else {
        setActiveCoupleView({ mode: 'HOME', marriageId: null });
      }
    };
    window.addEventListener('rivo:open-vip-center', handleOpenVipCenter);
    window.addEventListener('rivo:open-wallet', handleOpenWalletShortcut);
    window.addEventListener('rivo:open-couple-home', handleOpenCoupleShortcut);
    return () => {
      if (crashToastTimer) window.clearTimeout(crashToastTimer);
      window.removeEventListener('rivo:open-vip-center', handleOpenVipCenter);
      window.removeEventListener('rivo:open-wallet', handleOpenWalletShortcut);
      window.removeEventListener('rivo:open-couple-home', handleOpenCoupleShortcut);
    };
  }, []);

  useEffect(() => {
    const label = showAdmin
      ? 'Admin Console'
      : hubMode
        ? hubMode
        : activeTab === 'ROOMS' && activeRoom
          ? activeRoom.roomMode === 'VIDEO'
            ? `Video Room (${activeRoom.roomCode})`
            : `Voice Room (${activeRoom.roomCode})`
          : activeTab;
    setCurrentDebugScreen(label);
  }, [activeTab, hubMode, showAdmin, activeRoom?.id, activeRoom?.roomMode, activeRoom?.roomCode]);

  // Trigger flying gold coins animation automatically whenever the user's balance increases
  const prevWalletBalanceRef = React.useRef<{ uid: string | null; balance: number | null }>({
    uid: null,
    balance: null,
  });
  useEffect(() => {
    const uid = rivoUser?.uid || null;
    const bal = typeof wallet?.balance === 'number' ? wallet.balance : null;
    if (!uid || bal === null) {
      prevWalletBalanceRef.current = { uid, balance: bal };
      return;
    }
    const prev = prevWalletBalanceRef.current;
    if (prev.uid === uid && prev.balance !== null && bal > prev.balance) {
      triggerCoinFly({ amount: bal - prev.balance });
    }
    prevWalletBalanceRef.current = { uid, balance: bal };
  }, [rivoUser?.uid, wallet?.balance]);

  // Deep-link support for shared private game room URLs (?gameRoom=CODE)
  useEffect(() => {
    if (!rivoUser) return;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('gameRoom')) {
        setHubMode('GAMES');
      }
    } catch {
      // ignore
    }
  }, [rivoUser?.uid]);

  // Daily Login 7-Day Popup: auto-open once per IST day on first open when claimable
  useEffect(() => {
    if (!rivoUser || needsProfileSetup) return;
    let cancelled = false;
    void apiRequest<{ status: DailyLoginStatusPayload }>('/api/daily-login')
      .then((res) => {
        if (cancelled || !res?.status) return;
        setDailyLoginStatus(res.status);
        const seenKey = `rivo_daily_login_shown_${rivoUser.uid}_${res.status.istDateKey}`;
        let alreadyShown = false;
        try {
          alreadyShown = window.localStorage.getItem(seenKey) === '1';
        } catch {
          // ignore storage errors
        }
        if (res.status.canClaimToday && !alreadyShown) {
          setDailyLoginOpen(true);
          try {
            window.localStorage.setItem(seenKey, '1');
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {
        // ignore transient network errors
      });
    return () => {
      cancelled = true;
    };
  }, [rivoUser?.uid, needsProfileSetup]);

  // Debounce burst realtime account refreshes (250ms) so heavy gift/chat traffic never hammers the API
  const debouncedRefreshAccount = useDebouncedCallback(() => {
    void refreshAccount();
  }, 250);

  // Per-unit animation queue (x10 -> 10 plays, x99 -> 99 plays) with transaction dedupe + 3s COMBO xN tracking
  const enqueueGiftVisual = useCallback((visual: ActiveGiftVisual | null) => {
    if (!visual) return;
    setGiftVisualQueue((prev) =>
      enqueueGiftVisualUnits(prev, visual, comboTrackerRef.current, seenGiftTxIdsRef.current)
    );
  }, []);

  const bannerTimersRef = React.useRef<Map<string, number>>(new Map());

  const enqueueGiftBanner = useCallback((banner: GiftNotificationEvent) => {
    setGiftBanners((prev) => {
      if (prev.some((b) => b.id === banner.id)) return prev;
      return [banner, ...prev].slice(0, 5);
    });
    const timer = window.setTimeout(() => {
      bannerTimersRef.current.delete(banner.id);
      setGiftBanners((prev) => prev.filter((b) => b.id !== banner.id));
    }, 5500);
    bannerTimersRef.current.set(banner.id, timer);
  }, []);

  const handleDismissGiftBanner = useCallback((id: string) => {
    const timer = bannerTimersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      bannerTimersRef.current.delete(id);
    }
    setGiftBanners((prev) => prev.filter((b) => b.id !== id));
  }, []);

  useEffect(() => {
    const timers = bannerTimersRef.current;
    return () => {
      for (const t of timers.values()) {
        window.clearTimeout(t);
      }
      timers.clear();
    };
  }, []);

  // Listen for real-time system notifications, gift banners/animations, return rewards, and VIP/wallet refreshes
  useEffect(() => {
    if (!rivoUser) return;
    const unsub = rivoSocket.subscribe((msg) => {
      if (msg.type === 'system:notification') {
        const title = String(msg.notification?.title || msg.title || 'RIVO Update');
        const body = String(msg.notification?.body || msg.body || '');
        const notifType = String(msg.notification?.type || msg.notifType || 'SYSTEM');
        const item: NotificationItem = {
          id: `live_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          title,
          body,
          type: notifType,
          read: false,
          createdAt: new Date().toISOString(),
          source: 'live',
        };
        setLiveAlerts((prev) => [item, ...prev].slice(0, 25));
        setToastAlert({ title, body });
        window.setTimeout(() => {
          setToastAlert((curr) =>
            curr && curr.title === title && curr.body === body ? null : curr
          );
        }, 4500);
        if (
          notifType === 'PAYMENT' ||
          notifType === 'WALLET' ||
          notifType === 'VIP' ||
          notifType === 'MARRIAGE'
        ) {
          debouncedRefreshAccount();
        }
      } else if (msg.type === 'server:couple_banner' && msg.banner) {
        const incoming = msg.banner as ServerCoupleBannerPayload;
        setCoupleBannerQueue((prev) => {
          if (prev.some((b) => b.id === incoming.id)) return prev;
          return [...prev, incoming].slice(-6);
        });
      } else if (msg.type === 'marriage:proposal_rejected') {
        const body = String(
          msg.message || 'Your marriage proposal was gently declined. Your ring remains in your Ring Box.'
        );
        setToastAlert({ title: 'Proposal Update', body });
        window.setTimeout(() => {
          setToastAlert((curr) => (curr && curr.body === body ? null : curr));
        }, 5000);
        debouncedRefreshAccount();
      } else if (msg.type === 'room:invite_received' && msg.invite) {
        const inv = msg.invite as RoomInviteRecord;
        setIncomingRoomInvite(inv);
        setUnreadChatsCount((prev) => prev + 1);
        const item: NotificationItem = {
          id: `rinv_notif_${inv.inviteId}`,
          title: 'Voice Room Invite',
          body: `${inv.inviterName} invited you to ${inv.roomTitle}`,
          type: 'SYSTEM',
          read: false,
          createdAt: inv.createdAt || new Date().toISOString(),
          source: 'live',
        };
        setLiveAlerts((prev) => [item, ...prev].slice(0, 25));

        // Fire browser push notification if enabled by the user
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          try {
            const notif = new Notification('RIVO Room Invite', {
              body: `${inv.inviterName} invited you to ${inv.roomTitle}`,
              icon: '/icons/icon-192.png',
              tag: `rivo_room_invite_${inv.inviteId}`,
            });
            notif.onclick = () => {
              window.focus();
              setIncomingRoomInvite(inv);
            };
          } catch {
            // Non-blocking
          }
        }
      } else if (msg.type === 'official:message' && msg.message) {
        const title = String(msg.message.title || 'RIVO Official');
        const body = String(msg.message.body || '');
        setUnreadChatsCount((prev) => prev + 1);
        setToastAlert({ title: `RIVO Official · ${title}`, body });
        window.setTimeout(() => {
          setToastAlert((curr) => (curr && curr.body === body ? null : curr));
        }, 5500);
        debouncedRefreshAccount();
      } else if (msg.type === 'order:updated' && msg.order) {
        const status = String(msg.order.status || '');
        if (status === 'APPROVED' || status === 'REJECTED') {
          debouncedRefreshAccount();
        }
      } else if (
        msg.type === 'wallet:updated' ||
        msg.type === 'vip:updated' ||
        msg.type === 'marriage:updated' ||
        msg.type === 'couple:background_updated' ||
        msg.type === 'profile:gift_updated'
      ) {
        if (msg.type === 'marriage:updated' && msg.event === 'PROPOSAL_RECEIVED') {
          void apiRequest<MarriageHallOverview>('/api/marriage/hall')
            .then((hall) => {
              const nextIncoming = (hall.incomingProposals || []).find(
                (p) => p.status === 'PENDING' && !seenProposalIdsRef.current.has(p.proposalId)
              );
              if (nextIncoming) {
                seenProposalIdsRef.current.add(nextIncoming.proposalId);
                const ringObj =
                  (hall.ringCatalog || []).find((r) => r.ringId === nextIncoming.ringId) ||
                  hall.ringCatalog?.[0];
                if (ringObj) {
                  setIncomingProposalPopup({ proposal: nextIncoming, ring: ringObj });
                }
              }
            })
            .catch(() => {});
        }
        debouncedRefreshAccount();
      } else if (msg.type === 'gift:received' && msg.gift) {
        const ctx = viewContextRef.current;
        const scope = msg.scope || (msg.roomId ? 'VOICE_ROOM' : 'PRIVATE_CHAT');
        let shouldDisplayHere = false;

        if (scope === 'VOICE_ROOM' && msg.roomId) {
          // Strictly show Voice Room gifts ONLY inside that exact Voice Room.
          shouldDisplayHere =
            ctx.activeTab === 'ROOMS' &&
            !ctx.hubMode &&
            !ctx.showAdmin &&
            !ctx.isMinimized &&
            ctx.activeRoomId === msg.roomId;
        } else {
          // Strictly show Private Chat gifts ONLY inside that exact sender/receiver DM thread.
          const senderUid = String(msg.senderUid || '');
          const receiverUid = String(msg.receiverUid || '');
          const peerUid = ctx.activePrivateChatPeerUid;
          shouldDisplayHere = Boolean(
            ctx.activeTab === 'CHATS' &&
              !ctx.hubMode &&
              !ctx.showAdmin &&
              peerUid &&
              ((senderUid === peerUid && receiverUid === rivoUser.uid) ||
                (senderUid === rivoUser.uid && receiverUid === peerUid))
          );
        }

        if (!shouldDisplayHere) {
          debouncedRefreshAccount();
          return;
        }

        const effectiveCoins = Number(msg.totalCoins || msg.gift.price * (msg.quantity || 1));
        const tier = msg.animationTier || resolveGiftAnimationTier5(effectiveCoins);
        const isFullScreen =
          tier === 'FULLSCREEN_CINEMATIC' || tier === 'SERVER_EPIC' || tier === 'CINEMATIC';
        const eventId = msg.transactionId || msg.notification?.id || `${msg.gift.id}_${Date.now()}`;
        enqueueGiftVisual({
          id: eventId,
          gift: msg.gift,
          isCinematic: isFullScreen,
          animationTier: tier,
          senderName: msg.senderName,
          receiverName: msg.receiverName,
          recipientMode: msg.recipientMode === 'ALL_ON_MIC' ? 'ALL_ON_MIC' : 'SINGLE',
          quantity: msg.quantity || 1,
          charmAwarded: msg.charmAwarded,
          rivoCoinsAwarded: msg.rivoCoinsAwarded ?? msg.goldCoinsAwarded,
        });
        // Show thin room banner for Tier 3 (1,000–9,999 coins); Tier 4/5 use full-screen cinematic + server banner
        if (msg.notification && effectiveCoins >= 1_000 && effectiveCoins < 10_000) {
          enqueueGiftBanner(msg.notification as GiftNotificationEvent);
        }
        const receivedCoins = Number(msg.rivoCoinsAwarded ?? msg.goldCoinsAwarded ?? 0);
        if (msg.receiverUid === rivoUser.uid && receivedCoins > 0) {
          triggerCoinFly({ amount: receivedCoins });
        }
        debouncedRefreshAccount();
      } else if (msg.type === 'server:gift_banner' && msg.banner) {
        const incoming = msg.banner as ServerGiftBannerPayload;
        setServerGiftBannerQueue((prev) =>
          upsertServerGiftBannerQueue(prev, incoming, dismissedServerBannerIdsRef.current)
        );
      } else if (msg.type === 'debug:big_gift_log' && msg.event) {
        const ev = msg.event as BigGiftDebugEvent;
        const qtyLabel = `x${Math.max(1, Number(ev.quantity ?? 1))}`;
        const summary =
          ev.status === 'CREATED'
            ? `Big-gift notification CREATED (${ev.isTest ? 'TEST' : qtyLabel}): ${ev.senderName} -> ${ev.receiverName || 'Receiver'} · ${ev.giftName} (${ev.totalCoins.toLocaleString()} coins)`
            : ev.status === 'UPDATED'
              ? `Big-gift notification UPDATED (count ${qtyLabel}): ${ev.senderName} -> ${ev.receiverName || 'Receiver'} · ${ev.giftName} (${ev.totalCoins.toLocaleString()} coins)`
              : ev.status === 'DELIVERED'
                ? `Big-gift notification DELIVERED to ${ev.deliveredCount ?? 0} client(s) (${qtyLabel}): ${ev.senderName} · ${ev.giftName} (${ev.totalCoins.toLocaleString()} coins)`
                : `Big-gift notification SKIPPED (${ev.reason || 'UNKNOWN'}): ${ev.senderName} · ${ev.giftName} (${ev.totalCoins.toLocaleString()} coins)`;
        logDebugError({
          screen: 'BigGift',
          message: summary,
          stack: JSON.stringify(ev),
        });
      } else if (msg.type === 'gift:reward_delivered' && msg.reward) {
        if (Number(msg.reward.coinsAwarded || 0) > 0) {
          triggerCoinFly({ amount: Number(msg.reward.coinsAwarded) });
        }
        setDeliveredReturnReward({
          reward: msg.reward,
          receiverCharm: msg.receiverCharm || null,
        });
        debouncedRefreshAccount();
      } else if (msg.type === 'user:level_up') {
        const data = (msg.levelUp || msg) as Record<string, unknown>;
        const uid = String(data.uid || '');
        if (!uid || uid === rivoUser.uid) {
          const payload: LevelUpEventPayload = {
            id: String(data.id || `lvl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
            uid: uid || rivoUser.uid,
            username: String(data.username || rivoUser.username),
            previousLevel: Number(data.previousLevel || 1),
            newLevel: Number(data.newLevel || 2),
            pointsAdded: Number(data.pointsAdded || 0),
            totalPoints: Number(data.totalPoints || 0),
            createdAt: String(data.createdAt || new Date().toISOString()),
          };
          setLevelUpQueue((prev) => [...prev, payload].slice(-4));
        }
        debouncedRefreshAccount();
      } else if (msg.type === 'relationship_tag:request' && msg.request) {
        const req = msg.request as RelationshipTagRequestRecord;
        if (req.receiverUid === rivoUser.uid && req.status === 'PENDING') {
          setIncomingTagRequests((prev) =>
            prev.some((r) => r.id === req.id) ? prev : [...prev, req]
          );
        }
      } else if (msg.type === 'relationship_tag:responded' && msg.request) {
        const req = msg.request as RelationshipTagRequestRecord;
        setIncomingTagRequests((prev) => prev.filter((r) => r.id !== req.id));
        const accepted = req.status === 'ACCEPTED';
        const isSender = req.senderUid === rivoUser.uid;
        const title = accepted ? 'Relationship Tag Added!' : 'Tag Request Declined';
        const body = accepted
          ? isSender
            ? `${req.receiverName} accepted your ${req.tagLabel} tag request. It is now linked on both profiles!`
            : `You and ${req.senderName} now share the ${req.tagLabel} tag on both profiles!`
          : isSender
            ? `${req.receiverName} declined your ${req.tagLabel} tag request.`
            : `You declined ${req.senderName}'s ${req.tagLabel} tag request.`;
        setToastAlert({ title, body });
        window.setTimeout(() => {
          setToastAlert((curr) => (curr && curr.body === body ? null : curr));
        }, 5000);
        debouncedRefreshAccount();
      } else if (msg.type === 'bff_break:requested' && msg.request) {
        const req = msg.request as {
          requesterUid?: string;
          requesterName?: string;
          partnerUid?: string;
          tagLabel?: string;
        };
        if (req.partnerUid === rivoUser.uid) {
          const body = `${req.requesterName || 'Your partner'} requested to break your ${req.tagLabel || 'BFF'} tag. Open Profile > BFF > Requests to respond.`;
          setToastAlert({ title: 'BFF Break Request', body });
          window.setTimeout(() => {
            setToastAlert((curr) => (curr && curr.body === body ? null : curr));
          }, 6000);
          debouncedRefreshAccount();
        }
      } else if (msg.type === 'bff_break:responded' && msg.request) {
        const req = msg.request as {
          requesterUid?: string;
          requesterName?: string;
          partnerUid?: string;
          partnerName?: string;
          tagLabel?: string;
          status?: string;
        };
        const approved = req.status === 'APPROVED';
        const isRequester = req.requesterUid === rivoUser.uid;
        const body = approved
          ? isRequester
            ? `${req.partnerName || 'Your partner'} approved breaking your ${req.tagLabel || 'BFF'} tag.`
            : `You approved breaking your ${req.tagLabel || 'BFF'} tag with ${req.requesterName || 'your partner'}.`
          : isRequester
            ? `${req.partnerName || 'Your partner'} declined breaking your ${req.tagLabel || 'BFF'} tag.`
            : `You declined breaking your ${req.tagLabel || 'BFF'} tag.`;
        setToastAlert({
          title: approved ? 'BFF Tag Removed' : 'BFF Break Declined',
          body,
        });
        window.setTimeout(() => {
          setToastAlert((curr) => (curr && curr.body === body ? null : curr));
        }, 5000);
        debouncedRefreshAccount();
      } else if (msg.type === 'bff:broken') {
        const tagLabel = String((msg as { tagLabel?: string }).tagLabel || 'BFF');
        const actorName = String((msg as { actorName?: string }).actorName || 'Your partner');
        const actorUid = String((msg as { actorUid?: string }).actorUid || '');
        const body =
          actorUid === rivoUser.uid
            ? `Your ${tagLabel} BFF tag has been broken.`
            : `${actorName} broke your ${tagLabel} BFF tag.`;
        setToastAlert({ title: 'BFF Tag Removed', body });
        window.setTimeout(() => {
          setToastAlert((curr) => (curr && curr.body === body ? null : curr));
        }, 5000);
        debouncedRefreshAccount();
      } else if (msg.type === 'badge:lit' && Array.isArray(msg.events)) {
        const incoming = msg.events as CollectibleBadgeLightingEvent[];
        if (incoming.length > 0) {
          setBadgeLitQueue((prev) => {
            const seen = new Set(prev.map((e) => e.id));
            const next = [...prev];
            for (const ev of incoming) {
              if (ev?.id && !seen.has(ev.id)) {
                next.push(ev);
                seen.add(ev.id);
              }
            }
            return next.slice(-8);
          });
          debouncedRefreshAccount();
        }
      } else if (msg.type === 'bff:bond_updated') {
        debouncedRefreshAccount();
      } else if (msg.type === 'bff:level_up') {
        const payload = msg as unknown as Partial<BffLevelUpEventPayload>;
        if (payload.id && Number(payload.newLevel || 0) > Number(payload.previousLevel || 0)) {
          const item: BffLevelUpEventPayload = {
            id: String(payload.id),
            pairKey: String(payload.pairKey || ''),
            tagId: String(payload.tagId || 'bestie'),
            tagLabel: String(payload.tagLabel || 'BFF'),
            partnerUid: String(payload.partnerUid || ''),
            partnerName: String(payload.partnerName || 'Partner'),
            partnerAvatar: String(payload.partnerAvatar || ''),
            previousLevel: Number(payload.previousLevel || 1),
            newLevel: Number(payload.newLevel || 2),
            bondPoints: Number(payload.bondPoints || 0),
            pointsDelta: Number(payload.pointsDelta || 0),
            source: payload.source === 'GUARD' ? 'GUARD' : 'GIFT',
            createdAt: String(payload.createdAt || new Date().toISOString()),
          };
          setBffLevelUpQueue((prev) =>
            prev.some((e) => e.id === item.id) ? prev : [...prev, item].slice(-6)
          );
        }
        debouncedRefreshAccount();
      } else if (msg.type === 'app:settings_updated' && msg.settings) {
        const s = msg.settings as { maintenanceMode?: boolean; maintenanceMessage?: string };
        setAppMaintenance({
          maintenanceMode: Boolean(s.maintenanceMode),
          maintenanceMessage: String(s.maintenanceMessage || ''),
        });
      }
    });

    return unsub;
  }, [rivoUser, debouncedRefreshAccount, enqueueGiftVisual, enqueueGiftBanner]);

  useEffect(() => {
    let cancelled = false;
    apiRequest<{ settings?: { maintenanceMode?: boolean; maintenanceMessage?: string } }>(
      '/api/app/settings',
      { retries: 0 }
    )
      .then((res) => {
        if (cancelled || !res?.settings) return;
        setAppMaintenance({
          maintenanceMode: Boolean(res.settings.maintenanceMode),
          maintenanceMessage: String(res.settings.maintenanceMessage || ''),
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Check once on sign-in for any pending incoming marriage proposal so recipient sees the full-screen popup
  useEffect(() => {
    if (!rivoUser) return;
    let active = true;
    apiRequest<MarriageHallOverview>('/api/marriage/hall')
      .then((hall) => {
        if (!active) return;
        const pending = (hall.incomingProposals || []).find(
          (p) => p.status === 'PENDING' && !seenProposalIdsRef.current.has(p.proposalId)
        );
        if (pending) {
          seenProposalIdsRef.current.add(pending.proposalId);
          const ringObj =
            (hall.ringCatalog || []).find((r) => r.ringId === pending.ringId) ||
            hall.ringCatalog?.[0];
          if (ringObj) {
            setIncomingProposalPopup({ proposal: pending, ring: ringObj });
          }
        }
      })
      .catch(() => {});

    apiRequest<{ incoming: RelationshipTagRequestRecord[] }>('/api/relationship-tags/requests')
      .then((res) => {
        if (!active) return;
        const pending = (res.incoming || []).filter((r) => r.status === 'PENDING');
        if (pending.length > 0) {
          setIncomingTagRequests(pending);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [rivoUser?.uid]);

  // Android hardware Back button & browser history back navigation support
  const handleStepBack = useCallback((): boolean => {
    if (notificationsOpen) {
      setNotificationsOpen(false);
      return true;
    }
    if (profileStack.length > 0) {
      setProfileStack((prev) => prev.slice(0, -1));
      return true;
    }
    if (activeWeddingId) {
      setActiveWeddingId(null);
      return true;
    }
    if (activeCoupleView) {
      setActiveCoupleView(null);
      return true;
    }
    if (showAdmin) {
      setShowAdmin(false);
      return true;
    }
    if (hubMode) {
      setHubMode(null);
      setInitialGame(null);
      return true;
    }
    if (activeTab !== 'HOME') {
      setActiveTab('HOME');
      return true;
    }
    return false;
  }, [notificationsOpen, profileStack.length, activeWeddingId, activeCoupleView, showAdmin, hubMode, activeTab]);

  useEffect(() => {
    const onPopState = () => {
      if (handleStepBack()) {
        try {
          window.history.pushState({ rivoNav: true }, '');
        } catch {
          // Ignore in restricted history contexts
        }
      }
    };
    try {
      window.history.pushState({ rivoNav: true }, '');
    } catch {
      // Ignore
    }
    window.addEventListener('popstate', onPopState);

    // Capacitor Android hardware Back button bridge
    const capApp = (window as any)?.Capacitor?.Plugins?.App;
    let capHandle: { remove?: () => void } | null = null;
    if (capApp?.addListener) {
      Promise.resolve(
        capApp.addListener('backButton', () => {
          const handled = handleStepBack();
          if (!handled && capApp.minimizeApp) {
            capApp.minimizeApp();
          }
        })
      )
        .then((h: any) => {
          capHandle = h;
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('popstate', onPopState);
      capHandle?.remove?.();
    };
  }, [handleStepBack]);

  const handleOpenRoom = useCallback((roomId: string) => {
    setHubMode(null);
    setShowAdmin(false);
    restoreRoom();
    setInitialRoomId(roomId);
    setActiveTab('ROOMS');
  }, [restoreRoom]);

  const handleJoinRoomInvite = useCallback(
    async ({ roomId, inviteToken }: { roomId: string; inviteToken?: string }) => {
      setJoiningRoomInvite(true);
      try {
        await joinRoom(roomId, undefined, inviteToken);
        setIncomingRoomInvite(null);
        setHubMode(null);
        setShowAdmin(false);
        setProfileStack([]);
        setActiveTab('ROOMS');
      } catch (err: any) {
        const msg = err?.message || 'Unable to join room.';
        const isNotFoundOrClosed =
          err?.isNotFound ||
          err?.status === 404 ||
          /no longer available|not found|closed/i.test(String(msg));
        if (isNotFoundOrClosed) {
          clearAllStaleRoomStorage();
          setIncomingRoomInvite(null);
          showGlobalToast('info', 'This room is no longer available');
          return;
        }
        showGlobalToast('error', msg);
        throw err;
      } finally {
        setJoiningRoomInvite(false);
      }
    },
    [joinRoom]
  );

  // Post-login validation of deep links (?room=, /rooms/:id, #/rooms/:id), pending invites, and stored lastRoomId.
  // Never runs before authReady && verified rivoUser; silently clears stale IDs and opens Home with a small toast.
  const validatedPostLoginDeepLinkUidRef = React.useRef<string | null>(null);
  useEffect(() => {
    if (
      !authReady ||
      !firebaseUser?.emailVerified ||
      !rivoUser?.uid ||
      needsProfileSetup ||
      typeof window === 'undefined'
    ) {
      if (!rivoUser?.uid) {
        validatedPostLoginDeepLinkUidRef.current = null;
      }
      return;
    }
    if (validatedPostLoginDeepLinkUidRef.current === rivoUser.uid) {
      return;
    }
    validatedPostLoginDeepLinkUidRef.current = rivoUser.uid;

    const urlLink = capturePendingDeepLinkFromWindow();
    const pendingLink = urlLink || readPendingDeepLink();
    const storedLastRoomId = !pendingLink ? getStoredLastRoomId() : null;

    if (!pendingLink && !storedLastRoomId) return;

    let cancelled = false;
    (async () => {
      try {
        let targetRoomId = pendingLink?.roomId || storedLastRoomId || '';
        const codeParam = pendingLink?.code || '';
        const inviteTokenParam = pendingLink?.inviteToken || '';
        let roomExistsAndOpen = false;

        if (!targetRoomId && codeParam) {
          const resolved = await apiRequest<{ room?: { id: string; status?: string } }>(
            `/api/rooms/by-code/${encodeURIComponent(codeParam)}`,
            { suppressDebugLogOn404: true, retries: 0 }
          );
          if (resolved?.room?.id && resolved.room.status !== 'CLOSED') {
            targetRoomId = resolved.room.id;
            roomExistsAndOpen = true;
          }
        } else if (targetRoomId) {
          const resolved = await apiRequest<{ room?: { id: string; status?: string } }>(
            `/api/rooms/${encodeURIComponent(targetRoomId)}`,
            { suppressDebugLogOn404: true, retries: 0 }
          );
          if (resolved?.room?.id && resolved.room.status !== 'CLOSED') {
            targetRoomId = resolved.room.id;
            roomExistsAndOpen = true;
          }
        }

        if (cancelled) return;
        clearPendingDeepLink();

        if (!roomExistsAndOpen || !targetRoomId) {
          clearAllStaleRoomStorage();
          replaceUrlCleanly('/');
          setActiveTab('HOME');
          showGlobalToast('info', 'This room is no longer available');
          return;
        }

        replaceUrlCleanly(`/rooms/${encodeURIComponent(targetRoomId)}`);
        if (inviteTokenParam) {
          await handleJoinRoomInvite({ roomId: targetRoomId, inviteToken: inviteTokenParam });
        } else {
          handleOpenRoom(targetRoomId);
        }
      } catch (err: any) {
        if (cancelled) return;
        clearAllStaleRoomStorage();
        replaceUrlCleanly('/');
        setActiveTab('HOME');
        const isNotFoundOrClosed =
          err?.isNotFound ||
          err?.status === 404 ||
          /no longer available|not found|closed/i.test(String(err?.message || ''));
        if (isNotFoundOrClosed) {
          showGlobalToast('info', 'This room is no longer available');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    authReady,
    firebaseUser?.emailVerified,
    rivoUser?.uid,
    needsProfileSetup,
    handleJoinRoomInvite,
    handleOpenRoom,
  ]);

  const handleLaunchGame = useCallback((game: GameType) => {
    setShowAdmin(false);
    setInitialGame(game);
    setHubMode('GAMES');
  }, []);

  const handleOpenGamesLobby = useCallback(() => {
    setShowAdmin(false);
    setInitialGame(null);
    setHubMode('GAMES');
  }, []);

  const handleOpenFamily = useCallback((familyId?: string) => {
    setProfileStack([]);
    setHubMode(null);
    setShowAdmin(false);
    setMeOpenedFromElsewhere(false);
    setDiscoverInitialTab('FAMILIES');
    setInitialFamilyId(familyId && familyId.trim() ? familyId.trim() : null);
    setActiveTab('DISCOVER');
  }, []);

  const handleOpenFamilyRankings = useCallback(() => {
    setShowAdmin(false);
    setRankingInitialCategory('FAMILY');
    setHubMode('RANKINGS');
  }, []);

  const syncTabUrl = useCallback((tab: MainTab) => {
    const pathMap: Record<MainTab, string> = {
      HOME: '/',
      ROOMS: '/rooms',
      CHATS: '/chats',
      DISCOVER: '/discover',
      PROFILE: '/me',
    };
    replaceUrlCleanly(pathMap[tab]);
  }, []);

  const handleSelectBottomTab = useCallback(
    (tab: MainTab) => {
      setHubMode(null);
      setShowAdmin(false);
      setMeOpenedFromElsewhere(false);
      setActiveTab(tab);
      syncTabUrl(tab);
    },
    [syncTabUrl]
  );

  const handleNavigateTab = useCallback(
    (tab: MainTab) => {
      setHubMode(null);
      setShowAdmin(false);
      if (tab === 'PROFILE') {
        setMeReturnTab((curr) => (activeTab !== 'PROFILE' ? activeTab : curr));
        setMeOpenedFromElsewhere(true);
      } else {
        setMeOpenedFromElsewhere(false);
      }
      setActiveTab(tab);
      syncTabUrl(tab);
    },
    [activeTab, syncTabUrl]
  );

  const handleCompleteGiftVisualItem = useCallback((id: string) => {
    setGiftVisualQueue((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleSkipCurrentGiftVisual = useCallback(() => {
    setGiftVisualQueue((prev) => prev.slice(1));
  }, []);

  const handleSkipAllGiftVisuals = useCallback(() => {
    setGiftVisualQueue([]);
  }, []);

  const handleDismissServerBanner = useCallback(() => {
    setServerGiftBannerQueue((prev) => {
      const dismissed = prev[0];
      if (dismissed) {
        const set = dismissedServerBannerIdsRef.current;
        set.add(dismissed.id);
        if (dismissed.comboIdempotencyKey) {
          set.add(dismissed.comboIdempotencyKey);
        }
        if (set.size > 80) {
          const oldest = set.values().next().value;
          if (oldest) set.delete(oldest);
        }
      }
      return prev.slice(1);
    });
  }, []);

  const handleDismissReturnReward = useCallback(() => {
    setDeliveredReturnReward(null);
  }, []);

  const handleOpenUserProfile = useCallback((uid: string) => {
    if (!uid) return;
    setProfileStack((prev) => (prev[prev.length - 1] === uid ? prev : [...prev, uid]));
  }, []);

  const handleCloseUserProfile = useCallback(() => {
    setProfileStack((prev) => prev.slice(0, -1));
  }, []);

  const handleStartDirectChat = useCallback((peer: { uid: string; username: string }) => {
    setProfileStack([]);
    setActiveCoupleView(null);
    setActiveWeddingId(null);
    setHubMode(null);
    setShowAdmin(false);
    setPendingChatPeer(peer);
    setActiveTab('CHATS');
  }, []);

  const handleOpenCoupleProfile = useCallback((marriageId: string) => {
    if (!marriageId) return;
    setProfileStack([]);
    setActiveCoupleView({ mode: 'PROFILE', marriageId });
  }, []);

  const handleOpenCoupleHome = useCallback(() => {
    setProfileStack([]);
    setActiveCoupleView({ mode: 'HOME', marriageId: null });
  }, []);

  const handleEnterWeddingRoom = useCallback((weddingId: string) => {
    if (!weddingId) return;
    setProfileStack([]);
    setActiveCoupleView(null);
    setActiveWeddingId(weddingId);
  }, []);

  const handleOpenMarriageHall = useCallback(() => {
    setProfileStack([]);
    setActiveCoupleView(null);
    setActiveWeddingId(null);
    setHubMode(null);
    setShowAdmin(false);
    setDiscoverInitialTab('MARRIAGE');
    setActiveTab('DISCOVER');
  }, []);

  const handleTaskAction = useCallback((action: DailyTaskItem['actionHint']) => {
    setShowAdmin(false);
    if (action === 'GAMES') {
      setInitialGame(null);
      setHubMode('GAMES');
      return;
    }
    setHubMode(null);
    if (action === 'ROOMS') {
      setMeOpenedFromElsewhere(false);
      setActiveTab('ROOMS');
    } else if (action === 'CHATS') {
      setMeOpenedFromElsewhere(false);
      setActiveTab('CHATS');
    } else if (action === 'DISCOVER') {
      setMeOpenedFromElsewhere(false);
      setActiveTab('DISCOVER');
    } else if (action === 'PROFILE') {
      setMeReturnTab(activeTab === 'PROFILE' ? 'HOME' : activeTab);
      setMeOpenedFromElsewhere(true);
      setActiveTab('PROFILE');
    } else {
      setMeOpenedFromElsewhere(false);
      setActiveTab('HOME');
    }
  }, [activeTab]);

  if (!authReady) {
    return (
      <div className="min-h-[100dvh] bg-[#070A10] flex flex-col items-center justify-center p-6">
        <RivoLogo size="lg" showWordmark />
        <div className="mt-8 w-44 h-1 rounded-full bg-[#111A28] overflow-hidden">
          <div className="h-full w-1/2 bg-gradient-to-r from-[#087FFF] to-[#38B6FF] animate-pulse rounded-full" />
        </div>
      </div>
    );
  }

  if (sessionReplacedNotice) {
    return (
      <div className="min-h-[100dvh] bg-[#070A10] text-white flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-sm rounded-3xl bg-[#111A28] border border-[#24364A] p-7 text-center space-y-5 shadow-2xl">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-400">
            <Shield className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-xl font-bold text-white leading-snug">
              {sessionReplacedNotice}
            </h1>
            <p className="text-xs text-[#91A1B5] leading-relaxed">
              For your security, only one device can be signed into your RIVO ID at a time. Any active voice room or live match on this device has been closed.
            </p>
          </div>
          <button
            type="button"
            onClick={clearSessionReplacedNotice}
            className="w-full min-h-[48px] rounded-xl rivo-electric-gradient hover:brightness-110 text-white text-sm font-bold cursor-pointer transition-all"
          >
            Sign in again
          </button>
        </div>
      </div>
    );
  }

  // Require real verified Firebase session & completed RIVO profile before entering platform
  if (!firebaseUser || !firebaseUser.emailVerified || needsProfileSetup || !rivoUser) {
    return (
      <ScreenErrorBoundary screenName="Sign In">
        <Suspense fallback={<ScreenFallback />}>
          <AuthFlow />
        </Suspense>
      </ScreenErrorBoundary>
    );
  }

  // Hidden admin-only diagnostics route (/#/diag or /diag)
  if (showDiagnostics) {
    return (
      <ScreenErrorBoundary screenName="Diagnostics">
        <DiagnosticsPage
          onExit={() => {
            setShowDiagnostics(false);
            replaceUrlCleanly('/');
          }}
        />
      </ScreenErrorBoundary>
    );
  }

  // Dedicated RBAC Admin Dashboard view (separate from regular consumer shell)
  if (showAdmin && adminRole) {
    return (
      <ScreenErrorBoundary screenName="Admin Console">
        <Suspense fallback={<ScreenFallback />}>
          <AdminDashboard
            adminRole={adminRole}
            onExitAdmin={() => setShowAdmin(false)}
          />
        </Suspense>
      </ScreenErrorBoundary>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#070A10] text-white flex flex-col lg:flex-row overflow-x-hidden">
      {/* Desktop Left Rail */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0B101A]/95 border-r border-[#24364A] z-30">
        <div className="p-6 border-b border-[#24364A]/80">
          <RivoLogo size="md" showWordmark />
        </div>

        <nav className="flex-1 p-4 space-y-1.5 overflow-y-auto" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = !hubMode && activeTab === item.id;
            const showUnread = item.id === 'CHATS' && unreadChatsCount > 0;
            const showDiscoverDot =
              item.id === 'DISCOVER' &&
              !discoverDotDismissed &&
              (incomingTagRequests.length > 0 || liveAlerts.length > 0);
            const showMeDot = item.id === 'PROFILE' && meHasUnreadDot;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectBottomTab(item.id)}
                className={`w-full flex items-center justify-between px-4 py-2.5 rounded-2xl text-sm transition-all cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-[#FF6BAA] to-[#9B6BFF] text-white font-bold shadow-[0_6px_18px_rgba(255,107,170,0.28)]'
                    : 'text-[#91A1B5] font-medium hover:text-white hover:bg-[#111A28]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-5 h-5 shrink-0" strokeWidth={active ? 2.25 : 1.85} />
                  <span>{item.label}</span>
                </span>
                {showUnread ? (
                  <span className="min-w-[20px] h-5 px-1.5 text-[10px] font-mono-num font-bold rounded-full bg-rose-500 text-white flex items-center justify-center">
                    {unreadChatsCount > 99 ? '99+' : unreadChatsCount}
                  </span>
                ) : showDiscoverDot || showMeDot ? (
                  <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                ) : null}
              </button>
            );
          })}

          <div className="pt-4 mt-4 border-t border-[#24364A]/70 space-y-1.5">
            <button
              type="button"
              onClick={handleOpenGamesLobby}
              className={`w-full flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                hubMode === 'GAMES'
                  ? 'bg-[#111A28] text-white border border-[#087FFF]/50'
                  : 'text-[#91A1B5] hover:text-white hover:bg-[#111A28]'
              }`}
            >
              <Gamepad2 className="w-4 h-4 text-[#38B6FF]" />
              Games
            </button>

            <button
              type="button"
              onClick={() => setHubMode('WALLET')}
              className={`w-full flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                hubMode === 'WALLET' || hubMode === 'VIP' || hubMode === 'GIFTS'
                  ? 'bg-[#111A28] text-white border border-[#087FFF]/50'
                  : 'text-[#91A1B5] hover:text-white hover:bg-[#111A28]'
              }`}
            >
              <Wallet className="w-4 h-4 text-[#38B6FF]" />
              Wallet & VIP
            </button>

            <button
              type="button"
              onClick={() => setHubMode('RANKINGS')}
              className={`w-full flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                hubMode === 'RANKINGS'
                  ? 'bg-[#111A28] text-white border border-[#087FFF]/50'
                  : 'text-[#91A1B5] hover:text-white hover:bg-[#111A28]'
              }`}
            >
              <Trophy className="w-4 h-4 text-[#C7D0DA]" />
              Rankings
            </button>

            <button
              type="button"
              onClick={() => setDailyTasksSheetOpen(true)}
              className={`w-full flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                dailyTasksSheetOpen || hubMode === 'TASKS'
                  ? 'bg-[#111A28] text-white border border-[#087FFF]/50'
                  : 'text-[#91A1B5] hover:text-white hover:bg-[#111A28]'
              }`}
            >
              <ClipboardCheck className="w-4 h-4 text-[#C7D0DA]" />
              Tasks
            </button>

            <button
              type="button"
              onClick={() => setHubMode('ONLINE_FRIENDS')}
              className={`w-full flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                hubMode === 'ONLINE_FRIENDS'
                  ? 'bg-[#111A28] text-white border border-[#087FFF]/50'
                  : 'text-[#91A1B5] hover:text-white hover:bg-[#111A28]'
              }`}
            >
              <Users className="w-4 h-4 text-[#C7D0DA]" />
              Online Friend
            </button>

            <button
              type="button"
              onClick={() => setNotificationsOpen(true)}
              className="w-full flex items-center justify-between px-4 py-2.5 rounded-xl text-sm font-medium text-[#91A1B5] hover:text-white hover:bg-[#111A28] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Bell className="w-4 h-4 text-[#91A1B5]" />
                Notifications
              </span>
              {liveAlerts.length > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] font-mono rounded-md bg-[#087FFF] text-white">
                  {liveAlerts.length}
                </span>
              )}
            </button>

            {adminRole && (
              <button
                type="button"
                onClick={() => setShowAdmin(true)}
                className="w-full flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-sm font-semibold text-[#38B6FF] bg-[#087FFF]/10 border border-[#087FFF]/35 hover:bg-[#087FFF]/20 transition-colors cursor-pointer"
              >
                <Shield className="w-4 h-4" />
                Admin Console
              </button>
            )}
          </div>
        </nav>

        <div className="p-4 border-t border-[#24364A]/80">
          <button
            type="button"
            onClick={() => handleSelectBottomTab('PROFILE')}
            className="w-full flex items-center gap-3 p-2.5 rounded-xl bg-[#111A28] border border-[#24364A] hover:border-[#38B6FF]/50 transition-colors text-left cursor-pointer"
          >
            <RivoAvatar
              name={rivoUser.username}
              src={rivoUser.avatarUrl}
              frameId={getSafeFrameId(rivoUser)}
              size="sm"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-white truncate">{rivoUser.username}</p>
              <p className="text-[11px] font-mono text-[#91A1B5] truncate">
                {rivoUser.rivoId}
                {getEffectiveVipLevel(rivoUser) > 0 ? ` · VIP ${getEffectiveVipLevel(rivoUser)}` : ''}
              </p>
            </div>
          </button>
        </div>
      </aside>

      {/* Main Content Area — bottom padding = floating bar (68px) + bottom margin (16px) + 24px clearance = 108px */}
      <main className="flex-1 lg:pl-64 pt-[env(safe-area-inset-top)] pb-[calc(env(safe-area-inset-bottom)+108px)] lg:pb-8 min-h-[100dvh] w-full min-w-0">
        {appMaintenance?.maintenanceMode && (
          <div className="bg-amber-500/15 border-b border-amber-400/35 px-4 py-2 text-center text-xs text-amber-100 flex items-center justify-center gap-2 flex-wrap">
            <Shield className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span>
              {appMaintenance.maintenanceMessage ||
                'RIVO is currently undergoing scheduled maintenance. Some actions are temporarily paused.'}
            </span>
            {adminRole && (
              <span className="px-2 py-0.5 rounded bg-amber-400/20 text-amber-200 font-semibold">
                Admin Bypass Active
              </span>
            )}
          </div>
        )}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6">
          <Suspense fallback={<ScreenFallback />}>
          {hubMode === 'VIP' ? (
            <ScreenErrorBoundary screenName="VIP Center">
              <VipCenterScreen onBack={() => setHubMode(null)} />
            </ScreenErrorBoundary>
          ) : hubMode === 'RANKINGS' ? (
            <ScreenErrorBoundary screenName="Rankings">
              <RankingScreen
                initialCategory={rankingInitialCategory}
                onClearInitialCategory={() => setRankingInitialCategory(null)}
                onBack={() => setHubMode(null)}
                onOpenPublicProfile={handleOpenUserProfile}
                onJoinRoom={handleOpenRoom}
                onOpenFamily={handleOpenFamily}
                onGetGifts={() => setHubMode('GIFTS')}
              />
            </ScreenErrorBoundary>
          ) : hubMode === 'WALLET' || hubMode === 'GIFTS' ? (
            <ScreenErrorBoundary screenName="Wallet & Payments">
              <WalletAndPayments
                initialMode={hubMode}
                onBack={() => setHubMode(null)}
              />
            </ScreenErrorBoundary>
          ) : hubMode === 'TASKS' ? (
            <ScreenErrorBoundary screenName="Daily Tasks">
              <TasksScreen
                onBack={() => setHubMode(null)}
                onNavigateAction={handleTaskAction}
                onOpenVipCenter={() => setHubMode('VIP')}
              />
            </ScreenErrorBoundary>
          ) : hubMode === 'ONLINE_FRIENDS' ? (
            <ScreenErrorBoundary screenName="Online Friends">
              <OnlineFriendsScreen
                onBack={() => setHubMode(null)}
                onOpenUserProfile={handleOpenUserProfile}
                onStartChat={handleStartDirectChat}
                onOpenRoom={handleOpenRoom}
                onLaunchGame={handleLaunchGame}
                onOpenDiscoverFamilies={() => handleOpenFamily()}
              />
            </ScreenErrorBoundary>
          ) : hubMode === 'GAMES' ? (
            <ScreenErrorBoundary screenName="Game Center">
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => {
                    setInitialGame(null);
                    setHubMode(null);
                  }}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#111A28] hover:bg-[#162336] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white inline-flex items-center gap-2 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4 text-[#38B6FF]" />
                  <span>Back to Home</span>
                </button>
                <GamesCentre
                  initialGame={initialGame}
                  onClearInitialGame={() => setInitialGame(null)}
                  onOpenUserProfile={handleOpenUserProfile}
                />
              </div>
            </ScreenErrorBoundary>
          ) : activeTab === 'HOME' ? (
            <ScreenErrorBoundary screenName="Home">
              <HomeScreen
                onOpenRoom={handleOpenRoom}
                onNavigateTab={handleNavigateTab}
                onLaunchGame={handleLaunchGame}
                onOpenGamesLobby={handleOpenGamesLobby}
                onOpenWallet={() => setHubMode('WALLET')}
                onOpenRankings={() => setHubMode('RANKINGS')}
                onOpenTasks={() => setDailyTasksSheetOpen(true)}
                onOpenOnlineFriends={() => setHubMode('ONLINE_FRIENDS')}
                onStartChat={handleStartDirectChat}
                onOpenNotifications={() => setNotificationsOpen(true)}
                onOpenAdmin={() => setShowAdmin(true)}
                onOpenUserProfile={handleOpenUserProfile}
              />
            </ScreenErrorBoundary>
          ) : activeTab === 'ROOMS' ? (
            <ScreenErrorBoundary screenName="Voice Rooms">
              <VoiceRoomSystem
                initialRoomId={initialRoomId}
                onClearInitialRoom={() => setInitialRoomId(null)}
                onTriggerGiftVisual={enqueueGiftVisual}
                onOpenWallet={() => setHubMode('WALLET')}
                onOpenGames={handleOpenGamesLobby}
                onOpenUserProfile={handleOpenUserProfile}
              />
            </ScreenErrorBoundary>
          ) : activeTab === 'CHATS' ? (
            <ScreenErrorBoundary screenName="Chats">
              <ChatsScreen
                pendingChatPeer={pendingChatPeer}
                onClearPendingChatPeer={() => setPendingChatPeer(null)}
                onOpenUserProfile={handleOpenUserProfile}
                onUnreadCountChange={setUnreadChatsCount}
                onOpenWallet={() => setHubMode('WALLET')}
                onTriggerGiftVisual={enqueueGiftVisual}
                onActivePrivateChatChange={setActivePrivateChatPeerUid}
                onJoinRoomInvite={handleJoinRoomInvite}
              />
            </ScreenErrorBoundary>
          ) : activeTab === 'DISCOVER' ? (
            <ScreenErrorBoundary screenName="Discover">
              <DiscoverSocial
                initialSubTab={discoverInitialTab}
                onClearInitialSubTab={() => setDiscoverInitialTab(null)}
                initialFamilyId={initialFamilyId}
                onClearInitialFamilyId={() => setInitialFamilyId(null)}
                onOpenUserProfile={handleOpenUserProfile}
                onOpenCoupleProfile={handleOpenCoupleProfile}
                onOpenCoupleHome={handleOpenCoupleHome}
                onEnterWeddingRoom={handleEnterWeddingRoom}
                onOpenWallet={() => setHubMode('WALLET')}
                onOpenRankings={handleOpenFamilyRankings}
                onOpenGames={handleOpenGamesLobby}
                onJoinRoom={handleOpenRoom}
                onCeremonyStarted={(banner) => setActiveCeremony(banner)}
              />
            </ScreenErrorBoundary>
          ) : (
            <ScreenErrorBoundary screenName="Me">
              <ProfileAndSettings
                showBackButton={meOpenedFromElsewhere}
                onOpenWallet={() => setHubMode('WALLET')}
                onOpenVip={() => setHubMode('VIP')}
                onOpenShop={() => setHubMode('GIFTS')}
                onOpenPlayShow={handleOpenGamesLobby}
                onOpenRankings={() => setHubMode('RANKINGS')}
                onOpenOnlineFriends={() => setHubMode('ONLINE_FRIENDS')}
                onOpenAdmin={() => setShowAdmin(true)}
                onOpenPublicProfile={handleOpenUserProfile}
                onOpenCoupleHome={handleOpenCoupleHome}
                onOpenMarriageHall={handleOpenMarriageHall}
                onOpenRoom={handleOpenRoom}
                onOpenFamily={handleOpenFamily}
                onBackToHome={() => {
                  setMeOpenedFromElsewhere(false);
                  handleSelectBottomTab(meReturnTab);
                }}
                onTriggerGiftVisual={enqueueGiftVisual}
              />
            </ScreenErrorBoundary>
          )}
          </Suspense>
        </div>
      </main>

      {/* Mobile Floating Rounded 5-Tab Bottom Navigation Bar: Home | Rooms | Chats | Discover | Me */}
      <nav
        aria-label="Bottom Navigation"
        className="lg:hidden fixed left-3 right-3 sm:left-4 sm:right-4 bottom-[calc(env(safe-area-inset-bottom)+14px)] z-40 pointer-events-none"
      >
        <div className="pointer-events-auto max-w-[430px] mx-auto rounded-[28px] bg-[#131D2E]/95 backdrop-blur-xl border border-[#24364A] shadow-[0_14px_34px_rgba(0,0,0,0.55)] p-1.5">
          <div className="grid grid-cols-5 h-[56px] items-center">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = !hubMode && activeTab === item.id;
              const showChatBadge = item.id === 'CHATS' && unreadChatsCount > 0;
              const showDiscoverDot =
                item.id === 'DISCOVER' &&
                !discoverDotDismissed &&
                (incomingTagRequests.length > 0 || liveAlerts.length > 0);
              const showMeDot = item.id === 'PROFILE' && meHasUnreadDot;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => handleSelectBottomTab(item.id)}
                  className="relative flex flex-col items-center justify-center h-[56px] rounded-[22px] bg-transparent border-0 focus:outline-none cursor-pointer select-none"
                >
                  {active && (
                    <motion.span
                      layoutId="rivo-floating-tab-pill"
                      transition={{
                        type: 'spring',
                        stiffness: 480,
                        damping: 32,
                        mass: 0.72,
                      }}
                      className="absolute inset-0 rounded-[22px] bg-gradient-to-r from-[#FF6BAA] to-[#9B6BFF] shadow-[0_6px_18px_rgba(255,107,170,0.34)]"
                    />
                  )}
                  <motion.div
                    animate={active ? { scale: 1 } : { scale: 0.96 }}
                    transition={{ type: 'spring', stiffness: 500, damping: 28 }}
                    className="relative z-10 flex flex-col items-center justify-center gap-1"
                  >
                    <div className="relative flex items-center justify-center w-6 h-6">
                      <Icon
                        className={`w-[20px] h-[20px] transition-colors ${
                          active ? 'text-white' : 'text-[#91A1B5]'
                        }`}
                        strokeWidth={active ? 2.25 : 1.85}
                      />
                      {showChatBadge && (
                        <span className="absolute -top-1.5 -right-2.5 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-500 text-white text-[10px] leading-none font-bold font-mono-num flex items-center justify-center ring-2 ring-[#131D2E] shadow">
                          {unreadChatsCount > 99 ? '99+' : unreadChatsCount}
                        </span>
                      )}
                      {(showDiscoverDot || showMeDot) && (
                        <span
                          aria-label="Unread update"
                          className="absolute -top-0.5 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-[#131D2E]"
                        />
                      )}
                    </div>
                    <span
                      className={`text-[11px] sm:text-[12px] leading-none tracking-[0.01em] transition-colors ${
                        active ? 'font-bold text-white' : 'font-medium text-[#91A1B5]'
                      }`}
                    >
                      {item.label}
                    </span>
                  </motion.div>
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      {/* Non-blocking Real-Time System Alert Toast */}
      {toastAlert && (
        <div className="fixed top-4 right-4 z-50 max-w-sm bg-[#111A28]/95 backdrop-blur-xl border border-[#087FFF]/50 rounded-2xl p-4 shadow-2xl">
          <div className="flex items-start gap-3">
            <Bell className="w-4 h-4 text-[#38B6FF] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-white">{toastAlert.title}</p>
              <p className="text-xs text-[#91A1B5] mt-0.5">{toastAlert.body}</p>
            </div>
          </div>
        </div>
      )}

      {/* Floating Mini Voice Player whenever connected to a room & browsing elsewhere or minimized */}
      <MiniVoicePlayer
        visible={Boolean(
          activeRoom &&
            (isMinimized ||
              activeTab !== 'ROOMS' ||
              Boolean(hubMode) ||
              showAdmin ||
              Boolean(activeCoupleView) ||
              Boolean(activeWeddingId) ||
              profileStack.length > 0)
        )}
        onReturnToRoom={() => {
          setHubMode(null);
          setShowAdmin(false);
          setProfileStack([]);
          setActiveCoupleView(null);
          setActiveWeddingId(null);
          restoreRoom();
          setActiveTab('ROOMS');
        }}
      />

      {/* Single-Room-At-A-Time Confirmation Modal */}
      {pendingRoomSwitch && (
        <div
          className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={cancelRoomSwitch}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-2xl bg-[#1A0722] border border-[#D4A143]/45 p-5 space-y-4 shadow-2xl"
          >
            <div className="space-y-1.5 text-center">
              <h3 className="font-display text-base font-bold text-[#FFF9F0]">
                Switch voice room?
              </h3>
              <p className="text-xs text-[#DEC6A9] leading-relaxed">
                You are currently in <strong className="text-white">{pendingRoomSwitch.currentRoomTitle}</strong>. Leave it to join this room?
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={cancelRoomSwitch}
                className="min-h-[42px] rounded-xl bg-white/10 border border-white/15 text-xs font-semibold text-white/90 hover:bg-white/15 cursor-pointer"
              >
                Stay
              </button>
              <button
                type="button"
                onClick={() => void confirmRoomSwitch()}
                className="min-h-[42px] rounded-xl bg-gradient-to-r from-[#FCE3A1] to-[#D9A441] text-[#1A0620] text-xs font-bold cursor-pointer"
              >
                Leave &amp; Join
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Horizontal Top Gift Notification Banners (hidden while full-screen 3D animation plays) */}
      <TopGiftNotificationBannerStack
        banners={giftVisualQueue.length > 0 ? [] : giftBanners}
        currentRoomId={activeRoom?.id || null}
        onJoinRoom={handleOpenRoom}
        onDismiss={handleDismissGiftBanner}
      />

      {/* Global Full-Screen 3D Gift Animation Stage (strictly text-free, zero overlays) */}
      <GiftAnimationOverlay
        queue={giftVisualQueue}
        onCompleteItem={handleCompleteGiftVisualItem}
        onSkipCurrent={handleSkipCurrentGiftVisual}
        onSkipAll={handleSkipAllGiftVisuals}
      />

      {/* Slim Gold-Bordered Server-Wide Big-Gift Banner (held cleanly until full-screen 3D animation completes) */}
      <TopServerGiftBanner
        banner={giftVisualQueue.length > 0 ? null : serverGiftBannerQueue[0] || null}
        currentRoomId={activeRoom?.id || null}
        currentUid={rivoUser?.uid || null}
        onJoinRoom={handleOpenRoom}
        onViewProfile={handleOpenUserProfile}
        onDismiss={handleDismissServerBanner}
      />

      {/* Server-Wide Couple & Wedding Ceremony Announcement Banner */}
      <ServerCoupleBanner
        banner={coupleBannerQueue[0] || null}
        onDismiss={() => setCoupleBannerQueue((prev) => prev.slice(1))}
        onOpenCoupleHome={(marriageId) => {
          setCoupleBannerQueue((prev) => prev.slice(1));
          handleOpenCoupleProfile(marriageId);
        }}
      />

      {/* Full-Screen Wedding Ceremony Cinematic Overlay */}
      <CeremonyCinematicOverlay
        ceremony={activeCeremony}
        onClose={() => setActiveCeremony(null)}
      />

      {/* Global Full-Screen Incoming Marriage Proposal Overlay */}
      {incomingProposalPopup && rivoUser && (
        <ProposalOverlayModal
          proposal={incomingProposalPopup.proposal}
          ring={incomingProposalPopup.ring}
          currentUid={rivoUser.uid}
          onRespond={async (decision) => {
            await apiRequest(
              `/api/marriage/proposals/${encodeURIComponent(incomingProposalPopup.proposal.proposalId)}/respond`,
              {
                method: 'POST',
                body: { decision },
              }
            );
            debouncedRefreshAccount();
          }}
          onClose={() => setIncomingProposalPopup(null)}
          onAcceptedOpenCoupleHome={() => {
            setIncomingProposalPopup(null);
            handleOpenCoupleHome();
          }}
        />
      )}

      {/* Incoming Relationship Tag Gift Request Modal (Accept / Reject) */}
      {incomingTagRequests.length > 0 && rivoUser && (
        <RelationshipTagRequestModal
          request={incomingTagRequests[0]}
          onRespond={async (decision) => {
            const current = incomingTagRequests[0];
            if (!current) return;
            await apiRequest(
              `/api/relationship-tags/requests/${encodeURIComponent(current.id)}/respond`,
              {
                method: 'POST',
                body: { decision },
              }
            );
            setIncomingTagRequests((prev) => prev.filter((r) => r.id !== current.id));
            debouncedRefreshAccount();
          }}
          onDismiss={() => setIncomingTagRequests((prev) => prev.slice(1))}
        />
      )}

      {/* Recipient Random Gift Return Reward Delivery Card */}
      <GiftReturnRewardOverlay
        delivered={deliveredReturnReward}
        onDismiss={handleDismissReturnReward}
      />

      {/* Notifications Drawer */}
      <NotificationsDrawer
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        liveAlerts={liveAlerts}
        onClearLiveAlerts={() => setLiveAlerts([])}
      />

      {/* Incoming Live Room Invite In-App Notification Banner with Join Button */}
      {incomingRoomInvite && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[95] w-[calc(100%-1.5rem)] max-w-md rounded-2xl bg-[#180A26]/95 backdrop-blur-xl border border-[#FF6BAA]/55 shadow-[0_14px_38px_rgba(155,107,255,0.35)] p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FF6BAA] to-[#9B6BFF] text-white flex items-center justify-center shrink-0">
              <Mic className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">
                {incomingRoomInvite.inviterName} invited you to {incomingRoomInvite.roomTitle}
              </p>
              <p className="text-[11px] text-[#E4C7A6] truncate">
                Code: {incomingRoomInvite.roomCode}
                {incomingRoomInvite.isLocked ? ' · No PIN needed once' : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={joiningRoomInvite}
              onClick={() => {
                void handleJoinRoomInvite({
                  roomId: incomingRoomInvite.roomId,
                  inviteToken: incomingRoomInvite.inviteToken,
                }).catch(() => {});
              }}
              className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#FF6BAA] to-[#9B6BFF] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {joiningRoomInvite ? 'Joining...' : 'Join'}
            </button>
            <button
              type="button"
              onClick={() => setIncomingRoomInvite(null)}
              aria-label="Dismiss invite"
              className="px-2 py-1.5 rounded-xl bg-white/10 text-xs text-white/80 hover:text-white cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Offline Connectivity Banner with Retry */}
      <OfflineIndicator onRetry={() => void refreshAccount()} />

      {/* Automatic Charm Level-Up Celebration Overlay (single & multi-level jump) */}
      <LevelUpOverlay
        event={levelUpQueue[0] || null}
        onDismiss={() => setLevelUpQueue((prev) => prev.slice(1))}
      />

      {/* Shared BFF Bond Level-Up Celebration Overlay (Lv.2..Lv.10) */}
      <BffLevelUpOverlay
        event={bffLevelUpQueue[0] || null}
        onDismiss={() => setBffLevelUpQueue((prev) => prev.slice(1))}
      />

      {/* Collectible Badge Tier / Event Badge Lighting Celebration */}
      <BadgeLitCelebrationModal
        event={badgeLitQueue[0] || null}
        onClose={() => {
          const current = badgeLitQueue[0];
          setBadgeLitQueue((prev) => prev.slice(1));
          if (current?.id) {
            void apiRequest('/api/badges/ack-celebrations', {
              method: 'POST',
              body: { eventIds: [current.id] },
            }).catch(() => {});
          }
        }}
        onViewGallery={() => {
          setHubMode(null);
          setShowAdmin(false);
          setProfileStack([]);
          setActiveCoupleView(null);
          setActiveWeddingId(null);
          setActiveTab('PROFILE');
          window.setTimeout(() => {
            window.dispatchEvent(new CustomEvent('rivo:open-badge-gallery'));
          }, 60);
        }}
      />

      {/* Couple Home / Couple Profile Overlay */}
      {activeCoupleView && (
        <ScreenErrorBoundary screenName="Couple Home">
          <Suspense fallback={<ScreenFallback />}>
            <CoupleHomeScreen
              mode={activeCoupleView.mode}
              marriageId={activeCoupleView.marriageId}
              onClose={() => setActiveCoupleView(null)}
              onOpenUserProfile={handleOpenUserProfile}
              onEnterWeddingRoom={handleEnterWeddingRoom}
              onOpenMarriageHall={handleOpenMarriageHall}
              onOpenWallet={() => {
                setActiveCoupleView(null);
                setHubMode('WALLET');
              }}
            />
          </Suspense>
        </ScreenErrorBoundary>
      )}

      {/* Active Wedding Room Overlay */}
      {activeWeddingId && (
        <ScreenErrorBoundary screenName="Wedding Room">
          <Suspense fallback={<ScreenFallback />}>
            <WeddingRoomScreen
              weddingId={activeWeddingId}
              onClose={() => setActiveWeddingId(null)}
              onOpenUserProfile={handleOpenUserProfile}
              onOpenCoupleProfile={(mId) => {
                setActiveWeddingId(null);
                handleOpenCoupleProfile(mId);
              }}
              onOpenWallet={() => {
                setActiveWeddingId(null);
                setHubMode('WALLET');
              }}
              onTriggerGiftVisual={enqueueGiftVisual}
              onCeremonyStarted={(banner) => setActiveCeremony(banner)}
            />
          </Suspense>
        </ScreenErrorBoundary>
      )}

      {/* Public User Profile Overlay (accessible from any avatar/username tap in RIVO) */}
      {profileStack.length > 0 && (
        <ScreenErrorBoundary screenName="User Profile">
          <Suspense fallback={<ScreenFallback />}>
            <PublicUserProfileScreen
              targetUid={profileStack[profileStack.length - 1]}
              onClose={handleCloseUserProfile}
              onOpenUserProfile={handleOpenUserProfile}
              onStartChat={handleStartDirectChat}
              onOpenWallet={() => {
                setProfileStack([]);
                setHubMode('WALLET');
              }}
              onTriggerGiftVisual={enqueueGiftVisual}
              onOpenCoupleProfile={handleOpenCoupleProfile}
              onOpenMarriageHall={handleOpenMarriageHall}
              onOpenRoom={(roomId) => {
                setProfileStack([]);
                handleOpenRoom(roomId);
              }}
              onOpenFamily={handleOpenFamily}
              onOpenVipCenter={() => {
                setProfileStack([]);
                setHubMode('VIP');
              }}
            />
          </Suspense>
        </ScreenErrorBoundary>
      )}
      {/* Daily Login 7-Day Streak Popup (once per IST day on first open) */}
      <DailyLoginPopup
        open={dailyLoginOpen}
        status={dailyLoginStatus}
        onClose={() => setDailyLoginOpen(false)}
        onClaimed={(nextStatus) => {
          setDailyLoginStatus(nextStatus);
          debouncedRefreshAccount();
        }}
      />

      {/* Daily Tasks Bottom Sheet (4 Progress Chests incl. VIP-only + 5 IST Daily Tasks) */}
      <DailyTasksSheet
        open={dailyTasksSheetOpen}
        onClose={() => setDailyTasksSheetOpen(false)}
        onNavigateAction={(action) => {
          setDailyTasksSheetOpen(false);
          handleTaskAction(action);
        }}
        onOpenVipCenter={() => {
          setDailyTasksSheetOpen(false);
          setHubMode('VIP');
        }}
      />

      {/* Flying Gold Coins Overlay (transform/opacity only, skippable, 1 at a time) */}
      <CoinFlyOverlay />
    </div>
  );
}

export default function App() {
  if (!FIREBASE_RUNTIME_STATUS.ok) {
    return (
      <ErrorBoundary>
        <MissingConfigScreen />
        <SWUpdatePrompt />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <VoiceSessionProvider>
            <RivoAppShell />
            <SWUpdatePrompt />
          </VoiceSessionProvider>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
