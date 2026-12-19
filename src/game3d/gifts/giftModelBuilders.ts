import * as THREE from 'three';
import type { GiftMotionKey } from '../../config/giftsConfig';
import type { Gift3DModelInstance } from './giftStageEngine';
import type { GiftTextureSuite } from './giftTextures';

export const ALL_20_GIFT_MOTIONS: readonly GiftMotionKey[] = [
  // 10 Normal Premium Gifts
  'rose',
  'heart_balloons',
  'crystal_teddy',
  'music_box',
  'blue_phoenix',
  'neon_car',
  'golden_dragon',
  'crystal_castle',
  'galaxy_crown',
  'celestial_throne',
  // 10 VIP Premium Gifts
  'silver_moon_lantern',
  'sapphire_bouquet',
  'jade_swan',
  'teal_lotus_fountain',
  'amethyst_unicorn',
  'royal_carriage',
  'crimson_fire_lion',
  'ruby_jet',
  'celestial_pegasus',
  'emperor_palace',
] as const;

export type GiftModelBuilderFn = (textures: GiftTextureSuite) => Gift3DModelInstance;

// ---------------------------------------------------------------------------
// Shared Material & Geometry Helpers
// ---------------------------------------------------------------------------

function makeGoldMat(textures: GiftTextureSuite, color = 0xf5c84c, emissiveIntensity = 0.08): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    emissive: 0xb87a14,
    emissiveIntensity,
    metalness: 0.94,
    roughness: 0.22,
    roughnessMap: textures.brushedMetalRoughness,
    bumpMap: textures.brushedMetalBump,
    bumpScale: 0.015,
    clearcoat: 0.35,
    clearcoatRoughness: 0.18,
    envMapIntensity: 1.5,
  });
}

function makeSilverMat(textures: GiftTextureSuite, color = 0xdce6f5): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness: 0.96,
    roughness: 0.16,
    roughnessMap: textures.brushedMetalRoughness,
    bumpMap: textures.brushedMetalBump,
    bumpScale: 0.01,
    clearcoat: 0.4,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.65,
  });
}

function makeCrystalMat(
  textures: GiftTextureSuite,
  color: number,
  emissive: number,
  opacity = 0.84
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    emissive,
    emissiveIntensity: 0.32,
    metalness: 0.18,
    roughness: 0.08,
    bumpMap: textures.crystalFacetBump,
    bumpScale: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    iridescence: 0.85,
    iridescenceIOR: 1.35,
    transparent: true,
    opacity,
    envMapIntensity: 1.9,
  });
}

function makeVelvetMat(
  textures: GiftTextureSuite,
  color: number,
  emissive = 0x000000,
  emissiveIntensity = 0
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    emissive,
    emissiveIntensity,
    metalness: 0.06,
    roughness: 0.72,
    bumpMap: textures.velvetBump,
    bumpScale: 0.025,
    sheen: 0.9,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.35),
    side: THREE.DoubleSide,
  });
}

function createHeartShape(scale = 1): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, -0.55 * scale);
  s.bezierCurveTo(0.62 * scale, -0.1 * scale, 0.75 * scale, 0.58 * scale, 0.32 * scale, 0.65 * scale);
  s.bezierCurveTo(0.12 * scale, 0.68 * scale, 0.02 * scale, 0.5 * scale, 0, 0.38 * scale);
  s.bezierCurveTo(-0.02 * scale, 0.5 * scale, -0.12 * scale, 0.68 * scale, -0.32 * scale, 0.65 * scale);
  s.bezierCurveTo(-0.75 * scale, 0.58 * scale, -0.62 * scale, -0.1 * scale, 0, -0.55 * scale);
  return s;
}

function createPetalGeometry(width = 0.45, length = 0.72, curl = 0.22): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, length, 6, 8);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i) + length * 0.5;
    const v = Math.max(0, Math.min(1, y / length)); // 0 base -> 1 tip (clamped against fp epsilon)
    const u = Math.max(-1, Math.min(1, x / (width * 0.5))); // -1..1
    const taper = Math.sin(v * Math.PI * 0.88 + 0.15);
    const nx = x * taper;
    const cup = (1 - u * u) * -0.09 * Math.sin(v * Math.PI);
    const tipCurl = Math.pow(v, 2.2) * curl;
    pos.setXYZ(i, nx, y, cup + tipCurl);
  }
  geo.computeVertexNormals();
  return geo;
}

function createFeatherWingSide(
  count: number,
  featherLengthBase: number,
  mat: THREE.Material,
  trimMat: THREE.Material,
  side: 1 | -1
): THREE.Group {
  const wing = new THREE.Group();
  const spineGeo = new THREE.CapsuleGeometry(0.06, featherLengthBase * 1.15, 6, 10);
  const spine = new THREE.Mesh(spineGeo, trimMat);
  spine.rotation.z = side * -1.18;
  spine.position.set(side * featherLengthBase * 0.52, featherLengthBase * 0.28, 0);
  wing.add(spine);

  const featherGeo = new THREE.BoxGeometry(0.18, 1, 0.035);
  for (let i = 0; i < count; i++) {
    const t = i / Math.max(1, count - 1);
    const len = featherLengthBase * (0.48 + (1 - t * 0.52) * 0.72);
    const f = new THREE.Mesh(featherGeo, i % 3 === 0 ? trimMat : mat);
    f.scale.set(1 - t * 0.35, len, 1);
    const pivotX = side * (0.18 + t * featherLengthBase * 0.92);
    const pivotY = 0.08 + Math.sin(t * Math.PI * 0.65) * 0.42;
    f.position.set(pivotX, pivotY - len * 0.42, -t * 0.06);
    f.rotation.z = side * (0.28 + t * 0.58);
    f.rotation.y = side * 0.14;
    wing.add(f);
  }
  return wing;
}

function createCrownGemBezel(
  color: number,
  goldMat: THREE.Material,
  textures: GiftTextureSuite,
  size = 0.12
): THREE.Group {
  const g = new THREE.Group();
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(size * 0.95, size * 0.22, 8, 16), goldMat);
  const gem = new THREE.Mesh(
    new THREE.OctahedronGeometry(size, 0),
    makeCrystalMat(textures, color, color, 0.92)
  );
  gem.scale.set(0.95, 1.18, 0.72);
  g.add(bezel, gem);
  return g;
}

// ---------------------------------------------------------------------------
// 1. ROSE — Layered Blooming Velvet Rose with Curved Stem & Dewdrops
// ---------------------------------------------------------------------------
function buildRose(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  const goldMat = makeGoldMat(textures);
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x165b33, roughness: 0.48, metalness: 0.14 });
  const leafMat = makeVelvetMat(textures, 0x1f7a44, 0x052e16, 0.1);
  const innerPetalMat = makeVelvetMat(textures, 0x991b3b, 0x5c061d, 0.22);
  const midPetalMat = makeVelvetMat(textures, 0xe11d48, 0x6b0b28, 0.16);
  const outerPetalMat = makeVelvetMat(textures, 0xfb3e73, 0x4c0519, 0.1);
  const dewMat = makeCrystalMat(textures, 0xffffff, 0xffd6e7, 0.9);

  // Curved stem
  const stemCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -1.65, 0.08),
    new THREE.Vector3(0.08, -0.9, -0.04),
    new THREE.Vector3(-0.05, -0.15, 0.03),
    new THREE.Vector3(0, 0.38, 0),
  ]);
  const stem = new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 22, 0.065, 10, false), stemMat);
  group.add(stem);

  // Thorns
  const thornGeo = new THREE.ConeGeometry(0.045, 0.16, 6);
  for (let i = 0; i < 4; i++) {
    const t = 0.22 + i * 0.18;
    const p = stemCurve.getPoint(t);
    const thorn = new THREE.Mesh(thornGeo, stemMat);
    const dir = i % 2 === 0 ? 1 : -1;
    thorn.position.set(p.x + dir * 0.08, p.y, p.z);
    thorn.rotation.z = dir * -1.2;
    group.add(thorn);
  }

  // Sculpted leaves
  const leafGeo = createPetalGeometry(0.46, 0.86, 0.18);
  const leafLeft = new THREE.Mesh(leafGeo, leafMat);
  leafLeft.position.set(-0.05, -0.58, 0.04);
  leafLeft.rotation.set(0.42, 0.2, 1.1);
  const leafRight = new THREE.Mesh(leafGeo, leafMat);
  leafRight.position.set(0.06, -0.35, -0.02);
  leafRight.rotation.set(-0.25, -0.25, -1.05);
  group.add(leafLeft, leafRight);

  // Rose blossom head with animated blooming layers
  const blossom = new THREE.Group();
  blossom.position.set(0, 0.42, 0);
  group.add(blossom);

  // Calyx sepals
  const sepalGeo = createPetalGeometry(0.24, 0.62, 0.35);
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    const s = new THREE.Mesh(sepalGeo, stemMat);
    s.rotation.y = ang;
    s.rotation.x = 1.95;
    s.position.y = -0.04;
    blossom.add(s);
  }

  // Center core bud
  const bud = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.44, 12), innerPetalMat);
  bud.rotation.x = Math.PI;
  bud.position.y = 0.24;
  blossom.add(bud);

  const petalLayers: Array<{ pivot: THREE.Group; baseTilt: number; tier: number; phase: number }> = [];
  const tiers = [
    { count: 5, radius: 0.14, w: 0.36, l: 0.56, tilt: 0.32, mat: innerPetalMat },
    { count: 7, radius: 0.26, w: 0.52, l: 0.72, tilt: 0.62, mat: midPetalMat },
    { count: 9, radius: 0.38, w: 0.66, l: 0.86, tilt: 0.96, mat: outerPetalMat },
  ];

  tiers.forEach((tier, tIdx) => {
    const pGeo = createPetalGeometry(tier.w, tier.l, 0.22 + tIdx * 0.08);
    for (let i = 0; i < tier.count; i++) {
      const ang = (i / tier.count) * Math.PI * 2 + tIdx * 0.42;
      const wrapper = new THREE.Group();
      wrapper.rotation.y = ang;
      const pivot = new THREE.Group();
      pivot.position.set(0, 0.02 + tIdx * 0.015, tier.radius);
      const mesh = new THREE.Mesh(pGeo, tier.mat);
      pivot.add(mesh);

      // Crystal dewdrop on alternate outer petals
      if (tIdx >= 1 && i % 2 === 0) {
        const drop = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 10), dewMat);
        drop.position.set(0.09, tier.l * 0.72, 0.06);
        pivot.add(drop);
      }

      wrapper.add(pivot);
      blossom.add(wrapper);
      petalLayers.push({ pivot, baseTilt: tier.tilt, tier: tIdx, phase: i * 0.7 });
    }
  });

  // Floating golden aura ring around bloom
  const auraRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.018, 8, 48), goldMat);
  auraRing.rotation.x = Math.PI * 0.38;
  blossom.add(auraRing);

  return {
    group,
    accentColor: 0xff4d8d,
    secondaryColor: 0xffd166,
    envMood: 'romantic_rose',
    cameraPreset: 'dolly_showcase',
    particleTheme: 'petals',
    heroRadius: 1.75,
    heroTargetY: 0.15,
    update: (elapsed, _dt, progress) => {
      const bloomOpen = THREE.MathUtils.smoothstep(progress, 0.02, 0.65);
      group.rotation.y = elapsed * 0.72;
      group.rotation.z = Math.sin(elapsed * 1.4) * 0.08;
      blossom.position.y = 0.42 + Math.sin(elapsed * 2.1) * 0.04;
      for (const p of petalLayers) {
        const wave = Math.sin(elapsed * 2.0 + p.phase) * 0.04;
        p.pivot.rotation.x = p.baseTilt * (0.45 + 0.58 * bloomOpen) + wave + p.tier * 0.04;
      }
      auraRing.rotation.z = elapsed * 1.2;
      auraRing.rotation.y = -elapsed * 0.45;
    },
  };
}

