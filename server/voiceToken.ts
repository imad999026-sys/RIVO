import crypto from 'crypto';
import { SignJWT } from 'jose';
import agoraTokenPkg from 'agora-token';
import { ROOM_INVITE_CONFIG, VOICE_CONFIG, type VoiceProviderType } from '../src/config/voiceConfig';

const { RtcTokenBuilder, RtcRole } = agoraTokenPkg as unknown as {
  RtcTokenBuilder: {
    buildTokenWithUserAccount: (
      appId: string,
      appCertificate: string,
      channelName: string,
      account: string,
      role: number,
      tokenExpire: number,
      privilegeExpire: number
    ) => string;
  };
  RtcRole: {
    PUBLISHER: number;
    SUBSCRIBER: number;
  };
};

export type VoiceTokenRole = 'publisher' | 'subscriber';

export interface VoiceTokenResponse {
  configured: boolean;
  provider: VoiceProviderType;
  roomId?: string;
  channelId: string;
  role: VoiceTokenRole;
  agoraRole?: 'PUBLISHER' | 'SUBSCRIBER';
  uid: string;
  token?: string;
  appId?: string;
  url?: string;
  expiresAtMs?: number;
  ttlSec?: number;
  renewBeforeSec?: number;
  error?: string;
  requiredEnv?: string[];
  missingEnv?: string[];
}

