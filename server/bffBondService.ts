import crypto from 'crypto';
import {
  BFF_COINS_PER_BOND_POINT,
  BFF_GUARD_DAILY_CAP_POINTS,
  BFF_GUARD_INTERVAL_SECONDS,
  BFF_GUARD_POINTS_PER_INTERVAL,
  computeBffBondLevel,
  getBffTagEffectiveBondPoints,
  getBffTagPalette,
} from '../src/config/bffConfig.ts';
import { getIstDateKey } from '../src/config/dailyRewardsConfig.ts';
import type {
  BffBondActivityRecord,
  BffBondRecord,
  RivoUserRecord,
  UserSavedRelationshipTag,
} from '../src/types/rivo.ts';
import type { PersistedStore } from './store.ts';

export function buildBffPairKey(uid1: string, uid2: string): string {
  return uid1 < uid2 ? `${uid1}__${uid2}` : `${uid2}__${uid1}`;
}

export function normalizeBffTagId(tagId?: string | null): string {
  const raw = String(tagId || '')
    .trim()
    .toLowerCase()
    .replace(/^rel_/, '')
    .replace(/^tag_/, '')
    .replace(/^gift_rel_/, '');
  if (raw === 'siblings') return 'sis';
  if (raw === 'confidant') return 'confident';
  return raw || 'bestie';
}

function ensureStoreBffCollections(store: PersistedStore) {
  if (!store.bffBonds || typeof store.bffBonds !== 'object') {
    store.bffBonds = {};
  }
  if (!Array.isArray(store.bffBondActivity)) {
    store.bffBondActivity = [];
  }
  if (!store.awardedExpKeys || typeof store.awardedExpKeys !== 'object') {
    store.awardedExpKeys = {};
  }
}

export function syncBffBondToBothUsers(
  store: PersistedStore,
  bond: BffBondRecord,
  nowIso: string
): void {
  const userA = store.users[bond.uidA];
  const userB = store.users[bond.uidB];
  const level = computeBffBondLevel(bond.bondPoints).level;
  bond.level = level;

  const syncUserSide = (owner: RivoUserRecord | undefined, partner: RivoUserRecord | undefined, partnerUid: string) => {
    if (!owner) return;
    if (!Array.isArray(owner.savedRelationshipTags)) {
      owner.savedRelationshipTags = [];
    }
    const existingIdx = owner.savedRelationshipTags.findIndex(
      (t) => t.partnerUid === partnerUid
    );
    if (existingIdx >= 0) {
      const existing = owner.savedRelationshipTags[existingIdx];
      owner.savedRelationshipTags[existingIdx] = {
        ...existing,
        tagId: existing.tagId || bond.tagId,
        tagLabel: existing.tagLabel || bond.tagLabel,
        partnerName: partner?.username || existing.partnerName,
        partnerAvatar: partner?.avatarUrl ?? existing.partnerAvatar,
        giftCoinsTotal: bond.giftCoinsTotal,
        winningBid: Math.max(Number(existing.winningBid || 0), bond.giftCoinsTotal),
        bondPoints: bond.bondPoints,
        giftBondPoints: bond.giftBondPoints,
        guardBondPoints: bond.guardBondPoints,
        giftCoinRemainder: bond.giftCoinRemainder,
        guardPointsToday: bond.guardPointsToday,
        guardDateKey: bond.guardDateKey,
        tagLevel: level,
        updatedAt: nowIso,
      };
    } else if (partner) {
      owner.savedRelationshipTags.unshift({
        id: `rtag_${crypto.randomBytes(6).toString('hex')}`,
        tagId: bond.tagId,
        tagLabel: bond.tagLabel,
        customText: null,
        partnerUid,
        partnerName: partner.username,
        partnerAvatar: partner.avatarUrl || '',
        roomId: '',
        roomTitle: 'RIVO',
        winningBid: bond.giftCoinsTotal,
        giftCoinsTotal: bond.giftCoinsTotal,
        bondPoints: bond.bondPoints,
        giftBondPoints: bond.giftBondPoints,
        guardBondPoints: bond.guardBondPoints,
        giftCoinRemainder: bond.giftCoinRemainder,
        guardPointsToday: bond.guardPointsToday,
        guardDateKey: bond.guardDateKey,
        tagLevel: level,
        wonAt: bond.createdAt || nowIso,
        updatedAt: nowIso,
      });
    }
    owner.updatedAt = nowIso;
  };

  syncUserSide(userA, userB, bond.uidB);
  syncUserSide(userB, userA, bond.uidA);
}

