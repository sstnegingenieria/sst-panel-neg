/**
 * El cronograma de SECOP II que SÍ está en datos abiertos — dataset
 * `f3ev-294c`, «SECOPII - Fechas Cronograma».
 *
 * De acá sale la FECHA LÍMITE DE MANIFESTACIÓN DE INTERÉS, que hasta ahora se
 * copiaba a mano del portal proceso por proceso. En menor cuantía esa fecha es
 * la que manda: vencida sin haber manifestado, el proceso no se puede
 * presentar aunque el cierre esté a dos semanas.
 *
 * MÓDULO PURO, igual que `secopConsulta.ts`: construye la consulta y mapea la
 * respuesta. No hace la petición y no toca el SDK de Firestore.
 *
 * ── LO QUE SE MIDIÓ ANTES DE ESCRIBIR ESTO (27-dic-2026) ────────────────────
 *
 *  · ⚠ LAS HORAS DE ESTE DATASET VIENEN EN **UTC**, Y LAS DE `p6dx-8zbt` NO.
 *    Es el hallazgo del bloque y la trampa más cara que tiene este archivo.
 *    `secopMapeo.ts` interpreta las fechas flotantes de `p6dx` como hora civil
 *    de Colombia y les SUMA 5 horas para volverlas instante
 *    (`fechaSecopAIso`, trampa 7). Acá eso sería un error: el valor ya ES el
 *    instante.
 *    MEDIDO sobre 900 procesos de menor cuantía publicados en diciembre de
 *    2026, comparando `presentaci_n_de_ofertas` de este dataset contra
 *    `fecha_de_recepcion_de` de `p6dx` leídos con el mismo reloj:
 *    **899 de 900 dieron exactamente +5 h** (el que sobra, +77 h, es un
 *    cronograma que la entidad movió de verdad, no un desfase de zona).
 *    Verificado además contra el portal en tres procesos: Cogua SAMC-022-2026
 *    marca `2027-01-06 22:00` y el portal dice 5:00 p. m. del 6 de enero.
 *    Por eso `fechaCronogramaAIso` parsea con `Z` y NO usa
 *    `OFFSET_COLOMBIA_HORAS`. Reutilizar `fechaSecopAIso` acá correría CADA
 *    plazo de manifestación 5 horas hacia adelante — y un plazo que se cree
 *    vigente cinco horas de más es exactamente una propuesta que no se
 *    alcanza a radicar.
 *
 *  · `plazo_para_manifestaci_n_1` **NO ES UN RESPALDO** de
 *    `plazo_para_manifestaci_n`. Su rótulo oficial en el dataset es «Plazo
 *    manifestacion interes para limitar convocatoria»: es el plazo para pedir
 *    que la convocatoria se limite a Mipymes, otra cosa y en otra fecha.
 *    MEDIDO: en todas las filas donde existen las dos, `_1` cae ANTES que
 *    `plazo_para_manifestaci_n` (días antes, no horas). Si fuera un alias
 *    traería el mismo valor.
 *    Usarlo como respaldo escribiría en la bandeja una fecha que no es la que
 *    gobierna, y encima más temprana: procesos vivos mandados a «Se
 *    vencieron». NO SE USA. Se deja nombrado acá para que nadie lo «arregle»
 *    agregándolo.
 *
 *  · COBERTURA, medida sobre los 1.661 procesos distintos de menor cuantía
 *    publicados entre el 1 y el 22 de diciembre de 2026: **1.661 traen
 *    `plazo_para_manifestaci_n`. Ninguno sin dato.** Sobre el dataset
 *    completo la columna está llena en el 93,9 % de las 210.250 filas de la
 *    modalidad.
 *
 *  · OTRAS FECHAS DEL DATASET, por si alguna sirve después (completitud sobre
 *    las mismas 210.250 filas): presentación de ofertas 93,9 %, observaciones
 *    al pliego 93,9 %, apertura de ofertas 93,9 %, informe de evaluación
 *    94,0 %, acto de adjudicación 94,0 %, plazo máximo de adendas 93,9 %,
 *    **sorteo 46,0 %** (solo lo traen los que de verdad sortean), limitar a
 *    Mipymes 69,0 %. Dos columnas que sonaban útiles están VACÍAS en toda la
 *    modalidad: `t_rmino_para_valorar_las` y `plazo_para_solicitar` (0 %).
 *    No se encontró ninguna columna de visita al sitio entre las 62.
 */

/** Dataset: SECOP II — Fechas Cronograma, en datos.gov.co. */
export const DATASET_CRONOGRAMA = 'f3ev-294c'
export const ENDPOINT_CRONOGRAMA =
  `https://www.datos.gov.co/resource/${DATASET_CRONOGRAMA}.json`

/**
 * La columna del plazo de manifestación de interés. La que gobierna en menor
 * cuantía.
 */
