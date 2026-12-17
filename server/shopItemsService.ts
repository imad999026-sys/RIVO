import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALL_SHOP_ENTRANCES,
  ENTRANCE_DURATIONS,
  FULL_SCREEN_ENTRANCE_COOLDOWN_MS,
  SHOP_BANNER_ENTRANCES,
  SHOP_FULLSCREEN_ENTRANCES,
  SHOP_ROOM_WALLPAPERS,
  WALLPAPER_DURATION_DAYS,
  getShopEntranceById,
  getShopWallpaperById,
  type EntranceDurationDays,
  type ShopEntranceItemConfig,
  type ShopWallpaperConfig,
} from '../src/config/shopCatalog';
import { CHAT_BUBBLE_SKINS, getChatBubbleSkin } from '../src/config/chatBubbles';
import { ROOM_THEME_PRESETS } from '../src/config/roomConfig';
import type {
  OwnedShopEntranceRecord,
  OwnedShopWallpaperRecord,
  RivoUserRecord,
  RoomBackgroundPreset,
  RoomEntranceEvent,
  VoiceRoom,
} from '../src/types/rivo';
import {
  OFFICIAL_SHOP_ANIMATED_FRAMES,
  getActiveOwnedChatBubbles,
  getActiveOwnedShopFrames,
  getEffectiveChatBubbleId,
  getEffectiveVipLevel,
  getStore,
  getWallet,
  persistStore,
  sendOfficialMessage,
  syncUserActiveChatBubble,
  syncUserActiveFrame,
  syncUserVipSubscriptionStatus,
} from './store';
import { getPublicDir } from './runtimePaths';

const DAY_MS = 86_400_000;

export interface OwnedEntranceWithState extends OwnedShopEntranceRecord {
  isActive: boolean;
  remainingMs: number;
}

export interface OwnedWallpaperWithState extends OwnedShopWallpaperRecord {
  isActive: boolean;
  remainingMs: number;
}

export function getAvailableShopWallpapers(): ShopWallpaperConfig[] {
  const pubDir = getPublicDir();
  return SHOP_ROOM_WALLPAPERS.filter((wp) => {
    const rel = wp.image.replace(/^\/+/, '');
    const full = path.join(pubDir, rel);
    return fs.existsSync(full);
  });
}

export function getActiveOwnedEntrances(
  uid: string,
  nowMs: number = Date.now()
): OwnedShopEntranceRecord[] {
  const store = getStore();
  const list = store.userOwnedEntrances?.[uid] || [];
  return list.filter((item) => {
    const exp = new Date(item.expiresAt).getTime();
    return Number.isFinite(exp) && exp > nowMs;
  });
}

export function getActiveOwnedWallpapers(
  uid: string,
  nowMs: number = Date.now()
): OwnedShopWallpaperRecord[] {
  const store = getStore();
  const list = store.userOwnedWallpapers?.[uid] || [];
  return list.filter((item) => {
    const exp = new Date(item.expiresAt).getTime();
    return Number.isFinite(exp) && exp > nowMs;
  });
}

/**
 * Syncs a single user's active entrance effect and emits an official expiry message
 * once for any timed entrance that expired.
 */
export function syncUserActiveShopEntrance(
  user: RivoUserRecord,
  nowMs: number = Date.now()
): boolean {
  const store = getStore();
  let changed = false;
  const list = store.userOwnedEntrances?.[user.uid] || [];
  const activeIds = new Set<string>();

  for (const item of list) {
    const expMs = new Date(item.expiresAt).getTime();
    if (Number.isFinite(expMs) && expMs > nowMs) {
      activeIds.add(item.entranceId);
    } else if (Number.isFinite(expMs) && expMs <= nowMs && !item.expiryNotified) {
      item.expiryNotified = true;
      changed = true;
      const cfg = getShopEntranceById(item.entranceId);
      const label = cfg?.name || item.entranceId;
      sendOfficialMessage({
        userId: user.uid,
        title: 'Entrance Effect Expired',
        body: `Your ${cfg?.kind === 'FULL_SCREEN' ? 'Full-Screen Entrance' : 'Entrance Effect'} "${label}" has expired and was automatically reverted. You can extend or repurchase it anytime in the Shop.`,
        category: 'SYSTEM',
        referenceId: `exp_ent:${item.entranceId}:${item.expiresAt}`,
      });
    }
  }

  const equipped = String(user.entranceEffectId || 'vip_default');
  const shopItem = getShopEntranceById(equipped);
  if (shopItem && !activeIds.has(shopItem.id)) {
    const effVip = getEffectiveVipLevel(user);
    user.entranceEffectId = effVip >= 3 ? 'vip_default' : 'none';
    user.updatedAt = new Date(nowMs).toISOString();
    changed = true;
  }

  return changed;
}

/**
 * Syncs a room's Shop Wallpaper against the owner's active ownership & expiry timestamp.
 * If expired, reverts the room automatically to its previousPreset (or ROYAL_PURPLE)
 * and sends the owner an official RIVO message.
 */