// ---------------------------------------------------------------------------
// 2. HEART BALLOONS — Cluster of 5 Beveled Glossy Heart Balloons & Ribbons
// ---------------------------------------------------------------------------
function buildHeartBalloons(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  const goldMat = makeGoldMat(textures);

  const heartShape = createHeartShape(0.62);
  const heartGeo = new THREE.ExtrudeGeometry(heartShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelSegments: 5,
    steps: 1,
    bevelSize: 0.12,
    bevelThickness: 0.12,
  });
  heartGeo.center();

  const specs = [
    { pos: [0, 1.18, -0.08], scale: 0.96, color: 0xf472b6, rotY: 0.04 },
    { pos: [-0.74, 0.72, 0.16], scale: 0.82, color: 0xff85c2, rotY: 0.34 },
    { pos: [0.74, 0.72, -0.14], scale: 0.82, color: 0xec4899, rotY: -0.34 },
    { pos: [0, 0.42, 0.34], scale: 1.04, color: 0xff69b4, rotY: 0.02 },
    { pos: [-0.56, 0.08, -0.22], scale: 0.72, color: 0xf9a8d4, rotY: 0.2 },
    { pos: [0.56, 0.08, 0.2], scale: 0.72, color: 0xf472b6, rotY: -0.2 },
  ] as const;

  const balloons: Array<{ pivot: THREE.Group; baseY: number; phase: number }> = [];
  const knotGeo = new THREE.ConeGeometry(0.06, 0.12, 8);
  const silverMat = makeSilverMat(textures, 0xe2e8f0);
  const pinkRibbonMat = makeVelvetMat(textures, 0xf472b6, 0xbe185d, 0.18);
  const anchorPos = new THREE.Vector3(0, -1.22, 0);

  specs.forEach((s, idx) => {
    const pivot = new THREE.Group();
    pivot.position.set(s.pos[0], s.pos[1], s.pos[2]);
    pivot.rotation.y = s.rotY;

    const mat = new THREE.MeshPhysicalMaterial({
      color: s.color,
      emissive: s.color,
      emissiveIntensity: 0.16,
      metalness: 0.12,
      roughness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.85,
    });
    const mesh = new THREE.Mesh(heartGeo, mat);
    mesh.scale.setScalar(s.scale);
    pivot.add(mesh);

    const knot = new THREE.Mesh(knotGeo, pinkRibbonMat);
    knot.rotation.x = Math.PI;
    knot.position.y = -0.44 * s.scale;
    pivot.add(knot);

    group.add(pivot);
    balloons.push({ pivot, baseY: s.pos[1], phase: idx * 1.05 });

    // Silver string connecting balloon to pink-and-gold bow
    const ribbonCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s.pos[0], s.pos[1] - 0.45 * s.scale, s.pos[2]),
      new THREE.Vector3(s.pos[0] * 0.52 + 0.06, s.pos[1] * 0.22 - 0.36, s.pos[2] * 0.55),
      new THREE.Vector3(s.pos[0] * 0.16, -0.78, s.pos[2] * 0.2),
      anchorPos,
    ]);
    const ribbon = new THREE.Mesh(new THREE.TubeGeometry(ribbonCurve, 18, 0.014, 6, false), silverMat);
    group.add(ribbon);
  });

  // Pink & gold double bow at bottom matching heart_balloons.webp
  const bowLeft = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.055, 8, 20), pinkRibbonMat);
  bowLeft.position.set(-0.2, -1.22, 0.05);
  bowLeft.rotation.y = 0.25;
  const bowRight = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.055, 8, 20), goldMat);
  bowRight.position.set(0.2, -1.22, 0.05);
  bowRight.rotation.y = -0.25;
  const weight = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), makeCrystalMat(textures, 0xf9a8d4, 0xec4899, 0.94));
  weight.position.set(0, -1.48, 0);
  group.add(bowLeft, bowRight, weight);

  return {
    group,
    accentColor: 0xff5a9b,
    secondaryColor: 0xffd166,
    envMood: 'romantic_rose',
    cameraPreset: 'orbit_hero',
    particleTheme: 'hearts',
    heroRadius: 1.95,
    heroTargetY: 0.2,
    update: (elapsed) => {
      group.rotation.y = elapsed * 0.65;
      for (const b of balloons) {
        b.pivot.position.y = b.baseY + Math.sin(elapsed * 2.1 + b.phase) * 0.12;
        b.pivot.rotation.z = Math.sin(elapsed * 1.4 + b.phase) * 0.08;
      }
      weight.rotation.y = -elapsed * 1.8;
    },
  };
}

// ---------------------------------------------------------------------------
// 3. CRYSTAL TEDDY — Faceted Diamond Teddy Holding a Pulsing Ruby Heart
// ---------------------------------------------------------------------------
function buildCrystalTeddy(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  // Iridescent lavender-pink faceted crystal teddy matching crystal_teddy.webp
  const crystal = makeCrystalMat(textures, 0xe9b8ff, 0xa855f7, 0.88);
  const darkGem = makeCrystalMat(textures, 0x2e1065, 0x6b21a8, 0.96);
  const rubyHeartMat = makeCrystalMat(textures, 0xff62b0, 0xec4899, 0.95);
  const bowMat = makeVelvetMat(textures, 0xf472b6, 0x9d174d, 0.22);
  const goldMat = makeGoldMat(textures);

  // Body & limbs (faceted low-poly luxury look using IcosahedronGeometry detail 1)
  const torso = new THREE.Mesh(new THREE.IcosahedronGeometry(0.66, 1), crystal);
  torso.scale.set(1.0, 1.12, 0.88);
  torso.position.y = -0.35;
  group.add(torso);

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.54, 1), crystal);
  head.scale.set(1.08, 0.98, 0.96);
  head.position.y = 0.62;
  group.add(head);

  // Ears
  const earGeo = new THREE.IcosahedronGeometry(0.2, 1);
  const earL = new THREE.Mesh(earGeo, crystal);
  earL.position.set(-0.42, 1.04, -0.02);
  const earR = earL.clone();
  earR.position.x = 0.42;
  group.add(earL, earR);

  // Inner ear gold facets
  const innerEarGeo = new THREE.OctahedronGeometry(0.09, 0);
  const iEarL = new THREE.Mesh(innerEarGeo, goldMat);
  iEarL.position.set(-0.42, 1.04, 0.14);
  const iEarR = iEarL.clone();
  iEarR.position.x = 0.42;
  group.add(iEarL, iEarR);

  // Snout, nose & eyes matching crystal_teddy.webp lavender-white snout
  const snout = new THREE.Mesh(new THREE.IcosahedronGeometry(0.19, 1), makeCrystalMat(textures, 0xfdf2f8, 0xe879f9, 0.92));
  snout.scale.set(1.15, 0.85, 0.9);
  snout.position.set(0, 0.48, 0.44);
  const nose = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), darkGem);
  nose.position.set(0, 0.54, 0.62);
  const eyeGeo = new THREE.SphereGeometry(0.058, 12, 12);
  const eyeL = new THREE.Mesh(eyeGeo, darkGem);
  eyeL.position.set(-0.2, 0.72, 0.46);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.2;
  group.add(snout, nose, eyeL, eyeR);

  // Arms holding heart forward
  const armGeo = new THREE.CapsuleGeometry(0.19, 0.42, 6, 10);
  const armL = new THREE.Mesh(armGeo, crystal);
  armL.position.set(-0.62, -0.1, 0.24);
  armL.rotation.set(-0.8, 0, -0.55);
  const armR = new THREE.Mesh(armGeo, crystal);
  armR.position.set(0.62, -0.1, 0.24);
  armR.rotation.set(-0.8, 0, 0.55);
  group.add(armL, armR);

  // Seated legs & gilded paw pads
  const legGeo = new THREE.CapsuleGeometry(0.22, 0.36, 6, 10);
  const legL = new THREE.Mesh(legGeo, crystal);
  legL.position.set(-0.38, -0.92, 0.34);
  legL.rotation.x = Math.PI * 0.45;
  const legR = legL.clone();
  legR.position.x = 0.38;
  const padGeo = new THREE.CircleGeometry(0.14, 12);
  const padL = new THREE.Mesh(padGeo, goldMat);
  padL.position.set(-0.38, -0.92, 0.67);
  const padR = padL.clone();
  padR.position.x = 0.38;
  group.add(legL, legR, padL, padR);

  // Satin neck bow
  const bowGeo = new THREE.TorusGeometry(0.15, 0.05, 8, 18);
  const bowL = new THREE.Mesh(bowGeo, bowMat);
  bowL.position.set(-0.14, 0.14, 0.52);
  const bowR = bowL.clone();
  bowR.position.x = 0.14;
  const bowKnot = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), goldMat);
  bowKnot.position.set(0, 0.14, 0.55);
  group.add(bowL, bowR, bowKnot);

  // Floating radiant ruby heart in paws
  const heartShape = createHeartShape(0.45);
  const heartGeo = new THREE.ExtrudeGeometry(heartShape, {
    depth: 0.18,
    bevelEnabled: true,
    bevelSegments: 4,
    bevelSize: 0.08,
    bevelThickness: 0.08,
  });
  heartGeo.center();
  const rubyHeart = new THREE.Mesh(heartGeo, rubyHeartMat);
  rubyHeart.position.set(0, -0.18, 0.72);
  group.add(rubyHeart);

  return {
    group,
    accentColor: 0x7dd3fc,
    secondaryColor: 0xff3b7f,
    envMood: 'crystal_ice',
    cameraPreset: 'dolly_showcase',
    particleTheme: 'sparkles',
    heroRadius: 1.85,
    heroTargetY: 0.12,
    update: (elapsed) => {
      group.rotation.y = Math.sin(elapsed * 0.9) * 0.55 + elapsed * 0.32;
      group.position.y = Math.sin(elapsed * 2.0) * 0.08;
      const pulse = 1 + Math.sin(elapsed * 4.2) * 0.11;
      rubyHeart.scale.setScalar(pulse);
      rubyHeart.position.y = -0.16 + Math.sin(elapsed * 2.8) * 0.06;
      rubyHeart.rotation.y = Math.sin(elapsed * 1.6) * 0.25;
      head.rotation.z = Math.sin(elapsed * 1.8) * 0.06;
    },
  };
}

