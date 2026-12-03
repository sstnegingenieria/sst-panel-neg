/**
 * LA COLA DEL ENRIQUECIMIENTO — lógica pura, sin red y sin Firestore.
 *
 * Paso **E1** de `docs/diseno-raspador-enriquecimiento.md`: la cola, el tope y
 * el estado declarado de lo que queda por fuera. **Nada de esto hace una
 * petición**; el transporte se inyecta y en E1 la implementación se niega a
 * salir a la red.
 *
 * Las dos reglas que este módulo existe para hacer cumplir:
 *
 *  1. **El tope es una constante del código.** La configuración solo puede
 *     BAJAR. `topeEfectivo(10_000)` devuelve el tope, no 10.000.
 *  2. **Lo que queda por fuera del tope no queda callado.** Sale con estado
 *     declarado y frase derivada del dato, nunca con silencio — la misma
 *     asimetría de «nunca un cero silencioso».
 *
 * Y la invariante que fija el test más importante del archivo:
 *
 *  > **Un documento no enriquecido nunca se ve como enriquecido.**
 *
 * `estaEnriquecida` es deliberadamente severa: ante cualquier forma dudosa
 * —`undefined`, `null`, captura sin fecha, cronograma vacío— responde `false`.
 * Equivocarse hacia «no enriquecido» cuesta una apertura; equivocarse hacia
 * «enriquecido» deja un proceso sin cronograma presentándose como completo, y
 * eso es un cero silencioso con otro nombre.
 */

/**
 * Tope de aperturas de detalle por corrida. **CONSTANTE, sin setter.**
 *
 * El valor está medido, no elegido a ojo
 * (`scripts/sigp/medir-cola-enriquecimiento.mjs` y
 * `docs/diseno-raspador-enriquecimiento.md` §4): la escritura real del radar
 * fue de **111 documentos en una ventana de solape de 14 días** (≈8 por día
 * hábil, `docs/radar-estado.md` §4), y la observación directa del portal da
 * «del orden de 10 al día». 15 queda por encima del día típico y un orden de
 * magnitud por debajo de las llegadas sin filtrar (mediana 93,5 portafolios
 * por día hábil).
 *
 * Subirlo exige un PR, y un PR significa que alguien mira.
 */
export const TOPE_APERTURAS_CORRIDA = 15

/**
 * El tope que de verdad rige. La configuración **solo puede bajar**: cualquier
 * valor por encima de la constante se recorta, y un valor negativo o basura se
 * trata como el tope para no convertir un error de configuración en una
 * corrida sin límite… ni en una corrida de cero aperturas silenciosa.
 */
export function topeEfectivo(configurado?: number | null): number {
  if (configurado === null || configurado === undefined) return TOPE_APERTURAS_CORRIDA
  if (!Number.isFinite(configurado)) return TOPE_APERTURAS_CORRIDA
  const piso = Math.max(0, Math.floor(configurado))
  return Math.min(TOPE_APERTURAS_CORRIDA, piso)
}

/** Lo que el raspador deja en `licitaciones/{id}/fuentes/portal`. Solo los
 *  campos que la cola necesita mirar; el resto lo define E2. */
export interface CapturaPortal {
  /** ISO de cuándo se capturó. Sin esto la captura no cuenta. */
  capturado_en?: string | null
  /** Las filas del cronograma, verbatim. Vacío ⇒ no hay nada capturado. */
  cronograma_crudo?: Array<{ etiqueta: string; valor_texto: string }> | null
}

/** Una candidata de la cola. Mínimo indispensable, para que esto sea puro. */
export interface CandidataEnriquecimiento {
  id: string
  /** `urlproceso.url` **tal como lo trajo la fila ingerida**. Nunca recompuesta. */
  url_proceso: string | null
  /** Cierre o manifestación — el hito por el que se prioriza. ISO o null. */
  cierre_iso: string | null
  /** La captura del portal, si existe. */
  fuente_portal?: CapturaPortal | null
}

/**
 * ¿Está enriquecida? **Severa a propósito.** Solo `true` con captura fechada
 * Y al menos una fila de cronograma.
 */
export function estaEnriquecida(c: Pick<CandidataEnriquecimiento, 'fuente_portal'> | null | undefined): boolean {
  const f = c?.fuente_portal
  if (!f || typeof f !== 'object') return false
  if (typeof f.capturado_en !== 'string' || f.capturado_en.trim() === '') return false
  if (!Array.isArray(f.cronograma_crudo) || f.cronograma_crudo.length === 0) return false
  return true
}

/** Solo se puede abrir lo que trae su propia URL de la fuente. */
export function esAbrible(c: CandidataEnriquecimiento): boolean {
  return typeof c.url_proceso === 'string' && c.url_proceso.trim() !== ''
}

