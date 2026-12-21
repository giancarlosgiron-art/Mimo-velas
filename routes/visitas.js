const express = require('express');
const router = express.Router();
const pool = require('../db/database');
const { authMiddleware } = require('../middleware/auth');

// Visitas del catálogo (panel → Visitas).
// Cada navegador lleva un número al azar para no contar dos veces a la misma persona.
// No se guarda nombre, teléfono ni IP, y el número no se cruza con los pedidos.
const TIPOS = ['pagina', 'carrito', 'pedido'];
const ORIGENES = ['instagram', 'facebook', 'tiktok', 'whatsapp', 'google', 'otro', 'directo'];
const RANGOS = [1, 7, 30, 90];
const BOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp\/|headless|lighthouse|monitor|curl|python/i;
const HOY = "(now() AT TIME ZONE 'America/Santiago')::date";

// Tope por conexión (holgado: en el celular varias personas comparten la misma)
const hits = new Map();
setInterval(() => hits.clear(), 3600_000).unref();
function tooMany(ip) {
  const n = (hits.get(ip) || 0) + 1;
  hits.set(ip, n);
  return n > 1000;
}

// Público: el catálogo avisa que alguien vio una página, agregó una vela o hizo un pedido
router.post('/', async (req, res) => {
  try {
    const { id, tipo, producto, origen, movil } = req.body || {};
    if (!TIPOS.includes(tipo) || !/^[a-z0-9-]{16,40}$/i.test(String(id || ''))) return res.status(400).json({ error: 'Aviso inválido' });
    if (BOTS.test(req.get('user-agent') || '')) return res.status(204).end();
    if (tooMany(req.ip || 'x')) return res.status(429).json({ error: 'Demasiados avisos' });
    await pool.query(
      `INSERT INTO visitas (dia, visitante, paginas, origen, movil, carrito, pedido, ultima)
       VALUES (${HOY}, $1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (dia, visitante) DO UPDATE SET paginas = visitas.paginas + EXCLUDED.paginas,
         carrito = visitas.carrito OR EXCLUDED.carrito, pedido = visitas.pedido OR EXCLUDED.pedido, ultima = now()`,
      [id, tipo === 'pagina' ? 1 : 0, ORIGENES.includes(origen) ? origen : 'directo', !!movil, tipo !== 'pagina', tipo === 'pedido']);
    const pid = Number(producto);
    if (tipo === 'pagina' && Number.isInteger(pid) && pid > 0 && pid < 2147483647) {
      await pool.query(
        `INSERT INTO visitas_producto (dia, visitante, product_id) SELECT ${HOY}, $1, id FROM products WHERE id = $2
         ON CONFLICT DO NOTHING`, [id, pid]);
    }
    res.status(204).end();
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Panel: resumen de los últimos N días (hoy incluido) y comparación con los N anteriores
router.get('/resumen', authMiddleware, async (req, res) => {
  try {
    const dias = RANGOS.includes(Number(req.query.dias)) ? Number(req.query.dias) : 7;
    const totales = `COUNT(DISTINCT visitante)::int AS personas, COALESCE(SUM(paginas),0)::int AS paginas,
      COUNT(DISTINCT visitante) FILTER (WHERE carrito)::int AS carrito, COUNT(DISTINCT visitante) FILTER (WHERE pedido)::int AS pedido,
      COUNT(DISTINCT visitante) FILTER (WHERE movil)::int AS movil`;
    const enRango = `dia > ${HOY} - $1::int`;
    const [act, ant, info, serie, origenes, velas, vieron, nuevos] = await Promise.all([
      pool.query(`SELECT ${totales} FROM visitas WHERE ${enRango}`, [dias]),
      pool.query(`SELECT COUNT(DISTINCT visitante)::int AS personas FROM visitas WHERE dia > ${HOY} - 2 * $1::int AND dia <= ${HOY} - $1::int`, [dias]),
      pool.query(`SELECT to_char(MIN(dia),'YYYY-MM-DD') AS desde, COALESCE(MIN(dia) <= ${HOY} - 2 * $1::int + 1, false) AS comparable,
        COUNT(*) FILTER (WHERE ultima > now() - interval '5 minutes')::int AS ahora FROM visitas`, [dias]),
      // "Hoy" muestra igual la última semana, para tener con qué comparar
      pool.query(`SELECT to_char(d,'YYYY-MM-DD') AS dia, COUNT(v.visitante)::int AS personas, COALESCE(SUM(v.paginas),0)::int AS paginas
        FROM generate_series(${HOY} - ($1::int - 1), ${HOY}, interval '1 day') d LEFT JOIN visitas v ON v.dia = d::date GROUP BY d ORDER BY d`, [Math.max(7, dias)]),
      // Cada persona cuenta una vez, con el origen de su primera visita del período
      pool.query(`SELECT origen, COUNT(*)::int AS n FROM (SELECT DISTINCT ON (visitante) visitante, origen FROM visitas WHERE ${enRango} ORDER BY visitante, dia) x
        GROUP BY origen ORDER BY n DESC`, [dias]),
      pool.query(`SELECT p.id, p.name, COUNT(DISTINCT v.visitante)::int AS n FROM visitas_producto v JOIN products p ON p.id = v.product_id
        WHERE ${enRango} GROUP BY p.id, p.name ORDER BY n DESC, p.name LIMIT 10`, [dias]),
      pool.query(`SELECT COUNT(DISTINCT visitante)::int AS n FROM visitas_producto WHERE ${enRango}`, [dias]),
      pool.query(`SELECT COUNT(*)::int AS n FROM (SELECT visitante FROM visitas GROUP BY visitante HAVING MIN(dia) > ${HOY} - $1::int) x`, [dias]),
    ]);
    res.json({
      dias, desde: info.rows[0].desde, ahora: info.rows[0].ahora,
      ...act.rows[0], vieron_vela: vieron.rows[0].n, nuevos: nuevos.rows[0].n,
      anterior: info.rows[0].comparable ? ant.rows[0].personas : null,
      serie: serie.rows, origenes: origenes.rows, velas: velas.rows,
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
