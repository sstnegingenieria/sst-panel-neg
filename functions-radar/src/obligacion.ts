/**
 * LA OBLIGACIÓN DE CIERRE CERCANO · punto 6 de la entrega de Licitaciones.
 *
 * Diseño: `docs/diseno-obligacion-cierre.md`. Umbral y destinatarios aprobados
 * por Giovanny el 3-dic-2026: a **3 días hábiles** del cierre se avisa a
 * `gerencia_general` y `admin`; a **1 día hábil** escala a
 * `gerencia_administrativa`; destinatarios por **ROL**, nunca por UID.
 *
 * ── ESTA FUNCIÓN NO DECIDE NADA ─────────────────────────────────────────────
 *
 * Lee, llama a la capa pura y escribe lo que esa capa devuelve. TODO el
 * criterio vive en `src/utils/sigp/obligacionCierre.ts`, con tests: el
 * conjunto vigilado, los días hábiles con festivos, los umbrales, la
 * resolución por rol, el texto del aviso, la idempotencia por nivel y el
 * resumen. Si algo de lo que hace esta función te parece una decisión, está en
 * el lugar equivocado.
 *
 * ── POR QUÉ ES SU PROPIA FUNCIÓN PROGRAMADA, Y NO UN PASO DEL RADAR ─────────
 *
 * El diseño recomendaba colgarla de `ingerirRadarSecopManana` (sin scheduler
 * nuevo, con los datos recién ingeridos). **Se cambió por decisión de
 * Giovanny: la obligación debe correr AUNQUE EL RADAR SE HAYA DETENIDO.**
 *
 * Y la razón es el propio modo de falla que este punto existe para cerrar: un
 * radar caído, pausado o con la guarda de volumen activada dejaría de avisar
 * de los plazos de los procesos que YA están en la colección — procesos que no
 * necesitan ninguna ingesta para estar a tres días de cerrar. El aviso dejaría
 * de salir justo el día en que nadie está mirando el radar, que es el día en
 * que más se necesita.
 *
 * Vive en el codebase `radar` porque necesita el mismo bundle de TypeScript
 * (un solo criterio, no dos copias), pero con **su propio schedule, su propia
 * cuenta de servicio y su propia lista blanca de rutas**.
 *
 * ── CUENTA DE SERVICIO PROPIA ───────────────────────────────────────────────
 *
 * `avisos-licitacion@neg-sst-app.iam.gserviceaccount.com`, separada de
 * `radar-secop@` por decisión de Giovanny: si una de las dos funciones se
 * compromete, la otra no hereda su alcance.
 *
 * ⚠ **CREAR LA CUENTA EN IAM ES PASO PREVIO AL DESPLIEGUE** (cuenta
 * PROPIETARIA, en la sesión con Giovanny). El comando exacto está en
 * `docs/obligacion-cierre-despliegue.md`. Que el deploy FALLE si la cuenta no
 * existe es lo correcto: es una compuerta, no un problema.
 *
 * ── LO QUE LA ACOTA ─────────────────────────────────────────────────────────
 *
 *  · `obligacionRutas.ts` + su test: tres rutas de escritura y nada más. El
 *    rol `datastore.user` es todo-o-nada sobre la base, así que el límite vive
 *    en el código — y el test lee ESTE archivo para verificarlo.
 *  · De `users` solo salen `uid` y `rol` (`proyectarUsuario`): ningún dato
 *    personal entra al aviso ni a la proyección.
 *  · **No escribe el documento de la licitación.** Escribir ahí movería
 *    `fecha_actualizacion` y `actualizado_por` en cada corrida: el proceso
 *    parecería «movido» todos los días sin que nadie lo moviera.
 *  · Ids determinísticos en los avisos: un reintento reescribe, no duplica.
 *
 * ── SI EL SCHEDULER FALLA ───────────────────────────────────────────────────
 *
 * No se pierde nada: los umbrales son `<=` (no `==`) y T1 se repite cada día
 * hábil, así que un día saltado se recupera en el siguiente. La alarma es la
 * fecha de `ultima_corrida` en `configuracion/obligacion_cierre`.
 */
