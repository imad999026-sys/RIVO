import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import { createRivoApiApp } from '../server';
import {
  getVoiceProviderStatus,
  issueVoiceRoomToken,
  sanitizeAgoraChannelId,
} from '../server/voiceToken';
import { createUserGameRoom, joinUserGameRoom, startUserGameRoom, toggleGameRoomVoice } from '../server/gameRoomsService';
import { getStore } from '../server/store';
import type { RivoUserRecord, VoiceRoom } from '../src/types/rivo';

function makeFakeHex32(seed: string): string {
  return crypto.createHash('sha256').update(seed).digest('hex').slice(0, 32);
}

function seedUser(uid: string, username: string, email: string): RivoUserRecord {
  const now = new Date().toISOString();
  const store = getStore();
  const user: RivoUserRecord = {
    uid,
    rivoId: `RV-${uid.toUpperCase()}`,
    email,
    emailVerified: true,
    username,
    avatarUrl: 'https://example.com/a.png',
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
  };
  store.users[uid] = user;
  store.wallets[uid] = {
    uid,
    balance: 1000,
    totalRecharged: 1000,
    totalSpent: 0,
    updatedAt: now,
  };
  return user;
}

async function invoke(
  app: express.Express,
  params: {
    method: 'GET' | 'POST';
    url: string;
    body?: unknown;
    actor?: { uid: string; email: string; emailVerified: boolean; name?: string } | null;
  }
): Promise<{ status: number; json: any; rawText: string }> {
  const stack = (app as any)._router?.stack || [];
  const layer = stack.find(
    (l: any) => l.route && l.route.path === params.url && l.route.methods?.[params.method.toLowerCase()]
  );
  assert.ok(layer, `Route not registered: ${params.method} ${params.url}`);
  const handlers: any[] = layer.route.stack.map((s: any) => s.handle);
  // Keep requireAuth when actor is absent (or for public /api/health); skip only requireAuth when injecting verified actor
  const chain = params.actor && handlers.length >= 2 ? handlers.slice(1) : handlers;

  return new Promise((resolve, reject) => {
    const req: any = {
      method: params.method,
      path: params.url,
      baseUrl: '',
      url: params.url,
      originalUrl: params.url,
      params: {},
      query: {},
      body: params.body || {},
      headers: {
        'content-type': 'application/json',
        host: 'localhost:3000',
      },
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
      authUser: params.actor
        ? {
            uid: params.actor.uid,
            email: params.actor.email,
            emailVerified: params.actor.emailVerified,
            name: params.actor.name || params.actor.uid,
            picture: '',
            googleUserId: 'gid_test',
            signInProvider: 'google.com',
          }
        : undefined,
    };

    let settled = false;
    let statusCode = 200;
    const headers: Record<string, string> = {};
    const finish = (payload: any) => {
      if (settled) return;
      settled = true;
      const rawText = typeof payload === 'string' ? payload : JSON.stringify(payload ?? {});
      let json: any = null;
      try {
        json = typeof payload === 'object' ? payload : JSON.parse(rawText);
      } catch {
        json = null;
      }
      resolve({ status: statusCode, json, rawText });
    };
    const res: any = {
      get statusCode() {
        return statusCode;
      },
      set statusCode(v: number) {
        statusCode = v;
      },
      setHeader(k: string, v: string) {
        headers[k.toLowerCase()] = v;
      },
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: any) {
        finish(payload);
        return this;
      },
      send(payload: any) {
        finish(payload);
        return this;
      },
      end(payload: any) {
        finish(payload);
        return this;
      },
    };

    let idx = 0;
    const next = (err?: any) => {
      if (err) return reject(err);
      if (settled) return;
      const fn = chain[idx++];
      if (!fn) return finish({});
      try {
        const ret = fn(req, res, next);
        if (ret && typeof ret.catch === 'function') {
          ret.catch(reject);
        }
      } catch (e) {
        reject(e);
      }
    };
    next();
  });
}

