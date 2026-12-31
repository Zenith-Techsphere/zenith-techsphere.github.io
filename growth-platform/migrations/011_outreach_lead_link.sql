ALTER TABLE outreach_prospects
  ADD COLUMN lead_id TEXT REFERENCES leads(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_outreach_prospects_lead_id
  ON outreach_prospects (lead_id);
