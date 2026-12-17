export type ShipRoomId =
  | 'cafeteria'
  | 'navigation'
  | 'medbay'
  | 'security'
  | 'reactor'
  | 'engine'
  | 'storage'
  | 'airlock'
  | 'corridor_north'
  | 'corridor_west'
  | 'corridor_south'
  | 'corridor_east';

export interface ShipRectBox {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height?: number;
}

export interface ShipRoomDef {
  id: ShipRoomId;
  name: string;
  shortName: string;
  isCorridor: boolean;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  ceilingY: number;
  accentHex: string;
  lightHex: string;
  /** Room IDs that must remain visible when standing in this room (room-based occlusion culling) */
  visibleNeighbors: ShipRoomId[];
  center: { x: number; z: number };
}

export interface ShipDoorDef {
  id: string;
  x: number;
  z: number;
  axis: 'x' | 'z';
  width: number;
  height: number;
  rooms: [ShipRoomId, ShipRoomId];
}

export interface ShipVentDef {
  id: string;
  roomId: ShipRoomId;
  x: number;
  z: number;
  linksTo: string[];
}

export type ShipTaskKind =
  | 'CALIBRATE_HELM'
  | 'STABILIZE_REACTOR'
  | 'MEDBAY_BIOMETRIC'
  | 'ALIGN_THRUSTERS'
  | 'SORT_CARGO_CELLS'
  | 'SYNC_SECURITY_FEED'
  | 'PRESSURIZE_AIRLOCK'
  | 'PURGE_CAFETERIA_FILTER';

export interface ShipTaskDef {
  id: string;
  kind: ShipTaskKind;
  title: string;
  prompt: string;
  roomId: ShipRoomId;
  x: number;
  z: number;
  accentHex: string;
}

export type SabotageType = 'REACTOR' | 'OXYGEN' | 'LIGHTS';

export interface SabotageNodeDef {
  type: SabotageType;
  title: string;
  roomId: ShipRoomId;
  x: number;
  z: number;
  durationSec: number;
}

/** 10 distinct high-contrast bright spacesuit colors (one per player, 6–10 players) */
export const SPACE_CREW_SUIT_PALETTE: readonly {
  name: string;
  suitHex: string;
  accentHex: string;
}[] = [
  { name: 'Crimson', suitHex: '#EF4444', accentHex: '#FCA5A5' },
  { name: 'Cyan', suitHex: '#06B6D4', accentHex: '#67E8F9' },
  { name: 'Solar', suitHex: '#F59E0B', accentHex: '#FDE68A' },
  { name: 'Emerald', suitHex: '#10B981', accentHex: '#6EE7B7' },
  { name: 'Violet', suitHex: '#8B5CF6', accentHex: '#DDD6FE' },
  { name: 'Tangerine', suitHex: '#F97316', accentHex: '#FED7AA' },
  { name: 'Magenta', suitHex: '#EC4899', accentHex: '#FBCFE8' },
  { name: 'Arctic', suitHex: '#E2E8F0', accentHex: '#38BDF8' },
  { name: 'Cobalt', suitHex: '#3B82F6', accentHex: '#93C5FD' },
  { name: 'Lime', suitHex: '#84CC16', accentHex: '#D9F99D' },
] as const;

