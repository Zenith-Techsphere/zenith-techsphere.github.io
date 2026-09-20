CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  legal_name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  default_currency TEXT NOT NULL CHECK (length(default_currency) = 3),
  timezone TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS budget_settings (
  organization_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  monthly_budget_minor INTEGER NOT NULL DEFAULT 0 CHECK (monthly_budget_minor >= 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS budget_change_log (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  previous_budget_minor INTEGER NOT NULL CHECK (previous_budget_minor >= 0),
  new_budget_minor INTEGER NOT NULL CHECK (new_budget_minor >= 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  previous_version INTEGER NOT NULL,
  new_version INTEGER NOT NULL,
  changed_at TEXT NOT NULL,
  changed_by TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_budget_change_log_org_changed_at
  ON budget_change_log (organization_id, changed_at DESC);

CREATE TABLE IF NOT EXISTS ad_spend_daily (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  spend_date TEXT NOT NULL,
  traffic_source TEXT NOT NULL,
  external_account_id TEXT NOT NULL DEFAULT '',
  external_campaign_id TEXT NOT NULL DEFAULT '',
  spend_minor INTEGER NOT NULL DEFAULT 0 CHECK (spend_minor >= 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  imported_at TEXT NOT NULL,
  UNIQUE (
    organization_id,
    spend_date,
    traffic_source,
    external_account_id,
    external_campaign_id,
    currency
  )
);

CREATE INDEX IF NOT EXISTS idx_ad_spend_daily_org_date
  ON ad_spend_daily (organization_id, spend_date);
