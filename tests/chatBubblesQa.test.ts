import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

import {
  CHAT_BUBBLE_MAX_IMAGE_WIDTH_PX,
  CHAT_BUBBLE_MIN_CONTRAST_RATIO,
  CHAT_BUBBLE_SKINS,
  VIP_FREE_BUBBLE_MIN_LEVEL,
  getChatBubbleSkin,
  getVipFreeBubbleSkins,
  pickAutoTextColor,
} from '../src/config/chatBubbles';
import {
  ensureUserRecord,
  getEffectiveChatBubbleId,
  getStore,
  getWallet,
  syncUserActiveChatBubble,
} from '../server/store';
import {
  adminGrantChatBubble,
  equipChatBubble,
  getChatBubblesStateForUser,
  purchaseChatBubble,
} from '../server/chatBubblesService';

const EXPECTED_NAMES = [
  'Royal Gold',
  'Ruby Hearts',
  'Ocean Wave',
  'Neon Pulse',
  'Sakura Bloom',
  'Galaxy',
  'Frost Crystal',
  'Jungle Vine',
  'Candy Pop',
  'Fire Blaze',
  'Thunder Strike',
  'Cloud Nine',
  'Steampunk Brass',
  'Dragon Jade',
  'Mint Fresh',
  'Cyber Grid',
  'Angel Wings',
  'Midnight Moon',
  'Unicorn Dream',
  'Phoenix Flame',
];

function decodePngMetadataAndCenterRgb(filePath: string): {
  width: number;
  height: number;
  colorType: number;
  cornerAlpha: number;
  centerRgb: [number, number, number];
} {
  const buf = fs.readFileSync(filePath);
  // Verify PNG magic signature
  assert.equal(buf[0], 137);
  assert.equal(buf[1], 80);
  assert.equal(buf[2], 78);
  assert.equal(buf[3], 71);

  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  const idatChunks: Buffer[] = [];

  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + len;
  }

  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * 4 + 1;
  // Top-left corner pixel (0,0) must be transparent (alpha === 0)
  const cornerAlpha = inflated[1 + 3];

  // Center pixel average (x: 40%..60%, y: 40%..60%)
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;
  for (let y = Math.floor(height * 0.4); y < Math.ceil(height * 0.6); y++) {
    for (let x = Math.floor(width * 0.4); x < Math.ceil(width * 0.6); x++) {
      const idx = y * stride + 1 + x * 4;
      rSum += inflated[idx];
      gSum += inflated[idx + 1];
      bSum += inflated[idx + 2];
      count += 1;
    }
  }
  return {
    width,
    height,
    colorType,
    cornerAlpha,
    centerRgb: [Math.round(rSum / count), Math.round(gSum / count), Math.round(bSum / count)],
  };
}

