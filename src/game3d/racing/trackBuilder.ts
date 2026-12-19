import * as THREE from 'three';
import {
  KART_ITEM_BOX_SPOTS,
  KART_TRACK_HALF_WIDTH,
  KART_TRACK_NITRO_PADS,
  KART_TRACK_SAMPLES,
  getInterpolatedTrackPose,
  projectPointOntoTrack,
} from '../../config/kartTrackConfig';
import { KART_TRACK_CATALOG, type KartTrackThemeSpec } from '../../config/gamesConfig';
import type { GraphicsQualityTier } from '../../lib/graphicsSettings';

export interface BuiltCityCircuit {
  group: THREE.Group;
  nitroMeshes: { id: string; group: THREE.Group; ring: THREE.Mesh; core: THREE.Mesh }[];
  itemBoxMeshes: { id: string; group: THREE.Group; cube: THREE.Mesh; halo: THREE.Mesh }[];
  trackTheme: KartTrackThemeSpec;
  setCountdownStage: (stage: number) => void; // 0 = dark, 1 = 1 red, 2 = 2 red, 3 = 3 red, 4 = ALL GREEN GO!
  updateEnvironment: (timeSec: number) => void;
  dispose: () => void;
}

function createAsphaltTexture(
  maxAnisotropy: number,
  highRes = false
): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const w = highRes ? 1024 : 512;
  const h = highRes ? 1024 : 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Rich dark weathered city asphalt base
  ctx.fillStyle = '#252830';
  ctx.fillRect(0, 0, w, h);

  // Fine mineral aggregate speckle
  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const shade = 28 + Math.floor(Math.random() * 30);
    ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle racing-line tire rubber marks along left/right wheel tracks
  const drawRubberTrack = (cx: number, width: number, alpha: number) => {
    const g = ctx.createLinearGradient(cx - width / 2, 0, cx + width / 2, 0);
    g.addColorStop(0, 'rgba(10,12,16,0)');
    g.addColorStop(0.5, `rgba(10,12,16,${alpha})`);
    g.addColorStop(1, 'rgba(10,12,16,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - width / 2, 0, width, h);
  };
  drawRubberTrack(w * 0.28, 76, 0.34);
  drawRubberTrack(w * 0.72, 76, 0.34);
  drawRubberTrack(w * 0.5, 44, 0.16);

  // Crisp white shoulder edge lines
  ctx.fillStyle = '#eef2f6';
  ctx.fillRect(18, 0, 12, h);
  ctx.fillRect(w - 30, 0, 12, h);

  // Dashed center lane guide
  ctx.fillStyle = 'rgba(248, 224, 150, 0.72)';
  for (let y = 0; y < h; y += 64) {
    ctx.fillRect(w / 2 - 4, y + 8, 8, 32);
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 78);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  // Matching roughness canvas (shinier in rubber tracks, rougher on shoulders)
  const rc = document.createElement('canvas');
  rc.width = 256;
  rc.height = 256;
  const rctx = rc.getContext('2d')!;
  rctx.fillStyle = '#c8c8c8';
  rctx.fillRect(0, 0, 256, 256);
  rctx.fillStyle = '#929292';
  rctx.fillRect(52, 0, 42, 256);
  rctx.fillRect(162, 0, 42, 256);
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, 78);
  roughnessMap.anisotropy = maxAnisotropy;

  return { map, roughnessMap };
}

