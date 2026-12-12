// Inventario → producto: "Paquete de regalo" y "Caja de regalo".
// Un paquete son pasos que arma el cliente en el catálogo, por ejemplo:
//   Bolsa navideña: 1) Velas de decoración · elige 2  2) Vela aromática · elige 1
//   Caja quemador:  1) Wax melt · elige 1 (Mandarina, Frutos rojos, Frutilla, Chocolate)
// Cada paso es de "velas del catálogo" (marcas cuáles puede elegir) o de una "lista escrita".
let PackDraft = [];
let packProducts = [];

const pkEsc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function renderPack(pack, giftOn, giftPrice) {
  PackDraft = (pack || []).map(s => ({ label: s.label || '', count: s.count || 1, kind: s.kind === 'list' ? 'list' : 'products',
    product_ids: (s.product_ids || []).map(Number), items: s.items || [], repeat: s.repeat !== false, q: '' }));
  document.getElementById('pm-gift-box').checked = !!giftOn;
  document.getElementById('pm-gift-price').value = giftOn || giftPrice ? (giftPrice || '') : '';
  packGiftToggle();
  try {
    packProducts = (typeof invProducts !== 'undefined' && invProducts.length) ? invProducts : await API.products({ admin: true });
  } catch { packProducts = []; }
  document.getElementById('pm-pack-box').open = PackDraft.length > 0;
  packDraw();
}

function packGiftToggle() {
  const on = document.getElementById('pm-gift-box').checked;
  document.getElementById('pm-gift-price-wrap').style.display = on ? '' : 'none';
}

function addPackSlot(kind) {
  PackDraft.push({ label: kind === 'list' ? 'Elige tu aroma' : 'Elige tus velas', count: 1, kind, product_ids: [], items: [], repeat: true, q: '' });
  packDraw();
  const inputs = document.querySelectorAll('#pm-pack .pk-label');
  inputs[inputs.length - 1]?.select();
}

function packDraw() {
  const editing = Number(document.getElementById('pm-id').value) || 0;
  const el = document.getElementById('pm-pack');
  if (!PackDraft.length) {
    el.innerHTML = '<p class="text-muted text-sm" style="margin:4px 0 10px">Esta vela no es un paquete. Agrega un paso si quieres que el cliente arme su regalo.</p>';
    return;
  }
  el.innerHTML = PackDraft.map((s, i) => {
    let body;
    if (s.kind === 'list') {
      body = `<textarea class="form-control" rows="3" placeholder="Una por línea, ej:&#10;Mandarina&#10;Frutos rojos&#10;Frutilla&#10;Chocolate"
        oninput="PackDraft[${i}].items=this.value.split('\\n').map(x=>x.trim()).filter(Boolean)">${pkEsc(s.items.join('\n'))}</textarea>`;
    } else {
      const q = (s.q || '').toLowerCase();
      const groups = {};
      for (const p of packProducts) {
        if (p.id === editing || (p.pack || []).length) continue; // un paquete no va dentro de otro
        if (q && !p.name.toLowerCase().includes(q)) continue;
        const c = p.category_name || 'Sin categoría';
        (groups[c] = groups[c] || []).push(p);
      }
      body = `<input class="form-control pk-search" placeholder="🔍 Buscar vela…" value="${pkEsc(s.q)}" oninput="PackDraft[${i}].q=this.value;packDraw();packRefocus(${i})" />
        <div class="pk-count">${s.product_ids.length} ${s.product_ids.length === 1 ? 'vela marcada' : 'velas marcadas'}</div>
        ${Object.entries(groups).map(([c, list]) => `
          <div class="pk-cat"><span>${pkEsc(c)}</span>
            <button type="button" class="btn btn-ghost btn-sm" onclick="packToggleCat(${i}, ${pkEsc(JSON.stringify(list.map(p => p.id)))})">Marcar / desmarcar todas</button></div>
          <div class="pk-prods">${list.map(p => `
            <label class="pk-prod ${s.product_ids.includes(p.id) ? 'on' : ''}">
              <input type="checkbox" ${s.product_ids.includes(p.id) ? 'checked' : ''} onchange="packToggle(${i}, ${p.id}, this.checked)" />
              ${p.image ? `<img src="${pkEsc(p.image)}" alt="" loading="lazy" />` : '<span class="pk-noimg">🕯️</span>'}
              <span>${pkEsc(p.name)}</span>
            </label>`).join('')}</div>`).join('') || '<p class="text-muted text-sm">No hay velas con ese nombre.</p>'}`;
    }
    return `<div class="pk-slot">
      <div class="pk-head">
        <span class="pk-num">${i + 1}</span>
        <input class="form-control pk-label" value="${pkEsc(s.label)}" placeholder="Ej: Velas de decoración" oninput="PackDraft[${i}].label=this.value" />
        <label class="pk-n">Elige <input class="form-control" type="number" min="1" max="10" value="${s.count}" oninput="PackDraft[${i}].count=Math.max(1,parseInt(this.value)||1)" /></label>
        <select class="form-control pk-kind" onchange="PackDraft[${i}].kind=this.value;packDraw()">
          <option value="products" ${s.kind === 'products' ? 'selected' : ''}>de velas del catálogo</option>
          <option value="list" ${s.kind === 'list' ? 'selected' : ''}>de una lista escrita</option>
        </select>
        <button type="button" class="btn btn-ghost btn-sm" title="Subir" onclick="packMove(${i},-1)" ${i ? '' : 'disabled'}>↑</button>
        <button type="button" class="btn btn-ghost btn-sm" title="Quitar paso" onclick="PackDraft.splice(${i},1);packDraw()">✕</button>
      </div>
      <label class="pk-repeat"><input type="checkbox" ${s.repeat ? 'checked' : ''} onchange="PackDraft[${i}].repeat=this.checked" /> Puede repetir (ej. 2 renos)</label>
      ${body}
    </div>`;
  }).join('');
}

function packRefocus(i) {
  const el = document.querySelectorAll('#pm-pack .pk-slot')[i]?.querySelector('.pk-search');
  if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
}
function packToggle(i, id, on) {
  const s = PackDraft[i];
  s.product_ids = on ? [...new Set([...s.product_ids, id])] : s.product_ids.filter(x => x !== id);
  packDraw();
}
function packToggleCat(i, ids) {
  const s = PackDraft[i];
  const all = ids.every(id => s.product_ids.includes(id));
  s.product_ids = all ? s.product_ids.filter(x => !ids.includes(x)) : [...new Set([...s.product_ids, ...ids])];
  packDraw();
}
function packMove(i, d) {
  const j = i + d;
  if (j < 0 || j >= PackDraft.length) return;
  [PackDraft[i], PackDraft[j]] = [PackDraft[j], PackDraft[i]];
  packDraw();
}

/** Lo que se guarda */
function readPack() {
  return PackDraft.map(({ q, ...s }) => s).filter(s => (s.kind === 'list' ? s.items.length : s.product_ids.length) > 0);
}
function readGiftBox() {
  const on = document.getElementById('pm-gift-box').checked;
  return { gift_box: on, gift_box_price: on ? Math.max(0, Math.round(Number(document.getElementById('pm-gift-price').value) || 0)) : 0 };
}
/** Avisa si un paso quedó sin velas/opciones (no se guardaría) */
function packWarnings() {
  return PackDraft.map((s, i) => (s.kind === 'list' ? s.items.length : s.product_ids.length) ? null
    : `El paso ${i + 1} (${s.label || 'sin nombre'}) no tiene ${s.kind === 'list' ? 'opciones escritas' : 'velas marcadas'}`).filter(Boolean);
}
