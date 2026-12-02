CREATE TABLE IF NOT EXISTS outreach_generations (
  id CHAR(36) PRIMARY KEY,
  user_id VARCHAR(128) NOT NULL,
  lead_name VARCHAR(255) NOT NULL,
  company VARCHAR(255) NOT NULL,
  role VARCHAR(255) NOT NULL,
  value_proposition TEXT NOT NULL,
  initial_tone VARCHAR(80) NOT NULL,
  recommended_channel VARCHAR(20) NOT NULL,
  selected_channel VARCHAR(20) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_generation_user_created (user_id, created_at),
  INDEX idx_generation_company (company),
  INDEX idx_generation_lead (lead_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
