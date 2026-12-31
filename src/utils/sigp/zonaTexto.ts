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
 *  2. **El nombre de la entidad**, cuando el nombre ES de un lugar: una
 *     alcaldía, un municipio, un concejo, una personería, una gobernación
 *     («ALCALDÍA MUNICIPAL DE SOACHA»). Es dónde está la entidad, que no es
 *     exactamente lo mismo que dónde se hace el trabajo, y por eso va segundo.
 *     Cualquier otro nombre —un hospital, una agencia, un batallón— NO se
 *     lee: ver `esNombreDeEntidad`, y la medición que lo obligó.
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

/**
 * Las primeras palabras que convierten un nombre en un nombre DE LUGAR. Ver
 * `esNombreDeEntidad` abajo: fuera de estas, el nombre de una entidad no dice
 * dónde queda nada, por mucho municipio que lleve escrito.
 */
const CABEZAS_MUNICIPALES = ['ALCALDIA', 'MUNICIPIO', 'CONCEJO', 'PERSONERIA']
const CABEZAS_DEPARTAMENTALES = ['GOBERNACION', 'DEPARTAMENTO']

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
 * Todos los nombres que en Colombia son nombre de MUNICIPIO, alcancen o no
 * para decidir. Sirve para una sola cosa, y es importante: Bolívar, Sucre,
 * Nariño, Caldas, Córdoba y Santander son departamentos Y pueblos. Cuando el
 * nombre de la entidad empieza por una cabeza municipal, «MUNICIPIO DE
 * BOLÍVAR» es el pueblo —del Cauca, o del Valle, o de Santander— y NO la
 * costa. Sin esta lista, la pasada de departamento desempataba sola y se
 * inventaba un piso de $80 millones donde el piso era otro: eran los 6 últimos
 * errores que quedaban en la medición.
 */
const NOMBRES_DE_MUNICIPIO: ReadonlySet<string> = new Set([
  ...MUNICIPIOS_AMBIGUOS,
  ...Object.values(MUNICIPIOS_POR_DEPARTAMENTO).flat(),
])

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
 * ── LO QUE SE LEE CON UNA SEÑAL AL LADO ──────────────────────────────────
 * «Departamento de X», «municipio de X», el municipio seguido de SU
 * departamento, y los nombres de departamento que no son otra cosa. Sirve para
 * el objeto y para los nombres de entidad que no empiezan por una cabeza
 * locativa.
 */

/** Además de ser departamento, son apellido o palabra corriente. */
const DEPARTAMENTOS_EQUIVOCOS = ['SANTANDER', 'CESAR', 'META']

/** Lo que va delante convierte un nombre de lugar en el nombre de una calle. */
const NOMBRE_DE_CALLE = / (AVENIDA|AV|CALLE|CARRERA|BARRIO|VEREDA|PUENTE DE) [A-ZÑ]+(?= )/g

function lugaresConSenal(tokens: string, cues: readonly string[]): string[] {
  const texto = tokens.replace(NOMBRE_DE_CALLE, ' ').replace(/ MAGDALENA MEDIO /g, ' ')
  const hallados: string[] = []

  for (const [nombre, dep] of DEPARTAMENTO_POR_NOMBRE) {
    if (texto.includes(` DEPARTAMENTO DE ${nombre} `)
      || texto.includes(` DEPARTAMENTO DEL ${nombre} `)) hallados.push(dep)
  }

  const departamentos = nombresPresentes(texto, DEPARTAMENTO_POR_NOMBRE.keys())
    .filter(n => !NOMBRES_DE_MUNICIPIO.has(n) && !DEPARTAMENTOS_EQUIVOCOS.includes(n))
  for (const n of departamentos) hallados.push(DEPARTAMENTO_POR_NOMBRE.get(n) as string)

  for (const n of nombresPresentes(texto, DEPARTAMENTO_POR_MUNICIPIO.keys())) {
    if (n === EL_PAIS) continue
    const dep = DEPARTAMENTO_POR_MUNICIPIO.get(n) as string
    const suDepartamento = aTokens(dep).trim()
    if (texto.includes(` ${n} ${suDepartamento} `)
      || cues.some(c => texto.includes(` ${c} ${n} `))) hallados.push(dep)
  }
  return [...new Set(hallados)]
}

