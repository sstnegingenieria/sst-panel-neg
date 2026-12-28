/**
 * Consulta de ingesta a SECOP II (Socrata / SoQL) — sub-bloque B.1 del radar.
 *
 * CONSTRUYE LA CONSULTA, NO LA HACE. Este módulo es puro: devuelve
 * `URLSearchParams`, URLs y cabeceras. Quien dispare la petición será la
 * Cloud Function de su bloque, y los tests de acá no tocan la red.
 *
 * ── LO QUE SE MIDIÓ ANTES DE ESCRIBIR ESTO (09-nov-2026) ────────────────────
 *
 *  · APP TOKEN: NO es obligatorio — las mediciones de este bloque se hicieron
 *    anónimas y todas dieron HTTP 200. Pero sin token Socrata agrupa por IP en
 *    un POOL COMPARTIDO y limita con 429; con token el límite es por
 *    aplicación y la documentación dice que no se limita salvo abuso. Una CF
 *    sale por IPs de egreso compartidas de Google: ahí el pool ajeno es
 *    exactamente el riesgo. RECOMENDACIÓN: usar token, por configuración de
 *    Functions o Remote Config, NUNCA en el código.
 *    Verificado además: un token INVÁLIDO devuelve **403**, no un 200
 *    degradado. Eso es bueno — un token mal configurado falla fuerte — y por
 *    eso `cabecerasConsulta` no tiene camino de "reintento anónimo": un 403
 *    hay que verlo, no esconderlo.
 *    El token va en la CABECERA `X-App-Token` y no en el query string
 *    (Socrata admite `$$app_token` en la URL; las URLs quedan en logs).
 *
 *  · `$limit` AUSENTE = 1.000 FILAS, SIN AVISO. Medido: la misma consulta sin
 *    `$limit` devolvió 1.000 y con `$limit=50001` devolvió las 29.354 que
 *    tiene el filtro. Una cosecha "completa" sin `$limit` es una cosecha
 *    truncada que se ve igual de bien. Por eso `paramsIngesta` SIEMPRE escribe
 *    `$limit`, `$offset` y `$order`.
 *
 *  · PAGINAR SIN `$order` ES RULETA: `$offset` sobre un orden no especificado
 *    puede repetir y saltarse filas. El orden de paginación es
 *    `id_del_proceso ASC` — único por fila dentro de un proceso no, pero
 *    estable; se combina con `fecha_de_publicacion_del` para que la ventana
 *    sea legible.
 *
 *  · ACENTOS: los literales del filtro llevan tildes
 *    (`'Distrito Capital de Bogotá'`, `'Mínima cuantía'`). Construir la URL a
 *    mano en una shell no-UTF-8 mandó `Bogot?` y la API respondió 400. Peor
 *    aún: un literal mal codificado DENTRO de un `in(...)` válido devuelve
 *    **cero filas sin error** — una cosecha vacía que parece "hoy no hubo
 *    nada". Acá todo sale por `URLSearchParams`, que codifica UTF-8.
 *
 *  · VOLUMEN REAL del filtro del brief (tres familias + dos departamentos +
 *    dos modalidades), medido sobre 2025: **3.446 filas / 3.169 procesos** —
 *    unos 12,7 procesos por día hábil, no 17. Sobre todos los años: 29.354
 *    filas.
 *
 *  · ⚠ EL FILTRO POR FAMILIA NO SIRVE COMO RADAR, y es el hallazgo del
 *    bloque. La categoría UNSPC se asigna TARDE. Octubre de 2026, Bogotá +
 *    Cundinamarca con las dos modalidades: **2.238 filas `UNSPECIFIED` contra
 *    21 con código `V1.*`**. Mayo de 2025, mismo filtro: 539 contra 2.344. Y
 *    el mes a mes del filtro completo en 2026 se derrumba justo al final
 *    (jul 356 · ago 248 · sep 124 · **oct 12** · nov 0) mientras el mismo
 *    corte sin familias sigue normal (oct 2.259 · nov 429).
 *    Conclusión medida: el filtro de familias da un CORPUS HISTÓRICO
 *    excelente, pero como radar llega tarde.
 *    **B.1b: Giovanny confirmó el modo `radar` como el de la ingesta** — la
 *    familia sale de la consulta y la clasificación se hace en casa, con el
 *    código arriba y el léxico de `vocabularioNeg.ts` abajo. `historico` queda
 *    para reprocesos.
 *
 *  · `:updated_at` NO SIRVE DE MARCA INCREMENTAL: las 29.354 filas del filtro
 *    tienen el MISMO `:updated_at` (2026-11-08T13:35:42.561Z) — el dataset se
 *    republica completo. La marca es `fecha_de_publicacion_del`, como pide el
 *    brief, pero con VENTANA DE SOLAPE (`ventanaIngesta`): como la categoría
 *    y otros campos cambian después, un `>` pelado congela para siempre la
 *    foto de la primera lectura.
 *
 *  · FILAS SIN `fecha_de_publicacion_del`: 520 en el filtro con familias,
 *    3.785 en el territorio completo (modo radar). Un `where fecha > marca`
 *    las excluye SIEMPRE, en toda corrida.
 *    B.1b lo resuelve con `coalesce(publicación, recepción de ofertas)` —
 *    `EXPR_FECHA_VENTANA` —: 2.859 de esas 3.785 tienen fecha de recepción, así
 *    que entran UNA VEZ en su ventana. Las 926 que no tienen ninguna siguen
 *    entrando por `IS NULL` y el mapeo las marca con
 *    `origen_fecha: 'ninguna'`. `fecha_de_ultima_publicaci` NO sirve: está
 *    vacía en las 3.785 (ver trampa 12 de `secopMapeo.ts`).
 *
 * ── VERIFICACIÓN DEL CONSTRUCTOR CONTRA LA API (09-nov-2026) ────────────────
 * Las URLs que produce este módulo se dispararon contra el endpoint y se
 * compararon con las mediciones hechas a mano antes de escribirlo:
 *   · filtro EXACTO del brief, 2025  ->  3.446 filas  (coincide)
 *   · defectos del módulo, 2025      ->  3.981 filas  (+ sin-fecha + variante)
 *   · `modo: 'radar'`, octubre 2026  ->  2.268 filas  (contra 21 por familia)
 *   · sin ventana (histórico)        ->  29.622 filas
 */

