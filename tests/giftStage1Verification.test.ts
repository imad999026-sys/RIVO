import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rivo-gift-stage1-'));
process.env.RIVO_DATA_DIR = tmpDir;
process.env.RIVO_NO_LISTEN = '1';

const {
  RIVO_ECONOMY_CONFIG,
  calculateGiftReturnBounds,
  formatReceiverGetsRangeText,
} = await import('../src/config/economyConfig');
const {
  OFFICIAL_STANDARD_10_GIFTS,
  OFFICIAL_VIP_10_GIFTS,
  DEFAULT_RECEIVER_COIN_RATE,
  calculateGiftSendTotals,
} = await import('../src/config/giftsConfig');
const { rollServerGiftReturnCoins, calculateReceiverCoinReward } = await import(
  '../server/rewardsAndVip'
);
const { createRivoApiApp } = await import('../server');
const { getStore, getWallet, getAdminRoleForUser } = await import('../server/store');

function invokeGiftSend(
  app: ReturnType<typeof createRivoApiApp>,
  actor: { uid: string; email: string; name: string },
  body: Record<string, unknown>,
  idempotencyKey: string
): Promise<{ status: number; json: any }> {
  const stack = (app as any)._router?.stack || [];
  const layer = stack.find(
    (l: any) => l.route && l.route.path === '/api/gifts/send' && l.route.methods?.post
  );
  assert.ok(layer, 'POST /api/gifts/send route must exist');
  const handlers = layer.route.stack.map((s: any) => s.handle);
  const startIdx =
    handlers[0]?.name === 'requireAuth' || handlers[0]?.name === 'requireAuthFirebaseOnly' ? 1 : 0;

  let statusCode = 200;
  let resolved = false;
  const req: any = {
    method: 'POST',
    path: '/api/gifts/send',
    baseUrl: '',
    url: '/api/gifts/send',
    params: {},
    query: {},
    body,
    headers: { 'idempotency-key': idempotencyKey },
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' },
    authUser: {
      uid: actor.uid,
      email: actor.email,
      emailVerified: true,
      name: actor.name,
      picture: '',
      googleUserId: `gid_${actor.uid}`,
      signInProvider: 'google.com',
    },
    adminRole: getAdminRoleForUser(actor.uid, actor.email, true),
  };

  return new Promise((resolve, reject) => {
    const res: any = {
      statusCode: 200,
      setHeader() {},
      status(code: number) {
        statusCode = code;
        res.statusCode = code;
        return res;
      },
      json(payload: any) {
        if (!resolved) {
          resolved = true;
          resolve({ status: statusCode, json: payload });
        }
        return res;
      },
      send(payload: any) {
        if (!resolved) {
          resolved = true;
          resolve({ status: statusCode, json: payload });
        }
        return res;
      },
    };
    let idx = startIdx;
    const next = (err?: any) => {
      if (err) {
        if (!resolved) {
          resolved = true;
          reject(err);
        }
        return;
      }
      const fn = handlers[idx++];
      if (!fn) {
        if (!resolved) {
          resolved = true;
          resolve({ status: statusCode, json: null });
        }
        return;
      }
      try {
        const ret = fn(req, res, next);
        if (ret && typeof ret.then === 'function') {
          ret.catch(next);
        }
      } catch (e) {
        next(e);
      }
    };
    next();
  });
}

test('Stage 1: Gift coin return is strictly deterministic, transparent, and non-random for all 20 gifts', () => {
  assert.equal(RIVO_ECONOMY_CONFIG.giftReturns.coinReturnFixedPct, 0.35);
  assert.equal(RIVO_ECONOMY_CONFIG.giftReturns.coinReturnMinPct, 0.35);
  assert.equal(RIVO_ECONOMY_CONFIG.giftReturns.coinReturnMaxPct, 0.35);
  assert.equal(DEFAULT_RECEIVER_COIN_RATE, 0.35);

  const all20 = [...OFFICIAL_STANDARD_10_GIFTS, ...OFFICIAL_VIP_10_GIFTS];
  assert.equal(all20.length, 20);

  for (const gift of all20) {
    const bounds = calculateGiftReturnBounds(gift.price, gift.price);
    assert.equal(bounds.minCoins, bounds.maxCoins, `${gift.id} minCoins must equal maxCoins`);
    assert.equal(bounds.fixedCoins, bounds.maxCoins, `${gift.id} fixedCoins must equal maxCoins`);

    const totals = calculateGiftSendTotals(gift, 1);
    assert.equal(totals.minCoinReward, totals.maxCoinReward);
    assert.equal(totals.totalCoinReward, bounds.fixedCoins);
    assert.equal(totals.totalCharm, Math.floor(gift.price * 0.2 + 1e-9));

    const formatted = formatReceiverGetsRangeText(gift.price, gift.price);
    assert.ok(!formatted.includes('–'), `Formatted reward must not show a random range: ${formatted}`);

    if (gift.price <= 50) {
      assert.equal(bounds.fixedCoins, 0, `${gift.id} <= 50 coins must have 0 return`);
      assert.equal(rollServerGiftReturnCoins(gift.price, gift.price), 0);
    } else {
      const expected = Math.min(5_000, gift.price - 1, Math.floor(gift.price * 0.35 + 1e-9));
      assert.equal(bounds.fixedCoins, expected, `${gift.id} fixedCoins mismatch`);
      assert.ok(expected < gift.price, `${gift.id} coin return must be strictly < gift price`);

      for (let i = 0; i < 100; i++) {
        const rolled = rollServerGiftReturnCoins(gift.price, gift.price);
        assert.equal(rolled, expected, `${gift.id} returned non-deterministic value on iteration ${i}`);
      }
      assert.equal(calculateReceiverCoinReward(gift, 1), expected);
    }
  }
});

