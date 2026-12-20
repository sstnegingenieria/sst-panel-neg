/**
 * TELECOM / FAMILIA 43 — la medición detrás de la sección «Telecom / familia 43»
 * de `docs/areas-de-interes-secop.md` (instrucción 12).
 *
 * PREGUNTA. El radar decide la familia por el código PRINCIPAL del proceso
 * (`codigo_principal_de_categoria`); los códigos secundarios
 * (`categorias_adicionales`) NO se miran (ver `CAMPOS_NO_MAPEADOS` en
 * `secopMapeo.ts`). Un proceso de torres de telecomunicaciones clasificado en la
 * familia 43 (equipo de red/telefonía), ¿se escapa del radar? ¿Lo pesca el
 * léxico? ¿Cuánto ruido trae abrir la familia 43?
 *
 * POR QUÉ USA EL CRITERIO REAL. Toda fila pasa por `ingerirSecop()` con el
 * léxico vigente: aquí no se reimplementa ningún criterio, solo se traen filas,
 * se agrupan y se cuentan. (Reimplementarlo es el defecto «A.2b».) Lo único que
 * se define aquí es el léxico de TELECOM, que es la pregunta de la medición y no
 * un criterio del radar.
 *
 * POR QUÉ NO ESTÁ EN LA SUITE. Sale a la red y su resultado cambia a diario: no
 * se llama `*.test.ts` y tiene su propia config.
 *
 * CÓMO CORRERLO (desde la raíz de sst-panel-web):
 *
 *   npx vitest run --config vitest.telecom-43.config.ts
 *
 * ⚠ TRAMPA DE ACENTOS (SoQL): un literal con tilde mal armado devuelve MENOS
 * filas SIN error. Las modalidades salen de `secopConsulta.ts` (ya escapadas) y
 * los literales propios de este archivo no llevan tilde (`%TELECOMUNICACI%`,
 * `%NEA DE VIDA%`). Se imprimen controles; cada cosecha se compara con
 * `count(*)` y la prueba FALLA si no coinciden (cosecha truncada).
 */
import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import {
  ingerirSecop, sePersiste, PISO_PRESUPUESTO_COP, bajoElPiso, type FilaSecop,
  clasificarProceso, origenCodigoNeg, FAMILIAS_RUP_NEG, CLASES_CON_ADJUDICACION_NEG,
  CODIGOS_ACEPTADOS_NEG, origenEnSecundarios,
} from '../../src/utils/sigp/secopMapeo'
import {
  TERMINOS_NEG, NEGATIVOS_NEG, VOCABULARIO_NEG_VERSION, normalizarObjeto,
  coincideTelecomAlturas,
} from '../../src/types/sigp/vocabularioNeg'
import {
  ENDPOINT_SECOP, MODALIDADES_INGESTA, DEPARTAMENTOS_INGESTA, clausulaIn, literalSoql,
} from '../../src/utils/sigp/secopConsulta'
import { esTerritorioNeg } from '../../src/utils/sigp/semaforo'

const TOPE_PERFIL = 600_000_000
const DIAS_VENTANA = 365
const PAGINA = 25_000
/** Nombres de clase y familia UNSPSC: SECOP I Procesos de Compra Pública (f789-7hwg). Producto: PAA SECOP I (6jra-9p2v). */
const ENDPOINT_CLASES = 'https://www.datos.gov.co/resource/f789-7hwg.json'
const ENDPOINT_PAA = 'https://www.datos.gov.co/resource/6jra-9p2v.json'
/** Caso patrón de la instrucción 12; se verifica contra el dato, no se repite de memoria. */
const REFERENCIA_PATRON = 'FONDIGER-SA-MC-003-2026'

