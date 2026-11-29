// ── Ruleta del bazar ─────────────────────────────────────────
// Correos que dejaron en /ruleta, su premio y si ya lo canjearon.
// En el stand: busca el código que te muestran y marca "Canjear".

const Ruleta = { rows: [], premios: [], q: '' };

function escRul(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

async function loadRuleta() {
  try {
    const { participantes, premios } = await API.get('/ruleta');
    Ruleta.rows = participantes;
    Ruleta.premios = premios;
    renderRuleta();
  } catch (err) {
    toast('Error cargando la ruleta: ' + err.message, 'error');
  }
}

function renderRuleta() {
  const el = document.getElementById('ruleta-content');
  const rows = Ruleta.rows;
  const canjeados = rows.filter(r => r.canjeado_at).length;
  const porPremio = Ruleta.premios.map(p => ({ ...p, n: rows.filter(r => r.premio_id === p.id).length }));
  const link = `${location.origin}/ruleta/`;

  el.innerHTML = `
    <div class="stats-grid" style="grid-template-columns:repeat(auto-fill,minmax(170px,1fr));margin-bottom:20px">
      <div class="stat-card"><span class="stat-icon">💌</span><div class="stat-label">Correos</div><div class="stat-value">${rows.length}</div></div>
      <div class="stat-card"><span class="stat-icon">🎁</span><div class="stat-label">Premios canjeados</div><div class="stat-value">${canjeados}</div></div>
      ${porPremio.map(p => `<div class="stat-card"><div class="stat-label">${escRul(p.titulo)}</div><div class="stat-value">${p.n}</div></div>`).join('')}
    </div>

    <div class="card" style="margin-bottom:20px">
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <input id="ruleta-q" class="form-control" style="flex:1;min-width:200px" placeholder="Buscar código, correo o nombre…" value="${escRul(Ruleta.q)}">
        <button class="btn btn-secondary" onclick="ruletaCSV()">⬇️ Descargar Excel (CSV)</button>
        <a class="btn btn-secondary" href="${link}" target="_blank" rel="noopener">Abrir la ruleta ↗</a>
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
      <thead><tr><th>Código</th><th>Persona</th><th>Premio</th><th>Fecha</th><th></th></tr></thead>
      <tbody>${rows.map(r => `
        <tr>
          <td style="font-family:ui-monospace,Menlo,monospace;font-weight:700;white-space:nowrap">${escRul(r.codigo)}</td>
          <td>${r.nombre ? `<strong>${escRul(r.nombre)}</strong><br>` : ''}<small>${escRul(r.email)}</small></td>
          <td>${escRul(r.premio)}${r.giro_extra ? ' <small title="Le salió ¡Otra vez! primero">🔁</small>' : ''}</td>
          <td style="font-size:0.78rem;white-space:nowrap">${fmtDate(r.created_at)}</td>
          <td style="text-align:right;white-space:nowrap">${r.canjeado_at
            ? `<span class="badge badge-success">Canjeado</span> <button class="btn btn-sm btn-ghost" onclick="ruletaCanjear(${r.id}, false)" title="Deshacer">↩︎</button>`
            : `<button class="btn btn-sm btn-primary" onclick="ruletaCanjear(${r.id}, true)">Canjear</button>`}</td>
        </tr>`).join('')}
      </tbody>
    </table></div>`;
}

async function ruletaCanjear(id, canjeado) {
  try {
    const row = await API.put(`/ruleta/${id}/canjear`, { canjeado });
    Ruleta.rows = Ruleta.rows.map(r => r.id === id ? row : r);
    renderRuleta();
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