export function syncRoomShopWallpaperExpiry(
  room: VoiceRoom,
  nowMs: number = Date.now()
): boolean {
  const store = getStore();
  const bg = room.background;
  if (!bg || bg.mode !== 'SHOP_WALLPAPER') return false;

  const wpId = bg.shopWallpaperId;
  const ownerWallpapers = store.userOwnedWallpapers?.[room.ownerUid] || [];
  const rec = wpId ? ownerWallpapers.find((w) => w.wallpaperId === wpId) : undefined;
  const expMs = rec
    ? new Date(rec.expiresAt).getTime()
    : bg.shopWallpaperExpiresAt
      ? new Date(bg.shopWallpaperExpiresAt).getTime()
      : 0;

  if (Number.isFinite(expMs) && expMs > nowMs) {
    if (rec && bg.shopWallpaperExpiresAt !== rec.expiresAt) {
      bg.shopWallpaperExpiresAt = rec.expiresAt;
      return true;
    }
    return false;
  }

  // Expired -> revert to previousPreset (or ROYAL_PURPLE)
  const fallbackPreset: RoomBackgroundPreset = bg.previousPreset || bg.preset || 'ROYAL_PURPLE';
  const expiredName = bg.shopWallpaperName || getShopWallpaperById(wpId)?.name || 'Room Wallpaper';
  const nowIso = new Date(nowMs).toISOString();

  bg.mode = 'PRESET';
  bg.preset = fallbackPreset;
  bg.shopWallpaperId = null;
  bg.shopWallpaperUrl = null;
  bg.shopWallpaperName = null;
  bg.shopWallpaperExpiresAt = null;
  bg.updatedAt = nowIso;
  room.updatedAt = nowIso;

  const presetDef = ROOM_THEME_PRESETS.find((t) => t.id === fallbackPreset);
  const presetLabel = presetDef?.name || fallbackPreset;

  if (Array.isArray(room.messages)) {
    room.messages.push({
      id: `sys_wp_exp_${crypto.randomBytes(4).toString('hex')}`,
      roomId: room.id,
      senderUid: 'system',
      senderName: 'RIVO System',
      senderNameColor: '#38B6FF',
      senderVipLevel: 0,
      type: 'SYSTEM',
      content: `Room wallpaper "${expiredName}" expired. Restored ${presetLabel} theme.`,
      createdAt: nowIso,
    });
    if (room.messages.length > 120) {
      room.messages = room.messages.slice(-120);
    }
  }

  if (rec && !rec.expiryNotified) {
    rec.expiryNotified = true;
    sendOfficialMessage({
      userId: room.ownerUid,
      title: 'Room Wallpaper Expired',
      body: `Your Room Wallpaper "${expiredName}" has expired. Your room "${room.title}" automatically reverted to ${presetLabel}. Repurchase it anytime in Shop > Backgrounds.`,
      category: 'SYSTEM',
      referenceId: `exp_wp:${rec.wallpaperId}:${rec.expiresAt}`,
    });
  }

  return true;
}

/**
 * Runs a full expiry sweep across Entrances, Wallpapers, Frames, and Chat Bubbles,
 * automatically reverting expired equipped items and sending official inbox messages once.
 */
