# RIVO — Render PostgreSQL & Redis Production Migration Guide

> **Safety Rule:** Do **not** delete `data/rivo-store.json` or disable your existing Render Persistent Disk until PostgreSQL parity verification passes 100% and production traffic runs cleanly for at least 7 days.

---

## 1. Create a Managed PostgreSQL Database on Render

1. Open the **Render Dashboard → New + → PostgreSQL**.
2. Choose:
   - **Name:** `rivo-production-db`
   - **Database:** `rivo_prod`
   - **Region:** **Exact same region** as your RIVO backend Web Service (keeps query latency < 2 ms).
   - **PostgreSQL Version:** `16` (or `15+`).
   - **Plan:** Start with **Basic-1gb** (1 GB RAM) or **Pro** for sustained multiplayer/gift traffic. (Avoid Free PostgreSQL for production — Free DBs expire after 30 days.)
3. Click **Create Database** and wait for status **Available**.
4. Copy the **Internal Database** host, port (`5432`), database name, username, and password from Render's **Info** tab. **Never commit credentials to Git or put them in `VITE_*` variables.**

---

## 2. Create a Managed Redis Instance (for Multi-Instance WebSocket Sync)

1. In **Render Dashboard → New + → Key Value (Redis)** (or use **Upstash Redis**).
2. Choose the **exact same region** as your backend Web Service.
3. Copy the **Internal Redis URL** (or Upstash REST URL + Token).

---

## 3. Configure Secure Environment Variables on Render Web Service

Go to **RIVO Backend Service → Environment → Add Environment Variable**:

```env
SQL_HOST=<internal-postgres-host>
SQL_PORT=5432
SQL_DB_NAME=<database-name>
SQL_USER=<database-user>
SQL_PASSWORD=<database-password>
SQL_SSL=true

REDIS_URL=<internal-redis-url>
# (or if using Upstash Redis:)
UPSTASH_REDIS_REST_URL=<upstash-rest-url>
UPSTASH_REDIS_REST_TOKEN=<upstash-rest-token>

# Existing secrets (keep unchanged):
AGORA_APP_ID=<your-agora-app-id>
AGORA_APP_CERTIFICATE=<your-agora-app-certificate>
SESSION_SIGNING_SECRET=<your-existing-secret>
```

> **Never expose `SQL_PASSWORD`, `REDIS_URL`, or `AGORA_APP_CERTIFICATE` in frontend code, logs, or API responses.**

---

## 4. Zero-Data-Loss Backup & Migration Procedure

Run these commands inside your **Render Backend Shell** (with `data/rivo-store.json` present on your Persistent Disk):

### Step A — Create & Verify Backup (+ Isolated Restore Test)
```bash
node scripts/db-backup-and-verify.mjs
```
Confirm the printed manifest shows:
- `"backupChecksumMatch": true`
- `"isolatedRestoreTestPassed": true`
- `"negativeWallets": 0`

Save a copy of the generated `data/backups/rivo-store-*.json` and `.manifest.json` offsite (secure encrypted storage).

### Step B — Dry-Run Validation (Zero DB Changes)
```bash
node scripts/migrate-json-to-postgres.mjs --dry-run --source data/backups/<your-backup-file>.json
```
Confirm `"valid": true` and exact expected user/wallet/coin/gift counts.

### Step C — Install PostgreSQL Driver (in Render runtime) & Apply Migration Transactionally
```bash
npm install pg
node scripts/migrate-json-to-postgres.mjs --apply --source data/backups/<your-backup-file>.json
```
What `--apply` guarantees:
- Wraps schema + data + reconciliation inside a **single `BEGIN ... COMMIT` transaction**.
- Checks `rivo_schema_migrations` so duplicate runs are safely skipped (`SKIPPED_ALREADY_APPLIED`).
- Preserves **all existing string IDs** (`Firebase UID`, `RV-100421`, gift IDs, order IDs, orphan wallet UIDs).
- Verifies exact `users`, `wallets`, `total_coins`, and `gifts` counts **before committing** — automatically rolls back on any discrepancy.

### Step D — Independent Post-Migration Parity Verification
```bash
node scripts/migrate-json-to-postgres.mjs --verify-only --source data/backups/<your-backup-file>.json
```
Confirm `"status": "VERIFIED_PARITY"` and `"negative_wallets": 0`.

---

## 5. Automated Backups & Rollback Plan

- **Render Automated Backups:** Enable **Daily Backups / Point-in-Time Recovery (PITR)** on your Render PostgreSQL plan.
- **Test Restoration Monthly:** Restore the latest backup into a temporary staging PostgreSQL database and run `--verify-only` against it.
- **Immediate Rollback:** Because `data/rivo-store.json` and its verified timestamped backup under `data/backups/` are **never deleted**, you can roll back cleanly at any time during transition by redeploying the previous commit/runtime pointing at the Persistent Disk store.

---

## 6. Post-Deployment Verification Checklist

1. `GET https://<your-render-domain>/api/health/live` → HTTP `200` `{"status":"alive"}`
2. `GET https://<your-render-domain>/api/ready` → HTTP `200` `{"ready":true}`
3. Sign in with an existing Google account (`RV-100421`, `RV-100422`) and verify exact coin balances match the backup manifest.
4. Open Admin Dashboard → verify all real registered users and wallet balances appear accurately.
5. Call `GET /api/admin/metrics` (authenticated as admin) → confirm `clusterBus` status, memory, CPU, and P95/P99 latency look healthy.
6. Test sending one small gift and verify: sender debited atomically, receiver/return reward accurate, balance never negative, duplicate retry with same `Idempotency-Key` does not double-charge.
7. Run two-device Android test for Agora voice rooms, game rooms, and live multiplayer sync.

---

## 7. Multi-Instance Scaling Note

Before scaling Render **Instances > 1**:
1. Complete full backend repository cutover from `server/store.ts` in-memory JSON reads/writes to PostgreSQL queries (`rivo_apply_wallet_delta` for all wallet mutations, `rivo_user_sessions` for single-device auth, `rivo_used_idempotency_keys` / `rivo_used_utrs` for replay protection).
2. Attach a live Redis Pub/Sub transport (`REDIS_URL` or Upstash Redis) to `clusterBus` in `server/clusterBus.ts` so WebSocket rooms, games, wallet updates, and presence broadcast across all instances without duplicate events.
3. Keep `server.ts` single-instance until step 1 & step 2 are active in production, otherwise separate instances would hold divergent in-memory JSON state.
