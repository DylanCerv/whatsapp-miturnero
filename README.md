# Mi Turnero — Servicio de WhatsApp (gratuito, con QR)

Este servicio permite que cada barbería conecte **su propio número de WhatsApp normal**
(no requiere WhatsApp Business ni pagarle nada a Meta) escaneando un código QR desde
`Personalizar → WhatsApp Recordatorios`. Una vez conectado, envía automáticamente los
recordatorios de turnos a los clientes.

Usa [Baileys](https://github.com/WhiskeySockets/Baileys) (integración no oficial de
WhatsApp Web). Por eso necesita quedar corriendo **las 24 horas** en un VPS.

## ¿Por qué un VPS y no el hosting compartido?

El hosting de PHP (Hostinger) no permite procesos Node.js permanentes. Este servicio
necesita:
- Node.js 18+
- Un proceso corriendo siempre (PM2 se encarga de reiniciarlo si se cae o si el VPS reinicia)
- Acceso a la misma base de datos MySQL de Mi Turnero

## 1. Base de datos (ya hecho)

Las tablas `whatsapp_sessions` y `whatsapp_reminder_log` ya fueron creadas en la base
de datos de producción (`migrations/001_whatsapp_tables.sql` ya se ejecutó). No hace
falta correrlo de nuevo. Si alguna vez necesitás recrearlas en otra base, ese es el
script a usar.

## 2. Instalar en el VPS

El archivo `.env` de esta carpeta **ya tiene** las credenciales reales (las mismas que
usa `app/config/config.php`) y la misma `API_KEY` que ya está puesta en `config.php`.
No tenés que escribir nada ahí; solo copiar la carpeta completa al VPS tal cual está
(incluido `.env`).

```bash
# Node.js 18+ (ejemplo con nvm)
curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
nvm install 20

# Copiar esta carpeta ("services/whatsapp") al VPS, por ejemplo a /opt/miturnero-whatsapp
cd /opt/miturnero-whatsapp
npm install
```

Ya probé localmente que el servicio conecta bien a la base de datos real de Hostinger
(`srv1319.hstgr.io`) desde afuera, así que debería funcionar igual desde el VPS. Si el
VPS no puede llegar a esa base (firewall, IP no habilitada), avisame la IP pública del
VPS y quizás haya que habilitarla en Hostinger → Bases de datos → Acceso remoto.

## 3. Mantenerlo corriendo 24/7 con PM2

```bash
npm install -g pm2

pm2 start ecosystem.config.js
pm2 save
pm2 startup   # sigue las instrucciones que te imprime (arranca solo si el VPS reinicia)
```

Comandos útiles:

```bash
pm2 status
pm2 logs miturnero-whatsapp
pm2 restart miturnero-whatsapp
```

## 4. Conectar PHP con este servicio

En `app/config/config.php` ya están definidas:

```php
define('NODE_WHATSAPP_URL', 'http://127.0.0.1:4001');
define('NODE_WHATSAPP_API_KEY', '...');
```

Si PHP y este servicio corren en **el mismo servidor**, no hay que tocar nada más
(el servicio solo escucha en `127.0.0.1`, no queda expuesto a internet).

Si corrieran en servidores distintos, cambiá `NODE_WHATSAPP_URL` por la IP privada
del VPS y abrí el puerto solo para la IP del servidor de PHP (nunca lo dejes abierto
a todo internet, ya que da acceso a enviar WhatsApps).

## 5. Usarlo

1. En el panel: `Personalizar → WhatsApp Recordatorios → Conectar WhatsApp`.
2. Se muestra un QR. Se escanea desde **el WhatsApp del celular de la barbería**
   (Ajustes → Dispositivos vinculados → Vincular dispositivo).
3. Al conectar, el servicio manda un mensaje de confirmación a ese mismo número.
4. Se activa el toggle "Recordatorio automático" y se elige la anticipación
   (30 min / 1 h / 2 h).
5. Cada minuto, el servicio revisa los turnos de todas las sucursales conectadas
   y manda el recordatorio cuando corresponde (no repite el mismo turno dos veces).

## Notas y límites importantes

- **No es la API oficial de Meta.** Es la misma técnica que usa WhatsApp Web. Funciona
  con cualquier número (personal o Business), sin crear cuenta empresarial ni pagar.
- El celular del negocio debe seguir teniendo WhatsApp instalado y con internet
  (igual que WhatsApp Web normal). Si el celular está muchos días sin internet,
  puede pedir volver a escanear el QR.
- Hay riesgo de que Meta banee o desconecte el número si detecta uso automatizado
  agresivo (muchos mensajes salientes, mensajes idénticos masivos, etc.). Para
  minimizarlo, este servicio solo manda recordatorios reales de turnos reales,
  no mensajes masivos ni publicitarios.
- Las sesiones (credenciales de WhatsApp) se guardan en `sessions/<sucursalId>/`
  en el propio VPS. **No se suben a git** (están en `.gitignore`) y no viajan a
  ningún lado: solo las usa este proceso para reconectarse solo, sin pedir el QR
  de nuevo cada vez que se reinicia.
