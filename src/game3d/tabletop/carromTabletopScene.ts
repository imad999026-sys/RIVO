import * as THREE from 'three';
import type { GraphicsQualityTier } from '../../lib/graphicsSettings';
import { playTabletopCollision, startRoomAmbience } from '../../lib/sound';
import { createTabletopEngine } from './tabletopCore';
import {
  createContactShadowDisc,
  createIndianRugTexture,
} from './tabletopMaterials';

export interface CarromTabletopMountOptions {
  container: HTMLElement;
  qualityTier: GraphicsQualityTier;
  onDragAimChange: (angleDeg: number, powerPct: number) => void;
  onDragStrikeRelease: (angleDeg: number, powerPct: number) => void;
  onContextLost: () => void;
  onQualityDowngraded?: (nextTier: GraphicsQualityTier) => void;
}

export interface CarromTabletopController {
  syncAim: (angleDeg: number, powerPct: number, isMyTurn: boolean) => void;
  triggerShotAnimation: (angleDeg: number, powerPct: number, pocketedHint: number) => void;
  setQualityTier: (tier: GraphicsQualityTier) => void;
  dispose: () => void;
}

interface DiscBody {
  id: string;
  kind: 'white' | 'black' | 'queen' | 'striker';
  radius: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  pocketed: boolean;
  mesh: THREE.Group;
}

const BOARD_HALF = 2.18;
const POCKET_OFFSET = 1.92;
const POCKET_RADIUS = 0.24;
const SURFACE_Y = 0.14;
const STRIKER_BASELINE_Z = 1.38;

const POCKET_COORDS: [number, number][] = [
  [-POCKET_OFFSET, -POCKET_OFFSET],
  [POCKET_OFFSET, -POCKET_OFFSET],
  [-POCKET_OFFSET, POCKET_OFFSET],
  [POCKET_OFFSET, POCKET_OFFSET],
];

function createCarromSurfaceTexture(maxTextureSize: number): THREE.CanvasTexture {
  const size = Math.min(1024, Math.max(512, maxTextureSize));
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Smooth birch plywood base with subtle wood grain
  const baseGrad = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.08, size * 0.5, size * 0.5, size * 0.72);
  baseGrad.addColorStop(0, '#F3DFB9');
  baseGrad.addColorStop(0.65, '#E9CFA0');
  baseGrad.addColorStop(1, '#DCBA85');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 120; i++) {
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(130, 88, 42, 0.06)' : 'rgba(255, 248, 232, 0.08)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    const y = (i / 120) * size;
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(size * 0.35, y + Math.sin(i * 0.5) * 5, size * 0.7, y - Math.cos(i * 0.4) * 5, size, y);
    ctx.stroke();
  }

  const cx = size / 2;
  const cy = size / 2;

  // Center decorative star rose
  ctx.strokeStyle = '#991B1B';
  ctx.lineWidth = size * 0.0045;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.145, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#1E1B18';
  ctx.lineWidth = size * 0.003;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.132, 0, Math.PI * 2);
  ctx.stroke();

  // 8-point traditional carrom star inside center circle
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4;
    const nextAng = ang + Math.PI / 8;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang) * size * 0.13, cy + Math.sin(ang) * size * 0.13);
    ctx.lineTo(cx + Math.cos(nextAng) * size * 0.045, cy + Math.sin(nextAng) * size * 0.045);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? '#991B1B' : '#1E1B18';
    ctx.fill();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.032, 0, Math.PI * 2);
  ctx.fillStyle = '#B91C1C';
  ctx.fill();

  // 4 Baselines with double lines & red end circles
  const drawBaseline = (rot: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    const yOuter = size * 0.325;
    const yInner = size * 0.282;
    const xEnd = size * 0.28;
    ctx.strokeStyle = '#1F1B16';
    ctx.lineWidth = size * 0.0045;
    ctx.beginPath();
    ctx.moveTo(-xEnd, yOuter);
    ctx.lineTo(xEnd, yOuter);
    ctx.stroke();
    ctx.lineWidth = size * 0.0025;
    ctx.beginPath();
    ctx.moveTo(-xEnd, yInner);
    ctx.lineTo(xEnd, yInner);
    ctx.stroke();

    for (const sx of [-xEnd, xEnd]) {
      ctx.beginPath();
      ctx.arc(sx, (yOuter + yInner) * 0.5, size * 0.022, 0, Math.PI * 2);
      ctx.fillStyle = '#B91C1C';
      ctx.fill();
      ctx.lineWidth = size * 0.003;
      ctx.strokeStyle = '#1F1B16';
      ctx.stroke();
    }
    ctx.restore();
  };
  drawBaseline(0);
  drawBaseline(Math.PI / 2);
  drawBaseline(Math.PI);
  drawBaseline(-Math.PI / 2);

  // 4 Diagonal foul arrows pointing to corner pockets
  for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    ctx.strokeStyle = '#1F1B16';
    ctx.lineWidth = size * 0.003;
    ctx.beginPath();
    ctx.moveTo(cx + dx * size * 0.17, cy + dy * size * 0.17);
    ctx.lineTo(cx + dx * size * 0.38, cy + dy * size * 0.38);
    ctx.stroke();

    // Small decorative arc near center end of diagonal
    ctx.beginPath();
    ctx.arc(cx + dx * size * 0.22, cy + dy * size * 0.22, size * 0.042, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(31,27,22,0.45)';
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFramedArtTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 256, 192);
  grad.addColorStop(0, '#5B1A18');
  grad.addColorStop(0.55, '#9A3412');
  grad.addColorStop(1, '#D97706');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 192);
  // Stylized golden mandala sun
  ctx.strokeStyle = '#FDE68A';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(128, 96, 52, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 20, 96 + Math.sin(a) * 20);
    ctx.lineTo(128 + Math.cos(a) * 66, 96 + Math.sin(a) * 66);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildCoinGeometry(radius: number, height: number): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(radius * 0.94, 0),
    new THREE.Vector2(radius, height * 0.22),
    new THREE.Vector2(radius, height * 0.78),
    new THREE.Vector2(radius * 0.9, height),
    new THREE.Vector2(radius * 0.62, height * 0.88),
    new THREE.Vector2(radius * 0.4, height),
    new THREE.Vector2(0, height * 0.94),
  ];
  return new THREE.LatheGeometry(pts, 22);
}

