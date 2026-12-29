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
  deshacer: 'Deshacer',
  deshecho: 'Se deshizo «Ya está publicado»',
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
  /** `deshecho`: alguien retiró un «ya está publicado»; vuelve a la duda. */
  respuesta: RespuestaSecop | 'deshecho'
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
  /** La respuesta que esta reemplazó (la del buscador o la que se deshizo). */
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
export function respuestaVigente<C extends { id_secop?: string | null }>(
  l: { id_secop?: string | null; confirmacion_secop?: C | null },
): C | null {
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

/** Lo que el dato abierto DICE, sea cierto o no. */
export const diceBorrador = (estadoFuente: string | null | undefined): boolean =>
  estadoFuente === 'borrador' || estadoFuente === 'en_aprobacion'

/** El dato abierto lo da como borrador (o en aprobación) y no hay prueba. */
export function figuraComoBorrador(l: DatosDePublicacion): boolean {
  return l.origen === 'secop_ii' && diceBorrador(l.estado_fuente) && !yaSePublico(l)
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

/** Se guarda un solo paso atrás: anidar sin tope revienta el documento. */
function unPasoAtras<T>(c: ConfirmacionSecop<T>): ConfirmacionSecop<T> {
  const copia = { ...c }
  delete copia.anterior
  return copia
}

export function patchConfirmacionSecop<T>(
  respuesta: ConfirmacionSecop['respuesta'],
  actor: { uid: string; nombre?: string | null },
  ahora: T,
  hoyIso: string,
  idSecop: string | null,
  previa?: ConfirmacionSecop<T> | null,
) {
  const confirmacion_secop: ConfirmacionSecop<T> = {
    respuesta,
    por: actor.uid,
    por_nombre: actor.nombre ?? '',
    en: ahora,
    volver_a_preguntar: respuesta === 'no_aparece' ? volverAPreguntarEl(hoyIso) : null,
    id_secop: idSecop,
    ...(previa ? { anterior: unPasoAtras(previa) } : {}),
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
