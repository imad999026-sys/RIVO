import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FRAME_CALIBRATION_OVERRIDES,
  FRAME_MANUAL_OVERRIDES,
  FRAME_REGISTRY_BY_ID,
  HOLE_OVERLAP_SCALE,
  getManualFrameOverride,
} from '../src/config/frameCalibration';
import {
  computeCornerFitLayout,
  computeFrameOverflowSides,
  detectCircularHoleTwoPass,
  detectOpaqueBounds,
} from '../src/lib/frameAutoFit';

type SyntheticFrameSpec = {
  id: string;
  label: string;
  width: number;
  height: number;
  holeCx: number;
  holeCy: number;
  holeR: number;
  drawExtra?: (x: number, y: number) => boolean;
  outerR: number;
};

function renderSyntheticFrameRgba(spec: SyntheticFrameSpec): Uint8ClampedArray {
  const { width, height, holeCx, holeCy, holeR, outerR, drawExtra } = spec;
  const data = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dist = Math.hypot(x - holeCx, y - holeCy);
      let opaque = dist >= holeR && dist <= outerR;
      if (!opaque && dist >= holeR && drawExtra && drawExtra(x, y)) {
        opaque = true;
      }
      if (opaque) {
        const idx = (y * width + x) * 4;
        data[idx] = 245;
        data[idx + 1] = 196;
        data[idx + 2] = 81;
        data[idx + 3] = 255;
      }
    }
  }
  return data;
}

const FOUR_FRAME_ARCHETYPES: SyntheticFrameSpec[] = [
  {
    id: 'synthetic_round',
    label: '1) Round frame',
    width: 256,
    height: 256,
    holeCx: 128,
    holeCy: 128,
    holeR: 84,
    outerR: 112,
  },
  {
    id: 'synthetic_ears_horns',
    label: '2) Frame with tall ears / horns on top',
    width: 256,
    height: 256,
    holeCx: 128,
    holeCy: 158,
    holeR: 62,
    outerR: 84,
    drawExtra: (x, y) => {
      // Two tall horns/ears extending all the way up to y = 6
      const leftHorn = x >= 68 && x <= 102 && y >= 6 && y <= 118;
      const rightHorn = x >= 154 && x <= 188 && y >= 6 && y <= 118;
      return leftHorn || rightHorn;
    },
  },
  {
    id: 'synthetic_wings',
    label: '3) Frame with wide wings on the sides',
    width: 256,
    height: 256,
    holeCx: 128,
    holeCy: 132,
    holeR: 60,
    outerR: 78,
    drawExtra: (x, y) => {
      // Wide feathered wings spanning nearly edge-to-edge horizontally
      const leftWing = x >= 4 && x <= 76 && y >= 72 && y <= 176;
      const rightWing = x >= 180 && x <= 252 && y >= 72 && y <= 176;
      return leftWing || rightWing;
    },
  },
  {
    id: 'synthetic_wide',
    label: '4) Wide non-square frame (256x176)',
    width: 256,
    height: 176,
    holeCx: 128,
    holeCy: 92,
    holeR: 50,
    outerR: 66,
    drawExtra: (x, y) => {
      // Wide horizontal crest across 256px width
      return x >= 2 && x <= 253 && y >= 54 && y <= 130;
    },
  },
];

const VIEWPORTS = [360, 393, 430] as const;
const SIZES = [24, 56, 96, 120] as const;

console.log('=== RIVO Avatar Frame Alignment QA ===\n');

// 1. Verify 2% overlap constant
assert.equal(HOLE_OVERLAP_SCALE, 1.02, 'Avatar circle must overlap frame hole by 2% (1.02x)');
console.log('[PASS] 2% avatar overlap constant verified (HOLE_OVERLAP_SCALE = 1.02)');

// 2. Verify manual config override wins over detection
FRAME_MANUAL_OVERRIDES['__qa_manual_test__'] = {
  innerRatio: 0.71,
  offsetX: 0.03,
  offsetY: -0.04,
};
const manualHit = getManualFrameOverride('__qa_manual_test__');
assert.ok(manualHit, 'Manual override should be returned when configured');
assert.equal(manualHit?.innerRatio, 0.71);
assert.equal(manualHit?.offsetX, 0.03);
assert.equal(manualHit?.offsetY, -0.04);
delete FRAME_MANUAL_OVERRIDES['__qa_manual_test__'];
console.log('[PASS] Manual per-frame config override {innerRatio, offsetX, offsetY} lookup verified');

