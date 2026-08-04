/**
 * Formatea un Date como "YYYY-MM-DD HH:mm:ss" en una zona IANA
 * (ej. America/Guayaquil) sin depender de tablas de timezone de MySQL.
 */
function formatInTimeZone(date, timeZone) {
  const zone = timeZone || 'America/Argentina/Buenos_Aires';

  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);

    const get = (type) => parts.find((p) => p.type === type)?.value || '00';
    return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
  } catch (_) {
    // Fallback: UTC ISO truncado (mejor que romper el ciclo del cron).
    return date.toISOString().slice(0, 19).replace('T', ' ');
  }
}

function nowInTimeZone(timeZone) {
  return formatInTimeZone(new Date(), timeZone);
}

module.exports = { formatInTimeZone, nowInTimeZone };
