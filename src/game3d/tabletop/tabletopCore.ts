import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {
  getQualityCaps,
  logPerformanceSnapshot,
  mark3DSceneExitedCleanly,
  mark3DSceneStarted,
  stepDownQualityTier,
  type GraphicsQualityTier,
} from '../../lib/graphicsSettings';
import { detectSoftwareWebGL, disposeObject3D } from '../voxelCharacter';
import { createTabletopMaterialSet, type TabletopMaterialSet } from './tabletopMaterials';

export interface TabletopEngineContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  materials: TabletopMaterialSet;
  isSoftware: boolean;
  qualityTier: GraphicsQualityTier;
  enableShadows: boolean;
  maxTextureSize: number;
  maxAnisotropy: number;
  keySpot: THREE.SpotLight;
  tablePlane: THREE.Plane;
  raycastTablePlane: (clientX: number, clientY: number, out: THREE.Vector3) => boolean;
}

export interface TabletopEngineOptions {
  container: HTMLElement;
  sceneTag: string;
  qualityTier: GraphicsQualityTier;
  bgColor: string;
  fogDensity: number;
  tableSurfaceY?: number;
  /** Fixed camera position tilted ~35° over the table */
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  fov?: number;
  spotColor?: string;
  spotIntensity?: number;
  spotPos?: [number, number, number];
  warmFillColor?: string;
  warmFillPos?: [number, number, number];
  hemiSky?: string;
  hemiGround?: string;
  onContextLost: () => void;
  onQualityDowngraded?: (nextTier: GraphicsQualityTier) => void;
}

export interface TabletopEngineRuntime {
  ctx: TabletopEngineContext;
  startLoop: (onFrame: (dt: number, elapsed: number) => void) => void;
  setQualityTier: (tier: GraphicsQualityTier) => void;
  dispose: () => void;
}

const _ndc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();

/**
 * Core lightweight Three.js tabletop engine shared by Ludo, Carrom, 8 Ball Pool, and Chess:
 * - Fixed ~35° overhead camera in landscape.
 * - RoomEnvironment reflections, ACES tone mapping, key spotlight with soft shadows, warm fill, fog.
 * - High-only floating dust particles & subtle UnrealBloomPass on lamps (skipped on Software WebGL).
 * - Adaptive quality monitor: automatically steps down if real GPU FPS drops under 30.
 * - Full GPU disposal (`disposeObject3D` + `composer.dispose()` + `renderer.dispose()` + `forceContextLoss()`).
 */
