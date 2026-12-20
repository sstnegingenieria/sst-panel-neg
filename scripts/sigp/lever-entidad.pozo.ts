/**
 * LEVER POR ENTIDAD DE CONFIANZA — la medición detrás de `docs/lever-por-entidad-medicion.md`.
 *
 * PREGUNTA. Hoy el radar descarta un proceso cuyo código principal está fuera de
 * familia y que no declara NINGÚN código secundario aceptado (`codigo_fuera_de_familia`),
 * aunque su TEXTO hable el idioma de NEG (léxico de edificaciones o léxico de
 * telecom/alturas). ¿Cuántos son al año, qué entidades los concentran y qué
 * serían si se rescataran como `probable`?
 *
 * POR QUÉ NO REIMPLEMENTA NADA. Toda fila pasa por `ingerirSecop()`; el escape se
 * define con la señal que el CLASIFICADOR produce (`senal_previa ?? senal ===
 * 'codigo_fuera_de_familia'`) y el texto se decide con `coincideVocabulario` y
 * `coincideTelecomAlturas`, las funciones reales. Aquí solo se traen filas, se
 * agrupan y se cuentan (reimplementar el criterio es el defecto «A.2b»).
 *
 * POR QUÉ COSECHA TODO EL TERRITORIO Y NO POR TEXTO. El léxico de NEG incluye
 * unigramas genéricos (OBRAS, ADECUACION, MANTENIMIENTOS, INFRAESTRUCTURA…): no
 * existe una cláusula `like` que los acote sin quedarse corta. Como el universo
 * territorio × ventana × 4 modalidades cabe en una cosecha completa, se trae
 * ENTERO (verificado contra `count(*)`: la prueba falla si se trunca) y el texto
 * se filtra en cliente. Así la cobertura de la cosecha es 100 % de lo que el
 * feed entrega, y la cobertura por texto deja de ser un límite.
 *
 * TRAMPAS RESPETADAS (todas medidas antes): comparar DÍGITOS del código y no el
 * literal (`origenEnSecundarios`); contar contratos cortando la referencia en el
 * primer « (» (las fases triplican); leer el campo que lee el clasificador
 * (`descripci_n_del_procedimiento`); no usar comodines intermedios en SoQL.
 *
 * POR QUÉ NO ESTÁ EN LA SUITE. Sale a la red y cambia a diario. Config propia.
 *
 *   npx vitest run --config vitest.lever.config.ts
 *
 * Variable opcional LEVER_SALIDA = ruta absoluta donde volcar el informe y el JSON.
 */
import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import {
  ingerirSecop, PISO_PRESUPUESTO_COP, type FilaSecop, origenEnSecundarios,
  categoriasSecundarias, CAMPO_SECOP,
} from '../../src/utils/sigp/secopMapeo'
import {
  TERMINOS_NEG, NEGATIVOS_NEG, VOCABULARIO_NEG_VERSION, TERMINOS_TELECOM_ALTURAS,
  coincideVocabulario, coincideTelecomAlturas, normalizarObjeto,
} from '../../src/types/sigp/vocabularioNeg'
import {
  ENDPOINT_SECOP, MODALIDADES_INGESTA, DEPARTAMENTOS_INGESTA, clausulaIn, EXPR_FECHA_VENTANA,
} from '../../src/utils/sigp/secopConsulta'
import { esTerritorioNeg } from '../../src/utils/sigp/semaforo'

const DIAS_VENTANA = 365
const PAGINA = 10_000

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

interface Proc {
  id: string
  /** Referencia SIN sufijos de fase (cortada en el primer « (»). */
  ref: string
  entidad: string
  nit: string
  depto: string
  modalidad: string
  presupuesto: number
  objeto: string
  principal: string | null
  secundarios: string[]
  senal: string
  veredicto: string
  enTerritorio: boolean
  neg: string[]
  negBloqueo: string | null
  tel: string[]
}

