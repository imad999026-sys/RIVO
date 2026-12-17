import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, Share, WifiOff, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-2 rounded-xl rivo-electric-gradient text-white font-semibold shadow-sm hover:brightness-110 active:scale-95 transition cursor-pointer ${
          compact ? 'min-h-[36px] px-3 text-xs' : 'min-h-[42px] px-4 text-sm w-full'
        }`}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>Install RIVO App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-2 rounded-xl bg-[#111A28] border border-[#24364A] hover:border-[#38B6FF]/50 text-[#C7D0DA] hover:text-white font-semibold transition cursor-pointer ${
            compact ? 'min-h-[36px] px-3 text-xs' : 'min-h-[42px] px-4 text-sm w-full'
          }`}
        >
          <Share className="w-4 h-4 text-[#38B6FF] shrink-0" />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl bg-[#0F1726] border border-[#24364A] p-5 shadow-2xl space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-white">Install RIVO on iPhone / iPad</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-8 h-8 rounded-lg bg-[#162336] text-[#91A1B5] hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-xs text-[#C7D0DA] space-y-2 list-decimal pl-4 leading-relaxed">
                <li>
                  Tap the <strong className="text-white">Share</strong> button in your Safari toolbar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong className="text-white">Add</strong> to launch RIVO full-screen like a native app.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[42px] rounded-xl rivo-electric-gradient text-white text-sm font-semibold cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineIndicator({ onRetry }: { onRetry?: () => void }) {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="alert"
      className="fixed top-3 inset-x-4 sm:left-auto sm:right-4 sm:max-w-md z-[85] flex items-center justify-between gap-3 rounded-2xl bg-[#1A1308]/95 border border-amber-500/60 px-4 py-2.5 text-xs text-amber-100 shadow-2xl backdrop-blur-xl"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
        <span className="truncate font-medium">
          You are offline. Reconnect to send gifts, chat, or join voice rooms.
        </span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-amber-200 font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3 h-3" />
          <span>Retry</span>
        </button>
      )}
    </div>
  );
}

export function SWUpdatePrompt() {
  const [applyUpdate, setApplyUpdate] = useState<(() => Promise<void>) | null>(() => {
    if (typeof window !== 'undefined' && typeof (window as any).__rivoSwApplyUpdate === 'function') {
      return (window as any).__rivoSwApplyUpdate as () => Promise<void>;
    }
    return null;
  });
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const onUpdateAvailable = (ev: Event) => {
      const fn = (ev as CustomEvent<{ applyUpdate?: () => Promise<void> }>).detail?.applyUpdate;
      if (typeof fn === 'function') {
        setApplyUpdate(() => fn);
      }
    };
    window.addEventListener('rivo:sw-update-available', onUpdateAvailable);
    return () => window.removeEventListener('rivo:sw-update-available', onUpdateAvailable);
  }, []);

  if (!applyUpdate) return null;

  return (
    <div className="fixed bottom-24 sm:bottom-5 left-1/2 -translate-x-1/2 z-[120] max-w-[340px] w-[calc(100vw-2rem)]">
      <button
        type="button"
        disabled={refreshing}
        onClick={async () => {
          setRefreshing(true);
          try {
            await applyUpdate();
          } catch {
            window.location.reload();
          }
        }}
        className="w-full flex items-center justify-center gap-2 rounded-full bg-[#0E182A]/95 border border-[#38B6FF]/55 px-4 py-2.5 text-xs font-semibold text-white shadow-2xl backdrop-blur-xl hover:bg-[#15243D] transition-colors cursor-pointer disabled:opacity-65"
      >
        <RefreshCw className={`w-3.5 h-3.5 text-[#38B6FF] shrink-0 ${refreshing ? 'animate-spin' : ''}`} />
        <span>{refreshing ? 'Refreshing RIVO...' : 'Update available, tap to refresh'}</span>
      </button>
    </div>
  );
}

