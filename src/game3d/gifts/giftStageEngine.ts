import * as THREE from 'three';
import {
  createStudioEnvironment,
  detectSoftwareWebGLContext,
  scheduleSoftwareAfterDraw,
} from '../studioUtils';
import { createGiftTextureSuite, type GiftTextureSuite } from './giftTextures';

export type GiftEnvMood =
  | 'romantic_rose'
  | 'crystal_ice'
  | 'golden_royal'
  | 'cosmic_nebula'
  | 'crimson_inferno'
  | 'jade_serenity'
  | 'cyber_neon'
  | 'moonlight_silver';

export type GiftCameraPreset =
  | 'orbit_hero'
  | 'low_sweep'
  | 'spiral_reveal'
  | 'dolly_showcase'
  | 'royal_ascent';

export type GiftParticleTheme =
  | 'petals'
  | 'sparkles'
  | 'embers'
  | 'stars'
  | 'water_mist'
  | 'neon_sparks'
  | 'hearts'
  | 'golden_dust';

export interface Gift3DModelInstance {
  group: THREE.Group;
  update: (elapsedSec: number, dtSec: number, progress: number) => void;
  accentColor: number;
  secondaryColor: number;
  envMood: GiftEnvMood;
  cameraPreset: GiftCameraPreset;
  particleTheme: GiftParticleTheme;
  /** Approximate bounding radius used to frame camera cleanly on mobile portrait & desktop */
  heroRadius?: number;
  /** Vertical offset for hero framing (e.g. tall castle/throne) */
  heroTargetY?: number;
  /** Optional custom cleanup for non-standard allocations */
  dispose?: () => void;
}

export interface Gift3DStageOptions {
  container: HTMLElement;
  durationMs: number;
  lowGraphics?: boolean;
  isPaused?: boolean;
  buildModel: (textures: GiftTextureSuite) => Gift3DModelInstance;
  onComplete?: () => void;
  onFallback?: () => void;
}

export interface Gift3DStageController {
  setPaused: (paused: boolean) => void;
  restart: () => void;
  dispose: () => void;
  isSoftwareGl: boolean;
}

interface MoodPalette {
  bgCore: string;
  bgEdge: string;
  keyColor: number;
  hemiSky: number;
  hemiGround: number;
  rimColor: number;
  fogColor: number;
  exposure: number;
}

const MOOD_PALETTES: Record<GiftEnvMood, MoodPalette> = {
  romantic_rose: {
    bgCore: '#3a0e29',
    bgEdge: '#0b030c',
    keyColor: 0xffe4ec,
    hemiSky: 0xffd2e2,
    hemiGround: 0x3b1224,
    rimColor: 0xff6b9e,
    fogColor: 0x160512,
    exposure: 1.15,
  },
  crystal_ice: {
    bgCore: '#102d4c',
    bgEdge: '#030914',
    keyColor: 0xe6f4ff,
    hemiSky: 0xc2e6ff,
    hemiGround: 0x112540,
    rimColor: 0x56d4ff,
    fogColor: 0x050e1d,
    exposure: 1.2,
  },
  golden_royal: {
    bgCore: '#38240a',
    bgEdge: '#090502',
    keyColor: 0xfff0c8,
    hemiSky: 0xffe0a3,
    hemiGround: 0x2d1b0a,
    rimColor: 0xffb830,
    fogColor: 0x120a03,
    exposure: 1.22,
  },
  cosmic_nebula: {
    bgCore: '#22124d',
    bgEdge: '#040310',
    keyColor: 0xe6e0ff,
    hemiSky: 0xb79cff,
    hemiGround: 0x12092e,
    rimColor: 0x67e8f9,
    fogColor: 0x070416,
    exposure: 1.24,
  },
  crimson_inferno: {
    bgCore: '#42100a',
    bgEdge: '#0a0202',
    keyColor: 0xffdac0,
    hemiSky: 0xff9f68,
    hemiGround: 0x2e0b05,
    rimColor: 0xff4518,
    fogColor: 0x140402,
    exposure: 1.2,
  },
  jade_serenity: {
    bgCore: '#0c3633',
    bgEdge: '#020b0b',
    keyColor: 0xe2fff9,
    hemiSky: 0xa4f4e4,
    hemiGround: 0x0d2625,
    rimColor: 0x2dd4bf,
    fogColor: 0x041212,
    exposure: 1.18,
  },
  cyber_neon: {
    bgCore: '#171042',
    bgEdge: '#04030e',
    keyColor: 0xe0f8ff,
    hemiSky: 0x7dd3fc,
    hemiGround: 0x240b3b,
    rimColor: 0xf43f8f,
    fogColor: 0x070418,
    exposure: 1.25,
  },
  moonlight_silver: {
    bgCore: '#1b2740',
    bgEdge: '#040710',
    keyColor: 0xf0f6ff,
    hemiSky: 0xc8dafc,
    hemiGround: 0x151e30,
    rimColor: 0x93c5fd,
    fogColor: 0x070c18,
    exposure: 1.18,
  },
};

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  const inv = 1 - c;
  return 1 - inv * inv * inv;
}

