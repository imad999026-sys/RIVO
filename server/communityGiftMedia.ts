import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { COMMUNITY_GIFT_CONFIG } from '../src/config/communityGiftsConfig.ts';
import type { CommunityGiftAutoChecks } from '../src/types/rivo.ts';
import { moderateProfileImage, type DecodedUploadImage } from './imageModeration.ts';
import { getWritableDataDir } from './runtimePaths.ts';

const execFileAsync = promisify(execFile);

const STAGING_DIR = getWritableDataDir('community-gift-staging');
const GIFT_MEDIA_DIR = getWritableDataDir('gift-media');

// Ephemeral fallback secret for dev preview when UPLOAD_SIGNING_SECRET is not configured
const UPLOAD_SIGNING_KEY =
  process.env.UPLOAD_SIGNING_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

export type CommunityUploadKind = 'preview' | 'animation';

interface SignedUploadTicket {
  uploadId: string;
  uid: string;
  kind: CommunityUploadKind;
  expectedMime: string;
  maxBytes: number;
  expiresAtMs: number;
  used: boolean;
  stagedFilePath?: string;
  stagedSizeBytes?: number;
  stagedAtMs?: number;
}

const uploadTickets = new Map<string, SignedUploadTicket>();

function ensureDirectories() {
  if (!fs.existsSync(STAGING_DIR)) {
    fs.mkdirSync(STAGING_DIR, { recursive: true });
  }
  if (!fs.existsSync(GIFT_MEDIA_DIR)) {
    fs.mkdirSync(GIFT_MEDIA_DIR, { recursive: true });
  }
}

function pruneExpiredTickets() {
  const now = Date.now();
  for (const [id, ticket] of uploadTickets.entries()) {
    // Give staged files 20 minutes after upload to be claimed by submit
    const cutoff = ticket.stagedAtMs ? ticket.stagedAtMs + 20 * 60_000 : ticket.expiresAtMs + 60_000;
    if (now > cutoff) {
      if (ticket.stagedFilePath) {
        safeUnlink(ticket.stagedFilePath, STAGING_DIR);
      }
      uploadTickets.delete(id);
    }
  }
}

function safeUnlink(filePath: string, expectedBaseDir: string) {
  try {
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(expectedBaseDir + path.sep)) return;
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // non-fatal cleanup
  }
}

function signPayload(payloadB64: string): string {
  return crypto
    .createHmac('sha256', UPLOAD_SIGNING_KEY)
    .update(payloadB64)
    .digest('base64url');
}

/**
 * Generates a short-lived HMAC-signed access token so ONLY the creator and authenticated admins
 * can preview unapproved community gift media in <img> / <video> elements.
 */
