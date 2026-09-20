CREATE TABLE IF NOT EXISTS auth_users (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (organization_id, username)
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry
  ON auth_sessions (token_hash, expires_at) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS analytics_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
  content_asset_id TEXT REFERENCES content_assets(id) ON DELETE SET NULL,
  distribution_activity_id TEXT REFERENCES distribution_activities(id) ON DELETE SET NULL,
  anonymous_session_hash TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (
    event_type IN ('landing_page_view', 'form_started', 'form_submitted', 'qualified_lead')
  ),
  page_path TEXT NOT NULL,
  occurred_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_campaign_time
  ON analytics_events (organization_id, campaign_id, event_type, occurred_at);

CREATE TABLE IF NOT EXISTS campaign_operating_schedule (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  day_number INTEGER NOT NULL CHECK (day_number BETWEEN 1 AND 7),
  planned_date TEXT NOT NULL,
  priority TEXT NOT NULL CHECK (priority IN ('primary', 'secondary', 'review')),
  channel TEXT NOT NULL,
  action TEXT NOT NULL,
  content_asset_id TEXT REFERENCES content_assets(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'completed', 'skipped')),
  notes TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (organization_id, campaign_id, day_number)
);

ALTER TABLE outreach_prospects ADD COLUMN outreach_message TEXT;
ALTER TABLE outreach_prospects ADD COLUMN next_step TEXT;
ALTER TABLE campaign_revenue_attributions
  ADD COLUMN value_type TEXT NOT NULL DEFAULT 'actual' CHECK (value_type IN ('expected', 'actual'));
ALTER TABLE lead_capture_snapshots ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0 CHECK (is_test IN (0, 1));

CREATE INDEX IF NOT EXISTS idx_campaign_revenue_lead
  ON campaign_revenue_attributions (organization_id, lead_id, recognized_at);
