import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  getQualityCaps,
  stepDownQualityTier,
  type GraphicsQualityTier,
} from '../../lib/graphicsSettings';
import {
  getKartCarSpec,
  type KartCarId,
  type KartPaintId,
} from '../../config/kartGarageConfig';
import {
  KART_RACE_TOTAL_LAPS,
  KART_TRACK_CHECKPOINTS,
  KART_TRACK_CHECKPOINT_COUNT,
  KART_TRACK_HALF_WIDTH,
  KART_TRACK_NITRO_PADS,
  projectPointOntoTrack,
} from '../../config/kartTrackConfig';
import { buildSportsCarRig, type CarRig } from './carModels';
import { buildGoldenHourCityCircuit, type BuiltCityCircuit } from './trackBuilder';
import { KartRaceAudioEngine } from './raceAudio';

export interface KartRaceInitialRacer {
  uid: string;
  username: string;
  isBot: boolean;
  carId: KartCarId;
  paintId: KartPaintId;
  x: number;
  z: number;
  yaw: number;
  lap: number;
  nextCheckpoint: number;
  finishRank: number | null;
}

export interface KartServerSnapshotRacer {
  uid: string;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  steer: number;
  drifting: boolean;
  nitroActive: boolean;
  heldItem?: 'TURBO' | 'SHIELD' | 'SHOCKWAVE' | null;
  turboActive?: boolean;
  shieldActive?: boolean;
  slowedActive?: boolean;
  lap: number;
  nextCheckpoint: number;
  totalProgress: number;
  finishRank: number | null;
  finishedAtMs: number | null;
}

export interface KartServerItemBoxSnapshot {
  id: string;
  x: number;
  z: number;
  readyAtMs: number;
}

export interface KartServerSnapshot {
  trackId?: string;
  phase: 'COUNTDOWN' | 'RACING' | 'FINISHED';
  countdownEndsAtMs: number;
  liveOrder: string[];
  finishOrder: string[];
  itemBoxes?: KartServerItemBoxSnapshot[];
  lastItemEvent?: { seq: number; uid: string; username: string; item: 'TURBO' | 'SHIELD' | 'SHOCKWAVE'; atMs: number } | null;
  racers: KartServerSnapshotRacer[];
}

export interface KartInputControls {
  steer: number; // -1 (left) .. +1 (right)
  gas: boolean;
  brake: boolean;
  drift: boolean;
  nitro: boolean;
  autoGas: boolean;
}

export interface KartLiveHudSnapshot {
  phase: 'COUNTDOWN' | 'RACING' | 'FINISHED';
  countdownNumber: number; // 3, 2, 1, 0 (GO)
  speedKmh: number;
  lap: number;
  totalLaps: number;
  position: number;
  totalRacers: number;
  nitroPct: number;
  nitroActive: boolean;
  heldItem: 'TURBO' | 'SHIELD' | 'SHOCKWAVE' | null;
  turboActive: boolean;
  shieldActive: boolean;
  slowedActive: boolean;
  drifting: boolean;
  localFinished: boolean;
  minimapRacers: {
    uid: string;
    x: number;
    z: number;
    isMe: boolean;
    color: string;
  }[];
}

export interface KartRaceController {
  setControls: (partial: Partial<KartInputControls>) => void;
  triggerNitro: () => void;
  unlockAudio: () => void;
  applyServerSnapshot: (snapshot: KartServerSnapshot) => void;
  setQualityTier: (tier: GraphicsQualityTier) => void;
  dispose: () => void;
}

interface RemoteCarState {
  uid: string;
  rig: CarRig;
  x: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  speed: number;
  steer: number;
  drifting: boolean;
  nitroActive: boolean;
  lap: number;
  nextCheckpoint: number;
  finishRank: number | null;
  colorHex: string;
}

interface SmokeParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

const _camPosTarget = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

