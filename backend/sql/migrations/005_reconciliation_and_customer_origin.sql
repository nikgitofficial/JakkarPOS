-- 1) Who added each customer (the van salesman, or the sub-admin). Existing customers stay NULL = "unknown".
ALTER TABLE customers ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES accounts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS customers_created_by_idx ON customers (owner_id, created_by);
-- "suki of": which vans sold to this customer
CREATE INDEX IF NOT EXISTS sales_customer_user_idx ON sales (customer_id, user_id) WHERE customer_id IS NOT NULL;

-- 2) Van reconciliation: count what is left in the van, unload it (return to warehouse) or keep it on the van.
CREATE TABLE IF NOT EXISTS reconciliation_counters (owner_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, last_no INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS reconciliations (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id          UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id           UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  number            TEXT NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('PENDING','COMPLETED','REJECTED','CANCELLED')),
  submitted_by_role TEXT NOT NULL CHECK (submitted_by_role IN ('USER','SUB_ADMIN')),
  note              TEXT,
  review_note       TEXT,
  created_by        UUID REFERENCES accounts(id) ON DELETE SET NULL,
  completed_by      UUID REFERENCES accounts(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at      TIMESTAMPTZ,
  UNIQUE (owner_id, number)
);
CREATE INDEX IF NOT EXISTS reconciliations_owner_time_idx ON reconciliations (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS reconciliations_user_time_idx ON reconciliations (user_id, created_at DESC);
-- a van can only have one count waiting for approval at a time
CREATE UNIQUE INDEX IF NOT EXISTS reconciliations_one_pending_idx ON reconciliations (user_id) WHERE status = 'PENDING';

CREATE TABLE IF NOT EXISTS reconciliation_lines (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reconciliation_id UUID NOT NULL REFERENCES reconciliations(id) ON DELETE CASCADE,
  item_id           UUID NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  name_snapshot     TEXT NOT NULL,
  pcs_per_box       INTEGER NOT NULL DEFAULT 1,
  expected_pcs      INTEGER NOT NULL CHECK (expected_pcs >= 0),   -- what the system said was in the van when the count was made
  counted_pcs       INTEGER NOT NULL CHECK (counted_pcs >= 0),    -- what was physically counted
  action            TEXT NOT NULL DEFAULT 'RETURN' CHECK (action IN ('RETURN','KEEP')),  -- RETURN = unload to warehouse, KEEP = stays on the van
  system_pcs        INTEGER,                                      -- van stock at the moment it was approved (set on completion)
  variance_pcs      INTEGER                                       -- counted - system at approval (negative = shortage); set on completion
);
CREATE INDEX IF NOT EXISTS reconciliation_lines_rec_idx ON reconciliation_lines (reconciliation_id);
