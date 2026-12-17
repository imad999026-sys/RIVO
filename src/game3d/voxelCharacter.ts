import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type {
  PlayTogetherGameId,
  VoxelCharacterConfig,
  VoxelFaceStyle,
} from '../config/gamesConfig';
import { getGroundedShadowTexture } from './studioUtils';

export type VoxelAnimState = 'idle' | 'walk' | 'action' | 'celebrate' | 'defeat';

export interface VoxelBadgeOptions {
  name: string;
  isReady?: boolean;
  isHost?: boolean;
  botLabel?: string;
}

export interface VoxelCharacterRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  chestCore: THREE.Mesh;
  speakingRing: THREE.Mesh;
  faceTexture: THREE.CanvasTexture | null;
  badgeSprite?: THREE.Sprite;
  badgeTexture?: THREE.CanvasTexture;
  badgeCanvas?: HTMLCanvasElement;
  badgeState?: VoxelBadgeOptions;
  waveTimer: number;
  emoteTimer: number;
  emoteLabel: string;
  phaseOffset: number;
}

export interface BuildVoxelCharacterOptions {
  /** Game ID (renders spacesuit + glossy visor automatically for `space_traitor`) */
  gameId?: PlayTogetherGameId;
  /** Use glossy clearcoat PBR materials matching the game thumbnails (default true) */
  glossy?: boolean;
  /** Merge static legs+torso into a single draw call for multi-player arenas (keeps <= 50 draw calls/frame) */
  mergeStaticLegs?: boolean;
  /** Respect active graphics tier texture cap (1024 on Low/Medium, 2048 on High) */
  maxTextureSize?: number;
  /** Enable shadow casting (disabled automatically on Low quality) */
  castShadows?: boolean;
  /** Optional floating name/ready/Practice badge above head (used in 3D lobbies) */
  badge?: VoxelBadgeOptions;
}

interface ColoredBoxSpec {
  size: [number, number, number];
  pos: [number, number, number];
  rot?: [number, number, number];
  color: string;
}

const _tmpColor = new THREE.Color();

/**
 * Merges multiple voxel box specs with per-vertex colors into a single non-indexed BufferGeometry
 * so each articulated body section renders in 1 draw call instead of 4-10.
 */
export function mergeColoredBoxes(parts: ColoredBoxSpec[]): THREE.BufferGeometry {
  const geoms: THREE.BufferGeometry[] = [];
  for (const part of parts) {
    const raw = new THREE.BoxGeometry(part.size[0], part.size[1], part.size[2]);
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (g !== raw) raw.dispose();

    if (part.rot) {
      if (part.rot[0]) g.rotateX(part.rot[0]);
      if (part.rot[1]) g.rotateY(part.rot[1]);
      if (part.rot[2]) g.rotateZ(part.rot[2]);
    }
    g.translate(part.pos[0], part.pos[1], part.pos[2]);

    const posAttr = g.getAttribute('position');
    const colors = new Float32Array(posAttr.count * 3);
    _tmpColor.set(part.color);
    for (let i = 0; i < posAttr.count; i++) {
      colors[i * 3] = _tmpColor.r;
      colors[i * 3 + 1] = _tmpColor.g;
      colors[i * 3 + 2] = _tmpColor.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geoms.push(g);
  }

  const merged = mergeGeometries(geoms, false);
  for (const g of geoms) g.dispose();
  if (!merged) {
    return new THREE.BoxGeometry(0.1, 0.1, 0.1);
  }
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Clamps any procedural canvas texture dimension to the active graphics quality tier limit.
 */
export function clampTextureDimension(desired: number, maxTextureSize = 1024): number {
  return Math.max(64, Math.min(desired, maxTextureSize));
}

/**
 * Detects software WebGL renderers (SwiftShader, llvmpipe, ANGLE software) so we can
 * automatically pace frame rate / shadow complexity for smooth battery-friendly performance.
 */
export function detectSoftwareWebGL(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const raw = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '').toLowerCase();
    return (
      raw.includes('swiftshader') ||
      raw.includes('llvmpipe') ||
      raw.includes('softpipe') ||
      raw.includes('software') ||
      raw.includes('basic render') ||
      raw.includes('subzero')
    );
  } catch {
    return false;
  }
}

