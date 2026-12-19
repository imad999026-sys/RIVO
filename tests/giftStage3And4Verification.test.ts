import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { OFFICIAL_STANDARD_10_GIFTS, OFFICIAL_VIP_10_GIFTS } from '../src/config/giftsConfig';
import { resolveGiftMotionKey, resolveGiftStageDurationMs } from '../src/components/Gift3DStageCanvas';
import type { GiftItem } from '../src/types/rivo';

const ROOT = process.cwd();
const OFFICIAL_GIFT_CATALOG = [...OFFICIAL_STANDARD_10_GIFTS, ...OFFICIAL_VIP_10_GIFTS];

function makeGiftItem(spec: (typeof OFFICIAL_GIFT_CATALOG)[number]): GiftItem {
  return {
    id: spec.id,
    name: spec.name,
    price: spec.price,
    category: spec.category,
    iconKey: spec.iconKey,
    imageUrl: spec.imageUrl,
    accentColor: spec.accentColor,
    isCinematic: spec.price >= 1000,
    minVipLevel: spec.vipLevel,
    animationTier: spec.price >= 50000 ? 'SERVER_EPIC' : spec.price >= 10000 ? 'FULLSCREEN_CINEMATIC' : spec.price >= 1000 ? 'LARGE_PARTICLES' : spec.price >= 100 ? 'MEDIUM_CENTER' : 'SMALL_FLOAT',
    status: 'APPROVED',
    submittedBy: 'system',
    reviewedBy: 'system',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

test('Stage 3 & 4: All 20 official existing gifts map 1:1 to unique motion keys and >= 2s 3D durations', () => {
  assert.equal(OFFICIAL_GIFT_CATALOG.length, 20, 'Catalog must contain strictly the 20 official existing gifts');

  const seenMotions = new Set<string>();
  for (const spec of OFFICIAL_GIFT_CATALOG) {
    const gift = makeGiftItem(spec);
    const motion = resolveGiftMotionKey(gift);
    assert.equal(motion, spec.motion, `Gift ${spec.id} must resolve to its exact motion key ${spec.motion}`);
    assert.equal(seenMotions.has(motion), false, `Motion key ${motion} must be unique across all 20 gifts`);
    seenMotions.add(motion);

    const fullMs = resolveGiftStageDurationMs(gift, false);
    const shortMs = resolveGiftStageDurationMs(gift, true);
    assert.ok(fullMs >= 2000 && fullMs <= 6000, `Full duration for ${spec.id} (${fullMs}ms) must be cinematic`);
    assert.ok(shortMs >= 2000 && shortMs <= fullMs, `Short duration for ${spec.id} (${shortMs}ms) must be >= 2000ms and <= fullMs`);
  }
});

test('Stage 3: Live GiftAnimationOverlay is 100% text-free and uses Gift3DStageCanvas with zero backdrop-blur over WebGL', () => {
  const overlaySrc = fs.readFileSync(path.join(ROOT, 'src/components/GiftAnimationOverlay.tsx'), 'utf8');
  const stageSrc = fs.readFileSync(path.join(ROOT, 'src/components/Gift3DStageCanvas.tsx'), 'utf8');

  // Extract the live GiftAnimationOverlay function body up to resolveBigGiftBannerAction
  const liveStart = overlaySrc.indexOf('export function GiftAnimationOverlay');
  const liveEnd = overlaySrc.indexOf('export function resolveBigGiftBannerAction');
  assert.ok(liveStart > 0 && liveEnd > liveStart, 'GiftAnimationOverlay boundaries must exist');
  const liveBody = overlaySrc.slice(liveStart, liveEnd);

  for (const forbidden of ['COMBO x', 'Skip all', 'senderLabel', 'receiverLabel', 'backdrop-blur', 'aria-label="Skip', 'aria-label="Mute', 'to all']) {
    assert.equal(liveBody.includes(forbidden), false, `Live GiftAnimationOverlay must NOT contain "${forbidden}"`);
  }

  // Must use Gift3DStageCanvas without any text overlay inside Gift3DStageCanvas
  assert.ok(overlaySrc.includes('<Gift3DStageCanvas'), 'SingleGiftAnimationStage must render Gift3DStageCanvas');
  assert.equal(stageSrc.includes('backdrop-blur'), false, 'Gift3DStageCanvas must not use backdrop-blur');
  assert.equal(stageSrc.includes('backdrop-filter'), false, 'Gift3DStageCanvas must not use backdrop-filter');
  assert.ok(stageSrc.includes('buildGift3DModel'), 'Gift3DStageCanvas must call buildGift3DModel');
  assert.ok(stageSrc.includes('mountGift3DStage'), 'Gift3DStageCanvas must call mountGift3DStage');

  // Check SingleGiftAnimationStage passes strictly 1 active item at a time
  assert.ok(liveBody.includes('const headItem = items[0] || null;'), 'Live overlay must play sequentially (max 1 WebGL context)');
});

test('Stage 3: App.tsx suppresses notification and server banners while a full-screen 3D gift animation plays', () => {
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
  assert.ok(
    appSrc.includes('banners={giftVisualQueue.length > 0 ? [] : giftBanners}'),
    'TopGiftNotificationBannerStack must be suppressed during active full-screen gift animation'
  );
  assert.ok(
    appSrc.includes('banner={giftVisualQueue.length > 0 ? null : serverGiftBannerQueue[0] || null}'),
    'TopServerGiftBanner must be held cleanly until active full-screen gift animation finishes'
  );
});

test('Stage 4: GiftPreviewStageOverlay uses identical 3D stage, Replay, 20-gift cycling, zero backdrop-blur, and zero coin deduction', () => {
  const overlaySrc = fs.readFileSync(path.join(ROOT, 'src/components/GiftAnimationOverlay.tsx'), 'utf8');
  const storeSrc = fs.readFileSync(path.join(ROOT, 'src/components/RivoGiftStoreSheet.tsx'), 'utf8');

  const previewStart = overlaySrc.indexOf('export function GiftPreviewStageOverlay');
  assert.ok(previewStart > 0, 'GiftPreviewStageOverlay must exist');
  const previewBody = overlaySrc.slice(previewStart);

  // Uses exact same SingleGiftAnimationStage with forceFullShowcase
  assert.ok(previewBody.includes('<SingleGiftAnimationStage'), 'Preview must reuse SingleGiftAnimationStage');
  assert.ok(previewBody.includes('Replay'), 'Preview must include Replay button');
  assert.ok(previewBody.includes('Close'), 'Preview must include Close button');
  assert.ok(previewBody.includes('goPrev') && previewBody.includes('goNext'), 'Preview must support prev/next cycling');
  assert.equal(/\bbackdrop-blur/.test(previewBody.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')), false, 'Preview dock must not use backdrop-blur over WebGL');
  assert.equal(previewBody.includes('/api/gifts/send'), false, 'Preview must never call /api/gifts/send');
  assert.equal(previewBody.includes('apiRequest'), false, 'Preview must never make any backend API request');

  // Store sheet passes all official gifts and allows locked VIP gift previews
  assert.ok(storeSrc.includes('giftList={previewableGiftList}'), 'Store sheet must pass previewableGiftList to preview overlay');
  assert.ok(storeSrc.includes('onSelectGift={(nextGift) => setPreviewModalGift(nextGift)}'), 'Store sheet must wire onSelectGift');
  assert.ok(storeSrc.includes('aria-label={`Preview ${gift.name}`}'), 'Store sheet must allow previewing locked VIP gifts');
});