export function runShopItemsExpirySweep(nowMs: number = Date.now()): {
  dirty: boolean;
  revertedRoomIds: string[];
  expiredEntrances: number;
  expiredWallpapers: number;
  expiredBubbles: number;
  expiredFrames: number;
} {
  const store = getStore();
  let dirty = false;
  let expiredEntrances = 0;
  let expiredWallpapers = 0;
  let expiredBubbles = 0;
  let expiredFrames = 0;
  const revertedRoomIds: string[] = [];
  const auditGraceMs = 7 * DAY_MS;

  // 1) Shop Entrances
  for (const [uid, list] of Object.entries(store.userOwnedEntrances || {})) {
    if (!Array.isArray(list)) continue;
    const user = store.users[uid];
    if (user && syncUserActiveShopEntrance(user, nowMs)) {
      dirty = true;
    }
    const before = list.length;
    const kept = list.filter((item) => {
      const expMs = new Date(item.expiresAt).getTime();
      if (!Number.isFinite(expMs)) return true;
      if (expMs <= nowMs) {
        if (!item.expiryNotified) {
          item.expiryNotified = true;
          dirty = true;
          if (user) {
            const cfg = getShopEntranceById(item.entranceId);
            sendOfficialMessage({
              userId: uid,
              title: 'Entrance Effect Expired',
              body: `Your Entrance "${cfg?.name || item.entranceId}" has expired and was automatically reverted.`,
              category: 'SYSTEM',
              referenceId: `exp_ent:${item.entranceId}:${item.expiresAt}`,
            });
          }
        }
        expiredEntrances += 1;
        return nowMs - expMs < auditGraceMs;
      }
      return true;
    });
    if (kept.length !== before) {
      store.userOwnedEntrances![uid] = kept;
      dirty = true;
    }
  }

  // 2) Room Wallpapers -> first check all rooms so rooms revert cleanly
  for (const room of Object.values(store.rooms || {})) {
    if (syncRoomShopWallpaperExpiry(room, nowMs)) {
      dirty = true;
      revertedRoomIds.push(room.id);
    }
  }
  for (const [uid, list] of Object.entries(store.userOwnedWallpapers || {})) {
    if (!Array.isArray(list)) continue;
    const before = list.length;
    const kept = list.filter((item) => {
      const expMs = new Date(item.expiresAt).getTime();
      if (!Number.isFinite(expMs)) return true;
      if (expMs <= nowMs) {
        if (!item.expiryNotified) {
          item.expiryNotified = true;
          dirty = true;
          const wp = getShopWallpaperById(item.wallpaperId);
          sendOfficialMessage({
            userId: uid,
            title: 'Room Wallpaper Expired',
            body: `Your Room Wallpaper "${wp?.name || item.wallpaperId}" has expired. Any room using it has automatically reverted to its previous theme.`,
            category: 'SYSTEM',
            referenceId: `exp_wp:${item.wallpaperId}:${item.expiresAt}`,
          });
        }
        expiredWallpapers += 1;
        return nowMs - expMs < auditGraceMs;
      }
      return true;
    });
    if (kept.length !== before) {
      store.userOwnedWallpapers![uid] = kept;
      dirty = true;
    }
  }

  // 3) Chat Bubbles official expiry notice
  for (const [uid, list] of Object.entries(store.userOwnedChatBubbles || {})) {
    if (!Array.isArray(list)) continue;
    for (const item of list as Array<any>) {
      if (!item.expiresAt) continue;
      const expMs = new Date(item.expiresAt).getTime();
      if (Number.isFinite(expMs) && expMs <= nowMs && !item.expiryNotified) {
        item.expiryNotified = true;
        dirty = true;
        expiredBubbles += 1;
        const skin = getChatBubbleSkin(item.bubbleId);
        const user = store.users[uid];
        if (user) {
          syncUserActiveChatBubble(user, nowMs);
          sendOfficialMessage({
            userId: uid,
            title: 'Chat Bubble Expired',
            body: `Your Chat Bubble "${skin?.name || item.bubbleId}" has expired and reverted to the standard chat bubble. You can repurchase it anytime in Shop > Bubbles.`,
            category: 'SYSTEM',
            referenceId: `exp_bbl:${item.bubbleId}:${item.expiresAt}`,
          });
        }
      }
    }
  }

  // 4) Shop Frames official expiry notice
  for (const [uid, list] of Object.entries(store.userOwnedFrames || {})) {
    if (!Array.isArray(list)) continue;
    for (const item of list as Array<any>) {
      const expMs = new Date(item.expiresAt).getTime();
      if (Number.isFinite(expMs) && expMs <= nowMs && !item.expiryNotified) {
        item.expiryNotified = true;
        dirty = true;
        expiredFrames += 1;
        const frame = OFFICIAL_SHOP_ANIMATED_FRAMES.find((f) => f.id === item.frameId);
        const user = store.users[uid];
        if (user) {
          syncUserActiveFrame(user, nowMs);
          sendOfficialMessage({
            userId: uid,
            title: 'Avatar Frame Expired',
            body: `Your Avatar Frame "${frame?.name || item.frameId}" has expired and was automatically unequipped. You can renew it anytime in Shop > Frames.`,
            category: 'SYSTEM',
            referenceId: `exp_frm:${item.frameId}:${item.expiresAt}`,
          });
        }
      }
    }
  }

  return {
    dirty,
    revertedRoomIds,
    expiredEntrances,
    expiredWallpapers,
    expiredBubbles,
    expiredFrames,
  };
}

// ============================================================================
// ENTRANCES CATALOG / PURCHASE / EQUIP / ROOM JOIN RESOLUTION
// ============================================================================

export function getEntrancesCatalogForUser(user: RivoUserRecord, nowMs: number = Date.now()) {
  const store = getStore();
  syncUserVipSubscriptionStatus(user, nowMs);
  const changed = syncUserActiveShopEntrance(user, nowMs);
  if (changed) persistStore();

  const rawOwned = store.userOwnedEntrances?.[user.uid] || [];
  const ownedEntrances: OwnedEntranceWithState[] = rawOwned.map((entry) => {
    const expMs = new Date(entry.expiresAt).getTime();
    const remainingMs = Math.max(0, Number.isFinite(expMs) ? expMs - nowMs : 0);
    return {
      ...entry,
      isActive: remainingMs > 0,
      remainingMs,
    };
  });

  const vipActive = user.vipSubscriptionStatus === 'ACTIVE';
  const effectiveVipLevel = getEffectiveVipLevel(user);
  const wallet = getWallet(user.uid);

  const equippedRaw = String(user.entranceEffectId || '');
  let equippedEntranceId = 'none';
  if (getShopEntranceById(equippedRaw) && ownedEntrances.some((o) => o.entranceId === equippedRaw && o.isActive)) {
    equippedEntranceId = equippedRaw;
  } else if (equippedRaw === 'none_disabled') {
    equippedEntranceId = 'none';
  } else if (vipActive && effectiveVipLevel >= 3) {
    equippedEntranceId = 'vip_default';
  }

  return {
    bannerEntrances: SHOP_BANNER_ENTRANCES,
    fullScreenEntrances: SHOP_FULLSCREEN_ENTRANCES,
    ownedEntrances,
    equippedEntranceId,
    vipActive,
    effectiveVipLevel,
    walletBalance: wallet.balance,
    cooldownMs: FULL_SCREEN_ENTRANCE_COOLDOWN_MS,
  };
}

