import * as THREE from 'three';
import type { GraphicsQualityTier } from '../../lib/graphicsSettings';
import { playTabletopCollision, startRoomAmbience } from '../../lib/sound';
import type { LudoColor, LudoStateView } from '../../components/games/LudoRoyaleBoard';
import { createTabletopEngine } from './tabletopCore';
import {
  createContactShadowDisc,
  createNightCityWindowTexture,
} from './tabletopMaterials';

export interface LudoTabletopMountOptions {
  container: HTMLElement;
  qualityTier: GraphicsQualityTier;
  onSelectToken: (tokenIndex: number) => void;
  onTapDice: () => void;
  onContextLost: () => void;
  onQualityDowngraded?: (nextTier: GraphicsQualityTier) => void;
}

export interface LudoTabletopController {
  syncState: (ludo: LudoStateView, myUid: string, isMyTurn: boolean) => void;
  setQualityTier: (tier: GraphicsQualityTier) => void;
  dispose: () => void;
}

// Standard 52-square clockwise path matching server LUDO_START_OFFSETS (0, 13, 26, 39)
const OUTER_PATH: [number, number][] = [
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7], [0, 8],
  [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14], [8, 14],
  [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7], [14, 6],
  [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0], [6, 0],
];

const START_OFFSET: Record<LudoColor, number> = {
  red: 0,
  blue: 13,
  green: 26,
  yellow: 39,
};

const HOME_COLUMNS: Record<LudoColor, [number, number][]> = {
  red: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5], [7, 6]],
  blue: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7], [6, 7]],
  green: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9], [7, 8]],
  yellow: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7], [8, 7]],
};

const YARD_SLOTS: Record<LudoColor, [number, number][]> = {
  red: [[1.9, 1.9], [1.9, 4.1], [4.1, 1.9], [4.1, 4.1]],
  blue: [[1.9, 10.9], [1.9, 13.1], [4.1, 10.9], [4.1, 13.1]],
  green: [[10.9, 10.9], [10.9, 13.1], [13.1, 10.9], [13.1, 13.1]],
  yellow: [[10.9, 1.9], [10.9, 4.1], [13.1, 1.9], [13.1, 4.1]],
};

const HOME_FINISH: Record<LudoColor, [number, number]> = {
  red: [7.0, 6.35],
  blue: [6.35, 7.0],
  green: [7.0, 7.65],
  yellow: [7.65, 7.0],
};

const PAWN_COLORS: Record<LudoColor, { hex: string; emissive: string }> = {
  red: { hex: '#D62828', emissive: '#590D0D' },
  blue: { hex: '#1D63DC', emissive: '#0B2863' },
  green: { hex: '#16964B', emissive: '#093D1E' },
  yellow: { hex: '#EAB308', emissive: '#5C4104' },
};

const BOARD_WORLD_SIZE = 4.6;
const CELL_SIZE = BOARD_WORLD_SIZE / 15;
const BOARD_SURFACE_Y = 0.12;

function gridToWorld(row: number, col: number): [number, number] {
  const x = (col - 7) * CELL_SIZE;
  const z = (row - 7) * CELL_SIZE;
  return [x, z];
}

function resolveTokenWorldPos(
  color: LudoColor,
  tokenIndex: number,
  pos: number
): [number, number] {
  if (pos < 0) {
    const [r, c] = YARD_SLOTS[color][tokenIndex % 4];
    return gridToWorld(r, c);
  }
  if (pos >= 56) {
    const [r, c] = HOME_FINISH[color];
    const spread = (tokenIndex - 1.5) * 0.065;
    const [wx, wz] = gridToWorld(r, c);
    return [wx + spread, wz + (tokenIndex % 2 === 0 ? -0.04 : 0.04)];
  }
  if (pos >= 51) {
    const idx = Math.min(5, pos - 51);
    const [r, c] = HOME_COLUMNS[color][idx];
    return gridToWorld(r, c);
  }
  const trackIdx = (START_OFFSET[color] + pos) % 52;
  const [r, c] = OUTER_PATH[trackIdx];
  return gridToWorld(r, c);
}

