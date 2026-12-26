/**
 * SIPRA / SPT — ¿vale agregar estas dos siglas a `TERMINOS_TELECOM_ALTURAS`?
 *
 * MEDICIÓN DE SOLO LECTURA. No toca src/, no escribe en Firestore, no usa
 * credenciales: pide datos públicos a datos.gov.co y cuenta.
 *
 * LA DECISIÓN QUE ALIMENTA. Un proceso de Aerocivil «SPT y SIPRA regional
 * Nororiente» (~$510M) no lo pesca el radar porque su texto solo usa las
 * siglas. Antes de agregarlas al léxico hay que saber tres cosas, y cada
 * bloque del reporte responde una:
 *   (1) SIPRA y (2) SPT: cuántos procesos las traen como PALABRA COMPLETA, y
 *       cuántos de ésos son oficio de NEG (los lee una persona, ver el doc).
 *   (3) De los que el léxico haría coincidir, ¿cuántos YA traen un código
 *       aceptado? Solo ésos pueden entrar: la vía del léxico telecom exige
 *       código secundario Y texto. Los que no declaran ningún código aceptado
 *       siguen afuera aunque el término esté en la lista.
 *
 * POR QUÉ SE TRAE POR `like '%SIGLA%'` Y SE FILTRA EN CLIENTE POR TOKEN. El
 * servidor solo sabe de subcadenas; «SPT» está dentro de otras cadenas y de
 * códigos. La subcadena es un SUPERCONJUNTO del token, así que no se pierde
 * nada; el cliente se queda solo con los procesos donde la sigla es una
 * palabra completa tras `normalizarObjeto` (el mismo normalizador del radar).
 * El patrón es literal (un solo `%SIGLA%`): ningún comodín intermedio.
 *
 * POR QUÉ USA EL CRITERIO REAL. Toda fila pasa por `ingerirSecop()`; aquí no se
 * reimplementa el clasificador. Lo único hipotético es «¿y si la sigla fuera
 * término?», que se evalúa sobre la rama del código secundario leyendo
 * `origenEnSecundarios` del repo (dígitos, nunca literales: los códigos
 * secundarios vienen a veces con punto y a veces sin él).
 *
 * UNIDADES. Un proceso = un `id_del_proceso`. Un contrato = entidad +
 * `referencia_del_proceso` cortada en el primer « (» (los sufijos de fase
 * van entre paréntesis y partirían un mismo contrato en varios). Se reportan
 * las dos.
 *
 * CÓMO CORRERLO (desde la raíz del repo):
 *   npx vitest run --config vitest.sipra-spt.config.ts
 */
import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import {
  ingerirSecop, sePersiste, PISO_PRESUPUESTO_COP, bajoElPiso, type FilaSecop,
  origenEnSecundarios, categoriasSecundarias, origenCodigoNeg, CATEGORIA_SIN_CLASIFICAR,
} from '../../src/utils/sigp/secopMapeo'
import {
  TERMINOS_NEG, NEGATIVOS_NEG, VOCABULARIO_NEG_VERSION, normalizarObjeto,
  TERMINOS_TELECOM_ALTURAS,
} from '../../src/types/sigp/vocabularioNeg'
import {
  ENDPOINT_SECOP, MODALIDADES_INGESTA, DEPARTAMENTOS_INGESTA, clausulaIn, clausulaFechas,
} from '../../src/utils/sigp/secopConsulta'
import { esTerritorioNeg } from '../../src/utils/sigp/semaforo'

const DIAS_VENTANA = 365
const PAGINA = 25_000
const hash = (s: string) => createHash('sha1').update(s, 'utf8').digest('hex').slice(0, 8)
const cop = (n: number) => '$' + Math.round(n).toLocaleString('es-CO')

async function pedir(url: string): Promise<Response> {
  let ultimo: unknown
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url); return new Response(await r.text(), { status: r.status }) } catch (e) { ultimo = e }
  }
  throw ultimo
}
async function conteo(where: string): Promise<number> {
  const params = new URLSearchParams({ $select: 'count(*) as n', $where: where })
  const res = await pedir(`${ENDPOINT_SECOP}?${params}`)
  expect(res.status).toBe(200)
  return Number(((await res.json()) as { n: string }[])[0].n)
}
/** Cosecha paginada; afirma que se trajo todo lo que dice count(*). */
async function traer(where: string): Promise<FilaSecop[]> {
  const out: FilaSecop[] = []
  for (let offset = 0; ; offset += PAGINA) {
    const params = new URLSearchParams({ $where: where, $order: 'id_del_proceso ASC', $limit: String(PAGINA), $offset: String(offset) })
    const res = await pedir(`${ENDPOINT_SECOP}?${params}`)
    if (res.status !== 200) throw new Error(`SoQL ${res.status}: ${(await res.text()).slice(0, 300)}`)
    const lote = (await res.json()) as FilaSecop[]
    out.push(...lote)
    if (lote.length < PAGINA) break
  }
  expect(out.length, `cosecha truncada: ${where}`).toBe(await conteo(where))
  return out
}

