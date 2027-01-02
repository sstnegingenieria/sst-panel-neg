/**
 * Mapeo de SECOP II (datos abiertos de Colombia, Socrata) al modelo de
 * `licitaciones` — sub-bloque B.1 del radar.
 *
 * FUNCIÓN PURA: recibe las filas crudas tal como las devuelve la API y
 * devuelve registros normalizados + un reporte. CERO red, CERO Firestore,
 * CERO React. Quien hace la petición es `secopConsulta.ts` (que tampoco la
 * hace: solo construye la consulta) y el escritor vendrá en su bloque.
 *
 * Dataset: `p6dx-8zbt` — "SECOP II · Procesos de Contratación" en
 * datos.gov.co. 59 columnas, todas declaradas en el encabezado
 * `X-SODA2-Fields` de cualquier respuesta.
 *
 * ── TRAMPAS DEL ORIGEN, verificadas contra la API el 09-nov-2026 ────────────
 *
 *  1. TODO LLEGA COMO TEXTO. Las columnas que Socrata declara `number`
 *     (`precio_base`, `numero_de_lotes`, `respuestas_al_procedimiento`,
 *     `valor_total_adjudicacion`) viajan en el JSON como string: `"6000000"`,
 *     `"0"`. Un `+` o una comparación numérica directa sobre ellas miente.
 *
 *  2. LAS CLAVES NULAS NO VIENEN: Socrata OMITE el campo en vez de mandarlo
 *     en `null`. Las filas de los fixtures traen entre 49 y 55 de las 59
 *     columnas. Acceder por nombre a una ausente da `undefined` en silencio
 *     — es la misma forma del defecto de `experiencia_total_smmlv`. Por eso
 *     NINGÚN nombre de campo de SECOP se escribe suelto en este archivo:
 *     todos pasan por la tabla `CAMPO_SECOP`, y el chequeo `_TODOS_LOS_CAMPOS`
 *     del final hace que agregar una columna sin traducirla NO COMPILE.
 *
 *  3. `urlproceso` es una columna de tipo `url`: llega como objeto
 *     `{ "url": "..." }`, no como string. Y a veces apunta al LOGIN genérico
 *     (`.../STS/Users/Login/Index`) en vez de al proceso — caso real:
 *     `CO1.REQ.3026940`. Se mapea verbatim y se CUENTA, porque el valor del
 *     radar es que Karen pueda abrir el pliego.
 *
 *  4. CENTINELAS DE TEXTO en vez de nulos: `"No Definido"` aparece en
 *     `nit_del_proveedor_adjudicado` (2.483 de las 3.446 filas del segmento
 *     2025), en `nombre_del_proveedor`, en `ciudad_entidad` y hasta en
 *     `departamento_entidad` (2.545 filas de las familias de NEG). Guardar la
 *     cadena sería guardar basura con apariencia de dato.
 *
 *  5. `codigo_principal_de_categoria` puede ser `'UNSPECIFIED'` —> `null`.
 *     Y NO es un caso de borde: la categoría se asigna TARDE. En octubre de
 *     2026, Bogotá + Cundinamarca con las dos modalidades de ingesta tenía
 *     2.238 filas `UNSPECIFIED` contra 21 con código `V1.*`; en mayo de 2025
 *     (mes maduro) la proporción es la inversa: 539 contra 2.344. Un filtro
 *     por familia UNSPC a nivel de API no ve los procesos NUEVOS. De ahí la
 *     tri-estado `FamiliaRup`: `familia_neg` / `fuera_de_familia` /
 *     `sin_clasificar` — lo sin clasificar se triaja, no se tira.
 *
 *  6. `proveedores_que_manifestaron` ESTÁ EN CERO EN TODO EL DATASET
 *     (`max` = 0 y `sum` = 0 sobre las 29.354 filas del filtro de ingesta).
 *     NO se mapea: `manifestaciones` queda `null`, nunca `0`. Un 0 diría
 *     "nadie manifestó interés" cuando lo cierto es "el dato no existe", y
 *     `probabilidadSorteo` se calcularía sobre una mentira.
 *     `respuestas_al_procedimiento` SÍ sirve y es la que se usa.
 *
 *  7. FECHAS FLOTANTES SIN ZONA: `'2026-10-02T00:00:00.000'`. Se interpretan
 *     como hora civil de Colombia (UTC−05:00) y salen como instante ISO
 *     (`'2026-10-02T05:00:00.000Z'`). Leerlas como UTC correría la fecha un
 *     día hacia atrás en la pantalla de Karen. Se devuelve ISO, no
 *     `Timestamp`: el módulo es puro y no toca el SDK (mismo reparto que el
 *     importador histórico).
 *     Hay filas SIN fecha de publicación — 515 en el filtro de ingesta — y un
 *     `where fecha_de_publicacion_del > marca` las excluye PARA SIEMPRE. Acá
 *     entran con `publicacion: null` y cuentan como señal.
 *
 *  8. `precio_base` trae basura real: 568 filas en CERO, 3 NEGATIVAS (la peor,
 *     −$35.272.818) y una de $11.111.111.111.111.111 — veinte veces el
 *     presupuesto de la Nación. Cero, negativo y por encima del tope se
 *     mapean a `null` y se cuentan; el cero NO se confunde con el nulo en el
 *     reporte, porque "publicaron sin presupuesto" y "el dato es absurdo" son
 *     dos problemas distintos.
 *
 *  9. UNA FILA NO ES UN PROCESO. En el filtro de ingesta de 2025 hay 3.446
 *     filas para 3.169 `id_del_proceso` distintos: los procesos con varias
 *     adjudicaciones repiten la fila. Y lo que varía entre esas filas es el
 *     PRODUCTO CARTESIANO de proveedores × valores, no la pareja real:
 *     `CO1.REQ.8973433` (7 lotes) trae 28 filas = 4 proveedores × 7 valores;
 *     `CO1.REQ.8965019` (6 lotes) trae 20 = 4 × 5. La pareja
 *     (ganador, valor) de una fila cualquiera de un proceso multi-adjudicado
 *     ES INVENTADA. Por eso `colapsarPorProceso` solo fija ganador y oferta
 *     cuando el proceso colapsa a UN proveedor y UN valor; si no, los deja en
 *     `null` y marca `adjudicacion_ambigua`.
 *
 * 10. `referencia_del_proceso` NO ES IDENTIDAD: `'SAMC-001-2025'` la usan 42
 *     entidades distintas; `'MC-001-2025'`, 29. La identidad es
 *     `id_del_proceso`, y el doc id lleva sufijo de hash sobre ese valor —la
 *     lección del importador, donde el prefijo legible colapsaba puntuación y
 *     perdió 4 registros en silencio—. Además, la guarda en tiempo de
 *     ejecución CUENTA los ids únicos antes de escribir y aborta nombrando a
 *     los culpables.
 *
 * 11. MODALIDAD SIN TILDES: existe `'Seleccion Abreviada Menor Cuantia Sin
 *     Manifestacion Interes'` (4.817 filas en el dataset, 15 en el segmento
 *     2025). DECISIÓN: ENTRA, mapeada a `menor_cuantia`. Es menor cuantía sin
 *     manifestación de interés — es decir, sin sorteo de consolidación, que es
 *     justamente la variante con MEJORES probabilidades para NEG. Cae en rojo
 *     por modalidad igual que la otra menor cuantía, así que no inunda la
 *     bandeja: queda detrás del portero. Se activa con la constante
 *     `MODALIDADES_INGESTA` de `secopConsulta.ts` — revertirla es una línea.
 *
 * ── B.1b ────────────────────────────────────────────────────────────────────
 *
 * 12. `fecha_de_ultima_publicaci` NO SIRVE DE RESPALDO DE FECHA. De las 3.785
 *     filas del territorio sin `fecha_de_publicacion_del`, las que tienen
 *     `fecha_de_ultima_publicaci` son **CERO**. Lo que sí existe:
 *     `fecha_de_recepcion_de` en 2.859 (75,5 %) y `fecha_adjudicacion` en 806.
 *     Quedan 926 sin NINGUNA fecha utilizable — esas entran MARCADAS
 *     (`origen_fecha: 'ninguna'`), nunca desaparecidas.
 *     La cadena es: publicación -> recepción de ofertas -> marcada.
 *
 * 13. CLASIFICACIÓN HÍBRIDA: el código manda cuando existe, el texto habla
 *     cuando no. Cuatro casos (B.1b):
 *       código en familia              -> `si`        (confianza alta)
 *       código presente y fuera        -> `no`
 *       sin código y el texto coincide -> `probable`  (lectura humana)
 *       sin código y el texto no       -> `no`
 *     Solo `si` y `probable` se persisten; los `no` se CUENTAN. Y el conteo
 *     incluye `descartados_con_texto_coincidente`: los que el código descartó
 *     aunque el léxico sí los reconoce. No es un detalle — de los 23 procesos
 *     que NEG ganó, 3 tienen código presente y FUERA de las tres familias
 *     (adecuación de ambientes, ferretería, subestación eléctrica) y el texto
 *     coincide en 2 de los 3. Ese contador es la medida de lo que la regla
 *     está dejando pasar.
 *
 * 14. `fecha_de_recepcion_de` ES EL CIERRE, verificado: cae 4–13 días después
 *     de la publicación y coincide con la apertura de respuestas en las
 *     mínimas cuantías. 618 filas del territorio la tienen ANTES de la
 *     publicación — inconsistencia del origen; se mapea verbatim y el
 *     cronograma queda con las dos fechas, sin corregir ninguna a mano.
 */
import type {
  AvisoFuente, AvisoRepublicacion,
  GanadorLicitacion, ModalidadLicitacion, MotivoSemaforo, OrigenFecha,
  EstadoFuenteSecop, ProcedenciaRadar, SenalClasificacion, Semaforo,
} from '../../types/sigp/licitacion'
import { admisionPorZona, calcularSemaforo } from './semaforo'
import type { MotivoAdmision } from './semaforo'
import type { EntradaSemaforo } from './semaforo'
// El nombre de la fase vive en `bandejaLicitaciones.ts`, con su docblock de
// por qué las dos condiciones son necesarias. Se IMPORTA en vez de repetir el
// literal: una copia suelta de este string es la misma trampa de deriva que
// `DEPARTAMENTOS_INGESTA` tenía (dos listas que nada obligaba a coincidir).
import { huboFaseManifestacion } from './bandejaLicitaciones'
import {
  leerObjeto, CLAVES_FAMILIAS_AJENAS,
  esObraSobreEdificacionOTorre, hablaDeEspacioPublico,
} from './filtroObjeto'
import { lugarDelObjeto } from './zonaTexto'
import {
  coincideVocabulario, TERMINOS_NEG, NEGATIVOS_NEG, VOCABULARIO_NEG_VERSION,
  coincideTelecomAlturas,
} from '../../types/sigp/vocabularioNeg'

// ── Las 59 columnas del dataset ──────────────────────────────────────────────
// Transcritas del encabezado `X-SODA2-Fields` de una respuesta real (no a
// mano: generadas del header). El comentario es el tipo que declara
// `X-SODA2-Types` — recordatorio de que `number` NO significa número en el
// JSON (trampa 1).

export const CAMPOS_SECOP = [
  'entidad',                           // text
  'nit_entidad',                       // text
  'departamento_entidad',              // text
  'ciudad_entidad',                    // text
  'ordenentidad',                      // text
  'codigo_pci',                        // text
  'id_del_proceso',                    // text
  'referencia_del_proceso',            // text
  'ppi',                               // text
  'id_del_portafolio',                 // text
  'nombre_del_procedimiento',          // text
  'descripci_n_del_procedimiento',     // text
  'fase',                              // text
  'fecha_de_publicacion_del',          // floating_timestamp
  'fecha_de_ultima_publicaci',         // floating_timestamp
  'fecha_de_publicacion_fase',         // floating_timestamp
  'fecha_de_publicacion_fase_1',       // floating_timestamp
  'fecha_de_publicacion',              // floating_timestamp
  'fecha_de_publicacion_fase_2',       // floating_timestamp
  'fecha_de_publicacion_fase_3',       // floating_timestamp
  'precio_base',                       // number
  'modalidad_de_contratacion',         // text
  'justificaci_n_modalidad_de',        // text
  'duracion',                          // number
  'unidad_de_duracion',                // text
  'fecha_de_recepcion_de',             // floating_timestamp
  'fecha_de_apertura_de_respuesta',    // floating_timestamp
  'fecha_de_apertura_efectiva',        // floating_timestamp
  'ciudad_de_la_unidad_de',            // text
  'nombre_de_la_unidad_de',            // text
  'proveedores_invitados',             // number
  'proveedores_con_invitacion',        // number
  'visualizaciones_del',               // number
  'proveedores_que_manifestaron',      // number
  'respuestas_al_procedimiento',       // number
  'respuestas_externas',               // number
  'conteo_de_respuestas_a_ofertas',    // number
  'proveedores_unicos_con',            // number
  'numero_de_lotes',                   // number
  'estado_del_procedimiento',          // text
  'id_estado_del_procedimiento',       // number
  'adjudicado',                        // text
  'id_adjudicacion',                   // text
  'codigoproveedor',                   // text
  'departamento_proveedor',            // text
  'ciudad_proveedor',                  // text
  'fecha_adjudicacion',                // floating_timestamp
  'valor_total_adjudicacion',          // number
  'nombre_del_adjudicador',            // text
  'nombre_del_proveedor',              // text
  'nit_del_proveedor_adjudicado',      // text
  'codigo_principal_de_categoria',     // text
  'estado_de_apertura_del_proceso',    // text
  'tipo_de_contrato',                  // text
  'subtipo_de_contrato',               // text
  'categorias_adicionales',            // text
  'urlproceso',                        // url
  'codigo_entidad',                    // number
  'estado_resumen',                    // text
] as const

export type CampoSecop = typeof CAMPOS_SECOP[number]

/**
 * Fila cruda de la API. Los valores son `unknown` A PROPÓSITO: el tipo no
 * puede prometer `string` cuando la columna `urlproceso` llega como objeto y
 * cualquier campo puede venir ausente (trampas 2 y 3). Todo acceso pasa por
 * los lectores de abajo, que validan antes de convertir.
 */
export type FilaSecop = { readonly [K in CampoSecop]?: unknown }

// ── La tabla de traducción: el único lugar con nombres de SECOP ──────────────

/** Destinos de nuestro modelo que se alimentan de SECOP. */
export type DestinoMapeado =
  | 'id_secop'
  | 'numero_proceso'
  | 'fase'
  | 'portafolio'
  | 'entidad.nombre'
  | 'entidad.nit'
  | 'entidad.departamento'
  | 'entidad.ciudad'
  | 'entidad.orden'
  | 'objeto'
  | 'categoria_unspsc'
  | 'categorias_secundarias'
  | 'modalidad'
  | 'presupuesto_oficial'
  | 'lotes'
  | 'cronograma.publicacion'
  | 'cronograma.cierre'
  | 'url_proceso'
  | 'ofertas_recibidas'
  | 'estado_fuente'
  | 'ganador.nit'
  | 'ganador.nombre'
  | 'oferta_ganador'

/**
 * Traducción EXPLÍCITA, en un solo sentido legible: nuestro campo <- campo de
 * SECOP. El `satisfies` hace dos trabajos a la vez:
 *  · `Record<DestinoMapeado, …>` exige que TODO destino tenga su fuente — un
 *    campo nuevo del modelo sin traducción no compila.
 *  · `…, CampoSecop>` exige que la fuente EXISTA en el dataset — un nombre
 *    mal tecleado no compila, en vez de devolver `undefined` en silencio.
 */
