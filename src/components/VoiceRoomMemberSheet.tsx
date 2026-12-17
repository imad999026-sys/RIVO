import React, { useEffect, useMemo, useState } from 'react';
import { motion, type PanInfo } from 'motion/react';
import {
  Crown,
  Search,
  Shield,
  ShieldCheck,
  UserMinus,
  UserPlus,
  VolumeX,
  X,
} from 'lucide-react';
import { RivoAvatar } from './RivoBrand';
import { RivoCharmBadge, RivoRoomLevelBadge, VipBadge, getCharmBatchInfo } from './RivoBadges';
import type { CharmTier, RoomRole, VoiceRoom } from '../types/rivo';

type SheetTab = 'ONLINE' | 'MEMBERS' | 'CONTRIBUTION';

interface MemberRow {
  uid: string;
  rivoId: string;
  username: string;
  avatarUrl: string;
  vipLevel: number;
  charmTier: CharmTier;
  charmLevel: number;
  userLevel: number;
  role: RoomRole;
  isOnline: boolean;
  isMutedByAdmin: boolean;
  contributionExp: number;
  joinedAt: string;
}

function getRoleRank(role: RoomRole): number {
  switch (role) {
    case 'OWNER':
      return 5;
    case 'CO_OWNER':
      return 4;
    case 'ADMIN':
      return 3;
    case 'MODERATOR':
      return 2;
    default:
      return 1;
  }
}

