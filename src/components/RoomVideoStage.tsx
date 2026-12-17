import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Link2,
  Loader2,
  Plus,
  Search,
  Trash2,
  Users,
  Volume2,
  X,
  Youtube,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useToast } from './ToastAndErrorBoundary';
import type { RoomYouTubeQueueItem, VoiceRoom } from '../types/rivo';

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
    __rivoYtReadyCallbacks?: Array<() => void>;
  }
}

const UNMUTE_STORAGE_KEY = 'rivo_video_unmuted';

interface YouTubeSearchResult {
  videoId: string;
  title: string;
  channelName?: string;
  thumbnailUrl: string;
  durationSec?: number;
  durationLabel?: string;
}

function loadYouTubeIframeApi(): Promise<void> {
  return new Promise((resolve) => {
    if (window.YT && window.YT.Player) {
      resolve();
      return;
    }
    window.__rivoYtReadyCallbacks = window.__rivoYtReadyCallbacks || [];
    window.__rivoYtReadyCallbacks.push(resolve);

    if (!document.getElementById('rivo-youtube-iframe-api')) {
      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prevReady?.();
        const cbs = window.__rivoYtReadyCallbacks || [];
        window.__rivoYtReadyCallbacks = [];
        cbs.forEach((cb) => cb());
      };
      const tag = document.createElement('script');
      tag.id = 'rivo-youtube-iframe-api';
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      document.head.appendChild(tag);
    }
  });
}

