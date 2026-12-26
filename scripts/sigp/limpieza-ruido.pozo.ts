/**
 * LIMPIEZA DEL RUIDO DEL RADAR — la medición detrás de `docs/limpieza-ruido-radar.md`.
 *
 * SOLO LECTURA. Sale al feed público de SECOP II (datos.gov.co, p6dx-8zbt) y a
 * nada más: no usa ninguna credencial y NO lee la colección viva de Firestore.
 * Lo que solo se podría responder leyendo esa colección queda sin medir y el
 * documento lo dice.
 *
 * Tres preguntas, sobre los procesos que HOY persiste el radar (veredicto `si`
 * o `probable` según `ingerirSecop`, que es el criterio real: reimplementarlo
 * acá sería el defecto «A.2b»):
 *
 *  (1) AIRE ACONDICIONADO. ¿Por qué puerta entra, qué sale si se quita y
 *      cuánto trabajo legítimo de NEG se lleva por delante?
 *  (2) ASCENSORES / EXTINTORES. ¿Cuántos entran, cuáles serían trabajo real, y
 *      cuántos sobrevivirían a un veto con la FORMA ACTUAL de los negativos?
 *  (3) «YA NO ALCANZA». ¿Cuántos llegan con la ventana vencida (a), cuántos
 *      entran trabajables (b), cuántos tienen fecha dudosa (c)?
 *
 * ── POR QUÉ LA SIMULACIÓN DE LOS VETOS USA EL CLASIFICADOR REAL ────────────
 * Los vetos se simulan re-corriendo `ingerirSecop` con la lista de negativos
 * ampliada, y las exclusiones de clase re-corriendo `clasificarProceso` con el
 * código principal sustituido por uno fuera de familia. Así «cuántos
 * sobreviven» lo contesta el mismo código que decide en producción, no una
 * regla paralela escrita aparte que podría divergir.
 *
 * ── LA VENTANA ─────────────────────────────────────────────────────────────
 * Fija: publicación 2025-12-09 → 2026-12-09 (365 días), la de las mediciones
 * anteriores, para que los números se puedan comparar. Parámetros de siempre:
 * 4 modalidades, Bogotá + Cundinamarca, piso $20M, horas útiles/día = 4.
 *
 * ── CÓMO CORRERLO ──────────────────────────────────────────────────────────
 *   npx vitest run --config vitest.limpieza-ruido.config.ts
 * Variables opcionales: LIMPIEZA_CACHE=<ruta.json> guarda/reusa la cosecha
 * cruda (acelera las repeticiones); LIMPIEZA_SALIDA=<carpeta> vuelca los
 * listados completos (objetos sin truncar) para leerlos a mano.
 */
import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  ingerirSecop, clasificarProceso, categoriasSecundarias, digitosCategoria,
  bajoElPiso, texto, CAMPO_SECOP, PISO_PRESUPUESTO_COP,
  FAMILIAS_RUP_NEG, CLASES_CON_ADJUDICACION_NEG, CODIGOS_ACEPTADOS_NEG,
  type FilaSecop, type RegistroIngesta,
} from '../../src/utils/sigp/secopMapeo'
import {
  TERMINOS_NEG, NEGATIVOS_NEG, VOCABULARIO_NEG_VERSION, normalizarObjeto,
} from '../../src/types/sigp/vocabularioNeg'
import { porQueNoAlcanza } from '../../src/utils/sigp/bandejaLicitaciones'
import {
  ENDPOINT_SECOP, MODALIDADES_INGESTA, DEPARTAMENTOS_INGESTA, urlConteo,
  paramsIngesta, LIMITE_PAGINA, cabecerasConsulta, verificarCosecha,
} from '../../src/utils/sigp/secopConsulta'
import { isoEnBogota, sumarDias } from '../../src/utils/sigp/calendarioColombia'

const DESDE = '2025-12-09'
const HASTA = '2026-12-09'
const HORAS_UTILES_DIA = 4
const CACHE = process.env.LIMPIEZA_CACHE ?? null
const SALIDA = process.env.LIMPIEZA_SALIDA ?? null
/** Retraso supuesto entre la publicación y la ingesta del radar (docs/latencia-fuente.md: 2 días). */
const DELTA_CENTRAL = 2
const DELTAS = [0, 1, 2, 3, 5, 7]

