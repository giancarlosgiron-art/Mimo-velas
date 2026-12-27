const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const pool = require('../db/database');
const ruleta = require('./ruleta');
const push = require('./push');
const mercadopago = require('./mercadopago');

// Pedidos que llegan desde el catálogo al tocar "Pedir por WhatsApp".
// Quedan en el panel (Pedidos) como "Pedido web", con su número, para cruzarlos con el WhatsApp.
// Los precios de las velas se recalculan aquí con los del inventario (no se confía en el navegador).

// Límite simple contra abusos: 10 pedidos por hora por IP
const hits = new Map();
function tooMany(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < 3600_000);
  list.push(now);
  hits.set(ip, list);
  return list.length > 10;
}

const clip = (v, n) => String(v ?? '').trim().slice(0, n);

// Foto de "Arma tu vela": solo JPEG de verdad y de tamaño razonable; si no, el pedido sigue sin foto
function leerFoto(v) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/.exec(typeof v === 'string' && v.length < 280_000 ? v : '');
  const buf = m && Buffer.from(m[1], 'base64');
  return buf && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff ? buf : null;
}

router.get('/foto/:token', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT data FROM order_photos WHERE token=$1', [req.params.token]);
    if (!rows[0]) return res.status(404).end();
    res.set({ 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000, immutable' });
    res.send(Buffer.from(rows[0].data));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/', async (req, res) => {
  try {
    if (tooMany(req.ip || 'x')) return res.status(429).json({ error: 'Demasiados pedidos seguidos. Intenta en un rato.' });
    const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 30) : [];
    if (!items.length) return res.status(400).json({ error: 'El pedido está vacío' });

    const ids = items.map(i => parseInt(i.id)).filter(id => id > 0);
    const { rows: products } = ids.length
      ? await pool.query('SELECT id, name, sale_price, formats, gift_box, gift_box_price FROM products WHERE id = ANY($1)', [ids])
      : { rows: [] };

    const lines = [];
    for (const it of items) {
      const qty = Math.min(50, Math.max(1, parseInt(it.quantity) || 1));
      const id = parseInt(it.id);
      const product = products.find(p => p.id === id);
      // Velas del inventario: precio del sistema. "Arma tu vela" (id -1): precio calculado en la página, acotado.
      // Si tiene formatos (ej. 4 o 6 figuras), vale el precio del formato elegido
      const format = product && Array.isArray(product.formats) ? product.formats.find(f => f.name === it.format) : null;
      // Caja de regalo: solo si la vela la ofrece, con el precio del panel
      const gift = !!(it.gift_box && product && product.gift_box);
      const price = (format ? Number(format.price)
        : product ? Number(product.sale_price) : Math.min(500000, Math.max(0, parseInt(it.price) || 0)))
        + (gift ? Number(product.gift_box_price) || 0 : 0);
      const name = product ? product.name : clip(it.name, 120) || 'Vela';
      const details = clip(it.details, 300);
      // Paquetes donde el cliente eligió varios aromas: ya vienen en el detalle
      const aromaNote = it.aroma ? `Aroma: ${clip(it.aroma, 60)}` : /Aromas:/.test(details) ? '' : 'Aroma a elección';
      // Paquetes de regalo: lo elegido viene en el detalle; no llevan "aroma a elección"
      const notes = [it.pack ? '' : aromaNote, details, gift && !/caja de regalo/i.test(details) ? '🎁 Con caja de regalo' : ''].filter(Boolean).join(' · ');
      lines.push({ product_id: product ? product.id : null, name, qty, price, notes, foto: id === -1 && lines.filter(l => l.foto).length < 8 ? leerFoto(it.photo) : null });
    }

    const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
    // Código de la ruleta: se revisa aquí (no se confía en el navegador) y se marca como usado
    let promo = null, codigoError = null;
    if (req.body.codigo) {
      // El cupón de primera compra se revisa con el WhatsApp del cliente; los personales se marcan como usados
      const chk = await ruleta.checkCode(req.body.codigo, pool, clip(req.body.phone, 40));
      if (!chk.ok) codigoError = chk.error;
      else if (chk.primera) promo = chk;
      else if (await ruleta.claimCode(chk.codigo, 'Pedido web')) promo = chk;
      else codigoError = 'Este código ya se usó.';
    }
    const discount = promo?.pct ? Math.round(subtotal * promo.pct / 100) : 0;
    const total = subtotal - discount;
    const promoLine = promo ? `🎟️ Código ${promo.codigo}: ${promo.titulo}${discount ? ` (−$${discount.toLocaleString('es-CL')})` : ''}` : '';
    const description = lines.map(l => `${l.qty} × ${l.name} (${l.notes})`).concat(promoLine ? [promoLine] : []).join('\n');
    const contact = clip(req.body.name, 80);
    // WhatsApp del cliente (por si su mensaje no llega) y cómo quiere pagar
    const phone = clip(req.body.phone, 40).replace(/[^\d+ ()-]/g, '');
    const payment = clip(req.body.payment, 60);
    const { rows } = await pool.query(
      `INSERT INTO orders (type, status, subtotal, total, deposit, description, notes, contact_name, source, contact_phone, payment_method, discount, promo_code)
       VALUES ('web','pending',$1,$7,0,$2,$3,$4,'catalogo',$5,$6,$8,$9) RETURNING id`,
      [subtotal, description, clip(req.body.note, 500), contact || null, phone || null, payment || null, total, discount, promo?.codigo || null]);
    const orderId = rows[0].id;
    if (promo && !promo.primera) await pool.query('UPDATE ruleta_participantes SET canje_ref=$2 WHERE codigo=$1', [promo.codigo, `Pedido web #${orderId}`]);
    for (const l of lines) {
      let photo = null;
      if (l.foto) {
        // La foto es un extra: si falla, el pedido entra igual
        try {
          const token = crypto.randomBytes(16).toString('hex');
          await pool.query('INSERT INTO order_photos (token, order_id, data) VALUES ($1,$2,$3)', [token, orderId, l.foto]);
          photo = `/api/web-orders/foto/${token}`;
        } catch (e) { console.error('Foto del pedido:', e.message); }
      }
      await pool.query('INSERT INTO order_items (order_id,product_id,product_name,quantity,unit_price,notes,photo) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [orderId, l.product_id, l.name, l.qty, l.price, l.notes, photo]);
    }
    await pool.query('INSERT INTO notifications (type,title,message,link) VALUES ($1,$2,$3,$4)',
      ['info', `🛍️ Pedido web #${orderId}`, `${contact || 'Cliente del catálogo'} · ${lines.length} ${lines.length === 1 ? 'vela' : 'velas'}`, '/orders']);
    // Aviso al celular de quienes atienden (no espera: el cliente no debe quedar esperando)
    const units = lines.reduce((n, l) => n + l.qty, 0);
    push.notifyAll({
      title: `🛍️ Nuevo pedido #${orderId} · $${total.toLocaleString('es-CL')}`,
      body: `${contact || 'Cliente del catálogo'} · ${units} ${units === 1 ? 'producto' : 'productos'}${payment ? ` · ${payment}` : ''}\n${lines.slice(0, 3).map(l => `${l.qty} × ${l.name}`).join(', ')}${lines.length > 3 ? '…' : ''}`,
      url: '/?page=orders', tag: `order-${orderId}`,
    });
    // Pago con Mercado Pago: link con el monto exacto de este pedido (si está configurado el Access Token)
    let payUrl = null;
    if (/mercado\s*pago|mercadopago/i.test(payment)) {
      const origin = String(req.headers.origin || '');
      const host = process.env.RAILWAY_PUBLIC_DOMAIN || req.get('host');
      payUrl = await mercadopago.createPayment({
        orderId, total,
        title: `Pedido #${orderId} · ${lines.map(l => `${l.qty} × ${l.name}`).join(', ')}`,
        back: /^https:\/\//.test(origin) ? `${origin}/` : null,
        notifyBase: process.env.RAILWAY_PUBLIC_DOMAIN || /^https:/.test(req.protocol + ':') ? `https://${host}` : null,
      });
    }
    res.status(201).json({ id: orderId, pay_url: payUrl, subtotal, discount, total, promo: promo ? { codigo: promo.codigo, titulo: promo.titulo, pct: promo.pct } : null, codigo_error: codigoError });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
