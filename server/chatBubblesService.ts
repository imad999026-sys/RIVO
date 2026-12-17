import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  CHAT_BUBBLE_DURATIONS,
  CHAT_BUBBLE_SKINS,
  VIP_FREE_BUBBLE_MIN_LEVEL,
  getChatBubbleSkin,
  getVipFreeBubbleSkins,
  type ChatBubbleDurationDays,
  type ChatBubbleSkinConfig,
  type OwnedChatBubbleRecord,
} from '../src/config/chatBubbles';
import type { ChatBubbleGrantLogRecord, RivoUserRecord } from '../src/types/rivo';
import {
  appendAuditLog,
  getEffectiveChatBubbleId,
  getStore,
  getWallet,
  persistStore,
  sendOfficialMessage,
  syncUserActiveChatBubble,
  syncUserVipSubscriptionStatus,
} from './store';
import { getPublicDir } from './runtimePaths';

export function getAvailableChatBubbleSkins(): ChatBubbleSkinConfig[] {
  const pubDir = getPublicDir();
  return CHAT_BUBBLE_SKINS.filter((skin) => {
    const rel = skin.image.replace(/^\/+/, '');
    return fs.existsSync(path.join(pubDir, rel));
  });
}

const DAY_MS = 86_400_000;

export interface OwnedChatBubbleWithState extends OwnedChatBubbleRecord {
  isActive: boolean;
  remainingMs: number | null; // null = permanent
}

export interface ChatBubblesCatalogResponse {
  skins: readonly ChatBubbleSkinConfig[];
  ownedBubbles: OwnedChatBubbleWithState[];
  equippedBubbleId: string;
  vipActive: boolean;
  effectiveVipLevel: number;
  vipFreeMinLevel: number;
  freeVipBubbleIds: string[];
  walletBalance: number;
}

export function getChatBubblesStateForUser(
  user: RivoUserRecord,
  nowMs: number = Date.now()
): ChatBubblesCatalogResponse {
  const store = getStore();
  syncUserVipSubscriptionStatus(user, nowMs);
  syncUserActiveChatBubble(user, nowMs);

  const ownedRaw = store.userOwnedChatBubbles?.[user.uid] || [];
  const ownedBubbles: OwnedChatBubbleWithState[] = ownedRaw.map((entry) => {
    if (!entry.expiresAt) {
      return {
        ...entry,
        isActive: true,
        remainingMs: null,
      };
    }
    const expMs = new Date(entry.expiresAt).getTime();
    const remainingMs = Math.max(0, Number.isFinite(expMs) ? expMs - nowMs : 0);
    return {
      ...entry,
      isActive: remainingMs > 0,
      remainingMs,
    };
  });

  const vipActive = user.vipSubscriptionStatus === 'ACTIVE';
  const effectiveVipLevel = vipActive
    ? Math.max(1, Math.min(15, Number(user.vipLevel || 0)))
    : 0;
  const freeVipBubbleIds = getVipFreeBubbleSkins(effectiveVipLevel, vipActive).map((s) => s.id);
  const wallet = getWallet(user.uid);

  return {
    skins: getAvailableChatBubbleSkins(),
    ownedBubbles,
    equippedBubbleId: getEffectiveChatBubbleId(user, nowMs) || 'default',
    vipActive,
    effectiveVipLevel,
    vipFreeMinLevel: VIP_FREE_BUBBLE_MIN_LEVEL,
    freeVipBubbleIds,
    walletBalance: wallet.balance,
  };
}

