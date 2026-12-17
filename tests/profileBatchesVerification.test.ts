import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  deleteProfileMediaBackup,
  ensureUserRecord,
  getProfileMediaBackup,
  getStore,
  persistStore,
  runRemoveEightAchievementTagsMigration,
  saveProfileMediaBackup,
} from '../server/store.ts';
import {
  createBatchDefinitionByAdmin,
  ensureBatchDefinitionsSeeded,
  evaluateUserBatches,
  getBatchAuditLogs,
  getEffectiveBatchPermissions,
  listBatchDefinitions,
  manageUserBatchByAdmin,
  setBatchPermissionsBySuperAdmin,
  updateBatchDefinitionByAdmin,
} from '../server/batchesService.ts';
import {
  deleteProfileMediaFile,
  resolveProfileMediaFile,
  restoreProfileMediaFile,
} from '../server/imageModeration.ts';
import {
  addRoomYouTubeVideo,
  advanceRoomYouTubeVideo,
  createNormalVoiceRoom,
  parseYouTubeVideoId,
  removeRoomYouTubeQueueItem,
  updateRoomSettings,
} from '../server/voiceRooms.ts';

const STORE_FILE = path.join(process.cwd(), 'data', 'rivo-store.json');
const BATCH_ASSETS_DIR = path.join(process.cwd(), 'public', 'assets', 'batches');

