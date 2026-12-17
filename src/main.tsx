import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { APP_BUILD_VERSION } from './config/appRuntimeConfig';
import { logDebugError } from './lib/debugLog';

const BUILD_VERSION_STORAGE_KEY = 'rivo_app_build_version';

async function dropStaleCachesOnNewBuild(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const prevVersion = window.localStorage.getItem(BUILD_VERSION_STORAGE_KEY);
    if (prevVersion === APP_BUILD_VERSION) return;

    if ('caches' in window) {
      const keys = await window.caches.keys();
      const staleKeys = keys.filter((k) => !k.includes('v1-2-0'));
      await Promise.all(staleKeys.map((k) => window.caches.delete(k)));
      if (staleKeys.length > 0) {
        logDebugError({
          channel: 'sw',
          screen: 'App Boot',
          message: `Purged ${staleKeys.length} stale cache(s) on build ${APP_BUILD_VERSION}: ${staleKeys.join(', ')}`,
        });
      }
    }
    window.localStorage.setItem(BUILD_VERSION_STORAGE_KEY, APP_BUILD_VERSION);
  } catch {
    // Non-blocking if storage or Cache API is restricted
  }
}

void dropStaleCachesOnNewBuild();

createRoot(document.getElementById('root')!).render(<App />);

// Smoothly dismiss the branded launch splash once React mounts
requestAnimationFrame(() => {
  const splash = document.getElementById('rivo-splash');
  if (splash) {
    splash.classList.add('rivo-splash-hidden');
    window.setTimeout(() => splash.remove(), 380);
  }
});

// Register PWA Service Worker ONLY in production builds with explicit skipWaiting + clients.claim
// update prompt ("Update available, tap to refresh"); in dev mode clean up any stale dev SW.
if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    let applySwUpdate: (() => Promise<void>) | null = null;

    import('virtual:pwa-register')
      .then(({ registerSW }) => {
        const updateSW = registerSW({
          immediate: true,
          onNeedRefresh() {
            const triggerUpdate = async () => {
              try {
                if ('caches' in window) {
                  const keys = await window.caches.keys();
                  await Promise.all(
                    keys.filter((k) => !k.includes('v1-2-0')).map((k) => window.caches.delete(k))
                  );
                }
              } catch {
                // ignore cache cleanup errors
              }
              await updateSW(true);
            };
            applySwUpdate = triggerUpdate;
            (window as any).__rivoSwApplyUpdate = triggerUpdate;
            window.dispatchEvent(
              new CustomEvent('rivo:sw-update-available', {
                detail: { applyUpdate: triggerUpdate },
              })
            );
          },
          onRegisteredSW(_swUrl, registration) {
            if (!registration) return;
            // Check for new Vercel builds whenever the user returns to the tab
            const checkForUpdate = () => {
              if (document.visibilityState === 'visible') {
                void registration.update().catch(() => {});
              }
            };
            document.addEventListener('visibilitychange', checkForUpdate);
            window.setTimeout(() => {
              void registration.update().catch(() => {});
            }, 3000);
          },
        });
        void applySwUpdate;
      })
      .catch(() => {
        // Service worker registration skipped in restricted preview environments
      });
  } else {
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => {
        for (const reg of registrations) {
          void reg.unregister();
        }
      })
      .catch(() => {
        // ignore
      });
  }
}