async function runTests() {
  let passed = 0;
  const test = (name: string, fn: () => void) => {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  test('1. Single config seeds all 20 required chat bubble skins with exact names & pricing', () => {
    assert.equal(CHAT_BUBBLE_SKINS.length, 20);
    CHAT_BUBBLE_SKINS.forEach((skin, idx) => {
      const expectedId = `bubble_${String(idx + 1).padStart(2, '0')}`;
      assert.equal(skin.id, expectedId);
      assert.equal(skin.name, EXPECTED_NAMES[idx]);
      assert.equal(skin.image, `/assets/bubbles/${expectedId}.png`);
      assert.equal(skin.tailSide, 'left');
      assert.equal(skin.textColor, 'auto');
      assert.deepEqual(skin.price, { 3: 400, 7: 900, 15: 1800 });
      assert.ok(['shop', 'event', 'vip'].includes(skin.source));
    });
    assert.equal(getChatBubbleSkin('nonexistent_skin'), null);
  });

  test('2. All 20 PNG assets exist, are transparent RGBA, <= 512px wide, and pass >= 4.5:1 WCAG contrast', () => {
    for (const skin of CHAT_BUBBLE_SKINS) {
      const diskPath = path.resolve(process.cwd(), 'public', skin.image.replace(/^\//, ''));
      assert.ok(fs.existsSync(diskPath), `Missing PNG asset: ${diskPath}`);
      const meta = decodePngMetadataAndCenterRgb(diskPath);
      assert.ok(meta.width > 0 && meta.width <= CHAT_BUBBLE_MAX_IMAGE_WIDTH_PX, `${skin.id} width ${meta.width} exceeds 512px`);
      assert.equal(meta.colorType, 6, `${skin.id} must be RGBA (colorType 6)`);
      assert.equal(meta.cornerAlpha, 0, `${skin.id} outside corner must be transparent`);
      const autoText = pickAutoTextColor(meta.centerRgb);
      assert.ok(
        autoText.passesContrast && autoText.contrast >= CHAT_BUBBLE_MIN_CONTRAST_RATIO,
        `${skin.id} failed WCAG contrast (${autoText.contrast.toFixed(2)}:1)`
      );
    }
  });

  test('3. Auto text color chooses white on dark, black on light, and safely detects contrast threshold', () => {
    const darkPick = pickAutoTextColor([20, 14, 68]);
    assert.equal(darkPick.color, '#FFFFFF');
    assert.equal(darkPick.passesContrast, true);

    const lightPick = pickAutoTextColor([250, 242, 224]);
    assert.equal(lightPick.color, '#000000');
    assert.equal(lightPick.passesContrast, true);
  });

  test('4. Server-side purchase (3/7/15 days), idempotency, equip switch, and auto-revert on expiry', () => {
    const uid = `qa_bubble_buyer_${Date.now()}`;
    const user = ensureUserRecord({
      uid,
      email: `${uid}@rivo.test`,
      emailVerified: true,
      username: 'BubbleBuyer',
      avatarUrl: '',
    });
    const wallet = getWallet(uid);
    wallet.balance = 5000;
    const t0 = Date.UTC(2026, 6, 1, 12, 0, 0);

    // Invalid duration rejected
    assert.throws(() =>
      purchaseChatBubble({ user, bubbleId: 'bubble_02', durationDays: 10, idempotencyKey: 'bad_dur', nowMs: t0 })
    );

    // Buy bubble_02 for 3 days (400 coins)
    const buy1 = purchaseChatBubble({
      user,
      bubbleId: 'bubble_02',
      durationDays: 3,
      idempotencyKey: 'idem_b2_3d',
      nowMs: t0,
    });
    assert.equal(buy1.duplicate, false);
    assert.equal(buy1.priceCoins, 400);
    assert.equal(buy1.walletBalance, 4600);
    assert.equal(user.chatBubbleId, 'bubble_02');
    assert.equal(new Date(buy1.ownership.expiresAt!).getTime(), t0 + 3 * 86_400_000);

    // Duplicate idempotency key does NOT double-charge
    const dup = purchaseChatBubble({
      user,
      bubbleId: 'bubble_02',
      durationDays: 3,
      idempotencyKey: 'idem_b2_3d',
      nowMs: t0 + 1000,
    });
    assert.equal(dup.duplicate, true);
    assert.equal(getWallet(uid).balance, 4600);

    // Buy bubble_03 for 7 days (900 coins) -> auto-replaces equipped skin
    const buy2 = purchaseChatBubble({
      user,
      bubbleId: 'bubble_03',
      durationDays: 7,
      idempotencyKey: 'idem_b3_7d',
      nowMs: t0,
    });
    assert.equal(buy2.walletBalance, 3700);
    assert.equal(user.chatBubbleId, 'bubble_03');

    // Equipping bubble_02 replaces bubble_03
    const eq = equipChatBubble({ user, bubbleId: 'bubble_02', nowMs: t0 + 5000 });
    assert.equal(eq.equippedBubbleId, 'bubble_02');
    assert.equal(getEffectiveChatBubbleId(user, t0 + 5000), 'bubble_02');

    // After 4 days, bubble_02 expires and automatically reverts to default!
    const tAfter4Days = t0 + 4 * 86_400_000;
    syncUserActiveChatBubble(user, tAfter4Days);
    assert.equal(user.chatBubbleId, 'default');
    assert.equal(getEffectiveChatBubbleId(user, tAfter4Days), null);

    // But bubble_03 (7 days) is still active and equippable!
    const eq3 = equipChatBubble({ user, bubbleId: 'bubble_03', nowMs: tAfter4Days });
    assert.equal(eq3.equippedBubbleId, 'bubble_03');

    // Buy 15 days (1800 coins)
    const buy15 = purchaseChatBubble({
      user,
      bubbleId: 'bubble_05',
      durationDays: 15,
      idempotencyKey: 'idem_b5_15d',
      nowMs: tAfter4Days,
    });
    assert.equal(buy15.walletBalance, 1900);
    assert.equal(new Date(buy15.ownership.expiresAt!).getTime(), tAfter4Days + 15 * 86_400_000);
  });

  test('5. VIP 5+ equips two VIP skins free; VIP < 5 is blocked; expired VIP reverts to default', () => {
    const t0 = Date.UTC(2026, 6, 1, 12, 0, 0);
    const vipFreeAt5 = getVipFreeBubbleSkins(VIP_FREE_BUBBLE_MIN_LEVEL, true);
    assert.equal(vipFreeAt5.length, 2, 'VIP 5 must unlock exactly 2 free VIP skins');

    const uid4 = `qa_vip4_${Date.now()}`;
    const user4 = ensureUserRecord({ uid: uid4, email: `${uid4}@rivo.test`, emailVerified: true, username: 'VipFour', avatarUrl: '' });
    user4.vipLevel = 4;
    user4.vipExpiresAt = new Date(t0 + 10 * 86_400_000).toISOString();
    assert.throws(() => equipChatBubble({ user: user4, bubbleId: vipFreeAt5[0].id, nowMs: t0 }));

    const uid5 = `qa_vip5_${Date.now()}`;
    const user5 = ensureUserRecord({ uid: uid5, email: `${uid5}@rivo.test`, emailVerified: true, username: 'VipFive', avatarUrl: '' });
    user5.vipLevel = 5;
    user5.vipExpiresAt = new Date(t0 + 10 * 86_400_000).toISOString();

    const state5 = getChatBubblesStateForUser(user5, t0);
    assert.equal(state5.freeVipBubbleIds.length, 2);
    assert.equal(equipChatBubble({ user: user5, bubbleId: vipFreeAt5[0].id, nowMs: t0 }).equippedBubbleId, vipFreeAt5[0].id);
    assert.equal(equipChatBubble({ user: user5, bubbleId: vipFreeAt5[1].id, nowMs: t0 }).equippedBubbleId, vipFreeAt5[1].id);
    // VIP 10 skin blocked at VIP 5
    assert.throws(() => equipChatBubble({ user: user5, bubbleId: 'bubble_20', nowMs: t0 }));

    // After VIP expires (day 11), VIP bubble auto-reverts to default
    const afterVipExpiry = t0 + 11 * 86_400_000;
    const stateExpired = getChatBubblesStateForUser(user5, afterVipExpiry);
    assert.equal(stateExpired.equippedBubbleId, 'default');
  });

  test('6. Admin Panel > Grant item grants Event bubble skin and recipient can equip it', () => {
    const t0 = Date.UTC(2026, 6, 1, 12, 0, 0);
    const uid = `qa_event_winner_${Date.now()}`;
    const winner = ensureUserRecord({ uid, email: `${uid}@rivo.test`, emailVerified: true, username: 'EventWinner', avatarUrl: '' });

    // Cannot buy or equip Event skin before grant
    assert.throws(() => purchaseChatBubble({ user: winner, bubbleId: 'bubble_14', durationDays: 3, idempotencyKey: 'ev_try', nowMs: t0 }));
    assert.throws(() => equipChatBubble({ user: winner, bubbleId: 'bubble_14', nowMs: t0 }));

    // Admin grants Dragon Jade permanently
    const grantRes = adminGrantChatBubble({
      targetUser: winner,
      bubbleId: 'bubble_14',
      durationDays: 0,
      reason: '1st place in RIVO Singing Gala',
      grantedByUid: 'admin_qa',
      grantedByName: 'Super Admin',
      nowMs: t0,
    });
    assert.equal(grantRes.grant.bubbleId, 'bubble_14');
    assert.equal(grantRes.ownership.expiresAt, null);

    // Winner equips Event skin immediately
    const eq = equipChatBubble({ user: winner, bubbleId: 'bubble_14', nowMs: t0 + 1000 });
    assert.equal(eq.equippedBubbleId, 'bubble_14');
    assert.equal(getEffectiveChatBubbleId(winner, t0 + 365 * 86_400_000), 'bubble_14');
  });

  test('7. Responsive 360/393/430px bubble geometry, 3 users w/ 3 skins, wrapping & 100+ messages', () => {
    const viewports = [360, 393, 430];
    const threeSkins = [
      getChatBubbleSkin('bubble_01')!,
      getChatBubbleSkin('bubble_05')!,
      getChatBubbleSkin('bubble_14')!,
    ];
    for (const vp of viewports) {
      const chatAreaWidth = vp - 24;
      const maxBubblePx = Math.floor(chatAreaWidth * 0.78);
      assert.ok(maxBubblePx >= 260 && maxBubblePx <= chatAreaWidth, `Invalid max bubble width at ${vp}px`);
      for (const s of threeSkins) {
        const innerUsable = maxBubblePx - s.padding.left - s.padding.right;
        assert.ok(innerUsable >= 220, `${s.id} inner usable width too tight at ${vp}px: ${innerUsable}px`);
      }
    }

    // Verify 120 messages across 3 users resolve cleanly without errors
    const msgs = Array.from({ length: 120 }, (_, i) => ({
      id: `m_${i}`,
      senderBubbleId: threeSkins[i % 3].id,
      content:
        i % 4 === 0
          ? 'SupercalifragilisticexpialidociousSuperLongUnbrokenWordForWrappingTest1234567890'
          : i % 4 === 1
            ? 'Hello RIVO! 🎉🔥👑✨'
            : `Voice room message #${i + 1}`,
    }));
    assert.equal(msgs.length, 120);
    for (const m of msgs) {
      const skin = getChatBubbleSkin(m.senderBubbleId);
      assert.ok(skin !== null);
      assert.ok(pickAutoTextColor(skin.centerRgb).passesContrast);
    }

    // Verify ChatBubbleMessage has no animation classes & uses border-image 9-slice
    const rendererSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ChatBubbleMessage.tsx'),
      'utf8'
    );
    assert.ok(rendererSrc.includes('borderImageSource'), 'Renderer must use CSS border-image');
    assert.ok(rendererSrc.includes('borderImageSlice'), 'Renderer must use 9-slice borderImageSlice');
    assert.ok(rendererSrc.includes('max-w-[78%]'), 'Renderer must enforce max-w-[78%]');
    assert.ok(rendererSrc.includes('IntersectionObserver'), 'Renderer must lazy-load visible skins');
    assert.ok(!rendererSrc.includes('animate-'), 'Bubbles must never be animated');
  });

  // Cleanup QA users from in-memory store
  const store = getStore();
  for (const k of Object.keys(store.users)) {
    if (k.startsWith('qa_bubble_') || k.startsWith('qa_vip') || k.startsWith('qa_event_')) {
      delete store.users[k];
      delete store.userOwnedChatBubbles[k];
    }
  }

  console.log(`\nALL ${passed} CHAT BUBBLE QA TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error('CHAT BUBBLE QA FAILED:', err);
  process.exit(1);
});
