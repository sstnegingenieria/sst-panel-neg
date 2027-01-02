// Lo que quedó sin ver porque una palabra llegó al tope de «Ver más»: por
// palabra, un tramo con sus dos fechas de publicación. El segundo turno del día
// va por esos tramos y reserva búsquedas para lo de hoy. Un hueco se borra
// únicamente cuando quedó cubierto.
import { LIMITES } from '../limites.js';
import { MAX_HUECO_POR_TURNO } from './constantes.js';

const t = (iso) => Date.parse(iso);

/**
 * Palabras con un tramo por cubrir, o `[]` si no hay nada que estrechar.
 * Primero lo que quedó de antes de encender; dentro de cada grupo, lo pendiente
 * más reciente (así las que no alcanzaron turno suben); las que no avanzaron la
 * última vez van al final, y si solo quedan esas no se gasta nada en ellas.
 */
export function palabrasConHueco(huecos) {
  const todas = Object.entries(huecos ?? {});
  if (!todas.some(([, h]) => !h.sin_avance)) return [];
  return todas
    .sort(([, a], [, b]) => Number(!!a.sin_avance) - Number(!!b.sin_avance)
      || Number(!!b.atraso) - Number(!!a.atraso)
      || t(b.hasta_iso) - t(a.hasta_iso))
    .slice(0, LIMITES.MAX_PALABRAS_TURNO)
    .map(([palabra]) => palabra);
}

/**
 * El segundo turno del día cuando quedó algo atrasado. Lo de hoy va PRIMERO (si
 * el turno se corta, ya está leído) y nunca se queda sin cupo: de las palabras
 * del turno normal entran las que hace más tiempo no se miran.
 * `huecos: null` = no hay nada pendiente y el turno es uno normal.
 */
export function repartirTurno(huecos, normales, desdePorPalabra = {}) {
  const atrasadas = palabrasConHueco(huecos).slice(0, MAX_HUECO_POR_TURNO);
  if (!atrasadas.length) return { palabras: normales, huecos: null };
  const vista = (p) => t(desdePorPalabra?.[p]) || 0;
  const nuevas = normales
    .filter((p) => !atrasadas.includes(p))
    .sort((a, b) => vista(a) - vista(b))
    .slice(0, LIMITES.MAX_PALABRAS_TURNO - atrasadas.length);
  return {
    palabras: [...nuevas, ...atrasadas],
    huecos: Object.fromEntries(atrasadas.map((p) => [p, huecos[p]])),
  };
}

/** Dos tramos en uno solo, del más viejo al más nuevo. */
function unir(a, b) {
  if (!a) return { desde_iso: b.desde_iso, hasta_iso: b.hasta_iso };
  return {
    desde_iso: t(a.desde_iso) < t(b.desde_iso) ? a.desde_iso : b.desde_iso,
    hasta_iso: t(a.hasta_iso) > t(b.hasta_iso) ? a.hasta_iso : b.hasta_iso,
  };
}

/**
 * Los huecos como quedan después de un turno que el panel ya guardó.
 * El tramo de antes de encender (`atraso`) no se une con lo que desborde cada
 * día: lo nuevo lo empujaría para siempre. Lo nuevo espera en `despues`.
 */
export function anotarHuecos(previos, cobertura, { soloHueco = false, atrasoDesde = null } = {}) {
  const huecos = structuredClone(previos ?? {});
  for (const c of cobertura ?? []) {
    const h = huecos[c.palabra];
    const queda = c.queda_hasta_iso;
    const siguiente = () => {
      if (h.despues) huecos[c.palabra] = h.despues;
      else delete huecos[c.palabra];
    };
    if (soloHueco) {
      if (!h) continue;
      // Lo leído va del más nuevo al más viejo: el tramo se recorta por arriba.
      if (c.cubierta) siguiente();
      else if (queda && t(queda) < t(h.hasta_iso)) {
        h.hasta_iso = queda;
        delete h.sin_avance;
      } else if (c.completa) {
        if (h.despues) siguiente();
        else h.sin_avance = true;
      }
    } else if (c.cubierta) {
      if (h && t(c.desde_iso) <= t(h.desde_iso)) delete huecos[c.palabra];
      else if (h?.despues && t(c.desde_iso) <= t(h.despues.desde_iso)) delete h.despues;
    } else if (c.completa && queda) {
      const nuevo = { desde_iso: c.desde_iso, hasta_iso: queda };
      if (h?.atraso && t(c.desde_iso) >= t(h.hasta_iso)) {
        h.despues = unir(h.despues, nuevo);
      } else {
        // Un hueco que ya existía y el nuevo se vuelven un solo tramo.
        const junto = unir(h, nuevo);
        if (h?.atraso || (atrasoDesde && t(c.desde_iso) <= t(atrasoDesde))) junto.atraso = true;
        if (h?.despues) junto.despues = h.despues;
        huecos[c.palabra] = junto;
      }
    }
  }
  return huecos;
}
