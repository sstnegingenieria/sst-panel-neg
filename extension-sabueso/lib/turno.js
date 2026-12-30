// Orquestación del turno. No conoce Chrome: recibe la «página» y la pausa como
// dependencias, así los límites se prueban sin red.
import { LIMITES } from '../limites.js';
import { TIPOS } from './constantes.js';
import { aIsoColombia, fechaHoraParaBuscador, fechaParaBuscador } from './texto.js';

const A_MANO = 'busca tú y oprime «Enviar lo que veo al panel»';

// Una frase cada uno: qué pasó y qué hacer.
export const MENSAJES = Object.freeze({
  captcha: `SECOP pidió un captcha y la búsqueda automática se detuvo: si quieres, resuélvelo, ${A_MANO}.`,
  estructura_cambiada: 'La página de SECOP cambió y la búsqueda se detuvo: avisa a soporte antes de volver a intentarlo.',
  sin_respuesta: `SECOP no respondió a tiempo y la búsqueda se detuvo: espera un rato o ${A_MANO}.`,
  error_pagina: 'No se pudo leer la pestaña de SECOP y la búsqueda se detuvo: ciérrala y vuelve a oprimir el ícono.',
  limite_turnos_dia: `Ya se hicieron los ${LIMITES.MAX_TURNOS_DIA} turnos de hoy: vuelve mañana o ${A_MANO}.`,
  ocupado: 'Ya hay una búsqueda en curso: espera a que termine.',
  sin_filas: 'No veo resultados en la pantalla: busca primero y vuelve a oprimir el botón.',
});

const horaColombia = (ms) => aIsoColombia(new Date(ms)).slice(11, 16);

export const mensajePausa = (hasta) =>
  `SECOP pidió un captcha y la búsqueda automática queda en pausa hasta las ${horaColombia(hasta)}: `
  + `mientras tanto, ${A_MANO}.`;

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
 * @param desde   Date de respaldo: desde cuándo buscar una palabra que nunca
 *                se ha buscado (o cuando no hay nada guardado).
 * @param desdePorPalabra  { [palabra]: iso } — hasta dónde se cubrió CADA
 *                palabra. Ver el bloque de abajo.
 * @param huecos  { [palabra]: { desde_iso, hasta_iso } } — si viene, el turno
 *                busca solo esos tramos (`palabras` son las que tienen hueco).
 */