export const CAMPO_SECOP = {
  id_secop: 'id_del_proceso',
  numero_proceso: 'referencia_del_proceso',
  fase: 'fase',
  portafolio: 'id_del_portafolio',
  'entidad.nombre': 'entidad',
  'entidad.nit': 'nit_entidad',
  'entidad.departamento': 'departamento_entidad',
  'entidad.ciudad': 'ciudad_entidad',
  'entidad.orden': 'ordenentidad',
  objeto: 'descripci_n_del_procedimiento',
  categoria_unspsc: 'codigo_principal_de_categoria',
  categorias_secundarias: 'categorias_adicionales',
  modalidad: 'modalidad_de_contratacion',
  presupuesto_oficial: 'precio_base',
  lotes: 'numero_de_lotes',
  'cronograma.publicacion': 'fecha_de_publicacion_del',
  // Verificado contra el dato (B.1b): es la fecha de RECEPCIÓN DE OFERTAS, o
  // sea el cierre — cae entre 4 y 13 días después de la publicación y coincide
  // con `fecha_de_apertura_de_respuesta` en las mínimas cuantías. Es además el
  // respaldo de fecha cuando no hay publicación (trampa 12).
  'cronograma.cierre': 'fecha_de_recepcion_de',
  url_proceso: 'urlproceso',
  ofertas_recibidas: 'respuestas_al_procedimiento',
  // Estado que la FUENTE reporta. Se mapea desde el 4-dic-2026 — ver
  // `ESTADO_FUENTE_SECOP` para los nueve valores medidos y por qué no toca
  // `estado`.
  estado_fuente: 'estado_del_procedimiento',
  'ganador.nit': 'nit_del_proveedor_adjudicado',
  'ganador.nombre': 'nombre_del_proveedor',
  oferta_ganador: 'valor_total_adjudicacion',
} as const satisfies Record<DestinoMapeado, CampoSecop>

/**
 * Las otras 41 columnas, cada una con el motivo de NO mapearla. No es
 * documentación decorativa: el chequeo de exhaustividad del final exige que
 * cada columna del dataset esté mapeada O justificada acá.
 *
 * `Partial<Record<CampoSecop, string>>` impide justificar un campo inventado.
 */
export const CAMPOS_NO_MAPEADOS: Partial<Record<CampoSecop, string>> = {
  proveedores_que_manifestaron:
    'EN CERO EN TODO EL DATASET (max=0, sum=0 sobre 29.354 filas del filtro). '
    + 'Mapearlo pondría un 0 donde la verdad es "no se sabe" y falsearía '
    + 'probabilidadSorteo(). `manifestaciones` se captura a mano al presentar.',
  codigo_pci: 'Clasificador interno de la entidad; sin uso en el radar.',
  ppi: 'Marca de proyecto de inversión; sin uso en el radar.',
  nombre_del_procedimiento: 'Título corto; el objeto contratado va en descripci_n_del_procedimiento.',
  fecha_de_ultima_publicaci: 'Reservado para el bloque de re-lectura (detectar cambios del pliego).',
  fecha_de_publicacion_fase: 'Fecha de fase intermedia; el cronograma del radar se arma en su bloque.',
  fecha_de_publicacion_fase_1: 'Ídem.',
  fecha_de_publicacion: 'Ídem — no confundir con fecha_de_publicacion_del (trampa de nombre).',
  fecha_de_publicacion_fase_2: 'Ídem.',
  fecha_de_publicacion_fase_3: 'Ídem.',
  justificaci_n_modalidad_de: 'Texto jurídico de la modalidad; no alimenta ninguna decisión del semáforo.',
  duracion: 'Plazo de ejecución; entra cuando el radar evalúe capacidad, no ahora.',
  unidad_de_duracion: 'Unidad del anterior.',
  fecha_de_apertura_de_respuesta:
    'Apertura de ofertas. Coincide con fecha_de_recepcion_de en las mínimas '
    + 'cuantías y existe en 2.860 de las 3.785 filas sin publicación — casi las '
    + 'mismas que la de recepción. Con una basta para el respaldo de fecha; dos '
    + 'fuentes para el mismo hito son dos cosas que pueden divergir.',
  fecha_de_apertura_efectiva: 'Ídem.',
  ciudad_de_la_unidad_de: 'Unidad de contratación; la geografía del radar es la de la entidad.',
  nombre_de_la_unidad_de: 'Ídem.',
  proveedores_invitados: 'Solo tiene sentido en procesos por invitación.',
  proveedores_con_invitacion: 'Ídem.',
  visualizaciones_del: 'Métrica de la plataforma, no del proceso.',
  respuestas_externas: 'Respuestas por fuera de SECOP II; no comparable con ofertas_recibidas.',
  conteo_de_respuestas_a_ofertas: 'Observaciones a las ofertas, no ofertas.',
  proveedores_unicos_con: 'Derivado de la plataforma; ofertas_recibidas es la medida que se validó.',
  // `estado_del_procedimiento` YA NO ESTÁ ACÁ (4-dic-2026). Decía: «Estado de
  // SECOP; el del radar nace en detectada y lo mueve NEG». Era cierto en una
  // mitad y falso en la otra: el estado del DOCUMENTO sí lo mueve NEG, pero de
  // ahí no se sigue que el de la FUENTE no sirva. Si la entidad cancela el
  // proceso, no enterarse cuesta horas de propuesta sobre algo que ya no
  // existe — y 4.022 de 40.403 portafolios del filtro están Cancelado. Ahora
  // se mapea a `estado_fuente`, que es un campo APARTE y refrescable; `estado`
  // sigue protegido y sigue siendo de NEG.
  id_estado_del_procedimiento:
    'El mismo hecho que estado_del_procedimiento, en numérico. Con el texto '
    + 'basta; dos columnas para el mismo dato son dos cosas que pueden divergir.',
  adjudicado: 'Si/No — se usa como señal interna del colapso, no se persiste: '
    + 'el estado del radar lo decide NEG, y "adjudicado a otro" no es un estado nuestro.',
  id_adjudicacion: 'Id del acto de adjudicación; en multi-adjudicación se repite y no desambigua.',
  codigoproveedor: 'Código interno del proveedor ganador.',
  departamento_proveedor: 'Geografía del ganador; el radar filtra por la entidad.',
  ciudad_proveedor: 'Ídem.',
  fecha_adjudicacion: 'CANDIDATA a cronograma.adjudicacion en un bloque posterior.',
  nombre_del_adjudicador: 'Funcionario que adjudicó; dato personal sin uso (Ley 1581).',
  estado_de_apertura_del_proceso: 'Estado de la apertura en la plataforma.',
  tipo_de_contrato: 'Tipología jurídica; el radar discrimina por categoría UNSPC.',
  subtipo_de_contrato: 'Ídem.',
  codigo_entidad: 'Código interno de la entidad; el NIT es la identidad.',
  estado_resumen: 'Resumen de la fase; ver `fase`.',
}

/**
 * Exhaustividad EN TIEMPO DE COMPILACIÓN: toda columna del dataset está
 * mapeada o justificada. Si mañana SECOP agrega una columna y alguien la
 * suma a `CAMPOS_SECOP` sin darle destino ni motivo, este `const` no compila
 * y el error NOMBRA las que faltan.
 */
type CamposTraducidos = typeof CAMPO_SECOP[DestinoMapeado]
type CamposJustificados = keyof typeof CAMPOS_NO_MAPEADOS
type CamposDocumentados = CamposTraducidos | CamposJustificados
type FaltanPorDocumentar = Exclude<CampoSecop, CamposDocumentados>
const _TODOS_LOS_CAMPOS: [FaltanPorDocumentar] extends [never] ? true
  : ['columnas de SECOP sin destino ni motivo:', FaltanPorDocumentar] = true
void _TODOS_LOS_CAMPOS

// ── Lectores: nada entra sin pasar por acá ───────────────────────────────────

/** Centinelas que SECOP usa en vez de dejar el campo vacío (trampa 4). */
export const CENTINELAS_SECOP = ['NO DEFINIDO', 'NO DEFINIDA', 'N/A', 'NA', 'SIN DEFINIR'] as const

/** MAYÚSCULAS, sin tildes, espacios colapsados. */
export function norm(v: unknown): string {
  if (v === null || v === undefined) return ''
  return String(v)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
}

/** Texto tal cual, espacios colapsados. `''` si falta. */
export function texto(fila: FilaSecop, campo: CampoSecop): string {
  const v = fila[campo]
  if (v === null || v === undefined) return ''
  if (typeof v === 'object') return ''
  return String(v).replace(/\s+/g, ' ').trim()
}

/** Como `texto`, pero los centinelas y el vacío son `null` (trampa 4). */
export function textoONull(fila: FilaSecop, campo: CampoSecop): string | null {
  const s = texto(fila, campo)
  if (s === '') return null
  if ((CENTINELAS_SECOP as readonly string[]).includes(norm(s))) return null
  return s
}

/**
 * Número desde el string del alambre (trampa 1). `null` para ausente, vacío,
 * centinela y cualquier cosa que no sea número finito. No acepta separadores
 * de miles: el dataset no los usa y aceptarlos abriría la puerta a
 * interpretar '1.200' como 1200 o como 1,2.
 */
export function numeroSecop(fila: FilaSecop, campo: CampoSecop): number | null {
  const v = fila[campo]
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string') return null
  const s = v.trim()
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

/**
 * Tope de cordura del presupuesto (trampa 8). Diez billones de pesos: más que
 * cualquier contrato estatal colombiano y muy por debajo del caso real
 * encontrado ($11.111.111.111.111.111). Por encima es error de digitación,
 * no un presupuesto.
 */
export const TOPE_PRESUPUESTO_COP = 1e13

export type ProblemaPresupuesto = 'ausente' | 'cero' | 'negativo' | 'absurdo' | null

/** Clasifica el presupuesto ANTES de decidir si se guarda (trampa 8). */
export function problemaPresupuesto(n: number | null): ProblemaPresupuesto {
  if (n === null) return 'ausente'
  if (n < 0) return 'negativo'
  if (n === 0) return 'cero'
  if (n > TOPE_PRESUPUESTO_COP) return 'absurdo'
  return null
}

/**
 * ── EL PISO DE PRESUPUESTO SE MUDÓ A `semaforo.ts` (A0, 27-dic-2026) ──────
 *
 * Hasta el 27-dic-2026 acá vivía `PISO_PRESUPUESTO_COP = 20_000_000`, un
 * número único para todo el país, y `bajoElPiso(presupuesto)`, que no sabía
 * de departamentos.
 *
 * Dejaron de alcanzar: desde la decisión de Giovanny el piso DEPENDE DE LA
 * ZONA ($20M en Bogotá/Cundinamarca/Boyacá, $80M en Antioquia y el Caribe).
 * Un piso que no sabe dónde está el proceso ya no puede contestar la
 * pregunta, y dejarlo acá «por compatibilidad» sería dejar a mano la
 * respuesta equivocada.
 *
 * Ahora son `PISO_POR_ZONA_COP`, `pisoDeZona` y `bajoElPisoDeZona`, y viven
 * **al lado de las listas de zonas**, que es de donde sale el criterio. Se
 * re-exportan desde acá para que los módulos que ya importaban el piso de
 * este archivo lo sigan encontrando, sin dos fuentes de verdad.
 *
 * Sigue siendo un piso de NACIMIENTO, no de ingesta: se aplica al plan de
 * escritura (`planearEscritura`). Lo que ya está en la bandeja se sigue
 * refrescando, y el reporte de ingesta sigue viendo todo lo que SECOP trajo.
 */
export {
  PISO_POR_ZONA_COP, pisoDeZona, bajoElPisoDeZona, valorPorConfirmar,
} from './semaforo'

/** Desfase horario de Colombia: sin horario de verano desde 1993 (trampa 7). */
export const OFFSET_COLOMBIA_HORAS = -5

/**
 * Fecha flotante de Socrata (`'2026-10-02T00:00:00.000'`, sin zona) al
 * instante ISO equivalente en hora civil de Colombia. `null` si falta o no
 * tiene la forma esperada — NUNCA lanza, y nunca inventa un instante a partir
 * de algo que no se entendió.
 */
export function fechaSecopAIso(fila: FilaSecop, campo: CampoSecop): string | null {
  const s = texto(fila, campo)
  if (s === '') return null
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,3}))?)?$/.exec(s)
  if (!m) return null
  const [a, mes, dia] = [+m[1], +m[2], +m[3]]
  const [hh, mm, ss] = [+(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)]
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null
  if (hh > 23 || mm > 59 || ss > 59) return null
  if (a < 1990 || a > 2099) return null
  // Fechas que NO EXISTEN (31 de febrero): `Date.UTC` las desborda al mes
  // siguiente en silencio — '2026-02-31' saldría como 3 de marzo. Se verifica
  // el viaje de ida y vuelta de la fecha civil ANTES de aplicar el desfase.
  const civil = new Date(Date.UTC(a, mes - 1, dia))
  if (civil.getUTCFullYear() !== a || civil.getUTCMonth() !== mes - 1
      || civil.getUTCDate() !== dia) return null
  const d = new Date(Date.UTC(a, mes - 1, dia, hh - OFFSET_COLOMBIA_HORAS, mm, ss))
  if (Number.isNaN(d.getTime())) return null
  return d.toISOString()
}

/**
 * De dónde salió la fecha del proceso. Vive en el TIPO DEL DOCUMENTO
 * (`types/sigp/licitacion.ts`), porque desde el PR #252 el documento la
 * persiste dentro de `radar`. Se re-exporta aquí para no romper a quien ya la
 * importaba de este módulo — mismo trato que `SenalClasificacion`.
 */
export type { OrigenFecha } from '../../types/sigp/licitacion'

export interface FechaReferencia {
  /** ISO con zona, o `null` si el origen no trae ninguna fecha utilizable. */
  iso: string | null
  origen: OrigenFecha
}

/**
 * Fecha con la que el proceso se ubica en el tiempo (trampa 12).
 *
 * Cadena medida, no supuesta: `fecha_de_publicacion_del` ->
 * `fecha_de_recepcion_de` -> nada. `fecha_de_ultima_publicaci`, que parecía
 * el respaldo natural, está vacía en TODAS las filas sin publicación (0 de
 * 3.785), así que no entra en la cadena: un respaldo que nunca tiene dato es
 * peor que no tenerlo, porque se cita como si existiera.
 *
 * Las 926 filas que no tienen ninguna de las dos entran con
 * `origen: 'ninguna'` y el mapeo las marca. Desaparecer no es una opción.
 */
export function fechaReferencia(fila: FilaSecop): FechaReferencia {
  const pub = fechaSecopAIso(fila, CAMPO_SECOP['cronograma.publicacion'])
  if (pub !== null) return { iso: pub, origen: 'publicacion' }
  const rec = fechaSecopAIso(fila, CAMPO_SECOP['cronograma.cierre'])
  if (rec !== null) return { iso: rec, origen: 'recepcion_de_ofertas' }
  return { iso: null, origen: 'ninguna' }
}

/** URL de la columna `url` de Socrata, que llega como objeto (trampa 3). */
export function urlSecop(fila: FilaSecop, campo: CampoSecop): string {
  const v = fila[campo]
  if (typeof v === 'string') return v.trim()
  if (v && typeof v === 'object' && 'url' in v) {
    const u = (v as { url?: unknown }).url
    return typeof u === 'string' ? u.trim() : ''
  }
  return ''
}

/**
 * ¿La URL apunta al proceso o al login genérico de SECOP? (trampa 3). No
 * cambia el valor mapeado — la fidelidad manda — pero se cuenta, porque una
 * ficha sin enlace al pliego no sirve para decidir.
 */
export function esUrlGenerica(url: string): boolean {
  if (url === '') return true
  return !/noticeUID=|OpportunityDetail/i.test(url)
}

// ── Categoría UNSPC y familias del RUP de NEG ───────────────────────────────

/**
 * Familias UNSPC del RUP de NEG que entran por código:
 *  · 7210 — servicios de apoyo y mantenimiento
 *  · 7212 — construcción de edificaciones no residenciales
 *  · 7215 — servicios eléctricos, albañilería, pintura y pisos
 *  · 8110 — servicios de ingeniería civil, mecánica y eléctrica
 *
 * La 7212 está inscrita en el RUP sin adjudicación en SECOP II que la pruebe:
 * entra por decisión comercial, porque por su código se estaban perdiendo
 * adecuaciones de edificios que son trabajo de NEG.
 */
export const FAMILIAS_RUP_NEG = [
  'V1.7210', 'V1.7212', 'V1.7215', 'V1.8110',
] as const

