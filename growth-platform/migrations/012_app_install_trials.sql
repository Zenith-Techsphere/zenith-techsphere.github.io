CREATE TABLE IF NOT EXISTS app_install_trials (
  app_id TEXT NOT NULL,
  install_digest TEXT NOT NULL,
  distribution TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  last_version TEXT,
  check_count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (app_id, install_digest)
);

CREATE INDEX IF NOT EXISTS idx_app_install_trials_expiry
  ON app_install_trials (app_id, expires_at);
