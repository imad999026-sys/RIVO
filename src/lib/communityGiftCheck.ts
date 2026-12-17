import { COMMUNITY_GIFT_CONFIG } from '../config/communityGiftsConfig';

export interface ClientPreviewValidationResult {
  ok: boolean;
  error?: string;
  tip?: string;
  width?: number;
  height?: number;
  sizeBytes: number;
  mimeType: string;
  cornersTransparent?: boolean;
  cornerAlphas?: [number, number, number, number];
  transparentPct?: number;
  objectUrl?: string;
}

export interface ClientAnimationValidationResult {
  ok: boolean;
  error?: string;
  tip?: string;
  width?: number;
  height?: number;
  sizeBytes: number;
  mimeType: string;
  durationSec?: number;
  fps?: number;
  cornersTransparent?: boolean;
  transparentPct?: number;
  kind?: 'webm' | 'apng' | 'webp';
  objectUrl?: string;
}

function readHeaderBytes(file: File, maxBytes = 65536): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const slice = file.slice(0, Math.min(file.size, maxBytes));
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(new Error('Could not read file header.'));
    reader.readAsArrayBuffer(slice);
  });
}

function readAllBytes(file: File): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(new Error('Could not read file contents.'));
    reader.readAsArrayBuffer(file);
  });
}

function ascii(bytes: Uint8Array, start: number, len: number): string {
  let out = '';
  for (let i = start; i < start + len && i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function sniffMagic(bytes: Uint8Array): 'png' | 'webp' | 'webm' | 'gif' | 'svg' | 'unknown' {
  if (bytes.length < 12) return 'unknown';
  const head6 = ascii(bytes, 0, 6);
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return 'gif';
  const sniff = ascii(bytes, 0, Math.min(256, bytes.length)).trimStart().toLowerCase();
  if (sniff.startsWith('<svg') || (sniff.startsWith('<?xml') && sniff.includes('<svg'))) {
    return 'svg';
  }
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    return 'webp';
  }
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return 'webm';
  }
  return 'unknown';
}

function analyzeCanvasAlpha(
  canvas: HTMLCanvasElement
): { cornersTransparent: boolean; cornerAlphas: [number, number, number, number]; transparentPct: number } {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Browser canvas 2D context unavailable.');
  }
  const w = canvas.width;
  const h = canvas.height;
  const data = ctx.getImageData(0, 0, w, h).data;
  const alphaAt = (x: number, y: number) => data[(y * w + x) * 4 + 3];
  const tl = alphaAt(0, 0);
  const tr = alphaAt(w - 1, 0);
  const bl = alphaAt(0, h - 1);
  const br = alphaAt(w - 1, h - 1);
  const maxCorner = COMMUNITY_GIFT_CONFIG.transparency.maxCornerAlpha;
  const cornersTransparent = tl < maxCorner && tr < maxCorner && bl < maxCorner && br < maxCorner;

  let transparentCount = 0;
  const totalPixels = w * h;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < maxCorner) transparentCount += 1;
  }
  const transparentPct = Math.round((transparentCount / totalPixels) * 1000) / 10;
  return {
    cornersTransparent,
    cornerAlphas: [tl, tr, bl, br],
    transparentPct,
  };
}

