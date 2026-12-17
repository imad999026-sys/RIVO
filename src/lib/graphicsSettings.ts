import { useEffect, useState } from 'react';
import { logDebugError } from './debugLog';

export type GraphicsQualityTier = 'low' | 'medium' | 'high' | 'ultra';
export type GraphicsQualityPreference = 'auto' | GraphicsQualityTier;

export interface GraphicsQualityCaps {
  tier: GraphicsQualityTier;
  maxDpr: number;
  maxTextureSize: number;
  shadowMapSize: number;
  shadows: boolean;
  antialias: boolean;
  bloom: boolean;
  anisotropy: number;
  particles: 'low' | 'medium' | 'high' | 'ultra';
  highGraphicsUi: boolean;
  targetFps: number;
  maxDrawCalls: number;
}

const LOW_GRAPHICS_KEY = 'rivo_low_graphics_v1';
const QUALITY_PREF_KEY = 'rivo_graphics_quality_pref_v1';
const ACTIVE_3D_SESSION_KEY = 'rivo_3d_active_session_v1';
const GPU_BENCH_SESSION_KEY = 'rivo_gpu_frame_ms_v1';

const listeners = new Set<() => void>();

let cachedPreference: GraphicsQualityPreference | null = null;
let cachedMeasuredFrameMs: number | null = null;
let gpuProbeInFlight: Promise<number | null> | null = null;
let active3DSceneCount = 0;
let crashLoopCheckedThisBoot = false;
let crashLoopTriggeredThisBoot = false;

function notifyAll(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  }
}

export function stepDownQualityTier(tier: GraphicsQualityTier): GraphicsQualityTier | null {
  if (tier === 'ultra') return 'high';
  if (tier === 'high') return 'medium';
  if (tier === 'medium') return 'low';
  return null;
}

export function getQualityCaps(tier: GraphicsQualityTier): GraphicsQualityCaps {
  if (tier === 'low') {
    return {
      tier: 'low',
      maxDpr: 1.25,
      maxTextureSize: 1024,
      shadowMapSize: 512,
      shadows: false,
      antialias: false,
      bloom: false,
      anisotropy: 2,
      particles: 'low',
      highGraphicsUi: false,
      targetFps: 30,
      maxDrawCalls: 50,
    };
  }
  if (tier === 'medium') {
    return {
      tier: 'medium',
      maxDpr: 1.5,
      maxTextureSize: 1024,
      shadowMapSize: 1024,
      shadows: true,
      antialias: true,
      bloom: false,
      anisotropy: 8,
      particles: 'medium',
      highGraphicsUi: false,
      targetFps: 45,
      maxDrawCalls: 54,
    };
  }
  if (tier === 'high') {
    return {
      tier: 'high',
      maxDpr: 2,
      maxTextureSize: 2048,
      shadowMapSize: 1024,
      shadows: true,
      antialias: true,
      bloom: true,
      anisotropy: 8,
      particles: 'high',
      highGraphicsUi: true,
      targetFps: 60,
      maxDrawCalls: 68,
    };
  }
  return {
    tier: 'ultra',
    maxDpr: 2.25,
    maxTextureSize: 2048,
    shadowMapSize: 2048,
    shadows: true,
    antialias: true,
    bloom: true,
    anisotropy: 16,
    particles: 'ultra',
    highGraphicsUi: true,
    targetFps: 60,
    maxDrawCalls: 92,
  };
}