/** Dataset: SECOP II — Procesos de Contratación, en datos.gov.co. */
export const DATASET_SECOP = 'p6dx-8zbt'
export const ENDPOINT_SECOP = `https://www.datos.gov.co/resource/${DATASET_SECOP}.json`

/** Familias UNSPC del RUP de NEG: la lista vive en `secopMapeo.ts`. */
export { FAMILIAS_RUP_NEG } from './secopMapeo'
import { FAMILIAS_RUP_NEG } from './secopMapeo'

/**
 * Territorio de NEG, con el texto EXACTO de SECOP (tildes incluidas).
 *
 * ── UNA SOLA FUENTE DE VERDAD (4-dic-2026) ──────────────────────────────
 * Esto era una copia literal de `DEPARTAMENTOS_NEG`, y al ampliar el radar a
 * Boyacá y Antioquia quedó claro el riesgo: dos listas que tienen que decir
 * lo mismo y que nadie obliga a decirlo. Si la consulta pide menos
 * departamentos de los que el clasificador acepta, esos procesos no llegan
 * nunca y el radar se ve «vacío» sin ningún error. Ahora es la misma lista.
 */
export { DEPARTAMENTOS_NEG as DEPARTAMENTOS_INGESTA } from './semaforo'
import { DEPARTAMENTOS_NEG as DEPARTAMENTOS_INGESTA } from './semaforo'

