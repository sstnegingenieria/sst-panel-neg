// Service worker: maneja la pestaña, los contadores y el traspaso al panel.
// No escribe en ninguna base de datos ni hace peticiones propias al sitio.
import { LIMITES } from './limites.js';
import { lineaDeEstado } from './lib/linea.js';
import {
  CAMPOS, DIAS_PRIMER_TURNO, PATRON_PANEL, PAUSA_POR_CAPTCHA_MS, TIPOS, URL_BUSCADOR, URL_PANEL,
  urlFicha,
} from './lib/constantes.js';
import { palabrasDelTurno } from './lib/palabras.js';
import { anotarHuecos, palabrasConHueco } from './lib/huecos.js';
import { ejecutarTurno, mensajePausa, MENSAJES } from './lib/turno.js';
import { aIsoColombia } from './lib/texto.js';

const PASO_SONDEO_MS = 500;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
let ocupado = false; // una sola actividad contra SECOP a la vez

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

function paginaDeSecop(tabId) {
  let palabraActual = null;
  const leer = () => enPagina(tabId, 'lib/pagina.js', 'leerPagina', { palabra: palabraActual });
  return {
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
    const ahora = new Date();
    const hoy = aIsoColombia(ahora).slice(0, 10);
    const g = await chrome.storage.local.get([
      'dia', 'turnos', 'rotacion', 'ultimo_turno_iso', 'config_palabras', 'desde_por_palabra',
      'pausa_hasta', 'huecos',
    ]);
    if (g.pausa_hasta > ahora.getTime()) {
      return { ok: false, motivo: 'pausa_captcha', hasta: g.pausa_hasta };
    }
    const turnos = g.dia === hoy ? g.turnos : 0;
    if (turnos >= LIMITES.MAX_TURNOS_DIA) return { ok: false, motivo: 'limite_turnos_dia' };

    const tabId = await abrirPestana();
    const automatico = await esAutomatico();
    if (automatico) await chrome.storage.session.set({ tab_secop: tabId });
    // El segundo turno del día busca solo lo que quedó sin ver, si hay.
    const conHueco = turnos === 1 ? palabrasConHueco(g.huecos) : [];
    const { palabras, siguienteIndice } = conHueco.length
      ? { palabras: conHueco, siguienteIndice: g.rotacion ?? 0 }
      : palabrasDelTurno(g.config_palabras, g.rotacion ?? 0);
    // El turno se cuenta al empezar, aunque falle: así un fallo no invita a insistir.
    await chrome.storage.local.set({ dia: hoy, turnos: turnos + 1, rotacion: siguienteIndice });

    // Respaldo para una palabra que nunca se ha buscado. `ultimo_turno_iso` se
    // conserva porque es lo que tienen las instalaciones que ya venían
    // andando: sin él, la primera vuelta tras actualizar volvería a barrer la
    // ventana entera para cada palabra.
    // Nunca menos que la ventana del primer turno: una rotativa que sale por
    // primera vez no hereda la fecha de turnos que no la buscaron.
    const piso = ahora.getTime() - DIAS_PRIMER_TURNO * 86400000;
    const desde = new Date(Math.min(piso, Date.parse(g.ultimo_turno_iso) || piso));

    const lote = await ejecutarTurno({
      pagina: paginaDeSecop(tabId),
      palabras,
      desde,
      desdePorPalabra: g.desde_por_palabra ?? {},
      huecos: conHueco.length ? g.huecos : null,
      dormir,
      turnoId: crypto.randomUUID(),
      progreso: (p) => avisarPestana(tabId, { tipo: 'progreso', ...p, automatico }),
    });

    // Captcha antes de la primera búsqueda: el turno no se cobra ni rota las
    // palabras, pero queda en pausa. No hay nada que llevar al panel, y la
    // persona se queda en SECOP.
    if (lote.motivo === 'captcha' && lote.busquedas === 0) {
      const hasta = Date.now() + PAUSA_POR_CAPTCHA_MS;
      await chrome.storage.local.set({ turnos, rotacion: g.rotacion ?? 0, pausa_hasta: hasta });
      return { ok: false, motivo: 'pausa_captcha', hasta };
    }

    // Tras un captcha no se abre nada más solo: tampoco fichas.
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
  } finally {
    ocupado = false;
  }
}

async function guardarPendiente(lote, idsConFicha) {
  await guardar('lote_pendiente', lote);
  await guardar('fichas', { turno_id: lote.turno_id, ids: idsConFicha, leidas: [], resultados: {} });
}

const textoDe = (r) => {
  if (r.motivo === 'pausa_captcha') return mensajePausa(r.hasta);
  return r.motivo ? MENSAJES[r.motivo] : null;
};

/**
 * El camino manual: la persona buscó; aquí solo se leen las filas que se ven.
 * No busca, no pulsa «Ver más», no abre fichas, no cuenta como turno y no mueve
 * fechas.
 */
