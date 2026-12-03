// ── Ruleta del bazar ─────────────────────────────────────────
// Pestaña Participantes: correos que dejaron en /ruleta, su resultado y si canjearon.
//   En el stand: busca el código que te muestran y marca "Canjear".
// Pestaña Premios: casillas de la rueda, probabilidad y colores (se guardan en el servidor).

const Ruleta = { tab: 'participantes', rows: [], resumen: [], q: '', cfg: null, colores: {}, dirty: false };

const RUL_TIPOS = {
  premio: { label: '🎁 Premio', hint: 'Gana y recibe un código' },
  nada:   { label: '🙃 Sigue participando', hint: 'Sin premio' },
  otra:   { label: '🔁 Gira otra vez', hint: 'Un giro extra' },
};
const RUL_COLORES = { borgona: 'Borgoña', verde: 'Verde', crema: 'Crema', rosa: 'Rosa', pistacho: 'Pistacho' };

function escRul(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

async function loadRuleta() {
  const el = document.getElementById('ruleta-content');
  el.innerHTML = `
    <div class="tabs-bar" style="display:flex;gap:8px;margin-bottom:18px;flex-wrap:wrap">
      <button class="btn ${Ruleta.tab === 'participantes' ? 'btn-primary' : 'btn-secondary'}" onclick="ruletaTab('participantes')">💌 Participantes</button>
      <button class="btn ${Ruleta.tab === 'premios' ? 'btn-primary' : 'btn-secondary'}" onclick="ruletaTab('premios')">🎡 Premios</button>
    </div>
    <div id="ruleta-tab"></div>`;
  try {
    if (Ruleta.tab === 'premios') {
      if (!Ruleta.cfg || !Ruleta.dirty) {
        const r = await API.get('/ruleta/premios');
        Ruleta.colores = r.colores;
        Ruleta.cfg = { vence: r.vence, instagram: r.instagram, catalogo: r.catalogo, premios: r.premios };
      }
      renderRuletaPremios();
    } else {
      const { participantes, resumen } = await API.get('/ruleta');
      Ruleta.rows = participantes;
      Ruleta.resumen = resumen;
      renderRuletaParticipantes();
    }
  } catch (err) {
    toast('Error cargando la ruleta: ' + err.message, 'error');
  }
}

function ruletaTab(t) {
  if (Ruleta.tab === 'premios' && t !== 'premios' && Ruleta.dirty && !confirm('Tienes cambios sin guardar en los premios. ¿Salir igual?')) return;
  if (t !== 'premios') Ruleta.dirty = false;
  Ruleta.tab = t;
  loadRuleta();
}

// ── Participantes ──────────────────────────────────

function renderRuletaParticipantes() {
  const el = document.getElementById('ruleta-tab');
  const rows = Ruleta.rows;
  const canjeados = rows.filter(r => r.canjeado_at).length;

  el.innerHTML = `
    <div class="stats-grid" style="grid-template-columns:repeat(auto-fill,minmax(170px,1fr));margin-bottom:20px">
      <div class="stat-card"><span class="stat-icon">💌</span><div class="stat-label">Correos</div><div class="stat-value">${rows.length}</div></div>
      <div class="stat-card"><span class="stat-icon">🎁</span><div class="stat-label">Premios canjeados</div><div class="stat-value">${canjeados}</div></div>
      ${Ruleta.resumen.map(p => `<div class="stat-card"><div class="stat-label">${escRul(p.titulo)}</div><div class="stat-value">${p.n}</div></div>`).join('')}
    </div>

    <div class="card" style="margin-bottom:20px">
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <input id="ruleta-q" class="form-control" style="flex:1;min-width:200px" placeholder="Buscar código, correo o nombre…" value="${escRul(Ruleta.q)}">
        <button class="btn btn-secondary" onclick="ruletaCSV()">⬇️ Descargar Excel (CSV)</button>
      </div>
    </div>

    <div class="card"><div id="ruleta-tabla"></div></div>`;

  const q = document.getElementById('ruleta-q');
  q.addEventListener('input', () => { Ruleta.q = q.value; renderRuletaTabla(); });
  renderRuletaTabla();
}

function renderRuletaTabla() {
  const q = Ruleta.q.trim().toLowerCase();
  const rows = Ruleta.rows.filter(r => !q || [r.codigo, r.email, r.nombre].some(v => (v || '').toLowerCase().includes(q)));
  const el = document.getElementById('ruleta-tabla');
  if (!rows.length) {
    el.innerHTML = `<div class="empty-state" style="padding:30px;text-align:center;color:var(--text-muted)">${Ruleta.rows.length ? 'No hay coincidencias.' : 'Todavía nadie ha girado la ruleta.'}</div>`;
    return;
  }
  el.innerHTML = `
    <div class="table-wrap"><table>
      <thead><tr><th>Código</th><th>Persona</th><th>Resultado</th><th>Fecha</th><th></th></tr></thead>
      <tbody>${rows.map(r => `
        <tr>
          <td style="font-family:ui-monospace,Menlo,monospace;font-weight:700;white-space:nowrap">${r.sin_premio ? '<span style="color:var(--text-muted)">—</span>' : escRul(r.codigo)}</td>
          <td>${r.nombre ? `<strong>${escRul(r.nombre)}</strong><br>` : ''}<small>${escRul(r.email)}</small></td>
          <td>${escRul(r.premio)}${r.giro_extra ? ' <small title="Le salió Gira otra vez primero">🔁</small>' : ''}</td>
          <td style="font-size:0.78rem;white-space:nowrap">${fmtDate(r.created_at)}</td>
          <td style="text-align:right;white-space:nowrap">${r.sin_premio ? '' : r.canjeado_at
            ? `<span class="badge badge-success">Canjeado</span>${r.canje_ref ? ` <small class="text-muted">${escRul(r.canje_ref)}</small>` : ''} <button class="btn btn-sm btn-ghost" onclick="ruletaCanjear(${r.id}, false)" title="Deshacer">↩︎</button>`
            : `<button class="btn btn-sm btn-primary" onclick="ruletaCanjear(${r.id}, true)">Canjear</button>`}</td>
        </tr>`).join('')}
      </tbody>
    </table></div>`;
}

async function ruletaCanjear(id, canjeado) {
  try {
    const row = await API.put(`/ruleta/${id}/canjear`, { canjeado });
    Ruleta.rows = Ruleta.rows.map(r => r.id === id ? row : r);
    renderRuletaParticipantes();
    toast(canjeado ? 'Premio marcado como canjeado' : 'Canje deshecho');
  } catch (err) { toast(err.message, 'error'); }
}

async function ruletaCSV() {
  try {
    const res = await fetch('/api/ruleta/csv', { headers: { Authorization: `Bearer ${API.token()}` } });
    if (!res.ok) throw new Error('No se pudo descargar');
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: 'ruleta-mimo.csv' });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) { toast(err.message, 'error'); }
}

