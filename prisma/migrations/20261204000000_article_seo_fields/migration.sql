-- AlterTable
ALTER TABLE `articles` ADD COLUMN `meta_title` VARCHAR(500) NULL,
    ADD COLUMN `meta_description` TEXT NULL,
    ADD COLUMN `meta_keywords` VARCHAR(500) NULL;
