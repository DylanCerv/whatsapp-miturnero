const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  Browsers,
} = require('@whiskeysockets/baileys');

const logger = require('./logger');
const db = require('./db');
const { toJid } = require('./phone');

const SESSIONS_DIR = path.join(__dirname, '..', 'sessions');
if (!fs.existsSync(SESSIONS_DIR)) {
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
}

// sucursalId (string) -> { sock, status, qr, phone, generation, reconnectTimer }
const sessions = new Map();

function sessionPath(sucursalId) {
  return path.join(SESSIONS_DIR, String(sucursalId));
}

function clearSessionFolder(sucursalId) {
  const dir = sessionPath(sucursalId);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function updateDbStatus(sucursalId, fields) {
  const cols = Object.keys(fields);
  if (!cols.length) return;

  const values = cols.map((c) => fields[c]);
  const insertCols = ['sucursalId', ...cols, 'updated_at'];
  const insertPlaceholders = ['?', ...cols.map(() => '?'), 'NOW()'];
  const updateSet = cols.map((c) => `${c} = ?`).join(', ') + ', updated_at = NOW()';

  try {
    await db.query(
      `INSERT INTO whatsapp_sessions (${insertCols.join(', ')})
       VALUES (${insertPlaceholders.join(', ')})
       ON DUPLICATE KEY UPDATE ${updateSet}`,
      [sucursalId, ...values, ...values]
    );
  } catch (e) {
    logger.error(`[WA] No se pudo actualizar whatsapp_sessions (sucursal ${sucursalId}): ${e.message}`);
  }
}

function getSessionState(sucursalId) {
  const s = sessions.get(String(sucursalId));
  if (!s) return { status: 'disconnected', qr: null, phone: null };
  return { status: s.status, qr: s.qr, phone: s.phone };
}

function isConnected(sucursalId) {
  const s = sessions.get(String(sucursalId));
  return !!(s && s.status === 'connected' && s.sock);
}

function clearReconnectTimer(state) {
  if (state?.reconnectTimer) {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
  }
}

async function destroySocket(state) {
  if (!state?.sock) return;
  try {
    state.sock.ev.removeAllListeners();
    state.sock.end(undefined);
  } catch (_) {}
  state.sock = null;
}

async function startSession(sucursalId, { silent = false } = {}) {
  const key = String(sucursalId);
  const existing = sessions.get(key);

  if (existing) {
    if (existing.status === 'connected') {
      return getSessionState(sucursalId);
    }
    if (existing.status === 'qr_pending' && existing.qr) {
      return getSessionState(sucursalId);
    }
    // Sesión a medias: cerrar socket viejo y recrear con las mismas credenciales.
    clearReconnectTimer(existing);
    await destroySocket(existing);
    sessions.delete(key);
  }

  const state = {
    sock: null,
    status: 'connecting',
    qr: null,
    phone: null,
    generation: Date.now(),
    reconnectTimer: null,
  };
  sessions.set(key, state);
  if (!silent) await updateDbStatus(sucursalId, { status: 'connecting' });

  const generation = state.generation;
  const { state: authState, saveCreds } = await useMultiFileAuthState(sessionPath(sucursalId));
  const { version } = await fetchLatestBaileysVersion();

  let resolveFirstEvent;
  const firstEventPromise = new Promise((resolve) => {
    resolveFirstEvent = resolve;
  });

  const sock = makeWASocket({
    version,
    auth: authState,
    printQRInTerminal: false,
    browser: Browsers.ubuntu('Chrome'),
    syncFullHistory: false,
    markOnlineOnConnect: false,
    logger: logger.forBaileys({ module: 'baileys', sucursalId: key }),
    getMessage: async () => undefined,
  });

  state.sock = sock;
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    // Ignorar eventos de un socket viejo (reconexiones / reintentos).
    const current = sessions.get(key);
    if (!current || current.generation !== generation) return;

    const { connection, qr, lastDisconnect } = update;

    if (qr) {
      try {
        current.qr = await QRCode.toDataURL(qr);
        current.status = 'qr_pending';
        await updateDbStatus(sucursalId, { status: 'qr_pending' });
        if (resolveFirstEvent) {
          resolveFirstEvent('qr');
          resolveFirstEvent = null;
        }
      } catch (e) {
        logger.error(`[WA] No se pudo generar el QR (sucursal ${key}): ${e.message}`);
      }
    }

    if (connection === 'open') {
      current.status = 'connected';
      current.qr = null;

      const jid = sock.user?.id || '';
      const phone = jid.split(':')[0].split('@')[0];
      current.phone = phone;

      await updateDbStatus(sucursalId, {
        status: 'connected',
        phone_number: phone,
        last_connected_at: new Date(),
      });

      logger.info(`[WA] Sucursal ${key} conectada como ${phone}`);

      if (resolveFirstEvent) {
        resolveFirstEvent('open');
        resolveFirstEvent = null;
      }
      // No mandamos mensaje de bienvenida: WhatsApp suele expulsar el dispositivo
      // (device_removed) si se envía algo apenas se vincula.
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = statusCode === DisconnectReason.loggedOut;

      if (loggedOut) {
        clearReconnectTimer(current);
        current.status = 'disconnected';
        current.qr = null;
        sessions.delete(key);
        await updateDbStatus(sucursalId, { status: 'disconnected', phone_number: null });
        clearSessionFolder(sucursalId);
        logger.info(`[WA] Sucursal ${key} se desconectó (logout / device_removed). Sesión eliminada.`);
        return;
      }

      // 515 = restart required (normal justo después de escanear el QR).
      current.status = 'connecting';
      current.qr = null;
      await updateDbStatus(sucursalId, { status: 'connecting' });
      logger.warn(`[WA] Conexión perdida para sucursal ${key} (code ${statusCode}), reintentando en 3s...`);

      clearReconnectTimer(current);
      current.reconnectTimer = setTimeout(() => {
        startSession(sucursalId, { silent: true }).catch((e) => {
          logger.error(`[WA] Error reconectando sucursal ${key}: ${e.message}`);
        });
      }, 3000);
    }
  });

  if (!silent) {
    await Promise.race([
      firstEventPromise,
      new Promise((resolve) => setTimeout(() => resolve('timeout'), 25000)),
    ]);
  }

  return getSessionState(sucursalId);
}

