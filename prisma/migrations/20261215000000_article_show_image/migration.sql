-- Per-article toggle: whether the featured image is rendered on the public
-- article page. Defaults to true so existing articles keep their current look.
ALTER TABLE `articles` ADD COLUMN `show_image` TINYINT(1) NOT NULL DEFAULT 1;