/**
 * Departamentos que se TRAEN para contarlos, no para abrirlos (B.1c).
 *
 * La consulta los incluye y el clasificador los marca `fuera_de_territorio`
 * con `habria_calificado`, así que ninguno se persiste pero todos quedan
 * contados. Sin traerlos no habría nada que contar, y la decisión de no
 * abrirlos dejaría de ser revisable con número.
 *
 * Costo medido de traerlos: en octubre–noviembre de 2026 Antioquia + Boyacá
 * suman unas 1.800 filas sin clasificar contra las 2.300 del territorio, o
 * sea que la cosecha diaria casi se duplica. Son unos pocos miles de filas por
 * corrida: cabe de sobra en una página de 50.000.
 */
export { DEPARTAMENTOS_OBSERVADOS } from './secopMapeo'
import { DEPARTAMENTOS_OBSERVADOS } from './secopMapeo'

/**
 * Modalidades que entran. Las dos del brief MÁS la variante sin tildes
 * (decisión documentada en la trampa 11 de `secopMapeo.ts`): es menor cuantía
 * sin manifestación de interés — o sea sin sorteo de consolidación, la
 * variante con mejores probabilidades para NEG — y cae igual en rojo por
 * modalidad, así que no inunda la bandeja. Quitarla es borrar una línea.
 *
 * ── EL RÉGIMEN ESPECIAL «CON OFERTAS» (14-nov-2026) ─────────────────────────
 *
 * Entró por un caso que Giovanny encontró a mano: una lista de precalificados
 * de la Universidad Militar Nueva Granada, en Bogotá, para mantenimientos
 * locativos. Entrar en una de esas vale más que una licitación suelta, y
 * quedaba afuera porque su modalidad no estaba acá.
 *
 * MEDIDO antes de agregarla, y la medición parte la decisión en dos:
 *
 *   `Contratación régimen especial`              1.599 calificarían en 2026
 *   `Contratación régimen especial (con ofertas)`    67 calificarían en 2026
 *
 * El régimen especial COMPLETO queda afuera: 1.599 sobre los ~2.662 que trae
 * la cola al año es un 63 % más de un golpe. «Con ofertas» son 67 — 0,3 por
 * día hábil — y lo que traen son colegios y universidades contratando
 * mantenimiento y adecuaciones.
 *
 * La diferencia entre las dos sub-modalidades es que «con ofertas» tiene
 * COMPETENCIA ABIERTA: por eso produce listas de precalificados y por eso es
 * ofertable. La otra es, en su mayoría, contratación directa de régimen
 * especial, donde no hay a qué presentarse.
 *
 * Cae en ROJO por modalidad (`MODALIDAD_SIN_HISTORIAL`): NEG no tiene historia
 * ahí y el semáforo lo dice. Entra a la cola del radar, visible, sin competir
 * por el cupo semanal — que es exactamente lo que se quiere de algo que hay
 * que mirar y sobre lo que no hay evidencia.
 */
export const MODALIDADES_INGESTA = [
  'Mínima cuantía',
  'Selección Abreviada de Menor Cuantía',
  'Seleccion Abreviada Menor Cuantia Sin Manifestacion Interes',
  'Contratación régimen especial (con ofertas)',
] as const

/** Tope de filas por página que admite Socrata. */
export const LIMITE_PAGINA = 50_000

/**
 * Lo que devuelve la API cuando NO se manda `$limit`. No es un default
 * inofensivo: es una cosecha truncada con cara de completa.
 */
export const LIMITE_IMPLICITO_PELIGROSO = 1_000