function createVoxelFaceTexture(
  face: VoxelFaceStyle,
  skinColor: string,
  maxTextureSize = 1024
): THREE.CanvasTexture {
  const dim = clampTextureDimension(maxTextureSize >= 1024 ? 256 : 128, maxTextureSize);
  const canvas = document.createElement('canvas');
  canvas.width = dim;
  canvas.height = dim;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const s = dim / 128;
    ctx.scale(s, s);
    ctx.fillStyle = skinColor;
    ctx.fillRect(0, 0, 128, 128);

    // Subtle facial shading & warm cheek blush
    const cheekGradL = ctx.createRadialGradient(22, 76, 2, 22, 76, 14);
    cheekGradL.addColorStop(0, 'rgba(244, 114, 182, 0.34)');
    cheekGradL.addColorStop(1, 'rgba(244, 114, 182, 0)');
    ctx.fillStyle = cheekGradL;
    ctx.fillRect(8, 62, 28, 28);

    const cheekGradR = ctx.createRadialGradient(106, 76, 2, 106, 76, 14);
    cheekGradR.addColorStop(0, 'rgba(244, 114, 182, 0.34)');
    cheekGradR.addColorStop(1, 'rgba(244, 114, 182, 0)');
    ctx.fillStyle = cheekGradR;
    ctx.fillRect(92, 62, 28, 28);

    // Subtle nose highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(61, 66, 6, 8);

    // Expressive stylized eyes with iris depth & catchlights
    const drawCrispEye = (cx: number, cy: number, irisHex = '#1E3A8A') => {
      // Sclera & upper lash
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(cx - 10, cy - 10, 20, 22);
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(cx - 11, cy - 12, 22, 5);
      // Iris
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(cx - 7, cy - 8, 14, 18);
      ctx.fillStyle = irisHex;
      ctx.fillRect(cx - 5, cy - 4, 10, 11);
      // Catchlights
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(cx - 5, cy - 7, 5, 5);
      ctx.fillRect(cx + 2, cy + 2, 3, 3);
    };

    if (face === 'cool') {
      ctx.fillStyle = '#0B1120';
      ctx.fillRect(16, 42, 42, 24);
      ctx.fillRect(70, 42, 42, 24);
      ctx.fillRect(58, 49, 12, 6);
      ctx.fillStyle = '#38BDF8';
      ctx.fillRect(21, 46, 18, 5);
      ctx.fillRect(75, 46, 18, 5);
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillRect(22, 54, 10, 3);
      ctx.fillRect(76, 54, 10, 3);
    } else if (face === 'wink') {
      drawCrispEye(36, 54, '#2563EB');
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(76, 52, 26, 6);
      ctx.fillRect(74, 56, 6, 4);
    } else if (face === 'focused') {
      drawCrispEye(36, 56, '#0284C7');
      drawCrispEye(92, 56, '#0284C7');
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(22, 36, 26, 6);
      ctx.fillRect(80, 36, 26, 6);
    } else if (face === 'star') {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(24, 42, 24, 24);
      ctx.fillRect(80, 42, 24, 24);
      ctx.fillStyle = '#F5C542';
      ctx.fillRect(30, 48, 12, 12);
      ctx.fillRect(86, 48, 12, 12);
      ctx.fillStyle = '#FFFBEB';
      ctx.fillRect(32, 50, 4, 4);
      ctx.fillRect(88, 50, 4, 4);
    } else {
      drawCrispEye(36, 54, '#2563EB');
      drawCrispEye(92, 54, '#2563EB');
      ctx.fillStyle = 'rgba(15,23,42,0.75)';
      ctx.fillRect(26, 36, 20, 4);
      ctx.fillRect(82, 36, 20, 4);
    }

    // Mouth
    ctx.fillStyle = '#7C2D12';
    if (face === 'focused') {
      ctx.fillRect(48, 86, 32, 7);
    } else if (face === 'cool') {
      ctx.fillRect(50, 84, 30, 7);
      ctx.fillRect(74, 79, 8, 6);
    } else {
      ctx.fillRect(44, 82, 40, 12);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(50, 84, 28, 4);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = maxTextureSize >= 1024 ? THREE.LinearFilter : THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

function drawBadgeCanvas(
  canvas: HTMLCanvasElement,
  badge: VoxelBadgeOptions,
  emoteLabel?: string
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Pill background
  const pillY = emoteLabel ? 52 : 34;
  const pillH = 56;
  const padX = 18;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
  ctx.strokeStyle = badge.isReady ? '#34D399' : 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 3;

  const r = 16;
  ctx.beginPath();
  ctx.moveTo(padX + r, pillY);
  ctx.lineTo(w - padX - r, pillY);
  ctx.quadraticCurveTo(w - padX, pillY, w - padX, pillY + r);
  ctx.lineTo(w - padX, pillY + pillH - r);
  ctx.quadraticCurveTo(w - padX, pillY + pillH, w - padX - r, pillY + pillH);
  ctx.lineTo(padX + r, pillY + pillH);
  ctx.quadraticCurveTo(padX, pillY + pillH, padX, pillY + pillH - r);
  ctx.lineTo(padX, pillY + r);
  ctx.quadraticCurveTo(padX, pillY, padX + r, pillY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  const prefix = badge.isHost ? '★ ' : '';
  const suffix = badge.botLabel ? ` (${badge.botLabel})` : badge.isReady ? ' ✓' : '';
  const rawLabel = `${prefix}${badge.name}${suffix}`;
  const label = rawLabel.length > 20 ? `${rawLabel.slice(0, 19)}…` : rawLabel;

  ctx.fillStyle = badge.isReady ? '#A7F3D0' : '#F8FAFC';
  ctx.font = '700 24px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, w / 2, pillY + pillH / 2 + 1);

  if (emoteLabel) {
    ctx.fillStyle = '#F5C542';
    ctx.font = '800 22px Inter, system-ui, sans-serif';
    ctx.fillText(emoteLabel, w / 2, 26);
  }
}

/**
 * ONE shared glossy voxel character builder used across ALL 4 character games
 * (Space Traitor, Kart Smash, Lucky Fishing, Quiz Battle) and their lobbies.
 * - Cube-like head, boxy body, glossy clearcoat PBR materials, bright per-player colors & outfit.
 * - Automatically wears a full spacesuit + glossy reflective visor when `gameId === 'space_traitor'`.
 * - Includes a built-in 3D speaking ring at the character's feet.
 * Origin sits cleanly at y = 0 (feet on floor). Total height ≈ 1.88 units.
 */
export function buildVoxelCharacter(
  config: VoxelCharacterConfig,
  options: BuildVoxelCharacterOptions = {}
): VoxelCharacterRig {
  const {
    gameId,
    glossy = true,
    mergeStaticLegs = false,
    maxTextureSize = 1024,
    castShadows = true,
    badge,
  } = options;

  const isSpaceTraitor = gameId === 'space_traitor';

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const vertexMat: THREE.Material = glossy
    ? new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        roughness: 0.2,
        metalness: 0.12,
        clearcoat: 0.8,
        clearcoatRoughness: 0.14,
      })
    : new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.24,
        metalness: 0.16,
      });

  const darkTrimHex = '#0F172A';
  const suitSecondaryHex = isSpaceTraitor ? '#E2E8F0' : darkTrimHex;
  const legColorHex = isSpaceTraitor ? config.outfitColor : darkTrimHex;
  const bootColorHex = isSpaceTraitor ? '#CBD5E1' : config.accentColor;

  // Legs + Torso
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.15, 0.5, 0);
  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.15, 0.5, 0);

  const torsoParts: ColoredBoxSpec[] = isSpaceTraitor
    ? [
        // Sculpted spacesuit torso + collar ring + shoulder pauldrons + oxygen backpack
        { size: [0.66, 0.66, 0.44], pos: [0, 0.82, 0], color: config.outfitColor },
        { size: [0.68, 0.1, 0.46], pos: [0, 0.55, 0], color: darkTrimHex },
        { size: [0.16, 0.1, 0.1], pos: [0, 0.55, 0.22], color: config.accentColor },
        { size: [0.56, 0.1, 0.48], pos: [0, 1.14, 0], color: suitSecondaryHex },
        { size: [0.5, 0.54, 0.24], pos: [0, 0.86, -0.32], color: config.outfitColor },
        { size: [0.36, 0.12, 0.08], pos: [0, 0.98, -0.45], color: config.accentColor },
      ]
    : [
        // Sculpted athletic jacket torso + collar lapels + waist belt buckle + pack
        { size: [0.62, 0.64, 0.4], pos: [0, 0.82, 0], color: config.outfitColor },
        { size: [0.64, 0.09, 0.42], pos: [0, 0.56, 0], color: darkTrimHex },
        { size: [0.14, 0.09, 0.06], pos: [0, 0.56, 0.2], color: '#F5C542' },
        { size: [0.46, 0.09, 0.44], pos: [0, 1.12, 0.01], color: config.accentColor },
        { size: [0.42, 0.44, 0.16], pos: [0, 0.84, -0.26], color: darkTrimHex },
      ];

  if (mergeStaticLegs) {
    torsoParts.push(
      { size: [0.24, 0.44, 0.26], pos: [-0.15, 0.28, 0], color: legColorHex },
      { size: [0.26, 0.08, 0.34], pos: [-0.15, 0.11, 0.03], color: bootColorHex },
      { size: [0.27, 0.06, 0.36], pos: [-0.15, 0.03, 0.03], color: '#F8FAFC' },
      { size: [0.24, 0.44, 0.26], pos: [0.15, 0.28, 0], color: legColorHex },
      { size: [0.26, 0.08, 0.34], pos: [0.15, 0.11, 0.03], color: bootColorHex },
      { size: [0.27, 0.06, 0.36], pos: [0.15, 0.03, 0.03], color: '#F8FAFC' }
    );
  } else {
    const legGeo = mergeColoredBoxes([
      { size: [0.24, 0.44, 0.26], pos: [0, -0.22, 0], color: legColorHex },
      { size: [0.26, 0.08, 0.34], pos: [0, -0.39, 0.03], color: bootColorHex },
      { size: [0.27, 0.06, 0.36], pos: [0, -0.47, 0.03], color: '#F8FAFC' },
    ]);
    const leftLegMesh = new THREE.Mesh(legGeo, vertexMat);
    leftLegMesh.castShadow = castShadows;
    leftLeg.add(leftLegMesh);

    const rightLegMesh = new THREE.Mesh(legGeo, vertexMat);
    rightLegMesh.castShadow = castShadows;
    rightLeg.add(rightLegMesh);
  }

  bodyGroup.add(leftLeg, rightLeg);

  const torsoMesh = new THREE.Mesh(mergeColoredBoxes(torsoParts), vertexMat);
  torsoMesh.castShadow = castShadows;
  torsoMesh.receiveShadow = castShadows;
  bodyGroup.add(torsoMesh);

  // Glowing chest core / spacesuit telemetry unit
  const coreMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(config.accentColor),
    emissive: new THREE.Color(config.accentColor),
    emissiveIntensity: 1.35,
    roughness: 0.15,
    metalness: 0.25,
  });
  const chestCore = new THREE.Mesh(
    new THREE.BoxGeometry(isSpaceTraitor ? 0.24 : 0.18, isSpaceTraitor ? 0.16 : 0.18, 0.07),
    coreMat
  );
  chestCore.position.set(0, 0.86, isSpaceTraitor ? 0.23 : 0.2);
  bodyGroup.add(chestCore);

  // Articulated shoulders + cuffed sleeves + hands
  const handColorHex = isSpaceTraitor ? suitSecondaryHex : config.skinColor;
  const armGeo = mergeColoredBoxes([
    { size: [0.23, 0.14, 0.25], pos: [0, -0.02, 0], color: config.accentColor },
    { size: [0.2, 0.36, 0.22], pos: [0, -0.25, 0], color: config.outfitColor },
    { size: [0.21, 0.14, 0.22], pos: [0, -0.49, 0], color: handColorHex },
  ]);

  const leftArm = new THREE.Group();
  leftArm.position.set(isSpaceTraitor ? -0.44 : -0.42, 1.06, 0);
  const leftArmMesh = new THREE.Mesh(armGeo, vertexMat);
  leftArmMesh.castShadow = castShadows;
  leftArm.add(leftArmMesh);

  const rightArm = new THREE.Group();
  rightArm.position.set(isSpaceTraitor ? 0.44 : 0.42, 1.06, 0);
  const rightArmMesh = new THREE.Mesh(armGeo, vertexMat);
  rightArmMesh.castShadow = castShadows;
  rightArm.add(rightArmMesh);

  bodyGroup.add(leftArm, rightArm);

  // Head group
  const headGroup = new THREE.Group();
  headGroup.position.set(0, isSpaceTraitor ? 1.5 : 1.46, 0);
  bodyGroup.add(headGroup);

  let faceTexture: THREE.CanvasTexture | null = null;

  if (isSpaceTraitor) {
    // Full boxy spacesuit helmet shell + visor frame + antenna
    const helmetParts: ColoredBoxSpec[] = [
      { size: [0.7, 0.64, 0.68], pos: [0, 0, 0], color: config.outfitColor },
      // Helmet rim around visor
      { size: [0.6, 0.34, 0.1], pos: [0, 0.03, 0.33], color: darkTrimHex },
      // Side ear pods
      { size: [0.09, 0.22, 0.22], pos: [-0.38, 0.02, 0], color: suitSecondaryHex },
      { size: [0.09, 0.22, 0.22], pos: [0.38, 0.02, 0], color: suitSecondaryHex },
      // Top helmet stripe & comm antenna
      { size: [0.16, 0.08, 0.62], pos: [0, 0.34, 0], color: config.accentColor },
      { size: [0.06, 0.24, 0.06], pos: [0.24, 0.42, -0.08], color: suitSecondaryHex },
      { size: [0.11, 0.11, 0.11], pos: [0.24, 0.55, -0.08], color: config.accentColor },
    ];
    const helmetMesh = new THREE.Mesh(mergeColoredBoxes(helmetParts), vertexMat);
    helmetMesh.castShadow = castShadows;
    helmetMesh.receiveShadow = castShadows;
    headGroup.add(helmetMesh);

    // Glossy reflective ice-cyan astronaut visor
    const visorMat: THREE.Material = glossy
      ? new THREE.MeshPhysicalMaterial({
          color: '#7DD3FC',
          emissive: '#0284C7',
          emissiveIntensity: 0.45,
          roughness: 0.06,
          metalness: 0.35,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
        })
      : new THREE.MeshStandardMaterial({
          color: '#7DD3FC',
          emissive: '#0284C7',
          emissiveIntensity: 0.45,
          roughness: 0.1,
          metalness: 0.45,
        });
    const visorMesh = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.26, 0.09), visorMat);
    visorMesh.position.set(0, 0.03, 0.36);
    headGroup.add(visorMesh);

    // Subtle bright specular highlight bar on visor
    const glintMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.05, 0.02),
      new THREE.MeshBasicMaterial({ color: '#F0F9FF' })
    );
    glintMesh.position.set(-0.11, 0.09, 0.41);
    headGroup.add(glintMesh);
  } else {
    const headParts: ColoredBoxSpec[] = [
      { size: [0.62, 0.58, 0.58], pos: [0, 0, 0], color: config.skinColor },
    ];

    if (config.hairStyle === 'spiky') {
      headParts.push({ size: [0.66, 0.14, 0.62], pos: [0, 0.31, 0], color: config.hairColor });
      for (let i = -1; i <= 1; i++) {
        headParts.push({
          size: [0.14, 0.18, 0.16],
          pos: [i * 0.18, 0.42, 0.08],
          rot: [0, 0, i * -0.18],
          color: config.hairColor,
        });
      }
    } else if (config.hairStyle === 'bob') {
      headParts.push(
        { size: [0.68, 0.16, 0.64], pos: [0, 0.3, 0], color: config.hairColor },
        { size: [0.68, 0.46, 0.14], pos: [0, 0.04, -0.28], color: config.hairColor },
        { size: [0.1, 0.36, 0.48], pos: [-0.33, 0.05, -0.05], color: config.hairColor },
        { size: [0.1, 0.36, 0.48], pos: [0.33, 0.05, -0.05], color: config.hairColor }
      );
    } else if (config.hairStyle === 'mohawk') {
      headParts.push({ size: [0.16, 0.24, 0.64], pos: [0, 0.4, -0.02], color: config.hairColor });
    } else if (config.hairStyle === 'visor') {
      headParts.push({ size: [0.66, 0.14, 0.62], pos: [0, 0.28, 0], color: config.hairColor });
      const glass = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 0.18, 0.08),
        new THREE.MeshStandardMaterial({
          color: '#38BDF8',
          emissive: '#0284C7',
          emissiveIntensity: 0.7,
          roughness: 0.1,
          metalness: 0.4,
        })
      );
      glass.position.set(0, 0.06, 0.31);
      headGroup.add(glass);
    } else {
      headParts.push(
        { size: [0.66, 0.15, 0.62], pos: [0, 0.3, 0], color: config.hairColor },
        { size: [0.12, 0.24, 0.24], pos: [-0.33, 0.12, 0.08], color: config.hairColor },
        { size: [0.12, 0.24, 0.24], pos: [0.33, 0.12, 0.08], color: config.hairColor }
      );
    }

    if (config.hat === 'crown') {
      headParts.push({ size: [0.46, 0.1, 0.46], pos: [0, 0.44, 0], color: '#F5C542' });
      const offsets: [number, number][] = [
        [-0.17, 0.17],
        [0.17, 0.17],
        [-0.17, -0.17],
        [0.17, -0.17],
        [0, 0.17],
      ];
      for (const [ox, oz] of offsets) {
        headParts.push({ size: [0.09, 0.12, 0.09], pos: [ox, 0.54, oz], color: '#F5C542' });
      }
      headParts.push({ size: [0.08, 0.08, 0.05], pos: [0, 0.46, 0.24], color: '#E11D48' });
    } else if (config.hat === 'cap') {
      headParts.push(
        { size: [0.66, 0.14, 0.64], pos: [0, 0.38, 0], color: config.accentColor },
        { size: [0.62, 0.05, 0.28], pos: [0, 0.32, 0.38], color: darkTrimHex }
      );
    } else if (config.hat === 'helmet') {
      headParts.push(
        { size: [0.7, 0.28, 0.68], pos: [0, 0.32, 0], color: config.outfitColor },
        { size: [0.14, 0.3, 0.7], pos: [0, 0.33, 0], color: config.accentColor }
      );
    } else if (config.hat === 'astro') {
      headParts.push({ size: [0.06, 0.24, 0.06], pos: [0.28, 0.44, -0.05], color: config.accentColor });
      const dome = new THREE.Mesh(
        new THREE.BoxGeometry(0.74, 0.7, 0.7),
        new THREE.MeshStandardMaterial({
          color: '#BAE6FD',
          transparent: true,
          opacity: 0.34,
          roughness: 0.08,
          metalness: 0.2,
          depthWrite: false,
        })
      );
      dome.position.y = 0.02;
      headGroup.add(dome);
    } else if (config.hat === 'halo') {
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.32, 0.045, 8, 20),
        new THREE.MeshStandardMaterial({
          color: '#FFE07D',
          emissive: '#F5C542',
          emissiveIntensity: 1.4,
          roughness: 0.15,
          metalness: 0.7,
        })
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 0.58;
      headGroup.add(halo);
    }

    const headMesh = new THREE.Mesh(mergeColoredBoxes(headParts), vertexMat);
    headMesh.castShadow = castShadows;
    headMesh.receiveShadow = castShadows;
    headGroup.add(headMesh);

    faceTexture = createVoxelFaceTexture(config.face, config.skinColor, maxTextureSize);
    const faceMat = new THREE.MeshStandardMaterial({
      map: faceTexture,
      roughness: 0.52,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const facePlane = new THREE.Mesh(new THREE.PlaneGeometry(0.61, 0.57), faceMat);
    facePlane.position.set(0, 0, 0.292);
    headGroup.add(facePlane);
  }

  // Soft grounded contact shadow disc so character never floats even with shadows off
  const contactShadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.56, 20),
    new THREE.MeshBasicMaterial({
      map: getGroundedShadowTexture(),
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0, 0.015, 0);
  root.add(contactShadow);

  // Speaking indicator ring around the character's feet (visible only while player is speaking)
  const speakingRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.58, 0.055, 8, 28),
    new THREE.MeshStandardMaterial({
      color: '#34D399',
      emissive: '#10B981',
      emissiveIntensity: 1.9,
      roughness: 0.15,
      metalness: 0.2,
      transparent: true,
      opacity: 0.92,
    })
  );
  speakingRing.rotation.x = Math.PI / 2;
  speakingRing.position.set(0, 0.045, 0);
  speakingRing.visible = false;
  root.add(speakingRing);

  const rig: VoxelCharacterRig = {
    root,
    bodyGroup,
    headGroup,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    chestCore,
    speakingRing,
    faceTexture,
    waveTimer: 0,
    emoteTimer: 0,
    emoteLabel: '',
    phaseOffset: Math.random() * Math.PI * 2,
  };

  if (badge) {
    const badgeCanvas = document.createElement('canvas');
    badgeCanvas.width = clampTextureDimension(384, maxTextureSize);
    badgeCanvas.height = clampTextureDimension(128, maxTextureSize);
    drawBadgeCanvas(badgeCanvas, badge);
    const badgeTexture = new THREE.CanvasTexture(badgeCanvas);
    badgeTexture.colorSpace = THREE.SRGBColorSpace;
    const badgeSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: badgeTexture,
        transparent: true,
        depthWrite: false,
      })
    );
    badgeSprite.scale.set(1.68, 0.56, 1);
    badgeSprite.position.set(0, 2.28, 0);
    root.add(badgeSprite);
    rig.badgeSprite = badgeSprite;
    rig.badgeTexture = badgeTexture;
    rig.badgeCanvas = badgeCanvas;
    rig.badgeState = { ...badge };
  }

  return rig;
}

