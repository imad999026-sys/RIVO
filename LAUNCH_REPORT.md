# RIVO Launch Readiness Report

Generated: December 2026  
Scope: Full-stack launch audit across client UI, 3D games, Express API, WebSocket realtime layer, Firebase Auth/Firestore rules, scheduled data jobs, performance/PWA, compliance, and High Graphics rendering.

---

## 1. What Was Audited & Fixed in Code

### A. Screen Inventory, Production Cleanup & Admin Gating
- **Full screen & route audit**: Verified all 5 main tabs (`Home`, `Rooms`, `Chats`, `Discover`, `Me`), secondary hubs (`Wallet & VIP`, `Gifts/Shop`, `Rankings`, `Tasks`, `Online Friends`, `Games Center`), voice/video rooms, marriage/couple screens, public profiles, and `Admin Console`. Confirmed zero dead `onClick` handlers, zero `window.alert`/`window.open` calls, zero `lorem ipsum` text, and zero active `TEST_MODE` or `GIFT_TEST_MODE` production paths.
- **Strict Admin-Only Developer Tools**:
  - Gated `<DeveloperDebugLogCard />` (Debug Log, Frame Calibration, VIP Badge Calibration, Force Link Preview, Frame Debug Overlay) in `Settings` strictly behind server-verified `adminRole`.
  - Gated the Voice Room **"Force link preview"** settings toggle strictly behind `adminRole`.
  - Synced `setDebugAdminAccess(Boolean(adminRole))` from `AuthContext` into `src/lib/debugLog.ts` so non-admin users in production never trigger debug overlays, never enable preview hacks, and never accumulate noisy diagnostic logs in `localStorage`.
  - Gated `AvatarWithFrame` profile calibration logging behind `isDebugAdminAccess()`.
- **Test hooks & config hygiene**:
  - Restricted `testModerationOverride` in `server/imageModeration.ts` strictly to `NODE_ENV === 'test'`.
  - Removed the default dev webhook secret (`rivo_dev_webhook_secret_change_in_prod`) and obsolete `GIFT_TEST_MODE` variable from `.env.example`, replacing them with clean empty placeholders.
- **Bug fix discovered during audit**:
  - Fixed a field-name mismatch in `NotificationsDrawer.tsx` (`read` vs `isRead`) that caused Firestore `PERMISSION_DENIED` when marking notifications read against `firestore.rules`.

### B. Server Security, Claims, Validation & Firestore Rules
- **Server-side `admin` & `superAdmin` claims**: Updated `server/auth.ts` (`verifyFirebaseToken`) and `server/store.ts` (`getAdminRoleForUser`) to extract and enforce verified Firebase JWT custom claims (`admin: true`, `superAdmin: true`, `role: 'admin' | 'superAdmin'`) alongside the server-side `adminRoles` registry and bootstrapped Super Admin email.
- **Firestore rules hardened & deployed**:
  - Updated `firestore.rules` `isAdmin()` / `isSuperAdmin()` helpers to recognize boolean Firebase custom claims (`request.auth.token.admin == true`, `request.auth.token.superAdmin == true`) in addition to role claims and admin role documents.
  - Audited every collection with default-deny fallback (`match /{document=**} { allow read, write: if false; }`).
  - Verified with `npm run lint:rules` (0 errors) and deployed live to the configured Firebase database.
- **Strict CORS allowlist**: Replaced permissive `Origin` reflection in `server.ts` with an explicit allowlist checking `process.env.APP_URL`, same-origin `Host`/`X-Forwarded-Host`, and local dev hosts (`localhost` / `127.0.0.1`).
- **Per-user rate limits & memory-leak fix**:
  - Fixed unbounded growth in `rateWindowMap` (`server/auth.ts`) by adding a 60-second automatic expiry sweeper, a safety cap, `Retry-After` headers, and per-account (`uid:`) rate-limit keying.
  - Wired dedicated rate limiters across all sensitive endpoints in `server.ts`:
    - **Coins & Orders** (`12/min`): `/api/orders/create`, `/api/orders/:orderId/submit-utr`, `/api/play-billing/verify`, `/api/payments/upi-qr`, `/api/payments/submit`, `/api/vip/payments/*`, `/api/frames/purchase`, `/api/kart-garage/purchase-*`, `/api/marriage/rings/purchase`.
    - **Gifts & Red Packets** (`30/min`): `/api/gifts/send`, `/api/rooms/:id/red-packet`.
    - **Reward Claims** (`15/min`): `/api/daily-login/claim`, `/api/tasks/:taskId/claim`, `/api/tasks/chests/:chestId/claim`, `/api/games/missions/:missionId/claim`, `/api/rooms/:id/red-packet/:packetId/claim`, `/api/referrals/redeem`.
    - **Messages, Emotes & Reports** (`45/min`): `/api/rooms/:id/chat`, `/api/rooms/:id/emote`, `/api/game-rooms/:id/chat`, `/api/game-rooms/:id/emote`, `/api/reports`.
    - **Uploads** (`12/min`): All avatar, cover, room background, room cover, and gift uploads validated for MIME/magic bytes, file size, and automated image safety moderation.

