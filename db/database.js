const { Pool } = require('pg');
const bcrypt = require('bcrypt');
const crypto = require('crypto');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && /railway\.internal|localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL)
    ? false : { rejectUnauthorized: false }
});

async function initSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL, role TEXT DEFAULT 'user', avatar TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS categories (
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, icon TEXT DEFAULT 'sparkles',
      color TEXT DEFAULT '#62121D', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS suppliers (
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, phone TEXT, email TEXT,
      notes TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY, sku TEXT UNIQUE, name TEXT NOT NULL, description TEXT,
      category_id INTEGER, supplier_id INTEGER, cost_price REAL DEFAULT 0,
      sale_price REAL DEFAULT 0, price_eur REAL DEFAULT 0,
      compare_price REAL DEFAULT 0, compare_price_eur REAL DEFAULT 0,
      stock INTEGER DEFAULT 0, min_stock INTEGER DEFAULT 5,
      status TEXT DEFAULT 'available', image TEXT, country TEXT DEFAULT 'chile',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS product_variants (
      id SERIAL PRIMARY KEY, product_id INTEGER NOT NULL,
      size TEXT, color TEXT, material TEXT, stock INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS customers (
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, phone TEXT, instagram TEXT,
      email TEXT, birthday TEXT, preferences TEXT, notes TEXT,
      is_vip INTEGER DEFAULT 0, total_spent REAL DEFAULT 0,
      purchase_count INTEGER DEFAULT 0, last_purchase TIMESTAMP,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS sales (
      id SERIAL PRIMARY KEY, customer_id INTEGER, user_id INTEGER,
      subtotal REAL DEFAULT 0, discount REAL DEFAULT 0, total REAL NOT NULL,
      payment_method TEXT DEFAULT 'cash', payment_status TEXT DEFAULT 'paid',
      amount_paid REAL DEFAULT 0, balance REAL DEFAULT 0, notes TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS sale_items (
      id SERIAL PRIMARY KEY, sale_id INTEGER NOT NULL, product_id INTEGER,
      product_name TEXT, quantity INTEGER DEFAULT 1, unit_price REAL NOT NULL,
      cost_price REAL DEFAULT 0, discount REAL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS orders (
      id SERIAL PRIMARY KEY, customer_id INTEGER, type TEXT DEFAULT 'reservation',
      status TEXT DEFAULT 'pending', subtotal REAL DEFAULT 0, deposit REAL DEFAULT 0,
      total REAL DEFAULT 0, description TEXT, notes TEXT, due_date TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS order_items (
      id SERIAL PRIMARY KEY, order_id INTEGER NOT NULL, product_id INTEGER,
      product_name TEXT, quantity INTEGER DEFAULT 1, unit_price REAL DEFAULT 0, notes TEXT
    );
    CREATE TABLE IF NOT EXISTS stock_movements (
      id SERIAL PRIMARY KEY, product_id INTEGER NOT NULL, type TEXT NOT NULL,
      quantity INTEGER NOT NULL, reference_id INTEGER, notes TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS notifications (
      id SERIAL PRIMARY KEY, type TEXT DEFAULT 'info', title TEXT NOT NULL,
      message TEXT, link TEXT, is_read INTEGER DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS product_images (
      product_id INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
      mime TEXT NOT NULL, data BYTEA NOT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS aromas (
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, position INTEGER DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    ALTER TABLE products ADD COLUMN IF NOT EXISTS aroma TEXT;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS options_label TEXT;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS options TEXT[] DEFAULT '{}';
    ALTER TABLE products ADD COLUMN IF NOT EXISTS allowed_aromas TEXT[] DEFAULT '{}';
    ALTER TABLE products ADD COLUMN IF NOT EXISTS formats JSONB DEFAULT '[]';
    ALTER TABLE products ADD COLUMN IF NOT EXISTS pick_mode TEXT DEFAULT 'aromas';
    ALTER TABLE products ADD COLUMN IF NOT EXISTS cutout TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS contact_phone TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMP;
    ALTER TABLE sales ADD COLUMN IF NOT EXISTS order_id INTEGER;
    ALTER TABLE sales ADD COLUMN IF NOT EXISTS event TEXT;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS main_label TEXT;
    -- Mostrar u ocultar la vela en la página (Inventario → interruptor), sin importar el stock
    ALTER TABLE products ADD COLUMN IF NOT EXISTS visible INTEGER DEFAULT 1;
    -- Paquetes de regalo: el cliente arma su paquete eligiendo en cada "paso" (ej. 2 velas de decoración + 1 aromática)
    ALTER TABLE products ADD COLUMN IF NOT EXISTS pack JSONB DEFAULT '[]';
    -- Caja de regalo opcional para la vela, con su precio extra
    ALTER TABLE products ADD COLUMN IF NOT EXISTS gift_box INTEGER DEFAULT 0;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS gift_box_price REAL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS product_photos (
      id SERIAL PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      mime TEXT NOT NULL, data BYTEA NOT NULL, label TEXT, position INTEGER DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value JSONB NOT NULL);
    -- Taller: insumos (cera, esencias, frascos…), sus movimientos, la receta de cada vela y las producciones
    CREATE TABLE IF NOT EXISTS supplies (
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, kind TEXT DEFAULT 'otro', unit TEXT DEFAULT 'unid',
      stock REAL DEFAULT 0, min_stock REAL DEFAULT 0, unit_cost REAL DEFAULT 0,
      supplier TEXT, notes TEXT, max_pct REAL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS supply_movements (
      id SERIAL PRIMARY KEY, supply_id INTEGER NOT NULL REFERENCES supplies(id) ON DELETE CASCADE,
      type TEXT NOT NULL, quantity REAL NOT NULL, unit_cost REAL, total REAL, notes TEXT,
      production_id INTEGER, user_id INTEGER, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS product_recipes (
      product_id INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
      items JSONB DEFAULT '[]', fragrance_pct REAL DEFAULT 0, fragrance_supply_id INTEGER,
      extra_cost REAL DEFAULT 0, labor_minutes REAL DEFAULT 0, auto_cost INTEGER DEFAULT 1,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    -- Recetas: fichas de cada vela o molde, y mezclas de aromas (creación de aromas)
    CREATE TABLE IF NOT EXISTS fragrance_blends (
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, description TEXT, parts JSONB DEFAULT '[]',
      favorite INTEGER DEFAULT 0, position INTEGER DEFAULT 0, image_mime TEXT, image_data BYTEA, image_v INTEGER DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS recipe_sheets (
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, type TEXT DEFAULT 'vela', product_id INTEGER, blend_id INTEGER,
      fragrance_pct REAL DEFAULT 7, pieces INTEGER DEFAULT 1, mold_name TEXT, lines JSONB DEFAULT '[]',
      notes TEXT, sync_cost INTEGER DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS productions (
      id SERIAL PRIMARY KEY, product_id INTEGER, product_name TEXT, quantity INTEGER NOT NULL,
      fragrance_supply_id INTEGER, fragrance_name TEXT, cost_total REAL DEFAULT 0, added_to_stock INTEGER DEFAULT 1,
      notes TEXT, user_id INTEGER, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    ALTER TABLE recipe_sheets ADD COLUMN IF NOT EXISTS price INTEGER DEFAULT 0; -- precio de venta en estudio (no cambia el del producto)
    ALTER TABLE productions ADD COLUMN IF NOT EXISTS blend_id INTEGER;
    ALTER TABLE productions ADD COLUMN IF NOT EXISTS blend_name TEXT;
    DELETE FROM order_items WHERE order_id NOT IN (SELECT id FROM orders);
    DELETE FROM notifications n WHERE n.link = '/orders' AND substring(n.title from '#([0-9]+)') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = substring(n.title from '#([0-9]+)')::int);
    CREATE TABLE IF NOT EXISTS site_content (
      key TEXT PRIMARY KEY, data JSONB NOT NULL, updated_by TEXT,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    -- Foto de cada "Arma tu vela" pedida en el catálogo (el token evita que se adivine la dirección)
    CREATE TABLE IF NOT EXISTS order_photos (
      token TEXT PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE, data BYTEA NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    ALTER TABLE order_items ADD COLUMN IF NOT EXISTS photo TEXT;
    CREATE TABLE IF NOT EXISTS site_images (
      id SERIAL PRIMARY KEY, mime TEXT NOT NULL, data BYTEA NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    -- Categorías como colecciones del catálogo: banner, descripción, orden y si salen en el inicio
    ALTER TABLE categories ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';
    ALTER TABLE categories ADD COLUMN IF NOT EXISTS image TEXT;
    ALTER TABLE categories ADD COLUMN IF NOT EXISTS position INTEGER DEFAULT 0;
    ALTER TABLE categories ADD COLUMN IF NOT EXISTS show_home INTEGER DEFAULT 1;
    ALTER TABLE categories ADD COLUMN IF NOT EXISTS care_mode TEXT DEFAULT 'general';
    ALTER TABLE categories ADD COLUMN IF NOT EXISTS active INTEGER DEFAULT 1;
    ALTER TABLE categories ADD COLUMN IF NOT EXISTS care_title TEXT DEFAULT '';
    ALTER TABLE categories ADD COLUMN IF NOT EXISTS care_text TEXT DEFAULT '';
    ALTER TABLE categories ADD COLUMN IF NOT EXISTS care_note TEXT DEFAULT '';
    ALTER TABLE categories ADD COLUMN IF NOT EXISTS product_note TEXT DEFAULT '';
    CREATE TABLE IF NOT EXISTS toppings (
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, image TEXT, price INTEGER DEFAULT 0,
      active INTEGER DEFAULT 1, position INTEGER DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    -- Pieza recortada (PNG con transparencia) que se coloca sobre la foto de la lata
    ALTER TABLE toppings ADD COLUMN IF NOT EXISTS cutout TEXT;
    ALTER TABLE toppings ADD COLUMN IF NOT EXISTS modelo TEXT;
    -- Fotos de "Arma tu vela" generadas con IA (generated=0: combinación reutilizada, sin costo)
    CREATE TABLE IF NOT EXISTS ai_renders (
      id SERIAL PRIMARY KEY, combo_hash TEXT NOT NULL, image_id INTEGER, ip TEXT,
      generated INTEGER DEFAULT 1, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS ai_renders_combo ON ai_renders (combo_hash);
    -- Pedidos desde el catálogo: nombre que dejó el cliente y de dónde vino
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS contact_name TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS source TEXT;
    CREATE TABLE IF NOT EXISTS expenses (
      id SERIAL PRIMARY KEY, date TEXT NOT NULL, amount REAL NOT NULL,
      description TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'Otros',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    -- Ruleta del bazar (/ruleta): un giro por correo; el premio se sortea en el servidor
    CREATE TABLE IF NOT EXISTS ruleta_participantes (
      id SERIAL PRIMARY KEY, email TEXT NOT NULL UNIQUE, nombre TEXT,
      premio_id TEXT NOT NULL, premio TEXT NOT NULL, codigo TEXT NOT NULL UNIQUE,
      giro_extra BOOLEAN DEFAULT false, canjeado_at TIMESTAMP,
      customer_id INTEGER, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    ALTER TABLE ruleta_participantes ADD COLUMN IF NOT EXISTS sin_premio BOOLEAN DEFAULT false;
    ALTER TABLE ruleta_participantes ADD COLUMN IF NOT EXISTS canje_ref TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount REAL DEFAULT 0;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS promo_code TEXT;
    -- Mensaje de bienvenida del cupón: contadores por día (sin datos de quién lo vio)
    CREATE TABLE IF NOT EXISTS cupon_eventos (
      dia DATE NOT NULL, codigo TEXT NOT NULL, evento TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (dia, codigo, evento)
    );
    -- Recompra: cuándo se le escribió por última vez para que vuelva a comprar
    ALTER TABLE customers ADD COLUMN IF NOT EXISTS recompra_aviso TIMESTAMP;
    -- Visitas del catálogo: una fila por navegador y día (número al azar, sin datos personales)
    CREATE TABLE IF NOT EXISTS visitas (
      dia DATE NOT NULL, visitante TEXT NOT NULL, paginas INTEGER NOT NULL DEFAULT 0, origen TEXT NOT NULL DEFAULT 'directo',
      movil BOOLEAN DEFAULT false, carrito BOOLEAN DEFAULT false, pedido BOOLEAN DEFAULT false, ultima TIMESTAMPTZ DEFAULT now(),
      PRIMARY KEY (dia, visitante)
    );
    CREATE TABLE IF NOT EXISTS visitas_producto (
      dia DATE NOT NULL, visitante TEXT NOT NULL, product_id INTEGER NOT NULL, PRIMARY KEY (dia, visitante, product_id)
    );
  `);

  // Aromas disponibles (catálogo "Tu vela, a tu gusto"); se editan desde Inventario → Aromas
  const { rows: ar } = await pool.query('SELECT COUNT(*) as c FROM aromas');
  if (parseInt(ar[0].c) === 0) {
    const aromas = ['Vainilla','Galleta','Cherry','Frutilla','Chocolate','Maracuyá','Mango','Sweet Coffee',
      'Café','Limón','100 aromas','Manzana canela','Mandarina','Toque navideño','Sandía','Jengibre','Cítrico'];
    for (let i = 0; i < aromas.length; i++) {
      await pool.query('INSERT INTO aromas (name, position) VALUES ($1,$2)', [aromas[i], i + 1]);
    }
  }

  // Mezclas de aromas iniciales (las que preparó Gian), una sola vez: si después las borra, no vuelven
  const { rows: sb } = await pool.query("SELECT 1 FROM app_settings WHERE key='blends_seeded'");
  if (!sb[0]) {
    const fs = require('fs'), path = require('path');
    const dir = path.join(__dirname, 'seed');
    const list = JSON.parse(fs.readFileSync(path.join(dir, 'mezclas.json'), 'utf8'));
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const file = path.join(dir, 'mezclas', b.img);
      const img = fs.existsSync(file) ? fs.readFileSync(file) : null;
      await pool.query(`INSERT INTO fragrance_blends (name,description,parts,favorite,position,image_mime,image_data,image_v) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [b.name, b.description, JSON.stringify(b.parts.map(([aroma, pct]) => ({ aroma, pct }))), b.favorite ? 1 : 0, i + 1, img ? 'image/jpeg' : null, img, img ? 1 : 0]);
    }
    await pool.query(`INSERT INTO app_settings (key,value) VALUES ('blends_seeded','true') ON CONFLICT (key) DO NOTHING`);
  }

  await require('./paso2027')(pool);
  await require('./figuras3d')(pool);

  const { rows } = await pool.query('SELECT COUNT(*) as c FROM users');
  if (parseInt(rows[0].c) === 0) {
    // Contraseñas iniciales desde variables de entorno (en Railway: GIAN_PASSWORD y LUIS_PASSWORD).
    // Sin variable: en local se usa 'mimo2026'; en producción se genera una al azar y se muestra en los logs
    // (el código es público, así que nunca hay una contraseña fija en producción).
    const isLocal = !process.env.DATABASE_URL || /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL);
    const initialPassword = (envValue, name) => {
      if (envValue) return envValue;
      if (isLocal) return 'mimo2026';
      const generated = crypto.randomBytes(9).toString('base64url');
      console.log(`⚠️  ${name}: sin variable de contraseña, se generó esta contraseña inicial: ${generated}`);
      return generated;
    };
    const users = [
      ['Gian', process.env.GIAN_EMAIL || 'gian@mimovelas.cl', initialPassword(process.env.GIAN_PASSWORD, 'Gian'), 'admin'],
      ['Luis', process.env.LUIS_EMAIL || 'luis@mimovelas.cl', initialPassword(process.env.LUIS_PASSWORD, 'Luis'), 'admin'],
    ];
    for (const [name, email, pass, role] of users) {
      const hash = await bcrypt.hash(pass, 10);
      await pool.query('INSERT INTO users (name,email,password,role) VALUES ($1,$2,$3,$4)', [name, email, hash, role]);
    }
    const cats = [{name:'Postres',icon:'🍰',color:'#62121D'},{name:'Bebidas',icon:'🍸',color:'#6E734D'},{name:'Aromáticas',icon:'🕯️',color:'#2B1D1F'}];
    for (const c of cats) {
      await pool.query('INSERT INTO categories (name,icon,color) VALUES ($1,$2,$3)', [c.name, c.icon, c.color]);
    }
    console.log('PostgreSQL inicializado correctamente');
  }
}

pool.ready = initSchema().catch(err => console.error('Error DB:', err.message));

pool.pool = pool;
module.exports = pool;
