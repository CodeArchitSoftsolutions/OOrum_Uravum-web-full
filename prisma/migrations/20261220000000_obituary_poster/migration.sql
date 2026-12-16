-- Tribute poster ("கண்ணீர் அஞ்சலி") generated in the CMS obituary wizard.
-- poster_image_data stores the rendered JPEG encrypted like image_data;
-- poster_data holds the poster field values + photo view so it can be re-edited.
ALTER TABLE `obituaries` ADD COLUMN `poster_image_data` LONGBLOB NULL;
ALTER TABLE `obituaries` ADD COLUMN `poster_image_mime_type` VARCHAR(100) NULL;
ALTER TABLE `obituaries` ADD COLUMN `poster_data` JSON NULL;
