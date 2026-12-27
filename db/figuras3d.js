// "Arma tu vela" en 3D, una sola vez: une Chocolate y Frutilla con su pieza 3D y agrega las demás figuras.
// No borra ni apaga nada: las decoraciones sin pieza 3D siguen en el panel, pero no salen en la vela.
const FIGURAS = [
  ['Chocolate', 'chocolate'], ['Frutilla', 'frutilla'], ['Macarrón', 'macaron'], ['Donut', 'donut'], ['Crema', 'crema'],
  ['Rosa roja', 'rosa'], ['Rosa fucsia', 'rosa-fucsia'], ['Rosa lila', 'rosa-lila'], ['Flor morada', 'flor'], ['Peonía lila', 'peonia-lila'], ['Peonía morada', 'peonia-morada'], ['Peonía blanca', 'peonia-blanca'],
  ['Echeveria rosada', 'echeveria-rosada'], ['Echeveria verde', 'echeveria-verde'], ['Echeveria lima', 'echeveria-lima'],
  ['Suculenta coral', 'suculenta-coral'], ['Suculenta verde', 'suculenta-verde'], ['Suculenta lima', 'suculenta-lima'], ['Hoja', 'hoja'], ['Conchita', 'concha'],
];

async function figuras3d(pool) {
  const { rows: hecho } = await pool.query("SELECT 1 FROM app_settings WHERE key='figuras_3d'");
  if (hecho[0]) return;
  await pool.query("UPDATE toppings SET modelo='chocolate' WHERE modelo IS NULL AND lower(trim(name))='chocolate'");
  await pool.query("UPDATE toppings SET modelo='frutilla' WHERE modelo IS NULL AND lower(trim(name))='frutilla'");
  for (const [name, modelo] of FIGURAS) {
    await pool.query(
      `INSERT INTO toppings (name, price, active, modelo, position)
       SELECT $1::text, 0, 1, $2::text, (SELECT COALESCE(MAX(position),0)+1 FROM toppings)
       WHERE NOT EXISTS (SELECT 1 FROM toppings WHERE modelo=$2::text)`, [name, modelo]);
  }
  // Los textos se cambian solo si siguen siendo los originales (si los editaron, se respetan)
  const TEXTOS = {
    text: ['Elige el aroma y decórala con tus toppings favoritos. La hacemos a mano para ti.', 'Elige la lata, el aroma y tus figuras. Gírala para verla por todos lados. La hacemos a mano para ti.'],
    note: ['Los toppings son decorativos y no tienen aroma. Vela decorativa, no comestible.', 'Las figuras son decorativas y no tienen aroma. Vela decorativa, no comestible.'],
  };
  const { rows } = await pool.query("SELECT data FROM site_content WHERE key='arma_tu_vela'");
  if (rows[0]) {
    const data = { ...rows[0].data };
    for (const [campo, [antes, ahora]] of Object.entries(TEXTOS)) if (data[campo] === antes) data[campo] = ahora;
    await pool.query("UPDATE site_content SET data=$1 WHERE key='arma_tu_vela'", [JSON.stringify(data)]);
  }
  await pool.query("INSERT INTO app_settings (key,value) VALUES ('figuras_3d','1') ON CONFLICT (key) DO NOTHING");
}

module.exports = figuras3d;
module.exports.FIGURAS = FIGURAS;