/**
 * Días de solape por defecto de la ventana incremental.
 *
 * ── 14, Y SE QUEDA EN 14 (decisión de Giovanny, 27-dic-2026) ────────────────
 * El valor de diseño era 45 y el plan decía «vuelve a 45 después de la primera
 * cosecha». No vuelve. Producción lleva 14 desde el principio y lo medido el
 * 27-dic dice que alcanza: **del 16-nov al 12-dic no falta en el Radar ningún
 * proceso publicado, todavía abierto y que pase las reglas de hoy**. Tampoco se
 * baja a 8 ni a 1: la fuente llega 4 a 5 días tarde, así que recortar más
 * empezaría a dejar huecos.
 *
 * Lo que 45 iba a cubrir —que el dataset completa los registros semanas después
 * de publicarlos— lo cubre desde el 27-dic la RELECTURA POR PORTAFOLIO
 * (`portafoliosParaRefrescar`), que es mejor herramienta para eso: pregunta por
 * los procesos que de verdad están en la bandeja, sin fecha de por medio, en
 * vez de volver a cosechar un mes entero del país todos los días.
 */
export const DIAS_SOLAPE_DEFECTO = 14

export type ModoIngesta = 'historico' | 'radar'

/**
 * El radar ingiere en modo `radar` (B.1b, decisión de Giovanny). El filtro por
 * familia a nivel de API deja de ser el camino principal porque no ve lo
 * recién publicado; `historico` queda para reprocesos.
 */
export const MODO_INGESTA_DEFECTO: ModoIngesta = 'radar'

export interface OpcionesIngesta {
  /**
   * `radar` (DEFECTO desde B.1b, confirmado por Giovanny) = territorio +
   * modalidades, SIN filtro de familia en la API: trae también lo
   * `UNSPECIFIED` y la clasificación se hace en casa con `clasificarProceso()`
   * (código arriba, léxico abajo). Es el único modo que ve lo recién
   * publicado — ver el hallazgo del encabezado.
   * `historico` = el filtro original con las familias UNSPC en la consulta.
   * Queda para REPROCESOS: corpus limpio de lo ya clasificado por SECOP.
   */
  modo?: ModoIngesta
  /** Marca inferior, inclusiva: ISO o 'YYYY-MM-DD'. */
  desde?: string | null
  /** Marca superior, inclusiva. */
  hasta?: string | null
  /** Familias a exigir en `modo: 'historico'`. */
  familias?: readonly string[]
  departamentos?: readonly string[]
  /**
   * Traer además los departamentos OBSERVADOS para contarlos (B.1c). Por
   * defecto `true`: no abrirlos es una decisión, y una decisión sin contador
   * no se puede revisar.
   */
  incluir_observados?: boolean
  modalidades?: readonly string[]
  /**
   * Incluir las filas sin fecha de publicación (515 medidas en el filtro).
   * Por defecto `true`: un `>` pelado las pierde en todas las corridas.
   */
  incluir_sin_fecha?: boolean
  limite?: number
  offset?: number
}

/**
 * Escapa un literal de cadena de SoQL. La comilla simple se duplica — es la
 * única vía de inyección posible en una consulta armada por concatenación, y
 * los nombres de entidad y modalidad vienen de datos.
 */
export function literalSoql(v: string): string {
  return `'${v.replace(/'/g, "''")}'`
}

/** `in('a','b')` con los literales escapados. */
export function clausulaIn(campo: string, valores: readonly string[]): string {
  return `${campo} in(${valores.map(literalSoql).join(',')})`
}

/** `(starts_with(cat,'V1.7210') OR …)` — una por familia. */
export function clausulaFamilias(familias: readonly string[] = FAMILIAS_RUP_NEG): string {
  const ors = familias.map(
    f => `starts_with(codigo_principal_de_categoria,${literalSoql(f)})`,
  )
  return `(${ors.join(' OR ')})`
}

