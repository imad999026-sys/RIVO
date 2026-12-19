import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resolveLuckyFishingCanvasTap, type FishingTargetFish } from '../src/components/games/ArcadeGameArenas';
import { createStandard16PoolBalls } from '../server/gameRoomsService';
import { getVoiceProviderStatus, issueVoiceRoomToken } from '../server/voiceToken';

async function run() {
  // 1. Stage 5 Android viewport, safe-area & composer checks
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  assert.match(indexHtml, /interactive-widget=resizes-content/, 'index.html must include interactive-widget=resizes-content');

  const chatsSrc = fs.readFileSync(path.resolve('src/components/ChatsScreen.tsx'), 'utf8');
  assert.match(chatsSrc, /min-w-0/, 'ChatsScreen composer must constrain input width on 360px phones');

  const adminSrc = fs.readFileSync(path.resolve('src/components/AdminDashboard.tsx'), 'utf8');
  assert.match(adminSrc, /env\(safe-area-inset-top\)/, 'AdminDashboard must respect Android top safe area');
  assert.match(adminSrc, /env\(safe-area-inset-bottom\)/, 'AdminDashboard must respect Android bottom safe area');
  console.log('[PASS] Stage 5 Android layout & safe-area checks');

  // 2. Stage 6A Space Traitor 360° pointer hardening & non-overlapping HUD checks
  const stView = fs.readFileSync(path.resolve('src/components/games/SpaceTraitor3DView.tsx'), 'utf8');
  assert.match(stView, /onLostPointerCapture=\{handleCamPointerUp\}/, 'Space Traitor drag surface must clear stale pointers on lost capture');
  assert.match(stView, /max-w-\[calc\(100%-7\.75rem\)\]/, 'Space Traitor action HUD must not overlap the left joystick on 360px portrait Android');
  const stEngine = fs.readFileSync(path.resolve('src/game3d/space/spaceTraitorEngine.ts'), 'utf8');
  assert.match(stEngine, /while \(cur\)/, 'Space Traitor wall raycast must walk full parent visibility chain');
  console.log('[PASS] Stage 6A Space Traitor 360° camera & Android HUD checks');

  // 3. Stage 6C 8 Ball Pool 16-ball rack & client/server physics parity
  const rack = createStandard16PoolBalls();
  assert.equal(rack.length, 16, '8 Ball Pool rack must have exactly 16 balls (cue + 1..15)');
  const uniqueNums = new Set(rack.map((b) => b.num));
  assert.equal(uniqueNums.size, 16, 'All 16 Pool ball numbers must be unique');
  for (let n = 0; n <= 15; n++) {
    assert.ok(uniqueNums.has(n), `Missing pool ball #${n}`);
  }
  const poolSrc = fs.readFileSync(path.resolve('src/components/games/portrait/PortraitPoolBoard.tsx'), 'utf8');
  assert.match(poolSrc, /FIXED_STEP_MS = 1000 \/ 60/, 'PortraitPoolBoard must use fixed 60Hz timestep');
  assert.match(poolSrc, /appliedOnContact/, 'PortraitPoolBoard must apply spinY on first cue-ball contact matching server');
  assert.match(poolSrc, /physicsFrames >= 155/, 'PortraitPoolBoard frame limit must match server simulation (155)');
  console.log('[PASS] Stage 6C 8 Ball Pool 16-ball & physics parity checks');

  // 4. Stage 6D Lucky Fishing rendered bobY hit test & empty-water rejection
  const fish: FishingTargetFish = {
    id: 'test-f1',
    x: 150,
    y: 80,
    renderY: 100, // displaced vertically by bob animation
    vx: 0.8,
    hitRadius: 15,
    depth: 'REEF',
    color: '#FB923C',
    accent: '#FFF7ED',
    name: 'Clownfish',
  };
  assert.equal(resolveLuckyFishingCanvasTap(150, 80, [fish]), null, 'Tap at un-bobbed y outside renderY hitbox must miss');
  assert.equal(resolveLuckyFishingCanvasTap(150, 100, [fish])?.id, 'test-f1', 'Tap at rendered bobY must hit');
  assert.equal(resolveLuckyFishingCanvasTap(20, 20, [fish]), null, 'Empty-water tap must never trigger a catch');
  const fishingSrc = fs.readFileSync(path.resolve('src/components/games/ArcadeGameArenas.tsx'), 'utf8');
  assert.match(fishingSrc, /f\.x \+= f\.vx \* dtScale/, 'Lucky Fishing swim speed must be delta-time scaled');
  console.log('[PASS] Stage 6D Lucky Fishing bobY hit test & delta-time checks');

  // 5. Stage 6F Portrait Carrom fixed timestep
  const carromSrc = fs.readFileSync(path.resolve('src/components/games/portrait/PortraitCarromBoard.tsx'), 'utf8');
  assert.match(carromSrc, /FIXED_STEP_MS = 1000 \/ 60/, 'PortraitCarromBoard must use fixed 60Hz timestep');
  console.log('[PASS] Stage 6F Portrait Carrom fixed-timestep check');

  // 6. Stage 7 Agora env secrecy & token generation contract
  const prevAppId = process.env.AGORA_APP_ID;
  const prevCert = process.env.AGORA_APP_CERTIFICATE;
  delete process.env.AGORA_APP_ID;
  delete process.env.AGORA_APP_CERTIFICATE;
  const unconf = getVoiceProviderStatus();
  assert.equal(unconf.configured, false, 'Voice must report unconfigured when Agora env vars are missing');
  assert.deepEqual(unconf.missingEnv.sort(), ['AGORA_APP_CERTIFICATE', 'AGORA_APP_ID']);

  process.env.AGORA_APP_ID = '0123456789abcdef0123456789abcdef';
  process.env.AGORA_APP_CERTIFICATE = 'fedcba9876543210fedcba9876543210';
  const issued = await issueVoiceRoomToken({
    roomId: 'game_room_qa_1',
    uid: 'user_qa_1',
    displayName: 'QA User',
    role: 'publisher',
  });
  assert.equal(issued.configured, true);
  assert.equal(issued.provider, 'agora');
  assert.ok(issued.token && issued.token.length > 20, 'Agora RTC token must be generated');
  assert.ok(!JSON.stringify(issued).includes(process.env.AGORA_APP_CERTIFICATE), 'Certificate must NEVER appear in token response');
  if (prevAppId !== undefined) process.env.AGORA_APP_ID = prevAppId; else delete process.env.AGORA_APP_ID;
  if (prevCert !== undefined) process.env.AGORA_APP_CERTIFICATE = prevCert; else delete process.env.AGORA_APP_CERTIFICATE;
  console.log('[PASS] Stage 7 Agora env handling & certificate secrecy checks');

  console.log('ALL STAGE 5-8 TARGETED CHECKS PASSED (6/6)');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
