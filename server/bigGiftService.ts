import crypto from 'crypto';
import {
  BIG_GIFT_CONFIG,
  type GlobalGiftNotificationRecord,
} from '../src/config/bigGiftConfig.ts';
import type { GiftItem, RivoUserRecord, VoiceRoom } from '../src/types/rivo.ts';
import type { PersistedStore } from './store.ts';

const senderNotificationTimestamps = new Map<string, number[]>();
const customMessageRateLog = new Map<string, number[]>();

const PROFANITY_REGEX =
  /\b(fuck|fucking|fucked|fucker|shit|shitty|bitch|asshole|bastard|cunt|dick|cock|pussy|whore|slut|motherfucker|nigger|faggot|retard|madarchod|behenchod|bhosdike|chutiya|gandu|harami|randi|kamina|bc|mc)\b/i;

const LINK_REGEX =
  /(https?:\/\/|www\.|[a-z0-9-]+\.(com|net|org|io|in|co|gg|me|tv|xyz|app|dev|ly|site|online|info|biz|uk|us|ru|cn)(\/|\b)|t\.me\/|wa\.me\/|discord\.gg\/|instagram\.com|telegram\.me|snapchat\.com|youtu\.be)/i;

// Matches phone numbers with 7+ digits (optionally with +, spaces, dashes, dots, or parentheses)
const PHONE_REGEX = /(?:\+?\d[\d\s\-().]{6,}\d)/;

export interface FilteredBigGiftMessageResult {
  message: string | null;
  blocked: boolean;
  reason?: 'PROFANITY' | 'LINK_NOT_ALLOWED' | 'PHONE_NOT_ALLOWED' | 'MESSAGE_RATE_LIMITED';
}

/**
 * Filters optional big-gift messages (max 30 chars): blocks profanity, links, phone numbers,
 * and excessive message bursts. NEVER throws — when blocked, the gift still sends without a message.
 */
export function filterBigGiftMessage(
  raw: unknown,
  senderUid: string,
  nowMs: number = Date.now()
): FilteredBigGiftMessageResult {
  if (typeof raw !== 'string') {
    return { message: null, blocked: false };
  }
  const normalized = raw.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!normalized) {
    return { message: null, blocked: false };
  }

  const trimmed = normalized.slice(0, BIG_GIFT_CONFIG.customMessageMaxChars);

  if (PROFANITY_REGEX.test(trimmed)) {
    return { message: null, blocked: true, reason: 'PROFANITY' };
  }
  if (LINK_REGEX.test(trimmed)) {
    return { message: null, blocked: true, reason: 'LINK_NOT_ALLOWED' };
  }
  // Check digit count inside any phone-like match (7+ digits indicates a phone number)
  const phoneMatch = trimmed.match(PHONE_REGEX);
  if (phoneMatch && phoneMatch[0].replace(/\D/g, '').length >= 7) {
    return { message: null, blocked: true, reason: 'PHONE_NOT_ALLOWED' };
  }

  // Server-side message rate limit: max 5 custom messages per 60 seconds per sender
  const windowStart = nowMs - 60_000;
  const recent = (customMessageRateLog.get(senderUid) || []).filter((ts) => ts > windowStart);
  if (recent.length >= 5) {
    customMessageRateLog.set(senderUid, recent);
    return { message: null, blocked: true, reason: 'MESSAGE_RATE_LIMITED' };
  }
  recent.push(nowMs);
  customMessageRateLog.set(senderUid, recent);

  return { message: trimmed, blocked: false };
}

export type BigGiftSkipReason =
  | 'UNIT_PRICE_BELOW_THRESHOLD'
  | 'SENDER_RATE_LIMITED'
  | 'DUPLICATE_TRANSACTION';

export interface BigGiftEvaluationResult {
  action: 'CREATED' | 'UPDATED' | 'SKIPPED';
  notification: GlobalGiftNotificationRecord | null;
  /** Backwards-compatible alias for created/updated record */
  created: GlobalGiftNotificationRecord | null;
  comboIdempotencyKey: string | null;
  skippedReason?: BigGiftSkipReason;
  skippedDetail?: string;
  effectiveTotalCoins: number;
  effectiveQuantity: number;
  comboTriggered: boolean;
}

function buildComboKey(params: {
  senderUid: string;
  giftId: string;
  receiverUid: string;
  recipientMode: 'SINGLE' | 'ALL_ON_MIC';
  roomId: string | null;
}): string {
  const receiverPart = params.recipientMode === 'ALL_ON_MIC' ? 'ALL_ON_MIC' : params.receiverUid;
  const roomPart = params.roomId || 'profile';
  return `${params.senderUid}:${params.giftId}:${receiverPart}:${roomPart}`;
}

