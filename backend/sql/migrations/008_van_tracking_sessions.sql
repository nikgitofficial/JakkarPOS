-- 008 — Van tracking sessions (same model as the DTMTS driver app).
-- The salesman taps "Start sharing" at the start of his route and "Stop sharing" at the end.
-- Each start -> stop is one session row with the phone and IP it came from.

-- One row per start/stop. end_reason: driver = salesman tapped Stop, replaced = started again (new phone / reinstall),
-- timeout = no GPS for 30 minutes (phone died, app killed, no signal), logout = signed out while sharing.
CREATE TABLE IF NOT EXISTS tracking_sessions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at     TIMESTAMPTZ,
  end_reason   TEXT CHECK (end_reason IN ('driver', 'replaced', 'timeout', 'logout')),
  device_name  TEXT,
  device_brand TEXT,
  device_model TEXT,
  os_name      TEXT,
  os_version   TEXT,
  app_version  TEXT,
  ip_address   TEXT
);
CREATE INDEX IF NOT EXISTS tracking_sessions_user_idx    ON tracking_sessions (user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS tracking_sessions_started_idx ON tracking_sessions (started_at DESC);
-- a van can have only one open session
CREATE UNIQUE INDEX IF NOT EXISTS tracking_sessions_one_open ON tracking_sessions (user_id) WHERE ended_at IS NULL;

-- Latest known position per van (one row, upserted on every upload, only moves forward in time).
-- The live map reads this instead of scanning location_pings.
CREATE TABLE IF NOT EXISTS van_locations (
  user_id     UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  lat         DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng         DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
  accuracy_m  REAL,
  speed_mps   REAL,
  heading     REAL,
  battery_pct SMALLINT,
  recorded_at TIMESTAMPTZ NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed it from the pings already on file so the map is not empty after the update.
INSERT INTO van_locations (user_id, lat, lng, accuracy_m, speed_mps, heading, battery_pct, recorded_at)
SELECT DISTINCT ON (user_id) user_id, lat, lng, accuracy_m, speed_mps, heading, battery_pct, recorded_at
  FROM location_pings ORDER BY user_id, recorded_at DESC
ON CONFLICT (user_id) DO NOTHING;
