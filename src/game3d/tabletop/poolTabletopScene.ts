import * as THREE from 'three';
import type { GraphicsQualityTier } from '../../lib/graphicsSettings';
import { playTabletopCollision, startRoomAmbience } from '../../lib/sound';
import { createTabletopEngine } from './tabletopCore';
import { createContactShadowDisc } from './tabletopMaterials';

export interface PoolTabletopMountOptions {
  container: HTMLElement;
  qualityTier: GraphicsQualityTier;
  onDragAimChange: (angleDeg: number, powerPct: number) => void;
  onDragShootRelease: (angleDeg: number, powerPct: number) => void;
  onContextLost: () => void;
  onQualityDowngraded?: (nextTier: GraphicsQualityTier) => void;
}

export interface PoolTabletopController {
  syncAim: (angleDeg: number, powerPct: number, isMyTurn: boolean) => void;
  triggerShotAnimation: (angleDeg: number, powerPct: number) => void;
  setQualityTier: (tier: GraphicsQualityTier) => void;
  dispose: () => void;
}

interface PoolBallBody {
  num: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  pocketed: boolean;
  mesh: THREE.Mesh;
  shadow: THREE.Mesh;
}

const FELT_HALF_W = 3.05;
const FELT_HALF_D = 1.56;
const BALL_RADIUS = 0.128;
const FELT_Y = 0.12;
const POCKET_RADIUS = 0.21;

const POCKETS: [number, number][] = [
  [-FELT_HALF_W + 0.04, -FELT_HALF_D + 0.04],
  [0, -FELT_HALF_D - 0.03],
  [FELT_HALF_W - 0.04, -FELT_HALF_D + 0.04],
  [-FELT_HALF_W + 0.04, FELT_HALF_D - 0.04],
  [0, FELT_HALF_D + 0.03],
  [FELT_HALF_W - 0.04, FELT_HALF_D - 0.04],
];

const BALL_HEX: Record<number, string> = {
  0: '#F8F5EE',
  1: '#EAB308',
  2: '#1D4ED8',
  3: '#DC2626',
  4: '#6D28D9',
  5: '#EA580C',
  6: '#15803D',
  7: '#7F1D1D',
  8: '#111827',
  9: '#EAB308',
  10: '#1D4ED8',
  11: '#DC2626',
  12: '#6D28D9',
  13: '#EA580C',
  14: '#15803D',
  15: '#7F1D1D',
};

