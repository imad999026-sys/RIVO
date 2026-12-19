import * as THREE from 'three';

/**
 * Deterministic PRNG for repeatable, artifact-free procedural PBR textures.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface GiftTextureSuite {
  /** Brushed anisotropic metallic streak bump map (linear) */
  brushedMetalBump: THREE.CanvasTexture;
  /** Brushed metallic roughness variation map (linear) */
  brushedMetalRoughness: THREE.CanvasTexture;
  /** Soft velvet / rose petal micro-grain bump map (linear) */
  velvetBump: THREE.CanvasTexture;
  /** Faceted crystal refraction-feel bump map (linear) */
  crystalFacetBump: THREE.CanvasTexture;
  /** Regal veined white/pearl marble albedo map (sRGB) */
  marbleMap: THREE.CanvasTexture;
  /** Deep cosmic nebula galaxy albedo/emissive map (sRGB) */
  nebulaMap: THREE.CanvasTexture;
  /** Carbon fiber weave map for cyber/hypercar surfaces (sRGB) */
  carbonWeaveMap: THREE.CanvasTexture;
  /** Ornate gilded filigree alpha/bump band for crowns, carriages, palaces */
  filigreeBump: THREE.CanvasTexture;
  /** Soft radial bokeh/glow sprite (sRGB) */
  bokehSprite: THREE.CanvasTexture;
  /** Crisp 4-point starlight sparkle sprite (sRGB) */
  sparkleSprite: THREE.CanvasTexture;
  /** Soft radial energy/floor halo ring (sRGB) */
  haloRingSprite: THREE.CanvasTexture;
  /** Soft heart/petal ambient particle sprite (sRGB) */
  petalSprite: THREE.CanvasTexture;
  /** Full cleanup releasing every GPU texture handle */
  dispose: () => void;
}

function configureTexture(
  canvas: HTMLCanvasElement,
  options: {
    srgb?: boolean;
    repeatX?: number;
    repeatY?: number;
    wrap?: boolean;
    anisotropy?: number;
  } = {}
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = options.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (options.wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  if (options.repeatX || options.repeatY) {
    tex.repeat.set(options.repeatX ?? 1, options.repeatY ?? 1);
  }
  tex.anisotropy = Math.max(1, Math.min(16, options.anisotropy ?? 4));
  tex.needsUpdate = true;
  return tex;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for procedural gift texture');
  }
  return [canvas, ctx];
}

function createBrushedMetalMaps(anisotropy: number): {
  bump: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const size = 256;
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const rng = mulberry32(101);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#383838';
  rCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    const streak = rng();
    const bVal = Math.round(108 + streak * 44);
    const rVal = Math.round(34 + (1 - streak) * 42);
    bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    bCtx.fillRect(0, y, size, 1);
    rCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
    rCtx.fillRect(0, y, size, 1);

    // Occasional micro-scratches across horizontal brush axis
    if (rng() > 0.72) {
      const startX = Math.floor(rng() * size);
      const len = Math.floor(28 + rng() * 90);
      bCtx.fillStyle = `rgba(215,215,215,${(0.12 + rng() * 0.16).toFixed(2)})`;
      bCtx.fillRect(startX, y, len, 1);
    }
  }

  return {
    bump: configureTexture(bumpC, { wrap: true, repeatX: 2, repeatY: 2, anisotropy }),
    roughness: configureTexture(roughC, { wrap: true, repeatX: 2, repeatY: 2, anisotropy }),
  };
}

function createVelvetBump(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const rng = mulberry32(202);

  ctx.fillStyle = '#7e7e7e';
  ctx.fillRect(0, 0, size, size);

  // Subtle curved organic ribs
  for (let i = 0; i < 42; i++) {
    const y = (i / 42) * size;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(165,165,165,0.22)' : 'rgba(92,92,92,0.22)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(size * 0.33, y + 6, size * 0.66, y - 6, size, y);
    ctx.stroke();
  }

  // Fine velvet nap grain
  for (let i = 0; i < 3600; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const shade = rng() > 0.5 ? 220 : 40;
    ctx.fillStyle = `rgba(${shade},${shade},${shade},0.09)`;
    ctx.fillRect(x, y, 2, 2);
  }

  return configureTexture(c, { wrap: true, repeatX: 2, repeatY: 2, anisotropy });
}

