import React from 'react';
import {
  ArrowLeft,
  Clock,
  Gift,
  Info,
  Mic,
  Shield,
  Sparkles,
} from 'lucide-react';
import {
  getEffectiveCumulativeRoomPointsForLevel,
  resolveRoomLevelProgress,
} from '../config/levelConfig';
import { getRoomRoleLimitsForLevel } from '../config/roomConfig';
import { RivoRoomLevelBadge, getRoomLevelBadgePath } from './RivoBadges';
import type { RoomLevelThresholdConfig, VoiceRoom } from '../types/rivo';

export function AdvancedRoomLevelView({
  room,
  levelConfig,
  onBack,
  onOpenGiftModal,
}: {
  room: VoiceRoom;
  levelConfig: RoomLevelThresholdConfig[];
  onBack: () => void;
  onOpenGiftModal: () => void;
}) {
  const expState = room.expState;
  const isAdvanced = room.roomType === 'ADVANCED';
  const progress = resolveRoomLevelProgress(room, levelConfig);
  const currentLevel = progress.level;

  const isCpRoom = Boolean(room.isWeddingRoom || room.marriageId || room.weddingId);
  const maxShownLevel = Math.max(10, currentLevel + 2);
  const milestoneRows = Array.from({ length: maxShownLevel }, (_, idx) => {
    const level = idx + 1;
    const cfgMatch = levelConfig.find((c) => c.level === level);
    const limits = getRoomRoleLimitsForLevel(level, isCpRoom);
    const requiredPts = getEffectiveCumulativeRoomPointsForLevel(level, levelConfig);
    return {
      level,
      maxAdmins: cfgMatch?.maxAdmins ?? limits.maxAdmins,
      maxCoOwners: cfgMatch?.maxCoOwners ?? limits.maxCoOwners,
      requiredPoints: requiredPts,
    };
  });

  const nextSettleLabel = expState?.nextExpSettlementAt
    ? new Date(expState.nextExpSettlementAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Top of next hour';

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-8">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-3.5 rounded-xl bg-[#111A28] border border-[#24364A] text-sm font-semibold text-white hover:border-[#38B6FF] inline-flex items-center gap-2 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Stage
        </button>
        <h1 className="font-display text-lg font-bold text-white">Room Level Progression</h1>
        <span className="font-mono-num text-xs text-[#91A1B5]">
          {room.permanentRoomId || room.roomCode}
        </span>
      </div>

      {/* Large Room Level Hero Emblem + Points Progress */}
      <section className="rounded-3xl bg-gradient-to-br from-[#0F1B2E] via-[#111A28] to-[#090F1A] border border-[#24364A] p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row items-center gap-6">
          {/* Approved Transparent Room Level Badge Emblem */}
          <div className="relative flex flex-col items-center justify-center shrink-0 px-2 overflow-visible">
            <img
              src={getRoomLevelBadgePath(currentLevel, room.roomType) || '/assets/badges/room/room_1.png'}
              alt={`Room Level ${currentLevel} Badge`}
              draggable={false}
              className="h-24 sm:h-28 w-auto max-w-none object-contain drop-shadow-[0_6px_18px_rgba(8,127,255,0.45)]"
            />
            <span className="font-display text-sm font-bold text-[#38B6FF] font-mono-num mt-1.5">
              Lv.{currentLevel} · {isAdvanced ? 'Advanced' : 'Room'}
            </span>
          </div>

          <div className="flex-1 w-full space-y-3 text-center sm:text-left">
            <div>
              <div className="flex items-center justify-center sm:justify-start gap-2.5 flex-wrap overflow-visible">
                <RivoRoomLevelBadge roomType={room.roomType} level={currentLevel} size="md" />
                <h2 className="font-display text-2xl font-bold text-white">{room.title}</h2>
              </div>
              <p className="text-xs text-[#91A1B5] mt-1">
                Current Leadership Capacity: <strong className="text-white">{room.roleLimits.maxAdmins} Admins</strong> ·{' '}
                <strong className="text-white">{room.roleLimits.maxCoOwners} Co-Owners</strong> (Owner additional)
              </p>
            </div>

            {/* Room Points & Next Level Target */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-num">
                <span className="text-white font-semibold">
                  Room Points: {progress.totalPoints.toLocaleString()}
                </span>
                <span className="text-[#38B6FF]">
                  Next Level (Lv.{currentLevel + 1}): {progress.pointsInLevel.toLocaleString()} /{' '}
                  {progress.pointsNeededForNext.toLocaleString()} Pts ({progress.nextLevelPoints.toLocaleString()} total)
                </span>
              </div>
              <div className="w-full h-3 rounded-full bg-[#070A10] border border-[#24364A] overflow-hidden">
                <div
                  className="h-full rivo-electric-gradient rounded-full transition-all duration-300"
                  style={{ width: `${progress.progressPct}%` }}
                />
              </div>
              <p className="text-[11px] text-[#91A1B5] font-mono-num">
                {progress.pointsRemainingToNext.toLocaleString()} points needed for Lv.{currentLevel + 1} · Automatic progressive levels forever
              </p>
            </div>
          </div>
        </div>

        {/* Awarded Points vs Voice Task Contribution */}
        <div className="grid sm:grid-cols-3 gap-4 pt-4 border-t border-[#24364A]">
          <div className="rounded-2xl bg-[#070A10]/80 border border-[#24364A] p-4">
            <p className="text-xs text-[#91A1B5]">Gift Points Today</p>
            <p className="font-display text-xl font-bold text-white font-mono-num mt-1">
              +{(expState?.todayGiftExp ?? 0).toLocaleString()} Pts
            </p>
            <p className="text-[11px] text-[#91A1B5] mt-1">
              Credited immediately per completed gift
            </p>
          </div>

          <div className="rounded-2xl bg-[#070A10]/80 border border-[#24364A] p-4">
            <p className="text-xs text-[#91A1B5]">Voice Activity Today</p>
            <p className="font-display text-xl font-bold text-[#38B6FF] font-mono-num mt-1">
              +{(expState?.dailyTaskContributionExp ?? 0).toLocaleString()} Pts
            </p>
            <p className="text-[11px] text-[#91A1B5] mt-1">
              Pending hourly batch: {(expState?.pendingHourlyExp ?? 0).toLocaleString()} Pts
            </p>
          </div>

          <div className="rounded-2xl bg-[#070A10]/80 border border-[#24364A] p-4">
            <p className="text-xs text-[#91A1B5] inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#38B6FF]" />
              Voice Activity Settlement
            </p>
            <p className="font-display text-xl font-bold text-[#C7D0DA] font-mono-num mt-1">
              {nextSettleLabel}
            </p>
            <p className="text-[11px] text-[#91A1B5] mt-1">
              Awarded today: {(expState?.dailyAwardedExp ?? 0).toLocaleString()} Pts
            </p>
          </div>
        </div>
      </section>

      {/* Tasks & Earning Rules Today */}
      <section className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-white">Room Points Earning</h3>
          <span className="text-xs text-[#91A1B5]">Server-verified · Permanent ledger</span>
        </div>

        <div className="divide-y divide-[#24364A]/60">
          {/* Sending Gifts */}
          <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#087FFF]/15 border border-[#087FFF]/35 flex items-center justify-center shrink-0">
                <Gift className="w-5 h-5 text-[#38B6FF]" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">Sending Gifts in Room</p>
                <p className="text-xs text-[#91A1B5] mt-0.5">
                  100 RIVO Coins spent = 1 Room Level Point (updates immediately on completed gift — applies to all rooms)
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <div className="text-right font-mono-num">
                <p className="text-sm font-semibold text-[#38B6FF]">
                  +{(expState?.todayGiftExp ?? 0).toLocaleString()} Gift Pts
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenGiftModal}
                className="min-h-[38px] px-3.5 rounded-lg bg-[#070A10] border border-[#24364A] hover:border-[#38B6FF] text-xs font-semibold text-white cursor-pointer"
              >
                Send Gift
              </button>
            </div>
          </div>

          {/* Voice Room Stay */}
          <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#087FFF]/15 border border-[#087FFF]/35 flex items-center justify-center shrink-0">
                <Mic className="w-5 h-5 text-[#38B6FF]" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">Playing in Voice Room</p>
                <p className="text-xs text-[#91A1B5] mt-0.5">
                  Every 5 minutes in room = 5 Points · VIP users earn double (settled hourly)
                </p>
              </div>
            </div>
            <div className="text-right font-mono-num shrink-0">
              <p className="text-sm font-semibold text-[#38B6FF]">
                +{(expState?.todayVoiceStayExp ?? 0).toLocaleString()} Voice Pts
              </p>
              <p className="text-[11px] text-[#91A1B5]">
                {(expState?.todayVoiceStayMinutes ?? 0).toLocaleString()} verified mins today
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Level Explanation & Progressive Milestone Matrix */}
      <section className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Info className="w-4 h-4 text-[#38B6FF]" />
          <h3 className="font-display text-base font-bold text-white">
            Room Level Progression & Leadership Limits (Levels 1–∞)
          </h3>
        </div>

        <ul className="text-xs text-[#C7D0DA] space-y-1.5 list-disc pl-5 leading-relaxed">
          <li>Every newly created room starts at Level 1. Lv.2 requires 20,000 points, Lv.3 requires +30,000 additional points (50,000 total), and every level after increases by +10,000 points automatically without stopping.</li>
          <li>Completed room gift transactions convert 100 RIVO Coins = 1 Room Level Point immediately inside that room (carry-over remainders are preserved). Failed, cancelled, or refunded gifts award 0 points.</li>
          <li>The Room Owner permanently retains ownership and is counted in addition to the Admin and Co-Owner limits below.</li>
          <li>Room Levels 1–9 unlock Royal Purple, Neon Blue Galaxy, and Black Gold Royal themes. Reaching Level 10+ unlocks the exclusive owner-managed Custom Room Background.</li>
        </ul>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#24364A] text-[#91A1B5]">
                <th className="py-2.5 pr-4 font-semibold">Room Level</th>
                <th className="py-2.5 px-4 font-semibold">Max Admins</th>
                <th className="py-2.5 px-4 font-semibold">Max Co-Owners</th>
                <th className="py-2.5 pl-4 font-semibold text-right">Total Points Required</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#24364A]/50 font-mono-num">
              {milestoneRows.map((cfg) => {
                const isCurrent = cfg.level === currentLevel;
                return (
                  <tr
                    key={cfg.level}
                    className={isCurrent ? 'bg-[#087FFF]/15 text-white' : 'text-[#C7D0DA]'}
                  >
                    <td className="py-2.5 pr-4 font-semibold">
                      <span className="inline-flex items-center gap-2.5 flex-wrap overflow-visible">
                        <RivoRoomLevelBadge roomType={room.roomType} level={cfg.level} size="md" />
                        <span>Level {cfg.level}</span>
                        {cfg.level === 10 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#F4C96B]/20 border border-[#F4C96B]/40 text-[#FCE3A1] text-[10px] font-sans font-semibold">
                            Custom BG
                          </span>
                        )}
                        {isCurrent && <Sparkles className="w-3.5 h-3.5 text-[#38B6FF]" />}
                      </span>
                    </td>
                    <td className="py-2.5 px-4">
                      <span className="inline-flex items-center gap-1">
                        <Shield className="w-3.5 h-3.5 text-[#91A1B5]" />
                        {cfg.maxAdmins}
                      </span>
                    </td>
                    <td className="py-2.5 px-4">{cfg.maxCoOwners}</td>
                    <td className="py-2.5 pl-4 text-right">
                      {cfg.level === 1
                        ? '0 Pts (Base)'
                        : `${cfg.requiredPoints.toLocaleString()} Pts`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
