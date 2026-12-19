import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  AIRLOCK_CHAMBER_CENTER,
  EMERGENCY_TABLE_CENTER,
  SECURITY_MONITOR_CONSOLE,
  SHIP_DOORS,
  SHIP_ROOMS,
  SHIP_ROOM_MAP,
  SHIP_TASKS,
  SHIP_VENTS,
  type ShipRoomDef,
  type ShipRoomId,
} from '../../config/spaceShipMapConfig';
import type { GraphicsQualityTier } from '../../lib/graphicsSettings';
import type { SpaceShipTextureAtlas } from './shipTextures';

export interface AnimatedDoorHandle {
  id: string;
  x: number;
  z: number;
  axis: 'x' | 'z';
  width: number;
  leftLeaf: THREE.Mesh;
  rightLeaf: THREE.Mesh;
  openProgress: number;
  wasOpen: boolean;
}

export interface BuiltSpaceShip {
  root: THREE.Group;
  exteriorGroup: THREE.Group;
  spaceBackdropGroup: THREE.Group;
  roomGroups: Record<ShipRoomId, THREE.Group>;
  doors: AnimatedDoorHandle[];
  wallCollisionMeshes: THREE.Object3D[];
  airlockOuterDoorLeft: THREE.Mesh;
  airlockOuterDoorRight: THREE.Mesh;
  taskBeacons: Map<string, THREE.Mesh>;
  setVisibleRooms: (activeRoomId: ShipRoomId | null, showAll?: boolean) => void;
  setExteriorVisible: (visible: boolean) => void;
  update: (params: {
    dt: number;
    elapsedSec: number;
    crewPositions: { x: number; z: number }[];
    localPos: { x: number; z: number };
    sabotageActive: boolean;
    sabotageType: string | null;
    airlockOpenAmount: number;
    onDoorAudio: (distanceMeters: number) => void;
  }) => void;
  dispose: () => void;
}

function prepareForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  if (nonIndexed !== geo) geo.dispose();
  if (!nonIndexed.attributes.normal) {
    nonIndexed.computeVertexNormals();
  }
  if (!nonIndexed.attributes.uv) {
    const count = nonIndexed.attributes.position.count;
    nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  return nonIndexed;
}

function addBoxPart(
  bucket: THREE.BufferGeometry[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rotY = 0
) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotY !== 0) g.rotateY(rotY);
  g.translate(x, y, z);
  bucket.push(prepareForMerge(g));
}

function addCylinderPart(
  bucket: THREE.BufferGeometry[],
  rTop: number,
  rBot: number,
  h: number,
  segs: number,
  x: number,
  y: number,
  z: number,
  rotX = 0,
  rotZ = 0
) {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, segs);
  if (rotX !== 0) g.rotateX(rotX);
  if (rotZ !== 0) g.rotateZ(rotZ);
  g.translate(x, y, z);
  bucket.push(prepareForMerge(g));
}

