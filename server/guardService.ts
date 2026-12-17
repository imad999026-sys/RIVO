import crypto from 'crypto';
import {
  getEffectiveVipLevel,
  getSafeFrameId,
  getSafeNameColor,
} from '../src/config/economyConfig.ts';
import type {
  GuardLedgerRecord,
  GuardPageResponse,
  GuardPairRecord,
  GuardRankingEntry,
  RivoUserRecord,
} from '../src/types/rivo.ts';
import type { PersistedStore } from './store.ts';

export const ANONYMOUS_GUARD_NAME = 'Anonymous guard';

export function buildGuardPairKey(receiverUid: string, senderUid: string): string {
  return `${receiverUid}::${senderUid}`;
}

export interface GuardAwardResult {
  guardDelta: number;
  guardPointsBefore: number;
  guardPointsAfter: number;
  pairKey: string | null;
  ledgerEntry: GuardLedgerRecord | null;
  skippedReason?: 'SELF_GIFT' | 'ZERO_CHARM';
}

/**
 * Records Guard points for a (sender -> receiver) pair inside the gift transaction.
 * Rules:
 * - Guard points of A for B = total CHARM that B received from A's gifts (e.g. 20 charm = 20 guard).
 * - Counts whether A follows B or not.
 * - Self-gifts (sender === receiver) award 0 guard points.
 * - Strictly monotonic: per-pair guard points never decrease.
 */
export function recordGuardPointsFromGift(params: {
  store: PersistedStore;
  senderUid: string;
  receiverUid: string;
  charmAwarded: number;
  quantity?: number;
  giftTxId: string;
  nowIso: string;
}): GuardAwardResult {
  const { store, senderUid, receiverUid, giftTxId, nowIso } = params;
  const charmDelta = Math.max(0, Math.floor(Number(params.charmAwarded) || 0));
  const qty = Math.max(1, Math.floor(Number(params.quantity) || 1));

  if (!senderUid || !receiverUid || senderUid === receiverUid) {
    return {
      guardDelta: 0,
      guardPointsBefore: 0,
      guardPointsAfter: 0,
      pairKey: null,
      ledgerEntry: null,
      skippedReason: 'SELF_GIFT',
    };
  }

  if (charmDelta <= 0) {
    const existing = store.guardPairs?.[buildGuardPairKey(receiverUid, senderUid)];
    const pts = existing?.guardPoints ?? 0;
    return {
      guardDelta: 0,
      guardPointsBefore: pts,
      guardPointsAfter: pts,
      pairKey: buildGuardPairKey(receiverUid, senderUid),
      ledgerEntry: null,
      skippedReason: 'ZERO_CHARM',
    };
  }

  if (!store.guardPairs || typeof store.guardPairs !== 'object') {
    store.guardPairs = {};
  }
  if (!Array.isArray(store.guardLedger)) {
    store.guardLedger = [];
  }

  const pairKey = buildGuardPairKey(receiverUid, senderUid);
  const existing = store.guardPairs[pairKey];
  const guardPointsBefore = Math.max(0, Math.floor(existing?.guardPoints ?? 0));
  const guardPointsAfter = guardPointsBefore + charmDelta;

  store.guardPairs[pairKey] = {
    receiverUid,
    senderUid,
    guardPoints: guardPointsAfter,
    giftCount: Math.max(0, Math.floor(existing?.giftCount ?? 0)) + qty,
    firstGiftedAt: existing?.firstGiftedAt || nowIso,
    lastUpdatedAt: nowIso,
  };

  const ledgerEntry: GuardLedgerRecord = {
    id: `grd_${crypto.randomBytes(6).toString('hex')}`,
    receiverUid,
    senderUid,
    charmDelta,
    guardDelta: charmDelta,
    guardPointsBefore,
    guardPointsAfter,
    giftTxId,
    createdAt: nowIso,
  };

  store.guardLedger.unshift(ledgerEntry);
  if (store.guardLedger.length > 10_000) {
    store.guardLedger = store.guardLedger.slice(0, 10_000);
  }

  return {
    guardDelta: charmDelta,
    guardPointsBefore,
    guardPointsAfter,
    pairKey,
    ledgerEntry,
  };
}

/**
 * One-time backfill from existing giftTransactions when guardPairs hasn't been initialized yet.
 * Processes chronologically so tie-breaker timestamps reflect actual first/last gift times.
 */
