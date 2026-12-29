// El dato abierto puede llevar días diciendo «Borrador» de un proceso que SECOP
// ya publicó. No permite AFIRMAR que algo no está publicado: solo dudarlo. La
// duda la resuelve una prueba (enlace directo o fecha) o una persona que mira.
//
// Puro y sin escrituras. Lo consumen el Radar, la puerta del buscador, la
// obligación de cierre y el radar.

import { esUrlGenerica } from './secopMapeo'
import {
  fechaIsoAUtc, festivosSetDe, isoEnBogota, sumarDias, tipoDia,
} from './calendarioColombia'

/** Pasado esto, lo que «aún no aparece» sale de «Próximos». */
export const DIAS_MAX_SIN_PUBLICAR = 60
/** Cuánto se sigue anunciando «Ya se publicó». */
export const DIAS_AVISO_PUBLICADO = 14
export const DIAS_HABILES_PARA_VOLVER_A_PREGUNTAR = 3

export const TEXTO_PUBLICACION = {
  por_confirmar: 'Por confirmar en SECOP: en datos abiertos figura como borrador. '
    + 'Búscalo por el número:',
  copiar: 'copiar',
  ya_esta: 'Ya está publicado',
  no_aparece: 'Aún no aparece',
  proximos: 'Próximos: la entidad aún no lo publica',
  proximos_detalle: 'Alguien los buscó en SECOP y todavía no aparecían. Se vuelve a '
    + `preguntar a los ${DIAS_HABILES_PARA_VOLVER_A_PREGUNTAR} días hábiles.`,
  salieron: `Sin publicarse hace más de ${DIAS_MAX_SIN_PUBLICAR} días`,
  sin_abrir: 'Todavía no se puede abrir en SECOP. Te avisamos cuando lo publiquen',
  sin_enlace: 'SECOP no entrega el enlace directo: búscalo por el número del proceso',
  ya_publicado: 'Ya se publicó',
  /** Cola de los avisos de cierre y de manifestación. */
  nota_aviso: ' Por confirmar en SECOP: en datos abiertos figura como borrador; '
    + 'búscalo por el número.',
} as const

export type RespuestaSecop = 'publicado' | 'no_aparece'

/** Lo que una persona (o la puerta del buscador, con su sesión) respondió. */
export interface ConfirmacionSecop<T = unknown> {
  respuesta: RespuestaSecop
  por: string
  por_nombre: string
  en: T
  /** Solo con «no aparece»: el 'YYYY-MM-DD' en que se vuelve a preguntar. */
  volver_a_preguntar: string | null
  /** El aviso del dato abierto sobre el que se respondió: si el proceso se
   *  republica, la respuesta deja de valer sin que nadie la borre. */
  id_secop: string | null
  /** La respondió la búsqueda, no una persona mirando. */
  via?: 'buscador'
  /** Lo que se había respondido antes de que el buscador lo encontrara. */
  anterior?: ConfirmacionSecop<T>
}

export interface DatosDePublicacion {
  origen?: string | null
  estado_fuente?: string | null
  url_proceso?: string | null
  cronograma?: { publicacion?: unknown } | null
  id_secop?: string | null
  confirmacion_secop?: (Pick<ConfirmacionSecop, 'respuesta' | 'volver_a_preguntar'>
    & { id_secop?: string | null }) | null
}

/** La respuesta guardada, si todavía habla del aviso que el documento tiene. */
function respuestaVigente(l: DatosDePublicacion) {
  const c = l.confirmacion_secop
  if (!c) return null
  return c.id_secop && l.id_secop && c.id_secop !== l.id_secop ? null : c
}

export const tieneEnlaceDirecto = (url: string | null | undefined): boolean =>
  !esUrlGenerica(url ?? '')

/** El enlace que SECOP entrega a veces es el de INGRESO: nunca se ofrece. */
export const llevaAlIngreso = (url: string | null | undefined): boolean =>
  /\/Users\/Login/i.test(url ?? '')

/** ¿La fuente ya da una PRUEBA de publicación? Un cambio de estado no lo es. */
export function yaSePublico(l: DatosDePublicacion): boolean {
  return tieneEnlaceDirecto(l.url_proceso) || !!l.cronograma?.publicacion
}

/** El dato abierto lo da como borrador (o en aprobación) y no hay prueba. */
export function figuraComoBorrador(l: DatosDePublicacion): boolean {
  return l.origen === 'secop_ii'
    && (l.estado_fuente === 'borrador' || l.estado_fuente === 'en_aprobacion')
    && !yaSePublico(l)
}

/** Figura como borrador y nadie ha dicho que ya está: los avisos llevan nota. */
export const sinConfirmarEnSecop = (l: DatosDePublicacion): boolean =>
  figuraComoBorrador(l) && respuestaVigente(l)?.respuesta !== 'publicado'

export type SituacionSecop = 'sin_duda' | 'por_confirmar' | 'no_aparece'

/** `no_aparece` caduca solo: llegado el día, se vuelve a preguntar. */
export function situacionEnSecop(l: DatosDePublicacion, hoyIso: string): SituacionSecop {
  if (!sinConfirmarEnSecop(l)) return 'sin_duda'
  const c = respuestaVigente(l)
  return c?.respuesta === 'no_aparece' && !!c.volver_a_preguntar && hoyIso < c.volver_a_preguntar
    ? 'no_aparece' : 'por_confirmar'
}

export function volverAPreguntarEl(hoyIso: string): string {
  const festivos = festivosSetDe(hoyIso, 30)
  let dia = hoyIso
  for (let habiles = 0; habiles < DIAS_HABILES_PARA_VOLVER_A_PREGUNTAR;) {
    dia = sumarDias(dia, 1)
    if (tipoDia(dia, festivos) === 'habil') habiles++
  }
  return dia
}

export function patchConfirmacionSecop<T>(
  respuesta: RespuestaSecop,
  actor: { uid: string; nombre?: string | null },
  ahora: T,
  hoyIso: string,
  idSecop: string | null,
) {
  const confirmacion_secop: ConfirmacionSecop<T> = {
    respuesta,
    por: actor.uid,
    por_nombre: actor.nombre ?? '',
    en: ahora,
    volver_a_preguntar: respuesta === 'no_aparece' ? volverAPreguntarEl(hoyIso) : null,
    id_secop: idSecop,
  }
  return { confirmacion_secop, actualizado_por: actor.uid, actualizado_en: ahora }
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
