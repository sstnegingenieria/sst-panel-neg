/**
 * RESCATE TELECOM/ALTURAS SIN CÓDIGO — medición de solo lectura.
 * Informe: `docs/rescate-telecom-sin-codigo-medicion.md`.
 *
 * PREGUNTA. Hoy el texto solo rescata un proceso si además hay un código de NEG
 * declarado como secundario (o si el proceso no tiene código y coincide el
 * léxico ancho). ¿Qué pasaría si el léxico telecom/alturas —solo ese, nunca el
 * ancho— pudiera rescatar SIN código, al cajón `probable`?
 *
 * NO CAMBIA NADA. Cada fila pasa por `ingerirSecop()` (el criterio real); lo
 * único hipotético es el filtro que se aplica DESPUÉS sobre los que dieron `no`.
 *
 *   npx vitest run --config vitest.rescate-telecom.config.ts
 *
 * Variable opcional RESCATE_SALIDA = carpeta donde volcar informe y JSON.
 */
import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import {
  ingerirSecop, bajoElPiso, PISO_PRESUPUESTO_COP, CAMPO_SECOP, categoriasSecundarias,
  origenCodigoPorDigitos, digitosCategoria, sePersiste, type FilaSecop,
} from '../../src/utils/sigp/secopMapeo'
import {
  TERMINOS_NEG, NEGATIVOS_NEG, VOCABULARIO_NEG_VERSION, TERMINOS_TELECOM_ALTURAS,
  coincideVocabulario, coincideTelecomAlturas,
} from '../../src/types/sigp/vocabularioNeg'
import {
  ENDPOINT_SECOP, MODALIDADES_INGESTA, DEPARTAMENTOS_INGESTA, clausulaIn, EXPR_FECHA_VENTANA,
} from '../../src/utils/sigp/secopConsulta'

const DIAS_VENTANA = 365
const PAGINA = 10_000
/** Ventana de la medición anterior (lever por entidad), solo para reconciliar. */
const PREVIA = { desde: '2025-12-20', hasta: '2026-12-20T23:59:59' }

type Lectura = 'senal' | 'dudoso' | 'ruido'

/**
 * LECTURA MANUAL de los objetos, contrato por contrato (`NIT|referencia`).
 * Es un JUICIO, no un criterio del radar: vive aquí para que el reparto del
 * informe se pueda revisar y discutir fila por fila. Un contrato que no esté en
 * la tabla sale como SIN LEER (el dataset cambia a diario).
 */
