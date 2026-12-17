import crypto from 'crypto';
import type {
  ActiveMarriageProfileBadge,
  AdminRole,
  CoupleBackgroundPreset,
  CoupleGiftRecord,
  CoupleProfilePayload,
  DivorceRecord,
  GiftItem,
  GiftTransaction,
  LoveLevelProgress,
  MarriageConfig,
  MarriageHallOverview,
  MarriagePartnerSnapshot,
  MarriageProposalRecord,
  MarriageRecord,
  ProposalEligibilityStatus,
  RivoUserRecord,
  RoomSeat,
  VoiceRoom,
  WalletTransaction,
  WeddingCardSummary,
  WeddingGuestAccessMode,
  WeddingRecord,
  WeddingRingItem,
} from '../src/types/rivo.ts';
import {
  DEFAULT_COUPLE_BACKGROUNDS,
  DEFAULT_WEDDING_RINGS,
  appendAuditLog,
  enforceFixedOwnerSeat,
  getStore,
  getUserPersonalGuardPoints,
  getWallet,
  persistStore,
} from './store.ts';
import { getEffectiveVipLevel, getSafeFrameId } from '../src/config/economyConfig.ts';
import { deleteCoupleBackgroundFile } from './imageModeration.ts';
import type { ServerCoupleBannerPayload } from '../src/types/rivo.ts';

// ============================================================================
// LOVE LEVEL PROGRESSION THRESHOLDS (CUMULATIVE LIFETIME COUPLE LOVE POINTS)
// ============================================================================
export const LOVE_LEVEL_THRESHOLDS: { level: number; minPoints: number; title: string }[] = [
  { level: 1, minPoints: 0, title: 'New Spark' },
  { level: 2, minPoints: 100, title: 'Sweet Promise' },
  { level: 3, minPoints: 300, title: 'Blossom Bond' },
  { level: 4, minPoints: 600, title: 'Velvet Devotion' },
  { level: 5, minPoints: 1000, title: 'Golden Hearts' },
  { level: 6, minPoints: 1600, title: 'Celestial Pair' },
  { level: 7, minPoints: 2400, title: 'Starlight Vow' },
  { level: 8, minPoints: 3500, title: 'Royal Soulmates' },
  { level: 9, minPoints: 5000, title: 'Eternal Crown' },
  { level: 10, minPoints: 7000, title: 'Sovereign Forever' },
];

export function computeLoveLevelProgress(lovePoints: number): LoveLevelProgress {
  const safePts = Math.max(0, Math.floor(lovePoints || 0));
  let current = LOVE_LEVEL_THRESHOLDS[0];
  let next: { level: number; minPoints: number; title: string } | null = LOVE_LEVEL_THRESHOLDS[1];

  for (let i = 0; i < LOVE_LEVEL_THRESHOLDS.length; i++) {
    if (safePts >= LOVE_LEVEL_THRESHOLDS[i].minPoints) {
      current = LOVE_LEVEL_THRESHOLDS[i];
      next = LOVE_LEVEL_THRESHOLDS[i + 1] || null;
    }
  }

  let progressPct = 100;
  let pointsToNextLevel = 0;
  if (next) {
    const span = Math.max(1, next.minPoints - current.minPoints);
    progressPct = Math.max(0, Math.min(100, Math.round(((safePts - current.minPoints) / span) * 100)));
    pointsToNextLevel = Math.max(0, next.minPoints - safePts);
  }

  return {
    level: current.level,
    tierTitle: current.title,
    lovePoints: safePts,
    currentLevelMinPoints: current.minPoints,
    nextLevelRequiredPoints: next ? next.minPoints : null,
    pointsToNextLevel,
    progressPct,
  };
}

// ============================================================================
// SNAPSHOTS & HELPERS
// ============================================================================
export function getRingById(ringId: string | null | undefined): WeddingRingItem {
  const store = getStore();
  const catalog = store.ringCatalog?.length ? store.ringCatalog : DEFAULT_WEDDING_RINGS;
  const found = catalog.find((r) => r.ringId === ringId);
  if (found) return found;
  // Safe default real-artwork ring for any legacy or removed ring ID (never crashes)
  return catalog.find((r) => r.ringId === 'ring_celestial_crown') || catalog[0] || DEFAULT_WEDDING_RINGS[0];
}

export function getBackgroundPresetById(bgId: string | null | undefined): CoupleBackgroundPreset {
  const store = getStore();
  const presets = store.marriageConfig?.defaultBackgrounds?.length
    ? store.marriageConfig.defaultBackgrounds
    : DEFAULT_COUPLE_BACKGROUNDS;
  return presets.find((b) => b.id === bgId) || presets[0];
}

export function resolveMarriageBackground(marriage: MarriageRecord): { url: string; name: string } {
  if (marriage.customBackgroundUrl) {
    return { url: marriage.customBackgroundUrl, name: 'Custom Couple Background' };
  }
  const preset = getBackgroundPresetById(marriage.backgroundId);
  return { url: preset.imageUrl, name: preset.name };
}

export function buildPartnerSnapshot(uid: string): MarriagePartnerSnapshot {
  const store = getStore();
  const u = store.users[uid];
  if (!u) {
    return {
      uid,
      rivoId: 'RV-000000',
      username: 'RIVO Member',
      avatarUrl: '',
      vipLevel: 0,
      charmLevel: 1,
      charmTier: 'STAR',
      frameId: 'default',
      isOnline: false,
    };
  }
  return {
    uid: u.uid,
    rivoId: u.rivoId,
    username: u.username,
    avatarUrl: u.avatarUrl || '',
    vipLevel: getEffectiveVipLevel(u),
    charmLevel: u.charmLevel || 1,
    charmTier: u.charmTier || 'STAR',
    frameId: getSafeFrameId(u),
    isOnline: Boolean(u.isOnline && u.privacyOnlineVisible),
  };
}

export function getActiveOrPendingMarriageForUser(uid: string): MarriageRecord | null {
  const store = getStore();
  const user = store.users[uid];
  if (user?.activeMarriageId) {
    const direct = store.marriages[user.activeMarriageId];
    if (direct && direct.status !== 'DIVORCED') {
      return direct;
    }
  }
  // Fallback scan in case activeMarriageId was out of sync
  const found = Object.values(store.marriages).find(
    (m) => m.status !== 'DIVORCED' && (m.partnerOneId === uid || m.partnerTwoId === uid)
  );
  if (found && user) {
    user.activeMarriageId = found.marriageId;
  }
  return found || null;
}

export function getActiveMarriageProfileBadge(uid: string): ActiveMarriageProfileBadge | null {
  const marriage = getActiveOrPendingMarriageForUser(uid);
  // Display a marriage ring on public profile strictly AFTER proposal acceptance (PENDING_WEDDING or ACTIVE),
  // NEVER while a proposal is still PENDING or after DIVORCED.
  if (!marriage || (marriage.status !== 'ACTIVE' && marriage.status !== 'PENDING_WEDDING')) {
    return null;
  }
  const partnerUid = marriage.partnerOneId === uid ? marriage.partnerTwoId : marriage.partnerOneId;
  const ring = getRingById(marriage.selectedRingId);
  const bg = resolveMarriageBackground(marriage);
  return {
    marriageId: marriage.marriageId,
    status: marriage.status,
    marriedAt: marriage.marriedAt || marriage.acceptedAt,
    weddingDate: marriage.weddingDate,
    ring,
    partner: buildPartnerSnapshot(partnerUid),
    loveLevel: marriage.loveLevel || 1,
    lovePoints: marriage.lovePoints || 0,
    blessingPoints: marriage.blessingPoints || 0,
    backgroundUrl: bg.url,
  };
}

export function getEligibleGiftSpendBetween(senderUid: string, receiverUid: string): number {
  if (!senderUid || !receiverUid || senderUid === receiverUid) return 0;
  const store = getStore();
  let total = 0;
  for (const tx of store.giftTransactions) {
    if (tx.status === 'REFUNDED') continue;
    if (tx.senderId === senderUid && tx.receiverId === receiverUid && tx.totalCoins > 0) {
      total += tx.totalCoins;
    }
  }
  return total;
}

const BLOCKED_PROPOSAL_PATTERNS = [
  /\b(f+u+c+k+|sh+i+t+|b+i+t+c+h+|a+s+s+h+o+l+e+|c+u+n+t+|sl+u+t+|wh+o+r+e+|r+a+p+e+)\b/i,
  /\b(kill\s+yourself|kys|suicide|scam\s+link)\b/i,
  /(javascript:|data:text\/html|<script|<iframe|onerror=|onload=)/i,
];

export function sanitizeProposalMessage(raw: unknown): string {
  const cleaned = String(raw || '')
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 180);

  if (cleaned) {
    for (const pattern of BLOCKED_PROPOSAL_PATTERNS) {
      if (pattern.test(cleaned)) {
        throw new Error('Proposal message contains inappropriate or unsafe content. Please edit your message.');
      }
    }
  }
  return cleaned;
}

