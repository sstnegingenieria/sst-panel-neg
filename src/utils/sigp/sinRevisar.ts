/**
 * CUÁNTOS PROCESOS ESPERAN REVISIÓN, Y DESDE CUÁNDO.
 *
 * «Sin revisar» es lo que está en el Radar: llegó solo y nadie lo ha admitido
 * ni descartado. Se cuenta con la misma regla que arma la pestaña, así que el
 * número del menú y el de la pantalla no pueden divergir.
 *
 * La antigüedad sale del dato: el `creado_en` del que más lleva esperando.
 */
import { seccionDe } from './bandejaLicitaciones'
import { isoEnBogota } from './calendarioColombia'
import type { Licitacion } from '../../types/sigp/licitacion'

export interface SinRevisar {
  cuantos: number
  /** Día en que llegó el más antiguo, 'YYYY-MM-DD', o `null` si ninguno lo dice. */
  desde: string | null
  /** Días calendario que lleva esperando ese, o `null`. */
  dias: number | null
}

export function sinRevisar(
  licitaciones: readonly Licitacion[], hoyIso: string,
): SinRevisar {
  let cuantos = 0
  let desde: string | null = null
  for (const l of licitaciones) {
    if (seccionDe(l, hoyIso) !== 'radar') continue
    cuantos++
    const d = l.creado_en?.toDate?.()
    if (!d || Number.isNaN(d.getTime())) continue
    const dia = isoEnBogota(d)
    if (desde === null || dia < desde) desde = dia
  }
  const dias = desde === null ? null
    : Math.max(0, Math.round((Date.parse(hoyIso) - Date.parse(desde)) / 86_400_000))
  return { cuantos, desde, dias }
}
