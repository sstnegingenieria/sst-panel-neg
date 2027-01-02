/**
 * LA CORRIDA DEL RADAR — capa pura de B.2 (la tarea programada).
 *
 * Acá vive todo lo que la tarea programada DECIDE, sin red, sin Firestore y
 * sin reloj propio: la guarda de volumen, la re-escritura idempotente sobre un
 * documento que ya existe, y el registro de la corrida.
 *
 * Lo que NO vive acá: traer las páginas y escribir en Firestore. Eso es de la
 * Cloud Function, y es deliberado — las tres decisiones de abajo son las que
 * pueden hacer daño, así que se prueban con tests y no con un deploy.
 *
 * ── LAS TRES DECISIONES ─────────────────────────────────────────────────────
 *
 *  1. GUARDA DE VOLUMEN. La primera corrida no tiene marca, así que su ventana
 *     es TODO el histórico: 27.214 procesos reconocidos por código solo en el
 *     territorio. Volcarlos sobre la bandeja de Karen no es un radar, es un
 *     vertedero. `evaluarVolumen` aborta por encima del tope y dice qué hacer;
 *     el primer barrido se hace a propósito, acotado y con la ventana escrita.
 *
 *  2. RE-ESCRITURA IDEMPOTENTE. El solape de la ventana (14 días) existe porque SECOP
 *     COMPLETA los datos después de publicarlos: el mismo proceso se vuelve a
 *     leer varias veces, y la segunda lectura no puede pisar el trabajo
 *     humano. `patchRadarSobreExistente` solo refresca lo DESCRIPTIVO y jamás
 *     toca el estado, el consecutivo, el semáforo, el override ni la oferta de
 *     NEG. La partición está verificada EN TIEMPO DE COMPILACIÓN: cada campo
 *     del documento es refrescable o protegido, y uno nuevo sin clasificar no
 *     compila.
 *
 *  3. REGISTRO DE LA CORRIDA. Sin el agregado, una corrida que no trajo nada y
 *     una corrida que se cayó a la mitad se ven igual. El resumen lo construye
 *     `construirResumenCorrida` (en `secopMapeo.ts`) y acá se le pega el
 *     resultado de la escritura: creados, refrescados, sin cambio.
 */
import {
  type LicitacionDetectada, type ReporteIngestaSecop, type ResumenCorridaRadar,
} from './secopMapeo'
// El piso vive junto a las listas de zonas, no en el mapeo: el piso y la zona
// son la misma decisión (ver el bloque mudado en `secopMapeo.ts`).
import { bajoElPisoDeZona, valorPorConfirmar, zonaDe, pisoDeZona } from './semaforo'
// El NTC se saca de la URL con el MISMO lector que usa la puerta. Importarlo
// desde allá y no copiarlo acá es a propósito: dos parsers de la misma URL se
// desincronizan el día que SECOP cambie un parámetro, y el radar se quedaría
// adoptando con una regla vieja. Es la única dependencia del radar hacia la
// puerta, y va en este sentido porque el formato es de SECOP, no del botón.
import { noticeUidDeUrl, claveEntidadReferencia } from './puertaLote'
// La regla de republicados es la MISMA que usa el botón. Vive aparte para que
// no haya dos criterios de «esto ya está» que puedan divergir.
import { indiceRepublicacion, resolverRepublicacion, diaEnPalabras } from './republicados'
import { sinConfirmarEnSecop, tieneEnlaceDirecto, yaSePublico } from './publicacionSecop'
import { fmtMoney } from './formato'
import {
  SENAL_LABEL, esLicitacionActiva, ESTADOS_QUE_AVISAN, ESTADOS_FUENTE_DETENIDOS,
} from '../../types/sigp/licitacion'
import type {
  MotivoDescarte, AvisoFuente, EstadoFuenteSecop,
} from '../../types/sigp/licitacion'
import type {
  CronogramaLicitacion, EstadoLicitacion, Licitacion, SenalClasificacion,
} from '../../types/sigp/licitacion'
import type { VentanaIngesta } from './secopConsulta'
import { diaEnBogota, nacioVencidaEntreDias } from './calendarioColombia'
import type { TramoCorrida, DocumentoSaltado, CorridaEnCurso } from './saludRadar'

// ── 1. Guarda de volumen ─────────────────────────────────────────────────────

export const GUARDA_VOLUMEN = {
  /**
   * Tope de documentos que una corrida automática puede crear. Calibrado
   * contra lo medido: el territorio produce ~12,7 procesos reconocidos por
   * día hábil y el léxico marca ~11 probables por día. Con DOS corridas
   * diarias (06:30 y 14:00) cada una mueve menos todavía — la de la tarde
   * suele crear casi nada, porque lo de la mañana ya está escrito y el
   * compare-before-write no reescribe lo que no cambió. Doscientos deja
   * margen para un lunes con fin de semana acumulado y para el solape, y
   * sigue siendo una bandeja que una persona puede mirar.
   */
  MAX_CREADOS_POR_CORRIDA: 200,
  /**
   * Tope del PRIMER barrido, cuando no hay marca. Más bajo a propósito: la
   * primera corrida es la única que puede traer años de historia.
   */
  MAX_CREADOS_PRIMERA_CORRIDA: 50,
  /**
   * Días de ventana que una corrida automática puede abarcar. Más que esto
   * es un barrido histórico, y un barrido histórico se hace a mano.
   */
  MAX_DIAS_VENTANA: 120,
} as const

export interface VeredictoVolumen {
  procede: boolean
  /** Cuántos documentos NUEVOS crearía la corrida. */
  crearia: number
  /** Se consultó la API: `crearia` y `tope` son datos reales. */
  consultada: true
  tope: number
  /** Días que abarca la ventana, o `null` si es un barrido completo. */
  dias_ventana: number | null
  motivo: string | null
  /** Qué hacer si no procede. En texto, para que quede en el registro. */
  sugerencia: string | null
}

const DIA_MS = 86_400_000

/** Días que abarca la ventana; `null` si no tiene inicio (barrido completo). */
export function diasDeVentana(v: Pick<VentanaIngesta, 'desde' | 'hasta'>): number | null {
  if (!v.desde) return null
  const d = new Date(v.desde).getTime()
  const h = v.hasta ? new Date(v.hasta).getTime() : Date.now()
  if (Number.isNaN(d) || Number.isNaN(h)) return null
  return Math.max(0, Math.round((h - d) / DIA_MS))
}

/**
 * VEREDICTO DE LA VENTANA — lo único que se puede saber ANTES de pedir nada.
 *
 * ── POR QUÉ EXISTE SEPARADO (11-nov-2026) ───────────────────────────────────
 * La guarda de volumen vivía COMPLETA aguas abajo de la cosecha: se evaluaba
 * después de contar y traer las filas. Con `desde: null` eso son **319.531
 * filas medidas contra la API real**, en páginas de 50.000, dentro de una
 * función de 512 MiB: la corrida muere por memoria o por tiempo ANTES de poder
 * decir su propia razón, y lo único que queda es un error opaco en los logs.
 *
 * Una guarda que solo se evalúa después de traer 319.531 filas no es una
 * guarda: es una etiqueta. Explica lo que ya pasó en vez de impedirlo.
 *
 * Así que las reglas se parten por lo que cada una NECESITA:
 *  · Las de VENTANA (sin inicio, demasiado ancha) solo miran la ventana → se
 *    evalúan antes de la primera petición. Son estas.
 *  · La de VOLUMEN (demasiados documentos nuevos) necesita la clasificación →
 *    sigue aguas abajo, en `evaluarVolumen`, que DELEGA en esta para que la
 *    misma regla no tenga dos nacimientos.
 *
 * `consultada: false` no es decoración: es lo que impide leer mal el registro.
 * Un veredicto sin `crearia` dice "no se contó nada porque no se preguntó", y
 * no puede confundirse con "la API no trajo nada".
 */
export interface VeredictoVentana {
  procede: boolean
  dias_ventana: number | null
  motivo: string | null
  sugerencia: string | null
  /** No se consultó la API: no hay nada contado. */
  consultada: false
}

/**
 * ¿Vale la pena consultar siquiera? PURA, y sin red.
 *
 * `autorizado_manual` es la escotilla: un barrido histórico deliberado pasa
 * igual, pero tiene que decirlo. Nada de que el tope se evapore solo.
 */
export function evaluarVentana(
  ventana: Pick<VentanaIngesta, 'desde' | 'hasta'>,
  opciones?: { autorizado_manual?: boolean },
): VeredictoVentana {
  const dias_ventana = diasDeVentana(ventana)
  const base = { dias_ventana, consultada: false as const }

  if (opciones?.autorizado_manual) {
    return { ...base, procede: true, motivo: null, sugerencia: null }
  }
  if (dias_ventana === null) {
    return {
      ...base,
      procede: false,
      motivo: 'VENTANA SIN INICIO: la corrida abarcaría todo el histórico del dataset.',
      sugerencia: 'Primer arranque: correr con una ventana explícita (por ejemplo '
        + 'los últimos 14 días) y, si se quiere el histórico, hacerlo como barrido '
        + 'manual autorizado y acotado por tramos.',
    }
  }
  if (dias_ventana > GUARDA_VOLUMEN.MAX_DIAS_VENTANA) {
    return {
      ...base,
      procede: false,
      motivo: `VENTANA DEMASIADO ANCHA: ${dias_ventana} días (tope ${GUARDA_VOLUMEN.MAX_DIAS_VENTANA}).`,
      sugerencia: 'Una ventana así es un barrido histórico: va por tramos y con '
        + 'autorización, no en la corrida automática.',
    }
  }
  return { ...base, procede: true, motivo: null, sugerencia: null }
}

/**
 * ¿Puede esta corrida escribir, o hay que parar?
 *
 * `autorizado_manual` es la escotilla: un barrido histórico deliberado pasa
 * igual, pero tiene que decirlo. Nada de que el tope se evapore solo.
 */
export function evaluarVolumen(
  crearia: number,
  ventana: Pick<VentanaIngesta, 'desde' | 'hasta' | 'primera_corrida'>,
  opciones?: { autorizado_manual?: boolean },
): VeredictoVolumen {
  const tope = ventana.primera_corrida
    ? GUARDA_VOLUMEN.MAX_CREADOS_PRIMERA_CORRIDA
    : GUARDA_VOLUMEN.MAX_CREADOS_POR_CORRIDA

  // LAS REGLAS DE VENTANA NO SE REPITEN AQUÍ: se delegan. Son las mismas que
  // corren antes de la primera petición, y dos copias divergirían el día que
  // alguien toque una. Lo único propio de este evaluador es el tope de
  // documentos, que necesita la clasificación y por eso vive aguas abajo.
  const v = evaluarVentana(ventana, opciones)
  const dias_ventana = v.dias_ventana
  const base = { crearia, tope, dias_ventana, consultada: true as const }
  if (!v.procede) {
    return { ...base, procede: false, motivo: v.motivo, sugerencia: v.sugerencia }
  }
  if (opciones?.autorizado_manual) {
    return { ...base, procede: true, motivo: null, sugerencia: null }
  }
  if (crearia > tope) {
    return {
      ...base,
      procede: false,
      motivo: `DEMASIADOS DOCUMENTOS NUEVOS: ${crearia} (tope ${tope}`
        + `${ventana.primera_corrida ? ', primera corrida' : ''}).`,
      sugerencia: 'La bandeja no se llena de golpe: acotar la ventana y repetir, '
        + 'o autorizar el volcado a propósito.',
    }
  }
  return { ...base, procede: true, motivo: null, sugerencia: null }
}

// ── 2. Re-escritura idempotente ──────────────────────────────────────────────

/**
 * Campos que el radar PUEDE refrescar cuando vuelve a leer un proceso.
 *
 * Todos son descriptivos y vienen del origen: si SECOP corrige el presupuesto
 * o por fin le pone la categoría, queremos el dato nuevo. `categoria_unspsc`
 * es el caso central — es justamente para eso que existe el solape de la
 * ventana, y desde el 27-dic-2026 también la relectura por portafolio.
 */
export const CAMPOS_REFRESCABLES = [
  'objeto', 'url_proceso', 'entidad', 'categoria_unspsc',
  'presupuesto_oficial', 'lotes', 'cronograma', 'ofertas_recibidas',
  'ganador', 'oferta_ganador',
  // `estado_fuente` es REFRESCABLE y es el punto entero de que exista
  // (4-dic-2026): un proceso que la entidad canceló ayer tiene que dejar de
  // parecer vivo hoy. Va acá y no dentro de `radar` —que está protegido—
  // porque `radar` es historia del nacimiento y esto es estado.
  'estado_fuente',
  // La fase de la última lectura: de ella depende saber si ya recibe ofertas.
  'fase_actual',
] as const

