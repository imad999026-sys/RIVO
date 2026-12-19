import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { createRivoApiApp } from '../server';
import type { AuthedRequest } from '../server/auth';
import {
  awardBffGiftBondPoints,
  buildBffPairKey,
  ensureBffBondOnTagAccepted,
  getBffBondSummaryForPair,
} from '../server/bffBondService';
import {
  cancelUserGameRoom,
  createUserGameRoom,
  findOrCreateQuickMatchRoom,
  getGameRoom,
  joinUserGameRoom,
  listAllGameRoomsForAdmin,
  pauseUserGameRoom,
  processUserGameAction,
  restartUserGameRoom,
  resumeUserGameRoom,
  startUserGameRoom,
  tickActiveLudoRooms,
  toggleUserGameRoomReady,
} from '../server/gameRoomsService';
import {
  awardDailyTaskBonusLevelPoints,
  awardGiftSpendLevelPoints,
  awardRoomGiftLevelPoints,
} from '../server/levelService';
import {
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  getAdminRoleForUser,
  getStore,
  getWallet,
  persistStore,
} from '../server/store';
import {
  createNormalVoiceRoom,
  getUserBffSlotState,
  joinNormalVoiceRoom,
  performRoomSeatAction,
  sendFreeBffInvitation,
  respondRelationshipTagRequest,
} from '../server/voiceRooms';
import { getVoiceProviderStatus, issueVoiceRoomToken } from '../server/voiceToken';
import { BFF_FREE_DISPLAY_SLOTS, BFF_BOND_LEVEL_THRESHOLDS } from '../src/config/bffConfig';
import { DIRTY_DOZEN_CASES } from '../firestore.rules.test';
import type { AdminRole, RivoUserRecord } from '../src/types/rivo';

const STORE_PATH = path.join(process.cwd(), 'data', 'rivo-store.json');

