// El turno del buscador público guardado solo: sin revisión ni confirmación.
//
// Lo que se decide sigue en `puertaLote.ts` (planearLote) y lo que se construye
// en `puertaEscritura.ts`; acá solo se escribe. La base llega como parámetro
// para poder correr esto contra el emulador con las reglas reales.
//
// Entregar dos veces el mismo turno no duplica: el id del documento sale del
// aviso y se lee dentro de la transacción antes de crear.
import {
  Timestamp, collection, doc, getDoc, getDocs, limit, orderBy, query, runTransaction,
  serverTimestamp, setDoc, where,
  type Firestore,
} from 'firebase/firestore'
import {
  esDelRadar, patchDescartarLicitacion, type Licitacion,
} from '../../types/sigp/licitacion'
import {
  planearLote, indicePorNoticeUid, confirmadosPorElLote, fechasPorActualizar, PIDE_COTIZACION,
  type DocExistente, type FichasLeidas, type LoteCrudo, type PlanLote, type Renglon,
} from './puertaLote'
import {
  construirLicitacionDePuerta, docIdPuerta, LA_FECHA_DE_LA_FICHA_SE_ESCRIBE,
} from './puertaEscritura'
import { sinConfirmarEnSecop } from './publicacionSecop'
import { desmintieronAlBuscador, patchConfirmacionDelBuscador } from './confirmacionBuscador'
import { isoEnBogota } from './calendarioColombia'
import type { LicitacionConId } from './bandejaLicitaciones'

/**
 * El día de la publicación más reciente que el radar SÍ vio, o `null`. Desde ahí
 * tiene que cubrir el buscador la primera vez: si la fuente del radar lleva días
 * quieta, lo publicado después no lo ha visto nadie. Lo que trajo el propio
 * buscador no cuenta, porque diría que ya está al día.
 */
export async function hastaDondeVioElRadar(base: Firestore): Promise<string | null> {
  const s = await getDocs(query(
    collection(base, 'licitaciones'), orderBy('cronograma.publicacion', 'desc'), limit(100)))
  for (const d of s.docs) {
    const l = d.data() as Licitacion
    const p = l.cronograma?.publicacion
    if (p && esDelRadar(l) && !l.puerta && !l.de_prueba) {
      return `${isoEnBogota(p.toDate())}T00:00:00-05:00`
    }
  }
  return null
}

export const COL_TURNOS = 'turnos_buscador'
const NOTA_DESHECHO = 'Turno del buscador deshecho'

/** `motivo` viene cuando la extensión no pudo leer todo (captcha, por ejemplo). */
export interface FichasDelTurno { fichas: FichasLeidas, motivo: string | null }
export type LeerFichas = (turnoId: string, ids: readonly string[]) => Promise<FichasDelTurno | null>

export interface FechaMovida { id: string, antes: Timestamp | null, despues: Timestamp }

export interface ResultadoEntrega {
  /** `false`: algo no se guardó y el turno queda pendiente para reintentarlo. */
  ok: boolean
  turno_id: string
  creados: string[]
  fechas: FechaMovida[]
  confirmados: string[]
  fallidos: number
  /** Lo que la persona tiene que hacer, cuando hace falta. */
  aviso: 'rechazado' | 'sin_guardar' | 'captcha' | 'falla_busqueda' | null
  plan: PlanLote | null
  /** El registro del turno quedó escrito. Sin su regla desplegada, no. */
  registrado: boolean
}

export const idDeTurno = (turnoId: string) =>
  turnoId.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 80) || 'sin_turno'

const comoExistente = (l: LicitacionConId): DocExistente => ({
  id: l.id,
  numero_proceso: l.numero_proceso ?? '',
  entidad: l.entidad?.nombre ?? '',
  url_proceso: l.url_proceso ?? null,
  objeto: l.objeto ?? null,
  estado: l.estado,
  motivo_descarte: l.motivo_descarte ?? null,
  cierre_iso: l.cronograma?.cierre?.toDate?.().toISOString() ?? null,
})

const entra = (r: Renglon) =>
  (r.destino === 'nace' || r.destino === 'por_verificar') && r.fila?.notice_uid != null

