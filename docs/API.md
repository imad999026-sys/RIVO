# RIVO Platform API Documentation

All authenticated endpoints require a verified Firebase ID token sent via the `Authorization` header:

```http
Authorization: Bearer <firebase_id_token>
```

Financial mutations (`POST /api/payments/submit-utr`, `POST /api/gifts/send`) also accept an `Idempotency-Key` header to prevent duplicate execution on retries.

---

## 1. Health & Auth / Account

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Server liveness check (`status`, `livekitConfigured`, `paymentReconciliationMode`). |
| `POST` | `/api/auth/sync` | Verified User | Synchronizes Firebase verified identity into RIVO, generates a unique `RV-xxxxxx` RIVO ID, prevents duplicate accounts, and bootstraps Super Admin privileges for the designated verified email. |
| `PATCH` | `/api/profile` | Verified User | Updates display username, bio, profile frame, name color, background, and entrance effect. |
| `GET` | `/api/home` | Verified User | Returns featured rooms, trending rooms, recommended users, active events, verified top charm leaders, live game count, and recent system notifications. |
| `GET` | `/api/users` | Verified User | Searches verified RIVO directory (`?q=`) with email stripped. |

---

## 2. Voice Rooms & Real-Time Audio

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/rooms` | Verified User | Lists all open voice rooms with live participant counts. |
| `POST` | `/api/rooms` | Verified User | Creates a 12-seat or 19-seat official layout room (with optional password, privacy, announcement, and host-presence requirement). |
| `GET` | `/api/rooms/:id` | Verified User | Fetches full room state including seat map, listener list, and recent chat messages. |
| `POST` | `/api/rooms/:id/join` | Verified User | Joins a room as listener (verifies password if protected and checks room ban list). |
| `POST` | `/api/rooms/:id/leave` | Verified User | Leaves the room. If the owner/required host leaves, the room closes and broadcasts `ROOM CLOSED`. |
| `POST` | `/api/rooms/:id/seat` | Verified User | Take seat, leave seat, invite user to seat, lock/unlock seat, mute user, kick/remove user, or assign Admin/Moderator role (strict hierarchy enforced). |
| `POST` | `/api/rooms/:id/chat` | Verified User | Posts a room chat message and broadcasts over WebSocket. |
| `POST` | `/api/rooms/:id/announcement` | Owner/Admin | Updates room announcement banner. |
| `POST` | `/api/voice/livekit-token` | Verified User | Issues a LiveKit SFU token when `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` are configured; otherwise returns `configured: false` so clients use native WebRTC peer signaling. |

---

## 3. Server-Authoritative Multiplayer Games

Supported game types: `carrom`, `uno`, `pool`, `spy`.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/games` | Verified User | Lists open/active game sessions and the user's match history. |
| `POST` | `/api/games` | Verified User | Creates a quick match (with server-managed opponents) or a private room with a shareable join code. |
| `POST` | `/api/games/join` | Verified User | Joins an existing private or waiting match by `roomCode` or `sessionId`. |
| `POST` | `/api/games/:id/start` | Verified User | Starts a waiting match and initializes server-dealt decks/boards/roles. |
| `POST` | `/api/games/:id/action` | Verified User | Submits a server-validated move (Carrom strike vector, UNO card play/draw, 8 Ball Pool cue shot, or Who Is Spy clue/vote). |

---

## 4. Wallet, Indian UPI Payments, Virtual Gifting, VIP & Rankings

User-to-user coin transfers are permanently disabled at the API layer.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/wallet` | Verified User | Returns current coin balance, VIP level, Charm score, coin packages, active UPI merchant methods, payment requests, and immutable financial ledger. |
| `POST` | `/api/payments/generate-qr` | Verified User | Generates a dynamic `upi://pay` QR code image (`qrDataUrl`) for the selected coin package and active UPI merchant method. |
| `POST` | `/api/payments/submit-utr` | Verified User | Submits a 12+ character UTR reference with global duplicate prevention and idempotency key support. Creates a `PENDING` payment request. |
| `GET` | `/api/gifts` | Verified User | Returns only `APPROVED` gifts visible to users. |
| `POST` | `/api/gifts/send` | Verified User | Atomically deducts sender coins, credits receiver Charm points, updates VIP spend tier, logs the immutable transaction, and broadcasts `room:gift` (with `isCinematic: true` when `coinCost > 10000`). |
| `GET` | `/api/vip` | Verified User | Returns VIP levels 1–15 thresholds, unlocked cosmetics, and user's current progress. |
| `GET` | `/api/rankings` | Verified User | Returns verified Top 50 rankings (`?category=CHARM|VIP|ROOM|WEEKLY|MONTHLY`) computed strictly from real transactions and scores. |
| `POST` | `/api/reports` | Verified User | Files a moderation report against a user, room, or content item. |