function getRecentSenderNotificationTimestamps(
  store: PersistedStore,
  senderUid: string,
  nowMs: number
): number[] {
  const windowStart = nowMs - BIG_GIFT_CONFIG.senderRateLimitWindowMs;
  const inMemory = senderNotificationTimestamps.get(senderUid);
  if (inMemory) {
    const pruned = inMemory.filter((ts) => ts > windowStart);
    senderNotificationTimestamps.set(senderUid, pruned);
    return pruned;
  }

  // Hydrate from persisted store after server restart so the 20/min rate limit survives restarts
  const hydrated = (store.globalGiftNotifications || [])
    .filter((n) => !n.isTest && n.senderUid === senderUid)
    .map((n) => Date.parse(n.createdAt))
    .filter((ts) => Number.isFinite(ts) && ts > windowStart);
  senderNotificationTimestamps.set(senderUid, hydrated);
  return hydrated;
}

/**
 * Evaluates and creates or updates a server-wide big-gift notification INSIDE the same
 * atomic store transaction as the gift:
 * 1) Strict single-gift unit price gate: ONLY `gift.price > BIG_GIFT_CONFIG.bigGiftUnitPrice` (49,000).
 *    Combo totals never qualify a gift whose unit price is <= 49,000.
 * 2) Same sender + same gift + same receiver within 3 seconds updates the SAME notification
 *    (incrementing quantity & totalCoins under the same comboIdempotencyKey).
 * 3) Sends separated by > 3 seconds create a NEW notification, rate-limited to 20/sender/minute.
 */