function flushMerged(
  bucket: THREE.BufferGeometry[],
  material: THREE.Material,
  parent: THREE.Object3D,
  castShadow: boolean,
  receiveShadow: boolean
): THREE.Mesh | null {
  if (bucket.length === 0) return null;
  const merged = mergeGeometries(bucket, false);
  for (const g of bucket) g.dispose();
  bucket.length = 0;
  if (!merged) return null;
  const mesh = new THREE.Mesh(merged, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}

function appendWallWithDoorCutouts(
  wallBucket: THREE.BufferGeometry[],
  room: ShipRoomDef,
  side: 'north' | 'south' | 'west' | 'east',
  wallThickness = 0.34
) {
  const b = room.bounds;
  const h = room.ceilingY;

  if (room.id === 'navigation' && side === 'north') {
    const w = b.maxX - b.minX;
    const cx = (b.minX + b.maxX) * 0.5;
    addBoxPart(wallBucket, w, 1.05, wallThickness, cx, 0.525, b.minZ);
    addBoxPart(wallBucket, w, 0.9, wallThickness, cx, h - 0.45, b.minZ);
    for (const mx of [-7.5, -3.5, 3.5, 7.5]) {
      addBoxPart(wallBucket, 0.32, h, 0.44, mx, h * 0.5, b.minZ);
    }
    return;
  }
  if (room.id === 'airlock' && side === 'east') {
    const d = b.maxZ - b.minZ;
    addBoxPart(wallBucket, wallThickness, h, (d - 4.4) * 0.5, b.maxX, h * 0.5, b.minZ + (d - 4.4) * 0.25);
    addBoxPart(wallBucket, wallThickness, h, (d - 4.4) * 0.5, b.maxX, h * 0.5, b.maxZ - (d - 4.4) * 0.25);
    addBoxPart(wallBucket, wallThickness, h - 3.6, 4.4, b.maxX, 3.6 + (h - 3.6) * 0.5, 0);
    return;
  }

  const isHoriz = side === 'north' || side === 'south';
  const fixedCoord =
    side === 'north' ? b.minZ : side === 'south' ? b.maxZ : side === 'west' ? b.minX : b.maxX;
  const spanMin = isHoriz ? b.minX : b.minZ;
  const spanMax = isHoriz ? b.maxX : b.maxZ;

  const matchingDoors = SHIP_DOORS.filter((door) => {
    if (isHoriz && door.axis !== 'x') return false;
    if (!isHoriz && door.axis !== 'z') return false;
    const doorFixed = isHoriz ? door.z : door.x;
    const doorSpan = isHoriz ? door.x : door.z;
    return Math.abs(doorFixed - fixedCoord) < 0.75 && doorSpan > spanMin && doorSpan < spanMax;
  }).sort((a, bDoor) => (isHoriz ? a.x - bDoor.x : a.z - bDoor.z));

  let cursor = spanMin;
  for (const door of matchingDoors) {
    const center = isHoriz ? door.x : door.z;
    const openStart = Math.max(spanMin, center - door.width * 0.5);
    const openEnd = Math.min(spanMax, center + door.width * 0.5);

    if (openStart - cursor > 0.15) {
      const segLen = openStart - cursor;
      const mid = (cursor + openStart) * 0.5;
      if (isHoriz) addBoxPart(wallBucket, segLen, h, wallThickness, mid, h * 0.5, fixedCoord);
      else addBoxPart(wallBucket, wallThickness, h, segLen, fixedCoord, h * 0.5, mid);
    }

    const lintelH = Math.max(0.4, h - door.height);
    if (isHoriz) {
      addBoxPart(wallBucket, door.width + 0.3, lintelH, wallThickness + 0.08, center, door.height + lintelH * 0.5, fixedCoord);
    } else {
      addBoxPart(wallBucket, wallThickness + 0.08, lintelH, door.width + 0.3, fixedCoord, door.height + lintelH * 0.5, center);
    }
    cursor = openEnd;
  }

  if (spanMax - cursor > 0.15) {
    const segLen = spanMax - cursor;
    const mid = (cursor + spanMax) * 0.5;
    if (isHoriz) addBoxPart(wallBucket, segLen, h, wallThickness, mid, h * 0.5, fixedCoord);
    else addBoxPart(wallBucket, wallThickness, h, segLen, fixedCoord, h * 0.5, mid);
  }
}

export function buildCinematicSpaceShip(params: {
  textures: SpaceShipTextureAtlas;
  quality: GraphicsQualityTier;
  isSoftwareGl: boolean;
}): BuiltSpaceShip {
  const { textures, quality, isSoftwareGl } = params;
  const allowShadows = quality !== 'low' && !isSoftwareGl;
  const useNormalRough = quality !== 'low';

  const root = new THREE.Group();
  const exteriorGroup = new THREE.Group();
  const spaceBackdropGroup = new THREE.Group();
  root.add(spaceBackdropGroup, exteriorGroup);

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };

  // Shared PBR Materials
  const wallMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.wallAlbedo,
      normalMap: useNormalRough ? textures.wallNormal : null,
      roughnessMap: useNormalRough ? textures.wallRoughness : null,
      roughness: 0.44,
      metalness: 0.62,
    })
  );
  const floorMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.floorAlbedo,
      normalMap: useNormalRough ? textures.floorNormal : null,
      roughnessMap: useNormalRough ? textures.floorRoughness : null,
      roughness: 0.36,
      metalness: 0.55,
    })
  );
  const darkMetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.38,
      metalness: 0.78,
    })
  );
  const pipeBronzeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc26d3a,
      roughness: 0.32,
      metalness: 0.82,
    })
  );
  const hazardMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.hazardAlbedo,
      roughness: 0.48,
      metalness: 0.35,
    })
  );
  const ventMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.ventAlbedo,
      roughness: 0.45,
      metalness: 0.72,
    })
  );
  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x93c5fd,
      roughness: 0.08,
      metalness: 0.1,
      transmission: quality === 'low' ? 0 : 0.72,
      transparent: true,
      opacity: quality === 'low' ? 0.24 : 0.34,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const emissiveCyanMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.9,
      roughness: 0.2,
    })
  );
  const emissiveAmberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfdba74,
      emissive: 0xf97316,
      emissiveIntensity: 1.65,
      roughness: 0.2,
    })
  );
  const emissiveEmergencyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.35,
      roughness: 0.2,
    })
  );
  const doorLeafMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.wallAlbedo,
      color: 0x94a3b8,
      roughness: 0.34,
      metalness: 0.75,
    })
  );

  // Ambient + Directional Key Lighting
  const hemiLight = new THREE.HemisphereLight(0x88c9f9, 0x181c28, quality === 'low' ? 1.15 : 0.85);
  root.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xffeed9, quality === 'low' ? 0.9 : 1.25);
  keyLight.position.set(16, 26, -18);
  if (allowShadows) {
    keyLight.castShadow = true;
    const shadowRes = quality === 'ultra' ? 2048 : quality === 'high' ? 1024 : 512;
    keyLight.shadow.mapSize.set(shadowRes, shadowRes);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 85;
    keyLight.shadow.camera.left = -35;
    keyLight.shadow.camera.right = 35;
    keyLight.shadow.camera.top = 32;
    keyLight.shadow.camera.bottom = -32;
    keyLight.shadow.bias = -0.0005;
  }
  root.add(keyLight);

  // Space Backdrop: Ringed Gas Giant Planet + Moon visible through Navigation & Airlock windows
  const planetGroup = new THREE.Group();
  planetGroup.position.set(-14, 10, -82);
  const planetGeo = trackGeo(new THREE.SphereGeometry(22, 32, 24));
  const planetMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e6091,
      emissive: 0x0b2a47,
      emissiveIntensity: 0.55,
      roughness: 0.68,
      metalness: 0.12,
    })
  );
  const planetMesh = new THREE.Mesh(planetGeo, planetMat);
  planetGroup.add(planetMesh);

  const ringGeo = trackGeo(new THREE.RingGeometry(27, 42, 48));
  const ringMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
    })
  );
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.rotation.x = Math.PI * 0.42;
  ringMesh.rotation.y = 0.25;
  planetGroup.add(ringMesh);

  const moonGeo = trackGeo(new THREE.SphereGeometry(5.2, 20, 16));
  const moonMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.85, metalness: 0.05 })
  );
  const moonMesh = new THREE.Mesh(moonGeo, moonMat);
  moonMesh.position.set(42, -5, 16);
  planetGroup.add(moonMesh);
  spaceBackdropGroup.add(planetGroup);

  // Exterior Starship Orion-IX Hull Shell (toggled ON during movie fly-by intro)
  {
    const extBuckets: THREE.BufferGeometry[] = [];
    addBoxPart(extBuckets, 28, 8.5, 42, 0, 3.2, -3);
    addBoxPart(extBuckets, 52, 6.2, 16, 0, 2.8, 0);
    addBoxPart(extBuckets, 16, 4.5, 18, 0, 2.5, -24);
    addCylinderPart(extBuckets, 3.2, 4.0, 11, 14, -10, 2.5, 22, Math.PI / 2, 0);
    addCylinderPart(extBuckets, 3.2, 4.0, 11, 14, 10, 2.5, 22, Math.PI / 2, 0);
    flushMerged(extBuckets, wallMat, exteriorGroup, false, false);

    for (const tx of [-10, 10]) {
      const thrusterGlow = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(2.6, 2.6, 0.5, 16)),
        emissiveCyanMat
      );
      thrusterGlow.rotation.x = Math.PI / 2;
      thrusterGlow.position.set(tx, 2.5, 27.6);
      exteriorGroup.add(thrusterGlow);
    }
    exteriorGroup.visible = false;
  }

  // Build All 12 Ship Zones with Room-Based Occlusion Groups & Merged Meshes
  const roomGroups = {} as Record<ShipRoomId, THREE.Group>;
  const wallCollisionMeshes: THREE.Object3D[] = [];
  const roomLights: { light: THREE.PointLight; baseHex: number; baseIntensity: number }[] = [];
  const volumetricCones: THREE.Mesh[] = [];
  const reactorRings: THREE.Mesh[] = [];
  const taskBeacons = new Map<string, THREE.Mesh>();

  let airlockOuterDoorLeft!: THREE.Mesh;
  let airlockOuterDoorRight!: THREE.Mesh;

  for (const room of SHIP_ROOMS) {
    const group = new THREE.Group();
    group.name = `room_${room.id}`;
    roomGroups[room.id] = group;
    root.add(group);

    const b = room.bounds;
    const w = b.maxX - b.minX;
    const d = b.maxZ - b.minZ;
    const cx = (b.minX + b.maxX) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    const h = room.ceilingY;

    const wallBucket: THREE.BufferGeometry[] = [];
    const floorBucket: THREE.BufferGeometry[] = [];
    const metalBucket: THREE.BufferGeometry[] = [];
    const pipeBucket: THREE.BufferGeometry[] = [];
    const stripBucket: THREE.BufferGeometry[] = [];

    // Floor & Ceiling
    addBoxPart(floorBucket, w, 0.24, d, cx, -0.12, cz);
    addBoxPart(metalBucket, w + 0.3, 0.28, d + 0.3, cx, h + 0.14, cz);

    // 4 Walls with Doorway & Viewport Cutouts
    appendWallWithDoorCutouts(wallBucket, room, 'north');
    appendWallWithDoorCutouts(wallBucket, room, 'south');
    appendWallWithDoorCutouts(wallBucket, room, 'west');
    appendWallWithDoorCutouts(wallBucket, room, 'east');

    // Architectural Ceiling Ribs & Overhead Pipes
    const ribCount = Math.max(2, Math.floor(Math.max(w, d) / 4.5));
    for (let i = 0; i < ribCount; i++) {
      const frac = (i + 0.5) / ribCount;
      if (w >= d) {
        const rx = b.minX + frac * w;
        addBoxPart(metalBucket, 0.34, 0.38, d - 0.5, rx, h - 0.2, cz);
      } else {
        const rz = b.minZ + frac * d;
        addBoxPart(metalBucket, w - 0.5, 0.38, 0.34, cx, h - 0.2, rz);
      }
    }
    // Overhead copper/bronze conduit pipe along one side
    addCylinderPart(pipeBucket, 0.12, 0.12, w - 0.8, 8, cx, h - 0.48, b.minZ + 0.65, 0, Math.PI / 2);

    // Emissive Ceiling Light Strip + Floor Trim
    addBoxPart(stripBucket, Math.min(w * 0.55, 5.5), 0.12, 0.36, cx, h - 0.08, cz);
    addBoxPart(stripBucket, w - 1.2, 0.06, 0.14, cx, 0.04, b.minZ + 0.35);

    // Room-specific Hero Props
    if (room.id === 'cafeteria') {
      // Central Octagonal Meeting Table + Red Emergency Button Glass Dome
      addCylinderPart(metalBucket, 2.05, 1.75, 0.92, 8, EMERGENCY_TABLE_CENTER.x, 0.46, EMERGENCY_TABLE_CENTER.z);
      addCylinderPart(stripBucket, 2.1, 2.1, 0.08, 8, EMERGENCY_TABLE_CENTER.x, 0.94, EMERGENCY_TABLE_CENTER.z);
      const btnBase = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.45, 0.52, 0.18, 12)),
        darkMetalMat
      );
      btnBase.position.set(0, 1.04, 0);
      group.add(btnBase);
      const redBtn = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.32, 0.34, 0.16, 12)),
        emissiveAmberMat
      );
      redBtn.position.set(0, 1.18, 0);
      group.add(redBtn);
    }

    if (room.id === 'navigation') {
      // Huge Panoramic Space Viewport Glass
      const glassPane = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(w - 0.6, h - 1.9)),
        glassMat
      );
      glassPane.position.set(cx, 1.05 + (h - 1.9) * 0.5, b.minZ + 0.04);
      group.add(glassPane);

      // Command Helm Desk & Animated Star Radar Screen
      addBoxPart(metalBucket, 5.6, 1.05, 1.4, 0, 0.525, -19.8);
      const radarScreen = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(3.4, 1.55)),
        trackMat(
          new THREE.MeshStandardMaterial({
            map: textures.screenRadar,
            emissiveMap: textures.screenRadar,
            emissive: 0xffffff,
            emissiveIntensity: 1.15,
            roughness: 0.25,
            side: THREE.DoubleSide,
          })
        )
      );
      radarScreen.position.set(0, 1.75, -20.1);
      radarScreen.rotation.x = -0.18;
      group.add(radarScreen);
    }

    if (room.id === 'reactor') {
      // Towering Fusion Core Column + Glowing Plasma Chamber + Rotating Containment Rings
      addCylinderPart(metalBucket, 2.1, 2.4, 1.2, 12, -24, 0.6, 0);
      addCylinderPart(metalBucket, 2.2, 2.1, 1.0, 12, -24, h - 0.5, 0);
      const coreMesh = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(1.05, 1.05, h - 2.0, 16)),
        emissiveCyanMat
      );
      coreMesh.position.set(-24, h * 0.5, 0);
      group.add(coreMesh);

      for (const ry of [2.1, 3.2, 4.3]) {
        const ring = new THREE.Mesh(
          trackGeo(new THREE.TorusGeometry(1.78, 0.14, 10, 28)),
          darkMetalMat
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.set(-24, ry, 0);
        group.add(ring);
        reactorRings.push(ring);
      }

      const reactScreen = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(2.6, 1.4)),
        trackMat(
          new THREE.MeshStandardMaterial({
            map: textures.screenReactor,
            emissiveMap: textures.screenReactor,
            emissive: 0xffffff,
            emissiveIntensity: 1.15,
            side: THREE.DoubleSide,
          })
        )
      );
      reactScreen.position.set(-24, 2.1, -8.72);
      group.add(reactScreen);
    }

    if (room.id === 'engine') {
      // Twin Heavy Ion Thruster Turbines + Warm Glowing Intake Coils
      addBoxPart(metalBucket, 4.4, 2.5, 2.4, -10.2, 1.25, 18.3);
      for (const tx of [-14.2, -6.2]) {
        addCylinderPart(pipeBucket, 1.05, 1.2, 4.2, 12, tx, 1.8, 22.8, Math.PI / 2, 0);
        addCylinderPart(stripBucket, 0.85, 0.85, 0.4, 12, tx, 1.8, 20.5, Math.PI / 2, 0);
      }
    }

    if (room.id === 'medbay') {
      // Glowing Bio-Scanner Bed & Live ECG Display
      addBoxPart(metalBucket, 3.0, 0.72, 1.4, -14.2, 0.36, -11.8);
      const medScreen = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(2.5, 1.4)),
        trackMat(
          new THREE.MeshStandardMaterial({
            map: textures.screenMedbay,
            emissiveMap: textures.screenMedbay,
            emissive: 0xffffff,
            emissiveIntensity: 1.1,
            side: THREE.DoubleSide,
          })
        )
      );
      medScreen.position.set(-14.2, 2.1, -13.72);
      group.add(medScreen);
    }

    if (room.id === 'security') {
      // Surveillance Console Desk + Quad-Screen Security Monitor Wall
      addBoxPart(metalBucket, 1.5, 1.05, 3.6, SECURITY_MONITOR_CONSOLE.x - 1.1, 0.525, SECURITY_MONITOR_CONSOLE.z);
      const secScreen = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(3.2, 1.8)),
        trackMat(
          new THREE.MeshStandardMaterial({
            map: textures.screenSecurity,
            emissiveMap: textures.screenSecurity,
            emissive: 0xffffff,
            emissiveIntensity: 1.2,
            side: THREE.DoubleSide,
          })
        )
      );
      secScreen.position.set(-18.7, 2.25, 8.4);
      secScreen.rotation.y = Math.PI / 2;
      group.add(secScreen);
    }

    if (room.id === 'storage') {
      // Instanced Cargo Crates Stack (1 draw call for all 12 crates!)
      const crateGeo = trackGeo(new THREE.BoxGeometry(1.15, 1.05, 1.15));
      const crateMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xb45309,
          roughness: 0.48,
          metalness: 0.45,
        })
      );
      const cratePositions: [number, number, number][] = [
        [8.0, 0.53, 16.5],
        [9.3, 0.53, 16.5],
        [8.0, 0.53, 17.8],
        [9.3, 0.53, 17.8],
        [8.6, 1.58, 17.1],
        [14.5, 0.53, 19.5],
        [14.5, 0.53, 20.9],
        [14.5, 1.58, 20.2],
        [5.5, 0.53, 21.8],
        [6.9, 0.53, 21.8],
      ];
      const cratesInst = new THREE.InstancedMesh(crateGeo, crateMat, cratePositions.length);
      const dummy = new THREE.Object3D();
      cratePositions.forEach(([x, y, z], idx) => {
        dummy.position.set(x, y, z);
        dummy.rotation.y = (idx % 3) * 0.08;
        dummy.updateMatrix();
        cratesInst.setMatrixAt(idx, dummy.matrix);
      });
      cratesInst.instanceMatrix.needsUpdate = true;
      cratesInst.castShadow = allowShadows;
      cratesInst.receiveShadow = allowShadows;
      group.add(cratesInst);
    }

    if (room.id === 'airlock') {
      // Hazard Deck Threshold & Animated Outer Blast Doors overlooking starry space
      const hazardPad = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(4.4, 4.6)),
        hazardMat
      );
      hazardPad.rotation.x = -Math.PI / 2;
      hazardPad.position.set(AIRLOCK_CHAMBER_CENTER.x + 2.2, 0.03, 0);
      group.add(hazardPad);

      const leafGeo = trackGeo(new THREE.BoxGeometry(0.36, 3.6, 2.25));
      airlockOuterDoorLeft = new THREE.Mesh(leafGeo, doorLeafMat);
      airlockOuterDoorLeft.position.set(b.maxX, 1.8, -1.12);
      airlockOuterDoorRight = new THREE.Mesh(leafGeo, doorLeafMat);
      airlockOuterDoorRight.position.set(b.maxX, 1.8, 1.12);
      group.add(airlockOuterDoorLeft, airlockOuterDoorRight);
    }

    // Illuminated Room Nameplate Sign (hero rooms only)
    if (!room.isCorridor) {
      const signTex = textures.getRoomSignTexture(room.name, room.accentHex);
      const signMesh = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(3.2, 0.78)),
        trackMat(
          new THREE.MeshBasicMaterial({
            map: signTex,
            side: THREE.DoubleSide,
          })
        )
      );
      signMesh.position.set(cx, h - 0.72, b.maxZ - 0.24);
      signMesh.rotation.y = Math.PI;
      group.add(signMesh);
    }

    // Flush Merged Static Geometry Buckets
    const wallMesh = flushMerged(wallBucket, wallMat, group, false, allowShadows);
    if (wallMesh) {
      wallMesh.userData.roomId = room.id;
      wallCollisionMeshes.push(wallMesh);
    }
    flushMerged(floorBucket, floorMat, group, false, allowShadows);
    flushMerged(metalBucket, darkMetalMat, group, allowShadows, allowShadows);
    flushMerged(pipeBucket, pipeBronzeMat, group, false, false);
    flushMerged(stripBucket, emissiveEmergencyMat, group, false, false);

    // Room Point Light (skipped on Low quality corridors for extra FPS headroom)
    if (!room.isCorridor || quality !== 'low') {
      const baseHex = new THREE.Color(room.lightHex).getHex();
      const baseIntensity = room.isCorridor ? 10 : 18;
      const ptLight = new THREE.PointLight(baseHex, baseIntensity, room.isCorridor ? 14 : 22, 1.55);
      ptLight.position.set(cx, h - 0.55, cz);
      group.add(ptLight);
      roomLights.push({ light: ptLight, baseHex, baseIntensity });
    }

    // Volumetric-looking Soft Light Cone in Hero Rooms (Medium/High only)
    if (!room.isCorridor && quality !== 'low') {
      const coneMesh = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(2.6, h - 0.6, 16, 1, true)),
        trackMat(
          new THREE.MeshBasicMaterial({
            color: new THREE.Color(room.accentHex),
            transparent: true,
            opacity: 0.065,
            side: THREE.DoubleSide,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        )
      );
      coneMesh.position.set(cx, (h - 0.6) * 0.5 + 0.2, cz);
      group.add(coneMesh);
      volumetricCones.push(coneMesh);
    }
  }

  // Build All 11 Proximity-Triggered Sliding Bulkhead Doors
  const doors: AnimatedDoorHandle[] = [];
  for (const d of SHIP_DOORS) {
    const halfW = d.width * 0.5;
    const leafGeo =
      d.axis === 'x'
        ? trackGeo(new THREE.BoxGeometry(halfW + 0.05, d.height, 0.2))
        : trackGeo(new THREE.BoxGeometry(0.2, d.height, halfW + 0.05));

    const leftLeaf = new THREE.Mesh(leafGeo, doorLeafMat);
    const rightLeaf = new THREE.Mesh(leafGeo, doorLeafMat);
    if (d.axis === 'x') {
      leftLeaf.position.set(d.x - halfW * 0.5, d.height * 0.5, d.z);
      rightLeaf.position.set(d.x + halfW * 0.5, d.height * 0.5, d.z);
    } else {
      leftLeaf.position.set(d.x, d.height * 0.5, d.z - halfW * 0.5);
      rightLeaf.position.set(d.x, d.height * 0.5, d.z + halfW * 0.5);
    }
    root.add(leftLeaf, rightLeaf);
    doors.push({
      id: d.id,
      x: d.x,
      z: d.z,
      axis: d.axis,
      width: d.width,
      leftLeaf,
      rightLeaf,
      openProgress: 0,
      wasOpen: false,
    });
  }

  // Build 8 Deck Vent Grates
  const ventGeo = trackGeo(new THREE.PlaneGeometry(1.15, 1.15));
  ventGeo.rotateX(-Math.PI / 2);
  for (const v of SHIP_VENTS) {
    const ventMesh = new THREE.Mesh(ventGeo, ventMat);
    ventMesh.position.set(v.x, 0.03, v.z);
    roomGroups[v.roomId].add(ventMesh);
  }

  // Build 8 Task Consoles + Floating Diamond Mission Beacons
  const beaconGeo = trackGeo(new THREE.OctahedronGeometry(0.28, 0));
  for (const task of SHIP_TASKS) {
    const roomGroup = roomGroups[task.roomId];
    const beaconMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(task.accentHex),
        emissive: new THREE.Color(task.accentHex),
        emissiveIntensity: 1.6,
        roughness: 0.25,
      })
    );
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(task.x, 2.08, task.z);
    beacon.visible = false;
    roomGroup.add(beacon);
    taskBeacons.set(task.id, beacon);
  }

  // Atmospheric Dust Motes + Engine/Reactor Steam & Sparks Particles
  const dustCount =
    quality === 'ultra' ? 280 : quality === 'high' ? 220 : quality === 'medium' ? 120 : 40;
  const dustPositions = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = (Math.random() - 0.5) * 56;
    dustPositions[i * 3 + 1] = 0.4 + Math.random() * 4.4;
    dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 48;
  }
  const dustGeo = trackGeo(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dustMat = trackMat(
    new THREE.PointsMaterial({
      size: 0.18,
      map: textures.particleSoft,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  root.add(dustPoints);

  // Sabotage Electric Sparks & Steam Emitter near Reactor & Engine
  const sparkCount =
    quality === 'ultra' ? 110 : quality === 'high' ? 80 : quality === 'medium' ? 40 : 18;
  const sparkPositions = new Float32Array(sparkCount * 3);
  const sparkBaseX = new Float32Array(sparkCount);
  const sparkBaseZ = new Float32Array(sparkCount);
  for (let i = 0; i < sparkCount; i++) {
    const inReactor = i % 2 === 0;
    sparkBaseX[i] = inReactor ? -24 + (Math.random() - 0.5) * 5 : -10 + (Math.random() - 0.5) * 6;
    sparkBaseZ[i] = inReactor ? (Math.random() - 0.5) * 5 : 19 + (Math.random() - 0.5) * 5;
    sparkPositions[i * 3] = sparkBaseX[i];
    sparkPositions[i * 3 + 1] = Math.random() * 3.5;
    sparkPositions[i * 3 + 2] = sparkBaseZ[i];
  }
  const sparkGeo = trackGeo(new THREE.BufferGeometry());
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  const sparkMat = trackMat(
    new THREE.PointsMaterial({
      size: 0.24,
      color: 0xfdba74,
      map: textures.particleSoft,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  root.add(sparkPoints);

  const setVisibleRooms = (activeRoomId: ShipRoomId | null, showAll = false) => {
    if (showAll || !activeRoomId) {
      for (const r of SHIP_ROOMS) {
        roomGroups[r.id].visible = true;
      }
      return;
    }
    const visibleSet = new Set(SHIP_ROOM_MAP[activeRoomId]?.visibleNeighbors || [activeRoomId]);
    for (const r of SHIP_ROOMS) {
      roomGroups[r.id].visible = visibleSet.has(r.id);
    }
  };

  const setExteriorVisible = (visible: boolean) => {
    exteriorGroup.visible = visible;
  };

  const update: BuiltSpaceShip['update'] = ({
    dt,
    elapsedSec,
    crewPositions,
    localPos,
    sabotageActive,
    airlockOpenAmount,
    onDoorAudio,
  }) => {
    // Rotate reactor containment rings
    reactorRings.forEach((ring, i) => {
      ring.rotation.z = elapsedSec * (i % 2 === 0 ? 0.85 : -0.65);
    });

    // Slowly orbit distant ringed planet
    planetMesh.rotation.y = elapsedSec * 0.02;

    // Animate proximity-triggered sliding bulkhead doors
    for (const door of doors) {
      let triggered = false;
      for (const pos of crewPositions) {
        if (Math.hypot(pos.x - door.x, pos.z - door.z) < 3.4) {
          triggered = true;
          break;
        }
      }
      if (triggered !== door.wasOpen) {
        door.wasOpen = triggered;
        onDoorAudio(Math.hypot(localPos.x - door.x, localPos.z - door.z));
      }
      const target = triggered ? 1 : 0;
      door.openProgress = THREE.MathUtils.damp(door.openProgress, target, 8.5, dt);
      const slide = door.openProgress * (door.width * 0.48);
      const halfW = door.width * 0.5;
      if (door.axis === 'x') {
        door.leftLeaf.position.x = door.x - halfW * 0.5 - slide;
        door.rightLeaf.position.x = door.x + halfW * 0.5 + slide;
      } else {
        door.leftLeaf.position.z = door.z - halfW * 0.5 - slide;
        door.rightLeaf.position.z = door.z + halfW * 0.5 + slide;
      }
    }

    // Outer Airlock Blast Doors (Ejection Cutscene)
    const airSlide = Math.max(0, Math.min(1, airlockOpenAmount)) * 2.15;
    airlockOuterDoorLeft.position.z = -1.12 - airSlide;
    airlockOuterDoorRight.position.z = 1.12 + airSlide;

    // Red Alert Pulsing Sabotage Lighting
    if (sabotageActive) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 6.5);
      emissiveEmergencyMat.color.setHex(0xef4444);
      emissiveEmergencyMat.emissive.setHex(0xdc2626);
      emissiveEmergencyMat.emissiveIntensity = 1.1 + pulse * 1.9;
      for (const rl of roomLights) {
        rl.light.color.setHex(0xff3333);
        rl.light.intensity = rl.baseIntensity * (0.45 + pulse * 0.95);
      }
      sparkMat.color.setHex(0xff5555);
      sparkMat.opacity = 0.85;
    } else {
      emissiveEmergencyMat.color.setHex(0x38bdf8);
      emissiveEmergencyMat.emissive.setHex(0x0ea5e9);
      emissiveEmergencyMat.emissiveIntensity = 1.35;
      for (const rl of roomLights) {
        rl.light.color.setHex(rl.baseHex);
        rl.light.intensity = rl.baseIntensity;
      }
      sparkMat.color.setHex(0xfdba74);
      sparkMat.opacity = 0.5;
    }

    // Subtle volumetric cone pulse
    volumetricCones.forEach((cone, idx) => {
      const m = cone.material as THREE.MeshBasicMaterial;
      m.opacity = sabotageActive ? 0.09 : 0.055 + Math.sin(elapsedSec * 1.4 + idx) * 0.015;
    });

    // Drift dust motes & rise steam/sparks
    dustPoints.position.y = Math.sin(elapsedSec * 0.4) * 0.18;
    const spArr = sparkGeo.attributes.position.array as Float32Array;
    for (let i = 0; i < sparkCount; i++) {
      const cycle = ((elapsedSec * (sabotageActive ? 2.4 : 0.85) + i * 0.17) % 1);
      spArr[i * 3] = sparkBaseX[i] + Math.sin(elapsedSec * 3 + i) * 0.35;
      spArr[i * 3 + 1] = 0.3 + cycle * 3.4;
      spArr[i * 3 + 2] = sparkBaseZ[i] + Math.cos(elapsedSec * 2.7 + i) * 0.35;
    }
    sparkGeo.attributes.position.needsUpdate = true;
  };

  const dispose = () => {
    for (const g of disposableGeos) g.dispose();
    for (const m of disposableMats) m.dispose();
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        try {
          (obj as THREE.InstancedMesh).dispose();
        } catch {
          // ignore
        }
      }
    });
  };

  return {
    root,
    exteriorGroup,
    spaceBackdropGroup,
    roomGroups,
    doors,
    wallCollisionMeshes,
    airlockOuterDoorLeft,
    airlockOuterDoorRight,
    taskBeacons,
    setVisibleRooms,
    setExteriorVisible,
    update,
    dispose,
  };
}
