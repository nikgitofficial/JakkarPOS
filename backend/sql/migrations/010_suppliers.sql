-- 010 — Suppliers: who the warehouse stock is bought from.
-- stock_receipts.supplier (text) stays as the name written on that delivery; supplier_id links it to the supplier list.

CREATE TABLE IF NOT EXISTS suppliers (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  contact_person TEXT,
  phone          TEXT,
  email          TEXT,
  address        TEXT,
  tin            TEXT,
  note           TEXT,
  is_active      BOOLEAN NOT NULL DEFAULT true,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS suppliers_owner_name_key ON suppliers (owner_id, lower(name));

ALTER TABLE stock_receipts ADD COLUMN IF NOT EXISTS supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS stock_receipts_supplier_idx ON stock_receipts (supplier_id) WHERE supplier_id IS NOT NULL;

-- Supplier names already typed on past deliveries become suppliers, and those deliveries are linked to them.
INSERT INTO suppliers (owner_id, name)
SELECT DISTINCT ON (owner_id, lower(btrim(supplier))) owner_id, btrim(supplier)
  FROM stock_receipts WHERE btrim(coalesce(supplier, '')) <> ''
 ORDER BY owner_id, lower(btrim(supplier)), created_at DESC
ON CONFLICT DO NOTHING;

UPDATE stock_receipts r SET supplier_id = s.id
  FROM suppliers s
 WHERE r.supplier_id IS NULL AND s.owner_id = r.owner_id AND lower(s.name) = lower(btrim(r.supplier));