export function getDeviceHardwareProfile(): {
  deviceMemory: number | null;
  hardwareConcurrency: number | null;
  measuredFrameMs: number | null;
} {
  if (typeof navigator === 'undefined') {
    return { deviceMemory: null, hardwareConcurrency: null, measuredFrameMs: cachedMeasuredFrameMs };
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  const deviceMemory =
    typeof nav.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory)
      ? nav.deviceMemory
      : null;
  const hardwareConcurrency =
    typeof nav.hardwareConcurrency === 'number' && Number.isFinite(nav.hardwareConcurrency)
      ? nav.hardwareConcurrency
      : null;

  if (cachedMeasuredFrameMs === null && typeof window !== 'undefined') {
    try {
      const saved = window.sessionStorage.getItem(GPU_BENCH_SESSION_KEY);
      if (saved) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed) && parsed > 0) {
          cachedMeasuredFrameMs = parsed;
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  return {
    deviceMemory,
    hardwareConcurrency,
    measuredFrameMs: cachedMeasuredFrameMs,
  };
}

export function isUltraSupportedByDevice(): boolean {
  const { deviceMemory, hardwareConcurrency, measuredFrameMs } = getDeviceHardwareProfile();
  if (measuredFrameMs !== null && measuredFrameMs > 19.5) return false;
  if (deviceMemory !== null && deviceMemory <= 4) return false;
  if (hardwareConcurrency !== null && hardwareConcurrency <= 4) return false;
  return true;
}

/**
 * Device-aware quality tier detection:
 * - deviceMemory <= 4 OR average frame time > 22ms => 'low'
 * - deviceMemory <= 6 (or hardwareConcurrency <= 6 when deviceMemory is unavailable) => 'medium'
 * - high-spec (deviceMemory >= 8, hardwareConcurrency >= 8, measuredFrameMs <= 14ms) => 'ultra'
 * - otherwise => 'high'
 */
export function detectAutoGraphicsQuality(): GraphicsQualityTier {
  const { deviceMemory, hardwareConcurrency, measuredFrameMs } = getDeviceHardwareProfile();

  if (measuredFrameMs !== null && measuredFrameMs > 22) {
    return 'low';
  }
  if (deviceMemory !== null) {
    if (deviceMemory <= 4) return 'low';
    if (deviceMemory <= 6) return 'medium';
    if (
      deviceMemory >= 8 &&
      (hardwareConcurrency === null || hardwareConcurrency >= 8) &&
      measuredFrameMs !== null &&
      measuredFrameMs <= 14.5
    ) {
      return 'ultra';
    }
    return 'high';
  }
  if (hardwareConcurrency !== null) {
    if (hardwareConcurrency <= 4) return 'low';
    if (hardwareConcurrency <= 6) return 'medium';
  }
  return 'high';
}

export function getGraphicsPreference(): GraphicsQualityPreference {
  if (cachedPreference !== null) return cachedPreference;
  try {
    if (typeof window === 'undefined') return 'auto';
    const stored = window.localStorage.getItem(QUALITY_PREF_KEY);
    if (
      stored === 'auto' ||
      stored === 'low' ||
      stored === 'medium' ||
      stored === 'high' ||
      stored === 'ultra'
    ) {
      cachedPreference = stored;
      return cachedPreference;
    }
    // Migrate legacy boolean key if user previously enabled Low graphics mode
    const legacyLow = window.localStorage.getItem(LOW_GRAPHICS_KEY);
    if (legacyLow === '1') {
      cachedPreference = 'low';
      return 'low';
    }
    cachedPreference = 'auto';
    return 'auto';
  } catch {
    cachedPreference = 'auto';
    return 'auto';
  }
}

export function getEffectiveGraphicsQuality(): GraphicsQualityTier {
  const pref = getGraphicsPreference();
  if (pref === 'auto') {
    return detectAutoGraphicsQuality();
  }
  if (pref === 'ultra' && !isUltraSupportedByDevice()) {
    // Device capability guard: protect low-RAM/slow GPUs from Ultra crashes
    return 'high';
  }
  return pref;
}

export function setGraphicsPreference(pref: GraphicsQualityPreference): void {
  cachedPreference = pref;
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(QUALITY_PREF_KEY, pref);
      window.localStorage.setItem(LOW_GRAPHICS_KEY, pref === 'low' ? '1' : '0');
    }
  } catch {
    // ignore storage quota errors
  }
  notifyAll();
}

/**
 * Quick 1-second GPU / rAF frame-time test executed lazily ONLY when a 3D scene opens
 * in 'auto' mode (never at app startup). If average frame time > 22ms, drops auto quality to Low.
 */
