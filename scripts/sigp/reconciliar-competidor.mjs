#!/usr/bin/env node
/**
 * RECONCILIACIÓN DEL COMPETIDOR — por qué dos cifras verdaderas no coinciden,
 * y qué habría traído el radar de todo su histórico.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * CUENTA: ninguna. Este acto NO toca Firebase y NO escribe nada.
 * Lee tres conjuntos PÚBLICOS de datos.gov.co por HTTP anónimo:
 *   · `p6dx-8zbt`  Procesos de Contratación SECOP II  (lo ADJUDICADO)
 *   · `jbjy-vk9h`  Contratos Electrónicos SECOP II    (lo FIRMADO)
 *   · `hgi6-6wh3`  Proponentes por Proceso SECOP II   (quién se presentó)
 * Recalculable con un comando: el resultado cambia con la fuente, no con un
 * archivo guardado. Cada número sale con la FECHA DE MEDICIÓN al lado.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * NO TOCA LOS FILTROS NI EL SEMÁFORO. Los importa y los aplica tal como están
 * en `main`; si un número de acá incomoda, se discute el criterio, no se ajusta
 * el instrumento desde un script de medición.
 *
 * EL COMPETIDOR NO SE NOMBRA. Entra por `--nit` y el informe lo rotula «el
 * competidor», igual que `medir-competidor.mjs`.
 *
 * USO
 *   node <vite-node> scripts/sigp/reconciliar-competidor.mjs --nit <digitos>
 *   ... --meses 12 --json <ruta>
 *
 * ── LAS DOS CIFRAS QUE NO COINCIDEN, Y POR QUÉ ─────────────────────────────
 * «Lo que ganó el competidor en el último año» tiene DOS respuestas correctas:
 *   · ADJUDICADO  → `p6dx-8zbt`.`valor_total_adjudicacion`, reloj
 *     `fecha_adjudicacion`. Es la decisión del proceso.
 *   · FIRMADO     → `jbjy-vk9h`.`valor_del_contrato`, reloj `fecha_de_firma`.
 *     Es el contrato, y puede diferir del valor adjudicado.
 * Este script imprime las dos, con su conjunto, su campo y su reloj — para que
 * nadie vuelva a restarlas creyendo que una está mal.
 */

import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

import { clasificarProceso, MODALIDAD_SECOP, norm } from '../../src/utils/sigp/secopMapeo.ts'
import { TERMINOS_NEG, NEGATIVOS_NEG, VOCABULARIO_NEG_VERSION }
  from '../../src/types/sigp/vocabularioNeg.ts'
import { MODALIDADES_INGESTA } from '../../src/utils/sigp/secopConsulta.ts'
import { esTerritorioNeg, DEPARTAMENTOS_NEG, calcularSemaforo, SEMAFORO_VERSION }
  from '../../src/utils/sigp/semaforo.ts'

const PROCESOS = 'https://www.datos.gov.co/resource/p6dx-8zbt.json'
const CONTRATOS = 'https://www.datos.gov.co/resource/jbjy-vk9h.json'
const PROPONENTES = 'https://www.datos.gov.co/resource/hgi6-6wh3.json'
const NIT_AUSENTE = 'No Definido'

/** NIT de NEG Ingeniería S.A.S. BIC, como lo publica SECOP (9 dígitos). */
const NIT_NEG_DEFAULT = '900975870'

/**
 * Las modalidades NORMALIZADAS que el universo de ingesta del radar abarca.
 * Derivadas de `MODALIDADES_INGESTA` con el mismo mapa que usa la ingesta — no
 * una segunda lista. Hace falta normalizar porque el conjunto de CONTRATOS
 * escribe la modalidad distinto que el de PROCESOS: por ejemplo
 * 'Contratación régimen especial' sin el '(con ofertas)' del proceso.
 */
const MODALIDADES_INGESTA_NORM = new Set(
  MODALIDADES_INGESTA.map((m) => MODALIDAD_SECOP[norm(m)]).filter(Boolean))

