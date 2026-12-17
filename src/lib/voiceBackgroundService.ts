/**
 * Background Voice Keep-Alive Service
 * - Media Session API metadata & transport handlers while in a voice room
 * - Screen Wake Lock while seated on a voice seat (re-acquired on visibilitychange)
 * - Capacitor Android VoiceForegroundService bridge (safe no-op on web)
 */

interface VoiceForegroundPlugin {
  start?: (opts: { roomId: string; roomTitle: string; muted: boolean }) => Promise<void>;
  update?: (opts: { roomId: string; roomTitle: string; muted: boolean }) => Promise<void>;
  stop?: () => Promise<void>;
  addListener?: (
    eventName: string,
    cb: (payload?: { action?: string }) => void
  ) => Promise<{ remove: () => void }> | { remove: () => void };
}

function getCapacitorVoicePlugin(): VoiceForegroundPlugin | null {
  try {
    const cap = (window as unknown as { Capacitor?: { Plugins?: Record<string, unknown> } })
      ?.Capacitor;
    const plugin = cap?.Plugins?.VoiceForegroundService as VoiceForegroundPlugin | undefined;
    return plugin || null;
  } catch {
    return null;
  }
}

class VoiceBackgroundService {
  private wakeLockSentinel: { release: () => Promise<void>; released?: boolean } | null = null;
  private wantWakeLock = false;
  private visibilityListenerAttached = false;
  private currentRoomId: string | null = null;
  private currentRoomTitle = '';
  private currentMuted = true;
  private onToggleMuteCb: (() => void) | null = null;
  private onLeaveCb: (() => void) | null = null;
  private nativeListenerHandle: { remove: () => void } | null = null;

  private handleVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'visible' && this.wantWakeLock) {
      void this.acquireWakeLock();
    }
  };

  private ensureVisibilityListener() {
    if (this.visibilityListenerAttached || typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityListenerAttached = true;
  }

  private async acquireWakeLock() {
    if (typeof navigator === 'undefined') return;
    const wl = (navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<any> } })
      .wakeLock;
    if (!wl || typeof wl.request !== 'function') return;
    if (this.wakeLockSentinel && !this.wakeLockSentinel.released) return;
    try {
      this.wakeLockSentinel = await wl.request('screen');
    } catch {
      // Ignore browser policy / low-battery wake lock rejections
    }
  }

  private async releaseWakeLock() {
    const sentinel = this.wakeLockSentinel;
    this.wakeLockSentinel = null;
    if (sentinel) {
      try {
        await sentinel.release();
      } catch {
        // ignore
      }
    }
  }

  public setSeatedWakeLock(seated: boolean) {
    this.wantWakeLock = seated;
    this.ensureVisibilityListener();
    if (seated) {
      void this.acquireWakeLock();
    } else {
      void this.releaseWakeLock();
    }
  }

  public syncRoomSession(params: {
    roomId: string;
    roomTitle: string;
    coverImage?: string | null;
    muted: boolean;
    onToggleMute: () => void;
    onLeave: () => void;
  }) {
    const isNewRoom = this.currentRoomId !== params.roomId;
    this.currentRoomId = params.roomId;
    this.currentRoomTitle = params.roomTitle;
    this.currentMuted = params.muted;
    this.onToggleMuteCb = params.onToggleMute;
    this.onLeaveCb = params.onLeave;

    // 1. Media Session API (locks-screen / notification center controls on mobile web & PWA)
    try {
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator && navigator.mediaSession) {
        const ms = navigator.mediaSession;
        if (typeof MediaMetadata !== 'undefined') {
          ms.metadata = new MediaMetadata({
            title: params.roomTitle || 'RIVO Voice Room',
            artist: params.muted ? 'In voice room · Muted' : 'In voice room · Mic Live',
            album: 'RIVO',
            artwork: params.coverImage
              ? [
                  { src: params.coverImage, sizes: '256x256', type: 'image/jpeg' },
                  { src: params.coverImage, sizes: '512x512', type: 'image/jpeg' },
                ]
              : [],
          });
        }
        ms.playbackState = 'playing';
        ms.setActionHandler('pause', () => {
          this.onToggleMuteCb?.();
        });
        ms.setActionHandler('play', () => {
          this.onToggleMuteCb?.();
        });
        ms.setActionHandler('stop', () => {
          this.onLeaveCb?.();
        });
      }
    } catch {
      // ignore unsupported mediaSession actions
    }

    // 2. Capacitor Android Foreground Service Plugin (if bundled in native shell)
    const plugin = getCapacitorVoicePlugin();
    if (plugin) {
      try {
        if (isNewRoom) {
          void plugin.start?.({
            roomId: params.roomId,
            roomTitle: params.roomTitle,
            muted: params.muted,
          });
          if (!this.nativeListenerHandle && plugin.addListener) {
            Promise.resolve(
              plugin.addListener('voiceAction', (payload) => {
                if (payload?.action === 'mute') this.onToggleMuteCb?.();
                if (payload?.action === 'leave') this.onLeaveCb?.();
              })
            )
              .then((h) => {
                this.nativeListenerHandle = h;
              })
              .catch(() => {});
          }
        } else {
          void plugin.update?.({
            roomId: params.roomId,
            roomTitle: params.roomTitle,
            muted: params.muted,
          });
        }
      } catch {
        // ignore native plugin errors
      }
    }
  }

  public stopRoomSession() {
    this.currentRoomId = null;
    this.currentRoomTitle = '';
    this.onToggleMuteCb = null;
    this.onLeaveCb = null;
    this.setSeatedWakeLock(false);

    try {
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator && navigator.mediaSession) {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = 'none';
        navigator.mediaSession.setActionHandler('pause', null);
        navigator.mediaSession.setActionHandler('play', null);
        navigator.mediaSession.setActionHandler('stop', null);
      }
    } catch {
      // ignore
    }

    const plugin = getCapacitorVoicePlugin();
    if (plugin) {
      try {
        void plugin.stop?.();
        this.nativeListenerHandle?.remove();
        this.nativeListenerHandle = null;
      } catch {
        // ignore
      }
    }
  }
}

export const voiceBackgroundService = new VoiceBackgroundService();
