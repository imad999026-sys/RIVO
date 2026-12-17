# RIVO Setup, Testing & Deployment Guide

## 1. Architecture Overview

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Motion (`motion/react`), Lucide icons.
- **Backend**: Node.js + Express + WebSocket (`ws`) running on port `3000` (`server.ts`).
- **Authentication & Social Persistence**: Firebase Authentication (Google Sign-In + Verified Email/Password) and Cloud Firestore with hardened security rules (`firestore.rules`).
- **Authoritative Ledger & Real-Time Engine**: Cryptographic Firebase JWT verification via Google JWKS (`server/auth.ts`), atomic write-ahead persistence (`server/store.ts`), server-authoritative game engines (`server/games.ts`), and normalized PostgreSQL reference migration (`migrations/001_initial_schema.sql`) for external RDBMS deployment.

---

## 2. Environment Configuration

Copy `.env.example` to `.env` and populate any optional external integrations you wish to activate:

- `PORT` — Server port (defaults to `3000`).
- `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` — Optional LiveKit SFU credentials for large-scale voice rooms. When omitted, RIVO uses real browser WebRTC (`getUserMedia` + `RTCPeerConnection` with WebSocket SDP/ICE signaling) and clearly labels the transport mode.
- `PAYMENT_RECONCILIATION_PROVIDER`, `PAYMENT_WEBHOOK_SECRET` — Optional automated Indian UPI gateway webhook reconciliation. When omitted, UPI UTR requests use the real **Manual Admin Verification** workflow (status stays `PENDING` until an authorized `FINANCE_ADMIN` or `SUPER_ADMIN` approves the UTR).
- `DATABASE_URL` — Optional PostgreSQL connection string if you deploy against an external Postgres cluster using `migrations/001_initial_schema.sql`.

---

## 3. Firebase Console Setup

Firebase Authentication and Firestore are already provisioned via `firebase-applet-config.json` and `firestore.rules`.

To enable Email/Password registration alongside Google Sign-In:
1. Open the Firebase Console for your project (`gen-lang-client-0009109195`).
2. Go to **Authentication -> Sign-in method**.
3. Ensure both **Google** and **Email/Password** providers are enabled.
4. Review and customize `firestore.rules` before sharing the app broadly.

### Super Admin Bootstrap

The account `i43644464@gmail.com` is automatically assigned the `SUPER_ADMIN` role upon signing in with a verified email address. Additional admin roles (`FINANCE_ADMIN`, `MODERATOR`, `GIFT_MANAGER`, `EVENT_MANAGER`) can be granted inside the **Admin Console -> Roles** module.

---

## 4. Running Locally

```bash
npm install
npm run dev
```

The Express + WebSocket + Vite dev server starts on `http://localhost:3000`.

### Build & Lint Checks

```bash
npm run lint
npm run lint:rules
npm run build
```

---

## 5. Verification & Testing Checklist

1. **Authentication**: Sign in with Google or register via Email/Password, verify email, confirm unique `RV-xxxxxx` RIVO ID assignment, and verify profile setup persists across reloads.
2. **Voice Rooms**: Create a 12-seat and 19-seat official room, take Seat 0 (Owner) and Seat 1 (Partner), test adjacent-seat Relationship Tag bridge animation, enable microphone (verify real `MediaStream` prompt and active mic indicator), send room chat, and leave as Owner to confirm `ROOM CLOSED`.
3. **Multiplayer Games**: Launch Carrom, UNO, 8 Ball Pool, and Who Is Spy via Quick Match and Private Room codes; confirm server-validated turns and match history persistence.
4. **Wallet & UPI Payments**: Select a coin package, generate a live UPI QR code, submit a unique UTR reference, confirm duplicate UTR rejection, and approve the request in **Admin Console -> Payments** to verify atomic coin credit and ledger entry.
5. **Virtual Gifting**: Send a standard gift and a luxury gift (>10,000 coins) in a voice room; verify the >10,000 coin gift plays a full-screen visual with zero text overlays and without interrupting voice audio.
6. **RBAC Admin Panel**: Confirm non-admin accounts receive `403 Forbidden` on `/api/admin/*` endpoints and cannot see Admin Console entry points.

---

## 6. Production Deployment

1. Build the frontend bundle:
   ```bash
   npm run build
   ```
2. Start the production server (`server.ts` serves `dist/` automatically when `NODE_ENV=production`):
   ```bash
   NODE_ENV=production npm start
   ```
3. Ensure WebSocket upgrades on `/ws` are enabled on your reverse proxy or Cloud Run service.
