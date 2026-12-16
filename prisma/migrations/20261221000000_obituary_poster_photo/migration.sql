-- Photo used inside the tribute poster designer, stored encrypted like
-- image_data. Kept separately so a poster made with a non-obituary photo can
-- be re-edited later; poster_data.photo ('custom'|'obituary') says which
-- source the designer should load first.
ALTER TABLE `obituaries` ADD COLUMN `poster_photo_data` LONGBLOB NULL;
ALTER TABLE `obituaries` ADD COLUMN `poster_photo_mime_type` VARCHAR(100) NULL;
