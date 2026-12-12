// ── Avisos al celular ───────────────────────────────────────
// Cada persona activa los avisos en su propio teléfono (en iPhone: con el panel agregado a la
// pantalla de inicio). Cuando llega un pedido del catálogo, el teléfono suena aunque el panel esté cerrado.
const Push = {
  supported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; },
  isIOS() { return /iPhone|iPad|iPod/.test(navigator.userAgent); },
  standalone() { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; },
  async current() {
    if (!this.supported()) return null;
    const reg = await navigator.serviceWorker.getRegistration();
    return reg ? reg.pushManager.getSubscription() : null;
  },
};

function pushKeyBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function renderPushBox() {
  const box = document.getElementById('push-box');
  if (!box) return;
  let html;
  if (!Push.supported()) {
    html = Push.isIOS() && !Push.standalone()
      ? `<div class="push-msg">📲 Para recibir avisos de pedidos en el iPhone: abre el panel desde el ícono de la <strong>pantalla de inicio</strong> (Compartir → “Agregar a inicio”).</div>`
      : `<div class="push-msg">Este navegador no permite avisos.</div>`;
  } else if (Notification.permission === 'denied') {
    html = `<div class="push-msg">🔕 Los avisos están bloqueados. Actívalos en <strong>Ajustes → Notificaciones → mimo Admin</strong>.</div>`;
  } else if (await Push.current()) {
    html = `<div class="push-row"><span>🔔 Avisos de pedidos <strong>activados</strong> en este teléfono</span></div>
      <div class="push-actions"><button class="btn btn-ghost btn-sm" onclick="pushTest()">Probar</button>
      <button class="btn btn-ghost btn-sm" onclick="pushOff()">Desactivar</button></div>`;
  } else {
    html = `<button class="btn btn-primary btn-sm" style="width:100%" onclick="pushOn()">🔔 Avisarme de cada pedido en este teléfono</button>`;
  }
  box.innerHTML = html;
}

async function pushOn() {
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { renderPushBox(); return; }
    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    const { publicKey } = await API.get('/push/key');
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushKeyBytes(publicKey) });
    const device = Push.isIOS() ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : 'Computador';
    await API.post('/push/subscribe', { subscription: sub.toJSON(), device });
    toast('Avisos activados en este teléfono', 'success');
    await API.post('/push/test', {});
  } catch (e) {
    toast('No se pudieron activar los avisos: ' + e.message, 'error');
  }
  renderPushBox();
}

async function pushOff() {
  const sub = await Push.current();
  if (sub) {
    await API.post('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  toast('Avisos desactivados en este teléfono', 'success');
  renderPushBox();
}

async function pushTest() {
  try {
    const r = await API.post('/push/test', {});
    toast(r.sent ? 'Aviso de prueba enviado' : 'No hay teléfonos con avisos activos', r.sent ? 'success' : 'error');
  } catch (e) { toast(e.message, 'error'); }
}

// Al tocar el aviso con el panel abierto: ir a Pedidos
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'open' && /orders/.test(e.data.url || '')) navigate('orders');
  });
}
