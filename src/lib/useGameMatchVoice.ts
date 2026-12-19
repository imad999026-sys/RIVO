import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  IAgoraRTCClient,
  IAgoraRTCRemoteUser,
  IMicrophoneAudioTrack,
} from 'agora-rtc-sdk-ng';
import { apiRequest, rivoSocket } from './api';
import { VOICE_CONFIG, type VoiceProviderType } from '../config/voiceConfig';

const GAME_VOICE_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export interface GameVoicePlayerRef {
  uid: string;
  username: string;
  avatarUrl: string;
  frameId?: string;
  level?: number;
  isBot?: boolean;
  botLabel?: string;
  teamId?: 'A' | 'B';
  isHost?: boolean;
}

export interface GameMatchVoiceController {
  /** True when the voice engine (Agora or WebRTC) is configured & available */
  isConfigured: boolean;
  /** Exact user-facing notice when voice is unconfigured or permission was denied */
  statusMessage: string | null;
  /** Local microphone live & unmuted state */
  micOn: boolean;
  /** Whether the browser mic permission has been granted and stream is open */
  micPermissionGranted: boolean;
  /** Speaker output muted state */
  speakerMuted: boolean;
  /** Board games with teams: restrict voice hearing/sending to teammates only */
  canUseTeamOnly: boolean;
  teamOnly: boolean;
  /** UIDs currently speaking (real audio-level detection, never faked) */
  speakingUids: string[];
  /** Peer UIDs muted locally by the user */
  mutedPeerUids: string[];
  /** Reason voice is disabled (host/admin toggle or dead spectator isolation) */
  voiceDisabledReason: string | null;
  /** Toggle local microphone (requests mic permission on first tap only) */
  toggleMic: () => Promise<void>;
  /** Toggle match speaker output */
  toggleSpeaker: () => void;
  /** Toggle Team-only voice mode (only active for team board games) */
  toggleTeamOnly: () => void;
  /** Locally mute/unmute a specific player in the match */
  toggleMutePeer: (peerUid: string) => void;
  /** Report a player via RIVO's real moderation endpoint */
  reportPlayer: (targetUid: string, targetUsername: string, reason: string) => Promise<void>;
  /** Block a player via RIVO's real block endpoint */
  blockPlayer: (targetUid: string) => Promise<void>;
}

interface MatchVoiceTokenResponse {
  configured: boolean;
  provider?: VoiceProviderType;
  channelId?: string;
  uid?: string;
  appId?: string;
  token?: string;
  expiresAtMs?: number;
  renewBeforeSec?: number;
  error?: string;
}

/**
 * Shared match voice engine for every RIVO game (lobby + in-game HUD).
 * - Uses server-issued Agora RTC tokens via /api/voice/token when Agora is configured.
 * - Shows "Voice is not configured" when server credentials are absent (never fakes voice).
 * - Requests microphone permission strictly on the first MIC tap (AEC + ANS + AGC ON).
 * - Supports team-only voice filtering, per-player mute, speaker mute, and real audio-level rings.
 */
