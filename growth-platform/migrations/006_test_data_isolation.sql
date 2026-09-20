ALTER TABLE analytics_events ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0 CHECK (is_test IN (0, 1));

CREATE INDEX IF NOT EXISTS idx_analytics_events_reporting
  ON analytics_events (organization_id, campaign_id, is_test, event_type, occurred_at);