function easeInOutQuad(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

/**
 * Generates an atmospheric radial gradient backdrop texture matching the gift's mood.
 */
function createMoodBackdropTexture(mood: MoodPalette): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(256, 232, 22, 256, 256, 300);
    grad.addColorStop(0, mood.bgCore);
    grad.addColorStop(0.58, mood.bgEdge);
    grad.addColorStop(1, '#020206');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Safely disposes every geometry and material found under a Three.js Object3D subtree.
 */
export function disposeObjectSubtree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };
    if (mesh.geometry) {
      geometries.add(mesh.geometry);
    }
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        for (const m of mesh.material) materials.add(m);
      } else {
        materials.add(mesh.material);
      }
    }
  });

  for (const g of geometries) {
    g.dispose();
  }
  for (const m of materials) {
    m.dispose();
  }
}

/**
 * Computes pure camera position/target for any preset without allocating memory.
 */
function computeCameraPose(
  preset: GiftCameraPreset,
  progress: number,
  radius: number,
  targetY: number,
  aspect: number,
  outPos: THREE.Vector3,
  outTarget: THREE.Vector3
): void {
  // Portrait phones need extra pullback so wide models (wings, dragons, palaces) never crop
  const portraitPull = aspect < 0.8 ? 1.48 : aspect < 1.1 ? 1.24 : 1.0;
  const baseDist = Math.max(4.6, radius * 2.95) * portraitPull;
  const p = smoothstep01(progress);

  switch (preset) {
    case 'low_sweep': {
      const angle = -0.75 + p * Math.PI * 1.95;
      const dist = baseDist * (1.22 - 0.24 * Math.sin(p * Math.PI));
      const y = targetY - 0.55 + easeInOutQuad(p) * 1.9;
      outPos.set(Math.sin(angle) * dist, y, Math.cos(angle) * dist);
      outTarget.set(0, targetY + 0.12, 0);
      break;
    }
    case 'spiral_reveal': {
      const angle = p * Math.PI * 2.25;
      const dist = baseDist * (1.35 - 0.36 * easeOutCubic(Math.min(1, p * 1.3)));
      const y = targetY + 2.35 - easeInOutQuad(p) * 2.05;
      outPos.set(Math.sin(angle) * dist, y, Math.cos(angle) * dist);
      outTarget.set(0, targetY + 0.05, 0);
      break;
    }
    case 'dolly_showcase': {
      const angle = Math.sin(p * Math.PI * 1.5) * 0.9 + p * Math.PI * 1.65;
      const dist = baseDist * (1.28 - 0.28 * Math.sin(p * Math.PI));
      const y = targetY + 0.45 + Math.cos(p * Math.PI * 2) * 0.48;
      outPos.set(Math.sin(angle) * dist, y, Math.cos(angle) * dist);
      outTarget.set(0, targetY, 0);
      break;
    }
    case 'royal_ascent': {
      const angle = -0.5 + p * Math.PI * 2.05;
      const dist = baseDist * (1.42 - 0.3 * smoothstep01(Math.min(1, p * 1.4)));
      const y = targetY - 0.85 + easeOutCubic(p) * 2.95;
      outPos.set(Math.sin(angle) * dist, y, Math.cos(angle) * dist);
      outTarget.set(0, targetY + 0.15 + (1 - easeOutCubic(p)) * 0.25, 0);
      break;
    }
    case 'orbit_hero':
    default: {
      const angle = -0.45 + p * Math.PI * 2.0;
      const dist = baseDist * (1.18 - 0.18 * Math.sin(p * Math.PI));
      const y = targetY + 0.65 + Math.sin(p * Math.PI * 2) * 0.35;
      outPos.set(Math.sin(angle) * dist, y, Math.cos(angle) * dist);
      outTarget.set(0, targetY, 0);
      break;
    }
  }
}