### C. Scheduled Data Jobs & Daily 00:00 IST Resets
- Added unified `runScheduledMaintenanceJobs(nowMs)` in `server/store.ts` (running on boot and every 60 seconds in `server.ts`):
  - **Timed tags**: 12-hour expiry reminders, expiry official notices, and deactivation of elapsed timed achievement tags.
  - **VIP subscriptions**: Automatic expiry and deactivation of VIP frames, VIP name colors, and VIP entrance effects.
  - **Timed shop frames & 1-day rewards**: Automatic expiry and unequipping of elapsed `userOwnedFrames` and 1-day/timed `userPackageItems` (frames & entrance effects).
  - **Stale orders**: Auto-expires `PENDING_PAYMENT` orders past their QR countdown window.
  - **00:00 IST Daily Resets**: Detects IST date rollover (`Asia/Kolkata`) to reset daily activity counters, daily game mission counters, and daily room EXP caps, and prunes historical daily buckets older than 14 days.
  - **Old events & log cleanup**: Removes ended events older than 30 days, prunes idempotency keys older than 30 days, and bounds notification/message history arrays.
- **Orphaned upload cleanup**: Added `cleanupOrphanedUploads()` in `server/imageModeration.ts` paired with `collectReferencedMediaAssetIds()` in `server/store.ts` (runs on boot and hourly to delete unreferenced files older than 24h and stale `.tmp` files across upload directories).

### D. Performance, Stability, PWA & Error Boundaries
- **Code splitting**: Added `build.rollupOptions.output.manualChunks` in `vite.config.ts` separating `three`, `firebase`, `motion`, `lucide-react`, and `react` into cacheable vendor chunks.
- **PWA & offline support**: Added Workbox `StaleWhileRevalidate` runtime caching for `/assets/**` images/models alongside fonts, verified `OfflineIndicator` banner, `PWAInstallButton` in Settings, and user-friendly offline error messages in `src/lib/api.ts`.
- **Error boundaries**: Confirmed `ErrorBoundary` at root and `ScreenErrorBoundary` wrapping every tab, hub, Admin Console, and Sign-In screen.

### E. Compliance & Payment Modes
- Added a dedicated **Community Guidelines** tab inside `LegalAndSafetyScreens.tsx` and linked it directly in `Settings -> Legal & Community Safety` alongside **Privacy Policy**, **Terms of Service**, and **16+ Age & Content Safety Notice**.
- Verified **Account Deletion** (`/api/account` + Firestore cleanup + Firebase Auth user deletion), **Report & Block**, **Parental Control PIN mode**, and **zero gambling wording** across the codebase (`TERMS_CURRENCY_CLAUSE` explicitly states RIVO Coins are a virtual in-app currency with no cash value).
- Verified `PAYMENT_MODE` feature flag (`upi_admin` for website/PWA builds vs `play_billing` for Google Play Store builds, which hides QR/UTR flows and verifies Google Play Billing receipts server-side).