export const SHIP_ROOMS: readonly ShipRoomDef[] = [
  {
    id: 'cafeteria',
    name: 'Cafeteria',
    shortName: 'CAFE',
    isCorridor: false,
    bounds: { minX: -9, maxX: 9, minZ: -7, maxZ: 7 },
    ceilingY: 5.2,
    accentHex: '#38BDF8',
    lightHex: '#FFE4C4',
    visibleNeighbors: ['cafeteria', 'corridor_north', 'corridor_west', 'corridor_south', 'corridor_east', 'navigation', 'airlock'],
    center: { x: 0, z: 0 },
  },
  {
    id: 'corridor_north',
    name: 'Bridge Access',
    shortName: 'N-HALL',
    isCorridor: true,
    bounds: { minX: -3, maxX: 3, minZ: -13, maxZ: -7 },
    ceilingY: 4.2,
    accentHex: '#0EA5E9',
    lightHex: '#BAE6FD',
    visibleNeighbors: ['corridor_north', 'cafeteria', 'navigation', 'medbay'],
    center: { x: 0, z: -10 },
  },
  {
    id: 'navigation',
    name: 'Navigation Bridge',
    shortName: 'BRIDGE',
    isCorridor: false,
    bounds: { minX: -11, maxX: 11, minZ: -25, maxZ: -13 },
    ceilingY: 5.8,
    accentHex: '#06B6D4',
    lightHex: '#7DD3FC',
    visibleNeighbors: ['navigation', 'corridor_north', 'cafeteria', 'medbay'],
    center: { x: 0, z: -19 },
  },
  {
    id: 'corridor_west',
    name: 'Port Spine Corridor',
    shortName: 'W-HALL',
    isCorridor: true,
    bounds: { minX: -17, maxX: -9, minZ: -3, maxZ: 3 },
    ceilingY: 4.2,
    accentHex: '#F97316',
    lightHex: '#FED7AA',
    visibleNeighbors: ['corridor_west', 'cafeteria', 'medbay', 'security', 'reactor'],
    center: { x: -13, z: 0 },
  },
  {
    id: 'medbay',
    name: 'Medbay',
    shortName: 'MEDBAY',
    isCorridor: false,
    bounds: { minX: -19, maxX: -9, minZ: -14, maxZ: -3 },
    ceilingY: 4.6,
    accentHex: '#10B981',
    lightHex: '#A7F3D0',
    visibleNeighbors: ['medbay', 'corridor_west', 'corridor_north', 'reactor'],
    center: { x: -14, z: -8.5 },
  },
  {
    id: 'security',
    name: 'Security',
    shortName: 'SECURITY',
    isCorridor: false,
    bounds: { minX: -19, maxX: -9, minZ: 3, maxZ: 14 },
    ceilingY: 4.6,
    accentHex: '#38BDF8',
    lightHex: '#93C5FD',
    visibleNeighbors: ['security', 'corridor_west', 'reactor', 'engine'],
    center: { x: -14, z: 8.5 },
  },
  {
    id: 'reactor',
    name: 'Reactor Core',
    shortName: 'REACTOR',
    isCorridor: false,
    bounds: { minX: -31, maxX: -17, minZ: -9, maxZ: 9 },
    ceilingY: 6.2,
    accentHex: '#06B6D4',
    lightHex: '#22D3EE',
    visibleNeighbors: ['reactor', 'corridor_west', 'medbay', 'security', 'engine'],
    center: { x: -24, z: 0 },
  },
  {
    id: 'corridor_south',
    name: 'Aft Engineering Hall',
    shortName: 'S-HALL',
    isCorridor: true,
    bounds: { minX: -3, maxX: 3, minZ: 7, maxZ: 14 },
    ceilingY: 4.2,
    accentHex: '#F59E0B',
    lightHex: '#FDE68A',
    visibleNeighbors: ['corridor_south', 'cafeteria', 'engine', 'storage', 'security'],
    center: { x: 0, z: 10.5 },
  },
  {
    id: 'engine',
    name: 'Engine Room',
    shortName: 'ENGINE',
    isCorridor: false,
    bounds: { minX: -17, maxX: -3, minZ: 14, maxZ: 25 },
    ceilingY: 5.6,
    accentHex: '#F97316',
    lightHex: '#FDBA74',
    visibleNeighbors: ['engine', 'corridor_south', 'security', 'storage'],
    center: { x: -10, z: 19.5 },
  },
  {
    id: 'storage',
    name: 'Storage Bay',
    shortName: 'STORAGE',
    isCorridor: false,
    bounds: { minX: 3, maxX: 17, minZ: 12, maxZ: 24 },
    ceilingY: 5.2,
    accentHex: '#F59E0B',
    lightHex: '#FDE68A',
    visibleNeighbors: ['storage', 'corridor_south', 'engine', 'corridor_east'],
    center: { x: 10, z: 18 },
  },
  {
    id: 'corridor_east',
    name: 'Starboard Lock Corridor',
    shortName: 'E-HALL',
    isCorridor: true,
    bounds: { minX: 9, maxX: 16, minZ: -3, maxZ: 3 },
    ceilingY: 4.2,
    accentHex: '#38BDF8',
    lightHex: '#BAE6FD',
    visibleNeighbors: ['corridor_east', 'cafeteria', 'airlock', 'storage'],
    center: { x: 12.5, z: 0 },
  },
  {
    id: 'airlock',
    name: 'Airlock Bay',
    shortName: 'AIRLOCK',
    isCorridor: false,
    bounds: { minX: 16, maxX: 27, minZ: -7, maxZ: 7 },
    ceilingY: 5.0,
    accentHex: '#F97316',
    lightHex: '#FED7AA',
    visibleNeighbors: ['airlock', 'corridor_east', 'cafeteria'],
    center: { x: 21.5, z: 0 },
  },
] as const;

