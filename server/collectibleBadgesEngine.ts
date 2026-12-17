import crypto from 'crypto';
import {
  COLLECTIBLE_BADGES_CATALOG,
  EVENT_BADGE_POINTS,
  getCollectibleBadgeAssetUrl,
  type CollectibleBadgeDef,
  type CollectibleBadgeTierNumber,
} from '../src/config/collectibleBadgesConfig';
import { getEffectiveVipLevel, hasActiveVip } from '../src/config/economyConfig';
import { getIstDateKey } from '../src/config/dailyRewardsConfig';
import type {
  CollectibleBadgeLightingEvent,
  CollectibleBadgePreview,
  CollectibleBadgeProgressView,
  CollectibleBadgesMeResponse,
  CollectibleBadgeTierView,
  CollectibleEventBadgeGrant,
  UserCollectibleBadgesState,
} from '../src/types/rivo';
import {
  awardServerFreeCoins,
  getStore,
  persistStore,
  sendOfficialMessage,
} from './store';

export function getOrInitUserCollectibleBadgesState(uid: string): UserCollectibleBadgesState {
  const store = getStore();
  if (!store.userCollectibleBadges) {
    store.userCollectibleBadges = {};
  }
  if (!store.userCollectibleBadges[uid]) {
    store.userCollectibleBadges[uid] = {
      litTiers: {},
      voiceActiveDays: [],
      loginActiveDays: [],
      momentsPostedCount: 0,
      friendsCountSync: 0,
      eventBadges: [],
      unseenLightingEvents: [],
      lastEvaluatedAt: null,
    };
  }
  const st = store.userCollectibleBadges[uid];
  if (!st.litTiers || typeof st.litTiers !== 'object') st.litTiers = {};
  if (!Array.isArray(st.voiceActiveDays)) st.voiceActiveDays = [];
  if (!Array.isArray(st.loginActiveDays)) st.loginActiveDays = [];
  if (!Array.isArray(st.eventBadges)) st.eventBadges = [];
  if (!Array.isArray(st.unseenLightingEvents)) st.unseenLightingEvents = [];
  if (typeof st.momentsPostedCount !== 'number') st.momentsPostedCount = 0;
  if (typeof st.friendsCountSync !== 'number') st.friendsCountSync = 0;
  return st;
}

export function recordBadgeVoiceActiveDay(uid: string, nowMs: number = Date.now()): boolean {
  if (!uid) return false;
  const st = getOrInitUserCollectibleBadgesState(uid);
  const dayKey = getIstDateKey(nowMs);
  if (!st.voiceActiveDays.includes(dayKey)) {
    st.voiceActiveDays.push(dayKey);
    persistStore();
    return true;
  }
  return false;
}

export function recordBadgeLoginActiveDay(uid: string, nowMs: number = Date.now()): boolean {
  if (!uid) return false;
  const st = getOrInitUserCollectibleBadgesState(uid);
  const dayKey = getIstDateKey(nowMs);
  if (!st.loginActiveDays.includes(dayKey)) {
    st.loginActiveDays.push(dayKey);
    persistStore();
    return true;
  }
  return false;
}

export function recordBadgeMomentPosted(uid: string, delta = 1): number {
  const st = getOrInitUserCollectibleBadgesState(uid);
  st.momentsPostedCount = Math.max(0, Math.floor(st.momentsPostedCount || 0) + Math.max(1, Math.floor(delta)));
  persistStore();
  return st.momentsPostedCount;
}

export function syncBadgeFriendsCount(uid: string, count: number): number {
  const st = getOrInitUserCollectibleBadgesState(uid);
  const safe = Math.max(0, Math.min(50_000, Math.floor(Number(count) || 0)));
  if (safe > st.friendsCountSync) {
    st.friendsCountSync = safe;
    persistStore();
  }
  return st.friendsCountSync;
}