/**
 * Expresión de fecha de la ventana: la publicación, y si no hay, la RECEPCIÓN
 * DE OFERTAS (B.1b).
 *
 * `coalesce` está soportado por el SoQL de datos.gov.co — verificado con una
 * consulta real, no supuesto. Importa mucho: de las 3.785 filas del territorio
 * sin fecha de publicación, 2.859 (75,5 %) tienen fecha de recepción, así que
 * con el coalesce entran UNA VEZ en su ventana en vez de entrar en TODAS las
 * corridas por la vía del `IS NULL`. Y 1.830 de ellas tienen recepción en
 * 2026: procesos vivos que de otro modo se leerían fuera de tiempo.
 *
 * `fecha_de_ultima_publicaci` NO entra en el coalesce: está vacía en las
 * 3.785. Ver la trampa 12 de `secopMapeo.ts`.
 */
export const EXPR_FECHA_VENTANA =
  'coalesce(fecha_de_publicacion_del, fecha_de_recepcion_de)'

/**
 * Ventana de fechas. Con `incluir_sin_fecha` la cláusula admite además las
 * filas que no tienen NINGUNA de las dos (926 medidas) — si no, se perderían
 * en todas las corridas, no en una.
 *
 * ── EL CIERRE NO SUSTITUYE A LA PUBLICACIÓN ─────────────────────────────────
 * El tope `hasta` se aplica SOLO a la fecha de publicación. Una fila sin
 * publicar (borrador, en aprobación) tiene el cierre en el FUTURO, así que
 * comparar ese cierre contra «hoy» la sacaba de todas las corridas. Para ellas
 * basta con que el cierre no sea anterior al inicio de la ventana.
 */
export function clausulaFechas(
  desde?: string | null, hasta?: string | null, incluir_sin_fecha = true,
): string | null {
  const campo = EXPR_FECHA_VENTANA
  if (!desde && !hasta) return incluir_sin_fecha ? null : `${campo} IS NOT NULL`
  const publicadas: string[] = []
  if (desde) publicadas.push(`fecha_de_publicacion_del >= ${literalSoql(desde)}`)
  if (hasta) publicadas.push(`fecha_de_publicacion_del <= ${literalSoql(hasta)}`)
  const sinPublicar = 'fecha_de_publicacion_del IS NULL AND '
    + (desde
      ? `fecha_de_recepcion_de >= ${literalSoql(desde)}`
      : 'fecha_de_recepcion_de IS NOT NULL')
  const rango = `(${publicadas.join(' AND ')}) OR (${sinPublicar})`
  return incluir_sin_fecha ? `(${rango} OR ${campo} IS NULL)` : `(${rango})`
}

/** El `$where` completo del filtro de ingesta. */
export function whereIngesta(opciones: OpcionesIngesta = {}): string {
  const {
    modo = MODO_INGESTA_DEFECTO,
    desde = null,
    hasta = null,
    familias = FAMILIAS_RUP_NEG,
    departamentos = DEPARTAMENTOS_INGESTA,
    incluir_observados = true,
    modalidades = MODALIDADES_INGESTA,
    incluir_sin_fecha = true,
  } = opciones

  const deptos = incluir_observados
    ? [...departamentos, ...DEPARTAMENTOS_OBSERVADOS]
    : [...departamentos]

  const clausulas: string[] = []
  if (modo === 'historico') clausulas.push(clausulaFamilias(familias))
  clausulas.push(clausulaIn('departamento_entidad', deptos))
  clausulas.push(clausulaIn('modalidad_de_contratacion', modalidades))
  const fechas = clausulaFechas(desde, hasta, incluir_sin_fecha)
  if (fechas) clausulas.push(fechas)

  return clausulas.join(' AND ')
}

/**
 * Orden de paginación. ESTABLE y explícito: sin `$order`, `$offset` puede
 * repetir y saltarse filas, y una cosecha paginada queda con huecos que nadie
 * ve.
 */
export const ORDEN_INGESTA = `${EXPR_FECHA_VENTANA} ASC, id_del_proceso ASC`

/**
 * Parámetros de una página. `$limit` SIEMPRE presente (ver
 * `LIMITE_IMPLICITO_PELIGROSO`); `URLSearchParams` se encarga de codificar los
 * acentos en UTF-8.
 */