export function getProposalEligibility(senderUid: string, targetUid: string): ProposalEligibilityStatus {
  const store = getStore();
  const requiredGuardPoints = Math.max(1000, store.marriageConfig.minGiftCoinsToPropose || 1000);
  // Strictly counts the PROPOSER's OWN personal Guard points earned from sending verified gifts (NEVER the target user's Guard!)
  const personalGuardPoints = getUserPersonalGuardPoints(senderUid);
  const eligibleGiftCoinsBetween = getEligibleGiftSpendBetween(senderUid, targetUid);
  const remainingCoins = Math.max(0, requiredGuardPoints - personalGuardPoints);
  const progressPct = Math.max(0, Math.min(100, Math.round((personalGuardPoints / requiredGuardPoints) * 100)));
  const isGuardMet = personalGuardPoints >= requiredGuardPoints;

  const sender = store.users[senderUid];
  const paidRings = (store.ringCatalog || DEFAULT_WEDDING_RINGS).filter(
    (r) => r.ringId !== 'ring_eternal_solitaire' && r.priceCoins > 0 && !r.defaultUnlocked
  );
  const validRingIds = new Set(paidRings.map((r) => r.ringId));
  const ownedRingIds = Array.isArray(sender?.ownedRingIds)
    ? sender.ownedRingIds.filter((id) => validRingIds.has(id))
    : [];
  const hasOwnedRing = ownedRingIds.length > 0;
  const isEligible = isGuardMet && hasOwnedRing;

  let blockReason: string | null = null;
  if (senderUid === targetUid) {
    blockReason = 'You cannot propose to yourself.';
  } else if (!store.users[targetUid] || store.users[targetUid].status !== 'ACTIVE') {
    blockReason = 'Target user account is unavailable.';
  } else if (getActiveOrPendingMarriageForUser(senderUid)) {
    blockReason = 'You already have an active marriage or pending wedding.';
  } else if (getActiveOrPendingMarriageForUser(targetUid)) {
    blockReason = 'This user is already married or engaged.';
  } else {
    const senderPending = store.marriageProposals.find(
      (p) => p.status === 'PENDING' && (p.senderId === senderUid || p.receiverId === senderUid)
    );
    const targetPending = store.marriageProposals.find(
      (p) => p.status === 'PENDING' && (p.senderId === targetUid || p.receiverId === targetUid)
    );
    if (senderPending) {
      blockReason = 'You already have an active proposal pending response.';
    } else if (targetPending) {
      blockReason = 'This user already has a pending marriage proposal.';
    } else if (!hasOwnedRing && !isGuardMet) {
      blockReason = `Purchase a Wedding Ring in the Ring Shop and reach at least ${requiredGuardPoints.toLocaleString()} personal Guard points (currently ${personalGuardPoints.toLocaleString()}) to propose.`;
    } else if (!hasOwnedRing) {
      blockReason = 'Purchase a Wedding Ring in the Ring Shop before sending a proposal. No free rings are available.';
    } else if (!isGuardMet) {
      blockReason = `You need at least ${requiredGuardPoints.toLocaleString()} personal Guard points to propose (${remainingCoins.toLocaleString()} more needed; currently ${personalGuardPoints.toLocaleString()}).`;
    }
  }

  return {
    targetUid,
    eligibleGiftCoins: personalGuardPoints,
    requiredGiftCoins: requiredGuardPoints,
    guardPoints: personalGuardPoints,
    guardPointsForTarget: eligibleGiftCoinsBetween,
    requiredGuardPoints,
    remainingCoins,
    progressPct,
    isEligible,
    canPropose: isEligible && blockReason === null,
    blockReason,
    hasOwnedRing,
    ownedRingCount: ownedRingIds.length,
  };
}

function pushMarriageNotification(targetUid: string, title: string, body: string, nowIso: string) {
  const store = getStore();
  store.systemNotifications.unshift({
    id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
    targetUid,
    title,
    body,
    type: 'MARRIAGE',
    createdAt: nowIso,
  });
  if (store.systemNotifications.length > 3000) {
    store.systemNotifications = store.systemNotifications.slice(0, 3000);
  }
}

// ============================================================================
// PROPOSAL SYSTEM
// ============================================================================
export function createMarriageProposal(params: {
  senderUid: string;
  targetUid: string;
  ringId?: string;
  message?: string;
}): MarriageProposalRecord {
  const store = getStore();
  const sender = store.users[params.senderUid];
  const receiver = store.users[params.targetUid];
  if (!sender) throw new Error('Sender account not found.');
  if (!receiver || receiver.status !== 'ACTIVE') throw new Error('Recipient account not found.');

  const eligibility = getProposalEligibility(params.senderUid, params.targetUid);
  if (!eligibility.canPropose) {
    throw new Error(eligibility.blockReason || 'You are not eligible to propose to this user.');
  }

  const requestedRingId = String(params.ringId || '').trim();
  if (!requestedRingId) {
    throw new Error('Select a purchased Wedding Ring before sending a proposal.');
  }
  const catalog = (store.ringCatalog || DEFAULT_WEDDING_RINGS).filter(
    (r) => r.ringId !== 'ring_eternal_solitaire' && r.priceCoins > 0 && !r.defaultUnlocked
  );
  const ring = catalog.find((r) => r.ringId === requestedRingId);
  if (!ring) {
    throw new Error('Selected wedding ring is not an eligible purchased ring.');
  }
  const owned = Array.isArray(sender.ownedRingIds) ? sender.ownedRingIds : [];
  if (!owned.includes(ring.ringId)) {
    throw new Error(`You must purchase the ${ring.name} ring in the Ring Shop before proposing.`);
  }

  const nowIso = new Date().toISOString();
  const sanitized = sanitizeProposalMessage(params.message);
  const cleanMessage =
    sanitized || `Will you marry me on RIVO and build our forever together?`;

  const proposal: MarriageProposalRecord = {
    proposalId: `prop_${crypto.randomBytes(7).toString('hex')}`,
    senderId: sender.uid,
    senderName: sender.username,
    senderRivoId: sender.rivoId,
    senderAvatar: sender.avatarUrl || '',
    receiverId: receiver.uid,
    receiverName: receiver.username,
    receiverRivoId: receiver.rivoId,
    receiverAvatar: receiver.avatarUrl || '',
    eligibleGiftValue: eligibility.eligibleGiftCoins,
    message: cleanMessage,
    ringId: ring.ringId,
    status: 'PENDING',
    createdAt: nowIso,
    respondedAt: null,
  };

  store.marriageProposals.unshift(proposal);

  pushMarriageNotification(
    receiver.uid,
    `Marriage Proposal from ${sender.username}`,
    `${sender.username} proposed to you with the ${ring.name}! Open Marriage Hall to accept or decline.`,
    nowIso
  );

  persistStore();
  return proposal;
}

export function respondToMarriageProposal(params: {
  proposalId: string;
  actorUid: string;
  decision: 'ACCEPT' | 'REJECT' | 'CANCEL';
}): {
  proposal: MarriageProposalRecord;
  marriage: MarriageRecord | null;
  ring: WeddingRingItem;
  coupleAnnouncement: ServerCoupleBannerPayload | null;
} {
  const store = getStore();
  const proposal = store.marriageProposals.find((p) => p.proposalId === params.proposalId);
  if (!proposal) throw new Error('Marriage proposal not found.');
  if (proposal.status !== 'PENDING') {
    throw new Error(`This proposal has already been ${proposal.status.toLowerCase()}.`);
  }

  const nowIso = new Date().toISOString();
  const ring = getRingById(proposal.ringId);

  if (params.decision === 'CANCEL') {
    if (proposal.senderId !== params.actorUid) {
      throw new Error('Only the proposal sender can cancel a pending proposal.');
    }
    proposal.status = 'CANCELLED';
    proposal.respondedAt = nowIso;
    const senderRecord = store.users[proposal.senderId];
    if (senderRecord) {
      if (!Array.isArray(senderRecord.ownedRingIds)) senderRecord.ownedRingIds = [];
      if (!senderRecord.ownedRingIds.includes(ring.ringId)) {
        senderRecord.ownedRingIds.push(ring.ringId);
      }
    }
    persistStore();
    return { proposal, marriage: null, ring, coupleAnnouncement: null };
  }

  if (proposal.receiverId !== params.actorUid) {
    throw new Error('Only the invited recipient can accept or reject this proposal.');
  }

  if (params.decision === 'REJECT') {
    proposal.status = 'REJECTED';
    proposal.respondedAt = nowIso;
    // Guarantee the proposed ring stays safely in the proposer's Ring Box
    const senderRecord = store.users[proposal.senderId];
    if (senderRecord) {
      if (!Array.isArray(senderRecord.ownedRingIds)) senderRecord.ownedRingIds = [];
      if (!senderRecord.ownedRingIds.includes(ring.ringId)) {
        senderRecord.ownedRingIds.push(ring.ringId);
      }
      senderRecord.updatedAt = nowIso;
    }
    pushMarriageNotification(
      proposal.senderId,
      'Proposal Gently Declined',
      `${proposal.receiverName} kindly declined your proposal. Your ${ring.name} has been returned safely to your Ring Box.`,
      nowIso
    );
    persistStore();
    return { proposal, marriage: null, ring, coupleAnnouncement: null };
  }

  // ACCEPT — strictly prevent multiple active marriages
  if (getActiveOrPendingMarriageForUser(proposal.senderId)) {
    throw new Error('The proposal sender already has an active marriage.');
  }
  if (getActiveOrPendingMarriageForUser(proposal.receiverId)) {
    throw new Error('You already have an active marriage.');
  }

  const sender = store.users[proposal.senderId];
  const receiver = store.users[proposal.receiverId];
  if (!sender || !receiver) {
    throw new Error('One of the partner accounts is no longer available.');
  }

  proposal.status = 'ACCEPTED';
  proposal.respondedAt = nowIso;

  // Cancel any other stray pending proposals involving either partner
  for (const other of store.marriageProposals) {
    if (
      other.proposalId !== proposal.proposalId &&
      other.status === 'PENDING' &&
      (other.senderId === sender.uid ||
        other.receiverId === sender.uid ||
        other.senderId === receiver.uid ||
        other.receiverId === receiver.uid)
    ) {
      other.status = 'CANCELLED';
      other.respondedAt = nowIso;
    }
  }

  const marriageId = `mar_${crypto.randomBytes(7).toString('hex')}`;
  const defaultBg = getBackgroundPresetById('bg_romantic_night');

  const marriage: MarriageRecord = {
    marriageId,
    partnerOneId: sender.uid,
    partnerTwoId: receiver.uid,
    status: 'ACTIVE',
    proposalId: proposal.proposalId,
    proposalDate: proposal.createdAt,
    acceptedAt: nowIso,
    marriedAt: nowIso,
    weddingId: null,
    weddingDate: null,
    weddingTime: null,
    weddingRoomId: null,
    selectedRingId: ring.ringId,
    ringId: ring.ringId,
    backgroundId: defaultBg.id,
    customBackgroundAssetId: null,
    customBackgroundUrl: null,
    lovePoints: 0,
    loveLevel: 1,
    blessingPoints: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
    divorcedAt: null,
  };

  store.marriages[marriageId] = marriage;
  sender.activeMarriageId = marriageId;
  receiver.activeMarriageId = marriageId;
  if (!Array.isArray(sender.ownedRingIds)) sender.ownedRingIds = [];
  if (!sender.ownedRingIds.includes(ring.ringId)) {
    sender.ownedRingIds.push(ring.ringId);
  }
  if (!Array.isArray(receiver.ownedRingIds)) receiver.ownedRingIds = [];
  if (!receiver.ownedRingIds.includes(ring.ringId)) {
    receiver.ownedRingIds.push(ring.ringId);
  }
  sender.updatedAt = nowIso;
  receiver.updatedAt = nowIso;

  pushMarriageNotification(
    sender.uid,
    `You & ${receiver.username} Are Now a Couple!`,
    `${receiver.username} accepted your ${ring.name}! Your Couple Home & Blessing Badge are now live.`,
    nowIso
  );
  pushMarriageNotification(
    receiver.uid,
    `You & ${sender.username} Are Now a Couple!`,
    `You accepted ${sender.username}'s ${ring.name}! Visit Couple Home anytime or host a Royal Wedding ceremony.`,
    nowIso
  );

  const coupleAnnouncement: ServerCoupleBannerPayload = {
    id: `cpl_${crypto.randomBytes(6).toString('hex')}`,
    marriageId,
    partnerOneUid: sender.uid,
    partnerOneName: sender.username,
    partnerOneAvatar: sender.avatarUrl || '',
    partnerTwoUid: receiver.uid,
    partnerTwoName: receiver.username,
    partnerTwoAvatar: receiver.avatarUrl || '',
    ringId: ring.ringId,
    ringName: ring.name,
    ring,
    createdAt: nowIso,
  };

  persistStore();
  return { proposal, marriage, ring, coupleAnnouncement };
}

