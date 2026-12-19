import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Bell,
  Calendar,
  CheckCircle2,
  Crown,
  Database,
  Download,
  Eye,
  FileText,
  Flag,
  Gamepad2,
  Gift,
  Heart,
  LayoutDashboard,
  LifeBuoy,
  Mic,
  Pencil,
  QrCode,
  Receipt,
  Save,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  Trash2,
  Trophy,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { getCumulativeRoomPointsForLevel } from '../config/levelConfig';
import {
  DEFAULT_CENTRAL_GAME_RULES,
  PLAY_TOGETHER_GAMES,
} from '../config/gamesConfig';
import { RivoLogo } from './RivoBrand';
import { CoinIcon } from './CoinIcon';
import { RivoRoomLevelBadge, RivoVipBadge } from './RivoBadges';
import {
  ProtectedSupportImage,
  SUPPORT_CATEGORY_META,
  SUPPORT_STATUS_META,
} from './HelpSupportSheet';
import { AdminGiftManagement } from './AdminGiftManagement';
import { AdminCommunityGiftReview } from './AdminCommunityGiftReview';
import { AdminBatchManagement } from './AdminBatchManagement';
import { AdminGrantEventBadge } from './AdminGrantEventBadge';
import { GamesAdminSuite } from './admin/GamesAdminSuite';
import type {
  AdminAuditLog,
  AdminRole,
  CoinLedgerEntry,
  GamePerTitleRuleConfig,
  MarriageConfig,
  ModerationReport,
  PaymentMethod,
  PaymentRequest,
  RankingEntry,
  RivoEvent,
  RoomLevelThresholdConfig,
  SupportTicketRecord,
  SupportTicketStatus,
  UnifiedOrderStatus,
  UnifiedPaymentOrder,
  VipTierConfig,
  VoiceRoom,
} from '../types/rivo';

type AdminModule =
  | 'OVERVIEW'
  | 'USERS'
  | 'PAYMENTS'
  | 'QR'
  | 'COINS'
  | 'GIFTS'
  | 'GIFT_REVIEW'
  | 'VIP'
  | 'RANKINGS'
  | 'ROOMS'
  | 'GAMES'
  | 'EVENTS'
  | 'REPORTS'
  | 'NOTIFICATIONS'
  | 'ROLES'
  | 'AUDIT'
  | 'MARRIAGE'
  | 'SUPPORT'
  | 'BATCHES'
  | 'GRANT_BADGE'
  | 'FAMILIES'
  | 'SETTINGS'
  | 'SYSTEM';