export function sanitizeAgoraChannelId(rawRoomId: string): string {
  const trimmed = String(rawRoomId || '').trim();
  // Agora RTC channel names must be 1..64 ASCII bytes from the documented safe set.
  const isAgoraSafe =
    trimmed.length > 0 &&
    Buffer.byteLength(trimmed, 'utf8') <= 64 &&
    /^[a-zA-Z0-9 !#$%&()+\-:;<=.>?@[\]^_{}|~,]+$/.test(trimmed);
  if (isAgoraSafe) return trimmed;
  const hash = crypto.createHash('sha256').update(trimmed).digest('hex').slice(0, 40);
  return `rivo_${hash}`;
}

function stripOptionalEnvQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function readEnvWithCaseFallback(canonicalName: string): string {
  const direct = stripOptionalEnvQuotes(String(process.env[canonicalName] || ''));
  if (direct) return direct;
  const targetUpper = canonicalName.toUpperCase();
  for (const [key, val] of Object.entries(process.env)) {
    if (key.toUpperCase() === targetUpper && typeof val === 'string' && val.trim()) {
      const cleaned = stripOptionalEnvQuotes(val);
      if (cleaned) return cleaned;
    }
  }
  return '';
}

function getAgoraEnvCredentials(): { appId: string; appCert: string } {
  return {
    appId: readEnvWithCaseFallback('AGORA_APP_ID'),
    appCert: readEnvWithCaseFallback('AGORA_APP_CERTIFICATE'),
  };
}

export function isAgoraVoiceConfigured(): boolean {
  const { appId, appCert } = getAgoraEnvCredentials();
  return /^[0-9a-fA-F]{32}$/.test(appId) && /^[0-9a-fA-F]{32}$/.test(appCert);
}

export function resolveVoiceProvider(): VoiceProviderType {
  const explicit = stripOptionalEnvQuotes(String(process.env.VOICE_PROVIDER || '')).toLowerCase();
  if (explicit === 'agora') return 'agora';
  if (explicit === 'livekit') return 'livekit';

  // Agora is the primary/default voice provider for RIVO rooms.
  const { appId, appCert } = getAgoraEnvCredentials();
  if (appId && appCert) return 'agora';

  return VOICE_CONFIG.voiceProvider === 'livekit' ? 'livekit' : 'agora';
}

export function getVoiceProviderStatus(): {
  provider: VoiceProviderType;
  configured: boolean;
  requiredEnv: string[];
  missingEnv: string[];
  error?: string;
} {
  const provider = resolveVoiceProvider();
  if (process.env.VOICE_ENGINE_DISABLED === 'true') {
    const reqEnv =
      provider === 'agora'
        ? ['AGORA_APP_ID', 'AGORA_APP_CERTIFICATE']
        : ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'];
    return {
      provider,
      configured: false,
      requiredEnv: reqEnv,
      missingEnv: reqEnv,
      error: 'Voice is not configured (VOICE_ENGINE_DISABLED=true on server).',
    };
  }

  if (provider === 'agora') {
    const { appId, appCert } = getAgoraEnvCredentials();
    const missingEnv: string[] = [];
    if (!appId) missingEnv.push('AGORA_APP_ID');
    if (!appCert) missingEnv.push('AGORA_APP_CERTIFICATE');
    if (missingEnv.length > 0) {
      return {
        provider,
        configured: false,
        requiredEnv: ['AGORA_APP_ID', 'AGORA_APP_CERTIFICATE'],
        missingEnv,
        error: `Voice is not configured. Missing server env: ${missingEnv.join(', ')}.`,
      };
    }
    if (!/^[0-9a-fA-F]{32}$/.test(appId) || !/^[0-9a-fA-F]{32}$/.test(appCert)) {
      return {
        provider,
        configured: false,
        requiredEnv: ['AGORA_APP_ID', 'AGORA_APP_CERTIFICATE'],
        missingEnv: [],
        error: 'Agora App ID or App Certificate format is invalid (expected 32-char hex string).',
      };
    }
    return {
      provider,
      configured: true,
      requiredEnv: ['AGORA_APP_ID', 'AGORA_APP_CERTIFICATE'],
      missingEnv: [],
    };
  }

  const lkUrl = stripOptionalEnvQuotes(String(process.env.LIVEKIT_URL || ''));
  const lkKey = stripOptionalEnvQuotes(String(process.env.LIVEKIT_API_KEY || ''));
  const lkSecret = stripOptionalEnvQuotes(String(process.env.LIVEKIT_API_SECRET || ''));
  const missingLk: string[] = [];
  if (!lkUrl) missingLk.push('LIVEKIT_URL');
  if (!lkKey) missingLk.push('LIVEKIT_API_KEY');
  if (!lkSecret) missingLk.push('LIVEKIT_API_SECRET');
  if (missingLk.length > 0) {
    return {
      provider,
      configured: false,
      requiredEnv: ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'],
      missingEnv: missingLk,
      error: `Voice is not configured. Missing server env: ${missingLk.join(', ')}.`,
    };
  }
  return {
    provider,
    configured: true,
    requiredEnv: ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'],
    missingEnv: [],
  };
}

/**
 * Generates a real, short-lived RTC token for the configured voice provider (Agora default).
 * - Channel id is derived deterministically from `roomId` (never room type/mode), so Normal <-> Video conversion never drops audio.
 * - Role is strictly server-determined ('publisher' ONLY when seated / match participant & not muted by admin; otherwise 'subscriber').
 * - Expiry is up to 1 hour (3600s), renewed by clients 5 minutes (300s) before it ends.
 * - Reads AGORA_APP_ID and AGORA_APP_CERTIFICATE strictly from server environment variables.
 * - Never fakes voice when provider credentials are absent.
 */
export async function issueVoiceRoomToken(params: {
  roomId: string;
  uid: string;
  displayName: string;
  role: VoiceTokenRole;
  ttlSec?: number;
}): Promise<VoiceTokenResponse> {
  const status = getVoiceProviderStatus();
  const rawChannelId = String(params.roomId || '').trim();
  const channelId = status.provider === 'agora' ? sanitizeAgoraChannelId(rawChannelId) : rawChannelId;
  const uid = String(params.uid || '').trim().slice(0, 255);
  const ttlSec = Math.max(60, Math.min(3600, params.ttlSec || VOICE_CONFIG.tokenTtlSec));
  const renewBeforeSec = Math.min(VOICE_CONFIG.tokenRenewBeforeSec, Math.floor(ttlSec / 2));

  if (!status.configured) {
    return {
      configured: false,
      provider: status.provider,
      roomId: rawChannelId,
      channelId,
      role: params.role,
      agoraRole: params.role === 'publisher' ? 'PUBLISHER' : 'SUBSCRIBER',
      uid,
      error: status.error || 'Voice is not configured',
      requiredEnv: status.requiredEnv,
      missingEnv: status.missingEnv,
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAtMs = (nowSec + ttlSec) * 1000;

  if (status.provider === 'agora') {
    const { appId, appCert } = getAgoraEnvCredentials();
    const agoraRole = params.role === 'publisher' ? RtcRole.PUBLISHER : RtcRole.SUBSCRIBER;
    // agora-token v2.x RtcTokenBuilder.buildTokenWithUserAccount takes duration in seconds (3600 = 1 hour)
    const token = RtcTokenBuilder.buildTokenWithUserAccount(
      appId,
      appCert,
      channelId,
      uid,
      agoraRole,
      ttlSec,
      ttlSec
    );
    return {
      configured: true,
      provider: 'agora',
      roomId: rawChannelId,
      channelId,
      role: params.role,
      agoraRole: params.role === 'publisher' ? 'PUBLISHER' : 'SUBSCRIBER',
      uid,
      appId,
      token,
      expiresAtMs,
      ttlSec,
      renewBeforeSec,
    };
  }

  // LiveKit provider
  const lkUrl = String(process.env.LIVEKIT_URL || '').trim();
  const lkKey = String(process.env.LIVEKIT_API_KEY || '').trim();
  const lkSecret = String(process.env.LIVEKIT_API_SECRET || '').trim();
  const secretKey = new TextEncoder().encode(lkSecret);
  const canPublish = params.role === 'publisher';

  const token = await new SignJWT({
    video: {
      roomJoin: true,
      room: channelId,
      canPublish,
      canSubscribe: true,
      canPublishData: true,
    },
    name: params.displayName || params.uid,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(lkKey)
    .setSubject(params.uid)
    .setIssuedAt(nowSec)
    .setExpirationTime(nowSec + ttlSec)
    .sign(secretKey);

  return {
    configured: true,
    provider: 'livekit',
    roomId: rawChannelId,
    channelId,
    role: params.role,
    uid: params.uid,
    url: lkUrl,
    token,
    expiresAtMs,
    ttlSec,
  };
}

// ============================================================================
// SINGLE-USE SIGNED ROOM INVITE TOKENS (HMAC-SHA256)
// Allows an invited friend to join a PIN-locked room ONCE without entering PIN.
// ============================================================================
const EPHEMERAL_INVITE_SECRET = crypto.randomBytes(32).toString('hex');

function getInviteSigningSecret(): string {
  return (
    String(process.env.ROOM_INVITE_TOKEN_SECRET || '').trim() ||
    String(process.env.JWT_SECRET || '').trim() ||
    String(process.env.SESSION_SECRET || '').trim() ||
    EPHEMERAL_INVITE_SECRET
  );
}

export interface SignedRoomInvitePayload {
  inviteId: string;
  roomId: string;
  inviterUid: string;
  targetUid: string;
  nonce: string;
  exp: number;
}

export function signRoomInviteToken(params: {
  inviteId: string;
  roomId: string;
  inviterUid: string;
  targetUid: string;
  ttlMs?: number;
}): { token: string; expiresAtMs: number; nonce: string } {
  const nonce = crypto.randomBytes(12).toString('hex');
  const expiresAtMs = Date.now() + (params.ttlMs || ROOM_INVITE_CONFIG.inviteTokenTtlMs);
  const payload: SignedRoomInvitePayload = {
    inviteId: params.inviteId,
    roomId: params.roomId,
    inviterUid: params.inviterUid,
    targetUid: params.targetUid,
    nonce,
    exp: expiresAtMs,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getInviteSigningSecret())
    .update(body)
    .digest('base64url');
  return {
    token: `${body}.${sig}`,
    expiresAtMs,
    nonce,
  };
}

export function verifyRoomInviteToken(token: string): SignedRoomInvitePayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getInviteSigningSecret())
    .update(body)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SignedRoomInvitePayload;
    if (
      !parsed ||
      typeof parsed.inviteId !== 'string' ||
      typeof parsed.roomId !== 'string' ||
      typeof parsed.inviterUid !== 'string' ||
      typeof parsed.targetUid !== 'string' ||
      typeof parsed.nonce !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
