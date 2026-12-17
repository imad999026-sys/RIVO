# RIVO — Vercel & Production Deployment Guide

This guide covers deploying RIVO on **Vercel** with working Firebase Auth, `/api/*` Vercel Serverless Functions, real-time Voice (**LiveKit** or **Agora**), and optional external WebSocket hosting.

---

## 1. Architecture Overview on Vercel

- **Static SPA**: Built with `npm run build` (`dist/`). `vercel.json` rewrites only non-`/api` routes to `/index.html`.
- **Serverless API (`/api/*`)**:
  - 11 dedicated Vercel Serverless Functions handle health, authentication, single-device sessions, and voice status/tokens:
    - `/api/health`
    - `/api/voice/status`, `/api/voice/token`
    - `/api/auth/sync`
    - `/api/auth/session/register`, `/api/auth/session/current`, `/api/auth/session/logout`, `/api/auth/session/sign-out-others`, `/api/auth/session/password-changed`
    - `/api/auth/login-guard/check`, `/api/auth/login-guard/failure`
  - 1 catch-all function (`/api/index.ts`) serves all remaining `/api/*` routes (`rooms`, `wallet`, `gifts`, `payments`, `games`, `marriage`, `badges`, `admin`, `uploads`, etc.) via the `/api/:path*` rewrite in `vercel.json`. Total functions = **12** (compatible with Vercel Hobby).
- **Important — Long-Lived WebSockets (`/ws`)**:
  - Vercel Serverless Functions do **not** support persistent/long-lived WebSocket connections.
  - All HTTP API calls work natively on Vercel `/api/*`, and real-time voice audio runs directly over **LiveKit** or **Agora** WebRTC servers.
  - If you want instant live WebSocket room/game push events (`/ws`) alongside Vercel, host the standalone Express + WS server (`npm run start`) on a Node host that supports WebSockets (such as Render, Railway, Fly.io, or Cloud Run) and set `VITE_WS_URL` (or `VITE_API_BASE_URL`) in Vercel.
