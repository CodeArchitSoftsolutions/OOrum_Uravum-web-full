ALTER TABLE `frontend_users`
  ADD COLUMN IF NOT EXISTS `password_changed_at` DATETIME(3) NULL;

CREATE TABLE IF NOT EXISTS `frontend_password_resets` (
  `id` VARCHAR(30) NOT NULL,
  `user_id` VARCHAR(30) NOT NULL,
  `code_hash` CHAR(64) NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `attempts` INTEGER NOT NULL DEFAULT 0,
  `last_sent_at` DATETIME(3) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `frontend_password_resets_user_id_key` (`user_id`),
  INDEX `frontend_password_resets_expires_at_idx` (`expires_at`),
  CONSTRAINT `frontend_password_resets_user_id_fkey`
    FOREIGN KEY (`user_id`) REFERENCES `frontend_users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
