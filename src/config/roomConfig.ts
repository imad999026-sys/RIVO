export const ROOM_TAGS = [
  'Music',
  'Chill',
  'Gaming',
  'Movies',
  'Songs',
  'Friends',
  'Dating',
  'Comedy',
  'Study',
  'Spiritual',
  'Late Night',
] as const;

export type RoomTag = (typeof ROOM_TAGS)[number];

export const MAX_ROOM_TAGS = 3;

export function sanitizeRoomTags(input: unknown): RoomTag[] {
  if (!Array.isArray(input)) return [];
  const allowed = new Set<string>(ROOM_TAGS);
  const out: RoomTag[] = [];
  for (const item of input) {
    const val = String(item || '').trim();
    if (allowed.has(val) && !out.includes(val as RoomTag)) {
      out.push(val as RoomTag);
      if (out.length >= MAX_ROOM_TAGS) break;
    }
  }
  return out;
}

export type RoomThemePresetId =
  | 'NEON_NIGHT_LOUNGE'
  | 'LUXURY_PENTHOUSE'
  | 'STARRY_SKY'
  | 'GARDEN'
  | 'COZY_CAFE'
  | 'ROYAL_PURPLE'
  | 'NEON_BLUE_GALAXY'
  | 'BLACK_GOLD_ROYAL';

export interface RoomThemeDefinition {
  id: RoomThemePresetId;
  name: string;
  subtitle: string;
  accentHex: string;
  previewGradient: string;
  featured: boolean;
}

export const ROOM_THEME_PRESETS: RoomThemeDefinition[] = [
  {
    id: 'ROYAL_PURPLE',
    name: 'Royal Curtain',
    subtitle: 'Signature velvet curtains & golden chandelier',
    accentHex: '#F5C542',
    previewGradient: 'linear-gradient(135deg, #160828 0%, #3A1566 52%, #1B0A2E 100%)',
    featured: true,
  },
  {
    id: 'NEON_NIGHT_LOUNGE',
    name: 'Neon Night Lounge',
    subtitle: 'Electric violet & cyan rooftop club glow',
    accentHex: '#22D3EE',
    previewGradient: 'linear-gradient(135deg, #090617 0%, #1F1147 48%, #0E3B5A 100%)',
    featured: true,
  },
  {
    id: 'LUXURY_PENTHOUSE',
    name: 'Luxury Penthouse',
    subtitle: 'Obsidian marble, warm chandelier gold & skyline',
    accentHex: '#F59E0B',
    previewGradient: 'linear-gradient(135deg, #0D0A07 0%, #2B1F0F 50%, #16110B 100%)',
    featured: true,
  },
  {
    id: 'STARRY_SKY',
    name: 'Starry Sky',
    subtitle: 'Deep midnight cosmos with drifting starlight',
    accentHex: '#818CF8',
    previewGradient: 'linear-gradient(135deg, #040714 0%, #0E183C 52%, #1B1445 100%)',
    featured: true,
  },
  {
    id: 'GARDEN',
    name: 'Garden',
    subtitle: 'Moonlit botanical terrace & firefly mist',
    accentHex: '#34D399',
    previewGradient: 'linear-gradient(135deg, #061410 0%, #0F2D22 52%, #0B1F1B 100%)',
    featured: true,
  },
  {
    id: 'COZY_CAFE',
    name: 'Cozy Cafe',
    subtitle: 'Warm espresso amber lights & late-night rain',
    accentHex: '#FB923C',
    previewGradient: 'linear-gradient(135deg, #160D09 0%, #341E14 50%, #1B110D 100%)',
    featured: true,
  },
  {
    id: 'NEON_BLUE_GALAXY',
    name: 'Neon Blue Galaxy',
    subtitle: 'Electric nebula cyan & sapphire horizon',
    accentHex: '#38BDF8',
    previewGradient: 'linear-gradient(135deg, #050C1F 0%, #0B254B 55%, #07122B 100%)',
    featured: false,
  },
  {
    id: 'BLACK_GOLD_ROYAL',
    name: 'Black Gold Royal',
    subtitle: 'Velvet obsidian with sovereign gold sheen',
    accentHex: '#FBBF24',
    previewGradient: 'linear-gradient(135deg, #090807 0%, #231B0E 55%, #0B0A08 100%)',
    featured: false,
  },
];

export const VALID_ROOM_THEME_IDS = new Set<string>(ROOM_THEME_PRESETS.map((t) => t.id));

export type RelationshipTagId =
  | 'buddy'
  | 'master'
  | 'healer'
  | 'siblings'
  | 'confident'
  | 'bro'
  | 'bestie'
  | 'friend';

