// Procesos que SECOP ya tiene en el dato abierto pero la entidad todavía no
// publica: no se encuentran en el buscador y su enlace lleva al ingreso.
//
// Puro y sin escrituras. Lo consumen el Radar, la obligación de cierre y el
// radar (que solo anota el día en que dejaron de estarlo).

import { esUrlGenerica } from './secopMapeo'
import { fechaIsoAUtc, isoEnBogota } from './calendarioColombia'

/** Pasado esto sin publicarse, sale de «Próximos». */
export const DIAS_MAX_SIN_PUBLICAR = 60
/** Cuánto se sigue anunciando «Ya se publicó». */
export const DIAS_AVISO_PUBLICADO = 14

export const TEXTO_PUBLICACION = {
  proximos: 'Próximos: la entidad aún no lo publica',
  proximos_detalle: 'Están en el dato abierto como borrador y todavía no se pueden abrir '
    + 'en SECOP. Sin avisos de vencimiento: el valor y las fechas son los previstos.',
  salieron: `Sin publicarse hace más de ${DIAS_MAX_SIN_PUBLICAR} días`,
  sin_abrir: 'Todavía no se puede abrir en SECOP. Te avisamos cuando lo publiquen',
  sin_enlace: 'SECOP no entrega el enlace directo: búscalo por el número del proceso',
  ya_publicado: 'Ya se publicó',
} as const

export interface DatosDePublicacion {
  origen?: string | null
  estado_fuente?: string | null
  url_proceso?: string | null
  cronograma?: { publicacion?: unknown } | null
}

export const tieneEnlaceDirecto = (url: string | null | undefined): boolean =>
  !esUrlGenerica(url ?? '')

/** El enlace que SECOP entrega a veces es el de INGRESO: nunca se ofrece. */
export const llevaAlIngreso = (url: string | null | undefined): boolean =>
  /\/Users\/Login/i.test(url ?? '')

/**
 * Las TRES condiciones a la vez. Ninguna sola alcanza:
 *  · sin enlace directo hay procesos publicados (traen fecha de publicación);
 *  · sin fecha de publicación y sin enlace hay uno «En aprobación» que el
 *    portal sí muestra.
 */
export function aunNoPublicado(l: DatosDePublicacion): boolean {
  return l.origen === 'secop_ii'
    && l.estado_fuente === 'borrador'
    && !tieneEnlaceDirecto(l.url_proceso)
    && !l.cronograma?.publicacion
}

/** ¿La fuente ya da una PRUEBA de publicación? Un cambio de estado no lo es. */
export function yaSePublico(l: DatosDePublicacion): boolean {
  return tieneEnlaceDirecto(l.url_proceso) || !!l.cronograma?.publicacion
}

/** Días civiles entre dos 'YYYY-MM-DD'; `null` si alguno no se entiende. */
function diasEntre(desde: string, hasta: string): number | null {
  const a = fechaIsoAUtc(desde)
  const b = fechaIsoAUtc(hasta)
  return a === null || b === null ? null : Math.round((b - a) / 86_400_000)
}

/** Lleva más de 60 días desde que el Radar lo vio. Sin fecha, no se concluye. */
export function demasiadoSinPublicar(
  creadoEn: { toDate?: () => Date } | null | undefined, hoyIso: string,
): boolean {
  const d = creadoEn?.toDate?.()
  if (!d) return false
  const dias = diasEntre(isoEnBogota(d), hoyIso)
  return dias !== null && dias > DIAS_MAX_SIN_PUBLICAR
}

/** ¿Todavía vale anunciar «Ya se publicó»? */
export function recienPublicado(
  publicadoEl: string | null | undefined, hoyIso: string, dias = DIAS_AVISO_PUBLICADO,
): boolean {
  if (!publicadoEl) return false
  const n = diasEntre(publicadoEl, hoyIso)
  return n !== null && n >= 0 && n <= dias
}
