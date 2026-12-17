-- Separate research-only database; do not apply to existing production DB.
CREATE TABLE IF NOT EXISTS pilot_cycle (
  mode TEXT NOT NULL CHECK (mode IN ('FIXTURE','READ_ONLY_PILOT')),
  end_ms INTEGER NOT NULL CHECK (end_ms > 0 AND end_ms % 60000 = 0),
  watch_json TEXT NOT NULL,
  registered_at INTEGER NOT NULL,
  PRIMARY KEY (mode,end_ms)
);
CREATE TABLE IF NOT EXISTS pilot_slot (
  mode TEXT NOT NULL,
  end_ms INTEGER NOT NULL,
  market TEXT NOT NULL CHECK (market IN ('KRW-BTC','KRW-ETH','KRW-SOL')),
  state TEXT NOT NULL CHECK (state IN ('PENDING','UNKNOWN','BAR_ONLY','RAW_RECONCILED','CONFLICT')),
  reason TEXT NOT NULL,
  received_at INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 2),
  lease_until INTEGER NOT NULL DEFAULT 0,
  bar_json TEXT,
  tape_json TEXT,
  conflict_json TEXT,
  conflict_at INTEGER,
  PRIMARY KEY (mode,end_ms,market),
  FOREIGN KEY (mode,end_ms) REFERENCES pilot_cycle(mode,end_ms),
  CHECK ((state IN ('PENDING','UNKNOWN') AND bar_json IS NULL AND tape_json IS NULL)
    OR (state='BAR_ONLY' AND bar_json IS NOT NULL AND tape_json IS NULL)
    OR (state='RAW_RECONCILED' AND bar_json IS NOT NULL AND tape_json IS NOT NULL)
    OR (state='CONFLICT' AND bar_json IS NOT NULL AND conflict_json IS NOT NULL)),
  CHECK ((state='CONFLICT' AND conflict_at IS NOT NULL) OR
    (state<>'CONFLICT' AND conflict_json IS NULL AND conflict_at IS NULL))
);

CREATE TABLE IF NOT EXISTS pilot_rate_hold (
  mode TEXT PRIMARY KEY CHECK (mode IN ('FIXTURE','READ_ONLY_PILOT')),
  until_ms INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('HTTP_429','HTTP_418'))
);