import { onSchedule } from 'firebase-functions/v2/scheduler'
import { logger } from 'firebase-functions'
import { initializeApp, getApps } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import type { Firestore } from 'firebase-admin/firestore'

import {
  ESTADOS_VIGILADOS, ROLES_DESTINATARIOS,
  isoEnBogota, esHoyHabil, planearAviso, planearAvisoManifestacion,
  resolverDestinatarios, proyectarUsuario,
  proyeccionSiguiente, proyeccionVacia,
  resumenVacio, resumenLegibleObligacion,
  ROLES_AVISO_RADAR, hayQueAvisarDelRadar, construirAvisoRadar, idAvisoRadar,
  DIAS_PARA_AVISAR_PUBLICADO, construirAvisoPublicado, idAvisoPublicado,
} from '../../src/utils/sigp/obligacionCierre'
import type {
  ProcesoParaAviso, ProyeccionAviso, UsuarioParaAviso, ResumenObligacion, NivelAviso,
  RadarParaAviso,
} from '../../src/utils/sigp/obligacionCierre'
import {
  construirResumenes, destinatariosDelProceso, idResumen,
} from '../../src/utils/sigp/resumenDiario'
import type { AvisoResumen, ProcesoPlaneado } from '../../src/utils/sigp/resumenDiario'
import { tieneAsignacionFormal, ESTADOS_FUENTE_DETENIDOS } from '../../src/types/sigp/licitacion'
import type { EstadoFuenteSecop, Licitacion } from '../../src/types/sigp/licitacion'
import { ROLES_VE_LICITACIONES } from '../../src/types/sigp/permisos'
import {
  COL_LICITACIONES_OBL, COL_USERS_OBL,
  RUTA_ESTADO_OBLIGACION, RUTA_ESTADO_RADAR_LEIDO, CUENTA_SERVICIO_OBLIGACION,
  rutaAvisoLicitacion, rutaNotificacion, validarRutaEscrituraObligacion,
} from '../../src/utils/sigp/obligacionRutas'
import { sinRecibirOfertas } from '../../src/utils/sigp/faseSecop'
import {
  recienPublicado, sinConfirmarEnSecop,
} from '../../src/utils/sigp/publicacionSecop'
import type { DatosDePublicacion } from '../../src/utils/sigp/publicacionSecop'

if (getApps().length === 0) initializeApp()

/**
 * LAS DOS ÚNICAS PUERTAS a documentos de Firestore de esta función.
 *
 * Todo `db.doc(...)` de este archivo pasa por una de estas dos líneas, y la de
 * escritura valida la ruta contra la lista blanca de `obligacionRutas.ts`. No
 * es estilo: con `datastore.user` la cuenta puede escribir en cualquier parte
 * de la base, así que el límite vive en el código — y su test lee ESTE archivo
 * para verificar que no hay una tercera puerta.
 */
const refLectura = (db: Firestore, ruta: string) => db.doc(ruta)
const refEscritura = (db: Firestore, ruta: string) => db.doc(validarRutaEscrituraObligacion(ruta))

/**
 * LA TERCERA PUERTA: las dos consultas.
 *
 * Buscar las licitaciones vigiladas y los usuarios por rol son CONSULTAS, y
 * una consulta necesita la colección, no un documento. Existe como puerta —y
 * no como `db.collection(...)` sueltos donde se necesitan— para que esta
 * función nombre Firestore en un solo lugar y los nombres de colección vengan
 * de `obligacionRutas.ts` en vez de estar escritos a mano. Es de LECTURA: la
 * escritura sigue pasando por `refEscritura`.
 */
const consultaLectura = (db: Firestore, coleccion: string) => db.collection(coleccion)

/** Tamaño de los lotes de escritura. El límite de Firestore es 500. */
const LOTE_ESCRITURA = 400
/** Documentos por lectura masiva (`getAll`). */
const LOTE_LECTURA = 200

/** Tope del historial de corridas que se conserva en el documento de estado. */
const TOPE_HISTORIAL = 30

