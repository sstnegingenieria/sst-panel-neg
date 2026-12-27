/**
 * Motor del SEMÁFORO de licitaciones — función pura, sin Firestore ni React.
 *
 * Clasifica un proceso en verde / amarillo / rojo según el historial real de
 * NEG. No decide por Karen: decide en qué orden mirar.
 *
 *   ROJO      modalidad != minima_cuantia  ->  MODALIDAD_SIN_HISTORIAL
 *             (corta seco: no se acumulan motivos amarillos encima)
 *
 *   AMARILLO  hay sorteo de consolidación  ->  SORTEO
 *             limitación MiPyme fuera de la zona principal
 *                                          ->  LIMITACION_MIPYME
 *             el pliego pide lectura       ->  REQUIERE_LECTURA
 *
 *   VERDE     mínima cuantía sin ninguna bandera amarilla
 *
 * NO HAY FILTRO POR BANDA DE PRESUPUESTO, y no debe agregarse. Se midió
 * contra los 32 procesos presentados en 2025 y EMPEORA el resultado: elimina
 * una de las tres adjudicaciones (la de $6.011.508). Hay un test de
 * regresión que lo fija — si alguien reintroduce la banda, ese test cae.
 *
 * `SEMAFORO_VERSION` viaja con cada cálculo y se persiste en el documento.
 * Cambiarla es cambiar de criterio: la invariante 5 de `licitacion.ts` obliga
 * a que ese cambio sea un acto explícito, nunca un efecto colateral.
 */
import type { ModalidadLicitacion, MotivoSemaforo, Semaforo } from '../../types/sigp/licitacion'

/** Versión del CRITERIO. Subir al cambiar reglas, no al refactorizar. */
/**
 * ── v1.2 (4-dic-2026) · QUÉ CAMBIÓ DE CRITERIO, Y POR QUÉ SUBE LA VERSIÓN ──
 *
 * Dos cosas, y las dos son cambios de criterio de verdad — que es la única
 * razón legítima para mover esto (invariante 5 de `licitacion.ts`):
 *
 *  1. **El amarillo MiPyme fuera de la zona principal.** El código ya lo
 *     hacía desde el PR #310 (la condición quedó fijada a `esZonaPrincipal`
 *     para no cambiar nada por efecto colateral al ampliar el radar), pero
 *     entonces NO cambiaba ningún resultado: no existía ni un documento de
 *     Boyacá o Antioquia. Ahora que el radar los trae, ese amarillo SÍ se
 *     levanta donde antes no se levantaba. El comportamiento es el mismo; lo
 *     que cambió es que ya tiene consecuencia, y por eso hay que declararlo.
 *     Decisión del 4-dic-2026: NEG está domiciliada en Bogotá, así que una
 *     limitación MiPyme territorial en Tunja o Medellín la deja AFUERA.
 *
 *  2. **`MANIFESTACION_SIN_CONFIRMAR`**, motivo nuevo: hubo fase de
 *     manifestación de interés y nadie anotó su fecha límite.
 *
 * NO se recalculan los documentos existentes: eso es un acto aparte, con
 * `patchRecalcularSemaforo` y la cuenta propietaria (el acto 1c de
 * `docs/sesion-propietario.md`). Mientras no se corra, en la colección
 * convivirán v1.0, v1.1 y v1.2 — y eso es visible a propósito: cada
 * documento dice con qué criterio se calculó.
 */
export const SEMAFORO_VERSION = 'v1.2'

