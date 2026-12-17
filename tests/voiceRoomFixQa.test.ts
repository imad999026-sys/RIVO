import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getStore, persistStore, sanitizeRoom } from '../server/store';
import { createNormalVoiceRoom, updateRoomSettings } from '../server/voiceRooms';
import { ROOM_SEAT_CONFIG } from '../src/config/roomConfig';
import { getForceLinkPreview } from '../src/lib/debugLog';

async function run() {
  const store = getStore();
  const ts = Date.now();
  const uidA = `qa_vr_a_${ts}`;
  const uidB = `qa_vr_b_${ts}`;
  const uidOwner = `qa_vr_owner_${ts}`;
  const uidPartner = `qa_vr_partner_${ts}`;
  const marriageId = `qa_vr_cp_${ts}`;
  let createdRoomId: string | null = null;

  try {
    // Seed temporary QA users (cleaned up in finally)
    const makeUser = (uid: string, username: string) => ({
      uid,
      email: `${uid}@rivo.qa`,
      emailVerified: true,
      status: 'ACTIVE',
      username,
      rivoId: `RV-${String(ts).slice(-6)}`,
      avatarUrl: '',
      frameId: 'default',
      vipLevel: 0,
      coins: 1000,
      charm: 100,
      privacyShowRelationships: true,
      showCpInRooms: true,
      showTagsInRooms: true,
      savedRelationshipTags: [] as any[],
      createdAt: new Date().toISOString(),
    });

    store.users[uidOwner] = makeUser(uidOwner, 'OwnerQA') as any;
    store.users[uidPartner] = makeUser(uidPartner, 'PartnerQA') as any;
    store.users[uidA] = makeUser(uidA, 'BestieA') as any;
    store.users[uidB] = makeUser(uidB, 'BestieB') as any;

    // Give uidA & uidB a real Bestie tag
    (store.users[uidA] as any).savedRelationshipTags = [
      {
        partnerUid: uidB,
        partnerName: 'BestieB',
        tagId: 'bestie',
        tagLabel: 'Bestie',
        level: 3,
        createdAt: new Date().toISOString(),
      },
    ];
    // Give uidOwner & uidPartner an active CP marriage
    store.marriages[marriageId] = {
      id: marriageId,
      partnerOneId: uidOwner,
      partnerTwoId: uidPartner,
      status: 'ACTIVE',
      cpLevel: 5,
      cpExp: 1200,
      ringId: 'ring_diamond',
      ringName: 'Diamond Ring',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as any;

    const created = createNormalVoiceRoom({
      owner: store.users[uidOwner] as any,
      title: 'QA Voice Layout Room',
      topic: 'Testing',
      category: 'Lounge',
      region: 'Global',
      isPrivate: false,
    });
    createdRoomId = created.id;
    const rawRoom = store.rooms[created.id];

    // 1. Empty room (only Seat 1 owner seated, Seat 2 empty) -> 0 links!
    rawRoom.seats[0].occupantUid = uidOwner;
    rawRoom.seats[0].isOwnerAbsent = false;
    rawRoom.ownerPresent = true;
    for (let i = 1; i < rawRoom.seats.length; i++) {
      rawRoom.seats[i].occupantUid = null;
      rawRoom.seats[i].occupantName = null;
    }
    let sanitized = sanitizeRoom(rawRoom);
    assert.equal(
      (sanitized.seatLinks || []).length,
      0,
      'Empty room / solo owner must render 0 seat links'
    );
    console.log('PASS 1: Empty room & solo Seat 1 -> 0 links');

    // 2. Seats 3 and 4 (indices 2 and 3) with a real Bestie tag -> 1 link!
    rawRoom.seats[2].occupantUid = uidA;
    rawRoom.seats[2].occupantName = 'BestieA';
    rawRoom.seats[3].occupantUid = uidB;
    rawRoom.seats[3].occupantName = 'BestieB';
    sanitized = sanitizeRoom(rawRoom);
    assert.equal(sanitized.seatLinks?.length, 1, 'Seats 3 & 4 with shared tag must show 1 link');
    assert.equal(sanitized.seatLinks?.[0].pairKey, '2-3');
    assert.equal(sanitized.seatLinks?.[0].kind, 'TAG');
    console.log('PASS 2: Seats 3 & 4 with Bestie tag -> shows link (2-3)');

    // 3. Seats 3 and 5 (indices 2 and 4) with a real tag -> 0 links!
    rawRoom.seats[3].occupantUid = null;
    rawRoom.seats[3].occupantName = null;
    rawRoom.seats[4].occupantUid = uidB;
    rawRoom.seats[4].occupantName = 'BestieB';
    sanitized = sanitizeRoom(rawRoom);
    assert.equal(
      (sanitized.seatLinks || []).length,
      0,
      'Non-adjacent Seats 3 & 5 must show 0 links'
    );
    console.log('PASS 3: Seats 3 & 5 with tag -> shows nothing');

    // 4. Wrong vertical pair: Seats 3 and 7 (indices 2 and 6) -> 0 links!
    rawRoom.seats[4].occupantUid = null;
    rawRoom.seats[6].occupantUid = uidB;
    rawRoom.seats[6].occupantName = 'BestieB';
    sanitized = sanitizeRoom(rawRoom);
    assert.equal(
      (sanitized.seatLinks || []).length,
      0,
      'Vertical pair Seats 3 & 7 must NEVER show a link'
    );
    console.log('PASS 4: Vertical pair Seats 3 & 7 -> shows nothing');

    // 5. Seat 1 and Seat 2 with CP -> shows CP link (0-1)
    rawRoom.seats[1].occupantUid = uidPartner;
    rawRoom.seats[1].occupantName = 'PartnerQA';
    sanitized = sanitizeRoom(rawRoom);
    assert.equal(sanitized.seatLinks?.length, 1, 'Seat 1 & Seat 2 with active CP must show 1 link');
    assert.equal(sanitized.seatLinks?.[0].pairKey, '0-1');
    assert.equal(sanitized.seatLinks?.[0].kind, 'CP');
    console.log('PASS 5: Seat 1 & Seat 2 with CP -> shows CP link (0-1)');

    // 6. Privacy hide respected -> 0 links when hidden by either user
    (store.users[uidPartner] as any).showCpInRooms = false;
    sanitized = sanitizeRoom(rawRoom);
    assert.equal(
      (sanitized.seatLinks || []).length,
      0,
      'Hidden CP must not show a link'
    );
    console.log('PASS 6: Privacy hide respected -> 0 links');

    // 7. Room Settings server updates (name, announcement, tags, privacy, PIN, toggles, mode)
    const updated = updateRoomSettings({
      roomId: created.id,
      actorUid: uidOwner,
      title: 'Renamed Lounge',
      announcement: 'Welcome to QA Lounge!',
      tags: ['Music', 'Chill'],
      isPrivate: true,
      password: '4321',
      textChatEnabled: false,
      imageSharingEnabled: false,
      giftAnimationsEnabled: false,
      micOrderEnabled: true,
      roomMode: 'VIDEO',
    });
    assert.equal(updated.room.title, 'Renamed Lounge');
    assert.equal(updated.room.announcement, 'Welcome to QA Lounge!');
    assert.deepEqual(updated.room.tags, ['Music', 'Chill']);
    assert.equal(updated.room.isPrivate, true);
    assert.equal(updated.room.hasPassword, true);
    assert.equal(updated.room.textChatEnabled, false);
    assert.equal(updated.room.imageSharingEnabled, false);
    assert.equal(updated.room.giftAnimationsEnabled, false);
    assert.equal(updated.room.micOrderEnabled, true);
    assert.equal(updated.room.roomMode, 'VIDEO');

    const clearedPin = updateRoomSettings({
      roomId: created.id,
      actorUid: uidOwner,
      clearPassword: true,
      roomMode: 'VOICE',
    });
    assert.equal(clearedPin.room.hasPassword, false);
    assert.equal(clearedPin.room.roomMode, 'VOICE');
    console.log('PASS 7: All Room Settings options persist & toggle cleanly');

    // 8. Layout config & Force link preview default
    assert.equal(ROOM_SEAT_CONFIG.seatAvatarSize, 56, 'Main seat avatar diameter must be 56px');
    assert.equal(ROOM_SEAT_CONFIG.extraSeatAvatarSize, 56, 'Extra seat avatar diameter must be 56px');
    assert.equal(getForceLinkPreview(), false, 'Force link preview must be OFF by default');
    console.log('PASS 8: Uniform 56px seats & Force link preview OFF by default');

    // 9. Static UI & Component Verification
    const seatLinkSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/SeatRelationshipLink.tsx'),
      'utf8'
    );
    assert.ok(
      !seatLinkSrc.includes('SatinRibbonBowSvg'),
      'SatinRibbonBowSvg must be completely removed from SeatRelationshipLink.tsx'
    );

    const tagIconSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/RelationshipTagIconSvg.tsx'),
      'utf8'
    );
    assert.ok(
      tagIconSrc.includes('GlassTagGlyph') && !tagIconSrc.includes('{label}\n      </span>'),
      'Missing tag image fallback must render glass icon glyph and never a text pill'
    );

    const voiceRoomSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/VoiceRoomSystem.tsx'),
      'utf8'
    );
    assert.ok(
      voiceRoomSrc.includes('grid grid-cols-4'),
      'Voice room seat layout must use a 4-column grid'
    );
    assert.ok(
      !voiceRoomSrc.includes('Bestie (Preview)') && !voiceRoomSrc.includes('Bro (Preview)'),
      'No sample Bestie/Bro preview links may remain in VoiceRoomSystem.tsx'
    );
    assert.ok(
      voiceRoomSrc.includes('VoiceDiagnosticsModal') && voiceRoomSrc.includes('RoomSettingsDrawer'),
      'VoiceRoomSystem must mount VoiceDiagnosticsModal and RoomSettingsDrawer'
    );
    assert.ok(
      !voiceRoomSrc.includes('<span>Voice is not configured</span>'),
      'Big duplicate "Voice is not configured" banner must be removed'
    );

    const settingsDrawerSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/RoomSettingsDrawer.tsx'),
      'utf8'
    );
    for (const requiredOption of [
      'Room Name',
      'Announcement',
      'Tags',
      'Theme / Wallpaper',
      'Room Type',
      'Extra Seats',
      'PIN Lock',
      'Text Chat',
      'Image Sharing',
      'Gift Animations',
      'Mic Order',
      'Members',
      'Contribution',
      'Invite Friends',
      'Report Room',
      'Leave Room',
    ]) {
      assert.ok(
        settingsDrawerSrc.includes(requiredOption),
        `RoomSettingsDrawer must include "${requiredOption}"`
      );
    }
    console.log('PASS 9: No ribbon bow, glass icon fallback, 4-col grid, single chip, all Room Settings present');

    // 10. Asset audit verification (CP hearts vs Tag images)
    const cpDir = path.join(process.cwd(), 'public/assets/cp');
    const foundCp = [];
    for (let lv = 1; lv <= 10; lv++) {
      if (fs.existsSync(path.join(cpDir, `heart_${lv}.webp`))) {
        foundCp.push(`heart_${lv}`);
      }
    }
    assert.equal(foundCp.length, 10, 'All 10 CP heart images must be present');
    console.log(`PASS 10: Found CP hearts (${foundCp.join(', ')}); tag 3D assets cleanly use glass fallback when missing`);

    console.log('\nALL VOICE ROOM QA CHECKS PASSED!');
  } finally {
    // Clean up temporary QA records so store remains spotless
    if (createdRoomId) delete store.rooms[createdRoomId];
    delete store.marriages[marriageId];
    delete store.users[uidOwner];
    delete store.users[uidPartner];
    delete store.users[uidA];
    delete store.users[uidB];
    persistStore();
  }
}

run().catch((err) => {
  console.error('QA FAILED:', err);
  process.exit(1);
});
