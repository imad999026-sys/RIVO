/**
 * RIVO VIP Badge Per-Level Plate Calibration Config (Single Source of Truth)
 *
 * Fine-tunes the metallic level plate drawn on the lower edge of each VIP badge
 * (levels 1–15). Values are normalized to badge size:
 * - offsetX: horizontal shift (-0.25 .. 0.25 of badge width)
 * - offsetY: vertical shift (-0.25 .. 0.25 of badge height; positive moves down)
 * - scale: plate scale multiplier (0.60 .. 1.50)
 *
 * Live developer overrides from Settings > Developer > "VIP badge calibration"
 * are stored in localStorage and broadcast immediately to every <VipBadge />.
 */

export interface VipBadgeCalibrationEntry {
  level: number;
  offsetX: number;
  offsetY: number;
  scale: number;
}

export const VIP_BADGE_LEVELS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
] as const;

export const DEFAULT_VIP_BADGE_CALIBRATION: Record<number, VipBadgeCalibrationEntry> = {
  1: { level: 1, offsetX: 0, offsetY: 0.04, scale: 1 },
  2: { level: 2, offsetX: 0, offsetY: 0.04, scale: 1 },
  3: { level: 3, offsetX: 0, offsetY: 0.04, scale: 1 },
  4: { level: 4, offsetX: 0, offsetY: 0.04, scale: 1 },
  5: { level: 5, offsetX: 0, offsetY: 0.04, scale: 1 },
  6: { level: 6, offsetX: 0, offsetY: 0.04, scale: 1 },
  7: { level: 7, offsetX: 0, offsetY: 0.04, scale: 1 },
  8: { level: 8, offsetX: 0, offsetY: 0.04, scale: 1 },
  9: { level: 9, offsetX: 0, offsetY: 0.04, scale: 1 },
  10: { level: 10, offsetX: 0, offsetY: 0.04, scale: 1 },
  11: { level: 11, offsetX: 0, offsetY: 0.04, scale: 1 },
  12: { level: 12, offsetX: 0, offsetY: 0.04, scale: 1 },
  13: { level: 13, offsetX: 0, offsetY: 0.04, scale: 1 },
  14: { level: 14, offsetX: 0, offsetY: 0.04, scale: 1 },
  15: { level: 15, offsetX: 0, offsetY: 0.04, scale: 1 },
};

const DEV_VIP_OVERRIDES_KEY = 'rivo_dev_vip_badge_calibration_v1';
const listeners = new Set<() => void>();
let cachedOverrides: Record<number, VipBadgeCalibrationEntry> | null = null;

function readDevOverrides(): Record<number, VipBadgeCalibrationEntry> {
  if (cachedOverrides) return cachedOverrides;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(DEV_VIP_OVERRIDES_KEY);
    if (!raw) {
      cachedOverrides = {};
      return cachedOverrides;
    }
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      const normalized: Record<number, VipBadgeCalibrationEntry> = {};
      for (const [k, v] of Object.entries(parsed)) {
        const lvl = Number(k);
        if (lvl >= 1 && lvl <= 15 && v && typeof v === 'object') {
          const item = v as Partial<VipBadgeCalibrationEntry>;
          normalized[lvl] = {
            level: lvl,
            offsetX: Number(item.offsetX) || 0,
            offsetY: Number(item.offsetY) || 0,
            scale: Math.max(0.6, Math.min(1.5, Number(item.scale) || 1)),
          };
        }
      }
      cachedOverrides = normalized;
      return cachedOverrides;
    }
  } catch {
    // ignore storage errors
  }
  cachedOverrides = {};
  return cachedOverrides;
}

function notify() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
}

export function subscribeVipBadgeCalibration(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getEffectiveVipBadgeCalibration(level: number): VipBadgeCalibrationEntry {
  const clamped = Math.max(1, Math.min(15, Math.floor(level || 1)));
  const dev = readDevOverrides()[clamped];
  if (dev) return dev;
  return (
    DEFAULT_VIP_BADGE_CALIBRATION[clamped] || {
      level: clamped,
      offsetX: 0,
      offsetY: 0.04,
      scale: 1,
    }
  );
}

export function getAllEffectiveVipBadgeCalibrations(): Record<number, VipBadgeCalibrationEntry> {
  const out: Record<number, VipBadgeCalibrationEntry> = {};
  for (const lvl of VIP_BADGE_LEVELS) {
    out[lvl] = getEffectiveVipBadgeCalibration(lvl);
  }
  return out;
}

export function getDevVipBadgeOverrides(): Record<number, VipBadgeCalibrationEntry> {
  return { ...readDevOverrides() };
}

export function setDevVipBadgeCalibrationOverride(entry: VipBadgeCalibrationEntry): void {
  const clamped = Math.max(1, Math.min(15, Math.floor(entry.level || 1)));
  const clean: VipBadgeCalibrationEntry = {
    level: clamped,
    offsetX: Math.max(-0.25, Math.min(0.25, Number(entry.offsetX) || 0)),
    offsetY: Math.max(-0.25, Math.min(0.25, Number(entry.offsetY) || 0)),
    scale: Math.max(0.6, Math.min(1.5, Number(entry.scale) || 1)),
  };
  cachedOverrides = { ...readDevOverrides(), [clamped]: clean };
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(DEV_VIP_OVERRIDES_KEY, JSON.stringify(cachedOverrides));
    }
  } catch {
    // ignore
  }
  notify();
}

export function clearDevVipBadgeCalibrationOverride(level?: number): void {
  if (typeof level !== 'number') {
    cachedOverrides = {};
  } else {
    const next = { ...readDevOverrides() };
    delete next[level];
    cachedOverrides = next;
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(DEV_VIP_OVERRIDES_KEY, JSON.stringify(cachedOverrides));
    }
  } catch {
    // ignore
  }
  notify();
}
