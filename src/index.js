require('dotenv').config();
const logger = require('./logger');
const app = require('./server');
const manager = require('./whatsappManager');
const reminderScheduler = require('./reminderScheduler');

const PORT = Number(process.env.PORT || 4001);

(async () => {
  await manager.restoreExistingSessions();
  reminderScheduler.start();

  app.listen(PORT, '0.0.0.0', () => {
    logger.info(`[Server] Servicio de WhatsApp escuchando en http://0.0.0.0:${PORT}`);
  });
})().catch((e) => {
  logger.error(`[Server] Error fatal al iniciar: ${e.message}`);
  process.exit(1);
});