/**
 * Campos que el radar NO TOCA nunca después del nacimiento.
 *
 * Son de las personas o de otros dueños:
 *  · `estado` y `motivo_descarte`: los mueve la máquina de estados.
 *  · `consecutivo`: inmutable por la invariante 7.
 *  · el bloque del semáforo: su dueño es `patchRecalcularSemaforo`, y la
 *    invariante 5 prohíbe que la versión del criterio se mueva de refilón.
 *  · `override_manual`: una decisión humana no se borra sola.
 *  · `oferta_neg` y `manifestaciones`: se capturan al presentar, a mano.
 *  · `capacidad_manual`, `responsable_uid`, `activa`, `migrado`, `creado_*`.
 *
 * `modalidad` está acá A PROPÓSITO aunque venga del origen: cambiarla sin
 * recalcular el semáforo dejaría un documento incoherente (verde con una
 * modalidad que debería ser roja), y recalcular el semáforo es un acto
 * explícito. Si el origen la cambia, se CUENTA como cambio material y lo
 * decide una persona.
 */
export const CAMPOS_PROTEGIDOS = [
  // `radar` es la PROCEDENCIA DEL NACIMIENTO: por qué el radar trajo este
  // proceso. Es historia, no estado — si se refrescara, la pregunta "¿alguno
  // de los que entraron por clase sin texto se trabajó?" dejaría de tener
  // respuesta, que es justamente para lo que existe el campo.
  'radar',
  'consecutivo', 'id_secop', 'origen', 'numero_proceso', 'modalidad',
  'semaforo', 'semaforo_motivos', 'semaforo_version', 'override_manual',
  'estado', 'motivo_descarte', 'oferta_neg', 'manifestaciones',
  'migrado', 'capacidad_manual', 'activa',
] as const

/**
 * ── TERCER GRUPO: LO QUE EL ORIGEN NO PRODUCE (27-dic-2026) ─────────────────
 *
 * Campos que VIVEN en el documento pero que el dato abierto no sabe: el cartel
 * de re-publicación, los avisos de la fuente y el día en que se vio el estado
 * de la fuente. Los escribe un camino propio del radar, uno por campo.
 *
 * Ni refrescables ni protegidos, y la diferencia importa: `nuevo` SIEMPRE los
 * trae en `undefined`, así que meterlos entre los protegidos haría que cada
 * refresco de cada documento que los tenga reportara un cambio material que no
 * existe — exactamente el defecto que se acaba de arreglar en el `cronograma`.
 * Acá no se comparan contra nada.
 */
export const CAMPOS_DEL_PANEL = [
  'republicacion', 'avisos_fuente', 'estado_fuente_visto_en', 'publicado_en_secop_el',
] as const

/**
 * Exhaustividad EN TIEMPO DE COMPILACIÓN: cada campo del documento del radar
 * es refrescable, protegido o del panel. Si mañana el documento gana un campo y
 * nadie dice en qué grupo va, este `const` no compila y el error lo NOMBRA.
 */
type CampoDoc = keyof LicitacionDetectada
type Clasificados = typeof CAMPOS_REFRESCABLES[number]
  | typeof CAMPOS_PROTEGIDOS[number] | typeof CAMPOS_DEL_PANEL[number]
type SinClasificar = Exclude<CampoDoc, Clasificados>
const _TODOS_LOS_CAMPOS: [SinClasificar] extends [never] ? true
  : ['campos del documento sin clasificar como refrescables o protegidos:', SinClasificar] = true
void _TODOS_LOS_CAMPOS

/**
 * Sub-campos que el ORIGEN NUNCA SABE y que llena una PERSONA. El refresco no
 * los puede pisar con el `null` que trae el mapeo.
 *
 * ── EL DEFECTO QUE ESTO EVITA ───────────────────────────────────
 * `cronograma` es REFRESCABLE, y con razón: la fecha de cierre se corrige en
 * el origen y el solape existe para eso. Pero de sus cinco fechas, el mapeo
 * solo conoce `publicacion` y `cierre`; las otras tres salen siempre en
 * `null`. Sin esta guarda, la primera corrida posterior a que Karen escribiera
 * la fecha de manifestación se la BORRABA — en silencio, y sin que nadie
 * pudiera notarlo hasta necesitarla.
 *
 * ── ACTUALIZACIÓN (27-dic-2026): el límite de manifestación SÍ existe ──────
 * Decía acá que no existe en datos abiertos (medido: 85,8 % de 10.421 procesos
 * sin él). Esa medición era sobre `p6dx-8zbt`, que efectivamente no lo trae;
 * el dataset que lo trae es `f3ev-294c`, y ahí está lleno en los 1.661
 * procesos de menor cuantía publicados del 1 al 22 de diciembre de 2026 (ver
 * `cronogramaAbierto.ts`).
 *
 * La regla de abajo NO cambia, y ahora importa más: lo que escribe una persona
 * es una lectura del portal —con sus adendas— y el dato abierto es una copia
 * que puede ir atrasada. Quién puede escribir qué lo decide
 * `decidirManifestacion`; acá solo se garantiza que el origen no VACÍE lo que
 * alguien llenó.
 *
 * La regla es asimétrica a propósito, y es la misma de `completarSiFalta`:
 * el origen puede LLENAR un hueco, nunca VACIAR lo que alguien lleno.
 */
export const SUBCAMPOS_DE_PERSONA: Record<string, readonly string[]> = {
  // `cierre` entró el 27-dic-2026, al ampliar el refresco a los procesos que
  // ya salieron de la ventana: sin él, una fila del origen SIN cierre —las hay,
  // y en los regímenes especiales son comunes— BORRABA el cierre que alguien
  // había leído del portal. Mover el cierre a otra fecha sigue permitido: eso
  // es justamente la adenda que el refresco viene a ver.
  cronograma: ['manifestacion', 'sorteo', 'adjudicacion', 'cierre'],
}

/**
 * El valor a escribir, con los sub-campos de persona preservados cuando el
 * origen los trae vacíos.
 */
export function preservandoLoDePersona(
  campo: string, antes: unknown, ahora: unknown,
): unknown {
  const propios = SUBCAMPOS_DE_PERSONA[campo]
  if (!propios) return ahora
  if (antes === null || typeof antes !== 'object' || Array.isArray(antes)) return ahora
  if (ahora === null || typeof ahora !== 'object' || Array.isArray(ahora)) return ahora
  const a = antes as Record<string, unknown>
  const b = { ...(ahora as Record<string, unknown>) }
  for (const k of propios) {
    const viejo = a[k]
    // Solo se preserva lo que TIENE valor. Si los dos están vacíos no hay nada
    // que preservar, y si el origen trajera algo (hoy no puede) ganaría él.
    if (viejo !== undefined && viejo !== null && (b[k] === undefined || b[k] === null)) {
      b[k] = viejo
    }
  }
  return b
}

export interface PatchRadar {
  /** Lo que se va a escribir. Nunca incluye un campo protegido. */
  patch: Partial<LicitacionDetectada>
  /** Qué cambió, por nombre de campo. Vacío = no se escribe nada. */
  cambios: string[]
  /**
   * Cambios en campos PROTEGIDOS que el origen trae distintos. No se
   * escriben: se cuentan. El caso típico es `modalidad`.
   */
  cambios_materiales: string[]
}

/**
 * Igualdad por VALOR, con las claves ordenadas en profundidad.
 *
 * `JSON.stringify` a secas depende del orden en que se construyó el objeto, y
 * eso ya mordió en este repositorio: comparar dos lecturas REST del mismo
 * documento daba FALSOS «distintos» (gotcha del PR #81). Acá volvió a morder
 * en cuanto `completarSiFalta` empezó a añadir claves al final: el mismo
 * contenido, otro orden, «cambio material».
 *
 * Dos objetos con el mismo contenido son el mismo dato. El orden de las claves
 * es un detalle de cómo se armó, no un hecho del proceso.
 */
function canonico(v: unknown): unknown {
  const ms = enMilisegundos(v)
  if (ms !== null) return ms
  if (Array.isArray(v)) return v.map(canonico)
  if (v !== null && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return Object.keys(o).sort().reduce<Record<string, unknown>>((acc, k) => {
      acc[k] = canonico(o[k])
      return acc
    }, {})
  }
  return v
}

/**
 * UNA FECHA ES UN INSTANTE, NO UNA ENVOLTURA (defecto hallado el 27-dic-2026).
 *
 * El documento GUARDADO trae el cronograma en `Timestamp`; el recién mapeado lo
 * trae en ISO, porque el mapeo es puro y no toca el SDK (la conversión la hace
 * `fechasATimestamp`, en el escritor). Comparar los dos tal cual daba SIEMPRE
 * «distinto»: un objeto `{_seconds, _nanoseconds}` contra una cadena. O sea que
 * `cronograma` salía como cambio en CADA refresco de CADA documento, y la
 * corrida reescribía cientos de documentos idénticos todos los días —el mismo
 * defecto que `SELLOS_DEL_ESCRITOR` vino a arreglar para `radar`, por otra vía.
 *
 * Acá se normaliza a milisegundos los dos lados antes de comparar. Reconoce las
 * tres formas que circulan: `Timestamp` del SDK (`toMillis`), su forma
 * serializada (`_seconds`/`seconds`) y el ISO del mapeo. Un texto cualquiera NO
 * entra: tiene que empezar por una fecha completa `AAAA-MM-DD`.
 */