export function createTabletopEngine(options: TabletopEngineOptions): TabletopEngineRuntime {
  const {
    container,
    sceneTag,
    bgColor,
    fogDensity,
    tableSurfaceY = 0,
    cameraPos,
    cameraTarget,
    fov = 38,
    spotColor = '#FFF2D6',
    spotIntensity = 65,
    spotPos = [0.6, 8.2, 1.4],
    warmFillColor = '#FDBA74',
    warmFillPos = [-5.2, 4.2, -2.8],
    hemiSky = '#CBE2FF',
    hemiGround = '#2B1B12',
    onContextLost,
    onQualityDowngraded,
  } = options;

  let currentTier: GraphicsQualityTier = options.qualityTier;
  const requestedCaps = getQualityCaps(currentTier);

  const renderer = new THREE.WebGLRenderer({
    antialias: requestedCaps.antialias,
    alpha: false,
    powerPreference: currentTier === 'low' ? 'low-power' : 'high-performance',
  });

  mark3DSceneStarted(sceneTag);
  const isSoftware = detectSoftwareWebGL(renderer);
  let activeCaps = getQualityCaps(isSoftware ? 'low' : currentTier);
  let enableShadows = activeCaps.shadows && !isSoftware;

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = enableShadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(
    isSoftware ? 1 : Math.min(window.devicePixelRatio || 1, activeCaps.maxDpr)
  );

  const initW = Math.max(container.clientWidth, 320);
  const initH = Math.max(container.clientHeight, 200);
  renderer.setSize(initW, initH);
  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(bgColor);
  scene.fog = new THREE.FogExp2(bgColor, fogDensity);

  const camera = new THREE.PerspectiveCamera(fov, initW / initH, 0.1, 65);
  camera.position.set(...cameraPos);
  camera.lookAt(...cameraTarget);

  // Studio environment reflections (PMREM RoomEnvironment)
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  const envRT = pmrem.fromScene(envScene, 0.04);
  envScene.dispose();
  scene.environment = envRT.texture;
  scene.environmentIntensity =
    activeCaps.tier === 'ultra' ? 1.42 : activeCaps.tier === 'high' ? 1.28 : 1.0;
  pmrem.dispose();

  // Balanced 3-point tabletop lighting rig
  const hemi = new THREE.HemisphereLight(hemiSky, hemiGround, 0.72);
  scene.add(hemi);

  const keySpot = new THREE.SpotLight(spotColor, spotIntensity, 28, Math.PI / 3.4, 0.52, 1.5);
  keySpot.position.set(...spotPos);
  keySpot.target.position.set(...cameraTarget);
  keySpot.castShadow = enableShadows;
  keySpot.shadow.mapSize.set(activeCaps.shadowMapSize, activeCaps.shadowMapSize);
  keySpot.shadow.camera.near = 2.0;
  keySpot.shadow.camera.far = 20;
  keySpot.shadow.bias = -0.00045;
  keySpot.shadow.normalBias = 0.022;
  scene.add(keySpot, keySpot.target);

  const warmFill = new THREE.PointLight(warmFillColor, 12, 18, 1.6);
  warmFill.position.set(...warmFillPos);
  scene.add(warmFill);

  const rimLight = new THREE.DirectionalLight(
    '#93C5FD',
    activeCaps.tier === 'ultra' ? 0.72 : activeCaps.tier === 'high' ? 0.62 : 0.48
  );
  rimLight.position.set(5.5, 5.0, -6.0);
  scene.add(rimLight);

  // High-quality atmospheric floating dust motes under the lamp
  const dustCount = 96;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustPhases = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = (Math.random() - 0.5) * 9.5;
    dustPositions[i * 3 + 1] = 0.5 + Math.random() * 4.5;
    dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 7.0;
    dustPhases[i] = Math.random() * Math.PI * 2;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dustMat = new THREE.PointsMaterial({
    color: '#FFE9B8',
    size: 0.048,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  const isHighOrUltra = activeCaps.tier === 'high' || activeCaps.tier === 'ultra';
  dustPoints.visible = !isSoftware && isHighOrUltra;
  scene.add(dustPoints);

  // Crisp ACES UnrealBloomPass + OutputPass ONLY on High/Ultra quality & real GPU
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  const setupComposer = (w: number, h: number) => {
    if (isSoftware) return;
    const bloomEnabled = activeCaps.bloom;
    if (!composer) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(w / 2, h / 2),
        activeCaps.tier === 'ultra' ? 0.36 : 0.32,
        0.44,
        0.85
      );
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
    }
    composer.setSize(w, h);
    if (bloomPass) {
      bloomPass.resolution.set(w / 2, h / 2);
      bloomPass.strength = activeCaps.tier === 'ultra' ? 0.36 : 0.32;
      bloomPass.enabled = bloomEnabled;
    }
  };
  if (!isSoftware && activeCaps.bloom) {
    setupComposer(initW, initH);
  }

  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const materials = createTabletopMaterialSet(
    activeCaps.maxTextureSize,
    maxAniso,
    !isSoftware && activeCaps.tier !== 'low'
  );

  const tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -tableSurfaceY);

  const raycastTablePlane = (clientX: number, clientY: number, out: THREE.Vector3): boolean => {
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    _raycaster.setFromCamera(_ndc, camera);
    return _raycaster.ray.intersectPlane(tablePlane, out) !== null;
  };

  const applyQualityTier = (tier: GraphicsQualityTier) => {
    currentTier = tier;
    activeCaps = getQualityCaps(isSoftware ? 'low' : tier);
    enableShadows = activeCaps.shadows && !isSoftware;
    const highPlus = activeCaps.tier === 'high' || activeCaps.tier === 'ultra';

    renderer.setPixelRatio(
      isSoftware ? 1 : Math.min(window.devicePixelRatio || 1, activeCaps.maxDpr)
    );
    renderer.shadowMap.enabled = enableShadows;
    keySpot.castShadow = enableShadows;
    scene.environmentIntensity =
      activeCaps.tier === 'ultra' ? 1.42 : activeCaps.tier === 'high' ? 1.28 : 1.0;
    rimLight.intensity =
      activeCaps.tier === 'ultra' ? 0.72 : activeCaps.tier === 'high' ? 0.62 : 0.48;
    dustPoints.visible = !isSoftware && highPlus;

    if (!isSoftware && activeCaps.bloom) {
      setupComposer(renderer.domElement.clientWidth || initW, renderer.domElement.clientHeight || initH);
    } else if (bloomPass) {
      bloomPass.enabled = false;
    }

    ctx.qualityTier = activeCaps.tier;
    ctx.enableShadows = enableShadows;
  };

  const ctx: TabletopEngineContext = {
    scene,
    camera,
    renderer,
    materials,
    isSoftware,
    qualityTier: activeCaps.tier,
    enableShadows,
    maxTextureSize: activeCaps.maxTextureSize,
    maxAnisotropy: maxAniso,
    keySpot,
    tablePlane,
    raycastTablePlane,
  };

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

  const dom = renderer.domElement;
  const handleContextLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    stopLoop();
    logPerformanceSnapshot(`webglcontextlost (${sceneTag})`, `quality=${currentTier}`);
    onContextLost();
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
    if (composer) {
      composer.setSize(rect.width, rect.height);
      bloomPass?.resolution.set(rect.width / 2, rect.height / 2);
    }
  });
  ro.observe(container);

  function scheduleAfterDraw(cb: () => void) {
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
      // fallback
    }
    rafId = requestAnimationFrame(cb);
  }

  const startLoop = (onFrame: (dt: number, elapsed: number) => void) => {
    const startMs = performance.now();
    let prevMs = startMs;
    let lastRenderMs = 0;

    // Adaptive FPS monitor (drops quality automatically if real GPU FPS < 30 for 2.5s)
    let fpsWindowStart = startMs;
    let fpsFrames = 0;
    let lowFpsStreak = 0;

    if (!isSoftware) {
      try {
        renderer.compile(scene, camera);
      } catch {
        // ignore shader prewarm errors
      }
    }

    const tick = (now: number) => {
      if (disposed || lost) return;
      const minFrameMs = Math.max(16, Math.round(1000 / activeCaps.targetFps));
      if (!isSoftware && now - lastRenderMs < minFrameMs) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - prevMs) * 0.001));
      prevMs = now;
      lastRenderMs = now;
      const elapsed = (now - startMs) * 0.001;

      // Subtle floating dust drift on High quality
      if (dustPoints.visible) {
        const posAttr = dustGeo.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < dustCount; i++) {
          const ph = dustPhases[i];
          posAttr.setY(i, posAttr.getY(i) + Math.sin(elapsed * 0.65 + ph) * 0.0012);
          posAttr.setX(i, posAttr.getX(i) + Math.cos(elapsed * 0.45 + ph) * 0.0009);
        }
        posAttr.needsUpdate = true;
      }

      onFrame(dt, elapsed);

      if (!isSoftware && composer && bloomPass && bloomPass.enabled) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

      if (!loggedFirstFrame) {
        loggedFirstFrame = true;
        lastDrawCalls = renderer.info.render.calls;
        logPerformanceSnapshot(
          `3D tabletop (${sceneTag})`,
          `drawCalls=${lastDrawCalls} quality=${activeCaps.tier}`
        );
      }

      // Adaptive quality check on real GPUs
      if (!isSoftware && activeCaps.tier !== 'low') {
        fpsFrames += 1;
        const span = now - fpsWindowStart;
        if (span >= 1250) {
          const measuredFps = (fpsFrames * 1000) / span;
          fpsFrames = 0;
          fpsWindowStart = now;
          if (measuredFps < 30) {
            lowFpsStreak += 1;
            if (lowFpsStreak >= 2) {
              lowFpsStreak = 0;
              const nextTier = stepDownQualityTier(activeCaps.tier);
              if (nextTier) {
                applyQualityTier(nextTier);
                onQualityDowngraded?.(nextTier);
              }
            }
          } else {
            lowFpsStreak = 0;
          }
        }
      }

      if (isSoftware) {
        scheduleAfterDraw(() => tick(performance.now()));
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
  };

  return {
    ctx,
    startLoop,
    setQualityTier: applyQualityTier,
    dispose() {
      if (disposed) return;
      disposed = true;
      stopLoop();
      ro.disconnect();
      dom.removeEventListener('webglcontextlost', handleContextLost, false);
      window.removeEventListener('pagehide', handlePageHide);
      composer?.dispose();
      materials.dispose();
      disposeObject3D(scene);
      envRT.dispose();
      renderer.dispose();
      try {
        renderer.forceContextLoss();
      } catch {
        // ignore
      }
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
      mark3DSceneExitedCleanly(sceneTag, `drawCalls=${lastDrawCalls}`);
    },
  };
}
