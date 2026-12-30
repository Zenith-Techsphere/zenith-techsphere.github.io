ALTER TABLE ops_settings
  ADD COLUMN handover_note TEXT NOT NULL DEFAULT '';
ALTER TABLE ops_settings
  ADD COLUMN handover_updated_at TEXT;
ALTER TABLE ops_settings
  ADD COLUMN handover_updated_by TEXT;
