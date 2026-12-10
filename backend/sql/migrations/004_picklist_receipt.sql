-- The van salesman confirms on the phone that the loaded stock arrived.
ALTER TABLE picklists ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ;