const contratoDe = (entidad: string, ref: string) => `${entidad}|${ref.split(' (')[0].trim()}`
const esToken = (txt: string, sigla: string) => normalizarObjeto(txt).split(' ').includes(sigla)

type Grupo = 'A_principal_aceptado' | 'B_secundario_aceptado' | 'C1_sin_codigo' | 'C2_otro_codigo'
interface P {
  id: string; ref: string; contrato: string; entidad: string; depto: string; modalidad: string
  valor: number; principal: string | null; secundarios: string[]
  enDescripcion: boolean; enNombre: boolean
  nombre: string; objeto: string
  senal: string; persistido: boolean; enTerritorio: boolean
  grupo: Grupo; origenSec: string | null
  /** Hoy ya coincide el texto con el léxico telecom/NEG (antes de agregar la sigla). */
  textoHoy: boolean
}

function procesar(filas: FilaSecop[], sigla: string): P[] {
  const opciones = { terminos: TERMINOS_NEG, negativos: NEGATIVOS_NEG, vocabulario_version: VOCABULARIO_NEG_VERSION }
  const rep = ingerirSecop(filas, hash, opciones)
  const crudo = new Map<string, FilaSecop>()
  for (const f of filas) { const id = String(f.id_del_proceso ?? ''); if (id && !crudo.has(id)) crudo.set(id, f) }
  const salida: P[] = []
  for (const r of [...rep.registros, ...rep.registros_solo_refresco]) {
    const f = crudo.get(r.doc.id_secop); if (!f) continue
    const nombre = String(f.nombre_del_procedimiento ?? '')
    const desc = String(f.descripci_n_del_procedimiento ?? '')
    const enDescripcion = esToken(desc, sigla)
    const enNombre = esToken(nombre, sigla)
    if (!enDescripcion && !enNombre) continue
    const princ = r.doc.categoria_unspsc
    const secs = categoriasSecundarias(f)
    const sec = origenEnSecundarios(secs)
    const origenPrinc = origenCodigoNeg(princ)
    const sinCodigo = princ === null || princ === CATEGORIA_SIN_CLASIFICAR
    const grupo: Grupo = origenPrinc !== null ? 'A_principal_aceptado' : sec !== null ? 'B_secundario_aceptado' : sinCodigo ? 'C1_sin_codigo' : 'C2_otro_codigo'
    const c = r.meta.clasificacion
    salida.push({
      id: r.doc.id_secop, ref: r.doc.numero_proceso, contrato: contratoDe(r.doc.entidad.nombre, r.doc.numero_proceso),
      entidad: r.doc.entidad.nombre, depto: r.doc.entidad.departamento, modalidad: r.doc.modalidad,
      valor: r.doc.presupuesto_oficial, principal: princ, secundarios: secs, enDescripcion, enNombre, nombre, objeto: desc,
      senal: c.senal_previa ?? c.senal, persistido: sePersiste(c.veredicto), enTerritorio: esTerritorioNeg(r.doc.entidad.departamento),
      grupo, origenSec: sec ? `${sec.codigo}(${sec.origen})` : null, textoHoy: c.terminos.length > 0,
    })
  }
  return salida
}

const sobrePiso = (p: P) => p.valor >= PISO_PRESUPUESTO_COP
const suma = (xs: P[]) => xs.reduce((a, x) => a + (x.valor > 0 ? x.valor : 0), 0)
const contratos = (xs: P[]) => new Set(xs.map(x => x.contrato)).size
const cuenta = (xs: P[]) => `${xs.length} procesos · ${contratos(xs)} contratos · ${cop(suma(xs))}`
const linea = (p: P) => `${p.id} | ${p.entidad.slice(0, 45)} | ${p.depto} | ${p.modalidad.slice(0, 22)} | ${p.valor > 0 ? cop(p.valor) : 'sin valor'} | princ ${p.principal ?? '-'} sec[${p.secundarios.join(',')}] | grupo ${p.grupo} | hoy: ${p.senal}${p.persistido ? ' (PERSISTE)' : ''} | ${p.enDescripcion ? 'desc' : 'SOLO NOMBRE'} | ref ${p.ref.slice(0, 40)} | ${(p.objeto || p.nombre).replace(/\s+/g, ' ').slice(0, 260)}`

