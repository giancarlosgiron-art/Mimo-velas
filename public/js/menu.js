// ── Menú del panel ───────────────────────────────────────────
// Un solo lugar define los grupos: de aquí salen la barra lateral, las pestañas del celular y el botón "Más".
// ir: 'página' o 'página/parte'. accion: el botón de arriba a la derecha.
const MENU = [
  { id: 'hoy', t: 'Hoy', items: [{ t: 'Hoy', ir: 'dashboard' }] },
  { id: 'vender', t: 'Vender', items: [
    { t: 'Pedidos', ir: 'orders', aviso: 'badge-orders', accion: ['Nuevo pedido', 'openOrderModal'] },
    { t: 'Nueva venta', ir: 'sales', accion: ['Vaciar', 'resetPOS'] },
    { t: 'Bazar', ir: 'bazar', junto: ['ruleta'], accion: ['Vaciar venta', 'bzClear'] },
    { t: 'Clientes', ir: 'customers', accion: ['Nuevo cliente', 'openCustomerModal'] },
  ] },
  { id: 'velas', t: 'Velas', items: [
    { t: 'Catálogo de velas', ir: 'inventory', aviso: 'badge-stock', accion: ['Agregar vela', 'openProductModal'] },
    { t: 'Categorías', ir: 'categorias' },
    { t: 'Aromas', ir: 'aromas' },
  ] },
  { id: 'taller', t: 'Taller', items: [
    { t: 'Insumos', ir: 'taller/insumos', aviso: 'badge-taller', accion: ['Agregar insumo', 'openSupplyModal'] },
    { t: 'Costos por vela', ir: 'taller/costos' },
    { t: 'Producción', ir: 'taller/produccion' },
    { t: 'Recetas', ir: 'recetas', accion: ['Crear', 'recetasNew'] },
    { t: 'Calculadora de aroma', ir: 'taller/aroma' },
  ] },
  { id: 'pagina', t: 'Mi página', items: [
    { t: 'Campañas', ir: 'site/campanas', accion: ['Ver página', 'openCatalogSite'] },
    { t: 'Ventas y pagos', ir: 'site/ventas', accion: ['Ver página', 'openCatalogSite'] },
    { t: 'Contenido', ir: 'site/contenido', accion: ['Ver página', 'openCatalogSite'] },
    { t: 'Marca y contacto', ir: 'site/marca', accion: ['Ver página', 'openCatalogSite'] },
  ] },
  { id: 'numeros', t: 'Números', items: [
    { t: 'Resumen del mes', ir: 'mes' },
    { t: 'Reportes por fecha', ir: 'reports' },
    { t: 'Gastos', ir: 'expenses', accion: ['Registrar gasto', 'openExpenseModal'] },
    { t: 'Visitas', ir: 'visitas', accion: ['Actualizar', 'loadVisitas'] },
  ] },
];
// Pantallas que viven dentro de otra (pestañas)
const DENTRO = { ruleta: { t: 'Ruleta', accion: ['Abrir ruleta', 'openRuletaPublica'] } };

const avisosMenu = {};

/** Busca 'página/parte'. Con solo la página devuelve su primera parte. */
function buscarMenu(ir) {
  const [pagina] = ir.split('/');
  let primero = null;
  for (const grupo of MENU) for (const item of grupo.items) {
    if (item.ir === ir || item.junto?.includes(ir)) return { grupo, item };
    if (!primero && item.ir.split('/')[0] === pagina) primero = { grupo, item };
  }
  return primero;
}

function rutaActual() { return App.currentPage + (App.parte ? '/' + App.parte : ''); }

function avisoMenu(ids) {
  const n = ids.reduce((s, id) => s + (avisosMenu[id] || 0), 0);
  return n ? `<span class="nav-badge">${n}</span>` : '';
}

