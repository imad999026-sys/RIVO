import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  Flame,
  Megaphone,
  Mic,
  Radio,
  RotateCcw,
  RotateCw,
  Shield,
  ShieldAlert,
  Smile,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  Wind,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import type { PaidPrizePayoutEntry } from '../../config/gamesConfig';
import {
  EMERGENCY_TABLE_CENTER,
  SABOTAGE_NODES,
  SECURITY_MONITOR_CONSOLE,
  SHIP_MAP_BOUNDS,
  SHIP_ROOMS,
  SHIP_ROOM_MAP,
  SHIP_SECURITY_CAMERAS,
  SHIP_TASKS,
  SHIP_VENTS,
  type SabotageType,
} from '../../config/spaceShipMapConfig';
import { rivoSocket } from '../../lib/api';
import { useGraphicsQuality, type GraphicsQualityTier } from '../../lib/graphicsSettings';
import { triggerHaptic } from '../../lib/sound';
import {
  SpaceTraitor3DEngine,
  type SafeSpaceTraitorView,
  type SpaceEngineLocalTelemetry,
  type SpaceSnapshotPlayer,
} from '../../game3d/space/spaceTraitorEngine';
import { CoinIcon } from '../CoinIcon';

export type { SafeSpaceTraitorView };

interface SpaceTraitor3DViewProps {
  roomId: string;
  mode: 'FREE' | 'PAID';
  myUid: string;
  spaceTraitor: SafeSpaceTraitorView;
  isFinished: boolean;
  speakingUids: string[];
  prizeCoins: number;
  payouts?: PaidPrizePayoutEntry[];
  xpAwarded?: number;
  busy?: boolean;
  onAction: (action: string, payload?: Record<string, unknown>) => Promise<void> | void;
  onPlayAgain: () => void;
  onExit: () => void;
}

const QUICK_EMOTES = [
  { id: 'WAVE', label: 'Wave' },
  { id: 'OK', label: 'Clear' },
  { id: 'SUS', label: 'Sus!' },
  { id: 'CHEER', label: 'Cheer' },
] as const;

type ContextInteractable =
  | { kind: 'FIX_SABOTAGE'; label: string; title: string; accent: string }
  | { kind: 'TASK'; taskId: string; label: string; title: string; prompt: string; accent: string }
  | { kind: 'MEETING'; label: string; disabledReason?: string }
  | { kind: 'CAMERAS'; label: string }
  | { kind: 'VENT'; ventId: string; label: string; targetVentId: string }
  | null;

function mapXToSvg(x: number): number {
  return ((x - SHIP_MAP_BOUNDS.minX) / (SHIP_MAP_BOUNDS.maxX - SHIP_MAP_BOUNDS.minX)) * 100;
}

function mapZToSvg(z: number): number {
  return ((z - SHIP_MAP_BOUNDS.minZ) / (SHIP_MAP_BOUNDS.maxZ - SHIP_MAP_BOUNDS.minZ)) * 100;
}