// ============================================================================
// WEDDING SCHEDULING & DEDICATED WEDDING ROOM CREATION
// ============================================================================
function buildWeddingVoiceRoom(params: {
  weddingId: string;
  marriage: MarriageRecord;
  partnerOne: RivoUserRecord;
  partnerTwo: RivoUserRecord;
  title: string;
  backgroundUrl: string;
  nowIso: string;
}): VoiceRoom & { passwordHash?: string | null; ownerTemporarilyOffline?: boolean } {
  const roomId = `room_wed_${crypto.randomBytes(6).toString('hex')}`;
  const roomCode = `WD${crypto.randomInt(1000, 9999)}`;

  const seats: RoomSeat[] = Array.from({ length: 10 }, (_, idx) => ({
    seatIndex: idx,
    seatType: idx === 0 ? 'OWNER' : idx === 1 ? 'PARTNER' : 'SPEAKER',
    occupantUid: idx === 0 ? params.partnerOne.uid : null,
    occupantName: idx === 0 ? params.partnerOne.username : null,
    occupantAvatar: idx === 0 ? params.partnerOne.avatarUrl : null,
    occupantVipLevel: idx === 0 ? getEffectiveVipLevel(params.partnerOne) : 0,
    occupantCharmLevel: idx === 0 ? params.partnerOne.charmLevel : undefined,
    occupantCharmTier: idx === 0 ? params.partnerOne.charmTier : undefined,
    occupantFrameId: idx === 0 ? getSafeFrameId(params.partnerOne) : null,
    occupantRole: idx === 0 ? 'OWNER' : undefined,
    isLocked: false,
    isMicMuted: true,
    isMicLive: false,
    isSpeaking: false,
  }));

  const room: VoiceRoom & { passwordHash?: string | null; ownerTemporarilyOffline?: boolean } = {
    id: roomId,
    roomType: 'NORMAL',
    isPermanent: false,
    permanentRoomId: null,
    roomCode,
    title: params.title,
    topic: `Official RIVO Royal Wedding Ceremony of ${params.partnerOne.username} & ${params.partnerTwo.username}`,
    category: 'Dating',
    region: params.partnerOne.countryName || 'Global',
    coverImage: params.backgroundUrl,
    background: {
      mode: 'PRESET',
      preset: 'ROYAL_PURPLE',
      customAssetId: null,
      customAssetUrl: null,
      cropPositionX: 50,
      cropPositionY: 50,
      cropZoom: 1,
      allowLeadershipManageCustom: false,
      moderationStatus: 'APPROVED',
      updatedByUid: params.partnerOne.uid,
      updatedAt: params.nowIso,
    },
    ownerUid: params.partnerOne.uid,
    ownerName: params.partnerOne.username,
    ownerRivoId: params.partnerOne.rivoId,
    ownerAvatar: params.partnerOne.avatarUrl || '',
    ownerVipLevel: params.partnerOne.vipLevel || 1,
    ownerPresent: false,
    seatCapacity: 10,
    partnerSeatEnabled: true,
    isPrivate: false,
    hasPassword: false,
    passwordHash: null,
    requireHostPresent: false,
    micsUnavailable: false,
    micsUnavailableReason: null,
    status: 'OPEN',
    announcement: `Welcome to the Royal Wedding of ${params.partnerOne.username} & ${params.partnerTwo.username}! Send wedding gifts to bless the couple.`,
    roomLevel: 1,
    roomXp: 0,
    roleLimits: { maxAdmins: 2, maxCoOwners: 1 },
    expState: null,
    permanentMembers: [],
    fanUids: [],
    contributions: {},
    giftContributions: {},
    seats,
    participants: [],
    messages: [
      {
        id: `msg_${crypto.randomBytes(6).toString('hex')}`,
        roomId,
        senderUid: 'system',
        senderName: 'RIVO Marriage Hall',
        senderVipLevel: 15,
        type: 'ANNOUNCEMENT',
        content: `The Royal Wedding Hall for ${params.partnerOne.username} & ${params.partnerTwo.username} is officially prepared!`,
        createdAt: params.nowIso,
      },
    ],
    seatInvitations: [],
    nextJoinSequence: 1,
    isWeddingRoom: true,
    weddingId: params.weddingId,
    marriageId: params.marriage.marriageId,
    createdAt: params.nowIso,
    updatedAt: params.nowIso,
  };

  enforceFixedOwnerSeat(room, getStore().users);
  return room;
}

