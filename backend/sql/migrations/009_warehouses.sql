-- 009 — Warehouses: where van stock comes from and where it goes back to.
--  * Each sub-admin has one or more warehouses; exactly one may be the default.
--  * warehouse_inventory = stock on hand per warehouse + item (never negative).
--  * warehouse_movements = the warehouse's immutable ledger (received, loaded to van, unloaded from van, transfer, count).
--  * stock_movements.warehouse_id + picklists.warehouse_id + reconciliations.warehouse_id say which warehouse a van
--    load / unload came from or went to.

CREATE TABLE IF NOT EXISTS warehouses (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  code        TEXT,
  name        TEXT NOT NULL,
  address     TEXT,
  is_default  BOOLEAN NOT NULL DEFAULT false,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS warehouses_owner_name_key ON warehouses (owner_id, lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS warehouses_owner_code_key ON warehouses (owner_id, lower(code)) WHERE code IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS warehouses_one_default ON warehouses (owner_id) WHERE is_default;

CREATE TABLE IF NOT EXISTS warehouse_inventory (
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  item_id      UUID NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  qty_pcs      INTEGER NOT NULL DEFAULT 0 CHECK (qty_pcs >= 0),
  counted_pcs  INTEGER CHECK (counted_pcs >= 0),
  counted_at   TIMESTAMPTZ,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (warehouse_id, item_id)
);
CREATE INDEX IF NOT EXISTS warehouse_inventory_item_idx ON warehouse_inventory (item_id);

-- RECEIVE         stock delivered into the warehouse (stock receipt RR-…)
-- LOAD_TO_VAN     taken out to load a van (picklist PL-…)
-- UNLOAD_FROM_VAN put back from a van (return picklist RT-… or reconciliation RC-…)
-- TRANSFER_OUT / TRANSFER_IN  moved between two warehouses (TR-…)
-- ADJUSTMENT      physical count / correction (WC-…)
CREATE TABLE IF NOT EXISTS warehouse_movements (
  id           BIGSERIAL PRIMARY KEY,
  owner_id     UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  item_id      UUID NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  delta_pcs    INTEGER NOT NULL CHECK (delta_pcs <> 0),
  reason       TEXT NOT NULL CHECK (reason IN ('RECEIVE','LOAD_TO_VAN','UNLOAD_FROM_VAN','TRANSFER_OUT','TRANSFER_IN','ADJUSTMENT')),
  van_user_id  UUID REFERENCES accounts(id) ON DELETE SET NULL,   -- the van it went to / came from
  other_warehouse_id UUID REFERENCES warehouses(id) ON DELETE SET NULL, -- the other side of a transfer
  ref_id       UUID,
  ref_label    TEXT,       -- PL-000012, RT-000003, RC-000007, RR-000001, TR-000002, WC-000004
  note         TEXT,
  created_by   UUID REFERENCES accounts(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS warehouse_movements_owner_time_idx ON warehouse_movements (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS warehouse_movements_wh_item_idx    ON warehouse_movements (warehouse_id, item_id, created_at);
CREATE INDEX IF NOT EXISTS warehouse_movements_van_idx        ON warehouse_movements (van_user_id, created_at DESC) WHERE van_user_id IS NOT NULL;

-- document numbers per sub-admin: RR (receipt), TR (transfer), WC (warehouse count)
CREATE TABLE IF NOT EXISTS warehouse_doc_counters (
  owner_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind     TEXT NOT NULL,
  last_no  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_id, kind)
);

-- Stock receipts: one delivery into a warehouse (supplier, DR / PO number), with its lines.
CREATE TABLE IF NOT EXISTS stock_receipts (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  number       TEXT NOT NULL,
  supplier     TEXT,
  reference    TEXT,
  note         TEXT,
  created_by   UUID REFERENCES accounts(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_id, number)
);
CREATE INDEX IF NOT EXISTS stock_receipts_owner_time_idx ON stock_receipts (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS stock_receipt_lines (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id      UUID NOT NULL REFERENCES stock_receipts(id) ON DELETE CASCADE,
  item_id         UUID NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  name_snapshot   TEXT NOT NULL,
  boxes           INTEGER NOT NULL DEFAULT 0 CHECK (boxes >= 0),
  pcs             INTEGER NOT NULL DEFAULT 0 CHECK (pcs >= 0),
  pcs_per_box     INTEGER NOT NULL DEFAULT 1,
  qty_pcs         INTEGER NOT NULL CHECK (qty_pcs > 0),
  unit_cost_cents INTEGER CHECK (unit_cost_cents >= 0)   -- per piece, optional
);
CREATE INDEX IF NOT EXISTS stock_receipt_lines_receipt_idx ON stock_receipt_lines (receipt_id);

-- Which warehouse a van movement came from / went to.
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS warehouse_id UUID REFERENCES warehouses(id) ON DELETE SET NULL;
ALTER TABLE picklists       ADD COLUMN IF NOT EXISTS warehouse_id UUID REFERENCES warehouses(id) ON DELETE RESTRICT;
ALTER TABLE reconciliations ADD COLUMN IF NOT EXISTS warehouse_id UUID REFERENCES warehouses(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS picklists_warehouse_idx ON picklists (warehouse_id) WHERE warehouse_id IS NOT NULL;

-- Every existing sub-admin gets a default "Main Warehouse" (empty: receive your opening stock into it).
INSERT INTO warehouses (owner_id, code, name, is_default)
SELECT a.id, 'MAIN', 'Main Warehouse', true FROM accounts a
 WHERE a.role = 'SUB_ADMIN' AND NOT EXISTS (SELECT 1 FROM warehouses w WHERE w.owner_id = a.id);

-- Picklists that have not moved stock yet will load from the default warehouse.
-- Picklists already loaded / returned stay without a warehouse: they happened before warehouses were tracked.
UPDATE picklists p SET warehouse_id = w.id
  FROM warehouses w
 WHERE w.owner_id = p.owner_id AND w.is_default AND p.warehouse_id IS NULL AND p.status IN ('DRAFT','FOR_DELIVERY');
