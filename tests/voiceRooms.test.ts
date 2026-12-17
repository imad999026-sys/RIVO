import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADVANCED_ROOM_ROLE_LIMITS,
  ensureUserRecord,
  getStore,
  getWallet,
  persistStore,
} from '../server/store.ts';
import {
  LEADERSHIP_ABSENT_MESSAGE,
  MAX_DAILY_ROOM_EXP,
  applyCustomRoomBackground,
  assignRoomRole,
  createAdvancedVoiceRoom,
  createNormalVoiceRoom,
  handleOwnerRealtimePresenceChange,
  joinAdvancedVoiceRoom,
  joinNormalVoiceRoom,
  leaveAdvancedVoiceRoom,
  leaveNormalVoiceRoom,
  performRoomSeatAction,
  queueRoomTaskExp,
  recomputeAdvancedRoomLevel,
  removeCustomRoomBackground,
  selectRoomPresetBackground,
  setCustomBackgroundLeadershipAuth,
  settleHourlyRoomExp,
  updateCustomBackgroundFraming,
  updateRoomSettings,
} from '../server/voiceRooms.ts';
import {
  parseAndValidateImageUpload,
  resolveRoomBackgroundFile,
} from '../server/imageModeration.ts';

// Backup existing store if present so tests leave disk pristine
const storePath = path.resolve(process.cwd(), 'data', 'rivo-store.json');
const backup = fs.existsSync(storePath) ? fs.readFileSync(storePath, 'utf8') : null;

