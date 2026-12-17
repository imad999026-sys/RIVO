import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  GoogleGenAI,
  HarmBlockThreshold,
  HarmCategory,
  ThinkingLevel,
  Type,
} from '@google/genai';
import { getWritableDataDir } from './runtimePaths.ts';

const BG_STORAGE_DIR = getWritableDataDir('room-backgrounds');
const MAX_UPLOAD_BYTES = 2.5 * 1024 * 1024; // 2.5 MB optimized image ceiling

const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

let cachedAi: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

export interface DecodedUploadImage {
  buffer: Buffer;
  base64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: 'jpg' | 'png' | 'webp';
}

/**
 * Strictly validates an uploaded image data URL, checks real file magic bytes,
 * blocks SVG/HTML/scripted files, and enforces size limits.
 */
export function parseAndValidateImageUpload(imageDataUrl: string): DecodedUploadImage {
  if (typeof imageDataUrl !== 'string' || !imageDataUrl.startsWith('data:image/')) {
    throw new Error('Invalid image upload format. Please upload a JPG, PNG, or WebP image.');
  }

  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(
    imageDataUrl.trim()
  );
  if (!match) {
    throw new Error('Unsupported image format. Allowed formats: JPG, PNG, and WebP.');
  }

  const declaredMime = match[1] as 'image/jpeg' | 'image/png' | 'image/webp';
  const cleanBase64 = match[2].replace(/\s+/g, '');

  // Pre-check estimated byte length before allocating full buffer
  const estimatedBytes = Math.ceil((cleanBase64.length * 3) / 4);
  if (estimatedBytes < 64 || estimatedBytes > MAX_UPLOAD_BYTES) {
    throw new Error('Image file size must be between 64 bytes and 2.5 MB.');
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length < 16 || buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Image file exceeds the 2.5 MB optimized upload limit.');
  }

  // Verify real binary magic bytes match declared MIME type
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  const isWebp =
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (
    (declaredMime === 'image/jpeg' && !isJpeg) ||
    (declaredMime === 'image/png' && !isPng) ||
    (declaredMime === 'image/webp' && !isWebp)
  ) {
    throw new Error('Uploaded file signature does not match a valid JPG, PNG, or WebP image.');
  }

  return {
    buffer,
    base64: buffer.toString('base64'),
    mimeType: declaredMime,
    ext: ALLOWED_MIME_EXT[declaredMime] as 'jpg' | 'png' | 'webp',
  };
}

export type ModerationCategory =
  | 'NONE'
  | 'SEXUAL'
  | 'MINOR_SAFETY'
  | 'GRAPHIC_VIOLENCE'
  | 'HATE'
  | 'HARD_DRUGS';

export interface ImageModerationVerdict {
  safe: boolean;
  allowed: boolean;
  category: ModerationCategory;
  blockedCategory: ModerationCategory;
  confidence: number;
  reason: string;
  provider?: string;
}

const VALID_MODERATION_CATEGORIES = new Set<ModerationCategory>([
  'NONE',
  'SEXUAL',
  'MINOR_SAFETY',
  'GRAPHIC_VIOLENCE',
  'HATE',
  'HARD_DRUGS',
]);

function normalizeModerationCategory(raw: unknown): ModerationCategory {
  const upper = String(raw || '').trim().toUpperCase() as ModerationCategory;
  return VALID_MODERATION_CATEGORIES.has(upper) ? upper : 'NONE';
}

function getReasonForModerationCategory(category: ModerationCategory): string {
  switch (category) {
    case 'SEXUAL':
      return 'Nudity or sexually explicit content is not allowed.';
    case 'MINOR_SAFETY':
      return 'Content violating minor safety policies is strictly prohibited.';
    case 'GRAPHIC_VIOLENCE':
      return 'Graphic gore or extreme violence is not allowed.';
    case 'HATE':
      return 'Hate symbols or extremist content are not allowed.';
    case 'HARD_DRUGS':
      return 'Realistic depiction of hard-drug use is not allowed.';
    default:
      return 'Approved by RIVO safety moderation.';
  }
}

export class ModerationServiceUnavailableError extends Error {
  status = 503;
  code = 'MODERATION_TEMPORARILY_UNAVAILABLE';
  retryAfterSeconds: number;

