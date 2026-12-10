-- 002 — security hardening, BIR 2026 fields, performance indexes. Idempotent.

-- ── security: account lockout, session invalidation ──────────────────────────────────────────
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS failed_login_count INTEGER     NOT NULL DEFAULT 0;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS locked_until       TIMESTAMPTZ;
-- Access tokens issued before this instant are rejected (password change / reset / disable).
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS tokens_valid_after TIMESTAMPTZ;

-- Distinguishes a normal rotation (retry-safe for a few seconds) from a logout / mass revoke (never reusable).
ALTER TABLE refresh_tokens ADD COLUMN IF NOT EXISTS rotated_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS refresh_tokens_expiry_idx ON refresh_tokens (expires_at);

-- ── BIR 2026: electronic invoicing (RMC 98-2026) — Permit to Issue e-Invoice + EIS certification ──
ALTER TABLE tax_profiles ADD COLUMN IF NOT EXISTS pti_no        TEXT;   -- Permit to Issue (PTI) Electronic Invoice
ALTER TABLE tax_profiles ADD COLUMN IF NOT EXISTS pti_date      DATE;
ALTER TABLE tax_profiles ADD COLUMN IF NOT EXISTS eis_cert_no   TEXT;   -- EIS (Electronic Invoicing / Sales Reporting) certification
ALTER TABLE tax_profiles ADD COLUMN IF NOT EXISTS eis_cert_date DATE;

-- ── performance: reporting & list queries ────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS sales_owner_status_time_idx ON sales (owner_id, status, sold_at DESC);
CREATE INDEX IF NOT EXISTS sales_user_status_time_idx  ON sales (user_id, status, sold_at DESC);
CREATE INDEX IF NOT EXISTS sales_customer_idx          ON sales (customer_id) WHERE customer_id IS NOT NULL;
-- the stock ledger is read-only after insert: a covering index lets the inventory reconciliation run index-only
CREATE INDEX IF NOT EXISTS stock_movements_cover_idx   ON stock_movements (user_id, created_at) INCLUDE (item_id, delta_pcs, reason);
CREATE INDEX IF NOT EXISTS accounts_parent_role_idx    ON accounts (parent_id, role, approval_status);
CREATE INDEX IF NOT EXISTS audit_logs_target_idx       ON audit_logs (target_id, created_at DESC);
CREATE INDEX IF NOT EXISTS location_pings_time_idx     ON location_pings (created_at);       -- retention purge
CREATE INDEX IF NOT EXISTS credit_entries_sale_idx     ON credit_entries (sale_id) WHERE sale_id IS NOT NULL;

-- ── fast "contains" search (ILIKE '%term%'): trigram indexes, only when the extension is available ──
DO $$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_trgm;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pg_trgm not available (%): search stays on sequential scans', SQLERRM;
  END;
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    CREATE INDEX IF NOT EXISTS items_name_trgm      ON items     USING gin (name gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS customers_name_trgm  ON customers USING gin (name gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS accounts_name_trgm   ON accounts  USING gin (name gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS accounts_email_trgm  ON accounts  USING gin (email gin_trgm_ops);
  END IF;
END $$;