export const SHIP_ROOM_MAP: Record<ShipRoomId, ShipRoomDef> = SHIP_ROOMS.reduce(
  (acc, r) => {
    acc[r.id] = r;
    return acc;
  },
  {} as Record<ShipRoomId, ShipRoomDef>
);

export const SHIP_DOORS: readonly ShipDoorDef[] = [
  { id: 'door_cafe_n', x: 0, z: -7, axis: 'x', width: 3.4, height: 3.1, rooms: ['cafeteria', 'corridor_north'] },
  { id: 'door_nav_s', x: 0, z: -13, axis: 'x', width: 3.6, height: 3.1, rooms: ['corridor_north', 'navigation'] },
  { id: 'door_cafe_w', x: -9, z: 0, axis: 'z', width: 3.4, height: 3.1, rooms: ['cafeteria', 'corridor_west'] },
  { id: 'door_med_s', x: -13.5, z: -3, axis: 'x', width: 3.2, height: 3.0, rooms: ['corridor_west', 'medbay'] },
  { id: 'door_sec_n', x: -13.5, z: 3, axis: 'x', width: 3.2, height: 3.0, rooms: ['corridor_west', 'security'] },
  { id: 'door_react_e', x: -17, z: 0, axis: 'z', width: 3.6, height: 3.2, rooms: ['corridor_west', 'reactor'] },
  { id: 'door_cafe_s', x: 0, z: 7, axis: 'x', width: 3.4, height: 3.1, rooms: ['cafeteria', 'corridor_south'] },
  { id: 'door_eng_e', x: -3, z: 14.5, axis: 'z', width: 3.2, height: 3.1, rooms: ['corridor_south', 'engine'] },
  { id: 'door_stor_w', x: 3, z: 14.5, axis: 'z', width: 3.2, height: 3.1, rooms: ['corridor_south', 'storage'] },
  { id: 'door_cafe_e', x: 9, z: 0, axis: 'z', width: 3.4, height: 3.1, rooms: ['cafeteria', 'corridor_east'] },
  { id: 'door_air_w', x: 16, z: 0, axis: 'z', width: 3.4, height: 3.1, rooms: ['corridor_east', 'airlock'] },
] as const;

export const SHIP_VENTS: readonly ShipVentDef[] = [
  { id: 'vent_cafe', roomId: 'cafeteria', x: 6.8, z: -4.8, linksTo: ['vent_nav', 'vent_airlock'] },
  { id: 'vent_nav', roomId: 'navigation', x: 8.2, z: -15.6, linksTo: ['vent_cafe', 'vent_medbay'] },
  { id: 'vent_medbay', roomId: 'medbay', x: -16.8, z: -11.6, linksTo: ['vent_nav', 'vent_security'] },
  { id: 'vent_security', roomId: 'security', x: -16.8, z: 11.6, linksTo: ['vent_medbay', 'vent_reactor'] },
  { id: 'vent_reactor', roomId: 'reactor', x: -28.4, z: -6.2, linksTo: ['vent_security', 'vent_engine'] },
  { id: 'vent_engine', roomId: 'engine', x: -14.4, z: 22.4, linksTo: ['vent_reactor', 'vent_storage'] },
  { id: 'vent_storage', roomId: 'storage', x: 14.2, z: 21.4, linksTo: ['vent_engine', 'vent_airlock'] },
  { id: 'vent_airlock', roomId: 'airlock', x: 18.4, z: 4.8, linksTo: ['vent_storage', 'vent_cafe'] },
] as const;