/**
 * Realistic 3D Carrom Adda tabletop scene:
 * - Warm Indian drawing room interior: patterned rug, brass diya lamp, framed art.
 * - Real plywood carrom board with dark rosewood frame, corner net pockets, printed markings.
 * - 19 beveled wooden coins + acrylic striker with interactive drag-back aim guide & 2D physics.
 */
export function mountCarromTabletop(options: CarromTabletopMountOptions): CarromTabletopController {
  const engine = createTabletopEngine({
    container: options.container,
    sceneTag: 'tabletop_carrom_adda',
    qualityTier: options.qualityTier,
    bgColor: '#170E0A',
    fogDensity: 0.032,
    tableSurfaceY: SURFACE_Y,
    cameraPos: [0, 6.0, 4.75],
    cameraTarget: [0, 0.05, 0.2],
    fov: 38,
    spotColor: '#FFEAD0',
    spotIntensity: 82,
    spotPos: [0.5, 8.0, 1.3],
    warmFillColor: '#FB923C',
    warmFillPos: [-4.6, 3.4, -2.6],
    hemiSky: '#FFE5B4',
    hemiGround: '#3A1E10',
    onContextLost: options.onContextLost,
    onQualityDowngraded: options.onQualityDowngraded,
  });

  const { scene, materials, enableShadows, maxTextureSize, maxAnisotropy } = engine.ctx;
  const stopAmbience = startRoomAmbience('carrom_adda');

  // --- WARM INDIAN DRAWING ROOM INTERIOR ---
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 26),
    new THREE.MeshStandardMaterial({ color: '#2B1B12', roughness: 0.75 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -2.4;
  scene.add(floor);

  const rugTex = createIndianRugTexture(maxTextureSize);
  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(11.5, 8.8),
    new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.92 })
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0, -2.38, -0.3);
  scene.add(rug);

  const backWall = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 12),
    new THREE.MeshStandardMaterial({ color: '#331D15', roughness: 0.88 })
  );
  backWall.position.set(0, 3.0, -7.0);
  scene.add(backWall);

  // Framed wall art
  const artTex = createFramedArtTexture();
  const artFrame = new THREE.Mesh(new THREE.BoxGeometry(3.5, 2.55, 0.12), materials.brass);
  artFrame.position.set(0, 2.9, -6.92);
  const artCanvas = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 2.25),
    new THREE.MeshStandardMaterial({ map: artTex, roughness: 0.55 })
  );
  artCanvas.position.set(0, 2.9, -6.85);
  scene.add(artFrame, artCanvas);

  // Tall brass Indian diya floor lamp on left (blooms softly on High)
  const brassLamp = new THREE.Group();
  brassLamp.position.set(-4.1, -2.4, -5.2);
  const lampPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.58, 0.25, 18), materials.brass);
  lampPedestal.position.y = 0.12;
  const lampPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.13, 4.1, 14), materials.brass);
  lampPillar.position.y = 2.2;
  const lampBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.2, 0.3, 18), materials.brass);
  lampBowl.position.y = 4.25;
  const flameGlow = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 14, 12),
    new THREE.MeshStandardMaterial({
      color: '#FFF5CC',
      emissive: '#FF9E2C',
      emissiveIntensity: 1.9,
      roughness: 0.2,
    })
  );
  flameGlow.position.y = 4.55;
  brassLamp.add(lampPedestal, lampPillar, lampBowl, flameGlow);
  scene.add(brassLamp);

  // --- TABLE & ROSEWOOD CARROM BOARD ---
  const tableBase = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.36, 5.8), materials.woodDark);
  tableBase.position.set(0, -0.18, 0);
  tableBase.receiveShadow = enableShadows;
  scene.add(tableBase);

  // Dark rosewood outer frame rails
  const railThick = 0.38;
  const railHeight = 0.26;
  const outerSpan = BOARD_HALF * 2 + railThick * 2;
  const railSpecs: [number, number, number, number][] = [
    [0, -(BOARD_HALF + railThick * 0.5), outerSpan, railThick],
    [0, BOARD_HALF + railThick * 0.5, outerSpan, railThick],
    [-(BOARD_HALF + railThick * 0.5), 0, railThick, BOARD_HALF * 2],
    [BOARD_HALF + railThick * 0.5, 0, railThick, BOARD_HALF * 2],
  ];
  for (const [rx, rz, rw, rd] of railSpecs) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(rw, railHeight, rd), materials.woodDark);
    rail.position.set(rx, railHeight * 0.5, rz);
    rail.castShadow = enableShadows;
    rail.receiveShadow = enableShadows;
    scene.add(rail);
  }

  // Plywood carrom playing surface
  const surfaceTex = createCarromSurfaceTexture(maxTextureSize);
  surfaceTex.anisotropy = Math.min(8, maxAnisotropy);
  const surface = new THREE.Mesh(
    new THREE.BoxGeometry(BOARD_HALF * 2, SURFACE_Y, BOARD_HALF * 2),
    new THREE.MeshPhysicalMaterial({
      map: surfaceTex,
      roughness: 0.26,
      metalness: 0.02,
      clearcoat: 0.42,
      clearcoatRoughness: 0.24,
    })
  );
  surface.position.set(0, SURFACE_Y * 0.5, 0);
  surface.receiveShadow = enableShadows;
  scene.add(surface);

  // 4 Corner recessed pockets with woven dark net rims
  const pocketHoleMat = new THREE.MeshBasicMaterial({ color: '#070504' });
  const netRingMat = new THREE.MeshStandardMaterial({
    color: '#3D2E20',
    roughness: 0.9,
    wireframe: true,
  });
  for (const [px, pz] of POCKET_COORDS) {
    const hole = new THREE.Mesh(new THREE.CircleGeometry(POCKET_RADIUS, 22), pocketHoleMat);
    hole.rotation.x = -Math.PI / 2;
    hole.position.set(px, SURFACE_Y + 0.004, pz);
    scene.add(hole);

    const net = new THREE.Mesh(
      new THREE.CylinderGeometry(POCKET_RADIUS * 0.96, POCKET_RADIUS * 0.68, 0.22, 14, 3, true),
      netRingMat
    );
    net.position.set(px, SURFACE_Y - 0.1, pz);
    scene.add(net);
  }

  // --- 19 CARROM COINS + STRIKER ---
  const coinGeo = buildCoinGeometry(0.145, 0.072);
  const strikerGeo = buildCoinGeometry(0.195, 0.088);

  const whiteCoinMat = new THREE.MeshPhysicalMaterial({
    color: '#F3DFB8',
    roughness: 0.24,
    clearcoat: 0.72,
    clearcoatRoughness: 0.15,
  });
  const blackCoinMat = new THREE.MeshPhysicalMaterial({
    color: '#1F1B1A',
    roughness: 0.26,
    clearcoat: 0.75,
    clearcoatRoughness: 0.15,
  });
  const queenMat = new THREE.MeshPhysicalMaterial({
    color: '#C81E3A',
    roughness: 0.2,
    clearcoat: 0.88,
    clearcoatRoughness: 0.12,
  });
  const strikerMat = new THREE.MeshPhysicalMaterial({
    color: '#FFFBEB',
    emissive: '#F59E0B',
    emissiveIntensity: 0.12,
    roughness: 0.14,
    clearcoat: 0.96,
    clearcoatRoughness: 0.08,
  });

  const bodies: DiscBody[] = [];

  const spawnDisc = (
    id: string,
    kind: DiscBody['kind'],
    x: number,
    z: number
  ): DiscBody => {
    const isStriker = kind === 'striker';
    const radius = isStriker ? 0.195 : 0.145;
    const g = new THREE.Group();
    const mat =
      kind === 'queen'
        ? queenMat
        : kind === 'white'
          ? whiteCoinMat
          : kind === 'black'
            ? blackCoinMat
            : strikerMat;
    const disc = new THREE.Mesh(isStriker ? strikerGeo : coinGeo, mat);
    disc.castShadow = enableShadows;
    g.add(disc);

    if (isStriker) {
      const brassRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.12, 0.012, 8, 22),
        materials.brass
      );
      brassRing.rotation.x = Math.PI / 2;
      brassRing.position.y = 0.088;
      g.add(brassRing);
    }

    g.add(createContactShadowDisc(materials.contactShadowTex, radius * 1.15, 0.56));
    g.position.set(x, SURFACE_Y + 0.004, z);
    scene.add(g);

    const body: DiscBody = { id, kind, radius, x, z, vx: 0, vz: 0, pocketed: false, mesh: g };
    bodies.push(body);
    return body;
  };

  // Classic hexagonal rack in center (Queen + 6 inner + 12 outer)
  spawnDisc('queen', 'queen', 0, 0);
  const r1 = 0.305;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    spawnDisc(`c_in_${i}`, i % 2 === 0 ? 'white' : 'black', Math.cos(a) * r1, Math.sin(a) * r1);
  }
  const r2 = 0.61;
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    const dist = i % 2 === 0 ? r2 : r2 * 0.89;
    spawnDisc(`c_out_${i}`, i % 2 === 0 ? 'black' : 'white', Math.cos(a) * dist, Math.sin(a) * dist);
  }
  const striker = spawnDisc('striker', 'striker', 0, STRIKER_BASELINE_Z);

  // --- INTERACTIVE DRAG-BACK AIM GUIDE ON 3D BOARD PLANE ---
  const aimGroup = new THREE.Group();
  const aimDots: THREE.Mesh[] = [];
  const aimDotGeo = new THREE.SphereGeometry(0.036, 10, 8);
  const aimDotMat = new THREE.MeshBasicMaterial({ color: '#FFE07D', transparent: true, opacity: 0.85 });
  for (let i = 0; i < 12; i++) {
    const dot = new THREE.Mesh(aimDotGeo, aimDotMat);
    aimGroup.add(dot);
    aimDots.push(dot);
  }
  const pullLineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, 0.6),
  ]);
  const pullLine = new THREE.Line(
    pullLineGeo,
    new THREE.LineBasicMaterial({ color: '#FB7185' })
  );
  aimGroup.add(pullLine);
  scene.add(aimGroup);

  let currentAngleDeg = 0;
  let currentPowerPct = 72;
  let canAimNow = false;
  let isDragging = false;
  let simActive = false;

  const updateAimGuideVisuals = () => {
    const show = canAimNow && !simActive;
    aimGroup.visible = show;
    if (!show) return;

    const rad = THREE.MathUtils.degToRad(currentAngleDeg);
    const dirX = Math.sin(rad);
    const dirZ = -Math.cos(rad);
    const reach = 0.9 + (currentPowerPct / 100) * 1.9;

    aimDots.forEach((dot, i) => {
      const t = (i + 1) / aimDots.length;
      dot.position.set(
        striker.x + dirX * reach * t,
        SURFACE_Y + 0.035,
        striker.z + dirZ * reach * t
      );
      const s = 1 - t * 0.45;
      dot.scale.setScalar(s);
    });

    const pullDist = 0.18 + (currentPowerPct / 100) * 0.62;
    const posAttr = pullLineGeo.getAttribute('position') as THREE.BufferAttribute;
    posAttr.setXYZ(0, striker.x, SURFACE_Y + 0.035, striker.z);
    posAttr.setXYZ(
      1,
      striker.x - dirX * pullDist,
      SURFACE_Y + 0.035,
      striker.z - dirZ * pullDist
    );
    posAttr.needsUpdate = true;
  };

  // Drag-back pointer handlers on 3D canvas
  const dragHit = new THREE.Vector3();
  const dom = engine.ctx.renderer.domElement;

  const onPointerDown = (e: PointerEvent) => {
    if (!canAimNow || simActive) return;
    if (!engine.ctx.raycastTablePlane(e.clientX, e.clientY, dragHit)) return;
    if (Math.hypot(dragHit.x - striker.x, dragHit.z - striker.z) < 0.95) {
      isDragging = true;
      dom.setPointerCapture?.(e.pointerId);
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!isDragging) return;
    if (!engine.ctx.raycastTablePlane(e.clientX, e.clientY, dragHit)) return;
    const pullX = striker.x - dragHit.x;
    const pullZ = striker.z - dragHit.z;
    const dist = Math.hypot(pullX, pullZ);
    if (dist > 0.08) {
      // Forward shot direction is opposite of pull-back vector
      const angRad = Math.atan2(pullX, -pullZ);
      currentAngleDeg = Math.max(-55, Math.min(55, Math.round(THREE.MathUtils.radToDeg(angRad))));
      currentPowerPct = Math.max(25, Math.min(100, Math.round((dist / 1.15) * 100)));
      options.onDragAimChange(currentAngleDeg, currentPowerPct);
      updateAimGuideVisuals();
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!isDragging) return;
    isDragging = false;
    dom.releasePointerCapture?.(e.pointerId);
    options.onDragStrikeRelease(currentAngleDeg, currentPowerPct);
  };

  dom.addEventListener('pointerdown', onPointerDown);
  dom.addEventListener('pointermove', onPointerMove);
  dom.addEventListener('pointerup', onPointerUp);

  const launchShot = (angleDeg: number, powerPct: number) => {
    // Reset striker to baseline before firing
    striker.pocketed = false;
    striker.mesh.visible = true;
    striker.x = THREE.MathUtils.clamp((angleDeg / 55) * 0.65, -1.1, 1.1);
    striker.z = STRIKER_BASELINE_Z;
    const rad = THREE.MathUtils.degToRad(angleDeg);
    const speed = 3.2 + (powerPct / 100) * 5.2;
    striker.vx = Math.sin(rad) * speed;
    striker.vz = -Math.cos(rad) * speed;
    simActive = true;
    playTabletopCollision('carrom_strike', 0.5 + (powerPct / 100) * 0.5);
  };

  let soundCooldown = 0;

  engine.startLoop((dt) => {
    soundCooldown = Math.max(0, soundCooldown - dt);
    if (simActive) {
      let maxSpeed = 0;
      const friction = Math.pow(0.28, dt);

      for (const b of bodies) {
        if (b.pocketed) continue;
        b.x += b.vx * dt;
        b.z += b.vz * dt;
        b.vx *= friction;
        b.vz *= friction;

        // Cushion rebounds
        const limit = BOARD_HALF - b.radius;
        if (b.x < -limit) {
          b.x = -limit;
          b.vx = Math.abs(b.vx) * 0.82;
        } else if (b.x > limit) {
          b.x = limit;
          b.vx = -Math.abs(b.vx) * 0.82;
        }
        if (b.z < -limit) {
          b.z = -limit;
          b.vz = Math.abs(b.vz) * 0.82;
        } else if (b.z > limit) {
          b.z = limit;
          b.vz = -Math.abs(b.vz) * 0.82;
        }

        // Check corner pockets
        for (const [px, pz] of POCKET_COORDS) {
          if (Math.hypot(b.x - px, b.z - pz) < POCKET_RADIUS * 0.92) {
            if (b.kind !== 'striker') {
              b.pocketed = true;
              b.vx = 0;
              b.vz = 0;
              b.mesh.visible = false;
              playTabletopCollision('pool_pocket', 0.8);
            } else {
              b.vx *= -0.4;
              b.vz *= -0.4;
            }
          }
        }
      }

      // Pairwise elastic disc collisions
      for (let i = 0; i < bodies.length; i++) {
        const a = bodies[i];
        if (a.pocketed) continue;
        for (let j = i + 1; j < bodies.length; j++) {
          const b = bodies[j];
          if (b.pocketed) continue;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const dist = Math.hypot(dx, dz);
          const minDist = a.radius + b.radius;
          if (dist > 0.0001 && dist < minDist) {
            const nx = dx / dist;
            const nz = dz / dist;
            const overlap = (minDist - dist) * 0.5;
            a.x -= nx * overlap;
            a.z -= nz * overlap;
            b.x += nx * overlap;
            b.z += nz * overlap;

            const rvx = b.vx - a.vx;
            const rvz = b.vz - a.vz;
            const velAlongNormal = rvx * nx + rvz * nz;
            if (velAlongNormal < 0) {
              const impulse = -0.92 * velAlongNormal;
              a.vx -= impulse * nx;
              a.vz -= impulse * nz;
              b.vx += impulse * nx;
              b.vz += impulse * nz;
              if (soundCooldown <= 0 && Math.abs(velAlongNormal) > 0.55) {
                playTabletopCollision('carrom_coin', Math.min(1, Math.abs(velAlongNormal) / 5));
                soundCooldown = 0.06;
              }
            }
          }
        }
      }

      for (const b of bodies) {
        if (b.pocketed) continue;
        const spd = Math.hypot(b.vx, b.vz);
        if (spd > maxSpeed) maxSpeed = spd;
        b.mesh.position.set(b.x, SURFACE_Y + 0.004, b.z);
      }

      if (maxSpeed < 0.08) {
        simActive = false;
        for (const b of bodies) {
          b.vx = 0;
          b.vz = 0;
        }
        // Return striker neatly to baseline
        striker.x = THREE.MathUtils.clamp((currentAngleDeg / 55) * 0.65, -1.1, 1.1);
        striker.z = STRIKER_BASELINE_Z;
        striker.mesh.position.set(striker.x, SURFACE_Y + 0.004, striker.z);
        updateAimGuideVisuals();
      }
    } else {
      striker.x = THREE.MathUtils.lerp(
        striker.x,
        THREE.MathUtils.clamp((currentAngleDeg / 55) * 0.65, -1.1, 1.1),
        Math.min(1, dt * 10)
      );
      striker.z = STRIKER_BASELINE_Z;
      striker.mesh.position.set(striker.x, SURFACE_Y + 0.004, striker.z);
      updateAimGuideVisuals();
    }
  });

  return {
    syncAim(angleDeg, powerPct, isMyTurn) {
      currentAngleDeg = angleDeg;
      currentPowerPct = powerPct;
      canAimNow = isMyTurn;
      updateAimGuideVisuals();
    },
    triggerShotAnimation(angleDeg, powerPct) {
      currentAngleDeg = angleDeg;
      currentPowerPct = powerPct;
      launchShot(angleDeg, powerPct);
    },
    setQualityTier(tier) {
      engine.setQualityTier(tier);
    },
    dispose() {
      stopAmbience();
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerUp);
      rugTex.dispose();
      artTex.dispose();
      surfaceTex.dispose();
      engine.dispose();
    },
  };
}
