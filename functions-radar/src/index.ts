/**
 * RADAR DE LICITACIONES · la tarea programada (B.2).
 *
 * Codebase `radar`, separado del `default` a propósito: este necesita un paso
 * de build (importa la lógica TypeScript del repo) y el otro no. Las 12
 * funciones del codebase `default` no cambian ni se re-despliegan por esto.
 *
 * ── ESTA FUNCIÓN NO DECIDE NADA ─────────────────────────────────────────────
 *
 * Trae páginas, lee, escribe y registra. TODAS las decisiones viven en la capa
 * pura, con tests: la consulta (`secopConsulta`), la clasificación
 * (`secopMapeo`), y la guarda de volumen, la re-escritura idempotente y el
 * registro de la corrida (`radarCorrida`). Si algo de lo que hace esta función
 * te parece una decisión, está en el lugar equivocado.
 *
 * ── LO QUE PROTEGE A KAREN ──────────────────────────────────────────────────
 *
 *  · GUARDA DE VOLUMEN: la primera corrida no vuelca el histórico. Sin marca,
 *    o con una ventana de más de 120 días, o con más documentos nuevos que el
 *    tope, la corrida NO escribe — y deja registro de que no escribió.
 *  · IDEMPOTENCIA: el doc id es determinístico (`docIdSecop`), así que releer
 *    actualiza y nunca duplica; y el patch de re-lectura solo toca lo
 *    descriptivo: jamás el estado, el consecutivo, el semáforo, el override ni
 *    la oferta de NEG.
 *  · COMPARE-BEFORE-WRITE: si nada cambió, no se escribe. Una corrida que
 *    reescribe miles de documentos idénticos cada día cuesta dinero y dispara
 *    los triggers de los otros frentes.
 *
 * ── DÓNDE QUEDA EL ESTADO ───────────────────────────────────────────────────
 *
 * Todo en `configuracion/radar_secop`: la marca, el registro de la última
 * corrida, el historial acotado y el acumulado. Es el patrón de
 * `configuracion/censo_consecutivos` (lo escribe solo su CF con Admin SDK; el
 * panel lo lee por el match genérico de `configuracion` = `accesoSIGP`), y
 * tiene una consecuencia práctica: **NO hace falta regla nueva**. Una colección
 * `corridas_radar` habría exigido su propia regla de lectura sin dar nada que
 * este documento no dé.
 *
 * ── APP TOKEN: ARRANCA SIN ÉL ───────────────────────────────────────────────
 *
 * Decisión explícita: el radar **arranca sin app token**. Dos corridas diarias
 * son un volumen mínimo y el riesgo de 429 por el pool compartido de IPs de
 * Google es bajo a esa frecuencia. Entra después, por configuración, SIN tocar
 * código.
 *
 * DÓNDE SE PONE, cuando esté:
 *
 *   1. Crear `functions-radar/.env` (está gitignoreado — no se commitea):
 *          SECOP_APP_TOKEN=el-token-que-entregue-socrata
 *      Para un token distinto por proyecto: `functions-radar/.env.neg-sst-app`.
 *   2. Volver a desplegar SOLO este codebase:
 *          firebase deploy --only functions:radar
 *
 * Eso es todo: firebase-tools carga ese `.env` como variables de entorno de la
 * función al desplegar. Sin variable, el valor es `''` y
 * `cabecerasConsulta('')` no manda la cabecera — la petición sale anónima, que
 * es el estado de arranque.
 *
 * El token va en la cabecera `X-App-Token`, NUNCA en el query string (Socrata
 * también acepta `$$app_token` en la URL; las URLs quedan en logs). Y con
 * token inválido la API responde 403 y la corrida FALLA a propósito — no hay
 * reintento anónimo, porque un token mal configurado tiene que doler.
 *
 * ── SI EL SCHEDULER FALLA ───────────────────────────────────────────────────
 *
 * No se pierde nada: la marca no avanza y la siguiente corrida cubre el hueco
 * (más el solape). La alarma es la fecha de `ultima_corrida` en el documento:
 * un radar vencido se muestra como "no sé", que es distinto de "no hay nada".
 * Re-corrida a mano: consola de GCP → Cloud Scheduler → job
 * `firebase-schedule-ingerirRadarSecop-us-central1` → "Forzar ejecución".
 *
 * ── SI LA CORRIDA SE MUERE A MITAD (28-dic-2026) ────────────────────────────
 *
 * Eso es OTRA cosa, y durante semanas no se vio: el scheduler disparó, la
 * función arrancó, escribió sus nacimientos y murió en el refresco. Como el
 * registro de la corrida se escribe AL FINAL, no quedó ni rastro: el panel
 * mostraba la corrida del día anterior como si todo estuviera al día.
 *
 * Ahora la corrida deja `en_curso` ANTES de empezar y lo va moviendo de tramo;
 * el registro final lo borra. Si queda puesto, la corrida murió y el documento
 * dice dónde. Además: un documento que no se puede escribir se SALTA y se
 * cuenta —no se lleva el lote por delante—, un tramo que falla no detiene a
 * los demás, y mientras haya un tramo caído la MARCA NO AVANZA, así que la
 * siguiente corrida vuelve por la misma ventana.
 */
import { onSchedule } from 'firebase-functions/v2/scheduler'
import { logger } from 'firebase-functions'
import { initializeApp, getApps } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import type { Firestore } from 'firebase-admin/firestore'
import { createHash } from 'node:crypto'

import {
  urlIngesta, urlConteo, cabecerasConsulta, ventanaIngesta,
  verificarCosecha, LIMITE_PAGINA, MODO_INGESTA_DEFECTO,
  urlPorPortafolios, lotesDeRelectura, LIMITE_RELECTURA,
} from '../../src/utils/sigp/secopConsulta'
import { ingerirSecop, construirResumenCorrida } from '../../src/utils/sigp/secopMapeo'
import type { FilaSecop, LicitacionDetectada } from '../../src/utils/sigp/secopMapeo'
import {
  terminosVigentes, negativosVigentes, versionVocabularioVigente,
} from '../../src/types/sigp/vocabularioNeg'
import type { RegistroVocabularioNeg } from '../../src/types/sigp/vocabularioNeg'
import {
  RUTA_ESTADO_RADAR, RUTA_VOCABULARIO_NEG, rutaAvisoFuente, rutaLicitacion,
  validarRutaEscritura,
  COL_LICITACIONES,
} from '../../src/utils/sigp/radarRutas'
import { avisosAlAsignado } from '../../src/utils/sigp/avisoFuenteAsignado'
import {
  evaluarVentana, evaluarVolumen, cuantosCrearia, planearEscritura, construirRegistroCorrida,
  indiceAdopcion,
  marcaSiguiente, ultimaPublicacion, sellarParaEscritura, fechasATimestamp, avanzarEstadoRadar,
  portafoliosParaRefrescar,
  resolverPorPortafolio, fusionarManifestacionEnPatch, campoEnConflicto,
  resumenLegible, ACTOR_RADAR, ESTADO_RADAR_INICIAL,
} from '../../src/utils/sigp/radarCorrida'
import type {
  EstadoRadar, TramoCorrida, DocumentoSaltado, AporteManifestacion,
} from '../../src/utils/sigp/radarCorrida'
import { isoEnBogota } from '../../src/utils/sigp/calendarioColombia'
import {
  idsParaConsultar, lotesDeIds, mapearCronogramaAbierto, naceConManifestacionVencida,
  planearManifestaciones, urlCronograma,
} from '../../src/utils/sigp/cronogramaAbierto'
import type {
  CronogramaAbierto, EntradaManifestacion, EscrituraManifestacion,
  FilaCronograma, FuenteManifestacion,
} from '../../src/utils/sigp/cronogramaAbierto'

