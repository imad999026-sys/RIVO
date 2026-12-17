import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { VoxelCharacterConfig } from '../../config/gamesConfig';
import {
  getQualityCaps,
  logPerformanceSnapshot,
  mark3DSceneExitedCleanly,
  mark3DSceneStarted,
  runGpuFrameTimeProbe,
  setGraphicsPreference,
  useGraphicsQuality,
} from '../../lib/graphicsSettings';
import {
  animateVoxelCharacter,
  buildVoxelCharacter,
  detectSoftwareWebGL,
  disposeObject3D,
  type VoxelAnimState,
  type VoxelCharacterRig,
} from '../../game3d/voxelCharacter';

export interface VoxelStagePlayer {
  id: string;
  label?: string;
  config: VoxelCharacterConfig;
  state?: VoxelAnimState;
}

export default function VoxelCharacterCanvas({
  config,
  players,
  animState = 'idle',
  heightClass = 'h-48',
  interactive = true,
  className = '',
}: {
  config?: VoxelCharacterConfig;
  players?: VoxelStagePlayer[];
  animState?: VoxelAnimState;
  heightClass?: string;
  interactive?: boolean;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { preference, effectiveQuality } = useGraphicsQuality();
  const [contextLost, setContextLost] = useState(false);
  const [retrySeed, setRetrySeed] = useState(0);

  const roster: VoxelStagePlayer[] =
    players && players.length > 0
      ? players
      : config
        ? [{ id: 'self', config, state: animState }]
        : [];

  const rosterKey = JSON.stringify(roster);

  useEffect(() => {
    if (preference === 'auto') {
      void runGpuFrameTimeProbe(1000);
    }
  }, [preference]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || roster.length === 0 || contextLost) return;

    const caps = getQualityCaps(effectiveQuality);
    const sceneTag = roster.length > 1 ? 'lobby:lineup' : 'character:editor';

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: caps.antialias,
        alpha: true,
        powerPreference: effectiveQuality === 'low' ? 'low-power' : 'high-performance',
      });
    } catch {
      setContextLost(true);
      return;
    }

    mark3DSceneStarted(sceneTag);
    const isSoftware = detectSoftwareWebGL(renderer);
    const effectiveCaps = getQualityCaps(isSoftware ? 'low' : effectiveQuality);

    renderer.setPixelRatio(
      isSoftware ? 1 : Math.min(window.devicePixelRatio || 1, effectiveCaps.maxDpr)
    );
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = effectiveCaps.shadows && !isSoftware;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(container.clientWidth, 180);
    const height = Math.max(container.clientHeight, 140);
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#09101E');
    scene.fog = new THREE.FogExp2('#09101E', 0.085);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new RoomEnvironment();
    const envRT = pmrem.fromScene(envScene, 0.04);
    envScene.dispose();
    scene.environment = envRT.texture;
    scene.environmentIntensity =
      effectiveCaps.tier === 'ultra' ? 1.4 : effectiveCaps.tier === 'high' ? 1.25 : 1.0;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 40);
    const count = Math.min(roster.length, 6);
    camera.position.set(0, 1.85, count > 1 ? 4.4 + count * 0.42 : 3.45);
    camera.lookAt(0, 0.92, 0);

    // Lighting
    const hemi = new THREE.HemisphereLight('#BAE6FD', '#0F172A', 0.85);
    scene.add(hemi);
    const key = new THREE.DirectionalLight('#FFF5E0', 1.75);
    key.position.set(3.5, 5.5, 4);
    key.castShadow = effectiveCaps.shadows && !isSoftware;
    key.shadow.mapSize.set(effectiveCaps.shadowMapSize, effectiveCaps.shadowMapSize);
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
    scene.add(key);
    const rim = new THREE.DirectionalLight('#38BDF8', effectiveCaps.tier === 'ultra' ? 1.35 : 1.15);
    rim.position.set(-4, 3, -3.5);
    scene.add(rim);

    // Glossy stage pedestal
    const stageGroup = new THREE.Group();
    const pedestalRadius = count > 1 ? 1.7 + count * 0.35 : 1.15;
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(pedestalRadius, pedestalRadius * 1.08, 0.24, 28),
      new THREE.MeshStandardMaterial({
        color: '#111D33',
        roughness: 0.28,
        metalness: 0.45,
      })
    );
    pedestal.position.y = -0.12;
    pedestal.receiveShadow = effectiveCaps.shadows && !isSoftware;
    stageGroup.add(pedestal);

    const glowRing = new THREE.Mesh(
      new THREE.TorusGeometry(pedestalRadius * 0.94, 0.032, 8, 36),
      new THREE.MeshStandardMaterial({
        color: '#38BDF8',
        emissive: '#38BDF8',
        emissiveIntensity: 1.5,
        roughness: 0.2,
      })
    );
    glowRing.rotation.x = Math.PI / 2;
    glowRing.position.y = 0.01;
    stageGroup.add(glowRing);

    const rigs: { rig: VoxelCharacterRig; state: VoxelAnimState; offset: number }[] = [];
    const spacing = count > 1 ? Math.min(1.22, 4.2 / count) : 0;
    roster.slice(0, 6).forEach((entry, i) => {
      const rig = buildVoxelCharacter(entry.config, {
        mergeStaticLegs: count > 1,
        maxTextureSize: effectiveCaps.maxTextureSize,
        castShadows: effectiveCaps.shadows && !isSoftware,
      });
      const x = (i - (count - 1) / 2) * spacing;
      const z = count > 2 ? -Math.abs(i - (count - 1) / 2) * 0.25 : 0;
      rig.root.position.set(x, 0, z);
      rig.root.rotation.y = count > 1 ? -x * 0.14 : 0.18;
      stageGroup.add(rig.root);
      rigs.push({
        rig,
        state: entry.state || animState,
        offset: i * 0.9,
      });
    });

    scene.add(stageGroup);

    // Drag-to-spin interaction
    let isDragging = false;
    let lastX = 0;
    let userYaw = 0;

    const onPointerDown = (e: PointerEvent) => {
      if (!interactive) return;
      isDragging = true;
      lastX = e.clientX;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      userYaw += dx * 0.012;
    };
    const onPointerUp = () => {
      isDragging = false;
    };

    const dom = renderer.domElement;
    if (interactive) {
      dom.style.touchAction = 'pan-y';
      dom.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
    }

    let rafId = 0;
    let swTimerId = 0;
    let disposed = false;
    let lost = false;
    let loggedFirstFrame = false;
    let lastDrawCalls = 0;

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (swTimerId) {
        window.clearTimeout(swTimerId);
        swTimerId = 0;
      }
    };

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      lost = true;
      stopLoop();
      logPerformanceSnapshot(`webglcontextlost (${sceneTag})`, `quality=${effectiveQuality}`);
      setContextLost(true);
    };

    const handlePageHide = () => {
      mark3DSceneExitedCleanly(sceneTag, 'pagehide');
    };

    dom.addEventListener('webglcontextlost', handleContextLost, false);
    window.addEventListener('pagehide', handlePageHide);

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width < 10 || rect.height < 10 || disposed || lost) return;
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
      renderer.setSize(rect.width, rect.height);
    });
    ro.observe(container);

    const startMs = performance.now();
    let lastRenderMs = 0;
    const minFrameMs = Math.max(16, Math.round(1000 / effectiveCaps.targetFps));

    function scheduleNextAfterDraw(cb: () => void) {
      if (disposed || lost) return;
      try {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (gl && typeof gl.fenceSync === 'function') {
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          const poll = () => {
            if (disposed || lost) {
              if (sync) gl.deleteSync(sync);
              return;
            }
            const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
            if (state === gl.UNSIGNALED) {
              swTimerId = window.setTimeout(poll, 6);
            } else {
              if (sync) gl.deleteSync(sync);
              swTimerId = window.setTimeout(cb, 80);
            }
          };
          swTimerId = window.setTimeout(poll, 6);
          return;
        }
      } catch {
        // fallback to rAF
      }
      rafId = requestAnimationFrame(tick);
    }

    const tick = (now: number) => {
      if (disposed || lost) return;
      if (!isSoftware && now - lastRenderMs < minFrameMs) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      lastRenderMs = now;
      const t = (now - startMs) * 0.001;

      if (!isDragging) {
        userYaw += count === 1 ? 0.004 : Math.sin(t * 0.5) * 0.0012;
      }
      stageGroup.rotation.y = count === 1 ? userYaw : Math.sin(t * 0.45) * 0.16 + userYaw * 0.35;

      for (const item of rigs) {
        animateVoxelCharacter(item.rig, t, item.state, item.offset);
      }

      renderer.render(scene, camera);

      if (!loggedFirstFrame) {
        loggedFirstFrame = true;
        lastDrawCalls = renderer.info.render.calls;
        logPerformanceSnapshot(
          `3D rendered (${sceneTag})`,
          `drawCalls=${lastDrawCalls} quality=${effectiveCaps.tier}`
        );
      }

      if (isSoftware) {
        scheduleNextAfterDraw(() => tick(performance.now()));
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      stopLoop();
      ro.disconnect();
      dom.removeEventListener('webglcontextlost', handleContextLost, false);
      window.removeEventListener('pagehide', handlePageHide);
      if (interactive) {
        dom.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
      }
      disposeObject3D(scene);
      envRT.dispose();
      renderer.dispose();
      try {
        renderer.forceContextLoss();
      } catch {
        // ignore if already lost
      }
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
      mark3DSceneExitedCleanly(sceneTag, `drawCalls=${lastDrawCalls}`);
    };
  }, [rosterKey, animState, interactive, effectiveQuality, contextLost, retrySeed]);

  const handleRetryContextLoss = () => {
    setGraphicsPreference('low');
    setContextLost(false);
    setRetrySeed((s) => s + 1);
  };

  return (
    <div
      className={`relative w-full ${heightClass} rounded-2xl overflow-hidden bg-[#09101E] border border-[#24364A] ${className}`}
    >
      {contextLost ? (
        <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-center p-4 bg-[#0B1220]">
          <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs font-bold text-white">Graphics reset</p>
            <p className="text-[11px] text-[#91A1B5] mt-0.5">
              Tap Retry to reload in Low graphics.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRetryContextLoss}
            className="min-h-[44px] px-4 rounded-xl bg-[#087FFF] hover:bg-[#38B6FF] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      ) : (
        <div ref={containerRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
      )}
      {roster.length > 1 && !contextLost && (
        <div className="absolute bottom-2 inset-x-2 flex items-center justify-center gap-1.5 pointer-events-none flex-wrap">
          {roster.slice(0, 6).map((p) => (
            <span
              key={p.id}
              className="px-2 py-0.5 rounded-md bg-[#070A10]/80 border border-white/10 text-[10px] font-bold text-[#E2E8F0] truncate max-w-[92px]"
            >
              {p.label || 'Player'}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