export function paramsIngesta(opciones: OpcionesIngesta = {}): URLSearchParams {
  const limite = Math.min(opciones.limite ?? LIMITE_PAGINA, LIMITE_PAGINA)
  const offset = opciones.offset ?? 0
  const p = new URLSearchParams()
  p.set('$where', whereIngesta(opciones))
  p.set('$order', ORDEN_INGESTA)
  p.set('$limit', String(limite))
  p.set('$offset', String(offset))
  return p
}

/** URL completa de una página de la ingesta. */
export function urlIngesta(opciones: OpcionesIngesta = {}): string {
  return `${ENDPOINT_SECOP}?${paramsIngesta(opciones).toString()}`
}

/** Parámetros de un `count(1)` con el MISMO `$where` — para verificar el total. */
export function paramsConteo(opciones: OpcionesIngesta = {}): URLSearchParams {
  const p = new URLSearchParams()
  p.set('$select', 'count(1) as total')
  p.set('$where', whereIngesta(opciones))
  return p
}

export function urlConteo(opciones: OpcionesIngesta = {}): string {
  return `${ENDPOINT_SECOP}?${paramsConteo(opciones).toString()}`
}

// ── Relectura por portafolio (27-dic-2026) ───────────────────────────────────

/**
 * Cuántos portafolios caben en un `in(...)`. El operador `in` de SoQL no tiene
 * el tope de 30 de Firestore, pero la URL sí tiene un largo razonable: un
 * identificador de portafolio ronda los 20 caracteres, así que 100 por consulta
 * deja la URL cómodamente por debajo de los 4 KB.
 */
export const MAX_PORTAFOLIOS_POR_CONSULTA = 100

/**
 * Tope de filas por lote de relectura. Un portafolio tiene una fila por fase
 * —las más largas rondan la docena—, así que 100 portafolios no deberían pasar
 * de unas pocas centenas. Si un lote devuelve ESTE número exacto, la cosecha
 * puede estar cortada y quien llama tiene que fallar, no asumir.
 */
export const LIMITE_RELECTURA = 5_000

/**
 * Parámetros de la relectura de unos portafolios concretos.
 *
 * SIN filtro de fecha, de departamento ni de modalidad: estos procesos YA están
 * en el Radar porque alguna vez pasaron el filtro, y lo que se busca ahora es
 * qué les pasó después. Volver a filtrarlos solo podría dejar fuera justo al
 * que cambió (una entidad que corrige el departamento, por ejemplo).
 */
export function paramsPorPortafolios(
  portafolios: readonly string[],
): URLSearchParams {
  const p = new URLSearchParams()
  p.set('$where', clausulaIn('id_del_portafolio', portafolios))
  p.set('$order', 'id_del_proceso ASC')
  p.set('$limit', String(LIMITE_RELECTURA))
  return p
}

export function urlPorPortafolios(portafolios: readonly string[]): string {
  return `${ENDPOINT_SECOP}?${paramsPorPortafolios(portafolios).toString()}`
}

/**
 * Los portafolios en lotes de `MAX_PORTAFOLIOS_POR_CONSULTA`.
 *
 * No confundir con `lotesDePortafolios` de `radarCorrida.ts`, que parte en
 * lotes de 30 para el `in` de FIRESTORE. Este es para el `in` de SoQL, que
 * aguanta más.
 */
export function lotesDeRelectura(
  portafolios: readonly string[],
  tamano: number = MAX_PORTAFOLIOS_POR_CONSULTA,
): string[][] {
  const out: string[][] = []
  for (let i = 0; i < portafolios.length; i += tamano) {
    out.push(portafolios.slice(i, i + tamano))
  }
  return out
}

/**
 * Cabeceras de la petición. El token va acá, NUNCA en la URL.
 *
 * Sin token la petición funciona pero comparte pool por IP (429 posible); con
 * token inválido la API responde 403 — y eso NO se reintenta en anónimo: un
 * token mal configurado tiene que doler.
 */
