ALTER TABLE study_materials ADD COLUMN description TEXT NULL;

ALTER TABLE study_materials ADD COLUMN subject VARCHAR(150) NULL;

ALTER TABLE study_materials ADD COLUMN category VARCHAR(100) NULL;

ALTER TABLE study_materials ADD COLUMN storage_key VARCHAR(120) NULL;

ALTER TABLE study_materials ADD COLUMN mime_type VARCHAR(150) NULL;

ALTER TABLE study_materials ADD COLUMN is_published TINYINT(1) NOT NULL DEFAULT 1;

ALTER TABLE study_materials ADD COLUMN published_at TIMESTAMP NULL DEFAULT NULL;

UPDATE study_materials
SET published_at = created_at
WHERE is_published = 1 AND published_at IS NULL;

CREATE TABLE IF NOT EXISTS study_material_downloads (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  material_id INT NOT NULL,
  user_id INT NOT NULL,
  downloaded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_material_downloads_material_date (material_id, downloaded_at),
  KEY idx_material_downloads_user_date (user_id, downloaded_at),
  CONSTRAINT fk_material_download_material
    FOREIGN KEY (material_id) REFERENCES study_materials(id) ON DELETE CASCADE,
  CONSTRAINT fk_material_download_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  type VARCHAR(40) NOT NULL,
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  related_type VARCHAR(40) NULL,
  related_id BIGINT UNSIGNED NULL,
  dedupe_key VARCHAR(191) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  read_at TIMESTAMP NULL DEFAULT NULL,
  UNIQUE KEY uq_notifications_dedupe_key (dedupe_key),
  KEY idx_notifications_user_unread (user_id, read_at, created_at),
  CONSTRAINT fk_notifications_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
