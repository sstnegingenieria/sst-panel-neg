/**
 * EXPANSIÓN DEL VOCABULARIO — la medición detrás de `docs/vocabulario-expansion.md`.
 *
 * QUÉ MIDE (datos abiertos, dataset p6dx-8zbt, sin credenciales):
 *  Para cada término CANDIDATO —positivos y negativos de la hipótesis de la
 *  instrucción 24— cuántas filas toca, cuántas ADMITE QUE HOY NO ENTRAN, y de
 *  esas cuántas son trabajo real de NEG según una etiqueta objetiva: la clase
 *  UNSPSC del proceso dentro de las 431 clases del RUP de NEG.
 *
 * POR QUÉ LA ETIQUETA ES EL RUP Y NO MI LECTURA DEL TÍTULO. «Señal vs ruido»
 * leído a ojo es mi opinión con cara de medición. La clase UNSPSC la pone la
 * entidad que publica, y el RUP lo expidió la Cámara de Comercio: cruzarlos da
 * una etiqueta que no inventé yo. Donde el proceso NO trae código —el caso que
 * justifica el léxico— la etiqueta no existe y se cuenta aparte, nunca como
 * señal ni como ruido.
 *
 * POR QUÉ USA EL CRITERIO REAL. Toda fila pasa por `ingerirSecop()` para saber
 * si HOY entra. Acá no se reimplementa el clasificador: reimplementarlo es el
 * defecto "A.2b" de `scripts/sigp/pozo-vivo.pozo.ts`. Y los términos se buscan
 * con `terminosDelObjeto()`, el tokenizador del propio léxico, no con
 * `includes()` — un término se empareja como UNIGRAMA o BIGRAMA EXACTO, y
 * medirlo con subcadenas daría números que el radar nunca va a reproducir.
 *
 * POR QUÉ NO ESTÁ EN LA SUITE. Sale a la red y su resultado cambia a diario.
 *
 * CÓMO CORRERLO (desde la raíz de sst-panel-web):
 *
 *   npx vitest run --config vitest.vocabulario.config.ts
 *
 * VENTANA FIJA (publicación 2025-12-09 → 2026-12-09, 365 días) para que la
 * corrida sea reproducible.
 *
 * ⚠ TRAMPAS heredadas y ya resueltas en `secopConsulta.ts`: el objeto vive en
 * `descripci_n_del_procedimiento`; los literales con tilde se escapan allá (un
 * literal mal armado devuelve MENOS filas SIN error); sin `$limit` Socrata
 * devuelve 1.000 filas con cara de completa — acá se pagina y se verifica con
 * `verificarCosecha`.
 */
import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import {
  ingerirSecop, bajoElPiso, PISO_PRESUPUESTO_COP, type FilaSecop,
} from '../../src/utils/sigp/secopMapeo'
import {
  terminosDelObjeto, normalizarObjeto,
  TERMINOS_NEG, NEGATIVOS_NEG, VOCABULARIO_NEG_VERSION, esTerminoFuerte,
} from '../../src/types/sigp/vocabularioNeg'
import {
  ENDPOINT_SECOP, urlConteo, paramsIngesta, LIMITE_PAGINA,
  cabecerasConsulta, verificarCosecha,
} from '../../src/utils/sigp/secopConsulta'
import { RUP_CLASES } from './rup-clases-neg'

const DESDE = '2025-12-09'
const HASTA = '2026-12-09'
const RUP = new Set(RUP_CLASES)

/**
 * Clase UNSPSC de 6 dígitos, o `null` si el proceso no trae código.
 *
 * ⚠ EL PREFIJO SE CORTA, NO SE FILTRA. El código viene como `V1.43222903` y la
 * clase son sus 6 primeros dígitos DESPUÉS del punto: `432229`. Quitar «lo que
 * no sea dígito» parece equivalente y no lo es — el `1` de `V1` se cuela y
 * produce `143222`, una clase que no existe. Costó una corrida entera: todas
 * las etiquetas de RUP salieron en 0 y el número tenía cara de hallazgo.
 */
function claseDe(f: FilaSecop): string | null {
  const c = (f as Record<string, unknown>).codigo_principal_de_categoria
  if (typeof c !== 'string') return null
  const d = (c.includes('.') ? c.slice(c.lastIndexOf('.') + 1) : c).replace(/\D/g, '')
  return d.length >= 6 ? d.slice(0, 6) : null
}

