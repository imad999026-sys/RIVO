import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GraphicsQualityTier } from '../../lib/graphicsSettings';
import type { LobbyAvatarDescriptor } from './lobbyEngine';

export interface LobbyObstacleRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface LobbyInteriorHandle {
  group: THREE.Group;
  walkBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  obstacles: LobbyObstacleRect[];
  defaultSpawn: { x: number; z: number; yaw: number };
  spawnSlots: { x: number; z: number; yaw: number }[];
  updatePlayers: (players: LobbyAvatarDescriptor[], roomCode: string, maxPlayers: number) => void;
  renderFrame?: (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) => void;
  onResize?: (width: number, height: number) => void;
  dispose: () => void;
}

export interface BuildLudoLobbyParams {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  quality: GraphicsQualityTier;
  maxTextureSize: number;
  isSoftware: boolean;
  initialPlayers: LobbyAvatarDescriptor[];
  roomCode: string;
  maxPlayers: number;
}

// Compile-time discovery of optional /assets/games/ui/{wood_dark,wood_light,marble} files.
// Produces an empty map with zero 404 network requests when absent, and auto-loads if added later.
const OPTIONAL_UI_TEXTURES = import.meta.glob<string>(
  '/public/assets/games/ui/{wood_dark,wood_light,marble}.{webp,png,jpg,jpeg}',
  { eager: true, query: '?url', import: 'default' }
);

function findOptionalUiTextureUrl(baseName: 'wood_dark' | 'wood_light' | 'marble'): string | null {
  for (const [path, url] of Object.entries(OPTIONAL_UI_TEXTURES)) {
    if (path.includes(`/${baseName}.`) && typeof url === 'string') {
      return url;
    }
  }
  return null;
}

function clampDim(desired: number, maxTextureSize: number): number {
  return Math.max(128, Math.min(desired, maxTextureSize));
}

// ============================================================================
// GEOMETRY MERGING HELPERS (Vertex-Colored & UV-Preserving)
// ============================================================================

const _tmpCol = new THREE.Color();

function prepTexturedGeo(
  raw: THREE.BufferGeometry,
  pos?: [number, number, number],
  rot?: [number, number, number],
  scale?: [number, number, number]
): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw;
  if (g !== raw) raw.dispose();
  if (scale) g.scale(scale[0], scale[1], scale[2]);
  if (rot) {
    if (rot[0]) g.rotateX(rot[0]);
    if (rot[1]) g.rotateY(rot[1]);
    if (rot[2]) g.rotateZ(rot[2]);
  }
  if (pos) g.translate(pos[0], pos[1], pos[2]);
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (!g.getAttribute('uv')) {
    const count = g.getAttribute('position').count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  return g;
}

function prepColoredGeo(
  raw: THREE.BufferGeometry,
  colorHex: string,
  pos?: [number, number, number],
  rot?: [number, number, number],
  scale?: [number, number, number]
): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw;
  if (g !== raw) raw.dispose();
  if (scale) g.scale(scale[0], scale[1], scale[2]);
  if (rot) {
    if (rot[0]) g.rotateX(rot[0]);
    if (rot[1]) g.rotateY(rot[1]);
    if (rot[2]) g.rotateZ(rot[2]);
  }
  if (pos) g.translate(pos[0], pos[1], pos[2]);
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (g.getAttribute('uv')) g.deleteAttribute('uv');

  const count = g.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  _tmpCol.set(colorHex);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = _tmpCol.r;
    colors[i * 3 + 1] = _tmpCol.g;
    colors[i * 3 + 2] = _tmpCol.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function mergeSafe(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(geoms, false);
  for (const g of geoms) g.dispose();
  if (!merged) return new THREE.BoxGeometry(0.1, 0.1, 0.1);
  merged.computeBoundingSphere();
  return merged;
}

// ============================================================================
// PROCEDURAL PBR TEXTURES (Wood Grain, Veined Marble, Woven Rug, Noise Bump)
// ============================================================================

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createWoodTextures(
  variant: 'dark' | 'light',
  dim: number,
  anisotropy: number,
  repeatX: number,
  repeatY: number,
  planks: boolean
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const rand = seededRand(variant === 'dark' ? 4019 : 9221);
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = dim;
  diffCanvas.height = dim;
  const ctx = diffCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = dim;
  bumpCanvas.height = dim;
  const bctx = bumpCanvas.getContext('2d');

  if (ctx && bctx) {
    const baseHex = variant === 'dark' ? '#3B271A' : '#B98C5E';
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, dim, dim);

    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, dim, dim);

    const plankCount = planks ? 6 : 1;
    const plankH = dim / plankCount;

    for (let p = 0; p < plankCount; p++) {
      const py = p * plankH;
      // Subtle per-plank tone shift
      const shade = Math.round((rand() - 0.5) * 18);
      if (variant === 'dark') {
        ctx.fillStyle = `rgb(${59 + shade}, ${39 + Math.round(shade * 0.7)}, ${26 + Math.round(shade * 0.5)})`;
      } else {
        ctx.fillStyle = `rgb(${182 + shade}, ${138 + Math.round(shade * 0.8)}, ${94 + Math.round(shade * 0.6)})`;
      }
      ctx.fillRect(0, py, dim, plankH);

      // Flowing wood grain fibers
      const fiberCount = Math.round(dim * 0.24);
      for (let f = 0; f < fiberCount; f++) {
        const y0 = py + rand() * plankH;
        const amp = 1.2 + rand() * 3.2;
        const freq = 0.008 + rand() * 0.015;
        const phase = rand() * Math.PI * 2;
        const darkLine = rand() > 0.42;

        ctx.strokeStyle =
          variant === 'dark'
            ? darkLine
              ? 'rgba(22, 13, 8, 0.28)'
              : 'rgba(116, 79, 49, 0.2)'
            : darkLine
              ? 'rgba(115, 76, 42, 0.25)'
              : 'rgba(225, 189, 142, 0.22)';
        ctx.lineWidth = 1 + rand() * 1.6;
        ctx.beginPath();
        for (let x = 0; x <= dim; x += Math.max(8, dim / 32)) {
          const y = y0 + Math.sin(x * freq + phase) * amp;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        // Matching grain ridge in linear bump map
        bctx.strokeStyle = darkLine ? 'rgba(92,92,92,0.4)' : 'rgba(166,166,166,0.35)';
        bctx.lineWidth = 1.2;
        bctx.beginPath();
        bctx.moveTo(0, y0);
        bctx.lineTo(dim, y0 + Math.sin(phase) * amp);
        bctx.stroke();
      }

      if (planks) {
        // Plank bevel groove
        ctx.fillStyle = 'rgba(14, 9, 6, 0.55)';
        ctx.fillRect(0, py, dim, Math.max(2, dim * 0.006));
        bctx.fillStyle = '#222222';
        bctx.fillRect(0, py, dim, Math.max(2, dim * 0.008));

        // Staggered vertical plank end seam
        const seamX = Math.floor(((p * 0.37 + 0.19) % 1) * dim);
        ctx.fillRect(seamX, py, Math.max(2, dim * 0.005), plankH);
        bctx.fillRect(seamX, py, Math.max(2, dim * 0.007), plankH);
      }
    }
  }

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(repeatX, repeatY);
  bumpMap.anisotropy = anisotropy;

  return { map, bumpMap };
}