const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16)
const lineas: string[] = []
const p = (s = '') => { lineas.push(s); console.log(s) }
const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)} %` : 'n/a')
const frac = (n: number, d: number) => `${n} de ${d} (${pct(n, d)})`
const mm = (n: number) => `$${(n / 1e6).toLocaleString('es-CO', { maximumFractionDigits: 0 })} M`

async function pedir(url: string, cab?: HeadersInit): Promise<string> {
  let ultimo: unknown
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, cab ? { headers: cab } : undefined)
      if (r.status !== 200) throw new Error(`HTTP ${r.status}`)
      return await r.text()
    } catch (e) { ultimo = e }
  }
  throw ultimo
}

async function cosechar(): Promise<FilaSecop[]> {
  if (CACHE && existsSync(CACHE)) return JSON.parse(readFileSync(CACHE, 'utf8')) as FilaSecop[]
  const cab = cabecerasConsulta(process.env.SECOP_APP_TOKEN ?? null)
  const total = Number((JSON.parse(await pedir(urlConteo({ desde: DESDE, hasta: HASTA }), cab)) as { total: string }[])[0]?.total ?? 0)
  const filas: FilaSecop[] = []
  for (let off = 0; off < total; off += LIMITE_PAGINA) {
    const pr = paramsIngesta({ desde: DESDE, hasta: HASTA, offset: off, limite: LIMITE_PAGINA })
    const lote = JSON.parse(await pedir(`${ENDPOINT_SECOP}?${pr.toString()}`, cab)) as FilaSecop[]
    if (lote.length === 0) break
    filas.push(...lote)
  }
  const v = verificarCosecha(total, filas.length)
  if (!v.completa) throw new Error(v.senal ?? 'cosecha incompleta')
  if (CACHE) writeFileSync(CACHE, JSON.stringify(filas))
  return filas
}

// ── Utilidades de lectura del objeto ────────────────────────────────────────

/** Tokens del objeto tras `normalizarObjeto` (sin tildes, mayúsculas, sin puntuación). */
const tokensDe = (objeto: string): string[] => normalizarObjeto(objeto).split(' ').filter(Boolean)

/**
 * ¿La secuencia de palabras aparece, como PALABRAS COMPLETAS y contiguas?
 * (nunca `includes` sobre el texto: una subcadena cuela falsos positivos; las
 * variantes de plural se listan expresamente.)
 */
function tieneFrase(tokens: readonly string[], frase: readonly string[]): boolean {
  for (let i = 0; i + frase.length <= tokens.length; i++) {
    if (frase.every((w, j) => tokens[i + j] === w)) return true
  }
  return false
}
const algunaFrase = (tokens: readonly string[], frases: readonly (readonly string[])[]) =>
  frases.some(f => tieneFrase(tokens, f))

/** Lectura mía (no del radar): aire acondicionado y refrigeración, en sentido amplio. */
const FRASES_AC: readonly (readonly string[])[] = [
  ['AIRE', 'ACONDICIONADO'], ['AIRES', 'ACONDICIONADOS'], ['AIRE', 'ACONDICIONADOS'],
  ['AIRES', 'ACONDICIONADO'], ['HVAC'], ['CLIMATIZACION'], ['REFRIGERACION'],
  ['CHILLER'], ['CHILLERS'], ['MINISPLIT'], ['MINI', 'SPLIT'], ['SPLIT'],
  ['CUARTO', 'FRIO'], ['CUARTOS', 'FRIOS'], ['CAMARA', 'FRIA'], ['CAMARAS', 'FRIAS'],
  ['ENFRIAMIENTO'], ['EQUIPOS', 'DE', 'FRIO'], ['CALEFACCION'],
  ['MANEJADORA', 'DE', 'AIRE'], ['MANEJADORAS', 'DE', 'AIRE'], ['UNIDADES', 'MANEJADORAS'],
  ['VENTILACION', 'MECANICA'], ['EXTRACCION', 'MECANICA'],
]
/** Solo el núcleo inequívoco de aire acondicionado (sin ventilación ni extracción). */
const FRASES_AC_ESTRICTO: readonly (readonly string[])[] = [
  ['AIRE', 'ACONDICIONADO'], ['AIRES', 'ACONDICIONADOS'], ['AIRE', 'ACONDICIONADOS'],
  ['AIRES', 'ACONDICIONADO'], ['HVAC'], ['CLIMATIZACION'], ['CHILLER'], ['CHILLERS'],
  ['MINISPLIT'], ['MINI', 'SPLIT'], ['REFRIGERACION'],
]
/** Palabras que dicen «esto es trabajo de NEG» (obra civil, eléctrica, agua, torres). Lectura mía. */
const NUCLEO: readonly string[] = [
  'PAVIMENTO', 'ALCANTARILLADO', 'ACUEDUCTO', 'PTAP', 'PTAR', 'SUBESTACION', 'SUBESTACIONES',
  'ELECTRICA', 'ELECTRICAS', 'ELECTRICO', 'ELECTRICOS', 'ELECTROMECANICO', 'ELECTROMECANICOS',
  'ILUMINACION', 'LUMINARIAS', 'TORRE', 'TORRES', 'CUBIERTA', 'CUBIERTAS', 'IMPERMEABILIZACION',
  'HIDROSANITARIAS', 'HIDROSANITARIO', 'HIDRAULICO', 'HIDRAULICAS', 'REDES', 'PLANTA', 'TRANSFORMADOR',
  'ADECUACION', 'ADECUACIONES', 'CONSTRUCCION', 'OBRA', 'OBRAS', 'LOCATIVAS', 'LOCATIVO', 'LOCATIVOS',
  'REPARACIONES', 'INFRAESTRUCTURA', 'EDIFICIO', 'EDIFICACIONES', 'SEDE', 'SEDES',
  'REFORZAMIENTO', 'PINTURA', 'PISOS', 'FACHADA', 'FACHADAS', 'CANCHA', 'CANCHAS',
]

const ASCENSOR_FRASES: readonly (readonly string[])[] = [['ASCENSOR'], ['ASCENSORES']]
const EXTINTOR_FRASES: readonly (readonly string[])[] = [['EXTINTOR'], ['EXTINTORES']]
/** Los negativos tal como podrían añadirse a `NEGATIVOS_NEG` (la coincidencia es por unigramas/bigramas). */
const NEG_ASCENSOR = ['ASCENSOR', 'ASCENSORES']
const NEG_EXTINTOR = ['EXTINTOR', 'EXTINTORES', 'RECARGA EXTINTORES']
const NEG_AC = ['AIRE ACONDICIONADO', 'AIRES ACONDICIONADOS', 'HVAC', 'CLIMATIZACION', 'REFRIGERACION', 'CHILLER', 'CHILLERS']

// ── Lectura manual (mía, 2026-12-20) ────────────────────────────────────────
// Ningún criterio automático distingue «mantenimiento de aire acondicionado» de
// «mantenimiento de planta eléctrica, UPS y aire acondicionado», así que se
// LEYERON los objetos uno por uno y estas listas guardan el resultado. Son
// juicio mío, no del radar; el documento dice cuáles son y por qué. Si cambia la
// cosecha, un id puede desaparecer: el script cuenta cuántos ya no están.
const ids = (ns: string[]) => new Set(ns.map(n => `CO1.REQ.${n}`))
/** AC mezclado con trabajo eléctrico, civil, hidráulico o de infraestructura que NEG sí hace. */
const MIXTOS_AC = ids([
  '10247038', '10302204', '10470291', '10501712', '10519724', '10474541', '10507802',
  '10539619', '10593136', '10625585', '10805362', '10846639', '10804339', '10970566',
  '11176945', '11418323', '11447832', '11251404', '11302447', '11329956', '11369581',
  '10366612', '10386548', '10265370', '10540493', '11075630', '11431075', '10526073',
  '10370757', '11130959', '10418732', '10449570', '10607475', '10520496', '11026804',
])
/** Ascensor como ítem de paso dentro de trabajo de NEG (redes, bombeo, planta eléctrica, obra). */
const MIXTOS_ASCENSOR = ids(['10294028', '10355701', '10386941', '10406802', '11320304', '10700006', '10782685', '10961830'])
/** Ascensor cuyo objeto es una OBRA (adecuación, cerramiento): dudoso, no se decide. */
const DUDOSOS_ASCENSOR = ids(['11372866', '11417785', '11478452', '11415552'])
/** Extintor/contraincendios con sistemas fijos (gabinetes, redes): dudoso. */
const DUDOSOS_EXTINTOR = ids(['10533600', '10375827'])
/**
 * Trabajo de NEG que hoy entra bajo un código de AC/ascensor/extintor SIN decir
 * esa palabra (obra o instalación mal codificada, redes contraincendio,
 * electromecánica). Es el daño colateral de un veto POR CÓDIGO.
 */
const COLATERAL_REAL = ids([
  '10455400', '10530368', '10869774',
  '9439066', '10474724', '10480828', '10606373', '10607588', '10844660', '10972794', '10874957', '10981173', '10493483',
  '10514671', '10582084',
  '10534504', '10572147', '10376977', '10480350',
  '9426982', '10458569', '10787020',
])
const CODIGOS_AC_A = ['72101511']
const CODIGOS_AC_B = ['72101511', '72151207']
const CODIGOS_AC_C = ['72101511', '72151207', '72151200', '40101701']
const CODIGOS_ASCENSOR = ['72101506', '72154010']
const CODIGOS_EXTINTOR = ['72101516']

// ── Fila enriquecida ────────────────────────────────────────────────────────
interface Fila {
  id: string
  doc: RegistroIngesta['doc']
  senal: string
  origen: string | null
  principal: string      // 8 dígitos, '' si no hay
  clase: string          // 6
  familia: string        // 4
  secundarios: string[]
  tokens: string[]
  contrato: string       // entidad|referencia cortada en el primer ' ('
  presupuesto: number
  sobrePiso: boolean
  negIgnorado: string | null
  terminos: string[]
  origenFecha: string
}

/** Recorta la referencia en el primer « (» para agrupar por contrato (las fases se acumulan entre paréntesis). */
const contratoDe = (nit: string, ref: string): string => {
  const i = ref.indexOf(' (')
  return `${nit}|${(i === -1 ? ref : ref.slice(0, i)).trim().toUpperCase()}`
}

function enriquecer(regs: RegistroIngesta[], filaPorId: Map<string, FilaSecop>): Fila[] {
  return regs.map(r => {
    const f = filaPorId.get(r.doc.id_secop)
    const principal = digitosCategoria(r.doc.categoria_unspsc ?? '')
    return {
      id: r.doc.id_secop,
      doc: r.doc,
      senal: r.meta.clasificacion.senal,
      origen: r.meta.clasificacion.origen_codigo,
      principal,
      clase: principal.slice(0, 6),
      familia: principal.slice(0, 4),
      secundarios: f ? categoriasSecundarias(f) : [],
      tokens: tokensDe(r.doc.objeto),
      contrato: contratoDe(r.doc.entidad.nit, f ? texto(f, CAMPO_SECOP.numero_proceso) : r.doc.numero_proceso),
      presupuesto: r.doc.presupuesto_oficial,
      sobrePiso: !bajoElPiso(r.doc.presupuesto_oficial),
      negIgnorado: r.meta.clasificacion.negativo_ignorado,
      terminos: r.meta.clasificacion.terminos,
      origenFecha: r.meta.origen_fecha,
    }
  })
}

const procs = (xs: Fila[]) => xs.length
const contratos = (xs: Fila[]) => new Set(xs.map(x => x.contrato)).size
const suma = (xs: Fila[]) => xs.reduce((a, x) => a + (x.presupuesto > 0 ? x.presupuesto : 0), 0)
const resumenUnidades = (xs: Fila[]) =>
  `${procs(xs)} procesos · ${contratos(xs)} contratos · ${mm(suma(xs))}`

function contar<T>(xs: T[], k: (x: T) => string): [string, number][] {
  const m = new Map<string, number>()
  for (const x of xs) m.set(k(x), (m.get(k(x)) ?? 0) + 1)
  return [...m.entries()].sort((a, b) => b[1] - a[1])
}
const aTs = (iso: string | null | undefined) => {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return { toDate: () => d, toMillis: () => d.getTime() }
}
const volcado = (nombre: string, filas: Fila[]) => {
  if (!SALIDA) return
  mkdirSync(SALIDA, { recursive: true })
  const txt = filas.map(f =>
    `${f.id}\t${f.principal || '-'}\t${f.senal}\t${f.origen ?? '-'}\t${f.doc.modalidad}\t${mm(f.presupuesto)}\t${f.sobrePiso ? 'piso-ok' : 'bajo-piso'}\t${f.doc.entidad.nombre}\t${f.doc.objeto.replace(/\s+/g, ' ')}`,
  ).join('\n')
  writeFileSync(`${SALIDA}/${nombre}.tsv`, txt, 'utf8')
}

describe('LIMPIEZA DEL RUIDO — aire acondicionado, ascensores/extintores y «ya no alcanza»', () => {
  it('mide y imprime', async () => {
    const ahora = new Date()
    const hoyBogota = isoEnBogota(ahora)
    const filas = await cosechar()

    const filaPorId = new Map<string, FilaSecop>()
    for (const f of filas) {
      const id = texto(f, CAMPO_SECOP.id_secop)
      if (id !== '' && !filaPorId.has(id)) filaPorId.set(id, f)
    }

    const rep = ingerirSecop(filas, hash)
    const todos = enriquecer(rep.registros, filaPorId)
    const radar = todos.filter(x => x.sobrePiso)

    p('════════ LIMPIEZA DEL RUIDO DEL RADAR ════════')
    p(`Medición:   ${ahora.toISOString()} (hoy Bogotá = ${hoyBogota})`)
    p(`Ventana:    publicación ${DESDE} → ${HASTA} (365 días) · léxico v${VOCABULARIO_NEG_VERSION} (${TERMINOS_NEG.length} términos, negativos hoy: ${NEGATIVOS_NEG.join(', ')})`)
    p(`Territorio: ${DEPARTAMENTOS_INGESTA.join(' + ')} · modalidades: ${MODALIDADES_INGESTA.join(' | ')}`)
    p(`Fuente:     ${ENDPOINT_SECOP} (sin credenciales; no se lee Firestore)`)
    p(`Familias:   ${FAMILIAS_RUP_NEG.join(', ')} · clases: ${CLASES_CON_ADJUDICACION_NEG.join(', ')} · códigos: ${CODIGOS_ACEPTADOS_NEG.join(', ')}`)
    p(`Cosecha:    ${filas.length} filas · ${rep.procesos_vistos} procesos`)
    p(`Persistibles (si+probable): ${todos.length} procesos · ${contratos(todos)} contratos`)
    p(`  de ellos sobre el piso de ${mm(PISO_PRESUPUESTO_COP)} (los que NACERÍAN): ${resumenUnidades(radar)}`)
    p('  por señal (persistibles): ' + contar(todos, x => x.senal).map(([k, n]) => `${k} ${n}`).join(' · '))
    expect(todos.length).toBe(rep.registros.length)

    // ═════════ (1) AIRE ACONDICIONADO ═════════════════════════════════════
    p('\n§1 AIRE ACONDICIONADO')
    const esAC = (x: Fila) => algunaFrase(x.tokens, FRASES_AC)
    const esACEstricto = (x: Fila) => algunaFrase(x.tokens, FRASES_AC_ESTRICTO)
    const acTexto = todos.filter(esAC)
    const acEstricto = todos.filter(esACEstricto)
    p(`  Objeto con lenguaje de AC/HVAC/refrigeración (amplio): ${resumenUnidades(acTexto)} (sobre piso: ${procs(acTexto.filter(x => x.sobrePiso))})`)
    p(`  Objeto con núcleo inequívoco de AC (aire acondicionado, HVAC, climatización, chiller, split, refrigeración): ${resumenUnidades(acEstricto)} (sobre piso: ${procs(acEstricto.filter(x => x.sobrePiso))})`)

    p('  (1.1) POR QUÉ PUERTA ENTRA el AC amplio:')
    for (const [k, n] of contar(acTexto, x => `${x.senal}/${x.origen ?? '-'}`)) p(`     ${k}: ${n}`)
    p('  (1.2) por CLASE de 6 dígitos del código principal (AC amplio) — con el total de la clase entre persistibles:')
    const totalClase = new Map(contar(todos, x => x.clase || 'sin_codigo'))
    for (const [k, n] of contar(acTexto, x => x.clase || 'sin_codigo').slice(0, 25)) {
      p(`     ${k}: ${n} de ${totalClase.get(k)} (${pct(n, totalClase.get(k) ?? 0)})`)
    }
    p('  (1.3) por código de 8 dígitos dentro de 721512 (todos los persistibles de esa clase):')
    const c721512 = todos.filter(x => x.clase === '721512')
    for (const [k, n] of contar(c721512, x => x.principal)) {
      const ac = c721512.filter(x => x.principal === k && esAC(x)).length
      p(`     ${k}: ${n} (con lenguaje AC: ${ac})`)
    }
    p(`  Clase 721512 (HVAC): ${resumenUnidades(c721512)} · sobre piso ${procs(c721512.filter(x => x.sobrePiso))}`)
    const c721512AC = c721512.filter(esAC)
    const c721512NoAC = c721512.filter(x => !esAC(x))
    p(`    con lenguaje AC: ${procs(c721512AC)} · sin lenguaje AC (a leer, son el posible daño colateral): ${procs(c721512NoAC)}`)
    volcado('c721512_con_AC', c721512AC)
    volcado('c721512_sin_AC', c721512NoAC)

    // ¿Qué pasaría con cada forma de veto? Siempre con el clasificador real.
    const reclasificar = (x: Fila, codigoSustituto: string | null) => {
      const f = filaPorId.get(x.id)!
      const c = clasificarProceso(
        codigoSustituto, x.doc.objeto, TERMINOS_NEG,
        { departamento: x.doc.entidad.departamento, secundarios: categoriasSecundarias(f) },
      )
      return c.veredicto !== 'no'
    }
    const FUERA = 'V1.99999999'
    p('  (1.4) FORMAS DE QUITAR EL AC y lo que cada una saca del Radar (procesos que dejarían de persistirse):')
    const quitaA = c721512.filter(x => !reclasificar(x, FUERA))
    p(`     A. excluir la CLASE 721512 por código: salen ${resumenUnidades(quitaA)}; reentran por secundario+texto ${procs(c721512) - procs(quitaA)}`)
    p(`        de los que salen, con lenguaje AC: ${procs(quitaA.filter(esAC))} · SIN lenguaje AC: ${procs(quitaA.filter(x => !esAC(x)))}`)
    volcado('A_sale_721512_sin_AC', quitaA.filter(x => !esAC(x)))
    const f7215 = todos.filter(x => x.familia === '7215')
    const quitaB = f7215.filter(x => !reclasificar(x, FUERA))
    p(`     B. excluir la FAMILIA 7215 entera: salen ${resumenUnidades(quitaB)} (la familia tiene ${procs(f7215)} persistibles)`)
    p(`        de los que salen, con lenguaje AC: ${procs(quitaB.filter(esAC))} · SIN lenguaje AC: ${procs(quitaB.filter(x => !esAC(x)))} → daño colateral ${pct(procs(quitaB.filter(x => !esAC(x))), procs(quitaB))}`)
    const regsConNeg = (neg: readonly string[]) => ingerirSecop(filas, hash, {
      terminos: TERMINOS_NEG, negativos: [...NEGATIVOS_NEG, ...neg],
    })
    const repAC = regsConNeg(NEG_AC)
    const idsAC = new Set(repAC.registros.map(r => r.doc.id_secop))
    const quitaC = todos.filter(x => !idsAC.has(x.id))
    p(`     C. añadir ${NEG_AC.join(' / ')} a NEGATIVOS_NEG (forma ACTUAL del veto): salen ${resumenUnidades(quitaC)}`)
    const acQueQuedaC = acEstricto.filter(x => idsAC.has(x.id))
    p(`        el AC inequívoco que SIGUE dentro tras C: ${procs(acQueQuedaC)} de ${procs(acEstricto)} (${pct(procs(acQueQuedaC), procs(acEstricto))}) — por señal: ${contar(acQueQuedaC, x => x.senal).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    p(`        de los que SALEN por C, con núcleo AC inequívoco: ${procs(quitaC.filter(esACEstricto))} · sin él: ${procs(quitaC.filter(x => !esACEstricto(x)))}`)
    volcado('C_sale_por_negativos_AC', quitaC)
    volcado('C_queda_AC_estricto', acQueQuedaC)
    p(`     D. veto por OBJETO sobre cualquier puerta (lenguaje AC inequívoco; requiere mecanismo nuevo): saldrían ${resumenUnidades(acEstricto)}`)
    const dMixtos = acEstricto.filter(x => x.tokens.some(t => NUCLEO.includes(t)))
    p(`        de ellos con ALGUNA palabra de oficio de NEG en el objeto (a leer uno por uno; posibles mixtos): ${procs(dMixtos)}`)
    volcado('D_AC_estricto_con_palabra_NEG', dMixtos)
    volcado('D_AC_estricto_todos', acEstricto)
    // (1.6) VETO POR CÓDIGO DE 8 DÍGITOS — el único que sí alcanza al AC que entra por familia.
    const evaluarVetoCodigo = (nombre: string, codigos: string[], objetivo: Fila[], mixtos?: Set<string>) => {
      const sale = todos.filter(x => codigos.includes(x.principal))
      const objIds = new Set(objetivo.map(x => x.id))
      const salenObj = sale.filter(x => objIds.has(x.id))
      const salenOtros = sale.filter(x => !objIds.has(x.id))
      const real = salenOtros.filter(x => COLATERAL_REAL.has(x.id))
      const mix = mixtos ? salenObj.filter(x => mixtos.has(x.id)) : []
      p(`     ${nombre} [${codigos.join(', ')}]: salen ${resumenUnidades(sale)} (sobre piso: ${procs(sale.filter(x => x.sobrePiso))})`)
      p(`        del objetivo: ${procs(salenObj)} de ${procs(objetivo)} (${pct(procs(salenObj), procs(objetivo))}) · el objetivo que NO cae por código: ${procs(objetivo) - procs(salenObj)}`)
      p(`        sin lenguaje del objetivo: ${procs(salenOtros)}, de los cuales leí como TRABAJO REAL de NEG ${procs(real)} (${resumenUnidades(real)})`)
      if (mixtos) p(`        del objetivo que caen, leídos como MIXTOS con trabajo de NEG: ${procs(mix)}`)
      volcado(`veto_codigo_${nombre.replace(/\W+/g, '_')}_sin_objetivo`, salenOtros)
      return { sale, salenObj, salenOtros, real }
    }
    p('  (1.6) VETO POR CÓDIGO de 8 dígitos (mecanismo nuevo: «el principal es X ⇒ no persiste», también por secundario):')
    evaluarVetoCodigo('AC-A', CODIGOS_AC_A, acEstricto, MIXTOS_AC)
    evaluarVetoCodigo('AC-B', CODIGOS_AC_B, acEstricto, MIXTOS_AC)
    evaluarVetoCodigo('AC-C', CODIGOS_AC_C, acEstricto, MIXTOS_AC)
    const mixAC = acEstricto.filter(x => MIXTOS_AC.has(x.id))
    p(`     Lectura manual del AC inequívoco (${procs(acEstricto)}): mixtos con trabajo de NEG ${procs(mixAC)} (${resumenUnidades(mixAC)}) · AC puro ${procs(acEstricto) - procs(mixAC)}`)
    p(`        ids de la lectura que ya no aparecen en esta cosecha: ${[...MIXTOS_AC].filter(i => !todos.some(x => x.id === i)).length}`)
    volcado('AC_mixtos_leidos', mixAC)

    p('  (1.5) AC inequívoco por FAMILIA del código principal: ' + contar(acEstricto, x => x.familia || 'sin_codigo').map(([k, n]) => `${k} ${n}`).join(' · '))
    p('        por CLASE (inequívoco): ' + contar(acEstricto, x => x.clase || 'sin_codigo').slice(0, 15).map(([k, n]) => `${k} ${n}`).join(' · '))
    p('        por CLASE (amplio, no inequívoco = ventilación/frío/calefacción incluidos): ' + contar(acTexto.filter(x => !esACEstricto(x)), x => x.clase || 'sin_codigo').slice(0, 10).map(([k, n]) => `${k} ${n}`).join(' · '))
    volcado('AC_amplio_no_estricto', acTexto.filter(x => !esACEstricto(x)))

    // ═════════ (2) ASCENSORES / EXTINTORES ════════════════════════════════
    p('\n§2 VETOS ASCENSOR / EXTINTOR')
    const asc = todos.filter(x => algunaFrase(x.tokens, ASCENSOR_FRASES))
    const ext = todos.filter(x => algunaFrase(x.tokens, EXTINTOR_FRASES))
    const ambos = asc.filter(x => ext.includes(x))
    p(`  Persistibles con ASCENSOR(ES): ${resumenUnidades(asc)} (sobre piso: ${procs(asc.filter(x => x.sobrePiso))})`)
    p(`  Persistibles con EXTINTOR(ES): ${resumenUnidades(ext)} (sobre piso: ${procs(ext.filter(x => x.sobrePiso))})`)
    p(`  En ambos: ${procs(ambos)}`)
    p('  por puerta ASCENSOR: ' + contar(asc, x => `${x.senal}/${x.origen ?? '-'}`).map(([k, n]) => `${k} ${n}`).join(' · '))
    p('  por puerta EXTINTOR: ' + contar(ext, x => `${x.senal}/${x.origen ?? '-'}`).map(([k, n]) => `${k} ${n}`).join(' · '))
    p('  por clase ASCENSOR: ' + contar(asc, x => x.clase || 'sin_codigo').map(([k, n]) => `${k} ${n}`).join(' · '))
    p('  por clase EXTINTOR: ' + contar(ext, x => x.clase || 'sin_codigo').map(([k, n]) => `${k} ${n}`).join(' · '))
    volcado('ascensor_todos', asc)
    volcado('extintor_todos', ext)

    const repAE = regsConNeg([...NEG_ASCENSOR, ...NEG_EXTINTOR])
    const idsAE = new Set(repAE.registros.map(r => r.doc.id_secop))
    const sobreviveAsc = asc.filter(x => idsAE.has(x.id))
    const sobreviveExt = ext.filter(x => idsAE.has(x.id))
    p('  SIMULACIÓN con el clasificador real: negativos actuales + ASCENSOR, ASCENSORES, EXTINTOR, EXTINTORES, RECARGA EXTINTORES')
    p(`    ASCENSOR que SIGUEN dentro: ${frac(procs(sobreviveAsc), procs(asc))} · contratos ${contratos(sobreviveAsc)} de ${contratos(asc)}`)
    p(`    EXTINTOR que SIGUEN dentro: ${frac(procs(sobreviveExt), procs(ext))} · contratos ${contratos(sobreviveExt)} de ${contratos(ext)}`)
    const negIgnoradoSim = new Map(repAE.registros.map(r => [r.doc.id_secop, r.meta.clasificacion.negativo_ignorado]))
    for (const [nom, xs] of [['ASCENSOR', sobreviveAsc], ['EXTINTOR', sobreviveExt]] as const) {
      p(`    ${nom} sobrevivientes por motivo: ` + contar(xs, x =>
        x.senal === 'codigo_en_familia' || x.senal.startsWith('codigo_en_clase')
          ? 'entran por CÓDIGO (el clasificador no consulta negativos en esa vía)'
          : negIgnoradoSim.get(x.id) ? 'entran por secundario/texto con término fuerte (la regla asimétrica ignora el negativo)'
            : 'otro: ' + x.senal).map(([k, n]) => `${k}: ${n}`).join(' · '))
    }
    volcado('ascensor_sobrevive_veto', sobreviveAsc)
    volcado('extintor_sobrevive_veto', sobreviveExt)
    const todosAE = [...new Set([...asc, ...ext])]
    const sobreAE = todosAE.filter(x => idsAE.has(x.id))
    p(`    TOTAL ascensor∪extintor: ${resumenUnidades(todosAE)} → siguen dentro ${procs(sobreAE)} (${pct(procs(sobreAE), procs(todosAE))})`)
    const inesperados = todos.filter(x => !idsAE.has(x.id) && !(
      algunaFrase(x.tokens, ASCENSOR_FRASES) || algunaFrase(x.tokens, EXTINTOR_FRASES)
      || tieneFrase(x.tokens, ['RECARGA', 'EXTINTORES']))).length
    p(`    sanidad: procesos que el veto saca SIN mencionar ascensor/extintor: ${inesperados}`)

    p('  VETO POR CÓDIGO de 8 dígitos (la única forma que alcanza lo que entra por familia):')
    evaluarVetoCodigo('ASCENSOR', CODIGOS_ASCENSOR, asc)
    evaluarVetoCodigo('EXTINTOR', CODIGOS_EXTINTOR, ext)
    const ascMix = asc.filter(x => MIXTOS_ASCENSOR.has(x.id))
    p(`    lectura manual ASCENSOR: ítem de paso dentro de trabajo de NEG ${resumenUnidades(ascMix)} · obra dudosa ${procs(asc.filter(x => DUDOSOS_ASCENSOR.has(x.id)))}`)
    p(`    lectura manual EXTINTOR: dudosos (sistemas fijos contraincendios) ${procs(ext.filter(x => DUDOSOS_EXTINTOR.has(x.id)))}; ninguno es obra de NEG`)
    volcado('ascensor_mixtos_leidos', ascMix)

    // ═════════ (3) «YA NO ALCANZA» ════════════════════════════════════════
    p('\n§3 «YA NO ALCANZA» — reconstrucción de la fecha de ingesta')
    p('  SUPUESTO: el radar ingiere por ventana sobre coalesce(publicación, recepción); un proceso entra al radar a los')
    p(`  δ días de publicarse (central δ=${DELTA_CENTRAL}: el retraso medido de la fuente, docs/latencia-fuente.md). No se conoce la fecha real de ingesta`)
    p('  de cada proceso (eso solo está en la colección viva, que no se lee). Sensibilidad a δ más abajo.')
    const COHERENTE_MAX_DIAS = 366 * 2
    type Corte = 'a_vencida' | 'a2_no_da_tiempo' | 'b_trabajable' | 'c_dudosa'
    const cortarUno = (x: Fila, delta: number): { corte: Corte; razon: string } => {
      const d = x.doc
      if (!d.cronograma.cierre) return { corte: 'c_dudosa', razon: 'sin fecha de cierre' }
      const cierreMs = Date.parse(d.cronograma.cierre)
      if (Number.isNaN(cierreMs)) return { corte: 'c_dudosa', razon: 'cierre ilegible' }
      if (x.origenFecha !== 'publicacion' || !d.cronograma.publicacion) {
        return { corte: 'c_dudosa', razon: 'sin fecha de publicación (la referencia es la recepción de ofertas; no se puede reconstruir la ingesta)' }
      }
      const pubMs = Date.parse(d.cronograma.publicacion)
      if (Number.isNaN(pubMs)) return { corte: 'c_dudosa', razon: 'publicación ilegible' }
      const pubDia = isoEnBogota(new Date(pubMs))
      const cierreDia = isoEnBogota(new Date(cierreMs))
      if (cierreDia < pubDia) return { corte: 'c_dudosa', razon: 'cierre anterior a la publicación' }
      if ((cierreMs - pubMs) / 86_400_000 > COHERENTE_MAX_DIAS) return { corte: 'c_dudosa', razon: `cierre a más de ${COHERENTE_MAX_DIAS} días de la publicación` }
      const ingesta = sumarDias(pubDia, delta)
      const l = {
        modalidad: d.modalidad, radar: d.radar, cronograma: { cierre: aTs(d.cronograma.cierre) },
      } as unknown as Parameters<typeof porQueNoAlcanza>[0]
      const r = porQueNoAlcanza(l, ingesta, HORAS_UTILES_DIA)
      if (r === null) return { corte: 'b_trabajable', razon: '' }
      return r.motivo === 'plazo_vencido'
        ? { corte: 'a_vencida', razon: '' }
        : { corte: 'a2_no_da_tiempo', razon: r.motivo }
    }
    const tabla = (xs: Fila[], delta: number) => {
      const out: Record<Corte, Fila[]> = { a_vencida: [], a2_no_da_tiempo: [], b_trabajable: [], c_dudosa: [] }
      for (const x of xs) out[cortarUno(x, delta).corte].push(x)
      return out
    }
    for (const [nombre, xs] of [['PERSISTIBLES (sin aplicar el piso)', todos], ['SOBRE EL PISO DE $20M (los que nacerían)', radar]] as const) {
      p(`\n  ── ${nombre}: ${procs(xs)} procesos ──`)
      const t = tabla(xs, DELTA_CENTRAL)
      p(`  δ=${DELTA_CENTRAL} (central):`)
      p(`    (a)  cierre YA VENCIDO al ingerirse:                 ${frac(procs(t.a_vencida), procs(xs))} · contratos ${contratos(t.a_vencida)} · ${mm(suma(t.a_vencida))}`)
      p(`    (a') cierre vigente pero NO DA TIEMPO de armarla:    ${frac(procs(t.a2_no_da_tiempo), procs(xs))} · contratos ${contratos(t.a2_no_da_tiempo)} · ${mm(suma(t.a2_no_da_tiempo))}`)
      p(`    (b)  ENTRAN TRABAJABLES:                             ${frac(procs(t.b_trabajable), procs(xs))} · contratos ${contratos(t.b_trabajable)} · ${mm(suma(t.b_trabajable))}`)
      p(`    (c)  FECHA DUDOSA:                                   ${frac(procs(t.c_dudosa), procs(xs))} · contratos ${contratos(t.c_dudosa)}`)
      p('         razones de (c): ' + contar(t.c_dudosa, x => cortarUno(x, DELTA_CENTRAL).razon).map(([k, n]) => `${k}: ${n}`).join(' · '))
      p('    sensibilidad al supuesto δ (días entre publicación e ingesta):')
      p("      δ  |  (a) vencida | (a') no da tiempo | (b) trabajable | (c) dudosa")
      for (const dl of DELTAS) {
        const tt = tabla(xs, dl)
        p(`      ${dl}  |  ${String(procs(tt.a_vencida)).padStart(6)}      |  ${String(procs(tt.a2_no_da_tiempo)).padStart(6)}          |  ${String(procs(tt.b_trabajable)).padStart(6)}        | ${String(procs(tt.c_dudosa)).padStart(5)}`)
      }
      p("    (a)+(a') por modalidad (δ central): " + contar([...t.a_vencida, ...t.a2_no_da_tiempo], x => x.doc.modalidad).map(([k, n]) => `${k} ${n}`).join(' · '))
      p('    (b) por modalidad: ' + contar(t.b_trabajable, x => x.doc.modalidad).map(([k, n]) => `${k} ${n}`).join(' · '))
      const hoyL = (x: Fila) => {
        const d = x.doc
        const l = { modalidad: d.modalidad, radar: d.radar, cronograma: { cierre: aTs(d.cronograma.cierre) } } as unknown as Parameters<typeof porQueNoAlcanza>[0]
        return porQueNoAlcanza(l, hoyBogota, HORAS_UTILES_DIA)
      }
      const bYa = t.b_trabajable.filter(x => hoyL(x) !== null)
      p(`    (b) trabajables al entrar que HOY (${hoyBogota}) ya no alcanzan: ${frac(procs(bYa), procs(t.b_trabajable))}; siguen abiertos y trabajables: ${procs(t.b_trabajable) - procs(bYa)}`)
      const dias = t.b_trabajable.map(x => {
        const d = x.doc
        const pubDia = isoEnBogota(new Date(d.cronograma.publicacion as string))
        const cierreDia = isoEnBogota(new Date(d.cronograma.cierre as string))
        return Math.round((Date.parse(cierreDia) - Date.parse(sumarDias(pubDia, DELTA_CENTRAL))) / 86_400_000)
      }).sort((a, b) => a - b)
      if (dias.length) p(`    (b) días calendario entre ingesta y cierre: p25 ${dias[Math.floor(dias.length * 0.25)]} · mediana ${dias[Math.floor(dias.length / 2)]} · p75 ${dias[Math.floor(dias.length * 0.75)]}`)
    }
    const tRadar = tabla(radar, DELTA_CENTRAL)
    const noAlcanza = [...tRadar.a_vencida, ...tRadar.a2_no_da_tiempo]
    const ruido = new Set([...acEstricto, ...asc, ...ext].map(x => x.id))
    p(`\n  Traslape: de los ${procs(noAlcanza)} que no alcanzan al entrar (sobre piso), ${procs(noAlcanza.filter(x => ruido.has(x.id)))} son además AC inequívoco/ascensor/extintor.`)
    p('════════════════════════════════════════════')

    if (SALIDA) {
      mkdirSync(SALIDA, { recursive: true })
      writeFileSync(`${SALIDA}/informe.txt`, lineas.join('\n'), 'utf8')
      volcado('persistibles_todos', todos)
    }
  }, 900_000)
})
