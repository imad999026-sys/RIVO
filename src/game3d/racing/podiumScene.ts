import * as THREE from 'three';
import type { KartCarId, KartPaintId } from '../../config/kartGarageConfig';
import { getQualityCaps, type GraphicsQualityTier } from '../../lib/graphicsSettings';
import {
  createStudioEnvironment,
  detectSoftwareWebGLContext,
  scheduleSoftwareAfterDraw,
} from '../studioUtils';
import { buildSportsCarRig, type CarRig } from './carModels';

export interface PodiumCarEntry {
  rank: 1 | 2 | 3;
  uid: string;
  username: string;
  carId: KartCarId;
  paintId: KartPaintId;
}

export interface PodiumSceneController {
  dispose: () => void;
}

/**
 * Renders the Top 3 finishers' actual sports cars parked on 1st/2nd/3rd
 * golden-hour victory podium blocks under warm celebration spotlights.
 */
export function mountKartPodiumScene(params: {
  container: HTMLDivElement;
  entries: PodiumCarEntry[];
  qualityTier?: GraphicsQualityTier;
}): PodiumSceneController {
  const { container, entries } = params;
  const isSoftwareGl = detectSoftwareWebGLContext();
  const activeTier: GraphicsQualityTier = isSoftwareGl ? 'low' : params.qualityTier ?? 'high';
  const caps = getQualityCaps(activeTier);

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl && caps.antialias,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, caps.maxDpr));
  renderer.shadowMap.enabled = !isSoftwareGl && caps.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b101c);
  scene.fog = new THREE.FogExp2(0x0b101c, 0.024);

  const studioEnv = createStudioEnvironment(renderer, 0.04);
  scene.environment = studioEnv.texture;
  scene.environmentIntensity = activeTier === 'ultra' ? 1.3 : 1.05;

  const camera = new THREE.PerspectiveCamera(
    42,
    Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
    0.2,
    90
  );
  camera.position.set(0, 4.4, 11.8);
  camera.lookAt(0, 1.4, 0);

  const hemi = new THREE.HemisphereLight(0x9ec5ff, 0x261d17, 0.8);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffd79b, 2.45);
  keyLight.position.set(7, 11, 8);
  keyLight.castShadow = !isSoftwareGl && caps.shadows;
  keyLight.shadow.mapSize.set(caps.shadowMapSize, caps.shadowMapSize);
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.35);
  rimLight.position.set(-8, 6, -6);
  scene.add(rimLight);

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const rigs: CarRig[] = [];

  // Dark stadium victory floor
  const floorGeo = new THREE.CircleGeometry(36, 44);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x0f1624,
    roughness: 0.32,
    metalness: 0.45,
  });
  geos.push(floorGeo);
  mats.push(floorMat);
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.receiveShadow = true;
  scene.add(floor);

  // Podium slot layouts: 1st center highest, 2nd left mid, 3rd right lower
  const slots: Record<1 | 2 | 3, { x: number; z: number; h: number; yaw: number; trimHex: number }> = {
    1: { x: 0, z: 0.3, h: 1.05, yaw: 0.25, trimHex: 0xf5c542 },
    2: { x: -4.1, z: -0.5, h: 0.65, yaw: 0.42, trimHex: 0xcbd5e1 },
    3: { x: 4.1, z: -0.7, h: 0.4, yaw: -0.32, trimHex: 0xd97706 },
  };

  const blockMat = new THREE.MeshStandardMaterial({
    color: 0x162033,
    roughness: 0.3,
    metalness: 0.62,
  });
  mats.push(blockMat);

  for (const entry of entries.slice(0, 3)) {
    const slot = slots[entry.rank];
    if (!slot) continue;

    const baseGeo = new THREE.BoxGeometry(3.4, slot.h, 5.4);
    const trimGeo = new THREE.BoxGeometry(3.48, 0.1, 5.48);
    const floorHaloGeo = new THREE.RingGeometry(2.6, 3.05, 36);
    floorHaloGeo.rotateX(-Math.PI / 2);
    const trimMat = new THREE.MeshStandardMaterial({
      color: slot.trimHex,
      emissive: slot.trimHex,
      emissiveIntensity: 0.85,
      metalness: 0.85,
      roughness: 0.2,
    });
    const haloMat = new THREE.MeshBasicMaterial({
      color: slot.trimHex,
      transparent: true,
      opacity: entry.rank === 1 ? 0.35 : 0.2,
      depthWrite: false,
    });
    geos.push(baseGeo, trimGeo, floorHaloGeo);
    mats.push(trimMat, haloMat);

    const block = new THREE.Mesh(baseGeo, blockMat);
    block.position.set(slot.x, slot.h * 0.5, slot.z);
    block.receiveShadow = true;
    block.castShadow = !isSoftwareGl && caps.shadows;
    scene.add(block);

    const trim = new THREE.Mesh(trimGeo, trimMat);
    trim.position.set(slot.x, slot.h - 0.04, slot.z);
    scene.add(trim);

    const halo = new THREE.Mesh(floorHaloGeo, haloMat);
    halo.position.set(slot.x, 0.02, slot.z);
    scene.add(halo);

    const rig = buildSportsCarRig(entry.carId, entry.paintId, {
      castShadow: !isSoftwareGl && caps.shadows,
      isSoftwareGl,
      qualityTier: activeTier,
    });
    rig.root.position.set(slot.x, slot.h, slot.z);
    rig.root.rotation.y = slot.yaw;
    scene.add(rig.root);
    rigs.push(rig);
  }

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
  let elapsed = 0;
  let lastMs = performance.now();

  function tick() {
    if (disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) / 1000));
    lastMs = now;
    elapsed += dt;

    camera.position.x = Math.sin(elapsed * 0.35) * 3.4;
    camera.position.y = 4.2 + Math.sin(elapsed * 0.5) * 0.25;
    camera.position.z = 11.4 + Math.cos(elapsed * 0.35) * 1.1;
    camera.lookAt(0, 1.5, 0);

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
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(swTimerId);
      ro.disconnect();
      for (const r of rigs) r.dispose();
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
