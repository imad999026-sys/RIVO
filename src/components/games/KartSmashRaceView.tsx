import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Flame,
  Gauge,
  RotateCcw,
  Sparkles,
  Trophy,
  Volume2,
} from 'lucide-react';
import {
  KART_POWERUP_CATALOG,
  KART_TRACK_CATALOG,
  type KartPowerupType,
  type PaidPrizePayoutEntry,
} from '../../config/gamesConfig';
import {
  getKartCarSpec,
  type KartCarId,
  type KartPaintId,
} from '../../config/kartGarageConfig';
import {
  KART_RACE_TOTAL_LAPS,
  KART_TRACK_BOUNDS,
  KART_TRACK_SAMPLES,
} from '../../config/kartTrackConfig';
import { apiRequest, rivoSocket } from '../../lib/api';
import { useGraphicsQuality } from '../../lib/graphicsSettings';
import { triggerHaptic } from '../../lib/sound';
import { setCarGlbManifest } from '../../game3d/racing/carModels';
import {
  mountKartRaceEngine,
  type KartLiveHudSnapshot,
  type KartRaceController,
  type KartRaceInitialRacer,
  type KartServerSnapshot,
} from '../../game3d/racing/raceEngine';
import {
  mountKartPodiumScene,
  type PodiumCarEntry,
} from '../../game3d/racing/podiumScene';
import { CoinIcon } from '../CoinIcon';

export interface KartRaceRoomStateView {
  trackId?: string;
  phase: 'COUNTDOWN' | 'RACING' | 'FINISHED';
  totalLaps: number;
  countdownEndsAtMs: number;
  raceStartedAtMs: number;
  firstFinishAtMs: number | null;
  finishGraceMs: number;
  itemBoxes?: { id: string; x: number; z: number; readyAtMs: number }[];
  lastItemEvent?: { seq: number; uid: string; username: string; item: KartPowerupType; atMs: number } | null;
  racers: Record<
    string,
    {
      uid: string;
      username: string;
      isBot: boolean;
      carId: KartCarId;
      paintId: KartPaintId;
      slotIndex: number;
      x: number;
      z: number;
      yaw: number;
      speed: number;
      steer: number;
      drifting: boolean;
      nitroActive: boolean;
      heldItem?: KartPowerupType | null;
      lap: number;
      nextCheckpoint: number;
      totalProgress: number;
      finishedAtMs: number | null;
      finishRank: number | null;
    }
  >;
  finishOrder: string[];
  liveOrder: string[];
}

interface KartSmashRaceViewProps {
  roomId: string;
  mode: 'FREE' | 'PAID';
  myUid: string;
  kartRace: KartRaceRoomStateView;
  isFinished: boolean;
  speakingUids: string[];
  prizeCoins: number;
  payouts?: PaidPrizePayoutEntry[];
  xpAwarded?: number;
  busy?: boolean;
  onAction?: (action: string, payload?: Record<string, unknown>) => Promise<void> | void;
  onPlayAgain: () => void;
  onExit: () => void;
}

function formatOrdinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

function formatRaceTime(ms: number | null | undefined, startMs: number): string {
  if (!ms || ms <= startMs) return 'Finished';
  const sec = (ms - startMs) / 1000;
  const mins = Math.floor(sec / 60);
  const rem = (sec - mins * 60).toFixed(2).padStart(5, '0');
  return `${mins}:${rem}`;
}

// Precompute static SVG path for the closed city circuit minimap
const MINIMAP_PATH_D = (() => {
  const b = KART_TRACK_BOUNDS;
  const parts: string[] = [];
  for (let i = 0; i < KART_TRACK_SAMPLES.length; i += 4) {
    const s = KART_TRACK_SAMPLES[i];
    const nx = ((s.x - b.minX) / b.width) * 100;
    const ny = ((s.z - b.minZ) / b.height) * 100;
    parts.push(`${i === 0 ? 'M' : 'L'}${nx.toFixed(1)},${ny.toFixed(1)}`);
  }
  parts.push('Z');
  return parts.join(' ');
})();

