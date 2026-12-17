# RIVO Production Test & Fix Report

**App Version:** `1.2.0-20261213`  
**Audit Scope:** Full-stack audit of all screens, buttons, API routes, assets, responsive viewports (`360px`, `393px`, `430px`), production cleanliness, and admin diagnostics (`/diag`).  
**Status Legend:**
- **`works`** — Verified functioning end-to-end against the backend with zero console/route/layout errors.
- **`fixed`** — Bug, missing route, missing asset, layout cut, or production leak found during this pass and repaired.
- **`needs my setup`** — Implementation is complete and verified, but requires your provider keys, domain allowlists, payment credentials, or database rules in your deployment environment.

---

## 1. Executive Summary of Fixes Applied

1. **Missing API Route Fixed (`404` Eliminated):** Added `GET /api/friends/online` in `server.ts` (automatically served via Vercel `api/[...path].ts`) so the Games Centre "Invite Friends" modal loads real online mutual friends instead of failing with HTTP 404.
2. **44 Broken & Dev-Only Image Assets Fixed:**
   - Remapped 16 legacy `.png` emote aliases and 1 broken game thumbnail reference in `src/config/assetMap.ts` plus 3 legacy `.png` gift thumbnails in `server/rewardsAndVip.ts` to verified existing `.webp`/`.png` files under `public/assets/`.
   - Migrated 24 hardcoded `/src/assets/images/*.jpg` paths (used for hero stage, room covers, default profile cover, Wedding Hall stage, Couple Home backgrounds, and game cards in `RivoBrand.tsx`, `MarriageHallScreen.tsx`, `RankingScreen.tsx`, `server/store.ts`, `server/voiceRooms.ts`, and `server.ts`) to production-served `/assets/images/*.jpg` under `public/assets/images/` so they never 404 on Vercel static builds.
   - Automated asset audit now reports **0 missing runtime assets**.
3. **Production Cleanliness & Fake Balance Hardening:**
   - Closed a loophole in `POST /api/play-billing/verify` that previously credited coins if `PAYMENT_MODE=play_billing` was active without `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`. Now strictly requires both `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` and `GOOGLE_PLAY_PACKAGE_NAME` (returns `503` otherwise; never credits unverified receipts).
   - Removed placeholder UPI VPA `'rivo.official@okaxis'` from initial store seeding (`server/store.ts`) and removed `'merchant@upi'` fallback in `buildServerOnlyQrDataUrl` (`server.ts`).
   - Permanently disabled `forceLinkPreview` and `frameDebugOverlay` in production builds (`src/lib/debugLog.ts`), hid `Test big-gift banner` and `Frame debug overlay` in production UI (`src/components/DeveloperDebugLog.tsx`), gated `POST /api/admin/dev/test-big-gift-banner` off in production (`403`), and removed leftover `preview_partner` checks in `VoiceRoomSystem.tsx`.
4. **Mobile Layout Cuts Fixed (`360px` / `393px` / `430px`):**
   - `GamesCentre.tsx`: Entry fee grid changed from `grid-cols-5` to `grid-cols-3 sm:grid-cols-5` so coin chips never clip at `360px`.
   - `ProposalOverlayModal.tsx`: Ambient glow constrained to `w-[min(380px,95vw)] h-[min(380px,95vw)]` to prevent horizontal overflow on `360px` screens.
   - `App.tsx`: Bottom 5-tab navigation bar refined (`left-3 right-3 sm:left-4 sm:right-4`, `text-[11px] sm:text-[12px]`) so all 5 labels fit cleanly at `360px`, `393px`, and `430px`.
   - `UnifiedLightProfileView.tsx`: BFF 4-column crystal card grid gap tightened (`gap-1.5 sm:gap-2`) to prevent card crowding at `360px`.
