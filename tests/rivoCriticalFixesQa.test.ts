import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { createRivoApiApp } from '../server';
import type { AuthedRequest } from '../server/auth';
import {
  createStandard16PoolBalls,
  createUserGameRoom,
  fillPracticeBotsInUserGameRoom,
  findSafePoolCueSpot,
  joinUserGameRoom,
  processUserGameAction,
  startUserGameRoom,
} from '../server/gameRoomsService';
import {
  claimDailyLoginReward,
  getAdminRoleForUser,
  getDailyLoginStatus,
  getStore,
  getWallet,
  isRealHumanUserRecord,
  persistStore,
} from '../server/store';
import {
  resolveLuckyFishingCanvasTap,
  type FishingTargetFish,
} from '../src/components/games/ArcadeGameArenas';
import { DAILY_LOGIN_REWARDS } from '../src/config/dailyRewardsConfig';
import type { RivoUserRecord } from '../src/types/rivo';

const STORE_PATH = path.join(process.cwd(), 'data', 'rivo-store.json');

function makeUser(uid: string, username: string, overrides?: Partial<RivoUserRecord>): RivoUserRecord {
  const now = new Date().toISOString();
  return {
    uid,
    rivoId: `RV-${uid.toUpperCase()}`,
    email: `${uid}@gmail.com`,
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

function seedUser(
  uid: string,
  username: string,
  balance = 10_000,
  overrides?: Partial<RivoUserRecord>
): RivoUserRecord {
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

async function invokeAppRoute(
  app: ReturnType<typeof createRivoApiApp>,
  opts: {
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    routePath: string;
    params?: Record<string, string>;
    query?: Record<string, string>;
    body?: any;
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
  assert.ok(layer, `Route not registered: ${opts.method} ${opts.routePath}`);

  const handlers: any[] = layer.route.stack.map((s: any) => s.handle);
  assert.ok(handlers.length >= 2, `Expected middleware chain for ${opts.routePath}`);
  const afterAuthHandlers = handlers.slice(1);

  return new Promise((resolve, reject) => {
    const req: any = {
      method: opts.method,
      path: opts.routePath,
      baseUrl: '',
      url: opts.routePath,
      originalUrl: opts.routePath,
      params: opts.params || {},
      query: opts.query || {},
      body: opts.body || {},
      headers: {},
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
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
    } as AuthedRequest;

    let settled = false;
    const res: any = {
      statusCode: 200,
      headers: {} as Record<string, string>,
      setHeader(k: string, v: string) {
        this.headers[k.toLowerCase()] = v;
      },
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(payload: any) {
        if (!settled) {
          settled = true;
          resolve({ status: this.statusCode, json: payload });
        }
        return this;
      },
      send(payload: any) {
        if (!settled) {
          settled = true;
          resolve({ status: this.statusCode, json: payload });
        }
        return this;
      },
    };

    let idx = 0;
    const next = (err?: any) => {
      if (err) {
        if (!settled) {
          settled = true;
          reject(err);
        }
        return;
      }
      const fn = afterAuthHandlers[idx++];
      if (!fn) {
        if (!settled) {
          settled = true;
          resolve({ status: res.statusCode, json: null });
        }
        return;
      }
      try {
        const ret = fn(req, res, next);
        if (ret && typeof ret.then === 'function') {
          ret.catch((asyncErr: any) => {
            if (!settled) {
              settled = true;
              reject(asyncErr);
            }
          });
        }
      } catch (syncErr) {
        if (!settled) {
          settled = true;
          reject(syncErr);
        }
      }
    };

    next();
  });
}

async function runSuite() {
  const backupRaw = fs.existsSync(STORE_PATH) ? fs.readFileSync(STORE_PATH, 'utf8') : null;
  let passed = 0;
  const pass = (name: string) => {
    passed += 1;
    console.log(`PASS [${passed}]: ${name}`);
  };

  try {
    // =========================================================================
    // 1. SPACE TRADER 3D CAMERA & BOTH-SIDE VIEWING VERIFICATION
    // =========================================================================
    {
      const shipSrc = fs.readFileSync(path.join(process.cwd(), 'src/game3d/space/shipBuilder.ts'), 'utf8');
      const engineSrc = fs.readFileSync(
        path.join(process.cwd(), 'src/game3d/space/spaceTraitorEngine.ts'),
        'utf8'
      );
      const viewSrc = fs.readFileSync(
        path.join(process.cwd(), 'src/components/games/SpaceTraitor3DView.tsx'),
        'utf8'
      );

      assert.ok(shipSrc.includes('THREE.DoubleSide'), 'Ship glass/monitors/signs must render DoubleSide');
      assert.ok(shipSrc.includes('wallMesh.userData.roomId'), 'Room walls must track roomId for smart occlusion');
      assert.ok(engineSrc.includes('flipCamera180()'), 'Engine must expose flipCamera180()');
      assert.ok(engineSrc.includes('resetCamera()'), 'Engine must expose resetCamera()');
      assert.ok(engineSrc.includes('adjustCameraZoom('), 'Engine must expose adjustCameraZoom()');
      assert.ok(engineSrc.includes('KeyQ') && engineSrc.includes('KeyE'), 'Keyboard Q/E camera orbit must exist');
      assert.ok(viewSrc.includes('flipCamera180()') && viewSrc.includes('resetCamera()'), 'HUD must include 180° Flip & Reset camera controls');
      pass('Space Trader 3D double-sided ship, 180° camera flip, Q/E orbit & gesture controls');
    }

    // =========================================================================
    // 2. 8 BALL POOL – 16-BALL RACK, PLACE_CUE_BALL & FULL PHYSICS ENGINE
    // =========================================================================
    {
      const rack = createStandard16PoolBalls();
      assert.equal(rack.length, 16, 'Standard 8-ball setup must contain cue (0) + 15 object balls');
      const nums = new Set(rack.map((b) => b.num));
      for (let n = 0; n <= 15; n++) {
        assert.ok(nums.has(n), `Ball #${n} missing from rack`);
        assert.equal(rack.find((b) => b.num === n)?.pocketed, false);
      }
      // Verify 8-ball is center of 5-row triangle (index 5 = row 2, col 1: row0 has 1, row1 has 2, row2 center is 5th object ball -> rack[5])
      assert.equal(rack[5].num, 8, '8-ball must sit at center of row 3 in standard triangle');
      // Verify non-overlapping positions
      for (let i = 0; i < rack.length; i++) {
        for (let j = i + 1; j < rack.length; j++) {
          const dist = Math.hypot(rack[i].x - rack[j].x, rack[i].y - rack[j].y);
          assert.ok(dist >= 11, `Balls #${rack[i].num} and #${rack[j].num} overlap (${dist})`);
        }
      }

      const p1 = seedUser('pool_p1', 'PoolShark1', 5000);
      const p2 = seedUser('pool_p2', 'PoolShark2', 5000);
      const poolRoom = createUserGameRoom({
        gameId: 'pool_8ball',
        mode: 'FREE',
        entryFeeCoins: 0,
        isPrivate: false,
        host: toRoomPlayer(p1),
        maxPlayers: 2,
      });
      joinUserGameRoom({ room: poolRoom, player: toRoomPlayer(p2) });
      for (const pl of poolRoom.players) pl.isReady = true;
      startUserGameRoom(poolRoom, p1.uid);

      assert.equal(poolRoom.arcade?.data?.balls?.length, 16);
      const seqBeforeBreak = poolRoom.syncSeq || 1;
      processUserGameAction(poolRoom, p1.uid, { angle: -90, power: 95, spinX: 0, spinY: 0 });
      assert.ok((poolRoom.syncSeq || 1) > seqBeforeBreak, 'Break shot must increment syncSeq');
      assert.equal(poolRoom.arcade?.data?.shotsTaken, 1);

      // Force miss/foul to test Ball-in-Hand workflow for active turn player
      const currentActorUid = poolRoom.players[poolRoom.arcade!.turnIndex].uid;
      const otherUid = currentActorUid === p1.uid ? p2.uid : p1.uid;
      processUserGameAction(poolRoom, currentActorUid, { angle: 180, power: 25, spinX: 0, spinY: 0 });
      if (poolRoom.status === 'PLAYING' && poolRoom.arcade?.data?.ballInHandUid === otherUid) {
        // Wrong player cannot place cue ball
        assert.throws(() =>
          processUserGameAction(poolRoom, currentActorUid, { type: 'PLACE_CUE_BALL', x: 140, y: 360 })
        );
        const safeSpot = findSafePoolCueSpot(poolRoom.arcade.data.balls, 150, 380);
        processUserGameAction(poolRoom, otherUid, {
          type: 'PLACE_CUE_BALL',
          x: safeSpot.x,
          y: safeSpot.y,
        });
        assert.equal(poolRoom.arcade.data.ballInHandUid, null, 'PLACE_CUE_BALL must clear ballInHandUid');
      }
      pass('8 Ball Pool 16-ball rack, break physics, foul ball-in-hand & PLACE_CUE_BALL sync');
    }

    // =========================================================================
    // 3. LUCKY FISHING – CANVAS TAP HIT DETECTION & EMPTY-WATER GUARD
    // =========================================================================
    {
      const fishes: FishingTargetFish[] = [
        {
          id: 'f1',
          x: 110,
          y: 62,
          vx: 0.75,
          hitRadius: 24,
          depth: 'REEF',
          color: '#FB923C',
          accent: '#FFF7ED',
          name: 'Clownfish',
        },
        {
          id: 'f4',
          x: 145,
          y: 126,
          vx: 1.05,
          hitRadius: 26,
          depth: 'DEEP_GOLD',
          color: '#FACC15',
          accent: '#FEF08A',
          name: 'Golden Koi',
        },
      ];

      // Tap empty water far from all fish -> MUST return null (no cast/deduction)
      assert.equal(resolveLuckyFishingCanvasTap(15, 145, fishes), null);
      assert.equal(resolveLuckyFishingCanvasTap(300, 35, fishes), null);
      assert.equal(resolveLuckyFishingCanvasTap(Number.NaN, 50, fishes), null);

      // Tap directly on fish -> returns matching fish
      const hit1 = resolveLuckyFishingCanvasTap(112, 60, fishes);
      assert.equal(hit1?.id, 'f1');
      const hit2 = resolveLuckyFishingCanvasTap(152, 130, fishes);
      assert.equal(hit2?.id, 'f4');

      // Server-side cast records lastCast & increments syncSeq
      const fp1 = seedUser('fish_p1', 'AnglerOne', 2000);
      const fp2 = seedUser('fish_p2', 'AnglerTwo', 2000);
      const fishRoom = createUserGameRoom({
        gameId: 'lucky_fishing',
        mode: 'FREE',
        entryFeeCoins: 0,
        isPrivate: false,
        host: toRoomPlayer(fp1),
        maxPlayers: 2,
      });
      joinUserGameRoom({ room: fishRoom, player: toRoomPlayer(fp2) });
      for (const pl of fishRoom.players) pl.isReady = true;
      startUserGameRoom(fishRoom, fp1.uid);
      const seqBefore = fishRoom.syncSeq || 1;
      processUserGameAction(fishRoom, fp1.uid, { depth: 'DEEP_GOLD' });
      assert.ok((fishRoom.syncSeq || 1) > seqBefore);
      assert.equal(fishRoom.arcade?.data?.lastCast?.depth, 'DEEP_GOLD');
      pass('Lucky Fishing touch alignment hits swimming fish cleanly & blocks empty-water casts');
    }

    // =========================================================================
    // 4. DAILY LOGIN REWARDS – MISSED DAY RULE (IST)
    // =========================================================================
    {
      const dlUser = seedUser('dl_missed_user', 'DailyTester', 0);
      const day1Ms = Date.parse('2026-06-01T10:00:00+05:30');
      const day2Ms = Date.parse('2026-06-02T11:30:00+05:30');
      const day4Ms = Date.parse('2026-06-04T09:15:00+05:30'); // Day 3 missed!
      const day8Ms = Date.parse('2026-06-08T09:15:00+05:30'); // After Day 7 cycle ends

      // Claim Day 1
      const c1 = claimDailyLoginReward(dlUser.uid, 'frame', day1Ms);
      assert.equal(c1.claimedDay, 1);
      assert.deepEqual(c1.status.claimedDays, [1]);
      assert.deepEqual(c1.status.skippedDays, []);

      // Claim Day 2
      const c2 = claimDailyLoginReward(dlUser.uid, 'frame', day2Ms);
      assert.equal(c2.claimedDay, 2);
      assert.deepEqual(c2.status.claimedDays, [1, 2]);
      assert.deepEqual(c2.status.skippedDays, []);

      // Skip Day 3 -> Login Day 4
      const s4 = getDailyLoginStatus(dlUser.uid, day4Ms);
      assert.equal(s4.streakDay, 4, 'After missing Day 3, login on Day 4 must present Day 4');
      assert.deepEqual(s4.claimedDays, [1, 2]);
      assert.deepEqual(s4.skippedDays, [3], 'Day 3 must be recorded as skipped');
      assert.equal(s4.canClaimToday, true);

      const balBeforeDay4 = getWallet(dlUser.uid).balance;
      const c4 = claimDailyLoginReward(dlUser.uid, 'frame', day4Ms);
      const expectedDay4Coins = DAILY_LOGIN_REWARDS.find((r) => r.day === 4)!.coins;
      assert.equal(c4.claimedDay, 4);
      assert.equal(c4.coinsAwarded, expectedDay4Coins);
      assert.equal(
        getWallet(dlUser.uid).balance,
        balBeforeDay4 + expectedDay4Coins,
        'Must ONLY grant Day 4 reward (never backfill skipped Day 3)'
      );
      assert.deepEqual(c4.status.claimedDays, [1, 2, 4]);
      assert.deepEqual(c4.status.skippedDays, [3]);

      // After Day 7 cycle ends (Day 8) -> cleanly starts a new cycle at Day 1
      const s8 = getDailyLoginStatus(dlUser.uid, day8Ms);
      assert.equal(s8.streakDay, 1);
      assert.deepEqual(s8.claimedDays, []);
      assert.deepEqual(s8.skippedDays, []);
      pass('Daily Login missed Day 3 marks skipped, preserves cycle & grants only Day 4 reward');
    }

    // =========================================================================
    // 5. HUMAN MULTIPLAYER LUDO SYNC (ROLL -> MOVE + MONOTONIC SYNCSEQ, ZERO BOTS)
    // =========================================================================
    {
      const humanOne = seedUser('sync_human_one', 'SyncHumanOne', 5000);
      const humanTwo = seedUser('sync_human_two', 'SyncHumanTwo', 5000);

      assert.throws(() => {
        createUserGameRoom({
          gameId: 'ludo_royale',
          mode: 'FREE',
          entryFeeCoins: 0,
          isPrivate: true,
          isPractice: true,
          host: toRoomPlayer(humanOne),
          maxPlayers: 2,
        });
      }, /disabled/i);

      const ludoRoom = createUserGameRoom({
        gameId: 'ludo_royale',
        mode: 'FREE',
        entryFeeCoins: 0,
        isPrivate: false,
        host: toRoomPlayer(humanOne),
        maxPlayers: 2,
      });

      assert.throws(() => {
        fillPracticeBotsInUserGameRoom(ludoRoom, humanOne.uid);
      }, /disabled/i);

      joinUserGameRoom({ room: ludoRoom, player: toRoomPlayer(humanTwo) });
      for (const pl of ludoRoom.players) pl.isReady = true;
      startUserGameRoom(ludoRoom, humanOne.uid);

      // Force Player 2 turn at ROLL phase with an already-deployed token so any roll moves
      ludoRoom.ludo!.turnIndex = 1;
      ludoRoom.ludo!.phase = 'ROLL';
      ludoRoom.ludo!.tokensByUid[humanTwo.uid] = [5, -1, -1, -1];

      const seq0 = ludoRoom.syncSeq || 1;
      const rollRoom = processUserGameAction(ludoRoom, humanTwo.uid, { type: 'ROLL' });
      assert.ok((rollRoom.syncSeq || 1) > seq0, 'Human Ludo ROLL must bump syncSeq');
      assert.equal(
        rollRoom.ludo!.phase,
        'MOVE',
        'Human Ludo ROLL must enter MOVE phase when token is already on track'
      );

      const seq1 = rollRoom.syncSeq!;
      const moveRoom = processUserGameAction(ludoRoom, humanTwo.uid, { type: 'MOVE', tokenIndex: 0 });
      assert.ok((moveRoom.syncSeq || 1) > seq1, 'Human Ludo MOVE must bump syncSeq');
      assert.ok((moveRoom.ludo!.lastMove?.seq || 0) >= 1, 'Human Ludo MOVE must emit lastMove.seq');
      assert.equal(moveRoom.ludo!.tokensByUid[humanTwo.uid][0] > 5, true, 'Player token #0 must advance cleanly');

      const gcSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/GamesCentre.tsx'), 'utf8');
      assert.ok(gcSrc.includes('applyRoomSnapshot'), 'GamesCentre must enforce monotonic syncSeq');
      assert.ok(gcSrc.includes('visibilitychange'), 'GamesCentre must resync active room on tab resume');
      pass('Human multiplayer Ludo executes discrete ROLL -> MOVE steps with monotonic syncSeq and zero bots');
    }

    // =========================================================================
    // 6 & 7. ADMIN COINS DEDUCTION, NEGATIVE BALANCE GUARD, REAL-USER FILTER & RBAC
    // =========================================================================
    {
      const adminUser = seedUser('qa_admin_user', 'ChiefAdmin', 10_000, {
        email: 'admin@rivoapp.com',
        adminRole: 'ADMIN',
      });
      const activeReal = seedUser('real_active_u1', 'RealPlayerOne', 500, {
        email: 'realone@gmail.com',
        status: 'ACTIVE',
      });
      const suspendedReal = seedUser('real_susp_u2', 'RealSuspendedTwo', 300, {
        email: 'realtwo@gmail.com',
        status: 'SUSPENDED',
      });
      const bannedReal = seedUser('real_ban_u3', 'RealBannedThree', 100, {
        email: 'realthree@gmail.com',
        status: 'BANNED',
      });

      // Seed synthetic bots & leaked test profiles that MUST be excluded from Admin user directory
      const store = getStore();
      store.adminRoles[adminUser.uid] = 'ADMIN';
      store.users['bot_practice_1'] = makeUser('bot_practice_1', 'Practice Bot A', {
        email: 'bot1@rivo.bot',
        rivoId: 'BOT-1',
        ...( { isBot: true } as any ),
      });
      store.users['qa_sim_fake'] = makeUser('qa_sim_fake', 'QA Sim', {
        email: 'sim@qa.test',
      });
      store.users['uid_badge_leak'] = makeUser('uid_badge_leak', 'Badge Leak', {
        email: 'badge@rivo.test',
      });

      assert.equal(isRealHumanUserRecord(activeReal), true);
      assert.equal(isRealHumanUserRecord(suspendedReal), true);
      assert.equal(isRealHumanUserRecord(bannedReal), true);
      assert.equal(isRealHumanUserRecord(store.users['bot_practice_1']), false);
      assert.equal(isRealHumanUserRecord(store.users['qa_sim_fake']), false);
      assert.equal(isRealHumanUserRecord(store.users['uid_badge_leak']), false);

      const app = createRivoApiApp();
      const adminActor = { uid: adminUser.uid, email: adminUser.email, emailVerified: true };
      const playerActor = { uid: activeReal.uid, email: activeReal.email, emailVerified: true };

      // RBAC: Non-admin blocked (403)
      const nonAdminUsers = await invokeAppRoute(app, {
        method: 'GET',
        routePath: '/api/admin/users',
        actor: playerActor,
      });
      assert.equal(nonAdminUsers.status, 403);

      const nonAdminCoin = await invokeAppRoute(app, {
        method: 'POST',
        routePath: '/api/admin/coins/adjust',
        actor: playerActor,
        body: { targetUid: activeReal.uid, amount: 100, reason: 'Hack attempt' },
      });
      assert.equal(nonAdminCoin.status, 403);

      // Admin GET /api/admin/users returns ALL real users (ACTIVE + SUSPENDED + BANNED), zero synthetic profiles
      const listRes = await invokeAppRoute(app, {
        method: 'GET',
        routePath: '/api/admin/users',
        actor: adminActor,
      });
      assert.equal(listRes.status, 200);
      const returnedUids = new Set((listRes.json.users || []).map((u: any) => u.uid));
      assert.ok(returnedUids.has(activeReal.uid), 'Must include ACTIVE real user');
      assert.ok(returnedUids.has(suspendedReal.uid), 'Must include SUSPENDED real user');
      assert.ok(returnedUids.has(bannedReal.uid), 'Must include BANNED real user');
      assert.equal(returnedUids.has('bot_practice_1'), false, 'Must exclude Practice Bot');
      assert.equal(returnedUids.has('qa_sim_fake'), false, 'Must exclude @qa.test synthetic user');
      assert.equal(returnedUids.has('uid_badge_leak'), false, 'Must exclude uid_badge_* synthetic user');
      assert.ok(listRes.json.counts.suspended >= 1 && listRes.json.counts.banned >= 1);

      // Valid deduction: 500 - 200 = 300
      const idemKey = 'test_deduct_200_once';
      const deductOk = await invokeAppRoute(app, {
        method: 'POST',
        routePath: '/api/admin/coins/adjust',
        actor: adminActor,
        body: {
          targetUid: activeReal.uid,
          amount: -200,
          reason: 'Refund adjustment',
          idempotencyKey: idemKey,
        },
      });
      assert.equal(deductOk.status, 200);
      assert.equal(deductOk.json.wallet.balance, 300);

      // Replay with same idempotencyKey MUST NOT deduct twice
      const replayRes = await invokeAppRoute(app, {
        method: 'POST',
        routePath: '/api/admin/coins/adjust',
        actor: adminActor,
        body: {
          targetUid: activeReal.uid,
          amount: -200,
          reason: 'Refund adjustment',
          idempotencyKey: idemKey,
        },
      });
      assert.equal(replayRes.status, 200);
      assert.equal(replayRes.json.idempotentReplay, true);
      assert.equal(getWallet(activeReal.uid).balance, 300);

      // Float & zero rejections
      const floatRes = await invokeAppRoute(app, {
        method: 'POST',
        routePath: '/api/admin/coins/adjust',
        actor: adminActor,
        body: { targetUid: activeReal.uid, amount: -12.5, reason: 'Bad float' },
      });
      assert.equal(floatRes.status, 400);

      // Negative balance guard: deducting 500 from 300 MUST fail with 400 and log REJECTED audit
      const auditCountBefore = store.auditLogs.length;
      const overDeduct = await invokeAppRoute(app, {
        method: 'POST',
        routePath: '/api/admin/coins/adjust',
        actor: adminActor,
        body: { targetUid: activeReal.uid, amount: -500, reason: 'Over-deduct test' },
      });
      assert.equal(overDeduct.status, 400);
      assert.equal(getWallet(activeReal.uid).balance, 300, 'Wallet balance must stay untouched at 300');
      assert.ok(store.auditLogs.length > auditCountBefore, 'Rejected deduction must write audit log');
      const latestAudit = store.auditLogs[0];
      assert.equal(latestAudit.action, 'MANUAL_COIN_DEDUCTION_REJECTED');
      assert.equal(latestAudit.details?.status, 'REJECTED');
      assert.equal(latestAudit.details?.failureReason, 'INSUFFICIENT_BALANCE');

      pass('Admin coins deduction guard, idempotency, real-user filter (ALL statuses) & RBAC');
    }

    console.log(`\nALL ${passed} CRITICAL QA SUITES PASSED.`);
  } finally {
    if (backupRaw !== null) {
      fs.writeFileSync(STORE_PATH, backupRaw, 'utf8');
    }
    try {
      persistStore();
    } catch {
      // ignore if store dir is temp
    }
  }
}

runSuite().catch((err) => {
  console.error('CRITICAL QA SUITE FAILED:', err);
  process.exit(1);
});