// ---------------------------------------------------------------------------
// 4. MUSIC BOX — Ornate Hinged Gold Lacquer Box, Gear Cylinder & Notes
// ---------------------------------------------------------------------------
function buildMusicBox(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  const goldMat = makeGoldMat(textures, 0xf8c84f, 0.14);
  const woodMat = makeVelvetMat(textures, 0x3b1548, 0x1e0826, 0.18);
  woodMat.bumpMap = textures.filigreeBump;
  woodMat.bumpScale = 0.03;
  const crystalStarMat = makeCrystalMat(textures, 0xfef08a, 0xf59e0b, 0.92);

  // Ornate stepped base
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.22, 1.38), goldMat);
  plinth.position.y = -0.78;
  const boxBody = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.68, 1.18), woodMat);
  boxBody.position.y = -0.34;
  const goldRim = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.08, 1.28), goldMat);
  goldRim.position.y = 0.02;
  group.add(plinth, boxBody, goldRim);

  // Winding key on right side
  const keyPivot = new THREE.Group();
  keyPivot.position.set(0.84, -0.34, 0);
  const keyShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.28, 10), goldMat);
  keyShaft.rotation.z = Math.PI / 2;
  const keyWingA = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.035, 8, 18), goldMat);
  keyWingA.position.set(0.18, 0.12, 0);
  const keyWingB = keyWingA.clone();
  keyWingB.position.y = -0.12;
  keyPivot.add(keyShaft, keyWingA, keyWingB);
  group.add(keyPivot);

  // Hinged lid opening upward
  const lidHinge = new THREE.Group();
  lidHinge.position.set(0, 0.06, -0.58);
  const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.16, 1.26), woodMat);
  lidMesh.position.set(0, 0.08, 0.58);
  const lidTrim = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.06, 1.3), goldMat);
  lidTrim.position.set(0, 0.16, 0.58);
  const lidMirror = new THREE.Mesh(
    new THREE.PlaneGeometry(1.32, 0.92),
    makeCrystalMat(textures, 0xfdf4ff, 0xa855f7, 0.85)
  );
  lidMirror.rotation.x = Math.PI / 2;
  lidMirror.position.set(0, -0.01, 0.58);
  lidHinge.add(lidMesh, lidTrim, lidMirror);
  group.add(lidHinge);

  // Rotating brass cylinder drum inside
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.82, 16), goldMat);
  drum.rotation.z = Math.PI / 2;
  drum.position.set(-0.18, 0.09, -0.22);
  group.add(drum);

  // Dancing golden star/ballerina finial rising from center
  const dancerPivot = new THREE.Group();
  dancerPivot.position.set(0.15, 0.18, 0.14);
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.12, 16), goldMat);
  const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.34, 14), makeVelvetMat(textures, 0xf472b6, 0xdb2777, 0.3));
  skirt.position.y = 0.25;
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.24, 6, 10), goldMat);
  body.position.y = 0.56;
  const starCrown = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), crystalStarMat);
  starCrown.position.y = 0.94;
  dancerPivot.add(pedestal, skirt, body, starCrown);
  group.add(dancerPivot);

  // Floating 3D musical notes spiraling out
  const notes: Array<{ g: THREE.Group; phase: number; speed: number }> = [];
  for (let i = 0; i < 6; i++) {
    const ng = new THREE.Group();
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 10), crystalStarMat);
    head.scale.set(1.2, 0.85, 0.7);
    const stem = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.32, 0.032), goldMat);
    stem.position.set(0.08, 0.16, 0);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.032), goldMat);
    flag.position.set(0.14, 0.28, 0);
    flag.rotation.z = -0.35;
    ng.add(head, stem, flag);
    group.add(ng);
    notes.push({ g: ng, phase: (i / 6) * Math.PI * 2, speed: 0.7 + (i % 3) * 0.22 });
  }

  return {
    group,
    accentColor: 0xffd166,
    secondaryColor: 0xc084fc,
    envMood: 'golden_royal',
    cameraPreset: 'dolly_showcase',
    particleTheme: 'golden_dust',
    heroRadius: 1.9,
    heroTargetY: 0.18,
    update: (elapsed, _dt, progress) => {
      const openFactor = THREE.MathUtils.smoothstep(progress, 0.05, 0.32);
      lidHinge.rotation.x = -openFactor * 1.18;
      group.rotation.y = elapsed * 0.52;
      keyPivot.rotation.x = elapsed * 3.8;
      drum.rotation.x = elapsed * 2.4;
      dancerPivot.rotation.y = elapsed * 3.4;
      dancerPivot.position.y = 0.06 + openFactor * 0.28 + Math.sin(elapsed * 3.0) * 0.05;
      starCrown.rotation.y = -elapsed * 2.2;

      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        const cycle = (elapsed * 0.55 * n.speed + i * 0.18) % 1;
        const ang = n.phase + elapsed * 1.4;
        const rad = 0.45 + cycle * 0.95;
        n.g.position.set(Math.cos(ang) * rad, 0.25 + cycle * 1.65, Math.sin(ang) * rad);
        n.g.rotation.y = -ang;
        const sc = Math.sin(cycle * Math.PI) * openFactor;
        n.g.scale.setScalar(Math.max(0.01, sc));
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 5. BLUE PHOENIX — Articulated Sapphire Phoenix with Flapping Wings & Tail
// ---------------------------------------------------------------------------
function buildBluePhoenix(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  const sapphireMat = makeCrystalMat(textures, 0x38bdf8, 0x0284c7, 0.9);
  const cobaltMat = makeCrystalMat(textures, 0x1d4ed8, 0x1e40af, 0.94);
  const goldMat = makeGoldMat(textures, 0xfde047, 0.22);

  // Sculpted bird torso
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.88, 8, 14), cobaltMat);
  body.rotation.x = Math.PI * 0.34;
  group.add(body);

  // Radiant chest crystal core
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), makeCrystalMat(textures, 0xe0f2fe, 0x38bdf8, 0.96));
  core.position.set(0, 0.15, 0.32);
  group.add(core);

  // Graceful neck, head, crest & beak
  const neckCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.3, 0.34),
    new THREE.Vector3(0, 0.72, 0.56),
    new THREE.Vector3(0, 1.02, 0.48),
  ]);
  const neck = new THREE.Mesh(new THREE.TubeGeometry(neckCurve, 14, 0.13, 10, false), sapphireMat);
  group.add(neck);

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.19, 1), sapphireMat);
  head.position.set(0, 1.08, 0.52);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.28, 6), goldMat);
  beak.rotation.x = Math.PI * 0.58;
  beak.position.set(0, 1.04, 0.78);
  group.add(head, beak);

  // Triple imperial head crest plumes
  for (let i = -1; i <= 1; i++) {
    const plume = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.52, 6), i === 0 ? goldMat : sapphireMat);
    plume.position.set(i * 0.08, 1.32, 0.32);
    plume.rotation.x = -0.85;
    plume.rotation.z = i * -0.25;
    group.add(plume);
  }

  // Articulated flapping feathered wings
  const wingL = createFeatherWingSide(8, 1.48, sapphireMat, goldMat, -1);
  wingL.position.set(-0.22, 0.26, 0.05);
  const wingR = createFeatherWingSide(8, 1.48, sapphireMat, goldMat, 1);
  wingR.position.set(0.22, 0.26, 0.05);
  group.add(wingL, wingR);

  // Flowing tail ribbon plumes
  const tails: THREE.Mesh[] = [];
  for (let i = -2; i <= 2; i++) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(i * 0.08, -0.34, -0.35),
      new THREE.Vector3(i * 0.26, -0.78, -0.95),
      new THREE.Vector3(i * 0.38, -0.62, -1.65),
    ]);
    const mesh = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 18, 0.055 - Math.abs(i) * 0.008, 8, false),
      i === 0 ? goldMat : sapphireMat
    );
    group.add(mesh);
    tails.push(mesh);
  }

  return {
    group,
    accentColor: 0x38bdf8,
    secondaryColor: 0xfde047,
    envMood: 'crystal_ice',
    cameraPreset: 'low_sweep',
    particleTheme: 'sparkles',
    heroRadius: 2.35,
    heroTargetY: 0.25,
    update: (elapsed) => {
      const flap = Math.sin(elapsed * 5.2);
      wingL.rotation.z = flap * 0.56 - 0.12;
      wingR.rotation.z = -flap * 0.56 + 0.12;
      wingL.rotation.y = Math.cos(elapsed * 5.2) * 0.14;
      wingR.rotation.y = -Math.cos(elapsed * 5.2) * 0.14;
      group.position.y = Math.sin(elapsed * 5.2 - 0.6) * 0.18;
      group.rotation.y = elapsed * 0.72;
      group.rotation.x = Math.sin(elapsed * 1.9) * 0.08;
      tails.forEach((t, idx) => {
        t.rotation.x = Math.sin(elapsed * 3.8 + idx * 0.5) * 0.12;
      });
      core.scale.setScalar(1 + Math.sin(elapsed * 6) * 0.12);
    },
  };
}

// ---------------------------------------------------------------------------
// 6. NEON CAR — Cyber Hypercar with Carbon Hood, Glowing Rims & Nitro Cones
// ---------------------------------------------------------------------------
function buildNeonCar(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  // Holographic cyan & magenta metallic hypercar body matching neon_car.webp
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    emissive: 0x701a75,
    emissiveIntensity: 0.22,
    metalness: 0.82,
    roughness: 0.14,
    iridescence: 1.0,
    iridescenceIOR: 1.45,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.9,
  });
  const neonCyan = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
  const neonPink = new THREE.MeshBasicMaterial({ color: 0xf43f8f });
  const glassMat = makeCrystalMat(textures, 0x0f172a, 0x06b6d4, 0.86);
  const rimMat = makeSilverMat(textures, 0xbae6fd);

  // Aerodynamic extruded hypercar side profile
  const profile = new THREE.Shape();
  profile.moveTo(-1.75, 0.08);
  profile.lineTo(-1.68, 0.42);
  profile.quadraticCurveTo(-1.25, 0.64, -0.78, 0.68);
  profile.quadraticCurveTo(-0.22, 1.02, 0.42, 0.96);
  profile.lineTo(1.12, 0.6);
  profile.quadraticCurveTo(1.55, 0.52, 1.78, 0.28);
  profile.lineTo(1.75, 0.08);
  profile.closePath();

  const chassisGeo = new THREE.ExtrudeGeometry(profile, {
    depth: 1.24,
    bevelEnabled: true,
    bevelSize: 0.08,
    bevelThickness: 0.1,
    bevelSegments: 3,
  });
  chassisGeo.center();
  const chassis = new THREE.Mesh(chassisGeo, bodyMat);
  chassis.position.y = 0.02;
  chassis.rotation.y = Math.PI / 2;
  group.add(chassis);

  // Glass cockpit canopy
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.3, 1.15), glassMat);
  canopy.position.set(0, 0.34, -0.08);
  group.add(canopy);

  // Rear GT carbon wing
  const strutL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.14), rimMat);
  strutL.position.set(-0.42, 0.32, -1.48);
  const strutR = strutL.clone();
  strutR.position.x = 0.42;
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.06, 0.32), bodyMat);
  spoiler.position.set(0, 0.5, -1.52);
  spoiler.rotation.x = 0.14;
  const spoilerTrim = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.025, 0.04), neonPink);
  spoilerTrim.position.set(0, 0.52, -1.66);
  group.add(strutL, strutR, spoiler, spoilerTrim);

  // Neon underglow side skirts & front/rear light bars
  const skirtL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.045, 2.35), neonCyan);
  skirtL.position.set(-0.74, -0.34, 0);
  const skirtR = skirtL.clone();
  skirtR.position.x = 0.74;
  const headBar = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.055, 0.06), neonCyan);
  headBar.position.set(0, -0.02, 1.82);
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.065, 0.06), neonPink);
  tailBar.position.set(0, 0.06, -1.82);
  group.add(skirtL, skirtR, headBar, tailBar);

  // 4 spinning wheels with neon ring rims
  const wheels: THREE.Group[] = [];
  const tireGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 20);
  const rimGeo = new THREE.TorusGeometry(0.22, 0.032, 8, 18);
  const wheelCoords: Array<[number, number, number]> = [
    [-0.78, -0.26, 1.1],
    [0.78, -0.26, 1.1],
    [-0.78, -0.26, -1.08],
    [0.78, -0.26, -1.08],
  ];
  for (const [wx, wy, wz] of wheelCoords) {
    const w = new THREE.Group();
    w.position.set(wx, wy, wz);
    const tire = new THREE.Mesh(tireGeo, new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.85 }));
    tire.rotation.z = Math.PI / 2;
    const rim = new THREE.Mesh(rimGeo, wx < 0 ? neonCyan : neonPink);
    rim.rotation.y = Math.PI / 2;
    rim.position.x = wx < 0 ? -0.12 : 0.12;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.4, 0.05), rimMat);
    spoke.position.x = wx < 0 ? -0.11 : 0.11;
    const spoke2 = spoke.clone();
    spoke2.rotation.x = Math.PI / 2;
    w.add(tire, rim, spoke, spoke2);
    group.add(w);
    wheels.push(w);
  }

  // Twin afterburner exhaust boost cones
  const nitroMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const nitroL = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.82, 12), nitroMat);
  nitroL.rotation.x = -Math.PI / 2;
  nitroL.position.set(-0.34, -0.18, -2.22);
  const nitroR = nitroL.clone();
  nitroR.position.x = 0.34;
  group.add(nitroL, nitroR);

  return {
    group,
    accentColor: 0x22d3ee,
    secondaryColor: 0xf43f8f,
    envMood: 'cyber_neon',
    cameraPreset: 'low_sweep',
    particleTheme: 'neon_sparks',
    heroRadius: 2.35,
    heroTargetY: 0.05,
    update: (elapsed) => {
      group.rotation.y = elapsed * 0.92;
      group.position.y = Math.sin(elapsed * 2.5) * 0.04;
      group.rotation.z = Math.sin(elapsed * 1.6) * 0.035;
      for (const w of wheels) {
        w.rotation.x = elapsed * 12;
      }
      const nPulse = 0.72 + Math.sin(elapsed * 26) * 0.28;
      nitroL.scale.set(1, nPulse, 1);
      nitroR.scale.set(1, nPulse, 1);
      nitroMat.opacity = 0.55 + 0.3 * nPulse;
    },
  };
}

