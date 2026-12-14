// Depurador de mods — para desarrolladores de mods de Anna Netorase.
// Registra errores con mod, archivo, línea y código; analiza el contenido de
// cada mod instalado; guarda el log entre reinicios y lo muestra en pantalla.

const CLAVE = 'depurador.mods.log';
const MAX = 600;
const t0 = Date.now();
let log = [];
let panel = null, boton = null, filtro = 'todo';

// ---------- utilidades ----------
const base = () => new URL('js/', document.baseURI).href;
const hora = () => new Date().toTimeString().slice(0, 8);
function guardar() { try { localStorage.setItem(CLAVE, JSON.stringify(log.slice(-MAX))); } catch (_) {} }
function cargarPrevio() { try { return JSON.parse(localStorage.getItem(CLAVE) || '[]'); } catch (_) { return []; } }

function anotar(nivel, origen, mensaje, extra = {}) {
  const e = { h: hora(), s: Math.round((Date.now() - t0) / 100) / 10, nivel, origen: origen || 'juego', mensaje: String(mensaje).slice(0, 1000), ...extra };
  log.push(e);
  if (log.length > MAX) log = log.slice(-MAX);
  guardar();
  actualizarBoton();
  if (panel && panel.style.display !== 'none') pintar();
  return e;
}

// ---------- qué mod es un código data: ----------
const fuentes = []; // [id, fuente]
async function prepararFuentes() {
  try {
    const plat = await import(base() + 'mods/platform.js');
    const store = await import(base() + 'mods/store.js');
    for (const rec of store.listInstalled()) {
      const pkg = await paquete(rec.id, plat);
      if (pkg && pkg.entrySource) fuentes.push([rec.id, pkg.entrySource]);
    }
  } catch (_) {}
}
const paquetes = new Map();
async function paquete(id, plat) {
  if (paquetes.has(id)) return paquetes.get(id);
  let pkg = null;
  try {
    plat = plat || await import(base() + 'mods/platform.js');
    const P = await import(base() + 'mods/package.js');
    const M = await import(base() + 'mods/manifest.js');
    const buf = await plat.cacheGet(id);
    if (buf) pkg = await P.parseZipPackage(buf, { parseManifest: M.parseManifest });
  } catch (e) { anotar('error', id, 'No se pudo leer el paquete: ' + e.message, { archivo: 'mod.json / zip' }); }
  paquetes.set(id, pkg);
  return pkg;
}
function fuenteDeArchivo(archivo) {
  if (!archivo || archivo.indexOf('data:text/javascript') !== 0) return null;
  try { return decodeURIComponent(archivo.slice(archivo.indexOf(',') + 1)); } catch (_) { return null; }
}
function modDeFuente(fuente) {
  if (!fuente) return null;
  const m = fuente.slice(0, 1500);
  const f = fuentes.find(([, src]) => src.slice(0, 1500) === m);
  return f ? f[0] : null;
}
function contexto(fuente, linea) {
  if (!fuente || !linea) return undefined;
  const ls = fuente.split('\n');
  const out = [];
  for (let i = Math.max(1, linea - 2); i <= Math.min(ls.length, linea + 2); i++) {
    out.push((i === linea ? '>> ' : '   ') + i + ' | ' + ls[i - 1].slice(0, 200));
  }
  return out.join('\n');
}
// En una pila, cambiar "data:text/javascript,....:12:5" por "mod.js de <id>:12:5"
function limpiarPila(pila) {
  if (!pila) return undefined;
  return String(pila).split('\n').slice(0, 8).map(l => {
    const i = l.indexOf('data:text/javascript');
    if (i < 0) return l.replace(/https?:\/\/[^/]+\/www\//g, '');
    const m = l.match(/:(\d+):(\d+)\)?\s*$/);
    const resto = m ? l.slice(i, l.length - m[0].length) : l.slice(i);
    const id = modDeFuente(fuenteDeArchivo(resto));
    return l.slice(0, i) + 'mod.js de ' + (id || '¿mod?') + (m ? ':' + m[1] + ':' + m[2] : '') + (m && m[0].includes(')') ? ')' : '');
  }).join('\n');
}

