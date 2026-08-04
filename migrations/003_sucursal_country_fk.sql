-- Relaciona sucursales.country_id con app_countries.id.
-- ON DELETE SET NULL: si se borrara un país del catálogo, la sucursal no se elimina.
-- ON UPDATE CASCADE: si cambia el id del país (raro), se propaga.

-- Solo aplica si aún no existe la FK.
SET @fk_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'sucursales'
    AND CONSTRAINT_NAME = 'fk_sucursales_country'
    AND CONSTRAINT_TYPE = 'FOREIGN KEY'
);

SET @sql := IF(
  @fk_exists = 0,
  'ALTER TABLE `sucursales`
     ADD CONSTRAINT `fk_sucursales_country`
     FOREIGN KEY (`country_id`) REFERENCES `app_countries` (`id`)
     ON UPDATE CASCADE
     ON DELETE SET NULL',
  'SELECT 1'
);

PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