function pintarMenu() {
  const aqui = buscarMenu(rutaActual());
  if (!aqui) return;
  document.getElementById('menu-grupos').innerHTML = MENU.map(g => {
    const activo = g === aqui.grupo, solo = g.items.length === 1;
    return `<div class="menu-grupo ${activo ? 'abierto' : ''}">
      <button type="button" class="menu-titulo" onclick="navigate('${g.items[0].ir}')" ${solo && activo ? 'aria-current="page"' : ''}>${g.t}${solo ? '' : `<span class="menu-suma">${avisoMenu(g.items.map(i => i.aviso).filter(Boolean))}</span>`}</button>
      ${solo ? '' : `<div class="menu-items">${g.items.map(i => `
        <button type="button" class="menu-item" onclick="navigate('${i.ir}')" ${i === aqui.item ? 'aria-current="page"' : ''}>${i.t}${i.aviso ? avisoMenu([i.aviso]) : ''}</button>`).join('')}</div>`}
    </div>`;
  }).join('');

  // Celular: las páginas del mismo grupo, arriba
  const sub = document.getElementById('subnav');
  sub.hidden = aqui.grupo.items.length < 2;
  sub.innerHTML = aqui.grupo.items.map(i => `<button type="button" onclick="navigate('${i.ir}')" ${i === aqui.item ? 'aria-current="page"' : ''}>${i.t}</button>`).join('');
  const act = sub.querySelector('[aria-current]');
  if (act) sub.scrollLeft = act.offsetLeft - 16;

  // Celular: barra de abajo
  const barra = { orders: 'orders', sales: 'sales', bazar: 'sales', ruleta: 'sales' }[App.currentPage]
    || { hoy: 'dashboard', velas: 'inventory' }[aqui.grupo.id] || 'mas';
  document.querySelectorAll('.mobile-nav-item').forEach(el => el.classList.toggle('active', el.dataset.ir === barra));
  document.getElementById('aviso-pedidos').innerHTML = avisoMenu(['badge-orders']);

  // Título y botón de arriba
  const dentro = DENTRO[App.currentPage], info = dentro || aqui.item;
  const hora = new Date().getHours();
  document.getElementById('header-title').textContent = App.currentPage === 'dashboard'
    ? `${hora < 12 ? 'Buenos días' : hora < 20 ? 'Buenas tardes' : 'Buenas noches'}, ${(App.user?.name || '').split(' ')[0]}` : info.t;
  const btn = document.getElementById('header-action-btn');
  btn.style.display = info.accion ? '' : 'none';
  if (info.accion) btn.textContent = info.accion[0];
}

function updateBadge(id, count) {
  avisosMenu[id] = Number(count) || 0;
  if (App.user && App.currentPage) pintarMenu();
}

function handleHeaderAction() {
  const info = DENTRO[App.currentPage] || buscarMenu(rutaActual())?.item;
  if (info?.accion && window[info.accion[1]]) window[info.accion[1]]();
}

const CARGAR = {
  dashboard: () => loadHoy(), mes: () => loadDashboard(), inventory: () => loadInventory(), categorias: () => renderCategoriesEditor(),
  aromas: () => loadAromas(), sales: () => initPOS(), customers: () => loadCustomers(), orders: () => loadOrders(),
  reports: () => loadReports(), visitas: () => loadVisitas(), expenses: () => loadExpenses(), taller: () => loadTaller(),
  recetas: () => loadRecetas(), site: () => loadSite(), ruleta: () => loadRuleta(), bazar: () => loadBazar(),
};

// navigate('orders') · navigate('taller/costos'). Con la misma página y sin parte, se queda en la parte abierta.
async function navigate(ir, { historial = true } = {}) {
  let [page, parte] = String(ir).split('/');
  if (!CARGAR[page]) return;
  const misma = page === App.currentPage;
  if (!parte && misma) parte = App.parte;
  if (!parte) parte = buscarMenu(page)?.item.ir.split('/')[1];
  const cambia = !misma || parte !== App.parte;

  // Cambios sin guardar en Mi página: se avisa al salir, y un refresco no los borra
  if (App.currentPage === 'site' && SiteEditor.dirty) {
    if (!cambia) return;
    if (!confirm('Tienes cambios sin guardar. ¿Salir igual?')) { if (!historial) marcarRuta(true); return; }
    SiteEditor.dirty = false;
  }

  App.currentPage = page;
  App.parte = parte || '';
  if (page === 'taller') Taller.tab = parte;
  if (page === 'site' && cambia) SiteEditor.current = null;
  if (cambia && historial) marcarRuta();
  closeSidebar();
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + page));
  pintarMenu();
  if (cambia) window.scrollTo(0, 0);
  await CARGAR[page]();
}

// El botón "atrás" del teléfono vuelve a la pantalla anterior del panel
function marcarRuta() { try { history.pushState(null, '', '#' + rutaActual()); } catch {} }
window.addEventListener('popstate', () => { if (App.user) navigate(location.hash.slice(1) || 'dashboard', { historial: false }); });

// Taller cambia de pestaña por dentro (ej. "Ir a Costos por vela"): el menú lo sigue
function marcarParte(page, parte) {
  if (App.currentPage !== page || App.parte === parte) return;
  App.parte = parte;
  marcarRuta();
  pintarMenu();
}