export function purchaseShopEntrance(params: {
  user: RivoUserRecord;
  entranceId: string;
  durationDays: number;
  idempotencyKey: string;
  nowMs?: number;
}) {
  const store = getStore();
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const item = getShopEntranceById(params.entranceId);
  if (!item) {
    throw new Error('Selected entrance effect was not found.');
  }
  const durNum = Number(params.durationDays) as EntranceDurationDays;
  if (!ENTRANCE_DURATIONS.includes(durNum)) {
    throw new Error('Choose a valid duration: 3, 7, or 15 days.');
  }

  const priceCoins = Number(item.price[durNum]);
  if (!Number.isFinite(priceCoins) || priceCoins <= 0) {
    throw new Error('Invalid price configuration for this entrance effect.');
  }

  const lockKey = `entrance_buy:${params.user.uid}:${params.idempotencyKey}`;
  if (store.usedIdempotencyKeys[lockKey]) {
    const existing = (store.userOwnedEntrances?.[params.user.uid] || []).find(
      (e) => e.entranceId === item.id
    );
    return {
      duplicate: true,
      item,
      durationDays: durNum,
      priceCoins,
      ownership: existing || {
        entranceId: item.id,
        kind: item.kind,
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

  if (!store.userOwnedEntrances) store.userOwnedEntrances = {};
  if (!Array.isArray(store.userOwnedEntrances[params.user.uid])) {
    store.userOwnedEntrances[params.user.uid] = [];
  }

  const list = store.userOwnedEntrances[params.user.uid];
  let ownership = list.find((e) => e.entranceId === item.id);
  const existingExpMs = ownership ? new Date(ownership.expiresAt).getTime() : 0;
  const baseMs = Number.isFinite(existingExpMs) && existingExpMs > nowMs ? existingExpMs : nowMs;
  const newExpiresAt = new Date(baseMs + durNum * DAY_MS).toISOString();

  if (ownership) {
    ownership.acquiredAt = nowIso;
    ownership.expiresAt = newExpiresAt;
    ownership.totalPurchases = (ownership.totalPurchases || 1) + 1;
    ownership.expiryNotified = false;
  } else {
    ownership = {
      entranceId: item.id,
      kind: item.kind,
      acquiredAt: nowIso,
      expiresAt: newExpiresAt,
      totalPurchases: 1,
      expiryNotified: false,
    };
    list.push(ownership);
  }

  // Auto-equip newly purchased entrance (overrides VIP while active)
  params.user.entranceEffectId = item.id;
  params.user.updatedAt = nowIso;

  const txId = `tx_ent_${crypto.randomBytes(6).toString('hex')}`;
  store.walletTransactions.unshift({
    id: txId,
    uid: params.user.uid,
    type: 'ENTRANCE_PURCHASE',
    amount: -priceCoins,
    balanceBefore,
    balanceAfter: wallet.balance,
    idempotencyKey: lockKey,
    referenceId: item.id,
    description: `Purchased ${item.kind === 'FULL_SCREEN' ? 'Full-Screen Entrance' : 'Entrance Effect'}: ${item.name} (${durNum} days)`,
    createdAt: nowIso,
  });

  if (Array.isArray(store.coinLedger)) {
    store.coinLedger.unshift({
      id: `led_${crypto.randomBytes(6).toString('hex')}`,
      userId: params.user.uid,
      amount: -priceCoins,
      balanceAfter: wallet.balance,
      type: 'SHOP_PURCHASE',
      source: item.kind === 'FULL_SCREEN' ? 'FULLSCREEN_ENTRANCE_SHOP' : 'ENTRANCE_SHOP',
      reference: item.id,
      description: `${item.name} (${durNum} days)`,
      time: nowIso,
    });
  }

  store.usedIdempotencyKeys[lockKey] = { resultId: txId, createdAt: nowIso };
  persistStore();

  return {
    duplicate: false,
    item,
    durationDays: durNum,
    priceCoins,
    ownership,
    walletBalance: wallet.balance,
    user: params.user,
  };
}

export function equipShopEntrance(params: {
  user: RivoUserRecord;
  entranceId: string;
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  syncUserVipSubscriptionStatus(params.user, nowMs);
  syncUserActiveShopEntrance(params.user, nowMs);

  const reqId = String(params.entranceId || 'none').trim();
  if (reqId === 'none' || reqId === 'none_disabled') {
    params.user.entranceEffectId = 'none_disabled';
    params.user.updatedAt = nowIso;
    persistStore();
    return { user: params.user, equippedEntranceId: 'none' };
  }

  if (reqId === 'vip_default') {
    const effVip = getEffectiveVipLevel(params.user);
    if (effVip < 3) {
      throw new Error('VIP tier entrance effects require an active VIP 3 or higher plan.');
    }
    params.user.entranceEffectId = 'vip_default';
    params.user.updatedAt = nowIso;
    persistStore();
    return { user: params.user, equippedEntranceId: 'vip_default' };
  }

  const item = getShopEntranceById(reqId);
  if (!item) {
    throw new Error('Selected entrance effect does not exist.');
  }
  const activeOwned = getActiveOwnedEntrances(params.user.uid, nowMs);
  if (!activeOwned.some((e) => e.entranceId === item.id)) {
    throw new Error(`You do not own an active "${item.name}" entrance effect.`);
  }

  params.user.entranceEffectId = item.id;
  params.user.updatedAt = nowIso;
  persistStore();
  return { user: params.user, equippedEntranceId: item.id };
}

/**
 * Resolves all entrance events when a user joins a Voice Room.
 * - Active equipped purchased entrance overrides VIP entrance.
 * - Full-screen entrances are rate-limited to 1 per room per 10 seconds;
 *   any additional full-screen entrance inside the cooldown window downgrades to a normal banner.
 * - VIP 3–15 entrances remain active when no purchased entrance overrides them.
 */
export function resolveRoomJoinEntranceEvents(params: {
  room: VoiceRoom;
  user: RivoUserRecord;
  nowMs?: number;
}): RoomEntranceEvent[] {
  const store = getStore();
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const { room, user } = params;

  syncUserVipSubscriptionStatus(user, nowMs);
  syncUserActiveShopEntrance(user, nowMs);

  const effectiveVipLevel = getEffectiveVipLevel(user);
  const effectiveNameColor = effectiveVipLevel > 0 ? user.nameColor || '#FFFFFF' : '#FFFFFF';
  const tier = store.vipTiers.find((t) => t.level === Math.max(1, effectiveVipLevel));
  const vipTierName =
    effectiveVipLevel > 0
      ? tier?.name || (effectiveVipLevel >= 15 ? 'Royal Elite' : `VIP ${effectiveVipLevel}`)
      : room.ownerUid === user.uid
        ? 'Room Owner'
        : 'Member';

  const events: RoomEntranceEvent[] = [];

  if (room.ownerUid === user.uid) {
    events.push({
      eventId: `ent_own_${crypto.randomBytes(6).toString('hex')}`,
      kind: 'OWNER',
      roomId: room.id,
      uid: user.uid,
      username: user.username,
      avatarUrl: user.avatarUrl || '',
      frameId: user.frameId || 'default',
      nameColor: effectiveNameColor,
      vipLevel: effectiveVipLevel,
      vipTierName: effectiveVipLevel > 0 ? vipTierName : 'Room Owner',
      isFullScreen: false,
      createdAt: nowIso,
    });
  }

  const activeOwned = getActiveOwnedEntrances(user.uid, nowMs);
  const equippedShop = getShopEntranceById(user.entranceEffectId);
  const hasEquippedActiveShop =
    Boolean(equippedShop) && activeOwned.some((e) => e.entranceId === equippedShop!.id);

  if (hasEquippedActiveShop && equippedShop) {
    if (equippedShop.kind === 'FULL_SCREEN') {
      if (!store.roomLastFullScreenEntranceAt) {
        store.roomLastFullScreenEntranceAt = {};
      }
      const lastFsMs = Number(store.roomLastFullScreenEntranceAt[room.id] || 0);
      const canPlayFullScreen = nowMs - lastFsMs >= FULL_SCREEN_ENTRANCE_COOLDOWN_MS;
      if (canPlayFullScreen) {
        store.roomLastFullScreenEntranceAt[room.id] = nowMs;
        events.push({
          eventId: `ent_fs_${crypto.randomBytes(6).toString('hex')}`,
          kind: 'SHOP_FULLSCREEN',
          roomId: room.id,
          uid: user.uid,
          username: user.username,
          avatarUrl: user.avatarUrl || '',
          frameId: user.frameId || 'default',
          nameColor: effectiveNameColor,
          vipLevel: effectiveVipLevel,
          vipTierName,
          isFullScreen: true,
          entranceEffectId: equippedShop.id,
          entranceEffectName: equippedShop.name,
          downgradedFromFullScreen: false,
          createdAt: nowIso,
        });
      } else {
        // Cooldown hit -> downgrade to normal banner so room stays smooth
        events.push({
          eventId: `ent_fs_dn_${crypto.randomBytes(6).toString('hex')}`,
          kind: 'SHOP_BANNER',
          roomId: room.id,
          uid: user.uid,
          username: user.username,
          avatarUrl: user.avatarUrl || '',
          frameId: user.frameId || 'default',
          nameColor: effectiveNameColor,
          vipLevel: effectiveVipLevel,
          vipTierName,
          isFullScreen: false,
          entranceEffectId: equippedShop.id,
          entranceEffectName: equippedShop.name,
          downgradedFromFullScreen: true,
          createdAt: nowIso,
        });
      }
    } else {
      events.push({
        eventId: `ent_bnr_${crypto.randomBytes(6).toString('hex')}`,
        kind: 'SHOP_BANNER',
        roomId: room.id,
        uid: user.uid,
        username: user.username,
        avatarUrl: user.avatarUrl || '',
        frameId: user.frameId || 'default',
        nameColor: effectiveNameColor,
        vipLevel: effectiveVipLevel,
        vipTierName,
        isFullScreen: false,
        entranceEffectId: equippedShop.id,
        entranceEffectName: equippedShop.name,
        createdAt: nowIso,
      });
    }
    return events;
  }

  // Fallback to VIP 3–15 entrance when no active purchased entrance overrides it
  // (and user hasn't explicitly disabled entrances)
  if (user.entranceEffectId !== 'none_disabled' && effectiveVipLevel >= 3) {
    events.push({
      eventId: `ent_vip_${crypto.randomBytes(6).toString('hex')}`,
      kind: 'VIP',
      roomId: room.id,
      uid: user.uid,
      username: user.username,
      avatarUrl: user.avatarUrl || '',
      frameId: user.frameId || 'default',
      nameColor: effectiveNameColor,
      vipLevel: effectiveVipLevel,
      vipTierName,
      isFullScreen: effectiveVipLevel >= 15,
      createdAt: nowIso,
    });
  }

  return events;
}

// ============================================================================
// VOICE ROOM WALLPAPERS CATALOG / PURCHASE / APPLY
// ============================================================================

export function getWallpapersCatalogForUser(user: RivoUserRecord, nowMs: number = Date.now()) {
  const store = getStore();
  let dirty = false;

  const ownedRooms = Object.values(store.rooms || {})
    .filter((r) => r && r.ownerUid === user.uid && r.status !== 'CLOSED')
    .map((r) => {
      if (syncRoomShopWallpaperExpiry(r, nowMs)) dirty = true;
      return {
        id: r.id,
        title: r.title,
        roomCode: r.roomCode,
        permanentRoomId: r.permanentRoomId || null,
        roomType: r.roomType,
        background: r.background,
      };
    });

  if (dirty) persistStore();

  const rawOwned = store.userOwnedWallpapers?.[user.uid] || [];
  const ownedWallpapers: OwnedWallpaperWithState[] = rawOwned.map((entry) => {
    const expMs = new Date(entry.expiresAt).getTime();
    const remainingMs = Math.max(0, Number.isFinite(expMs) ? expMs - nowMs : 0);
    return {
      ...entry,
      isActive: remainingMs > 0,
      remainingMs,
    };
  });

  const wallet = getWallet(user.uid);
  const wallpapers = getAvailableShopWallpapers();

  return {
    wallpapers,
    ownedWallpapers,
    ownedRooms,
    durationDays: WALLPAPER_DURATION_DAYS,
    walletBalance: wallet.balance,
  };
}

export function purchaseShopWallpaper(params: {
  user: RivoUserRecord;
  wallpaperId: string;
  idempotencyKey: string;
  nowMs?: number;
}) {
  const store = getStore();
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const wp = getShopWallpaperById(params.wallpaperId);
  if (!wp) {
    throw new Error('Selected room wallpaper was not found.');
  }

  const priceCoins = wp.priceCoins;
  const durDays = WALLPAPER_DURATION_DAYS;
  const lockKey = `wallpaper_buy:${params.user.uid}:${params.idempotencyKey}`;

  if (store.usedIdempotencyKeys[lockKey]) {
    const existing = (store.userOwnedWallpapers?.[params.user.uid] || []).find(
      (w) => w.wallpaperId === wp.id
    );
    return {
      duplicate: true,
      wallpaper: wp,
      durationDays: durDays,
      priceCoins,
      ownership: existing || {
        wallpaperId: wp.id,
        acquiredAt: nowIso,
        expiresAt: new Date(nowMs + durDays * DAY_MS).toISOString(),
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

  if (!store.userOwnedWallpapers) store.userOwnedWallpapers = {};
  if (!Array.isArray(store.userOwnedWallpapers[params.user.uid])) {
    store.userOwnedWallpapers[params.user.uid] = [];
  }

  const list = store.userOwnedWallpapers[params.user.uid];
  let ownership = list.find((w) => w.wallpaperId === wp.id);
  const existingExpMs = ownership ? new Date(ownership.expiresAt).getTime() : 0;
  const baseMs = Number.isFinite(existingExpMs) && existingExpMs > nowMs ? existingExpMs : nowMs;
  const newExpiresAt = new Date(baseMs + durDays * DAY_MS).toISOString();

  if (ownership) {
    ownership.acquiredAt = nowIso;
    ownership.expiresAt = newExpiresAt;
    ownership.totalPurchases = (ownership.totalPurchases || 1) + 1;
    ownership.expiryNotified = false;
  } else {
    ownership = {
      wallpaperId: wp.id,
      acquiredAt: nowIso,
      expiresAt: newExpiresAt,
      totalPurchases: 1,
      expiryNotified: false,
    };
    list.push(ownership);
  }

  // If any of owner's rooms currently use this wallpaper, extend its expiry metadata too
  for (const room of Object.values(store.rooms || {})) {
    if (
      room &&
      room.ownerUid === params.user.uid &&
      room.background?.mode === 'SHOP_WALLPAPER' &&
      room.background.shopWallpaperId === wp.id
    ) {
      room.background.shopWallpaperExpiresAt = newExpiresAt;
    }
  }

  const txId = `tx_wp_${crypto.randomBytes(6).toString('hex')}`;
  store.walletTransactions.unshift({
    id: txId,
    uid: params.user.uid,
    type: 'WALLPAPER_PURCHASE',
    amount: -priceCoins,
    balanceBefore,
    balanceAfter: wallet.balance,
    idempotencyKey: lockKey,
    referenceId: wp.id,
    description: `Purchased Room Wallpaper: ${wp.name} (${durDays} days)`,
    createdAt: nowIso,
  });

  if (Array.isArray(store.coinLedger)) {
    store.coinLedger.unshift({
      id: `led_${crypto.randomBytes(6).toString('hex')}`,
      userId: params.user.uid,
      amount: -priceCoins,
      balanceAfter: wallet.balance,
      type: 'SHOP_PURCHASE',
      source: 'ROOM_WALLPAPER_SHOP',
      reference: wp.id,
      description: `Room Wallpaper: ${wp.name} (${durDays} days)`,
      time: nowIso,
    });
  }

  store.usedIdempotencyKeys[lockKey] = { resultId: txId, createdAt: nowIso };
  persistStore();

  return {
    duplicate: false,
    wallpaper: wp,
    durationDays: durDays,
    priceCoins,
    ownership,
    walletBalance: wallet.balance,
    user: params.user,
  };
}

export function applyShopWallpaperToRoom(params: {
  roomId: string;
  actorUid: string;
  wallpaperId: string;
  nowMs?: number;
}): VoiceRoom {
  const store = getStore();
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const room = store.rooms[params.roomId];
  if (!room) throw new Error('Room not found.');
  if (room.status === 'CLOSED') throw new Error('ROOM CLOSED');
  if (room.ownerUid !== params.actorUid) {
    throw new Error('Only the Room Owner can apply purchased room wallpapers.');
  }

  const wp = getShopWallpaperById(params.wallpaperId);
  if (!wp) throw new Error('Selected room wallpaper does not exist.');

  const activeWallpapers = getActiveOwnedWallpapers(params.actorUid, nowMs);
  const ownership = activeWallpapers.find((w) => w.wallpaperId === wp.id);
  if (!ownership) {
    throw new Error(`You do not own an active "${wp.name}" wallpaper. Purchase it in Shop > Backgrounds.`);
  }

  if (!room.background) {
    room.background = {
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

  // Save previous preset so expiry automatically reverts cleanly
  if (room.background.mode !== 'SHOP_WALLPAPER') {
    room.background.previousPreset = room.background.preset || 'ROYAL_PURPLE';
  } else if (!room.background.previousPreset) {
    room.background.previousPreset = room.background.preset || 'ROYAL_PURPLE';
  }

  room.background.mode = 'SHOP_WALLPAPER';
  room.background.shopWallpaperId = wp.id;
  room.background.shopWallpaperUrl = wp.image;
  room.background.shopWallpaperName = wp.name;
  room.background.shopWallpaperExpiresAt = ownership.expiresAt;
  room.background.updatedByUid = params.actorUid;
  room.background.updatedAt = nowIso;
  room.updatedAt = nowIso;

  if (Array.isArray(room.messages)) {
    room.messages.push({
      id: `sys_wp_${crypto.randomBytes(4).toString('hex')}`,
      roomId: room.id,
      senderUid: 'system',
      senderName: 'RIVO System',
      senderNameColor: '#38B6FF',
      senderVipLevel: 0,
      type: 'SYSTEM',
      content: `Room wallpaper updated to "${wp.name}".`,
      createdAt: nowIso,
    });
    if (room.messages.length > 120) {
      room.messages = room.messages.slice(-120);
    }
  }

  persistStore();
  return room;
}

// ============================================================================
// UNIFIED MY ITEMS INVENTORY
// ============================================================================

export function getUnifiedMyItemsForUser(user: RivoUserRecord, nowMs: number = Date.now()) {
  const store = getStore();
  syncUserVipSubscriptionStatus(user, nowMs);
  syncUserActiveShopEntrance(user, nowMs);
  syncUserActiveFrame(user, nowMs);
  syncUserActiveChatBubble(user, nowMs);

  const activeFrames = getActiveOwnedShopFrames(user.uid, nowMs).map((f) => {
    const def = OFFICIAL_SHOP_ANIMATED_FRAMES.find((x) => x.id === f.frameId);
    const expMs = new Date(f.expiresAt).getTime();
    return {
      frameId: f.frameId,
      name: def?.name || f.frameId,
      expiresAt: f.expiresAt,
      remainingMs: Math.max(0, expMs - nowMs),
      isEquipped: user.frameId === f.frameId,
    };
  });

  const activeEntrances = getActiveOwnedEntrances(user.uid, nowMs).map((e) => {
    const def = getShopEntranceById(e.entranceId);
    const expMs = new Date(e.expiresAt).getTime();
    return {
      entranceId: e.entranceId,
      kind: e.kind,
      name: def?.name || e.entranceId,
      colors: def?.colors || ['#38B6FF', '#087FFF', '#FFFFFF'],
      artworkUrl: def?.artworkUrl || null,
      expiresAt: e.expiresAt,
      remainingMs: Math.max(0, expMs - nowMs),
      isEquipped: user.entranceEffectId === e.entranceId,
    };
  });

  const ownedRooms = Object.values(store.rooms || {}).filter(
    (r) => r && r.ownerUid === user.uid && r.status !== 'CLOSED'
  );
  ownedRooms.forEach((r) => syncRoomShopWallpaperExpiry(r, nowMs));

  const activeWallpapers = getActiveOwnedWallpapers(user.uid, nowMs).map((w) => {
    const def = getShopWallpaperById(w.wallpaperId);
    const expMs = new Date(w.expiresAt).getTime();
    const appliedRooms = ownedRooms
      .filter((r) => r.background?.mode === 'SHOP_WALLPAPER' && r.background.shopWallpaperId === w.wallpaperId)
      .map((r) => ({ id: r.id, title: r.title }));
    return {
      wallpaperId: w.wallpaperId,
      name: def?.name || w.wallpaperId,
      image: def?.image || `/assets/wallpapers/${w.wallpaperId}.webp`,
      accentHex: def?.accentHex || '#38B6FF',
      expiresAt: w.expiresAt,
      remainingMs: Math.max(0, expMs - nowMs),
      appliedRooms,
      isEquipped: appliedRooms.length > 0,
    };
  });

  const equippedBubbleId = getEffectiveChatBubbleId(user, nowMs) || 'default';
  const activeBubbles = getActiveOwnedChatBubbles(user.uid, nowMs).map((b) => {
    const def = getChatBubbleSkin(b.bubbleId);
    const expMs = b.expiresAt ? new Date(b.expiresAt).getTime() : null;
    return {
      bubbleId: b.bubbleId,
      name: def?.name || b.bubbleId,
      image: def?.image || `/assets/bubbles/${b.bubbleId}.png`,
      expiresAt: b.expiresAt,
      remainingMs: expMs !== null ? Math.max(0, expMs - nowMs) : null,
      isEquipped: equippedBubbleId === b.bubbleId,
    };
  });

  const activeMarriage =
    user.activeMarriageId && store.marriages?.[user.activeMarriageId]
      ? store.marriages[user.activeMarriageId]
      : null;
  const equippedRingId = activeMarriage?.ringId || null;
  const ownedRingIds = Array.isArray(user.ownedRingIds) ? user.ownedRingIds : [];
  const activeRings = ownedRingIds
    .map((ringId: string) => {
      const def = (store.ringCatalog || []).find((r) => r.ringId === ringId);
      return {
        ringId,
        name: def?.name || ringId,
        priceCoins: def?.priceCoins || 0,
        expiresAt: null as string | null,
        remainingMs: null as number | null,
        isEquipped: equippedRingId === ringId,
      };
    });

  const vipActive = user.vipSubscriptionStatus === 'ACTIVE';
  const effectiveVipLevel = getEffectiveVipLevel(user);
  const entranceState = getEntrancesCatalogForUser(user, nowMs);

  return {
    frames: activeFrames,
    entrances: activeEntrances,
    wallpapers: activeWallpapers,
    bubbles: activeBubbles,
    rings: activeRings,
    ownedRooms: ownedRooms.map((r) => ({
      id: r.id,
      title: r.title,
      roomCode: r.roomCode,
      background: r.background,
    })),
    equippedFrameId: user.frameId || 'default',
    equippedEntranceId: entranceState.equippedEntranceId,
    equippedBubbleId,
    equippedRingId,
    vipActive,
    effectiveVipLevel,
    walletBalance: getWallet(user.uid).balance,
    totalOwnedCount:
      activeFrames.length +
      activeEntrances.length +
      activeWallpapers.length +
      activeBubbles.length +
      activeRings.length,
  };
}
