import crypto from 'crypto';
import { calculateRoomLevelFromPoints } from '../src/config/levelConfig.ts';
import type {
  BffBreakRequestRecord,
  RelationshipTagRequestRecord,
  RivoUserRecord,
  RoomBackgroundConfig,
  RoomBackgroundPreset,
  RoomExpState,
  RoomMemberRecord,
  RoomMode,
  RoomParticipant,
  RoomRole,
  RoomSeat,
  RoomYouTubeQueueItem,
  RoomYouTubeState,
  UserSavedRelationshipTag,
  VoiceRoom,
} from '../src/types/rivo.ts';
import {
  RELATIONSHIP_TAG_DEFS,
  ROOM_SEAT_CONFIG,
  ROOM_THEME_PRESETS,
  computeRelationshipTagLevel,
  getRoomRoleLimitsForLevel,
  sanitizeRoomTags,
} from '../src/config/roomConfig.ts';
import {
  BFF_COINS_PER_BOND_POINT,
  BFF_EXTENDED_DISPLAY_COST,
  BFF_FORCE_BREAK_COST,
  BFF_FREE_DISPLAY_SLOTS,
  BFF_FREE_SLOTS,
  BFF_MAX_SLOTS,
  BFF_PAID_SLOT_PRICES,
  BFF_VIP_BONUS_RULES,
  SLOT_UNLOCK_ENABLED,
  computeBffBondLevel,
  getBffDisplaySlotSummary,
  getBffTagEffectiveBondPoints,
  getBffTagPalette,
  getNextBffPaidSlotRule,
  getNextVipBonusBffRule,
  type CanonicalTagId,
} from '../src/config/bffConfig.ts';
import { ensureBffBondOnTagAccepted, removeBffBondRecord } from './bffBondService.ts';
import { CANONICAL_TAG_IDS } from '../src/config/tagAssets.ts';
import {
  ADVANCED_ROOM_ROLE_LIMITS,
  appendCoinLedger,
  enforceFixedOwnerSeat,
  getEffectiveVipLevel,
  getStore,
  getWallet,
  hashPassword,
  isRealHumanUserRecord,
  persistStore,
  sanitizeRoom,
  sendOfficialMessage,
  verifyPassword,
} from './store.ts';

export const OWNER_SEAT_INDEX = 0;

export const LEADERSHIP_ABSENT_MESSAGE =
  'The owner, co-owners and admins are offline or not in this room. Seats are unavailable until an authorized room leader returns.';

export const MAX_DAILY_ROOM_EXP = 55_000;
export const DEFAULT_LOUNGE_COVER = '/assets/images/rivo_lounge_cover_1795605509115.jpg';

export function createDefaultRoomBackground(): RoomBackgroundConfig {
  return {
    mode: 'PRESET',
    preset: 'ROYAL_PURPLE',
    customAssetId: null,
    customAssetUrl: null,
    cropPositionX: 50,
    cropPositionY: 50,
    cropZoom: 1,
    allowLeadershipManageCustom: false,
    moderationStatus: 'APPROVED',
    updatedByUid: null,
    updatedAt: null,
  };
}

// ============================================================================
// SHARED HELPERS (STRICTLY NON-OWNERSHIP UTILITIES)
// ============================================================================
function getUtcDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function getNextHourlyBoundaryIso(now = new Date()): string {
  const next = new Date(now.getTime());
  next.setUTCMinutes(0, 0, 0);
  next.setUTCHours(next.getUTCHours() + 1);
  return next.toISOString();
}

function createInitialExpState(now = new Date()): RoomExpState {
  return {
    dailyExpDate: getUtcDateKey(now),
    dailyCap: MAX_DAILY_ROOM_EXP,
    dailyAwardedExp: 0,
    dailyTaskContributionExp: 0,
    pendingHourlyExp: 0,
    todayVoiceStayMinutes: 0,
    todayVoiceStayExp: 0,
    todayGiftExp: 0,
    lastExpSettledAt: null,
    nextExpSettlementAt: getNextHourlyBoundaryIso(now),
  };
}

function rollDailyExpIfNeeded(room: VoiceRoom, now = new Date()) {
  if (room.roomType !== 'ADVANCED') return;
  if (!room.expState) {
    room.expState = createInitialExpState(now);
    return;
  }
  const today = getUtcDateKey(now);
  if (room.expState.dailyExpDate !== today) {
    room.expState.dailyExpDate = today;
    room.expState.dailyAwardedExp = 0;
    room.expState.dailyTaskContributionExp = 0;
    room.expState.pendingHourlyExp = 0;
    room.expState.todayVoiceStayMinutes = 0;
    room.expState.todayVoiceStayExp = 0;
    room.expState.todayGiftExp = 0;
    room.expState.nextExpSettlementAt = getNextHourlyBoundaryIso(now);
  }
}

export function getRoleLimitsForLevel(
  level: number,
  isCpRoom = false
): { maxAdmins: number; maxCoOwners: number } {
  return getRoomRoleLimitsForLevel(level, isCpRoom);
}

export function isCpOrWeddingRoom(room: VoiceRoom): boolean {
  return Boolean(room.isWeddingRoom || room.marriageId || room.weddingId);
}

export function getEffectiveRoomRole(room: VoiceRoom, uid: string): RoomRole {
  if (room.ownerUid === uid) return 'OWNER';
  const perm = (room.permanentMembers || []).find((m) => m.uid === uid);
  const part = (room.participants || []).find((p) => p.uid === uid);
  const resolved: RoomRole =
    perm && perm.role !== 'MEMBER' ? perm.role : part?.role || perm?.role || 'MEMBER';
  // CP rooms keep their own rule: owner + co-owner only, no admins
  if (isCpOrWeddingRoom(room) && resolved === 'ADMIN') {
    return 'MEMBER';
  }
  return resolved;
}

function assertNotTempBanned(room: VoiceRoom, uid: string) {
  if (room.ownerUid === uid) return;
  if (!room.tempBansByUid) return;
  const entry = room.tempBansByUid[uid];
  if (!entry) return;
  const nowMs = Date.now();
  if (entry.expiresAtMs <= nowMs) {
    delete room.tempBansByUid[uid];
    return;
  }
  const remainMins = Math.max(1, Math.ceil((entry.expiresAtMs - nowMs) / 60_000));
  throw new Error(
    `You were temporarily removed from this room. Try joining again in ${remainMins} minute${remainMins === 1 ? '' : 's'}.`
  );
}

