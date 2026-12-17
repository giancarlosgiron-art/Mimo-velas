const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const pool = require('../db/database');
const { authMiddleware } = require('../middleware/auth');

// Ruleta del bazar. La página pública está en public/ruleta/.
// Los premios se editan en el panel (Ruleta bazar → Premios) y se guardan en app_settings 'ruleta'.
// tipo: 'premio' (gana, recibe código) · 'otra' (gira una vez más) · 'nada' (sigue participando)
// peso = probabilidad relativa. Colores de la marca; borgoña y verde no deberían quedar juntos.
const COLORES = {
  borgona:  { fondo: '#62121D', texto: '#F0EEE9' },
  verde:    { fondo: '#6E734D', texto: '#F0EEE9' },
  crema:    { fondo: '#F0EEE9', texto: '#62121D' },
  rosa:     { fondo: '#D9CBC8', texto: '#2B1D1F' },
  pistacho: { fondo: '#D6D5CA', texto: '#2B1D1F' },
};
const TIPOS = ['premio', 'otra', 'nada'];

const DEFAULTS = {
  vence: '31 de diciembre',
  instagram: 'mimo.candle.cl',
  catalogo: 'https://mimo-catalog-production.up.railway.app',
  premios: [
    { id: 'd10',   tipo: 'premio', rueda: '10%',          titulo: '10% de descuento',        detalle: 'en tu compra de hoy en el stand o en tu próximo pedido.', peso: 25, color: 'borgona' },
    { id: 'nada1', tipo: 'nada',   rueda: 'Sigue participando', titulo: 'Sigue participando', detalle: '¡Gracias por jugar! Esta vez no hubo premio.',            peso: 15, color: 'rosa' },
    { id: 'd15',   tipo: 'premio', rueda: '15%',          titulo: '15% de descuento',        detalle: 'en tu compra de hoy en el stand o en tu próximo pedido.', peso: 8,  color: 'verde' },
    { id: 'nada2', tipo: 'nada',   rueda: 'Sigue participando', titulo: 'Sigue participando', detalle: '¡Gracias por jugar! Esta vez no hubo premio.',            peso: 15, color: 'pistacho' },
    { id: 'mini',  tipo: 'premio', rueda: 'Vela mini',    titulo: 'Una vela mini de regalo', detalle: 'con tu próxima compra.',                                  peso: 2,  color: 'borgona' },
    { id: 'd5',    tipo: 'premio', rueda: '5%',           titulo: '5% de descuento',         detalle: 'en tu compra de hoy en el stand o en tu próximo pedido.', peso: 20, color: 'rosa' },
  ],
};

const txt = (v, max) => String(v ?? '').trim().slice(0, max);
// Solo enlaces http(s); si falta el https:// se agrega
const limpiarUrl = (v) => {
  let u = txt(v, 200);
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href.replace(/\/$/, '') : ''; } catch { return ''; }
};

// Limpia y valida lo que llega del panel. Devuelve { config } o { error }.
function sanitize(body) {
  const lista = Array.isArray(body.premios) ? body.premios : [];
  if (lista.length < 2 || lista.length > 12) return { error: 'La ruleta debe tener entre 2 y 12 casillas.' };
  const ids = new Set();
  const premios = lista.map((p, i) => {
    let id = txt(p.id, 40).replace(/[^a-z0-9_-]/gi, '') || `p${Date.now().toString(36)}${i}`;
    while (ids.has(id)) id += 'x';
    ids.add(id);
    return {
      id,
      tipo: TIPOS.includes(p.tipo) ? p.tipo : 'premio',
      rueda: txt(p.rueda, 22) || '—',
      titulo: txt(p.titulo, 60) || txt(p.rueda, 22) || 'Premio',
      detalle: txt(p.detalle, 160),
      peso: Math.max(0, Math.min(1000, Math.round(Number(p.peso) || 0))),
      color: COLORES[p.color] ? p.color : 'crema',
    };
  });
  if (!premios.some(p => p.tipo !== 'otra' && p.peso > 0))
    return { error: 'Al menos una casilla que no sea "Gira otra vez" necesita probabilidad mayor a 0.' };
  return {
    config: {
      vence: txt(body.vence, 60) || DEFAULTS.vence,
      instagram: txt(body.instagram, 60).replace(/^@/, '').replace(/[^a-z0-9._]/gi, '') || DEFAULTS.instagram,
      catalogo: limpiarUrl(body.catalogo) || DEFAULTS.catalogo,
      premios,
    },
  };
}