export function enMilisegundos(v: unknown): number | null {
  if (typeof v === 'string') {
    if (!/^\d{4}-\d{2}-\d{2}([T ]|$)/.test(v)) return null
    const ms = Date.parse(v)
    return Number.isNaN(ms) ? null : ms
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  if (typeof o.toMillis === 'function') {
    const ms = (o as { toMillis(): unknown }).toMillis()
    return typeof ms === 'number' ? ms : null
  }
  const seg = o._seconds ?? o.seconds
  if (typeof seg !== 'number') return null
  const nano = o._nanoseconds ?? o.nanoseconds
  return seg * 1000 + Math.floor((typeof nano === 'number' ? nano : 0) / 1e6)
}

const igual = (a: unknown, b: unknown): boolean =>
  JSON.stringify(canonico(a ?? null)) === JSON.stringify(canonico(b ?? null))

/**
 * `radar.corrida` es un SELLO DEL ESCRITOR, no un hecho del proceso.
 *
 * El mapeo produce siempre `corrida: null` —lo dice el propio tipo: «lo sella
 * el escritor, no el mapeo»— y `sellarParaEscritura` le pone el id al crear.
 * Comparar el documento guardado (con sello) contra el recién mapeado (sin
 * sello) hacía que `radar` saliera como CAMBIO MATERIAL en **todos** los
 * documentos, en **todas** las corridas. Medido en producción el 12-nov-2026:
 * la corrida de las 19:00 reportó 24 cambios materiales, los 24 en `radar`, y
 * ninguno era un cambio.
 *
 * Eso no es un conteo inflado y ya: `cambios_materiales` existe para que una
 * persona mire lo que el origen cambió por debajo —el caso típico es
 * `modalidad`—, y un campo que grita en cada corrida es exactamente la forma
 * de que nadie vuelva a mirar la lista.
 */
const SELLOS_DEL_ESCRITOR: Record<string, readonly string[]> = { radar: ['corrida'] }

const sinSellos = (campo: string, v: unknown): unknown => {
  const quitar = SELLOS_DEL_ESCRITOR[campo]
  if (!quitar || v === null || typeof v !== 'object') return v
  const copia = { ...(v as Record<string, unknown>) }
  for (const k of quitar) delete copia[k]
  return copia
}

/**
 * Sub-campos que el documento guardado NO TIENE y el origen SÍ trae: se
 * COMPLETAN, nunca se sobrescriben.
 *
 * Es el patrón «completa-si-falta» que ya usa `sincronizarObraEspejo` con las
 * coordenadas. El caso que lo motiva: los documentos que el radar escribió
 * antes de que se capturaran `fase` y `portafolio` no los tienen, y `radar` es
 * un campo PROTEGIDO —no se refresca— así que sin esto nunca los tendrían y
 * además reportarían «cambio material» para siempre.
 *
 * La asimetría es deliberada y es la misma de la obra-espejo: **rellenar un
 * hueco no es reescribir historia.** Un sub-campo con valor se queda como
 * está, aunque el origen diga otra cosa; eso sí sería reescribir, y para eso
 * está `cambios_materiales`.
 */
export function completarSiFalta(
  antes: unknown, ahora: unknown,
): { valor: Record<string, unknown>; llenados: string[] } | null {
  if (antes === null || typeof antes !== 'object' || Array.isArray(antes)) return null
  if (ahora === null || typeof ahora !== 'object' || Array.isArray(ahora)) return null
  const a = antes as Record<string, unknown>
  const b = ahora as Record<string, unknown>
  const llenados = Object.keys(b).filter(k => a[k] === undefined && b[k] !== undefined)
  if (llenados.length === 0) return null
  const valor = { ...a }
  for (const k of llenados) valor[k] = b[k]
  return { valor, llenados }
}

/**
 * Patch de una RE-LECTURA sobre un documento que ya existe.
 *
 * Compare-before-write (patrón de la CF de compras): si nada cambió devuelve
 * `cambios: []` y el caller NO escribe. Una corrida que re-escribe 3.000
 * documentos idénticos cada día cuesta dinero, ensucia la auditoría y además
 * dispara los triggers de todo el mundo.
 */
/** Cuántos avisos se guardan por documento. Los viejos se caen por el final. */
export const MAX_AVISOS_FUENTE = 10

/** El día de una fecha guardada, en `AAAA-MM-DD`, o `null`. */
function diaDe(v: unknown): string | null {
  const iso = isoDeFecha(v)
  return iso === null ? null : iso.slice(0, 10)
}

/**
 * LO QUE LA FUENTE CAMBIÓ Y ALGUIEN TIENE QUE VER.
 *
 * Dos hechos, medidos contra producción el 27-dic-2026 sobre los procesos que
 * la ventana ya no alcanzaba (ver `portafoliosParaRefrescar`):
 *
 *  · **Cancelado en SECOP** — 16 procesos aparecían cancelados en la fuente y
 *    el Radar los seguía mostrando vivos.
 *  · **El cierre se movió** — 11 tenían en SECOP un día de cierre distinto al
 *    guardado. Una adenda que mueve el cierre, sin esto, no se veía.
 *
 * Solo se avisa sobre `ESTADOS_QUE_AVISAN`, que son los procesos que ya son de
 * alguien. En los demás el hecho se refleja y ya: un `detectada` cancelado sale
 * de los trabajables y queda consultable, y eso se ve sin avisar a nadie.
 *
 * Es PURA: devuelve los avisos NUEVOS, no el arreglo final. No escribe, no
 * cambia el estado y no cierra nada — cerrar es de una persona.
 */
export function avisosDeLaFuente(
  existente: Readonly<Partial<LicitacionDetectada>>,
  nuevo: Readonly<LicitacionDetectada>,
  hoy: string,
): AvisoFuente[] {
  const estado = existente.estado
  if (estado === undefined || !ESTADOS_QUE_AVISAN.includes(estado)) return []
  return hechosDeLaFuente(existente, nuevo, hoy)
}

/**
 * Los dos hechos de la fuente, sin mirar en qué estado está el proceso. Cada
 * llamador decide a quién le importan.
 */
export function hechosDeLaFuente(
  existente: Readonly<Partial<LicitacionDetectada>>,
  nuevo: Readonly<Partial<LicitacionDetectada>>,
  hoy: string,
): AvisoFuente[] {
  const avisos: AvisoFuente[] = []

  // 1 · La entidad canceló (o suspendió) el proceso.
  const antesDetenido = existente.estado_fuente != null
    && ESTADOS_FUENTE_DETENIDOS.includes(existente.estado_fuente)
  const ahoraDetenido = nuevo.estado_fuente != null
    && ESTADOS_FUENTE_DETENIDOS.includes(nuevo.estado_fuente)
  if (ahoraDetenido && !antesDetenido) {
    const cuando = diaEnPalabras(hoy)
    const visto = cuando === null ? '' : ` · visto el ${cuando}`
    avisos.push({
      clase: 'cancelado_en_secop',
      texto: `${FRASE_CORTA_FUENTE[nuevo.estado_fuente as EstadoFuenteSecop]}${visto}`
        + '. No se cierra solo: tu decisión sigue en pie',
      visto_el: hoy,
      atendido_por: null,
      atendido_en: null,
    })
  }

  // 2 · El cierre se movió. Se compara el DÍA: una hora distinta del mismo día
  //     no cambia nada de lo que hay que hacer.
  const deDia = diaDe(existente.cronograma?.cierre)
  const aDia = diaDe(nuevo.cronograma?.cierre)
  if (deDia !== null && aDia !== null && deDia !== aDia) {
    const de = diaEnPalabras(deDia) ?? deDia
    const a = diaEnPalabras(aDia) ?? aDia
    avisos.push({
      clase: 'cierre_movido',
      texto: `El cierre cambió: del ${de} al ${a}`,
      visto_el: hoy,
      atendido_por: null,
      atendido_en: null,
    })
  }
  return avisos
}

/** Lo que dice la fuente, en corto, para armar el aviso. */
const FRASE_CORTA_FUENTE: Record<EstadoFuenteSecop, string> = {
  cancelado: 'Cancelado en SECOP',
  suspendido: 'Suspendido en SECOP',
  seleccionado: '', publicado: '', evaluacion: '', borrador: '',
  abierto: '', aprobado: '', en_aprobacion: '',
}

export function patchRadarSobreExistente(
  existente: Readonly<Partial<LicitacionDetectada>>,
  nuevo: Readonly<LicitacionDetectada>,
  /**
   * El día de la corrida. Cuando se pasa, el patch incluye además los avisos de
   * la fuente y el día en que se vio el `estado_fuente`. Es opcional para que
   * los callers que solo comparan campos no tengan que inventarse una fecha.
   */
  hoy?: string,
): PatchRadar {
  const patch: Partial<LicitacionDetectada> = {}
  const cambios: string[] = []
  for (const campo of CAMPOS_REFRESCABLES) {
    const antes = (existente as Record<string, unknown>)[campo]
    // Lo que el origen trae, con las fechas de persona a salvo.
    let ahora = preservandoLoDePersona(
      campo, antes, (nuevo as Record<string, unknown>)[campo],
    )
    // Un enlace que abre el proceso no se pierde porque el dato abierto vaya
    // atrás. Solo mientras sea el MISMO aviso: al republicarse, manda el nuevo.
    if (campo === 'url_proceso'
      && (!existente.id_secop || existente.id_secop === nuevo.id_secop)
      && tieneEnlaceDirecto(antes as string) && !tieneEnlaceDirecto(ahora as string)) {
      ahora = antes
    }
    if (!igual(antes, ahora)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ;(patch as any)[campo] = ahora
      cambios.push(campo)
    }
  }
  const cambios_materiales: string[] = []
  for (const campo of CAMPOS_PROTEGIDOS) {
    const antes = (existente as Record<string, unknown>)[campo]
    const ahora = (nuevo as Record<string, unknown>)[campo]
    // Solo cuenta si el documento YA tenía valor: un campo que nunca se
    // escribió no es un cambio material, es un documento viejo.
    if (antes === undefined) continue

    // Primero: los huecos se rellenan. Un sub-campo que el documento no tiene
    // no es una discrepancia con el origen, es una ausencia.
    const relleno = completarSiFalta(antes, ahora)
    if (relleno) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ;(patch as any)[campo] = relleno.valor
      cambios.push(`${campo} (completado: ${relleno.llenados.join(', ')})`)
    }

    // Y recién ahí se compara lo que QUEDA, sin los sellos del escritor.
    const base = relleno ? relleno.valor : antes
    if (!igual(sinSellos(campo, base), sinSellos(campo, ahora))) {
      cambios_materiales.push(campo)
    }
  }

  // ── Los campos del panel, que el origen no produce ────────────────────────
  if (hoy !== undefined) {
    // El día en que se vio este `estado_fuente`. Se escribe cuando el estado de
    // la fuente CAMBIA, no en cada corrida: si no, diría «visto hoy» siempre.
    if (nuevo.estado_fuente != null && existente.estado_fuente !== nuevo.estado_fuente) {
      patch.estado_fuente_visto_en = hoy
      cambios.push('estado_fuente_visto_en')
    }
    // Estaba sin publicar y ahora la fuente lo prueba: se anota UNA vez, para
    // poder anunciarlo. Un cambio de estado sin enlace ni fecha no cuenta.
    // Si una persona ya lo confirmó, no hay nada que anunciar.
    if (sinConfirmarEnSecop(existente) && yaSePublico(nuevo)) {
      patch.publicado_en_secop_el = hoy
      cambios.push('publicado_en_secop_el')
    }
    const nuevos = avisosDeLaFuente(existente, nuevo, hoy)
    if (nuevos.length > 0) {
      // APPEND-ONLY y el más reciente primero. Lo que ya estaba no se toca: un
      // aviso atendido en noviembre sigue diciendo quién lo atendió.
      patch.avisos_fuente = [...nuevos, ...(existente.avisos_fuente ?? [])]
        .slice(0, MAX_AVISOS_FUENTE)
      cambios.push(`avisos_fuente (${nuevos.map(a => a.clase).join(', ')})`)
    }
  }
  return { patch, cambios, cambios_materiales }
}

/**
 * La fecha guardada, en ISO, o `null`. Para armar frases; la comparación de
 * fechas la hace `enMilisegundos`.
 */
function isoDeFecha(v: unknown): string | null {
  const ms = enMilisegundos(v)
  return ms === null ? null : new Date(ms).toISOString()
}

/** ¿Hay algo que escribir? */
export const hayQueEscribir = (p: PatchRadar): boolean => p.cambios.length > 0

// ── 2-ter. El patch del refresco y el plazo del dato abierto, en UN mapa ─────

/**
 * Lo que el dato abierto le agrega a un documento que YA existe.
 *
 * `abierto` se guarda siempre que haya respuesta; `fecha` es la que gobierna y
 * puede venir vacía (procedencia de persona, o la fuente no la trae).
 */
export interface AporteManifestacion {
  abierto: unknown
  fecha: unknown
  /** El registro de procedencia que queda cuando la corrida puso la fecha. */
  registro: unknown
}

/**
 * Funde el patch del refresco con el plazo del dato abierto en UN SOLO mapa de
 * `update`, sin que `cronograma` aparezca dos veces.
 *
 * POR QUÉ EXISTE ESTA FUNCIÓN, y no dos objetos esparcidos en la CF: Firestore
 * RECHAZA un `update` que nombre a la vez un campo y un descendiente suyo —
 * «Field "cronograma" was specified multiple times»—, y el rechazo lo lanza
 * `batch.update()` en el acto, no el commit. El patch del refresco trae
 * `cronograma` ENTERO cuando el cronograma cambió, y el plazo quería entrar
 * por la ruta con punto `cronograma.manifestacion`: juntos, una sola de esas
 * dos coincidencias mataba la corrida.
 *
 * Y mató la del 28-dic-2026 a las 6:30: creó sus 25 nacimientos y murió en el
 * primer lote del refresco, sin registrar la corrida y sin mover la marca.
 *
 * La regla es simple: si el patch ya trae el cronograma, la fecha entra DENTRO
 * de ese mapa; si no lo trae, entra por la ruta con punto —que es lo que evita
 * reemplazar el cronograma entero y borrarle el cierre y la publicación—.
 */
export function fusionarManifestacionEnPatch(
  patch: Readonly<Record<string, unknown>>,
  aporte: AporteManifestacion | null,
): Record<string, unknown> {
  if (aporte === null) return { ...patch }
  const salida: Record<string, unknown> = { ...patch, cronograma_abierto: aporte.abierto }
  if (aporte.fecha === null || aporte.fecha === undefined) return salida

  const cron = patch.cronograma
  const traeCronograma = cron !== null && cron !== undefined
    && typeof cron === 'object' && !Array.isArray(cron)
  if (traeCronograma) {
    salida.cronograma = { ...(cron as Record<string, unknown>), manifestacion: aporte.fecha }
  } else {
    salida['cronograma.manifestacion'] = aporte.fecha
  }
  salida.manifestacion_registro = aporte.registro
  return salida
}

