const cron = require('node-cron');
const db = require('./db');
const logger = require('./logger');
const manager = require('./whatsappManager');
const { nowInTimeZone } = require('./timezone');

// Coincide con format_id(..., 'reserva') de PHP (base 100000, pad 6).
const RESERVA_ID_BASE = 100000;
const RESERVA_ID_LENGTH = 6;

const DEFAULT_TIMEZONE = 'America/Argentina/Buenos_Aires';

// Turnos "activos": 0 Pendiente, 1 Pagada, 4 Confirmado (se excluyen 2 Cancelado y 3 Finalizado).
const ACTIVE_STATUSES = [0, 1, 4];

// Ventana en minutos: evita perder el envío si el cron se atrasa unos segundos.
const WINDOW_MINUTES = 5;

const REMINDER_SELECT = `
  rd.id AS detalleId,
  r.id AS reservaId,
  rd.reserva_fecha,
  rd.reserva_start,
  rd.title AS detalle_title,
  c.nombre AS cliente_nombre,
  c.telefono AS cliente_telefono,
  COALESCE(NULLIF(TRIM(st.nombrePublico), ''), s.empresaNombre) AS empresa_nombre,
  TRIM(CONCAT(
    COALESCE(s.empresaDireccion, ''),
    IF(s.empresaCiudad IS NULL OR TRIM(s.empresaCiudad) = '', '', CONCAT(' - ', s.empresaCiudad))
  )) AS direccion,
  COALESCE(NULLIF(TRIM(srv.titulo), ''), NULLIF(TRIM(rd.title), '')) AS servicio_nombre,
  TRIM(CONCAT(COALESCE(p.nombres, ''), ' ', COALESCE(p.apellidos, ''))) AS personal_nombre
`;

const REMINDER_JOINS = `
  FROM reservas_detalles rd
  INNER JOIN reservas r ON r.id = rd.reservaId
  INNER JOIN clientes c ON c.id = r.clienteId
  LEFT JOIN settings st ON st.sucursalId = r.sucursalId
  LEFT JOIN sucursales s ON s.id = r.sucursalId
  LEFT JOIN servicios srv ON srv.id = rd.servicioId
  LEFT JOIN personal p ON p.id = rd.personalId
  LEFT JOIN whatsapp_reminder_log wl ON wl.reserva_detalle_id = rd.id
`;

// =============================================================================
// TEMP TEST — usá UNO de los dos IDs (el otro dejalo en 0).
// 1) FORCE_TEST_MODE = true
// 2) FORCE_TEST_DETALLE_ID = reservas_detalles.id  Ó  FORCE_TEST_RESERVA_ID = reservas.id
// 3) Reiniciá el servicio. Envía 1 vez (si ya está en whatsapp_reminder_log, no reenvía).
// 4) Volvé todo a false / 0 cuando termines.
// =============================================================================
const FORCE_TEST_MODE = false;
const FORCE_TEST_DETALLE_ID = 0; // reservas_detalles.id
const FORCE_TEST_RESERVA_ID = 13486; // reservas.id
// =============================================================================

function fillTemplate(template, data) {
  return String(template).replace(/\{(\w+)\}/g, (match, key) => data[key] ?? '');
}

function formatHour(reservaStart) {
  return reservaStart ? String(reservaStart).slice(0, 5) : '';
}

function formatReservaId(reservaId) {
  const n = Number(reservaId) || 0;
  return String(RESERVA_ID_BASE + n).padStart(RESERVA_ID_LENGTH, '0');
}

