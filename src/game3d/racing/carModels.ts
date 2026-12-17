import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import {
  getKartCarSpec,
  getKartPaintSpec,
  type KartCarBodyStyle,
  type KartCarId,
  type KartPaintId,
} from '../../config/kartGarageConfig';
import type { GraphicsQualityTier } from '../../lib/graphicsSettings';

export interface CarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  frontWheelPivots: THREE.Group[];
  wheelMeshes: THREE.Object3D[];
  brakeLightMat: THREE.MeshStandardMaterial;
  nitroFlames: THREE.Mesh[];
  paintMat: THREE.MeshPhysicalMaterial;
  setPaint: (paintId: KartPaintId) => void;
  setBraking: (braking: boolean) => void;
  setNitroActive: (active: boolean, timeSec: number) => void;
  updateWheels: (speedMps: number, steerRad: number, dt: number) => void;
  setChassisPose?: (steerRad: number, accel: number, dt: number) => void;
  dispose: () => void;
}

// Cached shared loaders & textures
let sharedGltfLoader: GLTFLoader | null = null;
let sharedDracoLoader: DRACOLoader | null = null;
let cachedTireTreadTex: THREE.CanvasTexture | null = null;
let cachedContactShadowTex: THREE.CanvasTexture | null = null;
let cachedBrakeDiscTex: THREE.CanvasTexture | null = null;
let cachedHeadlightPoolTex: THREE.CanvasTexture | null = null;
const cachedGlbManifest: Partial<Record<KartCarId, boolean>> = {};
const cachedGlbScenes = new Map<KartCarId, THREE.Group>();

export function setCarGlbManifest(manifest: Partial<Record<KartCarId, boolean>>) {
  Object.assign(cachedGlbManifest, manifest);
}

function getSharedGltfLoader(): GLTFLoader {
  if (!sharedGltfLoader) {
    sharedDracoLoader = new DRACOLoader();
    sharedDracoLoader.setDecoderPath(
      'https://www.gstatic.com/draco/versioned/decoders/1.5.6/'
    );
    sharedGltfLoader = new GLTFLoader();
    sharedGltfLoader.setDRACOLoader(sharedDracoLoader);
  }
  return sharedGltfLoader;
}