export function purchaseChatBubble(params: {
  user: RivoUserRecord;
  bubbleId: string;
  durationDays: number;
  idempotencyKey: string;
  nowMs?: number;
}): {
  duplicate: boolean;
  skin: ChatBubbleSkinConfig;
  durationDays: ChatBubbleDurationDays;
  priceCoins: number;
  ownership: OwnedChatBubbleRecord;
  walletBalance: number;
  user: RivoUserRecord;
} {
  const store = getStore();
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const skin = getChatBubbleSkin(params.bubbleId);
  if (!skin) {
    throw new Error('Selected chat bubble skin was not found.');
  }
  const availableSkins = getAvailableChatBubbleSkins();
  if (!availableSkins.some((s) => s.id === skin.id)) {
    throw new Error('Selected chat bubble skin is currently unavailable.');
  }

  const durNum = (Number(params.durationDays) || 3) as ChatBubbleDurationDays;
  if (!CHAT_BUBBLE_DURATIONS.includes(durNum)) {
    throw new Error('Chat bubble skins are available for a 3-day duration.');
  }

  const priceCoins = Number(skin.price[durNum]);
  if (!Number.isFinite(priceCoins) || priceCoins <= 0) {
    throw new Error('Invalid price configuration for this chat bubble.');
  }

  const lockKey = `bubble_buy:${params.user.uid}:${params.idempotencyKey}`;
  if (store.usedIdempotencyKeys[lockKey]) {
    const existing = (store.userOwnedChatBubbles?.[params.user.uid] || []).find(
      (b) => b.bubbleId === skin.id
    );
    return {
      duplicate: true,
      skin,
      durationDays: durNum,
      priceCoins,
      ownership: existing || {
        bubbleId: skin.id,
        source: 'shop',
        acquiredAt: nowIso,
        expiresAt: new Date(nowMs + durNum * DAY_MS).toISOString(),
        totalPurchases: 1,
      },
      walletBalance: getWallet(params.user.uid).balance,
      user: params.user,
    };
  }

  const wallet = getWallet(params.user.uid);
  if (wallet.balance < priceCoins) {
    throw new Error(
      `Insufficient RIVO Coins. Need ${priceCoins.toLocaleString()} coins, available ${wallet.balance.toLocaleString()}.`
    );
  }

  const balanceBefore = wallet.balance;
  wallet.balance -= priceCoins;
  wallet.totalSpent += priceCoins;
  wallet.updatedAt = nowIso;

  if (!store.userOwnedChatBubbles) store.userOwnedChatBubbles = {};
  if (!Array.isArray(store.userOwnedChatBubbles[params.user.uid])) {
    store.userOwnedChatBubbles[params.user.uid] = [];
  }
  const list = store.userOwnedChatBubbles[params.user.uid];
  let ownership = list.find((b) => b.bubbleId === skin.id);
  const existingExpMs =
    ownership && ownership.expiresAt ? new Date(ownership.expiresAt).getTime() : 0;
  const baseMs =
    Number.isFinite(existingExpMs) && existingExpMs > nowMs ? existingExpMs : nowMs;
  const newExpiresAt =
    ownership && ownership.expiresAt === null
      ? null
      : new Date(baseMs + durNum * DAY_MS).toISOString();

  if (ownership) {
    ownership.acquiredAt = nowIso;
    ownership.expiresAt = newExpiresAt;
    ownership.totalPurchases = (ownership.totalPurchases || 1) + 1;
    (ownership as any).expiryNotified = false;
  } else {
    ownership = {
      bubbleId: skin.id,
      source: 'shop',
      acquiredAt: nowIso,
      expiresAt: newExpiresAt,
      totalPurchases: 1,
    };
    list.push(ownership);
  }

  // Auto-equip newly purchased bubble skin
  params.user.chatBubbleId = skin.id;
  params.user.updatedAt = nowIso;

  const txId = `tx_bbl_${crypto.randomBytes(6).toString('hex')}`;
  store.walletTransactions.unshift({
    id: txId,
    uid: params.user.uid,
    type: 'BUBBLE_PURCHASE',
    amount: -priceCoins,
    balanceBefore,
    balanceAfter: wallet.balance,
    idempotencyKey: lockKey,
    referenceId: skin.id,
    description: `Purchased Chat Bubble: ${skin.name} (${durNum} days)`,
    createdAt: nowIso,
  });

  if (Array.isArray(store.coinLedger)) {
    store.coinLedger.unshift({
      id: `led_${crypto.randomBytes(6).toString('hex')}`,
      userId: params.user.uid,
      amount: -priceCoins,
      balanceAfter: wallet.balance,
      type: 'SHOP_PURCHASE',
      source: 'CHAT_BUBBLE_SHOP',
      reference: skin.id,
      description: `Chat Bubble: ${skin.name} (${durNum} days)`,
      time: nowIso,
    });
  }

  store.usedIdempotencyKeys[lockKey] = { resultId: txId, createdAt: nowIso };
  persistStore();

  return {
    duplicate: false,
    skin,
    durationDays: durNum,
    priceCoins,
    ownership,
    walletBalance: wallet.balance,
    user: params.user,
  };
}