function formatFecha(reservaFecha) {
  if (!reservaFecha) return '';
  const d = reservaFecha instanceof Date ? reservaFecha : new Date(reservaFecha);
  if (Number.isNaN(d.getTime())) {
    return String(reservaFecha).slice(0, 10);
  }
  // Fecha DATE de MySQL llega como UTC medianoche; usar UTC para no correr el día.
  return new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

/**
 * Mensaje presentable (estilo confirmación por email).
 * Si hay message_template custom en DB, se usa con placeholders.
 */
function buildReminderMessage(customTemplate, data) {
  if (customTemplate && String(customTemplate).trim()) {
    return fillTemplate(customTemplate, data);
  }

  const lines = [
    `Hola ${data.cliente} 👋`,
    '',
    `Te recordamos tu turno en *${data.empresa}*.`,
    '',
    '📋 *Detalle de tu reserva*',
    `• N° Reserva: *${data.reserva}*`,
    `• Fecha: ${data.fecha}`,
    `• Hora: ${data.hora}`,
  ];

  if (data.servicio) lines.push(`• Servicio: ${data.servicio}`);
  if (data.profesional) lines.push(`• Profesional: ${data.profesional}`);

  lines.push('');
  if (data.direccion) {
    lines.push(`📍 Te esperamos en: ${data.direccion}`);
    lines.push('');
  }
  lines.push('Presentá el N° de reserva al llegar.');
  lines.push('¡Te esperamos!');

  return lines.join('\n');
}

function reminderDataFromRow(reserva) {
  return {
    cliente: (reserva.cliente_nombre || '').trim(),
    empresa: (reserva.empresa_nombre || 'tu negocio').trim(),
    hora: formatHour(reserva.reserva_start),
    fecha: formatFecha(reserva.reserva_fecha),
    reserva: formatReservaId(reserva.reservaId),
    servicio: (reserva.servicio_nombre || '').trim(),
    profesional: (reserva.personal_nombre || '').trim(),
    direccion: (reserva.direccion || '').trim(),
  };
}

/**
 * Busca turnos que caen entre [nowLocal + (reminderMinutes - WINDOW), nowLocal + reminderMinutes].
 * La ventana mira hacia atrás para no perder el envío si el cron se atrasa unos minutos.
 * `nowLocal` es la hora de reloj del país de la sucursal (no UTC del servidor MySQL).
 */
async function findDueReminders(sucursalId, reminderMinutes, nowLocal) {
  const placeholders = ACTIVE_STATUSES.map(() => '?').join(', ');

  if (FORCE_TEST_MODE) {
    const detalleId = Number(FORCE_TEST_DETALLE_ID) || 0;
    const reservaId = Number(FORCE_TEST_RESERVA_ID) || 0;
    if (detalleId <= 0 && reservaId <= 0) {
      logger.warn(
        '[Reminder] FORCE_TEST_MODE ON pero falta ID. Seteá FORCE_TEST_DETALLE_ID o FORCE_TEST_RESERVA_ID. No se envía nada.'
      );
      return [];
    }

    // Solo esa reserva (por detalle y/o por reserva). Sin ventana de tiempo. Respeta reminder_log.
    const idClause =
      detalleId > 0 && reservaId > 0
        ? 'AND rd.id = ? AND r.id = ?'
        : detalleId > 0
          ? 'AND rd.id = ?'
          : 'AND r.id = ?';
    const idParams =
      detalleId > 0 && reservaId > 0
        ? [detalleId, reservaId]
        : detalleId > 0
          ? [detalleId]
          : [reservaId];

    const [rows] = await db.query(
      `SELECT ${REMINDER_SELECT}
       ${REMINDER_JOINS}
       WHERE r.sucursalId = ?
         ${idClause}
         AND rd.status IN (${placeholders})
         AND wl.id IS NULL
         AND c.telefono IS NOT NULL AND c.telefono <> ''
       ORDER BY rd.reserva_fecha, rd.reserva_start
       LIMIT 1`,
      [sucursalId, ...idParams, ...ACTIVE_STATUSES]
    );
    return rows;
  }

  const fromMinutes = Math.max(0, reminderMinutes - WINDOW_MINUTES);
  const toMinutes = reminderMinutes;

  const [rows] = await db.query(
    `SELECT ${REMINDER_SELECT}
     ${REMINDER_JOINS}
     WHERE r.sucursalId = ?
       AND rd.status IN (${placeholders})
       AND (rd.is_sobreturno IS NULL OR rd.is_sobreturno = 0)
       AND wl.id IS NULL
       AND c.telefono IS NOT NULL AND c.telefono <> ''
       AND TIMESTAMP(rd.reserva_fecha, rd.reserva_start) BETWEEN
           DATE_ADD(?, INTERVAL ? MINUTE) AND DATE_ADD(?, INTERVAL ? MINUTE)`,
    [sucursalId, ...ACTIVE_STATUSES, nowLocal, fromMinutes, nowLocal, toMinutes]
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
      `SELECT
          ws.sucursalId,
          ws.reminder_minutes,
          ws.message_template,
          COALESCE(ac.timezone, ?) AS timezone,
          ac.name AS country_name
         FROM whatsapp_sessions ws
         LEFT JOIN sucursales s ON s.id = ws.sucursalId
         LEFT JOIN app_countries ac ON ac.id = s.country_id AND ac.is_active = 1
        WHERE ws.status = 'connected' AND ws.reminder_enabled = 1`,
      [DEFAULT_TIMEZONE]
    );
  } catch (e) {
    logger.error(`[Reminder] Error leyendo whatsapp_sessions: ${e.message}`);
    return;
  }

  for (const row of sucursales) {
    if (!manager.isConnected(row.sucursalId)) continue;

    const timezone = row.timezone || DEFAULT_TIMEZONE;
    const nowLocal = nowInTimeZone(timezone);
    const reminderMinutes = row.reminder_minutes || 60;

    let reservas = [];
    try {
      reservas = await findDueReminders(row.sucursalId, reminderMinutes, nowLocal);
    } catch (e) {
      logger.error(`[Reminder] Error consultando reservas (sucursal ${row.sucursalId}): ${e.message}`);
      continue;
    }

    if (reservas.length) {
      logger.info(
        `[Reminder] Sucursal ${row.sucursalId} (${row.country_name || timezone}) ` +
          `now=${nowLocal} window=+${Math.max(0, reminderMinutes - WINDOW_MINUTES)}..+${reminderMinutes}min → ${reservas.length} turno(s)` +
          (FORCE_TEST_MODE ? ' [FORCE_TEST]' : '')
      );
    }

    for (const reserva of reservas) {
      const mensaje = buildReminderMessage(row.message_template, reminderDataFromRow(reserva));

      try {
        await manager.sendMessage(row.sucursalId, reserva.cliente_telefono, mensaje);
        await logReminder(reserva.detalleId, row.sucursalId, 'sent');
        logger.info(`[Reminder] Enviado a ${reserva.cliente_telefono} (sucursal ${row.sucursalId})`);
      } catch (e) {
        // Errores de conexión/sesión: no dejar log permanente (bloquea reintentos).
        const transient = /no está conectado|timed out|ECONN|rate.?limit/i.test(e.message || '');
        if (!transient) {
          await logReminder(reserva.detalleId, row.sucursalId, 'failed', e.message);
        }
        logger.warn(`[Reminder] Falló envío a ${reserva.cliente_telefono}: ${e.message}`);
      }
    }
  }
}

function start() {
  if (FORCE_TEST_MODE) {
    // Cada 10 segundos mientras FORCE_TEST_MODE = true
    cron.schedule('*/10 * * * * *', () => {
      runOnce().catch((e) => logger.error(`[Reminder] Error en ciclo del scheduler: ${e.message}`));
    });
    logger.warn(
      `[Reminder] FORCE_TEST_MODE ON — detalleId=${FORCE_TEST_DETALLE_ID || 0} reservaId=${FORCE_TEST_RESERVA_ID || 0}, cron cada 10s. ` +
        'Volvé FORCE_TEST_MODE a false y los IDs a 0 después de probar.'
    );
    return;
  }

  cron.schedule('* * * * *', () => {
    runOnce().catch((e) => logger.error(`[Reminder] Error en ciclo del scheduler: ${e.message}`));
  });
  logger.info('[Reminder] Scheduler de recordatorios iniciado (cada 1 minuto, TZ por sucursal).');
}

module.exports = { start, runOnce };
