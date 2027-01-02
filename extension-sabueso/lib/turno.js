// Orquestación del turno. No conoce Chrome: recibe la «página» y la pausa como
// dependencias, así los límites se prueban sin red.
import { LIMITES } from '../limites.js';
import { MAX_CAPTCHAS_TURNO, TIPOS } from './constantes.js';
import { aIsoColombia, fechaHoraParaBuscador, fechaParaBuscador } from './texto.js';

const A_MANO = 'busca tú y oprime «Enviar lo que veo al panel»';

// Una frase cada uno: qué pasó y qué hacer.
export const MENSAJES = Object.freeze({
  esperando_captcha: 'SECOP pide un captcha. Resuélvelo y sigo solo.',
  captcha: `La búsqueda automática terminó por el captcha. Si falta algo, ${A_MANO}.`,
  captcha_sin_resolver: 'Nadie resolvió el captcha a tiempo y la búsqueda se cerró: resuélvelo y vuelve a oprimir el ícono.',
  estructura_cambiada: 'La página de SECOP cambió y la búsqueda se detuvo: avisa a soporte antes de volver a intentarlo.',
  sin_respuesta: `SECOP no respondió a tiempo y la búsqueda se detuvo: espera un rato o ${A_MANO}.`,
  error_pagina: 'No se pudo leer la pestaña de SECOP y la búsqueda se detuvo: ciérrala y vuelve a oprimir el ícono.',
  limite_turnos_dia: `Ya se hicieron los ${LIMITES.MAX_TURNOS_DIA} turnos de hoy: vuelve mañana o ${A_MANO}.`,
  ocupado: 'Ya hay una búsqueda en curso: espera a que termine.',
  sin_filas: 'No veo resultados en la pantalla: busca primero y vuelve a oprimir el botón.',
});

class Alto extends Error {
  constructor(motivo, detalle = {}) {
    super(motivo);
    this.motivo = motivo;
    this.detalle = detalle;
  }
}

