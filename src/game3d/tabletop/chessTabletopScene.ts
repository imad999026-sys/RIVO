import * as THREE from 'three';
import type { GraphicsQualityTier } from '../../lib/graphicsSettings';
import { playTabletopCollision, startRoomAmbience } from '../../lib/sound';
import { createTabletopEngine } from './tabletopCore';
import {
  createContactShadowDisc,
  createNightCityWindowTexture,
} from './tabletopMaterials';

export interface ChessTabletopMountOptions {
  container: HTMLElement;
  qualityTier: GraphicsQualityTier;
  onTapBoardMove?: () => void;
  onContextLost: () => void;
  onQualityDowngraded?: (nextTier: GraphicsQualityTier) => void;
}

export interface ChessTabletopController {
  syncMoveCount: (movesCount: number, isMyTurn: boolean) => void;
  setQualityTier: (tier: GraphicsQualityTier) => void;
  dispose: () => void;
}

type PieceType = 'P' | 'R' | 'N' | 'B' | 'Q' | 'K';
type PieceSide = 'white' | 'black';

interface ChessPieceRuntime {
  id: string;
  type: PieceType;
  side: PieceSide;
  row: number;
  col: number;
  captured: boolean;
  group: THREE.Group;
  startX: number;
  startZ: number;
  targetX: number;
  targetZ: number;
  animT: number;
}

const BOARD_SIZE = 4.32;
const SQ = BOARD_SIZE / 8;
const BOARD_Y = 0.14;

function squareToWorld(row: number, col: number): [number, number] {
  return [(col - 3.5) * SQ, (row - 3.5) * SQ];
}

// Curated sequence of grandmaster opening & tactical moves to visually play out server turns
const SCRIPTED_MOVES: { from: [number, number]; to: [number, number] }[] = [
  { from: [6, 4], to: [4, 4] }, // e4
  { from: [1, 4], to: [3, 4] }, // e5
  { from: [7, 6], to: [5, 5] }, // Nf3
  { from: [0, 1], to: [2, 2] }, // Nc6
  { from: [7, 5], to: [4, 2] }, // Bc4
  { from: [0, 5], to: [3, 2] }, // Bc5
  { from: [6, 3], to: [5, 3] }, // d3
  { from: [0, 6], to: [2, 5] }, // Nf6
  { from: [7, 1], to: [5, 2] }, // Nc3
  { from: [1, 3], to: [2, 3] }, // d6
  { from: [7, 2], to: [3, 6] }, // Bg5
  { from: [1, 7], to: [2, 7] }, // h6
  { from: [3, 6], to: [2, 5] }, // Bxf6 (capture)
  { from: [0, 3], to: [2, 5] }, // Qxf6 (capture)
  { from: [5, 2], to: [3, 3] }, // Nd5
  { from: [2, 5], to: [1, 3] }, // Qd8
  { from: [6, 2], to: [5, 2] }, // c3
  { from: [3, 2], to: [2, 1] }, // Bb6
  { from: [7, 3], to: [5, 5] }, // Qf3
  { from: [2, 2], to: [4, 3] }, // Nd4
];