test('Stage 1: Multi-quantity send rewards stay deterministic and strictly capped at 5,000', () => {
  const teddy = OFFICIAL_STANDARD_10_GIFTS.find((g) => g.id === 'gift_crystal_teddy')!;
  const qty10 = calculateGiftSendTotals(teddy, 10);
  assert.equal(qty10.totalCoins, teddy.price * 10);
  assert.equal(qty10.totalCoinReward, Math.floor(teddy.price * 10 * 0.35));
  assert.equal(rollServerGiftReturnCoins(teddy.price * 10, teddy.price), qty10.totalCoinReward);

  const emperor = OFFICIAL_VIP_10_GIFTS.find((g) => g.id === 'gift_vip_emperor_galaxy_palace')!;
  assert.equal(rollServerGiftReturnCoins(emperor.price * 5, emperor.price), 5_000);
});

test('Stage 1: Real POST /api/gifts/send awards exact deterministic reward and preserves idempotency', async () => {
  const app = createRivoApiApp();
  const store = getStore();
  const now = new Date().toISOString();

  const sender = {
    uid: 'stage1_sender',
    rivoId: '888001',
    username: 'StageOneSender',
    email: 'stage1sender@example.com',
    emailVerified: true,
    avatarUrl: '',
    coverImageUrl: '',
    bio: '',
    role: 'USER',
    accountStatus: 'ACTIVE',
    isBanned: false,
    vipLevel: 0,
    vipPoints: 0,
    userLevel: 1,
    levelPoints: 0,
    charmLevel: 1,
    charmPoints: 0,
    charmReceived: 0,
    charmTier: 'STAR',
    giftsReceivedCount: 0,
    createdAt: now,
  };
  const receiver = {
    ...sender,
    uid: 'stage1_receiver',
    rivoId: '888002',
    username: 'StageOneReceiver',
    email: 'stage1receiver@example.com',
  };
  store.users[sender.uid] = sender as any;
  store.users[receiver.uid] = receiver as any;

  const sWallet = getWallet(sender.uid);
  const rWallet = getWallet(receiver.uid);
  sWallet.balance = 5_000;
  const senderBalBefore = sWallet.balance;
  const recBalBefore = rWallet.balance;

  const teddy = store.gifts.find((g) => g.id === 'gift_crystal_teddy')!;
  assert.ok(teddy, 'gift_crystal_teddy must exist in store catalog');
  const expectedReturn = Math.floor(teddy.price * 0.35);
  const expectedCharm = Math.floor(teddy.price * 0.2);

  const idemKey = `stage1_idem_${Date.now()}`;
  const res = await invokeGiftSend(
    app,
    { uid: sender.uid, email: sender.email, name: sender.username },
    { giftId: teddy.id, receiverUid: receiver.uid, quantity: 1, recipientMode: 'SINGLE' },
    idemKey
  );

  assert.equal(res.status, 201, `Unexpected response: ${JSON.stringify(res.json)}`);
  assert.equal(res.json.rivoCoinsAwarded, expectedReturn);
  assert.equal(res.json.charmAwarded, expectedCharm);
  assert.equal(getWallet(sender.uid).balance, senderBalBefore - teddy.price);
  assert.equal(getWallet(receiver.uid).balance, recBalBefore + expectedReturn);
  assert.equal(store.users[receiver.uid].charmPoints, expectedCharm);

  const replay = await invokeGiftSend(
    app,
    { uid: sender.uid, email: sender.email, name: sender.username },
    { giftId: teddy.id, receiverUid: receiver.uid, quantity: 1, recipientMode: 'SINGLE' },
    idemKey
  );
  assert.equal(replay.status, 201);
  assert.equal(replay.json.duplicate, true);
  assert.equal(getWallet(sender.uid).balance, senderBalBefore - teddy.price);
  assert.equal(getWallet(receiver.uid).balance, recBalBefore + expectedReturn);
});

test('Stage 1: Three.js gift stage modules exist and expose required Stage 1 & 2 contracts', () => {
  const texSrc = fs.readFileSync(path.resolve('src/game3d/gifts/giftTextures.ts'), 'utf8');
  const stageSrc = fs.readFileSync(path.resolve('src/game3d/gifts/giftStageEngine.ts'), 'utf8');

  assert.ok(texSrc.includes('createGiftTextureSuite'));
  assert.ok(texSrc.includes('THREE.SRGBColorSpace'));
  assert.ok(stageSrc.includes('mountGift3DStage'));
  assert.ok(stageSrc.includes('detectSoftwareWebGLContext'));
  assert.ok(stageSrc.includes('createStudioEnvironment'));
  assert.ok(stageSrc.includes('forceContextLoss'));
  assert.ok(stageSrc.includes('disposeObjectSubtree'));

  // Zero text/UI elements created by the 3D stage engine
  assert.ok(!stageSrc.includes('fillText'));
  assert.ok(!stageSrc.includes('innerHTML'));
});
