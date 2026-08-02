-- Ejecutar una sola vez en la base de datos de Mi Turnero (phpMyAdmin o `mysql < 001_whatsapp_tables.sql`).

CREATE TABLE IF NOT EXISTS `whatsapp_sessions` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `sucursalId` INT UNSIGNED NOT NULL,
  `status` ENUM('disconnected','connecting','qr_pending','connected') NOT NULL DEFAULT 'disconnected',
  `phone_number` VARCHAR(30) DEFAULT NULL,
  `reminder_enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `reminder_minutes` INT UNSIGNED NOT NULL DEFAULT 60,
  `message_template` TEXT DEFAULT NULL,
  `last_connected_at` DATETIME DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_whatsapp_sessions_sucursal` (`sucursalId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `whatsapp_reminder_log` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `reserva_detalle_id` INT UNSIGNED NOT NULL,
  `sucursalId` INT UNSIGNED NOT NULL,
  `status` ENUM('sent','failed') NOT NULL,
  `error` TEXT DEFAULT NULL,
  `sent_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_whatsapp_reminder_detalle` (`reserva_detalle_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