// ---------------------------------------------------------------------------
// 7. GOLDEN DRAGON — Articulated Coiling Imperial Dragon & Levitating Pearl
// ---------------------------------------------------------------------------
function buildGoldenDragon(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  const goldMat = makeGoldMat(textures, 0xf6c544, 0.18);
  const darkGold = makeGoldMat(textures, 0xb87612, 0.12);
  const emberMat = new THREE.MeshBasicMaterial({ color: 0xff5a1f });
  const pearlMat = makeCrystalMat(textures, 0xfff8dc, 0xffaa00, 0.96);

  // 12 articulated undulating dragon spine segments
  const segments: THREE.Group[] = [];
  const segCount = 12;
  for (let i = 0; i < segCount; i++) {
    const t = i / (segCount - 1);
    const radius = 0.3 * (1 - t * 0.58);
    const seg = new THREE.Group();
    const torso = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 10), i % 2 === 0 ? goldMat : darkGold);
    torso.scale.set(1.0, 0.92, 1.38);
    seg.add(torso);

    // Dorsal golden fin spines
    const spine = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.32, radius * 1.25, 5), emberMat);
    spine.position.y = radius * 1.1;
    spine.rotation.x = -0.35;
    seg.add(spine);

    // Sweeping wing-fins on shoulders
    if (i === 2 || i === 3) {
      const fGeo = new THREE.ConeGeometry(0.14, 0.95, 5);
      const fL = new THREE.Mesh(fGeo, goldMat);
      fL.position.set(-0.48, 0.35, 0);
      fL.rotation.z = 1.05;
      const fR = fL.clone();
      fR.position.x = 0.48;
      fR.rotation.z = -1.05;
      seg.add(fL, fR);
    }

    group.add(seg);
    segments.push(seg);
  }

  // Regal horned dragon head attached to leading segment
  const head = new THREE.Group();
  const cranium = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.62), goldMat);
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.52), goldMat);
  snout.position.set(0, -0.05, 0.48);
  const eyeGeo = new THREE.SphereGeometry(0.065, 10, 10);
  const eyeL = new THREE.Mesh(eyeGeo, emberMat);
  eyeL.position.set(-0.22, 0.08, 0.24);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.22;

  const hornGeo = new THREE.ConeGeometry(0.065, 0.58, 6);
  const hornL = new THREE.Mesh(hornGeo, darkGold);
  hornL.position.set(-0.2, 0.36, -0.22);
  hornL.rotation.x = -0.78;
  hornL.rotation.z = 0.24;
  const hornR = hornL.clone();
  hornR.position.x = 0.2;
  hornR.rotation.z = -0.24;

  // Flowing golden whiskers
  const whiskL = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.18, -0.08, 0.68),
        new THREE.Vector3(-0.55, -0.02, 0.52),
        new THREE.Vector3(-0.82, -0.28, 0.28),
      ]),
      10,
      0.024,
      6,
      false
    ),
    goldMat
  );
  const whiskR = whiskL.clone();
  whiskR.scale.x = -1;
  head.add(cranium, snout, eyeL, eyeR, hornL, hornR, whiskL, whiskR);
  group.add(head);

  // Levitating imperial Dragon Pearl
  const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.28, 20, 20), pearlMat);
  const pearlRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.024, 8, 32), goldMat);
  pearl.add(pearlRing);
  group.add(pearl);

  return {
    group,
    accentColor: 0xffc83d,
    secondaryColor: 0xff5a1f,
    envMood: 'golden_royal',
    cameraPreset: 'spiral_reveal',
    particleTheme: 'embers',
    heroRadius: 2.35,
    heroTargetY: 0.25,
    update: (elapsed) => {
      // Sinuous 3D coil orbiting the floating Dragon Pearl
      for (let i = 0; i < segCount; i++) {
        const phase = elapsed * 2.4 - i * 0.42;
        const rad = 1.18 + Math.sin(phase * 0.5) * 0.22;
        const y = Math.sin(phase) * 0.55 + (1 - i / segCount) * 0.3;
        const nextPhase = phase + 0.08;
        segments[i].position.set(Math.cos(phase) * rad, y, Math.sin(phase) * rad);
        segments[i].lookAt(
          Math.cos(nextPhase) * rad,
          Math.sin(nextPhase) * 0.55 + (1 - i / segCount) * 0.3,
          Math.sin(nextPhase) * rad
        );
      }
      const headPhase = elapsed * 2.4 + 0.34;
      const headLook = headPhase + 0.2;
      head.position.set(
        Math.cos(headPhase) * 1.18,
        Math.sin(headPhase) * 0.55 + 0.35,
        Math.sin(headPhase) * 1.18
      );
      head.lookAt(
        Math.cos(headLook) * 1.18,
        Math.sin(headLook) * 0.55 + 0.35,
        Math.sin(headLook) * 1.18
      );

      pearl.position.set(0, 0.2 + Math.sin(elapsed * 2.8) * 0.16, 0);
      pearlRing.rotation.x = elapsed * 2.0;
      pearlRing.rotation.y = elapsed * 1.4;
      pearl.scale.setScalar(1 + Math.sin(elapsed * 4.5) * 0.08);
    },
  };
}

// ---------------------------------------------------------------------------
// 8. CRYSTAL CASTLE — Floating Crystal Island Keep & Rotating Halo Rings
// ---------------------------------------------------------------------------
function buildCrystalCastle(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  const marbleMat = new THREE.MeshStandardMaterial({
    map: textures.marbleMap,
    roughness: 0.42,
    metalness: 0.12,
  });
  const crystalBlue = makeCrystalMat(textures, 0x93c5fd, 0x2563eb, 0.9);
  const crystalPink = makeCrystalMat(textures, 0xfbcfe8, 0xc026d3, 0.88);
  const goldMat = makeGoldMat(textures);

  // Floating tapered crystal island
  const islandTop = new THREE.Mesh(new THREE.CylinderGeometry(1.48, 1.35, 0.32, 8), marbleMat);
  islandTop.position.y = -0.35;
  const islandUnder = new THREE.Mesh(new THREE.ConeGeometry(1.32, 1.18, 8), crystalBlue);
  islandUnder.rotation.x = Math.PI;
  islandUnder.position.y = -1.08;
  group.add(islandTop, islandUnder);

  // Central keep & arched glowing gate
  const keep = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.64, 1.05, 8), marbleMat);
  keep.position.y = 0.28;
  const mainSpire = new THREE.Mesh(new THREE.ConeGeometry(0.46, 1.15, 8), crystalBlue);
  mainSpire.position.y = 1.35;
  const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), goldMat);
  finial.position.y = 2.02;
  const gateGlow = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.42, 0.1),
    new THREE.MeshBasicMaterial({ color: 0xfef08a })
  );
  gateGlow.position.set(0, -0.02, 0.6);
  group.add(keep, mainSpire, finial, gateGlow);

  // 4 flanking corner crystal towers
  const towerPositions: Array<[number, number, number]> = [
    [-0.86, 0.12, 0.56],
    [0.86, 0.12, 0.56],
    [-0.78, 0.08, -0.62],
    [0.78, 0.08, -0.62],
  ];
  towerPositions.forEach(([tx, ty, tz], idx) => {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.85, 6), marbleMat);
    t.position.set(tx, ty, tz);
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 0.72, 6),
      idx % 2 === 0 ? crystalPink : crystalBlue
    );
    roof.position.set(tx, ty + 0.76, tz);
    group.add(t, roof);
  });

  // Twin cascading cyan waterfalls dropping off the floating island matching crystal_castle.webp
  const waterfallMat = makeCrystalMat(textures, 0x67e8f9, 0x0ea5e9, 0.78);
  const wfL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.45, 0.08), waterfallMat);
  wfL.position.set(-0.92, -1.02, 0.88);
  const wfR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.38, 0.08), waterfallMat);
  wfR.position.set(0.86, -0.98, 0.82);
  group.add(wfL, wfR);

  // Full 3D rainbow arc framing the castle behind the spires
  const rainbowColors = [0xff4d6d, 0xff9f1c, 0xffe66d, 0x38d9a9, 0x4dabf7, 0xc084fc];
  rainbowColors.forEach((col, rIdx) => {
    const arc = new THREE.Mesh(
      new THREE.TorusGeometry(1.78 - rIdx * 0.085, 0.036, 8, 48, Math.PI),
      new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.76,
      })
    );
    arc.position.set(0, 0.12, -0.78);
    group.add(arc);
  });

  // Counter-rotating celestial rings around castle
  const ringA = new THREE.Mesh(new THREE.TorusGeometry(1.88, 0.024, 8, 56), goldMat);
  ringA.rotation.x = Math.PI * 0.42;
  ringA.position.y = 0.2;
  const ringB = new THREE.Mesh(new THREE.TorusGeometry(1.52, 0.02, 8, 48), crystalPink);
  ringB.rotation.x = -Math.PI * 0.36;
  ringB.position.y = 0.7;
  group.add(ringA, ringB);

  return {
    group,
    accentColor: 0x93c5fd,
    secondaryColor: 0xf472b6,
    envMood: 'crystal_ice',
    cameraPreset: 'royal_ascent',
    particleTheme: 'sparkles',
    heroRadius: 2.35,
    heroTargetY: 0.35,
    update: (elapsed) => {
      group.rotation.y = elapsed * 0.42;
      group.position.y = Math.sin(elapsed * 1.4) * 0.14;
      ringA.rotation.z = elapsed * 0.65;
      ringB.rotation.z = -elapsed * 0.95;
      finial.rotation.y = -elapsed * 2.4;
    },
  };
}