export const CAMPO_MANIFESTACION = 'plazo_para_manifestaci_n'

/** La del sorteo de consolidación, cuando lo hay (46 % de las filas). */
export const CAMPO_SORTEO = 'realizaci_n_del_sorteo'

/**
 * La columna que NO se usa, nombrada para que no la agreguen por error. Ver el
 * encabezado: es el plazo para pedir limitación a Mipymes, no un respaldo.
 */
export const CAMPO_QUE_NO_ES_RESPALDO = 'plazo_para_manifestaci_n_1'

/** Lo que se pide. Solo lo que se usa: la respuesta se paga por columna. */
export const COLUMNAS_CRONOGRAMA = [
  'id_del_proceso',
  CAMPO_MANIFESTACION,
  CAMPO_SORTEO,
] as const

/**
 * Cuántos `id_del_proceso` caben en un `in(...)` por consulta.
 *
 * 100 está medido y anda; el límite real de Socrata para el largo de la URL no
 * está documentado, así que se queda corto a propósito. La corrida pagina.
 */
export const IDS_POR_CONSULTA_CRONOGRAMA = 100

/** `'YYYY-MM-DD HH:mm:ss.fffffff'` o con `T`, tal como llega el dataset. */
const FORMA_FECHA =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d+))?)?$/

/**
 * Fecha del cronograma al instante ISO. **Parsea como UTC**, sin aplicar el
 * desfase de Colombia — ver el hallazgo del encabezado.
 *
 * `null` si falta o no tiene la forma esperada: NUNCA lanza y nunca inventa un
 * instante a partir de algo que no se entendió. Se verifica el viaje de ida y
 * vuelta de la fecha civil para que un 31 de febrero no se desborde en
 * silencio al mes siguiente (misma guarda que `fechaSecopAIso`).
 */
export function fechaCronogramaAIso(valor: unknown): string | null {
  if (typeof valor !== 'string') return null
  const s = valor.trim()
  if (s === '') return null
  const m = FORMA_FECHA.exec(s)
  if (!m) return null
  const [a, mes, dia] = [+m[1], +m[2], +m[3]]
  const [hh, mm, ss] = [+(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)]
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null
  if (hh > 23 || mm > 59 || ss > 59) return null
  if (a < 1990 || a > 2099) return null
  const civil = new Date(Date.UTC(a, mes - 1, dia))
  if (civil.getUTCFullYear() !== a || civil.getUTCMonth() !== mes - 1
      || civil.getUTCDate() !== dia) return null
  // Sin `- OFFSET_COLOMBIA_HORAS`: el valor YA es UTC.
  const d = new Date(Date.UTC(a, mes - 1, dia, hh, mm, ss))
  if (Number.isNaN(d.getTime())) return null
  return d.toISOString()
}

/** Lo que este dataset sabe de un proceso. */
export interface CronogramaAbierto {
  /** Plazo de manifestación de interés, ISO con zona. */
  manifestacion: string | null
  /** Realización del sorteo, ISO con zona. */
  sorteo: string | null
  /**
   * `true` si las filas del proceso se contradicen entre sí. Cuando pasa NO se
   * escribe fecha: se deja que la bandeja siga pidiendo verificar en SECOP.
   * Entre una fecha dudosa y ninguna, ninguna — una fecha dudosa se parece
   * demasiado a una buena.
   */
  en_conflicto: boolean
}

export interface FilaCronograma {
  id_del_proceso?: unknown
  [campo: string]: unknown
}

/** Parámetros de una página: los ids que se preguntan, nada más. */
export function paramsCronograma(ids: readonly string[]): URLSearchParams {
  const p = new URLSearchParams()
  p.set('$select', COLUMNAS_CRONOGRAMA.join(','))
  const lista = ids.map(id => `'${id.replace(/'/g, "''")}'`).join(',')
  p.set('$where', `id_del_proceso in(${lista})`)
  p.set('$limit', String(IDS_POR_CONSULTA_CRONOGRAMA * 20))
  return p
}

export function urlCronograma(ids: readonly string[]): string {
  return `${ENDPOINT_CRONOGRAMA}?${paramsCronograma(ids).toString()}`
}

/** De dónde salió la fecha que hoy tiene el documento. */
export type FuenteManifestacion = 'portal' | 'dato_abierto' | null

export interface DecisionManifestacion {
  /** Si la corrida puede escribir `cronograma.manifestacion`. */
  escribir: boolean
  /** Por qué, para el reporte de la corrida. */
  razon:
    | 'la_escribio_una_persona'
    | 'procedencia_desconocida'
    | 'el_dato_abierto_se_contradice'
    | 'el_dato_abierto_no_la_trae'
    | 'se_llena'
    | 'se_refresca'
}