/**
 * CLASES —no familias— con ADJUDICACIÓN PROBADA de NEG (B.1c).
 *
 * ── EL CRITERIO DE INCLUSIÓN, ESCRITO ──────────────────────────────────────
 *
 * Una clase UNSPC entra acá **cuando tiene una adjudicación probada de NEG en
 * SECOP II**. No por parecido semántico, no porque "suena a lo que hacemos":
 * por evidencia. Quien quiera agregar una clase tiene que poder nombrar el
 * proceso que NEG ganó bajo ese código.
 *
 * Y entra A NIVEL DE CLASE (6 dígitos), no de segmento (2) ni de familia (4).
 * El segmento completo trae el sector entero: medido el 09-nov-2026 sobre el
 * territorio, los segmentos 30, 31 y 83 completos habrían agregado 532
 * procesos en 2025 (+17 % sobre los «si») y 4.187 en el histórico; las tres
 * CLASES agregan 69 en 2025 (**+2,2 %**) y 550 en el histórico (+2,0 %). Ocho
 * veces menos, por la misma evidencia.
 *
 * Las tres, con el proceso que las acredita:
 *  · 301717 — vidrio, carpintería y divisiones.  `V1.30171706`, "adecuación de
 *    ambientes para programas formativos" (SENA). 3 procesos en 2025.
 *  · 311628 — ferretería y materiales.  `V1.31162800`, "suministrar elementos
 *    de ferretería para las adecuaciones de los edificios de la Facultad de
 *    Ingeniería". 54 en 2025 — el 78 % del delta; 30 de esos 54 coinciden
 *    además con el léxico (son ferretería PARA mantenimiento).
 *  · 831018 — servicios eléctricos.  `V1.83101800`, "mantenimiento correctivo
 *    y preventivo de la subestación eléctrica". 12 en 2025.
 *
 * El veredicto que producen se marca con su propia señal
 * (`codigo_en_clase_adjudicada`), así que el aporte de esta decisión se puede
 * medir corrida por corrida en vez de quedar diluido en los «si».
 */
export const CLASES_CON_ADJUDICACION_NEG = [
  'V1.301717', 'V1.311628', 'V1.831018',
] as const

/**
 * CÓDIGOS sueltos —8 dígitos— aceptados uno por uno.
 *
 * Tercer nivel, por debajo de la familia (4) y de la clase (6). Existe porque
 * la familia 43 (tecnología de la información) es ruido para NEG casi entera,
 * pero un código suyo no lo es:
 *
 *  · `43222903` — SUMINISTRO DE TORRE. Medido sobre el territorio: **4 de 4
 *    limpios**, y NEG suministra torres. Abrir la familia 43, o siquiera la
 *    clase `4322`, traería el sector de redes y telefonía completo; este código
 *    trae torres.
 *
 * Por eso la lista es de códigos y no de clases: la evidencia alcanza para el
 * código, no para lo que está encima de él.
 *
 * Los dígitos se comparan sin el prefijo de versión porque la fuente lo escribe
 * de dos formas distintas según la columna: `V1.43222903` en
 * `codigo_principal_de_categoria` y `V143222903` —sin punto— dentro de
 * `categorias_adicionales`. Comparar el literal con punto haría que el mismo
 * código entrara por una columna y no por la otra.
 */
export const CODIGOS_ACEPTADOS_NEG = ['43222903'] as const

/**
 * CLASES que quedan FUERA DEL ALCANCE de NEG, con el motivo EXACTO.
 *
 * La puerta de arriba reconoce; ésta descarta. Son clases que caen DENTRO de
 * una familia del RUP —así que sin esta lista entrarían como `si` por la vía
 * más fuerte— pero cuyo objeto no es trabajo que NEG tome.
 *
 * EL MOTIVO ES PARTE DEL DATO, no un comentario. Un descarte que dice
 * «código fuera de las familias del radar» sobre un código que SÍ está en una
 * familia es un motivo FALSO: quien audite la corrida en tres meses leería una
 * explicación que no corresponde a lo que pasó. Por eso cada clase trae la suya.
 *
 * Medido clase por clase en `docs/limpieza-puerta-clases.md` §3 sobre el
 * territorio completo (lo que ENTRA hoy, no una muestra):
 *
 *  · `721510` — Calderas y hornos. **24 entran**, 1 con una palabra del léxico,
 *    y **0 adjudicados / 0 presentados / 0 leídos-y-no**: nadie en NEG miró uno
 *    nunca.
 *  · `721542` — Instalación de instrumentación. **25 entran**, 1 con léxico,
 *    **0 / 0 / 0**.
 *
 * ⚠️ AMBAS ESTÁN EN EL RUP DE NEG (columna RUP de esa tabla = `sí`). Es decir:
 * esto NO es limpieza de ruido ajeno, es una decisión de ALCANCE — NEG está
 * inscrita para esas clases y aun así resuelve no perseguirlas. Giovanny la tomó
 * el 26-dic-2026. Se anota acá porque el día que alguien quiera revertirla, el
 * argumento en contra es ese y no «era basura».
 *
 * Lo que NO está en esta lista, y por qué:
 *  · **Extintores** — no tiene clase propia. Los 115 se reconocen por el OBJETO;
 *    por código entran 113 por familia y se reparten entre `72101516` (72, de
 *    los cuales 67 son extintor) y `72101509` (76, solo 29), y el resto por el
 *    genérico `72101500`. Vetar `72101516` alcanzaría el 58 % y **se llevaría 3
 *    contratos reales de NEG ($601 M: redes contra incendios y bombeo con
 *    planta eléctrica)**. No hay corte limpio → queda pendiente de decisión,
 *    igual que el AC (`docs/limpieza-ruido-radar.md` §2.3).
 *  · **`721512` (aire acondicionado)** — Giovanny lo quiere fuera, pero exige
 *    LISTA BLANCA: excluirlo en seco se lleva 35 procesos mixtos AC+UPS/planta/
 *    datacenter y 3 trabajos AC reales. No entra hasta que ese diseño se apruebe.
 *  · **`721545` (equipo pesado)** — estaba en el PR #333 (77 entran, 0/0/0, y
 *    NO está en el RUP) y la instrucción del 26-dic no lo nombra. No lo agrego
 *    por mi cuenta: sumar una clase es una línea, y quitarla después de haber
 *    descartado 77 procesos no se deshace.
 *
 * El veredicto lleva señal propia (`codigo_en_clase_excluida`), así que el costo
 * de esta decisión se mide corrida por corrida en vez de diluirse en los «no».
 */
export const CLASES_FUERA_DE_ALCANCE_NEG: Readonly<Record<string, string>> = {
  '721510': 'clase fuera del alcance de NEG: calderas y hornos',
  '721542': 'clase fuera del alcance de NEG: instrumentación',
}

/**
 * ¿Los dígitos caen en una clase fuera del alcance? Devuelve el MOTIVO EXACTO.
 *
 * Sobre DÍGITOS y por PREFIJO, igual que `origenCodigoPorDigitos`: la fuente
 * escribe `V1.721510…` en la columna principal y `V1721510…` —sin punto— dentro
 * de `categorias_adicionales`, y comparar el literal haría que la misma clase
 * se excluyera por una columna y no por la otra. `digitosCategoria` ya borra
 * ambos prefijos, así que acá no hay nada que normalizar aparte.
 */
export function claseFueraDeAlcance(digitos: string): string | null {
  if (digitos === '') return null
  for (const [clase, motivo] of Object.entries(CLASES_FUERA_DE_ALCANCE_NEG)) {
    if (digitos.startsWith(clase)) return motivo
  }
  return null
}

/** `V1.43222903`, `V143222903` y `43222903` -> `43222903`. */
export function digitosCategoria(categoria: string | null | undefined): string {
  if (categoria === null || categoria === undefined) return ''
  return categoria.trim().replace(/^V1\.?/i, '').replace(/\D/g, '')
}

/** El catálogo completo con el que se reconoce un código como de NEG. */
export const CATALOGO_UNSPC_NEG = {
  familias: FAMILIAS_RUP_NEG,
  clases: CLASES_CON_ADJUDICACION_NEG,
  codigos: CODIGOS_ACEPTADOS_NEG,
} as const

export const CATEGORIA_SIN_CLASIFICAR = 'UNSPECIFIED'

export type FamiliaRup = 'familia_neg' | 'fuera_de_familia' | 'sin_clasificar'

/** `'UNSPECIFIED'` y los centinelas van a `null` (trampa 5). */
export function categoriaONull(fila: FilaSecop): string | null {
  const s = textoONull(fila, CAMPO_SECOP.categoria_unspsc)
  if (s === null) return null
  if (norm(s) === CATEGORIA_SIN_CLASIFICAR) return null
  return s
}

/**
 * Los códigos SECUNDARIOS del proceso, ya partidos y limpios.
 *
 * La fuente los trae en una sola celda de texto separados por coma, y con el
 * prefijo de versión pegado sin punto (`V143222903,V172103300`). Se devuelven
 * los que tienen 8 dígitos; lo que no tenga esa forma se descarta en silencio
 * a propósito: no hay nada que decidir con media categoría.
 */
export function categoriasSecundarias(fila: FilaSecop): string[] {
  const s = textoONull(fila, CAMPO_SECOP.categorias_secundarias)
  if (s === null) return []
  const vistos = new Set<string>()
  for (const parte of s.split(',')) {
    const d = digitosCategoria(parte)
    if (d.length === 8) vistos.add(d)
  }
  return [...vistos]
}

/**
 * Tri-estado (trampa 5). `sin_clasificar` NO es lo mismo que
 * `fuera_de_familia`: el primero es "SECOP todavía no le puso código" —el
 * estado normal de un proceso recién publicado— y el segundo es un no
 * medido. Confundirlos deja al radar ciego justo en la ventana en la que
 * todavía se puede presentar.
 */
/**
 * Por qué un código se reconoce como de NEG: por familia del RUP (4 dígitos),
 * por clase con adjudicación probada (6) o por código suelto aceptado (8).
 * `null` = no se reconoce.
 */
export type OrigenCodigoNeg = 'familia' | 'clase' | 'codigo' | null

/**
 * El reconocimiento, sobre DÍGITOS y no sobre el literal.
 *
 * Un solo comparador para los tres niveles y para las dos columnas. La razón es
 * la de siempre en este archivo: dos implementaciones de la misma decisión
 * pueden divergir sin que nada avise. Y acá la divergencia ya había empezado —
 * `codigo_principal_de_categoria` trae `V1.72103300` y `categorias_adicionales`
 * trae a veces `V172103300` sin punto, así que comparar el literal
 * reconocía la misma familia en una columna y no en la otra.
 */
export function origenCodigoPorDigitos(digitos: string): OrigenCodigoNeg {
  if (digitos === '') return null
  if (FAMILIAS_RUP_NEG.some(f => digitos.startsWith(digitosCategoria(f)))) return 'familia'
  if (CLASES_CON_ADJUDICACION_NEG.some(k => digitos.startsWith(digitosCategoria(k)))) return 'clase'
  // El código suelto va de ÚLTIMO: familia y clase son más generales y, si
  // alguna vez un código aceptado cayera dentro de una de ellas, el origen
  // correcto sería el general, no éste. Y va por IGUALDAD, no por prefijo: lo
  // aceptado es el código, no la clase que lo contiene.
  if (CODIGOS_ACEPTADOS_NEG.some(k => digitos === k)) return 'codigo'
  return null
}

export function origenCodigoNeg(categoria: string | null): OrigenCodigoNeg {
  if (categoria === null) return null
  return origenCodigoPorDigitos(digitosCategoria(categoria))
}

/**
 * ¿Algún código SECUNDARIO del proceso es de NEG? Devuelve el primero que
 * reconoce, con su origen, o `null`.
 *
 * Se mira por separado del principal y NUNCA produce `si`: que una entidad haya
 * puesto nuestro trabajo como categoría secundaria dice que el proceso lo
 * incluye, no que el proceso SEA eso. Un «suministro de equipos de cómputo» con
 * `721033` de secundario tiene una obra chica adentro, y el objeto principal
 * sigue siendo computadores.
 */
export function origenEnSecundarios(
  secundarios: readonly string[] | undefined,
): { codigo: string, origen: Exclude<OrigenCodigoNeg, null> } | null {
  if (secundarios === undefined) return null
  for (const s of secundarios) {
    const d = digitosCategoria(s)
    // Una clase fuera del alcance NO rescata por la puerta de atrás. Se salta
    // ESTE secundario y se siguen mirando los demás, en vez de descartar el
    // proceso entero: un contrato puede listar `721510` de paso y además traer
    // un código nuestro de verdad, y ése sí merece el rescate.
    if (claseFueraDeAlcance(d) !== null) continue
    const o = origenCodigoPorDigitos(d)
    if (o !== null) return { codigo: d, origen: o }
  }
  return null
}

export function familiaRup(categoria: string | null): FamiliaRup {
  if (categoria === null) return 'sin_clasificar'
  return origenCodigoNeg(categoria) !== null ? 'familia_neg' : 'fuera_de_familia'
}

// ── Clasificación híbrida: código arriba, texto abajo (trampa 13) ───────────

/** Qué se hace con el proceso. Solo `si` y `probable` se persisten. */
export type VeredictoRadar = 'si' | 'probable' | 'no'

/**
 * La señal del veredicto vive en el TIPO DEL DOCUMENTO
 * (`types/sigp/licitacion.ts`), porque el documento es quien la persiste. Se
 * re-exporta aquí para no romper a quien ya la importaba de este módulo.
 */
export type { SenalClasificacion } from '../../types/sigp/licitacion'

/**
 * Departamentos que NO entran a la bandeja pero SÍ se cuentan (B.1c).
 *
 * ── HOY ESTÁ VACÍA, Y EL RASTRO SE QUEDA (4-dic-2026) ───────────────────────
 * Los dos que la ocupaban —Antioquia y Boyacá— ENTRARON al radar por decisión
 * de Giovanny del 4-dic-2026. El mecanismo se queda en pie porque es un
 * instrumento de medición y sirve para el próximo departamento que alguien
 * quiera mirar sin abrir; la lista vacía no es un olvido.
 *
 * Y se queda el texto de abajo, que es el que explica por qué la respuesta
 * había sido NO. Vale leerlo entero antes de volver a cerrar un departamento,
 * porque el umbral que fijaba —«volumen adjudicable sostenido», no conteo
 * bruto— NO es el que movió la decisión: la movió que NEG ya tiene cuadrilla
 * permanente en Tunja y Medellín y que ya ganó en los dos. La restricción que
 * el texto llamaba real (capacidad de atender, no de encontrar) se resolvió
 * por el lado de la capacidad, no por el del conteo.
 *
 * ── LO QUE DECÍA, Y SIGUE SIENDO CIERTO COMO MEDICIÓN ───────────────────────
 *
 * NEG ganó en Antioquia y Boyacá, así que la pregunta "¿deberíamos abrirlos?"
 * es legítima. La respuesta de entonces fue NO, y estaba medida, no intuida:
 * el 24 %
 * de los descartes del registro de Karen son limitación territorial MiPyme, su
 * regla de logística mata la mayoría de lo de afuera, y SOLTEC multiplicó por
 * 17 su facturación sin salir de Bogotá. Profundidad antes que amplitud.
 *
 * Pero una decisión así tiene que ser revisable con número: estos procesos se
 * clasifican igual, se marcan `fuera_de_territorio` con `habria_calificado`, y
 * el agregado de la corrida los cuenta con muestra.
 *
 * ── EL UMBRAL DE REVISIÓN ───────────────────────────────────────────────────
 *
 * ⚠ **El conteo bruto NO es el umbral.** Referencia medida al fijar esto
 * (09-nov-2026): en 2025 Antioquia + Boyacá tuvieron **1.696 procesos
 * reconocidos por código** en las modalidades de ingesta, más 1.600 sin
 * clasificar. O sea que este contador va a reportar **millares al año, no
 * centenas**, y cruzaría cualquier umbral de conteo bruto en la primera semana
 * sin decir nada útil.
 *
 * El umbral se expresa sobre algo **más fino que el conteo**: cuántos de esos
 * procesos NEG habría podido GANAR y ATENDER. Dos formas medibles, en orden de
 * preferencia:
 *
 *  1. **Adjudicables**: de los que habrían calificado, cuántos terminaron
 *     adjudicados a un proveedor de perfil comparable al de NEG —tamaño de
 *     contrato y tipo de trabajo— en vez de a un actor local grande. El
 *     dataset trae `nit_del_proveedor_adjudicado` y `valor_total_adjudicacion`,
 *     así que es una consulta, no una encuesta.
 *  2. **Ganados por competidores comparables**: los mismos NIT que hoy le
 *     ganan a NEG en Bogotá, apareciendo allá. Si los competidores que NEG ya
 *     enfrenta están facturando en Antioquia, la pregunta cambia de naturaleza.
 *
 * Mientras no haya una de esas dos medidas, el contador sirve para VER, no para
 * decidir. Lo que lo haría revisable es que la medida fina muestre volumen
 * adjudicable sostenido, no que el conteo bruto sea grande — ya sabemos que lo
 * es, y la decisión se tomó igual porque la restricción real es la capacidad de
 * atender, no la de encontrar.
 */
