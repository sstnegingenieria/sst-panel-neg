// Orquestación del turno. No conoce Chrome: recibe la «página» y la pausa como
// dependencias, así los límites se prueban sin red.
import { LIMITES } from '../limites.js';
import { TIPOS } from './constantes.js';
import { aIsoColombia, fechaParaBuscador } from './texto.js';

export const MENSAJES = Object.freeze({
  captcha: 'Apareció un captcha. La búsqueda se detuvo; no se intentó resolverlo.',
  turno_en_cero: 'Ninguna palabra devolvió resultados. Revise la búsqueda a mano: no se envió nada.',
  estructura_cambiada: 'La página de SECOP cambió de estructura. No se siguió a ciegas.',
  sin_respuesta: 'SECOP no respondió a tiempo. La búsqueda se detuvo sin reintentar.',
  error_pagina: 'No se pudo leer la pestaña de SECOP. La búsqueda se detuvo.',
  limite_turnos_dia: `Ya se hicieron los ${LIMITES.MAX_TURNOS_DIA} turnos permitidos hoy.`,
  ocupado: 'Ya hay una búsqueda en curso.',
});

class Alto extends Error {
  constructor(motivo, detalle = {}) {
    super(motivo);
    this.motivo = motivo;
    this.detalle = detalle;
  }
}

/**
 * @param pagina  { preparar(), buscar(palabra, desde), verMas() }
 *   preparar -> { captcha, faltantes }
 *   buscar   -> { estado: 'filas'|'vacio'|'captcha'|'pendiente'|'estructura', faltantes, procesos, filasIrregulares, hayVerMas }
 *   verMas   -> { estado: 'filas'|'captcha'|'pendiente', procesos, filasIrregulares, hayVerMas }
 * @param desde   Date del último turno confirmado (o inicio de la ventana).
 */
export async function ejecutarTurno({
  pagina, palabras, desde, dormir, ahora = () => new Date(), turnoId, progreso = () => {},
}) {
  const inicio = ahora();
  const desdeTexto = fechaParaBuscador(desde);
  const lista = palabras.slice(0, LIMITES.MAX_PALABRAS_TURNO);
  const porPalabra = [];
  const usadas = [];
  const avisos = [];
  let motivo = null;

  const revisar = (r) => {
    if (r.estado === 'captcha') throw new Alto('captcha');
    if (r.estado === 'estructura') throw new Alto('estructura_cambiada', { ids_faltantes: r.faltantes });
    if (r.filasIrregulares) {
      throw new Alto('estructura_cambiada', { ids_faltantes: [], filas_irregulares: r.filasIrregulares });
    }
  };

  try {
    const previo = await pagina.preparar();
    if (previo.captcha) throw new Alto('captcha');
    if (previo.faltantes.length) throw new Alto('estructura_cambiada', { ids_faltantes: previo.faltantes });

    for (const [i, palabra] of lista.entries()) {
      if (i > 0) await dormir(LIMITES.PAUSA_ENTRE_BUSQUEDAS_MS);
      progreso({ palabra, numero: i + 1, total: lista.length });
      usadas.push(palabra);
      const acumulado = { palabra, procesos: [] };
      porPalabra.push(acumulado);

      let r = await pagina.buscar(palabra, desdeTexto);
      if (r.procesos) acumulado.procesos = r.procesos;
      revisar(r);
      if (r.estado === 'pendiente') throw new Alto('sin_respuesta', { palabra });
      if (r.estado === 'vacio') {
        avisos.push({ codigo: 'palabra_sin_resultados', palabra });
        continue;
      }

      const masAntigua = () => acumulado.procesos.map((p) => p.publicacion_iso).filter(Boolean).sort()[0] ?? null;
      const alcanzo = () => {
        const f = masAntigua();
        return f !== null && Date.parse(f) <= desde.getTime();
      };

      let clics = 0;
      let fallo = false;
      while (r.hayVerMas && !alcanzo() && clics < LIMITES.MAX_VER_MAS_POR_PALABRA) {
        await dormir(LIMITES.PAUSA_ENTRE_BUSQUEDAS_MS);
        clics++;
        r = await pagina.verMas();
        if (r.procesos && r.procesos.length >= acumulado.procesos.length) acumulado.procesos = r.procesos;
        revisar(r);
        if (r.estado === 'pendiente') {
          fallo = true;
          avisos.push({ codigo: 'ver_mas_sin_respuesta', palabra });
          break;
        }
      }
      if ((r.hayVerMas || fallo) && !alcanzo()) {
        avisos.push({ codigo: 'hueco', hueco: true, palabra, fecha_mas_antigua_iso: masAntigua() });
      }
    }
  } catch (e) {
    motivo = e instanceof Alto ? e.motivo : 'error_pagina';
    avisos.push({ codigo: motivo, ...(e instanceof Alto ? e.detalle : { detalle: String(e?.message ?? e) }) });
  }

  const procesos = porPalabra.flatMap((p) => p.procesos);
  if (!motivo && procesos.length === 0) motivo = 'turno_en_cero';
  const sinId = procesos.filter((p) => p.sin_identificador).length;
  if (sinId) avisos.push({ codigo: 'sin_identificador', cantidad: sinId });

  return {
    type: TIPOS.LOTE,
    version: 1,
    turno_id: turnoId,
    iniciado_en_iso: aIsoColombia(inicio),
    terminado_en_iso: aIsoColombia(ahora()),
    palabras_usadas: usadas,
    procesos,
    avisos,
    limites_aplicados: { ...LIMITES },
    ok: motivo === null,
    motivo,
  };
}