/**
 * ¿Puede la corrida escribir la fecha de manifestación?
 *
 * **Una fecha escrita por una persona no se pisa nunca.** Es la regla dura del
 * bloque y no admite excepción «porque el dato abierto está más fresco»: quien
 * la leyó del portal vio el cronograma real, con sus adendas, y el dato abierto
 * es una copia que puede ir atrasada. Cuando las dos existen y difieren, las
 * dos se muestran (`cronograma_abierto` vive aparte) y decide la persona.
 *
 * Una fecha SIN procedencia registrada se trata como escrita por una persona.
 * Es el caso de los documentos anteriores a `manifestacion_registro`: lo único
 * que podía haberla puesto era alguien a mano, porque hasta hoy el radar no
 * sabía traerla. Ante la duda, no se pisa.
 */
export function decidirManifestacion(entrada: {
  /** Lo que trae el dato abierto. */
  abierta: string | null
  /** Las filas del dato abierto se contradicen. */
  en_conflicto: boolean
  /** Si el documento ya tiene fecha en `cronograma.manifestacion`. */
  tiene_fecha: boolean
  /** La procedencia registrada de esa fecha. */
  fuente: FuenteManifestacion
}): DecisionManifestacion {
  const { abierta, en_conflicto, tiene_fecha, fuente } = entrada
  if (fuente === 'portal') {
    return { escribir: false, razon: 'la_escribio_una_persona' }
  }
  if (tiene_fecha && fuente === null) {
    return { escribir: false, razon: 'procedencia_desconocida' }
  }
  if (en_conflicto) {
    return { escribir: false, razon: 'el_dato_abierto_se_contradice' }
  }
  if (abierta === null) {
    return { escribir: false, razon: 'el_dato_abierto_no_la_trae' }
  }
  return { escribir: true, razon: tiene_fecha ? 'se_refresca' : 'se_llena' }
}

/**
 * Estados en los que todavía falta manifestar interés. Pasado eso la fecha
 * límite ya no decide nada: o se manifestó, o el proceso se cerró.
 */
export const ESTADOS_ANTES_DE_MANIFESTAR: readonly string[] = [
  'detectada', 'en_evaluacion', 'en_preparacion',
]

/** La modalidad en la que la manifestación gobierna. */
export const MODALIDAD_CON_MANIFESTACION = 'menor_cuantia'

/** Lo que la corrida sabe de un documento antes de preguntar por su cronograma. */
export interface EntradaManifestacion {
  doc_id: string
  /** `id_del_proceso` de SECOP: por este se pregunta. */
  id_secop: string
  modalidad: string
  /** El estado actual, o `null` si el documento está naciendo en esta corrida. */
  estado: string | null
  /** Si ya tiene fecha en `cronograma.manifestacion`. */
  tiene_fecha: boolean
  fuente: FuenteManifestacion
}

/**
 * A quién se le pregunta el cronograma.
 *
 * Menor cuantía, y que todavía falte manifestar. Los que nacen en esta corrida
 * entran siempre (`estado: null`): justamente de ellos es de quien menos se
 * sabe. Se devuelven sin repetir, porque dos documentos pueden compartir
 * `id_secop` entre fases.
 *
 * Preguntar por los demás no está mal, está de más: son miles de ids por
 * corrida y la respuesta no cambiaría ninguna decisión.
 */
export function idsParaConsultar(
  entradas: readonly EntradaManifestacion[],
): string[] {
  const ids = new Set<string>()
  for (const e of entradas) {
    if (e.modalidad !== MODALIDAD_CON_MANIFESTACION) continue
    if (e.estado !== null && !ESTADOS_ANTES_DE_MANIFESTAR.includes(e.estado)) continue
    const id = e.id_secop.trim()
    if (id !== '') ids.add(id)
  }
  return [...ids]
}

export interface EscrituraManifestacion {
  doc_id: string
  /** Lo que el dato abierto dijo. Se guarda SIEMPRE que haya respuesta. */
  abierto: CronogramaAbierto
  /**
   * La fecha a escribir en `cronograma.manifestacion`, o `null` si no se
   * escribe (ver `decidirManifestacion`).
   */
  manifestacion: string | null
  razon: DecisionManifestacion['razon']
}

export interface ResumenManifestaciones {
  consultados: number
  /** Procesos por los que se preguntó y el dataset no conocía. */
  sin_respuesta: number
  se_llenaron: number
  se_refrescaron: number
  respetadas_de_persona: number
  en_conflicto: number
  sin_fecha_en_la_fuente: number
}

/**
 * Qué se escribe en cada documento, dado lo que respondió el dataset.
 *
 * `cronograma_abierto` se guarda siempre que haya respuesta —aunque no se
 * escriba la fecha que gobierna—, porque es lo que sostiene la leyenda «Según
 * dato abierto del …» y lo que permite mostrar las dos fechas cuando no
 * coinciden.
 */
