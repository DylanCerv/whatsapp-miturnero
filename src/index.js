require('dotenv').config();
const logger = require('./logger');
const app = require('./server');
const manager = require('./whatsappManager');
const reminderScheduler = require('./reminderScheduler');

const PORT = process.env.PORT || 4001;

(async () => {
  await manager.restoreExistingSessions();
  reminderScheduler.start();

  // Solo localhost: PHP le habla por dentro del mismo servidor, nunca se expone a internet.
  app.listen(PORT, '127.0.0.1', () => {
    logger.info(`[Server] Servicio de WhatsApp escuchando en http://127.0.0.1:${PORT}`);
  });
})().catch((e) => {
  logger.error(`[Server] Error fatal al iniciar: ${e.message}`);
  process.exit(1);
});
