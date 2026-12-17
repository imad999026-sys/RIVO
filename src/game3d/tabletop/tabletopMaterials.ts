import * as THREE from 'three';

/**
 * Zero-404 discovery of optional user-supplied PBR textures placed in `/public/assets/games/ui/`
 * (`wood_dark`, `wood_light`, `felt_green`, `marble`). When not present, procedural canvas
 * grain / fiber / veined marble textures and tangent-space normal maps are generated directly.
 */
const OPTIONAL_UI_TEXTURES = import.meta.glob(
  '/public/assets/games/ui/{wood_dark,wood_light,felt_green,marble}.{webp,png,jpg}',
  { eager: true, query: '?url', import: 'default' }
) as Record<string, string>;

export type TabletopTextureKey = 'wood_dark' | 'wood_light' | 'felt_green' | 'marble';

function findOptionalAssetUrl(key: TabletopTextureKey): string | null {
  for (const [path, url] of Object.entries(OPTIONAL_UI_TEXTURES)) {
    if (path.includes(`/${key}.`)) return url;
  }
  return null;
}

function clampDim(desired: number, maxTextureSize: number): number {
  return Math.max(128, Math.min(desired, maxTextureSize));
}

/**
 * Generates a linear-space tangent normal map from a grayscale height canvas.
 */
function createNormalMapFromHeightCanvas(
  heightCanvas: HTMLCanvasElement,
  strength = 1.6
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d');
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const oCtx = out.getContext('2d');

  if (hCtx && oCtx) {
    const src = hCtx.getImageData(0, 0, w, h).data;
    const dst = oCtx.createImageData(w, h);
    const outData = dst.data;

    const sample = (x: number, y: number) => {
      const cx = (x + w) % w;
      const cy = (y + h) % h;
      return src[(cy * w + cx) * 4] / 255;
    };

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
        const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
        const nx = -dx;
        const ny = -dy;
        const nz = 1.0;
        const len = Math.hypot(nx, ny, nz) || 1;
        const i = (y * w + x) * 4;
        outData[i] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
        outData[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
        outData[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
        outData[i + 3] = 255;
      }
    }
    oCtx.putImageData(dst, 0, 0);
  }

  const tex = new THREE.CanvasTexture(out);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function generateProceduralWood(
  variant: 'dark' | 'light',
  dim: number,
  anisotropy: number
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = dim;
  colorCanvas.height = dim;
  const ctx = colorCanvas.getContext('2d');

  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = Math.min(256, dim);
  heightCanvas.height = Math.min(256, dim);
  const hCtx = heightCanvas.getContext('2d');

  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, dim);
    if (variant === 'dark') {
      grad.addColorStop(0, '#3C2112');
      grad.addColorStop(0.35, '#4F2B18');
      grad.addColorStop(0.7, '#341B0F');
      grad.addColorStop(1, '#462514');
    } else {
      grad.addColorStop(0, '#E8CCA0');
      grad.addColorStop(0.45, '#DFBC88');
      grad.addColorStop(0.8, '#EAD0A6');
      grad.addColorStop(1, '#D7B37E');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, dim, dim);

    const bands = variant === 'dark' ? 95 : 70;
    for (let i = 0; i < bands; i++) {
      const yBase = (i / bands) * dim;
      ctx.beginPath();
      for (let x = 0; x <= dim; x += 12) {
        const wave =
          Math.sin((x / dim) * Math.PI * 2 + i * 0.42) * (dim * 0.012) +
          Math.sin((x / dim) * Math.PI * 6 + i * 1.1) * (dim * 0.004);
        if (x === 0) ctx.moveTo(x, yBase + wave);
        else ctx.lineTo(x, yBase + wave);
      }
      ctx.strokeStyle =
        variant === 'dark'
          ? i % 3 === 0
            ? 'rgba(18, 8, 3, 0.32)'
            : 'rgba(138, 86, 46, 0.16)'
          : i % 3 === 0
            ? 'rgba(145, 96, 46, 0.18)'
            : 'rgba(255, 244, 222, 0.14)';
      ctx.lineWidth = 1 + (i % 3);
      ctx.stroke();
    }

    // Fine wood pores
    for (let p = 0; p < 240; p++) {
      const px = (p * 73.1) % dim;
      const py = (p * 41.7) % dim;
      ctx.fillStyle = variant === 'dark' ? 'rgba(15, 6, 2, 0.28)' : 'rgba(130, 84, 38, 0.12)';
      ctx.fillRect(px, py, 8 + (p % 10), 1.2);
    }
  }

  if (hCtx) {
    const hw = heightCanvas.width;
    hCtx.fillStyle = '#808080';
    hCtx.fillRect(0, 0, hw, hw);
    for (let i = 0; i < 64; i++) {
      const y = (i / 64) * hw;
      hCtx.strokeStyle = i % 2 === 0 ? '#686868' : '#969696';
      hCtx.lineWidth = 1.5;
      hCtx.beginPath();
      hCtx.moveTo(0, y);
      hCtx.bezierCurveTo(hw * 0.33, y + Math.sin(i) * 4, hw * 0.66, y - Math.cos(i) * 4, hw, y);
      hCtx.stroke();
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;

  const normalMap = createNormalMapFromHeightCanvas(heightCanvas, variant === 'dark' ? 1.5 : 1.0);
  normalMap.anisotropy = anisotropy;
  return { map, normalMap };
}

function generateProceduralFelt(
  dim: number,
  anisotropy: number
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = dim;
  colorCanvas.height = dim;
  const ctx = colorCanvas.getContext('2d');

  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = Math.min(256, dim);
  heightCanvas.height = Math.min(256, dim);
  const hCtx = heightCanvas.getContext('2d');

  if (ctx) {
    // Rich tournament emerald worsted billiard cloth
    const rad = ctx.createRadialGradient(dim * 0.5, dim * 0.5, dim * 0.05, dim * 0.5, dim * 0.5, dim * 0.72);
    rad.addColorStop(0, '#117A4F');
    rad.addColorStop(0.65, '#0C6540');
    rad.addColorStop(1, '#084C30');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, dim, dim);

    // Micro worsted cloth cross-weave & nap fibers
    for (let i = 0; i < 3200; i++) {
      const x = ((i * 53.7) % dim);
      const y = ((i * 97.3) % dim);
      const len = 3 + (i % 4);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,22,12,0.065)';
      if (i % 3 === 0) ctx.fillRect(x, y, len, 1);
      else ctx.fillRect(x, y, 1, len);
    }
  }

  if (hCtx) {
    const hw = heightCanvas.width;
    const img = hCtx.createImageData(hw, hw);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 116 + ((i * 29) % 28);
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    hCtx.putImageData(img, 0, 0);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;

  const normalMap = createNormalMapFromHeightCanvas(heightCanvas, 1.35);
  normalMap.anisotropy = anisotropy;
  return { map, normalMap };
}

