require('dotenv').config();
const express = require('express');
const logger = require('./logger');
const manager = require('./whatsappManager');

const app = express();
app.use(express.json());

const API_KEY = process.env.API_KEY;

app.use((req, res, next) => {
  if (req.path === '/health') return next();

  const key = req.get('x-api-key');
  if (!API_KEY || key !== API_KEY) {
    return res.status(401).json({ ok: false, error: 'unauthorized' });
  }
  next();
});

app.get('/health', (req, res) => res.json({ ok: true }));

app.post('/api/sessions/:sucursalId/connect', async (req, res) => {
  try {
    const state = await manager.startSession(req.params.sucursalId);
    res.json({ ok: true, ...state });
  } catch (e) {
    logger.error(`[HTTP] connect error: ${e.message}`);
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/sessions/:sucursalId/status', (req, res) => {
  const state = manager.getSessionState(req.params.sucursalId);
  res.json({ ok: true, ...state });
});

app.post('/api/sessions/:sucursalId/disconnect', async (req, res) => {
  try {
    const state = await manager.disconnectSession(req.params.sucursalId);
    res.json({ ok: true, ...state });
  } catch (e) {
    logger.error(`[HTTP] disconnect error: ${e.message}`);
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/sessions/:sucursalId/send-test', async (req, res) => {
  try {
    const { phone, message } = req.body || {};
    await manager.sendMessage(req.params.sucursalId, phone, message || 'Mensaje de prueba desde Mi Turnero.');
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

module.exports = app;
