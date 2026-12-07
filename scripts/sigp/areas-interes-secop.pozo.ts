/**
 * ÁREA DE INTERÉS EN SECOP II — la medición detrás de `docs/areas-de-interes-secop.md`.
 *
 * QUÉ MIDE (todo contra datos abiertos, dataset p6dx-8zbt, sin credenciales):
 *  1. Qué códigos UNSPSC trae el radar HOY (familias + clases) frente a los 15
 *     códigos del área de interés de SECOP, y qué clases de las familias del
 *     radar quedan sin cubrir por esa lista.
 *  2. Qué procesos del territorio coinciden con el léxico de NEG pero caen
 *     por `codigo_fuera_de_familia` (incluye el corte por SENA).
 *  3. Cuántos procesos del territorio y del léxico superan el tope de
 *     $600.000.000 del perfil (y cuántos quedan bajo el piso de $20.000.000).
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
 *   npx vitest run --config vitest.areas-interes.config.ts
 *
 * ⚠ TRAMPA DE ACENTOS (SoQL): un literal con tilde que se arma mal devuelve 0
 * filas SIN error. Los literales de abajo usan escapes \u y la medición
 * imprime conteos de control por modalidad y por departamento; si alguno da
 * 0, es la tilde y no la realidad.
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
} from '../../src/utils/sigp/secopConsulta'

/** Los 15 códigos del área de interés "mantenimiento" (ref 721015), leídos en el portal el 2026-12-07. */
const AREA_SECOP = [
  '72101500', '72102900', '72103300', '72151400', '72151500', '72151900', '72152000',
  '72152200', '72152300', '72152400', '72152500', '72152600', '72152700', '72153200', '72153900',
] as const
const AREA_CLASES = new Set(AREA_SECOP.map(c => c.slice(0, 6)))
const AREA_EXACTOS = new Set<string>(AREA_SECOP)

const TOPE_PERFIL = 600_000_000
const PISO_PERFIL = 20_000_000
const NIT_NEG = '900975870'
const NIT_SENA = '899999034'
const DIAS_VENTANA = 365
const LICITACIONES = ['Licitación pública', 'Licitación pública Obra Publica'] as const
/** Nombres de clase y familia UNSPSC: SECOP I Procesos de Compra Pública (f789-7hwg). Nombres de producto: PAA SECOP I (6jra-9p2v). */
const ENDPOINT_CLASES = 'https://www.datos.gov.co/resource/f789-7hwg.json'
const ENDPOINT_PAA = 'https://www.datos.gov.co/resource/6jra-9p2v.json'