const trozos = <T>(xs: readonly T[], n: number): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n))
  return out
}

const texto = (v: unknown): string => (typeof v === 'string' ? v : '')

/**
 * Un Timestamp de Firestore, como día civil colombiano — lo usan la fecha de
 * cierre del cronograma y `creado_en`, con el mismo desfase y por la misma
 * razón.
 *
 * SECOP publica `fecha_de_recepcion_de` como fecha flotante
 * (`'2026-10-02T00:00:00.000'`) y el panel la guardó interpretándola como hora
 * civil de Colombia, así que el instante almacenado es la medianoche del día
 * de cierre en Bogotá. Volver a día civil con el mismo desfase devuelve
 * exactamente la fecha publicada. Leerla en UTC daría el día ANTERIOR.
 *
 * `null` cuando el origen no trae ninguna fecha — un caso declarado, no un
 * error (`ORIGEN_FECHA_LABEL` y el banner «el origen no trae ninguna fecha»).
 */
function diaCivilDe(valor: unknown): string | null {
  if (valor === null || valor === undefined) return null
  const ts = valor as { toDate?: () => Date }
  if (typeof ts.toDate !== 'function') return null
  const d = ts.toDate()
  if (Number.isNaN(d.getTime())) return null
  return isoEnBogota(d)
}

/** Proyecta el documento de la licitación a LO MÍNIMO que el aviso necesita. */
function proyectarProceso(
  id: string, raw: Record<string, unknown>, hoyIso: string,
): ProcesoParaAviso {
  const entidad = (raw.entidad ?? {}) as Record<string, unknown>
  const cronograma = (raw.cronograma ?? {}) as Record<string, unknown>
  return {
    id,
    consecutivo: texto(raw.consecutivo),
    numero_proceso: texto(raw.numero_proceso),
    entidad_nombre: texto(entidad.nombre),
    objeto: texto(raw.objeto),
    estado: raw.estado as ProcesoParaAviso['estado'],
    cierre_iso: diaCivilDe(cronograma.cierre),
    creado_en_iso: diaCivilDe(raw.creado_en),
    // El plazo de manifestación, para el eje de avisos propio (27-dic-2026).
    // Sale de `cronograma.manifestacion`, que es LA QUE GOBIERNA: si una
    // persona la leyó del portal, se avisa por la suya y no por la del dato
    // abierto.
    manifestacion_iso: diaCivilDe(cronograma.manifestacion),
    modalidad: texto(raw.modalidad),
    por_confirmar_en_secop: sinConfirmarEnSecop({
      origen: texto(raw.origen),
      estado_fuente: texto(raw.estado_fuente),
      url_proceso: texto(raw.url_proceso),
      cronograma,
      confirmacion_secop: raw.confirmacion_secop as DatosDePublicacion['confirmacion_secop'],
      id_secop: texto(raw.id_secop),
    }),
    publicado_en_secop_el: typeof raw.publicado_en_secop_el === 'string'
      ? raw.publicado_en_secop_el : null,
    // Sin registro formal no hay asignación, aunque `responsable_uid` venga lleno.
    asignado_uid: tieneAsignacionFormal(raw as unknown as Licitacion)
      ? texto(raw.responsable_uid) || null : null,
    estado_fuente: texto(raw.estado_fuente) || null,
    sin_recibir_ofertas: sinRecibirOfertas({
      fase_actual: raw.fase_actual as string | null | undefined,
      radar: raw.radar as { fase: string | null } | null | undefined,
      estado_fuente: raw.estado_fuente as string | null | undefined,
      cierre_iso: diaCivilDe(cronograma.cierre),
    }, hoyIso) !== null,
  }
}

/** Lo que una licitación deja escrito en la corrida: su proyección. */
interface EscrituraDeProceso {
  proyeccion: ProyeccionAviso
  licitacion_id: string
}

/**
 * LA CORRIDA.
 *
 * Un día no hábil se registra y no envía: el `1-5` del scheduler conoce los
 * fines de semana pero no los festivos colombianos.
 */
