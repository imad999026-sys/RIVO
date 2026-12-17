import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Crown,
  Gift,
  Lock,
  Sparkles,
  X,
} from 'lucide-react';
import { formatCountdownHms, getMsUntilNextIstMidnight } from '../config/dailyRewardsConfig';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import type { DailyTaskChestStatus, DailyTaskItem } from '../types/rivo';
import { CoinIcon } from './CoinIcon';
import { triggerCoinFly } from './CoinFlyAnimation';

interface DailyTasksResponse {
  tasks: DailyTaskItem[];
  chests: DailyTaskChestStatus[];
  completedTasksCount: number;
  istDateKey: string;
  msUntilReset: number;
  hasActiveVip: boolean;
  walletBalance: number;
}

interface DailyTasksSheetProps {
  open: boolean;
  onClose: () => void;
  onNavigateAction: (action: DailyTaskItem['actionHint']) => void;
  onOpenVipCenter?: () => void;
  /** When true renders inline without full-screen backdrop (for TasksScreen compatibility) */
  inline?: boolean;
}

export const DailyTasksSheet: React.FC<DailyTasksSheetProps> = ({
  open,
  onClose,
  onNavigateAction,
  onOpenVipCenter,
  inline = false,
}) => {
  const { refreshAccount } = useAuth();
  const [tasks, setTasks] = useState<DailyTaskItem[]>([]);
  const [chests, setChests] = useState<DailyTaskChestStatus[]>([]);
  const [completedTasksCount, setCompletedTasksCount] = useState(0);
  const [hasActiveVip, setHasActiveVip] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [countdownText, setCountdownText] = useState(() =>
    formatCountdownHms(getMsUntilNextIstMidnight())
  );

  const loadTasks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<DailyTasksResponse>('/api/tasks');
      setTasks(Array.isArray(res.tasks) ? res.tasks : []);
      setChests(Array.isArray(res.chests) ? res.chests : []);
      setCompletedTasksCount(res.completedTasksCount || 0);
      setHasActiveVip(Boolean(res.hasActiveVip));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Unable to load daily tasks.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open && !inline) return;
    setFeedback(null);
    void loadTasks();
    const tick = () => setCountdownText(formatCountdownHms(getMsUntilNextIstMidnight()));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [open, inline, loadTasks]);

  const handleClaimTask = async (task: DailyTaskItem) => {
    if (busyId) return;
    setBusyId(task.id);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        tasks: DailyTaskItem[];
        chests: DailyTaskChestStatus[];
        completedTasksCount: number;
        pointsAwarded?: number;
        xpAwarded: number;
        dailyCapReached?: boolean;
      }>(`/api/tasks/${encodeURIComponent(task.id)}/claim`, { method: 'POST' });
      setTasks(res.tasks);
      setChests(res.chests);
      setCompletedTasksCount(res.completedTasksCount);
      const pts = Number(res.pointsAwarded ?? res.xpAwarded ?? 0);
      setFeedback({
        type: 'ok',
        text:
          pts > 0
            ? `Claimed +${pts.toLocaleString()} level pt${pts === 1 ? '' : 's'}!`
            : 'Task claimed! Daily bonus limit (10 pts/day) reached.',
      });
      await refreshAccount();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Could not claim task reward.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleClaimChest = async (chest: DailyTaskChestStatus) => {
    if (busyId) return;
    if (chest.status === 'VIP_LOCKED') {
      if (onOpenVipCenter) {
        onClose();
        onOpenVipCenter();
      } else {
        setFeedback({ type: 'err', text: 'Purchase a VIP plan to unlock the VIP-only chest.' });
      }
      return;
    }
    if (chest.status !== 'CLAIMABLE') return;

    setBusyId(chest.id);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        chests: DailyTaskChestStatus[];
        coinsAwarded: number;
        itemAwarded: string | null;
      }>(`/api/tasks/chests/${encodeURIComponent(chest.id)}/claim`, { method: 'POST' });
      setChests(res.chests);
      if (res.coinsAwarded > 0) {
        triggerCoinFly({ amount: res.coinsAwarded });
      }
      setFeedback({
        type: 'ok',
        text: `Opened chest: +${res.coinsAwarded.toLocaleString()} RIVO Coins${
          res.itemAwarded ? ` + ${res.itemAwarded}` : ''
        }!`,
      });
      await refreshAccount();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Unable to open chest.' });
    } finally {
      setBusyId(null);
    }
  };

  if (!open && !inline) return null;

  const progressPct = Math.min(100, Math.round((Math.min(4, completedTasksCount) / 4) * 100));

  const sheetBody = (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`w-full max-w-lg bg-[#0F1826] border border-[#24364A] text-white shadow-2xl flex flex-col overflow-hidden ${
        inline ? 'rounded-3xl mx-auto' : 'max-h-[88dvh] rounded-t-[28px] sm:rounded-[28px]'
      }`}
    >
      {/* Header */}
      <div className="px-5 pt-4 pb-3.5 border-b border-[#24364A] bg-[#111C2D] flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold font-display text-white">Daily Task</h2>
          <p className="text-[11px] text-[#91A1B5] inline-flex items-center gap-1.5 font-mono-num tabular-nums mt-0.5">
            <Clock className="w-3.5 h-3.5 text-[#38B6FF]" />
            <span>Resets 00:00 IST · {countdownText}</span>
          </p>
        </div>
        {!inline && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Daily Task"
            className="w-9 h-9 rounded-full bg-[#162336] hover:bg-[#1F314A] border border-[#24364A] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* 4 Progress Chests Row */}
        <div className="rounded-2xl bg-[#111A28] border border-[#24364A] p-3.5 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#C7D0DA]">
              Daily Progress ({Math.min(5, completedTasksCount)}/5 tasks)
            </span>
            <span className="text-[11px] font-mono-num text-[#38B6FF] font-semibold">
              Open chests for Coins &amp; Items
            </span>
          </div>

          {/* Progress track */}
          <div className="h-2 rounded-full bg-[#1B293D] overflow-hidden">
            <div
              className="h-full rounded-full rivo-electric-gradient transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="grid grid-cols-4 gap-2">
            {chests.map((chest) => {
              const isClaimable = chest.status === 'CLAIMABLE';
              const isClaimed = chest.status === 'CLAIMED';
              const isVipLocked = chest.status === 'VIP_LOCKED';
              const isBusy = busyId === chest.id;

              return (
                <button
                  key={chest.id}
                  type="button"
                  disabled={isBusy || isClaimed || chest.status === 'LOCKED'}
                  onClick={() => void handleClaimChest(chest)}
                  className={`relative rounded-xl p-2 border flex flex-col items-center text-center gap-1 transition-all ${
                    isClaimed
                      ? 'bg-emerald-500/12 border-emerald-400/40 text-emerald-300 cursor-default'
                      : isClaimable
                        ? 'bg-[#087FFF]/20 border-[#38B6FF] text-white shadow-[0_0_12px_rgba(56,182,255,0.28)] cursor-pointer active:scale-95'
                        : isVipLocked
                          ? 'bg-amber-500/10 border-amber-400/40 text-amber-200 cursor-pointer hover:bg-amber-500/15'
                          : 'bg-[#0C1420] border-[#24364A]/80 text-[#91A1B5] cursor-default'
                  }`}
                >
                  {chest.vipOnly && (
                    <span className="px-1.5 py-0.5 rounded bg-gradient-to-r from-amber-400 to-yellow-500 text-[#1A1100] text-[8px] font-black uppercase tracking-wider leading-none">
                      VIP only
                    </span>
                  )}

                  <div className="w-9 h-9 rounded-xl bg-black/25 flex items-center justify-center mt-0.5">
                    {isClaimed ? (
                      <Check className="w-4 h-4 text-emerald-400" />
                    ) : isVipLocked ? (
                      <div className="relative">
                        <Crown className="w-4 h-4 text-amber-300" />
                        <Lock className="w-2.5 h-2.5 text-white absolute -bottom-0.5 -right-1" />
                      </div>
                    ) : (
                      <Gift
                        className={`w-4 h-4 ${
                          isClaimable ? 'text-amber-300 animate-bounce' : 'text-[#91A1B5]'
                        }`}
                      />
                    )}
                  </div>

                  <p className="text-[10px] font-bold font-mono-num text-white leading-none">
                    {chest.rewardCoins.toLocaleString('en-IN')}
                  </p>
                  <p className="text-[9px] text-[#91A1B5] leading-tight truncate w-full">
                    {chest.rewardItemName
                      ? chest.rewardItemName.includes('×1')
                        ? '+1 Gift'
                        : '+Item'
                      : chest.label}
                  </p>
                  <span className="text-[9px] font-semibold text-[#38B6FF]">
                    {isClaimed
                      ? 'Opened'
                      : isClaimable
                        ? 'Open'
                        : isVipLocked && !hasActiveVip
                          ? 'Get VIP'
                          : `${chest.requiredTasks} task${chest.requiredTasks > 1 ? 's' : ''}`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {feedback && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs border ${
              feedback.type === 'ok'
                ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                : 'bg-rose-500/15 border-rose-400/40 text-rose-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* 5 Daily Tasks List */}
        {loading ? (
          <div className="space-y-2.5">
            {[0, 1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-[68px] rounded-2xl bg-[#111A28] border border-[#24364A]/60 animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="space-y-2.5">
            {tasks.map((task) => {
              const pct = Math.min(100, Math.round((task.progress / Math.max(1, task.target)) * 100));
              const isBusy = busyId === task.id;
              return (
                <div
                  key={task.id}
                  className="rounded-2xl bg-[#111A28] border border-[#24364A] px-3.5 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{task.title}</p>
                      <span className="px-2 py-0.5 rounded-full bg-[#087FFF]/18 border border-[#087FFF]/35 text-[10px] font-bold font-mono-num text-[#38B6FF] shrink-0">
                        +{(task.rewardPoints ?? task.rewardExp)} pt{(task.rewardPoints ?? task.rewardExp) === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-1.5 rounded-full bg-[#1C293E] overflow-hidden max-w-[160px]">
                        <div
                          className="h-full rounded-full rivo-electric-gradient transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-mono-num text-[#91A1B5] tabular-nums shrink-0">
                        {task.progress}/{task.target}
                        {task.unitLabel ? ` ${task.unitLabel}` : ''}
                      </span>
                    </div>
                  </div>

                  <div className="shrink-0">
                    {task.status === 'CLAIMED' ? (
                      <span className="min-w-[68px] h-9 px-3 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-1">
                        <Check className="w-3.5 h-3.5" />
                        <span>Done</span>
                      </span>
                    ) : task.status === 'CLAIMABLE' ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleClaimTask(task)}
                        className="min-w-[68px] h-9 px-3.5 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 text-[#1A1100] text-xs font-extrabold inline-flex items-center justify-center cursor-pointer active:scale-95 transition-transform disabled:opacity-50"
                      >
                        {isBusy ? '...' : 'Claim'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigateAction(task.actionHint);
                        }}
                        className="min-w-[68px] h-9 px-3.5 rounded-full rivo-electric-gradient hover:brightness-110 text-white text-xs font-bold inline-flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
                      >
                        Go
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Footnote on VIP Chest & Level Points */}
        <div className="flex items-center justify-between text-[11px] text-[#91A1B5] pt-1">
          <span className="inline-flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-[#38B6FF]" />
            <span>Tasks award up to 10 level pts/day · Chests award Coins &amp; Items</span>
          </span>
          <CoinIcon size="xs" />
        </div>
      </div>
    </div>
  );

  if (inline) {
    return sheetBody;
  }

  return (
    <div
      className="fixed inset-0 z-[88] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      {sheetBody}
    </div>
  );
};