const cortarRef = (r: string) => r.split(' (')[0].trim()
const claveContrato = (p: Proc) => `${p.nit || p.entidad}|${p.ref}`

function procesar(filas: FilaSecop[]): Proc[] {
  const opciones = { terminos: TERMINOS_NEG, negativos: NEGATIVOS_NEG, vocabulario_version: VOCABULARIO_NEG_VERSION }
  const rep = ingerirSecop(filas, hash, opciones)
  const crudo = new Map<string, FilaSecop>()
  for (const f of filas) { const id = String(f.id_del_proceso ?? ''); if (id && !crudo.has(id)) crudo.set(id, f) }
  const salida: Proc[] = []
  for (const r of [...rep.registros, ...rep.registros_solo_refresco]) {
    const f = crudo.get(r.doc.id_secop)
    if (!f) continue
    const c = r.meta.clasificacion
    // El texto se evalúa con las funciones reales, sobre el MISMO campo que lee el clasificador.
    const v = coincideVocabulario(r.doc.objeto, TERMINOS_NEG, NEGATIVOS_NEG)
    const t = coincideTelecomAlturas(r.doc.objeto)
    salida.push({
      id: r.doc.id_secop,
      ref: cortarRef(String(f[CAMPO_SECOP.numero_proceso] ?? '')),
      entidad: r.doc.entidad.nombre, nit: r.doc.entidad.nit,
      depto: r.doc.entidad.departamento, modalidad: r.doc.modalidad,
      presupuesto: r.doc.presupuesto_oficial, objeto: r.doc.objeto,
      principal: r.doc.categoria_unspsc, secundarios: categoriasSecundarias(f),
      senal: c.senal_previa ?? c.senal, veredicto: c.veredicto,
      enTerritorio: esTerritorioNeg(r.doc.entidad.departamento),
      neg: v.coincide ? v.terminos : [], negBloqueo: v.bloqueado_por, tel: t.terminos,
    })
  }
  return salida
}

const sobrePiso = (p: Proc) => p.presupuesto >= PISO_PRESUPUESTO_COP
const hayTexto = (p: Proc) => p.neg.length > 0 || p.tel.length > 0
/** El escape: el CÓDIGO descartó (principal fuera de familia, sin secundario aceptado) y el TEXTO habla NEG. */
const esEscape = (p: Proc) => p.enTerritorio && sobrePiso(p) && p.senal === 'codigo_fuera_de_familia' && hayTexto(p)
const contratos = (S: Proc[]) => new Set(S.map(claveContrato)).size
/** Presupuesto por contrato: el MÁXIMO entre sus fases (cada fase repite el valor; sumarlas lo triplica). */
function presupuestoContratos(S: Proc[]): number {
  const m = new Map<string, number>()
  for (const p of S) m.set(claveContrato(p), Math.max(m.get(claveContrato(p)) ?? 0, p.presupuesto))
  return [...m.values()].reduce((a, b) => a + b, 0)
}
const recorte = (s: string, n = 200) => (s.length > n ? s.slice(0, n) + '…' : s)
const nombreNorm = (s: string) => normalizarObjeto(s)

