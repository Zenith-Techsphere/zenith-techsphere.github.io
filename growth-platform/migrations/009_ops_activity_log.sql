CREATE TABLE IF NOT EXISTS ops_activities (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  activity_date TEXT NOT NULL,
  actor TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN (
      'linkedin_community',
      'sales_outreach',
      'product_release',
      'content_blog',
      'finance_compliance',
      'engineering'
    )
  ),
  initiative_code TEXT NOT NULL DEFAULT '',
  minutes_spent INTEGER CHECK (
    minutes_spent IS NULL OR (minutes_spent >= 0 AND minutes_spent <= 1440)
  ),
  summary TEXT NOT NULL,
  outcome TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ops_activities_org_date
  ON ops_activities (organization_id, activity_date DESC, created_at DESC);
