import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { PlayTogetherGameId, VoxelCharacterConfig } from '../../config/gamesConfig';
import { isCharacterGame } from '../../config/gamesConfig';
import {
  getQualityCaps,
  logPerformanceSnapshot,
  mark3DSceneExitedCleanly,
  mark3DSceneStarted,
  type GraphicsQualityTier,
} from '../../lib/graphicsSettings';
import {
  animateVoxelLobbyCharacter,
  buildVoxelCharacter,
  detectSoftwareWebGL,
  disposeObject3D,
  triggerVoxelWave,
  updateVoxelBadge,
  type VoxelCharacterRig,
} from '../voxelCharacter';

export interface LobbyAvatarDescriptor {
  uid: string;
  username: string;
  isReady: boolean;
  isHost: boolean;
  botLabel?: string;
  config: VoxelCharacterConfig;
}

export interface LobbyEngineController {
  setMoveInput: (x: number, y: number) => void;
  dragCamera: (dx: number, dy: number) => void;
  syncPlayers: (players: LobbyAvatarDescriptor[]) => void;
  setSpeakingUids: (uids: string[]) => void;
  triggerWave: (uid: string, emoteLabel?: string) => void;
  dispose: () => void;
}

export interface CreateLobbyEngineOptions {
  container: HTMLElement;
  localUid: string;
  gameId?: PlayTogetherGameId;
  roomCode?: string;
  maxPlayers?: number;
  initialPlayers: LobbyAvatarDescriptor[];
  quality: GraphicsQualityTier;
  onContextLost: () => void;
}

// Reusable scratch vectors (zero per-frame GC allocations)
const _moveDir = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();