const LECTURA: Record<string, [Lectura, string]> = {
  '899999059|26001159 H3 DE 2026': ['senal', 'Aerocivil: torre autosoportada de 35 m'],
  '899999059|26001246 H2': ['senal', 'Aerocivil: puesta a tierra y SIPRA, regional Noroccidente'],
  '899999059|26001246 H2A': ['senal', 'Aerocivil: misma contratación, sufijo H2A'],
  '899999059|26001384 H3 DE 2026': ['senal', 'Aerocivil: mantenimiento de torres autosoportadas y estructuras metálicas'],
  '899999059|26001439 H3': ['senal', 'Aerocivil: energía, protección y puesta a tierra'],
  '899999118|MC 018-2026': ['senal', 'certificación de puntos de anclaje y líneas de vida'],
  '899999102|083-00-B-COFAC-BACOF-2026': ['senal', 'obra eléctrica de base aérea (transformadores, pararrayos, tableros): eléctrica general, no telecom'],
  '800154275|FONDIGER-SA-MC-003-2026': ['senal', 'torres de telecomunicaciones con líneas de vida'],
  '860030197|JBB-SA-MC-003-2026': ['senal', 'instalación y certificación de línea de vida'],
  '830034348|MC-SMC-0030-2026': ['senal', 'anclajes y líneas de vida para trabajo en alturas'],
  '900457470|055-COGAM-2026': ['dudoso', 'red de datos y cableado estructurado de un edificio: ¿telecom de NEG o TI?'],
  '830027904|343-GINREDCE-2026': ['dudoso', 'infraestructura TI, cableado y eléctrica, $1.298 M: mezcla y tamaño'],
  '800230729|195 COGFM DIADF-2026': ['dudoso', 'lotes mezclados: equipo para UPS y mantenimiento de cableado estructurado'],
  '899999114|STD-MC-CV-006-2026': ['dudoso', 'EPP y rescate para alturas en torres: se compra equipo, no el trabajo'],
  '800022791|MC-008-2026': ['ruido', 'compra de antena Starlink con plan'],
  '890981106|MC-SUM-025-2026': ['ruido', 'suministro de antenas satelitales'],
  '830039207|MC-154-CENACAVIACION2026': ['ruido', 'conos de viento; el mástil es el soporte del cono'],
  '900332546|SAMC-090-CENACTELEMATICA-2026': ['ruido', 'servicio satelital y antenas'],
  '900332546|SAMC-133-CENACTELEMATICA-2026': ['ruido', 'recargas de teléfonos satelitales'],
  '800230729|281 COGFM DIADF 2026': ['ruido', 'antenas satelitales con conectividad'],
  '832001640|MC-015-2026': ['ruido', 'elementos tecnológicos de oficina'],
  '899999027|IPMC-008-2026': ['ruido', 'suscripciones de software; «telecomunicaciones» es el rubro presupuestal'],
  '899999027|IPMC-020-2026': ['ruido', 'certificados de firma digital; mismo rubro'],
  '830000097|PN DIPOL MIC 059-2026': ['ruido', 'compra de antenas'],
  '891800231|RE-REQ-012-2026': ['ruido', 'servicio de internet y Wi-Fi'],
  '901436775|101110': ['ruido', 'compra de radios y baterías'],
  '800150861|MIC-0047-DRNO-2026': ['ruido', 'repuestos de equipos ofimáticos'],
  '800215546|MC-05-2026': ['ruido', 'repuestos de radios'],
  '899999281|SAMC-005-2026': ['ruido', 'obra vial; «La Antena» es un sector'],
  '899999281|SAMC-009-2026': ['ruido', 'obra vial; «La Antena» es un sector'],
  '890981554|CMC SSG 048 2026': ['ruido', 'suministro de antenas e internet'],
  '899999061|SDH-SAMC-0003-2026': ['ruido', 'sistema RFID: las antenas son de lectura de etiquetas'],
  '899999034|MC-ANT-CTMA-0089-2026': ['ruido', 'SENA: materiales de formación; «telecomunicaciones» nombra el centro o el área'],
  '899999034|MC-BYC-CGAFE-026-2026': ['ruido', 'SENA: equipos de laboratorio; «telecomunicaciones» nombra el centro o el área'],
  '899999034|MC-BYC-CGAFE-028-2026': ['ruido', 'SENA: equipos de laboratorio; «telecomunicaciones» nombra el centro o el área'],
  '899999034|MC-DC-CEET-009-2026': ['ruido', 'SENA: materiales de formación; «telecomunicaciones» nombra el centro o el área'],
  '899999034|MC-DC-CEET-024-2026': ['ruido', 'SENA: materiales de formación; «telecomunicaciones» nombra el centro o el área'],
  '899999034|MC-DC-CEET-038-2026': ['ruido', 'SENA: bonos de alimentación; «telecomunicaciones» nombra el centro o el área'],
  '899999034|MC-DC-CEET-040-2026': ['ruido', 'SENA: materiales de formación; «telecomunicaciones» nombra el centro o el área'],
  '899999034|MC-DC-CEET-052-2026': ['ruido', 'SENA: televisores; «telecomunicaciones» nombra el centro o el área'],
  '899999034|MC-DC-CEET-053-2026': ['ruido', 'SENA: herramientas y materiales; «telecomunicaciones» nombra el centro o el área'],
  '899999034|MC-DC-CEET-063-2026': ['ruido', 'SENA: mantenimiento de vehículos; «telecomunicaciones» nombra el centro o el área'],
  '899999034|MC-DC-CEET-077-2026': ['ruido', 'SENA: mantenimiento de vehículos; «telecomunicaciones» nombra el centro o el área'],
  '899999034|MC-DC-CEET-080-2026': ['ruido', 'SENA: mantenimiento de vehículos; «telecomunicaciones» nombra el centro o el área'],
  '899999034|MC-DC-CEET-071-2026': ['ruido', 'SENA: mantenimiento de equipos de aula; «telecomunicaciones» nombra el centro o el área'],
}

const hash = (s: string) => createHash('sha1').update(s, 'utf8').digest('hex').slice(0, 8)
const cop = (n: number) => '$' + Math.round(n).toLocaleString('es-CO')

function contar(xs: string[]): [string, number][] {
  const m = new Map<string, number>()
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1)
  return [...m.entries()].sort((a, b) => b[1] - a[1])
}