function extractClientYouTubeVideoId(raw: string): string | null {
  const input = raw.trim();
  if (!input) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(input)) return input;
  try {
    const withProto = /^https?:\/\//i.test(input) ? input : `https://${input}`;
    const u = new URL(withProto);
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    if (host === 'youtu.be') {
      const seg = u.pathname.split('/').filter(Boolean)[0];
      return seg && /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const segs = u.pathname.split('/').filter(Boolean);
      if (segs.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(segs[0])) {
        return /^[a-zA-Z0-9_-]{11}$/.test(segs[1]) ? segs[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function looksLikeUrl(raw: string): boolean {
  const trimmed = raw.trim();
  return (
    /^https?:\/\//i.test(trimmed) ||
    /^www\./i.test(trimmed) ||
    /\.(com|be|net|org|io|tv|co|me)(\/|$|\?)/i.test(trimmed)
  );
}

function formatDuration(sec?: number | null, label?: string | null): string {
  if (label && label.trim()) return label;
  if (!sec || sec <= 0) return '';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * VIDEO ROOM STAGE — Synchronized YouTube Watch Together Screen.
 * - Full width, 16:9, 12px rounded corners, room background visible around it.
 * - All native YouTube controls hidden + transparent overlay blocks all taps/pauses/seeks.
 * - ONLY ONE control inside the video screen: "+ Add video" (top-right when playing, centered when empty).
 * - Server-authoritative playback position (drift > 2s silently corrected every 10s).
 * - Handles invalid links, unembeddable/age-restricted skips, autoplay muted chip, reconnect sync, empty queue.
 */
export function RoomVideoStage({
  room,
  canAddVideo,
  canManageQueue,
  speakerMuted,
  speakerVolume,
  serverClockOffsetMs,
  onRoomUpdated,
}: {
  room: VoiceRoom;
  canAddVideo: boolean;
  canManageQueue: boolean;
  speakerMuted: boolean;
  speakerVolume: number;
  serverClockOffsetMs: number;
  onRoomUpdated: (room: VoiceRoom) => void;
}) {
  const toast = useToast();
  const ytState = room.youtubeState;
  const activeVideoId = ytState?.videoId || null;
  const startedAtServerTime = ytState?.startedAtServerTime ?? null;
  const queue: RoomYouTubeQueueItem[] = ytState?.queue || [];

  const [playerReady, setPlayerReady] = useState(false);
  const [unmuteUnlocked, setUnmuteUnlocked] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(UNMUTE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [isAutoplayMuted, setIsAutoplayMuted] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(UNMUTE_STORAGE_KEY) !== '1';
    } catch {
      return true;
    }
  });

  // "+ Add video" Bottom Sheet state
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [queryInput, setQueryInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchAvailable, setSearchAvailable] = useState<boolean>(false);
  const [searchChecked, setSearchChecked] = useState<boolean>(false);
  const [searchResults, setSearchResults] = useState<YouTubeSearchResult[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [removingItemId, setRemovingItemId] = useState<string | null>(null);
  const [togglingEveryone, setTogglingEveryone] = useState(false);

  // Check once on sheet open whether server-side YouTube Data API v3 search is configured
  useEffect(() => {
    if (!showAddSheet || searchChecked) return;
    let active = true;
    apiRequest<{ searchAvailable?: boolean; reason?: string }>('/api/youtube/search?statusOnly=1')
      .then((res) => {
        if (!active) return;
        setSearchAvailable(Boolean(res?.searchAvailable));
        setSearchChecked(true);
      })
      .catch(() => {
        if (!active) return;
        setSearchAvailable(false);
        setSearchChecked(true);
      });
    return () => {
      active = false;
    };
  }, [showAddSheet, searchChecked]);

  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<any>(null);
  const loadedKeyRef = useRef<string | null>(null);
  const reportedEndKeyRef = useRef<string | null>(null);

  const latestRef = useRef({
    roomId: room.id,
    videoId: activeVideoId,
    startedAtServerTime,
    serverClockOffsetMs,
    speakerMuted,
    speakerVolume,
    unmuteUnlocked,
  });
  latestRef.current = {
    roomId: room.id,
    videoId: activeVideoId,
    startedAtServerTime,
    serverClockOffsetMs,
    speakerMuted,
    speakerVolume,
    unmuteUnlocked,
  };

  const computeTargetSeconds = useCallback(() => {
    const { startedAtServerTime: startedAt, serverClockOffsetMs: offset } = latestRef.current;
    if (!startedAt) return 0;
    const serverNow = Date.now() + offset;
    return Math.max(0, (serverNow - startedAt) / 1000);
  }, []);

  const reportVideoEnded = useCallback(
    async (reason: 'ENDED' | 'UNPLAYABLE') => {
      const { roomId, videoId, startedAtServerTime: startedAt } = latestRef.current;
      if (!videoId) return;
      const dedupKey = `${videoId}:${startedAt ?? 0}:${reason}`;
      if (reportedEndKeyRef.current === dedupKey) return;
      reportedEndKeyRef.current = dedupKey;

      if (reason === 'UNPLAYABLE') {
        toast.error(
          'Video Skipped',
          'This video cannot be embedded or is age-restricted. Skipping to next.'
        );
      }
      try {
        const res = await apiRequest<{ room: VoiceRoom }>(
          `/api/rooms/${encodeURIComponent(roomId)}/youtube/report-end`,
          {
            method: 'POST',
            body: { videoId, reason },
          }
        );
        if (res.room) {
          onRoomUpdated(res.room);
        }
      } catch {
        // Ignore transient network errors; server interval & reconnect sync will recover
      }
    },
    [onRoomUpdated, toast]
  );

  // Initialize official YouTube IFrame Player when a video is active
  useEffect(() => {
    if (!activeVideoId) {
      loadedKeyRef.current = null;
      setPlayerReady(false);
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
      return;
    }

    let cancelled = false;

    const mountPlayer = async () => {
      await loadYouTubeIframeApi();
      if (cancelled || !playerHostRef.current || !window.YT?.Player) return;

      // If player already mounted, load new video directly in next effect
      if (playerRef.current) return;

      const startSec = Math.floor(computeTargetSeconds());
      const startMuted = !latestRef.current.unmuteUnlocked || latestRef.current.speakerMuted;

      playerRef.current = new window.YT.Player(playerHostRef.current, {
        width: '100%',
        height: '100%',
        videoId: activeVideoId,
        playerVars: {
          autoplay: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          modestbranding: 1,
          rel: 0,
          iv_load_policy: 3,
          playsinline: 1,
          mute: startMuted ? 1 : 0,
          start: startSec,
          origin: window.location.origin,
        },
        events: {
          onReady: (e: any) => {
            if (cancelled) return;
            setPlayerReady(true);
            loadedKeyRef.current = `${activeVideoId}:${latestRef.current.startedAtServerTime ?? 0}`;
            try {
              const target = computeTargetSeconds();
              if (target > 1) {
                e.target.seekTo(target, true);
              }
              if (latestRef.current.speakerMuted || !latestRef.current.unmuteUnlocked) {
                e.target.mute();
                if (!latestRef.current.unmuteUnlocked) {
                  setIsAutoplayMuted(true);
                }
              } else {
                e.target.unMute();
                e.target.setVolume(Math.max(0, Math.min(100, latestRef.current.speakerVolume)));
                setIsAutoplayMuted(false);
              }
              e.target.playVideo();
            } catch {
              // ignore autoplay restriction error; fallback to muted play
              try {
                e.target.mute();
                setIsAutoplayMuted(true);
                e.target.playVideo();
              } catch {
                // ignore
              }
            }
          },
          onStateChange: (e: any) => {
            if (cancelled || !window.YT?.PlayerState) return;
            const state = e.data;
            if (state === window.YT.PlayerState.ENDED) {
              void reportVideoEnded('ENDED');
            } else if (state === window.YT.PlayerState.PAUSED && latestRef.current.videoId) {
              // Users cannot pause: resume immediately
              try {
                e.target.playVideo();
              } catch {
                // ignore
              }
            } else if (state === window.YT.PlayerState.PLAYING) {
              try {
                if (e.target.isMuted?.() && !latestRef.current.speakerMuted) {
                  setIsAutoplayMuted(true);
                }
              } catch {
                // ignore
              }
            }
          },
          onError: (e: any) => {
            if (cancelled) return;
            const code = Number(e?.data);
            // 2: invalid param, 5: HTML5 error, 100: not found/private, 101/150: not embeddable / age-restricted
            if ([2, 5, 100, 101, 150].includes(code)) {
              void reportVideoEnded('UNPLAYABLE');
            }
          },
        },
      });
    };

    void mountPlayer();

    return () => {
      cancelled = true;
    };
  }, [Boolean(activeVideoId), computeTargetSeconds, reportVideoEnded]);

  // Clean up player on component unmount
  useEffect(() => {
    return () => {
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
    };
  }, []);

  // Switch video whenever server advances to a new videoId or startedAtServerTime
  useEffect(() => {
    if (!playerReady || !playerRef.current || !activeVideoId) return;
    const nextKey = `${activeVideoId}:${startedAtServerTime ?? 0}`;
    if (loadedKeyRef.current === nextKey) return;
    loadedKeyRef.current = nextKey;

    try {
      const target = computeTargetSeconds();
      playerRef.current.loadVideoById({
        videoId: activeVideoId,
        startSeconds: Math.floor(target),
      });
      if (speakerMuted || !unmuteUnlocked) {
        playerRef.current.mute();
      } else {
        playerRef.current.unMute();
        playerRef.current.setVolume(Math.max(0, Math.min(100, speakerVolume)));
      }
      playerRef.current.playVideo();
    } catch {
      // ignore
    }
  }, [activeVideoId, startedAtServerTime, playerReady, computeTargetSeconds, speakerMuted, speakerVolume, unmuteUnlocked]);

  // Apply local speaker mute & volume changes ONLY to this user's player
  useEffect(() => {
    if (!playerReady || !playerRef.current) return;
    try {
      if (speakerMuted || speakerVolume <= 0) {
        playerRef.current.mute();
      } else if (unmuteUnlocked && !isAutoplayMuted) {
        playerRef.current.unMute();
        playerRef.current.setVolume(Math.max(0, Math.min(100, speakerVolume)));
      }
    } catch {
      // ignore
    }
  }, [playerReady, speakerMuted, speakerVolume, unmuteUnlocked, isAutoplayMuted]);

  // Silent drift check every 10 seconds: seek ONLY when drift > 2 seconds
  useEffect(() => {
    if (!playerReady || !activeVideoId || !startedAtServerTime) return;
    const interval = window.setInterval(() => {
      const player = playerRef.current;
      if (!player || typeof player.getCurrentTime !== 'function') return;
      try {
        const currentSec = Number(player.getCurrentTime() || 0);
        const targetSec = computeTargetSeconds();
        if (Math.abs(currentSec - targetSec) > 2) {
          player.seekTo(targetSec, true);
        }
        const playerState = player.getPlayerState?.();
        if (
          window.YT?.PlayerState &&
          playerState === window.YT.PlayerState.PAUSED &&
          latestRef.current.videoId
        ) {
          player.playVideo();
        }
      } catch {
        // ignore
      }
    }, 10_000);
    return () => window.clearInterval(interval);
  }, [playerReady, activeVideoId, startedAtServerTime, computeTargetSeconds]);

  const handleTapUnmute = () => {
    setUnmuteUnlocked(true);
    setIsAutoplayMuted(false);
    try {
      window.localStorage.setItem(UNMUTE_STORAGE_KEY, '1');
    } catch {
      // ignore
    }
    if (playerRef.current) {
      try {
        if (!speakerMuted && speakerVolume > 0) {
          playerRef.current.unMute();
          playerRef.current.setVolume(Math.max(0, Math.min(100, speakerVolume)));
        }
        playerRef.current.playVideo();
      } catch {
        // ignore
      }
    }
  };

  const handleAddVideoByIdOrUrl = async (
    urlOrId: string,
    meta?: { title?: string; channelName?: string; durationSec?: number; durationLabel?: string }
  ) => {
    if (addingId) return;
    setAddingId(urlOrId);
    try {
      const res = await apiRequest<{ room: VoiceRoom; startedImmediately?: boolean }>(
        `/api/rooms/${encodeURIComponent(room.id)}/youtube/add`,
        {
          method: 'POST',
          body: {
            url: urlOrId,
            urlOrId,
            title: meta?.title,
            channelName: meta?.channelName,
            durationSec: meta?.durationSec,
            durationLabel: meta?.durationLabel,
          },
        }
      );
      if (res.room) {
        onRoomUpdated(res.room);
      }
      toast.success(
        res.startedImmediately ? 'Now Playing' : 'Added to Queue',
        meta?.title || 'Video added to Watch Together'
      );
      setQueryInput('');
    } catch (err: any) {
      toast.error('Could not add the video', err?.message || 'Unable to add this YouTube video.');
    } finally {
      setAddingId(null);
    }
  };

  const handleSearchOrPasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = queryInput.trim();
    if (!trimmed) return;

    const extractedId = extractClientYouTubeVideoId(trimmed);
    if (extractedId) {
      await handleAddVideoByIdOrUrl(trimmed);
      return;
    }

    if (!searchAvailable) {
      toast.error(
        'Paste a YouTube link',
        'Paste a valid youtube.com, youtu.be, or youtube.com/shorts link to add a video.'
      );
      return;
    }

    if (looksLikeUrl(trimmed)) {
      toast.error(
        'Invalid YouTube Link',
        'Please paste a valid youtube.com or youtu.be video link.'
      );
      return;
    }

    setSearching(true);
    setHasSearched(true);
    try {
      const res = await apiRequest<{
        searchAvailable?: boolean;
        reason?: string;
        results: YouTubeSearchResult[];
      }>(`/api/youtube/search?q=${encodeURIComponent(trimmed)}`);
      if (res.searchAvailable === false) {
        setSearchAvailable(false);
        setHasSearched(false);
        setSearchResults([]);
        toast.info(
          'Paste a YouTube link',
          res.reason || 'YouTube search is not configured. Paste a YouTube link to add a video.'
        );
        return;
      }
      setSearchResults(res.results || []);
    } catch (err: any) {
      toast.error('Could not search YouTube', err?.message || 'Paste a YouTube link to add a video.');
    } finally {
      setSearching(false);
    }
  };

  const handleRemoveQueueItem = async (itemId: string) => {
    if (removingItemId) return;
    setRemovingItemId(itemId);
    try {
      const res = await apiRequest<{ room: VoiceRoom }>(
        `/api/rooms/${encodeURIComponent(room.id)}/youtube/queue/${encodeURIComponent(itemId)}`,
        { method: 'DELETE' }
      );
      if (res.room) {
        onRoomUpdated(res.room);
      }
      toast.info('Removed', 'Video removed from queue.');
    } catch (err: any) {
      toast.error('Remove Failed', err.message || 'Could not remove queued video.');
    } finally {
      setRemovingItemId(null);
    }
  };

  const handleToggleAllowEveryone = async () => {
    if (!canManageQueue || togglingEveryone) return;
    setTogglingEveryone(true);
    try {
      const next = !room.allowEveryoneAddVideo;
      const res = await apiRequest<{ room: VoiceRoom }>(
        `/api/rooms/${encodeURIComponent(room.id)}/settings`,
        {
          method: 'PATCH',
          body: { allowEveryoneAddVideo: next },
        }
      );
      if (res.room) {
        onRoomUpdated(res.room);
      }
      toast.info(
        'Video Queue Permission',
        next ? 'Everyone in the room can now add videos.' : 'Only host & admins can add videos.'
      );
    } catch (err: any) {
      toast.error('Settings Error', err.message || 'Could not update setting.');
    } finally {
      setTogglingEveryone(false);
    }
  };

  return (
    <>
      {/* FULL-WIDTH 16:9 VIDEO SCREEN WITH 12px ROUNDED CORNERS (Room Background Visible Around It) */}
      <div className="w-full max-w-[460px] mx-auto">
        <div className="relative w-full aspect-video max-h-[30vh] rounded-[12px] overflow-hidden bg-[#0A0512]/90 border border-[#D4A143]/35 shadow-[0_10px_32px_rgba(0,0,0,0.65)]">
          {activeVideoId ? (
            <>
              {/* Official YouTube IFrame Embed */}
              <div
                ref={playerHostRef}
                className="w-full h-full pointer-events-none select-none"
              />

              {/* Transparent Interaction Shield — blocks ALL taps/pauses/seeks on the YouTube player */}
              <div
                aria-hidden="true"
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                className="absolute inset-0 z-10 bg-transparent pointer-events-auto select-none"
              />

              {/* ONLY ONE CONTROL inside the video screen: "+ Add video" in top-right */}
              {canAddVideo && (
                <button
                  type="button"
                  onClick={() => setShowAddSheet(true)}
                  className="absolute top-2 right-2 z-20 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0E0718]/80 hover:bg-[#190C2B]/90 backdrop-blur-md border border-[#F5C451]/45 text-[11px] font-bold text-[#FFF7E8] shadow-lg active:scale-95 transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#F5C451]" />
                  <span>Add video</span>
                </button>
              )}

              {/* Required YouTube Attribution (bottom-left, non-interactive) */}
              <div className="pointer-events-none absolute bottom-2 left-2 z-20 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-black/65 backdrop-blur-sm border border-white/10 max-w-[62%]">
                <Youtube className="w-3.5 h-3.5 text-red-500 shrink-0" />
                <span className="text-[10px] font-semibold text-white/90 truncate">
                  YouTube{ytState?.title ? ` · ${ytState.title}` : ''}
                </span>
              </div>

              {/* Browser Autoplay Policy Chip (remembered after first tap) */}
              {isAutoplayMuted && !speakerMuted && (
                <button
                  type="button"
                  onClick={handleTapUnmute}
                  className="absolute bottom-2 right-2 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0E0718]/88 hover:bg-[#1B0D2E] backdrop-blur-md border border-[#38B6FF]/60 text-[11px] font-bold text-white shadow-lg animate-pulse cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5 text-[#38B6FF]" />
                  <span>Tap to unmute</span>
                </button>
              )}
            </>
          ) : (
            /* EMPTY VIDEO STATE */
            <div className="w-full h-full flex flex-col items-center justify-center px-4 text-center bg-gradient-to-br from-[#170924]/92 via-[#0F081D]/92 to-[#090C19]/92">
              <div className="w-10 h-10 rounded-xl bg-red-600/15 border border-red-500/35 flex items-center justify-center mb-2">
                <Youtube className="w-5 h-5 text-red-400" />
              </div>
              <p className="text-xs sm:text-sm font-semibold text-[#FFF7EB]">
                No video yet. Add one to start
              </p>
              {canAddVideo ? (
                <button
                  type="button"
                  onClick={() => setShowAddSheet(true)}
                  className="mt-2.5 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#FCE3A1] to-[#D9A441] text-[#1A0620] text-xs font-extrabold shadow-lg active:scale-95 transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Add video</span>
                </button>
              ) : (
                <p className="mt-1 text-[11px] text-[#C8B297]">
                  Waiting for host or admin to add a video
                </p>
              )}
              <div className="pointer-events-none absolute bottom-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/55 border border-white/10">
                <Youtube className="w-3 h-3 text-red-500" />
                <span className="text-[10px] font-semibold text-white/80">YouTube</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* "+ ADD VIDEO" BOTTOM SHEET: Paste Link / Search / Queue / Allow Everyone Toggle */}
      {showAddSheet && (
        <div
          className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowAddSheet(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-[24px] sm:rounded-2xl bg-gradient-to-b from-[#170A26] via-[#11081E] to-[#0A0816] border-t sm:border border-[#D4A143]/40 shadow-2xl flex flex-col max-h-[82dvh] overflow-hidden"
          >
            {/* Sheet Handle & Header */}
            <div className="px-4 pt-2.5 pb-3 border-b border-white/10 shrink-0">
              <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-2.5 sm:hidden" />
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-red-600/20 border border-red-500/40 flex items-center justify-center shrink-0">
                    <Youtube className="w-4 h-4 text-red-400" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-display text-sm font-bold text-white truncate">
                      Add YouTube Video
                    </h3>
                    <p className="text-[11px] text-[#B8A5C8] truncate">
                      {searchAvailable
                        ? 'Paste a YouTube link or search by name'
                        : 'Paste a YouTube link to add a video'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddSheet(false)}
                  aria-label="Close add video sheet"
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/15 text-[#E8EEF5] flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Paste Link (always works without API key) / Optional Search Form */}
              <form onSubmit={handleSearchOrPasteSubmit} className="mt-3 flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  {!searchAvailable || looksLikeUrl(queryInput) ? (
                    <Link2 className="w-4 h-4 text-[#38B6FF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  ) : (
                    <Search className="w-4 h-4 text-[#9FB0C7] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  )}
                  <input
                    type="text"
                    value={queryInput}
                    onChange={(e) => setQueryInput(e.target.value)}
                    placeholder={
                      searchAvailable
                        ? 'Paste YouTube link or search...'
                        : 'Paste a YouTube link to add a video...'
                    }
                    className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#0A0F1D] border border-[#2A3B54] focus:border-[#F5C451] focus:outline-none text-xs text-white placeholder:text-[#7E90A8]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!queryInput.trim() || searching || Boolean(addingId)}
                  className="h-10 px-4 rounded-xl bg-gradient-to-r from-[#FCE3A1] to-[#D9A441] text-[#1A0620] text-xs font-extrabold disabled:opacity-45 cursor-pointer shrink-0 inline-flex items-center gap-1.5"
                >
                  {searching || Boolean(addingId) ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : !searchAvailable || extractClientYouTubeVideoId(queryInput) ? (
                    <span>Add</span>
                  ) : (
                    <span>Search</span>
                  )}
                </button>
              </form>

              {/* Host / Admin Setting: Allow everyone to add */}
              {canManageQueue && (
                <div className="mt-2.5 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#1E0F30]/80 border border-[#D4A143]/25">
                  <div className="flex items-center gap-2 min-w-0">
                    <Users className="w-3.5 h-3.5 text-[#F5C451] shrink-0" />
                    <span className="text-xs font-semibold text-[#FFF4E2] truncate">
                      Allow everyone to add
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(room.allowEveryoneAddVideo)}
                    disabled={togglingEveryone}
                    onClick={() => void handleToggleAllowEveryone()}
                    className={`relative w-10 h-5 rounded-full transition-colors cursor-pointer shrink-0 ${
                      room.allowEveryoneAddVideo ? 'bg-[#087FFF]' : 'bg-white/20'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                        room.allowEveryoneAddVideo ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              )}
            </div>

            {/* Scrollable Body: Search Results + Up Next Queue */}
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
              {/* Search Results */}
              {hasSearched && (
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#C8B297]">
                    Search Results
                  </p>
                  {searching ? (
                    <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#9FB0C7]">
                      <Loader2 className="w-4 h-4 animate-spin text-[#F5C451]" />
                      <span>Searching YouTube...</span>
                    </div>
                  ) : searchResults.length === 0 ? (
                    <p className="text-xs text-[#9FB0C7] py-4 text-center rounded-xl bg-white/5 border border-white/10">
                      No results found. Try another keyword or paste a YouTube link directly.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {searchResults.map((item) => {
                        const dur = formatDuration(item.durationSec, item.durationLabel);
                        const isAddingThis = addingId === item.videoId;
                        return (
                          <div
                            key={item.videoId}
                            className="flex items-center gap-2.5 p-2 rounded-xl bg-[#150B24] border border-white/10"
                          >
                            <div className="relative w-20 aspect-video rounded-lg overflow-hidden bg-black shrink-0">
                              <img
                                src={item.thumbnailUrl}
                                alt={item.title}
                                className="w-full h-full object-cover"
                              />
                              {dur && (
                                <span className="absolute bottom-0.5 right-0.5 px-1 py-[1px] rounded bg-black/80 text-[9px] font-mono-num font-bold text-white">
                                  {dur}
                                </span>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-white line-clamp-2 leading-snug">
                                {item.title}
                              </p>
                              {item.channelName && (
                                <p className="text-[10px] text-[#9FB0C7] truncate mt-0.5">
                                  {item.channelName}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              disabled={Boolean(addingId)}
                              onClick={() =>
                                void handleAddVideoByIdOrUrl(item.videoId, {
                                  title: item.title,
                                  channelName: item.channelName,
                                  durationSec: item.durationSec,
                                  durationLabel: dur || undefined,
                                })
                              }
                              className="h-8 px-3 rounded-lg bg-[#087FFF] hover:bg-[#1E8FFF] text-white text-xs font-bold shrink-0 cursor-pointer disabled:opacity-50 inline-flex items-center gap-1"
                            >
                              {isAddingThis ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <>
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>Add</span>
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Queue List Below */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#C8B297]">
                    Up Next Queue ({queue.length})
                  </p>
                  {activeVideoId && ytState?.title && (
                    <span className="text-[10px] text-emerald-300 font-semibold truncate max-w-[58%]">
                      Playing: {ytState.title}
                    </span>
                  )}
                </div>

                {queue.length === 0 ? (
                  <p className="text-xs text-[#9FB0C7] py-4 text-center rounded-xl bg-white/5 border border-white/10">
                    Queue is empty. Add videos above to play them automatically in order.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {queue.map((item, idx) => {
                      const dur = formatDuration(item.durationSec, item.durationLabel);
                      return (
                        <div
                          key={item.id}
                          className="flex items-center gap-2.5 p-2 rounded-xl bg-[#120A20] border border-[#D4A143]/20"
                        >
                          <span className="text-[11px] font-mono-num font-bold text-[#FCE3A1] w-4 text-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="relative w-16 aspect-video rounded-md overflow-hidden bg-black shrink-0">
                            <img
                              src={item.thumbnailUrl || undefined}
                              alt={item.title}
                              className="w-full h-full object-cover"
                            />
                            {dur && (
                              <span className="absolute bottom-0.5 right-0.5 px-1 py-[0.5px] rounded bg-black/80 text-[8px] font-mono-num font-bold text-white">
                                {dur}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-white truncate">
                              {item.title}
                            </p>
                            <p className="text-[10px] text-[#B8A5C8] truncate">
                              Added by {item.addedByName}
                            </p>
                          </div>
                          {canManageQueue && (
                            <button
                              type="button"
                              disabled={removingItemId === item.id}
                              onClick={() => void handleRemoveQueueItem(item.id)}
                              aria-label={`Remove ${item.title} from queue`}
                              className="w-8 h-8 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-400/35 text-red-300 flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-45"
                            >
                              {removingItemId === item.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* YouTube Attribution Note */}
              <div className="flex items-center justify-center gap-1.5 pt-1 text-[10px] text-[#8E9EB6]">
                <Youtube className="w-3.5 h-3.5 text-red-500" />
                <span>Powered by official YouTube Player · Streamed directly from YouTube</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
