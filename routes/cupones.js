const express = require('express');
const router = express.Router();
const pool = require('../db/database');
const { authMiddleware } = require('../middleware/auth');

// Control del cupón de primera compra (Mi página → Cupón de primera compra).
// El catálogo avisa cuando el mensaje de bienvenida se muestra, se toca o se cierra.
// Solo se suman contadores por día: no se guarda quién fue (ni IP, ni cookies).
const EVENTOS = ['visto', 'clic', 'cerrado'];

const hits = new Map();
function tooMany(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < 3600_000);
  list.push(now);
  hits.set(ip, list);
  return list.length > 30;
}

async function codigoActual() {
  const { rows } = await pool.query("SELECT data FROM site_content WHERE key='bienvenida'");
  return String(rows[0]?.data?.codigo || 'BIENVENIDA10').toUpperCase();
}

// Público: el catálogo suma un evento del mensaje de bienvenida
router.post('/evento', async (req, res) => {
  try {
    const evento = String(req.body?.evento || '');
    if (!EVENTOS.includes(evento)) return res.status(400).json({ error: 'Evento inválido' });
    if (tooMany(req.ip || 'x')) return res.status(429).json({ error: 'Demasiados avisos' });
    await pool.query(
      `INSERT INTO cupon_eventos (dia, codigo, evento, n) VALUES ((now() AT TIME ZONE 'America/Santiago')::date, $1, $2, 1)
       ON CONFLICT (dia, codigo, evento) DO UPDATE SET n = cupon_eventos.n + 1`,
      [await codigoActual(), evento]);
    res.status(204).end();
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Panel: resumen del código (?codigo= para ver uno anterior)
router.get('/resumen', authMiddleware, async (req, res) => {
  try {
    const codigo = String(req.query.codigo || await codigoActual()).toUpperCase().slice(0, 20);
    const ev = await pool.query(
      `SELECT evento, SUM(n)::int AS n, MIN(dia) AS desde FROM cupon_eventos WHERE codigo=$1 GROUP BY evento`, [codigo]);
    const eventos = Object.fromEntries(EVENTOS.map(e => [e, 0]));
    let desde = null;
    for (const r of ev.rows) { eventos[r.evento] = r.n; if (!desde || r.desde < desde) desde = r.desde; }
    const { rows: pedidos } = await pool.query(
      `SELECT id, created_at, contact_name, contact_phone, subtotal, discount, total, status
         FROM orders WHERE upper(promo_code)=$1 ORDER BY id DESC LIMIT 200`, [codigo]);
    const validos = pedidos.filter(p => p.status !== 'cancelled');
    const entregados = pedidos.filter(p => p.status === 'delivered');
    const suma = (list, k) => list.reduce((s, p) => s + Number(p[k] || 0), 0);
    const { rows: codigos } = await pool.query(
      `SELECT codigo FROM (SELECT DISTINCT codigo FROM cupon_eventos
         UNION SELECT DISTINCT upper(promo_code) FROM orders WHERE promo_code IS NOT NULL AND promo_code !~* '^MIMO-') c ORDER BY 1`);
    res.json({
      codigo, desde, eventos,
      pedidos: { total: validos.length, cancelados: pedidos.length - validos.length, entregados: entregados.length,
        vendido: suma(validos, 'total'), descuento: suma(validos, 'discount'), cobrado_entregados: suma(entregados, 'total') },
      lista: pedidos,
      codigos: codigos.map(c => c.codigo),
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
