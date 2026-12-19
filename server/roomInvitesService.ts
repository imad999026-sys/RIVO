import crypto from 'crypto';
import { getStore, isRealHumanUserRecord, persistStore } from './store.ts';
import { signRoomInviteToken, verifyRoomInviteToken } from './voiceToken.ts';
import { ROOM_INVITE_CONFIG, VOICE_CONFIG } from '../src/config/voiceConfig.ts';
import { getEffectiveVipLevel, getSafeFrameId } from '../src/config/economyConfig.ts';
import type { RoomInviteCandidate, RoomInviteRecord, RivoUserRecord } from '../src/types/rivo.ts';

// Rolling 60-second invite timestamps per inviter uid (enforces 10 invites / minute)
const inviterRateBuckets = new Map<string, number[]>();
// Per-inviter -> targetUid last invite timestamp (enforces 30-second cooldown per friend)
const inviterCooldownMap = new Map<string, number>();

export function resetInviteRateLimitersForTest() {
  inviterRateBuckets.clear();
  inviterCooldownMap.clear();
}

export function isBlockedBidirectionally(uidA: string, uidB: string): boolean {
  const store = getStore();
  const blocksA = store.blockedUsers[uidA] || [];
  const blocksB = store.blockedUsers[uidB] || [];
  return blocksA.includes(uidB) || blocksB.includes(uidA);
}

function pruneExpiredRoomInvites(nowMs = Date.now()) {
  const store = getStore();
  if (!Array.isArray(store.roomInvites)) {
    store.roomInvites = [];
    return;
  }
  const keepCutoffMs = nowMs - 7 * 24 * 60 * 60_000;
  for (const inv of store.roomInvites) {
    if (inv.status === 'PENDING' && inv.expiresAtMs <= nowMs) {
      inv.status = 'EXPIRED';
    }
  }
  if (store.roomInvites.length > 500) {
    store.roomInvites = store.roomInvites
      .filter((inv) => inv.createdAtMs >= keepCutoffMs)
      .slice(-400);
  }
}

export function getInviteCooldownRemainingSec(inviterUid: string, targetUid: string, nowMs = Date.now()): number {
  const key = `${inviterUid}::${targetUid}`;
  const lastMs = inviterCooldownMap.get(key) || 0;
  if (!lastMs) return 0;
  const elapsedMs = nowMs - lastMs;
  const cooldownMs = ROOM_INVITE_CONFIG.cooldownSec * 1000;
  if (elapsedMs >= cooldownMs) return 0;
  return Math.ceil((cooldownMs - elapsedMs) / 1000);
}