export const DEPARTAMENTOS_OBSERVADOS: readonly string[] = []

export interface Clasificacion {
  veredicto: VeredictoRadar
  senal: SenalClasificacion
  familia: FamiliaRup
  /** Por familia del RUP o por clase con adjudicación probada. */
  origen_codigo: OrigenCodigoNeg
  /** Términos del léxico encontrados en el objeto. Vacío si no se consultó. */
  terminos: string[]
  /**
   * `true` cuando el CÓDIGO descartó un proceso cuyo TEXTO sí reconoce el
   * léxico. Es el contador que mide lo que la regla está dejando pasar: de los
   * 23 procesos que NEG ganó, 3 caen acá — y por eso tres CLASES entraron.
   */
  descartado_con_texto_coincidente: boolean
  /**
   * El motivo EXACTO cuando el proceso salió por una clase fuera del alcance.
   * `null` en todos los demás veredictos — no es «sin motivo», es que el motivo
   * de los demás ya lo dice su señal. Existe porque una señal sola no distingue
   * «salió por calderas» de «salió por instrumentación», y el reporte de la
   * corrida necesita decir cuál para que la decisión se pueda auditar.
   */
  motivo_exclusion: string | null
  /**
   * El término de BLOQUEO que vetó el objeto, o `null`. No es decorativo: es
   * la única forma de distinguir «el texto no dijo nada» de «el texto dijo
   * algo y lo vetamos», y de auditar después si el veto estuvo bien puesto.
   */
  bloqueado_por: string | null
  /**
   * El negativo que estaba presente y NO bloqueó, porque un término fuerte se
   * le impuso. Es el único rastro de que un bloqueo estuvo a punto de tapar
   * algo que el léxico reconocía bien — y el error de un negativo no aparece
   * en ninguna otra métrica.
   */
  negativo_ignorado: string | null
  /**
   * `true` si el proceso está en un departamento OBSERVADO y habría calificado
   * de estar en el territorio. Mismo instrumento que el contador de arriba,
   * aplicado a la frontera geográfica.
   */
  habria_calificado: boolean
  /**
   * El objeto habla de INTERVENTORÍA. No excluye nada —NEG quiere entrar a
   * interventorías— y por eso no es un veredicto sino una etiqueta: la bandeja
   * las separa y avisa que hay que revisar la experiencia exigida, que es
   * donde estas se ganan o se pierden.
   *
   * Se evalúa ANTES que las familias ajenas: una interventoría de vías es
   * interventoría, no la obra de vías que no perseguimos.
   */
  es_interventoria: boolean
  /**
   * La familia ajena que se VIO en el objeto, haya decidido o no.
   *
   * Viene llena también cuando el proceso ENTRA: distingue «la familia no
   * apareció» (`null`) de «apareció de paso y se dejó pasar a propósito», que
   * es exactamente el caso que el filtro existe para no confundir. Sin esta
   * diferencia no hay forma de auditar si la regla del conector está
   * dejando entrar lo que debe.
   */
  familia_objeto: string | null
  /**
   * La señal que el proceso TENÍA antes de que el territorio lo dejara afuera.
   * Se conserva en vez de re-derivarse: re-derivar es una segunda
   * implementación de la misma decisión, y las dos pueden divergir.
   */
  senal_previa?: SenalClasificacion
  /**
   * Por qué entró o no entró por zona y presupuesto (27-dic-2026). Ausente
   * cuando no hubo departamento que evaluar. Es lo que permite contar
   * separado «bajo el umbral» de «sin presupuesto legible» de «no por
   * ahora»: los tres salen con la misma señal `fuera_de_territorio`.
   */
  motivo_admision?: MotivoAdmision
}

/**
 * Clase `721410`, construcción de carreteras: la entidad mete ahí los andenes y
 * el espacio público junto con las vías.
 */
const CLASE_CARRETERAS = '721410'

/**
 * Clase `721411`, pavimentación: ahí también aparecen andenes y parques.
 */
const CLASE_PAVIMENTACION = '721411'

/**
 * ¿Un proceso de código ajeno se queda a la vista? En carreteras, solo si habla
 * de espacio público —vías y pavimento no—; en el resto, si es obra sobre una
 * edificación o una torre de telecomunicaciones, y en pavimentación también si
 * habla de espacio público.
 */
function obraQueNoSeBota(digitos: string, objeto: string | null | undefined): boolean {
  if (digitos.startsWith(CLASE_CARRETERAS)) return hablaDeEspacioPublico(objeto)
  if (digitos.startsWith(CLASE_PAVIMENTACION) && hablaDeEspacioPublico(objeto)) return true
  return esObraSobreEdificacionOTorre(objeto)
}

/**
 * Clasifica un proceso con las dos señales.
 *
 * El código UNSPC MANDA cuando existe —es un dato estructurado, declarado por
 * la entidad— y el texto solo habla cuando no hay código, que es el caso
 * normal de lo recién publicado. El orden no es negociable: si el texto pudiera
 * sobreponerse al código, un "mantenimiento de software" entraría por la
 * palabra MANTENIMIENTO.
 *
 * La única excepción no le gana al código, solo evita que bote: con un código
 * ajeno, un objeto de obra entra como «Por verificar» (`obraQueNoSeBota`).
 *
 * `terminos` y `negativos` se inyectan para que el léxico pueda venir del
 * documento de configuración o del paquete, sin que este módulo sepa de dónde.
 * Los DOS, juntos: si solo se inyectaran los términos, un documento más nuevo
 * clasificaría con sus propias palabras y con los bloqueos del bundle — dos
 * versiones del léxico mezcladas en la misma decisión, sin que nada avise.
 */
export function clasificarProceso(
  categoria: string | null,
  objeto: string | null | undefined,
  terminos: readonly string[],
  contexto?: {
    departamento?: string
    secundarios?: readonly string[]
    /** Nombre de quien contrata: decide la interventoría del Invías. */
    entidad?: string
    /**
     * El presupuesto TAL COMO QUEDA EN EL DOCUMENTO (0 ante cualquier
     * problema de lectura). Omitirlo significa «no preguntes por el umbral»,
     * no «vale cero» — ver el bloque de la frontera, abajo.
     */
    presupuesto?: number
    /** Año para el umbral. Por defecto, el año en curso en Bogotá. */
    anio?: number
  },
  negativos: readonly string[] = NEGATIVOS_NEG,
): Clasificacion {
  const familia = familiaRup(categoria)
  const origen_codigo = origenCodigoNeg(categoria)
  const secundario = origenEnSecundarios(contexto?.secundarios)
  const { coincide, terminos: hallados, bloqueado_por, negativo_ignorado } =
    coincideVocabulario(objeto, terminos, negativos)
  // El segundo idioma del oficio. Solo se consulta en la vía del secundario:
  // no abre ninguna puerta por sí solo, ni cambia lo que ya entraba.
  const telecom = coincideTelecomAlturas(objeto)
  // Se lee ARRIBA, antes de `base`, porque la marca de interventoría viaja en
  // todas las ramas. Declararlo junto a su puerta de salida lo dejaría en la
  // zona muerta temporal de `base`: un `const` usado antes de su línea rompe
  // el módulo AL CARGAR, no al llamar, y no hay test que lo vea venir.
  const objetoLeido = leerObjeto(objeto, {
    delBuscador: true, entidad: contexto?.entidad,
  })

  const base = {
    familia, origen_codigo, habria_calificado: false,
    bloqueado_por, negativo_ignorado, motivo_exclusion: null,
    // Viaja en TODAS las ramas, incluidas las que descartan: la marca
    // describe el objeto, no el veredicto. Una interventoría descartada por
    // territorio sigue siendo una interventoría, y el conteo de la corrida
    // tiene que poder decirlo.
    es_interventoria: objetoLeido.es_interventoria,
    familia_objeto: objetoLeido.familia,
  }
  let v: Clasificacion

  // En una clase o código que entró porque NEG ya lo ganó («adquisición de
  // elementos de ferretería…»), que el objeto sea una compra no lo descarta:
  // lo mira una persona.
  const compraEnClaseGanada = objetoLeido.veredicto === 'fuera_por_objeto'
    && objetoLeido.familia === 'compras'
    && (origen_codigo === 'clase' || origen_codigo === 'codigo')
  const dudaDelObjeto = objetoLeido.veredicto === 'por_verificar' || compraEnClaseGanada

  // ── LA PUERTA DE SALIDA, ANTES QUE TODO LO DEMÁS ──
  //
  // Va PRIMERO porque estas clases están DENTRO de una familia del RUP: si se
  // evaluara después, la rama de familia ya habría dicho `si` y no habría nada
  // que excluir. Es el único punto del orden donde el código principal puede
  // perder contra una decisión de alcance, y es deliberado.
  //
  // El texto no la levanta. Que el objeto hable nuestro idioma no cambia que la
  // clase esté fuera del alcance — si lo cambiara, la exclusión no serviría de
  // nada justo en los casos que la motivaron. Lo que SÍ se conserva es
  // `descartado_con_texto_coincidente`, para poder medir cuántos de estos
  // descartes traían palabras del léxico: ese número es el costo de la decisión,
  // y se mide, no se supone.
  const motivoExclusion = claseFueraDeAlcance(digitosCategoria(categoria))
  if (motivoExclusion !== null) {
    v = {
      ...base,
      veredicto: 'no',
      senal: 'codigo_en_clase_excluida',
      motivo_exclusion: motivoExclusion,
      terminos: hallados,
      descartado_con_texto_coincidente: coincide,
    }
  } else if (objetoLeido.veredicto === 'fuera_por_objeto' && !compraEnClaseGanada) {
    // ── LA SEGUNDA PUERTA DE SALIDA: EL OBJETO ──
    //
    // Va en el mismo lugar que la de clase y por la misma razón: si se
    // evaluara después de `familia_neg`, un «mantenimiento de ascensores»
    // declarado en ingeniería civil ya habría dicho `si` y no habría nada que
    // excluir. Aquí el TEXTO puede ganarle al código, y es el único punto
    // donde eso pasa a propósito: el código dice bajo qué clase se contrata,
    // el objeto dice QUÉ se contrata, y para el ruido de la bandeja manda el
    // segundo.
    //
    // Solo la DECISIÓN sale por aquí. La duda (`por_verificar`) sigue el camino
    // normal y, si el proceso iba a nacer, nace en «Por verificar».
    //
    // `descartado_con_texto_coincidente` se conserva por el mismo motivo que
    // en la puerta de clase: es el costo medible de la decisión. Un proceso
    // que el léxico reconocía y el objeto expulsó es exactamente lo que el
    // área comercial va a querer revisar.
    v = {
      ...base,
      veredicto: 'no',
      senal: 'objeto_fuera_de_alcance',
      motivo_exclusion: objetoLeido.motivo,
      terminos: hallados,
      descartado_con_texto_coincidente: coincide,
    }
  } else if (familia === 'familia_neg') {
    v = {
      ...base,
      veredicto: 'si',
      // Tres señales distintas y no una: familia del RUP, clase con el texto
      // de acuerdo, y clase SIN que el texto diga nada (los de ferretería
      // pura, que entran por evidencia). Así el aporte de cada decisión se
      // mide por separado corrida por corrida.
      // El código suelto comparte señal con la clase: los dos son la misma
      // jugada —una aceptación angosta por debajo de la familia— y lo que los
      // distingue ya viaja en `origen_codigo`, que se persiste. Una señal más
      // partiría el cajón en dos sin que nadie necesite mirarlo partido.
      senal: (origen_codigo === 'clase' || origen_codigo === 'codigo')
        ? (coincide ? 'codigo_en_clase_con_texto' : 'codigo_en_clase_sin_texto')
        : 'codigo_en_familia',
      terminos: hallados,
      descartado_con_texto_coincidente: false,
    }
  } else if (secundario !== null && (coincide || telecom.coincide)) {
    // ── EL RESCATE POR CÓDIGO SECUNDARIO: CÓDIGO **Y** TEXTO ──
    //
    // El principal no es de NEG (o no existe todavía), pero la entidad declaró
    // trabajo nuestro en una categoría secundaria Y el objeto habla nuestro
    // idioma. Entra en el cajón de MENOR confianza: `probable`, nunca `si`.
    //
    // Por qué `probable` y no `si`: un secundario dice que el proceso INCLUYE
    // esto, no que SEA esto. El caso que abrió la puerta —un mantenimiento de
    // torres con `721033` de secundario— es trabajo real; pero por la misma
    // vía entra un suministro de equipos que de paso instala un tablero. Los
    // dos merecen mirarse; ninguno merece el mismo cajón que un proceso cuyo
    // código principal ya es nuestro.
    //
    // POR QUÉ EL TEXTO VALE EN DOS IDIOMAS: el léxico de NEG se derivó de los
    // contratos ganados y habla de mantenimiento de edificaciones; torres,
    // antenas, mástiles y líneas de vida no traen ninguno de sus términos. Con
    // el freno solo en ese léxico quedaban afuera procesos que son el oficio de
    // NEG —el propio caso que abrió esto entre ellos—, así que el texto se
    // acepta en cualquiera de los dos. Giovanny lo decidió el 20-dic-2026.
    //
    // POR QUÉ SE EXIGE TEXTO, y no basta el código secundario:
    // se midió antes de desplegar. Solo con el secundario entraban 2.052
    // procesos/año en territorio sobre el piso —un 50 % más de lo que la
    // bandeja persiste hoy— y 74,7 % de ellos no traía una sola palabra del
    // léxico. Lo que llegaba de más grande eran obras mayores donde la entidad
    // listó `811015` (ingeniería civil) entre las categorías del contrato:
    // plantas de tratamiento y comandos de policía de decenas de miles de
    // millones, muy por encima de lo que NEG puede tomar. Exigir también el
    // texto deja el cajón en ~503/año. Giovanny lo decidió así el 20-dic-2026;
    // la medición está en `docs/escape-telecom-secundarios.md` §4.
    //
    // Si el secundario coincide y el texto NO, el proceso cae por su código
    // principal (`codigo_fuera_de_familia`) y queda contado ahí: no se
    // descarta en silencio.
    //
    // Va DESPUÉS de la familia y ANTES del texto solo, que es el orden de
    // fuerza de la evidencia: código principal, código secundario + palabras,
    // palabras solas.
    v = {
      ...base,
      veredicto: 'probable',
      senal: 'codigo_en_secundarios',
      terminos: hallados,
      descartado_con_texto_coincidente: false,
    }
  } else if (familia === 'fuera_de_familia'
      && obraQueNoSeBota(digitosCategoria(categoria), objeto)) {
    // ── EL CÓDIGO AJENO NO BASTA PARA BOTAR ──
    // El objeto dice que es trabajo de edificación, de torre o de espacio
    // público: entra a «Por verificar» para que una persona lo lea.
    v = {
      ...base,
      veredicto: 'probable',
      senal: 'obra_con_codigo_ajeno',
      terminos: hallados,
      descartado_con_texto_coincidente: false,
    }
  } else if (familia === 'fuera_de_familia') {
    v = {
      ...base,
      veredicto: 'no',
      senal: 'codigo_fuera_de_familia',
      terminos: hallados,
      descartado_con_texto_coincidente: coincide,
    }
  } else if (coincide) {
    // Sin código: el texto es la única señal.
    v = {
      ...base,
      veredicto: 'probable',
      senal: 'texto_coincide',
      terminos: hallados,
      descartado_con_texto_coincidente: false,
    }
  } else if (bloqueado_por !== null && hallados.length > 0) {
    // Sin código, el texto coincidía, y un término de bloqueo lo vetó. Los
    // términos hallados SE CONSERVAN: vaciarlos ahorraría una línea y borraría
    // la evidencia de qué palabra del léxico trajo esto hasta acá.
    //
    // `hallados.length > 0` no es defensivo: un bloqueo sobre un objeto que
    // NINGÚN término reconoció no cambió el resultado —no iba a entrar igual—
    // y marcarlo como vetado le atribuiría un efecto que no tuvo. Eso cae en
    // `sin_codigo_ni_texto`, que es la verdad.
    v = {
      ...base,
      veredicto: 'no',
      senal: 'texto_vetado',
      terminos: hallados,
      descartado_con_texto_coincidente: false,
    }
  } else {
    v = {
      ...base,
      veredicto: 'no',
      senal: 'sin_codigo_ni_texto',
      terminos: [],
      descartado_con_texto_coincidente: false,
    }
  }

  // ── El objeto que no permite decidir NACE para que alguien lo lea ──
  // Solo si el resto de la evidencia ya lo traía: una duda sobre el objeto no
  // mete un código ajeno sin ninguna palabra nuestra.
  if (dudaDelObjeto && sePersiste(v.veredicto)) {
    v = { ...v, veredicto: 'probable', senal: 'objeto_por_verificar' }
  }

  // ── La frontera geográfica se aplica DESPUÉS, y deja huella ──
  // El orden importa: primero se decide si el proceso califica por lo que es,
  // y solo entonces el territorio lo deja afuera. Al revés no habría nada que
  // contar — y lo que se cuenta es exactamente "qué estamos dejando pasar".
  //
  // ── 27-dic-2026: la frontera dejó de ser solo geográfica ────────────────
  // En el resto del país el territorio ya no alcanza: hace falta superar el
  // umbral de limitación a MiPymes. La decisión completa vive en
  // `admisionPorZona` (`semaforo.ts`), que es el único lugar donde está, y
  // acá solo se aplica. La SEÑAL sigue siendo `fuera_de_territorio` —no se
  // inventó una nueva— porque se guarda en `radar.senal` de cada documento y
  // una señal nueva habría obligado a tocar labels, pantalla y los documentos
  // ya escritos. El POR QUÉ exacto viaja aparte, en `motivo_admision`: es lo
  // que permite contar separado «no entró por plata» de «no entró por
  // departamento» de «no se pudo leer el presupuesto».
  // ── El departamento vacío SIGUE PASANDO, y es una decisión de antes ──────
  // El mapeo convierte el centinela `"No Definido"` de la fuente en `''` (ver
  // CENTINELAS_SECOP), y la guarda lo deja pasar desde antes de esta
  // ampliación: «descartar por eso sería perder procesos del territorio por un
  // dato que falta» (hay un test que lo fija). NO SE TOCÓ acá, aunque tiente:
  // es un criterio que alguien decidió y la ampliación del 27-dic-2026 no vino
  // a cambiarlo.
  //
  // Por qué no urge: la consulta pide los departamentos UNO POR UNO (listas
  // positivas, nunca un «todos menos»), así que el centinela no llega por el
  // radar — en la ventana medida del 12-nov al 27-dic-2026 son 390 filas que
  // simplemente no se piden. La vía que sí lo trae es una importación manual.
  // Queda como pregunta abierta para Giovanny, no como cambio silencioso.
  // El departamento que NOMBRA EL OBJETO puede sacar lo que el de la entidad
  // dejaba entrar: una sede en Caquetá contratada desde Bogotá se ejecuta en
  // Caquetá. No al revés: un nombre propio («Alto Magdalena») metería procesos
  // de afuera. Sin departamento en el contexto no se juzga el territorio (ver
  // `actosRadar`).
  const deEntidad = contexto?.departamento
  if (deEntidad !== undefined) {
    // Presupuesto AUSENTE en el contexto no es lo mismo que presupuesto cero.
    // Cuando el llamador no lo pasa (el conteo de `actosRadar`, por ejemplo)
    // la pregunta del umbral no se puede hacer, y entonces se juzga solo por
    // territorio, como antes del 27-dic. Un `0` explícito SÍ significa «no se
    // pudo leer» y en el resto del país deja el proceso afuera.
    const juzgar = (departamento: string) => admisionPorZona({
      departamento,
      presupuesto: contexto?.presupuesto ?? Number.POSITIVE_INFINITY,
      anio: contexto?.anio ?? anioDeHoy(),
    })
    const porEntidad = deEntidad === '' ? null : juzgar(deEntidad)
    const delObjeto = porEntidad?.entra === false
      ? null : lugarDelObjeto(objeto).departamento
    const admision = delObjeto === null ? porEntidad : juzgar(delObjeto)
    if (admision === null) return v
    if (!admision.entra) {
      return {
        ...v,
        veredicto: 'no',
        senal: 'fuera_de_territorio',
        senal_previa: v.senal,
        habria_calificado: sePersiste(v.veredicto),
        motivo_admision: admision.motivo,
      }
    }
    return { ...v, motivo_admision: admision.motivo }
  }
  return v
}