function generateProceduralMarble(
  dim: number,
  anisotropy: number
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = dim;
  colorCanvas.height = dim;
  const ctx = colorCanvas.getContext('2d');

  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = 128;
  heightCanvas.height = 128;
  const hCtx = heightCanvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#EFE9DD';
    ctx.fillRect(0, 0, dim, dim);
    for (let v = 0; v < 18; v++) {
      ctx.beginPath();
      let x = (v / 18) * dim;
      ctx.moveTo(x, 0);
      for (let y = 0; y <= dim; y += 18) {
        x += Math.sin(y * 0.03 + v) * 8;
        ctx.lineTo(x, y);
      }
      ctx.strokeStyle = v % 3 === 0 ? 'rgba(130, 122, 108, 0.24)' : 'rgba(176, 165, 148, 0.16)';
      ctx.lineWidth = 1.2 + (v % 3) * 0.9;
      ctx.stroke();
    }
  }
  if (hCtx) {
    hCtx.fillStyle = '#808080';
    hCtx.fillRect(0, 0, 128, 128);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;

  const normalMap = createNormalMapFromHeightCanvas(heightCanvas, 0.4);
  return { map, normalMap };
}

export interface TabletopMaterialSet {
  woodDark: THREE.MeshPhysicalMaterial;
  woodLight: THREE.MeshPhysicalMaterial;
  feltGreen: THREE.MeshStandardMaterial;
  marble: THREE.MeshPhysicalMaterial;
  brass: THREE.MeshStandardMaterial;
  leatherDark: THREE.MeshStandardMaterial;
  contactShadowTex: THREE.CanvasTexture;
  textures: THREE.Texture[];
  dispose: () => void;
}