export async function corridaDeLaObligacion(): Promise<void> {
  const db = getFirestore()
  const inicio = new Date()
  const hoyIso = isoEnBogota(inicio)
  const ahora = Timestamp.fromDate(inicio)

  // ── 1. ¿Hoy es día hábil en Colombia? ──
  if (!esHoyHabil(hoyIso)) {
    const vigiladas = await leerVigiladas(db, hoyIso)
    const resumen = { ...resumenVacio(hoyIso, true), vigilados: vigiladas.length }
    await registrarCorrida(db, resumen, ahora)
    logger.warn('obligación: ' + resumenLegibleObligacion(resumen))
    return
  }

  // ── 2. Los procesos vigilados y las personas de cada rol ──
  const [procesos, usuarios] = await Promise.all([
    leerVigiladas(db, hoyIso),
    leerDestinatarios(db),
  ])

  // ── 3. El estado previo de la obligación de cada proceso ──
  const previas = new Map<string, ProyeccionAviso>()
  for (const grupo of trozos(procesos.map((p) => p.id), LOTE_LECTURA)) {
    const snaps = await db.getAll(
      ...grupo.map((id) => refLectura(db, rutaAvisoLicitacion(id))))
    for (const s of snaps) {
      if (s.exists) {
        previas.set(s.id, { ...proyeccionVacia(s.id), ...(s.data() as Partial<ProyeccionAviso>) })
      }
    }
  }

  // ── 4. El plan, proceso por proceso (puro) ──
  const resumen: ResumenObligacion = { ...resumenVacio(hoyIso), vigilados: procesos.length }
  const rolesFaltantes = new Set<string>()
  const porEscribir: EscrituraDeProceso[] = []
  const planeados: ProcesoPlaneado[] = []

  for (const p of procesos) {
    const previa = previas.get(p.id) ?? null
    const plan = planearAviso(p, previa, hoyIso)

    if (plan.motivo === 'sin_fecha_cierre') {
      resumen.sin_fecha_cierre++
      resumen.sin_fecha_cierre_ids.push(p.id)
    } else if (plan.motivo === 'fecha_invalida') {
      resumen.fecha_invalida++
    } else if (plan.motivo === 'nacio_vencida') {
      // El que nació vencido se cuenta y se calla: no hubo plazo que incumplir
      // (ver `nacioVencidaEntreDias`). Sin el contador, el silencio de la
      // obligación sobre estos procesos no se distinguiría de una falla.
      resumen.nacieron_vencidas++
    }

    // Los DOS ejes del mismo proceso, en un solo acto (27-dic-2026).
    //
    // Un proceso puede estar a un día hábil de manifestar y a tres semanas de
    // su cierre. Tienen que ir en UNA sola entrada de proyección: dos entradas
    // calcularían las dos desde la MISMA `previa` y la segunda escribiría
    // encima de la primera. Por eso la proyección se encadena.
    const planManif = planearAvisoManifestacion(p, previa, hoyIso)
    // El proceso de la cola que la entidad canceló o suspendió ya no es
    // trabajable: no entra al resumen de nadie.
    const detenido = p.estado === 'detectada' && p.estado_fuente != null
      && ESTADOS_FUENTE_DETENIDOS.includes(p.estado_fuente as EstadoFuenteSecop)
    if (detenido) continue
    planeados.push({ proceso: p, cierre: plan, manifestacion: planManif })

    const planes = [plan, planManif].filter((x) => x.enviar)
    if (planes.length === 0) continue

    let proyeccion = previa
    for (const pl of planes) {
      const nivel = pl.nivel as NivelAviso
      const dest = destinatariosDelProceso(usuarios, p, nivel)
      for (const r of dest.faltantes) rolesFaltantes.add(r)
      if (dest.canal_roto) resumen.canal_roto++
      proyeccion = proyeccionSiguiente(
        proyeccion, pl, dest, dest.uids.map((uid) => idResumen(hoyIso, uid)), hoyIso)
      resumen.por_nivel[nivel]++
      if (nivel === 'T0') resumen.cerrados_sin_movimiento++
    }

    porEscribir.push({
      licitacion_id: p.id,
      proyeccion: proyeccion as ProyeccionAviso,
    })
    // Un proceso avisado es UNO, aunque hoy le hayan salido los dos ejes.
    resumen.avisados++
  }

  const resumenes = construirResumenes(planeados, usuarios, hoyIso)
  resumen.notificaciones = resumenes.length

  resumen.roles_faltantes = [...rolesFaltantes].sort()

  // ── 5. Escritura ──
  //
  // PRIMERO los resúmenes y DESPUÉS las proyecciones: así nunca queda
  // registrado «ya avisé» sin que el aviso exista. Si algo falla en medio, la
  // corrida siguiente lo reintenta y el resumen ya escrito no se duplica.
  await escribirResumenes(db, resumenes, hoyIso, ahora)
  await escribirPorLotes(db, porEscribir, ahora)

  // ── 5-bis. LA CAMPANA CUANDO EL RADAR SE QUEDÓ A MITAD ──
  //
  // Va DESPUÉS de los avisos de plazo y en su propio try: que la campana del
  // radar falle no puede costarle su aviso a un proceso que cierra mañana.
  const avisadosRadar = await avisarSiElRadarSeQuedoAMitad(db, usuarios, hoyIso, ahora)
  await avisarLosRecienPublicados(db, procesos, usuarios, hoyIso, ahora)

  // ── 6. El registro de la corrida ──
  await registrarCorrida(db, resumen, ahora)
  logger.info('obligación: ' + resumenLegibleObligacion(resumen), {
    avisos_de_radar_caido: avisadosRadar,
  })
  if (resumen.canal_roto > 0 || resumen.roles_faltantes.length > 0) {
    logger.warn('obligación: CANAL CON PROBLEMAS', {
      roles_faltantes: resumen.roles_faltantes,
      procesos_sin_destinatario: resumen.canal_roto,
    })
  }
}