function openRuletaPublica() { window.open('/ruleta/', '_blank', 'noopener'); }

// ── Premios (editor) ───────────────────────────────

function renderRuletaPremios() {
  const el = document.getElementById('ruleta-tab');
  const { premios } = Ruleta.cfg;
  const total = premios.reduce((s, p) => s + (Number(p.peso) || 0), 0) || 1;
  const sel = (name, opts, val, i) => `<select class="form-control" onchange="ruletaSet(${i},'${name}',this.value)">${Object.entries(opts).map(([k, v]) => `<option value="${k}" ${k === val ? 'selected' : ''}>${typeof v === 'string' ? v : v.label}</option>`).join('')}</select>`;

  // Aviso de marca: borgoña y verde no deberían quedar juntos (la rueda es circular)
  const choques = premios.some((p, i) => { const q = premios[(i + 1) % premios.length]; return premios.length > 1 && ((p.color === 'borgona' && q.color === 'verde') || (p.color === 'verde' && q.color === 'borgona')); });

  el.innerHTML = `
    <div style="display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:20px;align-items:start" class="ruleta-editor">
      <div>
        ${premios.map((p, i) => `
          <div class="card" style="margin-bottom:12px;padding:14px">
            <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap">
              <span style="width:22px;height:22px;border-radius:50%;background:${Ruleta.colores[p.color]?.fondo};border:1px solid rgba(0,0,0,.15);flex:none"></span>
              <strong style="flex:1;min-width:120px">${i + 1}. ${escRul(p.rueda || '—')}</strong>
              <span class="badge badge-accent" title="Probabilidad de que salga">${Math.round((Number(p.peso) || 0) / total * 1000) / 10}%</span>
              <button class="btn btn-sm btn-ghost" onclick="ruletaMove(${i},-1)" ${i === 0 ? 'disabled' : ''} title="Subir">↑</button>
              <button class="btn btn-sm btn-ghost" onclick="ruletaMove(${i},1)" ${i === premios.length - 1 ? 'disabled' : ''} title="Bajar">↓</button>
              <button class="btn btn-sm btn-ghost" onclick="ruletaDel(${i})" title="Quitar">🗑</button>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px">
              <div><label class="form-label">Tipo</label>${sel('tipo', RUL_TIPOS, p.tipo, i)}</div>
              <div><label class="form-label">✏️ Nombre en la rueda</label><input class="form-control" maxlength="22" value="${escRul(p.rueda)}" oninput="ruletaSet(${i},'rueda',this.value,true)" onchange="renderRuletaPremios()"></div>
              <div><label class="form-label">Probabilidad (peso)</label><input class="form-control" type="number" min="0" max="1000" value="${escRul(p.peso)}" oninput="ruletaSet(${i},'peso',this.value,true)" onchange="renderRuletaPremios()"></div>
              <div><label class="form-label">Color</label>${sel('color', RUL_COLORES, p.color, i)}</div>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;margin-top:10px">
              <div><label class="form-label">✏️ Nombre al salir (lo que ve la persona)</label><input class="form-control" maxlength="60" value="${escRul(p.titulo)}" oninput="ruletaSet(${i},'titulo',this.value,true)"></div>
              <div><label class="form-label">Mensaje debajo</label><input class="form-control" maxlength="160" value="${escRul(p.detalle)}" oninput="ruletaSet(${i},'detalle',this.value,true)"></div>
            </div>
          </div>`).join('')}

        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">
          <button class="btn btn-secondary" onclick="ruletaAdd('premio')" ${premios.length >= 12 ? 'disabled' : ''}>+ Premio</button>
          <button class="btn btn-secondary" onclick="ruletaAdd('nada')" ${premios.length >= 12 ? 'disabled' : ''}>+ Sigue participando</button>
          <button class="btn btn-secondary" onclick="ruletaAdd('otra')" ${premios.length >= 12 ? 'disabled' : ''}>+ Gira otra vez</button>
        </div>

        <div class="card" style="padding:14px">
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px">
            <div><label class="form-label">Premios válidos hasta el</label><input class="form-control" maxlength="60" value="${escRul(Ruleta.cfg.vence)}" oninput="Ruleta.cfg.vence=this.value;Ruleta.dirty=true"></div>
            <div><label class="form-label">Instagram</label><input class="form-control" maxlength="60" value="@${escRul(Ruleta.cfg.instagram)}" oninput="Ruleta.cfg.instagram=this.value;Ruleta.dirty=true"></div>
            <div><label class="form-label">Botón del final: enlace al catálogo</label><input class="form-control" maxlength="200" value="${escRul(Ruleta.cfg.catalogo || '')}" oninput="Ruleta.cfg.catalogo=this.value;Ruleta.dirty=true"></div>
          </div>
        </div>
      </div>

      <div style="position:sticky;top:16px">
        <div class="card" style="padding:16px;text-align:center">
          <div class="stat-label" style="margin-bottom:10px">Vista previa</div>
          <div style="width:100%;max-width:260px;margin:0 auto;aspect-ratio:1;position:relative">
            <div style="border-radius:50%;box-shadow:0 0 0 6px #62121D">${ruletaSVG(premios)}</div>
            <div style="position:absolute;left:50%;top:50%;width:64px;height:64px;transform:translate(-50%,-50%);border-radius:50%;background:#62121D;box-shadow:0 0 0 3px #F0EEE9"></div>
          </div>
          ${choques ? '<p style="margin-top:12px;font-size:.78rem;color:#b45309">⚠️ Hay borgoña y verde juntos. El manual de marca dice que no van uno al lado del otro.</p>' : ''}
          <p style="margin-top:12px;font-size:.78rem;color:var(--text-muted);text-align:left">La <strong>probabilidad</strong> es relativa: una casilla con 20 sale el doble que una con 10. El % de cada casilla se calcula solo.</p>
          <p style="margin-top:6px;font-size:.78rem;color:var(--text-muted);text-align:left">Los cambios no afectan a quienes ya giraron.</p>
          <button class="btn btn-primary" style="width:100%;margin-top:14px" onclick="ruletaGuardar()">💾 Guardar premios</button>
          <button class="btn btn-ghost" style="width:100%;margin-top:6px" onclick="openRuletaPublica()">Abrir la ruleta ↗</button>
        </div>
      </div>
    </div>
    <style>@media (max-width: 860px) { .ruleta-editor { grid-template-columns: 1fr !important; } .ruleta-editor > div:last-child { position: static !important; order: -1; } }</style>`;
}

