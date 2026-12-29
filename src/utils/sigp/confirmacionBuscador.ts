// Lo que el buscador marca solo al encontrar un proceso «por confirmar», y cómo
// se deshace. Puro y sin escrituras: solo lo usa el panel.
import { patchConfirmacionSecop, respuestaVigente, yaSePublico } from './publicacionSecop'
import type { ConfirmacionSecop, DatosDePublicacion } from './publicacionSecop'

/** Lo que el buscador puso encima de lo que había, para poder quitarlo. */
export type ConfirmacionDelBuscador<T = unknown> = ConfirmacionSecop<T> & {
  enlace?: string | null
  enlace_anterior?: string | null
  publicado_antes?: string | null
}

type Guardado<T> = DatosDePublicacion & {
  publicado_en_secop_el?: string | null
  /** El aviso sobre el que una persona dijo que el buscador se equivocó. */
  buscador_desmentido?: string | null
  confirmacion_secop?: ConfirmacionDelBuscador<T> | null
}

type Actor = { uid: string; nombre?: string | null }

export function patchConfirmacionDelBuscador<T>(
  actual: Guardado<T>, actor: Actor, ahora: T, hoyIso: string, urlFicha: string,
) {
  const p = patchConfirmacionSecop(
    'publicado', actor, ahora, hoyIso, actual.id_secop ?? null, actual.confirmacion_secop)
  const confirmacion_secop: ConfirmacionDelBuscador<T> = {
    ...p.confirmacion_secop,
    via: 'buscador',
    enlace: urlFicha,
    enlace_anterior: actual.url_proceso ?? null,
    publicado_antes: actual.publicado_en_secop_el ?? null,
  }
  return { ...p, confirmacion_secop, url_proceso: urlFicha, publicado_en_secop_el: hoyIso }
}

/** ¿El enlace que tiene el documento es el que puso el buscador? */
const esElDelBuscador = <T>(c: ConfirmacionDelBuscador<T>, l: Guardado<T>): boolean =>
  c.via === 'buscador' && !!c.enlace && l.url_proceso === c.enlace

/**
 * Se deshace un «publicado», de persona o del buscador, mientras la fuente no
 * traiga su propia prueba: ahí ya no queda duda que reabrir.
 */
export function sePuedeDeshacer<T>(l: Guardado<T>): boolean {
  const c = respuestaVigente(l)
  if (c?.respuesta !== 'publicado') return false
  return !yaSePublico(esElDelBuscador(c, l) ? { ...l, url_proceso: c.enlace_anterior } : l)
}

export function patchDeshacerConfirmacion<T>(
  l: Guardado<T>, actor: Actor, ahora: T, hoyIso: string,
) {
  const c = respuestaVigente(l)
  const p = patchConfirmacionSecop('deshecho', actor, ahora, hoyIso, l.id_secop ?? null, c)
  if (!c || !esElDelBuscador(c, l)) return p
  return {
    ...p,
    buscador_desmentido: l.id_secop ?? null,
    url_proceso: c.enlace_anterior ?? null,
    publicado_en_secop_el: c.publicado_antes ?? null,
  }
}

/**
 * Una persona dijo que el buscador se equivocó con este aviso: no lo vuelve a
 * marcar. Se guarda aparte de la respuesta, que se reemplaza con la siguiente.
 * Si republican el proceso (otro aviso), deja de valer solo.
 */
export function desmintieronAlBuscador(
  l: { id_secop?: string | null; buscador_desmentido?: string | null },
): boolean {
  return !!l.buscador_desmentido && l.buscador_desmentido === l.id_secop
}