export function backfillGuardPairsIfNeeded(store: PersistedStore): boolean {
  if (store.guardPairs && Object.keys(store.guardPairs).length > 0) {
    return false;
  }
  if (!store.guardPairs || typeof store.guardPairs !== 'object') {
    store.guardPairs = {};
  }
  if (!Array.isArray(store.guardLedger)) {
    store.guardLedger = [];
  }

  const eligible = (store.giftTransactions || [])
    .filter(
      (tx) =>
        tx &&
        tx.status !== 'REFUNDED' &&
        tx.senderId &&
        tx.receiverId &&
        tx.senderId !== tx.receiverId &&
        Number(tx.charmAwarded || 0) > 0
    )
    .slice()
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));

  if (eligible.length === 0) {
    return false;
  }

  for (const tx of eligible) {
    const charmDelta = Math.max(0, Math.floor(Number(tx.charmAwarded) || 0));
    if (charmDelta <= 0) continue;
    const pairKey = buildGuardPairKey(tx.receiverId, tx.senderId);
    const prev = store.guardPairs[pairKey];
    const ts = tx.createdAt || new Date().toISOString();
    store.guardPairs[pairKey] = {
      receiverUid: tx.receiverId,
      senderUid: tx.senderId,
      guardPoints: (prev?.guardPoints ?? 0) + charmDelta,
      giftCount: (prev?.giftCount ?? 0) + Math.max(1, Math.floor(Number(tx.quantity) || 1)),
      firstGiftedAt: prev?.firstGiftedAt || ts,
      lastUpdatedAt: ts,
    };
  }
  return Object.keys(store.guardPairs).length > 0;
}

export function getGuardPointsForPair(
  store: PersistedStore,
  receiverUid: string,
  senderUid: string
): number {
  if (!receiverUid || !senderUid || receiverUid === senderUid) return 0;
  const pair = store.guardPairs?.[buildGuardPairKey(receiverUid, senderUid)];
  return Math.max(0, Math.floor(pair?.guardPoints ?? 0));
}

function sortGuardPairsDeterministic(pairs: GuardPairRecord[]): GuardPairRecord[] {
  return pairs.slice().sort((a, b) => {
    if (b.guardPoints !== a.guardPoints) {
      return b.guardPoints - a.guardPoints;
    }
    // Deterministic tie-breaker: who reached the tied score earlier ranks higher
    const lastCmp = String(a.lastUpdatedAt || '').localeCompare(String(b.lastUpdatedAt || ''));
    if (lastCmp !== 0) return lastCmp;
    const firstCmp = String(a.firstGiftedAt || '').localeCompare(String(b.firstGiftedAt || ''));
    if (firstCmp !== 0) return firstCmp;
    return a.senderUid.localeCompare(b.senderUid);
  });
}

function serializeGuardRankingEntry(
  pair: GuardPairRecord,
  rank: number,
  sender: RivoUserRecord | undefined
): GuardRankingEntry {
  const isAnonymous = sender?.privacyShowInGuardRankings === false;
  if (isAnonymous) {
    return {
      entryKey: `anon_guard_${rank}`,
      rank,
      uid: null,
      username: ANONYMOUS_GUARD_NAME,
      avatarUrl: '',
      frameId: 'default',
      vipLevel: 0,
      nameColor: '#FFFFFF',
      isAnonymous: true,
      guardPoints: pair.guardPoints,
      giftCount: pair.giftCount,
      lastUpdatedAt: pair.lastUpdatedAt,
    };
  }

  const effectiveVip = sender ? getEffectiveVipLevel(sender) : 0;
  return {
    entryKey: pair.senderUid,
    rank,
    uid: pair.senderUid,
    username: sender?.username || 'RIVO Member',
    avatarUrl: sender?.avatarUrl || '',
    frameId: sender ? getSafeFrameId(sender) : 'default',
    vipLevel: effectiveVip,
    nameColor: (sender ? getSafeNameColor(sender) : null) || '#FFFFFF',
    isAnonymous: false,
    guardPoints: pair.guardPoints,
    giftCount: pair.giftCount,
    lastUpdatedAt: pair.lastUpdatedAt,
  };
}

/**
 * Returns full Guard Page data for `targetUid` viewed by `viewerUid`:
 * - Podium `topThree` (ranks 1..3)
 * - Paginated list `entries` starting at rank 4 (`offset` = 0 -> ranks 4..13, limit = 10)
 * - Viewer's own `myGuardPoints` & `myRank` for `targetUid`
 * - Respects each guard's `privacyShowInGuardRankings` setting ("Anonymous guard")
 */