function createCurbTexture(
  maxAnisotropy: number,
  primaryColor = '#dc2626',
  secondaryColor = '#f8fafc'
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  for (let y = 0; y < 256; y += 64) {
    ctx.fillStyle = (y / 64) % 2 === 0 ? primaryColor : secondaryColor;
    ctx.fillRect(0, y, 64, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 145);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createCheckeredTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const cell = 16;
  for (let y = 0; y < 128; y += cell) {
    for (let x = 0; x < 256; x += cell) {
      const dark = ((x / cell + y / cell) & 1) === 0;
      ctx.fillStyle = dark ? '#11151d' : '#f8fafc';
      ctx.fillRect(x, y, cell, cell);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createBuildingFacadeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#252d3c';
  ctx.fillRect(0, 0, 256, 512);

  // Architectural glass bands lit with warm golden-hour sunset reflections
  for (let y = 14; y < 500; y += 26) {
    for (let x = 12; x < 244; x += 28) {
      const lit = Math.random();
      if (lit < 0.25) {
        ctx.fillStyle = '#f5b867';
      } else if (lit < 0.55) {
        ctx.fillStyle = '#536c8a';
      } else {
        ctx.fillStyle = '#1b2432';
      }
      ctx.fillRect(x, y, 18, 16);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGoldenHourSkyTexture(theme?: KartTrackThemeSpec): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, theme?.skyTop || '#131d3b');
  grad.addColorStop(0.35, theme?.id === 'neon_harbor' ? '#0f2947' : theme?.id === 'cyber_canyon' ? '#3b1452' : '#2d3f6b');
  grad.addColorStop(0.56, theme?.id === 'neon_harbor' ? '#0e4c6b' : theme?.id === 'cyber_canyon' ? '#7e2262' : '#8d5863');
  grad.addColorStop(0.69, theme?.skyHorizon || '#df7e4d');
  grad.addColorStop(0.8, theme?.id === 'neon_harbor' ? '#22d3ee' : theme?.id === 'cyber_canyon' ? '#f472b6' : '#f6b868');
  grad.addColorStop(1.0, theme?.id === 'neon_harbor' ? '#081826' : theme?.id === 'cyber_canyon' ? '#230d24' : '#30242d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Soft glowing low sun / moon halo
  const sunGrad = ctx.createRadialGradient(340, 332, 6, 340, 332, 118);
  sunGrad.addColorStop(0, theme?.id === 'neon_harbor' ? 'rgba(224,242,254,1)' : 'rgba(255, 252, 224, 1)');
  sunGrad.addColorStop(0.22, theme?.id === 'neon_harbor' ? 'rgba(56,189,248,0.8)' : theme?.id === 'cyber_canyon' ? 'rgba(244,114,182,0.8)' : 'rgba(255, 214, 130, 0.85)');
  sunGrad.addColorStop(0.55, theme?.id === 'neon_harbor' ? 'rgba(14,165,233,0.28)' : theme?.id === 'cyber_canyon' ? 'rgba(168,85,247,0.3)' : 'rgba(248, 138, 66, 0.32)');
  sunGrad.addColorStop(1, 'rgba(248, 138, 66, 0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, 512, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildClosedRibbonGeometry(
  innerOffset: number,
  outerOffset: number,
  yHeight: number
): THREE.BufferGeometry {
  const n = KART_TRACK_SAMPLES.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = KART_TRACK_SAMPLES[i % n];
    const vCoord = i / n;
    const ix = s.x + s.rx * innerOffset;
    const iz = s.z + s.rz * innerOffset;
    const ox = s.x + s.rx * outerOffset;
    const oz = s.z + s.rz * outerOffset;

    positions.push(ix, yHeight, iz, ox, yHeight, oz);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, vCoord, 1, vCoord);

    if (i < n) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function buildGuardRailGeometry(offset: number, heightBottom: number, heightTop: number): THREE.BufferGeometry {
  const n = KART_TRACK_SAMPLES.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = KART_TRACK_SAMPLES[i % n];
    const px = s.x + s.rx * offset;
    const pz = s.z + s.rz * offset;
    const vCoord = i / n;

    positions.push(px, heightBottom, pz, px, heightTop, pz);
    uvs.push(0, vCoord, 1, vCoord);

    if (i < n) {
      const b = i * 2;
      indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      // Double-sided inward & outward visibility
      indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildGoldenHourCityCircuit(
  renderer: THREE.WebGLRenderer,
  qualityTier: GraphicsQualityTier,
  trackId = 'golden_circuit'
): BuiltCityCircuit {
  const trackTheme =
    KART_TRACK_CATALOG.find((t) => t.id === trackId) || KART_TRACK_CATALOG[0];
  const group = new THREE.Group();
  const maxAniso = Math.min(
    qualityTier === 'ultra' ? 16 : 8,
    renderer.capabilities.getMaxAnisotropy()
  );
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  // 1. Track-Themed Sky Dome
  const skyTex = createGoldenHourSkyTexture(trackTheme);
  texs.push(skyTex);
  const skyGeo = new THREE.SphereGeometry(520, 28, 20);
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTex,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  geos.push(skyGeo);
  mats.push(skyMat);
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyDome);

  // 2. Expansive Ground Terrain (warm urban concrete + park infield grass, extends far into horizon fog)
  const groundGeo = new THREE.PlaneGeometry(1100, 1100);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new THREE.MeshStandardMaterial({
    color: trackTheme.groundHex,
    roughness: 0.94,
    metalness: 0.02,
  });
  geos.push(groundGeo);
  mats.push(groundMat);
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.set(60, -0.06, 0);
  ground.receiveShadow = true;
  group.add(ground);

  // Asphalt apron / runoff shoulders around the entire circuit
  const apronGeo = buildClosedRibbonGeometry(
    -(KART_TRACK_HALF_WIDTH + 5.5),
    KART_TRACK_HALF_WIDTH + 5.5,
    0.0
  );
  const apronMat = new THREE.MeshStandardMaterial({
    color: 0x393d47,
    roughness: 0.9,
    metalness: 0.05,
  });
  geos.push(apronGeo);
  mats.push(apronMat);
  const apron = new THREE.Mesh(apronGeo, apronMat);
  apron.receiveShadow = true;
  group.add(apron);

  // 3. Main Racing Asphalt Ribbon
  const { map: asphaltMap, roughnessMap: asphaltRough } = createAsphaltTexture(
    maxAniso,
    qualityTier === 'ultra'
  );
  texs.push(asphaltMap, asphaltRough);
  const roadGeo = buildClosedRibbonGeometry(-KART_TRACK_HALF_WIDTH, KART_TRACK_HALF_WIDTH, 0.03);
  const roadMat = new THREE.MeshStandardMaterial({
    color: trackTheme.roadTint,
    map: asphaltMap,
    roughnessMap: asphaltRough,
    roughness: 0.85,
    metalness: 0.08,
  });
  geos.push(roadGeo);
  mats.push(roadMat);
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // 4. Alternating FIA Apex Curbs (Left & Right shoulders, track themed)
  const curbTex = createCurbTexture(maxAniso, trackTheme.curbPrimary, trackTheme.curbSecondary);
  texs.push(curbTex);
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbTex,
    roughness: 0.72,
    metalness: 0.05,
  });
  mats.push(curbMat);
  const leftCurbGeo = buildClosedRibbonGeometry(
    -(KART_TRACK_HALF_WIDTH + 1.35),
    -KART_TRACK_HALF_WIDTH + 0.05,
    0.055
  );
  const rightCurbGeo = buildClosedRibbonGeometry(
    KART_TRACK_HALF_WIDTH - 0.05,
    KART_TRACK_HALF_WIDTH + 1.35,
    0.055
  );
  geos.push(leftCurbGeo, rightCurbGeo);
  const leftCurb = new THREE.Mesh(leftCurbGeo, curbMat);
  const rightCurb = new THREE.Mesh(rightCurbGeo, curbMat);
  leftCurb.receiveShadow = true;
  rightCurb.receiveShadow = true;
  group.add(leftCurb, rightCurb);

  // 5. Metallic Guard Rails on Inner & Outer Track Edges
  const railMat = new THREE.MeshStandardMaterial({
    color: 0xb7c2d0,
    metalness: 0.72,
    roughness: 0.34,
  });
  mats.push(railMat);
  const leftRailGeo = buildGuardRailGeometry(-(KART_TRACK_HALF_WIDTH + 4.4), 0.35, 1.08);
  const rightRailGeo = buildGuardRailGeometry(KART_TRACK_HALF_WIDTH + 4.4, 0.35, 1.08);
  geos.push(leftRailGeo, rightRailGeo);
  group.add(new THREE.Mesh(leftRailGeo, railMat), new THREE.Mesh(rightRailGeo, railMat));

  // 6. Instanced Tire Walls along Corners (stacked rubber barriers)
  const tireGeo = new THREE.TorusGeometry(0.45, 0.21, 8, 14);
  tireGeo.rotateX(Math.PI / 2);
  const tireWallMat = new THREE.MeshStandardMaterial({
    color: 0x1a1d24,
    roughness: 0.88,
    metalness: 0.06,
  });
  geos.push(tireGeo);
  mats.push(tireWallMat);

  const tirePositions: { x: number; y: number; z: number }[] = [];
  const tireStride =
    qualityTier === 'low' ? 12 : qualityTier === 'ultra' ? 5 : 7;
  for (let i = 0; i < KART_TRACK_SAMPLES.length; i += tireStride) {
    const prev = KART_TRACK_SAMPLES[(i - 2 + KART_TRACK_SAMPLES.length) % KART_TRACK_SAMPLES.length];
    const s = KART_TRACK_SAMPLES[i];
    const next = KART_TRACK_SAMPLES[(i + 2) % KART_TRACK_SAMPLES.length];
    const turnDot = prev.tx * next.tx + prev.tz * next.tz;
    // Place tire walls primarily around turns and braking zones
    if (turnDot < 0.996) {
      for (const side of [-1, 1]) {
        const off = side * (KART_TRACK_HALF_WIDTH + 3.2);
        const tx = s.x + s.rx * off;
        const tz = s.z + s.rz * off;
        tirePositions.push({ x: tx, y: 0.22, z: tz });
        tirePositions.push({ x: tx, y: 0.64, z: tz });
      }
    }
  }
  if (tirePositions.length > 0) {
    const tireInst = new THREE.InstancedMesh(tireGeo, tireWallMat, tirePositions.length);
    const dummy = new THREE.Object3D();
    tirePositions.forEach((tp, idx) => {
      dummy.position.set(tp.x, tp.y, tp.z);
      dummy.rotation.set(0, idx * 0.4, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      tireInst.setMatrixAt(idx, dummy.matrix);
    });
    tireInst.instanceMatrix.needsUpdate = true;
    tireInst.computeBoundingSphere();
    group.add(tireInst);
  }

  // 7. Checkered Start / Finish Strip + Overhead Gantry with Countdown Lights
  const startPose = getInterpolatedTrackPose(0);
  const checkerTex = createCheckeredTexture(maxAniso);
  texs.push(checkerTex);
  const checkerGeo = new THREE.PlaneGeometry(KART_TRACK_HALF_WIDTH * 1.94, 3.2);
  checkerGeo.rotateX(-Math.PI / 2);
  const checkerMat = new THREE.MeshStandardMaterial({
    map: checkerTex,
    roughness: 0.65,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  geos.push(checkerGeo);
  mats.push(checkerMat);
  const checkerStrip = new THREE.Mesh(checkerGeo, checkerMat);
  checkerStrip.position.set(startPose.x, 0.055, startPose.z);
  checkerStrip.rotation.y = startPose.yaw;
  group.add(checkerStrip);

  // Start / Finish Gantry
  const gantry = new THREE.Group();
  gantry.position.set(startPose.x, 0, startPose.z);
  gantry.rotation.y = startPose.yaw;

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x202734,
    metalness: 0.72,
    roughness: 0.32,
  });
  const bannerMat = new THREE.MeshStandardMaterial({
    color: 0x0d1526,
    metalness: 0.35,
    roughness: 0.4,
    emissive: 0x142744,
    emissiveIntensity: 0.5,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xf5c542,
    metalness: 0.85,
    roughness: 0.22,
    emissive: 0xb45309,
    emissiveIntensity: 0.3,
  });
  mats.push(steelMat, bannerMat, goldTrimMat);

  const pillarGeo = new THREE.BoxGeometry(1.1, 8.6, 1.3);
  const beamGeo = new THREE.BoxGeometry(KART_TRACK_HALF_WIDTH * 2 + 5.8, 1.65, 1.6);
  const trimGeo = new THREE.BoxGeometry(KART_TRACK_HALF_WIDTH * 2 + 5.9, 0.2, 1.7);
  geos.push(pillarGeo, beamGeo, trimGeo);

  for (const sx of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, steelMat);
    pillar.position.set(sx * (KART_TRACK_HALF_WIDTH + 2.4), 4.3, 0);
    pillar.castShadow = true;
    gantry.add(pillar);
  }
  const beam = new THREE.Mesh(beamGeo, bannerMat);
  beam.position.set(0, 7.9, 0);
  beam.castShadow = true;
  gantry.add(beam);

  const topTrim = new THREE.Mesh(trimGeo, goldTrimMat);
  topTrim.position.set(0, 8.75, 0);
  gantry.add(topTrim);
  const botTrim = new THREE.Mesh(trimGeo, goldTrimMat);
  botTrim.position.set(0, 7.05, 0);
  gantry.add(botTrim);

  // 3-Pair Countdown Light Pods mounted under gantry (faces approaching/starting cars at -Z)
  const podHousingGeo = new THREE.BoxGeometry(5.6, 0.9, 0.45);
  const bulbGeo = new THREE.SphereGeometry(0.27, 12, 10);
  geos.push(podHousingGeo, bulbGeo);
  const podHousing = new THREE.Mesh(podHousingGeo, steelMat);
  podHousing.position.set(0, 6.45, -0.65);
  gantry.add(podHousing);

  const lightMats: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < 3; i++) {
    const lm = new THREE.MeshStandardMaterial({
      color: 0x262626,
      emissive: 0x000000,
      emissiveIntensity: 0.2,
      roughness: 0.2,
    });
    mats.push(lm);
    lightMats.push(lm);
    const bulb = new THREE.Mesh(bulbGeo, lm);
    bulb.position.set((i - 1) * 1.55, 6.45, -0.9);
    gantry.add(bulb);
  }
  group.add(gantry);

  // 8. Grandstands along Start/Finish Straight & Back Straight
  const standBaseMat = new THREE.MeshStandardMaterial({
    color: 0x2d3748,
    roughness: 0.78,
    metalness: 0.2,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.5,
    metalness: 0.25,
  });
  const seatRowMat = new THREE.MeshStandardMaterial({
    color: 0x1d4ed8,
    roughness: 0.65,
  });
  mats.push(standBaseMat, roofMat, seatRowMat);

  const standConfigs = [
    { t: 0.015, side: -1, length: 34 },
    { t: 0.96, side: 1, length: 30 },
    { t: 0.48, side: -1, length: 28 },
  ];
  for (const sc of standConfigs) {
    const pose = getInterpolatedTrackPose(sc.t);
    const stand = new THREE.Group();
    const dist = KART_TRACK_HALF_WIDTH + 12.5;
    stand.position.set(pose.x + pose.rx * sc.side * dist, 0, pose.z + pose.rz * sc.side * dist);
    stand.rotation.y = pose.yaw + (sc.side > 0 ? Math.PI : 0);

    // 4 stepped seating tiers
    for (let tier = 0; tier < 4; tier++) {
      const tGeo = new THREE.BoxGeometry(2.1, 1.1 + tier * 0.95, sc.length);
      geos.push(tGeo);
      const tMesh = new THREE.Mesh(tGeo, tier % 2 === 0 ? standBaseMat : seatRowMat);
      tMesh.position.set(-tier * 1.8, (1.1 + tier * 0.95) * 0.5, 0);
      tMesh.castShadow = qualityTier !== 'low';
      tMesh.receiveShadow = true;
      stand.add(tMesh);
    }

    // Cantilevered stadium canopy roof
    const canopyGeo = new THREE.BoxGeometry(8.5, 0.35, sc.length + 1.2);
    geos.push(canopyGeo);
    const canopy = new THREE.Mesh(canopyGeo, roofMat);
    canopy.position.set(-2.6, 7.6, 0);
    canopy.rotation.z = -0.1;
    canopy.castShadow = qualityTier !== 'low';
    stand.add(canopy);
    group.add(stand);
  }

  // 9. Boulevard Street Lamps along the Circuit (Instanced poles + warm sunset globes)
  const lampStride = qualityTier === 'low' ? 18 : qualityTier === 'ultra' ? 9 : 11;
  const lampCount = Math.floor(KART_TRACK_SAMPLES.length / lampStride);
  const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 7.2, 8);
  const globeGeo = new THREE.SphereGeometry(0.36, 10, 8);
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.65,
    roughness: 0.38,
  });
  const globeMat = new THREE.MeshStandardMaterial({
    color: 0xffedd5,
    emissive: trackTheme.lampGlowHex,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  geos.push(poleGeo, globeGeo);
  mats.push(lampMat, globeMat);

  const polesInst = new THREE.InstancedMesh(poleGeo, lampMat, lampCount);
  const globesInst = new THREE.InstancedMesh(globeGeo, globeMat, lampCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < lampCount; i++) {
    const s = KART_TRACK_SAMPLES[(i * lampStride) % KART_TRACK_SAMPLES.length];
    const side = i % 2 === 0 ? 1 : -1;
    const off = side * (KART_TRACK_HALF_WIDTH + 5.2);
    const lx = s.x + s.rx * off;
    const lz = s.z + s.rz * off;
    dummy.position.set(lx, 3.6, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    polesInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lx - s.rx * side * 1.1, 7.1, lz - s.rz * side * 1.1);
    dummy.updateMatrix();
    globesInst.setMatrixAt(i, dummy.matrix);
  }
  polesInst.instanceMatrix.needsUpdate = true;
  globesInst.instanceMatrix.needsUpdate = true;
  polesInst.computeBoundingSphere();
  globesInst.computeBoundingSphere();
  group.add(polesInst, globesInst);

  // 10. City Skyline Buildings surrounding the Circuit (never colliding with track!)
  const facadeTex = createBuildingFacadeTexture();
  texs.push(facadeTex);
  const bldgGeo = new THREE.BoxGeometry(1, 1, 1);
  const bldgMat = new THREE.MeshStandardMaterial({
    map: facadeTex,
    roughness: 0.58,
    metalness: 0.28,
  });
  geos.push(bldgGeo);
  mats.push(bldgMat);

  const bldgSpecs: { x: number; z: number; w: number; h: number; d: number; tint: number }[] = [];
  const tints = [0xdbe3ee, 0xcfd7e6, 0xe8d5c4, 0xbec9dc, 0xf2dbc2];
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let gx = -120; gx <= 265; gx += 34) {
    for (let gz = -240; gz <= 230; gz += 34) {
      const bx = gx + (rand() - 0.5) * 14;
      const bz = gz + (rand() - 0.5) * 14;
      const proj = projectPointOntoTrack(bx, bz);
      if (Math.sqrt(proj.distanceSq) < KART_TRACK_HALF_WIDTH + 24) continue;
      const w = 13 + rand() * 14;
      const d = 13 + rand() * 14;
      const h = 16 + rand() * 54;
      bldgSpecs.push({ x: bx, z: bz, w, h, d, tint: tints[Math.floor(rand() * tints.length)] });
    }
  }
  const maxBuildings = qualityTier === 'low' ? Math.min(48, bldgSpecs.length) : bldgSpecs.length;
  const bldgInst = new THREE.InstancedMesh(bldgGeo, bldgMat, maxBuildings);
  const tmpColor = new THREE.Color();
  for (let i = 0; i < maxBuildings; i++) {
    const b = bldgSpecs[i];
    dummy.position.set(b.x, b.h * 0.5, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(b.w, b.h, b.d);
    dummy.updateMatrix();
    bldgInst.setMatrixAt(i, dummy.matrix);
    bldgInst.setColorAt(i, tmpColor.setHex(b.tint));
  }
  bldgInst.instanceMatrix.needsUpdate = true;
  if (bldgInst.instanceColor) bldgInst.instanceColor.needsUpdate = true;
  bldgInst.castShadow = qualityTier !== 'low';
  bldgInst.receiveShadow = true;
  bldgInst.computeBoundingSphere();
  group.add(bldgInst);

  // 11. Instanced Boulevard Trees (composite trunk + golden-tinted foliage canopy)
  const treeSpots: { x: number; z: number; scale: number; tint: number }[] = [];
  const treeTints = [0x3b6e38, 0x4b7c3b, 0x62803a, 0x2f5e32];
  const treeStride = qualityTier === 'low' ? 14 : qualityTier === 'ultra' ? 6 : 8;
  for (let i = 0; i < KART_TRACK_SAMPLES.length; i += treeStride) {
    const s = KART_TRACK_SAMPLES[i];
    const side = i % 2 === 0 ? -1 : 1;
    const off = side * (KART_TRACK_HALF_WIDTH + 9.2 + rand() * 6.5);
    const tx = s.x + s.rx * off;
    const tz = s.z + s.rz * off;
    // Ensure tree doesn't sit on another section of track
    const check = projectPointOntoTrack(tx, tz);
    if (Math.sqrt(check.distanceSq) < KART_TRACK_HALF_WIDTH + 7.5) continue;
    treeSpots.push({
      x: tx,
      z: tz,
      scale: 0.85 + rand() * 0.35,
      tint: treeTints[Math.floor(rand() * treeTints.length)],
    });
  }
  if (treeSpots.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.36, 3.2, 7);
    const crownGeo = new THREE.DodecahedronGeometry(2.15, 1);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.92 });
    const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84 });
    geos.push(trunkGeo, crownGeo);
    mats.push(trunkMat, crownMat);

    const trunksInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
    const crownsInst = new THREE.InstancedMesh(crownGeo, crownMat, treeSpots.length);
    treeSpots.forEach((ts, idx) => {
      dummy.position.set(ts.x, 1.6 * ts.scale, ts.z);
      dummy.rotation.set(0, idx * 0.9, 0);
      dummy.scale.setScalar(ts.scale);
      dummy.updateMatrix();
      trunksInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(ts.x, 4.1 * ts.scale, ts.z);
      dummy.scale.set(ts.scale * 1.05, ts.scale * 1.15, ts.scale * 1.05);
      dummy.updateMatrix();
      crownsInst.setMatrixAt(idx, dummy.matrix);
      crownsInst.setColorAt(idx, tmpColor.setHex(ts.tint));
    });
    trunksInst.instanceMatrix.needsUpdate = true;
    crownsInst.instanceMatrix.needsUpdate = true;
    if (crownsInst.instanceColor) crownsInst.instanceColor.needsUpdate = true;
    crownsInst.castShadow = qualityTier !== 'low';
    trunksInst.computeBoundingSphere();
    crownsInst.computeBoundingSphere();
    group.add(trunksInst, crownsInst);
  }

  // 12. Nitro Boost Pickups along the Circuit
  const padRingGeo = new THREE.TorusGeometry(0.95, 0.14, 10, 22);
  padRingGeo.rotateX(Math.PI / 2);
  const padCoreGeo = new THREE.OctahedronGeometry(0.56, 0);
  const padRingMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 1.9,
    roughness: 0.2,
    metalness: 0.4,
  });
  const padCoreMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xf59e0b,
    emissiveIntensity: 2.3,
    roughness: 0.18,
    metalness: 0.3,
  });
  geos.push(padRingGeo, padCoreGeo);
  mats.push(padRingMat, padCoreMat);

  const nitroMeshes = KART_TRACK_NITRO_PADS.map((pad) => {
    const ng = new THREE.Group();
    ng.position.set(pad.x, 0.12, pad.z);
    const ring = new THREE.Mesh(padRingGeo, padRingMat);
    const core = new THREE.Mesh(padCoreGeo, padCoreMat);
    core.position.y = 0.85;
    ng.add(ring, core);
    group.add(ng);
    return { id: pad.id, group: ng, ring, core };
  });

  // 13. Rotating 3D Mystery Item Boxes synced with server KART_ITEM_BOX_SPOTS
  const boxGeo = new THREE.BoxGeometry(1.15, 1.15, 1.15);
  const haloGeo = new THREE.TorusGeometry(0.95, 0.08, 8, 20);
  haloGeo.rotateX(Math.PI / 2);
  const boxMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xa855f7,
    emissiveIntensity: 1.5,
    roughness: 0.2,
    metalness: 0.65,
  });
  const haloMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.8,
    roughness: 0.25,
    metalness: 0.4,
  });
  geos.push(boxGeo, haloGeo);
  mats.push(boxMat, haloMat);

  const itemBoxMeshes = KART_ITEM_BOX_SPOTS.map((spot) => {
    const bg = new THREE.Group();
    bg.position.set(spot.x, 0.14, spot.z);
    const cube = new THREE.Mesh(boxGeo, boxMat);
    cube.position.y = 1.25;
    const halo = new THREE.Mesh(haloGeo, haloMat);
    bg.add(cube, halo);
    group.add(bg);
    return { id: spot.id, group: bg, cube, halo };
  });

  const setCountdownStage = (stage: number) => {
    // 0: dark, 1..3: progressive red lights, 4: ALL GREEN GO!
    for (let i = 0; i < lightMats.length; i++) {
      const lm = lightMats[i];
      if (stage >= 4) {
        lm.color.setHex(0x22c55e);
        lm.emissive.setHex(0x22c55e);
        lm.emissiveIntensity = 3.2;
      } else if (i < stage) {
        lm.color.setHex(0xef4444);
        lm.emissive.setHex(0xef4444);
        lm.emissiveIntensity = 3.2;
      } else {
        lm.color.setHex(0x262626);
        lm.emissive.setHex(0x000000);
        lm.emissiveIntensity = 0.2;
      }
    }
  };

  return {
    group,
    nitroMeshes,
    itemBoxMeshes,
    trackTheme,
    setCountdownStage,
    updateEnvironment: (timeSec: number) => {
      for (let i = 0; i < nitroMeshes.length; i++) {
        const nm = nitroMeshes[i];
        if (!nm.group.visible) continue;
        nm.core.rotation.y = timeSec * 2.6 + i;
        nm.core.position.y = 0.85 + Math.sin(timeSec * 4 + i) * 0.18;
      }
      for (let i = 0; i < itemBoxMeshes.length; i++) {
        const bm = itemBoxMeshes[i];
        if (!bm.group.visible) continue;
        bm.cube.rotation.y = timeSec * 1.9 + i * 0.7;
        bm.cube.rotation.x = Math.sin(timeSec * 1.3 + i) * 0.35;
        bm.cube.position.y = 1.25 + Math.sin(timeSec * 3.1 + i) * 0.22;
        bm.halo.rotation.z = timeSec * 1.2 + i;
      }
    },
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of texs) t.dispose();
    },
  };
}