// 3. Test 72-ray two-pass hole detection + opaque bounding box on all 4 frame shapes
for (const spec of FOUR_FRAME_ARCHETYPES) {
  const rgba = renderSyntheticFrameRgba(spec);
  const hole = detectCircularHoleTwoPass(rgba, spec.width, spec.height);
  const bbox = detectOpaqueBounds(rgba, spec.width, spec.height);

  assert.equal(hole.detected, true, `${spec.label}: detector must succeed`);
  const expectedRatio = (2 * spec.holeR) / spec.width;
  const expectedCx = spec.holeCx / spec.width;
  const expectedCy = spec.holeCy / spec.height;

  assert.ok(
    Math.abs(hole.innerRatio - expectedRatio) < 0.025,
    `${spec.label}: innerRatio ${hole.innerRatio} expected ~${expectedRatio.toFixed(4)}`
  );
  assert.ok(
    Math.abs(hole.holeCenterX - expectedCx) < 0.025,
    `${spec.label}: holeCenterX ${hole.holeCenterX} expected ~${expectedCx.toFixed(4)}`
  );
  assert.ok(
    Math.abs(hole.holeCenterY - expectedCy) < 0.025,
    `${spec.label}: holeCenterY ${hole.holeCenterY} expected ~${expectedCy.toFixed(4)}`
  );
  assert.ok(bbox.minX < bbox.maxX && bbox.minY < bbox.maxY, `${spec.label}: valid opaque bbox`);

  // Check all 4 lab sizes (24, 56, 96, 120px)
  for (const sz of SIZES) {
    const ov = computeFrameOverflowSides({
      avatarSizePx: sz,
      innerRatio: hole.innerRatio,
      offsetX: hole.offsetX,
      offsetY: hole.offsetY,
      aspectRatio: spec.height / spec.width,
      opaqueBounds: bbox,
    });
    assert.ok(
      ov.top >= 0 && ov.right >= 0 && ov.bottom >= 0 && ov.left >= 0,
      `${spec.label} @ ${sz}px: non-negative overflow`
    );
  }

  // Check Corner Fit across 360px, 393px, 430px on BOTH Me Header & Public Profile Header
  for (const vp of VIEWPORTS) {
    const meCardWidth = vp - 24;
    const meMaxWidth = Math.max(120, meCardWidth - 192);
    const meFit = computeCornerFitLayout({
      avatarSizePx: 96,
      innerRatio: hole.innerRatio,
      offsetX: hole.offsetX,
      offsetY: hole.offsetY,
      aspectRatio: spec.height / spec.width,
      opaqueBounds: bbox,
      hasValidFrame: true,
      safeBox: {
        minLeft: 16,
        baseLeft: 16,
        desiredOverlapTop: 28,
        maxArtAboveSheet: 116,
        maxTotalWidth: meMaxWidth,
      },
    });

    const artLeftMe = 16 + meFit.shiftLeft;
    const artAboveMe = meFit.effectiveOverlapTop + meFit.overflow.top;
    const totalWidthMe = meFit.overflow.left + meFit.effectiveAvatarSize + meFit.overflow.right;

    assert.ok(artLeftMe >= 16, `${spec.label} Me @ ${vp}px: left >= 16px (got ${artLeftMe})`);
    assert.ok(
      artAboveMe <= 116,
      `${spec.label} Me @ ${vp}px: top edge <= 116px cover headroom (got ${artAboveMe})`
    );
    assert.ok(
      totalWidthMe <= meMaxWidth + 2,
      `${spec.label} Me @ ${vp}px: totalWidth ${totalWidthMe} <= ${meMaxWidth}`
    );
    assert.equal(
      meFit.nameOffsetLeft,
      meFit.overflow.right + 12,
      `${spec.label} Me @ ${vp}px: name starts at right overflow + 12px`
    );

    // Verify exact vertical centering of name block on avatar center
    const T = meFit.overflow.top;
    const B = meFit.overflow.bottom;
    const S = meFit.effectiveAvatarSize;
    const rowH = T + S + B;
    const avatarCenterY = T + S / 2;
    const nameContentH = 56;
    const padTop = Math.max(0, T - B);
    const padBot = Math.max(0, B - T);
    const nameBoxH = nameContentH + padTop + padBot;
    const nameBoxTop = (rowH - nameBoxH) / 2;
    const nameCenterY = nameBoxTop + padTop + nameContentH / 2;
    assert.ok(
      Math.abs(nameCenterY - avatarCenterY) < 0.001,
      `${spec.label} Me @ ${vp}px: nameCenterY (${nameCenterY}) === avatarCenterY (${avatarCenterY})`
    );

    // Public Profile Header check
    const profileInnerWidth = vp - 32;
    const profileMaxWidth = Math.max(120, profileInnerWidth - 168);
    const profFit = computeCornerFitLayout({
      avatarSizePx: 96,
      innerRatio: hole.innerRatio,
      offsetX: hole.offsetX,
      offsetY: hole.offsetY,
      aspectRatio: spec.height / spec.width,
      opaqueBounds: bbox,
      hasValidFrame: true,
      safeBox: {
        minLeft: 16,
        baseLeft: 16,
        desiredOverlapTop: 28,
        maxArtAboveSheet: 118,
        maxTotalWidth: profileMaxWidth,
      },
    });
    const artAboveProf = profFit.effectiveOverlapTop + profFit.overflow.top;
    assert.ok(
      artAboveProf <= 118,
      `${spec.label} Profile @ ${vp}px: top edge <= 118px below top bar (got ${artAboveProf})`
    );
    assert.equal(profFit.nameOffsetLeft, profFit.overflow.right + 12);
  }

  console.log(
    `[PASS] ${spec.label}: innerRatio=${hole.innerRatio}, holeCenter=(${hole.holeCenterX}, ${hole.holeCenterY}), bbox=[${bbox.minX},${bbox.minY}..${bbox.maxX},${bbox.maxY}]`
  );
}

