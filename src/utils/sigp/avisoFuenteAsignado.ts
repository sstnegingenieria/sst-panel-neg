/**
 * «CAMBIÓ EL CIERRE» y «CANCELADO EN SECOP», a quien tiene el proceso.
 *
 * Son los dos hechos que no esperan al resumen de la mañana. Solo van a la
 * persona con asignación formal: un proceso sin dueño muestra el hecho en la
 * bandeja, y ahí se ve sin avisarle a nadie.
 *
 * PURO: la corrida del radar escribe lo que esto devuelve, en el mismo lote que
 * el proceso.
 */
import { hechosDeLaFuente } from './radarCorrida'
import type { LicitacionDetectada } from './secopMapeo'
import { objetoCorto, rutaDeLicitacion } from './obligacionCierre'
import { esLicitacionTerminal, tieneAsignacionFormal } from '../../types/sigp/licitacion'
import type { Licitacion } from '../../types/sigp/licitacion'

export const TIPO_AVISO_FUENTE = 'licitacion_fuente'

export interface AvisoAlAsignado {
  id: string
  doc: {
    user_id: string
    tipo: typeof TIPO_AVISO_FUENTE
    titulo: string
    mensaje: string
    leido: false
    leido_en: null
    licitacion_id: string
    ruta: string
    dia_corrida: string
  }
}

const limpio = (s: string) => s.replace(/[^A-Za-z0-9_.-]/g, '_')

export function avisosAlAsignado(
  docId: string,
  existente: Readonly<Partial<Licitacion>>,
  patch: Readonly<Partial<LicitacionDetectada>>,
  hoy: string,
): AvisoAlAsignado[] {
  const uid = existente.responsable_uid ?? ''
  const estado = existente.estado
  if (uid === '' || !tieneAsignacionFormal(existente as Licitacion)) return []
  if (estado === undefined || estado === 'descartada' || esLicitacionTerminal(estado)) return []

  const referencia = existente.consecutivo || existente.numero_proceso || docId
  const cabeza = [existente.entidad?.nombre, objetoCorto(existente.objeto ?? '', 100)]
    .filter(Boolean).join(' · ')

  return hechosDeLaFuente(existente as Partial<LicitacionDetectada>, patch, hoy).map((h) => ({
    id: ['fuente', limpio(docId), h.clase, limpio(hoy), limpio(uid)].join('__'),
    doc: {
      user_id: uid,
      tipo: TIPO_AVISO_FUENTE,
      titulo: h.clase === 'cierre_movido'
        ? `Cambió el cierre · ${referencia}`
        : `${patch.estado_fuente === 'suspendido' ? 'Suspendido' : 'Cancelado'} en SECOP · ${referencia}`,
      mensaje: `${cabeza} · ${h.texto}.`,
      leido: false,
      leido_en: null,
      licitacion_id: docId,
      ruta: rutaDeLicitacion(docId),
      dia_corrida: hoy,
    },
  }))
}