/**
 * ¿Este mapa de `update` nombra un campo y un descendiente suyo a la vez?
 *
 * La guarda de cinturón: `fusionarManifestacionEnPatch` ya evita el único
 * choque que conocemos, y esto atrapa al siguiente —el que todavía no
 * cometimos— ANTES de que `batch.update()` lo lance y se lleve la corrida.
 * Devuelve el campo en conflicto, o `null` si el mapa está sano.
 */
export function campoEnConflicto(
  mapa: Readonly<Record<string, unknown>>,
): string | null {
  const claves = Object.keys(mapa)
  const planas = new Set(claves.filter(k => !k.includes('.')))
  for (const k of claves) {
    if (!k.includes('.')) continue
    const raiz = k.slice(0, k.indexOf('.'))
    if (planas.has(raiz)) return raiz
  }
  return null
}

// ── 2-bis. El sello del escritor ─────────────────────────────────────────────

/**
 * Campos que el DOCUMENTO de `licitaciones` exige y que el mapeo no puede
 * conocer: quién lo creó, cuándo, y de qué corrida salió. El mapeo es puro y
 * no tiene reloj; el escritor sí.
 *
 * `responsable_uid` nace VACÍO a propósito: nadie es responsable de un proceso
 * que todavía nadie miró, y poner al sistema ahí sería mentir en un campo que
 * la bandeja usa para repartir trabajo.
 */
export interface SelloEscritura<T> {
  /** Id de la corrida que lo trajo. */
  corrida: string
  /** Momento de la escritura, en el tipo que use el escritor. */
  ahora: T
  /** Quién escribe. Para el radar, un identificador de sistema. */
  actor: string
}

export const ACTOR_RADAR = 'radar_secop'

/**
 * El documento que el escritor del radar PONE en `licitaciones`: `Licitacion`
 * completa, con las fechas en el tipo del escritor (`T`) en vez de `Timestamp`
 * —`Timestamp` en la CF, cualquier cosa en el test— más el bloque `radar`.
 *
 * ── POR QUÉ ESTE TIPO EXISTE ────────────────────────────────────────────────
 * Porque el sello devolvía `Record<string, unknown>` y el sitio de la llamada
 * remataba con `as unknown as LicitacionDetectada`. Entre las dos cosas, el
 * compilador dejaba de comparar lo que el radar escribe contra lo que la
 * colección exige — y así se perdió `semaforo_calculado_en`, que `Licitacion`
 * declara OBLIGATORIO y el camino del radar no escribía.
 *
 * El campo no rompía nada el día que faltó: hoy nadie lo lee. Lo rompía después,
 * y de la peor forma. El camino de recálculo (`recalcularSemaforo`) SÍ lo
 * escribe, así que una fila se "arregla sola" la primera vez que alguien la
 * recalcula: el fallo habría quedado intermitente y con forma de "solo algunas
 * filas viejas del radar", que es lo más caro de diagnosticar que hay.
 *
 * Lo que este tipo compra no es el campo —ese es una línea— sino que el
 * PRÓXIMO campo que se agregue a `Licitacion` y el radar no escriba **falle al
 * compilar**, en vez de llegar a producción y esperar a que algo lo lea.
 *
 * `radar` se toma de `LicitacionDetectada` porque ahí vive su forma hoy; cuando
 * B.3 lo declare en `Licitacion` (decisión D2), este `Pick` se cae solo.
 */
export type DocumentoRadar<T> =
  Omit<Licitacion, 'cronograma' | 'semaforo_calculado_en' | 'creado_en' | 'actualizado_en'>
  & Pick<LicitacionDetectada, 'radar'>
  & {
    cronograma: Record<keyof CronogramaLicitacion, T | null>
    semaforo_calculado_en: T
    creado_en: T
    actualizado_en: T
  }

/** Lo que el sello recibe: el documento del mapeo con las fechas ya convertidas
 *  (la salida exacta de `fechasATimestamp`). */
export type DetectadaConFechas<T> =
  Omit<LicitacionDetectada, 'cronograma'>
  & { cronograma: Record<keyof CronogramaLicitacion, T | null> }

/**
 * Agrega al documento lo que solo el escritor sabe. PURA: el `ahora` y el id de
 * corrida entran por parámetro, así que un test puede comparar el resultado
 * campo por campo.
 *
 * `semaforo_calculado_en` se sella AQUÍ y no en el mapeo a propósito: el mapeo
 * es puro y no toca el SDK (lo dice su propia cabecera), las fechas le salen en
 * ISO y la conversión es del escritor. El instante en que se calculó el
 * semáforo ES el instante de la corrida, el mismo `creado_en`.
 */
export function sellarParaEscritura<T>(
  doc: Readonly<DetectadaConFechas<T>>, sello: SelloEscritura<T>,
): DocumentoRadar<T> {
  return {
    ...doc,
    radar: { ...doc.radar, corrida: sello.corrida },
    semaforo_calculado_en: sello.ahora,
    responsable_uid: '',
    // Recien traida por el radar: NADIE la ha revisado todavia. Que estos dos
    // campos nazcan en null es justamente lo que hace que el triage signifique
    // algo cuando alguien los llene (D3).
    revisado_por: null,
    revisado_en: null,
    creado_por: sello.actor,
    creado_en: sello.ahora,
    actualizado_por: sello.actor,
    actualizado_en: sello.ahora,
  }
}

/**
 * Convierte a `Timestamp` las fechas que el mapeo dejó en ISO.
 *
 * El mapeo devuelve ISO porque es puro y no toca el SDK (mismo reparto que el
 * importador histórico); la conversión es del escritor, y va acá para que
 * también tenga test. `hacer` se inyecta: `Timestamp.fromDate` en la CF,
 * cualquier cosa en el test.
 */
export function fechasATimestamp<T>(
  doc: Readonly<LicitacionDetectada>, hacer: (iso: string) => T,
): DetectadaConFechas<T> {
  const c = doc.cronograma
  return {
    ...doc,
    cronograma: {
      publicacion: convertir(c.publicacion, hacer),
      manifestacion: convertir(c.manifestacion, hacer),
      sorteo: convertir(c.sorteo, hacer),
      cierre: convertir(c.cierre, hacer),
      adjudicacion: convertir(c.adjudicacion, hacer),
    },
  }
}

/**
 * Convierte si es ISO, DEJA PASAR si ya es otra cosa.
 *
 * ── POR QUÉ NO DEVUELVE `null` Y YA (arreglo del 27-dic-2026) ──────────────
 * Esta función se usa en DOS caminos y solo uno nace del mapeo:
 *  · al CREAR, el documento viene del mapeo y las fechas son ISO o `null`;
 *  · al REFRESCAR, `index.ts` le pasa el patch que ya pasó por
 *    `preservandoLoDePersona` — y ahí `cronograma.manifestacion` puede traer
 *    el `Timestamp` que una persona escribió, rescatado del documento viejo.
 *
 * Mientras acá decía `manifestacion: null` fijo, el segundo camino DESHACÍA
 * el rescate: `preservandoLoDePersona` conservaba la fecha, y tres líneas
 * después se escribía `null` encima. El propio docblock de
 * `SUBCAMPOS_DE_PERSONA` cuenta el incidente que esa preservación vino a
 * evitar; el arreglo estaba a medias y nadie lo notaba porque las pruebas
 * comparaban ISO contra ISO sin pasar por el conversor.
 *
 * Que el campo entre o no al patch es decisión de `patchRadarSobreExistente`.
 * Acá no se decide nada: se convierte lo que haya que convertir.
 */
function convertir<T>(valor: unknown, hacer: (iso: string) => T): T | null {
  if (valor === null || valor === undefined) return null
  if (typeof valor === 'string') return hacer(valor)
  // Ya es un `Timestamp` preservado del documento existente: pasa tal cual.
  return valor as T
}

// ── 3. El plan de escritura y el registro de la corrida ─────────────────────

export interface PlanEscritura {
  /** Documentos que no existen: se crean. */
  crear: { doc_id: string; doc: LicitacionDetectada }[]
  /** Documentos que existen y cambiaron: se refrescan con su patch. */
  refrescar: { doc_id: string; patch: Partial<LicitacionDetectada>; cambios: string[] }[]
  /** Existen y no cambiaron: no se tocan. */
  sin_cambio: number
  /** Cambios en campos protegidos, contados y no escritos. */
  cambios_materiales: { doc_id: string; campos: string[] }[]
  /** Los que no nacen por el piso de presupuesto. */
  excluidos_por_piso: ExclusionPorPiso
  /** Los que no nacen porque el cierre ya había pasado al detectarlos. */
  nacieron_vencidas: ExclusionPorNacimientoVencido
  /** Lo que el refresco de los fuera de familia movió en esta corrida. */
  refresco_fuera_de_filtro: RefrescoFueraDeFiltro
  /** Documentos del botón que el radar reconoció en vez de duplicar. */
  adopciones: Adopciones
  /** Lo que la regla de republicados resolvió en esta corrida. */
  republicados: Republicados
}

/**
 * RE-PUBLICACIONES, lo que la corrida hizo con ellas. Ver `republicados.ts`
 * para la regla; acá solo se cuenta, para que una corrida deje escrito que la
 * entidad volvió a publicar algo y qué se decidió.
 */
export interface Republicados {
  /** El anterior seguía vivo: se refrescó ese y no nació otro. */
  actualizados: { doc_id: string; numero_proceso: string }[]
  /** El anterior ya no estaba en juego: nació el nuevo, enlazado. */
  nacidos: { doc_id: string; de: string; aviso: string }[]
  /** Mismo número, otro objeto: nació marcado para que alguien mire. */
  marcados: { doc_id: string; de: string; aviso: string }[]
  /**
   * Varios candidatos que no dicen lo mismo: no se creó ni se tocó nada, y lo
   * mira una persona. Mismo criterio que `adopciones.dudosas`.
   */
  por_verificar: { numero_proceso: string; motivo: string; doc_ids: string[] }[]
}

/**
 * ── ADOPCIÓN INVERSA (27-dic-2026) ──────────────────────────────────────────
 *
 * El botón del buscador público crea documentos ANTES que el radar: una
 * persona ve un proceso publicado hoy y lo mete a la bandeja. Días después el
 * dato abierto trae ese mismo proceso, y el radar —que identifica por
 * `CO1.REQ`, un identificador que el botón nunca vio— lo crearía otra vez.
 *
 * Giovanny fijó que no puede haber duplicados. Así que el radar, antes de
 * crear, pregunta si ese proceso ya está con otro nombre:
 *
 *  1. Por `CO1.NTC`, sacado del `url_proceso` de los dos lados. Es el puente
 *     real entre los dos espacios de identificadores, y es exacto.
 *  2. Si la FASE cambió (el buscador pone «(Presentación de oferta)» en la
 *     referencia y en otra fase diría otra cosa), por entidad + número sin
 *     sufijo de fase.
 *
 * Reconocido, el radar NO crea: refresca el documento que ya está, por su
 * propio doc id, con el MISMO `patchRadarSobreExistente` de siempre — que
 * solo toca lo descriptivo y jamás el estado, la admisión, la asignación ni
 * las fechas que escribió una persona. Adoptar es completar un documento, no
 * reemplazarlo.
 *
 * `dudosas` es la mitad que importa: si una clave lleva a más de un documento,
 * **no se fusiona y tampoco se crea**. Fusionar a ciegas mezcla dos procesos
 * distintos y es irreversible; crear deja el duplicado que esto vino a
 * evitar. Queda contado para que una persona lo mire — el mismo criterio que
 * la puerta aplica cuando manda una fila a «Por verificar».
 */
export interface Adopciones {
  /** Reconocidos y refrescados en vez de creados. */
  adoptados: { doc_id: string; por: 'notice_uid' | 'entidad_referencia' }[]
  /** Clave ambigua: ni se fusiona ni se crea. */
  dudosas: { clave: string; doc_ids: readonly string[] }[]
}

/**
 * Índice para la adopción inversa, armado en memoria desde la colección que la
 * corrida ya leyó entera (mismo patrón que `docIdPorPortafolio`).
 *
 * **Solo entran los documentos que el radar NO pudo haber creado**: los que no
 * tienen `id_secop`. Un documento nacido del radar ya se encuentra por su
 * doc id, y meterlo acá sería abrir una segunda forma de emparejarlo — con la
 * posibilidad de que las dos no coincidan.
 */
export interface IndiceAdopcion {
  readonly por_notice_uid: ReadonlyMap<string, readonly string[]>
  readonly por_entidad_referencia: ReadonlyMap<string, readonly string[]>
}