export function AdminDashboard({
  adminRole,
  onExitAdmin,
}: {
  adminRole: AdminRole;
  onExitAdmin: () => void;
}) {
  const [module, setModule] = useState<AdminModule>('OVERVIEW');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Module datasets
  const [overview, setOverview] = useState<any>(null);
  const [onlineUsersMonitor, setOnlineUsersMonitor] = useState<{
    onlineUsers: any[];
    counts: { totalLive: number; inVoiceRoom: number; inGame: number; webSocketActive: number };
  } | null>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [userCounts, setUserCounts] = useState<{
    total: number;
    active: number;
    suspended: number;
    banned: number;
  } | null>(null);
  const [userListSearch, setUserListSearch] = useState('');
  const [userListStatusFilter, setUserListStatusFilter] = useState<'ALL' | 'ACTIVE' | 'SUSPENDED' | 'BANNED'>('ALL');
  const [userListRoleFilter, setUserListRoleFilter] = useState<'ALL' | 'ADMINS' | 'USERS'>('ALL');
  const [userLookupQuery, setUserLookupQuery] = useState('');
  const [userLookupResult, setUserLookupResult] = useState<{
    user: any;
    wallet: any;
    orders: UnifiedPaymentOrder[];
    ledger: CoinLedgerEntry[];
    stats?: {
      followersCount: number;
      followingCount: number;
      bffBondsCount: number;
      roomsOwnedCount: number;
      isLiveOnline: boolean;
    };
  } | null>(null);
  const [userLookupBusy, setUserLookupBusy] = useState(false);
  const [editingUserProfile, setEditingUserProfile] = useState<{
    uid: string;
    username: string;
    bio: string;
    gender: string;
    countryName: string;
  } | null>(null);
  const [savingUserProfile, setSavingUserProfile] = useState(false);

  const [unifiedOrders, setUnifiedOrders] = useState<UnifiedPaymentOrder[]>([]);
  const [orderStatusFilter, setOrderStatusFilter] = useState<'ALL' | UnifiedOrderStatus>(
    'PENDING_VERIFICATION'
  );
  const [orderSearch, setOrderSearch] = useState('');
  const [orderActionBusyId, setOrderActionBusyId] = useState<string | null>(null);
  const [rejectModalOrder, setRejectModalOrder] = useState<UnifiedPaymentOrder | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [previewScreenshotUrl, setPreviewScreenshotUrl] = useState<string | null>(null);

  const [payments, setPayments] = useState<PaymentRequest[]>([]);
  const [utrSearch, setUtrSearch] = useState('');
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [editingPmId, setEditingPmId] = useState<string | null>(null);
  const [editPmDraft, setEditPmDraft] = useState<{
    name: string;
    upiId: string;
    payeeName: string;
    qrNote: string;
  }>({ name: '', upiId: '', payeeName: '', qrNote: '' });

  const [vipTiers, setVipTiers] = useState<VipTierConfig[]>([]);
  const [vipPayments, setVipPayments] = useState<any[]>([]);
  const [vipPaymentSearch, setVipPaymentSearch] = useState('');
  const [vipTierPointDrafts, setVipTierPointDrafts] = useState<Record<number, string>>({});
  const [vipActionBusyId, setVipActionBusyId] = useState<string | null>(null);

  const [rankings, setRankings] = useState<RankingEntry[]>([]);
  const [rankingCategory, setRankingCategory] = useState<
    'CHARM' | 'VIP' | 'ROOM' | 'BFF' | 'FAMILY' | 'GIFT_CONTRIBUTION' | 'USER_LEVEL'
  >('CHARM');
  const [rankingPeriod, setRankingPeriod] = useState<'ALL_TIME' | 'MONTH' | 'WEEK' | 'TODAY'>('ALL_TIME');
  const [charmAdjustUid, setCharmAdjustUid] = useState('');
  const [charmAdjustMode, setCharmAdjustMode] = useState<'ADD' | 'DEDUCT'>('ADD');
  const [charmAdjustAmount, setCharmAdjustAmount] = useState('1000');
  const [charmAdjustReason, setCharmAdjustReason] = useState('');
  const [charmAdjustBusy, setCharmAdjustBusy] = useState(false);
  const [recomputingRankings, setRecomputingRankings] = useState(false);

  const [rooms, setRooms] = useState<VoiceRoom[]>([]);
  const [roomLevelConfig, setRoomLevelConfig] = useState<RoomLevelThresholdConfig[]>([]);
  const [levelExpDrafts, setLevelExpDrafts] = useState<Record<number, string>>({});
  const [gamesData, setGamesData] = useState<{
    sessions: any[];
    matchHistory: any[];
    liveGameRooms: any[];
    gameConfig?: {
      platformRewardPoolBalance: number;
      entryModes: {
        id?: string;
        label: string;
        entryFeeCoins: number;
        winningPrizeCoins: number;
        enabled: boolean;
      }[];
      voiceChatGlobalEnabled?: boolean;
      gameRules?: Record<string, GamePerTitleRuleConfig>;
    };
  }>({
    sessions: [],
    matchHistory: [],
    liveGameRooms: [],
  });
  const [poolFundAmount, setPoolFundAmount] = useState(50000);
  const [savingGameCfg, setSavingGameCfg] = useState(false);
  const [gameRoomCancelBusyId, setGameRoomCancelBusyId] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone?: 'danger' | 'primary';
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [events, setEvents] = useState<RivoEvent[]>([]);
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);

  // Forms
  const [coinTargetUid, setCoinTargetUid] = useState('');
  const [coinMode, setCoinMode] = useState<'DEDUCT' | 'ADD'>('DEDUCT');
  const [coinAmount, setCoinAmount] = useState(500);
  const [coinReason, setCoinReason] = useState('');
  const [coinLedgerEntries, setCoinLedgerEntries] = useState<any[]>([]);
  const [coinLedgerQuery, setCoinLedgerQuery] = useState('');
  const [coinLedgerType, setCoinLedgerType] = useState('ALL');
  const [adjustModalTarget, setAdjustModalTarget] = useState<{
    uid: string;
    username: string;
    rivoId: string;
    currentBalance: number;
  } | null>(null);
  const [adjustModalMode, setAdjustModalMode] = useState<'DEDUCT' | 'ADD'>('DEDUCT');
  const [adjustModalAmount, setAdjustModalAmount] = useState('');
  const [adjustModalReason, setAdjustModalReason] = useState('');
  const [adjustConfirmStep, setAdjustConfirmStep] = useState(false);
  const [adjustBusy, setAdjustBusy] = useState(false);
  const [adjustModalError, setAdjustModalError] = useState<string | null>(null);
  const [adjustIdempotencyKey, setAdjustIdempotencyKey] = useState<string>('');

  const canAdjustCoins =
    adminRole === 'SUPER_ADMIN' || adminRole === 'ADMIN' || adminRole === 'FINANCE_ADMIN';
  const canModerateUsers =
    adminRole === 'SUPER_ADMIN' || adminRole === 'ADMIN' || adminRole === 'MODERATOR';
  const canResolveReports =
    adminRole === 'SUPER_ADMIN' || adminRole === 'ADMIN' || adminRole === 'MODERATOR';
  const canEditGamesConfig =
    adminRole === 'SUPER_ADMIN' ||
    adminRole === 'ADMIN' ||
    adminRole === 'EVENT_MANAGER' ||
    adminRole === 'FINANCE_ADMIN';

  const openAdjustCoinsModal = (
    target: { uid: string; username: string; rivoId: string; currentBalance: number },
    initialMode: 'DEDUCT' | 'ADD' = 'DEDUCT',
    initialAmount = '',
    initialReason = '',
    startAtConfirm = false
  ) => {
    setAdjustModalTarget(target);
    setAdjustModalMode(initialMode);
    setAdjustModalAmount(initialAmount);
    setAdjustModalReason(initialReason);
    setAdjustConfirmStep(startAtConfirm);
    setAdjustModalError(null);
    setAdjustIdempotencyKey(
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `adm_${crypto.randomUUID()}`
        : `adm_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
    );
  };

  const commitAdjustCoins = async () => {
    if (!adjustModalTarget || adjustBusy) return;
    const rawNumber = Number(adjustModalAmount);
    if (!Number.isFinite(rawNumber) || !Number.isInteger(rawNumber) || rawNumber <= 0) {
      setAdjustModalError('Enter a valid whole-number coin amount.');
      setAdjustConfirmStep(false);
      return;
    }
    const rawAmount = rawNumber;
    const trimmedReason = adjustModalReason.trim();
    if (trimmedReason.length < 3) {
      setAdjustModalError('A reason (at least 3 characters) is required.');
      setAdjustConfirmStep(false);
      return;
    }
    const signedAmount = adjustModalMode === 'DEDUCT' ? -rawAmount : rawAmount;
    const projectedBalance = adjustModalTarget.currentBalance + signedAmount;
    if (projectedBalance < 0) {
      setAdjustModalError(
        `Cannot deduct ${rawAmount.toLocaleString()} coins: balance would drop below 0 (current balance: ${adjustModalTarget.currentBalance.toLocaleString()}).`
      );
      setAdjustConfirmStep(false);
      return;
    }

    setAdjustBusy(true);
    setAdjustModalError(null);
    try {
      const res = await apiRequest<{ wallet: { balance: number }; message?: string }>(
        '/api/admin/coins/adjust',
        {
          method: 'POST',
          body: {
            targetUid: adjustModalTarget.uid,
            amount: signedAmount,
            reason: trimmedReason,
            idempotencyKey: adjustIdempotencyKey || undefined,
          },
        }
      );
      const newBal = res.wallet?.balance ?? projectedBalance;
      setNotice(
        adjustModalMode === 'DEDUCT'
          ? `Deducted ${rawAmount.toLocaleString()} RIVO Coins from ${adjustModalTarget.username}. New balance: ${newBal.toLocaleString()}.`
          : `Added ${rawAmount.toLocaleString()} RIVO Coins to ${adjustModalTarget.username}. New balance: ${newBal.toLocaleString()}.`
      );
      const targetUidToRefresh = adjustModalTarget.uid;
      setAdjustModalTarget(null);
      setAdjustConfirmStep(false);
      setCoinReason('');
      void loadModule();
      if (userLookupResult?.user?.uid === targetUidToRefresh) {
        apiRequest<{ results: any[] }>(
          `/api/admin/users/lookup?q=${encodeURIComponent(targetUidToRefresh)}`
        )
          .then((lookupRes) => {
            if (lookupRes.results?.[0]) setUserLookupResult(lookupRes.results[0]);
          })
          .catch(() => {});
      }
    } catch (err: any) {
      setAdjustModalError(err.message || 'Could not adjust coins.');
      setAdjustConfirmStep(false);
    } finally {
      setAdjustBusy(false);
    }
  };

  const [newPmName, setNewPmName] = useState('');
  const [newPmUpi, setNewPmUpi] = useState('');
  const [newPmPayee, setNewPmPayee] = useState('');

  const [evtTitle, setEvtTitle] = useState('');
  const [evtDesc, setEvtDesc] = useState('');
  const [evtReward, setEvtReward] = useState('');

  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastBody, setBroadcastBody] = useState('');

  const [roleTargetUid, setRoleTargetUid] = useState('');
  const [roleAssign, setRoleAssign] = useState<AdminRole | 'NONE'>('MODERATOR');

  // Marriage Hall Admin State
  const [marriageAdminData, setMarriageAdminData] = useState<any>(null);
  const [marriageCfgDraft, setMarriageCfgDraft] = useState<MarriageConfig | null>(null);
  const [savingMarriageCfg, setSavingMarriageCfg] = useState(false);

  // Help & Support Ticket Queue State
  const [supportTickets, setSupportTickets] = useState<SupportTicketRecord[]>([]);
  const [supportStatusFilter, setSupportStatusFilter] = useState<'ALL' | SupportTicketStatus>('ALL');
  const [supportReplyDrafts, setSupportReplyDrafts] = useState<Record<string, string>>({});
  const [supportBusyId, setSupportBusyId] = useState<string | null>(null);

  // Broadcast History, Family Moderation, App Settings & Backups/Logs State
  const [broadcastHistory, setBroadcastHistory] = useState<any[]>([]);
  const [familiesList, setFamiliesList] = useState<any[]>([]);
  const [familySearch, setFamilySearch] = useState('');
  const [familyActionBusyId, setFamilyActionBusyId] = useState<string | null>(null);
  const [bffBondsList, setBffBondsList] = useState<any[]>([]);
  const [bffSearch, setBffSearch] = useState('');
  const [bffActionBusyKey, setBffActionBusyKey] = useState<string | null>(null);
  const [appSettingsDraft, setAppSettingsDraft] = useState<{
    welcomeBackInactivityDays: number;
    maintenanceMode: boolean;
    maintenanceMessage: string;
    featureFlags: {
      voiceRoomsEnabled: boolean;
      gamesEnabled: boolean;
      communityGiftsEnabled: boolean;
      familiesEnabled: boolean;
      marriageEnabled: boolean;
      dailyRewardsEnabled: boolean;
      newRegistrationsEnabled: boolean;
    };
  } | null>(null);
  const [savingAppSettings, setSavingAppSettings] = useState(false);
  const [backupInfo, setBackupInfo] = useState<{ summary: any; snapshots: any[] } | null>(null);
  const [systemLogsData, setSystemLogsData] = useState<{ logs: any[]; runtime: any } | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);

  const canAccess = (roles: AdminRole[]) =>
    adminRole === 'SUPER_ADMIN' || roles.includes(adminRole);

  const loadModule = useCallback(async () => {
    setError(null);
    try {
      if (module === 'OVERVIEW') {
        const [res, onlineRes] = await Promise.all([
          apiRequest('/api/admin/overview'),
          apiRequest<{
            onlineUsers: any[];
            counts: { totalLive: number; inVoiceRoom: number; inGame: number; webSocketActive: number };
          }>('/api/admin/online-users').catch(() => null),
        ]);
        setOverview(res);
        setOnlineUsersMonitor(onlineRes);
      } else if (module === 'USERS' || module === 'COINS' || module === 'ROLES') {
        const requests: Promise<any>[] = [
          apiRequest<{
            users: any[];
            counts?: { total: number; active: number; suspended: number; banned: number };
          }>('/api/admin/users'),
        ];
        if (module === 'COINS') {
          const qs = new URLSearchParams();
          if (coinLedgerQuery.trim()) qs.set('q', coinLedgerQuery.trim());
          if (coinLedgerType !== 'ALL') qs.set('type', coinLedgerType);
          requests.push(
            apiRequest<{ entries: any[] }>(
              `/api/admin/coins/ledger${qs.toString() ? `?${qs.toString()}` : ''}`
            ).catch(() => ({ entries: [] }))
          );
        }
        const [res, ledgerRes] = await Promise.all(requests);
        setUsers(res.users || []);
        setUserCounts(res.counts || null);
        if (ledgerRes) {
          setCoinLedgerEntries(ledgerRes.entries || []);
        }
      } else if (module === 'PAYMENTS' || module === 'QR') {
        const orderQs = new URLSearchParams();
        if (orderStatusFilter !== 'ALL') orderQs.set('status', orderStatusFilter);
        if (orderSearch.trim()) orderQs.set('q', orderSearch.trim());
        const [ordersRes, legacyRes] = await Promise.all([
          apiRequest<{ orders: UnifiedPaymentOrder[] }>(
            `/api/admin/orders${orderQs.toString() ? `?${orderQs.toString()}` : ''}`
          ),
          apiRequest<{
            paymentRequests: PaymentRequest[];
            paymentMethods: PaymentMethod[];
          }>(`/api/admin/payments?utr=${encodeURIComponent(utrSearch)}`),
        ]);
        setUnifiedOrders(ordersRes.orders || []);
        setPayments(legacyRes.paymentRequests || []);
        setPaymentMethods(legacyRes.paymentMethods || []);
      } else if (module === 'GIFTS') {
        // Handled natively by AdminGiftManagement
      } else if (module === 'VIP') {
        const [tiersRes, paymentsRes] = await Promise.all([
          apiRequest<{ tiers: VipTierConfig[] }>('/api/vip'),
          apiRequest<{ vipPayments: any[] }>(
            `/api/admin/vip/payments${vipPaymentSearch.trim() ? `?q=${encodeURIComponent(vipPaymentSearch.trim())}` : ''}`
          ).catch(() => ({ vipPayments: [] })),
        ]);
        setVipTiers(tiersRes.tiers || []);
        const drafts: Record<number, string> = {};
        for (const t of tiersRes.tiers || []) {
          drafts[t.level] = String(t.minPoints);
        }
        setVipTierPointDrafts(drafts);
        setVipPayments(paymentsRes.vipPayments || []);
      } else if (module === 'RANKINGS') {
        const [rankRes, usersRes] = await Promise.all([
          apiRequest<{ entries: RankingEntry[] }>(
            `/api/rankings?category=${encodeURIComponent(rankingCategory)}&period=${encodeURIComponent(rankingPeriod)}`
          ),
          apiRequest<{ users: any[] }>('/api/admin/users').catch(() => ({ users: [] })),
        ]);
        setRankings(rankRes.entries || []);
        if (usersRes.users?.length) setUsers(usersRes.users);
      } else if (module === 'ROOMS') {
        const res = await apiRequest<{
          rooms: VoiceRoom[];
          roomLevelConfig?: RoomLevelThresholdConfig[];
        }>('/api/admin/rooms');
        setRooms(res.rooms);
        if (res.roomLevelConfig) {
          setRoomLevelConfig(res.roomLevelConfig);
          const drafts: Record<number, string> = {};
          for (const cfg of res.roomLevelConfig) {
            drafts[cfg.level] = typeof cfg.requiredExp === 'number' ? String(cfg.requiredExp) : '';
          }
          setLevelExpDrafts(drafts);
        }
      } else if (module === 'GAMES') {
        const [res, cfg, roomsRes] = await Promise.all([
          apiRequest<{ sessions: any[]; matchHistory: any[] }>('/api/games'),
          apiRequest<{ gameConfig: any }>('/api/admin/games/config').catch(() => ({
            gameConfig: undefined,
          })),
          apiRequest<{ rooms: any[] }>('/api/admin/game-rooms').catch(() => ({
            rooms: [],
          })),
        ]);
        setGamesData({
          sessions: res.sessions || [],
          matchHistory: res.matchHistory || [],
          liveGameRooms: roomsRes.rooms || [],
          gameConfig: cfg.gameConfig,
        });
      } else if (module === 'EVENTS') {
        const res = await apiRequest<{ events: RivoEvent[] }>('/api/events');
        setEvents(res.events);
      } else if (module === 'REPORTS') {
        const res = await apiRequest<{ reports: ModerationReport[] }>('/api/admin/reports');
        setReports(res.reports);
      } else if (module === 'NOTIFICATIONS') {
        const res = await apiRequest<{ notifications: any[] }>('/api/admin/notifications').catch(
          () => ({ notifications: [] })
        );
        setBroadcastHistory(res.notifications || []);
      } else if (module === 'AUDIT') {
        const res = await apiRequest<{ auditLogs: AdminAuditLog[] }>('/api/admin/audit-logs');
        setAuditLogs(res.auditLogs);
      } else if (module === 'MARRIAGE') {
        const res = await apiRequest<any>('/api/admin/marriage');
        setMarriageAdminData(res);
        if (res.config) {
          setMarriageCfgDraft(res.config as MarriageConfig);
        }
      } else if (module === 'FAMILIES') {
        const [famRes, bffRes] = await Promise.all([
          apiRequest<{ families: any[] }>(
            `/api/admin/families${familySearch.trim() ? `?q=${encodeURIComponent(familySearch.trim())}` : ''}`
          ),
          apiRequest<{ bonds: any[] }>(
            `/api/admin/bff${bffSearch.trim() ? `?q=${encodeURIComponent(bffSearch.trim())}` : ''}`
          ).catch(() => ({ bonds: [] })),
        ]);
        setFamiliesList(famRes.families || []);
        setBffBondsList(bffRes.bonds || []);
      } else if (module === 'SUPPORT') {
        const qs =
          supportStatusFilter !== 'ALL'
            ? `?status=${encodeURIComponent(supportStatusFilter)}`
            : '';
        const res = await apiRequest<{ tickets: SupportTicketRecord[] }>(
          `/api/admin/support/tickets${qs}`
        );
        setSupportTickets(res.tickets || []);
      } else if (module === 'SETTINGS') {
        const res = await apiRequest<{ settings: any }>('/api/admin/settings');
        setAppSettingsDraft(res.settings);
      } else if (module === 'SYSTEM') {
        const [bk, logs] = await Promise.all([
          apiRequest<{ summary: any; snapshots: any[] }>('/api/admin/backup'),
          apiRequest<{ logs: any[]; runtime: any }>('/api/admin/system-logs'),
        ]);
        setBackupInfo(bk);
        setSystemLogsData(logs);
      }
    } catch (err: any) {
      setError(err.message);
    }
  }, [
    module,
    utrSearch,
    supportStatusFilter,
    orderStatusFilter,
    orderSearch,
    vipPaymentSearch,
    rankingCategory,
    rankingPeriod,
    familySearch,
    bffSearch,
    coinLedgerQuery,
    coinLedgerType,
  ]);

  useEffect(() => {
    void loadModule();
  }, [loadModule]);

  const navItems: {
    id: AdminModule;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    roles: AdminRole[];
  }[] = [
    { id: 'OVERVIEW', label: 'Dashboard', icon: LayoutDashboard, roles: ['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN', 'MODERATOR', 'GIFT_MANAGER', 'EVENT_MANAGER', 'SUPPORT_STAFF'] },
    { id: 'USERS', label: '1. Users', icon: Users, roles: ['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'FINANCE_ADMIN', 'SUPPORT_STAFF'] },
    { id: 'PAYMENTS', label: '2. Payments & UTR', icon: Receipt, roles: ['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN'] },
    { id: 'QR', label: '3. QR Methods', icon: QrCode, roles: ['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN'] },
    {
      id: 'COINS',
      label: '4. Coin Adjustments',
      icon: ({ className }) => <CoinIcon size="xs" className={className} />,
      roles: ['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN'],
    },
    { id: 'GIFTS', label: '5. Gift Store & Approvals', icon: Gift, roles: ['SUPER_ADMIN', 'ADMIN', 'GIFT_MANAGER'] },
    {
      id: 'GIFT_REVIEW',
      label: 'Gift Review',
      icon: CheckCircle2,
      roles: ['SUPER_ADMIN', 'ADMIN', 'GIFT_MANAGER', 'MODERATOR', 'FINANCE_ADMIN', 'EVENT_MANAGER'],
    },
    { id: 'VIP', label: '6. VIP & Payments', icon: Crown, roles: ['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN'] },
    { id: 'RANKINGS', label: '7. Charm & Ranks', icon: Trophy, roles: ['SUPER_ADMIN', 'ADMIN', 'MODERATOR'] },
    { id: 'ROOMS', label: '8. Voice Rooms', icon: Mic, roles: ['SUPER_ADMIN', 'ADMIN', 'MODERATOR'] },
    { id: 'GAMES', label: '9. Games Monitor', icon: Gamepad2, roles: ['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'EVENT_MANAGER', 'FINANCE_ADMIN'] },
    { id: 'EVENTS', label: '10. Events', icon: Calendar, roles: ['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER'] },
    { id: 'REPORTS', label: '11. Reports', icon: Flag, roles: ['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'SUPPORT_STAFF'] },
    { id: 'NOTIFICATIONS', label: '12. Broadcasts', icon: Bell, roles: ['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER'] },
    { id: 'ROLES', label: '13. Admin Roles', icon: Shield, roles: ['SUPER_ADMIN'] },
    { id: 'AUDIT', label: '14. Audit Logs', icon: FileText, roles: ['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN', 'MODERATOR'] },
    { id: 'MARRIAGE', label: '15. Marriage Hall', icon: Heart, roles: ['SUPER_ADMIN', 'ADMIN', 'MODERATOR'] },
    { id: 'FAMILIES', label: '15B. Families & BFF', icon: Users, roles: ['SUPER_ADMIN', 'ADMIN', 'MODERATOR'] },
    { id: 'SUPPORT', label: '16. Help & Support', icon: LifeBuoy, roles: ['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'FINANCE_ADMIN', 'SUPPORT_STAFF'] },
    {
      id: 'BATCHES',
      label: '17. Batch Management',
      icon: Award,
      roles: ['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN', 'EVENT_MANAGER', 'GIFT_MANAGER', 'MODERATOR'],
    },
    {
      id: 'GRANT_BADGE',
      label: 'Grant item',
      icon: Award,
      roles: ['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER'],
    },
    { id: 'SETTINGS', label: '18. App Settings', icon: Settings, roles: ['SUPER_ADMIN', 'ADMIN'] },
    { id: 'SYSTEM', label: '19. Backup & Logs', icon: Database, roles: ['SUPER_ADMIN', 'ADMIN'] },
  ];

  return (
    <div className="min-h-screen min-h-[100dvh] bg-[#070A10] text-white flex flex-col lg:flex-row overflow-x-hidden">
      {/* Separate Admin Sidebar */}
      <aside className="lg:w-64 shrink-0 bg-[#0B111C] border-b lg:border-b-0 lg:border-r border-[#24364A] p-4 pt-[max(1rem,env(safe-area-inset-top))] flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <RivoLogo size="sm" />
          <button
            type="button"
            onClick={onExitAdmin}
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#111A28] border border-[#24364A] text-xs text-[#C7D0DA] hover:text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> App
          </button>
        </div>

        <div className="px-3 py-2 rounded-xl bg-[#087FFF]/15 border border-[#087FFF]/40 text-xs">
          <p className="text-[#91A1B5]">Authenticated Role</p>
          <p className="font-mono-num font-semibold text-[#38B6FF]">{adminRole}</p>
        </div>

        <nav className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible pb-1 no-scrollbar">
          {navItems
            .filter((item) => canAccess(item.roles))
            .map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setNotice(null);
                    setError(null);
                    setModule(item.id);
                  }}
                  className={`min-h-[42px] px-3 rounded-lg text-xs font-medium flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    module === item.id
                      ? 'bg-[#087FFF] text-white'
                      : 'text-[#91A1B5] hover:text-white hover:bg-[#111A28]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
        </nav>
      </aside>

      {/* Main Admin Workspace */}
      <main className="flex-1 min-w-0 p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-8 space-y-6 overflow-y-auto overflow-x-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#24364A] pb-4">
          <div className="min-w-0">
            <p className="text-xs text-[#91A1B5]">RIVO Operations Console · Backend RBAC Enforced</p>
            <h1 className="text-xl sm:text-2xl font-bold mt-0.5 break-words">
              {navItems.find((n) => n.id === module)?.label}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => loadModule()}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#111A28] border border-[#24364A] text-xs text-[#C7D0DA] hover:text-white cursor-pointer shrink-0"
          >
            Refresh
          </button>
        </div>

        {(error || notice) && (
          <div
            className={`p-3.5 rounded-xl border text-sm ${
              error
                ? 'bg-red-500/10 border-red-500/30 text-red-200'
                : 'bg-[#087FFF]/15 border-[#087FFF]/40 text-[#C7D0DA]'
            }`}
          >
            {error || notice}
          </div>
        )}

        {/* OVERVIEW */}
        {module === 'OVERVIEW' && overview && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: 'Total Real Users', value: overview.metrics.totalUsers },
                { label: 'Active / Online', value: `${overview.metrics.activeUsers} / ${overview.metrics.onlineUsers}` },
                { label: 'Open / Total Rooms', value: `${overview.metrics.openRooms} / ${overview.metrics.totalRooms}` },
                { label: 'Coin Circulation', value: overview.metrics.totalCoinCirculation.toLocaleString() },
                { label: 'Verified Revenue (INR)', value: `₹${overview.metrics.rechargeRevenueInr.toLocaleString()}` },
                { label: 'Pending UPI Payments', value: overview.metrics.pendingPayments },
                { label: 'Gift Volume (Coins)', value: overview.metrics.totalGiftVolumeCoins.toLocaleString() },
                { label: 'VIP Members / Open Reports', value: `${overview.metrics.vipMembersCount} / ${overview.metrics.openReports}` },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-xl bg-[#111A28] border border-[#24364A] p-4 space-y-1"
                >
                  <p className="text-xs text-[#91A1B5]">{kpi.label}</p>
                  <p className="text-xl font-display font-bold font-mono-num text-white">
                    {kpi.value}
                  </p>
                </div>
              ))}
            </div>

            {/* Real-Time Online Users Monitor */}
            <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">Real-Time Online Users Monitor</h2>
                  <p className="text-xs text-[#91A1B5]">
                    Live genuine RIVO users currently connected via app sessions, voice rooms, or game tables.
                  </p>
                </div>
                {onlineUsersMonitor?.counts && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-num">
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-bold">
                      Online: {onlineUsersMonitor.counts.totalLive}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-[#087FFF]/15 border border-[#087FFF]/35 text-[#38B6FF]">
                      Voice: {onlineUsersMonitor.counts.inVoiceRoom}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-300">
                      Games: {onlineUsersMonitor.counts.inGame}
                    </span>
                  </div>
                )}
              </div>

              {!onlineUsersMonitor || onlineUsersMonitor.onlineUsers.length === 0 ? (
                <p className="text-xs text-[#91A1B5]">No real users are currently online.</p>
              ) : (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                  {onlineUsersMonitor.onlineUsers.map((ou) => (
                    <div
                      key={ou.uid}
                      className="rounded-xl bg-[#070B14] border border-[#24364A] p-3 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-white truncate flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                          <span className="truncate">{ou.username}</span>
                        </p>
                        <p className="text-[11px] font-mono-num text-[#38B6FF] truncate">
                          {ou.rivoId} · Lv.{ou.userLevel} {ou.vipLevel > 0 ? `· VIP ${ou.vipLevel}` : ''}
                        </p>
                        <p className="text-[11px] text-[#91A1B5] truncate">{ou.activityLabel}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-bold shrink-0">
                        {ou.activityType}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-3">
              <h2 className="text-sm font-semibold">Recent Audited Admin Activity</h2>
              {overview.recentAuditLogs.length === 0 ? (
                <p className="text-xs text-[#91A1B5]">No admin actions recorded yet.</p>
              ) : (
                <div className="divide-y divide-[#24364A]/60 text-xs">
                  {overview.recentAuditLogs.map((log: AdminAuditLog, idx: number) => (
                    <div key={log.id || `audit_${idx}`} className="py-2.5 flex items-center justify-between gap-4">
                      <span>
                        <strong className="text-white">{log.action}</strong> · {log.actorEmail} ({log.actorRole}) → {log.targetType} {log.targetId}
                      </span>
                      <span className="font-mono-num text-[#91A1B5] shrink-0">
                        {new Date(log.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* USERS & DETAILED USER LOOKUP */}
        {module === 'USERS' && (
          <div className="space-y-5">
            {/* Detailed User Lookup (Profile, Wallet, VIP, Role, Orders, Ledger) */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!userLookupQuery.trim()) return;
                setUserLookupBusy(true);
                setError(null);
                try {
                  const res = await apiRequest<{
                    results: {
                      user: any;
                      wallet: any;
                      orders: UnifiedPaymentOrder[];
                      ledger: CoinLedgerEntry[];
                    }[];
                  }>(`/api/admin/users/lookup?q=${encodeURIComponent(userLookupQuery.trim())}`);
                  if (res.results && res.results.length > 0) {
                    setUserLookupResult(res.results[0]);
                  } else {
                    setUserLookupResult(null);
                    setError('No user matched that UID, RIVO ID, email, or username.');
                  }
                } catch (err: any) {
                  setError(err.message || 'User lookup failed.');
                } finally {
                  setUserLookupBusy(false);
                }
              }}
              className="rounded-xl bg-[#111A28] border border-[#24364A] p-4 flex flex-wrap items-center gap-2.5"
            >
              <div className="relative flex-1 min-w-[240px]">
                <Search className="w-4 h-4 text-[#91A1B5] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={userLookupQuery}
                  onChange={(e) => setUserLookupQuery(e.target.value)}
                  placeholder="Lookup user by UID, RIVO ID, email, or username..."
                  className="w-full h-10 pl-10 pr-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white focus:outline-none focus:border-[#087FFF]"
                />
              </div>
              <button
                type="submit"
                disabled={userLookupBusy || !userLookupQuery.trim()}
                className="h-10 px-4 rounded-xl rivo-electric-gradient text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {userLookupBusy ? 'Searching...' : 'Lookup User'}
              </button>
              {userLookupResult && (
                <button
                  type="button"
                  onClick={() => {
                    setUserLookupResult(null);
                    setUserLookupQuery('');
                  }}
                  className="h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-[#91A1B5] hover:text-white cursor-pointer"
                >
                  Clear
                </button>
              )}
            </form>

            {userLookupResult && (
              <div className="rounded-2xl bg-[#0D1627] border border-[#38B6FF]/45 p-5 space-y-4 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-[#24364A]">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-bold text-white">
                        {userLookupResult.user.username}
                      </h3>
                      <span className="font-mono-num text-[#38B6FF] px-2 py-0.5 rounded bg-[#087FFF]/15 border border-[#087FFF]/35">
                        {userLookupResult.user.rivoId}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-purple-500/20 border border-purple-400/40 text-purple-200 font-bold">
                        Role: {userLookupResult.user.adminRole || 'user'}
                      </span>
                      {userLookupResult.stats && (
                        <span
                          className={`px-2 py-0.5 rounded border font-bold ${
                            userLookupResult.stats.isLiveOnline
                              ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                              : 'bg-slate-700/40 border-slate-600 text-slate-300'
                          }`}
                        >
                          {userLookupResult.stats.isLiveOnline ? 'Online Now' : 'Offline'}
                        </span>
                      )}
                    </div>
                    <p className="text-[#91A1B5] font-mono-num">
                      UID: {userLookupResult.user.uid} · Email: {userLookupResult.user.email}
                    </p>
                    {userLookupResult.stats && (
                      <p className="text-[#C7D0DA] font-mono-num">
                        Followers: {userLookupResult.stats.followersCount} · Following:{' '}
                        {userLookupResult.stats.followingCount} · BFF Bonds:{' '}
                        {userLookupResult.stats.bffBondsCount} · Rooms Owned:{' '}
                        {userLookupResult.stats.roomsOwnedCount} · Level: Lv.
                        {userLookupResult.user.userLevel || 1}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="grid grid-cols-3 gap-2.5 text-center">
                      <div className="rounded-xl bg-[#070B14] border border-[#F5C542]/30 px-3 py-2">
                        <p className="text-[10px] text-[#91A1B5]">RIVO Coins</p>
                        <p className="font-mono-num tabular-nums font-bold text-[#F5C542] inline-flex items-center justify-center gap-1">
                          <CoinIcon size="xs" />
                          <span>{(userLookupResult.wallet?.balance ?? 0).toLocaleString('en-IN')}</span>
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#070B14] border border-[#24364A] px-3 py-2">
                        <p className="text-[10px] text-[#91A1B5]">VIP Status</p>
                        <p className="font-mono-num font-bold text-[#F5C451]">
                          {userLookupResult.user.vipSubscriptionStatus === 'ACTIVE'
                            ? `VIP ${userLookupResult.user.vipLevel}`
                            : 'Inactive'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#070B14] border border-[#24364A] px-3 py-2">
                        <p className="text-[10px] text-[#91A1B5]">Charm</p>
                        <p className="font-mono-num font-bold text-[#38B6FF]">
                          {(userLookupResult.user.charmPoints ?? 0).toLocaleString('en-IN')}
                        </p>
                      </div>
                    </div>
                    {(adminRole === 'SUPER_ADMIN' || adminRole === 'ADMIN') && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditingUserProfile(
                            editingUserProfile?.uid === userLookupResult.user.uid
                              ? null
                              : {
                                  uid: userLookupResult.user.uid,
                                  username: userLookupResult.user.username || '',
                                  bio: userLookupResult.user.bio || '',
                                  gender: userLookupResult.user.gender || 'UNDISCLOSED',
                                  countryName: userLookupResult.user.countryName || 'India',
                                }
                          )
                        }
                        className="h-10 px-3.5 rounded-xl bg-[#162336] hover:bg-[#1E314E] border border-[#38B6FF]/45 text-[#38B6FF] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit Profile</span>
                      </button>
                    )}
                    {canAdjustCoins && (
                      <button
                        type="button"
                        onClick={() =>
                          openAdjustCoinsModal({
                            uid: userLookupResult.user.uid,
                            username: userLookupResult.user.username,
                            rivoId: userLookupResult.user.rivoId,
                            currentBalance: userLookupResult.wallet?.balance ?? 0,
                          })
                        }
                        className="h-10 px-3.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <CoinIcon size="xs" />
                        <span>Adjust coins</span>
                      </button>
                    )}
                  </div>
                </div>

                {editingUserProfile && editingUserProfile.uid === userLookupResult.user.uid && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setSavingUserProfile(true);
                      setError(null);
                      try {
                        const res = await apiRequest<{ user: any }>(
                          `/api/admin/users/${encodeURIComponent(editingUserProfile.uid)}/profile`,
                          {
                            method: 'PATCH',
                            body: {
                              username: editingUserProfile.username,
                              bio: editingUserProfile.bio,
                              gender: editingUserProfile.gender,
                              countryName: editingUserProfile.countryName,
                            },
                          }
                        );
                        setUserLookupResult((prev) =>
                          prev ? { ...prev, user: res.user } : prev
                        );
                        setEditingUserProfile(null);
                        setNotice(`Updated profile for ${res.user.username}.`);
                        void loadModule();
                      } catch (err: any) {
                        setError(err.message || 'Could not update user profile.');
                      } finally {
                        setSavingUserProfile(false);
                      }
                    }}
                    className="rounded-xl bg-[#070B14] border border-[#38B6FF]/40 p-4 grid sm:grid-cols-2 gap-3"
                  >
                    <div>
                      <label className="block text-[10px] text-[#91A1B5] mb-1">Username</label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={32}
                        value={editingUserProfile.username}
                        onChange={(e) =>
                          setEditingUserProfile((p) => (p ? { ...p, username: e.target.value } : p))
                        }
                        className="w-full h-9 px-3 rounded-lg bg-[#111A28] border border-[#24364A] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#91A1B5] mb-1">Gender</label>
                      <select
                        value={editingUserProfile.gender}
                        onChange={(e) =>
                          setEditingUserProfile((p) => (p ? { ...p, gender: e.target.value } : p))
                        }
                        className="w-full h-9 px-3 rounded-lg bg-[#111A28] border border-[#24364A] text-white"
                      >
                        <option value="UNDISCLOSED">Undisclosed</option>
                        <option value="MALE">Male</option>
                        <option value="FEMALE">Female</option>
                        <option value="NON_BINARY">Non-Binary</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#91A1B5] mb-1">Country</label>
                      <input
                        type="text"
                        maxLength={48}
                        value={editingUserProfile.countryName}
                        onChange={(e) =>
                          setEditingUserProfile((p) => (p ? { ...p, countryName: e.target.value } : p))
                        }
                        className="w-full h-9 px-3 rounded-lg bg-[#111A28] border border-[#24364A] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#91A1B5] mb-1">Bio / Signature</label>
                      <input
                        type="text"
                        maxLength={160}
                        value={editingUserProfile.bio}
                        onChange={(e) =>
                          setEditingUserProfile((p) => (p ? { ...p, bio: e.target.value } : p))
                        }
                        className="w-full h-9 px-3 rounded-lg bg-[#111A28] border border-[#24364A] text-white"
                      />
                    </div>
                    <div className="sm:col-span-2 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingUserProfile(null)}
                        className="h-9 px-3 rounded-lg bg-[#111A28] border border-[#24364A] text-[#C7D0DA] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingUserProfile}
                        className="h-9 px-4 rounded-lg rivo-electric-gradient text-white font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {savingUserProfile ? 'Saving...' : 'Save Profile'}
                      </button>
                    </div>
                  </form>
                )}

                <div className="grid lg:grid-cols-2 gap-4">
                  <div className="rounded-xl bg-[#070B14] border border-[#24364A] p-3.5 space-y-2">
                    <p className="font-bold text-white">
                      Orders ({userLookupResult.orders.length})
                    </p>
                    {userLookupResult.orders.length === 0 ? (
                      <p className="text-[#91A1B5]">No payment orders.</p>
                    ) : (
                      <div className="space-y-1.5 max-h-48 overflow-y-auto">
                        {userLookupResult.orders.map((o) => (
                          <div
                            key={o.orderId}
                            className="flex items-center justify-between gap-2 py-1.5 border-b border-[#24364A]/60 last:border-0"
                          >
                            <div className="min-w-0">
                              <p className="text-white font-semibold truncate">
                                {o.itemLabel} · ₹{o.amountInr}
                              </p>
                              <p className="font-mono-num text-[10px] text-[#91A1B5] truncate">
                                {o.orderId} {o.utrNumber ? `· UTR: ${o.utrNumber}` : ''}
                              </p>
                            </div>
                            <span className="font-bold text-[#38B6FF] shrink-0">{o.status}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl bg-[#070B14] border border-[#24364A] p-3.5 space-y-2">
                    <p className="font-bold text-white">
                      Recent Coin Ledger ({userLookupResult.ledger.length})
                    </p>
                    {userLookupResult.ledger.length === 0 ? (
                      <p className="text-[#91A1B5]">No ledger entries.</p>
                    ) : (
                      <div className="space-y-1.5 max-h-48 overflow-y-auto">
                        {userLookupResult.ledger.map((l) => (
                          <div
                            key={l.id}
                            className="flex items-center justify-between gap-2 py-1.5 border-b border-[#24364A]/60 last:border-0"
                          >
                            <div className="min-w-0">
                              <p className="text-white truncate">{l.description}</p>
                              <p className="font-mono-num text-[10px] text-[#91A1B5]">
                                {l.type} · Bal: {l.balanceAfter.toLocaleString('en-IN')}
                              </p>
                            </div>
                            <span
                              className={`font-mono-num tabular-nums font-bold shrink-0 inline-flex items-center gap-1 ${
                                l.amount >= 0 ? 'text-[#F5C542]' : 'text-[#E5B95C]/80'
                              }`}
                            >
                              <CoinIcon size="xs" />
                              <span>
                                {l.amount >= 0 ? '+' : ''}
                                {l.amount.toLocaleString('en-IN')}
                              </span>
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {(() => {
              const counts = userCounts ?? {
                total: users.length,
                active: users.filter((u) => u.status === 'ACTIVE').length,
                suspended: users.filter((u) => u.status === 'SUSPENDED').length,
                banned: users.filter((u) => u.status === 'BANNED').length,
              };
              const q = userListSearch.trim().toLowerCase();
              const filteredUsers = users.filter((u) => {
                if (userListStatusFilter !== 'ALL' && u.status !== userListStatusFilter) return false;
                if (userListRoleFilter === 'ADMINS' && !u.adminRole) return false;
                if (userListRoleFilter === 'USERS' && Boolean(u.adminRole)) return false;
                if (q) {
                  const hay = `${u.username || ''} ${u.rivoId || ''} ${u.email || ''} ${u.uid || ''}`.toLowerCase();
                  if (!hay.includes(q)) return false;
                }
                return true;
              });

              const inspectUserDetails = async (uid: string) => {
                setUserLookupQuery(uid);
                setError(null);
                try {
                  const res = await apiRequest<{ results: any[] }>(
                    `/api/admin/users/lookup?q=${encodeURIComponent(uid)}`
                  );
                  if (res.results?.[0]) setUserLookupResult(res.results[0]);
                } catch (err: any) {
                  setError(err?.message || 'Could not load user details.');
                }
              };

              const updateUserStatus = (u: any, st: 'ACTIVE' | 'SUSPENDED' | 'BANNED') => {
                const applyStatus = async () => {
                  setError(null);
                  try {
                    await apiRequest(`/api/admin/users/${u.uid}`, {
                      method: 'PATCH',
                      body: { status: st },
                    });
                    setNotice(`Updated ${u.username} status to ${st}.`);
                    void loadModule();
                  } catch (err: any) {
                    setError(err?.message || 'Could not update user status.');
                  }
                };
                if (st === 'ACTIVE') {
                  void applyStatus();
                } else {
                  setConfirmDialog({
                    title: `Confirm ${st === 'BANNED' ? 'Permanent Ban' : 'Account Suspension'}`,
                    description: `Are you sure you want to set ${u.username} (${u.rivoId}) to ${st}?`,
                    confirmLabel: st === 'BANNED' ? 'Confirm Ban' : 'Confirm Suspend',
                    tone: 'danger',
                    onConfirm: applyStatus,
                  });
                }
              };

              return (
                <div className="space-y-3">
                  {/* Real-user Summary Strip + Directory Filters */}
                  <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-3.5 space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="rounded-lg bg-[#070B14] border border-[#24364A] px-3 py-2">
                        <p className="text-[10px] text-[#91A1B5]">Real Users</p>
                        <p className="font-mono-num font-bold text-white text-sm">{counts.total}</p>
                      </div>
                      <div className="rounded-lg bg-[#070B14] border border-emerald-500/25 px-3 py-2">
                        <p className="text-[10px] text-emerald-300/80">Active</p>
                        <p className="font-mono-num font-bold text-emerald-300 text-sm">{counts.active}</p>
                      </div>
                      <div className="rounded-lg bg-[#070B14] border border-amber-500/25 px-3 py-2">
                        <p className="text-[10px] text-amber-300/80">Suspended</p>
                        <p className="font-mono-num font-bold text-amber-300 text-sm">{counts.suspended}</p>
                      </div>
                      <div className="rounded-lg bg-[#070B14] border border-rose-500/25 px-3 py-2">
                        <p className="text-[10px] text-rose-300/80">Banned</p>
                        <p className="font-mono-num font-bold text-rose-300 text-sm">{counts.banned}</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative flex-1 min-w-[200px]">
                        <Search className="w-3.5 h-3.5 text-[#91A1B5] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="search"
                          value={userListSearch}
                          onChange={(e) => setUserListSearch(e.target.value)}
                          placeholder="Filter directory by name, RIVO ID, email..."
                          className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white focus:outline-none focus:border-[#087FFF]"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {(['ALL', 'ACTIVE', 'SUSPENDED', 'BANNED'] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setUserListStatusFilter(st)}
                            className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                              userListStatusFilter === st
                                ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                                : 'bg-[#070A10] border-[#24364A] text-[#91A1B5] hover:text-white'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {(['ALL', 'ADMINS', 'USERS'] as const).map((rf) => (
                          <button
                            key={rf}
                            type="button"
                            onClick={() => setUserListRoleFilter(rf)}
                            className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                              userListRoleFilter === rf
                                ? 'bg-purple-600/40 border-purple-400 text-purple-100'
                                : 'bg-[#070A10] border-[#24364A] text-[#91A1B5] hover:text-white'
                            }`}
                          >
                            {rf === 'ALL' ? 'All Roles' : rf === 'ADMINS' ? 'Admins' : 'Players'}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Mobile Cards (< md) for Android touch usability */}
                  <div className="grid grid-cols-1 gap-3 md:hidden">
                    {filteredUsers.length === 0 ? (
                      <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-6 text-center text-xs text-[#91A1B5]">
                        No real users match the current filter.
                      </div>
                    ) : (
                      filteredUsers.map((u) => (
                        <div
                          key={u.uid}
                          className="rounded-xl bg-[#111A28] border border-[#24364A] p-4 space-y-3 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => void inspectUserDetails(u.uid)}
                              className="text-left min-w-0 cursor-pointer"
                            >
                              <p className="font-bold text-white truncate hover:text-[#38B6FF]">
                                {u.username}
                              </p>
                              <p className="font-mono-num text-[11px] text-[#38B6FF]">
                                {u.rivoId} · {u.adminRole || 'user'}
                              </p>
                              <p className="text-[11px] text-[#91A1B5] truncate">{u.email}</p>
                            </button>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                u.status === 'ACTIVE'
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : u.status === 'SUSPENDED'
                                    ? 'bg-amber-500/15 text-amber-300'
                                    : 'bg-rose-500/15 text-rose-300'
                              }`}
                            >
                              {u.status}
                            </span>
                          </div>

                          <div className="flex items-center justify-between bg-[#070B14] border border-[#24364A] rounded-lg px-3 py-2">
                            <span className="font-mono-num tabular-nums font-bold text-[#F5C542] inline-flex items-center gap-1">
                              <CoinIcon size="xs" />
                              <span>{(u.walletBalance ?? 0).toLocaleString('en-IN')}</span>
                            </span>
                            <span className="font-mono-num text-[#91A1B5]">
                              VIP {u.vipLevel} · Charm {u.charmPoints}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {canAdjustCoins && (
                              <button
                                type="button"
                                onClick={() =>
                                  openAdjustCoinsModal({
                                    uid: u.uid,
                                    username: u.username,
                                    rivoId: u.rivoId,
                                    currentBalance: u.walletBalance ?? 0,
                                  })
                                }
                                className="min-h-[38px] px-3 rounded-lg border border-amber-400/50 bg-amber-500/15 text-amber-200 text-[11px] font-semibold cursor-pointer"
                              >
                                Adjust coins
                              </button>
                            )}
                            {canModerateUsers &&
                              (['ACTIVE', 'SUSPENDED', 'BANNED'] as const)
                                .filter((st) => st !== 'BANNED' || adminRole === 'SUPER_ADMIN' || adminRole === 'ADMIN')
                                .map((st) => (
                                  <button
                                    key={st}
                                    type="button"
                                    onClick={() => updateUserStatus(u, st)}
                                    className={`min-h-[38px] px-2.5 rounded-lg border text-[11px] cursor-pointer ${
                                      u.status === st
                                        ? 'border-[#087FFF] text-[#38B6FF]'
                                        : 'border-[#24364A] text-[#91A1B5]'
                                    }`}
                                  >
                                    {st}
                                  </button>
                                ))}
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Desktop Table (>= md) */}
                  <div className="hidden md:block rounded-xl bg-[#111A28] border border-[#24364A] overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#24364A] text-[#91A1B5]">
                        <tr>
                          <th className="p-3.5">User / RIVO ID</th>
                          <th className="p-3.5">Email</th>
                          <th className="p-3.5 text-right">RIVO Coins</th>
                          <th className="p-3.5">VIP / Charm</th>
                          <th className="p-3.5">Role</th>
                          <th className="p-3.5">Status</th>
                          <th className="p-3.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#24364A]/60">
                        {filteredUsers.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="p-6 text-center text-[#91A1B5]">
                              No real users match the current filter.
                            </td>
                          </tr>
                        ) : (
                          filteredUsers.map((u) => (
                            <tr key={u.uid}>
                              <td className="p-3.5 font-medium text-white">
                                <button
                                  type="button"
                                  onClick={() => void inspectUserDetails(u.uid)}
                                  className="text-left hover:text-[#38B6FF] cursor-pointer"
                                >
                                  {u.username}{' '}
                                  <span className="font-mono-num text-[#38B6FF]">({u.rivoId})</span>
                                </button>
                              </td>
                              <td className="p-3.5 text-[#C7D0DA]">{u.email}</td>
                              <td className="p-3.5 text-right font-mono-num tabular-nums text-[#F5C542] font-bold">
                                <span className="inline-flex items-center justify-end gap-1">
                                  <CoinIcon size="xs" />
                                  <span>{(u.walletBalance ?? 0).toLocaleString('en-IN')}</span>
                                </span>
                              </td>
                              <td className="p-3.5 font-mono-num">
                                VIP {u.vipLevel} · {u.charmPoints}
                              </td>
                              <td className="p-3.5 font-mono-num text-[#C7D0DA]">
                                {u.adminRole || 'user'}
                              </td>
                              <td className="p-3.5">{u.status}</td>
                              <td className="p-3.5 text-right space-x-1.5 whitespace-nowrap">
                                {canAdjustCoins && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openAdjustCoinsModal({
                                        uid: u.uid,
                                        username: u.username,
                                        rivoId: u.rivoId,
                                        currentBalance: u.walletBalance ?? 0,
                                      })
                                    }
                                    className="px-2.5 py-1 rounded border border-amber-400/50 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-[11px] font-semibold cursor-pointer"
                                  >
                                    Adjust coins
                                  </button>
                                )}
                                {canModerateUsers &&
                                  (['ACTIVE', 'SUSPENDED', 'BANNED'] as const)
                                    .filter((st) => st !== 'BANNED' || adminRole === 'SUPER_ADMIN' || adminRole === 'ADMIN')
                                    .map((st) => (
                                      <button
                                        key={st}
                                        type="button"
                                        onClick={() => updateUserStatus(u, st)}
                                        className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                                          u.status === st
                                            ? 'border-[#087FFF] text-[#38B6FF]'
                                            : 'border-[#24364A] text-[#91A1B5]'
                                        }`}
                                      >
                                        {st}
                                      </button>
                                    ))}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* UNIFIED ORDERS QUEUE (COIN PACKS & VIP PLANS — ADMIN ONLY VERIFICATION) */}
        {module === 'PAYMENTS' && (
          <div className="space-y-5">
            {/* Filter Tabs & Search */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'PENDING_VERIFICATION', label: 'Pending Review' },
                    { id: 'PENDING', label: 'Awaiting UTR' },
                    { id: 'APPROVED', label: 'Approved' },
                    { id: 'REJECTED', label: 'Rejected' },
                    { id: 'ALL', label: 'All Orders' },
                  ] as { id: 'ALL' | UnifiedOrderStatus; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setOrderStatusFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                      orderStatusFilter === tab.id
                        ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                        : 'bg-[#111A28] border-[#24364A] text-[#91A1B5] hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative min-w-[260px] flex-1 max-w-md">
                <Search className="w-4 h-4 text-[#91A1B5] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Search Order ID, User ID, RIVO ID, or UTR..."
                  className="w-full h-10 pl-10 pr-3.5 rounded-xl bg-[#111A28] border border-[#24364A] text-xs font-mono-num text-white focus:outline-none focus:border-[#087FFF]"
                />
              </div>
            </div>

            {/* Unified Orders List */}
            {unifiedOrders.length === 0 ? (
              <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-8 text-center text-sm text-[#91A1B5]">
                No orders match the current filter.
              </div>
            ) : (
              <div className="space-y-3">
                {unifiedOrders.map((ord) => {
                  const isBusy = orderActionBusyId === ord.orderId;
                  const canReview =
                    ord.status === 'PENDING_VERIFICATION' || ord.status === 'PENDING';
                  return (
                    <div
                      key={ord.orderId}
                      className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase ${
                              ord.orderType === 'VIP'
                                ? 'bg-purple-500/20 border border-purple-400/40 text-purple-200'
                                : 'bg-amber-500/20 border border-amber-400/40 text-amber-200'
                            }`}
                          >
                            {ord.orderType === 'VIP' ? 'VIP PLAN' : 'RIVO COINS'}
                          </span>
                          <span className="font-mono-num font-bold text-[#38B6FF]">
                            {ord.orderId}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase ${
                              ord.status === 'APPROVED'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : ord.status === 'REJECTED' || ord.status === 'EXPIRED'
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : ord.status === 'PENDING_VERIFICATION'
                                    ? 'bg-sky-500/20 text-sky-300'
                                    : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {ord.status}
                          </span>
                        </div>

                        <p className="text-sm font-bold text-white flex flex-wrap items-center gap-1.5">
                          <span>
                            {ord.itemLabel} · ₹{ord.amountInr.toLocaleString('en-IN')}
                          </span>
                          {ord.orderType === 'COIN' && ord.coins + (ord.bonusCoins || 0) > 0 ? (
                            <span className="inline-flex items-center gap-1 font-mono-num tabular-nums text-[#F5C542]">
                              <span>→</span>
                              <CoinIcon size="xs" />
                              <span>{(ord.coins + (ord.bonusCoins || 0)).toLocaleString('en-IN')}</span>
                            </span>
                          ) : ord.vipDurationDays ? (
                            <span>→ {ord.vipDurationDays} Days VIP</span>
                          ) : null}
                        </p>

                        <p className="text-[#C7D0DA]">
                          User: <strong className="text-white">{ord.username}</strong> (
                          <span className="font-mono-num text-[#38B6FF]">{ord.rivoId}</span> · UID{' '}
                          <span className="font-mono-num">{ord.uid}</span>)
                        </p>

                        <p className="font-mono-num text-[#91A1B5]">
                          UTR:{' '}
                          <strong className="text-white">
                            {ord.utrNumber || 'Not submitted yet'}
                          </strong>{' '}
                          · Created: {new Date(ord.createdAt).toLocaleString('en-IN')}
                          {ord.utrNumber
                            ? ` · Updated: ${new Date(ord.updatedAt).toLocaleString('en-IN')}`
                            : ''}
                        </p>

                        {ord.proofNote && (
                          <p className="text-[#C7D0DA]">Note: {ord.proofNote}</p>
                        )}
                        {ord.reviewedByEmail && (
                          <p className="text-[#91A1B5]">
                            Reviewed by {ord.reviewedByEmail} at{' '}
                            {new Date(ord.reviewedAt || ord.updatedAt).toLocaleString('en-IN')}
                          </p>
                        )}
                        {ord.rejectionReason && (
                          <p className="text-rose-300 font-semibold">
                            Rejection Reason: {ord.rejectionReason}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {ord.screenshotUrl && (
                          <button
                            type="button"
                            onClick={() => setPreviewScreenshotUrl(ord.screenshotUrl || null)}
                            className="px-3 py-2 rounded-xl bg-[#070B14] border border-[#24364A] hover:border-[#38B6FF] text-[#38B6FF] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View Screenshot</span>
                          </button>
                        )}

                        {canReview && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setOrderActionBusyId(ord.orderId);
                                setError(null);
                                setNotice(null);
                                try {
                                  await apiRequest(
                                    `/api/admin/orders/${encodeURIComponent(ord.orderId)}/approve`,
                                    { method: 'POST' }
                                  );
                                  setNotice(
                                    `Approved order ${ord.orderId} for ${ord.username}. RIVO Official confirmation sent.`
                                  );
                                  await loadModule();
                                } catch (err: any) {
                                  setError(err.message || 'Could not approve order.');
                                } finally {
                                  setOrderActionBusyId(null);
                                }
                              }}
                              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{isBusy ? 'Processing...' : 'Approve'}</span>
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setRejectModalOrder(ord);
                                setRejectReason('UTR could not be verified with bank settlement.');
                              }}
                              className="px-4 py-2 rounded-xl bg-rose-600/85 hover:bg-rose-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Legacy UTR submissions (if any remain) */}
            {payments.length > 0 && (
              <div className="pt-4 border-t border-[#24364A] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#91A1B5]">
                    Legacy Payment Requests ({payments.length})
                  </h3>
                  <input
                    type="search"
                    value={utrSearch}
                    onChange={(e) => setUtrSearch(e.target.value)}
                    placeholder="Filter legacy UTR..."
                    className="h-8 px-3 rounded-lg bg-[#111A28] border border-[#24364A] text-xs font-mono-num text-white"
                  />
                </div>
                {payments.map((pr) => (
                  <div
                    key={pr.id}
                    className="rounded-xl bg-[#0B111C] border border-[#24364A] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-white">
                        UTR: <span className="font-mono-num text-[#38B6FF]">{pr.utrNumber}</span> ·
                        ₹{pr.amountInr} → {pr.coins.toLocaleString('en-IN')} RIVO Coins
                      </p>
                      <p className="text-[#91A1B5]">
                        {pr.username} ({pr.rivoId}) · Status: {pr.status}
                      </p>
                    </div>
                    {pr.status === 'PENDING' && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/admin/payments/${pr.id}/review`, {
                              method: 'POST',
                              body: { decision: 'APPROVE' },
                            });
                            setNotice(`Approved legacy UTR ${pr.utrNumber}.`);
                            void loadModule();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/admin/payments/${pr.id}/review`, {
                              method: 'POST',
                              body: {
                                decision: 'REJECT',
                                rejectionReason: 'UTR did not reconcile.',
                              },
                            });
                            setNotice(`Rejected legacy UTR ${pr.utrNumber}.`);
                            void loadModule();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-rose-600/80 text-white font-semibold cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Reject Reason Modal */}
            {rejectModalOrder && (
              <div
                className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
                onClick={() => setRejectModalOrder(null)}
              >
                <form
                  onClick={(e) => e.stopPropagation()}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!rejectReason.trim()) return;
                    setOrderActionBusyId(rejectModalOrder.orderId);
                    setError(null);
                    try {
                      await apiRequest(
                        `/api/admin/orders/${encodeURIComponent(rejectModalOrder.orderId)}/reject`,
                        {
                          method: 'POST',
                          body: { reason: rejectReason.trim() },
                        }
                      );
                      setNotice(
                        `Rejected order ${rejectModalOrder.orderId}. RIVO Official rejection notice sent.`
                      );
                      setRejectModalOrder(null);
                      setRejectReason('');
                      await loadModule();
                    } catch (err: any) {
                      setError(err.message || 'Could not reject order.');
                    } finally {
                      setOrderActionBusyId(null);
                    }
                  }}
                  className="w-full max-w-md rounded-2xl bg-[#0D1627] border border-rose-500/45 p-5 space-y-4 shadow-2xl"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-white">
                      Reject Order {rejectModalOrder.orderId}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setRejectModalOrder(null)}
                      className="text-[#91A1B5] hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-xs text-[#91A1B5]">
                    This reason will be logged in the Audit Log and sent to{' '}
                    <strong className="text-white">{rejectModalOrder.username}</strong> via RIVO
                    Official.
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      'UTR could not be verified with bank settlement.',
                      'Paid amount does not match order amount.',
                      'Screenshot or UTR is invalid or unclear.',
                    ].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setRejectReason(preset)}
                        className="px-2.5 py-1 rounded-lg bg-[#111A28] border border-[#24364A] hover:border-[#38B6FF] text-[11px] text-[#C7D0DA] cursor-pointer"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <textarea
                    required
                    rows={3}
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Enter rejection reason..."
                    className="w-full p-3 rounded-xl bg-[#070B14] border border-[#24364A] text-xs text-white focus:outline-none focus:border-rose-400"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setRejectModalOrder(null)}
                      className="px-4 py-2 rounded-xl bg-[#111A28] border border-[#24364A] text-xs text-[#91A1B5] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={Boolean(orderActionBusyId)}
                      className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                    >
                      Confirm Reject
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Payment Screenshot Lightbox */}
            {previewScreenshotUrl && (
              <div
                className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
                onClick={() => setPreviewScreenshotUrl(null)}
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="max-w-3xl w-full rounded-2xl bg-[#0D1627] border border-[#24364A] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold text-white">Payment Screenshot Proof</p>
                    <button
                      type="button"
                      onClick={() => setPreviewScreenshotUrl(null)}
                      className="w-8 h-8 rounded-full bg-[#111A28] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <img
                    src={previewScreenshotUrl}
                    alt="User payment screenshot"
                    className="max-h-[75vh] w-auto mx-auto rounded-xl border border-[#24364A] object-contain"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* QR PAYMENT METHODS */}
        {module === 'QR' && (
          <div className="grid lg:grid-cols-12 gap-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiRequest('/api/admin/payment-methods', {
                    method: 'POST',
                    body: { name: newPmName, upiId: newPmUpi, payeeName: newPmPayee },
                  });
                  setNewPmName('');
                  setNewPmUpi('');
                  setNewPmPayee('');
                  setNotice('Added new UPI QR payment method.');
                  void loadModule();
                } catch (err: any) {
                  setError(err.message);
                }
              }}
              className="lg:col-span-5 rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-3 h-fit"
            >
              <h2 className="text-sm font-semibold">Add Indian UPI Merchant QR</h2>
              <input
                type="text"
                required
                value={newPmName}
                onChange={(e) => setNewPmName(e.target.value)}
                placeholder="Display Name (e.g. RIVO HDFC UPI)"
                className="w-full h-10 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-xs text-white"
              />
              <input
                type="text"
                required
                value={newPmUpi}
                onChange={(e) => setNewPmUpi(e.target.value)}
                placeholder="Merchant UPI ID (e.g. rivo.pay@hdfcbank)"
                className="w-full h-10 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-xs font-mono-num text-white"
              />
              <input
                type="text"
                required
                value={newPmPayee}
                onChange={(e) => setNewPmPayee(e.target.value)}
                placeholder="Registered Payee Name"
                className="w-full h-10 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-xs text-white"
              />
              <button
                type="submit"
                className="w-full min-h-[40px] rounded-lg rivo-electric-gradient text-white text-xs font-semibold cursor-pointer"
              >
                Save UPI Payment Method
              </button>
            </form>

            <div className="lg:col-span-7 space-y-3">
              {paymentMethods.map((pm) => {
                const isEditing = editingPmId === pm.id;
                return (
                  <div
                    key={pm.id}
                    className="rounded-xl bg-[#111A28] border border-[#24364A] p-4 space-y-3 text-xs"
                  >
                    {!isEditing ? (
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white">{pm.name}</p>
                          <p className="font-mono-num text-[#38B6FF] break-all">{pm.upiId}</p>
                          <p className="text-[#91A1B5]">Payee: {pm.payeeName}</p>
                          {pm.qrNote && <p className="text-[#91A1B5] mt-0.5">Note: {pm.qrNote}</p>}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPmId(pm.id);
                              setEditPmDraft({
                                name: pm.name || '',
                                upiId: pm.upiId || '',
                                payeeName: pm.payeeName || '',
                                qrNote: pm.qrNote || '',
                              });
                            }}
                            className="px-3 py-2 rounded-lg bg-[#070A10] border border-[#24364A] text-[#C7D0DA] hover:text-white inline-flex items-center gap-1 font-semibold cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiRequest(`/api/admin/payment-methods/${pm.id}`, {
                                  method: 'PATCH',
                                  body: { isActive: !pm.isActive },
                                });
                                setNotice(`Payment method ${pm.isActive ? 'disabled' : 'enabled'}.`);
                                void loadModule();
                              } catch (err: any) {
                                setError(err.message);
                              }
                            }}
                            className={`px-3 py-2 rounded-lg border font-semibold cursor-pointer ${
                              pm.isActive
                                ? 'border-emerald-500/40 text-emerald-300'
                                : 'border-[#24364A] text-[#91A1B5]'
                            }`}
                          >
                            {pm.isActive ? 'Active (Disable)' : 'Disabled (Enable)'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDialog({
                                title: 'Delete Payment Method',
                                description: `Delete "${pm.name}" (${pm.upiId}) from UPI payment options?`,
                                confirmLabel: 'Delete Method',
                                tone: 'danger',
                                onConfirm: async () => {
                                  await apiRequest(`/api/admin/payment-methods/${pm.id}`, {
                                    method: 'DELETE',
                                  });
                                  setNotice(`Deleted payment method "${pm.name}".`);
                                  await loadModule();
                                },
                              })
                            }
                            aria-label={`Delete ${pm.name}`}
                            className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/35 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          try {
                            await apiRequest(`/api/admin/payment-methods/${pm.id}`, {
                              method: 'PATCH',
                              body: editPmDraft,
                            });
                            setEditingPmId(null);
                            setNotice('Updated UPI payment method details.');
                            void loadModule();
                          } catch (err: any) {
                            setError(err.message);
                          }
                        }}
                        className="grid sm:grid-cols-2 gap-2.5"
                      >
                        <input
                          type="text"
                          required
                          value={editPmDraft.name}
                          onChange={(e) => setEditPmDraft((d) => ({ ...d, name: e.target.value }))}
                          placeholder="Display Name"
                          className="h-9 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-white"
                        />
                        <input
                          type="text"
                          required
                          value={editPmDraft.upiId}
                          onChange={(e) => setEditPmDraft((d) => ({ ...d, upiId: e.target.value }))}
                          placeholder="UPI ID (name@bank)"
                          className="h-9 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-white font-mono-num"
                        />
                        <input
                          type="text"
                          required
                          value={editPmDraft.payeeName}
                          onChange={(e) =>
                            setEditPmDraft((d) => ({ ...d, payeeName: e.target.value }))
                          }
                          placeholder="Payee Name"
                          className="h-9 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-white"
                        />
                        <input
                          type="text"
                          value={editPmDraft.qrNote}
                          onChange={(e) => setEditPmDraft((d) => ({ ...d, qrNote: e.target.value }))}
                          placeholder="Optional QR Note"
                          className="h-9 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-white"
                        />
                        <div className="sm:col-span-2 flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingPmId(null)}
                            className="px-3 py-1.5 rounded-lg bg-[#070A10] border border-[#24364A] text-[#91A1B5] cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="px-3.5 py-1.5 rounded-lg rivo-electric-gradient text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Save className="w-3.5 h-3.5" /> Save Changes
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* MANUAL COIN ADJUSTMENTS (DEDUCT OR ADD WITH REQUIRED REASON + CONFIRM DIALOG) */}
        {module === 'COINS' && (() => {
          const selectedUser = users.find((u) => u.uid === coinTargetUid) || null;
          const absAmount = Math.max(0, Math.floor(Math.abs(Number(coinAmount) || 0)));
          const currentBal = selectedUser?.walletBalance ?? 0;
          const projectedBal =
            coinMode === 'DEDUCT' ? currentBal - absAmount : currentBal + absAmount;
          const wouldGoNegative = Boolean(selectedUser) && projectedBal < 0;

          return (
            <div className="grid lg:grid-cols-12 gap-6">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setError(null);
                  if (!selectedUser) {
                    setError('Select a user first.');
                    return;
                  }
                  if (absAmount <= 0) {
                    setError('Enter a valid positive coin amount.');
                    return;
                  }
                  if (coinReason.trim().length < 3) {
                    setError('Enter a clear reason (at least 3 characters).');
                    return;
                  }
                  if (wouldGoNegative) {
                    setError('Cannot deduct more than the user current balance (balance cannot go below 0).');
                    return;
                  }
                  openAdjustCoinsModal(
                    {
                      uid: selectedUser.uid,
                      username: selectedUser.username,
                      rivoId: selectedUser.rivoId,
                      currentBalance: currentBal,
                    },
                    coinMode,
                    String(absAmount),
                    coinReason.trim(),
                    true
                  );
                }}
                className="lg:col-span-5 rounded-xl bg-[#111A28] border border-[#24364A] p-6 space-y-4 h-fit"
              >
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <CoinIcon size="sm" />
                  <span>Adjust RIVO Coins (Deduct / Add)</span>
                </h2>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCoinMode('DEDUCT')}
                    className={`h-10 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      coinMode === 'DEDUCT'
                        ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                        : 'bg-[#070A10] border-[#24364A] text-[#91A1B5] hover:text-white'
                    }`}
                  >
                    Deduct Coins
                  </button>
                  <button
                    type="button"
                    onClick={() => setCoinMode('ADD')}
                    className={`h-10 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      coinMode === 'ADD'
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                        : 'bg-[#070A10] border-[#24364A] text-[#91A1B5] hover:text-white'
                    }`}
                  >
                    Add Coins
                  </button>
                </div>

                <select
                  required
                  value={coinTargetUid}
                  onChange={(e) => setCoinTargetUid(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
                >
                  <option value="">Select user...</option>
                  {users.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.username} ({u.rivoId}) — Bal: {(u.walletBalance ?? 0).toLocaleString()}
                    </option>
                  ))}
                </select>

                <div>
                  <label className="block text-[11px] text-[#91A1B5] mb-1">
                    Amount of RIVO Coins to {coinMode === 'DEDUCT' ? 'deduct' : 'add'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={coinAmount}
                    onChange={(e) => setCoinAmount(Math.max(0, Math.floor(Number(e.target.value))))}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm font-mono-num text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-[#91A1B5] mb-1">
                    Reason (required — sent to user & recorded in Audit Log)
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={coinReason}
                    onChange={(e) => setCoinReason(e.target.value)}
                    placeholder={
                      coinMode === 'DEDUCT'
                        ? 'e.g. Chargeback reversal or policy violation adjustment'
                        : 'e.g. Event prize or manual reimbursement'
                    }
                    className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
                  />
                </div>

                {selectedUser && (
                  <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-3 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <p className="text-[10px] text-[#91A1B5]">Current balance</p>
                      <p className="font-mono-num font-bold text-[#F5C542] mt-0.5">
                        {currentBal.toLocaleString()} coins
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[#91A1B5]">New balance</p>
                      <p
                        className={`font-mono-num font-bold mt-0.5 ${
                          wouldGoNegative ? 'text-rose-400' : 'text-emerald-300'
                        }`}
                      >
                        {projectedBal.toLocaleString()} coins
                      </p>
                    </div>
                  </div>
                )}

                {wouldGoNegative && (
                  <p className="text-xs text-rose-300">
                    Deduction exceeds user&apos;s balance. Balance cannot drop below 0.
                  </p>
                )}

                <button
                  type="submit"
                  disabled={!selectedUser || absAmount <= 0 || coinReason.trim().length < 3 || wouldGoNegative}
                  className="min-h-[44px] px-6 rounded-xl rivo-electric-gradient text-white text-xs font-semibold cursor-pointer disabled:opacity-45"
                >
                  Review &amp; Confirm {coinMode === 'DEDUCT' ? 'Deduction' : 'Addition'}
                </button>
              </form>

              {/* Real DB Coin Transaction Ledger */}
              <div className="lg:col-span-7 rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-white">Coin Transaction Ledger</h2>
                    <p className="text-[#91A1B5]">
                      Live wallet credits, deductions, recharges, and gift transactions from database.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="search"
                      value={coinLedgerQuery}
                      onChange={(e) => setCoinLedgerQuery(e.target.value)}
                      placeholder="Filter user, ID, reference..."
                      className="h-9 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-white w-48"
                    />
                    <select
                      value={coinLedgerType}
                      onChange={(e) => setCoinLedgerType(e.target.value)}
                      className="h-9 px-2.5 rounded-lg bg-[#070A10] border border-[#24364A] text-white"
                    >
                      <option value="ALL">All Types</option>
                      <option value="ADMIN_ADJUSTMENT">Admin Adjustment</option>
                      <option value="RECHARGE">Recharge</option>
                      <option value="GIFT_SENT">Gift Sent</option>
                      <option value="GIFT_RECEIVED">Gift Received</option>
                      <option value="GAME_ENTRY">Game Entry</option>
                      <option value="GAME_PRIZE">Game Prize</option>
                      <option value="DAILY_REWARD">Daily Reward</option>
                    </select>
                  </div>
                </div>

                {coinLedgerEntries.length === 0 ? (
                  <p className="text-[#91A1B5] py-6 text-center">No coin transactions match the filter.</p>
                ) : (
                  <div className="divide-y divide-[#24364A]/60 max-h-[480px] overflow-y-auto pr-1">
                    {coinLedgerEntries.map((entry) => (
                      <div key={entry.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-white font-semibold truncate">
                            {entry.username}{' '}
                            {entry.rivoId ? <span className="font-mono-num text-[#38B6FF]">({entry.rivoId})</span> : null}
                          </p>
                          <p className="text-[#C7D0DA] truncate">{entry.description}</p>
                          <p className="font-mono-num text-[10px] text-[#91A1B5]">
                            {entry.type} · Bal: {Number(entry.balanceAfter || 0).toLocaleString()} ·{' '}
                            {new Date(entry.time).toLocaleString()}
                          </p>
                        </div>
                        <span
                          className={`font-mono-num font-bold shrink-0 ${
                            Number(entry.amount) >= 0 ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {Number(entry.amount) >= 0 ? '+' : ''}
                          {Number(entry.amount || 0).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* GIFT STORE MANAGEMENT, CATALOGUE EDITOR & APPROVALS */}
        {module === 'GIFTS' && <AdminGiftManagement adminRole={adminRole} />}

        {/* COMMUNITY GIFT REVIEW QUEUE */}
        {module === 'GIFT_REVIEW' && <AdminCommunityGiftReview adminRole={adminRole} />}

        {/* PROFILE BATCHES MANAGEMENT & PERMISSIONS */}
        {module === 'BATCHES' && <AdminBatchManagement adminRole={adminRole} />}

        {/* COLLECTIBLE EVENT BADGES — GRANT BADGE */}
        {module === 'GRANT_BADGE' && <AdminGrantEventBadge adminRole={adminRole} />}

        {/* VIP CONFIG & VIP SUBSCRIPTION PAYMENTS */}
        {module === 'VIP' && (
          <div className="space-y-6">
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {vipTiers.map((t) => (
                <div key={t.level} className="rounded-xl bg-[#111A28] border border-[#24364A] p-4 space-y-2.5 text-xs">
                  <div className="flex items-center gap-2.5 overflow-visible">
                    <RivoVipBadge level={t.level} size="sm" />
                    <p className="text-sm font-semibold text-white">VIP {t.level} · {t.name}</p>
                  </div>
                  <p className="font-mono-num text-[#91A1B5]">
                    Min Points: {t.minPoints.toLocaleString()} ·{' '}
                    {t.packagePriceCoins ? `${t.packagePriceCoins.toLocaleString()} coins` : 'INR Subscription'}
                  </p>
                  <p className="text-[#38B6FF]">Entrance: {t.entranceType}</p>
                  {adminRole === 'SUPER_ADMIN' && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="number"
                        min={1}
                        value={vipTierPointDrafts[t.level] ?? String(t.minPoints)}
                        onChange={(e) =>
                          setVipTierPointDrafts((prev) => ({ ...prev, [t.level]: e.target.value }))
                        }
                        className="w-full h-9 px-2.5 rounded-lg bg-[#070A10] border border-[#24364A] text-white font-mono-num"
                      />
                      <button
                        type="button"
                        disabled={vipActionBusyId === `tier_${t.level}`}
                        onClick={async () => {
                          const pts = Math.round(Number(vipTierPointDrafts[t.level]));
                          if (!Number.isFinite(pts) || pts <= 0) {
                            setError('Enter a valid positive Min Points threshold.');
                            return;
                          }
                          setVipActionBusyId(`tier_${t.level}`);
                          try {
                            await apiRequest(`/api/admin/vip-config/${t.level}`, {
                              method: 'PATCH',
                              body: { minPoints: pts },
                            });
                            setNotice(`Updated VIP ${t.level} Min Points to ${pts.toLocaleString()}.`);
                            void loadModule();
                          } catch (err: any) {
                            setError(err.message);
                          } finally {
                            setVipActionBusyId(null);
                          }
                        }}
                        className="h-9 px-3 rounded-lg bg-[#087FFF] hover:bg-[#1E90FF] text-white font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        Save
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-white">INR VIP Subscription Payments</h2>
                  <p className="text-[#91A1B5]">
                    Verify pending UPI/UTR VIP membership orders and activate subscriptions.
                  </p>
                </div>
                <input
                  type="search"
                  value={vipPaymentSearch}
                  onChange={(e) => setVipPaymentSearch(e.target.value)}
                  placeholder="Search UTR, username, or RIVO ID..."
                  className="h-9 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-white w-full sm:w-64"
                />
              </div>

              {vipPayments.length === 0 ? (
                <p className="text-[#91A1B5]">No VIP payment requests found.</p>
              ) : (
                <div className="space-y-2.5">
                  {vipPayments.map((vp) => (
                    <div
                      key={vp.id}
                      className="rounded-xl bg-[#070A10] border border-[#24364A] p-3.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <p className="font-semibold text-white">
                          {vp.username} ({vp.rivoId}) · {vp.planLabel || vp.planId} · ₹{vp.amountInr}
                        </p>
                        <p className="font-mono-num text-[#91A1B5] break-all">
                          UTR/Order: {vp.utrNumber || vp.gatewayOrderId || vp.id} · Status:{' '}
                          <span
                            className={
                              vp.status === 'APPROVED'
                                ? 'text-emerald-300 font-bold'
                                : vp.status === 'REJECTED'
                                  ? 'text-rose-300 font-bold'
                                  : 'text-amber-300 font-bold'
                            }
                          >
                            {vp.status}
                          </span>
                        </p>
                      </div>
                      {vp.status === 'PENDING' && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={vipActionBusyId === vp.id}
                            onClick={async () => {
                              setVipActionBusyId(vp.id);
                              try {
                                await apiRequest(`/api/admin/vip/payments/${vp.id}/review`, {
                                  method: 'POST',
                                  body: { decision: 'APPROVE' },
                                });
                                setNotice(`Approved VIP subscription for ${vp.username}.`);
                                void loadModule();
                              } catch (err: any) {
                                setError(err.message);
                              } finally {
                                setVipActionBusyId(null);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Approve VIP
                          </button>
                          <button
                            type="button"
                            disabled={vipActionBusyId === vp.id}
                            onClick={async () => {
                              setVipActionBusyId(vp.id);
                              try {
                                await apiRequest(`/api/admin/vip/payments/${vp.id}/review`, {
                                  method: 'POST',
                                  body: { decision: 'REJECT', rejectionReason: 'Invalid or unverified UTR' },
                                });
                                setNotice(`Rejected VIP payment for ${vp.username}.`);
                                void loadModule();
                              } catch (err: any) {
                                setError(err.message);
                              } finally {
                                setVipActionBusyId(null);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* CHARM ADJUSTMENT & MULTI-CATEGORY RANKINGS */}
        {module === 'RANKINGS' && (
          <div className="grid lg:grid-cols-12 gap-6 text-xs">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setError(null);
                const parsed = Math.round(Number(charmAdjustAmount));
                if (!charmAdjustUid || !Number.isFinite(parsed) || parsed <= 0) {
                  setError('Select a user and enter a valid positive charm amount.');
                  return;
                }
                if (charmAdjustReason.trim().length < 3) {
                  setError('Enter a reason (minimum 3 characters).');
                  return;
                }
                const signed = charmAdjustMode === 'DEDUCT' ? -parsed : parsed;
                setCharmAdjustBusy(true);
                try {
                  const res = await apiRequest<{ user: { username: string; charmPoints: number; charmLevel: number } }>(
                    '/api/admin/charm/adjust',
                    {
                      method: 'POST',
                      body: {
                        targetUid: charmAdjustUid,
                        amount: signed,
                        reason: charmAdjustReason.trim(),
                      },
                    }
                  );
                  setNotice(
                    `Updated ${res.user.username} Charm to ${res.user.charmPoints.toLocaleString()} (Level ${res.user.charmLevel}).`
                  );
                  setCharmAdjustReason('');
                  void loadModule();
                } catch (err: any) {
                  setError(err.message || 'Unable to adjust charm points.');
                } finally {
                  setCharmAdjustBusy(false);
                }
              }}
              className="lg:col-span-5 rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-3 h-fit"
            >
              <h2 className="text-sm font-semibold text-white">Adjust User Charm Points</h2>
              <p className="text-[#91A1B5]">
                Recalculates Charm Level &amp; Badge tier automatically and logs to the immutable audit trail.
              </p>
              <select
                required
                value={charmAdjustUid}
                onChange={(e) => setCharmAdjustUid(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-white"
              >
                <option value="">Select user...</option>
                {users.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.username} ({u.rivoId}) — Charm: {(u.charmPoints ?? 0).toLocaleString()}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCharmAdjustMode('ADD')}
                  className={`h-9 rounded-lg font-semibold border cursor-pointer ${
                    charmAdjustMode === 'ADD'
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                      : 'bg-[#070A10] border-[#24364A] text-[#91A1B5]'
                  }`}
                >
                  + Add Charm
                </button>
                <button
                  type="button"
                  onClick={() => setCharmAdjustMode('DEDUCT')}
                  className={`h-9 rounded-lg font-semibold border cursor-pointer ${
                    charmAdjustMode === 'DEDUCT'
                      ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                      : 'bg-[#070A10] border-[#24364A] text-[#91A1B5]'
                  }`}
                >
                  - Deduct Charm
                </button>
              </div>
              <input
                type="number"
                min={1}
                required
                value={charmAdjustAmount}
                onChange={(e) => setCharmAdjustAmount(e.target.value)}
                placeholder="Charm points amount"
                className="w-full h-10 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-white font-mono-num"
              />
              <input
                type="text"
                required
                value={charmAdjustReason}
                onChange={(e) => setCharmAdjustReason(e.target.value)}
                placeholder="Audit reason (e.g. Event prize / abuse rollback)"
                className="w-full h-10 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-white"
              />
              <button
                type="submit"
                disabled={charmAdjustBusy}
                className="w-full min-h-[40px] rounded-lg rivo-electric-gradient text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                {charmAdjustBusy ? 'Applying...' : 'Apply Charm Adjustment'}
              </button>
            </form>

            <div className="lg:col-span-7 rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">Live Rankings Inspector</h2>
                <div className="flex flex-wrap gap-2">
                  {(adminRole === 'SUPER_ADMIN' || adminRole === 'ADMIN') && (
                    <button
                      type="button"
                      disabled={recomputingRankings}
                      onClick={async () => {
                        setRecomputingRankings(true);
                        setError(null);
                        try {
                          const res = await apiRequest<{ usersSynced: number }>(
                            '/api/admin/rankings/recompute',
                            { method: 'POST' }
                          );
                          setNotice(`Recomputed charm/VIP tiers and refreshed rankings for ${res.usersSynced} real users.`);
                          void loadModule();
                        } catch (err: any) {
                          setError(err.message || 'Unable to recompute rankings.');
                        } finally {
                          setRecomputingRankings(false);
                        }
                      }}
                      className="h-9 px-3 rounded-lg bg-[#087FFF]/15 hover:bg-[#087FFF]/25 border border-[#38B6FF]/45 text-[#38B6FF] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {recomputingRankings ? 'Recomputing...' : 'Recompute Rankings'}
                    </button>
                  )}
                  <select
                    value={rankingCategory}
                    onChange={(e) => setRankingCategory(e.target.value as any)}
                    className="h-9 px-2.5 rounded-lg bg-[#070A10] border border-[#24364A] text-white"
                  >
                    <option value="CHARM">Charm</option>
                    <option value="VIP">VIP Level</option>
                    <option value="USER_LEVEL">User Level</option>
                    <option value="GIFT_CONTRIBUTION">Gift Senders</option>
                    <option value="ROOM">Rooms</option>
                    <option value="FAMILY">Families</option>
                    <option value="BFF">BFF Bonds</option>
                  </select>
                  <select
                    value={rankingPeriod}
                    onChange={(e) => setRankingPeriod(e.target.value as any)}
                    className="h-9 px-2.5 rounded-lg bg-[#070A10] border border-[#24364A] text-white"
                  >
                    <option value="ALL_TIME">All Time</option>
                    <option value="MONTH">This Month</option>
                    <option value="WEEK">This Week</option>
                    <option value="TODAY">Today</option>
                  </select>
                </div>
              </div>
              {rankings.length === 0 ? (
                <p className="text-[#91A1B5]">No verified entries recorded for this filter yet.</p>
              ) : (
                <div className="divide-y divide-[#24364A]/60 max-h-[520px] overflow-y-auto pr-1">
                  {rankings.map((r, idx) => (
                    <div key={`${r.entityId || 'rank'}_${idx}`} className="flex items-center justify-between gap-2 py-2">
                      <span className="truncate">
                        #{r.rank} <span className="text-white font-semibold">{r.name}</span>{' '}
                        <span className="text-[#91A1B5]">({r.subtitle})</span>
                      </span>
                      <span className="font-mono-num text-[#38B6FF] font-semibold shrink-0">
                        {r.score.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ROOMS & CONFIGURABLE ADVANCED LEVEL 1-10 THRESHOLDS */}
        {module === 'ROOMS' && (
          <div className="space-y-6">
            {/* Super Admin Configurable Room Level 1-10 Thresholds */}
            {adminRole === 'SUPER_ADMIN' && roomLevelConfig.length > 0 && (
              <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    Room Level Thresholds (Levels 1–10+ · Progressive Forever)
                  </h2>
                  <p className="text-xs text-[#91A1B5] mt-0.5">
                    Defaults: Lv.2 = 20,000 Pts, Lv.3 = 50,000 Pts (+30,000), continuing automatically by +10,000 Pts/level past Lv.10.
                  </p>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  {roomLevelConfig.map((cfg) => (
                    <div
                      key={cfg.level}
                      className="rounded-xl bg-[#070A10] border border-[#24364A] p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2 overflow-visible">
                        <span className="font-semibold text-white inline-flex items-center gap-2">
                          <RivoRoomLevelBadge roomType="ADVANCED" level={cfg.level} size="sm" />
                          <span>Level {cfg.level}</span>
                        </span>
                        <span className="font-mono-num text-[11px] text-[#38B6FF]">
                          {cfg.maxAdmins}A · {cfg.maxCoOwners}CO
                        </span>
                      </div>
                      {cfg.level === 1 ? (
                        <p className="font-mono-num text-[#91A1B5] py-1.5">0 Pts (Base)</p>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={1}
                            placeholder={`Default: ${getCumulativeRoomPointsForLevel(cfg.level).toLocaleString()}`}
                            value={levelExpDrafts[cfg.level] ?? ''}
                            onChange={(e) =>
                              setLevelExpDrafts((prev) => ({
                                ...prev,
                                [cfg.level]: e.target.value,
                              }))
                            }
                            className="w-full h-9 px-2.5 rounded-lg bg-[#111A28] border border-[#24364A] text-xs text-white font-mono-num"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              setError(null);
                              try {
                                const raw = levelExpDrafts[cfg.level]?.trim();
                                await apiRequest(`/api/admin/room-levels/${cfg.level}`, {
                                  method: 'PATCH',
                                  body: {
                                    requiredExp: raw ? Number(raw) : null,
                                  },
                                });
                                setNotice(`Updated Level ${cfg.level} EXP threshold.`);
                                void loadModule();
                              } catch (err: any) {
                                setError(err.message);
                              }
                            }}
                            className="h-9 px-2.5 rounded-lg rivo-electric-gradient text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Active & Permanent Voice Rooms */}
            <div className="space-y-3">
              {rooms.length === 0 ? (
                <p className="text-sm text-[#91A1B5]">No voice rooms created yet.</p>
              ) : (
                rooms.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-xl bg-[#111A28] border border-[#24364A] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap overflow-visible">
                        <RivoRoomLevelBadge roomType={r.roomType} level={r.roomLevel} size="sm" />
                        <p className="text-sm font-semibold text-white">
                          {r.title} ({r.permanentRoomId || `#${r.roomCode}`}) ·{' '}
                          <span className="text-[#38B6FF]">
                            {r.roomType === 'ADVANCED'
                              ? `PERMANENT Lv.${r.roomLevel}`
                              : `TEMPORARY Lv.${Math.max(1, r.roomLevel || 1)}`}
                          </span>{' '}
                          · {r.status}
                        </p>
                      </div>
                      <p className="text-[#91A1B5]">
                        Owner: {r.ownerName} · {r.participants.length} online · 10 seats · Partner Seat:{' '}
                        {r.partnerSeatEnabled ? 'ON' : 'OFF'} · Points:{' '}
                        <strong className="text-white font-mono-num">
                          {(r.roomLevelPoints ?? r.roomXp ?? 0).toLocaleString()}
                        </strong>
                        {r.roomType === 'ADVANCED' && (
                          <>
                            {' '}
                            · Pending Hourly:{' '}
                            <strong className="text-[#38B6FF] font-mono-num">
                              {(r.expState?.pendingHourlyExp ?? 0).toLocaleString()}
                            </strong>{' '}
                            · Today Awarded:{' '}
                            <strong className="font-mono-num">
                              {(r.expState?.dailyAwardedExp ?? 0).toLocaleString()}
                            </strong>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {r.roomType === 'ADVANCED' && adminRole === 'SUPER_ADMIN' && (
                        <button
                          type="button"
                          onClick={async () => {
                            setError(null);
                            try {
                              const out = await apiRequest<{ totalAwarded: number }>(
                                `/api/admin/rooms/${r.id}/settle-exp`,
                                { method: 'POST' }
                              );
                              setNotice(
                                `Settled hourly EXP for ${r.title} (+${out.totalAwarded.toLocaleString()} EXP awarded).`
                              );
                              void loadModule();
                            } catch (err: any) {
                              setError(err.message);
                            }
                          }}
                          className="px-3 py-2 rounded-lg bg-[#087FFF]/20 border border-[#087FFF]/40 text-[#38B6FF] font-semibold cursor-pointer"
                        >
                          Settle Hourly EXP
                        </button>
                      )}
                      {r.status === 'OPEN' && (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDialog({
                              title: 'Force Close Voice Room',
                              description: `Force closing "${r.title}" (#${r.roomCode}) will immediately disconnect all seated and listening users.`,
                              confirmLabel: 'Force Close Room',
                              tone: 'danger',
                              onConfirm: async () => {
                                await apiRequest(`/api/admin/rooms/${r.id}/close`, {
                                  method: 'POST',
                                });
                                setNotice(`Closed room ${r.title}.`);
                                void loadModule();
                              },
                            });
                          }}
                          className="px-3.5 py-2 rounded-lg bg-red-600/80 text-white font-semibold cursor-pointer"
                        >
                          Force Close
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* GAMES */}
        {module === 'GAMES' && (
          <div className="space-y-5 text-xs">
            {/* Funded Reward Pool & Coin Entry Modes Config */}
            {gamesData.gameConfig && (
              <div className="grid lg:grid-cols-12 gap-5">
                <div className="lg:col-span-5 rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-3 h-fit">
                  <h2 className="text-sm font-semibold text-white">
                    Platform Game Reward Pool Reserve
                  </h2>
                  <p className="text-2xl font-display font-black font-mono-num tabular-nums text-[#F5C542] flex items-center gap-2">
                    <CoinIcon size="md" />
                    <span>{gamesData.gameConfig.platformRewardPoolBalance.toLocaleString()} Coins</span>
                  </p>
                  <p className="text-[11px] text-[#91A1B5]">
                    All game prizes above collected player entry pots are strictly funded from this pool. Matches cannot start if reserve is insufficient.
                  </p>
                  <div className="flex gap-2 pt-1">
                    <input
                      type="number"
                      min={100}
                      step={1000}
                      value={poolFundAmount}
                      onChange={(e) => setPoolFundAmount(Number(e.target.value))}
                      className="flex-1 h-10 px-3 rounded-lg bg-[#070A10] border border-[#24364A] font-mono-num text-white"
                    />
                    <button
                      type="button"
                      disabled={savingGameCfg || !canEditGamesConfig}
                      onClick={async () => {
                        setSavingGameCfg(true);
                        setError(null);
                        try {
                          await apiRequest('/api/admin/games/pool/fund', {
                            method: 'POST',
                            body: { amount: poolFundAmount },
                          });
                          setNotice(`Added ${poolFundAmount.toLocaleString()} coins to Game Reward Pool.`);
                          await loadModule();
                        } catch (err: any) {
                          setError(err.message || 'Could not fund reward pool.');
                        } finally {
                          setSavingGameCfg(false);
                        }
                      }}
                      className="h-10 px-4 rounded-lg rivo-electric-gradient text-white font-bold cursor-pointer disabled:opacity-50"
                    >
                      + Fund Pool
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-7 rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-white">
                      Configurable Coin Entry &amp; Prize Modes
                    </h2>
                    {canEditGamesConfig && (
                      <button
                        type="button"
                        disabled={savingGameCfg}
                        onClick={async () => {
                          if (!gamesData.gameConfig) return;
                          setSavingGameCfg(true);
                          setError(null);
                          try {
                            await apiRequest('/api/admin/games/config', {
                              method: 'PATCH',
                              body: {
                                entryModes: gamesData.gameConfig.entryModes,
                                gameRules: gamesData.gameConfig.gameRules,
                                voiceChatGlobalEnabled: gamesData.gameConfig.voiceChatGlobalEnabled ?? true,
                              },
                            });
                            setNotice('Game Center coin modes and central game rules saved.');
                            await loadModule();
                          } catch (err: any) {
                            setError(err.message || 'Could not save game configuration.');
                          } finally {
                            setSavingGameCfg(false);
                          }
                        }}
                        className="h-9 px-4 rounded-lg bg-gradient-to-r from-[#F5C451] to-[#D97706] text-[#140B02] font-extrabold cursor-pointer disabled:opacity-50"
                      >
                        {savingGameCfg ? 'Saving...' : 'Save Modes & Rules'}
                      </button>
                    )}
                  </div>

                  <div className="space-y-2">
                    {gamesData.gameConfig.entryModes.map((m, idx) => (
                      <div
                        key={m.id || `mode_${idx}`}
                        className="rounded-lg bg-[#070A10] border border-[#24364A] p-2.5 grid grid-cols-12 gap-2 items-center"
                      >
                        <label className="col-span-3 flex items-center gap-2 font-semibold text-white">
                          <input
                            type="checkbox"
                            disabled={!canEditGamesConfig}
                            checked={m.enabled}
                            onChange={(e) => {
                              const next = [...gamesData.gameConfig!.entryModes];
                              next[idx] = { ...m, enabled: e.target.checked };
                              setGamesData((prev) => ({
                                ...prev,
                                gameConfig: prev.gameConfig
                                  ? { ...prev.gameConfig, entryModes: next }
                                  : undefined,
                              }));
                            }}
                          />
                          <span className="truncate">{m.id || (m.entryFeeCoins === 0 ? 'mode_free' : `mode_${m.entryFeeCoins}`)}</span>
                        </label>
                        <div className="col-span-4">
                          <span className="text-[10px] text-[#91A1B5] block">Entry Coins</span>
                          <input
                            type="number"
                            min={0}
                            disabled={!canEditGamesConfig}
                            value={m.entryFeeCoins}
                            onChange={(e) => {
                              const next = [...gamesData.gameConfig!.entryModes];
                              next[idx] = { ...m, entryFeeCoins: Math.max(0, Number(e.target.value)) };
                              setGamesData((prev) => ({
                                ...prev,
                                gameConfig: prev.gameConfig
                                  ? { ...prev.gameConfig, entryModes: next }
                                  : undefined,
                              }));
                            }}
                            className="w-full h-8 px-2 rounded bg-[#111A28] border border-[#24364A] font-mono-num text-white"
                          />
                        </div>
                        <div className="col-span-5">
                          <span className="text-[10px] text-[#91A1B5] block">Winning Prize Coins</span>
                          <input
                            type="number"
                            min={0}
                            disabled={!canEditGamesConfig}
                            value={m.winningPrizeCoins}
                            onChange={(e) => {
                              const next = [...gamesData.gameConfig!.entryModes];
                              next[idx] = {
                                ...m,
                                winningPrizeCoins: Math.max(0, Number(e.target.value)),
                              };
                              setGamesData((prev) => ({
                                ...prev,
                                gameConfig: prev.gameConfig
                                  ? { ...prev.gameConfig, entryModes: next }
                                  : undefined,
                              }));
                            }}
                            className="w-full h-8 px-2 rounded bg-[#111A28] border border-[#24364A] font-mono-num text-[#F5C451]"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Central Per-Game Rules Config */}
            {gamesData.gameConfig && (
              <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      Central Game Rules (Enable, Players, Timers &amp; Pause Policy)
                    </h2>
                    <p className="text-[11px] text-[#91A1B5]">
                      Rules saved here apply immediately to all new rooms, quick matches, and active timers.
                    </p>
                  </div>
                </div>
                <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {PLAY_TOGETHER_GAMES.map((gameMeta) => {
                    const rule =
                      gamesData.gameConfig?.gameRules?.[gameMeta.id] ||
                      DEFAULT_CENTRAL_GAME_RULES[gameMeta.id];
                    const updateRule = (patch: Partial<GamePerTitleRuleConfig>) => {
                      setGamesData((prev) => {
                        if (!prev.gameConfig) return prev;
                        const current =
                          prev.gameConfig.gameRules?.[gameMeta.id] ||
                          DEFAULT_CENTRAL_GAME_RULES[gameMeta.id];
                        return {
                          ...prev,
                          gameConfig: {
                            ...prev.gameConfig,
                            gameRules: {
                              ...(prev.gameConfig.gameRules || {}),
                              [gameMeta.id]: { ...current, ...patch },
                            },
                          },
                        };
                      });
                    };
                    return (
                      <div
                        key={gameMeta.id}
                        className="rounded-lg bg-[#070A10] border border-[#24364A] p-3 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white truncate">{gameMeta.name}</span>
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#C7D0DA] cursor-pointer">
                            <input
                              type="checkbox"
                              disabled={!canEditGamesConfig}
                              checked={rule.enabled}
                              onChange={(e) => updateRule({ enabled: e.target.checked })}
                            />
                            <span>Enabled</span>
                          </label>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                          <label className="space-y-1 text-[#91A1B5]">
                            <span>Min Plr</span>
                            <input
                              type="number"
                              min={1}
                              max={8}
                              disabled={!canEditGamesConfig}
                              value={rule.minPlayers}
                              onChange={(e) =>
                                updateRule({ minPlayers: Math.max(1, Number(e.target.value) || 1) })
                              }
                              className="w-full h-7 px-1.5 rounded bg-[#111A28] border border-[#24364A] text-white font-mono-num"
                            />
                          </label>
                          <label className="space-y-1 text-[#91A1B5]">
                            <span>Max Plr</span>
                            <input
                              type="number"
                              min={rule.minPlayers}
                              max={16}
                              disabled={!canEditGamesConfig}
                              value={rule.maxPlayers}
                              onChange={(e) =>
                                updateRule({
                                  maxPlayers: Math.max(rule.minPlayers, Number(e.target.value) || rule.minPlayers),
                                })
                              }
                              className="w-full h-7 px-1.5 rounded bg-[#111A28] border border-[#24364A] text-white font-mono-num"
                            />
                          </label>
                          <label className="space-y-1 text-[#91A1B5]">
                            <span>Turn (s)</span>
                            <input
                              type="number"
                              min={5}
                              max={120}
                              disabled={!canEditGamesConfig}
                              value={rule.turnTimeoutSec}
                              onChange={(e) =>
                                updateRule({ turnTimeoutSec: Math.max(5, Number(e.target.value) || 15) })
                              }
                              className="w-full h-7 px-1.5 rounded bg-[#111A28] border border-[#24364A] text-white font-mono-num"
                            />
                          </label>
                        </div>
                        <div className="flex flex-wrap gap-3 text-[11px] text-[#91A1B5]">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              disabled={!canEditGamesConfig}
                              checked={rule.pauseAllowed}
                              onChange={(e) => updateRule({ pauseAllowed: e.target.checked })}
                            />
                            <span>Pause/Resume</span>
                          </label>
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              disabled={!canEditGamesConfig}
                              checked={rule.voiceEnabled ?? true}
                              onChange={(e) => updateRule({ voiceEnabled: e.target.checked })}
                            />
                            <span>Voice Chat</span>
                          </label>
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              disabled={!canEditGamesConfig}
                              checked={(rule as GamePerTitleRuleConfig).defaultVisibility === 'PRIVATE'}
                              onChange={(e) =>
                                updateRule({ defaultVisibility: e.target.checked ? 'PRIVATE' : 'PUBLIC' })
                              }
                            />
                            <span>Private Default</span>
                          </label>
                        </div>
                        <label className="flex items-center justify-between text-[10px] text-[#91A1B5]">
                          <span>Max Match Duration (s)</span>
                          <input
                            type="number"
                            min={60}
                            max={3600}
                            step={60}
                            disabled={!canEditGamesConfig}
                            value={rule.matchDurationSec ?? 600}
                            onChange={(e) =>
                              updateRule({
                                matchDurationSec: Math.max(60, Math.min(3600, Number(e.target.value) || 600)),
                              })
                            }
                            className="w-20 h-7 px-1.5 rounded bg-[#111A28] border border-[#24364A] text-white font-mono-num"
                          />
                        </label>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Live Game Rooms Monitor + Force Cancel */}
            <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">
                  Live &amp; Recent Game Rooms ({gamesData.liveGameRooms.length})
                </h2>
              </div>
              {gamesData.liveGameRooms.length === 0 ? (
                <p className="text-[#91A1B5]">No active or recent multiplayer game rooms.</p>
              ) : (
                <div className="space-y-2">
                  {gamesData.liveGameRooms.slice(0, 40).map((gr: any) => (
                    <div
                      key={gr.id}
                      className="rounded-lg bg-[#070A10] border border-[#24364A] p-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5">
                        <p className="font-semibold text-white">
                          {gr.title || gr.gameId} <span className="font-mono-num text-[#38B6FF]">#{gr.roomCode}</span> ·{' '}
                          <span className="text-amber-300">{gr.status}</span>
                          {gr.isPaused ? ' (PAUSED)' : ''}
                        </p>
                        <p className="text-[11px] text-[#91A1B5] font-mono-num">
                          Players: {gr.playerCount}/{gr.maxPlayers} · Entry: {gr.entryFeeCoins} coins · Escrow:{' '}
                          {gr.totalEscrowCoins} coins {gr.winnerName ? `· Winner: ${gr.winnerName}` : ''}
                        </p>
                      </div>
                      {canModerateUsers && gr.status !== 'FINISHED' && gr.status !== 'CANCELLED' && (
                        <button
                          type="button"
                          disabled={gameRoomCancelBusyId === gr.id}
                          onClick={() => {
                            setConfirmDialog({
                              title: 'Force Cancel Game Room',
                              description: `Force cancelling room #${gr.roomCode} (${gr.title || gr.gameId}) will immediately end the match and refund ${gr.totalEscrowCoins} escrowed coins to players.`,
                              confirmLabel: 'Force Cancel & Refund',
                              tone: 'danger',
                              onConfirm: async () => {
                                setGameRoomCancelBusyId(gr.id);
                                try {
                                  const out = await apiRequest<{ totalRefundedCoins: number }>(
                                    `/api/admin/game-rooms/${encodeURIComponent(gr.id)}/cancel`,
                                    {
                                      method: 'POST',
                                      body: { reason: 'Force cancelled by admin' },
                                    }
                                  );
                                  setNotice(
                                    `Cancelled game room #${gr.roomCode} and refunded ${out.totalRefundedCoins.toLocaleString()} coins.`
                                  );
                                  await loadModule();
                                } finally {
                                  setGameRoomCancelBusyId(null);
                                }
                              },
                            });
                          }}
                          className="px-3 py-1.5 rounded-lg bg-red-600/80 hover:bg-red-600 text-white font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {gameRoomCancelBusyId === gr.id ? 'Cancelling...' : 'Force Cancel'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-3">
              <h2 className="text-sm font-semibold">
                Live Legacy Sessions ({gamesData.sessions.length}) · Recorded Matches ({gamesData.matchHistory.length})
              </h2>
              {gamesData.matchHistory.map((m, idx) => (
                <div key={m.id || `match_${idx}`} className="flex justify-between py-2 border-b border-[#24364A]/60">
                  <span>
                    {m.gameType.toUpperCase()} #{m.roomCode} — Winner: {m.winnerName || 'Draw'}
                    {m.payoutPerWinnerCoins ? ` (+${m.payoutPerWinnerCoins.toLocaleString()} coins)` : ''}
                  </span>
                  <span className="font-mono-num text-[#91A1B5]">
                    {new Date(m.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>

            <GamesAdminSuite
              canEdit={Boolean(canEditGamesConfig)}
              canModerate={Boolean(canModerateUsers)}
              voiceGlobalEnabled={gamesData.gameConfig?.voiceChatGlobalEnabled ?? true}
              onToggleGlobalVoice={async (enabled) => {
                try {
                  await apiRequest('/api/admin/games/config', {
                    method: 'PATCH',
                    body: { voiceChatGlobalEnabled: enabled },
                  });
                  setNotice(`Global game voice chat ${enabled ? 'enabled' : 'disabled'}.`);
                  await loadModule();
                } catch (err: any) {
                  setError(err.message || 'Could not toggle global game voice.');
                }
              }}
              onNotice={(msg) => setNotice(msg)}
              onError={(msg) => setError(msg)}
            />
          </div>
        )}

        {/* EVENTS */}
        {module === 'EVENTS' && (
          <div className="grid lg:grid-cols-12 gap-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiRequest('/api/admin/events', {
                  method: 'POST',
                  body: {
                    title: evtTitle,
                    description: evtDesc,
                    rewardSummary: evtReward,
                    category: 'Official',
                    isFeatured: true,
                  },
                });
                setEvtTitle('');
                setEvtDesc('');
                setEvtReward('');
                setNotice('Published official event.');
                void loadModule();
              }}
              className="lg:col-span-5 rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-3 h-fit"
            >
              <h2 className="text-sm font-semibold">Publish Official Event</h2>
              <input
                type="text"
                required
                value={evtTitle}
                onChange={(e) => setEvtTitle(e.target.value)}
                placeholder="Event title"
                className="w-full h-10 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-xs text-white"
              />
              <textarea
                rows={3}
                required
                value={evtDesc}
                onChange={(e) => setEvtDesc(e.target.value)}
                placeholder="Event description"
                className="w-full p-3 rounded-lg bg-[#070A10] border border-[#24364A] text-xs text-white"
              />
              <input
                type="text"
                value={evtReward}
                onChange={(e) => setEvtReward(e.target.value)}
                placeholder="Reward summary"
                className="w-full h-10 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-xs text-white"
              />
              <button
                type="submit"
                className="w-full min-h-[40px] rounded-lg rivo-electric-gradient text-white text-xs font-semibold cursor-pointer"
              >
                Create Event
              </button>
            </form>

            <div className="lg:col-span-7 space-y-3">
              {events.map((ev) => (
                <div key={ev.id} className="rounded-xl bg-[#111A28] border border-[#24364A] p-4 space-y-1 text-xs">
                  <p className="text-sm font-semibold text-white">{ev.title}</p>
                  <p className="text-[#91A1B5]">{ev.description}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* REPORTS */}
        {module === 'REPORTS' && (
          <div className="space-y-3">
            {reports.length === 0 ? (
              <p className="text-sm text-[#91A1B5]">No moderation reports filed.</p>
            ) : (
              reports.map((rep) => (
                <div
                  key={rep.id}
                  className="rounded-xl bg-[#111A28] border border-[#24364A] p-4 flex items-center justify-between gap-4 text-xs"
                >
                  <div>
                    <p className="text-sm font-semibold text-white">
                      {rep.targetType} ({rep.targetId}) — {rep.reason}
                    </p>
                    <p className="text-[#91A1B5]">
                      By {rep.reporterName} · Status: {rep.status} · {rep.details}
                    </p>
                  </div>
                  {rep.status === 'OPEN' && canResolveReports && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/admin/reports/${rep.id}`, {
                            method: 'PATCH',
                            body: { status: 'RESOLVED' },
                          });
                          void loadModule();
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/admin/reports/${rep.id}`, {
                            method: 'PATCH',
                            body: { status: 'DISMISSED' },
                          });
                          void loadModule();
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#070A10] border border-[#24364A] text-[#91A1B5] cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* SYSTEM BROADCASTS */}
        {module === 'NOTIFICATIONS' && (
          <div className="grid lg:grid-cols-12 gap-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiRequest('/api/admin/notifications/broadcast', {
                    method: 'POST',
                    body: { title: broadcastTitle, body: broadcastBody },
                  });
                  setBroadcastTitle('');
                  setBroadcastBody('');
                  setNotice('System announcement broadcast dispatched to all connected clients.');
                  void loadModule();
                } catch (err: any) {
                  setError(err.message);
                }
              }}
              className="lg:col-span-5 rounded-xl bg-[#111A28] border border-[#24364A] p-6 space-y-4 h-fit"
            >
              <h2 className="text-base font-semibold">System-Wide Notification Broadcast</h2>
              <input
                type="text"
                required
                value={broadcastTitle}
                onChange={(e) => setBroadcastTitle(e.target.value)}
                placeholder="Announcement title"
                className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white"
              />
              <textarea
                rows={3}
                required
                value={broadcastBody}
                onChange={(e) => setBroadcastBody(e.target.value)}
                placeholder="Announcement body"
                className="w-full p-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white"
              />
              <button
                type="submit"
                className="min-h-[44px] px-6 rounded-xl rivo-electric-gradient text-white text-xs font-semibold cursor-pointer"
              >
                Broadcast Now
              </button>
            </form>

            <div className="lg:col-span-7 rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-3 text-xs">
              <h3 className="text-sm font-semibold text-white">Recent Broadcast History</h3>
              {broadcastHistory.length === 0 ? (
                <p className="text-[#91A1B5]">No system-wide broadcasts dispatched yet.</p>
              ) : (
                <div className="divide-y divide-[#24364A]/60 max-h-96 overflow-y-auto">
                  {broadcastHistory.map((item) => (
                    <div key={item.id} className="py-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-white">{item.title}</p>
                        <span className="font-mono-num text-[11px] text-[#91A1B5] shrink-0">
                          {new Date(item.createdAt).toLocaleString('en-IN')}
                        </span>
                      </div>
                      <p className="text-[#C7D0DA] break-words">{item.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ADMIN ROLES (SUPER_ADMIN ONLY) */}
        {module === 'ROLES' && (
          <div className="grid lg:grid-cols-12 gap-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setError(null);
                const applyRole = async () => {
                  try {
                    await apiRequest('/api/admin/roles', {
                      method: 'POST',
                      body: { targetUid: roleTargetUid, role: roleAssign },
                    });
                    setNotice(`Updated user role to ${roleAssign}.`);
                    void loadModule();
                  } catch (err: any) {
                    setError(err.message || 'Could not update role.');
                  }
                };
                if (roleAssign === 'SUPER_ADMIN' || roleAssign === 'NONE') {
                  const targetObj = users.find((u) => u.uid === roleTargetUid);
                  setConfirmDialog({
                    title: roleAssign === 'SUPER_ADMIN' ? 'Grant SuperAdmin Privilege' : 'Revoke Admin Role',
                    description: `Are you sure you want to assign ${roleAssign} to ${targetObj?.username || roleTargetUid}?`,
                    confirmLabel: roleAssign === 'SUPER_ADMIN' ? 'Grant SuperAdmin' : 'Revoke Role',
                    tone: roleAssign === 'NONE' ? 'danger' : 'primary',
                    onConfirm: applyRole,
                  });
                } else {
                  void applyRole();
                }
              }}
              className="lg:col-span-5 rounded-xl bg-[#111A28] border border-[#24364A] p-6 space-y-4 h-fit"
            >
              <div>
                <h2 className="text-base font-semibold text-white">
                  Manage Roles (SuperAdmin Only)
                </h2>
                <p className="text-xs text-[#91A1B5] mt-1">
                  Only a SuperAdmin can grant or revoke admin privileges. Normal users can never modify roles.
                </p>
              </div>
              <select
                required
                value={roleTargetUid}
                onChange={(e) => setRoleTargetUid(e.target.value)}
                className="w-full h-11 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
              >
                <option value="">Select user...</option>
                {users.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.username} ({u.email}) — Current: {u.adminRole || 'user'}
                  </option>
                ))}
              </select>
              <select
                value={roleAssign}
                onChange={(e) => setRoleAssign(e.target.value as AdminRole | 'NONE')}
                className="w-full h-11 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white"
              >
                <option value="SUPER_ADMIN">SUPER_ADMIN (Full Access &amp; Role Management)</option>
                <option value="ADMIN">ADMIN (Full Operations except Role &amp; Core Config)</option>
                <option value="FINANCE_ADMIN">FINANCE_ADMIN (Payments, Coins &amp; VIP Verification)</option>
                <option value="MODERATOR">MODERATOR (Users, Rooms, Game Cancel &amp; Reports)</option>
                <option value="SUPPORT_STAFF">SUPPORT_STAFF (Support Tickets, Reports View &amp; Lookup)</option>
                <option value="GIFT_MANAGER">GIFT_MANAGER (Gift Approvals)</option>
                <option value="EVENT_MANAGER">EVENT_MANAGER (Events &amp; Broadcasts)</option>
                <option value="NONE">user (Revoke Admin Access)</option>
              </select>
              <button
                type="submit"
                className="w-full min-h-[44px] px-6 rounded-xl rivo-electric-gradient text-white text-xs font-semibold cursor-pointer"
              >
                Update Role
              </button>
            </form>

            <div className="lg:col-span-7 rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-3">
              <h3 className="text-sm font-semibold text-white">Current Admins &amp; SuperAdmins</h3>
              <div className="divide-y divide-[#24364A]/60 text-xs">
                {users
                  .filter((u) => Boolean(u.adminRole))
                  .map((u) => (
                    <div key={u.uid} className="py-2.5 flex items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-white">
                          {u.username}{' '}
                          <span className="font-mono-num text-[#38B6FF]">({u.rivoId})</span>
                        </p>
                        <p className="text-[#91A1B5]">{u.email}</p>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-[#087FFF]/15 border border-[#087FFF]/40 font-mono-num font-bold text-[#38B6FF]">
                        {u.adminRole}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        )}

        {/* READ-ONLY AUDIT LOGS */}
        {module === 'AUDIT' && (
          <div className="space-y-3">
            <div className="rounded-xl bg-[#0D1627] border border-[#24364A] px-4 py-3 text-xs text-[#91A1B5]">
              Immutable Read-Only Audit Log — every payment approval, rejection, coin adjustment, and role change is permanently recorded server-side.
            </div>
            <div className="rounded-xl bg-[#111A28] border border-[#24364A] divide-y divide-[#24364A]/60 text-xs">
              {auditLogs.length === 0 ? (
                <p className="p-5 text-[#91A1B5]">No audit log entries recorded yet.</p>
              ) : (
                auditLogs.map((log) => (
                  <div key={log.id} className="p-4 flex flex-wrap justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-white">
                        {log.action} · {log.targetType} ({log.targetId})
                      </p>
                      <p className="text-[#91A1B5] break-all mt-0.5">
                        Actor: {log.actorEmail} ({log.actorRole}) · {JSON.stringify(log.details)}
                      </p>
                    </div>
                    <span className="font-mono-num text-[#91A1B5] shrink-0">
                      {new Date(log.createdAt).toLocaleString('en-IN')}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* MARRIAGE HALL & COUPLE CONFIGURATION */}
        {module === 'MARRIAGE' && marriageAdminData && (
          <div className="space-y-6">
            {/* Summary KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                ['Active Marriages', marriageAdminData.summary?.activeMarriages ?? 0],
                ['Pending Weddings', marriageAdminData.summary?.pendingWeddings ?? 0],
                ['Pending Proposals', marriageAdminData.summary?.pendingProposals ?? 0],
                ['Scheduled Weddings', marriageAdminData.summary?.scheduledWeddings ?? 0],
                ['Active Wedding Rooms', marriageAdminData.summary?.activeWeddingRooms ?? 0],
                ['Pending Divorces', marriageAdminData.summary?.pendingDivorces ?? 0],
                ['Completed Divorces', marriageAdminData.summary?.completedDivorces ?? 0],
                ['Divorced History', marriageAdminData.summary?.divorcedMarriages ?? 0],
              ].map(([label, val]) => (
                <div
                  key={String(label)}
                  className="rounded-xl bg-[#111A28] border border-[#24364A] p-4"
                >
                  <p className="text-[11px] text-[#91A1B5]">{label}</p>
                  <p className="font-display text-2xl font-bold font-mono-num text-white mt-1">
                    {Number(val).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>

            {/* Editable Marriage Configuration (Super Admin) */}
            {marriageCfgDraft && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setSavingMarriageCfg(true);
                  setError(null);
                  try {
                    await apiRequest('/api/admin/marriage/config', {
                      method: 'PATCH',
                      body: {
                        minGiftCoinsToPropose: Number(marriageCfgDraft.minGiftCoinsToPropose),
                        unilateralDivorceFeeCoins: Number(
                          marriageCfgDraft.unilateralDivorceFeeCoins
                        ),
                        coinsPerLovePoint: Number(marriageCfgDraft.coinsPerLovePoint),
                        guestCoinsPerBlessingPoint: Number(
                          marriageCfgDraft.guestCoinsPerBlessingPoint
                        ),
                        defaultBackgrounds: marriageCfgDraft.defaultBackgrounds,
                      },
                    });
                    setNotice('Marriage Hall configuration saved and logged.');
                    await loadModule();
                  } catch (err: any) {
                    setError(err.message);
                  } finally {
                    setSavingMarriageCfg(false);
                  }
                }}
                className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Marriage Hall Rules &amp; Economy Configuration
                    </h3>
                    <p className="text-xs text-[#91A1B5]">
                      Mutual Divorce is always FREE (0 coins). Super Admin controls proposal thresholds, unilateral divorce fee, Love/Blessing Point rules, and default backgrounds.
                    </p>
                  </div>
                  {marriageCfgDraft.updatedBy && (
                    <span className="text-[11px] font-mono-num text-[#91A1B5]">
                      Updated by {marriageCfgDraft.updatedBy}
                    </span>
                  )}
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <label className="space-y-1 text-xs text-[#C7D0DA]">
                    <span>Min Gift Coins to Propose</span>
                    <input
                      type="number"
                      min={1}
                      disabled={adminRole !== 'SUPER_ADMIN'}
                      value={marriageCfgDraft.minGiftCoinsToPropose}
                      onChange={(e) =>
                        setMarriageCfgDraft((prev) =>
                          prev ? { ...prev, minGiftCoinsToPropose: Number(e.target.value) } : prev
                        )
                      }
                      className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] font-mono-num text-white disabled:opacity-60"
                    />
                  </label>
                  <label className="space-y-1 text-xs text-[#C7D0DA]">
                    <span>Unilateral Divorce Fee (Coins)</span>
                    <input
                      type="number"
                      min={0}
                      disabled={adminRole !== 'SUPER_ADMIN'}
                      value={marriageCfgDraft.unilateralDivorceFeeCoins}
                      onChange={(e) =>
                        setMarriageCfgDraft((prev) =>
                          prev
                            ? { ...prev, unilateralDivorceFeeCoins: Number(e.target.value) }
                            : prev
                        )
                      }
                      className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] font-mono-num text-white disabled:opacity-60"
                    />
                  </label>
                  <label className="space-y-1 text-xs text-[#C7D0DA]">
                    <span>Coins per 1 Love Point</span>
                    <input
                      type="number"
                      min={1}
                      disabled={adminRole !== 'SUPER_ADMIN'}
                      value={marriageCfgDraft.coinsPerLovePoint}
                      onChange={(e) =>
                        setMarriageCfgDraft((prev) =>
                          prev ? { ...prev, coinsPerLovePoint: Number(e.target.value) } : prev
                        )
                      }
                      className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] font-mono-num text-white disabled:opacity-60"
                    />
                  </label>
                  <label className="space-y-1 text-xs text-[#C7D0DA]">
                    <span>Guest Coins per 1 Blessing Pt</span>
                    <input
                      type="number"
                      min={1}
                      disabled={adminRole !== 'SUPER_ADMIN'}
                      value={marriageCfgDraft.guestCoinsPerBlessingPoint}
                      onChange={(e) =>
                        setMarriageCfgDraft((prev) =>
                          prev
                            ? { ...prev, guestCoinsPerBlessingPoint: Number(e.target.value) }
                            : prev
                        )
                      }
                      className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] font-mono-num text-white disabled:opacity-60"
                    />
                  </label>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#C7D0DA]">
                    Default Couple Home Backgrounds
                  </p>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {marriageCfgDraft.defaultBackgrounds.map((bg) => (
                      <label
                        key={bg.id}
                        className="p-3 rounded-xl bg-[#070A10] border border-[#24364A] flex items-center justify-between gap-2 text-xs cursor-pointer"
                      >
                        <span className="truncate text-white font-medium">{bg.name}</span>
                        <input
                          type="checkbox"
                          disabled={adminRole !== 'SUPER_ADMIN'}
                          checked={bg.enabled}
                          onChange={(e) =>
                            setMarriageCfgDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    defaultBackgrounds: prev.defaultBackgrounds.map((item) =>
                                      item.id === bg.id
                                        ? { ...item, enabled: e.target.checked }
                                        : item
                                    ),
                                  }
                                : prev
                            )
                          }
                        />
                      </label>
                    ))}
                  </div>
                </div>

                {adminRole === 'SUPER_ADMIN' && (
                  <button
                    type="submit"
                    disabled={savingMarriageCfg}
                    className="min-h-[42px] px-5 rounded-xl rivo-electric-gradient text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {savingMarriageCfg ? 'Saving Configuration...' : 'Save Marriage Config'}
                  </button>
                )}
              </form>
            )}

            {/* Marriages & Scheduled Weddings Tables */}
            <div className="grid lg:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-[#111A28] border border-[#24364A] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#24364A] flex items-center justify-between">
                  <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                    Marriages ({marriageAdminData.marriages?.length || 0})
                  </h4>
                </div>
                <div className="divide-y divide-[#24364A]/60 max-h-80 overflow-y-auto text-xs">
                  {(!marriageAdminData.marriages || marriageAdminData.marriages.length === 0) ? (
                    <p className="p-4 text-[#91A1B5]">No marriages recorded yet.</p>
                  ) : (
                    marriageAdminData.marriages.map((m: any, idx: number) => (
                      <div key={m.marriageId || `mar_${idx}`} className="p-3.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">
                            {m.partnerOne?.username} &amp; {m.partnerTwo?.username}
                          </p>
                          <p className="text-[11px] font-mono-num text-[#91A1B5]">
                            {m.ring?.name || m.selectedRingId} · Love Lv.{m.loveLevel} ({m.lovePoints} pts) · Blessing {m.blessingPoints}
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                            m.status === 'ACTIVE'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : m.status === 'PENDING_WEDDING'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-slate-600/30 text-slate-300'
                          }`}
                        >
                          {m.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-2xl bg-[#111A28] border border-[#24364A] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#24364A] flex items-center justify-between">
                  <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                    Scheduled &amp; Active Weddings ({marriageAdminData.weddings?.length || 0})
                  </h4>
                </div>
                <div className="divide-y divide-[#24364A]/60 max-h-80 overflow-y-auto text-xs">
                  {(!marriageAdminData.weddings || marriageAdminData.weddings.length === 0) ? (
                    <p className="p-4 text-[#91A1B5]">No weddings scheduled yet.</p>
                  ) : (
                    marriageAdminData.weddings.map((w: any, idx: number) => (
                      <div key={w.weddingId || `wed_${idx}`} className="p-3.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">
                            {w.partnerOne?.username} &amp; {w.partnerTwo?.username}
                          </p>
                          <p className="text-[11px] font-mono-num text-[#91A1B5]">
                            {w.weddingDate} {w.weddingTime} · {w.guestAccessMode} · Room {w.roomStatus} ({w.guestCount} online)
                          </p>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-[#087FFF]/20 text-[#38B6FF] text-[10px] font-bold shrink-0">
                          {w.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Proposals & Divorces Tables */}
            <div className="grid lg:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-[#111A28] border border-[#24364A] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#24364A]">
                  <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                    Proposals ({marriageAdminData.proposals?.length || 0})
                  </h4>
                </div>
                <div className="divide-y divide-[#24364A]/60 max-h-72 overflow-y-auto text-xs">
                  {(!marriageAdminData.proposals || marriageAdminData.proposals.length === 0) ? (
                    <p className="p-4 text-[#91A1B5]">No proposals yet.</p>
                  ) : (
                    marriageAdminData.proposals.map((p: any, idx: number) => (
                      <div key={p.proposalId || `prop_${idx}`} className="p-3.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">
                            {p.senderUsername} → {p.receiverUsername}
                          </p>
                          <p className="text-[11px] font-mono-num text-[#91A1B5]">
                            Gift Spend Verified: {Number(p.verifiedGiftCoins || 0).toLocaleString()} coins
                          </p>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-fuchsia-500/20 text-fuchsia-300 text-[10px] font-bold shrink-0">
                          {p.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-2xl bg-[#111A28] border border-[#24364A] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#24364A]">
                  <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                    Divorces ({marriageAdminData.divorces?.length || 0})
                  </h4>
                </div>
                <div className="divide-y divide-[#24364A]/60 max-h-72 overflow-y-auto text-xs">
                  {(!marriageAdminData.divorces || marriageAdminData.divorces.length === 0) ? (
                    <p className="p-4 text-[#91A1B5]">No divorce records yet.</p>
                  ) : (
                    marriageAdminData.divorces.map((d: any, idx: number) => (
                      <div key={d.divorceId || `div_${idx}`} className="p-3.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">
                            {d.requesterUsername} / {d.partnerUsername} ({d.divorceType})
                          </p>
                          <p className="text-[11px] font-mono-num text-[#91A1B5]">
                            Fee Paid: {Number(d.feePaidCoins || 0).toLocaleString()} coins ·{' '}
                            {new Date(d.createdAt).toLocaleString()}
                          </p>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold shrink-0">
                          {d.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 16. HELP & SUPPORT TICKET DESK */}
        {module === 'SUPPORT' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['ALL', 'OPEN', 'IN_PROGRESS', 'WAITING_USER', 'RESOLVED', 'CLOSED'] as const).map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setSupportStatusFilter(st)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                        supportStatusFilter === st
                          ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                          : 'bg-[#111A28] border-[#24364A] text-[#91A1B5] hover:text-white'
                      }`}
                    >
                      {st === 'ALL' ? 'All Tickets' : SUPPORT_STATUS_META[st].label}
                    </button>
                  )
                )}
              </div>
              <span className="text-xs font-mono-num text-[#91A1B5]">
                {supportTickets.length} {supportTickets.length === 1 ? 'ticket' : 'tickets'}
              </span>
            </div>

            {supportTickets.length === 0 ? (
              <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-8 text-center text-sm text-[#91A1B5]">
                No support tickets match the selected status filter.
              </div>
            ) : (
              <div className="space-y-4">
                {supportTickets.map((ticket) => {
                  const statusMeta =
                    SUPPORT_STATUS_META[ticket.status] || SUPPORT_STATUS_META.OPEN;
                  const catMeta = SUPPORT_CATEGORY_META[ticket.category];
                  const isBusy = supportBusyId === ticket.id;
                  const draft = supportReplyDrafts[ticket.id] || '';

                  return (
                    <div
                      key={ticket.id}
                      className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono-num text-xs font-bold text-[#38B6FF] px-2 py-0.5 rounded bg-[#087FFF]/15 border border-[#087FFF]/35">
                              {ticket.ticketCode}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${statusMeta.badgeClass}`}
                            >
                              {statusMeta.label}
                            </span>
                            <span className="text-[11px] text-[#91A1B5]">
                              {catMeta?.label || ticket.category}
                            </span>
                          </div>
                          <h3 className="text-base font-bold text-white">{ticket.subject}</h3>
                          <p className="text-xs text-[#91A1B5]">
                            From <span className="text-white font-semibold">{ticket.username}</span>{' '}
                            · ID <span className="font-mono-num text-[#38B6FF]">{ticket.userRivoId}</span>{' '}
                            · {ticket.userEmail} · {new Date(ticket.createdAt).toLocaleString()}
                          </p>
                          {ticket.assignedAgentName && (
                            <p className="text-[11px] text-emerald-300">
                              Assigned Agent: {ticket.assignedAgentName}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setSupportBusyId(ticket.id);
                              setError(null);
                              try {
                                const res = await apiRequest<{ ticket: SupportTicketRecord }>(
                                  `/api/admin/support/tickets/${encodeURIComponent(ticket.id)}/assign`,
                                  { method: 'POST' }
                                );
                                setSupportTickets((prev) =>
                                  prev.map((t) => (t.id === res.ticket.id ? res.ticket : t))
                                );
                                setNotice(`Assigned ${ticket.ticketCode} to you.`);
                              } catch (err: any) {
                                setError(err.message);
                              } finally {
                                setSupportBusyId(null);
                              }
                            }}
                            className="px-3 py-1.5 rounded-xl bg-[#162336] hover:bg-[#1E314E] border border-[#38B6FF]/40 text-xs font-semibold text-[#38B6FF] cursor-pointer disabled:opacity-50"
                          >
                            Assign to Me
                          </button>

                          <select
                            value={ticket.status}
                            disabled={isBusy}
                            onChange={async (e) => {
                              const nextStatus = e.target.value as SupportTicketStatus;
                              setSupportBusyId(ticket.id);
                              setError(null);
                              try {
                                const res = await apiRequest<{ ticket: SupportTicketRecord }>(
                                  `/api/admin/support/tickets/${encodeURIComponent(ticket.id)}/status`,
                                  {
                                    method: 'PATCH',
                                    body: { status: nextStatus },
                                  }
                                );
                                setSupportTickets((prev) =>
                                  prev.map((t) => (t.id === res.ticket.id ? res.ticket : t))
                                );
                                setNotice(
                                  `Updated ${ticket.ticketCode} status to ${SUPPORT_STATUS_META[nextStatus].label}.`
                                );
                              } catch (err: any) {
                                setError(err.message);
                              } finally {
                                setSupportBusyId(null);
                              }
                            }}
                            className="h-8 px-2.5 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white focus:outline-none focus:border-[#087FFF]"
                          >
                            {(['OPEN', 'IN_PROGRESS', 'WAITING_USER', 'RESOLVED', 'CLOSED'] as const).map(
                              (st) => (
                                <option key={st} value={st}>
                                  {SUPPORT_STATUS_META[st].label}
                                </option>
                              )
                            )}
                          </select>
                        </div>
                      </div>

                      <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-3.5 text-xs text-[#D3DEEC] whitespace-pre-wrap leading-relaxed">
                        {ticket.description}
                      </div>

                      {ticket.attachmentUrl && (
                        <div>
                          <p className="text-[10px] uppercase tracking-wider text-[#91A1B5] mb-1.5">
                            User Screenshot
                          </p>
                          <ProtectedSupportImage url={ticket.attachmentUrl} />
                        </div>
                      )}

                      {ticket.replies.length > 0 && (
                        <div className="space-y-2 border-t border-[#24364A] pt-3">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-[#91A1B5]">
                            Conversation ({ticket.replies.length})
                          </p>
                          {ticket.replies.map((rep) => (
                            <div
                              key={rep.id}
                              className={`rounded-xl p-3 border text-xs space-y-1.5 ${
                                rep.senderRole === 'SUPPORT_AGENT'
                                  ? 'bg-[#0F213B]/80 border-[#38B6FF]/35'
                                  : 'bg-[#0B1220] border-[#24364A]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="font-semibold text-white">
                                  {rep.senderName}{' '}
                                  <span className="text-[#38B6FF]">
                                    ({rep.senderRole === 'SUPPORT_AGENT' ? 'Agent' : 'User'})
                                  </span>
                                </span>
                                <span className="text-[#7F91A8]">
                                  {new Date(rep.createdAt).toLocaleString()}
                                </span>
                              </div>
                              <p className="text-[#D3DEEC] whitespace-pre-wrap">{rep.message}</p>
                              {rep.attachmentUrl && (
                                <ProtectedSupportImage
                                  url={rep.attachmentUrl}
                                  className="max-h-40 w-auto rounded-lg border border-[#24364A] object-contain"
                                />
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Admin Reply Form */}
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (draft.trim().length < 2) return;
                          setSupportBusyId(ticket.id);
                          setError(null);
                          try {
                            const res = await apiRequest<{ ticket: SupportTicketRecord }>(
                              `/api/admin/support/tickets/${encodeURIComponent(ticket.id)}/reply`,
                              {
                                method: 'POST',
                                body: {
                                  message: draft.trim(),
                                  status:
                                    ticket.status === 'OPEN' ? 'WAITING_USER' : ticket.status,
                                },
                              }
                            );
                            setSupportTickets((prev) =>
                              prev.map((t) => (t.id === res.ticket.id ? res.ticket : t))
                            );
                            setSupportReplyDrafts((prev) => ({ ...prev, [ticket.id]: '' }));
                            setNotice(`Reply sent to ${ticket.username} (${ticket.ticketCode}).`);
                          } catch (err: any) {
                            setError(err.message);
                          } finally {
                            setSupportBusyId(null);
                          }
                        }}
                        className="flex flex-col sm:flex-row gap-2 pt-1"
                      >
                        <input
                          type="text"
                          value={draft}
                          onChange={(e) =>
                            setSupportReplyDrafts((prev) => ({
                              ...prev,
                              [ticket.id]: e.target.value,
                            }))
                          }
                          placeholder="Write a support reply (notifies user in real time)..."
                          className="flex-1 h-10 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] focus:border-[#087FFF] focus:outline-none text-xs text-white placeholder-[#7F91A8]"
                        />
                        <button
                          type="submit"
                          disabled={isBusy || draft.trim().length < 2}
                          className="h-10 px-4 rounded-xl bg-[#087FFF] hover:bg-[#1E90FF] disabled:opacity-50 text-xs font-bold text-white cursor-pointer shrink-0"
                        >
                          Send Reply
                        </button>
                      </form>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 15B. FAMILY MANAGEMENT */}
        {module === 'FAMILIES' && (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white">RIVO Families Moderation</h2>
                <p className="text-[#91A1B5]">
                  Inspect active families, suspend spam clans, adjust activeness, or dissolve abusive families.
                </p>
              </div>
              <input
                type="search"
                value={familySearch}
                onChange={(e) => setFamilySearch(e.target.value)}
                placeholder="Search family name, ID, or owner..."
                className="h-9 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-white w-full sm:w-64"
              />
            </div>

            {familiesList.length === 0 ? (
              <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-6 text-center text-[#91A1B5]">
                No families match your search.
              </div>
            ) : (
              <div className="grid md:grid-cols-2 gap-4">
                {familiesList.map((fam) => {
                  const busy = familyActionBusyId === fam.id;
                  return (
                    <div
                      key={fam.id}
                      className="rounded-xl bg-[#111A28] border border-[#24364A] p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-sm font-bold text-white truncate">{fam.name}</p>
                            <span className="font-mono-num text-[#38B6FF]">#{fam.numericId}</span>
                            <span className="px-2 py-0.5 rounded bg-[#087FFF]/15 border border-[#087FFF]/40 text-[#38B6FF] font-bold">
                              Lv.{fam.level}
                            </span>
                            {fam.adminSuspended && (
                              <span className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-400/40 text-rose-200 font-bold">
                                SUSPENDED
                              </span>
                            )}
                          </div>
                          <p className="text-[#91A1B5] mt-1">
                            Owner: <span className="text-white">{fam.ownerName}</span> · Members:{' '}
                            {fam.memberCount} · Join: {fam.joinMode}
                          </p>
                          <p className="text-[#91A1B5] font-mono-num">
                            Activeness: {Number(fam.cumulativeActiveness || 0).toLocaleString()} · Treasury:{' '}
                            {Number(fam.treasuryBalanceCoins || 0).toLocaleString()} coins
                          </p>
                        </div>
                      </div>
                      <p className="text-[#C7D0DA] italic">“{fam.slogan || 'No slogan'}”</p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setFamilyActionBusyId(fam.id);
                            try {
                              await apiRequest(`/api/admin/families/${fam.id}`, {
                                method: 'PATCH',
                                body: { adminSuspended: !fam.adminSuspended },
                              });
                              setNotice(
                                `${fam.name} ${fam.adminSuspended ? 'reactivated' : 'suspended'}.`
                              );
                              void loadModule();
                            } catch (err: any) {
                              setError(err.message);
                            } finally {
                              setFamilyActionBusyId(null);
                            }
                          }}
                          className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer disabled:opacity-50 ${
                            fam.adminSuspended
                              ? 'border-emerald-500/40 text-emerald-300'
                              : 'border-amber-500/40 text-amber-300'
                          }`}
                        >
                          {fam.adminSuspended ? 'Reactivate Family' : 'Suspend Family'}
                        </button>
                        {(adminRole === 'SUPER_ADMIN' || adminRole === 'ADMIN') && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              setConfirmDialog({
                                title: 'Dissolve Family',
                                description: `Permanently dissolve "${fam.name}" (${fam.memberCount} members) and notify all members? This cannot be undone.`,
                                confirmLabel: 'Dissolve Family',
                                tone: 'danger',
                                onConfirm: async () => {
                                  await apiRequest(`/api/admin/families/${fam.id}/dissolve`, {
                                    method: 'POST',
                                    body: { reason: 'Dissolved by platform moderation' },
                                  });
                                  setNotice(`Dissolved family "${fam.name}".`);
                                  await loadModule();
                                },
                              })
                            }
                            className="px-3 py-1.5 rounded-lg bg-rose-600/20 border border-rose-500/40 text-rose-200 hover:bg-rose-600/35 font-semibold cursor-pointer"
                          >
                            Dissolve
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* BFF Bonds Moderation */}
            <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-4 space-y-3 mt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-white">BFF Bonds Management ({bffBondsList.length})</h2>
                  <p className="text-[#91A1B5]">
                    Inspect real user BFF pairs, bond levels, and dissolve abusive relationships if needed.
                  </p>
                </div>
                <input
                  type="search"
                  value={bffSearch}
                  onChange={(e) => setBffSearch(e.target.value)}
                  placeholder="Search partner name, ID, or tag..."
                  className="h-9 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-white w-full sm:w-64"
                />
              </div>

              {bffBondsList.length === 0 ? (
                <p className="text-center text-[#91A1B5] py-4">No BFF bonds match your search.</p>
              ) : (
                <div className="grid md:grid-cols-2 gap-3">
                  {bffBondsList.map((bond) => (
                    <div
                      key={bond.pairKey}
                      className="rounded-xl bg-[#070B14] border border-[#24364A] p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-white font-bold truncate">
                          {bond.username1} &amp; {bond.username2}
                        </p>
                        <p className="font-mono-num text-[11px] text-[#38B6FF]">
                          {bond.tagLabel} · Lv.{bond.level} · {Number(bond.bondPoints || 0).toLocaleString()} pts
                        </p>
                        <p className="font-mono-num text-[11px] text-[#91A1B5]">
                          {bond.rivoId1} ↔ {bond.rivoId2} · Gifts: {Number(bond.giftCoinsTotal || 0).toLocaleString()} coins
                        </p>
                      </div>
                      {(adminRole === 'SUPER_ADMIN' || adminRole === 'ADMIN') && (
                        <button
                          type="button"
                          disabled={bffActionBusyKey === bond.pairKey}
                          onClick={() =>
                            setConfirmDialog({
                              title: 'Dissolve BFF Bond',
                              description: `Dissolve the ${bond.tagLabel} (Lv.${bond.level}) bond between ${bond.username1} and ${bond.username2}? Both users will be notified.`,
                              confirmLabel: 'Dissolve BFF',
                              tone: 'danger',
                              onConfirm: async () => {
                                setBffActionBusyKey(bond.pairKey);
                                try {
                                  await apiRequest('/api/admin/bff/break', {
                                    method: 'POST',
                                    body: {
                                      uid1: bond.uid1,
                                      uid2: bond.uid2,
                                      reason: 'Dissolved by platform administration',
                                    },
                                  });
                                  setNotice(`Dissolved BFF bond between ${bond.username1} and ${bond.username2}.`);
                                  await loadModule();
                                } finally {
                                  setBffActionBusyKey(null);
                                }
                              },
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-rose-600/20 border border-rose-500/40 text-rose-200 hover:bg-rose-600/35 font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          Dissolve
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 18. APP SETTINGS & FEATURE CONTROLS */}
        {module === 'SETTINGS' && appSettingsDraft && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSavingAppSettings(true);
              setError(null);
              try {
                await apiRequest('/api/admin/settings', {
                  method: 'PATCH',
                  body: appSettingsDraft,
                });
                setNotice('Saved global application settings and feature controls.');
                void loadModule();
              } catch (err: any) {
                setError(err.message);
              } finally {
                setSavingAppSettings(false);
              }
            }}
            className="max-w-3xl rounded-2xl bg-[#111A28] border border-[#24364A] p-6 space-y-5 text-xs"
          >
            <div>
              <h2 className="text-base font-semibold text-white">App Settings &amp; Feature Controls</h2>
              <p className="text-[#91A1B5] mt-0.5">
                SuperAdmin controls for maintenance mode, welcome-back threshold, and live feature toggles.
              </p>
            </div>

            <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-4 space-y-3">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <p className="font-semibold text-white flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-amber-400" />
                    Maintenance Mode
                  </p>
                  <p className="text-[#91A1B5]">
                    Blocks new rooms, games, families, marriage proposals &amp; reward claims for non-admins.
                  </p>
                </div>
                <input
                  type="checkbox"
                  disabled={adminRole !== 'SUPER_ADMIN'}
                  checked={appSettingsDraft.maintenanceMode}
                  onChange={(e) =>
                    setAppSettingsDraft((prev) =>
                      prev ? { ...prev, maintenanceMode: e.target.checked } : prev
                    )
                  }
                  className="w-5 h-5 accent-[#087FFF]"
                />
              </label>

              <input
                type="text"
                disabled={adminRole !== 'SUPER_ADMIN'}
                value={appSettingsDraft.maintenanceMessage}
                onChange={(e) =>
                  setAppSettingsDraft((prev) =>
                    prev ? { ...prev, maintenanceMessage: e.target.value } : prev
                  )
                }
                placeholder="Maintenance notice displayed when blocked..."
                className="w-full h-10 px-3 rounded-lg bg-[#111A28] border border-[#24364A] text-white"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              {(
                [
                  ['voiceRoomsEnabled', 'Voice Room Creation'],
                  ['gamesEnabled', 'Multiplayer Games Hub'],
                  ['communityGiftsEnabled', 'Community Gift Submissions'],
                  ['familiesEnabled', 'Families Creation & Hub'],
                  ['marriageEnabled', 'Marriage & Proposals'],
                  ['dailyRewardsEnabled', 'Daily Login Rewards'],
                ] as const
              ).map(([flagKey, label]) => (
                <label
                  key={flagKey}
                  className="rounded-xl bg-[#070A10] border border-[#24364A] px-4 py-3 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="font-semibold text-white">{label}</span>
                  <input
                    type="checkbox"
                    disabled={adminRole !== 'SUPER_ADMIN'}
                    checked={Boolean(appSettingsDraft.featureFlags[flagKey])}
                    onChange={(e) =>
                      setAppSettingsDraft((prev) =>
                        prev
                          ? {
                              ...prev,
                              featureFlags: {
                                ...prev.featureFlags,
                                [flagKey]: e.target.checked,
                              },
                            }
                          : prev
                      )
                    }
                    className="w-4 h-4 accent-[#087FFF]"
                  />
                </label>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#24364A]">
              <label className="flex items-center gap-2 text-[#C7D0DA]">
                <span>Welcome-back bonus inactivity days:</span>
                <input
                  type="number"
                  min={1}
                  max={90}
                  disabled={adminRole !== 'SUPER_ADMIN'}
                  value={appSettingsDraft.welcomeBackInactivityDays}
                  onChange={(e) =>
                    setAppSettingsDraft((prev) =>
                      prev
                        ? { ...prev, welcomeBackInactivityDays: Number(e.target.value) || 7 }
                        : prev
                    )
                  }
                  className="w-20 h-9 px-2.5 rounded-lg bg-[#070A10] border border-[#24364A] text-white font-mono-num"
                />
              </label>

              {adminRole === 'SUPER_ADMIN' && (
                <button
                  type="submit"
                  disabled={savingAppSettings}
                  className="min-h-[42px] px-5 rounded-xl rivo-electric-gradient text-white font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {savingAppSettings ? 'Saving...' : 'Save Settings'}
                </button>
              )}
            </div>
          </form>
        )}

        {/* 19. DATABASE BACKUP & SYSTEM LOGS */}
        {module === 'SYSTEM' && (
          <div className="space-y-6 text-xs">
            <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-white">Database Backup &amp; Snapshots</h2>
                  <p className="text-[#91A1B5]">
                    Create persistent server snapshots or download a full JSON export of RIVO store data.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={async () => {
                      setBackupBusy(true);
                      try {
                        const res = await apiRequest<{ fileName: string; summary: any; snapshots: any[] }>(
                          '/api/admin/backup/snapshot',
                          { method: 'POST' }
                        );
                        setBackupInfo({ summary: res.summary, snapshots: res.snapshots });
                        setNotice(`Saved server snapshot: ${res.fileName}`);
                      } catch (err: any) {
                        setError(err.message);
                      } finally {
                        setBackupBusy(false);
                      }
                    }}
                    className="h-10 px-4 rounded-xl bg-[#070A10] border border-[#24364A] hover:border-[#38B6FF] text-white font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Database className="w-4 h-4 text-[#38B6FF]" />
                    Save Server Snapshot
                  </button>
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={async () => {
                      setBackupBusy(true);
                      try {
                        const exported = await apiRequest<any>('/api/admin/backup?download=1');
                        const blob = new Blob([JSON.stringify(exported, null, 2)], {
                          type: 'application/json',
                        });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `rivo-backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                        URL.revokeObjectURL(url);
                        setNotice('Downloaded full JSON backup.');
                      } catch (err: any) {
                        setError(err.message);
                      } finally {
                        setBackupBusy(false);
                      }
                    }}
                    className="h-10 px-4 rounded-xl rivo-electric-gradient text-white font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-4 h-4" />
                    Download JSON Backup
                  </button>
                </div>
              </div>

              {backupInfo?.summary && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  {[
                    ['Users', backupInfo.summary.usersCount],
                    ['Rooms', backupInfo.summary.roomsCount],
                    ['Families', backupInfo.summary.familiesCount],
                    ['Orders', backupInfo.summary.ordersCount],
                    ['Gifts', backupInfo.summary.giftTransactionsCount],
                    ['Audit Logs', backupInfo.summary.auditLogsCount],
                  ].map(([k, v]) => (
                    <div key={String(k)} className="rounded-xl bg-[#070A10] border border-[#24364A] p-3">
                      <p className="text-[11px] text-[#91A1B5]">{k}</p>
                      <p className="font-mono-num text-base font-bold text-white mt-0.5">
                        {Number(v || 0).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {backupInfo?.snapshots && backupInfo.snapshots.length > 0 && (
                <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-3.5 space-y-2">
                  <p className="font-semibold text-white">Saved Server Snapshots</p>
                  <div className="divide-y divide-[#24364A]/60 max-h-40 overflow-y-auto">
                    {backupInfo.snapshots.map((snap) => (
                      <div key={snap.fileName} className="py-1.5 flex items-center justify-between gap-2 font-mono-num">
                        <span className="text-[#38B6FF] truncate">{snap.fileName}</span>
                        <span className="text-[#91A1B5] shrink-0">
                          {Math.round((snap.sizeBytes || 0) / 1024)} KB ·{' '}
                          {new Date(snap.createdAt).toLocaleString('en-IN')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-white">Runtime System Logs</h2>
                {systemLogsData?.runtime && (
                  <span className="font-mono-num text-[#91A1B5]">
                    Node {systemLogsData.runtime.nodeVersion} · Uptime {systemLogsData.runtime.uptimeSec}s · RSS{' '}
                    {systemLogsData.runtime.memoryMb} MB · Voice: {systemLogsData.runtime.voiceProvider} (
                    {systemLogsData.runtime.voiceConfigured ? 'Ready' : 'Not Configured'})
                  </span>
                )}
              </div>

              <div className="rounded-xl bg-[#070A10] border border-[#24364A] divide-y divide-[#24364A]/60 max-h-96 overflow-y-auto">
                {!systemLogsData?.logs?.length ? (
                  <p className="p-4 text-[#91A1B5]">No system log events recorded yet.</p>
                ) : (
                  systemLogsData.logs.map((entry) => (
                    <div key={entry.id} className="p-3 flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              entry.level === 'ERROR'
                                ? 'bg-rose-500/20 text-rose-300'
                                : entry.level === 'WARN'
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-sky-500/20 text-sky-300'
                            }`}
                          >
                            {entry.level}
                          </span>
                          <span className="font-mono-num text-[#38B6FF]">[{entry.category}]</span>
                          <span className="text-white font-medium">{entry.message}</span>
                        </div>
                        {entry.detail && <p className="text-[#91A1B5] break-all">{entry.detail}</p>}
                      </div>
                      <span className="font-mono-num text-[11px] text-[#91A1B5] shrink-0">
                        {new Date(entry.createdAt).toLocaleString('en-IN')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* ADJUST COINS (DEDUCT / ADD) + CONFIRMATION DIALOG MODAL */}
      {adjustModalTarget && (() => {
        const parsedAmt = Math.max(0, Math.floor(Number(adjustModalAmount) || 0));
        const delta = adjustModalMode === 'DEDUCT' ? -parsedAmt : parsedAmt;
        const newBal = adjustModalTarget.currentBalance + delta;
        const isNegative = newBal < 0;
        const reasonValid = adjustModalReason.trim().length >= 3;

        return (
          <div
            className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => {
              if (!adjustBusy) setAdjustModalTarget(null);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 text-xs shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <CoinIcon size="sm" />
                    <span>
                      {adjustConfirmStep
                        ? `Confirm Coin ${adjustModalMode === 'DEDUCT' ? 'Deduction' : 'Addition'}`
                        : 'Adjust RIVO Coins'}
                    </span>
                  </h3>
                  <p className="text-[11px] text-[#91A1B5] mt-0.5">
                    {adjustModalTarget.username} ({adjustModalTarget.rivoId})
                  </p>
                </div>
                <button
                  type="button"
                  disabled={adjustBusy}
                  onClick={() => setAdjustModalTarget(null)}
                  className="p-1.5 rounded-lg bg-[#070A10] border border-[#24364A] text-[#91A1B5] hover:text-white cursor-pointer"
                >
                  <XCircle className="w-4 h-4" />
                </button>
              </div>

              {!adjustConfirmStep ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustModalMode('DEDUCT');
                        setAdjustModalError(null);
                      }}
                      className={`h-10 rounded-xl font-bold border transition cursor-pointer ${
                        adjustModalMode === 'DEDUCT'
                          ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                          : 'bg-[#070A10] border-[#24364A] text-[#91A1B5] hover:text-white'
                      }`}
                    >
                      Deduct Coins
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustModalMode('ADD');
                        setAdjustModalError(null);
                      }}
                      className={`h-10 rounded-xl font-bold border transition cursor-pointer ${
                        adjustModalMode === 'ADD'
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                          : 'bg-[#070A10] border-[#24364A] text-[#91A1B5] hover:text-white'
                      }`}
                    >
                      Add Coins
                    </button>
                  </div>

                  <div>
                    <label className="block text-[11px] text-[#91A1B5] mb-1">Amount</label>
                    <input
                      type="number"
                      min={1}
                      value={adjustModalAmount}
                      onChange={(e) => {
                        setAdjustModalAmount(e.target.value);
                        setAdjustModalError(null);
                      }}
                      placeholder="Enter RIVO Coins amount"
                      className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-sm font-mono-num text-white focus:outline-none focus:border-[#087FFF]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-[#91A1B5] mb-1">
                      Reason (required)
                    </label>
                    <input
                      type="text"
                      value={adjustModalReason}
                      onChange={(e) => {
                        setAdjustModalReason(e.target.value);
                        setAdjustModalError(null);
                      }}
                      placeholder={
                        adjustModalMode === 'DEDUCT'
                          ? 'e.g. Refund reversal or dispute resolution'
                          : 'e.g. Event reward credit'
                      }
                      className="w-full h-11 px-3.5 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white focus:outline-none focus:border-[#087FFF]"
                    />
                  </div>

                  <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-3 grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-[10px] text-[#91A1B5]">Current balance</p>
                      <p className="font-mono-num font-bold text-[#F5C542] mt-0.5">
                        {adjustModalTarget.currentBalance.toLocaleString()}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[#91A1B5]">New balance</p>
                      <p
                        className={`font-mono-num font-bold mt-0.5 ${
                          isNegative ? 'text-rose-400' : 'text-emerald-300'
                        }`}
                      >
                        {newBal.toLocaleString()}
                      </p>
                    </div>
                  </div>

                  {(adjustModalError || isNegative) && (
                    <p className="text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
                      {adjustModalError ||
                        'Cannot deduct more than the user current balance (balance cannot drop below 0).'}
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setAdjustModalTarget(null)}
                      className="h-10 px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-[#C7D0DA] font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={parsedAmt <= 0 || !reasonValid || isNegative}
                      onClick={() => {
                        setAdjustModalError(null);
                        setAdjustConfirmStep(true);
                      }}
                      className={`h-10 px-4 rounded-xl font-bold text-white cursor-pointer disabled:opacity-45 ${
                        adjustModalMode === 'DEDUCT'
                          ? 'bg-rose-600 hover:bg-rose-500'
                          : 'bg-emerald-600 hover:bg-emerald-500'
                      }`}
                    >
                      Continue to Confirm
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3.5">
                  <div className="rounded-xl bg-[#070A10] border border-[#24364A] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[#91A1B5]">Action</span>
                      <span
                        className={`font-bold ${
                          adjustModalMode === 'DEDUCT' ? 'text-rose-300' : 'text-emerald-300'
                        }`}
                      >
                        {adjustModalMode === 'DEDUCT' ? 'Deduct' : 'Add'}{' '}
                        {parsedAmt.toLocaleString()} RIVO Coins
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#91A1B5]">Current balance</span>
                      <span className="font-mono-num font-bold text-[#F5C542]">
                        {adjustModalTarget.currentBalance.toLocaleString()} coins
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-[#24364A] pt-2">
                      <span className="text-[#91A1B5]">New balance</span>
                      <span className="font-mono-num font-bold text-white">
                        {newBal.toLocaleString()} coins
                      </span>
                    </div>
                    <div className="border-t border-[#24364A] pt-2">
                      <p className="text-[10px] text-[#91A1B5]">Reason (sent via RIVO Official)</p>
                      <p className="text-white mt-0.5 break-words">{adjustModalReason.trim()}</p>
                    </div>
                  </div>

                  {adjustModalError && (
                    <p className="text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
                      {adjustModalError}
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={adjustBusy}
                      onClick={() => setAdjustConfirmStep(false)}
                      className="h-10 px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-[#C7D0DA] font-semibold cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={adjustBusy}
                      onClick={() => void commitAdjustCoins()}
                      className={`h-10 px-5 rounded-xl font-bold text-white cursor-pointer disabled:opacity-50 ${
                        adjustModalMode === 'DEDUCT'
                          ? 'bg-rose-600 hover:bg-rose-500'
                          : 'bg-emerald-600 hover:bg-emerald-500'
                      }`}
                    >
                      {adjustBusy
                        ? 'Applying...'
                        : adjustModalMode === 'DEDUCT'
                          ? 'Confirm Deduct'
                          : 'Confirm Add'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* GENERIC DESTRUCTIVE / SENSITIVE ADMIN CONFIRMATION MODAL */}
      {confirmDialog && (
        <div
          className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!confirmBusy) setConfirmDialog(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-base font-bold text-white">{confirmDialog.title}</h3>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmDialog(null)}
                className="p-1.5 rounded-lg bg-[#070A10] border border-[#24364A] text-[#91A1B5] hover:text-white cursor-pointer"
              >
                <XCircle className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[#C7D0DA] leading-relaxed">{confirmDialog.description}</p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmDialog(null)}
                className="h-10 px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-[#C7D0DA] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={async () => {
                  setConfirmBusy(true);
                  try {
                    await confirmDialog.onConfirm();
                    setConfirmDialog(null);
                  } catch (err: any) {
                    setError(err?.message || 'Action failed.');
                    setConfirmDialog(null);
                  } finally {
                    setConfirmBusy(false);
                  }
                }}
                className={`h-10 px-4 rounded-xl font-bold text-white cursor-pointer disabled:opacity-50 ${
                  confirmDialog.tone === 'danger'
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : 'rivo-electric-gradient'
                }`}
              >
                {confirmBusy ? 'Processing...' : confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
