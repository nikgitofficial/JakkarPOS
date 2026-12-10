-- Stock on hand = the PHYSICAL count. A count overrides the system figure immediately (the difference is booked
-- as a shortage / overage ADJUSTMENT in the stock ledger), and every count is kept as history.

-- last physical count per van + item (stock on hand itself stays van_inventory.qty_pcs)
ALTER TABLE van_inventory ADD COLUMN IF NOT EXISTS counted_pcs INTEGER CHECK (counted_pcs >= 0);
ALTER TABLE van_inventory ADD COLUMN IF NOT EXISTS counted_at  TIMESTAMPTZ;
ALTER TABLE van_inventory ADD COLUMN IF NOT EXISTS counted_by  UUID REFERENCES accounts(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS stock_count_counters (owner_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, last_no INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS stock_counts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id        UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,   -- the van that was counted
  number          TEXT NOT NULL,
  counted_by_role TEXT NOT NULL CHECK (counted_by_role IN ('USER','SUB_ADMIN')),
  note            TEXT,
  created_by      UUID REFERENCES accounts(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_id, number)
);
CREATE INDEX IF NOT EXISTS stock_counts_owner_time_idx ON stock_counts (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS stock_counts_user_time_idx  ON stock_counts (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS stock_count_lines (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stock_count_id UUID NOT NULL REFERENCES stock_counts(id) ON DELETE CASCADE,
  item_id        UUID NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  name_snapshot  TEXT NOT NULL,
  pcs_per_box    INTEGER NOT NULL DEFAULT 1,
  system_pcs     INTEGER NOT NULL CHECK (system_pcs >= 0),    -- what the system said was on the van
  counted_pcs    INTEGER NOT NULL CHECK (counted_pcs >= 0),   -- what was physically counted = the new stock on hand
  variance_pcs   INTEGER NOT NULL                             -- counted - system (negative = shortage)
);
CREATE INDEX IF NOT EXISTS stock_count_lines_count_idx ON stock_count_lines (stock_count_id);
