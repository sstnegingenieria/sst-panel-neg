import { PALABRAS_FIJAS, PALABRAS_ROTATIVAS, ROTATIVAS_POR_TURNO } from './constantes.js';
import { LIMITES } from '../limites.js';

const depurar = (lista) =>
  Array.isArray(lista)
    ? [...new Set(lista.filter((p) => typeof p === 'string').map((p) => p.trim()).filter(Boolean))]
    : [];

/**
 * Palabras del turno. `config` es la lista entregada por el panel (si la hay).
 * La rotación avanza en orden estable.
 */
export function palabrasDelTurno(config, indice = 0) {
  const fijasPanel = depurar(config?.palabras_fijas);
  const fijas = (fijasPanel.length ? fijasPanel : [...PALABRAS_FIJAS]).slice(0, LIMITES.MAX_PALABRAS_TURNO);
  const rotativas = (Array.isArray(config?.palabras_rotativas)
    ? depurar(config.palabras_rotativas)
    : [...PALABRAS_ROTATIVAS]
  ).filter((p) => !fijas.includes(p));
  const cupo = Math.min(ROTATIVAS_POR_TURNO, LIMITES.MAX_PALABRAS_TURNO - fijas.length, rotativas.length);
  const elegidas = Array.from({ length: cupo }, (_, i) => rotativas[(indice + i) % rotativas.length]);
  return {
    palabras: [...fijas, ...elegidas],
    rotativas: elegidas,
    siguienteIndice: rotativas.length ? (indice + cupo) % rotativas.length : 0,
  };
}