/**
 * El año con el que se evalúa el umbral cuando nadie lo dice: el de hoy en
 * Colombia. No `new Date().getFullYear()` a secas — el 31 de diciembre a las
 * 7 p. m. en Bogotá ya es 1 de enero en UTC, y el umbral del año entrante
 * todavía no está publicado.
 */
export function anioDeHoy(ahora: Date = new Date()): number {
  const bogota = new Date(ahora.getTime() - 5 * 60 * 60 * 1000)
  return bogota.getUTCFullYear()
}

/** ¿Es un departamento de los que se observan sin abrir? */
export function esDepartamentoObservado(departamento: string): boolean {
  const n = norm(departamento)
  return DEPARTAMENTOS_OBSERVADOS.some(d => norm(d) === n)
}

/** Veredictos que producen documento. El resto se cuenta y se tira. */
export const VEREDICTOS_PERSISTIBLES: readonly VeredictoRadar[] = ['si', 'probable']

export const sePersiste = (v: VeredictoRadar): boolean =>
  (VEREDICTOS_PERSISTIBLES as readonly string[]).includes(v)

// ── Estado del procedimiento en la FUENTE ────────────────────────────────────

/**
 * Los NUEVE valores que `estado_del_procedimiento` toma en el dataset,
 * medidos con un `group by` sobre la colección completa el 4-dic-2026, con su
 * volumen y sin un solo nulo (suman 9.115.792, el total exacto del conjunto):
 *
 *   Seleccionado 5.385.802 · Publicado 2.917.967 · Evaluación 577.657 ·
 *   **Cancelado 158.834** · Borrador 41.379 · Abierto 22.395 ·
 *   Aprobado 7.610 · En aprobación 3.980 · Suspendido 168.
 *
 * Y dentro del filtro del radar —los cuatro departamentos, las modalidades de
 * ingesta, 12 meses— **4.022 portafolios de 40.403 están Cancelado**: uno de
 * cada diez. No es un caso de borde.
 *
 * Se indexa por el texto NORMALIZADO, como `MODALIDAD_SECOP`, porque la
 * trampa de las tildes ya costó una medición entera: un `LIKE '%MENOR
 * CUANTIA%'` tecleado sin tildes devolvió 69 filas donde había 9.426.
 */
export const ESTADO_FUENTE_SECOP: Record<string, EstadoFuenteSecop> = {
  'SELECCIONADO': 'seleccionado',
  'PUBLICADO': 'publicado',
  'EVALUACION': 'evaluacion',
  'CANCELADO': 'cancelado',
  'BORRADOR': 'borrador',
  'ABIERTO': 'abierto',
  'APROBADO': 'aprobado',
  'EN APROBACION': 'en_aprobacion',
  'SUSPENDIDO': 'suspendido',
}

/**
 * Traduce el estado crudo de SECOP. `null` cuando no viene o cuando llega un
 * valor que no está en los nueve medidos — un valor nuevo NO se inventa como
 * «desconocido» dentro del vocabulario: se deja en `null` y el campo dice la
 * verdad, que es que no se pudo leer.
 */
export function estadoFuenteDe(crudo: string | null | undefined): EstadoFuenteSecop | null {
  if (crudo === null || crudo === undefined || crudo.trim() === '') return null
  return ESTADO_FUENTE_SECOP[norm(crudo)] ?? null
}

// ── Modalidad ────────────────────────────────────────────────────────────────

/**
 * Las 17 modalidades que existen en el dataset, medidas con un `group by`
 * sobre la colección completa el 09-nov-2026 (con su volumen):
 *
 *   Contratación directa 4.237.176 · Contratación régimen especial 3.727.856 ·
 *   Mínima cuantía 433.767 · Selección Abreviada de Menor Cuantía 235.373 ·
 *   Selección abreviada subasta inversa 213.442 · Solicitud de información a
 *   los Proveedores 175.128 · Contratación régimen especial (con ofertas)
 *   138.280 · Contratación Directa (con ofertas) 123.826 · Licitación pública
 *   63.723 · Concurso de méritos abierto 43.852 · Licitación pública Obra
 *   Publica 32.045 · Licitación Pública Acuerdo Marco de Precios 11.249 ·
 *   Seleccion Abreviada Menor Cuantia Sin Manifestacion Interes 4.817 ·
 *   Subasta de prueba 4.791 · Enajenación de bienes con subasta 926 ·
 *   Enajenación de bienes con sobre cerrado 855 · Concurso de méritos con
 *   precalificación 55.
 *
 * El mapa se indexa por el texto NORMALIZADO para que una tilde perdida no
 * cambie el veredicto (SECOP no es consistente: la variante sin tildes de la
 * trampa 11 es el caso probado).
 */
export const MODALIDAD_SECOP: Record<string, ModalidadLicitacion> = {
  'MINIMA CUANTIA': 'minima_cuantia',
  'SELECCION ABREVIADA DE MENOR CUANTIA': 'menor_cuantia',
  // Trampa 11: menor cuantía SIN manifestación de interés — entra.
  'SELECCION ABREVIADA MENOR CUANTIA SIN MANIFESTACION INTERES': 'menor_cuantia',
  'SELECCION ABREVIADA SUBASTA INVERSA': 'seleccion_abreviada',
  'LICITACION PUBLICA': 'licitacion_publica',
  'LICITACION PUBLICA OBRA PUBLICA': 'licitacion_publica',
  'LICITACION PUBLICA ACUERDO MARCO DE PRECIOS': 'licitacion_publica',
  'CONTRATACION REGIMEN ESPECIAL': 'regimen_especial',
  'CONTRATACION REGIMEN ESPECIAL (CON OFERTAS)': 'regimen_especial',
  // Las que no tienen equivalente en el vocabulario del módulo caen en 'otra'
  // de forma EXPLÍCITA, no por el fallback: así se distingue "no aplica" de
  // "apareció una modalidad nueva y nadie la vio".
  'CONTRATACION DIRECTA': 'otra',
  'CONTRATACION DIRECTA (CON OFERTAS)': 'otra',
  'CONCURSO DE MERITOS ABIERTO': 'otra',
  'CONCURSO DE MERITOS CON PRECALIFICACION': 'otra',
  'SOLICITUD DE INFORMACION A LOS PROVEEDORES': 'otra',
  'SUBASTA DE PRUEBA': 'otra',
  'ENAJENACION DE BIENES CON SUBASTA': 'otra',
  'ENAJENACION DE BIENES CON SOBRE CERRADO': 'otra',
}

export interface ResultadoModalidad {
  modalidad: ModalidadLicitacion
  /** Texto exacto del origen, para auditar. */
  crudo: string
  /** `true` si el texto no está en el mapa: cae en 'otra' y se reporta. */
  imprevista: boolean
}

export function mapearModalidadSecop(fila: FilaSecop): ResultadoModalidad {
  const crudo = texto(fila, CAMPO_SECOP.modalidad)
  const conocida = MODALIDAD_SECOP[norm(crudo)]
  return conocida !== undefined
    ? { modalidad: conocida, crudo, imprevista: false }
    : { modalidad: 'otra', crudo, imprevista: true }
}

// ── Doc id libre de colisión ─────────────────────────────────────────────────

/**
 * Doc id determinístico de un proceso de SECOP.
 *
 * ⚠ EL PREFIJO LEGIBLE NO ES IDENTIDAD — misma lección que `docIdHistorico`:
 * colapsa toda la puntuación a `_`, así que dos `id_del_proceso` distintos
 * podrían compartir prefijo. El sufijo es el hash del id EXACTO, de modo que
 * el id sigue siendo determinístico (re-ingerir ACTUALIZA, no duplica) pero
 * dos procesos distintos jamás caen en el mismo documento.
 *
 * `hash` se inyecta porque este módulo es puro y no importa `node:crypto`.
 */
export function docIdSecop(idProceso: string, hash: (s: string) => string): string {
  const legible = idProceso
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 100)
  return `secop_${legible}_${hash(idProceso.trim())}`
}

// ── Colapso de filas a procesos (trampa 9) ───────────────────────────────────

export interface GanadorSecop {
  nombre: string
  nit: string | null
}

export interface ProcesoColapsado {
  id_secop: string
  /** Fila representante: la primera del grupo, para los campos estables. */
  representante: FilaSecop
  /** Cuántas filas trajo la API para este proceso. */
  filas: number
  /** Parejas (nit, nombre) distintas vistas en el grupo. */
  proveedores: number
  /** Valores de adjudicación distintos vistos en el grupo. */
  valores: number
  /**
   * Ganador SOLO si el proceso colapsa a un proveedor y un valor. Con varias
   * adjudicaciones la pareja de cualquier fila es un producto cartesiano
   * (trampa 9): preferimos no saber a inventar.
   */
  ganador: GanadorSecop | null
  oferta_ganador: number | null
  adjudicacion_ambigua: boolean
  /** Campos estables que NO coincidieron entre las filas del grupo. */
  campos_divergentes: CampoSecop[]
}

/** Campos que deben ser iguales en todas las filas de un mismo proceso. */
const CAMPOS_ESTABLES: CampoSecop[] = [
  CAMPO_SECOP.numero_proceso,
  CAMPO_SECOP['entidad.nombre'],
  CAMPO_SECOP['entidad.nit'],
  CAMPO_SECOP['entidad.departamento'],
  CAMPO_SECOP.objeto,
  CAMPO_SECOP.modalidad,
  CAMPO_SECOP.presupuesto_oficial,
  CAMPO_SECOP['cronograma.publicacion'],
]

/**
 * Agrupa las filas por `id_del_proceso` — la identidad real (trampa 10) — y
 * deja un registro por proceso. Las filas sin id se devuelven aparte: sin
 * identidad no hay documento posible.
 */
export function colapsarPorProceso(filas: readonly FilaSecop[]): {
  procesos: ProcesoColapsado[]
  sin_identidad: number
} {
  const grupos = new Map<string, FilaSecop[]>()
  let sin_identidad = 0

  for (const f of filas) {
    const id = texto(f, CAMPO_SECOP.id_secop)
    if (id === '') { sin_identidad++; continue }
    const g = grupos.get(id)
    if (g) g.push(f)
    else grupos.set(id, [f])
  }

  const procesos: ProcesoColapsado[] = []
  for (const [id_secop, g] of grupos) {
    const representante = g[0]

    const parejas = new Set<string>()
    const valores = new Set<number>()
    for (const f of g) {
      const nombre = textoONull(f, CAMPO_SECOP['ganador.nombre'])
      const nit = textoONull(f, CAMPO_SECOP['ganador.nit'])
      if (nombre !== null || nit !== null) parejas.add(`${nit ?? ''}|${nombre ?? ''}`)
      const v = numeroSecop(f, CAMPO_SECOP.oferta_ganador)
      if (v !== null && v > 0) valores.add(v)
    }

    const unico = parejas.size === 1 && valores.size <= 1
    const ambigua = parejas.size > 1 || valores.size > 1

    let ganador: GanadorSecop | null = null
    let oferta_ganador: number | null = null
    if (unico) {
      const nombre = textoONull(representante, CAMPO_SECOP['ganador.nombre'])
      if (nombre !== null) {
        ganador = { nombre, nit: textoONull(representante, CAMPO_SECOP['ganador.nit']) }
      }
      const [v] = [...valores]
      oferta_ganador = v ?? null
    }

    const campos_divergentes = CAMPOS_ESTABLES.filter(c => {
      const vistos = new Set(g.map(f => JSON.stringify(f[c] ?? null)))
      return vistos.size > 1
    })

    procesos.push({
      id_secop,
      representante,
      filas: g.length,
      proveedores: parejas.size,
      valores: valores.size,
      ganador,
      oferta_ganador,
      adjudicacion_ambigua: ambigua,
      campos_divergentes,
    })
  }

  return { procesos, sin_identidad }
}

// ── La forma de lo que entra ─────────────────────────────────────────────────

/**
 * Registro listo para escribir. Es un SUBCONJUNTO ESTRICTO de `Licitacion`
 * (los campos que el radar puede conocer), con las fechas como ISO: el
 * escritor las convierte a `Timestamp`. Los metadatos del acto de ingesta van
 * aparte, en `MetaIngesta`, para no contaminar el documento con campos que el
 * modelo no declara.
 */