function createMarbleTextures(
  dim: number,
  anisotropy: number
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const rand = seededRand(7741);
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = dim;
  diffCanvas.height = dim;
  const ctx = diffCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = dim;
  bumpCanvas.height = dim;
  const bctx = bumpCanvas.getContext('2d');

  if (ctx && bctx) {
    // Warm cream-white Carrara marble base
    const grad = ctx.createLinearGradient(0, 0, dim, dim);
    grad.addColorStop(0, '#EAE6DF');
    grad.addColorStop(0.5, '#DDD7CE');
    grad.addColorStop(1, '#E7E3DC');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, dim, dim);

    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, dim, dim);

    // Soft mineral clouds
    for (let i = 0; i < 18; i++) {
      const cx = rand() * dim;
      const cy = rand() * dim;
      const r = dim * (0.12 + rand() * 0.25);
      const cloud = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      cloud.addColorStop(0, 'rgba(164, 157, 149, 0.16)');
      cloud.addColorStop(1, 'rgba(164, 157, 149, 0)');
      ctx.fillStyle = cloud;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }

    // Fine charcoal & warm gold veins
    for (let v = 0; v < 14; v++) {
      let x = rand() * dim;
      let y = 0;
      const isGold = v % 5 === 0;
      ctx.strokeStyle = isGold ? 'rgba(186, 154, 96, 0.26)' : 'rgba(92, 95, 102, 0.24)';
      ctx.lineWidth = isGold ? 1.2 : 0.9 + rand() * 2.1;
      ctx.beginPath();
      ctx.moveTo(x, y);

      bctx.strokeStyle = 'rgba(110, 110, 110, 0.4)';
      bctx.lineWidth = 1.5;
      bctx.beginPath();
      bctx.moveTo(x, y);

      const steps = 20;
      for (let s = 1; s <= steps; s++) {
        x += (rand() - 0.42) * (dim * 0.1);
        y = (s / steps) * dim;
        ctx.lineTo(x, y);
        bctx.lineTo(x, y);
      }
      ctx.stroke();
      bctx.stroke();
    }
  }

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = anisotropy;

  return { map, bumpMap };
}

function createRugTextures(
  dim: number,
  anisotropy: number
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const rand = seededRand(3117);
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = dim;
  diffCanvas.height = dim;
  const ctx = diffCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = dim;
  bumpCanvas.height = dim;
  const bctx = bumpCanvas.getContext('2d');

  if (ctx && bctx) {
    // Warm oatmeal & deep slate contemporary geometric rug
    ctx.fillStyle = '#333C4B';
    ctx.fillRect(0, 0, dim, dim);

    const inset = dim * 0.065;
    ctx.fillStyle = '#C9BFA9';
    ctx.fillRect(inset, inset, dim - inset * 2, dim - inset * 2);

    // Subtle geometric diamond weave pattern
    ctx.strokeStyle = 'rgba(43, 52, 68, 0.32)';
    ctx.lineWidth = Math.max(2, dim * 0.008);
    const step = dim / 6;
    for (let y = inset; y < dim - inset; y += step) {
      for (let x = inset; x < dim - inset; x += step) {
        ctx.beginPath();
        ctx.moveTo(x + step * 0.5, y + 6);
        ctx.lineTo(x + step - 6, y + step * 0.5);
        ctx.lineTo(x + step * 0.5, y + step - 6);
        ctx.lineTo(x + 6, y + step * 0.5);
        ctx.closePath();
        ctx.stroke();
      }
    }

    // Gold border trim
    ctx.strokeStyle = 'rgba(214, 169, 77, 0.55)';
    ctx.lineWidth = Math.max(2, dim * 0.009);
    ctx.strokeRect(inset * 1.45, inset * 1.45, dim - inset * 2.9, dim - inset * 2.9);

    // Fine fabric noise in both diffuse & bump map
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, dim, dim);
    const dots = Math.min(3600, dim * 7);
    for (let i = 0; i < dots; i++) {
      const rx = rand() * dim;
      const ry = rand() * dim;
      const v = Math.floor(100 + rand() * 60);
      bctx.fillStyle = `rgb(${v},${v},${v})`;
      bctx.fillRect(rx, ry, 2, 2);
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.035)';
      ctx.fillRect(rx, ry, 2, 2);
    }
  }

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = anisotropy;

  return { map, bumpMap };
}

