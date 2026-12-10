-- 007 — Remittance: the money side of a van reconciliation.
-- Every sale / utang collection is remitted at most once: it is tagged with the reconciliation that covers it.
ALTER TABLE sales          ADD COLUMN IF NOT EXISTS reconciliation_id UUID REFERENCES reconciliations(id) ON DELETE SET NULL;
ALTER TABLE sales          ADD COLUMN IF NOT EXISTS remit_exempt BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE credit_entries ADD COLUMN IF NOT EXISTS reconciliation_id UUID REFERENCES reconciliations(id) ON DELETE SET NULL;
ALTER TABLE credit_entries ADD COLUMN IF NOT EXISTS remit_exempt BOOLEAN NOT NULL DEFAULT false;

-- Money taken before today (Philippine time) is treated as already settled, so the first remittance is not months long.
UPDATE sales          SET remit_exempt = true WHERE created_at < date_trunc('day', now() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila';
UPDATE credit_entries SET remit_exempt = true WHERE created_at < date_trunc('day', now() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila';

CREATE INDEX IF NOT EXISTS sales_unremitted_idx  ON sales (user_id) WHERE reconciliation_id IS NULL AND NOT remit_exempt;
CREATE INDEX IF NOT EXISTS sales_recon_idx       ON sales (reconciliation_id) WHERE reconciliation_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS credit_unremitted_idx ON credit_entries (created_by) WHERE reconciliation_id IS NULL AND NOT remit_exempt AND type = 'PAYMENT';
CREATE INDEX IF NOT EXISTS credit_recon_idx      ON credit_entries (reconciliation_id) WHERE reconciliation_id IS NOT NULL;

ALTER TABLE reconciliations ADD COLUMN IF NOT EXISTS has_remittance      BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE reconciliations ADD COLUMN IF NOT EXISTS expected_cash_cents BIGINT;   -- cash sales + cash utang collections
ALTER TABLE reconciliations ADD COLUMN IF NOT EXISTS declared_cash_cents BIGINT;   -- what the salesman says he hands over
ALTER TABLE reconciliations ADD COLUMN IF NOT EXISTS received_cash_cents BIGINT;   -- what the sub-admin actually received
ALTER TABLE reconciliations ADD COLUMN IF NOT EXISTS remit_summary       JSONB;    -- frozen at the time of remittance

-- the van's selling price when counted, so the value of the stock left (and of shortages) never changes afterwards
ALTER TABLE reconciliation_lines ADD COLUMN IF NOT EXISTS price_cents     INTEGER;
ALTER TABLE reconciliation_lines ADD COLUMN IF NOT EXISTS box_price_cents INTEGER;
