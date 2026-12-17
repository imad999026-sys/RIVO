import * as THREE from 'three';
import type { GraphicsQualityTier } from '../../lib/graphicsSettings';

export interface SpaceShipTextureAtlas {
  wallAlbedo: THREE.CanvasTexture;
  wallNormal: THREE.CanvasTexture;
  wallRoughness: THREE.CanvasTexture;
  floorAlbedo: THREE.CanvasTexture;
  floorNormal: THREE.CanvasTexture;
  floorRoughness: THREE.CanvasTexture;
  hazardAlbedo: THREE.CanvasTexture;
  ventAlbedo: THREE.CanvasTexture;
  skyboxTexture: THREE.CanvasTexture;
  particleSoft: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  screenRadar: THREE.CanvasTexture;
  screenReactor: THREE.CanvasTexture;
  screenSecurity: THREE.CanvasTexture;
  screenMedbay: THREE.CanvasTexture;
  getRoomSignTexture: (title: string, accentHex: string) => THREE.CanvasTexture;
  updateAnimatedScreens: (elapsedSec: number, sabotageActive: boolean) => void;
  dispose: () => void;
}

/** Convert a grayscale height canvas into a tangent-space normal map via Sobel filter */
function heightCanvasToNormalTexture(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  repeatX: number,
  repeatY: number,
  maxAniso: number
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d')!;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x: number, y: number) => {
    const cx = ((x % w) + w) % w;
    const cy = ((y % h) + h) % h;
    return src[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  outCtx.putImageData(outImg, 0, 0);

  const tex = new THREE.CanvasTexture(outCanvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAniso;
  return tex;
}

function buildWallPanelMaps(
  size: number,
  maxAniso: number
): { albedo: THREE.CanvasTexture; normal: THREE.CanvasTexture; roughness: THREE.CanvasTexture } {
  const albedoC = document.createElement('canvas');
  const heightC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  albedoC.width = heightC.width = roughC.width = size;
  albedoC.height = heightC.height = roughC.height = size;

  const aCtx = albedoC.getContext('2d')!;
  const hCtx = heightC.getContext('2d')!;
  const rCtx = roughC.getContext('2d')!;

  const grad = aCtx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#2A394D');
  grad.addColorStop(0.55, '#34475F');
  grad.addColorStop(1, '#1E2A3A');
  aCtx.fillStyle = grad;
  aCtx.fillRect(0, 0, size, size);

  hCtx.fillStyle = '#B8B8B8';
  hCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#767676';
  rCtx.fillRect(0, 0, size, size);

  // Subtle brushed metal micro-grain
  for (let i = 0; i < 600; i++) {
    const y = Math.floor(((i * 197) % size));
    aCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.03)';
    aCtx.fillRect(0, y, size, 1);
  }

  // Segmented hull armor plates + panel seams
  const cols = 4;
  const rows = 2;
  const pw = size / cols;
  const ph = size / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * pw;
      const y = r * ph;
      aCtx.strokeStyle = '#121C29';
      aCtx.lineWidth = Math.max(2, size * 0.01);
      aCtx.strokeRect(x + 4, y + 4, pw - 8, ph - 8);

      hCtx.strokeStyle = '#242424';
      hCtx.lineWidth = Math.max(3, size * 0.014);
      hCtx.strokeRect(x + 4, y + 4, pw - 8, ph - 8);

      rCtx.strokeStyle = '#D0D0D0';
      rCtx.lineWidth = Math.max(3, size * 0.014);
      rCtx.strokeRect(x + 4, y + 4, pw - 8, ph - 8);

      // Corner rivets
      const inset = size * 0.032;
      const corners = [
        [x + inset, y + inset],
        [x + pw - inset, y + inset],
        [x + inset, y + ph - inset],
        [x + pw - inset, y + ph - inset],
      ];
      for (const [rx, ry] of corners) {
        aCtx.fillStyle = '#64748B';
        aCtx.beginPath();
        aCtx.arc(rx, ry, size * 0.009, 0, Math.PI * 2);
        aCtx.fill();

        hCtx.fillStyle = '#F2F2F2';
        hCtx.beginPath();
        hCtx.arc(rx, ry, size * 0.009, 0, Math.PI * 2);
        hCtx.fill();
      }
    }
  }

  // Horizontal teal/slate trim stripe across lower bulkhead
  const bandY = size * 0.72;
  aCtx.fillStyle = '#142030';
  aCtx.fillRect(0, bandY, size, size * 0.09);
  aCtx.fillStyle = '#0EA5E9';
  aCtx.fillRect(0, bandY + size * 0.03, size, size * 0.015);
  hCtx.fillStyle = '#484848';
  hCtx.fillRect(0, bandY, size, size * 0.09);

  const albedo = new THREE.CanvasTexture(albedoC);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(2, 1);
  albedo.anisotropy = maxAniso;

  const roughness = new THREE.CanvasTexture(roughC);
  roughness.colorSpace = THREE.NoColorSpace;
  roughness.wrapS = roughness.wrapT = THREE.RepeatWrapping;
  roughness.repeat.set(2, 1);
  roughness.anisotropy = maxAniso;

  const normal = heightCanvasToNormalTexture(heightC, 2.6, 2, 1, maxAniso);
  return { albedo, normal, roughness };
}

