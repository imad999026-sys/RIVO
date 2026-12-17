import React, { useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  Globe,
  Heart,
  Lock,
  Megaphone,
  Shield,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  getEffectiveCumulativeRoomPointsForLevel,
  resolveRoomLevelProgress,
} from '../config/levelConfig';
import { ROOM_SEAT_CONFIG } from '../config/roomConfig';
import { RIVO_ASSETS, RivoAvatar, RivoImage } from './RivoBrand';
import { RivoCharmBadge, RivoRoomLevelBadge, RivoVipBadge } from './RivoBadges';
import type { RoomLevelThresholdConfig, RoomRole, VoiceRoom } from '../types/rivo';

export function VoiceRoomDetailsView({
  room,
  currentUid,
  currentUserRole,
  onBack,
  onOpenLevelProgress,
  onOpenMembers,
  onToggleFan,
  onJoinPermanentMembership,
  onSaveAnnouncement,
  onTogglePartnerSeat,
  onToggleExtraSeats,
  levelConfig = [],
  onOpenUserProfile,
}: {
  room: VoiceRoom;
  currentUid: string;
  currentUserRole: RoomRole;
  onBack: () => void;
  onOpenLevelProgress: () => void;
  onOpenMembers: () => void;
  onToggleFan: () => Promise<void>;
  onJoinPermanentMembership: () => Promise<void>;
  onSaveAnnouncement: (text: string) => Promise<void>;
  onTogglePartnerSeat?: (enabled: boolean) => Promise<void>;
  onToggleExtraSeats?: (enabled: boolean) => Promise<void>;
  levelConfig?: RoomLevelThresholdConfig[];
  onOpenUserProfile: (uid: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [editingAnnouncement, setEditingAnnouncement] = useState(false);
  const [draftAnnouncement, setDraftAnnouncement] = useState(room.announcement);
  const [busy, setBusy] = useState(false);

  const isAdvanced = room.roomType === 'ADVANCED';
  const displayRoomId = room.permanentRoomId || room.roomCode;
  const isFan = room.fanUids.includes(currentUid);
  const isPermanentMember = room.permanentMembers.some((m) => m.uid === currentUid);
  const isParticipant = room.participants.some((p) => p.uid === currentUid);
  const canEditAnnouncement =
    currentUserRole === 'OWNER' || currentUserRole === 'CO_OWNER' || currentUserRole === 'ADMIN';

  const coOwners = room.permanentMembers.filter((m) => m.role === 'CO_OWNER');
  const admins = room.permanentMembers.filter((m) => m.role === 'ADMIN');

  const handleCopyId = () => {
    void navigator.clipboard?.writeText(displayRoomId);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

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
        <h1 className="font-display text-lg font-bold text-white">Room Details</h1>
        <button
          type="button"
          onClick={onOpenMembers}
          className="min-h-[44px] px-3.5 rounded-xl bg-[#111A28] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Users className="w-4 h-4 text-[#38B6FF]" /> Roster
        </button>
      </div>

      {/* Hero Cover Card */}
      <section className="rounded-3xl overflow-hidden bg-[#111A28] border border-[#24364A]">
        <div className="relative h-56 sm:h-64 w-full">
          <RivoImage
            src={room.coverImage || RIVO_ASSETS.loungeCover}
            alt={room.title}
            className="w-full h-full object-cover"
            fallbackTitle={room.title}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#070A10] via-[#070A10]/55 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 text-xs text-[#C7D0DA] flex-wrap">
                <span className="font-semibold text-[#38B6FF]">
                  {isAdvanced ? 'Permanent Advanced Room' : 'Free Temporary Room'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{room.category}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <Globe className="w-3.5 h-3.5 text-[#91A1B5]" />
                  {room.region}
                </span>
              </div>
              <div className="flex items-center gap-2.5 min-w-0 overflow-visible">
                <RivoRoomLevelBadge roomType={room.roomType} level={room.roomLevel} size="lg" />
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-white truncate">
                  {room.title}
                </h2>
              </div>
              <div className="flex items-center gap-3 text-xs text-[#91A1B5] font-mono-num">
                <span>ID: {displayRoomId}</span>
                <button
                  type="button"
                  onClick={handleCopyId}
                  className="text-[#38B6FF] hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy ID'}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenLevelProgress}
              className="min-h-[44px] px-4 rounded-xl rivo-electric-gradient text-white text-xs font-semibold inline-flex items-center gap-2 shrink-0 cursor-pointer"
            >
              <TrendingUp className="w-4 h-4" />
              {(() => {
                const roomProg = resolveRoomLevelProgress(room, levelConfig);
                return `Room Lv.${roomProg.level} · ${roomProg.totalPoints.toLocaleString()} Pts`;
              })()}
            </button>
          </div>
        </div>

        {/* 4-Column Quantitative Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#24364A] border-t border-[#24364A] bg-[#0B1220]">
          <div className="p-4">
            <p className="text-xs text-[#91A1B5]">Online Now</p>
            <p className="font-display text-2xl font-bold text-white font-mono-num mt-0.5">
              {room.participants.length}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs text-[#91A1B5]">Total Members</p>
            <p className="font-display text-2xl font-bold text-white font-mono-num mt-0.5">
              {isAdvanced ? room.permanentMembers.length : room.participants.length}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs text-[#91A1B5]">Fans</p>
            <p className="font-display text-2xl font-bold text-[#38B6FF] font-mono-num mt-0.5">
              {room.fanUids.length}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs text-[#91A1B5]">Seat Capacity</p>
            <p className="font-display text-2xl font-bold text-[#C7D0DA] font-mono-num mt-0.5">
              {room.seatCapacity}
            </p>
          </div>
        </div>
      </section>

      {/* Join & Fan Actions */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onToggleFan();
            } finally {
              setBusy(false);
            }
          }}
          className={`min-h-[44px] px-5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
            isFan
              ? 'bg-[#087FFF]/20 border border-[#087FFF] text-[#38B6FF]'
              : 'bg-[#111A28] border border-[#24364A] text-white hover:border-[#38B6FF]'
          }`}
        >
          <Heart className={`w-4 h-4 ${isFan ? 'fill-[#38B6FF]' : ''}`} />
          {isFan ? 'Following Room (Fan)' : 'Become a Fan'}
        </button>

        {isAdvanced ? (
          isPermanentMember ? (
            <div className="min-h-[44px] px-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold inline-flex items-center gap-2">
              <UserCheck className="w-4 h-4" />
              Joined Permanent Member ({currentUserRole.replace('_', '-')})
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onJoinPermanentMembership();
                } finally {
                  setBusy(false);
                }
              }}
              className="min-h-[44px] px-5 rounded-xl rivo-electric-gradient text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <UserCheck className="w-4 h-4" />
              Join Room Permanently
            </button>
          )
        ) : (
          <div className="min-h-[44px] px-4 rounded-xl bg-[#111A28] border border-[#24364A] text-[#C7D0DA] text-xs font-medium inline-flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[#38B6FF]" />
            {isParticipant ? 'Joined Active Temporary Session' : 'Open Temporary Session'}
          </div>
        )}

        {onTogglePartnerSeat &&
          (isAdvanced ? canEditAnnouncement : currentUserRole === 'OWNER') && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onTogglePartnerSeat(!room.partnerSeatEnabled);
                } finally {
                  setBusy(false);
                }
              }}
              className={`min-h-[44px] px-4 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                room.partnerSeatEnabled
                  ? 'bg-[#087FFF]/20 border-[#38B6FF] text-[#38B6FF]'
                  : 'bg-[#111A28] border-[#24364A] text-[#C7D0DA] hover:border-[#38B6FF]'
              }`}
            >
              <Heart className={`w-4 h-4 ${room.partnerSeatEnabled ? 'fill-[#38B6FF]' : ''}`} />
              <span>Partner Seat: {room.partnerSeatEnabled ? 'ON' : 'OFF'}</span>
            </button>
          )}
      </div>

      {/* Room Settings: Extra seats (Room Lv.8+) */}
      {onToggleExtraSeats && (isAdvanced ? canEditAnnouncement : currentUserRole === 'OWNER') && (() => {
        const roomProg = resolveRoomLevelProgress(room, levelConfig);
        const unlocked =
          isAdvanced && roomProg.level >= ROOM_SEAT_CONFIG.extraSeatsUnlockLevel;
        const lv8MinXp = getEffectiveCumulativeRoomPointsForLevel(
          ROOM_SEAT_CONFIG.extraSeatsUnlockLevel,
          levelConfig
        );
        const progressPct = unlocked
          ? 100
          : lv8MinXp > 0
            ? Math.min(99, Math.max(0, Math.round((roomProg.totalPoints / lv8MinXp) * 100)))
            : Math.min(
                99,
                Math.max(
                  0,
                  Math.round((roomProg.level / ROOM_SEAT_CONFIG.extraSeatsUnlockLevel) * 100)
                )
              );

        return (
          <section className="rounded-2xl bg-[#111A28] border border-[#24364A] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2">
                  {!unlocked && <Lock className="w-4 h-4 text-amber-400 shrink-0" />}
                  <span>Extra seats (Room Lv.8+)</span>
                </h3>
                <p className="text-xs text-[#91A1B5] mt-0.5">
                  {unlocked
                    ? 'Adds 6 lower seats (Seats 11–16) below the main 10 seats. Turning OFF moves seated guests to listeners first.'
                    : `Reach Room Lv.8 to unlock 6 extra lower seats (${isAdvanced ? `Currently Lv.${room.roomLevel} · ${progressPct}%` : 'Available in Advanced Rooms Lv.8+'}).`}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(room.extraSeatsEnabled)}
                disabled={!unlocked || busy}
                onClick={async () => {
                  if (!unlocked) return;
                  setBusy(true);
                  try {
                    await onToggleExtraSeats(!room.extraSeatsEnabled);
                  } finally {
                    setBusy(false);
                  }
                }}
                className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                  !unlocked
                    ? 'bg-[#24364A]/60 opacity-50 cursor-not-allowed'
                    : room.extraSeatsEnabled
                      ? 'bg-[#087FFF] cursor-pointer'
                      : 'bg-[#24364A] cursor-pointer'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    room.extraSeatsEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
            {!unlocked && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-mono-num text-[#91A1B5]">
                  <span>Reach Room Lv.8</span>
                  <span>
                    {isAdvanced
                      ? `Lv.${roomProg.level}/8${lv8MinXp > 0 ? ` · ${roomProg.totalPoints.toLocaleString()} / ${lv8MinXp.toLocaleString()} Pts` : ''}`
                      : 'Upgrade to Advanced Room'}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#070A10] border border-[#24364A] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#087FFF] to-[#38B6FF]"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}
          </section>
        );
      })()}

      {/* Announcement Card */}
      <section className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-[#38B6FF]" />
            Room Announcement
          </h3>
          {canEditAnnouncement && !editingAnnouncement && (
            <button
              type="button"
              onClick={() => {
                setDraftAnnouncement(room.announcement);
                setEditingAnnouncement(true);
              }}
              className="text-xs font-semibold text-[#38B6FF] hover:text-white cursor-pointer"
            >
              Edit
            </button>
          )}
        </div>
        {editingAnnouncement ? (
          <div className="space-y-3">
            <textarea
              rows={3}
              value={draftAnnouncement}
              onChange={(e) => setDraftAnnouncement(e.target.value)}
              maxLength={260}
              className="w-full p-3 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white focus:outline-none focus:border-[#087FFF]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingAnnouncement(false)}
                className="min-h-[38px] px-4 rounded-lg bg-[#070A10] border border-[#24364A] text-xs text-[#91A1B5] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onSaveAnnouncement(draftAnnouncement);
                  setEditingAnnouncement(false);
                }}
                className="min-h-[38px] px-4 rounded-lg rivo-electric-gradient text-white text-xs font-semibold cursor-pointer"
              >
                Publish
              </button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-[#C7D0DA] leading-relaxed">
            {room.announcement || 'No room announcement published yet.'}
          </p>
        )}
      </section>

      {/* Owner & Leadership Roster */}
      <div className="grid md:grid-cols-2 gap-5">
        {/* Owner Card */}
        <section className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2">
              <Crown className="w-4 h-4 text-[#38B6FF]" />
              Room Owner
            </h3>
            <span className="text-xs text-[#91A1B5]">
              {isAdvanced ? 'Permanent Ownership' : 'Auto-Transfer on Exit'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onOpenUserProfile(room.ownerUid)}
            className="flex items-center gap-3.5 text-left group cursor-pointer"
          >
            <RivoAvatar name={room.ownerName} src={room.ownerAvatar} size="md" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 overflow-visible">
                <p className="text-sm font-semibold text-white group-hover:text-[#38B6FF] transition-colors truncate">
                  {room.ownerName}
                </p>
                {room.ownerVipLevel > 0 && <RivoVipBadge level={room.ownerVipLevel} size="xs" />}
              </div>
              <p className="text-xs font-mono-num text-[#91A1B5]">
                {room.ownerRivoId}
              </p>
            </div>
          </button>
          <p className="text-xs text-[#91A1B5] leading-relaxed">
            {isAdvanced
              ? 'Ownership is permanently bound to this account and never transfers upon exit or server restarts.'
              : 'Temporary room ownership automatically transfers to the next earliest eligible member if the owner exits.'}
          </p>
        </section>

        {/* Admin & Co-Owner List */}
        <section className="rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#38B6FF]" />
              Admins & Co-Owners
            </h3>
            {isAdvanced && (
              <span className="text-xs font-mono-num text-[#91A1B5]">
                {admins.length}/{room.roleLimits.maxAdmins} Admins · {coOwners.length}/
                {room.roleLimits.maxCoOwners} Co-Owners
              </span>
            )}
          </div>

          {!isAdvanced ? (
            <p className="text-xs text-[#91A1B5] leading-relaxed">
              Normal temporary rooms have exactly one owner and do not support Admins or Co-Owners. Create a Permanent Advanced Room to unlock level-scaled leadership slots.
            </p>
          ) : coOwners.length === 0 && admins.length === 0 ? (
            <p className="text-xs text-[#91A1B5] leading-relaxed">
              No Admins or Co-Owners assigned yet. Open the Member Roster to promote members (Lv.{room.roomLevel} supports up to {room.roleLimits.maxAdmins} Admins and {room.roleLimits.maxCoOwners} Co-Owners).
            </p>
          ) : (
            <div className="space-y-2.5 max-h-48 overflow-y-auto pr-1">
              {[...coOwners, ...admins].map((leader) => (
                <div
                  key={leader.uid}
                  className="flex items-center justify-between gap-2 py-1.5 border-b border-[#24364A]/50 last:border-none"
                >
                  <button
                    type="button"
                    onClick={() => onOpenUserProfile(leader.uid)}
                    className="flex items-center gap-2.5 min-w-0 text-left group cursor-pointer"
                  >
                    <RivoAvatar name={leader.username} src={leader.avatarUrl} size="xs" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 overflow-visible">
                        <p className="text-xs font-semibold text-white group-hover:text-[#38B6FF] transition-colors truncate">
                          {leader.username}
                        </p>
                        {leader.vipLevel > 0 && <RivoVipBadge level={leader.vipLevel} size="xs" />}
                        <RivoCharmBadge batch={leader.charmLevel} tier={leader.charmTier} size="xs" />
                      </div>
                      <p className="text-[11px] font-mono-num text-[#91A1B5]">{leader.rivoId}</p>
                    </div>
                  </button>
                  <span className="text-xs font-semibold text-[#38B6FF] inline-flex items-center gap-1 shrink-0">
                    {leader.role === 'CO_OWNER' ? (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    ) : (
                      <Shield className="w-3.5 h-3.5" />
                    )}
                    {leader.role === 'CO_OWNER' ? 'Co-Owner' : 'Admin'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