/** Modalidad normalizada de una cadena de cualquiera de los dos conjuntos. */
const modalidadDe = (crudo) => MODALIDAD_SECOP[norm(crudo ?? '')] ?? 'otra'

const arg = (n, def = null) => {
  const i = process.argv.indexOf(n)
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1] : def
}
const mil = (n) => n === null || n === undefined || n === '' ? '—' : Number(n).toLocaleString('es-CO')
const pesos = (n) => `$ ${mil(Math.round(Number(n) || 0))}`
const pct = (a, b) => b ? `${((100 * a) / b).toFixed(1)} % (${mil(a)} de ${mil(b)})` : `— (0 de 0)`
const esc = (s) => String(s).replace(/'/g, "''")
const lote = (xs) => xs.map((x) => `'${esc(x)}'`).join(',')

async function consultar(base, query) {
  const url = `${base}?$query=${encodeURIComponent(query)}`
  let ultimo
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'reconciliar/1.0' } })
      if (!r.ok) { ultimo = `HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`; continue }
      return await r.json()
    } catch (e) { ultimo = String(e) }
  }
  throw new Error(`consulta fallida tras 4 intentos — ${ultimo}\n  query: ${query}`)
}

// ── 0 · Parámetros y sello de la medición ───────────────────────────────────
const crudoNit = arg('--nit')
if (!crudoNit) {
  console.log(`\nFALTA EL NIT del competidor.\n` +
    `  node <vite-node> scripts/sigp/reconciliar-competidor.mjs --nit 900123456\n` +
    `Solo dígitos, sin puntos y sin dígito de verificación.\n`)
  process.exit(2)
}
const NIT = String(crudoNit).replace(/[^0-9]/g, '').replace(/^(\d{9})\d$/, '$1')
const NIT_NEG = String(arg('--nit-neg', NIT_NEG_DEFAULT)).replace(/[^0-9]/g, '')
const MESES = Number(arg('--meses', '12'))
const MEDIDO_EN = new Date().toISOString()
const HOY = MEDIDO_EN.slice(0, 10)
const d0 = new Date(); d0.setMonth(d0.getMonth() - MESES)
const DESDE = d0.toISOString().slice(0, 10)
const sello = `[medido ${HOY}]`

console.log('\n═══════════════════════════════════════════════════════════════')
console.log('  RECONCILIACIÓN DEL COMPETIDOR  ·  solo lectura, fuente abierta')
console.log(`  medido el ${HOY}  ·  ventana de 12 meses: ${DESDE} → ${HOY}`)
console.log(`  léxico ${VOCABULARIO_NEG_VERSION} · semáforo ${SEMAFORO_VERSION}`)
console.log(`  universo de ingesta: ${[...MODALIDADES_INGESTA_NORM].join(', ')}`)
console.log(`  territorio: ${DEPARTAMENTOS_NEG.join(' + ')}`)
console.log('═══════════════════════════════════════════════════════════════')

// ── Adjudicaciones por NIT + por nombre CORROBORADO ─────────────────────────
// Método documentado en `scripts/sigp/medir-competidor.mjs` y en
// `docs/medicion-competidor.md`: `nit_del_proveedor_adjudicado` viene vacío en
// más de la mitad de las filas adjudicadas, así que el lado de adjudicaciones
// se empareja por nombre DERIVADO del NIT y se corrobora proceso por proceso.
const CAMPOS_ADJ =
  `SELECT id_del_proceso AS id, referencia_del_proceso AS referencia,` +
  ` entidad, departamento_entidad AS depto, ciudad_entidad AS ciudad,` +
  ` modalidad_de_contratacion AS modalidad, descripci_n_del_procedimiento AS objeto,` +
  ` codigo_principal_de_categoria AS categoria, valor_total_adjudicacion AS valor,` +
  ` fecha_adjudicacion AS fecha, urlproceso.url AS url`

