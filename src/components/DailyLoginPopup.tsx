import React, { useEffect, useState } from 'react';
import { Check, Clock, Gift, Sparkles, X } from 'lucide-react';
import {
  DAILY_LOGIN_REWARDS,
  DAY1_BONUS_CHOICES,
  formatCountdownHms,
  getMsUntilNextIstMidnight,
  type DailyLoginDayReward,
} from '../config/dailyRewardsConfig';
import { apiRequest } from '../lib/api';
import type { DailyLoginStatusPayload } from '../types/rivo';
import { CoinIcon } from './CoinIcon';
import { triggerCoinFly } from './CoinFlyAnimation';

interface DailyLoginPopupProps {
  open: boolean;
  status: DailyLoginStatusPayload | null;
  onClose: () => void;
  onClaimed: (nextStatus: DailyLoginStatusPayload, coinsAwarded: number, bonusLabel: string | null) => void;
}

export const DailyLoginPopup: React.FC<DailyLoginPopupProps> = ({
  open,
  status,
  onClose,
  onClaimed,
}) => {
  const [bonusChoice, setBonusChoice] = useState<'frame' | 'entrance'>('frame');
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [claimedResult, setClaimedResult] = useState<{
    day: number;
    coins: number;
    bonusLabel: string | null;
  } | null>(null);
  const [countdownText, setCountdownText] = useState(() =>
    formatCountdownHms(getMsUntilNextIstMidnight())
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    const tick = () => {
      setCountdownText(formatCountdownHms(getMsUntilNextIstMidnight()));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [open]);

  if (!open || !status) return null;

  const activeDay = Math.min(7, Math.max(1, status.streakDay || 1));
  const activeReward: DailyLoginDayReward =
    DAILY_LOGIN_REWARDS.find((r) => r.day === activeDay) || DAILY_LOGIN_REWARDS[0];
  const comingUpRewards = DAILY_LOGIN_REWARDS.filter((r) => r.day >= 2);
  const isClaimedToday = status.alreadyClaimedToday || !status.canClaimToday;

  const handleClaim = async () => {
    if (claiming || isClaimedToday) return;
    setClaiming(true);
    setError(null);
    try {
      const res = await apiRequest<{
        status: DailyLoginStatusPayload;
        claimedDay: number;
        coinsAwarded: number;
        bonusLabel: string | null;
      }>('/api/daily-login/claim', {
        method: 'POST',
        body: { bonusChoice },
      });
      setClaimedResult({
        day: res.claimedDay,
        coins: res.coinsAwarded,
        bonusLabel: res.bonusLabel,
      });
      if (res.coinsAwarded > 0) {
        triggerCoinFly({ amount: res.coinsAwarded });
      }
      onClaimed(res.status, res.coinsAwarded, res.bonusLabel);
    } catch (err: any) {
      setError(err?.message || 'Unable to claim today’s login reward.');
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[92] bg-black/82 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[92dvh] pb-safe overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#0F1826] border border-[#24364A] text-white shadow-2xl"
      >
        {/* Top Banner Header */}
        <div className="relative px-5 pt-5 pb-4 bg-gradient-to-b from-[#087FFF]/25 via-[#111E32] to-[#0F1826] border-b border-[#24364A]/70">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#38B6FF]">
                7-Day Check-In Streak
              </p>
              <h2 className="text-xl font-bold font-display text-white mt-0.5">
                Daily Login Rewards
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close daily login popup"
              className="w-9 h-9 rounded-full bg-[#162336] hover:bg-[#1E2F47] border border-[#24364A] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {status.streakResetNotice && !isClaimedToday && (status.skippedDays?.length || 0) > 0 && (
            <p className="mt-2 text-[11px] text-amber-300">
              Missed {status.skippedDays.map((d) => `Day ${d}`).join(', ')} marked as Skipped — continuing your schedule at Day {activeDay}.
            </p>
          )}

          {/* 7-Day Row */}
          <div className="mt-4 grid grid-cols-7 gap-1 sm:gap-1.5">
            {DAILY_LOGIN_REWARDS.map((item) => {
              const isClaimed = status.claimedDays.includes(item.day);
              const isSkipped = (status.skippedDays || []).includes(item.day) && !isClaimed;
              const isToday = item.day === activeDay;
              return (
                <div
                  key={item.day}
                  title={isSkipped ? `Day ${item.day} missed (Skipped)` : `Day ${item.day}`}
                  className={`rounded-xl py-2 px-0.5 sm:px-1 flex flex-col items-center justify-center border text-center transition-all ${
                    isClaimed
                      ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-300'
                      : isSkipped
                        ? 'bg-rose-950/30 border-rose-500/35 text-rose-300/80 opacity-75'
                        : isToday
                          ? 'bg-[#087FFF]/25 border-[#38B6FF] text-white shadow-[0_0_12px_rgba(56,182,255,0.3)]'
                          : 'bg-[#111A28] border-[#24364A]/80 text-[#91A1B5]'
                  }`}
                >
                  <span className="text-[10px] font-bold leading-none">D{item.day}</span>
                  <div className="mt-1 w-6 h-6 rounded-full flex items-center justify-center bg-black/25">
                    {isClaimed ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : isSkipped ? (
                      <X className="w-3.5 h-3.5 text-rose-400" />
                    ) : item.bonusType === 'GIFT_PACKAGE' || item.bonusType === 'MYSTERY_GIFT' ? (
                      <Gift className="w-3.5 h-3.5 text-amber-300" />
                    ) : item.bonusType === 'ENTRANCE' || item.bonusType === 'CHOICE_FRAME_OR_ENTRANCE' ? (
                      <Sparkles className="w-3.5 h-3.5 text-[#38B6FF]" />
                    ) : (
                      <CoinIcon size="xs" />
                    )}
                  </div>
                  <span className="mt-1 text-[9px] font-mono-num tabular-nums font-bold leading-none">
                    {isSkipped ? 'Skip' : item.coins}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-5 space-y-4">
          {/* Big Reward Panel for Current Active Day */}
          <div className="rounded-2xl bg-gradient-to-br from-[#162740] via-[#111A28] to-[#131F33] border border-[#38B6FF]/40 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#38B6FF] uppercase tracking-wider">
                Day {activeReward.day} Reward
              </span>
              <span className="text-[11px] font-mono-num text-[#91A1B5]">
                {activeReward.title}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center shrink-0">
                <CoinIcon size="lg" />
              </div>
              <div className="min-w-0">
                <p className="text-2xl font-extrabold font-mono-num text-white tabular-nums leading-tight">
                  {activeReward.coins.toLocaleString('en-IN')} RIVO Coins
                </p>
                <p className="text-xs text-[#C7D0DA] mt-0.5">
                  {activeReward.day === 1
                    ? '+ Pick your 1-day bonus item below'
                    : activeReward.bonusType === 'FRAME'
                      ? `+ ${activeReward.frameName} (${activeReward.frameDurationDays || 1}d)`
                      : activeReward.bonusType === 'ENTRANCE'
                        ? `+ ${activeReward.entranceName} (${activeReward.entranceDurationDays || 1}d)`
                        : activeReward.bonusType === 'GIFT_PACKAGE' ||
                            activeReward.bonusType === 'MYSTERY_GIFT'
                          ? `+ ${activeReward.giftName || 'Heart Balloons'} (Package ×1 · +${activeReward.giftCharm || 10} Charm)`
                          : 'Credited instantly to your wallet'}
                </p>
              </div>
            </div>

            {/* Day 1 Bonus Choice: 1-day Avatar Frame OR 1-day Entrance Effect */}
            {activeReward.day === 1 && !isClaimedToday && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                {DAY1_BONUS_CHOICES.map((opt) => {
                  const selected = bonusChoice === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setBonusChoice(opt.id)}
                      className={`min-h-[54px] rounded-xl p-2.5 border text-left flex items-center gap-2 transition-all cursor-pointer ${
                        selected
                          ? 'bg-[#087FFF]/20 border-[#38B6FF] text-white'
                          : 'bg-[#0B121E] border-[#24364A] text-[#91A1B5] hover:text-white'
                      }`}
                    >
                      {opt.previewImageUrl ? (
                        <img
                          src={opt.previewImageUrl}
                          alt={opt.label}
                          className="w-8 h-8 rounded-lg object-contain shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-lg bg-[#087FFF]/20 flex items-center justify-center shrink-0">
                          <Sparkles className="w-4 h-4 text-[#38B6FF]" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold leading-tight truncate">{opt.label}</p>
                        <p className="text-[10px] text-[#91A1B5]">1 day bonus</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Days 2–7 Coming-Up Cards */}
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#91A1B5] mb-2">
              Coming Up (Days 2–7)
            </p>
            <div className="grid grid-cols-3 gap-2">
              {comingUpRewards.map((item) => {
                const done = status.claimedDays.includes(item.day);
                const skipped = (status.skippedDays || []).includes(item.day) && !done;
                return (
                    <div
                      key={item.day}
                      className={`rounded-xl p-2.5 border text-center space-y-1 ${
                        done
                          ? 'bg-emerald-500/10 border-emerald-400/35'
                          : skipped
                            ? 'bg-rose-950/25 border-rose-500/30 opacity-75'
                            : item.bonusType === 'GIFT_PACKAGE' || item.bonusType === 'MYSTERY_GIFT'
                              ? 'bg-amber-500/10 border-amber-400/35'
                              : 'bg-[#111A28] border-[#24364A]/80'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px] font-bold">
                        <span className="text-[#91A1B5]">Day {item.day}</span>
                        {done ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : skipped ? (
                          <span className="text-[9px] text-rose-400 font-bold">Skipped</span>
                        ) : null}
                      </div>
                      <div className="h-8 flex items-center justify-center">
                        {item.frameImageUrl ? (
                          <img
                            src={item.frameImageUrl}
                            alt={item.frameName}
                            className="w-8 h-8 object-contain"
                          />
                        ) : item.giftImageUrl &&
                          (item.bonusType === 'GIFT_PACKAGE' ||
                            item.bonusType === 'MYSTERY_GIFT') ? (
                          <img
                            src={item.giftImageUrl}
                            alt={item.giftName || 'Free Gift'}
                            className="w-8 h-8 object-contain"
                          />
                        ) : item.bonusType === 'ENTRANCE' ? (
                          <Sparkles className="w-5 h-5 text-[#38B6FF]" />
                        ) : (
                          <CoinIcon size="sm" />
                        )}
                      </div>
                      <p className="text-[10px] font-semibold text-white leading-tight line-clamp-2">
                        {item.shortLabel}
                      </p>
                    </div>
                );
              })}
            </div>
          </div>

          {claimedResult && (
            <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/40 px-3.5 py-2.5 text-xs text-emerald-200">
              Claimed Day {claimedResult.day}: +{claimedResult.coins.toLocaleString()} RIVO Coins
              {claimedResult.bonusLabel ? ` + ${claimedResult.bonusLabel}` : ''}. An official receipt was sent from RIVO Official.
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 px-3.5 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          {/* Claim Button */}
          <button
            type="button"
            disabled={claiming || isClaimedToday}
            onClick={() => void handleClaim()}
            className={`w-full h-12 rounded-full text-sm font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer ${
              isClaimedToday
                ? 'bg-[#162336] border border-[#24364A] text-emerald-400 cursor-default'
                : 'rivo-electric-gradient hover:brightness-110 text-white shadow-lg active:scale-[0.98]'
            }`}
          >
            {isClaimedToday ? (
              <>
                <Check className="w-4 h-4" />
                <span>Claimed Today</span>
              </>
            ) : claiming ? (
              <span>Claiming...</span>
            ) : (
              <span>Claim Day {activeReward.day} Reward</span>
            )}
          </button>

          {/* IST Midnight Countdown */}
          <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#91A1B5] font-mono-num tabular-nums pb-1">
            <Clock className="w-3.5 h-3.5 text-[#38B6FF]" />
            <span>New day at 12:00 AM (IST) · {countdownText}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