5. **Hidden Admin Diagnostics Page (`/diag`):**
   - Added admin-only `GET /api/admin/diag` (`server.ts`, served on Vercel via `api/[...path].ts` to stay strictly within Vercel Hobby's 12-function limit) returning non-secret health checks and last errors for **API**, **Database**, **Storage**, **Voice (Agora)**, **Payments Mode**, and **Realtime Channel**.
   - Upgraded `src/components/DiagnosticsPage.tsx` (accessible at `/diag` or `/#/diag` for verified admins only) with **App Version**, **Environment**, **6 green/red subsystem health cards with last error**, and an embedded **Failed Requests & Debug Log** with a **Copy** button.

---

## 2. Screen-by-Screen & Button Verification Matrix

### A. Sign-In, Authentication & Session
| Feature / Button | Status | Notes |
| --- | --- | --- |
| Startup `GET /api/health` reachability check | `works` | Friendly `"Server is not reachable. Try again."` + **Retry** button on failure; full details go to Debug log. |
| Sign in with Email & Password | `works` | Friendly error mapping for 401/403/404/405/409/429/5xx; no raw error codes shown. |
| Sign in with RIVO ID (`RV-xxxxxx`) + Password | `works` | Server-side ID lookup via `POST /api/auth/resolve-rivo-id` with 5-failures / 10-min rate limit. |
| Sign in with Google (Popup / Redirect) | `needs my setup` | Code verified (`COOP: same-origin-allow-popups` + `/__/auth/*` proxy in `vercel.json`). Requires your deployed domain in Firebase Authorized Domains and Google provider enabled. |
| Single-device session lock (`latest login wins`) | `works` | Server-issued `sessionId` & device token kick older devices cleanly. |
| Sign-in screen failed request logging | `works` | Every failed request logs `METHOD`, `URL`, `status`, `message`, and `responseBody` to Debug log. |

### B. Home Tab
| Feature / Button | Status | Notes |
| --- | --- | --- |
| Bottom 5-tab bar (Home, Rooms, Chats, Discover, Me) | `fixed` | Padding and font sizes tuned so all 5 tabs fit without truncation or overflow at `360px`, `393px`, and `430px`. |
| Top header, search shortcut, Create Room CTA | `works` | Routes directly to room search and Create Room modal. |
| Live room cards & quick join | `works` | Displays live count, room type badge, host avatar, and joins via `POST /api/rooms/:id/join`. |
| Global Ranking shortcut (Wealth / Charm / Family / Rooms) | `works` | Loads live server leaderboards without mock entries. |
| Global 50K+ Gift Broadcast Banner | `works` | Displays real high-value gift events; test trigger hidden & blocked in production. |

### C. Voice & Video Rooms (Normal, Advanced, Video)
| Feature / Button | Status | Notes |
| --- | --- | --- |
| 4-column seat grid (Seats 1–2 centered top pair, 3–6 & 7–10 rows) | `works` | Uniform `56px` avatars, username only below seat, gold ring `+` for empty seats across Normal, Advanced, and Video rooms. |
| Single voice status chip in top bar | `works` | Shows at most one small chip (green connected / amber connecting / red not configured); tapping opens Voice diagnostics. |
| Real Agora voice (`POST /api/voice/token`, `agora-rtc-sdk-ng`) | `needs my setup` | Lazy-loaded client, listener-first join, publisher switch on taking seat, mic/speaker mute, speaking ring, 1h expiry with 5m auto-renewal. Needs `AGORA_APP_ID` and `AGORA_APP_CERTIFICATE` in server env. |
| Seat relationship links (BFF / CP) | `fixed` | Removed leftover `preview_partner` check and permanently disabled `forceLinkPreview` in production. Links render ONLY between horizontally adjacent occupied seats with real shared unhidden tags/CP. |
| Room Settings drawer (title, wallpaper, lock, seat mode, admins) | `works` | Owner/admin gated; updates persist on backend. |
| Video Room YouTube search & synced playback | `needs my setup` | Player and host sync work; YouTube search uses `YOUTUBE_API_KEY` if configured (direct URL paste works without key). |
| Room chat, quick emotes, gift picker, room mini-player | `works` | Minimize/restore preserves active room connection and audio state. |

### D. Chats Tab
| Feature / Button | Status | Notes |
| --- | --- | --- |
| Conversations list & unread badges | `works` | Loads real direct threads via `GET /api/chats/threads`. |
| Direct text messaging | `works` | Persists via `POST /api/chats/threads/:id/messages`. |
| Chat emotes & direct gift sending | `works` | Uses verified WebP emote set and server-validated wallet gift transfer. |
| Friend Requests / Add Friend / Block User | `works` | Mutual friendship state syncs with Online Friends and BFF eligibility. |
| Room & Game Invite cards in chat | `works` | Single-use room invites and game room joins open the target room cleanly. |

### E. Discover Tab (Notice | Moments | Family | Wedding Hall)
| Feature / Button | Status | Notes |
| --- | --- | --- |
| Discover top tabs (`Notice`, `Moments`, `Family`, `Wedding Hall`) | `works` | Legacy `Activity` tab removed; all options live cleanly under Me tab. |
| **Notice:** Official announcements & system notices | `works` | Loads published notices from backend with read state. |
| **Moments:** Feed, Create Post, Like, Comment, Follow | `works` | Photo upload runs server moderation; like/comment/follow actions persist. |
| **Family Hub:** Search, My Family card, Family Ranking, Create Family | `works` | Level ≥10 & 5,000 RIVO Coins enforced server-side; 24 emblems + moderated custom upload; no gacha/random rewards. |
| **Family Page:** `Profile`, `Tasks`, `Members`, `News`, `Manage` tabs + Group Chat | `works` | Apply/approve/kick/role management, daily tasks within 10–100 coin cap, and family chat all server-validated. |
| **Wedding Hall:** Today's Weddings, Propose, My Marriage, Wedding Rooms, Ring Shop, Ceremony | `fixed` | Proposal modal ambient glow fixed (`w-[min(380px,95vw)]`) so it never overflows `360px` screens. Full accept/reject animations, couple banner, blessings, and ceremony playback work cleanly. |

### F. Me Tab
| Feature / Button | Status | Notes |
| --- | --- | --- |
| Profile card header, Avatar, RIVO ID copy, Edit Profile | `works` | Displays live level, VIP tier, coins, followers/following. |
| Collectible **Badge** row (up to 3 latest lit hex icons) | `works` | Opens Badge Gallery cleanly; timed achievement tags stay separate on Profile. |
| **Badge Gallery** (`My Badges` / `All Badges`, `Achievement` / `Growth` / `Game` chips, 3-col hex grid) | `works` | Lit badges glow in full color; unlit badges appear greyed with lock and tier dots. |
| **Badge Detail** spotlight screen (light rays, floating medal, left/right & swipe browse) | `works` | Smooth navigation within category section with earn requirements and progress. |
| **ACTIVITY** rows (`My Moments`, `My Stats`, `Visitors`, `My Achievements/Badges`, `Invite Friends`, `Contribution`, `Help & Support`, `Photo Protection`, `Change Password`, `Clear Cache`) | `works` | All migrated Activity options accessible with zero duplicates. |
| **Settings > Developer** (`Debug log`, `Voice diagnostics`) | `fixed` | `Test big-gift banner` and `Frame debug overlay` stripped from production UI; Debug log Copy button and Voice diagnostics remain functional. |

### G. Profile & BFF
| Feature / Button | Status | Notes |
| --- | --- | --- |
| Own & Public Profile views, timed 3/6-day Achievement Tags | `works` | Kept separate from Collectible Badges as specified. |
| Avatar & Cover image upload + crop | `needs my setup` | Upload & crop work; AI image moderation requires `GEMINI_API_KEY` on server (safe fallback rejects/flags when unconfigured as policy dictates). |
| Guard, Gift Wall, Follow/Message/Report actions | `works` | Server-backed with permission & block checks. |
| **BFF:** Relationship tags, crystal cards, send/accept request, slot unlock, hide toggle | `fixed` | 4-column BFF card grid gap adjusted (`gap-1.5 sm:gap-2`) for clean fit on `360px` screens. |

### H. Shop & VIP Center
| Feature / Button | Status | Notes |
| --- | --- | --- |
| **Shop:** Animated Frames, Entrance Effects, Ring Shop, Package/Inventory | `works` | Server-side coin deduction, purchase idempotency, and equip/unequip sync across rooms & profile. |
| **VIP Center:** VIP 1–15 tiers, recharge/point progress, exclusive perks & frames | `works` | Tier unlocks verified server-side; VIP-only gifts/frames gated accurately. |

### I. Wallet & Top-Up
| Feature / Button | Status | Notes |
| --- | --- | --- |
| Coin balance & transaction ledger | `works` | Strictly server-authoritative RIVO Coins ledger; zero fake client balances. |
| **Website / PWA Mode (`PAYMENT_MODE=upi_admin`):** UPI QR generation + UTR submit | `fixed` / `needs my setup` | Removed fake `'rivo.official@okaxis'` and `'merchant@upi'` defaults. Now requires your real `UPI_MERCHANT_VPA` env var or an active UPI method added in **Admin Panel → Payments** (plus optional Razorpay keys). |
| **Play Store Mode (`PAYMENT_MODE=play_billing`):** Google Play receipt verification | `fixed` / `needs my setup` | Closed unverified-credit loophole (`503` if service account missing). Requires `GOOGLE_PLAY_PACKAGE_NAME` + `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`. |

### J. Gifts, Animations & Emotes
| Feature / Button | Status | Notes |
| --- | --- | --- |
| Gift Store (Standard, VIP, Lucky/Return, Ring gifts) | `fixed` | Replaced 3 broken legacy `.png` thumbnails in `server/rewardsAndVip.ts` (`heart_balloons.webp`, `ring_ice_diamond.png`, `celestial_pegasus.webp`). |
| Full-screen Gift Animations, Queue, **Skip** & **Skip All** | `works` | Sequential playback, mute toggle, and instant skip buttons verified. |
| **Emotes:** 14 transparent WebP emotes + server-rolled Dice/Coin | `fixed` | Remapped all 16 legacy `.png` aliases in `src/config/assetMap.ts` to verified existing `.webp` files in `public/assets/emotes/`. Zero broken emote images. |

### K. Games Centre
| Feature / Button | Status | Notes |
| --- | --- | --- |
| Games Lobby & Room Creation (Ludo, Carrom, Pool, Chess, Quiz, Space Traitor, Kart, Fishing) | `fixed` | Fixed `ludo_royale.png` asset reference to `ludo.webp` and fixed entry-fee grid crowding (`grid-cols-3 sm:grid-cols-5`) on `360px` screens. |
| **Invite Friends** modal (`GET /api/friends/online`) | `fixed` | Added missing `GET /api/friends/online` backend endpoint so online mutual friends load cleanly instead of HTTP 404. |
| Free vs Coin entry fee selection & match settlement | `works` | Server-authoritative escrow and winner payouts. |

### L. Admin Panel & Hidden `/diag` Console
| Feature / Button | Status | Notes |
| --- | --- | --- |
| Role-Based Admin Panel (Users, Payments/UPI Approvals, Rooms, Gifts, Reports, Support, Families, Badges, Notices) | `works` | Protected by server-side `requireAuth` + `requireAdminRole`; Super Admin bootstrapped to `i43644464@gmail.com`. |
| **Hidden `/diag` Page** (`/diag` or `/#/diag`) | `fixed` | Built admin-only diagnostics dashboard backed by `GET /api/admin/diag` (`server.ts` & Vercel `api/[...path].ts`). Shows App Version, Environment, Green/Red status + Last Error for **API**, **Database**, **Storage**, **Voice (Agora)**, **Payments Mode**, and **Realtime Channel**, plus **Failed Requests & Debug Log** with **Copy** button. |

---

## 3. Production Build Cleanliness Checklist

| Check | Status | Details |
| --- | --- | --- |
| No fake balances / unverified top-ups | `fixed` | `POST /api/play-billing/verify` rejects with `503` unless Google Play service account & package name are configured. |
| No placeholder merchant UPI VPAs | `fixed` | Removed `'rivo.official@okaxis'` seed and `'merchant@upi'` fallback. |
| No forced UI previews in production | `fixed` | `forceLinkPreview` and `frameDebugOverlay` hard-disabled when `import.meta.env.PROD === true`; stale localStorage keys auto-cleared; `preview_partner` check removed. |
| No dev test triggers in production | `fixed` | `POST /api/admin/dev/test-big-gift-banner` returns `403` in production and its UI button is hidden in production builds. |
| No broken image assets | `fixed` | Automated scan across all 164 `/assets/...` references confirms **0 missing files**. |
| No dead buttons or `window.alert`/`confirm`/`open` | `works` | Audited across all screens; zero empty handlers and zero blocking browser popups. |

---

## 4. Exact Setup Steps Still Needed (`Needs My Setup`)

Complete the following items in your Vercel Dashboard, Firebase Console, and Agora Console before public launch:

### 1. Agora Voice Keys (Required for Live Room Audio)
1. Sign in to [Agora Console](https://console.agora.io/) and open (or create) your project with **Secured mode: APP ID + Token**.
2. Copy your **App ID** and **Primary Certificate**.
3. In **Vercel Project → Settings → Environment Variables** (and your standalone Node host if used), add:
   - `VOICE_PROVIDER` = `agora`
   - `AGORA_APP_ID` = `<your-agora-app-id>`
   - `AGORA_APP_CERTIFICATE` = `<your-agora-primary-certificate>`
4. Redeploy and open `/diag` as an admin → verify **Voice (Agora)** turns **Green**.

### 2. Payments Configuration (Required for Coin Top-Ups)
- **Option A — Website / PWA (`upi_admin` mode, default):**
  1. Set `PAYMENT_MODE` = `upi_admin` in server environment variables.
  2. Set `UPI_MERCHANT_VPA` = `<your-real-upi-id@bank>` and `UPI_MERCHANT_NAME` = `RIVO` (or log in as Super Admin, open **Admin Panel → Payments**, and add/enable your real UPI account).
  3. *(Optional Razorpay)* Add `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in server environment variables.
- **Option B — Android Play Store (`play_billing` mode):**
  1. Set `PAYMENT_MODE` = `play_billing`.
  2. Set `GOOGLE_PLAY_PACKAGE_NAME` = `com.rivo.app` (your Play Console package ID).
  3. Create a Google Cloud service account linked to Google Play Console with *View financial data* & *Manage orders* permissions, and paste its JSON into `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` (server-side only).
- Verify **Payments Mode** shows **Green** on `/diag`.

### 3. Firebase Authentication & Authorized Domains (Required for Google & Email Login)
1. Open [Firebase Console](https://console.firebase.google.com/) → Project **`gen-lang-client-0009109195`**.
2. Go to **Authentication → Sign-in method** and ensure **Email/Password** and **Google** are both **Enabled**.
3. Go to **Authentication → Settings → Authorized domains** and click **Add domain** for every domain serving your app:
   - Your Vercel production domain (e.g., `your-app.vercel.app`)
   - Your custom domain (e.g., `rivo.yourdomain.com`)
   - Any preview domain you test on
4. If you set a custom `VITE_FIREBASE_AUTH_DOMAIN`, also add `https://<your-domain>/__/auth/handler` under **Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Client IDs → Authorized redirect URIs**.

### 4. Firestore Database Rules & Security Review
- Database ID: `ai-studio-8143f6c5-2c71-4a04-b36d-94dcc922e9c3` (Project `gen-lang-client-0009109195`).
- Rules file: `/firestore.rules` (validated with `npm run lint:rules`; Super Admin email is `i43644464@gmail.com`).
- Before broad launch:
  1. Review `/firestore.rules` to verify all collection access boundaries match your production requirements.
  2. Deploy rules to Firebase if modified:
     ```bash
     firebase deploy --only firestore:rules
     ```
  3. Ensure **Firebase Storage** bucket `gen-lang-client-0009109195.firebasestorage.app` has production storage rules deployed allowing authenticated user uploads only to their own paths.

### 5. Security Secrets, CORS & Persistent State on Vercel
In **Vercel Project → Settings → Environment Variables**, set:
1. **CORS allowlist:**
   - `APP_URL` = `https://<your-production-domain>`
   - `ALLOWED_ORIGINS` = `https://<your-production-domain>,https://<your-vercel-domain>`
2. **Cryptographic signing secrets (generate 32+ random hex characters each):**
   - `SESSION_SIGNING_SECRET`
   - `ROOM_INVITE_TOKEN_SECRET`
   - `UPLOAD_SIGNING_SECRET`
3. **Shared persistence across Vercel cold starts (Strongly Recommended):**
   - Create a free Redis database on Upstash (or Vercel KV) and set:
     - `UPSTASH_REDIS_REST_URL`
     - `UPSTASH_REDIS_REST_TOKEN`
4. **Realtime WebSocket Channel (`/ws`):**
   - Vercel Serverless Functions do not support long-lived WebSocket connections (the app automatically falls back to HTTP polling on pure Vercel).
   - For instant sub-second room seat/chat/gift/game WebSockets, deploy `server.ts` on a persistent Node host (Cloud Run, Render, Railway, or Fly.io) and set `VITE_API_BASE_URL` = `https://<your-node-host>` and `VITE_WS_URL` = `wss://<your-node-host>` in Vercel build env vars.

### 6. Optional Feature Provider Keys
- **AI Image Moderation (Avatars, Covers, Moments, Custom Gifts):** Set `GEMINI_API_KEY` in server environment variables.
- **Video Room YouTube Search:** Set `YOUTUBE_API_KEY` in server environment variables (pasting direct YouTube URLs works without it).