async function disconnectSession(sucursalId) {
  const key = String(sucursalId);
  const existing = sessions.get(key);

  if (existing) {
    clearReconnectTimer(existing);
    try {
      if (existing.sock) await existing.sock.logout();
    } catch (e) {
      logger.warn(`[WA] Error al desloguear sucursal ${key}: ${e.message}`);
    }
    await destroySocket(existing);
  }

  sessions.delete(key);
  clearSessionFolder(sucursalId);
  await updateDbStatus(sucursalId, { status: 'disconnected', phone_number: null });

  return { status: 'disconnected', qr: null, phone: null };
}

async function sendMessage(sucursalId, phone, text) {
  const key = String(sucursalId);
  const s = sessions.get(key);

  if (!s || s.status !== 'connected' || !s.sock) {
    throw new Error('WhatsApp no está conectado para esta sucursal');
  }

  const jid = toJid(phone);
  if (!jid) throw new Error('Número de teléfono inválido');

  await s.sock.sendMessage(jid, { text });
}

async function restoreExistingSessions() {
  if (!fs.existsSync(SESSIONS_DIR)) return;

  const folders = fs
    .readdirSync(SESSIONS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  for (const sucursalId of folders) {
    const credsFile = path.join(sessionPath(sucursalId), 'creds.json');
    if (!fs.existsSync(credsFile)) {
      logger.warn(`[WA] Carpeta de sesión ${sucursalId} sin creds.json, se limpia.`);
      clearSessionFolder(sucursalId);
      continue;
    }

    try {
      logger.info(`[WA] Restaurando sesión existente para sucursal ${sucursalId}...`);
      await startSession(sucursalId, { silent: true });
    } catch (e) {
      logger.error(`[WA] Error restaurando sesión de sucursal ${sucursalId}: ${e.message}`);
    }
  }
}

module.exports = {
  startSession,
  disconnectSession,
  getSessionState,
  sendMessage,
  isConnected,
  restoreExistingSessions,
};