const PUESTA_TIERRA = /\b(TIERRA|TIERRAS|PUESTA|PARARRAYO|PARARRAYOS|ATERRIZ\w*|APANTALLAMIENTO)\b/
const GEOTECNIA = /\b(ENSAYOS?|PENETRACION|STANDARD|GEOTECNIC\w*|SUELOS?|SONDEOS?|PERFORACION\w*|SPT)\b.*\b(SUELOS?|GEOTECNIC\w*|PENETRACION|ENSAYOS?|PERFORACION\w*|SONDEOS?|CIMENTACION\w*)\b/

describe('SIPRA / SPT — medición', () => {
  it('mide y imprime', async () => {
    const ahora = new Date()
    const desde = new Date(ahora.getTime() - DIAS_VENTANA * 86_400_000).toISOString().slice(0, 10)
    const L: string[] = []
    const p = (s = '') => { L.push(s) }
    const MOD = clausulaIn('modalidad_de_contratacion', MODALIDADES_INGESTA)
    const VENT = clausulaFechas(desde, null, false)!
    p('════════ SIPRA / SPT — MEDICIÓN ════════')
    p(`Medición: ${ahora.toISOString()} · ventana ${DIAS_VENTANA} días (${desde}) sobre ${VENT}`)
    p(`Léxico NEG ${VOCABULARIO_NEG_VERSION} · TERMINOS_TELECOM_ALTURAS: ${TERMINOS_TELECOM_ALTURAS.length} términos · piso ${cop(PISO_PRESUPUESTO_COP)}`)
    p(`Territorio: ${DEPARTAMENTOS_INGESTA.join(' + ')} (se cosecha todo el país y se filtra en cliente con esTerritorioNeg)`)
    p(`Modalidades: ${MODALIDADES_INGESTA.join(' | ')}`)
    p(`Unidad contrato = entidad + referencia cortada en el primer « (»`)

    const universo = await conteo(`${VENT} AND ${MOD}`)
    p(`Control: filas del universo (ventana, 4 modalidades, país): ${universo}`)
    expect(universo).toBeGreaterThan(1000)

    const todos = new Map<string, P>()
    for (const sigla of ['SIPRA', 'SPT']) {
      const where = `${VENT} AND ${MOD} AND (upper(nombre_del_procedimiento) like '%${sigla}%' OR upper(descripci_n_del_procedimiento) like '%${sigla}%')`
      const filas = await traer(where)
      const P = procesar(filas, sigla)
      const subcadena = new Set(filas.map(f => String(f.id_del_proceso))).size
      p(`\n════ ${sigla} ════`)
      p(`Filas con la subcadena «${sigla}» (nombre o descripción): ${filas.length} · procesos distintos ${subcadena} · de ellos con la sigla como TOKEN: ${P.length}  (falsos positivos por subcadena descartados: ${subcadena - P.length})`)
      // Ejemplos de subcadenas que NO son token
      const tokIds = new Set(P.map(x => x.id))
      const falsos = filas.filter(f => !tokIds.has(String(f.id_del_proceso))).slice(0, 6)
      for (const f of falsos) {
        const t = `${f.nombre_del_procedimiento ?? ''} ${f.descripci_n_del_procedimiento ?? ''}`
        const m = normalizarObjeto(t).split(' ').filter(w => w.includes(sigla))
        p(`   subcadena no-token: [${[...new Set(m)].join(',')}]`)
      }
      const T = P.filter(x => x.enTerritorio)
      const TP = T.filter(sobrePiso)
      p(`Todo el país: ${cuenta(P)}`)
      p(`En territorio: ${cuenta(T)} · sobre el piso: ${cuenta(TP)} · sin valor: ${T.filter(x => !(x.valor > 0)).length} · bajo el piso: ${T.filter(x => bajoElPiso(x.valor)).length}`)
      p(`Sobre el piso y en territorio, la sigla SOLO en el nombre (el radar lee la descripción): ${TP.filter(x => !x.enDescripcion).length}`)
      p(`Reparto por grupo de código (territorio ∧ ≥ piso):`)
      for (const g of ['A_principal_aceptado', 'B_secundario_aceptado', 'C1_sin_codigo', 'C2_otro_codigo'] as Grupo[]) {
        const G = TP.filter(x => x.grupo === g)
        p(`   ${g}: ${cuenta(G)} · el radar HOY los persiste: ${G.filter(x => x.persistido).length}`)
      }
      p(`Listado completo (territorio ∧ ≥ piso) ${sigla}:`)
      for (const x of TP) p(`  · ${linea(x)}`)
      p(`Listado en territorio bajo el piso o sin valor (${T.length - TP.length}):`)
      for (const x of T.filter(y => !sobrePiso(y))) p(`  · ${linea(x)}`)
      const F = P.filter(x => !x.enTerritorio && sobrePiso(x))
      p(`Fuera de territorio ≥ piso: ${cuenta(F)} · por depto: ${[...F.reduce((m, x) => m.set(x.depto, (m.get(x.depto) ?? 0) + 1), new Map<string, number>())].map(([k, n]) => `${k} ${n}`).join(' · ')}`)
      for (const x of F) p(`  · fuera de territorio: ${linea(x)}`)
      if (sigla === 'SPT') {
        const tierra = TP.filter(x => PUESTA_TIERRA.test(normalizarObjeto(`${x.nombre} ${x.objeto}`)))
        const geo = TP.filter(x => GEOTECNIA.test(normalizarObjeto(`${x.nombre} ${x.objeto}`)))
        const ambos = TP.filter(x => tierra.includes(x) && geo.includes(x))
        p(`Heurística (revisar a mano; el doc usa la lectura de los objetos): puesta a tierra ${tierra.length} · geotecnia ${geo.length} · en ambos ${ambos.length} · en ninguno ${TP.filter(x => !tierra.includes(x) && !geo.includes(x)).length}`)
      }
      for (const x of P) todos.set(`${sigla}|${x.id}`, x)
    }

    // ── Caso patrón y Aerocivil ──
    p('\n════ AEROCIVIL / caso de los $510M (todo país, ambas siglas, cualquier valor) ════')
    for (const [k, x] of todos) if (/AERON|AEROCIVIL/i.test(x.entidad)) p(`  · [${k.split('|')[0]}] ${linea(x)}`)

    // ── Punto 3 ──
    p('\n════ (3) LA PREGUNTA DE FONDO ════')
    for (const sigla of ['SIPRA', 'SPT', 'AMBAS (unión por id)']) {
      const X = sigla.startsWith('AMBAS')
        ? [...new Map([...todos].map(([, v]) => [v.id, v])).values()]
        : [...todos].filter(([k]) => k.startsWith(sigla + '|')).map(([, v]) => v)
      const TP = X.filter(x => x.enTerritorio && sobrePiso(x) && x.enDescripcion)
      p(`\n── ${sigla} (territorio ∧ ≥ piso ∧ sigla en la descripción) ──  total ${cuenta(TP)}`)
      p(`  A. principal ya aceptado → ya persisten por código, el texto no decide: ${cuenta(TP.filter(x => x.grupo === 'A_principal_aceptado'))}`)
      const B = TP.filter(x => x.grupo === 'B_secundario_aceptado')
      p(`  B. secundario aceptado → ENTRARÍAN como «codigo_en_secundarios» al coincidir el texto: ${cuenta(B)} · de ellos ya coinciden hoy sin la sigla: ${B.filter(x => x.persistido).length}`)
      const C1 = TP.filter(x => x.grupo === 'C1_sin_codigo'), C2 = TP.filter(x => x.grupo === 'C2_otro_codigo')
      p(`  C1. sin código alguno (principal vacío/UNSPECIFIED, sin secundario aceptado): ${cuenta(C1)} — la vía telecom NO se consulta aquí (solo en la rama del secundario)`)
      p(`  C2. código principal de otra familia y ningún secundario aceptado: ${cuenta(C2)}`)
      p(`  → «con código aceptado» (A+B): ${cuenta([...TP.filter(x => x.grupo === 'A_principal_aceptado'), ...B])}`)
      p(`  → «sin ningún código aceptado» (C1+C2): ${cuenta([...C1, ...C2])}`)
      for (const [t, G] of [['A', TP.filter(x => x.grupo === 'A_principal_aceptado')], ['B', B], ['C1', C1], ['C2', C2]] as [string, P[]][]) {
        p(`  Lista ${t}:`)
        for (const x of G) p(`    · ${linea(x)}`)
      }
    }
    const salida = L.join('\n')
    console.log('\n' + salida)
    const fs = await import('node:fs')
    fs.writeFileSync(process.env.SALIDA_MEDICION ?? 'sipra-spt.salida.txt', salida)
  }, 900_000)
})