export interface RelationshipTagDef {
  id: RelationshipTagId;
  label: string;
  motif: 'glove' | 'fox_mask' | 'headphones' | 'clover' | 'puzzle' | 'diamond' | 'bow' | 'beer_mugs';
  subtitle: string;
  color: string;
  secondaryColor: string;
  glowHex: string;
  badgeText: string;
}

export const ROOM_SEAT_CONFIG = {
  /** Base design width in dp for voice room seat stage scaling (s = W / 360) */
  designWidthDp: 360,
  /** Top pair (Seats 1 & 2) circular avatar diameter at 360dp */
  topPairAvatarDp: 64,
  /** Main rows A & B (Seats 3..10) circular avatar diameter at 360dp */
  mainRowAvatarDp: 46,
  /** Extra lower row (Seats 11..16) circular avatar diameter at 360dp */
  extraRowAvatarDp: 32,
  /** Legacy compatibility fields */
  seatAvatarSize: 46,
  seatFrameWellSize: 46,
  extraSeatAvatarSize: 32,
  extraSeatFrameWellSize: 32,
  mainSeatCount: 10,
  extraSeatCount: 6,
  /** Minimum Room Level required to unlock Extra Lower Seats (Seats 11-16) */
  extraSeatsUnlockLevel: 8,
  /** Maximum concurrent voice publishers allowed in a room (default 16) */
  maxVoicePublishers: 16,
  /** Default temporary removal duration (minutes) when an admin/owner removes a user from the room */
  tempKickDurationMinutes: 15,
  /** Uniform vertical row gap between seat rows (px) */
  seatRowGapPx: 14,
  /** Horizontal side padding on each edge of the seat stage */
  seatHorizontalPaddingPx: 8,
  /** Minimum width of the neighbor heartbeat link span (px) */
  minNeighborGapPx: 20,
  /** Tag emblem size in the center of a neighbor link (px) */
  tagEmblemSizePx: 30,
  /** CP heart size at CP Lv.1 (px) */
  cpHeartMinSizePx: 24,
  /** CP heart size at CP Lv.10 (px) */
  cpHeartMaxSizePx: 38,
} as const;

export interface SeatSlotGeometrySpec {
  seatIndex: number;
  row: 'TOP' | 'ROW_A' | 'ROW_B' | 'EXTRA';
  /** Center X as a fraction of full stage width W (0..1) */
  xFraction: number;
  /** Center Y in design dp (multiply by s = W / 360) */
  yDp: number;
  /** Circular avatar diameter in design dp (multiply by s = W / 360) */
  diameterDp: number;
  /** Gap between bottom of avatar circle and username baseline top in design dp */
  nameOffsetDp: number;
  /** Username font size in design dp */
  nameFontDp: number;
  /** Max label width as a fraction of stage width W */
  maxNameWidthFraction: number;
}

/**
 * Exact 360dp coordinate table for Normal, Advanced, and Video room seat stages.
 * All dp values scale linearly by s = W / 360.
 */