if (getApps().length === 0) initializeApp()

/**
 * El app token, leído del entorno.
 *
 * ⚠ NO se usa `defineString` de `firebase-functions/params`, y la razón se
 * midió: con un parámetro declarado y sin valor, **el emulador se DETIENE a
 * pedirlo por consola** (`? Enter a string value for SECOP_APP_TOKEN:`) y no
 * llega nunca a "All emulators ready". Eso colgaría el emulador de CUALQUIER
 * frente que tuviera este codebase construido en su worktree — un `default: ''`
 * no lo evita.
 *
 * `process.env` no pregunta nada. Y el mecanismo de configuración es el mismo:
 * firebase-tools carga `functions-radar/.env` (o `.env.<projectId>`) como
 * variables de entorno de la función al desplegar. Sin archivo, el valor es
 * `''` y la petición sale anónima.
 */
const appToken = (): string => (process.env.SECOP_APP_TOKEN ?? '').trim()

/**
 * LAS DOS UNICAS PUERTAS a Firestore de esta funcion.
 *
 * Todo `db.doc(...)` de este archivo pasa por una de estas dos lineas, y la de
 * escritura valida la ruta contra la lista blanca de `radarRutas.ts`. No es
 * estilo: con `datastore.user` la cuenta puede escribir en cualquier parte de
 * la base, asi que el limite vive en el codigo — y su test lee ESTE archivo
 * para verificar que no hay una tercera puerta.
 */
const refLectura = (db: Firestore, ruta: string) => db.doc(ruta)
const refEscritura = (db: Firestore, ruta: string) => db.doc(validarRutaEscritura(ruta))
/**
 * La TERCERA puerta, y la única consulta de esta función.
 *
 * Las otras dos resuelven documentos por ruta. Esta hace falta porque buscar
 * un documento por `radar.portafolio` es una CONSULTA, y una consulta necesita
 * la colección, no un documento.
 *
 * Existe como puerta —y no como un `db.collection(...)` suelto donde se
 * necesita— por lo mismo que las otras dos: que haya UN solo lugar donde esta
 * función nombra Firestore, y que el nombre de la colección venga de
 * `radarRutas.ts` en vez de estar escrito a mano acá. Hay un test que cuenta
 * las apariciones de `db.collection(` y exige que sea esta línea.
 *
 * Es de LECTURA: no se usa para escribir. La escritura sigue pasando por
 * `refEscritura`, que valida la ruta.
 */
const consultaLectura = (db: Firestore) => db.collection(COL_LICITACIONES)

/** Tamaño de los lotes de escritura. El límite de Firestore es 500. */
const LOTE_ESCRITURA = 400
/** Documentos por lectura masiva. */
const LOTE_LECTURA = 200

const hash = (s: string) => createHash('sha1').update(s, 'utf8').digest('hex').slice(0, 8)

const trozos = <T>(xs: readonly T[], n: number): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n))
  return out
}

/** GET con la cabecera del token. Un no-2xx LANZA: el silencio no es un dato. */
async function traer(url: string, token: string): Promise<unknown> {
  const r = await fetch(url, { headers: cabecerasConsulta(token) })
  if (!r.ok) {
    const cuerpo = (await r.text()).slice(0, 300)
    throw new Error(`SECOP respondió ${r.status}: ${cuerpo}`)
  }
  return r.json()
}

/** `count(1)` de la ventana: el número contra el que se verifica la cosecha. */
async function contar(opciones: Parameters<typeof urlConteo>[0], token: string): Promise<number> {
  const j = await traer(urlConteo(opciones), token)
  const fila = Array.isArray(j) ? (j[0] as Record<string, unknown> | undefined) : undefined
  const n = Number(fila?.total ?? NaN)
  if (!Number.isFinite(n)) throw new Error('el conteo de SECOP no vino como número')
  return n
}

/** Cosecha paginada con `$order` y `$offset`, verificada contra el conteo. */
async function cosechar(
  opciones: Parameters<typeof urlIngesta>[0], total: number, token: string,
): Promise<FilaSecop[]> {
  const filas: FilaSecop[] = []
  for (let offset = 0; offset < total; offset += LIMITE_PAGINA) {
    const pagina = await traer(urlIngesta({ ...opciones, offset, limite: LIMITE_PAGINA }), token)
    if (!Array.isArray(pagina)) throw new Error('una página de SECOP no vino como lista')
    filas.push(...(pagina as FilaSecop[]))
    if (pagina.length === 0) break
  }
  return filas
}

/**
 * El cronograma de los procesos que se piden, del dataset `f3ev-294c`.
 *
 * Va por lotes de ids porque la consulta es un `in(...)`: una URL con miles de
 * ids no la acepta nadie. Un lote que falle LANZA, igual que la cosecha — una
 * corrida que se queda sin la mitad de las fechas y no lo dice es peor que una
 * que no corre.
 */
async function traerCronogramas(
  ids: readonly string[], token: string,
): Promise<Map<string, CronogramaAbierto>> {
  const filas: FilaCronograma[] = []
  for (const lote of lotesDeIds(ids)) {
    const pagina = await traer(urlCronograma(lote), token)
    if (!Array.isArray(pagina)) {
      throw new Error('una página del cronograma no vino como lista')
    }
    filas.push(...(pagina as FilaCronograma[]))
  }
  return mapearCronogramaAbierto(filas)
}