function createStauntonGeometry(type: PieceType): THREE.LatheGeometry {
  let pts: THREE.Vector2[];
  if (type === 'P') {
    pts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.155, 0),
      new THREE.Vector2(0.15, 0.045),
      new THREE.Vector2(0.115, 0.095),
      new THREE.Vector2(0.068, 0.24),
      new THREE.Vector2(0.092, 0.27),
      new THREE.Vector2(0.056, 0.3),
      new THREE.Vector2(0.098, 0.375),
      new THREE.Vector2(0.078, 0.44),
      new THREE.Vector2(0, 0.46),
    ];
  } else if (type === 'R') {
    pts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.18, 0),
      new THREE.Vector2(0.175, 0.06),
      new THREE.Vector2(0.135, 0.13),
      new THREE.Vector2(0.095, 0.36),
      new THREE.Vector2(0.145, 0.42),
      new THREE.Vector2(0.145, 0.54),
      new THREE.Vector2(0.095, 0.54),
      new THREE.Vector2(0.095, 0.48),
      new THREE.Vector2(0, 0.48),
    ];
  } else if (type === 'N') {
    pts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.178, 0),
      new THREE.Vector2(0.17, 0.06),
      new THREE.Vector2(0.128, 0.14),
      new THREE.Vector2(0.092, 0.34),
      new THREE.Vector2(0.125, 0.44),
      new THREE.Vector2(0.088, 0.54),
      new THREE.Vector2(0, 0.57),
    ];
  } else if (type === 'B') {
    pts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.178, 0),
      new THREE.Vector2(0.17, 0.06),
      new THREE.Vector2(0.125, 0.13),
      new THREE.Vector2(0.075, 0.36),
      new THREE.Vector2(0.112, 0.4),
      new THREE.Vector2(0.072, 0.44),
      new THREE.Vector2(0.11, 0.54),
      new THREE.Vector2(0.048, 0.65),
      new THREE.Vector2(0.032, 0.69),
      new THREE.Vector2(0, 0.7),
    ];
  } else if (type === 'Q') {
    pts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.195, 0),
      new THREE.Vector2(0.188, 0.065),
      new THREE.Vector2(0.138, 0.15),
      new THREE.Vector2(0.082, 0.44),
      new THREE.Vector2(0.135, 0.49),
      new THREE.Vector2(0.085, 0.54),
      new THREE.Vector2(0.148, 0.68),
      new THREE.Vector2(0.085, 0.72),
      new THREE.Vector2(0.046, 0.78),
      new THREE.Vector2(0, 0.8),
    ];
  } else {
    // King
    pts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.205, 0),
      new THREE.Vector2(0.195, 0.07),
      new THREE.Vector2(0.145, 0.16),
      new THREE.Vector2(0.088, 0.48),
      new THREE.Vector2(0.145, 0.54),
      new THREE.Vector2(0.095, 0.59),
      new THREE.Vector2(0.142, 0.74),
      new THREE.Vector2(0.075, 0.81),
      new THREE.Vector2(0, 0.83),
    ];
  }
  return new THREE.LatheGeometry(pts, 20);
}

function createGlobeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#D9C29C';
  ctx.fillRect(0, 0, 256, 128);
  // Antique sepia continents
  ctx.fillStyle = '#8C6E48';
  ctx.beginPath();
  ctx.ellipse(62, 56, 26, 32, 0.25, 0, Math.PI * 2);
  ctx.ellipse(142, 48, 34, 22, -0.2, 0, Math.PI * 2);
  ctx.ellipse(165, 86, 24, 18, 0.3, 0, Math.PI * 2);
  ctx.ellipse(216, 78, 18, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(65,45,25,0.35)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 128);
    ctx.stroke();
  }
  for (let y = 0; y <= 128; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Realistic 3D Chess Duel tabletop scene:
 * - Wood-paneled library with leather chairs, antique brass globe, bookshelves, and night window.
 * - Marble & walnut inlaid 8x8 wooden board with brass perimeter trim.
 * - Complete 32-piece turned Staunton chess set (`LatheGeometry`) with contact shadows & lifted-arc moves.
 */
export function mountChessTabletop(options: ChessTabletopMountOptions): ChessTabletopController {
  const engine = createTabletopEngine({
    container: options.container,
    sceneTag: 'tabletop_chess_duel',
    qualityTier: options.qualityTier,
    bgColor: '#0E0B09',
    fogDensity: 0.034,
    tableSurfaceY: BOARD_Y,
    cameraPos: [0, 5.95, 4.95],
    cameraTarget: [0, 0.14, 0.18],
    fov: 38,
    spotColor: '#FFF1D6',
    spotIntensity: 84,
    spotPos: [1.1, 8.2, 1.8],
    warmFillColor: '#F59E0B',
    warmFillPos: [-5.0, 3.6, -2.5],
    hemiSky: '#B8D0F5',
    hemiGround: '#24150D',
    onContextLost: options.onContextLost,
    onQualityDowngraded: options.onQualityDowngraded,
  });

  const { scene, materials, enableShadows, maxTextureSize } = engine.ctx;
  const stopAmbience = startRoomAmbience('chess_duel');

  // --- LIBRARY INTERIOR (BOOKS, LEATHER CHAIRS, ANTIQUE GLOBE, WINDOW) ---
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(28, 28),
    new THREE.MeshStandardMaterial({ color: '#1F140E', roughness: 0.7 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -2.5;
  scene.add(floor);

  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 12),
    new THREE.MeshStandardMaterial({ color: '#1A130F', roughness: 0.85 })
  );
  wall.position.set(0, 3.0, -7.2);
  scene.add(wall);

  // Mullioned night window centered behind the table
  const winTex = createNightCityWindowTexture(maxTextureSize);
  const windowPane = new THREE.Mesh(
    new THREE.PlaneGeometry(3.8, 4.8),
    new THREE.MeshBasicMaterial({ map: winTex })
  );
  windowPane.position.set(0, 2.5, -7.12);
  scene.add(windowPane);
  for (const x of [-1.9, 0, 1.9]) {
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.12, 4.9, 0.14), materials.woodDark);
    mullion.position.set(x, 2.5, -7.06);
    scene.add(mullion);
  }
  for (const y of [0.1, 2.5, 4.9]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(3.92, 0.12, 0.14), materials.woodDark);
    rail.position.set(0, y, -7.06);
    scene.add(rail);
  }

  // Tufted leather armchairs flanking the library
  const buildLeatherChair = (x: number, z: number, rotY: number) => {
    const g = new THREE.Group();
    g.position.set(x, -1.65, z);
    g.rotation.y = rotY;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.45, 1.5), materials.leatherDark);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.85, 0.42), materials.leatherDark);
    back.position.set(0, 0.95, -0.58);
    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.85, 1.48), materials.leatherDark);
    armL.position.set(-0.76, 0.35, 0);
    const armR = armL.clone();
    armR.position.x = 0.76;
    g.add(seat, back, armL, armR);
    scene.add(g);
  };
  buildLeatherChair(-4.5, -3.6, 0.55);
  buildLeatherChair(4.5, -3.6, -0.55);

  // Antique brass-mounted globe on wooden pedestal (back-right)
  const globeGroup = new THREE.Group();
  globeGroup.position.set(3.9, -0.2, -5.6);
  const globeStand = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.46, 2.3, 14), materials.woodDark);
  globeStand.position.y = -1.15;
  const globeTex = createGlobeTexture();
  const globeSphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.58, 22, 16),
    new THREE.MeshPhysicalMaterial({
      map: globeTex,
      roughness: 0.34,
      clearcoat: 0.55,
    })
  );
  globeSphere.position.y = 0.55;
  globeSphere.rotation.z = 0.38;
  const meridianRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.65, 0.032, 8, 28),
    materials.brass
  );
  meridianRing.position.y = 0.55;
  meridianRing.rotation.y = 0.4;
  globeGroup.add(globeStand, globeSphere, meridianRing);
  scene.add(globeGroup);

  // Banker's warm desk lamp on back-left (blooms softly on High)
  const deskLamp = new THREE.Group();
  deskLamp.position.set(-3.55, 0.0, -2.4);
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, 0.1, 14), materials.brass);
  const lampNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 1.05, 10), materials.brass);
  lampNeck.position.y = 0.52;
  const lampGlow = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.24, 0.55, 12),
    new THREE.MeshStandardMaterial({
      color: '#D1FAE5',
      emissive: '#34D399',
      emissiveIntensity: 1.5,
      roughness: 0.3,
    })
  );
  lampGlow.rotation.z = Math.PI / 2;
  lampGlow.position.set(0.14, 1.08, 0);
  deskLamp.add(lampBase, lampNeck, lampGlow);
  scene.add(deskLamp);

  // --- CARVED WALNUT TABLE & INLAID MARBLE/WOOD 8x8 CHESSBOARD ---
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.36, 5.8), materials.woodDark);
  tableTop.position.set(0, -0.18, 0);
  tableTop.receiveShadow = enableShadows;
  scene.add(tableTop);

  const boardBorder = new THREE.Mesh(
    new THREE.BoxGeometry(BOARD_SIZE + 0.44, BOARD_Y, BOARD_SIZE + 0.44),
    materials.woodDark
  );
  boardBorder.position.set(0, BOARD_Y * 0.5, 0);
  boardBorder.receiveShadow = enableShadows;
  scene.add(boardBorder);

  const brassTrim = new THREE.Mesh(
    new THREE.BoxGeometry(BOARD_SIZE + 0.1, BOARD_Y + 0.008, BOARD_SIZE + 0.1),
    materials.brass
  );
  brassTrim.position.set(0, BOARD_Y * 0.5, 0);
  scene.add(brassTrim);

  // 64 inlaid squares (InstancedMesh: 32 cream marble + 32 polished walnut)
  const sqGeo = new THREE.BoxGeometry(SQ, 0.02, SQ);
  const lightSquares = new THREE.InstancedMesh(sqGeo, materials.marble, 32);
  const darkSquares = new THREE.InstancedMesh(sqGeo, materials.woodDark, 32);
  lightSquares.receiveShadow = enableShadows;
  darkSquares.receiveShadow = enableShadows;

  const dummy = new THREE.Object3D();
  let lIdx = 0;
  let dIdx = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const [wx, wz] = squareToWorld(r, c);
      dummy.position.set(wx, BOARD_Y + 0.006, wz);
      dummy.updateMatrix();
      if ((r + c) % 2 === 0) {
        lightSquares.setMatrixAt(lIdx++, dummy.matrix);
      } else {
        darkSquares.setMatrixAt(dIdx++, dummy.matrix);
      }
    }
  }
  lightSquares.instanceMatrix.needsUpdate = true;
  darkSquares.instanceMatrix.needsUpdate = true;
  scene.add(lightSquares, darkSquares);

  // --- 32 TURNED STAUNTON PIECES (LatheGeometry) ---
  const stauntonGeos: Record<PieceType, THREE.LatheGeometry> = {
    P: createStauntonGeometry('P'),
    R: createStauntonGeometry('R'),
    N: createStauntonGeometry('N'),
    B: createStauntonGeometry('B'),
    Q: createStauntonGeometry('Q'),
    K: createStauntonGeometry('K'),
  };

  const whitePieceMat = new THREE.MeshPhysicalMaterial({
    color: '#F3E5C8',
    roughness: 0.22,
    metalness: 0.02,
    clearcoat: 0.78,
    clearcoatRoughness: 0.14,
  });
  const blackPieceMat = new THREE.MeshPhysicalMaterial({
    color: '#2B1B14',
    roughness: 0.24,
    metalness: 0.06,
    clearcoat: 0.82,
    clearcoatRoughness: 0.14,
  });

  const pieces: ChessPieceRuntime[] = [];
  const backRank: PieceType[] = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];

  const spawnPiece = (type: PieceType, side: PieceSide, row: number, col: number) => {
    const g = new THREE.Group();
    const mat = side === 'white' ? whitePieceMat : blackPieceMat;
    const body = new THREE.Mesh(stauntonGeos[type], mat);
    body.castShadow = enableShadows;
    g.add(body);

    // Architectural details for King cross & Knight muzzle silhouette
    if (type === 'K') {
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.14, 0.036), mat);
      vBar.position.y = 0.89;
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.036, 0.036), mat);
      hBar.position.y = 0.91;
      g.add(vBar, hBar);
    } else if (type === 'N') {
      const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.18), mat);
      muzzle.position.set(0, 0.48, side === 'white' ? -0.07 : 0.07);
      muzzle.rotation.x = side === 'white' ? 0.35 : -0.35;
      g.add(muzzle);
    }

    const shadow = createContactShadowDisc(materials.contactShadowTex, 0.2, 0.58);
    g.add(shadow);

    const [wx, wz] = squareToWorld(row, col);
    g.position.set(wx, BOARD_Y + 0.016, wz);
    scene.add(g);

    pieces.push({
      id: `${side}_${type}_${row}_${col}`,
      type,
      side,
      row,
      col,
      captured: false,
      group: g,
      startX: wx,
      startZ: wz,
      targetX: wx,
      targetZ: wz,
      animT: 1,
    });
  };

  for (let c = 0; c < 8; c++) {
    spawnPiece(backRank[c], 'black', 0, c);
    spawnPiece('P', 'black', 1, c);
    spawnPiece('P', 'white', 6, c);
    spawnPiece(backRank[c], 'white', 7, c);
  }

  let appliedMoves = 0;
  let capturedCountWhite = 0;
  let capturedCountBlack = 0;
  let canTapMove = false;

  const applySingleScriptedMove = (index: number, silent: boolean) => {
    const move = SCRIPTED_MOVES[index % SCRIPTED_MOVES.length];
    if (!move) return;

    let mover = pieces.find((p) => !p.captured && p.row === move.from[0] && p.col === move.from[1]);
    if (!mover) {
      // Fallback: pick an active piece matching side to keep board lively on long matches
      const side: PieceSide = index % 2 === 0 ? 'white' : 'black';
      mover = pieces.find((p) => !p.captured && p.side === side);
      if (!mover) return;
    }

    const victim = pieces.find(
      (p) => !p.captured && p !== mover && p.row === move.to[0] && p.col === move.to[1]
    );
    if (victim) {
      victim.captured = true;
      const traySlot = victim.side === 'white' ? capturedCountWhite++ : capturedCountBlack++;
      const trayX = victim.side === 'white' ? -2.72 - (traySlot % 2) * 0.34 : 2.72 + (traySlot % 2) * 0.34;
      const trayZ = -1.6 + Math.floor(traySlot / 2) * 0.42;
      victim.startX = victim.group.position.x;
      victim.startZ = victim.group.position.z;
      victim.targetX = trayX;
      victim.targetZ = trayZ;
      victim.animT = silent ? 1 : 0;
      if (silent) victim.group.position.set(trayX, BOARD_Y + 0.016, trayZ);
    }

    mover.row = move.to[0];
    mover.col = move.to[1];
    const [tx, tz] = squareToWorld(mover.row, mover.col);
    mover.startX = mover.group.position.x;
    mover.startZ = mover.group.position.z;
    mover.targetX = tx;
    mover.targetZ = tz;
    mover.animT = silent ? 1 : 0;
    if (silent) {
      mover.group.position.set(tx, BOARD_Y + 0.016, tz);
    } else {
      playTabletopCollision(victim ? 'chess_capture' : 'chess_place', 0.8);
    }
  };

  // Highlight ring under active last moved square
  const highlightRing = new THREE.Mesh(
    new THREE.RingGeometry(0.18, 0.24, 24),
    new THREE.MeshBasicMaterial({
      color: '#F5C542',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
    })
  );
  highlightRing.rotation.x = -Math.PI / 2;
  highlightRing.position.set(0, BOARD_Y + 0.02, 0);
  scene.add(highlightRing);

  const hitPt = new THREE.Vector3();
  const handlePointerDown = (e: PointerEvent) => {
    if (!canTapMove || !options.onTapBoardMove) return;
    if (!engine.ctx.raycastTablePlane(e.clientX, e.clientY, hitPt)) return;
    if (Math.abs(hitPt.x) <= BOARD_SIZE * 0.5 && Math.abs(hitPt.z) <= BOARD_SIZE * 0.5) {
      options.onTapBoardMove();
    }
  };
  engine.ctx.renderer.domElement.addEventListener('pointerdown', handlePointerDown);

  engine.startLoop((dt, elapsed) => {
    // Gentle antique globe spin
    globeSphere.rotation.y += dt * 0.08;

    for (const p of pieces) {
      if (p.animT < 1) {
        p.animT = Math.min(1, p.animT + dt * 2.6);
        const ease = 1 - Math.pow(1 - p.animT, 3);
        const x = THREE.MathUtils.lerp(p.startX, p.targetX, ease);
        const z = THREE.MathUtils.lerp(p.startZ, p.targetZ, ease);
        const lift = Math.sin(p.animT * Math.PI) * 0.45;
        p.group.position.set(x, BOARD_Y + 0.016 + lift, z);
        if (!p.captured) {
          highlightRing.position.set(p.targetX, BOARD_Y + 0.02, p.targetZ);
        }
      }
    }

    const hMat = highlightRing.material as THREE.MeshBasicMaterial;
    hMat.opacity = appliedMoves > 0 ? 0.35 + Math.sin(elapsed * 4.0) * 0.2 : 0;
  });

  return {
    syncMoveCount(movesCount, isMyTurn) {
      canTapMove = isMyTurn;
      if (movesCount > appliedMoves) {
        const silent = appliedMoves === 0 && movesCount > 1;
        while (appliedMoves < movesCount) {
          applySingleScriptedMove(appliedMoves, silent && appliedMoves < movesCount - 1);
          appliedMoves += 1;
        }
      }
    },
    setQualityTier(tier) {
      engine.setQualityTier(tier);
    },
    dispose() {
      stopAmbience();
      engine.ctx.renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      winTex.dispose();
      globeTex.dispose();
      engine.dispose();
    },
  };
}