// ---------------------------------------------------------------------------
// 9. GALAXY CROWN — Imperial Filigree Crown + Orbiting Ringed Planet
// ---------------------------------------------------------------------------
function buildGalaxyCrown(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  const silverMat = makeSilverMat(textures, 0xe0e7ff);
  const nebulaMat = new THREE.MeshPhysicalMaterial({
    map: textures.nebulaMap,
    emissive: 0x7c3aed,
    emissiveMap: textures.nebulaMap,
    emissiveIntensity: 0.85,
    metalness: 0.32,
    roughness: 0.16,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
  });

  // Cosmic violet-indigo open crown band matching galaxy_crown.webp
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(1.06, 0.94, 0.48, 32, 1, true),
    nebulaMat
  );
  band.position.y = -0.34;
  const lowerRim = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.052, 10, 42), silverMat);
  lowerRim.rotation.x = Math.PI / 2;
  lowerRim.position.y = -0.58;
  const upperRim = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.044, 10, 42), silverMat);
  upperRim.rotation.x = Math.PI / 2;
  upperRim.position.y = -0.1;
  group.add(band, lowerRim, upperRim);

  // 8 jewel bezels along crown band
  const gemColors = [0x38bdf8, 0xf472b6, 0xc084fc, 0xfef08a];
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    const gem = createCrownGemBezel(gemColors[i % gemColors.length], silverMat, textures, 0.1);
    gem.position.set(Math.sin(ang) * 1.04, -0.34, Math.cos(ang) * 1.04);
    gem.rotation.y = ang;
    group.add(gem);
  }

  // Open sharp star-tipped crown points matching galaxy_crown.webp silhouette
  const spikeGeo = new THREE.ConeGeometry(0.32, 0.98, 4);
  const tipGeo = new THREE.OctahedronGeometry(0.11, 0);
  const pointTips: THREE.Mesh[] = [];
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2;
    const tall = i === 0 ? 1.24 : i % 2 === 1 ? 0.98 : 0.84;
    const spike = new THREE.Mesh(spikeGeo, nebulaMat);
    spike.scale.set(0.95, tall, 0.32);
    spike.position.set(Math.sin(ang) * 1.0, 0.24 * tall, Math.cos(ang) * 1.0);
    spike.rotation.y = ang;
    spike.rotation.x = -0.22;
    const tip = new THREE.Mesh(
      tipGeo,
      makeCrystalMat(textures, 0xf5d0fe, gemColors[i % gemColors.length], 0.98)
    );
    tip.position.set(Math.sin(ang) * 1.12, 0.72 * tall, Math.cos(ang) * 1.12);
    group.add(spike, tip);
    pointTips.push(tip);
  }

  // Radiant vertical cosmic rainbow pillar glowing up through crown center
  const pillarMat = new THREE.MeshBasicMaterial({
    color: 0xc084fc,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 3.6, 20, 1, true), pillarMat);
  pillar.position.y = 0.65;
  group.add(pillar);

  // Swirling galaxy disc rings around the crown base
  const swirlOrbit = new THREE.Group();
  const swirlA = new THREE.Mesh(
    new THREE.TorusGeometry(1.62, 0.045, 8, 64),
    makeCrystalMat(textures, 0x67e8f9, 0x7c3aed, 0.82)
  );
  swirlA.rotation.x = Math.PI * 0.48;
  swirlA.position.y = -0.45;
  const swirlB = new THREE.Mesh(
    new THREE.TorusGeometry(1.38, 0.032, 8, 56),
    makeCrystalMat(textures, 0xf472b6, 0xa855f7, 0.86)
  );
  swirlB.rotation.x = Math.PI * 0.5;
  swirlB.position.y = -0.42;
  swirlOrbit.add(swirlA, swirlB);
  group.add(swirlOrbit);

  return {
    group,
    accentColor: 0xc084fc,
    secondaryColor: 0x67e8f9,
    envMood: 'cosmic_nebula',
    cameraPreset: 'dolly_showcase',
    particleTheme: 'stars',
    heroRadius: 2.15,
    heroTargetY: 0.22,
    update: (elapsed) => {
      group.rotation.y = elapsed * 0.58;
      group.position.y = Math.sin(elapsed * 1.8) * 0.1;
      swirlOrbit.rotation.y = -elapsed * 1.45;
      pillarMat.opacity = 0.2 + Math.sin(elapsed * 3.0) * 0.08;
      pointTips.forEach((tip, idx) => {
        tip.rotation.y = elapsed * 2.8 + idx;
        tip.scale.setScalar(0.92 + Math.sin(elapsed * 4.2 + idx) * 0.14);
      });
    },
  };
}

// ---------------------------------------------------------------------------
// 10. CELESTIAL THRONE — Winged Sovereign Golden Throne & Sun Halo
// ---------------------------------------------------------------------------
function buildCelestialThrone(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  const goldMat = makeGoldMat(textures, 0xf8c84f, 0.18);
  // Royal ivory/cream velvet cushions & gold coin dais matching celestial_throne.webp
  const velvetCream = makeVelvetMat(textures, 0xfbf4e4, 0x7c5b1e, 0.08);
  const dais1 = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.65, 0.18, 24), goldMat);
  dais1.position.y = -1.18;
  const dais2 = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.26, 0.18, 24), goldMat);
  dais2.position.y = -1.0;
  group.add(dais1, dais2);

  // Scattered gleaming gold coins piled around throne base
  const coinGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.035, 12);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const rad = 1.22 + (i % 3) * 0.14;
    const coin = new THREE.Mesh(coinGeo, goldMat);
    coin.position.set(Math.cos(a) * rad, -1.05 + (i % 2) * 0.04, Math.sin(a) * rad);
    coin.rotation.set((i % 3) * 0.18, a, 0.12);
    group.add(coin);
  }

  // Throne seat & legs
  const seatBase = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.36, 0.92), goldMat);
  seatBase.position.set(0, -0.62, 0.06);
  const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.2, 0.78), velvetCream);
  cushion.position.set(0, -0.36, 0.08);
  group.add(seatBase, cushion);

  // Armrests with golden lion spheres
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 0.88), goldMat);
  armL.position.set(-0.56, -0.26, 0.06);
  const armR = armL.clone();
  armR.position.x = 0.56;
  const orbL = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 14), goldMat);
  orbL.position.set(-0.56, -0.02, 0.46);
  const orbR = orbL.clone();
  orbR.position.x = 0.56;
  group.add(armL, armR, orbL, orbR);

  // Tall ivory-cream velvet backrest with gilded frame
  const backFrame = new THREE.Mesh(new THREE.BoxGeometry(1.22, 1.85, 0.22), goldMat);
  backFrame.position.set(0, 0.42, -0.34);
  const backVelvet = new THREE.Mesh(new THREE.BoxGeometry(0.94, 1.56, 0.18), velvetCream);
  backVelvet.position.set(0, 0.44, -0.26);
  const crownTop = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.55, 6), goldMat);
  crownTop.position.set(0, 1.58, -0.32);
  group.add(backFrame, backVelvet, crownTop);

  // Articulated golden sun-angel wings flanking backrest
  const wingL = createFeatherWingSide(7, 1.38, goldMat, makeCrystalMat(textures, 0xfef08a, 0xf59e0b, 0.9), -1);
  wingL.position.set(-0.6, 0.55, -0.44);
  const wingR = createFeatherWingSide(7, 1.38, goldMat, makeCrystalMat(textures, 0xfef08a, 0xf59e0b, 0.9), 1);
  wingR.position.set(0.6, 0.55, -0.44);
  group.add(wingL, wingR);

  // Radiant rotating sun halo wheel behind headrest
  const sunHalo = new THREE.Group();
  sunHalo.position.set(0, 0.96, -0.58);
  const haloRim = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.04, 10, 42), goldMat);
  sunHalo.add(haloRim);
  const rayGeo = new THREE.ConeGeometry(0.06, 0.48, 4);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const ray = new THREE.Mesh(rayGeo, goldMat);
    ray.position.set(Math.cos(a) * 1.12, Math.sin(a) * 1.12, 0);
    ray.rotation.z = a - Math.PI / 2;
    sunHalo.add(ray);
  }
  group.add(sunHalo);

  return {
    group,
    accentColor: 0xffd166,
    secondaryColor: 0xf43f5e,
    envMood: 'golden_royal',
    cameraPreset: 'royal_ascent',
    particleTheme: 'golden_dust',
    heroRadius: 2.3,
    heroTargetY: 0.25,
    update: (elapsed) => {
      group.rotation.y = Math.sin(elapsed * 0.65) * 0.52 + elapsed * 0.25;
      sunHalo.rotation.z = elapsed * 0.9;
      const breath = Math.sin(elapsed * 2.2) * 0.09;
      wingL.rotation.y = 0.16 + breath;
      wingR.rotation.y = -0.16 - breath;
    },
  };
}

// ---------------------------------------------------------------------------
// 11. SILVER MOON LANTERN — Crescent Moon Cradle & Swaying Star Lantern
// ---------------------------------------------------------------------------
function buildSilverMoonLantern(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  const silverMat = makeSilverMat(textures, 0xdde6f7);
  const blueGlassMat = makeCrystalMat(textures, 0x60a5fa, 0x1d4ed8, 0.78);
  const coreGlowMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });

  // Faithful ornate square silver Gothic lantern matching silver_moon_lantern.webp
  const topRing = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.045, 10, 24), silverMat);
  topRing.position.y = 1.48;
  const domeRoof = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.88, 0.48, 4), silverMat);
  domeRoof.rotation.y = Math.PI / 4;
  domeRoof.position.y = 1.08;
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.14, 1.38), silverMat);
  roofCap.position.y = 0.82;
  group.add(topRing, domeRoof, roofCap);

  // Glowing starry-blue glass lantern chamber
  const chamber = new THREE.Mesh(new THREE.BoxGeometry(1.06, 1.42, 1.06), blueGlassMat);
  chamber.position.y = 0.05;
  group.add(chamber);

  // 4 silver Gothic corner pillars
  const pillarGeo = new THREE.BoxGeometry(0.14, 1.52, 0.14);
  [
    [-0.56, -0.56],
    [0.56, -0.56],
    [-0.56, 0.56],
    [0.56, 0.56],
  ].forEach(([px, pz]) => {
    const pillar = new THREE.Mesh(pillarGeo, silverMat);
    pillar.position.set(px, 0.05, pz);
    group.add(pillar);
  });

  // Base plate & hanging bottom finial
  const basePlate = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.16, 1.34), silverMat);
  basePlate.position.y = -0.72;
  const lowerTaper = new THREE.Mesh(new THREE.ConeGeometry(0.66, 0.46, 4), silverMat);
  lowerTaper.rotation.x = Math.PI;
  lowerTaper.rotation.y = Math.PI / 4;
  lowerTaper.position.y = -1.03;
  const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), silverMat);
  finial.position.y = -1.32;
  group.add(basePlate, lowerTaper, finial);

  // Prominent silver crescent moon emblem on front & back panels matching artwork
  const moonShape = new THREE.Shape();
  moonShape.absarc(0, 0, 0.42, Math.PI * 0.2, Math.PI * 1.58, false);
  moonShape.absarc(0.14, 0.06, 0.33, Math.PI * 1.5, Math.PI * 0.24, true);
  const crescentGeo = new THREE.ExtrudeGeometry(moonShape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelSegments: 3,
    bevelSize: 0.02,
    bevelThickness: 0.02,
  });
  crescentGeo.center();
  const frontMoon = new THREE.Mesh(crescentGeo, silverMat);
  frontMoon.position.set(0, 0.06, 0.56);
  const backMoon = frontMoon.clone();
  backMoon.position.z = -0.56;
  backMoon.rotation.y = Math.PI;
  group.add(frontMoon, backMoon);

  // Inner floating starlight core glowing through blue glass
  const starCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), coreGlowMat);
  starCore.position.y = 0.06;
  group.add(starCore);

  return {
    group,
    accentColor: 0x60a5fa,
    secondaryColor: 0xe0f2fe,
    envMood: 'moonlight_silver',
    cameraPreset: 'dolly_showcase',
    particleTheme: 'stars',
    heroRadius: 1.95,
    heroTargetY: 0.08,
    update: (elapsed) => {
      group.rotation.y = elapsed * 0.56;
      group.position.y = Math.sin(elapsed * 1.65) * 0.1;
      group.rotation.z = Math.sin(elapsed * 1.3) * 0.06;
      starCore.rotation.y = elapsed * 2.8;
      starCore.scale.setScalar(0.88 + Math.sin(elapsed * 4.8) * 0.16);
    },
  };
}