export function buildGuardPageResponse(params: {
  store: PersistedStore;
  target: RivoUserRecord;
  viewer: RivoUserRecord;
  offset?: number;
  limit?: number;
}): GuardPageResponse {
  const { store, target, viewer } = params;
  const safeOffset = Math.max(0, Math.floor(Number(params.offset) || 0));
  const safeLimit = Math.max(1, Math.min(50, Math.floor(Number(params.limit) || 10)));

  const rawPairs = Object.values(store.guardPairs || {}).filter(
    (p) =>
      p &&
      p.receiverUid === target.uid &&
      p.senderUid !== target.uid &&
      p.guardPoints > 0
  );

  const sorted = sortGuardPairsDeterministic(rawPairs);
  const totalGuards = sorted.length;
  const totalGuardPoints = sorted.reduce((sum, p) => sum + p.guardPoints, 0);

  const isOwnPage = viewer.uid === target.uid;
  const viewerIdx = isOwnPage ? -1 : sorted.findIndex((p) => p.senderUid === viewer.uid);
  const myRank = viewerIdx >= 0 ? viewerIdx + 1 : null;
  const myGuardPoints = isOwnPage
    ? 0
    : viewerIdx >= 0
      ? sorted[viewerIdx].guardPoints
      : getGuardPointsForPair(store, target.uid, viewer.uid);

  const topThree = sorted
    .slice(0, 3)
    .map((pair, idx) => serializeGuardRankingEntry(pair, idx + 1, store.users[pair.senderUid]));

  const listStartIdx = 3 + safeOffset;
  const listSlice = sorted.slice(listStartIdx, listStartIdx + safeLimit);
  const entries = listSlice.map((pair, idx) =>
    serializeGuardRankingEntry(pair, listStartIdx + idx + 1, store.users[pair.senderUid])
  );

  const hasMore = listStartIdx + entries.length < totalGuards;
  const nextOffset = safeOffset + entries.length;

  return {
    target: {
      uid: target.uid,
      rivoId: target.rivoId,
      username: target.username,
      avatarUrl: target.avatarUrl || '',
      frameId: getSafeFrameId(target),
      vipLevel: getEffectiveVipLevel(target),
      nameColor: getSafeNameColor(target) || '#FFFFFF',
    },
    viewer: {
      uid: viewer.uid,
      username: viewer.username,
      avatarUrl: viewer.avatarUrl || '',
      frameId: getSafeFrameId(viewer),
      vipLevel: getEffectiveVipLevel(viewer),
      nameColor: getSafeNameColor(viewer) || '#FFFFFF',
    },
    isOwnPage,
    myGuardPoints,
    myRank,
    totalGuards,
    totalGuardPoints,
    topThree,
    entries,
    offset: safeOffset,
    limit: safeLimit,
    hasMore,
    nextOffset,
  };
}

/**
 * Compact top-N summary for the Profile "Guard" row (top 3 avatars + counts).
 */
export function buildTopGuardsSummaryForProfile(
  store: PersistedStore,
  targetUid: string,
  maxCount = 10
): {
  topGuards: {
    uid: string | null;
    entryKey: string;
    rank: number;
    rivoId: string;
    username: string;
    avatarUrl: string;
    frameId: string;
    vipLevel: number;
    nameColor: string;
    isAnonymous: boolean;
    guardPoints: number;
    totalCoins: number;
    giftCount: number;
  }[];
  totalGuardsCount: number;
  totalGuardPointsForProfile: number;
} {
  const rawPairs = Object.values(store.guardPairs || {}).filter(
    (p) =>
      p &&
      p.receiverUid === targetUid &&
      p.senderUid !== targetUid &&
      p.guardPoints > 0
  );
  const sorted = sortGuardPairsDeterministic(rawPairs);
  const totalGuardPointsForProfile = sorted.reduce((sum, p) => sum + p.guardPoints, 0);

  const topGuards = sorted.slice(0, maxCount).map((pair, idx) => {
    const sender = store.users[pair.senderUid];
    const entry = serializeGuardRankingEntry(pair, idx + 1, sender);
    return {
      uid: entry.uid,
      entryKey: entry.entryKey,
      rank: entry.rank,
      rivoId: entry.isAnonymous ? '' : sender?.rivoId || 'RV-000000',
      username: entry.username,
      avatarUrl: entry.avatarUrl,
      frameId: entry.frameId,
      vipLevel: entry.vipLevel,
      nameColor: entry.nameColor,
      isAnonymous: entry.isAnonymous,
      guardPoints: entry.guardPoints,
      totalCoins: entry.guardPoints,
      giftCount: entry.giftCount,
    };
  });

  return {
    topGuards,
    totalGuardsCount: sorted.length,
    totalGuardPointsForProfile,
  };
}