export function VoiceRoomMemberSheet({
  room,
  currentUid,
  currentUserRole,
  initialTab = 'ONLINE',
  onClose,
  onAssignRole,
  onMuteUser,
  onKickUser,
  onInviteUser,
  onOpenUserProfile,
}: {
  room: VoiceRoom;
  currentUid: string;
  currentUserRole: RoomRole;
  initialTab?: SheetTab;
  onClose: () => void;
  onAssignRole: (targetUid: string, role: 'CO_OWNER' | 'ADMIN' | 'MEMBER') => Promise<void>;
  onMuteUser: (targetUid: string) => Promise<void>;
  onKickUser: (targetUid: string) => Promise<void>;
  onInviteUser: (targetUid: string) => Promise<void>;
  onOpenUserProfile: (uid: string) => void;
}) {
  const [tab, setTab] = useState<SheetTab>(initialTab);
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const isAdvanced = room.roomType === 'ADVANCED';
  const onlineUids = useMemo(
    () => new Set(room.participants.map((p) => p.uid)),
    [room.participants]
  );

  const adminCount = useMemo(
    () => room.permanentMembers.filter((m) => m.role === 'ADMIN').length,
    [room.permanentMembers]
  );
  const coOwnerCount = useMemo(
    () => room.permanentMembers.filter((m) => m.role === 'CO_OWNER').length,
    [room.permanentMembers]
  );

  const rows: MemberRow[] = useMemo(() => {
    const map = new Map<string, MemberRow>();

    const giftContribs = room.giftContributions || {};
    const resolveContribution = (uid: string, fallback = 0) =>
      giftContribs[uid]?.coins ?? room.contributions[uid] ?? fallback;

    // Populate permanent members first (for Advanced rooms)
    for (const m of room.permanentMembers) {
      map.set(m.uid, {
        uid: m.uid,
        rivoId: m.rivoId || m.uid.slice(0, 8),
        username: m.username,
        avatarUrl: m.avatarUrl,
        vipLevel: m.vipLevel,
        charmTier: m.charmTier || 'STAR',
        charmLevel: m.charmLevel || 1,
        userLevel: m.userLevel || 1,
        role: m.uid === room.ownerUid ? 'OWNER' : m.role,
        isOnline: onlineUids.has(m.uid),
        isMutedByAdmin: false,
        contributionExp: resolveContribution(m.uid, m.contributionExp ?? 0),
        joinedAt: m.joinedAt,
      });
    }

    // Merge live online participants
    for (const p of room.participants) {
      const existing = map.get(p.uid);
      map.set(p.uid, {
        uid: p.uid,
        rivoId: p.rivoId || existing?.rivoId || p.uid.slice(0, 8),
        username: p.username,
        avatarUrl: p.avatarUrl,
        vipLevel: p.vipLevel,
        charmTier: p.charmTier || existing?.charmTier || 'STAR',
        charmLevel: p.charmLevel || existing?.charmLevel || 1,
        userLevel: p.userLevel || existing?.userLevel || 1,
        role: p.uid === room.ownerUid ? 'OWNER' : existing?.role || p.role,
        isOnline: true,
        isMutedByAdmin: p.isMutedByAdmin,
        contributionExp: resolveContribution(p.uid, existing?.contributionExp ?? 0),
        joinedAt: p.joinedAt,
      });
    }

    // Include any historical gift contributors who have since left the room
    for (const [uid, entry] of Object.entries(giftContribs)) {
      if (!entry || entry.coins <= 0 || map.has(uid)) continue;
      map.set(uid, {
        uid,
        rivoId: uid.slice(0, 8),
        username: entry.username || 'Supporter',
        avatarUrl: entry.avatarUrl || '',
        vipLevel: 0,
        charmTier: 'STAR',
        charmLevel: 1,
        userLevel: 1,
        role: uid === room.ownerUid ? 'OWNER' : 'MEMBER',
        isOnline: onlineUids.has(uid),
        isMutedByAdmin: false,
        contributionExp: entry.coins,
        joinedAt: room.createdAt,
      });
    }

    let list = Array.from(map.values());
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (item) =>
          item.username.toLowerCase().includes(q) ||
          item.rivoId.toLowerCase().includes(q)
      );
    }

    if (tab === 'ONLINE') {
      return list
        .filter((r) => r.isOnline)
        .sort((a, b) => getRoleRank(b.role) - getRoleRank(a.role) || b.vipLevel - a.vipLevel);
    }

    if (tab === 'CONTRIBUTION') {
      return list.sort((a, b) => b.contributionExp - a.contributionExp || b.vipLevel - a.vipLevel);
    }

    return list.sort(
      (a, b) =>
        getRoleRank(b.role) - getRoleRank(a.role) ||
        Number(b.isOnline) - Number(a.isOnline) ||
        b.contributionExp - a.contributionExp
    );
  }, [room, onlineUids, search, tab]);

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 110 || info.velocity.y > 420) {
      if (expanded) {
        setExpanded(false);
      } else {
        onClose();
      }
    } else if (info.offset.y < -60) {
      setExpanded(true);
    }
  };

  const runAction = async (uid: string, fn: () => Promise<void>) => {
    setBusyUid(uid);
    try {
      await fn();
    } finally {
      setBusyUid(null);
    }
  };

  const roleText = (role: RoomRole) => {
    if (role === 'OWNER') return 'Owner';
    if (role === 'CO_OWNER') return 'Co-Owner';
    if (role === 'ADMIN') return 'Admin';
    return 'Member';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 320 }}
        drag="y"
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0.08, bottom: 0.4 }}
        onDragEnd={handleDragEnd}
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-2xl rounded-t-3xl bg-[#0B1220] border-t border-x border-[#24364A] shadow-2xl flex flex-col transition-[max-height] duration-200 ${
          expanded ? 'h-[88vh]' : 'h-[72vh]'
        }`}
      >
        {/* Drag Handle */}
        <div
          onClick={() => setExpanded((prev) => !prev)}
          className="pt-3 pb-2 flex flex-col items-center cursor-grab active:cursor-grabbing shrink-0"
        >
          <div className="w-11 h-1.5 rounded-full bg-[#24364A]" />
        </div>

        {/* Sheet Header & Segmented Tabs */}
        <div className="px-5 pb-3 border-b border-[#24364A] space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 min-w-0 overflow-visible">
              <RivoRoomLevelBadge roomType={room.roomType} level={room.roomLevel} size="sm" />
              <h2 className="font-display text-sm sm:text-base font-bold text-white truncate">
                {room.title}
              </h2>
            </div>
            <span className="text-[11px] font-mono-num text-[#91A1B5] shrink-0">
              #{room.permanentRoomId || room.roomCode}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#070A10] border border-[#24364A]">
              {(
                [
                  { id: 'ONLINE', label: `Online (${room.participants.length})` },
                  {
                    id: 'MEMBERS',
                    label: isAdvanced
                      ? `Members (${room.permanentMembers.length})`
                      : `Members (${room.participants.length})`,
                  },
                  { id: 'CONTRIBUTION', label: 'Contribution' },
                ] as { id: SheetTab; label: string }[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    tab === item.id
                      ? 'rivo-electric-gradient text-white'
                      : 'text-[#91A1B5] hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close member panel"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-[#111A28] border border-[#24364A] text-[#C7D0DA] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Search Nickname or RIVO ID */}
          <div className="relative">
            <Search className="w-4 h-4 text-[#91A1B5] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search nickname or RIVO ID..."
              className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#070A10] border border-[#24364A] text-sm text-white placeholder:text-[#91A1B5]/70 focus:outline-none focus:border-[#087FFF]"
            />
          </div>

          {/* Leadership Quota Summary */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#91A1B5]">
            {isAdvanced ? (
              <>
                <span>
                  Lv.{room.roomLevel} Leadership Slots · Admins{' '}
                  <strong className="font-mono-num text-white">
                    {adminCount}/{room.roleLimits.maxAdmins}
                  </strong>{' '}
                  · Co-Owners{' '}
                  <strong className="font-mono-num text-white">
                    {coOwnerCount}/{room.roleLimits.maxCoOwners}
                  </strong>
                </span>
                <span>Owner appoints admins</span>
              </>
            ) : Boolean(room.isWeddingRoom || room.marriageId || room.weddingId) ? (
              <span>CP Room · Owner and Co-Owner only (Admins disabled)</span>
            ) : (
              <>
                <span>
                  Room Admins{' '}
                  <strong className="font-mono-num text-white">
                    {adminCount}/{room.roleLimits?.maxAdmins ?? 2}
                  </strong>
                </span>
                <span>Only the room owner appoints or removes admins</span>
              </>
            )}
          </div>
        </div>

        {/* Scrollable Member List */}
        <div className="flex-1 overflow-y-auto px-5 py-3 divide-y divide-[#24364A]/50">
          {rows.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#91A1B5]">
              No matching members found.
            </div>
          ) : (
            rows.map((m, idx) => {
              const isSelf = m.uid === currentUid;
              const isOwner = m.uid === room.ownerUid;
              const isCpRoom = Boolean(room.isWeddingRoom || room.marriageId || room.weddingId);
              const maxAdmins = room.roleLimits?.maxAdmins ?? 2;
              const canModerate =
                !isSelf && !isOwner && getRoleRank(currentUserRole) > getRoleRank(m.role);
              const canAssignAdmin =
                !isCpRoom &&
                !isOwner &&
                currentUserRole === 'OWNER' &&
                m.role !== 'CO_OWNER';
              const canAssignCoOwner =
                isAdvanced && !isOwner && currentUserRole === 'OWNER';

              return (
                <div
                  key={m.uid}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {tab === 'CONTRIBUTION' && (
                      <span className="w-6 text-center font-mono-num text-xs font-bold text-[#38B6FF] shrink-0">
                        #{idx + 1}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenUserProfile(m.uid)}
                      className="flex items-center gap-3 min-w-0 text-left group cursor-pointer"
                    >
                      <div className="relative shrink-0 overflow-visible">
                        <RivoAvatar
                          name={m.username}
                          src={m.avatarUrl}
                          frameId={(m as unknown as { frameId?: string }).frameId}
                          vipLevel={m.vipLevel || 0}
                          size="sm"
                        />
                        {m.role === 'OWNER' && (
                          <Crown className="w-3.5 h-3.5 text-[#38B6FF] absolute -top-1.5 -right-1 drop-shadow" />
                        )}
                      </div>
                      <div className="min-w-0 overflow-visible">
                        <div className="flex items-center gap-2 flex-wrap overflow-visible">
                          <span className="text-sm font-semibold text-white group-hover:text-[#38B6FF] transition-colors truncate">
                            {m.username}
                          </span>
                          {m.vipLevel > 0 && <VipBadge level={m.vipLevel} size={24} />}
                          <RivoCharmBadge batch={m.charmLevel} tier={m.charmTier} size="xs" />
                          {m.role === 'ADMIN' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/50 text-[10px] font-bold text-sky-200">
                              <Shield className="w-2.5 h-2.5" />
                              Admin
                            </span>
                          ) : (
                            <span className="text-xs font-semibold text-[#38B6FF]">
                              {roleText(m.role)}
                            </span>
                          )}
                          {m.isOnline && (
                            <span className="text-[11px] text-emerald-400">Online</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-[#91A1B5] flex-wrap mt-0.5 font-mono-num">
                          <span>{m.rivoId}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {getCharmBatchInfo(m.charmLevel, m.charmTier).tierLabel} Batch{' '}
                            {getCharmBatchInfo(m.charmLevel, m.charmTier).batch}
                          </span>
                        </div>
                      </div>
                    </button>
                  </div>

                  {/* Right Side: Contribution score OR Leadership controls */}
                  <div className="flex items-center gap-1.5 flex-wrap justify-end shrink-0">
                    {tab === 'CONTRIBUTION' && (
                      <span className="font-mono-num text-xs font-semibold text-[#C7D0DA] mr-2">
                        {m.contributionExp.toLocaleString()} {isAdvanced ? 'EXP' : 'pts'}
                      </span>
                    )}

                    {/* Advanced Room Role Assignment */}
                    {canAssignCoOwner && room.roleLimits.maxCoOwners > 0 && (
                      <button
                        type="button"
                        disabled={
                          busyUid === m.uid ||
                          (m.role !== 'CO_OWNER' && coOwnerCount >= room.roleLimits.maxCoOwners)
                        }
                        onClick={() =>
                          void runAction(m.uid, () =>
                            onAssignRole(m.uid, m.role === 'CO_OWNER' ? 'MEMBER' : 'CO_OWNER')
                          )
                        }
                        className="min-h-[34px] px-2.5 rounded-lg bg-[#087FFF]/15 border border-[#087FFF]/40 text-[11px] font-semibold text-[#38B6FF] hover:bg-[#087FFF]/25 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {m.role === 'CO_OWNER' ? 'Remove Co-Owner' : 'Co-Owner'}
                      </button>
                    )}

                    {canAssignAdmin && (
                      <button
                        type="button"
                        disabled={
                          busyUid === m.uid ||
                          (m.role !== 'ADMIN' && adminCount >= maxAdmins)
                        }
                        onClick={() =>
                          void runAction(m.uid, () =>
                            onAssignRole(m.uid, m.role === 'ADMIN' ? 'MEMBER' : 'ADMIN')
                          )
                        }
                        className="min-h-[34px] px-2.5 rounded-lg bg-[#111A28] border border-[#24364A] text-[11px] font-semibold text-[#C7D0DA] hover:text-white disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Shield className="w-3.5 h-3.5" />
                        {m.role === 'ADMIN' ? 'Remove Admin' : 'Make Admin'}
                      </button>
                    )}

                    {canModerate && m.isOnline && (
                      <>
                        <button
                          type="button"
                          disabled={busyUid === m.uid}
                          onClick={() => void runAction(m.uid, () => onInviteUser(m.uid))}
                          title="Invite to speaker seat"
                          className="min-h-[34px] min-w-[34px] rounded-lg bg-[#111A28] border border-[#24364A] text-[#38B6FF] hover:border-[#38B6FF] flex items-center justify-center cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyUid === m.uid}
                          onClick={() => void runAction(m.uid, () => onMuteUser(m.uid))}
                          title={m.isMutedByAdmin ? 'Unmute user' : 'Mute user'}
                          className={`min-h-[34px] min-w-[34px] rounded-lg border flex items-center justify-center cursor-pointer ${
                            m.isMutedByAdmin
                              ? 'bg-red-500/20 border-red-500/40 text-red-300'
                              : 'bg-[#111A28] border-[#24364A] text-[#C7D0DA]'
                          }`}
                        >
                          <VolumeX className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyUid === m.uid}
                          onClick={() => void runAction(m.uid, () => onKickUser(m.uid))}
                          title="Remove from room"
                          className="min-h-[34px] min-w-[34px] rounded-lg bg-red-500/15 border border-red-500/35 text-red-300 hover:bg-red-500/25 flex items-center justify-center cursor-pointer"
                        >
                          <UserMinus className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </motion.div>
    </div>
  );
}