async function pedirConReintento(url: string): Promise<Response> {
  let ultimo: unknown
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url)
      return new Response(await r.text(), { status: r.status })
    } catch (e) { ultimo = e }
  }
  throw ultimo
}

async function conteoTotal(where: string): Promise<number> {
  const params = new URLSearchParams({ $select: 'count(*) as n', $where: where })
  const res = await pedirConReintento(`${ENDPOINT_SECOP}?${params.toString()}`)
  expect(res.status).toBe(200)
  return Number(((await res.json()) as { n: string }[])[0].n)
}

/** Cosecha paginada; afirma que se trajo TODO lo que dice count(*). */
async function traer(where: string): Promise<FilaSecop[]> {
  const salida: FilaSecop[] = []
  for (let offset = 0; ; offset += PAGINA) {
    // `:id` desempata: un proceso ocupa varias filas y sin él la paginación no es estable.
    const params = new URLSearchParams({
      $where: where, $order: 'id_del_proceso ASC, :id ASC', $limit: String(PAGINA), $offset: String(offset),
    })
    const res = await pedirConReintento(`${ENDPOINT_SECOP}?${params.toString()}`)
    if (res.status !== 200) throw new Error(`SoQL ${res.status}: ${(await res.text()).slice(0, 400)} ${where}`)
    const lote = (await res.json()) as FilaSecop[]
    salida.push(...lote)
    if (lote.length < PAGINA) break
  }
  expect(salida.length, `cosecha truncada: ${where}`).toBe(await conteoTotal(where))
  return salida
}

interface Proc {
  id: string
  /** Referencia cortada en el primer « (»: sin sufijos de fase. */
  ref: string
  entidad: string
  nit: string
  fecha: string
  presupuesto: number
  objeto: string
  principal: string | null
  secundarios: string[]
  senal: string
  veredicto: string
  cierre: string | null
  tel: string[]
  neg: string[]
  negBloqueo: string | null
}

const contrato = (p: Proc) => `${p.nit || p.entidad}|${p.ref}`
const nContratos = (S: Proc[]) => new Set(S.map(contrato)).size
/** Por contrato, el MÁXIMO entre fases: cada fase repite el valor. */
function pesos(S: Proc[]): number {
  const m = new Map<string, number>()
  for (const p of S) m.set(contrato(p), Math.max(m.get(contrato(p)) ?? 0, p.presupuesto))
  return [...m.values()].reduce((a, b) => a + b, 0)
}
const tam = (S: Proc[]) => `${S.length} procesos · ${nContratos(S)} contratos · ${cop(pesos(S))}`

function procesar(filas: FilaSecop[]): Proc[] {
  const rep = ingerirSecop(filas, hash, {
    terminos: TERMINOS_NEG, negativos: NEGATIVOS_NEG, vocabulario_version: VOCABULARIO_NEG_VERSION,
  })
  const crudo = new Map<string, FilaSecop>()
  for (const f of filas) {
    const id = String(f.id_del_proceso ?? '').trim()
    if (id && !crudo.has(id)) crudo.set(id, f)
  }
  const salida: Proc[] = []
  for (const r of [...rep.registros, ...rep.registros_solo_refresco]) {
    const f = crudo.get(r.doc.id_secop)
    if (!f) continue
    const c = r.meta.clasificacion
    // Las funciones reales, sobre el MISMO campo que lee el clasificador (`doc.objeto`).
    const v = coincideVocabulario(r.doc.objeto, TERMINOS_NEG, NEGATIVOS_NEG)
    salida.push({
      id: r.doc.id_secop,
      ref: String(f[CAMPO_SECOP.numero_proceso] ?? '').split(' (')[0].trim(),
      entidad: r.doc.entidad.nombre, nit: r.doc.entidad.nit,
      fecha: String(f.fecha_de_publicacion_del ?? f.fecha_de_recepcion_de ?? ''),
      presupuesto: r.doc.presupuesto_oficial, objeto: r.doc.objeto,
      principal: r.doc.categoria_unspsc, secundarios: categoriasSecundarias(f),
      senal: c.senal_previa ?? c.senal, veredicto: c.veredicto, cierre: r.doc.cronograma.cierre,
      tel: coincideTelecomAlturas(r.doc.objeto).terminos,
      neg: v.coincide ? v.terminos : [], negBloqueo: v.bloqueado_por,
    })
  }
  return salida
}