export function updateVoxelBadge(rig: VoxelCharacterRig, badge: VoxelBadgeOptions) {
  if (!rig.badgeCanvas || !rig.badgeTexture) return;
  const prev = rig.badgeState;
  if (
    prev &&
    prev.name === badge.name &&
    prev.isReady === badge.isReady &&
    prev.isHost === badge.isHost &&
    prev.botLabel === badge.botLabel &&
    rig.emoteTimer <= 0
  ) {
    return;
  }
  rig.badgeState = { ...badge };
  drawBadgeCanvas(
    rig.badgeCanvas,
    badge,
    rig.emoteTimer > 0 ? rig.emoteLabel : undefined
  );
  rig.badgeTexture.needsUpdate = true;
}

export function triggerVoxelWave(rig: VoxelCharacterRig, duration = 2.0, emoteLabel?: string) {
  rig.waveTimer = Math.max(rig.waveTimer, duration);
  if (emoteLabel && rig.badgeCanvas && rig.badgeTexture && rig.badgeState) {
    rig.emoteLabel = emoteLabel;
    rig.emoteTimer = Math.max(rig.emoteTimer, duration);
    drawBadgeCanvas(rig.badgeCanvas, rig.badgeState, emoteLabel);
    rig.badgeTexture.needsUpdate = true;
  }
}

