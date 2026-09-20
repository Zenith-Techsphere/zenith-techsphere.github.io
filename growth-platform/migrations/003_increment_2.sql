ALTER TABLE contacts ADD COLUMN city TEXT;

ALTER TABLE pipeline_stages
  ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1));

ALTER TABLE leads ADD COLUMN public_reference TEXT;
ALTER TABLE leads
  ADD COLUMN qualification_category TEXT NOT NULL DEFAULT 'unreviewed' CHECK (
    qualification_category IN (
      'unreviewed',
      'low_fit',
      'potential_fit',
      'qualified',
      'high_intent'
    )
  );
ALTER TABLE leads ADD COLUMN qualification_reasons_json TEXT NOT NULL DEFAULT '[]';

UPDATE leads
SET public_reference = 'ZG-' || upper(substr(replace(id, '-', ''), 1, 12))
WHERE public_reference IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_public_reference
  ON leads (public_reference);

ALTER TABLE lead_capture_snapshots ADD COLUMN traffic_source_code TEXT;
ALTER TABLE lead_capture_snapshots ADD COLUMN first_touch_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE lead_capture_snapshots ADD COLUMN payload_hash TEXT;

CREATE TABLE IF NOT EXISTS qualification_rule_sets (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  offer_id TEXT NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  status TEXT NOT NULL CHECK (status IN ('draft', 'active', 'archived')),
  rules_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (organization_id, offer_id, version)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_qualification_rule_sets_active
  ON qualification_rule_sets (organization_id, offer_id)
  WHERE status = 'active';

CREATE TABLE IF NOT EXISTS lead_stage_history (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  from_stage_id TEXT REFERENCES pipeline_stages(id) ON DELETE RESTRICT,
  to_stage_id TEXT NOT NULL REFERENCES pipeline_stages(id) ON DELETE RESTRICT,
  actor TEXT NOT NULL,
  reason TEXT,
  occurred_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_lead_stage_history_lead_time
  ON lead_stage_history (organization_id, lead_id, occurred_at DESC);

INSERT OR IGNORE INTO lead_stage_history (
  id,
  organization_id,
  lead_id,
  from_stage_id,
  to_stage_id,
  actor,
  reason,
  occurred_at
)
SELECT
  lead_capture_snapshots.lead_id || ':initial-stage',
  lead_capture_snapshots.organization_id,
  leads.id,
  NULL,
  leads.current_stage_id,
  'migration',
  'Initial stage history backfill',
  leads.created_at
FROM lead_capture_snapshots
JOIN leads ON leads.id = lead_capture_snapshots.lead_id;