/** Hoy es `no` y no queda bajo el piso. Sin valor ENTRA, como en el radar (`bajoElPiso`). */
const descartado = (p: Proc) => p.veredicto === 'no' && !bajoElPiso(p.presupuesto)
const rescateTelecom = (p: Proc) => descartado(p) && p.tel.length > 0
/** La MISMA puerta abierta para el léxico ancho (con sus negativos, como se usa hoy). */
const rescateNeg = (p: Proc) => descartado(p) && p.neg.length > 0

const linea = (p: Proc) =>
  `${p.id} · ${p.ref} · ${p.entidad} · ${cop(p.presupuesto)} · ${p.principal ?? 'sin principal'} [${p.secundarios.join(',')}] · ${p.senal} · tel[${p.tel.join(';')}] neg[${p.neg.join(';')}]`

const ELECTRICOS = ['PARARRAYOS', 'PUESTA TIERRA']
const ALTURAS = ['LINEA VIDA', 'LINEAS VIDA']
/** Qué clase de término trajo el contrato (unión de sus fases). */
function mezcla(terminos: string[]): string {
  const g = new Set(terminos.map(t =>
    ELECTRICOS.includes(t) ? 'protección eléctrica' : ALTURAS.includes(t) ? 'alturas' : 'telecom/estructuras'))
  return [...g].sort().join(' + ')
}