export function listRoomInviteCandidates(params: {
  roomId: string;
  viewerUid: string;
  onlineUids: Set<string>;
  search?: string;
}): { friends: RoomInviteCandidate[]; recentPlayers: RoomInviteCandidate[] } {
  const store = getStore();
  const room = store.rooms[params.roomId];
  if (!room) throw new Error('Room not found.');

  const nowMs = Date.now();
  const inRoomUids = new Set(room.participants.map((p) => p.uid));
  const q = String(params.search || '').trim().toLowerCase();

  // Map users currently inside any open room
  const activeRoomTitleByUid = new Map<string, string>();
  for (const r of Object.values(store.rooms)) {
    if (r.status !== 'OPEN') continue;
    for (const p of r.participants) {
      activeRoomTitleByUid.set(p.uid, r.title);
    }
  }

  const recentEntries = Array.isArray(store.recentCoPlayers?.[params.viewerUid])
    ? store.recentCoPlayers![params.viewerUid]
    : [];
  const recentOrder = new Map<string, number>();
  recentEntries.forEach((e, idx) => recentOrder.set(e.uid, idx));

  const buildCandidate = (member: RivoUserRecord, source: 'FRIEND' | 'RECENT'): RoomInviteCandidate | null => {
    if (member.uid === params.viewerUid || member.status !== 'ACTIVE') return null;
    if (isBlockedBidirectionally(params.viewerUid, member.uid)) return null;
    if (
      q &&
      !member.username.toLowerCase().includes(q) &&
      !String(member.rivoId || '').toLowerCase().includes(q)
    ) {
      return null;
    }

    const activeRoomTitle = activeRoomTitleByUid.get(member.uid);
    const isOnline =
      member.privacyOnlineVisible !== false &&
      Boolean(member.isOnline || params.onlineUids.has(member.uid) || activeRoomTitle);

    const alreadyInRoom = inRoomUids.has(member.uid);
    const statusLabel = alreadyInRoom
      ? 'In this room'
      : isOnline
        ? activeRoomTitle
          ? `In ${activeRoomTitle}`
          : 'Online'
        : 'Offline';

    return {
      uid: member.uid,
      rivoId: member.rivoId,
      username: member.username,
      avatarUrl: member.avatarUrl || '',
      frameId: getSafeFrameId(member),
      vipLevel: getEffectiveVipLevel(member),
      isOnline,
      statusLabel,
      alreadyInRoom,
      cooldownRemainingSec: getInviteCooldownRemainingSec(params.viewerUid, member.uid, nowMs),
      source,
    };
  };

  const friends: RoomInviteCandidate[] = [];
  const recentPlayers: RoomInviteCandidate[] = [];

  for (const member of Object.values(store.users)) {
    if (!isRealHumanUserRecord(member)) continue;
    const c = buildCandidate(member, 'FRIEND');
    if (!c) continue;
    friends.push(c);
    if (recentOrder.has(member.uid)) {
      recentPlayers.push({ ...c, source: 'RECENT' });
    }
  }

  friends.sort((a, b) => {
    if (a.alreadyInRoom !== b.alreadyInRoom) return a.alreadyInRoom ? 1 : -1;
    if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
    return a.username.localeCompare(b.username);
  });

  recentPlayers.sort((a, b) => {
    const idxA = recentOrder.get(a.uid) ?? 9999;
    const idxB = recentOrder.get(b.uid) ?? 9999;
    return idxA - idxB;
  });

  return {
    friends: friends.slice(0, 80),
    recentPlayers: recentPlayers.slice(0, 30),
  };
}

export function createRoomFriendInvite(params: {
  roomId: string;
  inviter: RivoUserRecord;
  targetUid: string;
  nowMs?: number;
}): RoomInviteRecord {
  const store = getStore();
  const nowMs = params.nowMs ?? Date.now();
  pruneExpiredRoomInvites(nowMs);

  const room = store.rooms[params.roomId];
  if (!room) {
    throw new Error('This room could not be found.');
  }
  if (room.status === 'CLOSED') {
    throw new Error('This room is closed.');
  }
  if (room.participants.length >= VOICE_CONFIG.maxRoomParticipants) {
    throw new Error('This room is full right now.');
  }
  if (!room.participants.some((p) => p.uid === params.inviter.uid)) {
    throw new Error('Join the room before inviting friends.');
  }

  const targetUid = String(params.targetUid || '').trim();
  if (!targetUid || targetUid === params.inviter.uid) {
    throw new Error('Select a valid friend to invite.');
  }

  const targetUser = store.users[targetUid];
  if (!targetUser || targetUser.status !== 'ACTIVE') {
    throw new Error('That user is unavailable right now.');
  }

  // Bidirectional block enforcement
  if (isBlockedBidirectionally(params.inviter.uid, targetUid)) {
    throw new Error('You cannot invite this user.');
  }

  if (room.participants.some((p) => p.uid === targetUid)) {
    throw new Error(`${targetUser.username} is already in this room.`);
  }

  // Per-friend 30-second cooldown
  const cooldownLeft = getInviteCooldownRemainingSec(params.inviter.uid, targetUid, nowMs);
  if (cooldownLeft > 0) {
    throw new Error(`Already invited. Wait ${cooldownLeft}s before inviting again.`);
  }

  // Sender rate limit: 10 invites per rolling 60-second window
  const windowStart = nowMs - 60_000;
  const recentSent = (inviterRateBuckets.get(params.inviter.uid) || []).filter(
    (ts) => ts > windowStart
  );
  if (recentSent.length >= ROOM_INVITE_CONFIG.maxInvitesPerMinute) {
    throw new Error('Invite limit reached (10 invites per minute). Please wait a moment.');
  }

  // Target pending invite cap: at most 5 active pending invites per user
  const activePendingForTarget = (store.roomInvites || []).filter(
    (inv) =>
      inv.targetUid === targetUid &&
      inv.status === 'PENDING' &&
      inv.expiresAtMs > nowMs
  );
  if (activePendingForTarget.length >= ROOM_INVITE_CONFIG.maxPendingPerTarget) {
    throw new Error(`${targetUser.username} already has too many pending room invites right now.`);
  }

  const inviteId = `rinv_${crypto.randomBytes(8).toString('hex')}`;
  const signed = signRoomInviteToken({
    inviteId,
    roomId: room.id,
    inviterUid: params.inviter.uid,
    targetUid,
    ttlMs: ROOM_INVITE_CONFIG.inviteTokenTtlMs,
  });

  const record: RoomInviteRecord = {
    inviteId,
    roomId: room.id,
    roomCode: room.roomCode,
    roomTitle: room.title,
    roomType: room.roomType,
    roomMode: room.roomMode || 'VOICE',
    isLocked: Boolean(room.hasPassword),
    inviterUid: params.inviter.uid,
    inviterName: params.inviter.username,
    inviterAvatar: params.inviter.avatarUrl || '',
    inviterFrameId: getSafeFrameId(params.inviter),
    targetUid,
    targetName: targetUser.username,
    inviteToken: signed.token,
    nonce: signed.nonce,
    status: 'PENDING',
    createdAt: new Date(nowMs).toISOString(),
    createdAtMs: nowMs,
    expiresAtMs: signed.expiresAtMs,
    usedAt: null,
  };

  if (!Array.isArray(store.roomInvites)) store.roomInvites = [];
  store.roomInvites.push(record);

  recentSent.push(nowMs);
  inviterRateBuckets.set(params.inviter.uid, recentSent);
  inviterCooldownMap.set(`${params.inviter.uid}::${targetUid}`, nowMs);

  persistStore();
  return record;
}