function createCrystalFacetBump(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const rng = mulberry32(303);

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  // Voronoi-style triangular diamond facets
  const cols = 6;
  const rows = 6;
  const pts: Array<[number, number]> = [];
  for (let r = 0; r <= rows; r++) {
    for (let col = 0; col <= cols; col++) {
      const jitterX = col === 0 || col === cols ? 0 : (rng() - 0.5) * (size / cols) * 0.55;
      const jitterY = r === 0 || r === rows ? 0 : (rng() - 0.5) * (size / rows) * 0.55;
      pts.push([(col / cols) * size + jitterX, (r / rows) * size + jitterY]);
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const a = pts[r * stride + col];
      const b = pts[r * stride + col + 1];
      const d = pts[(r + 1) * stride + col];
      const e = pts[(r + 1) * stride + col + 1];

      const v1 = Math.round(92 + rng() * 118);
      ctx.fillStyle = `rgb(${v1},${v1},${v1})`;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.lineTo(e[0], e[1]);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.42)';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      const v2 = Math.round(80 + rng() * 124);
      ctx.fillStyle = `rgb(${v2},${v2},${v2})`;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(e[0], e[1]);
      ctx.lineTo(d[0], d[1]);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(30,30,30,0.34)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  }

  return configureTexture(c, { wrap: true, repeatX: 1, repeatY: 1, anisotropy });
}