export function scheduleWedding(params: {
  actorUid: string;
  weddingDate: string; // YYYY-MM-DD
  weddingTime: string; // HH:mm
  roomMode: 'CREATE_NEW' | 'EXISTING';
  existingRoomId?: string | null;
  roomTitle?: string;
  selectedRingId?: string;
  backgroundId?: string;
  accessMode?: WeddingGuestAccessMode;
  invitedUids?: string[];
  allowGuestGifts?: boolean;
  invitationNote?: string;
  nowMs?: number;
}): { wedding: WeddingRecord; marriage: MarriageRecord; room: VoiceRoom } {
  const store = getStore();
  const marriage = getActiveOrPendingMarriageForUser(params.actorUid);
  if (!marriage) {
    throw new Error('You must have an accepted marriage proposal before scheduling a wedding.');
  }

  // Prevent duplicate wedding bookings for the same marriage
  if (marriage.weddingId && store.weddings[marriage.weddingId]) {
    const existingWedding = store.weddings[marriage.weddingId];
    if (existingWedding.status === 'SCHEDULED' || existingWedding.status === 'LIVE') {
      throw new Error('A wedding is already scheduled for your marriage.');
    }
  }

  const cleanDate = String(params.weddingDate || '').trim();
  const cleanTime = String(params.weddingTime || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    throw new Error('Please choose a valid wedding date (YYYY-MM-DD).');
  }
  if (!/^\d{2}:\d{2}$/.test(cleanTime)) {
    throw new Error('Please choose a valid wedding time (HH:MM).');
  }

  const parsedDate = new Date(`${cleanDate}T${cleanTime}:00`);
  if (Number.isNaN(parsedDate.getTime())) {
    throw new Error('Selected wedding date and time is invalid.');
  }

  const nowMs = params.nowMs ?? Date.now();
  // Allow a generous 15-minute grace window so couples scheduling "today / right now" aren't blocked by clock skew,
  // while strictly blocking past calendar dates.
  const todayStr = new Date(nowMs).toISOString().slice(0, 10);
  if (cleanDate < todayStr) {
    throw new Error('Wedding date cannot be in the past. Please choose today or a future date.');
  }

  const partnerOne = store.users[marriage.partnerOneId];
  const partnerTwo = store.users[marriage.partnerTwoId];
  if (!partnerOne || !partnerTwo) {
    throw new Error('Partner accounts could not be verified.');
  }

  const ring = getRingById(params.selectedRingId || marriage.selectedRingId);
  const combinedOwnedRings = new Set([
    ...(partnerOne.ownedRingIds || []),
    ...(partnerTwo.ownedRingIds || []),
  ]);
  if (!combinedOwnedRings.has(ring.ringId)) {
    throw new Error(`Neither partner owns the ${ring.name} ring yet.`);
  }

  const presetBg = getBackgroundPresetById(params.backgroundId || marriage.backgroundId);
  const nowIso = new Date(nowMs).toISOString();
  const weddingId = `wed_${crypto.randomBytes(7).toString('hex')}`;

  const cleanTitle =
    String(params.roomTitle || '').trim().slice(0, 64) ||
    `${partnerOne.username} & ${partnerTwo.username} Wedding`;

  let targetRoom: VoiceRoom & { passwordHash?: string | null; ownerTemporarilyOffline?: boolean };

  if (params.roomMode === 'EXISTING' && params.existingRoomId) {
    const existing = store.rooms[params.existingRoomId];
    if (!existing || existing.status !== 'OPEN') {
      throw new Error('Selected existing voice room was not found or is closed.');
    }
    if (existing.ownerUid !== partnerOne.uid && existing.ownerUid !== partnerTwo.uid) {
      throw new Error('You can only bind a voice room owned by you or your partner.');
    }
    existing.isWeddingRoom = true;
    existing.weddingId = weddingId;
    existing.marriageId = marriage.marriageId;
    existing.partnerSeatEnabled = true;
    existing.updatedAt = nowIso;
    enforceFixedOwnerSeat(existing, store.users);
    targetRoom = existing;
  } else {
    targetRoom = buildWeddingVoiceRoom({
      weddingId,
      marriage,
      partnerOne,
      partnerTwo,
      title: cleanTitle,
      backgroundUrl: marriage.customBackgroundUrl || presetBg.imageUrl,
      nowIso,
    });
    store.rooms[targetRoom.id] = targetRoom;
  }

  const accessMode: WeddingGuestAccessMode =
    params.accessMode === 'INVITE_ONLY' ? 'INVITE_ONLY' : 'PUBLIC';
  const invitedUids = Array.from(
    new Set(
      (Array.isArray(params.invitedUids) ? params.invitedUids : [])
        .map((id) => String(id).trim())
        .filter((id) => id && store.users[id] && id !== partnerOne.uid && id !== partnerTwo.uid)
    )
  ).slice(0, 100);

  const isToday = cleanDate === todayStr;

  const wedding: WeddingRecord = {
    weddingId,
    marriageId: marriage.marriageId,
    roomId: targetRoom.id,
    roomTitle: targetRoom.title,
    partnerOneId: partnerOne.uid,
    partnerTwoId: partnerTwo.uid,
    weddingDate: cleanDate,
    weddingTime: cleanTime,
    scheduledAtIso: parsedDate.toISOString(),
    guestSettings: {
      accessMode,
      invitedUids,
      allowGuestGifts: params.allowGuestGifts !== false,
    },
    selectedRingId: ring.ringId,
    backgroundId: presetBg.id,
    customBackgroundUrl: marriage.customBackgroundUrl,
    invitationNote:
      String(params.invitationNote || '').trim().slice(0, 220) ||
      `Join us to celebrate the royal union of ${partnerOne.username} & ${partnerTwo.username} on RIVO!`,
    status: isToday ? 'LIVE' : 'SCHEDULED',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.weddings[weddingId] = wedding;

  // Activate marriage upon wedding confirmation
  marriage.status = 'ACTIVE';
  marriage.marriedAt = marriage.marriedAt || nowIso;
  marriage.weddingId = weddingId;
  marriage.weddingDate = cleanDate;
  marriage.weddingTime = cleanTime;
  marriage.weddingRoomId = targetRoom.id;
  marriage.selectedRingId = ring.ringId;
  marriage.backgroundId = presetBg.id;
  marriage.updatedAt = nowIso;

  partnerOne.activeMarriageId = marriage.marriageId;
  partnerTwo.activeMarriageId = marriage.marriageId;

  pushMarriageNotification(
    partnerOne.uid,
    'Wedding Confirmed!',
    `Your wedding with ${partnerTwo.username} is confirmed for ${cleanDate} at ${cleanTime}. Your Wedding Room is ready!`,
    nowIso
  );
  pushMarriageNotification(
    partnerTwo.uid,
    'Wedding Confirmed!',
    `Your wedding with ${partnerOne.username} is confirmed for ${cleanDate} at ${cleanTime}. Your Wedding Room is ready!`,
    nowIso
  );
  for (const guestUid of invitedUids) {
    pushMarriageNotification(
      guestUid,
      `Wedding Invitation: ${partnerOne.username} & ${partnerTwo.username}`,
      `You are invited to celebrate their RIVO Wedding on ${cleanDate} at ${cleanTime}!`,
      nowIso
    );
  }

  persistStore();
  return { wedding, marriage, room: targetRoom };
}

export function canUserEnterWeddingRoom(wedding: WeddingRecord, viewerUid: string): {
  allowed: boolean;
  reason: string | null;
} {
  const store = getStore();
  if (wedding.status === 'CANCELLED') {
    return { allowed: false, reason: 'This wedding ceremony has been cancelled.' };
  }
  if (viewerUid === wedding.partnerOneId || viewerUid === wedding.partnerTwoId) {
    return { allowed: true, reason: null };
  }
  const viewer = store.users[viewerUid];
  if (viewer?.adminRole) {
    return { allowed: true, reason: null };
  }
  if (wedding.guestSettings.accessMode === 'INVITE_ONLY') {
    if (wedding.guestSettings.invitedUids.includes(viewerUid)) {
      return { allowed: true, reason: null };
    }
    return {
      allowed: false,
      reason: 'This wedding room is Invite Only. Only invited guests may enter.',
    };
  }
  return { allowed: true, reason: null };
}

export function updateWeddingGuestSettings(params: {
  weddingId: string;
  actorUid: string;
  accessMode: WeddingGuestAccessMode;
  invitedUids?: string[];
  allowGuestGifts?: boolean;
}): WeddingRecord {
  const store = getStore();
  const wedding = store.weddings[params.weddingId];
  if (!wedding) throw new Error('Wedding not found.');
  if (wedding.partnerOneId !== params.actorUid && wedding.partnerTwoId !== params.actorUid) {
    throw new Error('Only the wedding couple can update wedding room guest settings.');
  }
  wedding.guestSettings = {
    accessMode: params.accessMode === 'INVITE_ONLY' ? 'INVITE_ONLY' : 'PUBLIC',
    invitedUids: Array.isArray(params.invitedUids)
      ? Array.from(new Set(params.invitedUids.map((id) => String(id).trim()).filter((id) => Boolean(store.users[id]))))
      : wedding.guestSettings.invitedUids,
    allowGuestGifts:
      typeof params.allowGuestGifts === 'boolean'
        ? params.allowGuestGifts
        : wedding.guestSettings.allowGuestGifts,
  };
  wedding.updatedAt = new Date().toISOString();
  persistStore();
  return wedding;
}

// ============================================================================
// WEDDING GIFTS, LOVE POINTS & BLESSING POINTS ENGINE
// ============================================================================
export function applyCoupleGiftLoveProgression(params: {
  giftTx: GiftTransaction;
  gift: GiftItem;
  sender: RivoUserRecord;
  receiver: RivoUserRecord;
  roomId: string | null;
  nowIso: string;
}): {
  record: CoupleGiftRecord;
  marriage: MarriageRecord;
  loveProgress: LoveLevelProgress;
} | null {
  const store = getStore();
  const { giftTx, gift, sender, receiver, roomId, nowIso } = params;

  // Never award Love Points for failed, refunded, non-positive, or self-gifts
  if (giftTx.status === 'REFUNDED' || sender.uid === receiver.uid || giftTx.totalCoins <= 0) {
    return null;
  }

  // Strict idempotency guard per gift transaction ID
  const existing = store.coupleGifts.find((cg) => cg.giftTransactionId === giftTx.id);
  if (existing) {
    const m = store.marriages[existing.marriageId];
    if (m) {
      return {
        record: existing,
        marriage: m,
        loveProgress: computeLoveLevelProgress(m.lovePoints),
      };
    }
    return null;
  }

  const room = roomId ? store.rooms[roomId] : null;
  const isWeddingRoomGift = Boolean(room?.isWeddingRoom && room?.marriageId);
  let targetMarriage: MarriageRecord | null = null;
  let isGuestBlessing = false;

  // Case 1: Gift sent inside an active Wedding Room to either partner
  if (isWeddingRoomGift && room?.marriageId) {
    const wedMarriage = store.marriages[room.marriageId];
    if (
      wedMarriage &&
      wedMarriage.status === 'ACTIVE' &&
      (receiver.uid === wedMarriage.partnerOneId || receiver.uid === wedMarriage.partnerTwoId)
    ) {
      const wed = wedMarriage.weddingId ? store.weddings[wedMarriage.weddingId] : null;
      const isPartnerSender =
        sender.uid === wedMarriage.partnerOneId || sender.uid === wedMarriage.partnerTwoId;
      if (isPartnerSender || wed?.guestSettings.allowGuestGifts !== false) {
        targetMarriage = wedMarriage;
        isGuestBlessing = !isPartnerSender;
      }
    }
  }

  // Case 2: Partner-to-Partner gift anywhere in RIVO (profile, normal voice room, wedding room)
  if (!targetMarriage) {
    const senderMarriage = getActiveOrPendingMarriageForUser(sender.uid);
    if (
      senderMarriage &&
      senderMarriage.status === 'ACTIVE' &&
      (senderMarriage.partnerOneId === receiver.uid || senderMarriage.partnerTwoId === receiver.uid)
    ) {
      targetMarriage = senderMarriage;
      isGuestBlessing = false;
    }
  }

  if (!targetMarriage) {
    return null;
  }

  const coinsPerLove = Math.max(1, store.marriageConfig.coinsPerLovePoint || 10);
  const coinsPerBlessing = Math.max(1, store.marriageConfig.guestCoinsPerBlessingPoint || 10);

  const lovePointsEarned = Math.floor(giftTx.totalCoins / coinsPerLove);
  const blessingPointsEarned =
    isWeddingRoomGift || isGuestBlessing ? Math.floor(giftTx.totalCoins / coinsPerBlessing) : 0;

  if (lovePointsEarned <= 0 && blessingPointsEarned <= 0) {
    return null;
  }

  targetMarriage.lovePoints = Math.max(0, (targetMarriage.lovePoints || 0) + lovePointsEarned);
  targetMarriage.blessingPoints = Math.max(0, (targetMarriage.blessingPoints || 0) + blessingPointsEarned);
  const loveProgress = computeLoveLevelProgress(targetMarriage.lovePoints);
  targetMarriage.loveLevel = loveProgress.level;
  targetMarriage.updatedAt = nowIso;

  const record: CoupleGiftRecord = {
    id: `cgft_${crypto.randomBytes(7).toString('hex')}`,
    giftTransactionId: giftTx.id,
    marriageId: targetMarriage.marriageId,
    weddingId: isWeddingRoomGift ? room?.weddingId || targetMarriage.weddingId : targetMarriage.weddingId,
    senderId: sender.uid,
    senderName: sender.username,
    senderAvatar: sender.avatarUrl || '',
    receiverId: receiver.uid,
    receiverName: receiver.username,
    receiverAvatar: receiver.avatarUrl || '',
    giftId: gift.id,
    giftName: gift.name,
    giftIconKey: gift.iconKey,
    giftCategory: gift.category,
    accentColor: gift.accentColor,
    coinValue: giftTx.totalCoins,
    lovePointsEarned,
    blessingPointsEarned,
    isGuestBlessing,
    createdAt: nowIso,
  };

  store.coupleGifts.unshift(record);
  if (store.coupleGifts.length > 5000) {
    store.coupleGifts = store.coupleGifts.slice(0, 5000);
  }

  return { record, marriage: targetMarriage, loveProgress };
}

export function reverseCoupleGiftLoveProgression(giftTransactionId: string, nowIso: string): void {
  const store = getStore();
  const idx = store.coupleGifts.findIndex((cg) => cg.giftTransactionId === giftTransactionId);
  if (idx === -1) return;

  const record = store.coupleGifts[idx];
  const marriage = store.marriages[record.marriageId];
  if (marriage) {
    marriage.lovePoints = Math.max(0, (marriage.lovePoints || 0) - record.lovePointsEarned);
    marriage.blessingPoints = Math.max(0, (marriage.blessingPoints || 0) - record.blessingPointsEarned);
    marriage.loveLevel = computeLoveLevelProgress(marriage.lovePoints).level;
    marriage.updatedAt = nowIso;
  }
  store.coupleGifts.splice(idx, 1);
}

// ============================================================================
// RING BOX (PURCHASE & EQUIP) + COUPLE BACKGROUND CUSTOMIZER
// ============================================================================
export function purchaseWeddingRing(params: {
  uid: string;
  ringId: string;
  idempotencyKey: string;
}): { ring: WeddingRingItem; walletBalance: number; ownedRingIds: string[] } {
  const store = getStore();
  const user = store.users[params.uid];
  if (!user) throw new Error('User account not found.');

  const ring = (store.ringCatalog || DEFAULT_WEDDING_RINGS).find((r) => r.ringId === params.ringId);
  if (!ring) throw new Error('Selected wedding ring was not found.');

  if (!Array.isArray(user.ownedRingIds)) {
    user.ownedRingIds = [];
  }
  if (user.ownedRingIds.includes(ring.ringId)) {
    return {
      ring,
      walletBalance: getWallet(params.uid).balance,
      ownedRingIds: user.ownedRingIds,
    };
  }

  const idemKey = `ring_buy:${params.uid}:${params.idempotencyKey}`;
  if (store.usedIdempotencyKeys[idemKey]) {
    return {
      ring,
      walletBalance: getWallet(params.uid).balance,
      ownedRingIds: user.ownedRingIds,
    };
  }

  const wallet = getWallet(params.uid);
  if (wallet.balance < ring.priceCoins) {
    throw new Error(`Insufficient coins. ${ring.name} costs ${ring.priceCoins.toLocaleString()} coins.`);
  }

  const nowIso = new Date().toISOString();
  const balanceBefore = wallet.balance;
  wallet.balance -= ring.priceCoins;
  wallet.totalSpent += ring.priceCoins;
  wallet.updatedAt = nowIso;

  const wtx: WalletTransaction = {
    id: `tx_ring_${crypto.randomBytes(6).toString('hex')}`,
    uid: params.uid,
    type: 'RING_PURCHASE',
    amount: -ring.priceCoins,
    balanceBefore,
    balanceAfter: wallet.balance,
    idempotencyKey: idemKey,
    referenceId: ring.ringId,
    description: `Unlocked Wedding Ring: ${ring.name}`,
    createdAt: nowIso,
  };
  store.walletTransactions.unshift(wtx);
  store.usedIdempotencyKeys[idemKey] = { resultId: wtx.id, createdAt: nowIso };

  user.ownedRingIds.push(ring.ringId);
  user.updatedAt = nowIso;

  // If married, also unlock in partner's shared couple ring box automatically
  const marriage = getActiveOrPendingMarriageForUser(params.uid);
  if (marriage) {
    const partnerUid = marriage.partnerOneId === params.uid ? marriage.partnerTwoId : marriage.partnerOneId;
    const partner = store.users[partnerUid];
    if (partner) {
      if (!Array.isArray(partner.ownedRingIds)) partner.ownedRingIds = [];
      if (!partner.ownedRingIds.includes(ring.ringId)) {
        partner.ownedRingIds.push(ring.ringId);
      }
    }
  }

  persistStore();
  return {
    ring,
    walletBalance: wallet.balance,
    ownedRingIds: user.ownedRingIds,
  };
}

export function equipCoupleRing(params: { uid: string; ringId: string }): MarriageRecord {
  const store = getStore();
  const marriage = getActiveOrPendingMarriageForUser(params.uid);
  if (!marriage) {
    throw new Error('You need an active marriage to equip a couple wedding ring.');
  }
  const ring = (store.ringCatalog || DEFAULT_WEDDING_RINGS).find((r) => r.ringId === params.ringId);
  if (!ring) throw new Error('Wedding ring not found.');

  const p1 = store.users[marriage.partnerOneId];
  const p2 = store.users[marriage.partnerTwoId];
  const owned = new Set([
    ...(p1?.ownedRingIds || []),
    ...(p2?.ownedRingIds || []),
  ]);
  if (!owned.has(ring.ringId)) {
    throw new Error(`Purchase ${ring.name} in your Ring Box before equipping it.`);
  }

  const nowIso = new Date().toISOString();
  marriage.selectedRingId = ring.ringId;
  marriage.ringId = ring.ringId;
  marriage.updatedAt = nowIso;

  if (marriage.weddingId && store.weddings[marriage.weddingId]) {
    store.weddings[marriage.weddingId].selectedRingId = ring.ringId;
    store.weddings[marriage.weddingId].updatedAt = nowIso;
  }

  persistStore();
  return marriage;
}

export function updateCoupleBackgroundPresetOrReset(params: {
  uid: string;
  mode: 'PRESET' | 'RESET';
  backgroundId?: string;
}): MarriageRecord {
  const store = getStore();
  const marriage = getActiveOrPendingMarriageForUser(params.uid);
  if (!marriage) {
    throw new Error('Only married or engaged partners can customize Couple Home backgrounds.');
  }
  if (marriage.partnerOneId !== params.uid && marriage.partnerTwoId !== params.uid) {
    throw new Error('You are not authorized to modify this couple background.');
  }

  const nowIso = new Date().toISOString();
  const oldCustomAsset = marriage.customBackgroundAssetId;

  if (params.mode === 'RESET') {
    marriage.backgroundId = 'bg_royal_wedding';
    marriage.customBackgroundAssetId = null;
    marriage.customBackgroundUrl = null;
  } else {
    const preset = store.marriageConfig.defaultBackgrounds.find(
      (b) => b.id === params.backgroundId && b.enabled
    );
    if (!preset) {
      throw new Error('Selected couple background preset is not available.');
    }
    marriage.backgroundId = preset.id;
    marriage.customBackgroundAssetId = null;
    marriage.customBackgroundUrl = null;
  }

  marriage.updatedAt = nowIso;

  if (marriage.weddingId && store.weddings[marriage.weddingId]) {
    store.weddings[marriage.weddingId].backgroundId = marriage.backgroundId;
    store.weddings[marriage.weddingId].customBackgroundUrl = null;
    store.weddings[marriage.weddingId].updatedAt = nowIso;
  }
  if (marriage.weddingRoomId && store.rooms[marriage.weddingRoomId]) {
    store.rooms[marriage.weddingRoomId].coverImage = resolveMarriageBackground(marriage).url;
    store.rooms[marriage.weddingRoomId].updatedAt = nowIso;
  }

  if (oldCustomAsset) {
    deleteCoupleBackgroundFile(oldCustomAsset);
  }

  persistStore();
  return marriage;
}

export function applyCustomCoupleBackgroundAsset(params: {
  uid: string;
  assetId: string;
  publicUrl: string;
}): MarriageRecord {
  const store = getStore();
  const marriage = getActiveOrPendingMarriageForUser(params.uid);
  if (!marriage) {
    throw new Error('Only married or engaged partners can upload a custom Couple Home background.');
  }
  if (marriage.partnerOneId !== params.uid && marriage.partnerTwoId !== params.uid) {
    throw new Error('You are not authorized to modify this couple background.');
  }

  const oldAsset = marriage.customBackgroundAssetId;
  const nowIso = new Date().toISOString();
  marriage.customBackgroundAssetId = params.assetId;
  marriage.customBackgroundUrl = params.publicUrl;
  marriage.updatedAt = nowIso;

  if (marriage.weddingId && store.weddings[marriage.weddingId]) {
    store.weddings[marriage.weddingId].customBackgroundUrl = params.publicUrl;
    store.weddings[marriage.weddingId].updatedAt = nowIso;
  }
  if (marriage.weddingRoomId && store.rooms[marriage.weddingRoomId]) {
    store.rooms[marriage.weddingRoomId].coverImage = params.publicUrl;
    store.rooms[marriage.weddingRoomId].updatedAt = nowIso;
  }

  if (oldAsset && oldAsset !== params.assetId) {
    deleteCoupleBackgroundFile(oldAsset);
  }

  persistStore();
  return marriage;
}

// ============================================================================
// DIVORCE SYSTEM (OPTION A: MUTUAL FREE | OPTION B: UNILATERAL PAID)
// ============================================================================
function finalizeMarriageDivorce(marriage: MarriageRecord, nowIso: string) {
  const store = getStore();
  // Preserve full marriage record, wedding record, couple gifts, Love Points & Blessing Points!
  marriage.status = 'DIVORCED';
  marriage.divorcedAt = nowIso;
  marriage.updatedAt = nowIso;

  const p1 = store.users[marriage.partnerOneId];
  const p2 = store.users[marriage.partnerTwoId];
  if (p1 && p1.activeMarriageId === marriage.marriageId) {
    p1.activeMarriageId = null;
    p1.updatedAt = nowIso;
  }
  if (p2 && p2.activeMarriageId === marriage.marriageId) {
    p2.activeMarriageId = null;
    p2.updatedAt = nowIso;
  }

  // Close active/scheduled wedding ceremony cleanly while preserving its record
  if (marriage.weddingId && store.weddings[marriage.weddingId]) {
    const w = store.weddings[marriage.weddingId];
    if (w.status === 'SCHEDULED' || w.status === 'LIVE') {
      w.status = 'COMPLETED';
      w.updatedAt = nowIso;
    }
  }
  if (marriage.weddingRoomId && store.rooms[marriage.weddingRoomId]) {
    const r = store.rooms[marriage.weddingRoomId];
    if (r.isWeddingRoom) {
      r.status = 'CLOSED';
      r.updatedAt = nowIso;
    }
  }

  // Close any other pending divorce requests on this marriage
  for (const d of store.divorces) {
    if (d.marriageId === marriage.marriageId && d.status === 'PENDING') {
      d.status = 'REJECTED';
    }
  }
}

export function requestMutualDivorce(params: {
  requesterUid: string;
  reason?: string;
}): DivorceRecord {
  const store = getStore();
  const marriage = getActiveOrPendingMarriageForUser(params.requesterUid);
  if (!marriage) {
    throw new Error('You do not have an active marriage.');
  }

  const existingPending = store.divorces.find(
    (d) => d.marriageId === marriage.marriageId && d.status === 'PENDING'
  );
  if (existingPending) {
    throw new Error('There is already a pending mutual divorce request for this marriage.');
  }

  const partnerUid =
    marriage.partnerOneId === params.requesterUid ? marriage.partnerTwoId : marriage.partnerOneId;
  const requester = store.users[params.requesterUid];
  const partner = store.users[partnerUid];
  if (!requester || !partner) throw new Error('Partner account could not be verified.');

  const nowIso = new Date().toISOString();
  const divorce: DivorceRecord = {
    divorceId: `div_${crypto.randomBytes(7).toString('hex')}`,
    marriageId: marriage.marriageId,
    requesterId: requester.uid,
    requesterName: requester.username,
    partnerId: partner.uid,
    partnerName: partner.username,
    divorceType: 'MUTUAL',
    coinCost: 0, // Mutual divorce is strictly FREE
    paymentTransactionId: null,
    status: 'PENDING',
    reason: String(params.reason || '').trim().slice(0, 180) || 'Mutual agreement to part ways.',
    requestedAt: nowIso,
    completedAt: null,
  };

  store.divorces.unshift(divorce);
  pushMarriageNotification(
    partner.uid,
    'Mutual Divorce Request',
    `${requester.username} sent a free Mutual Divorce request. Open Marriage Hall -> Divorce to accept or decline.`,
    nowIso
  );

  persistStore();
  return divorce;
}

export function respondToMutualDivorce(params: {
  divorceId: string;
  actorUid: string;
  decision: 'ACCEPT' | 'REJECT';
}): { divorce: DivorceRecord; marriage: MarriageRecord } {
  const store = getStore();
  const divorce = store.divorces.find((d) => d.divorceId === params.divorceId);
  if (!divorce) throw new Error('Divorce request not found.');
  if (divorce.divorceType !== 'MUTUAL' || divorce.status !== 'PENDING') {
    throw new Error('This divorce request is no longer pending.');
  }
  if (divorce.partnerId !== params.actorUid) {
    throw new Error('Only your partner can accept or reject this mutual divorce request.');
  }

  const marriage = store.marriages[divorce.marriageId];
  if (!marriage || marriage.status === 'DIVORCED') {
    throw new Error('Associated marriage is no longer active.');
  }

  const nowIso = new Date().toISOString();

  if (params.decision === 'REJECT') {
    divorce.status = 'REJECTED';
    pushMarriageNotification(
      divorce.requesterId,
      'Mutual Divorce Declined',
      `${divorce.partnerName} declined your mutual divorce request. Your marriage remains active.`,
      nowIso
    );
    persistStore();
    return { divorce, marriage };
  }

  // ACCEPT — strictly 0 coins deducted
  divorce.status = 'COMPLETED';
  divorce.coinCost = 0;
  divorce.completedAt = nowIso;
  finalizeMarriageDivorce(marriage, nowIso);

  pushMarriageNotification(
    divorce.requesterId,
    'Mutual Divorce Completed',
    `Your mutual divorce with ${divorce.partnerName} is complete. Both accounts are now unmarried.`,
    nowIso
  );
  pushMarriageNotification(
    divorce.partnerId,
    'Mutual Divorce Completed',
    `Your mutual divorce with ${divorce.requesterName} is complete. Both accounts are now unmarried.`,
    nowIso
  );

  persistStore();
  return { divorce, marriage };
}

export function executeUnilateralDivorce(params: {
  requesterUid: string;
  idempotencyKey: string;
  reason?: string;
}): {
  divorce: DivorceRecord;
  marriage: MarriageRecord;
  walletBalance: number;
  transaction: WalletTransaction | null;
} {
  const store = getStore();
  const idemKey = `unilateral_divorce:${params.requesterUid}:${params.idempotencyKey}`;

  // Strict duplicate-charge protection via idempotency key
  if (store.usedIdempotencyKeys[idemKey]) {
    const existingDivorceId = store.usedIdempotencyKeys[idemKey].resultId;
    const existingDivorce = store.divorces.find((d) => d.divorceId === existingDivorceId);
    if (existingDivorce) {
      const existingMarriage = store.marriages[existingDivorce.marriageId];
      const existingTx = existingDivorce.paymentTransactionId
        ? store.walletTransactions.find((t) => t.id === existingDivorce.paymentTransactionId) || null
        : null;
      return {
        divorce: existingDivorce,
        marriage: existingMarriage,
        walletBalance: getWallet(params.requesterUid).balance,
        transaction: existingTx,
      };
    }
  }

  const marriage = getActiveOrPendingMarriageForUser(params.requesterUid);
  if (!marriage) {
    throw new Error('You do not have an active marriage to dissolve.');
  }

  const partnerUid =
    marriage.partnerOneId === params.requesterUid ? marriage.partnerTwoId : marriage.partnerOneId;
  const requester = store.users[params.requesterUid];
  const partner = store.users[partnerUid];
  if (!requester || !partner) throw new Error('Partner account could not be verified.');

  const fee = Math.max(0, Math.floor(store.marriageConfig.unilateralDivorceFeeCoins ?? 1000));
  const wallet = getWallet(requester.uid);

  // Critical rule: If balance is insufficient, DO NOT end marriage!
  if (wallet.balance < fee) {
    throw new Error(
      `Insufficient RIVO coins. Unilateral divorce requires ${fee.toLocaleString()} coins (your balance: ${wallet.balance.toLocaleString()} coins).`
    );
  }

  const nowIso = new Date().toISOString();
  const divorceId = `div_${crypto.randomBytes(7).toString('hex')}`;
  let wtx: WalletTransaction | null = null;

  if (fee > 0) {
    const balanceBefore = wallet.balance;
    wallet.balance -= fee;
    wallet.totalSpent += fee;
    wallet.updatedAt = nowIso;

    wtx = {
      id: `tx_div_${crypto.randomBytes(6).toString('hex')}`,
      uid: requester.uid,
      type: 'DIVORCE_FEE',
      amount: -fee,
      balanceBefore,
      balanceAfter: wallet.balance,
      idempotencyKey: idemKey,
      referenceId: divorceId,
      description: `Unilateral Divorce fee (marriage with ${partner.username})`,
      createdAt: nowIso,
    };
    store.walletTransactions.unshift(wtx);
  }

  const divorce: DivorceRecord = {
    divorceId,
    marriageId: marriage.marriageId,
    requesterId: requester.uid,
    requesterName: requester.username,
    partnerId: partner.uid,
    partnerName: partner.username,
    divorceType: 'UNILATERAL',
    coinCost: fee,
    paymentTransactionId: wtx?.id || null,
    status: 'COMPLETED',
    reason: String(params.reason || '').trim().slice(0, 180) || 'Unilateral divorce completed.',
    requestedAt: nowIso,
    completedAt: nowIso,
  };

  store.divorces.unshift(divorce);
  store.usedIdempotencyKeys[idemKey] = { resultId: divorceId, createdAt: nowIso };

  finalizeMarriageDivorce(marriage, nowIso);

  pushMarriageNotification(
    requester.uid,
    'Unilateral Divorce Completed',
    `Your marriage with ${partner.username} has ended (${fee.toLocaleString()} coins deducted). Your marriage history remains archived.`,
    nowIso
  );
  pushMarriageNotification(
    partner.uid,
    'Marriage Ended (Unilateral Divorce)',
    `${requester.username} completed a unilateral divorce. Your profile ring has been removed and past records remain archived.`,
    nowIso
  );

  persistStore();
  return {
    divorce,
    marriage,
    walletBalance: wallet.balance,
    transaction: wtx,
  };
}

// ============================================================================
// READ PROJECTIONS: COUPLE PROFILE, WEDDING CARDS & MARRIAGE HALL OVERVIEW
// ============================================================================
function computeMarriageDuration(startIso: string, endIso?: string | null): {
  days: number;
  label: string;
} {
  const startMs = new Date(startIso).getTime();
  const endMs = endIso ? new Date(endIso).getTime() : Date.now();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return { days: 1, label: 'Day 1 Together' };
  }
  const days = Math.max(1, Math.floor((endMs - startMs) / 86_400_000) + 1);
  if (days >= 365) {
    const yrs = Math.floor(days / 365);
    const rem = days % 365;
    return { days, label: `${yrs}y ${rem}d Together` };
  }
  return { days, label: `${days} ${days === 1 ? 'Day' : 'Days'} Together` };
}