export const ROOM_SEAT_GEOMETRY_SPECS: readonly SeatSlotGeometrySpec[] = [
  // TOP PAIR (Seats 1 & 2): equal 64dp diameter, x = 0.36W & 0.64W, y = 70dp
  { seatIndex: 0, row: 'TOP', xFraction: 0.36, yDp: 70, diameterDp: 64, nameOffsetDp: 8, nameFontDp: 12, maxNameWidthFraction: 0.27 },
  { seatIndex: 1, row: 'TOP', xFraction: 0.64, yDp: 70, diameterDp: 64, nameOffsetDp: 8, nameFontDp: 12, maxNameWidthFraction: 0.27 },
  // ROW A (Seats 3, 4, 5, 6): 46dp diameter, x = 0.12, 0.36, 0.64, 0.88W, y = 190dp
  { seatIndex: 2, row: 'ROW_A', xFraction: 0.12, yDp: 190, diameterDp: 46, nameOffsetDp: 6, nameFontDp: 12, maxNameWidthFraction: 0.22 },
  { seatIndex: 3, row: 'ROW_A', xFraction: 0.36, yDp: 190, diameterDp: 46, nameOffsetDp: 6, nameFontDp: 12, maxNameWidthFraction: 0.22 },
  { seatIndex: 4, row: 'ROW_A', xFraction: 0.64, yDp: 190, diameterDp: 46, nameOffsetDp: 6, nameFontDp: 12, maxNameWidthFraction: 0.22 },
  { seatIndex: 5, row: 'ROW_A', xFraction: 0.88, yDp: 190, diameterDp: 46, nameOffsetDp: 6, nameFontDp: 12, maxNameWidthFraction: 0.22 },
  // ROW B (Seats 7, 8, 9, 10): 46dp diameter, same x, y = 270dp
  { seatIndex: 6, row: 'ROW_B', xFraction: 0.12, yDp: 270, diameterDp: 46, nameOffsetDp: 6, nameFontDp: 12, maxNameWidthFraction: 0.22 },
  { seatIndex: 7, row: 'ROW_B', xFraction: 0.36, yDp: 270, diameterDp: 46, nameOffsetDp: 6, nameFontDp: 12, maxNameWidthFraction: 0.22 },
  { seatIndex: 8, row: 'ROW_B', xFraction: 0.64, yDp: 270, diameterDp: 46, nameOffsetDp: 6, nameFontDp: 12, maxNameWidthFraction: 0.22 },
  { seatIndex: 9, row: 'ROW_B', xFraction: 0.88, yDp: 270, diameterDp: 46, nameOffsetDp: 6, nameFontDp: 12, maxNameWidthFraction: 0.22 },
  // EXTRA ROW (Seats 11..16): 32dp diameter, y = 340dp
  { seatIndex: 10, row: 'EXTRA', xFraction: 0.097, yDp: 340, diameterDp: 32, nameOffsetDp: 5, nameFontDp: 10, maxNameWidthFraction: 0.145 },
  { seatIndex: 11, row: 'EXTRA', xFraction: 0.25, yDp: 340, diameterDp: 32, nameOffsetDp: 5, nameFontDp: 10, maxNameWidthFraction: 0.145 },
  { seatIndex: 12, row: 'EXTRA', xFraction: 0.423, yDp: 340, diameterDp: 32, nameOffsetDp: 5, nameFontDp: 10, maxNameWidthFraction: 0.145 },
  { seatIndex: 13, row: 'EXTRA', xFraction: 0.577, yDp: 340, diameterDp: 32, nameOffsetDp: 5, nameFontDp: 10, maxNameWidthFraction: 0.145 },
  { seatIndex: 14, row: 'EXTRA', xFraction: 0.746, yDp: 340, diameterDp: 32, nameOffsetDp: 5, nameFontDp: 10, maxNameWidthFraction: 0.145 },
  { seatIndex: 15, row: 'EXTRA', xFraction: 0.903, yDp: 340, diameterDp: 32, nameOffsetDp: 5, nameFontDp: 10, maxNameWidthFraction: 0.145 },
] as const;

export const ROOM_SEAT_STAGE_HEIGHT_DP = {
  /** Compact height directly under Row B usernames (y=270 + 23 + 6 + 15 + 6 = 320dp) */
  base: 320,
  /** Expanded height directly under Extra Row usernames (y=340 + 16 + 5 + 13 + 6 = 380dp) */
  withExtraRow: 380,
} as const;

export interface ComputedSeatPosition {
  seatIndex: number;
  row: 'TOP' | 'ROW_A' | 'ROW_B' | 'EXTRA';
  centerX: number;
  centerY: number;
  diameter: number;
  radius: number;
  nameTopY: number;
  nameFontPx: number;
  maxNameWidth: number;
}

export function computeSeatStageGeometry(stageWidthPx: number, extraSeatsEnabled: boolean): {
  width: number;
  scale: number;
  stageHeight: number;
  seats: ComputedSeatPosition[];
} {
  const safeW = Math.max(280, Number(stageWidthPx) || 360);
  const scale = safeW / ROOM_SEAT_CONFIG.designWidthDp;
  const visibleSpecs = extraSeatsEnabled
    ? ROOM_SEAT_GEOMETRY_SPECS
    : ROOM_SEAT_GEOMETRY_SPECS.slice(0, 10);
  const seats: ComputedSeatPosition[] = visibleSpecs.map((spec) => {
    const diameter = spec.diameterDp * scale;
    const radius = diameter / 2;
    const centerX = spec.xFraction * safeW;
    const centerY = spec.yDp * scale;
    return {
      seatIndex: spec.seatIndex,
      row: spec.row,
      centerX,
      centerY,
      diameter,
      radius,
      nameTopY: centerY + radius + spec.nameOffsetDp * scale,
      nameFontPx: spec.nameFontDp * scale,
      maxNameWidth: spec.maxNameWidthFraction * safeW,
    };
  });
  const stageHeight = Math.round(
    (extraSeatsEnabled ? ROOM_SEAT_STAGE_HEIGHT_DP.withExtraRow : ROOM_SEAT_STAGE_HEIGHT_DP.base) *
      scale
  );
  return { width: safeW, scale, stageHeight, seats };
}