export function mountKartRaceEngine(params: {
  container: HTMLDivElement;
  myUid: string;
  trackId?: string;
  initialPhase: 'COUNTDOWN' | 'RACING' | 'FINISHED';
  countdownEndsAtMs: number;
  racers: KartRaceInitialRacer[];
  qualityTier: GraphicsQualityTier;
  onSendLocalState: (state: {
    x: number;
    z: number;
    yaw: number;
    speed: number;
    steer: number;
    drifting: boolean;
    nitroActive: boolean;
  }) => void;
  onHudUpdate: (hud: KartLiveHudSnapshot) => void;
  onQualityDowngraded?: (nextTier: GraphicsQualityTier) => void;
  onContextLost?: () => void;
}): KartRaceController {
  const { container, myUid } = params;
  const isSoftwareGl = detectSoftwareWebGL();
  let currentQuality: GraphicsQualityTier = params.qualityTier;

  // 1. Renderer & Color Pipeline
  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl && currentQuality !== 'low',
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = !isSoftwareGl && currentQuality !== 'low';
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const applyPixelRatio = () => {
    const caps = getQualityCaps(isSoftwareGl ? 'low' : currentQuality);
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, caps.maxDpr)
    );
  };
  applyPixelRatio();
  renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);

  const onCtxLost = (e: Event) => {
    e.preventDefault();
    params.onContextLost?.();
  };
  renderer.domElement.addEventListener('webglcontextlost', onCtxLost);

  // 2. Scene, Track-Themed Fog & Studio RoomEnvironment Reflections
  const scene = new THREE.Scene();

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity =
    currentQuality === 'ultra' ? 1.52 : currentQuality === 'high' ? 1.35 : 1.0;
  pmrem.dispose();

  // 3. Build Selected Circuit Theme first so fog/sky/sun stay matched
  const circuit: BuiltCityCircuit = buildGoldenHourCityCircuit(
    renderer,
    currentQuality,
    params.trackId || 'golden_circuit'
  );
  scene.background = new THREE.Color(circuit.trackTheme.fogHex);
  scene.fog = new THREE.FogExp2(circuit.trackTheme.fogHex, circuit.trackTheme.fogDensity);
  scene.add(circuit.group);

  // 4. Low Sun + Cool Sky Hemisphere Fill
  const hemi = new THREE.HemisphereLight(
    circuit.trackTheme.id === 'neon_harbor' ? 0x38bdf8 : 0x88b4e8,
    0x4b362b,
    0.85
  );
  scene.add(hemi);

  const sunLight = new THREE.DirectionalLight(
    circuit.trackTheme.sunLightHex,
    circuit.trackTheme.sunIntensity
  );
  sunLight.position.set(160, 46, -120); // Low sun casting dramatic shadows
  sunLight.castShadow = !isSoftwareGl && currentQuality !== 'low';
  const shadowSize = getQualityCaps(isSoftwareGl ? 'low' : currentQuality).shadowMapSize;
  sunLight.shadow.mapSize.set(shadowSize, shadowSize);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 260;
  const d = 55;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.00045;
  sunLight.shadow.normalBias = 0.024;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // 5. Chase Camera
  const camera = new THREE.PerspectiveCamera(
    60,
    Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
    0.3,
    750
  );

  // 6. Audio Synthesizer
  const audio = new KartRaceAudioEngine();

  // 7. Build Player & Rival Sports Cars
  const myInitial = params.racers.find((r) => r.uid === myUid) || params.racers[0];
  const myCarSpec = getKartCarSpec(myInitial.carId);
  const myCarRig = buildSportsCarRig(myInitial.carId, myInitial.paintId, {
    castShadow: !isSoftwareGl,
    isSoftwareGl,
    qualityTier: currentQuality,
  });
  myCarRig.root.position.set(myInitial.x, 0, myInitial.z);
  myCarRig.root.rotation.y = myInitial.yaw;
  scene.add(myCarRig.root);

  const remoteCars = new Map<string, RemoteCarState>();
  const paintPaletteFallback = ['#38BDF8', '#F59E0B', '#10B981', '#F43F5E', '#A855F7', '#F97316'];
  params.racers.forEach((r, idx) => {
    if (r.uid === myUid) return;
    const rig = buildSportsCarRig(r.carId, r.paintId, {
      castShadow: !isSoftwareGl && currentQuality !== 'low',
      isSoftwareGl,
      qualityTier: currentQuality,
    });
    rig.root.position.set(r.x, 0, r.z);
    rig.root.rotation.y = r.yaw;
    scene.add(rig.root);
    remoteCars.set(r.uid, {
      uid: r.uid,
      rig,
      x: r.x,
      z: r.z,
      yaw: r.yaw,
      targetX: r.x,
      targetZ: r.z,
      targetYaw: r.yaw,
      speed: 0,
      steer: 0,
      drifting: false,
      nitroActive: false,
      lap: r.lap,
      nextCheckpoint: r.nextCheckpoint,
      finishRank: r.finishRank,
      colorHex: paintPaletteFallback[idx % paintPaletteFallback.length],
    });
  });

  // 8. Drift Smoke Particle Pool + Skid Marks Pool (zero per-frame GC allocations!)
  const smokePoolSize =
    currentQuality === 'ultra'
      ? 96
      : currentQuality === 'high'
        ? 72
        : currentQuality === 'medium'
          ? 42
          : 18;
  const smokeGeo = new THREE.SphereGeometry(0.32, 6, 6);
  const smokeMatTemplate = new THREE.MeshBasicMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const smokeParticles: SmokeParticle[] = [];
  for (let i = 0; i < smokePoolSize; i++) {
    const m = new THREE.Mesh(smokeGeo, smokeMatTemplate.clone());
    m.visible = false;
    scene.add(m);
    smokeParticles.push({ mesh: m, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.55 });
  }
  let smokeCursor = 0;

  const skidPoolSize =
    currentQuality === 'low' ? 40 : currentQuality === 'ultra' ? 150 : 110;
  const skidGeo = new THREE.PlaneGeometry(0.36, 1.35);
  skidGeo.rotateX(-Math.PI / 2);
  const skidMat = new THREE.MeshBasicMaterial({
    color: 0x0d0f14,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const skidInst = new THREE.InstancedMesh(skidGeo, skidMat, skidPoolSize);
  skidInst.frustumCulled = false;
  const skidDummy = new THREE.Object3D();
  for (let i = 0; i < skidPoolSize; i++) {
    skidDummy.position.set(0, -50, 0);
    skidDummy.scale.setScalar(0.01);
    skidDummy.updateMatrix();
    skidInst.setMatrixAt(i, skidDummy.matrix);
  }
  skidInst.instanceMatrix.needsUpdate = true;
  scene.add(skidInst);
  let skidCursor = 0;

  const spawnDriftEffects = (carX: number, carZ: number, yaw: number, speed: number) => {
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    for (const side of [-0.88, 0.88]) {
      // Rear left / rear right wheel world position
      const wx = carX - sinY * 1.45 + cosY * side;
      const wz = carZ - cosY * 1.45 - sinY * side;

      // Smoke puff
      const sp = smokeParticles[smokeCursor];
      smokeCursor = (smokeCursor + 1) % smokeParticles.length;
      sp.mesh.position.set(wx, 0.28, wz);
      sp.mesh.scale.setScalar(0.65);
      sp.mesh.visible = true;
      sp.vx = -sinY * speed * 0.08 + (Math.random() - 0.5) * 1.8;
      sp.vy = 1.1 + Math.random() * 0.9;
      sp.vz = -cosY * speed * 0.08 + (Math.random() - 0.5) * 1.8;
      sp.life = 0.001;
      sp.maxLife = 0.5 + Math.random() * 0.25;

      // Skid mark stamp on asphalt
      skidDummy.position.set(wx, 0.055, wz);
      skidDummy.rotation.set(0, yaw, 0);
      skidDummy.scale.set(1, 1, Math.max(0.8, Math.min(2.2, speed * 0.04)));
      skidDummy.updateMatrix();
      skidInst.setMatrixAt(skidCursor, skidDummy.matrix);
      skidCursor = (skidCursor + 1) % skidPoolSize;
      skidInst.instanceMatrix.needsUpdate = true;
    }
  };

  // 9. Local Vehicle Physics State
  let racePhase: 'COUNTDOWN' | 'RACING' | 'FINISHED' = params.initialPhase;
  let countdownEndsAtMs = params.countdownEndsAtMs;
  let lastCountdownStage = -1;

  const localCar = {
    x: myInitial.x,
    z: myInitial.z,
    yaw: myInitial.yaw,
    vx: 0,
    vz: 0,
    speed: 0,
    steerVisual: 0,
    driftAngle: 0,
    drifting: false,
    driftCharge: 0,
    driftBoostTimer: 0,
    nitroCharge: 45, // Start with 45% nitro so players can test boost early
    nitroActive: false,
    heldItem: null as 'TURBO' | 'SHIELD' | 'SHOCKWAVE' | null,
    turboActive: false,
    shieldActive: false,
    slowedActive: false,
    lap: myInitial.lap || 1,
    nextCheckpoint: myInitial.nextCheckpoint || 1,
    passedCheckpoints: 0,
    localFinished: myInitial.finishRank !== null,
    finishRank: myInitial.finishRank,
    position: 1,
  };

  const nitroCooldowns = new Map<string, number>();
  let liveOrder: string[] = params.racers.map((r) => r.uid);

  const controls: KartInputControls = {
    steer: 0,
    gas: false,
    brake: false,
    drift: false,
    nitro: false,
    autoGas: true,
  };

  // Place initial chase camera directly behind player car on starting grid
  camera.position.set(
    localCar.x - Math.sin(localCar.yaw) * 10.5,
    4.6,
    localCar.z - Math.cos(localCar.yaw) * 10.5
  );
  camera.lookAt(localCar.x, 1.3, localCar.z);

  // 9b. High/Ultra Golden-Hour Bloom Post-Processing (real GPU only)
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  const isBloomTier = (q: GraphicsQualityTier) => q === 'high' || q === 'ultra';
  const ensureComposer = (w: number, h: number) => {
    if (isSoftwareGl || !isBloomTier(currentQuality)) return;
    if (!composer) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(w / 2, h / 2),
        currentQuality === 'ultra' ? 0.38 : 0.34,
        0.46,
        0.85
      );
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
    }
    composer.setSize(w, h);
    if (bloomPass) {
      bloomPass.resolution.set(w / 2, h / 2);
      bloomPass.strength = currentQuality === 'ultra' ? 0.38 : 0.34;
      bloomPass.enabled = isBloomTier(currentQuality);
    }
  };
  if (!isSoftwareGl && isBloomTier(currentQuality)) {
    ensureComposer(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));
  }

  // 10. Resize Observer
  const onResize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    if (composer) {
      composer.setSize(w, h);
    }
    if (bloomPass) {
      bloomPass.resolution.set(w / 2, h / 2);
    }
  };
  const ro = new ResizeObserver(onResize);
  ro.observe(container);

  // 11. Main Loop (Arcade-Realistic Physics + 15 Hz Network Sync + Adaptive FPS Guard)
  let disposed = false;
  let frameId = 0;
  let lastFrameMs = performance.now();
  let lastSyncMs = 0;
  let lastHudMs = 0;
  let smokeEmitAccum = 0;
  let collisionCooldown = 0;
  let lowFpsTimer = 0;
  let elapsedSec = 0;

  // Base physics tuned so Starter Hatch feels fast & punchy (~210 km/h display),
  // and Royal Emperor is at most +8% top speed / +10% accel / +10% handling.
  const BASE_MAX_SPEED = 59; // m/s (~212 km/h display)
  const BASE_ACCEL = 33;
  const BASE_HANDLING = 2.45;

  function stepLocalPhysics(dt: number, nowMs: number) {
    // Handle countdown transitions & gantry lights
    if (racePhase === 'COUNTDOWN') {
      const msLeft = countdownEndsAtMs - nowMs;
      let stage = 0;
      if (msLeft > 2200) stage = 1;
      else if (msLeft > 1200) stage = 2;
      else if (msLeft > 150) stage = 3;
      else stage = 4;

      if (stage !== lastCountdownStage) {
        lastCountdownStage = stage;
        circuit.setCountdownStage(stage);
        audio.playCountdownBeep(stage >= 4);
      }
      if (msLeft <= 0) {
        racePhase = 'RACING';
        circuit.setCountdownStage(4);
      } else {
        // Hold car on starting grid while revving engine slightly
        myCarRig.setBraking(false);
        myCarRig.setNitroActive(false, elapsedSec);
        audio.update({
          speedRatio: controls.gas ? 0.22 : 0.06,
          throttle: controls.gas ? 0.5 : 0.1,
          driftIntensity: 0,
          nitroActive: false,
        });
        return;
      }
    }

    // Once locally finished, smoothly cruise to a halt while finish camera orbits
    if (localCar.localFinished || racePhase === 'FINISHED') {
      localCar.speed *= Math.exp(-1.5 * dt);
      localCar.x += Math.sin(localCar.yaw) * localCar.speed * dt;
      localCar.z += Math.cos(localCar.yaw) * localCar.speed * dt;
      myCarRig.root.position.set(localCar.x, 0, localCar.z);
      myCarRig.root.rotation.y = localCar.yaw;
      myCarRig.updateWheels(localCar.speed, 0, dt);
      myCarRig.setNitroActive(false, elapsedSec);
      audio.update({ speedRatio: 0.05, throttle: 0, driftIntensity: 0, nitroActive: false });
      return;
    }

    const maxSpeed = BASE_MAX_SPEED * myCarSpec.topSpeedMul;
    const accel = BASE_ACCEL * myCarSpec.accelMul;
    const handling = BASE_HANDLING * myCarSpec.handlingMul;

    const throttleOn = (controls.gas || controls.autoGas) && !controls.brake;
    const braking = controls.brake;

    // Nitro handling
    if (controls.nitro && localCar.nitroCharge > 4) {
      if (!localCar.nitroActive) {
        audio.playNitroBurst();
      }
      localCar.nitroActive = true;
    } else if (!controls.nitro || localCar.nitroCharge <= 0.5) {
      localCar.nitroActive = false;
    }
    if (localCar.nitroActive) {
      localCar.nitroCharge = Math.max(0, localCar.nitroCharge - 26 * dt);
      if (localCar.nitroCharge <= 0.5) localCar.nitroActive = false;
    } else {
      // Slow passive trickle recharge + faster recharge from nitro pads & drifting
      localCar.nitroCharge = Math.min(100, localCar.nitroCharge + 2.2 * dt);
    }

    if (localCar.driftBoostTimer > 0) {
      localCar.driftBoostTimer = Math.max(0, localCar.driftBoostTimer - dt);
    }

    const itemSpeedMul = localCar.turboActive ? 1.28 : localCar.slowedActive && !localCar.shieldActive ? 0.68 : 1.0;
    const boostMul = (localCar.nitroActive ? 1.26 : localCar.driftBoostTimer > 0 ? 1.12 : 1.0) * itemSpeedMul;
    const effectiveTopSpeed = maxSpeed * boostMul;

    // Forward/Right unit vectors from car yaw
    const fwdX = Math.sin(localCar.yaw);
    const fwdZ = Math.cos(localCar.yaw);
    const rightX = Math.cos(localCar.yaw);
    const rightZ = -Math.sin(localCar.yaw);

    let forwardVel = localCar.vx * fwdX + localCar.vz * fwdZ;
    let lateralVel = localCar.vx * rightX + localCar.vz * rightZ;

    // Progressive acceleration curve (strong low-end launch, tapering smoothly near top speed)
    if (throttleOn) {
      const speedNorm = Math.max(0, Math.min(1, forwardVel / effectiveTopSpeed));
      const curveFactor = 1.15 - 0.65 * speedNorm * speedNorm;
      forwardVel += accel * curveFactor * (localCar.nitroActive ? 1.48 : 1.0) * dt;
    }
    if (braking) {
      if (forwardVel > 2) {
        forwardVel -= 52 * dt;
      } else {
        forwardVel -= 18 * dt;
      }
    }

    // Natural rolling resistance + quadratic aero drag
    forwardVel -= forwardVel * (0.28 + Math.abs(forwardVel) * 0.0045) * dt;
    forwardVel = Math.max(-16, Math.min(effectiveTopSpeed, forwardVel));

    // Steering & Drift Dynamics
    const steerInput = Math.max(-1, Math.min(1, controls.steer));
    localCar.steerVisual = THREE.MathUtils.damp(localCar.steerVisual, steerInput, 11, dt);

    const wantsDrift = controls.drift && Math.abs(steerInput) > 0.22 && forwardVel > 18;
    if (localCar.drifting && !wantsDrift && localCar.driftCharge > 0.65) {
      // Clean drift exit mini-boost!
      localCar.driftBoostTimer = 0.75;
      localCar.nitroCharge = Math.min(100, localCar.nitroCharge + 14);
      audio.playNitroBurst();
    }
    localCar.drifting = wantsDrift;

    if (wantsDrift) {
      localCar.driftCharge = Math.min(2.0, localCar.driftCharge + dt);
      localCar.nitroCharge = Math.min(100, localCar.nitroCharge + 8 * dt);
    } else {
      localCar.driftCharge = Math.max(0, localCar.driftCharge - dt * 2.5);
    }

    const speedTurnScale = Math.min(1, Math.abs(forwardVel) / 14);
    const reverseSign = forwardVel >= -0.5 ? 1 : -1;
    const turnRate = handling * (wantsDrift ? 1.38 : 1.0) * speedTurnScale;
    localCar.yaw -= steerInput * turnRate * reverseSign * dt;

    // Grip & Lateral Friction (lower lateral grip during drift creates authentic sliding arc)
    const lateralGrip = wantsDrift ? 2.4 : 7.8;
    lateralVel *= Math.exp(-lateralGrip * dt);
    if (wantsDrift) {
      lateralVel += steerInput * Math.min(16, forwardVel * 0.28) * dt * 2.4;
    }

    // Reconstruct world velocity
    const newFwdX = Math.sin(localCar.yaw);
    const newFwdZ = Math.cos(localCar.yaw);
    const newRightX = Math.cos(localCar.yaw);
    const newRightZ = -Math.sin(localCar.yaw);

    localCar.vx = newFwdX * forwardVel + newRightX * lateralVel;
    localCar.vz = newFwdZ * forwardVel + newRightZ * lateralVel;

    localCar.x += localCar.vx * dt;
    localCar.z += localCar.vz * dt;
    localCar.speed = forwardVel;

    // Track Guard-Rail Wall Containment with Elastic Bounce
    const proj = projectPointOntoTrack(localCar.x, localCar.z);
    const wallLimit = KART_TRACK_HALF_WIDTH + 2.4;
    if (Math.abs(proj.lateralOffset) > wallLimit) {
      const sign = Math.sign(proj.lateralOffset);
      localCar.x = proj.sample.x + proj.sample.rx * sign * wallLimit;
      localCar.z = proj.sample.z + proj.sample.rz * sign * wallLimit;

      // Reflect outward velocity component & dampen slightly
      const vDotRight = localCar.vx * proj.sample.rx + localCar.vz * proj.sample.rz;
      if (vDotRight * sign > 0) {
        localCar.vx -= proj.sample.rx * vDotRight * 1.45;
        localCar.vz -= proj.sample.rz * vDotRight * 1.45;
        localCar.vx *= 0.84;
        localCar.vz *= 0.84;
        if (collisionCooldown <= 0) {
          audio.playCollision(Math.min(1, Math.abs(vDotRight) / 18));
          collisionCooldown = 0.25;
        }
      }
    }

    // Car-to-Car Elastic Bounce Collisions
    for (const remote of remoteCars.values()) {
      const dx = localCar.x - remote.x;
      const dz = localCar.z - remote.z;
      const dist = Math.hypot(dx, dz);
      const minDist = 2.65;
      if (dist > 0.001 && dist < minDist) {
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = minDist - dist;
        localCar.x += nx * overlap * 0.7;
        localCar.z += nz * overlap * 0.7;
        localCar.vx += nx * 11;
        localCar.vz += nz * 11;
        if (collisionCooldown <= 0) {
          audio.playCollision(0.75);
          collisionCooldown = 0.28;
        }
      }
    }
    collisionCooldown = Math.max(0, collisionCooldown - dt);

    // Nitro Pickup Pads Collision
    for (let i = 0; i < KART_TRACK_NITRO_PADS.length; i++) {
      const pad = KART_TRACK_NITRO_PADS[i];
      const readyAt = nitroCooldowns.get(pad.id) || 0;
      const meshWrap = circuit.nitroMeshes[i];
      if (nowMs < readyAt) {
        if (meshWrap) meshWrap.group.visible = false;
        continue;
      }
      if (meshWrap) meshWrap.group.visible = true;
      const dPad = Math.hypot(localCar.x - pad.x, localCar.z - pad.z);
      if (dPad < 2.6) {
        nitroCooldowns.set(pad.id, nowMs + 6500);
        if (meshWrap) meshWrap.group.visible = false;
        localCar.nitroCharge = Math.min(100, localCar.nitroCharge + 42);
        localCar.driftBoostTimer = Math.max(localCar.driftBoostTimer, 0.55);
        audio.playNitroBurst();
      }
    }

    // Local Optimistic Checkpoint Audio Feedback (server stays authoritative!)
    const nextGate = KART_TRACK_CHECKPOINTS[localCar.nextCheckpoint];
    if (nextGate && Math.hypot(localCar.x - nextGate.x, localCar.z - nextGate.z) < nextGate.radius) {
      if (localCar.nextCheckpoint === 0) {
        if (localCar.passedCheckpoints >= KART_TRACK_CHECKPOINT_COUNT - 1) {
          localCar.passedCheckpoints = 0;
          localCar.nextCheckpoint = 1;
          if (localCar.lap >= KART_RACE_TOTAL_LAPS) {
            localCar.localFinished = true;
            audio.playLapComplete(true);
          } else {
            localCar.lap += 1;
            audio.playLapComplete(false);
          }
        }
      } else {
        localCar.passedCheckpoints += 1;
        localCar.nextCheckpoint = (localCar.nextCheckpoint + 1) % KART_TRACK_CHECKPOINT_COUNT;
        audio.playCheckpoint();
      }
    }

    // Visual Car Rig Updates (subtle body roll + drift slip angle + spin wheels + lights)
    const targetDriftVisual = wantsDrift ? -steerInput * 0.28 : 0;
    localCar.driftAngle = THREE.MathUtils.damp(localCar.driftAngle, targetDriftVisual, 8, dt);

    myCarRig.root.position.set(localCar.x, 0, localCar.z);
    myCarRig.root.rotation.y = localCar.yaw + localCar.driftAngle;
    const speedRatio = Math.min(1, Math.abs(forwardVel) / maxSpeed);
    const accelPose = braking ? -1 : localCar.nitroActive ? 1.15 : throttleOn ? 0.45 : 0;
    if (myCarRig.setChassisPose) {
      myCarRig.setChassisPose(steerInput * speedRatio * (wantsDrift ? 1.25 : 1.0), accelPose, dt);
    } else {
      myCarRig.bodyGroup.rotation.z = THREE.MathUtils.damp(
        myCarRig.bodyGroup.rotation.z,
        steerInput * Math.min(0.085, speedRatio * 0.085),
        10,
        dt
      );
      myCarRig.bodyGroup.rotation.x = THREE.MathUtils.damp(
        myCarRig.bodyGroup.rotation.x,
        braking ? 0.045 : localCar.nitroActive ? -0.05 : throttleOn ? -0.02 : 0,
        10,
        dt
      );
    }
    myCarRig.updateWheels(forwardVel, -localCar.steerVisual, dt);
    myCarRig.setBraking(braking);
    myCarRig.setNitroActive(localCar.nitroActive || localCar.driftBoostTimer > 0, elapsedSec);

    // Drift Smoke & Skid Marks
    const slipIntensity = Math.min(1, (Math.abs(lateralVel) + (wantsDrift ? 8 : 0)) / 15);
    if ((wantsDrift || Math.abs(lateralVel) > 6.5) && forwardVel > 12) {
      smokeEmitAccum += dt;
      if (smokeEmitAccum >= 0.04) {
        smokeEmitAccum = 0;
        spawnDriftEffects(localCar.x, localCar.z, localCar.yaw + localCar.driftAngle, forwardVel);
      }
    }

    // Update Synthesized Audio
    audio.update({
      speedRatio: Math.abs(forwardVel) / BASE_MAX_SPEED,
      throttle: throttleOn ? 1 : 0,
      driftIntensity: slipIntensity,
      nitroActive: localCar.nitroActive,
    });
  }

  function updateSmokeParticles(dt: number) {
    for (let i = 0; i < smokeParticles.length; i++) {
      const sp = smokeParticles[i];
      if (!sp.mesh.visible) continue;
      sp.life += dt;
      if (sp.life >= sp.maxLife) {
        sp.mesh.visible = false;
        continue;
      }
      const p = sp.life / sp.maxLife;
      sp.mesh.position.x += sp.vx * dt;
      sp.mesh.position.y += sp.vy * dt;
      sp.mesh.position.z += sp.vz * dt;
      const scale = 0.65 + p * 2.1;
      sp.mesh.scale.setScalar(scale);
      const mat = sp.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - p) * 0.42;
    }
  }

  function updateRemoteCars(dt: number) {
    const smooth = 1 - Math.exp(-11 * dt);
    for (const remote of remoteCars.values()) {
      remote.x += (remote.targetX - remote.x) * smooth;
      remote.z += (remote.targetZ - remote.z) * smooth;
      remote.yaw = lerpAngle(remote.yaw, remote.targetYaw, smooth);
      remote.rig.root.position.set(remote.x, 0, remote.z);
      remote.rig.root.rotation.y = remote.yaw;
      remote.rig.setChassisPose?.(
        remote.steer * Math.min(1, remote.speed / BASE_MAX_SPEED),
        remote.nitroActive ? 1 : remote.speed > 5 ? 0.35 : 0,
        dt
      );
      remote.rig.updateWheels(remote.speed, -remote.steer, dt);
      remote.rig.setNitroActive(remote.nitroActive, elapsedSec);
      remote.rig.setBraking(remote.speed < 2);
      if (remote.drifting && remote.speed > 15 && Math.random() < 0.35) {
        spawnDriftEffects(remote.x, remote.z, remote.yaw, remote.speed);
      }
    }
  }

  function updateCameraAndSun(dt: number) {
    // Move directional shadow frustum with player car so long shadows stay crisp everywhere on circuit
    sunLight.position.set(localCar.x + 88, 32, localCar.z - 68);
    sunLight.target.position.set(localCar.x, 0, localCar.z);
    sunLight.target.updateMatrixWorld();

    if (localCar.localFinished || racePhase === 'FINISHED') {
      // Smooth Cinematic Finish Camera orbiting the player's car
      const orbitAngle = localCar.yaw + elapsedSec * 0.65;
      _camPosTarget.set(
        localCar.x + Math.sin(orbitAngle) * 8.6,
        3.6,
        localCar.z + Math.cos(orbitAngle) * 8.6
      );
      camera.position.lerp(_camPosTarget, 1 - Math.exp(-3.2 * dt));
      _camLookTarget.set(localCar.x, 1.05, localCar.z);
      camera.lookAt(_camLookTarget);
      camera.fov = THREE.MathUtils.damp(camera.fov, 54, 4, dt);
      camera.updateProjectionMatrix();
      return;
    }

    // Dynamic Chase Camera that pulls slightly back & widens FOV with speed and nitro
    const speedRatio = Math.max(0, Math.min(1.3, localCar.speed / BASE_MAX_SPEED));
    const followDist = 8.4 + speedRatio * 1.9 + (localCar.nitroActive ? 1.1 : 0);
    const followHeight = 3.55 + speedRatio * 0.45;
    const lookAhead = 7.2 + speedRatio * 5.0;

    const sinY = Math.sin(localCar.yaw);
    const cosY = Math.cos(localCar.yaw);

    _camPosTarget.set(
      localCar.x - sinY * followDist + Math.cos(localCar.yaw) * localCar.steerVisual * 0.9,
      followHeight,
      localCar.z - cosY * followDist - Math.sin(localCar.yaw) * localCar.steerVisual * 0.9
    );
    _camLookTarget.set(
      localCar.x + sinY * lookAhead,
      1.35,
      localCar.z + cosY * lookAhead
    );

    const camAlpha = 1 - Math.exp(-7.5 * dt);
    camera.position.lerp(_camPosTarget, camAlpha);
    camera.lookAt(_camLookTarget);

    const targetFov = 58 + speedRatio * 12 + (localCar.nitroActive ? 7 : 0);
    camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 5.5, dt);
    camera.updateProjectionMatrix();
  }

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 66);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function tick() {
    if (disposed) return;
    const nowPerf = performance.now();
    const nowMs = Date.now();
    const dt = Math.min(0.05, Math.max(0.001, (nowPerf - lastFrameMs) / 1000));
    lastFrameMs = nowPerf;
    elapsedSec += dt;

    // Adaptive quality step-down if sustained FPS < 30 on non-software GPU
    if (!isSoftwareGl && currentQuality !== 'low') {
      const fps = 1 / dt;
      if (fps < 28) {
        lowFpsTimer += dt;
        if (lowFpsTimer > 2.6) {
          lowFpsTimer = 0;
          const next = stepDownQualityTier(currentQuality);
          if (next) {
            setQualityTier(next);
            params.onQualityDowngraded?.(next);
          }
        }
      } else {
        lowFpsTimer = Math.max(0, lowFpsTimer - dt * 0.5);
      }
    }

    stepLocalPhysics(dt, nowMs);
    updateRemoteCars(dt);
    updateSmokeParticles(dt);
    circuit.updateEnvironment(elapsedSec);
    updateCameraAndSun(dt);

    if (composer && !isSoftwareGl && isBloomTier(currentQuality)) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }

    // 15 Hz position telemetry sync to server (every ~66 ms)
    if (nowMs - lastSyncMs >= 66) {
      lastSyncMs = nowMs;
      params.onSendLocalState({
        x: localCar.x,
        z: localCar.z,
        yaw: localCar.yaw,
        speed: localCar.speed,
        steer: localCar.steerVisual,
        drifting: localCar.drifting,
        nitroActive: localCar.nitroActive,
      });
    }

    // 12 Hz HUD update (keeps React state light & 60 FPS silky smooth)
    if (nowMs - lastHudMs >= 85) {
      lastHudMs = nowMs;
      const msLeft = Math.max(0, countdownEndsAtMs - nowMs);
      const countdownNumber =
        racePhase === 'COUNTDOWN' ? Math.max(1, Math.ceil(msLeft / 1000)) : 0;
      const myPosIdx = liveOrder.indexOf(myUid);
      const position = myPosIdx >= 0 ? myPosIdx + 1 : localCar.position;
      const minimapRacers: KartLiveHudSnapshot['minimapRacers'] = [
        { uid: myUid, x: localCar.x, z: localCar.z, isMe: true, color: '#F5C542' },
      ];
      for (const rc of remoteCars.values()) {
        minimapRacers.push({
          uid: rc.uid,
          x: rc.x,
          z: rc.z,
          isMe: false,
          color: rc.colorHex,
        });
      }

      params.onHudUpdate({
        phase: racePhase,
        countdownNumber,
        speedKmh: Math.round(Math.abs(localCar.speed) * 3.58),
        lap: Math.min(KART_RACE_TOTAL_LAPS, localCar.lap),
        totalLaps: KART_RACE_TOTAL_LAPS,
        position,
        totalRacers: remoteCars.size + 1,
        nitroPct: Math.round(localCar.nitroCharge),
        nitroActive: localCar.nitroActive || localCar.turboActive,
        heldItem: localCar.heldItem,
        turboActive: localCar.turboActive,
        shieldActive: localCar.shieldActive,
        slowedActive: localCar.slowedActive,
        drifting: localCar.drifting,
        localFinished: localCar.localFinished,
        minimapRacers,
      });
    }

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }
  frameId = requestAnimationFrame(tick);

  function setQualityTier(nextTier: GraphicsQualityTier) {
    currentQuality = nextTier;
    applyPixelRatio();
    renderer.shadowMap.enabled = !isSoftwareGl && nextTier !== 'low';
    sunLight.castShadow = !isSoftwareGl && nextTier !== 'low';
    scene.environmentIntensity =
      nextTier === 'ultra' ? 1.52 : nextTier === 'high' ? 1.35 : 1.0;
    if (!isSoftwareGl && isBloomTier(nextTier)) {
      ensureComposer(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));
    } else if (bloomPass) {
      bloomPass.enabled = false;
    }
  }

  return {
    setControls: (partial) => {
      Object.assign(controls, partial);
    },
    triggerNitro: () => {
      audio.unlock();
      if (localCar.nitroCharge > 10) {
        controls.nitro = true;
        window.setTimeout(() => {
          if (localCar.nitroCharge <= 1) controls.nitro = false;
        }, 1200);
      }
    },
    unlockAudio: () => {
      audio.unlock();
    },
    applyServerSnapshot: (snapshot) => {
      racePhase = snapshot.phase;
      countdownEndsAtMs = snapshot.countdownEndsAtMs;
      if (snapshot.liveOrder?.length) {
        liveOrder = snapshot.liveOrder;
      }
      if (Array.isArray(snapshot.itemBoxes)) {
        const nowMs = Date.now();
        for (const box of snapshot.itemBoxes) {
          const mesh = circuit.itemBoxMeshes.find((m) => m.id === box.id);
          if (mesh) {
            mesh.group.visible = nowMs >= box.readyAtMs;
          }
        }
      }
      for (const sr of snapshot.racers) {
        if (sr.uid === myUid) {
          // Server is authoritative for validated laps, checkpoints, items & finish state
          localCar.lap = sr.lap;
          localCar.nextCheckpoint = sr.nextCheckpoint;
          localCar.heldItem = sr.heldItem ?? null;
          localCar.turboActive = Boolean(sr.turboActive);
          localCar.shieldActive = Boolean(sr.shieldActive);
          localCar.slowedActive = Boolean(sr.slowedActive);
          if (sr.finishRank !== null && !localCar.localFinished) {
            localCar.localFinished = true;
            localCar.finishRank = sr.finishRank;
            audio.playLapComplete(true);
          }
          continue;
        }
        const rc = remoteCars.get(sr.uid);
        if (rc) {
          rc.targetX = sr.x;
          rc.targetZ = sr.z;
          rc.targetYaw = sr.yaw;
          rc.speed = sr.speed;
          rc.steer = sr.steer;
          rc.drifting = sr.drifting;
          rc.nitroActive = sr.nitroActive;
          rc.lap = sr.lap;
          rc.nextCheckpoint = sr.nextCheckpoint;
          rc.finishRank = sr.finishRank;
        }
      }
    },
    setQualityTier,
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onCtxLost);
      audio.dispose();
      myCarRig.dispose();
      for (const rc of remoteCars.values()) {
        rc.rig.dispose();
      }
      remoteCars.clear();
      circuit.dispose();
      smokeGeo.dispose();
      smokeMatTemplate.dispose();
      for (const sp of smokeParticles) {
        (sp.mesh.material as THREE.Material).dispose();
      }
      skidGeo.dispose();
      skidMat.dispose();
      envTex.dispose();
      if (composer) {
        composer.dispose();
        composer = null;
      }
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