function createNoiseBumpTexture(dim: number): THREE.CanvasTexture {
  const rand = seededRand(8831);
  const canvas = document.createElement('canvas');
  canvas.width = dim;
  canvas.height = dim;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, dim, dim);
    const count = Math.min(4000, dim * 10);
    for (let i = 0; i < count; i++) {
      const v = Math.floor(96 + rand() * 64);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(rand() * dim, rand() * dim, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  return tex;
}

function createSoftBlobShadowTexture(dim: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = dim;
  canvas.height = dim;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const r = dim * 0.5;
    const grad = ctx.createRadialGradient(r, r, r * 0.08, r, r, r * 0.96);
    grad.addColorStop(0, 'rgba(6, 9, 16, 0.85)');
    grad.addColorStop(0.55, 'rgba(6, 9, 16, 0.42)');
    grad.addColorStop(1, 'rgba(6, 9, 16, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, dim, dim);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNightSkylineTexture(dim: number, anisotropy: number): THREE.CanvasTexture {
  const rand = seededRand(6029);
  const w = dim;
  const h = Math.max(256, Math.round(dim * 0.56));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Deep midnight sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#040916');
    sky.addColorStop(0.46, '#0B1933');
    sky.addColorStop(0.82, '#1A2D4F');
    sky.addColorStop(1, '#26334D');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Subtle city horizon glow
    const horizonGlow = ctx.createRadialGradient(w * 0.52, h * 0.88, 10, w * 0.52, h * 0.88, w * 0.55);
    horizonGlow.addColorStop(0, 'rgba(245, 179, 86, 0.22)');
    horizonGlow.addColorStop(0.45, 'rgba(56, 182, 255, 0.14)');
    horizonGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = horizonGlow;
    ctx.fillRect(0, 0, w, h);

    // Crisp stars
    for (let i = 0; i < 85; i++) {
      const sx = rand() * w;
      const sy = rand() * (h * 0.54);
      const sr = 0.7 + rand() * 1.4;
      ctx.fillStyle = `rgba(226, 240, 255, ${0.3 + rand() * 0.65})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft crescent moon
    const mx = w * 0.78;
    const my = h * 0.22;
    const mr = h * 0.068;
    const moonHalo = ctx.createRadialGradient(mx, my, mr * 0.4, mx, my, mr * 3.4);
    moonHalo.addColorStop(0, 'rgba(218, 236, 255, 0.35)');
    moonHalo.addColorStop(1, 'rgba(218, 236, 255, 0)');
    ctx.fillStyle = moonHalo;
    ctx.beginPath();
    ctx.arc(mx, my, mr * 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#E8F2FF';
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, Math.PI * 2);
    ctx.fill();

    // Distant city silhouette layer
    ctx.fillStyle = '#0D172B';
    let bx = 0;
    while (bx < w) {
      const bw = w * (0.03 + rand() * 0.055);
      const bh = h * (0.18 + rand() * 0.34);
      ctx.fillRect(bx, h - bh, bw, bh);
      bx += bw * 0.85;
    }

    // Foreground skyline towers with glowing windows
    bx = 0;
    while (bx < w) {
      const bw = w * (0.042 + rand() * 0.068);
      const bh = h * (0.24 + rand() * 0.46);
      const topY = h - bh;
      ctx.fillStyle = '#070E1C';
      ctx.fillRect(bx, topY, bw, bh);

      // Subtle rooftop antenna / crown light
      if (rand() > 0.58) {
        ctx.fillStyle = '#14223B';
        ctx.fillRect(bx + bw * 0.2, topY - h * 0.028, bw * 0.6, h * 0.028);
        ctx.fillStyle = rand() > 0.5 ? '#FF6B6B' : '#38B6FF';
        ctx.fillRect(bx + bw * 0.48, topY - h * 0.045, 3, 3);
      }

      // Lit apartment / office window grid
      const cols = Math.max(2, Math.floor(bw / (w * 0.012)));
      const rows = Math.max(4, Math.floor(bh / (h * 0.034)));
      const padX = bw * 0.14;
      const cellW = (bw - padX * 2) / cols;
      const cellH = (bh - h * 0.06) / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (rand() > 0.46) continue;
          const warm = rand() > 0.34;
          ctx.fillStyle = warm
            ? `rgba(255, ${192 + Math.floor(rand() * 44)}, ${112 + Math.floor(rand() * 45)}, ${0.52 + rand() * 0.44})`
            : `rgba(128, 206, 255, ${0.42 + rand() * 0.42})`;
          ctx.fillRect(
            bx + padX + c * cellW + 1,
            topY + h * 0.03 + r * cellH + 1,
            Math.max(2, cellW * 0.58),
            Math.max(2, cellH * 0.48)
          );
        }
      }

      bx += bw + w * (0.004 + rand() * 0.015);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

// ============================================================================
// WALL TV DYNAMIC CANVAS (GAME RULES + LIVE PLAYER LIST)
// ============================================================================

function drawLudoTvCanvas(
  canvas: HTMLCanvasElement,
  players: LobbyAvatarDescriptor[],
  roomCode: string,
  maxPlayers: number
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const sx = w / 1024;
  const sy = h / 576;

  ctx.save();
  ctx.scale(sx, sy);

  // Sleek dark lounge TV background
  const bg = ctx.createLinearGradient(0, 0, 1024, 576);
  bg.addColorStop(0, '#0B1325');
  bg.addColorStop(0.55, '#111E38');
  bg.addColorStop(1, '#091120');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 576);

  // Subtle top accent bar
  const bar = ctx.createLinearGradient(0, 0, 1024, 0);
  bar.addColorStop(0, '#F5C542');
  bar.addColorStop(0.5, '#38B6FF');
  bar.addColorStop(1, '#10B981');
  ctx.fillStyle = bar;
  ctx.fillRect(0, 0, 1024, 8);

  // Header
  ctx.fillStyle = '#F5C542';
  ctx.font = '800 38px "Outfit", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('LUDO ROYALE', 42, 60);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('MODERN GAME LOUNGE · LIVE LOBBY', 42, 94);

  // Room Code badge on top-right
  ctx.beginPath();
  ctx.roundRect(752, 34, 230, 56, 14);
  ctx.fillStyle = 'rgba(8, 127, 255, 0.22)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(56, 182, 255, 0.7)';
  ctx.stroke();

  ctx.fillStyle = '#94A3B8';
  ctx.font = '700 13px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('ROOM CODE', 772, 52);
  ctx.fillStyle = '#38B6FF';
  ctx.font = '800 24px "JetBrains Mono", monospace';
  ctx.fillText(roomCode || '------', 772, 74);

  // Left Panel: GAME RULES
  ctx.beginPath();
  ctx.roundRect(40, 126, 468, 408, 20);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(245, 197, 66, 0.28)';
  ctx.stroke();

  ctx.fillStyle = '#FFE07D';
  ctx.font = '800 22px "Outfit", system-ui, sans-serif';
  ctx.fillText('GAME RULES', 64, 166);

  const rules = [
    { num: '1', title: 'Roll 6 to Launch', desc: 'Move a token out of home yard & earn a bonus roll.' },
    { num: '2', title: 'Safe Star Tiles', desc: 'Star squares protect tokens from rival captures.' },
    { num: '3', title: 'Capture Rivals', desc: 'Land on an opponent to send them back + bonus turn.' },
    { num: '4', title: 'Race to the Crown', desc: 'First player to bring all 4 tokens home wins the pot.' },
  ];

  rules.forEach((r, idx) => {
    const ry = 208 + idx * 80;
    ctx.beginPath();
    ctx.arc(82, ry + 18, 18, 0, Math.PI * 2);
    ctx.fillStyle = idx % 2 === 0 ? '#F5C542' : '#38B6FF';
    ctx.fill();

    ctx.fillStyle = '#070A10';
    ctx.font = '800 18px "Outfit", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(r.num, 82, ry + 19);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 19px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(r.title, 114, ry + 10);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 15px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(r.desc, 114, ry + 34, 374);
  });

  // Right Panel: LIVE PLAYER LIST
  ctx.beginPath();
  ctx.roundRect(532, 126, 452, 408, 20);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(56, 182, 255, 0.3)';
  ctx.stroke();

  ctx.fillStyle = '#38B6FF';
  ctx.font = '800 22px "Outfit", system-ui, sans-serif';
  ctx.fillText(`PLAYERS IN LOUNGE (${players.length}/${maxPlayers})`, 556, 166);

  const seatColors = ['#EF4444', '#3B82F6', '#10B981', '#F59E0B'];
  const visibleSlots = Math.max(4, Math.min(maxPlayers, 6));
  const rowH = visibleSlots > 4 ? 54 : 74;

  for (let i = 0; i < visibleSlots; i++) {
    const p = players[i];
    const py = 200 + i * (rowH + 10);

    ctx.beginPath();
    ctx.roundRect(554, py, 408, rowH, 14);
    ctx.fillStyle = p ? 'rgba(30, 41, 59, 0.85)' : 'rgba(15, 23, 42, 0.45)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = p?.isReady ? 'rgba(52, 211, 153, 0.65)' : 'rgba(148, 163, 184, 0.2)';
    ctx.stroke();

    // Seat color dot
    ctx.beginPath();
    ctx.arc(582, py + rowH * 0.5, 11, 0, Math.PI * 2);
    ctx.fillStyle = p ? seatColors[i % seatColors.length] : 'rgba(100, 116, 139, 0.45)';
    ctx.fill();

    if (p) {
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(p.username.slice(0, 16), 608, py + rowH * 0.5, 215);

      const statusText = p.isHost ? 'HOST' : p.isReady ? 'READY ✓' : 'WAITING';
      ctx.beginPath();
      ctx.roundRect(838, py + rowH * 0.5 - 16, 108, 32, 10);
      ctx.fillStyle = p.isHost
        ? 'rgba(245, 197, 66, 0.24)'
        : p.isReady
          ? 'rgba(16, 185, 129, 0.24)'
          : 'rgba(100, 116, 139, 0.25)';
      ctx.fill();

      ctx.fillStyle = p.isHost ? '#FFE07D' : p.isReady ? '#6EE7B7' : '#CBD5E1';
      ctx.font = '800 13px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(statusText, 892, py + rowH * 0.5 + 1);
      ctx.textAlign = 'left';
    } else {
      ctx.fillStyle = '#64748B';
      ctx.font = '600 17px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText('Open Seat · Waiting for player...', 608, py + rowH * 0.5);
    }
  }

  ctx.restore();
}

// ============================================================================
// MAIN BUILDER — LAZY-LOADED LUDO ROYALE MODERN GAME LOUNGE
// ============================================================================

export async function buildLudoRoyaleLobby(
  params: BuildLudoLobbyParams
): Promise<LobbyInteriorHandle> {
  const {
    scene,
    renderer,
    camera,
    quality,
    maxTextureSize,
    isSoftware,
    initialPlayers,
    roomCode,
    maxPlayers,
  } = params;

  const group = new THREE.Group();
  group.name = 'LudoRoyaleLoungeInterior';

  const isHighPlus = quality === 'high' || quality === 'ultra';
  const enableShadows = quality !== 'low' && !isSoftware;
  const maxAniso = Math.min(
    quality === 'ultra' ? 16 : quality === 'high' ? 8 : 4,
    renderer.capabilities.getMaxAnisotropy()
  );
  const texDim = clampDim(isHighPlus ? 1024 : 512, maxTextureSize);
  const segBevel = quality === 'low' ? 1 : quality === 'medium' ? 2 : quality === 'ultra' ? 4 : 3;
  const segRadial = quality === 'low' ? 12 : quality === 'medium' ? 16 : quality === 'ultra' ? 28 : 22;

  const disposableTextures: THREE.Texture[] = [];
  const disposableMaterials: THREE.Material[] = [];
  const disposableGeometries: THREE.BufferGeometry[] = [];
  let aborted = false;

  // 1) SCENE ATMOSPHERE, LIGHTING RIG & LIGHT FOG
  scene.background = new THREE.Color('#0C1220');
  scene.fog = new THREE.FogExp2('#131B2A', 0.022);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  // Warm key light with soft shadow
  const warmKeyLight = new THREE.DirectionalLight('#FFD9A8', 1.6);
  warmKeyLight.position.set(-4.5, 6.2, 4.2);
  warmKeyLight.target.position.set(0, 0.5, -1.0);
  if (enableShadows) {
    warmKeyLight.castShadow = true;
    const shadowSize = quality === 'ultra' ? 2048 : quality === 'high' ? 1024 : 512;
    warmKeyLight.shadow.mapSize.set(shadowSize, shadowSize);
    warmKeyLight.shadow.camera.near = 1.0;
    warmKeyLight.shadow.camera.far = 20.0;
    warmKeyLight.shadow.camera.left = -7.5;
    warmKeyLight.shadow.camera.right = 7.5;
    warmKeyLight.shadow.camera.top = 7.5;
    warmKeyLight.shadow.camera.bottom = -7.5;
    warmKeyLight.shadow.bias = -0.0005;
    warmKeyLight.shadow.normalBias = 0.02;
    warmKeyLight.shadow.radius = 3.5;
  }
  group.add(warmKeyLight, warmKeyLight.target);

  // Cool skylight / window fill
  const coolHemi = new THREE.HemisphereLight('#8CB8F0', '#382B22', 0.72);
  group.add(coolHemi);

  const coolWindowFill = new THREE.DirectionalLight('#7EB5F5', 0.62);
  coolWindowFill.position.set(8.0, 3.6, 0.5);
  group.add(coolWindowFill);

  // Subtle warm rim light to separate silhouettes & beveled edges
  const rimLight = new THREE.DirectionalLight('#FFE2B3', 0.68);
  rimLight.position.set(1.5, 4.2, -7.2);
  group.add(rimLight);

  // Subtle localized warm lounge lamp glow point light (no shadow map for >30fps mid-range Android)
  const pendantFill = new THREE.PointLight('#FFBE73', 2.4, 9.5, 1.8);
  pendantFill.position.set(0, 2.95, -0.35);
  group.add(pendantFill);

  // 2) PROCEDURAL PBR MATERIALS (plus automatic optional /assets/games/ui/* upgrade if present)
  const floorWood = createWoodTextures('light', texDim, maxAniso, 4.5, 4.0, true);
  const darkWood = createWoodTextures('dark', clampDim(512, maxTextureSize), maxAniso, 2, 2, false);
  const marbleTex = createMarbleTextures(clampDim(512, maxTextureSize), maxAniso);
  const rugTex = createRugTextures(clampDim(512, maxTextureSize), maxAniso);
  const plasterBump = createNoiseBumpTexture(clampDim(256, maxTextureSize));
  const blobShadowTex = createSoftBlobShadowTexture(clampDim(128, maxTextureSize));
  const skylineTex = createNightSkylineTexture(clampDim(1024, maxTextureSize), maxAniso);

  disposableTextures.push(
    floorWood.map,
    floorWood.bumpMap,
    darkWood.map,
    darkWood.bumpMap,
    marbleTex.map,
    marbleTex.bumpMap,
    rugTex.map,
    rugTex.bumpMap,
    plasterBump,
    blobShadowTex,
    skylineTex
  );

  const floorWoodMat = new THREE.MeshStandardMaterial({
    map: floorWood.map,
    bumpMap: floorWood.bumpMap,
    bumpScale: 0.018,
    roughness: 0.56,
    metalness: 0.04,
  });

  const darkWoodMat = new THREE.MeshStandardMaterial({
    map: darkWood.map,
    bumpMap: darkWood.bumpMap,
    bumpScale: 0.015,
    roughness: 0.52,
    metalness: 0.05,
  });

  const lightWoodMat = new THREE.MeshStandardMaterial({
    map: floorWood.map,
    bumpMap: floorWood.bumpMap,
    bumpScale: 0.012,
    roughness: 0.58,
    metalness: 0.03,
  });

  const marbleMat = new THREE.MeshStandardMaterial({
    map: marbleTex.map,
    bumpMap: marbleTex.bumpMap,
    bumpScale: 0.008,
    roughness: 0.22,
    metalness: 0.06,
  });

  const rugMat = new THREE.MeshStandardMaterial({
    map: rugTex.map,
    bumpMap: rugTex.bumpMap,
    bumpScale: 0.024,
    roughness: 0.92,
    metalness: 0.0,
  });

  const wallPlasterMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    bumpMap: plasterBump,
    bumpScale: 0.009,
    roughness: 0.88,
    metalness: 0.02,
  });

  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: '#1A202C',
    roughness: 0.34,
    metalness: 0.78,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: '#D4A853',
    roughness: 0.24,
    metalness: 0.92,
  });

  const sofaFabricMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    bumpMap: plasterBump,
    bumpScale: 0.016,
    roughness: 0.86,
    metalness: 0.02,
  });

  const propsSatinMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.38,
    metalness: 0.14,
  });

  const foliageMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.56,
    metalness: 0.04,
  });

  const terracottaMat = new THREE.MeshStandardMaterial({
    color: '#B56B4E',
    bumpMap: plasterBump,
    bumpScale: 0.014,
    roughness: 0.78,
    metalness: 0.02,
  });

  // Lamp shades & emissive cores (calibrated so High/Ultra UnrealBloomPass threshold 1.08 blooms ONLY lamps + TV)
  const lampShadeMat = new THREE.MeshStandardMaterial({
    color: '#FFF2DC',
    emissive: '#FFBE76',
    emissiveIntensity: isHighPlus ? 0.85 : 0.65,
    roughness: 0.62,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  const lampBulbEmissiveMat = new THREE.MeshStandardMaterial({
    color: '#FFF9EB',
    emissive: '#FFBC66',
    emissiveIntensity: isHighPlus ? 3.2 : 1.7,
    roughness: 0.15,
    metalness: 0.0,
    toneMapped: !isHighPlus,
  });

  disposableMaterials.push(
    floorWoodMat,
    darkWoodMat,
    lightWoodMat,
    marbleMat,
    rugMat,
    wallPlasterMat,
    darkMetalMat,
    brassMat,
    sofaFabricMat,
    propsSatinMat,
    foliageMat,
    terracottaMat,
    lampShadeMat,
    lampBulbEmissiveMat
  );

  // Optional upgrade if /assets/games/ui/{wood_dark,wood_light,marble} image files exist
  const texLoader = new THREE.TextureLoader();
  const tryLoadOptionalTexture = (
    name: 'wood_dark' | 'wood_light' | 'marble',
    targetMaterials: THREE.MeshStandardMaterial[],
    repeatX: number,
    repeatY: number
  ) => {
    const url = findOptionalUiTextureUrl(name);
    if (!url) return;
    texLoader.load(url, (loaded) => {
      if (aborted) {
        loaded.dispose();
        return;
      }
      loaded.colorSpace = THREE.SRGBColorSpace;
      loaded.wrapS = THREE.RepeatWrapping;
      loaded.wrapT = THREE.RepeatWrapping;
      loaded.repeat.set(repeatX, repeatY);
      loaded.anisotropy = maxAniso;
      disposableTextures.push(loaded);
      for (const mat of targetMaterials) {
        mat.map = loaded;
        mat.needsUpdate = true;
      }
    });
  };
  tryLoadOptionalTexture('wood_dark', [darkWoodMat], 2, 2);
  tryLoadOptionalTexture('wood_light', [floorWoodMat, lightWoodMat], 4.5, 4.0);
  tryLoadOptionalTexture('marble', [marbleMat], 1.5, 1.5);

  // ==========================================================================
  // 3) BUILD MERGED ARCHITECTURAL SHELL, FURNITURE, LAMPS, PLANTS & PROPS
  // ==========================================================================

  // A) Wooden Floor (14m x 12m)
  const floorGeo = new THREE.PlaneGeometry(14, 12);
  disposableGeometries.push(floorGeo);
  const floorMesh = new THREE.Mesh(floorGeo, floorWoodMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.y = 0;
  floorMesh.receiveShadow = enableShadows;
  group.add(floorMesh);

  // B) Plush Woven Rug (beveled RoundedBoxGeometry flush on floor, offset y = 0.016)
  const rugGeo = new RoundedBoxGeometry(6.6, 0.032, 4.6, 2, 0.015);
  disposableGeometries.push(rugGeo);
  const rugMesh = new THREE.Mesh(rugGeo, rugMat);
  rugMesh.position.set(0, 0.016, 0.15);
  rugMesh.receiveShadow = enableShadows;
  group.add(rugMesh);

  // Buckets for static mesh merging (minimizes draw calls to stay > 30 fps on mid-range Android)
  const wallShellParts: THREE.BufferGeometry[] = [];
  const darkMetalParts: THREE.BufferGeometry[] = [];
  const darkWoodParts: THREE.BufferGeometry[] = [];
  const lightWoodParts: THREE.BufferGeometry[] = [];
  const marbleParts: THREE.BufferGeometry[] = [];
  const brassParts: THREE.BufferGeometry[] = [];
  const sofaParts: THREE.BufferGeometry[] = [];
  const lampShadeParts: THREE.BufferGeometry[] = [];
  const lampBulbParts: THREE.BufferGeometry[] = [];
  const propParts: THREE.BufferGeometry[] = [];
  const potParts: THREE.BufferGeometry[] = [];
  const foliageParts: THREE.BufferGeometry[] = [];

  // C) Room Walls & Ceiling (North Feature Wall z=-5.8, West Wall x=-6.8, South Wall z=5.8, East Window Wall x=6.8)
  wallShellParts.push(
    // North feature wall backing (deep charcoal slate)
    prepColoredGeo(new THREE.BoxGeometry(13.8, 4.6, 0.2), '#1C2434', [0, 2.3, -5.9]),
    // West architectural wall (warm graphite taupe)
    prepColoredGeo(new THREE.BoxGeometry(0.2, 4.6, 11.8), '#262D3B', [-6.9, 2.3, 0]),
    // South wall (behind camera)
    prepColoredGeo(new THREE.BoxGeometry(13.8, 4.6, 0.2), '#212836', [0, 2.3, 5.9]),
    // Ceiling slab with recessed soffit feel
    prepColoredGeo(new THREE.BoxGeometry(13.8, 0.18, 11.8), '#171E2C', [0, 4.65, 0]),
    // East wall columns framing the panoramic night-skyline window (window opens from z=-3.9 to z=3.9, y=0.55 to y=4.05)
    prepColoredGeo(new THREE.BoxGeometry(0.26, 4.6, 2.1), '#232B3A', [6.88, 2.3, -4.9]),
    prepColoredGeo(new THREE.BoxGeometry(0.26, 4.6, 2.1), '#232B3A', [6.88, 2.3, 4.9]),
    prepColoredGeo(new THREE.BoxGeometry(0.26, 0.62, 7.9), '#232B3A', [6.88, 0.31, 0]),
    prepColoredGeo(new THREE.BoxGeometry(0.26, 0.62, 7.9), '#232B3A', [6.88, 4.3, 0])
  );

  // Baseboards & Panoramic Window Mullions (dark bronze-black beveled trim)
  darkMetalParts.push(
    // Floor baseboards
    prepTexturedGeo(new RoundedBoxGeometry(13.6, 0.12, 0.06, 1, 0.015), [0, 0.06, -5.77]),
    prepTexturedGeo(new RoundedBoxGeometry(0.06, 0.12, 11.6, 1, 0.015), [-6.77, 0.06, 0]),
    prepTexturedGeo(new RoundedBoxGeometry(13.6, 0.12, 0.06, 1, 0.015), [0, 0.06, 5.77]),
    // Panoramic East Window Frame & Vertical Mullions
    prepTexturedGeo(new RoundedBoxGeometry(0.16, 0.1, 7.9, 1, 0.02), [6.78, 0.62, 0]),
    prepTexturedGeo(new RoundedBoxGeometry(0.16, 0.1, 7.9, 1, 0.02), [6.78, 4.02, 0]),
    prepTexturedGeo(new RoundedBoxGeometry(0.14, 3.46, 0.1, 1, 0.02), [6.78, 2.32, -3.9]),
    prepTexturedGeo(new RoundedBoxGeometry(0.14, 3.46, 0.1, 1, 0.02), [6.78, 2.32, -1.3]),
    prepTexturedGeo(new RoundedBoxGeometry(0.14, 3.46, 0.1, 1, 0.02), [6.78, 2.32, 1.3]),
    prepTexturedGeo(new RoundedBoxGeometry(0.14, 3.46, 0.1, 1, 0.02), [6.78, 2.32, 3.9]),
    // Wall TV sleek beveled chassis
    prepTexturedGeo(new RoundedBoxGeometry(3.88, 2.22, 0.09, segBevel, 0.03), [0, 2.34, -5.66]),
    // Wall TV mounting bracket
    prepTexturedGeo(new RoundedBoxGeometry(1.4, 0.7, 0.12, 1, 0.02), [0, 2.34, -5.74]),
    // Ceiling pendant rail bar
    prepTexturedGeo(new RoundedBoxGeometry(2.2, 0.06, 0.18, 1, 0.02), [0, 4.53, -0.35])
  );

  // D) Feature Wall Vertical Wood Slats (flanking the TV wall smoothly)
  for (let i = 0; i < 16; i++) {
    const xLeft = -6.2 + i * 0.24;
    if (xLeft < -2.18) {
      darkWoodParts.push(
        prepTexturedGeo(new RoundedBoxGeometry(0.11, 4.42, 0.08, 1, 0.018), [xLeft, 2.28, -5.74])
      );
    }
    const xRight = 2.36 + i * 0.24;
    if (xRight < 6.35) {
      darkWoodParts.push(
        prepTexturedGeo(new RoundedBoxGeometry(0.11, 4.42, 0.08, 1, 0.018), [xRight, 2.28, -5.74])
      );
    }
  }
  // Subtle accent slat header above TV
  for (let i = 0; i < 16; i++) {
    const x = -1.9 + i * 0.252;
    darkWoodParts.push(
      prepTexturedGeo(new RoundedBoxGeometry(0.11, 0.88, 0.08, 1, 0.018), [x, 4.02, -5.74])
    );
  }

  // Floating Walnut Media Console under TV + Marble Top Slab
  darkWoodParts.push(
    prepTexturedGeo(new RoundedBoxGeometry(4.4, 0.44, 0.62, segBevel, 0.035), [0, 0.46, -5.42])
  );
  marbleParts.push(
    prepTexturedGeo(new RoundedBoxGeometry(4.46, 0.055, 0.66, segBevel, 0.02), [0, 0.705, -5.42])
  );

  // E) Bookshelves with Props (flanking the feature wall at x = -4.95 & x = 4.95, z = -5.32)
  const buildBookshelf = (bx: number) => {
    // Beveled walnut uprights & 4 shelves
    darkWoodParts.push(
      prepTexturedGeo(new RoundedBoxGeometry(0.08, 2.95, 0.46, segBevel, 0.018), [bx - 0.68, 1.48, -5.32]),
      prepTexturedGeo(new RoundedBoxGeometry(0.08, 2.95, 0.46, segBevel, 0.018), [bx + 0.68, 1.48, -5.32])
    );
    const shelfYs = [0.22, 0.92, 1.62, 2.32, 2.94];
    for (const sy of shelfYs) {
      darkWoodParts.push(
        prepTexturedGeo(new RoundedBoxGeometry(1.36, 0.06, 0.44, segBevel, 0.016), [bx, sy, -5.32])
      );
    }

    // Turned Ceramic Vase (LatheGeometry) on shelf 2
    const vaseProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.075, 0.0),
      new THREE.Vector2(0.115, 0.12),
      new THREE.Vector2(0.095, 0.24),
      new THREE.Vector2(0.052, 0.32),
      new THREE.Vector2(0.065, 0.36),
    ];
    propParts.push(
      prepColoredGeo(
        new THREE.LatheGeometry(vaseProfile, segRadial),
        bx < 0 ? '#E2D8C8' : '#3B82F6',
        [bx - 0.34, 1.65, -5.3]
      )
    );

    // Sculpted Brass Trophy Cup (LatheGeometry) on shelf 3
    const trophyProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.075, 0.0),
      new THREE.Vector2(0.028, 0.09),
      new THREE.Vector2(0.032, 0.16),
      new THREE.Vector2(0.11, 0.24),
      new THREE.Vector2(0.12, 0.34),
    ];
    brassParts.push(
      prepTexturedGeo(
        new THREE.LatheGeometry(trophyProfile, segRadial),
        [bx + 0.3, 2.35, -5.3]
      )
    );

    // Stacked Beveled Art Books (RoundedBoxGeometry)
    const bookColors = ['#D97706', '#2563EB', '#E11D48', '#10B981', '#F5C542'];
    for (let k = 0; k < 4; k++) {
      propParts.push(
        prepColoredGeo(
          new RoundedBoxGeometry(0.065, 0.28 + (k % 2) * 0.05, 0.24, 1, 0.01),
          bookColors[(k + (bx > 0 ? 2 : 0)) % bookColors.length],
          [bx + 0.06 + k * 0.075, 1.09 + (k % 2) * 0.025, -5.32]
        )
      );
    }
    // Horizontal coffee-table books on bottom shelf
    propParts.push(
      prepColoredGeo(
        new RoundedBoxGeometry(0.38, 0.065, 0.28, 1, 0.012),
        '#E2E8F0',
        [bx - 0.25, 0.285, -5.3]
      ),
      prepColoredGeo(
        new RoundedBoxGeometry(0.32, 0.058, 0.24, 1, 0.012),
        '#1E3A8A',
        [bx - 0.24, 0.345, -5.3]
      )
    );
    // Decorative ceramic bowl on top shelf
    const bowlProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.09, 0.0),
      new THREE.Vector2(0.16, 0.08),
      new THREE.Vector2(0.18, 0.14),
    ];
    propParts.push(
      prepColoredGeo(
        new THREE.LatheGeometry(bowlProfile, segRadial),
        '#C98A55',
        [bx - 0.25, 2.35, -5.3]
      )
    );
  };
  buildBookshelf(-4.85);
  buildBookshelf(4.85);

  // F) TWO MODERN BEVELED SOFAS (RoundedBoxGeometry cushions + LatheGeometry tapered walnut legs)
  const legProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.024, 0.0),
    new THREE.Vector2(0.038, 0.16),
    new THREE.Vector2(0.042, 0.18),
  ];

  const addSofa = (cx: number, cz: number, rotY: number) => {
    const sofaColor = '#323B4B';
    const cushionColor = '#3E485B';
    const pillowA = '#D98A4E';
    const pillowB = '#E3C07B';

    const localToWorld = (lx: number, ly: number, lz: number): [number, number, number] => {
      const cos = Math.cos(rotY);
      const sin = Math.sin(rotY);
      return [cx + lx * cos + lz * sin, ly, cz - lx * sin + lz * cos];
    };

    // Plinth base
    sofaParts.push(
      prepColoredGeo(
        new RoundedBoxGeometry(2.75, 0.24, 1.0, segBevel, 0.06),
        sofaColor,
        localToWorld(0, 0.3, 0),
        [0, rotY, 0]
      ),
      // Backrest
      prepColoredGeo(
        new RoundedBoxGeometry(2.75, 0.72, 0.28, segBevel, 0.09),
        sofaColor,
        localToWorld(0, 0.68, -0.36),
        [0, rotY, 0]
      ),
      // Left & Right sculpted armrests
      prepColoredGeo(
        new RoundedBoxGeometry(0.28, 0.56, 1.0, segBevel, 0.09),
        sofaColor,
        localToWorld(-1.26, 0.54, 0),
        [0, rotY, 0]
      ),
      prepColoredGeo(
        new RoundedBoxGeometry(0.28, 0.56, 1.0, segBevel, 0.09),
        sofaColor,
        localToWorld(1.26, 0.54, 0),
        [0, rotY, 0]
      ),
      // 3 Plush Seat Cushions
      prepColoredGeo(
        new RoundedBoxGeometry(0.76, 0.19, 0.78, segBevel, 0.065),
        cushionColor,
        localToWorld(-0.77, 0.49, 0.07),
        [0, rotY, 0]
      ),
      prepColoredGeo(
        new RoundedBoxGeometry(0.76, 0.19, 0.78, segBevel, 0.065),
        cushionColor,
        localToWorld(0, 0.49, 0.07),
        [0, rotY, 0]
      ),
      prepColoredGeo(
        new RoundedBoxGeometry(0.76, 0.19, 0.78, segBevel, 0.065),
        cushionColor,
        localToWorld(0.77, 0.49, 0.07),
        [0, rotY, 0]
      ),
      // 2 Warm Accent Throw Pillows
      prepColoredGeo(
        new RoundedBoxGeometry(0.42, 0.38, 0.15, segBevel, 0.06),
        pillowA,
        localToWorld(-0.88, 0.74, -0.14),
        [-0.22, rotY + 0.26, 0.08]
      ),
      prepColoredGeo(
        new RoundedBoxGeometry(0.38, 0.35, 0.14, segBevel, 0.06),
        pillowB,
        localToWorld(0.88, 0.73, -0.14),
        [-0.22, rotY - 0.28, -0.06]
      )
    );

    // 4 Tapered Walnut Legs (LatheGeometry)
    const legOffsets: [number, number][] = [
      [-1.18, -0.36],
      [1.18, -0.36],
      [-1.18, 0.36],
      [1.18, 0.36],
    ];
    for (const [lx, lz] of legOffsets) {
      darkWoodParts.push(
        prepTexturedGeo(
          new THREE.LatheGeometry(legProfile, Math.max(8, segRadial - 4)),
          localToWorld(lx, 0, lz)
        )
      );
    }
  };

  // Sofa 1: West lounge sofa facing the coffee table & East skyline window
  addSofa(-4.15, -0.25, Math.PI / 2);
  // Sofa 2: South lounge sofa facing the North TV feature wall
  addSofa(0.0, 3.15, Math.PI);

  // G) LOW COFFEE TABLE (Marble beveled top + Walnut under-shelf + Curved TubeGeometry brass legs + Mini Ludo board)
  const tx = 0;
  const tz = -0.35;
  marbleParts.push(
    prepTexturedGeo(
      new RoundedBoxGeometry(2.1, 0.075, 1.24, segBevel + 1, 0.032),
      [tx, 0.46, tz]
    )
  );
  darkWoodParts.push(
    prepTexturedGeo(
      new RoundedBoxGeometry(1.72, 0.045, 0.88, segBevel, 0.018),
      [tx, 0.2, tz]
    )
  );
  // Curved Brushed-Brass Sled Legs (TubeGeometry)
  for (const side of [-1, 1] as const) {
    const lx = tx + side * 0.82;
    const legCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(lx, 0.43, tz - 0.44),
      new THREE.Vector3(lx, 0.06, tz - 0.42),
      new THREE.Vector3(lx, 0.025, tz),
      new THREE.Vector3(lx, 0.06, tz + 0.42),
      new THREE.Vector3(lx, 0.43, tz + 0.44),
    ]);
    brassParts.push(
      prepTexturedGeo(new THREE.TubeGeometry(legCurve, 20, 0.022, 8, false))
    );
  }

  // Mini Ludo Board Centerpiece on the Coffee Table
  lightWoodParts.push(
    prepTexturedGeo(new RoundedBoxGeometry(0.66, 0.03, 0.66, 1, 0.01), [tx - 0.16, 0.512, tz])
  );
  // 4 Colored Ludo Home Yards + 2 Miniature Dice on Coffee Table
  propParts.push(
    prepColoredGeo(new RoundedBoxGeometry(0.22, 0.012, 0.22, 1, 0.004), '#EF4444', [tx - 0.34, 0.532, tz - 0.18]),
    prepColoredGeo(new RoundedBoxGeometry(0.22, 0.012, 0.22, 1, 0.004), '#10B981', [tx + 0.02, 0.532, tz - 0.18]),
    prepColoredGeo(new RoundedBoxGeometry(0.22, 0.012, 0.22, 1, 0.004), '#3B82F6', [tx - 0.34, 0.532, tz + 0.18]),
    prepColoredGeo(new RoundedBoxGeometry(0.22, 0.012, 0.22, 1, 0.004), '#F5C542', [tx + 0.02, 0.532, tz + 0.18]),
    // Cute ceramic mug & marble coasters beside the board
    prepColoredGeo(new RoundedBoxGeometry(0.055, 0.055, 0.055, 1, 0.012), '#F8FAFC', [tx + 0.48, 0.525, tz - 0.12], [0, 0.4, 0]),
    prepColoredGeo(new RoundedBoxGeometry(0.055, 0.055, 0.055, 1, 0.012), '#F8FAFC', [tx + 0.58, 0.525, tz + 0.04], [0, -0.35, 0])
  );

  // H) FLOOR LAMPS (2 Sculpted Arc Lamps: LatheGeometry marble base + TubeGeometry brass arc + LatheGeometry shade + HDR bulb)
  const addArcFloorLamp = (fx: number, fz: number, aimAngleY: number) => {
    const baseProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.22, 0.0),
      new THREE.Vector2(0.21, 0.045),
      new THREE.Vector2(0.14, 0.08),
      new THREE.Vector2(0.05, 0.1),
    ];
    marbleParts.push(
      prepTexturedGeo(new THREE.LatheGeometry(baseProfile, segRadial), [fx, 0, fz])
    );

    const cos = Math.cos(aimAngleY);
    const sin = Math.sin(aimAngleY);
    const pt = (r: number, y: number) => new THREE.Vector3(fx + sin * r, y, fz + cos * r);

    const arcCurve = new THREE.CatmullRomCurve3([
      pt(0, 0.09),
      pt(0.04, 1.35),
      pt(0.22, 2.25),
      pt(0.62, 2.52),
      pt(0.92, 2.34),
    ]);
    brassParts.push(
      prepTexturedGeo(new THREE.TubeGeometry(arcCurve, 22, 0.02, 8, false))
    );

    const headPos = pt(0.92, 2.18);
    // Spun Dome Shade (LatheGeometry)
    const shadeProfile = [
      new THREE.Vector2(0.04, 0.24),
      new THREE.Vector2(0.15, 0.21),
      new THREE.Vector2(0.22, 0.1),
      new THREE.Vector2(0.25, 0.0),
    ];
    lampShadeParts.push(
      prepTexturedGeo(new THREE.LatheGeometry(shadeProfile, segRadial), [
        headPos.x,
        headPos.y,
        headPos.z,
      ])
    );
    // Warm Emissive Bulb Core (triggers selective High bloom!)
    lampBulbParts.push(
      prepTexturedGeo(new THREE.SphereGeometry(0.09, 10, 10), [
        headPos.x,
        headPos.y + 0.06,
        headPos.z,
      ])
    );
  };

  addArcFloorLamp(-5.35, -3.1, 0.72);
  addArcFloorLamp(4.85, 2.9, -2.38);

  // I) THREE PENDANT LAMPS hanging over the coffee table (TubeGeometry cord + LatheGeometry brass/matte shade + warm bulb)
  const pendantXs = [-0.88, 0, 0.88];
  const pendantYs = [3.15, 3.0, 3.15];
  const pendantBellProfile = [
    new THREE.Vector2(0.03, 0.28),
    new THREE.Vector2(0.08, 0.24),
    new THREE.Vector2(0.17, 0.1),
    new THREE.Vector2(0.2, 0.0),
  ];
  for (let i = 0; i < 3; i++) {
    const px = pendantXs[i];
    const py = pendantYs[i];
    const cordCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(px, 4.5, tz),
      new THREE.Vector3(px, (4.5 + py + 0.26) * 0.5, tz),
      new THREE.Vector3(px, py + 0.26, tz),
    ]);
    brassParts.push(
      prepTexturedGeo(new THREE.TubeGeometry(cordCurve, 6, 0.011, 6, false))
    );
    lampShadeParts.push(
      prepTexturedGeo(new THREE.LatheGeometry(pendantBellProfile, segRadial), [px, py, tz])
    );
    lampBulbParts.push(
      prepTexturedGeo(new THREE.SphereGeometry(0.075, 10, 10), [px, py + 0.04, tz])
    );
  }

  // J) THREE LUSH POTTED PLANTS (LatheGeometry ceramic pots + TubeGeometry stems + sculpted botanical leaves)
  const addPottedPlant = (px: number, pz: number, scale = 1.0) => {
    const potProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.19 * scale, 0.0),
      new THREE.Vector2(0.26 * scale, 0.24 * scale),
      new THREE.Vector2(0.27 * scale, 0.44 * scale),
      new THREE.Vector2(0.23 * scale, 0.48 * scale),
      new THREE.Vector2(0.21 * scale, 0.44 * scale),
    ];
    potParts.push(
      prepTexturedGeo(new THREE.LatheGeometry(potProfile, segRadial), [px, 0, pz])
    );

    // Soil mound
    foliageParts.push(
      prepColoredGeo(
        new THREE.CylinderGeometry(0.21 * scale, 0.21 * scale, 0.04, 12),
        '#2C221B',
        [px, 0.42 * scale, pz]
      )
    );

    const leafGreens = ['#2E6F40', '#3A824F', '#255C35', '#46935B'];
    const fronds = quality === 'low' ? 6 : 8;
    for (let f = 0; f < fronds; f++) {
      const ang = (f / fronds) * Math.PI * 2 + (px * 0.3);
      const reach = (0.34 + (f % 3) * 0.12) * scale;
      const tipY = (0.95 + (f % 3) * 0.26) * scale;
      const stemCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(px, 0.42 * scale, pz),
        new THREE.Vector3(px + Math.sin(ang) * reach * 0.42, (0.72 + (f % 2) * 0.15) * scale, pz + Math.cos(ang) * reach * 0.42),
        new THREE.Vector3(px + Math.sin(ang) * reach, tipY, pz + Math.cos(ang) * reach),
      ]);
      foliageParts.push(
        prepColoredGeo(
          new THREE.TubeGeometry(stemCurve, 8, 0.015 * scale, 5, false),
          '#295934'
        )
      );
      // Broad arched leaf blade at stem tip
      foliageParts.push(
        prepColoredGeo(
          new THREE.SphereGeometry(0.14 * scale, 8, 6),
          leafGreens[f % leafGreens.length],
          [px + Math.sin(ang) * (reach + 0.08 * scale), tipY + 0.02 * scale, pz + Math.cos(ang) * (reach + 0.08 * scale)],
          [0.35, ang, 0],
          [0.95, 0.22, 1.65]
        )
      );
    }
  };

  addPottedPlant(5.65, -3.55, 1.15);
  addPottedPlant(-5.65, 2.85, 1.05);
  addPottedPlant(5.65, 3.6, 0.92);

  // Commit merged static meshes (1 draw call per material group!)
  const addMergedMesh = (
    parts: THREE.BufferGeometry[],
    mat: THREE.Material,
    castShadow: boolean,
    receiveShadow: boolean
  ) => {
    if (parts.length === 0) return;
    const geo = mergeSafe(parts);
    disposableGeometries.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = enableShadows && castShadow;
    mesh.receiveShadow = enableShadows && receiveShadow;
    group.add(mesh);
  };

  addMergedMesh(wallShellParts, wallPlasterMat, false, true);
  addMergedMesh(darkMetalParts, darkMetalMat, true, true);
  addMergedMesh(darkWoodParts, darkWoodMat, true, true);
  addMergedMesh(lightWoodParts, lightWoodMat, true, true);
  addMergedMesh(marbleParts, marbleMat, true, true);
  addMergedMesh(brassParts, brassMat, true, false);
  addMergedMesh(sofaParts, sofaFabricMat, true, true);
  addMergedMesh(lampShadeParts, lampShadeMat, false, false);
  addMergedMesh(lampBulbParts, lampBulbEmissiveMat, false, false);
  addMergedMesh(propParts, propsSatinMat, false, true);
  addMergedMesh(potParts, terracottaMat, true, true);
  addMergedMesh(foliageParts, foliageMat, true, false);

  // K) PANORAMIC NIGHT SKYLINE WINDOW (Backdrop Panorama + Architectural Glass Pane)
  const skylineGeo = new THREE.PlaneGeometry(8.4, 3.85);
  disposableGeometries.push(skylineGeo);
  const skylineMat = new THREE.MeshBasicMaterial({
    map: skylineTex,
    fog: false,
  });
  disposableMaterials.push(skylineMat);
  const skylineMesh = new THREE.Mesh(skylineGeo, skylineMat);
  skylineMesh.position.set(7.15, 2.32, 0);
  skylineMesh.rotation.y = -Math.PI / 2;
  group.add(skylineMesh);

  // Subtle tinted architectural glass pane (depthWrite: false, zero expensive transmission pass)
  const glassGeo = new THREE.PlaneGeometry(7.8, 3.38);
  disposableGeometries.push(glassGeo);
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#A5C8FF',
    roughness: 0.08,
    metalness: 0.1,
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
    envMapIntensity: 1.2,
  });
  disposableMaterials.push(glassMat);
  const glassMesh = new THREE.Mesh(glassGeo, glassMat);
  glassMesh.position.set(6.74, 2.32, 0);
  glassMesh.rotation.y = -Math.PI / 2;
  group.add(glassMesh);

  // L) DYNAMIC WALL TV SCREEN (Game Rules + Live Player List)
  const tvCanvas = document.createElement('canvas');
  tvCanvas.width = clampDim(1024, maxTextureSize);
  tvCanvas.height = Math.round((tvCanvas.width * 9) / 16);
  drawLudoTvCanvas(tvCanvas, initialPlayers, roomCode, maxPlayers);

  const tvTexture = new THREE.CanvasTexture(tvCanvas);
  tvTexture.colorSpace = THREE.SRGBColorSpace;
  tvTexture.anisotropy = maxAniso;
  disposableTextures.push(tvTexture);

  const tvScreenGeo = new THREE.PlaneGeometry(3.66, 2.04);
  disposableGeometries.push(tvScreenGeo);
  const tvScreenMat = new THREE.MeshStandardMaterial({
    map: tvTexture,
    emissive: '#FFFFFF',
    emissiveMap: tvTexture,
    emissiveIntensity: isHighPlus ? 1.22 : 0.95,
    roughness: 0.18,
    metalness: 0.05,
  });
  disposableMaterials.push(tvScreenMat);
  const tvScreenMesh = new THREE.Mesh(tvScreenGeo, tvScreenMat);
  tvScreenMesh.position.set(0, 2.34, -5.608);
  group.add(tvScreenMesh);

  // M) CONTACT SHADOWS / BAKED BLOB SHADOWS UNDER FURNITURE (single InstancedMesh = 1 draw call!)
  // Stronger baked shadow opacity on Low when dynamic shadow maps are disabled
  const shadowSpecs: { x: number; z: number; sx: number; sz: number; rotY?: number }[] = [
    // West Sofa
    { x: -4.15, z: -0.25, sx: 1.55, sz: 3.25 },
    // South Sofa
    { x: 0.0, z: 3.15, sx: 3.25, sz: 1.55 },
    // Low Coffee Table
    { x: 0.0, z: -0.35, sx: 2.55, sz: 1.65 },
    // Media Console (floating wall shadow below)
    { x: 0.0, z: -5.36, sx: 4.8, sz: 1.05 },
    // Two Bookshelves
    { x: -4.85, z: -5.26, sx: 1.75, sz: 0.85 },
    { x: 4.85, z: -5.26, sx: 1.75, sz: 0.85 },
    // Two Floor Lamps
    { x: -5.35, z: -3.1, sx: 0.82, sz: 0.82 },
    { x: 4.85, z: 2.9, sx: 0.82, sz: 0.82 },
    // Three Potted Plants
    { x: 5.65, z: -3.55, sx: 0.95, sz: 0.95 },
    { x: -5.65, z: 2.85, sx: 0.9, sz: 0.9 },
    { x: 5.65, z: 3.6, sx: 0.82, sz: 0.82 },
  ];

  const blobGeo = new THREE.PlaneGeometry(1, 1);
  blobGeo.rotateX(-Math.PI / 2);
  disposableGeometries.push(blobGeo);
  const blobMat = new THREE.MeshBasicMaterial({
    map: blobShadowTex,
    transparent: true,
    opacity: quality === 'low' ? 0.62 : 0.36,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  disposableMaterials.push(blobMat);

  const blobInstanced = new THREE.InstancedMesh(blobGeo, blobMat, shadowSpecs.length);
  const dummy = new THREE.Object3D();
  shadowSpecs.forEach((s, i) => {
    dummy.position.set(s.x, 0.036, s.z);
    dummy.rotation.set(0, s.rotY || 0, 0);
    dummy.scale.set(s.sx, 1, s.sz);
    dummy.updateMatrix();
    blobInstanced.setMatrixAt(i, dummy.matrix);
  });
  blobInstanced.instanceMatrix.needsUpdate = true;
  blobInstanced.computeBoundingSphere();
  group.add(blobInstanced);

  // ==========================================================================
  // 4) HIGH/ULTRA SELECTIVE BLOOM ON LAMPS & WALL TV (ZERO COST ON LOW/MEDIUM)
  // ==========================================================================
  let composer: {
    render: () => void;
    setSize: (w: number, h: number) => void;
    dispose: () => void;
  } | null = null;
  let bloomPassRef: {
    resolution: THREE.Vector2;
    dispose: () => void;
  } | null = null;

  if (isHighPlus && !isSoftware) {
    try {
      const [
        { EffectComposer },
        { RenderPass },
        { UnrealBloomPass },
        { OutputPass },
      ] = await Promise.all([
        import('three/examples/jsm/postprocessing/EffectComposer.js'),
        import('three/examples/jsm/postprocessing/RenderPass.js'),
        import('three/examples/jsm/postprocessing/UnrealBloomPass.js'),
        import('three/examples/jsm/postprocessing/OutputPass.js'),
      ]);

      const size = new THREE.Vector2();
      renderer.getSize(size);
      const w = Math.max(128, size.x);
      const h = Math.max(128, size.y);

      const effectComposer = new EffectComposer(renderer);
      effectComposer.setPixelRatio(renderer.getPixelRatio());
      effectComposer.setSize(w, h);
      effectComposer.addPass(new RenderPass(scene, camera));

      // Threshold 1.08 guarantees ONLY high-emissive lamp cores & wall TV bloom cleanly
      const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(64, Math.floor(w * 0.5)), Math.max(64, Math.floor(h * 0.5))),
        0.44, // strength
        0.48, // radius
        1.08 // luminance threshold (lamps + TV only)
      );
      effectComposer.addPass(bloomPass);
      effectComposer.addPass(new OutputPass());

      composer = effectComposer;
      bloomPassRef = bloomPass;
    } catch {
      composer = null;
      bloomPassRef = null;
    }
  }

  let lastTvSig = `${roomCode}|${maxPlayers}|${initialPlayers
    .map((p) => `${p.uid}:${p.username}:${p.isReady ? 1 : 0}:${p.isHost ? 1 : 0}`)
    .join(',')}`;

  return {
    group,
    walkBounds: { minX: -5.6, maxX: 5.5, minZ: -4.4, maxZ: 4.5 },
    obstacles: [
      // Low coffee table
      { minX: -1.3, maxX: 1.3, minZ: -1.2, maxZ: 0.5 },
      // West sofa
      { minX: -4.9, maxX: -3.35, minZ: -1.9, maxZ: 1.4 },
      // South sofa
      { minX: -1.65, maxX: 1.65, minZ: 2.35, maxZ: 3.95 },
    ],
    // Local player spawns standing on the woven rug facing the wall TV & lounge
    defaultSpawn: { x: 0.1, z: 1.45, yaw: Math.PI },
    spawnSlots: [
      { x: 1.85, z: -0.3, yaw: -1.1 },
      { x: -1.95, z: -0.4, yaw: 1.05 },
      { x: 1.6, z: 1.35, yaw: -2.5 },
      { x: -1.65, z: 1.45, yaw: 2.5 },
      { x: 0.0, z: -2.25, yaw: 0.0 },
      { x: 2.55, z: -1.85, yaw: -0.6 },
    ],
    updatePlayers(players: LobbyAvatarDescriptor[], nextRoomCode: string, nextMaxPlayers: number) {
      const sig = `${nextRoomCode}|${nextMaxPlayers}|${players
        .map((p) => `${p.uid}:${p.username}:${p.isReady ? 1 : 0}:${p.isHost ? 1 : 0}`)
        .join(',')}`;
      if (sig === lastTvSig) return;
      lastTvSig = sig;
      drawLudoTvCanvas(tvCanvas, players, nextRoomCode, nextMaxPlayers);
      tvTexture.needsUpdate = true;
    },
    renderFrame: composer
      ? (_r, _s, _c) => {
          composer?.render();
        }
      : undefined,
    onResize: composer
      ? (w: number, h: number) => {
          composer?.setSize(w, h);
          bloomPassRef?.resolution.set(
            Math.max(64, Math.floor(w * 0.5)),
            Math.max(64, Math.floor(h * 0.5))
          );
        }
      : undefined,
    dispose() {
      aborted = true;
      try {
        bloomPassRef?.dispose();
        composer?.dispose();
      } catch {
        // ignore composer disposal errors
      }
      composer = null;
      bloomPassRef = null;
      for (const g of disposableGeometries) g.dispose();
      for (const m of disposableMaterials) m.dispose();
      for (const t of disposableTextures) t.dispose();
    },
  };
}
