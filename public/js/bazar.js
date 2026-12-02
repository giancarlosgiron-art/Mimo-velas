// Bazar: caja rápida para ferias. Tocas las velas (o escribes un producto libre), eliges efectivo o
// transferencia y registras. Cada venta queda en Ventas con el nombre del bazar, así entra en tus reportes.
const Bz = { products: [], sales: [], cart: [], method: 'cash', total: null, event: '', filter: '' };

const bzEsc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bzDefaultEvent = () => 'Bazar ' + new Date().toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });

async function loadBazar() {
  try { Bz.event = localStorage.getItem('mimo_bazar_event') || bzDefaultEvent(); } catch { Bz.event = bzDefaultEvent(); }
  const el = document.getElementById('bazar-content');
  el.innerHTML = '<div class="loading">Cargando…</div>';
  try {
    const prods = await API.products({ limit: 500 });
    Bz.products = (Array.isArray(prods) ? prods : (prods.products || []))
      .filter(p => p.visible !== 0 && Number(p.sale_price) > 0)
      .sort((a, b) => (a.category_name || '~').localeCompare(b.category_name || '~') || a.name.localeCompare(b.name));
    await bzLoadSales();
    bzRender();
  } catch (err) { el.innerHTML = `<div class="empty-state"><p>Error: ${bzEsc(err.message)}</p></div>`; }
}

async function bzLoadSales() {
  Bz.sales = await API.sales({ event: Bz.event, limit: 1000 });
}

const bzSubtotal = () => Bz.cart.reduce((a, i) => a + i.price * i.qty, 0);
const bzTotal = () => (Bz.total == null ? bzSubtotal() : Bz.total);

function bzRender() {
  const el = document.getElementById('bazar-content');
  const q = Bz.filter.toLowerCase();
  const list = Bz.products.filter(p => !q || p.name.toLowerCase().includes(q));
  el.innerHTML = `
    <div class="bz-event card">
      <label>Nombre del bazar</label>
      <div class="bz-event-row">
        <input class="form-control" id="bz-event" value="${bzEsc(Bz.event)}" list="bz-events" />
        <datalist id="bz-events"></datalist>
        <button class="btn btn-secondary btn-sm" onclick="bzSetEvent()">Cambiar</button>
      </div>
      <small class="text-muted">Las ventas se guardan con este nombre. Mañana puedes abrir otro bazar con otro nombre.</small>
    </div>

    <div class="bz-layout">
      <div class="bz-left">
        <input class="form-control bz-search" placeholder="🔍 Buscar vela…" value="${bzEsc(Bz.filter)}" oninput="Bz.filter=this.value;bzRenderGrid()" />
        <div class="bz-grid" id="bz-grid">${bzGrid(list)}</div>
        <div class="card bz-free">
          <div class="bz-free-title">✍️ Producto libre (algo que no está en la lista)</div>
          <div class="bz-free-row">
            <input class="form-control" id="bz-free-name" placeholder="Nombre" />
            <input class="form-control" id="bz-free-price" type="number" inputmode="numeric" placeholder="Precio" />
            <button class="btn btn-secondary" onclick="bzAddFree()">Agregar</button>
          </div>
        </div>
      </div>

      <div class="bz-right">
        <div class="card bz-ticket" id="bz-ticket">${bzTicket()}</div>
        <div class="card" id="bz-summary">${bzSummary()}</div>
      </div>
    </div>
    <div class="card" id="bz-history">${bzHistory()}</div>
    <button class="bz-bar" id="bz-bar" onclick="document.getElementById('bz-ticket').scrollIntoView({behavior:'smooth',block:'start'})">${bzBar()}</button>`;
  API.saleEvents().then(evs => {
    const dl = document.getElementById('bz-events');
    if (dl) dl.innerHTML = evs.map(e => `<option value="${bzEsc(e.event)}">`).join('');
  }).catch(() => {});
}

function bzGrid(list) {
  return list.map(p => {
    const inCart = Bz.cart.find(i => i.product_id === p.id);
    return `<button class="bz-prod ${inCart ? 'on' : ''}" onclick="bzAdd(${p.id})">
      ${p.image ? `<img src="${bzEsc(p.image)}" alt="" loading="lazy" />` : '<span class="bz-noimg">🕯️</span>'}
      ${inCart ? `<span class="bz-badge">${inCart.qty}</span>` : ''}
      <span class="bz-pname">${bzEsc(p.name)}</span>
      <span class="bz-pprice">${fmt(p.sale_price)}</span>
    </button>`;
  }).join('') || '<p class="text-muted">No hay velas con ese nombre.</p>';
}
function bzRenderGrid() {
  const q = Bz.filter.toLowerCase();
  document.getElementById('bz-grid').innerHTML = bzGrid(Bz.products.filter(p => !q || p.name.toLowerCase().includes(q)));
}

