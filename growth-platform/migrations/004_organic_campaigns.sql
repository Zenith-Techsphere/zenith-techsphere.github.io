CREATE TABLE IF NOT EXISTS acquisition_channels (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  media_classification TEXT NOT NULL CHECK (
    media_classification IN ('organic', 'paid', 'direct')
  ),
  created_at TEXT NOT NULL,
  UNIQUE (organization_id, code)
);

ALTER TABLE campaigns
  ADD COLUMN funnel_id TEXT REFERENCES funnels(id) ON DELETE SET NULL;
ALTER TABLE campaigns
  ADD COLUMN campaign_type TEXT NOT NULL DEFAULT 'internal' CHECK (
    campaign_type IN ('organic', 'paid', 'internal')
  );
ALTER TABLE campaigns
  ADD COLUMN acquisition_channel_id TEXT REFERENCES acquisition_channels(id) ON DELETE SET NULL;
ALTER TABLE campaigns ADD COLUMN objective TEXT;
ALTER TABLE campaigns ADD COLUMN audience TEXT;
ALTER TABLE campaigns ADD COLUMN start_date TEXT;
ALTER TABLE campaigns ADD COLUMN end_date TEXT;
ALTER TABLE campaigns ADD COLUMN landing_page TEXT;
ALTER TABLE campaigns ADD COLUMN attribution_config_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE campaigns
  ADD COLUMN actual_media_spend_minor INTEGER NOT NULL DEFAULT 0 CHECK (
    actual_media_spend_minor >= 0
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_campaigns_org_utm_campaign
  ON campaigns (organization_id, utm_campaign)
  WHERE utm_campaign IS NOT NULL;

CREATE TABLE IF NOT EXISTS content_assets (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  offer_id TEXT NOT NULL REFERENCES offers(id) ON DELETE RESTRICT,
  slug TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK (
    content_type IN (
      'text_post', 'carousel', 'image_post', 'short_video', 'long_form_post',
      'case_study', 'landing_page', 'community_post', 'direct_outreach_template'
    )
  ),
  title TEXT NOT NULL,
  hook TEXT NOT NULL,
  body_copy TEXT NOT NULL,
  cta TEXT NOT NULL,
  intended_platform TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'approved', 'published', 'retired')),
  pillar TEXT NOT NULL,
  planned_publish_date TEXT,
  created_at TEXT NOT NULL,
  approved_at TEXT,
  published_at TEXT,
  retired_at TEXT,
  landing_page_destination TEXT NOT NULL,
  utm_source TEXT NOT NULL,
  utm_medium TEXT NOT NULL,
  utm_campaign TEXT NOT NULL,
  utm_content TEXT NOT NULL,
  UNIQUE (organization_id, campaign_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_content_assets_campaign_status
  ON content_assets (organization_id, campaign_id, status, planned_publish_date);

CREATE TABLE IF NOT EXISTS content_asset_status_history (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  content_asset_id TEXT NOT NULL REFERENCES content_assets(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor TEXT NOT NULL,
  notes TEXT,
  changed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_content_asset_status_history_asset
  ON content_asset_status_history (organization_id, content_asset_id, changed_at DESC);

CREATE TABLE IF NOT EXISTS content_distribution_plans (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  content_asset_id TEXT NOT NULL REFERENCES content_assets(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  distribution_type TEXT NOT NULL,
  planned_for TEXT NOT NULL,
  account_profile TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (organization_id, campaign_id, content_asset_id, platform, planned_for)
);

CREATE INDEX IF NOT EXISTS idx_content_distribution_plans_campaign_date
  ON content_distribution_plans (organization_id, campaign_id, planned_for);

CREATE TABLE IF NOT EXISTS distribution_activities (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  content_asset_id TEXT REFERENCES content_assets(id) ON DELETE SET NULL,
  acquisition_channel_id TEXT NOT NULL REFERENCES acquisition_channels(id) ON DELETE RESTRICT,
  tracking_token TEXT NOT NULL,
  platform TEXT NOT NULL,
  distribution_type TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  publication_url TEXT,
  account_profile TEXT,
  utm_link TEXT NOT NULL,
  impressions INTEGER CHECK (impressions IS NULL OR impressions >= 0),
  engagements INTEGER CHECK (engagements IS NULL OR engagements >= 0),
  clicks INTEGER CHECK (clicks IS NULL OR clicks >= 0),
  landing_page_visits INTEGER CHECK (
    landing_page_visits IS NULL OR landing_page_visits >= 0
  ),
  notes TEXT,
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (organization_id, tracking_token)
);

CREATE INDEX IF NOT EXISTS idx_distribution_activities_campaign_time
  ON distribution_activities (organization_id, campaign_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS campaign_effort_activities (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  activity_type TEXT NOT NULL,
  minutes_spent INTEGER NOT NULL CHECK (minutes_spent > 0 AND minutes_spent <= 1440),
  person TEXT NOT NULL,
  notes TEXT,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_campaign_effort_campaign_time
  ON campaign_effort_activities (organization_id, campaign_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS outreach_prospects (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  content_asset_id TEXT REFERENCES content_assets(id) ON DELETE SET NULL,
  prospect_business TEXT NOT NULL,
  relevance_reason TEXT NOT NULL,
  source TEXT NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN ('identified', 'reviewed', 'contacted', 'responded', 'qualified', 'not_interested')
  ),
  date_contacted TEXT,
  response_state TEXT,
  next_follow_up_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_outreach_prospects_campaign_status
  ON outreach_prospects (organization_id, campaign_id, status, next_follow_up_at);

CREATE TABLE IF NOT EXISTS outreach_status_history (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  outreach_prospect_id TEXT NOT NULL REFERENCES outreach_prospects(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor TEXT NOT NULL,
  notes TEXT,
  changed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS campaign_revenue_attributions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  lead_id TEXT REFERENCES leads(id) ON DELETE SET NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  recognized_at TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_campaign_revenue_campaign
  ON campaign_revenue_attributions (organization_id, campaign_id, recognized_at);

ALTER TABLE lead_capture_snapshots
  ADD COLUMN campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL;
ALTER TABLE lead_capture_snapshots
  ADD COLUMN content_asset_id TEXT REFERENCES content_assets(id) ON DELETE SET NULL;
ALTER TABLE lead_capture_snapshots
  ADD COLUMN distribution_activity_id TEXT REFERENCES distribution_activities(id) ON DELETE SET NULL;
ALTER TABLE lead_capture_snapshots ADD COLUMN acquisition_channel_code TEXT;
ALTER TABLE lead_capture_snapshots ADD COLUMN distribution_token TEXT;

CREATE INDEX IF NOT EXISTS idx_lead_capture_campaign
  ON lead_capture_snapshots (organization_id, campaign_id, captured_at);