/**
 * Departamentos que el RADAR cubre. Nombres tal como los escribe SECOP II.
 *
 * ── AMPLIACIÓN DEL 4-dic-2026 (decisión de Giovanny) ─────────────────────
 * Entran Boyacá y Antioquia. No es una apuesta: NEG tiene cuadrilla
 * permanente en Tunja y en Medellín, y **ya ganó en los dos** — Boyacá
 * $32.000.000 y Antioquia $149.979.453, el segundo contrato más grande de los
 * últimos tres años. Medido sobre SECOP el 3-dic-2026, son el tercer y cuarto
 * departamento por volumen de procesos que pasan el léxico y el piso de $20M
 * (1.112 y 1.007), después de Bogotá y Cundinamarca.
 *
 * ESTA LISTA ES LA FRONTERA DE INGESTA, no la de la limitación MiPyme. El
 * único uso que decide si nace un documento es `clasificarProceso` en
 * `secopMapeo.ts` (señal `fuera_de_territorio`). Para todo lo que tiene que
 * ver con que NEG sea la MiPyme local está `ZONA_PRINCIPAL`, abajo — y la
 * diferencia importa, porque NEG está domiciliada en Bogotá.
 */
/**
 * ── AMPLIACIÓN DEL 27-dic-2026 (decisión de Giovanny) ────────────────────
 *
 * La frontera dejó de ser una lista y pasó a ser TRES, porque el criterio
 * dejó de ser el mismo en todo el país:
 *
 *  · `ZONA_PRINCIPAL`  — Bogotá y Cundinamarca. Donde NEG es la MiPyme local.
 *  · `ZONA_AMPLIADA`   — Boyacá, Antioquia y los SIETE del Caribe. Entran
 *                        desde el piso de $20M, igual que la zona principal.
 *  · `RESTO_DEL_PAIS`  — entran SOLO por encima del umbral de limitación a
 *                        MiPymes, porque por debajo de él la entidad puede
 *                        limitar la convocatoria a MiPymes del territorio y
 *                        NEG, domiciliada en Bogotá, no cuenta como local.
 *
 * Y una lista que NO es frontera sino su negación explícita:
 * `DEPARTAMENTOS_NO_POR_AHORA`.
 *
 * ⚠ Las tres son listas POSITIVAS, nunca un «todos menos». No es manía: la
 * fuente trae `No Definido` como si fuera un departamento (390 filas en la
 * ventana del 12-nov al 27-dic-2026), y un `NOT IN` lo dejaría entrar como
 * «resto del país». Un valor que no es un departamento no es territorio de
 * nadie: no entra, y se cuenta aparte.
 *
 * Los nombres son LITERALES de SECOP, verificados el 27-dic-2026 agrupando
 * el dataset `p6dx-8zbt` por `departamento_entidad`: 34 valores distintos,
 * que son Bogotá + los 32 departamentos + `No Definido`. Las tildes importan
 * — la consulta los manda tal cual en un `in(...)`.
 */
export const ZONA_PRINCIPAL = [
  'Distrito Capital de Bogotá',
  'Cundinamarca',
] as const

/**
 * Zona AMPLIADA: mismo trato que la principal para entrar (piso de $20M),
 * distinto trato para la limitación MiPyme (ver `esZonaPrincipal`).
 *
 * Boyacá y Antioquia venían del 4-dic-2026: NEG tiene cuadrilla permanente
 * en Tunja y en Medellín y ya ganó en los dos. Los siete del Caribe entran el
 * 27-dic-2026 por decisión de Giovanny, con las mismas reglas.
 */
export const ZONA_AMPLIADA = [
  'Boyacá',
  'Antioquia',
  // Caribe completo (27-dic-2026)
  'Atlántico',
  'Bolívar',
  'Magdalena',
  'Cesar',
  'La Guajira',
  'Córdoba',
  'Sucre',
] as const

/**
 * Resto del país: entra solo por encima del umbral (ver `admisionPorZona`).
 *
 * NO ESTÁN, y es a propósito: **Valle del Cauca y Santander**, en
 * `DEPARTAMENTOS_NO_POR_AHORA`. Tampoco `No Definido`, que no es un
 * departamento.
 *
 * Norte de Santander SÍ entra: es otro departamento, y la decisión del
 * 27-dic-2026 lo dice con todas las letras.
 */
