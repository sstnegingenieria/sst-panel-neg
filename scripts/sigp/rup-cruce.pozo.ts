/**
 * RECONCILIACIÓN CON EL RUP — la medición detrás de §10 de `docs/areas-de-interes-secop.md`.
 *
 * QUÉ MIDE (todo contra datos abiertos, dataset p6dx-8zbt, sin credenciales):
 *  Cruza las 431 clases UNSPSC (6 dígitos) del RUP de NEG contra
 *   (a) el filtro de familias del radar (`FAMILIAS_RUP_NEG` + `CLASES_CON_ADJUDICACION_NEG`),
 *   (b) los procesos que NEG ganó (histórico completo; por NIT y por nombre),
 *   (c) las 21 clases hoy activas en las áreas de interés de SECOP II,
 *   (d) el volumen del dataset en la ventana, con señal/ruido del léxico y
 *       valor típico (mediana de `precio_base`) por clase.
 *
 * POR QUÉ USA EL CRITERIO REAL. Todas las filas pasan por `ingerirSecop()`
 * (léxico vigente, familias, clases, territorio). Aquí no se reimplementa
 * ningún criterio: solo se traen filas, se agrupan y se cuentan. Reimplementar
 * el clasificador es el defecto "A.2b" de `scripts/sigp/pozo-vivo.pozo.ts`.
 *
 * POR QUÉ NO ESTÁ EN LA SUITE. Sale a la red y su resultado cambia a diario;
 * por eso NO se llama `*.test.ts` y tiene su propia config.
 *
 * CÓMO CORRERLO (desde la raíz de sst-panel-web):
 *
 *   npx vitest run --config vitest.rup-cruce.config.ts
 *
 * La VENTANA es fija (publicación del 2025-12-08 al 2026-12-08, 365 días) para
 * que la corrida sea reproducible; el resto de §1-§9 usa 365 días móviles
 * contados desde el 7-dic, por eso los conteos no son idénticos.
 *
 * ⚠ TRAMPA DE ACENTOS (SoQL): un literal con tilde mal armado devuelve MENOS
 * filas SIN error. Los literales salen de `secopConsulta.ts` y la medición
 * imprime conteos de control por departamento y por modalidad: si alguno da 0,
 * es la tilde y no la realidad.
 * ⚠ Otras trampas: el objeto vive en `descripci_n_del_procedimiento`; la clase
 * son los 6 primeros dígitos de `codigo_principal_de_categoria` (`V1.43222903`
 * → `432229`); `precio_base` trae ceros y negativos; sin `$limit` Socrata
 * devuelve 1.000 filas con cara de completa (aquí se pagina y se verifica).
 */
import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import {
  ingerirSecop, origenCodigoNeg, type FilaSecop,
} from '../../src/utils/sigp/secopMapeo'
import {
  TERMINOS_NEG, NEGATIVOS_NEG, VOCABULARIO_NEG_VERSION,
} from '../../src/types/sigp/vocabularioNeg'
import {
  ENDPOINT_SECOP, MODALIDADES_INGESTA, DEPARTAMENTOS_INGESTA, clausulaIn, literalSoql,
  verificarCosecha,
} from '../../src/utils/sigp/secopConsulta'

/**
 * Las 431 clases UNSPSC (6 dígitos) del RUP de NEG. PROCEDENCIA: certificado de
 * la Cámara de Comercio de Bogotá, corte 31/12/2025; clases extraídas a nivel
 * clase, sin duplicados (archivo de trabajo `rup-clases-neg.txt`). Se embeben
 * aquí para que la medición sea reproducible por quien clone el repo.
 */