function createPoolBallTexture(num: number): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const isStripe = num >= 9;
  const color = BALL_HEX[num] || '#F8F5EE';

  if (num === 0) {
    ctx.fillStyle = '#F7F4EC';
    ctx.fillRect(0, 0, w, h);
    // Subtle cue training dot
    ctx.fillStyle = '#B91C1C';
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, 5, 0, Math.PI * 2);
    ctx.fill();
  } else if (isStripe) {
    ctx.fillStyle = '#F7F4EC';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(0, h * 0.24, w, h * 0.52);
  } else {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
  }

  if (num > 0) {
    for (const cx of [w * 0.25, w * 0.75]) {
      ctx.beginPath();
      ctx.arc(cx, h * 0.5, 19, 0, Math.PI * 2);
      ctx.fillStyle = '#FAF6EE';
      ctx.fill();
      ctx.fillStyle = '#111827';
      ctx.font = 'bold 21px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(num), cx, h * 0.51);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Realistic 3D 8 Ball Pool tabletop scene:
 * - Dark billiard hall interior with bar counter, backlit bottles, wall cue rack,
 *   and hanging green/brass billiard shade lamp (blooms subtly on High).
 * - Green worsted cloth with fibers, clearcoat mahogany rails with brass diamond sights, leather pockets.
 * - Glossy clearcoat numbered balls with specular highlights + tapered cue stick & drag-aim ray.
 */
export function mountPoolTabletop(options: PoolTabletopMountOptions): PoolTabletopController {
  const engine = createTabletopEngine({
    container: options.container,
    sceneTag: 'tabletop_pool_8ball',
    qualityTier: options.qualityTier,
    bgColor: '#0A090B',
    fogDensity: 0.036,
    tableSurfaceY: FELT_Y + BALL_RADIUS,
    cameraPos: [0, 5.75, 4.7],
    cameraTarget: [0, 0.1, 0.16],
    fov: 39,
    spotColor: '#FFF6E0',
    spotIntensity: 92,
    spotPos: [0, 7.6, 0.4],
    warmFillColor: '#F59E0B',
    warmFillPos: [-5.6, 3.2, -3.5],
    hemiSky: '#9DC4FF',
    hemiGround: '#1E110A',
    onContextLost: options.onContextLost,
    onQualityDowngraded: options.onQualityDowngraded,
  });

  const { scene, materials, enableShadows } = engine.ctx;
  const stopAmbience = startRoomAmbience('pool_8ball');

  // --- DARK BILLIARD HALL INTERIOR ---
  const hallFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 30),
    new THREE.MeshStandardMaterial({ color: '#17110E', roughness: 0.85 })
  );
  hallFloor.rotation.x = -Math.PI / 2;
  hallFloor.position.y = -2.5;
  scene.add(hallFloor);

  const hallWall = new THREE.Mesh(
    new THREE.PlaneGeometry(28, 12),
    new THREE.MeshStandardMaterial({ color: '#141114', roughness: 0.9 })
  );
  hallWall.position.set(0, 3.0, -7.2);
  scene.add(hallWall);

  // Back-left wooden bar counter with glowing amber shelf & bottle silhouettes
  const barGroup = new THREE.Group();
  barGroup.position.set(-3.4, -0.6, -6.2);
  const barBody = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.3, 1.1), materials.woodDark);
  const barTop = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.14, 1.3), materials.woodDark);
  barTop.position.y = 1.2;
  const barBackGlow = new THREE.Mesh(
    new THREE.BoxGeometry(4.8, 0.12, 0.18),
    new THREE.MeshStandardMaterial({
      color: '#FFE4A3',
      emissive: '#F59E0B',
      emissiveIntensity: 1.5,
    })
  );
  barBackGlow.position.set(0, 1.9, -0.55);
  barGroup.add(barBody, barTop, barBackGlow);

  const bottleGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.56, 8);
  const bottleColors = ['#065F46', '#92400E', '#7C2D12', '#1E3A8A'];
  for (let i = 0; i < 8; i++) {
    const bottle = new THREE.Mesh(
      bottleGeo,
      new THREE.MeshPhysicalMaterial({
        color: bottleColors[i % bottleColors.length],
        roughness: 0.12,
        clearcoat: 0.9,
      })
    );
    bottle.position.set(-1.9 + i * 0.54, 1.56, -0.35);
    barGroup.add(bottle);
  }
  scene.add(barGroup);

  // Back-right wooden wall cue rack
  const rackGroup = new THREE.Group();
  rackGroup.position.set(3.8, 1.1, -6.95);
  const rackBoard = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.2, 0.12), materials.woodDark);
  rackGroup.add(rackBoard);
  for (let i = 0; i < 6; i++) {
    const stick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.042, 2.8, 8),
      materials.woodLight
    );
    stick.position.set(-0.95 + i * 0.38, 0, 0.12);
    rackGroup.add(stick);
  }
  scene.add(rackGroup);

  // Hanging brass & emerald billiard shade lamp above the table
  const hangingLamp = new THREE.Group();
  hangingLamp.position.set(0, 4.95, 0);
  const lampRod = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.6, 10), materials.brass);
  lampRod.rotation.z = Math.PI / 2;
  hangingLamp.add(lampRod);
  for (const lx of [-1.25, 0, 1.25]) {
    const shade = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 0.48, 18, 1, true),
      new THREE.MeshStandardMaterial({
        color: '#0D5E3B',
        roughness: 0.28,
        metalness: 0.35,
        side: THREE.DoubleSide,
      })
    );
    shade.position.set(lx, -0.18, 0);
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 12, 10),
      new THREE.MeshStandardMaterial({
        color: '#FFF9DC',
        emissive: '#FFE08A',
        emissiveIntensity: 2.1,
      })
    );
    bulb.position.set(lx, -0.28, 0);
    hangingLamp.add(shade, bulb);
  }
  scene.add(hangingLamp);

  // --- BILLIARD TABLE (WORSTED GREEN CLOTH + MAHOGANY RAILS + DIAMOND SIGHTS + LEATHER POCKETS) ---
  const cabinet = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.72, 3.9), materials.woodDark);
  cabinet.position.set(0, -0.36, 0);
  scene.add(cabinet);

  // Worsted felt slate bed
  const feltMat = materials.feltGreen.clone();
  if (feltMat.map) {
    feltMat.map = feltMat.map.clone();
    feltMat.map.repeat.set(3, 1.5);
    feltMat.map.needsUpdate = true;
  }
  const feltBed = new THREE.Mesh(new THREE.BoxGeometry(FELT_HALF_W * 2, FELT_Y, FELT_HALF_D * 2), feltMat);
  feltBed.position.set(0, FELT_Y * 0.5, 0);
  feltBed.receiveShadow = enableShadows;
  scene.add(feltBed);

  // Head string chalk line
  const baulkLine = new THREE.Mesh(
    new THREE.PlaneGeometry(0.02, FELT_HALF_D * 1.96),
    new THREE.MeshBasicMaterial({ color: '#A7F3D0', transparent: true, opacity: 0.35 })
  );
  baulkLine.rotation.x = -Math.PI / 2;
  baulkLine.position.set(-1.55, FELT_Y + 0.003, 0);
  scene.add(baulkLine);

  // Mahogany perimeter rails with inlaid brass diamond sights
  const railW = 0.36;
  const railH = 0.25;
  const rails: [number, number, number, number][] = [
    [0, -(FELT_HALF_D + railW * 0.5), FELT_HALF_W * 2 + railW * 2, railW],
    [0, FELT_HALF_D + railW * 0.5, FELT_HALF_W * 2 + railW * 2, railW],
    [-(FELT_HALF_W + railW * 0.5), 0, railW, FELT_HALF_D * 2],
    [FELT_HALF_W + railW * 0.5, 0, railW, FELT_HALF_D * 2],
  ];
  for (const [rx, rz, rw, rd] of rails) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(rw, railH, rd), materials.woodDark);
    rail.position.set(rx, railH * 0.5, rz);
    rail.castShadow = enableShadows;
    rail.receiveShadow = enableShadows;
    scene.add(rail);
  }

  // Brass diamond sights embedded along the top of the mahogany rails
  const sightGeo = new THREE.OctahedronGeometry(0.038, 0);
  for (const sz of [-(FELT_HALF_D + railW * 0.5), FELT_HALF_D + railW * 0.5]) {
    for (const sx of [-2.25, -1.5, -0.75, 0.75, 1.5, 2.25]) {
      const sight = new THREE.Mesh(sightGeo, materials.brass);
      sight.scale.set(1.2, 0.3, 0.7);
      sight.position.set(sx, railH + 0.004, sz);
      scene.add(sight);
    }
  }
  for (const sx of [-(FELT_HALF_W + railW * 0.5), FELT_HALF_W + railW * 0.5]) {
    for (const sz of [-0.78, 0, 0.78]) {
      const sight = new THREE.Mesh(sightGeo, materials.brass);
      sight.scale.set(0.7, 0.3, 1.2);
      sight.position.set(sx, railH + 0.004, sz);
      scene.add(sight);
    }
  }

  // 6 Dark leather pockets with brass corner plates
  const holeMat = new THREE.MeshBasicMaterial({ color: '#050404' });
  for (const [px, pz] of POCKETS) {
    const pocket = new THREE.Mesh(new THREE.CircleGeometry(POCKET_RADIUS, 20), holeMat);
    pocket.rotation.x = -Math.PI / 2;
    pocket.position.set(px, FELT_Y + 0.005, pz);
    scene.add(pocket);

    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(POCKET_RADIUS * 1.05, 0.04, 8, 18),
      materials.leatherDark
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.set(px, FELT_Y + 0.08, pz);
    scene.add(collar);
  }

  // --- GLOSSY CLEARCOAT BILLIARD BALLS ---
  const ballGeo = new THREE.SphereGeometry(BALL_RADIUS, 22, 16);
  const ballTextures: THREE.CanvasTexture[] = [];
  const balls: PoolBallBody[] = [];

  const createBall = (num: number, x: number, z: number): PoolBallBody => {
    const tex = createPoolBallTexture(num);
    ballTextures.push(tex);
    const mat = new THREE.MeshPhysicalMaterial({
      map: tex,
      roughness: 0.1,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      reflectivity: 1.0,
    });
    const mesh = new THREE.Mesh(ballGeo, mat);
    mesh.castShadow = enableShadows;
    mesh.position.set(x, FELT_Y + BALL_RADIUS, z);
    scene.add(mesh);

    const shadow = createContactShadowDisc(materials.contactShadowTex, BALL_RADIUS * 1.12, 0.62);
    shadow.position.set(x, FELT_Y + 0.006, z);
    scene.add(shadow);

    const body: PoolBallBody = { num, x, z, vx: 0, vz: 0, pocketed: false, mesh, shadow };
    balls.push(body);
    return body;
  };

  // Cue ball on left + classic 15-ball triangle rack on right (8-ball in middle)
  const cueBall = createBall(0, -1.55, 0);
  const rackOrder = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];
  let rIdx = 0;
  const rackStartX = 1.12;
  const spacing = BALL_RADIUS * 2.06;
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col <= row; col++) {
      const bx = rackStartX + row * spacing * 0.87;
      const bz = (col - row * 0.5) * spacing;
      createBall(rackOrder[rIdx++], bx, bz);
    }
  }

  // --- TAPERED WOODEN CUE STICK + AIM RAY ---
  const cueGroup = new THREE.Group();
  const cueButt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.044, 1.35, 12),
    materials.woodDark
  );
  cueButt.rotation.z = Math.PI / 2;
  cueButt.position.x = -2.0;

  const cueShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.026, 1.45, 12),
    materials.woodLight
  );
  cueShaft.rotation.z = Math.PI / 2;
  cueShaft.position.x = -0.62;

  const cueTip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.014, 0.05, 10),
    new THREE.MeshStandardMaterial({ color: '#38BDF8', roughness: 0.7 })
  );
  cueTip.rotation.z = Math.PI / 2;
  cueTip.position.x = 0.12;

  cueGroup.add(cueButt, cueShaft, cueTip);
  scene.add(cueGroup);

  const aimRayGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(2.2, 0, 0),
  ]);
  const aimRay = new THREE.Line(
    aimRayGeo,
    new THREE.LineDashedMaterial({
      color: '#FDE68A',
      dashSize: 0.12,
      gapSize: 0.09,
      transparent: true,
      opacity: 0.82,
    })
  );
  scene.add(aimRay);

  let currentAngleDeg = 0;
  let currentPowerPct = 76;
  let canAimNow = false;
  let isDragging = false;
  let simActive = false;
  let cueStrikeThrust = 0;

  const updateCueVisuals = () => {
    const show = canAimNow && !simActive;
    cueGroup.visible = show || cueStrikeThrust > 0;
    aimRay.visible = show;
    if (!cueGroup.visible) return;

    const rad = THREE.MathUtils.degToRad(currentAngleDeg);
    const dirX = Math.cos(rad);
    const dirZ = Math.sin(rad);
    const pullback =
      cueStrikeThrust > 0
        ? THREE.MathUtils.lerp(0.02, 0.45, 1 - cueStrikeThrust)
        : 0.24 + (currentPowerPct / 100) * 0.58;

    cueGroup.position.set(
      cueBall.x - dirX * pullback,
      FELT_Y + BALL_RADIUS + 0.04,
      cueBall.z - dirZ * pullback
    );
    cueGroup.rotation.set(0, -rad, 0.045);

    const posAttr = aimRayGeo.getAttribute('position') as THREE.BufferAttribute;
    posAttr.setXYZ(0, cueBall.x + dirX * BALL_RADIUS, FELT_Y + BALL_RADIUS, cueBall.z + dirZ * BALL_RADIUS);
    posAttr.setXYZ(1, cueBall.x + dirX * 2.55, FELT_Y + BALL_RADIUS, cueBall.z + dirZ * 2.55);
    posAttr.needsUpdate = true;
    aimRay.computeLineDistances();
  };

  // Direct pointer drag-aim on the billiard cloth
  const hitPt = new THREE.Vector3();
  const dom = engine.ctx.renderer.domElement;

  const onPointerDown = (e: PointerEvent) => {
    if (!canAimNow || simActive) return;
    if (!engine.ctx.raycastTablePlane(e.clientX, e.clientY, hitPt)) return;
    isDragging = true;
    dom.setPointerCapture?.(e.pointerId);
    const dx = hitPt.x - cueBall.x;
    const dz = hitPt.z - cueBall.z;
    if (Math.hypot(dx, dz) > 0.12) {
      currentAngleDeg = Math.round(THREE.MathUtils.radToDeg(Math.atan2(dz, dx)));
      options.onDragAimChange(currentAngleDeg, currentPowerPct);
      updateCueVisuals();
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!isDragging) return;
    if (!engine.ctx.raycastTablePlane(e.clientX, e.clientY, hitPt)) return;
    const dx = hitPt.x - cueBall.x;
    const dz = hitPt.z - cueBall.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.12) {
      currentAngleDeg = Math.round(THREE.MathUtils.radToDeg(Math.atan2(dz, dx)));
      currentPowerPct = Math.max(25, Math.min(100, Math.round((dist / 2.2) * 100)));
      options.onDragAimChange(currentAngleDeg, currentPowerPct);
      updateCueVisuals();
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!isDragging) return;
    isDragging = false;
    dom.releasePointerCapture?.(e.pointerId);
    options.onDragShootRelease(currentAngleDeg, currentPowerPct);
  };

  dom.addEventListener('pointerdown', onPointerDown);
  dom.addEventListener('pointermove', onPointerMove);
  dom.addEventListener('pointerup', onPointerUp);

  const launchShot = (angleDeg: number, powerPct: number) => {
    if (cueBall.pocketed) {
      cueBall.pocketed = false;
      cueBall.mesh.visible = true;
      cueBall.shadow.visible = true;
      cueBall.x = -1.55;
      cueBall.z = 0;
    }
    const rad = THREE.MathUtils.degToRad(angleDeg);
    const speed = 3.8 + (powerPct / 100) * 6.8;
    cueBall.vx = Math.cos(rad) * speed;
    cueBall.vz = Math.sin(rad) * speed;
    simActive = true;
    cueStrikeThrust = 1;
    playTabletopCollision('pool_cue', 0.55 + (powerPct / 100) * 0.45);
  };

  let clackCooldown = 0;

  engine.startLoop((dt) => {
    clackCooldown = Math.max(0, clackCooldown - dt);
    if (cueStrikeThrust > 0) {
      cueStrikeThrust = Math.max(0, cueStrikeThrust - dt * 5.2);
      updateCueVisuals();
    }

    if (simActive) {
      let maxSpd = 0;
      const damp = Math.pow(0.42, dt);

      for (const b of balls) {
        if (b.pocketed) continue;
        b.x += b.vx * dt;
        b.z += b.vz * dt;
        b.vx *= damp;
        b.vz *= damp;

        // Roll sphere visually along velocity vector
        b.mesh.rotation.z -= (b.vx * dt) / BALL_RADIUS;
        b.mesh.rotation.x += (b.vz * dt) / BALL_RADIUS;

        // Cushion bounces
        const maxX = FELT_HALF_W - BALL_RADIUS;
        const maxZ = FELT_HALF_D - BALL_RADIUS;
        if (b.x < -maxX) {
          b.x = -maxX;
          b.vx = Math.abs(b.vx) * 0.85;
        } else if (b.x > maxX) {
          b.x = maxX;
          b.vx = -Math.abs(b.vx) * 0.85;
        }
        if (b.z < -maxZ) {
          b.z = -maxZ;
          b.vz = Math.abs(b.vz) * 0.85;
        } else if (b.z > maxZ) {
          b.z = maxZ;
          b.vz = -Math.abs(b.vz) * 0.85;
        }

        // Check 6 leather pockets
        for (const [px, pz] of POCKETS) {
          if (Math.hypot(b.x - px, b.z - pz) < POCKET_RADIUS * 0.95) {
            b.pocketed = true;
            b.vx = 0;
            b.vz = 0;
            b.mesh.visible = false;
            b.shadow.visible = false;
            playTabletopCollision('pool_pocket', 0.85);
            break;
          }
        }
      }

      // Elastic phenolic ball collisions
      for (let i = 0; i < balls.length; i++) {
        const a = balls[i];
        if (a.pocketed) continue;
        for (let j = i + 1; j < balls.length; j++) {
          const b = balls[j];
          if (b.pocketed) continue;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const dist = Math.hypot(dx, dz);
          const minD = BALL_RADIUS * 2;
          if (dist > 0.0001 && dist < minD) {
            const nx = dx / dist;
            const nz = dz / dist;
            const push = (minD - dist) * 0.5;
            a.x -= nx * push;
            a.z -= nz * push;
            b.x += nx * push;
            b.z += nz * push;

            const rvx = b.vx - a.vx;
            const rvz = b.vz - a.vz;
            const vn = rvx * nx + rvz * nz;
            if (vn < 0) {
              const imp = -0.95 * vn;
              a.vx -= imp * nx;
              a.vz -= imp * nz;
              b.vx += imp * nx;
              b.vz += imp * nz;
              if (clackCooldown <= 0 && Math.abs(vn) > 0.4) {
                playTabletopCollision('pool_ball', Math.min(1, Math.abs(vn) / 6));
                clackCooldown = 0.045;
              }
            }
          }
        }
      }

      for (const b of balls) {
        if (b.pocketed) continue;
        const spd = Math.hypot(b.vx, b.vz);
        if (spd > maxSpd) maxSpd = spd;
        b.mesh.position.set(b.x, FELT_Y + BALL_RADIUS, b.z);
        b.shadow.position.set(b.x, FELT_Y + 0.006, b.z);
      }

      if (maxSpd < 0.07) {
        simActive = false;
        for (const b of balls) {
          b.vx = 0;
          b.vz = 0;
        }
        if (cueBall.pocketed) {
          cueBall.pocketed = false;
          cueBall.mesh.visible = true;
          cueBall.shadow.visible = true;
          cueBall.x = -1.55;
          cueBall.z = 0;
          cueBall.mesh.position.set(cueBall.x, FELT_Y + BALL_RADIUS, cueBall.z);
          cueBall.shadow.position.set(cueBall.x, FELT_Y + 0.006, cueBall.z);
        }
        updateCueVisuals();
      }
    } else {
      updateCueVisuals();
    }
  });

  return {
    syncAim(angleDeg, powerPct, isMyTurn) {
      currentAngleDeg = angleDeg;
      currentPowerPct = powerPct;
      canAimNow = isMyTurn;
      updateCueVisuals();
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
      for (const t of ballTextures) t.dispose();
      feltMat.dispose();
      engine.dispose();
    },
  };
}