export const SHIP_TASKS: readonly ShipTaskDef[] = [
  {
    id: 'task_helm',
    kind: 'CALIBRATE_HELM',
    title: 'Calibrate Star Helm',
    prompt: 'Align the Orion-IX navigation beacons across 3 orbital relays.',
    roomId: 'navigation',
    x: 0,
    z: -21.8,
    accentHex: '#06B6D4',
  },
  {
    id: 'task_reactor',
    kind: 'STABILIZE_REACTOR',
    title: 'Stabilize Fusion Core',
    prompt: 'Balance plasma containment rings to nominal magnetic resonance.',
    roomId: 'reactor',
    x: -24,
    z: -5.4,
    accentHex: '#22D3EE',
  },
  {
    id: 'task_medbay',
    kind: 'MEDBAY_BIOMETRIC',
    title: 'Run Bio-Scanner',
    prompt: 'Sync atmospheric oxygen & crew biometric telemetry.',
    roomId: 'medbay',
    x: -14,
    z: -11.4,
    accentHex: '#10B981',
  },
  {
    id: 'task_engine',
    kind: 'ALIGN_THRUSTERS',
    title: 'Align Ion Thrusters',
    prompt: 'Equalize port and starboard ion manifold pressure.',
    roomId: 'engine',
    x: -10.5,
    z: 22.2,
    accentHex: '#F97316',
  },
  {
    id: 'task_storage',
    kind: 'SORT_CARGO_CELLS',
    title: 'Lock Fuel Cells',
    prompt: 'Verify plasma storage crate magnetic clamps.',
    roomId: 'storage',
    x: 13.6,
    z: 15.2,
    accentHex: '#F59E0B',
  },
  {
    id: 'task_security',
    kind: 'SYNC_SECURITY_FEED',
    title: 'Sync Surveillance Grid',
    prompt: 'Encrypt all 4 ship deck security monitor uplinks.',
    roomId: 'security',
    x: -16.2,
    z: 8.2,
    accentHex: '#38BDF8',
  },
  {
    id: 'task_airlock',
    kind: 'PRESSURIZE_AIRLOCK',
    title: 'Test Airlock Seals',
    prompt: 'Cycle outer vacuum gasket sensors to green.',
    roomId: 'airlock',
    x: 22.8,
    z: -4.4,
    accentHex: '#FB923C',
  },
  {
    id: 'task_cafe',
    kind: 'PURGE_CAFETERIA_FILTER',
    title: 'Purge Air Scrubber',
    prompt: 'Flush Cafeteria CO2 circulation intake manifolds.',
    roomId: 'cafeteria',
    x: -6.5,
    z: -4.8,
    accentHex: '#38BDF8',
  },
] as const;

export const SABOTAGE_NODES: readonly SabotageNodeDef[] = [
  { type: 'REACTOR', title: 'Reactor Overload', roomId: 'reactor', x: -24, z: 5.5, durationSec: 42 },
  { type: 'OXYGEN', title: 'Life Support Drain', roomId: 'medbay', x: -11.5, z: -11.4, durationSec: 40 },
  { type: 'LIGHTS', title: 'Deck Power Cut', roomId: 'engine', x: -6.4, z: 21.8, durationSec: 36 },
] as const;

export const EMERGENCY_TABLE_CENTER = { x: 0, z: 0 } as const;
export const AIRLOCK_CHAMBER_CENTER = { x: 22.0, z: 0 } as const;
export const SECURITY_MONITOR_CONSOLE = { x: -16.4, z: 8.4 } as const;

export const SHIP_OBSTACLES: readonly ShipRectBox[] = [
  { id: 'obs_cafe_table', minX: -2.2, maxX: 2.2, minZ: -2.2, maxZ: 2.2, height: 1.2 },
  { id: 'obs_reactor_core', minX: -26.4, maxX: -21.6, minZ: -2.4, maxZ: 2.4, height: 6.0 },
  { id: 'obs_engine_block', minX: -12.6, maxX: -7.8, minZ: 17.0, maxZ: 19.6, height: 2.8 },
  { id: 'obs_storage_crates', minX: 7.2, maxX: 10.6, minZ: 15.8, maxZ: 18.8, height: 2.2 },
  { id: 'obs_bridge_helm', minX: -3.2, maxX: 3.2, minZ: -20.8, maxZ: -18.8, height: 1.3 },
];

export const SHIP_MAP_BOUNDS = {
  minX: -32,
  maxX: 29,
  minZ: -26,
  maxZ: 26,
} as const;

export function getCafeteriaSpawnPose(slotIndex: number, totalPlayers: number): { x: number; z: number; yaw: number } {
  const count = Math.max(6, totalPlayers);
  const angle = (slotIndex / count) * Math.PI * 2 - Math.PI / 2;
  const radius = 4.25;
  const x = Math.cos(angle) * radius;
  const z = Math.sin(angle) * radius;
  const yaw = Math.atan2(-x, -z);
  return { x, z, yaw };
}

export function getMeetingSeatPose(slotIndex: number, totalAlive: number): { x: number; z: number; yaw: number } {
  const count = Math.max(2, totalAlive);
  const angle = (slotIndex / count) * Math.PI * 2 - Math.PI / 2;
  const radius = 3.1;
  const x = Math.cos(angle) * radius;
  const z = Math.sin(angle) * radius;
  const yaw = Math.atan2(-x, -z);
  return { x, z, yaw };
}

