-- CreateTable
CREATE TABLE `obituary_tributes` (
    `id` VARCHAR(30) NOT NULL,
    `obituary_id` VARCHAR(30) NOT NULL,
    `frontend_user_id` VARCHAR(30) NULL,
    `display_name` VARCHAR(255) NOT NULL,
    `content` TEXT NOT NULL,
    `sticker` VARCHAR(16) NULL,
    `status` ENUM('PENDING', 'APPROVED', 'FLAGGED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `obituary_tributes_obituary_id_status_idx`(`obituary_id`, `status`),
    INDEX `obituary_tributes_status_created_at_idx`(`status`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `obituary_tributes` ADD CONSTRAINT `obituary_tributes_obituary_id_fkey` FOREIGN KEY (`obituary_id`) REFERENCES `obituaries`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `obituary_tributes` ADD CONSTRAINT `obituary_tributes_frontend_user_id_fkey` FOREIGN KEY (`frontend_user_id`) REFERENCES `frontend_users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
