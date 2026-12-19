import type {
  IAgoraRTCClient,
  IAgoraRTCRemoteUser,
  IMicrophoneAudioTrack,
} from 'agora-rtc-sdk-ng';
import type {
  LocalAudioTrack,
  Participant,
  RemoteAudioTrack,
  RemoteParticipant,
  RemoteTrack,
  Room as LiveKitRoom,
} from 'livekit-client';
import { VOICE_CONFIG } from '../config/voiceConfig';
import type {
  MicPermissionStatus,
  VoiceConnectionState,
  VoiceDiagnosticsSnapshot,
  VoiceProviderType,
  VoiceSubscribedUserStats,
} from '../types/rivo';

export interface VoiceTokenPayload {
  configured: boolean;
  provider: VoiceProviderType;
  roomId?: string;
  channelId: string;
  role: 'publisher' | 'subscriber';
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
  isSeated?: boolean;
  isMutedByAdmin?: boolean;
  micsUnavailable?: boolean;
}

export interface VoiceAdapterCallbacks {
  onStateChange?: (snapshot: VoiceDiagnosticsSnapshot) => void;
  onAudioLevels?: (levels: Record<string, number>, speakingUids: Set<string>) => void;
  onRequestTokenRefresh?: (channelId: string) => Promise<VoiceTokenPayload | null>;
  resolveUsername?: (uid: string) => string;
}

/**
 * Queries current browser microphone permission state without prompting the user.
 */
export async function queryMicPermissionState(): Promise<MicPermissionStatus> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unsupported';
  }
  try {
    if (navigator.permissions?.query) {
      const status = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      if (status.state === 'granted') return 'granted';
      if (status.state === 'denied') return 'denied';
      return 'prompt';
    }
  } catch {
    // Safari / WebView may not support permissions.query({ name: 'microphone' })
  }
  return 'prompt';
}

/**
 * Plays a clean, pleasant two-tone test chime via Web Audio API for Voice Diagnostics.
 */
export async function playVoiceDiagnosticTestTone(): Promise<{ ok: boolean; error?: string }> {
  if (typeof window === 'undefined') {
    return { ok: false, error: 'Audio playback is unavailable in this environment.' };
  }
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) {
    return { ok: false, error: 'Web Audio API is not supported on this device.' };
  }
  try {
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const now = ctx.currentTime;
    const playNote = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.18, now + startOffset + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };
    playNote(523.25, 0, 0.2); // C5
    playNote(659.25, 0.16, 0.28); // E5
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 650);
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Speaker test failed.' };
  }
}

/**
 * Attempts to route an HTMLAudioElement to the device loudspeaker (especially Android/Chromium).
 */
async function preferLoudspeakerOutput(el: HTMLAudioElement): Promise<void> {
  try {
    const anyEl = el as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    if (typeof anyEl.setSinkId !== 'function') return;
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const devices = await navigator.mediaDevices.enumerateDevices();
    const outputs = devices.filter((d) => d.kind === 'audiooutput');
    const speaker =
      outputs.find((d) => /speaker|loudspeaker|speakerphone/i.test(d.label)) ||
      outputs.find((d) => d.deviceId === 'default');
    if (speaker?.deviceId) {
      await anyEl.setSinkId(speaker.deviceId);
    }
  } catch {
    // Non-fatal: browser handles default speaker routing
  }
}

/**
 * Routes an Agora remote audio track to the loudspeaker on Android / Chromium when supported.
 */