function createLudoBoardTexture(maxTextureSize: number): THREE.CanvasTexture {
  const size = Math.min(1024, Math.max(512, maxTextureSize));
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cell = size / 15;

  // Warm polished maple & cream base
  ctx.fillStyle = '#F7EFE1';
  ctx.fillRect(0, 0, size, size);

  // Subtle wood grain lines across ivory board
  for (let i = 0; i < 90; i++) {
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(130, 92, 52, 0.05)' : 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, (i / 90) * size);
    ctx.lineTo(size, (i / 90) * size + Math.sin(i) * 4);
    ctx.stroke();
  }

  // Grid cells
  ctx.strokeStyle = 'rgba(116, 86, 54, 0.42)';
  ctx.lineWidth = Math.max(1.2, size / 520);
  for (let r = 0; r < 15; r++) {
    for (let c = 0; c < 15; c++) {
      ctx.strokeRect(c * cell, r * cell, cell, cell);
    }
  }

  // Colored home lanes & start squares
  const drawCellFill = (r: number, c: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.fillRect(c * cell + 1, r * cell + 1, cell - 2, cell - 2);
  };
  for (let i = 1; i <= 5; i++) {
    drawCellFill(7, i, '#E04747');
    drawCellFill(i, 7, '#2F74E0');
    drawCellFill(7, 14 - i, '#21A459');
    drawCellFill(14 - i, 7, '#E8B722');
  }
  drawCellFill(6, 1, '#C82525');
  drawCellFill(1, 8, '#1D5CC2');
  drawCellFill(8, 13, '#178345');
  drawCellFill(13, 6, '#CC9B10');

  // Star safe tiles
  const starCoords: [number, number][] = [
    [6, 1], [2, 6], [1, 8], [6, 12], [8, 13], [12, 8], [13, 6], [8, 2],
  ];
  for (const [r, c] of starCoords) {
    const cx = (c + 0.5) * cell;
    const cy = (r + 0.5) * cell;
    ctx.fillStyle = 'rgba(218, 165, 58, 0.92)';
    ctx.beginPath();
    for (let p = 0; p < 10; p++) {
      const ang = (p * Math.PI) / 5 - Math.PI / 2;
      const rad = p % 2 === 0 ? cell * 0.34 : cell * 0.15;
      if (p === 0) ctx.moveTo(cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad);
      else ctx.lineTo(cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad);
    }
    ctx.closePath();
    ctx.fill();
  }

  // 4 Corner Yards with brass trim & circular resting pads
  const yards: { r: number; c: number; fill: string; trim: string; slots: [number, number][] }[] = [
    { r: 0, c: 0, fill: '#B81D24', trim: '#E4B853', slots: YARD_SLOTS.red },
    { r: 0, c: 9, fill: '#194FB0', trim: '#E4B853', slots: YARD_SLOTS.blue },
    { r: 9, c: 9, fill: '#137A3E', trim: '#E4B853', slots: YARD_SLOTS.green },
    { r: 9, c: 0, fill: '#C2910E', trim: '#F4D57A', slots: YARD_SLOTS.yellow },
  ];
  for (const y of yards) {
    const x0 = y.c * cell;
    const y0 = y.r * cell;
    const w = 6 * cell;
    ctx.fillStyle = y.fill;
    ctx.fillRect(x0, y0, w, w);

    ctx.strokeStyle = y.trim;
    ctx.lineWidth = cell * 0.14;
    ctx.strokeRect(x0 + cell * 0.25, y0 + cell * 0.25, w - cell * 0.5, w - cell * 0.5);

    ctx.fillStyle = '#FBF6EC';
    ctx.fillRect(x0 + cell * 0.85, y0 + cell * 0.85, w - cell * 1.7, w - cell * 1.7);

    for (const [sr, sc] of y.slots) {
      const cx = (sc + 0.5) * cell;
      const cy = (sr + 0.5) * cell;
      ctx.beginPath();
      ctx.arc(cx, cy, cell * 0.62, 0, Math.PI * 2);
      ctx.fillStyle = y.fill;
      ctx.fill();
      ctx.lineWidth = cell * 0.08;
      ctx.strokeStyle = y.trim;
      ctx.stroke();
    }
  }

  // Center home triangles
  const cx = 7.5 * cell;
  const cy = 7.5 * cell;
  const tris: { pts: [number, number][]; fill: string }[] = [
    { pts: [[6 * cell, 6 * cell], [6 * cell, 9 * cell], [cx, cy]], fill: '#C82525' },
    { pts: [[6 * cell, 6 * cell], [9 * cell, 6 * cell], [cx, cy]], fill: '#1D5CC2' },
    { pts: [[9 * cell, 6 * cell], [9 * cell, 9 * cell], [cx, cy]], fill: '#178345' },
    { pts: [[6 * cell, 9 * cell], [9 * cell, 9 * cell], [cx, cy]], fill: '#CC9B10' },
  ];
  for (const t of tris) {
    ctx.beginPath();
    ctx.moveTo(t.pts[0][0], t.pts[0][1]);
    ctx.lineTo(t.pts[1][0], t.pts[1][1]);
    ctx.lineTo(t.pts[2][0], t.pts[2][1]);
    ctx.closePath();
    ctx.fillStyle = t.fill;
    ctx.fill();
    ctx.strokeStyle = '#DFB14B';
    ctx.lineWidth = cell * 0.08;
    ctx.stroke();
  }

  // Brass medallion in center
  ctx.beginPath();
  ctx.arc(cx, cy, cell * 0.44, 0, Math.PI * 2);
  ctx.fillStyle = '#DFB14B';
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDiceFaceTexture(value: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Warm ivory dice face with recessed rounded bevel border
  ctx.fillStyle = '#F7F1E3';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#D5C7AE';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, size - 8, size - 8);

  const pips: Record<number, [number, number][]> = {
    1: [[64, 64]],
    2: [[34, 34], [94, 94]],
    3: [[32, 32], [64, 64], [96, 96]],
    4: [[34, 34], [94, 34], [34, 94], [94, 94]],
    5: [[32, 32], [96, 32], [64, 64], [32, 96], [96, 96]],
    6: [[34, 28], [94, 28], [34, 64], [94, 64], [34, 100], [94, 100]],
  };
  for (const [px, py] of pips[value] || pips[1]) {
    ctx.beginPath();
    ctx.arc(px, py, value === 1 ? 14 : 10.5, 0, Math.PI * 2);
    ctx.fillStyle = value === 1 ? '#B91C1C' : '#1E1B18';
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildPawnGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.11, 0.0),
    new THREE.Vector2(0.115, 0.025),
    new THREE.Vector2(0.095, 0.055),
    new THREE.Vector2(0.062, 0.13),
    new THREE.Vector2(0.044, 0.21),
    new THREE.Vector2(0.064, 0.24),
    new THREE.Vector2(0.045, 0.27),
    new THREE.Vector2(0.082, 0.32),
    new THREE.Vector2(0.072, 0.375),
    new THREE.Vector2(0.03, 0.405),
    new THREE.Vector2(0.0, 0.41),
  ];
  return new THREE.LatheGeometry(pts, 20);
}

