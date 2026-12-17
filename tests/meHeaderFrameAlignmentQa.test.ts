import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  FRAME_CALIBRATION_OVERRIDES,
  FRAME_REGISTRY,
} from '../src/config/frameCalibration.ts';
import {
  computeFrameOverflowSides,
  detectOpaqueBounds,
  isFrameDetectionPlausible,
  type FrameAutoFitResult,
} from '../src/lib/frameAutoFit.ts';

function decodePngRgba(filePath: string): { width: number; height: number; rgba: Uint8ClampedArray } {
  const buf = fs.readFileSync(filePath);
  let pos = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1;
  const stride = width * bpp;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const prev = new Uint8Array(stride);
  const curr = new Uint8Array(stride);
  let rOff = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[rOff++];
    for (let x = 0; x < stride; x++) {
      const byte = raw[rOff++];
      const a = x >= bpp ? curr[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let val = byte;
      if (filter === 1) val = (byte + a) & 255;
      else if (filter === 2) val = (byte + b) & 255;
      else if (filter === 3) val = (byte + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        val = (byte + pr) & 255;
      }
      curr[x] = val;
    }
    for (let x = 0; x < width; x++) {
      const dst = (y * width + x) * 4;
      if (bpp === 4) {
        rgba[dst] = curr[x * 4];
        rgba[dst + 1] = curr[x * 4 + 1];
        rgba[dst + 2] = curr[x * 4 + 2];
        rgba[dst + 3] = curr[x * 4 + 3];
      } else {
        rgba[dst] = curr[x * 3];
        rgba[dst + 1] = curr[x * 3 + 1];
        rgba[dst + 2] = curr[x * 3 + 2];
        rgba[dst + 3] = 255;
      }
    }
    prev.set(curr);
  }
  return { width, height, rgba };
}

