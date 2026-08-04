-- Solo AR y EC activos por ahora.
UPDATE `app_countries` SET `is_active` = 0 WHERE `code` NOT IN ('AR', 'EC');
UPDATE `app_countries` SET `is_active` = 1 WHERE `code` IN ('AR', 'EC');

CREATE TABLE IF NOT EXISTS `app_provinces` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `country_id` INT UNSIGNED NOT NULL,
  `external_code` VARCHAR(32) DEFAULT NULL,
  `name` VARCHAR(120) NOT NULL,
  `sort_order` INT UNSIGNED NOT NULL DEFAULT 100,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_app_provinces_country_name` (`country_id`, `name`),
  KEY `idx_app_provinces_country` (`country_id`),
  CONSTRAINT `fk_app_provinces_country`
    FOREIGN KEY (`country_id`) REFERENCES `app_countries` (`id`)
    ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `app_cities` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `province_id` INT UNSIGNED NOT NULL,
  `external_code` VARCHAR(32) DEFAULT NULL,
  `name` VARCHAR(120) NOT NULL,
  `sort_order` INT UNSIGNED NOT NULL DEFAULT 100,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_app_cities_province_name` (`province_id`, `name`),
  KEY `idx_app_cities_province` (`province_id`),
  CONSTRAINT `fk_app_cities_province`
    FOREIGN KEY (`province_id`) REFERENCES `app_provinces` (`id`)
    ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Columnas en sucursales (idempotente).
SET @prov_col := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sucursales' AND COLUMN_NAME = 'province_id'
);
SET @sql_prov := IF(
  @prov_col = 0,
  'ALTER TABLE `sucursales` ADD COLUMN `province_id` INT UNSIGNED NULL DEFAULT NULL AFTER `country_id`, ADD KEY `idx_sucursales_province` (`province_id`)',
  'SELECT 1'
);
PREPARE stmt_prov FROM @sql_prov;
EXECUTE stmt_prov;
DEALLOCATE PREPARE stmt_prov;

SET @city_col := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sucursales' AND COLUMN_NAME = 'city_id'
);
SET @sql_city := IF(
  @city_col = 0,
  'ALTER TABLE `sucursales` ADD COLUMN `city_id` INT UNSIGNED NULL DEFAULT NULL AFTER `province_id`, ADD KEY `idx_sucursales_city` (`city_id`)',
  'SELECT 1'
);
PREPARE stmt_city FROM @sql_city;
EXECUTE stmt_city;
DEALLOCATE PREPARE stmt_city;

SET @fk_prov := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sucursales'
    AND CONSTRAINT_NAME = 'fk_sucursales_province' AND CONSTRAINT_TYPE = 'FOREIGN KEY'
);
SET @sql_fk_prov := IF(
  @fk_prov = 0,
  'ALTER TABLE `sucursales` ADD CONSTRAINT `fk_sucursales_province` FOREIGN KEY (`province_id`) REFERENCES `app_provinces` (`id`) ON UPDATE CASCADE ON DELETE SET NULL',
  'SELECT 1'
);
PREPARE stmt_fk_prov FROM @sql_fk_prov;
EXECUTE stmt_fk_prov;
DEALLOCATE PREPARE stmt_fk_prov;

SET @fk_city := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sucursales'
    AND CONSTRAINT_NAME = 'fk_sucursales_city' AND CONSTRAINT_TYPE = 'FOREIGN KEY'
);
SET @sql_fk_city := IF(
  @fk_city = 0,
  'ALTER TABLE `sucursales` ADD CONSTRAINT `fk_sucursales_city` FOREIGN KEY (`city_id`) REFERENCES `app_cities` (`id`) ON UPDATE CASCADE ON DELETE SET NULL',
  'SELECT 1'
);
PREPARE stmt_fk_city FROM @sql_fk_city;
EXECUTE stmt_fk_city;
DEALLOCATE PREPARE stmt_fk_city;