export function evaluateAndCreateGlobalGiftNotification(params: {
  store: PersistedStore;
  notificationId: string;
  sender: RivoUserRecord;
  senderEffectiveVipLevel: number;
  receiverUid: string;
  receiverName: string;
  recipientMode: 'SINGLE' | 'ALL_ON_MIC';
  gift: GiftItem;
  quantity: number;
  totalCoins: number;
  room: VoiceRoom | null;
  customMessage: string | null;
  nowMs: number;
}): BigGiftEvaluationResult {
  const {
    store,
    notificationId,
    sender,
    senderEffectiveVipLevel,
    receiverUid,
    receiverName,
    recipientMode,
    gift,
    quantity,
    totalCoins,
    room,
    customMessage,
    nowMs,
  } = params;

  const unitThreshold = BIG_GIFT_CONFIG.bigGiftUnitPrice;

  // Rule 1: Threshold strictly on the price of ONE gift (price > 49,000).
  // Total coins of a combo never qualify a cheaper gift.
  if (!(Number(gift.price) > unitThreshold)) {
    return {
      action: 'SKIPPED',
      notification: null,
      created: null,
      comboIdempotencyKey: null,
      skippedReason: 'UNIT_PRICE_BELOW_THRESHOLD',
      skippedDetail: `unit price ${Number(gift.price).toLocaleString()} <= ${unitThreshold.toLocaleString()}`,
      effectiveTotalCoins: totalCoins,
      effectiveQuantity: quantity,
      comboTriggered: false,
    };
  }

  if (!Array.isArray(store.globalGiftNotifications)) {
    store.globalGiftNotifications = [];
  }

  const comboKey = buildComboKey({
    senderUid: sender.uid,
    giftId: gift.id,
    receiverUid,
    recipientMode,
    roomId: room ? room.id : null,
  });

  const invitedUids = room
    ? Array.from(
        new Set(
          (store.roomInvites || [])
            .filter(
              (inv) =>
                inv.roomId === room.id &&
                inv.status === 'PENDING' &&
                inv.expiresAtMs > nowMs
            )
            .map((inv) => inv.targetUid)
        )
      )
    : [];

  // Rule 2: Look for an active notification for the SAME combo (same sender, same gift, same receiver)
  // whose last send was within the 3-second combo window.
  const activeComboRecord = store.globalGiftNotifications.find((rec) => {
    if (rec.isTest) return false;
    const recComboKey =
      rec.comboKey ||
      buildComboKey({
        senderUid: rec.senderUid,
        giftId: rec.giftId,
        receiverUid: rec.receiverUid,
        recipientMode: rec.recipientMode,
        roomId: rec.roomId,
      });
    if (recComboKey !== comboKey) return false;
    const lastTs =
      typeof rec.lastSendAtMs === 'number' && Number.isFinite(rec.lastSendAtMs)
        ? rec.lastSendAtMs
        : Date.parse(rec.updatedAt || rec.createdAt);
    if (!Number.isFinite(lastTs)) return false;
    return nowMs - lastTs <= BIG_GIFT_CONFIG.comboWindowMs;
  });

  if (activeComboRecord) {
    // Idempotency guard per combo transaction: never apply the same gift tx twice
    const appliedTxs = Array.isArray(activeComboRecord.appliedTransactionIds)
      ? activeComboRecord.appliedTransactionIds
      : [];
    if (appliedTxs.includes(notificationId)) {
      return {
        action: 'SKIPPED',
        notification: activeComboRecord,
        created: null,
        comboIdempotencyKey: activeComboRecord.comboIdempotencyKey,
        skippedReason: 'DUPLICATE_TRANSACTION',
        skippedDetail: `transaction ${notificationId} already applied to combo ${activeComboRecord.comboIdempotencyKey}`,
        effectiveTotalCoins: activeComboRecord.totalCoins,
        effectiveQuantity: activeComboRecord.quantity,
        comboTriggered: true,
      };
    }

    activeComboRecord.quantity += quantity;
    activeComboRecord.totalCoins += totalCoins;
    activeComboRecord.lastSendAtMs = nowMs;
    activeComboRecord.updatedAt = new Date(nowMs).toISOString();
    activeComboRecord.updateSeq = Math.max(1, Number(activeComboRecord.updateSeq || 1)) + 1;
    activeComboRecord.comboTriggered = true;
    activeComboRecord.senderName = sender.username;
    activeComboRecord.senderAvatar = sender.avatarUrl || activeComboRecord.senderAvatar;
    activeComboRecord.senderVipLevel = senderEffectiveVipLevel;
    activeComboRecord.receiverName = receiverName;
    activeComboRecord.invitedUids = invitedUids;
    if (customMessage) {
      activeComboRecord.customMessage = customMessage;
    }
    appliedTxs.push(notificationId);
    activeComboRecord.appliedTransactionIds = appliedTxs.slice(-100);

    // Move updated record to front of list so it stays in recent store history
    const idx = store.globalGiftNotifications.indexOf(activeComboRecord);
    if (idx > 0) {
      store.globalGiftNotifications.splice(idx, 1);
      store.globalGiftNotifications.unshift(activeComboRecord);
    }

    const snapshot: GlobalGiftNotificationRecord = {
      ...activeComboRecord,
      invitedUids: [...activeComboRecord.invitedUids],
    };
    return {
      action: 'UPDATED',
      notification: snapshot,
      created: snapshot,
      comboIdempotencyKey: activeComboRecord.comboIdempotencyKey,
      effectiveTotalCoins: activeComboRecord.totalCoins,
      effectiveQuantity: activeComboRecord.quantity,
      comboTriggered: true,
    };
  }

  // Rule 2 (rate limit): New notification (> 3 seconds since previous combo, or first send).
  // Enforce max 20 new notifications per sender per minute.
  const recentCreates = getRecentSenderNotificationTimestamps(store, sender.uid, nowMs);
  if (recentCreates.length >= BIG_GIFT_CONFIG.senderMaxPerMinute) {
    return {
      action: 'SKIPPED',
      notification: null,
      created: null,
      comboIdempotencyKey: null,
      skippedReason: 'SENDER_RATE_LIMITED',
      skippedDetail: `sender exceeded ${BIG_GIFT_CONFIG.senderMaxPerMinute} notifications per minute`,
      effectiveTotalCoins: totalCoins,
      effectiveQuantity: quantity,
      comboTriggered: false,
    };
  }

  recentCreates.push(nowMs);
  senderNotificationTimestamps.set(sender.uid, recentCreates);

  // Per-combo idempotency key (deterministic hash of combo identity + seed transaction)
  const comboIdempotencyKey = `bgc_${crypto
    .createHash('sha256')
    .update(`${comboKey}:${notificationId}:${nowMs}`)
    .digest('hex')
    .slice(0, 16)}`;

  const existingByComboKey = store.globalGiftNotifications.find(
    (rec) => rec.comboIdempotencyKey === comboIdempotencyKey
  );
  if (existingByComboKey) {
    return {
      action: 'SKIPPED',
      notification: existingByComboKey,
      created: null,
      comboIdempotencyKey,
      skippedReason: 'DUPLICATE_TRANSACTION',
      skippedDetail: `combo key ${comboIdempotencyKey} already exists`,
      effectiveTotalCoins: existingByComboKey.totalCoins,
      effectiveQuantity: existingByComboKey.quantity,
      comboTriggered: Boolean(existingByComboKey.comboTriggered),
    };
  }

  const nowIso = new Date(nowMs).toISOString();
  const record: GlobalGiftNotificationRecord = {
    id: notificationId,
    comboKey,
    comboIdempotencyKey,
    senderUid: sender.uid,
    senderName: sender.username,
    senderAvatar: sender.avatarUrl || '',
    senderVipLevel: senderEffectiveVipLevel,
    receiverUid,
    receiverName,
    recipientMode,
    giftId: gift.id,
    giftName: gift.name,
    giftImageUrl: gift.imageUrl || null,
    giftIconKey: gift.iconKey || null,
    giftPrice: gift.price,
    quantity,
    totalCoins,
    roomId: room ? room.id : null,
    roomTitle: room ? room.title : null,
    roomIsPrivate: room ? Boolean(room.isPrivate) : false,
    roomHasPassword: room ? Boolean(room.hasPassword) : false,
    roomStatus: room ? room.status : null,
    invitedUids,
    targetType: room ? 'ROOM' : 'PROFILE',
    customMessage: customMessage || null,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastSendAtMs: nowMs,
    updateSeq: 1,
    appliedTransactionIds: [notificationId],
    comboTriggered: false,
  };

  store.globalGiftNotifications.unshift(record);
  if (store.globalGiftNotifications.length > 100) {
    store.globalGiftNotifications = store.globalGiftNotifications.slice(0, 100);
  }

  const snapshot: GlobalGiftNotificationRecord = {
    ...record,
    invitedUids: [...record.invitedUids],
  };
  return {
    action: 'CREATED',
    notification: snapshot,
    created: snapshot,
    comboIdempotencyKey,
    effectiveTotalCoins: totalCoins,
    effectiveQuantity: quantity,
    comboTriggered: false,
  };
}