export function planearManifestaciones(
  entradas: readonly EntradaManifestacion[],
  cronogramas: ReadonlyMap<string, CronogramaAbierto>,
): { escrituras: EscrituraManifestacion[]; resumen: ResumenManifestaciones } {
  const resumen: ResumenManifestaciones = {
    consultados: 0, sin_respuesta: 0, se_llenaron: 0, se_refrescaron: 0,
    respetadas_de_persona: 0, en_conflicto: 0, sin_fecha_en_la_fuente: 0,
  }
  const escrituras: EscrituraManifestacion[] = []
  for (const e of entradas) {
    if (e.modalidad !== MODALIDAD_CON_MANIFESTACION) continue
    if (e.estado !== null && !ESTADOS_ANTES_DE_MANIFESTAR.includes(e.estado)) continue
    resumen.consultados++
    const abierto = cronogramas.get(e.id_secop.trim())
    if (abierto === undefined) { resumen.sin_respuesta++; continue }
    const d = decidirManifestacion({
      abierta: abierto.manifestacion,
      en_conflicto: abierto.en_conflicto,
      tiene_fecha: e.tiene_fecha,
      fuente: e.fuente,
    })
    if (d.razon === 'se_llena') resumen.se_llenaron++
    if (d.razon === 'se_refresca') resumen.se_refrescaron++
    if (d.razon === 'la_escribio_una_persona' || d.razon === 'procedencia_desconocida') {
      resumen.respetadas_de_persona++
    }
    if (d.razon === 'el_dato_abierto_se_contradice') resumen.en_conflicto++
    if (d.razon === 'el_dato_abierto_no_la_trae') resumen.sin_fecha_en_la_fuente++
    escrituras.push({
      doc_id: e.doc_id,
      abierto,
      manifestacion: d.escribir ? abierto.manifestacion : null,
      razon: d.razon,
    })
  }
  return { escrituras, resumen }
}

/**
 * ¿Este proceso nace con la manifestación ya vencida?
 *
 * Regla de Giovanny del 5-dic: lo que llega sin nada que hacer NO se crea,
 * pero se CUENTA. Un proceso cuya manifestación venció antes de que lo
 * viéramos no es trabajable, y meterlo a la bandeja es ruido; no contarlo
 * sería peor, porque entonces nadie sabría cuánto está llegando tarde.
 *
 * El día del límite todavía cuenta como vivo: se compara por día, igual que
 * `naceVencido`.
 */
export function naceConManifestacionVencida(
  manifestacionIso: string | null, hoyIso: string,
): boolean {
  if (manifestacionIso === null) return false
  return manifestacionIso.slice(0, 10) < hoyIso.slice(0, 10)
}

/** Parte una lista de ids en lotes del tamaño que admite una consulta. */
export function lotesDeIds(
  ids: readonly string[], tamano = IDS_POR_CONSULTA_CRONOGRAMA,
): string[][] {
  const salida: string[][] = []
  for (let i = 0; i < ids.length; i += tamano) salida.push([...ids.slice(i, i + tamano)])
  return salida
}

/**
 * Agrupa las filas por proceso.
 *
 * Un proceso puede traer varias filas (el dataset tiene una por fase, igual
 * que `p6dx`). Si todas las que traen dato dicen lo mismo, ese es el dato. Si
 * se contradicen, `en_conflicto` y SIN fecha: no hay columna que diga cuál
 * fila es la vigente, y elegir una al azar sería inventar. Quedarse corto se
 * nota (la bandeja pide verificar); elegir mal, no.
 */
export function mapearCronogramaAbierto(
  filas: readonly FilaCronograma[],
): Map<string, CronogramaAbierto> {
  const crudo = new Map<string, { manifestacion: Set<string>; sorteo: Set<string> }>()
  for (const fila of filas) {
    const id = typeof fila.id_del_proceso === 'string' ? fila.id_del_proceso.trim() : ''
    if (id === '') continue
    if (!crudo.has(id)) crudo.set(id, { manifestacion: new Set(), sorteo: new Set() })
    const acc = crudo.get(id)!
    const man = fechaCronogramaAIso(fila[CAMPO_MANIFESTACION])
    if (man !== null) acc.manifestacion.add(man)
    const sor = fechaCronogramaAIso(fila[CAMPO_SORTEO])
    if (sor !== null) acc.sorteo.add(sor)
  }
  const salida = new Map<string, CronogramaAbierto>()
  for (const [id, acc] of crudo) {
    const conflicto = acc.manifestacion.size > 1
    salida.set(id, {
      manifestacion: conflicto || acc.manifestacion.size === 0
        ? null
        : [...acc.manifestacion][0],
      sorteo: acc.sorteo.size === 1 ? [...acc.sorteo][0] : null,
      en_conflicto: conflicto,
    })
  }
  return salida
}
