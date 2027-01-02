// Service worker: maneja la pestaña, los contadores y el traspaso al panel.
// No escribe en ninguna base de datos ni hace peticiones propias al sitio.
import { LIMITES } from './limites.js';
import { lineaDeEstado } from './lib/linea.js';
import {
  CAMPOS, DIAS_PRIMER_TURNO, ESPERA_TRAS_CAPTCHA_MS, MAX_CAPTCHAS_TURNO, MAX_ESPERA_CAPTCHA_MS,
  PATRON_PANEL, TIPOS, URL_BUSCADOR, URL_PANEL, urlFicha,
} from './lib/constantes.js';
import { palabrasDelTurno } from './lib/palabras.js';
import { anotarCubiertas, armarAtraso, conAtraso } from './lib/atraso.js';
import { anotarHuecos, repartirTurno } from './lib/huecos.js';
import { cerrarTurno, ejecutarTurno, MENSAJES } from './lib/turno.js';
import { aIsoColombia } from './lib/texto.js';

const PASO_SONDEO_MS = 500;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
let ocupado = false; // una sola actividad contra SECOP a la vez
const ALARMA_CAPTCHA = 'captcha';
const SECOP_PUBLICO = 'https://community.secop.gov.co/Public/';
const PAGINA_DEL_CAPTCHA = /\/Public\/Common\/GoogleReCaptcha/i;

// La pausa por reloj de la versión anterior ya no existe.
chrome.storage.local.remove('pausa_hasta');

/** El turno que espera a que la persona resuelva el captcha, o `null`. */
const pausado = async () => (await chrome.storage.session.get('turno_pausado')).turno_pausado ?? null;

// ── Modo automático ────────────────────────────────────────────────────
// Lo declara el panel: guarda solo, sin que nadie revise. Mientras no lo diga,
// todo funciona como en el modo de revisión.
const esAutomatico = async () =>
  (await chrome.storage.local.get('modo_automatico')).modo_automatico === true;

// En automático el lote espera aunque se cierre el navegador; si no, se pierde
// al cerrarlo y la ventana de búsqueda se vuelve a leer.
async function guardar(clave, valor) {
  const auto = await esAutomatico();
  await (auto ? chrome.storage.session : chrome.storage.local).remove(clave);
  await (auto ? chrome.storage.local : chrome.storage.session).set({ [clave]: valor });
}
const leer = async (clave) => (await chrome.storage.session.get(clave))[clave]
  ?? (await chrome.storage.local.get(clave))[clave];
async function quitar(clave) {
  await chrome.storage.session.remove(clave);
  await chrome.storage.local.remove(clave);
}

/** Cambia la línea de la pestaña de SECOP y la recuerda por si recarga. */
async function anunciar(turnoId, paso, motivo = null) {
  await chrome.storage.session.set({ guardado: { turno_id: turnoId, paso, motivo, en: Date.now() } });
  const { tab_secop } = await chrome.storage.session.get('tab_secop');
  if (tab_secop !== undefined) avisarPestana(tab_secop, { tipo: 'linea', ...lineaDeEstado(paso, motivo) });
}

/** La línea de un lote recién entregado, o la que ya contestó el panel. */
async function lineaDelLote(turnoId, motivo) {
  const { guardado } = await chrome.storage.session.get('guardado');
  return guardado?.turno_id === turnoId
    ? lineaDeEstado(guardado.paso, guardado.motivo)
    : lineaDeEstado('esperando', motivo);
}

/** Ejecuta una función de lib/ dentro de la pestaña (mundo aislado). */
async function enPagina(tabId, modulo, funcion, arg) {
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: async (url, nombre, a) => (await import(url))[nombre](document, a),
    args: [chrome.runtime.getURL(modulo), funcion, arg ?? null],
  });
  return res.result;
}

// El clic va en el mundo de la página: los enlaces `javascript:` no corren desde el aislado.
async function clicEnPagina(tabId, selector) {
  await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: (s) => document.querySelector(s)?.click(),
    args: [selector],
  });
}