const hash = (s: string) => createHash('sha1').update(s, 'utf8').digest('hex').slice(0, 8)
const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)} %` : 'n/a')
const frac = (n: number, d: number) => `${n} de ${d} (${pct(n, d)})`
const cop = (n: number) => '$' + Math.round(n).toLocaleString('es-CO')

function contar<T>(xs: T[], k: (x: T) => string): [string, number][] {
  const m = new Map<string, number>()
  for (const x of xs) m.set(k(x), (m.get(k(x)) ?? 0) + 1)
  return [...m.entries()].sort((a, b) => b[1] - a[1])
}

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

async function conteoTotal(where: string): Promise<number> {
  const params = new URLSearchParams({ $select: 'count(*) as n', $where: where })
  const res = await pedirConReintento(`${ENDPOINT_SECOP}?${params.toString()}`)
  expect(res.status).toBe(200)
  return Number(((await res.json()) as { n: string }[])[0].n)
}

/** Cosecha paginada. Afirma que se trajo TODO lo que dice count(*): si no, la medición está truncada. */
async function traer(where: string): Promise<FilaSecop[]> {
  const salida: FilaSecop[] = []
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
  expect(salida.length, `cosecha truncada: ${where}`).toBe(await conteoTotal(where))
  return salida
}

async function nombres(codigos: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>()
  const pedir = async (endpoint: string, campoCod: string, campoNom: string, lista: string[]) => {
    if (!lista.length) return
    const params = new URLSearchParams({
      $select: `${campoCod},${campoNom}`, $group: `${campoCod},${campoNom}`,
      $where: `${campoCod} in(${lista.map(literalSoql).join(',')})`, $limit: '5000',
    })
    const res = await pedirConReintento(`${endpoint}?${params.toString()}`)
    if (res.status !== 200) return
    for (const r of (await res.json()) as Record<string, string>[]) if (!m.has(r[campoCod])) m.set(r[campoCod], r[campoNom])
  }
  await pedir(ENDPOINT_CLASES, 'id_clase', 'nombre_clase', [...new Set(codigos.map(c => c.slice(0, 6)))])
  await pedir(ENDPOINT_CLASES, 'id_familia', 'nombre_familia', [...new Set(codigos.map(c => c.slice(0, 4)))])
  await pedir(ENDPOINT_PAA, 'unspsc_codigo_producto', 'unspsc_nombre_producto', [...new Set(codigos.filter(c => c.length === 8))])
  return m
}

// ── Léxico de TELECOM (de la instrucción 12; NO es el léxico de NEG) ─────────
// Se evalúa sobre nombre + descripción normalizados (sin tildes, mayúsculas).
// «Fuerte» = señal inequívoca de torres/telecom. «Débil» = ambiguo (red de datos
// de TI, monitoreo ambiental...): se reporta aparte para no inflar la señal.
const LEX_FUERTE: [string, RegExp][] = [
  ['TORRE', /\bTORRES?\b/],
  ['TELECOMUNICACION', /\bTELECOMUNICACIONES?\b/],
  ['ANTENA', /\bANTENAS?\b/],
  ['LINEA DE VIDA', /\bLINEAS? DE VIDA\b/],
]
const LEX_DEBIL: [string, RegExp][] = [
  ['RED', /\bREDES?\b/],
  ['MONITOREO', /\bMONITOREO\b/],
]

/** Quita el prefijo de versión: `V1.72141100` y `V172141100` -> `72141100`. */
const sinV1 = (c: string) => c.trim().replace(/^V1\.?/, '')

interface Proc {
  id: string
  ref: string
  doc: ReturnType<typeof ingerirSecop>['registros'][number]['doc']
  c: ReturnType<typeof ingerirSecop>['registros'][number]['meta']['clasificacion']
  principal: string | null
  codigos: string[]
  fuerte: string[]
  debil: string[]
  enTerritorio: boolean
  /** Lo que el radar hace con él HOY (veredicto persistible, ya con territorio). */
  capturado: boolean
  /** Lo que haría sin el filtro de territorio (señal previa). */
  capturadoSinTerritorio: boolean
}

const SENALES_OK = new Set(['codigo_en_familia', 'codigo_en_clase_con_texto', 'codigo_en_clase_sin_texto', 'texto_coincide'])

function procesar(filas: FilaSecop[], opciones: Parameters<typeof ingerirSecop>[2]): Proc[] {
  const rep = ingerirSecop(filas, hash, opciones)
  const crudo = new Map<string, FilaSecop>()
  for (const f of filas) { const id = String(f.id_del_proceso ?? ''); if (id && !crudo.has(id)) crudo.set(id, f) }
  const salida: Proc[] = []
  for (const r of [...rep.registros, ...rep.registros_solo_refresco]) {
    const f = crudo.get(r.doc.id_secop)
    if (!f) continue
    const adicionales = String(f.categorias_adicionales ?? '').split(',').map(sinV1).filter(c => /^\d{8}$/.test(c))
    const principal = r.doc.categoria_unspsc ? sinV1(r.doc.categoria_unspsc) : null
    const codigos = [...new Set([...(principal ? [principal] : []), ...adicionales])]
    const txt = normalizarObjeto(`${String(f.nombre_del_procedimiento ?? '')} ${String(f.descripci_n_del_procedimiento ?? '')}`)
    const c = r.meta.clasificacion
    salida.push({
      id: r.doc.id_secop, ref: r.doc.numero_proceso, doc: r.doc, c, principal, codigos,
      fuerte: LEX_FUERTE.filter(([, re]) => re.test(txt)).map(([n]) => n),
      debil: LEX_DEBIL.filter(([, re]) => re.test(txt)).map(([n]) => n),
      enTerritorio: esTerritorioNeg(r.doc.entidad.departamento),
      capturado: sePersiste(c.veredicto),
      capturadoSinTerritorio: SENALES_OK.has(c.senal_previa ?? c.senal),
    })
  }
  return salida
}

const familiaDe = (p: Proc, pref: string[]) => p.codigos.some(c => pref.some(x => c.startsWith(x)))
const tiene72u81 = (p: Proc) => familiaDe(p, ['72', '81'])
const tieneTelecom43 = (p: Proc) => familiaDe(p, ['4322'])
const tieneLex = (p: Proc) => p.fuerte.length > 0 || p.debil.length > 0
const sobrePiso = (p: Proc) => p.doc.presupuesto_oficial >= PISO_PRESUPUESTO_COP
const sinValor = (p: Proc) => !(p.doc.presupuesto_oficial > 0)
/** Referencias distintas (entidad + número de proceso): un mismo proceso de la entidad aparece con un id por fase. */
const refsDistintas = (S: Proc[]) => new Set(S.map(x => `${x.doc.entidad.nombre}|${x.ref}`)).size
const linea = (p: Proc) => `${p.id} · ${p.ref.slice(0, 40)} · ${p.principal ?? 'sin principal'} [${p.codigos.filter(c => c !== p.principal).join(',')}] · ${p.c.senal} · ${p.doc.entidad.departamento} · ${p.doc.modalidad} · ${p.doc.presupuesto_oficial > 0 ? cop(p.doc.presupuesto_oficial) : 'sin valor'} · lex[${[...p.fuerte, ...p.debil].join(';')}] · ${p.doc.objeto.slice(0, 110)}`

describe('telecom / familia 43 — medición', () => {
  it('mide y imprime', async () => {
    const ahora = new Date()
    const desde = new Date(ahora.getTime() - DIAS_VENTANA * 86_400_000).toISOString().slice(0, 10)
    const L: string[] = []
    const p = (s = '') => { L.push(s) }
    const opciones = { terminos: TERMINOS_NEG, negativos: NEGATIVOS_NEG, vocabulario_version: VOCABULARIO_NEG_VERSION }

    p('════════ TELECOM / FAMILIA 43 — MEDICIÓN ════════')
    p(`Medición:    ${ahora.toISOString()}`)
    p(`Ventana:     publicación >= ${desde} (${DIAS_VENTANA} días); «histórico» = sin límite de fecha`)
    p(`Léxico NEG:  ${VOCABULARIO_NEG_VERSION} (${TERMINOS_NEG.length} términos; negativos: ${NEGATIVOS_NEG.join(', ')})`)
    p(`Territorio:  ${DEPARTAMENTOS_INGESTA.join(' + ')} (la medición trae TODO el país y filtra en cliente con esTerritorioNeg)`)
    p(`Modalidades: ${MODALIDADES_INGESTA.join(' | ')}`)
    p(`Piso: ${cop(PISO_PRESUPUESTO_COP)} · tope del perfil de SECOP: ${cop(TOPE_PERFIL)}`)

    const MOD = clausulaIn('modalidad_de_contratacion', MODALIDADES_INGESTA)
    const VENT = `fecha_de_publicacion_del >= '${desde}T00:00:00'`
    const COD43 = `(starts_with(codigo_principal_de_categoria,'V1.43') OR categorias_adicionales like '%V143%')`
    const COD4322 = `(starts_with(codigo_principal_de_categoria,'V1.4322') OR categorias_adicionales like '%V14322%')`

    // ── Controles ───────────────────────────────────────────────────────────
    p('\n── Controles (si alguno da 0 o no cuadra, es la tilde) ──')
    for (const m of MODALIDADES_INGESTA) p(`  modalidad ${m}: ${await conteoTotal(`${COD43} AND ${VENT} AND ${clausulaIn('modalidad_de_contratacion', [m])}`)} filas con código 43 en la ventana`)
    const ctlTodas = await conteoTotal(`${COD43} AND ${VENT}`)
    const ctlMod = await conteoTotal(`${COD43} AND ${VENT} AND ${MOD}`)
    p(`  código 43 en la ventana, todas las modalidades: ${ctlTodas}; solo las 4 del radar: ${ctlMod}`)
    expect(ctlMod).toBeGreaterThan(0)

    // ── Cosechas ────────────────────────────────────────────────────────────
    const filasV = await traer(`${COD43} AND ${VENT} AND ${MOD}`)
    const filasH = await traer(`${COD4322} AND ${MOD}`)
    const V = procesar(filasV, opciones)
    const H = procesar(filasH, opciones)
    p(`\nCosecha ventana (cualquier código 43, 4 modalidades, todo el país): ${filasV.length} filas · ${V.length} procesos`)
    p(`Cosecha histórico (algún código 4322xx, 4 modalidades, todo el país): ${filasH.length} filas · ${H.length} procesos`)
    // Control cruzado de territorio: el conteo del servidor con la cláusula de departamentos debe igualar el del cliente.
    const srvTerr = await conteoTotal(`${COD43} AND ${VENT} AND ${MOD} AND ${clausulaIn('departamento_entidad', DEPARTAMENTOS_INGESTA)}`)
    const cliTerr = filasV.filter(f => esTerritorioNeg(String(f.departamento_entidad ?? ''))).length
    p(`Control de territorio (filas): servidor ${srvTerr} · cliente ${cliTerr}`)
    expect(cliTerr).toBe(srvTerr)

    // ── (0) Verificación del caso patrón ────────────────────────────────────
    p(`\n── Caso patrón ${REFERENCIA_PATRON} (verificado contra el dato) ──`)
    const filasPatron = await traer(`starts_with(referencia_del_proceso,${literalSoql(REFERENCIA_PATRON)})`)
    const patron = procesar(filasPatron, opciones)
    p(`Filas: ${filasPatron.length} · procesos (fases): ${patron.length}`)
    for (const x of patron) {
      p(`  · ${linea(x)}`)
      p(`    modalidad ${x.doc.modalidad} · publicación ${x.doc.cronograma.publicacion ?? 'n/d'} · veredicto radar ${x.c.veredicto} (señal ${x.c.senal}; previa ${x.c.senal_previa ?? '-'}) · términos NEG [${x.c.terminos.join('; ')}] · capturado por el radar: ${x.capturado ? 'SÍ' : 'NO'}`)
    }
    expect(patron.length).toBeGreaterThan(0)

    const bloque = (nombre: string, S: Proc[]) => {
      p(`\n── ${nombre} ──`)
      const tel = S.filter(tieneTelecom43)
      const par = tel.filter(tieneLex)
      const fue = tel.filter(x => x.fuerte.length > 0)
      p(`Procesos con algún código 4322xx (principal o secundario): ${tel.length}`)
      p(`  con léxico de telecom (fuerte o débil): ${frac(par.length, tel.length)} · solo FUERTE (torre/telecomunicaciones/antena/línea de vida): ${frac(fue.length, tel.length)}`)
      for (const [n] of [...LEX_FUERTE, ...LEX_DEBIL]) p(`    término ${n}: ${tel.filter(x => x.fuerte.includes(n) || x.debil.includes(n)).length}`)
      for (const [etq, P] of [['léxico fuerte o débil', par], ['léxico FUERTE', fue]] as [string, Proc[]][]) {
        const a = P.filter(tiene72u81), b = P.filter(x => !tiene72u81(x))
        const a1 = a.filter(x => x.capturado), a2 = a.filter(x => !x.capturado)
        p(`  [${etq}] (a) además con código 72/81 en CUALQUIER código: ${frac(a.length, P.length)}`)
        p(`       (a1) el radar HOY lo persiste: ${frac(a1.length, a.length)} · (a2) el radar HOY lo DESCARTA (72/81 solo en secundarios): ${frac(a2.length, a.length)}`)
        p(`       (b) solo familia 43, sin 72/81 en ningún código: ${frac(b.length, P.length)}`)
        const bT = b.filter(x => x.enTerritorio)
        const bTP = bT.filter(sobrePiso), bTV = bT.filter(sinValor), bTB = bT.filter(x => bajoElPiso(x.doc.presupuesto_oficial))
        p(`       (b) en territorio NEG: ${frac(bT.length, b.length)} · sobre el piso ≥$20M: ${bTP.length} · bajo el piso: ${bTB.length} · sin valor: ${bTV.length}`)
        p(`       (b) territorio ∧ ≥$20M ∧ ≤$600M (ventana del perfil de SECOP): ${bTP.filter(x => x.doc.presupuesto_oficial <= TOPE_PERFIL).length} · >$600M: ${bTP.filter(x => x.doc.presupuesto_oficial > TOPE_PERFIL).length}`)
        p(`       (b) el radar los persiste hoy (por principal no-43 reconocido o texto): ${b.filter(x => x.capturado).length}`)
        const a2T = a2.filter(x => x.enTerritorio)
        p(`       (a2) en territorio: ${a2T.length} · ≥$20M: ${a2T.filter(sobrePiso).length} · sin valor: ${a2T.filter(sinValor).length}`)
        p(`       (b)+(a2) accionables (territorio ∧ ≥$20M): ${bTP.length + a2T.filter(sobrePiso).length} ids · referencias distintas (entidad+número): ${refsDistintas([...bTP, ...a2T.filter(sobrePiso)])}`)
        p(`       (b) territorio ∧ ≥$20M: ${bTP.length} ids · ${refsDistintas(bTP)} referencias distintas`)
        p(`       (b) por principal: ${contar(b, x => x.principal ?? 'sin principal').slice(0, 12).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
        p(`       (b) por departamento (top 8): ${contar(b, x => x.doc.entidad.departamento).slice(0, 8).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
        if (etq === 'léxico FUERTE') {
          p(`     Listado (b) FUERTE en territorio ∧ ≥$20M (${bTP.length}):`)
          for (const x of bTP.slice(0, 60)) p(`       · ${linea(x)}`)
        }
        if (etq.startsWith('léxico fuerte o')) {
          p(`     Listado (b) en territorio ∧ ≥$20M (${bTP.length}):`)
          for (const x of bTP.slice(0, 60)) p(`       · ${linea(x)}`)
          p(`     Listado (a2) en territorio (${a2T.length}):`)
          for (const x of a2T.slice(0, 40)) p(`       · ${linea(x)}`)
          p(`     Listado (b) fuera de territorio ∧ ≥$20M, solo departamentos (${b.filter(x => !x.enTerritorio && sobrePiso(x)).length}): ${contar(b.filter(x => !x.enTerritorio && sobrePiso(x)), x => x.doc.entidad.departamento).slice(0, 15).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
        }
      }
      // (3) ¿lo pesca el léxico de NEG?
      p(`  (3) ¿El léxico NEG pesca estos procesos? (con código el CÓDIGO manda: texto solo habla sin código)`)
      p(`      de los ${tel.length}: señal ${contar(tel, x => x.c.senal).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
      p(`      con términos NEG en el objeto (descartado_con_texto_coincidente): ${frac(tel.filter(x => x.c.descartado_con_texto_coincidente).length, tel.length)} — y aun así NO entran, porque el código principal no es de familia`)
      p(`      con principal ausente/UNSPECIFIED (el texto SÍ habla): ${tel.filter(x => x.principal === null).length}`)
    }
    bloque('(1)(2) VENTANA 365 días, todo el país', V)
    bloque('(1)(2) HISTÓRICO completo, todo el país', H)

    // ── (3) El léxico de NEG, término por término ───────────────────────────
    p('\n── (3) Términos del léxico NEG que tengan que ver con telecom ──')
    const patTel = /\b(TORRES?|TELECOM\w*|ANTENAS?|VIDA|MONITOREO|RED|REDES|RADIO\w*|COMUNICA\w*|CABLE\w*|FIBRA)\b/
    const hits = TERMINOS_NEG.filter(t => patTel.test(t))
    p(`Patrón ${patTel}: ${hits.length ? hits.join(' | ') : 'NINGÚN término del léxico ' + VOCABULARIO_NEG_VERSION + ' lo contiene'}`)
    p(`Términos de NEG que sí aparecen en los textos de telecom por ser genéricos (INFRAESTRUCTURA, MANTENIMIENTO, OBRAS...):`)
    const telV = V.filter(tieneTelecom43).filter(tieneLex)
    for (const [k, n] of contar(telV.flatMap(x => x.c.terminos.map(t => ({ t }))), x => x.t).slice(0, 15)) p(`  ${k}: ${n}`)

    // ── (3b) Telecom por TEXTO, sin importar el código ──────────────────────
    p('\n── (3b) Procesos con léxico de telecom FUERTE en el texto, cualquier código (ventana, 4 modalidades, todo el país) ──')
    const filasLex = await traer(`${VENT} AND ${MOD} AND (upper(nombre_del_procedimiento) like '%TORRE%' OR upper(descripci_n_del_procedimiento) like '%TORRE%' OR upper(nombre_del_procedimiento) like '%TELECOMUNICACI%' OR upper(descripci_n_del_procedimiento) like '%TELECOMUNICACI%' OR upper(nombre_del_procedimiento) like '%ANTENA%' OR upper(descripci_n_del_procedimiento) like '%ANTENA%' OR upper(nombre_del_procedimiento) like '%NEA DE VIDA%' OR upper(descripci_n_del_procedimiento) like '%NEA DE VIDA%' OR upper(nombre_del_procedimiento) like '%NEAS DE VIDA%' OR upper(descripci_n_del_procedimiento) like '%NEAS DE VIDA%')`)
    const T = procesar(filasLex, opciones).filter(x => x.fuerte.length > 0)
    p(`Cosecha: ${filasLex.length} filas · procesos que pasan el regex fuerte exacto: ${T.length}`)
    const TT = T.filter(x => x.enTerritorio)
    p(`  en territorio NEG: ${frac(TT.length, T.length)} · el radar persiste: ${frac(TT.filter(x => x.capturado).length, TT.length)}`)
    p(`  señal (territorio): ${contar(TT, x => x.c.senal).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    p(`  (territorio) con algún código 43: ${TT.filter(x => familiaDe(x, ['43'])).length} · con 72/81 en cualquier código: ${TT.filter(tiene72u81).length} · principal 72/81 persistido: ${TT.filter(x => x.capturado && x.principal).length}`)
    const TTnoCap = TT.filter(x => !x.capturado)
    p(`  NO capturados por el radar (territorio): ${TTnoCap.length} · ≥$20M: ${TTnoCap.filter(sobrePiso).length}`)
    p(`  NO capturados por principal: ${contar(TTnoCap, x => (x.principal ?? 'sin principal').slice(0, 6)).slice(0, 15).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    p('  Listado no capturados, territorio, ≥$20M, con término FUERTE (hasta 60):')
    for (const x of TTnoCap.filter(sobrePiso).slice(0, 60)) p(`   · ${linea(x)}`)

    // ── (4) Subcódigos 43: señal contra ruido ───────────────────────────────
    p('\n── (4) Familia 43 en la ventana: señal contra ruido ──')
    const v43 = V.filter(x => familiaDe(x, ['43']))
    const v43T = v43.filter(x => x.enTerritorio)
    p(`Procesos con algún código 43 (4 modalidades, todo el país): ${v43.length} · en territorio: ${v43T.length}`)
    const sen = (x: Proc) => x.fuerte.length > 0
    p(`  con léxico telecom FUERTE: ${frac(v43.filter(sen).length, v43.length)} · en territorio: ${frac(v43T.filter(sen).length, v43T.length)}`)
    p(`  con léxico telecom fuerte o débil: ${frac(v43.filter(tieneLex).length, v43.length)} · en territorio: ${frac(v43T.filter(tieneLex).length, v43T.length)}`)
    const princ43 = v43T.filter(x => x.principal?.startsWith('43'))
    p(`Si la familia 43 entrara a FAMILIAS_RUP_NEG (decide el PRINCIPAL; territorio):`)
    p(`  procesos con principal 43: ${princ43.length} · ≥$20M: ${princ43.filter(sobrePiso).length} · sin valor: ${princ43.filter(sinValor).length}`)
    p(`  de ellos con léxico telecom FUERTE: ${princ43.filter(sen).length} (≥$20M: ${princ43.filter(x => sen(x) && sobrePiso(x)).length}) · fuerte o débil: ${princ43.filter(tieneLex).length} (≥$20M: ${princ43.filter(x => tieneLex(x) && sobrePiso(x)).length})`)
    p(`  de ellos con léxico NEG (los que el radar «probable» recomendaría): ${princ43.filter(x => x.c.terminos.length > 0).length}`)
    const clase4322 = princ43.filter(x => x.principal?.startsWith('4322'))
    p(`  si solo se abriera la clase 4322xx (principal 4322): ${clase4322.length} · ≥$20M: ${clase4322.filter(sobrePiso).length} · con léxico FUERTE: ${clase4322.filter(sen).length}`)
    for (const cod of ['43221700', '43222600', '43222900']) {
      const s = princ43.filter(x => x.principal === cod)
      p(`  si solo se abriera el CÓDIGO ${cod} (principal): ${s.length} · ≥$20M: ${s.filter(sobrePiso).length} · con léxico FUERTE: ${s.filter(sen).length}`)
    }
    p('Por subcódigo 43 exacto (cualquier posición), ventana, todo el país: procesos · con léxico FUERTE · fuerte o débil · en territorio · territorio ∧ ≥$20M · de ellos con 72/81 en otro código')
    const cods = new Map<string, Proc[]>()
    for (const x of v43) for (const c of x.codigos.filter(c => c.startsWith('43'))) { const a = cods.get(c) ?? []; a.push(x); cods.set(c, a) }
    const tabla = [...cods.entries()].sort((a, b) => b[1].length - a[1].length)
    const nom = await nombres([...tabla.map(([c]) => c), '72141100', '72103300'])
    for (const [c, S] of tabla.slice(0, 60)) {
      const T2 = S.filter(x => x.enTerritorio)
      p(`  ${c} · ${S.length} · ${S.filter(sen).length} · ${S.filter(tieneLex).length} · ${T2.length} · ${T2.filter(sobrePiso).length} · ${S.filter(tiene72u81).length} · ${nom.get(c) ?? nom.get(c.slice(0, 6)) ?? '(sin nombre)'}`)
    }
    p('Por clase 43 (6 dígitos): procesos · con léxico FUERTE · nombre')
    const cls = new Map<string, Proc[]>()
    for (const [c, S] of cods) { const k = c.slice(0, 6); const a = cls.get(k) ?? []; for (const x of S) if (!a.includes(x)) a.push(x); cls.set(k, a) }
    for (const [k, S] of [...cls.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 25)) p(`  ${k} · ${S.length} · ${S.filter(sen).length} · ${nom.get(k) ?? '(sin nombre)'}`)
    p('Subcódigos 43 que acompañan a un proceso con léxico FUERTE (ventana, todo el país), por frecuencia:')
    const conSen = v43.filter(sen)
    p(`  (${conSen.length} procesos con código 43 y léxico fuerte)`)
    for (const [c, n] of contar(conSen.flatMap(x => x.codigos.filter(c => c.startsWith('43')).map(c => ({ c }))), x => x.c).slice(0, 25)) p(`    ${c} · ${n} · ${nom.get(c) ?? nom.get(c.slice(0, 6)) ?? '(sin nombre)'}`)
    p(`Familia 43 completa, histórico, conteos de filas con código 43 principal (todas las modalidades del feed, todo el país): ${await conteoTotal(`starts_with(codigo_principal_de_categoria,'V1.43')`)} · con 4322 principal: ${await conteoTotal(`starts_with(codigo_principal_de_categoria,'V1.4322')`)}`)

    p('\nClase 4322 como PRINCIPAL, ventana, por código exacto: procesos (todo el país) · territorio · territorio ∧ ≥$20M · con léxico FUERTE · nombre')
    const p4322 = V.filter(x => x.principal?.startsWith('4322'))
    for (const [c, n] of contar(p4322, x => x.principal ?? '').slice(0, 40)) {
      const S = p4322.filter(x => x.principal === c), St = S.filter(x => x.enTerritorio)
      p(`  ${c} · ${n} · ${St.length} · ${St.filter(sobrePiso).length} · ${S.filter(sen).length} · ${nom.get(c) ?? nom.get(c.slice(0, 6)) ?? '(sin nombre)'}`)
    }

    // ── Código SECUNDARIO: ¿cuánto rescataría mirar categorias_adicionales? ──
    p('\n── Si el radar mirara también los códigos SECUNDARIOS (72/81 en categorias_adicionales; ventana, territorio, 4 modalidades) ──')
    const filasSec = await traer(`${VENT} AND ${MOD} AND ${clausulaIn('departamento_entidad', DEPARTAMENTOS_INGESTA)} AND (categorias_adicionales like '%V17210%' OR categorias_adicionales like '%V17215%' OR categorias_adicionales like '%V18110%')`)
    const SEC = procesar(filasSec, opciones).filter(x => x.enTerritorio)
    const secNo = SEC.filter(x => !x.capturado)
    p(`Procesos con 7210/7215/8110 en un código secundario: ${SEC.length} · el radar ya los persiste por el principal: ${frac(SEC.filter(x => x.capturado).length, SEC.length)} · NO persistidos hoy: ${secNo.length} (≥$20M: ${secNo.filter(sobrePiso).length}; con léxico NEG: ${secNo.filter(x => x.c.terminos.length > 0).length}; con léxico telecom fuerte: ${secNo.filter(x => x.fuerte.length > 0).length}; con 4322xx: ${secNo.filter(tieneTelecom43).length})`)
    p(`  NO persistidos por familia del principal: ${contar(secNo, x => (x.principal ?? 'sin principal').slice(0, 4)).slice(0, 15).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    for (const x of secNo.filter(x => x.fuerte.length > 0 || tieneTelecom43(x)).slice(0, 25)) p(`    · ${linea(x)}`)

    // ── (5) 72141100 ────────────────────────────────────────────────────────
    p('\n── (5) 72141100 y la clase 7214 en contexto telecom ──')
    const COD7214 = `(starts_with(codigo_principal_de_categoria,'V1.7214') OR categorias_adicionales like '%V17214%')`
    for (const [etq, w] of [['ventana', `${COD7214} AND ${VENT} AND ${MOD}`], ['histórico', `${COD7214} AND ${MOD}`]] as [string, string][]) {
      const R = procesar(await traer(w), opciones)
      const k = R.filter(x => x.codigos.includes('72141100'))
      const kT = k.filter(x => x.enTerritorio)
      p(`  [${etq}] procesos con algún código 7214xx: ${R.length} · con 72141100 (principal o secundario): ${k.length} · en territorio: ${kT.length}`)
      p(`    72141100 de principal: ${k.filter(x => x.principal === '72141100').length} · solo secundario: ${k.filter(x => x.principal !== '72141100').length}`)
      p(`    72141100 con léxico telecom FUERTE: ${frac(k.filter(x => x.fuerte.length > 0).length, k.length)} · con 4322xx: ${k.filter(tieneTelecom43).length} · con 72/81 aparte de 7214: ${k.filter(x => x.codigos.some(c => /^(72|81)/.test(c) && !c.startsWith('7214'))).length}`)
      p(`    en territorio: el radar HOY lo persiste ${frac(kT.filter(x => x.capturado).length, kT.length)} · ≥$20M ${kT.filter(sobrePiso).length} · con léxico NEG ${kT.filter(x => x.c.terminos.length > 0).length}`)
      const kTel = kT.filter(x => x.fuerte.length > 0)
      p(`    72141100 ∧ léxico telecom FUERTE ∧ territorio: ${kTel.length} · no capturados: ${kTel.filter(x => !x.capturado).length} · ≥$20M: ${kTel.filter(sobrePiso).length}`)
      p(`    ruido 72141100 si se añadiera a nivel de código (territorio, ≥$20M): ${kT.filter(sobrePiso).length} procesos, de los cuales NO capturados hoy: ${kT.filter(x => sobrePiso(x) && !x.capturado).length}, y con léxico telecom FUERTE: ${kT.filter(x => sobrePiso(x) && !x.capturado && x.fuerte.length > 0).length}`)
      const kPlain = kT.filter(x => !x.capturado && sobrePiso(x))
      for (const x of kPlain.slice(0, 25)) p(`      · ${linea(x)}`)
      p(`    toda la clase 7214 (territorio): ${R.filter(x => x.enTerritorio).length} · no capturados ≥$20M: ${R.filter(x => x.enTerritorio && !x.capturado && sobrePiso(x)).length} · con léxico telecom FUERTE: ${R.filter(x => x.enTerritorio && x.fuerte.length > 0).length}`)
      p(`    7214 por código (principal, territorio): ${contar(R.filter(x => x.enTerritorio && x.principal?.startsWith('7214')), x => x.principal ?? '').slice(0, 10).map(([c, n]) => `${c} ${n}`).join(' · ')}`)
    }
    p(`  nombre 72141100: ${nom.get('72141100') ?? '(sin nombre en PAA)'} · clase 721411: ${nom.get('721411') ?? '(sin nombre)'} · familia 7214: ${nom.get('7214') ?? '(sin nombre)'}`)

    // ── EL CAJÓN NUEVO, tal como el clasificador lo produce ahora ────────────
    // Lo de arriba estimaba «qué pasaría si». Esto mide lo que YA hace el
    // clasificador con los secundarios encendidos: cuántos procesos entran por
    // `codigo_en_secundarios` que hoy no entraban.
    p('\n════════ EL CAJÓN NUEVO: codigo_en_secundarios ════════')

    // LA TRAMPA DE LA COLUMNA: la fuente escribe el prefijo de las dos formas,
    // `V1.72103300` y `V172103300`. Una consulta con un solo patrón mide de
    // menos y no avisa. Se piden los dos y se reporta el reparto.
    const patronesSec = [...FAMILIAS_RUP_NEG, ...CLASES_CON_ADJUDICACION_NEG,
      ...CODIGOS_ACEPTADOS_NEG].flatMap(patSec)
    const whereSecTodo = `${VENT} AND ${MOD} AND (${patronesSec.join(' OR ')})`
    const filasCajon = await traer(whereSecTodo)
    const CAJON = procesar(filasCajon, opciones)

    const conPunto = filasCajon.filter(f => /V1\.\d/.test(String(f.categorias_adicionales ?? ''))).length
    const sinPunto = filasCajon.filter(f => /V1\d/.test(String(f.categorias_adicionales ?? ''))).length
    p(`Filas cosechadas: ${filasCajon.length} · con el prefijo CON punto: ${conPunto} · SIN punto: ${sinPunto}`)
    p('  (si uno de los dos es 0, la medición vieja que usaba un solo patrón estaba midiendo de menos)')

    const nuevos = CAJON.filter(x => x.c.senal === 'codigo_en_secundarios')
    const nuevosT = nuevos.filter(x => x.enTerritorio)
    const nuevosTP = nuevosT.filter(sobrePiso)
    p(`\nProcesos que entran por codigo_en_secundarios (todo el país): ${nuevos.length}`)
    p(`  en territorio NEG: ${nuevosT.length}`)
    p(`  en territorio NEG y >= ${cop(PISO_PRESUPUESTO_COP)}: ${nuevosTP.length}   <<< LA CIFRA DEL CAJÓN`)
    p(`  proyectado a 365 días (la ventana ya son ${DIAS_VENTANA} días): ${Math.round(nuevosTP.length * 365 / DIAS_VENTANA)}/año`)

    p('\n── Reparto grueso señal / ruido del cajón (territorio, >= piso) ──')
    const conLexNeg = nuevosTP.filter(x => x.c.terminos.length > 0)
    const conTelFuerte = nuevosTP.filter(x => x.fuerte.length > 0)
    const ninguno = nuevosTP.filter(x => x.c.terminos.length === 0 && x.fuerte.length === 0)
    p(`  con léxico NEG: ${frac(conLexNeg.length, nuevosTP.length)}`)
    p(`  con léxico telecom FUERTE: ${frac(conTelFuerte.length, nuevosTP.length)}`)
    p(`  con alguno de los dos: ${frac(nuevosTP.filter(x => x.c.terminos.length > 0 || x.fuerte.length > 0).length, nuevosTP.length)}`)
    p(`  sin ninguno de los dos (el ruido probable): ${frac(ninguno.length, nuevosTP.length)}`)
    p(`  por familia del código PRINCIPAL: ${contar(nuevosTP, x => (x.principal ?? 'sin principal').slice(0, 4)).slice(0, 15).map(([k, n]) => `${k} ${n}`).join(' · ')}`)

    // ── EL FRENO EN DOS IDIOMAS: qué deja entrar y qué deja afuera ──
    p('\n── El freno de texto (léxico de NEG O telecom/alturas) ──')
    const TOPE_NEG = 5_000_000_000
    const reconocidos = CAJON.filter(x =>
      x.enTerritorio && sobrePiso(x) && x.c.familia !== 'familia_neg'
      && origenEnSecundarios(x.codigos) !== null)
    const frenados = reconocidos.filter(x => x.c.senal !== 'codigo_en_secundarios')
    p(`  reconocidos por secundario (territorio, >= piso, principal no-NEG): ${reconocidos.length}`)
    p(`  de esos, ENTRAN: ${frac(nuevosTP.length, reconocidos.length)}`)
    p(`  de esos, FRENADOS: ${frac(frenados.length, reconocidos.length)}`)

    // Por cuál de los dos idiomas entró cada uno.
    const porNeg = nuevosTP.filter(x => x.c.terminos.length > 0)
    const porTel = nuevosTP.filter(x => coincideTelecomAlturas(x.doc.objeto).coincide)
    const soloTel = nuevosTP.filter(x =>
      x.c.terminos.length === 0 && coincideTelecomAlturas(x.doc.objeto).coincide)
    p(`\n  entran con léxico de NEG: ${porNeg.length} · con telecom/alturas: ${porTel.length} · SOLO por telecom/alturas: ${soloTel.length}`)
    p(`  (los «solo telecom» son los que el freno anterior perdía)`)
    for (const x of soloTel.slice(0, 30)) p(`    · ${linea(x)}`)
    p(`  de los «solo telecom», con un negativo en el objeto: ${soloTel.filter(x => x.c.bloqueado_por !== null || x.c.negativo_ignorado !== null).length}`)

    // ── Lo que aportan los términos NUEVOS, aislado ──
    // Estación base, luces de obstrucción y balizaje. Interesa cuántos y QUÉ
    // son: un término nuevo que entra con ruido es peor que no tenerlo.
    // Dos grupos aparte, porque no son igual de específicos: el (a) nombra
    // telecom de frente; el (b) también aparece en obra eléctrica general.
    const GRUPOS: Array<[string, string[]]> = [
      ['(a) estación base / obstrucción / balizaje',
        ['ESTACION BASE', 'ESTACIONES BASE', 'LUCES OBSTRUCCION', 'BALIZAJE']],
      ['(b) pararrayos / puesta a tierra', ['PARARRAYOS', 'PUESTA TIERRA']],
    ]
    for (const [etq, grupo] of GRUPOS) {
      const tocan = nuevosTP.filter(x =>
        coincideTelecomAlturas(x.doc.objeto).terminos.some(k => grupo.includes(k)))
      // «Solo por este grupo» = sin léxico NEG y sin ningún otro término de
      // telecom: son los que el grupo aporta de verdad.
      const solo = tocan.filter(x => {
        const tel = coincideTelecomAlturas(x.doc.objeto).terminos
        return x.c.terminos.length === 0 && tel.every(k => grupo.includes(k))
      })
      p(`\n  ── DELTA ${etq} ──`)
      p(`  entran tocando el grupo: ${tocan.length} · entran SOLO por él: ${solo.length}`)
      for (const x of solo.slice(0, 30)) {
        p(`    · ${linea(x)}`)
        p(`      términos telecom: [${coincideTelecomAlturas(x.doc.objeto).terminos.join('; ')}]`)
      }
      // Los que tocan el grupo pero entraban igual: sirve para ver si el grupo
      // está agregando algo o solo acompañando.
      for (const x of tocan.filter(y => !solo.includes(y)).slice(0, 10)) {
        p(`    (ya entraba) ${x.id} · léxico NEG [${x.c.terminos.slice(0, 4).join(';')}] · ${x.doc.objeto.slice(0, 70)}`)
      }
    }

    // El hueco conocido: «luz de obstrucción» en singular no se puede expresar.
    // Interesa su tamaño real en la fuente, no la suposición.
    const txtDe = (x: Proc) => normalizarObjeto(x.doc.objeto)
    const sing = CAJON.filter(x => /\bLUZ DE OBSTRUCCION/.test(txtDe(x)))
    const plur = CAJON.filter(x => /\bLUCES DE OBSTRUCCION/.test(txtDe(x)))
    const baliz = CAJON.filter(x => /\bBALIZAJE/.test(txtDe(x)))
    p(`\n  EL HUECO · en la cosecha: «LUZ DE OBSTRUCCION» singular ${sing.length} · «LUCES DE OBSTRUCCION» ${plur.length} · «BALIZAJE» ${baliz.length}`)
    p(`    de los singulares, cuántos entran igual por otro término: ${sing.filter(x => x.c.senal === 'codigo_en_secundarios').length} de ${sing.length}`)
    for (const x of sing.slice(0, 10)) p(`    · ${x.id} · ${x.c.senal} · ${x.doc.objeto.slice(0, 90)}`)

    // Lo que el léxico ESTRICTO de producción sigue dejando afuera, y que la
    // medición marcaba como telecom. Es el margen de la decisión.
    const frenadosTel = frenados.filter(x => x.fuerte.length > 0)
    p(`\n  FRENADOS que la medición marcaba como telecom fuerte: ${frenadosTel.length}`)
    p('  (TORRE sola no entra al léxico: «Torre B» y «torre de control» viven ahí)')
    for (const x of frenadosTel.slice(0, 25)) p(`    · ${linea(x)}`)
    p(`\n  frenados por encima del tope de NEG ($5.000M): ${frenados.filter(x => x.doc.presupuesto_oficial > TOPE_NEG).length}`)

    // Los dos controles que la instrucción pide confirmar.
    const ptar = CAJON.filter(x => x.doc.presupuesto_oficial > 100_000_000_000)
    p(`\n  CONTROL · procesos de más de $100.000M en la cosecha: ${ptar.length} · de esos, persistidos por secundario: ${ptar.filter(x => x.c.senal === 'codigo_en_secundarios').length} (tiene que ser 0)`)
    for (const x of ptar.slice(0, 5)) p(`    · ${x.id} · ${cop(x.doc.presupuesto_oficial)} · ${x.c.senal} · ${x.doc.objeto.slice(0, 80)}`)

    p('\n── Los 30 más grandes del cajón (territorio, >= piso) ──')
    for (const x of [...nuevosTP].sort((a, b) => b.doc.presupuesto_oficial - a.doc.presupuesto_oficial).slice(0, 30)) {
      p(`  · ${linea(x)}`)
    }

    p('\n── Los que NO traen ni léxico NEG ni telecom fuerte (muestra de 20) ──')
    for (const x of ninguno.slice(0, 20)) p(`  · ${linea(x)}`)

    // ── El código suelto como PRINCIPAL ──
    const filas903 = await traer(`starts_with(codigo_principal_de_categoria,'V1.43222903') AND ${VENT} AND ${MOD}`)
    const C903 = procesar(filas903, opciones)
    const c903T = C903.filter(x => x.enTerritorio)
    p(`\n── 43222903 como código PRINCIPAL (ventana, 4 modalidades) ──`)
    p(`  procesos: ${C903.length} · en territorio: ${c903T.length} · >= piso: ${c903T.filter(sobrePiso).length}`)
    p(`  veredictos: ${contar(C903, x => `${x.c.veredicto}/${x.c.senal}`).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    for (const x of c903T.slice(0, 15)) p(`  · ${linea(x)}`)

    // ── El caso que abrió todo esto ──
    const idiger = CAJON.filter(x => x.id === 'CO1.REQ.11452254')
    p(`\n── IDIGER CO1.REQ.11452254 (el caso que abrió esto) ──`)
    if (idiger.length === 0) {
      p('  NO apareció en la cosecha del cajón. Si su fase salió de la ventana, es esperable;')
      p('  si sigue en ventana, la consulta de secundarios no lo está trayendo y hay que mirarlo.')
    }
    for (const x of idiger) {
      p(`  · ${linea(x)}`)
      p(`    veredicto ${x.c.veredicto} · señal ${x.c.senal} · persistido: ${x.capturado ? 'SÍ' : 'NO'}`)
    }

    p('════════════════════════════════════════════════════════')
    console.log('\n' + L.join('\n') + '\n')
  }, 900_000)
})

// ── Instrucción 14: secundarios, subcódigos 4322xx ──────────────────────────
// «Estricto» = torre/telecom de verdad según el TEXTO: telecomunicaciones o
// antena, o «torre» acompañada de una palabra de contexto de telecom. Es una
// aproximación léxica de la medición (un juicio), no un dato de SECOP.
const CONTEXTO_TORRE = /(TELECOM|ANTENA|AUTOSOPORT|VENTEAD|ARRIOSTR|CELOSIA|RADIO|CELULAR|COMUNICACION|FIBRA|MICROONDA|OPERADOR)/
const textoDe = (f: FilaSecop) => normalizarObjeto(`${String(f.nombre_del_procedimiento ?? '')} ${String(f.descripci_n_del_procedimiento ?? '')}`)
const esEstricto = (txt: string) =>
  /\bTELECOMUNICACIONES?\b/.test(txt) || /\bANTENAS?\b/.test(txt) || (/\bTORRES?\b/.test(txt) && CONTEXTO_TORRE.test(txt))
/** Prefijo SoQL de un código del catálogo del radar en categorias_adicionales (con y sin punto tras V1). */
const patSec = (cod: string) => { const r = cod.replace(/^V1\.?/, ''); return [`categorias_adicionales like '%V1${r}%'`, `categorias_adicionales like '%V1.${r}%'`] }
const catalogoRadar = [...FAMILIAS_RUP_NEG, ...CLASES_CON_ADJUDICACION_NEG]
const recon = (c: string) => origenCodigoNeg('V1.' + c) !== null

describe('instrucción 14 — secundarios y subcódigos 4322xx', () => {
  it('9.6 / 9.7 / 9.8', async () => {
    const ahora = new Date()
    const desde = new Date(ahora.getTime() - DIAS_VENTANA * 86_400_000).toISOString().slice(0, 10)
    const L: string[] = []
    const p = (s = '') => { L.push(s) }
    const opciones = { terminos: TERMINOS_NEG, negativos: NEGATIVOS_NEG, vocabulario_version: VOCABULARIO_NEG_VERSION }
    const MOD = clausulaIn('modalidad_de_contratacion', MODALIDADES_INGESTA)
    const VENT = `fecha_de_publicacion_del >= '${desde}T00:00:00'`
    const TERR = clausulaIn('departamento_entidad', DEPARTAMENTOS_INGESTA)

    p('════════ INSTRUCCIÓN 14 — SECUNDARIOS Y SUBCÓDIGOS 4322xx ════════')
    p(`Medición: ${ahora.toISOString()} · ventana publicación >= ${desde} (${DIAS_VENTANA} días) · léxico NEG ${VOCABULARIO_NEG_VERSION}`)
    p(`Catálogo que el radar acepta (importado, no copiado): ${catalogoRadar.join(', ')}`)

    // Mapa id -> texto crudo, para el léxico «estricto».
    const textos = new Map<string, string>()
    const registrar = (filas: FilaSecop[]) => { for (const f of filas) { const id = String(f.id_del_proceso ?? ''); if (id && !textos.has(id)) textos.set(id, textoDe(f)) } }
    const hipotetico = (x: Proc) => {
      const rec = x.codigos.filter(c => c !== x.principal && recon(c))
      if (!rec.length) return { rec, ok: false, senal: '' }
      const h = clasificarProceso('V1.' + rec[0], x.doc.objeto, TERMINOS_NEG, { departamento: x.doc.entidad.departamento }, NEGATIVOS_NEG)
      return { rec, ok: SENALES_OK.has(h.senal_previa ?? h.senal), senal: h.senal_previa ?? h.senal }
    }
    /** Extra = hoy NO entra (ni sin territorio) y SÍ entraría mirando los secundarios. */
    const esExtra = (x: Proc) => !x.capturadoSinTerritorio && hipotetico(x).ok
    const legitimo = (x: Proc) => x.c.descartado_con_texto_coincidente || x.fuerte.length > 0

    // ── Controles de formato ────────────────────────────────────────────────
    p('\n── Controles ──')
    const conPunto = await conteoTotal(`${VENT} AND ${MOD} AND categorias_adicionales like '%V1.7%'`)
    const sinPunto = await conteoTotal(`${VENT} AND ${MOD} AND categorias_adicionales like '%V17%'`)
    p(`  formato de categorias_adicionales (filas, ventana): con punto «V1.7…» ${conPunto} · sin punto «V17…» ${sinPunto} (se consultan las dos formas)`)

    // ── (1) Base: todo el territorio, ventana, 4 modalidades ────────────────
    const filasB = await traer(`${VENT} AND ${MOD} AND ${TERR}`)
    registrar(filasB)
    const B = procesar(filasB, opciones)
    p(`Base territorio (ventana, 4 modalidades, ${DEPARTAMENTOS_INGESTA.join('+')}): ${filasB.length} filas · ${B.length} procesos tras ingerirSecop() · el radar persiste hoy ${B.filter(x => x.capturado).length} (${pct(B.filter(x => x.capturado).length, B.length)})`)
    const clausulaSec = catalogoRadar.flatMap(patSec).join(' OR ')
    const filasS = await traer(`${VENT} AND ${MOD} AND (${clausulaSec})`)
    registrar(filasS)
    const S = procesar(filasS, opciones)
    const ST = S.filter(x => x.enTerritorio)
    p(`Cosecha por secundarios del catálogo (todo el país): ${filasS.length} filas · ${S.length} procesos · en territorio ${ST.length}`)

    const extraP = S.filter(esExtra)
    const extraT = extraP.filter(x => x.enTerritorio)
    const extraBT = B.filter(esExtra)
    p(`Control cruzado: extras en territorio desde la cosecha por secundarios ${extraT.length} · desde la base completa ${extraBT.length}`)
    expect(extraBT.length).toBe(extraT.length)

    const bloqueExtra = (nombre: string, E: Proc[]) => {
      const sp = E.filter(sobrePiso), sv = E.filter(sinValor), bp = E.filter(x => bajoElPiso(x.doc.presupuesto_oficial))
      const lg = E.filter(legitimo), lgP = sp.filter(legitimo)
      const lgLex = E.filter(x => x.c.descartado_con_texto_coincidente), lgTel = E.filter(x => x.fuerte.length > 0)
      p(`  [${nombre}] procesos extra: ${E.length} · ≥$20M: ${sp.length} · bajo el piso: ${bp.length} · sin valor: ${sv.length} · referencias distintas: ${refsDistintas(E)}`)
      p(`     legítimos (léxico NEG o telecom fuerte): ${frac(lg.length, E.length)} · de los ≥$20M: ${frac(lgP.length, sp.length)} · ruido: ${frac(E.length - lg.length, E.length)}`)
      p(`     (léxico NEG ${lgLex.length} · telecom fuerte ${lgTel.length} · ambos ${E.filter(x => x.c.descartado_con_texto_coincidente && x.fuerte.length > 0).length})`)
      p(`     ≥$20M ≤$600M: ${sp.filter(x => x.doc.presupuesto_oficial <= TOPE_PERFIL).length} · >$600M: ${sp.filter(x => x.doc.presupuesto_oficial > TOPE_PERFIL).length}`)
    }
    p('\n── (1) Leer secundarios contra el catálogo que el radar YA acepta ──')
    p(`Procesos con algún secundario del catálogo: país ${S.length}, territorio ${ST.length}. De ellos, el radar ya persiste por el principal (territorio): ${frac(ST.filter(x => x.capturado).length, ST.length)}`)
    bloqueExtra('PAÍS', extraP)
    bloqueExtra('TERRITORIO NEG', extraT)
    const extraTP = extraT.filter(sobrePiso)
    p(`  Aumento sobre lo persistido hoy en territorio: +${extraT.length} sobre ${B.filter(x => x.capturado).length} (${pct(extraT.length, B.filter(x => x.capturado).length)}); solo ≥$20M: +${extraTP.length}`)
    p(`  Extra por señal hipotética: ${contar(extraT, x => hipotetico(x).senal).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    p(`  Extra por código secundario que lo trae (primero reconocido): ${contar(extraT, x => hipotetico(x).rec[0].slice(0, 6)).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    p(`  Extra por familia del principal (4 dígitos): ${contar(extraT, x => (x.principal ?? 'sin principal').slice(0, 4)).slice(0, 20).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    p(`  Extra con principal sin código (null): ${extraT.filter(x => x.principal === null).length}`)
    p(`  De los extra en territorio: con algún 4322xx ${extraT.filter(tieneTelecom43).length} · con telecom fuerte ${extraT.filter(x => x.fuerte.length > 0).length} · con telecom estricto ${extraT.filter(x => esEstricto(textos.get(x.id) ?? '')).length}`)
    p('  Muestra de RUIDO (territorio, ≥$20M, sin léxico NEG ni telecom), hasta 40:')
    for (const x of extraTP.filter(x => !legitimo(x)).slice(0, 40)) p(`    · ${linea(x)}`)
    p('  Muestra de LEGÍTIMOS (territorio, ≥$20M), hasta 25:')
    for (const x of extraTP.filter(legitimo).slice(0, 25)) p(`    · ${linea(x)}`)

    // ── IDIGER ──────────────────────────────────────────────────────────────
    p(`\n── IDIGER ${REFERENCIA_PATRON}: las dos fases ──`)
    const filasId = await traer(`id_del_proceso in(${['CO1.REQ.11216558', 'CO1.REQ.11452254'].map(literalSoql).join(',')})`)
    registrar(filasId)
    const ID = procesar(filasId, opciones)
    expect(ID.length).toBe(2)
    for (const x of ID) {
      const h = hipotetico(x)
      p(`  ${x.id} · publicado ${x.doc.cronograma.publicacion ?? 'n/d'} · principal ${x.principal} · secundarios [${x.codigos.filter(c => c !== x.principal).join(',') || 'ninguno'}] · hoy: ${x.c.veredicto} (${x.c.senal}) · leyendo secundarios: ${h.ok ? 'SÍ (' + h.senal + ' por ' + h.rec.join(',') + ')' : 'NO'} · ${x.doc.entidad.departamento} · ${cop(x.doc.presupuesto_oficial)}`)
      const catPrinc = recon(x.principal ?? '')
      p(`     principal en catálogo: ${catPrinc ? 'sí' : 'no'} · secundarios en catálogo: [${x.codigos.filter(c => c !== x.principal && recon(c)).join(',') || 'ninguno'}] · 4322xx en algún código: [${x.codigos.filter(c => c.startsWith('4322')).join(',') || 'ninguno'}]`)
    }

    // ── (2) Subcódigos 4322xx ───────────────────────────────────────────────
    p('\n── (2) Subcódigos 4322xx, uno por uno ──')
    const filasV = await traer(`(starts_with(codigo_principal_de_categoria,'V1.43') OR categorias_adicionales like '%V143%') AND ${VENT} AND ${MOD}`)
    registrar(filasV)
    const V = procesar(filasV, opciones)
    const filasH = await traer(`(starts_with(codigo_principal_de_categoria,'V1.4322') OR categorias_adicionales like '%V14322%') AND ${MOD}`)
    registrar(filasH)
    const H = procesar(filasH, opciones)
    p(`Cosecha ventana (código 43 en cualquier posición): ${filasV.length} filas · ${V.length} procesos · histórico 4322xx: ${filasH.length} filas · ${H.length} procesos`)
    const est = (x: Proc) => esEstricto(textos.get(x.id) ?? '')
    const v4322 = V.filter(tieneTelecom43)
    p(`Procesos con algún 4322xx en la ventana: ${v4322.length} · con léxico fuerte ${v4322.filter(x => x.fuerte.length > 0).length} · estricto ${v4322.filter(est).length}`)
    const subcods = [...new Set(v4322.flatMap(x => x.codigos.filter(c => c.startsWith('4322'))))]
    const sub = (X: Proc[], c: string) => X.filter(x => x.codigos.includes(c))
    const nom = await nombres(subcods)
    p('Columnas: código · nombre · procesos/año (país) · territorio · fuerte · estricto · %fuerte · %estricto · PRINCIPAL año (país/territorio) · PRINCIPAL histórico (país) · histórico total (país) · histórico estricto · [leer solo el principal] recupera territorio ≥$20M (no persistidos hoy) · [leyendo cualquier posición] recupera territorio ≥$20M')
    const filasTabla: { c: string; n: number; est: number; fue: number; nH: number; estH: number }[] = []
    for (const c of subcods.sort((a, b) => sub(v4322, b).length - sub(v4322, a).length)) {
      const X = sub(v4322, c), XT = X.filter(x => x.enTerritorio)
      const XH = sub(H, c)
      const pr = X.filter(x => x.principal === c), prH = XH.filter(x => x.principal === c)
      const recP = pr.filter(x => x.enTerritorio && sobrePiso(x) && !x.capturado)
      const recA = X.filter(x => x.enTerritorio && sobrePiso(x) && !x.capturado)
      p(`  ${c} · ${nom.get(c) ?? nom.get(c.slice(0, 6)) ?? '(sin nombre)'} · ${X.length} · ${XT.length} · ${X.filter(x => x.fuerte.length > 0).length} · ${X.filter(est).length} · ${pct(X.filter(x => x.fuerte.length > 0).length, X.length)} · ${pct(X.filter(est).length, X.length)} · principal ${pr.length}/${pr.filter(x => x.enTerritorio).length} · principal hist ${prH.length} · hist ${XH.length} (estricto ${XH.filter(est).length}) · recupera(principal) ${recP.length} (estricto ${recP.filter(est).length}) · recupera(cualquiera) ${recA.length} (estricto ${recA.filter(est).length})`)
      filasTabla.push({ c, n: X.length, est: X.filter(est).length, fue: X.filter(x => x.fuerte.length > 0).length, nH: XH.length, estH: XH.filter(est).length })
    }
    for (const c of ['43222903', ...filasTabla.filter(f => f.n >= 1 && f.est / f.n >= 0.5).map(f => f.c)].filter((v, i, a) => a.indexOf(v) === i)) {
      const X = sub(v4322, c), XH = sub(H, c)
      p(`  Detalle ${c}: ventana país ${X.length} (estricto ${X.filter(est).length}, fuerte ${X.filter(x => x.fuerte.length > 0).length}) · ventana territorio ${X.filter(x => x.enTerritorio).length} (estricto ${X.filter(x => x.enTerritorio && est(x)).length}) · histórico país ${XH.length} (estricto ${XH.filter(est).length}) · histórico territorio ${XH.filter(x => x.enTerritorio).length} (estricto ${XH.filter(x => x.enTerritorio && est(x)).length})`)
      for (const x of X.slice(0, 12)) p(`     · ${linea(x)}`)
    }
    p('  Procesos 4322xx con léxico fuerte en la ventana (hasta 60), para juzgar «torre real» a mano:')
    for (const x of v4322.filter(x => x.fuerte.length > 0).slice(0, 60)) p(`    · ${est(x) ? '[E]' : '[ ]'} ${linea(x)}`)
    p('════════════════════════════════════════════════════════')
    console.log('\n' + L.join('\n') + '\n')
  }, 900_000)
})