async function adjudicacionesDe(nit) {
  const porNit = await consultar(PROCESOS,
    `${CAMPOS_ADJ} WHERE nit_del_proveedor_adjudicado='${nit}'` +
    ` |> SELECT * ORDER BY fecha DESC LIMIT 20000`)
  const grafias = await consultar(PROPONENTES,
    `SELECT proveedor AS nom, count(1) AS n WHERE nit_proveedor='${nit}'` +
    ` GROUP BY proveedor |> SELECT nom, n ORDER BY n DESC LIMIT 10`)
  const prefijoAscii = (s) => {
    let out = ''
    for (const ch of String(s).toUpperCase()) { if (ch.charCodeAt(0) > 127) break; out += ch }
    return out.trim()
  }
  const prefijos = [...new Set(grafias.map((g) => prefijoAscii(g.nom))
    .filter((p) => p.length >= 12 && !p.includes('%') && !p.includes('_')))]
  let corroborados = new Set(), candidatos = []
  if (prefijos.length) {
    const cond = prefijos.map((p) => `upper(nombre_del_proveedor) LIKE '${esc(p)}%'`).join(' OR ')
    const nombres = (await consultar(PROCESOS,
      `SELECT nombre_del_proveedor AS nom WHERE adjudicado='Si' AND (${cond})` +
      ` GROUP BY nombre_del_proveedor |> SELECT nom LIMIT 50`)).map((x) => x.nom)
    if (nombres.length) {
      candidatos = (await consultar(PROCESOS,
        `SELECT id_del_proceso AS id WHERE adjudicado='Si'` +
        ` AND nombre_del_proveedor IN (${lote(nombres)})` +
        ` GROUP BY id_del_proceso |> SELECT id LIMIT 5000`)).map((x) => x.id)
      for (let i = 0; i < candidatos.length; i += 60) {
        const r = await consultar(PROPONENTES,
          `SELECT id_procedimiento AS id WHERE nit_proveedor='${nit}'` +
          ` AND id_procedimiento IN (${lote(candidatos.slice(i, i + 60))})` +
          ` GROUP BY id_procedimiento |> SELECT id LIMIT 200`)
        for (const x of r) corroborados.add(x.id)
      }
    }
  }
  const porNombre = []
  const ids = [...corroborados]
  for (let i = 0; i < ids.length; i += 60) {
    porNombre.push(...await consultar(PROCESOS,
      `${CAMPOS_ADJ} WHERE adjudicado='Si' AND id_del_proceso IN (${lote(ids.slice(i, i + 60))})` +
      ` |> SELECT * LIMIT 500`))
  }
  const porId = new Map()
  for (const g of [...porNit, ...porNombre]) if (!porId.has(g.id)) porId.set(g.id, g)
  return {
    filas: [...porId.values()],
    por_nit: new Set(porNit.map((g) => g.id)).size,
    por_nombre_corroborado: corroborados.size,
    por_nombre_sin_corroborar: candidatos.length - corroborados.size,
  }
}

const CAMPOS_CON =
  `SELECT id_contrato AS id, referencia_del_contrato AS referencia,` +
  ` proceso_de_compra AS proceso, nombre_entidad AS entidad, nit_entidad AS nit_ent,` +
  ` departamento AS depto, ciudad, modalidad_de_contratacion AS modalidad,` +
  ` descripcion_del_proceso AS objeto, objeto_del_contrato AS objeto_contrato,` +
  ` codigo_de_categoria_principal AS categoria, valor_del_contrato AS valor,` +
  ` fecha_de_firma AS fecha, estado_contrato AS estado, urlproceso AS url`

const contratosDe = (nit) => consultar(CONTRATOS,
  `${CAMPOS_CON} WHERE documento_proveedor='${nit}'` +
  ` |> SELECT * ORDER BY fecha DESC LIMIT 20000`)

const enVentana = (f) => typeof f === 'string' && f.slice(0, 10) >= DESDE
const suma = (xs) => xs.reduce((a, x) => a + (Number(x.valor) || 0), 0)