/**
 * Relee los portafolios que ya no caen en la ventana de publicación.
 *
 * Por qué existe: ver `portafoliosParaRefrescar`. Un lote que vuelve con el
 * tope exacto de filas LANZA: puede estar cortado, y un refresco a medias que
 * calla es peor que uno que no corre —la misma regla de `verificarCosecha`.
 */
async function releerPorPortafolio(
  portafolios: readonly string[], token: string,
): Promise<FilaSecop[]> {
  const filas: FilaSecop[] = []
  for (const lote of lotesDeRelectura(portafolios)) {
    const pagina = await traer(urlPorPortafolios(lote), token)
    if (!Array.isArray(pagina)) {
      throw new Error('una página de la relectura no vino como lista')
    }
    if (pagina.length >= LIMITE_RELECTURA) {
      throw new Error(`un lote de relectura devolvió ${pagina.length} filas `
        + '(el tope): la cosecha puede estar cortada')
    }
    filas.push(...(pagina as FilaSecop[]))
  }
  return filas
}

/**
 * Opciones comunes de las dos corridas. Una sola implementación; lo único que
 * cambia entre las dos es la hora.
 */
const OPCIONES_CORRIDA = {
  /**
   * CUENTA DE SERVICIO DEDICADA, con el unico rol que necesita:
   * `roles/datastore.user`. Sin esto, una CF de 2a generacion corre con la
   * cuenta de computo por defecto, que en este proyecto trae `roles/editor`:
   * **12.497 permisos** sobre todo el proyecto, medidos contra la API de IAM,
   * contra los **23** de datastore.user.
   *
   * ⚠ LO QUE ESTO **NO** HACE, dicho con las palabras del hallazgo:
   * `datastore.user` es **todo-o-nada sobre la base de datos**. No acota a
   * `licitaciones` ni a `configuracion/radar_secop` — IAM no llega a nivel de
   * coleccion (Firestore no acepta *conditional role bindings*) y los
   * clientes de servidor OMITEN las Security Rules. Lo que acota las rutas es
   * `radarRutas.ts` y su test, que lee este archivo.
   *
   * Todo medido y citado en `docs/radar-cuenta-de-servicio.md`.
   *
   * Si la cuenta NO existe en el proyecto, el deploy FALLA con un error de
   * IAM — por eso esta linea entro en su propio PR, despues de crearla, y no
   * junto con el codebase.
   */
  serviceAccount: 'radar-secop@neg-sst-app.iam.gserviceaccount.com',
  timeZone: 'America/Bogota',
  timeoutSeconds: 540,
  memory: '512MiB' as const,
  retryCount: 0,
}

/**
 * DOS CORRIDAS AL DÍA: 06:30 y 14:00, lunes a viernes, hora de Bogotá.
 *
 * No es redundancia, es la ventana. Medimos que el cierre
 * (`fecha_de_recepcion_de`) cae entre 4 y 13 días después de la publicación:
 * en una mínima cuantía, **un día de retraso es entre el 8 % y el 25 % del
 * tiempo disponible** para decidir y armar la propuesta. Con una sola corrida
 * a las 6:30, un proceso publicado a las 8 de la mañana se ve al día
 * siguiente — y ese día sale del lado de NEG.
 *
 * El costo es despreciable: cada corrida son un `count(1)`, una o dos páginas
 * de la API y unas decenas de escrituras. La de la tarde suele encontrar poco
 * que crear, porque el doc id es determinístico y el compare-before-write deja
 * en cero lo que no cambió.
 *
 * SON DOS EXPORTS Y NO UN CRON porque unix-cron no puede expresar dos horas
 * con MINUTOS DISTINTOS en una sola expresión: `30 6,14` daría 6:30 y 14:30, y
 * `0,30 6,14` daría cuatro disparos. Dos exports sobre EL MISMO handler dan
 * las horas exactas sin duplicar una línea de lógica. Cloud Scheduler crea un
 * job por cada uno:
 * `firebase-schedule-ingerirRadarSecopManana-us-central1` y
 * `firebase-schedule-ingerirRadarSecopTarde-us-central1`.
 */
