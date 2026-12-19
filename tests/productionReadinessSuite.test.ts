import assert from 'node:assert/strict';

import { createRivoApiApp } from '../server';
import type { AuthedRequest } from '../server/auth';
import { createFamily, joinOrApplyFamily } from '../server/familyService';
import {
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  getAdminRoleForUser,
  getStore,
  persistStore,
} from '../server/store';
import { getVoiceProviderStatus, issueVoiceRoomToken } from '../server/voiceToken';
import type { AdminRole, RivoUserRecord } from '../src/types/rivo';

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

function seedUser(uid: string, username: string, balance = 100_000, overrides?: Partial<RivoUserRecord>) {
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
    };
  }
): Promise<{ status: number; json: any; rawText?: string }> {
  const stack = (app as any)._router?.stack || [];
  const layer = stack.find(
    (l: any) => l.route && l.route.path === opts.routePath && l.route.methods?.[opts.method.toLowerCase()]
  );
  assert.ok(layer, `Route ${opts.method} ${opts.routePath} must exist on Express app`);
  const routeHandlers = layer.route.stack.map((s: any) => s.handle);
  const startIdx =
    routeHandlers[0]?.name === 'requireAuth' || routeHandlers[0]?.name === 'requireAuthFirebaseOnly'
      ? 1
      : 0;

  let statusCode = 200;
  let resolved = false;
  const req: Partial<AuthedRequest> = {
    method: opts.method,
    path: opts.routePath,
    baseUrl: '',
    url: opts.routePath,
    params: opts.params || {},
    query: opts.query || {},
    body: opts.body ?? {},
    headers: {},
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' } as any,
    authUser: {
      uid: opts.actor.uid,
      email: opts.actor.email,
      emailVerified: opts.actor.emailVerified,
      name: opts.actor.name || opts.actor.uid,
      picture: '',
      googleUserId: 'gid_qa',
      signInProvider: 'google.com',
    },
    adminRole: getAdminRoleForUser(opts.actor.uid, opts.actor.email, opts.actor.emailVerified),
  };

  return new Promise((resolve, reject) => {
    const res: any = {
      statusCode: 200,
      setHeader() {},
      status(code: number) {
        statusCode = code;
        res.statusCode = code;
        return res;
      },
      json(payload: any) {
        if (!resolved) {
          resolved = true;
          resolve({ status: statusCode, json: payload });
        }
        return res;
      },
      send(payload: any) {
        if (!resolved) {
          resolved = true;
          let parsed: any = null;
          if (typeof payload === 'string') {
            try {
              parsed = JSON.parse(payload);
            } catch {
              parsed = payload;
            }
          } else {
            parsed = payload;
          }
          resolve({ status: statusCode, json: parsed, rawText: String(payload) });
        }
        return res;
      },
      end() {
        if (!resolved) {
          resolved = true;
          resolve({ status: statusCode, json: null });
        }
      },
    };

    let idx = startIdx;
    const next = (err?: any) => {
      if (err) {
        if (!resolved) {
          resolved = true;
          reject(err);
        }
        return;
      }
      if (idx >= routeHandlers.length) {
        if (!resolved) {
          resolved = true;
          resolve({ status: statusCode, json: null });
        }
        return;
      }
      const fn = routeHandlers[idx++];
      try {
        const ret = fn(req, res, next);
        if (ret && typeof ret.then === 'function') {
          ret.catch((promiseErr: any) => {
            if (!resolved) {
              resolved = true;
              reject(promiseErr);
            }
          });
        }
      } catch (syncErr) {
        if (!resolved) {
          resolved = true;
          reject(syncErr);
        }
      }
    };

    next();
  });
}