// BoxGeometry material index order: [+x (3), -x (4), +y (1), -y (6), +z (2), -z (5)]
const DICE_VALUE_ROTATIONS: Record<number, [number, number, number]> = {
  1: [0, 0, 0],
  6: [Math.PI, 0, 0],
  2: [-Math.PI / 2, 0, 0],
  5: [Math.PI / 2, 0, 0],
  3: [0, 0, Math.PI / 2],
  4: [0, 0, -Math.PI / 2],
};

interface PawnRuntime {
  key: string;
  uid: string;
  color: LudoColor;
  tokenIndex: number;
  group: THREE.Group;
  ring: THREE.Mesh;
  curX: number;
  curZ: number;
  targetX: number;
  targetZ: number;
  startX: number;
  startZ: number;
  hopT: number;
  isMovable: boolean;
}

/**
 * Realistic 3D Ludo Royale tabletop scene:
 * - Polished wooden board with brass inlay on a walnut table in a luxury lounge
 *   (bookshelf, warm floor lamp, night city-lights window).
 * - Glossy beveled turned pawns with contact shadows & glowing movable rings.
 * - Real bouncing 3D ivory dice with bounce sound.
 */
export function mountLudoTabletop(options: LudoTabletopMountOptions): LudoTabletopController {
  const engine = createTabletopEngine({
    container: options.container,
    sceneTag: 'tabletop_ludo_royale',
    qualityTier: options.qualityTier,
    bgColor: '#0E0B0E',
    fogDensity: 0.032,
    tableSurfaceY: BOARD_SURFACE_Y,
    cameraPos: [0, 6.25, 4.95],
    cameraTarget: [0, 0.05, 0.22],
    fov: 38,
    spotColor: '#FFF0D4',
    spotIntensity: 78,
    spotPos: [0.8, 8.2, 1.5],
    warmFillColor: '#FDBA74',
    warmFillPos: [-5.4, 3.8, -2.5],
    hemiSky: '#C4D9FF',
    hemiGround: '#2D1A10',
    onContextLost: options.onContextLost,
    onQualityDowngraded: options.onQualityDowngraded,
  });

  const { scene, materials, enableShadows, maxTextureSize, maxAnisotropy } = engine.ctx;
  const stopAmbience = startRoomAmbience('ludo_royale');

  // --- LUXURY LOUNGE INTERIOR ---
  const floorMat = new THREE.MeshStandardMaterial({
    map: materials.woodDark.map,
    roughness: 0.55,
    metalness: 0.04,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(28, 28), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -2.6;
  scene.add(floor);

  const wallMat = new THREE.MeshStandardMaterial({ color: '#1B161C', roughness: 0.84 });
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(24, 12), wallMat);
  backWall.position.set(0, 3.0, -7.2);
  scene.add(backWall);

  // Night city-lights window on right back wall
  const windowTex = createNightCityWindowTexture(maxTextureSize);
  const windowGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(4.4, 5.2),
    new THREE.MeshBasicMaterial({ map: windowTex })
  );
  windowGlass.position.set(4.1, 2.35, -7.12);
  scene.add(windowGlass);

  // Window mullions & walnut frame
  const winFrame = new THREE.Group();
  const barH = new THREE.BoxGeometry(4.65, 0.14, 0.16);
  const barV = new THREE.BoxGeometry(0.14, 5.4, 0.16);
  for (const y of [-2.65, 0, 2.65]) {
    const b = new THREE.Mesh(barH, materials.woodDark);
    b.position.set(4.1, 2.35 + y, -7.06);
    winFrame.add(b);
  }
  for (const x of [-2.25, 0, 2.25]) {
    const b = new THREE.Mesh(barV, materials.woodDark);
    b.position.set(4.1 + x, 2.35, -7.06);
    winFrame.add(b);
  }
  scene.add(winFrame);

  // Luxury walnut bookshelf on left back wall
  const shelfGroup = new THREE.Group();
  shelfGroup.position.set(-4.3, 1.4, -6.75);
  const shelfBack = new THREE.Mesh(new THREE.BoxGeometry(3.2, 6.2, 0.55), materials.woodDark);
  shelfGroup.add(shelfBack);
  const bookPalette = ['#7F1D1D', '#1E3A8A', '#14532D', '#92400E', '#4C1D95', '#334155'];
  for (let row = 0; row < 4; row++) {
    const sy = -1.6 + row * 1.15;
    const plank = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.08, 0.62), materials.woodDark);
    plank.position.set(0, sy, 0.05);
    shelfGroup.add(plank);
    for (let b = 0; b < 9; b++) {
      const bh = 0.58 + ((row * 5 + b) % 4) * 0.09;
      const book = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, bh, 0.42),
        new THREE.MeshStandardMaterial({
          color: bookPalette[(row * 3 + b) % bookPalette.length],
          roughness: 0.72,
        })
      );
      book.position.set(-1.18 + b * 0.29, sy + 0.04 + bh * 0.5, 0.08);
      shelfGroup.add(book);
    }
  }
  scene.add(shelfGroup);

  // Warm brass floor lamp beside bookshelf (blooms softly on High)
  const lampGroup = new THREE.Group();
  lampGroup.position.set(-1.9, -2.6, -5.6);
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.52, 0.12, 18), materials.brass);
  lampBase.position.y = 0.06;
  const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 5.2, 12), materials.brass);
  lampStem.position.y = 2.6;
  const lampShade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.72, 0.85, 20, 1, true),
    new THREE.MeshStandardMaterial({
      color: '#FFF1CE',
      emissive: '#FFB85C',
      emissiveIntensity: 1.55,
      side: THREE.DoubleSide,
      roughness: 0.6,
    })
  );
  lampShade.position.y = 5.1;
  lampGroup.add(lampBase, lampStem, lampShade);
  scene.add(lampGroup);

  // --- WALNUT TABLE & POLISHED BRASS-INLAY LUDO BOARD ---
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.34, 6.2), materials.woodDark);
  tableTop.position.set(0, -0.17, 0);
  tableTop.receiveShadow = enableShadows;
  scene.add(tableTop);

  // Brass corner table trim accents
  for (const [cx, cz] of [[-4.06, -3.06], [4.06, -3.06], [-4.06, 3.06], [4.06, 3.06]]) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.36, 0.24), materials.brass);
    cap.position.set(cx, -0.17, cz);
    scene.add(cap);
  }

  // Board plinth with brass inlay rim
  const boardFrame = new THREE.Mesh(
    new THREE.BoxGeometry(BOARD_WORLD_SIZE + 0.42, 0.12, BOARD_WORLD_SIZE + 0.42),
    materials.woodDark
  );
  boardFrame.position.set(0, 0.06, 0);
  boardFrame.receiveShadow = enableShadows;
  scene.add(boardFrame);

  const brassInlay = new THREE.Mesh(
    new THREE.BoxGeometry(BOARD_WORLD_SIZE + 0.14, 0.126, BOARD_WORLD_SIZE + 0.14),
    materials.brass
  );
  brassInlay.position.set(0, 0.061, 0);
  scene.add(brassInlay);

  const boardTex = createLudoBoardTexture(maxTextureSize);
  boardTex.anisotropy = Math.min(8, maxAnisotropy);
  const boardPlayfield = new THREE.Mesh(
    new THREE.PlaneGeometry(BOARD_WORLD_SIZE, BOARD_WORLD_SIZE),
    new THREE.MeshPhysicalMaterial({
      map: boardTex,
      roughness: 0.24,
      metalness: 0.04,
      clearcoat: 0.65,
      clearcoatRoughness: 0.16,
    })
  );
  boardPlayfield.rotation.x = -Math.PI / 2;
  boardPlayfield.position.y = BOARD_SURFACE_Y + 0.008;
  boardPlayfield.receiveShadow = enableShadows;
  scene.add(boardPlayfield);

  // --- BOUNCING 3D IVORY DICE ---
  const diceFaces = [3, 4, 1, 6, 2, 5].map((val) => {
    const tex = createDiceFaceTexture(val);
    return new THREE.MeshPhysicalMaterial({
      map: tex,
      roughness: 0.18,
      metalness: 0.02,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    });
  });
  const diceSize = 0.44;
  const diceMesh = new THREE.Mesh(new THREE.BoxGeometry(diceSize, diceSize, diceSize), diceFaces);
  diceMesh.castShadow = enableShadows;
  const diceRestPos = new THREE.Vector3(3.05, BOARD_SURFACE_Y + diceSize * 0.5, 0.25);
  diceMesh.position.copy(diceRestPos);
  scene.add(diceMesh);

  const diceShadow = createContactShadowDisc(materials.contactShadowTex, 0.3, 0.52);
  diceShadow.position.set(diceRestPos.x, 0.012, diceRestPos.z);
  scene.add(diceShadow);

  const diceHalo = new THREE.Mesh(
    new THREE.RingGeometry(0.36, 0.46, 28),
    new THREE.MeshBasicMaterial({
      color: '#F5C542',
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
    })
  );
  diceHalo.rotation.x = -Math.PI / 2;
  diceHalo.position.set(diceRestPos.x, 0.016, diceRestPos.z);
  scene.add(diceHalo);

  // --- PAWNS POOL ---
  const pawnGeo = buildPawnGeometry();
  const collarGeo = new THREE.TorusGeometry(0.068, 0.015, 8, 18);
  const ringGeo = new THREE.RingGeometry(0.14, 0.21, 24);
  const pawns = new Map<string, PawnRuntime>();
  const pawnsGroup = new THREE.Group();
  scene.add(pawnsGroup);

  function ensurePawn(uid: string, color: LudoColor, tokenIndex: number): PawnRuntime {
    const key = `${uid}:${tokenIndex}`;
    const existing = pawns.get(key);
    if (existing) return existing;

    const g = new THREE.Group();
    const spec = PAWN_COLORS[color];
    const mat = new THREE.MeshPhysicalMaterial({
      color: spec.hex,
      emissive: spec.emissive,
      emissiveIntensity: 0.15,
      roughness: 0.18,
      metalness: 0.08,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
    });
    const body = new THREE.Mesh(pawnGeo, mat);
    body.castShadow = enableShadows;
    g.add(body);

    const collar = new THREE.Mesh(collarGeo, materials.brass);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.22;
    g.add(collar);

    const shadow = createContactShadowDisc(materials.contactShadowTex, 0.14, 0.62);
    g.add(shadow);

    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: '#FFE07D',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.015;
    g.add(ring);

    const [wx, wz] = resolveTokenWorldPos(color, tokenIndex, -1);
    g.position.set(wx, BOARD_SURFACE_Y + 0.008, wz);
    pawnsGroup.add(g);

    const rt: PawnRuntime = {
      key,
      uid,
      color,
      tokenIndex,
      group: g,
      ring,
      curX: wx,
      curZ: wz,
      targetX: wx,
      targetZ: wz,
      startX: wx,
      startZ: wz,
      hopT: 1,
      isMovable: false,
    };
    pawns.set(key, rt);
    return rt;
  }

  // Dice physics animation state
  let lastRollCount = -1;
  let lastMoveSeq = -1;
  let diceAnimT = 1;
  let diceTargetVal = 1;
  let diceBouncesPlayed = 0;
  let canTapDiceNow = false;
  let activeMyUid = '';

  // Pointer tap raycasting onto table plane for direct pawn tap & dice tap
  const hitPoint = new THREE.Vector3();
  const handlePointerDown = (e: PointerEvent) => {
    if (!engine.ctx.raycastTablePlane(e.clientX, e.clientY, hitPoint)) return;

    // 1. Check if player tapped a movable pawn
    let bestPawn: PawnRuntime | null = null;
    let bestDist = 0.38;
    for (const p of pawns.values()) {
      if (!p.isMovable || p.uid !== activeMyUid) continue;
      const d = Math.hypot(hitPoint.x - p.curX, hitPoint.z - p.curZ);
      if (d < bestDist) {
        bestDist = d;
        bestPawn = p;
      }
    }
    if (bestPawn) {
      options.onSelectToken(bestPawn.tokenIndex);
      return;
    }

    // 2. Check if player tapped the dice tray
    if (canTapDiceNow) {
      const distDice = Math.hypot(hitPoint.x - diceRestPos.x, hitPoint.z - diceRestPos.z);
      if (distDice < 0.72) {
        options.onTapDice();
      }
    }
  };
  engine.ctx.renderer.domElement.addEventListener('pointerdown', handlePointerDown);

  engine.startLoop((dt, elapsed) => {
    // Animate pawns smoothly hopping along parabolic arcs
    for (const p of pawns.values()) {
      if (p.hopT < 1) {
        p.hopT = Math.min(1, p.hopT + dt * 3.1);
        const ease = 1 - Math.pow(1 - p.hopT, 3);
        p.curX = THREE.MathUtils.lerp(p.startX, p.targetX, ease);
        p.curZ = THREE.MathUtils.lerp(p.startZ, p.targetZ, ease);
        const arcY = Math.sin(p.hopT * Math.PI) * 0.42;
        p.group.position.set(p.curX, BOARD_SURFACE_Y + 0.008 + arcY, p.curZ);
      } else {
        const hover = p.isMovable ? Math.abs(Math.sin(elapsed * 5.2)) * 0.09 : 0;
        p.group.position.set(p.curX, BOARD_SURFACE_Y + 0.008 + hover, p.curZ);
      }

      const ringMat = p.ring.material as THREE.MeshBasicMaterial;
      if (p.isMovable) {
        ringMat.opacity = 0.55 + Math.sin(elapsed * 6.0) * 0.35;
        const sc = 1.0 + Math.sin(elapsed * 5.5) * 0.14;
        p.ring.scale.set(sc, sc, 1);
      } else {
        ringMat.opacity = 0;
      }
    }

    // Animate 3D bouncing ivory dice
    if (diceAnimT < 1) {
      diceAnimT = Math.min(1, diceAnimT + dt * 1.45);
      // 3 diminishing gravity bounces
      const bounceHeight =
        diceAnimT < 0.48
          ? Math.sin((diceAnimT / 0.48) * Math.PI) * 1.15
          : diceAnimT < 0.78
            ? Math.sin(((diceAnimT - 0.48) / 0.3) * Math.PI) * 0.44
            : Math.sin(((diceAnimT - 0.78) / 0.22) * Math.PI) * 0.14;

      if (diceAnimT >= 0.47 && diceBouncesPlayed < 1) {
        diceBouncesPlayed = 1;
        playTabletopCollision('dice_bounce', 0.9);
      } else if (diceAnimT >= 0.77 && diceBouncesPlayed < 2) {
        diceBouncesPlayed = 2;
        playTabletopCollision('dice_bounce', 0.55);
      } else if (diceAnimT >= 0.98 && diceBouncesPlayed < 3) {
        diceBouncesPlayed = 3;
        playTabletopCollision('dice_bounce', 0.3);
      }

      const [rx, ry, rz] = DICE_VALUE_ROTATIONS[diceTargetVal] || DICE_VALUE_ROTATIONS[1];
      const spinLeft = 1 - diceAnimT;
      diceMesh.rotation.set(
        rx + spinLeft * spinLeft * Math.PI * 6,
        ry + spinLeft * Math.PI * 4,
        rz + spinLeft * spinLeft * Math.PI * 4
      );
      diceMesh.position.set(
        diceRestPos.x - Math.sin(diceAnimT * Math.PI) * 0.45,
        diceRestPos.y + bounceHeight,
        diceRestPos.z + Math.sin(diceAnimT * Math.PI * 2) * 0.18
      );
      diceShadow.position.set(diceMesh.position.x, 0.012, diceMesh.position.z);
      const sScale = Math.max(0.45, 1 - bounceHeight * 0.45);
      diceShadow.scale.set(sScale, sScale, 1);
    } else {
      const [rx, ry, rz] = DICE_VALUE_ROTATIONS[diceTargetVal] || DICE_VALUE_ROTATIONS[1];
      diceMesh.rotation.set(rx, ry, rz);
      diceMesh.position.copy(diceRestPos);
      diceShadow.position.set(diceRestPos.x, 0.012, diceRestPos.z);
      diceShadow.scale.set(1, 1, 1);
    }

    const haloMat = diceHalo.material as THREE.MeshBasicMaterial;
    haloMat.opacity = canTapDiceNow ? 0.45 + Math.sin(elapsed * 5.2) * 0.35 : 0;
  });

  return {
    syncState(ludo, myUid, isMyTurn) {
      activeMyUid = myUid;
      canTapDiceNow = isMyTurn && ludo.phase === 'ROLL';

      // Trigger dice bounce animation on new server roll
      if (ludo.rollCount !== lastRollCount && ludo.diceValue) {
        const firstSync = lastRollCount === -1;
        lastRollCount = ludo.rollCount;
        diceTargetVal = ludo.diceValue;
        if (!firstSync) {
          diceAnimT = 0;
          diceBouncesPlayed = 0;
          playTabletopCollision('dice_bounce', 0.85);
        }
      }

      if (ludo.lastMove && ludo.lastMove.seq !== lastMoveSeq) {
        const firstSync = lastMoveSeq === -1;
        lastMoveSeq = ludo.lastMove.seq;
        if (!firstSync) {
          playTabletopCollision(
            ludo.lastMove.captured.length > 0 ? 'chess_capture' : 'wood_clack',
            0.75
          );
        }
      }

      // Sync all tokens & handle overlapping tiles with gentle radial spread
      const occupancy = new Map<string, number>();
      const movableSet = new Set(isMyTurn && ludo.phase === 'MOVE' ? ludo.movableTokenIndices : []);

      for (const [uid, tokenPositions] of Object.entries(ludo.tokensByUid)) {
        const color = ludo.colorsByUid[uid] || 'red';
        tokenPositions.forEach((pos, idx) => {
          const pawn = ensurePawn(uid, color, idx);
          let [tx, tz] = resolveTokenWorldPos(color, idx, pos);
          if (pos >= 0 && pos < 56) {
            const tileKey = `${Math.round(tx * 10)},${Math.round(tz * 10)}`;
            const count = occupancy.get(tileKey) || 0;
            occupancy.set(tileKey, count + 1);
            if (count > 0) {
              const ang = (count * Math.PI * 2) / 4;
              tx += Math.cos(ang) * 0.08;
              tz += Math.sin(ang) * 0.08;
            }
          }

          if (Math.hypot(tx - pawn.targetX, tz - pawn.targetZ) > 0.02) {
            pawn.startX = pawn.curX;
            pawn.startZ = pawn.curZ;
            pawn.targetX = tx;
            pawn.targetZ = tz;
            pawn.hopT = 0;
          }
          pawn.isMovable = uid === myUid && movableSet.has(idx);
        });
      }
    },
    setQualityTier(tier) {
      engine.setQualityTier(tier);
    },
    dispose() {
      stopAmbience();
      engine.ctx.renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      windowTex.dispose();
      boardTex.dispose();
      engine.dispose();
    },
  };
}
