import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import type { KartCarId, KartPaintId } from '../../config/kartGarageConfig';
import { getQualityCaps, type GraphicsQualityTier } from '../../lib/graphicsSettings';
import {
  createStudioEnvironment,
  detectSoftwareWebGLContext,
  scheduleSoftwareAfterDraw,
} from '../studioUtils';
import { buildSportsCarRig, type CarRig } from './carModels';

export type CarCameraPreset = 'three_quarter' | 'side' | 'rear' | 'cockpit';

export interface CarTurntableController {
  setCar: (carId: KartCarId, paintId: KartPaintId) => void;
  setPaint: (paintId: KartPaintId) => void;
  setCameraPreset: (preset: CarCameraPreset) => void;
  setQualityTier: (tier: GraphicsQualityTier) => void;
  dispose: () => void;
}

const PRESET_VIEWS: Record<
  CarCameraPreset,
  { rotY: number; height: number; dist: number; lookY: number; autoSpin: boolean }
> = {
  three_quarter: { rotY: -0.65, height: 2.2, dist: 7.2, lookY: 0.65, autoSpin: true },
  side: { rotY: -Math.PI / 2, height: 1.5, dist: 7.1, lookY: 0.62, autoSpin: false },
  rear: { rotY: Math.PI + 0.25, height: 1.85, dist: 6.8, lookY: 0.64, autoSpin: false },
  cockpit: { rotY: -0.35, height: 1.95, dist: 4.35, lookY: 0.88, autoSpin: false },
};