/**
 * Mounts a self-contained, ultra-HD Three.js cinematic gift stage inside `container`.
 * Strictly zero UI text or DOM overlays are created by this engine.
 */
export function mountGift3DStage(options: Gift3DStageOptions): Gift3DStageController {
  const { container, buildModel, onComplete, onFallback } = options;
  const durationSec = Math.max(2.0, options.durationMs / 1000);
  const lowGraphics = Boolean(options.lowGraphics);

  let disposed = false;
  let paused = Boolean(options.isPaused);
  let completed = false;
  let rafId: number | null = null;
  let timerId: number | null = null;
  let resizeObserver: ResizeObserver | null = null;

  // Detect software rasterizer solely to adjust rendering cost (never alters gift models/UX)
  let renderer: THREE.WebGLRenderer | null = null;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !lowGraphics,
      alpha: true,
      powerPreference: 'high-performance',
      stencil: false,
      depth: true,
      preserveDrawingBuffer: false,
    });
  } catch {
    onFallback?.();
    return {
      setPaused: () => {},
      restart: () => {},
      dispose: () => {},
      isSoftwareGl: true,
    };
  }

  const isSoftwareGl = detectSoftwareWebGLContext(renderer);
  const maxDpr = isSoftwareGl || lowGraphics ? 1 : 2;

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = !isSoftwareGl && !lowGraphics;
  if (renderer.shadowMap.enabled) {
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  const canvas = renderer.domElement;
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  canvas.style.pointerEvents = 'none';
  container.appendChild(canvas);

  const initialWidth = Math.max(2, container.clientWidth || window.innerWidth || 360);
  const initialHeight = Math.max(2, container.clientHeight || window.innerHeight || 640);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.setSize(initialWidth, initialHeight, false);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, initialWidth / initialHeight, 0.1, 120);

  // Studio PMREM reflections for crystal/gold/metallic PBR fidelity on every device
  const env = createStudioEnvironment(renderer, 0.045);
  scene.environment = env.texture;

  const maxAniso = isSoftwareGl || lowGraphics ? 2 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const textures = createGiftTextureSuite(maxAniso);

  // Build gift model
  const model = buildModel(textures);
  const mood = MOOD_PALETTES[model.envMood] || MOOD_PALETTES.cosmic_nebula;
  renderer.toneMappingExposure = mood.exposure;

  const bgTex = createMoodBackdropTexture(mood);
  scene.background = bgTex;
  scene.fog = new THREE.FogExp2(mood.fogColor, 0.022);

  // 3-point + dual dynamic accent lighting rig
  const hemiLight = new THREE.HemisphereLight(mood.hemiSky, mood.hemiGround, 0.95);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(mood.keyColor, 2.35);
  keyLight.position.set(5.5, 8.2, 6.0);
  if (renderer.shadowMap.enabled) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 25;
    const sc = 5;
    keyLight.shadow.camera.left = -sc;
    keyLight.shadow.camera.right = sc;
    keyLight.shadow.camera.top = sc;
    keyLight.shadow.camera.bottom = -sc;
  }
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(mood.rimColor, 1.45);
  rimLight.position.set(-6.0, 4.5, -5.5);
  scene.add(rimLight);

  const orbitAccentA = new THREE.PointLight(model.accentColor, 16, 18, 1.6);
  const orbitAccentB = new THREE.PointLight(model.secondaryColor, 12, 16, 1.6);
  scene.add(orbitAccentA, orbitAccentB);

  // Hero pivot group (for smooth entrance scale/rise and exit dissolve)
  const heroAnchor = new THREE.Group();
  heroAnchor.add(model.group);
  scene.add(heroAnchor);

  const heroRadius = model.heroRadius ?? 1.85;
  const heroTargetY = model.heroTargetY ?? 0.25;

  // Dual counter-rotating magical halo rings beneath the hero
  const stageFxGroup = new THREE.Group();
  stageFxGroup.position.y = -Math.min(1.6, heroRadius * 0.72);
  scene.add(stageFxGroup);

  const haloGeoA = new THREE.PlaneGeometry(heroRadius * 3.1, heroRadius * 3.1);
  const haloMatA = new THREE.MeshBasicMaterial({
    map: textures.haloRingSprite,
    color: model.accentColor,
    transparent: true,
    opacity: 0.75,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const haloMeshA = new THREE.Mesh(haloGeoA, haloMatA);
  haloMeshA.rotation.x = -Math.PI / 2;
  stageFxGroup.add(haloMeshA);

  const haloGeoB = new THREE.PlaneGeometry(heroRadius * 2.15, heroRadius * 2.15);
  const haloMatB = new THREE.MeshBasicMaterial({
    map: textures.haloRingSprite,
    color: model.secondaryColor,
    transparent: true,
    opacity: 0.58,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const haloMeshB = new THREE.Mesh(haloGeoB, haloMatB);
  haloMeshB.rotation.x = -Math.PI / 2;
  haloMeshB.position.y = 0.04;
  stageFxGroup.add(haloMeshB);

  // Soft floor radial glow pool
  const glowFloorGeo = new THREE.PlaneGeometry(heroRadius * 4.4, heroRadius * 4.4);
  const glowFloorMat = new THREE.MeshBasicMaterial({
    map: textures.bokehSprite,
    color: model.accentColor,
    transparent: true,
    opacity: 0.36,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const glowFloor = new THREE.Mesh(glowFloorGeo, glowFloorMat);
  glowFloor.rotation.x = -Math.PI / 2;
  glowFloor.position.y = -0.04;
  stageFxGroup.add(glowFloor);

  // Primary atmospheric particle field (sparkles / petals / embers / stars / mist)
  const particleCount = isSoftwareGl || lowGraphics ? 140 : 340;
  const pPositions = new Float32Array(particleCount * 3);
  const pColors = new Float32Array(particleCount * 3);
  const pSpeeds = new Float32Array(particleCount);
  const pPhases = new Float32Array(particleCount);
  const pRadii = new Float32Array(particleCount);

  const colA = new THREE.Color(model.accentColor);
  const colB = new THREE.Color(model.secondaryColor);
  const colWhite = new THREE.Color(0xffffff);
  const scratchColor = new THREE.Color();

  for (let i = 0; i < particleCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const rad = heroRadius * (0.65 + Math.random() * 2.55);
    pRadii[i] = rad;
    pPhases[i] = theta;
    pPositions[i * 3] = Math.cos(theta) * rad;
    pPositions[i * 3 + 1] = -2.2 + Math.random() * 5.8;
    pPositions[i * 3 + 2] = Math.sin(theta) * rad;
    pSpeeds[i] = 0.25 + Math.random() * 0.85;

    const mix = Math.random();
    if (mix < 0.42) scratchColor.copy(colA);
    else if (mix < 0.8) scratchColor.copy(colB);
    else scratchColor.copy(colWhite);
    pColors[i * 3] = scratchColor.r;
    pColors[i * 3 + 1] = scratchColor.g;
    pColors[i * 3 + 2] = scratchColor.b;
  }

  const particleGeo = new THREE.BufferGeometry();
  particleGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
  particleGeo.setAttribute('color', new THREE.BufferAttribute(pColors, 3));

  const particleSpriteMap =
    model.particleTheme === 'petals' || model.particleTheme === 'hearts'
      ? textures.petalSprite
      : model.particleTheme === 'water_mist' || model.particleTheme === 'embers'
        ? textures.bokehSprite
        : textures.sparkleSprite;

  const particleMat = new THREE.PointsMaterial({
    size: model.particleTheme === 'petals' ? 0.24 : model.particleTheme === 'water_mist' ? 0.34 : 0.22,
    map: particleSpriteMap,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const particlePoints = new THREE.Points(particleGeo, particleMat);
  scene.add(particlePoints);

  // Instanced tumbling shards / crystal sparkles / golden petals for rich parallax depth
  const shardCount = isSoftwareGl || lowGraphics ? 26 : 64;
  const shardGeo =
    model.particleTheme === 'petals' || model.particleTheme === 'hearts'
      ? new THREE.PlaneGeometry(0.16, 0.22)
      : new THREE.OctahedronGeometry(0.085, 0);
  const shardMat = new THREE.MeshPhysicalMaterial({
    color: model.accentColor,
    emissive: model.secondaryColor,
    emissiveIntensity: 0.45,
    metalness: model.particleTheme === 'petals' ? 0.1 : 0.85,
    roughness: model.particleTheme === 'petals' ? 0.45 : 0.14,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
  });
  const shards = new THREE.InstancedMesh(shardGeo, shardMat, shardCount);
  shards.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  shards.frustumCulled = false;
  const shardOrbit = new Float32Array(shardCount);
  const shardAngle = new Float32Array(shardCount);
  const shardHeight = new Float32Array(shardCount);
  const shardSpin = new Float32Array(shardCount);
  for (let i = 0; i < shardCount; i++) {
    shardOrbit[i] = heroRadius * (0.95 + Math.random() * 1.9);
    shardAngle[i] = Math.random() * Math.PI * 2;
    shardHeight[i] = -1.6 + Math.random() * 4.2;
    shardSpin[i] = 0.6 + Math.random() * 1.9;
    scratchColor.copy(i % 2 === 0 ? colA : colB).lerp(colWhite, 0.22);
    shards.setColorAt(i, scratchColor);
  }
  if (shards.instanceColor) shards.instanceColor.needsUpdate = true;
  scene.add(shards);

  // Depth-of-field style soft foreground & background bokeh sprites (zero heavy post-process shader)
  const bokehCount = isSoftwareGl || lowGraphics ? 10 : 20;
  const bokehSprites: Array<{
    sprite: THREE.Sprite;
    angle: number;
    radius: number;
    yBase: number;
    speed: number;
    baseOpacity: number;
  }> = [];
  const bokehMats: THREE.SpriteMaterial[] = [];

  for (let i = 0; i < bokehCount; i++) {
    const isForeground = i % 3 === 0;
    const mat = new THREE.SpriteMaterial({
      map: textures.bokehSprite,
      color: i % 2 === 0 ? model.accentColor : model.secondaryColor,
      transparent: true,
      opacity: isForeground ? 0.18 : 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    bokehMats.push(mat);
    const sprite = new THREE.Sprite(mat);
    const sc = isForeground ? 1.15 + Math.random() * 1.1 : 0.65 + Math.random() * 0.9;
    sprite.scale.set(sc, sc, 1);
    const rad = isForeground
      ? heroRadius * (2.6 + Math.random() * 1.2)
      : heroRadius * (3.1 + Math.random() * 1.8);
    const ang = (i / bokehCount) * Math.PI * 2;
    const yBase = -1.8 + Math.random() * 4.4;
    sprite.position.set(Math.cos(ang) * rad, yBase, Math.sin(ang) * rad);
    scene.add(sprite);
    bokehSprites.push({
      sprite,
      angle: ang,
      radius: rad,
      yBase,
      speed: (isForeground ? 0.22 : 0.12) + Math.random() * 0.12,
      baseOpacity: isForeground ? 0.16 : 0.22,
    });
  }

  // Pre-allocated scratch math helpers — zero GC inside render loop
  const camPos = new THREE.Vector3();
  const camTarget = new THREE.Vector3();
  const dummyObj = new THREE.Object3D();

  let elapsedSec = 0;
  let lastPerfMs = performance.now();

  const handleResize = () => {
    if (disposed || !renderer) return;
    const w = Math.max(2, container.clientWidth || window.innerWidth || 360);
    const h = Math.max(2, container.clientHeight || window.innerHeight || 640);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(w, h, false);
  };

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);
  }
  window.addEventListener('resize', handleResize);

  const renderFrame = (dtSec: number) => {
    if (disposed || !renderer) return;

    elapsedSec += dtSec;
    const progress = Math.min(1, elapsedSec / durationSec);

    // Smooth cinematic entrance (0–14%) and graceful dissolve out (86–100%)
    const enterAlpha = easeOutCubic(Math.min(1, progress / 0.16));
    const exitAlpha = progress > 0.84 ? 1 - smoothstep01((progress - 0.84) / 0.16) : 1;
    const stageAlpha = Math.max(0.001, enterAlpha * exitAlpha);

    // Subtle floating hero rise & scale reveal
    const heroScale = (0.35 + 0.65 * enterAlpha) * (0.94 + 0.06 * exitAlpha);
    heroAnchor.scale.setScalar(heroScale);
    heroAnchor.position.y = -0.75 * (1 - enterAlpha) + Math.sin(elapsedSec * 1.45) * 0.07;

    // Advance model's unique procedural kinematics
    model.update(elapsedSec, dtSec, progress);

    // Dynamic orbiting accent lights for shimmering metallic & crystal highlights
    orbitAccentA.position.set(
      Math.cos(elapsedSec * 1.15) * (heroRadius * 2.1),
      1.6 + Math.sin(elapsedSec * 1.7) * 0.7,
      Math.sin(elapsedSec * 1.15) * (heroRadius * 2.1)
    );
    orbitAccentA.intensity = 15 * stageAlpha;

    orbitAccentB.position.set(
      Math.cos(-elapsedSec * 0.85 + Math.PI) * (heroRadius * 2.3),
      -0.2 + Math.cos(elapsedSec * 1.3) * 0.8,
      Math.sin(-elapsedSec * 0.85 + Math.PI) * (heroRadius * 2.3)
    );
    orbitAccentB.intensity = 11 * stageAlpha;

    // Counter-rotating magical floor rings
    haloMeshA.rotation.z = elapsedSec * 0.42;
    haloMeshB.rotation.z = -elapsedSec * 0.68;
    const haloPulse = 0.94 + Math.sin(elapsedSec * 2.4) * 0.08;
    stageFxGroup.scale.setScalar(haloPulse * (0.55 + 0.45 * enterAlpha));
    haloMatA.opacity = 0.76 * stageAlpha;
    haloMatB.opacity = 0.56 * stageAlpha;
    glowFloorMat.opacity = 0.34 * stageAlpha;

    // Animate particles upward or swirling based on gift particle theme
    const posAttr = particleGeo.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const isFalling = model.particleTheme === 'petals' || model.particleTheme === 'hearts';
    for (let i = 0; i < particleCount; i++) {
      const idx = i * 3;
      const spd = pSpeeds[i];
      pPhases[i] += dtSec * (0.28 + spd * 0.28);
      const r = pRadii[i] + Math.sin(elapsedSec + i) * 0.12;
      arr[idx] = Math.cos(pPhases[i]) * r;
      arr[idx + 2] = Math.sin(pPhases[i]) * r;
      if (isFalling) {
        arr[idx + 1] -= dtSec * spd * 0.95;
        if (arr[idx + 1] < -2.4) arr[idx + 1] = 3.8;
      } else {
        arr[idx + 1] += dtSec * spd * 0.75;
        if (arr[idx + 1] > 3.9) arr[idx + 1] = -2.3;
      }
    }
    posAttr.needsUpdate = true;
    particleMat.opacity = 0.9 * stageAlpha;

    // Animate instanced shards/petals
    for (let i = 0; i < shardCount; i++) {
      const ang = shardAngle[i] + elapsedSec * (0.35 + shardSpin[i] * 0.2);
      const r = shardOrbit[i];
      const y =
        ((shardHeight[i] + elapsedSec * (isFalling ? -0.45 : 0.35) * shardSpin[i] + 2.4) % 4.8 + 4.8) % 4.8 -
        2.4;
      dummyObj.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
      dummyObj.rotation.set(
        elapsedSec * shardSpin[i],
        elapsedSec * shardSpin[i] * 1.3,
        elapsedSec * 0.5
      );
      dummyObj.scale.setScalar((0.65 + 0.5 * Math.sin(elapsedSec * 3 + i)) * stageAlpha);
      dummyObj.updateMatrix();
      shards.setMatrixAt(i, dummyObj.matrix);
    }
    shards.instanceMatrix.needsUpdate = true;
    shardMat.opacity = 0.92 * stageAlpha;

    // Drift soft depth-of-field bokeh sprites
    for (let i = 0; i < bokehSprites.length; i++) {
      const b = bokehSprites[i];
      const ang = b.angle + elapsedSec * b.speed;
      b.sprite.position.set(
        Math.cos(ang) * b.radius,
        b.yBase + Math.sin(elapsedSec * 0.8 + i) * 0.35,
        Math.sin(ang) * b.radius
      );
      bokehMats[i].opacity = b.baseOpacity * stageAlpha * (0.75 + 0.25 * Math.sin(elapsedSec * 2 + i));
    }

    // Smooth cinematic camera choreography
    computeCameraPose(
      model.cameraPreset,
      progress,
      heroRadius,
      heroTargetY,
      camera.aspect,
      camPos,
      camTarget
    );
    camera.position.copy(camPos);
    camera.lookAt(camTarget);

    // Subtle canvas opacity fade at start/end so backdrop blends smoothly with app
    canvas.style.opacity = String(stageAlpha.toFixed(3));

    renderer.render(scene, camera);

    if (progress >= 1 && !completed) {
      completed = true;
      onComplete?.();
    }
  };

  const scheduleNext = () => {
    if (disposed || paused || completed || !renderer) return;
    if (isSoftwareGl) {
      scheduleSoftwareAfterDraw(
        renderer,
        () => disposed || paused || completed,
        (id) => {
          timerId = id;
        },
        () => {
          if (disposed || paused || completed) return;
          const now = performance.now();
          const dt = Math.min(0.08, Math.max(0.016, (now - lastPerfMs) / 1000));
          lastPerfMs = now;
          renderFrame(dt);
          scheduleNext();
        },
        55
      );
    } else {
      rafId = window.requestAnimationFrame(() => {
        if (disposed || paused || completed) return;
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.008, (now - lastPerfMs) / 1000));
        lastPerfMs = now;
        renderFrame(dt);
        scheduleNext();
      });
    }
  };

  // Paint initial frame synchronously so mount is instantaneous
  renderFrame(0.016);
  scheduleNext();

  return {
    isSoftwareGl,
    setPaused: (nextPaused: boolean) => {
      if (disposed || paused === nextPaused) return;
      paused = nextPaused;
      if (paused) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
        }
      } else {
        lastPerfMs = performance.now();
        scheduleNext();
      }
    },
    restart: () => {
      if (disposed) return;
      elapsedSec = 0;
      completed = false;
      lastPerfMs = performance.now();
      renderFrame(0.016);
      if (!paused) scheduleNext();
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      window.removeEventListener('resize', handleResize);
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }

      model.dispose?.();
      disposeObjectSubtree(model.group);
      haloGeoA.dispose();
      haloMatA.dispose();
      haloGeoB.dispose();
      haloMatB.dispose();
      glowFloorGeo.dispose();
      glowFloorMat.dispose();
      particleGeo.dispose();
      particleMat.dispose();
      shardGeo.dispose();
      shardMat.dispose();
      for (const m of bokehMats) m.dispose();
      bgTex.dispose();
      textures.dispose();
      env.dispose();

      if (renderer) {
        renderer.dispose();
        try {
          renderer.forceContextLoss();
        } catch {
          // Ignore if already lost
        }
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
        renderer = null;
      }
    },
  };
}