/**
 * Los candidatos, en la forma EXACTA que produce el tokenizador.
 *
 * La hipótesis de la instrucción venía en prosa, con barras y en singular
 * («MEDIA/BAJA TENSIÓN», «POZO SÉPTICO»). Acá se parte en candidatos concretos
 * y se mide CADA VARIANTE por separado —singular y plural— porque el
 * emparejamiento es exacto: `SUBESTACION` no empareja `SUBESTACIONES`.
 */
const POSITIVOS: ReadonlyArray<{ grupo: string; variantes: readonly string[] }> = [
  { grupo: 'subestación', variantes: ['SUBESTACION', 'SUBESTACIONES'] },
  { grupo: 'tensión (media/baja)', variantes: ['MEDIA TENSION', 'BAJA TENSION', 'TENSION'] },
  { grupo: 'planta eléctrica', variantes: ['PLANTA ELECTRICA', 'PLANTAS ELECTRICAS', 'ELECTRICA', 'ELECTRICAS'] },
  { grupo: 'red eléctrica', variantes: ['RED ELECTRICA', 'REDES ELECTRICAS', 'ELECTRICO', 'ELECTRICOS'] },
  { grupo: 'fotovoltaico / solar', variantes: ['FOTOVOLTAICO', 'FOTOVOLTAICA', 'SOLAR', 'PANELES SOLARES'] },
  { grupo: 'torre', variantes: ['TORRE', 'TORRES', 'AUTOSOPORTADA', 'AUTOSOPORTADAS'] },
  { grupo: 'línea de vida', variantes: ['LINEA VIDA', 'LINEAS VIDA'] },
  { grupo: 'pavimentación', variantes: ['PAVIMENTACION', 'PAVIMENTO', 'REPAVIMENTACION'] },
  { grupo: 'andén', variantes: ['ANDEN', 'ANDENES'] },
  { grupo: 'alcantarillado', variantes: ['ALCANTARILLADO', 'ALCANTARILLADOS'] },
  { grupo: 'pozo séptico', variantes: ['POZO SEPTICO', 'POZOS SEPTICOS', 'SEPTICO', 'SEPTICOS'] },
  { grupo: 'cerramiento', variantes: ['CERRAMIENTO', 'CERRAMIENTOS'] },
  { grupo: 'demolición', variantes: ['DEMOLICION', 'DEMOLICIONES'] },
  { grupo: 'escenario deportivo', variantes: ['POLIDEPORTIVO', 'POLIDEPORTIVOS', 'CANCHA', 'CANCHAS', 'ESCENARIO DEPORTIVO', 'ESCENARIOS DEPORTIVOS'] },
  { grupo: 'plaza de mercado', variantes: ['PLAZA MERCADO', 'PLAZAS MERCADO'] },
  { grupo: 'pintura', variantes: ['PINTURA', 'PINTURAS'] },
  { grupo: 'carpintería', variantes: ['CARPINTERIA', 'CARPINTERIAS'] },
  { grupo: 'vidrio / aluminio', variantes: ['VIDRIO', 'VIDRIOS', 'ALUMINIO'] },
  { grupo: 'piso', variantes: ['PISO', 'PISOS'] },
  { grupo: 'pasamanos / baranda', variantes: ['PASAMANOS', 'BARANDA', 'BARANDAS'] },
  { grupo: 'mano de obra / cuadrilla', variantes: ['MANO OBRA', 'CUADRILLA', 'CUADRILLAS'] },
  { grupo: 'bombeo', variantes: ['BOMBEO', 'BOMBA AGUA', 'BOMBAS'] },
  { grupo: 'agua potable / acueducto', variantes: ['ACUEDUCTO', 'ACUEDUCTOS', 'PTAP', 'TRATAMIENTO AGUA', 'AGUA POTABLE'] },
  { grupo: 'mejoramiento de vivienda', variantes: ['MEJORAMIENTO VIVIENDA', 'VIVIENDA', 'VIVIENDAS'] },
]