export function equipChatBubble(params: {
  user: RivoUserRecord;
  bubbleId: string;
  nowMs?: number;
}): { user: RivoUserRecord; equippedBubbleId: string } {
  const store = getStore();
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  syncUserVipSubscriptionStatus(params.user, nowMs);

  const requestedId = String(params.bubbleId || 'default').trim();
  if (!requestedId || requestedId === 'default' || requestedId === 'none') {
    params.user.chatBubbleId = 'default';
    params.user.updatedAt = nowIso;
    persistStore();
    return { user: params.user, equippedBubbleId: 'default' };
  }

  const skin = getChatBubbleSkin(requestedId);
  if (!skin) {
    throw new Error('Selected chat bubble skin does not exist.');
  }

  // Check active ownership (purchased or admin-granted)
  const owned = (store.userOwnedChatBubbles?.[params.user.uid] || []).find((entry) => {
    if (entry.bubbleId !== skin.id) return false;
    if (!entry.expiresAt) return true; // permanent grant
    const expMs = new Date(entry.expiresAt).getTime();
    return Number.isFinite(expMs) && expMs > nowMs;
  });

  // Check VIP free eligibility
  const vipActive = params.user.vipSubscriptionStatus === 'ACTIVE';
  const effectiveVipLevel = vipActive
    ? Math.max(1, Math.min(15, Number(params.user.vipLevel || 0)))
    : 0;
  const requiredVip = skin.minVipLevel ?? VIP_FREE_BUBBLE_MIN_LEVEL;
  const unlockedViaVip = skin.source === 'vip' && vipActive && effectiveVipLevel >= requiredVip;

  if (!owned && !unlockedViaVip) {
    if (skin.source === 'vip') {
      throw new Error(
        `${skin.name} is free for active VIP ${requiredVip}+ members. Upgrade or renew VIP to equip it.`
      );
    }
    if (skin.source === 'event') {
      throw new Error(`${skin.name} is an Event-exclusive bubble skin.`);
    }
    throw new Error(
      `Purchase ${skin.name} (from ${skin.price[3].toLocaleString()} coins for 3 days) before equipping.`
    );
  }

  params.user.chatBubbleId = skin.id;
  params.user.updatedAt = nowIso;
  persistStore();
  return { user: params.user, equippedBubbleId: skin.id };
}