async function corridaDelRadar(): Promise<void> {
  const db = getFirestore()
  const token = appToken()
  const inicio = new Date()
  const corridaId = inicio.toISOString()
  // EL DÍA DE LA DETECCIÓN, en Bogotá. Con el que se compara el cierre para
  // decidir si un proceso nace vencido: la función corre en UTC y a las 7 p.m.
  // de Bogotá el día UTC ya cambió.
  const hoyIso = isoEnBogota(inicio)

  // ── 1. Estado y léxico ──
  const [snapEstado, snapVocab] = await Promise.all([
    refLectura(db, RUTA_ESTADO_RADAR).get(),
    refLectura(db, RUTA_VOCABULARIO_NEG).get(),
  ])
  const estado: EstadoRadar = snapEstado.exists
    ? { ...ESTADO_RADAR_INICIAL, ...(snapEstado.data() as Partial<EstadoRadar>) }
    : ESTADO_RADAR_INICIAL
  const registroVocab = snapVocab.exists
    ? (snapVocab.data() as RegistroVocabularioNeg)
    : null
  const terminos = terminosVigentes(registroVocab)
  // De la MISMA lectura que los términos. Dejarlos caer al empaquetado por su
  // cuenta mezclaría las palabras de un documento con los bloqueos del bundle
  // — dos versiones del léxico decidiendo juntas, y el reporte nombrando una.
  const negativos = negativosVigentes(registroVocab)
  const vocabulario_version = versionVocabularioVigente(registroVocab)

  const ventana = ventanaIngesta(estado.marca, inicio, estado.solape_dias)
  // ── DOS POBLACIONES, DOS CAMINOS ────────────────────────────────────────────
  //
  // `incluir_sin_fecha: false` es lo único que separa la corrida automática del
  // barrido autorizado, y la razón NO es el volumen: son poblaciones con
  // comportamiento distinto.
  //
  //  · Las que TIENEN fecha entran por ventana incremental y crecen con el
  //    tiempo: la ventana las selecciona y el solape las vuelve a leer mientras
  //    el dataset las completa.
  //  · Las que NO tienen ninguna entran por `IS NULL`, así que entran ENTERAS en
  //    CUALQUIER ventana. Son un pozo fijo: 1.818 filas medidas contra la API,
  //    idénticas a 4, 14, 21 y 45 días.
  //
  // Mezclarlas rompe el guard de calidad: `MAX_PCT_SIN_FECHA` compara un
  // conjunto constante contra uno variable, así que la proporción no puede
  // bajar del 10 % en ninguna ventana (medido: 96,2 % a 4 días, 24,6 % a 45) y
  // `puede_escribir` quedaba en `false` para siempre. El guard medía algo que no
  // podía variar — o sea, no medía nada.
  //
  // Separadas, el guard recupera su sentido: si algún día la consulta empieza a
  // traer basura de verdad, el porcentaje sube y detiene.
  //
  // El pozo no se pierde: entra por un BARRIDO AUTORIZADO aparte, y se reconoce
  // en el documento por `radar.origen_fecha === 'ninguna'`.
  const consulta = {
    modo: MODO_INGESTA_DEFECTO,
    desde: ventana.desde,
    hasta: ventana.hasta,
    incluir_sin_fecha: false,
  }
  // ── 1-ter. EL RASTRO DE LA CORRIDA ──
  //
  // Antes de pedirle nada a nadie. Si la corrida se muere de acá en adelante,
  // esto es lo único que queda diciendo que pasó y dónde se quedó: el registro
  // de la corrida se escribe al FINAL, y la del 28-dic-2026 nunca llegó.
  //
  // Dos escrituras más por corrida (una por tramo que avanza) sobre un solo
  // documento: dos corridas al día lo hacen irrelevante al lado de no saber.
  const tramosFallidos: TramoCorrida[] = []
  const saltados: DocumentoSaltado[] = []
  // El tramo vive en el DOCUMENTO, no en una variable: una variable se muere
  // con el proceso, y lo que hay que saber es justo lo que pasó cuando el
  // proceso se murió.
  const anotarTramo = async (t: TramoCorrida): Promise<void> => {
    try {
      await refEscritura(db, RUTA_ESTADO_RADAR).set({
        en_curso: { corrida_id: corridaId, iniciada_en: corridaId, tramo: t },
      }, { merge: true })
    } catch (e) {
      // Si NI ESTO se puede escribir, la corrida igual sigue: el rastro es
      // para saber, no una compuerta.
      logger.warn('radar: no se pudo anotar el tramo', { tramo: t, error: String(e) })
    }
  }
  /**
   * Un tramo que falla queda anotado y la corrida CONTINÚA con el siguiente.
   * Los nacimientos ya escritos se quedan escritos; la marca no avanza (ver
   * `marcaSiguiente`), así que la próxima corrida vuelve por esta ventana.
   */
  const enTramo = async <T>(t: TramoCorrida, paso: () => Promise<T>): Promise<T | null> => {
    await anotarTramo(t)
    try {
      return await paso()
    } catch (e) {
      tramosFallidos.push(t)
      logger.error('radar: TRAMO CAÍDO', { tramo: t, error: String(e) })
      return null
    }
  }

  await anotarTramo('arranque')
  logger.info('radar: arranca', { ventana, vocabulario_version, con_token: token !== '' })

  // ── 1-bis. GUARDA DE VENTANA, ANTES DE LA PRIMERA PETICIÓN ──
  //
  // Esto estaba aguas abajo de la cosecha, y era un defecto. Con `desde: null`
  // la ventana abarca TODO el dataset: 319.531 filas medidas contra la API real,
  // en páginas de 50.000, contra una función de 512 MiB. La corrida moría por
  // memoria o por tiempo ANTES de llegar a la guarda, así que la guarda no
  // impedía nada — solo habría explicado, si hubiera llegado a hablar.
  //
  // Lo único que necesitan las reglas de ventana es la ventana, así que se
  // evalúan acá: sin contar, sin cosechar, sin una sola petición. El registro
  // queda igual que siempre, con `escritura: null` y el motivo — y con los
  // contadores en cero, que es la verdad: no se leyó nada.
  const ventanaOk = evaluarVentana(ventana, { autorizado_manual: estado.autorizado_manual === true })
  if (!ventanaOk.procede) {
    // El resumen vacío se DERIVA de un reporte sin filas, no se escribe a mano:
    // así su forma no puede divergir de la del resumen real.
    const resumen = construirResumenCorrida(
      ingerirSecop([], hash, { terminos, negativos, vocabulario_version }),
      {
        ejecutada_en: corridaId,
        modo: MODO_INGESTA_DEFECTO,
        ventana: { desde: ventana.desde, hasta: ventana.hasta, solape_dias: ventana.solape_dias },
      },
    )
    const registro = construirRegistroCorrida(resumen, ventanaOk, null,
      marcaSiguiente(ventana, false, estado.marca),
      planearEscritura([], new Map(), hoyIso).excluidos_por_piso)
    await refEscritura(db, RUTA_ESTADO_RADAR).set(avanzarEstadoRadar(estado, registro), { merge: false })
    logger.warn('radar: NO se consultó la API', {
      motivo: ventanaOk.motivo, sugerencia: ventanaOk.sugerencia,
    })
    return
  }

  // ── 2. Cosecha verificada ──
  //
  // Los tramos de LECTURA (cosecha, identidad, plan) no se envuelven: si no
  // hay datos no hay nada que escribir, y seguir sería fingir una corrida. Lo
  // que cambió es que ahora, cuando revientan, `en_curso` queda diciendo cuál
  // fue. Los tramos de ESCRITURA sí van envueltos, más abajo.
  await anotarTramo('cosecha')
  const total = await contar(consulta, token)
  const filas = await cosechar(consulta, total, token)
  const cosecha = verificarCosecha(total, filas.length)
  if (!cosecha.completa) {
    // Una cosecha a medias no se escribe: «no falló» no es «funcionó».
    throw new Error(cosecha.senal ?? 'cosecha incompleta')
  }

  // ── 3. Clasificación (pura) ──
  const reporte = ingerirSecop(filas, hash, { terminos, negativos, vocabulario_version })
  const resumen = construirResumenCorrida(reporte, {
    ejecutada_en: corridaId,
    modo: MODO_INGESTA_DEFECTO,
    ventana: { desde: ventana.desde, hasta: ventana.hasta, solape_dias: ventana.solape_dias },
  })

  // ── 4. Qué hay ya en la colección ──
  //
  // ── LA PREGUNTA SE LE HACE A LA COLECCIÓN, NO A LA COSECHA (v1.2) ────────
  //
  // Antes esto preguntaba «¿existe este doc_id?» una vez por fila cosechada, y
  // después «¿qué documento tiene este portafolio?» en lotes de 30. Servía
  // mientras la lista de refresco traía solo los fuera de familia (unas 50).
  // Desde la v1.2 entran TODOS los descartados, y preguntar fila por fila se
  // vuelve absurdo — medido el 5-dic-2026 contra el dataset público: una
  // corrida ve 6.278 filas y 5.146 portafolios distintos, o sea ~6.300
  // lecturas de documento más ~172 consultas `in` por corrida, todos los días.
  //
  // La colección entera ronda los 730 documentos. Así que se lee UNA VEZ,
  // paginada, y las dos preguntas se responden en memoria. Es ~8 veces más
  // barato que la versión literal y también más barato que lo que había, y
  // además es más completo: encuentra el documento de CUALQUIER fila
  // cosechada, no solo de las que se nos ocurrió preguntar.
  //
  // ⚠ CUÁNDO HAY QUE VOLVER A MIRAR ESTO: el costo pasó a depender del tamaño
  // de la COLECCIÓN, no de la cosecha. Mientras la colección sea más chica que
  // la cosecha (~6.000 documentos) esto gana. Si algún día la pasa, conviene
  // volver a una lectura selectiva — y el número para decidirlo está en el
  // `logger.info` de abajo, no en una suposición.
  await anotarTramo('identidad')
  const existentes = new Map<string, Partial<LicitacionDetectada>>()
  const docIdPorPortafolio = new Map<string, string>()
  {
    let ultimo: string | null = null
    for (;;) {
      let q = consultaLectura(db).orderBy('__name__').limit(LOTE_LECTURA)
      if (ultimo !== null) q = q.startAfter(ultimo)
      const snap = await q.get()
      if (snap.empty) break
      for (const d of snap.docs) {
        existentes.set(d.id, d.data() as Partial<LicitacionDetectada>)
        const pf = (d.get('radar.portafolio') ?? null) as string | null
        if (pf === null || pf === '') continue
        // El MENOR id gana, para que el destino no dependa del orden en que
        // Firestore devolvió los documentos.
        const previo = docIdPorPortafolio.get(pf)
        if (previo === undefined || d.id.localeCompare(previo) < 0) {
          docIdPorPortafolio.set(pf, d.id)
        }
      }
      ultimo = snap.docs[snap.docs.length - 1].id
      if (snap.size < LOTE_LECTURA) break
    }
    logger.info('radar: índice de identidad leído', {
      documentos: existentes.size,
      portafolios: docIdPorPortafolio.size,
      filas_cosechadas: reporte.filas_vistas,
      candidatos_solo_refresco: reporte.registros_solo_refresco.length,
    })
  }

  // ── 4-bis. La IDENTIDAD: que la misma licitacion no nazca dos veces ──
  //
  // SECOP publica una fila por FASE con un `id_del_proceso` distinto en cada
  // una, y el doc id sale de ahi. Medido el 14-nov: 129 documentos eran 113
  // licitaciones. Lo unico que une las fases es `id_del_portafolio`.
  //
  // El mapa portafolio -> doc_id ya quedó armado en el paso 4, leyendo la
  // colección una vez. Antes salía de consultas `in` de 30 valores sobre los
  // portafolios de la cosecha (el tope del operador, medido: con 31 responde
  // `'IN' supports up to 30`); con la lista de refresco ampliada eso eran
  // ~172 consultas por corrida. Ya no hace falta ninguna.
  const resuelto = resolverPorPortafolio(
    reporte.registros, new Set(existentes.keys()), docIdPorPortafolio)
  if (resuelto.fusiones.length > 0) {
    logger.info('radar: fases fusionadas por portafolio', {
      cuantas: resuelto.fusiones.length,
      muestra: resuelto.fusiones.slice(0, 10),
    })
  }

  // ── 5. Guarda de volumen — ANTES de pedirle nada más a la fuente ──
  //
  // El orden importa y es el criterio del plazo de manifestación: si la corrida no va
  // a escribir, tampoco hay por qué pedir nada. La guarda se calcula con lo que
  // YA se tiene —la cosecha de la ventana resuelta por portafolio— y no depende
  // en nada de la relectura: `evaluarVolumen` cuenta `resuelto.registros`, que
  // son nacimientos, y de la relectura no nace ningún documento. Así una
  // corrida detenida no gasta las consultas de la relectura ni el minuto que
  // tardan contra el tiempo límite de los 540 s.
  //
  // ADOPCIÓN INVERSA: índice armado en memoria sobre la colección que ya se
  // leyó entera, igual que `docIdPorPortafolio`. Cuesta un recorrido y evita
  // que el radar duplique lo que una persona ya metió por el botón.
  const adopcion = indiceAdopcion(existentes)

  // Sobre lo RESUELTO, no sobre lo ingerido: contar las dos fases de una misma
  // licitacion como dos nacimientos inflaria la guarda justo cuando el arreglo
  // esta haciendo su trabajo.
  const volumen = evaluarVolumen(
    cuantosCrearia({ registros: resuelto.registros }, new Set(existentes.keys()), hoyIso,
      adopcion),
    ventana,
    { autorizado_manual: estado.autorizado_manual === true },
  )

  if (!volumen.procede || !reporte.puede_escribir) {
    // El plan se arma igual —aunque no se escriba— para que la corrida detenida
    // deje cuántos excluyó el piso de presupuesto. Acá se arma SIN relectura,
    // que es justamente lo que no se pidió: lo que reporta es lo que cosechó.
    const resueltoSinRelectura = resolverPorPortafolio(
      reporte.registros_solo_refresco, new Set(existentes.keys()), docIdPorPortafolio)
    const planDetenido = planearEscritura(
      resuelto.registros, existentes, hoyIso, resueltoSinRelectura.registros, adopcion)
    const motivo = volumen.motivo ?? reporte.senales.join(' · ')
    const registro = construirRegistroCorrida(resumen, volumen, null,
      marcaSiguiente(ventana, false, estado.marca), planDetenido.excluidos_por_piso,
      planDetenido.refresco_fuera_de_filtro, planDetenido.nacieron_vencidas)
    await refEscritura(db, RUTA_ESTADO_RADAR).set(avanzarEstadoRadar(estado, registro), { merge: false })
    logger.warn('radar: NO se escribió', { motivo, sugerencia: volumen.sugerencia })
    return
  }

  // ── 6. Los vivos que ya salieron de la ventana (27-dic-2026) ──
  //
  // Segunda consulta al MISMO dataset, por portafolio y sin filtro de fecha.
  // Ver `portafoliosParaRefrescar`: sin esto, una adenda que mueve el cierre o
  // una cancelación no se veían nunca. Todo lo que vuelve entra por
  // `soloRefresco`, que no crea documentos.
  const cosechados = new Set<string>()
  for (const f of filas) {
    const pf = (f as Record<string, unknown>).id_del_portafolio
    if (typeof pf === 'string' && pf !== '') cosechados.add(pf)
  }
  const seleccion = portafoliosParaRefrescar(existentes, hoyIso, cosechados)
  let filasRelectura: FilaSecop[] = []
  if (seleccion.portafolios.length > 0) {
    filasRelectura = await releerPorPortafolio(seleccion.portafolios, token)
  }
  // Pasa por el MISMO clasificador, y las dos listas que salen se tratan igual:
  // estos procesos ya están en el Radar, así que la familia no decide nada acá
  // —solo decide nacimientos, y de acá no nace ninguno.
  const relectura = ingerirSecop(filasRelectura, hash,
    { terminos, negativos, vocabulario_version })
  logger.info('radar: relectura de los vivos fuera de la ventana', {
    portafolios: seleccion.portafolios.length,
    candidatos: seleccion.candidatos,
    recortados: seleccion.recortados,
    filas: filasRelectura.length,
  })

  // La identidad de los que SOLO REFRESCAN se resuelve en una llamada APARTE,
  // a proposito: metidos en la misma lista podrian cambiar el destino elegido
  // para una fase que SI califico, y la que no califica no manda.
  const resueltoRefresco = resolverPorPortafolio(
    [...reporte.registros_solo_refresco, ...relectura.registros,
      ...relectura.registros_solo_refresco],
    new Set(existentes.keys()), docIdPorPortafolio)

  // ── 7. El plan de escritura ──
  await anotarTramo('plan')
  const plan = planearEscritura(
    resuelto.registros, existentes, hoyIso, resueltoRefresco.registros, adopcion)
  if (plan.adopciones.adoptados.length > 0 || plan.adopciones.dudosas.length > 0) {
    logger.info('radar: adopción de documentos nacidos del botón', {
      adoptados: plan.adopciones.adoptados.length,
      por_notice_uid: plan.adopciones.adoptados.filter(a => a.por === 'notice_uid').length,
      por_entidad_referencia:
        plan.adopciones.adoptados.filter(a => a.por === 'entidad_referencia').length,
      // Las dudosas son las que necesitan una persona: ni fusionadas ni creadas.
      dudosas: plan.adopciones.dudosas,
    })
  }
  const rep = plan.republicados
  if (rep.actualizados.length > 0 || rep.nacidos.length > 0 || rep.marcados.length > 0) {
    // Queda en el registro de la corrida porque es lo que explica, meses
    // después, por qué un número de proceso aparece una sola vez habiéndose
    // publicado dos.
    logger.info('radar: re-publicaciones', {
      actualizados: rep.actualizados.length,
      nacidos: rep.nacidos.length,
      marcados: rep.marcados.length,
      detalle: [...rep.actualizados.slice(0, 10), ...rep.nacidos.slice(0, 10),
        ...rep.marcados.slice(0, 10)],
    })
  }
  if (plan.refresco_fuera_de_filtro.refrescados > 0
      || plan.refresco_fuera_de_filtro.no_creados > 0) {
    logger.info('radar: refrescados fuera del filtro de nacimiento', plan.refresco_fuera_de_filtro)
  }

  // ── 7-bis. El plazo de manifestación, del dato abierto (27-dic-2026) ──
  //
  // Segunda consulta, a OTRO dataset (`f3ev-294c`), y va DESPUÉS de la guarda
  // de volumen a proposito: si la corrida no va a escribir, tampoco hay por que
  // pedir nada. Se pregunta solo por menor cuantia a la que todavia le falta
  // manifestar — los demas no cambiarian ninguna decision.
  const aTs = (iso: string) => Timestamp.fromDate(new Date(iso))
  const ahora = Timestamp.fromDate(inicio)

  const entradasManif: EntradaManifestacion[] = []
  for (const { doc_id, doc } of plan.crear) {
    entradasManif.push({
      doc_id, id_secop: doc.id_secop, modalidad: doc.modalidad,
      estado: null, tiene_fecha: false, fuente: null,
    })
  }
  // Los que YA estan en el Radar, hayan entrado o no en la cosecha de hoy: su
  // plazo tambien se mueve, y el de ellos es el que a nadie le consta.
  for (const [doc_id, d] of existentes) {
    const doc = d as Record<string, unknown>
    const id_secop = typeof doc.id_secop === 'string' ? doc.id_secop : ''
    if (id_secop === '') continue
    const cron = (doc.cronograma ?? {}) as Record<string, unknown>
    const reg = (doc.manifestacion_registro ?? null) as { fuente?: unknown } | null
    entradasManif.push({
      doc_id, id_secop,
      modalidad: typeof doc.modalidad === 'string' ? doc.modalidad : '',
      estado: typeof doc.estado === 'string' ? doc.estado : '',
      tiene_fecha: cron.manifestacion != null,
      fuente: (reg?.fuente === 'portal' || reg?.fuente === 'dato_abierto'
        ? reg.fuente
        : null) as FuenteManifestacion,
    })
  }

  const idsManif = idsParaConsultar(entradasManif)
  let manifPorDoc = new Map<string, EscrituraManifestacion>()
  let resumenManif: ReturnType<typeof planearManifestaciones>['resumen'] | null = null
  if (idsManif.length > 0) {
    // AISLADO: si el otro dataset no responde, los nacimientos igual ocurren
    // —sin el plazo, que es lo que había antes de esta función— y la marca no
    // avanza, así que la próxima corrida vuelve a preguntarlo.
    await enTramo('manifestacion', async () => {
      const cronogramas = await traerCronogramas(idsManif, token)
      const planM = planearManifestaciones(entradasManif, cronogramas)
      resumenManif = planM.resumen
      manifPorDoc = new Map(planM.escrituras.map(e => [e.doc_id, e]))
      logger.info('radar: plazos de manifestación del dato abierto', {
        ids_consultados: idsManif.length, ...planM.resumen,
      })
    })
  }

  // Lo que llega con la manifestación ya vencida NO nace, pero se cuenta
  // (regla del 5-dic). Se filtra acá y no en `planearEscritura` porque la fecha
  // recién se conoce ahora: el plan es puro y se arma antes de la consulta.
  const nacenConManifVencida: { doc_id: string; numero_proceso: string; fecha: string }[] = []
  const porCrear = plan.crear.filter(({ doc_id, doc }) => {
    const m = manifPorDoc.get(doc_id)?.abierto.manifestacion ?? null
    if (!naceConManifestacionVencida(m, hoyIso)) return true
    nacenConManifVencida.push({ doc_id, numero_proceso: doc.numero_proceso, fecha: m! })
    return false
  })
  if (nacenConManifVencida.length > 0) {
    logger.info('radar: no nacieron porque su manifestación ya había vencido', {
      cuantos: nacenConManifVencida.length,
      muestra: nacenConManifVencida.slice(0, 10),
    })
  }

  /**
   * Lo que el dato abierto le agrega a un documento, en piezas.
   *
   * `cronograma_abierto` se guarda SIEMPRE que haya respuesta, aunque la fecha
   * que gobierna no se escriba: es lo que sostiene la leyenda «Según dato
   * abierto del …» y lo que permite mostrar las dos fechas cuando difieren.
   */
  const manifDe = (doc_id: string): {
    abierto: Record<string, unknown>
    fecha: Timestamp | null
  } | null => {
    const e = manifPorDoc.get(doc_id)
    if (e === undefined) return null
    return {
      abierto: {
        manifestacion: e.abierto.manifestacion === null
          ? null
          : aTs(e.abierto.manifestacion),
        sorteo: e.abierto.sorteo === null ? null : aTs(e.abierto.sorteo),
        leido_en: ahora,
        en_conflicto: e.abierto.en_conflicto,
      },
      fecha: e.manifestacion === null ? null : aTs(e.manifestacion),
    }
  }

  /** El registro de procedencia que deja la corrida cuando ella puso la fecha. */
  const registroDelRadar = { por: ACTOR_RADAR, en: ahora, fuente: 'dato_abierto' as const }

  /**
   * Lo que el dato abierto aporta, en la forma que `fusionarManifestacionEnPatch`
   * entiende. La decisión de si la fecha entra dentro del cronograma o por la
   * ruta con punto NO se toma acá: la toma la función pura, que es la que sabe
   * si el patch ya trae el cronograma. Ese reparto mal hecho fue el que mató la
   * corrida del 28-dic.
   */
  const aporteManif = (doc_id: string): AporteManifestacion | null => {
    const m = manifDe(doc_id)
    if (m === null) return null
    return { abierto: m.abierto, fecha: m.fecha, registro: registroDelRadar }
  }

  // ── 8. Escritura idempotente ──
  //
  // UN DOCUMENTO MALO NO TUMBA LA CORRIDA. Las tres vueltas de abajo preparan
  // cada documento dentro de un `try`: el que no se pueda armar se SALTA, se
  // cuenta con su número de proceso y los demás del lote se escriben igual
  // (verificado contra el SDK: un `update()` que lanza no deja el lote
  // inservible — las operaciones ya agregadas siguen ahí y commitean).
  //
  // Antes, un solo documento imposible se llevaba su lote entero y todo lo que
  // venía después. Eso fue el 28-dic.
  const saltar = (doc_id: string, numero_proceso: string, e: unknown): void => {
    saltados.push({ doc_id, numero_proceso, motivo: String(e).slice(0, 300) })
    logger.error('radar: documento SALTADO', { doc_id, numero_proceso, error: String(e) })
  }

  // Lo ESCRITO, no lo planeado: con documentos saltados o un tramo caído, el
  // plan deja de ser el resultado, y un registro que cuenta intenciones es
  // exactamente lo que no permite darse cuenta de nada.
  let creadosOk = 0
  let refrescadosOk = 0
  await enTramo('nacimientos', async () => {
    for (const grupo of trozos(porCrear, LOTE_ESCRITURA)) {
      const lote = db.batch()
      let enLote = 0
      for (const { doc_id, doc } of grupo) {
        try {
          // Sin casts: la salida de `fechasATimestamp` ES lo que el sello recibe.
          const conTs = fechasATimestamp(doc, aTs)
          const sellado = sellarParaEscritura(conTs,
            { corrida: corridaId, ahora, actor: ACTOR_RADAR }) as Record<string, unknown>
          // El dato abierto, en el mismo acto del nacimiento. Acá NO van rutas
          // con punto: `create` las escribiría como un campo llamado
          // «cronograma.manifestacion», no dentro del cronograma.
          const m = manifDe(doc_id)
          const nacido = m === null ? sellado : {
            ...sellado,
            cronograma: m.fecha === null
              ? conTs.cronograma
              : { ...conTs.cronograma, manifestacion: m.fecha },
            cronograma_abierto: m.abierto,
            ...(m.fecha === null ? {} : { manifestacion_registro: registroDelRadar }),
          }
          lote.create(refEscritura(db, rutaLicitacion(doc_id)), nacido)
          enLote++
        } catch (e) {
          saltar(doc_id, doc.numero_proceso, e)
        }
      }
      await lote.commit()
      creadosOk += enLote
    }
  })

  const refrescadosConManif = new Set<string>()
  await enTramo('refresco', async () => {
    for (const grupo of trozos(plan.refrescar, LOTE_ESCRITURA)) {
      const lote = db.batch()
      let enLote = 0
      for (const { doc_id, patch } of grupo) {
        try {
          const p = patch.cronograma !== undefined
            ? { ...patch, cronograma: fechasATimestamp(patch as LicitacionDetectada, aTs).cronograma }
            : patch
          // LA FUSIÓN, no dos objetos esparcidos: el patch puede traer
          // `cronograma` entero y el plazo entra adentro, no por la ruta con
          // punto. Las dos juntas eran el error que mataba la corrida.
          const mapa = fusionarManifestacionEnPatch(p, aporteManif(doc_id))
          mapa.actualizado_por = ACTOR_RADAR
          mapa.actualizado_en = ahora
          // Cinturón, para el choque que todavía no cometimos.
          const choque = campoEnConflicto(mapa)
          if (choque !== null) throw new Error(`campo duplicado en el update: ${choque}`)
          // El aviso a quien lo tiene va en el MISMO lote que el proceso: no
          // existe el cambio escrito sin avisar, ni el aviso de algo que no
          // se escribió.
          const previo = existentes.get(doc_id) as Record<string, unknown> | undefined
          const avisos = previo === undefined ? []
            : avisosAlAsignado(doc_id, previo, patch, hoyIso)
          lote.update(refEscritura(db, rutaLicitacion(doc_id)), mapa)
          for (const a of avisos) {
            lote.set(refEscritura(db, rutaAvisoFuente(a.id)), { ...a.doc, fecha: ahora })
          }
          refrescadosConManif.add(doc_id)
          enLote++
        } catch (e) {
          saltar(doc_id, String(existentes.get(doc_id)?.numero_proceso ?? doc_id), e)
        }
      }
      await lote.commit()
      refrescadosOk += enLote
    }
  })

  // Los que YA estaban y hoy no entraron en la cosecha ni en el refresco: su
  // plazo de manifestación igual se consultó y hay que guardarlo. Sin este
  // paso, un proceso que entró hace tres semanas se quedaría para siempre sin
  // la fecha — y es justo el que más la necesita.
  //
  // COMPARE-BEFORE-WRITE, como todo lo demás acá: solo se escribe si el VALOR
  // cambió. `leido_en` cambia por construcción en cada corrida, así que
  // incluirlo en la comparación significaría reescribir cientos de documentos
  // dos veces al día y disparar los triggers de los otros frentes, para no
  // cambiar ni una fecha.
  //
  // El costo de esto es que la leyenda «Según dato abierto del …» muestra
  // cuándo se GUARDÓ el valor, no cuándo se confirmó por última vez: un plazo
  // que lleva tres semanas igual dirá la fecha en que entró. Se acepta a
  // sabiendas — lo que la leyenda pide es confirmarlo en SECOP, y para eso da
  // igual; pagar una escritura por documento por corrida para refrescar una
  // fecha de lectura no lo vale.
  const cambioElDatoAbierto = (doc_id: string): boolean => {
    const m = manifDe(doc_id)
    if (m === null) return false
    const guardado = ((existentes.get(doc_id) as Record<string, unknown> | undefined)
      ?.cronograma_abierto ?? null) as Record<string, unknown> | null
    if (guardado === null) return true
    const mismo = (a: unknown, b: Timestamp | null): boolean => {
      const ta = (a as Timestamp | null)?.toMillis?.() ?? null
      return ta === (b?.toMillis?.() ?? null)
    }
    return !mismo(guardado.manifestacion, m.abierto.manifestacion as Timestamp | null)
      || !mismo(guardado.sorteo, m.abierto.sorteo as Timestamp | null)
      || guardado.en_conflicto !== m.abierto.en_conflicto
      // La fecha que gobierna pudo quedar vacía antes (procedencia de persona)
      // y ahora corresponder escribirla, o al revés.
      || (m.fecha !== null && !mismo(
        ((existentes.get(doc_id) as Record<string, unknown>).cronograma as
          Record<string, unknown> | undefined)?.manifestacion, m.fecha))
  }
  const soloManif = [...manifPorDoc.keys()]
    .filter(id => !refrescadosConManif.has(id) && existentes.has(id)
      && cambioElDatoAbierto(id))
  await enTramo('solo_manifestacion', async () => {
    for (const grupo of trozos(soloManif, LOTE_ESCRITURA)) {
      const lote = db.batch()
      for (const doc_id of grupo) {
        try {
          // Sin patch de refresco: acá la fecha SÍ entra por la ruta con punto,
          // que es justo lo que la fusión decide sola.
          const mapa = fusionarManifestacionEnPatch({}, aporteManif(doc_id))
          if (Object.keys(mapa).length === 0) continue
          mapa.actualizado_por = ACTOR_RADAR
          mapa.actualizado_en = ahora
          const choque = campoEnConflicto(mapa)
          if (choque !== null) throw new Error(`campo duplicado en el update: ${choque}`)
          lote.update(refEscritura(db, rutaLicitacion(doc_id)), mapa)
        } catch (e) {
          saltar(doc_id, String(existentes.get(doc_id)?.numero_proceso ?? doc_id), e)
        }
      }
      await lote.commit()
    }
  })

  // ── 9. Registro de la corrida ──
  await anotarTramo('registro')
  const escritura = {
    creados: creadosOk,
    refrescados: refrescadosOk,
    sin_cambio: plan.sin_cambio,
    cambios_materiales: plan.cambios_materiales,
  }
  const incidentes = { tramos_fallidos: tramosFallidos, saltados }
  const registro = construirRegistroCorrida(resumen, volumen, escritura,
    // LA MARCA SOLO AVANZA SI LO QUE CUBRE QUEDÓ HECHO. Con un tramo caído se
    // queda donde está y la próxima corrida vuelve por esta misma ventana —
    // los nacimientos ya escritos no se duplican porque el doc id es
    // determinístico y el refresco es compare-before-write.
    marcaSiguiente(ventana, true, estado.marca, tramosFallidos, ultimaPublicacion(filas)),
    plan.excluidos_por_piso,
    plan.refresco_fuera_de_filtro, plan.nacieron_vencidas, incidentes)
  // Este `set` BORRA `en_curso`: la corrida llegó al final.
  await refEscritura(db, RUTA_ESTADO_RADAR).set(avanzarEstadoRadar(estado, registro), { merge: false })
  logger.info('radar: ' + resumenLegible(registro), {
    manifestaciones: resumenManif,
    no_nacieron_por_manifestacion_vencida: nacenConManifVencida.length,
    solo_manifestacion: soloManif.length,
    tramos_fallidos: tramosFallidos,
    saltados: saltados.length,
  })
  if (tramosFallidos.length > 0 || saltados.length > 0) {
    logger.error('radar: LA CORRIDA QUEDÓ INCOMPLETA', {
      tramos_fallidos: tramosFallidos,
      saltados: saltados.map(s => s.numero_proceso),
      marca: registro.marca_nueva,
    })
  }
}