async function enviarLoQueSeVe(tabId) {
  if (ocupado) return { ok: false, motivo: 'ocupado' };
  ocupado = true;
  try {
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
  const respuesta = { ...r, texto: textoDe(r) };
  await chrome.storage.session.set({ ultimo_resultado: { ...respuesta, en: Date.now() } });
  // La pestaña se recargó al empezar el turno: se avisa al botón nuevo.
  if (tabId !== undefined) avisarPestana(tabId, { tipo: 'fin', ...respuesta });
  return respuesta;
}

/** Botón de la barra del navegador: abre el buscador y corre el turno. */
async function desdeLaBarra(pestana) {
  // Un segundo clic no abre otra pestaña: la actividad en curso sigue en la suya.
  if (ocupado) return;
  // Si ya está en el buscador se usa esa pestaña; cualquier otra no se toca.
  const enBuscador = pestana?.url?.startsWith(URL_BUSCADOR.split('?')[0]) ? pestana.id : undefined;
  let tabId;
  const r = await turnoConResultado(
    async () => (tabId = enBuscador ?? (await chrome.tabs.create({ url: 'about:blank', active: true })).id),
  );
  // Sin cupo o en pausa no se abrió nada: hay que abrir la página para que la
  // persona lea por qué (content-buscador.js muestra el último resultado al
  // cargar) y, si quiere, busque a mano.
  if (tabId === undefined && ['limite_turnos_dia', 'pausa_captcha'].includes(r.motivo)) {
    if (enBuscador !== undefined) avisarPestana(enBuscador, { tipo: 'fin', ...r });
    else await chrome.tabs.create({ url: URL_BUSCADOR, active: true });
  }
}

async function leerFichas({ turno_id, ids }) {
  const base = { type: TIPOS.FICHAS, version: 1, turno_id, fichas: [], no_leidas: [] };
  const pedidas = Array.isArray(ids) ? [...new Set(ids)] : [];
  if (ocupado) return { ...base, no_leidas: pedidas, ok: false, motivo: 'ocupado' };
  ocupado = true;
  let tabId;
  try {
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
    let motivo = null;
    if (aLeer.length) tabId = (await chrome.tabs.create({ url: 'about:blank', active: !automatico })).id;
    for (const [i, id] of aLeer.entries()) {
      try {
        if (cupo.leidas.length) await dormir(LIMITES.PAUSA_ENTRE_FICHAS_MS);
        cupo.leidas.push(id);
        await guardar('fichas', cupo);
        await cargar(tabId, urlFicha(id), !automatico);
        await dormir(LIMITES.ESPERA_RESULTADOS_MS);
        const r = await enPagina(tabId, 'lib/ficha.js', 'leerFicha', id);
        if (r.captcha) motivo = 'captcha';
        else {
          base.fichas.push(r.ficha);
          cupo.resultados[id] = r.ficha;
          await guardar('fichas', cupo);
        }
      } catch {
        motivo = 'error_pagina';
      }
      if (motivo) {
        base.no_leidas.push(...aLeer.slice(i));
        break;
      }
    }
    // Con captcha la pestaña se deja abierta y al frente para que la persona lo vea.
    if (tabId && !motivo) await chrome.tabs.remove(tabId);
    else if (tabId && motivo === 'captcha') await chrome.tabs.update(tabId, { active: true });
    return { ...base, ok: motivo === null, motivo };
  } finally {
    ocupado = false;
  }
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
    if (lote_pendiente.solo_hueco) {
      // Lo que se alcanzó a ver quedó guardado aunque el turno se haya cortado.
      const { huecos } = await chrome.storage.local.get('huecos');
      await chrome.storage.local.set({
        huecos: anotarHuecos(huecos, lote_pendiente.cobertura, { soloHueco: true }),
      });
    } else if (lote_pendiente.ok && !lote_pendiente.manual) {
      // La cobertura avanza PALABRA POR PALABRA, y solo las completas. Una
      // cortada por una falla conserva su fecha vieja; si todavía no tenía una
      // propia se le anota la que usó, para que no herede la del turno.
      const { desde_por_palabra: previo, huecos } = await chrome.storage.local.get(['desde_por_palabra', 'huecos']);
      const cobertura = { ...(previo ?? {}) };
      for (const c of lote_pendiente.cobertura ?? []) {
        if (c.completa) cobertura[c.palabra] = lote_pendiente.iniciado_en_iso;
        else cobertura[c.palabra] ??= c.desde_iso;
      }
      await chrome.storage.local.set({
        ultimo_turno_iso: lote_pendiente.iniciado_en_iso,
        desde_por_palabra: cobertura,
        huecos: anotarHuecos(huecos, lote_pendiente.cobertura),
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
    await chrome.storage.local.set({ config_palabras: config });
  } else if (m?.type === TIPOS.PEDIR_FICHAS) {
    const activar = !(await esAutomatico());
    await enviarAlPanel(await leerFichas(m), { destino: tabId, activar });
  }
}

chrome.action.onClicked.addListener((pestana) => {
  desdeLaBarra(pestana).catch((e) => console.error('[sabueso]', e));
});

chrome.runtime.onMessage.addListener((m, remitente, responder) => {
  if (remitente.id !== chrome.runtime.id || !remitente.tab) return false;
  const origen = new URL(remitente.url ?? remitente.tab.url).origin;
  if (m?.tipo === 'iniciar_turno' && origen === 'https://community.secop.gov.co') {
    turnoConResultado(async () => remitente.tab.id).then((respuesta) => {
      // Sin cupo, en pausa o con otra actividad no llegó a recargar la pestaña.
      if (['limite_turnos_dia', 'ocupado', 'pausa_captcha'].includes(respuesta.motivo)) {
        avisarPestana(remitente.tab.id, { tipo: 'fin', ...respuesta });
      }
      responder(respuesta);
    });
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
      chrome.storage.local.get(['pausa_hasta', 'modo_automatico']),
    ]).then(([s, l]) => responder({
      ocupado,
      automatico: l.modo_automatico === true,
      linea: l.modo_automatico === true && s.guardado && Date.now() - s.guardado.en < 120000
        ? lineaDeEstado(s.guardado.paso, s.guardado.motivo) : null,
      ultimo: s.ultimo_resultado ?? null,
      pausa: l.pausa_hasta > Date.now() ? mensajePausa(l.pausa_hasta) : null,
    }));
    return true;
  }
  return false;
});