/**
 * Admin-only helper for Settings > Developer > "Test big-gift banner".
 * Creates and persists a real sample big-gift notification (unit price > 49,000) without charging coins.
 */
export function createAdminTestBigGiftNotification(params: {
  store: PersistedStore;
  adminUser: RivoUserRecord;
  room: VoiceRoom | null;
  customMessage?: string | null;
  nowMs?: number;
}): GlobalGiftNotificationRecord {
  const nowMs = params.nowMs ?? Date.now();
  const sampleGift =
    params.store.gifts.find(
      (g) => g.price > BIG_GIFT_CONFIG.bigGiftUnitPrice && g.isActive !== false
    ) ||
    params.store.gifts.find((g) => g.isActive !== false) ||
    null;

  const filteredMsg = params.customMessage
    ? filterBigGiftMessage(params.customMessage, params.adminUser.uid, nowMs).message
    : 'Testing live server-wide alert!';

  const samplePrice =
    sampleGift && sampleGift.price > BIG_GIFT_CONFIG.bigGiftUnitPrice
      ? sampleGift.price
      : 59_999;

  const id = `test_bg_${crypto.randomBytes(6).toString('hex')}`;
  const nowIso = new Date(nowMs).toISOString();
  const record: GlobalGiftNotificationRecord = {
    id,
    comboIdempotencyKey: `bgc_test_${id}`,
    senderUid: params.adminUser.uid,
    senderName: params.adminUser.username,
    senderAvatar: params.adminUser.avatarUrl || '',
    senderVipLevel: params.adminUser.vipLevel || 0,
    receiverUid: params.room ? params.room.ownerUid : params.adminUser.uid,
    receiverName: params.room ? params.room.ownerName : params.adminUser.username,
    recipientMode: 'SINGLE',
    giftId: sampleGift?.id || 'gift_royal_crown',
    giftName: sampleGift?.name || 'Royal Diamond Crown',
    giftImageUrl: sampleGift?.imageUrl || null,
    giftIconKey: sampleGift?.iconKey || 'crown',
    giftPrice: samplePrice,
    quantity: 1,
    totalCoins: samplePrice,
    roomId: params.room ? params.room.id : null,
    roomTitle: params.room ? params.room.title : null,
    roomIsPrivate: params.room ? Boolean(params.room.isPrivate) : false,
    roomHasPassword: params.room ? Boolean(params.room.hasPassword) : false,
    roomStatus: params.room ? params.room.status : null,
    invitedUids: [],
    targetType: params.room ? 'ROOM' : 'PROFILE',
    customMessage: filteredMsg,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastSendAtMs: nowMs,
    updateSeq: 1,
    appliedTransactionIds: [id],
    comboTriggered: false,
    isTest: true,
  };

  if (!Array.isArray(params.store.globalGiftNotifications)) {
    params.store.globalGiftNotifications = [];
  }
  params.store.globalGiftNotifications.unshift(record);
  if (params.store.globalGiftNotifications.length > 100) {
    params.store.globalGiftNotifications = params.store.globalGiftNotifications.slice(0, 100);
  }
  return record;
}

export function resetBigGiftRuntimeState() {
  senderNotificationTimestamps.clear();
  customMessageRateLog.clear();
}
