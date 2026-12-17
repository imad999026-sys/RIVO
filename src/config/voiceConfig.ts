export type VoiceProviderType = 'agora' | 'livekit';

export const VOICE_CONFIG = {
  /**
   * Active real-time voice provider ("agora" default, or "livekit" if explicitly configured).
   * Server reads AGORA_APP_ID and AGORA_APP_CERTIFICATE strictly from environment variables.
   */
  voiceProvider: 'agora' as VoiceProviderType,
  /** Agora RTC token TTL in seconds (1 hour = 3600s). */
  tokenTtlSec: 3600,
  /** Renew RTC token 5 minutes (300s) before expiry. */
  tokenRenewBeforeSec: 300,
  /** Normalized 0..100 audio level threshold to trigger the speaking ring glow. */
  speakingThreshold: 12,
  /** Maximum concurrent listeners + speakers allowed in a single room. */
  maxRoomParticipants: 100,
} as const;

export const ROOM_INVITE_CONFIG = {
  /** Per-friend invite cooldown in seconds. */
  cooldownSec: 30,
  /** Maximum room invites one sender can send per rolling 60-second window. */
  maxInvitesPerMinute: 10,
  /** Maximum active (unexpired, unused) pending invites per target user. */
  maxPendingPerTarget: 5,
  /** Single-use signed invite token lifetime in milliseconds (30 minutes). */
  inviteTokenTtlMs: 30 * 60_000,
} as const;