/**
 * Toca la campana si el radar dejó una corrida abierta.
 *
 * Lee `configuracion/radar_secop` —SOLO lectura: la ruta no está en la lista
 * blanca de escritura y `refEscritura` la rechazaría— y, si hay una corrida
 * sin cerrar, escribe un aviso por destinatario con id determinístico: mientras
 * el radar no cierre, cada día hábil reescribe el MISMO documento en vez de
 * acumular avisos. Devuelve cuántos escribió.
 *
 * El aviso del Radar en pantalla es inmediato; este llega el siguiente día
 * hábil, porque la obligación corre L–V y el radar corre todos los días. Está
 * dicho en `obligacionCierre.ts`, donde vive el texto.
 */
async function avisarSiElRadarSeQuedoAMitad(
  db: Firestore, usuarios: readonly UsuarioParaAviso[], hoyIso: string, ahora: Timestamp,
): Promise<number> {
  try {
    const snap = await refLectura(db, RUTA_ESTADO_RADAR_LEIDO).get()
    const d = snap.exists ? (snap.data() as Record<string, unknown>) : null
    const enCurso = (d?.en_curso ?? null) as Record<string, unknown> | null
    const ult = (d?.ultima_corrida ?? null) as Record<string, unknown> | null
    const radar: RadarParaAviso = {
      iniciada_en: typeof enCurso?.iniciada_en === 'string' ? enCurso.iniciada_en : null,
      tramo: typeof enCurso?.tramo === 'string' ? enCurso.tramo : null,
      ultima_completa: typeof ult?.ejecutada_en === 'string' ? ult.ejecutada_en : null,
    }
    if (!hayQueAvisarDelRadar(radar)) return 0

    const dest = resolverDestinatarios(usuarios, ROLES_AVISO_RADAR)
    if (dest.canal_roto) {
      logger.warn('obligación: radar caído y SIN destinatarios', { radar })
      return 0
    }
    const lote = db.batch()
    for (const uid of dest.uids) {
      lote.set(
        refEscritura(db, rutaNotificacion(idAvisoRadar(radar.iniciada_en as string, uid))),
        { ...construirAvisoRadar(uid, radar, hoyIso), fecha: ahora },
      )
    }
    await lote.commit()
    logger.error('obligación: EL RADAR NO TERMINÓ SU CORRIDA', {
      iniciada_en: radar.iniciada_en, tramo: radar.tramo,
      ultima_completa: radar.ultima_completa, avisados: dest.uids.length,
    })
    return dest.uids.length
  } catch (e) {
    // La campana del radar jamás le cuesta su aviso a un proceso que cierra.
    logger.error('obligación: falló el aviso de radar caído', { error: String(e) })
    return 0
  }
}

