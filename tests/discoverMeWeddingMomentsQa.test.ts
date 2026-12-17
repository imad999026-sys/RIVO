import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  deleteMomentMediaFile,
  extractMomentAssetIdFromUrl,
  resolveMomentMediaFile,
  saveMomentImageFile,
  validateAndSaveMomentVideoBuffer,
} from '../server/imageModeration.ts';
import {
  sendWeddingBlessing,
  triggerWeddingCeremony,
} from '../server/marriageService.ts';
import { getStore, persistStore } from '../server/store.ts';

async function run() {
  console.log('=== QA 1: Static UI & Cleanup Assertions ===');
  const discoverSocial = fs.readFileSync(
    path.resolve('src/components/DiscoverSocial.tsx'),
    'utf8'
  );
  const discoverNotice = fs.readFileSync(
    path.resolve('src/components/DiscoverActivityAndNotice.tsx'),
    'utf8'
  );
  const meHub = fs.readFileSync(
    path.resolve('src/components/MeHubSections.tsx'),
    'utf8'
  );
  const profileSettings = fs.readFileSync(
    path.resolve('src/components/ProfileAndSettings.tsx'),
    'utf8'
  );
  const marriageHall = fs.readFileSync(
    path.resolve('src/components/MarriageHallScreen.tsx'),
    'utf8'
  );
  const weddingRoom = fs.readFileSync(
    path.resolve('src/components/WeddingRoomScreen.tsx'),
    'utf8'
  );
  const momentsSystem = fs.readFileSync(
    path.resolve('src/components/MomentsSystem.tsx'),
    'utf8'
  );
  const serverSource = fs.readFileSync(path.resolve('server.ts'), 'utf8');

  // 1) Discover tabs: Notice | Moments | Family | Wedding Hall; NO Activity tab or code
  assert.ok(discoverSocial.includes("label: 'Notice'"), 'Discover must have Notice tab');
  assert.ok(discoverSocial.includes("label: 'Moments'"), 'Discover must have Moments tab');
  assert.ok(discoverSocial.includes("label: 'Family'"), 'Discover must have Family tab');
  assert.ok(discoverSocial.includes("label: 'Wedding Hall'"), 'Discover must have Wedding Hall tab');
  assert.ok(!discoverSocial.includes('DiscoverActivityTab'), 'DiscoverActivityTab must be removed from DiscoverSocial');
  assert.ok(!discoverNotice.includes('DiscoverActivityTab'), 'DiscoverActivityTab code must be removed from DiscoverActivityAndNotice');
  assert.ok(!discoverSocial.includes('Discover Live Rooms by Tag'), 'Discover Live Rooms by Tag card must be removed');
  assert.ok(!discoverSocial.includes('Optional HTTPS image'), 'Legacy HTTPS URL input must be removed from DiscoverSocial');
  assert.ok(!profileSettings.includes('Optional HTTPS image'), 'Legacy HTTPS URL input must be removed from ProfileAndSettings');

  // 2) Me tab ACTIVITY has all 10 Activity options and ZERO duplicates in MORE
  const requiredActivityRows = [
    'title="My Moments"',
    'title="My Stats"',
    'title="Visitors"',
    'title="My Achievements / Badges"',
    'title="Invite Friends"',
    'title="Contribution"',
    'title="Help and Support"',
    'title="Photo Protection"',
    'title="Change Password"',
    'title="Clear Cache"',
  ];
  for (const row of requiredActivityRows) {
    const matches = meHub.split(row).length - 1;
    assert.equal(matches, 1, `MeHubSections must contain exactly 1 instance of ${row}, found ${matches}`);
  }
  assert.equal(meHub.split('title="Badge"').length - 1, 0, 'Duplicate Badge row must not exist');
  assert.equal(meHub.split('title="Help & Support"').length - 1, 0, 'Duplicate Help & Support row must not exist');
  assert.equal(meHub.split('title="Clear cache"').length - 1, 0, 'Duplicate Clear cache row must not exist');

  // 3) Wedding Hall features
  assert.ok(marriageHall.includes('Wedding Hall'), 'Wedding Hall header required');
  assert.ok(marriageHall.includes('My Marriage'), 'My Marriage card required in Wedding Hall');
  assert.ok(marriageHall.includes('Ring Shop'), 'Ring Shop shortcut required in Wedding Hall');
  assert.ok(marriageHall.includes('Ceremony'), 'Ceremony action required in Wedding Hall');
  assert.ok(marriageHall.includes('Wedding Rooms'), 'Wedding Rooms action required in Wedding Hall');
  assert.ok(marriageHall.includes("'Join'"), "Today's Weddings cards must have Join button");
  assert.ok(weddingRoom.includes('/bless'), 'WeddingRoomScreen must call blessing endpoint');
  assert.ok(weddingRoom.includes('/api/marriage/ceremony/start'), 'WeddingRoomScreen must support Ceremony');

  // 4) Moments features & profile photo safety check parity
  assert.ok(momentsSystem.includes('UploadProgressRing'), 'Moments must render upload progress ring');
  assert.ok(momentsSystem.includes('compressMomentPhoto'), 'Moments must compress photos client-side');
  assert.ok(momentsSystem.includes('All users'), 'Moments visibility must include All users');
  assert.ok(momentsSystem.includes('Only friends'), 'Moments visibility must include Only friends');
  assert.ok(momentsSystem.includes('Only me'), 'Moments visibility must include Only me');
  assert.ok(momentsSystem.includes('Hide moment') && momentsSystem.includes('Unhide moment'), 'Moments three-dot menu must support Hide/Unhide');
  assert.ok(serverSource.includes("moderateProfileImage(decoded, 'avatar')"), 'Server must run profile-picture safety check on Moment photos');

  console.log('✓ Static UI & cleanup checks passed');

  console.log('=== QA 2: Moment Media Storage, Security & Video Limits ===');
  const dummyPng = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  ]);
  const savedImg = saveMomentImageFile({
    buffer: dummyPng,
    base64: dummyPng.toString('base64'),
    mimeType: 'image/png',
    ext: 'png',
  });
  try {
    assert.ok(savedImg.publicUrl.startsWith('/api/media/moments/mimg_'));
    assert.equal(extractMomentAssetIdFromUrl(savedImg.publicUrl), savedImg.assetId);
    assert.ok(resolveMomentMediaFile(savedImg.assetId), 'Saved moment image must resolve');
    assert.equal(resolveMomentMediaFile('../server.ts'), null, 'Path traversal must be rejected');
    assert.equal(extractMomentAssetIdFromUrl('https://evil.com/x.png'), null, 'External URLs must be rejected');
  } finally {
    deleteMomentMediaFile(savedImg.publicUrl);
    assert.equal(resolveMomentMediaFile(savedImg.assetId), null, 'Deleted moment image must be removed');
  }

  // Valid MP4 magic bytes (ftypisom)
  const validMp4 = Buffer.from([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
    0x00, 0x00, 0x02, 0x00, 0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32,
  ]);
  const savedVid = validateAndSaveMomentVideoBuffer({
    buffer: validMp4,
    declaredMimeType: 'video/mp4',
    durationSec: 45,
  });
  try {
    assert.ok(savedVid.publicUrl.startsWith('/api/media/moments/mvid_'));
    assert.equal(savedVid.mimeType, 'video/mp4');
    assert.equal(savedVid.durationSec, 45);
  } finally {
    deleteMomentMediaFile(savedVid.publicUrl);
  }

  // Reject video > 60s
  assert.throws(
    () =>
      validateAndSaveMomentVideoBuffer({
        buffer: validMp4,
        declaredMimeType: 'video/mp4',
        durationSec: 65,
      }),
    /60 second/i,
    'Videos longer than 60s must be rejected'
  );

  // Reject bogus non-video magic bytes
  assert.throws(
    () =>
      validateAndSaveMomentVideoBuffer({
        buffer: Buffer.from('NOT_A_REAL_VIDEO_FILE_1234567890'),
        declaredMimeType: 'video/mp4',
        durationSec: 10,
      }),
    /Unsupported video format/i,
    'Invalid video magic bytes must be rejected'
  );

  console.log('✓ Moment media validation & path confinement checks passed');

  console.log('=== QA 3: Wedding Room Blessings & Ceremony Broadcast ===');
  const store = getStore();
  const ts = Date.now();
  const u1Id = `qa_wed_u1_${ts}`;
  const u2Id = `qa_wed_u2_${ts}`;
  const guestId = `qa_wed_g_${ts}`;
  const mId = `qa_mar_${ts}`;
  const wId = `qa_wed_${ts}`;
  const rId = `qa_wroom_${ts}`;

  try {
    store.users[u1Id] = {
      uid: u1Id,
      rivoId: `RV-QA1${ts % 1000}`,
      username: 'QA Bride',
      email: 'qabride@example.com',
      avatarUrl: '',
      bio: '',
      level: 15,
      xp: 1000,
      vipLevel: 0,
      vipPoints: 0,
      charmPoints: 1000,
      charmLevel: 10,
      charmTier: 'GOLD',
      followersCount: 0,
      followingCount: 0,
      giftsSentCount: 0,
      giftsReceivedCount: 0,
      totalCoinsSpent: 0,
      totalCoinsReceived: 0,
      createdAt: new Date().toISOString(),
    } as any;
    store.users[u2Id] = {
      ...store.users[u1Id],
      uid: u2Id,
      rivoId: `RV-QA2${ts % 1000}`,
      username: 'QA Groom',
      email: 'qagroom@example.com',
    } as any;
    store.users[guestId] = {
      ...store.users[u1Id],
      uid: guestId,
      rivoId: `RV-QAG${ts % 1000}`,
      username: 'QA Guest',
      email: 'qaguest@example.com',
    } as any;
    store.marriages[mId] = {
      marriageId: mId,
      partnerOneId: u1Id,
      partnerTwoId: u2Id,
      status: 'ACTIVE',
      ringId: store.ringCatalog[0]?.ringId || 'ring_celestial_crown',
      backgroundId: store.marriageConfig.defaultBackgrounds[0]?.id || 'royal_gold',
      customBackgroundUrl: null,
      lovePoints: 120,
      blessingPoints: 5,
      weddingId: wId,
      createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
      updatedAt: new Date().toISOString(),
    } as any;
    store.weddings[wId] = {
      weddingId: wId,
      marriageId: mId,
      partnerOneId: u1Id,
      partnerTwoId: u2Id,
      roomId: rId,
      roomTitle: 'QA Royal Wedding',
      weddingDate: new Date().toISOString().slice(0, 10),
      weddingTime: '20:00',
      selectedRingId: store.ringCatalog[0]?.ringId || 'ring_celestial_crown',
      backgroundId: store.marriageConfig.defaultBackgrounds[0]?.id || 'royal_gold',
      status: 'SCHEDULED',
      guestSettings: { accessMode: 'PUBLIC', invitedUids: [], allowGuestGifts: true },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as any;
    store.rooms[rId] = {
      id: rId,
      title: 'QA Royal Wedding',
      ownerId: u1Id,
      status: 'OPEN',
      messages: [],
      participants: [],
      seats: [],
    } as any;

    // Guest sends blessing -> raises canonical marriage.blessingPoints & adds room announcement
    const blessRes = sendWeddingBlessing({
      weddingId: wId,
      actorUid: guestId,
      message: 'Best wishes forever!',
    });
    assert.equal(blessRes.blessingPoints, 6, 'Blessing must increment marriage.blessingPoints');
    assert.equal(store.rooms[rId].messages.length, 1, 'Blessing must append room chat message');
    assert.ok(
      store.rooms[rId].messages[0].content.includes('Best wishes forever!'),
      'Room chat message must include blessing note'
    );

    // Non-partner cannot trigger Ceremony
    assert.throws(
      () => triggerWeddingCeremony({ actorUid: guestId, weddingId: wId }),
      /Only the married couple/i
    );

    // Partner triggers Ceremony -> produces server-wide ceremony banner and transitions wedding to LIVE
    const ceremonyRes = triggerWeddingCeremony({ actorUid: u1Id, weddingId: wId });
    assert.equal(ceremonyRes.banner.kind, 'WEDDING_CEREMONY');
    assert.equal(ceremonyRes.banner.headline, 'Royal Wedding Ceremony');
    assert.ok(ceremonyRes.banner.subline?.includes('QA Bride'));
    assert.equal(store.weddings[wId].status, 'LIVE');

    console.log('✓ Wedding Room Blessings & Ceremony checks passed');
  } finally {
    delete store.users[u1Id];
    delete store.users[u2Id];
    delete store.users[guestId];
    delete store.marriages[mId];
    delete store.weddings[wId];
    delete store.rooms[rId];
    persistStore();
  }

  console.log('\nALL DISCOVER / ME / WEDDING HALL / MOMENTS QA CHECKS PASSED!');
}

run().catch((err) => {
  console.error('QA FAILED:', err);
  process.exit(1);
});
