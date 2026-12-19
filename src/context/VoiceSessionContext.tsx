import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { apiRequest, rivoSocket } from '../lib/api';
import { clearAllStaleRoomStorage, setStoredLastRoomId } from '../lib/routeHelper';
import { useAuth } from './AuthContext';
import { VOICE_CONFIG } from '../config/voiceConfig';
import {
  VoiceProviderAdapter,
  playVoiceDiagnosticTestTone,
  queryMicPermissionState,
  type VoiceTokenPayload,
} from '../lib/voiceProviderAdapter';
import { voiceBackgroundService } from '../lib/voiceBackgroundService';
import type {
  MicPermissionStatus,
  RoomEntranceEvent,
  RoomEmoteEvent,
  VoiceConnectionState,
  VoiceDiagnosticsSnapshot,
  VoiceProviderType,
  VoiceRoom,
} from '../types/rivo';

export type VoiceAudioConnStatus =
  | 'IDLE'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'ERROR'
  | 'UNCONFIGURED';

export interface PendingRoomSwitchRequest {
  roomId: string;
  currentRoomTitle: string;
  password?: string;
  inviteToken?: string;
}

interface VoiceSessionContextValue {
  activeRoom: VoiceRoom | null;
  setActiveRoom: React.Dispatch<React.SetStateAction<VoiceRoom | null>>;
  isMinimized: boolean;
  minimizeRoom: () => void;
  restoreRoom: () => void;
  unreadMentionCount: number;
  clearUnreadMentions: () => void;
  pendingRoomSwitch: PendingRoomSwitchRequest | null;
  confirmRoomSwitch: () => Promise<void>;
  cancelRoomSwitch: () => void;
  joinRoom: (
    roomId: string,
    password?: string,
    inviteToken?: string,
    options?: { forceSwitch?: boolean }
  ) => Promise<VoiceRoom>;
  attachCreatedRoom: (room: VoiceRoom) => void;
  leaveRoom: () => Promise<void>;
  micActive: boolean;
  micMuted: boolean;
  speakerMuted: boolean;
  speakerVolume: number;
  setSpeakerVolume: (volume: number) => void;
  serverClockOffsetMs: number;
  audioConnStatus: VoiceAudioConnStatus;
  audioTransportLabel: string;
  audioStatusMsg: string | null;
  sessionError: string | null;
  clearSessionError: () => void;
  audioDevices: MediaDeviceInfo[];
  selectedInputDeviceId: string;
  setSelectedInputDeviceId: (deviceId: string) => void;
  refreshAudioDevices: () => Promise<void>;
  startLiveMicrophone: (overrideDeviceId?: string, overrideRoom?: VoiceRoom) => Promise<boolean>;
  stopLocalMicOnly: () => Promise<void>;
  toggleMicrophone: () => Promise<void>;
  toggleSpeaker: () => void;
  entranceQueue: RoomEntranceEvent[];
  shiftEntranceEvent: () => void;
  activeSeatEmotes: Record<string, RoomEmoteEvent>;
  floatingUnseatedEmotes: RoomEmoteEvent[];
  triggerLocalSeatEmote: (evt: RoomEmoteEvent) => void;
  // Real voice provider state & diagnostics
  voiceProvider: VoiceProviderType;
  voiceConfigured: boolean;
  voiceConnectionState: VoiceConnectionState;
  voiceSpeakingLevels: Record<string, number>;
  voiceSpeakingUids: Set<string>;
  autoplayBlocked: boolean;
  unlockVoiceAudio: () => Promise<void>;
  micPermissionStatus: MicPermissionStatus;
  micPromptNotice: string | null;
  clearMicPromptNotice: () => void;
  voiceDiagnostics: VoiceDiagnosticsSnapshot;
  testVoiceSpeaker: () => Promise<{ ok: boolean; error?: string }>;
  refreshVoiceStatus: () => Promise<void>;
}

const VoiceSessionContext = createContext<VoiceSessionContextValue | null>(null);

function mapConnectionStateToLegacyStatus(state: VoiceConnectionState): VoiceAudioConnStatus {
  switch (state) {
    case 'connected':
      return 'CONNECTED';
    case 'connecting':
      return 'CONNECTING';
    case 'reconnecting':
      return 'RECONNECTING';
    case 'not_configured':
      return 'UNCONFIGURED';
    default:
      return 'IDLE';
  }
}