function createNeutralFloorTexture(
  maxTextureSize: number,
  maxAnisotropy: number,
  isSpace: boolean
): THREE.CanvasTexture {
  const dim = Math.max(256, Math.min(512, maxTextureSize));
  const canvas = document.createElement('canvas');
  canvas.width = dim;
  canvas.height = dim;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = isSpace ? '#101B33' : '#1E293B';
    ctx.fillRect(0, 0, dim, dim);

    ctx.fillStyle = isSpace ? 'rgba(56, 189, 248, 0.08)' : 'rgba(255, 255, 255, 0.06)';
    ctx.fillRect(0, 0, dim * 0.5, dim * 0.5);
    ctx.fillRect(dim * 0.5, dim * 0.5, dim * 0.5, dim * 0.5);

    ctx.strokeStyle = isSpace ? 'rgba(56, 189, 248, 0.25)' : 'rgba(148, 163, 184, 0.2)';
    ctx.lineWidth = Math.max(1, dim / 256);
    ctx.strokeRect(0, 0, dim, dim);
    ctx.beginPath();
    ctx.moveTo(dim * 0.5, 0);
    ctx.lineTo(dim * 0.5, dim);
    ctx.moveTo(0, dim * 0.5);
    ctx.lineTo(dim, dim * 0.5);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(20, 20);
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function createSkyTexture(maxTextureSize: number, gameId?: PlayTogetherGameId): THREE.CanvasTexture {
  const dim = Math.max(128, Math.min(512, maxTextureSize));
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = dim;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, dim);
    if (gameId === 'space_traitor') {
      grad.addColorStop(0, '#040814');
      grad.addColorStop(0.55, '#0B1633');
      grad.addColorStop(1, '#112246');
    } else if (gameId === 'lucky_fishing') {
      grad.addColorStop(0, '#0C3559');
      grad.addColorStop(0.55, '#1D6FA5');
      grad.addColorStop(1, '#38BDF8');
    } else if (gameId === 'kart_smash') {
      grad.addColorStop(0, '#1B0B2E');
      grad.addColorStop(0.55, '#3B145F');
      grad.addColorStop(1, '#581C87');
    } else {
      grad.addColorStop(0, '#120829');
      grad.addColorStop(0.55, '#25124F');
      grad.addColorStop(1, '#312E81');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 4, dim);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function configSignature(cfg: VoxelCharacterConfig, gameId?: PlayTogetherGameId): string {
  return `${gameId || ''}|${cfg.skinColor}|${cfg.hairStyle}|${cfg.hairColor}|${cfg.outfitColor}|${cfg.accentColor}|${cfg.hat}|${cfg.face}`;
}

export function createLobbyEngine(options: CreateLobbyEngineOptions): LobbyEngineController {
  const { container, localUid, gameId, quality, onContextLost } = options;
  const requestedCaps = getQualityCaps(quality);
  const sceneTag = gameId ? `lobby:voxel:${gameId}` : 'lobby:voxel';
  const showVoxelCharacters = gameId ? isCharacterGame(gameId) : true;

  const renderer = new THREE.WebGLRenderer({
    antialias: requestedCaps.antialias,
    powerPreference: quality === 'low' ? 'low-power' : 'high-performance',
  });

  mark3DSceneStarted(sceneTag);
  const isSoftware = detectSoftwareWebGL(renderer);
  const caps = getQualityCaps(isSoftware ? 'low' : quality);
  const enableShadows = caps.shadows && !isSoftware;
  const glossyEnabled = !isSoftware && caps.tier !== 'low';

  renderer.setPixelRatio(isSoftware ? 1 : Math.min(window.devicePixelRatio || 1, caps.maxDpr));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = enableShadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const initW = Math.max(container.clientWidth, 240);
  const initH = Math.max(container.clientHeight, 240);
  renderer.setSize(initW, initH);
  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  const envRT = pmrem.fromScene(envScene, 0.04);
  envScene.dispose();
  scene.environment = envRT.texture;
  scene.environmentIntensity = caps.tier === 'ultra' ? 1.4 : caps.tier === 'high' ? 1.25 : 1.0;
  pmrem.dispose();

  const skyTexture = createSkyTexture(caps.maxTextureSize, gameId);
  scene.background = skyTexture;
  const fogHex = gameId === 'space_traitor' ? '#0B1633' : '#1E1B4B';
  scene.fog = new THREE.Fog(fogHex, 14, 42);

  const hemi = new THREE.HemisphereLight('#F0F9FF', '#1E293B', 1.0);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight('#FFF7E6', 1.85);
  keyLight.position.set(6, 11, 7);
  if (enableShadows) {
    keyLight.castShadow = true;
    const shadowRes = caps.shadowMapSize;
    keyLight.shadow.mapSize.set(shadowRes, shadowRes);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 28;
    keyLight.shadow.camera.left = -10;
    keyLight.shadow.camera.right = 10;
    keyLight.shadow.camera.top = 10;
    keyLight.shadow.camera.bottom = -10;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.022;
  }
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(
    gameId === 'space_traitor' ? '#38BDF8' : '#F5C542',
    0.95
  );
  rimLight.position.set(-7, 5, -6);
  scene.add(rimLight);

  const floorTex = createNeutralFloorTexture(
    caps.maxTextureSize,
    renderer.capabilities.getMaxAnisotropy(),
    gameId === 'space_traitor'
  );
  const floorMesh = new THREE.Mesh(
    new THREE.CircleGeometry(42, caps.tier === 'low' ? 32 : 48),
    new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.45,
      metalness: 0.25,
    })
  );
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.y = 0;
  floorMesh.receiveShadow = enableShadows;
  scene.add(floorMesh);

  const centerRing = new THREE.Mesh(
    new THREE.RingGeometry(4.2, 4.42, caps.tier === 'low' ? 32 : 48),
    new THREE.MeshStandardMaterial({
      color: gameId === 'space_traitor' ? '#38BDF8' : '#F5C542',
      emissive: gameId === 'space_traitor' ? '#0284C7' : '#D97706',
      emissiveIntensity: 0.9,
      roughness: 0.3,
      metalness: 0.3,
      transparent: true,
      opacity: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  centerRing.rotation.x = -Math.PI / 2;
  centerRing.position.y = 0.015;
  scene.add(centerRing);

  const camera = new THREE.PerspectiveCamera(46, initW / initH, 0.1, 80);

  // High/Ultra-graphics atmospheric arena starlight motes & subtle bloom (real GPU only)
  let lobbyParticles: THREE.Points | null = null;
  let lobbyParticleBaseY: Float32Array | null = null;
  if (!isSoftware && (caps.tier === 'high' || caps.tier === 'ultra')) {
    const count = caps.tier === 'ultra' ? 110 : 72;
    const positions = new Float32Array(count * 3);
    lobbyParticleBaseY = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 2.6 + Math.random() * 11.5;
      positions[i * 3] = Math.cos(ang) * rad;
      positions[i * 3 + 1] = 0.6 + Math.random() * 5.2;
      positions[i * 3 + 2] = Math.sin(ang) * rad;
      lobbyParticleBaseY[i] = positions[i * 3 + 1];
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pMat = new THREE.PointsMaterial({
      color: gameId === 'space_traitor' ? '#7DD3FC' : '#FDE68A',
      size: 0.08,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    lobbyParticles = new THREE.Points(pGeo, pMat);
    scene.add(lobbyParticles);
  }

  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  if (!isSoftware && caps.bloom) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(new THREE.Vector2(initW / 2, initH / 2), 0.28, 0.45, 0.84);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
    composer.setSize(initW, initH);
  }

  interface AvatarActor {
    uid: string;
    rig: VoxelCharacterRig;
    cfgSig: string;
    x: number;
    z: number;
    yaw: number;
    moveIntensity: number;
  }

  const actors = new Map<string, AvatarActor>();
  const playersGroup = new THREE.Group();
  scene.add(playersGroup);

  let speakingUidSet = new Set<string>();

  const ARENA_WALK_RADIUS = 8.5;
  const WALK_SPEED = 3.2;

  let inputX = 0;
  let inputY = 0;
  let cameraYawTarget = 0;
  let cameraYawCurrent = 0;
  let cameraPitchTarget = 0.34;
  let cameraPitchCurrent = 0.34;
  const cameraDist = 4.6;

  const getSpawnTransform = (
    uid: string,
    index: number,
    total: number
  ): { x: number; z: number; yaw: number } => {
    if (uid === localUid) {
      return { x: 0, z: 0.7, yaw: 0 };
    }
    const slotCount = Math.max(2, total);
    const angle = ((index + 1) / slotCount) * Math.PI * 2 + 0.45;
    const radius = 2.25 + (index % 2) * 0.55;
    const x = Math.sin(angle) * radius;
    const z = Math.cos(angle) * radius - 0.75;
    const yaw = Math.atan2(-x, -z);
    return { x, z, yaw };
  };

  const syncPlayers = (players: LobbyAvatarDescriptor[]) => {
    if (!showVoxelCharacters) return;
    const incomingUids = new Set(players.map((p) => p.uid));

    for (const [uid, actor] of actors.entries()) {
      if (!incomingUids.has(uid)) {
        playersGroup.remove(actor.rig.root);
        disposeObject3D(actor.rig.root);
        actors.delete(uid);
      }
    }

    let guestIdx = 0;
    players.slice(0, 10).forEach((p) => {
      const sig = configSignature(p.config, gameId);
      const existing = actors.get(p.uid);
      const slotIndex = p.uid === localUid ? 0 : guestIdx++;

      if (existing) {
        if (existing.cfgSig !== sig) {
          const prevX = existing.x;
          const prevZ = existing.z;
          const prevYaw = existing.yaw;
          const prevWave = existing.rig.waveTimer;
          playersGroup.remove(existing.rig.root);
          disposeObject3D(existing.rig.root);

          const nextRig = buildVoxelCharacter(p.config, {
            gameId,
            glossy: glossyEnabled,
            maxTextureSize: caps.maxTextureSize,
            castShadows: enableShadows,
            badge: {
              name: p.username,
              isReady: p.isReady,
              isHost: p.isHost,
              botLabel: p.botLabel,
            },
          });
          nextRig.root.position.set(prevX, 0, prevZ);
          nextRig.root.rotation.y = prevYaw;
          nextRig.waveTimer = prevWave;
          playersGroup.add(nextRig.root);

          existing.rig = nextRig;
          existing.cfgSig = sig;
        } else {
          updateVoxelBadge(existing.rig, {
            name: p.username,
            isReady: p.isReady,
            isHost: p.isHost,
            botLabel: p.botLabel,
          });
        }
        return;
      }

      const spawn = getSpawnTransform(p.uid, slotIndex, players.length);
      const rig = buildVoxelCharacter(p.config, {
        gameId,
        glossy: glossyEnabled,
        maxTextureSize: caps.maxTextureSize,
        castShadows: enableShadows,
        badge: {
          name: p.username,
          isReady: p.isReady,
          isHost: p.isHost,
          botLabel: p.botLabel,
        },
      });
      rig.root.position.set(spawn.x, 0, spawn.z);
      rig.root.rotation.y = spawn.yaw;
      playersGroup.add(rig.root);

      actors.set(p.uid, {
        uid: p.uid,
        rig,
        cfgSig: sig,
        x: spawn.x,
        z: spawn.z,
        yaw: spawn.yaw,
        moveIntensity: 0,
      });
    });
  };

  syncPlayers(options.initialPlayers);

  let rafId = 0;
  let swTimerId = 0;
  let disposed = false;
  let lost = false;
  let loggedFirstFrame = false;
  let lastDrawCalls = 0;

  if (!isSoftware) {
    try {
      renderer.compile(scene, camera);
    } catch {
      // ignore shader compile warm-up errors
    }
  }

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

  const dom = renderer.domElement;

  const handleContextLost = (event: Event) => {
    event.preventDefault();
    lost = true;
    stopLoop();
    logPerformanceSnapshot(`webglcontextlost (${sceneTag})`, `quality=${caps.tier}`);
    onContextLost();
  };

  const handlePageHide = () => {
    mark3DSceneExitedCleanly(sceneTag, 'pagehide');
  };

  dom.addEventListener('webglcontextlost', handleContextLost, false);
  window.addEventListener('pagehide', handlePageHide);

  const ro = new ResizeObserver((entries) => {
    const rect = entries[0]?.contentRect;
    if (!rect || rect.width < 10 || rect.height < 10 || disposed || lost) return;
    camera.aspect = rect.width / rect.height;
    camera.updateProjectionMatrix();
    renderer.setSize(rect.width, rect.height);
    if (composer) {
      composer.setSize(rect.width, rect.height);
    }
    if (bloomPass) {
      bloomPass.resolution.set(rect.width / 2, rect.height / 2);
    }
  });
  ro.observe(container);

  const startMs = performance.now();
  let prevMs = startMs;
  let lastRenderMs = 0;
  const minFrameMs = Math.max(16, Math.round(1000 / caps.targetFps));

  function scheduleAfterDraw(cb: () => void) {
    if (disposed || lost) return;
    try {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed || lost) {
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
      // fallback
    }
    rafId = requestAnimationFrame(tick);
  }

  function dampAngle(current: number, target: number, lambda: number, dt: number): number {
    let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return current + diff * (1 - Math.exp(-lambda * dt));
  }

  const tick = (now: number) => {
    if (disposed || lost) return;
    if (!isSoftware && now - lastRenderMs < minFrameMs) {
      rafId = requestAnimationFrame(tick);
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - prevMs) * 0.001));
    prevMs = now;
    lastRenderMs = now;
    const elapsed = (now - startMs) * 0.001;

    cameraYawCurrent = THREE.MathUtils.damp(cameraYawCurrent, cameraYawTarget, 10, dt);
    cameraPitchCurrent = THREE.MathUtils.damp(cameraPitchCurrent, cameraPitchTarget, 10, dt);

    const localActor = actors.get(localUid) || actors.values().next().value;
    if (localActor) {
      const mag = Math.min(1, Math.hypot(inputX, inputY));
      if (mag > 0.04) {
        const sinY = Math.sin(cameraYawCurrent);
        const cosY = Math.cos(cameraYawCurrent);
        const wx = inputX * cosY - inputY * sinY;
        const wz = -inputX * sinY - inputY * cosY;
        _moveDir.set(wx, 0, wz);
        if (_moveDir.lengthSq() > 0.0001) {
          _moveDir.normalize();
          let nextX = localActor.x + _moveDir.x * WALK_SPEED * mag * dt;
          let nextZ = localActor.z + _moveDir.z * WALK_SPEED * mag * dt;

          const distSq = nextX * nextX + nextZ * nextZ;
          if (distSq > ARENA_WALK_RADIUS * ARENA_WALK_RADIUS) {
            const dist = Math.sqrt(distSq);
            nextX = (nextX / dist) * ARENA_WALK_RADIUS;
            nextZ = (nextZ / dist) * ARENA_WALK_RADIUS;
          }

          localActor.x = nextX;
          localActor.z = nextZ;

          const targetYaw = Math.atan2(_moveDir.x, _moveDir.z);
          localActor.yaw = dampAngle(localActor.yaw, targetYaw, 11, dt);
          localActor.rig.root.position.set(localActor.x, 0, localActor.z);
          localActor.rig.root.rotation.y = localActor.yaw;
        }
        localActor.moveIntensity = mag;
      } else {
        localActor.moveIntensity = 0;
      }

      _camTarget.set(localActor.x, 1.32, localActor.z);
      const horizDist = Math.cos(cameraPitchCurrent) * cameraDist;
      const vertDist = Math.sin(cameraPitchCurrent) * cameraDist;
      _camDesired.set(
        localActor.x + Math.sin(cameraYawCurrent) * horizDist,
        1.2 + vertDist,
        localActor.z + Math.cos(cameraYawCurrent) * horizDist
      );
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _camDesired.x, 9, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _camDesired.y, 9, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _camDesired.z, 9, dt);
      camera.lookAt(_camTarget);
    }

    for (const actor of actors.values()) {
      animateVoxelLobbyCharacter(
        actor.rig,
        dt,
        elapsed,
        actor.moveIntensity,
        speakingUidSet.has(actor.uid)
      );
    }

    if (lobbyParticles && lobbyParticleBaseY) {
      lobbyParticles.rotation.y = elapsed * 0.08;
      const posAttr = lobbyParticles.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < lobbyParticleBaseY.length; i++) {
        posAttr.setY(i, lobbyParticleBaseY[i] + Math.sin(elapsed * 1.1 + i * 0.7) * 0.22);
      }
      posAttr.needsUpdate = true;
    }

    if (composer && !isSoftware) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }

    if (!loggedFirstFrame) {
      loggedFirstFrame = true;
      lastDrawCalls = renderer.info.render.calls;
      logPerformanceSnapshot(
        `3D rendered (${sceneTag})`,
        `drawCalls=${lastDrawCalls} quality=${caps.tier} players=${actors.size}`
      );
    }

    if (isSoftware) {
      scheduleAfterDraw(() => tick(performance.now()));
    } else {
      rafId = requestAnimationFrame(tick);
    }
  };

  const seedActor = actors.get(localUid) || actors.values().next().value;
  if (seedActor) {
    const horizDist = Math.cos(cameraPitchCurrent) * cameraDist;
    const vertDist = Math.sin(cameraPitchCurrent) * cameraDist;
    camera.position.set(
      seedActor.x + Math.sin(cameraYawCurrent) * horizDist,
      1.2 + vertDist,
      seedActor.z + Math.cos(cameraYawCurrent) * horizDist
    );
    camera.lookAt(seedActor.x, 1.32, seedActor.z);
  }

  rafId = requestAnimationFrame(tick);

  return {
    setMoveInput(x: number, y: number) {
      inputX = THREE.MathUtils.clamp(x, -1, 1);
      inputY = THREE.MathUtils.clamp(y, -1, 1);
    },
    dragCamera(dx: number, dy: number) {
      cameraYawTarget -= dx * 0.0065;
      cameraPitchTarget = THREE.MathUtils.clamp(cameraPitchTarget + dy * 0.0045, 0.1, 0.78);
    },
    syncPlayers,
    setSpeakingUids(uids: string[]) {
      speakingUidSet = new Set(uids);
    },
    triggerWave(uid: string, emoteLabel?: string) {
      const target = actors.get(uid) || actors.get(localUid);
      if (target) {
        triggerVoxelWave(target.rig, 2.0, emoteLabel);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stopLoop();
      ro.disconnect();
      dom.removeEventListener('webglcontextlost', handleContextLost, false);
      window.removeEventListener('pagehide', handlePageHide);

      if (composer) {
        composer.dispose();
        composer = null;
      }
      disposeObject3D(scene);
      skyTexture.dispose();
      floorTex.dispose();
      envRT.dispose();
      renderer.dispose();
      try {
        renderer.forceContextLoss();
      } catch {
        // ignore if already lost
      }
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
      actors.clear();
      mark3DSceneExitedCleanly(sceneTag, `drawCalls=${lastDrawCalls}`);
    },
  };
}