export function setVoxelCharacterSpeaking(
  rig: VoxelCharacterRig,
  isSpeaking: boolean,
  t: number
) {
  rig.speakingRing.visible = isSpeaking;
  if (isSpeaking) {
    const pulse = 1 + Math.sin(t * 9.5) * 0.1;
    rig.speakingRing.scale.set(pulse, pulse, 1);
  }
}

/**
 * Updates a voxel character rig's procedural animation cleanly each frame (zero allocations).
 */
export function animateVoxelCharacter(
  rig: VoxelCharacterRig,
  t: number,
  state: VoxelAnimState = 'idle',
  phaseOffset = 0
) {
  const s = t + phaseOffset;

  rig.bodyGroup.position.y = 0;
  rig.bodyGroup.rotation.set(0, 0, 0);
  rig.headGroup.rotation.set(0, 0, 0);
  rig.leftArm.rotation.set(0, 0, 0);
  rig.rightArm.rotation.set(0, 0, 0);
  rig.leftLeg.rotation.set(0, 0, 0);
  rig.rightLeg.rotation.set(0, 0, 0);

  if (state === 'celebrate') {
    const hop = Math.abs(Math.sin(s * 6.5)) * 0.28;
    rig.bodyGroup.position.y = hop;
    rig.bodyGroup.rotation.y = Math.sin(s * 3.2) * 0.35;
    rig.leftArm.rotation.z = -2.6 + Math.sin(s * 12) * 0.22;
    rig.rightArm.rotation.z = 2.6 - Math.sin(s * 12) * 0.22;
    rig.headGroup.rotation.z = Math.sin(s * 6.5) * 0.12;
  } else if (state === 'defeat') {
    rig.bodyGroup.position.y = -0.05;
    rig.bodyGroup.rotation.x = 0.18;
    rig.headGroup.rotation.x = 0.32;
    rig.headGroup.rotation.y = Math.sin(s * 1.8) * 0.2;
    rig.leftArm.rotation.x = 0.22;
    rig.rightArm.rotation.x = 0.22;
  } else if (state === 'action') {
    rig.bodyGroup.position.y = Math.abs(Math.sin(s * 5)) * 0.09;
    rig.rightArm.rotation.x = -1.1 + Math.sin(s * 9) * 0.45;
    rig.leftArm.rotation.x = 0.35;
    rig.headGroup.rotation.y = Math.sin(s * 3) * 0.14;
  } else if (state === 'walk') {
    const swing = Math.sin(s * 7.5) * 0.55;
    rig.bodyGroup.position.y = Math.abs(Math.sin(s * 7.5)) * 0.08;
    rig.bodyGroup.rotation.y = Math.sin(s * 7.5) * 0.06;
    rig.leftLeg.rotation.x = swing;
    rig.rightLeg.rotation.x = -swing;
    rig.leftArm.rotation.x = -swing * 0.85;
    rig.rightArm.rotation.x = swing * 0.85;
  } else {
    rig.bodyGroup.position.y = Math.sin(s * 2.4) * 0.038;
    rig.headGroup.rotation.y = Math.sin(s * 1.4) * 0.14;
    rig.headGroup.rotation.x = Math.sin(s * 2.4) * 0.03;
    rig.leftArm.rotation.z = -0.09 - Math.sin(s * 2.4) * 0.05;
    rig.rightArm.rotation.z = 0.09 + Math.sin(s * 2.4) * 0.05;
  }

  const coreMat = rig.chestCore.material as THREE.MeshStandardMaterial;
  if (coreMat && typeof coreMat.emissiveIntensity === 'number') {
    coreMat.emissiveIntensity = 1.15 + Math.sin(s * 4.2) * 0.35;
  }
}