function unSoloLugar(departamentos: string[]): ZonaDeTexto {
  if (departamentos.length === 0) return SIN_ZONA
  if (departamentos.length > 1) return { departamento: null, fuente: null, ambiguo: true }
  return { departamento: departamentos[0], fuente: 'departamento', ambiguo: false }
}

/**
 * Delante de un municipio, dentro de un objeto, dicen que ahí es el trabajo.
 * «Sede» y «en» no sirven: las sedes de los colegios llevan nombre de pueblo.
 */
const CUES_DE_OBJETO = [
  'MUNICIPIO DE', 'MUNICIPIO DEL', 'CIUDAD DE', 'DISTRITO DE',
]

/** El lugar donde se hace el trabajo, según el objeto. */
export function lugarDelObjeto(objeto: string | null | undefined): ZonaDeTexto {
  if (typeof objeto !== 'string' || objeto.trim() === '') return SIN_ZONA
  return unSoloLugar(lugaresConSenal(aTokens(objeto), CUES_DE_OBJETO))
}

/** La razón social estorba para saber cómo termina un nombre. */
const RAZON_SOCIAL = / (S A S|S A|SAS|E S P|ESP|E I C E|EICE)(?= )/g

/** «Empresa de energía de Pereira» queda en Pereira; un hospital «de Paúl», no. */
function empresaDeUnMunicipio(tokens: string): string[] {
  const limpio = tokens.replace(RAZON_SOCIAL, '')
  if (!/^ EMPRESAS? /.test(limpio)) return []
  return [...DEPARTAMENTO_POR_MUNICIPIO]
    .filter(([m]) => limpio.endsWith(` DE ${m} `))
    .map(([, dep]) => dep)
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
 * ── `esNombreDeEntidad`: LO QUE LA MEDICIÓN OBLIGÓ A PONER ───────────────
 * El nombre de una entidad NO es una dirección, y leerlo como si lo fuera
 * salía mal. Medido contra los datos abiertos —10.178 entidades reales con su
 * departamento al lado—, leer el municipio en cualquier parte del nombre
 * acertaba el **79 %**. Para algo que descarta en silencio, eso no alcanza.
 *
 * Con la opción puesta, el nombre solo se lee cuando ES un nombre de lugar:
 *
 *  1. **Empieza por una cabeza locativa** — ALCALDÍA, MUNICIPIO, CONCEJO,
 *     PERSONERÍA, GOBERNACIÓN, DEPARTAMENTO. Una alcaldía SIEMPRE lleva su
 *     municipio en el nombre; un hospital, una agencia o un batallón llevan el
 *     de su santo, su prócer o su misión. «E.S.E. HOSPITAL SAN VICENTE DE
 *     PAÚL» no queda en San Vicente, Antioquia.
 *  2. **El municipio va al FINAL.** «ALCALDÍA MUNICIPAL DE SOACHA» sí;
 *     «ALCALDÍA DE X EN CONVENIO CON Y» no.
 *  3. **Con cabeza MUNICIPAL manda el municipio, no el departamento**, y un
 *     nombre que es las dos cosas —Bolívar, Sucre, Nariño, Caldas, Córdoba,
 *     Santander— no resuelve: «MUNICIPIO DE BOLÍVAR» es un pueblo (del Cauca,
 *     del Valle o de Santander) y tratarlo como la costa cambia el piso de $0
 *     a $80 millones. Con cabeza DEPARTAMENTAL es al revés: «GOBERNACIÓN DE
 *     ANTIOQUIA» es el departamento.
 *  4. **«LOCAL» anula.** Las alcaldías locales de Bogotá se llaman como
 *     municipios de otros lados (Ciudad Bolívar, San Cristóbal); ninguna queda
 *     donde su nombre sugiere.
 *
 * Con esas cuatro reglas el acierto sube al **97,6 % del departamento y al
 * 99,3 % del PISO** (1.525 entidades resueltas; los pisos son lo que de verdad
 * decide). Se lee menos —una de cada cinco— y a cambio lo que se lee se puede
 * creer. Para el resto están las fichas.
 *
 * Una dirección de ejecución NO lleva la opción: ahí todo es locativo y la
 * ciudad puede ir en cualquier renglón.
 */
export function departamentoDeTexto(
  texto: string | null | undefined,
  opciones: { esNombreDeEntidad?: boolean } = {},
): ZonaDeTexto {
  if (typeof texto !== 'string' || texto.trim() === '') return SIN_ZONA
  const tokens = aTokens(texto)

  const porDepartamento = (sinLosQueTambienSonPueblo = false) => resolver(
    nombresPresentes(tokens, DEPARTAMENTO_POR_NOMBRE.keys())
      .filter(n => !sinLosQueTambienSonPueblo || !NOMBRES_DE_MUNICIPIO.has(n)),
    n => DEPARTAMENTO_POR_NOMBRE.get(n) as string,
    'departamento',
  )
  const porMunicipio = (soloAlFinal: boolean) => resolver(
    nombresPresentes(tokens, DEPARTAMENTO_POR_MUNICIPIO.keys())
      .filter(n => !soloAlFinal || tokens.endsWith(` ${n} `)),
    n => DEPARTAMENTO_POR_MUNICIPIO.get(n) as string,
    'municipio',
  )
  const ambiguoSuelto = (soloAlFinal: boolean) =>
    nombresPresentes(tokens, AMBIGUOS)
      .filter(n => !soloAlFinal || tokens.endsWith(` ${n} `)).length > 0
      // No resolvió, pero el texto nombra un lugar que no alcanza para
      // decidir: eso no es «no dice dónde», es «no alcanza».
      ? { departamento: null, fuente: null, ambiguo: true } as ZonaDeTexto
      : SIN_ZONA

  if (opciones.esNombreDeEntidad !== true) {
    return porDepartamento() ?? porMunicipio(false) ?? ambiguoSuelto(false)
  }

  if (tokens.includes(' LOCAL ')) return SIN_ZONA
  const cabeza = tokens.trim().split(' ')[0]
  const conSenal = () => unSoloLugar([...new Set([
    ...lugaresConSenal(tokens, ['MUNICIPIO DE', 'MUNICIPIO DEL']),
    ...empresaDeUnMunicipio(tokens),
  ])])
  if (CABEZAS_MUNICIPALES.includes(cabeza) || CABEZAS_DEPARTAMENTALES.includes(cabeza)) {
    const porCabeza = CABEZAS_MUNICIPALES.includes(cabeza)
      ? porMunicipio(true) ?? porDepartamento(true)
      : porDepartamento() ?? porMunicipio(true)
    if (porCabeza !== null && porCabeza.departamento !== null) return porCabeza
    // «Municipio de La Merced, Caldas»: el pueblo seguido de su departamento.
    const s = conSenal()
    if (s.departamento !== null) return s
    return porCabeza ?? ambiguoSuelto(true)
  }
  return conSenal()
}

/**
 * La zona de un proceso del buscador: manda el lugar del objeto, después el
 * nombre de la entidad y, de último, la ficha.
 *
 * La dirección de la ficha va de última porque suele ser la SEDE de la
 * entidad, no el sitio del trabajo: una subestación en Girardot sale con la
 * dirección de Fusagasugá, y las obras de una sede en el Caribe con la de
 * Bogotá. Cuando es lo único que hay, `origen: 'ficha'` avisa a quien decide.
 *
 * Si el objeto nombra dos departamentos no se desempata con la entidad.
 */
export interface ZonaDelProceso extends ZonaDeTexto {
  /** De cuál de los textos salió. `null` si no salió de ninguno. */
  readonly origen: 'objeto' | 'entidad' | 'ficha' | null
}

export function zonaDelProceso(entrada: {
  objeto?: string | null
  entidad?: string | null
  direccion_ejecucion?: string | null
}): ZonaDelProceso {
  const porObjeto = lugarDelObjeto(entrada.objeto)
  if (porObjeto.departamento !== null) return { ...porObjeto, origen: 'objeto' }
  if (porObjeto.ambiguo) return { ...porObjeto, origen: null }
  const porEntidad = departamentoDeTexto(entrada.entidad, { esNombreDeEntidad: true })
  if (porEntidad.departamento !== null) return { ...porEntidad, origen: 'entidad' }
  const porFicha = departamentoDeTexto(entrada.direccion_ejecucion)
  if (porFicha.departamento !== null) return { ...porFicha, origen: 'ficha' }
  // Ninguna resolvió: se conserva que ALGUNA nombró algo, para el motivo.
  return porFicha.ambiguo || porEntidad.ambiguo
    ? { departamento: null, fuente: null, ambiguo: true, origen: null }
    : { ...SIN_ZONA, origen: null }
}