// ── POR QUÉ LA FECHA ES POR PALABRA Y NO DEL TURNO (27-dic-2026) ────────────
//
// Las palabras rotativas no se buscan todas en cada turno: el turno usa las
// fijas más unas pocas rotativas, y la rotación avanza. Con UNA sola fecha de
// turno, una palabra buscada el lunes y otra vez el jueves arrancaba desde el
// miércoles — y lo publicado entre el lunes y el miércoles para esa palabra no
// lo vio nadie, nunca, sin que nada avisara. El hueco crecía con cada vuelta
// de la rotación.
//
// Así que la cobertura se guarda POR PALABRA, y solo avanza la de las palabras
// que quedaron COMPLETAS en este turno. Una palabra cortada por captcha, por
// el tope de «ver más» o porque el turno se detuvo antes de llegar a ella
// conserva su fecha vieja: la próxima vez vuelve a cubrir ese tramo. Preferir
// buscar dos veces lo mismo antes que dejar de buscarlo una.
export async function ejecutarTurno({
  pagina, palabras, desde, dormir, ahora = () => new Date(), turnoId, progreso = () => {},
  desdePorPalabra = {}, huecos = null,
}) {
  const inicio = ahora();
  const lista = palabras.slice(0, LIMITES.MAX_PALABRAS_TURNO);
  /** Desde cuándo le toca a ESTA palabra. Sin registro, la ventana de respaldo. */
  const desdeDe = (palabra) => {
    const iso = huecos ? huecos[palabra]?.desde_iso : desdePorPalabra?.[palabra];
    const d = typeof iso === 'string' ? new Date(iso) : null;
    return d !== null && !Number.isNaN(d.getTime()) ? d : desde;
  };
  // Un minuto de más: la fila más vieja ya vista puede volver a salir, pero
  // ninguna publicada en ese mismo minuto se queda por fuera.
  const hastaDe = (palabra) => (huecos
    ? fechaHoraParaBuscador(new Date(Date.parse(huecos[palabra].hasta_iso) + 60000)) : undefined);
  const porPalabra = [];
  const usadas = [];
  const avisos = [];
  let motivo = null;
  /** Cuántas veces se llegó a oprimir «Buscar»: con cero, el turno no cuenta. */
  let busquedas = 0;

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
      const desdePalabra = desdeDe(palabra);
      // `completa` arranca en false a propósito: si el turno se cae a la mitad
      // de esta palabra, lo que queda guardado es «no se cubrió».
      const acumulado = {
        palabra, procesos: [], desde_iso: aIsoColombia(desdePalabra),
        completa: false, vacia: false, cubierta: false, queda_hasta_iso: null,
      };
      porPalabra.push(acumulado);

      let r = await pagina.buscar(palabra, fechaParaBuscador(desdePalabra), hastaDe(palabra));
      if (!r.sinBuscar) busquedas++;
      if (r.procesos) acumulado.procesos = r.procesos;
      revisar(r);
      if (r.estado === 'pendiente') throw new Alto('sin_respuesta', { palabra });
      if (r.estado === 'vacio') {
        // La página respondió BIEN y dijo que no hay nada. Eso es cobertura
        // completa hasta hoy, no una falla.
        acumulado.completa = true;
        acumulado.vacia = true;
        acumulado.cubierta = true;
        avisos.push({ codigo: 'palabra_sin_resultados', palabra });
        continue;
      }

      const masAntigua = () => acumulado.procesos.map((p) => p.publicacion_iso).filter(Boolean).sort()[0] ?? null;
      const alcanzo = () => {
        const f = masAntigua();
        return f !== null && Date.parse(f) <= desdePalabra.getTime();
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
      // Por el TOPE la fecha avanza igual: los resultados vienen del más nuevo al
      // más viejo, así que repetir la misma fecha volvería a leer las mismas filas
      // y el hueco no se cerraría nunca. Por una FALLA la fecha se conserva.
      acumulado.completa = !fallo;
      const falta = (r.hayVerMas || fallo) && !alcanzo();
      acumulado.cubierta = !falta;
      if (falta) {
        acumulado.queda_hasta_iso = masAntigua();
        avisos.push({
          codigo: 'hueco', hueco: true, palabra, motivo: fallo ? 'sin_respuesta' : 'tope',
          desde_iso: acumulado.desde_iso,
          fecha_mas_antigua_iso: masAntigua(),
        });
      }
    }
  } catch (e) {
    motivo = e instanceof Alto ? e.motivo : 'error_pagina';
    avisos.push({ codigo: motivo, ...(e instanceof Alto ? e.detalle : { detalle: String(e?.message ?? e) }) });
  }

  const procesos = porPalabra.flatMap((p) => p.procesos);
  // ── UN TURNO SIN NOVEDADES NO ES UNA FALLA (27-dic-2026) ─────────────────
  //
  // Antes, cero resultados era el motivo `turno_en_cero` y el turno salía
  // `ok: false`: se pintaba rojo como un captcha, y la cobertura no avanzaba
  // —así que al día siguiente volvía a barrer lo mismo para volver a no
  // encontrar nada—. Pero que no haya procesos nuevos es el resultado NORMAL
  // de un sábado o de un turno a las dos horas del anterior.
  //
  // La diferencia que importa: si la página RESPONDIÓ y dijo «no hay
  // resultados», no pasó nada malo. Lo que sí es falla es no reconocer la
  // estructura, y eso lo detectan `faltantes` y `filasIrregulares`, que son
  // otra cosa y siguen siendo rojo.
  const sinNovedades = motivo === null
    && procesos.length === 0
    && porPalabra.length > 0
    && porPalabra.every((p) => p.vacia);
  const sinId = procesos.filter((p) => p.sin_identificador).length;
  if (sinId) avisos.push({ codigo: 'sin_identificador', cantidad: sinId });

  return {
    type: TIPOS.LOTE,
    version: 1,
    turno_id: turnoId,
    iniciado_en_iso: aIsoColombia(inicio),
    terminado_en_iso: aIsoColombia(ahora()),
    palabras_usadas: usadas,
    /**
     * Hasta dónde quedó cubierta CADA palabra de este turno. El panel y el
     * background leen `completa` para decidir qué fecha avanza.
     */
    cobertura: porPalabra.map((p) => ({
      palabra: p.palabra,
      desde_iso: p.desde_iso,
      completa: p.completa,
      procesos: p.procesos.length,
      cubierta: p.cubierta,
      queda_hasta_iso: p.queda_hasta_iso,
    })),
    /** El turno buscó solo lo que había quedado sin ver: no mueve fechas. */
    solo_hueco: huecos !== null,
    /** La página respondió bien y no había nada nuevo. No es una falla. */
    sin_novedades: sinNovedades,
    procesos,
    avisos,
    limites_aplicados: { ...LIMITES },
    busquedas,
    ok: motivo === null,
    motivo,
  };
}