export const RESTO_DEL_PAIS = [
  'Norte de Santander',
  'Meta',
  'Tolima',
  'Caldas',
  'Casanare',
  'Huila',
  'Cauca',
  'Caquetá',
  'Putumayo',
  'Arauca',
  'Risaralda',
  'Nariño',
  'Quindío',
  'Amazonas',
  'Chocó',
  'San Andrés, Providencia y Santa Catalina',
  'Guaviare',
  'Guainía',
  'Vaupés',
  'Vichada',
] as const

/**
 * Los que NO entran por ahora, por decisión de Giovanny del 27-dic-2026:
 * ni siquiera por encima del umbral.
 *
 * Esta lista existe para que la decisión sea VISIBLE y se pueda deshacer en
 * una línea: para activar uno, se mueve su nombre de acá a `RESTO_DEL_PAIS`
 * (o a `ZONA_AMPLIADA`, si entrara desde el piso de $20M). Hay un test que
 * verifica que ninguno de estos aparezca en las otras tres listas, para que
 * un «muévelo» a medias no deje el departamento entrando por dos puertas.
 *
 * Volumen que se está dejando fuera, medido el 27-dic-2026 sobre la ventana
 * de 45 días: Valle del Cauca 914 filas y Santander 744.
 */
export const DEPARTAMENTOS_NO_POR_AHORA = [
  'Valle del Cauca',
  'Santander',
] as const

/**
 * La FRONTERA DE INGESTA completa: todo lo que el radar llega a mirar.
 *
 * Es la unión de las tres zonas, y se declara DESPUÉS de ellas a propósito
 * (un `const` no existe antes de su línea: ponerla arriba rompe el módulo al
 * cargar, no al usarse).
 *
 * El único uso que decide si NACE un documento es `clasificarProceso` en
 * `secopMapeo.ts` (señal `fuera_de_territorio`) — y desde el 27-dic-2026 ya
 * no alcanza con estar dentro de la frontera: el resto del país además tiene
 * que superar el umbral. Eso lo decide `admisionPorZona`, abajo.
 */
export const DEPARTAMENTOS_NEG = [
  ...ZONA_PRINCIPAL,
  ...ZONA_AMPLIADA,
  ...RESTO_DEL_PAIS,
] as const

/**
 * ── EL UMBRAL DE LIMITACIÓN A MIPYMES, POR AÑO ───────────────────────────
 *
 * Por debajo de este valor la entidad PUEDE limitar la convocatoria a
 * MiPymes, y además limitarla al territorio del proceso (art. 2.2.1.2.4.2.2
 * del Decreto 1082 de 2015, reglamentando el art. 34 de la Ley 2069 de
 * 2020). NEG está domiciliada en Bogotá: fuera de la zona principal, una
 * limitación territorial la deja afuera. Por eso el resto del país solo
 * entra por encima del umbral.
 *
 * El valor de la norma son **USD 125.000**; lo que cambia es la tasa, que
 * fija el Ministerio de Comercio, Industria y Turismo y publica Colombia
 * Compra Eficiente.
 *
 * ⚠ ES CONFIGURACIÓN CON AÑO, NO UNA CONSTANTE. Un umbral del año pasado
 * aplicado al año en curso deja entrar o deja fuera procesos por una cifra
 * vieja, y nadie lo nota porque sigue siendo un número creíble. Por eso es
 * un mapa por año y hay una función que dice CON CUÁL contestó.
 *
 * Estado al 27-dic-2026, verificado en fuente oficial:
 *  · 2026: $511.708.497 — Colombia Compra Eficiente, nota del 24-mar-2026
 *    («Para el año 2026, el umbral de ciento veinticinco mil dólares
 *    (USD 125.000) ha sido fijado en la suma de $511.708.497 COP»).
 *  · 2027: **NO ESTÁ PUBLICADO TODAVÍA.** La entrega es en 2027, así que
 *    hasta que salga se contesta con el de 2026 y se dice que se hizo.
 *    El de 2026 se publicó a comienzos de marzo, así que lo esperable es
 *    que el de 2027 aparezca en el primer trimestre.
 *
 * QUÉ HACER CUANDO SALGA: agregar la línea `2027: <valor>` acá. Nada más —
 * ni código, ni migración, ni recálculo. Hay un test que falla si alguien
 * cambia el de 2026, porque ese ya es historia y no se toca.
 */