export function buildCoupleProfilePayload(
  marriageId: string,
  viewerUid: string
): CoupleProfilePayload | null {
  const store = getStore();
  const marriage = store.marriages[marriageId];
  if (!marriage) return null;

  const p1 = buildPartnerSnapshot(marriage.partnerOneId);
  const p2 = buildPartnerSnapshot(marriage.partnerTwoId);
  const ring = getRingById(marriage.selectedRingId);
  const bg = resolveMarriageBackground(marriage);
  const loveProgress = computeLoveLevelProgress(marriage.lovePoints || 0);
  const wedding = marriage.weddingId ? store.weddings[marriage.weddingId] || null : null;

  const duration = computeMarriageDuration(
    marriage.marriedAt || marriage.acceptedAt,
    marriage.status === 'DIVORCED' ? marriage.divorcedAt : null
  );

  const recentGifts = store.coupleGifts
    .filter((cg) => cg.marriageId === marriage.marriageId)
    .slice(0, 60);

  const u1 = store.users[marriage.partnerOneId];
  const u2 = store.users[marriage.partnerTwoId];
  const combinedOwnedIds = new Set([
    ...(u1?.ownedRingIds || []),
    ...(u2?.ownedRingIds || []),
  ]);
  const catalog = store.ringCatalog?.length ? store.ringCatalog : DEFAULT_WEDDING_RINGS;
  const ownedRings = catalog.filter((r) => combinedOwnedIds.has(r.ringId));

  const pendingDivorce =
    store.divorces.find((d) => d.marriageId === marriage.marriageId && d.status === 'PENDING') ||
    null;

  return {
    marriage,
    wedding,
    partnerOne: p1,
    partnerTwo: p2,
    ring,
    backgroundUrl: bg.url,
    backgroundName: bg.name,
    loveProgress,
    durationDays: duration.days,
    durationLabel: duration.label,
    recentGifts,
    ownedRings,
    ringCatalog: catalog,
    defaultBackgrounds: store.marriageConfig.defaultBackgrounds.filter((b) => b.enabled),
    isViewerPartner: viewerUid === marriage.partnerOneId || viewerUid === marriage.partnerTwoId,
    pendingDivorce,
  };
}

