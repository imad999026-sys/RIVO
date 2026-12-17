import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  KART_CAR_CATALOG,
  KART_CAR_MAP,
  KART_PAINT_CATALOG,
  KART_PAINT_MAP,
  type KartCarId,
  type KartPaintId,
  type RaceCarSelection,
  type UserKartGarageView,
} from '../src/config/kartGarageConfig.ts';
import {
  appendCoinLedger,
  getStore,
  getWallet,
  persistStore,
  sendOfficialMessage,
} from './store.ts';

export interface KartGaragePurchaseRecord {
  id: string;
  itemType: 'CAR' | 'PAINT';
  itemId: string;
  itemName: string;
  priceCoins: number;
  purchasedAt: string;
}

export interface PersistedUserKartGarage {
  ownedCarIds: KartCarId[];
  ownedPaintIds: KartPaintId[];
  selectedCarId: KartCarId;
  selectedPaintByCar: Partial<Record<KartCarId, KartPaintId>>;
  purchases: KartGaragePurchaseRecord[];
  updatedAt: string;
}

const BOT_PAINTS: readonly KartPaintId[] = [
  'midnight_cobalt',
  'sunburst_amber',
  'emerald_viper',
  'pearl_ivory',
  'royal_violet',
  'copper_sunset',
];

function ensureGarageStoreMap(): Record<string, PersistedUserKartGarage> {
  const store = getStore();
  if (!store.kartGarages || typeof store.kartGarages !== 'object') {
    store.kartGarages = {};
  }
  return store.kartGarages;
}

function getOrCreateUserGarageRecord(uid: string): PersistedUserKartGarage {
  const map = ensureGarageStoreMap();
  let rec = map[uid];
  if (!rec) {
    rec = {
      ownedCarIds: ['starter_hatch'],
      ownedPaintIds: ['crimson_velocity'],
      selectedCarId: 'starter_hatch',
      selectedPaintByCar: {
        starter_hatch: 'crimson_velocity',
      },
      purchases: [],
      updatedAt: new Date().toISOString(),
    };
    map[uid] = rec;
  }

  // Enforce invariants: Starter Hatch + Crimson Velocity always owned, deduplicated
  if (!Array.isArray(rec.ownedCarIds)) rec.ownedCarIds = ['starter_hatch'];
  if (!rec.ownedCarIds.includes('starter_hatch')) {
    rec.ownedCarIds.unshift('starter_hatch');
  }
  rec.ownedCarIds = Array.from(new Set(rec.ownedCarIds)).filter(
    (id): id is KartCarId => id in KART_CAR_MAP
  );

  if (!Array.isArray(rec.ownedPaintIds)) rec.ownedPaintIds = ['crimson_velocity'];
  if (!rec.ownedPaintIds.includes('crimson_velocity')) {
    rec.ownedPaintIds.unshift('crimson_velocity');
  }
  rec.ownedPaintIds = Array.from(new Set(rec.ownedPaintIds)).filter(
    (id): id is KartPaintId => id in KART_PAINT_MAP
  );

  if (!rec.selectedCarId || !rec.ownedCarIds.includes(rec.selectedCarId)) {
    rec.selectedCarId = 'starter_hatch';
  }
  if (!rec.selectedPaintByCar || typeof rec.selectedPaintByCar !== 'object') {
    rec.selectedPaintByCar = {};
  }
  if (!Array.isArray(rec.purchases)) {
    rec.purchases = [];
  }
  return rec;
}

export function serializeUserKartGarage(uid: string): UserKartGarageView {
  const rec = getOrCreateUserGarageRecord(uid);
  const selectedCarSpec = KART_CAR_MAP[rec.selectedCarId] || KART_CAR_MAP.starter_hatch;
  const paintForCar = rec.selectedPaintByCar[rec.selectedCarId];
  const validPaint: KartPaintId =
    paintForCar &&
    (rec.ownedPaintIds.includes(paintForCar) || paintForCar === selectedCarSpec.defaultPaintId)
      ? paintForCar
      : selectedCarSpec.defaultPaintId;

  return {
    ownedCarIds: [...rec.ownedCarIds],
    ownedPaintIds: [...rec.ownedPaintIds],
    selectedCarId: rec.selectedCarId,
    selectedPaintId: validPaint,
    selectedPaintByCar: { ...rec.selectedPaintByCar },
    updatedAt: rec.updatedAt,
  };
}