async function cargar(tabId, url, activa = true) {
  let listo;
  const fin = new Promise((resolve, reject) => {
    const reloj = setTimeout(() => reject(new Error('la pestaña no terminó de cargar')), LIMITES.MAX_ESPERA_RESULTADOS_MS);
    listo = (id, info, pestana) => {
      // Una pestaña recién creada puede avisar que terminó de cargar el vacío
      // antes de navegar: ese aviso no cuenta.
      if (id === tabId && info.status === 'complete' && pestana?.url !== 'about:blank') {
        clearTimeout(reloj);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listo);
  });
  try {
    await chrome.tabs.update(tabId, { url, active: activa });
    await fin;
  } finally {
    chrome.tabs.onUpdated.removeListener(listo);
  }
}

/** Espera y sondea hasta que `probar` devuelva algo o venza el plazo. No repite el clic. */
async function esperar(probar) {
  await dormir(LIMITES.ESPERA_RESULTADOS_MS);
  let transcurrido = LIMITES.ESPERA_RESULTADOS_MS;
  for (;;) {
    const vencido = transcurrido >= LIMITES.MAX_ESPERA_RESULTADOS_MS;
    let r = null;
    try {
      r = await probar(vencido);
    } catch (e) {
      // La página puede estar navegando; solo al vencer el plazo es un error.
      if (vencido) throw e;
    }
    if (r || vencido) return r;
    await dormir(PASO_SONDEO_MS);
    transcurrido += PASO_SONDEO_MS;
  }
}

/**
 * Si no se puede leer una pestaña que sigue en SECOP es porque está navegando:
 * se espera. Fuera de SECOP no hay captcha que esperar.
 */
const hayCaptcha = (tabId) => enPagina(tabId, 'lib/captcha.js', 'detectarCaptcha').catch(
  async () => (await chrome.tabs.get(tabId)).url?.startsWith(SECOP_PUBLICO) ?? false,
);

function paginaDeSecop(tabId) {
  let palabraActual = null;
  const leer = () => enPagina(tabId, 'lib/pagina.js', 'leerPagina', { palabra: palabraActual });
  return {
    async reanudar() {
      if (await hayCaptcha(tabId)) return { captcha: true, faltantes: [] };
      // Sin recargar si el formulario ya está: recargar puede provocar otro captcha.
      const faltantes = await enPagina(tabId, 'lib/pagina.js', 'camposFaltantes').catch(() => null);
      if (faltantes?.length === 0) {
        await enPagina(tabId, 'lib/pagina.js', 'limpiarFiltros');
        return { captcha: false, faltantes };
      }
      return this.preparar();
    },
    async preparar() {
      // Carga limpia: que no queden filtros escritos a mano.
      await cargar(tabId, URL_BUSCADOR);
      return {
        captcha: await enPagina(tabId, 'lib/captcha.js', 'detectarCaptcha'),
        faltantes: await enPagina(tabId, 'lib/pagina.js', 'camposFaltantes'),
      };
    },
    async buscar(palabra, desde, hasta) {
      palabraActual = palabra;
      if (await enPagina(tabId, 'lib/captcha.js', 'detectarCaptcha')) {
        return { estado: 'captcha', sinBuscar: true };
      }
      const { faltantes } = await enPagina(tabId, 'lib/pagina.js', 'llenarBusqueda', { palabra, desde, hasta });
      if (faltantes.length) return { estado: 'estructura', faltantes };
      await clicEnPagina(tabId, `#${CAMPOS.botonBuscar}`);
      const estado = await esperar(async (vencido) => {
        const e = await enPagina(tabId, 'lib/pagina.js', 'estadoBusqueda', { vencido });
        return e === 'pendiente' ? null : e;
      });
      if (estado === 'filas') return { estado, ...(await leer()) };
      return { estado: estado ?? 'pendiente' };
    },
    async verMas() {
      const antes = await enPagina(tabId, 'lib/pagina.js', 'prepararVerMas');
      if (!antes.hay) return { estado: 'filas', ...(await leer()) };
      await clicEnPagina(tabId, '[data-neg-clic]');
      const estado = await esperar(async () => {
        if (await enPagina(tabId, 'lib/captcha.js', 'detectarCaptcha')) return 'captcha';
        return (await leer()).filas > antes.filas ? 'filas' : null;
      });
      if (estado === 'captcha') return { estado };
      return { estado: estado ?? 'pendiente', ...(await leer()) };
    },
  };
}

const avisarPestana = (tabId, mensaje) => chrome.tabs.sendMessage(tabId, mensaje).catch(() => {});

async function enviarAlPanel(mensaje, { activar = true, destino = null } = {}) {
  // Las respuestas vuelven a la pestaña que preguntó.
  let panel = destino ? { id: destino } : (await chrome.tabs.query({ url: PATRON_PANEL }))[0];
  if (!panel) {
    // La pestaña nueva pide el lote pendiente al cargar (content-panel.js).
    await chrome.tabs.create({ url: URL_PANEL, active: activar });
    return;
  }
  if (activar) await chrome.tabs.update(panel.id, { active: true });
  try {
    await chrome.tabs.sendMessage(panel.id, { tipo: 'al_panel', mensaje });
  } catch {
    // Pestaña abierta antes de instalar la extensión: se inyecta el puente.
    await chrome.scripting.executeScript({ target: { tabId: panel.id }, files: ['content-panel.js'] });
    await chrome.tabs.sendMessage(panel.id, { tipo: 'al_panel', mensaje });
  }
}

async function iniciarTurno(abrirPestana) {
  if (ocupado) return { ok: false, motivo: 'ocupado' };
  ocupado = true;
  try {
    if (await pausado()) return { ok: false, motivo: 'esperando_captcha' };
    const ahora = new Date();
    const hoy = aIsoColombia(ahora).slice(0, 10);
    const g = await chrome.storage.local.get([
      'dia', 'turnos', 'rotacion', 'ultimo_turno_iso', 'config_palabras', 'desde_por_palabra',
      'huecos', 'atraso',
    ]);
    const turnos = g.dia === hoy ? g.turnos : 0;
    if (turnos >= LIMITES.MAX_TURNOS_DIA) return { ok: false, motivo: 'limite_turnos_dia' };

    const tabId = await abrirPestana();
    const automatico = await esAutomatico();
    if (automatico) await chrome.storage.session.set({ tab_secop: tabId });
    // El segundo turno del día va además por lo que quedó sin ver, si hay.
    const normal = palabrasDelTurno(g.config_palabras, g.rotacion ?? 0);
    const { palabras, huecos } = turnos === 1
      ? repartirTurno(g.huecos, normal.palabras, g.desde_por_palabra)
      : { palabras: normal.palabras, huecos: null };
    // Las rotativas avanzan solo si de verdad les tocó buscar.
    const rotacion = normal.rotativas.every((p) => palabras.includes(p))
      ? normal.siguienteIndice : g.rotacion ?? 0;
    // El turno se cuenta al empezar, aunque falle: así un fallo no invita a insistir.
    await chrome.storage.local.set({ dia: hoy, turnos: turnos + 1, rotacion });

    // Respaldo para una palabra que nunca se ha buscado. `ultimo_turno_iso` se
    // conserva porque es lo que tienen las instalaciones que ya venían
    // andando: sin él, la primera vuelta tras actualizar volvería a barrer la
    // ventana entera para cada palabra.
    // Nunca menos que la ventana del primer turno: una rotativa que sale por
    // primera vez no hereda la fecha de turnos que no la buscaron.
    const piso = ahora.getTime() - DIAS_PRIMER_TURNO * 86400000;
    const desde = new Date(Math.min(piso, Date.parse(g.ultimo_turno_iso) || piso));

    return await seguirBusqueda(tabId, { turnos, rotacion: g.rotacion ?? 0 }, {
      palabras,
      desde,
      // En modo de revisión no se guarda nada: el atraso no se gasta ahí.
      desdePorPalabra: conAtraso(g.desde_por_palabra, automatico ? g.atraso : null, palabras, desde),
      huecos,
      turnoId: crypto.randomUUID(),
    });
  } finally {
    ocupado = false;
  }
}

/**
 * Corre el turno, nuevo o reanudado, hasta que termine o pida un captcha.
 * `previo`: los contadores de antes del turno, por si hay que no cobrarlo.
 */
async function seguirBusqueda(tabId, previo, opciones) {
  const automatico = await esAutomatico();
  const r = await ejecutarTurno({
    ...opciones,
    pagina: paginaDeSecop(tabId),
    dormir,
    progreso: (p) => avisarPestana(tabId, { tipo: 'progreso', ...p, automatico }),
  });
  if (!r.pausado) return entregar(r, previo);
  await pausar({ fase: 'buscar', tabId, previo, estado: r.estado });
  return { ok: false, motivo: 'esperando_captcha' };
}

async function entregar(lote, previo) {
  // Se cerró sin llegar a buscar y sin que SECOP insistiera: el turno no se
  // cobra ni rota las palabras, y no hay nada que llevar al panel.
  if (lote.motivo === 'captcha' && lote.busquedas === 0 && lote.captchas < MAX_CAPTCHAS_TURNO) {
    await chrome.storage.local.set(previo);
    return { ok: false, motivo: 'captcha_sin_resolver' };
  }
  const automatico = await esAutomatico();
  // Un turno que terminó por el captcha no abre nada más: tampoco fichas.
  await guardarPendiente(lote, lote.motivo === 'captcha'
    ? [] : lote.procesos.map((p) => p.id_secop).filter(Boolean));
  // Si falla, el lote queda pendiente y se entrega cuando el panel avise que
  // está listo. Con captcha no se cambia de pestaña: hay que verlo.
  // En automático la persona se queda en SECOP: el panel trabaja por detrás.
  await enviarAlPanel(lote, { activar: !automatico && lote.motivo !== 'captcha' })
    .catch((e) => console.error('[sabueso]', e));
  return {
    ok: lote.ok, motivo: lote.motivo, procesos: lote.procesos.length,
    ...(automatico ? { automatico, linea: await lineaDelLote(lote.turno_id, lote.motivo) } : {}),
  };
}

async function guardarPendiente(lote, idsConFicha) {
  await guardar('lote_pendiente', lote);
  // Los captchas del turno cuentan también para sus fichas.
  await guardar('fichas', {
    turno_id: lote.turno_id, ids: idsConFicha, leidas: [], resultados: {}, captchas: lote.captchas ?? 0,
  });
}

const textoDe = (r) => (r.motivo ? MENSAJES[r.motivo] : null);

// ── Captcha: esperar a la persona ──
// La extensión no lo resuelve, no lo oprime ni lo evita. El service worker se
// duerme mientras tanto: el turno vive en `storage.session` y se retoma con un
// evento (la pestaña cargó, el botón, el ícono) o se cierra con la alarma.

async function pausar(p) {
  await chrome.storage.session.set({ turno_pausado: { ...p, en: Date.now() } });
  await chrome.alarms.create(ALARMA_CAPTCHA, { when: Date.now() + MAX_ESPERA_CAPTCHA_MS });
  await chrome.tabs.update(p.tabId, { active: true }).catch(() => {});
  // El desafío puede estar en una página sin la caja (una ficha).
  await chrome.scripting.executeScript({ target: { tabId: p.tabId }, files: ['content-buscador.js'] })
    .catch(() => {});
  avisarPestana(p.tabId, { tipo: 'captcha', texto: MENSAJES.esperando_captcha });
}

async function soltarPausa() {
  await chrome.storage.session.remove('turno_pausado');
  await chrome.alarms.clear(ALARMA_CAPTCHA);
}

/** Deja el resultado donde el botón de la página lo pueda leer y se lo dice. */
async function publicar(tabId, r) {
  const respuesta = { ...r, texto: textoDe(r) };
  await chrome.storage.session.set({ ultimo_resultado: { ...respuesta, en: Date.now() } });
  if (tabId !== undefined) avisarPestana(tabId, { tipo: 'fin', ...respuesta });
  return respuesta;
}

/** Se acabó la espera: entrega lo leído y no sigue solo. */
async function rendirse(p) {
  await soltarPausa();
  if (p.fase === 'fichas') {
    await responderFichas(p.destino, cierreFichas(p.fichas, 'captcha'));
    return publicar(p.tabId, { ok: false, motivo: 'captcha' });
  }
  p.estado.avisos.push({ codigo: 'captcha' });
  return publicar(p.tabId, await entregar(cerrarTurno(p.estado, 'captcha', new Date()), p.previo));
}

async function continuar() {
  if (ocupado) return { ok: false, motivo: 'ocupado' };
  ocupado = true;
  let p = null;
  try {
    p = await pausado();
    if (!p) return { ok: false, motivo: 'nada_pendiente' };
    if (Date.now() - p.en >= MAX_ESPERA_CAPTCHA_MS) return await rendirse(p);
    if (await hayCaptcha(p.tabId)) return { ok: false, motivo: 'esperando_captcha' };
    await soltarPausa();
    if (p.fase === 'fichas') {
      const r = await seguirFichas(p.fichas, p.tabId, p.destino);
      if (!r) return { ok: false, motivo: 'esperando_captcha' };
      await responderFichas(p.destino, r);
      return { ok: r.ok, motivo: r.motivo };
    }
    return await publicar(p.tabId, await seguirBusqueda(p.tabId, p.previo, { reanudar: p.estado }));
  } catch (e) {
    console.error('[sabueso]', e);
    return await publicar(p?.tabId, { ok: false, motivo: 'error_pagina' });
  } finally {
    ocupado = false;
  }
}

/** La pestaña del captcha volvió a cargar: si ya no lo pide, sigue solo. */
async function seguirTrasCaptcha(tabId) {
  if ((await pausado())?.tabId !== tabId) return;
  await dormir(ESPERA_TRAS_CAPTCHA_MS);
  await continuar();
}

/** Vence la espera o se cierra la pestaña. */
async function abandonar(siToca) {
  const p = await pausado();
  if (!p || !siToca(p) || ocupado) return;
  ocupado = true;
  try {
    await rendirse(p);
  } finally {
    ocupado = false;
  }
}

/**
 * El camino manual: la persona buscó; aquí solo se leen las filas que se ven.
 * No busca, no pulsa «Ver más», no abre fichas, no cuenta como turno y no mueve
 * fechas.
 */
async function enviarLoQueSeVe(tabId) {
  if (ocupado) return { ok: false, motivo: 'ocupado' };
  ocupado = true;
  try {
    // El turno pausado entrega su lote al cerrar: no se le cruza otro.
    if (await pausado()) return { ok: false, motivo: 'esperando_captcha' };
    const r = await enPagina(tabId, 'lib/pagina.js', 'leerEnPantalla');
    if (r.filasIrregulares) return { ok: false, motivo: 'estructura_cambiada' };
    if (!r.procesos.length) return { ok: false, motivo: r.captcha ? 'captcha' : 'sin_filas' };
    const ahora = aIsoColombia(new Date());
    const sinId = r.procesos.filter((p) => p.sin_identificador).length;
    const lote_pendiente = await leer('lote_pendiente');
    const automatico = await esAutomatico();
    if (automatico) await chrome.storage.session.set({ tab_secop: tabId });
    let lote;
    if (lote_pendiente) {
      // Hay un lote que el panel no ha acusado: lo visto se le suma, para no
      // borrar de la pantalla lo que todavía no se confirmó.
      const clave = (p) => p.id_secop ?? `${p.entidad}|${p.referencia}`;
      const ya = new Set(lote_pendiente.procesos.map(clave));
      const nuevas = r.procesos.filter((p) => !ya.has(clave(p)));
      lote = {
        ...lote_pendiente,
        procesos: [...lote_pendiente.procesos, ...nuevas],
        sin_novedades: lote_pendiente.sin_novedades && nuevas.length === 0,
        agregadas_a_mano: (lote_pendiente.agregadas_a_mano ?? 0) + nuevas.length,
      };
      await guardar('lote_pendiente', lote);
    } else {
      lote = {
        type: TIPOS.LOTE, version: 1, manual: true, turno_id: crypto.randomUUID(),
        iniciado_en_iso: ahora, terminado_en_iso: ahora,
        palabras_usadas: [], cobertura: [], sin_novedades: false,
        procesos: r.procesos,
        avisos: sinId ? [{ codigo: 'sin_identificador', cantidad: sinId }] : [],
        limites_aplicados: { ...LIMITES }, ok: true, motivo: null,
      };
      await guardarPendiente(lote, []);
    }
    // Lo que ya contestó el panel era de antes de sumar estas filas.
    await chrome.storage.session.remove('guardado');
    await enviarAlPanel(lote, { activar: !automatico }).catch((e) => console.error('[sabueso]', e));
    return {
      ok: true, motivo: null, procesos: r.procesos.length,
      ...(automatico ? { automatico, linea: await lineaDelLote(lote.turno_id, lote.motivo) } : {}),
    };
  } catch {
    return { ok: false, motivo: 'error_pagina' };
  } finally {
    ocupado = false;
  }
}

/** Corre un turno y deja el resultado donde el botón de la página lo pueda leer. */
async function turnoConResultado(abrirPestana) {
  let tabId;
  const r = await iniciarTurno(async () => (tabId = await abrirPestana()))
    .catch(() => ({ ok: false, motivo: 'error_pagina' }));
  // La pestaña se recargó al empezar el turno: se avisa al botón nuevo.
  return publicar(tabId, r);
}

/** Botón de la barra del navegador: abre el buscador y corre el turno. */
async function desdeLaBarra(pestana) {
  // Un segundo clic no abre otra pestaña: la actividad en curso sigue en la suya.
  if (ocupado) return;
  // Con un turno esperando el captcha, el ícono es otro «continuar».
  const p = await pausado();
  if (p) {
    await chrome.tabs.update(p.tabId, { active: true });
    await continuar();
    return;
  }
  // Si ya está en el buscador se usa esa pestaña; cualquier otra no se toca.
  const enBuscador = pestana?.url?.startsWith(URL_BUSCADOR.split('?')[0]) ? pestana.id : undefined;
  let tabId;
  const r = await turnoConResultado(
    async () => (tabId = enBuscador ?? (await chrome.tabs.create({ url: 'about:blank', active: true })).id),
  );
  // Sin cupo no se abrió nada: hay que abrir la página para que la persona lea
  // por qué (content-buscador.js muestra el último resultado al cargar) y, si
  // quiere, busque a mano.
  if (tabId === undefined && r.motivo === 'limite_turnos_dia') {
    if (enBuscador !== undefined) avisarPestana(enBuscador, { tipo: 'fin', ...r });
    else await chrome.tabs.create({ url: URL_BUSCADOR, active: true });
  }
}

/** `null` si quedó esperando a la persona: la respuesta sale al reanudar. */
async function leerFichas({ turno_id, ids }, destino) {
  const base = { type: TIPOS.FICHAS, version: 1, turno_id, fichas: [], no_leidas: [] };
  const pedidas = Array.isArray(ids) ? [...new Set(ids)] : [];
  if (ocupado) return { ...base, no_leidas: pedidas, ok: false, motivo: 'ocupado' };
  ocupado = true;
  try {
    if (await pausado()) return { ...base, no_leidas: pedidas, ok: false, motivo: 'ocupado' };
    const cupo = await leer('fichas');
    const automatico = await esAutomatico();
    if (!cupo || cupo.turno_id !== turno_id) return { ...base, no_leidas: pedidas, ok: false, motivo: 'turno_desconocido' };
    // Solo identificadores que salieron en el turno, sin repetir.
    const validas = pedidas.filter((id) => cupo.ids.includes(id) && !cupo.leidas.includes(id));
    const aLeer = validas.slice(0, LIMITES.MAX_FICHAS_TURNO - cupo.leidas.length);
    // En automático, si el panel se cerró antes de guardar y vuelve a pedirlas,
    // se le contestan las ya leídas: sin eso entraría un contrato firmado.
    cupo.resultados ??= {};
    const yaLeidas = automatico ? pedidas.filter((id) => cupo.resultados[id]) : [];
    base.fichas.push(...yaLeidas.map((id) => cupo.resultados[id]));
    base.no_leidas = pedidas.filter((id) => !aLeer.includes(id) && !yaLeidas.includes(id));
    const tabId = aLeer.length
      ? (await chrome.tabs.create({ url: 'about:blank', active: !automatico })).id : undefined;
    return await seguirFichas({ ...base, pendientes: aLeer }, tabId, destino);
  } finally {
    ocupado = false;
  }
}

/** Respuesta al panel con lo leído; lo pendiente queda como no leído. */
const cierreFichas = ({ pendientes, ...f }, motivo) => ({
  ...f, no_leidas: [...f.no_leidas, ...pendientes], ok: motivo === null, motivo,
});

const responderFichas = async (destino, respuesta) =>
  enviarAlPanel(respuesta, { destino, activar: !(await esAutomatico()) })
    .catch((e) => console.error('[sabueso]', e));

/** Tras resolver el captcha SECOP puede dejar la ficha ya puesta: no se recarga. */
const estaEnFicha = async (tabId, id) =>
  (await chrome.tabs.get(tabId).catch(() => null))?.url?.includes(`noticeUID=${id}`) ?? false;

async function seguirFichas(f, tabId, destino) {
  const cupo = await leer('fichas');
  const automatico = await esAutomatico();
  let motivo = null;
  while (f.pendientes.length) {
    const id = f.pendientes[0];
    try {
      // La pendiente de un captcha ya está contada en el cupo.
      const reintento = cupo.leidas.includes(id);
      if (cupo.leidas.length) await dormir(LIMITES.PAUSA_ENTRE_FICHAS_MS);
      if (!reintento) {
        cupo.leidas.push(id);
        await guardar('fichas', cupo);
      }
      if (!(reintento && await estaEnFicha(tabId, id))) await cargar(tabId, urlFicha(id), !automatico);
      await dormir(LIMITES.ESPERA_RESULTADOS_MS);
      const r = await enPagina(tabId, 'lib/ficha.js', 'leerFicha', id);
      if (r.captcha) motivo = 'captcha';
      else {
        f.fichas.push(r.ficha);
        cupo.resultados[id] = r.ficha;
        await guardar('fichas', cupo);
      }
    } catch {
      motivo = 'error_pagina';
    }
    if (motivo === 'captcha') {
      cupo.captchas = (cupo.captchas ?? 0) + 1;
      await guardar('fichas', cupo);
      if (cupo.captchas < MAX_CAPTCHAS_TURNO) {
        await pausar({ fase: 'fichas', tabId, destino, fichas: f });
        return null;
      }
    }
    if (motivo) break;
    f.pendientes.shift();
  }
  // Con captcha la pestaña se deja abierta y al frente para que la persona lo vea.
  if (tabId && !motivo) await chrome.tabs.remove(tabId);
  else if (tabId && motivo === 'captcha') await chrome.tabs.update(tabId, { active: true });
  return cierreFichas(f, motivo);
}

async function delPanel(m, tabId) {
  if (m?.type === TIPOS.PANEL_LISTO) {
    // El aviso del puente no trae el modo: solo lo dice la página.
    if (typeof m.automatico === 'boolean') {
      await chrome.storage.local.set({ modo_automatico: m.automatico });
    }
    const lote_pendiente = await leer('lote_pendiente');
    if (lote_pendiente) await enviarAlPanel(lote_pendiente, { activar: false, destino: tabId });
  } else if (m?.type === TIPOS.GUARDADO) {
    // Solo lo manda un panel que guarda solo, aunque su primer aviso se haya perdido.
    await chrome.storage.local.set({ modo_automatico: true });
    await anunciar(m.turno_id, m.estado);
  } else if (m?.type === TIPOS.ACUSE) {
    const lote_pendiente = await leer('lote_pendiente');
    if (!lote_pendiente || lote_pendiente.turno_id !== m.turno_id) return;
    // Se le sumaron filas a mano mientras se guardaba: sigue pendiente.
    if (typeof m.leidos === 'number' && m.leidos !== lote_pendiente.procesos.length) return;
    // La ventana solo avanza cuando el panel confirma un turno completo. El
    // envío manual no es un turno: no mueve fechas.
    const todas = lote_pendiente.cobertura ?? [];
    const delHueco = lote_pendiente.solo_hueco ? todas : todas.filter((c) => c.hueco);
    const deHoy = lote_pendiente.solo_hueco ? [] : todas.filter((c) => !c.hueco);
    if (delHueco.length) {
      // Lo que se alcanzó a ver quedó guardado aunque el turno se haya cortado.
      const { huecos } = await chrome.storage.local.get('huecos');
      await chrome.storage.local.set({
        huecos: anotarHuecos(huecos, delHueco, { soloHueco: true }),
      });
    }
    if (!lote_pendiente.solo_hueco && lote_pendiente.ok && !lote_pendiente.manual) {
      // La cobertura avanza PALABRA POR PALABRA, y solo las completas. Una
      // cortada por una falla conserva su fecha vieja; si todavía no tenía una
      // propia se le anota la que usó, para que no herede la del turno.
      const { desde_por_palabra: previo, huecos, atraso } = await chrome.storage.local.get(
        ['desde_por_palabra', 'huecos', 'atraso'],
      );
      const cobertura = { ...(previo ?? {}) };
      for (const c of deHoy) {
        if (c.completa) cobertura[c.palabra] = lote_pendiente.iniciado_en_iso;
        else cobertura[c.palabra] ??= c.desde_iso;
      }
      await chrome.storage.local.set({
        ultimo_turno_iso: lote_pendiente.iniciado_en_iso,
        desde_por_palabra: cobertura,
        huecos: anotarHuecos(huecos, deHoy, { atrasoDesde: atraso?.desde_iso }),
        ...(atraso ? { atraso: anotarCubiertas(atraso, deHoy) } : {}),
      });
    }
    await quitar('lote_pendiente');
    if (await esAutomatico()) {
      await anunciar(m.turno_id, 'listo', lote_pendiente.motivo ?? (m.aviso === 'captcha' ? 'captcha' : null));
    }
  } else if (m?.type === TIPOS.CONFIG) {
    const config = {};
    if (Array.isArray(m.palabras_fijas)) config.palabras_fijas = m.palabras_fijas;
    if (Array.isArray(m.palabras_rotativas)) config.palabras_rotativas = m.palabras_rotativas;
    // Un mensaje que solo trae el atraso no borra las palabras guardadas.
    if (!m.cubrir_desde_iso || Object.keys(config).length) {
      await chrome.storage.local.set({ config_palabras: config });
    }
    if (m.cubrir_desde_iso) {
      const { atraso } = await chrome.storage.local.get('atraso');
      const armado = armarAtraso(atraso, m.cubrir_desde_iso, Date.now());
      if (armado) await chrome.storage.local.set({ atraso: armado });
    }
  } else if (m?.type === TIPOS.PEDIR_FICHAS) {
    const respuesta = await leerFichas(m, tabId);
    if (respuesta) await responderFichas(tabId, respuesta);
  }
}

const registrar = (e) => console.error('[sabueso]', e);

chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name === ALARMA_CAPTCHA) abandonar(() => true).catch(registrar);
});