/**
 * Animates a voxel rig inside the 3D walking lobby (supports smooth walk blending, wave/emote timers, and speaking ring).
 */
export function animateVoxelLobbyCharacter(
  rig: VoxelCharacterRig,
  dt: number,
  elapsed: number,
  moveIntensity: number,
  isSpeaking: boolean
) {
  if (rig.waveTimer > 0) {
    rig.waveTimer = Math.max(0, rig.waveTimer - dt);
  }
  if (rig.emoteTimer > 0) {
    rig.emoteTimer = Math.max(0, rig.emoteTimer - dt);
    if (rig.emoteTimer <= 0 && rig.badgeCanvas && rig.badgeTexture && rig.badgeState) {
      rig.emoteLabel = '';
      drawBadgeCanvas(rig.badgeCanvas, rig.badgeState);
      rig.badgeTexture.needsUpdate = true;
    }
  }

  const state: VoxelAnimState =
    moveIntensity > 0.08 ? 'walk' : rig.waveTimer > 0 ? 'celebrate' : 'idle';
  animateVoxelCharacter(rig, elapsed, state, rig.phaseOffset);
  setVoxelCharacterSpeaking(rig, isSpeaking, elapsed);
}

/**
 * Recursively disposes all geometries, materials, textures, and InstancedMeshes in a Three.js Object3D tree.
 * Tracks disposed objects in a Set to avoid double-disposing shared geometries/materials safely.
 */
export function disposeObject3D(obj: THREE.Object3D) {
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();
  const seenTex = new Set<THREE.Texture>();

  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry && !seenGeos.has(mesh.geometry)) {
      seenGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    if ((child as THREE.InstancedMesh).isInstancedMesh) {
      try {
        (child as THREE.InstancedMesh).dispose();
      } catch {
        // ignore
      }
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m || seenMats.has(m)) continue;
        seenMats.add(m);
        const std = m as THREE.MeshStandardMaterial;
        const maps = [
          std.map,
          std.emissiveMap,
          std.roughnessMap,
          std.normalMap,
          std.metalnessMap,
          std.alphaMap,
          std.aoMap,
        ];
        for (const tex of maps) {
          if (tex && !seenTex.has(tex)) {
            seenTex.add(tex);
            tex.dispose();
          }
        }
        m.dispose();
      }
    }
  });
}