---

## 5. RBAC Admin Panel Endpoints

Every `/api/admin/*` route enforces server-side RBAC roles (`SUPER_ADMIN`, `FINANCE_ADMIN`, `MODERATOR`, `GIFT_MANAGER`, `EVENT_MANAGER`) and writes immutable entries to the admin audit log.

| Method | Path | Allowed Roles | Description |
| --- | --- | --- | --- |
| `GET` | `/api/admin/overview` | Any Admin | Aggregated platform KPIs and payment queue totals. |
| `GET` | `/api/admin/users` | `SUPER_ADMIN`, `MODERATOR`, `FINANCE_ADMIN` | Full user directory with status and role metadata. |
| `POST` | `/api/admin/users/:uid/status` | `SUPER_ADMIN`, `MODERATOR` | Suspend, ban, or reactivate user accounts. |
| `GET` | `/api/admin/payments` | `SUPER_ADMIN`, `FINANCE_ADMIN` | Lists UPI payment requests with UTR search (`?utr=`). |
| `POST` | `/api/admin/payments/:id/review` | `SUPER_ADMIN`, `FINANCE_ADMIN` | Approves (atomically credits coins + recalculates VIP) or rejects a pending UTR payment request. |
| `GET/POST/PATCH` | `/api/admin/payment-methods` | `SUPER_ADMIN`, `FINANCE_ADMIN` | Manages active/inactive merchant UPI IDs and payee details. |
| `POST` | `/api/admin/coins/adjust` | `SUPER_ADMIN`, `FINANCE_ADMIN` | Credits or debits coins with mandatory audit reason. |
| `GET/POST/PATCH` | `/api/admin/gifts` | `SUPER_ADMIN`, `GIFT_MANAGER` | Creates gifts and approves/rejects gift visibility. |
| `GET/PATCH` | `/api/admin/vip` | `SUPER_ADMIN` | Configures VIP 1–15 spend thresholds and perk descriptions. |
| `GET/POST` | `/api/admin/rooms` | `SUPER_ADMIN`, `MODERATOR` | Lists and force-closes voice rooms. |
| `GET` | `/api/admin/games` | `SUPER_ADMIN`, `MODERATOR` | Inspects active game sessions and completed match logs. |
| `GET/POST/DELETE` | `/api/admin/events` | `SUPER_ADMIN`, `EVENT_MANAGER` | Creates and manages platform events. |
| `GET/POST` | `/api/admin/reports` | `SUPER_ADMIN`, `MODERATOR` | Reviews and resolves moderation reports. |
| `POST` | `/api/admin/notifications/broadcast` | `SUPER_ADMIN`, `EVENT_MANAGER` | Broadcasts real-time system notifications via WebSocket. |
| `POST` | `/api/admin/roles` | `SUPER_ADMIN` | Assigns or revokes admin roles. |
| `GET` | `/api/admin/audit-logs` | `SUPER_ADMIN`, `FINANCE_ADMIN`, `MODERATOR` | Reads immutable admin action history. |

---

## 6. WebSocket Protocol (`/ws`)

1. Connect to `ws(s)://<host>/ws` and immediately send `{ "type": "auth", "token": "<firebase_id_token>" }`.
2. Join rooms with `{ "type": "room:subscribe", "roomId": "..." }` or game rooms with `{ "type": "game:subscribe", "sessionId": "..." }`.
3. WebRTC voice signaling messages (`webrtc:offer`, `webrtc:answer`, `webrtc:ice`) are relayed directly to targeted peers inside the same voice room.
4. Server pushes real-time events: `room:update`, `room:chat`, `room:gift`, `room:closed`, `game:update`, `wallet:updated`, and `system:notification`.