export function buildWeddingCardSummary(wedding: WeddingRecord, viewerUid: string): WeddingCardSummary {
  const store = getStore();
  const marriage = store.marriages[wedding.marriageId];
  const room = store.rooms[wedding.roomId];
  const todayStr = new Date().toISOString().slice(0, 10);
  const isToday = wedding.weddingDate === todayStr;
  const access = canUserEnterWeddingRoom(wedding, viewerUid);

  const bgUrl =
    wedding.customBackgroundUrl ||
    marriage?.customBackgroundUrl ||
    getBackgroundPresetById(wedding.backgroundId || marriage?.backgroundId).imageUrl;

  return {
    wedding,
    marriageId: wedding.marriageId,
    partnerOne: buildPartnerSnapshot(wedding.partnerOneId),
    partnerTwo: buildPartnerSnapshot(wedding.partnerTwoId),
    ring: getRingById(wedding.selectedRingId || marriage?.selectedRingId),
    backgroundUrl: bgUrl,
    loveLevel: marriage?.loveLevel || 1,
    lovePoints: marriage?.lovePoints || 0,
    blessingPoints: marriage?.blessingPoints || 0,
    guestCount: room?.participants?.length || 0,
    canEnter: access.allowed && Boolean(room && room.status === 'OPEN'),
    isLiveNow: (wedding.status === 'LIVE' || isToday) && Boolean(room && room.status === 'OPEN'),
    isToday,
  };
}

