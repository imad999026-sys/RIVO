import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getStore, persistStore } from '../server/store';
import {
  createNormalVoiceRoom,
  joinNormalVoiceRoom,
  performRoomSeatAction,
  updateRoomSettings,
} from '../server/voiceRooms';
import {
  getVoiceProviderStatus,
  issueVoiceRoomToken,
  resolveVoiceProvider,
} from '../server/voiceToken';
import { VOICE_CONFIG } from '../src/config/voiceConfig';

async function run() {
  const prevEnv = {
    VOICE_PROVIDER: process.env.VOICE_PROVIDER,
    VOICE_ENGINE_DISABLED: process.env.VOICE_ENGINE_DISABLED,
    AGORA_APP_ID: process.env.AGORA_APP_ID,
    AGORA_APP_CERTIFICATE: process.env.AGORA_APP_CERTIFICATE,
  };

  const store = getStore();
  const ts = Date.now();
  const uidOwner = `qa_agora_owner_${ts}`;
  const uidSpeaker2 = `qa_agora_spk2_${ts}`;
  const uidListener = `qa_agora_lst_${ts}`;
  let createdRoomId: string | null = null;

  try {
    // 1. Config defaults: Agora provider, 1-hour expiry (3600s), renewed 5 minutes (300s) before end
    assert.equal(VOICE_CONFIG.voiceProvider, 'agora', 'Default voice provider must be agora');
    assert.equal(VOICE_CONFIG.tokenTtlSec, 3600, 'Token expiry must be 1 hour (3600s)');
    assert.equal(
      VOICE_CONFIG.tokenRenewBeforeSec,
      300,
      'Token renewal must be 5 minutes (300s) before expiry'
    );

    // 2. Unconfigured server env -> returns "not configured", never fake voice
    delete process.env.VOICE_PROVIDER;
    delete process.env.VOICE_ENGINE_DISABLED;
    delete process.env.AGORA_APP_ID;
    delete process.env.AGORA_APP_CERTIFICATE;

    assert.equal(resolveVoiceProvider(), 'agora');
    const unconfStatus = getVoiceProviderStatus();
    assert.equal(unconfStatus.provider, 'agora');
    assert.equal(unconfStatus.configured, false);
    assert.ok(unconfStatus.error?.startsWith('Voice is not configured'));
    assert.deepEqual(unconfStatus.missingEnv, ['AGORA_APP_ID', 'AGORA_APP_CERTIFICATE']);
    assert.deepEqual(unconfStatus.requiredEnv, ['AGORA_APP_ID', 'AGORA_APP_CERTIFICATE']);

    const unconfToken = await issueVoiceRoomToken({
      roomId: 'room_test_unconf',
      uid: uidOwner,
      displayName: 'Owner',
      role: 'publisher',
    });
    assert.equal(unconfToken.configured, false);
    assert.equal(unconfToken.token, undefined, 'Must never issue a fake token when unconfigured');
    assert.ok(unconfToken.error?.startsWith('Voice is not configured'));

    // 3. Seed 3 QA users (simulating 3 phones on different networks: 2 speakers + 1 listener)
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
      createdAt: new Date().toISOString(),
    });
    store.users[uidOwner] = makeUser(uidOwner, 'AgoraOwner') as any;
    store.users[uidSpeaker2] = makeUser(uidSpeaker2, 'AgoraSpeaker2') as any;
    store.users[uidListener] = makeUser(uidListener, 'AgoraListener') as any;

    const room = createNormalVoiceRoom({
      owner: store.users[uidOwner],
      title: 'Agora Voice QA Room',
      topic: 'Testing real Agora voice',
      category: 'Lounge',
      isPrivate: false,
    });
    createdRoomId = room.id;

    // Speaker 2 & Listener join room
    joinNormalVoiceRoom(room.id, store.users[uidSpeaker2]);
    joinNormalVoiceRoom(room.id, store.users[uidListener]);

    // Speaker 2 takes Seat 2 (index 1); Listener stays unseated
    performRoomSeatAction({
      roomId: room.id,
      actorUid: uidSpeaker2,
      action: 'TAKE',
      seatIndex: 1,
    });

    // Configure synthetic 32-char hex Agora test keys strictly via process.env
    process.env.AGORA_APP_ID = '0123456789abcdef0123456789abcdef';
    process.env.AGORA_APP_CERTIFICATE = 'fedcba9876543210fedcba9876543210';

    assert.equal(getVoiceProviderStatus().configured, true);

    const checkRoleForUid = (uid: string): 'publisher' | 'subscriber' => {
      const r = store.rooms[room.id];
      const part = r.participants.find((p) => p.uid === uid);
      assert.ok(part, `${uid} must be a participant`);
      const seat = r.seats.find((s) => s.occupantUid === uid && !s.isOwnerAbsent);
      return Boolean(seat && !part.isMutedByAdmin && !r.micsUnavailable)
        ? 'publisher'
        : 'subscriber';
    };

    // 4. Verify 2 seated speakers receive PUBLISHER tokens & listener receives SUBSCRIBER token
    const ownerRole = checkRoleForUid(uidOwner);
    const spk2Role = checkRoleForUid(uidSpeaker2);
    const listenerRole = checkRoleForUid(uidListener);

    assert.equal(ownerRole, 'publisher', 'Seated owner must get PUBLISHER role');
    assert.equal(spk2Role, 'publisher', 'Seated Speaker 2 must get PUBLISHER role');
    assert.equal(listenerRole, 'subscriber', 'Unseated listener must get SUBSCRIBER role');

    const ownerTok = await issueVoiceRoomToken({
      roomId: room.id,
      uid: uidOwner,
      displayName: 'AgoraOwner',
      role: ownerRole,
    });
    const spk2Tok = await issueVoiceRoomToken({
      roomId: room.id,
      uid: uidSpeaker2,
      displayName: 'AgoraSpeaker2',
      role: spk2Role,
    });
    const listenerTok = await issueVoiceRoomToken({
      roomId: room.id,
      uid: uidListener,
      displayName: 'AgoraListener',
      role: listenerRole,
    });

    for (const tok of [ownerTok, spk2Tok, listenerTok]) {
      assert.equal(tok.configured, true);
      assert.equal(tok.provider, 'agora');
      assert.equal(tok.channelId, room.id, 'Channel name must equal roomId');
      assert.equal(tok.ttlSec, 3600, 'Token TTL must be 1 hour (3600s)');
      assert.equal(tok.renewBeforeSec, 300, 'Token renewBeforeSec must be 300s (5 min)');
      assert.ok(tok.token && tok.token.startsWith('007'), 'Must generate valid Agora AccessToken2 (007...)');
      assert.equal(tok.appId, process.env.AGORA_APP_ID);
    }
    assert.equal(ownerTok.agoraRole, 'PUBLISHER');
    assert.equal(spk2Tok.agoraRole, 'PUBLISHER');
    assert.equal(listenerTok.agoraRole, 'SUBSCRIBER');

    // 5. Listener takes a seat -> upgrades to PUBLISHER
    performRoomSeatAction({
      roomId: room.id,
      actorUid: uidListener,
      action: 'TAKE',
      seatIndex: 2,
    });
    assert.equal(checkRoleForUid(uidListener), 'publisher', 'Listener taking a seat must become PUBLISHER');
    const upgradedTok = await issueVoiceRoomToken({
      roomId: room.id,
      uid: uidListener,
      displayName: 'AgoraListener',
      role: checkRoleForUid(uidListener),
    });
    assert.equal(upgradedTok.agoraRole, 'PUBLISHER');
    assert.notEqual(upgradedTok.token, listenerTok.token, 'Upgraded publisher token must differ from subscriber token');

    // 6. Leaving the seat -> downgrades back to SUBSCRIBER
    performRoomSeatAction({
      roomId: room.id,
      actorUid: uidListener,
      action: 'LEAVE_SEAT',
    });
    assert.equal(checkRoleForUid(uidListener), 'subscriber', 'Leaving seat must downgrade back to SUBSCRIBER');

    // 7. Switching Normal (VOICE) <-> Video keeps exact same roomId channel & seated speakers
    const modeRes = updateRoomSettings({
      roomId: room.id,
      actorUid: uidOwner,
      roomMode: 'VIDEO',
    });
    assert.equal(modeRes.room.id, room.id, 'Switching to Video mode must keep exact same roomId/channelId');
    assert.equal(modeRes.room.roomMode, 'VIDEO');
    assert.equal(checkRoleForUid(uidOwner), 'publisher', 'Owner stays PUBLISHER in Video mode');
    assert.equal(checkRoleForUid(uidSpeaker2), 'publisher', 'Speaker 2 stays PUBLISHER in Video mode');

    // 8. Static verification of client Agora SDK implementation & security
    const adapterSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/voiceProviderAdapter.ts'),
      'utf8'
    );
    const contextSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/context/VoiceSessionContext.tsx'),
      'utf8'
    );
    const diagSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/VoiceDiagnosticsModal.tsx'),
      'utf8'
    );
    const roomUiSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/VoiceRoomSystem.tsx'),
      'utf8'
    );

    // Lazy-loaded agora-rtc-sdk-ng (only `import type` at top + dynamic `import('agora-rtc-sdk-ng')`)
    assert.ok(
      adapterSrc.includes("await import('agora-rtc-sdk-ng')"),
      'agora-rtc-sdk-ng must be lazy-loaded via dynamic import'
    );
    assert.ok(
      !/^import\s+(?!type\b).*['"]agora-rtc-sdk-ng['"]/m.test(adapterSrc),
      'agora-rtc-sdk-ng must not be eagerly imported at top level'
    );

    // Agora publisher upgrade must renewToken BEFORE setClientRole('host')
    const renewIdx = adapterSrc.indexOf('renewToken(publisherToken.token)');
    const roleIdx = adapterSrc.indexOf("setClientRole('host')");
    assert.ok(renewIdx > 0 && roleIdx > 0 && renewIdx < roleIdx, 'renewToken must run before setClientRole("host")');

    // Android loudspeaker routing + first-tap unlock + auto-reconnect + speaking volume indicator
    assert.ok(adapterSrc.includes('preferAgoraLoudspeaker'), 'Android loudspeaker helper must exist');
    assert.ok(adapterSrc.includes('setPlaybackDevice'), 'Agora loudspeaker routing must call setPlaybackDevice');
    assert.ok(adapterSrc.includes('enableAudioVolumeIndicator'), 'Speaking rings must use Agora volume-indicator');
    assert.ok(adapterSrc.includes('scheduleAutoReconnect'), 'Auto-reconnect must be implemented');
    assert.ok(adapterSrc.includes('token-privilege-will-expire'), 'Token will-expire handler must exist');
    assert.ok(adapterSrc.includes('token-privilege-did-expire'), 'Token did-expire handler must exist');
    assert.ok(contextSrc.includes("window.addEventListener('touchstart'"), 'First-tap touchstart audio unlock must exist');
    assert.ok(
      roomUiSrc.includes('startLiveMicrophone(undefined, res.room)'),
      'Seat TAKE must pass updated room directly to startLiveMicrophone'
    );

    // Voice Diagnostics checks
    for (const label of [
      'Connection State',
      'Mic Permission',
      'Publishing',
      'Remote Users',
      'Last Error',
      'Test speaker',
    ]) {
      assert.ok(diagSrc.includes(label), `VoiceDiagnosticsModal must display "${label}"`);
    }

    // Security check: zero VITE_AGORA secrets in client code
    assert.ok(!adapterSrc.includes('AGORA_APP_CERTIFICATE'), 'Client code must never reference AGORA_APP_CERTIFICATE');
    assert.ok(!contextSrc.includes('AGORA_APP_CERTIFICATE'), 'Client code must never reference AGORA_APP_CERTIFICATE');

    console.log('✅ ALL AGORA REAL VOICE QA CHECKS PASSED!');
  } finally {
    // Restore env vars cleanly
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    // Remove temporary QA data
    if (createdRoomId) delete store.rooms[createdRoomId];
    delete store.users[uidOwner];
    delete store.users[uidSpeaker2];
    delete store.users[uidListener];
    persistStore();
  }
}

run().catch((err) => {
  console.error('❌ AGORA VOICE QA FAILED:', err);
  process.exit(1);
});