const NEGATIVOS_CANDIDATOS: readonly string[] = [
  'HARDWARE', 'COMPUTO', 'COMPUTADOR', 'COMPUTADORES', 'IMPRESORA', 'IMPRESORAS',
  'LABORATORIO', 'LABORATORIOS', 'CALIBRACION',
  'MEDICO', 'MEDICOS', 'HOSPITAL', 'URGENCIAS', 'FISIOTERAPIA', 'INSTRUMENTAL',
  'FUMIGACION', 'PLAGAS', 'ROEDORES', 'DESRATIZACION',
  'VEHICULO', 'VEHICULOS', 'AUTOMOTOR', 'MONTACARGA', 'MONTACARGAS', 'APILADOR', 'MAQUINARIA PESADA',
  'AERONAVE', 'AERONAVES', 'INVENTARIO', 'CAPACITACION', 'FORMACION', 'CORTINA', 'CORTINAS',
]

/** Los que la instrucción manda MARCAR, no decidir. Se miden igual. */
const AMBIGUOS: ReadonlyArray<{ grupo: string; variantes: readonly string[] }> = [
  { grupo: 'aire acondicionado / HVAC', variantes: ['AIRE ACONDICIONADO', 'ACONDICIONADO', 'HVAC'] },
  { grupo: 'CCTV / control de acceso / alarmas', variantes: ['CCTV', 'CONTROL ACCESO', 'ALARMA', 'ALARMAS', 'VIDEOVIGILANCIA'] },
  { grupo: 'extintores / contraincendios', variantes: ['EXTINTOR', 'EXTINTORES', 'CONTRAINCENDIO', 'CONTRAINCENDIOS', 'INCENDIO'] },
  { grupo: 'ascensores / transporte vertical', variantes: ['ASCENSOR', 'ASCENSORES'] },
  { grupo: 'interventoría', variantes: ['INTERVENTORIA'] },
  { grupo: 'consultoría / estudios y diseños', variantes: ['CONSULTORIA', 'ESTUDIOS DISENOS', 'DISENOS'] },
  { grupo: 'señalización vial', variantes: ['SENALIZACION', 'SENALIZACION VIAL'] },
  { grupo: 'aeropuerto', variantes: ['AEROPUERTO', 'AEROPUERTOS', 'PISTA', 'PLATAFORMA'] },
]

const hash = (s: string) => createHash('sha1').update(s, 'utf8').digest('hex').slice(0, 8)

/**
 * Corre la ingesta REAL con un léxico dado y devuelve los ids de proceso que
 * nacerían. Es el corazón del método: en vez de preguntarle a un término si
 * «empareja», se le pregunta al pipeline completo qué entra con él y qué entra
 * sin él. Así la regla de bloqueo de negativos, el colapso por proceso y el
 * piso de código quedan incluidos sin que yo los reimplemente.
 */
function admitidos(
  filas: readonly FilaSecop[],
  opciones?: { terminos?: readonly string[]; negativos?: readonly string[] },
): Set<string> {
  const r = ingerirSecop(filas, hash, opciones)
  return new Set(r.registros.map(x => x.doc.id_secop))
}

interface Corpus {
  filas: FilaSecop[]
  /** Clase UNSPSC por id de proceso, para etiquetar sin volver a la red. */
  clasePorId: Map<string, string | null>
  /** Tokens del objeto por id de proceso — para el descubrimiento por lift. */
  tokensPorId: Map<string, Set<string>>
  /**
   * ¿Queda bajo el piso de $20M? Por id de proceso.
   *
   * Importa porque `ingerirSecop` NO aplica el piso: es un piso de NACIMIENTO
   * y lo aplica `planearEscritura` (`secopMapeo.ts:446`). Sin esta columna, un
   * término que «recupera 40 procesos» podría recuperar 40 que de todos modos
   * no nacen, y el número sería verdadero y engañoso a la vez.
   */
  bajoPisoPorId: Map<string, boolean>
  /** Todos los tokens que el tokenizador produce en el corpus. */
  tokens: Set<string>
  base: Set<string>
}