/**
 * Finds or reconstructs an active BFF bond record from `store.bffBonds` or existing
 * `savedRelationshipTags` on either user (preserving all legacy relationships).
 */
export function getOrHydrateActiveBffBond(
  store: PersistedStore,
  uid1: string,
  uid2: string,
  nowMs = Date.now()
): BffBondRecord | null {
  if (!uid1 || !uid2 || uid1 === uid2) return null;
  ensureStoreBffCollections(store);
  const pairKey = buildBffPairKey(uid1, uid2);
  const [uidA, uidB] = uid1 < uid2 ? [uid1, uid2] : [uid2, uid1];
  const todayKey = getIstDateKey(nowMs);

  let bond = store.bffBonds![pairKey];
  if (bond) {
    if (bond.guardDateKey !== todayKey) {
      bond.guardDateKey = todayKey;
      bond.guardPointsToday = 0;
      bond.guardLastIntervalAwardedCount = 0;
      bond.guardAccumulatedSec = 0;
      bond.guardLastHeartbeatAtMs = null;
    }
    bond.level = computeBffBondLevel(bond.bondPoints).level;
    return bond;
  }

  const userA = store.users[uidA];
  const userB = store.users[uidB];
  const tagFromA = userA?.savedRelationshipTags?.find((t) => t.partnerUid === uidB);
  const tagFromB = userB?.savedRelationshipTags?.find((t) => t.partnerUid === uidA);
  const sourceTag: UserSavedRelationshipTag | undefined = tagFromA || tagFromB;
  if (!sourceTag) return null;

  const giftCoinsTotal = Math.max(
    0,
    Math.floor(
      Math.max(
        Number(tagFromA?.giftCoinsTotal ?? tagFromA?.winningBid ?? 0),
        Number(tagFromB?.giftCoinsTotal ?? tagFromB?.winningBid ?? 0)
      )
    )
  );
  const giftBondPoints = Math.floor(giftCoinsTotal / BFF_COINS_PER_BOND_POINT);
  const guardBondPoints = Math.max(
    0,
    Math.floor(
      Math.max(Number(tagFromA?.guardBondPoints ?? 0), Number(tagFromB?.guardBondPoints ?? 0))
    )
  );
  const explicitPoints = Math.max(
    Number(tagFromA?.bondPoints ?? 0),
    Number(tagFromB?.bondPoints ?? 0),
    getBffTagEffectiveBondPoints(sourceTag)
  );
  const bondPoints = Math.max(explicitPoints, giftBondPoints + guardBondPoints);
  const normalizedTagId = normalizeBffTagId(sourceTag.tagId);
  const label = sourceTag.tagLabel || getBffTagPalette(normalizedTagId).label;
  const nowIso = new Date(nowMs).toISOString();

  bond = {
    pairKey,
    uidA,
    uidB,
    tagId: normalizedTagId,
    tagLabel: label,
    bondPoints,
    giftBondPoints,
    guardBondPoints,
    giftCoinsTotal,
    giftCoinRemainder: giftCoinsTotal % BFF_COINS_PER_BOND_POINT,
    level: computeBffBondLevel(bondPoints).level,
    guardDateKey: todayKey,
    guardPointsToday: 0,
    guardAccumulatedSec: 0,
    guardLastHeartbeatAtMs: null,
    guardLastIntervalAwardedCount: 0,
    createdAt: sourceTag.wonAt || nowIso,
    updatedAt: sourceTag.updatedAt || nowIso,
  };
  store.bffBonds![pairKey] = bond;
  syncBffBondToBothUsers(store, bond, nowIso);
  return bond;
}

/**
 * Ensures a canonical BFF Bond record exists when a new tag request is accepted,
 * preserving existing points if the pair already shared a bond.
 */
