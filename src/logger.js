require('dotenv').config();
const pino = require('pino');

const level = process.env.LOG_LEVEL || 'info';

const logger = pino({
  level,
  // Menos ruido en consola: sin pid/hostname en cada línea.
  base: undefined,
  timestamp: pino.stdTimeFunctions.isoTime,
});

/**
 * Logger para Baileys. Por defecto silent: evita el flood de
 * "sent retry receipt" / "failed to decrypt message".
 * Subí el nivel con BAILEYS_LOG_LEVEL=error|warn|info si necesitás depurar.
 */
logger.forBaileys = (bindings = {}) =>
  logger.child(bindings, { level: process.env.BAILEYS_LOG_LEVEL || 'silent' });

module.exports = logger;