export function cabecerasConsulta(appToken?: string | null): Record<string, string> {
  const h: Record<string, string> = { Accept: 'application/json' }
  const t = (appToken ?? '').trim()
  if (t !== '') h['X-App-Token'] = t
  return h
}

/** ¿Hace falta token? No para funcionar; sí para no depender de un pool ajeno. */
export const APP_TOKEN_OBLIGATORIO = false

// ── Ventana incremental ──────────────────────────────────────────────────────

export interface VentanaIngesta {
  desde: string | null
  hasta: string | null
  /** Días de solape aplicados hacia atrás sobre la marca. */
  solape_dias: number
  /** `true` en la primera corrida (sin marca): barrido completo. */
  primera_corrida: boolean
}

/**
 * Calcula la ventana a consultar a partir de la marca de la última corrida.
 *
 * NO es `fecha > marca`. Se retrocede `solape_dias` porque el dataset
 * COMPLETA los registros después de publicarlos: en octubre de 2026 el 99 %
 * de las filas del territorio todavía estaba `UNSPECIFIED` y su código UNSPC
 * aparece semanas más tarde. Con un `>` pelado, cada proceso se leería UNA
 * sola vez — en el momento en que menos se sabe de él — y el radar se quedaría
 * con esa foto para siempre.
 *
 * El solape no duplica nada: el doc id es determinístico (`docIdSecop`), así
 * que re-leer ACTUALIZA el mismo documento.
 *
 * Sin marca (primera corrida) devuelve `desde: null` — barrido completo.
 */
export function ventanaIngesta(
  marcaUltimaCorrida: string | null | undefined,
  ahora: Date,
  solape_dias: number = DIAS_SOLAPE_DEFECTO,
): VentanaIngesta {
  const hasta = iso(ahora)
  if (!marcaUltimaCorrida) {
    return { desde: null, hasta, solape_dias, primera_corrida: true }
  }
  const base = new Date(marcaUltimaCorrida)
  if (Number.isNaN(base.getTime())) {
    // Marca corrupta: barrido completo antes que una ventana inventada.
    return { desde: null, hasta, solape_dias, primera_corrida: true }
  }
  const desde = new Date(base.getTime() - solape_dias * 86_400_000)
  return { desde: iso(desde), hasta, solape_dias, primera_corrida: false }
}

const iso = (d: Date): string => d.toISOString().slice(0, 10)

/**
 * Páginas necesarias para `total` filas. Se calcula CONTRA EL CONTEO de la
 * API, no contra lo que devolvió la primera página: así una cosecha corta se
 * nota.
 */
export function paginasPara(total: number, limite: number = LIMITE_PAGINA): number {
  if (total <= 0) return 0
  return Math.ceil(total / Math.min(limite, LIMITE_PAGINA))
}

/**
 * Compara lo cosechado contra el conteo declarado por la API. Devuelve el
 * faltante y si la cosecha es aceptable — la guarda de "no comprobar el
 * resultado": que las páginas no hayan tirado error no significa que estén
 * todas.
 */
export function verificarCosecha(total_api: number, filas_cosechadas: number): {
  completa: boolean
  faltan: number
  senal: string | null
} {
  const faltan = total_api - filas_cosechadas
  if (faltan === 0) return { completa: true, faltan: 0, senal: null }
  return {
    completa: false,
    faltan,
    senal: faltan > 0
      ? `COSECHA INCOMPLETA: la API declara ${total_api} filas y se trajeron `
        + `${filas_cosechadas} (faltan ${faltan}). No se escribe con una cosecha a medias.`
      : `COSECHA MAYOR QUE EL CONTEO: ${filas_cosechadas} filas contra ${total_api} `
        + `declaradas (${-faltan} de más) — probable paginación sin $order.`,
  }
}