// ── 1 · RECONCILIACIÓN DE LAS DOS CIFRAS ────────────────────────────────────
console.log(`\n── 1 · POR QUÉ HAY DOS CIFRAS, Y LAS DOS SON CIERTAS ${sello} ──`)
const adjComp = await adjudicacionesDe(NIT)
const conComp = await contratosDe(NIT)
const adjNeg = await adjudicacionesDe(NIT_NEG)
const conNeg = await contratosDe(NIT_NEG)

const tabla = (rot, adj, con) => {
  const aW = adj.filas.filter((x) => enVentana(x.fecha))
  const cW = con.filter((x) => enVentana(x.fecha))
  console.log(`\n  ${rot}`)
  console.log(`    ADJUDICADO  (p6dx-8zbt · valor_total_adjudicacion · reloj fecha_adjudicacion)`)
  console.log(`      histórico:      ${String(adj.filas.length).padStart(4)} procesos   ${pesos(suma(adj.filas))}`)
  console.log(`      en la ventana:  ${String(aW.length).padStart(4)} procesos   ${pesos(suma(aW))}`)
  console.log(`      emparejados por NIT ${adj.por_nit} · por nombre corroborado ${adj.por_nombre_corroborado}` +
              ` · sin corroborar (no se cuentan) ${adj.por_nombre_sin_corroborar}`)
  console.log(`    FIRMADO     (jbjy-vk9h · valor_del_contrato · reloj fecha_de_firma)`)
  console.log(`      histórico:      ${String(con.length).padStart(4)} contratos  ${pesos(suma(con))}`)
  console.log(`      en la ventana:  ${String(cW.length).padStart(4)} contratos  ${pesos(suma(cW))}`)
  const sinFechaC = con.filter((x) => !x.fecha).length
  if (sinFechaC) console.log(`      contratos sin fecha de firma (fuera de toda ventana): ${sinFechaC}`)
  return { aW, cW }
}
const tComp = tabla('EL COMPETIDOR', adjComp, conComp)
const tNeg = tabla('NEG', adjNeg, conNeg)

console.log('\n  LAS CUATRO RAZONES por las que las dos cifras difieren:')
console.log('    1. CONJUNTO distinto: un proceso adjudicado y un contrato firmado son')
console.log('       dos hechos distintos, en dos conjuntos distintos.')
console.log('    2. CAMPO distinto: `valor_total_adjudicacion` ≠ `valor_del_contrato`.')
console.log('       El contrato firmado puede quedar por encima o por debajo de lo adjudicado.')
console.log('    3. RELOJ distinto: `fecha_adjudicacion` ≠ `fecha_de_firma`. La firma suele')
console.log('       caer semanas después, así que una misma operación cae en ventanas distintas.')
console.log('    4. COBERTURA distinta: el lado ADJUDICADO es un PISO — el NIT del adjudicado')
console.log('       viene vacío en más de la mitad de las filas y lo que se gana en consorcio')
console.log('       es invisible. El lado FIRMADO trae el NIT del proveedor lleno.')
console.log('\n  LECTURA: para comparar facturación contra el competidor, el conjunto de')
console.log('  CONTRATOS es el más completo. El de PROCESOS es el que el radar puede ver.')

console.log(`\n  los contratos del competidor EN LA VENTANA, uno por uno — para que la`)
console.log('  cifra se pueda auditar y nadie tenga que adivinar qué entró:')
for (const c of tComp.cW) {
  const m = modalidadDe(c.modalidad)
  console.log(`    ${String(c.fecha ?? '—').slice(0, 10)}  ${pesos(c.valor).padStart(18)}  ` +
    `${m.padEnd(18)} ${String(c.depto ?? '—').slice(0, 26).padEnd(28)} ${String(c.entidad ?? '').slice(0, 40)}`)
}
const porAnio = new Map()
for (const c of conComp) {
  const a = String(c.fecha ?? '').slice(0, 4) || 'sin fecha'
  const t = porAnio.get(a) ?? { n: 0, valor: 0 }
  t.n++; t.valor += Number(c.valor) || 0; porAnio.set(a, t)
}
console.log('\n  y por AÑO DE FIRMA, porque una ventana móvil de 12 meses y el año')
console.log('  calendario no son la misma cosa y dan cifras distintas:')
for (const [a, t] of [...porAnio].sort((x, y) => y[0].localeCompare(x[0])).slice(0, 5)) {
  console.log(`    ${a}  ${String(t.n).padStart(3)} contratos  ${pesos(t.valor).padStart(18)}`)
}