export interface LicitacionDetectada {
  consecutivo: ''
  numero_proceso: string
  id_secop: string
  origen: 'secop_ii'
  url_proceso: string
  entidad: {
    nombre: string
    nit: string
    orden: string
    departamento: string
    ciudad: string
  }
  objeto: string
  categoria_unspsc: string | null
  modalidad: ModalidadLicitacion
  /** `null` cuando el origen trae cero, negativo o absurdo (trampa 8). */
  /**
   * EL CENTINELA DE LA COLECCION ES 0, NO null. `Licitacion` lo declara
   * `number` y TODOS sus lectores usan `> 0` / `<= 0` como "no hay dato":
   * `pctNeg` y `pctGanador` (licitacion.ts), el detalle y la bandeja. El
   * importador historico ya escribe `?? 0` por lo mismo.
   *
   * No se pierde informacion: POR QUE no hay cifra sigue en
   * `meta.problema_presupuesto` (ausente / cero / negativo / absurdo) y contado
   * en el reporte de la corrida. El documento dice "no hay cifra usable"; el
   * reporte dice de que clase era el problema.
   */
  presupuesto_oficial: number
  lotes: number
  cronograma: {
    /** ISO con zona; `null` si el origen no la trae (trampa 7). */
    publicacion: string | null
    manifestacion: null
    sorteo: null
    /** Recepción de ofertas = cierre, verificado contra el dato (trampa 14). */
    cierre: string | null
    adjudicacion: null
  }
  semaforo: Semaforo
  semaforo_motivos: MotivoSemaforo[]
  semaforo_version: string
  override_manual: null
  estado: 'detectada'
  motivo_descarte: null
  oferta_neg: null
  oferta_ganador: number | null
  /**
   * EL DOCUMENTO PIDE `nit: string`; la FUENTE lo da como `string | null`
   * (`GanadorSecop`), porque SECOP a veces no lo trae. El centinela de "no se
   * sabe" en esta colección es la CADENA VACÍA —`consecutivo`,
   * `responsable_uid` y las propias reglas usan `!= ''`—, no `null`.
   * La conversión va donde se arma el documento, no en `GanadorSecop`: ahí
   * `null` es honesto, porque describe lo que el origen entregó.
   */
  ganador: GanadorLicitacion | null
  /** Siempre `null`: el origen no tiene el dato (trampa 6). */
  manifestaciones: null
  ofertas_recibidas: number | null
  migrado: false
  capacidad_manual: null
  activa: true
  /**
   * PROCEDENCIA DEL NACIMIENTO: por qué el radar trajo este proceso.
   *
   * Se escribe UNA vez, al nacer, y el radar NO la refresca — es historia, no
   * estado. Sin esto, la pregunta "de los que entraron por clase sin que el
   * texto lo dijera, ¿alguno se trabajó?" solo se podría responder con la
   * muestra de 10 del registro de la corrida; con esto es una consulta a
   * `licitaciones`.
   */
  /** Por qué lo trajo el radar. La forma vive en el tipo del documento. */
  radar: ProcedenciaRadar
  /**
   * EL ESTADO QUE LA FUENTE REPORTA HOY. `null` si el origen no lo trae o
   * trae un valor fuera de los nueve medidos.
   *
   * ── POR QUÉ NO VA DENTRO DE `radar` (4-dic-2026) ─────────────────────────
   * `radar` es PROCEDENCIA DEL NACIMIENTO y está en `CAMPOS_PROTEGIDOS`: se
   * escribe una vez y no se refresca, porque es historia. Esto es lo
   * contrario: es ESTADO y tiene que refrescarse en cada corrida, o un
   * proceso cancelado ayer seguiría pareciendo vivo. Metido dentro de `radar`
   * nunca se habría actualizado.
   *
   * ── Y NO ES `estado` ─────────────────────────────────────────────────────
   * `estado` es la decisión de NEG y está protegido. Son dos hechos
   * distintos: «la entidad canceló el proceso» y «NEG lo presentó». Los dos
   * pueden ser ciertos a la vez, y el segundo no se borra porque llegue el
   * primero.
   */
  estado_fuente: EstadoFuenteSecop | null
  /** Fase de la fila leída; refrescable (ver `faseSecop.ts`). */
  fase_actual: string | null
  /**
   * EL CARTEL DE RE-PUBLICACIÓN. Ausente en lo que nace limpio, que es casi
   * todo. No lo pone el MAPEO —que no sabe qué hay en la colección— sino el
   * plan de escritura, al reconocer que esta entidad ya tiene ese número. Ver
   * `republicados.ts`.
   */
  republicacion?: AvisoRepublicacion | null
  /**
   * LOS AVISOS DE LA FUENTE y el día en que se vio su estado. Tampoco los
   * produce el mapeo: salen de COMPARAR la fila nueva con el documento que ya
   * estaba, que es algo que solo el plan de escritura puede hacer. Ver
   * `CAMPOS_DEL_PANEL` y `avisosDeLaFuente`.
   */
  avisos_fuente?: AvisoFuente[] | null
  estado_fuente_visto_en?: string | null
  /** El día en que la fuente dio la primera prueba de que ya está publicado. */
  publicado_en_secop_el?: string | null
}

/** Metadatos del acto de ingesta — para el reporte y el triage, no para el doc. */
export interface MetaIngesta {
  doc_id: string
  /** Veredicto híbrido con su señal y los términos que lo sostienen. */
  clasificacion: Clasificacion
  /** De dónde salió la fecha del proceso (trampa 12). */
  origen_fecha: OrigenFecha
  familia_rup: FamiliaRup
  categoria_cruda: string | null
  modalidad_cruda: string
  modalidad_imprevista: boolean
  problema_presupuesto: ProblemaPresupuesto
  presupuesto_crudo: number | null
  url_generica: boolean
  filas_origen: number
  adjudicacion_ambigua: boolean
  campos_divergentes: CampoSecop[]
  sin_fecha_publicacion: boolean
}

export interface RegistroIngesta {
  doc: LicitacionDetectada
  meta: MetaIngesta
}

/**
 * Entrada del semáforo a partir de lo que SECOP II sí trae.
 *
 * Tres de los cinco campos del motor NO existen en este dataset y entran en
 * `false` a conciencia:
 *  · `tiene_sorteo`: el dataset no tiene fecha de sorteo. Materialmente no
 *    cambia nada — el sorteo de consolidación es de menor cuantía, que ya cae
 *    en rojo por modalidad, y la mínima cuantía no tiene sorteo por ley.
 *  · `limitacion_mipyme`: vive en el pliego, no en los datos abiertos.
 *  · `requiere_lectura`: es juicio humano; lo pone Karen al evaluar.
 *
 * Consecuencia honesta, fijada por test: de la ingesta salen VERDES las
 * mínimas cuantías y ROJAS todas las demás. El amarillo lo produce la
 * lectura del pliego, no el radar.
 */
export function entradaSemaforoSecop(d: {
  modalidad: ModalidadLicitacion
  entidad: { departamento: string }
  /**
   * v1.2: la fase CORRIENTE del proceso tal como la trae el dataset.
   */
  fase: string | null
  /**
   * 22 (10-dic-2026): las fases que el proceso YA pasó, como las separa
   * `separarFasesDeReferencia` del número de proceso.
   *
   * OPCIONAL a propósito: el acto 1c llama este adaptador sin ella (y con
   * `fase: null`) para que su recálculo sea atribuible solo al criterio y no
   * a datos nuevos — ver la decisión del 8-dic-2026 en `actosRadar.ts`. Sin
   * ella el resultado es el de antes de este arreglo, así que ese acto no
   * cambia ni un byte de comportamiento.
   */
  fases_previas?: readonly string[] | null
}): EntradaSemaforo {
  return {
    modalidad: d.modalidad,
    tiene_sorteo: false,
    limitacion_mipyme: false,
    departamento: d.entidad.departamento,
    requiere_lectura: false,
    // ── EL ÚNICO AMARILLO QUE EL RADAR SÍ PUEDE LEVANTAR ──────────────
    //
    // ── EL COMENTARIO DE LA v1.2 QUE ESTABA ACÁ ERA FALSO (22) ────────
    // Decía que la condición es «ESTRECHA a propósito» —solo la fase
    // corriente— porque un proceso que ya pasó a presentación de oferta
    // «tiene su propia sección: llegaron tarde». **Esa sección ya no
    // existe**: la quitó la decisión de Giovanny del 7-dic-2026 (instrucción
    // 15), y desde entonces el caso inferido baja por la escalera de
    // `clasificarManifestacion` y termina en `sin_confirmar`, con su chip
    // amarillo EN PANTALLA. La justificación se había caído y la condición
    // se quedó, así que el panel marcaba y el documento no.
    //
    // Ahora las dos mitades preguntan lo mismo, y lo preguntan con la MISMA
    // función: `huboFaseManifestacion`. No puede volver a divergir.
    //
    // La segunda mitad del motivo —que falte la fecha— se cumple siempre
    // acá: el radar escribe `cronograma.manifestacion: null` sin excepción,
    // porque esa fecha no está en datos abiertos. Queda dicho para que, si
    // algún día el dataset la trajera, este lugar se revise en vez de mentir.
    manifestacion_sin_confirmar: huboFaseManifestacion(d.fase, d.fases_previas),
  }
}

/**
 * Mapea UN proceso colapsado al registro que entra. Devuelve `null` solo si
 * el proceso no tiene identidad usable — todo lo demás se degrada a `null` en
 * su campo y queda contado en `meta`.
 */
/**
 * FASES observadas en el filtro del radar, MEDIDAS sobre todo lo publicado
 * desde 2025 (las tres modalidades que la ingesta consulta):
 *
 *   131.117  Presentación de oferta
 *    20.988  Presentación de observaciones
 *    20.211  Manifestación de interés (Menor Cuantía)
 *    11.302  Fase de ofertas
 *     2.361  Clarification submission
 *     2.081  Pré-Calificación de competidores
 *        27  Presentación de Observaciones   ← variante de mayúsculas del origen
 *
 * La variante con «O» mayúscula está a propósito: son 27 filas reales y
 * normalizar para compararlas invitaría a normalizar también lo que NO es una
 * fase. Acá se comparan literales exactos y punto.
 */
export const FASES_SECOP = [
  'Presentación de oferta',
  'Presentación de observaciones',
  'Presentación de Observaciones',
  'Manifestación de interés (Menor Cuantía)',
  'Fase de ofertas',
  'Clarification submission',
  'Pré-Calificación de competidores',
] as const

/**
 * Quita del número de proceso los sufijos de FASE que el origen le acumula.
 *
 * `referencia_del_proceso` va juntando el nombre de cada fase por la que el
 * proceso pasó, y se mapeaba verbatim. Lo que Karen leía como «el número»
 * era, literalmente:
 *
 *   SAMC-010-2026 (Manifestación de interés (Menor Cuantía)) (Presentación de oferta)
 *
 * ── POR QUÉ SE COMPARA CONTRA UNA LISTA Y NO CONTRA «LO QUE ESTÉ ENTRE
 *    PARÉNTESIS AL FINAL» ────────────────────────────────────────────────
 * Porque un número de proceso puede terminar legítimamente en un paréntesis
 * —«MC-001-2026 (SEGUNDA CONVOCATORIA)»— y recortarlo sería borrar un dato
 * real. Acá solo se quita lo que coincide EXACTO con una fase conocida. Una
 * fase nueva del origen degrada a NO recortar, que es lo que pasa hoy; jamás
 * a recortar algo que no es una fase.
 *
 * La fase de la propia fila entra primero en la lista de candidatas: siempre
 * es el último sufijo, y así una fase nueva se limpia aunque no esté en
 * `FASES_SECOP`.
 */
export interface ReferenciaPartida {
  /** El número, sin los sufijos de fase. */
  numero: string
  /**
   * Las fases que la referencia traía ACUMULADAS, en orden cronológico. La
   * fase actual NO está acá: esta es la historia, aquella es el presente y ya
   * vive en `radar.fase`.
   *
   * ── PARA QUÉ SIRVE, Y POR QUÉ NO BASTA LA MODALIDAD ────────────────────
   * `Seleccion Abreviada Menor Cuantia Sin Manifestacion Interes` también se
   * mapea a `menor_cuantia` (4.817 procesos). Así que «es menor cuantía» NO
   * implica «hubo manifestación de interés», y avisar mirando solo la
   * modalidad marcaría mal a esos 4.817.
   *
   * Lo que sí lo dice es esta lista: si el proceso pasó por una fase de
   * manifestación, la referencia lo trae escrito. Es el ORIGEN diciéndolo, no
   * una inferencia nuestra. Y la evidencia hay que GUARDARLA acá justamente
   * porque el número se limpia: al recortar los sufijos se borraba el único
   * rastro que había.
   */
  fases_previas: string[]
}

export function separarFasesDeReferencia(
  referencia: string, fase: string | null,
): ReferenciaPartida {
  const candidatas = fase ? [fase, ...FASES_SECOP] : [...FASES_SECOP]
  let out = referencia.trim()
  const quitadas: string[] = []
  for (let vuelta = 0; vuelta < candidatas.length + 2; vuelta++) {
    const sufijo = candidatas.find(f => {
      const s = ` (${f})`
      // `>` y no `>=`: un número de proceso que sea SOLO el nombre de una fase
      // es un dato raro, pero vaciarlo sería peor que dejarlo como está.
      return out.length > s.length && out.endsWith(s)
    })
    if (sufijo === undefined) break
    quitadas.push(sufijo)
    out = out.slice(0, -(sufijo.length + 3)).trimEnd()
  }
  // Se quitaron de atrás hacia adelante; la historia va al derecho.
  const fases_previas = quitadas.reverse().filter(f => f !== fase)
  return { numero: out === '' ? referencia.trim() : out, fases_previas }
}

/** Solo el número. Azúcar sobre `separarFasesDeReferencia`. */
export const limpiarReferencia = (referencia: string, fase: string | null): string =>
  separarFasesDeReferencia(referencia, fase).numero