export function computeUserBadgeMetrics(uid: string): Record<string, number> {
  const store = getStore();
  const user = store.users[uid];
  const st = getOrInitUserCollectibleBadgesState(uid);

  // 1. Voice active days
  const voiceDaysSet = new Set<string>(st.voiceActiveDays || []);
  const voiceActiveDays = voiceDaysSet.size;

  // 2. Login days (merge tracked loginActiveDays + dailyLogin.history dates)
  const loginDaysSet = new Set<string>(st.loginActiveDays || []);
  if (Array.isArray(user?.dailyLogin?.history)) {
    for (const h of user.dailyLogin.history) {
      if (h?.dateIst) loginDaysSet.add(String(h.dateIst));
    }
  }
  if (user?.dailyLogin?.lastClaimDateIst) {
    loginDaysSet.add(String(user.dailyLogin.lastClaimDateIst));
  }
  const loginDays = loginDaysSet.size;

  // 3 & 4. Gift coins sent & gifts received
  let giftCoinsSent = 0;
  let giftsReceivedFromTx = 0;
  for (const tx of store.giftTransactions || []) {
    if (tx.status === 'REFUNDED') continue;
    if (tx.senderId === uid) {
      giftCoinsSent += Math.max(0, Number(tx.totalCoins) || 0);
    }
    if (tx.receiverId === uid) {
      giftsReceivedFromTx += Math.max(1, Number(tx.quantity) || 1);
    }
  }
  const giftsReceived = Math.max(giftsReceivedFromTx, Math.max(0, Number(user?.giftsReceivedCount) || 0));

  // 5. Friends count (unique saved BFF/relationship partners, followingCount, synced count)
  const relPartners = new Set<string>();
  for (const tag of user?.savedRelationshipTags || []) {
    if (tag?.partnerUid && tag.partnerUid !== uid) relPartners.add(tag.partnerUid);
  }
  const friendsCount = Math.max(
    relPartners.size,
    Math.max(0, Number(user?.followingCount) || 0),
    Math.max(0, Number(st.friendsCountSync) || 0)
  );

  // 6. Moments posted
  const momentsPosted = Math.max(0, Math.floor(st.momentsPostedCount || 0));

  // 7. User level
  const userLevel = Math.max(1, Math.floor(Number(user?.userLevel) || 1));

  // 8. Charm points
  const charmPoints = Math.max(0, Math.floor(Number(user?.charmPoints) || 0));

  // 9. Couple (CP) level across active marriages
  let cpLevel = 0;
  for (const m of Object.values(store.marriages || {})) {
    if (m.status === 'DIVORCED') continue;
    if (m.partnerOneId === uid || m.partnerTwoId === uid) {
      cpLevel = Math.max(cpLevel, Math.max(1, Math.floor(Number(m.loveLevel) || 1)));
    }
  }

  // 10. Family contribution (member's real recorded contribution in their RIVO Family)
  let familyContribution = 0;
  for (const fam of store.families || []) {
    const fromContrib = Math.max(0, Math.floor(Number(fam.totalContributionByUid?.[uid]) || 0));
    const fromDonations = Math.max(0, Math.floor(Number(fam.totalDonationsByUid?.[uid]) || 0));
    familyContribution += Math.max(fromContrib, fromDonations);
  }

  // 11. Own room level (highest roomLevel of rooms owned by this user)
  let ownRoomLevel = 0;
  for (const room of Object.values(store.rooms || {})) {
    if (room.ownerUid === uid) {
      ownRoomLevel = Math.max(ownRoomLevel, Math.max(1, Math.floor(Number(room.roomLevel) || 1)));
    }
  }

  // 12. Game wins per gameType
  const winsByGame: Record<string, number> = {};
  for (const m of store.gameMatches || []) {
    const won =
      m.winnerUid === uid ||
      (Array.isArray(m.winnerUids) && m.winnerUids.includes(uid));
    if (!won) continue;
    const gKey = String(m.gameType || '').toLowerCase();
    winsByGame[gKey] = (winsByGame[gKey] || 0) + 1;
  }

  const metrics: Record<string, number> = {
    voiceActiveDays,
    loginDays,
    giftCoinsSent,
    giftsReceived,
    friendsCount,
    momentsPosted,
    userLevel,
    charmPoints,
    cpLevel,
    familyContribution,
    ownRoomLevel,
  };

  for (const badge of COLLECTIBLE_BADGES_CATALOG) {
    if (badge.metric === 'gameWins' && Array.isArray(badge.gameIds)) {
      let totalWins = 0;
      for (const gid of badge.gameIds) {
        totalWins += winsByGame[gid.toLowerCase()] || 0;
      }
      metrics[`game:${badge.id}`] = totalWins;
    }
  }

  return metrics;
}

