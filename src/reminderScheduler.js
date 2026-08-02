const cron = require('node-cron');
const db = require('./db');
const logger = require('./logger');
const manager = require('./whatsappManager');

const DEFAULT_TEMPLATE =
  'Hola {cliente} 👋\n\nTe recordamos que tenés un turno en {empresa} a las {hora}.\n\n¡Te esperamos!';

// Turnos "activos": 0 Pendiente, 1 Pagada, 4 Confirmado (se excluyen 2 Cancelado y 3 Finalizado).
const ACTIVE_STATUSES = [0, 1, 4];

function fillTemplate(template, data) {
  return (template || DEFAULT_TEMPLATE).replace(/\{(\w+)\}/g, (match, key) => data[key] ?? '');
}

function formatHour(reservaStart) {
  return reservaStart ? String(reservaStart).slice(0, 5) : '';
}

async function findDueReminders(sucursalId, reminderMinutes) {
  const placeholders = ACTIVE_STATUSES.map(() => '?').join(', ');

  const [rows] = await db.query(
    `SELECT
        rd.id AS detalleId,
        rd.reserva_fecha,
        rd.reserva_start,
        c.nombre AS cliente_nombre,
        c.telefono AS cliente_telefono,
        st.nombrePublico AS empresa_nombre
      FROM reservas_detalles rd
      INNER JOIN reservas r ON r.id = rd.reservaId
      INNER JOIN clientes c ON c.id = r.clienteId
      LEFT JOIN settings st ON st.sucursalId = r.sucursalId
      LEFT JOIN whatsapp_reminder_log wl ON wl.reserva_detalle_id = rd.id
      WHERE r.sucursalId = ?
        AND rd.status IN (${placeholders})
        AND (rd.is_sobreturno IS NULL OR rd.is_sobreturno = 0)
        AND wl.id IS NULL
        AND c.telefono IS NOT NULL AND c.telefono <> ''
        AND TIMESTAMP(rd.reserva_fecha, rd.reserva_start) BETWEEN
            DATE_ADD(NOW(), INTERVAL ? MINUTE) AND DATE_ADD(NOW(), INTERVAL ? MINUTE)`,
    [sucursalId, ...ACTIVE_STATUSES, reminderMinutes, reminderMinutes + 1]
  );

  return rows;
}

async function logReminder(detalleId, sucursalId, status, error = null) {
  await db.query(
    `INSERT INTO whatsapp_reminder_log (reserva_detalle_id, sucursalId, status, error, sent_at)
     VALUES (?, ?, ?, ?, NOW())
     ON DUPLICATE KEY UPDATE status = ?, error = ?, sent_at = NOW()`,
    [detalleId, sucursalId, status, error, status, error]
  );
}

async function runOnce() {
  let sucursales = [];
  try {
    [sucursales] = await db.query(
      `SELECT sucursalId, reminder_minutes, message_template
         FROM whatsapp_sessions
        WHERE status = 'connected' AND reminder_enabled = 1`
    );
  } catch (e) {
    logger.error(`[Reminder] Error leyendo whatsapp_sessions: ${e.message}`);
    return;
  }

  for (const row of sucursales) {
    if (!manager.isConnected(row.sucursalId)) continue;

    let reservas = [];
    try {
      reservas = await findDueReminders(row.sucursalId, row.reminder_minutes || 60);
    } catch (e) {
      logger.error(`[Reminder] Error consultando reservas (sucursal ${row.sucursalId}): ${e.message}`);
      continue;
    }

    for (const reserva of reservas) {
      const mensaje = fillTemplate(row.message_template, {
        cliente: reserva.cliente_nombre || '',
        empresa: reserva.empresa_nombre || 'tu turno',
        hora: formatHour(reserva.reserva_start),
      });

      try {
        await manager.sendMessage(row.sucursalId, reserva.cliente_telefono, mensaje);
        await logReminder(reserva.detalleId, row.sucursalId, 'sent');
        logger.info(`[Reminder] Enviado a ${reserva.cliente_telefono} (sucursal ${row.sucursalId})`);
      } catch (e) {
        await logReminder(reserva.detalleId, row.sucursalId, 'failed', e.message);
        logger.warn(`[Reminder] Falló envío a ${reserva.cliente_telefono}: ${e.message}`);
      }
    }
  }
}

function start() {
  cron.schedule('* * * * *', () => {
    runOnce().catch((e) => logger.error(`[Reminder] Error en ciclo del scheduler: ${e.message}`));
  });
  logger.info('[Reminder] Scheduler de recordatorios iniciado (cada 1 minuto).');
}

module.exports = { start, runOnce };
