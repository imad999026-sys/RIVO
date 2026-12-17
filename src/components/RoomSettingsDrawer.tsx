import React, { useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Flag,
  Gamepad2,
  Globe,
  Heart,
  Image as ImageIcon,
  Info,
  KeyRound,
  ListOrdered,
  Lock,
  LogOut,
  Megaphone,
  MessageSquare,
  Mic,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Tag,
  TrendingUp,
  Trophy,
  Unlock,
  UserPlus,
  Users,
  X,
  Youtube,
} from 'lucide-react';
import { MAX_ROOM_TAGS, ROOM_TAGS } from '../config/roomConfig';
import { apiRequest } from '../lib/api';
import type { RoomMode, RoomRole, VoiceRoom } from '../types/rivo';

interface RoomSettingsDrawerProps {
  open: boolean;
  room: VoiceRoom;
  currentUserRole: RoomRole;
  canManageRoomSettings: boolean;
  isLeadership: boolean;
  isAdvanced: boolean;
  extraSeatsUnlocked: boolean;
  lv8ProgressPct: number;
  savingSettings: boolean;
  onClose: () => void;
  onRoomUpdated: (room: VoiceRoom) => void;
  onOpenThemeModal: () => void;
  onOpenMembers: (tab: 'ONLINE' | 'MEMBERS' | 'CONTRIBUTION') => void;
  onOpenDetails: () => void;
  onOpenLevels?: () => void;
  onOpenDeviceModal: () => void;
  onOpenVoiceDiagnostics: () => void;
  onOpenInviteSheet: () => void;
  onOpenGames?: () => void;
  onRequestRoomModeSwitch: (mode: RoomMode) => void;
  onToggleExtraSeats: (enabled: boolean) => Promise<void>;
  onTogglePartnerSeat: (enabled: boolean) => Promise<void>;
  onAssignRole?: (targetUid: string, role: 'CO_OWNER' | 'ADMIN' | 'MEMBER') => Promise<void>;
  onLeaveRoom: () => void;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

function SettingsToggleRow({
  icon,
  label,
  subtitle,
  checked,
  disabled,
  onToggle,
}: {
  icon: React.ReactNode;
  label: string;
  subtitle?: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5 px-3 rounded-xl bg-white/[0.04] border border-white/10">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="shrink-0">{icon}</span>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#FFF7EB] truncate">{label}</p>
          {subtitle && (
            <p className="text-[10px] text-[#B8A5C8] truncate">{subtitle}</p>
          )}
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={onToggle}
        className={`relative w-10 h-5 rounded-full transition-colors shrink-0 ${
          disabled
            ? 'bg-white/10 opacity-45 cursor-not-allowed'
            : checked
              ? 'bg-[#F5C451] cursor-pointer'
              : 'bg-white/20 cursor-pointer'
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

export function RoomSettingsDrawer({
  open,
  room,
  currentUserRole,
  canManageRoomSettings,
  isLeadership,
  isAdvanced,
  extraSeatsUnlocked,
  lv8ProgressPct,
  savingSettings,
  onClose,
  onRoomUpdated,
  onOpenThemeModal,
  onOpenMembers,
  onOpenDetails,
  onOpenLevels,
  onOpenDeviceModal,
  onOpenVoiceDiagnostics,
  onOpenInviteSheet,
  onOpenGames,
  onRequestRoomModeSwitch,
  onToggleExtraSeats,
  onTogglePartnerSeat,
  onAssignRole,
  onLeaveRoom,
  onNotify,
  onError,
}: RoomSettingsDrawerProps) {
  const [titleDraft, setTitleDraft] = useState(room.title);
  const [announcementDraft, setAnnouncementDraft] = useState(room.announcement);
  const [tagsDraft, setTagsDraft] = useState<string[]>(room.tags || []);
  const [pinDraft, setPinDraft] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Report room form state
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportReason, setReportReason] = useState('Harassment or Abuse');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [showAddAdminPicker, setShowAddAdminPicker] = useState(false);
  const [adminSearch, setAdminSearch] = useState('');
  const [adminBusyUid, setAdminBusyUid] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitleDraft(room.title);
    setAnnouncementDraft(room.announcement);
    setTagsDraft(room.tags || []);
    setPinDraft('');
    setShowReportForm(false);
    setReportDetails('');
    setShowAddAdminPicker(false);
    setAdminSearch('');
  }, [open, room.id, room.title, room.announcement, room.tags]);

  if (!open) return null;

  const isOwner = currentUserRole === 'OWNER';
  const textChatEnabled = room.textChatEnabled !== false;
  const imageSharingEnabled = room.imageSharingEnabled !== false;
  const giftAnimationsEnabled = room.giftAnimationsEnabled !== false;
  const micOrderEnabled = Boolean(room.micOrderEnabled);
  const activeSeatCount = room.extraSeatsEnabled ? 16 : 10;

  const patchSettings = async (
    key: string,
    payload: Record<string, unknown>,
    successMsg: string
  ) => {
    if (busyKey || savingSettings) return;
    setBusyKey(key);
    try {
      const res = await apiRequest<{ room: VoiceRoom }>(
        `/api/rooms/${encodeURIComponent(room.id)}/settings`,
        {
          method: 'PATCH',
          body: payload,
        }
      );
      if (res.room) {
        onRoomUpdated(res.room);
      }
      onNotify(successMsg);
    } catch (err: any) {
      onError(err?.message || 'Could not save room setting.');
    } finally {
      setBusyKey(null);
    }
  };

  const toggleTag = (tag: string) => {
    setTagsDraft((prev) => {
      if (prev.includes(tag)) return prev.filter((t) => t !== tag);
      if (prev.length >= MAX_ROOM_TAGS) return prev;
      return [...prev, tag];
    });
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingReport) return;
    setSubmittingReport(true);
    try {
      await apiRequest('/api/reports', {
        method: 'POST',
        body: {
          targetType: 'ROOM',
          targetId: room.id,
          reason: reportReason,
          details: reportDetails.trim() || `Reported room ${room.title} (${room.roomCode})`,
        },
      });
      setShowReportForm(false);
      setReportDetails('');
      onNotify('Room report submitted. Thank you for helping keep RIVO safe.');
    } catch (err: any) {
      onError(err?.message || 'Could not submit report.');
    } finally {
      setSubmittingReport(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Room Settings"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[88dvh] rounded-t-[26px] sm:rounded-3xl bg-gradient-to-b from-[#1A092B] via-[#130722] to-[#0B0615] border-t sm:border border-[#D4A143]/40 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 pt-3 pb-3 border-b border-white/10 shrink-0">
          <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-2.5 sm:hidden" />
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-white">Room Settings</h2>
              <p className="text-[11px] text-[#C4B2D4] truncate">
                {room.title} · {activeSeatCount} voice seats
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Room Settings"
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/15 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-4">
          {/* Quick Actions Grid: Invite, Members & Contribution, Theme, Details/Levels */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenInviteSheet();
              }}
              className="min-h-[44px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-[#FFF7EB] flex items-center gap-2 cursor-pointer"
            >
              <UserPlus className="w-4 h-4 text-[#22D3EE] shrink-0" />
              <span className="truncate">Invite Friends</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenThemeModal();
              }}
              className="min-h-[44px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-[#FFF7EB] flex items-center gap-2 cursor-pointer"
            >
              <ImageIcon className="w-4 h-4 text-[#F5C451] shrink-0" />
              <span className="truncate">Theme / Wallpaper</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenMembers('MEMBERS');
              }}
              className="min-h-[44px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-[#FFF7EB] flex items-center gap-2 cursor-pointer"
            >
              <Users className="w-4 h-4 text-[#38B6FF] shrink-0" />
              <span className="truncate">Members</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenMembers('CONTRIBUTION');
              }}
              className="min-h-[44px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-[#FFF7EB] flex items-center gap-2 cursor-pointer"
            >
              <Trophy className="w-4 h-4 text-[#F5C451] shrink-0" />
              <span className="truncate">Contribution</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDetails();
              }}
              className="min-h-[44px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-[#FFF7EB] flex items-center gap-2 cursor-pointer"
            >
              <Info className="w-4 h-4 text-[#C4B5FD] shrink-0" />
              <span className="truncate">Room Info</span>
            </button>

            {onOpenLevels && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenLevels();
                }}
                className="min-h-[44px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-[#FFF7EB] flex items-center gap-2 cursor-pointer"
              >
                <TrendingUp className="w-4 h-4 text-[#FCE3A1] shrink-0" />
                <span className="truncate">Room Lv.{Math.max(1, room.roomLevel || 1)}</span>
              </button>
            )}

            {onOpenGames && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenGames();
                }}
                className="min-h-[44px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-[#FFF7EB] flex items-center gap-2 cursor-pointer"
              >
                <Gamepad2 className="w-4 h-4 text-[#F6D482] shrink-0" />
                <span className="truncate">RIVO Games</span>
              </button>
            )}
          </div>

          {/* Room Identity: Name, Announcement, Tags */}
          {canManageRoomSettings && (
            <section className="space-y-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#DEC6A9]">
                Room Info &amp; Discovery
              </p>

              {/* Room Name */}
              <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
                <label className="text-[11px] font-semibold text-[#FCE3A1] block">
                  Room Name
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    maxLength={80}
                    placeholder="Room name..."
                    className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-[#090412] border border-white/15 text-xs text-white focus:outline-none focus:border-[#F5C451]"
                  />
                  <button
                    type="button"
                    disabled={
                      busyKey === 'title' ||
                      !titleDraft.trim() ||
                      titleDraft.trim() === room.title
                    }
                    onClick={() =>
                      void patchSettings(
                        'title',
                        { title: titleDraft.trim() },
                        'Room name updated.'
                      )
                    }
                    className="h-9 px-3 rounded-lg bg-[#F5C451] text-[#1A0620] text-xs font-bold disabled:opacity-40 cursor-pointer shrink-0"
                  >
                    Save
                  </button>
                </div>
              </div>

              {/* Announcement */}
              {isLeadership && (
                <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
                  <label className="text-[11px] font-semibold text-[#FCE3A1] flex items-center gap-1.5">
                    <Megaphone className="w-3.5 h-3.5" />
                    <span>Announcement</span>
                  </label>
                  <textarea
                    rows={2}
                    value={announcementDraft}
                    onChange={(e) => setAnnouncementDraft(e.target.value)}
                    maxLength={260}
                    placeholder="Write room notice..."
                    className="w-full p-2.5 rounded-lg bg-[#090412] border border-white/15 text-xs text-white focus:outline-none focus:border-[#F5C451]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={
                        busyKey === 'announcement' ||
                        !announcementDraft.trim() ||
                        announcementDraft.trim() === room.announcement
                      }
                      onClick={() =>
                        void patchSettings(
                          'announcement',
                          { announcement: announcementDraft.trim() },
                          'Room announcement updated.'
                        )
                      }
                      className="h-8 px-3 rounded-lg bg-[#F5C451] text-[#1A0620] text-xs font-bold disabled:opacity-40 cursor-pointer"
                    >
                      Publish Notice
                    </button>
                  </div>
                </div>
              )}

              {/* Room Tags */}
              <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#FCE3A1] inline-flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-[#38B6FF]" />
                    <span>Tags ({tagsDraft.length}/{MAX_ROOM_TAGS})</span>
                  </span>
                  <button
                    type="button"
                    disabled={busyKey === 'tags'}
                    onClick={() =>
                      void patchSettings('tags', { tags: tagsDraft }, 'Room tags updated.')
                    }
                    className="h-7 px-2.5 rounded-lg bg-[#087FFF] text-white text-[11px] font-bold disabled:opacity-40 cursor-pointer"
                  >
                    Save Tags
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ROOM_TAGS.map((tag) => {
                    const selected = tagsDraft.includes(tag);
                    const disabled = !selected && tagsDraft.length >= MAX_ROOM_TAGS;
                    return (
                      <button
                        key={tag}
                        type="button"
                        disabled={disabled}
                        onClick={() => toggleTag(tag)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer disabled:opacity-35 ${
                          selected
                            ? 'bg-[#087FFF]/30 border-[#38B6FF] text-white'
                            : 'bg-[#090412] border-white/10 text-[#B8A5C8] hover:text-white'
                        }`}
                      >
                        #{tag}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {/* Room Type & Voice Seats */}
          <section className="space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#DEC6A9]">
              Room Type &amp; Voice Seats ({activeSeatCount} Seats)
            </p>

            {/* Room Type: Normal or Video (Owner only) */}
            {isOwner && (
              <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
                <p className="text-xs font-semibold text-[#FFF7EB]">Room Type</p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'VOICE', label: 'Normal Room', icon: Mic },
                      { id: 'VIDEO', label: 'Video Room', icon: Youtube },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = (room.roomMode || 'VOICE') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={savingSettings || active}
                        onClick={() => {
                          if (active) return;
                          onClose();
                          onRequestRoomModeSwitch(opt.id);
                        }}
                        className={`h-9 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:cursor-default ${
                          active
                            ? 'bg-gradient-to-r from-[#FCE3A1] to-[#D9A441] text-[#1A0620]'
                            : 'bg-[#090412] border border-white/15 text-[#E4C7A6] hover:text-white'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Extra Seats (10 -> 16) */}
            {canManageRoomSettings && (
              <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#FFF7EB] flex items-center gap-1.5">
                      {!extraSeatsUnlocked && <Lock className="w-3 h-3 text-[#D8B979]" />}
                      <span>Extra seats</span>
                    </p>
                    <p className="text-[10px] text-[#B8A5C8]">
                      {extraSeatsUnlocked
                        ? room.extraSeatsEnabled
                          ? '6 extra seats ON (16 voice seats active)'
                          : '10 voice seats active · toggle ON for 6 extra seats'
                        : isAdvanced
                          ? `Reach Room Lv.8 (Lv.${room.roomLevel}/8 · ${lv8ProgressPct}%)`
                          : 'Reach Room Lv.8 to unlock 6 extra seats'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(room.extraSeatsEnabled)}
                    disabled={!extraSeatsUnlocked || savingSettings}
                    onClick={() => void onToggleExtraSeats(!room.extraSeatsEnabled)}
                    className={`relative w-10 h-5 rounded-full transition-colors shrink-0 ${
                      !extraSeatsUnlocked
                        ? 'bg-white/10 opacity-45 cursor-not-allowed'
                        : room.extraSeatsEnabled
                          ? 'bg-[#F5C451] cursor-pointer'
                          : 'bg-white/20 cursor-pointer'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                        room.extraSeatsEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
                {!extraSeatsUnlocked && (
                  <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#D4A143] to-[#FCE3A1] transition-all"
                      style={{ width: `${Math.max(4, Math.min(100, lv8ProgressPct))}%` }}
                    />
                  </div>
                )}
              </div>
            )}

            {canManageRoomSettings && (
              <SettingsToggleRow
                icon={<Heart className="w-4 h-4 text-pink-400" />}
                label="Partner Seat (Seat 2)"
                subtitle="Designate Seat 2 beside Owner Seat 1"
                checked={Boolean(room.partnerSeatEnabled)}
                disabled={savingSettings}
                onToggle={() => void onTogglePartnerSeat(!room.partnerSeatEnabled)}
              />
            )}
          </section>

          {/* Admins Section (Room Settings > Admins) */}
          {canManageRoomSettings &&
            !Boolean(room.isWeddingRoom || room.marriageId || room.weddingId) &&
            (() => {
              const adminMap = new Map<
                string,
                { uid: string; username: string; avatarUrl?: string; rivoId?: string }
              >();
              for (const m of room.permanentMembers || []) {
                if (m.role === 'ADMIN' && m.uid !== room.ownerUid) {
                  adminMap.set(m.uid, {
                    uid: m.uid,
                    username: m.username,
                    avatarUrl: m.avatarUrl,
                    rivoId: m.rivoId,
                  });
                }
              }
              for (const p of room.participants || []) {
                if (p.role === 'ADMIN' && p.uid !== room.ownerUid && !adminMap.has(p.uid)) {
                  adminMap.set(p.uid, {
                    uid: p.uid,
                    username: p.username,
                    avatarUrl: p.avatarUrl,
                    rivoId: p.rivoId,
                  });
                }
              }
              const currentAdmins = Array.from(adminMap.values());
              const maxAdmins = room.roleLimits?.maxAdmins ?? 2;

              // Candidate members eligible to be appointed as admin
              const candidateMap = new Map<
                string,
                { uid: string; username: string; rivoId?: string; isOnline: boolean }
              >();
              for (const p of room.participants || []) {
                if (p.uid === room.ownerUid || adminMap.has(p.uid) || p.role === 'CO_OWNER') continue;
                candidateMap.set(p.uid, {
                  uid: p.uid,
                  username: p.username,
                  rivoId: p.rivoId,
                  isOnline: true,
                });
              }
              for (const m of room.permanentMembers || []) {
                if (
                  m.uid === room.ownerUid ||
                  adminMap.has(m.uid) ||
                  m.role === 'CO_OWNER' ||
                  candidateMap.has(m.uid)
                ) {
                  continue;
                }
                candidateMap.set(m.uid, {
                  uid: m.uid,
                  username: m.username,
                  rivoId: m.rivoId,
                  isOnline: false,
                });
              }
              const q = adminSearch.trim().toLowerCase();
              const candidates = Array.from(candidateMap.values()).filter(
                (c) =>
                  !q ||
                  c.username.toLowerCase().includes(q) ||
                  (c.rivoId || '').toLowerCase().includes(q)
              );

              return (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#DEC6A9] inline-flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 text-sky-400" />
                      <span>
                        Admins ({currentAdmins.length}/{maxAdmins})
                      </span>
                    </p>
                    {isOwner && onAssignRole && (
                      <button
                        type="button"
                        disabled={currentAdmins.length >= maxAdmins}
                        onClick={() => setShowAddAdminPicker((v) => !v)}
                        className="h-7 px-2.5 rounded-lg bg-sky-500/20 border border-sky-400/45 text-[11px] font-bold text-sky-200 hover:bg-sky-500/30 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <UserPlus className="w-3 h-3" />
                        <span>{showAddAdminPicker ? 'Close' : 'Add admin'}</span>
                      </button>
                    )}
                  </div>

                  {!isOwner && (
                    <p className="text-[10.5px] text-[#B8A5C8] px-1">
                      Only the room owner can appoint or remove admins.
                    </p>
                  )}

                  {currentAdmins.length === 0 ? (
                    <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 text-[11px] text-[#B8A5C8]">
                      No admins appointed yet.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {currentAdmins.map((adm) => (
                        <div
                          key={adm.uid}
                          className="flex items-center justify-between gap-2 py-2 px-3 rounded-xl bg-white/[0.04] border border-white/10"
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <span className="text-xs font-semibold text-[#FFF7EB] truncate">
                              {adm.username}
                            </span>
                            <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/45 text-[9.5px] font-bold text-sky-200">
                              Admin
                            </span>
                          </div>
                          {isOwner && onAssignRole && (
                            <button
                              type="button"
                              disabled={adminBusyUid === adm.uid}
                              onClick={async () => {
                                setAdminBusyUid(adm.uid);
                                try {
                                  await onAssignRole(adm.uid, 'MEMBER');
                                } finally {
                                  setAdminBusyUid(null);
                                }
                              }}
                              className="h-7 px-2.5 rounded-lg bg-red-500/15 border border-red-400/35 text-[11px] font-semibold text-red-200 hover:bg-red-500/25 disabled:opacity-40 cursor-pointer shrink-0"
                            >
                              {adminBusyUid === adm.uid ? '...' : 'Remove'}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Owner-only Add Admin Member Picker */}
                  {isOwner && onAssignRole && showAddAdminPicker && (
                    <div className="p-3 rounded-xl bg-[#090412] border border-sky-400/35 space-y-2">
                      <input
                        type="text"
                        value={adminSearch}
                        onChange={(e) => setAdminSearch(e.target.value)}
                        placeholder="Search room member or RIVO ID..."
                        className="w-full h-8 px-2.5 rounded-lg bg-[#160A24] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
                      />
                      <div className="max-h-40 overflow-y-auto space-y-1">
                        {candidates.length === 0 ? (
                          <p className="text-[11px] text-[#B8A5C8] py-2 text-center">
                            No eligible room members found.
                          </p>
                        ) : (
                          candidates.map((cand) => (
                            <div
                              key={cand.uid}
                              className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-white/[0.04]"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-white truncate">
                                  {cand.username}
                                </p>
                                <p className="text-[10px] text-[#B8A5C8] font-mono-num">
                                  {cand.rivoId || ''} {cand.isOnline ? '· Online' : ''}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={
                                  adminBusyUid === cand.uid || currentAdmins.length >= maxAdmins
                                }
                                onClick={async () => {
                                  setAdminBusyUid(cand.uid);
                                  try {
                                    await onAssignRole(cand.uid, 'ADMIN');
                                    setAdminSearch('');
                                  } finally {
                                    setAdminBusyUid(null);
                                  }
                                }}
                                className="h-7 px-2.5 rounded-lg bg-sky-500 text-white text-[11px] font-bold disabled:opacity-40 cursor-pointer shrink-0"
                              >
                                {adminBusyUid === cand.uid ? '...' : 'Make Admin'}
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </section>
              );
            })()}

          {/* Privacy, PIN Lock & Room Controls */}
          {canManageRoomSettings && (
            <section className="space-y-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#DEC6A9]">
                {isOwner ? 'Privacy & Controls' : 'Room Controls'}
              </p>

              {/* Public / Private (STRICTLY Owner-only) */}
              {isOwner && (
                <SettingsToggleRow
                  icon={
                    room.isPrivate ? (
                      <Lock className="w-4 h-4 text-[#F5C451]" />
                    ) : (
                      <Globe className="w-4 h-4 text-emerald-400" />
                    )
                  }
                  label={room.isPrivate ? 'Private Room' : 'Public Room'}
                  subtitle={
                    room.isPrivate
                      ? 'Hidden from public lobby listings'
                      : 'Visible in Voice Rooms lobby'
                  }
                  checked={Boolean(room.isPrivate)}
                  disabled={busyKey === 'privacy'}
                  onToggle={() =>
                    void patchSettings(
                      'privacy',
                      { isPrivate: !room.isPrivate },
                      room.isPrivate ? 'Room is now Public.' : 'Room is now Private.'
                    )
                  }
                />
              )}

              {/* PIN Lock (STRICTLY Owner-only) */}
              {isOwner && (
                <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#FFF7EB] inline-flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-[#F5C451]" />
                      <span>PIN Lock</span>
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                        room.hasPassword
                          ? 'bg-amber-500/20 text-amber-200 border border-amber-400/35'
                          : 'bg-white/10 text-white/60'
                      }`}
                    >
                      {room.hasPassword ? 'Locked' : 'Unlocked'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      value={pinDraft}
                      onChange={(e) => setPinDraft(e.target.value)}
                      maxLength={24}
                      placeholder={room.hasPassword ? 'Enter new PIN (4+ chars)' : 'Set 4+ char PIN'}
                      className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-[#090412] border border-white/15 text-xs text-white focus:outline-none focus:border-[#F5C451]"
                    />
                    <button
                      type="button"
                      disabled={busyKey === 'pin' || pinDraft.trim().length < 4}
                      onClick={async () => {
                        await patchSettings(
                          'pin',
                          { password: pinDraft.trim() },
                          'Room PIN lock updated.'
                        );
                        setPinDraft('');
                      }}
                      className="h-9 px-3 rounded-lg bg-[#F5C451] text-[#1A0620] text-xs font-bold disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      Set PIN
                    </button>
                    {room.hasPassword && (
                      <button
                        type="button"
                        disabled={busyKey === 'pin'}
                        onClick={() =>
                          void patchSettings('pin', { clearPassword: true }, 'Room PIN lock removed.')
                        }
                        title="Remove PIN lock"
                        className="h-9 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-semibold cursor-pointer shrink-0"
                      >
                        <Unlock className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Text Chat */}
              <SettingsToggleRow
                icon={<MessageSquare className="w-4 h-4 text-[#38B6FF]" />}
                label="Text Chat"
                subtitle="Allow listeners and speakers to send chat messages"
                checked={textChatEnabled}
                disabled={busyKey === 'textChat'}
                onToggle={() =>
                  void patchSettings(
                    'textChat',
                    { textChatEnabled: !textChatEnabled },
                    textChatEnabled ? 'Text chat turned off.' : 'Text chat turned on.'
                  )
                }
              />

              {/* Image Sharing */}
              <SettingsToggleRow
                icon={<ImageIcon className="w-4 h-4 text-emerald-400" />}
                label="Image Sharing"
                subtitle="Allow image sharing in room chat"
                checked={imageSharingEnabled}
                disabled={busyKey === 'imageSharing'}
                onToggle={() =>
                  void patchSettings(
                    'imageSharing',
                    { imageSharingEnabled: !imageSharingEnabled },
                    imageSharingEnabled ? 'Image sharing turned off.' : 'Image sharing turned on.'
                  )
                }
              />

              {/* Gift Animations */}
              <SettingsToggleRow
                icon={<Sparkles className="w-4 h-4 text-pink-400" />}
                label="Gift Animations"
                subtitle="Play full-screen gift effects in this room"
                checked={giftAnimationsEnabled}
                disabled={busyKey === 'giftAnimations'}
                onToggle={() =>
                  void patchSettings(
                    'giftAnimations',
                    { giftAnimationsEnabled: !giftAnimationsEnabled },
                    giftAnimationsEnabled
                      ? 'Gift animations turned off.'
                      : 'Gift animations turned on.'
                  )
                }
              />

              {/* Mic Order */}
              <SettingsToggleRow
                icon={<ListOrdered className="w-4 h-4 text-violet-300" />}
                label="Mic Order"
                subtitle="Queue speaker turns cleanly in seat order"
                checked={micOrderEnabled}
                disabled={busyKey === 'micOrder'}
                onToggle={() =>
                  void patchSettings(
                    'micOrder',
                    { micOrderEnabled: !micOrderEnabled },
                    micOrderEnabled ? 'Mic order turned off.' : 'Mic order turned on.'
                  )
                }
              />
            </section>
          )}

          {/* Audio & Safety */}
          <section className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#DEC6A9]">
              Audio &amp; Safety
            </p>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDeviceModal();
              }}
              className="w-full min-h-[42px] px-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-xs font-semibold text-[#FFF7EB] flex items-center justify-between cursor-pointer"
            >
              <span className="inline-flex items-center gap-2.5">
                <SlidersHorizontal className="w-4 h-4 text-[#F5C451]" />
                <span>Audio Input Device</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenVoiceDiagnostics();
              }}
              className="w-full min-h-[42px] px-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-xs font-semibold text-[#FFF7EB] flex items-center justify-between cursor-pointer"
            >
              <span className="inline-flex items-center gap-2.5">
                <Activity className="w-4 h-4 text-[#38B6FF]" />
                <span>Voice Diagnostics</span>
              </span>
            </button>

            {/* Report Room */}
            <button
              type="button"
              onClick={() => setShowReportForm((v) => !v)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-white/[0.04] hover:bg-amber-500/15 border border-white/10 text-xs font-semibold text-amber-200 flex items-center justify-between cursor-pointer"
            >
              <span className="inline-flex items-center gap-2.5">
                <Flag className="w-4 h-4 text-amber-300" />
                <span>Report Room</span>
              </span>
              <Shield className="w-3.5 h-3.5 opacity-70" />
            </button>

            {showReportForm && (
              <form
                onSubmit={(e) => void handleReportSubmit(e)}
                className="p-3 rounded-xl bg-[#0B0414] border border-amber-400/35 space-y-2.5"
              >
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-[#160A24] border border-white/15 text-xs text-white"
                >
                  <option value="Harassment or Abuse">Harassment or Abuse</option>
                  <option value="Spam or Scam">Spam or Scam</option>
                  <option value="Inappropriate Content">Inappropriate Content</option>
                  <option value="Impersonation">Impersonation</option>
                </select>
                <textarea
                  rows={2}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Optional details..."
                  maxLength={400}
                  className="w-full p-2 rounded-lg bg-[#160A24] border border-white/15 text-xs text-white"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowReportForm(false)}
                    className="h-8 px-3 rounded-lg bg-white/10 text-xs text-white/80 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingReport}
                    className="h-8 px-3 rounded-lg bg-amber-500 text-[#1A0620] text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{submittingReport ? 'Sending...' : 'Submit Report'}</span>
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* Leave Room */}
          <button
            type="button"
            onClick={() => {
              onClose();
              onLeaveRoom();
            }}
            className="w-full min-h-[44px] px-4 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-400/35 text-xs font-bold text-red-200 flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Leave Room</span>
          </button>
        </div>
      </div>
    </div>
  );
}
