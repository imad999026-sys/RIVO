import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  isCharacterGame,
  type PlayTogetherGameId,
  type VoxelCharacterConfig,
} from '../config/gamesConfig';
import {
  getQualityCaps,
  logPerformanceSnapshot,
  mark3DSceneExitedCleanly,
  mark3DSceneStarted,
  type GraphicsQualityTier,
} from '../lib/graphicsSettings';
import {
  animateVoxelCharacter,
  buildVoxelCharacter,
  detectSoftwareWebGL,
  disposeObject3D,
  mergeColoredBoxes,
  setVoxelCharacterSpeaking,
  type VoxelAnimState,
  type VoxelCharacterRig,
} from './voxelCharacter';

export interface StagePlayerSpec {
  uid: string;
  username: string;
  config: VoxelCharacterConfig;
}

export interface Game3DStageController {
  triggerBurst: (hexColor?: string, shake?: boolean) => void;
  setFinished: (winnerUid: string | null) => void;
  setSpeakingUids: (uids: string[]) => void;
  setQualityTier: (tier: GraphicsQualityTier) => void;
  setLowGraphics: (low: boolean) => void;
  dispose: () => void;
}

interface PooledParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  spin: THREE.Vector3;
  life: number;
  maxLife: number;
}

const MAX_PARTICLES = 36;
const _dummy = new THREE.Object3D();
const _tmpColor = new THREE.Color();

