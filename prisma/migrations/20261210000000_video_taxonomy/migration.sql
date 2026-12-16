-- Link videos to the main-site taxonomy (article categories + tags) so they
-- surface on /category/[slug] and /tag/[slug] alongside articles.
-- Existing video_categories assignments are untouched (legacy video filter).

-- AlterTable: article category link
ALTER TABLE `video_posts` ADD COLUMN `article_category_id` VARCHAR(30) NULL;

-- CreateIndex
CREATE INDEX `video_posts_article_category_id_idx` ON `video_posts`(`article_category_id`);

-- CreateTable: video <-> tag junction (mirrors article_tags)
CREATE TABLE `video_tags` (
    `video_id` VARCHAR(30) NOT NULL,
    `tag_id` VARCHAR(30) NOT NULL,

    PRIMARY KEY (`video_id`, `tag_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `video_posts` ADD CONSTRAINT `video_posts_article_category_id_fkey` FOREIGN KEY (`article_category_id`) REFERENCES `categories`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `video_tags` ADD CONSTRAINT `video_tags_video_id_fkey` FOREIGN KEY (`video_id`) REFERENCES `video_posts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `video_tags` ADD CONSTRAINT `video_tags_tag_id_fkey` FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