export const UMBRAL_MIPYME_POR_ANIO: Readonly<Record<number, number>> = {
  2026: 511_708_497,
}

/** Con qué año se contestó, y si es el que se pidió. */
export interface UmbralMipyme {
  valor: number
  /** El año cuyo valor se usó. */
  anio_fuente: number
  /** `false` cuando el año pedido no está publicado y se usó uno anterior. */
  es_del_anio: boolean
}

/**
 * El umbral del año pedido. Si no está publicado, devuelve el del año
 * publicado MÁS RECIENTE y lo dice (`es_del_anio: false`) — nunca un 0, que
 * dejaría entrar al país entero, ni un Infinity, que lo dejaría fuera.
 *
 * Un año anterior al primero publicado también cae al más reciente: no hay
 * nada mejor que ofrecer y callarlo sería peor.
 */
export function umbralMipyme(anio: number): UmbralMipyme {
  const publicados = Object.keys(UMBRAL_MIPYME_POR_ANIO).map(Number).sort((a, b) => a - b)
  const exacto = UMBRAL_MIPYME_POR_ANIO[anio]
  if (exacto !== undefined) return { valor: exacto, anio_fuente: anio, es_del_anio: true }
  const ultimo = publicados[publicados.length - 1]
  return {
    valor: UMBRAL_MIPYME_POR_ANIO[ultimo],
    anio_fuente: ultimo,
    es_del_anio: false,
  }
}

/** En qué zona cae un departamento. `fuera` incluye lo que no es departamento. */
export type ZonaRadar = 'principal' | 'ampliada' | 'resto' | 'no_por_ahora' | 'fuera'

export function zonaDe(departamento: string): ZonaRadar {
  const n = normalizarDepartamento(departamento)
  if (ZONA_PRINCIPAL_NORM.includes(n)) return 'principal'
  if (ZONA_AMPLIADA_NORM.includes(n)) return 'ampliada'
  if (RESTO_DEL_PAIS_NORM.includes(n)) return 'resto'
  if (NO_POR_AHORA_NORM.includes(n)) return 'no_por_ahora'
  return 'fuera'
}

export type MotivoAdmision =
  /** Zona principal o ampliada: entra desde el piso de $20M. */
  | 'zona_desde_el_piso'
  /** Resto del país y supera el umbral. */
  | 'sobre_el_umbral'
  /** Resto del país y NO supera el umbral: puede quedar limitado a MiPymes. */
  | 'bajo_el_umbral'
  /** Resto del país y el presupuesto no se puede leer o es cero: NO entra, pero se CUENTA. */
  | 'sin_presupuesto_legible'
  /** Valle del Cauca o Santander: decisión de negocio, no una regla. */
  | 'no_por_ahora'
  /** Ni departamento del país, ni `No Definido`, ni nada reconocible. */
  | 'fuera_del_territorio'

export interface Admision {
  entra: boolean
  motivo: MotivoAdmision
  zona: ZonaRadar
  /** El umbral con el que se decidió, cuando la zona lo usa. */
  umbral: UmbralMipyme | null
}