function getMetricValueForBadge(badge: CollectibleBadgeDef, metrics: Record<string, number>): number {
  if (badge.metric === 'gameWins') {
    return Math.max(0, Math.floor(metrics[`game:${badge.id}`] || 0));
  }
  return Math.max(0, Math.floor(metrics[badge.metric] || 0));
}

/**
 * Evaluates all 19 collectible badges for a user from real server data.
 * Any newly reached tier is permanently lit up (never lost), rewarded once via
 * awardServerFreeCoins (Tier 1: 20, Tier 2: 50, Tier 3: 100), logged with an
 * official message, and returned as a lighting event for the celebration UI.
 */
export function evaluateUserCollectibleBadges(
  uid: string,
  nowMs: number = Date.now()
): { newlyLit: CollectibleBadgeLightingEvent[]; state: UserCollectibleBadgesState } {
  const store = getStore();
  const user = store.users[uid];
  const st = getOrInitUserCollectibleBadgesState(uid);
  if (!user) {
    return { newlyLit: [], state: st };
  }

  const nowIso = new Date(nowMs).toISOString();
  const metrics = computeUserBadgeMetrics(uid);
  const newlyLit: CollectibleBadgeLightingEvent[] = [];
  let changed = false;

  for (const badge of COLLECTIBLE_BADGES_CATALOG) {
    const currentValue = getMetricValueForBadge(badge, metrics);
    const existingList = Array.isArray(st.litTiers[badge.id]) ? st.litTiers[badge.id] : [];
    const existingSet = new Set(existingList.map((t) => t.tier));

    for (const tierDef of badge.tiers) {
      if (currentValue >= tierDef.target && !existingSet.has(tierDef.tier)) {
        // First lighting of this tier — permanent, never lost, rewarded once!
        const idempotencyKey = `badge_lit_${uid}_${badge.id}_t${tierDef.tier}`;
        let coinsAwarded = 0;
        try {
          const rewardOutcome = awardServerFreeCoins({
            uid,
            source: `badge_tier_${badge.id}_t${tierDef.tier}`,
            requestedCoins: tierDef.rewardCoins,
            ledgerType: 'BADGE_REWARD',
            walletTxType: 'TASK_REWARD',
            referenceId: `${badge.id}:tier${tierDef.tier}`,
            idempotencyKey,
            description: `Lit up ${badge.name}, Tier ${tierDef.tier} (${tierDef.label})`,
            throwOnCapReached: false,
            nowMs,
          });
          coinsAwarded = rewardOutcome.coinsAwarded;
        } catch {
          coinsAwarded = 0;
        }

        const record = {
          tier: tierDef.tier,
          litAt: nowIso,
          rewardCoins: coinsAwarded,
        };
        if (!Array.isArray(st.litTiers[badge.id])) {
          st.litTiers[badge.id] = [];
        }
        st.litTiers[badge.id].push(record);
        st.litTiers[badge.id].sort((a, b) => a.tier - b.tier);
        existingSet.add(tierDef.tier);

        const messageText = `You lit up ${badge.name}, Tier ${tierDef.tier}`;
        sendOfficialMessage({
          userId: uid,
          title: 'Badge Lit Up!',
          body:
            coinsAwarded > 0
              ? `${messageText}! You earned +${coinsAwarded} RIVO Coins and +${tierDef.points} Badge Points.`
              : `${messageText}! You earned +${tierDef.points} Badge Points.`,
          category: 'ACHIEVEMENT',
          referenceId: `${badge.id}:t${tierDef.tier}`,
        });

        const evt: CollectibleBadgeLightingEvent = {
          id: `blit_${crypto.randomBytes(6).toString('hex')}`,
          badgeId: badge.id,
          badgeName: badge.name,
          tier: tierDef.tier,
          isEventBadge: false,
          iconKey: badge.iconKey,
          accentHex: badge.accentHex,
          rewardCoins: coinsAwarded,
          points: tierDef.points,
          litAt: nowIso,
          message: messageText,
        };
        st.unseenLightingEvents.unshift(evt);
        if (st.unseenLightingEvents.length > 30) {
          st.unseenLightingEvents.length = 30;
        }
        newlyLit.push(evt);
        changed = true;
      }
    }
  }

  st.lastEvaluatedAt = nowIso;
  if (changed) {
    persistStore();
  }
  return { newlyLit, state: st };
}