  constructor(
    message = 'Safety verification is temporarily busy. Your cropped photo has been kept safely so you can retry without re-uploading.',
    retryAfterSeconds = 8
  ) {
    super(message);
    this.name = 'ModerationServiceUnavailableError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

type ModerationOverrideFn = (
  image: DecodedUploadImage,
  context: { label: string }
) => Promise<ImageModerationVerdict>;

let testModerationOverride: ModerationOverrideFn | null = null;
export function setModerationProviderOverrideForTesting(fn: ModerationOverrideFn | null) {
  if (process.env.NODE_ENV !== 'test') return;
  testModerationOverride = fn;
}

function isTransientUpstreamError(err: any): boolean {
  const status = Number(err?.status || err?.statusCode || err?.code || 0);
  if ([429, 500, 502, 503, 504].includes(status)) return true;
  const msg = String(err?.message || '').toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('high demand') ||
    msg.includes('unavailable') ||
    msg.includes('overloaded') ||
    msg.includes('resource_exhausted') ||
    msg.includes('rate limit') ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('econnreset') ||
    msg.includes('fetch failed')
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isSafeExternalFallbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function callSecondaryExternalModeration(
  image: DecodedUploadImage,
  label: string
): Promise<ImageModerationVerdict | null> {
  const endpoint = process.env.MODERATION_FALLBACK_URL?.trim();
  const apiKey = process.env.MODERATION_FALLBACK_KEY?.trim();
  if (!endpoint || !isSafeExternalFallbackUrl(endpoint)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        label,
        mimeType: image.mimeType,
        imageBase64: image.base64,
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      allowed?: boolean;
      safe?: boolean;
      category?: string;
      blockedCategory?: string;
      confidence?: number;
      reason?: string;
    };
    const rawAllowed =
      typeof data.allowed === 'boolean'
        ? data.allowed
        : typeof data.safe === 'boolean'
          ? data.safe
          : null;
    if (rawAllowed === null) return null;
    const rawCat = normalizeModerationCategory(data.category ?? data.blockedCategory);
    const confidence =
      typeof data.confidence === 'number' && Number.isFinite(data.confidence)
        ? Math.max(0, Math.min(1, data.confidence))
        : rawAllowed
          ? 0.95
          : 0.9;
    const shouldReject =
      rawAllowed === false &&
      rawCat !== 'NONE' &&
      (rawCat === 'MINOR_SAFETY' || confidence >= 0.8);
    const finalCategory: ModerationCategory = shouldReject ? rawCat : 'NONE';
    return {
      safe: !shouldReject,
      allowed: !shouldReject,
      category: finalCategory,
      blockedCategory: finalCategory,
      confidence,
      reason:
        typeof data.reason === 'string' && data.reason.trim()
          ? data.reason.trim().slice(0, 220)
          : getReasonForModerationCategory(finalCategory),
      provider: 'secondary-external',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function runResilientVisionModeration(params: {
  image: DecodedUploadImage;
  prompt: string;
  label: string;
  schemaSafeDescription: string;
}): Promise<ImageModerationVerdict> {
  if (process.env.NODE_ENV === 'test' && testModerationOverride) {
    return testModerationOverride(params.image, { label: params.label });
  }

  const ai = getGeminiClient();
  const modelChain: { model: string; useThinking: boolean; attempts: number }[] = [
    { model: 'gemini-4-hydrogen', useThinking: true, attempts: 3 },
    { model: 'gemini-3.1-flash-lite', useThinking: false, attempts: 2 },
  ];

  let sawTransientFailure = false;
  let sawAuthError = false;

  if (ai) {
    for (const candidate of modelChain) {
      for (let attempt = 1; attempt <= candidate.attempts; attempt++) {
        try {
          const response = await ai.models.generateContent({
            model: candidate.model,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: params.image.mimeType,
                    data: params.image.base64,
                  },
                },
                { text: params.prompt },
              ],
            },
            config: {
              ...(candidate.useThinking
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
              safetySettings: [
                {
                  category: HarmCategory.HARM_CATEGORY_HARASSMENT,
                  threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
                },
                {
                  category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
                  threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
                },
                {
                  category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
                  threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
                },
                {
                  category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
                  threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
                },
              ],
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  allowed: {
                    type: Type.BOOLEAN,
                    description: params.schemaSafeDescription,
                  },
                  category: {
                    type: Type.STRING,
                    description:
                      'One of SEXUAL, MINOR_SAFETY, GRAPHIC_VIOLENCE, HATE, HARD_DRUGS, or NONE.',
                  },
                  confidence: {
                    type: Type.NUMBER,
                    description: 'Confidence score from 0 to 1 for the classification.',
                  },
                },
                required: ['allowed', 'category', 'confidence'],
              },
            },
          });

          const blockReason = (response as any)?.promptFeedback?.blockReason;
          const finishReason = response.candidates?.[0]?.finishReason;
          if (blockReason || finishReason === 'SAFETY' || finishReason === 'PROHIBITED_CONTENT') {
            return {
              safe: false,
              allowed: false,
              category: 'SEXUAL',
              blockedCategory: 'SEXUAL',
              confidence: 1,
              reason:
                'This image was blocked by RIVO safety moderation for violating explicit or prohibited content policies.',
              provider: candidate.model,
            };
          }

          const rawText = (response.text ?? '').trim();
          if (!rawText) {
            throw new Error('EMPTY_MODERATION_RESPONSE');
          }

          const parsed = JSON.parse(rawText) as {
            allowed?: boolean;
            category?: string;
            confidence?: number;
          };

          const rawCategory = normalizeModerationCategory(parsed.category);
          const confidence =
            typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
              ? Math.max(0, Math.min(1, parsed.confidence))
              : 0;

          // Reject ONLY when allowed=false AND confidence >= 0.8 (zero tolerance for MINOR_SAFETY)
          const shouldReject =
            parsed.allowed === false &&
            rawCategory !== 'NONE' &&
            (rawCategory === 'MINOR_SAFETY' || confidence >= 0.8);

          const finalCategory: ModerationCategory = shouldReject ? rawCategory : 'NONE';

          return {
            safe: !shouldReject,
            allowed: !shouldReject,
            category: finalCategory,
            blockedCategory: finalCategory,
            confidence,
            reason: getReasonForModerationCategory(finalCategory),
            provider: candidate.model,
          };
        } catch (err: any) {
          const status = Number(err?.status || err?.code || 0);
          if (status === 403 || status === 400) {
            sawAuthError = true;
            break;
          }
          if (isTransientUpstreamError(err) || err?.message === 'EMPTY_MODERATION_RESPONSE') {
            sawTransientFailure = true;
            if (attempt < candidate.attempts) {
              const backoffMs = Math.min(3000, 450 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 180));
              await sleepMs(backoffMs);
              continue;
            }
            // Fall through to next fallback model in chain
            break;
          }
          sawTransientFailure = true;
          break;
        }
      }
      if (sawAuthError) break;
    }
  }

  // Secondary external moderation provider fallback (if operator configured MODERATION_FALLBACK_URL)
  const externalVerdict = await callSecondaryExternalModeration(params.image, params.label);
  if (externalVerdict) {
    return externalVerdict;
  }

  // STRICT FAIL-CLOSED: Never publish an unmoderated image when all providers fail.
  if (sawAuthError && !sawTransientFailure) {
    throw new ModerationServiceUnavailableError(
      'Image safety verification could not connect right now. Your existing photo is unchanged — please try again shortly.',
      12
    );
  }
  throw new ModerationServiceUnavailableError(
    'Our safety review service is experiencing brief high demand. Your selected photo is saved as a pending upload — tap Retry in a few seconds.',
    8
  );
}

function buildBalancedModerationPrompt(label: string): string {
  return [
    `You are the image safety verifier for RIVO. Inspect this uploaded ${label} and return JSON ONLY: { "allowed": boolean, "category": "SEXUAL | MINOR_SAFETY | GRAPHIC_VIOLENCE | HATE | HARD_DRUGS | NONE", "confidence": 0-1 }.`,
    'Cartoons, animals and mild props like cigarettes are allowed. Only flag sexual/nudity, child sexualization, graphic gore, hate and realistic hard-drug use.',
    '',
    'BLOCK ONLY (allowed=false) if the image clearly contains one of these 5 serious categories:',
    '- SEXUAL: Nudity, exposed genitals/breasts/buttocks, pornography, or sexually explicit content.',
    '- MINOR_SAFETY: Any sexualized content involving minors (always block, zero tolerance).',
    '- GRAPHIC_VIOLENCE: Graphic gore or extreme violence (real blood, dead bodies, mutilation).',
    '- HATE: Hate symbols or real terrorist/extremist content.',
    '- HARD_DRUGS: Real hard-drug use shown in a clearly realistic way (syringes, injecting, powder drugs).',
    '',
    'ALLOW (allowed=true, category="NONE") for all normal and mild images, including:',
    '- Cartoons, anime, memes, animals, characters (e.g. a hamster/animal character with a cigarette or helmet), AI art, game art.',
    '- Mild items like a cigarette, vape, cap, sunglasses, weapons-in-games or toys, alcohol-looking props in a non-explicit context.',
    '- Selfies, normal portraits, logos, scenery, luxury scenes, neon/abstract designs, and text images.',
    '',
    'If the image is mild, humorous, stylized, or borderline, set allowed=true and category="NONE".',
    'Return ONLY valid JSON matching { "allowed": boolean, "category": "...", "confidence": number }.',
  ].join('\n');
}

/**
 * Moderates every uploaded Level 10 custom room background on the server using resilient Vision moderation.
 * Blocks only serious violations (SEXUAL, MINOR_SAFETY, GRAPHIC_VIOLENCE, HATE, HARD_DRUGS).
 */
export async function moderateRoomBackgroundImage(
  image: DecodedUploadImage
): Promise<ImageModerationVerdict> {
  return runResilientVisionModeration({
    image,
    prompt: buildBalancedModerationPrompt('voice room background'),
    label: 'voice room background',
    schemaSafeDescription:
      'True unless the image clearly shows SEXUAL, MINOR_SAFETY, GRAPHIC_VIOLENCE, HATE, or HARD_DRUGS content.',
  });
}

// ============================================================================
// SECURE PERSISTENT DISK STORAGE (STRICT PATH CONFINEMENT)
// ============================================================================
function ensureBackgroundDir() {
  if (!fs.existsSync(BG_STORAGE_DIR)) {
    fs.mkdirSync(BG_STORAGE_DIR, { recursive: true });
  }
}