function inspectApngClient(bytes: Uint8Array): { isAnimated: boolean; frameCount: number; durationSec: number; fps: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  let frameCount = 1;
  let isAnimated = false;
  let totalSec = 0;

  while (offset + 12 <= bytes.length) {
    const len = view.getUint32(offset, false);
    const type = ascii(bytes, offset + 4, 4);
    const dataStart = offset + 8;
    if (dataStart + len > bytes.length) break;
    if (type === 'acTL' && len >= 8) {
      frameCount = view.getUint32(dataStart, false);
      if (frameCount > 1) isAnimated = true;
    } else if (type === 'fcTL' && len >= 26) {
      const num = view.getUint16(dataStart + 20, false);
      let den = view.getUint16(dataStart + 22, false);
      if (den === 0) den = 100;
      totalSec += num === 0 ? 0.01 : num / den;
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + len;
  }

  return {
    isAnimated,
    frameCount,
    durationSec: Math.round(totalSec * 100) / 100,
    fps: totalSec > 0 ? Math.round((frameCount / totalSec) * 10) / 10 : 0,
  };
}

function inspectWebpClient(bytes: Uint8Array): { isAnimated: boolean; frameCount: number; durationSec: number; fps: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag0 = ascii(bytes, 12, 4);
  if (tag0 !== 'VP8X') {
    return { isAnimated: false, frameCount: 1, durationSec: 0, fps: 0 };
  }
  const flags = bytes[20];
  let isAnimated = Boolean(flags & 0x02);
  let frameCount = 0;
  let totalMs = 0;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const tag = ascii(bytes, offset, 4);
    const size = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    if (tag === 'ANMF' && dataStart + 16 <= bytes.length) {
      frameCount += 1;
      const ms = bytes[dataStart + 12] | (bytes[dataStart + 13] << 8) | (bytes[dataStart + 14] << 16);
      totalMs += Math.max(10, ms);
    }
    offset += 8 + size + (size % 2);
  }
  if (frameCount > 1) isAnimated = true;
  const durationSec = Math.round((totalMs / 1000) * 100) / 100;
  return {
    isAnimated,
    frameCount: Math.max(1, frameCount),
    durationSec,
    fps: durationSec > 0 && frameCount > 0 ? Math.round((frameCount / durationSec) * 10) / 10 : 0,
  };
}

/**
 * Browser-side preview image validator:
 * - Only PNG or WebP (rejects GIF, SVG, JPEG, etc.)
 * - Max 1 MB, 64..1024px
 * - Decodes onto canvas -> verifies all 4 corners have alpha < 10 and >= 15% pixels are transparent
 */
export async function validateCommunityPreviewImage(
  file: File
): Promise<ClientPreviewValidationResult> {
  const mime = (file.type || '').toLowerCase();
  const nameLower = (file.name || '').toLowerCase();

  if (mime.includes('gif') || nameLower.endsWith('.gif') || mime.includes('svg') || nameLower.endsWith('.svg')) {
    return {
      ok: false,
      sizeBytes: file.size,
      mimeType: mime,
      error: 'GIF and SVG files are not allowed.',
      tip: 'Export your artwork as a transparent PNG or WebP image (max 1 MB, up to 1024×1024px).',
    };
  }

  if (!COMMUNITY_GIFT_CONFIG.previewImage.allowedMimes.includes(mime)) {
    return {
      ok: false,
      sizeBytes: file.size,
      mimeType: mime,
      error: 'Only PNG or WebP images with transparency are accepted.',
      tip: 'Save your gift icon as PNG-24/RGBA or transparent WebP.',
    };
  }

  if (file.size > COMMUNITY_GIFT_CONFIG.previewImage.maxBytes) {
    return {
      ok: false,
      sizeBytes: file.size,
      mimeType: mime,
      error: `Image is ${(file.size / (1024 * 1024)).toFixed(2)} MB (maximum is 1 MB).`,
      tip: 'Resize to 512×512px or export as lossless/compressed WebP to stay under 1 MB.',
    };
  }

  const head = await readHeaderBytes(file, 4096);
  const magic = sniffMagic(head);
  if (magic !== 'png' && magic !== 'webp') {
    return {
      ok: false,
      sizeBytes: file.size,
      mimeType: mime,
      error: 'File content is not a valid PNG or WebP image.',
      tip: 'Re-export the image cleanly from your design editor instead of renaming a JPG/GIF.',
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image.'));
      el.src = objectUrl;
    });

    const width = img.naturalWidth;
    const height = img.naturalHeight;
    if (
      width < COMMUNITY_GIFT_CONFIG.previewImage.minDimension ||
      height < COMMUNITY_GIFT_CONFIG.previewImage.minDimension ||
      width > COMMUNITY_GIFT_CONFIG.previewImage.maxDimension ||
      height > COMMUNITY_GIFT_CONFIG.previewImage.maxDimension
    ) {
      URL.revokeObjectURL(objectUrl);
      return {
        ok: false,
        sizeBytes: file.size,
        mimeType: mime,
        width,
        height,
        error: `Image dimensions (${width}×${height}) must be between 64×64 and 1024×1024px.`,
        tip: 'Resize your canvas to 512×512px or 1024×1024px.',
      };
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D unavailable.');
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const alpha = analyzeCanvasAlpha(canvas);
    if (!alpha.cornersTransparent) {
      URL.revokeObjectURL(objectUrl);
      return {
        ok: false,
        sizeBytes: file.size,
        mimeType: mime,
        width,
        height,
        ...alpha,
        error: 'Background is not transparent: all four corners must be clear (alpha under 10).',
        tip: 'Remove the solid white/colored background in your editor and export with transparency enabled.',
      };
    }
    if (alpha.transparentPct < COMMUNITY_GIFT_CONFIG.transparency.minTransparentPct) {
      URL.revokeObjectURL(objectUrl);
      return {
        ok: false,
        sizeBytes: file.size,
        mimeType: mime,
        width,
        height,
        ...alpha,
        error: `Only ${alpha.transparentPct}% of pixels are transparent (at least ${COMMUNITY_GIFT_CONFIG.transparency.minTransparentPct}% required).`,
        tip: 'Leave clear transparent space around the edges of your gift so it floats naturally in voice rooms.',
      };
    }

    return {
      ok: true,
      width,
      height,
      sizeBytes: file.size,
      mimeType: magic === 'webp' ? 'image/webp' : 'image/png',
      ...alpha,
      objectUrl,
    };
  } catch (err: any) {
    URL.revokeObjectURL(objectUrl);
    return {
      ok: false,
      sizeBytes: file.size,
      mimeType: mime,
      error: err?.message || 'Could not inspect preview image.',
    };
  }
}