export function acknowledgeCollectibleBadgeCelebrations(uid: string, eventIds?: string[]): void {
  const st = getOrInitUserCollectibleBadgesState(uid);
  if (!st.unseenLightingEvents.length) return;
  if (Array.isArray(eventIds) && eventIds.length > 0) {
    const idSet = new Set(eventIds);
    st.unseenLightingEvents = st.unseenLightingEvents.filter((e) => !idSet.has(e.id));
  } else {
    st.unseenLightingEvents = [];
  }
  persistStore();
}

export function validateSafeBadgeImageUrl(rawUrl?: string | null): string | null {
  if (rawUrl === undefined || rawUrl === null) return null;
  const trimmed = String(rawUrl).trim();
  if (!trimmed) return null;
  if (trimmed.length > 600) {
    throw new Error('Badge image URL is too long (max 600 characters).');
  }
  // Allow clean app-hosted asset paths under /assets/
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.includes('..') || trimmed.includes('\\')) {
      throw new Error('Badge image path must be a safe /assets/ or uploaded media path.');
    }
    if (!/^\/(?:assets|api\/media\/badge-art)\/[a-zA-Z0-9._\-\/]+$/.test(trimmed)) {
      throw new Error('Relative badge image paths must live under /assets/ or /api/media/badge-art/.');
    }
    return trimmed;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Badge image URL must be a valid https:// URL or /assets/ path.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('External badge image URLs must use https://.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    throw new Error('Badge image URL cannot point to a private or local address.');
  }
  return parsed.toString();
}

export function grantAdminEventBadge(params: {
  targetUid: string;
  name: string;
  imageUrl?: string | null;
  eventDate: string;
  reason: string;
  grantedByUid: string;
  grantedByName: string;
}): { grant: CollectibleEventBadgeGrant; lightingEvent: CollectibleBadgeLightingEvent } {
  const store = getStore();
  const targetUser = store.users[params.targetUid];
  if (!targetUser) {
    throw new Error('Target user not found.');
  }
  const cleanName = String(params.name || '').trim().slice(0, 48);
  if (cleanName.length < 2) {
    throw new Error('Event badge name must be at least 2 characters.');
  }
  const cleanReason = String(params.reason || '').trim().slice(0, 220);
  if (cleanReason.length < 3) {
    throw new Error('Please provide a short reason for granting this event badge.');
  }
  const cleanDate =
    String(params.eventDate || '').trim().slice(0, 32) || getIstDateKey(Date.now());
  const cleanImg = validateSafeBadgeImageUrl(params.imageUrl);

  const nowIso = new Date().toISOString();
  const slug = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28) || 'event_badge';
  const grantId = `evb_${crypto.randomBytes(6).toString('hex')}`;
  const grant: CollectibleEventBadgeGrant = {
    id: grantId,
    badgeId: `event_${slug}`,
    uid: targetUser.uid,
    username: targetUser.username,
    rivoId: targetUser.rivoId,
    name: cleanName,
    imageUrl: cleanImg,
    eventDate: cleanDate,
    reason: cleanReason,
    points: EVENT_BADGE_POINTS,
    grantedAt: nowIso,
    grantedByUid: params.grantedByUid,
    grantedByName: params.grantedByName,
  };

  const st = getOrInitUserCollectibleBadgesState(targetUser.uid);
  st.eventBadges.unshift(grant);

  if (!Array.isArray(store.collectibleEventBadgeGrants)) {
    store.collectibleEventBadgeGrants = [];
  }
  store.collectibleEventBadgeGrants.unshift(grant);
  if (store.collectibleEventBadgeGrants.length > 2000) {
    store.collectibleEventBadgeGrants.length = 2000;
  }

  const messageText = `You received the ${cleanName} event badge`;
  sendOfficialMessage({
    userId: targetUser.uid,
    title: 'Event Badge Granted!',
    body: `${messageText} (${cleanDate}). Reason: ${cleanReason}`,
    category: 'ACHIEVEMENT',
    referenceId: grant.id,
  });

  const lightingEvent: CollectibleBadgeLightingEvent = {
    id: `blit_${crypto.randomBytes(6).toString('hex')}`,
    badgeId: grant.badgeId,
    badgeName: grant.name,
    tier: 3,
    isEventBadge: true,
    imageUrl: grant.imageUrl,
    iconKey: 'event',
    accentHex: '#F5C451',
    rewardCoins: 0,
    points: grant.points,
    litAt: nowIso,
    message: messageText,
  };
  st.unseenLightingEvents.unshift(lightingEvent);
  if (st.unseenLightingEvents.length > 30) {
    st.unseenLightingEvents.length = 30;
  }

  store.auditLogs.unshift({
    id: `aud_${crypto.randomBytes(5).toString('hex')}`,
    actorUid: params.grantedByUid,
    actorEmail: store.users[params.grantedByUid]?.email || '',
    actorRole: store.users[params.grantedByUid]?.adminRole || 'SUPER_ADMIN',
    action: 'GRANT_EVENT_BADGE',
    targetType: 'USER',
    targetId: targetUser.uid,
    details: {
      badgeName: cleanName,
      eventDate: cleanDate,
      targetUsername: targetUser.username,
      targetRivoId: targetUser.rivoId,
      reason: cleanReason,
    },
    createdAt: nowIso,
  });

  persistStore();
  return { grant, lightingEvent };
}

