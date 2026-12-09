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
export const DEPARTAMENTOS_NEG = [
  'Distrito Capital de Bogotá',
  'Cundinamarca',
  'Boyacá',
  'Antioquia',
] as const

/**
 * Zona PRINCIPAL: donde NEG es la MiPyme local y donde la bandeja mira
 * primero. Es el subconjunto que `DEPARTAMENTOS_NEG` tenía antes del
 * 4-dic-2026, y se separó para que ampliar la frontera del radar no cambiara
 * de callada el criterio del semáforo.
 *
 * ── POR QUÉ NO SON LOS CUATRO ────────────────────────────────────────────
 * La limitación MiPyme TERRITORIAL exige domicilio en el territorio del
 * proceso. NEG está domiciliada en Bogotá: en Bogotá y Cundinamarca la
 * limitación juega a su favor, y en Boyacá o Antioquia la DEJA AFUERA. Si
 * esta lista creciera a cuatro, un proceso de Tunja limitado al territorio
 * saldría verde cuando NEG no puede ni presentarse.
 *
 * ⚠ Lo que esta separación NO hace, a propósito: levantar el amarillo
 * `LIMITACION_MIPYME` en Boyacá y Antioquia. Hoy el motor da exactamente el
 * mismo resultado que en la v1.1 para todo documento que exista — ver la nota
 * en `calcularSemaforo`. Convertir «fuera de la zona principal» en una
 * bandera amarilla propia SÍ sería criterio nuevo y versión nueva; está
 * anotado como pregunta, no implementado.
 */
export const ZONA_PRINCIPAL = [
  'Distrito Capital de Bogotá',
  'Cundinamarca',
] as const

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