export function signCommunityMediaAccessToken(assetId: string, ttlMs = 30 * 60_000): string {
  const clean = path.basename(String(assetId || '').trim());
  const payload = { assetId: clean, exp: Date.now() + ttlMs };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${payloadB64}.${signPayload(payloadB64)}`;
}

export function verifyCommunityMediaAccessToken(assetId: string, token: string): boolean {
  const raw = String(token || '').trim();
  const dotIdx = raw.lastIndexOf('.');
  if (dotIdx <= 0) return false;
  const payloadB64 = raw.slice(0, dotIdx);
  const providedSig = raw.slice(dotIdx + 1);
  const expectedSig = signPayload(payloadB64);
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed || parsed.assetId !== path.basename(String(assetId || '').trim())) return false;
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return false;
    return true;
  } catch {
    return false;
  }
}

export function appendMediaAccessTokenToUrl(url?: string | null): string | null {
  if (!url) return null;
  const match = String(url).match(/^\/api\/media\/gift\/([^/?#]+)$/);
  if (!match) return url;
  const assetId = match[1];
  const token = signCommunityMediaAccessToken(assetId);
  return `${url}?access=${encodeURIComponent(token)}`;
}


/**
 * Issues a short-lived, single-use HMAC-signed upload URL scoped to one user and one file kind.
 */
export function issueSignedCommunityUploadUrl(params: {
  uid: string;
  kind: CommunityUploadKind;
  contentType: string;
  sizeBytes?: number;
}): {
  uploadId: string;
  uploadUrl: string;
  maxBytes: number;
  expiresAt: string;
} {
  pruneExpiredTickets();
  ensureDirectories();

  const kind: CommunityUploadKind = params.kind === 'animation' ? 'animation' : 'preview';
  const cleanMime = String(params.contentType || '').trim().toLowerCase();

  // Immediately reject disallowed types such as GIF or SVG
  if (cleanMime.includes('gif') || cleanMime.includes('svg')) {
    throw new Error('GIF and SVG files are not allowed. Use transparent PNG/WebP (or APNG/animated WebP/VP9 WebM with alpha for animations).');
  }

  const allowedMimes =
    kind === 'preview'
      ? COMMUNITY_GIFT_CONFIG.previewImage.allowedMimes
      : COMMUNITY_GIFT_CONFIG.animation.allowedMimes;
  if (!allowedMimes.includes(cleanMime)) {
    throw new Error(
      kind === 'preview'
        ? 'Preview image must be a transparent PNG or WebP file.'
        : 'Animation must be an animated WebP, APNG, or WebM (VP9 with alpha) file.'
    );
  }

  const maxBytes =
    kind === 'preview'
      ? COMMUNITY_GIFT_CONFIG.previewImage.maxBytes
      : COMMUNITY_GIFT_CONFIG.animation.maxBytes;

  if (typeof params.sizeBytes === 'number' && Number.isFinite(params.sizeBytes)) {
    if (params.sizeBytes <= 0 || params.sizeBytes > maxBytes) {
      const limitLabel = kind === 'preview' ? '1 MB' : '3 MB';
      throw new Error(`File exceeds the strict ${limitLabel} maximum size limit.`);
    }
  }

  const uploadId = `cgu_${crypto.randomBytes(12).toString('hex')}`;
  const expiresAtMs = Date.now() + COMMUNITY_GIFT_CONFIG.limits.signedUploadTtlMs;

  const payload = {
    uploadId,
    uid: params.uid,
    kind,
    maxBytes,
    exp: expiresAtMs,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signPayload(payloadB64);
  const token = `${payloadB64}.${sig}`;

  uploadTickets.set(uploadId, {
    uploadId,
    uid: params.uid,
    kind,
    expectedMime: cleanMime,
    maxBytes,
    expiresAtMs,
    used: false,
  });

  return {
    uploadId,
    uploadUrl: `/api/gifts/community/upload/${encodeURIComponent(token)}`,
    maxBytes,
    expiresAt: new Date(expiresAtMs).toISOString(),
  };
}

/**
 * Verifies the HMAC signature, expiry, single-use state, and authenticated owner of a signed upload URL,
 * then writes the uploaded raw binary to confined staging storage.
 */
export function acceptSignedCommunityUpload(params: {
  token: string;
  requesterUid: string;
  buffer: Buffer;
}): { uploadId: string; kind: CommunityUploadKind; sizeBytes: number } {
  pruneExpiredTickets();
  ensureDirectories();

  const raw = String(params.token || '').trim();
  const dotIdx = raw.lastIndexOf('.');
  if (dotIdx <= 0) {
    throw new Error('Invalid signed upload token.');
  }
  const payloadB64 = raw.slice(0, dotIdx);
  const providedSig = raw.slice(dotIdx + 1);
  const expectedSig = signPayload(payloadB64);

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new Error('Signed upload URL signature verification failed.');
  }

  let parsed: { uploadId: string; uid: string; kind: CommunityUploadKind; maxBytes: number; exp: number };
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    throw new Error('Malformed signed upload payload.');
  }

  if (!parsed || typeof parsed.uploadId !== 'string' || parsed.uid !== params.requesterUid) {
    throw new Error('Signed upload URL does not belong to your account.');
  }
  if (Date.now() > parsed.exp) {
    throw new Error('Signed upload URL has expired. Please retry upload.');
  }

  const ticket = uploadTickets.get(parsed.uploadId);
  if (!ticket || ticket.uid !== params.requesterUid) {
    throw new Error('Upload session not found or expired.');
  }
  if (ticket.used) {
    throw new Error('This signed upload URL has already been used.');
  }

  if (!Buffer.isBuffer(params.buffer) || params.buffer.length < 16) {
    throw new Error('Uploaded file is empty or corrupted.');
  }
  if (params.buffer.length > ticket.maxBytes) {
    const limitLabel = ticket.kind === 'preview' ? '1 MB' : '3 MB';
    throw new Error(`Uploaded file exceeds the strict ${limitLabel} size limit.`);
  }

  // Write to confined staging path with randomized name
  const stagedName = `stg_${ticket.uploadId}.bin`;
  const resolved = path.resolve(STAGING_DIR, stagedName);
  if (!resolved.startsWith(STAGING_DIR + path.sep)) {
    throw new Error('Invalid staging file path.');
  }
  const tmp = `${resolved}.tmp`;
  fs.writeFileSync(tmp, params.buffer);
  fs.renameSync(tmp, resolved);

  ticket.used = true;
  ticket.stagedFilePath = resolved;
  ticket.stagedSizeBytes = params.buffer.length;
  ticket.stagedAtMs = Date.now();

  return {
    uploadId: ticket.uploadId,
    kind: ticket.kind,
    sizeBytes: params.buffer.length,
  };
}

export function consumeStagedCommunityUpload(
  uploadId: string,
  requesterUid: string,
  expectedKind: CommunityUploadKind
): { filePath: string; buffer: Buffer; sizeBytes: number } {
  const cleanId = String(uploadId || '').trim();
  const ticket = uploadTickets.get(cleanId);
  if (!ticket || ticket.uid !== requesterUid || ticket.kind !== expectedKind || !ticket.stagedFilePath) {
    throw new Error(
      expectedKind === 'preview'
        ? 'Preview image upload not found or expired. Please upload again.'
        : 'Animation upload not found or expired. Please upload again.'
    );
  }
  const resolved = path.resolve(ticket.stagedFilePath);
  if (!resolved.startsWith(STAGING_DIR + path.sep) || !fs.existsSync(resolved)) {
    uploadTickets.delete(cleanId);
    throw new Error('Uploaded file is no longer available in staging. Please upload again.');
  }
  const buffer = fs.readFileSync(resolved);
  uploadTickets.delete(cleanId);
  return { filePath: resolved, buffer, sizeBytes: buffer.length };
}

export function cleanupStagedFile(filePath?: string | null) {
  if (filePath) safeUnlink(filePath, STAGING_DIR);
}

// ============================================================================
// REAL BINARY SIGNATURE & CONTAINER INSPECTORS
// ============================================================================

function detectMagicType(buffer: Buffer): 'png' | 'webp' | 'webm' | 'gif' | 'svg' | 'unknown' {
  if (buffer.length < 12) return 'unknown';

  // GIF87a / GIF89a
  const head6 = buffer.subarray(0, 6).toString('ascii');
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return 'gif';

  // SVG / XML text sniff
  const sniff = buffer.subarray(0, Math.min(256, buffer.length)).toString('utf8').trimStart().toLowerCase();
  if (sniff.startsWith('<svg') || (sniff.startsWith('<?xml') && sniff.includes('<svg'))) {
    return 'svg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }

  // WebM (EBML): 1A 45 DF A3
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return 'webm';
  }

  return 'unknown';
}

function inspectApngChunks(buffer: Buffer): {
  isAnimated: boolean;
  width: number;
  height: number;
  frameCount: number;
  durationSec: number;
  fps: number;
  hasAlpha: boolean;
} {
  if (buffer.length < 33 || buffer.subarray(12, 16).toString('ascii') !== 'IHDR') {
    throw new Error('Corrupted PNG/APNG file.');
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const colorType = buffer[25];
  let hasAlpha = colorType === 4 || colorType === 6;

  let frameCount = 1;
  let isAnimated = false;
  let totalDurationSec = 0;
  let offset = 8;

  while (offset + 12 <= buffer.length) {
    const chunkLen = buffer.readUInt32BE(offset);
    const chunkType = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    if (dataStart + chunkLen > buffer.length) break;

    if (chunkType === 'tRNS') {
      hasAlpha = true;
    } else if (chunkType === 'acTL' && chunkLen >= 8) {
      frameCount = buffer.readUInt32BE(dataStart);
      if (frameCount > 1) isAnimated = true;
    } else if (chunkType === 'fcTL' && chunkLen >= 26) {
      const delayNum = buffer.readUInt16BE(dataStart + 20);
      let delayDen = buffer.readUInt16BE(dataStart + 22);
      if (delayDen === 0) delayDen = 100;
      const delaySec = delayNum === 0 ? 0.01 : delayNum / delayDen;
      totalDurationSec += delaySec;
    } else if (chunkType === 'IEND') {
      break;
    }
    offset += 12 + chunkLen;
  }

  const fps = totalDurationSec > 0 ? frameCount / totalDurationSec : 0;
  return {
    isAnimated,
    width,
    height,
    frameCount,
    durationSec: Math.round(totalDurationSec * 100) / 100,
    fps: Math.round(fps * 10) / 10,
    hasAlpha,
  };
}

function inspectWebpChunks(buffer: Buffer): {
  isAnimated: boolean;
  width: number;
  height: number;
  frameCount: number;
  durationSec: number;
  fps: number;
  hasAlpha: boolean;
} {
  if (buffer.length < 30) throw new Error('Corrupted WebP file.');
  const firstTag = buffer.subarray(12, 16).toString('ascii');

  let width = 0;
  let height = 0;
  let hasAlpha = false;
  let isAnimated = false;
  let frameCount = 0;
  let totalMs = 0;

  if (firstTag === 'VP8X') {
    const flags = buffer[20];
    hasAlpha = Boolean(flags & 0x10);
    isAnimated = Boolean(flags & 0x02);
    width = 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16));
    height = 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16));

    // Walk RIFF subchunks to count ANMF frames and sum durations
    let offset = 12;
    while (offset + 8 <= buffer.length) {
      const tag = buffer.subarray(offset, offset + 4).toString('ascii');
      const chunkSize = buffer.readUInt32LE(offset + 4);
      const dataStart = offset + 8;
      if (tag === 'ANMF' && dataStart + 16 <= buffer.length) {
        frameCount += 1;
        // Bytes 12..14 inside ANMF payload store 24-bit little-endian duration in ms
        const durMs =
          buffer[dataStart + 12] |
          (buffer[dataStart + 13] << 8) |
          (buffer[dataStart + 14] << 16);
        totalMs += Math.max(10, durMs);
      } else if (tag === 'ALPH') {
        hasAlpha = true;
      }
      offset += 8 + chunkSize + (chunkSize % 2);
    }
    if (frameCount > 1) isAnimated = true;
  } else if (firstTag === 'VP8L') {
    if (buffer[20] !== 0x2f) throw new Error('Invalid lossless WebP header.');
    const b0 = buffer[21];
    const b1 = buffer[22];
    const b2 = buffer[23];
    const b3 = buffer[24];
    width = 1 + (((b1 & 0x3f) << 8) | b0);
    height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
    hasAlpha = Boolean(b3 & 0x10);
    frameCount = 1;
  } else if (firstTag === 'VP8 ') {
    // Lossy VP8 without VP8X has no alpha channel
    hasAlpha = false;
    frameCount = 1;
  } else {
    throw new Error('Unsupported or corrupted WebP container.');
  }

  const durationSec = totalMs / 1000;
  const fps = durationSec > 0 && frameCount > 0 ? frameCount / durationSec : 0;
  return {
    isAnimated,
    width,
    height,
    frameCount: Math.max(1, frameCount),
    durationSec: Math.round(durationSec * 100) / 100,
    fps: Math.round(fps * 10) / 10,
    hasAlpha,
  };
}

// ============================================================================
// REAL PIXEL TRANSPARENCY ANALYZER (RAW RGBA BUFFER)
// ============================================================================

interface RgbaTransparencyResult {
  cornersTransparent: boolean;
  cornerAlphas: [number, number, number, number];
  transparentPct: number;
}

function analyzeRgbaBuffer(rgba: Buffer, width: number, height: number): RgbaTransparencyResult {
  const expected = width * height * 4;
  if (rgba.length < expected || width <= 0 || height <= 0) {
    throw new Error('Could not decode frame pixel data for transparency verification.');
  }
  const alphaAt = (x: number, y: number) => rgba[(y * width + x) * 4 + 3];
  const tl = alphaAt(0, 0);
  const tr = alphaAt(width - 1, 0);
  const bl = alphaAt(0, height - 1);
  const br = alphaAt(width - 1, height - 1);

  const threshold = COMMUNITY_GIFT_CONFIG.transparency.maxCornerAlpha;
  const cornersTransparent = tl < threshold && tr < threshold && bl < threshold && br < threshold;

  let transparentPixels = 0;
  const totalPixels = width * height;
  for (let i = 3; i < expected; i += 4) {
    if (rgba[i] < threshold) transparentPixels += 1;
  }
  const transparentPct = Math.round((transparentPixels / totalPixels) * 1000) / 10;
  return {
    cornersTransparent,
    cornerAlphas: [tl, tr, bl, br],
    transparentPct,
  };
}

async function decodeStaticImageToRgba(filePath: string, width: number, height: number): Promise<Buffer> {
  const { stdout } = await execFileAsync(
    '/usr/bin/ffmpeg',
    [
      '-v',
      'error',
      '-i',
      filePath,
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      'pipe:1',
    ],
    { encoding: 'buffer', maxBuffer: Math.max(16 * 1024 * 1024, width * height * 4 + 1024 * 1024) }
  );
  return stdout as unknown as Buffer;
}

async function decodeWebmFrameToRgba(
  filePath: string,
  timestampSec: number,
  width: number,
  height: number
): Promise<Buffer> {
  // CRITICAL: -c:v libvpx-vp9 forces libvpx decoder so WebM VP9 alpha side-data decodes into yuva420p -> rgba!
  const { stdout } = await execFileAsync(
    '/usr/bin/ffmpeg',
    [
      '-v',
      'error',
      '-ss',
      Math.max(0, timestampSec).toFixed(3),
      '-c:v',
      'libvpx-vp9',
      '-i',
      filePath,
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      'pipe:1',
    ],
    { encoding: 'buffer', maxBuffer: Math.max(16 * 1024 * 1024, width * height * 4 + 1024 * 1024) }
  );
  return stdout as unknown as Buffer;
}

async function decodeWebmFrameToPngBuffer(filePath: string, timestampSec: number): Promise<Buffer> {
  const { stdout } = await execFileAsync(
    '/usr/bin/ffmpeg',
    [
      '-v',
      'error',
      '-ss',
      Math.max(0, timestampSec).toFixed(3),
      '-c:v',
      'libvpx-vp9',
      '-i',
      filePath,
      '-frames:v',
      '1',
      '-f',
      'image2pipe',
      '-vcodec',
      'png',
      'pipe:1',
    ],
    { encoding: 'buffer', maxBuffer: 8 * 1024 * 1024 }
  );
  return stdout as unknown as Buffer;
}

async function decodeAnimatedImageFramesToRgba(
  filePath: string,
  format: 'apng' | 'webp',
  width: number,
  height: number
): Promise<Buffer[]> {
  if (format === 'apng') {
    const { stdout } = await execFileAsync(
      '/usr/bin/ffmpeg',
      [
        '-v',
        'error',
        '-f',
        'apng',
        '-i',
        filePath,
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgba',
        'pipe:1',
      ],
      { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }
    );
    const raw = stdout as unknown as Buffer;
    const frameBytes = width * height * 4;
    const totalFrames = Math.floor(raw.length / frameBytes);
    if (totalFrames < 1) throw new Error('Could not decode APNG frames.');
    const first = raw.subarray(0, frameBytes);
    const midIdx = Math.floor(totalFrames / 2);
    const mid = raw.subarray(midIdx * frameBytes, (midIdx + 1) * frameBytes);
    const last = raw.subarray((totalFrames - 1) * frameBytes, totalFrames * frameBytes);
    return [first, mid, last];
  }

  // Animated WebP: coalesce frames via ImageMagick convert into raw RGBA stream
  const { stdout } = await execFileAsync(
    '/usr/bin/convert',
    [filePath, '-coalesce', '-depth', '8', 'rgba:-'],
    { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }
  );
  const raw = stdout as unknown as Buffer;
  const frameBytes = width * height * 4;
  const totalFrames = Math.floor(raw.length / frameBytes);
  if (totalFrames < 1) throw new Error('Could not decode animated WebP frames.');
  const first = raw.subarray(0, frameBytes);
  const midIdx = Math.floor(totalFrames / 2);
  const mid = raw.subarray(midIdx * frameBytes, (midIdx + 1) * frameBytes);
  const last = raw.subarray((totalFrames - 1) * frameBytes, totalFrames * frameBytes);
  return [first, mid, last];
}

function parseFrameRate(rateStr?: string | null): number {
  if (!rateStr) return 0;
  const parts = String(rateStr).split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Math.round((num / den) * 10) / 10;
    }
  }
  const n = Number(rateStr);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : 0;
}

// ============================================================================
// MAIN SERVER-SIDE VALIDATION, RE-ENCODE & MODERATION PIPELINE
// ============================================================================

export interface FinalizedCommunityGiftAssets {
  imageAssetId: string;
  imageUrl: string;
  animationAssetId: string | null;
  animationUrl: string | null;
  animationMimeType: string | null;
  animationDurationSec: number | null;
  autoChecks: CommunityGiftAutoChecks;
}

export async function validateAndFinalizeCommunityAssets(params: {
  previewStagedPath: string;
  previewBuffer: Buffer;
  animationStagedPath?: string | null;
  animationBuffer?: Buffer | null;
  moderateFn?: typeof moderateProfileImage;
}): Promise<FinalizedCommunityGiftAssets> {
  const runModeration = params.moderateFn ?? moderateProfileImage;
  ensureDirectories();

  let savedImageAssetId: string | null = null;
  let savedAnimAssetId: string | null = null;

  try {
    // ------------------------------------------------------------------------
    // 1) PREVIEW IMAGE VALIDATION (PNG / WebP, <=1 MB, <=1024x1024, ALPHA CHECK)
    // ------------------------------------------------------------------------
    const prevBuf = params.previewBuffer;
    if (prevBuf.length > COMMUNITY_GIFT_CONFIG.previewImage.maxBytes) {
      throw new Error('Preview image exceeds the 1 MB maximum size.');
    }

    const prevMagic = detectMagicType(prevBuf);
    if (prevMagic === 'gif' || prevMagic === 'svg') {
      throw new Error('GIF and SVG files are not allowed. Upload a transparent PNG or WebP image.');
    }
    if (prevMagic !== 'png' && prevMagic !== 'webp') {
      throw new Error('Preview image binary signature must be a valid PNG or WebP image.');
    }

    const prevHeader = prevMagic === 'png' ? inspectApngChunks(prevBuf) : inspectWebpChunks(prevBuf);
    if (
      prevHeader.width < COMMUNITY_GIFT_CONFIG.previewImage.minDimension ||
      prevHeader.height < COMMUNITY_GIFT_CONFIG.previewImage.minDimension ||
      prevHeader.width > COMMUNITY_GIFT_CONFIG.previewImage.maxDimension ||
      prevHeader.height > COMMUNITY_GIFT_CONFIG.previewImage.maxDimension
    ) {
      throw new Error(
        `Preview image dimensions (${prevHeader.width}×${prevHeader.height}) must be between 64×64 and 1024×1024 pixels.`
      );
    }

    if (!prevHeader.hasAlpha) {
      throw new Error(
        'Preview image has no transparent background (alpha channel missing). Tip: Export as a transparent PNG or WebP with the background removed.'
      );
    }

    // Real pixel transparency verification on server
    const prevRgba = await decodeStaticImageToRgba(
      params.previewStagedPath,
      prevHeader.width,
      prevHeader.height
    );
    const prevAlphaStats = analyzeRgbaBuffer(prevRgba, prevHeader.width, prevHeader.height);
    if (!prevAlphaStats.cornersTransparent) {
      throw new Error(
        'All four corners of the preview image must be transparent (alpha under 10). Tip: Remove the solid background so your gift floats cleanly over rooms.'
      );
    }
    if (prevAlphaStats.transparentPct < COMMUNITY_GIFT_CONFIG.transparency.minTransparentPct) {
      throw new Error(
        `Preview image is only ${prevAlphaStats.transparentPct}% transparent (at least ${COMMUNITY_GIFT_CONFIG.transparency.minTransparentPct}% required). Tip: Trim tight square backgrounds and leave transparent padding around your artwork.`
      );
    }

    // Strip metadata & safely re-encode preview image into clean transparent WebP (randomized name)
    savedImageAssetId = `cgimg_${crypto.randomBytes(10).toString('hex')}.webp`;
    const finalPreviewPath = path.resolve(GIFT_MEDIA_DIR, savedImageAssetId);
    if (!finalPreviewPath.startsWith(GIFT_MEDIA_DIR + path.sep)) {
      throw new Error('Invalid preview storage destination.');
    }

    await execFileAsync('/usr/bin/ffmpeg', [
      '-v',
      'error',
      '-y',
      '-i',
      params.previewStagedPath,
      '-frames:v',
      '1',
      '-map_metadata',
      '-1',
      '-pix_fmt',
      'yuva420p',
      '-c:v',
      'libwebp',
      '-lossless',
      '0',
      '-quality',
      '90',
      finalPreviewPath,
    ]);

    const cleanPreviewBuf = fs.readFileSync(finalPreviewPath);
    if (cleanPreviewBuf.length > COMMUNITY_GIFT_CONFIG.previewImage.maxBytes) {
      // Fallback slightly stronger compression if lossless/90 exceeded 1 MB
      await execFileAsync('/usr/bin/ffmpeg', [
        '-v',
        'error',
        '-y',
        '-i',
        params.previewStagedPath,
        '-frames:v',
        '1',
        '-map_metadata',
        '-1',
        '-pix_fmt',
        'yuva420p',
        '-c:v',
        'libwebp',
        '-quality',
        '78',
        finalPreviewPath,
      ]);
    }

    // Run the EXACT same balanced Vision moderation as profile pictures
    const modPreviewBuf = fs.readFileSync(finalPreviewPath);
    const previewForMod: DecodedUploadImage = {
      buffer: modPreviewBuf,
      base64: modPreviewBuf.toString('base64'),
      mimeType: 'image/webp',
      ext: 'webp',
    };
    const previewModVerdict = await runModeration(previewForMod, 'avatar');
    if (!previewModVerdict.safe) {
      throw new Error(
        previewModVerdict.reason ||
          'Preview artwork was blocked by RIVO safety moderation (sexual, minor safety, gore, or hate content is not allowed).'
      );
    }

    // ------------------------------------------------------------------------
    // 2) OPTIONAL ANIMATION VALIDATION (ANIMATED WEBP / APNG / WEBM VP9+ALPHA)
    // ------------------------------------------------------------------------
    let animationUrl: string | null = null;
    let animationMimeType: string | null = null;
    let animationDurationSec: number | null = null;
    let animChecks: Partial<CommunityGiftAutoChecks> = {};

    if (params.animationStagedPath && params.animationBuffer && params.animationBuffer.length > 0) {
      const animBuf = params.animationBuffer;
      if (animBuf.length > COMMUNITY_GIFT_CONFIG.animation.maxBytes) {
        throw new Error('Animation file exceeds the strict 3 MB maximum size.');
      }

      const animMagic = detectMagicType(animBuf);
      if (animMagic === 'gif' || animMagic === 'svg') {
        throw new Error('GIF and SVG animations are not allowed. Use animated WebP, APNG, or WebM (VP9 with alpha).');
      }

      if (animMagic === 'webm') {
        // Probe real WebM stream with ffprobe (checking VP9 + alpha format + dimensions + duration + fps)
        const { stdout: probeOut } = await execFileAsync('/usr/bin/ffprobe', [
          '-v',
          'error',
          '-select_streams',
          'v:0',
          '-show_entries',
          'stream=codec_name,pix_fmt,width,height,r_frame_rate,avg_frame_rate,duration:stream_tags=alpha_mode:format=duration',
          '-of',
          'json',
          params.animationStagedPath,
        ]);
        const probeJson = JSON.parse(String(probeOut || '{}'));
        const stream = probeJson?.streams?.[0];
        if (!stream) {
          throw new Error('Could not read video stream from uploaded WebM file.');
        }

        const codecName = String(stream.codec_name || '').toLowerCase();
        const pixFmt = String(stream.pix_fmt || '').toLowerCase();
        const alphaModeTag = String(stream.tags?.alpha_mode || stream.tags?.ALPHA_MODE || '');
        const hasAlphaFormat = pixFmt.includes('a') || alphaModeTag === '1';
        const width = Number(stream.width || 0);
        const height = Number(stream.height || 0);
        const duration = Number(stream.duration || probeJson?.format?.duration || 0);
        const fps = parseFrameRate(stream.avg_frame_rate) || parseFrameRate(stream.r_frame_rate);

        if (codecName !== 'vp9') {
          throw new Error(
            `WebM animation must use VP9 codec with alpha (detected: ${codecName || 'unknown'}).`
          );
        }
        if (!hasAlphaFormat) {
          throw new Error(
            'WebM animation pixel format does not include an alpha channel (VP9 yuva420p required). Tip: Re-export with VP9 alpha enabled.'
          );
        }
        if (
          width < COMMUNITY_GIFT_CONFIG.animation.minDimension ||
          height < COMMUNITY_GIFT_CONFIG.animation.minDimension ||
          width > COMMUNITY_GIFT_CONFIG.animation.maxDimension ||
          height > COMMUNITY_GIFT_CONFIG.animation.maxDimension
        ) {
          throw new Error(
            `Animation dimensions (${width}×${height}) must be between 64×64 and 720×720 pixels.`
          );
        }
        if (!Number.isFinite(duration) || duration <= 0 || duration > COMMUNITY_GIFT_CONFIG.animation.maxDurationSec + 0.15) {
          throw new Error(
            `Animation duration (${duration.toFixed(1)}s) must be 5 seconds or shorter.`
          );
        }
        if (fps > COMMUNITY_GIFT_CONFIG.animation.maxFps + 0.5) {
          throw new Error(`Animation frame rate (${fps} fps) exceeds the 30 fps maximum.`);
        }

        // Decode first, middle, and last frames with libvpx-vp9 to verify real alpha pixels
        const sampleTimes = [0, Math.max(0, duration * 0.5), Math.max(0, duration - 0.12)];
        const frameStats: RgbaTransparencyResult[] = [];
        for (const t of sampleTimes) {
          const rgba = await decodeWebmFrameToRgba(params.animationStagedPath, t, width, height);
          frameStats.push(analyzeRgbaBuffer(rgba, width, height));
        }
        const allCornersOk = frameStats.every((s) => s.cornersTransparent);
        const minPct = Math.min(...frameStats.map((s) => s.transparentPct));
        if (!allCornersOk) {
          throw new Error(
            'Animation frames failed corner transparency check (all 4 corners must have alpha under 10 on start, middle, and end frames).'
          );
        }
        if (minPct < COMMUNITY_GIFT_CONFIG.transparency.minTransparentPct) {
          throw new Error(
            `Animation transparency is ${minPct}% on one or more frames (at least ${COMMUNITY_GIFT_CONFIG.transparency.minTransparentPct}% transparent pixels required).`
          );
        }

        // Moderate middle frame of WebM animation
        const midPng = await decodeWebmFrameToPngBuffer(
          params.animationStagedPath,
          Math.max(0, duration * 0.5)
        );
        const animMod = await runModeration(
          {
            buffer: midPng,
            base64: midPng.toString('base64'),
            mimeType: 'image/png',
            ext: 'png',
          },
          'avatar'
        );
        if (!animMod.safe) {
          throw new Error(
            animMod.reason ||
              'Animation frame was blocked by RIVO safety moderation.'
          );
        }

        // Strip metadata cleanly while keeping VP9 alpha stream intact (audio stripped with -an)
        savedAnimAssetId = `cganim_${crypto.randomBytes(10).toString('hex')}.webm`;
        const finalAnimPath = path.resolve(GIFT_MEDIA_DIR, savedAnimAssetId);
        if (!finalAnimPath.startsWith(GIFT_MEDIA_DIR + path.sep)) {
          throw new Error('Invalid animation storage destination.');
        }

        await execFileAsync('/usr/bin/ffmpeg', [
          '-v',
          'error',
          '-y',
          '-c:v',
          'libvpx-vp9',
          '-i',
          params.animationStagedPath,
          '-an',
          '-sn',
          '-dn',
          '-map_metadata',
          '-1',
          '-map_chapters',
          '-1',
          '-c:v',
          'libvpx-vp9',
          '-pix_fmt',
          'yuva420p',
          '-auto-alt-ref',
          '0',
          '-crf',
          '30',
          '-b:v',
          '0',
          '-deadline',
          'realtime',
          '-cpu-used',
          '4',
          finalAnimPath,
        ]);

        const finalAnimStat = fs.statSync(finalAnimPath);
        if (finalAnimStat.size > COMMUNITY_GIFT_CONFIG.animation.maxBytes) {
          throw new Error('Processed WebM animation exceeds 3 MB maximum size.');
        }

        animationUrl = `/api/media/gift/${savedAnimAssetId}`;
        animationMimeType = 'video/webm';
        animationDurationSec = Math.round(duration * 10) / 10;
        animChecks = {
          animationMime: 'video/webm',
          animationWidth: width,
          animationHeight: height,
          animationSizeBytes: finalAnimStat.size,
          animationDurationSec,
          animationFps: fps,
          animationHasAlphaFormat: true,
          animationCornersTransparent: true,
          animationTransparentPct: minPct,
        };
      } else if (animMagic === 'png' || animMagic === 'webp') {
        const info = animMagic === 'png' ? inspectApngChunks(animBuf) : inspectWebpChunks(animBuf);
        if (!info.isAnimated) {
          throw new Error(
            'Animation upload must be an animated WebP, APNG, or WebM (VP9 with alpha)—static images belong in the Preview Image slot.'
          );
        }
        if (!info.hasAlpha) {
          throw new Error('Animated image must have an alpha transparency channel.');
        }
        if (
          info.width < COMMUNITY_GIFT_CONFIG.animation.minDimension ||
          info.height < COMMUNITY_GIFT_CONFIG.animation.minDimension ||
          info.width > COMMUNITY_GIFT_CONFIG.animation.maxDimension ||
          info.height > COMMUNITY_GIFT_CONFIG.animation.maxDimension
        ) {
          throw new Error(
            `Animation dimensions (${info.width}×${info.height}) must be between 64×64 and 720×720 pixels.`
          );
        }
        if (info.durationSec <= 0 || info.durationSec > COMMUNITY_GIFT_CONFIG.animation.maxDurationSec + 0.15) {
          throw new Error(`Animation duration (${info.durationSec}s) must be 5 seconds or shorter.`);
        }
        if (info.fps > COMMUNITY_GIFT_CONFIG.animation.maxFps + 0.5) {
          throw new Error(`Animation frame rate (${info.fps} fps) exceeds the 30 fps maximum.`);
        }

        // Check first, middle, last frames transparency
        const frames = await decodeAnimatedImageFramesToRgba(
          params.animationStagedPath,
          animMagic === 'png' ? 'apng' : 'webp',
          info.width,
          info.height
        );
        const frameStats = frames.map((rgba) => analyzeRgbaBuffer(rgba, info.width, info.height));
        const allCornersOk = frameStats.every((s) => s.cornersTransparent);
        const minPct = Math.min(...frameStats.map((s) => s.transparentPct));
        if (!allCornersOk) {
          throw new Error(
            'Animation frames failed corner transparency check (all 4 corners must have alpha under 10 on start, middle, and end frames).'
          );
        }
        if (minPct < COMMUNITY_GIFT_CONFIG.transparency.minTransparentPct) {
          throw new Error(
            `Animation transparency is ${minPct}% on one or more frames (at least ${COMMUNITY_GIFT_CONFIG.transparency.minTransparentPct}% required).`
          );
        }

        // Extract clean middle PNG directly from source via convert (single frame)
        const midIdx = Math.max(0, Math.floor(info.frameCount / 2));
        const { stdout: midPngBuf } = await execFileAsync(
          '/usr/bin/convert',
          [`${params.animationStagedPath}[${midIdx}]`, 'png:-'],
          { encoding: 'buffer', maxBuffer: 8 * 1024 * 1024 }
        );
        const midPngBuffer = midPngBuf as unknown as Buffer;
        const animMod = await runModeration(
          {
            buffer: midPngBuffer,
            base64: midPngBuffer.toString('base64'),
            mimeType: 'image/png',
            ext: 'png',
          },
          'avatar'
        );
        if (!animMod.safe) {
          throw new Error(animMod.reason || 'Animation frame was blocked by RIVO safety moderation.');
        }

        // Safely strip metadata & store under randomized name
        const outExt = animMagic === 'png' ? 'png' : 'webp';
        savedAnimAssetId = `cganim_${crypto.randomBytes(10).toString('hex')}.${outExt}`;
        const finalAnimPath = path.resolve(GIFT_MEDIA_DIR, savedAnimAssetId);
        if (!finalAnimPath.startsWith(GIFT_MEDIA_DIR + path.sep)) {
          throw new Error('Invalid animation storage destination.');
        }

        if (outExt === 'png') {
          await execFileAsync('/usr/bin/ffmpeg', [
            '-v',
            'error',
            '-y',
            '-f',
            'apng',
            '-i',
            params.animationStagedPath,
            '-map_metadata',
            '-1',
            '-plays',
            '0',
            '-f',
            'apng',
            finalAnimPath,
          ]);
        } else {
          await execFileAsync('/usr/bin/convert', [
            params.animationStagedPath,
            '-strip',
            finalAnimPath,
          ]);
        }

        const finalAnimStat = fs.statSync(finalAnimPath);
        if (finalAnimStat.size > COMMUNITY_GIFT_CONFIG.animation.maxBytes) {
          throw new Error('Processed animation exceeds 3 MB maximum size.');
        }

        animationUrl = `/api/media/gift/${savedAnimAssetId}`;
        animationMimeType = outExt === 'png' ? 'image/apng' : 'image/webp';
        animationDurationSec = info.durationSec;
        animChecks = {
          animationMime: animationMimeType,
          animationWidth: info.width,
          animationHeight: info.height,
          animationSizeBytes: finalAnimStat.size,
          animationDurationSec: info.durationSec,
          animationFps: info.fps,
          animationHasAlphaFormat: true,
          animationCornersTransparent: true,
          animationTransparentPct: minPct,
        };
      } else {
        throw new Error(
          'Unsupported animation file type. Allowed formats: animated WebP, APNG, or WebM (VP9 with alpha).'
        );
      }
    }

    const finalPreviewStat = fs.statSync(finalPreviewPath);

    const autoChecks: CommunityGiftAutoChecks = {
      previewMime: 'image/webp',
      previewWidth: prevHeader.width,
      previewHeight: prevHeader.height,
      previewSizeBytes: finalPreviewStat.size,
      previewCornersTransparent: prevAlphaStats.cornersTransparent,
      previewCornerAlphas: prevAlphaStats.cornerAlphas,
      previewTransparentPct: prevAlphaStats.transparentPct,
      animationMime: animChecks.animationMime ?? null,
      animationWidth: animChecks.animationWidth ?? null,
      animationHeight: animChecks.animationHeight ?? null,
      animationSizeBytes: animChecks.animationSizeBytes ?? null,
      animationDurationSec: animChecks.animationDurationSec ?? null,
      animationFps: animChecks.animationFps ?? null,
      animationHasAlphaFormat: animChecks.animationHasAlphaFormat ?? null,
      animationCornersTransparent: animChecks.animationCornersTransparent ?? null,
      animationTransparentPct: animChecks.animationTransparentPct ?? null,
      moderationPassed: true,
      moderationSummary: 'Passed RIVO balanced visual safety check',
      checkedAt: new Date().toISOString(),
    };

    return {
      imageAssetId: savedImageAssetId,
      imageUrl: `/api/media/gift/${savedImageAssetId}`,
      animationAssetId: savedAnimAssetId,
      animationUrl,
      animationMimeType,
      animationDurationSec,
      autoChecks,
    };
  } catch (err) {
    if (savedImageAssetId) {
      safeUnlink(path.resolve(GIFT_MEDIA_DIR, savedImageAssetId), GIFT_MEDIA_DIR);
    }
    if (savedAnimAssetId) {
      safeUnlink(path.resolve(GIFT_MEDIA_DIR, savedAnimAssetId), GIFT_MEDIA_DIR);
    }
    throw err;
  } finally {
    cleanupStagedFile(params.previewStagedPath);
    cleanupStagedFile(params.animationStagedPath);
  }
}