// ── 2-ter. Los que ya no caen en la ventana ──────────────────────────────────

/**
 * REFRESCO DE LOS VIVOS FUERA DE LA VENTANA (27-dic-2026).
 *
 * ── EL AGUJERO ──────────────────────────────────────────────────────────────
 * La corrida consulta el dato abierto por VENTANA DE PUBLICACIÓN (hoy, 14 días
 * hacia atrás). Un proceso publicado hace 40 días con cierre en enero no cae en
 * ninguna consulta, así que **el radar no se entera de nada de lo que le pase
 * después**: ni una adenda que mueve el cierre, ni la cancelación.
 *
 * Medido el 27-dic-2026 contra producción y el dato abierto: de 20 procesos con
 * cierre futuro, 2 ya estaban ciegos y 11 más lo estarán antes de cerrar; y
 * entre los que ya salieron de la ventana hay **18 cancelados en SECOP, 16 de
 * los cuales el Radar sigue mostrando como vivos**. Alguien iba a armar una
 * propuesta para un proceso cancelado.
 *
 * ── CÓMO SE CIERRA ──────────────────────────────────────────────────────────
 * Con una segunda consulta por `id_del_portafolio`, SIN filtro de fecha. Va por
 * portafolio y no por `id_del_proceso` porque cada fase estrena identificador
 * de proceso y lo único que las une es el portafolio (la misma razón por la que
 * existe `resolverPorPortafolio`).
 *
 * Lo que vuelve entra por `soloRefresco`, que **nunca crea documentos**: esto
 * refresca lo que una persona ya tiene en la bandeja, no trae procesos nuevos
 * de fuera de la ventana. Por eso tampoco pasa por el filtro de familia.
 */
export const DIAS_GRACIA_REFRESCO = 60

/**
 * Tope de portafolios por corrida. Hoy los candidatos son ~256 sobre 489
 * documentos nacidos del radar; el tope deja aire y pone un techo al costo. Al
 * recortar se atiende primero al que cierra antes, que es el que duele.
 */
export const MAX_PORTAFOLIOS_REFRESCO = 400

export interface SeleccionRefresco {
  /** Los portafolios a consultar, del cierre más próximo al más lejano. */
  readonly portafolios: string[]
  /** Cuántos documentos calificaban antes del tope. */
  readonly candidatos: number
  /** Cuántos quedaron fuera por el tope (0 es lo normal). */
  readonly recortados: number
}

/**
 * Qué portafolios hay que releer. PURA: recibe la colección ya leída y los
 * portafolios que la cosecha de hoy ya trajo.
 *
 * Entra un documento que: nació del radar (`id_secop`), tiene portafolio, sigue
 * ACTIVO —un descartado no necesita vigilancia— y o no tiene cierre o cerró
 * hace menos de `DIAS_GRACIA_REFRESCO` días (la gracia existe porque el
 * resultado —adjudicación, desierta— se publica después del cierre).
 */
export function portafoliosParaRefrescar(
  existentes: ReadonlyMap<string, Readonly<Partial<LicitacionDetectada>>>,
  hoyIso: string,
  yaCosechados: ReadonlySet<string> = new Set(),
  tope: number = MAX_PORTAFOLIOS_REFRESCO,
): SeleccionRefresco {
  const limite = Date.parse(`${hoyIso}T00:00:00Z`) - DIAS_GRACIA_REFRESCO * 86_400_000
  const vistos = new Set<string>()
  const candidatos: { portafolio: string; cierre: number | null; doc_id: string }[] = []
  for (const [doc_id, d] of existentes) {
    const doc = d as Record<string, unknown>
    if (typeof doc.id_secop !== 'string' || doc.id_secop === '') continue
    const estado = doc.estado
    if (typeof estado !== 'string') continue
    if (!esLicitacionActiva(estado as EstadoLicitacion)) continue
    const radar = (doc.radar ?? {}) as Record<string, unknown>
    const portafolio = radar.portafolio
    if (typeof portafolio !== 'string' || portafolio === '') continue
    if (yaCosechados.has(portafolio) || vistos.has(portafolio)) continue
    const cron = (doc.cronograma ?? {}) as Record<string, unknown>
    const cierre = enMilisegundos(cron.cierre)
    if (cierre !== null && cierre < limite) continue
    vistos.add(portafolio)
    candidatos.push({ portafolio, cierre, doc_id })
  }
  // Orden ESTABLE y con sentido: primero el que cierra antes; los que no tienen
  // cierre al final (son los que menos se sabe, pero también los menos
  // urgentes); el doc id desempata para que dos corridas elijan lo mismo.
  candidatos.sort((a, b) => {
    if (a.cierre !== b.cierre) {
      if (a.cierre === null) return 1
      if (b.cierre === null) return -1
      return a.cierre - b.cierre
    }
    return a.doc_id.localeCompare(b.doc_id)
  })
  return {
    portafolios: candidatos.slice(0, tope).map(c => c.portafolio),
    candidatos: candidatos.length,
    recortados: Math.max(0, candidatos.length - tope),
  }
}

export function indiceAdopcion(
  existentes: ReadonlyMap<string, Readonly<Partial<LicitacionDetectada>>>,
): IndiceAdopcion {
  const porNtc = new Map<string, string[]>()
  const porRef = new Map<string, string[]>()
  const apilar = (m: Map<string, string[]>, k: string, id: string) => {
    const ya = m.get(k)
    if (ya === undefined) m.set(k, [id])
    else if (!ya.includes(id)) ya.push(id)
  }
  for (const [doc_id, d] of existentes) {
    const raw = d as Record<string, unknown>
    const idSecop = typeof raw.id_secop === 'string' ? raw.id_secop.trim() : ''
    if (idSecop !== '') continue
    const url = typeof raw.url_proceso === 'string' ? raw.url_proceso : ''
    const ntc = noticeUidDeUrl(url)
    if (ntc !== null) apilar(porNtc, ntc, doc_id)
    const ent = (raw.entidad ?? null) as { nombre?: unknown } | null
    const nombre = typeof ent?.nombre === 'string' ? ent.nombre : ''
    const num = typeof raw.numero_proceso === 'string' ? raw.numero_proceso : ''
    if (nombre !== '' && num !== '') apilar(porRef, claveEntidadReferencia(nombre, num), doc_id)
  }
  return { por_notice_uid: porNtc, por_entidad_referencia: porRef }
}

/** Qué encontró la adopción para UNA fila del radar. */
export type ResultadoAdopcion =
  | { estado: 'nada' }
  | { estado: 'adoptado'; doc_id: string; por: 'notice_uid' | 'entidad_referencia' }
  | { estado: 'dudosa'; clave: string; doc_ids: readonly string[] }

export function resolverAdopcion(
  indice: IndiceAdopcion,
  doc: Readonly<LicitacionDetectada>,
): ResultadoAdopcion {
  // 1. El identificador del aviso. Exacto, y por eso va primero.
  const ntc = noticeUidDeUrl(doc.url_proceso)
  if (ntc !== null) {
    const ids = indice.por_notice_uid.get(ntc)
    if (ids !== undefined && ids.length === 1) {
      return { estado: 'adoptado', doc_id: ids[0], por: 'notice_uid' }
    }
    if (ids !== undefined && ids.length > 1) {
      return { estado: 'dudosa', clave: ntc, doc_ids: ids }
    }
  }
  // 2. Entidad + número sin fase. Es un emparejamiento por TEXTO, así que
  //    solo se usa cuando el identificador no dijo nada.
  const clave = claveEntidadReferencia(doc.entidad.nombre, doc.numero_proceso)
  if (clave === '') return { estado: 'nada' }
  const ids = indice.por_entidad_referencia.get(clave)
  if (ids === undefined) return { estado: 'nada' }
  if (ids.length === 1) {
    return { estado: 'adoptado', doc_id: ids[0], por: 'entidad_referencia' }
  }
  return { estado: 'dudosa', clave, doc_ids: ids }
}

/** Índice vacío: para los callers que todavía no adoptan. */
export const SIN_ADOPCION: IndiceAdopcion = {
  por_notice_uid: new Map(), por_entidad_referencia: new Map(),
}

/**
 * Qué hizo, en UNA corrida, la lista de los que NO NACEN pero SÍ REFRESCAN.
 *
 * v1.2 (4-dic-2026): los filtros deciden el nacimiento, no la vida. Antes esta
 * lista traía solo los `codigo_fuera_de_familia`; ahora trae todas las señales
 * de descarte, y `por_senal` dice cuántos refrescó cada una.
 *
 * `no_creados` es la cifra que importa mirar: procesos que NO pasan el filtro
 * de entrada y que NO tienen documento. No se crean —eso sería ampliar el
 * filtro de nacimiento, que es otra decisión— y quedan contados para que
 * ampliarlo o no se decida con un número.
 *
 * ⚠ `por_senal` cuenta REFRESCOS EFECTIVOS, no candidatos. La inmensa mayoría
 * de los descartados no tiene documento y cae en `no_creados`: medido el
 * 5-dic-2026, una corrida ve 6.278 filas y 5.146 portafolios distintos, y la
 * colección entera ronda los 730 documentos. Si algún día `por_senal` se
 * pareciera a los descartes totales, algo estaría creando lo que no debe.
 */
export interface RefrescoFueraDeFiltro {
  refrescados: number
  sin_cambio: number
  no_creados: number
  /** Refrescos efectivos por señal de descarte. */
  por_senal: Record<SenalClasificacion, number>
}

/**
 * Contadores por señal en cero. Las CLAVES se derivan de `SENAL_LABEL`, que es
 * un `Record` sobre el vocabulario completo, en vez de listarlas a mano: una
 * señal nueva aparece acá sola y no hay forma de que esta función se quede
 * corta en silencio.
 */
export function senalesEnCero(): Record<SenalClasificacion, number> {
  const out = {} as Record<SenalClasificacion, number>
  for (const k of Object.keys(SENAL_LABEL) as SenalClasificacion[]) out[k] = 0
  return out
}

/**
 * Lo que el piso dejó afuera en UNA corrida: cuántos habrían nacido y cuánto
 * suman. No hay acumulado entre corridas a propósito: las ventanas se solapan
 * y un excluido, como no tiene documento, se vuelve a contar en cada corrida
 * mientras siga dentro de la ventana — sumarlos inflaría el número.
 */
export interface ExclusionPorPiso {
  procesos: number
  valor_total: number
  /**
   * Desglose por zona, con el piso que le aplicó a cada una. Desde A0 no hay
   * UN piso: decir «bajo el piso de $20M: 7» cuando cuatro de esos siete eran
   * de Antioquia a $80M sería un número que miente sin equivocarse en la
   * suma. La clave es el nombre de la zona tal como la devuelve `zonaDe`.
   */
  por_zona: Record<string, { piso_cop: number; procesos: number; valor_total: number }>
  /**
   * Los que NO se descartaron porque su valor no se pudo leer (A0, punto 4).
   * **Estos SÍ nacieron**: viven acá, y no en `procesos`, porque son la otra
   * cara de la misma decisión y hay que poder verlos juntos. Quien sume
   * `procesos` para saber cuántos se perdieron NO debe incluirlos.
   */
  valor_por_confirmar: number
}

/**
 * CUARTA EXCLUSIÓN (11, 7-dic-2026): los que NACEN VENCIDOS — el radar los
 * encuentra con la fecha de cierre ya pasada.
 *
 * Mismo patrón que el piso de $20M: no se crea el documento y el número
 * queda. El motivo no es económico sino de utilidad: un documento que nace
 * vencido no se puede trabajar ni el día que nace, y cada uno de esos cuesta
 * dos veces — una cola que hay que leer para descartar, y un aviso T0 que
 * reclama un plazo que nunca existió (eso último lo ataja el punto 1).
 *
 * LO QUE ESTA EXCLUSIÓN **NO** HACE: arreglar los que ya se crearon vencidos.
 * No crear no borra. Esos quedan en la cola, en «llegaron tarde», y salen de
 * ahí por la sesión del propietario, no por el radar.
 *
 * SOLO EL CIERRE, no la manifestación: la fase que trae la fuente dice que el
 * proceso está en manifestación, y que la puerta ya cerró es una INFERENCIA
 * del flujo de menor cuantía, no un dato de la tabla. No se deja de crear un
 * documento por una inferencia — CATAM entró con `manifestacion: null` y NEG
 * manifestó por fuera del panel. Queda como pregunta abierta, no como regla.
 */