async function cosechar(): Promise<Corpus> {
  const cab = cabecerasConsulta(process.env.SECOP_APP_TOKEN ?? null)
  const rc = await fetch(urlConteo({ desde: DESDE, hasta: HASTA }), { headers: cab })
  if (!rc.ok) throw new Error(`conteo HTTP ${rc.status}`)
  const total = Number((await rc.json())[0]?.total ?? 0)

  const filas: FilaSecop[] = []
  const clasePorId = new Map<string, string | null>()
  const tokensPorId = new Map<string, Set<string>>()
  const bajoPisoPorId = new Map<string, boolean>()
  const tokens = new Set<string>()
  for (let off = 0; off < total; off += LIMITE_PAGINA) {
    const p = paramsIngesta({ desde: DESDE, hasta: HASTA, offset: off, limite: LIMITE_PAGINA })
    const r = await fetch(`${ENDPOINT_SECOP}?${p.toString()}`, { headers: cab })
    if (!r.ok) throw new Error(`pagina HTTP ${r.status} en offset ${off}`)
    const crudas = (await r.json()) as FilaSecop[]
    if (crudas.length === 0) break
    for (const f of crudas) {
      filas.push(f)
      const reg = f as Record<string, unknown>
      // `.trim()`: `mapearProceso` recorta el id antes de ponerlo en el doc
      // (`secopMapeo.ts:1389`). Sin recortar acá, un id con espacio no
      // empalmaría y la etiqueta saldría «sin código» sin que nada avise.
      const id = String(reg.id_del_proceso ?? '').trim()
      if (id !== '' && !clasePorId.has(id)) {
        clasePorId.set(id, claseDe(f))
        const pb = Number(reg.precio_base)
        bajoPisoPorId.set(id, bajoElPiso(Number.isFinite(pb) ? pb : null))
      }
      const tks = terminosDelObjeto(String(reg.descripci_n_del_procedimiento ?? ''))
      for (const tk of tks) tokens.add(tk)
      if (id !== '') {
        const previo = tokensPorId.get(id)
        if (previo) for (const tk of tks) previo.add(tk)
        else tokensPorId.set(id, new Set(tks))
      }
    }
  }
  const v = verificarCosecha(total, filas.length)
  if (!v.completa) throw new Error(v.senal ?? `cosecha incompleta: ${JSON.stringify(v)}`)
  return {
    filas, clasePorId, tokensPorId, bajoPisoPorId, tokens, base: admitidos(filas),
  }
}

let C: Corpus

/** Etiqueta objetiva de un conjunto de ids: RUP / fuera / sin código. */
function etiquetar(ids: Iterable<string>): {
  rup: number; fuera: number; sin: number; piso: number
} {
  let rup = 0, fuera = 0, sin = 0, piso = 0
  for (const id of ids) {
    const cl = C.clasePorId.get(id) ?? null
    if (cl === null) sin++
    else if (RUP.has(cl)) rup++
    else fuera++
    if (C.bajoPisoPorId.get(id) === true) piso++
  }
  return { rup, fuera, sin, piso }
}

function filaTabla(
  etq: string, n: number,
  e: { rup: number; fuera: number; sin: number; piso: number },
): string {
  return `    ${etq.padEnd(32)}${String(n).padStart(7)}`
    + `${String(e.rup).padStart(7)}${String(e.fuera).padStart(7)}${String(e.sin).padStart(8)}`
    + `${String(e.piso).padStart(8)}`
}

function medirPositivos(titulo: string, grupos: typeof POSITIVOS): void {
  console.log('')
  console.log(`  ${titulo}`)
  console.log('  grupo / variante                  NUEVOS  RUP  fuera  sinCod  <$20M')
  console.log('  ' + '─'.repeat(72))
  for (const g of grupos) {
    console.log(`  ${g.grupo}`)
    for (const v of g.variantes) {
      const norm = normalizarObjeto(v)
      const marca = esTerminoFuerte(norm) ? ' [fuerte]' : ''
      if (!C.tokens.has(norm)) {
        console.log(`    ${(v + marca).padEnd(34)}      —  (el token NO existe en el corpus)`)
        continue
      }
      const con = admitidos(C.filas, { terminos: [...TERMINOS_NEG, norm] })
      const nuevos = [...con].filter(id => !C.base.has(id))
      console.log(filaTabla(v + marca, nuevos.length, etiquetar(nuevos)))
    }
  }
}