export function getRoomRoleRank(role: RoomRole): number {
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

function buildInitialSeats(owner: RivoUserRecord, partnerSeatEnabled = false): RoomSeat[] {
  const seats: RoomSeat[] = [];
  for (let i = 0; i < 10; i++) {
    const seatType: RoomSeat['seatType'] =
      i === OWNER_SEAT_INDEX ? 'OWNER' : i === 1 && partnerSeatEnabled ? 'PARTNER' : 'SPEAKER';
    if (i === OWNER_SEAT_INDEX) {
      seats.push({
        seatIndex: OWNER_SEAT_INDEX,
        seatType: 'OWNER',
        occupantUid: owner.uid,
        occupantName: owner.username,
        occupantAvatar: owner.avatarUrl,
        occupantVipLevel: owner.vipLevel,
        occupantCharmLevel: owner.charmLevel,
        occupantCharmTier: owner.charmTier,
        occupantFrameId: owner.frameId,
        occupantNameColor: owner.nameColor,
        occupantRole: 'OWNER',
        isLocked: false,
        isMicMuted: true,
        isMicLive: false,
        isSpeaking: false,
        isOwnerAbsent: false,
        ownerPresenceStatus: 'ONLINE',
      });
    } else {
      seats.push({
        seatIndex: i,
        seatType,
        occupantUid: null,
        occupantName: null,
        occupantAvatar: null,
        occupantVipLevel: 0,
        occupantFrameId: null,
        isLocked: false,
        isMicMuted: true,
        isMicLive: false,
        isSpeaking: false,
      });
    }
  }
  return seats;
}

/**
 * Clears a user from non-owner speaker seats (Seats 1..9).
 * FIXED OWNER SEAT FINAL RULE:
 * Seat 0 (Owner Seat) is NEVER removed, cleared, or released when the owner leaves or disconnects.
 * Only its live mic/speaking flags are turned off when the owner disconnects.
 */
function clearUserFromSeats(room: VoiceRoom, uid: string) {
  for (const s of room.seats) {
    if (s.seatIndex === OWNER_SEAT_INDEX) {
      if (s.occupantUid === uid || room.ownerUid === uid) {
        s.isMicLive = false;
        s.isMicMuted = true;
        s.isSpeaking = false;
      }
      continue;
    }
    if (s.occupantUid === uid) {
      s.occupantUid = null;
      s.occupantName = null;
      s.occupantAvatar = null;
      s.occupantVipLevel = 0;
      s.occupantCharmLevel = undefined;
      s.occupantCharmTier = undefined;
      s.occupantFrameId = null;
      s.occupantRole = undefined;
      s.isMicLive = false;
      s.isMicMuted = true;
      s.isSpeaking = false;
    }
  }
}

function pushSystemMessage(room: VoiceRoom, content: string, type: 'SYSTEM' | 'ANNOUNCEMENT' | 'GIFT' = 'SYSTEM') {
  room.messages.push({
    id: `msg_${crypto.randomBytes(6).toString('hex')}`,
    roomId: room.id,
    senderUid: 'system',
    senderName: 'RIVO Lounge',
    senderVipLevel: 0,
    type,
    content,
    createdAt: new Date().toISOString(),
  });
  if (room.messages.length > 220) {
    room.messages = room.messages.slice(-220);
  }
}

function makeParticipant(user: RivoUserRecord, role: RoomRole, seq: number, now: string): RoomParticipant {
  return {
    uid: user.uid,
    rivoId: user.rivoId,
    username: user.username,
    avatarUrl: user.avatarUrl,
    vipLevel: user.vipLevel,
    charmTier: user.charmTier,
    charmLevel: user.charmLevel,
    userLevel: user.userLevel,
    nameColor: user.nameColor,
    role,
    isMutedByAdmin: false,
    joinSequence: seq,
    joinedAt: now,
  };
}

function makeMemberRecord(user: RivoUserRecord, role: RoomRole, now: string): RoomMemberRecord {
  return {
    uid: user.uid,
    rivoId: user.rivoId,
    username: user.username,
    avatarUrl: user.avatarUrl,
    vipLevel: user.vipLevel,
    charmTier: user.charmTier,
    charmLevel: user.charmLevel,
    userLevel: user.userLevel,
    role,
    contributionExp: 0,
    joinedAt: now,
  };
}

function isRoomLockedForExp(room: VoiceRoom): boolean {
  return Boolean(room.hasPassword || room.isPrivate);
}

// ============================================================================
// SYSTEM A: NORMAL ROOM — TEMPORARY & FREE
// Strictly separate ownership, creation, join, leave & role logic.
// - 1 owner only
// - ZERO admins, ZERO co-owners
// - Temporary lifecycle
// - Atomic ownership transfer to 2nd eligible joined user (or next eligible)
// - Closes when no eligible members remain
// ============================================================================
export function createNormalVoiceRoom(params: {
  owner: RivoUserRecord;
  title: string;
  topic: string;
  category: VoiceRoom['category'];
  roomMode?: RoomMode;
  tags?: string[];
  region?: string;
  isPrivate: boolean;
  password?: string;
}): VoiceRoom {
  if (params.owner.status !== 'ACTIVE') {
    throw new Error('Only active verified RIVO accounts can create a room.');
  }

  const store = getStore();
  const now = new Date().toISOString();
  const id = `nrm_${crypto.randomBytes(6).toString('hex')}`;
  const roomCode = `${Math.floor(100000 + Math.random() * 900000)}`;
  const passwordHash = params.password?.trim() ? hashPassword(params.password.trim()) : null;
  const cleanTitle = params.title.trim().slice(0, 80);
  const safeMode: RoomMode = params.roomMode === 'VIDEO' ? 'VIDEO' : 'VOICE';
  const cleanTags = sanitizeRoomTags(params.tags);

  const room: VoiceRoom & { passwordHash?: string | null } = {
    id,
    roomType: 'NORMAL',
    roomMode: safeMode,
    tags: cleanTags,
    allowEveryoneAddVideo: false,
    youtubeState:
      safeMode === 'VIDEO'
        ? {
            videoId: null,
            title: null,
            thumbnailUrl: null,
            channelName: null,
            durationSec: null,
            durationLabel: null,
            startedAtServerTime: null,
            queue: [],
            updatedAt: now,
            updatedByUid: params.owner.uid,
            updatedByName: params.owner.username,
          }
        : null,
    isPermanent: false,
    permanentRoomId: null,
    roomCode,
    title: cleanTitle,
    topic: params.topic.trim().slice(0, 180),
    category: params.category,
    region: (params.region || 'Global').trim().slice(0, 40),
    coverImage: DEFAULT_LOUNGE_COVER,
    background: createDefaultRoomBackground(),
    ownerUid: params.owner.uid,
    ownerName: params.owner.username,
    ownerRivoId: params.owner.rivoId,
    ownerAvatar: params.owner.avatarUrl,
    ownerVipLevel: getEffectiveVipLevel(params.owner),
    seatCapacity: 10,
    extraSeatsEnabled: false,
    partnerSeatEnabled: false,
    isPrivate: params.isPrivate,
    hasPassword: Boolean(passwordHash),
    passwordHash,
    requireHostPresent: false,
    micsUnavailable: false,
    micsUnavailableReason: null,
    status: 'OPEN',
    announcement: `Welcome to ${cleanTitle}. Free temporary room — ownership transfers automatically if the host leaves.`,
    roomLevel: 1,
    roomXp: 0,
    roomLevelPoints: 0,
    roomLevelCoinRemainder: 0,
    roleLimits: getRoleLimitsForLevel(1, false),
    expState: null,
    permanentMembers: [],
    fanUids: [],
    contributions: {},
    giftContributions: {},
    seats: buildInitialSeats(params.owner, false),
    participants: [makeParticipant(params.owner, 'OWNER', 1, now)],
    messages: [],
    seatInvitations: [],
    nextJoinSequence: 2,
    createdAt: now,
    updatedAt: now,
  };

  pushSystemMessage(room, `${params.owner.username} opened a free temporary 10-seat room.`);
  store.rooms[id] = room;
  persistStore();
  return sanitizeRoom(room);
}

function recordUserRecentRoom(user: RivoUserRecord, roomId: string) {
  if (!Array.isArray(user.recentRoomIds)) user.recentRoomIds = [];
  user.recentRoomIds = [roomId, ...user.recentRoomIds.filter((id) => id !== roomId)].slice(0, 30);
}

function recordRecentCoPlayersForRoom(room: VoiceRoom, joiningUid: string) {
  const store = getStore();
  if (!store.recentCoPlayers) store.recentCoPlayers = {};
  const nowMs = Date.now();
  const peers = room.participants
    .map((p) => p.uid)
    .filter((uid) => uid && uid !== joiningUid);

  const upsertRecent = (ownerUid: string, peerUid: string) => {
    const list = Array.isArray(store.recentCoPlayers![ownerUid])
      ? store.recentCoPlayers![ownerUid]
      : [];
    const filtered = list.filter((e) => e.uid !== peerUid);
    filtered.unshift({ uid: peerUid, metAtMs: nowMs });
    store.recentCoPlayers![ownerUid] = filtered.slice(0, 30);
  };

  for (const peerUid of peers.slice(0, 20)) {
    upsertRecent(joiningUid, peerUid);
    upsertRecent(peerUid, joiningUid);
  }
}

export function joinNormalVoiceRoom(
  roomId: string,
  user: RivoUserRecord,
  password?: string,
  options?: { bypassPassword?: boolean; maxParticipants?: number }
): VoiceRoom {
  const store = getStore();
  const room = store.rooms[roomId];
  if (!room || room.roomType !== 'NORMAL') throw new Error('Normal voice room not found.');
  if (room.status === 'CLOSED') throw new Error('This room is closed.');
  if (user.status !== 'ACTIVE') throw new Error('Suspended accounts cannot join voice rooms.');
  assertNotTempBanned(room, user.uid);

  const existing = room.participants.find((p) => p.uid === user.uid);
  const maxParticipants = options?.maxParticipants || 100;
  if (!existing && room.participants.length >= maxParticipants) {
    throw new Error('This room is full right now.');
  }

  const effectiveRole = getEffectiveRoomRole(room, user.uid);
  const isLeader =
    effectiveRole === 'OWNER' || effectiveRole === 'CO_OWNER' || effectiveRole === 'ADMIN';

  if (
    room.hasPassword &&
    room.passwordHash &&
    !isLeader &&
    !existing &&
    !options?.bypassPassword
  ) {
    if (!verifyPassword(String(password || ''), room.passwordHash)) {
      throw new Error('Incorrect room password.');
    }
  }

  const now = new Date().toISOString();
  if (!existing) {
    const seq = room.nextJoinSequence || room.participants.length + 1;
    room.nextJoinSequence = seq + 1;
    room.participants.push(makeParticipant(user, effectiveRole, seq, now));
    pushSystemMessage(room, `${user.username} joined the room.`);
    room.updatedAt = now;
  } else {
    existing.role = effectiveRole;
  }
  if (room.ownerUid === user.uid) {
    room.ownerTemporarilyOffline = false;
  }
  recordUserRecentRoom(user, room.id);
  recordRecentCoPlayersForRoom(room, user.uid);
  enforceFixedOwnerSeat(room, store.users);
  persistStore();
  return sanitizeRoom(room);
}

/**
 * Atomic ownership transfer strictly for NORMAL temporary rooms.
 * Must be invoked inside withStoreLock().
 */
export function leaveNormalVoiceRoom(roomId: string, leavingUid: string): {
  room: VoiceRoom;
  closed: boolean;
  transferredToUid: string | null;
} {
  const store = getStore();
  const room = store.rooms[roomId];
  if (!room || room.roomType !== 'NORMAL') throw new Error('Normal voice room not found.');

  const now = new Date().toISOString();
  const wasOwner = room.ownerUid === leavingUid;

  clearUserFromSeats(room, leavingUid);
  room.participants = room.participants.filter((p) => p.uid !== leavingUid);

  let transferredToUid: string | null = null;

  if (wasOwner) {
    // Select eligible remaining members ordered strictly by earliest joinSequence
    const eligibleCandidates = room.participants
      .filter((p) => {
        const record = store.users[p.uid];
        return Boolean(record && record.status === 'ACTIVE' && record.emailVerified);
      })
      .sort((a, b) => a.joinSequence - b.joinSequence);

    const nextOwnerPart = eligibleCandidates[0] || null;
    if (nextOwnerPart) {
      const nextOwnerUser = store.users[nextOwnerPart.uid]!;
      // Atomic swap of owner metadata & role; move new owner onto the fixed Owner Seat (Seat 0)
      room.ownerUid = nextOwnerUser.uid;
      room.ownerName = nextOwnerUser.username;
      room.ownerRivoId = nextOwnerUser.rivoId;
      room.ownerAvatar = nextOwnerUser.avatarUrl;
      room.ownerVipLevel = getEffectiveVipLevel(nextOwnerUser);
      room.ownerTemporarilyOffline = false;
      clearUserFromSeats(room, nextOwnerUser.uid);
      for (const p of room.participants) {
        p.role = p.uid === nextOwnerUser.uid ? 'OWNER' : 'MEMBER';
      }
      transferredToUid = nextOwnerUser.uid;
      pushSystemMessage(
        room,
        `Host departed. Room ownership automatically transferred to ${nextOwnerUser.username}.`
      );
    } else {
      // No eligible members remain -> permanently close temporary room
      room.status = 'CLOSED';
      pushSystemMessage(room, 'ROOM CLOSED — No eligible members remain in this temporary room.');
    }
  } else if (room.participants.length === 0) {
    room.status = 'CLOSED';
    pushSystemMessage(room, 'ROOM CLOSED — All participants left the temporary room.');
  }

  enforceFixedOwnerSeat(room, store.users);
  room.updatedAt = now;
  persistStore();
  return {
    room: sanitizeRoom(room),
    closed: room.status === 'CLOSED',
    transferredToUid,
  };
}

// ============================================================================
// SYSTEM B: ADVANCED ROOM — PERMANENT (LEVELS 1-10)
// Strictly separate ownership, permanence, role limits, leadership presence & EXP.
// - Permanent Room ID & persistence across restarts
// - Owner permanently retains ownership (NEVER transfers on leave)
// - Admin/Co-Owner slots strictly bound by Level 1..10 table
// - When Owner + all Admins/Co-Owners exit -> mics disabled + exact banner
// - When authorized leadership returns -> mics restored automatically
// ============================================================================
export function createAdvancedVoiceRoom(params: {
  owner: RivoUserRecord;
  title: string;
  topic: string;
  category: VoiceRoom['category'];
  roomMode?: RoomMode;
  tags?: string[];
  region?: string;
  coverImage?: string;
  isPrivate: boolean;
  password?: string;
}): VoiceRoom {
  if (params.owner.status !== 'ACTIVE') {
    throw new Error('Only active verified RIVO accounts can create an Advanced room.');
  }

  const store = getStore();
  const now = new Date().toISOString();
  store.permanentRoomSequence = (store.permanentRoomSequence || 800100) + 1;
  const permanentRoomId = `RIVO-${store.permanentRoomSequence}`;
  const roomCode = String(store.permanentRoomSequence);
  const id = `adv_${store.permanentRoomSequence}`;
  const passwordHash = params.password?.trim() ? hashPassword(params.password.trim()) : null;
  const cleanTitle = params.title.trim().slice(0, 80);
  const safeMode: RoomMode = params.roomMode === 'VIDEO' ? 'VIDEO' : 'VOICE';
  const cleanTags = sanitizeRoomTags(params.tags);

  const safeCover =
    params.coverImage &&
    (params.coverImage.startsWith('/assets/') || params.coverImage.startsWith('https://'))
      ? params.coverImage
      : DEFAULT_LOUNGE_COVER;

  const ownerMember = makeMemberRecord(params.owner, 'OWNER', now);

  const room: VoiceRoom & { passwordHash?: string | null } = {
    id,
    roomType: 'ADVANCED',
    roomMode: safeMode,
    tags: cleanTags,
    allowEveryoneAddVideo: false,
    youtubeState:
      safeMode === 'VIDEO'
        ? {
            videoId: null,
            title: null,
            thumbnailUrl: null,
            channelName: null,
            durationSec: null,
            durationLabel: null,
            startedAtServerTime: null,
            queue: [],
            updatedAt: now,
            updatedByUid: params.owner.uid,
            updatedByName: params.owner.username,
          }
        : null,
    isPermanent: true,
    permanentRoomId,
    roomCode,
    title: cleanTitle,
    topic: params.topic.trim().slice(0, 180),
    category: params.category,
    region: (params.region || 'India · Global').trim().slice(0, 40),
    coverImage: safeCover,
    background: createDefaultRoomBackground(),
    ownerUid: params.owner.uid,
    ownerName: params.owner.username,
    ownerRivoId: params.owner.rivoId,
    ownerAvatar: params.owner.avatarUrl,
    ownerVipLevel: getEffectiveVipLevel(params.owner),
    seatCapacity: 10,
    extraSeatsEnabled: false,
    partnerSeatEnabled: false,
    isPrivate: params.isPrivate,
    hasPassword: Boolean(passwordHash),
    passwordHash,
    requireHostPresent: false,
    micsUnavailable: false,
    micsUnavailableReason: null,
    status: 'OPEN',
    announcement: `Welcome to ${cleanTitle} (${permanentRoomId}). Permanent Level 1 Advanced Lounge.`,
    roomLevel: 1,
    roomXp: 0,
    roomLevelPoints: 0,
    roomLevelCoinRemainder: 0,
    roleLimits: getRoleLimitsForLevel(1),
    expState: createInitialExpState(new Date()),
    permanentMembers: [ownerMember],
    fanUids: [params.owner.uid],
    contributions: { [params.owner.uid]: 0 },
    giftContributions: {},
    seats: buildInitialSeats(params.owner, false),
    participants: [makeParticipant(params.owner, 'OWNER', 1, now)],
    messages: [],
    seatInvitations: [],
    nextJoinSequence: 2,
    createdAt: now,
    updatedAt: now,
  };

  pushSystemMessage(
    room,
    `${params.owner.username} established Permanent Advanced Room ${permanentRoomId} (Lv.1 · 10-Seat Lounge).`
  );
  store.rooms[id] = room;
  persistStore();
  return sanitizeRoom(room);
}

function getPermanentRoleInAdvancedRoom(room: VoiceRoom, uid: string): RoomRole {
  if (room.ownerUid === uid) return 'OWNER';
  const member = room.permanentMembers.find((m) => m.uid === uid);
  return member?.role || 'MEMBER';
}

function evaluateAdvancedLeadershipPresence(room: VoiceRoom): boolean {
  if (room.roomType !== 'ADVANCED') return false;
  const leadershipOnline = room.participants.some((p) => {
    const permRole = getPermanentRoleInAdvancedRoom(room, p.uid);
    return permRole === 'OWNER' || permRole === 'CO_OWNER' || permRole === 'ADMIN';
  });

  const previouslyUnavailable = room.micsUnavailable;

  if (!leadershipOnline) {
    room.micsUnavailable = true;
    room.voiceClosed = true;
    room.micsUnavailableReason = LEADERSHIP_ABSENT_MESSAGE;
    // Clear all non-owner speaker seats (Seats 1..9), pending invites, and disable all microphones
    for (const seat of room.seats) {
      if (seat.seatIndex !== OWNER_SEAT_INDEX) {
        seat.occupantUid = null;
        seat.occupantName = null;
        seat.occupantAvatar = null;
        seat.occupantVipLevel = 0;
        seat.occupantCharmLevel = undefined;
        seat.occupantCharmTier = undefined;
        seat.occupantFrameId = null;
        seat.occupantRole = undefined;
      }
      seat.isMicLive = false;
      seat.isMicMuted = true;
      seat.isSpeaking = false;
    }
    room.seatInvitations = [];
    if (!previouslyUnavailable) {
      pushSystemMessage(room, LEADERSHIP_ABSENT_MESSAGE);
    }
  } else {
    room.micsUnavailable = false;
    room.voiceClosed = false;
    room.micsUnavailableReason = null;
    if (previouslyUnavailable) {
      pushSystemMessage(room, 'Authorized room leadership returned. Voice seats are open again.');
    }
  }
  return room.micsUnavailable;
}

export function joinAdvancedVoiceRoom(
  roomId: string,
  user: RivoUserRecord,
  password?: string,
  options?: { bypassPassword?: boolean; maxParticipants?: number }
): VoiceRoom {
  const store = getStore();
  const room = store.rooms[roomId];
  if (!room || room.roomType !== 'ADVANCED') throw new Error('Advanced voice room not found.');
  if (room.status === 'CLOSED') throw new Error('This room is closed.');
  if (user.status !== 'ACTIVE') throw new Error('Suspended accounts cannot join voice rooms.');
  assertNotTempBanned(room, user.uid);

  rollDailyExpIfNeeded(room);

  const permRole = getEffectiveRoomRole(room, user.uid);
  const isLeader = permRole === 'OWNER' || permRole === 'CO_OWNER' || permRole === 'ADMIN';
  const existing = room.participants.find((p) => p.uid === user.uid);
  const maxParticipants = options?.maxParticipants || 100;
  if (!existing && !isLeader && room.participants.length >= maxParticipants) {
    throw new Error('This room is full right now.');
  }

  if (
    room.hasPassword &&
    room.passwordHash &&
    !isLeader &&
    !existing &&
    !options?.bypassPassword
  ) {
    if (!verifyPassword(String(password || ''), room.passwordHash)) {
      throw new Error('Incorrect room password.');
    }
  }

  const now = new Date().toISOString();
  if (!existing) {
    const seq = room.nextJoinSequence || room.participants.length + 1;
    room.nextJoinSequence = seq + 1;
    room.participants.push(makeParticipant(user, permRole, seq, now));
    pushSystemMessage(
      room,
      permRole !== 'MEMBER'
        ? `${user.username} (${permRole.replace('_', '-')}) entered the lounge.`
        : user.vipLevel >= 6
          ? `${user.username} (VIP ${user.vipLevel}) entered the lounge.`
          : `${user.username} joined the lounge.`
    );
  } else {
    existing.role = permRole;
    existing.username = user.username;
    existing.avatarUrl = user.avatarUrl;
    existing.vipLevel = user.vipLevel;
  }

  if (room.ownerUid === user.uid) {
    room.ownerTemporarilyOffline = false;
  }

  recordUserRecentRoom(user, room.id);
  recordRecentCoPlayersForRoom(room, user.uid);

  // Re-evaluate leadership presence (restores mics immediately if Owner/Co-Owner/Admin returned!)
  evaluateAdvancedLeadershipPresence(room);
  enforceFixedOwnerSeat(room, store.users);

  room.updatedAt = now;
  persistStore();
  return sanitizeRoom(room);
}

/**
 * Advanced Room leave logic:
 * - NEVER transfers ownership
 * - NEVER deletes permanent room or permanent members
 * - NEVER removes or releases the Fixed Owner Seat (Seat 0); switches Seat 0 to LEAVE status
 * - Disables speaker microphones & displays exact banner when Owner + all Admins/Co-Owners leave
 */
export function leaveAdvancedVoiceRoom(roomId: string, leavingUid: string): VoiceRoom {
  const store = getStore();
  const room = store.rooms[roomId];
  if (!room || room.roomType !== 'ADVANCED') throw new Error('Advanced voice room not found.');

  clearUserFromSeats(room, leavingUid);
  room.participants = room.participants.filter((p) => p.uid !== leavingUid);

  // Leadership check — ownership NEVER transfers, room remains permanent & OPEN
  evaluateAdvancedLeadershipPresence(room);
  // Keep Owner Seat (Seat 0) permanently bound to the owner with real-time LEAVE status
  enforceFixedOwnerSeat(room, store.users);

  room.updatedAt = new Date().toISOString();
  persistStore();
  return sanitizeRoom(room);
}

/**
 * Real-time WebSocket owner presence synchronization (connect / abrupt disconnect).
 * Must be invoked inside withStoreLock().
 * - When the owner disconnects, NEVER removes or releases the Owner Seat; displays LEAVE status in real time.
 * - When the owner reconnects, restores ONLINE status on the fixed Owner Seat in real time.
 */
export function handleOwnerRealtimePresenceChange(
  roomId: string,
  ownerUid: string,
  isConnected: boolean
): VoiceRoom | null {
  const store = getStore();
  const room = store.rooms[roomId];
  if (!room || room.status !== 'OPEN' || room.ownerUid !== ownerUid) {
    return null;
  }

  if (room.roomType === 'ADVANCED') {
    if (!isConnected) {
      const wasPresent = room.participants.some((p) => p.uid === ownerUid);
      if (!wasPresent && room.seats[OWNER_SEAT_INDEX]?.ownerPresenceStatus === 'LEAVE') {
        return null;
      }
      return leaveAdvancedVoiceRoom(roomId, ownerUid);
    }

    const ownerRecord = store.users[ownerUid];
    if (!ownerRecord || ownerRecord.status !== 'ACTIVE') {
      return null;
    }
    const wasPresent = room.participants.some((p) => p.uid === ownerUid);
    if (wasPresent && room.seats[OWNER_SEAT_INDEX]?.ownerPresenceStatus === 'ONLINE' && !room.ownerTemporarilyOffline) {
      return null;
    }
    return joinAdvancedVoiceRoom(roomId, ownerRecord);
  }

  // NORMAL temporary room: real-time socket drop marks Owner Seat LEAVE without releasing it
  const prevOffline = Boolean(room.ownerTemporarilyOffline);
  const nextOffline = !isConnected;
  if (prevOffline === nextOffline && room.seats[OWNER_SEAT_INDEX]?.ownerPresenceStatus === (isConnected ? 'ONLINE' : 'LEAVE')) {
    return null;
  }

  room.ownerTemporarilyOffline = nextOffline;
  if (nextOffline && room.seats[OWNER_SEAT_INDEX]) {
    room.seats[OWNER_SEAT_INDEX].isMicLive = false;
    room.seats[OWNER_SEAT_INDEX].isMicMuted = true;
    room.seats[OWNER_SEAT_INDEX].isSpeaking = false;
  }
  enforceFixedOwnerSeat(room, store.users);
  room.updatedAt = new Date().toISOString();
  persistStore();
  return sanitizeRoom(room);
}

/**
 * Handles real-time socket disconnect for any Advanced Room leader (Co-Owner or Admin)
 * so the room immediately transitions to its closed voice state when no leadership remains.
 */
export function handleAdvancedLeaderRealtimeDisconnect(
  roomId: string,
  uid: string
): VoiceRoom | null {
  const store = getStore();
  const room = store.rooms[roomId];
  if (!room || room.status !== 'OPEN' || room.roomType !== 'ADVANCED') {
    return null;
  }
  const role = getPermanentRoleInAdvancedRoom(room, uid);
  if (role !== 'OWNER' && role !== 'CO_OWNER' && role !== 'ADMIN') {
    return null;
  }
  const wasPresent = room.participants.some((p) => p.uid === uid);
  if (!wasPresent) {
    return null;
  }
  return leaveAdvancedVoiceRoom(roomId, uid);
}

export function joinAdvancedPermanentMembership(roomId: string, user: RivoUserRecord): VoiceRoom {
  const store = getStore();
  const room = store.rooms[roomId];
  if (!room || room.roomType !== 'ADVANCED') {
    throw new Error('Permanent membership is only available for Advanced rooms.');
  }
  const existing = room.permanentMembers.find((m) => m.uid === user.uid);
  if (!existing) {
    room.permanentMembers.push(makeMemberRecord(user, 'MEMBER', new Date().toISOString()));
    if (typeof room.contributions[user.uid] !== 'number') {
      room.contributions[user.uid] = 0;
    }
    room.updatedAt = new Date().toISOString();
    persistStore();
  }
  return sanitizeRoom(room);
}

export function toggleRoomFan(roomId: string, uid: string): { room: VoiceRoom; isFan: boolean } {
  const store = getStore();
  const room = store.rooms[roomId];
  if (!room) throw new Error('Room not found.');
  const user = store.users[uid];
  const idx = room.fanUids.indexOf(uid);
  let isFan = false;
  if (idx >= 0) {
    room.fanUids.splice(idx, 1);
    isFan = false;
    if (user && Array.isArray(user.followedRoomIds)) {
      user.followedRoomIds = user.followedRoomIds.filter((id) => id !== roomId);
    }
  } else {
    room.fanUids.push(uid);
    isFan = true;
    if (user) {
      if (!Array.isArray(user.followedRoomIds)) user.followedRoomIds = [];
      if (!user.followedRoomIds.includes(roomId)) user.followedRoomIds.unshift(roomId);
    }
  }
  room.updatedAt = new Date().toISOString();
  persistStore();
  return { room: sanitizeRoom(room), isFan };
}

/**
 * Strictly enforce Room Admin & Co-Owner rules across Normal and Advanced rooms.
 * - CP / Wedding rooms keep their own rule (owner + co-owner only, no admins).
 * - ONLY the Room Owner can appoint or remove admins (and co-owners).
 * - Admins cannot appoint or remove other admins.
 * - Max admins by room level comes from ONE shared config (Lv1-2: 2, Lv3-5: 4, Lv6-7: 6, Lv8+: 8).
 * - Removed admins lose rights immediately; Official Messages are sent on appoint & remove.
 */
export function assignRoomRole(params: {
  roomId: string;
  actorUid: string;
  targetUid: string;
  newRole: 'CO_OWNER' | 'ADMIN' | 'MEMBER';
}): VoiceRoom {
  const store = getStore();
  const room = store.rooms[params.roomId];
  if (!room) throw new Error('Room not found.');
  if (room.status === 'CLOSED') throw new Error('ROOM CLOSED');

  if (params.targetUid === room.ownerUid) {
    throw new Error('Room Owner cannot be demoted or removed.');
  }

  const isCp = isCpOrWeddingRoom(room);
  if (isCp && params.newRole === 'ADMIN') {
    throw new Error('CP rooms only support Owner and Co-Owner, not Admins.');
  }

  // STRICT OWNER-ONLY RULE: Only the Room Owner can appoint or remove Admins / Co-Owners
  if (params.actorUid !== room.ownerUid) {
    throw new Error('Only the Room Owner can appoint or remove room admins.');
  }

  const currentTargetRole = getEffectiveRoomRole(room, params.targetUid);

  const targetUser = store.users[params.targetUid];
  if (!targetUser || targetUser.status !== 'ACTIVE') {
    throw new Error('Target user is unavailable.');
  }

  if (!Array.isArray(room.permanentMembers)) {
    room.permanentMembers = [];
  }

  // Ensure target is recorded in permanentMembers list
  let memberRec = room.permanentMembers.find((m) => m.uid === params.targetUid);
  if (!memberRec) {
    memberRec = makeMemberRecord(targetUser, 'MEMBER', new Date().toISOString());
    room.permanentMembers.push(memberRec);
  }

  // Enforce strict level-based limits from unified config
  const effectiveLevel = room.roomType === 'ADVANCED' ? Math.max(1, room.roomLevel || 1) : 1;
  const limits = getRoleLimitsForLevel(effectiveLevel, isCp);
  room.roleLimits = limits;

  if (params.newRole === 'ADMIN' && currentTargetRole !== 'ADMIN') {
    const activeAdmins = room.permanentMembers.filter((m) => m.role === 'ADMIN').length;
    if (activeAdmins >= limits.maxAdmins) {
      throw new Error(
        `Admin limit reached (${activeAdmins}/${limits.maxAdmins} for Room Lv.${effectiveLevel}).`
      );
    }
  }

  if (params.newRole === 'CO_OWNER' && currentTargetRole !== 'CO_OWNER') {
    if (room.roomType !== 'ADVANCED') {
      throw new Error('Co-Owner positions are available only in Advanced Rooms.');
    }
    const activeCoOwners = room.permanentMembers.filter((m) => m.role === 'CO_OWNER').length;
    if (limits.maxCoOwners === 0) {
      throw new Error(
        `Co-Owner positions unlock at Room Level 9 (1 Co-Owner) and Level 10 (2 Co-Owners). Current room is Level ${room.roomLevel}.`
      );
    }
    if (activeCoOwners >= limits.maxCoOwners) {
      throw new Error(
        `Level ${room.roomLevel} Advanced Room limit reached: maximum ${limits.maxCoOwners} Co-Owner(s) allowed.`
      );
    }
  }

  memberRec.role = params.newRole;
  const livePart = room.participants.find((p) => p.uid === params.targetUid);
  if (livePart) {
    livePart.role = params.newRole;
  }
  for (const s of room.seats) {
    if (s.occupantUid === params.targetUid) {
      s.occupantRole = params.newRole;
    }
  }

  if (room.roomType === 'ADVANCED') {
    evaluateAdvancedLeadershipPresence(room);
  }

  // Send Official Message when becoming an admin OR stopping being an admin
  if (params.newRole === 'ADMIN' && currentTargetRole !== 'ADMIN') {
    sendOfficialMessage({
      userId: targetUser.uid,
      title: 'You Are Now a Room Admin',
      body: `${room.ownerName} appointed you as an Admin in "${room.title}". You can now manage seats, mute or move speakers to listeners, temporarily remove disruptive users, edit announcements, manage mic order, and toggle extra seats (Lv.8+).`,
      category: 'SYSTEM',
      referenceId: `room_admin_add_${room.id}_${Date.now()}`,
    });
    pushSystemMessage(room, `${targetUser.username} is now a room admin.`);
  } else if (currentTargetRole === 'ADMIN' && params.newRole !== 'ADMIN') {
    sendOfficialMessage({
      userId: targetUser.uid,
      title: 'Room Admin Role Removed',
      body: `${room.ownerName} removed your Admin role in "${room.title}". Your room admin permissions have been revoked immediately.`,
      category: 'SYSTEM',
      referenceId: `room_admin_remove_${room.id}_${Date.now()}`,
    });
    pushSystemMessage(room, `${targetUser.username} is no longer a room admin.`);
  } else {
    pushSystemMessage(
      room,
      `${targetUser.username} role updated to ${params.newRole.replace('_', '-')}.`
    );
  }

  room.updatedAt = new Date().toISOString();
  persistStore();
  return sanitizeRoom(room);
}

// ============================================================================
// SEAT & MODERATION OPERATIONS (NORMAL & ADVANCED ADMIN SUPPORT)
// ============================================================================
export function performRoomSeatAction(params: {
  roomId: string;
  actorUid: string;
  action:
    | 'TAKE'
    | 'LEAVE_SEAT'
    | 'LOCK'
    | 'UNLOCK'
    | 'MUTE_SEAT'
    | 'MUTE_USER'
    | 'MOVE_TO_LISTENERS'
    | 'KICK_USER'
    | 'INVITE';
  seatIndex?: number;
  targetUid?: string;
  durationMinutes?: number;
}): VoiceRoom {
  const store = getStore();
  const room = store.rooms[params.roomId];
  if (!room) throw new Error('Room not found.');
  if (room.status === 'CLOSED') throw new Error('ROOM CLOSED');

  const actorPart = room.participants.find((p) => p.uid === params.actorUid);
  if (!actorPart) throw new Error('Join the room first.');

  const actorRole: RoomRole = getEffectiveRoomRole(room, params.actorUid);

  const seat =
    typeof params.seatIndex === 'number'
      ? room.seats.find((s) => s.seatIndex === params.seatIndex)
      : undefined;

  if (params.action === 'TAKE') {
    if (!seat) throw new Error('Invalid seat.');
    // FIXED OWNER SEAT RULE #1, #2, #3, #7:
    // - No admin, co-owner, or normal user can occupy Seat 0 (Owner Seat).
    // - Owner cannot move, swap, or change out of Seat 0 into Seats 1..9.
    if (seat.seatIndex === OWNER_SEAT_INDEX) {
      if (room.ownerUid !== params.actorUid) {
        throw new Error('Seat 1 (Owner Seat) is permanently reserved exclusively for the Room Owner.');
      }
      // Owner is already permanently fixed on Seat 0; ensure state is synced without altering seat position
      enforceFixedOwnerSeat(room, store.users);
      room.updatedAt = new Date().toISOString();
      persistStore();
      return sanitizeRoom(room);
    }
    if (room.ownerUid === params.actorUid) {
      throw new Error('The Room Owner is permanently fixed on Seat 1 (Owner Seat) and cannot move or swap seats.');
    }
    if (room.roomType === 'ADVANCED' && room.micsUnavailable) {
      throw new Error(
        'This Voice Room is Closed. Seats are unavailable until an authorized room leader returns.'
      );
    }
    if (seat.isLocked && getRoomRoleRank(actorRole) < 3) {
      throw new Error('This seat is locked.');
    }
    if (seat.occupantUid && seat.occupantUid !== params.actorUid) {
      throw new Error('Seat is already occupied.');
    }
    const currentlySeatedOthers = room.seats.filter(
      (s) => s.occupantUid && s.occupantUid !== params.actorUid
    ).length;
    if (currentlySeatedOthers >= ROOM_SEAT_CONFIG.maxVoicePublishers) {
      throw new Error(
        `Maximum ${ROOM_SEAT_CONFIG.maxVoicePublishers} active voice seats reached.`
      );
    }
    clearUserFromSeats(room, params.actorUid);
    const user = store.users[params.actorUid];
    seat.occupantUid = params.actorUid;
    seat.occupantName = user?.username || actorPart.username;
    seat.occupantAvatar = user?.avatarUrl || actorPart.avatarUrl;
    seat.occupantVipLevel = user?.vipLevel || actorPart.vipLevel;
    seat.occupantUserLevel = user?.userLevel || actorPart.userLevel || 1;
    seat.occupantCharmLevel = user?.charmLevel || actorPart.charmLevel;
    seat.occupantCharmTier = user?.charmTier || actorPart.charmTier;
    seat.occupantFrameId = user?.frameId || 'default';
    seat.occupantNameColor = user?.nameColor || actorPart.nameColor;
    seat.occupantRole = actorRole;
    seat.isMicMuted = actorPart.isMutedByAdmin || room.micsUnavailable;
    seat.isMicLive = false; // Client must publish real WebRTC MediaStreamTrack
    seat.isSpeaking = false;
  } else if (params.action === 'LEAVE_SEAT') {
    if (room.ownerUid === params.actorUid) {
      throw new Error('The Room Owner cannot leave, release, or transfer the fixed Owner Seat.');
    }
    clearUserFromSeats(room, params.actorUid);
  } else if (params.action === 'LOCK' || params.action === 'UNLOCK') {
    if (getRoomRoleRank(actorRole) < 3) {
      throw new Error('Only room leadership can lock or unlock seats.');
    }
    if (!seat) throw new Error('Invalid seat.');
    if (seat.seatIndex === OWNER_SEAT_INDEX) {
      throw new Error('The fixed Owner Seat (Seat 1) cannot be locked, unlocked, or modified.');
    }
    seat.isLocked = params.action === 'LOCK';
    if (seat.isLocked && seat.occupantUid) {
      clearUserFromSeats(room, seat.occupantUid);
    }
  } else if (params.action === 'MUTE_SEAT') {
    if (getRoomRoleRank(actorRole) < 3) {
      throw new Error('Only room leadership can mute a seat.');
    }
    if (!seat) throw new Error('Invalid seat.');
    if (seat.seatIndex === OWNER_SEAT_INDEX && room.ownerUid !== params.actorUid) {
      throw new Error('The Room Owner seat cannot be muted by others.');
    }
    if (seat.occupantUid && seat.occupantUid !== params.actorUid) {
      const occRole = getEffectiveRoomRole(room, seat.occupantUid);
      if (getRoomRoleRank(actorRole) <= getRoomRoleRank(occRole)) {
        throw new Error('You cannot mute a room owner or fellow admin.');
      }
    }
    seat.isMicMuted = !seat.isMicMuted;
    if (seat.isMicMuted) {
      seat.isMicLive = false;
      seat.isSpeaking = false;
    }
    if (seat.occupantUid) {
      const occPart = room.participants.find((p) => p.uid === seat.occupantUid);
      if (occPart && seat.occupantUid !== room.ownerUid) {
        occPart.isMutedByAdmin = seat.isMicMuted;
      }
    }
  } else if (params.action === 'MOVE_TO_LISTENERS') {
    if (getRoomRoleRank(actorRole) < 3) {
      throw new Error('Only the Room Owner or an Admin can move speakers to listeners.');
    }
    const targetUid = String(params.targetUid || seat?.occupantUid || '');
    if (!targetUid) throw new Error('Select a seated user to move to listeners.');
    if (targetUid === room.ownerUid) {
      throw new Error('The Room Owner cannot be moved off the Owner Seat.');
    }
    const targetRole = getEffectiveRoomRole(room, targetUid);
    if (getRoomRoleRank(actorRole) <= getRoomRoleRank(targetRole)) {
      throw new Error('You cannot move a room owner or another admin to listeners.');
    }
    const targetPart = room.participants.find((p) => p.uid === targetUid);
    clearUserFromSeats(room, targetUid);
    if (targetPart) {
      pushSystemMessage(room, `${targetPart.username} was moved to listeners.`);
    }
  } else if (params.action === 'MUTE_USER' || params.action === 'KICK_USER') {
    const targetUid = String(params.targetUid || '');
    if (targetUid === room.ownerUid) {
      throw new Error('The Room Owner cannot be muted or removed.');
    }
    const targetPart = room.participants.find((p) => p.uid === targetUid);
    if (!targetPart) throw new Error('Target user is not currently in this room.');
    const targetRole: RoomRole = getEffectiveRoomRole(room, targetUid);

    if (getRoomRoleRank(actorRole) <= getRoomRoleRank(targetRole)) {
      throw new Error('Insufficient room privilege to moderate this user.');
    }

    if (params.action === 'MUTE_USER') {
      targetPart.isMutedByAdmin = !targetPart.isMutedByAdmin;
      for (const s of room.seats) {
        if (s.occupantUid === targetUid && targetPart.isMutedByAdmin) {
          s.isMicMuted = true;
          s.isMicLive = false;
          s.isSpeaking = false;
        }
      }
    } else {
      const durationMins = Math.max(
        5,
        Math.min(60, Math.round(Number(params.durationMinutes) || ROOM_SEAT_CONFIG.tempKickDurationMinutes))
      );
      if (!room.tempBansByUid) room.tempBansByUid = {};
      room.tempBansByUid[targetUid] = {
        expiresAtMs: Date.now() + durationMins * 60_000,
        byUid: params.actorUid,
        byName: actorPart.username,
      };
      clearUserFromSeats(room, targetUid);
      room.participants = room.participants.filter((p) => p.uid !== targetUid);
      pushSystemMessage(
        room,
        `${targetPart.username} was removed from the room for ${durationMins} min.`
      );
      if (room.roomType === 'ADVANCED') {
        evaluateAdvancedLeadershipPresence(room);
      }
    }
  } else if (params.action === 'INVITE') {
    if (getRoomRoleRank(actorRole) < 3) {
      throw new Error('Only room leadership can invite listeners to speaker seats.');
    }
    if (room.roomType === 'ADVANCED' && room.micsUnavailable) {
      throw new Error(
        'This Voice Room is Closed. Seats are unavailable until an authorized room leader returns.'
      );
    }
    const targetUid = String(params.targetUid || '');
    if (!seat) throw new Error('Select a valid speaker seat.');
    if (seat.seatIndex === OWNER_SEAT_INDEX) {
      throw new Error('Seat 1 (Owner Seat) is permanently reserved for the Room Owner.');
    }
    if (seat.occupantUid) throw new Error('Select an empty seat.');
    room.seatInvitations.push({
      targetUid,
      seatIndex: seat.seatIndex,
      invitedBy: actorPart.username,
      createdAt: new Date().toISOString(),
    });
  } else if ((params.action as string) === 'SWAP' || (params.action as string) === 'TRANSFER') {
    throw new Error('Seat swapping and Owner Seat transfers are not permitted.');
  } else {
    throw new Error('Unsupported seat action.');
  }

  enforceFixedOwnerSeat(room, store.users);
  room.updatedAt = new Date().toISOString();
  persistStore();
  return sanitizeRoom(room);
}

/**
 * Authorized Room Settings mutation (e.g. Partner Seat ON / OFF).
 * Strictly enforces backend room management roles:
 * - Normal Room: OWNER only
 * - Advanced Room: OWNER, CO_OWNER, or ADMIN
 */
export function updateRoomSettings(params: {
  roomId: string;
  actorUid: string;
  partnerSeatEnabled?: boolean;
  extraSeatsEnabled?: boolean;
  roomMode?: RoomMode;
  allowEveryoneAddVideo?: boolean;
  tags?: string[];
  title?: string;
  announcement?: string;
  isPrivate?: boolean;
  password?: string;
  clearPassword?: boolean;
  textChatEnabled?: boolean;
  imageSharingEnabled?: boolean;
  giftAnimationsEnabled?: boolean;
  micOrderEnabled?: boolean;
}): { room: VoiceRoom; modeChanged: boolean; displacedUids: string[] } {
  const store = getStore();
  const room = store.rooms[params.roomId];
  if (!room) throw new Error('Room not found.');
  if (room.status === 'CLOSED') throw new Error('ROOM CLOSED');

  const actorRole: RoomRole = getEffectiveRoomRole(room, params.actorUid);
  const isOwner = room.ownerUid === params.actorUid;
  const canManage = getRoomRoleRank(actorRole) >= 3;
  const actorName =
    store.users[params.actorUid]?.username ||
    room.participants.find((p) => p.uid === params.actorUid)?.username ||
    room.ownerName ||
    'Host';

  let modeChanged = false;
  const displacedUids: string[] = [];
  const nowIso = new Date().toISOString();

  // Room Type conversion: Normal <-> Video (works for both Normal & Advanced rooms; Owner only)
  // Strictly an in-place update on the existing room record: never closes, recreates, or drops seats/members.
  if (typeof params.roomMode !== 'undefined') {
    if (room.ownerUid !== params.actorUid) {
      throw new Error('Only the Room Owner can switch between Normal room and Video room.');
    }
    if (params.roomMode !== 'VOICE' && params.roomMode !== 'VIDEO') {
      throw new Error('Invalid room type. Choose Normal room or Video room.');
    }
    // Ensure owner active presence is preserved in-place so a transient WS blip can never mark an Advanced room closed
    if (room.ownerTemporarilyOffline) {
      room.ownerTemporarilyOffline = false;
      if (room.seats[0] && room.seats[0].occupantUid === room.ownerUid) {
        room.seats[0].isOwnerAbsent = false;
      }
    }
    if (room.roomType === 'ADVANCED' && room.micsUnavailable) {
      const ownerPart = room.participants.find((p) => p.uid === room.ownerUid);
      if (ownerPart) {
        room.micsUnavailable = false;
        room.micsUnavailableReason = null;
      }
    }
    const prevMode: RoomMode = room.roomMode === 'VIDEO' ? 'VIDEO' : 'VOICE';
    if (prevMode !== params.roomMode) {
      room.roomMode = params.roomMode;
      modeChanged = true;
      if (params.roomMode === 'VIDEO') {
        room.youtubeState = createEmptyYouTubeState(params.actorUid, room.ownerName, nowIso);
        pushSystemMessage(room, 'Owner switched the room to Video room', 'SYSTEM');
      } else {
        room.youtubeState = null;
        pushSystemMessage(room, 'Owner switched the room to Normal room', 'SYSTEM');
      }
    }
  }

  if (typeof params.allowEveryoneAddVideo === 'boolean') {
    if (!canManage) {
      throw new Error(
        room.roomType === 'ADVANCED'
          ? 'Only the Room Owner, Co-Owner, or Admin can change video queue permissions.'
          : 'Only the Room Owner can change video queue permissions.'
      );
    }
    room.allowEveryoneAddVideo = params.allowEveryoneAddVideo;
  }

  if (Array.isArray(params.tags)) {
    if (!canManage) {
      throw new Error('Only room leadership can edit room tags.');
    }
    room.tags = sanitizeRoomTags(params.tags);
  }

  if (typeof params.title === 'string' && params.title.trim()) {
    if (!canManage) {
      throw new Error('Only room leadership can edit the room title.');
    }
    const cleanTitle = params.title.trim().slice(0, 80);
    if (cleanTitle.length >= 2) {
      room.title = cleanTitle;
    }
  }

  if (typeof params.announcement === 'string') {
    if (!canManage) {
      throw new Error('Only room leadership can update the room announcement.');
    }
    const cleanAnn = params.announcement.trim().slice(0, 260);
    if (cleanAnn) {
      room.announcement = cleanAnn;
      pushSystemMessage(room, cleanAnn, 'ANNOUNCEMENT');
    }
  }

  if (typeof params.isPrivate === 'boolean') {
    if (!isOwner) {
      throw new Error('Only the Room Owner can change room privacy.');
    }
    room.isPrivate = params.isPrivate;
  }

  if (params.clearPassword === true) {
    if (!isOwner) {
      throw new Error('Only the Room Owner can change or clear the room PIN.');
    }
    (room as VoiceRoom & { passwordHash?: string | null }).passwordHash = null;
    room.hasPassword = false;
  } else if (typeof params.password === 'string') {
    if (!isOwner) {
      throw new Error('Only the Room Owner can set or change the room PIN.');
    }
    const cleanPin = params.password.trim();
    if (!cleanPin) {
      (room as VoiceRoom & { passwordHash?: string | null }).passwordHash = null;
      room.hasPassword = false;
    } else {
      if (cleanPin.length < 4 || cleanPin.length > 24) {
        throw new Error('PIN / password must be between 4 and 24 characters.');
      }
      (room as VoiceRoom & { passwordHash?: string | null }).passwordHash = hashPassword(cleanPin);
      room.hasPassword = true;
    }
  }

  if (typeof params.textChatEnabled === 'boolean') {
    if (!canManage) {
      throw new Error('Only room leadership can toggle text chat.');
    }
    room.textChatEnabled = params.textChatEnabled;
  }

  if (typeof params.imageSharingEnabled === 'boolean') {
    if (!canManage) {
      throw new Error('Only room leadership can toggle image sharing.');
    }
    room.imageSharingEnabled = params.imageSharingEnabled;
  }

  if (typeof params.giftAnimationsEnabled === 'boolean') {
    if (!canManage) {
      throw new Error('Only room leadership can toggle gift animations.');
    }
    room.giftAnimationsEnabled = params.giftAnimationsEnabled;
  }

  if (typeof params.micOrderEnabled === 'boolean') {
    if (!canManage) {
      throw new Error('Only room leadership can toggle mic order.');
    }
    room.micOrderEnabled = params.micOrderEnabled;
  }

  if (typeof params.partnerSeatEnabled === 'boolean') {
    if (!canManage) {
      throw new Error(
        room.roomType === 'ADVANCED'
          ? 'Only the Room Owner, Co-Owner, or Admin can modify room settings.'
          : 'Only the Room Owner can modify room settings.'
      );
    }
    const prev = Boolean(room.partnerSeatEnabled);
    room.partnerSeatEnabled = params.partnerSeatEnabled;
    if (room.seats[1]) {
      room.seats[1].seatType = params.partnerSeatEnabled ? 'PARTNER' : 'SPEAKER';
    }
    if (prev !== params.partnerSeatEnabled) {
      pushSystemMessage(
        room,
        params.partnerSeatEnabled
          ? 'Partner Seat enabled. Seat 2 is now designated as the Partner Seat.'
          : 'Partner Seat disabled. Seat 2 returned to standard Speaker Seat layout.'
      );
    }
  }

  if (typeof params.extraSeatsEnabled === 'boolean') {
    if (!canManage) {
      throw new Error('Only the Room Owner or an Admin can turn extra seats on or off.');
    }
    const prevExtra = Boolean(room.extraSeatsEnabled);
    if (params.extraSeatsEnabled) {
      if ((room.roomLevel || 0) < ROOM_SEAT_CONFIG.extraSeatsUnlockLevel) {
        throw new Error(
          `Reach Room Lv.${ROOM_SEAT_CONFIG.extraSeatsUnlockLevel} to enable Extra seats.`
        );
      }
      room.extraSeatsEnabled = true;
      room.seatCapacity = 16;
      for (let i = 10; i < 16; i++) {
        if (!room.seats[i]) {
          room.seats[i] = {
            seatIndex: i,
            seatType: 'SPEAKER',
            occupantUid: null,
            occupantName: null,
            occupantAvatar: null,
            occupantVipLevel: 0,
            occupantFrameId: null,
            isLocked: false,
            isMicMuted: true,
            isMicLive: false,
            isSpeaking: false,
          };
        }
      }
      if (!prevExtra) {
        pushSystemMessage(room, `${actorName} turned the extra seats on`, 'SYSTEM');
      }
    } else {
      // Move anyone sitting on seats 11..16 to listeners first before removing the extra seats
      for (let i = 10; i < room.seats.length; i++) {
        const s = room.seats[i];
        if (s?.occupantUid) {
          displacedUids.push(s.occupantUid);
          clearUserFromSeats(room, s.occupantUid);
        }
      }
      room.seatInvitations = (room.seatInvitations || []).filter((inv) => inv.seatIndex < 10);
      room.extraSeatsEnabled = false;
      room.seatCapacity = 10;
      room.seats = room.seats.slice(0, 10);
      if (prevExtra) {
        pushSystemMessage(room, `${actorName} turned the extra seats off`, 'SYSTEM');
      }
    }
  }

  room.updatedAt = nowIso;
  persistStore();
  return { room: sanitizeRoom(room), modeChanged, displacedUids };
}

// ============================================================================
// SERVER-SIDE ADVANCED ROOM EXP ENGINE (ANTI-MANIPULATION + HOURLY BATCH)
// Rules:
// - Playing in voice room: 5 minutes = 5 EXP (VIP users receive double = 10 EXP)
// - Gifts: 10 coins = 1 EXP
// - Gifts in locked rooms earn 0 EXP
// - Hourly settlement cycle into room.roomXp
// - Maximum 55,000 room EXP daily
// - Task contribution displayed separately from awarded EXP
// - Level 1-10 computed strictly from admin-configured thresholds
// ============================================================================
export function recomputeAdvancedRoomLevel(room: VoiceRoom) {
  const store = getStore();
  const rawPts = Math.max(
    0,
    Math.floor(Number(room.roomLevelPoints ?? room.roomXp ?? 0) || 0)
  );
  room.roomLevelPoints = rawPts;
  room.roomXp = rawPts;
  const computedLevel = calculateRoomLevelFromPoints(rawPts, store.roomLevelConfig).level;
  room.roomLevel = Math.max(1, Number(room.roomLevel) || 1, computedLevel);
  const isCpRoom = Boolean(room.isWeddingRoom || room.marriageId || room.weddingId);
  room.roleLimits = getRoleLimitsForLevel(room.roomLevel, isCpRoom);
}

export function queueRoomTaskExp(params: {
  roomId: string;
  actorUid: string;
  source: 'VOICE_STAY' | 'GIFT';
  rawExp: number;
  idempotencyKey: string;
  voiceMinutesDelta?: number;
}): { queuedExp: number; skippedReason?: string } {
  const store = getStore();
  const room = store.rooms[params.roomId];
  if (!room || room.roomType !== 'ADVANCED') {
    return { queuedExp: 0, skippedReason: 'NOT_ADVANCED_ROOM' };
  }
  if (room.status !== 'OPEN') {
    return { queuedExp: 0, skippedReason: 'ROOM_CLOSED' };
  }
  if (store.awardedExpKeys[params.idempotencyKey]) {
    return { queuedExp: 0, skippedReason: 'DUPLICATE_EXP_KEY' };
  }

  rollDailyExpIfNeeded(room);
  const expState = room.expState!;

  // Gifts in locked rooms earn ZERO EXP
  if (params.source === 'GIFT' && isRoomLockedForExp(room)) {
    return { queuedExp: 0, skippedReason: 'LOCKED_ROOM_NO_EXP' };
  }

  const amount = Math.max(0, Math.floor(params.rawExp));
  if (amount <= 0) return { queuedExp: 0 };

  store.awardedExpKeys[params.idempotencyKey] = new Date().toISOString();
  // Trim oldest idempotency keys past 50,000 entries
  const keys = Object.keys(store.awardedExpKeys);
  if (keys.length > 50_000) {
    for (const k of keys.slice(0, 10_000)) {
      delete store.awardedExpKeys[k];
    }
  }

  // Record Task Contribution separately from Awarded EXP
  expState.dailyTaskContributionExp += amount;
  expState.pendingHourlyExp += amount;

  if (params.source === 'VOICE_STAY') {
    expState.todayVoiceStayMinutes += params.voiceMinutesDelta || 5;
    expState.todayVoiceStayExp += amount;
  } else if (params.source === 'GIFT') {
    expState.todayGiftExp += amount;
  }

  // Track individual member contribution for Member Panel -> Contribution tab
  room.contributions[params.actorUid] = (room.contributions[params.actorUid] || 0) + amount;
  const permMember = room.permanentMembers.find((m) => m.uid === params.actorUid);
  if (permMember) {
    permMember.contributionExp = (permMember.contributionExp || 0) + amount;
  }

  const nowIso = new Date().toISOString();
  store.roomExpHistory.unshift({
    id: `rexp_${crypto.randomBytes(6).toString('hex')}`,
    roomId: room.id,
    deltaExp: amount,
    source: params.source,
    createdAt: nowIso,
  });
  if (store.roomExpHistory.length > 5000) {
    store.roomExpHistory = store.roomExpHistory.slice(0, 5000);
  }

  room.updatedAt = nowIso;
  persistStore();
  return { queuedExp: amount };
}

/**
 * Settles pendingHourlyExp into permanent room.roomXp while strictly enforcing
 * the 55,000 daily room EXP cap. Runs automatically once per hour (or via Super Admin test trigger).
 */
export function settleHourlyRoomExp(roomId?: string): { settledRooms: string[]; totalAwarded: number } {
  const store = getStore();
  const now = new Date();
  const settledRooms: string[] = [];
  let totalAwarded = 0;

  const targets = roomId
    ? store.rooms[roomId]
      ? [store.rooms[roomId]]
      : []
    : Object.values(store.rooms);

  for (const room of targets) {
    if (room.roomType !== 'ADVANCED') continue;
    rollDailyExpIfNeeded(room, now);
    const expState = room.expState!;
    const remainingDailyAllowance = Math.max(0, expState.dailyCap - expState.dailyAwardedExp);
    const awardable = Math.min(expState.pendingHourlyExp, remainingDailyAllowance);

    if (awardable > 0) {
      const prevLevel = Math.max(1, room.roomLevel || 1);
      const nextPts = Math.max(0, Math.floor(room.roomLevelPoints ?? room.roomXp ?? 0)) + awardable;
      room.roomXp = nextPts;
      room.roomLevelPoints = nextPts;
      expState.dailyAwardedExp += awardable;
      recomputeAdvancedRoomLevel(room);
      if (room.roomLevel > prevLevel) {
        pushSystemMessage(
          room,
          `Room upgraded to Level ${room.roomLevel}! Leadership slots: ${room.roleLimits.maxAdmins} Admins, ${room.roleLimits.maxCoOwners} Co-Owners.`
        );
      }
      totalAwarded += awardable;
    }

    expState.pendingHourlyExp = 0;
    expState.lastExpSettledAt = now.toISOString();
    expState.nextExpSettlementAt = getNextHourlyBoundaryIso(now);
    room.updatedAt = now.toISOString();
    settledRooms.push(room.id);
  }

  if (settledRooms.length > 0) {
    persistStore();
  }
  return { settledRooms, totalAwarded };
}


// ============================================================================
// ROOM BACKGROUND SYSTEM (LEVEL 1-9 PRESETS + LEVEL 10 EXCLUSIVE CUSTOM)
// Does NOT touch EXP, ownership, seats, or VIP progression.
// ============================================================================
const VALID_BG_PRESETS: RoomBackgroundPreset[] = [
  'NEON_NIGHT_LOUNGE',
  'LUXURY_PENTHOUSE',
  'STARRY_SKY',
  'GARDEN',
  'COZY_CAFE',
  'ROYAL_PURPLE',
  'NEON_BLUE_GALAXY',
  'BLACK_GOLD_ROYAL',
];

function ensureRoomBackgroundObject(room: VoiceRoom): RoomBackgroundConfig {
  if (!room.background) {
    room.background = createDefaultRoomBackground();
  }
  return room.background;
}

export function canUserManageCustomRoomBackground(room: VoiceRoom, actorUid: string): boolean {
  if (room.roomType !== 'ADVANCED' || room.roomLevel < 10) return false;
  if (room.ownerUid === actorUid) return true;
  const bg = ensureRoomBackgroundObject(room);
  if (!bg.allowLeadershipManageCustom) return false;
  const role = getPermanentRoleInAdvancedRoom(room, actorUid);
  return role === 'CO_OWNER' || role === 'ADMIN';
}

export function assertCanManageCustomRoomBackground(roomId: string, actorUid: string): VoiceRoom {
  const store = getStore();
  const room = store.rooms[roomId];
  if (!room) throw new Error('Room not found.');
  if (room.status === 'CLOSED') throw new Error('ROOM CLOSED');

  if (room.roomType !== 'ADVANCED' || room.roomLevel < 10) {
    throw new Error(
      'Custom voice room backgrounds unlock exclusively at Advanced Room Level 10. All rooms can select from themed interiors.'
    );
  }

  if (!canUserManageCustomRoomBackground(room, actorUid)) {
    throw new Error(
      'Only the verified Level 10 Room Owner can upload or replace the custom background unless the owner explicitly authorizes Admins and Co-Owners.'
    );
  }
  return room;
}

export function selectRoomPresetBackground(params: {
  roomId: string;
  actorUid: string;
  preset: RoomBackgroundPreset;
}): VoiceRoom {
  if (!VALID_BG_PRESETS.includes(params.preset)) {
    throw new Error('Invalid room background theme.');
  }

  const store = getStore();
  const room = store.rooms[params.roomId];
  if (!room) throw new Error('Room not found.');
  if (room.status === 'CLOSED') throw new Error('ROOM CLOSED');

  const actorRole: RoomRole =
    room.roomType === 'ADVANCED'
      ? getPermanentRoleInAdvancedRoom(room, params.actorUid)
      : room.ownerUid === params.actorUid
        ? 'OWNER'
        : 'MEMBER';

  const canChangePreset =
    room.roomType === 'ADVANCED' ? getRoomRoleRank(actorRole) >= 3 : actorRole === 'OWNER';

  if (!canChangePreset) {
    throw new Error('Only room leadership can change the room background theme.');
  }

  const bg = ensureRoomBackgroundObject(room);
  if (bg.mode === 'CUSTOM' && !canUserManageCustomRoomBackground(room, params.actorUid)) {
    throw new Error(
      'Only the Level 10 Room Owner (or owner-authorized leadership) can replace an active Custom Background.'
    );
  }

  const now = new Date().toISOString();
  bg.mode = 'PRESET';
  bg.preset = params.preset;
  bg.previousPreset = params.preset;
  bg.shopWallpaperId = null;
  bg.shopWallpaperUrl = null;
  bg.shopWallpaperName = null;
  bg.shopWallpaperExpiresAt = null;
  bg.updatedByUid = params.actorUid;
  bg.updatedAt = now;

  const presetDef = ROOM_THEME_PRESETS.find((t) => t.id === params.preset);
  const presetLabel = presetDef?.name || params.preset;

  pushSystemMessage(room, `Room theme updated to ${presetLabel}.`);
  room.updatedAt = now;
  persistStore();
  return sanitizeRoom(room);
}

export function applyCustomRoomBackground(params: {
  roomId: string;
  actorUid: string;
  assetId: string;
  assetUrl: string;
  cropPositionX?: number;
  cropPositionY?: number;
  cropZoom?: number;
}): { room: VoiceRoom; previousAssetId: string | null } {
  const room = assertCanManageCustomRoomBackground(params.roomId, params.actorUid);
  const bg = ensureRoomBackgroundObject(room);
  const previousAssetId = bg.customAssetId;
  const now = new Date().toISOString();

  bg.mode = 'CUSTOM';
  bg.customAssetId = params.assetId;
  bg.customAssetUrl = params.assetUrl;
  bg.cropPositionX =
    typeof params.cropPositionX === 'number'
      ? Math.max(0, Math.min(100, Math.round(params.cropPositionX * 10) / 10))
      : 50;
  bg.cropPositionY =
    typeof params.cropPositionY === 'number'
      ? Math.max(0, Math.min(100, Math.round(params.cropPositionY * 10) / 10))
      : 50;
  bg.cropZoom =
    typeof params.cropZoom === 'number'
      ? Math.max(1, Math.min(2.5, Math.round(params.cropZoom * 100) / 100))
      : 1;
  bg.moderationStatus = 'APPROVED';
  bg.updatedByUid = params.actorUid;
  bg.updatedAt = now;

  pushSystemMessage(room, 'Exclusive Level 10 Custom Room Background applied.');
  room.updatedAt = now;
  persistStore();
  return { room: sanitizeRoom(room), previousAssetId };
}

export function updateCustomBackgroundFraming(params: {
  roomId: string;
  actorUid: string;
  cropPositionX: number;
  cropPositionY: number;
  cropZoom: number;
}): VoiceRoom {
  const room = assertCanManageCustomRoomBackground(params.roomId, params.actorUid);
  const bg = ensureRoomBackgroundObject(room);
  if (!bg.customAssetId || !bg.customAssetUrl) {
    throw new Error('Upload a custom background image before adjusting framing.');
  }
  const now = new Date().toISOString();
  bg.mode = 'CUSTOM';
  bg.cropPositionX = Math.max(0, Math.min(100, Math.round(params.cropPositionX * 10) / 10));
  bg.cropPositionY = Math.max(0, Math.min(100, Math.round(params.cropPositionY * 10) / 10));
  bg.cropZoom = Math.max(1, Math.min(2.5, Math.round(params.cropZoom * 100) / 100));
  bg.updatedByUid = params.actorUid;
  bg.updatedAt = now;

  room.updatedAt = now;
  persistStore();
  return sanitizeRoom(room);
}

export function setCustomBackgroundLeadershipAuth(params: {
  roomId: string;
  actorUid: string;
  allowLeadershipManageCustom: boolean;
}): VoiceRoom {
  const store = getStore();
  const room = store.rooms[params.roomId];
  if (!room) throw new Error('Room not found.');
  if (room.status === 'CLOSED') throw new Error('ROOM CLOSED');
  if (room.roomType !== 'ADVANCED' || room.roomLevel < 10) {
    throw new Error('Custom background delegation is only available for Advanced Room Level 10.');
  }
  if (room.ownerUid !== params.actorUid) {
    throw new Error('Only the verified Level 10 Room Owner can authorize Admins and Co-Owners to manage the custom background.');
  }

  const bg = ensureRoomBackgroundObject(room);
  bg.allowLeadershipManageCustom = Boolean(params.allowLeadershipManageCustom);
  const now = new Date().toISOString();
  bg.updatedByUid = params.actorUid;
  bg.updatedAt = now;

  pushSystemMessage(
    room,
    bg.allowLeadershipManageCustom
      ? 'Room Owner authorized Co-Owners and Admins to manage the Level 10 Custom Background.'
      : 'Room Owner restricted Level 10 Custom Background management to Owner-only.'
  );
  room.updatedAt = now;
  persistStore();
  return sanitizeRoom(room);
}

export function removeCustomRoomBackground(params: {
  roomId: string;
  actorUid: string;
  isPlatformModerator?: boolean;
  reason?: string;
}): { room: VoiceRoom; removedAssetId: string | null } {
  const store = getStore();
  const room = store.rooms[params.roomId];
  if (!room) throw new Error('Room not found.');

  if (!params.isPlatformModerator) {
    assertCanManageCustomRoomBackground(params.roomId, params.actorUid);
  }

  const bg = ensureRoomBackgroundObject(room);
  const removedAssetId = bg.customAssetId;
  const now = new Date().toISOString();

  bg.mode = 'PRESET';
  bg.customAssetId = null;
  bg.customAssetUrl = null;
  bg.cropPositionX = 50;
  bg.cropPositionY = 50;
  bg.cropZoom = 1;
  bg.moderationStatus = params.isPlatformModerator ? 'REMOVED' : 'APPROVED';
  bg.updatedByUid = params.actorUid;
  bg.updatedAt = now;

  pushSystemMessage(
    room,
    params.isPlatformModerator
      ? `Custom room background removed by RIVO Moderation${params.reason ? `: ${params.reason}` : '.'}`
      : 'Custom room background removed. Restored default room theme.'
  );
  room.updatedAt = now;
  persistStore();
  return { room: sanitizeRoom(room), removedAssetId };
}

// ============================================================================
// CUSTOM ROOM COVER IMAGE MANAGEMENT (Owner / Authorized Leadership)
// ============================================================================
export function assertCanManageRoomCover(roomId: string, actorUid: string): VoiceRoom {
  const store = getStore();
  const room = store.rooms[roomId];
  if (!room) throw new Error('Room not found.');
  if (room.status === 'CLOSED') throw new Error('ROOM CLOSED');

  if (room.ownerUid === actorUid) {
    return room;
  }
  if (room.roomType === 'ADVANCED') {
    const role = getPermanentRoleInAdvancedRoom(room, actorUid);
    const bg = ensureRoomBackgroundObject(room);
    if ((role === 'CO_OWNER' || role === 'ADMIN') && bg.allowLeadershipManageCustom) {
      return room;
    }
  }
  throw new Error('Only the verified Room Owner (or Owner-authorized room leaders) can update the room cover image.');
}

export function applyCustomRoomCover(params: {
  roomId: string;
  actorUid: string;
  assetId: string;
  assetUrl: string;
  cropPositionX?: number;
  cropPositionY?: number;
  cropZoom?: number;
}): { room: VoiceRoom; previousAssetId: string | null } {
  const room = assertCanManageRoomCover(params.roomId, params.actorUid);
  const previousAssetId = room.coverAssetId || null;
  const now = new Date().toISOString();

  room.coverAssetId = params.assetId;
  room.coverImage = params.assetUrl;
  room.coverCropX =
    typeof params.cropPositionX === 'number'
      ? Math.max(0, Math.min(100, Math.round(params.cropPositionX * 10) / 10))
      : 50;
  room.coverCropY =
    typeof params.cropPositionY === 'number'
      ? Math.max(0, Math.min(100, Math.round(params.cropPositionY * 10) / 10))
      : 50;
  room.coverCropZoom =
    typeof params.cropZoom === 'number'
      ? Math.max(1, Math.min(2.5, Math.round(params.cropZoom * 100) / 100))
      : 1;

  pushSystemMessage(room, 'Custom room cover image updated.');
  room.updatedAt = now;
  persistStore();
  return { room: sanitizeRoom(room), previousAssetId };
}

export function updateRoomCoverFraming(params: {
  roomId: string;
  actorUid: string;
  cropPositionX: number;
  cropPositionY: number;
  cropZoom: number;
}): VoiceRoom {
  const room = assertCanManageRoomCover(params.roomId, params.actorUid);
  const now = new Date().toISOString();
  room.coverCropX = Math.max(0, Math.min(100, Math.round(params.cropPositionX * 10) / 10));
  room.coverCropY = Math.max(0, Math.min(100, Math.round(params.cropPositionY * 10) / 10));
  room.coverCropZoom = Math.max(1, Math.min(2.5, Math.round(params.cropZoom * 100) / 100));
  room.updatedAt = now;
  persistStore();
  return sanitizeRoom(room);
}

export function removeCustomRoomCover(params: {
  roomId: string;
  actorUid: string;
  isPlatformModerator?: boolean;
}): { room: VoiceRoom; removedAssetId: string | null } {
  const store = getStore();
  const room = store.rooms[params.roomId];
  if (!room) throw new Error('Room not found.');
  if (!params.isPlatformModerator) {
    assertCanManageRoomCover(params.roomId, params.actorUid);
  }
  const removedAssetId = room.coverAssetId || null;
  room.coverAssetId = null;
  room.coverImage = DEFAULT_LOUNGE_COVER;
  room.coverCropX = 50;
  room.coverCropY = 50;
  room.coverCropZoom = 1;
  pushSystemMessage(room, 'Room cover image reset to default.');
  room.updatedAt = new Date().toISOString();
  persistStore();
  return { room: sanitizeRoom(room), removedAssetId };
}

// ============================================================================
// REAL SYNCHRONIZED YOUTUBE VIDEO ROOM ENGINE (SERVER-AUTHORITATIVE)
// Server stores { videoId, startedAtServerTime, queue }.
// Playback position = serverNow - startedAtServerTime.
// No pause, play, seek, or manual skip/forward controls exist.
// ============================================================================
const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

export interface YouTubeSearchResult {
  videoId: string;
  title: string;
  channelName: string;
  thumbnailUrl: string;
  durationSec?: number | null;
  durationLabel?: string;
}

const CURATED_YOUTUBE_CATALOG: (YouTubeSearchResult & { keywords: string })[] = [
  {
    videoId: 'jfKfPfyJRdk',
    title: 'lofi hip hop radio - beats to relax/study to',
    channelName: 'Lofi Girl',
    thumbnailUrl: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg',
    durationSec: null,
    durationLabel: 'LIVE',
    keywords: 'lofi study chill music beats relax late night',
  },
  {
    videoId: '4xDzrJKXOOY',
    title: 'synthwave radio - beats to chill/game to',
    channelName: 'Lofi Girl',
    thumbnailUrl: 'https://i.ytimg.com/vi/4xDzrJKXOOY/hqdefault.jpg',
    durationSec: null,
    durationLabel: 'LIVE',
    keywords: 'synthwave gaming music neon night chill',
  },
  {
    videoId: '5qap5aO4i9A',
    title: 'Chill Lofi Beats Mix — Midnight Lounge',
    channelName: 'Lofi Chill',
    thumbnailUrl: 'https://i.ytimg.com/vi/5qap5aO4i9A/hqdefault.jpg',
    durationSec: 3734,
    durationLabel: '1:02:14',
    keywords: 'chill lofi lounge music songs night',
  },
  {
    videoId: 'DWcJFNfaw9c',
    title: 'Ambient Sleep & Study Piano Radio',
    channelName: 'Ambient Soundscapes',
    thumbnailUrl: 'https://i.ytimg.com/vi/DWcJFNfaw9c/hqdefault.jpg',
    durationSec: null,
    durationLabel: 'LIVE',
    keywords: 'study spiritual sleep calm piano relax',
  },
  {
    videoId: 'aqz-KE-bpKQ',
    title: 'Big Buck Bunny 60fps 4K — Animated Short Film',
    channelName: 'Blender Studio',
    thumbnailUrl: 'https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg',
    durationSec: 634,
    durationLabel: '10:34',
    keywords: 'movies comedy animation short film watch together',
  },
  {
    videoId: 'LXb3EKWsInQ',
    title: 'COSTA RICA IN 4K 60fps HDR (Ultra HD)',
    channelName: 'Jacob + Katie Schwarz',
    thumbnailUrl: 'https://i.ytimg.com/vi/LXb3EKWsInQ/hqdefault.jpg',
    durationSec: 314,
    durationLabel: '5:14',
    keywords: 'nature chill garden 4k movies travel relax',
  },
  {
    videoId: 'dQw4w9WgXcQ',
    title: 'Rick Astley - Never Gonna Give You Up (Official Video)',
    channelName: 'Rick Astley',
    thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    durationSec: 213,
    durationLabel: '3:33',
    keywords: 'music songs pop party comedy classic',
  },
  {
    videoId: 'kJQP7kiw5Fk',
    title: 'Luis Fonsi - Despacito ft. Daddy Yankee',
    channelName: 'Luis Fonsi',
    thumbnailUrl: 'https://i.ytimg.com/vi/kJQP7kiw5Fk/hqdefault.jpg',
    durationSec: 282,
    durationLabel: '4:42',
    keywords: 'music songs latin dance party friends',
  },
];

function parseDurationLabelToSec(label?: string | null): number | null {
  if (!label) return null;
  const trimmed = String(label).trim().toUpperCase();
  if (!trimmed || trimmed === 'LIVE') return null;
  const parts = trimmed.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

function formatDurationLabel(sec?: number | null): string | null {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return null;
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function createEmptyYouTubeState(
  actorUid: string | null,
  actorName: string | null,
  nowIso = new Date().toISOString()
): RoomYouTubeState {
  return {
    videoId: null,
    title: null,
    thumbnailUrl: null,
    channelName: null,
    durationSec: null,
    durationLabel: null,
    startedAtServerTime: null,
    queue: [],
    updatedAt: nowIso,
    updatedByUid: actorUid,
    updatedByName: actorName,
  };
}

export function parseYouTubeVideoId(rawInput: string): string | null {
  const input = String(rawInput || '').trim();
  if (!input || input.length > 512) return null;

  if (YOUTUBE_VIDEO_ID_RE.test(input)) {
    return input;
  }

  let parsed: URL;
  try {
    parsed = new URL(
      input.startsWith('http://') || input.startsWith('https://') ? input : `https://${input}`
    );
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return null;
  }

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0] || '';
    return YOUTUBE_VIDEO_ID_RE.test(seg) ? seg : null;
  }

  const vParam = parsed.searchParams.get('v');
  if (vParam && YOUTUBE_VIDEO_ID_RE.test(vParam)) {
    return vParam;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(segments[0])) {
    const candidate = segments[1];
    return YOUTUBE_VIDEO_ID_RE.test(candidate) ? candidate : null;
  }

  return null;
}

export async function fetchYouTubeMetadata(videoId: string): Promise<{
  title: string;
  authorName: string | null;
  thumbnailUrl: string;
  durationSec: number | null;
  durationLabel: string | null;
}> {
  const curated = CURATED_YOUTUBE_CATALOG.find((c) => c.videoId === videoId);
  const standardThumb = `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`;
  const fallback = {
    title: curated?.title || `YouTube Video (${videoId})`,
    authorName: curated?.channelName || (null as string | null),
    thumbnailUrl: standardThumb,
    durationSec: curated?.durationSec ?? null,
    durationLabel: curated?.durationLabel ?? null,
  };
  if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) return fallback;
  if (curated) return fallback;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const res = await fetch(oembedUrl, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return fallback;
    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
    };
    const cleanTitle =
      typeof data.title === 'string' && data.title.trim()
        ? data.title.replace(/<[^>]*>/g, '').trim().slice(0, 140)
        : fallback.title;
    const cleanAuthor =
      typeof data.author_name === 'string' && data.author_name.trim()
        ? data.author_name.replace(/<[^>]*>/g, '').trim().slice(0, 80)
        : null;
    return {
      title: cleanTitle,
      authorName: cleanAuthor,
      thumbnailUrl: standardThumb,
      durationSec: null,
      durationLabel: null,
    };
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

export function canUserManageRoomYouTube(room: VoiceRoom, actorUid: string): boolean {
  if (!actorUid) return false;
  if (room.ownerUid === actorUid) return true;
  if (room.seats[0]?.occupantUid === actorUid) return true;
  const participant = room.participants.find((p) => p.uid === actorUid);
  if (
    participant &&
    (participant.role === 'OWNER' || participant.role === 'CO_OWNER' || participant.role === 'ADMIN')
  ) {
    return true;
  }
  if (room.roomType === 'ADVANCED') {
    const role = getPermanentRoleInAdvancedRoom(room, actorUid);
    return getRoomRoleRank(role) >= 3;
  }
  return false;
}

export function canUserAddRoomYouTubeVideo(room: VoiceRoom, actorUid: string): boolean {
  if (canUserManageRoomYouTube(room, actorUid)) return true;
  if (room.allowEveryoneAddVideo) {
    return room.participants.some((p) => p.uid === actorUid);
  }
  return false;
}

export function addRoomYouTubeVideo(params: {
  roomId: string;
  actorUid: string;
  actorName: string;
  videoId: string;
  title: string;
  thumbnailUrl: string;
  channelName?: string | null;
  durationSec?: number | null;
  durationLabel?: string | null;
}): { room: VoiceRoom; youtubeState: RoomYouTubeState; startedImmediately: boolean } {
  const store = getStore();
  const room = store.rooms[params.roomId];
  if (!room) throw new Error('Room not found.');
  if (room.status === 'CLOSED') throw new Error('ROOM CLOSED');
  if (room.roomMode !== 'VIDEO') {
    throw new Error('Could not add the video: Switch the room to Video room first.');
  }
  if (!canUserAddRoomYouTubeVideo(room, params.actorUid)) {
    throw new Error('Could not add the video: Only the room host and admins can add videos right now.');
  }
  if (!YOUTUBE_VIDEO_ID_RE.test(params.videoId)) {
    throw new Error('Could not add the video: Invalid YouTube video link or 11-character video ID.');
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cleanTitle = String(params.title || `YouTube Video (${params.videoId})`)
    .replace(/<[^>]*>/g, '')
    .trim()
    .slice(0, 140);
  const cleanChannel = params.channelName
    ? String(params.channelName).replace(/<[^>]*>/g, '').trim().slice(0, 80)
    : null;
  const resolvedDurationSec =
    typeof params.durationSec === 'number' && Number.isFinite(params.durationSec) && params.durationSec > 0
      ? Math.floor(params.durationSec)
      : parseDurationLabelToSec(params.durationLabel);
  const resolvedDurationLabel =
    params.durationLabel || formatDurationLabel(resolvedDurationSec) || null;
  const safeThumb = `https://img.youtube.com/vi/${params.videoId}/mqdefault.jpg`;

  const existing = room.youtubeState || createEmptyYouTubeState(params.actorUid, params.actorName, nowIso);
  const currentQueue: RoomYouTubeQueueItem[] = Array.isArray(existing.queue)
    ? existing.queue.slice(0, 25)
    : [];

  let startedImmediately = false;

  if (!existing.videoId) {
    startedImmediately = true;
    room.youtubeState = {
      videoId: params.videoId,
      title: cleanTitle,
      thumbnailUrl: safeThumb,
      channelName: cleanChannel,
      durationSec: resolvedDurationSec,
      durationLabel: resolvedDurationLabel,
      startedAtServerTime: nowMs,
      queue: currentQueue,
      updatedAt: nowIso,
      updatedByUid: params.actorUid,
      updatedByName: params.actorName,
    };
    pushSystemMessage(room, `${params.actorName} started video: "${cleanTitle}"`, 'SYSTEM');
  } else {
    if (currentQueue.length >= 25) {
      throw new Error('Video queue is full (maximum 25 videos).');
    }
    const queueItem: RoomYouTubeQueueItem = {
      id: `ytq_${crypto.randomBytes(5).toString('hex')}`,
      videoId: params.videoId,
      title: cleanTitle,
      thumbnailUrl: safeThumb,
      channelName: cleanChannel,
      durationSec: resolvedDurationSec,
      durationLabel: resolvedDurationLabel,
      addedByUid: params.actorUid,
      addedByName: params.actorName,
      addedAt: nowIso,
    };
    currentQueue.push(queueItem);
    room.youtubeState = {
      ...existing,
      queue: currentQueue,
      updatedAt: nowIso,
      updatedByUid: params.actorUid,
      updatedByName: params.actorName,
    };
    pushSystemMessage(room, `${params.actorName} added "${cleanTitle}" to the queue.`, 'SYSTEM');
  }

  room.updatedAt = nowIso;
  persistStore();
  return { room: sanitizeRoom(room), youtubeState: room.youtubeState!, startedImmediately };
}

export function advanceRoomYouTubeVideo(params: {
  roomId: string;
  expectedVideoId?: string;
  reason?: 'ENDED' | 'UNPLAYABLE';
}): {
  room: VoiceRoom;
  youtubeState: RoomYouTubeState;
  advanced: boolean;
  skippedTitle: string | null;
} {
  const store = getStore();
  const room = store.rooms[params.roomId];
  if (!room) throw new Error('Room not found.');
  if (room.roomMode !== 'VIDEO') {
    throw new Error('Room is not in Video mode.');
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const state = room.youtubeState || createEmptyYouTubeState(null, null, nowIso);

  // Deduplicate simultaneous client end/error reports
  if (!state.videoId) {
    return { room: sanitizeRoom(room), youtubeState: state, advanced: false, skippedTitle: null };
  }
  if (params.expectedVideoId && state.videoId !== params.expectedVideoId) {
    return { room: sanitizeRoom(room), youtubeState: state, advanced: false, skippedTitle: null };
  }

  const skippedTitle = state.title || `YouTube Video (${state.videoId})`;
  const queue = Array.isArray(state.queue) ? [...state.queue] : [];
  const nextItem = queue.shift();

  if (params.reason === 'UNPLAYABLE') {
    pushSystemMessage(room, `Skipped unavailable video: "${skippedTitle}"`, 'SYSTEM');
  }

  if (nextItem) {
    room.youtubeState = {
      videoId: nextItem.videoId,
      title: nextItem.title,
      thumbnailUrl: nextItem.thumbnailUrl,
      channelName: nextItem.channelName || null,
      durationSec: nextItem.durationSec ?? null,
      durationLabel: nextItem.durationLabel ?? null,
      startedAtServerTime: nowMs,
      queue,
      updatedAt: nowIso,
      updatedByUid: nextItem.addedByUid,
      updatedByName: nextItem.addedByName,
    };
    pushSystemMessage(room, `Up next: "${nextItem.title}"`, 'SYSTEM');
  } else {
    room.youtubeState = createEmptyYouTubeState(null, null, nowIso);
  }

  room.updatedAt = nowIso;
  persistStore();
  return {
    room: sanitizeRoom(room),
    youtubeState: room.youtubeState,
    advanced: true,
    skippedTitle,
  };
}

export function removeRoomYouTubeQueueItem(params: {
  roomId: string;
  actorUid: string;
  itemId: string;
}): { room: VoiceRoom; youtubeState: RoomYouTubeState } {
  const store = getStore();
  const room = store.rooms[params.roomId];
  if (!room) throw new Error('Room not found.');
  if (room.status === 'CLOSED') throw new Error('ROOM CLOSED');
  if (room.roomMode !== 'VIDEO') throw new Error('Room is not in Video mode.');
  if (!canUserManageRoomYouTube(room, params.actorUid)) {
    throw new Error('Only the room host and admins can remove queued videos.');
  }

  const nowIso = new Date().toISOString();
  const state = room.youtubeState || createEmptyYouTubeState(params.actorUid, null, nowIso);
  room.youtubeState = {
    ...state,
    queue: (state.queue || []).filter((q) => q.id !== params.itemId),
    updatedAt: nowIso,
    updatedByUid: params.actorUid,
  };
  room.updatedAt = nowIso;
  persistStore();
  return { room: sanitizeRoom(room), youtubeState: room.youtubeState };
}

export function settleEndedYouTubeVideos(nowMs: number = Date.now()): {
  roomId: string;
  room: VoiceRoom;
  youtubeState: RoomYouTubeState;
}[] {
  const store = getStore();
  const advancedRooms: { roomId: string; room: VoiceRoom; youtubeState: RoomYouTubeState }[] = [];

  for (const room of Object.values(store.rooms)) {
    if (room.status !== 'OPEN' || room.roomMode !== 'VIDEO') continue;
    const yt = room.youtubeState;
    if (!yt || !yt.videoId || !yt.startedAtServerTime) continue;
    if (typeof yt.durationSec === 'number' && yt.durationSec > 0) {
      const endMs = yt.startedAtServerTime + (yt.durationSec + 2) * 1000;
      if (nowMs >= endMs) {
        const res = advanceRoomYouTubeVideo({
          roomId: room.id,
          expectedVideoId: yt.videoId,
          reason: 'ENDED',
        });
        if (res.advanced) {
          advancedRooms.push({
            roomId: room.id,
            room: res.room,
            youtubeState: res.youtubeState,
          });
        }
      }
    }
  }

  return advancedRooms;
}

export interface YouTubeSearchResponse {
  searchAvailable: boolean;
  reason?: string;
  results: YouTubeSearchResult[];
}

export function isYouTubeSearchConfigured(): boolean {
  return Boolean(process.env.YOUTUBE_API_KEY && process.env.YOUTUBE_API_KEY.trim().length > 10);
}

/**
 * Server-only YouTube Data API v3 search.
 * Never scrapes YouTube HTML. When YOUTUBE_API_KEY is missing or YouTube returns 403/quota,
 * returns { searchAvailable: false, reason, results: [] } so the client hides search and
 * directs the user to paste a YouTube link (which works without any API key).
 */
export async function searchYouTubeVideos(
  rawQuery: string,
  options?: { statusOnly?: boolean }
): Promise<YouTubeSearchResponse> {
  const apiKey = (process.env.YOUTUBE_API_KEY || '').trim();
  const q = String(rawQuery || '').trim().slice(0, 100);

  if (options?.statusOnly) {
    if (!apiKey) {
      return {
        searchAvailable: false,
        reason: 'YouTube search is not configured',
        results: [],
      };
    }
    return { searchAvailable: true, results: [] };
  }

  // Direct YouTube URL / 11-char ID always works via server-side oEmbed without any API key
  const directId = parseYouTubeVideoId(q);
  if (directId) {
    const meta = await fetchYouTubeMetadata(directId);
    return {
      searchAvailable: Boolean(apiKey),
      reason: apiKey ? undefined : 'YouTube search is not configured',
      results: [
        {
          videoId: directId,
          title: meta.title,
          channelName: meta.authorName || 'YouTube',
          thumbnailUrl: `https://img.youtube.com/vi/${directId}/mqdefault.jpg`,
          durationSec: meta.durationSec,
          durationLabel: meta.durationLabel || undefined,
        },
      ],
    };
  }

  if (!apiKey) {
    return {
      searchAvailable: false,
      reason: 'YouTube search is not configured',
      results: [],
    };
  }

  if (!q) {
    return {
      searchAvailable: true,
      results: [],
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=8&q=${encodeURIComponent(
      q
    )}&key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      if (res.status === 403 || res.status === 429 || res.status === 400) {
        return {
          searchAvailable: false,
          reason: 'YouTube search is not configured or quota exceeded',
          results: [],
        };
      }
      return {
        searchAvailable: false,
        reason: `YouTube search unavailable (HTTP ${res.status})`,
        results: [],
      };
    }

    const data = (await res.json()) as {
      items?: Array<{
        id?: { videoId?: string };
        snippet?: { title?: string; channelTitle?: string };
      }>;
    };

    const results: YouTubeSearchResult[] = [];
    for (const item of data.items || []) {
      const vid = item?.id?.videoId || '';
      if (!YOUTUBE_VIDEO_ID_RE.test(vid)) continue;
      const rawTitle = String(item?.snippet?.title || `YouTube Video (${vid})`)
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');
      results.push({
        videoId: vid,
        title: rawTitle.slice(0, 120),
        channelName: String(item?.snippet?.channelTitle || 'YouTube').slice(0, 60),
        thumbnailUrl: `https://img.youtube.com/vi/${vid}/mqdefault.jpg`,
      });
    }

    return { searchAvailable: true, results };
  } catch {
    return {
      searchAvailable: false,
      reason: 'YouTube search is currently unavailable',
      results: [],
    };
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// RELATIONSHIP TAG REQUEST ENGINE (VIA GIFT PANEL "TAGS" TAB)
// Sender sends a Tag Gift (Buddy, Master, Healer, Friend, Bro, Bestie, Sis, Confident)
// -> Receiver receives request with Accept / Reject
// -> On Accept, tag is added/upgraded on BOTH profiles!
// ============================================================================
export function createRelationshipTagRequest(params: {
  sender: RivoUserRecord;
  receiver: RivoUserRecord;
  giftId: string;
  giftName: string;
  giftImageUrl: string;
  tagId: string;
  coinsSpent: number;
  roomId?: string | null;
}): RelationshipTagRequestRecord {
  const store = getStore();
  const tagDef = RELATIONSHIP_TAG_DEFS.find((t) => t.id === params.tagId);
  if (!tagDef) {
    throw new Error('Invalid relationship tag gift.');
  }
  const nowIso = new Date().toISOString();
  const record: RelationshipTagRequestRecord = {
    id: `tagreq_${crypto.randomBytes(6).toString('hex')}`,
    senderUid: params.sender.uid,
    senderName: params.sender.username,
    senderAvatar: params.sender.avatarUrl || '',
    receiverUid: params.receiver.uid,
    receiverName: params.receiver.username,
    receiverAvatar: params.receiver.avatarUrl || '',
    tagId: tagDef.id,
    tagLabel: tagDef.label,
    giftId: params.giftId,
    giftName: params.giftName,
    giftImageUrl: params.giftImageUrl,
    giftCoins: Math.max(0, Math.floor(params.coinsSpent || 0)),
    coinsSpent: Math.max(0, Math.floor(params.coinsSpent || 0)),
    roomId: params.roomId || null,
    status: 'PENDING',
    createdAt: nowIso,
    respondedAt: null,
  };
  if (!Array.isArray(store.relationshipTagRequests)) {
    store.relationshipTagRequests = [];
  }
  store.relationshipTagRequests.unshift(record);
  if (store.relationshipTagRequests.length > 500) {
    store.relationshipTagRequests = store.relationshipTagRequests.slice(0, 500);
  }
  persistStore();
  return record;
}

export function listRelationshipTagRequestsForUser(uid: string): {
  incoming: RelationshipTagRequestRecord[];
  outgoing: RelationshipTagRequestRecord[];
} {
  const store = getStore();
  const list = Array.isArray(store.relationshipTagRequests) ? store.relationshipTagRequests : [];
  return {
    incoming: list.filter((r) => r.receiverUid === uid && r.status === 'PENDING').slice(0, 30),
    outgoing: list.filter((r) => r.senderUid === uid).slice(0, 30),
  };
}

function upsertUserRelationshipTag(
  user: RivoUserRecord,
  partner: RivoUserRecord,
  tagId: string,
  tagLabel: string,
  coinsDelta: number,
  roomId: string | null,
  roomTitle: string,
  nowIso: string
) {
  if (!Array.isArray(user.savedRelationshipTags)) {
    user.savedRelationshipTags = [];
  }
  const existingIdx = user.savedRelationshipTags.findIndex(
    (t) => t.partnerUid === partner.uid && t.tagId === tagId
  );
  if (existingIdx >= 0) {
    const prev = user.savedRelationshipTags[existingIdx];
    const nextCoins = Math.max(prev.giftCoinsTotal ?? prev.winningBid ?? 0, 0) + coinsDelta;
    const prevPoints = getBffTagEffectiveBondPoints(prev);
    const nextPoints = Math.max(
      prevPoints,
      Math.floor(nextCoins / BFF_COINS_PER_BOND_POINT) + Math.max(0, Number(prev.guardBondPoints || 0))
    );
    user.savedRelationshipTags[existingIdx] = {
      ...prev,
      tagLabel,
      partnerName: partner.username,
      partnerAvatar: partner.avatarUrl || '',
      winningBid: nextCoins,
      giftCoinsTotal: nextCoins,
      bondPoints: nextPoints,
      giftBondPoints: Math.floor(nextCoins / BFF_COINS_PER_BOND_POINT),
      giftCoinRemainder: nextCoins % BFF_COINS_PER_BOND_POINT,
      tagLevel: computeBffBondLevel(nextPoints).level,
      updatedAt: nowIso,
    };
  } else {
    const initPoints = Math.floor(Math.max(0, coinsDelta) / BFF_COINS_PER_BOND_POINT);
    const entry: UserSavedRelationshipTag = {
      id: `rtag_${crypto.randomBytes(6).toString('hex')}`,
      tagId,
      tagLabel,
      customText: null,
      partnerUid: partner.uid,
      partnerName: partner.username,
      partnerAvatar: partner.avatarUrl || '',
      roomId: roomId || '',
      roomTitle,
      winningBid: coinsDelta,
      giftCoinsTotal: coinsDelta,
      bondPoints: initPoints,
      giftBondPoints: initPoints,
      guardBondPoints: 0,
      giftCoinRemainder: Math.max(0, coinsDelta) % BFF_COINS_PER_BOND_POINT,
      tagLevel: computeBffBondLevel(initPoints).level,
      wonAt: nowIso,
      updatedAt: nowIso,
    };
    user.savedRelationshipTags.unshift(entry);
  }
  user.updatedAt = nowIso;
}

export function respondRelationshipTagRequest(params: {
  requestId: string;
  actorUid: string;
  decision: 'ACCEPT' | 'REJECT';
}): {
  request: RelationshipTagRequestRecord;
  sender: RivoUserRecord | null;
  receiver: RivoUserRecord | null;
} {
  const store = getStore();
  const list = Array.isArray(store.relationshipTagRequests) ? store.relationshipTagRequests : [];
  const req = list.find((r) => r.id === params.requestId);
  if (!req) throw new Error('Relationship tag request not found.');
  if (req.receiverUid !== params.actorUid) {
    throw new Error('Only the recipient of this tag request can accept or reject it.');
  }
  if (req.status !== 'PENDING') {
    throw new Error(`This relationship tag request was already ${req.status.toLowerCase()}.`);
  }

  const nowIso = new Date().toISOString();
  req.status = params.decision === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED';
  req.respondedAt = nowIso;

  const sender = store.users[req.senderUid] || null;
  const receiver = store.users[req.receiverUid] || null;
  const room = req.roomId ? store.rooms[req.roomId] : null;
  const roomTitle = room?.title || 'RIVO';

  if (params.decision === 'ACCEPT' && sender && receiver) {
    // Enforce one BFF relationship per partner (same pair cannot hold two different BFF bonds)
    const senderExistingWithReceiver = (sender.savedRelationshipTags || []).find(
      (t) => t.partnerUid === receiver.uid && normalizeCanonicalBffTagId(t.tagId) !== normalizeCanonicalBffTagId(req.tagId)
    );
    const receiverExistingWithSender = (receiver.savedRelationshipTags || []).find(
      (t) => t.partnerUid === sender.uid && normalizeCanonicalBffTagId(t.tagId) !== normalizeCanonicalBffTagId(req.tagId)
    );
    if (senderExistingWithReceiver || receiverExistingWithSender) {
      throw new Error('You already hold a BFF relationship with this partner.');
    }
    const coinsDelta = req.coinsSpent ?? 0;
    const roomId = req.roomId ?? null;
    upsertUserRelationshipTag(
      sender,
      receiver,
      req.tagId,
      req.tagLabel,
      coinsDelta,
      roomId,
      roomTitle,
      nowIso
    );
    upsertUserRelationshipTag(
      receiver,
      sender,
      req.tagId,
      req.tagLabel,
      coinsDelta,
      roomId,
      roomTitle,
      nowIso
    );
    ensureBffBondOnTagAccepted({
      store,
      uid1: sender.uid,
      uid2: receiver.uid,
      tagId: req.tagId,
      tagLabel: req.tagLabel,
      coinsDelta: 0,
      nowIso,
    });
    sendOfficialMessage({
      userId: sender.uid,
      title: 'BFF Invitation Accepted',
      body: `${receiver.username} accepted your ${req.tagLabel} BFF bond! You are now connected at Lv1.`,
      category: 'SYSTEM',
      referenceId: req.id,
    });
    if (room) {
      pushSystemMessage(
        room,
        `${receiver.username} accepted ${sender.username}'s "${req.tagLabel}" relationship tag!`,
        'SYSTEM'
      );
    }
  }

  persistStore();
  return { request: req, sender, receiver };
}

// ============================================================================
// BFF SLOTS (3 FREE, UP TO 7 VIA PERMANENT COINS OR VIP LEVEL UNLOCK) & INVITES
// ============================================================================
function normalizeCanonicalBffTagId(raw?: string | null): CanonicalTagId | null {
  const key = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^rel_/, '')
    .replace(/^tag_/, '');
  const mapped = key === 'siblings' ? 'sis' : key === 'confidant' ? 'confident' : key;
  return (CANONICAL_TAG_IDS as readonly string[]).includes(mapped)
    ? (mapped as CanonicalTagId)
    : null;
}

export function countUserUniqueBffBonds(uid: string): number {
  const store = getStore();
  const target = store.users[uid];
  if (!target) return 0;
  // One BFF relationship per partner (CP is separate and never counts against BFF slots)
  const partnerSet = new Set<string>();
  for (const tag of target.savedRelationshipTags || []) {
    if (!tag.partnerUid || tag.partnerUid === uid) continue;
    partnerSet.add(tag.partnerUid);
  }
  for (const other of Object.values(store.users)) {
    if (!isRealHumanUserRecord(other) || other.uid === uid || !Array.isArray(other.savedRelationshipTags)) continue;
    for (const tag of other.savedRelationshipTags) {
      if (tag.partnerUid === uid) {
        partnerSet.add(other.uid);
      }
    }
  }
  return partnerSet.size;
}

export function getUserBffSlotState(user: RivoUserRecord) {
  const effectiveVipLevel = getEffectiveVipLevel(user);
  const vipActive = user.vipSubscriptionStatus === 'ACTIVE' && effectiveVipLevel > 0;
  const totalOwnedTags = countUserUniqueBffBonds(user.uid);
  const extendedDisplayUnlocked = Boolean(user.bffExtendedDisplayUnlocked);
  const displaySummary = getBffDisplaySlotSummary(totalOwnedTags, extendedDisplayUnlocked);
  const wallet = getWallet(user.uid);
  const unlockedSlots = extendedDisplayUnlocked
    ? Math.max(BFF_FREE_DISPLAY_SLOTS, totalOwnedTags)
    : BFF_FREE_DISPLAY_SLOTS;
  const freeSlots = extendedDisplayUnlocked
    ? Number.MAX_SAFE_INTEGER
    : Math.max(0, BFF_FREE_DISPLAY_SLOTS - totalOwnedTags);
  return {
    slotUnlockEnabled: SLOT_UNLOCK_ENABLED,
    freeBaseSlots: BFF_FREE_DISPLAY_SLOTS,
    freeDisplaySlots: BFF_FREE_DISPLAY_SLOTS,
    totalOwnedTags,
    visibleTagsCount: displaySummary.visibleTagsCount,
    hiddenTagsCount: displaySummary.hiddenTagsCount,
    extendedDisplayUnlocked,
    unlockCostCoins: BFF_EXTENDED_DISPLAY_COST,
    forceBreakCostCoins: BFF_FORCE_BREAK_COST,
    purchasedSlots: extendedDisplayUnlocked ? 1 : 0,
    vipBonusSlots: 0,
    unlockedSlots,
    usedSlots: totalOwnedTags,
    freeSlots,
    maxSlots: BFF_MAX_SLOTS,
    nextSlotRule: getNextBffPaidSlotRule(unlockedSlots),
    nextVipBonusRule: getNextVipBonusBffRule(vipActive, effectiveVipLevel),
    paidSlotPrices: [] as typeof BFF_PAID_SLOT_PRICES,
    vipBonusRules: [] as typeof BFF_VIP_BONUS_RULES,
    effectiveVipLevel,
    vipActive,
    walletBalance: wallet.balance,
  };
}

export function unlockNextBffSlot(params: {
  user: RivoUserRecord;
  method: 'COINS' | 'VIP';
  idempotencyKey: string;
}) {
  const store = getStore();
  const { user, idempotencyKey } = params;
  const nowIso = new Date().toISOString();
  const lockKey = `bff_extended_display:${user.uid}:${idempotencyKey}`;

  if (store.usedIdempotencyKeys[lockKey]) {
    return {
      duplicate: true,
      alreadyUnlocked: Boolean(user.bffExtendedDisplayUnlocked),
      unlockedSlot: getUserBffSlotState(user).unlockedSlots,
      method: 'COINS' as const,
      coinsSpent: 0,
      state: getUserBffSlotState(user),
      officialMessage: null,
    };
  }

  if (user.bffExtendedDisplayUnlocked) {
    throw new Error('Extended BFF display is already unlocked for your profile.');
  }

  const wallet = getWallet(user.uid);
  if (wallet.balance < BFF_EXTENDED_DISPLAY_COST) {
    throw new Error(
      `Insufficient RIVO Coins. Extended BFF Display costs ${BFF_EXTENDED_DISPLAY_COST.toLocaleString()} coins (you have ${wallet.balance.toLocaleString()}).`
    );
  }

  const balanceBefore = wallet.balance;
  wallet.balance -= BFF_EXTENDED_DISPLAY_COST;
  wallet.totalSpent = (wallet.totalSpent || 0) + BFF_EXTENDED_DISPLAY_COST;
  wallet.updatedAt = nowIso;

  user.bffExtendedDisplayUnlocked = true;
  user.updatedAt = nowIso;

  const txId = `tx_bffext_${crypto.randomBytes(6).toString('hex')}`;
  store.walletTransactions.unshift({
    id: txId,
    uid: user.uid,
    type: 'BFF_SLOT_UNLOCK',
    amount: -BFF_EXTENDED_DISPLAY_COST,
    balanceBefore,
    balanceAfter: wallet.balance,
    idempotencyKey: lockKey,
    referenceId: 'bff_extended_display',
    description: 'Unlocked Extended BFF Profile Display (50+ tags)',
    createdAt: nowIso,
  });
  appendCoinLedger({
    userId: user.uid,
    amount: -BFF_EXTENDED_DISPLAY_COST,
    balanceAfter: wallet.balance,
    type: 'SHOP_PURCHASE',
    source: 'bff_extended_display',
    reference: txId,
    description: 'Extended BFF Profile Display Unlock (all tags beyond 50)',
    time: nowIso,
  });
  store.usedIdempotencyKeys[lockKey] = { resultId: txId, createdAt: nowIso };

  const officialMessage = sendOfficialMessage({
    userId: user.uid,
    title: 'Extended BFF Display Unlocked',
    body: `You unlocked Extended BFF Display for ${BFF_EXTENDED_DISPLAY_COST.toLocaleString()} RIVO Coins! All your collected BFF tags beyond the 50 free slots now show on your profile.`,
    category: 'SYSTEM',
    referenceId: txId,
  });

  persistStore();
  return {
    duplicate: false,
    alreadyUnlocked: false,
    unlockedSlot: getUserBffSlotState(user).unlockedSlots,
    method: 'COINS' as const,
    coinsSpent: BFF_EXTENDED_DISPLAY_COST,
    state: getUserBffSlotState(user),
    officialMessage,
  };
}

export function sendFreeBffInvitation(params: {
  senderUid: string;
  receiverUid: string;
  tagId: string;
}) {
  const store = getStore();
  const sender = store.users[params.senderUid];
  const receiver = store.users[params.receiverUid];
  if (!sender || !receiver) {
    throw new Error('User account not found.');
  }
  if (sender.uid === receiver.uid) {
    throw new Error('You cannot invite yourself to be a BFF.');
  }
  const canonicalTag = normalizeCanonicalBffTagId(params.tagId);
  if (!canonicalTag) {
    throw new Error('Invalid BFF relationship tag selected.');
  }
  if (
    (store.blockedUsers?.[sender.uid] || []).includes(receiver.uid) ||
    (store.blockedUsers?.[receiver.uid] || []).includes(sender.uid)
  ) {
    throw new Error('Unable to send a BFF invitation to this user.');
  }

  // Check if the pair already shares an active BFF relationship
  const alreadyRelated =
    (sender.savedRelationshipTags || []).some((t) => t.partnerUid === receiver.uid) ||
    (receiver.savedRelationshipTags || []).some((t) => t.partnerUid === sender.uid);
  if (alreadyRelated) {
    throw new Error(`You already share a BFF relationship with ${receiver.username}.`);
  }

  if (!Array.isArray(store.relationshipTagRequests)) {
    store.relationshipTagRequests = [];
  }
  const duplicatePending = store.relationshipTagRequests.find(
    (r) =>
      r.status === 'PENDING' &&
      ((r.senderUid === sender.uid && r.receiverUid === receiver.uid) ||
        (r.senderUid === receiver.uid && r.receiverUid === sender.uid))
  );
  if (duplicatePending) {
    throw new Error(`There is already a pending BFF invitation between you and ${receiver.username}.`);
  }

  const palette = getBffTagPalette(canonicalTag);
  const nowIso = new Date().toISOString();
  const request: RelationshipTagRequestRecord = {
    id: `bffinv_${crypto.randomBytes(6).toString('hex')}`,
    senderUid: sender.uid,
    senderName: sender.username,
    senderAvatar: sender.avatarUrl || '',
    receiverUid: receiver.uid,
    receiverName: receiver.username,
    receiverAvatar: receiver.avatarUrl || '',
    tagId: canonicalTag,
    tagLabel: palette.label,
    giftId: 'bff_invite',
    giftName: `${palette.label} BFF Invitation`,
    giftImageUrl: '',
    giftCoins: 0,
    coinsSpent: 0,
    roomId: null,
    roomTitle: 'Profile BFF',
    status: 'PENDING',
    createdAt: nowIso,
    respondedAt: null,
  };

  store.relationshipTagRequests.unshift(request);
  if (store.relationshipTagRequests.length > 500) {
    store.relationshipTagRequests = store.relationshipTagRequests.slice(0, 500);
  }

  const officialMessage = sendOfficialMessage({
    userId: receiver.uid,
    title: 'New BFF Invitation',
    body: `${sender.username} invited you to become their ${palette.label} (Lv1). Open My BFF > Requests to accept or reject.`,
    category: 'SYSTEM',
    referenceId: request.id,
  });

  persistStore();
  return { request, officialMessage };
}

// ============================================================================
// BFF TAG BREAK SYSTEM
// - Method 1: Free Break (with partner approval; tag stays active until approved)
// - Method 2: Force Break (500 coins; instant removal from both profiles)
// ============================================================================
function findPairActiveBffBond(
  userA: RivoUserRecord,
  userB: RivoUserRecord,
  preferredTagId?: string | null
): {
  tagEntryId: string | null;
  tagId: string;
  tagLabel: string;
} | null {
  const normPref = preferredTagId ? normalizeCanonicalBffTagId(preferredTagId) : null;
  const candidates: UserSavedRelationshipTag[] = [
    ...(userA.savedRelationshipTags || []).filter((t) => t.partnerUid === userB.uid),
    ...(userB.savedRelationshipTags || []).filter((t) => t.partnerUid === userA.uid),
  ];
  if (candidates.length === 0) return null;
  const matched =
    (normPref
      ? candidates.find((c) => normalizeCanonicalBffTagId(c.tagId) === normPref)
      : null) || candidates[0];
  const canonical = normalizeCanonicalBffTagId(matched.tagId) || matched.tagId;
  const label = matched.tagLabel || getBffTagPalette(canonical).label;
  return {
    tagEntryId: matched.id || null,
    tagId: canonical,
    tagLabel: label,
  };
}

function removePairBffBondFromBothProfiles(
  userA: RivoUserRecord,
  userB: RivoUserRecord,
  nowIso: string
) {
  if (Array.isArray(userA.savedRelationshipTags)) {
    userA.savedRelationshipTags = userA.savedRelationshipTags.filter(
      (t) => t.partnerUid !== userB.uid
    );
    userA.updatedAt = nowIso;
  }
  if (Array.isArray(userB.savedRelationshipTags)) {
    userB.savedRelationshipTags = userB.savedRelationshipTags.filter(
      (t) => t.partnerUid !== userA.uid
    );
    userB.updatedAt = nowIso;
  }
  const store = getStore();
  removeBffBondRecord(store, userA.uid, userB.uid);
  if (Array.isArray(store.bffBreakRequests)) {
    for (const req of store.bffBreakRequests) {
      if (
        req.status === 'PENDING' &&
        ((req.requesterUid === userA.uid && req.partnerUid === userB.uid) ||
          (req.requesterUid === userB.uid && req.partnerUid === userA.uid))
      ) {
        req.status = 'CANCELLED';
        req.respondedAt = nowIso;
      }
    }
  }
}

export function getPendingBffBreakRequestBetween(
  uidA: string,
  uidB: string
): BffBreakRequestRecord | null {
  const store = getStore();
  const list = Array.isArray(store.bffBreakRequests) ? store.bffBreakRequests : [];
  return (
    list.find(
      (r) =>
        r.status === 'PENDING' &&
        ((r.requesterUid === uidA && r.partnerUid === uidB) ||
          (r.requesterUid === uidB && r.partnerUid === uidA))
    ) || null
  );
}

export function listBffBreakRequestsForUser(uid: string): {
  incoming: BffBreakRequestRecord[];
  outgoing: BffBreakRequestRecord[];
} {
  const store = getStore();
  const list = Array.isArray(store.bffBreakRequests) ? store.bffBreakRequests : [];
  return {
    incoming: list.filter((r) => r.partnerUid === uid && r.status === 'PENDING').slice(0, 40),
    outgoing: list.filter((r) => r.requesterUid === uid).slice(0, 40),
  };
}

export function createBffBreakRequest(params: {
  requesterUid: string;
  partnerUid: string;
  tagId?: string | null;
}) {
  const store = getStore();
  const requester = store.users[params.requesterUid];
  const partner = store.users[params.partnerUid];
  if (!requester || !partner) {
    throw new Error('User account not found.');
  }
  if (requester.uid === partner.uid) {
    throw new Error('Invalid BFF partner.');
  }

  const activeBond = findPairActiveBffBond(requester, partner, params.tagId);
  if (!activeBond) {
    throw new Error('No active BFF relationship found with this user.');
  }

  if (!Array.isArray(store.bffBreakRequests)) {
    store.bffBreakRequests = [];
  }

  const existingPending = getPendingBffBreakRequestBetween(requester.uid, partner.uid);
  if (existingPending) {
    throw new Error(
      existingPending.requesterUid === requester.uid
        ? 'Your break request is already pending approval.'
        : `${partner.username} already sent you a break request. Check My BFF > Requests to respond.`
    );
  }

  const nowIso = new Date().toISOString();
  const record: BffBreakRequestRecord = {
    id: `bffbrk_${crypto.randomBytes(6).toString('hex')}`,
    tagEntryId: activeBond.tagEntryId,
    tagId: activeBond.tagId,
    tagLabel: activeBond.tagLabel,
    requesterUid: requester.uid,
    requesterName: requester.username,
    requesterAvatar: requester.avatarUrl || '',
    partnerUid: partner.uid,
    partnerName: partner.username,
    partnerAvatar: partner.avatarUrl || '',
    status: 'PENDING',
    createdAt: nowIso,
    respondedAt: null,
  };

  store.bffBreakRequests.unshift(record);
  if (store.bffBreakRequests.length > 500) {
    store.bffBreakRequests = store.bffBreakRequests.slice(0, 500);
  }

  const officialMessage = sendOfficialMessage({
    userId: partner.uid,
    title: 'BFF Tag Break Request',
    body: `${requester.username} requested to break your ${activeBond.tagLabel} BFF tag. Approve or reject in My BFF > Requests.`,
    category: 'SYSTEM',
    referenceId: record.id,
  });

  persistStore();
  return { request: record, officialMessage };
}

export function respondBffBreakRequest(params: {
  requestId: string;
  actorUid: string;
  decision: 'APPROVE' | 'REJECT';
}) {
  const store = getStore();
  const list = Array.isArray(store.bffBreakRequests) ? store.bffBreakRequests : [];
  const req = list.find((r) => r.id === params.requestId);
  if (!req) {
    throw new Error('BFF break request not found.');
  }
  if (req.partnerUid !== params.actorUid) {
    throw new Error('Only the BFF partner can approve or reject this break request.');
  }
  if (req.status !== 'PENDING') {
    throw new Error(`This break request has already been ${req.status.toLowerCase()}.`);
  }

  const requester = store.users[req.requesterUid] || null;
  const partner = store.users[req.partnerUid] || null;
  const nowIso = new Date().toISOString();

  req.status = params.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
  req.respondedAt = nowIso;

  let requesterOfficial: ReturnType<typeof sendOfficialMessage> | null = null;
  let partnerOfficial: ReturnType<typeof sendOfficialMessage> | null = null;

  if (params.decision === 'APPROVE' && requester && partner) {
    removePairBffBondFromBothProfiles(requester, partner, nowIso);
    // Restore status of this exact processed record to APPROVED after auto-cancelling duplicates
    req.status = 'APPROVED';
    req.respondedAt = nowIso;

    requesterOfficial = sendOfficialMessage({
      userId: requester.uid,
      title: 'BFF Tag Broken',
      body: `${partner.username} approved your break request. Your ${req.tagLabel} BFF tag has been removed from both profiles.`,
      category: 'SYSTEM',
      referenceId: req.id,
    });
    partnerOfficial = sendOfficialMessage({
      userId: partner.uid,
      title: 'BFF Tag Broken',
      body: `You approved ${requester.username}'s break request. The ${req.tagLabel} BFF tag has been removed from both profiles.`,
      category: 'SYSTEM',
      referenceId: req.id,
    });
  } else if (params.decision === 'REJECT' && requester && partner) {
    requesterOfficial = sendOfficialMessage({
      userId: requester.uid,
      title: 'BFF Break Request Declined',
      body: `${partner.username} declined your request to break your ${req.tagLabel} BFF tag. The tag remains active on both profiles.`,
      category: 'SYSTEM',
      referenceId: req.id,
    });
  }

  persistStore();
  return {
    request: req,
    broken: req.status === 'APPROVED',
    requester,
    partner,
    requesterOfficial,
    partnerOfficial,
  };
}

export function forceBreakBffTag(params: {
  actorUid: string;
  partnerUid: string;
  tagId?: string | null;
  idempotencyKey: string;
}) {
  const store = getStore();
  const actor = store.users[params.actorUid];
  const partner = store.users[params.partnerUid];
  if (!actor || !partner) {
    throw new Error('User account not found.');
  }
  if (actor.uid === partner.uid) {
    throw new Error('Invalid BFF partner.');
  }

  const lockKey = `bff_force_break:${actor.uid}:${partner.uid}:${params.idempotencyKey}`;
  if (store.usedIdempotencyKeys[lockKey]) {
    return {
      duplicate: true,
      broken: false,
      coinsSpent: 0,
      walletBalance: getWallet(actor.uid).balance,
      tagId: params.tagId || '',
      tagLabel: '',
      actorOfficial: null,
      partnerOfficial: null,
    };
  }

  // Verify active bond BEFORE checking/deducting wallet coins
  const activeBond = findPairActiveBffBond(actor, partner, params.tagId);
  if (!activeBond) {
    throw new Error('No active BFF relationship found to break.');
  }

  const wallet = getWallet(actor.uid);
  if (wallet.balance < BFF_FORCE_BREAK_COST) {
    throw new Error(
      `Insufficient RIVO Coins. Force Break costs ${BFF_FORCE_BREAK_COST.toLocaleString()} coins (you have ${wallet.balance.toLocaleString()}).`
    );
  }

  const nowIso = new Date().toISOString();
  const balanceBefore = wallet.balance;
  wallet.balance -= BFF_FORCE_BREAK_COST;
  wallet.totalSpent = (wallet.totalSpent || 0) + BFF_FORCE_BREAK_COST;
  wallet.updatedAt = nowIso;

  const txId = `tx_bffbrk_${crypto.randomBytes(6).toString('hex')}`;
  store.walletTransactions.unshift({
    id: txId,
    uid: actor.uid,
    type: 'BFF_FORCE_BREAK',
    amount: -BFF_FORCE_BREAK_COST,
    balanceBefore,
    balanceAfter: wallet.balance,
    idempotencyKey: lockKey,
    referenceId: `${actor.uid}:${partner.uid}`,
    description: `Force broke ${activeBond.tagLabel} BFF tag with ${partner.username}`,
    createdAt: nowIso,
  });
  appendCoinLedger({
    userId: actor.uid,
    amount: -BFF_FORCE_BREAK_COST,
    balanceAfter: wallet.balance,
    type: 'SHOP_PURCHASE',
    source: 'bff_force_break',
    reference: txId,
    description: `Force break ${activeBond.tagLabel} BFF tag with ${partner.username}`,
    time: nowIso,
  });
  store.usedIdempotencyKeys[lockKey] = { resultId: txId, createdAt: nowIso };

  removePairBffBondFromBothProfiles(actor, partner, nowIso);

  const actorOfficial = sendOfficialMessage({
    userId: actor.uid,
    title: 'BFF Tag Force Broken',
    body: `You used ${BFF_FORCE_BREAK_COST.toLocaleString()} RIVO Coins to immediately end your ${activeBond.tagLabel} BFF connection with ${partner.username}.`,
    category: 'SYSTEM',
    referenceId: txId,
  });
  const partnerOfficial = sendOfficialMessage({
    userId: partner.uid,
    title: 'BFF Tag Ended',
    body: `${actor.username} ended your ${activeBond.tagLabel} BFF connection. The tag has been removed from both profiles.`,
    category: 'SYSTEM',
    referenceId: txId,
  });

  persistStore();
  return {
    duplicate: false,
    broken: true,
    coinsSpent: BFF_FORCE_BREAK_COST,
    walletBalance: wallet.balance,
    tagId: activeBond.tagId,
    tagLabel: activeBond.tagLabel,
    actorOfficial,
    partnerOfficial,
  };
}