export function mapearProceso(
  p: ProcesoColapsado, hash: (s: string) => string,
  terminos: readonly string[] = TERMINOS_NEG,
  vocabulario_version: string = VOCABULARIO_NEG_VERSION,
  negativos: readonly string[] = NEGATIVOS_NEG,
): RegistroIngesta | null {
  const f = p.representante
  const id_secop = p.id_secop.trim()
  if (id_secop === '') return null

  const categoria_cruda = textoONull(f, CAMPO_SECOP.categoria_unspsc)
  const categoria_unspsc = categoriaONull(f)
  const mod = mapearModalidadSecop(f)
  const presupuesto_crudo = numeroSecop(f, CAMPO_SECOP.presupuesto_oficial)
  const problema = problemaPresupuesto(presupuesto_crudo)
  const url_proceso = urlSecop(f, CAMPO_SECOP.url_proceso)
  const objeto = texto(f, CAMPO_SECOP.objeto)
  const departamento = textoONull(f, CAMPO_SECOP['entidad.departamento']) ?? ''
  // El presupuesto que se le pasa es EL MISMO que termina en el documento:
  // 0 cuando `problemaPresupuesto` encontró algo raro. Así la decisión del
  // umbral se toma sobre el dato que después se ve en pantalla, y no sobre
  // uno crudo que nadie podría auditar.
  const presupuesto_para_admision =
    problema === null && presupuesto_crudo !== null ? presupuesto_crudo : 0
  const clasificacion = clasificarProceso(
    categoria_unspsc, objeto, terminos,
    {
      departamento,
      entidad: texto(f, CAMPO_SECOP['entidad.nombre']),
      secundarios: categoriasSecundarias(f),
      presupuesto: presupuesto_para_admision,
    }, negativos)
  const fecha = fechaReferencia(f)
  const publicacion = fechaSecopAIso(f, CAMPO_SECOP['cronograma.publicacion'])
  const cierre = fechaSecopAIso(f, CAMPO_SECOP['cronograma.cierre'])

  const entidad = {
    nombre: texto(f, CAMPO_SECOP['entidad.nombre']),
    nit: texto(f, CAMPO_SECOP['entidad.nit']),
    orden: texto(f, CAMPO_SECOP['entidad.orden']),
    departamento,
    ciudad: textoONull(f, CAMPO_SECOP['entidad.ciudad']) ?? '',
  }

  // La fase se lee ANTES del semáforo: desde la v1.2 el motor la necesita
  // para el amarillo de manifestación sin confirmar.
  const fase = textoONull(f, CAMPO_SECOP.fase)
  const ref = separarFasesDeReferencia(texto(f, CAMPO_SECOP.numero_proceso), fase)

  const sem = calcularSemaforo(entradaSemaforoSecop({
    modalidad: mod.modalidad, entidad, fase,
    // 22: las fases ya pasadas entran al adaptador. El documento las guarda
    // igual en `radar.fases_previas` unas líneas más abajo — es el MISMO dato,
    // leído una vez, para que la bandera y lo que el panel muestra coincidan.
    fases_previas: ref.fases_previas,
  }))

  const doc: LicitacionDetectada = {
    consecutivo: '',
    numero_proceso: ref.numero,
    id_secop,
    origen: 'secop_ii',
    url_proceso,
    entidad,
    objeto,
    categoria_unspsc,
    modalidad: mod.modalidad,
    presupuesto_oficial: problema === null && presupuesto_crudo !== null
      ? presupuesto_crudo : 0,
    lotes: numeroSecop(f, CAMPO_SECOP.lotes) ?? 0,
    cronograma: {
      publicacion,
      manifestacion: null,
      sorteo: null,
      cierre,
      adjudicacion: null,
    },
    semaforo: sem.semaforo,
    semaforo_motivos: sem.motivos,
    semaforo_version: sem.version,
    override_manual: null,
    estado: 'detectada',
    motivo_descarte: null,
    oferta_neg: null,
    oferta_ganador: p.oferta_ganador,
    ganador: p.ganador === null
      ? null
      : { nombre: p.ganador.nombre, nit: p.ganador.nit ?? '' },
    manifestaciones: null,
    ofertas_recibidas: numeroSecop(f, CAMPO_SECOP.ofertas_recibidas),
    estado_fuente: estadoFuenteDe(textoONull(f, CAMPO_SECOP.estado_fuente)),
    fase_actual: fase,
    migrado: false,
    capacidad_manual: null,
    activa: true,
    radar: {
      senal: clasificacion.senal,
      terminos: clasificacion.terminos,
      vocabulario_version,
      corrida: null,
      fase,
      fases_previas: ref.fases_previas,
      portafolio: textoONull(f, CAMPO_SECOP.portafolio),
      origen_fecha: fecha.origen,
    },
  }

  const meta: MetaIngesta = {
    doc_id: docIdSecop(id_secop, hash),
    clasificacion,
    origen_fecha: fecha.origen,
    familia_rup: clasificacion.familia,
    categoria_cruda,
    modalidad_cruda: mod.crudo,
    modalidad_imprevista: mod.imprevista,
    problema_presupuesto: problema,
    presupuesto_crudo,
    url_generica: esUrlGenerica(url_proceso),
    filas_origen: p.filas,
    adjudicacion_ambigua: p.adjudicacion_ambigua,
    campos_divergentes: p.campos_divergentes,
    sin_fecha_publicacion: publicacion === null,
  }

  return { doc, meta }
}

// ── Guarda de identidad (la lección del importador) ─────────────────────────

export interface ColisionDocId {
  doc_id: string
  ids_secop: string[]
}

/**
 * CUENTA antes de escribir: tantos doc ids distintos como procesos. Si dos
 * procesos caen en el mismo documento, devuelve la colisión NOMBRANDO a los
 * culpables — el importador perdió 4 registros en silencio por no hacer esto,
 * y se descubrió contando la colección en producción.
 */
export function guardaIdentidad(registros: readonly RegistroIngesta[]): {
  procesos: number
  doc_ids: number
  colisiones: ColisionDocId[]
} {
  const porDocId = new Map<string, Set<string>>()
  for (const r of registros) {
    const s = porDocId.get(r.meta.doc_id) ?? new Set<string>()
    s.add(r.doc.id_secop)
    porDocId.set(r.meta.doc_id, s)
  }
  const colisiones: ColisionDocId[] = []
  for (const [doc_id, ids] of porDocId) {
    if (ids.size > 1) colisiones.push({ doc_id, ids_secop: [...ids].sort() })
  }
  return {
    procesos: new Set(registros.map(r => r.doc.id_secop)).size,
    doc_ids: porDocId.size,
    colisiones,
  }
}

// ── Ingesta completa + guard de calidad ──────────────────────────────────────

/** Umbrales del guard. Superarlos deja `puede_escribir` en `false`. */
export const GUARD_SECOP = {
  /** Más de este % de modalidades imprevistas: apareció un vocabulario nuevo. */
  MAX_PCT_MODALIDAD_IMPREVISTA: 5,
  /**
   * Más de este % SIN NINGUNA fecha utilizable (ni publicación ni recepción):
   * la consulta está trayendo basura. Que falte la publicación ya no cuenta —
   * para eso está la cadena de respaldo de la trampa 12.
   */
  MAX_PCT_SIN_FECHA: 10,
  /** Más de este % de presupuestos inservibles. */
  MAX_PCT_PRESUPUESTO_PROBLEMA: 15,
} as const

/**
 * Cuántos procesos se descartaron y POR QUÉ. Es el instrumento que mide si el
 * clasificador está dejando pasar cosas: sin esto, un radar que no muestra
 * nada y un radar que descarta lo bueno se ven igual.
 */
export interface DescartesIngesta {
  total: number
  /** Código presente y fuera de las tres familias del RUP. */
  codigo_fuera_de_familia: number
  /** Sin código y sin coincidencia de léxico. */
  sin_codigo_ni_texto: number
  /**
   * Descartados por el TERRITORIO (B.1c). Cierra la identidad del struct:
   * `total` = código fuera + sin código ni texto + texto vetado + fuera de
   * territorio.
   *
   * ⚠ La identidad se ROMPIÓ un día: al agregar la señal `texto_vetado` sumé
   * a `total` sin darle cubo, y el test que vigila la identidad pasó igual
   * porque ningún fixture produjo un vetado. Un invariante con test puede
   * estar roto esperando datos reales. Si se agrega otra señal de descarte,
   * va con su cubo Y con un fixture que la ejercite.
   */
  fuera_de_territorio: number
  /**
   * DESGLOSE de `fuera_de_territorio` por el porqué (27-dic-2026).
   *
   * No es un cubo nuevo —no suma a `total` ni rompe la identidad— sino la
   * partición del cubo que ya existía. Hizo falta porque desde la ampliación
   * «fuera de territorio» dejó de significar una sola cosa: hay procesos que
   * no entran porque su departamento no es de nadie, otros porque la decisión
   * de negocio los dejó esperando, y otros —la mayoría— porque están POR
   * DEBAJO DEL UMBRAL en el resto del país. Mezclados en una sola cifra, el
   * día que el umbral se mueva nadie podría decir cuánto se movió por eso.
   *
   * `bajo_el_umbral` y `sin_presupuesto_legible` son, además, LO QUE LA
   * INSTRUCCIÓN MANDÓ CONTAR: «si el presupuesto es cero o ilegible, no
   * entra, pero se cuenta».
   *
   * ⚠ DESDE EL 27-dic-2026 (A0) las CLAVES son siete, pero solo se incrementa
   * la del proceso que **NO entró** (el contador vive dentro del `if` de la
   * señal `fuera_de_territorio`). Las claves de los admitidos existen para
   * que el `Record` sea exhaustivo —el compilador obliga a nombrarlas— y se
   * quedan en CERO para siempre. No son un dato que falte: son la prueba de
   * que un admitido no se cuenta como descarte.
   *
   * Consecuencia que hay que tener presente: **`bajo_el_piso_de_zona` queda
   * en cero acá**, porque el piso es de NACIMIENTO y esos procesos SÍ entran
   * al reporte (ver el comentario en `admisionPorZona`). Cuántos se quedaron
   * bajo el piso —y cuánta plata— se lee en `excluidos_por_piso` de la
   * corrida, con su desglose por zona. Buscarlo acá da cero y parecería que
   * el piso no descartó a nadie.
   *
   * La suma de los siete es exactamente `fuera_de_territorio`, y hay un test
   * que lo fija.
   */
  fuera_de_territorio_por_motivo: Record<MotivoAdmision, number>
  /** Descartados porque un término de BLOQUEO vetó el objeto. */
  texto_vetado: number
  /**
   * Cuántas veces un negativo estaba presente y NO bloqueó, porque un término
   * fuerte se le impuso. NO es un descarte — estos SÍ entraron. Vive acá
   * porque es la única medición posible de si la regla de bloqueo sirve: lo
   * que un negativo tapa no llega a ninguna pantalla.
   */
  negativos_ignorados: number
  /**
   * De los descartados por código, cuántos SÍ coinciden con el léxico. El
   * contador que importa: 3 de los 23 procesos que NEG ganó caen acá.
   */
  con_texto_coincidente: number
  /** Muestra acotada de esos casos, para revisarlos a mano. */
  ejemplos_con_texto_coincidente: {
    id_secop: string
    categoria: string | null
    objeto: string
    terminos: string[]
  }[]
  /**
   * Cuántos salieron por una CLASE FUERA DEL ALCANCE (calderas, instrumentación).
   *
   * Contador aparte y no una resta sobre `codigo_fuera_de_familia`: son dos
   * decisiones distintas y la de alcance es la única reversible por una persona.
   */
  clase_excluida: number
  /**
   * De ésos, cuántos traían palabras del léxico. **Éste es el costo de la
   * decisión de alcance**, y es el número que hay que mirar para saber si se
   * pasó de ancha.
   *
   * No se puede leer de `con_texto_coincidente`, que suma los dos tipos de
   * descarte por código: ahí el aporte de la exclusión quedaría diluido justo
   * en la cifra que la justifica o la condena.
   */
  clase_excluida_con_texto_coincidente: number
  /** Muestra acotada CON el motivo exacto, para auditar la lista a mano. */
  ejemplos_clase_excluida: {
    id_secop: string
    categoria: string | null
    objeto: string
    motivo: string
    terminos: string[]
  }[]
  /**
   * Cuántos salieron porque su OBJETO es de una familia ajena.
   *
   * Cubo PLANO, hermano de `clase_excluida`, y no una suma del desglose de
   * abajo: la identidad del agregado («la suma de los cubos es el total de
   * descartes») tiene que poder escribirse sumando números, no recorriendo un
   * Record. Ese invariante ya estuvo roto una vez con un test verde encima.
   */
  objeto_fuera_de_alcance: number
  /**
   * Los mismos, DESGLOSADOS por familia.
   *
   * Es un desglose, no un cubo nuevo: la suma de sus valores es exactamente
   * `objeto_fuera_de_alcance`, y hay un test que lo fija. Existe
   * porque «fuera por objeto» no es una decisión sino catorce, y el día que el
   * área comercial quiera devolver una familia —los andenes ya obligaron a
   * afinar las vías— tiene que poder ver cuánto pesa esa sola, no el bulto.
   *
   * Las claves son las de `FAMILIAS_AJENAS` y se persisten: renombrar una sin
   * migrar rompe la serie histórica en silencio.
   */
  objeto_fuera_por_familia: Record<string, number>
  /**
   * De ésos, cuántos traían palabras del léxico: **el costo de la decisión**,
   * el mismo instrumento que `clase_excluida_con_texto_coincidente` y por la
   * misma razón — un descarte que el léxico reconocía es justo lo que hay que
   * revisar antes de dar la lista por buena.
   */
  objeto_fuera_con_texto_coincidente: number
  /**
   * Muestra acotada de los descartados por objeto, con su motivo. Los dudosos
   * ya no están aquí: nacen en «Por verificar» (`por_senal.objeto_por_verificar`).
   */
  ejemplos_objeto: {
    id_secop: string
    objeto: string
    motivo: string
    familia: string | null
    terminos: string[]
  }[]
}

/**
 * Procesos de los departamentos OBSERVADOS (B.1c): no se persisten, se
 * cuentan. `habrian_calificado` es la respuesta a "qué estamos dejando pasar
 * por no abrir Antioquia y Boyacá", con muestra para mirarla a mano.
 */
export interface ObservadosIngesta {
  total: number
  habrian_calificado: number
  ejemplos: {
    id_secop: string
    departamento: string
    categoria: string | null
    objeto: string
    senal_previa: SenalClasificacion
  }[]
}

/**
 * Los que entraron por CLASE sin que el léxico reconozca el objeto — los 24 de
 * ferretería pura. Se separan en el reporte de cada corrida, con muestra, para
 * que en tres meses se pueda ver si alguno se trabajó o si entraron para nada.
 * `total` tiene que coincidir con `por_senal.codigo_en_clase_sin_texto`.
 */
export interface EvidenciaSinTexto {
  total: number
  ejemplos: { id_secop: string; categoria: string | null; objeto: string }[]
}

export interface ReporteIngestaSecop {
  /** SOLO los persistibles: veredicto `si` o `probable` (trampa 13). */
  registros: RegistroIngesta[]
  /**
   * Los que NO nacen, pero que SÍ deben refrescar un documento que ya exista.
   *
   * ── LOS FILTROS DECIDEN EL NACIMIENTO, NO LA VIDA (decisión del 4-dic) ──
   * Desde la v1.2 entran acá TODOS los descartados, sea cual sea la señal:
   * `codigo_fuera_de_familia`, `sin_codigo_ni_texto`, `texto_vetado` y
   * `fuera_de_territorio`. El principio es uno y se aplica entero: un
   * documento que YA EXISTE se sigue actualizando aunque la fila de hoy no
   * pase el filtro de entrada. Nunca crea — eso sería ampliar el filtro de
   * nacimiento, que es otra decisión y no es esta.
   *
   * El piso de presupuesto ya se comportaba así desde el PR #303, y por eso
   * no aparece en esta lista: `planearEscritura` lo evalúa SOLO en la rama de
   * creación, así que un proceso bajo el piso que ya tiene documento siempre
   * se refrescó. Esta lista le da la misma forma a las otras cuatro señales.
   *
   * ── POR QUÉ ERA UN DEFECTO Y NO UNA OMISIÓN MENOR ───────────────────────
   * La familia UNSPSC es propiedad de la FILA, no del proceso: el mismo
   * proceso declara un código distinto en cada fase, y al pasar de
   * «Pré-Calificación» a «Presentación de oferta» puede salirse de la
   * familia. Esa fila se descartaba acá y el documento que ya existía en
   * Firestore DEJABA DE REFRESCARSE — se quedaba con la fecha de cierre y el
   * estado de la fase vieja. Se midieron 50 así. Lo mismo vale para las otras
   * señales: el texto del objeto y hasta el departamento cambian entre fases.
   *
   * ── POR QUÉ EXISTE ESTA SEGUNDA LISTA (4-dic-2026) ──────────────────────
   * La familia UNSPSC es propiedad de la FILA, no del proceso: el mismo
   * proceso declara un código distinto en cada fase, y al pasar de
   * «Pré-Calificación» a «Presentación de oferta» puede salirse de la
   * familia. Antes, esa fila se descartaba acá y el documento que ya existía
   * en Firestore DEJABA DE REFRESCARSE — se quedaba con la fecha de cierre y
   * el estado de la fase vieja. Se midieron 50 así.
   *
   * El filtro de familia es de NACIMIENTO, no de refresco. Misma forma que el
   * piso de $20M: un proceso bajo el piso no crea documento, pero uno que ya
   * tiene documento se sigue actualizando.
   *
   * NO entran acá las otras señales de descarte —`fuera_de_territorio`,
   * `texto_vetado`, `sin_codigo_ni_texto`—: cada una es otra pregunta y
   * ninguna fue medida. `planearEscritura` jamás crea con esta lista.
   */
  registros_solo_refresco: RegistroIngesta[]
  filas_vistas: number
  /** Procesos distintos vistos, persistibles o no. */
  procesos_vistos: number
  /** Procesos que producen documento. */
  procesos: number
  filas_sin_identidad: number
  /** Conteo por veredicto sobre TODOS los procesos vistos. */
  por_veredicto: Record<VeredictoRadar, number>
  /**
   * Conteo por señal. Separa `codigo_en_familia` de
   * `codigo_en_clase_adjudicada`, así que el aporte de las tres clases de
   * B.1c se mide en cada corrida en vez de diluirse en los «si».
   */
  por_senal: Record<SenalClasificacion, number>
  descartes: DescartesIngesta
  /** Entraron por evidencia de clase, sin que el texto lo dijera. */
  evidencia_sin_texto: EvidenciaSinTexto
  /** Los departamentos observados sin abrir (B.1c). */
  observados: ObservadosIngesta
  /** Conteo por tri-estado de familia (trampa 5), sobre los vistos. */
  por_familia: Record<FamiliaRup, number>
  /** De dónde salió la fecha de cada persistible (trampa 12). */
  por_origen_fecha: Record<OrigenFecha, number>
  /** Versión del léxico con la que se clasificó. */
  vocabulario_version: string
  colisiones: ColisionDocId[]
  /** Procesos con varias adjudicaciones: sin ganador fijado (trampa 9). */
  adjudicacion_ambigua: number
  sin_fecha_publicacion: number
  sin_ninguna_fecha: number
  presupuesto_problema: Record<Exclude<ProblemaPresupuesto, null>, number>
  modalidades_imprevistas: { crudo: string; procesos: number }[]
  urls_genericas: number
  /** Señales del guard. Si hay alguna, la ingesta NO procede. */
  senales: string[]
  puede_escribir: boolean
}