describe('rescate telecom/alturas sin código — medición', () => {
  it('mide e imprime', async () => {
    const ahora = new Date()
    const desde = new Date(ahora.getTime() - DIAS_VENTANA * 86_400_000).toISOString().slice(0, 10)
    const L: string[] = []
    const p = (s = '') => { L.push(s) }

    const base = `${clausulaIn('departamento_entidad', DEPARTAMENTOS_INGESTA)} AND ${clausulaIn('modalidad_de_contratacion', MODALIDADES_INGESTA)}`
    const inicio = desde < PREVIA.desde ? desde : PREVIA.desde

    p('════ RESCATE TELECOM/ALTURAS SIN CÓDIGO ════')
    p(`Medición: ${ahora.toISOString()} · ventana: ${EXPR_FECHA_VENTANA} >= ${desde} (${DIAS_VENTANA} d)`)
    p(`Territorio: ${DEPARTAMENTOS_INGESTA.join(', ')} · piso ${cop(PISO_PRESUPUESTO_COP)}`)
    p(`Léxico telecom/alturas: ${TERMINOS_TELECOM_ALTURAS.length} términos · NEG ${VOCABULARIO_NEG_VERSION}: ${TERMINOS_NEG.length}`)
    expect(TERMINOS_TELECOM_ALTURAS.length).toBe(26)
    p(`PUESTA TIERRA en telecom: ${TERMINOS_TELECOM_ALTURAS.includes('PUESTA TIERRA')} · en NEG: ${TERMINOS_NEG.includes('PUESTA TIERRA')}`)

    p('\n── Controles (un 0 delata una tilde) ──')
    for (const m of MODALIDADES_INGESTA) {
      p(`  ${m}: ${await conteoTotal(`${clausulaIn('departamento_entidad', DEPARTAMENTOS_INGESTA)} AND ${clausulaIn('modalidad_de_contratacion', [m])} AND ${EXPR_FECHA_VENTANA} >= '${desde}'`)} filas`)
    }
    for (const d of DEPARTAMENTOS_INGESTA) {
      p(`  ${d}: ${await conteoTotal(`${clausulaIn('departamento_entidad', [d])} AND ${clausulaIn('modalidad_de_contratacion', MODALIDADES_INGESTA)} AND ${EXPR_FECHA_VENTANA} >= '${desde}'`)} filas`)
    }

    const filas = await traer(`${base} AND ${EXPR_FECHA_VENTANA} >= '${inicio}'`)
    const todos = procesar(filas)
    const U = todos.filter(x => x.fecha >= desde)
    const sinFecha = procesar(await traer(`${base} AND ${EXPR_FECHA_VENTANA} IS NULL`))
    p(`\nCosecha: ${filas.length} filas desde ${inicio} (verificada contra count(*)) · universo de la ventana: ${U.length} procesos · ${nContratos(U)} contratos`)
    p(`  veredictos: ${contar(U.map(x => x.veredicto)).map(([k, n]) => `${k} ${n}`).join(' · ')}`)

    // ── (1) El rescate acotado ──
    const R = U.filter(rescateTelecom)
    const A = R.filter(x => x.senal === 'codigo_fuera_de_familia')
    const B = R.filter(x => x.senal !== 'codigo_fuera_de_familia')
    p('\n── (1) Rescate acotado (hoy `no`, no bajo el piso, texto telecom/alturas) ──')
    p(`TOTAL: ${tam(R)}`)
    p(`  A · con código principal fuera de familia: ${tam(A)}`)
    p(`  B · sin código principal (UNSPECIFIED): ${tam(B)} · señales: ${contar(B.map(x => x.senal)).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    // Guarda: un `no` que coincide en telecom no puede tener secundario aceptado.
    const excepciones = R.filter(x => x.secundarios.some(s => origenCodigoPorDigitos(digitosCategoria(s)) !== null))
    p(`  con secundario aceptado (debe ser 0): ${excepciones.length}`)
    expect(excepciones.length).toBe(0)
    p(`  bajo el piso (quedan fuera): ${U.filter(x => x.veredicto === 'no' && x.tel.length > 0 && bajoElPiso(x.presupuesto)).length} procesos`)
    p(`  sin valor declarado (entran, como en el radar): telecom ${R.filter(x => x.presupuesto === 0).length} · léxico ancho ${U.filter(x => rescateNeg(x) && x.presupuesto === 0).length}`)
    p(`  sin ninguna fecha (fuera de la ventana por construcción) y que se rescatarían: ${tam(sinFecha.filter(rescateTelecom))}`)
    const visibles = new Set(U.filter(x => sePersiste(x.veredicto as 'si' | 'probable' | 'no')).map(contrato))
    const yaVisto = R.filter(x => visibles.has(contrato(x)))
    p(`  de contratos que el radar YA ve por otra fase: ${tam(yaVisto)} → contratos netos nuevos: ${nContratos(R) - nContratos(yaVisto)}`)
    const hoy = ahora.toISOString().slice(0, 10)
    p(`  con cierre de hoy en adelante: ${tam(R.filter(x => x.cierre !== null && x.cierre.slice(0, 10) >= hoy))}`)

    // Reparto señal / dudoso / ruido
    const lectura = (x: Proc): Lectura | 'sin leer' => LECTURA[contrato(x)]?.[0] ?? 'sin leer'
    p('\n── Reparto por lectura manual ──')
    for (const l of ['senal', 'dudoso', 'ruido', 'sin leer'] as const) {
      const S = R.filter(x => lectura(x) === l)
      p(`  ${l}: ${tam(S)}  [A ${nContratos(S.filter(x => A.includes(x)))} · B ${nContratos(S.filter(x => B.includes(x)))} contratos] · netos nuevos ${nContratos(S.filter(x => !visibles.has(contrato(x))))}`)
    }

    // ── (2) Atribución por término ──
    const porContrato = new Map<string, Proc[]>()
    for (const x of R) porContrato.set(contrato(x), [...(porContrato.get(contrato(x)) ?? []), x])
    const terminosDe = (S: Proc[]) => [...new Set(S.flatMap(x => x.tel))]
    p('\n── (2) Atribución por término: procesos · contratos · contratos SOLO por ese término · señal/dudoso/ruido ──')
    for (const t of TERMINOS_TELECOM_ALTURAS) {
      const cs = [...porContrato.values()].filter(S => terminosDe(S).includes(t))
      if (cs.length === 0) { p(`  ${t}: 0`); continue }
      const de = (l: string) => cs.filter(S => lectura(S[0]) === l).length
      p(`  ${t}: ${R.filter(x => x.tel.includes(t)).length} · ${cs.length} · ${cs.filter(S => terminosDe(S).length === 1).length} · ${de('senal')}/${de('dudoso')}/${de('ruido')}`)
    }
    p('\nPor clase de término (contratos): señal/dudoso/ruido')
    for (const [g, n] of contar([...porContrato.values()].map(S => mezcla(terminosDe(S))))) {
      const cs = [...porContrato.values()].filter(S => mezcla(terminosDe(S)) === g)
      const de = (l: string) => cs.filter(S => lectura(S[0]) === l).length
      p(`  ${g}: ${n} · ${de('senal')}/${de('dudoso')}/${de('ruido')}`)
    }
    p('\nAtribución sobre lo NETO NUEVO con lectura de señal (contratos por clase de término):')
    for (const [g, n] of contar([...porContrato.entries()].filter(([k, S]) => !visibles.has(k) && lectura(S[0]) === 'senal').map(([, S]) => mezcla(terminosDe(S))))) p(`  ${g}: ${n}`)
    p(`Feed sin código principal (UNSPECIFIED) en el universo: ${U.filter(x => x.principal === null).length} procesos; de ellos con texto telecom: ${U.filter(x => x.principal === null && x.tel.length > 0).length}`)
    p(`Rescatados con un negativo de NEG presente (la vía telecom no los aplica): ${R.filter(x => x.negBloqueo !== null).length}`)

    // ── (3) Casos con nombre ──
    p('\n── (3) Casos con nombre (sin filtrar por veredicto) ──')
    for (const ref of ['26001246 H2', '26001246 H2A', '26001491 H3']) {
      const S = todos.filter(x => x.ref === ref && /AEROCIVIL|AERONAUTICA|AERONÁUTICA/i.test(x.entidad))
      p(`\n  ${ref}: ${S.length} procesos`)
      for (const x of S) {
        p(`   · ${linea(x)} · publicado ${x.fecha.slice(0, 10)} · veredicto hoy ${x.veredicto} · ¿entra por el rescate acotado?: ${R.some(r => r.id === x.id) ? 'SÍ' : 'NO'}`)
        p(`     ${x.objeto.slice(0, 260)}`)
      }
    }

    // ── (4) Contraste con el léxico ancho ──
    p('\n── (4) La misma puerta con el léxico ancho (43) ──')
    for (const [etq, V] of [['ventana de hoy', U], ['ventana de la medición anterior (2025-12-20 → 2026-12-20)', todos.filter(x => x.fecha >= PREVIA.desde && x.fecha <= PREVIA.hasta)]] as [string, Proc[]][]) {
      const N = V.filter(rescateNeg), T = V.filter(rescateTelecom)
      const soloN = N.filter(x => x.tel.length === 0), soloT = T.filter(x => x.neg.length === 0), ambos = N.filter(x => x.tel.length > 0)
      p(`  [${etq}]`)
      p(`    léxico NEG: ${tam(N)} · solo NEG: ${tam(soloN)}`)
      p(`    telecom: ${tam(T)} · solo telecom: ${tam(soloT)} · ambos: ${tam(ambos)}`)
      p(`    telecom solo la población A (principal fuera de familia): ${tam(T.filter(x => x.senal === 'codigo_fuera_de_familia'))}`)
      p(`    NEG por señal: ${contar(N.map(x => x.senal)).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    }
    p('  términos del léxico ancho que más traen (procesos, ventana de hoy):')
    for (const [t, n] of contar(U.filter(rescateNeg).flatMap(x => x.neg)).slice(0, 10)) p(`    ${t}: ${n}`)

    // ── Listado completo para leer ──
    p('\n── Listado del rescate acotado, por contrato ──')
    for (const [k, S] of [...porContrato.entries()].sort((a, b) => a[1][0].entidad.localeCompare(b[1][0].entidad))) {
      p(`\n[${lectura(S[0])}] ${k} · ${S[0].entidad} · ${cop(Math.max(...S.map(x => x.presupuesto)))} · ${terminosDe(S).join('; ')}${visibles.has(k) ? ' · (YA visible por otra fase)' : ''}`)
      p(`   ${S.map(x => `${x.id} ${x.principal ?? 'sin principal'}`).join(' | ')}`)
      p(`   motivo: ${LECTURA[k]?.[1] ?? '-'}`)
      for (const h of U.filter(x => contrato(x) === k && x.veredicto !== 'no')) p(`   otra fase visible: ${h.id} · ${h.veredicto} · ${h.senal} · ${h.principal} [${h.secundarios.join(',')}] · ${cop(h.presupuesto)}`)
      p(`   ${S[0].objeto.slice(0, 500)}`)
    }

    const informe = L.join('\n')
    console.log(informe)
    const dir = process.env.RESCATE_SALIDA
    if (dir) {
      writeFileSync(`${dir}/rescate-informe.txt`, informe, 'utf8')
      writeFileSync(`${dir}/rescate-procesos.json`, JSON.stringify(R, null, 1), 'utf8')
      writeFileSync(`${dir}/rescate-neg.json`, JSON.stringify(U.filter(rescateNeg)), 'utf8')
    }
  })
})