export function ensureBffBondOnTagAccepted(params: {
  store: PersistedStore;
  uid1: string;
  uid2: string;
  tagId: string;
  tagLabel: string;
  coinsDelta: number;
  nowIso: string;
}): BffBondRecord {
  const { store, uid1, uid2, tagId, tagLabel, coinsDelta, nowIso } = params;
  ensureStoreBffCollections(store);
  const pairKey = buildBffPairKey(uid1, uid2);
  const [uidA, uidB] = uid1 < uid2 ? [uid1, uid2] : [uid2, uid1];
  const nowMs = new Date(nowIso).getTime() || Date.now();
  const todayKey = getIstDateKey(nowMs);
  const normalizedTagId = normalizeBffTagId(tagId);
  const safeCoins = Math.max(0, Math.floor(coinsDelta || 0));

  let bond = getOrHydrateActiveBffBond(store, uidA, uidB, nowMs);
  if (!bond) {
    const giftBondPoints = Math.floor(safeCoins / BFF_COINS_PER_BOND_POINT);
    bond = {
      pairKey,
      uidA,
      uidB,
      tagId: normalizedTagId,
      tagLabel: tagLabel || getBffTagPalette(normalizedTagId).label,
      bondPoints: giftBondPoints,
      giftBondPoints,
      guardBondPoints: 0,
      giftCoinsTotal: safeCoins,
      giftCoinRemainder: safeCoins % BFF_COINS_PER_BOND_POINT,
      level: computeBffBondLevel(giftBondPoints).level,
      guardDateKey: todayKey,
      guardPointsToday: 0,
      guardAccumulatedSec: 0,
      guardLastHeartbeatAtMs: null,
      guardLastIntervalAwardedCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.bffBonds![pairKey] = bond;
  } else {
    bond.tagId = normalizedTagId;
    bond.tagLabel = tagLabel || bond.tagLabel;
    if (safeCoins > 0) {
      bond.giftCoinsTotal += safeCoins;
      bond.giftBondPoints = Math.floor(bond.giftCoinsTotal / BFF_COINS_PER_BOND_POINT);
      bond.giftCoinRemainder = bond.giftCoinsTotal % BFF_COINS_PER_BOND_POINT;
      bond.bondPoints = bond.giftBondPoints + bond.guardBondPoints;
      bond.level = computeBffBondLevel(bond.bondPoints).level;
    }
    bond.updatedAt = nowIso;
  }

  syncBffBondToBothUsers(store, bond, nowIso);
  return bond;
}

export function removeBffBondRecord(store: PersistedStore, uid1: string, uid2: string): void {
  if (!store.bffBonds) return;
  const pairKey = buildBffPairKey(uid1, uid2);
  delete store.bffBonds[pairKey];
}

/**
 * Non-destructive startup backfill: preserves every existing relationship tag in
 * `user.savedRelationshipTags`, hydrates `store.bffBonds`, computes 10-level progress,
 * and mirrors identical tag state onto both connected users.
 */
export function backfillBffBondsIfNeeded(store: PersistedStore): boolean {
  ensureStoreBffCollections(store);
  let dirty = false;
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  for (const user of Object.values(store.users)) {
    if (!user || !user.uid || user.uid.startsWith('bot_') || !Array.isArray(user.savedRelationshipTags)) continue;
    for (const tag of user.savedRelationshipTags) {
      if (!tag?.partnerUid || tag.partnerUid === user.uid || tag.partnerUid.startsWith('bot_')) continue;
      if (!store.users[tag.partnerUid]) continue;
      const pairKey = buildBffPairKey(user.uid, tag.partnerUid);
      const existed = Boolean(store.bffBonds![pairKey]);
      const bond = getOrHydrateActiveBffBond(store, user.uid, tag.partnerUid, nowMs);
      if (bond) {
        const expectedLevel = computeBffBondLevel(bond.bondPoints).level;
        if (
          !existed ||
          tag.bondPoints !== bond.bondPoints ||
          tag.tagLevel !== expectedLevel
        ) {
          syncBffBondToBothUsers(store, bond, tag.updatedAt || nowIso);
          dirty = true;
        }
      }
    }
  }

  return dirty;
}

export interface BffGiftAwardResult {
  duplicate: boolean;
  pairKey: string;
  tagId: string;
  tagLabel: string;
  previousLevel: number;
  newLevel: number;
  pointsDelta: number;
  totalBondPoints: number;
  giftCoinsTotal: number;
  bond: BffBondRecord;
}

/**
 * Converts verified non-self COMPLETED gift coins into BFF bond points:
 * 10 gift coins = 1 bond point (remainder coins carry over cleanly).
 */
export function awardBffGiftBondPoints(params: {
  store: PersistedStore;
  sender: RivoUserRecord;
  receiver: RivoUserRecord;
  totalCoins: number;
  giftTxId: string;
  nowIso: string;
}): BffGiftAwardResult | null {
  const { store, sender, receiver, totalCoins, giftTxId, nowIso } = params;
  if (!sender?.uid || !receiver?.uid || sender.uid === receiver.uid) return null;
  const safeCoins = Math.max(0, Math.floor(Number(totalCoins) || 0));
  if (safeCoins <= 0) return null;

  ensureStoreBffCollections(store);
  const nowMs = new Date(nowIso).getTime() || Date.now();
  const bond = getOrHydrateActiveBffBond(store, sender.uid, receiver.uid, nowMs);
  if (!bond) return null;

  const idempKey = `bff_gift:${giftTxId}`;
  if (store.awardedExpKeys[idempKey]) {
    return {
      duplicate: true,
      pairKey: bond.pairKey,
      tagId: bond.tagId,
      tagLabel: bond.tagLabel,
      previousLevel: bond.level,
      newLevel: bond.level,
      pointsDelta: 0,
      totalBondPoints: bond.bondPoints,
      giftCoinsTotal: bond.giftCoinsTotal,
      bond,
    };
  }
  store.awardedExpKeys[idempKey] = nowIso;

  const previousLevel = computeBffBondLevel(bond.bondPoints).level;
  const prevGiftPoints = bond.giftBondPoints;

  bond.giftCoinsTotal += safeCoins;
  const nextGiftPoints = Math.floor(bond.giftCoinsTotal / BFF_COINS_PER_BOND_POINT);
  bond.giftCoinRemainder = bond.giftCoinsTotal % BFF_COINS_PER_BOND_POINT;
  const pointsDelta = Math.max(0, nextGiftPoints - prevGiftPoints);

  bond.giftBondPoints = nextGiftPoints;
  bond.bondPoints = bond.giftBondPoints + bond.guardBondPoints;
  const newLevel = computeBffBondLevel(bond.bondPoints).level;
  bond.level = newLevel;
  bond.updatedAt = nowIso;

  syncBffBondToBothUsers(store, bond, nowIso);

  if (pointsDelta > 0 || safeCoins > 0) {
    const entry: BffBondActivityRecord = {
      id: `bffact_${crypto.randomBytes(6).toString('hex')}`,
      pairKey: bond.pairKey,
      uidA: bond.uidA,
      uidB: bond.uidB,
      source: 'GIFT',
      pointsDelta,
      bondPointsAfter: bond.bondPoints,
      levelBefore: previousLevel,
      levelAfter: newLevel,
      coinsAmount: safeCoins,
      actorUid: sender.uid,
      partnerUid: receiver.uid,
      referenceId: giftTxId,
      description:
        pointsDelta > 0
          ? `${sender.username} gifted ${safeCoins.toLocaleString()} coins (+${pointsDelta} bond pt${pointsDelta === 1 ? '' : 's'})`
          : `${sender.username} gifted ${safeCoins.toLocaleString()} coins (saved toward next bond pt)`,
      createdAt: nowIso,
    };
    store.bffBondActivity!.unshift(entry);
    if (store.bffBondActivity!.length > 2_000) {
      store.bffBondActivity = store.bffBondActivity!.slice(0, 2_000);
    }
  }

  return {
    duplicate: false,
    pairKey: bond.pairKey,
    tagId: bond.tagId,
    tagLabel: bond.tagLabel,
    previousLevel,
    newLevel,
    pointsDelta,
    totalBondPoints: bond.bondPoints,
    giftCoinsTotal: bond.giftCoinsTotal,
    bond,
  };
}

/**
 * Reverses BFF bond points awarded by a gift transaction when that gift is refunded/cancelled.
 */
export function reverseBffGiftBondPoints(params: {
  store: PersistedStore;
  senderUid: string;
  receiverUid: string;
  refundedCoins: number;
  giftTxId: string;
  nowIso: string;
}): { reversedPoints: number; bond: BffBondRecord | null } {
  const { store, senderUid, receiverUid, refundedCoins, giftTxId, nowIso } = params;
  if (!senderUid || !receiverUid || senderUid === receiverUid) {
    return { reversedPoints: 0, bond: null };
  }
  ensureStoreBffCollections(store);
  const idempKey = `bff_gift:${giftTxId}`;
  const wasAwarded = Boolean(store.awardedExpKeys[idempKey]);
  delete store.awardedExpKeys[idempKey];

  const bond = getOrHydrateActiveBffBond(store, senderUid, receiverUid);
  if (!bond || !wasAwarded) {
    return { reversedPoints: 0, bond: bond || null };
  }

  const safeRefundCoins = Math.max(0, Math.floor(Number(refundedCoins) || 0));
  const levelBefore = computeBffBondLevel(bond.bondPoints).level;
  const pointsBefore = bond.bondPoints;

  bond.giftCoinsTotal = Math.max(0, bond.giftCoinsTotal - safeRefundCoins);
  bond.giftBondPoints = Math.floor(bond.giftCoinsTotal / BFF_COINS_PER_BOND_POINT);
  bond.giftCoinRemainder = bond.giftCoinsTotal % BFF_COINS_PER_BOND_POINT;
  bond.bondPoints = bond.giftBondPoints + bond.guardBondPoints;
  bond.level = computeBffBondLevel(bond.bondPoints).level;
  bond.updatedAt = nowIso;

  const reversedPoints = Math.max(0, pointsBefore - bond.bondPoints);
  syncBffBondToBothUsers(store, bond, nowIso);

  if (reversedPoints > 0 || safeRefundCoins > 0) {
    store.bffBondActivity!.unshift({
      id: `bffact_${crypto.randomBytes(6).toString('hex')}`,
      pairKey: bond.pairKey,
      uidA: bond.uidA,
      uidB: bond.uidB,
      source: 'REFUND_REVERSAL',
      pointsDelta: -reversedPoints,
      bondPointsAfter: bond.bondPoints,
      levelBefore,
      levelAfter: bond.level,
      coinsAmount: safeRefundCoins,
      actorUid: senderUid,
      partnerUid: receiverUid,
      referenceId: giftTxId,
      description: `Gift refund reversed ${safeRefundCoins.toLocaleString()} coins (${reversedPoints} bond pts)`,
      createdAt: nowIso,
    });
  }

  return { reversedPoints, bond };
}

export interface BffBondPairSnapshot {
  pairKey: string;
  bondBefore: BffBondRecord | null;
  awardedKeyBefore: string | undefined;
  userATagsBefore: UserSavedRelationshipTag[] | undefined;
  userBTagsBefore: UserSavedRelationshipTag[] | undefined;
}

export function snapshotPairBffState(
  store: PersistedStore,
  uid1: string,
  uid2: string,
  giftTxId: string
): BffBondPairSnapshot {
  const pairKey = buildBffPairKey(uid1, uid2);
  const [uidA, uidB] = uid1 < uid2 ? [uid1, uid2] : [uid2, uid1];
  const existing = store.bffBonds?.[pairKey];
  return {
    pairKey,
    bondBefore: existing ? { ...existing } : null,
    awardedKeyBefore: store.awardedExpKeys?.[`bff_gift:${giftTxId}`],
    userATagsBefore: store.users[uidA]?.savedRelationshipTags?.map((t) => ({ ...t })),
    userBTagsBefore: store.users[uidB]?.savedRelationshipTags?.map((t) => ({ ...t })),
  };
}

export function restorePairBffState(
  store: PersistedStore,
  snap: BffBondPairSnapshot,
  giftTxIds: string[]
): void {
  const [uidA, uidB] = snap.pairKey.split('__');
  if (store.bffBonds) {
    if (snap.bondBefore) {
      store.bffBonds[snap.pairKey] = snap.bondBefore;
    } else {
      delete store.bffBonds[snap.pairKey];
    }
  }
  if (store.awardedExpKeys) {
    for (const txId of giftTxIds) {
      delete store.awardedExpKeys[`bff_gift:${txId}`];
    }
  }
  if (store.users[uidA] && snap.userATagsBefore) {
    store.users[uidA].savedRelationshipTags = snap.userATagsBefore;
  }
  if (store.users[uidB] && snap.userBTagsBefore) {
    store.users[uidB].savedRelationshipTags = snap.userBTagsBefore;
  }
  if (Array.isArray(store.bffBondActivity)) {
    const idSet = new Set(giftTxIds);
    store.bffBondActivity = store.bffBondActivity.filter((a) => !idSet.has(a.referenceId));
  }
}

export interface MutualGuardHeartbeatOutcome {
  ok: boolean;
  verifiedTogether: boolean;
  pairKey: string;
  tagId: string;
  tagLabel: string;
  pointsAwarded: number;
  previousLevel: number;
  newLevel: number;
  bondPoints: number;
  guardPointsToday: number;
  guardDailyCapPoints: number;
  accumulatedSec: number;
  intervalSecondsRequired: number;
  dailyCapReached: boolean;
  reason?: string;
}

/**
 * Server-authoritative mutual Guard activity tracker:
 * - Verifies both BFF users are actively participating together in the same OPEN voice room.
 * - Accumulates verified elapsed wall-clock seconds (capped per heartbeat to prevent time spoofing).
 * - Awards 10 bond points per completed 10-minute interval, capped strictly at 30 guard points per day.
 */
export function recordMutualGuardHeartbeat(params: {
  store: PersistedStore;
  actorUid: string;
  partnerUid: string;
  roomId: string;
  nowMs?: number;
  maxStepSec?: number;
}): MutualGuardHeartbeatOutcome {
  const { store, actorUid, partnerUid, roomId } = params;
  const nowMs = typeof params.nowMs === 'number' && Number.isFinite(params.nowMs) ? params.nowMs : Date.now();
  const maxStepSec =
    typeof params.maxStepSec === 'number' && params.maxStepSec > 0 ? params.maxStepSec : 90;
  const nowIso = new Date(nowMs).toISOString();

  ensureStoreBffCollections(store);
  const bond = getOrHydrateActiveBffBond(store, actorUid, partnerUid, nowMs);
  if (!bond) {
    return {
      ok: false,
      verifiedTogether: false,
      pairKey: buildBffPairKey(actorUid, partnerUid),
      tagId: 'bestie',
      tagLabel: 'BFF',
      pointsAwarded: 0,
      previousLevel: 1,
      newLevel: 1,
      bondPoints: 0,
      guardPointsToday: 0,
      guardDailyCapPoints: BFF_GUARD_DAILY_CAP_POINTS,
      accumulatedSec: 0,
      intervalSecondsRequired: BFF_GUARD_INTERVAL_SECONDS,
      dailyCapReached: false,
      reason: 'NO_ACTIVE_BFF_BOND',
    };
  }

  const room = store.rooms[roomId];
  if (!room || room.status !== 'OPEN') {
    return {
      ok: false,
      verifiedTogether: false,
      pairKey: bond.pairKey,
      tagId: bond.tagId,
      tagLabel: bond.tagLabel,
      pointsAwarded: 0,
      previousLevel: bond.level,
      newLevel: bond.level,
      bondPoints: bond.bondPoints,
      guardPointsToday: bond.guardPointsToday,
      guardDailyCapPoints: BFF_GUARD_DAILY_CAP_POINTS,
      accumulatedSec: bond.guardAccumulatedSec,
      intervalSecondsRequired: BFF_GUARD_INTERVAL_SECONDS,
      dailyCapReached: bond.guardPointsToday >= BFF_GUARD_DAILY_CAP_POINTS,
      reason: 'ROOM_NOT_OPEN',
    };
  }

  const isActorPresent =
    room.participants.some((p) => p.uid === actorUid) &&
    !(room.ownerUid === actorUid && room.ownerPresent === false);
  const isPartnerPresent =
    room.participants.some((p) => p.uid === partnerUid) &&
    !(room.ownerUid === partnerUid && room.ownerPresent === false);

  if (!isActorPresent || !isPartnerPresent) {
    bond.guardLastHeartbeatAtMs = null;
    return {
      ok: true,
      verifiedTogether: false,
      pairKey: bond.pairKey,
      tagId: bond.tagId,
      tagLabel: bond.tagLabel,
      pointsAwarded: 0,
      previousLevel: bond.level,
      newLevel: bond.level,
      bondPoints: bond.bondPoints,
      guardPointsToday: bond.guardPointsToday,
      guardDailyCapPoints: BFF_GUARD_DAILY_CAP_POINTS,
      accumulatedSec: bond.guardAccumulatedSec,
      intervalSecondsRequired: BFF_GUARD_INTERVAL_SECONDS,
      dailyCapReached: bond.guardPointsToday >= BFF_GUARD_DAILY_CAP_POINTS,
      reason: 'PARTNER_NOT_IN_ROOM',
    };
  }

  const todayKey = getIstDateKey(nowMs);
  if (bond.guardDateKey !== todayKey) {
    bond.guardDateKey = todayKey;
    bond.guardPointsToday = 0;
    bond.guardLastIntervalAwardedCount = 0;
    bond.guardAccumulatedSec = 0;
    bond.guardLastHeartbeatAtMs = nowMs;
  }

  if (bond.guardPointsToday >= BFF_GUARD_DAILY_CAP_POINTS) {
    bond.guardAccumulatedSec = 0;
    bond.guardLastHeartbeatAtMs = nowMs;
    return {
      ok: true,
      verifiedTogether: true,
      pairKey: bond.pairKey,
      tagId: bond.tagId,
      tagLabel: bond.tagLabel,
      pointsAwarded: 0,
      previousLevel: bond.level,
      newLevel: bond.level,
      bondPoints: bond.bondPoints,
      guardPointsToday: bond.guardPointsToday,
      guardDailyCapPoints: BFF_GUARD_DAILY_CAP_POINTS,
      accumulatedSec: 0,
      intervalSecondsRequired: BFF_GUARD_INTERVAL_SECONDS,
      dailyCapReached: true,
      reason: 'DAILY_CAP_REACHED',
    };
  }

  const prevMs = bond.guardLastHeartbeatAtMs;
  if (typeof prevMs === 'number' && Number.isFinite(prevMs)) {
    const rawDeltaSec = Math.floor((nowMs - prevMs) / 1000);
    // Reject rapid spam (< 5s) or stale offline gaps (> maxStepSec * 2)
    if (rawDeltaSec >= 5 && rawDeltaSec <= Math.max(maxStepSec * 2, 180)) {
      const verifiedDeltaSec = Math.min(rawDeltaSec, maxStepSec);
      bond.guardAccumulatedSec += verifiedDeltaSec;
      bond.guardLastHeartbeatAtMs = nowMs;
    } else if (rawDeltaSec > Math.max(maxStepSec * 2, 180)) {
      // Stale session gap — reset baseline without awarding offline time
      bond.guardLastHeartbeatAtMs = nowMs;
    }
  } else {
    bond.guardLastHeartbeatAtMs = nowMs;
  }

  const previousLevel = computeBffBondLevel(bond.bondPoints).level;
  let pointsAwarded = 0;

  while (
    bond.guardAccumulatedSec >= BFF_GUARD_INTERVAL_SECONDS &&
    bond.guardPointsToday < BFF_GUARD_DAILY_CAP_POINTS
  ) {
    bond.guardAccumulatedSec -= BFF_GUARD_INTERVAL_SECONDS;
    const nextIntervalNumber = bond.guardLastIntervalAwardedCount + 1;
    const intervalIdempKey = `bff_guard:${bond.pairKey}:${todayKey}:${nextIntervalNumber}`;
    if (store.awardedExpKeys[intervalIdempKey]) {
      bond.guardLastIntervalAwardedCount = nextIntervalNumber;
      continue;
    }
    store.awardedExpKeys[intervalIdempKey] = nowIso;

    const remainingDailyAllowance = Math.max(0, BFF_GUARD_DAILY_CAP_POINTS - bond.guardPointsToday);
    const pts = Math.min(BFF_GUARD_POINTS_PER_INTERVAL, remainingDailyAllowance);
    if (pts <= 0) break;

    bond.guardLastIntervalAwardedCount = nextIntervalNumber;
    bond.guardPointsToday += pts;
    bond.guardBondPoints += pts;
    bond.bondPoints = bond.giftBondPoints + bond.guardBondPoints;
    bond.level = computeBffBondLevel(bond.bondPoints).level;
    bond.updatedAt = nowIso;
    pointsAwarded += pts;

    store.bffBondActivity!.unshift({
      id: `bffact_${crypto.randomBytes(6).toString('hex')}`,
      pairKey: bond.pairKey,
      uidA: bond.uidA,
      uidB: bond.uidB,
      source: 'GUARD',
      pointsDelta: pts,
      bondPointsAfter: bond.bondPoints,
      levelBefore: previousLevel,
      levelAfter: bond.level,
      actorUid,
      partnerUid,
      referenceId: intervalIdempKey,
      description: `Mutual Guard 10m completed (+${pts} bond pts · ${bond.guardPointsToday}/${BFF_GUARD_DAILY_CAP_POINTS} today)`,
      createdAt: nowIso,
    });
    if (store.bffBondActivity!.length > 2_000) {
      store.bffBondActivity = store.bffBondActivity!.slice(0, 2_000);
    }
  }

  if (bond.guardPointsToday >= BFF_GUARD_DAILY_CAP_POINTS) {
    bond.guardAccumulatedSec = 0;
  }

  if (pointsAwarded > 0) {
    syncBffBondToBothUsers(store, bond, nowIso);
  }

  return {
    ok: true,
    verifiedTogether: true,
    pairKey: bond.pairKey,
    tagId: bond.tagId,
    tagLabel: bond.tagLabel,
    pointsAwarded,
    previousLevel,
    newLevel: bond.level,
    bondPoints: bond.bondPoints,
    guardPointsToday: bond.guardPointsToday,
    guardDailyCapPoints: BFF_GUARD_DAILY_CAP_POINTS,
    accumulatedSec: bond.guardAccumulatedSec,
    intervalSecondsRequired: BFF_GUARD_INTERVAL_SECONDS,
    dailyCapReached: bond.guardPointsToday >= BFF_GUARD_DAILY_CAP_POINTS,
  };
}

export function getBffBondSummaryForPair(
  store: PersistedStore,
  uid1: string,
  uid2: string,
  nowMs = Date.now()
) {
  const bond = getOrHydrateActiveBffBond(store, uid1, uid2, nowMs);
  if (!bond) return null;
  const progress = computeBffBondLevel(bond.bondPoints);
  const activityHistory = (store.bffBondActivity || [])
    .filter((a) => a.pairKey === bond.pairKey)
    .slice(0, 25);

  return {
    pairKey: bond.pairKey,
    tagId: bond.tagId,
    tagLabel: bond.tagLabel,
    giftBondPoints: bond.giftBondPoints,
    guardBondPoints: bond.guardBondPoints,
    giftCoinsTotal: bond.giftCoinsTotal,
    giftCoinRemainder: bond.giftCoinRemainder,
    coinsToNextGiftPoint: BFF_COINS_PER_BOND_POINT - (bond.giftCoinRemainder % BFF_COINS_PER_BOND_POINT),
    guardDateKey: bond.guardDateKey,
    guardPointsToday: bond.guardPointsToday,
    guardDailyCapPoints: BFF_GUARD_DAILY_CAP_POINTS,
    guardAccumulatedSec: bond.guardAccumulatedSec,
    guardIntervalSeconds: BFF_GUARD_INTERVAL_SECONDS,
    ...progress,
    activityHistory,
  };
}
