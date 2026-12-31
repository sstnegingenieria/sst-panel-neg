// Operaciones sobre el DOM del buscador. Se ejecutan dentro de la pestaña.
import { CAMPOS, CAMPOS_RESERVADOS, ESTADO_PUBLICADO } from './constantes.js';
import { filasDeResultados, leerResultados } from './parser.js';
import { detectarCaptcha } from './captcha.js';
import { fechaParaBuscador, plano, visible } from './texto.js';

const VIEJO = 'data-neg-viejo';
export const MARCA_CLIC = 'data-neg-clic';

export const camposFaltantes = (doc) =>
  Object.values(CAMPOS).filter((id) => !doc.getElementById(id));

export function escribirCampo(el, valor) {
  el.value = valor;
  const Evento = el.ownerDocument.defaultView.Event;
  for (const tipo of ['input', 'keyup', 'change', 'blur']) {
    el.dispatchEvent(new Evento(tipo, { bubbles: true }));
  }
}

function avisosSinResultados(doc) {
  const patron = /no existen resultados|no se encontraron resultados/;
  return [...(doc.body?.querySelectorAll('*') ?? [])].filter(
    (el) =>
      !['SCRIPT', 'STYLE'].includes(el.tagName) &&
      patron.test(plano(el.textContent)) &&
      ![...el.children].some((h) => patron.test(plano(h.textContent))) &&
      visible(el),
  );
}

export function enlaceVerMas(doc) {
  return (
    [...doc.querySelectorAll('a, button, input[type="button"], span')].find(
      (el) => /^ver mas[ .…>»]*$/.test(plano(el.value || el.textContent)) && visible(el),
    ) ?? null
  );
}

/**
 * Vacía los filtros que el turno no llena. Sirve para seguir en el mismo
 * formulario sin recargar: recargar puede provocar otro captcha.
 */
export function limpiarFiltros(doc) {
  const sobrantes = [CAMPOS.publicacionHasta, CAMPOS.region, ...Object.values(CAMPOS_RESERVADOS)];
  for (const id of sobrantes) {
    const el = doc.getElementById(id);
    if (el?.value) escribirCampo(el, '');
  }
  const tipo = doc.getElementById(CAMPOS.tipoProceso);
  if (tipo?.selectedIndex > 0) escribirCampo(tipo, tipo.options[0].value);
}

/** Llena el formulario y marca lo que ya estaba en pantalla. El clic lo hace el llamador. */
export function llenarBusqueda(doc, { palabra, desde, hasta, ahora = new Date() }) {
  const faltantes = camposFaltantes(doc);
  if (faltantes.length) return { faltantes };
  const estado = doc.getElementById(CAMPOS.estado);
  escribirCampo(estado, ESTADO_PUBLICADO);
  if (estado.value !== ESTADO_PUBLICADO) return { faltantes: [`${CAMPOS.estado}=${ESTADO_PUBLICADO}`] };
  escribirCampo(doc.getElementById(CAMPOS.publicacionDesde), desde);
  if (hasta) escribirCampo(doc.getElementById(CAMPOS.publicacionHasta), hasta);
  // Solo lo que todavía recibe ofertas, desde hoy.
  escribirCampo(doc.getElementById(CAMPOS.ofertasDesde), fechaParaBuscador(new Date(ahora)));
  escribirCampo(doc.getElementById(CAMPOS.descripcion), palabra);
  [...filasDeResultados(doc), ...avisosSinResultados(doc)].forEach((n) => n.setAttribute(VIEJO, '1'));
  return { faltantes: [] };
}

/** 'captcha' | 'filas' | 'vacio' | 'pendiente' */
export function estadoBusqueda(doc, { vencido = false } = {}) {
  if (detectarCaptcha(doc)) return 'captcha';
  const filas = filasDeResultados(doc);
  if (filas.some((f) => !f.hasAttribute(VIEJO))) return 'filas';
  const avisos = avisosSinResultados(doc);
  if (avisos.some((a) => !a.hasAttribute(VIEJO))) return 'vacio';
  // La página pudo reutilizar el mismo aviso: al vencer la espera, sin filas, es vacío.
  if (vencido && !filas.length && avisos.length) return 'vacio';
  return 'pendiente';
}

/** Marca el enlace «Ver más» para hacerle clic; devuelve cuántas filas hay. */
export function prepararVerMas(doc) {
  const enlace = enlaceVerMas(doc);
  doc.querySelectorAll(`[${MARCA_CLIC}]`).forEach((n) => n.removeAttribute(MARCA_CLIC));
  enlace?.setAttribute(MARCA_CLIC, '1');
  return { hay: !!enlace, filas: filasDeResultados(doc).length };
}

/** Envío manual: lee lo que la persona buscó. No busca, no hace clic. */
export function leerEnPantalla(doc) {
  const palabra = doc.getElementById(CAMPOS.descripcion)?.value.trim() || 'manual';
  return { captcha: detectarCaptcha(doc), ...leerResultados(doc, palabra) };
}

export function leerPagina(doc, { palabra }) {
  return {
    ...leerResultados(doc, palabra),
    filas: filasDeResultados(doc).length,
    hayVerMas: !!enlaceVerMas(doc),
  };
}