### F. High Graphics in Games & Application
- Upgraded `src/lib/graphicsSettings.ts` with full high-tier caps (`maxDpr: 2.0`, `maxTextureSize: 2048`, `shadowMapSize: 2048`, `bloom: true`, `anisotropy: 16`, `particles: 'high'`, `highGraphicsUi: true`).
- **3D Games High Graphics** (with automatic software-WebGL bypass & adaptive FPS guard):
  - **Tabletop 3D (Ludo, Carrom, 8 Ball Pool, Chess)**: `2048x2048` soft spotlight shadows, `environmentIntensity: 1.28`, `96` warm floating dust motes, and crisp ACES `UnrealBloomPass` + `OutputPass`.
  - **Kart Smash Racing**: `2.0` DPR, `2048x2048` golden-hour directional sun shadows, `environmentIntensity: 1.35`, `72`-particle drift smoke pool, and golden-hour `UnrealBloomPass` + `OutputPass` (cleanly disposed on exit).
  - **3D Voxel Game Lobby**: `2048x2048` shadows, `environmentIntensity: 1.25`, `72` floating atmospheric starlight motes, and `UnrealBloomPass` + `OutputPass`.
  - **Space Traitor**: `2.0` DPR, `16x` texture anisotropy, `environmentIntensity: 1.3`, cinematic bloom, teal-and-orange grading, and cutscene depth-of-field.
- **Application-Wide High Graphics**: Synced `document.documentElement.dataset.graphics` from `App.tsx` and added `html[data-graphics="high"]` atmospheric lighting, specular `.rivo-glass` depth, and luminous accent highlights in `src/index.css` (with automatic blur-reduction fallback on `low`).

---

## 2. What Still Needs Your Manual Setup Before Launch

| Area | Required Action | Environment Variables / Console Location |
| :--- | :--- | :--- |
| **Voice / Video Provider (Large Rooms)** | Built-in WebRTC mesh works for small rooms. For >12 concurrent speakers/viewers, create a LiveKit Cloud (or self-hosted LiveKit) project and set server credentials. | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` |
| **Payments (Website / PWA)** | Keep `PAYMENT_MODE="upi_admin"`. Configure your merchant UPI VPA and Razorpay live keys + webhook secret on the server only. | `PAYMENT_MODE="upi_admin"`, `UPI_MERCHANT_VPA`, `UPI_MERCHANT_NAME`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` |
| **Payments (Google Play Store)** | Switch to `PAYMENT_MODE="play_billing"`. Create all Coin Pack & VIP SKUs in Google Play Console matching `src/config/googlePlayCatalog.ts`, grant a GCP service account `Financial data` / `Manage orders` access in Play Console, and store its JSON key server-side. | `PAYMENT_MODE="play_billing"`, `GOOGLE_PLAY_PACKAGE_NAME`, `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` |
| **AI Image Moderation** | Set a production `GEMINI_API_KEY` (and optional secondary webhook) on the server so profile avatars, covers, and room backgrounds pass live safety screening. | `GEMINI_API_KEY`, optional `MODERATION_FALLBACK_URL`, `MODERATION_FALLBACK_KEY` |
| **Firestore Rules & Production Project** | Rules have been deployed to the AI Studio Firebase database. Before broad public launch, review `firestore.rules` in Firebase Console (and re-deploy if moving to a separate production Firebase project). Set custom claims (`admin: true` / `superAdmin: true`) via Firebase Admin SDK for any additional staff accounts. | Firebase Console -> Firestore -> Rules & Authentication -> Authorized Domains |
| **Custom Domain & OAuth** | Point your custom HTTPS domain to your production server, set `APP_URL`, add the domain under Firebase Auth **Authorized Domains**, and add `https://<your-domain>/__/auth/handler` to Google Cloud OAuth **Authorized Redirect URIs**. | `APP_URL="https://app.yourdomain.com"`, optional `VITE_FIREBASE_AUTH_DOMAIN` |
| **Support & Compliance Email** | Provision a real monitored inbox for `support@rivo.app` (or update the address in `LegalAndSafetyScreens.tsx` and `SUPPORT_EMAIL`) so users can reach privacy/deletion support and Play Store reviewers can verify contact details. | `SUPPORT_EMAIL="support@rivo.app"` |

---

## 3. Known Risks & Operational Notes

1. **Single-Node JSON Store (`data/rivo-store.json`)**:
   - All server-side economy, room, and user records currently persist to `data/rivo-store.json` with atomic rename writes and an in-process lock (`withStoreLock`).
   - **Risk**: Works cleanly on a single persistent-disk instance for soft launch / beta, but **cannot run across multiple horizontal replicas** without shared storage.
   - **Mitigation**: Plan migration to Cloud SQL / PostgreSQL (reference schema in `migrations/001_initial_schema.sql`) before scaling beyond one container or 1,000+ concurrent active users.
2. **In-Memory Rate Limiter & Presence Maps**:
   - Rate-limit counters in `server/auth.ts` are stored in memory (with 60s expiry pruning). They reset on process restart and are per-instance. Move to Redis when scaling horizontally.
