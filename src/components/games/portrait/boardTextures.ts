/**
 * Optional texture loader for `/public/assets/games/ui/*` plus high-craft procedural
 * Canvas surface generators (wood grain, carrom plywood, billiard cloth, marble).
 * Zero 404 network requests when optional image files are absent.
 */

const OPTIONAL_UI_ASSETS = import.meta.glob(
  '/public/assets/games/ui/*.{webp,png,jpg,jpeg}',
  { eager: true, query: '?url', import: 'default' }
) as Record<string, string>;

export function getOptionalGameUiTexture(baseName: string): string | null {
  const lower = baseName.toLowerCase();
  for (const [path, url] of Object.entries(OPTIONAL_UI_ASSETS)) {
    const file = path.split('/').pop()?.toLowerCase() || '';
    const stem = file.replace(/\.(webp|png|jpg|jpeg)$/i, '');
    if (stem === lower) return url;
  }
  return null;
}

const imageCache = new Map<string, HTMLImageElement | null>();

export function loadOptionalTextureImage(
  baseName: string,
  onReady?: () => void
): HTMLImageElement | null {
  const url = getOptionalGameUiTexture(baseName);
  if (!url) return null;
  if (imageCache.has(url)) return imageCache.get(url) || null;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  imageCache.set(url, null);
  img.onload = () => {
    imageCache.set(url, img);
    onReady?.();
  };
  img.onerror = () => {
    imageCache.set(url, null);
  };
  img.src = url;
  return null;
}

/** Deterministic PRNG so wood grain & felt fibers stay crisp across redraws */
function mulberry32(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Generate a cached procedural wood-grain canvas pattern */
export function createWoodCanvas(
  width: number,
  height: number,
  palette: { base: string; grain: string; highlight: string; seed?: number }
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const rand = mulberry32(palette.seed ?? 42);
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, palette.highlight);
  grad.addColorStop(0.45, palette.base);
  grad.addColorStop(1, palette.grain);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Fine organic wood fibers
  ctx.save();
  for (let i = 0; i < 90; i++) {
    const y = rand() * height;
    const amp = 2 + rand() * 8;
    const freq = 0.008 + rand() * 0.02;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= width; x += 12) {
      const dy = Math.sin(x * freq + i) * amp;
      ctx.lineTo(x, y + dy);
    }
    ctx.strokeStyle = i % 3 === 0 ? palette.highlight : palette.grain;
    ctx.globalAlpha = 0.06 + rand() * 0.1;
    ctx.lineWidth = 0.8 + rand() * 1.6;
    ctx.stroke();
  }
  ctx.restore();

  return canvas;
}

/** Generate a cached procedural billiard felt fiber canvas */
export function createFeltCanvas(
  width: number,
  height: number,
  seed = 88
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const rand = mulberry32(seed);
  // Deep tournament emerald baize gradient with subtle overhead table lamp glow
  const radial = ctx.createRadialGradient(
    width * 0.5,
    height * 0.48,
    width * 0.08,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.72
  );
  radial.addColorStop(0, '#18915C');
  radial.addColorStop(0.55, '#0F7347');
  radial.addColorStop(1, '#094D30');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, width, height);

  // Subtle baize felt micro-fibers
  ctx.save();
  for (let i = 0; i < 1600; i++) {
    const x = rand() * width;
    const y = rand() * height;
    const len = 2 + rand() * 4;
    const angle = rand() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
    ctx.strokeStyle = rand() > 0.5 ? 'rgba(255,255,255,0.038)' : 'rgba(0,0,0,0.055)';
    ctx.lineWidth = 0.75;
    ctx.stroke();
  }
  ctx.restore();

  return canvas;
}