const SAFE_ASSET_ID_RE = /^rbg_[a-f0-9]{20}\.(jpg|jpeg|png|webp)$/;

export function saveRoomBackgroundFile(image: DecodedUploadImage): {
  assetId: string;
  filePath: string;
} {
  ensureBackgroundDir();
  const assetId = `rbg_${crypto.randomBytes(10).toString('hex')}.${image.ext}`;
  const resolved = path.resolve(BG_STORAGE_DIR, assetId);
  if (!resolved.startsWith(BG_STORAGE_DIR + path.sep)) {
    throw new Error('Invalid storage target path.');
  }
  const tmpPath = `${resolved}.tmp`;
  fs.writeFileSync(tmpPath, image.buffer);
  fs.renameSync(tmpPath, resolved);
  return { assetId, filePath: resolved };
}

export function resolveRoomBackgroundFile(assetId: string): {
  filePath: string;
  mimeType: string;
} | null {
  if (typeof assetId !== 'string' || !SAFE_ASSET_ID_RE.test(assetId)) {
    return null;
  }
  const resolved = path.resolve(BG_STORAGE_DIR, assetId);
  if (!resolved.startsWith(BG_STORAGE_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  const ext = path.extname(assetId).slice(1).toLowerCase();
  const mimeType = EXT_TO_MIME[ext];
  if (!mimeType) return null;
  return { filePath: resolved, mimeType };
}

export function deleteRoomBackgroundFile(assetId: string | null | undefined) {
  if (!assetId || !SAFE_ASSET_ID_RE.test(assetId)) return;
  const resolved = path.resolve(BG_STORAGE_DIR, assetId);
  if (!resolved.startsWith(BG_STORAGE_DIR + path.sep)) return;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch (err) {
    console.warn('[RIVO BG] Failed to delete old background file:', err);
  }
}

// ============================================================================
// CUSTOM PROFILE PICTURE (DP) & COVER IMAGE MODERATION + CONFINED STORAGE
// ============================================================================
const PROFILE_MEDIA_DIR = getWritableDataDir('profile-media');
const PENDING_PROFILE_MEDIA_DIR = getWritableDataDir('profile-media-pending');
const SAFE_PROFILE_ASSET_RE = /^(avt|cov)_[a-f0-9]{20}\.(jpg|jpeg|png|webp)$/;
const SAFE_PENDING_ID_RE = /^pnd_[a-f0-9]{20}$/;

export interface PendingProfileMediaRecord {
  pendingId: string;
  uid: string;
  kind: 'avatar' | 'cover';
  ext: 'jpg' | 'png' | 'webp';
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  createdAt: string;
  attempts: number;
}

function ensureProfileMediaDir() {
  if (!fs.existsSync(PROFILE_MEDIA_DIR)) {
    fs.mkdirSync(PROFILE_MEDIA_DIR, { recursive: true });
  }
}

function ensurePendingProfileMediaDir() {
  if (!fs.existsSync(PENDING_PROFILE_MEDIA_DIR)) {
    fs.mkdirSync(PENDING_PROFILE_MEDIA_DIR, { recursive: true });
  }
}

export function savePendingProfileMedia(params: {
  uid: string;
  kind: 'avatar' | 'cover';
  image: DecodedUploadImage;
}): PendingProfileMediaRecord {
  ensurePendingProfileMediaDir();
  const pendingId = `pnd_${crypto.randomBytes(10).toString('hex')}`;
  const imgFile = path.resolve(PENDING_PROFILE_MEDIA_DIR, `${pendingId}.${params.image.ext}`);
  const metaFile = path.resolve(PENDING_PROFILE_MEDIA_DIR, `${pendingId}.json`);
  if (
    !imgFile.startsWith(PENDING_PROFILE_MEDIA_DIR + path.sep) ||
    !metaFile.startsWith(PENDING_PROFILE_MEDIA_DIR + path.sep)
  ) {
    throw new Error('Invalid pending media storage path.');
  }
  const meta: PendingProfileMediaRecord = {
    pendingId,
    uid: params.uid,
    kind: params.kind,
    ext: params.image.ext,
    mimeType: params.image.mimeType,
    createdAt: new Date().toISOString(),
    attempts: 1,
  };
  fs.writeFileSync(`${imgFile}.tmp`, params.image.buffer);
  fs.renameSync(`${imgFile}.tmp`, imgFile);
  fs.writeFileSync(`${metaFile}.tmp`, JSON.stringify(meta));
  fs.renameSync(`${metaFile}.tmp`, metaFile);
  return meta;
}

export function loadPendingProfileMedia(
  uid: string,
  pendingId: string
): { meta: PendingProfileMediaRecord; image: DecodedUploadImage } | null {
  if (typeof pendingId !== 'string' || !SAFE_PENDING_ID_RE.test(pendingId)) return null;
  const metaFile = path.resolve(PENDING_PROFILE_MEDIA_DIR, `${pendingId}.json`);
  if (!metaFile.startsWith(PENDING_PROFILE_MEDIA_DIR + path.sep) || !fs.existsSync(metaFile)) {
    return null;
  }
  try {
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as PendingProfileMediaRecord;
    if (meta.uid !== uid) return null;
    const imgFile = path.resolve(PENDING_PROFILE_MEDIA_DIR, `${pendingId}.${meta.ext}`);
    if (!imgFile.startsWith(PENDING_PROFILE_MEDIA_DIR + path.sep) || !fs.existsSync(imgFile)) {
      return null;
    }
    const buffer = fs.readFileSync(imgFile);
    meta.attempts = (meta.attempts || 1) + 1;
    fs.writeFileSync(metaFile, JSON.stringify(meta));
    return {
      meta,
      image: {
        buffer,
        base64: buffer.toString('base64'),
        mimeType: meta.mimeType,
        ext: meta.ext,
      },
    };
  } catch {
    return null;
  }
}

export function deletePendingProfileMedia(pendingId: string | null | undefined) {
  if (!pendingId || !SAFE_PENDING_ID_RE.test(pendingId)) return;
  const metaFile = path.resolve(PENDING_PROFILE_MEDIA_DIR, `${pendingId}.json`);
  if (!metaFile.startsWith(PENDING_PROFILE_MEDIA_DIR + path.sep)) return;
  try {
    let ext: string | null = null;
    if (fs.existsSync(metaFile)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as PendingProfileMediaRecord;
        ext = meta.ext;
      } catch {
        // ignore parse failure
      }
      fs.unlinkSync(metaFile);
    }
    for (const candidateExt of ext ? [ext] : ['jpg', 'png', 'webp']) {
      const imgFile = path.resolve(PENDING_PROFILE_MEDIA_DIR, `${pendingId}.${candidateExt}`);
      if (imgFile.startsWith(PENDING_PROFILE_MEDIA_DIR + path.sep) && fs.existsSync(imgFile)) {
        fs.unlinkSync(imgFile);
      }
    }
  } catch {
    // Non-blocking cleanup
  }
}

/**
 * Moderates every uploaded Profile Picture (DP) or Profile Cover Image using resilient Vision moderation.
 * Blocks only serious violations (SEXUAL, MINOR_SAFETY, GRAPHIC_VIOLENCE, HATE, HARD_DRUGS)
 * while allowing normal portraits, cartoons, animals, memes, game art, and mild props.
 */
export async function moderateProfileImage(
  image: DecodedUploadImage,
  kind: 'avatar' | 'cover'
): Promise<ImageModerationVerdict> {
  const label = kind === 'avatar' ? 'profile picture' : 'profile cover image';

  return runResilientVisionModeration({
    image,
    prompt: buildBalancedModerationPrompt(label),
    label,
    schemaSafeDescription: `True unless the ${label} clearly shows SEXUAL, MINOR_SAFETY, GRAPHIC_VIOLENCE, HATE, or HARD_DRUGS content.`,
  });
}

export function saveProfileMediaFile(
  image: DecodedUploadImage,
  kind: 'avatar' | 'cover'
): { assetId: string; filePath: string; publicUrl: string } {
  ensureProfileMediaDir();
  const prefix = kind === 'avatar' ? 'avt' : 'cov';
  const assetId = `${prefix}_${crypto.randomBytes(10).toString('hex')}.${image.ext}`;
  const resolved = path.resolve(PROFILE_MEDIA_DIR, assetId);
  if (!resolved.startsWith(PROFILE_MEDIA_DIR + path.sep)) {
    throw new Error('Invalid profile media storage target path.');
  }
  const tmpPath = `${resolved}.tmp`;
  fs.writeFileSync(tmpPath, image.buffer);
  fs.renameSync(tmpPath, resolved);
  return {
    assetId,
    filePath: resolved,
    publicUrl: `/api/media/profile/${assetId}`,
  };
}

export function resolveProfileMediaFile(assetId: string): {
  filePath: string;
  mimeType: string;
} | null {
  if (typeof assetId !== 'string' || !SAFE_PROFILE_ASSET_RE.test(assetId)) {
    return null;
  }
  const resolved = path.resolve(PROFILE_MEDIA_DIR, assetId);
  if (!resolved.startsWith(PROFILE_MEDIA_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  const ext = path.extname(assetId).slice(1).toLowerCase();
  const mimeType = EXT_TO_MIME[ext];
  if (!mimeType) return null;
  return { filePath: resolved, mimeType };
}

export function restoreProfileMediaFile(
  assetId: string,
  base64: string
): { filePath: string; mimeType: string } | null {
  if (typeof assetId !== 'string' || !SAFE_PROFILE_ASSET_RE.test(assetId) || !base64) {
    return null;
  }
  const ext = path.extname(assetId).slice(1).toLowerCase();
  const mimeType = EXT_TO_MIME[ext];
  if (!mimeType) return null;
  try {
    ensureProfileMediaDir();
    const resolved = path.resolve(PROFILE_MEDIA_DIR, assetId);
    if (!resolved.startsWith(PROFILE_MEDIA_DIR + path.sep)) {
      return null;
    }
    const buffer = Buffer.from(base64, 'base64');
    if (buffer.length < 16) return null;
    const tmpPath = `${resolved}.tmp`;
    fs.writeFileSync(tmpPath, buffer);
    fs.renameSync(tmpPath, resolved);
    return { filePath: resolved, mimeType };
  } catch (err) {
    console.warn('[RIVO PROFILE MEDIA] Failed to restore backed-up profile asset:', err);
    return null;
  }
}

export function deleteProfileMediaFile(assetId: string | null | undefined) {
  if (!assetId || !SAFE_PROFILE_ASSET_RE.test(assetId)) return;
  const resolved = path.resolve(PROFILE_MEDIA_DIR, assetId);
  if (!resolved.startsWith(PROFILE_MEDIA_DIR + path.sep)) return;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch (err) {
    console.warn('[RIVO PROFILE MEDIA] Failed to delete old profile asset:', err);
  }
}

// ============================================================================
// COUPLE HOME / WEDDING CUSTOM BACKGROUND CONFINED STORAGE
// ============================================================================
const COUPLE_BG_DIR = getWritableDataDir('couple-backgrounds');
const SAFE_COUPLE_BG_RE = /^cbg_[a-f0-9]{20}\.(jpg|jpeg|png|webp)$/;

function ensureCoupleBgDir() {
  if (!fs.existsSync(COUPLE_BG_DIR)) {
    fs.mkdirSync(COUPLE_BG_DIR, { recursive: true });
  }
}

export function saveCoupleBackgroundFile(image: DecodedUploadImage): {
  assetId: string;
  filePath: string;
  publicUrl: string;
} {
  ensureCoupleBgDir();
  const assetId = `cbg_${crypto.randomBytes(10).toString('hex')}.${image.ext}`;
  const resolved = path.resolve(COUPLE_BG_DIR, assetId);
  if (!resolved.startsWith(COUPLE_BG_DIR + path.sep)) {
    throw new Error('Invalid couple background storage target path.');
  }
  const tmpPath = `${resolved}.tmp`;
  fs.writeFileSync(tmpPath, image.buffer);
  fs.renameSync(tmpPath, resolved);
  return {
    assetId,
    filePath: resolved,
    publicUrl: `/api/media/couple-bg/${assetId}`,
  };
}

export function resolveCoupleBackgroundFile(assetId: string): {
  filePath: string;
  mimeType: string;
} | null {
  if (typeof assetId !== 'string' || !SAFE_COUPLE_BG_RE.test(assetId)) {
    return null;
  }
  const resolved = path.resolve(COUPLE_BG_DIR, assetId);
  if (!resolved.startsWith(COUPLE_BG_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  const ext = path.extname(assetId).slice(1).toLowerCase();
  const mimeType = EXT_TO_MIME[ext];
  if (!mimeType) return null;
  return { filePath: resolved, mimeType };
}

export function deleteCoupleBackgroundFile(assetId: string | null | undefined) {
  if (!assetId || !SAFE_COUPLE_BG_RE.test(assetId)) return;
  const resolved = path.resolve(COUPLE_BG_DIR, assetId);
  if (!resolved.startsWith(COUPLE_BG_DIR + path.sep)) return;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch (err) {
    console.warn('[RIVO COUPLE BG] Failed to delete old couple background asset:', err);
  }
}

// ============================================================================
// CUSTOM GIFT MEDIA (TRANSPARENT PNG/WEBP IMAGE + <=3MB VIDEO + <=2MB SOUND)
// ============================================================================
const GIFT_MEDIA_DIR = getWritableDataDir('gift-media');
const SAFE_GIFT_MEDIA_RE =
  /^((?:gimg|cgimg)_[a-f0-9]{20}\.(png|webp)|ganim_[a-f0-9]{20}\.(mp4|webm)|cganim_[a-f0-9]{20}\.(webm|webp|png)|gsnd_[a-f0-9]{20}\.(mp3|wav|ogg|webm))$/;
const MAX_GIFT_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB max for transparent gift artwork
export const MAX_GIFT_VIDEO_BYTES = 3 * 1024 * 1024; // Strict 3 MB max for gift animation video
export const MAX_GIFT_SOUND_BYTES = 2 * 1024 * 1024; // Strict 2 MB max for gift sound effect

const GIFT_MEDIA_EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  webp: 'image/webp',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
};

function ensureGiftMediaDir() {
  if (!fs.existsSync(GIFT_MEDIA_DIR)) {
    fs.mkdirSync(GIFT_MEDIA_DIR, { recursive: true });
  }
}

export interface DecodedGiftImage {
  buffer: Buffer;
  mimeType: 'image/png' | 'image/webp';
  ext: 'png' | 'webp';
  width: number;
  height: number;
  hasAlphaChannel: boolean;
}

/**
 * Inspects PNG chunks (IHDR color type & tRNS chunk) to confirm dimensions and transparency capability.
 */
function inspectPngHeader(buffer: Buffer): { width: number; height: number; hasAlpha: boolean } {
  if (buffer.length < 29) {
    throw new Error('Corrupted PNG file.');
  }
  const ihdrTag = buffer.subarray(12, 16).toString('ascii');
  if (ihdrTag !== 'IHDR') {
    throw new Error('Invalid PNG header structure.');
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const colorType = buffer[25];
  // ColorType 4 = Grayscale+Alpha, ColorType 6 = RGBA
  let hasAlpha = colorType === 4 || colorType === 6;
  if (!hasAlpha) {
    // Check for tRNS transparency chunk (used in indexed/paletted transparent PNGs)
    let offset = 8;
    while (offset + 8 <= buffer.length) {
      const chunkLen = buffer.readUInt32BE(offset);
      const chunkType = buffer.subarray(offset + 4, offset + 8).toString('ascii');
      if (chunkType === 'tRNS') {
        hasAlpha = true;
        break;
      }
      if (chunkType === 'IDAT' || chunkType === 'IEND') break;
      offset += 12 + chunkLen;
    }
  }
  return { width, height, hasAlpha };
}

/**
 * Inspects WebP RIFF chunks (VP8X alpha flag / VP8L lossless alpha) to confirm dimensions and transparency support.
 */
function inspectWebpHeader(buffer: Buffer): { width: number; height: number; hasAlpha: boolean } {
  if (buffer.length < 30) {
    throw new Error('Corrupted WebP file.');
  }
  const chunkTag = buffer.subarray(12, 16).toString('ascii');
  if (chunkTag === 'VP8X') {
    const flags = buffer[20];
    const hasAlpha = Boolean(flags & 0x10);
    const width = 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16));
    const height = 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16));
    return { width, height, hasAlpha };
  }
  if (chunkTag === 'VP8L') {
    if (buffer[20] !== 0x2f) {
      throw new Error('Invalid lossless WebP header.');
    }
    const b0 = buffer[21];
    const b1 = buffer[22];
    const b2 = buffer[23];
    const b3 = buffer[24];
    const width = 1 + (((b1 & 0x3f) << 8) | b0);
    const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
    const hasAlpha = Boolean(b3 & 0x10);
    return { width, height, hasAlpha };
  }
  // Standard lossy VP8 without VP8X cannot carry an alpha channel
  throw new Error('WebP gift images must have a transparent background (alpha channel required).');
}

/**
 * Strictly validates transparent PNG or WebP gift artwork:
 * - Rejects JPEG, SVG, GIF, HTML, and opaque PNG/WebP files without an alpha channel.
 * - Enforces file size <= 2 MB and dimensions between 64x64 and 1024x1024.
 */
export function parseAndValidateGiftImageUpload(imageDataUrl: string): DecodedGiftImage {
  if (typeof imageDataUrl !== 'string' || !imageDataUrl.startsWith('data:image/')) {
    throw new Error('Please upload a transparent PNG or WebP image for your gift.');
  }
  const match = /^data:(image\/(?:png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(imageDataUrl.trim());
  if (!match) {
    throw new Error('Only transparent PNG and WebP formats are accepted for gift artwork.');
  }

  const declaredMime = match[1] as 'image/png' | 'image/webp';
  const cleanBase64 = match[2].replace(/\s+/g, '');
  const estimatedBytes = Math.ceil((cleanBase64.length * 3) / 4);
  if (estimatedBytes < 64 || estimatedBytes > MAX_GIFT_IMAGE_BYTES) {
    throw new Error('Gift image must be between 64 bytes and 2 MB.');
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length < 32 || buffer.length > MAX_GIFT_IMAGE_BYTES) {
    throw new Error('Gift image exceeds the 2 MB maximum file size.');
  }

  const isPng =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  const isWebp =
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if ((declaredMime === 'image/png' && !isPng) || (declaredMime === 'image/webp' && !isWebp)) {
    throw new Error('Uploaded gift image binary signature does not match PNG or WebP.');
  }

  const info = declaredMime === 'image/png' ? inspectPngHeader(buffer) : inspectWebpHeader(buffer);
  if (!info.hasAlpha) {
    throw new Error(
      'Gift image must have a transparent background (PNG RGBA/tRNS or transparent WebP required).'
    );
  }
  if (info.width < 64 || info.height < 64 || info.width > 1024 || info.height > 1024) {
    throw new Error(
      `Gift image dimensions (${info.width}×${info.height}) must be between 64×64 and 1024×1024 pixels.`
    );
  }

  return {
    buffer,
    mimeType: declaredMime,
    ext: declaredMime === 'image/png' ? 'png' : 'webp',
    width: info.width,
    height: info.height,
    hasAlphaChannel: true,
  };
}

export interface DecodedGiftVideo {
  buffer: Buffer;
  mimeType: 'video/mp4' | 'video/webm';
  ext: 'mp4' | 'webm';
  sizeBytes: number;
}

/**
 * Strictly validates optional custom gift animation video:
 * - Allowed formats: MP4 or WebM only (verified by real binary magic bytes).
 * - Strict maximum size: 3 MB (3,145,728 bytes). Anything above 3 MB is rejected.
 */
export function parseAndValidateGiftVideoUpload(
  videoDataUrl: string,
  durationSec?: number | null
): DecodedGiftVideo {
  if (typeof videoDataUrl !== 'string' || !videoDataUrl.startsWith('data:video/')) {
    throw new Error('Gift animation must be a valid MP4 or WebM video.');
  }
  const match = /^data:(video\/(?:mp4|webm));base64,([A-Za-z0-9+/=\s]+)$/.exec(videoDataUrl.trim());
  if (!match) {
    throw new Error('Unsupported animation video format. Allowed formats: MP4 and WebM.');
  }

  const declaredMime = match[1] as 'video/mp4' | 'video/webm';
  const cleanBase64 = match[2].replace(/\s+/g, '');
  const estimatedBytes = Math.ceil((cleanBase64.length * 3) / 4);
  if (estimatedBytes > MAX_GIFT_VIDEO_BYTES + 128) {
    throw new Error('Gift animation video exceeds the maximum allowed size of 3 MB.');
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length < 32) {
    throw new Error('Uploaded animation video is empty or corrupted.');
  }
  if (buffer.length > MAX_GIFT_VIDEO_BYTES) {
    throw new Error('Gift animation video exceeds the maximum allowed size of 3 MB.');
  }

  // Real binary signature validation
  const isMp4 = buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp';
  const isWebm =
    buffer.length >= 4 &&
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3;

  if ((declaredMime === 'video/mp4' && !isMp4) || (declaredMime === 'video/webm' && !isWebm)) {
    throw new Error('Uploaded animation video signature does not match a valid MP4 or WebM file.');
  }

  if (typeof durationSec === 'number' && Number.isFinite(durationSec)) {
    if (durationSec <= 0 || durationSec > 15) {
      throw new Error('Gift animation video duration must be between 0.5 and 15 seconds.');
    }
  }

  return {
    buffer,
    mimeType: declaredMime,
    ext: declaredMime === 'video/mp4' ? 'mp4' : 'webm',
    sizeBytes: buffer.length,
  };
}

export interface DecodedGiftAudio {
  buffer: Buffer;
  mimeType: 'audio/mpeg' | 'audio/wav' | 'audio/ogg' | 'audio/webm';
  ext: 'mp3' | 'wav' | 'ogg' | 'webm';
  sizeBytes: number;
}

/**
 * Strictly validates custom gift sound effects:
 * - Allowed formats: MP3, WAV, OGG, or WebM audio (verified by real binary magic bytes).
 * - Strict maximum size: 2 MB.
 */
export function parseAndValidateGiftAudioUpload(audioDataUrl: string): DecodedGiftAudio {
  if (typeof audioDataUrl !== 'string' || !audioDataUrl.startsWith('data:audio/')) {
    throw new Error('Gift sound must be a valid MP3, WAV, OGG, or WebM audio file.');
  }
  const match =
    /^data:(audio\/(?:mpeg|mp3|wav|x-wav|wave|ogg|webm))(?:;[^,]+)?;base64,([A-Za-z0-9+/=\s]+)$/i.exec(
      audioDataUrl.trim()
    );
  if (!match) {
    throw new Error('Unsupported gift sound format. Allowed formats: MP3, WAV, OGG, and WebM audio.');
  }

  const rawMime = match[1].toLowerCase();
  const cleanBase64 = match[2].replace(/\s+/g, '');
  const estimatedBytes = Math.ceil((cleanBase64.length * 3) / 4);
  if (estimatedBytes > MAX_GIFT_SOUND_BYTES + 128) {
    throw new Error('Gift sound file exceeds the maximum allowed size of 2 MB.');
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length < 16) {
    throw new Error('Uploaded gift sound file is empty or corrupted.');
  }
  if (buffer.length > MAX_GIFT_SOUND_BYTES) {
    throw new Error('Gift sound file exceeds the maximum allowed size of 2 MB.');
  }

  const isMp3 =
    (buffer.length >= 3 && buffer.subarray(0, 3).toString('ascii') === 'ID3') ||
    (buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0);
  const isWav =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WAVE';
  const isOgg = buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === 'OggS';
  const isWebm =
    buffer.length >= 4 &&
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3;

  if ((rawMime === 'audio/mpeg' || rawMime === 'audio/mp3') && isMp3) {
    return { buffer, mimeType: 'audio/mpeg', ext: 'mp3', sizeBytes: buffer.length };
  }
  if ((rawMime === 'audio/wav' || rawMime === 'audio/x-wav' || rawMime === 'audio/wave') && isWav) {
    return { buffer, mimeType: 'audio/wav', ext: 'wav', sizeBytes: buffer.length };
  }
  if (rawMime === 'audio/ogg' && isOgg) {
    return { buffer, mimeType: 'audio/ogg', ext: 'ogg', sizeBytes: buffer.length };
  }
  if (rawMime === 'audio/webm' && isWebm) {
    return { buffer, mimeType: 'audio/webm', ext: 'webm', sizeBytes: buffer.length };
  }

  throw new Error('Uploaded gift sound binary signature does not match a valid MP3, WAV, OGG, or WebM file.');
}

export function saveGiftMediaFile(
  media: DecodedGiftImage | DecodedGiftVideo | DecodedGiftAudio,
  kind: 'image' | 'animation' | 'sound'
): { assetId: string; filePath: string; publicUrl: string } {
  ensureGiftMediaDir();
  const prefix = kind === 'image' ? 'gimg' : kind === 'animation' ? 'ganim' : 'gsnd';
  const assetId = `${prefix}_${crypto.randomBytes(10).toString('hex')}.${media.ext}`;
  const resolved = path.resolve(GIFT_MEDIA_DIR, assetId);
  if (!resolved.startsWith(GIFT_MEDIA_DIR + path.sep)) {
    throw new Error('Invalid gift media storage path.');
  }
  const tmpPath = `${resolved}.tmp`;
  fs.writeFileSync(tmpPath, media.buffer);
  fs.renameSync(tmpPath, resolved);
  return {
    assetId,
    filePath: resolved,
    publicUrl: `/api/media/gift/${assetId}`,
  };
}

export function resolveGiftMediaFile(assetId: string): {
  filePath: string;
  mimeType: string;
} | null {
  if (typeof assetId !== 'string' || !SAFE_GIFT_MEDIA_RE.test(assetId)) {
    return null;
  }
  const resolved = path.resolve(GIFT_MEDIA_DIR, assetId);
  if (!resolved.startsWith(GIFT_MEDIA_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  const ext = path.extname(assetId).slice(1).toLowerCase();
  const mimeType =
    ext === 'webm' && assetId.startsWith('gsnd_') ? 'audio/webm' : GIFT_MEDIA_EXT_TO_MIME[ext];
  if (!mimeType) return null;
  return { filePath: resolved, mimeType };
}

export function deleteGiftMediaFile(assetId: string | null | undefined) {
  if (!assetId || !SAFE_GIFT_MEDIA_RE.test(assetId)) return;
  const resolved = path.resolve(GIFT_MEDIA_DIR, assetId);
  if (!resolved.startsWith(GIFT_MEDIA_DIR + path.sep)) return;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch (err) {
    console.warn('[RIVO GIFT MEDIA] Failed to delete gift asset:', err);
  }
}

// ============================================================================
// ROOM COVER IMAGE STORAGE (Strictly path-confined & moderated)
// ============================================================================
const ROOM_COVER_DIR = getWritableDataDir('room-covers');
const SAFE_ROOM_COVER_RE = /^rcov_[a-f0-9]{16,32}\.(jpg|png|webp)$/;

function ensureRoomCoverDir() {
  if (!fs.existsSync(ROOM_COVER_DIR)) {
    fs.mkdirSync(ROOM_COVER_DIR, { recursive: true });
  }
}

export function saveRoomCoverFile(image: DecodedUploadImage): {
  assetId: string;
  filePath: string;
  publicUrl: string;
} {
  ensureRoomCoverDir();
  const assetId = `rcov_${crypto.randomBytes(10).toString('hex')}.${image.ext}`;
  const resolved = path.resolve(ROOM_COVER_DIR, assetId);
  if (!resolved.startsWith(ROOM_COVER_DIR + path.sep)) {
    throw new Error('Invalid room cover storage path.');
  }
  const tmpPath = `${resolved}.tmp`;
  fs.writeFileSync(tmpPath, image.buffer);
  fs.renameSync(tmpPath, resolved);
  return {
    assetId,
    filePath: resolved,
    publicUrl: `/api/media/room-cover/${assetId}`,
  };
}

export function resolveRoomCoverFile(assetId: string): {
  filePath: string;
  mimeType: string;
} | null {
  if (typeof assetId !== 'string' || !SAFE_ROOM_COVER_RE.test(assetId)) {
    return null;
  }
  const resolved = path.resolve(ROOM_COVER_DIR, assetId);
  if (!resolved.startsWith(ROOM_COVER_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  const ext = path.extname(assetId).slice(1).toLowerCase();
  const mimeType =
    ext === 'jpg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : '';
  if (!mimeType) return null;
  return { filePath: resolved, mimeType };
}

export function deleteRoomCoverFile(assetId: string | null | undefined) {
  if (!assetId || !SAFE_ROOM_COVER_RE.test(assetId)) return;
  const resolved = path.resolve(ROOM_COVER_DIR, assetId);
  if (!resolved.startsWith(ROOM_COVER_DIR + path.sep)) return;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch (err) {
    console.warn('[RIVO ROOM COVER] Failed to delete room cover asset:', err);
  }
}

// ============================================================================
// SUPPORT TICKET SCREENSHOT STORAGE (Authenticated access, strictly confined)
// ============================================================================
const SUPPORT_MEDIA_DIR = getWritableDataDir('support-attachments');
const SAFE_SUPPORT_MEDIA_RE = /^sup_[a-f0-9]{16,32}\.(jpg|png|webp)$/;

function ensureSupportMediaDir() {
  if (!fs.existsSync(SUPPORT_MEDIA_DIR)) {
    fs.mkdirSync(SUPPORT_MEDIA_DIR, { recursive: true });
  }
}

export function saveSupportAttachmentFile(image: DecodedUploadImage): {
  assetId: string;
  filePath: string;
  publicUrl: string;
} {
  ensureSupportMediaDir();
  const assetId = `sup_${crypto.randomBytes(10).toString('hex')}.${image.ext}`;
  const resolved = path.resolve(SUPPORT_MEDIA_DIR, assetId);
  if (!resolved.startsWith(SUPPORT_MEDIA_DIR + path.sep)) {
    throw new Error('Invalid support attachment storage path.');
  }
  const tmpPath = `${resolved}.tmp`;
  fs.writeFileSync(tmpPath, image.buffer);
  fs.renameSync(tmpPath, resolved);
  return {
    assetId,
    filePath: resolved,
    publicUrl: `/api/media/support/${assetId}`,
  };
}

export function resolveSupportAttachmentFile(assetId: string): {
  filePath: string;
  mimeType: string;
} | null {
  if (typeof assetId !== 'string' || !SAFE_SUPPORT_MEDIA_RE.test(assetId)) {
    return null;
  }
  const resolved = path.resolve(SUPPORT_MEDIA_DIR, assetId);
  if (!resolved.startsWith(SUPPORT_MEDIA_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  const ext = path.extname(assetId).slice(1).toLowerCase();
  const mimeType =
    ext === 'jpg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : '';
  if (!mimeType) return null;
  return { filePath: resolved, mimeType };
}

// ============================================================================
// MOMENTS PHOTO & VIDEO CONFINED STORAGE (MAX 9 PHOTOS OR 1 VIDEO <= 60s / 50MB)
// ============================================================================
const MOMENT_MEDIA_DIR = getWritableDataDir('moment-media');
const SAFE_MOMENT_MEDIA_RE =
  /^(mimg_[a-f0-9]{20}\.(jpg|jpeg|png|webp)|mvid_[a-f0-9]{20}\.(mp4|webm|mov))$/;
export const MAX_MOMENT_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB max
export const MAX_MOMENT_VIDEO_DURATION_SEC = 60; // 60 seconds max

const MOMENT_MEDIA_EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
};

function ensureMomentMediaDir() {
  if (!fs.existsSync(MOMENT_MEDIA_DIR)) {
    fs.mkdirSync(MOMENT_MEDIA_DIR, { recursive: true });
  }
}

export function saveMomentImageFile(image: DecodedUploadImage): {
  assetId: string;
  filePath: string;
  publicUrl: string;
} {
  ensureMomentMediaDir();
  const safeExt = image.ext;
  const assetId = `mimg_${crypto.randomBytes(10).toString('hex')}.${safeExt}`;
  const resolved = path.resolve(MOMENT_MEDIA_DIR, assetId);
  if (!resolved.startsWith(MOMENT_MEDIA_DIR + path.sep)) {
    throw new Error('Invalid moment photo storage target path.');
  }
  const tmpPath = `${resolved}.tmp`;
  fs.writeFileSync(tmpPath, image.buffer);
  fs.renameSync(tmpPath, resolved);
  return {
    assetId,
    filePath: resolved,
    publicUrl: `/api/media/moments/${assetId}`,
  };
}

function detectMomentVideoMagic(buffer: Buffer): {
  ext: 'mp4' | 'webm' | 'mov';
  mimeType: 'video/mp4' | 'video/webm' | 'video/quicktime';
} | null {
  if (!buffer || buffer.length < 16) return null;
  // WebM / Matroska EBML header: 1A 45 DF A3
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return { ext: 'webm', mimeType: 'video/webm' };
  }
  // ISO Base Media File Format (MP4 / QuickTime MOV): 'ftyp' at bytes 4..7
  if (
    buffer[4] === 0x66 &&
    buffer[5] === 0x74 &&
    buffer[6] === 0x79 &&
    buffer[7] === 0x70
  ) {
    const brand = buffer.subarray(8, 12).toString('ascii');
    if (brand === 'qt  ') {
      return { ext: 'mov', mimeType: 'video/quicktime' };
    }
    return { ext: 'mp4', mimeType: 'video/mp4' };
  }
  return null;
}

export function validateAndSaveMomentVideoBuffer(params: {
  buffer: Buffer;
  declaredMimeType?: string;
  durationSec?: number | null;
}): {
  assetId: string;
  filePath: string;
  publicUrl: string;
  mimeType: 'video/mp4' | 'video/webm' | 'video/quicktime';
  durationSec: number | null;
} {
  const { buffer, durationSec } = params;
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
    throw new Error('Video file is empty or corrupted.');
  }
  if (buffer.length > MAX_MOMENT_VIDEO_BYTES) {
    throw new Error('Video exceeds the 50 MB size limit.');
  }
  if (
    typeof durationSec === 'number' &&
    Number.isFinite(durationSec) &&
    durationSec > MAX_MOMENT_VIDEO_DURATION_SEC
  ) {
    throw new Error('Video exceeds the 60 second duration limit.');
  }
  const detected = detectMomentVideoMagic(buffer);
  if (!detected) {
    throw new Error('Unsupported video format. Please upload an MP4, MOV, or WebM video.');
  }
  ensureMomentMediaDir();
  const assetId = `mvid_${crypto.randomBytes(10).toString('hex')}.${detected.ext}`;
  const resolved = path.resolve(MOMENT_MEDIA_DIR, assetId);
  if (!resolved.startsWith(MOMENT_MEDIA_DIR + path.sep)) {
    throw new Error('Invalid moment video storage target path.');
  }
  const tmpPath = `${resolved}.tmp`;
  fs.writeFileSync(tmpPath, buffer);
  fs.renameSync(tmpPath, resolved);
  return {
    assetId,
    filePath: resolved,
    publicUrl: `/api/media/moments/${assetId}`,
    mimeType: detected.mimeType,
    durationSec:
      typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0
        ? Math.min(MAX_MOMENT_VIDEO_DURATION_SEC, Math.round(durationSec * 10) / 10)
        : null,
  };
}

export function resolveMomentMediaFile(assetId: string): {
  filePath: string;
  mimeType: string;
} | null {
  if (typeof assetId !== 'string' || !SAFE_MOMENT_MEDIA_RE.test(assetId)) {
    return null;
  }
  const resolved = path.resolve(MOMENT_MEDIA_DIR, assetId);
  if (!resolved.startsWith(MOMENT_MEDIA_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  const ext = path.extname(assetId).slice(1).toLowerCase();
  const mimeType = MOMENT_MEDIA_EXT_TO_MIME[ext];
  if (!mimeType) return null;
  return { filePath: resolved, mimeType };
}

export function extractMomentAssetIdFromUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  if (!url.startsWith('/api/media/moments/')) return null;
  const assetId = url.slice('/api/media/moments/'.length);
  return SAFE_MOMENT_MEDIA_RE.test(assetId) ? assetId : null;
}

export function deleteMomentMediaFile(assetIdOrUrl: string | null | undefined) {
  if (!assetIdOrUrl) return;
  const assetId = assetIdOrUrl.startsWith('/api/media/moments/')
    ? extractMomentAssetIdFromUrl(assetIdOrUrl)
    : assetIdOrUrl;
  if (!assetId || !SAFE_MOMENT_MEDIA_RE.test(assetId)) return;
  const resolved = path.resolve(MOMENT_MEDIA_DIR, assetId);
  if (!resolved.startsWith(MOMENT_MEDIA_DIR + path.sep)) return;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch (err) {
    console.warn('[RIVO MOMENT MEDIA] Failed to delete moment asset:', err);
  }
}

// ============================================================================
// FAMILY EMBLEM & EVENT BADGE ARTWORK STORAGE (Path-confined & moderated)
// ============================================================================
const FAMILY_EMBLEM_DIR = getWritableDataDir('family-emblems');
const SAFE_FAMILY_EMBLEM_RE = /^femb_[a-f0-9]{20}\.(jpg|jpeg|png|webp)$/;

const BADGE_ART_DIR = getWritableDataDir('badge-art');
const SAFE_BADGE_ART_RE = /^bdg_[a-f0-9]{20}\.(jpg|jpeg|png|webp)$/;

function ensureFamilyEmblemDir() {
  if (!fs.existsSync(FAMILY_EMBLEM_DIR)) {
    fs.mkdirSync(FAMILY_EMBLEM_DIR, { recursive: true });
  }
}

function ensureBadgeArtDir() {
  if (!fs.existsSync(BADGE_ART_DIR)) {
    fs.mkdirSync(BADGE_ART_DIR, { recursive: true });
  }
}

export async function moderateFamilyEmblemImage(
  image: DecodedUploadImage
): Promise<ImageModerationVerdict> {
  return runResilientVisionModeration({
    image,
    prompt: buildBalancedModerationPrompt('family emblem'),
    label: 'family emblem',
    schemaSafeDescription:
      'True unless the family emblem clearly shows SEXUAL, MINOR_SAFETY, GRAPHIC_VIOLENCE, HATE, or HARD_DRUGS content.',
  });
}

export async function moderateBadgeArtImage(
  image: DecodedUploadImage
): Promise<ImageModerationVerdict> {
  return runResilientVisionModeration({
    image,
    prompt: buildBalancedModerationPrompt('event badge artwork'),
    label: 'event badge artwork',
    schemaSafeDescription:
      'True unless the event badge artwork clearly shows SEXUAL, MINOR_SAFETY, GRAPHIC_VIOLENCE, HATE, or HARD_DRUGS content.',
  });
}

export function saveFamilyEmblemFile(image: DecodedUploadImage): {
  assetId: string;
  filePath: string;
  publicUrl: string;
} {
  ensureFamilyEmblemDir();
  const assetId = `femb_${crypto.randomBytes(10).toString('hex')}.${image.ext}`;
  const resolved = path.resolve(FAMILY_EMBLEM_DIR, assetId);
  if (!resolved.startsWith(FAMILY_EMBLEM_DIR + path.sep)) {
    throw new Error('Invalid family emblem storage path.');
  }
  const tmpPath = `${resolved}.tmp`;
  fs.writeFileSync(tmpPath, image.buffer);
  fs.renameSync(tmpPath, resolved);
  return {
    assetId,
    filePath: resolved,
    publicUrl: `/api/media/family-emblem/${assetId}`,
  };
}

export function resolveFamilyEmblemFile(assetId: string): {
  filePath: string;
  mimeType: string;
} | null {
  if (typeof assetId !== 'string' || !SAFE_FAMILY_EMBLEM_RE.test(assetId)) {
    return null;
  }
  const resolved = path.resolve(FAMILY_EMBLEM_DIR, assetId);
  if (!resolved.startsWith(FAMILY_EMBLEM_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  const ext = path.extname(assetId).slice(1).toLowerCase();
  const mimeType = EXT_TO_MIME[ext];
  if (!mimeType) return null;
  return { filePath: resolved, mimeType };
}

export function saveBadgeArtFile(image: DecodedUploadImage): {
  assetId: string;
  filePath: string;
  publicUrl: string;
} {
  ensureBadgeArtDir();
  const assetId = `bdg_${crypto.randomBytes(10).toString('hex')}.${image.ext}`;
  const resolved = path.resolve(BADGE_ART_DIR, assetId);
  if (!resolved.startsWith(BADGE_ART_DIR + path.sep)) {
    throw new Error('Invalid badge artwork storage path.');
  }
  const tmpPath = `${resolved}.tmp`;
  fs.writeFileSync(tmpPath, image.buffer);
  fs.renameSync(tmpPath, resolved);
  return {
    assetId,
    filePath: resolved,
    publicUrl: `/api/media/badge-art/${assetId}`,
  };
}

export function resolveBadgeArtFile(assetId: string): {
  filePath: string;
  mimeType: string;
} | null {
  if (typeof assetId !== 'string' || !SAFE_BADGE_ART_RE.test(assetId)) {
    return null;
  }
  const resolved = path.resolve(BADGE_ART_DIR, assetId);
  if (!resolved.startsWith(BADGE_ART_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  const ext = path.extname(assetId).slice(1).toLowerCase();
  const mimeType = EXT_TO_MIME[ext];
  if (!mimeType) return null;
  return { filePath: resolved, mimeType };
}

/**
 * Removes orphaned upload files older than `minAgeMs` (default 24h) that are no longer
 * referenced by any active user, room, couple, gift, moment, family, badge, or support ticket record.
 */
export function cleanupOrphanedUploads(
  referencedAssetIds: Set<string>,
  minAgeMs: number = 24 * 60 * 60 * 1000
): { scanned: number; deleted: number } {
  const dirs = [
    BG_STORAGE_DIR,
    PROFILE_MEDIA_DIR,
    PENDING_PROFILE_MEDIA_DIR,
    ROOM_COVER_DIR,
    SUPPORT_MEDIA_DIR,
    MOMENT_MEDIA_DIR,
    FAMILY_EMBLEM_DIR,
    BADGE_ART_DIR,
  ];
  const nowMs = Date.now();
  let scanned = 0;
  let deleted = 0;

  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    let entries: string[] = [];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const fileName of entries) {
      if (fileName.startsWith('.')) continue;
      scanned += 1;
      const fullPath = path.resolve(dir, fileName);
      if (!fullPath.startsWith(dir + path.sep)) continue;
      if (referencedAssetIds.has(fileName)) continue;
      try {
        const stat = fs.statSync(fullPath);
        if (!stat.isFile()) continue;
        const ageMs = nowMs - stat.mtimeMs;
        const isStaleTmp = fileName.endsWith('.tmp') && ageMs > 60 * 60 * 1000;
        if (isStaleTmp || ageMs >= minAgeMs) {
          fs.unlinkSync(fullPath);
          deleted += 1;
        }
      } catch {
        // Ignore transient unlink/stat errors
      }
    }
  }

  return { scanned, deleted };
}