function bzTicket() {
  if (!Bz.cart.length) return '<div class="bz-ticket-title">Venta actual</div><p class="text-muted">Toca las velas que se llevan.</p>';
  const sub = bzSubtotal();
  return `<div class="bz-ticket-title">Venta actual</div>
    ${Bz.cart.map((i, k) => `<div class="bz-line">
      <div class="bz-line-name">${bzEsc(i.name)}<small>${fmt(i.price)} c/u</small></div>
      <div class="bz-qty">
        <button onclick="bzQty(${k},-1)">−</button><span>${i.qty}</span><button onclick="bzQty(${k},1)">+</button>
      </div>
      <div class="bz-line-total">${fmt(i.price * i.qty)}</div>
    </div>`).join('')}
    <div class="bz-pay">
      <button class="bz-method ${Bz.method === 'cash' ? 'on' : ''}" onclick="bzMethod('cash')">💵 Efectivo</button>
      <button class="bz-method ${Bz.method === 'transfer' ? 'on' : ''}" onclick="bzMethod('transfer')">📲 Transferencia</button>
    </div>
    <label class="bz-total-label">Monto cobrado ${Bz.total != null && Bz.total !== sub ? `<small>(lista: ${fmt(sub)} · ${Bz.total < sub ? 'descuento ' + fmt(sub - Bz.total) : 'extra ' + fmt(Bz.total - sub)})</small>` : ''}</label>
    <input class="form-control bz-total" type="number" inputmode="numeric" value="${bzTotal()}" onchange="bzSetTotal(this.value)" />
    <input class="form-control" id="bz-note" placeholder="Nota (opcional): nombre del cliente, aroma…" />
    <div class="bz-actions">
      <button class="btn btn-ghost" onclick="bzClear()">Vaciar</button>
      <button class="btn btn-primary bz-save" onclick="bzSave()">Registrar venta · ${fmt(bzTotal())}</button>
    </div>`;
}

// Barra fija en el celular: cuántas velas lleva la venta y el total, y lleva a "Venta actual"
function bzBar() {
  const n = Bz.cart.reduce((a, i) => a + i.qty, 0);
  return n ? `<span>🛍️ ${n} ${n === 1 ? 'vela' : 'velas'}</span><span>${fmt(bzTotal())} · Cobrar ↓</span>` : '<span>Toca una vela para empezar</span>';
}
function bzRefresh() {
  document.getElementById('bz-ticket').innerHTML = bzTicket();
  const bar = document.getElementById('bz-bar');
  if (bar) bar.innerHTML = bzBar();
  bzRenderGrid();
}

function bzAdd(id) {
  const p = Bz.products.find(x => x.id === id);
  if (!p) return;
  const line = Bz.cart.find(i => i.product_id === id);
  if (line) line.qty++;
  else Bz.cart.push({ product_id: p.id, name: p.name, price: Number(p.sale_price), qty: 1 });
  Bz.total = null;
  bzRefresh();
}
function bzAddFree() {
  const name = document.getElementById('bz-free-name').value.trim();
  const price = Number(document.getElementById('bz-free-price').value);
  if (!name || !(price > 0)) return toast('Escribe el nombre y el precio', 'warning');
  Bz.cart.push({ product_id: null, name, price, qty: 1 });
  Bz.total = null;
  document.getElementById('bz-free-name').value = '';
  document.getElementById('bz-free-price').value = '';
  bzRefresh();
}
function bzQty(k, d) {
  const i = Bz.cart[k];
  if (!i) return;
  i.qty += d;
  if (i.qty <= 0) Bz.cart.splice(k, 1);
  Bz.total = null;
  bzRefresh();
}
function bzMethod(m) { Bz.method = m; bzRefresh(); }
function bzSetTotal(v) {
  const n = Math.max(0, Math.round(Number(v) || 0));
  Bz.total = n === bzSubtotal() ? null : n;
  bzRefresh();
}
function bzClear() { Bz.cart = []; Bz.total = null; bzRefresh(); }

function bzSetEvent() {
  const v = document.getElementById('bz-event').value.trim();
  if (!v) return toast('Ponle un nombre al bazar', 'warning');
  Bz.event = v;
  try { localStorage.setItem('mimo_bazar_event', v); } catch {}
  bzLoadSales().then(() => { bzRender(); toast('Bazar: ' + v); }).catch(e => toast(e.message, 'error'));
}