function getTireTreadTexture(): THREE.CanvasTexture {
  if (cachedTireTreadTex) return cachedTireTreadTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#181b21';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#090b0e';
  ctx.lineWidth = 5;
  for (let y = 0; y < 128; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(64, y + 8);
    ctx.lineTo(128, y);
    ctx.stroke();
  }
  ctx.fillStyle = '#242933';
  ctx.fillRect(58, 0, 12, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedTireTreadTex = tex;
  return tex;
}

function getBrakeDiscTexture(): THREE.CanvasTexture {
  if (cachedBrakeDiscTex) return cachedBrakeDiscTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 2;
  for (let r = 24; r <= 56; r += 8) {
    ctx.beginPath();
    ctx.arc(64, 64, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#1e293b';
  for (let a = 0; a < 12; a++) {
    const ang = (a / 12) * Math.PI * 2;
    for (const r of [34, 46]) {
      ctx.beginPath();
      ctx.arc(64 + Math.cos(ang) * r, 64 + Math.sin(ang) * r, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedBrakeDiscTex = tex;
  return tex;
}

function getHeadlightPoolTexture(): THREE.CanvasTexture {
  if (cachedHeadlightPoolTex) return cachedHeadlightPoolTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 118, 4, 64, 60, 62);
  grad.addColorStop(0, 'rgba(255, 248, 220, 0.34)');
  grad.addColorStop(0.5, 'rgba(255, 240, 195, 0.14)');
  grad.addColorStop(1, 'rgba(255, 240, 195, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  cachedHeadlightPoolTex = tex;
  return tex;
}

export function getCarContactShadowTexture(): THREE.CanvasTexture {
  if (cachedContactShadowTex) return cachedContactShadowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 62);
  grad.addColorStop(0, 'rgba(4, 7, 13, 0.78)');
  grad.addColorStop(0.55, 'rgba(4, 7, 13, 0.44)');
  grad.addColorStop(1, 'rgba(4, 7, 13, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  cachedContactShadowTex = tex;
  return tex;
}

interface StyleProportions {
  length: number;
  width: number;
  bodyHeight: number;
  cabinHeight: number;
  hoodLen: number;
  rearDeckLen: number;
  wheelRadius: number;
  wheelWidth: number;
  wingHeight: number;
  wingWidth: number;
  spoilerStyle: 'hatch' | 'lip' | 'gt' | 'hyper';
  openTop: boolean;
  caliperColor: number;
  rimStyle: 'five' | 'turbine' | 'mesh';
}

function getStyleProportions(style: KartCarBodyStyle): StyleProportions {
  switch (style) {
    case 'hatch':
      return {
        length: 3.95,
        width: 1.88,
        bodyHeight: 0.62,
        cabinHeight: 0.56,
        hoodLen: 1.05,
        rearDeckLen: 0.48,
        wheelRadius: 0.36,
        wheelWidth: 0.28,
        wingHeight: 0.16,
        wingWidth: 1.48,
        spoilerStyle: 'hatch',
        openTop: false,
        caliperColor: 0xef4444,
        rimStyle: 'five',
      };
    case 'tuner':
      return {
        length: 4.28,
        width: 1.94,
        bodyHeight: 0.58,
        cabinHeight: 0.5,
        hoodLen: 1.28,
        rearDeckLen: 0.76,
        wheelRadius: 0.37,
        wheelWidth: 0.3,
        wingHeight: 0.32,
        wingWidth: 1.66,
        spoilerStyle: 'gt',
        openTop: false,
        caliperColor: 0x38bdf8,
        rimStyle: 'five',
      };
    case 'spyder':
      return {
        length: 4.24,
        width: 2.02,
        bodyHeight: 0.52,
        cabinHeight: 0.42,
        hoodLen: 1.38,
        rearDeckLen: 0.88,
        wheelRadius: 0.37,
        wheelWidth: 0.32,
        wingHeight: 0.14,
        wingWidth: 1.72,
        spoilerStyle: 'lip',
        openTop: true,
        caliperColor: 0xf59e0b,
        rimStyle: 'turbine',
      };
    case 'gt':
      return {
        length: 4.46,
        width: 2.04,
        bodyHeight: 0.55,
        cabinHeight: 0.48,
        hoodLen: 1.5,
        rearDeckLen: 0.8,
        wheelRadius: 0.38,
        wheelWidth: 0.33,
        wingHeight: 0.36,
        wingWidth: 1.84,
        spoilerStyle: 'gt',
        openTop: false,
        caliperColor: 0x10b981,
        rimStyle: 'mesh',
      };
    case 'coupe':
      return {
        length: 4.52,
        width: 2.1,
        bodyHeight: 0.5,
        cabinHeight: 0.44,
        hoodLen: 1.42,
        rearDeckLen: 0.96,
        wheelRadius: 0.39,
        wheelWidth: 0.35,
        wingHeight: 0.38,
        wingWidth: 1.92,
        spoilerStyle: 'gt',
        openTop: false,
        caliperColor: 0x38bdf8,
        rimStyle: 'turbine',
      };
    case 'hyper':
    default:
      return {
        length: 4.72,
        width: 2.16,
        bodyHeight: 0.48,
        cabinHeight: 0.41,
        hoodLen: 1.48,
        rearDeckLen: 1.12,
        wheelRadius: 0.4,
        wheelWidth: 0.37,
        wingHeight: 0.42,
        wingWidth: 2.04,
        spoilerStyle: 'hyper',
        openTop: false,
        caliperColor: 0xf5c542,
        rimStyle: 'mesh',
      };
  }
}

function buildLoftedHullGeometry(p: StyleProportions, highDetail: boolean): THREE.BufferGeometry {
  // Side-profile silhouette in XY (X = Z along car length, Y = height), extruded along car width
  const halfL = p.length / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-halfL, 0.14);
  shape.lineTo(halfL - 0.12, 0.12); // bottom undertray
  shape.quadraticCurveTo(halfL + 0.06, 0.14, halfL + 0.04, 0.3); // front splitter nose
  shape.quadraticCurveTo(halfL - 0.06, p.bodyHeight * 0.85, halfL - p.hoodLen, p.bodyHeight); // sculpted hood
  if (p.openTop) {
    shape.lineTo(halfL - p.hoodLen - 0.42, p.bodyHeight + p.cabinHeight * 0.72); // raked windshield
    shape.lineTo(-halfL + p.rearDeckLen + 0.28, p.bodyHeight + p.cabinHeight * 0.42); // open cockpit roll hoops
    shape.lineTo(-halfL + p.rearDeckLen - 0.1, p.bodyHeight + 0.06); // rear buttress
  } else {
    shape.quadraticCurveTo(
      halfL - p.hoodLen - 0.36,
      p.bodyHeight + p.cabinHeight * 0.92,
      halfL - p.hoodLen - 0.78,
      p.bodyHeight + p.cabinHeight
    ); // windshield
    shape.lineTo(-halfL + p.rearDeckLen + 0.56, p.bodyHeight + p.cabinHeight * 0.96); // roofline
    shape.quadraticCurveTo(
      -halfL + p.rearDeckLen + 0.1,
      p.bodyHeight + p.cabinHeight * 0.52,
      -halfL + 0.1,
      p.bodyHeight + 0.08
    ); // fastback rear glass deck
  }
  shape.lineTo(-halfL - 0.02, p.bodyHeight * 0.78); // rear fascia top
  shape.quadraticCurveTo(-halfL - 0.04, 0.22, -halfL, 0.14); // diffuser kickup

  const extrudeDepth = p.width - 0.28;
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.1,
    bevelSegments: highDetail ? 5 : 3,
    curveSegments: highDetail ? 18 : 11,
  });
  // Center extrusion along Z, then rotate so car length faces +Z and width lies along X
  geom.translate(0, 0, -extrudeDepth / 2);
  geom.rotateY(-Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

function buildWheelAssembly(
  p: StyleProportions,
  isLeft: boolean,
  highDetail: boolean,
  tireMat: THREE.MeshStandardMaterial,
  rimMat: THREE.MeshStandardMaterial,
  rotorMat: THREE.MeshStandardMaterial,
  caliperMat: THREE.MeshStandardMaterial,
  disposableGeos: THREE.BufferGeometry[]
): { spinningWheel: THREE.Group; caliper: THREE.Mesh } {
  const wheelGroup = new THREE.Group();
  const radialSegs = highDetail ? 28 : 20;

  // Rubber tire cylinder with beveled outer profile
  const tireGeo = new THREE.CylinderGeometry(
    p.wheelRadius,
    p.wheelRadius,
    p.wheelWidth,
    radialSegs
  );
  tireGeo.rotateZ(Math.PI / 2);
  disposableGeos.push(tireGeo);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  wheelGroup.add(tire);

  // Sidewall shoulder ring & outer alloy rim lip
  const sideSign = isLeft ? 1 : -1;
  const lipGeo = new THREE.TorusGeometry(p.wheelRadius * 0.7, 0.024, 8, radialSegs);
  lipGeo.rotateY(Math.PI / 2);
  disposableGeos.push(lipGeo);
  const lip = new THREE.Mesh(lipGeo, rimMat);
  lip.position.x = sideSign * (p.wheelWidth * 0.47);
  wheelGroup.add(lip);

  // Recessed metallic wheel barrel
  const rimBarrelGeo = new THREE.CylinderGeometry(
    p.wheelRadius * 0.67,
    p.wheelRadius * 0.67,
    p.wheelWidth + 0.012,
    20
  );
  rimBarrelGeo.rotateZ(Math.PI / 2);
  disposableGeos.push(rimBarrelGeo);
  const rimBarrel = new THREE.Mesh(rimBarrelGeo, rimMat);
  wheelGroup.add(rimBarrel);

  // Ventilated slotted steel brake rotor inside wheel barrel
  const rotorGeo = new THREE.CylinderGeometry(
    p.wheelRadius * 0.54,
    p.wheelRadius * 0.54,
    0.04,
    20
  );
  rotorGeo.rotateZ(Math.PI / 2);
  disposableGeos.push(rotorGeo);
  const rotor = new THREE.Mesh(rotorGeo, rotorMat);
  rotor.position.x = sideSign * (p.wheelWidth * 0.22);
  wheelGroup.add(rotor);

  // Sculpted Y/turbine spokes on outer wheel face
  const spokeCount = p.rimStyle === 'mesh' ? 7 : p.rimStyle === 'turbine' ? 6 : 5;
  const spokeGeo = new THREE.BoxGeometry(0.032, p.wheelRadius * 1.18, 0.05);
  disposableGeos.push(spokeGeo);
  for (let i = 0; i < spokeCount; i++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.position.x = sideSign * (p.wheelWidth * 0.47);
    spoke.rotation.x = (i / spokeCount) * Math.PI;
    wheelGroup.add(spoke);
  }

  // Center lock lug cap
  const hubGeo = new THREE.CylinderGeometry(0.082, 0.092, 0.06, 12);
  hubGeo.rotateZ(Math.PI / 2);
  disposableGeos.push(hubGeo);
  const hub = new THREE.Mesh(hubGeo, caliperMat);
  hub.position.x = sideSign * (p.wheelWidth * 0.48);
  wheelGroup.add(hub);

  // Non-spinning painted brake caliper attached on pivot hub carrier
  const caliperGeo = new THREE.BoxGeometry(0.095, p.wheelRadius * 0.42, p.wheelRadius * 0.34);
  disposableGeos.push(caliperGeo);
  const caliper = new THREE.Mesh(caliperGeo, caliperMat);
  caliper.position.set(
    sideSign * (p.wheelWidth * 0.25),
    p.wheelRadius * 0.16,
    -p.wheelRadius * 0.34
  );

  return { spinningWheel: wheelGroup, caliper };
}

/**
 * Builds a complete, multi-part sculpted sports car (aerodynamic arches, splitter canards,
 * brake rotors & calipers, detailed cockpit driver & dashboard, metallic clearcoat PBR,
 * and optional Draco GLB upgrade when available).
 */
export function buildSportsCarRig(
  carId: KartCarId,
  paintId: KartPaintId,
  options?: { castShadow?: boolean; isSoftwareGl?: boolean; qualityTier?: GraphicsQualityTier }
): CarRig {
  const spec = getKartCarSpec(carId);
  const paintSpec = getKartPaintSpec(paintId);
  const p = getStyleProportions(spec.bodyStyle);
  const tier = options?.qualityTier ?? (options?.isSoftwareGl ? 'low' : 'high');
  const highDetail = tier === 'high' || tier === 'ultra';
  const castShadow = (options?.castShadow ?? true) && tier !== 'low';

  const root = new THREE.Group();
  root.name = `car_${spec.id}`;
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];

  // 1. Metallic Clear-Coat Car Paint (PBR) + Racing Accent Stripe
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(paintSpec.hex),
    metalness: paintSpec.metalness,
    roughness: paintSpec.roughness,
    clearcoat: paintSpec.clearcoat,
    clearcoatRoughness: tier === 'ultra' ? 0.04 : 0.07,
    envMapIntensity: tier === 'ultra' ? 1.65 : 1.35,
  });
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(paintSpec.accentHex),
    metalness: 0.72,
    roughness: 0.18,
    clearcoat: 1.0,
    envMapIntensity: 1.45,
  });
  disposableMats.push(paintMat, accentMat);

  // Carbon fiber / dark aero trim
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x141820,
    metalness: 0.48,
    roughness: 0.4,
  });
  disposableMats.push(carbonMat);

  // Tinted cabin glass (driver & cockpit clearly visible inside!)
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x162436,
    metalness: 0.12,
    roughness: 0.06,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    envMapIntensity: 1.7,
  });
  disposableMats.push(glassMat);

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xfff3c4,
    emissiveIntensity: tier === 'ultra' ? 2.8 : 2.2,
    roughness: 0.1,
    metalness: 0.2,
  });
  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    emissive: 0x7dd3fc,
    emissiveIntensity: 2.2,
    roughness: 0.12,
  });
  disposableMats.push(headlightMat, drlMat);

  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0xff2222,
    emissiveIntensity: 1.25,
    roughness: 0.16,
  });
  disposableMats.push(brakeLightMat);

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.94,
    roughness: 0.12,
  });
  const rotorMat = new THREE.MeshStandardMaterial({
    map: getBrakeDiscTexture(),
    color: 0xcbd5e1,
    metalness: 0.85,
    roughness: 0.3,
  });
  disposableMats.push(chromeMat, rotorMat);

  const tireMat = new THREE.MeshStandardMaterial({
    map: getTireTreadTexture(),
    roughness: 0.84,
    metalness: 0.05,
  });
  disposableMats.push(tireMat);

  const caliperMat = new THREE.MeshStandardMaterial({
    color: p.caliperColor,
    metalness: 0.58,
    roughness: 0.25,
  });
  disposableMats.push(caliperMat);

  // 2. Main Sculpted Lofted Hull + Dual-Tone Livery Racing Stripe
  const hullGeo = buildLoftedHullGeometry(p, highDetail);
  disposableGeos.push(hullGeo);
  const hullMesh = new THREE.Mesh(hullGeo, paintMat);
  hullMesh.position.y = p.wheelRadius * 0.42;
  hullMesh.castShadow = castShadow;
  hullMesh.receiveShadow = true;
  bodyGroup.add(hullMesh);

  const hoodStripeGeo = new THREE.BoxGeometry(0.18, 0.025, p.hoodLen * 0.84);
  disposableGeos.push(hoodStripeGeo);
  for (const sx of [-0.14, 0.14]) {
    const stripe = new THREE.Mesh(hoodStripeGeo, accentMat);
    stripe.position.set(
      sx,
      p.wheelRadius * 0.42 + p.bodyHeight + 0.02,
      p.length / 2 - p.hoodLen * 0.52
    );
    stripe.rotation.x = 0.08;
    bodyGroup.add(stripe);
  }

  // 3. Sculpted Curved Wheel-Arch Fenders (4 rounded fender flares)
  const halfL = p.length / 2;
  const frontZ = halfL - 0.82;
  const rearZ = -halfL + 0.84;
  const archGeo = new THREE.TorusGeometry(p.wheelRadius + 0.1, 0.075, 8, 16, Math.PI * 0.88);
  archGeo.rotateY(Math.PI / 2);
  archGeo.rotateX(Math.PI * 0.06);
  disposableGeos.push(archGeo);
  for (const sx of [-1, 1]) {
    for (const wz of [frontZ, rearZ]) {
      const arch = new THREE.Mesh(archGeo, paintMat);
      arch.position.set(sx * (p.width * 0.48), p.wheelRadius + 0.02, wz);
      arch.castShadow = castShadow;
      bodyGroup.add(arch);
    }
  }

  // 4. Lower Carbon Front Splitter + Aero Canards + Side Skirts & Finned Rear Diffuser
  const splitterGeo = new THREE.BoxGeometry(p.width + 0.08, 0.07, 0.62);
  const canardGeo = new THREE.BoxGeometry(0.05, 0.14, 0.34);
  disposableGeos.push(splitterGeo, canardGeo);
  const splitter = new THREE.Mesh(splitterGeo, carbonMat);
  splitter.position.set(0, 0.21, halfL - 0.14);
  bodyGroup.add(splitter);

  for (const sx of [-1, 1]) {
    const canard = new THREE.Mesh(canardGeo, accentMat);
    canard.position.set(sx * (p.width * 0.52), 0.27, halfL - 0.22);
    canard.rotation.z = sx * -0.18;
    bodyGroup.add(canard);
  }

  const skirtGeo = new THREE.BoxGeometry(0.14, 0.11, p.length * 0.56);
  const intakeStrakeGeo = new THREE.BoxGeometry(0.07, 0.24, 0.56);
  disposableGeos.push(skirtGeo, intakeStrakeGeo);
  for (const sx of [-1, 1]) {
    const skirt = new THREE.Mesh(skirtGeo, carbonMat);
    skirt.position.set(sx * (p.width * 0.495), 0.23, 0);
    bodyGroup.add(skirt);

    const intake = new THREE.Mesh(intakeStrakeGeo, carbonMat);
    intake.position.set(sx * (p.width * 0.47), p.wheelRadius * 0.42 + p.bodyHeight * 0.58, -0.32);
    bodyGroup.add(intake);
  }

  const diffuserGeo = new THREE.BoxGeometry(p.width - 0.14, 0.22, 0.34);
  const finGeo = new THREE.BoxGeometry(0.04, 0.18, 0.28);
  disposableGeos.push(diffuserGeo, finGeo);
  const diffuser = new THREE.Mesh(diffuserGeo, carbonMat);
  diffuser.position.set(0, 0.28, -halfL + 0.06);
  bodyGroup.add(diffuser);
  for (const fx of [-0.46, -0.16, 0.16, 0.46]) {
    const fin = new THREE.Mesh(finGeo, carbonMat);
    fin.position.set(fx, 0.24, -halfL - 0.04);
    bodyGroup.add(fin);
  }

  // 5. Recessed Cockpit + Bucket Seats + Digital Dash + Driver & Helmet
  const cockpitZ = -0.18;
  const interiorGeo = new THREE.BoxGeometry(p.width * 0.64, 0.34, 1.38);
  const dashGeo = new THREE.BoxGeometry(p.width * 0.58, 0.16, 0.26);
  const gaugeGeo = new THREE.BoxGeometry(0.24, 0.06, 0.03);
  disposableGeos.push(interiorGeo, dashGeo, gaugeGeo);

  const interior = new THREE.Mesh(interiorGeo, carbonMat);
  interior.position.set(0, p.wheelRadius * 0.42 + p.bodyHeight + 0.06, cockpitZ);
  bodyGroup.add(interior);

  const dash = new THREE.Mesh(dashGeo, carbonMat);
  dash.position.set(0, p.wheelRadius * 0.42 + p.bodyHeight + 0.22, cockpitZ + 0.46);
  bodyGroup.add(dash);

  const dashGaugeMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  disposableMats.push(dashGaugeMat);
  const gauge = new THREE.Mesh(gaugeGeo, dashGaugeMat);
  gauge.position.set(-0.24, p.wheelRadius * 0.42 + p.bodyHeight + 0.27, cockpitZ + 0.32);
  bodyGroup.add(gauge);

  const driverGroup = new THREE.Group();
  const suitMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.72,
  });
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    metalness: 0.25,
    roughness: 0.16,
    clearcoat: 1.0,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.92,
    roughness: 0.08,
  });
  disposableMats.push(suitMat, helmetMat, visorMat);

  const torsoGeo = new THREE.CylinderGeometry(0.16, 0.21, 0.34, 10);
  const seatBackGeo = new THREE.BoxGeometry(0.36, 0.42, 0.1);
  const helmetGeo = new THREE.SphereGeometry(0.155, 14, 12);
  const visorGeo = new THREE.BoxGeometry(0.24, 0.075, 0.14);
  const wheelRimGeo = new THREE.TorusGeometry(0.13, 0.022, 8, 16);
  disposableGeos.push(torsoGeo, seatBackGeo, helmetGeo, visorGeo, wheelRimGeo);

  for (const sx of [-0.24, 0.24]) {
    const seatBack = new THREE.Mesh(seatBackGeo, suitMat);
    seatBack.position.set(sx, p.wheelRadius * 0.42 + p.bodyHeight + 0.28, cockpitZ - 0.28);
    seatBack.rotation.x = -0.18;
    driverGroup.add(seatBack);
  }

  const torso = new THREE.Mesh(torsoGeo, suitMat);
  torso.position.set(-0.24, p.wheelRadius * 0.42 + p.bodyHeight + 0.18, cockpitZ - 0.08);
  driverGroup.add(torso);

  const helmet = new THREE.Mesh(helmetGeo, helmetMat);
  helmet.position.set(-0.24, p.wheelRadius * 0.42 + p.bodyHeight + 0.4, cockpitZ - 0.06);
  driverGroup.add(helmet);

  const visor = new THREE.Mesh(visorGeo, visorMat);
  visor.position.set(-0.24, p.wheelRadius * 0.42 + p.bodyHeight + 0.41, cockpitZ + 0.05);
  driverGroup.add(visor);

  const steeringWheel = new THREE.Mesh(wheelRimGeo, carbonMat);
  steeringWheel.position.set(-0.24, p.wheelRadius * 0.42 + p.bodyHeight + 0.24, cockpitZ + 0.34);
  steeringWheel.rotation.x = 0.32;
  driverGroup.add(steeringWheel);
  bodyGroup.add(driverGroup);

  // 6. Windshield & Side Windows
  const windshieldGeo = new THREE.BoxGeometry(p.width * 0.72, 0.04, 0.88);
  disposableGeos.push(windshieldGeo);
  const windshield = new THREE.Mesh(windshieldGeo, glassMat);
  windshield.position.set(
    0,
    p.wheelRadius * 0.42 + p.bodyHeight + p.cabinHeight * 0.56,
    halfL - p.hoodLen - 0.36
  );
  windshield.rotation.x = 0.58;
  windshield.renderOrder = 3;
  bodyGroup.add(windshield);

  if (!p.openTop) {
    const sideGlassGeo = new THREE.BoxGeometry(0.03, p.cabinHeight * 0.62, 1.32);
    disposableGeos.push(sideGlassGeo);
    for (const sx of [-1, 1]) {
      const sideGlass = new THREE.Mesh(sideGlassGeo, glassMat);
      sideGlass.position.set(
        sx * (p.width * 0.39),
        p.wheelRadius * 0.42 + p.bodyHeight + p.cabinHeight * 0.5,
        cockpitZ
      );
      sideGlass.rotation.z = sx * 0.22;
      sideGlass.renderOrder = 3;
      bodyGroup.add(sideGlass);
    }

    const rearGlassGeo = new THREE.BoxGeometry(p.width * 0.68, 0.04, 0.78);
    disposableGeos.push(rearGlassGeo);
    const rearGlass = new THREE.Mesh(rearGlassGeo, glassMat);
    rearGlass.position.set(
      0,
      p.wheelRadius * 0.42 + p.bodyHeight + p.cabinHeight * 0.54,
      -halfL + p.rearDeckLen + 0.26
    );
    rearGlass.rotation.x = -0.46;
    rearGlass.renderOrder = 3;
    bodyGroup.add(rearGlass);

    if (spec.bodyStyle === 'gt' || spec.bodyStyle === 'coupe' || spec.bodyStyle === 'hyper') {
      const scoopGeo = new THREE.BoxGeometry(0.28, 0.1, 0.58);
      disposableGeos.push(scoopGeo);
      const scoop = new THREE.Mesh(scoopGeo, carbonMat);
      scoop.position.set(
        0,
        p.wheelRadius * 0.42 + p.bodyHeight + p.cabinHeight + 0.04,
        cockpitZ - 0.18
      );
      bodyGroup.add(scoop);
    }
  }

  // 7. Aerodynamic Side Mirrors
  const mirrorStemGeo = new THREE.BoxGeometry(0.18, 0.045, 0.06);
  const mirrorCapGeo = new THREE.BoxGeometry(0.2, 0.1, 0.14);
  disposableGeos.push(mirrorStemGeo, mirrorCapGeo);
  for (const sx of [-1, 1]) {
    const stem = new THREE.Mesh(mirrorStemGeo, carbonMat);
    stem.position.set(sx * (p.width * 0.48), p.wheelRadius * 0.42 + p.bodyHeight + 0.12, halfL - p.hoodLen - 0.34);
    bodyGroup.add(stem);
    const cap = new THREE.Mesh(mirrorCapGeo, paintMat);
    cap.position.set(sx * (p.width * 0.55), p.wheelRadius * 0.42 + p.bodyHeight + 0.16, halfL - p.hoodLen - 0.38);
    bodyGroup.add(cap);
  }

  // 8. Recessed Projector Headlights + DRL Blades & Front Intake Grille
  const hlHousingGeo = new THREE.BoxGeometry(0.46, 0.15, 0.11);
  const hlGeo = new THREE.BoxGeometry(0.36, 0.09, 0.12);
  const drlGeo = new THREE.BoxGeometry(0.44, 0.032, 0.13);
  disposableGeos.push(hlHousingGeo, hlGeo, drlGeo);
  for (const sx of [-1, 1]) {
    const hx = sx * (p.width * 0.32);
    const hy = p.wheelRadius * 0.42 + p.bodyHeight * 0.64;
    const hz = halfL - 0.03;
    const housing = new THREE.Mesh(hlHousingGeo, carbonMat);
    housing.position.set(hx, hy, hz - 0.01);
    housing.rotation.y = sx * -0.18;
    bodyGroup.add(housing);

    const hl = new THREE.Mesh(hlGeo, headlightMat);
    hl.position.set(hx, hy, hz);
    hl.rotation.y = sx * -0.18;
    bodyGroup.add(hl);

    const drl = new THREE.Mesh(drlGeo, drlMat);
    drl.position.set(hx, hy + 0.065, hz + 0.01);
    drl.rotation.y = sx * -0.18;
    bodyGroup.add(drl);
  }

  const grilleGeo = new THREE.BoxGeometry(p.width * 0.56, 0.18, 0.08);
  disposableGeos.push(grilleGeo);
  const grille = new THREE.Mesh(grilleGeo, carbonMat);
  grille.position.set(0, p.wheelRadius * 0.42 + 0.22, halfL + 0.01);
  bodyGroup.add(grille);

  // Optional soft floor headlight glow beam on High/Ultra
  if (highDetail) {
    const beamGeo = new THREE.PlaneGeometry(p.width * 1.35, 3.2);
    beamGeo.rotateX(-Math.PI / 2);
    const beamMat = new THREE.MeshBasicMaterial({
      map: getHeadlightPoolTexture(),
      transparent: true,
      opacity: tier === 'ultra' ? 0.55 : 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposableGeos.push(beamGeo);
    disposableMats.push(beamMat);
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(0, 0.03, halfL + 1.55);
    root.add(beam);
  }

  // 9. Rear LED Tail Light Bar
  const tailGeo = new THREE.BoxGeometry(p.width * 0.78, 0.1, 0.08);
  disposableGeos.push(tailGeo);
  const tailBar = new THREE.Mesh(tailGeo, brakeLightMat);
  tailBar.position.set(0, p.wheelRadius * 0.42 + p.bodyHeight * 0.74, -halfL - 0.01);
  bodyGroup.add(tailBar);

  // 10. Rear Spoiler / GT Wing
  const wingBladeGeo = new THREE.BoxGeometry(p.wingWidth, 0.055, 0.28);
  const wingStrutGeo = new THREE.BoxGeometry(0.06, p.wingHeight + 0.08, 0.2);
  const endPlateGeo = new THREE.BoxGeometry(0.04, 0.22, 0.34);
  disposableGeos.push(wingBladeGeo, wingStrutGeo, endPlateGeo);

  const wingY =
    p.spoilerStyle === 'hatch'
      ? p.wheelRadius * 0.42 + p.bodyHeight + p.cabinHeight * 0.85
      : p.wheelRadius * 0.42 + p.bodyHeight + p.wingHeight;
  const wingZ = p.spoilerStyle === 'hatch' ? -halfL + 0.22 : -halfL + 0.18;

  const wingBlade = new THREE.Mesh(wingBladeGeo, p.spoilerStyle === 'lip' ? paintMat : carbonMat);
  wingBlade.position.set(0, wingY, wingZ);
  wingBlade.rotation.x = 0.12;
  wingBlade.castShadow = castShadow;
  bodyGroup.add(wingBlade);

  if (p.spoilerStyle === 'gt' || p.spoilerStyle === 'hyper') {
    for (const sx of [-1, 1]) {
      const strut = new THREE.Mesh(wingStrutGeo, carbonMat);
      strut.position.set(sx * (p.wingWidth * 0.28), wingY - p.wingHeight * 0.5, wingZ + 0.02);
      bodyGroup.add(strut);

      const plate = new THREE.Mesh(endPlateGeo, paintMat);
      plate.position.set(sx * (p.wingWidth * 0.5), wingY, wingZ);
      bodyGroup.add(plate);
    }
  }

  // 11. Twin Chrome Exhaust Pipes + Dark Inner Bore + Nitro Flame Cones
  const exhaustGeo = new THREE.CylinderGeometry(0.068, 0.078, 0.24, 14);
  exhaustGeo.rotateX(Math.PI / 2);
  const boreGeo = new THREE.CylinderGeometry(0.048, 0.048, 0.04, 12);
  boreGeo.rotateX(Math.PI / 2);
  const flameGeo = new THREE.ConeGeometry(0.11, 0.95, 10);
  flameGeo.rotateX(-Math.PI / 2);
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  disposableGeos.push(exhaustGeo, boreGeo, flameGeo);
  disposableMats.push(flameMat);

  const nitroFlames: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) {
    const pipe = new THREE.Mesh(exhaustGeo, chromeMat);
    pipe.position.set(sx * 0.34, 0.26, -halfL - 0.04);
    bodyGroup.add(pipe);

    const bore = new THREE.Mesh(boreGeo, carbonMat);
    bore.position.set(sx * 0.34, 0.26, -halfL - 0.15);
    bodyGroup.add(bore);

    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(sx * 0.34, 0.26, -halfL - 0.58);
    flame.visible = false;
    bodyGroup.add(flame);
    nitroFlames.push(flame);
  }

  // 12. Four Steerable & Rotating Wheels with Stationary Brake Calipers & Slotted Rotors
  const frontWheelPivots: THREE.Group[] = [];
  const wheelMeshes: THREE.Object3D[] = [];
  const trackHalfX = p.width * 0.49;

  const wheelConfigs = [
    { x: trackHalfX, z: frontZ, isFront: true, isLeft: true },
    { x: -trackHalfX, z: frontZ, isFront: true, isLeft: false },
    { x: trackHalfX, z: rearZ, isFront: false, isLeft: true },
    { x: -trackHalfX, z: rearZ, isFront: false, isLeft: false },
  ];

  for (const wc of wheelConfigs) {
    const pivot = new THREE.Group();
    pivot.position.set(wc.x, p.wheelRadius, wc.z);
    const { spinningWheel, caliper } = buildWheelAssembly(
      p,
      wc.isLeft,
      highDetail,
      tireMat,
      chromeMat,
      rotorMat,
      caliperMat,
      disposableGeos
    );
    pivot.add(spinningWheel);
    pivot.add(caliper);
    root.add(pivot);
    wheelMeshes.push(spinningWheel);
    if (wc.isFront) {
      frontWheelPivots.push(pivot);
    }
  }

  // 13. Grounded Soft Contact Shadow Disc (no floating!)
  const shadowGeo = new THREE.PlaneGeometry(p.width * 1.5, p.length * 1.3);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: getCarContactShadowTexture(),
    transparent: true,
    opacity: 0.76,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  disposableGeos.push(shadowGeo);
  disposableMats.push(shadowMat);
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.025;
  root.add(contactShadow);

  // Optional async Draco GLB upgrade ONLY if manifest confirmed /assets/models/cars/{id}.glb exists
  let glbInstance: THREE.Group | null = null;
  let disposed = false;

  if (cachedGlbManifest[carId]) {
    const applyGlb = (template: THREE.Group) => {
      if (disposed) return;
      const cloned = template.clone(true);
      cloned.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.castShadow = castShadow;
          m.receiveShadow = true;
          if (m.name.toLowerCase().includes('body') || m.name.toLowerCase().includes('paint')) {
            m.material = paintMat;
          }
        }
      });
      bodyGroup.visible = false;
      glbInstance = cloned;
      root.add(cloned);
    };

    const cached = cachedGlbScenes.get(carId);
    if (cached) {
      applyGlb(cached);
    } else {
      getSharedGltfLoader().load(
        spec.glbPath,
        (gltf) => {
          const model = gltf.scene;
          const box = new THREE.Box3().setFromObject(model);
          const size = box.getSize(new THREE.Vector3());
          const maxLen = Math.max(size.x, size.z, 0.01);
          const targetScale = p.length / maxLen;
          model.scale.setScalar(targetScale);
          const scaledBox = new THREE.Box3().setFromObject(model);
          const center = scaledBox.getCenter(new THREE.Vector3());
          model.position.set(-center.x, -scaledBox.min.y, -center.z);
          cachedGlbScenes.set(carId, model);
          applyGlb(model);
        },
        undefined,
        () => {
          // Graceful procedural fallback stays active
        }
      );
    }
  }

  return {
    root,
    bodyGroup,
    frontWheelPivots,
    wheelMeshes,
    brakeLightMat,
    nitroFlames,
    paintMat,
    setPaint: (nextPaintId: KartPaintId) => {
      const next = getKartPaintSpec(nextPaintId);
      paintMat.color.set(next.hex);
      paintMat.metalness = next.metalness;
      paintMat.roughness = next.roughness;
      paintMat.clearcoat = next.clearcoat;
      accentMat.color.set(next.accentHex);
    },
    setBraking: (braking: boolean) => {
      brakeLightMat.emissiveIntensity = braking ? 3.8 : 1.15;
    },
    setNitroActive: (active: boolean, timeSec: number) => {
      for (const f of nitroFlames) {
        f.visible = active;
        if (active) {
          const pulse = 0.85 + Math.sin(timeSec * 42) * 0.25;
          f.scale.set(1, 1, pulse);
        }
      }
    },
    updateWheels: (speedMps: number, steerRad: number, dt: number) => {
      const spinDelta = (speedMps / p.wheelRadius) * dt;
      for (const w of wheelMeshes) {
        w.rotation.x += spinDelta;
      }
      for (const pivot of frontWheelPivots) {
        pivot.rotation.y = steerRad * 0.55;
      }
    },
    setChassisPose: (steerRad: number, accel: number, dt: number) => {
      const targetRoll = THREE.MathUtils.clamp(-steerRad * 0.075, -0.055, 0.055);
      const targetPitch = THREE.MathUtils.clamp(-accel * 0.035, -0.04, 0.04);
      bodyGroup.rotation.z = THREE.MathUtils.damp(bodyGroup.rotation.z, targetRoll, 9, dt);
      bodyGroup.rotation.x = THREE.MathUtils.damp(bodyGroup.rotation.x, targetPitch, 9, dt);
    },
    dispose: () => {
      disposed = true;
      if (glbInstance) {
        root.remove(glbInstance);
        glbInstance = null;
      }
      for (const g of disposableGeos) g.dispose();
      for (const m of disposableMats) m.dispose();
    },
  };
}
