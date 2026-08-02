/**
 * Mi Turnero ya guarda los teléfonos de clientes en formato internacional
 * (se usan directamente en enlaces `wa.me/...` en otras partes del sistema).
 * Aquí solo nos quedamos con los dígitos para armar el JID de WhatsApp.
 */
function normalizePhone(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, '');
  return digits.length >= 8 ? digits : null;
}

function toJid(raw) {
  const digits = normalizePhone(raw);
  return digits ? `${digits}@s.whatsapp.net` : null;
}

module.exports = { normalizePhone, toJid };
