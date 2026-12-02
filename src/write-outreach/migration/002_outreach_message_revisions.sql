CREATE TABLE IF NOT EXISTS outreach_message_revisions (
  id CHAR(36) PRIMARY KEY,
  generation_id CHAR(36) NOT NULL,
  channel VARCHAR(20) NOT NULL,
  version_number INT NOT NULL,
  tone VARCHAR(80) NOT NULL,
  content JSON NOT NULL,
  action_type VARCHAR(30) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_revision_version (generation_id, channel, version_number),
  INDEX idx_revision_generation (generation_id, created_at),
  CONSTRAINT fk_revision_generation FOREIGN KEY (generation_id)
    REFERENCES outreach_generations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
