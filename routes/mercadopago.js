// Mercado Pago con el monto ya puesto: por cada pedido del catálogo se crea un "link de pago"
// (preferencia de Checkout Pro) con el total exacto. Cuando el cliente paga, Mercado Pago avisa
// aquí (webhook) y el pedido queda con el abono pagado + aviso al celular.
// Necesita la variable de entorno MP_ACCESS_TOKEN (Access Token de producción de Mercado Pago),
// que pone la dueña en Railway. Sin ella, el catálogo usa el link fijo de "Medios de pago".
const express = require('express');
const pool = require('../db/database');
const push = require('./push');

const router = express.Router();
const API = process.env.MP_API_BASE || 'https://api.mercadopago.com'; // MP_API_BASE: solo para pruebas
const token = () => (process.env.MP_ACCESS_TOKEN || '').trim();
const enabled = () => !!token();

async function mp(path, opts = {}) {
  const res = await fetch(API + path, {
    ...opts,
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Mercado Pago ${res.status}`);
  return data;
}

// Crea el pago de un pedido. Devuelve la URL de pago o null (si no está configurado o falla).
async function createPayment({ orderId, total, title, back, notifyBase }) {
  if (!enabled() || !(total > 0)) return null;
  try {
    const pref = await mp('/checkout/preferences', {
      method: 'POST',
      body: JSON.stringify({
        items: [{ id: String(orderId), title: String(title).slice(0, 250), quantity: 1, unit_price: Math.round(total), currency_id: 'CLP' }],
        external_reference: String(orderId),
        statement_descriptor: 'MIMO',
        ...(back ? { back_urls: { success: back, pending: back, failure: back }, auto_return: 'approved' } : {}),
        ...(notifyBase ? { notification_url: `${notifyBase}/api/mercadopago/webhook` } : {}),
      }),
    });
    return pref.init_point || null;
  } catch (e) {
    console.error('mercadopago:', e.message);
    return null;
  }
}

// Revisa si el Access Token funciona (no crea nada; solo responde sí/no)
let lastCheck = { at: 0, data: null };
router.get('/status', async (req, res) => {
  if (!enabled()) return res.json({ configured: false, ok: false });
  if (Date.now() - lastCheck.at < 60000 && lastCheck.data) return res.json(lastCheck.data);
  let data;
  try {
    const me = await mp('/users/me');
    data = { configured: true, ok: true, live: !String(token()).startsWith('TEST-'), site: me.site_id || null };
  } catch (e) { data = { configured: true, ok: false, error: e.message.slice(0, 120) }; }
  lastCheck = { at: Date.now(), data };
  res.json(data);
});

// Mercado Pago avisa con el id del pago; se consulta a Mercado Pago (así nadie puede inventar un pago)
router.post('/webhook', async (req, res) => {
  res.sendStatus(200);
  try {
    if (!enabled()) return;
    const type = req.body?.type || req.query.type || req.query.topic;
    const id = req.body?.data?.id || req.query['data.id'] || req.query.id;
    if (type !== 'payment' || !id) return;
    const p = await mp(`/v1/payments/${encodeURIComponent(id)}`);
    const orderId = parseInt(p.external_reference);
    if (p.status !== 'approved' || !orderId) return;
    const amount = Number(p.transaction_amount) || 0;
    // Solo una vez por pago
    const mark = `💰 Pagado con Mercado Pago (pago ${p.id})`;
    const { rows } = await pool.query(
      `UPDATE orders SET deposit = LEAST(total, COALESCE(deposit,0) + $2),
         notes = CASE WHEN COALESCE(notes,'') = '' THEN $3 ELSE notes || E'\\n' || $3 END,
         updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND POSITION($4 IN COALESCE(notes,'')) = 0
       RETURNING id, contact_name, total`,
      [orderId, amount, mark, `pago ${p.id})`]);
    if (!rows.length) return;
    const o = rows[0];
    const money = `$${Math.round(amount).toLocaleString('es-CL')}`;
    await pool.query('INSERT INTO notifications (type,title,message,link) VALUES ($1,$2,$3,$4)',
      ['success', `💰 Pago recibido · Pedido #${orderId}`, `${o.contact_name || 'Cliente'} pagó ${money} con Mercado Pago`, '/orders']);
    push.notifyAll({ title: `💰 Pago recibido · ${money}`, body: `Pedido #${orderId} · ${o.contact_name || 'Cliente del catálogo'} pagó con Mercado Pago`, url: '/?page=orders', tag: `pay-${orderId}` });
  } catch (e) { console.error('mercadopago webhook:', e.message); }
});

module.exports = router;
module.exports.createPayment = createPayment;
module.exports.enabled = enabled;