/**
 * Single source of truth for maximum Room Admins by Room Level (shared by server & client).
 * Default tiers: Lv 1-2 => 2, Lv 3-5 => 4, Lv 6-7 => 6, Lv 8+ => 8.
 * Normal rooms (level 0/1) use tier 1 (2 admins). CP / Wedding rooms keep their own rule (0 admins).
 */
export interface RoomAdminTierConfig {
  minLevel: number;
  maxLevel: number | null;
  maxAdmins: number;
}

export const ROOM_ADMIN_LIMITS_CONFIG: readonly RoomAdminTierConfig[] = [
  { minLevel: 0, maxLevel: 2, maxAdmins: 2 },
  { minLevel: 3, maxLevel: 5, maxAdmins: 4 },
  { minLevel: 6, maxLevel: 7, maxAdmins: 6 },
  { minLevel: 8, maxLevel: null, maxAdmins: 8 },
] as const;

export function getMaxAdminsForRoomLevel(roomLevel: number): number {
  const lv = Math.max(0, Math.floor(Number(roomLevel) || 0));
  for (const tier of ROOM_ADMIN_LIMITS_CONFIG) {
    if (lv >= tier.minLevel && (tier.maxLevel === null || lv <= tier.maxLevel)) {
      return tier.maxAdmins;
    }
  }
  return 2;
}

export function getRoomRoleLimitsForLevel(roomLevel: number, isCpRoom = false): {
  maxAdmins: number;
  maxCoOwners: number;
} {
  if (isCpRoom) {
    return { maxAdmins: 0, maxCoOwners: 1 };
  }
  const lv = Math.max(0, Math.floor(Number(roomLevel) || 0));
  return {
    maxAdmins: getMaxAdminsForRoomLevel(lv),
    maxCoOwners: lv >= 10 ? 2 : lv >= 9 ? 1 : 0,
  };
}


export function getCpHeartSizePx(cpLevel: number = 1): number {
  const clamped = Math.max(1, Math.min(10, Math.round(Number(cpLevel) || 1)));
  const span = ROOM_SEAT_CONFIG.cpHeartMaxSizePx - ROOM_SEAT_CONFIG.cpHeartMinSizePx;
  return Math.round(ROOM_SEAT_CONFIG.cpHeartMinSizePx + ((clamped - 1) / 9) * span);
}

export function getCpHeartImagePath(cpLevel: number = 1): string {
  const clamped = Math.max(1, Math.min(10, Math.round(Number(cpLevel) || 1)));
  return `/assets/cp/heart_${clamped}.webp`;
}

export interface RelationshipLinkPalette {
  key: string;
  primary: string;
  light: string;
  secondary: string;
  glowRgba: string;
}

export const RELATIONSHIP_LINK_PALETTES: Record<string, RelationshipLinkPalette> = {
  cp: {
    key: 'cp',
    primary: '#FF3B7F',
    light: '#FF9EC2',
    secondary: '#E11D48',
    glowRgba: 'rgba(255, 59, 127, 0.72)',
  },
  bro: {
    key: 'bro',
    primary: '#3B82F6',
    light: '#93C5FD',
    secondary: '#1D4ED8',
    glowRgba: 'rgba(59, 130, 246, 0.7)',
  },
  bestie: {
    key: 'bestie',
    primary: '#EF4444',
    light: '#FCA5A5',
    secondary: '#DC2626',
    glowRgba: 'rgba(239, 68, 68, 0.72)',
  },
  sis: {
    key: 'sis',
    primary: '#EC4899',
    light: '#F9A8D4',
    secondary: '#DB2777',
    glowRgba: 'rgba(236, 72, 153, 0.72)',
  },
  buddy: {
    key: 'buddy',
    primary: '#06B6D4',
    light: '#67E8F9',
    secondary: '#0891B2',
    glowRgba: 'rgba(6, 182, 212, 0.72)',
  },
  master: {
    key: 'master',
    primary: '#A855F7',
    light: '#D8B4FE',
    secondary: '#7E22CE',
    glowRgba: 'rgba(168, 85, 247, 0.72)',
  },
  healer: {
    key: 'healer',
    primary: '#22C55E',
    light: '#86EFAC',
    secondary: '#16A34A',
    glowRgba: 'rgba(34, 197, 94, 0.7)',
  },
  friend: {
    key: 'friend',
    primary: '#F59E0B',
    light: '#FDE68A',
    secondary: '#D97706',
    glowRgba: 'rgba(245, 158, 11, 0.72)',
  },
  confident: {
    key: 'confident',
    primary: '#8B5CF6',
    light: '#C4B5FD',
    secondary: '#6D28D9',
    glowRgba: 'rgba(139, 92, 246, 0.72)',
  },
};