export function mountCarTurntablePreview(params: {
  container: HTMLDivElement;
  carId: KartCarId;
  paintId: KartPaintId;
  qualityTier?: GraphicsQualityTier;
}): CarTurntableController {
  const { container } = params;
  const isSoftwareGl = detectSoftwareWebGLContext();
  let activeTier: GraphicsQualityTier = isSoftwareGl ? 'low' : params.qualityTier ?? 'high';
  let caps = getQualityCaps(activeTier);

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl && caps.antialias,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.16;
  renderer.setPixelRatio(
    isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, caps.maxDpr)
  );
  renderer.shadowMap.enabled = !isSoftwareGl && caps.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.cursor = 'grab';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x080d17);
  scene.fog = new THREE.FogExp2(0x080d17, 0.032);

  const studioEnv = createStudioEnvironment(renderer, 0.04);
  scene.environment = studioEnv.texture;
  scene.environmentIntensity = activeTier === 'ultra' ? 1.35 : 1.05;

  const camera = new THREE.PerspectiveCamera(
    37,
    Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
    0.2,
    80
  );

  // Studio 3-point lighting + overhead softbox
  const hemi = new THREE.HemisphereLight(0xa5c9ff, 0x1e2432, 0.78);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffe7c4, 2.35);
  keyLight.position.set(6, 9, 5);
  keyLight.castShadow = !isSoftwareGl && caps.shadows;
  keyLight.shadow.mapSize.set(caps.shadowMapSize, caps.shadowMapSize);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 25;
  keyLight.shadow.camera.left = -5;
  keyLight.shadow.camera.right = 5;
  keyLight.shadow.camera.top = 5;
  keyLight.shadow.camera.bottom = -5;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.45);
  rimLight.position.set(-6, 4.5, -5);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0xf5c542, 0.55);
  fillLight.position.set(0, 2.5, -7);
  scene.add(fillLight);

  if (!isSoftwareGl && activeTier !== 'low') {
    RectAreaLightUniformsLib.init();
    const softbox = new THREE.RectAreaLight(0xffffff, activeTier === 'ultra' ? 4.8 : 4.0, 6.2, 2.5);
    softbox.position.set(0, 4.6, 0);
    softbox.lookAt(0, 0, 0);
    scene.add(softbox);
  }

  // Polished Showroom Floor & Brushed Turntable Platform
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const floorGeo = new THREE.CircleGeometry(28, 44);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x0b1120,
    roughness: 0.28,
    metalness: 0.52,
  });
  geos.push(floorGeo);
  mats.push(floorMat);
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.y = -0.18;
  floor.receiveShadow = true;
  scene.add(floor);

  const turntableGroup = new THREE.Group();
  scene.add(turntableGroup);

  const discGeo = new THREE.CylinderGeometry(3.32, 3.55, 0.18, 52);
  const discMat = new THREE.MeshStandardMaterial({
    color: 0x151e30,
    roughness: 0.25,
    metalness: 0.72,
  });
  const ringGeo = new THREE.TorusGeometry(3.34, 0.045, 10, 60);
  ringGeo.rotateX(Math.PI / 2);
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xf5c542,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.5,
    metalness: 0.85,
    roughness: 0.18,
  });
  const innerRingGeo = new THREE.TorusGeometry(2.65, 0.02, 8, 52);
  innerRingGeo.rotateX(Math.PI / 2);
  const innerRingMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.15,
    roughness: 0.25,
  });
  geos.push(discGeo, ringGeo, innerRingGeo);
  mats.push(discMat, ringMat, innerRingMat);

  const disc = new THREE.Mesh(discGeo, discMat);
  disc.position.y = -0.09;
  disc.receiveShadow = true;
  turntableGroup.add(disc);

  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.01;
  turntableGroup.add(ring);

  const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
  innerRing.position.y = 0.008;
  turntableGroup.add(innerRing);

  // Mount initial car rig
  let currentCarId: KartCarId = params.carId;
  let currentPaintId: KartPaintId = params.paintId;
  let carRig: CarRig | null = null;

  const mountCar = (carId: KartCarId, paintId: KartPaintId) => {
    if (carRig) {
      turntableGroup.remove(carRig.root);
      carRig.dispose();
    }
    currentCarId = carId;
    currentPaintId = paintId;
    carRig = buildSportsCarRig(carId, paintId, {
      castShadow: !isSoftwareGl && caps.shadows,
      isSoftwareGl,
      qualityTier: activeTier,
    });
    carRig.root.position.set(0, 0, 0);
    turntableGroup.add(carRig.root);
  };
  mountCar(currentCarId, currentPaintId);

  // Camera & turntable orbit state
  let dragging = false;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let autoSpin = true;

  let targetRotY = PRESET_VIEWS.three_quarter.rotY;
  let currentRotY = targetRotY;
  let targetCamDist = PRESET_VIEWS.three_quarter.dist;
  let currentCamDist = targetCamDist;
  let targetCamHeight = PRESET_VIEWS.three_quarter.height;
  let currentCamHeight = targetCamHeight;
  let targetLookY = PRESET_VIEWS.three_quarter.lookY;
  let currentLookY = targetLookY;

  const updateCameraImmediate = () => {
    const horiz = Math.sqrt(Math.max(1.5, currentCamDist * currentCamDist - currentCamHeight * currentCamHeight));
    camera.position.set(horiz * 0.65, currentCamHeight, horiz * 0.76);
    camera.lookAt(0, currentLookY, 0);
  };
  updateCameraImmediate();

  const onPointerDown = (e: PointerEvent) => {
    dragging = true;
    autoSpin = false;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    renderer.domElement.style.cursor = 'grabbing';
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - lastPointerX;
    const dy = e.clientY - lastPointerY;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    targetRotY += dx * 0.012;
    targetCamHeight = THREE.MathUtils.clamp(targetCamHeight + dy * 0.014, 0.85, 4.2);
  };
  const onPointerUp = () => {
    dragging = false;
    renderer.domElement.style.cursor = 'grab';
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    targetCamDist = THREE.MathUtils.clamp(targetCamDist + e.deltaY * 0.005, 4.1, 10.0);
  };

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);

  const ro = new ResizeObserver(() => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  });
  ro.observe(container);

  let disposed = false;
  let frameId = 0;
  let swTimerId = 0;
  let lastMs = performance.now();

  function tick() {
    if (disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) / 1000));
    lastMs = now;

    if (!dragging && autoSpin) {
      targetRotY += dt * 0.42;
    }
    currentRotY = THREE.MathUtils.damp(currentRotY, targetRotY, 7, dt);
    currentCamDist = THREE.MathUtils.damp(currentCamDist, targetCamDist, 7, dt);
    currentCamHeight = THREE.MathUtils.damp(currentCamHeight, targetCamHeight, 7, dt);
    currentLookY = THREE.MathUtils.damp(currentLookY, targetLookY, 7, dt);

    turntableGroup.rotation.y = currentRotY;
    updateCameraImmediate();

    renderer.render(scene, camera);
    if (isSoftwareGl) {
      scheduleSoftwareAfterDraw(
        renderer,
        () => disposed,
        (id) => {
          swTimerId = id;
        },
        tick,
        80
      );
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }
  frameId = requestAnimationFrame(tick);

  return {
    setCar: (carId, paintId) => {
      if (carId === currentCarId && paintId === currentPaintId) return;
      if (carId === currentCarId && carRig) {
        currentPaintId = paintId;
        carRig.setPaint(paintId);
        return;
      }
      mountCar(carId, paintId);
    },
    setPaint: (paintId) => {
      currentPaintId = paintId;
      carRig?.setPaint(paintId);
    },
    setCameraPreset: (preset) => {
      const p = PRESET_VIEWS[preset];
      targetRotY = p.rotY;
      targetCamHeight = p.height;
      targetCamDist = p.dist;
      targetLookY = p.lookY;
      autoSpin = p.autoSpin;
    },
    setQualityTier: (nextTier) => {
      const resolved = isSoftwareGl ? 'low' : nextTier;
      if (resolved === activeTier) return;
      activeTier = resolved;
      caps = getQualityCaps(activeTier);
      renderer.setPixelRatio(
        isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, caps.maxDpr)
      );
      renderer.shadowMap.enabled = !isSoftwareGl && caps.shadows;
      keyLight.castShadow = !isSoftwareGl && caps.shadows;
      scene.environmentIntensity = activeTier === 'ultra' ? 1.35 : 1.05;
      mountCar(currentCarId, currentPaintId);
    },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(swTimerId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('wheel', onWheel);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      carRig?.dispose();
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      studioEnv.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