chrome.tabs.onRemoved.addListener((id) => {
  abandonar((p) => p.tabId === id).catch(registrar);
});

chrome.tabs.onUpdated.addListener((id, info, pestana) => {
  // La carga de la propia página del captcha no cuenta: los 10 s corren desde que vuelve.
  if (info.status === 'complete' && pestana?.url?.startsWith(SECOP_PUBLICO)
    && !PAGINA_DEL_CAPTCHA.test(pestana.url)) {
    seguirTrasCaptcha(id).catch(registrar);
  }
});

chrome.action.onClicked.addListener((pestana) => {
  desdeLaBarra(pestana).catch((e) => console.error('[sabueso]', e));
});

chrome.runtime.onMessage.addListener((m, remitente, responder) => {
  if (remitente.id !== chrome.runtime.id || !remitente.tab) return false;
  const origen = new URL(remitente.url ?? remitente.tab.url).origin;
  if (m?.tipo === 'iniciar_turno' && origen === 'https://community.secop.gov.co') {
    turnoConResultado(async () => remitente.tab.id).then((respuesta) => {
      // Sin cupo, esperando o con otra actividad no llegó a recargar la pestaña.
      if (['limite_turnos_dia', 'ocupado'].includes(respuesta.motivo)) {
        avisarPestana(remitente.tab.id, { tipo: 'fin', ...respuesta });
      }
      responder(respuesta);
    });
    return true;
  }
  if (m?.tipo === 'continuar' && origen === 'https://community.secop.gov.co') {
    continuar().then((r) => responder({ ...r, texto: textoDe(r) }));
    return true;
  }
  if (m?.tipo === 'enviar_visible' && origen === 'https://community.secop.gov.co') {
    enviarLoQueSeVe(remitente.tab.id).then((r) => responder({ ...r, texto: textoDe(r) }));
    return true;
  }
  if (m?.tipo === 'del_panel' && origen === new URL(URL_PANEL).origin) {
    delPanel(m.mensaje, remitente.tab.id).catch((e) => console.error('[sabueso]', e));
  }
  if (m?.tipo === 'estado' && origen === 'https://community.secop.gov.co') {
    Promise.all([
      chrome.storage.session.get(['ultimo_resultado', 'guardado']),
      chrome.storage.local.get('modo_automatico'), pausado(),
    ]).then(([s, l, p]) => responder({
      ocupado,
      automatico: l.modo_automatico === true,
      linea: l.modo_automatico === true && s.guardado && Date.now() - s.guardado.en < 120000
        ? lineaDeEstado(s.guardado.paso, s.guardado.motivo) : null,
      ultimo: s.ultimo_resultado ?? null,
      esperando: p ? MENSAJES.esperando_captcha : null,
    }));
    return true;
  }
  return false;
});
