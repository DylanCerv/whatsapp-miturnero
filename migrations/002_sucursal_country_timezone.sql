-- País / zona horaria por sucursal (Argentina, Ecuador, futuros países).
-- El servicio de WhatsApp usa `app_countries.timezone` (IANA) para calcular
-- la ventana de recordatorios con la hora local del negocio.

CREATE TABLE IF NOT EXISTS `app_countries` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(8) NOT NULL,
  `name` VARCHAR(80) NOT NULL,
  `timezone` VARCHAR(64) NOT NULL,
  `utc_offset_label` VARCHAR(16) NOT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `sort_order` INT UNSIGNED NOT NULL DEFAULT 100,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_app_countries_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO `app_countries` (`id`, `code`, `name`, `timezone`, `utc_offset_label`, `is_active`, `sort_order`) VALUES
  (1, 'AR', 'Argentina', 'America/Argentina/Buenos_Aires', 'UTC-3', 1, 10),
  (2, 'EC', 'Ecuador', 'America/Guayaquil', 'UTC-5', 1, 20),
  (3, 'CL', 'Chile', 'America/Santiago', 'UTC-4', 1, 30),
  (4, 'UY', 'Uruguay', 'America/Montevideo', 'UTC-3', 1, 40),
  (5, 'PY', 'Paraguay', 'America/Asuncion', 'UTC-4', 1, 50),
  (6, 'CO', 'Colombia', 'America/Bogota', 'UTC-5', 1, 60),
  (7, 'PE', 'Perú', 'America/Lima', 'UTC-5', 1, 70),
  (8, 'MX', 'México', 'America/Mexico_City', 'UTC-6', 1, 80),
  (9, 'BO', 'Bolivia', 'America/La_Paz', 'UTC-4', 1, 90)
ON DUPLICATE KEY UPDATE
  `name` = VALUES(`name`),
  `timezone` = VALUES(`timezone`),
  `utc_offset_label` = VALUES(`utc_offset_label`),
  `is_active` = VALUES(`is_active`),
  `sort_order` = VALUES(`sort_order`);

-- Columna en sucursales (nullable al inicio; se backfillea abajo).
SET @col_exists := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'sucursales'
    AND COLUMN_NAME = 'country_id'
);

SET @sql := IF(
  @col_exists = 0,
  'ALTER TABLE `sucursales` ADD COLUMN `country_id` INT UNSIGNED NULL DEFAULT NULL AFTER `empresaPais`, ADD KEY `idx_sucursales_country` (`country_id`)',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Backfill por texto libre de empresaPais (default Argentina = 1).
UPDATE `sucursales`
SET `country_id` = CASE
  WHEN LOWER(TRIM(`empresaPais`)) LIKE '%ecuador%' OR LOWER(TRIM(`empresaPais`)) IN ('ec', 'ecu') THEN 2
  WHEN LOWER(TRIM(`empresaPais`)) LIKE '%chile%' OR LOWER(TRIM(`empresaPais`)) IN ('cl') THEN 3
  WHEN LOWER(TRIM(`empresaPais`)) LIKE '%uruguay%' OR LOWER(TRIM(`empresaPais`)) IN ('uy') THEN 4
  WHEN LOWER(TRIM(`empresaPais`)) LIKE '%paraguay%' OR LOWER(TRIM(`empresaPais`)) IN ('py') THEN 5
  WHEN LOWER(TRIM(`empresaPais`)) LIKE '%colombia%' OR LOWER(TRIM(`empresaPais`)) IN ('co') THEN 6
  WHEN LOWER(TRIM(`empresaPais`)) LIKE '%per%' OR LOWER(TRIM(`empresaPais`)) IN ('pe') THEN 7
  WHEN LOWER(TRIM(`empresaPais`)) LIKE '%m%xico%' OR LOWER(TRIM(`empresaPais`)) IN ('mx', 'mexico') THEN 8
  WHEN LOWER(TRIM(`empresaPais`)) LIKE '%bolivia%' OR LOWER(TRIM(`empresaPais`)) IN ('bo') THEN 9
  ELSE 1
END
WHERE `country_id` IS NULL;

-- FK (idempotente). También está en 003_sucursal_country_fk.sql
SET @fk_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'sucursales'
    AND CONSTRAINT_NAME = 'fk_sucursales_country'
    AND CONSTRAINT_TYPE = 'FOREIGN KEY'
);
SET @sql_fk := IF(
  @fk_exists = 0,
  'ALTER TABLE `sucursales` ADD CONSTRAINT `fk_sucursales_country` FOREIGN KEY (`country_id`) REFERENCES `app_countries` (`id`) ON UPDATE CASCADE ON DELETE SET NULL',
  'SELECT 1'
);
PREPARE stmt_fk FROM @sql_fk;
EXECUTE stmt_fk;
DEALLOCATE PREPARE stmt_fk;