const dif = suma(tComp.cW) - suma(tComp.aW)
console.log(`\n  diferencia en la ventana, para el competidor: ${pesos(dif)}`)
const soloFirmados = tComp.cW.filter((c) => !MODALIDADES_INGESTA_NORM.has(modalidadDe(c.modalidad))
  || !esTerritorioNeg(String(c.depto ?? '')))
console.log(`  de esa diferencia, lo que el radar NO MIRA por modalidad o territorio:`)
console.log(`    ${soloFirmados.length} contrato(s)   ${pesos(suma(soloFirmados))}`)
for (const c of soloFirmados) {
  const m = modalidadDe(c.modalidad)
  const causa = !MODALIDADES_INGESTA_NORM.has(m) ? `modalidad '${m}'` : 'territorio'
  console.log(`      ${String(c.referencia ?? c.id).slice(0, 40).padEnd(42)} ${pesos(c.valor).padStart(18)}` +
              `  ${c.depto} / ${c.ciudad}  ← ${causa}`)
}

// ── 2 · BLOQUE SENA ────────────────────────────────────────────────────────
// Veredicto del radar sobre un proceso, con el ORDEN REAL del radar: la
// consulta de ingesta filtra modalidad y territorio ANTES de que el proceso
// exista para nosotros; solo lo que pasa esos dos llega a clasificarse.
function veredictoRadar(x) {
  const m = modalidadDe(x.modalidad)
  const modalidadOk = MODALIDADES_INGESTA_NORM.has(m)
  const territorioOk = esTerritorioNeg(String(x.depto ?? ''))
  const cl = clasificarProceso(x.categoria ?? null, x.objeto ?? x.objeto_contrato ?? null,
    TERMINOS_NEG, undefined, NEGATIVOS_NEG)
  const lexicoOk = cl.veredicto === 'si' || cl.veredicto === 'probable'
  const principal = !modalidadOk ? 'modalidad'
    : !territorioOk ? 'territorio'
    : cl.senal === 'codigo_fuera_de_familia' ? 'familia UNSPSC'
    : !lexicoOk ? 'léxico'
    : null
  return { modalidad_norm: m, modalidadOk, territorioOk, lexicoOk, principal,
    senal: cl.senal, terminos: cl.terminos, bloqueado_por: cl.bloqueado_por,
    texto_coincidia: cl.descartado_con_texto_coincidente === true }
}

const esSena = (s) => norm(s ?? '').includes('SENA')
console.log(`\n── 2 · BLOQUE SENA ${sello} ──`)
console.log('  Los dos contratos de NEG con el SENA, y los procesos del SENA que el')
console.log('  competidor ganó. Mismo cliente, mismo instrumento, resultados distintos.\n')

