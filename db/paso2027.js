// Paso de Navidad a Año Nuevo 2027, una sola vez: apaga lo navideño de "Mi página" y pone velas de siempre en la portada.
// No borra nada: lo anterior queda en app_settings 'antes_2027' y todo se puede volver a encender desde el panel.
const PORTADA = ['12', '5', '4', '19', '17', '2'];

module.exports = async function paso2027(pool) {
  const { rows: hecho } = await pool.query("SELECT 1 FROM app_settings WHERE key='antes_2027'");
  if (hecho[0]) return;
  const { rows } = await pool.query("SELECT key, data FROM site_content WHERE key IN ('navidad','temporada','banners','portada')");
  const antes = Object.fromEntries(rows.map(r => [r.key, r.data]));

  const nuevo = {
    navidad: { ...antes.navidad, enabled: false },
    temporada: { ...antes.temporada, enabled: false },
  };
  if (antes.banners?.items) {
    nuevo.banners = { ...antes.banners, items: antes.banners.items.map(b => (
      /navid/i.test(`${b.title} ${b.eyebrow} ${b.link}`) ? { ...b, active: false } : b
    )) };
  }
  if (antes.portada) {
    const { rows: velas } = await pool.query('SELECT id FROM products');
    const hay = new Set(velas.map(v => String(v.id)));
    const ids = PORTADA.filter(id => hay.has(id));
    if (ids.length) nuevo.portada = { ...antes.portada, product_ids: ids };
  }

  // Primero el respaldo: si algo falla después, lo anterior ya está guardado
  await pool.query("INSERT INTO app_settings (key,value) VALUES ('antes_2027',$1) ON CONFLICT (key) DO NOTHING", [JSON.stringify(antes)]);
  for (const [key, data] of Object.entries(nuevo)) {
    await pool.query(
      `INSERT INTO site_content (key, data, updated_by, updated_at) VALUES ($1, $2, 'Paso a 2027', CURRENT_TIMESTAMP)
       ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`,
      [key, JSON.stringify(data)]);
  }
};
