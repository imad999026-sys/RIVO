/**
 * Kart Smash — Car Catalog, Balanced Stats & Paint Shop Configuration.
 *
 * Balance guarantee:
 * Between the free Starter Hatch and the top-tier Royal Emperor (120,000 Coins),
 * the maximum performance delta is strictly capped at:
 *   - Top Speed:    +8.0%  (1.000 -> 1.080)
 *   - Acceleration: +10.0% (1.000 -> 1.100)
 *   - Handling:     +10.0% (1.000 -> 1.100)
 * Driver line, drifting, and nitro timing always decide the race.
 */

export type KartCarId =
  | 'starter_hatch'
  | 'street_runner'
  | 'drift_spyder'
  | 'thunder_gt'
  | 'phantom_coupe'
  | 'royal_emperor';

export type KartCarBodyStyle =
  | 'hatch'
  | 'tuner'
  | 'spyder'
  | 'gt'
  | 'coupe'
  | 'hyper';

export interface KartCarSpec {
  id: KartCarId;
  name: string;
  tierLabel: string;
  priceCoins: number;
  defaultOwned: boolean;
  bodyStyle: KartCarBodyStyle;
  defaultPaintId: KartPaintId;
  /** Multiplicative stat factor relative to Starter Hatch (max 1.08) */
  topSpeedMul: number;
  /** Multiplicative stat factor relative to Starter Hatch (max 1.10) */
  accelMul: number;
  /** Multiplicative stat factor relative to Starter Hatch (max 1.10) */
  handlingMul: number;
  /** Display top speed in km/h for showroom card */
  displayTopSpeedKmh: number;
  /** Optional Draco GLB model path checked before procedural fallback */
  glbPath: string;
  tagline: string;
}

export type KartPaintId =
  | 'crimson_velocity'
  | 'midnight_cobalt'
  | 'sunburst_amber'
  | 'emerald_viper'
  | 'obsidian_carbon'
  | 'pearl_ivory'
  | 'royal_violet'
  | 'copper_sunset';

export interface KartPaintSpec {
  id: KartPaintId;
  name: string;
  hex: string;
  accentHex: string;
  metalness: number;
  roughness: number;
  clearcoat: number;
  priceCoins: number;
  defaultOwned: boolean;
}

export const KART_PAINT_PRICE_COINS = 500;

export const KART_PAINT_CATALOG: readonly KartPaintSpec[] = [
  {
    id: 'crimson_velocity',
    name: 'Crimson Velocity',
    hex: '#D62828',
    accentHex: '#FCA5A5',
    metalness: 0.62,
    roughness: 0.22,
    clearcoat: 1.0,
    priceCoins: 0,
    defaultOwned: true,
  },
  {
    id: 'midnight_cobalt',
    name: 'Midnight Cobalt',
    hex: '#1D5BFF',
    accentHex: '#7DD3FC',
    metalness: 0.72,
    roughness: 0.2,
    clearcoat: 1.0,
    priceCoins: KART_PAINT_PRICE_COINS,
    defaultOwned: false,
  },
  {
    id: 'sunburst_amber',
    name: 'Sunburst Amber',
    hex: '#F59E0B',
    accentHex: '#FEF08A',
    metalness: 0.68,
    roughness: 0.22,
    clearcoat: 1.0,
    priceCoins: KART_PAINT_PRICE_COINS,
    defaultOwned: false,
  },
  {
    id: 'emerald_viper',
    name: 'Emerald Viper',
    hex: '#059669',
    accentHex: '#6EE7B7',
    metalness: 0.66,
    roughness: 0.21,
    clearcoat: 1.0,
    priceCoins: KART_PAINT_PRICE_COINS,
    defaultOwned: false,
  },
  {
    id: 'obsidian_carbon',
    name: 'Obsidian Stealth',
    hex: '#1F2532',
    accentHex: '#94A3B8',
    metalness: 0.78,
    roughness: 0.28,
    clearcoat: 0.85,
    priceCoins: KART_PAINT_PRICE_COINS,
    defaultOwned: false,
  },
  {
    id: 'pearl_ivory',
    name: 'Pearl Ivory',
    hex: '#EEF2F7',
    accentHex: '#38B6FF',
    metalness: 0.45,
    roughness: 0.18,
    clearcoat: 1.0,
    priceCoins: KART_PAINT_PRICE_COINS,
    defaultOwned: false,
  },
  {
    id: 'royal_violet',
    name: 'Royal Amethyst',
    hex: '#6D28D9',
    accentHex: '#DDD6FE',
    metalness: 0.74,
    roughness: 0.2,
    clearcoat: 1.0,
    priceCoins: KART_PAINT_PRICE_COINS,
    defaultOwned: false,
  },
  {
    id: 'copper_sunset',
    name: 'Copper Sunset',
    hex: '#C2410C',
    accentHex: '#FDBA74',
    metalness: 0.76,
    roughness: 0.22,
    clearcoat: 1.0,
    priceCoins: KART_PAINT_PRICE_COINS,
    defaultOwned: false,
  },
] as const;

