-- Article engagement: per-article view counter, visitor-session dedupe table,
-- and threaded comments (self-relation on comments.parent_id).

-- AlterTable
ALTER TABLE `articles` ADD COLUMN `view_count` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `comments` ADD COLUMN `parent_id` VARCHAR(30) NULL;

-- CreateTable
CREATE TABLE `article_views` (
    `session_id` VARCHAR(36) NOT NULL,
    `article_id` VARCHAR(30) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `article_views_article_id_idx`(`article_id`),
    PRIMARY KEY (`session_id`, `article_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `comments_parent_id_idx` ON `comments`(`parent_id`);

-- AddForeignKey
ALTER TABLE `comments` ADD CONSTRAINT `comments_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `comments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