/**
 * «Ya se publicó»: lo que se prometió en pantalla a quien esperaba el proceso.
 *
 * `create` y no `set`: la ventana de aviso es de varios días y reescribir
 * volvería a marcar como no leído lo que ya se leyó.
 */
async function avisarLosRecienPublicados(
  db: Firestore, procesos: readonly ProcesoParaAviso[],
  usuarios: readonly UsuarioParaAviso[], hoyIso: string, ahora: Timestamp,
): Promise<void> {
  const nuevos = procesos.filter((p) =>
    recienPublicado(p.publicado_en_secop_el, hoyIso, DIAS_PARA_AVISAR_PUBLICADO))
  if (nuevos.length === 0) return
  for (const p of nuevos) {
    for (const uid of destinatariosDelProceso(usuarios, p, 'T3').uids) {
      try {
        await refEscritura(db, rutaNotificacion(idAvisoPublicado(p.id, uid)))
          .create({ ...construirAvisoPublicado(uid, p, hoyIso), fecha: ahora })
      } catch (e) {
        // 6 = ALREADY_EXISTS: ya se avisó otro día.
        if ((e as { code?: number }).code !== 6) {
          logger.error('obligación: falló el aviso de publicado', { id: p.id, error: String(e) })
        }
      }
    }
  }
}

/**
 * Los procesos en estado vigilado.
 *
 * Consulta de IGUALDAD sobre un campo simple (`estado in [...]`, 4 valores,
 * muy por debajo del tope de 30 del operador `in`): Firestore la sirve con su
 * índice automático. **La fecha de cierre NO entra en la consulta** — eso
 * exigiría un índice compuesto, y la regla de la casa es evitarlos: se filtra
 * en memoria, que además es donde vive el criterio de días hábiles.
 */
async function leerVigiladas(
  db: Firestore, hoyIso: string,
): Promise<ProcesoParaAviso[]> {
  const snap = await consultaLectura(db, COL_LICITACIONES_OBL)
    .where('estado', 'in', ESTADOS_VIGILADOS).get()
  // Lo anterior al panel y lo marcado como prueba no sale en ninguna pestaña:
  // tampoco avisa.
  return snap.docs
    .filter((d) => d.get('migrado') !== true && d.get('de_prueba') !== true)
    .map((d) => proyectarProceso(d.id, d.data() as Record<string, unknown>, hoyIso))
}

/**
 * Los roles que se consultan: los destinatarios de los plazos y los que ven el
 * módulo, porque a cualquiera de esos se le puede asignar un proceso.
 */
const ROLES_LEIDOS = [...new Set([...ROLES_DESTINATARIOS, ...ROLES_VE_LICITACIONES])]

/**
 * Las personas que tienen alguno de los roles destinatarios.
 *
 * Igual que arriba: `rol in [...]` (3 valores) por índice automático, y el
 * filtro de `estado == 'activo'` en memoria para no pedir índice compuesto.
 * **`proyectarUsuario` descarta todo lo demás del documento**: de `users` solo
 * sobreviven `uid`, `rol` y `estado`, y de esos tres solo los dos primeros
 * llegan a escribirse.
 */
async function leerDestinatarios(db: Firestore): Promise<UsuarioParaAviso[]> {
  const snap = await consultaLectura(db, COL_USERS_OBL)
    .where('rol', 'in', ROLES_LEIDOS).get()
  return snap.docs.map((d) => proyectarUsuario(d.id, d.data() as Record<string, unknown>))
}