// ---------- captura de errores ----------
function onError(ev) {
  const src = fuenteDeArchivo(ev.filename);
  const id = modDeFuente(src);
  const archivo = id ? 'mod.js' : (ev.filename || '').replace(/^https?:\/\/[^/]+\/www\//, '').slice(0, 120);
  anotar('error', id || (src ? 'mod desconocido' : 'juego'), ev.message || 'error', {
    archivo, linea: ev.lineno, columna: ev.colno,
    codigo: src ? contexto(src, ev.lineno) : undefined,
    pila: limpiarPila(ev.error && ev.error.stack),
  });
}
function onRechazo(ev) {
  const r = ev.reason;
  const pila = r && r.stack ? String(r.stack) : '';
  const linea = pila.split('\n').find(l => l.includes('data:text/javascript')) || '';
  const m = linea.match(/:(\d+):(\d+)\)?\s*$/);
  let id = null, codigo;
  if (linea) { const i = linea.indexOf('data:text/javascript'); const src = fuenteDeArchivo(m ? linea.slice(i, linea.length - m[0].length) : linea.slice(i)); id = modDeFuente(src); if (m) codigo = contexto(src, +m[1]); }
  anotar('error', id || 'juego', 'Promesa rechazada: ' + ((r && r.message) || r), { archivo: id ? 'mod.js' : undefined, linea: m ? +m[1] : undefined, codigo, pila: limpiarPila(pila) });
}
const consolaOriginal = {};
function envolverConsola() {
  for (const nivel of ['error', 'warn']) {
    consolaOriginal[nivel] = console[nivel];
    console[nivel] = function (...a) {
      try {
        const txt = a.map(x => x instanceof Error ? (x.message + '\n' + (x.stack || '')) : (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ');
        const m = txt.match(/^\[([\w.-]+)\]/);
        anotar(nivel === 'error' ? 'error' : 'aviso', m ? m[1] : 'consola', txt.slice(0, 800));
      } catch (_) {}
      return consolaOriginal[nivel].apply(console, a);
    };
  }
}

// ---------- análisis del contenido de cada mod ----------
const ARCHIVOS = ['dialogs', 'chats', 'cutscenes', 'beats', 'tasks', 'actions', 'routines', 'storylines', 'conditions',
  'miniscenes', 'macroscenes', 'offscreen', 'talk', 'also', 'items', 'jobs', 'characters', 'maps', 'shots', 'keyholes', 'vfx'];

function recorrer(obj, ruta, fn) {
  if (Array.isArray(obj)) obj.forEach((v, i) => recorrer(v, ruta + '[' + i + ']', fn));
  else if (obj && typeof obj === 'object') for (const k of Object.keys(obj)) { fn(k, obj[k], ruta + '.' + k); recorrer(obj[k], ruta + '.' + k, fn); }
}

async function analizar() {
  anotar('info', 'depurador', '— Análisis de mods —');
  let A, R, S, L, store;
  try {
    A = await import(base() + 'author.js');
    R = await import(base() + 'registry.js');
    S = await import(base() + 'script.js');
    L = await import(base() + 'mods/loader.js');
    store = await import(base() + 'mods/store.js');
  } catch (e) { anotar('error', 'depurador', 'No pude abrir los módulos del juego: ' + e.message); return; }

  try {
    const cfg = await import(base() + 'config.js');
    anotar('info', 'depurador', 'Juego ' + cfg.VERSION + ' · ' + navigator.userAgent.slice(0, 120));
  } catch (_) {}

  for (const m of L.modsStatus()) {
    if (m.error) anotar('error', m.id, 'El juego no pudo cargar el mod: ' + m.error, { archivo: (m.error.match(/^([\w/.-]+\.json)/) || [])[1] });
    else anotar('info', m.id, (m.enabled === false ? 'Instalado (apagado) v' : 'Cargado v') + m.version);
  }

  let problemas = 0;
  for (const rec of store.listInstalled()) {
    if (rec.id === 'depurador.mods') continue;
    const pkg = await paquete(rec.id);
    if (!pkg) continue;
    const id = rec.id;
    const mal = (archivo, ruta, msg) => { problemas++; anotar('error', id, msg, { archivo, ruta }); };
    const ojo = (archivo, ruta, msg) => { anotar('aviso', id, msg, { archivo, ruta }); };

    // archivos de content/ que el juego no reconoce
    for (const nombre of Object.keys(pkg.content)) {
      if (!ARCHIVOS.includes(nombre)) ojo('content/' + nombre + '.json', '', 'Archivo que el juego no reconoce (se ignora). Tipos válidos: ' + ARCHIVOS.join(', '));
    }
    const c = pkg.content;
    // compilar diálogos, chats y escenas
    for (const [tipo, kind] of [['dialogs', 'dialog'], ['chats', 'chat'], ['cutscenes', 'cutscene']]) {
      for (const [did, def] of Object.entries(c[tipo] || {})) {
        if (tipo === 'cutscenes') continue;
        try { A.compileDialog(JSON.parse(JSON.stringify(def)), S.KNOWN, kind); }
        catch (e) { mal('content/' + tipo + '.json', did, 'No compila: ' + e.message); }
      }
    }
    // condiciones (if / available / when.if)
    for (const nombre of Object.keys(c)) {
      recorrer(c[nombre], nombre, (k, v, ruta) => {
        if ((k === 'if' || k === 'available' || k === 'not') && v && typeof v === 'object' && !Array.isArray(v)) {
          try { A.cond(v); } catch (e) { mal('content/' + nombre + '.json', ruta, 'Condición inválida: ' + e.message); }
        }
      });
    }
    // referencias a diálogos, chats y escenas
    const existe = (kind, x) => !!(R.get(kind, x) || (c[kind] && c[kind][x]));
    for (const [aid, a] of Object.entries(c.actions || {})) {
      if (a.dialog && !existe('dialogs', a.dialog)) mal('content/actions.json', aid + '.dialog', 'El diálogo "' + a.dialog + '" no existe');
      if (a.cutscene && !existe('cutscenes', a.cutscene)) mal('content/actions.json', aid + '.cutscene', 'La escena "' + a.cutscene + '" no existe');
    }
    for (const [cid, reglas] of Object.entries(c.talk || {})) {
      [].concat(reglas).forEach((r, i) => { if (r && r.dialog && !existe('dialogs', r.dialog)) mal('content/talk.json', cid + '[' + i + '].dialog', 'El diálogo "' + r.dialog + '" no existe'); });
      if (!existe('characters', cid)) mal('content/talk.json', cid, 'El personaje "' + cid + '" no existe');
    }
    for (const [cid, lista] of Object.entries(c.also || {})) {
      [].concat(lista).forEach(x => { if (typeof x === 'string' && !existe('actions', x)) mal('content/also.json', cid, 'La acción "' + x + '" no existe'); });
    }
    for (const [bid, b] of Object.entries(c.beats || {})) {
      [].concat(b.do || []).forEach((paso, i) => {
        if (typeof paso !== 'string') return;
        const m = paso.match(/^(chat|dialog|cutscene)\s+(\S+)/);
        if (!m) return;
        const kind = { chat: 'chats', dialog: 'dialogs', cutscene: 'cutscenes' }[m[1]];
        if (!existe(kind, m[2])) mal('content/beats.json', bid + '.do[' + i + ']', 'Se llama a ' + m[1] + ' "' + m[2] + '", que no existe');
      });
    }
    // imágenes y archivos que no están en el paquete
    for (const nombre of Object.keys(c)) {
      recorrer(c[nombre], nombre, (k, v, ruta) => {
        if (typeof v === 'string' && /^assets\//.test(v) && !(v in pkg.assets)) mal('content/' + nombre + '.json', ruta, 'Falta el archivo "' + v + '" en el paquete');
      });
    }
    // hooks
    (pkg.hooks || []).forEach((h, i) => {
      if (!h || !h.op) mal('hooks.json', '[' + i + ']', 'Hook sin "op"');
      if (h && h.character && !existe('characters', h.character)) mal('hooks.json', '[' + i + ']', 'El personaje "' + h.character + '" no existe');
      if (h && typeof h.target === 'string' && h.target.includes('.')) {
        const [kind, ...resto] = h.target.split('.');
        if (R.REGISTRIES[kind] && !existe(kind, resto.join('.'))) mal('hooks.json', '[' + i + ']', 'El destino "' + h.target + '" no existe');
      }
    });
  }
  anotar(problemas ? 'error' : 'info', 'depurador', problemas ? ('Análisis terminado: ' + problemas + ' problema(s) en los mods.') : 'Análisis terminado: no encontré problemas en el contenido.');
}

// ---------- texto del log ----------
function textoLog(lista) {
  return lista.map(e => {
    let s = '[' + e.h + ' +' + e.s + 's] ' + e.nivel.toUpperCase() + ' · ' + e.origen;
    if (e.archivo) s += ' · ' + e.archivo + (e.linea ? ':' + e.linea + (e.columna ? ':' + e.columna : '') : '');
    if (e.ruta) s += ' · ' + e.ruta;
    s += '\n  ' + e.mensaje;
    if (e.codigo) s += '\n' + e.codigo.split('\n').map(x => '  ' + x).join('\n');
    if (e.pila) s += '\n  Pila:\n' + e.pila.split('\n').map(x => '    ' + x.trim()).join('\n');
    return s;
  }).join('\n\n');
}

// ---------- interfaz ----------
function css(el, t) { el.style.cssText = t; return el; }
function actualizarBoton() {
  if (!boton) return;
  const n = log.filter(e => e.nivel === 'error').length;
  boton.textContent = '🐞' + (n ? ' ' + n : '');
  boton.style.background = n ? '#7a1010' : '#222';
}
function crearUI() {
  boton = css(document.createElement('button'), 'position:fixed;left:8px;bottom:8px;z-index:2147483646;border:1px solid #888;color:#fff;border-radius:999px;padding:6px 10px;font:14px sans-serif;opacity:.85');
  boton.title = 'Depurador de mods';
  boton.onclick = () => { if (!panel) crearPanel(); panel.style.display = panel.style.display === 'none' ? 'flex' : 'none'; pintar(); };
  document.body.appendChild(boton);
  actualizarBoton();
}
function crearPanel() {
  panel = css(document.createElement('div'), 'position:fixed;inset:6% 4%;z-index:2147483647;background:#111;color:#eee;border:1px solid #555;border-radius:10px;display:none;flex-direction:column;font:12px/1.4 monospace');
  const barra = css(document.createElement('div'), 'display:flex;flex-wrap:wrap;gap:6px;padding:8px;border-bottom:1px solid #333;align-items:center');
  const titulo = css(document.createElement('b'), 'font:bold 14px sans-serif;margin-right:auto');
  titulo.textContent = '🐞 Depurador de mods';
  barra.appendChild(titulo);
  const b = (txt, fn) => { const x = css(document.createElement('button'), 'background:#2a2a2a;color:#eee;border:1px solid #555;border-radius:6px;padding:4px 8px;font:12px sans-serif'); x.textContent = txt; x.onclick = fn; barra.appendChild(x); return x; };
  const sel = css(document.createElement('select'), 'background:#2a2a2a;color:#eee;border:1px solid #555;border-radius:6px;padding:3px');
  for (const [v, t] of [['todo', 'Todo'], ['error', 'Solo errores'], ['aviso', 'Errores y avisos']]) { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); }
  sel.onchange = () => { filtro = sel.value; pintar(); };
  barra.appendChild(sel);
  b('Analizar de nuevo', async () => { paquetes.clear(); await analizar(); });
  b('Copiar', async () => {
    const t = textoLog(visibles());
    try { await navigator.clipboard.writeText(t); anotar('info', 'depurador', 'Log copiado al portapapeles.'); }
    catch (_) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); anotar('info', 'depurador', 'Log copiado.'); } catch (__) {} ta.remove(); }
  });
  b('Descargar .txt', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([textoLog(log)], { type: 'text/plain' }));
    a.download = 'log-mods-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.txt';
    document.body.appendChild(a); a.click(); a.remove();
  });
  b('Limpiar', () => { log = []; guardar(); pintar(); actualizarBoton(); });
  b('Cerrar', () => { panel.style.display = 'none'; });
  const lista = css(document.createElement('pre'), 'margin:0;padding:8px;overflow:auto;flex:1;white-space:pre-wrap');
  lista.className = 'depurador-lista';
  panel.append(barra, lista);
  document.body.appendChild(panel);
}
function visibles() {
  if (filtro === 'error') return log.filter(e => e.nivel === 'error');
  if (filtro === 'aviso') return log.filter(e => e.nivel !== 'info');
  return log;
}
function pintar() {
  if (!panel) return;
  const pre = panel.querySelector('.depurador-lista');
  pre.innerHTML = '';
  const color = { error: '#ff8080', aviso: '#ffd27a', info: '#9fd29f' };
  for (const e of visibles()) {
    const d = document.createElement('div');
    d.style.cssText = 'border-bottom:1px solid #2a2a2a;padding:4px 0;color:' + (color[e.nivel] || '#eee');
    d.textContent = textoLog([e]);
    pre.appendChild(d);
  }
  pre.scrollTop = pre.scrollHeight;
}

// ---------- arranque ----------
export function activate() {
  const previo = cargarPrevio();
  log = previo.slice(-MAX);
  anotar('info', 'depurador', '════ Nuevo inicio del juego ════');
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRechazo);
  envolverConsola();
  prepararFuentes();
  const listo = () => { crearUI(); setTimeout(analizar, 3000); };
  if (document.body) listo(); else document.addEventListener('DOMContentLoaded', listo, { once: true });
  window.depurador = { anotar: (m, o) => anotar('info', o || 'dev', m), analizar, log: () => textoLog(log) };
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRechazo);
    for (const k of Object.keys(consolaOriginal)) console[k] = consolaOriginal[k];
    if (boton) boton.remove(); if (panel) panel.remove();
    delete window.depurador;
  };
}
