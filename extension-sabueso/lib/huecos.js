// Lo que quedó sin ver porque una palabra llegó al tope de «Ver más»: por
// palabra, un tramo con sus dos fechas de publicación. El segundo turno del día
// busca solo esos tramos. Un hueco se borra únicamente cuando quedó cubierto.
import { LIMITES } from '../limites.js';

const t = (iso) => Date.parse(iso);

/**
 * Palabras que le tocan al turno del hueco, o `[]` si no hay nada que estrechar.
 * Las que no avanzaron la última vez van al final, y si solo quedan esas no se
 * gasta el segundo turno en ellas.
 */
export function palabrasConHueco(huecos) {
  const todas = Object.entries(huecos ?? {});
  if (!todas.some(([, h]) => !h.sin_avance)) return [];
  return todas
    .sort(([, a], [, b]) => Number(!!a.sin_avance) - Number(!!b.sin_avance) || t(a.desde_iso) - t(b.desde_iso))
    .slice(0, LIMITES.MAX_PALABRAS_TURNO)
    .map(([palabra]) => palabra);
}

/** Los huecos como quedan después de un turno que el panel ya guardó. */
export function anotarHuecos(previos, cobertura, { soloHueco = false } = {}) {
  const huecos = structuredClone(previos ?? {});
  for (const c of cobertura ?? []) {
    const h = huecos[c.palabra];
    const queda = c.queda_hasta_iso;
    if (soloHueco) {
      if (!h) continue;
      // Lo leído va del más nuevo al más viejo: el tramo se recorta por arriba.
      if (c.cubierta) delete huecos[c.palabra];
      else if (queda && t(queda) < t(h.hasta_iso)) huecos[c.palabra] = { desde_iso: h.desde_iso, hasta_iso: queda };
      else if (c.completa) h.sin_avance = true;
    } else if (c.cubierta) {
      if (h && t(c.desde_iso) <= t(h.desde_iso)) delete huecos[c.palabra];
    } else if (c.completa && queda) {
      // Un hueco que ya existía y el nuevo se vuelven un solo tramo.
      huecos[c.palabra] = {
        desde_iso: h && t(h.desde_iso) < t(c.desde_iso) ? h.desde_iso : c.desde_iso,
        hasta_iso: h && t(h.hasta_iso) > t(queda) ? h.hasta_iso : queda,
      };
    }
  }
  return huecos;
}
