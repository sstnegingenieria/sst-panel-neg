export const limpiar = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// Minúsculas y sin tildes, solo para comparar etiquetas (nunca para las palabras de búsqueda).
export const plano = (s) =>
  limpiar(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Texto de un nodo sin el contenido de <script>/<style>. */
export function textoVisible(nodo) {
  if (!nodo) return '';
  const copia = nodo.cloneNode(true);
  copia.querySelectorAll('script, style').forEach((n) => n.remove());
  return limpiar(copia.textContent);
}

const dos = (n) => String(n).padStart(2, '0');
const DESFASE_COLOMBIA_MS = 5 * 3600 * 1000;

/** ¿Se ve? Ni él ni un antepasado está oculto. */
export function visible(el) {
  const vista = el.ownerDocument.defaultView ?? globalThis;
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    const estilo = vista.getComputedStyle(n);
    if (n.hidden || estilo.display === 'none' || estilo.visibility === 'hidden') return false;
  }
  return true;
}

/** Date -> ISO-8601 con offset -05:00. */
export function aIsoColombia(fecha) {
  const d = new Date(fecha.getTime() - DESFASE_COLOMBIA_MS);
  return `${d.getUTCFullYear()}-${dos(d.getUTCMonth() + 1)}-${dos(d.getUTCDate())}` +
    `T${dos(d.getUTCHours())}:${dos(d.getUTCMinutes())}:${dos(d.getUTCSeconds())}-05:00`;
}

/** Formato que acepta el buscador: inicio del día en Colombia, `d/MM/aaaa 12:00 AM`. */
export function fechaParaBuscador(fecha) {
  const d = new Date(fecha.getTime() - DESFASE_COLOMBIA_MS);
  return `${d.getUTCDate()}/${dos(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} 12:00 AM`;
}

/** El mismo formato, con la hora: `d/MM/aaaa h:mm PM`. */
export function fechaHoraParaBuscador(fecha) {
  const d = new Date(fecha.getTime() - DESFASE_COLOMBIA_MS);
  const h = d.getUTCHours();
  return `${d.getUTCDate()}/${dos(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} `
    + `${h % 12 || 12}:${dos(d.getUTCMinutes())} ${h < 12 ? 'AM' : 'PM'}`;
}

/** «27/12/2026 3:21 PM (UTC -5 horas)» -> «2026-12-27T15:21:00-05:00»; null si no hay fecha. */
export function fechaAIso(cruda) {
  const texto = limpiar(cruda);
  const m = texto.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*([ap])\.?\s?m\.?)?)?/i);
  if (!m) return null;
  const [, dia, mes, anio, h = '0', min = '0', ampm] = m;
  let hora = Number(h);
  if (ampm) {
    if (hora > 12) return null;
    hora = (hora % 12) + (ampm.toLowerCase() === 'p' ? 12 : 0);
  }
  if (hora > 23 || Number(min) > 59) return null;
  const utc = new Date(Date.UTC(Number(anio), Number(mes) - 1, Number(dia), hora, Number(min)));
  if (utc.getUTCMonth() !== Number(mes) - 1 || utc.getUTCDate() !== Number(dia)) return null;
  const off = texto.match(/UTC\s*([+-])\s*(\d{1,2})/i);
  const horasOffset = off ? Number(off[2]) * (off[1] === '-' ? -1 : 1) : -5;
  return aIsoColombia(new Date(utc.getTime() - horasOffset * 3600 * 1000));
}

/** «18.000.000 COP» -> 18000000. Vacío, «-», cero u otra moneda -> null. */
export function cuantiaACop(cruda) {
  const m = limpiar(cruda).match(/^\$?\s*(\d{1,3}(?:\.\d{3})+|\d+)(,\d+)?\s*(?:COP)?$/i);
  if (!m) return null;
  const n = Number(m[1].replace(/\./g, '') + (m[2] ? m[2].replace(',', '.') : ''));
  return n > 0 ? n : null;
}

// Solo se recorta un paréntesis final si su contenido es una fase conocida (o la
// fase de la propia fila): «(Grupo 2)» es parte de la referencia.
const FASES = /^(manifestacion de interes|presentacion de (ofertas?|observaciones)|fase de |borrador|proyecto de pliego|seleccion de ofertas|evaluacion|adjudicacion|subasta|precalificacion)/;

export function quitarSufijosDeFase(texto, faseFila = '') {
  let t = limpiar(texto);
  const fase = plano(faseFila);
  while (t.endsWith(')')) {
    let profundidad = 0;
    let i = t.length - 1;
    for (; i >= 0; i--) {
      if (t[i] === ')') profundidad++;
      else if (t[i] === '(' && --profundidad === 0) break;
    }
    if (i < 0) break;
    const dentro = plano(t.slice(i + 1, -1));
    if (!(FASES.test(dentro) || (fase && dentro === fase))) break;
    t = t.slice(0, i).trim();
  }
  return t;
}