/**
 * Browser-side optional animation validator:
 * - Animated WebP, APNG, or WebM (VP9 with alpha) ONLY. Rejects GIF, SVG, MP4, etc.
 * - Max 3 MB, max 5 seconds, max 720x720, max 30 fps.
 * - Decodes first, middle, and last frames onto canvas and verifies 4 corners < 10 alpha & >= 15% transparent pixels.
 */
export async function validateCommunityAnimation(
  file: File
): Promise<ClientAnimationValidationResult> {
  const mime = (file.type || '').toLowerCase();
  const nameLower = (file.name || '').toLowerCase();

  if (mime.includes('gif') || nameLower.endsWith('.gif') || mime.includes('svg') || nameLower.endsWith('.svg')) {
    return {
      ok: false,
      sizeBytes: file.size,
      mimeType: mime,
      error: 'GIF and SVG animations are not allowed.',
      tip: 'Use animated WebP, APNG, or WebM (VP9 with alpha) up to 3 MB, 5s, 720×720px, 30 fps.',
    };
  }

  if (file.size > COMMUNITY_GIFT_CONFIG.animation.maxBytes) {
    return {
      ok: false,
      sizeBytes: file.size,
      mimeType: mime,
      error: `Animation is ${(file.size / (1024 * 1024)).toFixed(2)} MB (strict maximum is 3 MB).`,
      tip: 'Lower resolution to 512×512px or 24 fps to fit under 3 MB.',
    };
  }

  const allBytes = await readAllBytes(file);
  const magic = sniffMagic(allBytes);

  if (magic === 'gif' || magic === 'svg') {
    return {
      ok: false,
      sizeBytes: file.size,
      mimeType: mime,
      error: 'GIF and SVG files are not allowed.',
      tip: 'Export as animated WebP, APNG, or WebM (VP9 with alpha).',
    };
  }

  const objectUrl = URL.createObjectURL(file);

  if (magic === 'webm') {
    try {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.src = objectUrl;

      await new Promise<void>((resolve, reject) => {
        video.onloadeddata = () => resolve();
        video.onerror = () => reject(new Error('Could not decode WebM video. Make sure it uses VP9 with alpha.'));
      });

      const width = video.videoWidth;
      const height = video.videoHeight;
      const durationSec = Math.round((video.duration || 0) * 100) / 100;

      if (
        width < COMMUNITY_GIFT_CONFIG.animation.minDimension ||
        height < COMMUNITY_GIFT_CONFIG.animation.minDimension ||
        width > COMMUNITY_GIFT_CONFIG.animation.maxDimension ||
        height > COMMUNITY_GIFT_CONFIG.animation.maxDimension
      ) {
        URL.revokeObjectURL(objectUrl);
        return {
          ok: false,
          sizeBytes: file.size,
          mimeType: 'video/webm',
          width,
          height,
          error: `WebM dimensions (${width}×${height}) must be between 64×64 and 720×720px.`,
          tip: 'Export your animation at 512×512px or up to 720×720px.',
        };
      }

      if (!Number.isFinite(durationSec) || durationSec <= 0 || durationSec > COMMUNITY_GIFT_CONFIG.animation.maxDurationSec + 0.1) {
        URL.revokeObjectURL(objectUrl);
        return {
          ok: false,
          sizeBytes: file.size,
          mimeType: 'video/webm',
          durationSec,
          error: `Animation is ${durationSec}s long (maximum is 5 seconds).`,
          tip: 'Trim your loop to 5 seconds or less.',
        };
      }

      // Sample first, middle, and last frames onto canvas to verify real alpha transparency
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Canvas 2D unavailable.');

      const seekTimes = [
        Math.min(0.05, durationSec * 0.1),
        durationSec * 0.5,
        Math.max(0, durationSec - 0.12),
      ];

      let minTransparentPct = 100;
      let allCornersClear = true;

      for (const t of seekTimes) {
        await new Promise<void>((resolve) => {
          const onSeeked = () => {
            video.removeEventListener('seeked', onSeeked);
            resolve();
          };
          video.addEventListener('seeked', onSeeked);
          video.currentTime = Math.max(0, Math.min(durationSec, t));
        });
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(video, 0, 0, width, height);
        const res = analyzeCanvasAlpha(canvas);
        if (!res.cornersTransparent) allCornersClear = false;
        if (res.transparentPct < minTransparentPct) minTransparentPct = res.transparentPct;
      }

      if (!allCornersClear) {
        URL.revokeObjectURL(objectUrl);
        return {
          ok: false,
          sizeBytes: file.size,
          mimeType: 'video/webm',
          width,
          height,
          durationSec,
          error: 'WebM animation must have a transparent background (corners are opaque on one or more frames).',
          tip: 'Export as WebM VP9 with yuva420p alpha channel enabled so all four corners stay transparent.',
        };
      }
      if (minTransparentPct < COMMUNITY_GIFT_CONFIG.transparency.minTransparentPct) {
        URL.revokeObjectURL(objectUrl);
        return {
          ok: false,
          sizeBytes: file.size,
          mimeType: 'video/webm',
          width,
          height,
          durationSec,
          error: `Animation frame is only ${minTransparentPct}% transparent (at least 15% required).`,
          tip: 'Leave transparent margin around your animated artwork so it floats cleanly over rooms.',
        };
      }

      return {
        ok: true,
        kind: 'webm',
        width,
        height,
        sizeBytes: file.size,
        mimeType: 'video/webm',
        durationSec,
        cornersTransparent: true,
        transparentPct: minTransparentPct,
        objectUrl,
      };
    } catch (err: any) {
      URL.revokeObjectURL(objectUrl);
      return {
        ok: false,
        sizeBytes: file.size,
        mimeType: 'video/webm',
        error: err?.message || 'Could not validate WebM animation.',
        tip: 'Ensure the file is a valid VP9 WebM video with alpha transparency.',
      };
    }
  }

  if (magic === 'png' || magic === 'webp') {
    const info = magic === 'png' ? inspectApngClient(allBytes) : inspectWebpClient(allBytes);
    if (!info.isAnimated) {
      URL.revokeObjectURL(objectUrl);
      return {
        ok: false,
        sizeBytes: file.size,
        mimeType: mime,
        error: 'This file is a static image, not an animation.',
        tip: 'Upload an animated WebP, APNG, or WebM (VP9 with alpha) here, or leave Animation empty.',
      };
    }
    if (info.durationSec <= 0 || info.durationSec > COMMUNITY_GIFT_CONFIG.animation.maxDurationSec + 0.1) {
      URL.revokeObjectURL(objectUrl);
      return {
        ok: false,
        sizeBytes: file.size,
        mimeType: mime,
        durationSec: info.durationSec,
        error: `Animation duration (${info.durationSec}s) exceeds the 5-second limit.`,
        tip: 'Keep animations to 5 seconds or shorter.',
      };
    }
    if (info.fps > COMMUNITY_GIFT_CONFIG.animation.maxFps + 0.5) {
      URL.revokeObjectURL(objectUrl);
      return {
        ok: false,
        sizeBytes: file.size,
        mimeType: mime,
        fps: info.fps,
        error: `Animation frame rate (${info.fps} fps) exceeds the 30 fps maximum.`,
        tip: 'Export at 24 or 30 fps.',
      };
    }

    try {
      let width = 0;
      let height = 0;
      let minTransparentPct = 100;
      let allCornersClear = true;

      // Use WebCodecs ImageDecoder when available to decode first, middle, and last frames accurately
      const ImageDecoderCtor = (window as any).ImageDecoder;
      if (typeof ImageDecoderCtor === 'function') {
        const decoder = new ImageDecoderCtor({
          data: allBytes,
          type: magic === 'png' ? 'image/png' : 'image/webp',
        });
        await decoder.tracks.ready;
        const track = decoder.tracks.selectedTrack;
        const count = Math.max(1, track?.frameCount || info.frameCount);
        const indices = Array.from(new Set([0, Math.floor(count / 2), count - 1]));
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('Canvas 2D unavailable.');

        for (const frameIndex of indices) {
          const decoded = await decoder.decode({ frameIndex });
          const frame = decoded.image;
          width = frame.displayWidth || frame.codedWidth;
          height = frame.displayHeight || frame.codedHeight;
          canvas.width = width;
          canvas.height = height;
          ctx.clearRect(0, 0, width, height);
          ctx.drawImage(frame, 0, 0, width, height);
          frame.close();
          const res = analyzeCanvasAlpha(canvas);
          if (!res.cornersTransparent) allCornersClear = false;
          if (res.transparentPct < minTransparentPct) minTransparentPct = res.transparentPct;
        }
        decoder.close?.();
      } else {
        // Fallback: decode primary frame via <img> (server still verifies first, middle, last frames!)
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Could not decode animated image.'));
          el.src = objectUrl;
        });
        width = img.naturalWidth;
        height = img.naturalHeight;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('Canvas 2D unavailable.');
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const res = analyzeCanvasAlpha(canvas);
        allCornersClear = res.cornersTransparent;
        minTransparentPct = res.transparentPct;
      }

      if (
        width < COMMUNITY_GIFT_CONFIG.animation.minDimension ||
        height < COMMUNITY_GIFT_CONFIG.animation.minDimension ||
        width > COMMUNITY_GIFT_CONFIG.animation.maxDimension ||
        height > COMMUNITY_GIFT_CONFIG.animation.maxDimension
      ) {
        URL.revokeObjectURL(objectUrl);
        return {
          ok: false,
          sizeBytes: file.size,
          mimeType: mime,
          width,
          height,
          error: `Animation dimensions (${width}×${height}) must be between 64×64 and 720×720px.`,
          tip: 'Resize animation frames to 720×720px or smaller.',
        };
      }

      if (!allCornersClear) {
        URL.revokeObjectURL(objectUrl);
        return {
          ok: false,
          sizeBytes: file.size,
          mimeType: mime,
          width,
          height,
          error: 'All four corners of the animation must be transparent (alpha under 10).',
          tip: 'Remove any solid background from every frame of your animation.',
        };
      }

      if (minTransparentPct < COMMUNITY_GIFT_CONFIG.transparency.minTransparentPct) {
        URL.revokeObjectURL(objectUrl);
        return {
          ok: false,
          sizeBytes: file.size,
          mimeType: mime,
          width,
          height,
          error: `Animation transparency is ${minTransparentPct}% (at least 15% required).`,
          tip: 'Keep transparent space around your animated artwork so it floats cleanly.',
        };
      }

      return {
        ok: true,
        kind: magic === 'png' ? 'apng' : 'webp',
        width,
        height,
        sizeBytes: file.size,
        mimeType: magic === 'png' ? 'image/apng' : 'image/webp',
        durationSec: info.durationSec,
        fps: info.fps,
        cornersTransparent: true,
        transparentPct: minTransparentPct,
        objectUrl,
      };
    } catch (err: any) {
      URL.revokeObjectURL(objectUrl);
      return {
        ok: false,
        sizeBytes: file.size,
        mimeType: mime,
        error: err?.message || 'Could not inspect animated image.',
      };
    }
  }

  URL.revokeObjectURL(objectUrl);
  return {
    ok: false,
    sizeBytes: file.size,
    mimeType: mime,
    error: 'Unsupported animation format.',
    tip: 'Only animated WebP, APNG, or WebM (VP9 with alpha) are allowed. No GIF, SVG, or MP4.',
  };
}
