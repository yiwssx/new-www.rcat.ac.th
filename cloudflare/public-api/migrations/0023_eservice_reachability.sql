-- Bounded latest reachability snapshot, independent of CMS/editorial records.
CREATE TABLE IF NOT EXISTS eservice_reachability_snapshot (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  checked_at INTEGER NOT NULL,
  statuses_json TEXT NOT NULL
);