// ⚠ UNA MISMA OPERACIÓN APARECE EN LOS DOS CONJUNTOS, con referencia y valor
// distintos (el contrato firmado contra el proceso adjudicado). No se deduplica
// a la fuerza —no hay llave común fiable entre los dos conjuntos: el
// `proceso_de_compra` del contrato es un `CO1.BDOS…` que NO empata con el
// `id_del_proceso`—, así que cada fila dice DE QUÉ CONJUNTO sale. Juntarlas sin
// decirlo haría ver cuatro operaciones donde hay dos.
const filasSena = []
for (const [xs, de, conjunto] of [
  [conNeg, 'NEG', 'contrato firmado'],
  [adjNeg.filas, 'NEG', 'proceso adjudicado'],
  [conComp, 'competidor', 'contrato firmado'],
  [adjComp.filas, 'competidor', 'proceso adjudicado'],
]) {
  for (const x of xs) {
    if (!esSena(x.entidad)) continue
    if (!enVentana(x.fecha) && de === 'NEG') continue
    filasSena.push({ ...x, de, conjunto, ...veredictoRadar(x) })
  }
}
for (const f of filasSena.sort((a, b) => String(b.fecha ?? '').localeCompare(String(a.fecha ?? '')))) {
  const marca = f.principal === null ? '✔ LO TRAE' : `✘ ${f.principal}`
  console.log(`  [${f.de} · ${f.conjunto}] ${marca}  ·  ${f.referencia ?? f.id}`)
  console.log(`     entidad:    ${String(f.entidad ?? '—').slice(0, 72)}`)
  console.log(`     municipio:  ${f.ciudad ?? '—'} (${f.depto ?? '—'})   ${f.territorioOk ? '← territorio NEG' : '← FUERA del territorio'}`)
  console.log(`     modalidad:  ${f.modalidad_norm}   ${f.modalidadOk ? '(en ingesta)' : '(excluida)'}`)
  console.log(`     valor:      ${pesos(f.valor)}   fecha ${String(f.fecha ?? '—').slice(0, 10)}`)
  console.log(`     léxico:     señal '${f.senal}'` +
    (f.terminos?.length ? ` · términos: ${f.terminos.slice(0, 5).join(', ')}` : ' · ningún término') +
    (f.texto_coincidia ? ' · EL TEXTO SÍ COINCIDÍA (lo frenó la familia del código)' : ''))
  console.log('')
}

// ── 3 · CRUCE HISTÓRICO SOBRE LOS CONTRATOS DEL COMPETIDOR ─────────────────
console.log(`── 3 · CRUCE HISTÓRICO · los contratos del competidor contra el radar ${sello} ──`)
const cruce = conComp.map((c) => ({ ...c, ...veredictoRadar(c) }))
const menores = cruce.filter((c) => c.modalidad_norm === 'menor_cuantia')

const resumen = (xs, rot) => {
  const trae = xs.filter((x) => x.principal === null)
  console.log(`\n  ${rot}  (${mil(xs.length)} contratos · ${pesos(suma(xs))})`)
  console.log(`    LO HABRÍA TRAÍDO: ${pct(trae.length, xs.length)}   ${pesos(suma(trae))}`)
  const porCausa = new Map()
  for (const x of xs.filter((y) => y.principal)) {
    const t = porCausa.get(x.principal) ?? { n: 0, valor: 0, con_texto: 0 }
    t.n++; t.valor += Number(x.valor) || 0
    if (x.texto_coincidia) t.con_texto++
    porCausa.set(x.principal, t)
  }
  for (const [c, t] of [...porCausa].sort((a, b) => b[1].n - a[1].n)) {
    const nota = c === 'familia UNSPSC' && t.con_texto
      ? `   ← en ${t.con_texto} de ellos el TEXTO sí coincidía` : ''
    console.log(`      ${c.padEnd(16)} ${pct(t.n, xs.length).padEnd(24)} ${pesos(t.valor).padStart(18)}${nota}`)
  }
  return { total: xs.length, trae: trae.length, valor_trae: suma(trae), por_causa: Object.fromEntries(porCausa) }
}
const rTodos = resumen(cruce, 'TODOS los contratos del competidor')
const rMenores = resumen(menores, 'solo sus MENORES CUANTÍAS')

console.log('\n  ── la lista de las menores cuantías, contrato por contrato ──')
for (const c of menores.sort((a, b) => String(b.fecha ?? '').localeCompare(String(a.fecha ?? '')))) {
  const marca = c.principal === null ? '✔' : '✘'
  console.log(`   ${marca} ${String(c.fecha ?? '—').slice(0, 10)}  ${pesos(c.valor).padStart(18)}  ` +
    `${String(c.depto ?? '—').slice(0, 26).padEnd(28)} ${(c.principal ?? 'lo trae').padEnd(16)} ${String(c.entidad ?? '').slice(0, 44)}`)
}

