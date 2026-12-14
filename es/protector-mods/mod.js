// Protector de mods: detecta el mod que hace fallar el juego al abrir,
// lo desactiva y reinicia sin él. Muestra los errores en pantalla.
const VENTANA_MS = 45000; // solo actúa durante el arranque del juego
let caja = null;
const lineas = [];
let ocupado = false;

function mostrar(msg) {
  lineas.push(String(msg).slice(0, 300));
  if (lineas.length > 6) lineas.shift();
  if (!document.body) return;
  if (!caja) {
    caja = document.createElement('div');
    caja.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;z-index:2147483647;background:rgba(120,0,0,.92);color:#fff;font:13px/1.35 monospace;padding:8px 10px;border-radius:8px;white-space:pre-wrap;max-height:40vh;overflow:auto';
    caja.onclick = () => { caja.style.display = 'none'; };
    document.body.appendChild(caja);
  }
  caja.style.display = 'block';
  caja.textContent = 'Protector de mods (toca para ocultar):\n' + lineas.join('\n');
}

function base() { return new URL('js/mods/', document.baseURI).href; }

function fuenteDe(archivo) {
  try { return decodeURIComponent(archivo.slice(archivo.indexOf(',') + 1)); } catch (_) { return ''; }
}

async function buscarMod(fuente) {
  const plat = await import(base() + 'platform.js');
  const store = await import(base() + 'store.js');
  const pkgMod = await import(base() + 'package.js');
  const man = await import(base() + 'manifest.js');
  const muestra = fuente.slice(0, 1500);
  for (const rec of store.listInstalled()) {
    if (rec.id === 'protector.mods') continue;
    try {
      const buf = await plat.cacheGet(rec.id);
      if (!buf) continue;
      const pkg = await pkgMod.parseZipPackage(buf, { parseManifest: man.parseManifest });
      if (pkg.entrySource && pkg.entrySource.slice(0, 1500) === muestra) return rec;
    } catch (_) { /* seguir con el siguiente */ }
  }
  return null;
}

async function alFallar(archivo, mensaje) {
  if (!archivo || archivo.indexOf('data:text/javascript') !== 0) { mostrar(mensaje); return; }
  if (ocupado) return;
  if (performance.now() > VENTANA_MS) { mostrar(mensaje + ' (error en un mod)'); return; }
  ocupado = true;
  let rec = null;
  try { rec = await buscarMod(fuenteDe(archivo)); } catch (_) {}
  if (!rec) { mostrar(mensaje + '\nNo pude saber qué mod fue. Desactiva el último que instalaste en Menú → Mods.'); ocupado = false; return; }
  try {
    const store = await import(base() + 'store.js');
    store.setEnabled(rec.id, false);
  } catch (e) { mostrar('No pude desactivar "' + rec.id + '": ' + e.message); ocupado = false; return; }
  mostrar('El mod "' + (rec.name || rec.id) + '" hizo fallar el juego:\n' + mensaje +
    '\nLo desactivé. Reiniciando sin ese mod…\nPuedes volver a activarlo en Menú → Mods.');
  setTimeout(() => location.reload(), 4000);
}

function onError(e) { alFallar(e.filename || '', e.message || 'error'); }
function onRechazo(e) {
  const r = e.reason;
  const pila = (r && r.stack) || '';
  const m = pila.match(/data:text\/javascript[^\s)]*/);
  alFallar(m ? m[0] : '', 'Promesa: ' + ((r && r.message) || r));
}

export function activate() {
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRechazo);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRechazo);
    if (caja) caja.remove();
  };
}