export default function SpaceTraitor3DView({
  roomId,
  mode,
  myUid,
  spaceTraitor,
  isFinished,
  speakingUids,
  prizeCoins,
  payouts,
  xpAwarded,
  busy = false,
  onAction,
  onPlayAgain,
  onExit,
}: SpaceTraitor3DViewProps) {
  const { effectiveQuality } = useGraphicsQuality();
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SpaceTraitor3DEngine | null>(null);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [telemetry, setTelemetry] = useState<SpaceEngineLocalTelemetry>({
    x: 0,
    z: 0,
    yaw: 0,
    roomId: 'cafeteria',
    fps: 60,
    effectiveTier: effectiveQuality,
  });
  const [audioMuted, setAudioMuted] = useState(false);
  const [hideRoleBadge, setHideRoleBadge] = useState(false);
  const [roleCardFlipped, setRoleCardFlipped] = useState(false);
  const [sprintActive, setSprintActive] = useState(false);
  const [emoteMenuOpen, setEmoteMenuOpen] = useState(false);
  const [sabotageMenuOpen, setSabotageMenuOpen] = useState(false);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [securityCamIdx, setSecurityCamIdx] = useState<number | null>(null);
  const [spectateTargetUid, setSpectateTargetUid] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [qualityNotice, setQualityNotice] = useState<string | null>(null);

  const [activeTaskModal, setActiveTaskModal] = useState<{
    mode: 'TASK' | 'SABOTAGE';
    taskId?: string;
    title: string;
    prompt: string;
    accent: string;
    step: number;
  } | null>(null);

  const joyRef = useRef<HTMLDivElement | null>(null);
  const joyPointerIdRef = useRef<number | null>(null);
  const [joyKnob, setJoyKnob] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const camDragRef = useRef<{
    pointers: Map<number, { x: number; y: number }>;
    primaryId: number | null;
    lastPinchDist: number | null;
  }>({
    pointers: new Map(),
    primaryId: null,
    lastPinchDist: null,
  });

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (spaceTraitor.phase === 'ROLE_REVEAL') {
      setRoleCardFlipped(false);
      const t = window.setTimeout(() => setRoleCardFlipped(true), 420);
      return () => window.clearTimeout(t);
    }
    setRoleCardFlipped(false);
  }, [spaceTraitor.phase, spaceTraitor.phaseStartedAtMs]);

  useEffect(() => {
    if (spaceTraitor.phase !== 'EXPLORE') {
      setActiveTaskModal(null);
      setSecurityCamIdx(null);
      setSabotageMenuOpen(false);
      setEmoteMenuOpen(false);
      setMapExpanded(false);
    }
  }, [spaceTraitor.phase]);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    setContextLost(false);

    const engine = new SpaceTraitor3DEngine({
      container: host,
      localUid: myUid,
      quality: effectiveQuality,
      initialState: spaceTraitor,
      onLocalMove: (payload) => {
        rivoSocket.send({
          type: 'space:move',
          roomId,
          ...payload,
        });
      },
      onTelemetry: (t) => setTelemetry(t),
      onQualityAutoStepDown: (newTier: GraphicsQualityTier) => {
        setQualityNotice(`Auto-adjusted visuals to ${newTier.toUpperCase()} for smooth FPS`);
        window.setTimeout(() => setQualityNotice(null), 4200);
      },
      onContextLost: () => setContextLost(true),
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, myUid, effectiveQuality]);

  useEffect(() => {
    engineRef.current?.applyRoomState(spaceTraitor);
  }, [spaceTraitor]);

  useEffect(() => {
    engineRef.current?.setSpeakingUids(speakingUids);
  }, [speakingUids]);

  useEffect(() => {
    engineRef.current?.setMuted(audioMuted);
  }, [audioMuted]);

  useEffect(() => {
    engineRef.current?.setSecurityCamera(securityCamIdx);
  }, [securityCamIdx]);

  useEffect(() => {
    engineRef.current?.setSpectateTarget(spectateTargetUid);
  }, [spectateTargetUid]);

  useEffect(() => {
    const unsub = rivoSocket.subscribe((msg: unknown) => {
      const data = msg as {
        type?: string;
        roomId?: string;
        players?: Record<string, SpaceSnapshotPlayer>;
      };
      if (data.type === 'space:snapshot' && data.roomId === roomId && data.players) {
        engineRef.current?.applyMovementSnapshot(data.players);
      }
    });
    return unsub;
  }, [roomId]);

  const localPlayer = spaceTraitor.players[myUid];
  const isAlive = Boolean(localPlayer?.alive);
  const isTraitor = spaceTraitor.myRole === 'TRAITOR';
  const currentRoomDef = SHIP_ROOM_MAP[telemetry.roomId] || SHIP_ROOM_MAP.cafeteria;
  const aliveCrewPlayers = useMemo(
    () => Object.values(spaceTraitor.players).filter((p) => p.alive),
    [spaceTraitor.players]
  );

  const contextInteractable = useMemo<ContextInteractable>(() => {
    if (spaceTraitor.phase !== 'EXPLORE' || !isAlive) return null;
    const px = telemetry.x;
    const pz = telemetry.z;

    if (spaceTraitor.sabotage) {
      const dist = Math.hypot(px - spaceTraitor.sabotage.x, pz - spaceTraitor.sabotage.z);
      if (dist <= 3.6) {
        return {
          kind: 'FIX_SABOTAGE',
          label: 'FIX ALERT',
          title: `Stabilize ${spaceTraitor.sabotage.title}`,
          accent: '#EF4444',
        };
      }
    }

    const completedSet = new Set(spaceTraitor.myCompletedTaskIds);
    for (const taskId of spaceTraitor.myAssignedTaskIds) {
      if (completedSet.has(taskId)) continue;
      const task = SHIP_TASKS.find((t) => t.id === taskId);
      if (!task) continue;
      if (Math.hypot(px - task.x, pz - task.z) <= 3.4) {
        return {
          kind: 'TASK',
          taskId: task.id,
          label: 'DO TASK',
          title: task.title,
          prompt: task.prompt,
          accent: task.accentHex,
        };
      }
    }

    if (Math.hypot(px - SECURITY_MONITOR_CONSOLE.x, pz - SECURITY_MONITOR_CONSOLE.z) <= 3.2) {
      return { kind: 'CAMERAS', label: 'CAMERAS' };
    }

    if (Math.hypot(px - EMERGENCY_TABLE_CENTER.x, pz - EMERGENCY_TABLE_CENTER.z) <= 3.9) {
      const cdSec = Math.ceil((spaceTraitor.meetingCooldownUntilMs - nowMs) / 1000);
      return {
        kind: 'MEETING',
        label: cdSec > 0 ? `WAIT ${cdSec}s` : 'MEETING',
        disabledReason:
          spaceTraitor.sabotage
            ? 'Fix sabotage first'
            : cdSec > 0
              ? `Ready in ${cdSec}s`
              : undefined,
      };
    }

    if (isTraitor) {
      for (const vent of SHIP_VENTS) {
        if (Math.hypot(px - vent.x, pz - vent.z) <= 2.9 && vent.linksTo.length > 0) {
          return {
            kind: 'VENT',
            ventId: vent.id,
            targetVentId: vent.linksTo[0],
            label: 'VENT',
          };
        }
      }
    }

    return null;
  }, [
    spaceTraitor.phase,
    spaceTraitor.sabotage,
    spaceTraitor.myAssignedTaskIds,
    spaceTraitor.myCompletedTaskIds,
    spaceTraitor.meetingCooldownUntilMs,
    isAlive,
    isTraitor,
    telemetry.x,
    telemetry.z,
    nowMs,
  ]);

  const nearbyBeacon = useMemo(() => {
    if (spaceTraitor.phase !== 'EXPLORE' || !isAlive) return null;
    for (const b of spaceTraitor.stasisBeacons) {
      if (b.reported) continue;
      if (Math.hypot(telemetry.x - b.x, telemetry.z - b.z) <= 4.4) {
        return b;
      }
    }
    return null;
  }, [spaceTraitor.phase, spaceTraitor.stasisBeacons, isAlive, telemetry.x, telemetry.z]);

  const nearbyStasisTarget = useMemo(() => {
    if (spaceTraitor.phase !== 'EXPLORE' || !isAlive || !isTraitor) return null;
    const fellowSet = new Set(spaceTraitor.fellowTraitorUids);
    let best: { uid: string; username: string; dist: number } | null = null;
    for (const p of Object.values(spaceTraitor.players)) {
      if (p.uid === myUid || !p.alive || fellowSet.has(p.uid)) continue;
      const dist = Math.hypot(telemetry.x - p.x, telemetry.z - p.z);
      if (dist <= 3.3 && (!best || dist < best.dist)) {
        best = { uid: p.uid, username: p.username, dist };
      }
    }
    return best;
  }, [
    spaceTraitor.phase,
    spaceTraitor.players,
    spaceTraitor.fellowTraitorUids,
    isAlive,
    isTraitor,
    myUid,
    telemetry.x,
    telemetry.z,
  ]);

  const stasisCooldownSec = Math.max(
    0,
    Math.ceil((spaceTraitor.myStasisCooldownUntilMs - nowMs) / 1000)
  );
  const sabotageCooldownSec = Math.max(
    0,
    Math.ceil((spaceTraitor.sabotageCooldownUntilMs - nowMs) / 1000)
  );

  const updateJoystickFromClient = useCallback((clientX: number, clientY: number) => {
    const el = joyRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = rect.width * 0.38;
    const rawX = clientX - cx;
    const rawY = clientY - cy;
    const dist = Math.hypot(rawX, rawY);
    const clamped = Math.min(maxR, dist);
    const nx = dist > 0.01 ? (rawX / dist) * (clamped / maxR) : 0;
    const ny = dist > 0.01 ? (rawY / dist) * (clamped / maxR) : 0;
    setJoyKnob({ x: nx, y: ny });
    engineRef.current?.setMoveInput(nx, ny);
  }, []);

  const handleJoyPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    engineRef.current?.unlockAudio();
    joyPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateJoystickFromClient(e.clientX, e.clientY);
  };

  const handleJoyPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerIdRef.current !== e.pointerId) return;
    updateJoystickFromClient(e.clientX, e.clientY);
  };

  const handleJoyPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerIdRef.current !== e.pointerId) return;
    joyPointerIdRef.current = null;
    setJoyKnob({ x: 0, y: 0 });
    engineRef.current?.setMoveInput(0, 0);
  };

  const handleCamPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    engineRef.current?.unlockAudio();
    const state = camDragRef.current;
    // Prune stale mouse pointers if OS dropped pointerup before returning
    if (e.pointerType === 'mouse' && state.pointers.size > 0 && e.buttons === 1) {
      state.pointers.clear();
      state.primaryId = null;
      state.lastPinchDist = null;
    }
    state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (state.primaryId === null) {
      state.primaryId = e.pointerId;
    }
    if (state.pointers.size === 2) {
      const pts = Array.from(state.pointers.values());
      state.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if synthetic pointer
    }
  };

  const handleCamPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = camDragRef.current;
    const prev = state.pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (state.pointers.size >= 2) {
      const pts = Array.from(state.pointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (state.lastPinchDist !== null) {
        const delta = (state.lastPinchDist - dist) * 0.015;
        engineRef.current?.adjustCameraZoom(delta);
      }
      state.lastPinchDist = dist;
      return;
    }

    if (state.primaryId === e.pointerId) {
      engineRef.current?.addCameraDrag(dx * 0.0085, dy * 0.0056);
    }
  };

  const handleCamPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = camDragRef.current;
    state.pointers.delete(e.pointerId);
    if (state.pointers.size < 2) {
      state.lastPinchDist = null;
    }
    if (state.primaryId === e.pointerId) {
      const next = state.pointers.keys().next();
      state.primaryId = next.done ? null : next.value;
    }
  };

  const handlePrimaryUse = () => {
    if (!contextInteractable || busy) return;
    engineRef.current?.unlockAudio();
    triggerHaptic(16);

    if (contextInteractable.kind === 'FIX_SABOTAGE') {
      setActiveTaskModal({
        mode: 'SABOTAGE',
        title: contextInteractable.title,
        prompt: 'Tap all 3 circuit relays in sequence to restore ship systems.',
        accent: contextInteractable.accent,
        step: 0,
      });
      return;
    }

    if (contextInteractable.kind === 'TASK') {
      setActiveTaskModal({
        mode: 'TASK',
        taskId: contextInteractable.taskId,
        title: contextInteractable.title,
        prompt: contextInteractable.prompt,
        accent: contextInteractable.accent,
        step: 0,
      });
      return;
    }

    if (contextInteractable.kind === 'CAMERAS') {
      setSecurityCamIdx(0);
      return;
    }

    if (contextInteractable.kind === 'MEETING') {
      if (contextInteractable.disabledReason) return;
      void onAction('CALL_MEETING');
      return;
    }

    if (contextInteractable.kind === 'VENT') {
      void onAction('VENT_HOP', { targetVentId: contextInteractable.targetVentId });
    }
  };

  const handleTaskCalibrationTap = (idx: number) => {
    if (!activeTaskModal || idx !== activeTaskModal.step) return;
    triggerHaptic(16);
    const nextStep = activeTaskModal.step + 1;
    if (nextStep >= 3) {
      const doneModal = activeTaskModal;
      setActiveTaskModal(null);
      engineRef.current?.playTaskCompleteSound();
      if (doneModal.mode === 'SABOTAGE') {
        void onAction('FIX_SABOTAGE');
      } else if (doneModal.taskId) {
        void onAction('COMPLETE_TASK', { taskId: doneModal.taskId });
      }
    } else {
      setActiveTaskModal({ ...activeTaskModal, step: nextStep });
    }
  };

  const handleToggleSprint = () => {
    const next = !sprintActive;
    setSprintActive(next);
    engineRef.current?.setSprint(next);
  };

  const taskPct =
    spaceTraitor.tasksGoal > 0
      ? Math.min(100, Math.round((spaceTraitor.tasksCompleted / spaceTraitor.tasksGoal) * 100))
      : 0;

  const sabotageRemainingSec = spaceTraitor.sabotage
    ? Math.max(0, Math.ceil((spaceTraitor.sabotage.expiresAtMs - nowMs) / 1000))
    : 0;

  const meetingRemainingSec = spaceTraitor.meeting
    ? Math.max(0, Math.ceil((spaceTraitor.meeting.endsAtMs - nowMs) / 1000))
    : 0;

  const myMeetingVote = spaceTraitor.meeting?.votes[myUid] || null;
  const introElapsedSec = (nowMs - spaceTraitor.phaseStartedAtMs) / 1000;

  const myPendingTasks = useMemo(() => {
    const done = new Set(spaceTraitor.myCompletedTaskIds);
    return spaceTraitor.myAssignedTaskIds
      .filter((id) => !done.has(id))
      .map((id) => SHIP_TASKS.find((t) => t.id === id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t));
  }, [spaceTraitor.myAssignedTaskIds, spaceTraitor.myCompletedTaskIds]);

  const speakingSet = useMemo(() => new Set(speakingUids), [speakingUids]);

  const renderMinimapSvg = (expanded: boolean) => (
    <svg viewBox="0 0 100 100" className="w-full h-full block">
      <rect x="0" y="0" width="100" height="100" rx="6" fill="#060D1A" />
      {SHIP_ROOMS.map((room) => {
        const x1 = mapXToSvg(room.bounds.minX);
        const y1 = mapZToSvg(room.bounds.minZ);
        const w = mapXToSvg(room.bounds.maxX) - x1;
        const h = mapZToSvg(room.bounds.maxZ) - y1;
        const isCurrent = room.id === telemetry.roomId;
        return (
          <g key={room.id}>
            <rect
              x={x1}
              y={y1}
              width={w}
              height={h}
              rx={room.isCorridor ? 1 : 2}
              fill={isCurrent ? 'rgba(56,189,248,0.28)' : room.isCorridor ? '#132238' : '#182A44'}
              stroke={isCurrent ? '#38BDF8' : '#334155'}
              strokeWidth={isCurrent ? 1.1 : 0.65}
            />
            {!room.isCorridor && (
              <text
                x={x1 + w * 0.5}
                y={y1 + h * 0.54}
                textAnchor="middle"
                fill={isCurrent ? '#E0F2FE' : '#94A3B8'}
                fontSize={expanded ? '3.5' : '3.0'}
                fontWeight="700"
              >
                {room.shortName}
              </text>
            )}
          </g>
        );
      })}

      <circle
        cx={mapXToSvg(EMERGENCY_TABLE_CENTER.x)}
        cy={mapZToSvg(EMERGENCY_TABLE_CENTER.z)}
        r="1.9"
        fill="#F59E0B"
        opacity="0.85"
      />

      {myPendingTasks.map((t) => (
        <circle
          key={t.id}
          cx={mapXToSvg(t.x)}
          cy={mapZToSvg(t.z)}
          r={expanded ? '2.4' : '2.2'}
          fill="#FACC15"
          stroke="#0F172A"
          strokeWidth="0.7"
        />
      ))}

      {spaceTraitor.sabotage && (
        <circle
          cx={mapXToSvg(spaceTraitor.sabotage.x)}
          cy={mapZToSvg(spaceTraitor.sabotage.z)}
          r="3.4"
          fill="#EF4444"
          stroke="#FEE2E2"
          strokeWidth="0.8"
        />
      )}

      <circle
        cx={mapXToSvg(telemetry.x)}
        cy={mapZToSvg(telemetry.z)}
        r={expanded ? '2.8' : '2.6'}
        fill={localPlayer?.suitColor || '#38BDF8'}
        stroke="#FFFFFF"
        strokeWidth="0.95"
      />
    </svg>
  );

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#050A14] select-none">
      <div ref={canvasHostRef} className="absolute inset-0 w-full h-full" />

      {contextLost && (
        <div className="absolute inset-0 z-50 bg-[#050A14]/95 flex flex-col items-center justify-center p-6 text-center">
          <AlertTriangle className="w-10 h-10 text-amber-400 mb-3" />
          <h3 className="text-base font-extrabold text-white mb-1">Graphics Context Paused</h3>
          <p className="text-xs text-slate-300 max-w-xs mb-4">
            Your browser reclaimed 3D memory. Tap below to reload the Starship Orion-IX bridge.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2.5 rounded-xl bg-cyan-500 text-slate-950 text-xs font-extrabold flex items-center gap-2"
          >
            <RotateCcw className="w-4 h-4" /> Reload Scene
          </button>
        </div>
      )}

      {qualityNotice && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-40 px-3 py-1.5 rounded-lg bg-[#071020]/95 border border-cyan-400/35 text-[11px] font-bold text-cyan-200 pointer-events-none">
          {qualityNotice}
        </div>
      )}

      {spaceTraitor.phase === 'INTRO' && (
        <div className="absolute inset-0 z-30 pointer-events-none flex flex-col justify-between">
          <div className="h-12 bg-black/95 border-b border-cyan-500/20" />
          <div className="flex flex-col items-center justify-center text-center px-6">
            <span className="text-[10px] tracking-[0.38em] uppercase font-bold text-cyan-300 mb-1">
              STARSHIP ORION-IX · DEEP SPACE SECTOR 7
            </span>
            <h1 className="text-3xl sm:text-4xl font-black tracking-wider text-white drop-shadow-[0_4px_18px_rgba(6,182,212,0.5)]">
              SPACE TRAITOR
            </h1>
            <p className="text-xs text-slate-300 mt-1.5 font-medium">
              {Object.keys(spaceTraitor.players).length} Crew Members Aboard · Trust No One
            </p>
          </div>
          <div className="h-14 bg-black/95 border-t border-cyan-500/20 flex items-center justify-between px-5 pointer-events-auto">
            <span className="text-[11px] font-semibold text-slate-400">
              Boarding Cafeteria Deck...
            </span>
            {introElapsedSec >= 1.4 && (
              <button
                type="button"
                onClick={() => void onAction('SKIP_INTRO')}
                className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-bold text-white"
              >
                Skip Intro
              </button>
            )}
          </div>
        </div>
      )}

      {spaceTraitor.phase === 'ROLE_REVEAL' && (
        <div className="absolute inset-0 z-30 bg-[#040914]/70 flex items-center justify-center p-4 pointer-events-none">
          <div
            className={`w-full max-w-sm rounded-2xl border-2 p-6 text-center transition-all duration-500 ${
              roleCardFlipped ? 'opacity-100 scale-100' : 'opacity-0 scale-90'
            } ${
              isTraitor
                ? 'bg-[#1A0810]/95 border-rose-500 shadow-[0_0_45px_rgba(244,63,94,0.45)]'
                : 'bg-[#071829]/95 border-cyan-400 shadow-[0_0_45px_rgba(34,211,238,0.4)]'
            }`}
          >
            <div className="flex justify-center mb-3">
              <div
                className={`w-14 h-14 rounded-2xl flex items-center justify-center ${
                  isTraitor ? 'bg-rose-500/20 text-rose-400' : 'bg-cyan-500/20 text-cyan-300'
                }`}
              >
                {isTraitor ? <ShieldAlert className="w-8 h-8" /> : <Shield className="w-8 h-8" />}
              </div>
            </div>
            <div className="text-[10px] font-extrabold uppercase tracking-[0.28em] text-slate-300">
              CLASSIFIED ASSIGNMENT
            </div>
            <h2
              className={`text-3xl font-black tracking-wide mt-1 ${
                isTraitor ? 'text-rose-400' : 'text-cyan-300'
              }`}
            >
              {isTraitor ? 'SPACE TRAITOR' : 'CREWMATE'}
            </h2>
            <p className="text-xs text-slate-200 mt-2 leading-relaxed">
              {isTraitor
                ? 'Sabotage ship systems, use vents, and outsmart the crew without getting caught.'
                : 'Complete ship tasks, watch Security cameras, and vote out the Space Traitor.'}
            </p>
            {isTraitor && spaceTraitor.fellowTraitorUids.length > 0 && (
              <div className="mt-3 pt-2.5 border-t border-rose-500/30 text-[11px] font-bold text-rose-200">
                Fellow Traitor:{' '}
                {spaceTraitor.fellowTraitorUids
                  .map((uid) => spaceTraitor.players[uid]?.username || 'Ally')
                  .join(', ')}
              </div>
            )}
          </div>
        </div>
      )}

      {spaceTraitor.phase === 'EXPLORE' && (
        <>
          {securityCamIdx === null && (
            <div
              onPointerDown={handleCamPointerDown}
              onPointerMove={handleCamPointerMove}
              onPointerUp={handleCamPointerUp}
              onPointerCancel={handleCamPointerUp}
              onLostPointerCapture={handleCamPointerUp}
              onWheel={(e) => {
                engineRef.current?.adjustCameraZoom(e.deltaY * 0.003);
              }}
              className="absolute inset-x-0 top-10 bottom-0 z-10 touch-none cursor-grab active:cursor-grabbing"
              aria-label="Drag anywhere to rotate 360° camera or pinch to zoom"
            />
          )}

          <div className="absolute top-[max(3rem,calc(env(safe-area-inset-top)+2.5rem))] sm:top-14 left-2 sm:left-3 z-20 flex flex-col gap-2 max-w-[168px] sm:max-w-[235px] pointer-events-auto">
            <div className="rounded-xl bg-[#070E1A]/90 border border-cyan-500/25 px-3 py-2">
              <div className="flex items-center justify-between text-[10px] font-extrabold tracking-wider text-cyan-200 mb-1">
                <span>SHIP TASKS</span>
                <span>
                  {spaceTraitor.tasksCompleted} / {spaceTraitor.tasksGoal}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-300"
                  style={{ width: `${taskPct}%` }}
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-white truncate">
                  {currentRoomDef.name}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    engineRef.current?.unlockAudio();
                    setAudioMuted((m) => !m);
                  }}
                  className="w-6 h-6 rounded-md bg-slate-800/90 border border-slate-700 flex items-center justify-center text-slate-300 hover:text-white"
                  title={audioMuted ? 'Unmute Ship SFX' : 'Mute Ship SFX'}
                >
                  {audioMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setHideRoleBadge((h) => !h)}
              className={`self-start flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-extrabold tracking-wider ${
                hideRoleBadge
                  ? 'bg-[#070E1A]/90 border-slate-600 text-slate-300'
                  : isTraitor
                    ? 'bg-[#250A14]/92 border-rose-500/60 text-rose-300'
                    : 'bg-[#071C2C]/92 border-cyan-400/50 text-cyan-200'
              }`}
            >
              {hideRoleBadge ? (
                <>
                  <Eye className="w-3 h-3" /> ROLE HIDDEN
                </>
              ) : (
                <>
                  <EyeOff className="w-3 h-3" /> {isTraitor ? 'TRAITOR' : 'CREWMATE'}
                  {!isAlive && ' · SPECTATING'}
                </>
              )}
            </button>

            {spaceTraitor.sabotage && (
              <div className="rounded-xl bg-[#2A0810]/95 border border-rose-500 px-3 py-2 animate-pulse">
                <div className="flex items-center justify-between text-[10px] font-black text-rose-300 tracking-wider">
                  <span className="flex items-center gap-1">
                    <Flame className="w-3.5 h-3.5 text-rose-400" />
                    RED ALERT
                  </span>
                  <span>{sabotageRemainingSec}s</span>
                </div>
                <div className="text-[11px] font-bold text-white mt-0.5">
                  {spaceTraitor.sabotage.title} ·{' '}
                  {SHIP_ROOM_MAP[spaceTraitor.sabotage.roomId]?.shortName || 'DECK'}
                </div>
              </div>
            )}
          </div>

          {securityCamIdx === null && (
            <div className="absolute top-[max(3rem,calc(env(safe-area-inset-top)+2.5rem))] sm:top-14 right-2 sm:right-3 z-20 flex flex-col items-end gap-1.5 pointer-events-auto">
              <button
                type="button"
                onClick={() => setMapExpanded((v) => !v)}
                className="w-[116px] h-[94px] sm:w-[132px] sm:h-[108px] rounded-xl bg-[#070E1A]/92 border border-cyan-400/30 p-1.5 flex flex-col hover:border-cyan-300 cursor-pointer"
                title="Tap to expand ship map"
              >
                <div className="flex-1 w-full overflow-hidden rounded-lg">
                  {renderMinimapSvg(false)}
                </div>
                <div className="flex items-center justify-between px-1 pt-0.5 text-[9px] font-bold text-slate-300">
                  <span>DECK MAP</span>
                  <span className="text-amber-300">{myPendingTasks.length} TASKS</span>
                </div>
              </button>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(10);
                    engineRef.current?.flipCamera180();
                  }}
                  className="min-h-[40px] px-2.5 rounded-xl bg-[#070E1A]/92 border border-cyan-400/35 hover:border-cyan-300 text-[10px] font-extrabold text-cyan-200 inline-flex items-center gap-1 cursor-pointer active:scale-95"
                  title="Flip camera 180° to opposite side"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>180°</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(10);
                    engineRef.current?.resetCamera();
                  }}
                  className="min-h-[40px] px-2.5 rounded-xl bg-[#070E1A]/92 border border-slate-600/70 hover:border-cyan-300 text-[10px] font-bold text-slate-200 inline-flex items-center gap-1 cursor-pointer active:scale-95"
                  title="Reset camera angle behind crewmate"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>
          )}

          {mapExpanded && (
            <div className="absolute inset-0 z-40 bg-[#030712]/85 flex items-center justify-center p-4">
              <div className="w-full max-w-lg rounded-2xl bg-[#070E1A] border border-cyan-400/40 p-4">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <h3 className="text-sm font-black text-white">STARSHIP ORION-IX · DECK SCHEMATIC</h3>
                    <p className="text-[11px] text-slate-400">
                      Yellow dots = your mission consoles · Orange = Cafeteria meeting table
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMapExpanded(false)}
                    className="w-8 h-8 rounded-lg bg-slate-800 text-slate-200 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="w-full aspect-[4/3] rounded-xl overflow-hidden border border-slate-700">
                  {renderMinimapSvg(true)}
                </div>
              </div>
            </div>
          )}

          {!isAlive && securityCamIdx === null && (
            <div className="absolute bottom-4 inset-x-3 z-20 flex justify-center pointer-events-none">
              <div className="pointer-events-auto max-w-lg w-full rounded-2xl bg-[#070E1A]/92 border border-slate-600/80 px-3.5 py-2.5 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-black text-amber-300">
                    <Eye className="w-3.5 h-3.5" />
                    Eliminated · Voice &amp; chat isolated from living players
                  </span>
                </div>
                {aliveCrewPlayers.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    <span className="text-[10px] font-bold text-slate-400 shrink-0">Follow:</span>
                    {aliveCrewPlayers.map((p) => {
                      const active = spectateTargetUid === p.uid;
                      return (
                        <button
                          key={p.uid}
                          type="button"
                          onClick={() => setSpectateTargetUid(p.uid)}
                          className={`px-2.5 py-1 rounded-lg border text-[10px] font-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                            active
                              ? 'bg-cyan-500/25 border-cyan-300 text-white'
                              : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:border-slate-500'
                          }`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-white/50"
                            style={{ backgroundColor: p.suitColor }}
                          />
                          {p.username}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {isAlive && securityCamIdx === null && (
            <div className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-2.5 sm:left-4 z-20 flex flex-col items-start gap-1 pointer-events-auto">
              <div
                ref={joyRef}
                onPointerDown={handleJoyPointerDown}
                onPointerMove={handleJoyPointerMove}
                onPointerUp={handleJoyPointerUp}
                onPointerCancel={handleJoyPointerUp}
                onLostPointerCapture={handleJoyPointerUp}
                className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-[#070E1A]/80 border-2 border-cyan-400/35 touch-none flex items-center justify-center"
                aria-label="Movement joystick"
              >
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full border border-cyan-400/20 pointer-events-none" />
                <div
                  className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-gradient-to-br from-cyan-400 to-sky-600 border-2 border-white/80 shadow-[0_0_16px_rgba(56,182,248,0.55)] pointer-events-none"
                  style={{
                    transform: `translate(${joyKnob.x * 30}px, ${joyKnob.y * 30}px)`,
                  }}
                />
              </div>
              <span className="hidden sm:inline text-[9px] font-bold text-slate-400 tracking-wider pl-1">
                MOVE · WASD / STICK
              </span>
            </div>
          )}

          {isAlive && securityCamIdx === null && (
            <div className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] right-2.5 sm:right-4 z-20 flex flex-col items-end gap-1.5 sm:gap-2.5 pointer-events-auto max-w-[calc(100%-7.75rem)]">
              {emoteMenuOpen && (
                <div className="flex items-center gap-1.5 rounded-xl bg-[#070E1A]/95 border border-cyan-400/35 p-1.5">
                  {QUICK_EMOTES.map((em) => (
                    <button
                      key={em.id}
                      type="button"
                      onClick={() => {
                        setEmoteMenuOpen(false);
                        void onAction('TRIGGER_EMOTE', { emote: em.id });
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-cyan-500/25 border border-slate-700 text-[11px] font-bold text-white"
                    >
                      {em.label}
                    </button>
                  ))}
                </div>
              )}

              {sabotageMenuOpen && isTraitor && (
                <div className="flex items-center gap-1.5 rounded-xl bg-[#1F0810]/95 border border-rose-500/55 p-1.5">
                  {SABOTAGE_NODES.map((node) => (
                    <button
                      key={node.type}
                      type="button"
                      disabled={sabotageCooldownSec > 0 || Boolean(spaceTraitor.sabotage)}
                      onClick={() => {
                        setSabotageMenuOpen(false);
                        void onAction('SABOTAGE', { sabotageType: node.type as SabotageType });
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-950/90 hover:bg-rose-700/80 disabled:opacity-40 border border-rose-500/40 text-[11px] font-extrabold text-rose-100"
                    >
                      {node.type}
                    </button>
                  ))}
                </div>
              )}

              {isTraitor && (
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={sabotageCooldownSec > 0 || Boolean(spaceTraitor.sabotage) || busy}
                    onClick={() => setSabotageMenuOpen((v) => !v)}
                    className={`h-12 px-3.5 rounded-xl border font-extrabold text-[11px] flex items-center gap-1.5 transition-colors ${
                      sabotageCooldownSec === 0 && !spaceTraitor.sabotage
                        ? 'bg-[#2A0B15]/95 border-rose-500/70 text-rose-200 hover:bg-rose-900/90'
                        : 'bg-[#0B111E]/85 border-slate-700 text-slate-500'
                    }`}
                  >
                    <Flame className="w-4 h-4" />
                    {sabotageCooldownSec > 0 ? `SAB ${sabotageCooldownSec}s` : 'SABOTAGE'}
                  </button>

                  <button
                    type="button"
                    disabled={!nearbyStasisTarget || stasisCooldownSec > 0 || busy}
                    onClick={() => {
                      if (!nearbyStasisTarget) return;
                      triggerHaptic(28);
                      void onAction('NEUTRALIZE_CREW', { targetUid: nearbyStasisTarget.uid });
                    }}
                    className={`h-12 px-4 rounded-xl border font-black text-[11px] flex items-center gap-1.5 transition-colors ${
                      nearbyStasisTarget && stasisCooldownSec === 0
                        ? 'bg-rose-600 border-rose-300 text-white shadow-[0_0_20px_rgba(244,63,94,0.6)]'
                        : 'bg-[#0B111E]/85 border-slate-700 text-slate-500'
                    }`}
                  >
                    <Zap className="w-4 h-4" />
                    {stasisCooldownSec > 0 ? `STASIS ${stasisCooldownSec}s` : 'STASIS'}
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2.5">
                <button
                  type="button"
                  onClick={() => setEmoteMenuOpen((v) => !v)}
                  className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-[#070E1A]/90 border border-slate-600/80 text-slate-200 hover:border-cyan-400 flex flex-col items-center justify-center gap-0.5 shrink-0"
                >
                  <Smile className="w-4 h-4" />
                  <span className="text-[8px] sm:text-[9px] font-extrabold">EMOTE</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleSprint}
                  className={`w-11 h-11 sm:w-12 sm:h-12 rounded-xl border flex flex-col items-center justify-center gap-0.5 shrink-0 ${
                    sprintActive
                      ? 'bg-cyan-500/25 border-cyan-300 text-cyan-200'
                      : 'bg-[#070E1A]/90 border-slate-600/80 text-slate-200'
                  }`}
                >
                  <Wind className="w-4 h-4" />
                  <span className="text-[8px] sm:text-[9px] font-extrabold">SPRINT</span>
                </button>

                <button
                  type="button"
                  disabled={!nearbyBeacon || busy}
                  onClick={() => {
                    if (!nearbyBeacon) return;
                    triggerHaptic(28);
                    void onAction('REPORT_SIGNAL', { beaconId: nearbyBeacon.id });
                  }}
                  className={`h-11 sm:h-12 px-2.5 sm:px-3.5 rounded-xl border font-black text-[10px] sm:text-[11px] flex items-center gap-1 shrink-0 ${
                    nearbyBeacon
                      ? 'bg-amber-500 border-amber-200 text-slate-950 shadow-[0_0_20px_rgba(245,158,11,0.55)]'
                      : 'bg-[#070E1A]/85 border-slate-700 text-slate-500'
                  }`}
                >
                  <Megaphone className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  <span>REPORT</span>
                </button>

                <button
                  type="button"
                  disabled={
                    !contextInteractable ||
                    (contextInteractable.kind === 'MEETING' && Boolean(contextInteractable.disabledReason)) ||
                    busy
                  }
                  onClick={handlePrimaryUse}
                  className={`h-12 sm:h-14 min-w-[74px] sm:min-w-[92px] px-3 sm:px-4 rounded-2xl border-2 font-black text-[11px] sm:text-xs flex items-center justify-center gap-1 sm:gap-1.5 transition-all shrink-0 ${
                    contextInteractable &&
                    !(contextInteractable.kind === 'MEETING' && contextInteractable.disabledReason)
                      ? contextInteractable.kind === 'FIX_SABOTAGE'
                        ? 'bg-rose-600 border-rose-200 text-white shadow-[0_0_22px_rgba(244,63,94,0.65)]'
                        : 'bg-cyan-500 border-cyan-100 text-slate-950 shadow-[0_0_22px_rgba(34,211,238,0.55)]'
                      : 'bg-[#070E1A]/85 border-slate-700 text-slate-500'
                  }`}
                >
                  {contextInteractable?.kind === 'CAMERAS' ? (
                    <Camera className="w-4 h-4" />
                  ) : contextInteractable?.kind === 'VENT' ? (
                    <Radio className="w-4 h-4" />
                  ) : (
                    <Wrench className="w-4 h-4" />
                  )}
                  <span>{contextInteractable ? contextInteractable.label : 'USE'}</span>
                </button>
              </div>
            </div>
          )}

          {securityCamIdx !== null && (
            <div className="absolute inset-0 z-30 pointer-events-none flex flex-col justify-between p-4 pt-16">
              <div className="flex items-center justify-between">
                <div className="px-3 py-1.5 rounded-lg bg-[#050C17]/92 border border-cyan-400/50 flex items-center gap-2 text-xs font-black text-cyan-200">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                  {SHIP_SECURITY_CAMERAS[securityCamIdx]?.label}
                </div>
                <button
                  type="button"
                  onClick={() => setSecurityCamIdx(null)}
                  className="pointer-events-auto px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black flex items-center gap-1.5"
                >
                  <X className="w-4 h-4" /> Exit Cams
                </button>
              </div>
              <div className="pointer-events-auto self-center flex items-center gap-2 rounded-2xl bg-[#050C17]/92 border border-cyan-400/35 p-2">
                {SHIP_SECURITY_CAMERAS.map((cam, idx) => (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => setSecurityCamIdx(idx)}
                    className={`px-3 py-2 rounded-xl text-[11px] font-extrabold ${
                      securityCamIdx === idx
                        ? 'bg-cyan-500 text-slate-950'
                        : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    CAM 0{idx + 1}
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeTaskModal && (
            <div className="absolute inset-0 z-40 bg-[#030712]/80 flex items-center justify-center p-4">
              <div className="w-full max-w-sm rounded-2xl bg-[#081224] border-2 border-cyan-400/50 p-5 text-center">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-widest text-cyan-300">
                    {activeTaskModal.mode === 'SABOTAGE' ? 'EMERGENCY REPAIR' : 'SHIP CONSOLE'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTaskModal(null)}
                    className="w-7 h-7 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <h3 className="text-base font-black text-white">{activeTaskModal.title}</h3>
                <p className="text-xs text-slate-300 mt-1 mb-4">{activeTaskModal.prompt}</p>
                <div className="grid grid-cols-3 gap-3 mb-3">
                  {[0, 1, 2].map((idx) => {
                    const done = idx < activeTaskModal.step;
                    const active = idx === activeTaskModal.step;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleTaskCalibrationTap(idx)}
                        className={`h-16 rounded-xl border-2 font-black text-sm flex flex-col items-center justify-center gap-1 transition-all ${
                          done
                            ? 'bg-emerald-500/25 border-emerald-400 text-emerald-300'
                            : active
                              ? 'bg-cyan-500/25 border-cyan-300 text-white scale-105 shadow-[0_0_16px_rgba(34,211,238,0.45)]'
                              : 'bg-slate-900 border-slate-700 text-slate-500'
                        }`}
                      >
                        {done ? <CheckCircle2 className="w-5 h-5" /> : <span>0{idx + 1}</span>}
                        <span className="text-[9px]">{done ? 'SYNCED' : active ? 'TAP' : 'LOCK'}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="text-[10px] font-bold text-slate-400">
                  Calibration {activeTaskModal.step} / 3
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {spaceTraitor.phase === 'MEETING' && spaceTraitor.meeting && (
        <div className="absolute inset-x-3 bottom-3 z-30 flex justify-center pointer-events-none">
          <div className="pointer-events-auto w-full max-w-3xl rounded-2xl bg-[#071020]/94 border border-cyan-400/40 p-3.5 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5 pb-2 border-b border-slate-700/80">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-[10px] font-black text-amber-300">
                  {spaceTraitor.meeting.reason === 'STASIS_REPORT'
                    ? 'STASIS SIGNAL REPORTED'
                    : 'EMERGENCY MEETING'}
                </span>
                <span className="text-xs font-bold text-white">
                  Called by {spaceTraitor.meeting.callerName}
                  {spaceTraitor.meeting.reportedVictimName
                    ? ` · ${spaceTraitor.meeting.reportedVictimName} in stasis`
                    : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-black text-cyan-300 tabular-nums">
                  {meetingRemainingSec}s
                </span>
                {isAlive && !myMeetingVote && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onAction('SKIP_VOTE')}
                    className="px-3 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-[11px] font-extrabold text-white"
                  >
                    Skip Vote
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2 max-h-40 overflow-y-auto">
              {Object.values(spaceTraitor.players).map((p) => {
                const hasVoted = Boolean(spaceTraitor.meeting?.votes[p.uid]);
                const isMyPick = myMeetingVote === p.uid;
                const isSpeakingNow = speakingSet.has(p.uid);
                return (
                  <div
                    key={p.uid}
                    className={`rounded-xl border p-2 flex flex-col justify-between gap-1.5 ${
                      !p.alive
                        ? 'bg-slate-900/70 border-slate-800 opacity-50'
                        : isMyPick
                          ? 'bg-rose-950/80 border-rose-400'
                          : isSpeakingNow
                            ? 'bg-[#0C223A] border-cyan-300'
                            : 'bg-[#0C182B] border-slate-700/80'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/60"
                        style={{ backgroundColor: p.suitColor }}
                      />
                      <span className="text-[11px] font-bold text-white truncate">
                        {p.username}
                      </span>
                      {isSpeakingNow && <Mic className="w-3 h-3 text-cyan-300 shrink-0" />}
                    </div>

                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[9px] font-bold text-slate-400">
                        {!p.alive ? p.lifeState : hasVoted ? 'VOTED' : p.colorName}
                      </span>
                      {isAlive && p.alive && !myMeetingVote && p.uid !== myUid && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onAction('CAST_VOTE', { targetUid: p.uid })}
                          className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-[10px] font-black text-white"
                        >
                          Vote
                        </button>
                      )}
                      {isMyPick && (
                        <span className="text-[9px] font-black text-rose-300">YOUR VOTE</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {spaceTraitor.phase === 'EJECTION' && spaceTraitor.ejection && (
        <div className="absolute inset-x-4 bottom-6 z-30 flex justify-center pointer-events-none">
          <div className="max-w-lg w-full rounded-2xl bg-[#050C18]/92 border border-cyan-400/40 px-6 py-4 text-center">
            <div className="text-[10px] font-extrabold uppercase tracking-[0.28em] text-cyan-300">
              AIRLOCK VOTE RESULT
            </div>
            {spaceTraitor.ejection.ejectedName ? (
              <>
                <h3 className="text-xl font-black text-white mt-1">
                  {spaceTraitor.ejection.ejectedName} floated into deep space.
                </h3>
                <p
                  className={`text-xs font-extrabold mt-1 ${
                    spaceTraitor.ejection.wasTraitor ? 'text-emerald-300' : 'text-amber-300'
                  }`}
                >
                  {spaceTraitor.ejection.wasTraitor
                    ? 'They WERE a Space Traitor!'
                    : 'They were NOT a Space Traitor.'}
                </p>
              </>
            ) : (
              <h3 className="text-lg font-black text-slate-100 mt-1">
                No one was ejected ({spaceTraitor.ejection.reason === 'TIE' ? 'Vote Tied' : 'Skipped'}).
              </h3>
            )}
          </div>
        </div>
      )}

      {(spaceTraitor.phase === 'ENDED' || isFinished) && (
        <div className="absolute inset-x-4 bottom-4 z-30 flex justify-center pointer-events-none">
          <div className="pointer-events-auto w-full max-w-xl rounded-2xl bg-[#071020]/95 border-2 border-cyan-400/50 p-4 text-center shadow-2xl">
            <div className="flex items-center justify-center gap-2 mb-1">
              <Trophy
                className={`w-5 h-5 ${
                  spaceTraitor.winnerTeam === spaceTraitor.myRole
                    ? 'text-amber-400'
                    : 'text-slate-400'
                }`}
              />
              <span className="text-[11px] font-black tracking-[0.25em] uppercase text-cyan-300">
                {spaceTraitor.winnerTeam === 'TRAITOR' ? 'SPACE TRAITORS WIN' : 'CREW VICTORY'}
              </span>
            </div>

            <h2 className="text-2xl font-black text-white">
              {spaceTraitor.winnerTeam === spaceTraitor.myRole ? 'MISSION VICTORY' : 'MISSION DEFEAT'}
            </h2>
            {spaceTraitor.winReason && (
              <p className="text-xs text-slate-300 mt-0.5">{spaceTraitor.winReason}</p>
            )}

            {spaceTraitor.revealedRoles && (
              <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
                {Object.values(spaceTraitor.players).map((p) => {
                  const role = spaceTraitor.revealedRoles?.[p.uid] || 'CREW';
                  return (
                    <span
                      key={p.uid}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-extrabold ${
                        role === 'TRAITOR'
                          ? 'bg-rose-950/90 border-rose-500/70 text-rose-200'
                          : 'bg-slate-800/90 border-slate-600 text-slate-200'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: p.suitColor }}
                      />
                      {p.username} · {role}
                    </span>
                  );
                })}
              </div>
            )}

            <div className="mt-3 flex items-center justify-center gap-4 text-xs font-bold">
              {mode === 'PAID' && payouts && payouts.length > 0 ? (
                <div className="flex items-center gap-1.5 text-amber-300">
                  <CoinIcon size="sm" />
                  <span>Prize Pool Distributed: {prizeCoins.toLocaleString()} Coins</span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-cyan-300">
                  <Sparkles className="w-4 h-4" />
                  <span>Friendly Match · +{xpAwarded || 25} XP</span>
                </div>
              )}
            </div>

            <div className="mt-3.5 flex items-center justify-center gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={onPlayAgain}
                className="px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-black"
              >
                Play Again
              </button>
              <button
                type="button"
                onClick={onExit}
                className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white text-xs font-extrabold"
              >
                Exit to Hub
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