- **Recommended — Shared Serverless State (Upstash Redis / Vercel KV)**:
  - Vercel Serverless instances have ephemeral `/tmp` storage across cold starts.
  - Connect an Upstash Redis / Vercel KV store and set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` so single-device sessions, rooms, wallets, and gifts stay synchronized across every serverless instance.

---

## 2. Step-by-Step Vercel Deploy

1. Push the repository to GitHub / GitLab / Bitbucket and import it into Vercel.
2. Verify **Build & Output Settings** in Vercel:
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
3. Add the required **Environment Variables** (see Section 5 below) in **Vercel → Project Settings → Environment Variables** for `Production` (and `Preview` if needed).
4. Redeploy after adding environment variables so both the client bundle (`VITE_*`) and `/api/*` functions pick them up.
5. Verify health after deploy:
   - Open `https://<your-vercel-domain>/api/health` — it must return HTTP `200` JSON with `"status": "ok"`.

---

## 3. Firebase Authentication Domain Checklist

To ensure Google Sign-In and Email/Password Sign-In work on your Vercel URL:

1. Open **Firebase Console → Authentication → Settings → Authorized domains**.
2. Add your production Vercel domain (for example `your-app.vercel.app` and any custom domain).
3. In **Firebase Console → Authentication → Sign-in method**, confirm **Google** and **Email/Password** are enabled.
4. Keep `VITE_FIREBASE_AUTH_DOMAIN` empty (recommended, uses Firebase's default auth domain) **or** if you point it to your custom domain, also add `https://<your-domain>/__/auth/handler` under **Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Client IDs → Authorized redirect URIs**.

---

## 4. Real Voice Setup (LiveKit Default or Agora)

Voice tokens are minted strictly on the server by `POST /api/voice/token`. The server verifies the caller's Firebase ID token, checks room membership, and grants a `publisher` token **only** if the caller is seated and not admin-muted (listeners receive a `subscriber` token).

### Option A: LiveKit (Default)
1. Create a project in [LiveKit Cloud](https://cloud.livekit.io/) (or self-host LiveKit).
2. In Vercel Environment Variables, set:
   - `VOICE_PROVIDER` = `livekit`
   - `LIVEKIT_URL` (your `wss://...livekit.cloud` endpoint)
   - `LIVEKIT_API_KEY`
   - `LIVEKIT_API_SECRET`
3. Redeploy. Rooms will connect automatically and the `"Voice is not configured"` banner will disappear.

### Option B: Agora RTC
1. Create a project with App Certificate enabled in the [Agora Console](https://console.agora.io/).
2. In Vercel Environment Variables, set:
   - `VOICE_PROVIDER` = `agora`
   - `AGORA_APP_ID`
   - `AGORA_APP_CERTIFICATE`
3. Redeploy.

> **Security**: Never prefix `LIVEKIT_API_SECRET`, `AGORA_APP_CERTIFICATE`, `SESSION_SIGNING_SECRET`, or payment secrets with `VITE_`. They are read strictly inside server-side functions.

---

## 5. Complete Environment Variable Reference (Names Only)

### Core Domain & Client Routing
| Variable | Scope | Purpose |
| --- | --- | --- |
| `APP_URL` | Server | Primary public HTTPS origin of your deployed app (used for strict CORS allowlist). |
| `ALLOWED_ORIGINS` | Server | Optional comma-separated list of extra trusted origins (e.g. custom domain + preview domain). |
| `VITE_API_BASE_URL` | Client | Optional external API origin. Leave empty on Vercel to use same-origin `/api/*` functions. |
| `VITE_WS_URL` | Client | Optional external `wss://...` origin for long-lived WebSocket (`/ws`) host. |

### Voice Provider (Server-Only Secrets)
| Variable | Scope | Purpose |
| --- | --- | --- |
| `VOICE_PROVIDER` | Server | `"livekit"` (default) or `"agora"`. |
| `LIVEKIT_URL` | Server | LiveKit WebSocket server URL (`wss://...`). |
| `LIVEKIT_API_KEY` | Server | LiveKit server API key. |
| `LIVEKIT_API_SECRET` | Server | LiveKit server API secret for signing short-lived JWTs. |
| `AGORA_APP_ID` | Server | Agora App ID (when `VOICE_PROVIDER="agora"`). |
| `AGORA_APP_CERTIFICATE` | Server | Agora App Certificate for signing short-lived RTC tokens. |

### Security, Sessions & Shared Serverless State (Server-Only)
| Variable | Scope | Purpose |
| --- | --- | --- |
| `SESSION_SIGNING_SECRET` | Server | 32+ char secret for HMAC-signing device tokens and session IDs. |
| `ROOM_INVITE_TOKEN_SECRET` | Server | Secret for single-use room invite tokens. |
| `UPLOAD_SIGNING_SECRET` | Server | Secret for signed community gift upload tickets & media URLs. |
| `UPSTASH_REDIS_REST_URL` | Server | Optional Upstash Redis / Vercel KV REST URL for shared serverless state. |
| `UPSTASH_REDIS_REST_TOKEN` | Server | Optional Upstash Redis / Vercel KV REST token. |

### Firebase Client Overrides (Optional — defaults to `firebase-applet-config.json`)
| Variable | Scope | Purpose |
| --- | --- | --- |
| `VITE_FIREBASE_API_KEY` | Client | Firebase Web API key override. |
| `VITE_FIREBASE_AUTH_DOMAIN` | Client | Firebase Auth domain override. |
| `VITE_FIREBASE_PROJECT_ID` | Client | Firebase project ID override. |
| `VITE_FIREBASE_APP_ID` | Client | Firebase Web App ID override. |
| `VITE_FIREBASE_FIRESTORE_DB_ID` | Client | Named Firestore database ID override. |

### Optional Integrations (AI Moderation, Payments, YouTube)
| Variable | Scope | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Server | Image moderation for uploaded avatars, covers, room backgrounds, and gifts. |
| `MODERATION_FALLBACK_URL` | Server | Optional secondary moderation webhook URL. |
| `MODERATION_FALLBACK_KEY` | Server | Optional secondary moderation API key. |
| `PAYMENT_MODE` | Server | `"upi_admin"` or `"play_billing"`. |
| `RAZORPAY_KEY_ID` | Server | Razorpay key ID (if Razorpay enabled). |
| `RAZORPAY_KEY_SECRET` | Server | Razorpay key secret. |
| `RAZORPAY_WEBHOOK_SECRET` | Server | Razorpay webhook signing secret. |
| `UPI_MERCHANT_VPA` | Server | UPI VPA for QR code generation (server-only). |
| `UPI_MERCHANT_NAME` | Server | Merchant display name on UPI QR. |
| `GOOGLE_PLAY_PACKAGE_NAME` | Server | Android package name for Play Billing receipt checks. |
| `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` | Server | Service account JSON for Play Developer API. |
| `SUPPORT_EMAIL` | Server | Support contact address. |