export function runGpuFrameTimeProbe(durationMs = 1000): Promise<number | null> {
  if (typeof window === 'undefined' || typeof performance === 'undefined') {
    return Promise.resolve(null);
  }
  if (cachedMeasuredFrameMs !== null) {
    return Promise.resolve(cachedMeasuredFrameMs);
  }
  if (gpuProbeInFlight) {
    return gpuProbeInFlight;
  }

  gpuProbeInFlight = new Promise<number | null>((resolve) => {
    const startedAt = performance.now();
    let lastTs = startedAt;
    let totalDelta = 0;
    let frames = 0;
    let rafId = 0;
    let done = false;

    const finish = () => {
      if (done) return;
      done = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      const avgMs = frames > 0 ? Math.round((totalDelta / frames) * 10) / 10 : 16.7;
      cachedMeasuredFrameMs = avgMs;
      try {
        window.sessionStorage.setItem(GPU_BENCH_SESSION_KEY, String(avgMs));
      } catch {
        // ignore
      }
      const prevEffective = getEffectiveGraphicsQuality();
      if (avgMs > 22) {
        logDebugError({
          screen: 'Perf/Graphics',
          message: `GPU 1s probe avg=${avgMs}ms (>22ms) -> Auto quality set to Low`,
        });
      }
      if (prevEffective !== getEffectiveGraphicsQuality() || avgMs > 22) {
        notifyAll();
      }
      gpuProbeInFlight = null;
      resolve(avgMs);
    };

    const safetyTimeout = window.setTimeout(finish, durationMs + 350);

    const step = (ts: number) => {
      if (done) return;
      const dt = ts - lastTs;
      lastTs = ts;
      if (dt > 0 && dt < 250) {
        totalDelta += dt;
        frames += 1;
      }
      if (ts - startedAt >= durationMs) {
        window.clearTimeout(safetyTimeout);
        finish();
        return;
      }
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
  });

  return gpuProbeInFlight;
}

/**
 * Logs performance.memory (when available in Chrome/Android) + optional WebGL draw call metrics
 * to the app's Debug Log for crash-proofing diagnostics.
 */
export function logPerformanceSnapshot(tag: string, extra?: string): void {
  if (typeof window === 'undefined' || typeof performance === 'undefined') return;
  try {
    const perfWithMem = performance as Performance & {
      memory?: {
        usedJSHeapSize: number;
        totalJSHeapSize: number;
        jsHeapSizeLimit: number;
      };
    };
    const parts: string[] = [tag];
    if (perfWithMem.memory) {
      const usedMb = (perfWithMem.memory.usedJSHeapSize / (1024 * 1024)).toFixed(1);
      const totalMb = (perfWithMem.memory.totalJSHeapSize / (1024 * 1024)).toFixed(1);
      const limitMb = (perfWithMem.memory.jsHeapSizeLimit / (1024 * 1024)).toFixed(0);
      parts.push(`heap=${usedMb}/${totalMb}MB (limit ${limitMb}MB)`);
    }
    if (extra) {
      parts.push(extra);
    }
    logDebugError({
      screen: 'Perf/WebGL',
      message: parts.join(' · '),
    });
  } catch {
    // never fail app flow during telemetry logging
  }
}

/**
 * CRASH LOOP GUARD:
 * - Called when any 3D WebGL scene mounts; sets a flag in localStorage.
 * - Cleared when all active 3D scenes exit cleanly (or on pagehide).
 * - If the app starts and finds the flag still set, the previous session crashed:
 *   automatically switches to Low quality and signals App to show the recovery toast.
 */
export function mark3DSceneStarted(sceneName: string): void {
  active3DSceneCount += 1;
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(
        ACTIVE_3D_SESSION_KEY,
        JSON.stringify({ scene: sceneName, startedAt: Date.now() })
      );
    }
  } catch {
    // ignore storage errors
  }
  logPerformanceSnapshot(`3D mount (${sceneName})`, `quality=${getEffectiveGraphicsQuality()}`);
}

export function mark3DSceneExitedCleanly(sceneName: string, extra?: string): void {
  active3DSceneCount = Math.max(0, active3DSceneCount - 1);
  if (active3DSceneCount === 0) {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(ACTIVE_3D_SESSION_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }
  logPerformanceSnapshot(`3D clean exit (${sceneName})`, extra);
}

export function consumeCrashLoopRecovery(): boolean {
  if (crashLoopCheckedThisBoot) {
    return crashLoopTriggeredThisBoot;
  }
  crashLoopCheckedThisBoot = true;
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(ACTIVE_3D_SESSION_KEY);
    if (raw) {
      window.localStorage.removeItem(ACTIVE_3D_SESSION_KEY);
      setGraphicsPreference('low');
      crashLoopTriggeredThisBoot = true;
      logDebugError({
        screen: 'CrashLoopGuard',
        message: `Previous 3D session did not exit cleanly (${raw}). Switched graphics quality to Low.`,
      });
      return true;
    }
  } catch {
    // ignore storage errors
  }
  return false;
}

export function subscribeGraphicsQuality(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useGraphicsQuality(): {
  preference: GraphicsQualityPreference;
  effectiveQuality: GraphicsQualityTier;
  caps: GraphicsQualityCaps;
  setPreference: (pref: GraphicsQualityPreference) => void;
} {
  const [preference, setPrefState] = useState<GraphicsQualityPreference>(() =>
    getGraphicsPreference()
  );
  const [effectiveQuality, setEffectiveState] = useState<GraphicsQualityTier>(() =>
    getEffectiveGraphicsQuality()
  );

  useEffect(() => {
    const sync = () => {
      setPrefState(getGraphicsPreference());
      setEffectiveState(getEffectiveGraphicsQuality());
    };
    sync();
    return subscribeGraphicsQuality(sync);
  }, []);

  return {
    preference,
    effectiveQuality,
    caps: getQualityCaps(effectiveQuality),
    setPreference: setGraphicsPreference,
  };
}

// ============================================================================
// Backward-compatible Low Graphics helpers (used by Gift/Frame animations)
// ============================================================================

export function getLowGraphicsMode(): boolean {
  return getEffectiveGraphicsQuality() === 'low';
}

export function setLowGraphicsMode(enabled: boolean): void {
  setGraphicsPreference(enabled ? 'low' : 'auto');
}

export function subscribeLowGraphicsMode(listener: () => void): () => void {
  return subscribeGraphicsQuality(listener);
}

export function useLowGraphicsMode(): [boolean, (enabled: boolean) => void] {
  const [lowGraphics, setState] = useState<boolean>(() => getLowGraphicsMode());

  useEffect(() => {
    setState(getLowGraphicsMode());
    return subscribeGraphicsQuality(() => {
      setState(getLowGraphicsMode());
    });
  }, []);

  return [lowGraphics, setLowGraphicsMode];
}
