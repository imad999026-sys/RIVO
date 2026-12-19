import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  AIRLOCK_CHAMBER_CENTER,
  EMERGENCY_TABLE_CENTER,
  SHIP_SECURITY_CAMERAS,
  SHIP_TASKS,
  findShipRoomAt,
  getCafeteriaSpawnPose,
  getMeetingSeatPose,
  resolveShipMovement,
  type ShipRoomId,
} from '../../config/spaceShipMapConfig';
import {
  getQualityCaps,
  stepDownQualityTier,
  type GraphicsQualityTier,
} from '../../lib/graphicsSettings';
import type { VoxelCharacterConfig } from '../../config/gamesConfig';
import {
  animateVoxelCharacter,
  buildVoxelCharacter,
  detectSoftwareWebGL,
  disposeObject3D,
  setVoxelCharacterSpeaking,
  triggerVoxelWave,
  type VoxelCharacterRig,
} from '../voxelCharacter';
import { createSpaceShipTextures, type SpaceShipTextureAtlas } from './shipTextures';
import { buildCinematicSpaceShip, type BuiltSpaceShip } from './shipBuilder';
import { SpaceShipAudioEngine, type SpaceMusicMood } from './spaceAudio';

export interface ClientSpaceTraitorPlayer {
  uid: string;
  username: string;
  isBot: boolean;
  botLabel?: string;
  slotIndex: number;
  suitColor: string;
  accentColor: string;
  colorName: string;
  alive: boolean;
  lifeState: 'ACTIVE' | 'STASIS' | 'EJECTED';
  x: number;
  z: number;
  yaw: number;
  speed: number;
  sprinting: boolean;
  roomId: ShipRoomId;
  activeEmote: string | null;
  emoteUntilMs: number;
  assignedTaskIds: string[];
  completedTaskIds: string[];
}

export interface ClientSpaceStasisBeacon {
  id: string;
  victimUid: string;
  victimName: string;
  suitColor: string;
  roomId: ShipRoomId;
  x: number;
  z: number;
  reported: boolean;
  createdAtMs: number;
}

export interface ClientSpaceSabotage {
  type: 'REACTOR' | 'OXYGEN' | 'LIGHTS';
  title: string;
  roomId: ShipRoomId;
  x: number;
  z: number;
  startedAtMs: number;
  expiresAtMs: number;
}

export interface ClientSpaceMeeting {
  id: string;
  callerUid: string;
  callerName: string;
  reason: 'EMERGENCY' | 'STASIS_REPORT';
  reportedVictimName: string | null;
  startedAtMs: number;
  endsAtMs: number;
  votes: Record<string, string>;
}

export interface ClientSpaceEjection {
  ejectedUid: string | null;
  ejectedName: string | null;
  ejectedSuitColor: string | null;
  wasTraitor: boolean | null;
  reason: 'EJECTED' | 'TIE' | 'SKIPPED';
  voteTally: Record<string, number>;
  startedAtMs: number;
  endsAtMs: number;
}

export interface SafeSpaceTraitorView {
  phase: 'INTRO' | 'ROLE_REVEAL' | 'EXPLORE' | 'MEETING' | 'EJECTION' | 'ENDED';
  phaseStartedAtMs: number;
  phaseEndsAtMs: number;
  myRole: 'CREW' | 'TRAITOR';
  fellowTraitorUids: string[];
  revealedRoles: Record<string, 'CREW' | 'TRAITOR'> | null;
  players: Record<string, ClientSpaceTraitorPlayer>;
  myAssignedTaskIds: string[];
  myCompletedTaskIds: string[];
  myStasisCooldownUntilMs: number;
  tasksCompleted: number;
  tasksGoal: number;
  sabotage: ClientSpaceSabotage | null;
  sabotageCooldownUntilMs: number;
  meetingCooldownUntilMs: number;
  stasisBeacons: ClientSpaceStasisBeacon[];
  meeting: ClientSpaceMeeting | null;
  ejection: ClientSpaceEjection | null;
  winnerTeam: 'CREW' | 'TRAITOR' | null;
  winReason: string | null;
  lastEventText: string;
  eventSeq: number;
}

export interface SpaceSnapshotPlayer {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  sprinting: boolean;
  roomId: ShipRoomId;
  alive: boolean;
  lifeState: 'ACTIVE' | 'STASIS' | 'EJECTED';
  activeEmote: string | null;
}

export interface SpaceMoveEmitPayload {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  sprinting: boolean;
}

export interface SpaceEngineLocalTelemetry {
  x: number;
  z: number;
  yaw: number;
  roomId: ShipRoomId;
  fps: number;
  effectiveTier: GraphicsQualityTier;
}

export interface SpaceTraitorEngineOptions {
  container: HTMLElement;
  localUid: string;
  quality: GraphicsQualityTier;
  initialState: SafeSpaceTraitorView;
  onLocalMove: (payload: SpaceMoveEmitPayload) => void;
  onTelemetry?: (t: SpaceEngineLocalTelemetry) => void;
  onQualityAutoStepDown?: (newTier: GraphicsQualityTier) => void;
  onContextLost?: () => void;
}

const CinematicGradeDofShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uTime: { value: 0 },
    uDofAmount: { value: 0 },
    uVignette: { value: 0.28 },
    uGrain: { value: 0.022 },
    uRedAlert: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime;
    uniform float uDofAmount;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uRedAlert;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 centered = vUv - vec2(0.5);
      float radial = length(centered * vec2(1.15, 1.0));

      vec4 base = texture2D(tDiffuse, vUv);
      vec3 col = base.rgb;
      if (uDofAmount > 0.01) {
        float blurStrength = smoothstep(0.16, 0.62, radial) * uDofAmount * 3.2;
        vec2 texel = blurStrength / max(uResolution, vec2(1.0));
        vec3 acc = col * 0.36;
        acc += texture2D(tDiffuse, vUv + vec2(texel.x, texel.y)).rgb * 0.16;
        acc += texture2D(tDiffuse, vUv + vec2(-texel.x, texel.y)).rgb * 0.16;
        acc += texture2D(tDiffuse, vUv + vec2(texel.x, -texel.y)).rgb * 0.16;
        acc += texture2D(tDiffuse, vUv + vec2(-texel.x, -texel.y)).rgb * 0.16;
        col = acc;
      }

      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 shadowTint = vec3(0.91, 1.02, 1.08);
      vec3 highTint   = vec3(1.06, 0.99, 0.92);
      col *= mix(shadowTint, highTint, smoothstep(0.18, 0.78, luma));

      if (uRedAlert > 0.01) {
        float alertRim = smoothstep(0.32, 0.85, radial) * uRedAlert;
        col = mix(col, vec3(1.0, 0.14, 0.16), alertRim * 0.24);
      }

      float vig = 1.0 - smoothstep(0.38, 0.92, radial) * uVignette;
      col *= vig;

      float n = hash12(vUv * uResolution + vec2(fract(uTime * 19.3) * 100.0)) - 0.5;
      col += n * uGrain;

      gl_FragColor = vec4(max(col, 0.0), base.a);
    }
  `,
};

interface CrewVisualEntry {
  uid: string;
  rig: VoxelCharacterRig;
  shadowPlane: THREE.Mesh;
  suitColor: string;
  curX: number;
  curZ: number;
  curY: number;
  curYaw: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  speed: number;
  sprinting: boolean;
  alive: boolean;
  lifeState: 'ACTIVE' | 'STASIS' | 'EJECTED';
  lastEmoteKey: string;
  footstepAccum: number;
}

interface StasisVisualEntry {
  id: string;
  group: THREE.Group;
  ringMesh: THREE.Mesh;
  baseY: number;
}

function makeSpacesuitVoxelConfig(suitColor: string, accentColor: string): VoxelCharacterConfig {
  return {
    skinColor: '#F5CBA7',
    hairStyle: 'visor',
    hairColor: '#1E293B',
    outfitColor: suitColor,
    accentColor,
    hat: 'astro',
    face: 'focused',
  };
}

function angleDiff(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class SpaceTraitor3DEngine {
  private container: HTMLElement;
  private localUid: string;
  private quality: GraphicsQualityTier;
  private isSoftwareGl = false;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pmremGenerator: THREE.PMREMGenerator;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gradePass: ShaderPass | null = null;

  private textures: SpaceShipTextureAtlas;
  private ship: BuiltSpaceShip;
  private audio: SpaceShipAudioEngine;

  private crewGroup = new THREE.Group();
  private beaconsGroup = new THREE.Group();
  private crewEntries = new Map<string, CrewVisualEntry>();
  private beaconEntries = new Map<string, StasisVisualEntry>();
  private sharedShadowGeo: THREE.PlaneGeometry;
  private sharedShadowMat: THREE.MeshBasicMaterial;
  private localRimLight: THREE.PointLight | null = null;

  private state: SafeSpaceTraitorView;
  private prevPhase: SafeSpaceTraitorView['phase'] | null = null;
  private prevTasksCompleted = 0;
  private speakingUids = new Set<string>();

  private joyX = 0;
  private joyZ = 0;
  private keys = new Set<string>();
  private sprintHeld = false;
  private camYaw = 0;
  private camPitch = 0.36;
  private camDesiredDist = 4.9;
  private camCurrentDist = 4.6;
  private securityCamIndex: number | null = null;
  private spectateTargetUid: string | null = null;
  private currentDofAmount = 0;

  private raycaster = new THREE.Raycaster();
  private tmpOrigin = new THREE.Vector3();
  private tmpDesiredCam = new THREE.Vector3();
  private tmpRayDir = new THREE.Vector3();
  private tmpLookAt = new THREE.Vector3();
  private tmpCamTargetPos = new THREE.Vector3();

  private rafId: number | null = null;
  private softwareTimeoutId: number | null = null;
  private disposed = false;
  private clockStartMs = performance.now();
  private lastFrameMs = performance.now();
  private lastScreenUpdateSec = -1;
  private lastMoveEmitMs = 0;
  private lastTelemetryMs = 0;
  private fpsAccumTime = 0;
  private fpsAccumFrames = 0;
  private currentFps = 60;
  private lowFpsStrikes = 0;
  private airlockWhooshPlayedForPhaseMs = 0;

  private onLocalMove: (payload: SpaceMoveEmitPayload) => void;
  private onTelemetry?: (t: SpaceEngineLocalTelemetry) => void;
  private onQualityAutoStepDown?: (newTier: GraphicsQualityTier) => void;
  private onContextLost?: () => void;

  private resizeObserver: ResizeObserver | null = null;
  private handleKeyDownBound: (e: KeyboardEvent) => void;
  private handleKeyUpBound: (e: KeyboardEvent) => void;
  private handleContextLostBound: (e: Event) => void;

  constructor(opts: SpaceTraitorEngineOptions) {
    this.container = opts.container;
    this.localUid = opts.localUid;
    this.quality = opts.quality;
    this.state = opts.initialState;
    this.prevTasksCompleted = opts.initialState.tasksCompleted;
    this.onLocalMove = opts.onLocalMove;
    this.onTelemetry = opts.onTelemetry;
    this.onQualityAutoStepDown = opts.onQualityAutoStepDown;
    this.onContextLost = opts.onContextLost;

    const width = Math.max(320, this.container.clientWidth || window.innerWidth);
    const height = Math.max(240, this.container.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: this.quality !== 'low',
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.isSoftwareGl = detectSoftwareWebGL(this.renderer);

    const caps = getQualityCaps(this.isSoftwareGl ? 'low' : this.quality);
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, caps.maxDpr)
    );
    this.renderer.setSize(width, height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = this.quality !== 'low' && !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    this.container.appendChild(canvas);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x060c18, this.quality === 'low' ? 0.012 : 0.0145);

    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.15, 220);

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRenderTarget = this.pmremGenerator.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity =
      this.quality === 'ultra' ? 1.48 : this.quality === 'high' ? 1.3 : 1.0;
    roomEnv.dispose();

    const maxAniso = Math.min(
      caps.anisotropy,
      this.renderer.capabilities.getMaxAnisotropy() || 1
    );
    this.textures = createSpaceShipTextures(this.quality, maxAniso);
    this.scene.background = this.textures.skyboxTexture;

    this.ship = buildCinematicSpaceShip({
      textures: this.textures,
      quality: this.quality,
      isSoftwareGl: this.isSoftwareGl,
    });
    this.scene.add(this.ship.root);

    this.sharedShadowGeo = new THREE.PlaneGeometry(1.45, 1.45);
    this.sharedShadowGeo.rotateX(-Math.PI / 2);
    this.sharedShadowMat = new THREE.MeshBasicMaterial({
      map: this.textures.contactShadow,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });

    this.scene.add(this.crewGroup);
    this.scene.add(this.beaconsGroup);

    if (this.quality !== 'low' && !this.isSoftwareGl) {
      this.localRimLight = new THREE.PointLight(0x38bdf8, 1.6, 8.5, 1.6);
      this.localRimLight.position.set(0, 2.2, 0);
      this.scene.add(this.localRimLight);
    }

    if ((this.quality === 'high' || this.quality === 'ultra') && !this.isSoftwareGl) {
      this.setupPostProcessing(width, height);
    }

    this.audio = new SpaceShipAudioEngine();

    this.syncCrewVisuals(this.state);
    this.syncStasisBeacons(this.state);
    this.handlePhaseTransition(this.state);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    this.handleKeyDownBound = (e) => {
      if (this.isTypingInInput(e.target)) return;
      const code = e.code;
      if (
        code === 'KeyW' ||
        code === 'KeyA' ||
        code === 'KeyS' ||
        code === 'KeyD' ||
        code === 'KeyQ' ||
        code === 'KeyE' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'ShiftLeft' ||
        code === 'ShiftRight'
      ) {
        this.keys.add(code);
        this.audio.unlock();
      }
    };
    this.handleKeyUpBound = (e) => {
      this.keys.delete(e.code);
    };
    window.addEventListener('keydown', this.handleKeyDownBound);
    window.addEventListener('keyup', this.handleKeyUpBound);

    this.handleContextLostBound = (e) => {
      e.preventDefault();
      this.onContextLost?.();
    };
    canvas.addEventListener('webglcontextlost', this.handleContextLostBound, false);

    this.scheduleNextFrame();
  }

  private isTypingInInput(target: EventTarget | null): boolean {
    if (!target || !(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
  }

  private setupPostProcessing(width: number, height: number): void {
    this.disposeComposer();
    const composer = new EffectComposer(this.renderer);
    composer.setSize(width, height);

    const renderPass = new RenderPass(this.scene, this.camera);
    composer.addPass(renderPass);

    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.38,
      0.55,
      0.8
    );
    composer.addPass(bloomPass);

    const gradePass = new ShaderPass(CinematicGradeDofShader);
    gradePass.uniforms.uResolution.value.set(width, height);
    composer.addPass(gradePass);

    const outputPass = new OutputPass();
    composer.addPass(outputPass);

    this.composer = composer;
    this.bloomPass = bloomPass;
    this.gradePass = gradePass;
  }

  private disposeComposer(): void {
    if (this.bloomPass) {
      this.bloomPass.dispose();
      this.bloomPass = null;
    }
    if (this.gradePass) {
      this.gradePass.dispose();
      this.gradePass = null;
    }
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(320, this.container.clientWidth || window.innerWidth);
    const height = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    if (this.composer) {
      this.composer.setSize(width, height);
    }
    if (this.gradePass) {
      this.gradePass.uniforms.uResolution.value.set(width, height);
    }
  }

  public unlockAudio(): void {
    this.audio.unlock();
  }

  public setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  public setMoveInput(dx: number, dz: number): void {
    this.joyX = Math.max(-1, Math.min(1, dx));
    this.joyZ = Math.max(-1, Math.min(1, dz));
    if (Math.hypot(dx, dz) > 0.1) {
      this.audio.unlock();
    }
  }

  public setSprint(active: boolean): void {
    this.sprintHeld = active;
  }

  public addCameraDrag(deltaYaw: number, deltaPitch: number): void {
    this.camYaw -= deltaYaw;
    // Normalize yaw cleanly without precision drift
    if (this.camYaw > Math.PI * 2 || this.camYaw < -Math.PI * 2) {
      this.camYaw = ((this.camYaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    }
    this.camPitch = Math.max(0.08, Math.min(1.04, this.camPitch + deltaPitch));
  }

  public flipCamera180(): void {
    this.camYaw = (this.camYaw + Math.PI) % (Math.PI * 2);
  }

  public resetCamera(): void {
    const localEntry = this.crewEntries.get(this.localUid);
    // Align camera smoothly behind character facing direction
    this.camYaw = localEntry ? localEntry.curYaw + Math.PI : 0;
    this.camPitch = 0.36;
    this.camDesiredDist = 4.9;
  }

  public adjustCameraZoom(delta: number): void {
    this.camDesiredDist = Math.max(2.9, Math.min(6.8, this.camDesiredDist + delta));
  }

  public getCameraPose(): { yaw: number; pitch: number; dist: number } {
    return { yaw: this.camYaw, pitch: this.camPitch, dist: this.camDesiredDist };
  }

  public setSpeakingUids(uids: Iterable<string>): void {
    this.speakingUids = new Set(uids);
  }

  public setSecurityCamera(index: number | null): void {
    if (index === null || index < 0 || index >= SHIP_SECURITY_CAMERAS.length) {
      this.securityCamIndex = null;
    } else {
      this.securityCamIndex = index;
    }
  }

  public setSpectateTarget(uid: string | null): void {
    this.spectateTargetUid = uid;
  }

  public playTaskCompleteSound(): void {
    this.audio.playTaskComplete();
  }

  public applyRoomState(nextState: SafeSpaceTraitorView): void {
    if (this.disposed) return;
    if (nextState.tasksCompleted > this.prevTasksCompleted) {
      this.audio.playTaskComplete();
    }
    this.prevTasksCompleted = nextState.tasksCompleted;
    this.state = nextState;
    this.syncCrewVisuals(nextState);
    this.syncStasisBeacons(nextState);
    this.handlePhaseTransition(nextState);
  }

  public applyMovementSnapshot(playersMap: Record<string, SpaceSnapshotPlayer>): void {
    if (this.disposed) return;
    for (const [uid, snap] of Object.entries(playersMap)) {
      const entry = this.crewEntries.get(uid);
      if (!entry) continue;
      entry.alive = snap.alive;
      entry.lifeState = snap.lifeState;

      if (uid === this.localUid && this.state.phase === 'EXPLORE') {
        const err = Math.hypot(snap.x - entry.curX, snap.z - entry.curZ);
        if (err > 2.4) {
          entry.curX = snap.x;
          entry.curZ = snap.z;
          entry.targetX = snap.x;
          entry.targetZ = snap.z;
        }
      } else {
        const snapDist = Math.hypot(snap.x - entry.curX, snap.z - entry.curZ);
        if (snapDist > 6) {
          entry.curX = snap.x;
          entry.curZ = snap.z;
          entry.curYaw = snap.yaw;
        }
        entry.targetX = snap.x;
        entry.targetZ = snap.z;
        entry.targetYaw = snap.yaw;
        entry.speed = snap.speed;
        entry.sprinting = snap.sprinting;
      }

      if (snap.activeEmote && snap.activeEmote !== entry.lastEmoteKey) {
        entry.lastEmoteKey = snap.activeEmote;
        triggerVoxelWave(entry.rig, 2.2, snap.activeEmote);
      } else if (!snap.activeEmote) {
        entry.lastEmoteKey = '';
      }
    }
  }

  private handlePhaseTransition(st: SafeSpaceTraitorView): void {
    if (this.prevPhase === st.phase) return;
    const prev = this.prevPhase;
    this.prevPhase = st.phase;

    if (st.phase === 'ROLE_REVEAL') {
      this.securityCamIndex = null;
      this.audio.playRoleRevealSting(st.myRole === 'TRAITOR');
    } else if (st.phase === 'MEETING') {
      this.securityCamIndex = null;
      this.audio.playMeetingHorn();
    } else if (st.phase === 'EJECTION') {
      this.securityCamIndex = null;
      this.airlockWhooshPlayedForPhaseMs = 0;
    } else if (st.phase === 'EXPLORE' && prev !== 'EXPLORE') {
      const me = st.players[this.localUid];
      const entry = this.crewEntries.get(this.localUid);
      if (me && entry) {
        entry.curX = me.x;
        entry.curZ = me.z;
        entry.curY = 0;
        entry.targetX = me.x;
        entry.targetZ = me.z;
        entry.curYaw = me.yaw;
        this.camYaw = me.yaw + Math.PI;
      }
    }
  }

  private syncCrewVisuals(st: SafeSpaceTraitorView): void {
    const incomingUids = new Set(Object.keys(st.players));

    for (const [uid, entry] of this.crewEntries.entries()) {
      if (!incomingUids.has(uid)) {
        this.crewGroup.remove(entry.rig.root);
        this.crewGroup.remove(entry.shadowPlane);
        disposeObject3D(entry.rig.root);
        this.crewEntries.delete(uid);
      }
    }

    for (const p of Object.values(st.players)) {
      let entry = this.crewEntries.get(p.uid);
      if (!entry) {
        const rig = buildVoxelCharacter(
          makeSpacesuitVoxelConfig(p.suitColor, p.accentColor),
          {
            gameId: 'space_traitor',
            glossy: this.quality !== 'low',
            castShadows: this.quality !== 'low' && !this.isSoftwareGl,
            maxTextureSize:
              this.quality === 'ultra' || this.quality === 'high' ? 1024 : 512,
            badge: {
              name: p.username,
              botLabel: p.isBot ? p.botLabel || 'Practice' : undefined,
            },
          }
        );
        rig.root.position.set(p.x, 0, p.z);
        rig.root.rotation.y = p.yaw;
        this.crewGroup.add(rig.root);

        const shadowPlane = new THREE.Mesh(this.sharedShadowGeo, this.sharedShadowMat);
        shadowPlane.position.set(p.x, 0.025, p.z);
        this.crewGroup.add(shadowPlane);

        entry = {
          uid: p.uid,
          rig,
          shadowPlane,
          suitColor: p.suitColor,
          curX: p.x,
          curZ: p.z,
          curY: 0,
          curYaw: p.yaw,
          targetX: p.x,
          targetZ: p.z,
          targetYaw: p.yaw,
          speed: p.speed,
          sprinting: p.sprinting,
          alive: p.alive,
          lifeState: p.lifeState,
          lastEmoteKey: p.activeEmote || '',
          footstepAccum: 0,
        };
        this.crewEntries.set(p.uid, entry);
      } else {
        entry.alive = p.alive;
        entry.lifeState = p.lifeState;
        if (p.uid !== this.localUid || st.phase !== 'EXPLORE') {
          entry.targetX = p.x;
          entry.targetZ = p.z;
          entry.targetYaw = p.yaw;
          entry.speed = p.speed;
          entry.sprinting = p.sprinting;
        }
        if (p.activeEmote && p.activeEmote !== entry.lastEmoteKey) {
          entry.lastEmoteKey = p.activeEmote;
          triggerVoxelWave(entry.rig, 2.2, p.activeEmote);
        }
      }
    }
  }

  private syncStasisBeacons(st: SafeSpaceTraitorView): void {
    const activeIds = new Set(st.stasisBeacons.filter((b) => !b.reported).map((b) => b.id));

    for (const [id, vis] of this.beaconEntries.entries()) {
      if (!activeIds.has(id)) {
        this.beaconsGroup.remove(vis.group);
        disposeObject3D(vis.group);
        this.beaconEntries.delete(id);
      }
    }

    for (const beacon of st.stasisBeacons) {
      if (beacon.reported || this.beaconEntries.has(beacon.id)) continue;

      const group = new THREE.Group();
      group.position.set(beacon.x, 0, beacon.z);

      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.76, 0.86, 0.14, 18),
        new THREE.MeshStandardMaterial({
          color: 0x1e293b,
          metalness: 0.72,
          roughness: 0.34,
        })
      );
      base.position.y = 0.07;
      group.add(base);

      const field = new THREE.Mesh(
        new THREE.CylinderGeometry(0.62, 0.62, 1.85, 18, 1, true),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(beacon.suitColor),
          emissive: new THREE.Color(0x38bdf8),
          emissiveIntensity: 0.9,
          transparent: true,
          opacity: 0.34,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      field.position.y = 1.05;
      group.add(field);

      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.28, 0),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(beacon.suitColor),
          emissive: new THREE.Color(beacon.suitColor),
          emissiveIntensity: 1.5,
          roughness: 0.25,
        })
      );
      core.position.y = 1.15;
      group.add(core);

      const ringMesh = new THREE.Mesh(
        new THREE.TorusGeometry(0.72, 0.04, 10, 28),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.92,
        })
      );
      ringMesh.rotation.x = Math.PI / 2;
      ringMesh.position.y = 0.9;
      group.add(ringMesh);

      this.beaconsGroup.add(group);
      this.beaconEntries.set(beacon.id, { id: beacon.id, group, ringMesh, baseY: 0.9 });
    }
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.softwareTimeoutId = window.setTimeout(() => {
        if (!this.disposed) {
          this.rafId = requestAnimationFrame(this.tick);
        }
      }, 33);
    } else {
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (nowMs: number): void => {
    if (this.disposed) return;

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    const elapsedSec = (nowMs - this.clockStartMs) / 1000;

    this.fpsAccumTime += dt;
    this.fpsAccumFrames += 1;
    if (this.fpsAccumTime >= 1.5) {
      this.currentFps = Math.round(this.fpsAccumFrames / this.fpsAccumTime);
      this.fpsAccumTime = 0;
      this.fpsAccumFrames = 0;

      if (!this.isSoftwareGl && this.currentFps < 27) {
        this.lowFpsStrikes += 1;
        if (this.lowFpsStrikes >= 2) {
          this.lowFpsStrikes = 0;
          this.stepDownQuality();
        }
      } else {
        this.lowFpsStrikes = 0;
      }
    }

    if (elapsedSec - this.lastScreenUpdateSec > 0.085) {
      this.lastScreenUpdateSec = elapsedSec;
      this.textures.updateAnimatedScreens(elapsedSec, Boolean(this.state.sabotage));
    }

    const myPending = new Set(
      this.state.myAssignedTaskIds.filter((id) => !this.state.myCompletedTaskIds.includes(id))
    );
    for (const task of SHIP_TASKS) {
      const beacon = this.ship.taskBeacons.get(task.id);
      if (beacon) {
        const show = this.state.phase === 'EXPLORE' && myPending.has(task.id);
        beacon.visible = show;
        if (show) {
          beacon.position.y = 2.08 + Math.sin(elapsedSec * 4.2 + task.x) * 0.16;
          beacon.rotation.y = elapsedSec * 2.1;
        }
      }
    }

    for (const bVis of this.beaconEntries.values()) {
      bVis.ringMesh.position.y = bVis.baseY + Math.sin(elapsedSec * 3.5) * 0.36;
      bVis.ringMesh.rotation.z = elapsedSec * 1.4;
    }

    let airlockOpenAmount = 0;
    let targetDof = 0;
    const phase = this.state.phase;
    const phaseElapsedSec = Math.max(0, (Date.now() - this.state.phaseStartedAtMs) / 1000);

    if (phase === 'INTRO') {
      targetDof = 0.72;
      this.updateIntroCutscene(dt, elapsedSec, phaseElapsedSec);
    } else if (phase === 'ROLE_REVEAL') {
      targetDof = 0.85;
      this.updateRoleRevealCutscene(dt, elapsedSec, phaseElapsedSec);
    } else if (phase === 'MEETING') {
      targetDof = 0.55;
      this.updateMeetingCutscene(dt, elapsedSec);
    } else if (phase === 'EJECTION') {
      targetDof = 0.75;
      airlockOpenAmount = this.updateEjectionCutscene(dt, elapsedSec, phaseElapsedSec);
    } else if (phase === 'ENDED') {
      targetDof = 0.52;
      this.updateEndingCutscene(dt, elapsedSec);
    } else {
      targetDof = 0;
      this.updateExploreGameplay(dt, elapsedSec, nowMs);
    }

    const localEntry = this.crewEntries.get(this.localUid);
    const localPos = localEntry
      ? { x: localEntry.curX, z: localEntry.curZ }
      : { x: 0, z: 0 };

    const crewPositions: { x: number; z: number }[] = [];
    for (const c of this.crewEntries.values()) {
      if (c.alive) crewPositions.push({ x: c.curX, z: c.curZ });
    }

    this.ship.update({
      dt,
      elapsedSec,
      crewPositions,
      localPos,
      sabotageActive: Boolean(this.state.sabotage),
      sabotageType: this.state.sabotage?.type || null,
      airlockOpenAmount,
      onDoorAudio: (dist) => this.audio.playDoorSlide(dist),
    });

    if (this.localRimLight && localEntry) {
      this.localRimLight.position.set(localEntry.curX, 2.35, localEntry.curZ);
      this.localRimLight.color.setHex(this.state.sabotage ? 0xff4444 : 0x38bdf8);
    }

    const localRoom = findShipRoomAt(localPos.x, localPos.z);
    const mood: SpaceMusicMood =
      phase === 'INTRO'
        ? 'INTRO'
        : phase === 'ROLE_REVEAL'
          ? 'ROLE'
          : phase === 'MEETING'
            ? 'MEETING'
            : phase === 'EJECTION'
              ? 'EJECTION'
              : phase === 'ENDED'
                ? this.state.winnerTeam === this.state.myRole
                  ? 'VICTORY'
                  : 'DEFEAT'
                : this.state.sabotage
                  ? 'SABOTAGE'
                  : 'EXPLORE';
    this.audio.updateAmbience(localRoom, mood, elapsedSec);

    if (nowMs - this.lastTelemetryMs >= 100) {
      this.lastTelemetryMs = nowMs;
      this.onTelemetry?.({
        x: localPos.x,
        z: localPos.z,
        yaw: localEntry ? localEntry.curYaw : 0,
        roomId: localRoom,
        fps: this.currentFps,
        effectiveTier: this.quality,
      });
    }

    this.currentDofAmount = THREE.MathUtils.damp(this.currentDofAmount, targetDof, 4.5, dt);
    if (this.composer && this.gradePass) {
      this.gradePass.uniforms.uTime.value = elapsedSec;
      this.gradePass.uniforms.uDofAmount.value = this.currentDofAmount;
      this.gradePass.uniforms.uRedAlert.value = this.state.sabotage
        ? 0.5 + 0.5 * Math.sin(elapsedSec * 6.5)
        : 0;
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.scheduleNextFrame();
  };

  private stepDownQuality(): void {
    const next = stepDownQualityTier(this.quality);
    if (!next) return;
    this.quality = next;
    const nextCaps = getQualityCaps(next);
    if (!nextCaps.bloom) {
      this.disposeComposer();
    }
    if (next === 'low') {
      this.renderer.shadowMap.enabled = false;
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, nextCaps.maxDpr));
    this.scene.environmentIntensity =
      next === 'ultra' ? 1.48 : next === 'high' ? 1.3 : 1.0;
    this.onQualityAutoStepDown?.(next);
  }

  private updateExploreGameplay(dt: number, elapsedSec: number, nowMs: number): void {
    this.ship.setExteriorVisible(false);

    if (this.keys.has('KeyQ')) {
      this.addCameraDrag(-dt * 2.1, 0);
    }
    if (this.keys.has('KeyE')) {
      this.addCameraDrag(dt * 2.1, 0);
    }

    const localEntry = this.crewEntries.get(this.localUid);
    if (localEntry) {
      if (localEntry.alive) {
        let inX = this.joyX;
        let inZ = this.joyZ;
        if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) inX -= 1;
        if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) inX += 1;
        if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) inZ -= 1;
        if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) inZ += 1;

        const mag = Math.hypot(inX, inZ);
        const sprinting =
          this.sprintHeld || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

        if (mag > 0.08 && this.securityCamIndex === null) {
          const nx = inX / Math.max(1, mag);
          const nz = inZ / Math.max(1, mag);
          const moveScale = Math.min(1, mag);
          const moveSpeed = (sprinting ? 8.2 : 5.4) * moveScale;

          const sinY = Math.sin(this.camYaw);
          const cosY = Math.cos(this.camYaw);
          const worldDx = nx * cosY + nz * sinY;
          const worldDz = -nx * sinY + nz * cosY;

          const desiredX = localEntry.curX + worldDx * moveSpeed * dt;
          const desiredZ = localEntry.curZ + worldDz * moveSpeed * dt;
          const resolved = resolveShipMovement(localEntry.curX, localEntry.curZ, desiredX, desiredZ);

          localEntry.curX = resolved.x;
          localEntry.curZ = resolved.z;
          const targetYaw = Math.atan2(worldDx, worldDz);
          localEntry.curYaw += angleDiff(targetYaw, localEntry.curYaw) * Math.min(1, dt * 12);
          localEntry.speed = moveSpeed;
          localEntry.sprinting = sprinting;

          localEntry.footstepAccum += dt * (sprinting ? 3.2 : 2.2);
          if (localEntry.footstepAccum >= 1) {
            localEntry.footstepAccum = 0;
            this.audio.playFootstep(sprinting);
          }
        } else {
          localEntry.speed = THREE.MathUtils.damp(localEntry.speed, 0, 12, dt);
          localEntry.sprinting = false;
        }

        if (nowMs - this.lastMoveEmitMs >= 66) {
          this.lastMoveEmitMs = nowMs;
          this.onLocalMove({
            x: Number(localEntry.curX.toFixed(2)),
            z: Number(localEntry.curZ.toFixed(2)),
            yaw: Number(localEntry.curYaw.toFixed(3)),
            speed: Number(localEntry.speed.toFixed(2)),
            sprinting: localEntry.sprinting,
          });
        }
      } else {
        localEntry.speed = 0;
      }
    }

    for (const entry of this.crewEntries.values()) {
      const visible = entry.alive;
      entry.rig.root.visible = visible;
      entry.shadowPlane.visible = visible;
      if (!visible) continue;

      if (entry.uid !== this.localUid) {
        const lerpAlpha = Math.min(1, dt * 11);
        entry.curX = THREE.MathUtils.lerp(entry.curX, entry.targetX, lerpAlpha);
        entry.curZ = THREE.MathUtils.lerp(entry.curZ, entry.targetZ, lerpAlpha);
        entry.curYaw += angleDiff(entry.targetYaw, entry.curYaw) * Math.min(1, dt * 10);
      }

      entry.rig.root.position.set(entry.curX, 0, entry.curZ);
      entry.rig.root.rotation.set(0, entry.curYaw, 0);
      entry.shadowPlane.position.set(entry.curX, 0.025, entry.curZ);

      const isMoving = entry.speed > 0.35;
      if (entry.rig.waveTimer > 0) {
        entry.rig.waveTimer = Math.max(0, entry.rig.waveTimer - dt);
      }
      const animState = isMoving ? 'walk' : entry.rig.waveTimer > 0 ? 'celebrate' : 'idle';
      const animSpeedScale = entry.sprinting ? 1.4 : 1.0;
      animateVoxelCharacter(entry.rig, elapsedSec * animSpeedScale, animState, entry.rig.phaseOffset);
      setVoxelCharacterSpeaking(entry.rig, this.speakingUids.has(entry.uid), elapsedSec);
    }

    if (this.securityCamIndex !== null) {
      const camDef = SHIP_SECURITY_CAMERAS[this.securityCamIndex];
      this.ship.setVisibleRooms(camDef.roomId, false);
      this.camera.position.set(camDef.pos[0], camDef.pos[1], camDef.pos[2]);
      const pan = Math.sin(elapsedSec * 0.55) * 1.4;
      this.camera.lookAt(camDef.lookAt[0] + pan, camDef.lookAt[1], camDef.lookAt[2]);
      return;
    }

    let followTarget = localEntry && localEntry.alive ? localEntry : null;
    if (!followTarget && this.spectateTargetUid) {
      const chosen = this.crewEntries.get(this.spectateTargetUid);
      if (chosen && chosen.alive) followTarget = chosen;
    }
    if (!followTarget) {
      for (const c of this.crewEntries.values()) {
        if (c.alive) {
          followTarget = c;
          break;
        }
      }
    }

    const focusX = followTarget ? followTarget.curX : 0;
    const focusZ = followTarget ? followTarget.curZ : 0;
    const activeRoom = findShipRoomAt(focusX, focusZ);
    this.ship.setVisibleRooms(activeRoom, false);

    const desiredDist = this.camDesiredDist;
    const horizDist = Math.cos(this.camPitch) * desiredDist;
    const vertOffset = 1.65 + Math.sin(this.camPitch) * desiredDist;

    this.tmpOrigin.set(focusX, 1.58, focusZ);
    this.tmpDesiredCam.set(
      focusX + Math.sin(this.camYaw) * horizDist,
      vertOffset,
      focusZ + Math.cos(this.camYaw) * horizDist
    );

    this.tmpRayDir.subVectors(this.tmpDesiredCam, this.tmpOrigin);
    const fullLen = this.tmpRayDir.length();
    let clampedDist = fullLen;

    // Only raycast against currently visible room wall meshes (checking full ancestor chain) so hidden rooms never snap the camera during 360° rotation
    const visibleWallMeshes = this.ship.wallCollisionMeshes.filter((mesh) => {
      let cur: THREE.Object3D | null = mesh;
      while (cur) {
        if (!cur.visible) return false;
        cur = cur.parent;
      }
      return true;
    });
    if (fullLen > 0.05 && visibleWallMeshes.length > 0) {
      this.tmpRayDir.divideScalar(fullLen);
      this.raycaster.set(this.tmpOrigin, this.tmpRayDir);
      this.raycaster.near = 0.25;
      this.raycaster.far = fullLen;
      const hits = this.raycaster
        .intersectObjects(visibleWallMeshes, false)
        .filter((h) => h.distance >= 0.65);
      if (hits.length > 0) {
        clampedDist = Math.max(1.45, Math.min(fullLen, hits[0].distance - 0.34));
      }
    }

    this.camCurrentDist = THREE.MathUtils.damp(this.camCurrentDist, clampedDist, 14, dt);
    const finalScale = fullLen > 0.01 ? this.camCurrentDist / fullLen : 1;

    this.tmpCamTargetPos.lerpVectors(this.tmpOrigin, this.tmpDesiredCam, finalScale);
    this.tmpCamTargetPos.y = Math.min(3.95, Math.max(1.05, this.tmpCamTargetPos.y));

    this.camera.position.lerp(this.tmpCamTargetPos, Math.min(1, dt * 14));
    this.tmpLookAt.set(focusX, 1.38, focusZ);
    this.camera.lookAt(this.tmpLookAt);
  }

  private updateIntroCutscene(dt: number, elapsedSec: number, phaseElapsedSec: number): void {
    if (phaseElapsedSec < 3.1) {
      this.ship.setExteriorVisible(true);
      this.ship.setVisibleRooms(null, true);
      const t = Math.min(1, phaseElapsedSec / 3.1);
      const angle = -0.75 + t * 1.15;
      const radius = 58 - t * 12;
      this.camera.position.set(
        Math.sin(angle) * radius,
        14 + Math.sin(t * Math.PI) * 5,
        -24 - Math.cos(angle) * radius * 0.65
      );
      this.camera.lookAt(0, 2.2, -4);
      return;
    }

    this.ship.setExteriorVisible(false);
    this.ship.setVisibleRooms('cafeteria', false);
    const walkT = Math.min(1, (phaseElapsedSec - 3.1) / 2.1);
    const ordered = Array.from(this.crewEntries.values());
    ordered.forEach((entry, idx) => {
      entry.rig.root.visible = true;
      entry.shadowPlane.visible = true;
      const dest = getCafeteriaSpawnPose(idx, ordered.length);
      const startRadiusScale = 1.45;
      const px = THREE.MathUtils.lerp(dest.x * startRadiusScale, dest.x, walkT);
      const pz = THREE.MathUtils.lerp(dest.z * startRadiusScale, dest.z, walkT);
      entry.curX = px;
      entry.curZ = pz;
      entry.curYaw = dest.yaw;
      entry.rig.root.position.set(px, 0, pz);
      entry.rig.root.rotation.set(0, dest.yaw, 0);
      entry.shadowPlane.position.set(px, 0.025, pz);
      animateVoxelCharacter(entry.rig, elapsedSec, walkT < 0.94 ? 'walk' : 'idle', entry.rig.phaseOffset);
      setVoxelCharacterSpeaking(entry.rig, false, elapsedSec);
    });

    const camAngle = -0.4 + walkT * 0.85;
    this.tmpCamTargetPos.set(Math.sin(camAngle) * 7.6, 3.6 - walkT * 0.9, Math.cos(camAngle) * 7.6);
    this.camera.position.lerp(this.tmpCamTargetPos, Math.min(1, dt * 6));
    this.camera.lookAt(EMERGENCY_TABLE_CENTER.x, 1.25, EMERGENCY_TABLE_CENTER.z);
  }

  private updateRoleRevealCutscene(dt: number, elapsedSec: number, phaseElapsedSec: number): void {
    this.ship.setExteriorVisible(false);
    this.ship.setVisibleRooms('cafeteria', false);

    const localEntry = this.crewEntries.get(this.localUid) || this.crewEntries.values().next().value;
    for (const entry of this.crewEntries.values()) {
      entry.rig.root.visible = entry.alive;
      entry.shadowPlane.visible = entry.alive;
      entry.rig.root.position.set(entry.curX, 0, entry.curZ);
      entry.rig.root.rotation.set(0, entry.curYaw, 0);
      entry.shadowPlane.position.set(entry.curX, 0.025, entry.curZ);
      animateVoxelCharacter(entry.rig, elapsedSec, 'idle', entry.rig.phaseOffset);
      setVoxelCharacterSpeaking(entry.rig, this.speakingUids.has(entry.uid), elapsedSec);
    }

    if (localEntry) {
      const orbitAngle = localEntry.curYaw + Math.sin(phaseElapsedSec * 0.7) * 0.45;
      this.tmpCamTargetPos.set(
        localEntry.curX + Math.sin(orbitAngle) * 2.55,
        1.58,
        localEntry.curZ + Math.cos(orbitAngle) * 2.55
      );
      this.camera.position.lerp(this.tmpCamTargetPos, Math.min(1, dt * 5));
      this.camera.lookAt(localEntry.curX, 1.48, localEntry.curZ);
    }
  }

  private updateMeetingCutscene(dt: number, elapsedSec: number): void {
    this.ship.setExteriorVisible(false);
    this.ship.setVisibleRooms('cafeteria', false);

    const aliveList = Array.from(this.crewEntries.values()).filter((e) => e.alive);
    for (const entry of this.crewEntries.values()) {
      entry.rig.root.visible = entry.alive;
      entry.shadowPlane.visible = entry.alive;
    }

    aliveList.forEach((entry, idx) => {
      const seat = getMeetingSeatPose(idx, aliveList.length);
      entry.curX = seat.x;
      entry.curZ = seat.z;
      entry.curYaw = seat.yaw;
      entry.rig.root.position.set(seat.x, 0, seat.z);
      entry.rig.root.rotation.set(0, seat.yaw, 0);
      entry.shadowPlane.position.set(seat.x, 0.025, seat.z);
      const isSpeaking = this.speakingUids.has(entry.uid);
      animateVoxelCharacter(entry.rig, elapsedSec, isSpeaking ? 'action' : 'idle', entry.rig.phaseOffset);
      setVoxelCharacterSpeaking(entry.rig, isSpeaking, elapsedSec);
    });

    const orbit = elapsedSec * 0.18;
    this.tmpCamTargetPos.set(
      EMERGENCY_TABLE_CENTER.x + Math.sin(orbit) * 6.8,
      3.55,
      EMERGENCY_TABLE_CENTER.z + Math.cos(orbit) * 6.8
    );
    this.camera.position.lerp(this.tmpCamTargetPos, Math.min(1, dt * 4));
    this.camera.lookAt(EMERGENCY_TABLE_CENTER.x, 1.15, EMERGENCY_TABLE_CENTER.z);
  }

  private updateEjectionCutscene(dt: number, elapsedSec: number, phaseElapsedSec: number): number {
    this.ship.setExteriorVisible(false);
    this.ship.setVisibleRooms('airlock', false);

    const ej = this.state.ejection;
    const ejectedUid = ej?.ejectedUid || null;
    const doorOpenT = Math.min(1, Math.max(0, (phaseElapsedSec - 0.5) / 1.4));

    if (ejectedUid && doorOpenT > 0.12 && this.airlockWhooshPlayedForPhaseMs !== this.state.phaseStartedAtMs) {
      this.airlockWhooshPlayedForPhaseMs = this.state.phaseStartedAtMs;
      this.audio.playAirlockWhoosh();
    }

    for (const entry of this.crewEntries.values()) {
      if (ejectedUid && entry.uid === ejectedUid) {
        entry.rig.root.visible = true;
        entry.shadowPlane.visible = false;
        const driftT = Math.max(0, (phaseElapsedSec - 1.0) / 4.8);
        const fx = AIRLOCK_CHAMBER_CENTER.x + 1.0 + driftT * 18.0;
        const fy = 0.65 + Math.sin(driftT * Math.PI) * 1.45 + driftT * 0.9;
        const fz = AIRLOCK_CHAMBER_CENTER.z + Math.sin(driftT * 2.8) * 1.1;
        entry.rig.root.position.set(fx, fy, fz);
        entry.rig.root.rotation.set(driftT * 1.4, driftT * 2.2, driftT * 1.1);
        animateVoxelCharacter(entry.rig, elapsedSec, 'idle', entry.rig.phaseOffset);
        setVoxelCharacterSpeaking(entry.rig, false, elapsedSec);
      } else {
        entry.rig.root.visible = false;
        entry.shadowPlane.visible = false;
      }
    }

    const camX = AIRLOCK_CHAMBER_CENTER.x - 4.4;
    const camY = 2.55;
    const camZ = AIRLOCK_CHAMBER_CENTER.z - 2.6;
    this.tmpCamTargetPos.set(camX, camY, camZ);
    this.camera.position.lerp(this.tmpCamTargetPos, Math.min(1, dt * 4.5));

    const lookTargetX = ejectedUid
      ? AIRLOCK_CHAMBER_CENTER.x + 3.8 + Math.max(0, phaseElapsedSec - 1.0) * 2.2
      : AIRLOCK_CHAMBER_CENTER.x + 4.5;
    this.camera.lookAt(lookTargetX, 1.55, AIRLOCK_CHAMBER_CENTER.z);

    return ejectedUid ? doorOpenT : 0.15;
  }

  private updateEndingCutscene(dt: number, elapsedSec: number): void {
    this.ship.setExteriorVisible(false);
    this.ship.setVisibleRooms('navigation', false);

    const winners: CrewVisualEntry[] = [];
    const revealed = this.state.revealedRoles;
    for (const entry of this.crewEntries.values()) {
      const role = revealed?.[entry.uid];
      const isWinner = this.state.winnerTeam ? role === this.state.winnerTeam : entry.alive;
      if (isWinner) {
        winners.push(entry);
      } else {
        entry.rig.root.visible = false;
        entry.shadowPlane.visible = false;
      }
    }

    const lineup = winners.length > 0 ? winners : Array.from(this.crewEntries.values()).slice(0, 4);
    const spacing = 1.65;
    const startX = -((lineup.length - 1) * spacing) * 0.5;
    lineup.forEach((entry, i) => {
      const x = startX + i * spacing;
      const z = -22.2;
      entry.rig.root.visible = true;
      entry.shadowPlane.visible = true;
      entry.rig.root.position.set(x, 0, z);
      entry.rig.root.rotation.set(0, 0, 0);
      entry.shadowPlane.position.set(x, 0.025, z);
      animateVoxelCharacter(entry.rig, elapsedSec, 'celebrate', entry.rig.phaseOffset + i * 0.4);
      setVoxelCharacterSpeaking(entry.rig, this.speakingUids.has(entry.uid), elapsedSec);
    });

    const sway = Math.sin(elapsedSec * 0.45) * 1.8;
    this.tmpCamTargetPos.set(sway, 2.25, -15.4);
    this.camera.position.lerp(this.tmpCamTargetPos, Math.min(1, dt * 4));
    this.camera.lookAt(0, 1.45, -23.4);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.softwareTimeoutId !== null) {
      window.clearTimeout(this.softwareTimeoutId);
      this.softwareTimeoutId = null;
    }

    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    window.removeEventListener('keydown', this.handleKeyDownBound);
    window.removeEventListener('keyup', this.handleKeyUpBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLostBound);

    this.audio.dispose();
    this.disposeComposer();

    for (const entry of this.crewEntries.values()) {
      disposeObject3D(entry.rig.root);
    }
    this.crewEntries.clear();

    for (const bVis of this.beaconEntries.values()) {
      disposeObject3D(bVis.group);
    }
    this.beaconEntries.clear();

    this.sharedShadowGeo.dispose();
    this.sharedShadowMat.dispose();

    this.ship.dispose();
    this.textures.dispose();

    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
      this.envRenderTarget = null;
    }
    this.pmremGenerator.dispose();

    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
    this.renderer.dispose();
  }
}
