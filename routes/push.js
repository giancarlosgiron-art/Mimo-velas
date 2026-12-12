// Avisos al celular (Web Push): cuando llega un pedido del catálogo suena en el teléfono de cada
// persona del panel que tocó "Activar avisos". Gratis: no usa servicios pagados.
// Las llaves VAPID se crean solas la primera vez y quedan en app_settings 'push_vapid'.
const express = require('express');
const webpush = require('web-push');
const { pool } = require('../db/database');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();
let ready = null;

async function keys() {
  if (ready) return ready;
  ready = (async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS push_subs (
      endpoint TEXT PRIMARY KEY, sub JSONB NOT NULL, user_id INTEGER, device TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);
    let { rows } = await pool.query("SELECT value FROM app_settings WHERE key='push_vapid'");
    let k = rows[0]?.value;
    if (!k?.publicKey) {
      k = webpush.generateVAPIDKeys();
      await pool.query("INSERT INTO app_settings (key,value) VALUES ('push_vapid',$1) ON CONFLICT (key) DO NOTHING", [JSON.stringify(k)]);
      ({ rows } = await pool.query("SELECT value FROM app_settings WHERE key='push_vapid'"));
      k = rows[0].value;
    }
    webpush.setVapidDetails(process.env.PUSH_CONTACT || (process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : 'mailto:avisos@example.com'), k.publicKey, k.privateKey);
    return k;
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

router.use(authMiddleware);

router.get('/key', async (req, res) => {
  try { res.json({ publicKey: (await keys()).publicKey }); } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/subscribe', async (req, res) => {
  try {
    await keys();
    const sub = req.body?.subscription;
    if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint)) return res.status(400).json({ error: 'Suscripción inválida' });
    await pool.query(`INSERT INTO push_subs (endpoint, sub, user_id, device) VALUES ($1,$2,$3,$4)
      ON CONFLICT (endpoint) DO UPDATE SET sub=$2, user_id=$3, device=$4`,
      [sub.endpoint, JSON.stringify(sub), req.user.id || null, String(req.body.device || '').slice(0, 80)]);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/unsubscribe', async (req, res) => {
  try { await keys(); await pool.query('DELETE FROM push_subs WHERE endpoint=$1', [req.body?.endpoint || '']); res.json({ ok: true }); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/test', async (req, res) => {
  try {
    const n = await notifyAll({ title: '🔔 Avisos activados', body: 'Así te va a llegar cada pedido nuevo.', url: '/' });
    res.json({ ok: true, sent: n });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Manda el aviso a todos los teléfonos suscritos. Nunca lanza error (no debe romper un pedido).
async function notifyAll(payload) {
  try {
    await keys();
    const { rows } = await pool.query('SELECT endpoint, sub FROM push_subs');
    let sent = 0;
    await Promise.all(rows.map(async (r) => {
      try { await webpush.sendNotification(r.sub, JSON.stringify(payload), { TTL: 86400, urgency: 'high' }); sent++; }
      catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) await pool.query('DELETE FROM push_subs WHERE endpoint=$1', [r.endpoint]);
        else console.error('push:', e.statusCode || '', e.body || e.message);
      }
    }));
    return sent;
  } catch (e) { console.error('push:', e.message); return 0; }
}

module.exports = router;
module.exports.notifyAll = notifyAll;