// ── 4 · EL SESGO DEL SEMÁFORO ──────────────────────────────────────────────
// `calcularSemaforo` necesita dos datos que NO están en estos conjuntos
// (`tiene_sorteo`, `limitacion_mipyme`) y uno que es de lectura humana
// (`requiere_lectura`). Se pasan en false y SE DECLARA: eso no puede inventar
// un rojo, porque el único rojo del motor es por MODALIDAD.
console.log(`\n── 4 · EL SESGO DEL SEMÁFORO ${sello} ──`)
console.log(`  semáforo ${SEMAFORO_VERSION} aplicado tal como está en main. Los campos que`)
console.log('  estos conjuntos no traen (sorteo, limitación MiPyme, requiere lectura) van')
console.log('  en false y se declara: ninguno puede fabricar un rojo — el único rojo del')
console.log('  motor es `MODALIDAD_SIN_HISTORIAL`.\n')

const aplicarSemaforo = (xs) => {
  const cuenta = new Map()
  let rojoModalidad = 0
  for (const x of xs) {
    const r = calcularSemaforo({
      modalidad: x.modalidad_norm, tiene_sorteo: false, limitacion_mipyme: false,
      departamento: String(x.depto ?? ''), requiere_lectura: false,
    })
    const k = `${r.semaforo}${r.motivos.length ? ' · ' + r.motivos.join('+') : ''}`
    cuenta.set(k, (cuenta.get(k) ?? 0) + 1)
    if (r.motivos.includes('MODALIDAD_SIN_HISTORIAL')) rojoModalidad++
  }
  return { cuenta: [...cuenta].sort((a, b) => b[1] - a[1]), rojoModalidad, n: xs.length }
}

const sComp = aplicarSemaforo(menores)
console.log(`  (a) las ${mil(menores.length)} menores cuantías del competidor:`)
for (const [k, n] of sComp.cuenta) console.log(`        ${k.padEnd(34)} ${mil(n)}`)
console.log(`      en ROJO por MODALIDAD_SIN_HISTORIAL: ${pct(sComp.rojoModalidad, sComp.n)}`)

// Las menores cuantías que el radar trae HOY, desde el conjunto abierto —
// recalculable sin credenciales. Sin filtro `>=` sobre la fecha: los nulos se
// cuentan aparte, en su propio cubo (lección 1 de lecciones-de-medicion.md).
const MENORES_SECOP = MODALIDADES_INGESTA.filter((m) => MODALIDAD_SECOP[norm(m)] === 'menor_cuantia')
const condMenores =
  `modalidad_de_contratacion IN (${lote(MENORES_SECOP)})` +
  ` AND departamento_entidad IN (${lote(DEPARTAMENTOS_NEG)})`
const [sinFechaRadar] = await consultar(PROCESOS,
  `SELECT count(1) AS n WHERE ${condMenores} AND fecha_de_publicacion_del IS NULL`)
const crudasRadar = await consultar(PROCESOS,
  `SELECT id_del_proceso AS id, referencia_del_proceso AS referencia,` +
  ` departamento_entidad AS depto, modalidad_de_contratacion AS modalidad,` +
  ` descripci_n_del_procedimiento AS objeto, codigo_principal_de_categoria AS categoria,` +
  ` precio_base AS valor, fecha_de_publicacion_del AS fecha` +
  ` WHERE ${condMenores} AND fecha_de_publicacion_del IS NOT NULL` +
  ` GROUP BY id_del_proceso, referencia_del_proceso, departamento_entidad,` +
  ` modalidad_de_contratacion, descripci_n_del_procedimiento,` +
  ` codigo_principal_de_categoria, precio_base, fecha_de_publicacion_del` +
  ` |> SELECT * ORDER BY fecha DESC LIMIT 20000`)
const radarMenores = crudasRadar
  .filter((x) => enVentana(x.fecha))
  .map((x) => ({ ...x, ...veredictoRadar(x) }))
  .filter((x) => x.principal === null)