/**
 * @param pagina  { preparar(), reanudar(), buscar(palabra, desde), verMas() }
 *   preparar y reanudar -> { captcha, faltantes }
 *   buscar   -> { estado: 'filas'|'vacio'|'captcha'|'pendiente'|'estructura', faltantes, procesos, filasIrregulares, hayVerMas }
 *   verMas   -> { estado: 'filas'|'captcha'|'pendiente', procesos, filasIrregulares, hayVerMas }
 * @param desde   Date de respaldo: desde cuándo buscar una palabra que nunca
 *                se ha buscado (o cuando no hay nada guardado).
 * @param desdePorPalabra  { [palabra]: iso } — hasta dónde se cubrió CADA
 *                palabra. Ver el bloque de abajo.
 * @param huecos  { [palabra]: { desde_iso, hasta_iso } } — las palabras de
 *                `palabras` que estén acá buscan solo ese tramo; las demás, lo
 *                de siempre.
 * @param reanudar  el `estado` que devolvió un turno pausado por captcha.
 * @returns el lote, o `{ pausado: true, estado }` si hay que esperar a la
 *          persona. `estado` es serializable: el service worker puede dormirse.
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
  desdePorPalabra = {}, huecos = null, reanudar = null,
}) {
  const estado = reanudar ?? {
    turno_id: turnoId,
    iniciado_en_iso: aIsoColombia(ahora()),
    lista: palabras.slice(0, LIMITES.MAX_PALABRAS_TURNO),
    desde_iso: aIsoColombia(desde),
    desde_por_palabra: desdePorPalabra ?? {},
    huecos,
    por_palabra: [],
    avisos: [],
    busquedas: 0,
    captchas: 0,
    indice: 0,
  };
  const { lista, avisos } = estado;
  const porPalabra = estado.por_palabra;
  /** Desde cuándo le toca a ESTA palabra. Sin registro, la ventana de respaldo. */
  const desdeDe = (palabra) => {
    const iso = estado.huecos?.[palabra]?.desde_iso ?? estado.desde_por_palabra[palabra];
    const d = typeof iso === 'string' ? new Date(iso) : null;
    return d !== null && !Number.isNaN(d.getTime()) ? d : new Date(estado.desde_iso);
  };
  // Un minuto de más: la fila más vieja ya vista puede volver a salir, pero
  // ninguna publicada en ese mismo minuto se queda por fuera.
  const hastaDe = (palabra) => (estado.huecos?.[palabra]
    ? fechaHoraParaBuscador(new Date(Date.parse(estado.huecos[palabra].hasta_iso) + 60000)) : undefined);
  let motivo = null;

  const revisar = (r) => {
    if (r.estado === 'captcha') throw new Alto('captcha');
    if (r.estado === 'estructura') throw new Alto('estructura_cambiada', { ids_faltantes: r.faltantes });
    if (r.filasIrregulares) {
      throw new Alto('estructura_cambiada', { ids_faltantes: [], filas_irregulares: r.filasIrregulares });
    }
  };

  try {
    const previo = await (reanudar ? pagina.reanudar() : pagina.preparar());
    if (previo.captcha) throw new Alto('captcha');
    if (previo.faltantes.length) throw new Alto('estructura_cambiada', { ids_faltantes: previo.faltantes });

    for (let i = estado.indice; i < lista.length; i++) {
      const palabra = lista[i];
      estado.indice = i;
      if (i > 0) await dormir(LIMITES.PAUSA_ENTRE_BUSQUEDAS_MS);
      progreso({ palabra, numero: i + 1, total: lista.length });
      const desdePalabra = desdeDe(palabra);
      // `completa` arranca en false a propósito: si el turno se cae a la mitad
      // de esta palabra, lo que queda guardado es «no se cubrió».
      // La palabra pendiente tras un captcha ya tiene su entrada: conserva lo
      // leído y los «Ver más» gastados.
      porPalabra[i] ??= {
        palabra, procesos: [], desde_iso: aIsoColombia(desdePalabra),
        completa: false, vacia: false, cubierta: false, queda_hasta_iso: null, clics: 0,
        hueco: !!estado.huecos?.[palabra],
      };
      const acumulado = porPalabra[i];
      const guardadas = acumulado.procesos;
      const clicsPrevios = acumulado.clics;
      const conGuardadas = (filas) => (guardadas.length ? unir(guardadas, filas) : filas);

      let r = await pagina.buscar(palabra, fechaParaBuscador(desdePalabra), hastaDe(palabra));
      if (!r.sinBuscar) estado.busquedas++;
      if (r.procesos) acumulado.procesos = conGuardadas(r.procesos);
      revisar(r);
      if (r.estado === 'pendiente') throw new Alto('sin_respuesta', { palabra });
      if (r.estado === 'vacio') {
        // La página respondió BIEN y dijo que no hay nada. Eso es cobertura
        // completa hasta hoy, no una falla.
        acumulado.completa = true;
        acumulado.vacia = acumulado.procesos.length === 0;
        acumulado.cubierta = true;
        avisos.push({ codigo: 'palabra_sin_resultados', palabra });
        continue;
      }

      const masAntigua = () => acumulado.procesos.map((p) => p.publicacion_iso).filter(Boolean).sort()[0] ?? null;
      const alcanzo = () => {
        const f = masAntigua();
        return f !== null && Date.parse(f) <= desdePalabra.getTime();
      };

      let fallo = false;
      while (r.hayVerMas && !alcanzo() && acumulado.clics < LIMITES.MAX_VER_MAS_POR_PALABRA) {
        await dormir(LIMITES.PAUSA_ENTRE_BUSQUEDAS_MS);
        acumulado.clics++;
        r = await pagina.verMas();
        const vistas = r.procesos && conGuardadas(r.procesos);
        if (vistas && vistas.length >= acumulado.procesos.length) acumulado.procesos = vistas;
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
      // Si el captcha gastó parte de los «Ver más», el tope llega antes y la
      // fecha se conserva.
      const falta = (r.hayVerMas || fallo) && !alcanzo();
      acumulado.completa = !fallo && !(clicsPrevios > 0 && falta);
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
    if (motivo === 'captcha' && ++estado.captchas < MAX_CAPTCHAS_TURNO) {
      return { pausado: true, estado };
    }
    avisos.push({ codigo: motivo, ...(e instanceof Alto ? e.detalle : { detalle: String(e?.message ?? e) }) });
  }

  return cerrarTurno(estado, motivo, ahora());
}

/** Suma filas sin repetir: la palabra pendiente se vuelve a buscar. */
function unir(previas, nuevas) {
  const clave = (p) => p.id_secop ?? `${p.entidad}|${p.referencia}`;
  const ya = new Set(previas.map(clave));
  return [...previas, ...nuevas.filter((p) => !ya.has(clave(p)))];
}

/** Arma el lote con lo leído. También sirve para cerrar un turno pausado. */
export function cerrarTurno(estado, motivo, fin) {
  const porPalabra = estado.por_palabra;
  const avisos = [...estado.avisos];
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
    turno_id: estado.turno_id,
    iniciado_en_iso: estado.iniciado_en_iso,
    terminado_en_iso: aIsoColombia(fin),
    palabras_usadas: porPalabra.map((p) => p.palabra),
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
      ...(p.hueco ? { hueco: true } : {}),
    })),
    /** El turno buscó solo lo que había quedado sin ver: no mueve fechas. */
    solo_hueco: !!estado.huecos && estado.lista.every((p) => estado.huecos[p]),
    /** La página respondió bien y no había nada nuevo. No es una falla. */
    sin_novedades: sinNovedades,
    procesos,
    avisos,
    limites_aplicados: { ...LIMITES },
    busquedas: estado.busquedas,
    captchas: estado.captchas,
    ok: motivo === null,
    motivo,
  };
}