export interface ExclusionPorNacimientoVencido {
  procesos: number
  valor_total: number
  /** El día con el que se comparó, para que el conteo sea reproducible. */
  dia_corrida: string
}

/**
 * ¿Este proceso trae el cierre ya pasado para el día de la corrida?
 *
 * `cierre` llega como ISO CON ZONA (lo que arma el mapeo), y se compara por
 * DÍA CIVIL EN BOGOTÁ: en UTC, un cierre a las 7 p.m. de Bogotá ya es del día
 * siguiente, y la función corre en UTC.
 */
export const naceVencido = (cierre: string | null | undefined, hoyIso: string): boolean =>
  nacioVencidaEntreDias(diaEnBogota(cierre), hoyIso)

// ── La identidad del documento y el portafolio (3a) ─────────────────────────

/** Un registro con el doc id que el mapeo le calculó. */
export type RegistroConDestino = {
  doc: LicitacionDetectada
  meta: { doc_id: string }
}

export interface FusionPorPortafolio {
  portafolio: string
  /** El doc id que el mapeo había calculado y que NO se va a usar. */
  doc_id_descartado: string
  /** El documento donde esa fase se escribe. */
  doc_id_destino: string
  /** `corrida` si los dos venían en la misma cosecha; `existente` si el destino ya estaba. */
  por: 'corrida' | 'existente'
}

export interface ResolucionIdentidad<R> {
  registros: R[]
  fusiones: FusionPorPortafolio[]
}

/** Cuántas fases previas arrastra la referencia. */
const avance = (r: RegistroConDestino): number => (r.doc.radar?.fases_previas ?? []).length

/**
 * La fase más reciente primero: manda la fecha de publicación; lo que no está
 * publicado va al final. Empate por fases previas y después por doc id, para no
 * depender del orden en que la API devolvió las filas.
 */
const masRecientePrimero = (a: RegistroConDestino, b: RegistroConDestino): number =>
  (b.doc.cronograma?.publicacion ?? '').localeCompare(a.doc.cronograma?.publicacion ?? '')
  || avance(b) - avance(a)
  || a.meta.doc_id.localeCompare(b.meta.doc_id)


/**
 * Resuelve a QUÉ documento va cada fila, usando el portafolio.
 *
 * ── EL DEFECTO QUE ESTO ARREGLA ─────────────────────────────────────────────
 *
 * La identidad del documento es `docIdSecop(id_del_proceso)`, y SECOP publica
 * **una fila por FASE** con un `id_del_proceso` distinto en cada una. Así que
 * la misma licitación nacía dos veces: medido el 14-nov, 129 documentos eran
 * 113 licitaciones — el 12 % de la cola de Karen era la misma cosa dos veces.
 *
 * Lo único que une las fases es `id_del_portafolio` (cruzan 10.421 de 11.463,
 * el 90,9 %).
 *
 * ── POR QUÉ NO BASTABA CAMBIAR EL COLAPSO ───────────────────────────────────
 *
 * Agrupar las FILAS por portafolio no alcanza: el doc id sale del
 * `id_del_proceso` del representante, y cuál es el representante cambia cuando
 * llega una fase nueva. La misma licitación podía acabar con un TERCER
 * documento. El arreglo tiene que estar en la identidad, no en el colapso.
 *
 * ── EL ORDEN DE LAS DOS VÍAS, Y POR QUÉ ES ESTE ─────────────────────────────
 *
 * 1. Si el doc id propio YA EXISTE, se usa ese. Es el camino de siempre, y es
 *    el que cubre el caso del documento que nació sin portafolio y después lo
 *    gana: la consulta por portafolio no lo encuentra, su propio id sí, y
 *    queda actualizado con su portafolio — de ahí en adelante las fases
 *    siguientes lo encuentran por la primera vía.
 * 2. Si no existe y hay portafolio, se busca un documento con ese portafolio.
 * 3. Si tampoco, pero OTRA FILA DE ESTA MISMA COSECHA comparte el portafolio,
 *    las dos van al mismo documento. Sin esto el arreglo no serviría para el
 *    caso normal: cuando una licitación es nueva, sus dos fases llegan juntas
 *    y ninguna existe todavía.
 * 4. Si no hay portafolio, su propio doc id. El 9,1 % sin portafolio no es una
 *    excepción: es el caso base, y no se puede agrupar de ninguna manera.
 *
 * El doc id propio va PRIMERO a propósito, y no al revés: si se preguntara por
 * portafolio antes, una fila cuyo documento ya existe podría terminar escrita
 * en OTRO documento —y la consulta no garantiza cuál devuelve primero cuando
 * hay dos—. Abandonar un documento que ya existe, de forma no determinista, es
 * peor que el duplicado que se está arreglando.
 *
 * ── QUÉ FILA MANDA CUANDO DOS VAN AL MISMO DOCUMENTO ────────────────────────
 *
 * La de la fase MÁS AVANZADA, medida por cuántas fases previas arrastra. Su
 * plazo es el que importa —en menor cuantía la fecha operativa es el cierre de
 * ofertas— y `fases_previas` conserva igual las anteriores, así que la
 * detección de manifestación cerrada sigue funcionando. El doc id, en cambio,
 * sale del MENOR de los ids: es estable entre corridas, y una identidad que
 * cambia de un día para otro es otro duplicado con otro nombre.
 *
 * PURA: no lee ni escribe. Las consultas las hace el caller.
 */
export function resolverPorPortafolio<R extends RegistroConDestino>(
  registros: readonly R[],
  existentesPorId: ReadonlySet<string>,
  docIdPorPortafolio: ReadonlyMap<string, string>,
): ResolucionIdentidad<R> {
  const fusiones: FusionPorPortafolio[] = []

  // Paso 1: lo que ya existe por su propio id se queda donde está.
  const yaExiste = new Set<string>()
  for (const r of registros) {
    if (existentesPorId.has(r.meta.doc_id)) yaExiste.add(r.meta.doc_id)
  }

  // Paso 2: agrupar por portafolio los que NO existen por su propio id.
  const grupos = new Map<string, R[]>()
  const sueltos: R[] = []
  for (const r of registros) {
    const pf = r.doc.radar?.portafolio ?? null
    if (yaExiste.has(r.meta.doc_id) || pf === null || pf === '') {
      sueltos.push(r)
      continue
    }
    const g = grupos.get(pf)
    if (g) g.push(r)
    else grupos.set(pf, [r])
  }

  const salida: R[] = [...sueltos]

  for (const [pf, g] of grupos) {
    // El destino: un documento existente con ese portafolio, o el menor id del
    // grupo — estable entre corridas.
    const existente = docIdPorPortafolio.get(pf) ?? null
    const ordenados = [...g].sort((a, b) => a.meta.doc_id.localeCompare(b.meta.doc_id))
    const destino = existente ?? ordenados[0].meta.doc_id
    const por: 'corrida' | 'existente' = existente !== null ? 'existente' : 'corrida'

    // La fila que manda: la fase más avanzada; empate por doc id para no
    // depender del orden en que la API devolvió las filas.
    const manda = [...g].sort(masRecientePrimero)[0]

    // Se reporta descartado TODO id del grupo que no sea el destino. Ojo con
    // el error facil: descartar `manda` en vez del destino. Son cosas
    // distintas — `manda` aporta el CONTENIDO, el destino aporta la
    // IDENTIDAD, y cuando no coinciden el id que se pierde es el de `manda`.
    for (const r of g) {
      if (r.meta.doc_id === destino) continue
      fusiones.push({
        portafolio: pf,
        doc_id_descartado: r.meta.doc_id,
        doc_id_destino: destino,
        por,
      })
    }

    // Se arrastra el registro COMPLETO y solo cambia el doc_id. El resto de
    // `meta` —la clasificacion, el origen de la fecha, la familia— es lo que
    // el reporte de la corrida cuenta: perderlo dejaria el agregado mintiendo
    // sobre con que criterio entro cada cosa.
    salida.push({ ...manda, meta: { ...manda.meta, doc_id: destino } })
  }

  // Un documento, una sola fila. Sin esto, la fila vieja (que «ya existe» por
  // su propio id) y la fase nueva fusionada escribían las dos sobre el mismo
  // documento, y el cierre podía volver a la fecha provisional.
  const porDestino = new Map<string, R>()
  for (const r of salida) {
    const previo = porDestino.get(r.meta.doc_id)
    if (!previo || masRecientePrimero(r, previo) < 0) porDestino.set(r.meta.doc_id, r)
  }

  return { registros: [...porDestino.values()], fusiones }
}

/**
 * Los portafolios de una cosecha, listos para consultar.
 *
 * En lotes de 30 porque es el tope del operador `in` de Firestore — medido
 * contra producción, no supuesto: con 31 valores responde
 * `'IN' supports up to 30 comparison values`.
 */
export const TOPE_IN_FIRESTORE = 30

export function lotesDePortafolios(
  registros: readonly RegistroConDestino[],
  tope: number = TOPE_IN_FIRESTORE,
): string[][] {
  const pfs = new Set<string>()
  for (const r of registros) {
    const pf = r.doc.radar?.portafolio
    if (typeof pf === 'string' && pf !== '') pfs.add(pf)
  }
  const todos = [...pfs]
  const lotes: string[][] = []
  for (let i = 0; i < todos.length; i += tope) lotes.push(todos.slice(i, i + tope))
  return lotes
}

/**
 * Arma el plan a partir de lo ingerido y de lo que ya hay en la colección.
 *
 * `existentes` es un mapa doc_id -> documento actual (lo que el caller leyó).
 * PURA: no lee ni escribe; solo decide.
 *
 * ── DOS LISTAS, DOS PERMISOS (4-dic-2026) ───────────────────────────────────
 * `registros` puede crear y refrescar. `soloRefresco` SOLO puede refrescar:
 * son los que el filtro de familia UNSPSC descartó, y ese filtro es de
 * nacimiento. Si no tienen documento, se cuentan en `no_creados` y no se
 * escribe nada — exactamente como el piso de $20M.
 *
 * Un `doc_id` que aparece en las DOS listas lo resuelve `registros`: esa es la
 * fase que calificó, y la que no calificó no puede pisarla. Sin esa guarda la
 * misma corrida escribiría dos veces el mismo documento, con la segunda
 * escritura decidida por la fase peor.
 */