export async function guardarEntrega(
  db: Firestore,
  lote: LoteCrudo & { manual?: unknown },
  actor: { uid: string, nombre?: string | null },
  leerFichas: LeerFichas,
  ahora: Date = new Date(),
): Promise<ResultadoEntrega> {
  const sello = Timestamp.fromDate(ahora)
  const snap = await getDocs(collection(db, 'licitaciones'))
  const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }) as LicitacionConId)
  const indice = indicePorNoticeUid(docs.map(comoExistente))

  let plan = planearLote(lote, indice, {}, ahora)
  const r: ResultadoEntrega = {
    ok: false, turno_id: plan.turno_id, creados: [], fechas: [], confirmados: [],
    fallidos: 0, aviso: null, plan, registrado: false,
  }
  if (plan.rechazado) return { ...r, aviso: 'rechazado' }

  let fichas: FichasLeidas = {}
  let motivoFichas: string | null = null
  if (plan.fichas_sugeridas.length > 0) {
    const leido = await leerFichas(plan.turno_id, plan.fichas_sugeridas).catch(() => null)
    if (leido) {
      fichas = leido.fichas
      motivoFichas = leido.motivo
      plan = planearLote(lote, indice, fichas, ahora)
      r.plan = plan
    }
  }

  // De lo que ya estaba solo se corre el plazo, y solo hacia adelante. Se relee
  // dentro de la transacción: alguien pudo haberlo corregido ya.
  for (const c of fechasPorActualizar(plan)) {
    try {
      const movida = await runTransaction(db, async tx => {
        const ref = doc(db, 'licitaciones', c.id)
        const actual = (await tx.get(ref)).data() as Licitacion | undefined
        const antes = actual?.cronograma?.cierre ?? null
        const nueva = Date.parse(c.ahora)
        if (!actual || (antes !== null && antes.toMillis() >= nueva)) return null
        const despues = Timestamp.fromMillis(nueva)
        tx.update(ref, {
          'cronograma.cierre': despues, actualizado_por: actor.uid, actualizado_en: sello,
        })
        return { id: c.id, antes, despues }
      })
      if (movida) r.fechas.push(movida)
    } catch {
      r.fallidos++
    }
  }

  // Lo que estaba «por confirmar» y el buscador encontró.
  const hoy = isoEnBogota(ahora)
  for (const c of confirmadosPorElLote(plan, docs)) {
    try {
      const hecho = await runTransaction(db, async tx => {
        const ref = doc(db, 'licitaciones', c.id)
        const actual = (await tx.get(ref)).data() as Licitacion | undefined
        if (!actual || !sinConfirmarEnSecop(actual) || desmintieronAlBuscador(actual)) return false
        tx.update(ref, patchConfirmacionDelBuscador(actual, actor, sello, hoy, c.url_ficha))
        return true
      })
      if (hecho) r.confirmados.push(c.id)
    } catch {
      r.fallidos++
    }
  }

  for (const renglon of plan.renglones.filter(entra)) {
    const ntc = renglon.fila!.notice_uid!
    const id = docIdPuerta(ntc)
    try {
      const nuevo = construirLicitacionDePuerta({
        renglon,
        admitido_con_duda: false,
        automatico: true,
        precio_ficha: fichas[ntc]?.precio_estimado_cop ?? null,
        // Una solicitud de cotización no tiene plazo para manifestar.
        manifestacion_ficha:
          LA_FECHA_DE_LA_FICHA_SE_ESCRIBE && renglon.motivo !== PIDE_COTIZACION
            ? fichas[ntc]?.manifestacion_iso ?? null
            : null,
      }, plan, actor.uid, sello)
      // Con `set` a secas se pisaría lo que ya hubiera: primero se lee.
      const creado = await runTransaction(db, async tx => {
        const ref = doc(db, 'licitaciones', id)
        if ((await tx.get(ref)).exists()) return false
        tx.set(ref, nuevo)
        return true
      })
      if (creado) r.creados.push(id)
    } catch {
      r.fallidos++
    }
  }

  if (r.fallidos > 0) return { ...r, aviso: 'sin_guardar' }

  r.registrado = await registrarTurno(db, lote, plan, r, actor.uid)
  r.ok = true
  r.aviso = motivoFichas === 'captcha' || plan.falla === 'captcha' ? 'captcha'
    : plan.falla !== null ? 'falla_busqueda' : null
  return r
}

/**
 * Un documento por turno, que nadie edita ni borra: sirve para revisar qué dejó
 * fuera el filtro. Si ya existe (segunda entrega) o la regla no está
 * desplegada, la escritura se rechaza y el turno entra igual.
 */
