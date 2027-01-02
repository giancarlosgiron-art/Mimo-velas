// ── Hoy: lo que hay que atender ahora ────────────────────────
// Pedidos por responder, pedidos en preparación, accesos rápidos y cómo va el mes.
const escHoy = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function loadHoy() {
  const el = document.getElementById('hoy-root');
  try {
    const [pedidos, f, insumos] = await Promise.all([API.orders({ view: 'active' }), API.dashFinance(), API.supplies().catch(() => [])]);
    renderHoy(el, pedidos, f, insumos.filter(isLowSupply));
  } catch (err) {
    el.innerHTML = `<div class="empty-state"><h3>No se pudo cargar</h3><p>${escHoy(err.message)}</p><button class="btn btn-primary" onclick="loadHoy()">Intentar de nuevo</button></div>`;
  }
}

function hoyPedido(o, responder) {
  const nombre = o.customer_name || o.contact_name || 'Sin nombre', tel = o.customer_phone || o.contact_phone;
  const wa = responder && waCustomerLink(tel, `¡Hola${o.customer_name || o.contact_name ? ' ' + nombre.split(' ')[0] : ''}! Te escribimos de mimo por tu pedido 🕯️`);
  const detalle = String(o.description || '').split('\n').filter(Boolean)[0] || '';
  return `<li class="hoy-pedido">
    <button type="button" class="hoy-ver" onclick="openOrderDetail(${o.id})" aria-label="Ver el pedido ${o.id} de ${escHoy(nombre)}">
      <span class="hoy-nombre">${escHoy(nombre)}</span>
      <span class="hoy-detalle">${escHoy(detalle)}</span>
      <span class="hoy-meta">Pedido ${o.id}, ${timeAgo(o.created_at).toLowerCase()}${responder ? '' : `, ${o.status === 'paid' ? 'pagado' : 'confirmado'}`}</span>
    </button>
    <span class="hoy-monto">${fmt(o.total)}</span>
    ${wa ? `<a class="btn btn-primary" href="${wa}" target="_blank" rel="noopener">Responder</a>` : ''}
  </li>`;
}

function renderHoy(el, pedidos, f, porComprar) {
  const nuevos = pedidos.filter(o => o.status === 'pending').sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const marcha = pedidos.filter(o => o.status !== 'pending');
  const c = f.current, pctMeta = f.goal > 0 ? c.revenue / f.goal * 100 : 0;
  const avisos = [
    porComprar.length && [`${porComprar.length} ${porComprar.length === 1 ? 'insumo por comprar' : 'insumos por comprar'}`, 'taller/insumos'],
    f.noCost.length && [`${f.noCost.length} ${f.noCost.length === 1 ? 'vela sin costo cargado' : 'velas sin costo cargado'}`, 'taller/costos'],
  ].filter(Boolean);

  el.innerHTML = `
    <div class="hoy">
      <div class="hoy-izq">
      <section class="hoy-pedidos hoy-nuevos">
        <h2>${nuevos.length ? `${nuevos.length} ${nuevos.length === 1 ? 'pedido' : 'pedidos'} por responder` : 'Todo respondido'}</h2>
        ${nuevos.length ? `<ul>${nuevos.slice(0, 6).map(o => hoyPedido(o, true)).join('')}</ul>`
          : '<p class="hoy-nota">Cuando alguien pida por la página, aparece aquí.</p>'}
        ${nuevos.length > 6 ? `<button type="button" class="hoy-link" onclick="navigate('orders')">Ver los ${nuevos.length}</button>` : ''}
      </section>
      ${marcha.length ? `<section class="hoy-pedidos hoy-marcha"><h3>En preparación</h3><ul>${marcha.slice(0, 5).map(o => hoyPedido(o, false)).join('')}</ul>
          ${marcha.length > 5 ? `<button type="button" class="hoy-link" onclick="navigate('orders')">Ver los ${marcha.length}</button>` : ''}</section>` : ''}
      </div>

      <div class="hoy-lado">
        <section class="hoy-rapido" aria-label="Accesos rápidos">
          <button type="button" onclick="navigate('sales')">Nueva venta</button>
          <button type="button" onclick="openOrderModal()">Nuevo pedido</button>
          <button type="button" onclick="navigate('bazar')">Vender en bazar</button>
          <button type="button" onclick="openExpenseModal()">Registrar gasto</button>
        </section>
        <section class="hoy-mes">
          <h3>Ventas de ${monthLabel(f.month).split(' ')[0]}</h3>
          <p class="hoy-cifra">${fmt(c.revenue)}</p>
          <p>Te quedan ${fmt(c.net)} después de costos y gastos.</p>
          ${f.goal ? `<div class="hoy-meta-barra"><div style="width:${Math.min(100, pctMeta)}%"></div></div>
            <p>${c.revenue >= f.goal ? 'Llegaste a la meta del mes.' : `Llevas el ${pct(pctMeta)} de la meta, faltan ${fmt(f.goal - c.revenue)}.`}</p>` : ''}
          <div class="hoy-links">
            <button type="button" class="hoy-link" onclick="navigate('mes')">Ver el mes completo</button>
            <button type="button" class="hoy-link" onclick="editGoal(${f.goal || 0})">${f.goal ? 'Cambiar meta' : 'Poner una meta'}</button>
          </div>
        </section>
        ${avisos.length ? `<section class="hoy-avisos"><h3>Para revisar</h3>${avisos.map(([t, ir]) => `<button type="button" class="hoy-link" onclick="navigate('${ir}')">${t}</button>`).join('')}</section>` : ''}
      </div>
    </div>`;
}