/**
 * Creates a soft radial contact shadow CanvasTexture placed directly beneath every tabletop piece.
 * On Low quality (real shadows off) these baked blob shadows keep every piece convincingly grounded.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    grad.addColorStop(0, 'rgba(6, 4, 2, 0.72)');
    grad.addColorStop(0.48, 'rgba(6, 4, 2, 0.36)');
    grad.addColorStop(1, 'rgba(6, 4, 2, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates an atmospheric night city-lights window canvas texture for Ludo lounge & Chess library.
 */
export function createNightCityWindowTexture(maxTextureSize: number): THREE.CanvasTexture {
  const w = clampDim(512, maxTextureSize);
  const h = clampDim(512, maxTextureSize);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#070E24');
    sky.addColorStop(0.55, '#122146');
    sky.addColorStop(1, '#1E2D52');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Distant skyline buildings
    for (let i = 0; i < 16; i++) {
      const bw = w * (0.05 + ((i * 7) % 5) * 0.018);
      const bh = h * (0.24 + ((i * 13) % 7) * 0.08);
      const bx = (i / 16) * w;
      const by = h - bh;
      ctx.fillStyle = i % 2 === 0 ? '#0A1329' : '#0E1A36';
      ctx.fillRect(bx, by, bw, bh);

      // Warm bokeh city lights
      for (let wy = by + 12; wy < h - 10; wy += 16) {
        for (let wx = bx + 6; wx < bx + bw - 8; wx += 11) {
          if ((Math.round(wx + wy + i) % 3) !== 0) {
            ctx.fillStyle =
              (Math.round(wx * 3 + wy) % 5) === 0
                ? 'rgba(125, 211, 252, 0.78)'
                : 'rgba(253, 224, 130, 0.85)';
            ctx.fillRect(wx, wy, 4, 6);
          }
        }
      }
    }

    // Soft glowing horizon bokeh orbs
    for (let b = 0; b < 24; b++) {
      const bx = ((b * 83) % w);
      const by = h * 0.55 + ((b * 47) % (h * 0.4));
      const r = 6 + (b % 4) * 5;
      const g = ctx.createRadialGradient(bx, by, 1, bx, by, r);
      g.addColorStop(0, b % 3 === 0 ? 'rgba(56,189,248,0.4)' : 'rgba(245,197,66,0.45)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates an ornate patterned Indian drawing-room rug texture for Carrom Adda.
 */
export function createIndianRugTexture(maxTextureSize: number): THREE.CanvasTexture {
  const dim = clampDim(512, maxTextureSize);
  const canvas = document.createElement('canvas');
  canvas.width = dim;
  canvas.height = dim;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#6B181E';
    ctx.fillRect(0, 0, dim, dim);

    // Ornate golden & teal border frames
    ctx.strokeStyle = '#D9A441';
    ctx.lineWidth = dim * 0.035;
    ctx.strokeRect(dim * 0.05, dim * 0.05, dim * 0.9, dim * 0.9);

    ctx.strokeStyle = '#1B4B5A';
    ctx.lineWidth = dim * 0.02;
    ctx.strokeRect(dim * 0.11, dim * 0.11, dim * 0.78, dim * 0.78);

    ctx.strokeStyle = '#F3D07A';
    ctx.lineWidth = dim * 0.008;
    ctx.strokeRect(dim * 0.15, dim * 0.15, dim * 0.7, dim * 0.7);

    // Repeating diamond paisley motifs
    ctx.fillStyle = 'rgba(245, 197, 66, 0.25)';
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        const cx = dim * (0.22 + c * 0.112);
        const cy = dim * (0.22 + r * 0.112);
        ctx.beginPath();
        ctx.moveTo(cx, cy - 14);
        ctx.lineTo(cx + 12, cy);
        ctx.lineTo(cx, cy + 14);
        ctx.lineTo(cx - 12, cy);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the shared tabletop PBR material library with clearcoat on woods/marble,
 * normal-mapped worsted billiard felt, brushed brass, and baked contact shadows.
 * Automatically upgrades any map found under `/public/assets/games/ui/` if present.
 */
export function createTabletopMaterialSet(
  maxTextureSize: number,
  maxAnisotropy: number,
  enableClearcoat = true
): TabletopMaterialSet {
  const dim = clampDim(512, maxTextureSize);
  const aniso = Math.min(16, Math.max(1, maxAnisotropy));

  const darkWood = generateProceduralWood('dark', dim, aniso);
  const lightWood = generateProceduralWood('light', dim, aniso);
  const felt = generateProceduralFelt(dim, aniso);
  const marbleData = generateProceduralMarble(dim, aniso);
  const contactShadowTex = createContactShadowTexture();

  const textures: THREE.Texture[] = [
    darkWood.map,
    darkWood.normalMap,
    lightWood.map,
    lightWood.normalMap,
    felt.map,
    felt.normalMap,
    marbleData.map,
    marbleData.normalMap,
    contactShadowTex,
  ];

  const woodDark = new THREE.MeshPhysicalMaterial({
    map: darkWood.map,
    normalMap: darkWood.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.34,
    metalness: 0.06,
    clearcoat: enableClearcoat ? 0.68 : 0,
    clearcoatRoughness: 0.18,
  });

  const woodLight = new THREE.MeshPhysicalMaterial({
    map: lightWood.map,
    normalMap: lightWood.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.28,
    metalness: 0.04,
    clearcoat: enableClearcoat ? 0.55 : 0,
    clearcoatRoughness: 0.2,
  });

  const feltGreen = new THREE.MeshStandardMaterial({
    map: felt.map,
    normalMap: felt.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.86,
    metalness: 0.02,
  });

  const marble = new THREE.MeshPhysicalMaterial({
    map: marbleData.map,
    normalMap: marbleData.normalMap,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughness: 0.18,
    metalness: 0.05,
    clearcoat: enableClearcoat ? 0.85 : 0,
    clearcoatRoughness: 0.1,
  });

  const brass = new THREE.MeshStandardMaterial({
    color: '#DFB14B',
    roughness: 0.24,
    metalness: 0.88,
  });

  const leatherDark = new THREE.MeshStandardMaterial({
    color: '#2A1812',
    roughness: 0.62,
    metalness: 0.08,
  });

  // Optional zero-404 override if the user drops textures into /public/assets/games/ui/
  const loader = new THREE.TextureLoader();
  const tryOverride = (
    key: TabletopTextureKey,
    targetMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial
  ) => {
    const url = findOptionalAssetUrl(key);
    if (!url) return;
    loader.load(url, (loadedTex) => {
      loadedTex.colorSpace = THREE.SRGBColorSpace;
      loadedTex.wrapS = THREE.RepeatWrapping;
      loadedTex.wrapT = THREE.RepeatWrapping;
      loadedTex.anisotropy = aniso;
      targetMat.map = loadedTex;
      targetMat.needsUpdate = true;
      textures.push(loadedTex);
    });
  };
  tryOverride('wood_dark', woodDark);
  tryOverride('wood_light', woodLight);
  tryOverride('felt_green', feltGreen);
  tryOverride('marble', marble);

  return {
    woodDark,
    woodLight,
    feltGreen,
    marble,
    brass,
    leatherDark,
    contactShadowTex,
    textures,
    dispose() {
      woodDark.dispose();
      woodLight.dispose();
      feltGreen.dispose();
      marble.dispose();
      brass.dispose();
      leatherDark.dispose();
      for (const t of textures) t.dispose();
    },
  };
}

/**
 * Helper to create a grounded soft contact shadow plane directly beneath a tabletop piece.
 */
export function createContactShadowDisc(
  tex: THREE.CanvasTexture,
  radius: number,
  opacity = 0.56
): THREE.Mesh {
  const disc = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2.5, radius * 2.5),
    new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.004;
  return disc;
}