// Misma rueda que la página pública (dos líneas para textos largos)
function ruletaSVG(premios) {
  const R = 150, n = premios.length, seg = 360 / n;
  const punto = (ang, r) => { const a = (ang - 90) * Math.PI / 180; return [+(R + r * Math.cos(a)).toFixed(2), +(R + r * Math.sin(a)).toFixed(2)]; };
  let s = `<svg viewBox="0 0 ${R * 2} ${R * 2}" width="100%" height="100%" style="display:block">`;
  premios.forEach((p, i) => {
    const c = Ruleta.colores[p.color] || { fondo: '#F0EEE9', texto: '#62121D' };
    const a0 = i * seg, a1 = a0 + seg, mid = a0 + seg / 2;
    const [x0, y0] = punto(a0, R), [x1, y1] = punto(a1, R);
    const t = String(p.rueda || '—').trim();
    let lineas = [t];
    if (t.length > 12 && t.includes(' ')) {
      const sp = [...t].map((ch, k) => ch === ' ' ? k : -1).filter(k => k > 0);
      const k = sp.reduce((a, b) => Math.abs(b - t.length / 2) < Math.abs(a - t.length / 2) ? b : a);
      lineas = [t.slice(0, k), t.slice(k + 1)];
    }
    const largo = Math.max(...lineas.map(l => l.length));
    const fs = largo > 9 ? 12.5 : largo > 5 ? 15 : 28;
    const [tx, ty] = punto(mid, R * (largo > 5 ? 0.68 : 0.6));
    const giro = mid < 180 ? mid - 90 : mid + 90;
    s += n === 1 ? `<circle cx="${R}" cy="${R}" r="${R}" fill="${c.fondo}"/>` : `<path d="M${R},${R} L${x0},${y0} A${R},${R} 0 0 1 ${x1},${y1} Z" fill="${c.fondo}"/>`;
    const tsp = lineas.map((l, k) => `<tspan x="${tx}" dy="${k === 0 ? (lineas.length > 1 ? -fs * 0.55 : 0) : fs * 1.1}">${escRul(l)}</tspan>`).join('');
    s += `<text x="${tx}" y="${ty}" fill="${c.texto}" text-anchor="middle" dominant-baseline="middle" transform="rotate(${giro} ${tx} ${ty})" style="font-family:Fraunces,Georgia,serif;font-weight:600;font-size:${fs}px">${tsp}</text>`;
  });
  return s + '</svg>';
}