export function getRaceCarSelectionForUser(
  uid: string,
  options?: { isBot?: boolean; slotIndex?: number }
): RaceCarSelection {
  if (options?.isBot) {
    // Practice bots drive balanced entry/sport cars with varied paints so grid looks vivid
    const idx = Math.max(0, options.slotIndex ?? 0);
    const carId: KartCarId = idx % 2 === 0 ? 'starter_hatch' : 'street_runner';
    const paintId = BOT_PAINTS[idx % BOT_PAINTS.length];
    return { carId, paintId };
  }
  const view = serializeUserKartGarage(uid);
  return {
    carId: view.selectedCarId,
    paintId: view.selectedPaintId,
  };
}

/**
 * Server-side transactional car purchase:
 * - Validates catalog car ID
 * - Enforces one owned record per car (rejects duplicate purchases)
 * - Checks wallet balance before deducting RIVO Coins
 * - Logs wallet transaction & coin ledger
 * - Sends an official RIVO message confirming purchase (no refunds)
 */
export function purchaseKartCar(
  uid: string,
  rawCarId: string
): {
  garage: UserKartGarageView;
  purchase: KartGaragePurchaseRecord;
  walletBalance: number;
} {
  const carId = String(rawCarId || '').trim() as KartCarId;
  const spec = KART_CAR_MAP[carId];
  if (!spec) {
    throw new Error('Selected car does not exist in the Car Shop.');
  }

  const rec = getOrCreateUserGarageRecord(uid);
  if (rec.ownedCarIds.includes(spec.id)) {
    throw new Error(`You already own ${spec.name}.`);
  }

  const price = Math.max(0, Math.floor(spec.priceCoins));
  const wallet = getWallet(uid);
  if (wallet.balance < price) {
    throw new Error(
      `Insufficient RIVO Coins. ${spec.name} costs ${price.toLocaleString()} coins (available: ${wallet.balance.toLocaleString()}).`
    );
  }

  const now = new Date().toISOString();
  const purchaseId = `kartcar_${crypto.randomBytes(6).toString('hex')}`;
  const before = wallet.balance;

  if (price > 0) {
    wallet.balance -= price;
    wallet.totalSpent += price;
    wallet.updatedAt = now;

    const store = getStore();
    store.walletTransactions.unshift({
      id: `wtx_${crypto.randomBytes(6).toString('hex')}`,
      uid,
      type: 'KART_GARAGE_PURCHASE',
      amount: -price,
      balanceBefore: before,
      balanceAfter: wallet.balance,
      referenceId: purchaseId,
      idempotencyKey: `kart_car_buy_${uid}_${spec.id}`,
      description: `Kart Smash Garage — Purchased ${spec.name} (No refunds)`,
      createdAt: now,
    });

    appendCoinLedger({
      userId: uid,
      type: 'SHOP_PURCHASE',
      amount: -price,
      balanceAfter: wallet.balance,
      reference: purchaseId,
      source: 'KART_GARAGE',
      description: `Purchased Kart Smash car: ${spec.name} (${price.toLocaleString()} coins, non-refundable)`,
    });
  }

  // Record exactly one owned record per car and auto-select with its factory finish
  rec.ownedCarIds.push(spec.id);
  rec.selectedCarId = spec.id;
  if (!rec.selectedPaintByCar[spec.id]) {
    rec.selectedPaintByCar[spec.id] = spec.defaultPaintId;
  }
  rec.updatedAt = now;

  const purchase: KartGaragePurchaseRecord = {
    id: purchaseId,
    itemType: 'CAR',
    itemId: spec.id,
    itemName: spec.name,
    priceCoins: price,
    purchasedAt: now,
  };
  rec.purchases.unshift(purchase);

  sendOfficialMessage({
    userId: uid,
    title: `Garage Receipt: ${spec.name}`,
    body: `You purchased ${spec.name} (${spec.tierLabel}) for ${price.toLocaleString()} RIVO Coins. It is now parked in your Kart Smash Garage and ready to race. All Garage purchases are final (no refunds).`,
    category: 'SYSTEM',
    referenceId: purchaseId,
  });

  persistStore();

  return {
    garage: serializeUserKartGarage(uid),
    purchase,
    walletBalance: wallet.balance,
  };
}

/**
 * Server-side transactional paint color purchase (500 RIVO Coins each, no refunds).
 */