export function adminGrantChatBubble(params: {
  targetUser: RivoUserRecord;
  bubbleId: string;
  durationDays: number | null; // null or 0 = permanent
  reason: string;
  grantedByUid: string;
  grantedByName: string;
  nowMs?: number;
}): {
  grant: ChatBubbleGrantLogRecord;
  ownership: OwnedChatBubbleRecord;
} {
  const store = getStore();
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const skin = getChatBubbleSkin(params.bubbleId);
  if (!skin) {
    throw new Error('Selected chat bubble skin was not found.');
  }

  const cleanReason = String(params.reason || '').trim().slice(0, 220);
  if (cleanReason.length < 3) {
    throw new Error('Please enter a short reason (at least 3 characters).');
  }

  const rawDays =
    params.durationDays === null || params.durationDays === undefined
      ? 0
      : Math.floor(Number(params.durationDays));
  if (!Number.isFinite(rawDays) || rawDays < 0 || rawDays > 365) {
    throw new Error('Duration must be 0 (permanent) or between 1 and 365 days.');
  }

  if (!store.userOwnedChatBubbles) store.userOwnedChatBubbles = {};
  if (!Array.isArray(store.userOwnedChatBubbles[params.targetUser.uid])) {
    store.userOwnedChatBubbles[params.targetUser.uid] = [];
  }

  const list = store.userOwnedChatBubbles[params.targetUser.uid];
  let ownership = list.find((b) => b.bubbleId === skin.id);

  let nextExpiresAt: string | null = null;
  if (rawDays > 0) {
    const existingExpMs =
      ownership && ownership.expiresAt ? new Date(ownership.expiresAt).getTime() : 0;
    const baseMs =
      Number.isFinite(existingExpMs) && existingExpMs > nowMs ? existingExpMs : nowMs;
    nextExpiresAt =
      ownership && ownership.expiresAt === null
        ? null
        : new Date(baseMs + rawDays * DAY_MS).toISOString();
  }

  if (ownership) {
    ownership.acquiredAt = nowIso;
    ownership.expiresAt = nextExpiresAt;
    ownership.grantedByName = params.grantedByName;
    ownership.grantReason = cleanReason;
  } else {
    ownership = {
      bubbleId: skin.id,
      source: skin.source,
      acquiredAt: nowIso,
      expiresAt: nextExpiresAt,
      grantedByName: params.grantedByName,
      grantReason: cleanReason,
    };
    list.push(ownership);
  }

  const grant: ChatBubbleGrantLogRecord = {
    id: `bgr_${crypto.randomBytes(6).toString('hex')}`,
    uid: params.targetUser.uid,
    username: params.targetUser.username,
    rivoId: params.targetUser.rivoId,
    bubbleId: skin.id,
    bubbleName: skin.name,
    durationDays: rawDays > 0 ? rawDays : null,
    expiresAt: nextExpiresAt,
    reason: cleanReason,
    grantedByUid: params.grantedByUid,
    grantedByName: params.grantedByName,
    createdAt: nowIso,
  };

  if (!Array.isArray(store.chatBubbleGrantLogs)) store.chatBubbleGrantLogs = [];
  store.chatBubbleGrantLogs.unshift(grant);
  if (store.chatBubbleGrantLogs.length > 200) {
    store.chatBubbleGrantLogs.length = 200;
  }

  appendAuditLog({
    actorUid: params.grantedByUid,
    actorEmail: store.users[params.grantedByUid]?.email || params.grantedByName,
    actorRole: 'EVENT_MANAGER',
    action: 'ADMIN_GRANT_CHAT_BUBBLE',
    targetType: 'USER',
    targetId: params.targetUser.uid,
    details: {
      bubbleId: skin.id,
      bubbleName: skin.name,
      durationDays: rawDays > 0 ? rawDays : 'PERMANENT',
      reason: cleanReason,
    },
  });

  const durationLabel = rawDays > 0 ? `for ${rawDays} days` : 'permanently';
  sendOfficialMessage({
    userId: params.targetUser.uid,
    category: 'ACHIEVEMENT',
    title: `Chat Bubble Granted: ${skin.name}`,
    body: `You were awarded the "${skin.name}" chat bubble skin ${durationLabel}! Reason: ${cleanReason}. Equip it anytime in Shop > Bubbles > My Items.`,
  });

  persistStore();
  return { grant, ownership };
}

export function listRecentAdminBubbleGrants(limit = 100): ChatBubbleGrantLogRecord[] {
  const store = getStore();
  return (store.chatBubbleGrantLogs || []).slice(0, Math.max(1, Math.min(200, limit)));
}