export const KART_CAR_CATALOG: readonly KartCarSpec[] = [
  {
    id: 'starter_hatch',
    name: 'Starter Hatch',
    tierLabel: 'Street Class',
    priceCoins: 0,
    defaultOwned: true,
    bodyStyle: 'hatch',
    defaultPaintId: 'crimson_velocity',
    topSpeedMul: 1.0,
    accelMul: 1.0,
    handlingMul: 1.0,
    displayTopSpeedKmh: 210,
    glbPath: '/assets/models/cars/starter_hatch.glb',
    tagline: 'Nimble hot-hatch tuned for clean cornering and reliable city laps.',
  },
  {
    id: 'street_runner',
    name: 'Street Runner',
    tierLabel: 'Sport Class',
    priceCoins: 3000,
    defaultOwned: false,
    bodyStyle: 'tuner',
    defaultPaintId: 'midnight_cobalt',
    topSpeedMul: 1.018,
    accelMul: 1.022,
    handlingMul: 1.022,
    displayTopSpeedKmh: 214,
    glbPath: '/assets/models/cars/street_runner.glb',
    tagline: 'Turbocharged street coupe with sharper turn-in and sport aero.',
  },
  {
    id: 'drift_spyder',
    name: 'Drift Spyder',
    tierLabel: 'Drift Class',
    priceCoins: 8000,
    defaultOwned: false,
    bodyStyle: 'spyder',
    defaultPaintId: 'sunburst_amber',
    topSpeedMul: 1.035,
    accelMul: 1.045,
    handlingMul: 1.05,
    displayTopSpeedKmh: 217,
    glbPath: '/assets/models/cars/drift_spyder.glb',
    tagline: 'Low-slung roadster crafted for smooth high-angle corner drifts.',
  },
  {
    id: 'thunder_gt',
    name: 'Thunder GT',
    tierLabel: 'Grand Tourer',
    priceCoins: 20000,
    defaultOwned: false,
    bodyStyle: 'gt',
    defaultPaintId: 'emerald_viper',
    topSpeedMul: 1.052,
    accelMul: 1.064,
    handlingMul: 1.065,
    displayTopSpeedKmh: 221,
    glbPath: '/assets/models/cars/thunder_gt.glb',
    tagline: 'Wide-track grand tourer with twin-turbo pull out of chicanes.',
  },
  {
    id: 'phantom_coupe',
    name: 'Phantom Coupe',
    tierLabel: 'Super Class',
    priceCoins: 50000,
    defaultOwned: false,
    bodyStyle: 'coupe',
    defaultPaintId: 'obsidian_carbon',
    topSpeedMul: 1.068,
    accelMul: 1.084,
    handlingMul: 1.084,
    displayTopSpeedKmh: 224,
    glbPath: '/assets/models/cars/phantom_coupe.glb',
    tagline: 'Sculpted carbon aero super-coupe built for razor-edge braking.',
  },
  {
    id: 'royal_emperor',
    name: 'Royal Emperor',
    tierLabel: 'Hyper Flagship',
    priceCoins: 120000,
    defaultOwned: false,
    bodyStyle: 'hyper',
    defaultPaintId: 'copper_sunset',
    topSpeedMul: 1.08,
    accelMul: 1.1,
    handlingMul: 1.1,
    displayTopSpeedKmh: 227,
    glbPath: '/assets/models/cars/royal_emperor.glb',
    tagline: 'Flagship longtail hypercar with balanced +8% speed & +10% response.',
  },
] as const;

export const KART_CAR_MAP: Record<KartCarId, KartCarSpec> = KART_CAR_CATALOG.reduce(
  (acc, car) => {
    acc[car.id] = car;
    return acc;
  },
  {} as Record<KartCarId, KartCarSpec>
);

export const KART_PAINT_MAP: Record<KartPaintId, KartPaintSpec> = KART_PAINT_CATALOG.reduce(
  (acc, paint) => {
    acc[paint.id] = paint;
    return acc;
  },
  {} as Record<KartPaintId, KartPaintSpec>
);

export function getKartCarSpec(carId: string | null | undefined): KartCarSpec {
  if (carId && carId in KART_CAR_MAP) {
    return KART_CAR_MAP[carId as KartCarId];
  }
  return KART_CAR_MAP.starter_hatch;
}

export function getKartPaintSpec(paintId: string | null | undefined): KartPaintSpec {
  if (paintId && paintId in KART_PAINT_MAP) {
    return KART_PAINT_MAP[paintId as KartPaintId];
  }
  return KART_PAINT_MAP.crimson_velocity;
}

export interface UserKartGarageView {
  ownedCarIds: KartCarId[];
  ownedPaintIds: KartPaintId[];
  selectedCarId: KartCarId;
  selectedPaintId: KartPaintId;
  selectedPaintByCar: Partial<Record<KartCarId, KartPaintId>>;
  updatedAt: string;
}

export interface RaceCarSelection {
  carId: KartCarId;
  paintId: KartPaintId;
}