// ---------------------------------------------------------------------------
// 12. SAPPHIRE BOUQUET — Wrapped Satin Cone & 7 Sapphire Star Blossoms
// ---------------------------------------------------------------------------
function buildSapphireBouquet(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  const wrapMat = makeVelvetMat(textures, 0x1e3a8a, 0x172554, 0.2);
  const silverMat = makeSilverMat(textures);
  const sapphireMat = makeCrystalMat(textures, 0x3b82f6, 0x1d4ed8, 0.94);
  const diamondMat = makeCrystalMat(textures, 0xe0f2fe, 0x7dd3fc, 0.96);

  // Wrapped satin cone & collar ruffle
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.68, 1.52, 20, 1, true), wrapMat);
  cone.rotation.x = Math.PI;
  cone.position.y = -0.68;
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.08, 10, 28), silverMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.06;
  group.add(cone, collar);

  // Double-loop silver bow tied around handle
  const bowL = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.05, 8, 18), silverMat);
  bowL.position.set(-0.22, -0.58, 0.34);
  const bowR = bowL.clone();
  bowR.position.x = 0.22;
  group.add(bowL, bowR);

  // 7 sculpted sapphire star blossoms
  const blooms: Array<{ g: THREE.Group; phase: number }> = [];
  const offsets: Array<[number, number, number]> = [
    [0, 0.62, 0],
    [0.44, 0.44, 0.26],
    [-0.44, 0.46, 0.22],
    [0.38, 0.38, -0.34],
    [-0.36, 0.4, -0.36],
    [0, 0.32, 0.52],
    [0, 0.34, -0.52],
  ];
  const pGeo = createPetalGeometry(0.24, 0.38, 0.16);
  offsets.forEach(([ox, oy, oz], idx) => {
    const bg = new THREE.Group();
    bg.position.set(ox, oy, oz);
    bg.lookAt(ox * 2, oy + 1.2, oz * 2);
    for (let p = 0; p < 5; p++) {
      const petal = new THREE.Mesh(pGeo, sapphireMat);
      petal.rotation.y = (p / 5) * Math.PI * 2;
      petal.rotation.x = 0.92;
      bg.add(petal);
    }
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.095, 0), diamondMat);
    core.position.y = 0.12;
    bg.add(core);
    group.add(bg);
    blooms.push({ g: bg, phase: idx * 0.85 });
  });

  return {
    group,
    accentColor: 0x3b82f6,
    secondaryColor: 0xe0f2fe,
    envMood: 'crystal_ice',
    cameraPreset: 'orbit_hero',
    particleTheme: 'sparkles',
    heroRadius: 1.85,
    heroTargetY: 0.08,
    update: (elapsed) => {
      group.rotation.y = elapsed * 0.68;
      group.position.y = Math.sin(elapsed * 1.9) * 0.08;
      for (const b of blooms) {
        b.g.scale.setScalar(0.95 + Math.sin(elapsed * 3.2 + b.phase) * 0.08);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 13. JADE SWAN — Carved Translucent Jade Swan & Expanding Ripple Rings
// ---------------------------------------------------------------------------
function buildJadeSwan(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  const jadeMat = makeCrystalMat(textures, 0x34d399, 0x059669, 0.88);
  const goldMat = makeGoldMat(textures);

  // Carved oval body
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.62, 20, 16), jadeMat);
  body.scale.set(0.88, 0.66, 1.38);
  body.position.y = -0.15;
  group.add(body);

  // S-curved graceful neck & head
  const neckCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.05, 0.56),
    new THREE.Vector3(0, 0.55, 0.84),
    new THREE.Vector3(0, 1.05, 0.52),
    new THREE.Vector3(0, 1.18, 0.72),
  ]);
  const neck = new THREE.Mesh(new THREE.TubeGeometry(neckCurve, 22, 0.14, 10, false), jadeMat);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 14), jadeMat);
  head.position.set(0, 1.18, 0.72);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.28, 6), goldMat);
  beak.rotation.x = Math.PI * 0.58;
  beak.position.set(0, 1.12, 0.96);
  const crown = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.2, 5), goldMat);
  crown.position.set(0, 1.38, 0.7);
  group.add(neck, head, beak, crown);

  // Layered carved wing feathers
  const wingL = createFeatherWingSide(5, 0.92, jadeMat, goldMat, -1);
  wingL.position.set(-0.34, 0.08, -0.05);
  wingL.rotation.set(-0.35, -0.55, 0.18);
  const wingR = createFeatherWingSide(5, 0.92, jadeMat, goldMat, 1);
  wingR.position.set(0.34, 0.08, -0.05);
  wingR.rotation.set(-0.35, 0.55, -0.18);
  group.add(wingL, wingR);

  // Concentric glowing water ripple rings beneath swan
  const ripples: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const r = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.024, 8, 48),
      new THREE.MeshBasicMaterial({
        color: 0x5eead4,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    r.rotation.x = Math.PI / 2;
    r.position.y = -0.56;
    group.add(r);
    ripples.push(r);
  }

  return {
    group,
    accentColor: 0x2dd4bf,
    secondaryColor: 0xffd166,
    envMood: 'jade_serenity',
    cameraPreset: 'dolly_showcase',
    particleTheme: 'water_mist',
    heroRadius: 1.95,
    heroTargetY: 0.22,
    update: (elapsed) => {
      group.rotation.y = elapsed * 0.52;
      group.position.y = Math.sin(elapsed * 1.9) * 0.06;
      wingL.rotation.z = 0.18 + Math.sin(elapsed * 2.3) * 0.14;
      wingR.rotation.z = -0.18 - Math.sin(elapsed * 2.3) * 0.14;
      ripples.forEach((r, idx) => {
        const cycle = (elapsed * 0.45 + idx / 3) % 1;
        r.scale.setScalar(0.65 + cycle * 1.15);
        (r.material as THREE.MeshBasicMaterial).opacity = (1 - cycle) * 0.72;
      });
    },
  };
}

// ---------------------------------------------------------------------------
// 14. TEAL LOTUS FOUNTAIN — Marble Basin, Blooming Lotus & Arcing Water Jets
// ---------------------------------------------------------------------------
function buildTealLotusFountain(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  const marbleMat = new THREE.MeshStandardMaterial({ map: textures.marbleMap, roughness: 0.34, metalness: 0.12 });
  const tealMat = makeCrystalMat(textures, 0x14b8a6, 0x0d9488, 0.9);
  const waterMat = makeCrystalMat(textures, 0x99f6e4, 0x2dd4bf, 0.74);
  const goldMat = makeGoldMat(textures);

  // Tiered marble basin & pedestal
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.24, 0.32, 24), marbleMat);
  base.position.y = -0.78;
  const basinPool = new THREE.Mesh(new THREE.CylinderGeometry(1.26, 1.26, 0.12, 24), waterMat);
  basinPool.position.y = -0.6;
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 0.95, 16), marbleMat);
  column.position.y = -0.16;
  group.add(base, basinPool, column);

  // Crown blooming lotus petals
  const lotusPetals: Array<{ p: THREE.Group; baseTilt: number }> = [];
  const pGeo = createPetalGeometry(0.42, 0.7, 0.24);
  for (let i = 0; i < 8; i++) {
    const wrap = new THREE.Group();
    wrap.rotation.y = (i / 8) * Math.PI * 2;
    const pivot = new THREE.Group();
    pivot.position.set(0, 0.28, 0.18);
    pivot.add(new THREE.Mesh(pGeo, i % 2 === 0 ? tealMat : waterMat));
    wrap.add(pivot);
    group.add(wrap);
    lotusPetals.push({ p: pivot, baseTilt: 0.92 });
  }
  const lotusGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), goldMat);
  lotusGem.position.y = 0.52;
  group.add(lotusGem);

  // 6 arcing crystal water jets radiating outward
  const jets: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 0.18, 0.45, Math.sin(a) * 0.18),
      new THREE.Vector3(Math.cos(a) * 0.68, 1.18, Math.sin(a) * 0.68),
      new THREE.Vector3(Math.cos(a) * 1.1, -0.58, Math.sin(a) * 1.1),
    ]);
    const jet = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.036, 8, false), waterMat);
    group.add(jet);
    jets.push(jet);
  }

  // 4 orbiting miniature floating candle lanterns on basin rim
  const lanternOrbit = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
    l.position.set(Math.cos(a) * 0.96, -0.45, Math.sin(a) * 0.96);
    lanternOrbit.add(l);
  }
  group.add(lanternOrbit);

  return {
    group,
    accentColor: 0x2dd4bf,
    secondaryColor: 0xfef08a,
    envMood: 'jade_serenity',
    cameraPreset: 'royal_ascent',
    particleTheme: 'water_mist',
    heroRadius: 2.05,
    heroTargetY: 0.12,
    update: (elapsed) => {
      group.rotation.y = elapsed * 0.42;
      lotusGem.rotation.y = -elapsed * 2.2;
      lotusGem.position.y = 0.56 + Math.sin(elapsed * 2.8) * 0.08;
      lanternOrbit.rotation.y = -elapsed * 1.05;
      lotusPetals.forEach((lp, idx) => {
        lp.p.rotation.x = lp.baseTilt + Math.sin(elapsed * 2.1 + idx) * 0.09;
      });
      jets.forEach((j, idx) => {
        const s = 0.94 + Math.sin(elapsed * 6.5 + idx) * 0.07;
        j.scale.set(1, s, 1);
      });
    },
  };
}

// ---------------------------------------------------------------------------
// 15. AMETHYST UNICORN — Rearing Crystal Unicorn with Golden Spiral Horn
// ---------------------------------------------------------------------------
function buildAmethystUnicorn(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  const amethystMat = makeCrystalMat(textures, 0xa855f7, 0x6b21a8, 0.94);
  // Blazing golden flame mane, tail & hooves matching amethyst_unicorn.webp
  const flameGoldMat = makeCrystalMat(textures, 0xffd166, 0xf59e0b, 0.94);
  const goldMat = makeGoldMat(textures);

  // Sculpted rearing equine body
  const body = new THREE.Group();
  body.rotation.x = -0.35;
  const barrel = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 0.92, 8, 14), amethystMat);
  barrel.rotation.x = Math.PI / 2;
  body.add(barrel);

  // Graceful upright neck & sculpted head
  const neck = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.62, 6, 12), amethystMat);
  neck.position.set(0, 0.56, 0.58);
  neck.rotation.x = -0.25;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.58), amethystMat);
  head.position.set(0, 0.98, 0.82);
  head.rotation.x = 0.36;

  // Spiraled golden horn
  const horn = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.72, 8), goldMat);
  horn.position.set(0, 1.38, 0.88);
  horn.rotation.x = 0.62;
  body.add(neck, head, horn);

  // Articulated legs with golden hooves
  const legGeo = new THREE.CapsuleGeometry(0.095, 0.62, 6, 10);
  const hoofGeo = new THREE.CylinderGeometry(0.095, 0.11, 0.14, 10);
  const fL = new THREE.Mesh(legGeo, amethystMat);
  fL.position.set(-0.22, -0.18, 0.68);
  fL.rotation.x = -0.78;
  const fHoof = new THREE.Mesh(hoofGeo, goldMat);
  fHoof.position.set(0, -0.36, 0);
  fL.add(fHoof);
  const fR = fL.clone();
  fR.position.x = 0.22;
  fR.rotation.x = -0.42;
  const bL = new THREE.Mesh(legGeo, amethystMat);
  bL.position.set(-0.24, -0.58, -0.48);
  bL.rotation.x = 0.42;
  const bHoof = new THREE.Mesh(hoofGeo, goldMat);
  bHoof.position.set(0, -0.36, 0);
  bL.add(bHoof);
  const bR = bL.clone();
  bR.position.x = 0.24;
  body.add(fL, fR, bL, bR);

  // Flowing golden flame mane & tail ribbons matching amethyst_unicorn.webp
  const mane = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 1.02, 0.56),
        new THREE.Vector3(0.08, 0.68, 0.25),
        new THREE.Vector3(-0.08, 0.32, 0.14),
      ]),
      14,
      0.12,
      8,
      false
    ),
    flameGoldMat
  );
  const tail = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.08, -0.68),
        new THREE.Vector3(0.16, -0.22, -1.16),
        new THREE.Vector3(-0.06, -0.65, -1.32),
      ]),
      16,
      0.12,
      8,
      false
    ),
    flameGoldMat
  );
  body.add(mane, tail);
  group.add(body);

  // Orbiting prism star halo
  const starHalo = new THREE.Mesh(new THREE.TorusGeometry(1.52, 0.025, 8, 48), goldMat);
  starHalo.rotation.x = Math.PI * 0.44;
  group.add(starHalo);

  return {
    group,
    accentColor: 0xc084fc,
    secondaryColor: 0xffd166,
    envMood: 'cosmic_nebula',
    cameraPreset: 'low_sweep',
    particleTheme: 'stars',
    heroRadius: 2.15,
    heroTargetY: 0.22,
    update: (elapsed) => {
      group.rotation.y = elapsed * 0.62;
      body.rotation.x = -0.34 + Math.sin(elapsed * 2.4) * 0.12;
      body.position.y = Math.sin(elapsed * 2.4) * 0.1;
      tail.rotation.z = Math.sin(elapsed * 3.8) * 0.14;
      starHalo.rotation.z = elapsed * 1.1;
    },
  };
}