/**
 * ÚNICO LUGAR donde se decide si un proceso entra por su territorio y su
 * presupuesto. Lo comparten la consulta (para saber a qué departamentos
 * preguntarle), el clasificador (señal `fuera_de_territorio`) y el
 * nacimiento (el piso de $20M sigue viviendo en `radarCorrida`).
 *
 * Dos cosas que parecen detalle y no lo son:
 *
 *  1. **«Supera el umbral» es ESTRICTAMENTE mayor.** Un proceso que vale
 *     exactamente el umbral todavía puede limitarse a MiPymes, porque la
 *     norma dice «menor a USD 125.000» y el umbral ES ese valor.
 *
 *  2. **Presupuesto cero o ilegible NO entra, pero se cuenta.** El mapeo
 *     guarda 0 ante cualquier problema (`problemaPresupuesto`), así que un 0
 *     no significa «gratis» sino «no sé». En la zona principal y la ampliada
 *     da igual —entran desde el piso— pero en el resto del país el umbral es
 *     justamente la pregunta que no se puede contestar, y entre dejar entrar
 *     a ciegas y no entrar, no entra. Por eso el motivo es propio y no se
 *     confunde con `bajo_el_umbral`: son dos cosas distintas y el conteo las
 *     separa.
 */
export function admisionPorZona(entrada: {
  departamento: string
  /** Tal como queda en el documento: 0 cuando el dato tuvo cualquier problema. */
  presupuesto: number
  /** Año con el que se evalúa el umbral. El llamador decide cuál (hoy, o el del proceso). */
  anio: number
}): Admision {
  const zona = zonaDe(entrada.departamento)
  if (zona === 'fuera') {
    return { entra: false, motivo: 'fuera_del_territorio', zona, umbral: null }
  }
  if (zona === 'no_por_ahora') {
    return { entra: false, motivo: 'no_por_ahora', zona, umbral: null }
  }
  if (zona === 'principal' || zona === 'ampliada') {
    return { entra: true, motivo: 'zona_desde_el_piso', zona, umbral: null }
  }
  const umbral = umbralMipyme(entrada.anio)
  if (!Number.isFinite(entrada.presupuesto) || entrada.presupuesto <= 0) {
    return { entra: false, motivo: 'sin_presupuesto_legible', zona, umbral }
  }
  return entrada.presupuesto > umbral.valor
    ? { entra: true, motivo: 'sobre_el_umbral', zona, umbral }
    : { entra: false, motivo: 'bajo_el_umbral', zona, umbral }
}

/**
 * ── AVISO DE LIMITACIÓN A MIPYMES (B del 27-dic-2026) ────────────────────
 *
 * `true` cuando conviene advertir que el proceso PUEDE estar limitado a
 * MiPymes del territorio: por debajo del umbral y fuera de la zona
 * principal. Por encima del umbral no se puede limitar, así que no hay nada
 * que advertir.
 *
 * ⚠ ESTO NO ES EL SEMÁFORO y no cambia su versión. `SEMAFORO_VERSION` sigue
 * en v1.2 y `calcularSemaforo` no se tocó: el amarillo `LIMITACION_MIPYME`
 * se levanta cuando una PERSONA leyó el pliego y marcó `limitacion_mipyme`.
 * Esto de acá es un aviso DERIVADO en pantalla, calculado al leer sobre
 * datos que ya están en el documento (departamento y presupuesto) — no se
 * guarda, no recalcula nada y por eso no hay documentos que migrar.
 *
 * El texto que lo acompaña dice «puede estar limitado … verifícalo en el
 * pliego» y nunca que NEG queda por fuera: el aviso dice lo que la norma
 * habilita, no lo que la entidad decidió. Quien lo sabe es el pliego.
 */
export function avisarLimitacionMipyme(entrada: {
  departamento: string
  presupuesto: number
  anio: number
}): boolean {
  const zona = zonaDe(entrada.departamento)
  // `no_por_ahora` SÍ avisa, aunque hoy no se traigan procesos de allá. El
  // aviso describe EL PROCESO —lo que la norma le habilita a la entidad—, no
  // nuestra decisión de mirarlo o no. Un documento de Valle o Santander que
  // llegue por importación manual, o el día que se activen, tiene que
  // mostrarlo igual; callarlo porque la lista de negocio dice otra cosa sería
  // hacer que un dato del pliego dependa de una decisión nuestra.
  if (zona === 'principal' || zona === 'fuera') return false
  if (!Number.isFinite(entrada.presupuesto) || entrada.presupuesto <= 0) return false
  return entrada.presupuesto <= umbralMipyme(entrada.anio).valor
}