function buildFloorDeckMaps(
  size: number,
  maxAniso: number
): { albedo: THREE.CanvasTexture; normal: THREE.CanvasTexture; roughness: THREE.CanvasTexture } {
  const albedoC = document.createElement('canvas');
  const heightC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  albedoC.width = heightC.width = roughC.width = size;
  albedoC.height = heightC.height = roughC.height = size;

  const aCtx = albedoC.getContext('2d')!;
  const hCtx = heightC.getContext('2d')!;
  const rCtx = roughC.getContext('2d')!;

  aCtx.fillStyle = '#1E2A3A';
  aCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#9E9E9E';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#686868';
  rCtx.fillRect(0, 0, size, size);

  const cells = 4;
  const step = size / cells;
  for (let gy = 0; gy < cells; gy++) {
    for (let gx = 0; gx < cells; gx++) {
      const x = gx * step;
      const y = gy * step;
      aCtx.fillStyle = (gx + gy) % 2 === 0 ? '#243347' : '#1E2C3E';
      aCtx.fillRect(x + 3, y + 3, step - 6, step - 6);

      aCtx.strokeStyle = '#0F1724';
      aCtx.lineWidth = Math.max(2, size * 0.008);
      aCtx.strokeRect(x + 2, y + 2, step - 4, step - 4);

      hCtx.strokeStyle = '#202020';
      hCtx.lineWidth = Math.max(3, size * 0.012);
      hCtx.strokeRect(x + 2, y + 2, step - 4, step - 4);

      // Diamond tread ribs
      aCtx.fillStyle = 'rgba(148,163,184,0.14)';
      hCtx.fillStyle = '#DADADA';
      rCtx.fillStyle = '#484848';
      for (let ty = 1; ty < 4; ty++) {
        for (let tx = 1; tx < 4; tx++) {
          const rx = x + (tx / 4) * step;
          const ry = y + (ty / 4) * step;
          aCtx.fillRect(rx - 3, ry - 1, 6, 2);
          hCtx.fillRect(rx - 3, ry - 1, 6, 2);
          rCtx.fillRect(rx - 3, ry - 1, 6, 2);
        }
      }
    }
  }

  const albedo = new THREE.CanvasTexture(albedoC);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(4, 4);
  albedo.anisotropy = maxAniso;

  const roughness = new THREE.CanvasTexture(roughC);
  roughness.colorSpace = THREE.NoColorSpace;
  roughness.wrapS = roughness.wrapT = THREE.RepeatWrapping;
  roughness.repeat.set(4, 4);
  roughness.anisotropy = maxAniso;

  const normal = heightCanvasToNormalTexture(heightC, 2.2, 4, 4, maxAniso);
  return { albedo, normal, roughness };
}

function buildHazardTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#181E28';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#F59E0B';
  for (let x = -64; x < 320; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 18, 64);
    ctx.lineTo(x + 42, 0);
    ctx.lineTo(x + 24, 0);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 1);
  tex.anisotropy = maxAniso;
  return tex;
}

function buildVentTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#162030';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 118, 118);
  for (let y = 18; y < 112; y += 14) {
    ctx.fillStyle = '#060A12';
    ctx.fillRect(14, y, 100, 8);
    ctx.fillStyle = '#334155';
    ctx.fillRect(14, y + 8, 100, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function buildDeepSpaceSkyboxTexture(width: number, height: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, '#020612');
  bg.addColorStop(0.45, '#071328');
  bg.addColorStop(0.65, '#09182E');
  bg.addColorStop(1, '#02050D');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Cinematic teal & warm amber cosmic nebula clouds
  const nebulae = [
    { x: 0.25, y: 0.42, r: 0.28, c1: 'rgba(6,182,212,0.34)', c2: 'rgba(14,116,144,0)' },
    { x: 0.56, y: 0.36, r: 0.25, c1: 'rgba(249,115,22,0.28)', c2: 'rgba(234,88,12,0)' },
    { x: 0.78, y: 0.55, r: 0.26, c1: 'rgba(99,102,241,0.26)', c2: 'rgba(67,56,202,0)' },
    { x: 0.14, y: 0.62, r: 0.2, c1: 'rgba(56,189,248,0.22)', c2: 'rgba(2,132,199,0)' },
  ];
  for (const n of nebulae) {
    const g = ctx.createRadialGradient(
      n.x * width,
      n.y * height,
      0,
      n.x * width,
      n.y * height,
      n.r * width
    );
    g.addColorStop(0, n.c1);
    g.addColorStop(1, n.c2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  }

  // Dense multi-scale crisp starfield
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 1600; i++) {
    const sx = rand() * width;
    const sy = rand() * height;
    const rad = rand() < 0.08 ? 2.1 : rand() < 0.3 ? 1.2 : 0.75;
    const tint = rand();
    ctx.fillStyle =
      tint < 0.2
        ? 'rgba(186,230,253,0.92)'
        : tint < 0.35
          ? 'rgba(254,215,170,0.88)'
          : 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(sx, sy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Distant glowing binary sun halo
  const sunG = ctx.createRadialGradient(
    width * 0.52,
    height * 0.42,
    4,
    width * 0.52,
    height * 0.42,
    width * 0.08
  );
  sunG.addColorStop(0, 'rgba(255,248,230,0.98)');
  sunG.addColorStop(0.25, 'rgba(251,146,60,0.55)');
  sunG.addColorStop(1, 'rgba(251,146,60,0)');
  ctx.fillStyle = sunG;
  ctx.fillRect(0, 0, width, height);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

function buildSoftRadialTexture(inner: string, mid: string, size = 64): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const r = size * 0.5;
  const g = ctx.createRadialGradient(r, r, 0, r, r, r);
  g.addColorStop(0, inner);
  g.addColorStop(0.45, mid);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSpaceShipTextures(
  quality: GraphicsQualityTier,
  maxAnisotropy: number
): SpaceShipTextureAtlas {
  const mapSize = quality === 'ultra' ? 1024 : quality === 'low' ? 256 : 512;
  const wall = buildWallPanelMaps(mapSize, maxAnisotropy);
  const floor = buildFloorDeckMaps(mapSize, maxAnisotropy);
  const hazardAlbedo = buildHazardTexture(maxAnisotropy);
  const ventAlbedo = buildVentTexture(maxAnisotropy);
  const skyboxTexture = buildDeepSpaceSkyboxTexture(
    quality === 'ultra' ? 2048 : quality === 'low' ? 1024 : 1536,
    quality === 'ultra' ? 1024 : quality === 'low' ? 512 : 768
  );
  const particleSoft = buildSoftRadialTexture('rgba(255,255,255,0.95)', 'rgba(186,230,253,0.3)', 64);
  const contactShadow = buildSoftRadialTexture('rgba(0,0,0,0.65)', 'rgba(0,0,0,0.22)', 128);

  const makeScreen = () => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 160;
    const ctx = c.getContext('2d')!;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return { c, ctx, tex };
  };

  const radar = makeScreen();
  const reactor = makeScreen();
  const security = makeScreen();
  const medbay = makeScreen();

  const signCache = new Map<string, THREE.CanvasTexture>();
  const getRoomSignTexture = (title: string, accentHex: string): THREE.CanvasTexture => {
    const key = `${title}_${accentHex}`;
    const existing = signCache.get(key);
    if (existing) return existing;

    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#07101E';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 496, 112);
    ctx.fillStyle = accentHex;
    ctx.fillRect(16, 16, 14, 96);
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '900 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title.toUpperCase(), 264, 66);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    signCache.set(key, tex);
    return tex;
  };

  const updateAnimatedScreens = (elapsedSec: number, sabotageActive: boolean) => {
    // 1. Navigation Radar Screen
    {
      const { ctx, tex } = radar;
      ctx.fillStyle = sabotageActive ? '#22060B' : '#051526';
      ctx.fillRect(0, 0, 256, 160);
      const cx = 80;
      const cy = 80;
      ctx.strokeStyle = sabotageActive ? '#EF4444' : '#06B6D4';
      ctx.lineWidth = 1.5;
      for (const rad of [20, 40, 60]) {
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.stroke();
      }
      const sweep = (elapsedSec * 1.9) % (Math.PI * 2);
      ctx.strokeStyle = sabotageActive ? '#FCA5A5' : '#67E8F9';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(sweep) * 60, cy + Math.sin(sweep) * 60);
      ctx.stroke();

      ctx.fillStyle = '#E0F2FE';
      ctx.font = '800 13px monospace';
      ctx.fillText('ORION-IX HELM', 148, 34);
      ctx.fillStyle = sabotageActive ? '#F87171' : '#38BDF8';
      ctx.fillText(sabotageActive ? 'ALERT: CRITICAL' : 'ORBIT: NOMINAL', 148, 62);
      ctx.fillStyle = '#94A3B8';
      ctx.fillText(`HDG ${(Math.floor(elapsedSec * 12) % 360).toString().padStart(3, '0')}`, 148, 92);
      tex.needsUpdate = true;
    }

    // 2. Reactor Telemetry Wave
    {
      const { ctx, tex } = reactor;
      ctx.fillStyle = sabotageActive ? '#26080B' : '#061422';
      ctx.fillRect(0, 0, 256, 160);
      ctx.strokeStyle = sabotageActive ? '#EF4444' : '#22D3EE';
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let x = 14; x < 242; x += 4) {
        const y = 84 + Math.sin(x * 0.08 + elapsedSec * (sabotageActive ? 14 : 5)) * (sabotageActive ? 34 : 22);
        if (x === 14) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '800 14px monospace';
      ctx.fillText(sabotageActive ? 'CORE OVERLOAD!!' : 'FUSION CORE 98.4%', 18, 28);
      tex.needsUpdate = true;
    }

    // 3. Security 4-Quad Monitor
    {
      const { ctx, tex } = security;
      ctx.fillStyle = '#060E1A';
      ctx.fillRect(0, 0, 256, 160);
      const cams = ['CAM 01 CAFE', 'CAM 02 BRIDGE', 'CAM 03 CORE', 'CAM 04 LOCK'];
      for (let i = 0; i < 4; i++) {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const x = col * 128 + 4;
        const y = row * 80 + 4;
        ctx.fillStyle = '#0D1E32';
        ctx.fillRect(x, y, 120, 72);
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x, y, 120, 72);
        const sy = y + ((elapsedSec * 28 + i * 19) % 68);
        ctx.fillStyle = 'rgba(56,189,248,0.22)';
        ctx.fillRect(x + 2, sy, 116, 4);
        ctx.fillStyle = '#E2E8F0';
        ctx.font = '700 10px monospace';
        ctx.fillText(cams[i], x + 8, y + 16);
        if (Math.floor(elapsedSec * 2 + i) % 2 === 0) {
          ctx.fillStyle = '#EF4444';
          ctx.fillRect(x + 104, y + 8, 8, 8);
        }
      }
      tex.needsUpdate = true;
    }

    // 4. Medbay Bio-Scanner ECG
    {
      const { ctx, tex } = medbay;
      ctx.fillStyle = '#041A18';
      ctx.fillRect(0, 0, 256, 160);
      ctx.strokeStyle = '#10B981';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let x = 12; x < 244; x += 4) {
        const phase = ((x + elapsedSec * 70) % 72) / 72;
        let spike = 0;
        if (phase > 0.42 && phase < 0.48) spike = -36;
        else if (phase >= 0.48 && phase < 0.54) spike = 24;
        const y = 92 + spike;
        if (x === 12) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.fillStyle = '#6EE7B7';
      ctx.font = '800 14px monospace';
      ctx.fillText('MEDBAY BIO-SCAN', 16, 28);
      ctx.fillStyle = '#A7F3D0';
      ctx.fillText('O2 SAT: 99.1%  HR: 72', 16, 144);
      tex.needsUpdate = true;
    }
  };

  updateAnimatedScreens(0, false);

  return {
    wallAlbedo: wall.albedo,
    wallNormal: wall.normal,
    wallRoughness: wall.roughness,
    floorAlbedo: floor.albedo,
    floorNormal: floor.normal,
    floorRoughness: floor.roughness,
    hazardAlbedo,
    ventAlbedo,
    skyboxTexture,
    particleSoft,
    contactShadow,
    screenRadar: radar.tex,
    screenReactor: reactor.tex,
    screenSecurity: security.tex,
    screenMedbay: medbay.tex,
    getRoomSignTexture,
    updateAnimatedScreens,
    dispose: () => {
      wall.albedo.dispose();
      wall.normal.dispose();
      wall.roughness.dispose();
      floor.albedo.dispose();
      floor.normal.dispose();
      floor.roughness.dispose();
      hazardAlbedo.dispose();
      ventAlbedo.dispose();
      skyboxTexture.dispose();
      particleSoft.dispose();
      contactShadow.dispose();
      radar.tex.dispose();
      reactor.tex.dispose();
      security.tex.dispose();
      medbay.tex.dispose();
      for (const tex of signCache.values()) {
        tex.dispose();
      }
      signCache.clear();
    },
  };
}