export type EstadoEnriquecimiento =
  /** tiene captura válida */
  | 'enriquecido'
  /** entra en esta corrida */
  | 'en_cola'
  /** quedó por fuera del tope — y lo dice */
  | 'pendiente_tope'
  /** no tiene URL de la fuente: el raspador no la puede abrir sin inventarla */
  | 'sin_url'

export interface EntradaCola {
  id: string
  estado: EstadoEnriquecimiento
  /** Frase derivada del dato, para pintar en pantalla. Nunca una constante. */
  frase: string
  cierre_iso: string | null
}

export interface Cola {
  /** Las que esta corrida va a abrir, en orden de prioridad. */
  abrir: EntradaCola[]
  /** Las que quedaron por fuera del tope, con su estado declarado. */
  pendientes: EntradaCola[]
  /** Las que no se pueden abrir porque la fuente no dio URL. */
  sin_url: EntradaCola[]
  /** El tope que rigió, para que la bitácora y la pantalla lo puedan decir. */
  tope: number
}

/**
 * Orden de prioridad: **el cierre más cercano primero.** Las que no tienen
 * fecha de cierre van AL FINAL — no porque importen menos, sino porque sin
 * fecha no se puede afirmar que sean urgentes, y adelantarlas desplazaría a
 * una que sí lo es. Desempate por `id` para que el orden sea estable.
 */
export function compararPorCierre(a: CandidataEnriquecimiento, b: CandidataEnriquecimiento): number {
  const av = a.cierre_iso, bv = b.cierre_iso
  if (av && bv) return av === bv ? a.id.localeCompare(b.id) : av.localeCompare(bv)
  if (av) return -1
  if (bv) return 1
  return a.id.localeCompare(b.id)
}

const fraseCierre = (iso: string | null) =>
  iso ? `cierra el ${iso.slice(0, 10)}` : 'sin fecha de cierre conocida'

/**
 * Arma la cola. No abre nada: decide qué se abriría y **declara el resto**.
 *
 * Las ya enriquecidas no entran (no se vuelven a abrir). Las que no tienen URL
 * salen en su propio cubo, visibles: un documento que el raspador no puede
 * abrir sin inventarle la dirección es un hueco, no un caso normal.
 */
export function construirCola(
  candidatas: readonly CandidataEnriquecimiento[],
  configurado?: number | null,
): Cola {
  const tope = topeEfectivo(configurado)
  const sinUrl: EntradaCola[] = []
  const elegibles: CandidataEnriquecimiento[] = []

  for (const c of candidatas) {
    if (estaEnriquecida(c)) continue
    if (!esAbrible(c)) {
      sinUrl.push({
        id: c.id,
        estado: 'sin_url',
        frase: 'sin dirección de detalle en la fuente: no se puede enriquecer',
        cierre_iso: c.cierre_iso,
      })
      continue
    }
    elegibles.push(c)
  }

  const ordenadas = [...elegibles].sort(compararPorCierre)
  const abrir = ordenadas.slice(0, tope).map((c) => ({
    id: c.id,
    estado: 'en_cola' as const,
    frase: `en cola para enriquecer (${fraseCierre(c.cierre_iso)})`,
    cierre_iso: c.cierre_iso,
  }))
  const pendientes = ordenadas.slice(tope).map((c) => ({
    id: c.id,
    estado: 'pendiente_tope' as const,
    frase: `pendiente de enriquecer, tope del día alcanzado (${fraseCierre(c.cierre_iso)})`,
    cierre_iso: c.cierre_iso,
  }))

  return { abrir, pendientes, sin_url: sinUrl, tope }
}

/**
 * La frase de la pantalla. Derivada del dato, como `avisoDeCobertura`: si
 * mañana el tope cambia, la frase cambia sola.
 *
 * `null` cuando no hay nada que declarar — lo normal no se anuncia.
 */
export function avisoDeCola(cola: Cola): string | null {
  const partes: string[] = []
  if (cola.pendientes.length > 0) {
    const prox = cola.pendientes[0]
    partes.push(
      `${cola.pendientes.length} proceso(s) quedaron pendientes de enriquecer: ` +
      `se alcanzó el tope de ${cola.tope} consultas de la corrida. ` +
      `El primero de la fila ${fraseCierre(prox.cierre_iso)}.`
    )
  }
  if (cola.sin_url.length > 0) {
    partes.push(
      `${cola.sin_url.length} proceso(s) no traen dirección de detalle en la ` +
      'fuente y no se pueden enriquecer.'
    )
  }
  return partes.length ? partes.join(' ') : null
}