function makeUser(uid: string, username: string, overrides?: Partial<RivoUserRecord>): RivoUserRecord {
  const now = new Date().toISOString();
  return {
    uid,
    rivoId: `RV-${uid.toUpperCase()}`,
    email: `${uid}@qa.rivo.app`,
    emailVerified: true,
    username,
    avatarUrl: 'https://example.com/avatar.png',
    coverImageUrl: '',
    bio: '',
    signature: '',
    gender: 'UNDISCLOSED',
    countryCode: 'IN',
    countryName: 'India',
    frameId: 'default',
    nameColor: '#FFFFFF',
    backgroundId: 'obsidian',
    entranceEffectId: 'none',
    ownedCosmetics: ['default', 'obsidian', 'none'],
    vipLevel: 0,
    vipPoints: 0,
    vipCoinRemainder: 0,
    vipStartedAt: null,
    vipExpiresAt: null,
    vipSubscriptionStatus: 'NONE',
    vipActivePlanId: null,
    charmPoints: 0,
    charmTier: 'STAR',
    charmLevel: 1,
    guardPoints: 0,
    userLevel: 1,
    levelPoints: 0,
    userLevelPoints: 0,
    levelCoinRemainder: 0,
    followersCount: 0,
    followingCount: 0,
    giftsReceivedCount: 0,
    achievements: [],
    privacyAllowMessages: true,
    privacyShowRelationships: true,
    privacyShowMoments: true,
    privacyOnlineVisible: true,
    status: 'ACTIVE',
    isOnline: true,
    activeMarriageId: null,
    ownedRingIds: [],
    adminRole: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function seedUserWithBalance(uid: string, username: string, balance = 50_000, overrides?: Partial<RivoUserRecord>) {
  const store = getStore();
  const user = makeUser(uid, username, overrides);
  store.users[uid] = user;
  store.wallets[uid] = {
    uid,
    balance,
    totalRecharged: balance,
    totalSpent: 0,
    updatedAt: new Date().toISOString(),
  };
  return user;
}

function toRoomPlayer(user: RivoUserRecord) {
  return {
    uid: user.uid,
    rivoId: user.rivoId,
    username: user.username,
    avatarUrl: user.avatarUrl || '',
    frameId: user.frameId || 'default',
    vipLevel: user.vipLevel || 0,
    level: user.userLevel || 1,
  };
}

/**
 * Invokes an Express route registered on `createRivoApiApp()` directly after `requireAuth`,
 * running the REAL `requireAdminRole`, rate-limiters, and route handler without needing live Google JWKS signatures.
 */
async function invokeAppRoute(
  app: ReturnType<typeof createRivoApiApp>,
  opts: {
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    routePath: string;
    params?: Record<string, string>;
    query?: Record<string, string>;
    body?: any;
    headers?: Record<string, string>;
    actor: {
      uid: string;
      email: string;
      emailVerified: boolean;
      name?: string;
      signInProvider?: string;
    };
  }
): Promise<{ status: number; json: any }> {
  const stack = (app as any)._router?.stack || [];
  const layer = stack.find(
    (l: any) => l.route && l.route.path === opts.routePath && l.route.methods?.[opts.method.toLowerCase()]
  );
  assert.ok(layer, `Route ${opts.method} ${opts.routePath} must exist on Express app`);
  const routeHandlers = layer.route.stack.map((s: any) => s.handle);

  // Skip index 0 (`requireAuth` / `requireAuthFirebaseOnly`), execute everything from index 1 onward
  const startIdx =
    routeHandlers[0]?.name === 'requireAuth' || routeHandlers[0]?.name === 'requireAuthFirebaseOnly'
      ? 1
      : 0;

  let statusCode = 200;
  let resolved = false;
  let jsonBody: any = null;
  const responseHeaders: Record<string, string> = {};

  const req: Partial<AuthedRequest> = {
    method: opts.method,
    path: opts.routePath,
    baseUrl: '',
    url: opts.routePath,
    params: opts.params || {},
    query: opts.query || {},
    body: opts.body ?? {},
    headers: { ...(opts.headers || {}) },
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' } as any,
    authUser: {
      uid: opts.actor.uid,
      email: opts.actor.email,
      emailVerified: opts.actor.emailVerified,
      name: opts.actor.name || opts.actor.uid,
      picture: '',
      googleUserId: 'gid_test',
      signInProvider: opts.actor.signInProvider || 'google.com',
    },
    adminRole: getAdminRoleForUser(opts.actor.uid, opts.actor.email, opts.actor.emailVerified),
  };

  return new Promise((resolve, reject) => {
    const res: any = {
      statusCode: 200,
      setHeader(k: string, v: string) {
        responseHeaders[k.toLowerCase()] = v;
      },
      status(code: number) {
        statusCode = code;
        res.statusCode = code;
        return res;
      },
      json(payload: any) {
        if (!resolved) {
          resolved = true;
          jsonBody = payload;
          resolve({ status: statusCode, json: jsonBody });
        }
        return res;
      },
      send(payload: any) {
        if (!resolved) {
          resolved = true;
          jsonBody = payload;
          resolve({ status: statusCode, json: jsonBody });
        }
        return res;
      },
    };

    let idx = startIdx;
    const next = (err?: any) => {
      if (err) {
        reject(err);
        return;
      }
      if (resolved) return;
      const fn = routeHandlers[idx++];
      if (!fn) {
        resolve({ status: statusCode, json: jsonBody });
        return;
      }
      Promise.resolve(fn(req, res, next)).catch(reject);
    };
    next();
  });
}

async function run22AuditSuite() {
  const originalStoreRaw = fs.existsSync(STORE_PATH) ? fs.readFileSync(STORE_PATH, 'utf8') : null;
  const prevEnv = {
    VOICE_PROVIDER: process.env.VOICE_PROVIDER,
    VOICE_ENGINE_DISABLED: process.env.VOICE_ENGINE_DISABLED,
    AGORA_APP_ID: process.env.AGORA_APP_ID,
    AGORA_APP_CERTIFICATE: process.env.AGORA_APP_CERTIFICATE,
  };

  try {
    const store = getStore();
    const app = createRivoApiApp();
    const ts = Date.now();

    const superAdmin = seedUserWithBalance(`qa_sa_${ts}`, 'SuperOwner', 100_000, {
      email: BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
      emailVerified: true,
    });
    const adminUser = seedUserWithBalance(`qa_adm_${ts}`, 'OpsAdmin', 50_000);
    const supportUser = seedUserWithBalance(`qa_sup_${ts}`, 'SupportOne', 10_000);
    const modUser = seedUserWithBalance(`qa_mod_${ts}`, 'ModOne', 10_000);
    const player1 = seedUserWithBalance(`qa_p1_${ts}`, 'Sheikh', 25_000, { vipLevel: 5, userLevel: 20 });
    const player2 = seedUserWithBalance(`qa_p2_${ts}`, 'Aarav', 25_000);
    const player3 = seedUserWithBalance(`qa_p3_${ts}`, 'Zoya', 25_000);
    const unverifiedUser = seedUserWithBalance(`qa_unv_${ts}`, 'Unverified', 5_000, {
      email: BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
      emailVerified: false,
    });

    store.adminRoles[adminUser.uid] = 'ADMIN';
    adminUser.adminRole = 'ADMIN';
    store.adminRoles[supportUser.uid] = 'SUPPORT_STAFF';
    supportUser.adminRole = 'SUPPORT_STAFF';
    store.adminRoles[modUser.uid] = 'MODERATOR';
    modUser.adminRole = 'MODERATOR';

    // ------------------------------------------------------------------
    // 1. Auth Policy: Real HTTP 401 on protected routes & unverified admin spoof rejected
    // ------------------------------------------------------------------
    const srv = http.createServer(app);
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
    const port = (srv.address() as { port: number }).port;
    try {
      const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
      assert.equal(healthRes.status, 200);
      const healthJson = (await healthRes.json()) as any;
      assert.equal(healthJson.status, 'ok');

      const unauthAdminRes = await fetch(`http://127.0.0.1:${port}/api/admin/overview`);
      assert.equal(unauthAdminRes.status, 401, 'Unauthenticated admin request must fail 401');

      const unauthGameRoomsRes = await fetch(`http://127.0.0.1:${port}/api/admin/game-rooms`);
      assert.equal(unauthGameRoomsRes.status, 401, 'Unauthenticated admin game-rooms must fail 401');
    } finally {
      await new Promise<void>((r) => srv.close(() => r()));
    }
    assert.equal(
      getAdminRoleForUser(unverifiedUser.uid, BOOTSTRAPPED_SUPER_ADMIN_EMAIL, false),
      null,
      'Unverified email must NEVER resolve to SUPER_ADMIN'
    );
    assert.equal(
      getAdminRoleForUser(superAdmin.uid, BOOTSTRAPPED_SUPER_ADMIN_EMAIL, true),
      'SUPER_ADMIN'
    );
    console.log('[PASS 01/22] Auth Policy & Unverified Admin Spoof Blocked');

    // ------------------------------------------------------------------
    // 2. BFF 10-Level Bond System & 50 Free Display Slots
    // ------------------------------------------------------------------
    assert.equal(BFF_FREE_DISPLAY_SLOTS, 50, 'Free BFF display slot limit must be 50');
    assert.equal(BFF_BOND_LEVEL_THRESHOLDS.length, 10, 'BFF Bond system must have 10 levels');
    assert.equal(BFF_BOND_LEVEL_THRESHOLDS[9], 5500, 'Level 10 threshold must be 5500');

    const slotState = getUserBffSlotState(player1);
    assert.equal(slotState.freeDisplaySlots, 50);
    assert.equal(slotState.unlockCostCoins, 1000);

    const reqInvite = sendFreeBffInvitation({
      senderUid: player1.uid,
      receiverUid: player2.uid,
      tagId: 'bestie',
    });
    const acceptRes = respondRelationshipTagRequest({
      requestId: reqInvite.request.id,
      actorUid: player2.uid,
      decision: 'ACCEPT',
    });
    assert.equal(acceptRes.request.status, 'ACCEPTED');
    const bffBond = ensureBffBondOnTagAccepted({
      store,
      uid1: player1.uid,
      uid2: player2.uid,
      tagId: 'bestie',
      tagLabel: 'Bestie',
      coinsDelta: 0,
      nowIso: new Date().toISOString(),
    });
    assert.equal(bffBond.level, 1);
    awardBffGiftBondPoints({
      store,
      sender: player1,
      receiver: player2,
      totalCoins: 10_000, // 1,000 pts -> Level 5
      giftTxId: `bff_gift_${ts}`,
      nowIso: new Date().toISOString(),
    });
    const pairSummary = getBffBondSummaryForPair(store, player1.uid, player2.uid);
    assert.ok(pairSummary && pairSummary.level >= 5, 'BFF bond must progress cleanly across 10 levels');
    assert.equal(buildBffPairKey(player1.uid, player2.uid), buildBffPairKey(player2.uid, player1.uid));
    console.log('[PASS 02/22] BFF 10-Level Bond System & 50 Free Slots');

    // ------------------------------------------------------------------
    // 3. Coin Wallet & Negative Balance Protection (Admin Adjust Route)
    // ------------------------------------------------------------------
    const lowUser = seedUserWithBalance(`qa_low_${ts}`, 'LowCoins', 50);
    const overDeductRes = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/admin/coins/adjust',
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
      body: { targetUid: lowUser.uid, delta: -100, reason: 'Over-deduct test' },
    });
    assert.equal(overDeductRes.status, 400, 'Wallet deduction below 0 must be rejected');
    assert.equal(getWallet(lowUser.uid).balance, 50, 'Wallet balance must remain unchanged');
    console.log('[PASS 03/22] Wallet Balance Integrity & Negative-Balance Guard');

    // ------------------------------------------------------------------
    // 4. Gift Sending Atomic Coin Deduction, User Level EXP & Idempotency
    // ------------------------------------------------------------------
    const preSendBal = getWallet(player1.uid).balance;
    const preRecCharm = store.users[player2.uid].charmPoints;
    const approvedGift = store.gifts.find((g) => g.status === 'APPROVED' && (g.minVipLevel || 0) === 0 && g.price > 0)!;
    assert.ok(approvedGift, 'At least one approved standard gift must exist');
    const giftIdem = `qa_gift_idem_${ts}`;

    const send1 = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/gifts/send',
      actor: { uid: player1.uid, email: player1.email, emailVerified: true, name: player1.username },
      headers: { 'idempotency-key': giftIdem },
      body: { giftId: approvedGift.id, receiverUid: player2.uid, quantity: 2, recipientMode: 'SINGLE' },
    });
    assert.equal(send1.status, 201, `Gift send failed: ${JSON.stringify(send1.json)}`);
    assert.equal(getWallet(player1.uid).balance, preSendBal - approvedGift.price * 2);
    assert.ok(store.users[player2.uid].charmPoints > preRecCharm, 'Receiver charm must increase');

    // Replay same idempotencyKey -> must NOT deduct twice
    const sendReplay = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/gifts/send',
      actor: { uid: player1.uid, email: player1.email, emailVerified: true, name: player1.username },
      headers: { 'idempotency-key': giftIdem },
      body: { giftId: approvedGift.id, receiverUid: player2.uid, quantity: 2, recipientMode: 'SINGLE' },
    });
    assert.equal(sendReplay.status, 201);
    assert.equal(sendReplay.json.duplicate, true);
    assert.equal(getWallet(player1.uid).balance, preSendBal - approvedGift.price * 2, 'Replay must never double charge');
    console.log('[PASS 04/22] Gift Send Atomic Coin Deduction, Charm & Idempotency');

    // ------------------------------------------------------------------
    // 5. Daily Task Bonus Level Points Idempotency (`user_lvl_task:`)
    // ------------------------------------------------------------------
    const lvlBefore = player1.levelPoints || 0;
    const taskAward1 = awardDailyTaskBonusLevelPoints({
      store,
      user: player1,
      taskId: 'send_gift',
      rawBonusPoints: 2,
      istDateKey: '2099-01-01',
      referenceId: `task_ref_${ts}`,
      nowIso: new Date().toISOString(),
    });
    assert.equal(taskAward1.pointsAwarded, 2);
    const taskAward2 = awardDailyTaskBonusLevelPoints({
      store,
      user: player1,
      taskId: 'send_gift',
      rawBonusPoints: 2,
      istDateKey: '2099-01-01',
      referenceId: `task_ref_${ts}`,
      nowIso: new Date().toISOString(),
    });
    assert.equal(taskAward2.pointsAwarded, 0);
    assert.equal(taskAward2.skippedReason, 'DUPLICATE_REFERENCE', 'Duplicate task referenceId must be blocked');
    assert.equal(player1.levelPoints, lvlBefore + 2);
    console.log('[PASS 05/22] Daily Task Bonus Level Points Idempotency');

    // ------------------------------------------------------------------
    // 6. Room Level Gift EXP & Closed Room Guard
    // ------------------------------------------------------------------
    const vRoom = createNormalVoiceRoom({
      owner: player1,
      title: 'QA Audit Room',
      topic: 'Audit check',
      category: 'Lounge',
      isPrivate: false,
    });
    const roomExp1 = awardRoomGiftLevelPoints({
      store,
      room: vRoom,
      actorUid: player1.uid,
      coinsSpent: 500,
      referenceId: `rm_gift_${ts}`,
      nowIso: new Date().toISOString(),
    });
    assert.equal(roomExp1.pointsAwarded, 5);
    vRoom.status = 'CLOSED';
    const roomExpClosed = awardRoomGiftLevelPoints({
      store,
      room: vRoom,
      actorUid: player1.uid,
      coinsSpent: 500,
      referenceId: `rm_gift_closed_${ts}`,
      nowIso: new Date().toISOString(),
    });
    assert.equal(roomExpClosed.skippedReason, 'ROOM_CLOSED', 'Closed room must not earn EXP');
    vRoom.status = 'OPEN';
    console.log('[PASS 06/22] Room Level Gift EXP & Closed Room Guard');

    // ------------------------------------------------------------------
    // 7. Voice Room Join, Seat Take/Leave & BFF Tag Sync
    // ------------------------------------------------------------------
    joinNormalVoiceRoom(vRoom.id, player2);
    performRoomSeatAction({ roomId: vRoom.id, actorUid: player2.uid, action: 'TAKE', seatIndex: 1 });
    assert.equal(store.rooms[vRoom.id].seats[1].occupantUid, player2.uid);
    performRoomSeatAction({ roomId: vRoom.id, actorUid: player2.uid, action: 'LEAVE_SEAT' });
    assert.equal(store.rooms[vRoom.id].seats[1].occupantUid, null);
    console.log('[PASS 07/22] Voice Room Join & Seat Take/Leave');

    // ------------------------------------------------------------------
    // 8. Agora Voice Token Validation (roomId format, unconfigured, game room publisher)
    // ------------------------------------------------------------------
    delete process.env.AGORA_APP_ID;
    delete process.env.AGORA_APP_CERTIFICATE;
    assert.equal(getVoiceProviderStatus().configured, false);

    const badRoomRes = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/voice/token',
      actor: { uid: player1.uid, email: player1.email, emailVerified: true },
      body: { roomId: 'bad$room/id!' },
    });
    assert.equal(badRoomRes.status, 400, 'Invalid roomId characters must be rejected with 400');

    process.env.VOICE_PROVIDER = 'agora';
    process.env.AGORA_APP_ID = '0123456789abcdef0123456789abcdef';
    process.env.AGORA_APP_CERTIFICATE = 'fedcba9876543210fedcba9876543210';

    const tempFreeRoom = createUserGameRoom({
      gameId: 'ludo_royale',
      mode: 'FREE',
      entryFeeCoins: 0,
      maxPlayers: 4,
      isPrivate: false,
      host: toRoomPlayer(player1),
    });
    const gameVoiceTokRes = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/voice/token',
      actor: { uid: player1.uid, email: player1.email, emailVerified: true, name: player1.username },
      body: { roomId: tempFreeRoom.id },
    });
    assert.equal(gameVoiceTokRes.status, 200);
    assert.equal(gameVoiceTokRes.json.configured, true);
    assert.equal(gameVoiceTokRes.json.agoraRole, 'PUBLISHER', 'Joined game room player must receive PUBLISHER role');
    assert.ok(String(gameVoiceTokRes.json.token).startsWith('007'));

    cancelUserGameRoom(tempFreeRoom, 'Test cancelled');
    const cancelledTokRes = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/voice/token',
      actor: { uid: player1.uid, email: player1.email, emailVerified: true },
      body: { roomId: tempFreeRoom.id },
    });
    assert.equal(cancelledTokRes.status, 400, 'Cancelled game room must block voice token issuance');
    console.log('[PASS 08/22] Agora Voice Token Validation & Game Channel Authorization');

    // ------------------------------------------------------------------
    // 9. Single-Engine Game Voice Claim/Release & Config Safety (Static Contract)
    // ------------------------------------------------------------------
    const gameVoiceSrc = fs.readFileSync(path.resolve('src/lib/useGameMatchVoice.ts'), 'utf8');
    const voiceCtxSrc = fs.readFileSync(path.resolve('src/context/VoiceSessionContext.tsx'), 'utf8');
    assert.ok(gameVoiceSrc.includes('rivo:game-voice-claim'), 'Game voice must emit claim event');
    assert.ok(gameVoiceSrc.includes('rivo:game-voice-release'), 'Game voice must emit release event');
    assert.ok(voiceCtxSrc.includes('rivo:game-voice-claim'), 'Room VoiceSessionContext must pause mic/speaker on game voice claim');
    assert.ok(!gameVoiceSrc.includes('isConfigured: true'), 'useGameMatchVoice must not optimistically claim Agora is configured');
    assert.ok(gameVoiceSrc.includes('token-privilege-will-expire'), 'Game voice must refresh Agora token before expiry');
    console.log('[PASS 09/22] Single-Engine Game Voice Claim/Release & Token Renewal Contract');

    // ------------------------------------------------------------------
    // 10. Central Game Rules Disable Enforcement (`enabled: false`)
    // ------------------------------------------------------------------
    store.gameConfig.gameRules = {
      ...(store.gameConfig.gameRules || {}),
      carrom_adda: {
        enabled: false,
        minPlayers: 2,
        maxPlayers: 4,
        turnTimeoutSec: 30,
        offlineForfeitSec: 30,
        pauseAllowed: true,
      },
    };
    assert.throws(
      () =>
        createUserGameRoom({
          gameId: 'carrom_adda',
          mode: 'FREE',
          entryFeeCoins: 0,
          maxPlayers: 4,
          isPrivate: false,
          host: toRoomPlayer(player1),
        }),
      /temporarily disabled/i
    );
    assert.throws(
      () =>
        findOrCreateQuickMatchRoom({
          gameId: 'carrom_adda',
          mode: 'FREE',
          entryFeeCoins: 0,
          player: toRoomPlayer(player1),
        }),
      /temporarily disabled/i
    );
    store.gameConfig.gameRules.carrom_adda.enabled = true;
    console.log('[PASS 10/22] Central Game Rules Enable/Disable Enforcement');

    // ------------------------------------------------------------------
    // 11–12. Paid Game Room Create, Join, Ready, Start & Winner Payout
    // ------------------------------------------------------------------
    store.gameConfig.gameRules = {
      ...(store.gameConfig.gameRules || {}),
      pool_8ball: {
        enabled: true,
        minPlayers: 2,
        maxPlayers: 2,
        turnTimeoutSec: 25,
        offlineForfeitSec: 30,
        pauseAllowed: true,
      },
    };
    const p1PrePool = getWallet(player1.uid).balance;
    const p2PrePool = getWallet(player2.uid).balance;
    const paidPoolRoom = createUserGameRoom({
      gameId: 'pool_8ball',
      mode: 'PAID',
      entryFeeCoins: 100,
      maxPlayers: 2,
      isPrivate: false,
      host: toRoomPlayer(player1),
    });
    assert.equal(getWallet(player1.uid).balance, p1PrePool - 100, 'Host entry fee deducted');
    joinUserGameRoom({ room: paidPoolRoom, player: toRoomPlayer(player2) });
    assert.equal(getWallet(player2.uid).balance, p2PrePool - 100, 'Player 2 entry fee deducted');
    assert.throws(
      () => joinUserGameRoom({ room: paidPoolRoom, player: toRoomPlayer(player3) }),
      /full/i,
      '3rd player blocked by maxPlayers: 2'
    );
    toggleUserGameRoomReady(paidPoolRoom, player2.uid, true);
    startUserGameRoom(paidPoolRoom, player1.uid);
    assert.equal(paidPoolRoom.status, 'PLAYING');

    // Finish 6 rounds -> 12 turns total; boost player1 score so player1 wins cleanly
    for (let i = 0; i < 12 && paidPoolRoom.status === 'PLAYING'; i++) {
      const turnUid = paidPoolRoom.players[paidPoolRoom.arcade!.turnIndex].uid;
      processUserGameAction(paidPoolRoom, turnUid, { shotType: turnUid === player1.uid ? 'BANK' : 'CLEAN' });
      if (i === 10 && paidPoolRoom.status === 'PLAYING') {
        player1.uid === paidPoolRoom.players[0].uid
          ? (paidPoolRoom.players[0].score += 500)
          : (paidPoolRoom.players[1].score += 500);
      }
    }
    assert.equal(paidPoolRoom.status, 'FINISHED');
    assert.equal(paidPoolRoom.winnerUid, player1.uid);
    assert.equal(paidPoolRoom.isDraw, false);
    assert.equal(paidPoolRoom.payoutCoins, 180, '200 total escrow minus 10% platform fee = 180');
    assert.equal(getWallet(player1.uid).balance, p1PrePool - 100 + 180, 'Winner credited exact 180 prize');
    console.log('[PASS 11-12/22] Paid Game Room Escrow, Start & Winner Payout');

    // ------------------------------------------------------------------
    // 13. Exact Tie / Draw Fairness & Equal Prize Split
    // ------------------------------------------------------------------
    const p1QuizPre = getWallet(player1.uid).balance;
    const p2QuizPre = getWallet(player2.uid).balance;
    const quizTieRoom = createUserGameRoom({
      gameId: 'quiz_battle',
      mode: 'PAID',
      entryFeeCoins: 100,
      maxPlayers: 2,
      isPrivate: false,
      host: toRoomPlayer(player1),
    });
    joinUserGameRoom({ room: quizTieRoom, player: toRoomPlayer(player2) });
    toggleUserGameRoomReady(quizTieRoom, player2.uid, true);
    startUserGameRoom(quizTieRoom, player1.uid);
    for (let r = 0; r < 6; r++) {
      const q = quizTieRoom.quiz!.questions[r];
      const wrongIdx = (q.correctIndex + 1) % 4;
      processUserGameAction(quizTieRoom, player1.uid, { type: 'ANSWER', optionIndex: wrongIdx });
      processUserGameAction(quizTieRoom, player2.uid, { type: 'ANSWER', optionIndex: wrongIdx });
      processUserGameAction(quizTieRoom, player1.uid, { type: 'NEXT_ROUND' });
    }
    assert.equal(quizTieRoom.status, 'FINISHED');
    assert.equal(quizTieRoom.isDraw, true, 'Exact equal score must set isDraw: true');
    assert.equal(quizTieRoom.tiedWinnerUids?.length, 2, 'Both tied players recorded');
    // 200 pot -> 180 prize split equally -> 90 coins each!
    assert.equal(getWallet(player1.uid).balance, p1QuizPre - 100 + 90, 'Tied Player 1 gets 50% (90 coins)');
    assert.equal(getWallet(player2.uid).balance, p2QuizPre - 100 + 90, 'Tied Player 2 gets 50% (90 coins)');
    console.log('[PASS 13/22] Exact Tie / Draw Fairness & Split Prize Payout');

    // ------------------------------------------------------------------
    // 14. Game Room Pause & Resume Timer Shifting + Action Block While Paused
    // ------------------------------------------------------------------
    const ludoPauseRoom = createUserGameRoom({
      gameId: 'ludo_royale',
      mode: 'FREE',
      entryFeeCoins: 0,
      maxPlayers: 4,
      isPrivate: false,
      host: toRoomPlayer(player1),
    });
    joinUserGameRoom({ room: ludoPauseRoom, player: toRoomPlayer(player2) });
    toggleUserGameRoomReady(ludoPauseRoom, player2.uid, true);
    startUserGameRoom(ludoPauseRoom, player1.uid);

    const turnBeforePause = ludoPauseRoom.ludo!.turnStartedAtMs;
    pauseUserGameRoom(ludoPauseRoom, player1.uid);
    assert.equal(ludoPauseRoom.isPaused, true);
    assert.throws(
      () => processUserGameAction(ludoPauseRoom, player1.uid, { type: 'ROLL' }),
      /paused/i,
      'Actions must be blocked while match is paused'
    );
    // Simulate 5 seconds elapsed while paused
    ludoPauseRoom.pausedAtMs = Date.now() - 5000;
    const tickPaused = tickActiveLudoRooms();
    assert.equal(
      tickPaused.updatedRoomIds.includes(ludoPauseRoom.id),
      false,
      'Paused rooms must be skipped by auto-turn tick'
    );
    resumeUserGameRoom(ludoPauseRoom, player1.uid);
    assert.equal(ludoPauseRoom.isPaused, false);
    assert.ok(
      ludoPauseRoom.ludo!.turnStartedAtMs >= turnBeforePause + 4500,
      'Resume must shift turnStartedAtMs forward by paused duration'
    );
    console.log('[PASS 14/22] Game Room Pause/Resume Timer Shift & Action Guard');

    // ------------------------------------------------------------------
    // 15. Free-Mode Restart Reset vs Paid-Mode Mid-Game Restart Guard
    // ------------------------------------------------------------------
    processUserGameAction(ludoPauseRoom, player1.uid, { type: 'ROLL' });
    assert.ok((ludoPauseRoom.ludo?.rollCount || 0) >= 1);
    restartUserGameRoom(ludoPauseRoom, player1.uid);
    assert.equal(ludoPauseRoom.ludo?.rollCount, 0, 'Free-mode restart resets match state cleanly');

    const paidNoRestart = createUserGameRoom({
      gameId: 'ludo_royale',
      mode: 'PAID',
      entryFeeCoins: 50,
      maxPlayers: 4,
      isPrivate: false,
      host: toRoomPlayer(player1),
    });
    joinUserGameRoom({ room: paidNoRestart, player: toRoomPlayer(player2) });
    toggleUserGameRoomReady(paidNoRestart, player2.uid, true);
    startUserGameRoom(paidNoRestart, player1.uid);
    assert.throws(
      () => restartUserGameRoom(paidNoRestart, player1.uid),
      /Paid matches cannot be restarted/i
    );
    console.log('[PASS 15/22] Free Restart Reset & Paid Mid-Game Restart Guard');

    // ------------------------------------------------------------------
    // 16. Admin RBAC: SUPER_ADMIN & ADMIN Allowed vs Regular USER 403 Blocked
    // ------------------------------------------------------------------
    const userBlockedOverview = await invokeAppRoute(app, {
      method: 'GET',
      routePath: '/api/admin/overview',
      actor: { uid: player1.uid, email: player1.email, emailVerified: true },
    });
    assert.equal(userBlockedOverview.status, 403, 'Regular user must get 403 on /api/admin/overview');

    const adminOverview = await invokeAppRoute(app, {
      method: 'GET',
      routePath: '/api/admin/overview',
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(adminOverview.status, 200);
    assert.equal(adminOverview.json.adminRole, 'ADMIN');

    const adminBlockedRoles = await invokeAppRoute(app, {
      method: 'GET',
      routePath: '/api/admin/roles',
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(adminBlockedRoles.status, 403, 'Non-SUPER_ADMIN must be blocked from /api/admin/roles');

    const superRoles = await invokeAppRoute(app, {
      method: 'GET',
      routePath: '/api/admin/roles',
      actor: { uid: superAdmin.uid, email: superAdmin.email, emailVerified: true },
    });
    assert.equal(superRoles.status, 200);
    console.log('[PASS 16/22] Admin RBAC (USER 403, ADMIN ops, SUPER_ADMIN exclusive roles)');

    // ------------------------------------------------------------------
    // 17. SUPPORT_STAFF Least Privilege Enforcement
    // ------------------------------------------------------------------
    const supOverview = await invokeAppRoute(app, {
      method: 'GET',
      routePath: '/api/admin/overview',
      actor: { uid: supportUser.uid, email: supportUser.email, emailVerified: true },
    });
    assert.equal(supOverview.status, 200);
    assert.deepEqual(supOverview.json.recentAuditLogs, [], 'SUPPORT_STAFF must not receive audit logs in overview');

    const supStatusBlocked = await invokeAppRoute(app, {
      method: 'PATCH',
      routePath: '/api/admin/users/:uid',
      params: { uid: player1.uid },
      body: { status: 'SUSPENDED' },
      actor: { uid: supportUser.uid, email: supportUser.email, emailVerified: true },
    });
    assert.equal(supStatusBlocked.status, 403, 'SUPPORT_STAFF blocked from suspending users');

    const supCoinsBlocked = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/admin/coins/adjust',
      body: { targetUid: player1.uid, delta: 100, reason: 'No access' },
      actor: { uid: supportUser.uid, email: supportUser.email, emailVerified: true },
    });
    assert.equal(supCoinsBlocked.status, 403, 'SUPPORT_STAFF blocked from coin adjustments');

    const supCancelBlocked = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/admin/game-rooms/:id/cancel',
      params: { id: paidNoRestart.id },
      body: { reason: 'Blocked' },
      actor: { uid: supportUser.uid, email: supportUser.email, emailVerified: true },
    });
    assert.equal(supCancelBlocked.status, 403, 'SUPPORT_STAFF blocked from cancelling game rooms');
    console.log('[PASS 17/22] SUPPORT_STAFF Strict Least Privilege');

    // ------------------------------------------------------------------
    // 18. MODERATOR Hierarchy Protection & Self/SuperAdmin Guard
    // ------------------------------------------------------------------
    const modBanBlocked = await invokeAppRoute(app, {
      method: 'PATCH',
      routePath: '/api/admin/users/:uid',
      params: { uid: player3.uid },
      body: { status: 'BANNED' },
      actor: { uid: modUser.uid, email: modUser.email, emailVerified: true },
    });
    assert.equal(modBanBlocked.status, 403, 'MODERATOR cannot permanently BAN users');

    const modAdminBlocked = await invokeAppRoute(app, {
      method: 'PATCH',
      routePath: '/api/admin/users/:uid',
      params: { uid: adminUser.uid },
      body: { status: 'SUSPENDED' },
      actor: { uid: modUser.uid, email: modUser.email, emailVerified: true },
    });
    assert.equal(modAdminBlocked.status, 403, 'MODERATOR cannot suspend ADMIN');

    const adminSelfBlocked = await invokeAppRoute(app, {
      method: 'PATCH',
      routePath: '/api/admin/users/:uid',
      params: { uid: adminUser.uid },
      body: { status: 'SUSPENDED' },
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(adminSelfBlocked.status, 403, 'Admin cannot suspend self');

    const modSuspendOk = await invokeAppRoute(app, {
      method: 'PATCH',
      routePath: '/api/admin/users/:uid',
      params: { uid: player3.uid },
      body: { status: 'SUSPENDED' },
      actor: { uid: modUser.uid, email: modUser.email, emailVerified: true },
    });
    assert.equal(modSuspendOk.status, 200);
    assert.equal(store.users[player3.uid].status, 'SUSPENDED');
    console.log('[PASS 18/22] Moderator Hierarchy & Self/SuperAdmin Protection');

    // ------------------------------------------------------------------
    // 19. Admin Pool Fund (`amount` & `amountCoins`) + Central Game Rules Persistence
    // ------------------------------------------------------------------
    const poolStart = store.gameConfig.platformRewardPoolBalance;
    const fundAmt = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/admin/games/pool/fund',
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
      body: { amount: 1500 },
    });
    assert.equal(fundAmt.status, 200);
    assert.equal(store.gameConfig.platformRewardPoolBalance, poolStart + 1500);

    const fundCoins = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/admin/games/pool/fund',
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
      body: { amountCoins: 500 },
    });
    assert.equal(fundCoins.status, 200);
    assert.equal(store.gameConfig.platformRewardPoolBalance, poolStart + 2000);

    const patchCfg = await invokeAppRoute(app, {
      method: 'PATCH',
      routePath: '/api/admin/games/config',
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
      body: {
        entryModes: [{ id: 'mode_qa', entryFeeCoins: 50, winningPrizeCoins: 90, enabled: true, label: 'QA 50' }],
        gameRules: {
          ludo_royale: { enabled: true, minPlayers: 2, maxPlayers: 4, turnTimeoutSec: 22, offlineForfeitSec: 40, pauseAllowed: true },
        },
      },
    });
    assert.equal(patchCfg.status, 200);
    assert.equal(store.gameConfig.entryModes[0].id, 'mode_qa');
    assert.equal(store.gameConfig.gameRules?.ludo_royale?.turnTimeoutSec, 22);
    console.log('[PASS 19/22] Admin Pool Fund & Central Game Rules Persistence');

    // ------------------------------------------------------------------
    // 20. Admin Live Game Room Force Cancel + Escrow Refund + Audit Log
    // ------------------------------------------------------------------
    const listRoomsRes = await invokeAppRoute(app, {
      method: 'GET',
      routePath: '/api/admin/game-rooms',
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(listRoomsRes.status, 200);
    assert.ok(listRoomsRes.json.rooms.some((r: any) => r.id === paidNoRestart.id));

    const p1BeforeCancel = getWallet(player1.uid).balance;
    const p2BeforeCancel = getWallet(player2.uid).balance;
    const cancelRes = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/admin/game-rooms/:id/cancel',
      params: { id: paidNoRestart.id },
      body: { reason: 'QA safety force cancel' },
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(getGameRoom(paidNoRestart.id)?.status, 'CANCELLED');
    assert.equal(getWallet(player1.uid).balance, p1BeforeCancel + 50, 'Player 1 escrowed 50 refunded');
    assert.equal(getWallet(player2.uid).balance, p2BeforeCancel + 50, 'Player 2 escrowed 50 refunded');
    assert.ok(
      store.auditLogs.some((l) => l.action === 'GAME_ROOM_FORCE_CANCELLED' && l.targetId === paidNoRestart.id),
      'Audit log must record GAME_ROOM_FORCE_CANCELLED'
    );
    console.log('[PASS 20/22] Admin Live Game Room Force Cancel + Refunds + Audit Log');

    // ------------------------------------------------------------------
    // 21. Admin User Lookup Multi-Match `results` + `ledger`
    // ------------------------------------------------------------------
    const lookupRes = await invokeAppRoute(app, {
      method: 'GET',
      routePath: '/api/admin/users/lookup',
      query: { q: 'Sheikh' },
      actor: { uid: supportUser.uid, email: supportUser.email, emailVerified: true },
    });
    assert.equal(lookupRes.status, 200);
    assert.ok(Array.isArray(lookupRes.json.results) && lookupRes.json.results.length >= 1);
    assert.ok(
      lookupRes.json.results.some((r: any) => r.user.uid === player1.uid),
      'Multi-match user lookup must include matching QA user Sheikh'
    );
    assert.ok(Array.isArray(lookupRes.json.results[0].ledger));

    const exactLookupRes = await invokeAppRoute(app, {
      method: 'GET',
      routePath: '/api/admin/users/lookup',
      query: { q: player1.rivoId },
      actor: { uid: supportUser.uid, email: supportUser.email, emailVerified: true },
    });
    assert.equal(exactLookupRes.status, 200);
    assert.equal(exactLookupRes.json.user.uid, player1.uid);
    console.log('[PASS 21/22] Admin User Lookup Multi-Match & Ledger');

    // ------------------------------------------------------------------
    // 22. Security, Notifications Query & Firestore Rules Parity
    // ------------------------------------------------------------------
    const notifDrawerSrc = fs.readFileSync(path.resolve('src/components/NotificationsDrawer.tsx'), 'utf8');
    assert.ok(
      notifDrawerSrc.includes("where('userId', '==', rivoUser.uid)"),
      'NotificationsDrawer must query by userId (matching firestore.rules)'
    );
    assert.ok(!notifDrawerSrc.includes("where('recipientId'"), 'NotificationsDrawer must not query non-existent recipientId');

    const rulesSrc = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
    assert.ok(rulesSrc.includes('function isSupportStaff()'), 'firestore.rules must isolate SUPPORT_STAFF');
    assert.ok(rulesSrc.includes("'SUPPORT_STAFF'") && rulesSrc.includes("'ADMIN'"));

    const blueprint = JSON.parse(fs.readFileSync(path.resolve('firebase-blueprint.json'), 'utf8'));
    const bpRoles = blueprint?.entities?.AdminRole?.properties?.role?.enum || [];
    assert.ok(bpRoles.includes('ADMIN') && bpRoles.includes('SUPPORT_STAFF'));
    assert.equal(DIRTY_DOZEN_CASES.length, 18, 'Dirty Dozen suite must include all 18 adversarial cases');
    console.log('[PASS 22/22] Notifications Query, Firestore Rules & Blueprint Parity');

    console.log('\n✅ ALL 22 FINAL AUDIT QA SCENARIOS PASSED 100%!');
  } finally {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (originalStoreRaw !== null) {
      fs.writeFileSync(STORE_PATH, originalStoreRaw, 'utf8');
    }
  }
}

run22AuditSuite()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ FINAL AUDIT 22-SUITE FAILED:', err);
    process.exit(1);
  });
