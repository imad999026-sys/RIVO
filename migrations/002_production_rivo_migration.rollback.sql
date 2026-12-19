-- =============================================================================
-- RIVO Production PostgreSQL Rollback Script (Migration 002)
-- SAFETY GUARD: Will NOT execute unless explicitly confirmed in the session:
--   SET app.confirm_rivo_rollback = 'YES';
-- NEVER deletes data/rivo-store.json or any verified JSON backups on disk.
-- =============================================================================

DO $$
BEGIN
  IF COALESCE(current_setting('app.confirm_rivo_rollback', true), '') <> 'YES' THEN
    RAISE EXCEPTION
      'ROLLBACK ABORTED FOR SAFETY: Run SET app.confirm_rivo_rollback = ''YES''; after confirming a verified backup exists before executing this script.';
  END IF;
END;
$$;

BEGIN;

DROP FUNCTION IF EXISTS rivo_claim_utr(VARCHAR, VARCHAR);
DROP FUNCTION IF EXISTS rivo_claim_idempotency_key(VARCHAR, VARCHAR);
DROP FUNCTION IF EXISTS rivo_apply_wallet_delta(VARCHAR, BIGINT, VARCHAR, VARCHAR, VARCHAR, TEXT);

-- Remove migration 002 marker so a subsequent clean re-apply can proceed after restoration
DELETE FROM rivo_schema_migrations WHERE migration_id = '002_rivo_json_to_postgres_v1';

-- Tables are preserved by default to prevent accidental loss of live wallet/transaction records.
-- Only uncomment the DROP TABLE statements below when rolling back an empty/staging database
-- after exporting a verified backup.
-- DROP TABLE IF EXISTS rivo_store_collections;
-- DROP TABLE IF EXISTS rivo_progression_events;
-- DROP TABLE IF EXISTS rivo_audit_logs;
-- DROP TABLE IF EXISTS rivo_official_messages;
-- DROP TABLE IF EXISTS rivo_game_matches;
-- DROP TABLE IF EXISTS rivo_vip_subscriptions;
-- DROP TABLE IF EXISTS rivo_unified_orders;
-- DROP TABLE IF EXISTS rivo_user_sessions;
-- DROP TABLE IF EXISTS rivo_rooms;
-- DROP TABLE IF EXISTS rivo_gift_transactions;
-- DROP TABLE IF EXISTS rivo_gifts;
-- DROP TABLE IF EXISTS rivo_used_utrs;
-- DROP TABLE IF EXISTS rivo_used_idempotency_keys;
-- DROP TABLE IF EXISTS rivo_coin_ledger;
-- DROP TABLE IF EXISTS rivo_wallet_transactions;
-- DROP TABLE IF EXISTS rivo_wallets;
-- DROP TABLE IF EXISTS rivo_users;
-- DROP TABLE IF EXISTS rivo_sequences;

COMMIT;
