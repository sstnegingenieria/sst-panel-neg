/**
 * ¿El proceso ya recibe ofertas?
 *
 * En el proyecto de pliego (fase de observaciones) la fecha de cierre que trae
 * SECOP todavía NO es un plazo: es provisional, no vence, no se pone en rojo y
 * no genera avisos de «quedan N días».
 *
 * «Borrador» en el dato abierto NO es motivo: puede llevar días publicado en
 * SECOP. Ese caso se marca para confirmar (`publicacionSecop.ts`) y conserva
 * sus plazos y avisos — aunque la fase diga observaciones, porque viene de la
 * misma foto atrasada.
 *
 * La fase que manda es `fase_actual`, que el radar refresca. `radar.fase` es la
 * del día en que nació el documento y solo sirve de respaldo mientras la fecha
 * no haya pasado: después de eso no se sabe si el proceso ya cambió de fase.
 */
import { ESTADOS_FUENTE_DETENIDOS } from '../../types/sigp/licitacion'
import type { EstadoFuenteSecop } from '../../types/sigp/licitacion'
import { festivosSetDe, sumarDias, tipoDia } from './calendarioColombia'
import { diceBorrador } from './publicacionSecop'

export type SinOfertas = 'pliego'

export interface DatosDeFase {
  fase_actual?: string | null
  radar?: { fase: string | null } | null
  estado_fuente?: string | null
  /** 'AAAA-MM-DD' o `null`. */
  cierre_iso: string | null
}

export const esFaseDeObservaciones = (fase: string | null | undefined): boolean =>
  /^presentaci[oó]n de observaciones$/i.test((fase ?? '').trim())

export function sinRecibirOfertas(d: DatosDeFase, hoyIso: string): SinOfertas | null {
  if (!d.radar) return null
  const fuente = d.estado_fuente ?? null
  // Lo que la entidad canceló o suspendió vence como cualquier otro.
  if (fuente && ESTADOS_FUENTE_DETENIDOS.includes(fuente as EstadoFuenteSecop)) return null
  if (diceBorrador(fuente)) return null
  if (d.fase_actual) return esFaseDeObservaciones(d.fase_actual) ? 'pliego' : null
  if (!esFaseDeObservaciones(d.radar.fase)) return null
  return d.cierre_iso === null || d.cierre_iso >= hoyIso ? 'pliego' : null
}

export const DIAS_HABILES_PARA_VERIFICAR = 15

/** ¿Pasaron ya 15 días hábiles desde la fecha provisional? */
export function pideVerificarSiContinua(cierreIso: string | null, hoyIso: string): boolean {
  if (!cierreIso || cierreIso >= hoyIso) return false
  const festivos = festivosSetDe(cierreIso, 400)
  let habiles = 0
  let dia = sumarDias(cierreIso, 1)
  for (let i = 0; i < 400 && dia <= hoyIso; i++, dia = sumarDias(dia, 1)) {
    if (tipoDia(dia, festivos) === 'habil') habiles++
    if (habiles >= DIAS_HABILES_PARA_VERIFICAR) return true
  }
  return false
}