export function findShipRoomAt(x: number, z: number): ShipRoomId {
  for (const room of SHIP_ROOMS) {
    if (
      x >= room.bounds.minX &&
      x <= room.bounds.maxX &&
      z >= room.bounds.minZ &&
      z <= room.bounds.maxZ
    ) {
      return room.id;
    }
  }
  let best: ShipRoomId = 'cafeteria';
  let bestDist = Infinity;
  for (const room of SHIP_ROOMS) {
    const d = Math.hypot(x - room.center.x, z - room.center.z);
    if (d < bestDist) {
      bestDist = d;
      best = room.id;
    }
  }
  return best;
}

export function isPointWalkableOnShip(x: number, z: number, radius = 0.52): boolean {
  for (const obs of SHIP_OBSTACLES) {
    if (
      x > obs.minX - radius &&
      x < obs.maxX + radius &&
      z > obs.minZ - radius &&
      z < obs.maxZ + radius
    ) {
      return false;
    }
  }

  for (const room of SHIP_ROOMS) {
    const b = room.bounds;
    if (
      x >= b.minX + radius &&
      x <= b.maxX - radius &&
      z >= b.minZ + radius &&
      z <= b.maxZ - radius
    ) {
      return true;
    }
  }

  for (const door of SHIP_DOORS) {
    const halfW = door.width * 0.5 - radius * 0.65;
    if (door.axis === 'x') {
      if (Math.abs(x - door.x) <= halfW && Math.abs(z - door.z) <= radius + 0.9) {
        return true;
      }
    } else {
      if (Math.abs(z - door.z) <= halfW && Math.abs(x - door.x) <= radius + 0.9) {
        return true;
      }
    }
  }

  return false;
}

export function resolveShipMovement(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  radius = 0.52
): { x: number; z: number } {
  if (isPointWalkableOnShip(toX, toZ, radius)) {
    return { x: toX, z: toZ };
  }
  if (isPointWalkableOnShip(toX, fromZ, radius)) {
    return { x: toX, z: fromZ };
  }
  if (isPointWalkableOnShip(fromX, toZ, radius)) {
    return { x: fromX, z: toZ };
  }
  return { x: fromX, z: fromZ };
}

export const SHIP_BOT_WAYPOINTS: readonly { id: ShipRoomId; x: number; z: number }[] = [
  { id: 'cafeteria', x: 0, z: -4.2 },
  { id: 'corridor_north', x: 0, z: -10 },
  { id: 'navigation', x: 0, z: -16.5 },
  { id: 'navigation', x: -5.5, z: -17.5 },
  { id: 'cafeteria', x: -5.2, z: 0 },
  { id: 'corridor_west', x: -13, z: 0 },
  { id: 'medbay', x: -13.5, z: -8.5 },
  { id: 'security', x: -13.5, z: 8.5 },
  { id: 'reactor', x: -20, z: 0 },
  { id: 'reactor', x: -24, z: -5.2 },
  { id: 'cafeteria', x: 0, z: 4.5 },
  { id: 'corridor_south', x: 0, z: 12 },
  { id: 'engine', x: -8.5, z: 15.2 },
  { id: 'storage', x: 8.5, z: 14.5 },
  { id: 'cafeteria', x: 5.5, z: 0 },
  { id: 'corridor_east', x: 12.5, z: 0 },
  { id: 'airlock', x: 19.5, z: 0 },
] as const;

export const SHIP_SECURITY_CAMERAS: readonly {
  id: string;
  label: string;
  roomId: ShipRoomId;
  pos: [number, number, number];
  lookAt: [number, number, number];
}[] = [
  {
    id: 'cam_cafe',
    label: 'CAM 01 · CAFETERIA',
    roomId: 'cafeteria',
    pos: [7.8, 4.4, -5.8],
    lookAt: [0, 1.0, 0],
  },
  {
    id: 'cam_bridge',
    label: 'CAM 02 · NAV BRIDGE',
    roomId: 'navigation',
    pos: [-9.2, 4.8, -14.2],
    lookAt: [0, 1.5, -23.5],
  },
  {
    id: 'cam_reactor',
    label: 'CAM 03 · REACTOR CORE',
    roomId: 'reactor',
    pos: [-18.2, 4.9, -7.2],
    lookAt: [-24.5, 1.8, 0.5],
  },
  {
    id: 'cam_airlock',
    label: 'CAM 04 · AIRLOCK BAY',
    roomId: 'airlock',
    pos: [17.2, 4.2, -5.4],
    lookAt: [24.2, 1.4, 0.5],
  },
] as const;
