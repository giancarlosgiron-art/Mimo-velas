// ── Visitas del catálogo ─────────────────────────────────────
let visitasChart = null;
let visitasDias = 7;

const VISITAS_RANGOS = [[1, 'Hoy'], [7, '7 días'], [30, '30 días'], [90, '90 días']];
const VISITAS_ORIGEN = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', whatsapp: 'WhatsApp', google: 'Google', otro: 'Otra página', directo: 'Directo (link, QR o WhatsApp)' };

function setVisitasDias(d) { visitasDias = d; loadVisitas(); }
// Abre el catálogo con una marca que deja de contar este navegador
function noContarme() { window.open(CATALOG_URL.replace(/\/$/, '') + '/?nocontar=1', '_blank', 'noopener'); }

async function loadVisitas() {
  const pedido = visitasDias;
  try {
    const r = await API.request('GET', `/visitas/resumen?dias=${pedido}`);
    if (pedido === visitasDias) renderVisitas(r);
  } catch (err) { toast('Error cargando visitas: ' + err.message, 'error'); }
}

function visitasBarras(filas, vacio) {
  if (!filas.length) return `<p class="vis-empty">${vacio}</p>`;
  const max = Math.max(1, ...filas.map(f => f.n));
  return filas.map(f => `
    <div class="vis-row">
      <div class="vis-row-top"><span>${siteEsc(f.label)}</span><strong>${f.n.toLocaleString('es-CL')}${f.extra ? ` <small>${f.extra}</small>` : ''}</strong></div>
      <div class="vis-track"><div style="width:${f.n / max * 100}%"></div></div>
    </div>`).join('');
}

