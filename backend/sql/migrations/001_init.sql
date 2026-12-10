-- RouteVan POS schema. Idempotent: safe to re-run (npm run db:migrate).
-- Money is ALWAYS integer centavos. Stock is ALWAYS integer pieces (boxes are converted using items.pcs_per_box).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ───────────────────────── accounts ─────────────────────────
-- One table for the three kinds of people:
--   SUPER_ADMIN  platform owner (web app #1)
--   SUB_ADMIN    distributor / owner of vans (web app #2) – needs super-admin approval
--   USER         mobile POS user = a route van salesman  – needs super-admin approval + subscription
CREATE TABLE IF NOT EXISTS accounts (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role                    TEXT NOT NULL CHECK (role IN ('SUPER_ADMIN','SUB_ADMIN','USER')),
  email                   TEXT NOT NULL,
  password_hash           TEXT NOT NULL,
  name                    TEXT NOT NULL,
  phone                   TEXT,
  address                 TEXT,
  business_name           TEXT,                     -- sub-admins
  invite_code             TEXT,                     -- sub-admins: short code a self-registering USER can enter
  parent_id               UUID REFERENCES accounts(id) ON DELETE RESTRICT, -- USER → owning SUB_ADMIN (nullable until assigned)
  created_by              UUID REFERENCES accounts(id) ON DELETE SET NULL, -- NULL = self-registered

  approval_status         TEXT NOT NULL DEFAULT 'PENDING' CHECK (approval_status IN ('PENDING','APPROVED','REJECTED')),
  approved_at             TIMESTAMPTZ,
  approved_by             UUID REFERENCES accounts(id) ON DELETE SET NULL,
  rejection_reason        TEXT,
  access_status           TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (access_status IN ('ACTIVE','DISABLED','REVOKED')),

  -- subscription (USER only). requested_plan = what the sub-admin / user asked for, granted on approval.
  requested_plan          TEXT CHECK (requested_plan IN ('MONTHLY','YEARLY')),
  plan                    TEXT CHECK (plan IN ('MONTHLY','YEARLY')),
  subscription_started_at TIMESTAMPTZ,
  subscription_ends_at    TIMESTAMPTZ,

  last_login_at           TIMESTAMPTZ,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS accounts_email_key ON accounts (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS accounts_invite_code_key ON accounts (invite_code) WHERE invite_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS accounts_role_approval_idx ON accounts (role, approval_status);
CREATE INDEX IF NOT EXISTS accounts_parent_idx ON accounts (parent_id);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  app         TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS refresh_tokens_account_idx ON refresh_tokens (account_id);

-- ───────────────────────── van profile (the mobile user's van) ─────────────────────────
CREATE TABLE IF NOT EXISTS price_lists (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  is_default  BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_id, name)
);

CREATE TABLE IF NOT EXISTS van_profiles (
  account_id      UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  van_number      TEXT,
  plate_number    TEXT,
  salesman_name   TEXT,          -- route / van salesman (the mobile user)
  driver_name     TEXT,
  helper_name     TEXT,
  route           TEXT,
  price_list_id   UUID REFERENCES price_lists(id) ON DELETE SET NULL,
  invoice_prefix  TEXT NOT NULL DEFAULT 'SI',
  invoice_seq     INTEGER NOT NULL DEFAULT 0   -- last used sales-invoice number for this van
);

-- ───────────────────────── tax profile (BIR) – one per sub-admin ─────────────────────────
CREATE TABLE IF NOT EXISTS tax_profiles (
  owner_id           UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  registered_name    TEXT,
  trade_name         TEXT,
  tin                TEXT,
  branch_code        TEXT NOT NULL DEFAULT '000',
  registered_address TEXT,
  tax_type           TEXT NOT NULL DEFAULT 'NON_VAT' CHECK (tax_type IN ('VAT','NON_VAT')),
  vat_rate_bps       INTEGER NOT NULL DEFAULT 1200 CHECK (vat_rate_bps BETWEEN 0 AND 5000),
  pct_tax_rate_bps   INTEGER NOT NULL DEFAULT 300  CHECK (pct_tax_rate_bps BETWEEN 0 AND 5000),
  atp_no             TEXT,    -- BIR Authority to Print
  atp_date           DATE,
  ptu_no             TEXT,    -- BIR Permit to Use (POS)
  accreditation_no   TEXT,
  invoice_footer     TEXT,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ───────────────────────── catalog ─────────────────────────
CREATE TABLE IF NOT EXISTS items (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id            UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name                TEXT NOT NULL,
  sku                 TEXT,
  barcode             TEXT,
  category            TEXT,
  unit                TEXT NOT NULL DEFAULT 'pc',
  pcs_per_box         INTEGER NOT NULL DEFAULT 1 CHECK (pcs_per_box >= 1),
  price_cents         INTEGER NOT NULL CHECK (price_cents >= 0),   -- per piece, VAT-inclusive
  box_price_cents     INTEGER CHECK (box_price_cents >= 0),        -- per box; NULL = price × pcs_per_box
  cost_cents          INTEGER NOT NULL DEFAULT 0 CHECK (cost_cents >= 0),  -- per piece
  vat_category        TEXT NOT NULL DEFAULT 'VATABLE' CHECK (vat_category IN ('VATABLE','VAT_EXEMPT','ZERO_RATED')),
  low_stock_threshold INTEGER NOT NULL DEFAULT 0,
  is_active           BOOLEAN NOT NULL DEFAULT true,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS items_owner_barcode_key ON items (owner_id, barcode) WHERE barcode IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS items_owner_sku_key ON items (owner_id, sku) WHERE sku IS NOT NULL;
CREATE INDEX IF NOT EXISTS items_owner_name_idx ON items (owner_id, is_active, name);

CREATE TABLE IF NOT EXISTS price_list_items (
  price_list_id   UUID NOT NULL REFERENCES price_lists(id) ON DELETE CASCADE,
  item_id         UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  price_cents     INTEGER NOT NULL CHECK (price_cents >= 0),
  box_price_cents INTEGER CHECK (box_price_cents >= 0),
  PRIMARY KEY (price_list_id, item_id)
);

-- ───────────────────────── van inventory + ledger ─────────────────────────
CREATE TABLE IF NOT EXISTS van_inventory (
  user_id    UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  item_id    UUID NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  qty_pcs    INTEGER NOT NULL DEFAULT 0 CHECK (qty_pcs >= 0),   -- the DB itself refuses negative stock
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, item_id)
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id         BIGSERIAL PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  item_id    UUID NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  delta_pcs  INTEGER NOT NULL,
  reason     TEXT NOT NULL CHECK (reason IN ('PICKLIST','RETURN','SALE','VOID','ADJUSTMENT')),
  ref_id     UUID,
  note       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_movements_user_time_idx ON stock_movements (user_id, created_at);
CREATE INDEX IF NOT EXISTS stock_movements_user_item_idx ON stock_movements (user_id, item_id, created_at);

-- ───────────────────────── picklists ─────────────────────────
CREATE TABLE IF NOT EXISTS picklist_counters (owner_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, last_no INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS picklists (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  number      TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'LOAD' CHECK (kind IN ('LOAD','RETURN')),   -- LOAD = into the van, RETURN = unload back to the warehouse
  status      TEXT NOT NULL DEFAULT 'ISSUED' CHECK (status IN ('DRAFT','ISSUED','CANCELLED')),
  note        TEXT,
  created_by  UUID REFERENCES accounts(id) ON DELETE SET NULL,
  issued_at   TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_id, number)
);
CREATE INDEX IF NOT EXISTS picklists_owner_time_idx ON picklists (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS picklists_user_idx ON picklists (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS picklist_lines (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  picklist_id   UUID NOT NULL REFERENCES picklists(id) ON DELETE CASCADE,
  item_id       UUID NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  name_snapshot TEXT NOT NULL,
  boxes         INTEGER NOT NULL DEFAULT 0 CHECK (boxes >= 0),
  pcs           INTEGER NOT NULL DEFAULT 0 CHECK (pcs >= 0),
  pcs_per_box   INTEGER NOT NULL DEFAULT 1,
  qty_pcs       INTEGER NOT NULL CHECK (qty_pcs > 0)
);
CREATE INDEX IF NOT EXISTS picklist_lines_picklist_idx ON picklist_lines (picklist_id);

-- ───────────────────────── customers + utang ─────────────────────────
CREATE TABLE IF NOT EXISTS customers (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id           UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name               TEXT NOT NULL,
  phone              TEXT,
  address            TEXT,
  tin                TEXT,
  credit_limit_cents INTEGER NOT NULL DEFAULT 0 CHECK (credit_limit_cents >= 0),
  balance_cents      INTEGER NOT NULL DEFAULT 0,
  is_active          BOOLEAN NOT NULL DEFAULT true,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customers_owner_name_idx ON customers (owner_id, name);

-- ───────────────────────── sales ─────────────────────────
CREATE TABLE IF NOT EXISTS sales (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id                 UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id                  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  client_id                TEXT NOT NULL,                   -- idempotency key from the phone
  invoice_no               INTEGER NOT NULL,
  invoice_label            TEXT NOT NULL,                   -- e.g. SI-000012
  customer_id              UUID REFERENCES customers(id) ON DELETE SET NULL,
  customer_name            TEXT,
  customer_tin             TEXT,
  status                   TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('COMPLETED','VOIDED')),

  tax_type                 TEXT NOT NULL CHECK (tax_type IN ('VAT','NON_VAT')),
  vat_rate_bps             INTEGER NOT NULL DEFAULT 0,
  discount_type            TEXT NOT NULL DEFAULT 'NONE' CHECK (discount_type IN ('NONE','SENIOR','PWD','MANUAL')),
  discount_id_no           TEXT,                            -- SC / PWD ID number (required by BIR for the discount)
  discount_holder          TEXT,

  gross_cents              INTEGER NOT NULL,                -- sum of lines (VAT-inclusive for VATABLE), before discount
  discount_cents           INTEGER NOT NULL DEFAULT 0,
  total_cents              INTEGER NOT NULL,                -- amount due / paid
  vatable_sales_cents      INTEGER NOT NULL DEFAULT 0,      -- VAT-exclusive
  vat_cents                INTEGER NOT NULL DEFAULT 0,
  vat_exempt_sales_cents   INTEGER NOT NULL DEFAULT 0,
  zero_rated_sales_cents   INTEGER NOT NULL DEFAULT 0,
  non_vat_sales_cents      INTEGER NOT NULL DEFAULT 0,

  note                     TEXT,
  lat                      DOUBLE PRECISION,
  lng                      DOUBLE PRECISION,
  sold_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  voided_at                TIMESTAMPTZ,
  void_reason              TEXT,
  UNIQUE (user_id, client_id),
  UNIQUE (user_id, invoice_no)
);
CREATE INDEX IF NOT EXISTS sales_owner_time_idx ON sales (owner_id, sold_at DESC);
CREATE INDEX IF NOT EXISTS sales_user_time_idx ON sales (user_id, sold_at DESC);

CREATE TABLE IF NOT EXISTS sale_lines (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id          UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  item_id          UUID NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  name_snapshot    TEXT NOT NULL,
  uom              TEXT NOT NULL CHECK (uom IN ('PC','BOX')),
  uom_qty          INTEGER NOT NULL CHECK (uom_qty > 0),
  pcs_per_box      INTEGER NOT NULL DEFAULT 1,
  qty_pcs          INTEGER NOT NULL CHECK (qty_pcs > 0),
  unit_price_cents INTEGER NOT NULL,              -- per UOM (per pc or per box)
  unit_cost_cents  INTEGER NOT NULL DEFAULT 0,    -- per piece
  vat_category     TEXT NOT NULL,
  line_total_cents INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sale_lines_sale_idx ON sale_lines (sale_id);
CREATE INDEX IF NOT EXISTS sale_lines_item_idx ON sale_lines (item_id);

CREATE TABLE IF NOT EXISTS sale_payments (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id      UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  method       TEXT NOT NULL CHECK (method IN ('CASH','GCASH','MAYA','CARD','CREDIT')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  reference    TEXT
);
CREATE INDEX IF NOT EXISTS sale_payments_sale_idx ON sale_payments (sale_id);

CREATE TABLE IF NOT EXISTS credit_entries (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id        UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  type               TEXT NOT NULL CHECK (type IN ('CHARGE','PAYMENT','ADJUSTMENT')),
  amount_cents       INTEGER NOT NULL,           -- signed: + increases what the customer owes
  balance_after_cents INTEGER NOT NULL,
  sale_id            UUID REFERENCES sales(id) ON DELETE SET NULL,
  method             TEXT,
  reference          TEXT,
  note               TEXT,
  created_by         UUID REFERENCES accounts(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS credit_entries_customer_idx ON credit_entries (customer_id, created_at DESC);

-- ───────────────────────── GPS tracking ─────────────────────────
CREATE TABLE IF NOT EXISTS location_pings (
  id          BIGSERIAL PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  lat         DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng         DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
  accuracy_m  REAL,
  speed_mps   REAL,
  heading     REAL,
  battery_pct SMALLINT,
  recorded_at TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, recorded_at)
);
CREATE INDEX IF NOT EXISTS location_pings_user_time_idx ON location_pings (user_id, recorded_at DESC);

-- ───────────────────────── audit log ─────────────────────────
CREATE TABLE IF NOT EXISTS audit_logs (
  id           BIGSERIAL PRIMARY KEY,
  actor_id     UUID,
  actor_email  TEXT NOT NULL,
  actor_role   TEXT NOT NULL,
  action       TEXT NOT NULL,
  target_id    UUID,
  target_email TEXT,
  details      JSONB,
  ip           TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_time_idx ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_action_idx ON audit_logs (action);
