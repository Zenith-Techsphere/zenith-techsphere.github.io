CREATE TABLE IF NOT EXISTS ops_experiments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  slot_state TEXT NOT NULL CHECK (slot_state IN ('active_1', 'active_2', 'passive', 'backlog', 'killed')),
  hypothesis TEXT NOT NULL,
  success_metric TEXT NOT NULL,
  kill_date TEXT,
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ops_experiments_org
  ON ops_experiments (organization_id, slot_state);

CREATE TABLE IF NOT EXISTS ops_ledger_entries (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  entry_date TEXT NOT NULL,
  entity TEXT NOT NULL CHECK (entity IN ('ZENITH', 'PERSONAL')),
  experiment_code TEXT NOT NULL,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('receipt', 'expense', 'refund')),
  gst_mode TEXT NOT NULL CHECK (gst_mode IN ('none', 'export_lut', 'domestic_inclusive_18', 'domestic_plus_18')),
  gross_minor INTEGER NOT NULL,
  ex_gst_minor INTEGER NOT NULL,
  gst_minor INTEGER NOT NULL,
  fee_minor INTEGER NOT NULL DEFAULT 0,
  net_minor INTEGER NOT NULL,
  description TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ops_ledger_org_date
  ON ops_ledger_entries (organization_id, entry_date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS ops_compliance_items (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  platform TEXT NOT NULL,
  title TEXT NOT NULL,
  owner TEXT NOT NULL,
  due_date TEXT,
  status TEXT NOT NULL CHECK (status IN ('blocked', 'in_progress', 'pending', 'done')),
  details TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ops_compliance_org
  ON ops_compliance_items (organization_id, status, due_date);