const RUP_CLASES: readonly string[] = [
  '101915', '101917', '111115', '111116', '111117', '111118', '111216', '111715', '121619', '121622',
  '121623', '121625', '121630', '121633', '121642', '121643', '121649', '131020', '131110', '131112',
  '201015', '201211', '201214', '201429', '211016', '221015', '221017', '221018', '221019', '221020',
  '231015', '231516', '231535', '232414', '232415', '232416', '232418', '232421', '232425', '232714',
  '232715', '232716', '232717', '232718', '233015', '241016', '241017', '241020', '241118', '241415',
  '251020', '251741', '261215', '261216', '271115', '271116', '271117', '271118', '271119', '271120',
  '271121', '271122', '271123', '271126', '271127', '271128', '271132', '271217', '301015', '301017',
  '301018', '301020', '301022', '301023', '301024', '301028', '301029', '301031', '301032', '301035',
  '301036', '301037', '301038', '301039', '301115', '301116', '301117', '301118', '301119', '301215',
  '301216', '301217', '301218', '301219', '301315', '301316', '301317', '301415', '301416', '301417',
  '301515', '301516', '301517', '301518', '301519', '301520', '301521', '301615', '301616', '301617',
  '301618', '301619', '301620', '301621', '301622', '301623', '301624', '301715', '301716', '301717',
  '301718', '301719', '301720', '301721', '301815', '301816', '301817', '301818', '301915', '301916',
  '301917', '301918', '302415', '302417', '302663', '311324', '311520', '311615', '311616', '311617',
  '311618', '311619', '311620', '311621', '311622', '311623', '311624', '311625', '311626', '311627',
  '311628', '311629', '311630', '311631', '311632', '311633', '311634', '311915', '312015', '312016',
  '312115', '312116', '312117', '312118', '312119', '312417', '312515', '312615', '312617', '312716',
  '313111', '313112', '313113', '313312', '313316', '313317', '313513', '313515', '321015', '321016',
  '321310', '321411', '321515', '321516', '321517', '321518', '321519', '321520', '391016', '391018',
  '391019', '391115', '391116', '391117', '391118', '391119', '391120', '391121', '391122', '391123',
  '391124', '391125', '391126', '391210', '391211', '391213', '391214', '391215', '391216', '391217',
  '391219', '391221', '391222', '391223', '391315', '391316', '391317', '401015', '401017', '401019',
  '401416', '401417', '401419', '401420', '401617', '401715', '401716', '401717', '401718', '401719',
  '401720', '401721', '401722', '401723', '401724', '401725', '401726', '401727', '401728', '401729',
  '401730', '401731', '401732', '401733', '401734', '401735', '401736', '401737', '401738', '401739',
  '401740', '401741', '401742', '401743', '401744', '401745', '401746', '401747', '401748', '401749',
  '401750', '401751', '401752', '401753', '401830', '401831', '411137', '421215', '431915', '432018',
  '432019', '432022', '432115', '432116', '432117', '432118', '432119', '432120', '432121', '432122',
  '432217', '432218', '432225', '432226', '432227', '432228', '432229', '432233', '432315', '432323',
  '432328', '432329', '432332', '451215', '451216', '461715', '461716', '461915', '461916', '471015',
  '471016', '521015', '521315', '521316', '521317', '521418', '521615', '521616', '521710', '551116',
  '551219', '561015', '561016', '561017', '561018', '561019', '561115', '561119', '561210', '561211',
  '561213', '561214', '561215', '561216', '561217', '561218', '701117', '701315', '701316', '701317',
  '701715', '701717', '711223', '711230', '721015', '721021', '721029', '721033', '721110', '721210',
  '721211', '721214', '721215', '721411', '721412', '721413', '721415', '721510', '721511', '721513',
  '721514', '721515', '721516', '721517', '721518', '721519', '721520', '721521', '721522', '721523',
  '721524', '721525', '721526', '721527', '721529', '721530', '721531', '721532', '721534', '721535',
  '721536', '721537', '721539', '721540', '721541', '721542', '721543', '721544', '731216', '731218',
  '731515', '731517', '731518', '731521', '731810', '731811', '731819', '761015', '761016', '761115',
  '761116', '761215', '771016', '801015', '801016', '801116', '801615', '811015', '811016', '811017',
  '811018', '811027', '811118', '811120', '811121', '811315', '811415', '811418', '811615', '811617',
  '831015', '831018', '831122', '831217', '861215', '921217', '921219', '941215', '951116', '951215',
  '951216', '951217', '951218', '951219', '951221', '951224', '951227', '951316', '951317', '951416',
  '951417',
]

/** Las 21 clases hoy activas en las áreas de interés de SECOP II (filtro $20M–$5.000M, sin filtro geográfico). */
const AREA_21 = [
  '72101500', '72102900', '72103300', '72151400', '72151500', '72151900', '72152000',
  '72152200', '72152300', '72152400', '72152500', '72152600', '72152700', '72153200',
  '72153900', '81101500', '81101700', '81102400', '72153700', '31162800', '30171700',
] as const
const AREA_CLASES = new Set(AREA_21.map(c => c.slice(0, 6)))

/** Segmentos que la instrucción 19 considera trabajo real de NEG. */
const SEGMENTOS_TRABAJO_REAL = ['72', '81', '30', '95', '39', '40', '73', '43'] as const
const ETIQUETA_SEGMENTO: Record<string, string> = {
  '10': 'Material vivo vegetal y animal', '11': 'Minerales, textiles y materiales no comestibles',
  '12': 'Químicos y gases', '13': 'Resinas, caucho y espumas', '20': 'Maquinaria de minería y perforación',
  '21': 'Maquinaria agrícola y forestal', '22': 'Maquinaria de construcción', '23': 'Maquinaria industrial y manufactura',
  '24': 'Manejo de materiales y transporte interno', '25': 'Vehículos', '26': 'Generación y distribución de energía (equipo)',
  '27': 'Herramientas y maquinaria general', '30': 'Componentes de estructuras y edificación', '31': 'Componentes y suministros de manufactura',
  '32': 'Componentes electrónicos', '39': 'Equipo eléctrico, iluminación', '40': 'Distribución y acondicionamiento (HVAC, fluidos)',
  '41': 'Laboratorio y medición', '42': 'Equipo médico', '43': 'Tecnología de información y telecomunicaciones',
  '45': 'Imprenta y fotografía', '46': 'Defensa y seguridad', '47': 'Limpieza', '52': 'Electrodomésticos y electrónica de consumo',
  '55': 'Publicaciones', '56': 'Muebles y mobiliario', '70': 'Agricultura y pesca (servicios)', '71': 'Minería y petróleo (servicios)',
  '72': 'Construcción, instalación y mantenimiento', '73': 'Producción industrial (servicios)', '76': 'Limpieza industrial (servicios)',
  '77': 'Medio ambiente (servicios)', '80': 'Gestión y administración (servicios)', '81': 'Ingeniería y tecnología (servicios)',
  '83': 'Servicios públicos y de utilidad', '86': 'Educación (servicios)', '92': 'Defensa y orden público', '94': 'Organizaciones',
  '95': 'Terrenos, edificaciones y estructuras',
}

