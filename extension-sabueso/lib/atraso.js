// Lo publicado antes de que el Sabueso empezara a guardar solo. El panel dice
// hasta dónde llegó el radar, y cada palabra busca una vez desde ahí; lo que no
// quepa queda como hueco y lo cubren los turnos siguientes. Se arma UNA vez por
// instalación: desde entonces la cobertura por palabra basta.
import { MAX_DIAS_ATRASO } from './constantes.js';
import { aIsoColombia } from './texto.js';

const t = (iso) => Date.parse(iso);

/** El atraso por cubrir, a partir de lo que dijo el panel. El primero se queda. */
export function armarAtraso(previo, desdeIso, ahora) {
  if (previo) return previo;
  const pedido = typeof desdeIso === 'string' ? t(desdeIso) : NaN;
  if (!Number.isFinite(pedido) || pedido > ahora) return null;
  const desde = Math.max(pedido, ahora - MAX_DIAS_ATRASO * 86400000);
  return { desde_iso: aIsoColombia(new Date(desde)), hechas: [] };
}

/**
 * Las fechas por palabra para este turno: la que todavía no cubrió el atraso
 * vuelve hasta él, aunque una prueba anterior le hubiera puesto una más nueva.
 * `respaldo` es desde cuándo buscaría una palabra sin fecha propia.
 */
export function conAtraso(desdePorPalabra, atraso, palabras, respaldo) {
  const fechas = { ...(desdePorPalabra ?? {}) };
  if (!atraso) return fechas;
  for (const palabra of palabras) {
    if (atraso.hechas.includes(palabra)) continue;
    const propia = t(fechas[palabra]) || respaldo.getTime();
    if (t(atraso.desde_iso) < propia) fechas[palabra] = atraso.desde_iso;
  }
  return fechas;
}

/** Anota las palabras que ya buscaron hasta el atraso (lo visto, o el hueco). */
export function anotarCubiertas(atraso, cobertura) {
  const nuevas = (cobertura ?? [])
    .filter((c) => c.completa && t(c.desde_iso) <= t(atraso.desde_iso))
    .map((c) => c.palabra);
  return { ...atraso, hechas: [...new Set([...atraso.hechas, ...nuevas])] };
}
