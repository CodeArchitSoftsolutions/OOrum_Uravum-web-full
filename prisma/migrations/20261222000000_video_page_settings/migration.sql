-- VideoPost: rich-text description (MEDIUMTEXT for long-form content) + SEO
-- page settings mirroring the Article meta_* fields.
ALTER TABLE `video_posts` MODIFY COLUMN `description` MEDIUMTEXT NULL;
ALTER TABLE `video_posts` ADD COLUMN `meta_title` VARCHAR(500) NULL;
ALTER TABLE `video_posts` ADD COLUMN `meta_description` TEXT NULL;
ALTER TABLE `video_posts` ADD COLUMN `meta_keywords` VARCHAR(500) NULL;