const NIT_NEG = '900975870'
/** Prefijo de razón social de NEG en el dataset (sin acentos). Se empareja SOLO donde el NIT viene vacío o es el de NEG. */
const NOMBRE_NEG = 'NEG INGENIERIA'
const DESDE = '2025-12-08'
const HASTA = '2026-12-08'
const DIAS_VENTANA = 365
const CAPITAL_TRABAJO_TECHO_SOLA = 1_000_000_000
const CAPITAL_TRABAJO_ESTIRADO = 2_000_000_000
const ENDPOINT_CLASES = 'https://www.datos.gov.co/resource/f789-7hwg.json'

const hash = (s: string) => createHash('sha1').update(s, 'utf8').digest('hex').slice(0, 8)
const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)} %` : 'n/a')
const frac = (n: number, d: number) => `${n} de ${d} (${pct(n, d)})`
const cop = (n: number) => '$' + Math.round(n).toLocaleString('es-CO')
const sinV1 = (cat: string | null) => (cat ?? '').replace(/^V1\./, '')
const clase6 = (cat: string | null) => sinV1(cat).slice(0, 6)

function mediana(xs: number[]): number {
  if (!xs.length) return NaN
  const o = [...xs].sort((a, b) => a - b)
  const i = (o.length - 1) / 2
  return (o[Math.floor(i)] + o[Math.ceil(i)]) / 2
}
function contar<T>(xs: T[], k: (x: T) => string): [string, number][] {
  const m = new Map<string, number>()
  for (const x of xs) m.set(k(x), (m.get(k(x)) ?? 0) + 1)
  return [...m.entries()].sort((a, b) => b[1] - a[1])
}

/** Socrata a veces tarda más que el timeout de cabeceras: reintenta 3 veces antes de rendirse. */
async function pedirConReintento(url: string): Promise<Response> {
  let ultimo: unknown
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url)
      return new Response(await r.text(), { status: r.status })
    } catch (e) { ultimo = e }
  }
  throw ultimo
}

async function soql(where: string): Promise<FilaSecop[]> {
  const salida: FilaSecop[] = []
  const PAGINA = 25_000
  for (let offset = 0; ; offset += PAGINA) {
    const params = new URLSearchParams({
      $where: where, $order: 'id_del_proceso ASC, id_contrato ASC, fase ASC, fecha_de_publicacion_del ASC',
      $limit: String(PAGINA), $offset: String(offset),
    })
    const res = await pedirConReintento(`${ENDPOINT_SECOP}?${params.toString()}`)
    if (res.status !== 200) throw new Error(`SoQL ${res.status}: ${(await res.text()).slice(0, 400)} ${where}`)
    const lote = (await res.json()) as FilaSecop[]
    salida.push(...lote)
    if (lote.length < PAGINA) break
  }
  return salida
}

async function conteo(where: string, group?: string): Promise<[string, number][]> {
  const params = new URLSearchParams({
    $select: group ? `${group} as k,count(*) as n` : 'count(*) as n',
    $where: where, $limit: '1000',
    ...(group ? { $group: group, $order: 'n DESC' } : {}),
  })
  const res = await pedirConReintento(`${ENDPOINT_SECOP}?${params.toString()}`)
  expect(res.status).toBe(200)
  const j = (await res.json()) as { k?: string; n: string }[]
  return j.map(r => [r.k ?? 'total', Number(r.n)])
}

/** Nombres de clase: campo `nombre_clase` de SECOP I Procesos de Compra Pública (f789-7hwg). Sin nombre ahí = se dice, no se inventa. */
async function nombresClase(clases: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>()
  for (let i = 0; i < clases.length; i += 100) {
    const lote = clases.slice(i, i + 100)
    const params = new URLSearchParams({
      $select: 'id_clase,nombre_clase', $group: 'id_clase,nombre_clase',
      $where: `id_clase in(${lote.map(literalSoql).join(',')})`, $limit: '5000',
    })
    const res = await pedirConReintento(`${ENDPOINT_CLASES}?${params.toString()}`)
    if (res.status !== 200) continue
    for (const r of JSON.parse(await res.text()) as Record<string, string>[]) {
      if (!m.has(r.id_clase)) m.set(r.id_clase, r.nombre_clase)
    }
  }
  return m
}

type Grupo = 'trabajo_real' | 'a_revisar' | 'relleno'

const segmentoDe = (c6: string) => c6.slice(0, 2)
function grupoDe(c6: string): Grupo {
  if ((SEGMENTOS_TRABAJO_REAL as readonly string[]).includes(segmentoDe(c6))) return 'trabajo_real'
  // Fuera de la lista de la instrucción, pero con evidencia propia: segmento 31, clases hoy activas en SECOP,
  // o clases con adjudicación probada que el radar ya acepta. No se meten ni se sacan en silencio.
  if (segmentoDe(c6) === '31' || AREA_CLASES.has(c6) || origenCodigoNeg(`V1.${c6}00`) !== null) return 'a_revisar'
  return 'relleno'
}

interface Stat { n: number; nLex: number; persist: number; valores: number[]; sinValor: number }
const nuevo = (): Stat => ({ n: 0, nLex: 0, persist: 0, valores: [], sinValor: 0 })

describe('RUP vs radar — medición', () => {
  it('mide y imprime', async () => {
    const ahora = new Date()
    const L: string[] = []
    const p = (s = '') => { L.push(s) }
    const opciones = { terminos: TERMINOS_NEG, negativos: NEGATIVOS_NEG, vocabulario_version: VOCABULARIO_NEG_VERSION }
    const RUP = new Set(RUP_CLASES)

    p('════════ RECONCILIACIÓN CON EL RUP — MEDICIÓN ════════')
    p(`Medición:    ${ahora.toISOString()}`)
    p(`Ventana:     publicación del ${DESDE} al ${HASTA} (${DIAS_VENTANA} días)`)
    p(`Léxico:      ${VOCABULARIO_NEG_VERSION} (${TERMINOS_NEG.length} términos; negativos: ${NEGATIVOS_NEG.join(', ')})`)
    p(`Territorio:  ${DEPARTAMENTOS_INGESTA.join(' + ')}`)
    p(`Modalidades: ${MODALIDADES_INGESTA.join(' | ')}`)
    p(`Clases RUP embebidas: ${RUP_CLASES.length} (distintas: ${RUP.size})`)
    expect(RUP.size).toBe(431)
    expect(RUP_CLASES.length).toBe(431)
    expect(AREA_21.length).toBe(21)

    const base = [
      clausulaIn('departamento_entidad', DEPARTAMENTOS_INGESTA),
      `fecha_de_publicacion_del >= '${DESDE}T00:00:00'`,
      `fecha_de_publicacion_del <= '${HASTA}T23:59:59'`,
    ].join(' AND ')
    const whereVentana = `${base} AND ${clausulaIn('modalidad_de_contratacion', MODALIDADES_INGESTA)}`

    // ── Controles de acentos ────────────────────────────────────────────────
    p('\n── Controles (si alguno da 0, es la tilde) ──')
    let ctlDepto = 0
    for (const [k, n] of await conteo(base, 'departamento_entidad')) { p(`  departamento ${k}: ${n} filas`); ctlDepto += n }
    for (const d of DEPARTAMENTOS_INGESTA) {
      const [[, n]] = await conteo(`${base} AND ${clausulaIn('departamento_entidad', [d])}`)
      p(`  control departamento «${d}»: ${n} filas${n === 0 ? '   ← CERO: revisar la tilde' : ''}`)
    }
    let ctlMod = 0
    for (const m of MODALIDADES_INGESTA) {
      const [[, n]] = await conteo(`${base} AND ${clausulaIn('modalidad_de_contratacion', [m])}`)
      p(`  control modalidad «${m}»: ${n} filas${n === 0 ? '   ← CERO: revisar la tilde' : ''}`)
      ctlMod += n
    }
    const [[, totalApi]] = await conteo(whereVentana)
    p(`  suma por modalidad ${ctlMod} · conteo del conjunto ${totalApi} (deben coincidir)`)
    expect(ctlMod).toBe(totalApi)

    // ── Cosecha ─────────────────────────────────────────────────────────────
    const filas = await soql(whereVentana)
    const v = verificarCosecha(totalApi, filas.length)
    p(`Cosecha: API declara ${totalApi} · traídas ${filas.length} · ${v.completa ? 'COMPLETA' : v.senal}`)
    expect(v.completa).toBe(true)
    const rep = ingerirSecop(filas, hash, opciones)
    const todos = [...rep.registros, ...rep.registros_solo_refresco]
    const esPersist = new Set<object>(rep.registros)
    p(`Procesos distintos: ${rep.procesos_vistos} · veredictos: si ${rep.por_veredicto.si} · probable ${rep.por_veredicto.probable} · no ${rep.por_veredicto.no}`)
    p(`Procesos sin código: ${todos.filter(r => r.doc.categoria_unspsc === null).length}`)

    // Basura de precio_base (trampa 5), sobre las FILAS crudas y sobre los PROCESOS
    const crudo = filas.map(f => Number((f as Record<string, unknown>).precio_base))
    p(`precio_base crudo (filas): = 0 → ${crudo.filter(x => x === 0).length} · negativo → ${crudo.filter(x => x < 0).length} · no numérico → ${crudo.filter(x => Number.isNaN(x)).length} · > 0 → ${crudo.filter(x => x > 0).length}`)
    p(`Procesos con presupuesto utilizable (> 0): ${frac(todos.filter(r => r.doc.presupuesto_oficial > 0).length, todos.length)}; el resto NO entra en la mediana de valor`)

    // ── Estadística por clase ───────────────────────────────────────────────
    const porClase = new Map<string, Stat>()
    for (const r of todos) {
      const c = clase6(r.doc.categoria_unspsc)
      if (c.length !== 6) continue
      const s = porClase.get(c) ?? nuevo()
      s.n++
      if (r.meta.clasificacion.terminos.length > 0) s.nLex++
      if (esPersist.has(r)) s.persist++
      if (r.doc.presupuesto_oficial > 0) s.valores.push(r.doc.presupuesto_oficial); else s.sinValor++
      porClase.set(c, s)
    }
    const st = (c: string) => porClase.get(c) ?? nuevo()

    // ── Procesos que NEG ganó: por NIT y por nombre, histórico completo ─────
    p('\n── Procesos que NEG ganó (histórico completo, dataset p6dx-8zbt) ──')
    const filasNit = await soql(`nit_del_proveedor_adjudicado = ${literalSoql(NIT_NEG)}`)
    const filasNom = await soql(`upper(nombre_del_proveedor) like ${literalSoql(NOMBRE_NEG + '%')}`)
    const nitDe = (f: FilaSecop) => String((f as Record<string, unknown>).nit_del_proveedor_adjudicado ?? '').trim()
    const idDe = (f: FilaSecop) => String((f as Record<string, unknown>).id_del_proceso ?? '')
    const nomVacio = (n: string) => n === '' || /^no\s*definido$/i.test(n)
    const nomPropias = filasNom.filter(f => nitDe(f) === NIT_NEG || nomVacio(nitDe(f)))
    const nomAjenas = filasNom.filter(f => !(nitDe(f) === NIT_NEG || nomVacio(nitDe(f))))
    const idsNit = new Set(filasNit.map(idDe))
    const idsNom = new Set(nomPropias.map(idDe))
    const soloNombre = [...idsNom].filter(i => !idsNit.has(i))
    p(`Por NIT ${NIT_NEG}: ${filasNit.length} filas · ${idsNit.size} procesos`)
    p(`Por nombre (prefijo «${NOMBRE_NEG}») con NIT vacío o propio: ${nomPropias.length} filas · ${idsNom.size} procesos; de ellos NO vistos por NIT: ${soloNombre.length}`)
    p(`Descartados por tener OTRO NIT con nombre parecido: ${nomAjenas.length} filas (${[...new Set(nomAjenas.map(nitDe))].join(', ') || 'ninguno'})`)
    const filasNeg = [...filasNit, ...nomPropias.filter(f => !idsNit.has(idDe(f)))]
    const repNeg = ingerirSecop(filasNeg, hash, opciones)
    const negs = [...repNeg.registros, ...repNeg.registros_solo_refresco]
    p(`Procesos ganados (unión): ${negs.length} · con código: ${negs.filter(r => r.doc.categoria_unspsc).length}`)
    const ganoPor = new Map<string, { n: number; valores: number[] }>()
    for (const r of negs) {
      const c = clase6(r.doc.categoria_unspsc)
      if (c.length !== 6) continue
      const g = ganoPor.get(c) ?? { n: 0, valores: [] }
      g.n++
      if ((r.doc.oferta_ganador ?? 0) > 0) g.valores.push(r.doc.oferta_ganador as number)
      ganoPor.set(c, g)
    }
    p('Clases bajo las que NEG ganó: clase · procesos · ¿en el RUP? · ¿en áreas SECOP? · radar · mediana adjudicada')
    for (const [c, g] of [...ganoPor.entries()].sort((a, b) => b[1].n - a[1].n)) {
      p(`  ${c} · ${g.n} · ${RUP.has(c) ? 'sí' : 'NO'} · ${AREA_CLASES.has(c) ? 'sí' : 'no'} · ${origenCodigoNeg(`V1.${c}00`) ?? 'no'} · ${g.valores.length ? cop(mediana(g.valores)) : 'n/d'}`)
    }
    const valGan = negs.map(r => r.doc.oferta_ganador ?? 0).filter(x => x > 0)
    p(`Valor adjudicado a NEG (público, n=${valGan.length}): mediana ${cop(mediana(valGan))} · máx ${cop(Math.max(...valGan))} · sobre $1.000M: ${valGan.filter(x => x > CAPITAL_TRABAJO_TECHO_SOLA).length} · sobre $2.000M: ${valGan.filter(x => x > CAPITAL_TRABAJO_ESTIRADO).length}`)
    const ganadasFueraRup = [...ganoPor.keys()].filter(c => !RUP.has(c))
    p(`Clases ganadas que NO están en el RUP: ${ganadasFueraRup.length ? ganadasFueraRup.join(', ') : 'ninguna'}`)

    // ── Nombres de clase ────────────────────────────────────────────────────
    const nom = await nombresClase([...new Set([...RUP_CLASES, ...AREA_21.map(c => c.slice(0, 6)), ...ganoPor.keys(), ...porClase.keys()])])
    const nombre = (c: string) => nom.get(c) ?? '(sin nombre en f789-7hwg)'
    const sinNombreRup = RUP_CLASES.filter(c => !nom.has(c))
    p(`\nNombres (f789-7hwg): ${RUP_CLASES.length - sinNombreRup.length} de ${RUP_CLASES.length} clases del RUP con nombre; sin nombre: ${sinNombreRup.length}${sinNombreRup.length ? ' → ' + sinNombreRup.join(', ') : ''}`)

    // ── (A) Las 431 por grupo ───────────────────────────────────────────────
    const grupos: Record<Grupo, string[]> = { trabajo_real: [], a_revisar: [], relleno: [] }
    for (const c of RUP_CLASES) grupos[grupoDe(c)].push(c)
    p('\n── (A) Las 431 clases del RUP por grupo ──')
    for (const g of ['trabajo_real', 'a_revisar', 'relleno'] as Grupo[]) {
      const cs = grupos[g]
      p(`  ${g}: ${cs.length} clases · procesos en la ventana ${cs.reduce((a, c) => a + st(c).n, 0)} · con léxico ${cs.reduce((a, c) => a + st(c).nLex, 0)} · clases con ≥1 proceso ${cs.filter(c => st(c).n > 0).length} · NEG ganó bajo ${cs.filter(c => ganoPor.has(c)).length} clases`)
    }
    p('Por segmento (2 dígitos): segmento · grupo · clases RUP · con volumen · procesos · con léxico · NEG ganó (procesos) · en áreas SECOP · nombre del segmento')
    const segs = [...new Set(RUP_CLASES.map(segmentoDe))].sort()
    for (const s of segs) {
      const cs = RUP_CLASES.filter(c => segmentoDe(c) === s)
      const gs = [...new Set(cs.map(grupoDe))].join('+')
      p(`  ${s} · ${gs} · ${cs.length} · ${cs.filter(c => st(c).n > 0).length} · ${cs.reduce((a, c) => a + st(c).n, 0)} · ${cs.reduce((a, c) => a + st(c).nLex, 0)} · ${cs.reduce((a, c) => a + (ganoPor.get(c)?.n ?? 0), 0)} · ${cs.filter(c => AREA_CLASES.has(c)).length} · ${ETIQUETA_SEGMENTO[s] ?? '(?)'}`)
    }
    p('A REVISAR — clase · motivo · procesos · con léxico · NEG ganó · nombre')
    for (const c of grupos.a_revisar) {
      const motivo = [segmentoDe(c) === '31' ? 'segmento 31 (no listado)' : '', segmentoDe(c) !== '31' ? `segmento ${segmentoDe(c)} (no listado)` : '',
        AREA_CLASES.has(c) ? 'activa en áreas SECOP' : '', origenCodigoNeg(`V1.${c}00`) === 'clase' ? 'clase con adjudicación en el radar' : ''].filter(Boolean).join('; ')
      p(`  ${c} · ${motivo} · ${st(c).n} · ${st(c).nLex} · ${ganoPor.get(c)?.n ?? 0} · ${nombre(c)}`)
    }
    p('RELLENO EXCLUIDO — clase · procesos en la ventana · con léxico · NEG ganó · nombre (todas, para que no se esconda nada)')
    for (const c of grupos.relleno) p(`  ${c} · ${st(c).n} · ${st(c).nLex} · ${ganoPor.get(c)?.n ?? 0} · ${nombre(c)}`)

    // ── (B1) Las 21 de áreas SECOP frente al RUP: LA VERIFICACIÓN CLAVE ─────
    p('\n── (B) SENTIDO 2 · las 21 clases activas en áreas de interés frente al RUP ──')
    p('código 8d · clase · ¿en el RUP? · radar · procesos ventana · con léxico · NEG ganó · nombre')
    const noEnRup: string[] = []
    for (const c8 of AREA_21) {
      const c = c8.slice(0, 6)
      const en = RUP.has(c)
      if (!en) noEnRup.push(c8)
      p(`  ${c8} · ${c} · ${en ? 'SÍ' : '**NO**'} · ${origenCodigoNeg(`V1.${c8}`) ?? 'no'} · ${st(c).n} · ${st(c).nLex} · ${ganoPor.get(c)?.n ?? 0} · ${nombre(c)}`)
    }
    p(`RESULTADO: ${AREA_21.length - noEnRup.length} de ${AREA_21.length} están en el RUP; NO están: ${noEnRup.length ? noEnRup.join(', ') : 'ninguna'}`)

    // ── (B2) Alineación de FAMILIAS_RUP_NEG con el RUP ──────────────────────
    p('\n── (B) SENTIDO 3 · FAMILIAS_RUP_NEG y CLASES_CON_ADJUDICACION_NEG frente al RUP ──')
    const porOrigen = contar(RUP_CLASES as string[], c => origenCodigoNeg(`V1.${c}00`) ?? 'fuera')
    p(`Clases del RUP según el radar: ${porOrigen.map(([k, n]) => `${k} ${n}`).join(' · ')}  (de ${RUP_CLASES.length})`)
    const fuera = RUP_CLASES.filter(c => origenCodigoNeg(`V1.${c}00`) === null)
    const fueraTR = fuera.filter(c => grupoDe(c) === 'trabajo_real')
    p(`  fuera del radar y trabajo-real: ${fueraTR.length} clases (${contar(fueraTR, segmentoDe).map(([k, n]) => `${k}:${n}`).join(' ')}); procesos en ventana ${fueraTR.reduce((a, c) => a + st(c).n, 0)}, con léxico ${fueraTR.reduce((a, c) => a + st(c).nLex, 0)}`)
    const dentro = RUP_CLASES.filter(c => origenCodigoNeg(`V1.${c}00`) !== null)
    p(`  dentro del radar: ${dentro.length} clases: ${dentro.join(' ')}`)
    p('Familias del radar: familia · clases del RUP en esa familia · clases distintas con volumen en la ventana · de ellas NO en el RUP · procesos bajo clases NO en el RUP')
    for (const fam of ['7210', '7215', '8110']) {
      const enRup = RUP_CLASES.filter(c => c.startsWith(fam)).length
      const conVol = [...porClase.keys()].filter(c => c.startsWith(fam))
      const noRup = conVol.filter(c => !RUP.has(c))
      p(`  ${fam} · ${enRup} · ${conVol.length} · ${noRup.length} · ${noRup.reduce((a, c) => a + st(c).n, 0)} (de ${conVol.reduce((a, c) => a + st(c).n, 0)} procesos de la familia)`)
    }
    p('Clases ANCHAS (bajo las 3 familias, con volumen, NO están en el RUP): clase · procesos · persistidos · con léxico · nombre')
    for (const c of [...porClase.keys()].filter(c => origenCodigoNeg(`V1.${c}00`) === 'familia' && !RUP.has(c)).sort((a, b) => st(b).n - st(a).n)) {
      p(`  ${c} · ${st(c).n} · ${st(c).persist} · ${st(c).nLex} · ${nombre(c)}`)
    }
    const famAncha = [...porClase.keys()].filter(c => origenCodigoNeg(`V1.${c}00`) === 'familia' && !RUP.has(c))
    const famTodas = [...porClase.keys()].filter(c => origenCodigoNeg(`V1.${c}00`) === 'familia')
    p(`  → persistidos por familia: ${famTodas.reduce((a, c) => a + st(c).persist, 0)}; de ellos bajo clases fuera del RUP: ${famAncha.reduce((a, c) => a + st(c).persist, 0)}`)
    p('Las 3 clases con adjudicación (CLASES_CON_ADJUDICACION_NEG): clase · ¿en el RUP? · procesos · NEG ganó')
    for (const c of ['301717', '311628', '831018']) p(`  ${c} · ${RUP.has(c) ? 'sí' : 'NO'} · ${st(c).n} · ${ganoPor.get(c)?.n ?? 0}`)

    // ── (B3) Candidatas: RUP ∧ (trabajo-real ∪ a-revisar) ∧ no en áreas ────
    p('\n── (B) SENTIDO 1 + (C) tareas 2-3 y 5 · candidatas a añadir ──')
    const cand = RUP_CLASES.filter(c => grupoDe(c) !== 'relleno' && !AREA_CLASES.has(c))
    const tramo = (m: number) => Number.isNaN(m) ? 'N' : m <= CAPITAL_TRABAJO_TECHO_SOLA ? 'A' : m <= CAPITAL_TRABAJO_ESTIRADO ? 'B' : 'C'
    const fila = (c: string) => {
      const s = st(c), m = mediana(s.valores), sen = s.n ? s.nLex / s.n : NaN
      const marcas: string[] = []
      if (grupoDe(c) === 'a_revisar') marcas.push('fuera de la lista de la instrucción')
      if (s.n > 0 && s.n < 5) marcas.push('volumen < 5')
      if (s.n >= 5 && sen < 0.25) marcas.push('ruido (señal < 25 %)')
      if (!nom.has(c)) marcas.push('sin nombre')
      if (tramo(m) === 'C') marcas.push('mediana > $2.000M (consorcio)')
      if (s.n > 0 && s.valores.length === 0) marcas.push('sin valor utilizable')
      return { c, s, m, sen, t: tramo(m), marcas, dudoso: marcas.some(x => !x.startsWith('mediana')) }
    }
    const filasCand = cand.map(fila)
    const conVol = filasCand.filter(f => f.s.n > 0).sort((a, b) =>
      a.t.localeCompare(b.t) || b.s.nLex - a.s.nLex || b.s.n - a.s.n)
    const sinVol = filasCand.filter(f => f.s.n === 0)
    p(`Candidatas: ${cand.length} (trabajo-real ${cand.filter(c => grupoDe(c) === 'trabajo_real').length} · a revisar ${cand.filter(c => grupoDe(c) === 'a_revisar').length}); con volumen ${conVol.length}; sin ningún proceso en la ventana ${sinVol.length}`)
    p('Tramo: A = mediana ≤ $1.000M (rango donde NEG gana sola) · B = $1.000M–$2.000M · C = > $2.000M (consorcio) · N = sin valor utilizable')
    p('| # | tramo | clase | descripción | grupo | procesos | persistidos | con léxico | señal | mediana precio_base | NEG ganó | radar hoy | marcas |')
    p('|---|---|---|---|---|---|---|---|---|---|---|---|---|')
    conVol.forEach((f, i) => {
      p(`| ${i + 1} | ${f.t} | ${f.c} | ${nombre(f.c)} | ${grupoDe(f.c) === 'trabajo_real' ? 'trabajo-real ' + segmentoDe(f.c) : 'a revisar ' + segmentoDe(f.c)} | ${f.s.n} | ${f.s.persist} | ${f.s.nLex} | ${pct(f.s.nLex, f.s.n)} | ${Number.isNaN(f.m) ? 'n/d' : cop(f.m)} | ${ganoPor.get(f.c)?.n ?? 0} | ${origenCodigoNeg(`V1.${f.c}00`) ?? 'no'} | ${f.marcas.join('; ') || '—'} |`)
    })
    p('SIN VOLUMEN en la ventana (clase · segmento · nombre · NEG ganó):')
    for (const f of sinVol) p(`  ${f.c} · ${segmentoDe(f.c)} · ${nombre(f.c)} · ${ganoPor.get(f.c)?.n ?? 0} · ${grupoDe(f.c)}`)
    p(`Dudosas con volumen: ${conVol.filter(f => f.dudoso).length} de ${conVol.length}`)
    p(`Por tramo (con volumen): ${contar(conVol, f => f.t).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    p(`Por segmento (con volumen): ${contar(conVol, f => segmentoDe(f.c)).map(([k, n]) => `${k}:${n}`).join(' ')}`)
    p(`Procesos en la ventana bajo las candidatas con volumen: ${conVol.reduce((a, f) => a + f.s.n, 0)} · con léxico ${conVol.reduce((a, f) => a + f.s.nLex, 0)}`)

    // ── Referencia: las clases que YA están en áreas ────────────────────────
    p('\n── Referencia · las 21 clases ya activas, mismas columnas ──')
    p('| clase | descripción | procesos | persistidos | con léxico | señal | mediana precio_base | NEG ganó |')
    p('|---|---|---|---|---|---|---|---|')
    for (const c8 of AREA_21) {
      const c = c8.slice(0, 6), s = st(c)
      p(`| ${c8} | ${nombre(c)} | ${s.n} | ${s.persist} | ${s.nLex} | ${pct(s.nLex, s.n)} | ${s.valores.length ? cop(mediana(s.valores)) : 'n/d'} | ${ganoPor.get(c)?.n ?? 0} |`)
    }
    const enAreaTot = AREA_21.reduce((a, c8) => a + st(c8.slice(0, 6)).n, 0)
    p(`Procesos en la ventana bajo las 21 clases: ${enAreaTot} de ${rep.procesos_vistos} (${pct(enAreaTot, rep.procesos_vistos)})`)
    const rupTot = RUP_CLASES.reduce((a, c) => a + st(c).n, 0)
    const trTot = grupos.trabajo_real.reduce((a, c) => a + st(c).n, 0)
    p(`Procesos con código bajo cualquiera de las 431 clases del RUP: ${rupTot}; bajo las de trabajo-real: ${trTot}`)
    p(`Procesos con código en una clase que NO está en el RUP: ${todos.filter(r => r.doc.categoria_unspsc && !RUP.has(clase6(r.doc.categoria_unspsc))).length} de ${todos.filter(r => r.doc.categoria_unspsc).length}`)
    p('════════════════════════════════════════════════════════')
    console.log('\n' + L.join('\n') + '\n')
  }, 900_000)
})