// ---------------------------------------------------------------------------
// 16. ROYAL CARRIAGE — Ornate Baroque Coach & 4 Spinning Spoked Wheels
// ---------------------------------------------------------------------------
function buildRoyalCarriage(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  const goldMat = makeGoldMat(textures, 0xf6c544, 0.16);
  // Royal-purple velvet canopy dome matching royal_carriage.webp
  const velvetPurple = makeVelvetMat(textures, 0x7e22ce, 0x581c87, 0.22);
  const glowWindow = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });

  // Ornate baroque carriage dome cabin
  const cabin = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.SphereGeometry(0.86, 22, 18), velvetPurple);
  hull.scale.set(1.06, 0.9, 1.18);
  hull.position.y = 0.28;
  cabin.add(hull);

  // Golden filigree meridian ribs wrapping the coach
  for (let i = 0; i < 6; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.032, 8, 32), goldMat);
    rib.scale.set(1.06, 0.9, 1.18);
    rib.rotation.y = (i / 6) * Math.PI;
    rib.position.y = 0.28;
    cabin.add(rib);
  }

  // Arched glowing carriage windows
  const winL = new THREE.Mesh(new THREE.CircleGeometry(0.32, 16), glowWindow);
  winL.position.set(-0.92, 0.34, 0);
  winL.rotation.y = -Math.PI / 2;
  const winR = winL.clone();
  winR.position.x = 0.92;
  winR.rotation.y = Math.PI / 2;
  cabin.add(winL, winR);

  // Crown finial on coach roof
  const crown = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.42, 8), goldMat);
  crown.position.y = 1.18;
  cabin.add(crown);

  // Undercarriage chassis frame & twin glowing lanterns
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.12, 2.38), goldMat);
  frame.position.y = -0.35;
  const lampL = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), glowWindow);
  lampL.position.set(-0.62, 0.24, 1.1);
  const lampR = lampL.clone();
  lampR.position.x = 0.62;
  cabin.add(lampL, lampR);
  group.add(cabin, frame);

  // 4 rotating gilded spoked wheels
  const wheels: THREE.Group[] = [];
  const wheelCoords: Array<[number, number, number, number]> = [
    [-0.96, -0.52, 0.92, 0.44],
    [0.96, -0.52, 0.92, 0.44],
    [-0.98, -0.42, -0.92, 0.56],
    [0.98, -0.42, -0.92, 0.56],
  ];
  for (const [wx, wy, wz, rad] of wheelCoords) {
    const wg = new THREE.Group();
    wg.position.set(wx, wy, wz);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.048, 8, 28), goldMat);
    rim.rotation.y = Math.PI / 2;
    wg.add(rim);
    for (let s = 0; s < 8; s++) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.032, rad * 2, 0.032), goldMat);
      sp.rotation.x = (s / 8) * Math.PI;
      wg.add(sp);
    }
    group.add(wg);
    wheels.push(wg);
  }

  return {
    group,
    accentColor: 0xffd166,
    secondaryColor: 0xfef3c7,
    envMood: 'golden_royal',
    cameraPreset: 'low_sweep',
    particleTheme: 'golden_dust',
    heroRadius: 2.25,
    heroTargetY: 0.16,
    update: (elapsed) => {
      group.rotation.y = elapsed * 0.55;
      cabin.position.y = Math.sin(elapsed * 4.2) * 0.038;
      for (const w of wheels) {
        w.rotation.x = elapsed * 4.4;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 17. CRIMSON FIRE LION — Blazing Flame-Mane Lion & Shockwave Ember Rings
// ---------------------------------------------------------------------------
function buildCrimsonFireLion(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  const goldMat = makeGoldMat(textures, 0xf59e0b, 0.22);
  const crimsonMat = makeVelvetMat(textures, 0xb91c1c, 0x7f1d1d, 0.45);
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xff5a1f });
  const obsidianMat = new THREE.MeshStandardMaterial({ color: 0x11131a, metalness: 0.72, roughness: 0.3 });

  // Volcanic obsidian & gold plinth
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.32, 0.32, 16), obsidianMat);
  plinth.position.y = -0.92;
  const plinthTrim = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.055, 8, 32), goldMat);
  plinthTrim.rotation.x = Math.PI / 2;
  plinthTrim.position.y = -0.76;
  group.add(plinth, plinthTrim);

  // Regal golden lion chest with royal-purple chest mantle matching crimson_fire_lion.webp
  const chest = new THREE.Mesh(new THREE.IcosahedronGeometry(0.68, 1), goldMat);
  chest.scale.set(1.12, 1.02, 0.92);
  chest.position.set(0, -0.22, 0);
  const purpleMantle = new THREE.Mesh(
    new THREE.ConeGeometry(0.76, 0.56, 10),
    makeVelvetMat(textures, 0x6b21a8, 0x3b0764, 0.25)
  );
  purpleMantle.rotation.x = Math.PI;
  purpleMantle.position.set(0, -0.32, 0.22);
  group.add(chest, purpleMantle);

  // Lion head & sculpted snout
  const head = new THREE.Group();
  head.position.set(0, 0.45, 0.16);
  const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), goldMat);
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.26, 0.42), goldMat);
  snout.position.set(0, -0.1, 0.38);
  const nose = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), obsidianMat);
  nose.position.set(0, -0.02, 0.62);
  const eyeGeo = new THREE.SphereGeometry(0.072, 10, 10);
  const eyeL = new THREE.Mesh(eyeGeo, flameMat);
  eyeL.position.set(-0.2, 0.1, 0.44);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.2;
  head.add(skull, snout, nose, eyeL, eyeR);

  // Blazing radial flame-mane crown
  const manePlates: THREE.Mesh[] = [];
  const plateGeo = new THREE.ConeGeometry(0.22, 0.72, 5);
  for (let ring = 0; ring < 2; ring++) {
    const count = ring === 0 ? 12 : 10;
    const rad = ring === 0 ? 0.62 : 0.76;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + ring * 0.22;
      const p = new THREE.Mesh(plateGeo, ring === 0 ? crimsonMat : flameMat);
      p.position.set(Math.cos(a) * rad, Math.sin(a) * rad, -0.12 - ring * 0.16);
      p.rotation.z = a - Math.PI / 2;
      p.rotation.x = -0.35;
      head.add(p);
      manePlates.push(p);
    }
  }
  group.add(head);

  // Expanding ember shockwave rings
  const shockRings: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const sr = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.04, 8, 42),
      new THREE.MeshBasicMaterial({
        color: i === 0 ? 0xff4518 : 0xfbbf24,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    sr.rotation.x = Math.PI / 2;
    sr.position.y = -0.72;
    group.add(sr);
    shockRings.push(sr);
  }

  return {
    group,
    accentColor: 0xff4518,
    secondaryColor: 0xffb830,
    envMood: 'crimson_inferno',
    cameraPreset: 'low_sweep',
    particleTheme: 'embers',
    heroRadius: 2.05,
    heroTargetY: 0.2,
    update: (elapsed) => {
      group.rotation.y = Math.sin(elapsed * 0.85) * 0.55 + elapsed * 0.28;
      const roar = 1 + Math.sin(elapsed * 5.2) * 0.08;
      manePlates.forEach((mp, idx) => {
        mp.scale.setScalar(roar + Math.sin(elapsed * 9 + idx) * 0.07);
      });
      shockRings.forEach((sr, idx) => {
        const c = (elapsed * 0.72 + idx * 0.5) % 1;
        sr.scale.setScalar(0.65 + c * 1.45);
        (sr.material as THREE.MeshBasicMaterial).opacity = (1 - c) * 0.82;
      });
    },
  };
}

// ---------------------------------------------------------------------------
// 18. RUBY JET — Supersonic Ruby Spacecraft/Jet & Afterburner Contrail Rings
// ---------------------------------------------------------------------------
function buildRubyJet(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  const rubyMat = new THREE.MeshPhysicalMaterial({
    color: 0xe11d48,
    emissive: 0x881337,
    emissiveIntensity: 0.24,
    metalness: 0.9,
    roughness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.75,
  });
  const goldMat = makeGoldMat(textures);
  const glassMat = makeCrystalMat(textures, 0x0f172a, 0xfb7185, 0.9);
  const plasmaMat = new THREE.MeshBasicMaterial({
    color: 0xfb923c,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Sleek fuselage & nose cone
  const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 2.35, 16), rubyMat);
  fuselage.rotation.x = Math.PI / 2;
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.92, 16), goldMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.z = 1.62;
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), glassMat);
  canopy.scale.set(0.9, 0.72, 2.15);
  canopy.position.set(0, 0.22, 0.56);
  group.add(fuselage, nose, canopy);

  // Swept delta wings
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0.48);
  wingShape.lineTo(1.78, -0.68);
  wingShape.lineTo(1.78, -0.96);
  wingShape.lineTo(0, -0.78);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.06, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02 });
  const wingR = new THREE.Mesh(wingGeo, rubyMat);
  wingR.rotation.x = Math.PI / 2;
  const wingL = wingR.clone();
  wingL.scale.x = -1;
  // Blazing golden wing-edge flame streaks matching ruby_jet.webp
  const wingFlameR = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.4, 8), plasmaMat);
  wingFlameR.rotation.x = -Math.PI / 2;
  wingFlameR.position.set(1.18, 0.08, -0.82);
  const wingFlameL = wingFlameR.clone();
  wingFlameL.position.x = -1.18;
  group.add(wingL, wingR, wingFlameL, wingFlameR);

  // Twin vertical tail stabilizers
  const finGeo = new THREE.BoxGeometry(0.06, 0.62, 0.68);
  const finL = new THREE.Mesh(finGeo, goldMat);
  finL.position.set(-0.34, 0.34, -0.92);
  finL.rotation.z = 0.28;
  const finR = finL.clone();
  finR.position.x = 0.34;
  finR.rotation.z = -0.28;
  group.add(finL, finR);

  // Twin afterburner plasma cones
  const burnerL = new THREE.Mesh(new THREE.ConeGeometry(0.18, 1.15, 14), plasmaMat);
  burnerL.rotation.x = -Math.PI / 2;
  burnerL.position.set(-0.18, 0, -1.74);
  const burnerR = burnerL.clone();
  burnerR.position.x = 0.18;
  group.add(burnerL, burnerR);

  // Mach contrail shock rings behind thrusters
  const machRings: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const mr = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.024, 8, 28),
      new THREE.MeshBasicMaterial({
        color: 0xfda4af,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    group.add(mr);
    machRings.push(mr);
  }

  return {
    group,
    accentColor: 0xf43f5e,
    secondaryColor: 0xfbbf24,
    envMood: 'crimson_inferno',
    cameraPreset: 'spiral_reveal',
    particleTheme: 'neon_sparks',
    heroRadius: 2.35,
    heroTargetY: 0.08,
    update: (elapsed) => {
      group.rotation.y = elapsed * 0.92;
      group.rotation.z = Math.sin(elapsed * 2.2) * 0.26;
      group.rotation.x = Math.cos(elapsed * 1.8) * 0.14;
      group.position.y = Math.sin(elapsed * 2.4) * 0.14;
      const thrust = 0.78 + Math.sin(elapsed * 28) * 0.24;
      burnerL.scale.set(1, thrust, 1);
      burnerR.scale.set(1, thrust, 1);
      machRings.forEach((mr, idx) => {
        const c = (elapsed * 1.65 + idx / 3) % 1;
        mr.position.z = -1.25 - c * 1.85;
        mr.scale.setScalar(0.65 + c * 1.15);
        (mr.material as THREE.MeshBasicMaterial).opacity = (1 - c) * 0.72;
      });
    },
  };
}