async function runSuite() {
  const prevEnv = {
    AGORA_APP_ID: process.env.AGORA_APP_ID,
    AGORA_APP_CERTIFICATE: process.env.AGORA_APP_CERTIFICATE,
    VOICE_PROVIDER: process.env.VOICE_PROVIDER,
    VOICE_ENGINE_DISABLED: process.env.VOICE_ENGINE_DISABLED,
  };

  try {
    // -------------------------------------------------------------------
    // 1. Agora Voice Credentials, Quote-Stripping, Missing Env & Token Issuance
    // -------------------------------------------------------------------
    delete process.env.AGORA_APP_ID;
    delete process.env.AGORA_APP_CERTIFICATE;
    delete process.env.VOICE_ENGINE_DISABLED;
    process.env.VOICE_PROVIDER = 'agora';

    const missingBoth = getVoiceProviderStatus();
    assert.equal(missingBoth.configured, false);
    assert.deepEqual(missingBoth.missingEnv, ['AGORA_APP_ID', 'AGORA_APP_CERTIFICATE']);
    assert.ok(missingBoth.error?.includes('AGORA_APP_ID'));

    const missingToken = await issueVoiceRoomToken({
      roomId: 'room_qa_1',
      uid: 'user_qa_1',
      displayName: 'QA User 1',
      role: 'publisher',
    });
    assert.equal(missingToken.configured, false);
    assert.equal(missingToken.token, undefined);
    assert.deepEqual(missingToken.missingEnv, ['AGORA_APP_ID', 'AGORA_APP_CERTIFICATE']);

    const sampleAppId = '0123456789abcdef0123456789abcdef';
    const sampleCert = 'fedcba9876543210fedcba9876543210';
    process.env.AGORA_APP_ID = `"${sampleAppId}"`;
    process.env.AGORA_APP_CERTIFICATE = `'${sampleCert}'`;

    const readyStatus = getVoiceProviderStatus();
    assert.equal(readyStatus.configured, true);
    assert.deepEqual(readyStatus.missingEnv, []);

    const pubToken = await issueVoiceRoomToken({
      roomId: 'room_qa_1',
      uid: 'user_qa_1',
      displayName: 'QA User 1',
      role: 'publisher',
    });
    assert.equal(pubToken.configured, true);
    assert.equal(pubToken.appId, sampleAppId);
    assert.ok(pubToken.token && pubToken.token.length > 20);
    assert.equal(pubToken.role, 'publisher');

    const subToken = await issueVoiceRoomToken({
      roomId: 'room_qa_1',
      uid: 'user_qa_2',
      displayName: 'QA User 2',
      role: 'subscriber',
    });
    assert.equal(subToken.configured, true);
    assert.ok(subToken.token && subToken.token.length > 20);
    assert.equal(subToken.role, 'subscriber');

    process.env.VOICE_ENGINE_DISABLED = 'true';
    const disabledStatus = getVoiceProviderStatus();
    assert.equal(disabledStatus.configured, false);
    assert.ok(disabledStatus.error?.includes('VOICE_ENGINE_DISABLED=true'));
    delete process.env.VOICE_ENGINE_DISABLED;

    console.log('[PASS 1/5] Agora Voice Env Parsing, Missing Diagnostics & Token Generation');

    // Seed Store Actors
    const store = getStore();
    const superAdmin = seedUser('qa_super', 'QA SuperAdmin', 200_000, {
      email: BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
      adminRole: 'SUPER_ADMIN',
    });
    const adminUser = seedUser('qa_admin', 'QA Admin', 100_000, { adminRole: 'ADMIN' });
    const player1 = seedUser('qa_user1', 'QA Player One', 80_000, { userLevel: 10 });
    const player2 = seedUser('qa_user2', 'QA Player Two', 80_000, { userLevel: 10 });
    store.adminRoles[adminUser.uid] = 'ADMIN';
    persistStore();

    const app = createRivoApiApp();

    // -------------------------------------------------------------------
    // 2. Voice Status API & Charm Points Admin Adjustment
    // -------------------------------------------------------------------
    const voiceStatusRes = await invokeAppRoute(app, {
      method: 'GET',
      routePath: '/api/voice/status',
      actor: { uid: player1.uid, email: player1.email, emailVerified: true },
    });
    assert.equal(voiceStatusRes.status, 200);
    assert.equal(voiceStatusRes.json.configured, true);
    assert.equal(voiceStatusRes.json.provider, 'agora');
    assert.deepEqual(voiceStatusRes.json.missingEnv, []);
    assert.equal((voiceStatusRes.json as any).appCertificate, undefined, 'Never leak certificate');

    const charmBlocked = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/admin/charm/adjust',
      body: { targetUid: player1.uid, amount: 500, reason: 'Unauthorized' },
      actor: { uid: player1.uid, email: player1.email, emailVerified: true },
    });
    assert.equal(charmBlocked.status, 403);

    const charmNegBlocked = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/admin/charm/adjust',
      body: { targetUid: player1.uid, amount: -50, reason: 'Below zero test' },
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(charmNegBlocked.status, 400);

    const charmAdd = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/admin/charm/adjust',
      body: { targetUid: player1.uid, amount: 25_000, reason: 'Festival award' },
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(charmAdd.status, 200);
    assert.equal(store.users[player1.uid].charmPoints, 25_000);
    assert.ok(store.users[player1.uid].charmLevel >= 2, 'Charm level must recompute automatically');
    assert.ok(store.auditLogs.some((l) => l.action === 'ADMIN_CHARM_ADJUSTED'));

    console.log('[PASS 2/5] /api/voice/status & Admin Charm Adjustment');

    // -------------------------------------------------------------------
    // 3. Payment Method Edit/Delete + Notifications Broadcast History
    // -------------------------------------------------------------------
    const pmCreate = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/admin/payment-methods',
      body: { name: 'QA Merchant', upiId: 'rivoqa@hdfcbank', payeeName: 'RIVO Payments' },
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(pmCreate.status, 201);
    const pmId = pmCreate.json.paymentMethod.id;

    const pmEdit = await invokeAppRoute(app, {
      method: 'PATCH',
      routePath: '/api/admin/payment-methods/:id',
      params: { id: pmId },
      body: { name: 'QA Merchant Updated', qrNote: 'Instant UPI verification' },
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(pmEdit.status, 200);
    assert.equal(pmEdit.json.paymentMethod.name, 'QA Merchant Updated');
    assert.equal(pmEdit.json.paymentMethod.qrNote, 'Instant UPI verification');

    const pmDelete = await invokeAppRoute(app, {
      method: 'DELETE',
      routePath: '/api/admin/payment-methods/:id',
      params: { id: pmId },
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(pmDelete.status, 200);
    assert.ok(!store.paymentMethods.some((m) => m.id === pmId));

    await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/admin/notifications/broadcast',
      body: { title: 'QA Maintenance Check', body: 'All systems healthy.' },
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    const notifHist = await invokeAppRoute(app, {
      method: 'GET',
      routePath: '/api/admin/notifications',
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(notifHist.status, 200);
    assert.ok(notifHist.json.notifications.some((n: any) => n.title === 'QA Maintenance Check'));

    console.log('[PASS 3/5] QR Edit/Delete & Admin Broadcast History');

    // -------------------------------------------------------------------
    // 4. Family Moderation (Suspend blocks join, Dissolve removes family)
    // -------------------------------------------------------------------
    const fam = createFamily({
      actorUid: player1.uid,
      name: 'QA Phoenix',
      slogan: 'Rise together',
      joinMode: 'OPEN',
      idempotencyKey: 'qa_fam_1',
    }).family;

    const famList = await invokeAppRoute(app, {
      method: 'GET',
      routePath: '/api/admin/families',
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(famList.status, 200);
    assert.ok(famList.json.families.some((f: any) => f.id === fam.id));

    const famSuspend = await invokeAppRoute(app, {
      method: 'PATCH',
      routePath: '/api/admin/families/:id',
      params: { id: fam.id },
      body: { adminSuspended: true, adminSuspensionReason: 'QA moderation check' },
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(famSuspend.status, 200);
    assert.equal(famSuspend.json.family.adminSuspended, true);

    assert.throws(
      () => joinOrApplyFamily({ actorUid: player2.uid, familyId: fam.id }),
      /suspended by RIVO moderation/i
    );

    const famDissolve = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/admin/families/:id/dissolve',
      params: { id: fam.id },
      body: { reason: 'QA cleanup' },
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(famDissolve.status, 200);
    assert.ok(!store.families.some((f) => f.id === fam.id));

    console.log('[PASS 4/5] Family Suspend, Join Block & Dissolve');

    // -------------------------------------------------------------------
    // 5. App Settings, Maintenance Enforcement, Backup & System Logs
    // -------------------------------------------------------------------
    const adminPatchSettingsBlocked = await invokeAppRoute(app, {
      method: 'PATCH',
      routePath: '/api/admin/settings',
      body: { maintenanceMode: true },
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(adminPatchSettingsBlocked.status, 403, 'Only SUPER_ADMIN may mutate global app settings');

    const enableMaint = await invokeAppRoute(app, {
      method: 'PATCH',
      routePath: '/api/admin/settings',
      body: {
        maintenanceMode: true,
        maintenanceMessage: 'QA maintenance active',
        featureFlags: { voiceRoomsEnabled: true, familiesEnabled: false },
      },
      actor: { uid: superAdmin.uid, email: superAdmin.email, emailVerified: true },
    });
    assert.equal(enableMaint.status, 200);
    assert.equal(enableMaint.json.settings.maintenanceMode, true);

    const blockedRoomCreate = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/rooms',
      body: { title: 'Blocked Room', category: 'Chill' },
      actor: { uid: player1.uid, email: player1.email, emailVerified: true },
    });
    assert.equal(blockedRoomCreate.status, 503);

    const restoreMaint = await invokeAppRoute(app, {
      method: 'PATCH',
      routePath: '/api/admin/settings',
      body: {
        maintenanceMode: false,
        featureFlags: { familiesEnabled: false },
      },
      actor: { uid: superAdmin.uid, email: superAdmin.email, emailVerified: true },
    });
    assert.equal(restoreMaint.status, 200);

    const blockedFamilyCreate = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/families/create',
      body: { name: 'Blocked Fam' },
      actor: { uid: player1.uid, email: player1.email, emailVerified: true },
    });
    assert.equal(blockedFamilyCreate.status, 503);

    await invokeAppRoute(app, {
      method: 'PATCH',
      routePath: '/api/admin/settings',
      body: {
        maintenanceMode: false,
        featureFlags: { familiesEnabled: true },
      },
      actor: { uid: superAdmin.uid, email: superAdmin.email, emailVerified: true },
    });

    const snapRes = await invokeAppRoute(app, {
      method: 'POST',
      routePath: '/api/admin/backup/snapshot',
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(snapRes.status, 201);
    assert.ok(String(snapRes.json.fileName).endsWith('.json'));
    assert.ok(Array.isArray(snapRes.json.snapshots) && snapRes.json.snapshots.length >= 1);

    const dlRes = await invokeAppRoute(app, {
      method: 'GET',
      routePath: '/api/admin/backup',
      query: { download: '1' },
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.json.service, 'RIVO');
    assert.ok(dlRes.json.store?.users?.[player1.uid]);

    const sysLogsRes = await invokeAppRoute(app, {
      method: 'GET',
      routePath: '/api/admin/system-logs',
      actor: { uid: adminUser.uid, email: adminUser.email, emailVerified: true },
    });
    assert.equal(sysLogsRes.status, 200);
    assert.ok(Array.isArray(sysLogsRes.json.logs) && sysLogsRes.json.logs.length >= 1);
    assert.equal(sysLogsRes.json.runtime.voiceProvider, 'agora');

    console.log('[PASS 5/5] App Settings, Maintenance Mode, Backup Snapshot & System Logs');
    console.log('\n✅ PRODUCTION READINESS QA SUITE PASSED 100%!');
  } finally {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

runSuite()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ PRODUCTION READINESS QA SUITE FAILED:', err);
    process.exit(1);
  });