async function getConfig() {
  const { rows } = await pool.query("SELECT value FROM app_settings WHERE key='ruleta'");
  if (!rows[0]) return DEFAULTS;
  const r = sanitize(rows[0].value);
  return r.config || DEFAULTS;
}

function sortear(premios, sinOtra) {
  const pool_ = premios.map((p, i) => ({ i, peso: sinOtra && p.tipo === 'otra' ? 0 : p.peso }));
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

const publico = (p) => ({ id: p.id, tipo: p.tipo, rueda: p.rueda, titulo: p.titulo, detalle: p.detalle, ...COLORES[p.color] });

// Respuesta para alguien que ya jugó (aunque su premio se haya borrado de la ruleta después)
function yaJugo(cfg, row) {
  const i = cfg.premios.findIndex(p => p.id === row.premio_id);
  const premio = i >= 0 ? publico(cfg.premios[i])
    : { id: row.premio_id, tipo: row.premio_id === 'nada' ? 'nada' : 'premio', titulo: row.premio, detalle: '' };
  if (row.sin_premio) premio.tipo = 'nada';
  return { ya: true, secuencia: [Math.max(0, i)], codigo: row.sin_premio ? null : row.codigo, premio };
}

// Público: la rueda (sin probabilidades) y la configuración
router.get('/config', async (req, res) => {
  try {
    const cfg = await getConfig();
    res.json({ vence: cfg.vence, instagram: cfg.instagram, catalogo: cfg.catalogo, premios: cfg.premios.map(publico) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Público: registra el correo y sortea. Si el correo ya jugó, devuelve su resultado.
// "secuencia" son los índices donde debe caer la rueda: [otra, final] o [final].
router.post('/girar', async (req, res) => {
  try {
    const email = txt(req.body.email, 200).toLowerCase();
    const nombre = txt(req.body.nombre, 80);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ error: 'Revisa tu correo, parece que tiene un error.' });
    if (!req.body.acepta) return res.status(400).json({ error: 'Para participar acepta recibir novedades de mimo.' });

    const cfg = await getConfig();
    const { rows: prev } = await pool.query('SELECT * FROM ruleta_participantes WHERE email=$1', [email]);
    if (prev[0]) return res.json(yaJugo(cfg, prev[0]));

    const secuencia = [sortear(cfg.premios, false)];
    if (cfg.premios[secuencia[0]].tipo === 'otra') secuencia.push(sortear(cfg.premios, true));
    const final = cfg.premios[secuencia[secuencia.length - 1]];
    const sinPremio = final.tipo === 'nada';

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
          `INSERT INTO ruleta_participantes (email,nombre,premio_id,premio,codigo,giro_extra,customer_id,sin_premio) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [email, nombre || null, final.id, final.titulo, cod, secuencia.length > 1, customerId, sinPremio]);
        return res.json({ ya: false, secuencia, codigo: sinPremio ? null : cod, premio: publico(final) });
      } catch (e) {
        if (e.code !== '23505') throw e;
        const { rows: dup } = await pool.query('SELECT * FROM ruleta_participantes WHERE email=$1', [email]);
        if (dup[0]) return res.json(yaJugo(cfg, dup[0]));
      }
    }
    res.status(500).json({ error: 'No pudimos guardar tu giro, intenta de nuevo.' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Códigos en el catálogo ─────────────────────────────────────────
// El cliente escribe su código en "Tu pedido". Un premio "N%" descuenta ese % del pedido;
// otro premio (ej. vela mini de regalo) queda anotado en el pedido. Cada código sirve una sola vez.
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** "31 de diciembre" → fin de ese día (hora de Chile aprox.). null si no se entiende. */
function venceFecha(txt_) {
  const m = String(txt_ || '').toLowerCase().match(/(\d{1,2})\s*(?:de\s*)?([a-záéíóú]+)(?:\s*(?:de|del)?\s*(\d{4}))?/);
  if (!m) return null;
  const mes = MESES.indexOf(m[2].normalize('NFD').replace(/[̀-ͯ]/g, '').replace('setiembre', 'septiembre'));
  if (mes < 0) return null;
  const year = m[3] ? Number(m[3]) : new Date().getFullYear();
  return new Date(Date.UTC(year, mes, Number(m[1]), 23 + 4, 59)); // 23:59 en Chile (UTC-3/-4)
}
const normCode = (c) => String(c || '').toUpperCase().replace(/\s+/g, '').replace(/^MIMO(?!-)/, 'MIMO-').slice(0, 20);

// ── Cupón de primera compra (Mi página → Cupón de bienvenida) ─────
// Un mismo código para todos; vale una sola vez por cliente: se reconoce por los últimos 8 dígitos de su WhatsApp.
async function getBienvenida(db = pool) {
  const { rows } = await db.query("SELECT data FROM site_content WHERE key='bienvenida'");
  const d = rows[0]?.data || {};
  const codigo = String(d.codigo || '').toUpperCase();
  const pct = Math.min(50, Math.max(0, parseInt(d.pct) || 0));
  return d.enabled && codigo && pct ? { codigo, pct } : null;
}
const phoneKey = (p) => String(p || '').replace(/\D/g, '').slice(-8);
/** true si ese WhatsApp ya tiene un pedido (no cancelado) o una venta registrada */
async function yaCompro(phone, db = pool) {
  const key = phoneKey(phone);
  const digits = (col) => `right(regexp_replace(coalesce(${col},''),'\\D','','g'),8)`;
  const { rows } = await db.query(
    `SELECT (EXISTS (SELECT 1 FROM orders WHERE status <> 'cancelled' AND ${digits('contact_phone')} = $1)
          OR EXISTS (SELECT 1 FROM customers c WHERE ${digits('c.phone')} = $1
               AND (EXISTS (SELECT 1 FROM sales s WHERE s.customer_id = c.id)
                 OR EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id AND o.status <> 'cancelled')))) AS si`, [key]);
  return rows[0].si;
}

/** Revisa un código. { ok, codigo, titulo, pct, error, primera }
 *  Con phone, el cupón de primera compra también revisa que ese WhatsApp no haya comprado antes. */
async function checkCode(raw, db = pool, phone) {
  const plain = String(raw || '').toUpperCase().replace(/\s+/g, '').slice(0, 20);
  const bienv = plain && !/^MIMO/.test(plain) ? await getBienvenida(db) : null;
  if (bienv && plain === bienv.codigo) {
    const res = { ok: true, codigo: bienv.codigo, titulo: `${bienv.pct}% de descuento en tu primera compra`, pct: bienv.pct, detalle: 'Válido solo en tu primera compra: lo confirmamos con tu WhatsApp.', primera: true };
    if (phone === undefined) return res;
    if (phoneKey(phone).length < 8) return { ok: false, primera: true, error: 'Para usar este código escribe tu WhatsApp: así confirmamos que es tu primera compra.' };
    if (await yaCompro(phone, db)) return { ok: false, primera: true, error: 'Este código es solo para la primera compra, y ya tenemos un pedido con ese WhatsApp.' };
    return res;
  }
  const code = normCode(raw);
  if (!/^MIMO-[A-Z0-9]{5}$/.test(code)) return { ok: false, error: 'Ese código no es válido. Revisa que esté bien escrito (ej. MIMO-AB3CD).' };
  const { rows } = await db.query('SELECT * FROM ruleta_participantes WHERE codigo=$1', [code]);
  const r = rows[0];
  if (!r || r.sin_premio) return { ok: false, error: 'No encontramos ese código. Revisa que esté bien escrito.' };
  if (r.canjeado_at) return { ok: false, error: 'Este código ya se usó.' };
  const cfg = await getConfig();
  const vence = venceFecha(cfg.vence);
  if (vence && Date.now() > vence.getTime()) return { ok: false, error: `Este código venció el ${cfg.vence}.` };
  const p = cfg.premios.find(x => x.id === r.premio_id);
  const titulo = p ? p.titulo : r.premio;
  const m = String(titulo).match(/(\d{1,2})\s*%/);
  const pct = m ? Math.min(90, Number(m[1])) : 0;
  return { ok: true, codigo: code, titulo, pct, detalle: p?.detalle || '' };
}

/** Marca el código como usado (solo si nadie lo usó antes). Devuelve true si lo logró. */
async function claimCode(code, ref, db = pool) {
  const { rowCount } = await db.query(
    'UPDATE ruleta_participantes SET canjeado_at=CURRENT_TIMESTAMP, canje_ref=$2 WHERE codigo=$1 AND canjeado_at IS NULL AND NOT sin_premio',
    [normCode(code), ref]);
  return rowCount > 0;
}

// Límite contra quien pruebe códigos al azar: 20 intentos por hora por IP
const tries = new Map();
function tooManyTries(ip) {
  const now = Date.now();
  const list = (tries.get(ip) || []).filter(t => now - t < 3600_000);
  list.push(now);
  tries.set(ip, list);
  return list.length > 20;
}

// Público: el catálogo revisa el código antes de aplicarlo
router.post('/validar', async (req, res) => {
  try {
    if (tooManyTries(req.ip || 'x')) return res.status(429).json({ ok: false, error: 'Demasiados intentos. Prueba en un rato.' });
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.slice(0, 40) : undefined;
    res.json(await checkCode(req.body?.codigo, pool, phone));
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

// Panel: premios completos (con probabilidades) para el editor
router.get('/premios', authMiddleware, async (req, res) => {
  try { res.json({ ...(await getConfig()), colores: COLORES }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/premios', authMiddleware, async (req, res) => {
  try {
    const r = sanitize(req.body || {});
    if (r.error) return res.status(400).json({ error: r.error });
    await pool.query(`INSERT INTO app_settings (key,value) VALUES ('ruleta',$1) ON CONFLICT (key) DO UPDATE SET value=$1`, [JSON.stringify(r.config)]);
    res.json({ ...r.config, colores: COLORES });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Panel: lista de participantes y resumen por resultado
router.get('/', authMiddleware, async (req, res) => {
  try {
    const cfg = await getConfig();
    const { rows } = await pool.query('SELECT * FROM ruleta_participantes ORDER BY created_at DESC');
    // Si una casilla se renombró en el panel, quienes ya jugaron se muestran con el nombre nuevo
    const porId = Object.fromEntries(cfg.premios.map(p => [p.id, p.titulo]));
    for (const r of rows) if (porId[r.premio_id]) r.premio = porId[r.premio_id];
    // Resumen por título, para que dos "Sigue participando" cuenten juntos
    const titulos = [...new Set(cfg.premios.filter(p => p.tipo !== 'otra').map(p => p.titulo))];
    res.json({ participantes: rows, resumen: titulos.map(t => ({ titulo: t, n: rows.filter(r => r.premio === t).length })) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Panel: descarga en CSV (abre en Excel)
router.get('/csv', authMiddleware, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT nombre,email,premio,codigo,sin_premio,canjeado_at,created_at FROM ruleta_participantes ORDER BY created_at');
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const f = (d) => d ? new Date(d).toLocaleString('es-CL', { timeZone: 'America/Santiago' }) : '';
    const lines = ['Nombre;Correo;Resultado;Código;Canjeado;Fecha'].concat(
      rows.map(r => [r.nombre, r.email, r.premio, r.sin_premio ? '' : r.codigo, f(r.canjeado_at), f(r.created_at)].map(q).join(';')));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ruleta-mimo.csv"');
    res.send('﻿' + lines.join('\n'));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Panel: marcar / desmarcar un premio como canjeado
router.put('/:id/canjear', authMiddleware, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'UPDATE ruleta_participantes SET canjeado_at = CASE WHEN $2 THEN CURRENT_TIMESTAMP ELSE NULL END, canje_ref = CASE WHEN $2 THEN canje_ref ELSE NULL END WHERE id=$1 AND NOT sin_premio RETURNING *',
      [req.params.id, !!req.body.canjeado]);
    if (!rows[0]) return res.status(404).json({ error: 'No encontrado' });
    res.json(rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
module.exports.checkCode = checkCode;
module.exports.claimCode = claimCode;
module.exports.normCode = normCode;
module.exports.yaCompro = yaCompro;