async function run() {
  const savedAppId = process.env.AGORA_APP_ID;
  const savedAppCert = process.env.AGORA_APP_CERTIFICATE;
  const savedProvider = process.env.VOICE_PROVIDER;
  const savedDisabled = process.env.VOICE_ENGINE_DISABLED;

  // Deterministic synthetic 32-char hex values ONLY in test memory (never real credentials)
  const testAppId = makeFakeHex32('unit-test-agora-app-id');
  const testAppCert = makeFakeHex32('unit-test-agora-app-cert');

  try {
    // 1. Unconfigured fail-closed check
    delete process.env.AGORA_APP_ID;
    delete process.env.AGORA_APP_CERTIFICATE;
    delete process.env.VOICE_PROVIDER;
    delete process.env.VOICE_ENGINE_DISABLED;

    const uncfg = getVoiceProviderStatus();
    assert.equal(uncfg.configured, false);
    assert.equal(uncfg.provider, 'agora');
    assert.deepEqual(uncfg.missingEnv, ['AGORA_APP_ID', 'AGORA_APP_CERTIFICATE']);
    console.log('PASS [1]: Unconfigured server fails closed with honest missingEnv list');

    // 2. Invalid format check
    process.env.AGORA_APP_ID = 'not-a-hex-id';
    process.env.AGORA_APP_CERTIFICATE = 'short';
    const badFmt = getVoiceProviderStatus();
    assert.equal(badFmt.configured, false);
    assert.match(badFmt.error || '', /32-char hex/i);
    console.log('PASS [2]: Invalid Agora credential format rejected cleanly');

    // 3. Valid quoted env vars are stripped and read accurately
    process.env.AGORA_APP_ID = `"${testAppId}"`;
    process.env.AGORA_APP_CERTIFICATE = `'${testAppCert}'`;
    const okStatus = getVoiceProviderStatus();
    assert.equal(okStatus.configured, true);
    assert.equal(okStatus.provider, 'agora');
    assert.deepEqual(okStatus.missingEnv, []);
    console.log('PASS [3]: Quoted AGORA_APP_ID & AGORA_APP_CERTIFICATE parsed accurately');

    // 4. Token generation (AccessToken2 v007, distinct roles, deterministic channel sanitization)
    const longUnsafeRoom = 'game_match::' + 'x'.repeat(80);
    const chA = sanitizeAgoraChannelId(longUnsafeRoom);
    const chB = sanitizeAgoraChannelId(longUnsafeRoom);
    assert.equal(chA, chB);
    assert.ok(Buffer.byteLength(chA, 'utf8') <= 64);

    const pubTok = await issueVoiceRoomToken({
      roomId: longUnsafeRoom,
      uid: 'alice',
      displayName: 'Alice',
      role: 'publisher',
    });
    const subTok = await issueVoiceRoomToken({
      roomId: longUnsafeRoom,
      uid: 'bob',
      displayName: 'Bob',
      role: 'subscriber',
    });
    assert.equal(pubTok.configured, true);
    assert.equal(pubTok.provider, 'agora');
    assert.equal(pubTok.channelId, subTok.channelId);
    assert.equal(pubTok.agoraRole, 'PUBLISHER');
    assert.equal(subTok.agoraRole, 'SUBSCRIBER');
    assert.equal(pubTok.ttlSec, 3600);
    assert.equal(pubTok.renewBeforeSec, 300);
    assert.ok(pubTok.token?.startsWith('007'), 'Expected Agora AccessToken2 (007...)');
    assert.ok(subTok.token?.startsWith('007'), 'Expected Agora AccessToken2 (007...)');
    assert.notEqual(pubTok.token, subTok.token);
    assert.equal(JSON.stringify(pubTok).includes(testAppCert), false, 'Certificate must never appear in token response');
    console.log('PASS [4]: Secure AccessToken2 generated with role separation & zero certificate exposure');

    // 5. Express HTTP verification (health, status, auth, game room, VC room)
    const app = createRivoApiApp();
    const u1 = seedUser('av_u1', 'VoiceAlice', 'alice@gmail.com');
    const u2 = seedUser('av_u2', 'VoiceBob', 'bob@gmail.com');
    const u3 = seedUser('av_u3', 'VoiceEve', 'eve@gmail.com');
    const a1 = { uid: u1.uid, email: u1.email, emailVerified: true };
    const a2 = { uid: u2.uid, email: u2.email, emailVerified: true };
    const a3 = { uid: u3.uid, email: u3.email, emailVerified: true };

    const healthRes = await invoke(app, { method: 'GET', url: '/api/health' });
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.json.voiceConfigured, true);
    assert.equal(healthRes.json.agoraConfigured, true);
    assert.equal(healthRes.rawText.includes(testAppCert), false);

    // Unauthenticated callers rejected (401)
    const unauthStatus = await invoke(app, { method: 'GET', url: '/api/voice/status' });
    assert.equal(unauthStatus.status, 401);
    const unauthToken = await invoke(app, {
      method: 'POST',
      url: '/api/voice/token',
      body: { roomId: 'room_1' },
    });
    assert.equal(unauthToken.status, 401);

    // Authenticated status never exposes cert or appId
    const statusRes = await invoke(app, { method: 'GET', url: '/api/voice/status', actor: a1 });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.json.configured, true);
    assert.equal(statusRes.rawText.includes(testAppCert), false);
    assert.equal(statusRes.rawText.includes(testAppId), false);
    console.log('PASS [5]: /api/health & /api/voice/status enforce auth and zero secret leakage');

    // 6. Game Room voice verification (two authenticated users, host toggle off, non-member 403, Space Traitor dead isolation)
    const gameRoom = createUserGameRoom({
      host: u1,
      gameId: 'ludo_royale',
      mode: 'FREE',
      entryFeeCoins: 0,
      maxPlayers: 4,
      isPrivate: false,
    });
    joinUserGameRoom({ room: gameRoom, player: u2 });

    const gTok1 = await invoke(app, { method: 'POST', url: '/api/voice/token', actor: a1, body: { roomId: gameRoom.id } });
    const gTok2 = await invoke(app, { method: 'POST', url: '/api/voice/token', actor: a2, body: { roomId: gameRoom.id } });
    const gTokOutsider = await invoke(app, { method: 'POST', url: '/api/voice/token', actor: a3, body: { roomId: gameRoom.id } });
    assert.equal(gTok1.status, 200);
    assert.equal(gTok2.status, 200);
    assert.equal(gTokOutsider.status, 403);
    assert.equal(gTok1.json.channelId, gTok2.json.channelId);
    assert.equal(gTok1.json.role, 'publisher');
    assert.equal(gTok2.json.role, 'publisher');
    assert.notEqual(gTok1.json.token, gTok2.json.token);
    assert.equal(gTok1.rawText.includes(testAppCert), false);

    // Host disables game room voice -> 403
    toggleGameRoomVoice(gameRoom, u1.uid, false);
    const gTokMuted = await invoke(app, { method: 'POST', url: '/api/voice/token', actor: a1, body: { roomId: gameRoom.id } });
    assert.equal(gTokMuted.status, 403);

    // Space Traitor dead player isolation -> 403
    const u4 = seedUser('av_u4', 'VoiceDan', 'dan@gmail.com');
    const stRoom = createUserGameRoom({
      host: u1,
      gameId: 'space_traitor',
      mode: 'FREE',
      entryFeeCoins: 0,
      maxPlayers: 6,
      isPrivate: false,
    });
    joinUserGameRoom({ room: stRoom, player: u2 });
    joinUserGameRoom({ room: stRoom, player: u3 });
    joinUserGameRoom({ room: stRoom, player: u4 });
    for (const pl of stRoom.players) pl.isReady = true;
    startUserGameRoom(stRoom, u1.uid);
    stRoom.spaceTraitor!.phase = 'EXPLORE';
    stRoom.spaceTraitor!.players[u2.uid].alive = false;
    const stDeadTok = await invoke(app, { method: 'POST', url: '/api/voice/token', actor: a2, body: { roomId: stRoom.id } });
    const stAliveTok = await invoke(app, { method: 'POST', url: '/api/voice/token', actor: a1, body: { roomId: stRoom.id } });
    assert.equal(stDeadTok.status, 403);
    assert.equal(stAliveTok.status, 200);
    console.log('PASS [6]: Game room voice auth, shared channelId, host toggle off, and Space Traitor dead-player isolation verified');

    // 7. Normal VC Room voice verification (listener SUBSCRIBER vs seated PUBLISHER vs admin-muted SUBSCRIBER)
    const nowIso = new Date().toISOString();
    const vcRoom: VoiceRoom = {
      id: 'vc_test_room_1',
      roomCode: '10001',
      title: 'Test Lounge',
      announcement: '',
      coverImage: '',
      themeId: 'midnight',
      category: 'PARTY',
      roomType: 'AUDIO',
      ownerUid: u1.uid,
      ownerName: u1.username,
      ownerAvatar: u1.avatarUrl,
      status: 'LIVE',
      isLocked: false,
      hasPassword: false,
      seatCount: 8,
      seats: Array.from({ length: 8 }, (_, idx) => ({
        index: idx,
        occupantUid: idx === 0 ? u1.uid : null,
        occupantName: idx === 0 ? u1.username : null,
        occupantAvatar: idx === 0 ? u1.avatarUrl : null,
        occupantFrameId: idx === 0 ? u1.frameId : null,
        isLocked: false,
        isMuted: false,
        isOwnerAbsent: false,
        seatCoins: 0,
      })),
      participants: [
        {
          uid: u1.uid,
          username: u1.username,
          avatarUrl: u1.avatarUrl,
          frameId: u1.frameId,
          level: 1,
          vipLevel: 0,
          role: 'OWNER',
          isMutedByAdmin: false,
          joinedAt: nowIso,
        },
        {
          uid: u2.uid,
          username: u2.username,
          avatarUrl: u2.avatarUrl,
          frameId: u2.frameId,
          level: 1,
          vipLevel: 0,
          role: 'LISTENER',
          isMutedByAdmin: false,
          joinedAt: nowIso,
        },
      ],
      messages: [],
      onlineCount: 2,
      totalHeat: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    } as unknown as VoiceRoom;
    const store = getStore();
    store.rooms[vcRoom.id] = vcRoom;

    const vcTokHost = await invoke(app, { method: 'POST', url: '/api/voice/token', actor: a1, body: { roomId: vcRoom.id } });
    const vcTokListener = await invoke(app, { method: 'POST', url: '/api/voice/token', actor: a2, body: { roomId: vcRoom.id } });
    const vcTokOutsider = await invoke(app, { method: 'POST', url: '/api/voice/token', actor: a3, body: { roomId: vcRoom.id } });
    assert.equal(vcTokHost.status, 200);
    assert.equal(vcTokListener.status, 200);
    assert.equal(vcTokOutsider.status, 403);
    assert.equal(vcTokHost.json.channelId, vcTokListener.json.channelId);
    assert.equal(vcTokHost.json.role, 'publisher');
    assert.equal(vcTokListener.json.role, 'subscriber');
    assert.equal(vcTokHost.rawText.includes(testAppCert), false);

    // Seat u2 and admin-mute u2 -> still subscriber
    vcRoom.seats[1].occupantUid = u2.uid;
    vcRoom.seats[1].occupantName = u2.username;
    vcRoom.participants.find((p) => p.uid === u2.uid)!.isMutedByAdmin = true;
    const vcTokMuted = await invoke(app, { method: 'POST', url: '/api/voice/token', actor: a2, body: { roomId: vcRoom.id } });
    assert.equal(vcTokMuted.status, 200);
    assert.equal(vcTokMuted.json.role, 'subscriber');

    // Closed room -> 400
    vcRoom.status = 'CLOSED';
    const vcTokClosed = await invoke(app, { method: 'POST', url: '/api/voice/token', actor: a1, body: { roomId: vcRoom.id } });
    assert.equal(vcTokClosed.status, 400);
    console.log('PASS [7]: Normal VC room voice roles (publisher/subscriber/admin-muted), outsider 403, and closed room 400 verified');

    console.log('\nALL 7 AGORA BACKEND & TOKEN VERIFICATION CHECKS PASSED.');
  } finally {
    if (savedAppId === undefined) delete process.env.AGORA_APP_ID;
    else process.env.AGORA_APP_ID = savedAppId;
    if (savedAppCert === undefined) delete process.env.AGORA_APP_CERTIFICATE;
    else process.env.AGORA_APP_CERTIFICATE = savedAppCert;
    if (savedProvider === undefined) delete process.env.VOICE_PROVIDER;
    else process.env.VOICE_PROVIDER = savedProvider;
    if (savedDisabled === undefined) delete process.env.VOICE_ENGINE_DISABLED;
    else process.env.VOICE_ENGINE_DISABLED = savedDisabled;
  }
}

run().catch((err) => {
  console.error('AGORA VERIFICATION FAILED:', err);
  process.exit(1);
});