/** Cuántos ejemplos de descarte-con-texto se guardan para revisión. */
export const MAX_EJEMPLOS_DESCARTE = 10

/**
 * Pipeline completo: colapsa filas a procesos, mapea, cuenta y decide si se
 * puede escribir. No escribe nada: devuelve el reporte y los registros.
 */
export function ingerirSecop(
  filas: readonly FilaSecop[], hash: (s: string) => string,
  opciones?: {
    terminos?: readonly string[]
    negativos?: readonly string[]
    vocabulario_version?: string
  },
): ReporteIngestaSecop {
  const terminos = opciones?.terminos ?? TERMINOS_NEG
  const negativos = opciones?.negativos ?? NEGATIVOS_NEG
  const { procesos: colapsados, sin_identidad } = colapsarPorProceso(filas)

  const por_veredicto: Record<VeredictoRadar, number> = { si: 0, probable: 0, no: 0 }
  const por_senal: Record<SenalClasificacion, number> = {
    codigo_en_familia: 0,
    codigo_en_clase_con_texto: 0,
    codigo_en_clase_sin_texto: 0,
    codigo_en_secundarios: 0,
    obra_con_codigo_ajeno: 0,
    codigo_fuera_de_familia: 0,
    codigo_en_clase_excluida: 0,
    texto_coincide: 0,
    texto_vetado: 0,
    sin_codigo_ni_texto: 0,
    fuera_de_territorio: 0,
    objeto_fuera_de_alcance: 0,
    objeto_por_verificar: 0,
  }
  const por_familia: Record<FamiliaRup, number> = {
    familia_neg: 0, fuera_de_familia: 0, sin_clasificar: 0,
  }
  const descartes: DescartesIngesta = {
    total: 0,
    codigo_fuera_de_familia: 0,
    sin_codigo_ni_texto: 0,
    fuera_de_territorio: 0,
    fuera_de_territorio_por_motivo: {
      zona_sobre_el_piso: 0,
      bajo_el_piso_de_zona: 0,
      valor_por_confirmar: 0,
      sobre_el_umbral: 0,
      bajo_el_umbral: 0,
      sin_presupuesto_legible: 0,
      fuera_del_territorio: 0,
    },
    texto_vetado: 0,
    negativos_ignorados: 0,
    con_texto_coincidente: 0,
    ejemplos_con_texto_coincidente: [],
    clase_excluida: 0,
    clase_excluida_con_texto_coincidente: 0,
    ejemplos_clase_excluida: [],
    // Se siembran en CERO las catorce, no se dejan aparecer solas: un
    // `Record` que solo trae las familias que salieron ese día no distingue
    // «ninguna de ésta» de «esta familia ya no existe», y el reporte de dos
    // corridas deja de ser comparable.
    objeto_fuera_de_alcance: 0,
    objeto_fuera_por_familia: Object.fromEntries(
      CLAVES_FAMILIAS_AJENAS.map(k => [k, 0]),
    ),
    objeto_fuera_con_texto_coincidente: 0,
    ejemplos_objeto: [],
  }
  const observados: ObservadosIngesta = { total: 0, habrian_calificado: 0, ejemplos: [] }
  const evidencia_sin_texto: EvidenciaSinTexto = { total: 0, ejemplos: [] }

  // Se mapea TODO (el veredicto necesita el objeto ya leído) y se persiste
  // solo lo que da `si` o `probable`. Los `no` no producen documento pero SÍ
  // producen conteo — decenas de miles de registros de comida y software no
  // entran a Firestore, pero tampoco desaparecen sin dejar número.
  const registros: RegistroIngesta[] = []
  const registros_solo_refresco: RegistroIngesta[] = []
  let procesos_vistos = 0
  for (const p of colapsados) {
    const r = mapearProceso(
      p, hash, terminos, opciones?.vocabulario_version, negativos)
    if (!r) continue
    procesos_vistos++
    const c = r.meta.clasificacion
    por_veredicto[c.veredicto]++
    por_senal[c.senal]++
    por_familia[c.familia]++
    if (c.senal === 'codigo_en_clase_sin_texto') {
      evidencia_sin_texto.total++
      if (evidencia_sin_texto.ejemplos.length < MAX_EJEMPLOS_DESCARTE) {
        evidencia_sin_texto.ejemplos.push({
          id_secop: r.doc.id_secop,
          categoria: r.doc.categoria_unspsc,
          objeto: r.doc.objeto.slice(0, 200),
        })
      }
    }
    // Se cuenta ANTES de la bifurcación: un negativo ignorado describe a un
    // proceso que SÍ entró, así que contarlo después del `continue` lo
    // perdería justo en los casos que importan.
    if (c.negativo_ignorado !== null) descartes.negativos_ignorados++
    if (sePersiste(c.veredicto)) { registros.push(r); continue }
    descartes.total++
    // Se descarta para NACER y se guarda para REFRESCAR, cualquiera sea la
    // señal (v1.2: los filtros deciden el nacimiento, no la vida). El conteo
    // de descartes NO cambia: sigue siendo un descarte, y la cifra histórica
    // de la corrida tiene que seguir significando lo mismo.
    registros_solo_refresco.push(r)
    if (c.senal === 'codigo_fuera_de_familia') descartes.codigo_fuera_de_familia++
    if (c.senal === 'objeto_fuera_de_alcance') {
      // La familia siempre viene aquí —es lo que decidió— pero el
      // `?? 'sin_familia'` no es paranoia decorativa: si alguien agrega una
      // familia y olvida la siembra en cero, un `undefined++` daría NaN y
      // envenenaría el reporte entero en silencio. Así, a lo sumo aparece una
      // clave que delata el olvido.
      descartes.objeto_fuera_de_alcance++
      const k = c.familia_objeto ?? 'sin_familia'
      descartes.objeto_fuera_por_familia[k] =
        (descartes.objeto_fuera_por_familia[k] ?? 0) + 1
      if (c.descartado_con_texto_coincidente) descartes.objeto_fuera_con_texto_coincidente++
      if (descartes.ejemplos_objeto.length < MAX_EJEMPLOS_DESCARTE) {
        descartes.ejemplos_objeto.push({
          id_secop: r.doc.id_secop,
          objeto: r.doc.objeto.slice(0, 200),
          motivo: c.motivo_exclusion ?? '',
          familia: c.familia_objeto ?? null,
          terminos: c.terminos,
        })
      }
    }
    if (c.senal === 'codigo_en_clase_excluida') {
      descartes.clase_excluida++
      if (c.descartado_con_texto_coincidente) descartes.clase_excluida_con_texto_coincidente++
      if (descartes.ejemplos_clase_excluida.length < MAX_EJEMPLOS_DESCARTE) {
        descartes.ejemplos_clase_excluida.push({
          id_secop: r.doc.id_secop,
          categoria: r.doc.categoria_unspsc,
          objeto: r.doc.objeto.slice(0, 200),
          // El `??` no debería dispararse nunca —la señal y el motivo nacen
          // juntos— pero el tipo lo permite y mentir un motivo sería peor que
          // decir que falta.
          motivo: c.motivo_exclusion ?? '(sin motivo registrado)',
          terminos: c.terminos,
        })
      }
    }
    if (c.senal === 'sin_codigo_ni_texto') descartes.sin_codigo_ni_texto++
    if (c.senal === 'texto_vetado') descartes.texto_vetado++
    if (c.senal === 'fuera_de_territorio') {
      descartes.fuera_de_territorio++
      // `motivo_admision` solo falta cuando no hubo departamento que evaluar,
      // y en ese caso la señal no se levanta: el `??` es defensa, no un caso.
      descartes.fuera_de_territorio_por_motivo[c.motivo_admision ?? 'fuera_del_territorio']++
      observados.total++
      if (c.habria_calificado) {
        observados.habrian_calificado++
        if (observados.ejemplos.length < MAX_EJEMPLOS_DESCARTE) {
          observados.ejemplos.push({
            id_secop: r.doc.id_secop,
            departamento: r.doc.entidad.departamento,
            categoria: r.doc.categoria_unspsc,
            objeto: r.doc.objeto.slice(0, 200),
            senal_previa: c.senal_previa ?? c.senal,
          })
        }
      }
      continue
    }
    if (c.descartado_con_texto_coincidente) {
      descartes.con_texto_coincidente++
      if (descartes.ejemplos_con_texto_coincidente.length < MAX_EJEMPLOS_DESCARTE) {
        descartes.ejemplos_con_texto_coincidente.push({
          id_secop: r.doc.id_secop,
          categoria: r.doc.categoria_unspsc,
          objeto: r.doc.objeto.slice(0, 200),
          terminos: c.terminos,
        })
      }
    }
  }

  const por_origen_fecha: Record<OrigenFecha, number> = {
    publicacion: 0, recepcion_de_ofertas: 0, ninguna: 0,
  }
  const presupuesto_problema = { ausente: 0, cero: 0, negativo: 0, absurdo: 0 }
  const imprevistas = new Map<string, number>()
  let adjudicacion_ambigua = 0
  let sin_fecha_publicacion = 0
  let urls_genericas = 0

  for (const r of registros) {
    por_origen_fecha[r.meta.origen_fecha]++
    if (r.meta.problema_presupuesto !== null) presupuesto_problema[r.meta.problema_presupuesto]++
    if (r.meta.modalidad_imprevista) {
      imprevistas.set(r.meta.modalidad_cruda, (imprevistas.get(r.meta.modalidad_cruda) ?? 0) + 1)
    }
    if (r.meta.adjudicacion_ambigua) adjudicacion_ambigua++
    if (r.meta.sin_fecha_publicacion) sin_fecha_publicacion++
    if (r.meta.url_generica) urls_genericas++
  }

  const { procesos, doc_ids, colisiones } = guardaIdentidad(registros)

  const senales: string[] = []
  const pct = (n: number) => (procesos === 0 ? 0 : (n / procesos) * 100)

  if (colisiones.length > 0) {
    senales.push(
      `COLISIÓN DE DOC ID: ${procesos} procesos pero ${doc_ids} documentos. `
      + colisiones.map(c => `${c.doc_id} <- [${c.ids_secop.join(', ')}]`).join(' · '),
    )
  }
  const impr = [...imprevistas.values()].reduce((a, b) => a + b, 0)
  if (pct(impr) > GUARD_SECOP.MAX_PCT_MODALIDAD_IMPREVISTA) {
    senales.push(
      `MODALIDADES IMPREVISTAS: ${impr} de ${procesos} procesos `
      + `(${pct(impr).toFixed(1)} %) con un texto que no está en MODALIDAD_SECOP: `
      + [...imprevistas.keys()].join(' · '),
    )
  }
  const sin_ninguna_fecha = por_origen_fecha.ninguna
  if (pct(sin_ninguna_fecha) > GUARD_SECOP.MAX_PCT_SIN_FECHA) {
    senales.push(
      `SIN NINGUNA FECHA UTILIZABLE: ${sin_ninguna_fecha} de ${procesos} `
      + `(${pct(sin_ninguna_fecha).toFixed(1)} %) — ni publicación ni recepción `
      + 'de ofertas. Entran marcadas, pero esta proporción dice que la consulta '
      + 'está trayendo basura.',
    )
  }
  const conProblema = Object.values(presupuesto_problema).reduce((a, b) => a + b, 0)
  if (pct(conProblema) > GUARD_SECOP.MAX_PCT_PRESUPUESTO_PROBLEMA) {
    senales.push(
      `PRESUPUESTO INSERVIBLE: ${conProblema} de ${procesos} `
      + `(${pct(conProblema).toFixed(1)} %) — ausente ${presupuesto_problema.ausente}, `
      + `cero ${presupuesto_problema.cero}, negativo ${presupuesto_problema.negativo}, `
      + `absurdo ${presupuesto_problema.absurdo}.`,
    )
  }

  return {
    registros,
    registros_solo_refresco,
    filas_vistas: filas.length,
    procesos_vistos,
    procesos,
    filas_sin_identidad: sin_identidad,
    por_veredicto,
    por_senal,
    descartes,
    evidencia_sin_texto,
    observados,
    por_familia,
    por_origen_fecha,
    vocabulario_version: opciones?.vocabulario_version ?? VOCABULARIO_NEG_VERSION,
    colisiones,
    adjudicacion_ambigua,
    sin_fecha_publicacion,
    sin_ninguna_fecha,
    presupuesto_problema,
    modalidades_imprevistas: [...imprevistas.entries()]
      .map(([crudo, p]) => ({ crudo, procesos: p }))
      .sort((a, b) => b.procesos - a.procesos),
    urls_genericas,
    senales,
    puede_escribir: senales.length === 0,
  }
}

// ── El agregado de la corrida ────────────────────────────────────────────────

/**
 * Resumen de UNA corrida del radar, listo para persistir.
 *
 * Es la contraparte medible de "solo se guarda lo que da sí o probable": sin
 * este documento, nadie puede responder si el clasificador está dejando pasar
 * cosas, porque lo descartado no deja rastro en ninguna colección. Guarda los
 * conteos y una muestra acotada de los descartes que coinciden con el léxico.
 *
 * PURA: el caller pone el reloj y el id. La colección (`corridas_radar`) y su
 * regla de lectura son del bloque que escriba —acá no se toca ninguna regla—.
 */
export interface ResumenCorridaRadar {
  ejecutada_en: string
  /** Ventana consultada, tal como se le pidió a la API. */
  ventana: { desde: string | null; hasta: string | null; solape_dias: number }
  modo: string
  vocabulario_version: string
  filas_vistas: number
  procesos_vistos: number
  persistidos: number
  por_veredicto: Record<VeredictoRadar, number>
  por_senal: Record<SenalClasificacion, number>
  descartes: DescartesIngesta
  /** Los que entraron por evidencia de clase sin texto, separados. */
  evidencia_sin_texto: EvidenciaSinTexto
  /** Qué se está dejando pasar por no abrir Antioquia y Boyacá (B.1c). */
  observados: ObservadosIngesta
  por_familia: Record<FamiliaRup, number>
  por_origen_fecha: Record<OrigenFecha, number>
  adjudicacion_ambigua: number
  presupuesto_problema: Record<Exclude<ProblemaPresupuesto, null>, number>
  modalidades_imprevistas: { crudo: string; procesos: number }[]
  urls_genericas: number
  senales: string[]
  puede_escribir: boolean
}

export function construirResumenCorrida(
  r: ReporteIngestaSecop,
  contexto: {
    ejecutada_en: string
    modo: string
    ventana: { desde: string | null; hasta: string | null; solape_dias: number }
  },
): ResumenCorridaRadar {
  return {
    ejecutada_en: contexto.ejecutada_en,
    ventana: contexto.ventana,
    modo: contexto.modo,
    vocabulario_version: r.vocabulario_version,
    filas_vistas: r.filas_vistas,
    procesos_vistos: r.procesos_vistos,
    persistidos: r.procesos,
    por_veredicto: r.por_veredicto,
    por_senal: r.por_senal,
    descartes: r.descartes,
    evidencia_sin_texto: r.evidencia_sin_texto,
    observados: r.observados,
    por_familia: r.por_familia,
    por_origen_fecha: r.por_origen_fecha,
    adjudicacion_ambigua: r.adjudicacion_ambigua,
    presupuesto_problema: r.presupuesto_problema,
    modalidades_imprevistas: r.modalidades_imprevistas,
    urls_genericas: r.urls_genericas,
    senales: r.senales,
    puede_escribir: r.puede_escribir,
  }
}