export function purchaseKartPaint(
  uid: string,
  rawPaintId: string
): {
  garage: UserKartGarageView;
  purchase: KartGaragePurchaseRecord;
  walletBalance: number;
} {
  const paintId = String(rawPaintId || '').trim() as KartPaintId;
  const paint = KART_PAINT_MAP[paintId];
  if (!paint) {
    throw new Error('Selected paint color does not exist.');
  }

  const rec = getOrCreateUserGarageRecord(uid);
  if (rec.ownedPaintIds.includes(paint.id)) {
    throw new Error(`You already own the ${paint.name} paint color.`);
  }

  const price = Math.max(0, Math.floor(paint.priceCoins));
  const wallet = getWallet(uid);
  if (wallet.balance < price) {
    throw new Error(
      `Insufficient RIVO Coins. ${paint.name} costs ${price.toLocaleString()} coins (available: ${wallet.balance.toLocaleString()}).`
    );
  }

  const now = new Date().toISOString();
  const purchaseId = `kartpaint_${crypto.randomBytes(6).toString('hex')}`;
  const before = wallet.balance;

  if (price > 0) {
    wallet.balance -= price;
    wallet.totalSpent += price;
    wallet.updatedAt = now;

    const store = getStore();
    store.walletTransactions.unshift({
      id: `wtx_${crypto.randomBytes(6).toString('hex')}`,
      uid,
      type: 'KART_GARAGE_PURCHASE',
      amount: -price,
      balanceBefore: before,
      balanceAfter: wallet.balance,
      referenceId: purchaseId,
      idempotencyKey: `kart_paint_buy_${uid}_${paint.id}`,
      description: `Kart Smash Paint Shop — Purchased ${paint.name} (No refunds)`,
      createdAt: now,
    });

    appendCoinLedger({
      userId: uid,
      type: 'SHOP_PURCHASE',
      amount: -price,
      balanceAfter: wallet.balance,
      reference: purchaseId,
      source: 'KART_GARAGE',
      description: `Purchased Kart Smash paint: ${paint.name} (${price.toLocaleString()} coins, non-refundable)`,
    });
  }

  rec.ownedPaintIds.push(paint.id);
  rec.selectedPaintByCar[rec.selectedCarId] = paint.id;
  rec.updatedAt = now;

  const purchase: KartGaragePurchaseRecord = {
    id: purchaseId,
    itemType: 'PAINT',
    itemId: paint.id,
    itemName: paint.name,
    priceCoins: price,
    purchasedAt: now,
  };
  rec.purchases.unshift(purchase);

  sendOfficialMessage({
    userId: uid,
    title: `Paint Shop Receipt: ${paint.name}`,
    body: `You unlocked ${paint.name} metallic paint for ${price.toLocaleString()} RIVO Coins and applied it in your Kart Smash Garage. All Garage purchases are final (no refunds).`,
    category: 'SYSTEM',
    referenceId: purchaseId,
  });

  persistStore();

  return {
    garage: serializeUserKartGarage(uid),
    purchase,
    walletBalance: wallet.balance,
  };
}

/**
 * Select an owned car and/or owned paint color for every future race.
 */
export function selectKartGarageSetup(
  uid: string,
  params: { carId?: string; paintId?: string }
): UserKartGarageView {
  const rec = getOrCreateUserGarageRecord(uid);

  if (params.carId) {
    const carId = String(params.carId).trim() as KartCarId;
    if (!(carId in KART_CAR_MAP)) {
      throw new Error('Unknown car ID.');
    }
    if (!rec.ownedCarIds.includes(carId)) {
      throw new Error('You must purchase this car before selecting it.');
    }
    rec.selectedCarId = carId;
  }

  if (params.paintId) {
    const paintId = String(params.paintId).trim() as KartPaintId;
    if (!(paintId in KART_PAINT_MAP)) {
      throw new Error('Unknown paint color.');
    }
    const carSpec = KART_CAR_MAP[rec.selectedCarId];
    const allowed =
      rec.ownedPaintIds.includes(paintId) || paintId === carSpec.defaultPaintId;
    if (!allowed) {
      throw new Error('Purchase this paint color for 500 RIVO Coins before applying it.');
    }
    rec.selectedPaintByCar[rec.selectedCarId] = paintId;
  }

  rec.updatedAt = new Date().toISOString();
  persistStore();
  return serializeUserKartGarage(uid);
}

/**
 * Inspects public/assets/models/cars/{id}.glb safely (allowlist-only) so the
 * client knows which Draco GLB models exist on disk without triggering 404s.
 */
export function getAvailableCarGlbManifest(): Record<KartCarId, boolean> {
  const baseDir = path.resolve(process.cwd(), 'public', 'assets', 'models', 'cars');
  const result = {} as Record<KartCarId, boolean>;
  for (const car of KART_CAR_CATALOG) {
    const candidate = path.resolve(baseDir, `${car.id}.glb`);
    const safeInside = candidate.startsWith(baseDir + path.sep);
    result[car.id] = safeInside && fs.existsSync(candidate);
  }
  return result;
}