3. **Dependency Audit Advisories**:
   - `bun audit` currently reports 15 transitive advisories inside upstream packages (`@grpc/grpc-js` / `websocket-driver` via `firebase`, and dev/build-time `cross-spawn` / `glob` / `minimatch` via `eslint` and `vite-plugin-pwa`). None expose direct credentials or user input to remote execution in RIVO's runtime endpoints, but upgrade `firebase` and `vite-plugin-pwa` as upstream patches ship.
4. **Media Disk Persistence**:
   - Uploaded avatars, covers, room backgrounds, and support attachments are stored under `data/` on local disk. Ensure your hosting environment mounts a persistent volume to `/app/data` (or migrate media storage to Cloud Storage / S3 before multi-node scaling).

---

## 4. Exact Step-by-Step Publish Guide

### Part A — Deploy Website & PWA (`upi_admin` mode)
1. **Provision hosting**: Deploy the Node.js full-stack container (`npm run build` followed by `npm start` -> `node server.ts`) on Cloud Run, Railway, Render, or a VPS with a persistent disk mounted at `./data`.
2. **Set server environment variables** (never commit `.env` to git):
   - `APP_URL="https://your-domain.com"`
   - `PORT="3000"` (or platform port)
   - `PAYMENT_MODE="upi_admin"`
   - `GEMINI_API_KEY="..."`
   - `UPI_MERCHANT_VPA="..."`, `UPI_MERCHANT_NAME="RIVO"`
   - `RAZORPAY_KEY_ID="..."`, `RAZORPAY_KEY_SECRET="..."`, `RAZORPAY_WEBHOOK_SECRET="..."`
   - Optional: `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`
3. **Configure Firebase & Google OAuth**:
   - In **Firebase Console -> Authentication -> Settings -> Authorized domains**, add `your-domain.com`.
   - In **Google Cloud Console -> APIs & Services -> Credentials**, add `https://your-domain.com` (Authorized JavaScript origin) and `https://your-domain.com/__/auth/handler` (Authorized redirect URI).
   - Verify `firestore.rules` in **Firebase Console -> Firestore Database -> Rules**.
4. **Verify live production checks**:
   - Open `https://your-domain.com/api/health` and confirm `{ "status": "ok" }`.
   - Sign in with a normal user account -> confirm `Settings` does **not** show `Developer Tools` and Voice Room settings do **not** show `Force link preview`.
   - Sign in with your Super Admin account (`i43644464@gmail.com`) -> confirm `Admin Console` and `Developer Tools` are accessible.
   - Test PWA installation on Android Chrome (`Add to Home Screen`) and verify offline banner appears in Airplane Mode.

### Part B — Publish to Google Play Store (`play_billing` mode)
1. **Create a dedicated Play Store backend environment** with `PAYMENT_MODE="play_billing"`, `GOOGLE_PLAY_PACKAGE_NAME="com.rivo.app"`, and `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` set to your Play Developer API service account key.
2. **Create Play Store In-App Products**:
   - In **Google Play Console -> Monetize -> Products -> In-app products**, create each Coin Pack and VIP product ID defined in `src/config/googlePlayCatalog.ts` with matching INR/regional pricing and activate them.
3. **Wrap as Android TWA (Trusted Web Activity) or Capacitor/WebView Bridge**:
   - Generate a signed `.aab` bundle using Bubblewrap (`npx @bubblewrap/cli init --manifest https://your-domain.com/manifest.webmanifest`) with Play Billing Digital Goods API enabled.
   - Publish `/.well-known/assetlinks.json` on your domain with your Play App Signing SHA-256 certificate fingerprint.
4. **Complete Google Play Console Compliance Forms**:
   - **Content Rating**: Declare 16+ / Teen (live user voice/chat + optional in-app virtual currency purchases, no real-money gambling).
   - **Data Safety**: Declare Firebase Auth (email/profile), user-generated content (messages/images), microphone/camera (optional, voice rooms only), and in-app purchase history; link to your live Privacy Policy and in-app Account Deletion path (`Profile -> Settings -> Delete Account`).
   - **App Access**: Provide a reviewer test account (and note that UPI/QR is automatically hidden in `play_billing` mode).
5. **Roll out**: Upload `.aab` to **Internal Testing** first -> verify one real Play Billing test purchase end-to-end -> promote to **Closed Testing** -> submit for **Production Review**.