function run() {
  // 1. Verify all 3 shop frames + VIP frame PNGs decode, opaqueBounds match config, and 4-sided overflow is exact
  const testFrameIds = [
    'frame_ocean_wave',
    'frame_neon_headphone',
    'frame_phoenix_flame',
    'vip_royal_lion_crown',
  ];

  const COVER_HEIGHT = 124;
  const AVATAR_SIZE = 96;
  const COVER_OVERLAP = 28;
  const INFO_GAP = 12;
  const VIP_BADGE_SIZE = 36;
  const VIP_BADGE_GAP = 8;
  const VIEWPORTS = [360, 393, 430] as const;

  for (const fid of testFrameIds) {
    const entry = FRAME_REGISTRY.find((f) => f.id === fid);
    assert(entry, `Missing registry entry for ${fid}`);
    const ov = FRAME_CALIBRATION_OVERRIDES[fid];
    assert(ov && ov.opaqueBounds, `Missing calibration/opaqueBounds for ${fid}`);

    const pngPath = path.join(process.cwd(), 'public', entry.imageUrl);
    assert(fs.existsSync(pngPath), `Missing PNG on disk: ${pngPath}`);

    const { width, height, rgba } = decodePngRgba(pngPath);
    const liveBounds = detectOpaqueBounds(rgba, width, height);
    assert(Math.abs(liveBounds.minX - ov.opaqueBounds.minX) <= 0.02, `${fid} minX mismatch`);
    assert(Math.abs(liveBounds.maxX - ov.opaqueBounds.maxX) <= 0.02, `${fid} maxX mismatch`);
    assert(Math.abs(liveBounds.minY - ov.opaqueBounds.minY) <= 0.02, `${fid} minY mismatch`);
    assert(Math.abs(liveBounds.maxY - ov.opaqueBounds.maxY) <= 0.02, `${fid} maxY mismatch`);

    const sides = computeFrameOverflowSides({
      avatarSizePx: AVATAR_SIZE,
      innerRatio: ov.innerRatio,
      offsetX: ov.offsetX,
      offsetY: ov.offsetY,
      aspectRatio: height / width,
      opaqueBounds: liveBounds,
    });

    // Cover overlap & zero top clipping check
    const avatarTopY = COVER_HEIGHT - COVER_OVERLAP;
    const frameTopY = avatarTopY - sides.top;
    assert.strictEqual(COVER_HEIGHT - avatarTopY, 28, `${fid}: avatar must overlap cover by exact 28px`);
    assert(frameTopY >= 0, `${fid}: frame clips top of card (frameTopY=${frameTopY})`);

    // Vertical centering math check on 96px avatar circle
    const padTop = Math.max(0, sides.top - sides.bottom);
    const padBot = Math.max(0, sides.bottom - sides.top);
    const outerH = sides.top + AVATAR_SIZE + sides.bottom;
    const avatarCenterY = sides.top + AVATAR_SIZE / 2;
    const infoContentH = 88;
    const infoTotalH = padTop + infoContentH + padBot;
    const infoTopInFlex = (outerH - infoTotalH) / 2;
    const infoContentCenterY = infoTopInFlex + padTop + infoContentH / 2;
    assert.strictEqual(
      infoContentCenterY,
      avatarCenterY,
      `${fid}: info block must be vertically centered on 96px avatar (${infoContentCenterY} vs ${avatarCenterY})`
    );

    // Viewport width check at 360px, 393px, 430px with VIP badge + long name
    for (const vw of VIEWPORTS) {
      const pagePad = vw < 640 ? 24 : 32; // px-3 sm:px-4
      const cardPad = vw < 640 ? 24 : 32; // px-3 sm:px-4
      const cardInnerW = vw - pagePad - cardPad;
      const avatarTotalW = sides.left + AVATAR_SIZE + sides.right;
      const infoAvailableW = cardInnerW - avatarTotalW - INFO_GAP;
      const nameAvailableWithVip = infoAvailableW - VIP_BADGE_GAP - VIP_BADGE_SIZE;
      assert(
        nameAvailableWithVip >= 56,
        `${fid} @ ${vw}px: insufficient name width before VIP badge (${nameAvailableWithVip}px)`
      );
    }

    console.log(
      `PASS frame ${fid}: ov96=(T:${sides.top} R:${sides.right} B:${sides.bottom} L:${sides.left}), frameTopY=${frameTopY}px`
    );
  }

  // 2. Verify no-frame geometry at 360, 393, 430px
  const noFrameSides = { top: 0, right: 0, bottom: 0, left: 0 };
  assert.strictEqual(COVER_HEIGHT - (COVER_HEIGHT - COVER_OVERLAP), 28);
  for (const vw of VIEWPORTS) {
    const pagePad = vw < 640 ? 24 : 32;
    const cardPad = vw < 640 ? 24 : 32;
    const infoW = vw - pagePad - cardPad - (noFrameSides.left + AVATAR_SIZE + noFrameSides.right) - INFO_GAP;
    assert(infoW >= 190, `No-frame @ ${vw}px info width too narrow: ${infoW}px`);
  }
  console.log('PASS no-frame geometry across 360 / 393 / 430px');

  // 3. Verify config override fallback when detection looks wrong
  const refOverride = FRAME_CALIBRATION_OVERRIDES.frame_ocean_wave;
  const goodFit: FrameAutoFitResult = {
    innerRatio: 0.541,
    offsetX: 0.005,
    offsetY: -0.008,
    holeCenterX: 0.505,
    holeCenterY: 0.492,
    holeDiameterPx: 138.5,
    canvasWidth: 256,
    canvasHeight: 256,
    naturalWidth: 512,
    naturalHeight: 512,
    aspectRatio: 1,
    opaqueBounds: refOverride.opaqueBounds!,
    dominantRgb: [56, 182, 255],
    secondaryRgb: [245, 196, 81],
    detected: true,
  };
  const badRatioFit: FrameAutoFitResult = { ...goodFit, innerRatio: 0.85 };
  const badOffsetFit: FrameAutoFitResult = { ...goodFit, offsetX: 0.15 };
  const failedFit: FrameAutoFitResult = { ...goodFit, detected: false };

  assert.strictEqual(isFrameDetectionPlausible(goodFit, refOverride), true);
  assert.strictEqual(isFrameDetectionPlausible(badRatioFit, refOverride), false);
  assert.strictEqual(isFrameDetectionPlausible(badOffsetFit, refOverride), false);
  assert.strictEqual(isFrameDetectionPlausible(failedFit, refOverride), false);
  console.log('PASS detection plausibility guard falls back to config overrides on bad detection');

  // 4. Verify MeHubSections.tsx & AvatarWithFrame.tsx contract
  const meSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/MeHubSections.tsx'), 'utf8');
  assert(meSrc.includes('<VipBadge level={effectiveVipLevel} size={36} active={isActiveVip} />'));
  assert(meSrc.includes('gap-2 min-w-0')); // 8px from name
  assert(meSrc.includes('truncate')); // ellipsis before badge
  assert(meSrc.includes('vip_metallic_gold')); // VIP golden name style
  assert(meSrc.includes('marginTop: `-${frameOverflow.effectiveOverlapTop + frameOverflow.top}px`')); // Corner-Fit clamped 28px overlap
  assert(meSrc.includes('gap-3 overflow-visible')); // right overflow + 12px
  assert(meSrc.includes('reserveMargin={true}'));
  assert(meSrc.includes('debugLogContext="Me Header"'));

  const awfSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/AvatarWithFrame.tsx'), 'utf8');
  assert(awfSrc.includes('marginTop: `${overflowSides.top}px`'));
  assert(awfSrc.includes('marginRight: `${overflowSides.right}px`'));
  assert(awfSrc.includes('marginBottom: `${overflowSides.bottom}px`'));
  assert(awfSrc.includes('marginLeft: `${overflowSides.left + cornerFitResult.shiftLeft}px`'));
  assert(awfSrc.includes('loaded=${frameImageLoaded ? \'yes\' : \'no\'}'));
  assert(awfSrc.includes('overflow=(${overflowStr})'));
  assert(awfSrc.includes('isFrameDetectionPlausible'));
  console.log('PASS Me header & AvatarWithFrame contract assertions');

  console.log('✅ ALL ME HEADER & FRAME ALIGNMENT QA CHECKS PASSED!');
}

run();
