/**
 * DE DÓNDE SACAR LA ZONA CUANDO EL DATO NO LA TRAE (D del 27-dic-2026)
 * ====================================================================
 *
 * El buscador público de SECOP no publica el departamento, y sin departamento
 * no hay zona; sin zona no hay piso de presupuesto, y la puerta del botón
 * tenía que mandar a «Por verificar» toda la franja de $20 a $80 millones —
 * justo la franja donde está la mayoría de lo pequeño.
 *
 * Pero el lugar casi siempre está escrito en alguna parte. El orden lo fijó
 * la instrucción, y es el orden de la confianza:
 *
 *  1. **La ficha pública**, que trae la dirección de ejecución. Es lo que la
 *     entidad dice de DÓNDE SE HACE EL TRABAJO.
 *  2. **El nombre de la entidad**, que casi siempre trae su municipio
 *     («ALCALDÍA MUNICIPAL DE SOACHA»). Es dónde está la entidad, que no es
 *     exactamente lo mismo, y por eso va segundo.
 *  3. Si ninguna de las dos sirve, «Por verificar». Nadie adivina.
 *
 * ── POR QUÉ NO SE ADIVINA ────────────────────────────────────────────────
 * La zona decide el piso. Un piso equivocado descarta en silencio un proceso
 * que sí era, y el descarte silencioso es el único error que este sistema no
 * puede permitirse: nadie se entera. Así que esto devuelve `null` en cuanto
 * hay dos lugares de departamentos distintos, o cuando el municipio existe en
 * varios departamentos. Decir «no sé» es una respuesta; inventar, no.
 *
 * NO se guarda nada: es lectura de texto, calculada cuando hace falta.
 */

import { MUNICIPIOS_POR_DEPARTAMENTO, MUNICIPIOS_AMBIGUOS } from './municipios'
import { DEPARTAMENTOS_NEG } from './semaforo'

/** Qué parte del texto resolvió la zona. */
export type FuenteZonaTexto = 'departamento' | 'municipio'

export interface ZonaDeTexto {
  /** El departamento, con la grafía de SECOP, o `null` si no se pudo saber. */
  readonly departamento: string | null
  readonly fuente: FuenteZonaTexto | null
  /**
   * El texto SÍ nombra lugares, pero no alcanzan para decidir: dos
   * departamentos distintos, o un municipio que existe en varios. Sirve para
   * que el motivo en pantalla diga «dice Albania, que está en tres
   * departamentos» en vez de «no dice dónde».
   */
  readonly ambiguo: boolean
}

const SIN_ZONA: ZonaDeTexto = { departamento: null, fuente: null, ambiguo: false }

/** Mayúsculas, sin tildes, y todo lo que no sea letra o número a espacio. */
function aTokens(texto: string): string {
  return ` ${texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9Ñ]+/g, ' ')
    .trim()} `
}

/** Nombre de departamento normalizado → el nombre con la grafía de SECOP. */
const DEPARTAMENTO_POR_NOMBRE: ReadonlyMap<string, string> = new Map(
  DEPARTAMENTOS_NEG.map(d => [aTokens(d).trim(), d] as const),
)

/** Municipio normalizado → su departamento (solo los que existen en uno). */
const DEPARTAMENTO_POR_MUNICIPIO: ReadonlyMap<string, string> = new Map(
  Object.entries(MUNICIPIOS_POR_DEPARTAMENTO)
    .flatMap(([dep, muns]) => muns.map(m => [m, dep] as const)),
)

const AMBIGUOS: ReadonlySet<string> = new Set(MUNICIPIOS_AMBIGUOS)

/**
 * Los nombres del mapa que aparecen COMPLETOS en el texto, sin los que son
 * parte de uno más largo que también apareció.
 *
 * El recorte importa: «HATO COROZAL» (Casanare) contiene «HATO» (Santander).
 * Sin esta regla, una sola dirección nombraría dos departamentos y la función
 * se declararía ambigua justo cuando el texto era clarísimo. Gana el más
 * largo, que es el más específico.
 */
function nombresPresentes(tokens: string, nombres: Iterable<string>): string[] {
  const hallados = [...nombres].filter(n => tokens.includes(` ${n} `))
  hallados.sort((a, b) => b.length - a.length)
  const salida: string[] = []
  for (const n of hallados) {
    if (!salida.some(largo => ` ${largo} `.includes(` ${n} `))) salida.push(n)
  }
  return salida
}

/**
 * «COLOMBIA» es un municipio del Huila. También es el país, y una dirección
 * que termina en «Bogotá, Colombia» no está hablando del Huila.
 *
 * La regla: si el texto nombra OTRO lugar además de Colombia, el país se
 * ignora. Si Colombia es lo único que nombra, vale como municipio — ahí sí
 * está hablando del pueblo. Es la única excepción de este archivo, y existe
 * porque sin ella la coletilla más común de una dirección colombiana
 * ensuciaría la lectura de todas.
 */
