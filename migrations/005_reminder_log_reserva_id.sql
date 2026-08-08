-- Cambia whatsapp_reminder_log para guardar reservas.id (no reservas_detalles.id).
-- Ejecutar una vez en la base de Mi Turnero.

ALTER TABLE `whatsapp_reminder_log`
  ADD COLUMN `reserva_id` INT UNSIGNED NULL AFTER `id`;

UPDATE `whatsapp_reminder_log` wl
INNER JOIN `reservas_detalles` rd ON rd.id = wl.`reserva_detalle_id`
SET wl.`reserva_id` = rd.`reservaId`;

-- Si hubo varios detalles de la misma reserva, dejar un solo registro.
DELETE wl1 FROM `whatsapp_reminder_log` wl1
INNER JOIN `whatsapp_reminder_log` wl2
  ON wl1.`reserva_id` = wl2.`reserva_id`
 AND wl1.`id` > wl2.`id`
WHERE wl1.`reserva_id` IS NOT NULL;

DELETE FROM `whatsapp_reminder_log` WHERE `reserva_id` IS NULL;

ALTER TABLE `whatsapp_reminder_log`
  DROP INDEX `uq_whatsapp_reminder_detalle`,
  DROP COLUMN `reserva_detalle_id`,
  MODIFY COLUMN `reserva_id` INT UNSIGNED NOT NULL,
  ADD UNIQUE KEY `uq_whatsapp_reminder_reserva` (`reserva_id`);