/**
 * 06:30 TODOS LOS DÍAS (Bogotá) — la corrida de la mañana.
 *
 * Pasó de `1-5` a diario el 26-dic-2026. El motivo es concreto: con la
 * ingesta solo de lunes a viernes, lo publicado un viernes por la noche o en
 * fin de semana llegaba el lunes, y para un proceso de mínima cuantía dos o
 * tres días de ventana perdidos son la diferencia entre trabajarlo y verlo
 * cerrado. La ventana es incremental con solape y la escritura es
 * idempotente, así que una corrida más no duplica nada: solo acorta la espera.
 *
 * El aviso de cierre (`avisarCierreLicitaciones`) SIGUE en `1-5` a propósito:
 * avisar en domingo no adelanta ningún trabajo, y sus umbrales se cuentan en
 * días HÁBILES.
 */
export const ingerirRadarSecopManana = onSchedule(
  { ...OPCIONES_CORRIDA, schedule: '30 6 * * *' },
  corridaDelRadar,
)

/** 14:00 TODOS LOS DÍAS (Bogotá) — la segunda pasada, por la ventana de cierre. */
export const ingerirRadarSecopTarde = onSchedule(
  { ...OPCIONES_CORRIDA, schedule: '0 14 * * *' },
  corridaDelRadar,
)

/**
 * LA OBLIGACIÓN DE CIERRE CERCANO (punto 6), re-exportada para que
 * firebase-tools la descubra como función de este codebase.
 *
 * Vive en `./obligacion` y NO en este archivo a propósito: es otra función,
 * con su propio schedule (07:00 L–V), su propia cuenta de servicio
 * (`avisos-licitacion@`) y su propia lista blanca de rutas
 * (`obligacionRutas.ts`). El guardarraíl del radar —sus dos rutas de
 * escritura y el test que lee ESTE archivo— queda intacto; la obligación trae
 * el suyo, con su propio test sobre su propio archivo.
 */
export { avisarCierreLicitaciones } from './obligacion'
