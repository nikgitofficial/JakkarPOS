-- Picklist workflow: DRAFT → FOR_DELIVERY → ISSUED (loaded to van); picklists can be revised.
ALTER TABLE picklists DROP CONSTRAINT IF EXISTS picklists_status_check;
ALTER TABLE picklists ADD CONSTRAINT picklists_status_check CHECK (status IN ('DRAFT','FOR_DELIVERY','ISSUED','CANCELLED'));
ALTER TABLE picklists ADD COLUMN IF NOT EXISTS for_delivery_at TIMESTAMPTZ;
ALTER TABLE picklists ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE picklists ADD COLUMN IF NOT EXISTS revised_at TIMESTAMPTZ;