export function listRecentAdminEventBadgeGrants(limit = 100): CollectibleEventBadgeGrant[] {
  const store = getStore();
  return (store.collectibleEventBadgeGrants || []).slice(0, limit);
}

export function buildCollectibleBadgesMeResponse(
  uid: string,
  options: { evaluateNow?: boolean } = { evaluateNow: true }
): CollectibleBadgesMeResponse {
  const store = getStore();
  const user = store.users[uid];
  if (!user) {
    throw new Error('User not found.');
  }

  if (options.evaluateNow !== false) {
    evaluateUserCollectibleBadges(uid);
  }

  const st = getOrInitUserCollectibleBadgesState(uid);
  const metrics = computeUserBadgeMetrics(uid);

  let totalLitBadgesCount = 0;
  let totalLitTiersCount = 0;
  let totalBadgePoints = 0;
  const previewCandidates: CollectibleBadgePreview[] = [];

  const badges: CollectibleBadgeProgressView[] = COLLECTIBLE_BADGES_CATALOG.map((def) => {
    const currentValue = getMetricValueForBadge(def, metrics);
    const litRecords = Array.isArray(st.litTiers[def.id]) ? st.litTiers[def.id] : [];
    const litByTier = new Map<number, { litAt: string; rewardCoins: number }>(
      litRecords.map((r) => [r.tier, { litAt: r.litAt, rewardCoins: r.rewardCoins }])
    );

    let highestLitTier: 0 | 1 | 2 | 3 = 0;
    let latestLitAt: string | null = null;
    let earnedPoints = 0;

    const tiers = def.tiers.map((tDef) => {
      const lit = litByTier.get(tDef.tier);
      const isLit = Boolean(lit);
      if (isLit) {
        if (tDef.tier > highestLitTier) highestLitTier = tDef.tier;
        if (lit?.litAt && (!latestLitAt || lit.litAt > latestLitAt)) {
          latestLitAt = lit.litAt;
        }
        earnedPoints += tDef.points;
        totalLitTiersCount += 1;
      }
      const view: CollectibleBadgeTierView = {
        tier: tDef.tier,
        label: tDef.label,
        target: tDef.target,
        rewardCoins: tDef.rewardCoins,
        points: tDef.points,
        description: tDef.description,
        isLit,
        litAt: lit?.litAt || null,
        assetUrl: getCollectibleBadgeAssetUrl(def.id, tDef.tier),
      };
      return view;
    }) as [CollectibleBadgeTierView, CollectibleBadgeTierView, CollectibleBadgeTierView];

    const isLit = highestLitTier > 0;
    if (isLit) {
      totalLitBadgesCount += 1;
      previewCandidates.push({
        id: def.id,
        name: def.name,
        tier: highestLitTier as CollectibleBadgeTierNumber,
        isEventBadge: false,
        iconKey: def.iconKey,
        accentHex: def.accentHex,
        imageUrl: getCollectibleBadgeAssetUrl(def.id, highestLitTier as CollectibleBadgeTierNumber),
        litAt: latestLitAt || new Date(0).toISOString(),
      });
    }
    totalBadgePoints += earnedPoints;

    const nextTierDef = tiers.find((t) => !t.isLit) || null;
    const nextTier = nextTierDef ? nextTierDef.tier : null;
    const nextTarget = nextTierDef ? nextTierDef.target : null;
    const remainingToNext = nextTarget !== null ? Math.max(0, nextTarget - currentValue) : 0;
    const progressPercent =
      nextTarget !== null && nextTarget > 0
        ? Math.min(100, Math.round((Math.min(currentValue, nextTarget) / nextTarget) * 100))
        : 100;

    return {
      id: def.id,
      name: def.name,
      category: def.category,
      section: def.section,
      unitLabel: def.unitLabel,
      iconKey: def.iconKey,
      accentHex: def.accentHex,
      currentValue,
      highestLitTier,
      isLit,
      latestLitAt,
      nextTier,
      nextTarget,
      remainingToNext,
      progressPercent,
      earnedPoints,
      tiers,
    };
  });

  const eventBadges = [...(st.eventBadges || [])];
  for (const ev of eventBadges) {
    totalLitBadgesCount += 1;
    totalLitTiersCount += 1;
    totalBadgePoints += Math.max(0, Number(ev.points) || EVENT_BADGE_POINTS);
    previewCandidates.push({
      id: ev.badgeId,
      name: ev.name,
      tier: 3,
      isEventBadge: true,
      iconKey: 'event',
      accentHex: '#F5C451',
      imageUrl: ev.imageUrl || getCollectibleBadgeAssetUrl(ev.badgeId, 3),
      litAt: ev.grantedAt,
    });
  }

  previewCandidates.sort((a, b) => (b.litAt || '').localeCompare(a.litAt || ''));

  return {
    user: {
      uid: user.uid,
      rivoId: user.rivoId,
      username: user.username,
      avatarUrl: user.avatarUrl || '',
      frameId: user.frameId || null,
      vipLevel: hasActiveVip(user) ? getEffectiveVipLevel(user) : 0,
    },
    totalLitBadgesCount,
    totalLitTiersCount,
    totalBadgePoints,
    latestLitBadges: previewCandidates.slice(0, 3),
    badges,
    eventBadges,
    unseenLightingEvents: [...(st.unseenLightingEvents || [])],
  };
}

let lastDailyBadgeJobDateKey: string | null = null;

/**
 * Daily background job (and on-demand sweep) evaluating all users' collectible badges.
 * Returns a map of uid -> newly lit events so server.ts can broadcast real-time notifications.
 */
export function runDailyCollectibleBadgeJob(
  options: { force?: boolean; nowMs?: number } = {}
): { ran: boolean; dateKey: string; litByUid: Record<string, CollectibleBadgeLightingEvent[]> } {
  const nowMs = options.nowMs ?? Date.now();
  const dateKey = getIstDateKey(nowMs);
  if (!options.force && lastDailyBadgeJobDateKey === dateKey) {
    return { ran: false, dateKey, litByUid: {} };
  }
  lastDailyBadgeJobDateKey = dateKey;

  const store = getStore();
  const litByUid: Record<string, CollectibleBadgeLightingEvent[]> = {};
  for (const uid of Object.keys(store.users || {})) {
    try {
      const { newlyLit } = evaluateUserCollectibleBadges(uid, nowMs);
      if (newlyLit.length > 0) {
        litByUid[uid] = newlyLit;
      }
    } catch {
      // Non-blocking per-user evaluation
    }
  }
  return { ran: true, dateKey, litByUid };
}