const EL_PAIS = 'COLOMBIA'

/** Un solo departamento entre los nombres hallados, o la ambigüedad. */
function resolver(
  hallados: string[], deDondeSale: (n: string) => string, fuente: FuenteZonaTexto,
): ZonaDeTexto | null {
  /* eslint-disable-next-line no-param-reassign */
  if (hallados.length === 0) return null
  const sinElPais = hallados.filter(n => n !== EL_PAIS)
  if (sinElPais.length > 0) hallados = sinElPais
  const deps = [...new Set(hallados.map(deDondeSale))]
  if (deps.length > 1) return { departamento: null, fuente: null, ambiguo: true }
  return { departamento: deps[0], fuente, ambiguo: false }
}

/**
 * El departamento que nombra un texto libre: una dirección de ejecución, el
 * nombre de una entidad, lo que sea.
 *
 * El nombre de DEPARTAMENTO se mira primero: es lo que la entidad escribió
 * adrede. Dos departamentos a la vez («ALCALDÍA DE CALDAS, ANTIOQUIA», que es
 * un municipio de Antioquia con nombre de departamento) no se desempatan: eso
 * es ambiguo y se dice.
 *
 * ── `municipioSoloAlFinal`, Y POR QUÉ EXISTE ─────────────────────────────
 * Los santos. «E.S.E. HOSPITAL SAN VICENTE DE PAÚL» no queda en San Vicente
 * (Antioquia), y «HOSPITAL SAN RAFAEL DE EL ESPINAL» sí queda en El Espinal,
 * Tolima — el municipio de verdad está AL FINAL del nombre, y el santo en la
 * mitad. Con la opción puesta, un municipio solo cuenta si el texto TERMINA
 * en él: «ALCALDÍA MUNICIPAL DE SOACHA» sí, «HOSPITAL SAN VICENTE DE PAÚL»
 * no. Se pierde algún nombre con el municipio en la mitad, y a cambio no se
 * inventa una zona —que es el error caro: un piso equivocado descarta en
 * silencio—. Una dirección de ejecución NO lleva la opción: ahí todo es
 * locativo, y la ciudad puede ir en cualquier parte del renglón.
 */
export function departamentoDeTexto(
  texto: string | null | undefined,
  opciones: { municipioSoloAlFinal?: boolean } = {},
): ZonaDeTexto {
  if (typeof texto !== 'string' || texto.trim() === '') return SIN_ZONA
  const tokens = aTokens(texto)
  const cierra = (n: string) => !opciones.municipioSoloAlFinal || tokens.endsWith(` ${n} `)

  const porDepartamento = resolver(
    nombresPresentes(tokens, DEPARTAMENTO_POR_NOMBRE.keys()),
    n => DEPARTAMENTO_POR_NOMBRE.get(n) as string,
    'departamento',
  )
  if (porDepartamento !== null) return porDepartamento

  const porMunicipio = resolver(
    nombresPresentes(tokens, DEPARTAMENTO_POR_MUNICIPIO.keys()).filter(cierra),
    n => DEPARTAMENTO_POR_MUNICIPIO.get(n) as string,
    'municipio',
  )
  if (porMunicipio !== null) return porMunicipio

  // No resolvió, pero el texto nombra un municipio que existe en varios
  // departamentos: eso no es «no dice dónde», es «no alcanza».
  if (nombresPresentes(tokens, AMBIGUOS).filter(cierra).length > 0) {
    return { departamento: null, fuente: null, ambiguo: true }
  }
  return SIN_ZONA
}

/**
 * La zona de un proceso del buscador: primero la ficha, después la entidad.
 *
 * `direccion_ejecucion` llega `null` mientras nadie haya leído la ficha —y
 * las fichas son un recurso escaso, 8 por turno—, así que lo normal al
 * principio es resolver por la entidad y gastar las fichas en los casos donde
 * la entidad no alcanzó. Ver `puertaLote`.
 */
export interface ZonaDelProceso extends ZonaDeTexto {
  /** De cuál de los dos textos salió. `null` si no salió de ninguno. */
  readonly origen: 'ficha' | 'entidad' | null
}

export function zonaDelProceso(entrada: {
  direccion_ejecucion?: string | null
  entidad?: string | null
}): ZonaDelProceso {
  const porFicha = departamentoDeTexto(entrada.direccion_ejecucion)
  if (porFicha.departamento !== null) return { ...porFicha, origen: 'ficha' }
  const porEntidad = departamentoDeTexto(entrada.entidad, { municipioSoloAlFinal: true })
  if (porEntidad.departamento !== null) return { ...porEntidad, origen: 'entidad' }
  // Ninguna resolvió: se conserva que ALGUNA nombró algo, para el motivo.
  return porFicha.ambiguo || porEntidad.ambiguo
    ? { departamento: null, fuente: null, ambiguo: true, origen: null }
    : { ...SIN_ZONA, origen: null }
}