/**
 * ¿Está en la zona PRINCIPAL? Es `ZONA_PRINCIPAL`, arriba: Bogotá y
 * Cundinamarca, y NO las otras dos listas.
 *
 * ── POR QUÉ NO SON TODOS ─────────────────────────────────────────────────
 * La limitación MiPyme TERRITORIAL exige domicilio en el territorio del
 * proceso. NEG está domiciliada en Bogotá: en Bogotá y Cundinamarca la
 * limitación juega a su favor, y en Tunja, Medellín o Barranquilla la DEJA
 * AFUERA. Si esta lista creciera, un proceso limitado al territorio saldría
 * verde cuando NEG no puede ni presentarse.
 */

/**
 * Entrada del motor. Deliberadamente NO es una `Licitacion`: dos de sus
 * campos (`limitacion_mipyme`, `requiere_lectura`) no viven en el documento
 * — salen del pliego o de la lectura humana. Y el sorteo entra como
 * PRESENCIA (`tiene_sorteo`), no como fecha, para no arrastrar `Timestamp`
 * hasta aquí y poder testear el motor sin Firestore.
 */
export interface EntradaSemaforo {
  modalidad: ModalidadLicitacion
  /** `cronograma.sorteo !== null` en el documento. */
  tiene_sorteo: boolean
  /** El proceso está limitado a MiPyme de un territorio. */
  limitacion_mipyme: boolean
  /** `entidad.departamento` tal como viene de SECOP. */
  departamento: string
  /** El pliego exige lectura antes de decidir. */
  requiere_lectura: boolean
  /**
   * v1.2: hubo fase de manifestación de interés y `cronograma.manifestacion`
   * está vacío. Lo calcula el CALLER —`faltaFechaManifestacion` en
   * `bandejaLicitaciones.ts` lo hace a partir de `radar.fase` y
   * `radar.fases_previas`— porque el motor es puro y no conoce el documento.
   *
   * Es un campo OBLIGATORIO, no opcional con default, a propósito: así el
   * compilador señala cada constructor de entradas y nadie hereda un `false`
   * silencioso que apagaría el amarillo sin que nadie lo decidiera.
   */
  manifestacion_sin_confirmar: boolean
}

export interface ResultadoSemaforo {
  semaforo: Semaforo
  motivos: MotivoSemaforo[]
  version: string
}

/**
 * Normaliza un nombre de departamento para comparar: sin tildes, sin
 * mayúsculas, sin espacios de sobra. SECOP no es consistente con las tildes
 * y un acento perdido no puede costar una bandera amarilla falsa.
 */
function normalizarDepartamento(d: string): string {
  return d
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
}

const DEPARTAMENTOS_NEG_NORM: readonly string[] =
  DEPARTAMENTOS_NEG.map(normalizarDepartamento)
const ZONA_PRINCIPAL_NORM: readonly string[] =
  ZONA_PRINCIPAL.map(normalizarDepartamento)
const ZONA_AMPLIADA_NORM: readonly string[] =
  ZONA_AMPLIADA.map(normalizarDepartamento)
const RESTO_DEL_PAIS_NORM: readonly string[] =
  RESTO_DEL_PAIS.map(normalizarDepartamento)
const NO_POR_AHORA_NORM: readonly string[] =
  DEPARTAMENTOS_NO_POR_AHORA.map(normalizarDepartamento)

/**
 * ¿El departamento está dentro de la frontera del RADAR? (los cuatro de
 * `DEPARTAMENTOS_NEG`). Decide si el proceso llega a existir.
 */