export function useGameMatchVoice({
  matchId,
  myUid,
  players,
  supportsTeams,
  voiceEnabled = true,
  isDeadSpectator = false,
}: {
  matchId: string | null;
  myUid: string | null;
  players: GameVoicePlayerRef[];
  supportsTeams: boolean;
  voiceEnabled?: boolean;
  isDeadSpectator?: boolean;
}): GameMatchVoiceController {
  const [isConfigured, setIsConfigured] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(false);
  const [micPermissionGranted, setMicPermissionGranted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [teamOnly, setTeamOnly] = useState(false);
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [remoteSpeakingMap, setRemoteSpeakingMap] = useState<Record<string, boolean>>({});
  const [mutedPeerUids, setMutedPeerUids] = useState<string[]>([]);

  // Agora state refs
  const activeModeRef = useRef<'none' | 'agora' | 'webrtc'>('none');
  const agoraClientRef = useRef<IAgoraRTCClient | null>(null);
  const agoraMicTrackRef = useRef<IMicrophoneAudioTrack | null>(null);
  const agoraRemoteUsersRef = useRef<Map<string, IAgoraRTCRemoteUser>>(new Map());
  const agoraChannelRef = useRef<string | null>(null);
  const agoraTokenPayloadRef = useRef<MatchVoiceTokenResponse | null>(null);
  const renewTimerRef = useRef<number | null>(null);
  const peerTeamOnlyMapRef = useRef<Map<string, boolean>>(new Map());

  // Legacy WebRTC fallback refs (used only when provider !== 'agora')
  const localStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterTimerRef = useRef<number | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteAudioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());

  const speakerMutedRef = useRef(false);
  const teamOnlyRef = useRef(false);
  const mutedPeerSetRef = useRef<Set<string>>(new Set());
  const playersRef = useRef<GameVoicePlayerRef[]>(players);
  const myUidRef = useRef<string | null>(myUid);
  const matchIdRef = useRef<string | null>(matchId);
  const micOnRef = useRef(false);
  const sessionEpochRef = useRef(0);

  playersRef.current = players;
  myUidRef.current = myUid;
  matchIdRef.current = matchId;
  speakerMutedRef.current = speakerMuted;
  teamOnlyRef.current = teamOnly;
  micOnRef.current = micOn;

  const voiceDisabledReason = useMemo(() => {
    if (!voiceEnabled) return 'Voice chat is disabled for this room.';
    if (isDeadSpectator) return 'Spectator mode: voice & chat isolated from living players.';
    return null;
  }, [voiceEnabled, isDeadSpectator]);

  const myPlayer = useMemo(
    () => players.find((p) => p.uid === myUid) || null,
    [players, myUid]
  );
  const canUseTeamOnly = Boolean(
    supportsTeams && myPlayer?.teamId && players.some((p) => p.teamId && p.teamId !== myPlayer.teamId)
  );

  useEffect(() => {
    if (!canUseTeamOnly && teamOnly) {
      setTeamOnly(false);
    }
  }, [canUseTeamOnly, teamOnly]);

  const shouldHearPeer = useCallback((peerUid: string): boolean => {
    if (speakerMutedRef.current) return false;
    if (mutedPeerSetRef.current.has(peerUid)) return false;
    const me = playersRef.current.find((p) => p.uid === myUidRef.current);
    const peer = playersRef.current.find((p) => p.uid === peerUid);
    const peerWantsTeamOnly = Boolean(peerTeamOnlyMapRef.current.get(peerUid));
    if ((teamOnlyRef.current || peerWantsTeamOnly) && me?.teamId && peer?.teamId && me.teamId !== peer.teamId) {
      return false;
    }
    return true;
  }, []);

  const syncAllRemoteAudioVolumes = useCallback(() => {
    for (const [peerUid, audioEl] of remoteAudioRefs.current.entries()) {
      const audible = shouldHearPeer(peerUid);
      audioEl.muted = !audible;
      audioEl.volume = audible ? 1 : 0;
    }
    for (const [peerUid, remoteUser] of agoraRemoteUsersRef.current.entries()) {
      const audible = shouldHearPeer(peerUid);
      try {
        remoteUser.audioTrack?.setVolume(audible ? 100 : 0);
      } catch {
        // ignore if track unsubscribed
      }
    }
  }, [shouldHearPeer]);

  useEffect(() => {
    mutedPeerSetRef.current = new Set(mutedPeerUids);
    syncAllRemoteAudioVolumes();
  }, [mutedPeerUids, speakerMuted, teamOnly, players, syncAllRemoteAudioVolumes]);

  const stopLocalMic = useCallback(() => {
    if (meterTimerRef.current !== null) {
      window.clearInterval(meterTimerRef.current);
      meterTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    if (agoraMicTrackRef.current) {
      const micTrack = agoraMicTrackRef.current;
      agoraMicTrackRef.current = null;
      if (agoraClientRef.current) {
        void agoraClientRef.current.unpublish([micTrack]).catch(() => {});
      }
      try {
        micTrack.stop();
        micTrack.close();
      } catch {
        // ignore
      }
    }
    for (const pc of peersRef.current.values()) {
      for (const sender of pc.getSenders()) {
        if (sender.track && sender.track.kind === 'audio') {
          try {
            void sender.replaceTrack(null);
          } catch {
            // Peer closing
          }
        }
      }
    }
    setMicOn(false);
    setLocalSpeaking(false);
    if (matchIdRef.current) {
      rivoSocket.send({
        type: 'game_voice:state',
        matchId: matchIdRef.current,
        isMicLive: false,
        isMicMuted: true,
        isSpeaking: false,
        teamOnly: teamOnlyRef.current,
      });
    }
  }, []);

  const teardownVoiceChannel = useCallback(() => {
    sessionEpochRef.current += 1;
    if (renewTimerRef.current !== null) {
      window.clearTimeout(renewTimerRef.current);
      renewTimerRef.current = null;
    }
    stopLocalMic();

    if (agoraClientRef.current) {
      const client = agoraClientRef.current;
      agoraClientRef.current = null;
      client.removeAllListeners();
      void client.leave().catch(() => {});
    }
    agoraRemoteUsersRef.current.clear();
    agoraChannelRef.current = null;
    agoraTokenPayloadRef.current = null;
    peerTeamOnlyMapRef.current.clear();
    activeModeRef.current = 'none';

    for (const pc of peersRef.current.values()) {
      pc.close();
    }
    peersRef.current.clear();
    for (const audioEl of remoteAudioRefs.current.values()) {
      audioEl.pause();
      audioEl.srcObject = null;
      audioEl.remove();
    }
    remoteAudioRefs.current.clear();
    setRemoteSpeakingMap({});
    setMicPermissionGranted(false);
  }, [stopLocalMic]);

  const getOrCreatePeer = useCallback(
    (peerUid: string): RTCPeerConnection | null => {
      if (typeof RTCPeerConnection === 'undefined') return null;
      const existing = peersRef.current.get(peerUid);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: GAME_VOICE_ICE_SERVERS });

      if (localStreamRef.current) {
        const allowSendToPeer =
          !teamOnlyRef.current ||
          (() => {
            const me = playersRef.current.find((p) => p.uid === myUidRef.current);
            const peer = playersRef.current.find((p) => p.uid === peerUid);
            return !me?.teamId || !peer?.teamId || me.teamId === peer.teamId;
          })();
        if (allowSendToPeer) {
          for (const track of localStreamRef.current.getTracks()) {
            pc.addTrack(track, localStreamRef.current);
          }
        }
      }

      pc.onicecandidate = (e) => {
        if (e.candidate && matchIdRef.current) {
          rivoSocket.send({
            type: 'game_voice:ice-candidate',
            matchId: matchIdRef.current,
            targetUid: peerUid,
            candidate: e.candidate,
          });
        }
      };

      pc.ontrack = (evt) => {
        const stream = evt.streams[0];
        if (!stream) return;
        let audioEl = remoteAudioRefs.current.get(peerUid);
        if (!audioEl) {
          audioEl = document.createElement('audio');
          audioEl.autoplay = true;
          audioEl.setAttribute('playsinline', 'true');
          document.body.appendChild(audioEl);
          remoteAudioRefs.current.set(peerUid, audioEl);
        }
        audioEl.srcObject = stream;
        const audible = shouldHearPeer(peerUid);
        audioEl.muted = !audible;
        audioEl.volume = audible ? 1 : 0;
        void audioEl.play().catch(() => {});
      };

      peersRef.current.set(peerUid, pc);
      return pc;
    },
    [shouldHearPeer]
  );

  // Connect to the voice engine channel (channelId = matchId) when entering a match/lobby
  useEffect(() => {
    if (!matchId || !myUid || !voiceEnabled || isDeadSpectator) {
      teardownVoiceChannel();
      setIsConfigured(false);
      setStatusMessage(
        !matchId || !myUid
          ? null
          : !voiceEnabled
            ? 'Voice chat disabled'
            : 'Eliminated · Voice isolated'
      );
      return;
    }

    let cancelled = false;
    const epoch = ++sessionEpochRef.current;
    setIsConfigured(false);
    setStatusMessage(null);
    window.dispatchEvent(new CustomEvent('rivo:game-voice-claim', { detail: { matchId } }));

    const scheduleProactiveRenewal = (tokenRes: MatchVoiceTokenResponse, renewFn: (didExpire: boolean) => void) => {
      if (renewTimerRef.current !== null) {
        window.clearTimeout(renewTimerRef.current);
        renewTimerRef.current = null;
      }
      if (!tokenRes.expiresAtMs) return;
      const renewBeforeMs = Math.max(60, tokenRes.renewBeforeSec ?? VOICE_CONFIG.tokenRenewBeforeSec) * 1000;
      const delayMs = Math.max(15_000, tokenRes.expiresAtMs - renewBeforeMs - Date.now());
      renewTimerRef.current = window.setTimeout(() => {
        if (cancelled || sessionEpochRef.current !== epoch) return;
        renewFn(false);
      }, delayMs);
    };

    const connectAgoraMatch = async (res: MatchVoiceTokenResponse): Promise<boolean> => {
      if (!res.appId || !res.token || !res.channelId) {
        setIsConfigured(false);
        setStatusMessage('Voice is not configured');
        return false;
      }
      const { default: AgoraRTC } = await import('agora-rtc-sdk-ng');
      if (cancelled || sessionEpochRef.current !== epoch) return false;

      AgoraRTC.setLogLevel(3);
      AgoraRTC.onAutoplayFailed = () => {
        if (cancelled || sessionEpochRef.current !== epoch) return;
        setStatusMessage('Tap anywhere to enable match voice audio.');
      };
      const client = AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });
      agoraClientRef.current = client;
      agoraChannelRef.current = res.channelId;
      agoraTokenPayloadRef.current = res;
      activeModeRef.current = 'agora';

      try {
        await client.setClientRole('audience');
      } catch (roleErr) {
        client.removeAllListeners();
        if (agoraClientRef.current === client) agoraClientRef.current = null;
        if (activeModeRef.current === 'agora') activeModeRef.current = 'none';
        throw roleErr;
      }
      if (cancelled || sessionEpochRef.current !== epoch || agoraClientRef.current !== client) {
        client.removeAllListeners();
        return false;
      }

      const subscribeRemote = async (remoteUser: IAgoraRTCRemoteUser) => {
        if (agoraClientRef.current !== client || sessionEpochRef.current !== epoch) return;
        try {
          await client.subscribe(remoteUser, 'audio');
          if (agoraClientRef.current !== client || sessionEpochRef.current !== epoch) return;
          const uid = String(remoteUser.uid);
          agoraRemoteUsersRef.current.set(uid, remoteUser);
          if (remoteUser.audioTrack) {
            remoteUser.audioTrack.setVolume(shouldHearPeer(uid) ? 100 : 0);
            try {
              const trackWithDevice = remoteUser.audioTrack as unknown as {
                setPlaybackDevice?: (id: string) => Promise<void>;
              };
              if (
                typeof AgoraRTC.getPlaybackDevices === 'function' &&
                typeof trackWithDevice.setPlaybackDevice === 'function'
              ) {
                void AgoraRTC.getPlaybackDevices()
                  .then((devices) => {
                    const speaker =
                      devices.find((d) => /speaker|loudspeaker|speakerphone/i.test(d.label)) ||
                      devices.find((d) => d.deviceId === 'default') ||
                      devices[0];
                    if (speaker?.deviceId) {
                      return trackWithDevice.setPlaybackDevice?.(speaker.deviceId);
                    }
                  })
                  .catch(() => {});
              }
            } catch {
              // Non-fatal
            }
            try {
              remoteUser.audioTrack.play();
            } catch {
              // Autoplay unlock handled on next tap
            }
          }
        } catch {
          // Ignore transient subscribe errors
        }
      };

      client.on('user-published', async (user, mediaType) => {
        if (mediaType === 'audio') {
          await subscribeRemote(user);
        }
      });

      client.on('user-unpublished', (user, mediaType) => {
        if (mediaType !== 'audio') return;
        const uid = String(user.uid);
        setRemoteSpeakingMap((prev) => {
          if (!prev[uid]) return prev;
          const next = { ...prev };
          delete next[uid];
          return next;
        });
      });

      client.on('user-info-updated', (uid, msg) => {
        if (msg !== 'mute-audio') return;
        const suid = String(uid);
        setRemoteSpeakingMap((prev) => {
          if (!prev[suid]) return prev;
          const next = { ...prev };
          delete next[suid];
          return next;
        });
      });

      client.on('user-left', (user) => {
        const uid = String(user.uid);
        agoraRemoteUsersRef.current.delete(uid);
        setRemoteSpeakingMap((prev) => {
          if (!prev[uid]) return prev;
          const next = { ...prev };
          delete next[uid];
          return next;
        });
      });

      client.on('connection-state-change', (curState, _revState, reason) => {
        if (cancelled || agoraClientRef.current !== client) return;
        if (curState === 'RECONNECTING') {
          setStatusMessage('Reconnecting voice...');
        } else if (curState === 'CONNECTED') {
          setStatusMessage(null);
        } else if (curState === 'DISCONNECTED' && reason && reason !== 'LEAVE') {
          setStatusMessage('Voice connection lost. Rejoining...');
        }
      });

      const renewMatchToken = (didExpire: boolean) => {
        if (!matchIdRef.current || agoraClientRef.current !== client || cancelled || sessionEpochRef.current !== epoch) return;
        void apiRequest<MatchVoiceTokenResponse>('/api/voice/token', {
          method: 'POST',
          body: { roomId: matchIdRef.current },
        })
          .then(async (fresh) => {
            if (cancelled || sessionEpochRef.current !== epoch || agoraClientRef.current !== client) return;
            if (!fresh.configured || !fresh.token || !fresh.appId || !fresh.channelId) {
              teardownVoiceChannel();
              setIsConfigured(false);
              setStatusMessage(fresh.error || 'Voice is not configured');
              return;
            }
            agoraTokenPayloadRef.current = fresh;
            if (!didExpire && client.connectionState === 'CONNECTED') {
              await client.renewToken(fresh.token);
              scheduleProactiveRenewal(fresh, renewMatchToken);
            } else {
              const wasMicLive = micOnRef.current && Boolean(agoraMicTrackRef.current);
              teardownVoiceChannel();
              const ok = await connectAgoraMatch(fresh);
              if (ok) {
                setIsConfigured(true);
                setStatusMessage(
                  wasMicLive ? 'Voice reconnected — tap Mic to resume speaking.' : null
                );
              }
            }
          })
          .catch((renewErr: any) => {
            if (cancelled || sessionEpochRef.current !== epoch || agoraClientRef.current !== client) return;
            setStatusMessage(renewErr?.message || 'Unable to renew voice token.');
          });
      };

      client.on('token-privilege-will-expire', () => renewMatchToken(false));
      client.on('token-privilege-did-expire', () => renewMatchToken(true));

      try {
        client.enableAudioVolumeIndicator();
      } catch {
        // Optional volume indicator
      }

      client.on('volume-indicator', (volumes) => {
        if (agoraClientRef.current !== client) return;
        let localNow = false;
        const nextRemote: Record<string, boolean> = {};
        for (const v of volumes) {
          const uid = String(v.uid ?? '').trim();
          const speaking = v.level >= VOICE_CONFIG.speakingThreshold;
          if (!uid || uid === myUidRef.current || uid === '0') {
            localNow = Boolean(micOnRef.current && speaking);
          } else if (speaking) {
            nextRemote[uid] = true;
          }
        }
        setLocalSpeaking(localNow);
        setRemoteSpeakingMap(nextRemote);
      });

      try {
        await client.join(res.appId, res.channelId, res.token, res.uid || myUid);
      } catch (joinErr) {
        client.removeAllListeners();
        await client.leave().catch(() => {});
        if (agoraClientRef.current === client) agoraClientRef.current = null;
        if (activeModeRef.current === 'agora') activeModeRef.current = 'none';
        agoraChannelRef.current = null;
        agoraTokenPayloadRef.current = null;
        throw joinErr;
      }
      if (cancelled || sessionEpochRef.current !== epoch || agoraClientRef.current !== client) {
        await client.leave().catch(() => {});
        client.removeAllListeners();
        if (agoraClientRef.current === client) agoraClientRef.current = null;
        return false;
      }

      scheduleProactiveRenewal(res, renewMatchToken);

      for (const remoteUser of client.remoteUsers) {
        if (remoteUser.hasAudio) {
          void subscribeRemote(remoteUser);
        }
      }
      return true;
    };

    const fetchTokenWithRetry = async (attemptsLeft = 2): Promise<MatchVoiceTokenResponse> => {
      try {
        return await apiRequest<MatchVoiceTokenResponse>('/api/voice/token', {
          method: 'POST',
          body: { roomId: matchId },
        });
      } catch (err) {
        if (attemptsLeft > 1 && !cancelled && sessionEpochRef.current === epoch) {
          await new Promise((r) => window.setTimeout(r, 600));
          if (!cancelled && sessionEpochRef.current === epoch) {
            return fetchTokenWithRetry(attemptsLeft - 1);
          }
        }
        throw err;
      }
    };

    void fetchTokenWithRetry(2)
      .then(async (res) => {
        if (cancelled || sessionEpochRef.current !== epoch) return;
        if (!res.configured) {
          setIsConfigured(false);
          setStatusMessage(res.error || 'Voice is not configured');
          return;
        }
        rivoSocket.send({ type: 'game_voice:join', matchId });

        if ((res.provider || VOICE_CONFIG.voiceProvider) === 'agora' && res.appId && res.token) {
          try {
            const connected = await connectAgoraMatch(res);
            if (cancelled || sessionEpochRef.current !== epoch) return;
            if (connected) {
              setIsConfigured(true);
              setStatusMessage(null);
            }
          } catch (err: any) {
            if (cancelled || sessionEpochRef.current !== epoch) return;
            setIsConfigured(false);
            setStatusMessage(err?.message || 'Unable to connect voice channel.');
          }
        } else {
          if (typeof RTCPeerConnection === 'undefined') {
            setIsConfigured(false);
            setStatusMessage('Voice is not configured');
            return;
          }
          activeModeRef.current = 'webrtc';
          setIsConfigured(true);
          setStatusMessage(null);
        }
      })
      .catch(async (err: any) => {
        if (cancelled || sessionEpochRef.current !== epoch) return;
        const httpStatus = Number(err?.status || err?.statusCode || 0);
        if (httpStatus === 400 || httpStatus === 403 || httpStatus === 404) {
          setIsConfigured(false);
          setStatusMessage(err?.message || 'Voice is unavailable for this match.');
          return;
        }
        // Check /api/health so transient API/match-sync errors don't falsely report "Voice is not configured"
        try {
          const health = await apiRequest<{ voiceConfigured?: boolean }>('/api/health');
          if (cancelled || sessionEpochRef.current !== epoch) return;
          if (health.voiceConfigured) {
            setIsConfigured(false);
            setStatusMessage(err?.message || 'Unable to connect game voice right now.');
            return;
          }
        } catch {
          // Keep status clear below
        }
        setIsConfigured(false);
        setStatusMessage(err?.message || 'Voice is not configured');
      });

    // Unlock remote audio playback on the user's first gesture inside the match
    const unlockRemoteAudioOnGesture = () => {
      for (const remoteUser of agoraRemoteUsersRef.current.values()) {
        try {
          remoteUser.audioTrack?.play();
        } catch {
          // ignore
        }
      }
      for (const audioEl of remoteAudioRefs.current.values()) {
        void audioEl.play().catch(() => {});
      }
      setStatusMessage((prev) =>
        prev === 'Tap anywhere to enable match voice audio.' ? null : prev
      );
    };
    window.addEventListener('pointerdown', unlockRemoteAudioOnGesture, { once: true, passive: true });
    window.addEventListener('touchstart', unlockRemoteAudioOnGesture, { once: true, passive: true });

    const unsub = rivoSocket.subscribe(async (msg: any) => {
      if (cancelled) return;
      if (msg.type === 'ws:connected' && matchIdRef.current) {
        rivoSocket.send({ type: 'game_voice:join', matchId: matchIdRef.current });
        rivoSocket.send({
          type: 'game_voice:state',
          matchId: matchIdRef.current,
          isMicLive: micOnRef.current,
          isMicMuted: !micOnRef.current,
          isSpeaking: false,
          teamOnly: teamOnlyRef.current,
        });
        return;
      }
      if (msg.matchId !== matchId) return;

      if (msg.type === 'game_voice:state' && msg.peerUid) {
        peerTeamOnlyMapRef.current.set(msg.peerUid, Boolean(msg.teamOnly));
        syncAllRemoteAudioVolumes();
        if (activeModeRef.current !== 'agora') {
          const isPeerSpeaking = Boolean(msg.isSpeaking) && Boolean(msg.isMicLive) && !Boolean(msg.isMicMuted);
          setRemoteSpeakingMap((prev) => {
            if (Boolean(prev[msg.peerUid]) === isPeerSpeaking) return prev;
            return { ...prev, [msg.peerUid]: isPeerSpeaking };
          });
        }
        return;
      }

      if (activeModeRef.current === 'agora') return;

      if (msg.type === 'game_voice:peer-joined' && msg.peerUid && msg.peerUid !== myUid) {
        try {
          const pc = getOrCreatePeer(msg.peerUid);
          if (pc && localStreamRef.current) {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            rivoSocket.send({
              type: 'game_voice:offer',
              matchId,
              targetUid: msg.peerUid,
              sdp: offer,
            });
          }
        } catch {
          // Peer will renegotiate
        }
      } else if (msg.type === 'game_voice:offer' && msg.fromUid && msg.sdp) {
        try {
          const pc = getOrCreatePeer(msg.fromUid);
          if (!pc) return;
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          rivoSocket.send({
            type: 'game_voice:answer',
            matchId,
            targetUid: msg.fromUid,
            sdp: answer,
          });
        } catch {
          // Ignore stale offer
        }
      } else if (msg.type === 'game_voice:answer' && msg.fromUid && msg.sdp) {
        const pc = peersRef.current.get(msg.fromUid);
        if (pc) {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp)).catch(() => {});
        }
      } else if (msg.type === 'game_voice:ice-candidate' && msg.fromUid && msg.candidate) {
        const pc = peersRef.current.get(msg.fromUid);
        if (pc) {
          await pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
        }
      } else if (msg.type === 'game_voice:peer-left' && msg.peerUid) {
        peersRef.current.get(msg.peerUid)?.close();
        peersRef.current.delete(msg.peerUid);
        const audioEl = remoteAudioRefs.current.get(msg.peerUid);
        if (audioEl) {
          audioEl.pause();
          audioEl.srcObject = null;
          audioEl.remove();
          remoteAudioRefs.current.delete(msg.peerUid);
        }
        setRemoteSpeakingMap((prev) => {
          if (!prev[msg.peerUid]) return prev;
          const next = { ...prev };
          delete next[msg.peerUid];
          return next;
        });
      }
    });

    return () => {
      cancelled = true;
      window.removeEventListener('pointerdown', unlockRemoteAudioOnGesture);
      window.removeEventListener('touchstart', unlockRemoteAudioOnGesture);
      unsub();
      rivoSocket.send({ type: 'game_voice:leave', matchId });
      teardownVoiceChannel();
      window.dispatchEvent(new CustomEvent('rivo:game-voice-release', { detail: { matchId } }));
    };
  }, [
    matchId,
    myUid,
    voiceEnabled,
    isDeadSpectator,
    getOrCreatePeer,
    shouldHearPeer,
    syncAllRemoteAudioVolumes,
    teardownVoiceChannel,
  ]);

  // Update outgoing WebRTC tracks when toggling Team-only mode while mic is live
  useEffect(() => {
    if (activeModeRef.current === 'agora') {
      syncAllRemoteAudioVolumes();
      return;
    }
    if (!localStreamRef.current) return;
    const audioTrack = localStreamRef.current.getAudioTracks()[0] || null;
    if (!audioTrack) return;
    const me = players.find((p) => p.uid === myUid);
    for (const [peerUid, pc] of peersRef.current.entries()) {
      const peer = players.find((p) => p.uid === peerUid);
      const allowSend =
        !teamOnly || !me?.teamId || !peer?.teamId || me.teamId === peer.teamId;
      for (const sender of pc.getSenders()) {
        if (sender.track?.kind === 'audio' || sender.track === null) {
          void sender.replaceTrack(allowSend && micOn ? audioTrack : null).catch(() => {});
        }
      }
    }
  }, [teamOnly, micOn, players, myUid, syncAllRemoteAudioVolumes]);

  const toggleMic = useCallback(async () => {
    if (!matchId || !myUid) return;

    if (voiceDisabledReason) {
      setStatusMessage(voiceDisabledReason);
      return;
    }

    if (!isConfigured) {
      setStatusMessage('Voice is not configured');
      return;
    }

    // Toggle Agora mic track without re-prompting
    if (activeModeRef.current === 'agora' && agoraMicTrackRef.current) {
      const nextOn = !micOnRef.current;
      try {
        await agoraMicTrackRef.current.setMuted(!nextOn);
        setMicOn(nextOn);
        if (!nextOn) setLocalSpeaking(false);
        rivoSocket.send({
          type: 'game_voice:state',
          matchId,
          isMicLive: nextOn,
          isMicMuted: !nextOn,
          isSpeaking: false,
          teamOnly: teamOnlyRef.current,
        });
      } catch (err: any) {
        setStatusMessage(err?.message || 'Unable to toggle microphone.');
      }
      return;
    }

    // Toggle WebRTC mic track without re-prompting
    if (localStreamRef.current) {
      const nextOn = !micOnRef.current;
      for (const track of localStreamRef.current.getAudioTracks()) {
        track.enabled = nextOn;
      }
      setMicOn(nextOn);
      if (!nextOn) setLocalSpeaking(false);
      rivoSocket.send({
        type: 'game_voice:state',
        matchId,
        isMicLive: nextOn,
        isMicMuted: !nextOn,
        isSpeaking: false,
        teamOnly: teamOnlyRef.current,
      });
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setIsConfigured(false);
      setStatusMessage('Microphone is not supported in this browser.');
      return;
    }

    try {
      // Agora path on first MIC tap
      if (activeModeRef.current === 'agora' && agoraClientRef.current) {
        const client = agoraClientRef.current;
        if (client.connectionState !== 'CONNECTED') {
          setStatusMessage('Connecting voice channel, please try again in a moment.');
          return;
        }
        // Unlock any remote audio tracks paused by autoplay policy on this user gesture
        for (const remoteUser of agoraRemoteUsersRef.current.values()) {
          try {
            remoteUser.audioTrack?.play();
          } catch {
            // ignore
          }
        }
        const { default: AgoraRTC } = await import('agora-rtc-sdk-ng');
        const currentTokenInfo = agoraTokenPayloadRef.current;
        const tokenExpiringSoon =
          !currentTokenInfo?.token ||
          (typeof currentTokenInfo.expiresAtMs === 'number' &&
            Date.now() >= currentTokenInfo.expiresAtMs - 90_000);
        if (tokenExpiringSoon) {
          const fresh = await apiRequest<MatchVoiceTokenResponse>('/api/voice/token', {
            method: 'POST',
            body: { roomId: matchId },
          });
          if (!fresh.configured || !fresh.token) {
            setIsConfigured(false);
            setStatusMessage(fresh.error || 'Voice is not configured');
            return;
          }
          agoraTokenPayloadRef.current = fresh;
          await client.renewToken(fresh.token);
        }
        await client.setClientRole('host');
        const track = await AgoraRTC.createMicrophoneAudioTrack({
          AEC: true,
          ANS: true,
          AGC: true,
        });
        if (agoraClientRef.current !== client || client.connectionState !== 'CONNECTED') {
          track.stop();
          track.close();
          return;
        }
        agoraMicTrackRef.current = track;
        await client.publish([track]);
        setMicPermissionGranted(true);
        setMicOn(true);
        setStatusMessage(null);
        rivoSocket.send({
          type: 'game_voice:state',
          matchId,
          isMicLive: true,
          isMicMuted: false,
          isSpeaking: false,
          teamOnly: teamOnlyRef.current,
        });
        return;
      }

      if (typeof RTCPeerConnection === 'undefined') {
        setIsConfigured(false);
        setStatusMessage('Voice is not configured');
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      localStreamRef.current = stream;
      setMicPermissionGranted(true);
      setMicOn(true);
      setStatusMessage(null);

      const realPeers = playersRef.current.filter((p) => p.uid !== myUid && !p.isBot);
      for (const peer of realPeers) {
        const pc = getOrCreatePeer(peer.uid);
        if (!pc) continue;
        const me = playersRef.current.find((p) => p.uid === myUid);
        const allowSend = !teamOnlyRef.current || !me?.teamId || !peer.teamId || me.teamId === peer.teamId;
        const existingSenders = pc.getSenders();
        for (const track of stream.getAudioTracks()) {
          const alreadySending = existingSenders.some((s) => s.track === track);
          if (!alreadySending) {
            pc.addTrack(track, stream);
          }
          if (!allowSend) {
            const sender = pc.getSenders().find((s) => s.track === track);
            if (sender) void sender.replaceTrack(null).catch(() => {});
          }
        }
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          rivoSocket.send({
            type: 'game_voice:offer',
            matchId,
            targetUid: peer.uid,
            sdp: offer,
          });
        } catch {
          // Peer will answer on next join
        }
      }

      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtxCtor) {
        const ctx = new AudioCtxCtor();
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        let prevSpeaking = false;

        meterTimerRef.current = window.setInterval(() => {
          if (!localStreamRef.current || !micOnRef.current) {
            if (prevSpeaking) {
              prevSpeaking = false;
              setLocalSpeaking(false);
            }
            return;
          }
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) {
            const norm = (buf[i] - 128) / 128;
            sum += norm * norm;
          }
          const rms = Math.sqrt(sum / buf.length);
          const speakingNow = rms > 0.032;
          if (speakingNow !== prevSpeaking) {
            prevSpeaking = speakingNow;
            setLocalSpeaking(speakingNow);
            if (matchIdRef.current) {
              rivoSocket.send({
                type: 'game_voice:state',
                matchId: matchIdRef.current,
                isMicLive: true,
                isMicMuted: false,
                isSpeaking: speakingNow,
                teamOnly: teamOnlyRef.current,
              });
            }
          }
        }, 160);
      }

      rivoSocket.send({
        type: 'game_voice:state',
        matchId,
        isMicLive: true,
        isMicMuted: false,
        isSpeaking: false,
        teamOnly: teamOnlyRef.current,
      });
    } catch (err: any) {
      if (activeModeRef.current === 'agora' && agoraClientRef.current) {
        try {
          await agoraClientRef.current.setClientRole('audience');
        } catch {
          // ignore
        }
      }
      const msg =
        err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError'
          ? 'Microphone permission denied'
          : err?.name === 'NotFoundError'
            ? 'No microphone detected'
            : err?.message || 'Unable to enable microphone';
      setStatusMessage(msg);
      setMicOn(false);
    }
  }, [matchId, myUid, isConfigured, getOrCreatePeer]);

  const toggleSpeaker = useCallback(() => {
    setSpeakerMuted((prev) => {
      const next = !prev;
      if (!next) {
        for (const remoteUser of agoraRemoteUsersRef.current.values()) {
          try {
            remoteUser.audioTrack?.play();
          } catch {
            // ignore
          }
        }
        for (const audioEl of remoteAudioRefs.current.values()) {
          void audioEl.play().catch(() => {});
        }
      }
      return next;
    });
  }, []);

  const toggleTeamOnly = useCallback(() => {
    if (!canUseTeamOnly) return;
    setTeamOnly((prev) => {
      const next = !prev;
      if (matchIdRef.current) {
        rivoSocket.send({
          type: 'game_voice:state',
          matchId: matchIdRef.current,
          isMicLive: micOnRef.current,
          isMicMuted: !micOnRef.current,
          isSpeaking: false,
          teamOnly: next,
        });
      }
      return next;
    });
  }, [canUseTeamOnly]);

  const toggleMutePeer = useCallback((peerUid: string) => {
    setMutedPeerUids((prev) =>
      prev.includes(peerUid) ? prev.filter((id) => id !== peerUid) : [...prev, peerUid]
    );
  }, []);

  const blockPlayer = useCallback(
    async (targetUid: string) => {
      await apiRequest(`/api/users/${encodeURIComponent(targetUid)}/block`, {
        method: 'POST',
      });
      setMutedPeerUids((prev) => (prev.includes(targetUid) ? prev : [...prev, targetUid]));
    },
    []
  );

  const reportPlayer = useCallback(
    async (targetUid: string, targetUsername: string, reason: string) => {
      await apiRequest('/api/reports', {
        method: 'POST',
        body: {
          targetType: 'USER',
          targetId: targetUid,
          reason,
          details: `Reported player ${targetUsername} during game match ${matchId || 'unknown'}`,
        },
      });
    },
    [matchId]
  );

  const speakingUids = useMemo(() => {
    const out: string[] = [];
    if (localSpeaking && micOn && myUid) {
      out.push(myUid);
    }
    for (const [uid, active] of Object.entries(remoteSpeakingMap)) {
      if (active && uid !== myUid && shouldHearPeer(uid)) {
        out.push(uid);
      }
    }
    return out;
  }, [localSpeaking, micOn, myUid, remoteSpeakingMap, shouldHearPeer]);

  return {
    isConfigured,
    statusMessage,
    voiceDisabledReason,
    micOn,
    micPermissionGranted,
    speakerMuted,
    canUseTeamOnly,
    teamOnly,
    speakingUids,
    mutedPeerUids,
    toggleMic,
    toggleSpeaker,
    toggleTeamOnly,
    toggleMutePeer,
    reportPlayer,
    blockPlayer,
  };
}