describe('expansión del vocabulario — medición', () => {
  it('cosecha la ventana que el radar ve de verdad', async () => {
    C = await cosechar()
    const e = etiquetar(C.base)
    console.log('')
    console.log(`  léxico vigente ......... ${VOCABULARIO_NEG_VERSION}`)
    console.log(`  términos ............... ${TERMINOS_NEG.length}  (${TERMINOS_NEG.filter(esTerminoFuerte).length} fuertes)`)
    console.log(`  negativos .............. ${NEGATIVOS_NEG.join(', ')}`)
    console.log(`  ventana ................ ${DESDE} → ${HASTA}`)
    console.log(`  filas cosechadas ....... ${C.filas.length}`)
    console.log(`  tokens distintos ....... ${C.tokens.size}`)
    console.log(`  ENTRAN hoy (procesos) .. ${C.base.size}`)
    console.log(`     clase en RUP ${e.rup} · fuera del RUP ${e.fuera} · sin código ${e.sin}`)
    console.log(`     bajo el piso de $${PISO_PRESUPUESTO_COP.toLocaleString('es-CO')}: ${e.piso}`)
    expect(C.filas.length).toBeGreaterThan(0)
  }, 900_000)

  it('POSITIVOS candidatos: qué admitiría cada uno que hoy NO entra', () => {
    medirPositivos('POSITIVOS (hipótesis de la instrucción 24)', POSITIVOS)
    expect(true).toBe(true)
  }, 900_000)

  it('NEGATIVOS candidatos: a cuántos que HOY entran les quitaría el puesto, y el riesgo', () => {
    console.log('')
    console.log('  negativo                           QUITA  RUP  fuera  sinCod  <$20M')
    console.log('  ' + '─'.repeat(72))
    for (const n of NEGATIVOS_CANDIDATOS) {
      const norm = normalizarObjeto(n)
      if (!C.tokens.has(norm)) {
        console.log(`    ${norm.padEnd(34)}      —  (el token NO existe en el corpus)`)
        continue
      }
      const con = admitidos(C.filas, { negativos: [...NEGATIVOS_NEG, norm] })
      const perdidos = [...C.base].filter(id => !con.has(id))
      console.log(filaTabla(norm, perdidos.length, etiquetar(perdidos)))
    }
    expect(true).toBe(true)
  }, 900_000)

  it('AMBIGUOS: se miden y se marcan, no se deciden', () => {
    medirPositivos('AMBIGUOS — Giovanny decide', AMBIGUOS)
    expect(true).toBe(true)
  }, 900_000)

  /**
   * LO QUE LA HIPÓTESIS NO VIO — pero SOLO donde el léxico tiene poder.
   *
   * La primera versión de esta medición buscaba candidatos entre los procesos
   * que no entran y cuya clase SÍ está en el RUP de NEG. Eran 9.676 y el
   * número imponría — pero es el hueco EQUIVOCADO: esos traen código fuera de
   * las tres familias del radar, y para ellos el veredicto es `'no'` pase lo
   * que pase (`senal: 'codigo_fuera_de_familia'`, y el campo
   * `descartado_con_texto_coincidente` existe justamente para registrar que el
   * texto SÍ pegó y se descartó igual). Ningún término nuevo los recupera:
   * ese hueco es el del FILTRO DE FAMILIA, la pregunta de la instrucción 19.
   *
   * El léxico decide en UN solo lugar: procesos SIN código utilizable. Así que
   * el descubrimiento se hace ahí, y ahí no hay etiqueta objetiva posible
   * — sin código no hay clase que cruzar contra el RUP. Por eso esta tabla es
   * una lista PARA MIRAR, con su frecuencia, no una propuesta: decir «señal» o
   * «ruido» acá sería mi lectura de los títulos disfrazada de medición.
   */
  /**
   * EL HALLAZGO CENTRAL, MEDIDO. La ingesta da veredicto `si` POR CÓDIGO SOLO
   * (`secopMapeo.ts:785` — señales `codigo_en_familia` y, con nombre propio,
   * `codigo_en_clase_sin_texto`: «los de ferretería pura, que entran por
   * evidencia»). El texto decide SOLO donde no hay código utilizable.
   *
   * El acto 1b retira con `objeto => coincideVocabulario(objeto).coincide`
   * (`functions-radar/actos/1b-ruido-lexico.ts:53`) — el LÉXICO A SECAS, sin
   * mirar `origen_codigo` ni la señal con que el documento entró.
   *
   * O sea: la ingesta admite por «código O texto» y el 1b retira por «no
   * texto». Todo documento que entró por código y cuyo texto libre no pega
   * cae en esa grieta. Esto mide cuántos son.
   */
  it('ASIMETRÍA 1b: entran por código y el 1b los retiraría por texto', () => {
    const r = ingerirSecop(C.filas, hash)
    let porCodigo = 0, porTexto = 0
    const grieta: string[] = []
    const porSenal = new Map<string, number>()
    for (const reg of r.registros) {
      const cl = reg.meta.clasificacion
      const se = String(cl.senal)
      porSenal.set(se, (porSenal.get(se) ?? 0) + 1)
      if (se === 'texto_coincide') { porTexto++; continue }
      porCodigo++
      // `coincide` del léxico vigente: es exactamente lo que el 1b pregunta.
      if (cl.terminos.length === 0 || cl.bloqueado_por !== null) {
        grieta.push(reg.doc.id_secop)
      }
    }
    const e = etiquetar(grieta)
    console.log('')
    console.log('  Por qué entran los que entran hoy:')
    for (const [se, n] of [...porSenal.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`    ${se.padEnd(34)}${String(n).padStart(7)}`)
    }
    console.log('')
    console.log(`  entran por CÓDIGO ...................... ${porCodigo}`)
    console.log(`  entran por TEXTO (sin código útil) ..... ${porTexto}`)
    console.log('')
    console.log(`  ⚠ GRIETA DEL 1b: entraron por código y el léxico NO los reconoce`)
    // ⚠ Es el ALCANCE DEL CRITERIO sobre la ventana, no lo que el 1b borraría
    // hoy: el acto solo toca documentos que estén en la colección, en
    // `detectada` y sin huella de persona (`actosRadar.ts:305-312`). Por eso
    // el dry-run de hoy da 143. Esto es la TASA a la que la grieta produce
    // retiros indebidos a medida que la colección se llena.
    console.log(`     alcance del criterio (NO es el borrado de hoy) ${grieta.length}`)
    console.log(`     de esos, clase EN el RUP de NEG ..... ${e.rup}`)
    console.log(`     fuera del RUP ....................... ${e.fuera}`)
    console.log(`     sin código .......................... ${e.sin}`)
    console.log(`     bajo el piso de $20M ................ ${e.piso}`)
    expect(porCodigo + porTexto).toBe(r.registros.length)
  }, 900_000)

  it('DESCUBRIMIENTO: tokens frecuentes donde el léxico sí decide', () => {
    const sinCodigo: string[] = []
    for (const [id, cl] of C.clasePorId) {
      if (C.base.has(id)) continue
      if (cl === null) sinCodigo.push(id)
    }
    const cuenta = new Map<string, number>()
    for (const id of sinCodigo) {
      for (const tk of C.tokensPorId.get(id) ?? []) {
        cuenta.set(tk, (cuenta.get(tk) ?? 0) + 1)
      }
    }
    const yaPropuesto = new Set<string>([
      ...POSITIVOS.flatMap(g => g.variantes.map(normalizarObjeto)),
      ...AMBIGUOS.flatMap(g => g.variantes.map(normalizarObjeto)),
      ...TERMINOS_NEG,
    ])
    const filas = [...cuenta.entries()]
      .filter(([tk, n]) => n >= 5 && !yaPropuesto.has(tk))
      .sort((a, b) => b[1] - a[1])

    console.log('')
    console.log(`  procesos SIN CÓDIGO que hoy NO entran .. ${sinCodigo.length}`)
    console.log('  (es la ÚNICA población que un término nuevo puede recuperar)')
    console.log('')
    console.log('  token                                 procesos')
    console.log('  ' + '─'.repeat(50))
    for (const [tk, n] of filas.slice(0, 40)) {
      console.log(`  ${(tk + (esTerminoFuerte(tk) ? ' [f]' : '')).padEnd(38)}${String(n).padStart(6)}`)
    }
    expect(sinCodigo.length).toBeGreaterThanOrEqual(0)
  }, 900_000)
})