let bzSaving = false;
async function bzSave() {
  if (bzSaving || !Bz.cart.length) return;
  // Si escribieron otro nombre de bazar y no tocaron "Cambiar", se usa el escrito
  const typed = document.getElementById('bz-event')?.value.trim();
  if (typed && typed !== Bz.event) { Bz.event = typed; try { localStorage.setItem('mimo_bazar_event', typed); } catch {} }
  const sub = bzSubtotal(), total = bzTotal();
  bzSaving = true;
  try {
    await API.createSale({
      event: Bz.event,
      items: Bz.cart.map(i => ({ product_id: i.product_id, product_name: i.name, quantity: i.qty, unit_price: i.price })),
      // El monto cobrado manda: si es menor, la diferencia queda como descuento; si es mayor, se reparte en los precios
      discount: total < sub ? sub - total : 0,
      ...(total > sub ? { items: bzScaleItems(total / sub) } : {}),
      payment_method: Bz.method,
      notes: document.getElementById('bz-note')?.value.trim() || '',
    });
    toast(`Venta registrada · ${fmt(total)} ${Bz.method === 'cash' ? '💵' : '📲'}`);
    Bz.cart = []; Bz.total = null;
    await bzLoadSales();
    bzRender();
  } catch (err) { toast('No se pudo registrar: ' + err.message, 'error'); }
  finally { bzSaving = false; }
}
function bzScaleItems(f) {
  return Bz.cart.map(i => ({ product_id: i.product_id, product_name: i.name, quantity: i.qty, unit_price: Math.round(i.price * f) }));
}

function bzSummary() {
  const s = Bz.sales;
  const sum = (m) => s.filter(x => !m || x.payment_method === m).reduce((a, x) => a + Number(x.total), 0);
  const units = s.reduce((a, x) => a + (x.items || []).reduce((b, i) => b + Number(i.quantity), 0), 0);
  const byProd = {};
  for (const x of s) {
    // Si hubo descuento, se reparte entre las velas de esa venta para que el resumen cuadre con lo cobrado
    const list = (x.items || []).reduce((a, i) => a + Number(i.quantity) * Number(i.unit_price), 0);
    const f = list > 0 ? Number(x.total) / list : 1;
    for (const i of x.items || []) {
      const k = i.product_name || 'Producto';
      byProd[k] = byProd[k] || { qty: 0, amount: 0 };
      byProd[k].qty += Number(i.quantity);
      byProd[k].amount += Number(i.quantity) * Number(i.unit_price) * f;
    }
  }
  const rows = Object.entries(byProd).sort((a, b) => b[1].qty - a[1].qty);
  return `<div class="bz-ticket-title">Resumen · ${bzEsc(Bz.event)}</div>
    <div class="bz-kpis">
      <div><span>Total vendido</span><b>${fmt(sum())}</b></div>
      <div><span>💵 Efectivo</span><b>${fmt(sum('cash'))}</b></div>
      <div><span>📲 Transferencia</span><b>${fmt(sum('transfer'))}</b></div>
      <div><span>Ventas · velas</span><b>${s.length} · ${units}</b></div>
    </div>
    ${rows.length ? `<table class="bz-table"><thead><tr><th>Producto</th><th>Cant.</th><th>Monto</th></tr></thead><tbody>
      ${rows.map(([n, r]) => `<tr><td>${bzEsc(n)}</td><td>${r.qty}</td><td>${fmt(r.amount)}</td></tr>`).join('')}
    </tbody></table>` : ''}`;
}

function bzHistory() {
  if (!Bz.sales.length) return '<div class="bz-ticket-title">Ventas registradas</div><p class="text-muted">Aún no hay ventas en este bazar.</p>';
  return `<div class="bz-ticket-title">Ventas registradas (${Bz.sales.length})</div>
    <table class="bz-table"><thead><tr><th>Hora</th><th>Productos</th><th>Pago</th><th>Monto</th><th></th></tr></thead><tbody>
    ${Bz.sales.map(x => `<tr>
      <td>${new Date(x.created_at).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}</td>
      <td>${(x.items || []).map(i => `${i.quantity}× ${bzEsc(i.product_name)}`).join(', ')}${x.notes ? `<small class="text-muted"> · ${bzEsc(x.notes)}</small>` : ''}</td>
      <td>${x.payment_method === 'transfer' ? '📲 Transf.' : x.payment_method === 'cash' ? '💵 Efectivo' : bzEsc(x.payment_method)}</td>
      <td><b>${fmt(x.total)}</b>${Number(x.discount) > 0 ? `<small class="text-muted"> (−${fmt(x.discount)})</small>` : ''}</td>
      <td><button class="btn btn-ghost btn-sm" title="Anular venta" onclick="bzDelete(${x.id})">🗑️</button></td>
    </tr>`).join('')}
    </tbody></table>`;
}

async function bzDelete(id) {
  const x = Bz.sales.find(s => s.id === id);
  if (!x || !confirm(`¿Anular esta venta de ${fmt(x.total)}? Se borra y las velas vuelven al stock.`)) return;
  try {
    await API.deleteSale(id);
    toast('Venta anulada');
    await bzLoadSales();
    bzRender();
  } catch (err) { toast('No se pudo anular: ' + err.message, 'error'); }
}