const sRadar = aplicarSemaforo(radarMenores)
console.log(`\n  (b) las menores cuantías que el radar TRAE HOY (universo abierto,`)
console.log(`      ventana ${DESDE} → ${HOY}, ya pasadas por modalidad+territorio+léxico):`)
console.log(`      ${mil(radarMenores.length)} procesos  (de ${mil(crudasRadar.filter((x) => enVentana(x.fecha)).length)} menores del territorio en la ventana)`)
console.log(`      menores sin fecha de publicación, fuera de toda ventana: ${mil(sinFechaRadar.n)}`)
for (const [k, n] of sRadar.cuenta) console.log(`        ${k.padEnd(34)} ${mil(n)}`)
console.log(`      en ROJO por MODALIDAD_SIN_HISTORIAL: ${pct(sRadar.rojoModalidad, sRadar.n)}`)

console.log('\n  LECTURA: el rojo por MODALIDAD_SIN_HISTORIAL solo lo produce una modalidad')
console.log('  que NO sea mínima ni menor cuantía. En la v1.1 la menor cuantía dejó de')
console.log('  cortar, así que una menor cuantía NO puede quedar en rojo por ese motivo.')
console.log('  Si los dos conteos de arriba dan cero, el sesgo que se buscaba ya está')
console.log('  corregido, y eso es el hallazgo — no la ausencia de hallazgo.')

console.log('\n── LO QUE ESTO ES Y LO QUE NO ──')
console.log('  ES: por qué dos cifras verdaderas no coinciden, y qué parte del histórico')
console.log('  de un competidor real cae dentro de lo que el radar mira hoy.')
console.log('  NO ES: una estimación de lo que NEG habría ganado, ni una propuesta de')
console.log('  cambio a los filtros o al semáforo — este script no los toca.')
console.log('  SALVEDAD: el cruce histórico clasifica con la categoría y la descripción que')
console.log('  trae el CONTRATO. El radar las lee del PROCESO. Son los mismos campos del')
console.log('  mismo proceso, pero no se verificó fila por fila que coincidan.\n')

const ruta = arg('--json')
if (ruta) {
  mkdirSync(dirname(ruta), { recursive: true })
  writeFileSync(ruta, JSON.stringify({
    medido_en: MEDIDO_EN, ventana: { desde: DESDE, hasta: HOY, meses: MESES },
    lexico: VOCABULARIO_NEG_VERSION, semaforo: SEMAFORO_VERSION,
    competidor: {
      adjudicado: { historico: adjComp.filas.length, valor_historico: suma(adjComp.filas),
        ventana: tComp.aW.length, valor_ventana: suma(tComp.aW),
        por_nit: adjComp.por_nit, por_nombre_corroborado: adjComp.por_nombre_corroborado },
      firmado: { historico: conComp.length, valor_historico: suma(conComp),
        ventana: tComp.cW.length, valor_ventana: suma(tComp.cW) },
      cruce_historico: rTodos, cruce_menores: rMenores,
      semaforo_menores: { n: sComp.n, rojo_modalidad: sComp.rojoModalidad, cuenta: sComp.cuenta },
    },
    neg: {
      adjudicado: { ventana: tNeg.aW.length, valor_ventana: suma(tNeg.aW) },
      firmado: { ventana: tNeg.cW.length, valor_ventana: suma(tNeg.cW) },
    },
    sena: filasSena.map((f) => ({ de: f.de, conjunto: f.conjunto, referencia: f.referencia, entidad: f.entidad,
      municipio: f.ciudad, departamento: f.depto, modalidad: f.modalidad_norm,
      valor: Number(f.valor) || null, fecha: f.fecha, lo_trae: f.principal === null,
      causa: f.principal, senal: f.senal, texto_coincidia: f.texto_coincidia })),
    radar_menores: { n: radarMenores.length, rojo_modalidad: sRadar.rojoModalidad,
      cuenta: sRadar.cuenta, sin_fecha: Number(sinFechaRadar.n) },
  }, null, 1) + '\n', 'utf8')
  console.log(`✔ JSON: ${ruta}`)
}