async function runTests() {
  const originalExists = fs.existsSync(STORE_FILE);
  const originalContent = originalExists ? fs.readFileSync(STORE_FILE, 'utf8') : null;

  try {
    console.log('1. Verifying all 32 active official RIVO batches (4 categories), PNG files, and 8 removed tags...');
    const defs = ensureBatchDefinitionsSeeded();
    assert.equal(defs.filter((d) => d.isBuiltIn).length, 32, 'Must seed exactly 32 built-in batches');
    assert.equal(
      defs.filter((d) => d.isBuiltIn && d.category === 'ACHIEVEMENT').length,
      20,
      'Must have 20 Achievement batches'
    );
    assert.equal(
      defs.filter((d) => d.isBuiltIn && d.category === 'OFFICIAL_ROLE').length,
      3,
      'Must have 3 Official Role batches'
    );
    assert.equal(
      defs.filter((d) => d.isBuiltIn && d.category === 'VIP').length,
      4,
      'Must have 4 VIP batches'
    );
    assert.equal(
      defs.filter((d) => d.isBuiltIn && d.category === 'SPECIAL').length,
      5,
      'Must have 5 Special batches'
    );

    const removedEightIds = [
      'charm_star',
      'charm_crown',
      'charm_legend',
      'charm_legendary',
      'guard_bronze',
      'guard_silver',
      'guard_gold',
      'guard_royal',
    ];
    for (const removedId of removedEightIds) {
      assert.equal(
        defs.some((d) => d.id === removedId || d.artKey === removedId),
        false,
        `Removed tag must not exist in catalog: ${removedId}`
      );
      assert.equal(
        fs.existsSync(path.join(BATCH_ASSETS_DIR, `${removedId}.png`)),
        false,
        `Removed PNG asset must be deleted: ${removedId}.png`
      );
    }

    for (const def of defs.filter((d) => d.isBuiltIn)) {
      const pngPath = path.join(BATCH_ASSETS_DIR, `${def.artKey}.png`);
      assert.equal(fs.existsSync(pngPath), true, `Missing PNG artwork asset: ${pngPath}`);
      const stat = fs.statSync(pngPath);
      assert.ok(stat.size > 500, `PNG asset looks empty/corrupt: ${pngPath}`);
      assert.equal(def.imageUrl, `/assets/batches/${def.artKey}.png`);
    }

    console.log('2. Setting up isolated test accounts in store...');
    const store = getStore();
    const now = new Date().toISOString();

    const superUid = 'test_batch_super_admin';
    const adminUid = 'test_batch_event_admin';
    const modUid = 'test_batch_moderator';
    const regularUid = 'test_batch_regular_user';

    const makeUser = (uid: string, email: string, username: string, vipLevel: number) => {
      const rec = ensureUserRecord({
        uid,
        email,
        emailVerified: true,
        username,
        avatarUrl: '',
      });
      rec.vipLevel = vipLevel;
      rec.vipPoints = vipLevel * 10000;
      rec.userLevel = vipLevel >= 10 ? 12 : 2;
      rec.charmPoints = 0;
      rec.charmLevel = 1;
      rec.verifiedSpecialBatches = [];
      rec.adminAwardedBatches = {};
      rec.earnedBatchTimestamps = {};
      return rec;
    };

    makeUser(superUid, 'super.batch@test.rivo', 'SuperTester', 15);
    makeUser(adminUid, 'admin.batch@test.rivo', 'AdminTester', 6);
    makeUser(modUid, 'mod.batch@test.rivo', 'ModTester', 2);
    makeUser(regularUid, 'regular.batch@test.rivo', 'RegularTester', 0);

    store.adminRoles[superUid] = 'SUPER_ADMIN';
    store.adminRoles[adminUid] = 'EVENT_MANAGER';
    store.adminRoles[modUid] = 'MODERATOR';
    persistStore();

    console.log('3. Verifying VIP auto-unlock, Official Role strict binding, removed-tag safety, and progressRemaining...');
    const regularEval = evaluateUserBatches(regularUid);
    assert.equal(regularEval.summary.totalCount, 32);
    assert.equal(regularEval.summary.totalEarned, 0, 'Fresh VIP 0 regular user must have 0 earned batches');

    // Inject legacy removed tag records onto regular user to verify safe soft-removal & zero-crash evaluation
    store.users[regularUid].verifiedSpecialBatches = ['charm_star', 'guard_bronze'];
    store.users[regularUid].earnedBatchTimestamps = {
      charm_crown: now,
      guard_royal: now,
    };
    store.users[regularUid].achievements = ['Charm Legend', 'Silver Guard'];
    delete store.migrationsCompleted['remove_8_charm_guard_tags_v1'];
    const migResult = runRemoveEightAchievementTagsMigration(store);
    assert.equal(migResult.ran, true);
    assert.ok(migResult.affectedUsers >= 1);
    assert.ok(migResult.softRemovedRecords >= 4);
    assert.equal(store.users[regularUid].verifiedSpecialBatches.length, 0);
    assert.equal(Object.keys(store.users[regularUid].earnedBatchTimestamps || {}).length, 0);
    // Second run must be a no-op (runs once)
    const migSecondRun = runRemoveEightAchievementTagsMigration(store);
    assert.equal(migSecondRun.ran, false);
    // Even if a legacy record still exists, evaluateUserBatches ignores removed IDs safely
    store.users[regularUid].verifiedSpecialBatches = ['charm_legendary', 'guard_gold'];
    const legacySafeEval = evaluateUserBatches(regularUid);
    assert.equal(legacySafeEval.summary.totalCount, 32);
    assert.equal(
      legacySafeEval.batches.some((b) => removedEightIds.includes(b.id)),
      false,
      'Removed tags must never appear in evaluated user batches'
    );
    store.users[regularUid].verifiedSpecialBatches = [];

    const vip1Batch = regularEval.batches.find((b) => b.id === 'vip_1_5')!;
    assert.equal(vip1Batch.earned, false);
    assert.equal(vip1Batch.progressRemaining, 1);

    const shiningKing = regularEval.batches.find((b) => b.id === 'ach_shining_king')!;
    assert.equal(shiningKing.earned, false);
    assert.equal(shiningKing.progressCurrent, 5000); // level 2 * 2500
    assert.equal(shiningKing.progressTarget, 25000);
    assert.equal(shiningKing.progressRemaining, 20000);
    assert.ok(shiningKing.remainingText?.includes('20,000'));

    const superEval = evaluateUserBatches(superUid);
    assert.equal(superEval.batches.find((b) => b.id === 'role_super_admin')?.earned, true);
    assert.equal(superEval.batches.find((b) => b.id === 'role_super_admin')?.awardSource, 'OFFICIAL_ROLE');
    assert.equal(superEval.batches.find((b) => b.id === 'role_admin')?.earned, false);
    assert.equal(superEval.batches.find((b) => b.id === 'role_moderator')?.earned, false);
    assert.equal(superEval.batches.find((b) => b.id === 'vip_15')?.earned, true);
    assert.equal(superEval.batches.find((b) => b.id === 'vip_15')?.awardSource, 'VIP_AUTO');
    assert.equal(superEval.batches.find((b) => b.id === 'vip_11_14')?.earned, true);
    assert.equal(superEval.batches.find((b) => b.id === 'vip_6_10')?.earned, true);
    assert.equal(superEval.batches.find((b) => b.id === 'vip_1_5')?.earned, true);

    const adminEval = evaluateUserBatches(adminUid);
    assert.equal(adminEval.batches.find((b) => b.id === 'role_admin')?.earned, true);
    assert.equal(adminEval.batches.find((b) => b.id === 'role_super_admin')?.earned, false);
    assert.equal(adminEval.batches.find((b) => b.id === 'vip_6_10')?.earned, true);
    assert.equal(adminEval.batches.find((b) => b.id === 'vip_11_14')?.earned, false);

    const modEval = evaluateUserBatches(modUid);
    assert.equal(modEval.batches.find((b) => b.id === 'role_moderator')?.earned, true);
    assert.equal(modEval.batches.find((b) => b.id === 'vip_1_5')?.earned, true);
    assert.equal(modEval.batches.find((b) => b.id === 'vip_6_10')?.earned, false);

    console.log('4. Verifying strict RBAC defaults (Admin & Moderator = ZERO write permissions by default)...');
    const superPerms = getEffectiveBatchPermissions(superUid, 'SUPER_ADMIN');
    assert.equal(superPerms.canCreate, true);
    assert.equal(superPerms.canEdit, true);
    assert.equal(superPerms.canToggle, true);
    assert.equal(superPerms.canAssign, true);
    assert.equal(superPerms.canManagePermissions, true);

    const adminPermsDefault = getEffectiveBatchPermissions(adminUid, 'EVENT_MANAGER');
    assert.equal(adminPermsDefault.canCreate, false);
    assert.equal(adminPermsDefault.canEdit, false);
    assert.equal(adminPermsDefault.canToggle, false);
    assert.equal(adminPermsDefault.canAssign, false);
    assert.equal(adminPermsDefault.canManagePermissions, false);

    const modPermsDefault = getEffectiveBatchPermissions(modUid, 'MODERATOR');
    assert.equal(modPermsDefault.canCreate, false);
    assert.equal(modPermsDefault.canAssign, false);

    const regularPerms = getEffectiveBatchPermissions(regularUid, null);
    assert.equal(regularPerms.canView, false);
    assert.equal(regularPerms.canAssign, false);

    // Unauthorized Admin & Moderator calls MUST throw
    assert.throws(
      () =>
        createBatchDefinitionByAdmin({
          actorUid: adminUid,
          actorEmail: 'admin.batch@test.rivo',
          actorRole: 'EVENT_MANAGER',
          name: 'Unauthorized Batch',
          category: 'SPECIAL',
          description: 'Should fail',
          requirementText: 'Should fail',
          rarity: 'EPIC',
        }),
      /permission/i
    );

    assert.throws(
      () =>
        manageUserBatchByAdmin({
          actorUid: modUid,
          actorEmail: 'mod.batch@test.rivo',
          actorRole: 'MODERATOR',
          targetUid: regularUid,
          batchId: 'spec_event_winner',
          action: 'GRANT',
        }),
      /permission/i
    );

    console.log('5. Verifying Super Admin blocks manual assignment of Official Role, VIP & Achievement batches...');
    for (const protectedId of ['role_super_admin', 'vip_15', 'ach_shining_king']) {
      assert.throws(
        () =>
          manageUserBatchByAdmin({
            actorUid: superUid,
            actorEmail: 'super.batch@test.rivo',
            actorRole: 'SUPER_ADMIN',
            targetUid: regularUid,
            batchId: protectedId,
            action: 'GRANT',
          }),
        /cannot be (manually )?assigned/i
      );
    }

    console.log('6. Verifying Super Admin delegation, custom batch CRUD, enable/disable, duplicate prevention & audit log...');
    // Delegate ONLY canAssign to Event Manager
    setBatchPermissionsBySuperAdmin({
      actorUid: superUid,
      actorEmail: 'super.batch@test.rivo',
      actorRole: 'SUPER_ADMIN',
      targetUid: adminUid,
      canCreate: false,
      canEdit: false,
      canToggle: false,
      canAssign: true,
    });

    // Delegated admin STILL cannot create
    assert.throws(
      () =>
        createBatchDefinitionByAdmin({
          actorUid: adminUid,
          actorEmail: 'admin.batch@test.rivo',
          actorRole: 'EVENT_MANAGER',
          name: 'Still Blocked',
          category: 'SPECIAL',
          description: 'No create perm',
          requirementText: 'No create perm',
          rarity: 'RARE',
        }),
      /permission/i
    );

    // Delegated admin CAN assign Special batch
    const afterGrant = manageUserBatchByAdmin({
      actorUid: adminUid,
      actorEmail: 'admin.batch@test.rivo',
      actorRole: 'EVENT_MANAGER',
      targetUid: regularUid,
      batchId: 'spec_event_winner',
      action: 'GRANT',
      reason: 'Spring Voice Championship Winner',
    });
    const grantedBatch = afterGrant.batches.find((b) => b.id === 'spec_event_winner')!;
    assert.equal(grantedBatch.earned, true);
    assert.equal(grantedBatch.awardSource, 'ADMIN_AWARDED');
    assert.equal(grantedBatch.awardedByEmail, 'admin.batch@test.rivo');
    assert.equal(grantedBatch.awardedReason, 'Spring Voice Championship Winner');

    // Duplicate grant MUST fail
    assert.throws(
      () =>
        manageUserBatchByAdmin({
          actorUid: superUid,
          actorEmail: 'super.batch@test.rivo',
          actorRole: 'SUPER_ADMIN',
          targetUid: regularUid,
          batchId: 'spec_event_winner',
          action: 'GRANT',
        }),
      /already awarded|Duplicate/i
    );

    // Super Admin creates custom batch, edits it, disables it, re-enables it
    const customDef = createBatchDefinitionByAdmin({
      actorUid: superUid,
      actorEmail: 'super.batch@test.rivo',
      actorRole: 'SUPER_ADMIN',
      name: 'Winter Gala Star',
      category: 'SPECIAL',
      description: 'Awarded to standout Winter Gala performers.',
      requirementText: 'Win Top Performer in RIVO Winter Gala',
      rarity: 'LEGENDARY',
    });
    assert.equal(listBatchDefinitions().length, 33);

    updateBatchDefinitionByAdmin({
      actorUid: superUid,
      actorEmail: 'super.batch@test.rivo',
      actorRole: 'SUPER_ADMIN',
      batchId: customDef.id,
      enabled: false,
    });
    assert.equal(
      evaluateUserBatches(regularUid).batches.some((b) => b.id === customDef.id),
      false,
      'Disabled batch must be hidden from evaluated profile batches'
    );

    updateBatchDefinitionByAdmin({
      actorUid: superUid,
      actorEmail: 'super.batch@test.rivo',
      actorRole: 'SUPER_ADMIN',
      batchId: customDef.id,
      enabled: true,
    });
    assert.equal(
      evaluateUserBatches(regularUid).batches.some((b) => b.id === customDef.id),
      true,
      'Re-enabled batch must reappear'
    );

    // Revoke admin-awarded batch
    const afterRevoke = manageUserBatchByAdmin({
      actorUid: adminUid,
      actorEmail: 'admin.batch@test.rivo',
      actorRole: 'EVENT_MANAGER',
      targetUid: regularUid,
      batchId: 'spec_event_winner',
      action: 'REVOKE',
      reason: 'Verification test cleanup',
    });
    assert.equal(afterRevoke.batches.find((b) => b.id === 'spec_event_winner')?.earned, false);

    // Verify audit log captured all actions
    const logs = getBatchAuditLogs(50);
    const actions = new Set(logs.map((l) => l.action));
    assert.ok(actions.has('BATCH_PERMISSIONS_UPDATED'), 'Missing BATCH_PERMISSIONS_UPDATED log');
    assert.ok(actions.has('BATCH_ADMIN_AWARDED'), 'Missing BATCH_ADMIN_AWARDED log');
    assert.ok(actions.has('BATCH_ADMIN_REVOKED'), 'Missing BATCH_ADMIN_REVOKED log');
    assert.ok(actions.has('BATCH_DEFINITION_CREATED'), 'Missing BATCH_DEFINITION_CREATED log');
    assert.ok(actions.has('BATCH_DEFINITION_DISABLED'), 'Missing BATCH_DEFINITION_DISABLED log');
    assert.ok(actions.has('BATCH_DEFINITION_ENABLED'), 'Missing BATCH_DEFINITION_ENABLED log');

    console.log('7. Verifying Profile DP & Cover backup persistence & ensureUserRecord preservation...');
    const testAssetId = 'avt_0123456789abcdef0123.png';
    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';
    assert.equal(restoreProfileMediaFile('../evil.png', tinyPngBase64), null, 'Path traversal must be rejected');
    saveProfileMediaBackup(testAssetId, 'image/png', tinyPngBase64);
    const savedBackup = getProfileMediaBackup(testAssetId);
    assert.ok(savedBackup && savedBackup.base64 === tinyPngBase64, 'Profile media backup must be stored');
    deleteProfileMediaFile(testAssetId);
    assert.equal(resolveProfileMediaFile(testAssetId), null, 'File should be absent before restore');
    const restored = restoreProfileMediaFile(testAssetId, savedBackup.base64);
    assert.ok(restored && fs.existsSync(restored.filePath), 'Profile media file must rehydrate from backup');
    deleteProfileMediaFile(testAssetId);
    deleteProfileMediaBackup(testAssetId);

    // Ensure login sync never overwrites a user's custom uploaded avatar or cover
    store.users[regularUid].avatarAssetId = 'avt_fedcba9876543210fedc.png';
    store.users[regularUid].avatarUrl = '/api/media/profile/avt_fedcba9876543210fedc.png';
    store.users[regularUid].coverAssetId = 'cov_fedcba9876543210fedc.png';
    store.users[regularUid].coverImageUrl = '/api/media/profile/cov_fedcba9876543210fedc.png';
    const reSynced = ensureUserRecord({
      uid: regularUid,
      email: 'regular.batch@test.rivo',
      emailVerified: true,
      username: 'RegularTester',
      avatarUrl: 'https://lh3.googleusercontent.com/stale-oauth-avatar',
    });
    assert.equal(reSynced.avatarUrl, '/api/media/profile/avt_fedcba9876543210fedc.png');
    assert.equal(reSynced.coverImageUrl, '/api/media/profile/cov_fedcba9876543210fedc.png');

    console.log('8. Verifying YouTube Video Room URL validation, RBAC, queue & playback sync...');
    assert.equal(parseYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(parseYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=42'), 'dQw4w9WgXcQ');
    assert.equal(parseYouTubeVideoId('https://youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(parseYouTubeVideoId('https://www.youtube.com/embed/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(parseYouTubeVideoId('https://www.youtube.com/live/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(parseYouTubeVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(parseYouTubeVideoId('https://evil.example.com/watch?v=dQw4w9WgXcQ'), null);
    assert.equal(parseYouTubeVideoId('not-a-valid-youtube-link'), null);

    const ytRoom = createNormalVoiceRoom({
      owner: store.users[superUid],
      title: 'YouTube Sync Verification Room',
      topic: 'Watch Party',
      category: 'Music',
      isPrivate: false,
    });
    updateRoomSettings({
      roomId: ytRoom.id,
      actorUid: superUid,
      roomMode: 'VIDEO',
    });

    // Non-owner must be blocked from adding YouTube video by default
    assert.throws(
      () =>
        addRoomYouTubeVideo({
          roomId: ytRoom.id,
          actorUid: regularUid,
          actorName: 'RegularTester',
          videoId: 'dQw4w9WgXcQ',
          title: 'Unauthorized Video',
          thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
        }),
      /Only the room host and admins can add videos/i
    );

    const loaded = addRoomYouTubeVideo({
      roomId: ytRoom.id,
      actorUid: superUid,
      actorName: 'SuperTester',
      videoId: 'dQw4w9WgXcQ',
      title: 'Test Official Video',
      thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    });
    assert.equal(loaded.startedImmediately, true);
    assert.equal(loaded.youtubeState.videoId, 'dQw4w9WgXcQ');
    assert.ok(typeof loaded.youtubeState.startedAtServerTime === 'number');

    const queued = addRoomYouTubeVideo({
      roomId: ytRoom.id,
      actorUid: superUid,
      actorName: 'SuperTester',
      videoId: 'M7lc1UVf-VE',
      title: 'Queued Second Video',
      thumbnailUrl: 'https://i.ytimg.com/vi/M7lc1UVf-VE/hqdefault.jpg',
    });
    assert.equal(queued.startedImmediately, false);
    assert.equal(queued.youtubeState.queue.length, 1);
    const queuedItemId = queued.youtubeState.queue[0].id;

    const nextPlayed = advanceRoomYouTubeVideo({
      roomId: ytRoom.id,
      expectedVideoId: 'dQw4w9WgXcQ',
      reason: 'ENDED',
    });
    assert.equal(nextPlayed.advanced, true);
    assert.equal(nextPlayed.youtubeState.videoId, 'M7lc1UVf-VE');
    assert.equal(nextPlayed.youtubeState.queue.length, 0);

    // Add & remove queue item
    const queuedAgain = addRoomYouTubeVideo({
      roomId: ytRoom.id,
      actorUid: superUid,
      actorName: 'SuperTester',
      videoId: 'dQw4w9WgXcQ',
      title: 'Removable Video',
      thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    });
    assert.notEqual(queuedAgain.youtubeState.queue[0].id, queuedItemId);
    const afterRemove = removeRoomYouTubeQueueItem({
      roomId: ytRoom.id,
      actorUid: superUid,
      itemId: queuedAgain.youtubeState.queue[0].id,
    });
    assert.equal(afterRemove.youtubeState.queue.length, 0);

    console.log('ALL PROFILE BATCHES, MEDIA PERSISTENCE, YOUTUBE SYNC & RBAC TESTS PASSED!');
  } finally {
    if (originalExists && originalContent !== null) {
      fs.writeFileSync(STORE_FILE, originalContent, 'utf8');
    }
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