describe('lever por entidad — medición', () => {
  it('mide y imprime', async () => {
    const ahora = new Date()
    const desde = new Date(ahora.getTime() - DIAS_VENTANA * 86_400_000).toISOString().slice(0, 10)
    const L: string[] = []
    const p = (s = '') => { L.push(s) }

    p('════════ LEVER POR ENTIDAD DE CONFIANZA — MEDICIÓN ════════')
    p(`Medición:    ${ahora.toISOString()}`)
    p(`Ventana:     ${EXPR_FECHA_VENTANA} >= ${desde} (${DIAS_VENTANA} días)`)
    p(`Léxico NEG:  ${VOCABULARIO_NEG_VERSION} (${TERMINOS_NEG.length} términos; negativos: ${NEGATIVOS_NEG.join(', ')})`)
    p(`Léxico telecom/alturas: ${TERMINOS_TELECOM_ALTURAS.length} términos`)
    p(`Territorio:  ${DEPARTAMENTOS_INGESTA.join(' + ')} · Modalidades: ${MODALIDADES_INGESTA.join(' | ')}`)
    p(`Piso: ${cop(PISO_PRESUPUESTO_COP)}`)

    const MOD = clausulaIn('modalidad_de_contratacion', MODALIDADES_INGESTA)
    const TERR = clausulaIn('departamento_entidad', DEPARTAMENTOS_INGESTA)
    const VENT = `${EXPR_FECHA_VENTANA} >= '${desde}T00:00:00'`
    const where = `${TERR} AND ${MOD} AND ${VENT}`

    // Controles de tilde: si alguna modalidad/departamento da 0, el literal está mal.
    p('\n── Controles (cada uno debe dar > 0; si da 0 es la tilde) ──')
    for (const m of MODALIDADES_INGESTA) p(`  modalidad ${m}: ${await conteoTotal(`${TERR} AND ${VENT} AND ${clausulaIn('modalidad_de_contratacion', [m])}`)}`)
    for (const d of DEPARTAMENTOS_INGESTA) p(`  departamento ${d}: ${await conteoTotal(`${clausulaIn('departamento_entidad', [d])} AND ${MOD} AND ${VENT}`)}`)
    const total = await conteoTotal(where)
    expect(total).toBeGreaterThan(0)
    p(`  filas del universo (territorio × 4 modalidades × ventana): ${total}`)
    p(`  filas del territorio × modalidades SIN fecha alguna (fuera de la ventana por construcción): ${await conteoTotal(`${TERR} AND ${MOD} AND ${EXPR_FECHA_VENTANA} IS NULL`)}`)

    const filas = await traer(where)
    const cliTerr = filas.filter(f => esTerritorioNeg(String(f.departamento_entidad ?? ''))).length
    p(`Cosecha COMPLETA: ${filas.length} filas (== count(*)) · control de territorio cliente ${cliTerr} de ${filas.length}`)
    expect(cliTerr).toBe(filas.length)

    const P = procesar(filas)
    p(`Procesos (ids distintos) en el universo: ${P.length} · contratos (referencia sin fase): ${contratos(P)}`)
    p(`Por señal del clasificador (todo el universo): ${contar(P, x => x.senal).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    const pSobre = P.filter(sobrePiso)
    p(`Sobre el piso ≥${cop(PISO_PRESUPUESTO_COP)}: ${frac(pSobre.length, P.length)} procesos`)
    p(`Hoy persistidos (si/probable), sobre el piso: ${pSobre.filter(x => x.veredicto !== 'no').length}`)

    // ── (1) El universo del escape ─────────────────────────────────────────
    const E = P.filter(esEscape)
    const eNeg = E.filter(x => x.neg.length > 0), eTel = E.filter(x => x.tel.length > 0)
    const eSoloNeg = E.filter(x => x.neg.length > 0 && x.tel.length === 0)
    const eSoloTel = E.filter(x => x.neg.length === 0 && x.tel.length > 0)
    const eAmbos = E.filter(x => x.neg.length > 0 && x.tel.length > 0)
    p('\n── (1) EL ESCAPE: territorio ∧ ≥$20M ∧ senal codigo_fuera_de_familia ∧ texto NEG o telecom/alturas ──')
    p(`TOTAL: ${E.length} procesos (fases/ids) · ${contratos(E)} contratos · presupuesto por contrato ${cop(presupuestoContratos(E))}`)
    p(`  texto NEG (con negativos): ${eNeg.length} procesos · ${contratos(eNeg)} contratos`)
    p(`  texto telecom/alturas:     ${eTel.length} procesos · ${contratos(eTel)} contratos`)
    p(`  solo NEG: ${eSoloNeg.length}p/${contratos(eSoloNeg)}c · solo telecom: ${eSoloTel.length}p/${contratos(eSoloTel)}c · ambos: ${eAmbos.length}p/${contratos(eAmbos)}c`)
    // Control: ninguno debe tener un secundario aceptado (si no, el clasificador lo habría rescatado).
    const conSecAceptado = E.filter(x => origenEnSecundarios(x.secundarios) !== null)
    p(`Control: del escape, con secundario aceptado (debe ser 0): ${conSecAceptado.length}`)
    expect(conSecAceptado.length).toBe(0)
    p(`Control: texto vetado por negativo (NEG coincidió pero bloqueó), con código fuera de familia y ≥$20M: ${P.filter(x => x.enTerritorio && sobrePiso(x) && x.senal === 'codigo_fuera_de_familia' && x.negBloqueo && x.neg.length === 0 && x.tel.length === 0).length}`)
    p(`Sin código principal (UNSPECIFIED), territorio ≥$20M: ${P.filter(x => x.enTerritorio && sobrePiso(x) && x.principal === null).length} (esos ya entran por texto; no son escape)`)
    p(`Por familia del código principal (2 dígitos), procesos del escape: ${contar(E, x => (x.principal ?? 'sin').replace(/^V1\.?/, '').slice(0, 2)).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    p(`Términos NEG más frecuentes en el escape: ${contar(E.flatMap(x => x.neg.map(t => ({ t }))), x => x.t).slice(0, 15).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    p(`Términos telecom/alturas en el escape: ${contar(E.flatMap(x => x.tel.map(t => ({ t }))), x => x.t).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    p(`Por modalidad: ${contar(E, x => x.modalidad).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    p(`Por departamento: ${contar(E, x => x.depto).map(([k, n]) => `${k} ${n}`).join(' · ')}`)

    // ── (2) Por entidad ─────────────────────────────────────────────────────
    // Agrupar por NIT cuando viene (une variantes de escritura); sin NIT, por nombre normalizado.
    const claveEnt = (x: Proc) => x.nit && x.nit !== '' ? `NIT ${x.nit}` : `NOM ${nombreNorm(x.entidad)}`
    const porEnt = new Map<string, Proc[]>()
    for (const x of E) { const a = porEnt.get(claveEnt(x)) ?? []; a.push(x); porEnt.set(claveEnt(x), a) }
    const ents = [...porEnt.entries()].map(([k, S]) => ({
      k, S, c: contratos(S), pc: presupuestoContratos(S),
      nombres: contar(S, x => x.entidad), tel: S.filter(x => x.tel.length > 0),
    })).sort((a, b) => b.c - a.c || b.S.length - a.S.length)
    p(`\n── (2) POR ENTIDAD (agrupadas por NIT; ${ents.length} entidades) — ordenadas por contratos ──`)
    p('contratos · procesos · presupuesto(contratos) · con léxico telecom (p) · entidad [NIT] · variantes de nombre')
    for (const e of ents.slice(0, 40)) {
      p(`  ${e.c} · ${e.S.length} · ${cop(e.pc)} · ${e.tel.length} · ${e.nombres[0][0]} [${e.k}]${e.nombres.length > 1 ? ' · VARIANTES: ' + e.nombres.map(([n, c]) => `${n} (${c})`).join(' | ') : ''}`)
    }
    p('\nEjemplos de objeto (3 por entidad, top 25):')
    for (const e of ents.slice(0, 25)) {
      p(`  ■ ${e.nombres[0][0]} [${e.k}]`)
      const vistos = new Set<string>()
      for (const x of e.S) { if (vistos.size >= 3) break; if (vistos.has(x.ref)) continue; vistos.add(x.ref); p(`      · ${x.ref} · ${cop(x.presupuesto)} · NEG[${x.neg.join(',')}] TEL[${x.tel.join(',')}] · ${recorte(x.objeto, 220)}`) }
    }
    // Entidades con variantes de nombre en TODO el universo (no solo en el escape), por NIT.
    const nombresPorNit = new Map<string, Set<string>>()
    for (const x of P) { if (!x.nit) continue; const s = nombresPorNit.get(x.nit) ?? new Set(); s.add(x.entidad); nombresPorNit.set(x.nit, s) }
    const nitsEscape = new Set(E.map(x => x.nit))
    p('\nNITs del escape con más de un nombre en el dataset (variantes de escritura):')
    for (const nit of nitsEscape) { const s = nombresPorNit.get(nit); if (s && s.size > 1) p(`  NIT ${nit}: ${[...s].join(' | ')}`) }
    const sinNit = E.filter(x => !x.nit)
    p(`Procesos del escape sin NIT: ${sinNit.length}`)

    // ── (3) Aerocivil ───────────────────────────────────────────────────────
    const esAero = (x: Proc) => /AERONAUTICA CIVIL|AEROCIVIL|AERONAUTICA/.test(nombreNorm(x.entidad))
    const aeroTodo = P.filter(esAero)
    p('\n── (3) AEROCIVIL ──')
    p(`Nombres de entidad que contienen AERONAUTICA/AEROCIVIL en el universo: ${contar(aeroTodo, x => `${x.entidad} [NIT ${x.nit}]`).map(([k, n]) => `${k}: ${n}p`).join(' | ')}`)
    p(`Universo Aerocivil: ${aeroTodo.length} procesos / ${contratos(aeroTodo)} contratos · ≥$20M: ${aeroTodo.filter(sobrePiso).length}p · por señal: ${contar(aeroTodo, x => `${x.senal}/${x.veredicto}`).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    const aeroE = E.filter(esAero)
    p(`Aerocivil en el ESCAPE: ${aeroE.length} procesos · ${contratos(aeroE)} contratos · ${cop(presupuestoContratos(aeroE))}`)
    const sipra = aeroTodo.filter(x => /SIPRA|PUESTA A TIERRA/.test(nombreNorm(x.objeto)))
    p(`Aerocivil con SIPRA o PUESTA A TIERRA en el objeto (todas las sobre-piso o no): ${sipra.length}p/${contratos(sipra)}c`)
    for (const x of sipra) p(`   · ${x.id} · ${x.ref} · ${cop(x.presupuesto)} · ${x.depto} · ${x.modalidad} · ${x.senal}/${x.veredicto} · principal ${x.principal} sec[${x.secundarios.join(',')}] · NEG[${x.neg.join(',')}] TEL[${x.tel.join(',')}] · ${recorte(x.objeto, 260)}`)
    p('Listado completo Aerocivil en el escape:')
    for (const x of aeroE) p(`   · ${x.id} · ${x.ref} · ${cop(x.presupuesto)} · ${x.depto} · ${x.modalidad} · principal ${x.principal} sec[${x.secundarios.join(',')}] · NEG[${x.neg.join(',')}] TEL[${x.tel.join(',')}] · ${recorte(x.objeto, 300)}`)

    // ── Volcado completo del escape para clasificarlo a mano ────────────────
    p('\n── VOLCADO COMPLETO DEL ESCAPE (para lectura): entidad · ref · $ · principal · NEG · TEL · objeto ──')
    for (const e of ents) {
      p(`■ ${e.nombres[0][0]} [${e.k}] · ${e.c}c/${e.S.length}p`)
      for (const x of e.S) p(`   · ${x.id} · ${x.ref} · ${cop(x.presupuesto)} · ${x.principal} · NEG[${x.neg.join(',')}] TEL[${x.tel.join(',')}] · ${recorte(x.objeto, 300)}`)
    }

    const salida = process.env.LEVER_SALIDA
    const texto = L.join('\n')
    console.log(texto)
    if (salida) {
      writeFileSync(`${salida}/lever-informe.txt`, texto, 'utf8')
      writeFileSync(`${salida}/lever-escape.json`, JSON.stringify(E, null, 1), 'utf8')
    }
  })
})