function ruletaSet(i, campo, valor, sinRepintar) {
  const p = Ruleta.cfg.premios[i];
  // Si cambia el tipo y el texto era el de otro tipo, propone el texto típico
  if (campo === 'tipo') {
    const tipicos = { nada: ['Sigue participando', 'Sigue participando', '¡Gracias por jugar! Esta vez no hubo premio.'], otra: ['¡Otra vez!', '¡Gira otra vez!', 'Tienes un giro extra.'] };
    if (tipicos[valor]) [p.rueda, p.titulo, p.detalle] = tipicos[valor];
  }
  p[campo] = campo === 'peso' ? valor : valor;
  Ruleta.dirty = true;
  if (!sinRepintar) renderRuletaPremios();
}

function ruletaMove(i, d) {
  const l = Ruleta.cfg.premios, j = i + d;
  if (j < 0 || j >= l.length) return;
  [l[i], l[j]] = [l[j], l[i]];
  Ruleta.dirty = true;
  renderRuletaPremios();
}

function ruletaDel(i) {
  if (Ruleta.cfg.premios.length <= 2) return toast('La ruleta necesita al menos 2 casillas', 'error');
  Ruleta.cfg.premios.splice(i, 1);
  Ruleta.dirty = true;
  renderRuletaPremios();
}

function ruletaAdd(tipo) {
  const base = {
    premio: { rueda: 'Nuevo premio', titulo: 'Nuevo premio', detalle: 'en tu próxima compra.', color: 'crema' },
    nada:   { rueda: 'Sigue participando', titulo: 'Sigue participando', detalle: '¡Gracias por jugar! Esta vez no hubo premio.', color: 'rosa' },
    otra:   { rueda: '¡Otra vez!', titulo: '¡Gira otra vez!', detalle: 'Tienes un giro extra.', color: 'pistacho' },
  }[tipo];
  Ruleta.cfg.premios.push({ id: '', tipo, peso: 10, ...base });
  Ruleta.dirty = true;
  renderRuletaPremios();
}

async function ruletaGuardar() {
  try {
    const r = await API.put('/ruleta/premios', Ruleta.cfg);
    Ruleta.cfg = { vence: r.vence, instagram: r.instagram, catalogo: r.catalogo, premios: r.premios };
    Ruleta.dirty = false;
    renderRuletaPremios();
    toast('Premios guardados. La ruleta ya los muestra.');
  } catch (err) { toast(err.message, 'error'); }
}