export function getMarriageHallOverview(viewerUid: string): MarriageHallOverview {
  const store = getStore();
  const user = store.users[viewerUid];
  const myMarriageRec = getActiveOrPendingMarriageForUser(viewerUid);
  const myMarriage = myMarriageRec ? buildCoupleProfilePayload(myMarriageRec.marriageId, viewerUid) : null;

  const incomingProposals = store.marriageProposals.filter(
    (p) => p.receiverId === viewerUid && p.status === 'PENDING'
  );
  const outgoingProposals = store.marriageProposals.filter(
    (p) => p.senderId === viewerUid && p.status === 'PENDING'
  );
  const pendingDivorceRequests = store.divorces.filter(
    (d) => (d.partnerId === viewerUid || d.requesterId === viewerUid) && d.status === 'PENDING'
  );

  const todayStr = new Date().toISOString().slice(0, 10);
  const activeWeddings = Object.values(store.weddings).filter(
    (w) => w.status === 'SCHEDULED' || w.status === 'LIVE'
  );

  const todaysWeddings = activeWeddings
    .filter((w) => w.weddingDate === todayStr || w.status === 'LIVE')
    .sort((a, b) => a.weddingTime.localeCompare(b.weddingTime))
    .map((w) => buildWeddingCardSummary(w, viewerUid));

  const upcomingWeddings = activeWeddings
    .filter((w) => w.weddingDate > todayStr)
    .sort((a, b) => a.scheduledAtIso.localeCompare(b.scheduledAtIso))
    .map((w) => buildWeddingCardSummary(w, viewerUid));

  const pastMarriagesCount = Object.values(store.marriages).filter(
    (m) => m.status === 'DIVORCED' && (m.partnerOneId === viewerUid || m.partnerTwoId === viewerUid)
  ).length;

  const divorceHistory = store.divorces
    .filter((d) => d.requesterId === viewerUid || d.partnerId === viewerUid)
    .slice(0, 20);

  const activeCatalog = store.ringCatalog?.length ? store.ringCatalog : DEFAULT_WEDDING_RINGS;
  const validRingIds = new Set(activeCatalog.map((r) => r.ringId));
  return {
    config: store.marriageConfig,
    ringCatalog: activeCatalog,
    ownedRingIds: Array.isArray(user?.ownedRingIds)
      ? user.ownedRingIds.filter((id) => validRingIds.has(id))
      : [],
    myMarriage,
    incomingProposals,
    outgoingProposals,
    pendingDivorceRequests,
    todaysWeddings,
    upcomingWeddings,
    pastMarriagesCount,
    divorceHistory,
  };
}

// ============================================================================
// ADMIN PANEL MARRIAGE MANAGEMENT & CONFIGURATION
// ============================================================================
export function getAdminMarriageOverview() {
  const store = getStore();
  const marriages = Object.values(store.marriages)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((m) => ({
      ...m,
      partnerOne: buildPartnerSnapshot(m.partnerOneId),
      partnerTwo: buildPartnerSnapshot(m.partnerTwoId),
      ring: getRingById(m.selectedRingId),
    }));

  const weddings = Object.values(store.weddings)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((w) => ({
      ...w,
      partnerOne: buildPartnerSnapshot(w.partnerOneId),
      partnerTwo: buildPartnerSnapshot(w.partnerTwoId),
      guestCount: store.rooms[w.roomId]?.participants?.length || 0,
      roomStatus: store.rooms[w.roomId]?.status || 'CLOSED',
    }));

  return {
    config: store.marriageConfig,
    summary: {
      activeMarriages: marriages.filter((m) => m.status === 'ACTIVE').length,
      pendingWeddings: marriages.filter((m) => m.status === 'PENDING_WEDDING').length,
      divorcedMarriages: marriages.filter((m) => m.status === 'DIVORCED').length,
      pendingProposals: store.marriageProposals.filter((p) => p.status === 'PENDING').length,
      scheduledWeddings: weddings.filter((w) => w.status === 'SCHEDULED' || w.status === 'LIVE').length,
      activeWeddingRooms: weddings.filter((w) => w.roomStatus === 'OPEN').length,
      pendingDivorces: store.divorces.filter((d) => d.status === 'PENDING').length,
      completedDivorces: store.divorces.filter((d) => d.status === 'COMPLETED').length,
    },
    marriages: marriages.slice(0, 100),
    proposals: store.marriageProposals.slice(0, 100),
    weddings: weddings.slice(0, 100),
    divorces: store.divorces.slice(0, 100),
  };
}