/**
 * Validates and atomically consumes a single-use signed room invite token so an invited user
 * can join a PIN-locked room ONCE without entering the room PIN.
 * Must be called inside withStoreLock().
 */
export function verifyAndConsumeRoomInviteToken(params: {
  roomId: string;
  joiningUid: string;
  inviteToken: string;
}): RoomInviteRecord {
  const store = getStore();
  const nowMs = Date.now();
  pruneExpiredRoomInvites(nowMs);

  const payload = verifyRoomInviteToken(params.inviteToken);
  if (!payload) {
    throw new Error('This room invite has expired or is invalid.');
  }
  if (payload.roomId !== params.roomId) {
    throw new Error('This invite does not match the selected room.');
  }
  if (payload.targetUid !== params.joiningUid) {
    throw new Error('This invite was sent to another user.');
  }
  if (isBlockedBidirectionally(payload.inviterUid, params.joiningUid)) {
    throw new Error('You cannot use this invite.');
  }

  const record = (store.roomInvites || []).find(
    (inv) =>
      inv.inviteId === payload.inviteId &&
      inv.nonce === payload.nonce &&
      inv.roomId === params.roomId &&
      inv.targetUid === params.joiningUid
  );

  if (!record) {
    throw new Error('This room invite is no longer valid.');
  }
  if (record.status === 'USED' || record.usedAt) {
    throw new Error('This room invite has already been used.');
  }
  if (record.status === 'EXPIRED' || record.expiresAtMs <= nowMs) {
    record.status = 'EXPIRED';
    persistStore();
    throw new Error('This room invite has expired.');
  }

  // Consume atomically (single-use)
  record.status = 'USED';
  record.usedAt = new Date(nowMs).toISOString();
  persistStore();
  return record;
}

export function listRoomInviteMessagesForUser(uid: string): RoomInviteRecord[] {
  const store = getStore();
  const nowMs = Date.now();
  pruneExpiredRoomInvites(nowMs);

  return (store.roomInvites || [])
    .filter((inv) => {
      if (inv.inviterUid !== uid && inv.targetUid !== uid) return false;
      const peerUid = inv.inviterUid === uid ? inv.targetUid : inv.inviterUid;
      if (isBlockedBidirectionally(uid, peerUid)) return false;
      return true;
    })
    .slice(-120);
}
