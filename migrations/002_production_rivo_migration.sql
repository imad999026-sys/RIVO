-- =============================================================================
-- RIVO Production PostgreSQL Migration Schema (Migration 002)
-- Compatible with PostgreSQL 15+ (Render Managed PostgreSQL, RDS, Cloud SQL)
-- Additive & idempotent: safe to re-run without dropping or resetting data.
-- Preserves ALL existing RIVO string IDs (Firebase UIDs, RV-100421, gift_*, ord_*).
-- =============================================================================

-- 1. Migration Tracking (prevents duplicate migrations)
CREATE TABLE IF NOT EXISTS rivo_schema_migrations (
  migration_id VARCHAR(128) PRIMARY KEY,
  source_sha256 VARCHAR(64) NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  record_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  total_wallet_coins BIGINT NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT ''
);

-- 2. Monotonic ID Sequences (preserves rivoIdSequence & permanentRoomSequence)
CREATE TABLE IF NOT EXISTS rivo_sequences (
  name VARCHAR(64) PRIMARY KEY,
  next_value BIGINT NOT NULL CHECK (next_value >= 1),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Core Users (preserves exact Firebase UID & RIVO ID)
CREATE TABLE IF NOT EXISTS rivo_users (
  uid VARCHAR(128) PRIMARY KEY,
  rivo_id VARCHAR(32) NOT NULL UNIQUE,
  email VARCHAR(254) NOT NULL,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  username VARCHAR(64) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'BANNED', 'DELETED')),
  admin_role VARCHAR(32),
  vip_level INTEGER NOT NULL DEFAULT 0 CHECK (vip_level BETWEEN 0 AND 15),
  user_level INTEGER NOT NULL DEFAULT 1 CHECK (user_level >= 1),
  charm_points BIGINT NOT NULL DEFAULT 0 CHECK (charm_points >= 0),
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rivo_users_email_lower ON rivo_users (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_rivo_users_status_created ON rivo_users (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rivo_users_charm_desc ON rivo_users (charm_points DESC);
CREATE INDEX IF NOT EXISTS idx_rivo_users_vip_desc ON rivo_users (vip_level DESC, user_level DESC);

-- 4. Wallets (STRICT non-negative constraint + optimistic version lock)
-- Note: Orphaned legacy wallet UIDs are preserved here without FK failure so zero coins are ever lost.
CREATE TABLE IF NOT EXISTS rivo_wallets (
  uid VARCHAR(128) PRIMARY KEY,
  balance BIGINT NOT NULL DEFAULT 0 CHECK (balance >= 0),
  total_recharged BIGINT NOT NULL DEFAULT 0 CHECK (total_recharged >= 0),
  total_spent BIGINT NOT NULL DEFAULT 0 CHECK (total_spent >= 0),
  version BIGINT NOT NULL DEFAULT 1,
  is_orphan BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Wallet Transactions (immutable history)
CREATE TABLE IF NOT EXISTS rivo_wallet_transactions (
  id VARCHAR(128) PRIMARY KEY,
  uid VARCHAR(128) NOT NULL,
  tx_type VARCHAR(64) NOT NULL,
  amount BIGINT NOT NULL,
  balance_before BIGINT,
  balance_after BIGINT,
  idempotency_key VARCHAR(160) UNIQUE,
  reference_id VARCHAR(160),
  description TEXT NOT NULL DEFAULT '',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rivo_wtx_uid_created ON rivo_wallet_transactions (uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rivo_wtx_ref ON rivo_wallet_transactions (reference_id) WHERE reference_id IS NOT NULL;

-- 6. Immutable Double-Entry Coin Ledger
CREATE TABLE IF NOT EXISTS rivo_coin_ledger (
  id VARCHAR(128) PRIMARY KEY,
  user_id VARCHAR(128) NOT NULL,
  entry_type VARCHAR(64) NOT NULL,
  delta BIGINT NOT NULL,
  balance_before BIGINT NOT NULL CHECK (balance_before >= 0),
  balance_after BIGINT NOT NULL CHECK (balance_after >= 0),
  reference_id VARCHAR(160),
  idempotency_key VARCHAR(160) UNIQUE,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rivo_ledger_user_created ON rivo_coin_ledger (user_id, created_at DESC);

-- 7. Idempotency Keys & Used UTR Replay Protection (shared across ALL instances)
CREATE TABLE IF NOT EXISTS rivo_used_idempotency_keys (
  idem_key VARCHAR(192) PRIMARY KEY,
  result_id VARCHAR(192) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rivo_used_utrs (
  normalized_utr VARCHAR(96) PRIMARY KEY,
  payment_request_id VARCHAR(160) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Gift Catalog (preserves exact gift IDs, prices, categories, images)
CREATE TABLE IF NOT EXISTS rivo_gifts (
  id VARCHAR(128) PRIMARY KEY,
  name VARCHAR(128) NOT NULL,
  price BIGINT NOT NULL CHECK (price >= 0),
  category VARCHAR(64) NOT NULL DEFAULT 'Classic',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rivo_gifts_active_cat ON rivo_gifts (is_active, category, price ASC);

-- 9. Gift Transactions
CREATE TABLE IF NOT EXISTS rivo_gift_transactions (
  id VARCHAR(128) PRIMARY KEY,
  gift_id VARCHAR(128) NOT NULL,
  sender_uid VARCHAR(128) NOT NULL,
  receiver_uid VARCHAR(128) NOT NULL,
  room_id VARCHAR(128),
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  total_coins BIGINT NOT NULL CHECK (total_coins >= 0),
  charm_awarded BIGINT NOT NULL DEFAULT 0 CHECK (charm_awarded >= 0),
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rivo_gtx_sender ON rivo_gift_transactions (sender_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rivo_gtx_receiver ON rivo_gift_transactions (receiver_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rivo_gtx_room ON rivo_gift_transactions (room_id, created_at DESC) WHERE room_id IS NOT NULL;

-- 10. Voice Rooms (shared across instances)
CREATE TABLE IF NOT EXISTS rivo_rooms (
  id VARCHAR(128) PRIMARY KEY,
  owner_uid VARCHAR(128) NOT NULL,
  room_type VARCHAR(32) NOT NULL DEFAULT 'NORMAL',
  status VARCHAR(24) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED', 'SUSPENDED')),
  title VARCHAR(160) NOT NULL DEFAULT '',
  room_level INTEGER NOT NULL DEFAULT 1,
  room_xp BIGINT NOT NULL DEFAULT 0,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rivo_rooms_status_type ON rivo_rooms (status, room_type, room_level DESC);
CREATE INDEX IF NOT EXISTS idx_rivo_rooms_owner ON rivo_rooms (owner_uid);

-- 11. Active Single-Device Sessions (shared across ALL Render instances)
CREATE TABLE IF NOT EXISTS rivo_user_sessions (
  uid VARCHAR(128) PRIMARY KEY,
  active_session_id VARCHAR(160) NOT NULL,
  active_device_id VARCHAR(160) NOT NULL,
  revoked_before_token_iat_sec BIGINT NOT NULL DEFAULT 0,
  last_active_at_ms BIGINT NOT NULL DEFAULT 0,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rivo_sessions_active ON rivo_user_sessions (active_session_id);

-- 12. Orders, Payments & VIP Subscriptions
CREATE TABLE IF NOT EXISTS rivo_unified_orders (
  id VARCHAR(128) PRIMARY KEY,
  uid VARCHAR(128) NOT NULL,
  order_type VARCHAR(32) NOT NULL,
  status VARCHAR(32) NOT NULL,
  amount_inr INTEGER NOT NULL DEFAULT 0,
  total_coins BIGINT NOT NULL DEFAULT 0,
  utr VARCHAR(96),
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rivo_orders_uid_created ON rivo_unified_orders (uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rivo_orders_status ON rivo_unified_orders (status, created_at DESC);

CREATE TABLE IF NOT EXISTS rivo_vip_subscriptions (
  id VARCHAR(128) PRIMARY KEY,
  uid VARCHAR(128) NOT NULL,
  status VARCHAR(24) NOT NULL,
  vip_level INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rivo_vip_sub_uid_status ON rivo_vip_subscriptions (uid, status);

-- 13. Games & Match History
CREATE TABLE IF NOT EXISTS rivo_game_matches (
  id VARCHAR(128) PRIMARY KEY,
  game_id VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'FINISHED',
  winner_uid VARCHAR(128),
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rivo_games_game_created ON rivo_game_matches (game_id, created_at DESC);

-- 14. Official Messages, Audit Logs & Progression Ledgers
CREATE TABLE IF NOT EXISTS rivo_official_messages (
  id VARCHAR(128) PRIMARY KEY,
  user_id VARCHAR(128) NOT NULL,
  category VARCHAR(48) NOT NULL DEFAULT 'SYSTEM',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rivo_offmsg_user_read ON rivo_official_messages (user_id, is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS rivo_audit_logs (
  id VARCHAR(128) PRIMARY KEY,
  actor_uid VARCHAR(128),
  actor_role VARCHAR(48),
  action VARCHAR(96) NOT NULL,
  target_type VARCHAR(48),
  target_id VARCHAR(160),
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rivo_audit_created ON rivo_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rivo_audit_action ON rivo_audit_logs (action, created_at DESC);

CREATE TABLE IF NOT EXISTS rivo_progression_events (
  id VARCHAR(128) PRIMARY KEY,
  stream VARCHAR(32) NOT NULL CHECK (stream IN ('CHARM', 'VIP_POINTS', 'USER_LEVEL', 'LEVEL_LEDGER', 'ROOM_EXP', 'GUARD_LEDGER')),
  uid VARCHAR(128) NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rivo_prog_stream_uid ON rivo_progression_events (stream, uid, created_at DESC);

-- 15. Generic Zero-Loss Store Collection Snapshots (preserves all remaining 93 top-level JSON keys intact)
CREATE TABLE IF NOT EXISTS rivo_store_collections (
  collection_key VARCHAR(96) PRIMARY KEY,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  item_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. Atomic Concurrency-Safe Wallet Mutation Function (Row-Lock + Idempotency + Ledger)
-- Prevents negative balances and duplicate charges/credits across multiple Render instances!
CREATE OR REPLACE FUNCTION rivo_apply_wallet_delta(
  p_uid VARCHAR,
  p_delta BIGINT,
  p_entry_type VARCHAR,
  p_idempotency_key VARCHAR,
  p_reference_id VARCHAR DEFAULT NULL,
  p_description TEXT DEFAULT ''
) RETURNS TABLE(
  applied BOOLEAN,
  balance_before BIGINT,
  balance_after BIGINT,
  ledger_id VARCHAR
) AS $$
DECLARE
  v_existing_key VARCHAR;
  v_wallet rivo_wallets%ROWTYPE;
  v_after BIGINT;
  v_ledger_id VARCHAR;
BEGIN
  IF p_idempotency_key IS NOT NULL AND p_idempotency_key <> '' THEN
    SELECT id INTO v_existing_key
    FROM rivo_coin_ledger
    WHERE idempotency_key = p_idempotency_key;

    IF FOUND THEN
      SELECT balance INTO v_after FROM rivo_wallets WHERE uid = p_uid;
      RETURN QUERY SELECT FALSE, COALESCE(v_after, 0), COALESCE(v_after, 0), v_existing_key;
      RETURN;
    END IF;
  END IF;

  INSERT INTO rivo_wallets (uid, balance, total_recharged, total_spent)
  VALUES (p_uid, 0, 0, 0)
  ON CONFLICT (uid) DO NOTHING;

  SELECT * INTO v_wallet
  FROM rivo_wallets
  WHERE uid = p_uid
  FOR UPDATE;

  v_after := v_wallet.balance + p_delta;
  IF v_after < 0 THEN
    RAISE EXCEPTION 'INSUFFICIENT_BALANCE: uid=% current=% delta=%', p_uid, v_wallet.balance, p_delta;
  END IF;

  UPDATE rivo_wallets
  SET balance = v_after,
      total_recharged = total_recharged + CASE WHEN p_delta > 0 AND p_entry_type IN ('RECHARGE', 'TOPUP', 'ORDER_APPROVED') THEN p_delta ELSE 0 END,
      total_spent = total_spent + CASE WHEN p_delta < 0 THEN ABS(p_delta) ELSE 0 END,
      version = version + 1,
      updated_at = NOW()
  WHERE uid = p_uid;

  v_ledger_id := 'ldg_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 24);
  BEGIN
    INSERT INTO rivo_coin_ledger (
      id, user_id, entry_type, delta, balance_before, balance_after, reference_id, idempotency_key, data
    ) VALUES (
      v_ledger_id,
      p_uid,
      p_entry_type,
      p_delta,
      v_wallet.balance,
      v_after,
      p_reference_id,
      NULLIF(p_idempotency_key, ''),
      jsonb_build_object('description', COALESCE(p_description, ''))
    );
  EXCEPTION WHEN unique_violation THEN
    -- Concurrent request with the same idempotency_key won the race; roll back balance update by raising to savepoint
    SELECT id INTO v_existing_key
    FROM rivo_coin_ledger
    WHERE idempotency_key = p_idempotency_key;
    UPDATE rivo_wallets
    SET balance = v_wallet.balance,
        total_recharged = v_wallet.total_recharged,
        total_spent = v_wallet.total_spent,
        version = v_wallet.version,
        updated_at = v_wallet.updated_at
    WHERE uid = p_uid;
    RETURN QUERY SELECT FALSE, v_wallet.balance, v_wallet.balance, v_existing_key;
    RETURN;
  END;

  RETURN QUERY SELECT TRUE, v_wallet.balance, v_after, v_ledger_id;
END;
$$ LANGUAGE plpgsql;

-- 17. Atomic Cross-Instance Idempotency Key Claim
CREATE OR REPLACE FUNCTION rivo_claim_idempotency_key(
  p_idem_key VARCHAR,
  p_result_id VARCHAR
) RETURNS TABLE(
  claimed BOOLEAN,
  result_id VARCHAR
) AS $$
DECLARE
  v_existing VARCHAR;
BEGIN
  INSERT INTO rivo_used_idempotency_keys (idem_key, result_id)
  VALUES (p_idem_key, p_result_id)
  ON CONFLICT (idem_key) DO NOTHING;

  IF FOUND THEN
    RETURN QUERY SELECT TRUE, p_result_id;
    RETURN;
  END IF;

  SELECT k.result_id INTO v_existing
  FROM rivo_used_idempotency_keys k
  WHERE k.idem_key = p_idem_key;

  RETURN QUERY SELECT FALSE, COALESCE(v_existing, '');
END;
$$ LANGUAGE plpgsql;

-- 18. Atomic Cross-Instance UTR Replay Protection Claim
CREATE OR REPLACE FUNCTION rivo_claim_utr(
  p_normalized_utr VARCHAR,
  p_payment_request_id VARCHAR
) RETURNS TABLE(
  claimed BOOLEAN,
  payment_request_id VARCHAR
) AS $$
DECLARE
  v_existing VARCHAR;
BEGIN
  INSERT INTO rivo_used_utrs (normalized_utr, payment_request_id)
  VALUES (p_normalized_utr, p_payment_request_id)
  ON CONFLICT (normalized_utr) DO NOTHING;

  IF FOUND THEN
    RETURN QUERY SELECT TRUE, p_payment_request_id;
    RETURN;
  END IF;

  SELECT u.payment_request_id INTO v_existing
  FROM rivo_used_utrs u
  WHERE u.normalized_utr = p_normalized_utr;

  RETURN QUERY SELECT FALSE, COALESCE(v_existing, '');
END;
$$ LANGUAGE plpgsql;