export function esTerritorioNeg(departamento: string): boolean {
  return DEPARTAMENTOS_NEG_NORM.includes(normalizarDepartamento(departamento))
}

/**
 * ¿Está en la zona PRINCIPAL? (Bogotá o Cundinamarca). Decide dónde NEG es la
 * MiPyme local y qué va primero en la bandeja.
 */
export function esZonaPrincipal(departamento: string): boolean {
  return ZONA_PRINCIPAL_NORM.includes(normalizarDepartamento(departamento))
}

/** Etiqueta visible de las filas que llegan de fuera de la zona principal. */
export const ETIQUETA_FUERA_DE_ZONA = 'fuera de zona principal'

/**
 * Calcula el semáforo. Puro: mismas entradas, mismo resultado, sin efectos.
 * Los motivos salen en orden fijo (MENOR_CUANTIA, MANIFESTACION_SIN_CONFIRMAR,
 * SORTEO, LIMITACION_MIPYME, REQUIERE_LECTURA) para que dos cálculos iguales
 * den arrays iguales.
 */
export function calcularSemaforo(input: EntradaSemaforo): ResultadoSemaforo {
  // ── ROJO: corta seco ──
  // Las modalidades donde NEG no tiene historia siguen cortando. La MENOR
  // CUANTÍA salió de acá en la v1.1 — ver el bloque de abajo.
  if (input.modalidad !== 'minima_cuantia' && input.modalidad !== 'menor_cuantia') {
    return {
      semaforo: 'rojo',
      motivos: ['MODALIDAD_SIN_HISTORIAL'],
      version: SEMAFORO_VERSION,
    }
  }

  // ── AMARILLO: banderas acumulables ──
  const motivos: MotivoSemaforo[] = []

  // ── v1.1: LA MENOR CUANTÍA DEJA DE CORTAR ───────────────────────────
  //
  // Tres razones medidas, ninguna de ellas la competencia:
  //
  //  1. EL CUPO YA PROTEGE. Medido sobre los 396 documentos reales: con la
  //     regla vieja entran 5 al cupo de la semana; con esta, también 5. Lo que
  //     cambia es cuántas COMPITEN (de 9 a 36), no cuántas entran.
  //
  //  2. LA REGLA HACÍA DOS VECES EL MISMO TRABAJO. Frenaba 30 de las 39 de la
  //     bandeja cuando el cupo ya limita lo que se puede trabajar — y la
  //     segunda vez a ciegas, porque una frenada ni siquiera se ordena por
  //     fecha de cierre.
  //
  //  3. LOS TRES CONTRATOS MÁS GRANDES de la historia de NEG fueron menores
  //     cuantías: DESAJ ($315M), CNSC ($67M) e INM ($102M), los tres de 2023.
  //
  // LO QUE NO SOSTIENE EL CAMBIO, y conviene que quede escrito porque la
  // premisa ya viajó a una decisión: la idea de que la menor cuantía tiene
  // MENOS competencia. Medido sobre SECOP, procesos adjudicados desde 2025 en
  // Bogotá y Cundinamarca: 5,04 competidores en mínima contra 5,68 en menor.
  // Prácticamente igual, y en el orden contrario al que se suponía.
  //
  // El amarillo no es duda: es una lista corta de verificación. Dos ítems, no
  // tres — «cuántos manifestaron interés» se midió y NO EXISTE antes de
  // decidir (0 de 349 en el registro, y `proveedores_que_manifestaron` está en
  // cero en las 29.354 filas del filtro). Una lista con un ítem que nunca se
  // puede llenar enseña a ignorar la lista entera.
  if (input.modalidad === 'menor_cuantia') motivos.push('MENOR_CUANTIA')

  // ── v1.2: LA FECHA QUE NO ESTÁ EN LA FUENTE ─────────────────────────
  //
  // En menor cuantía la secuencia real es publicación → límite de
  // MANIFESTACIÓN DE INTERÉS → sorteo → presentación, y sin manifestar antes
  // del límite no se puede presentar aunque la fecha de oferta siga vigente.
  // Ese límite NO viene en datos abiertos. La única fecha que el documento
  // trae es `cierre`, y para una menor cuantía esa no es «hasta cuándo se
  // puede»: un radar que la muestre como plazo disponible presenta como
  // alcanzables procesos que ya no lo son. Es el defecto que confirmó el caso
  // `065-00-L-CATAM-GRUAL-2026` (ver `docs/caso-065-00-L-CATAM-GRUAL-2026.md`).
  //
  // Amarillo, no rojo: lo que falta es el DATO, no el proceso. La acción que
  // corresponde es abrir el portal y anotar la fecha, o descartar con motivo
  // — y el panel la exige antes de los estados de compromiso, no antes de
  // mirar (ver `porteroPermite`).
  if (input.manifestacion_sin_confirmar) motivos.push('MANIFESTACION_SIN_CONFIRMAR')

  if (input.tiene_sorteo) motivos.push('SORTEO')

  // La limitación MiPyme solo pesa FUERA de la zona principal: en Bogotá y
  // Cundinamarca NEG es la MiPyme local, así que la limitación juega a favor.
  //
  // ── ESTO NO CAMBIÓ DE CRITERIO EL 4-dic-2026 ───────────────────────────
  // La condición se fijó a `esZonaPrincipal` (Bogotá + Cundinamarca) justo
  // para que siga dando LO MISMO que daba en la v1.1, cuando
  // `DEPARTAMENTOS_NEG` era esa pareja. Si hubiera quedado en
  // `esTerritorioNeg`, ampliar la frontera del radar a Boyacá y Antioquia
  // habría apagado este amarillo en los dos departamentos nuevos sin que
  // nadie lo decidiera — un cambio de criterio por efecto colateral, que es
  // exactamente lo que la invariante 5 de `licitacion.ts` prohíbe.
  //
  // ── Y EL 4-dic-2026 SE DECIDIÓ QUE SÍ LEVANTE (v1.2) ──────────────
  // La condición no cambió ni una letra: sigue siendo `!esZonaPrincipal`. Lo
  // que cambió es que ahora TIENE CONSECUENCIA, porque el radar ya trae
  // Boyacá y Antioquia y antes no existía ni un documento allá. NEG está
  // domiciliada en Bogotá: una limitación MiPyme territorial en Tunja o
  // Medellín la deja afuera, así que el amarillo es correcto. Que el código
  // no cambie no exime de declararlo — por eso `SEMAFORO_VERSION` es v1.2.
  //
  // Y además: `limitacion_mipyme` llega SIEMPRE en `false` desde el radar
  // (`secopMapeo.ts`) y desde la importación — vive en el pliego, no en los
  // datos abiertos. Hoy solo lo prende una persona en `LicitacionNueva`.
  if (input.limitacion_mipyme && !esZonaPrincipal(input.departamento)) {
    motivos.push('LIMITACION_MIPYME')
  }

  if (input.requiere_lectura) motivos.push('REQUIERE_LECTURA')

  return {
    semaforo: motivos.length > 0 ? 'amarillo' : 'verde',
    motivos,
    version: SEMAFORO_VERSION,
  }
}

/**
 * Probabilidad aproximada de quedar en el sorteo de consolidación: NEG entra
 * si cae entre los 10 seleccionados de `manifestaciones` manifestantes.
 *
 * `null` cuando no hay dato (`null`) o el dato no tiene sentido (`<= 0`) —
 * jamás un 0 o un Infinity disfrazados de probabilidad.
 * Techo en 1: con 10 manifestantes o menos, entran todos.
 */
export function probabilidadSorteo(manifestaciones: number | null): number | null {
  if (manifestaciones === null) return null
  if (manifestaciones <= 0) return null
  return Math.min(1, 10 / manifestaciones)
}