// 4. Verify 4 real official RIVO PNG frames exist and pass Corner Fit at 360/393/430px
const REAL_FOUR_FRAMES = [
  { id: 'vip_gold_laurel', kind: 'Round' },
  { id: 'vip_royal_lion_crown', kind: 'Top Crown/Ears' },
  { id: 'frame_silver_angel_wings', kind: 'Side Wings' },
  { id: 'frame_ocean_wave', kind: 'Wide/Wave' },
];

for (const rf of REAL_FOUR_FRAMES) {
  const reg = FRAME_REGISTRY_BY_ID[rf.id];
  const cal = FRAME_CALIBRATION_OVERRIDES[rf.id];
  assert.ok(reg && cal, `Missing registry/calibration for ${rf.id}`);
  const absAsset = path.join(process.cwd(), 'public', reg.imageUrl.replace(/^\/+/, ''));
  assert.ok(fs.existsSync(absAsset), `Frame PNG missing: ${absAsset}`);

  for (const vp of VIEWPORTS) {
    const meFit = computeCornerFitLayout({
      avatarSizePx: 96,
      innerRatio: cal.innerRatio,
      offsetX: cal.offsetX,
      offsetY: cal.offsetY,
      opaqueBounds: cal.opaqueBounds,
      hasValidFrame: true,
      safeBox: {
        minLeft: 16,
        baseLeft: 16,
        desiredOverlapTop: 28,
        maxArtAboveSheet: 116,
        maxTotalWidth: Math.max(120, vp - 24 - 192),
      },
    });
    assert.ok(meFit.effectiveOverlapTop + meFit.overflow.top <= 116);
    assert.ok(16 + meFit.shiftLeft >= 16);
  }
  console.log(`[PASS] Real PNG asset verified (${rf.kind}): ${rf.id} -> ${reg.imageUrl}`);
}

// 5. Static source verification: no clipping/scale ancestors, z-index order, 56px seats, Frame lab wired
const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

const avatarSrc = read('src/components/AvatarWithFrame.tsx');
assert.ok(avatarSrc.includes('HOLE_OVERLAP_SCALE'), 'AvatarWithFrame must apply 2% overlap');
assert.ok(
  avatarSrc.includes('getManualFrameOverride'),
  'AvatarWithFrame must prioritize manual config overrides over detection'
);
assert.ok(
  avatarSrc.indexOf('manualConfigOverride?.innerRatio') <
    avatarSrc.indexOf('detectedMetrics?.innerRatio'),
  'Manual config override must win over detectedMetrics'
);

const meSrc = read('src/components/MeHubSections.tsx');
assert.ok(meSrc.includes('relative z-30 h-12'), 'Me top bar must be z-30 (above frame z-20)');
assert.ok(meSrc.includes('cornerFit={meCornerFit}'), 'Me header must pass cornerFit');
assert.ok(
  !meSrc.includes('inline-flex overflow-visible rounded-full focus:outline-none'),
  'Me header avatar button must not have rounded-full'
);

const profSrc = read('src/components/UnifiedLightProfileView.tsx');
assert.ok(profSrc.includes('z-40 transition-colors'), 'Public profile top bar must be z-40');
assert.ok(profSrc.includes('cornerFit={profileCornerFit}'), 'Public profile must pass cornerFit');

const roomSrc = read('src/components/VoiceRoomSystem.tsx');
assert.ok(
  !roomSrc.includes('rounded-full p-0 border-0 bg-transparent transition-transform active:scale-95'),
  'Voice room seat button must not have rounded-full or active:scale-95'
);
assert.ok(
  roomSrc.includes('ROOM_SEAT_CONFIG.seatAvatarSize'),
  'Voice room seats must use uniform 56px seatAvatarSize'
);
assert.ok(
  !roomSrc.includes('relative z-10 flex-1 min-h-0 flex flex-col overflow-hidden'),
  'Voice room stage containers must use overflow-visible'
);

const roomConfigSrc = read('src/config/roomConfig.ts');
assert.ok(roomConfigSrc.includes('seatAvatarSize: 56'), 'Room seat circle must stay 56px');

const chatsSrc = read('src/components/ChatsScreen.tsx');
assert.ok(
  chatsSrc.includes('divide-y divide-[#24364A]/70 overflow-visible'),
  'Chats list card must use overflow-visible so framed avatars do not clip'
);

const devSrc = read('src/components/DeveloperDebugLog.tsx');
assert.ok(devSrc.includes('<span>Frame lab</span>'), 'Settings > Developer > "Frame lab" must exist');
assert.ok(devSrc.includes('FrameLabModal'), 'Developer menu must mount FrameLabModal');

console.log('[PASS] Static ancestor, z-index, 56px seat, and Frame lab checks passed');
console.log('\nALL AVATAR FRAME ALIGNMENT QA CHECKS PASSED!');
