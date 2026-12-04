ALTER TABLE `frontend_users`
  ADD COLUMN `must_change_password` TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN `last_temp_password_at` DATETIME(3) NULL;

ALTER TABLE `frontend_password_resets`
  ADD COLUMN `link_token_hash` CHAR(64) NULL,
  ADD COLUMN `link_expires_at` DATETIME(3) NULL,
  ADD COLUMN `link_used_at` DATETIME(3) NULL;