function createMarbleMap(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const rng = mulberry32(404);

  const bg = ctx.createLinearGradient(0, 0, size, size);
  bg.addColorStop(0, '#f3efe8');
  bg.addColorStop(0.5, '#e7e2da');
  bg.addColorStop(1, '#f7f4ee');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Flowing mineral veins
  for (let v = 0; v < 18; v++) {
    let x = rng() * size;
    let y = 0;
    const isGold = v % 5 === 0;
    ctx.strokeStyle = isGold
      ? `rgba(198,162,92,${(0.18 + rng() * 0.22).toFixed(2)})`
      : `rgba(128,136,152,${(0.1 + rng() * 0.22).toFixed(2)})`;
    ctx.lineWidth = isGold ? 1.4 : 1 + rng() * 2.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    while (y < size) {
      x += (rng() - 0.48) * 28;
      y += 14 + rng() * 18;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  return configureTexture(c, { srgb: true, wrap: true, repeatX: 1, repeatY: 1, anisotropy });
}

function createNebulaMap(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const rng = mulberry32(505);

  const base = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    12,
    size * 0.5,
    size * 0.5,
    size * 0.65
  );
  base.addColorStop(0, '#4f2b8a');
  base.addColorStop(0.45, '#1d1b57');
  base.addColorStop(1, '#060718');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  const palettes = [
    'rgba(168, 85, 247, 0.26)',
    'rgba(56, 189, 248, 0.22)',
    'rgba(244, 114, 182, 0.2)',
    'rgba(251, 191, 36, 0.14)',
  ];

  for (let i = 0; i < 24; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const rad = 28 + rng() * 76;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    grad.addColorStop(0, palettes[i % palettes.length]);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  // Crisp pinpoint starfield
  for (let i = 0; i < 240; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = rng() > 0.9 ? 1.8 : 0.7 + rng() * 0.8;
    const alpha = 0.45 + rng() * 0.55;
    ctx.fillStyle =
      rng() > 0.75
        ? `rgba(254, 240, 138, ${alpha.toFixed(2)})`
        : `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  return configureTexture(c, { srgb: true, wrap: true, anisotropy });
}

function createCarbonWeaveMap(anisotropy: number): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  const cell = 16;

  ctx.fillStyle = '#0f131a';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const diag = ((x + y) / cell) % 2 === 0;
      const g = diag
        ? ctx.createLinearGradient(x, y, x + cell, y + cell)
        : ctx.createLinearGradient(x + cell, y, x, y + cell);
      g.addColorStop(0, '#10151e');
      g.addColorStop(0.5, diag ? '#2b3446' : '#222a38');
      g.addColorStop(1, '#0d1118');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, cell, cell);
    }
  }

  return configureTexture(c, { srgb: true, wrap: true, repeatX: 6, repeatY: 6, anisotropy });
}

function createFiligreeBump(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);

  ctx.fillStyle = '#5c5c5c';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#efefef';
  ctx.lineWidth = 5;

  // Repeating royal diamond scroll pattern
  const tiles = 4;
  const step = size / tiles;
  for (let row = 0; row < tiles; row++) {
    for (let col = 0; col < tiles; col++) {
      const cx = (col + 0.5) * step;
      const cy = (row + 0.5) * step;
      ctx.beginPath();
      ctx.moveTo(cx, cy - step * 0.42);
      ctx.lineTo(cx + step * 0.42, cy);
      ctx.lineTo(cx, cy + step * 0.42);
      ctx.lineTo(cx - step * 0.42, cy);
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = '#dfdfdf';
      ctx.beginPath();
      ctx.arc(cx, cy, step * 0.14, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return configureTexture(c, { wrap: true, repeatX: 3, repeatY: 1, anisotropy });
}

function createBokehSprite(): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return configureTexture(c, { srgb: true, anisotropy: 2 });
}

function createSparkleSprite(): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  const mid = size / 2;

  const core = ctx.createRadialGradient(mid, mid, 0, mid, mid, mid * 0.55);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(0.22, 'rgba(255,255,255,0.85)');
  core.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, size, size);

  // Crisp 4-point star rays
  ctx.fillStyle = 'rgba(255,255,255,0.96)';
  ctx.beginPath();
  ctx.moveTo(mid, 4);
  ctx.quadraticCurveTo(mid + 6, mid - 6, size - 4, mid);
  ctx.quadraticCurveTo(mid + 6, mid + 6, mid, size - 4);
  ctx.quadraticCurveTo(mid - 6, mid + 6, 4, mid);
  ctx.quadraticCurveTo(mid - 6, mid - 6, mid, 4);
  ctx.closePath();
  ctx.fill();

  return configureTexture(c, { srgb: true, anisotropy: 2 });
}

function createHaloRingSprite(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const mid = size / 2;

  // Outer luminous ring
  const outer = ctx.createRadialGradient(mid, mid, mid * 0.58, mid, mid, mid * 0.96);
  outer.addColorStop(0, 'rgba(255,255,255,0)');
  outer.addColorStop(0.45, 'rgba(255,255,255,0.75)');
  outer.addColorStop(0.55, 'rgba(255,255,255,0.95)');
  outer.addColorStop(0.75, 'rgba(255,255,255,0.22)');
  outer.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = outer;
  ctx.fillRect(0, 0, size, size);

  // Delicate geometric ticks along ring
  ctx.save();
  ctx.translate(mid, mid);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r0 = mid * 0.66;
    const r1 = i % 3 === 0 ? mid * 0.8 : mid * 0.72;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    ctx.stroke();
  }
  ctx.restore();

  return configureTexture(c, { srgb: true, anisotropy: 4 });
}

function createPetalSprite(): THREE.CanvasTexture {
  const size = 64;
  const [c, ctx] = makeCanvas(size, size);
  const g = ctx.createRadialGradient(32, 26, 4, 32, 32, 28);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.88)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(32, 6);
  ctx.bezierCurveTo(54, 14, 58, 42, 32, 58);
  ctx.bezierCurveTo(6, 42, 10, 14, 32, 6);
  ctx.closePath();
  ctx.fill();
  return configureTexture(c, { srgb: true, anisotropy: 2 });
}

/**
 * Creates a self-contained suite of procedural PBR textures for the Three.js gift stage.
 * Always call `dispose()` when tearing down the WebGL stage.
 */
export function createGiftTextureSuite(maxAnisotropy = 4): GiftTextureSuite {
  const aniso = Math.max(1, Math.min(8, maxAnisotropy));
  const metal = createBrushedMetalMaps(aniso);
  const velvetBump = createVelvetBump(aniso);
  const crystalFacetBump = createCrystalFacetBump(aniso);
  const marbleMap = createMarbleMap(aniso);
  const nebulaMap = createNebulaMap(aniso);
  const carbonWeaveMap = createCarbonWeaveMap(aniso);
  const filigreeBump = createFiligreeBump(aniso);
  const bokehSprite = createBokehSprite();
  const sparkleSprite = createSparkleSprite();
  const haloRingSprite = createHaloRingSprite();
  const petalSprite = createPetalSprite();

  const all: THREE.CanvasTexture[] = [
    metal.bump,
    metal.roughness,
    velvetBump,
    crystalFacetBump,
    marbleMap,
    nebulaMap,
    carbonWeaveMap,
    filigreeBump,
    bokehSprite,
    sparkleSprite,
    haloRingSprite,
    petalSprite,
  ];

  let disposed = false;
  return {
    brushedMetalBump: metal.bump,
    brushedMetalRoughness: metal.roughness,
    velvetBump,
    crystalFacetBump,
    marbleMap,
    nebulaMap,
    carbonWeaveMap,
    filigreeBump,
    bokehSprite,
    sparkleSprite,
    haloRingSprite,
    petalSprite,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const tex of all) {
        tex.dispose();
      }
    },
  };
}