async function registrarTurno(
  db: Firestore, lote: LoteCrudo & { manual?: unknown }, plan: PlanLote,
  r: ResultadoEntrega, uid: string,
): Promise<boolean> {
  const fila = (x: Renglon) => ({
    entidad: x.fila?.entidad ?? '',
    referencia: x.fila?.referencia_sin_fase ?? '',
    objeto: x.fila?.objeto ?? '',
    cuantia_cop: x.fila?.cuantia_cop ?? null,
    url_ficha: x.fila?.url_ficha ?? null,
    motivo: x.motivo ?? '',
  })
  try {
    await setDoc(doc(db, COL_TURNOS, idDeTurno(plan.turno_id)), {
      turno_id: plan.turno_id,
      creado_por: uid,
      creado_en: serverTimestamp(),
      manual: lote.manual === true,
      falla: plan.falla,
      palabras: Array.isArray(lote.palabras_usadas)
        ? lote.palabras_usadas.filter(p => typeof p === 'string').slice(0, 30) : [],
      leidos: plan.leidos,
      nuevos: plan.nuevos,
      ya_estaban: plan.ya_estaban,
      excluidos: plan.excluidos,
      por_verificar: plan.por_verificar,
      malformadas: plan.malformadas,
      // Sin identificador no se puede crear sin arriesgar un duplicado.
      excluidas: plan.renglones
        .filter(x => x.destino === 'excluido'
          || (x.destino === 'por_verificar' && x.fila?.notice_uid == null))
        .map(fila),
      fechas: r.fechas,
    })
    return true
  } catch {
    return false
  }
}

// ── Deshacer un turno ──────────────────────────────────────────────────

/**
 * Nadie lo ha tocado desde que entró: ni una persona, ni el radar, ni un turno
 * posterior. Ante la duda se deja.
 */
export function intacto(l: Licitacion): boolean {
  return l.estado === 'detectada' && l.activa === true && l.consecutivo === ''
    && !l.revisado_por && !l.responsable_uid && !l.asignacion_registro
    && !l.revision_gerencia && !l.override_manual && !l.capacidad_manual
    && !l.radar && !l.confirmacion_secop
    && l.actualizado_en?.toMillis?.() === l.creado_en?.toMillis?.()
}

export interface ResultadoDeshacer {
  retirados: number
  /** Creados por el turno que alguien ya tocó: se quedan. */
  conservados: number
  fechas_devueltas: number
  fallidos: number
}

/**
 * No borra: lo que el turno creó queda descartado, con quién y cuándo. Los
 * plazos que movió vuelven atrás solo si siguen como el turno los dejó.
 */
export async function deshacerTurno(
  db: Firestore, turnoId: string, actor: { uid: string, nombre?: string | null },
  ahora: Date = new Date(),
): Promise<ResultadoDeshacer> {
  const sello = Timestamp.fromDate(ahora)
  const r: ResultadoDeshacer = { retirados: 0, conservados: 0, fechas_devueltas: 0, fallidos: 0 }
  const creados = await getDocs(
    query(collection(db, 'licitaciones'), where('puerta.turno_id', '==', turnoId)))
  for (const d of creados.docs) {
    if ((d.data() as Licitacion).puerta?.deshecho) continue
    try {
      const retirado = await runTransaction(db, async tx => {
        const actual = (await tx.get(d.ref)).data() as Licitacion | undefined
        if (!actual || !intacto(actual)) return false
        const patch = patchDescartarLicitacion(
          actual, { uid: actor.uid }, sello, 'OTRO', NOTA_DESHECHO)
        if (!patch) return false
        tx.update(d.ref, { ...patch, 'puerta.deshecho': { por: actor.uid, en: sello } })
        return true
      })
      if (retirado) r.retirados++
      else r.conservados++
    } catch {
      r.fallidos++
    }
  }

  const registro = await getDoc(doc(db, COL_TURNOS, idDeTurno(turnoId))).catch(() => null)
  const fechas = (registro?.data()?.fechas ?? []) as FechaMovida[]
  for (const f of fechas) {
    try {
      const devuelta = await runTransaction(db, async tx => {
        const ref = doc(db, 'licitaciones', f.id)
        const actual = (await tx.get(ref)).data() as Licitacion | undefined
        if (actual?.cronograma?.cierre?.toMillis?.() !== f.despues.toMillis()) return false
        tx.update(ref, {
          'cronograma.cierre': f.antes, actualizado_por: actor.uid, actualizado_en: sello,
        })
        return true
      })
      if (devuelta) r.fechas_devueltas++
    } catch {
      r.fallidos++
    }
  }
  return r
}
