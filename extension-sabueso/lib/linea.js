// La única línea que ve quien oprimió el botón cuando el panel guarda solo.
// Sin cifras: o está buscando, o quedó listo, o dice qué hacer.
import { MENSAJES } from './turno.js';

const ABRIR = 'Abre el panel e inicia sesión: lo encontrado se guarda al entrar.';
export const BUSCANDO = 'Buscando…';

/**
 * @param paso   'esperando' | 'guardando' | 'listo' | 'sin_guardar' | 'rechazado'
 * @param motivo por qué se detuvo la búsqueda antes de terminar, si pasó
 */
export function lineaDeEstado(paso, motivo = null) {
  // Sin respuesta del panel (cerrado o sin sesión) el botón dice qué hacer.
  if (paso === 'esperando') return { texto: BUSCANDO, rojo: false, ocupado: true, si_no_llega: ABRIR };
  if (paso === 'guardando') return { texto: BUSCANDO, rojo: false, ocupado: true };
  if (paso === 'listo') {
    if (!motivo) return { texto: 'Listo.', rojo: false, ocupado: false };
    const que = MENSAJES[motivo] ?? 'La búsqueda se detuvo antes de terminar: si se repite, avisa a soporte.';
    return { texto: `Lo que se alcanzó a ver quedó guardado. ${que}`, rojo: true, ocupado: false };
  }
  if (paso === 'rechazado') {
    return { texto: 'El panel no pudo recibir lo encontrado: avisa a soporte.', rojo: true, ocupado: false };
  }
  return {
    texto: 'No se pudo guardar. Recarga la pestaña del panel y se intenta otra vez solo.',
    rojo: true,
    ocupado: false,
  };
}