try {
  const store = getStore();

  // Create test users
  const owner = ensureUserRecord({
    uid: 'test_owner',
    email: 'owner@test.rivo',
    emailVerified: true,
    username: 'OwnerOne',
    avatarUrl: '',
  });
  const member2 = ensureUserRecord({
    uid: 'test_m2',
    email: 'm2@test.rivo',
    emailVerified: true,
    username: 'SecondMember',
    avatarUrl: '',
  });
  const member3 = ensureUserRecord({
    uid: 'test_m3',
    email: 'm3@test.rivo',
    emailVerified: true,
    username: 'ThirdMember',
    avatarUrl: '',
  });
  const bannedUser = ensureUserRecord({
    uid: 'test_banned',
    email: 'banned@test.rivo',
    emailVerified: true,
    username: 'BannedUser',
    avatarUrl: '',
  });
  bannedUser.status = 'BANNED';

  // -------------------------------------------------------------------------
  // TEST 1: NORMAL ROOM — TEMPORARY, NO ADMINS, ATOMIC TRANSFER & CLOSURE
  // -------------------------------------------------------------------------
  const normalRoom = createNormalVoiceRoom({
    owner,
    title: 'Free Temp Lounge',
    topic: 'Testing transfer',
    category: 'Lounge',
    isPrivate: false,
  });
  assert.equal(normalRoom.roomType, 'NORMAL');
  assert.equal(normalRoom.isPermanent, false);
  assert.equal(normalRoom.seatCapacity, 10);
  assert.equal(normalRoom.seats.length, 10);
  assert.equal(normalRoom.partnerSeatEnabled, false);
  assert.equal(normalRoom.roleLimits.maxAdmins, 0);
  assert.equal(normalRoom.roleLimits.maxCoOwners, 0);

  joinNormalVoiceRoom(normalRoom.id, member2);
  joinNormalVoiceRoom(normalRoom.id, member3);

  // Reject admin assignment in Normal room
  assert.throws(
    () =>
      assignRoomRole({
        roomId: normalRoom.id,
        actorUid: owner.uid,
        targetUid: member2.uid,
        newRole: 'ADMIN',
      }),
    /Normal temporary rooms do not support admins or co-owners/
  );

  // Owner leaves -> atomic transfer to 2nd eligible joined user (member2)
  const leave1 = leaveNormalVoiceRoom(normalRoom.id, owner.uid);
  assert.equal(leave1.closed, false);
  assert.equal(leave1.transferredToUid, member2.uid);
  assert.equal(leave1.room.ownerUid, member2.uid);

  // Suspend member3 before member2 leaves -> no eligible members remain -> room closes!
  member3.status = 'SUSPENDED';
  const leave2 = leaveNormalVoiceRoom(normalRoom.id, member2.uid);
  assert.equal(leave2.closed, true);
  assert.equal(leave2.room.status, 'CLOSED');
  assert.equal(leave2.transferredToUid, null);
  member3.status = 'ACTIVE';

  // -------------------------------------------------------------------------
  // TEST 2: ADVANCED ROOM — PERMANENCE, LEADERSHIP LOCKOUT, LEVEL 1-10 LIMITS
  // -------------------------------------------------------------------------
  const advRoom = createAdvancedVoiceRoom({
    owner,
    title: 'Permanent Sovereign Stage',
    topic: 'Levels 1-10 test',
    category: 'Lounge',
    isPrivate: false,
  });
  assert.equal(advRoom.roomType, 'ADVANCED');
  assert.equal(advRoom.isPermanent, true);
  assert.equal(advRoom.seatCapacity, 10);
  assert.equal(advRoom.seats.length, 10);
  assert.equal(advRoom.partnerSeatEnabled, false);
  assert.ok(advRoom.permanentRoomId?.startsWith('RIVO-'));
  assert.equal(advRoom.roomLevel, 1);
  assert.deepEqual(advRoom.roleLimits, { maxAdmins: 2, maxCoOwners: 0 });

  // Verify exact Level 1..10 limits table
  for (let lvl = 1; lvl <= 10; lvl++) {
    assert.equal(ADVANCED_ROOM_ROLE_LIMITS[lvl].maxAdmins, lvl + 1);
    assert.equal(ADVANCED_ROOM_ROLE_LIMITS[lvl].maxCoOwners, lvl === 9 ? 1 : lvl === 10 ? 2 : 0);
  }

  // Verify default thresholds are NOT invented for levels 2..10
  assert.equal(store.roomLevelConfig[0].requiredExp, 0);
  for (let i = 1; i < 10; i++) {
    assert.equal(store.roomLevelConfig[i].requiredExp, null);
  }

  joinAdvancedVoiceRoom(advRoom.id, member2);
  joinAdvancedVoiceRoom(advRoom.id, member3);

  // Assign 2 admins at Level 1 (allowed), then 3rd admin must fail, Co-Owner at Lv.1 must fail
  assignRoomRole({ roomId: advRoom.id, actorUid: owner.uid, targetUid: member2.uid, newRole: 'ADMIN' });
  assignRoomRole({ roomId: advRoom.id, actorUid: owner.uid, targetUid: member3.uid, newRole: 'ADMIN' });

  const member4 = ensureUserRecord({
    uid: 'test_m4',
    email: 'm4@test.rivo',
    emailVerified: true,
    username: 'FourthMember',
    avatarUrl: '',
  });
  joinAdvancedVoiceRoom(advRoom.id, member4);

  assert.throws(
    () =>
      assignRoomRole({
        roomId: advRoom.id,
        actorUid: owner.uid,
        targetUid: member4.uid,
        newRole: 'ADMIN',
      }),
    /maximum 2 admins/
  );

  assert.throws(
    () =>
      assignRoomRole({
        roomId: advRoom.id,
        actorUid: owner.uid,
        targetUid: member4.uid,
        newRole: 'CO_OWNER',
      }),
    /Co-Owner positions unlock at Room Level 9/
  );

  // Admin cannot demote or kick Owner
  assert.throws(
    () =>
      assignRoomRole({
        roomId: advRoom.id,
        actorUid: member2.uid,
        targetUid: owner.uid,
        newRole: 'MEMBER',
      }),
    /Room Owner cannot be demoted/
  );
  assert.throws(
    () =>
      performRoomSeatAction({
        roomId: advRoom.id,
        actorUid: member2.uid,
        action: 'KICK_USER',
        targetUid: owner.uid,
      }),
    /Room Owner cannot be muted or removed/
  );

  // Owner leaves Advanced Room -> ownership NEVER transfers; member2 (Admin) still present -> mics stay available
  const afterOwnerLeave = leaveAdvancedVoiceRoom(advRoom.id, owner.uid);
  assert.equal(afterOwnerLeave.ownerUid, owner.uid);
  assert.equal(afterOwnerLeave.status, 'OPEN');
  assert.equal(afterOwnerLeave.micsUnavailable, false);

  // Remaining admins leave -> Owner + all Admins/Co-Owners absent -> mics disabled + exact banner
  leaveAdvancedVoiceRoom(advRoom.id, member2.uid);
  const afterAllLeadersLeave = leaveAdvancedVoiceRoom(advRoom.id, member3.uid);
  assert.equal(afterAllLeadersLeave.ownerUid, owner.uid);
  assert.equal(afterAllLeadersLeave.status, 'OPEN');
  assert.equal(afterAllLeadersLeave.micsUnavailable, true);
  assert.equal(afterAllLeadersLeave.micsUnavailableReason, LEADERSHIP_ABSENT_MESSAGE);

  // Authorized leadership returns -> mics restored automatically
  const afterOwnerReturn = joinAdvancedVoiceRoom(advRoom.id, owner);
  assert.equal(afterOwnerReturn.micsUnavailable, false);
  assert.equal(afterOwnerReturn.micsUnavailableReason, null);

  // -------------------------------------------------------------------------
  // TEST 3: EXP ENGINE — 5MIN STAY, 10K/50K RED PACKETS, LOCKED ROOMS, 55K CAP
  // -------------------------------------------------------------------------
  // Queue 5-min stay EXP + duplicate protection
  const stay1 = queueRoomTaskExp({
    roomId: advRoom.id,
    actorUid: owner.uid,
    source: 'VOICE_STAY',
    rawExp: 5,
    idempotencyKey: 'test_stay_1',
  });
  assert.equal(stay1.queuedExp, 5);
  const stayDup = queueRoomTaskExp({
    roomId: advRoom.id,
    actorUid: owner.uid,
    source: 'VOICE_STAY',
    rawExp: 5,
    idempotencyKey: 'test_stay_1',
  });
  assert.equal(stayDup.queuedExp, 0);
  assert.equal(stayDup.skippedReason, 'DUPLICATE_EXP_KEY');

  // Gift EXP queue check (5,000 EXP from 50,000 coins)
  const ownerWallet = getWallet(owner.uid);
  ownerWallet.balance = 100_000;
  const giftExp5k = queueRoomTaskExp({
    roomId: advRoom.id,
    actorUid: owner.uid,
    source: 'GIFT',
    rawExp: 5000,
    idempotencyKey: 'test_gift_5k_1',
  });
  assert.equal(giftExp5k.queuedExp, 5000);

  // Locked room earns ZERO EXP for gifts
  const lockedAdv = createAdvancedVoiceRoom({
    owner,
    title: 'Locked Vault Room',
    topic: 'Private',
    category: 'Lounge',
    isPrivate: true,
  });
  assert.equal(lockedAdv.seatCapacity, 10);
  assert.equal(lockedAdv.partnerSeatEnabled, false);

  // Partner Seat toggle authorization test (member4 is regular member at this point)
  assert.throws(
    () =>
      updateRoomSettings({
        roomId: advRoom.id,
        actorUid: member4.uid,
        partnerSeatEnabled: true,
      }),
    /Only the Room Owner, Co-Owner, or Admin/
  );
  const { room: toggledOn } = updateRoomSettings({
    roomId: advRoom.id,
    actorUid: owner.uid,
    partnerSeatEnabled: true,
  });
  assert.equal(toggledOn.partnerSeatEnabled, true);
  assert.equal(toggledOn.seats.length, 10);
  const { room: toggledOff } = updateRoomSettings({
    roomId: advRoom.id,
    actorUid: owner.uid,
    partnerSeatEnabled: false,
  });
  assert.equal(toggledOff.partnerSeatEnabled, false);
  const lockedExp = queueRoomTaskExp({
    roomId: lockedAdv.id,
    actorUid: owner.uid,
    source: 'GIFT',
    rawExp: 1000,
    idempotencyKey: 'test_locked_gift_1',
  });
  assert.equal(lockedExp.queuedExp, 0);
  assert.equal(lockedExp.skippedReason, 'LOCKED_ROOM_NO_EXP');

  // Daily cap (55,000 EXP) enforcement + separation of Task Contribution vs Awarded EXP
  queueRoomTaskExp({
    roomId: advRoom.id,
    actorUid: owner.uid,
    source: 'GIFT',
    rawExp: 60_000,
    idempotencyKey: 'test_big_gift_1',
  });

  // Before hourly settlement: roomXp is still 0, task contribution is 65,005
  const liveAdv = store.rooms[advRoom.id];
  assert.equal(liveAdv.roomXp, 0);
  assert.equal(liveAdv.expState?.dailyTaskContributionExp, 65_005);
  assert.equal(liveAdv.expState?.dailyAwardedExp, 0);

  // Configure Level 2..10 thresholds (e.g. Level 9 = 50,000) and run hourly settlement
  store.roomLevelConfig[8].requiredExp = 50_000; // Level 9
  const settled = settleHourlyRoomExp(advRoom.id);
  assert.equal(settled.totalAwarded, MAX_DAILY_ROOM_EXP);
  assert.equal(liveAdv.roomXp, MAX_DAILY_ROOM_EXP);
  assert.equal(liveAdv.expState?.dailyAwardedExp, MAX_DAILY_ROOM_EXP);
  assert.equal(liveAdv.roomLevel, 9);
  assert.deepEqual(liveAdv.roleLimits, { maxAdmins: 10, maxCoOwners: 1 });

  // At Level 9, Owner can now assign 1 Co-Owner, and a 2nd Co-Owner must be rejected!
  assignRoomRole({
    roomId: advRoom.id,
    actorUid: owner.uid,
    targetUid: member4.uid,
    newRole: 'CO_OWNER',
  });
  assert.throws(
    () =>
      assignRoomRole({
        roomId: advRoom.id,
        actorUid: owner.uid,
        targetUid: member2.uid,
        newRole: 'CO_OWNER',
      }),
    /maximum 1 Co-Owner/
  );

  // -------------------------------------------------------------------------
  // TEST 4: LEVEL 1-9 PRESETS + LEVEL 10 EXCLUSIVE CUSTOM BACKGROUND RULES
  // -------------------------------------------------------------------------
  // At Level 9, all 3 predefined presets work, but custom upload is strictly blocked
  const preset1 = selectRoomPresetBackground({
    roomId: advRoom.id,
    actorUid: owner.uid,
    preset: 'NEON_BLUE_GALAXY',
  });
  assert.equal(preset1.background?.mode, 'PRESET');
  assert.equal(preset1.background?.preset, 'NEON_BLUE_GALAXY');

  const preset2 = selectRoomPresetBackground({
    roomId: advRoom.id,
    actorUid: owner.uid,
    preset: 'BLACK_GOLD_ROYAL',
  });
  assert.equal(preset2.background?.preset, 'BLACK_GOLD_ROYAL');

  assert.throws(
    () =>
      applyCustomRoomBackground({
        roomId: advRoom.id,
        actorUid: owner.uid,
        assetId: 'rbg_0123456789abcdef0123.webp',
        assetUrl: '/api/rooms/background-assets/rbg_0123456789abcdef0123.webp',
      }),
    /Advanced Room Level 10/
  );

  // Upgrade room to Level 10 via admin threshold config
  store.roomLevelConfig[9].requiredExp = 55_000;
  recomputeAdvancedRoomLevel(liveAdv);
  assert.equal(liveAdv.roomLevel, 10);

  // At Level 10, Co-Owner (member4) and Admin (member2) CANNOT upload custom BG by default
  assert.throws(
    () =>
      applyCustomRoomBackground({
        roomId: advRoom.id,
        actorUid: member4.uid,
        assetId: 'rbg_0123456789abcdef0123.webp',
        assetUrl: '/api/rooms/background-assets/rbg_0123456789abcdef0123.webp',
      }),
    /Only the verified Level 10 Room Owner/
  );
  assert.throws(
    () =>
      setCustomBackgroundLeadershipAuth({
        roomId: advRoom.id,
        actorUid: member4.uid,
        allowLeadershipManageCustom: true,
      }),
    /Only the verified Level 10 Room Owner/
  );

  // Verified Level 10 Owner applies custom background + updates crop/reposition
  const applied = applyCustomRoomBackground({
    roomId: advRoom.id,
    actorUid: owner.uid,
    assetId: 'rbg_0123456789abcdef0123.webp',
    assetUrl: '/api/rooms/background-assets/rbg_0123456789abcdef0123.webp',
    cropPositionX: 42,
    cropPositionY: 60,
    cropZoom: 1.35,
  });
  assert.equal(applied.room.background?.mode, 'CUSTOM');
  assert.equal(applied.room.background?.cropPositionX, 42);
  assert.equal(applied.room.background?.cropZoom, 1.35);

  const reframed = updateCustomBackgroundFraming({
    roomId: advRoom.id,
    actorUid: owner.uid,
    cropPositionX: 55,
    cropPositionY: 48,
    cropZoom: 1.5,
  });
  assert.equal(reframed.background?.cropPositionX, 55);
  assert.equal(reframed.background?.cropZoom, 1.5);

  // Co-Owner still cannot override active custom BG with a preset unless owner explicitly authorizes
  assert.throws(
    () =>
      selectRoomPresetBackground({
        roomId: advRoom.id,
        actorUid: member4.uid,
        preset: 'ROYAL_PURPLE',
      }),
    /Only the Level 10 Room Owner/
  );

  // Owner explicitly authorizes Admins & Co-Owners -> Co-Owner can now remove custom BG
  setCustomBackgroundLeadershipAuth({
    roomId: advRoom.id,
    actorUid: owner.uid,
    allowLeadershipManageCustom: true,
  });
  const removed = removeCustomRoomBackground({
    roomId: advRoom.id,
    actorUid: member4.uid,
  });
  assert.equal(removed.room.background?.mode, 'PRESET');
  assert.equal(removed.removedAssetId, 'rbg_0123456789abcdef0123.webp');

  // Security validation: block SVG / spoofed magic bytes & path traversal
  assert.throws(
    () => parseAndValidateImageUpload('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='),
    /Unsupported image format/
  );
  const fakePngBase64 = Buffer.alloc(128, 0x41).toString('base64');
  assert.throws(
    () => parseAndValidateImageUpload(`data:image/png;base64,${fakePngBase64}`),
    /signature does not match/
  );
  assert.equal(resolveRoomBackgroundFile('../rivo-store.json'), null);

  // -------------------------------------------------------------------------
  // TEST 5: FIXED OWNER SEAT FINAL RULE (PERMANENT SEAT 0 + REAL-TIME LEAVE)
  // -------------------------------------------------------------------------
  owner.avatarUrl = 'https://example.com/owner-dp.png';
  const ownerSeatRoom = createAdvancedVoiceRoom({
    owner,
    title: 'Royal Fixed Seat Lounge',
    topic: 'Fixed owner seat verification',
    category: 'Lounge',
    isPrivate: false,
  });
  assert.equal(ownerSeatRoom.seats.length, 10);
  assert.equal(ownerSeatRoom.ownerPresent, true);
  assert.equal(ownerSeatRoom.seats[0].seatIndex, 0);
  assert.equal(ownerSeatRoom.seats[0].seatType, 'OWNER');
  assert.equal(ownerSeatRoom.seats[0].occupantUid, owner.uid);
  assert.equal(ownerSeatRoom.seats[0].occupantAvatar, 'https://example.com/owner-dp.png');
  assert.equal(ownerSeatRoom.seats[0].occupantName, owner.username);
  assert.equal(ownerSeatRoom.seats[0].isOwnerAbsent, false);
  assert.equal(ownerSeatRoom.seats[0].ownerPresenceStatus, 'ONLINE');

  // Add normal member, admin, and verify none can take Seat 0
  joinAdvancedVoiceRoom(ownerSeatRoom.id, member2);
  joinAdvancedVoiceRoom(ownerSeatRoom.id, member3);
  assignRoomRole({
    roomId: ownerSeatRoom.id,
    actorUid: owner.uid,
    targetUid: member2.uid,
    newRole: 'ADMIN',
  });

  // Rule 2: Owner cannot change, move, swap, leave, lock, or transfer Seat 0
  assert.throws(
    () =>
      performRoomSeatAction({
        roomId: ownerSeatRoom.id,
        actorUid: owner.uid,
        action: 'TAKE',
        seatIndex: 2,
      }),
    /permanently fixed on Seat 1/
  );
  assert.throws(
    () =>
      performRoomSeatAction({
        roomId: ownerSeatRoom.id,
        actorUid: owner.uid,
        action: 'LEAVE_SEAT',
      }),
    /cannot leave, release, or transfer the fixed Owner Seat/
  );
  assert.throws(
    () =>
      performRoomSeatAction({
        roomId: ownerSeatRoom.id,
        actorUid: owner.uid,
        action: 'LOCK',
        seatIndex: 0,
      }),
    /cannot be locked, unlocked, or modified/
  );
  assert.throws(
    () =>
      performRoomSeatAction({
        roomId: ownerSeatRoom.id,
        actorUid: owner.uid,
        action: 'INVITE',
        seatIndex: 0,
        targetUid: member3.uid,
      }),
    /permanently reserved for the Room Owner/
  );
  assert.throws(
    () =>
      performRoomSeatAction({
        roomId: ownerSeatRoom.id,
        actorUid: owner.uid,
        action: 'SWAP' as any,
        seatIndex: 1,
      }),
    /not permitted/
  );

  // Rule 5, 6, 8: When owner disconnects/leaves, Seat 0 stays fixed with owner DP, username, and LEAVE status
  const whenOwnerLeft = handleOwnerRealtimePresenceChange(ownerSeatRoom.id, owner.uid, false);
  assert.ok(whenOwnerLeft);
  assert.equal(whenOwnerLeft.seats.length, 10);
  assert.equal(whenOwnerLeft.ownerPresent, false);
  assert.equal(whenOwnerLeft.seats[0].occupantUid, owner.uid);
  assert.equal(whenOwnerLeft.seats[0].occupantName, owner.username);
  assert.equal(whenOwnerLeft.seats[0].occupantAvatar, 'https://example.com/owner-dp.png');
  assert.equal(whenOwnerLeft.seats[0].isOwnerAbsent, true);
  assert.equal(whenOwnerLeft.seats[0].ownerPresenceStatus, 'LEAVE');
  assert.equal(whenOwnerLeft.seats[0].isMicLive, false);
  assert.equal(whenOwnerLeft.seats[0].isSpeaking, false);

  // Rule 3 & 7: Neither Admin nor normal user can take Seat 0 even while Owner is absent (LEAVE)
  assert.throws(
    () =>
      performRoomSeatAction({
        roomId: ownerSeatRoom.id,
        actorUid: member2.uid, // ADMIN
        action: 'TAKE',
        seatIndex: 0,
      }),
    /permanently reserved exclusively for the Room Owner/
  );
  assert.throws(
    () =>
      performRoomSeatAction({
        roomId: ownerSeatRoom.id,
        actorUid: member3.uid, // MEMBER
        action: 'TAKE',
        seatIndex: 0,
      }),
    /permanently reserved exclusively for the Room Owner/
  );
  // Also verify Co-Owner at Level 10 cannot take Seat 0 when owner is absent
  leaveAdvancedVoiceRoom(advRoom.id, owner.uid);
  assert.equal(store.rooms[advRoom.id].seats[0].occupantUid, owner.uid);
  assert.equal(store.rooms[advRoom.id].seats[0].ownerPresenceStatus, 'LEAVE');
  assert.throws(
    () =>
      performRoomSeatAction({
        roomId: advRoom.id,
        actorUid: member4.uid, // CO_OWNER
        action: 'TAKE',
        seatIndex: 0,
      }),
    /permanently reserved exclusively for the Room Owner/
  );

  // Rule 4 & 8: Owner reconnects -> Seat 0 immediately switches from LEAVE back to ONLINE in real time
  const whenOwnerBack = handleOwnerRealtimePresenceChange(ownerSeatRoom.id, owner.uid, true);
  assert.ok(whenOwnerBack);
  assert.equal(whenOwnerBack.ownerPresent, true);
  assert.equal(whenOwnerBack.seats[0].occupantUid, owner.uid);
  assert.equal(whenOwnerBack.seats[0].occupantAvatar, 'https://example.com/owner-dp.png');
  assert.equal(whenOwnerBack.seats[0].isOwnerAbsent, false);
  assert.equal(whenOwnerBack.seats[0].ownerPresenceStatus, 'ONLINE');

  // Clean up test records from store
  recomputeAdvancedRoomLevel(liveAdv);
  console.log('ALL_VOICE_ROOM_TESTS_PASSED');
} finally {
  if (backup !== null) {
    fs.writeFileSync(storePath, backup, 'utf8');
  } else if (fs.existsSync(storePath)) {
    fs.unlinkSync(storePath);
  }
  persistStore; // keep import used
}