function renderVisitas(r) {
  const el = document.getElementById('visitas-content');
  const n = v => Number(v || 0).toLocaleString('es-CL');
  const de = (a, b) => b ? `${Math.round(a / b * 100)}%` : '—';
  const fecha = s => new Date(s + 'T12:00:00Z').toLocaleDateString('es-CL', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const antes = r.dias === 1 ? 'ayer' : `los ${r.dias} días anteriores`;
  const dif = r.anterior ? Math.round((r.personas - r.anterior) / r.anterior * 100) : null;

  el.innerHTML = `
    <div class="vis-bar">
      <div class="cust-filters">${VISITAS_RANGOS.map(([d, l]) => `<button class="cust-chip ${d === r.dias ? 'active' : ''}" onclick="setVisitasDias(${d})">${l}</button>`).join('')}</div>
      <span class="text-muted">${r.ahora ? `🟢 ${n(r.ahora)} ${r.ahora === 1 ? 'persona' : 'personas'} en los últimos 5 minutos` : 'Nadie en los últimos 5 minutos'}</span>
    </div>
    ${r.desde ? '' : '<div class="card mb-4"><div class="card-body">Todavía no hay visitas registradas. Se empieza a contar desde que se activó este apartado.</div></div>'}
    <div class="stats-grid vis-stats">
      <div class="stat-card"><div class="stat-label">Personas</div><div class="stat-value">${n(r.personas)}</div>
        <div class="stat-change">${dif === null ? 'Vieron el catálogo' : `${dif >= 0 ? '↑' : '↓'} ${Math.abs(dif)}% vs ${antes}`}</div></div>
      <div class="stat-card"><div class="stat-label">Páginas vistas</div><div class="stat-value">${n(r.paginas)}</div>
        <div class="stat-change neutral">${r.personas ? (r.paginas / r.personas).toLocaleString('es-CL', { maximumFractionDigits: 1 }) : 0} por persona</div></div>
      <div class="stat-card"><div class="stat-label">Primera vez</div><div class="stat-value">${n(r.nuevos)}</div>
        <div class="stat-change neutral">${n(r.personas - r.nuevos)} ya habían entrado</div></div>
      <div class="stat-card"><div class="stat-label">Desde el celular</div><div class="stat-value">${de(r.movil, r.personas)}</div>
        <div class="stat-change neutral">${n(r.movil)} de ${n(r.personas)}</div></div>
    </div>

    <div class="card mb-4">
      <div class="card-header"><div class="card-title">Personas por día</div></div>
      <div class="card-body">
        <div class="chart-container" style="height:220px"><canvas id="visitas-chart" role="img" aria-label="Personas que vieron el catálogo por día"></canvas></div>
        <details class="vis-tabla"><summary>Ver en tabla</summary>
          <div class="table-wrap"><table><thead><tr><th>Día</th><th>Personas</th><th>Páginas vistas</th></tr></thead>
          <tbody>${[...r.serie].reverse().map(s => `<tr><td>${fecha(s.dia)}</td><td>${n(s.personas)}</td><td>${n(s.paginas)}</td></tr>`).join('')}</tbody></table></div>
        </details>
      </div>
    </div>

    <div class="vis-grid">
      <div class="card"><div class="card-header"><div class="card-title">De la visita al pedido</div></div><div class="card-body">
        ${visitasBarras([
          { label: 'Vieron el catálogo', n: r.personas },
          { label: 'Abrieron una vela', n: r.vieron_vela, extra: de(r.vieron_vela, r.personas) },
          { label: 'Agregaron al carrito', n: r.carrito, extra: de(r.carrito, r.personas) },
          { label: 'Hicieron un pedido', n: r.pedido, extra: de(r.pedido, r.personas) },
        ], '')}
        <p class="vis-nota">Se puede agregar al carrito sin abrir la vela, con el botón +.</p>
      </div></div>
      <div class="card"><div class="card-header"><div class="card-title">De dónde llegan</div></div><div class="card-body">
        ${visitasBarras(r.origenes.map(o => ({ label: VISITAS_ORIGEN[o.origen] || o.origen, n: o.n })), 'Sin visitas en este período.')}
      </div></div>
      <div class="card"><div class="card-header"><div class="card-title">Velas más vistas</div></div><div class="card-body">
        ${visitasBarras(r.velas.map(v => ({ label: v.name, n: v.n })), 'Nadie ha abierto una vela en este período.')}
      </div></div>
    </div>

    <div class="card" style="margin-top:20px"><div class="card-body vis-bar" style="margin:0">
      <button class="btn btn-secondary btn-sm" onclick="noContarme()">No contar este dispositivo</button>
      <p class="vis-nota" style="margin:0;flex:1;min-width:220px;padding-right:56px">${r.desde ? `Se cuenta desde el ${fecha(r.desde)}. ` : ''}Una persona que entra desde dos teléfonos cuenta como dos. No se guarda nombre, teléfono ni IP. Abre el catálogo con este botón en cada dispositivo tuyo para que tus visitas no se sumen.</p>
    </div></div>`;

  if (visitasChart) visitasChart.destroy();
  const muted = getComputedStyle(document.documentElement).getPropertyValue('--text-muted').trim();
  const dark = document.documentElement.dataset.theme === 'dark';
  visitasChart = new Chart(document.getElementById('visitas-chart'), {
    type: 'bar',
    data: { labels: r.serie.map(s => fecha(s.dia)), datasets: [{ label: 'Personas', data: r.serie.map(s => s.personas), backgroundColor: dark ? '#C98A92' : '#62121D', borderRadius: 4, maxBarThickness: 24 }] },
    options: {
      responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: false }, tooltip: { displayColors: false, callbacks: { label: c => `${n(c.parsed.y)} ${c.parsed.y === 1 ? 'persona' : 'personas'}`, afterLabel: c => `${n(r.serie[c.dataIndex].paginas)} páginas vistas` } } },
      scales: { x: { grid: { display: false }, ticks: { color: muted, maxTicksLimit: 8, maxRotation: 0 } }, y: { beginAtZero: true, suggestedMax: 4, ticks: { color: muted, precision: 0, maxTicksLimit: 5 }, grid: { color: dark ? 'rgba(240,238,233,0.08)' : 'rgba(43,29,31,0.06)' } } },
    },
  });
}