const hash = (s: string) => createHash('sha1').update(s, 'utf8').digest('hex').slice(0, 8)
const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)} %` : 'n/a')
const frac = (n: number, d: number) => `${n} de ${d} (${pct(n, d)})`
const cop = (n: number) => '$' + Math.round(n).toLocaleString('es-CO')

function cuantil(o: number[], p: number): number {
  if (!o.length) return NaN
  const i = (o.length - 1) * p
  const lo = Math.floor(i), hi = Math.ceil(i)
  return o[lo] + (o[hi] - o[lo]) * (i - lo)
}
const dist = (xs: number[]) => {
  const o = [...xs].sort((a, b) => a - b)
  return `mín ${cop(o[0])} · mediana ${cop(cuantil(o, 0.5))} · máx ${cop(o[o.length - 1])} (n=${o.length})`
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
      // Se lee el cuerpo DENTRO del reintento: un ECONNRESET a mitad de la descarga también cuenta.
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
      $where: where, $order: 'id_del_proceso ASC', $limit: String(PAGINA), $offset: String(offset),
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

/** Nombres UNSPSC desde datos abiertos (ver constantes). */
async function nombres(codigos: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>()
  const c6 = [...new Set(codigos.map(c => c.slice(0, 6)))]
  const c4 = [...new Set(codigos.map(c => c.slice(0, 4)))]
  const pedir = async (endpoint: string, campoCod: string, campoNom: string, lista: string[]) => {
    if (!lista.length) return
    const params = new URLSearchParams({
      $select: `${campoCod},${campoNom}`, $group: `${campoCod},${campoNom}`,
      $where: `${campoCod} in(${lista.map(literalSoql).join(',')})`, $limit: '5000',
    })
    const res = await fetch(`${endpoint}?${params.toString()}`)
    if (res.status !== 200) return
    for (const r of (await res.json()) as Record<string, string>[]) {
      if (!m.has(r[campoCod])) m.set(r[campoCod], r[campoNom])
    }
  }
  await pedir(ENDPOINT_CLASES, 'id_clase', 'nombre_clase', c6)
  await pedir(ENDPOINT_CLASES, 'id_familia', 'nombre_familia', c4)
  await pedir(ENDPOINT_PAA, 'unspsc_codigo_producto', 'unspsc_nombre_producto', codigos.filter(c => c.length === 8))
  return m
}

const sinV1 = (cat: string | null) => (cat ?? '').replace(/^V1\./, '')

describe('área de interés SECOP — medición', () => {
  it('mide y imprime', async () => {
    const ahora = new Date()
    const desde = new Date(ahora.getTime() - DIAS_VENTANA * 86_400_000).toISOString().slice(0, 10)
    const L: string[] = []
    const p = (s = '') => { L.push(s) }
    const opciones = { terminos: TERMINOS_NEG, negativos: NEGATIVOS_NEG, vocabulario_version: VOCABULARIO_NEG_VERSION }

    p('════════ ÁREA DE INTERÉS SECOP — MEDICIÓN ════════')
    p(`Medición:    ${ahora.toISOString()}`)
    p(`Ventana:     publicación >= ${desde} (${DIAS_VENTANA} días)`)
    p(`Léxico:      v${VOCABULARIO_NEG_VERSION} (${TERMINOS_NEG.length} términos; negativos: ${NEGATIVOS_NEG.join(', ')})`)
    p(`Territorio:  ${DEPARTAMENTOS_INGESTA.join(' + ')}`)
    p(`Modalidades: ${MODALIDADES_INGESTA.join(' | ')}`)

    const base = [
      clausulaIn('departamento_entidad', DEPARTAMENTOS_INGESTA),
      `fecha_de_publicacion_del >= '${desde}T00:00:00'`,
    ].join(' AND ')

    // ── Controles de acentos ────────────────────────────────────────────────
    p('\n── Controles (si alguno da 0, es la tilde) ──')
    for (const [k, n] of await conteo(base, 'departamento_entidad')) p(`  departamento ${k}: ${n} filas`)
    for (const [k, n] of await conteo(`${base} AND ${clausulaIn('modalidad_de_contratacion', MODALIDADES_INGESTA)}`, 'modalidad_de_contratacion')) {
      p(`  modalidad ${k}: ${n} filas`)
    }

    // ── Universo del radar ──────────────────────────────────────────────────
    const filas = await soql(`${base} AND ${clausulaIn('modalidad_de_contratacion', MODALIDADES_INGESTA)}`)
    expect(filas.length).toBeGreaterThan(0)
    const rep = ingerirSecop(filas, hash, opciones)
    const todos = [...rep.registros, ...rep.registros_solo_refresco]
    const persist = rep.registros
    p(`\n── Universo del radar (4 modalidades, territorio, ${DIAS_VENTANA} días) ──`)
    p(`Filas traídas: ${filas.length} · procesos distintos: ${rep.procesos_vistos}`)
    p(`Veredictos (sobre ${rep.procesos_vistos}): si ${rep.por_veredicto.si} · probable ${rep.por_veredicto.probable} · no ${rep.por_veredicto.no}`)
    for (const [k, n] of Object.entries(rep.por_senal)) p(`  señal ${k}: ${frac(n, rep.procesos_vistos)}`)

    // ── (1) Cobertura de los 15 códigos sobre lo que el radar acepta ────────
    const porCodigo = persist.filter(r => r.doc.categoria_unspsc !== null)
    const sinCodigo = persist.length - porCodigo.length
    p('\n── (1) Persistibles con código frente a los 15 códigos del área de interés ──')
    p(`Persistibles: ${persist.length} de ${rep.procesos_vistos}; con código ${porCodigo.length}; sin código (entran por texto) ${sinCodigo}`)
    const exacto = porCodigo.filter(r => AREA_EXACTOS.has(sinV1(r.doc.categoria_unspsc)))
    const porClase = porCodigo.filter(r => AREA_CLASES.has(sinV1(r.doc.categoria_unspsc).slice(0, 6)))
    p(`  cubiertos por código EXACTO de 8 dígitos: ${frac(exacto.length, porCodigo.length)}`)
    p(`  cubiertos si SECOP empareja por CLASE (6 dígitos): ${frac(porClase.length, porCodigo.length)}`)
    p(`  entran por familia del RUP: ${porCodigo.filter(r => origenCodigoNeg(r.doc.categoria_unspsc) === 'familia').length} · por clase adjudicada: ${porCodigo.filter(r => origenCodigoNeg(r.doc.categoria_unspsc) === 'clase').length}`)

    const porClase6 = contar(porCodigo, r => sinV1(r.doc.categoria_unspsc).slice(0, 6))
    const porCod8 = contar(porCodigo, r => sinV1(r.doc.categoria_unspsc))
    const conTexto = (r: (typeof persist)[number]) => r.meta.clasificacion.terminos.length > 0
    const textoPorClase = new Map<string, number>()
    for (const r of porCodigo) if (conTexto(r)) {
      const k = sinV1(r.doc.categoria_unspsc).slice(0, 6)
      textoPorClase.set(k, (textoPorClase.get(k) ?? 0) + 1)
    }
    const todosCodigos = [
      ...porClase6.map(([k]) => k), ...porCod8.map(([k]) => k), ...AREA_SECOP,
    ]

    // ── (2) Fuera de familia con texto coincidente ──────────────────────────
    const fuera = todos.filter(r => r.meta.clasificacion.senal === 'codigo_fuera_de_familia')
    const fueraTexto = fuera.filter(r => r.meta.clasificacion.descartado_con_texto_coincidente)
    p('\n── (2) Código fuera de familia CON texto coincidente (los que se escapan) ──')
    p(`codigo_fuera_de_familia: ${frac(fuera.length, rep.procesos_vistos)} · con texto del léxico: ${frac(fueraTexto.length, fuera.length)}`)
    const fueraPorFam = contar(fueraTexto, r => sinV1(r.doc.categoria_unspsc).slice(0, 4))
    const fueraPorClase = contar(fueraTexto, r => sinV1(r.doc.categoria_unspsc).slice(0, 6))
    p('Por familia (4 dígitos):')
    for (const [k, n] of fueraPorFam.slice(0, 25)) p(`  ${k}: ${n}`)
    p('Por clase (6 dígitos), top 40:')
    for (const [k, n] of fueraPorClase.slice(0, 40)) p(`  ${k}: ${n}`)
    const cand = ['7214', '7315', '9510', '9512', '9513', '8111', '8112', '8115', '8116', '8113', '8114']
    p('Familias de interés (con texto / sin texto / total fuera de familia):')
    for (const f of cand) {
      const t = fuera.filter(r => sinV1(r.doc.categoria_unspsc).startsWith(f))
      p(`  ${f}: con texto ${t.filter(r => r.meta.clasificacion.descartado_con_texto_coincidente).length} de ${t.length}`)
    }
    p('Clases candidatas fuera de familia: total · con texto del léxico · mediana de valor de los con texto · con texto sobre $600M')
    const FAM_CAND = ['7211', '7212', '7213', '7214', '7315', '7017', '9511', '9512', '9513']
    const fueraCand = fuera.filter(r => FAM_CAND.some(f => sinV1(r.doc.categoria_unspsc).startsWith(f)))
    for (const [k, tot] of contar(fueraCand, r => sinV1(r.doc.categoria_unspsc).slice(0, 6))) {
      const t = fuera.filter(r => sinV1(r.doc.categoria_unspsc).startsWith(k) && r.meta.clasificacion.descartado_con_texto_coincidente)
      const v = t.map(r => r.doc.presupuesto_oficial).filter(x => x > 0).sort((a, b) => a - b)
      p(`  ${k} · ${tot} · ${t.length} · ${v.length ? cop(cuantil(v, 0.5)) : 'n/a'} · ${v.filter(x => x > TOPE_PERFIL).length}`)
    }

    // ── Escapados del SENA: todo el histórico (no solo la ventana) ──────────
    p('\n── Escapados de la entidad SENA — TODO el histórico, territorio, 4 modalidades ──')
    const whereSena = [
      clausulaIn('departamento_entidad', DEPARTAMENTOS_INGESTA),
      clausulaIn('modalidad_de_contratacion', MODALIDADES_INGESTA),
      `nit_entidad = '${NIT_SENA}'`,
    ].join(' AND ')
    const filasSena = await soql(whereSena)
    const repSena = ingerirSecop(filasSena, hash, opciones)
    const todosSena = [...repSena.registros, ...repSena.registros_solo_refresco]
    p(`Filas: ${filasSena.length} · procesos distintos: ${repSena.procesos_vistos}`)
    for (const [k, n] of Object.entries(repSena.por_senal)) p(`  señal ${k}: ${frac(n, repSena.procesos_vistos)}`)
    const escSena = todosSena.filter(r => r.meta.clasificacion.senal === 'codigo_fuera_de_familia' && r.meta.clasificacion.descartado_con_texto_coincidente)
    p(`Escapados SENA (fuera de familia + texto coincide): ${frac(escSena.length, repSena.procesos_vistos)}`)
    p('Escapados SENA por familia: ' + contar(escSena, r => sinV1(r.doc.categoria_unspsc).slice(0, 4)).slice(0, 15).map(([k, n]) => `${k} ${n}`).join(' · '))
    const escSenaVentana = escSena.filter(r => (r.doc.cronograma.publicacion ?? '') >= desde)
    p(`Escapados SENA publicados en la ventana: ${frac(escSenaVentana.length, escSena.length)}`)
    for (const r of escSena.filter(r => /^(7212|7214|7315|7017|95)/.test(sinV1(r.doc.categoria_unspsc)))) {
      p(`  · ${r.doc.id_secop} · ${r.doc.numero_proceso} · ${r.doc.categoria_unspsc} · ${r.doc.modalidad} · ${cop(r.doc.presupuesto_oficial)} · pub ${r.doc.cronograma.publicacion?.slice(0, 10)} · ${r.doc.entidad.departamento} · términos [${r.meta.clasificacion.terminos.join('; ')}] · ${r.doc.objeto.slice(0, 140)}`)
    }
    p('Escapados de la ventana, de TODAS las entidades, con nombre de entidad:')
    for (const [k, n] of contar(fueraTexto, r => r.doc.entidad.nombre).slice(0, 15)) p(`  ${k}: ${n}`)

    // ── (3) Tope de $600M ───────────────────────────────────────────────────
    p('\n── (3) Tope de $600.000.000 (y piso de $20.000.000) sobre territorio + léxico ──')
    const conValor = persist.filter(r => r.doc.presupuesto_oficial > 0)
    const sinValor = persist.length - conValor.length
    const sobre = conValor.filter(r => r.doc.presupuesto_oficial > TOPE_PERFIL)
    const bajo = conValor.filter(r => r.doc.presupuesto_oficial < PISO_PERFIL)
    p(`[radar, 4 modalidades] persistibles ${persist.length}; con presupuesto > 0: ${conValor.length}; sin presupuesto utilizable: ${sinValor}`)
    p(`  valor (persistibles con presupuesto): ${dist(conValor.map(r => r.doc.presupuesto_oficial))}`)
    p(`  por ENCIMA de $600M: ${frac(sobre.length, conValor.length)}`)
    p(`  por DEBAJO de $20M: ${frac(bajo.length, conValor.length)}`)
    if (sobre.length) p(`  valores de los que superan el tope: ${dist(sobre.map(r => r.doc.presupuesto_oficial))}`)
    for (const [a, b] of [[600e6, 1e9], [1e9, 2e9], [2e9, 5e9], [5e9, Infinity]]) {
      p(`    entre ${cop(a)} y ${b === Infinity ? 'sin techo' : cop(b)}: ${frac(sobre.filter(r => r.doc.presupuesto_oficial > a && r.doc.presupuesto_oficial <= b).length, sobre.length)}`)
    }
    p(`  de las que superan el tope, con texto del léxico además del código: ${frac(sobre.filter(r => r.meta.clasificacion.terminos.length > 0).length, sobre.length)}`)
    const cvTexto = conValor.filter(r => r.meta.clasificacion.terminos.length > 0)
    const sobreTexto = cvTexto.filter(r => r.doc.presupuesto_oficial > TOPE_PERFIL)
    p(`  [solo los que además coinciden con el léxico] sobre $600M: ${frac(sobreTexto.length, cvTexto.length)} · bajo $20M: ${frac(cvTexto.filter(r => r.doc.presupuesto_oficial < PISO_PERFIL).length, cvTexto.length)}`)
    if (sobreTexto.length) p(`  [solo léxico] valores sobre el tope: ${dist(sobreTexto.map(r => r.doc.presupuesto_oficial))}`)
    p(`  [solo léxico] sobre $600M por modalidad: ${contar(sobreTexto, r => r.doc.modalidad).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    p(`  por encima de $600M por entidad (top 8): ${contar(sobre, r => r.doc.entidad.nombre).slice(0, 8).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    for (const [k, n] of contar(sobre, r => r.doc.modalidad)) p(`    modalidad ${k}: ${n}`)
    for (const r of [...sobre].sort((a, b) => b.doc.presupuesto_oficial - a.doc.presupuesto_oficial).slice(0, 25)) {
      p(`    · ${cop(r.doc.presupuesto_oficial)} · ${r.doc.modalidad} · ${r.doc.numero_proceso} · ${r.doc.categoria_unspsc ?? 'sin código'} · ${r.doc.entidad.departamento} · ${r.doc.entidad.nombre} · ${r.doc.objeto.slice(0, 90)}`)
    }
    p('  Por veredicto de las que superan el tope: ' + contar(sobre, r => r.meta.clasificacion.senal).map(([k, n]) => `${k} ${n}`).join(' · '))

    // Licitaciones (fuera de las 4 modalidades del radar): lo que el perfil de SECOP SÍ vería
    const filasLic = await soql(`${base} AND ${clausulaIn('modalidad_de_contratacion', LICITACIONES)}`)
    const repLic = ingerirSecop(filasLic, hash, opciones)
    const licOk = repLic.registros.filter(r => r.doc.presupuesto_oficial > 0)
    const licSobre = licOk.filter(r => r.doc.presupuesto_oficial > TOPE_PERFIL)
    p(`\n[licitación pública + obra pública — FUERA de la ingesta del radar, mismo territorio y léxico/código] filas ${filasLic.length} · procesos ${repLic.procesos_vistos} · persistibles ${repLic.registros.length}`)
    p(`  persistibles con presupuesto > 0: ${licOk.length}`)
    if (licOk.length) p(`  valor: ${dist(licOk.map(r => r.doc.presupuesto_oficial))}`)
    p(`  por ENCIMA de $600M: ${frac(licSobre.length, licOk.length)}`)
    p(`  por DEBAJO de $20M: ${frac(licOk.filter(r => r.doc.presupuesto_oficial < PISO_PERFIL).length, licOk.length)}`)
    for (const r of [...licSobre].sort((a, b) => b.doc.presupuesto_oficial - a.doc.presupuesto_oficial).slice(0, 25)) {
      p(`    · ${cop(r.doc.presupuesto_oficial)} · ${r.doc.modalidad} · ${r.doc.numero_proceso} · ${r.doc.categoria_unspsc ?? 'sin código'} · ${r.doc.entidad.departamento} · ${r.doc.entidad.nombre} · ${r.doc.objeto.slice(0, 90)}`)
    }
    // Todas las modalidades abiertas por familia del RUP: cuánto cae sobre el tope (por código, sin léxico)
    for (const fam of ['V1.7210', 'V1.7215', 'V1.8110']) {
      const w = `${base} AND starts_with(codigo_principal_de_categoria,'${fam}')`
      const [[, tot]] = await conteo(w)
      const [[, mayor]] = await conteo(`${w} AND precio_base > ${TOPE_PERFIL}`)
      p(`  [todas las modalidades, filas] ${fam}: ${frac(mayor, tot)} con precio_base > $600M`)
    }

    // ── Procesos que NEG ganó ───────────────────────────────────────────────
    p('\n── Procesos que NEG ganó (nit_del_proveedor_adjudicado) frente al área de interés ──')
    const filasNeg = await soql(`nit_del_proveedor_adjudicado = '${NIT_NEG}'`)
    const repNeg = ingerirSecop(filasNeg, hash, opciones)
    p(`Filas: ${filasNeg.length} · procesos distintos: ${repNeg.procesos_vistos}`)
    const negs = [...repNeg.registros, ...repNeg.registros_solo_refresco]
    const codsNeg: string[] = []
    for (const r of negs) {
      const c = sinV1(r.doc.categoria_unspsc)
      codsNeg.push(c)
      p(`  · ${r.doc.id_secop} · ${r.doc.numero_proceso.slice(0, 40)} · ${c || 'sin código'} · exacto-área ${AREA_EXACTOS.has(c) ? 'SÍ' : 'no'} · clase-área ${AREA_CLASES.has(c.slice(0, 6)) ? 'SÍ' : 'no'} · radar(código) ${origenCodigoNeg(r.doc.categoria_unspsc) ?? 'no'} · ${r.doc.entidad.departamento} · ${r.doc.modalidad} · pres ${cop(r.doc.presupuesto_oficial)} · adj ${r.doc.oferta_ganador ?? 'n/d'}`)
    }
    const cn = negs.filter(r => r.doc.categoria_unspsc)
    p(`Ganados con código: ${cn.length}; por código exacto del área: ${cn.filter(r => AREA_EXACTOS.has(sinV1(r.doc.categoria_unspsc))).length}; por clase del área: ${cn.filter(r => AREA_CLASES.has(sinV1(r.doc.categoria_unspsc).slice(0, 6))).length}; por el radar: ${cn.filter(r => origenCodigoNeg(r.doc.categoria_unspsc) !== null).length}`)

    // ── El competidor comparable (opcional) ─────────────────────────────────
    // La identidad vive en docs/recall-radar.md y NO se repite en el repo: se pasa
    // por variable de entorno al correr (COMPETIDOR_NOMBRE="..."), solo para la consulta.
    const codsComp: string[] = []
    const nombreComp = (process.env.COMPETIDOR_NOMBRE ?? '').toUpperCase().replace(/'/g, "''")
    if (nombreComp) {
      p('\n── El competidor comparable (nombre por variable de entorno; no se imprime) ──')
      const filasComp = await soql([
        `upper(nombre_del_proveedor) like '%${nombreComp}%'`,
        clausulaIn('departamento_entidad', DEPARTAMENTOS_INGESTA),
        clausulaIn('modalidad_de_contratacion', MODALIDADES_INGESTA),
      ].join(' AND '))
      const repComp = ingerirSecop(filasComp, hash, opciones)
      const comp = [...repComp.registros, ...repComp.registros_solo_refresco]
      p(`Filas: ${filasComp.length} · procesos distintos: ${repComp.procesos_vistos} (territorio + 4 modalidades, histórico completo)`)
      for (const [k, n] of Object.entries(repComp.por_senal)) p(`  señal ${k}: ${frac(n, repComp.procesos_vistos)}`)
      for (const r of comp.filter(r => r.meta.clasificacion.senal === 'codigo_fuera_de_familia')) {
        const c = sinV1(r.doc.categoria_unspsc)
        codsComp.push(c)
        p(`  · fuera de familia · ${r.doc.id_secop} · ${r.doc.numero_proceso.slice(0, 40)} · ${c} · texto ${r.meta.clasificacion.descartado_con_texto_coincidente ? 'SÍ' : 'no'} · ${r.doc.entidad.departamento} · ${r.doc.modalidad} · pres ${cop(r.doc.presupuesto_oficial)} · ${r.doc.objeto.slice(0, 90)}`)
      }
      const cc = comp.filter(r => r.doc.categoria_unspsc)
      p(`  con código: ${cc.length}; por código exacto del área: ${cc.filter(r => AREA_EXACTOS.has(sinV1(r.doc.categoria_unspsc))).length}; por clase del área: ${cc.filter(r => AREA_CLASES.has(sinV1(r.doc.categoria_unspsc).slice(0, 6))).length}; por el radar: ${cc.filter(r => origenCodigoNeg(r.doc.categoria_unspsc) !== null).length}`)
      p(`  presupuesto sobre $600M: ${frac(comp.filter(r => r.doc.presupuesto_oficial > TOPE_PERFIL).length, comp.length)}`)
    }

    // ── Nombres oficiales y tabla de clases ─────────────────────────────────
    const nom = await nombres([...todosCodigos, ...codsNeg, ...codsComp, ...fueraPorClase.map(([k]) => k), ...fueraCand.map(r => sinV1(r.doc.categoria_unspsc).slice(0, 6))].filter(c => c.length >= 6))
    p('\n── Clases (6 dígitos) que el radar acepta por código, con volumen y nombre ──')
    p('clase · persistibles · con texto · ¿en el área SECOP? · nombre')
    for (const [k, n] of porClase6) {
      p(`  ${k} · ${n} · ${textoPorClase.get(k) ?? 0} · ${AREA_CLASES.has(k) ? 'sí' : 'NO'} · ${nom.get(k) ?? '(sin nombre en PAA)'}`)
    }
    p('\nCódigos de 8 dígitos más frecuentes entre persistibles (top 40):')
    for (const [k, n] of porCod8.slice(0, 40)) p(`  ${k} · ${n} · ${AREA_EXACTOS.has(k) ? 'en el área' : 'fuera del área'} · ${nom.get(k) ?? '(sin nombre en PAA)'}`)
    p('\nNombres de las clases fuera de familia con texto:')
    for (const [k, n] of fueraPorClase.slice(0, 40)) p(`  ${k} · ${n} · ${nom.get(k) ?? '(sin nombre)'}`)
    p('\nNombres de las clases candidatas fuera de familia:')
    for (const [k, n] of contar(fueraCand, r => sinV1(r.doc.categoria_unspsc).slice(0, 6))) p(`  ${k} · ${n} · ${nom.get(k) ?? '(sin nombre)'}`)
    if (codsComp.length) {
      p('\nNombres de los códigos fuera de familia del competidor:')
      for (const c of [...new Set(codsComp)]) p(`  ${c} · clase: ${nom.get(c.slice(0, 6)) ?? '-'}`)
    }
    p('\nNombres de los 15 códigos del área:')
    for (const c of AREA_SECOP) p(`  ${c} · ${nom.get(c.slice(0, 6)) ?? '(sin nombre)'}`)
    p('\nNombres de los códigos de los procesos ganados:')
    for (const c of [...new Set(codsNeg)]) p(`  ${c} · 8d: ${nom.get(c) ?? '-'} · clase: ${nom.get(c.slice(0, 6)) ?? '-'} · familia: ${nom.get(c.slice(0, 4)) ?? '-'}`)
    p('════════════════════════════════════════════════════════')
    console.log('\n' + L.join('\n') + '\n')
  }, 600_000)
})