export function planearEscritura(
  registros: readonly { doc: LicitacionDetectada; meta: { doc_id: string } }[],
  existentes: ReadonlyMap<string, Readonly<Partial<LicitacionDetectada>>>,
  hoyIso: string,
  soloRefresco: readonly {
    doc: LicitacionDetectada
    meta: { doc_id: string; clasificacion?: { senal: SenalClasificacion } }
  }[] = [],
  adopcion: IndiceAdopcion = SIN_ADOPCION,
): PlanEscritura {
  const plan: PlanEscritura = {
    crear: [], refrescar: [], sin_cambio: 0, cambios_materiales: [],
    excluidos_por_piso: { procesos: 0, valor_total: 0, por_zona: {}, valor_por_confirmar: 0 },
    nacieron_vencidas: { procesos: 0, valor_total: 0, dia_corrida: hoyIso },
    refresco_fuera_de_filtro: {
      refrescados: 0, sin_cambio: 0, no_creados: 0, por_senal: senalesEnCero(),
    },
    adopciones: { adoptados: [], dudosas: [] },
    republicados: { actualizados: [], nacidos: [], marcados: [], por_verificar: [] },
  }
  // El cruce de republicados mira SOLO los documentos que el radar creó: los
  // que vinieron del botón ya los cubre la adopción inversa, por el NTC, que es
  // identidad de verdad y no una clave aproximada.
  const repIndice = indiceRepublicacion(
    [...existentes.entries()].flatMap(([id, d]) => {
      const doc = d as Record<string, unknown>
      if (typeof doc.id_secop !== 'string' || doc.id_secop === '') return []
      if (typeof doc.estado !== 'string') return []
      return [{
        id,
        entidad: (doc.entidad as { nombre?: string } | undefined)?.nombre ?? '',
        numero_proceso: typeof doc.numero_proceso === 'string' ? doc.numero_proceso : '',
        objeto: typeof doc.objeto === 'string' ? doc.objeto : null,
        estado: doc.estado as EstadoLicitacion,
        motivo_descarte: (typeof doc.motivo_descarte === 'string'
          ? doc.motivo_descarte : null) as MotivoDescarte | null,
        salio_el: isoDeFecha(doc.revisado_en) ?? isoDeFecha(doc.actualizado_en),
      }]
    }),
  )
  const resueltos = new Set<string>()
  for (const r of registros) {
    const doc_id = r.meta.doc_id
    resueltos.add(doc_id)
    const actual = existentes.get(doc_id)
    const depto = r.doc.entidad.departamento
    if (!actual) {
      // ADOPCIÓN INVERSA, ANTES QUE CUALQUIER FILTRO DE NACIMIENTO. Un
      // documento que ya existe no se vuelve a juzgar: los filtros de cierre
      // y de piso deciden si algo NACE, y esto ya nació — lo creó una persona
      // por el botón. Preguntar primero «¿está bajo el piso?» dejaría sin
      // refrescar justo a los documentos que una persona decidió admitir.
      const ad = resolverAdopcion(adopcion, r.doc)
      if (ad.estado === 'dudosa') {
        plan.adopciones.dudosas.push({ clave: ad.clave, doc_ids: ad.doc_ids })
        continue
      }
      if (ad.estado === 'adoptado') {
        const adoptado = existentes.get(ad.doc_id)
        if (adoptado !== undefined) {
          resueltos.add(ad.doc_id)
          plan.adopciones.adoptados.push({ doc_id: ad.doc_id, por: ad.por })
          const pa = patchRadarSobreExistente(adoptado, r.doc, hoyIso)
          if (pa.cambios_materiales.length > 0) {
            plan.cambios_materiales.push({ doc_id: ad.doc_id, campos: pa.cambios_materiales })
          }
          if (hayQueEscribir(pa)) {
            plan.refrescar.push({ doc_id: ad.doc_id, patch: pa.patch, cambios: pa.cambios })
          } else plan.sin_cambio++
          continue
        }
      }
      // REPUBLICADOS: la misma entidad y el mismo número que algo que el radar
      // ya trajo. Va DESPUÉS de la adopción (que es identidad exacta por NTC) y
      // ANTES de los filtros de nacimiento, por la misma razón que la adopción:
      // si el proceso ya existe, no hay nacimiento que juzgar.
      const rep = resolverRepublicacion(repIndice, {
        entidad: r.doc.entidad.nombre,
        numero_proceso: r.doc.numero_proceso,
        objeto: r.doc.objeto,
      })
      if (rep.decision === 'actualiza') {
        const anterior = existentes.get(rep.doc_id)
        if (anterior !== undefined) {
          resueltos.add(rep.doc_id)
          plan.republicados.actualizados.push(
            { doc_id: rep.doc_id, numero_proceso: r.doc.numero_proceso })
          const pr = patchRadarSobreExistente(anterior, r.doc, hoyIso)
          if (pr.cambios_materiales.length > 0) {
            plan.cambios_materiales.push({ doc_id: rep.doc_id, campos: pr.cambios_materiales })
          }
          // EL IDENTIFICADOR SÍ SE MUEVE, y es el único campo protegido que
          // esta regla toca. Es deliberado: el aviso nuevo tiene otro
          // `id_secop`, y si el documento se quedara con el viejo, la corrida
          // de mañana volvería a no encontrarlo y entraríamos en el mismo
          // bucle que creó los pares duplicados.
          const mueveId = anterior.id_secop !== r.doc.id_secop
          const patch = mueveId
            ? { ...pr.patch, id_secop: r.doc.id_secop }
            : pr.patch
          const cambios = mueveId ? [...pr.cambios, 'id_secop (republicado)'] : pr.cambios
          if (cambios.length > 0) plan.refrescar.push({ doc_id: rep.doc_id, patch, cambios })
          else plan.sin_cambio++
          // LOS REPETIDOS SE SEÑALAN, no se fusionan ni se borran: hay más de
          // un documento del mismo proceso en la bandeja, todos con el mismo
          // objeto, y el que queda al mando es el que se acaba de refrescar.
          // Fusionarlos mezclaría dos historias y es irreversible; borrarlos
          // perdería lo que alguien hubiera escrito en el otro.
          for (const otro of rep.duplicados) {
            if (existentes.get(otro)?.republicacion != null) continue
            plan.republicados.marcados.push({
              doc_id: otro, de: rep.doc_id,
              aviso: `Posible duplicado de ${r.doc.numero_proceso}`,
            })
            plan.refrescar.push({
              doc_id: otro,
              patch: {
                republicacion: {
                  de: rep.doc_id,
                  clase: 'posible_duplicado',
                  texto: `Posible duplicado de ${r.doc.numero_proceso}`,
                },
              },
              cambios: ['republicacion (repetido en la bandeja)'],
            })
            resueltos.add(otro)
          }
          continue
        }
      }
      if (rep.decision === 'por_verificar') {
        // Varios candidatos que no dicen lo mismo: ni se crea ni se toca nada.
        // Es el mismo criterio de `adopciones.dudosas` — ante la duda, una
        // persona. Lo que no se puede hacer es elegir uno al azar.
        plan.republicados.por_verificar.push({
          numero_proceso: r.doc.numero_proceso,
          motivo: rep.motivo,
          doc_ids: [...rep.candidatos],
        })
        continue
      }
      const republicacion = rep.decision === 'crea' || rep.decision === 'actualiza'
        ? null
        : { de: rep.doc_id, clase: rep.decision, texto: rep.aviso }

      // ORDEN DELIBERADO: primero el cierre, después el piso. Cada excluido
      // se cuenta UNA sola vez — `crear + piso + vencidas` tiene que sumar
      // los candidatos nuevos, o los números de la corrida dejan de cuadrar.
      // Consecuencia honesta: en las corridas desde el 7-dic-2026 el conteo
      // del piso BAJA, porque los que estaban bajo el piso Y nacieron
      // vencidos ahora caen en el otro balde. Quien compare series entre
      // corridas tiene que mirar los dos números juntos.
      if (naceVencido(r.doc.cronograma.cierre, hoyIso)) {
        plan.nacieron_vencidas.procesos++
        plan.nacieron_vencidas.valor_total += r.doc.presupuesto_oficial
        continue
      }
      // A0: el valor que no se puede leer NO descarta en una zona con piso —
      // se cuenta y el proceso nace. Va ANTES del descarte por piso a
      // propósito: el mapeo guarda 0 ante cualquier problema, y preguntar
      // primero «¿es poco?» lo trataría como si valiera cero pesos.
      if (valorPorConfirmar(depto, r.doc.presupuesto_oficial)) {
        plan.excluidos_por_piso.valor_por_confirmar++
      } else if (bajoElPisoDeZona(depto, r.doc.presupuesto_oficial)) {
        const piso = plan.excluidos_por_piso
        piso.procesos++
        piso.valor_total += r.doc.presupuesto_oficial
        const z = zonaDe(depto)
        const celda = piso.por_zona[z]
          ?? (piso.por_zona[z] = { piso_cop: pisoDeZona(depto), procesos: 0, valor_total: 0 })
        celda.procesos++
        celda.valor_total += r.doc.presupuesto_oficial
        continue
      }
      if (republicacion === null) {
        plan.crear.push({ doc_id, doc: r.doc })
        continue
      }
      plan.crear.push({ doc_id, doc: { ...r.doc, republicacion } })
      const nota = { doc_id, de: republicacion.de, aviso: republicacion.texto }
      if (republicacion.clase === 'republicado') plan.republicados.nacidos.push(nota)
      else plan.republicados.marcados.push(nota)
      continue
    }
    const p = patchRadarSobreExistente(actual, r.doc, hoyIso)
    if (p.cambios_materiales.length > 0) {
      plan.cambios_materiales.push({ doc_id, campos: p.cambios_materiales })
    }
    if (hayQueEscribir(p)) plan.refrescar.push({ doc_id, patch: p.patch, cambios: p.cambios })
    else plan.sin_cambio++
  }

  // Los que no nacen por familia: refrescan si ya existen, y nada más.
  for (const r of soloRefresco) {
    const doc_id = r.meta.doc_id
    if (resueltos.has(doc_id)) continue
    resueltos.add(doc_id)
    const actual = existentes.get(doc_id)
    if (!actual) { plan.refresco_fuera_de_filtro.no_creados++; continue }
    const p = patchRadarSobreExistente(actual, r.doc, hoyIso)
    if (p.cambios_materiales.length > 0) {
      plan.cambios_materiales.push({ doc_id, campos: p.cambios_materiales })
    }
    if (hayQueEscribir(p)) {
      plan.refrescar.push({ doc_id, patch: p.patch, cambios: p.cambios })
      plan.refresco_fuera_de_filtro.refrescados++
      const senal = r.meta.clasificacion?.senal
      if (senal) plan.refresco_fuera_de_filtro.por_senal[senal]++
    } else {
      plan.sin_cambio++
      plan.refresco_fuera_de_filtro.sin_cambio++
    }
  }
  return plan
}

export interface ResultadoEscritura {
  creados: number
  refrescados: number
  sin_cambio: number
  cambios_materiales: { doc_id: string; campos: string[] }[]
}

/** El registro de la corrida: el agregado de la ingesta + lo que se escribió. */
export interface RegistroCorridaRadar extends ResumenCorridaRadar {
  /** El de VOLUMEN si se consultó; el de VENTANA si se detuvo antes de pedir. */
  volumen: VeredictoVolumen | VeredictoVentana
  escritura: ResultadoEscritura | null
  /** Marca que queda para la próxima corrida. */
  marca_nueva: string | null
  /** Lo que el piso de presupuesto dejó sin documento en esta corrida. */
  excluidos_por_piso: ExclusionPorPiso
  /**
   * Los que nacieron vencidos y no se crearon (11, 7-dic-2026). OPCIONAL por
   * la misma razón que el de abajo: en las corridas anteriores nadie midió
   * esto, y un cero inventado sería peor que la ausencia.
   */
  nacieron_vencidas?: ExclusionPorNacimientoVencido
  /**
   * Lo que movió el refresco de los fuera de familia. OPCIONAL: ausente en
   * las corridas anteriores al 4-dic-2026, y un registro viejo no se reescribe
   * para inventarle un cero que nadie midió.
   */
  refresco_fuera_de_filtro?: RefrescoFueraDeFiltro
  /**
   * La corrida llegó al final pero algún tramo falló o algún documento se
   * saltó. AUSENTE en las corridas sanas, a propósito.
   */
  incompleta?: true
  tramos_fallidos?: TramoCorrida[] | string[]
  saltados?: DocumentoSaltado[]
}

/**
 * Registro final de la corrida. `escritura: null` significa que la guarda de
 * volumen la detuvo — y ESO también se registra: una corrida abortada que no
 * deja rastro es indistinguible de una corrida que no encontró nada.
 */
/**
 * Los tramos, el documento saltado y la lectura del rastro viven en
 * `saludRadar.ts`, no acá: el panel necesita esas cuatro cosas y NO puede
 * importar este módulo, que arrastra el léxico y el semáforo al bundle. Se
 * re-exportan para que la Cloud Function siga teniendo una sola puerta.
 */
export {
  TRAMOS_CORRIDA, corridaIncompleta, fraseCorridaIncompleta,
} from './saludRadar'
export type { TramoCorrida, DocumentoSaltado, CorridaEnCurso } from './saludRadar'

/** Lo que un tramo que falló le agrega al registro de la corrida. */
export interface IncidentesCorrida {
  tramos_fallidos: TramoCorrida[] | string[]
  saltados: DocumentoSaltado[]
}

export function construirRegistroCorrida(
  resumen: ResumenCorridaRadar,
  volumen: VeredictoVolumen | VeredictoVentana,
  escritura: ResultadoEscritura | null,
  marca_nueva: string | null,
  excluidos_por_piso: ExclusionPorPiso,
  refresco_fuera_de_filtro?: RefrescoFueraDeFiltro,
  nacieron_vencidas?: ExclusionPorNacimientoVencido,
  incidentes?: IncidentesCorrida,
): RegistroCorridaRadar {
  // `incompleta` solo aparece cuando lo es: un `false` de adorno en cada
  // registro sano haría ruido en el historial y en la auditoría.
  const hubo = incidentes !== undefined
    && (incidentes.tramos_fallidos.length > 0 || incidentes.saltados.length > 0)
  return {
    ...resumen, volumen, escritura, marca_nueva, excluidos_por_piso,
    ...(refresco_fuera_de_filtro ? { refresco_fuera_de_filtro } : {}),
    ...(nacieron_vencidas ? { nacieron_vencidas } : {}),
    ...(hubo ? {
      incompleta: true,
      tramos_fallidos: incidentes!.tramos_fallidos,
      saltados: incidentes!.saltados,
    } : {}),
  }
}