function Podium3DCanvas({
  entries,
  qualityTier,
}: {
  entries: PodiumCarEntry[];
  qualityTier: 'low' | 'medium' | 'high' | 'ultra';
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const host = hostRef.current;
    if (!host || entries.length === 0) return;
    const ctrl = mountKartPodiumScene({ container: host, entries, qualityTier });
    return () => ctrl.dispose();
  }, [entries, qualityTier]);

  return <div ref={hostRef} className="absolute inset-0 w-full h-full" />;
}

export default function KartSmashRaceView({
  roomId,
  mode,
  myUid,
  kartRace,
  isFinished,
  speakingUids,
  prizeCoins,
  payouts,
  xpAwarded,
  busy = false,
  onAction,
  onPlayAgain,
  onExit,
}: KartSmashRaceViewProps) {
  const { effectiveQuality: quality, setPreference: setQuality } = useGraphicsQuality();
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<KartRaceController | null>(null);
  const lastItemSeqRef = useRef<number>(0);

  const [autoGas, setAutoGas] = useState(true);
  const [contextLost, setContextLost] = useState(false);
  const [remountKey, setRemountKey] = useState(0);
  const [qualityNotice, setQualityNotice] = useState<string | null>(null);
  const [itemAlert, setItemAlert] = useState<string | null>(null);
  const [showPodium, setShowPodium] = useState(isFinished);

  const trackTheme = useMemo(
    () => KART_TRACK_CATALOG.find((t) => t.id === (kartRace.trackId || 'golden_circuit')) || KART_TRACK_CATALOG[0],
    [kartRace.trackId]
  );

  const [hud, setHud] = useState<KartLiveHudSnapshot>(() => ({
    phase: kartRace.phase,
    countdownNumber: kartRace.phase === 'COUNTDOWN' ? 3 : 0,
    speedKmh: 0,
    lap: 1,
    totalLaps: kartRace.totalLaps || KART_RACE_TOTAL_LAPS,
    position: 1,
    totalRacers: Object.keys(kartRace.racers).length || 2,
    nitroPct: 45,
    nitroActive: false,
    heldItem: null,
    turboActive: false,
    shieldActive: false,
    slowedActive: false,
    drifting: false,
    localFinished: false,
    minimapRacers: [],
  }));

  // Fetch optional GLB manifest once (zero 404 guarantee)
  useEffect(() => {
    void apiRequest<{ glbManifest?: Partial<Record<KartCarId, boolean>> }>(
      '/api/kart-garage/model-manifest'
    )
      .then((res) => {
        if (res.glbManifest) setCarGlbManifest(res.glbManifest);
      })
      .catch(() => {});
  }, []);

  // Show finish camera for 2 seconds before sliding in the 3D Top-3 Podium screen
  useEffect(() => {
    if (!isFinished) {
      setShowPodium(false);
      return;
    }
    const timer = window.setTimeout(() => setShowPodium(true), 1600);
    return () => window.clearTimeout(timer);
  }, [isFinished]);

  const initialRacers = useMemo<KartRaceInitialRacer[]>(() => {
    return Object.values(kartRace.racers).map((r) => ({
      uid: r.uid,
      username: r.username,
      isBot: r.isBot,
      carId: r.carId,
      paintId: r.paintId,
      x: r.x,
      z: r.z,
      yaw: r.yaw,
      lap: r.lap,
      nextCheckpoint: r.nextCheckpoint,
      finishRank: r.finishRank,
    }));
  }, [roomId, kartRace.raceStartedAtMs]);

  // Mount Three.js Racing Engine & clean up completely on exit
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host || showPodium) return;
    setContextLost(false);

    const ctrl = mountKartRaceEngine({
      container: host,
      myUid,
      trackId: kartRace.trackId || 'golden_circuit',
      initialPhase: kartRace.phase,
      countdownEndsAtMs: kartRace.countdownEndsAtMs,
      racers: initialRacers,
      qualityTier: quality,
      onSendLocalState: (state) => {
        rivoSocket.send({
          type: 'kart:state',
          roomId,
          ...state,
        });
      },
      onHudUpdate: (nextHud) => setHud(nextHud),
      onQualityDowngraded: (nextTier) => {
        setQuality(nextTier);
        setQualityNotice(`Graphics adjusted to ${nextTier.toUpperCase()} for smooth 30+ FPS`);
        window.setTimeout(() => setQualityNotice(null), 3200);
      },
      onContextLost: () => setContextLost(true),
    });

    ctrl.setControls({ autoGas });
    engineRef.current = ctrl;

    return () => {
      ctrl.dispose();
      engineRef.current = null;
    };
  }, [roomId, remountKey, showPodium, initialRacers]);

  // Propagate runtime quality & autoGas changes without remounting WebGL
  useEffect(() => {
    engineRef.current?.setQualityTier(quality);
  }, [quality]);

  useEffect(() => {
    engineRef.current?.setControls({ autoGas });
  }, [autoGas]);

  // Subscribe to 15 Hz server race snapshots over WebSocket
  useEffect(() => {
    const unsub = rivoSocket.subscribe((msg: any) => {
      if (msg?.type === 'kart:snapshot' && msg.roomId === roomId) {
        engineRef.current?.applyServerSnapshot(msg as KartServerSnapshot);
        const ev = (msg as KartServerSnapshot).lastItemEvent;
        if (ev && ev.seq > lastItemSeqRef.current) {
          lastItemSeqRef.current = ev.seq;
          const spec = KART_POWERUP_CATALOG[ev.item];
          setItemAlert(`${ev.username} activated ${spec?.name || ev.item}!`);
          window.setTimeout(() => setItemAlert(null), 2600);
        }
      }
    });
    return unsub;
  }, [roomId]);

  // Desktop keyboard controls (WASD / Arrow keys, Space = Drift, Shift = Nitro)
  useEffect(() => {
    const keys = new Set<string>();
    const syncKeys = () => {
      const left = keys.has('ArrowLeft') || keys.has('KeyA');
      const right = keys.has('ArrowRight') || keys.has('KeyD');
      const gas = keys.has('ArrowUp') || keys.has('KeyW');
      const brake = keys.has('ArrowDown') || keys.has('KeyS');
      const drift = keys.has('Space');
      const nitro = keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyN');
      engineRef.current?.setControls({
        steer: (right ? 1 : 0) - (left ? 1 : 0),
        gas,
        brake,
        drift,
        nitro,
      });
    };
    const onDown = (e: KeyboardEvent) => {
      if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)
      ) {
        e.preventDefault();
      }
      engineRef.current?.unlockAudio();
      keys.add(e.code);
      syncKeys();
    };
    const onUp = (e: KeyboardEvent) => {
      keys.delete(e.code);
      syncKeys();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  // Touch steering pad pointer drag handler
  const steerPadRef = useRef<HTMLDivElement | null>(null);
  const updateTouchSteerFromClientX = (clientX: number) => {
    const el = steerPadRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const norm = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    engineRef.current?.setControls({ steer: Math.max(-1, Math.min(1, norm * 1.25)) });
  };

  // Build ordered podium list for the 3D Top-3 Podium screen
  const rankedFinishers = useMemo(() => {
    const order =
      kartRace.finishOrder.length > 0 ? kartRace.finishOrder : kartRace.liveOrder;
    return order
      .map((uid) => kartRace.racers[uid])
      .filter(Boolean);
  }, [kartRace]);

  const podiumCars = useMemo<PodiumCarEntry[]>(() => {
    return rankedFinishers.slice(0, 3).map((r, idx) => ({
      rank: (idx + 1) as 1 | 2 | 3,
      uid: r.uid,
      username: r.username,
      carId: r.carId,
      paintId: r.paintId,
    }));
  }, [rankedFinishers]);

  const activeSpeakerNames = useMemo(() => {
    return speakingUids
      .map((uid) => kartRace.racers[uid]?.username)
      .filter(Boolean)
      .slice(0, 2);
  }, [speakingUids, kartRace.racers]);

  // =========================================================================
  // 3D TOP-3 PODIUM RESULTS SCREEN
  // =========================================================================
  if (showPodium) {
    const winner = rankedFinishers[0];
    const iWon = winner?.uid === myUid;
    return (
      <div className="relative w-full h-full overflow-hidden bg-[#080C15]">
        {/* Full-Bleed 3D Podium with Actual Top-3 Cars */}
        <Podium3DCanvas entries={podiumCars} qualityTier={quality} />

        {/* Top Victory Headline */}
        <div className="pointer-events-none absolute top-2 inset-x-3 z-10 flex items-start justify-between gap-2">
          <div className="px-3 py-2 rounded-xl bg-[#090F1D]/88 border border-[#F5C542]/45">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-[#F5C542]" />
              <p className="text-xs sm:text-sm font-display font-black text-white">
                {iWon
                  ? 'Victory! 1st Place on the Podium'
                  : `${winner?.username || 'Winner'} Takes the Checkered Flag`}
              </p>
            </div>
            <p className="text-[11px] text-[#A5B4C7] mt-0.5">
              {mode === 'PAID'
                ? `Paid Race · ${prizeCoins.toLocaleString()} RIVO Coins Prize Pool (10% fee)`
                : `Friendly Race · +${xpAwarded || 20} XP & Daily Tasks (No Coin Prize)`}
            </p>
          </div>
        </div>

        {/* Bottom Compact Standings + Payout Split + Actions (fits 640x360 cleanly) */}
        <div className="absolute inset-x-2 bottom-2 z-20 flex flex-col sm:flex-row items-stretch sm:items-end justify-between gap-2">
          <div className="rounded-xl bg-[#090F1D]/92 border border-[#24364A] p-2.5 sm:max-w-md w-full space-y-1">
            {rankedFinishers.slice(0, 4).map((r, idx) => {
              const rank = idx + 1;
              const payoutEntry = payouts?.find((p) => p.uid === r.uid);
              const carName = getKartCarSpec(r.carId).name;
              return (
                <div
                  key={r.uid}
                  className="flex items-center justify-between gap-2 text-[11px] px-1"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`font-mono-num font-black w-6 ${
                        rank === 1
                          ? 'text-[#F5C542]'
                          : rank === 2
                            ? 'text-slate-200'
                            : rank === 3
                              ? 'text-amber-500'
                              : 'text-[#8EA0B8]'
                      }`}
                    >
                      {formatOrdinal(rank)}
                    </span>
                    <span className="font-bold text-white truncate">
                      {r.username}
                    </span>
                    <span className="text-[10px] text-[#8EA0B8] hidden sm:inline truncate">
                      · {carName}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 font-mono-num tabular-nums">
                    <span className="text-[10px] text-[#9BB0C9]">
                      {formatRaceTime(r.finishedAtMs, kartRace.raceStartedAtMs)}
                    </span>
                    {mode === 'PAID' && payoutEntry && payoutEntry.coins > 0 && (
                      <span className="inline-flex items-center gap-1 font-black text-[#F5C542]">
                        <CoinIcon size="xs" />
                        <span>+{payoutEntry.coins.toLocaleString()}</span>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
            {mode === 'FREE' && (
              <div className="pt-1 border-t border-[#1D2D44] flex items-center gap-1.5 text-[10px] text-sky-200">
                <Sparkles className="w-3.5 h-3.5 text-[#38B6FF] shrink-0" />
                <span>Friendly race complete — XP and leaderboard stats updated.</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={onPlayAgain}
              className="h-11 px-4 rounded-xl bg-gradient-to-r from-[#F5C542] to-[#F59E0B] text-[#080C14] text-xs font-black cursor-pointer active:scale-95 disabled:opacity-50"
            >
              Race Again
            </button>
            <button
              type="button"
              onClick={onExit}
              className="h-11 px-4 rounded-xl bg-[#131F33] hover:bg-[#1B2D4A] border border-[#2C425E] text-white text-xs font-bold cursor-pointer"
            >
              Exit
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // LIVE GOLDEN-HOUR CITY CIRCUIT RACING VIEW
  // =========================================================================
  return (
    <div
      className="relative w-full h-full overflow-hidden bg-[#140E14] select-none"
      onPointerDown={() => engineRef.current?.unlockAudio()}
    >
      {/* Isolated Full-Bleed Three.js Canvas */}
      <div ref={canvasHostRef} className="absolute inset-0 w-full h-full touch-none" />

      {/* WebGL Context Lost Recovery */}
      {contextLost && (
        <div className="absolute inset-0 z-30 bg-[#0A0D14]/92 flex items-center justify-center p-4">
          <div className="max-w-xs w-full rounded-2xl bg-[#111A28] border border-[#2C425E] p-4 text-center space-y-3">
            <p className="text-sm font-extrabold text-white">3D Race Paused</p>
            <button
              type="button"
              onClick={() => setRemountKey((k) => k + 1)}
              className="w-full h-10 rounded-xl bg-[#F5C542] text-[#080C14] text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Restore Race View</span>
            </button>
          </div>
        </div>
      )}

      {/* Adaptive Quality Notice */}
      {qualityNotice && (
        <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-lg bg-[#0B1220]/90 border border-[#F5C542]/45 text-[10px] font-bold text-[#FFE07D]">
          {qualityNotice}
        </div>
      )}

      {/* TOP-LEFT HUD: Live Position + Lap Counter + Active Voice Speaker */}
      <div className="pointer-events-none absolute top-2 left-2 z-10 flex items-center gap-2">
        <div className="px-3 py-1.5 rounded-xl bg-[#090F1C]/86 border border-[#2C425E] flex items-baseline gap-2.5">
          <div>
            <span className="text-[10px] font-bold text-[#8EA0B8] block leading-none">POS</span>
            <span className="text-lg sm:text-xl font-mono-num tabular-nums font-black text-[#F5C542] leading-tight">
              {formatOrdinal(hud.position)}
            </span>
            <span className="text-[11px] font-mono-num text-[#9BB0C9]">/{hud.totalRacers}</span>
          </div>
          <div className="h-6 w-px bg-[#24364A]" />
          <div>
            <span className="text-[10px] font-bold text-[#8EA0B8] block leading-none">LAP</span>
            <span className="text-base sm:text-lg font-mono-num tabular-nums font-black text-white leading-tight">
              {hud.lap}
            </span>
            <span className="text-[11px] font-mono-num text-[#9BB0C9]">/{hud.totalLaps}</span>
          </div>
        </div>

        {activeSpeakerNames.length > 0 && (
          <div className="px-2.5 py-1.5 rounded-xl bg-[#090F1C]/86 border border-emerald-400/50 inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-200">
            <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
            <span className="truncate max-w-[110px]">{activeSpeakerNames.join(', ')}</span>
          </div>
        )}

        {(hud.turboActive || hud.shieldActive || hud.slowedActive) && (
          <div className="flex items-center gap-1.5">
            {hud.turboActive && (
              <span className="px-2 py-1 rounded-lg bg-amber-500/25 border border-amber-400/60 text-[10px] font-black text-amber-200">
                TURBO
              </span>
            )}
            {hud.shieldActive && (
              <span className="px-2 py-1 rounded-lg bg-sky-500/25 border border-sky-400/60 text-[10px] font-black text-sky-200">
                SHIELD
              </span>
            )}
            {hud.slowedActive && !hud.shieldActive && (
              <span className="px-2 py-1 rounded-lg bg-purple-500/30 border border-purple-400/60 text-[10px] font-black text-purple-200">
                SLOWED
              </span>
            )}
          </div>
        )}
      </div>

      {/* Item Event Toast */}
      {itemAlert && (
        <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-xl bg-[#090F1C]/92 border border-purple-400/60 text-[11px] font-extrabold text-purple-100">
          {itemAlert}
        </div>
      )}

      {/* Held Mystery Power-Up Button */}
      {hud.heldItem && hud.phase === 'RACING' && (
        <button
          type="button"
          onClick={() => {
            triggerHaptic(20);
            void onAction?.('USE_ITEM');
          }}
          className="absolute top-16 left-2 z-20 h-11 px-3.5 rounded-xl bg-gradient-to-r from-purple-600 to-fuchsia-600 border-2 border-white/80 text-white text-[11px] font-black inline-flex items-center gap-2 shadow-[0_0_18px_rgba(168,85,247,0.55)] cursor-pointer active:scale-95"
        >
          <Sparkles className="w-4 h-4 text-amber-200" />
          <span>USE {KART_POWERUP_CATALOG[hud.heldItem]?.name || hud.heldItem}</span>
        </button>
      )}

      {/* TOP-RIGHT HUD: Live Circuit Minimap */}
      <div className="pointer-events-none absolute top-2 right-2 z-10 w-24 h-24 sm:w-28 sm:h-28 rounded-xl bg-[#090F1C]/82 border border-[#2C425E] p-1.5">
        <svg viewBox="0 0 100 100" className="w-full h-full">
          <path
            d={MINIMAP_PATH_D}
            fill="none"
            stroke="#334155"
            strokeWidth="7"
            strokeLinejoin="round"
          />
          <path
            d={MINIMAP_PATH_D}
            fill="none"
            stroke="#94A3B8"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          {hud.minimapRacers.map((mr) => {
            const cx =
              ((mr.x - KART_TRACK_BOUNDS.minX) / KART_TRACK_BOUNDS.width) * 100;
            const cy =
              ((mr.z - KART_TRACK_BOUNDS.minZ) / KART_TRACK_BOUNDS.height) * 100;
            return (
              <circle
                key={mr.uid}
                cx={cx}
                cy={cy}
                r={mr.isMe ? 4.4 : 3.2}
                fill={mr.color}
                stroke="#070A12"
                strokeWidth="1.2"
              />
            );
          })}
        </svg>
      </div>

      {/* CENTER START COUNTDOWN / FINISH BANNER */}
      {hud.phase === 'COUNTDOWN' && hud.countdownNumber > 0 && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="px-6 py-3 rounded-2xl bg-[#090F1C]/88 border border-[#F5C542]/60 text-center">
            <p className="text-[11px] font-bold tracking-widest uppercase text-[#FFE07D]">
              {trackTheme.name}
            </p>
            <p className="text-5xl font-mono-num font-black text-white leading-none mt-1">
              {hud.countdownNumber}
            </p>
          </div>
        </div>
      )}

      {hud.localFinished && !showPodium && (
        <div className="pointer-events-none absolute inset-x-0 top-14 z-20 flex justify-center">
          <div className="px-5 py-2 rounded-xl bg-[#090F1C]/90 border border-[#F5C542]/65 text-center">
            <p className="text-base font-display font-black text-[#F5C542]">
              CHECKERED FLAG! P{hud.position}
            </p>
            <p className="text-[11px] text-[#CBD5E1]">Preparing 3D Podium...</p>
          </div>
        </div>
      )}

      {/* BOTTOM CONTROLS ROW: Left Steer Pad | Center Speed + Nitro + Auto-Gas | Right Pedals & Drift/Nitro */}
      <div className="pointer-events-none absolute inset-x-2 bottom-2 z-20 flex items-end justify-between gap-2">
        {/* LEFT: Touch Steering Pad (Tap Left/Right or Drag Smoothly) */}
        <div
          ref={steerPadRef}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            engineRef.current?.unlockAudio();
            updateTouchSteerFromClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (e.buttons > 0 || e.pressure > 0) {
              updateTouchSteerFromClientX(e.clientX);
            }
          }}
          onPointerUp={() => engineRef.current?.setControls({ steer: 0 })}
          onPointerCancel={() => engineRef.current?.setControls({ steer: 0 })}
          className="pointer-events-auto w-36 sm:w-44 h-16 rounded-2xl bg-[#090F1C]/86 border border-[#2C425E] flex items-center justify-between px-2 touch-none"
        >
          <span className="w-12 h-12 rounded-xl bg-[#132035] border border-[#2C425E] flex items-center justify-center text-white">
            <ChevronLeft className="w-6 h-6" />
          </span>
          <span className="text-[10px] font-bold text-[#8EA0B8]">STEER</span>
          <span className="w-12 h-12 rounded-xl bg-[#132035] border border-[#2C425E] flex items-center justify-center text-white">
            <ChevronRight className="w-6 h-6" />
          </span>
        </div>

        {/* CENTER: Speedometer + Nitro Gauge + Auto-Gas Toggle */}
        <div className="pointer-events-auto px-3 py-1.5 rounded-xl bg-[#090F1C]/88 border border-[#2C425E] flex items-center gap-3">
          <div className="text-center min-w-[54px]">
            <div className="flex items-center justify-center gap-1 text-[10px] text-[#8EA0B8]">
              <Gauge className="w-3 h-3 text-[#38B6FF]" />
              <span>KM/H</span>
            </div>
            <p className="text-lg font-mono-num tabular-nums font-black text-white leading-none">
              {hud.speedKmh}
            </p>
          </div>

          <div className="w-20 sm:w-24 space-y-1">
            <div className="flex items-center justify-between text-[10px] font-bold">
              <span className="text-[#38B6FF]">NITRO</span>
              <span className="font-mono-num tabular-nums text-white">{hud.nitroPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-[#152236] overflow-hidden">
              <div
                className={`h-full transition-all ${
                  hud.nitroActive
                    ? 'bg-gradient-to-r from-[#38B6FF] to-[#F5C542]'
                    : 'bg-[#38B6FF]'
                }`}
                style={{ width: `${hud.nitroPct}%` }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setAutoGas((v) => !v)}
            className={`h-9 px-2.5 rounded-lg border text-[10px] font-extrabold whitespace-nowrap cursor-pointer ${
              autoGas
                ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                : 'bg-[#121D30] border-[#2C425E] text-[#8EA0B8]'
            }`}
          >
            Auto-Gas: {autoGas ? 'ON' : 'OFF'}
          </button>
        </div>

        {/* RIGHT: NITRO + DRIFT + BRAKE/GAS Pedals */}
        <div className="pointer-events-auto flex items-end gap-1.5">
          <button
            type="button"
            onPointerDown={() => {
              engineRef.current?.unlockAudio();
              triggerHaptic(25);
              engineRef.current?.setControls({ nitro: true });
            }}
            onPointerUp={() => engineRef.current?.setControls({ nitro: false })}
            onPointerLeave={() => engineRef.current?.setControls({ nitro: false })}
            onPointerCancel={() => engineRef.current?.setControls({ nitro: false })}
            disabled={hud.nitroPct < 6}
            className={`w-14 h-14 rounded-2xl border flex flex-col items-center justify-center gap-0.5 text-[10px] font-black cursor-pointer touch-none active:scale-95 disabled:opacity-40 ${
              hud.nitroActive
                ? 'bg-[#38B6FF] border-white text-[#06111F]'
                : 'bg-[#0C2138] border-[#38B6FF]/65 text-[#7DD3FC]'
            }`}
          >
            <Flame className="w-4 h-4" />
            <span>NITRO</span>
          </button>

          <button
            type="button"
            onPointerDown={() => {
              engineRef.current?.unlockAudio();
              triggerHaptic(15);
              engineRef.current?.setControls({ drift: true });
            }}
            onPointerUp={() => engineRef.current?.setControls({ drift: false })}
            onPointerLeave={() => engineRef.current?.setControls({ drift: false })}
            onPointerCancel={() => engineRef.current?.setControls({ drift: false })}
            className={`w-14 h-14 rounded-2xl border flex flex-col items-center justify-center text-[10px] font-black cursor-pointer touch-none active:scale-95 ${
              hud.drifting
                ? 'bg-[#F5C542] border-white text-[#080C14]'
                : 'bg-[#1F1A10] border-[#F5C542]/60 text-[#FFE07D]'
            }`}
          >
            <span>DRIFT</span>
          </button>

          <button
            type="button"
            onPointerDown={() => {
              engineRef.current?.unlockAudio();
              engineRef.current?.setControls({ brake: true });
            }}
            onPointerUp={() => engineRef.current?.setControls({ brake: false })}
            onPointerLeave={() => engineRef.current?.setControls({ brake: false })}
            onPointerCancel={() => engineRef.current?.setControls({ brake: false })}
            className="w-14 h-14 rounded-2xl bg-[#271118] border border-rose-400/55 text-rose-200 text-[10px] font-black flex items-center justify-center cursor-pointer touch-none active:scale-95"
          >
            BRAKE
          </button>

          {!autoGas && (
            <button
              type="button"
              onPointerDown={() => {
                engineRef.current?.unlockAudio();
                engineRef.current?.setControls({ gas: true });
              }}
              onPointerUp={() => engineRef.current?.setControls({ gas: false })}
              onPointerLeave={() => engineRef.current?.setControls({ gas: false })}
              onPointerCancel={() => engineRef.current?.setControls({ gas: false })}
              className="w-14 h-16 rounded-2xl bg-emerald-500 border border-emerald-200 text-[#04140B] text-[11px] font-black flex items-center justify-center cursor-pointer touch-none active:scale-95"
            >
              GAS
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