export function getRelationshipLinkPalette(
  kind: 'CP' | 'TAG',
  tagId?: string | null
): RelationshipLinkPalette {
  if (kind === 'CP') return RELATIONSHIP_LINK_PALETTES.cp;
  const raw = String(tagId || '')
    .trim()
    .toLowerCase()
    .replace(/^gift_rel_/, '');
  const normalized =
    raw === 'siblings' || raw === 'sis'
      ? 'sis'
      : raw === 'confidant' || raw === 'confident'
        ? 'confident'
        : raw;
  return RELATIONSHIP_LINK_PALETTES[normalized] || RELATIONSHIP_LINK_PALETTES.friend;
}

export const RELATIONSHIP_TAG_DEFS: RelationshipTagDef[] = [
  { id: 'buddy', label: 'Buddy', motif: 'glove', subtitle: 'Side-by-side partner in crime', color: '#06B6D4', secondaryColor: '#0891B2', glowHex: 'rgba(6,182,212,0.55)', badgeText: 'BD' },
  { id: 'master', label: 'Master', motif: 'fox_mask', subtitle: 'Mentor & honoured guide', color: '#A855F7', secondaryColor: '#7E22CE', glowHex: 'rgba(168,85,247,0.55)', badgeText: 'MS' },
  { id: 'healer', label: 'Healer', motif: 'headphones', subtitle: 'Late-night comfort & vibes', color: '#22C55E', secondaryColor: '#16A34A', glowHex: 'rgba(34,197,94,0.55)', badgeText: 'HL' },
  { id: 'friend', label: 'Friend', motif: 'beer_mugs', subtitle: 'Cheers to endless nights', color: '#F59E0B', secondaryColor: '#D97706', glowHex: 'rgba(245,158,11,0.55)', badgeText: 'FR' },
  { id: 'bro', label: 'Bro', motif: 'diamond', subtitle: 'Unbreakable diamond loyalty', color: '#3B82F6', secondaryColor: '#1D4ED8', glowHex: 'rgba(59,130,246,0.55)', badgeText: 'BR' },
  { id: 'bestie', label: 'Bestie', motif: 'bow', subtitle: 'Favorite person every day', color: '#EF4444', secondaryColor: '#DC2626', glowHex: 'rgba(239,68,68,0.55)', badgeText: 'BS' },
  { id: 'siblings', label: 'Sis', motif: 'clover', subtitle: 'Lucky bond for life', color: '#EC4899', secondaryColor: '#DB2777', glowHex: 'rgba(236,72,153,0.55)', badgeText: 'SS' },
  { id: 'confident', label: 'Confidant', motif: 'puzzle', subtitle: 'Two pieces that always fit', color: '#8B5CF6', secondaryColor: '#6D28D9', glowHex: 'rgba(139,92,246,0.55)', badgeText: 'CF' },
];

export const RELATIONSHIP_TAG_LEVEL_THRESHOLDS: number[] = [
  0,     // Lv.1
  100,   // Lv.2
  300,   // Lv.3
  600,   // Lv.4
  1_000, // Lv.5
  1_500, // Lv.6
  2_200, // Lv.7
  3_000, // Lv.8
  4_000, // Lv.9
  5_500, // Lv.10 (Max)
];

export function computeRelationshipTagLevel(bondPoints: number): {
  level: number;
  currentCoins: number;
  currentPoints: number;
  currentMinCoins: number;
  nextLevelCoins: number | null;
  progressPct: number;
} {
  const safe = Math.max(0, Math.floor(Number(bondPoints) || 0));
  let idx = 0;
  for (let i = 0; i < RELATIONSHIP_TAG_LEVEL_THRESHOLDS.length; i++) {
    if (safe >= RELATIONSHIP_TAG_LEVEL_THRESHOLDS[i]) idx = i;
  }
  const currentMin = RELATIONSHIP_TAG_LEVEL_THRESHOLDS[idx];
  const nextPoints = RELATIONSHIP_TAG_LEVEL_THRESHOLDS[idx + 1] ?? null;
  const progressPct = nextPoints
    ? Math.min(100, Math.max(0, Math.round(((safe - currentMin) / Math.max(1, nextPoints - currentMin)) * 100)))
    : 100;
  return {
    level: idx + 1,
    currentCoins: safe,
    currentPoints: safe,
    currentMinCoins: currentMin,
    nextLevelCoins: nextPoints,
    progressPct,
  };
}

