// El AVISO de que un proceso quedó priorizado para alguien.
//
// ── POR QUÉ ES UNA PIEZA APARTE (26-dic-2026) ──────────────────────────────
// Hasta hoy esto vivía dentro de `asignar()` en `LicitacionDetalle.tsx`, que
// era el único lugar desde donde se asignaba. Desde que gerencia puede
// ADMITIR Y ASIGNAR en un solo paso hay dos puntos de entrada al mismo acto, y
// copiar cincuenta líneas de manejo de tareas en el segundo era pedir que se
// desincronizaran: un camino anularía el aviso viejo y el otro no.
//
// ── DOS ESCRITURAS SIN TRANSACCIÓN, A PROPÓSITO ────────────────────────────
// La asignación es EL ACTO y el aviso es su CONSECUENCIA (precedente:
// `FacturacionPagos`). Si el aviso falla, el proceso queda asignado y se ve en
// la bandeja —que es lo que importa—; volver a asignar reintenta el aviso sin
// duplicarlo, porque el id de la tarea es determinístico. Al revés sería peor:
// un aviso de algo que no se asignó.
//
// Por eso esta función NUNCA lanza: devuelve si pudo o no, y quien la llama
// decide qué decirle a la persona. El acto ya ocurrió.
import { Timestamp, addDoc, collection, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore'
import { db } from '../../firebase/config'
import {
  ID_TAREA_ASIGNACION, construirTareaAsignacionLicitacion, patchAnularTarea,
} from '../../types/sigp/tarea'
import type { Tarea } from '../../types/sigp/tarea'
import { objetoCorto, rutaDeLicitacion, isoEnBogota } from './obligacionCierre'

export const TIPO_AVISO_ASIGNADA = 'licitacion_asignada'

export interface DatosAvisoAsignacion {
  licitacionId: string
  /** Lo que la persona reconoce: el consecutivo si ya lo tiene, o el número. */
  referencia: string
  objeto: string
  /** A quién se le dio la prioridad. */
  asignado: { uid: string; nombre: string }
  /** Quién la dio. Es la mitad del peso del aviso: viene de gerencia. */
  actor: { uid: string; nombre: string }
  /**
   * El responsable formal ANTERIOR, si lo había. Su aviso deja de ser cierto.
   * `null` cuando el proceso no tenía asignación formal (el `responsable_uid`
   * de un histórico o del creador NO cuenta: no hubo aviso que anular).
   */
  anterior?: string | null
  ahora?: Timestamp
}

/**
 * Crea (o reintenta) el aviso en Tareas y anula el de quien lo tenía antes.
 *
 * @returns `true` si quedó todo escrito; `false` si algo falló. Nunca lanza.
 */
export async function avisarAsignacionLicitacion(
  d: DatosAvisoAsignacion,
): Promise<boolean> {
  const ahora = d.ahora ?? Timestamp.now()
  try {
    // 1) El de la persona ANTERIOR deja de ser cierto: se anula, que es una
    //    transición que la regla permite a quien asignó. No se borra — cero
    //    borrado físico (restricción 5.1) — y queda el motivo.
    const anterior = d.anterior
    if (anterior != null && anterior !== '' && anterior !== d.asignado.uid) {
      const refVieja = doc(db, 'tareas', ID_TAREA_ASIGNACION(d.licitacionId, anterior))
      const snapVieja = await getDoc(refVieja)
      if (snapVieja.exists()) {
        const vieja = snapVieja.data() as Tarea
        const anular = patchAnularTarea(
          vieja, { uid: d.actor.uid, nombre: d.actor.nombre }, ahora,
          `El proceso se reasignó a ${d.asignado.nombre}`)
        if (anular) await updateDoc(refVieja, anular)
      }
    }
    // 2) El de la persona NUEVA. Si ya existe no se toca: o sigue vivo (es el
    //    mismo aviso) o ella ya lo cerró en una asignación anterior, y reabrir
    //    una tarea cerrada es decisión del módulo de Tareas, no de éste.
    const refNueva = doc(db, 'tareas', ID_TAREA_ASIGNACION(d.licitacionId, d.asignado.uid))
    if (!(await getDoc(refNueva)).exists()) {
      const tarea = construirTareaAsignacionLicitacion({
        licitacionId: d.licitacionId,
        referencia: d.referencia,
        objeto: d.objeto,
        asignado: d.asignado,
      }, { uid: d.actor.uid, nombre: d.actor.nombre }, ahora)
      if (tarea) await setDoc(refNueva, tarea)
    }
    // 3) La campana, al momento. A quien se asigna a sí mismo no se le avisa.
    if (d.asignado.uid !== d.actor.uid) {
      await addDoc(collection(db, 'notificaciones'), {
        user_id: d.asignado.uid,
        tipo: TIPO_AVISO_ASIGNADA,
        titulo: `Te asignaron un proceso · ${d.referencia}`,
        mensaje: `${d.actor.nombre || 'Gerencia'} te lo asignó · ${objetoCorto(d.objeto, 100)}`,
        leido: false,
        leido_en: null,
        licitacion_id: d.licitacionId,
        ruta: rutaDeLicitacion(d.licitacionId),
        dia_corrida: isoEnBogota(ahora.toDate()),
        fecha: ahora,
      })
    }
    return true
  } catch {
    return false
  }
}