async function preferAgoraLoudspeaker(
  AgoraRTC: { getPlaybackDevices?: () => Promise<MediaDeviceInfo[]> },
  audioTrack: { setPlaybackDevice?: (deviceId: string) => Promise<void> } | undefined
): Promise<void> {
  if (!audioTrack || typeof audioTrack.setPlaybackDevice !== 'function') return;
  try {
    const devices =
      typeof AgoraRTC.getPlaybackDevices === 'function'
        ? await AgoraRTC.getPlaybackDevices()
        : navigator.mediaDevices?.enumerateDevices
          ? (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput')
          : [];
    if (!devices.length) return;
    const speaker =
      devices.find((d) => /speaker|loudspeaker|speakerphone/i.test(d.label)) ||
      devices.find((d) => d.deviceId === 'default') ||
      devices[0];
    if (speaker?.deviceId) {
      await audioTrack.setPlaybackDevice(speaker.deviceId);
    }
  } catch {
    // Non-fatal on browsers without setSinkId / setPlaybackDevice support (e.g. iOS Safari)
  }
}

/**
 * Single-file unified Real Voice Provider Adapter supporting both Agora (default) and LiveKit.
 * - Channel ID is always `roomId` (never room type or mode).
 * - Never fakes voice when provider credentials are missing.
 * - Asks for microphone permission ONLY when publishing (taking a seat).
 * - Noise suppression + echo cancellation + auto gain control ON.
 * - Auto-reconnect, automatic token renewal before expiry, autoplay unlock, and real audio levels.
 */
export class VoiceProviderAdapter {
  private provider: VoiceProviderType = VOICE_CONFIG.voiceProvider;
  private configured = false;
  private connectionState: VoiceConnectionState = 'offline';
  private channelId: string | null = null;
  private rawRoomId: string | null = null;
  private localUid: string | null = null;
  private role: 'publisher' | 'subscriber' | 'none' = 'none';
  private micPermission: MicPermissionStatus = 'prompt';
  private isPublishing = false;
  private isMicMuted = true;
  private isSpeakerMuted = false;
  private speakerVolume = 100;
  private autoplayBlocked = false;
  private lastError: string | null = null;
  private missingEnv: string[] = [];
  private tokenExpiresAtMs: number | null = null;
  private localAudioLevel = 0;

  private callbacks: VoiceAdapterCallbacks = {};
  private renewTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private intentionalDisconnect = false;
  private sessionEpoch = 0;
  private opQueue: Promise<unknown> = Promise.resolve();
  private renewBeforeSec: number = VOICE_CONFIG.tokenRenewBeforeSec;
  private lastInputDeviceId?: string;
  private levelPollTimer: number | null = null;
  private remoteLevels = new Map<string, number>();
  private remoteMuted = new Map<string, boolean>();
  private subscribedRemoteUids = new Set<string>();

  // Agora handles
  private agoraClient: IAgoraRTCClient | null = null;
  private agoraMicTrack: IMicrophoneAudioTrack | null = null;
  private agoraRemoteUsers = new Map<string, IAgoraRTCRemoteUser>();

  // LiveKit handles
  private lkRoom: LiveKitRoom | null = null;
  private lkAudioEls = new Map<string, HTMLAudioElement>();
  private lkAnalysers = new Map<
    string,
    { ctx: AudioContext; analyser: AnalyserNode; data: Uint8Array<ArrayBuffer> }
  >();
  private lkCurrentTokenCanPublish = false;

  constructor(callbacks?: VoiceAdapterCallbacks) {
    if (callbacks) {
      this.callbacks = callbacks;
    }
    void queryMicPermissionState().then((perm) => {
      this.micPermission = perm;
      this.emitState();
    });
  }

  private enqueueVoiceOp<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.opQueue.then(fn, fn);
    this.opQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  public setCallbacks(callbacks: VoiceAdapterCallbacks) {
    this.callbacks = callbacks;
  }

  public setUnconfigured(
    provider: VoiceProviderType,
    reason = 'Voice is not configured',
    micPermission?: MicPermissionStatus,
    missingEnv?: string[]
  ) {
    this.sessionEpoch += 1;
    this.intentionalDisconnect = true;
    this.clearRenewalTimer();
    this.clearReconnectTimer();
    this.provider = provider;
    if (micPermission) {
      this.micPermission = micPermission;
    }
    this.configured = false;
    this.connectionState = 'not_configured';
    this.lastError = reason;
    this.missingEnv = Array.isArray(missingEnv) ? missingEnv : [];
    this.isPublishing = false;
    this.isMicMuted = true;
    this.localAudioLevel = 0;
    this.emitState();
  }

  public setLastError(reason: string | null) {
    this.lastError = reason;
    this.emitState();
  }

  public syncProviderStatus(
    provider: VoiceProviderType,
    configured: boolean,
    error?: string | null,
    micPermission?: MicPermissionStatus,
    missingEnv?: string[]
  ) {
    this.provider = provider;
    if (micPermission) {
      this.micPermission = micPermission;
    }
    this.configured = configured;
    if (!configured) {
      if (!this.channelId || this.connectionState === 'offline' || this.connectionState === 'not_configured') {
        this.connectionState = 'not_configured';
      }
      this.lastError = error || 'Voice is not configured';
      this.missingEnv = Array.isArray(missingEnv) ? missingEnv : [];
    } else {
      if (this.connectionState === 'not_configured') {
        this.connectionState = 'offline';
      }
      if (this.lastError?.startsWith('Voice is not configured')) {
        this.lastError = null;
      }
      this.missingEnv = [];
    }
    this.emitState();
  }

  public getDiagnostics(): VoiceDiagnosticsSnapshot {
    const subscribedUsers: VoiceSubscribedUserStats[] = [];
    let maxRemoteLevel = 0;
    for (const uid of this.subscribedRemoteUids) {
      const muted = Boolean(this.remoteMuted.get(uid));
      const level = muted ? 0 : Math.round(this.remoteLevels.get(uid) || 0);
      if (level > maxRemoteLevel) maxRemoteLevel = level;
      subscribedUsers.push({
        uid,
        username: this.callbacks.resolveUsername?.(uid) || uid,
        level,
        speaking: !muted && level >= VOICE_CONFIG.speakingThreshold,
        muted,
      });
    }
    subscribedUsers.sort((a, b) => b.level - a.level || a.username.localeCompare(b.username));

    const remoteSpeakerLevel = this.isSpeakerMuted
      ? 0
      : Math.round((maxRemoteLevel * this.speakerVolume) / 100);

    return {
      provider: this.provider,
      configured: this.configured,
      connectionState: this.connectionState,
      channelId: this.channelId,
      role: this.role,
      micPermission: this.micPermission,
      isPublishing: this.isPublishing,
      isMicMuted: this.isMicMuted,
      isSpeakerMuted: this.isSpeakerMuted,
      speakerVolume: this.speakerVolume,
      remoteSpeakerLevel,
      autoplayBlocked: this.autoplayBlocked,
      localAudioLevel: this.isPublishing && !this.isMicMuted ? Math.round(this.localAudioLevel) : 0,
      subscribedUsers,
      lastError: this.lastError,
      missingEnv: this.missingEnv,
      tokenExpiresAtMs: this.tokenExpiresAtMs,
    };
  }

  private emitState() {
    this.callbacks.onStateChange?.(this.getDiagnostics());
  }

  private emitAudioLevels() {
    const levels: Record<string, number> = {};
    const speakingUids = new Set<string>();

    if (this.localUid) {
      const localLvl =
        this.isPublishing && !this.isMicMuted ? Math.round(this.localAudioLevel) : 0;
      levels[this.localUid] = localLvl;
      if (localLvl >= VOICE_CONFIG.speakingThreshold) {
        speakingUids.add(this.localUid);
      }
    }

    for (const uid of this.subscribedRemoteUids) {
      const muted = Boolean(this.remoteMuted.get(uid));
      const lvl = muted ? 0 : Math.round(this.remoteLevels.get(uid) || 0);
      levels[uid] = lvl;
      if (lvl >= VOICE_CONFIG.speakingThreshold) {
        speakingUids.add(uid);
      }
    }

    this.callbacks.onAudioLevels?.(levels, speakingUids);
    this.emitState();
  }

  private clearRenewalTimer() {
    if (this.renewTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.renewTimer);
      this.renewTimer = null;
    }
  }

  private clearReconnectTimer() {
    if (this.reconnectTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleTokenRenewal(expiresAtMs?: number, renewBeforeSec?: number) {
    this.clearRenewalTimer();
    this.tokenExpiresAtMs = expiresAtMs || null;
    if (typeof renewBeforeSec === 'number' && renewBeforeSec > 0) {
      this.renewBeforeSec = renewBeforeSec;
    }
    if (!expiresAtMs || typeof window === 'undefined') return;
    const expectedEpoch = this.sessionEpoch;
    const renewAtMs = expiresAtMs - this.renewBeforeSec * 1000;
    const delayMs = Math.max(15_000, renewAtMs - Date.now());
    this.renewTimer = window.setTimeout(() => {
      if (this.sessionEpoch !== expectedEpoch || this.intentionalDisconnect) return;
      void this.handleTokenRenewal(false);
    }, delayMs);
  }

  private scheduleAutoReconnect(shouldRepublishMic: boolean) {
    if (
      this.intentionalDisconnect ||
      !this.channelId ||
      !this.callbacks.onRequestTokenRefresh ||
      typeof window === 'undefined'
    ) {
      return;
    }
    if (this.reconnectAttempts >= 5) {
      this.connectionState = 'offline';
      this.lastError = 'Voice connection lost. Re-enter the room to reconnect.';
      this.emitState();
      return;
    }
    this.clearReconnectTimer();
    const attempt = ++this.reconnectAttempts;
    const delayMs = Math.min(15_000, 2000 * Math.pow(2, attempt - 1));
    this.connectionState = 'reconnecting';
    this.emitState();

    const targetChannelId = this.channelId;
    const refreshTargetId = this.rawRoomId || targetChannelId;
    const expectedEpoch = this.sessionEpoch;
    this.reconnectTimer = window.setTimeout(async () => {
      this.reconnectTimer = null;
      if (
        this.intentionalDisconnect ||
        this.sessionEpoch !== expectedEpoch ||
        this.channelId !== targetChannelId ||
        !this.callbacks.onRequestTokenRefresh
      ) {
        return;
      }
      try {
        const fresh = await this.callbacks.onRequestTokenRefresh(refreshTargetId);
        if (this.intentionalDisconnect || this.sessionEpoch !== expectedEpoch) return;
        if (!fresh || !fresh.configured || !fresh.token) {
          if (fresh && !fresh.configured) {
            this.setUnconfigured(fresh.provider || this.provider, fresh.error || 'Voice is not configured');
            return;
          }
          this.scheduleAutoReconnect(shouldRepublishMic);
          return;
        }
        const ok = await this.connect(fresh);
        if (!ok) {
          if (!this.intentionalDisconnect && this.configured) {
            this.scheduleAutoReconnect(shouldRepublishMic);
          }
          return;
        }
        if (shouldRepublishMic && fresh.role === 'publisher') {
          await this.publishMicrophone(fresh, this.lastInputDeviceId);
        }
      } catch {
        if (!this.intentionalDisconnect && this.sessionEpoch === expectedEpoch) {
          this.scheduleAutoReconnect(shouldRepublishMic);
        }
      }
    }, delayMs);
  }

  private handleTokenRenewal(didExpire = false): Promise<void> {
    const startEpoch = this.sessionEpoch;
    const targetChannelId = this.channelId;
    const refreshTargetId = this.rawRoomId || targetChannelId;
    if (!targetChannelId || !refreshTargetId || !this.callbacks.onRequestTokenRefresh) {
      return Promise.resolve();
    }
    return this.enqueueVoiceOp(async () => {
      if (
        this.intentionalDisconnect ||
        this.sessionEpoch !== startEpoch ||
        this.channelId !== targetChannelId ||
        !this.callbacks.onRequestTokenRefresh
      ) {
        return;
      }
      const wasPublishing = this.isPublishing;
      const wasMuted = this.isMicMuted;
      try {
        const fresh = await this.callbacks.onRequestTokenRefresh(refreshTargetId);
        if (this.intentionalDisconnect || this.sessionEpoch !== startEpoch) return;
        if (!fresh || !fresh.configured || !fresh.token) {
          if (fresh && !fresh.configured) {
            await this.performDisconnectInternal(false);
            this.setUnconfigured(fresh.provider || this.provider, fresh.error || 'Voice is not configured');
          }
          return;
        }
        if (this.provider === 'agora') {
          if (
            !didExpire &&
            this.agoraClient &&
            this.connectionState === 'connected' &&
            this.agoraClient.connectionState === 'CONNECTED'
          ) {
            await this.agoraClient.renewToken(fresh.token);
            this.scheduleTokenRenewal(fresh.expiresAtMs, fresh.renewBeforeSec);
          } else {
            const ok = await this.performConnectInternal(fresh, true);
            if (ok && wasPublishing && fresh.role === 'publisher') {
              const pubRes = await this.performPublishMicrophoneInternal(fresh, this.lastInputDeviceId);
              if (pubRes.ok && wasMuted) {
                await this.performSetMicMutedInternal(true);
              }
            }
          }
        } else if (this.provider === 'livekit' && this.lkRoom && fresh.url) {
          this.scheduleTokenRenewal(fresh.expiresAtMs, fresh.renewBeforeSec);
        }
        this.emitState();
      } catch (err: any) {
        this.lastError = err?.message || 'Token renewal failed';
        this.emitState();
        if (didExpire && !this.intentionalDisconnect) {
          this.scheduleAutoReconnect(wasPublishing);
        }
      }
    });
  }

  /**
   * Connects to channel `roomId` as listener (subscriber) or seated speaker (publisher).
   * Never prompts for microphone permission when connecting as subscriber!
   */
  public connect(tokenPayload: VoiceTokenPayload): Promise<boolean> {
    const requestedEpoch = this.sessionEpoch;
    return this.enqueueVoiceOp(async () => {
      if (this.sessionEpoch !== requestedEpoch && this.intentionalDisconnect) {
        // Explicit disconnect() happened after connect() was queued
        if (!tokenPayload.configured) {
          this.setUnconfigured(
            tokenPayload.provider || VOICE_CONFIG.voiceProvider,
            tokenPayload.error || 'Voice is not configured',
            undefined,
            tokenPayload.missingEnv
          );
        }
        return false;
      }
      return this.performConnectInternal(tokenPayload);
    });
  }

  private async performConnectInternal(
    tokenPayload: VoiceTokenPayload,
    forceReconnect = false
  ): Promise<boolean> {
    this.provider = tokenPayload.provider || VOICE_CONFIG.voiceProvider;

    if (!tokenPayload.configured || !tokenPayload.token) {
      await this.performDisconnectInternal(false);
      this.setUnconfigured(
        this.provider,
        tokenPayload.error || 'Voice is not configured',
        undefined,
        tokenPayload.missingEnv
      );
      return false;
    }
    this.missingEnv = [];

    // If already connected or connecting to the exact same channel and provider, keep the live session
    // (critical so converting Normal <-> Video or rapid taps NEVER drop or duplicate voice connections!).
    if (
      !forceReconnect &&
      this.channelId === tokenPayload.channelId &&
      this.localUid === tokenPayload.uid &&
      this.configured &&
      (this.connectionState === 'connected' ||
        this.connectionState === 'connecting' ||
        this.connectionState === 'reconnecting')
    ) {
      this.scheduleTokenRenewal(tokenPayload.expiresAtMs, tokenPayload.renewBeforeSec);
      return true;
    }

    await this.performDisconnectInternal(false);
    const connectEpoch = ++this.sessionEpoch;
    this.intentionalDisconnect = false;
    this.reconnectAttempts = 0;

    this.configured = true;
    this.channelId = tokenPayload.channelId;
    this.rawRoomId = tokenPayload.roomId || tokenPayload.channelId;
    this.localUid = tokenPayload.uid;
    this.role = tokenPayload.role;
    this.lastError = null;
    this.autoplayBlocked = false;
    this.connectionState = 'connecting';
    this.emitState();

    try {
      if (this.provider === 'agora') {
        await this.connectAgora(tokenPayload, connectEpoch);
      } else {
        await this.connectLiveKit(tokenPayload, connectEpoch);
      }
      if (this.sessionEpoch !== connectEpoch || this.intentionalDisconnect) {
        return false;
      }
      this.connectionState = 'connected';
      this.reconnectAttempts = 0;
      this.scheduleTokenRenewal(tokenPayload.expiresAtMs, tokenPayload.renewBeforeSec);
      this.emitState();
      return true;
    } catch (err: any) {
      if (this.sessionEpoch !== connectEpoch || this.intentionalDisconnect) {
        return false;
      }
      this.lastError = err?.message || 'Could not connect to voice server.';
      this.connectionState = 'offline';
      this.emitState();
      return false;
    }
  }

  private async connectAgora(tokenPayload: VoiceTokenPayload, connectEpoch: number): Promise<void> {
    if (!tokenPayload.appId || !tokenPayload.token) {
      throw new Error('Voice is not configured');
    }
    const { default: AgoraRTC } = await import('agora-rtc-sdk-ng');
    if (this.sessionEpoch !== connectEpoch || this.intentionalDisconnect) return;

    AgoraRTC.setLogLevel(3); // Warning & Error only

    AgoraRTC.onAutoplayFailed = () => {
      this.autoplayBlocked = true;
      this.emitState();
    };

    const client = AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });
    this.agoraClient = client;

    await client.setClientRole(tokenPayload.role === 'publisher' ? 'host' : 'audience');
    if (this.sessionEpoch !== connectEpoch || this.agoraClient !== client) {
      client.removeAllListeners();
      return;
    }

    const subscribeAndPlayRemoteAudio = async (user: IAgoraRTCRemoteUser) => {
      if (this.agoraClient !== client || this.sessionEpoch !== connectEpoch) return;
      try {
        await client.subscribe(user, 'audio');
        if (this.agoraClient !== client || this.sessionEpoch !== connectEpoch) return;
        const uid = String(user.uid);
        this.agoraRemoteUsers.set(uid, user);
        this.subscribedRemoteUids.add(uid);
        this.remoteMuted.set(uid, false);
        if (user.audioTrack) {
          user.audioTrack.setVolume(this.isSpeakerMuted ? 0 : this.speakerVolume);
          void preferAgoraLoudspeaker(AgoraRTC, user.audioTrack);
          try {
            user.audioTrack.play();
          } catch {
            this.autoplayBlocked = true;
          }
        }
        this.emitState();
      } catch (err: any) {
        if (this.agoraClient !== client) return;
        this.lastError = err?.message || 'Failed to subscribe to remote speaker audio.';
        this.emitState();
      }
    };

    client.on('connection-state-change', (curState, _prevState, reason) => {
      if (this.agoraClient !== client) return;
      if (curState === 'CONNECTED') {
        this.connectionState = 'connected';
        this.reconnectAttempts = 0;
        this.lastError = null;
      } else if (curState === 'RECONNECTING') {
        this.connectionState = 'reconnecting';
      } else if (curState === 'CONNECTING') {
        this.connectionState = 'connecting';
      } else if (curState === 'DISCONNECTED') {
        const shouldRepublish = this.isPublishing;
        this.connectionState = 'offline';
        this.isPublishing = false;
        this.isMicMuted = true;
        this.localAudioLevel = 0;
        if (this.agoraMicTrack) {
          try {
            this.agoraMicTrack.stop();
            this.agoraMicTrack.close();
          } catch {
            // ignore
          }
          this.agoraMicTrack = null;
        }
        if (reason && reason !== 'LEAVE') {
          this.lastError = `Disconnected (${reason})`;
          if (!this.intentionalDisconnect) {
            this.scheduleAutoReconnect(shouldRepublish);
          }
        }
      }
      this.emitState();
    });

    client.on('token-privilege-will-expire', () => {
      if (this.agoraClient !== client) return;
      void this.handleTokenRenewal(false);
    });
    client.on('token-privilege-did-expire', () => {
      if (this.agoraClient !== client) return;
      void this.handleTokenRenewal(true);
    });

    client.on('user-published', async (user, mediaType) => {
      if (this.agoraClient !== client) return;
      if (mediaType !== 'audio') return;
      await subscribeAndPlayRemoteAudio(user);
    });

    client.on('user-unpublished', (user, mediaType) => {
      if (this.agoraClient !== client) return;
      if (mediaType !== 'audio') return;
      const uid = String(user.uid);
      this.remoteMuted.set(uid, true);
      this.remoteLevels.set(uid, 0);
      this.emitAudioLevels();
    });

    client.on('user-info-updated', (uid, msg) => {
      if (this.agoraClient !== client) return;
      const suid = String(uid);
      if (msg === 'mute-audio') {
        this.remoteMuted.set(suid, true);
        this.remoteLevels.set(suid, 0);
        this.emitAudioLevels();
      } else if (msg === 'unmute-audio') {
        this.remoteMuted.set(suid, false);
        this.emitAudioLevels();
      }
    });

    client.on('user-left', (user) => {
      if (this.agoraClient !== client) return;
      const uid = String(user.uid);
      this.agoraRemoteUsers.delete(uid);
      this.subscribedRemoteUids.delete(uid);
      this.remoteLevels.delete(uid);
      this.remoteMuted.delete(uid);
      this.emitAudioLevels();
    });

    try {
      client.enableAudioVolumeIndicator();
    } catch {
      // Optional volume indicator
    }
    client.on('volume-indicator', (volumes) => {
      if (this.agoraClient !== client) return;
      const seenRemote = new Set<string>();
      for (const v of volumes) {
        const uid = String(v.uid ?? '').trim();
        const level = Math.max(0, Math.min(100, Math.round(v.level)));
        if (!uid || uid === this.localUid || uid === '0') {
          this.localAudioLevel = this.isPublishing && !this.isMicMuted ? level : 0;
        } else if (this.agoraRemoteUsers.has(uid) || this.subscribedRemoteUids.has(uid)) {
          seenRemote.add(uid);
          this.subscribedRemoteUids.add(uid);
          this.remoteLevels.set(uid, this.remoteMuted.get(uid) ? 0 : level);
        }
      }
      if (!this.isPublishing || this.isMicMuted) {
        this.localAudioLevel = 0;
      }
      for (const uid of this.subscribedRemoteUids) {
        if (!seenRemote.has(uid)) {
          this.remoteLevels.set(uid, 0);
        }
      }
      this.emitAudioLevels();
    });

    try {
      await client.join(tokenPayload.appId, tokenPayload.channelId, tokenPayload.token, tokenPayload.uid);
    } catch (joinErr) {
      client.removeAllListeners();
      try {
        await client.leave();
      } catch {
        // ignore
      }
      if (this.agoraClient === client) {
        this.agoraClient = null;
      }
      throw joinErr;
    }

    if (this.sessionEpoch !== connectEpoch || this.agoraClient !== client || this.intentionalDisconnect) {
      try {
        await client.leave();
      } catch {
        // ignore
      }
      client.removeAllListeners();
      if (this.agoraClient === client) {
        this.agoraClient = null;
      }
      return;
    }

    // Subscribe to any remote speakers who were already publishing before we joined
    for (const remoteUser of client.remoteUsers) {
      if (remoteUser.hasAudio) {
        void subscribeAndPlayRemoteAudio(remoteUser);
      }
    }
  }

  private async connectLiveKit(tokenPayload: VoiceTokenPayload, connectEpoch: number): Promise<void> {
    if (!tokenPayload.url || !tokenPayload.token) {
      throw new Error('Voice is not configured');
    }
    const { Room, RoomEvent, Track } = await import('livekit-client');
    if (this.sessionEpoch !== connectEpoch || this.intentionalDisconnect) return;

    const room = new Room({
      adaptiveStream: false,
      dynacast: false,
      audioCaptureDefaults: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    this.lkRoom = room;
    this.lkCurrentTokenCanPublish = tokenPayload.role === 'publisher';

    const attachRemoteAudioTrack = (track: RemoteTrack, participant: RemoteParticipant) => {
      if (this.lkRoom !== room || this.sessionEpoch !== connectEpoch) return;
      if (track.kind !== Track.Kind.Audio) return;
      const uid = participant.identity;
      this.subscribedRemoteUids.add(uid);
      this.remoteMuted.set(uid, track.isMuted);

      const el = (track as RemoteAudioTrack).attach() as HTMLAudioElement;
      el.autoplay = true;
      el.setAttribute('playsinline', '');
      el.setAttribute('webkit-playsinline', '');
      el.muted = this.isSpeakerMuted;
      el.volume = this.isSpeakerMuted ? 0 : Math.max(0, Math.min(1, this.speakerVolume / 100));
      el.style.display = 'none';
      document.body.appendChild(el);
      this.lkAudioEls.set(uid, el);
      void preferLoudspeakerOutput(el);

      const playPromise = el.play();
      if (playPromise) {
        playPromise.catch(() => {
          this.autoplayBlocked = true;
          this.emitState();
        });
      }

      // Attach Web Audio analyser for real remote audio levels
      if (track.mediaStream) {
        this.attachLkAnalyser(uid, track.mediaStream);
      }
      this.emitState();
    };

    room.on(RoomEvent.Reconnecting, () => {
      if (this.lkRoom !== room) return;
      this.connectionState = 'reconnecting';
      this.emitState();
    });
    room.on(RoomEvent.Reconnected, () => {
      if (this.lkRoom !== room) return;
      this.connectionState = 'connected';
      this.lastError = null;
      this.emitState();
    });
    room.on(RoomEvent.Disconnected, () => {
      if (this.lkRoom !== room) return;
      this.connectionState = 'offline';
      this.isPublishing = false;
      this.isMicMuted = true;
      this.localAudioLevel = 0;
      this.emitState();
    });
    room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
      if (this.lkRoom !== room) return;
      this.autoplayBlocked = !room.canPlaybackAudio;
      this.emitState();
    });
    room.on(RoomEvent.TrackSubscribed, (track, _pub, participant) => {
      if (this.lkRoom !== room) return;
      attachRemoteAudioTrack(track, participant);
    });
    room.on(RoomEvent.TrackUnsubscribed, (track, _pub, participant) => {
      if (this.lkRoom !== room) return;
      if (track.kind !== Track.Kind.Audio) return;
      const uid = participant.identity;
      this.detachLkRemoteAudio(uid);
      this.remoteLevels.set(uid, 0);
      this.remoteMuted.set(uid, true);
      this.emitAudioLevels();
    });
    room.on(RoomEvent.TrackMuted, (_pub, participant) => {
      if (this.lkRoom !== room) return;
      if (participant.identity !== this.localUid) {
        this.remoteMuted.set(participant.identity, true);
        this.remoteLevels.set(participant.identity, 0);
        this.emitAudioLevels();
      }
    });
    room.on(RoomEvent.TrackUnmuted, (_pub, participant) => {
      if (this.lkRoom !== room) return;
      if (participant.identity !== this.localUid) {
        this.remoteMuted.set(participant.identity, false);
        this.emitAudioLevels();
      }
    });
    room.on(RoomEvent.ParticipantDisconnected, (participant) => {
      if (this.lkRoom !== room) return;
      const uid = participant.identity;
      this.detachLkRemoteAudio(uid);
      this.subscribedRemoteUids.delete(uid);
      this.remoteLevels.delete(uid);
      this.remoteMuted.delete(uid);
      this.emitAudioLevels();
    });
    room.on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
      if (this.lkRoom !== room) return;
      const activeSet = new Set(speakers.map((s) => s.identity));
      for (const s of speakers) {
        const lvl = Math.max(
          VOICE_CONFIG.speakingThreshold,
          Math.min(100, Math.round((s.audioLevel || 0.25) * 100))
        );
        if (s.identity === this.localUid) {
          this.localAudioLevel = this.isPublishing && !this.isMicMuted ? lvl : 0;
        } else {
          this.subscribedRemoteUids.add(s.identity);
          this.remoteLevels.set(s.identity, this.remoteMuted.get(s.identity) ? 0 : lvl);
        }
      }
      if (!this.isPublishing || this.isMicMuted || (this.localUid && !activeSet.has(this.localUid))) {
        this.localAudioLevel = 0;
      }
      for (const uid of this.subscribedRemoteUids) {
        if (!activeSet.has(uid)) {
          this.remoteLevels.set(uid, 0);
        }
      }
      this.emitAudioLevels();
    });

    await room.connect(tokenPayload.url, tokenPayload.token, { autoSubscribe: true });
    if (this.sessionEpoch !== connectEpoch || this.lkRoom !== room || this.intentionalDisconnect) {
      try {
        await room.disconnect();
      } catch {
        // ignore
      }
      if (this.lkRoom === room) {
        this.lkRoom = null;
      }
      return;
    }

    if (!room.canPlaybackAudio) {
      this.autoplayBlocked = true;
    }

    // Subscribe to already-published remote tracks
    for (const participant of room.remoteParticipants.values()) {
      for (const pub of participant.audioTrackPublications.values()) {
        if (pub.track) {
          attachRemoteAudioTrack(pub.track as RemoteTrack, participant);
        }
      }
    }

    this.startLiveKitLevelPolling();
  }

  private attachLkAnalyser(uid: string, stream: MediaStream) {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    this.detachLkAnalyser(uid);
    try {
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      this.lkAnalysers.set(uid, { ctx, analyser, data });
    } catch {
      // Optional analyser
    }
  }

  private detachLkAnalyser(uid: string) {
    const entry = this.lkAnalysers.get(uid);
    if (entry) {
      void entry.ctx.close().catch(() => {});
      this.lkAnalysers.delete(uid);
    }
  }

  private detachLkRemoteAudio(uid: string) {
    const el = this.lkAudioEls.get(uid);
    if (el) {
      el.pause();
      el.srcObject = null;
      el.remove();
      this.lkAudioEls.delete(uid);
    }
    this.detachLkAnalyser(uid);
  }

  private startLiveKitLevelPolling() {
    if (this.levelPollTimer !== null) return;
    this.levelPollTimer = window.setInterval(() => {
      if (!this.lkRoom) return;
      let changed = false;
      for (const [uid, entry] of this.lkAnalysers.entries()) {
        entry.analyser.getByteTimeDomainData(entry.data);
        let sum = 0;
        for (let i = 0; i < entry.data.length; i++) {
          const v = (entry.data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / entry.data.length);
        const level = Math.min(100, Math.round(rms * 240));
        if (uid === this.localUid) {
          const effectiveLevel = this.isPublishing && !this.isMicMuted ? level : 0;
          if (Math.abs(this.localAudioLevel - effectiveLevel) >= 2) {
            this.localAudioLevel = effectiveLevel;
            changed = true;
          }
        } else {
          const effectiveRemote = this.remoteMuted.get(uid) ? 0 : level;
          const prev = this.remoteLevels.get(uid) || 0;
          if (Math.abs(prev - effectiveRemote) >= 2) {
            this.remoteLevels.set(uid, effectiveRemote);
            changed = true;
          }
        }
      }
      if (changed) {
        this.emitAudioLevels();
      }
    }, 180);
  }

  /**
   * Upgrades a connected room participant to speaker (publisher) using a server-issued publisher token.
   * Asks for microphone permission ONLY here, with AEC + ANS + AGC enabled.
   */
  public publishMicrophone(
    publisherToken: VoiceTokenPayload,
    inputDeviceId?: string
  ): Promise<{ ok: boolean; error?: string; permissionDenied?: boolean }> {
    const requestedEpoch = this.sessionEpoch;
    return this.enqueueVoiceOp(async () => {
      if (this.intentionalDisconnect && this.sessionEpoch !== requestedEpoch) {
        return { ok: false, error: 'Left voice channel.' };
      }
      return this.performPublishMicrophoneInternal(publisherToken, inputDeviceId);
    });
  }

  private async performPublishMicrophoneInternal(
    publisherToken: VoiceTokenPayload,
    inputDeviceId?: string
  ): Promise<{ ok: boolean; error?: string; permissionDenied?: boolean }> {
    if (!publisherToken.configured || !publisherToken.token) {
      this.setUnconfigured(publisherToken.provider, publisherToken.error || 'Voice is not configured');
      return { ok: false, error: 'Voice is not configured' };
    }
    if (publisherToken.role !== 'publisher') {
      return {
        ok: false,
        error: publisherToken.isMutedByAdmin
          ? 'You have been muted by room leadership.'
          : 'Take a speaker seat first to turn on your microphone.',
      };
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.micPermission = 'unsupported';
      this.lastError = 'Microphone is not supported in this browser.';
      this.emitState();
      return { ok: false, error: this.lastError };
    }

    this.lastInputDeviceId = inputDeviceId;

    // Ensure connected to channel first
    if (
      !this.channelId ||
      this.channelId !== publisherToken.channelId ||
      this.connectionState === 'offline' ||
      (this.provider === 'agora' && this.agoraClient?.connectionState !== 'CONNECTED')
    ) {
      const ok = await this.performConnectInternal(publisherToken);
      if (!ok) {
        return { ok: false, error: this.lastError || 'Unable to connect to voice channel.' };
      }
    }

    const opEpoch = this.sessionEpoch;

    try {
      if (this.provider === 'agora') {
        if (!this.agoraClient || this.agoraClient.connectionState !== 'CONNECTED') {
          throw new Error('Voice client is not connected.');
        }
        const activeClient = this.agoraClient;
        const { default: AgoraRTC } = await import('agora-rtc-sdk-ng');
        if (this.sessionEpoch !== opEpoch || this.agoraClient !== activeClient || this.intentionalDisconnect) {
          return { ok: false, error: 'Voice session changed.' };
        }

        // CRITICAL Agora order: renew with PUBLISHER token FIRST, then switch client role to 'host'.
        await activeClient.renewToken(publisherToken.token);
        if (this.sessionEpoch !== opEpoch || this.agoraClient !== activeClient) {
          return { ok: false, error: 'Voice session changed.' };
        }
        await activeClient.setClientRole('host');
        if (this.sessionEpoch !== opEpoch || this.agoraClient !== activeClient) {
          return { ok: false, error: 'Voice session changed.' };
        }
        this.role = 'publisher';
        this.scheduleTokenRenewal(publisherToken.expiresAtMs, publisherToken.renewBeforeSec);

        // Close any previous local track cleanly
        if (this.agoraMicTrack) {
          try {
            await activeClient.unpublish([this.agoraMicTrack]);
          } catch {
            // ignore
          }
          try {
            this.agoraMicTrack.stop();
            this.agoraMicTrack.close();
          } catch {
            // ignore
          }
          this.agoraMicTrack = null;
        }

        const micTrack = await AgoraRTC.createMicrophoneAudioTrack({
          AEC: true,
          ANS: true,
          AGC: true,
          ...(inputDeviceId ? { microphoneId: inputDeviceId } : {}),
        });
        if (
          this.sessionEpoch !== opEpoch ||
          this.agoraClient !== activeClient ||
          this.intentionalDisconnect ||
          activeClient.connectionState !== 'CONNECTED'
        ) {
          try {
            micTrack.stop();
            micTrack.close();
          } catch {
            // ignore
          }
          return { ok: false, error: 'Voice session closed before microphone became active.' };
        }

        this.micPermission = 'granted';
        this.agoraMicTrack = micTrack;
        await activeClient.publish([micTrack]);
        this.isPublishing = true;
        this.isMicMuted = false;
        this.lastError = null;
        this.emitState();
        return { ok: true };
      }

      // LiveKit publisher flow: if our current JWT did not have canPublish, reconnect with the publisher JWT
      if (!this.lkRoom || !this.lkCurrentTokenCanPublish) {
        await this.performDisconnectInternal(false);
        const connected = await this.performConnectInternal(publisherToken);
        if (!connected || !this.lkRoom) {
          return { ok: false, error: this.lastError || 'Could not reconnect as speaker.' };
        }
      }

      const lkEpoch = this.sessionEpoch;
      const activeRoom = this.lkRoom;
      this.role = 'publisher';
      await activeRoom.localParticipant.setMicrophoneEnabled(true, {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(inputDeviceId ? { deviceId: inputDeviceId } : {}),
      });
      if (this.sessionEpoch !== lkEpoch || this.lkRoom !== activeRoom || this.intentionalDisconnect) {
        try {
          await activeRoom.localParticipant.setMicrophoneEnabled(false);
        } catch {
          // ignore
        }
        return { ok: false, error: 'Voice session changed.' };
      }
      this.micPermission = 'granted';
      this.isPublishing = true;
      this.isMicMuted = false;
      this.lastError = null;

      // Attach local analyser for crisp speaking ring
      const pub = Array.from(activeRoom.localParticipant.audioTrackPublications.values())[0];
      const localTrack = pub?.track as LocalAudioTrack | undefined;
      if (localTrack?.mediaStream && this.localUid) {
        this.attachLkAnalyser(this.localUid, localTrack.mediaStream);
      }

      this.emitState();
      return { ok: true };
    } catch (err: any) {
      const name = String(err?.name || err?.code || '');
      const msg = String(err?.message || '');
      const denied =
        name === 'NotAllowedError' ||
        name === 'PermissionDeniedError' ||
        /permission denied|not allowed|denied/i.test(msg);
      const notFound =
        name === 'NotFoundError' ||
        name === 'DevicesNotFoundError' ||
        /requested device not found|no audio input|not found/i.test(msg);
      const inUse =
        name === 'NotReadableError' ||
        name === 'TrackStartError' ||
        name === 'AbortError';
      if (denied) {
        this.micPermission = 'denied';
        this.lastError =
          'Microphone permission was denied. Allow mic access in your browser settings to speak on a seat.';
      } else if (notFound) {
        this.lastError = 'No microphone detected. Connect or enable a microphone to speak.';
      } else if (inUse) {
        this.lastError =
          'Microphone is busy or unavailable in another app. Close other voice apps and try again.';
      } else {
        this.lastError = msg || 'Unable to start microphone.';
      }
      // If Agora mic capture failed after switching to host, revert cleanly to listener role
      if (
        this.provider === 'agora' &&
        this.agoraClient &&
        this.agoraClient.connectionState === 'CONNECTED' &&
        !this.agoraMicTrack
      ) {
        try {
          await this.agoraClient.setClientRole('audience');
          this.role = 'subscriber';
        } catch {
          // ignore
        }
      }
      this.isPublishing = false;
      this.isMicMuted = true;
      this.localAudioLevel = 0;
      this.emitState();
      return { ok: false, error: this.lastError, permissionDenied: denied };
    }
  }

  /**
   * Immediately stops publishing microphone and downgrades back to listener (subscriber),
   * keeping remote audio playback running so the user keeps hearing the room!
   */
  public unpublishToListener(subscriberToken?: VoiceTokenPayload | null): Promise<void> {
    this.localAudioLevel = 0;
    return this.enqueueVoiceOp(() => this.performUnpublishToListenerInternal(subscriberToken));
  }

  private async performUnpublishToListenerInternal(subscriberToken?: VoiceTokenPayload | null): Promise<void> {
    this.localAudioLevel = 0;

    if (this.provider === 'agora' && this.agoraClient) {
      if (this.agoraMicTrack) {
        try {
          await this.agoraClient.unpublish([this.agoraMicTrack]);
        } catch {
          // ignore
        }
        try {
          this.agoraMicTrack.stop();
          this.agoraMicTrack.close();
        } catch {
          // ignore
        }
        this.agoraMicTrack = null;
      }
      if (this.agoraClient.connectionState === 'CONNECTED') {
        try {
          await this.agoraClient.setClientRole('audience');
          if (subscriberToken?.configured && subscriberToken.token) {
            await this.agoraClient.renewToken(subscriberToken.token);
            this.scheduleTokenRenewal(subscriberToken.expiresAtMs, subscriberToken.renewBeforeSec);
          }
        } catch {
          // ignore if already left
        }
      }
    } else if (this.provider === 'livekit' && this.lkRoom) {
      try {
        await this.lkRoom.localParticipant.setMicrophoneEnabled(false);
      } catch {
        // ignore
      }
      if (this.localUid) {
        this.detachLkAnalyser(this.localUid);
      }
    }

    this.role = this.connectionState === 'connected' ? 'subscriber' : 'none';
    this.isPublishing = false;
    this.isMicMuted = true;
    this.localAudioLevel = 0;
    this.emitAudioLevels();
  }

  public setMicMuted(muted: boolean): Promise<boolean> {
    return this.enqueueVoiceOp(() => this.performSetMicMutedInternal(muted));
  }

  private async performSetMicMutedInternal(muted: boolean): Promise<boolean> {
    if (!this.isPublishing) {
      this.isMicMuted = true;
      this.localAudioLevel = 0;
      this.emitState();
      return false;
    }
    try {
      if (this.provider === 'agora' && this.agoraMicTrack) {
        await this.agoraMicTrack.setMuted(muted);
      } else if (this.provider === 'livekit' && this.lkRoom) {
        await this.lkRoom.localParticipant.setMicrophoneEnabled(!muted);
      }
      this.isMicMuted = muted;
      if (muted) {
        this.localAudioLevel = 0;
      }
      this.emitAudioLevels();
      return true;
    } catch (err: any) {
      this.lastError = err?.message || 'Unable to toggle microphone mute.';
      this.emitState();
      return false;
    }
  }

  public setSpeakerMuted(muted: boolean) {
    this.isSpeakerMuted = muted;
    this.applySpeakerVolumeToAllRemote();
    this.emitState();
  }

  public setSpeakerVolume(volumePct: number) {
    this.speakerVolume = Math.max(0, Math.min(100, Math.round(volumePct)));
    this.applySpeakerVolumeToAllRemote();
    this.emitState();
  }

  private applySpeakerVolumeToAllRemote() {
    const effectiveVol = this.isSpeakerMuted ? 0 : this.speakerVolume;
    // Agora remote tracks
    for (const user of this.agoraRemoteUsers.values()) {
      try {
        user.audioTrack?.setVolume(effectiveVol);
      } catch {
        // ignore
      }
    }
    // LiveKit remote audio elements
    const ratio = Math.max(0, Math.min(1, effectiveVol / 100));
    for (const el of this.lkAudioEls.values()) {
      el.muted = this.isSpeakerMuted || effectiveVol === 0;
      el.volume = ratio;
    }
  }

  /**
   * Unlocks browser audio playback on user gesture (called on first tap or "Tap to enable sound" chip).
   */
  public async unlockAudio(): Promise<void> {
    let anyFailed = false;

    // Warm/resume Web Audio on first user tap so mobile Safari & Android Chrome unlock audio output
    if (typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        try {
          const ctx = new AudioCtx();
          if (ctx.state === 'suspended') {
            await ctx.resume();
          }
          void ctx.close().catch(() => {});
        } catch {
          // Non-fatal
        }
      }
    }

    if (this.provider === 'agora') {
      let AgoraRTCMod: { getPlaybackDevices?: () => Promise<MediaDeviceInfo[]> } | null = null;
      if (this.agoraRemoteUsers.size > 0) {
        try {
          const mod = await import('agora-rtc-sdk-ng');
          AgoraRTCMod = mod.default;
        } catch {
          AgoraRTCMod = null;
        }
      }
      for (const user of this.agoraRemoteUsers.values()) {
        try {
          if (user.audioTrack) {
            user.audioTrack.setVolume(this.isSpeakerMuted ? 0 : this.speakerVolume);
            if (AgoraRTCMod) {
              await preferAgoraLoudspeaker(AgoraRTCMod, user.audioTrack);
            }
            user.audioTrack.play();
          }
        } catch {
          anyFailed = true;
        }
      }
    } else if (this.provider === 'livekit' && this.lkRoom) {
      try {
        await this.lkRoom.startAudio();
      } catch {
        anyFailed = true;
      }
      for (const el of this.lkAudioEls.values()) {
        try {
          await preferLoudspeakerOutput(el);
          await el.play();
        } catch {
          anyFailed = true;
        }
      }
    }

    if (!anyFailed) {
      this.autoplayBlocked = false;
      this.emitState();
    }
  }

  public disconnect(): Promise<void> {
    // Signal any in-flight connect/publish ops to abort immediately
    this.sessionEpoch += 1;
    this.intentionalDisconnect = true;
    this.clearRenewalTimer();
    this.clearReconnectTimer();
    return this.enqueueVoiceOp(() => this.performDisconnectInternal(true));
  }

  private async performDisconnectInternal(markIntentional = true): Promise<void> {
    if (markIntentional) {
      this.intentionalDisconnect = true;
    }
    this.clearRenewalTimer();
    this.clearReconnectTimer();
    if (this.levelPollTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.levelPollTimer);
      this.levelPollTimer = null;
    }

    if (this.agoraMicTrack) {
      try {
        this.agoraMicTrack.stop();
        this.agoraMicTrack.close();
      } catch {
        // ignore
      }
      this.agoraMicTrack = null;
    }

    if (this.agoraClient) {
      const client = this.agoraClient;
      this.agoraClient = null;
      client.removeAllListeners();
      try {
        await client.leave();
      } catch {
        // ignore
      }
    }

    if (this.lkRoom) {
      const room = this.lkRoom;
      this.lkRoom = null;
      try {
        await room.disconnect();
      } catch {
        // ignore
      }
    }

    for (const uid of Array.from(this.lkAudioEls.keys())) {
      this.detachLkRemoteAudio(uid);
    }
    for (const uid of Array.from(this.lkAnalysers.keys())) {
      this.detachLkAnalyser(uid);
    }

    this.agoraRemoteUsers.clear();
    this.subscribedRemoteUids.clear();
    this.remoteLevels.clear();
    this.remoteMuted.clear();
    this.channelId = null;
    this.rawRoomId = null;
    this.role = 'none';
    this.isPublishing = false;
    this.isMicMuted = true;
    this.localAudioLevel = 0;
    this.autoplayBlocked = false;
    this.tokenExpiresAtMs = null;
    this.lkCurrentTokenCanPublish = false;
    if (this.connectionState !== 'not_configured') {
      this.connectionState = 'offline';
    }
    this.emitAudioLevels();
  }
}
