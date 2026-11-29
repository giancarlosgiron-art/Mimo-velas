const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const pool = require('../db/database');
const { authMiddleware } = require('../middleware/auth');

// Ruleta del bazar. La página pública está en public/ruleta/.
// Para cambiar premios o probabilidades edita PREMIOS (peso = probabilidad relativa).
// El orden es el de la rueda: borgoña y verde nunca quedan juntos (regla de marca).
const PREMIOS = [
  { id: 'd10',   rueda: '10%',          titulo: '10% de descuento',        detalle: 'en tu compra de hoy en el stand o en tu próximo pedido.', peso: 30, fondo: '#62121D', texto: '#F0EEE9' },
  { id: 'envio', rueda: 'Envío gratis', titulo: 'Envío gratis',            detalle: 'en tu próximo pedido dentro de Santiago.',                 peso: 20, fondo: '#F0EEE9', texto: '#62121D' },
  { id: 'd15',   rueda: '15%',          titulo: '15% de descuento',        detalle: 'en tu compra de hoy en el stand o en tu próximo pedido.', peso: 8,  fondo: '#6E734D', texto: '#F0EEE9' },
  { id: 'otra',  rueda: '¡Otra vez!',   titulo: '¡Gira otra vez!',         detalle: 'Tienes un giro extra.',                                    peso: 10, fondo: '#D9CBC8', texto: '#2B1D1F', otraVez: true },
  { id: 'mini',  rueda: 'Vela mini',    titulo: 'Una vela mini de regalo', detalle: 'con tu próxima compra.',                                  peso: 2,  fondo: '#62121D', texto: '#F0EEE9' },
  { id: 'd5',    rueda: '5%',           titulo: '5% de descuento',         detalle: 'en tu compra de hoy en el stand o en tu próximo pedido.', peso: 30, fondo: '#D6D5CA', texto: '#2B1D1F' },
];
const CONFIG = { vence: '31 de diciembre', instagram: 'mimo.candle.cl' };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function sortear(sinOtraVez) {
  const pool_ = PREMIOS.map((p, i) => ({ i, peso: sinOtraVez && p.otraVez ? 0 : p.peso }));
  let r = crypto.randomInt(pool_.reduce((s, p) => s + p.peso, 0));
  for (const p of pool_) if ((r -= p.peso) < 0) return p.i;
  return 0;
}

function codigo() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I para dictarlo fácil
  let s = '';
  for (let i = 0; i < 5; i++) s += abc[crypto.randomInt(abc.length)];
  return `MIMO-${s}`;
}

const publico = (p) => ({ id: p.id, rueda: p.rueda, titulo: p.titulo, detalle: p.detalle, fondo: p.fondo, texto: p.texto, otraVez: !!p.otraVez });

// Público: la rueda (sin pesos) y la configuración
router.get('/config', (req, res) => {
  res.json({ premios: PREMIOS.map(publico), ...CONFIG });
});

// Público: registra el correo y sortea. Si el correo ya jugó, devuelve su premio.
// "secuencia" son los índices donde debe caer la rueda: [otra, final] o [final].
router.post('/girar', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase().slice(0, 200);
    const nombre = String(req.body.nombre || '').trim().slice(0, 80);
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Revisa tu correo, parece que tiene un error.' });
    if (!req.body.acepta) return res.status(400).json({ error: 'Para participar acepta recibir novedades de mimo.' });

    const { rows: prev } = await pool.query('SELECT * FROM ruleta_participantes WHERE email=$1', [email]);
    if (prev[0]) {
      const i = PREMIOS.findIndex(p => p.id === prev[0].premio_id);
      return res.json({ ya: true, secuencia: [Math.max(0, i)], codigo: prev[0].codigo, premio: publico(PREMIOS[Math.max(0, i)]) });
    }

    const secuencia = [sortear(false)];
    if (PREMIOS[secuencia[0]].otraVez) secuencia.push(sortear(true));
    const final = PREMIOS[secuencia[secuencia.length - 1]];

    // Se suma a Clientes (si el correo no estaba ya)
    let customerId = null;
    const { rows: c } = await pool.query('SELECT id FROM customers WHERE LOWER(email)=$1 LIMIT 1', [email]);
    if (c[0]) customerId = c[0].id;
    else {
      const { rows: n } = await pool.query(
        'INSERT INTO customers (name, email, notes) VALUES ($1,$2,$3) RETURNING id',
        [nombre || email.split('@')[0], email, 'Llegó por la ruleta del bazar · acepta recibir novedades']);
      customerId = n[0].id;
    }

    // Reintenta si el código choca (muy improbable) o si el mismo correo entró en paralelo
    for (let intento = 0; intento < 5; intento++) {
      const cod = codigo();
      try {
        await pool.query(
          `INSERT INTO ruleta_participantes (email,nombre,premio_id,premio,codigo,giro_extra,customer_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [email, nombre || null, final.id, final.titulo, cod, secuencia.length > 1, customerId]);
        return res.json({ ya: false, secuencia, codigo: cod, premio: publico(final) });
      } catch (e) {
        if (e.code !== '23505') throw e;
        const { rows: dup } = await pool.query('SELECT * FROM ruleta_participantes WHERE email=$1', [email]);
        if (dup[0]) {
          const i = PREMIOS.findIndex(p => p.id === dup[0].premio_id);
          return res.json({ ya: true, secuencia: [Math.max(0, i)], codigo: dup[0].codigo, premio: publico(PREMIOS[Math.max(0, i)]) });
        }
      }
    }
    res.status(500).json({ error: 'No pudimos guardar tu giro, intenta de nuevo.' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Panel: lista de participantes y resumen por premio
router.get('/', authMiddleware, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM ruleta_participantes ORDER BY created_at DESC');
    res.json({ participantes: rows, premios: PREMIOS.filter(p => !p.otraVez).map(p => ({ id: p.id, titulo: p.titulo })) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Panel: descarga en CSV (abre en Excel)
router.get('/csv', authMiddleware, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT nombre,email,premio,codigo,canjeado_at,created_at FROM ruleta_participantes ORDER BY created_at');
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const f = (d) => d ? new Date(d).toLocaleString('es-CL', { timeZone: 'America/Santiago' }) : '';
    const lines = ['Nombre;Correo;Premio;Código;Canjeado;Fecha'].concat(
      rows.map(r => [r.nombre, r.email, r.premio, r.codigo, f(r.canjeado_at), f(r.created_at)].map(q).join(';')));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ruleta-mimo.csv"');
    res.send('﻿' + lines.join('\n'));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Panel: marcar / desmarcar un premio como canjeado
router.put('/:id/canjear', authMiddleware, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'UPDATE ruleta_participantes SET canjeado_at = CASE WHEN $2 THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id=$1 RETURNING *',
      [req.params.id, !!req.body.canjeado]);
    if (!rows[0]) return res.status(404).json({ error: 'No encontrado' });
    res.json(rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