/**
 * UN aviso por persona y día. `create` y no `set`: una segunda corrida del mismo
 * día no lo reescribe, que lo volvería a marcar sin leer y le quitaría el
 * renglón de lo que venció.
 */
async function escribirResumenes(
  db: Firestore, resumenes: readonly AvisoResumen[], hoyIso: string, ahora: Timestamp,
): Promise<void> {
  for (const r of resumenes) {
    try {
      await refEscritura(db, rutaNotificacion(idResumen(hoyIso, r.user_id)))
        .create({ ...r, fecha: ahora })
    } catch (e) {
      // 6 = ALREADY_EXISTS: hoy ya se le escribió.
      if ((e as { code?: number }).code !== 6) throw e
    }
  }
}

/** Escribe las proyecciones por lotes. */
async function escribirPorLotes(
  db: Firestore, grupos: readonly EscrituraDeProceso[], ahora: Timestamp,
): Promise<void> {
  for (const parte of trozos(grupos, LOTE_ESCRITURA)) {
    const lote = db.batch()
    for (const g of parte) {
      lote.set(
        refEscritura(db, rutaAvisoLicitacion(g.licitacion_id)),
        { ...g.proyeccion, actualizado_en: ahora },
        { merge: false },
      )
    }
    await lote.commit()
  }
}

/**
 * El registro de la corrida, en `configuracion/obligacion_cierre`.
 *
 * Mismo patrón que `configuracion/radar_secop`: lo escribe solo esta función
 * con Admin SDK y el panel lo lee por el match genérico de `configuracion`.
 * Consecuencia práctica: **no hace falta regla nueva para esto** — la única
 * regla nueva del punto 6 es la de `avisos_licitacion`.
 */
async function registrarCorrida(
  db: Firestore, resumen: ResumenObligacion, ahora: Timestamp,
): Promise<void> {
  const snap = await refLectura(db, RUTA_ESTADO_OBLIGACION).get()
  const previo = (snap.exists ? snap.data() : {}) as Record<string, unknown>
  const historial = Array.isArray(previo.historial) ? previo.historial : []

  // `refEscritura` en la MISMA sentencia que el `.set`: su test exige que toda
  // escritura nombre el validador ahí mismo, no en una variable aparte.
  await refEscritura(db, RUTA_ESTADO_OBLIGACION).set({
    ultima_corrida: ahora,
    ultimo_resumen: resumen,
    ultima_frase: resumenLegibleObligacion(resumen),
    historial: [resumen, ...historial].slice(0, TOPE_HISTORIAL),
    cuenta_servicio: CUENTA_SERVICIO_OBLIGACION,
  }, { merge: false })
}

/** Opciones de la corrida. La cuenta de servicio es PROPIA, no la del radar. */
const OPCIONES_OBLIGACION = {
  serviceAccount: CUENTA_SERVICIO_OBLIGACION,
  timeZone: 'America/Bogota',
  timeoutSeconds: 540,
  memory: '512MiB' as const,
  retryCount: 0,
}

/**
 * 07:00 L–V (Bogotá) — SU PROPIO schedule, independiente del radar.
 *
 * Las 07:00 y no las 06:30 para que en un día normal corra DESPUÉS de la
 * ingesta del radar y vea los procesos recién detectados. Pero es una
 * conveniencia, no una dependencia: **si el radar no corre, esta función corre
 * igual** y avisa de los plazos de lo que ya está en la colección. Eso es
 * justamente el cambio que pidió Giovanny sobre el diseño.
 *
 * Cloud Scheduler crea el job
 * `firebase-schedule-avisarCierreLicitaciones-us-central1`. Re-corrida a mano:
 * consola de GCP → Cloud Scheduler → «Forzar ejecución». Es seguro: los ids de
 * los avisos son determinísticos por día y nivel, así que una segunda corrida
 * del mismo día no duplica nada.
 */
export const avisarCierreLicitaciones = onSchedule(
  { ...OPCIONES_OBLIGACION, schedule: '0 7 * * 1-5' },
  corridaDeLaObligacion,
)