export function VoiceSessionProvider({ children }: { children: React.ReactNode }) {
  const { rivoUser } = useAuth();
  const [activeRoom, setActiveRoomState] = useState<VoiceRoom | null>(null);
  const [isMinimized, setIsMinimized] = useState(false);
  const [unreadMentionCount, setUnreadMentionCount] = useState(0);
  const [pendingRoomSwitch, setPendingRoomSwitch] = useState<PendingRoomSwitchRequest | null>(null);
  const pendingSwitchResolverRef = useRef<{
    resolve: (room: VoiceRoom) => void;
    reject: (err: Error) => void;
  } | null>(null);
  const isMinimizedRef = useRef(false);
  useEffect(() => {
    isMinimizedRef.current = isMinimized;
  }, [isMinimized]);

  const [micActive, setMicActive] = useState(false);
  const [micMuted, setMicMuted] = useState(true);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [speakerVolume, setSpeakerVolumeState] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem('rivo_room_local_volume');
      const num = saved ? Number(saved) : 100;
      return Number.isFinite(num) ? Math.max(0, Math.min(100, Math.round(num))) : 100;
    } catch {
      return 100;
    }
  });
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [micPromptNotice, setMicPromptNotice] = useState<string | null>(null);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedInputDeviceId, setSelectedInputDeviceId] = useState<string>('');
  const [entranceQueue, setEntranceQueue] = useState<RoomEntranceEvent[]>([]);
  const [activeSeatEmotes, setActiveSeatEmotes] = useState<Record<string, RoomEmoteEvent>>({});
  const [floatingUnseatedEmotes, setFloatingUnseatedEmotes] = useState<RoomEmoteEvent[]>([]);

  // Real voice provider diagnostics & live audio level state
  const [voiceDiagnostics, setVoiceDiagnostics] = useState<VoiceDiagnosticsSnapshot>({
    provider: VOICE_CONFIG.voiceProvider,
    configured: false,
    connectionState: 'offline',
    channelId: null,
    role: 'none',
    micPermission: 'prompt',
    isPublishing: false,
    isMicMuted: true,
    isSpeakerMuted: false,
    speakerVolume,
    remoteSpeakerLevel: 0,
    autoplayBlocked: false,
    localAudioLevel: 0,
    subscribedUsers: [],
    lastError: null,
    missingEnv: [],
    tokenExpiresAtMs: null,
  });
  const [voiceSpeakingLevels, setVoiceSpeakingLevels] = useState<Record<string, number>>({});
  const [voiceSpeakingUids, setVoiceSpeakingUids] = useState<Set<string>>(new Set());

  const activeRoomRef = useRef<VoiceRoom | null>(null);
  activeRoomRef.current = activeRoom;
  const setActiveRoom = useCallback<React.Dispatch<React.SetStateAction<VoiceRoom | null>>>(
    (updater) => {
      setActiveRoomState((prev) => {
        const next =
          typeof updater === 'function'
            ? (updater as (p: VoiceRoom | null) => VoiceRoom | null)(prev)
            : updater;
        activeRoomRef.current = next;
        return next;
      });
    },
    []
  );
  const rivoUserRef = useRef(rivoUser);
  rivoUserRef.current = rivoUser;
  const micActiveRef = useRef(micActive);
  micActiveRef.current = micActive;
  const micMutedRef = useRef(micMuted);
  micMutedRef.current = micMuted;
  const lastBroadcastSpeakingRef = useRef<boolean>(false);
  const emoteTimersRef = useRef<Map<string, number>>(new Map());
  const seenEmoteIdsRef = useRef<Set<string>>(new Set());
  const adapterRef = useRef<VoiceProviderAdapter | null>(null);

  const requestVoiceToken = useCallback(async (roomId: string): Promise<VoiceTokenPayload | null> => {
    try {
      const payload = await apiRequest<VoiceTokenPayload>('/api/voice/token', {
        method: 'POST',
        body: { roomId },
      });
      return payload;
    } catch (err: any) {
      adapterRef.current?.setLastError(err?.message || 'Unable to reach the voice token endpoint.');
      return null;
    }
  }, []);

  // Initialize single-file VoiceProviderAdapter once
  if (!adapterRef.current) {
    adapterRef.current = new VoiceProviderAdapter();
  }

  useEffect(() => {
    const adapter = adapterRef.current!;
    adapter.setCallbacks({
      onStateChange: (snapshot) => {
        setVoiceDiagnostics(snapshot);
        setMicActive(snapshot.isPublishing);
        setMicMuted(snapshot.isMicMuted);
      },
      onAudioLevels: (levels, speakingSet) => {
        setVoiceSpeakingLevels(levels);
        setVoiceSpeakingUids(new Set(speakingSet));

        // Sync local real speaking state to room WebSocket so seat rings stay accurate across all clients
        const me = rivoUserRef.current;
        const room = activeRoomRef.current;
        if (me && room && micActiveRef.current) {
          const isNowSpeaking = !micMutedRef.current && speakingSet.has(me.uid);
          if (isNowSpeaking !== lastBroadcastSpeakingRef.current) {
            lastBroadcastSpeakingRef.current = isNowSpeaking;
            rivoSocket.send({
              type: 'voice:state',
              roomId: room.id,
              isMicLive: true,
              isMicMuted: micMutedRef.current,
              isSpeaking: isNowSpeaking,
            });
          }
        }
      },
      onRequestTokenRefresh: async (channelId) =>
        requestVoiceToken(activeRoomRef.current?.id || channelId),
      resolveUsername: (uid) => {
        const room = activeRoomRef.current;
        if (!room) return uid;
        const seatMatch = room.seats.find((s) => s.occupantUid === uid);
        if (seatMatch?.occupantName) return seatMatch.occupantName;
        const partMatch = room.participants.find((p) => p.uid === uid);
        return partMatch?.username || uid;
      },
    });
  }, [requestVoiceToken]);

  const refreshVoiceStatus = useCallback(async () => {
    const perm = await queryMicPermissionState();
    const applyStatus = (
      provider: VoiceProviderType,
      configured: boolean,
      error?: string | null,
      missingEnv?: string[]
    ) => {
      const adapter = adapterRef.current;
      if (adapter) {
        if (!configured && !activeRoomRef.current) {
          adapter.setUnconfigured(provider, error || 'Voice is not configured', perm, missingEnv);
        } else {
          adapter.syncProviderStatus(provider, configured, error, perm, missingEnv);
        }
      } else {
        setVoiceDiagnostics((prev) => ({
          ...prev,
          provider,
          configured,
          micPermission: perm,
          missingEnv: configured ? [] : missingEnv || [],
          connectionState: configured
            ? prev.connectionState === 'not_configured'
              ? 'offline'
              : prev.connectionState
            : 'not_configured',
          lastError: configured
            ? prev.lastError?.startsWith('Voice is not configured')
              ? null
              : prev.lastError
            : error || 'Voice is not configured',
        }));
      }
    };

    if (!rivoUser) {
      try {
        const health = await apiRequest<{
          voiceProvider?: VoiceProviderType;
          voiceConfigured?: boolean;
        }>('/api/health');
        const provider = health.voiceProvider || VOICE_CONFIG.voiceProvider;
        const configured = Boolean(health.voiceConfigured);
        applyStatus(
          provider,
          configured,
          configured ? null : 'Voice is not configured',
          []
        );
      } catch {
        setVoiceDiagnostics((prev) => ({ ...prev, micPermission: perm }));
      }
      return;
    }

    try {
      const status = await apiRequest<{
        provider: VoiceProviderType;
        configured: boolean;
        missingEnv?: string[];
        error?: string | null;
      }>('/api/voice/status');
      applyStatus(status.provider, status.configured, status.error, status.missingEnv);
    } catch (err: any) {
      // Fallback to public /api/health if /api/voice/status fails transiently (e.g. session registration race)
      try {
        const health = await apiRequest<{
          voiceProvider?: VoiceProviderType;
          voiceConfigured?: boolean;
        }>('/api/health');
        const provider = health.voiceProvider || VOICE_CONFIG.voiceProvider;
        const configured = Boolean(health.voiceConfigured);
        if (configured) {
          applyStatus(provider, true, null, []);
          return;
        }
      } catch {
        // Ignore secondary health failure; keep lastError honest without blaming credentials
      }
      setVoiceDiagnostics((prev) => ({
        ...prev,
        micPermission: perm,
        lastError: err?.message || prev.lastError,
      }));
    }
  }, [rivoUser]);

  useEffect(() => {
    if (rivoUser) {
      void refreshVoiceStatus();
    }
  }, [rivoUser, refreshVoiceStatus]);

  const shiftEntranceEvent = useCallback(() => {
    setEntranceQueue((prev) => prev.slice(1));
  }, []);

  const triggerLocalSeatEmote = useCallback((evt: RoomEmoteEvent) => {
    if (!evt?.id) return;
    if (seenEmoteIdsRef.current.has(evt.id)) return;
    seenEmoteIdsRef.current.add(evt.id);
    if (seenEmoteIdsRef.current.size > 120) {
      const oldest = seenEmoteIdsRef.current.values().next().value;
      if (oldest) seenEmoteIdsRef.current.delete(oldest);
    }

    const durationMs = Math.max(1800, Math.min(4500, evt.durationMs || 3000));
    const room = activeRoomRef.current;
    const isSeated =
      evt.seatIndex !== null &&
      evt.seatIndex !== undefined &&
      Boolean(room?.seats.some((s) => s.occupantUid === evt.uid && !s.isOwnerAbsent));

    if (isSeated) {
      const existingTimer = emoteTimersRef.current.get(evt.uid);
      if (existingTimer) window.clearTimeout(existingTimer);
      setActiveSeatEmotes((prev) => ({ ...prev, [evt.uid]: evt }));
      const tid = window.setTimeout(() => {
        setActiveSeatEmotes((prev) => {
          if (prev[evt.uid]?.id !== evt.id) return prev;
          const next = { ...prev };
          delete next[evt.uid];
          return next;
        });
        emoteTimersRef.current.delete(evt.uid);
      }, durationMs);
      emoteTimersRef.current.set(evt.uid, tid);
    } else {
      setFloatingUnseatedEmotes((prev) => [...prev.slice(-3), evt]);
      window.setTimeout(() => {
        setFloatingUnseatedEmotes((prev) => prev.filter((item) => item.id !== evt.id));
      }, durationMs);
    }
  }, []);

  const refreshAudioDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setAudioDevices(devices);
      const firstInput = devices.find((d) => d.kind === 'audioinput');
      if (firstInput && !selectedInputDeviceId) {
        setSelectedInputDeviceId(firstInput.deviceId);
      }
    } catch {
      // Ignore enumerateDevices errors
    }
  }, [selectedInputDeviceId]);

  const unlockVoiceAudio = useCallback(async () => {
    const adapter = adapterRef.current;
    if (!adapter) return;
    await adapter.unlockAudio();
  }, []);

  // Automatically unlock audio on the user's first tap/gesture after entering a room
  // and again whenever autoplay is flagged as blocked by the browser.
  useEffect(() => {
    if (!activeRoom) return;
    const onGesture = () => {
      void unlockVoiceAudio();
    };
    const onceOnly = !voiceDiagnostics.autoplayBlocked;
    window.addEventListener('pointerdown', onGesture, { once: onceOnly, passive: true });
    window.addEventListener('touchstart', onGesture, { once: onceOnly, passive: true });
    window.addEventListener('keydown', onGesture, { once: onceOnly });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('touchstart', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [activeRoom?.id, voiceDiagnostics.autoplayBlocked, unlockVoiceAudio]);

  /**
   * Connects to the voice room channel (channelId = room.id) as a listener (subscriber).
   * Never prompts for microphone permission here!
   */
  const connectVoiceChannel = useCallback(
    async (room: VoiceRoom) => {
      const adapter = adapterRef.current;
      if (!adapter) return;
      adapter.setSpeakerVolume(speakerVolume);
      adapter.setSpeakerMuted(speakerMuted);

      const tokenPayload = await requestVoiceToken(room.id);
      if (!tokenPayload || activeRoomRef.current?.id !== room.id) return;
      if (!tokenPayload.configured) {
        adapter.setUnconfigured(
          tokenPayload.provider || VOICE_CONFIG.voiceProvider,
          tokenPayload.error || 'Voice is not configured',
          undefined,
          tokenPayload.missingEnv
        );
        return;
      }

      // Connect strictly as listener first; publishing only starts when explicitly taking a seat / unmuting
      await adapter.connect({
        ...tokenPayload,
        role: 'subscriber',
      });
    },
    [requestVoiceToken, speakerMuted, speakerVolume]
  );

  const stopLocalMicOnly = useCallback(async () => {
    const adapter = adapterRef.current;
    const room = activeRoomRef.current;
    lastBroadcastSpeakingRef.current = false;

    if (adapter) {
      let subToken: VoiceTokenPayload | null = null;
      if (room && voiceDiagnostics.configured) {
        subToken = await requestVoiceToken(room.id);
      }
      await adapter.unpublishToListener(subToken);
    }

    setMicActive(false);
    setMicMuted(true);

    if (room) {
      rivoSocket.send({
        type: 'voice:state',
        roomId: room.id,
        isMicLive: false,
        isMicMuted: true,
        isSpeaking: false,
      });
    }
  }, [requestVoiceToken, voiceDiagnostics.configured]);

  /**
   * Publishes microphone for a seated user ONLY.
   * Requests a fresh server-issued publisher token, shows a friendly permission note,
   * prompts mic permission ONLY at this moment, and publishes with AEC + ANS + AGC ON.
   */
  const startLiveMicrophone = useCallback(
    async (overrideDeviceId?: string, overrideRoom?: VoiceRoom): Promise<boolean> => {
      const room = overrideRoom || activeRoomRef.current;
      const user = rivoUserRef.current;
      const adapter = adapterRef.current;
      if (!room || !user || !adapter) return false;

      if (room.status === 'CLOSED') {
        setSessionError('This room is closed.');
        return false;
      }
      if (room.micsUnavailable) {
        setSessionError(
          room.micsUnavailableReason || 'Voice seats are unavailable right now.'
        );
        return false;
      }

      const mySeat = room.seats.find(
        (s) => s.occupantUid === user.uid && !s.isOwnerAbsent
      );
      if (!mySeat) {
        setSessionError('Take an empty speaker seat first to turn on your microphone.');
        return false;
      }

      const myPart = room.participants.find((p) => p.uid === user.uid);
      if (myPart?.isMutedByAdmin) {
        setSessionError('You are currently muted by room leadership.');
        return false;
      }

      void unlockVoiceAudio();

      // Fetch fresh server-authoritative token (server confirms seat + not muted)
      const tokenPayload = await requestVoiceToken(room.id);
      if (activeRoomRef.current?.id !== room.id) return false;
      if (!tokenPayload) {
        setSessionError('Unable to reach the voice server right now. Please try again.');
        return false;
      }
      if (!tokenPayload.configured) {
        adapter.setUnconfigured(
          tokenPayload.provider || VOICE_CONFIG.voiceProvider,
          tokenPayload.error || 'Voice is not configured',
          undefined,
          tokenPayload.missingEnv
        );
        // Do not also set sessionError so "Voice is not configured" appears only once in the room banner
        return false;
      }

      if (tokenPayload.role !== 'publisher') {
        setSessionError(
          tokenPayload.isMutedByAdmin
            ? 'You are muted by room leadership.'
            : 'Take a speaker seat first to speak.'
        );
        return false;
      }

      const currentPerm = await queryMicPermissionState();
      if (currentPerm === 'prompt') {
        setMicPromptNotice(
          'Allow microphone access so friends on seats and listeners in this room can hear you.'
        );
      }

      const result = await adapter.publishMicrophone(
        tokenPayload,
        overrideDeviceId || selectedInputDeviceId || undefined
      );

      if (!result.ok) {
        setMicPromptNotice(
          result.permissionDenied
            ? 'Microphone permission was denied. You can still listen to the room, or enable mic access in your browser settings to talk.'
            : result.error || 'Could not start microphone.'
        );
        setSessionError(result.error || 'Could not start microphone.');
        rivoSocket.send({
          type: 'voice:state',
          roomId: room.id,
          isMicLive: false,
          isMicMuted: true,
          isSpeaking: false,
        });
        return false;
      }

      setMicPromptNotice(null);
      setSessionError(null);
      setMicActive(true);
      setMicMuted(false);
      await refreshAudioDevices();

      rivoSocket.send({
        type: 'voice:state',
        roomId: room.id,
        isMicLive: true,
        isMicMuted: false,
        isSpeaking: false,
      });
      return true;
    },
    [refreshAudioDevices, requestVoiceToken, selectedInputDeviceId]
  );

  const toggleMicrophone = useCallback(async () => {
    const room = activeRoomRef.current;
    const user = rivoUserRef.current;
    const adapter = adapterRef.current;
    if (!room || !user || !adapter) return;

    if (room.status === 'CLOSED') {
      setSessionError('This room is closed.');
      return;
    }
    if (room.micsUnavailable) {
      setSessionError(room.micsUnavailableReason || 'Voice seats are unavailable right now.');
      return;
    }

    const mySeat = room.seats.find(
      (s) => s.occupantUid === user.uid && !s.isOwnerAbsent
    );
    if (!mySeat) {
      setSessionError('Take an empty speaker seat first to turn on your microphone.');
      return;
    }

    const myPart = room.participants.find((p) => p.uid === user.uid);
    if (myPart?.isMutedByAdmin) {
      setSessionError('You are muted by room leadership.');
      return;
    }

    if (!micActiveRef.current) {
      await startLiveMicrophone();
      return;
    }

    void unlockVoiceAudio();
    const nextMuted = !micMutedRef.current;
    const ok = await adapter.setMicMuted(nextMuted);
    if (ok) {
      setMicMuted(nextMuted);
      if (nextMuted) {
        lastBroadcastSpeakingRef.current = false;
      }
      rivoSocket.send({
        type: 'voice:state',
        roomId: room.id,
        isMicLive: true,
        isMicMuted: nextMuted,
        isSpeaking: false,
      });
    }
  }, [startLiveMicrophone]);

  const toggleSpeaker = useCallback(() => {
    setSpeakerMuted((prev) => {
      const next = !prev;
      adapterRef.current?.setSpeakerMuted(next);
      return next;
    });
  }, []);

  const setSpeakerVolume = useCallback((volume: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(volume)));
    setSpeakerVolumeState(clamped);
    try {
      window.localStorage.setItem('rivo_room_local_volume', String(clamped));
    } catch {
      // ignore storage errors
    }
    adapterRef.current?.setSpeakerVolume(clamped);
    if (clamped === 0) {
      setSpeakerMuted(true);
      adapterRef.current?.setSpeakerMuted(true);
    } else if (speakerMuted) {
      setSpeakerMuted(false);
      adapterRef.current?.setSpeakerMuted(false);
    }
  }, [speakerMuted]);

  const executeJoinRoom = useCallback(
    async (roomId: string, password?: string, inviteToken?: string): Promise<VoiceRoom> => {
      const prevRoom = activeRoomRef.current;
      if (prevRoom && prevRoom.id !== roomId) {
        await adapterRef.current?.disconnect();
        rivoSocket.send({ type: 'room:unsubscribe', roomId: prevRoom.id });
        await apiRequest(`/api/rooms/${prevRoom.id}/leave`, { method: 'POST' }).catch(() => {});
      }

      const res = await apiRequest<{
        room: VoiceRoom;
        entranceEvents?: RoomEntranceEvent[];
        serverNowMs?: number;
      }>(`/api/rooms/${roomId}/join`, {
        method: 'POST',
        body: {
          ...(password ? { password } : {}),
          ...(inviteToken ? { inviteToken } : {}),
        },
      });
      if (typeof res.serverNowMs === 'number') {
        setServerClockOffsetMs(res.serverNowMs - Date.now());
      }
      setActiveRoom(res.room);
      setStoredLastRoomId(res.room.id);
      setIsMinimized(false);
      setUnreadMentionCount(0);
      setSessionError(null);
      setMicPromptNotice(null);
      if (Array.isArray(res.entranceEvents) && res.entranceEvents.length > 0) {
        setEntranceQueue((prev) => [...prev, ...res.entranceEvents!].slice(-8));
      }
      rivoSocket.send({ type: 'room:subscribe', roomId: res.room.id });
      void connectVoiceChannel(res.room);
      return res.room;
    },
    [connectVoiceChannel]
  );

  const joinRoom = useCallback(
    async (
      roomId: string,
      password?: string,
      inviteToken?: string,
      options?: { forceSwitch?: boolean }
    ): Promise<VoiceRoom> => {
      const prevRoom = activeRoomRef.current;
      // One room at a time: ask before switching to a different voice room
      if (prevRoom && prevRoom.id !== roomId && !options?.forceSwitch) {
        if (pendingSwitchResolverRef.current) {
          pendingSwitchResolverRef.current.reject(new Error('Room switch cancelled.'));
          pendingSwitchResolverRef.current = null;
        }
        return new Promise<VoiceRoom>((resolve, reject) => {
          pendingSwitchResolverRef.current = { resolve, reject };
          setPendingRoomSwitch({
            roomId,
            currentRoomTitle: prevRoom.title,
            password,
            inviteToken,
          });
        });
      }
      return executeJoinRoom(roomId, password, inviteToken);
    },
    [executeJoinRoom]
  );

  const confirmRoomSwitch = useCallback(async () => {
    const req = pendingRoomSwitch;
    const deferred = pendingSwitchResolverRef.current;
    setPendingRoomSwitch(null);
    pendingSwitchResolverRef.current = null;
    if (!req) return;
    try {
      const room = await executeJoinRoom(req.roomId, req.password, req.inviteToken);
      deferred?.resolve(room);
    } catch (err: any) {
      deferred?.reject(err instanceof Error ? err : new Error(String(err || 'Could not join room.')));
    }
  }, [executeJoinRoom, pendingRoomSwitch]);

  const cancelRoomSwitch = useCallback(() => {
    setPendingRoomSwitch(null);
    if (pendingSwitchResolverRef.current) {
      pendingSwitchResolverRef.current.reject(new Error('Stayed in current voice room.'));
      pendingSwitchResolverRef.current = null;
    }
  }, []);

  const attachCreatedRoom = useCallback(
    (room: VoiceRoom) => {
      setActiveRoom(room);
      setStoredLastRoomId(room.id);
      setIsMinimized(false);
      setUnreadMentionCount(0);
      setSessionError(null);
      setMicPromptNotice(null);
      rivoSocket.send({ type: 'room:subscribe', roomId: room.id });
      void connectVoiceChannel(room);
    },
    [connectVoiceChannel]
  );

  const leaveRoom = useCallback(async () => {
    const room = activeRoomRef.current;
    voiceBackgroundService.stopRoomSession();
    await adapterRef.current?.disconnect();
    setMicActive(false);
    setMicMuted(true);
    setMicPromptNotice(null);
    setVoiceSpeakingLevels({});
    setVoiceSpeakingUids(new Set());
    setUnreadMentionCount(0);
    if (room) {
      rivoSocket.send({ type: 'room:unsubscribe', roomId: room.id });
      await apiRequest(`/api/rooms/${room.id}/leave`, { method: 'POST' }).catch(() => {});
    }
    clearAllStaleRoomStorage();
    setActiveRoom(null);
    setIsMinimized(false);
    setEntranceQueue([]);
    setActiveSeatEmotes({});
    setFloatingUnseatedEmotes([]);
    emoteTimersRef.current.forEach((t) => window.clearTimeout(t));
    emoteTimersRef.current.clear();
  }, []);

  const minimizeRoom = useCallback(() => {
    if (activeRoomRef.current) setIsMinimized(true);
  }, []);

  const restoreRoom = useCallback(() => {
    if (activeRoomRef.current) {
      setIsMinimized(false);
      setUnreadMentionCount(0);
    }
  }, []);

  const clearUnreadMentions = useCallback(() => {
    setUnreadMentionCount(0);
  }, []);

  // Keep Media Session API, Screen Wake Lock (while seated), and Capacitor Foreground Service in sync
  useEffect(() => {
    if (!activeRoom || !rivoUser) {
      voiceBackgroundService.stopRoomSession();
      return;
    }
    const isSeatedNow = activeRoom.seats.some(
      (s) => s.occupantUid === rivoUser.uid && !s.isOwnerAbsent
    );
    voiceBackgroundService.syncRoomSession({
      roomId: activeRoom.id,
      roomTitle: activeRoom.title,
      coverImage: activeRoom.coverImage,
      muted: !micActive || micMuted,
      onToggleMute: () => {
        void toggleMicrophone();
      },
      onLeave: () => {
        void leaveRoom();
      },
    });
    voiceBackgroundService.setSeatedWakeLock(isSeatedNow);
  }, [activeRoom, rivoUser, micActive, micMuted, toggleMicrophone, leaveRoom]);

  // Auto-rejoin room state & voice channel when network comes back online
  useEffect(() => {
    const handleOnline = () => {
      const current = activeRoomRef.current;
      if (!current) return;
      rivoSocket.send({ type: 'room:subscribe', roomId: current.id });
      void apiRequest<{ room: VoiceRoom }>(`/api/rooms/${current.id}/join`, {
        method: 'POST',
        body: {},
      })
        .then((res) => {
          if (res?.room) {
            setActiveRoom(res.room);
            void connectVoiceChannel(res.room);
          }
        })
        .catch(() => {});
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [connectVoiceChannel]);

  // Re-subscribe room socket after reconnect
  useEffect(() => {
    if (!activeRoom) return;
    rivoSocket.send({ type: 'room:subscribe', roomId: activeRoom.id });
  }, [activeRoom?.id]);

  // Global room real-time WebSocket subscription (persists even while room is minimized!)
  useEffect(() => {
    const unsub = rivoSocket.subscribe((msg) => {
      const current = activeRoomRef.current;
      const me = rivoUserRef.current;
      if (!current || !me) return;

      if (msg.type === 'ws:connected') {
        rivoSocket.send({ type: 'room:subscribe', roomId: current.id });
        // Refresh room snapshot & keep voice healthy after socket reconnect
        void apiRequest<{ room: VoiceRoom }>(`/api/rooms/${current.id}`)
          .then((res) => {
            if (res?.room) setActiveRoom(res.room);
          })
          .catch(() => {});
        return;
      }

      if (msg.type === 'room:update' && msg.room?.id === current.id) {
        const updatedRoom = msg.room as VoiceRoom;
        setActiveRoom(updatedRoom);

        // Enforce server seat / admin-mute state immediately on client publisher
        const amIStillSeated = updatedRoom.seats.some(
          (s) => s.occupantUid === me.uid && !s.isOwnerAbsent
        );
        const myPart = updatedRoom.participants.find((p) => p.uid === me.uid);
        if (micActiveRef.current) {
          if (!amIStillSeated || updatedRoom.micsUnavailable) {
            void stopLocalMicOnly();
          } else if (myPart?.isMutedByAdmin && !micMutedRef.current) {
            void adapterRef.current?.setMicMuted(true);
            setMicMuted(true);
            setSessionError('You were muted by room leadership.');
          }
        }
      } else if (msg.type === 'room:voice_role_changed' && msg.roomId === current.id) {
        if (msg.kicked) {
          setSessionError('You were removed from the room by leadership.');
          void leaveRoom();
        } else if (!msg.isSeated) {
          void stopLocalMicOnly();
        } else if (msg.isMutedByAdmin) {
          void adapterRef.current?.setMicMuted(true);
          setMicMuted(true);
          setSessionError('You were muted by room leadership.');
        }
      } else if (msg.type === 'room:mode_changed' && msg.roomId === current.id && msg.room) {
        if (typeof msg.serverNowMs === 'number') {
          setServerClockOffsetMs(msg.serverNowMs - Date.now());
        }
        // Channel ID is room.id (unchanged), so real voice stays seamlessly connected!
        setActiveRoom(msg.room as VoiceRoom);
      } else if (msg.type === 'room:youtube_sync' && msg.roomId === current.id) {
        if (typeof msg.serverNowMs === 'number') {
          setServerClockOffsetMs(msg.serverNowMs - Date.now());
        }
        setActiveRoom((prev) =>
          prev && prev.id === current.id
            ? { ...prev, youtubeState: msg.youtubeState ?? null }
            : prev
        );
      } else if (msg.type === 'room:extra_seats_displaced' && msg.roomId === current.id) {
        // User was moved off an extra seat -> immediately stop mic & revert to listener (KEEP hearing room!)
        void stopLocalMicOnly();
        window.dispatchEvent(
          new CustomEvent('rivo:extra-seats-displaced', {
            detail: {
              roomId: current.id,
              message:
                msg.message || 'Extra seats were disabled — you have been moved to listeners.',
            },
          })
        );
      } else if (msg.type === 'room:closed' && msg.room?.id === current.id) {
        void adapterRef.current?.disconnect();
        setMicActive(false);
        setMicMuted(true);
        setActiveRoom(msg.room as VoiceRoom);
      } else if (msg.type === 'room:chat' && msg.roomId === current.id && msg.message) {
        // Track @mentions while minimized for the mini bubble red dot
        if (isMinimizedRef.current && msg.message.senderUid !== me.uid) {
          const text = String(msg.message.content || '').toLowerCase();
          const uname = String(me.username || '').toLowerCase();
          if ((uname && text.includes(`@${uname}`)) || text.includes('@all')) {
            setUnreadMentionCount((c) => c + 1);
          }
        }
        setActiveRoom((prev) => {
          if (!prev || prev.id !== current.id) return prev;
          if (prev.messages.some((m) => m.id === msg.message.id)) return prev;
          return { ...prev, messages: [...prev.messages, msg.message].slice(-120) };
        });
      } else if (msg.type === 'room:entrance' && msg.event?.roomId === current.id) {
        const evt = msg.event as RoomEntranceEvent;
        setEntranceQueue((prev) => {
          if (prev.some((e) => e.eventId === evt.eventId)) return prev;
          return [...prev, evt].slice(-8);
        });
      } else if (msg.type === 'room:emote' && msg.roomId === current.id && msg.event) {
        triggerLocalSeatEmote(msg.event as RoomEmoteEvent);
      }
    });
    return unsub;
  }, [leaveRoom, stopLocalMicOnly, triggerLocalSeatEmote]);

  // Coordinate single active microphone/speaker between minimized Voice Room and Game Match Voice
  const restoreRoomSpeakerOnGameEndRef = useRef(false);
  const speakerMutedStateRef = useRef(speakerMuted);
  speakerMutedStateRef.current = speakerMuted;

  useEffect(() => {
    const onGameClaimVoice = () => {
      if (micActiveRef.current) {
        void stopLocalMicOnly();
      }
      if (activeRoomRef.current && !speakerMutedStateRef.current) {
        restoreRoomSpeakerOnGameEndRef.current = true;
        setSpeakerMuted(true);
        adapterRef.current?.setSpeakerMuted(true);
      }
    };
    const onGameReleaseVoice = () => {
      if (restoreRoomSpeakerOnGameEndRef.current) {
        restoreRoomSpeakerOnGameEndRef.current = false;
        setSpeakerMuted(false);
        adapterRef.current?.setSpeakerMuted(false);
      }
    };
    window.addEventListener('rivo:game-voice-claim', onGameClaimVoice);
    window.addEventListener('rivo:game-voice-release', onGameReleaseVoice);
    return () => {
      window.removeEventListener('rivo:game-voice-claim', onGameClaimVoice);
      window.removeEventListener('rivo:game-voice-release', onGameReleaseVoice);
    };
  }, [stopLocalMicOnly]);

  // Clean up on sign-out or unmount
  useEffect(() => {
    if (!rivoUser && activeRoomRef.current) {
      void leaveRoom();
    }
  }, [rivoUser, leaveRoom]);

  useEffect(() => {
    return () => {
      voiceBackgroundService.stopRoomSession();
      void adapterRef.current?.disconnect();
    };
  }, []);

  const audioConnStatus = useMemo(
    () => mapConnectionStateToLegacyStatus(voiceDiagnostics.connectionState),
    [voiceDiagnostics.connectionState]
  );

  const audioTransportLabel = useMemo(() => {
    if (voiceDiagnostics.connectionState === 'not_configured') return 'Voice is not configured';
    return voiceDiagnostics.provider === 'agora' ? 'Agora Voice' : 'LiveKit Voice';
  }, [voiceDiagnostics.connectionState, voiceDiagnostics.provider]);

  const audioStatusMsg = useMemo(() => {
    if (voiceDiagnostics.connectionState === 'not_configured') return 'Voice is not configured';
    if (voiceDiagnostics.connectionState === 'reconnecting') return 'Reconnecting voice...';
    if (voiceDiagnostics.connectionState === 'connecting') return 'Connecting voice...';
    if (voiceDiagnostics.lastError) return voiceDiagnostics.lastError;
    return null;
  }, [voiceDiagnostics.connectionState, voiceDiagnostics.lastError]);

  const testVoiceSpeaker = useCallback(async () => {
    await unlockVoiceAudio();
    return playVoiceDiagnosticTestTone();
  }, [unlockVoiceAudio]);

  return (
    <VoiceSessionContext.Provider
      value={{
        activeRoom,
        setActiveRoom,
        isMinimized,
        minimizeRoom,
        restoreRoom,
        unreadMentionCount,
        clearUnreadMentions,
        pendingRoomSwitch,
        confirmRoomSwitch,
        cancelRoomSwitch,
        joinRoom,
        attachCreatedRoom,
        leaveRoom,
        micActive,
        micMuted,
        speakerMuted,
        speakerVolume,
        setSpeakerVolume,
        serverClockOffsetMs,
        audioConnStatus,
        audioTransportLabel,
        audioStatusMsg,
        sessionError,
        clearSessionError: () => setSessionError(null),
        audioDevices,
        selectedInputDeviceId,
        setSelectedInputDeviceId,
        refreshAudioDevices,
        startLiveMicrophone,
        stopLocalMicOnly,
        toggleMicrophone,
        toggleSpeaker,
        entranceQueue,
        shiftEntranceEvent,
        activeSeatEmotes,
        floatingUnseatedEmotes,
        triggerLocalSeatEmote,
        voiceProvider: voiceDiagnostics.provider,
        voiceConfigured: voiceDiagnostics.configured,
        voiceConnectionState: voiceDiagnostics.connectionState,
        voiceSpeakingLevels,
        voiceSpeakingUids,
        autoplayBlocked: voiceDiagnostics.autoplayBlocked,
        unlockVoiceAudio,
        micPermissionStatus: voiceDiagnostics.micPermission,
        micPromptNotice,
        clearMicPromptNotice: () => setMicPromptNotice(null),
        voiceDiagnostics,
        testVoiceSpeaker,
        refreshVoiceStatus,
      }}
    >
      {children}
    </VoiceSessionContext.Provider>
  );
}

export function useVoiceSession() {
  const ctx = useContext(VoiceSessionContext);
  if (!ctx) throw new Error('useVoiceSession must be used inside VoiceSessionProvider');
  return ctx;
}
