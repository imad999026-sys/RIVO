import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const RIVO_FRONTEND_ORIGIN = 'https://rivo-app-r7bg.onrender.com';
const RIVO_BACKEND_ORIGIN_EXAMPLE = 'https://rivo-1-gs24.onrender.com';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const rawApiUrl = String(process.env.VITE_API_URL ?? env.VITE_API_URL ?? '').trim();
  const isExternalProdBuild =
    process.env.RENDER === 'true' ||
    Boolean(process.env.RENDER_SERVICE_ID) ||
    Boolean(process.env.RENDER_EXTERNAL_URL) ||
    process.env.VERCEL === '1' ||
    process.env.REQUIRE_VITE_API_URL === 'true';

  const validateViteApiUrlPlugin = {
    name: 'validate-rivo-api-url',
    apply: 'build' as const,
    configResolved() {
      if (!rawApiUrl) {
        if (isExternalProdBuild) {
          throw new Error(
            `[RIVO build guard] VITE_API_URL is required for Render/external production builds (expected ${RIVO_BACKEND_ORIGIN_EXAMPLE}).`
          );
        }
        return;
      }

      let parsed: URL;
      try {
        parsed = new URL(rawApiUrl);
      } catch {
        throw new Error(
          `[RIVO build guard] Invalid VITE_API_URL "${rawApiUrl}". Expected an absolute origin like ${RIVO_BACKEND_ORIGIN_EXAMPLE}.`
        );
      }

      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error(
          `[RIVO build guard] Invalid VITE_API_URL protocol "${parsed.protocol}". Expected https://.`
        );
      }

      if (parsed.username || parsed.password) {
        throw new Error('[RIVO build guard] VITE_API_URL must not contain credentials.');
      }

      if ((parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) {
        throw new Error(
          `[RIVO build guard] VITE_API_URL must be an origin without path, query, or hash (got "${rawApiUrl}").`
        );
      }

      if (parsed.origin.toLowerCase() === RIVO_FRONTEND_ORIGIN) {
        throw new Error(
          `[RIVO build guard] VITE_API_URL must point to the backend API (${RIVO_BACKEND_ORIGIN_EXAMPLE}), not the frontend origin (${RIVO_FRONTEND_ORIGIN}).`
        );
      }

      if (
        isExternalProdBuild &&
        parsed.protocol !== 'https:' &&
        parsed.hostname !== 'localhost' &&
        parsed.hostname !== '127.0.0.1'
      ) {
        throw new Error(
          `[RIVO build guard] VITE_API_URL must use https:// in production builds (got "${parsed.origin}").`
        );
      }

      console.log(`[RIVO build guard] VITE_API_URL verified: ${parsed.origin}`);
    },
  };

  return {
    plugins: [
      validateViteApiUrlPlugin,
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'RIVO — Connect. Play. Belong.',
          short_name: 'RIVO',
          description:
            'Premium social voice chat rooms, multiplayer games, virtual gifting, and community platform.',
          theme_color: '#070A10',
          background_color: '#070A10',
          display: 'standalone',
          orientation: 'portrait',
          scope: '/',
          start_url: '/',
          categories: ['social', 'entertainment', 'games'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          cacheId: 'rivo-v1-2-0',
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/ws/, /^\/__\/auth\//, /^\/__\/firebase\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'rivo-fonts-v1-2-0',
                expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
              },
            },
            {
              urlPattern: /\/assets\/.*\.(webp|png|jpg|jpeg|svg|glb)$/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'rivo-static-assets-v1-2-0',
                expiration: { maxEntries: 220, maxAgeSeconds: 60 * 60 * 24 * 30 },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('three')) return 'vendor-three';
            if (id.includes('firebase')) return 'vendor-firebase';
            if (id.includes('motion')) return 'vendor-motion';
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('react-dom') || id.includes('/react/')) return 'vendor-react';
            return undefined;
          },
        },
      },
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'motion/react',
        'lucide-react',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
      ],
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
