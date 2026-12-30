CREATE TABLE IF NOT EXISTS ops_settings (
  organization_id TEXT PRIMARY KEY REFERENCES organizations(id),
  wip_limit INTEGER NOT NULL DEFAULT 2 CHECK (wip_limit BETWEEN 1 AND 50),
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE ops_experiments_v2 (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  slot_state TEXT NOT NULL CHECK (slot_state IN ('active', 'active_1', 'active_2', 'passive', 'backlog', 'killed')),
  hypothesis TEXT NOT NULL,
  success_metric TEXT NOT NULL,
  kill_date TEXT,
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

INSERT INTO ops_experiments_v2 (
  id, organization_id, code, title, slot_state, hypothesis,
  success_metric, kill_date, notes, updated_at, updated_by
)
SELECT
  id, organization_id, code, title, slot_state, hypothesis,
  success_metric, kill_date, notes, updated_at, updated_by
FROM ops_experiments;

DROP TABLE ops_experiments;
ALTER TABLE ops_experiments_v2 RENAME TO ops_experiments;

CREATE INDEX IF NOT EXISTS idx_ops_experiments_org
  ON ops_experiments (organization_id, slot_state);