function mergeSameMaterialGeos(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = geoms.map((g) => {
    const out = g.index ? g.toNonIndexed() : g;
    if (out !== g) g.dispose();
    return out;
  });
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  if (!merged) return new THREE.BoxGeometry(0.1, 0.1, 0.1);
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Mounts a dedicated Three.js 3D environment for any of the 8 Play Together games.
 * Enforces Android crash-proofing:
 * - Device-aware DPR cap (1.25 Low / 1.5 Medium / 2 High), shadows OFF on Low, max texture cap.
 * - <= 50 draw calls/frame via BufferGeometryUtils.mergeGeometries + InstancedMesh (tiles, coins, balls, particles).
 * - WebGL context-loss handler (stops loop + triggers friendly "Graphics reset" UI).
 * - Crash Loop Guard flag + full disposal with renderer.dispose() AND renderer.forceContextLoss().
 */
export function mountGame3DStage({
  container,
  gameId,
  players,
  qualityTier = 'medium',
  onContextLost,
  onDrawCallsMeasured,
}: {
  container: HTMLElement;
  gameId: PlayTogetherGameId;
  players: StagePlayerSpec[];
  qualityTier?: GraphicsQualityTier;
  onContextLost?: () => void;
  onDrawCallsMeasured?: (drawCalls: number) => void;
}): Game3DStageController {
  const sceneTag = `stage:${gameId}`;
  let currentTier: GraphicsQualityTier = qualityTier;
  const initialCaps = getQualityCaps(currentTier);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: initialCaps.antialias,
      alpha: false,
      powerPreference: currentTier === 'low' ? 'low-power' : 'high-performance',
    });
  } catch {
    onContextLost?.();
    return {
      triggerBurst: () => {},
      setFinished: () => {},
      setSpeakingUids: () => {},
      setQualityTier: () => {},
      setLowGraphics: () => {},
      dispose: () => {},
    };
  }

  mark3DSceneStarted(sceneTag);

  const isSoftware = detectSoftwareWebGL(renderer);
  let activeCaps = getQualityCaps(isSoftware ? 'low' : currentTier);

  const scene = new THREE.Scene();
  const keyLight = new THREE.DirectionalLight('#FFF5D6', 1.85);

  const applyQuality = (tier: GraphicsQualityTier) => {
    currentTier = tier;
    activeCaps = getQualityCaps(isSoftware ? 'low' : tier);
    const dpr = isSoftware ? 1 : Math.min(window.devicePixelRatio || 1, activeCaps.maxDpr);
    renderer.setPixelRatio(dpr);
    const shadowsEnabled = activeCaps.shadows && !isSoftware;
    renderer.shadowMap.enabled = shadowsEnabled;
    keyLight.castShadow = shadowsEnabled;
    scene.environmentIntensity =
      activeCaps.tier === 'ultra' ? 1.42 : activeCaps.tier === 'high' ? 1.24 : 1.0;
  };

  applyQuality(currentTier);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const width = Math.max(container.clientWidth, 240);
  const height = Math.max(container.clientHeight, 180);
  renderer.setSize(width, height);
  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  const envRT = pmrem.fromScene(envScene, 0.04);
  envScene.dispose();
  scene.environment = envRT.texture;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 80);
  const baseCamPos = new THREE.Vector3(0, 4.2, 6.8);
  const lookTarget = new THREE.Vector3(0, 0.85, 0);

  const THEME: Record<
    PlayTogetherGameId,
    { bg: string; fog: number; key: string; rim: string; cam: [number, number, number] }
  > = {
    space_traitor: { bg: '#070E22', fog: 0.042, key: '#E0F2FE', rim: '#38BDF8', cam: [0, 4.4, 7.2] },
    ludo_royale: { bg: '#160D28', fog: 0.038, key: '#FFF5D6', rim: '#F5C542', cam: [0, 4.8, 6.4] },
    quiz_battle: { bg: '#17082E', fog: 0.045, key: '#F5D0FE', rim: '#38BDF8', cam: [0, 3.2, 6.9] },
    carrom_adda: { bg: '#1C110A', fog: 0.04, key: '#FDE68A', rim: '#F59E0B', cam: [0, 4.6, 6.0] },
    pool_8ball: { bg: '#071B18', fog: 0.042, key: '#ECFDF5', rim: '#10B981', cam: [0, 4.2, 6.4] },
    chess_duel: { bg: '#0B1120', fog: 0.04, key: '#E2E8F0', rim: '#60A5FA', cam: [0, 4.5, 6.3] },
    lucky_fishing: { bg: '#082038', fog: 0.035, key: '#FEF08A', rim: '#38BDF8', cam: [0, 3.6, 7.2] },
    kart_smash: { bg: '#1A0B24', fog: 0.038, key: '#FFEDD5', rim: '#F97316', cam: [0, 3.8, 7.4] },
  };
  const theme = THEME[gameId] || THEME.space_traitor;
  scene.background = new THREE.Color(theme.bg);
  scene.fog = new THREE.FogExp2(theme.bg, theme.fog);
  baseCamPos.set(...theme.cam);
  camera.position.copy(baseCamPos);
  camera.lookAt(lookTarget);

  // Lights
  const hemi = new THREE.HemisphereLight('#E0F2FE', '#0B1220', 0.85);
  scene.add(hemi);
  keyLight.color.set(theme.key);
  keyLight.position.set(4.5, 8.5, 5.5);
  keyLight.castShadow = activeCaps.shadows && !isSoftware;
  keyLight.shadow.mapSize.set(activeCaps.shadowMapSize, activeCaps.shadowMapSize);
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(theme.rim, 1.2);
  rimLight.position.set(-5, 4.5, -5);
  scene.add(rimLight);

  const arenaGroup = new THREE.Group();
  scene.add(arenaGroup);

  const animatables: ((t: number) => void)[] = [];

  // Build draw-call-optimized bespoke 3D environment per game (<= 6 arena draw calls each)
  if (gameId === 'space_traitor') {
    const deck = new THREE.Mesh(
      new THREE.CylinderGeometry(5.6, 6.0, 0.36, 8),
      new THREE.MeshStandardMaterial({ color: '#111C33', roughness: 0.32, metalness: 0.65 })
    );
    deck.position.y = -0.18;
    deck.receiveShadow = true;
    arenaGroup.add(deck);

    // Merged glowing floor cross strips (1 draw call)
    const g1 = new THREE.BoxGeometry(8.5, 0.04, 0.16);
    g1.translate(0, 0.01, 0);
    const g2 = new THREE.BoxGeometry(0.16, 0.04, 8.5);
    g2.translate(0, 0.01, 0);
    const stripsMesh = new THREE.Mesh(
      mergeSameMaterialGeos([g1, g2]),
      new THREE.MeshStandardMaterial({
        color: '#38BDF8',
        emissive: '#38BDF8',
        emissiveIntensity: 1.4,
        roughness: 0.2,
      })
    );
    arenaGroup.add(stripsMesh);

    const consoleBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.15, 0.72, 8),
      new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.3, metalness: 0.7 })
    );
    consoleBase.position.y = 0.36;
    const redBtnMat = new THREE.MeshStandardMaterial({
      color: '#EF4444',
      emissive: '#EF4444',
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    const redBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 0.2, 16), redBtnMat);
    redBtn.position.y = 0.82;
    arenaGroup.add(consoleBase, redBtn);

    const reactor = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.75, 0),
      new THREE.MeshStandardMaterial({
        color: '#38BDF8',
        emissive: '#087FFF',
        emissiveIntensity: 1.6,
        wireframe: true,
      })
    );
    reactor.position.set(0, 2.35, -3.2);
    arenaGroup.add(reactor);

    animatables.push((t) => {
      reactor.rotation.y = t * 1.1;
      reactor.rotation.x = Math.sin(t * 0.8) * 0.4;
      reactor.position.y = 2.35 + Math.sin(t * 2) * 0.18;
      redBtnMat.emissiveIntensity = 1.2 + Math.sin(t * 5) * 0.6;
    });
  } else if (gameId === 'ludo_royale') {
    // Merged Ludo board base + 4 colored quadrants + center gold (1 draw call total!)
    const boardGeo = mergeColoredBoxes([
      { size: [4.6, 0.28, 4.6], pos: [0, -0.14, 0], color: '#3B1E0E' },
      { size: [1.75, 0.08, 1.75], pos: [-1.15, 0.04, -1.15], color: '#EF4444' },
      { size: [1.75, 0.08, 1.75], pos: [1.15, 0.04, -1.15], color: '#3B82F6' },
      { size: [1.75, 0.08, 1.75], pos: [1.15, 0.04, 1.15], color: '#22C55E' },
      { size: [1.75, 0.08, 1.75], pos: [-1.15, 0.04, 1.15], color: '#FACC15' },
      { size: [0.95, 0.12, 0.95], pos: [0, 0.06, 0], color: '#F5C542' },
    ]);
    const boardMesh = new THREE.Mesh(
      boardGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.22 })
    );
    boardMesh.receiveShadow = true;
    arenaGroup.add(boardMesh);

    const dice = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.62, 0.62),
      new THREE.MeshStandardMaterial({ color: '#FFFBEB', roughness: 0.15, metalness: 0.1 })
    );
    dice.position.set(0, 1.45, 0);
    arenaGroup.add(dice);

    animatables.push((t) => {
      dice.position.y = 1.35 + Math.sin(t * 2.8) * 0.22;
      dice.rotation.x = t * 1.3;
      dice.rotation.y = t * 1.7;
    });
  } else if (gameId === 'quiz_battle') {
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(5.2, 5.6, 0.3, 28),
      new THREE.MeshStandardMaterial({ color: '#1E113A', roughness: 0.25, metalness: 0.5 })
    );
    floor.position.y = -0.15;
    arenaGroup.add(floor);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(4.4, 0.06, 8, 36),
      new THREE.MeshStandardMaterial({ color: '#EC4899', emissive: '#EC4899', emissiveIntensity: 1.6 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.02;
    arenaGroup.add(ring);

    const arch = new THREE.Mesh(
      new THREE.TorusGeometry(2.3, 0.18, 8, 28, Math.PI),
      new THREE.MeshStandardMaterial({ color: '#A855F7', emissive: '#7C3AED', emissiveIntensity: 1.2 })
    );
    arch.position.set(0, 0.2, -2.5);
    arenaGroup.add(arch);

    const star = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.52, 0),
      new THREE.MeshStandardMaterial({
        color: '#F5C542',
        emissive: '#F59E0B',
        emissiveIntensity: 1.1,
        metalness: 0.7,
        roughness: 0.15,
      })
    );
    star.position.set(0, 2.55, -2.5);
    arenaGroup.add(star);

    animatables.push((t) => {
      star.rotation.y = t * 1.8;
      star.position.y = 2.55 + Math.sin(t * 3) * 0.15;
    });
  } else if (gameId === 'carrom_adda') {
    // Merged wooden frame + ply board (1 draw call)
    const boardMesh = new THREE.Mesh(
      mergeColoredBoxes([
        { size: [4.8, 0.34, 4.8], pos: [0, -0.17, 0], color: '#4A2511' },
        { size: [4.15, 0.06, 4.15], pos: [0, 0.03, 0], color: '#E8C38E' },
      ]),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.12 })
    );
    boardMesh.receiveShadow = true;
    arenaGroup.add(boardMesh);

    // 4 Corner pockets merged into 1 draw call
    const pocketGeos: THREE.BufferGeometry[] = [];
    for (const sx of [-1.85, 1.85]) {
      for (const sz of [-1.85, 1.85]) {
        const g = new THREE.CylinderGeometry(0.24, 0.24, 0.08, 14);
        g.translate(sx, 0.04, sz);
        pocketGeos.push(g);
      }
    }
    const pocketsMesh = new THREE.Mesh(
      mergeSameMaterialGeos(pocketGeos),
      new THREE.MeshStandardMaterial({ color: '#09090B', roughness: 0.9 })
    );
    arenaGroup.add(pocketsMesh);

    // InstancedMesh for Queen + 6 surrounding coins (7 coins -> 1 draw call!)
    const coinInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.17, 0.17, 0.095, 14),
      new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.24, metalness: 0.12 }),
      7
    );
    _dummy.position.set(0, 0.11, 0);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(1.06, 1.05, 1.06);
    _dummy.updateMatrix();
    coinInst.setMatrixAt(0, _dummy.matrix);
    coinInst.setColorAt(0, _tmpColor.set('#E11D48'));
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      _dummy.position.set(Math.cos(ang) * 0.44, 0.1, Math.sin(ang) * 0.44);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      coinInst.setMatrixAt(i + 1, _dummy.matrix);
      coinInst.setColorAt(i + 1, _tmpColor.set(i % 2 === 0 ? '#FEF3C7' : '#1E293B'));
    }
    coinInst.instanceMatrix.needsUpdate = true;
    if (coinInst.instanceColor) coinInst.instanceColor.needsUpdate = true;
    coinInst.computeBoundingSphere();
    arenaGroup.add(coinInst);

    const striker = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.11, 18),
      new THREE.MeshStandardMaterial({ color: '#FFF8DC', metalness: 0.35, roughness: 0.12 })
    );
    striker.position.set(0, 0.11, 1.38);
    arenaGroup.add(striker);

    animatables.push((t) => {
      striker.position.x = Math.sin(t * 1.9) * 0.95;
    });
  } else if (gameId === 'pool_8ball') {
    // Merged wooden rail + emerald felt (1 draw call)
    const tableMesh = new THREE.Mesh(
      mergeColoredBoxes([
        { size: [5.6, 0.42, 3.4], pos: [0, -0.21, 0], color: '#3F2312' },
        { size: [5.05, 0.08, 2.85], pos: [0, 0.03, 0], color: '#047857' },
      ]),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 })
    );
    tableMesh.receiveShadow = true;
    arenaGroup.add(tableMesh);

    // InstancedMesh for all 15 racked balls + cue ball (16 spheres -> 1 draw call!)
    const rackOrderColors = [
      '#FACC15', // 1 solid
      '#FDE047', // 9 stripe
      '#2563EB', // 2 solid
      '#60A5FA', // 10 stripe
      '#0F172A', // 8 black center
      '#DC2626', // 3 solid
      '#F87171', // 11 stripe
      '#7C3AED', // 4 solid
      '#A78BFA', // 12 stripe
      '#EA580C', // 5 solid
      '#FB923C', // 13 stripe
      '#16A34A', // 6 solid
      '#4ADE80', // 14 stripe
      '#FCA5A5', // 15 stripe
      '#991B1B', // 7 solid
      '#F8FAFC', // 0 cue ball
    ];
    const ballsInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.16, 14, 14),
      new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.12, metalness: 0.16 }),
      rackOrderColors.length
    );
    const ballPositions: [number, number][] = [];
    const rSpacing = 0.335;
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col <= row; col++) {
        ballPositions.push([
          0.55 + row * rSpacing * 0.87,
          (col - row * 0.5) * rSpacing,
        ]);
      }
    }
    ballPositions.push([-1.45, 0]); // Cue ball
    rackOrderColors.forEach((hex, idx) => {
      const [bx, bz] = ballPositions[idx] || [0, 0];
      _dummy.position.set(bx, 0.23, bz);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      ballsInst.setMatrixAt(idx, _dummy.matrix);
      ballsInst.setColorAt(idx, _tmpColor.set(hex));
    });
    ballsInst.instanceMatrix.needsUpdate = true;
    if (ballsInst.instanceColor) ballsInst.instanceColor.needsUpdate = true;
    ballsInst.computeBoundingSphere();
    arenaGroup.add(ballsInst);

    const cueStick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.06, 2.8, 12),
      new THREE.MeshStandardMaterial({ color: '#FDE68A', roughness: 0.3 })
    );
    cueStick.rotation.z = Math.PI / 2;
    cueStick.position.set(-3.0, 0.32, 0);
    arenaGroup.add(cueStick);

    animatables.push((t) => {
      cueStick.position.x = -3.0 + Math.sin(t * 2.5) * 0.22;
    });
  } else if (gameId === 'chess_duel') {
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 0.3, 4.8),
      new THREE.MeshStandardMaterial({ color: '#0F172A', roughness: 0.25, metalness: 0.65 })
    );
    plinth.position.y = -0.15;
    plinth.receiveShadow = true;
    arenaGroup.add(plinth);

    // Single InstancedMesh for all 64 chessboard squares (64 draw calls -> 1 draw call!)
    const tileInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.52, 0.06, 0.52),
      new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.24, metalness: 0.2 }),
      64
    );
    let idx = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        _dummy.position.set((c - 3.5) * 0.54, 0.03, (r - 3.5) * 0.54);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        tileInst.setMatrixAt(idx, _dummy.matrix);
        tileInst.setColorAt(idx, _tmpColor.set((r + c) % 2 === 0 ? '#E2E8F0' : '#1E293B'));
        idx += 1;
      }
    }
    tileInst.instanceMatrix.needsUpdate = true;
    if (tileInst.instanceColor) tileInst.instanceColor.needsUpdate = true;
    tileInst.computeBoundingSphere();
    arenaGroup.add(tileInst);

    const king = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.26, 0.95, 16),
      new THREE.MeshStandardMaterial({
        color: '#F5C542',
        emissive: '#B45309',
        emissiveIntensity: 0.35,
        metalness: 0.8,
        roughness: 0.18,
      })
    );
    king.position.set(0.54, 0.54, 0.27);

    const queen = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.26, 0.88, 16),
      new THREE.MeshStandardMaterial({
        color: '#38BDF8',
        emissive: '#0284C7',
        emissiveIntensity: 0.55,
        metalness: 0.5,
        roughness: 0.15,
      })
    );
    queen.position.set(-0.54, 0.5, -0.27);
    arenaGroup.add(king, queen);

    animatables.push((t) => {
      king.position.y = 0.54 + Math.sin(t * 2.2) * 0.08;
      queen.position.y = 0.5 + Math.cos(t * 2.2) * 0.08;
    });
  } else if (gameId === 'lucky_fishing') {
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.MeshStandardMaterial({
        color: '#0284C7',
        emissive: '#0369A1',
        emissiveIntensity: 0.35,
        roughness: 0.15,
        metalness: 0.35,
      })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.15;
    arenaGroup.add(water);

    const pier = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 0.25, 2.4),
      new THREE.MeshStandardMaterial({ color: '#78350F', roughness: 0.72 })
    );
    pier.position.set(0, 0.05, 1.3);
    arenaGroup.add(pier);

    const lantern = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.36, 0.28),
      new THREE.MeshStandardMaterial({ color: '#FDE047', emissive: '#F59E0B', emissiveIntensity: 1.8 })
    );
    lantern.position.set(1.75, 0.42, 0.35);
    arenaGroup.add(lantern);

    // Merged golden fish (1 draw call)
    const goldenFish = new THREE.Mesh(
      mergeColoredBoxes([
        { size: [0.7, 0.38, 0.28], pos: [0, 0, 0], color: '#F59E0B' },
        { size: [0.26, 0.44, 0.12], pos: [-0.45, 0, 0], color: '#FDE047' },
      ]),
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        emissive: '#EA580C',
        emissiveIntensity: 0.3,
        metalness: 0.4,
        roughness: 0.2,
      })
    );
    goldenFish.position.set(0, 0.6, -1.6);
    arenaGroup.add(goldenFish);

    animatables.push((t) => {
      const arc = Math.sin(t * 2.1);
      goldenFish.position.y = 0.2 + Math.max(-0.35, arc * 1.15);
      goldenFish.position.x = Math.cos(t * 1.05) * 1.4;
      goldenFish.rotation.z = Math.cos(t * 2.1) * 0.45;
      goldenFish.rotation.y = Math.sin(t * 1.05) > 0 ? 0 : Math.PI;
    });
  } else {
    // kart_smash: merged track + rails, instanced boost pads
    const track = new THREE.Mesh(
      new THREE.BoxGeometry(6.4, 0.24, 16),
      new THREE.MeshStandardMaterial({ color: '#1E1B4B', roughness: 0.4, metalness: 0.3 })
    );
    track.position.y = -0.12;
    arenaGroup.add(track);

    const railGeoL = new THREE.BoxGeometry(0.16, 0.36, 16);
    railGeoL.translate(-3.1, 0.18, 0);
    const railGeoR = new THREE.BoxGeometry(0.16, 0.36, 16);
    railGeoR.translate(3.1, 0.18, 0);
    const railsMesh = new THREE.Mesh(
      mergeSameMaterialGeos([railGeoL, railGeoR]),
      new THREE.MeshStandardMaterial({
        color: '#38BDF8',
        emissive: '#38BDF8',
        emissiveIntensity: 1.5,
      })
    );
    arenaGroup.add(railsMesh);

    const padInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.1, 0.04, 0.7),
      new THREE.MeshStandardMaterial({
        color: '#F5C542',
        emissive: '#F97316',
        emissiveIntensity: 1.5,
      }),
      4
    );
    padInst.frustumCulled = false;
    const padZs = [-4, -1.2, 1.6, 4.4];
    arenaGroup.add(padInst);

    const starBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.65, 0.65, 0.65),
      new THREE.MeshStandardMaterial({
        color: '#F5C542',
        emissive: '#F59E0B',
        emissiveIntensity: 0.9,
        roughness: 0.18,
        metalness: 0.5,
      })
    );
    starBox.position.set(0, 1.1, -1.6);
    arenaGroup.add(starBox);

    animatables.push((t) => {
      starBox.rotation.y = t * 2.2;
      starBox.position.y = 1.1 + Math.sin(t * 3.4) * 0.2;
      for (let i = 0; i < 4; i++) {
        padZs[i] += 0.08;
        if (padZs[i] > 6) padZs[i] = -5.5;
        _dummy.position.set((i % 2 === 0 ? -1 : 1) * 1.1, 0.02, padZs[i]);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        padInst.setMatrixAt(i, _dummy.matrix);
      }
      padInst.instanceMatrix.needsUpdate = true;
    });
  }

  // Spawn ONE shared glossy voxel character style ONLY for the 4 character games
  // (Space Traitor, Kart Smash, Lucky Fishing, Quiz Battle). Board games NEVER render characters.
  const rigs: { uid: string; rig: VoxelCharacterRig; offset: number }[] = [];
  let speakingUidSet = new Set<string>();

  if (isCharacterGame(gameId)) {
    const visiblePlayers = players.slice(0, gameId === 'space_traitor' ? 10 : 6);
    const count = visiblePlayers.length;
    const glossyEnabled = !isSoftware && activeCaps.tier !== 'low';
    const quizPodiumGeos: THREE.BufferGeometry[] = [];

    visiblePlayers.forEach((p, idx) => {
      const rig = buildVoxelCharacter(p.config, {
        gameId,
        glossy: glossyEnabled,
        mergeStaticLegs: true,
        maxTextureSize: activeCaps.maxTextureSize,
        castShadows: activeCaps.shadows && !isSoftware,
      });
      rig.root.scale.setScalar(count > 6 ? 0.74 : 0.86);

      if (gameId === 'lucky_fishing') {
        const x = (idx - (count - 1) / 2) * 1.05;
        rig.root.position.set(x, 0.18, 1.25);
        rig.root.rotation.y = Math.PI;
      } else if (gameId === 'kart_smash') {
        const x = (idx - (count - 1) / 2) * (count > 4 ? 1.1 : 1.45);
        rig.root.position.set(x, 0.22, 1.6);
        rig.root.rotation.y = Math.PI;
        const kart = new THREE.Mesh(
          new THREE.BoxGeometry(0.95, 0.34, 1.35),
          new THREE.MeshStandardMaterial({
            color: p.config.outfitColor,
            roughness: 0.2,
            metalness: 0.3,
          })
        );
        kart.position.set(0, 0.16, 0);
        rig.root.add(kart);
      } else if (gameId === 'quiz_battle') {
        const x = (idx - (count - 1) / 2) * 1.35;
        rig.root.position.set(x, 0, 0.6);
        rig.root.rotation.y = 0;
        const podGeo = new THREE.BoxGeometry(0.7, 0.85, 0.55);
        podGeo.translate(x, 0.42, 1.28);
        quizPodiumGeos.push(podGeo);
      } else {
        // space_traitor circle around reactor console
        const angle = (idx / Math.max(1, count)) * Math.PI * 2 + Math.PI * 0.25;
        const radius = count > 6 ? 2.85 : 2.55;
        rig.root.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius * 0.78);
        rig.root.lookAt(0, 0, 0);
      }

      arenaGroup.add(rig.root);
      rigs.push({ uid: p.uid, rig, offset: idx * 0.85 });
    });

    if (quizPodiumGeos.length > 0) {
      const podiumsMesh = new THREE.Mesh(
        mergeSameMaterialGeos(quizPodiumGeos),
        new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.3, metalness: 0.5 })
      );
      arenaGroup.add(podiumsMesh);
    }
  }

  // Single pooled InstancedMesh for all burst & victory confetti particles (1 draw call total, zero GC!)
  const particlePool: PooledParticle[] = Array.from({ length: MAX_PARTICLES }, () => ({
    active: false,
    pos: new THREE.Vector3(0, -50, 0),
    vel: new THREE.Vector3(),
    rot: new THREE.Euler(),
    spin: new THREE.Vector3(),
    life: 0,
    maxLife: 1,
  }));

  const particleInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.14, 0.14, 0.14),
    new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.25,
      metalness: 0.15,
    }),
    MAX_PARTICLES
  );
  particleInst.frustumCulled = false;
  particleInst.visible = false;
  for (let i = 0; i < MAX_PARTICLES; i++) {
    _dummy.position.set(0, -50, 0);
    _dummy.scale.set(0, 0, 0);
    _dummy.updateMatrix();
    particleInst.setMatrixAt(i, _dummy.matrix);
    particleInst.setColorAt(i, _tmpColor.set('#F5C542'));
  }
  particleInst.instanceMatrix.needsUpdate = true;
  if (particleInst.instanceColor) particleInst.instanceColor.needsUpdate = true;
  scene.add(particleInst);

  let nextParticleSlot = 0;
  let activeParticles = 0;

  const spawnParticles = (countPieces: number, colors: string[], spread = 3.2) => {
    const cap =
      activeCaps.tier === 'low'
        ? Math.min(12, countPieces)
        : activeCaps.tier === 'ultra'
          ? Math.min(MAX_PARTICLES, countPieces + 6)
          : Math.min(28, countPieces);
    for (let i = 0; i < cap; i++) {
      const slot = nextParticleSlot % MAX_PARTICLES;
      nextParticleSlot += 1;
      const p = particlePool[slot];
      if (!p.active) {
        p.active = true;
        activeParticles += 1;
      }
      p.pos.set(
        (Math.random() - 0.5) * 1.4,
        1.2 + Math.random() * 1.0,
        (Math.random() - 0.5) * 1.4
      );
      p.vel.set(
        (Math.random() - 0.5) * spread,
        2.6 + Math.random() * 2.8,
        (Math.random() - 0.5) * spread
      );
      p.rot.set(0, 0, 0);
      p.spin.set(Math.random() * 8, Math.random() * 8, Math.random() * 8);
      p.life = 0;
      p.maxLife = 1.1 + Math.random() * 0.8;
      particleInst.setColorAt(slot, _tmpColor.set(colors[i % colors.length]));
    }
    if (particleInst.instanceColor) particleInst.instanceColor.needsUpdate = true;
    particleInst.visible = true;
  };

  let shakeIntensity = 0;
  let finishedWinnerUid: string | null = null;
  let isFinished = false;
  let lastConfettiAt = 0;

  const ro = new ResizeObserver((entries) => {
    const rect = entries[0]?.contentRect;
    if (!rect || rect.width < 10 || rect.height < 10 || disposed || contextLost) return;
    camera.aspect = rect.width / rect.height;
    camera.updateProjectionMatrix();
    renderer.setSize(rect.width, rect.height);
  });
  ro.observe(container);

  let rafId = 0;
  let swTimerId = 0;
  const startMs = performance.now();
  let lastFrameMs = startMs;
  let disposed = false;
  let contextLost = false;
  let loggedFirstFrame = false;
  let lastDrawCalls = 0;

  const stopLoop = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (swTimerId) {
      window.clearTimeout(swTimerId);
      swTimerId = 0;
    }
  };

  const handleContextLost = (event: Event) => {
    event.preventDefault();
    contextLost = true;
    stopLoop();
    logPerformanceSnapshot(`webglcontextlost (${sceneTag})`, `quality=${currentTier}`);
    onContextLost?.();
  };

  const handleContextRestored = () => {
    contextLost = false;
  };

  const handlePageHide = () => {
    mark3DSceneExitedCleanly(sceneTag, 'pagehide');
  };

  const domElement = renderer.domElement;
  domElement.addEventListener('webglcontextlost', handleContextLost, false);
  domElement.addEventListener('webglcontextrestored', handleContextRestored, false);
  window.addEventListener('pagehide', handlePageHide);

  function scheduleNextAfterDraw(cb: () => void) {
    if (disposed || contextLost) return;
    try {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed || contextLost) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            swTimerId = window.setTimeout(poll, 6);
          } else {
            if (sync) gl.deleteSync(sync);
            swTimerId = window.setTimeout(cb, 80);
          }
        };
        swTimerId = window.setTimeout(poll, 6);
        return;
      }
    } catch {
      // fallback to rAF below
    }
    rafId = requestAnimationFrame(tick);
  }

  const tick = (now: number) => {
    if (disposed || contextLost) return;

    const minFrameMs = Math.max(16, Math.round(1000 / activeCaps.targetFps));
    if (!isSoftware && now - lastFrameMs < minFrameMs) {
      rafId = requestAnimationFrame(tick);
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameMs) * 0.001));
    lastFrameMs = now;
    const t = (now - startMs) * 0.001;

    for (const fn of animatables) {
      fn(t);
    }

    const swayX = Math.sin(t * 0.42) * 0.55;
    const swayY = Math.cos(t * 0.35) * 0.14;
    let shakeX = 0;
    let shakeY = 0;
    if (shakeIntensity > 0.005) {
      shakeX = (Math.random() - 0.5) * shakeIntensity;
      shakeY = (Math.random() - 0.5) * shakeIntensity;
      shakeIntensity *= 0.86;
    } else {
      shakeIntensity = 0;
    }
    camera.position.set(baseCamPos.x + swayX + shakeX, baseCamPos.y + swayY + shakeY, baseCamPos.z);
    camera.lookAt(lookTarget);

    for (const item of rigs) {
      let state: VoxelAnimState = 'idle';
      if (isFinished) {
        state = item.uid === finishedWinnerUid ? 'celebrate' : 'defeat';
      } else if (shakeIntensity > 0.06) {
        state = 'action';
      }
      animateVoxelCharacter(item.rig, t, state, item.offset);
      setVoxelCharacterSpeaking(item.rig, speakingUidSet.has(item.uid), t);
    }

    if (isFinished && now - lastConfettiAt > 1100) {
      lastConfettiAt = now;
      spawnParticles(18, ['#F5C542', '#38BDF8', '#EC4899', '#34D399', '#A855F7'], 4.2);
    }

    if (activeParticles > 0) {
      for (let i = 0; i < MAX_PARTICLES; i++) {
        const p = particlePool[i];
        if (!p.active) continue;
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          activeParticles -= 1;
          _dummy.position.set(0, -50, 0);
          _dummy.scale.set(0, 0, 0);
          _dummy.updateMatrix();
          particleInst.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        p.vel.y -= 7.2 * dt;
        p.pos.addScaledVector(p.vel, dt);
        p.rot.x += p.spin.x * dt;
        p.rot.y += p.spin.y * dt;
        const scale = Math.max(0.05, 1 - p.life / p.maxLife);
        _dummy.position.copy(p.pos);
        _dummy.rotation.copy(p.rot);
        _dummy.scale.setScalar(scale);
        _dummy.updateMatrix();
        particleInst.setMatrixAt(i, _dummy.matrix);
      }
      particleInst.instanceMatrix.needsUpdate = true;
      if (activeParticles <= 0) {
        particleInst.visible = false;
      }
    }

    renderer.render(scene, camera);

    if (!loggedFirstFrame) {
      loggedFirstFrame = true;
      lastDrawCalls = renderer.info.render.calls;
      onDrawCallsMeasured?.(lastDrawCalls);
      logPerformanceSnapshot(
        `3D rendered (${sceneTag})`,
        `drawCalls=${lastDrawCalls} tris=${renderer.info.render.triangles} quality=${activeCaps.tier}`
      );
    }

    if (isSoftware) {
      scheduleNextAfterDraw(() => tick(performance.now()));
    } else {
      rafId = requestAnimationFrame(tick);
    }
  };
  rafId = requestAnimationFrame(tick);

  return {
    triggerBurst(hexColor = '#F5C542', shake = true) {
      if (disposed || contextLost) return;
      spawnParticles(20, [hexColor, '#FFFFFF', '#38BDF8', '#F5C542'], 3.8);
      if (shake) {
        shakeIntensity = 0.28;
      }
    },
    setFinished(winnerUid: string | null) {
      isFinished = Boolean(winnerUid);
      finishedWinnerUid = winnerUid;
      if (isFinished && !disposed && !contextLost) {
        spawnParticles(28, ['#F5C542', '#38BDF8', '#EC4899', '#34D399'], 4.8);
      }
    },
    setSpeakingUids(uids: string[]) {
      speakingUidSet = new Set(uids);
    },
    setQualityTier(tier: GraphicsQualityTier) {
      if (disposed || contextLost) return;
      applyQuality(tier);
    },
    setLowGraphics(low: boolean) {
      if (disposed || contextLost) return;
      applyQuality(low ? 'low' : 'high');
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stopLoop();
      ro.disconnect();
      domElement.removeEventListener('webglcontextlost', handleContextLost, false);
      domElement.removeEventListener('webglcontextrestored', handleContextRestored, false);
      window.removeEventListener('pagehide', handlePageHide);
      disposeObject3D(scene);
      envRT.dispose();
      renderer.dispose();
      try {
        renderer.forceContextLoss();
      } catch {
        // ignore if context was already lost
      }
      if (domElement.parentNode === container) {
        container.removeChild(domElement);
      }
      mark3DSceneExitedCleanly(sceneTag, `drawCalls=${lastDrawCalls}`);
    },
  };
}