export function updateAdminMarriageConfig(params: {
  input: Partial<MarriageConfig>;
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
}): MarriageConfig {
  const store = getStore();
  const current = store.marriageConfig;

  const parsePositiveInt = (val: unknown, fallback: number, label: string, allowZero = false) => {
    if (val === undefined || val === null || val === '') return fallback;
    const n = Number(val);
    if (!Number.isFinite(n) || !Number.isInteger(n) || (allowZero ? n < 0 : n < 1)) {
      throw new Error(`${label} must be a valid ${allowZero ? 'non-negative' : 'positive'} integer.`);
    }
    return n;
  };

  const minGiftCoinsToPropose = parsePositiveInt(
    params.input.minGiftCoinsToPropose,
    current.minGiftCoinsToPropose,
    'Proposal gift eligibility threshold'
  );
  const unilateralDivorceFeeCoins = parsePositiveInt(
    params.input.unilateralDivorceFeeCoins,
    current.unilateralDivorceFeeCoins,
    'Unilateral divorce fee',
    true
  );
  const coinsPerLovePoint = parsePositiveInt(
    params.input.coinsPerLovePoint,
    current.coinsPerLovePoint,
    'Coins per Love Point'
  );
  const guestCoinsPerBlessingPoint = parsePositiveInt(
    params.input.guestCoinsPerBlessingPoint,
    current.guestCoinsPerBlessingPoint,
    'Guest coins per Blessing Point'
  );

  let defaultBackgrounds = current.defaultBackgrounds;
  if (Array.isArray(params.input.defaultBackgrounds) && params.input.defaultBackgrounds.length > 0) {
    const validIds = new Set(DEFAULT_COUPLE_BACKGROUNDS.map((b) => b.id));
    const updated = current.defaultBackgrounds.map((existing) => {
      const incoming = params.input.defaultBackgrounds?.find((b) => b.id === existing.id);
      if (!incoming || !validIds.has(existing.id)) return existing;
      return {
        ...existing,
        name: String(incoming.name || existing.name).trim().slice(0, 48) || existing.name,
        enabled: typeof incoming.enabled === 'boolean' ? incoming.enabled : existing.enabled,
      };
    });
    if (!updated.some((b) => b.enabled)) {
      throw new Error('At least one default couple background must remain enabled.');
    }
    defaultBackgrounds = updated;
  }

  const nowIso = new Date().toISOString();
  store.marriageConfig = {
    minGiftCoinsToPropose,
    unilateralDivorceFeeCoins,
    coinsPerLovePoint,
    guestCoinsPerBlessingPoint,
    defaultBackgrounds,
    updatedBy: params.actorEmail,
    updatedAt: nowIso,
  };

  appendAuditLog({
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    action: 'MARRIAGE_CONFIG_UPDATED',
    targetType: 'MARRIAGE_CONFIG',
    targetId: 'global',
    details: {
      minGiftCoinsToPropose,
      unilateralDivorceFeeCoins,
      coinsPerLovePoint,
      guestCoinsPerBlessingPoint,
    },
  });

  persistStore();
  return store.marriageConfig;
}

// ============================================================================
// WEDDING ROOM BLESSINGS & CEREMONY CINEMATIC / SERVER-WIDE BANNER
// ============================================================================
const blessingCooldownByKey = new Map<string, number>();
const ceremonyCooldownByMarriage = new Map<string, number>();

export function sendWeddingBlessing(params: {
  weddingId: string;
  actorUid: string;
  message?: string;
}): {
  marriage: MarriageRecord;
  wedding: WeddingRecord;
  room: VoiceRoom | null;
  blessingPoints: number;
  blessingText: string;
} {
  const store = getStore();
  const wedding = store.weddings[params.weddingId];
  if (!wedding) {
    throw new Error('Wedding room not found.');
  }
  const marriage = store.marriages[wedding.marriageId];
  if (!marriage || marriage.status === 'DIVORCED') {
    throw new Error('This couple marriage is no longer active.');
  }
  const actor = store.users[params.actorUid];
  if (!actor) {
    throw new Error('User account not found.');
  }

  const cooldownKey = `${params.actorUid}:${wedding.weddingId}`;
  const lastMs = blessingCooldownByKey.get(cooldownKey) || 0;
  const nowMs = Date.now();
  if (nowMs - lastMs < 4000) {
    throw new Error('Please wait a few seconds before sending another blessing.');
  }
  blessingCooldownByKey.set(cooldownKey, nowMs);

  const customNote = String(params.message || '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 120);

  const p1 = buildPartnerSnapshot(marriage.partnerOneId);
  const p2 = buildPartnerSnapshot(marriage.partnerTwoId);
  const blessingText =
    customNote ||
    `Wishing ${p1.username} & ${p2.username} endless love and happiness!`;

  // Reuse the single canonical marriage.blessingPoints counter (no duplicate system)
  marriage.blessingPoints = Math.max(0, Math.floor(marriage.blessingPoints || 0)) + 1;
  marriage.updatedAt = new Date(nowMs).toISOString();

  const room = store.rooms[wedding.roomId] || null;
  if (room && room.status === 'OPEN') {
    const chatMsg = {
      id: `bless_${crypto.randomBytes(6).toString('hex')}`,
      roomId: room.id,
      senderUid: actor.uid,
      senderName: actor.username,
      senderAvatar: actor.avatarUrl,
      senderVipLevel: getEffectiveVipLevel(actor),
      senderCharmLevel: actor.charmLevel,
      senderFrameId: getSafeFrameId(actor),
      content: `💐 ${actor.username} sent a blessing: ${blessingText}`,
      type: 'ANNOUNCEMENT' as const,
      createdAt: new Date(nowMs).toISOString(),
    };
    room.messages = [...(room.messages || []).slice(-149), chatMsg];
  }

  persistStore();
  return {
    marriage,
    wedding,
    room,
    blessingPoints: marriage.blessingPoints,
    blessingText,
  };
}

export function triggerWeddingCeremony(params: {
  actorUid: string;
  weddingId?: string | null;
}): {
  banner: ServerCoupleBannerPayload;
  marriage: MarriageRecord;
  wedding: WeddingRecord | null;
} {
  const store = getStore();
  let marriage: MarriageRecord | undefined;
  let wedding: WeddingRecord | null = null;

  if (params.weddingId) {
    wedding = store.weddings[params.weddingId] || null;
    if (!wedding) {
      throw new Error('Wedding not found.');
    }
    marriage = store.marriages[wedding.marriageId];
  } else {
    marriage = Object.values(store.marriages).find(
      (m) =>
        m.status !== 'DIVORCED' &&
        (m.partnerOneId === params.actorUid || m.partnerTwoId === params.actorUid)
    );
    if (marriage?.weddingId) {
      wedding = store.weddings[marriage.weddingId] || null;
    }
  }

  if (!marriage || marriage.status === 'DIVORCED') {
    throw new Error('You need an active Couple / Marriage bond to start a Wedding Ceremony.');
  }
  if (marriage.partnerOneId !== params.actorUid && marriage.partnerTwoId !== params.actorUid) {
    throw new Error('Only the married couple can start the Wedding Ceremony.');
  }

  const nowMs = Date.now();
  const lastCeremonyMs = ceremonyCooldownByMarriage.get(marriage.marriageId) || 0;
  if (nowMs - lastCeremonyMs < 15_000) {
    throw new Error('A Wedding Ceremony just played. Please wait a few seconds before starting again.');
  }
  ceremonyCooldownByMarriage.set(marriage.marriageId, nowMs);

  const p1 = buildPartnerSnapshot(marriage.partnerOneId);
  const p2 = buildPartnerSnapshot(marriage.partnerTwoId);
  const ring = getRingById(wedding?.selectedRingId || marriage.ringId);

  // If the couple has a scheduled wedding, ensure it's marked LIVE during the ceremony
  if (wedding && wedding.status === 'SCHEDULED') {
    wedding.status = 'LIVE';
    wedding.updatedAt = new Date(nowMs).toISOString();
    persistStore();
  }

  const banner: ServerCoupleBannerPayload = {
    id: `ceremony_${crypto.randomBytes(6).toString('hex')}`,
    marriageId: marriage.marriageId,
    weddingId: wedding?.weddingId || null,
    kind: 'WEDDING_CEREMONY',
    headline: 'Royal Wedding Ceremony',
    subline: `${p1.username} & ${p2.username} are celebrating their Wedding Ceremony!`,
    partnerOneUid: p1.uid,
    partnerOneName: p1.username,
    partnerOneAvatar: p1.avatarUrl,
    partnerTwoUid: p2.uid,
    partnerTwoName: p2.username,
    partnerTwoAvatar: p2.avatarUrl,
    ringId: ring.ringId,
    ringName: ring.name,
    ring,
    createdAt: new Date(nowMs).toISOString(),
  };

  return {
    banner,
    marriage,
    wedding,
  };
}