// ---------------------------------------------------------------------------
// 19. CELESTIAL PEGASUS — Pearl Winged Horse with Sweeping Feathered Wings
// ---------------------------------------------------------------------------
function buildCelestialPegasus(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  // Full-spectrum rainbow iridescent winged unicorn matching celestial_pegasus.webp
  const pearlMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    emissive: 0x4c1d95,
    emissiveIntensity: 0.16,
    metalness: 0.2,
    roughness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    iridescence: 1.0,
    iridescenceIOR: 1.5,
    envMapIntensity: 1.9,
  });
  const goldMat = makeGoldMat(textures, 0xf8c84f, 0.2);
  const rainbowColors = [0xff4d6d, 0xff9f1c, 0xffe66d, 0x2dd4bf, 0x38bdf8, 0xc084fc];
  const rainbowTrim = makeCrystalMat(textures, 0xf472b6, 0x38bdf8, 0.92);

  // Sculpted equine torso
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.98, 8, 14), pearlMat);
  body.rotation.x = Math.PI * 0.44;
  group.add(body);

  // Neck, head, golden horn, mini royal crown & golden chest collar matching artwork
  const neck = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.65, 6, 12), pearlMat);
  neck.position.set(0, 0.58, 0.62);
  neck.rotation.x = -0.2;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.58), pearlMat);
  head.position.set(0, 1.02, 0.88);
  head.rotation.x = 0.34;
  const horn = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.62, 8), goldMat);
  horn.position.set(0, 1.38, 0.98);
  horn.rotation.x = 0.64;
  const crownBand = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.16, 6), goldMat);
  crownBand.position.set(0, 1.24, 0.8);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.042, 8, 20), goldMat);
  collar.position.set(0, 0.36, 0.52);
  collar.rotation.x = Math.PI * 0.38;
  group.add(neck, head, horn, crownBand, collar);

  // Rainbow feathered articulated wings
  const buildRainbowWing = (side: 1 | -1) => {
    const w = new THREE.Group();
    const fGeo = new THREE.BoxGeometry(0.19, 1, 0.04);
    for (let i = 0; i < 8; i++) {
      const t = i / 7;
      const len = 1.68 * (0.52 + (1 - t * 0.48) * 0.68);
      const col = rainbowColors[i % rainbowColors.length];
      const fMat = makeCrystalMat(textures, col, col, 0.92);
      const f = new THREE.Mesh(fGeo, fMat);
      f.scale.set(1 - t * 0.28, len, 1);
      f.position.set(side * (0.2 + t * 1.48), 0.1 + Math.sin(t * Math.PI * 0.68) * 0.45 - len * 0.38, -t * 0.06);
      f.rotation.z = side * (0.28 + t * 0.58);
      w.add(f);
    }
    return w;
  };
  const wingL = buildRainbowWing(-1);
  wingL.position.set(-0.28, 0.28, 0.12);
  const wingR = buildRainbowWing(1);
  wingR.position.set(0.28, 0.28, 0.12);
  group.add(wingL, wingR);

  // Galloping legs
  const legGeo = new THREE.CapsuleGeometry(0.09, 0.56, 6, 10);
  const legs = [
    [-0.22, -0.22, 0.64, -0.7],
    [0.22, -0.26, 0.52, -0.45],
    [-0.24, -0.48, -0.58, 0.68],
    [0.24, -0.44, -0.48, 0.42],
  ];
  legs.forEach(([lx, ly, lz, rx]) => {
    const leg = new THREE.Mesh(legGeo, pearlMat);
    leg.position.set(lx, ly, lz);
    leg.rotation.x = rx;
    group.add(leg);
  });

  // Flowing iridescent tail ribbon
  const tail = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.08, -0.68),
        new THREE.Vector3(0.14, -0.05, -1.25),
        new THREE.Vector3(-0.08, -0.45, -1.68),
      ]),
      18,
      0.11,
      8,
      false
    ),
    rainbowTrim
  );
  group.add(tail);

  return {
    group,
    accentColor: 0xe879f9,
    secondaryColor: 0xffd166,
    envMood: 'cosmic_nebula',
    cameraPreset: 'spiral_reveal',
    particleTheme: 'stars',
    heroRadius: 2.55,
    heroTargetY: 0.22,
    update: (elapsed) => {
      const flap = Math.sin(elapsed * 4.4);
      wingL.rotation.z = flap * 0.52 - 0.1;
      wingR.rotation.z = -flap * 0.52 + 0.1;
      group.rotation.y = elapsed * 0.62;
      group.position.y = Math.sin(elapsed * 4.4 - 0.5) * 0.16;
      group.rotation.x = -0.14 + Math.sin(elapsed * 2.2) * 0.08;
      tail.rotation.y = Math.sin(elapsed * 3.4) * 0.14;
    },
  };
}

// ---------------------------------------------------------------------------
// 20. EMPEROR PALACE — Multi-Tiered Imperial Pagoda Over Galaxy Astrolabe
// ---------------------------------------------------------------------------
function buildEmperorPalace(textures: GiftTextureSuite): Gift3DModelInstance {
  const group = new THREE.Group();
  // Faithful golden onion-domed imperial palace over purple crystal island matching emperor_palace.webp
  const goldMat = makeGoldMat(textures, 0xf8c84f, 0.22);
  const purpleCrystal = makeCrystalMat(textures, 0x9333ea, 0x581c87, 0.9);
  const glowHallMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const nebulaDiscMat = new THREE.MeshPhysicalMaterial({
    map: textures.nebulaMap,
    emissive: 0x7c3aed,
    emissiveMap: textures.nebulaMap,
    emissiveIntensity: 0.72,
    roughness: 0.2,
    metalness: 0.25,
  });

  // Floating purple crystal island base
  const islandTop = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.48, 0.24, 12), nebulaDiscMat);
  islandTop.position.y = -0.68;
  const islandUnder = new THREE.Mesh(new THREE.ConeGeometry(1.46, 1.05, 8), purpleCrystal);
  islandUnder.rotation.x = Math.PI;
  islandUnder.position.y = -1.32;
  group.add(islandTop, islandUnder);

  // Grand golden central sanctuary & glowing arched gateway
  const mainHall = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.88, 1.18), goldMat);
  mainHall.position.y = -0.12;
  const archway = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 1.24), glowHallMat);
  archway.position.y = -0.26;
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.62, 0.42, 16), goldMat);
  drum.position.y = 0.52;
  const centralDome = new THREE.Mesh(new THREE.SphereGeometry(0.58, 22, 16), goldMat);
  centralDome.scale.set(1, 1.24, 1);
  centralDome.position.y = 0.96;
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.56, 8), goldMat);
  spire.position.y = 1.78;
  group.add(mainHall, archway, drum, centralDome, spire);

  // 4 flanking golden domed minaret towers
  [
    [-0.95, 0.55],
    [0.95, 0.55],
    [-0.95, -0.55],
    [0.95, -0.55],
  ].forEach(([tx, tz]) => {
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 1.12, 10), goldMat);
    tower.position.set(tx, 0.0, tz);
    const tDome = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), goldMat);
    tDome.position.set(tx, 0.64, tz);
    const tSpire = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.28, 6), goldMat);
    tSpire.position.set(tx, 0.94, tz);
    group.add(tower, tDome, tSpire);
  });

  // Swirling cosmic rainbow galaxy ring around floating palace
  const astroA = new THREE.Mesh(
    new THREE.TorusGeometry(2.12, 0.048, 10, 64),
    makeCrystalMat(textures, 0x67e8f9, 0x9333ea, 0.85)
  );
  astroA.rotation.x = Math.PI * 0.44;
  astroA.position.y = -0.35;
  group.add(astroA);

  // Twin glowing doves (one gold, one blue-white) orbiting above palace matching emperor_palace.webp
  const createDove = (mat: THREE.Material) => {
    const dove = new THREE.Group();
    const dBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.22, 6, 8), mat);
    dBody.rotation.z = Math.PI / 2;
    const dWingL = createFeatherWingSide(3, 0.36, mat, mat, -1);
    const dWingR = createFeatherWingSide(3, 0.36, mat, mat, 1);
    dove.add(dBody, dWingL, dWingR);
    return { dove, dWingL, dWingR };
  };
  const goldDove = createDove(makeCrystalMat(textures, 0xfef08a, 0xf59e0b, 0.95));
  const blueDove = createDove(makeCrystalMat(textures, 0xe0f2fe, 0x38bdf8, 0.95));
  const dovePivot = new THREE.Group();
  goldDove.dove.position.set(-1.35, 1.32, 0.35);
  blueDove.dove.position.set(1.35, 1.32, -0.35);
  dovePivot.add(goldDove.dove, blueDove.dove);
  group.add(dovePivot);

  return {
    group,
    accentColor: 0xffd166,
    secondaryColor: 0xc084fc,
    envMood: 'cosmic_nebula',
    cameraPreset: 'royal_ascent',
    particleTheme: 'golden_dust',
    heroRadius: 2.6,
    heroTargetY: 0.35,
    update: (elapsed) => {
      group.rotation.y = elapsed * 0.36;
      group.position.y = Math.sin(elapsed * 1.2) * 0.12;
      astroA.rotation.z = elapsed * 0.72;
      dovePivot.rotation.y = -elapsed * 0.65;
      const flap = Math.sin(elapsed * 6.2) * 0.45;
      goldDove.dWingL.rotation.z = flap;
      goldDove.dWingR.rotation.z = -flap;
      blueDove.dWingL.rotation.z = -flap;
      blueDove.dWingR.rotation.z = flap;
    },
  };
}

// ---------------------------------------------------------------------------
// Complete Registry (All 20 Unique Official Premium Gifts)
// ---------------------------------------------------------------------------

export const GIFT_3D_BUILDERS: Record<GiftMotionKey, GiftModelBuilderFn> = {
  rose: buildRose,
  heart_balloons: buildHeartBalloons,
  crystal_teddy: buildCrystalTeddy,
  music_box: buildMusicBox,
  blue_phoenix: buildBluePhoenix,
  neon_car: buildNeonCar,
  golden_dragon: buildGoldenDragon,
  crystal_castle: buildCrystalCastle,
  galaxy_crown: buildGalaxyCrown,
  celestial_throne: buildCelestialThrone,
  silver_moon_lantern: buildSilverMoonLantern,
  sapphire_bouquet: buildSapphireBouquet,
  jade_swan: buildJadeSwan,
  teal_lotus_fountain: buildTealLotusFountain,
  amethyst_unicorn: buildAmethystUnicorn,
  royal_carriage: buildRoyalCarriage,
  crimson_fire_lion: buildCrimsonFireLion,
  ruby_jet: buildRubyJet,
  celestial_pegasus: buildCelestialPegasus,
  emperor_palace: buildEmperorPalace,
};

/**
 * Instantiates the unique composite 3D procedural hero model for any GiftMotionKey.
 * Falls back gracefully to `rose` if an unknown legacy key is passed.
 */
export function buildGift3DModel(
  motion: GiftMotionKey | string | undefined,
  textures: GiftTextureSuite
): Gift3DModelInstance {
  const key = (motion && motion in GIFT_3D_BUILDERS ? motion : 'rose') as GiftMotionKey;
  return GIFT_3D_BUILDERS[key](textures);
}
