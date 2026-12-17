import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Bell,
  Calendar,
  CheckCircle2,
  Crown,
  Eye,
  FileText,
  Flag,
  Gamepad2,
  Gift,
  Heart,
  LayoutDashboard,
  LifeBuoy,
  Mic,
  QrCode,
  Receipt,
  Search,
  Shield,
  Trophy,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { getCumulativeRoomPointsForLevel } from '../config/levelConfig';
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
import type {
  AdminAuditLog,
  AdminRole,
  CoinLedgerEntry,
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
  | 'GRANT_BADGE';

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
  const [users, setUsers] = useState<any[]>([]);
  const [userLookupQuery, setUserLookupQuery] = useState('');
  const [userLookupResult, setUserLookupResult] = useState<{
    user: any;
    wallet: any;
    orders: UnifiedPaymentOrder[];
    ledger: CoinLedgerEntry[];
  } | null>(null);
  const [userLookupBusy, setUserLookupBusy] = useState(false);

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
  const [vipTiers, setVipTiers] = useState<VipTierConfig[]>([]);
  const [rankings, setRankings] = useState<RankingEntry[]>([]);
  const [rooms, setRooms] = useState<VoiceRoom[]>([]);
  const [roomLevelConfig, setRoomLevelConfig] = useState<RoomLevelThresholdConfig[]>([]);
  const [levelExpDrafts, setLevelExpDrafts] = useState<Record<number, string>>({});
  const [gamesData, setGamesData] = useState<{
    sessions: any[];
    matchHistory: any[];
    gameConfig?: {
      platformRewardPoolBalance: number;
      entryModes: {
        id: string;
        label: string;
        entryFeeCoins: number;
        winningPrizeCoins: number;
        enabled: boolean;
      }[];
    };
  }>({
    sessions: [],
    matchHistory: [],
  });
  const [poolFundAmount, setPoolFundAmount] = useState(50000);
  const [savingGameCfg, setSavingGameCfg] = useState(false);
  const [events, setEvents] = useState<RivoEvent[]>([]);
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);

  // Forms
  const [coinTargetUid, setCoinTargetUid] = useState('');
  const [coinMode, setCoinMode] = useState<'DEDUCT' | 'ADD'>('DEDUCT');
  const [coinAmount, setCoinAmount] = useState(500);
  const [coinReason, setCoinReason] = useState('');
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

  const canAdjustCoins = adminRole === 'SUPER_ADMIN' || adminRole === 'FINANCE_ADMIN';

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
  };

  const commitAdjustCoins = async () => {
    if (!adjustModalTarget || adjustBusy) return;
    const rawAmount = Math.floor(Number(adjustModalAmount));
    const trimmedReason = adjustModalReason.trim();
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      setAdjustModalError('Enter a valid positive coin amount.');
      setAdjustConfirmStep(false);
      return;
    }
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

  const canAccess = (roles: AdminRole[]) =>
    adminRole === 'SUPER_ADMIN' || roles.includes(adminRole);

  const loadModule = useCallback(async () => {
    setError(null);
    try {
      if (module === 'OVERVIEW') {
        const res = await apiRequest('/api/admin/overview');
        setOverview(res);
      } else if (module === 'USERS' || module === 'COINS' || module === 'ROLES') {
        const res = await apiRequest<{ users: any[] }>('/api/admin/users');
        setUsers(res.users);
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
        const res = await apiRequest<{ tiers: VipTierConfig[] }>('/api/vip');
        setVipTiers(res.tiers);
      } else if (module === 'RANKINGS') {
        const res = await apiRequest<{ entries: RankingEntry[] }>('/api/rankings?type=CHARM');
        setRankings(res.entries);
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
        const [res, cfg] = await Promise.all([
          apiRequest<{ sessions: any[]; matchHistory: any[] }>('/api/games'),
          apiRequest<{ gameConfig: any }>('/api/admin/games/config').catch(() => ({
            gameConfig: undefined,
          })),
        ]);
        setGamesData({
          sessions: res.sessions || [],
          matchHistory: res.matchHistory || [],
          gameConfig: cfg.gameConfig,
        });
      } else if (module === 'EVENTS') {
        const res = await apiRequest<{ events: RivoEvent[] }>('/api/events');
        setEvents(res.events);
      } else if (module === 'REPORTS') {
        const res = await apiRequest<{ reports: ModerationReport[] }>('/api/admin/reports');
        setReports(res.reports);
      } else if (module === 'AUDIT') {
        const res = await apiRequest<{ auditLogs: AdminAuditLog[] }>('/api/admin/audit-logs');
        setAuditLogs(res.auditLogs);
      } else if (module === 'MARRIAGE') {
        const res = await apiRequest<any>('/api/admin/marriage');
        setMarriageAdminData(res);
        if (res.config) {
          setMarriageCfgDraft(res.config as MarriageConfig);
        }
      } else if (module === 'SUPPORT') {
        const qs =
          supportStatusFilter !== 'ALL'
            ? `?status=${encodeURIComponent(supportStatusFilter)}`
            : '';
        const res = await apiRequest<{ tickets: SupportTicketRecord[] }>(
          `/api/admin/support/tickets${qs}`
        );
        setSupportTickets(res.tickets || []);
      }
    } catch (err: any) {
      setError(err.message);
    }
  }, [module, utrSearch, supportStatusFilter, orderStatusFilter, orderSearch]);

  useEffect(() => {
    void loadModule();
  }, [loadModule]);

  const navItems: {
    id: AdminModule;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    roles: AdminRole[];
  }[] = [
    { id: 'OVERVIEW', label: 'Dashboard', icon: LayoutDashboard, roles: ['SUPER_ADMIN', 'FINANCE_ADMIN', 'MODERATOR', 'GIFT_MANAGER', 'EVENT_MANAGER'] },
    { id: 'USERS', label: '1. Users', icon: Users, roles: ['SUPER_ADMIN', 'MODERATOR', 'FINANCE_ADMIN'] },
    { id: 'PAYMENTS', label: '2. Payments & UTR', icon: Receipt, roles: ['SUPER_ADMIN', 'FINANCE_ADMIN'] },
    { id: 'QR', label: '3. QR Methods', icon: QrCode, roles: ['SUPER_ADMIN', 'FINANCE_ADMIN'] },
    {
      id: 'COINS',
      label: '4. Coin Adjustments',
      icon: ({ className }) => <CoinIcon size="xs" className={className} />,
      roles: ['SUPER_ADMIN', 'FINANCE_ADMIN'],
    },
    { id: 'GIFTS', label: '5. Gift Store & Approvals', icon: Gift, roles: ['SUPER_ADMIN', 'GIFT_MANAGER'] },
    {
      id: 'GIFT_REVIEW',
      label: 'Gift Review',
      icon: CheckCircle2,
      roles: ['SUPER_ADMIN', 'GIFT_MANAGER', 'MODERATOR', 'FINANCE_ADMIN', 'EVENT_MANAGER'],
    },
    { id: 'VIP', label: '6. VIP Config', icon: Crown, roles: ['SUPER_ADMIN'] },
    { id: 'RANKINGS', label: '7. Charm & Ranks', icon: Trophy, roles: ['SUPER_ADMIN', 'MODERATOR'] },
    { id: 'ROOMS', label: '8. Voice Rooms', icon: Mic, roles: ['SUPER_ADMIN', 'MODERATOR'] },
    { id: 'GAMES', label: '9. Games Monitor', icon: Gamepad2, roles: ['SUPER_ADMIN', 'MODERATOR'] },
    { id: 'EVENTS', label: '10. Events', icon: Calendar, roles: ['SUPER_ADMIN', 'EVENT_MANAGER'] },
    { id: 'REPORTS', label: '11. Reports', icon: Flag, roles: ['SUPER_ADMIN', 'MODERATOR'] },
    { id: 'NOTIFICATIONS', label: '12. Broadcasts', icon: Bell, roles: ['SUPER_ADMIN', 'EVENT_MANAGER'] },
    { id: 'ROLES', label: '13. Admin Roles', icon: Shield, roles: ['SUPER_ADMIN'] },
    { id: 'AUDIT', label: '14. Audit Logs', icon: FileText, roles: ['SUPER_ADMIN', 'FINANCE_ADMIN', 'MODERATOR'] },
    { id: 'MARRIAGE', label: '15. Marriage Hall', icon: Heart, roles: ['SUPER_ADMIN', 'MODERATOR'] },
    { id: 'SUPPORT', label: '16. Help & Support', icon: LifeBuoy, roles: ['SUPER_ADMIN', 'MODERATOR', 'FINANCE_ADMIN'] },
    {
      id: 'BATCHES',
      label: '17. Batch Management',
      icon: Award,
      roles: ['SUPER_ADMIN', 'FINANCE_ADMIN', 'EVENT_MANAGER', 'GIFT_MANAGER', 'MODERATOR'],
    },
    {
      id: 'GRANT_BADGE',
      label: 'Grant item',
      icon: Award,
      roles: ['SUPER_ADMIN', 'EVENT_MANAGER'],
    },
  ];

  return (
    <div className="min-h-screen bg-[#070A10] text-white flex flex-col lg:flex-row">
      {/* Separate Admin Sidebar */}
      <aside className="lg:w-64 shrink-0 bg-[#0B111C] border-b lg:border-b-0 lg:border-r border-[#24364A] p-4 flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <RivoLogo size="sm" />
          <button
            type="button"
            onClick={onExitAdmin}
            className="px-2.5 py-1.5 rounded-lg bg-[#111A28] border border-[#24364A] text-xs text-[#C7D0DA] hover:text-white inline-flex items-center gap-1 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> App
          </button>
        </div>

        <div className="px-3 py-2 rounded-xl bg-[#087FFF]/15 border border-[#087FFF]/40 text-xs">
          <p className="text-[#91A1B5]">Authenticated Role</p>
          <p className="font-mono-num font-semibold text-[#38B6FF]">{adminRole}</p>
        </div>

        <nav className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible pb-1">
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
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-medium flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer ${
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
      <main className="flex-1 p-5 sm:p-8 space-y-6 overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[#24364A] pb-4">
          <div>
            <p className="text-xs text-[#91A1B5]">RIVO Operations Console · Backend RBAC Enforced</p>
            <h1 className="text-2xl font-bold mt-0.5">
              {navItems.find((n) => n.id === module)?.label}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => loadModule()}
            className="px-3.5 py-2 rounded-xl bg-[#111A28] border border-[#24364A] text-xs text-[#C7D0DA] hover:text-white cursor-pointer"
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
                { label: 'Total Users', value: overview.metrics.totalUsers },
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
                    </div>
                    <p className="text-[#91A1B5] font-mono-num">
                      UID: {userLookupResult.user.uid} · Email: {userLookupResult.user.email}
                    </p>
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

            <div className="rounded-xl bg-[#111A28] border border-[#24364A] overflow-x-auto">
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
                  {users.map((u) => (
                    <tr key={u.uid}>
                      <td className="p-3.5 font-medium text-white">
                        <button
                          type="button"
                          onClick={async () => {
                            setUserLookupQuery(u.uid);
                            try {
                              const res = await apiRequest<{ results: any[] }>(
                                `/api/admin/users/lookup?q=${encodeURIComponent(u.uid)}`
                              );
                              if (res.results?.[0]) setUserLookupResult(res.results[0]);
                            } catch {
                              // ignore
                            }
                          }}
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
                        {(['ACTIVE', 'SUSPENDED', 'BANNED'] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/api/admin/users/${u.uid}`, {
                                method: 'PATCH',
                                body: { status: st },
                              });
                              setNotice(`Updated ${u.username} status to ${st}.`);
                              void loadModule();
                            }}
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
                  ))}
                </tbody>
              </table>
            </div>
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
              {paymentMethods.map((pm) => (
                <div
                  key={pm.id}
                  className="rounded-xl bg-[#111A28] border border-[#24364A] p-4 flex items-center justify-between gap-4 text-xs"
                >
                  <div>
                    <p className="text-sm font-semibold text-white">{pm.name}</p>
                    <p className="font-mono-num text-[#38B6FF]">{pm.upiId}</p>
                    <p className="text-[#91A1B5]">Payee: {pm.payeeName}</p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/admin/payment-methods/${pm.id}`, {
                        method: 'PATCH',
                        body: { isActive: !pm.isActive },
                      });
                      setNotice(`Payment method ${pm.isActive ? 'disabled' : 'enabled'}.`);
                      void loadModule();
                    }}
                    className={`px-3.5 py-2 rounded-lg border font-semibold cursor-pointer ${
                      pm.isActive
                        ? 'border-emerald-500/40 text-emerald-300'
                        : 'border-[#24364A] text-[#91A1B5]'
                    }`}
                  >
                    {pm.isActive ? 'Active (Disable)' : 'Disabled (Enable)'}
                  </button>
                </div>
              ))}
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
              className="max-w-lg rounded-xl bg-[#111A28] border border-[#24364A] p-6 space-y-4"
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

        {/* VIP CONFIG */}
        {module === 'VIP' && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {vipTiers.map((t) => (
              <div key={t.level} className="rounded-xl bg-[#111A28] border border-[#24364A] p-4 space-y-2 text-xs">
                <div className="flex items-center gap-2.5 overflow-visible">
                  <RivoVipBadge level={t.level} size="sm" />
                  <p className="text-sm font-semibold text-white">VIP {t.level} · {t.name}</p>
                </div>
                <p className="font-mono-num text-[#91A1B5]">
                  Min Points: {t.minPoints.toLocaleString()} ·{' '}
                  {t.packagePriceCoins ? `${t.packagePriceCoins.toLocaleString()} coins` : 'INR Subscription'}
                </p>
                <p className="text-[#38B6FF]">Entrance: {t.entranceType}</p>
              </div>
            ))}
          </div>
        )}

        {/* RANKINGS */}
        {module === 'RANKINGS' && (
          <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-3 text-xs">
            <h2 className="text-sm font-semibold">Verified Charm Top 50 Snapshot</h2>
            {rankings.length === 0 ? (
              <p className="text-[#91A1B5]">No verified transactions recorded yet.</p>
            ) : (
              rankings.map((r, idx) => (
                <div key={`${r.entityId || 'rank'}_${idx}`} className="flex justify-between py-2 border-b border-[#24364A]/60">
                  <span>#{r.rank} {r.name} ({r.subtitle})</span>
                  <span className="font-mono-num text-[#38B6FF]">{r.score.toLocaleString()}</span>
                </div>
              ))
            )}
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
                          onClick={async () => {
                            await apiRequest(`/api/admin/rooms/${r.id}/close`, { method: 'POST' });
                            setNotice(`Closed room ${r.title}.`);
                            void loadModule();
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
                      disabled={savingGameCfg}
                      onClick={async () => {
                        setSavingGameCfg(true);
                        try {
                          await apiRequest('/api/admin/games/pool/fund', {
                            method: 'POST',
                            body: { amountCoins: poolFundAmount },
                          });
                          setNotice(`Added ${poolFundAmount.toLocaleString()} coins to Game Reward Pool.`);
                          await loadModule();
                        } catch (err: any) {
                          setError(err.message || 'Could not fund reward pool.');
                        } finally {
                          setSavingGameCfg(false);
                        }
                      }}
                      className="h-10 px-4 rounded-lg rivo-electric-gradient text-white font-bold cursor-pointer"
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
                    <button
                      type="button"
                      disabled={savingGameCfg}
                      onClick={async () => {
                        if (!gamesData.gameConfig) return;
                        setSavingGameCfg(true);
                        try {
                          await apiRequest('/api/admin/games/config', {
                            method: 'PATCH',
                            body: { entryModes: gamesData.gameConfig.entryModes },
                          });
                          setNotice('Game Center coin entry & prize modes updated.');
                          await loadModule();
                        } catch (err: any) {
                          setError(err.message || 'Could not save game modes.');
                        } finally {
                          setSavingGameCfg(false);
                        }
                      }}
                      className="h-9 px-4 rounded-lg bg-gradient-to-r from-[#F5C451] to-[#D97706] text-[#140B02] font-extrabold cursor-pointer"
                    >
                      {savingGameCfg ? 'Saving...' : 'Save Modes'}
                    </button>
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
                          <span className="truncate">{m.id}</span>
                        </label>
                        <div className="col-span-4">
                          <span className="text-[10px] text-[#91A1B5] block">Entry Coins</span>
                          <input
                            type="number"
                            min={0}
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

            <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-3">
              <h2 className="text-sm font-semibold">
                Live Sessions ({gamesData.sessions.length}) · Recorded Matches ({gamesData.matchHistory.length})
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
                  {rep.status === 'OPEN' && (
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
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiRequest('/api/admin/notifications/broadcast', {
                method: 'POST',
                body: { title: broadcastTitle, body: broadcastBody },
              });
              setBroadcastTitle('');
              setBroadcastBody('');
              setNotice('System announcement broadcast dispatched to all connected clients.');
            }}
            className="max-w-lg rounded-xl bg-[#111A28] border border-[#24364A] p-6 space-y-4"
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
        )}

        {/* ADMIN ROLES (SUPER_ADMIN ONLY) */}
        {module === 'ROLES' && (
          <div className="grid lg:grid-cols-12 gap-5">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setError(null);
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
                <option value="SUPER_ADMIN">superAdmin (Full Access &amp; Role Management)</option>
                <option value="FINANCE_ADMIN">admin — Payments, Coins &amp; VIP Verification</option>
                <option value="MODERATOR">MODERATOR (Users, Rooms, Reports)</option>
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
              className="w-full max-w-md rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 text-xs shadow-2xl"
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
    </div>
  );
}