/**
 * La marca que queda para la próxima corrida.
 *
 * Es el `hasta` de la ventana, NO el máximo de las fechas vistas: si la
 * corrida no trajo nada, el máximo sería `null` y la marca se quedaría
 * clavada, re-leyendo lo mismo para siempre. Y solo avanza si se escribió:
 * una corrida detenida por la guarda no mueve la marca, o el tramo que no
 * entró quedaría saltado sin que nadie lo note.
 *
 * Con un tope: la marca no pasa de `publicadoHasta`, la publicación más nueva
 * que la corrida cosechó. Si la fuente se queda quieta, la ventana no se corre
 * sola, y cuando vuelva de golpe nada habrá quedado por fuera. Sin filas
 * publicadas (`null`) la marca se queda donde está.
 */
export function marcaSiguiente(
  ventana: Pick<VentanaIngesta, 'hasta'>,
  escribio: boolean,
  marcaActual: string | null,
  tramosFallidos: readonly string[] = [],
  publicadoHasta?: string | null,
): string | null {
  if (!escribio) return marcaActual
  // La marca dice «hasta acá está cubierto». Si un tramo se cayó, esta ventana
  // NO quedó cubierta: moverla sería dar por leído lo que nadie leyó, y la
  // siguiente corrida arrancaría más adelante sin volver nunca por lo de hoy.
  if (tramosFallidos.length > 0) return marcaActual
  const hasta = ventana.hasta ?? marcaActual
  if (publicadoHasta === undefined || hasta === null) return hasta
  if (publicadoHasta === null) return marcaActual ?? hasta
  return publicadoHasta < hasta ? publicadoHasta : hasta
}

/** El día de la publicación más nueva de una cosecha, o `null` si no hay. */
export function ultimaPublicacion(
  filas: readonly { fecha_de_publicacion_del?: unknown }[],
): string | null {
  let max: string | null = null
  for (const f of filas) {
    const d = typeof f.fecha_de_publicacion_del === 'string'
      ? f.fecha_de_publicacion_del.slice(0, 10) : ''
    if (d !== '' && (max === null || d > max)) max = d
  }
  return max
}

/** ¿Vale la pena guardar el registro de esta corrida? Siempre. */
export function resumenLegible(r: RegistroCorridaRadar): string {
  const e = r.escritura
  const partes = [
    `modo ${r.modo}`,
    `ventana ${r.ventana.desde ?? '(sin inicio)'} → ${r.ventana.hasta ?? '(hoy)'}`,
    `${r.filas_vistas} filas / ${r.procesos_vistos} procesos`,
    `si ${r.por_veredicto.si} · probable ${r.por_veredicto.probable} · no ${r.por_veredicto.no}`,
    e
      ? `creados ${e.creados} · refrescados ${e.refrescados} · sin cambio ${e.sin_cambio}`
      : `NO SE ESCRIBIÓ: ${r.volumen.motivo ?? 'guarda de volumen'}`,
  ]
  const piso = r.excluidos_por_piso
  if (piso.procesos > 0) {
    // Por zona, porque desde A0 los pisos son dos: un total sin desglose
    // haría creer que todos salieron por el mismo número.
    const detalle = Object.entries(piso.por_zona)
      .map(([z, c]) => `${z} (piso ${fmtMoney(c.piso_cop)}) ${c.procesos}`)
      .join(' · ')
    partes.push(`bajo el piso: ${piso.procesos} (${fmtMoney(piso.valor_total)})`
      + (detalle === '' ? '' : ` — ${detalle}`))
  }
  if (piso.valor_por_confirmar > 0) {
    partes.push(`valor por confirmar (nacieron igual): ${piso.valor_por_confirmar}`)
  }
  const nv = r.nacieron_vencidas
  if (nv && nv.procesos > 0) {
    partes.push(`nacieron vencidos (cierre pasado al ${nv.dia_corrida}), `
      + `no creados: ${nv.procesos} (${fmtMoney(nv.valor_total)})`)
  }
  const rff = r.refresco_fuera_de_filtro
  if (rff && (rff.refrescados > 0 || rff.no_creados > 0)) {
    // Las señales se nombran una por una SOLO si refrescaron algo: una línea
    // con siete ceros no dice nada y tapa lo que sí pasó.
    const detalle = (Object.keys(rff.por_senal) as SenalClasificacion[])
      .filter(k => rff.por_senal[k] > 0)
      .map(k => `${k} ${rff.por_senal[k]}`)
      .join(', ')
    partes.push(`fuera de filtro: refrescados ${rff.refrescados}`
      + (detalle ? ` (${detalle})` : '')
      + ` · sin documento, no creados ${rff.no_creados}`)
  }
  if (r.descartes.con_texto_coincidente > 0) {
    partes.push(`descartados por código con texto de NEG: ${r.descartes.con_texto_coincidente}`)
  }
  if (r.observados.habrian_calificado > 0) {
    partes.push(`habrían calificado fuera del territorio: ${r.observados.habrian_calificado}`)
  }
  return partes.join(' · ')
}

// ── 4. El estado del radar: la marca, el historial y el acumulado ───────────

/**
 * UN SOLO DOCUMENTO para todo el estado del radar: `configuracion/radar_secop`.
 *
 * ── POR QUÉ UN DOC DE `configuracion` Y NO UNA COLECCIÓN NUEVA ──────────────
 *
 * Precedente de la casa: `configuracion/censo_consecutivos`, que escribe solo
 * su CF con Admin SDK y el panel LEE por el match genérico de `configuracion`
 * (`accesoSIGP`). Consecuencia práctica: **NO hace falta regla nueva**, o sea
 * un deploy menos de reglas. Una colección `corridas_radar` habría exigido su
 * propia regla de lectura sin dar nada que este documento no dé.
 *
 * El precio es el límite de 1 MB, y de ahí la forma: el REGISTRO COMPLETO solo
 * de la última corrida, un historial ACOTADO de resúmenes, y un ACUMULADO
 * monótono que sobrevive a la poda. Así la pregunta de los tres meses
 * —"¿cuántos entraron por evidencia sin texto?"— se responde con el acumulado,
 * y "¿alguno se trabajó?" con `licitaciones.radar.senal`, que vive en cada
 * documento.
 */
export interface EstadoRadar {
  /** Marca de la última corrida que SÍ escribió. `null` = nunca corrió. */
  marca: string | null
  solape_dias: number
  /** Escotilla de la guarda de volumen. La pone una persona, no la CF. */
  autorizado_manual?: boolean
  /**
   * LA CORRIDA QUE ESTÁ PASANDO AHORA, y en qué tramo va.
   *
   * Se escribe al arrancar y se BORRA al registrar la corrida. Si queda
   * puesto, es que la corrida murió: el valor dice exactamente dónde.
   * `ultima_corrida.ejecutada_en` pasa así a significar lo que siempre debió
   * significar — la última corrida COMPLETA.
   *
   * Opcional por retrocompatibilidad: no existe en el documento de estado
   * anterior a esta función.
   */
  en_curso?: CorridaEnCurso | null
  /** El registro completo de la última corrida. */
  ultima_corrida: RegistroCorridaRadar | null
  /** Historial acotado: lo justo para ver la tendencia. */
  corridas: {
    ejecutada_en: string
    resumen: string
    procesos_vistos: number
    persistidos: number
    escribio: boolean
    /** Ausente en las corridas anteriores al piso (3-dic-2026). */
    excluidos_por_piso?: ExclusionPorPiso
  }[]
  /** Totales monótonos, que sobreviven a la poda del historial. */
  acumulado: {
    corridas: number
    corridas_detenidas: number
    procesos_vistos: number
    creados: number
    refrescados: number
    /** Los que entraron por clase sin que el texto lo dijera. */
    evidencia_sin_texto: number
    /** Los que habrían calificado fuera del territorio. */
    observados_habrian_calificado: number
    /** Descartados por código aunque el léxico los reconoce. */
    descartados_con_texto: number
  }
}

/** Cuántas corridas se guardan en el historial del documento. */
export const MAX_CORRIDAS_EN_HISTORIAL = 30

export const ESTADO_RADAR_INICIAL: EstadoRadar = {
  marca: null,
  en_curso: null,
  // 14 y se queda en 14: ver `DIAS_SOLAPE_DEFECTO`. Era 45 por el plan de
  // restitución, que el 27-dic-2026 quedó sin efecto.
  solape_dias: 14,
  ultima_corrida: null,
  corridas: [],
  acumulado: {
    corridas: 0, corridas_detenidas: 0, procesos_vistos: 0, creados: 0,
    refrescados: 0, evidencia_sin_texto: 0, observados_habrian_calificado: 0,
    descartados_con_texto: 0,
  },
}

/**
 * Nuevo estado del radar tras una corrida. PURA.
 *
 * El acumulado suma SIEMPRE —incluso si la corrida se detuvo— porque lo que
 * mide es lo que el radar VIO, no lo que escribió; y `corridas_detenidas` deja
 * ver cuántas veces la guarda tuvo que intervenir. La marca la decide
 * `marcaSiguiente`, que no avanza si no se escribió.
 */
export function avanzarEstadoRadar(
  actual: Readonly<EstadoRadar> | null | undefined,
  registro: RegistroCorridaRadar,
  max = MAX_CORRIDAS_EN_HISTORIAL,
): EstadoRadar {
  const base = actual ?? ESTADO_RADAR_INICIAL
  const escribio = registro.escritura !== null
  const e = registro.escritura
  const entrada = {
    ejecutada_en: registro.ejecutada_en,
    resumen: resumenLegible(registro),
    procesos_vistos: registro.procesos_vistos,
    persistidos: e ? e.creados + e.refrescados : 0,
    escribio,
    excluidos_por_piso: registro.excluidos_por_piso,
  }
  const a = base.acumulado
  return {
    marca: registro.marca_nueva ?? base.marca,
    solape_dias: base.solape_dias,
    ...(base.autorizado_manual !== undefined
      // La escotilla se CONSUME: si alguien autorizó un volcado, no queda
      // autorizado para siempre.
      ? { autorizado_manual: false }
      : {}),
    // Cerrar la corrida ES borrar el rastro: si esta línea se ejecuta, la
    // corrida llegó al final.
    en_curso: null,
    ultima_corrida: registro,
    corridas: [entrada, ...base.corridas].slice(0, max),
    acumulado: {
      corridas: a.corridas + 1,
      corridas_detenidas: a.corridas_detenidas + (escribio ? 0 : 1),
      procesos_vistos: a.procesos_vistos + registro.procesos_vistos,
      creados: a.creados + (e?.creados ?? 0),
      refrescados: a.refrescados + (e?.refrescados ?? 0),
      evidencia_sin_texto: a.evidencia_sin_texto + registro.evidencia_sin_texto.total,
      observados_habrian_calificado:
        a.observados_habrian_calificado + registro.observados.habrian_calificado,
      descartados_con_texto:
        a.descartados_con_texto + registro.descartes.con_texto_coincidente,
    },
  }
}

/** Reporte de ingesta + plan, para que el caller no recalcule nada. */
export function cuantosCrearia(
  reporte: Pick<ReporteIngestaSecop, 'registros'>,
  existentes: ReadonlySet<string>,
  hoyIso: string,
  adopcion: IndiceAdopcion = SIN_ADOPCION,
): number {
  let n = 0
  for (const r of reporte.registros) {
    if (existentes.has(r.meta.doc_id)) continue
    // Lo que se va a ADOPTAR no se crea: contarlo acá inflaría la guarda de
    // volumen justo en la corrida que sigue a un turno del botón, y podría
    // abortar una corrida que no iba a crear nada de eso.
    if (resolverAdopcion(adopcion, r.doc).estado !== 'nada') continue
    if (bajoElPisoDeZona(r.doc.entidad.departamento, r.doc.presupuesto_oficial)) continue
    // Las MISMAS exclusiones que `planearEscritura`, y en el mismo orden: si
    // las dos cuentas se separan, la guarda de volumen decide con un número
    // que no es el que se va a escribir. Hay una prueba que las compara.
    if (naceVencido(r.doc.cronograma.cierre, hoyIso)) continue
    n++
  }
  return n
}
