#!/usr/bin/env node
/**
 * MEDICIÓN DE UN COMPETIDOR — qué gana, con qué tasa, y cuánto lo vería el radar.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * CUENTA: ninguna. Este acto NO toca Firebase y NO escribe nada.
 * Solo lee los conjuntos PÚBLICOS de datos.gov.co por HTTP anónimo:
 *   · `p6dx-8zbt`  Procesos de Contratación SECOP II (adjudicaciones)
 *   · `hgi6-6wh3`  Proponentes por Proceso SECOP II (quién se presentó)
 * Recalculable como el pozo vivo: el resultado cambia con la fuente, no con
 * un archivo guardado.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * EL COMPETIDOR NO SE NOMBRA ACÁ. Entra por `--nit` en la línea de comandos y
 * el informe lo rotula «el competidor». Así el script queda en el repo sin
 * dejar escrito a quién se midió.
 *
 * USO
 *   npx vite-node scripts/sigp/medir-competidor.mjs --nit <solo-digitos>
 *   npx vite-node scripts/sigp/medir-competidor.mjs --nit <d> --meses 12 --json <ruta>
 *
 * Sin `--nit` el script explica qué falta y sale con código 2. No inventa un
 * NIT ni mide "alguien parecido".
 *
 * ── LO QUE ESTA MEDICIÓN NO PUEDE VER, y hay que decirlo en el informe ──────
 *  · **Consorcios y uniones temporales.** En los dos conjuntos el NIT de un
 *    consorcio es la cadena `'No Definido'`, y sus miembros NO se listan. Un
 *    competidor que se presente en consorcio es INVISIBLE por NIT. Todo conteo
 *    de acá es por tanto un PISO, no un total.
 *  · **El NIT viene sin dígito de verificación y sin puntos** (`900975870`).
 *    Pasarlo con guion o con puntos da cero filas en silencio, así que el
 *    script normaliza y AVISA de lo que normalizó.
 *  · **LA ASIMETRÍA DE LOS DOS CONJUNTOS.** En `hgi6-6wh3` (proponentes) el
 *    NIT viene lleno; en `p6dx-8zbt` (adjudicaciones) está vacío
 *    (`'No Definido'`) en MÁS DE LA MITAD de las filas adjudicadas. Medir las
 *    adjudicaciones solo por NIT puede devolver CERO para una empresa que gana
 *    decenas de procesos — un cero falso, el peor resultado posible. Por eso el
 *    lado de las adjudicaciones se empareja por NOMBRE y cada emparejamiento se
 *    CORROBORA proceso por proceso contra el NIT en el conjunto de proponentes.
 *    El nombre no se teclea nunca: se DERIVA del NIT.
 */

import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

import {
  clasificarProceso,
} from '../../src/utils/sigp/secopMapeo.ts'
import { TERMINOS_NEG, NEGATIVOS_NEG, VOCABULARIO_NEG_VERSION }
  from '../../src/types/sigp/vocabularioNeg.ts'
import { MODALIDADES_INGESTA } from '../../src/utils/sigp/secopConsulta.ts'
import { esTerritorioNeg, DEPARTAMENTOS_NEG } from '../../src/utils/sigp/semaforo.ts'

const PROCESOS = 'https://www.datos.gov.co/resource/p6dx-8zbt.json'
const PROPONENTES = 'https://www.datos.gov.co/resource/hgi6-6wh3.json'
/** Lo que ambos conjuntos ponen donde no hay NIT (consorcios, sobre todo). */
const NIT_AUSENTE = 'No Definido'

const arg = (n, def = null) => {
  const i = process.argv.indexOf(n)
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1] : def
}
const arg0 = (n) => process.argv.includes(n)
const mil = (n) => n === null || n === undefined ? '—' : Number(n).toLocaleString('es-CO')
const pesos = (n) => `$ ${mil(Math.round(Number(n) || 0))}`
/** Porcentaje SIEMPRE con su denominador al lado — regla del documento de lecciones. */
const pct = (a, b) => b ? `${((100 * a) / b).toFixed(1)} % (${mil(a)} de ${mil(b)})` : `— (0 de 0)`

async function consultar(base, query) {
  const url = `${base}?$query=${encodeURIComponent(query)}`
  let ultimo
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'medir-competidor/1.0' } })
      if (!r.ok) { ultimo = `HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`; continue }
      return await r.json()
    } catch (e) { ultimo = String(e) }
  }
  throw new Error(`consulta fallida tras 4 intentos — ${ultimo}\n  query: ${query}`)
}

// ── 0 · El NIT ───────────────────────────────────────────────────────────────
const crudo = arg('--nit')
if (!crudo) {
  console.log(`
FALTA EL NIT. El script está listo; el dato no.

  npx vite-node scripts/sigp/medir-competidor.mjs --nit 900123456

Formato: SOLO DÍGITOS, sin puntos y SIN dígito de verificación — así lo publica
SECOP ('900975870'). Si llega como 900.123.456-7, se pasa 900123456.

No se mide con un NIT supuesto ni con una búsqueda por nombre: dos empresas
pueden llamarse casi igual y el nombre en SECOP viene con erratas y mayúsculas
inconsistentes. El NIT es la única identidad estable del conjunto.
`)
  process.exit(2)
}
const NIT = String(crudo).replace(/[^0-9]/g, '').replace(/^(\d{9})\d$/, '$1')
if (NIT !== String(crudo)) {
  console.log(`⚠ NIT normalizado: se recibió «${crudo}» y se consulta «${NIT}»`)
  console.log('  (se quitan puntos, guiones y el dígito de verificación de 10 dígitos)')
}

const MESES = Number(arg('--meses', '12'))
const desde = new Date(); desde.setMonth(desde.getMonth() - MESES)
const DESDE = desde.toISOString().slice(0, 10)
const HOY = new Date().toISOString().slice(0, 10)

console.log('\n═══════════════════════════════════════════════════════════════')
console.log('  MEDICIÓN DE UN COMPETIDOR  ·  solo lectura, fuente abierta')
console.log(`  NIT consultado: ${NIT}   ·   ventana: últimos ${MESES} meses`)
console.log(`  léxico del radar: ${VOCABULARIO_NEG_VERSION} (${TERMINOS_NEG.length} términos, ${NEGATIVOS_NEG.length} negativos)`)
console.log('═══════════════════════════════════════════════════════════════')

// ── 1 · ¿Existe el NIT en la fuente? ────────────────────────────────────────
const [existe] = await consultar(PROCESOS,
  `SELECT count(1) AS n WHERE nit_del_proveedor_adjudicado='${NIT}'`)
const [existeProp] = await consultar(PROPONENTES,
  `SELECT count(1) AS n WHERE nit_proveedor='${NIT}'`)
if (Number(existe.n) === 0 && Number(existeProp.n) === 0) {
  console.log('\n⛔ El NIT no aparece en NINGUNO de los dos conjuntos, en ningún año.')
  console.log('   Antes de concluir nada: verificar el NIT. Un NIT correcto con cero')
  console.log('   filas y un NIT equivocado se ven exactamente igual acá.')
  process.exit(3)
}
const esc = (s) => String(s).replace(/'/g, "''")
const lote = (xs) => xs.map((x) => `'${esc(x)}'`).join(',')

// La razón social se DERIVA del NIT en el conjunto de proponentes, donde el
// NIT sí viene lleno. Nunca se teclea: un nombre tecleado es una suposición.
const grafiasProp = await consultar(PROPONENTES,
  `SELECT proveedor AS nom, count(1) AS n WHERE nit_proveedor='${NIT}'` +
  ` GROUP BY proveedor |> SELECT nom, n ORDER BY n DESC LIMIT 10`)
const grafiasNit = await consultar(PROCESOS,
  `SELECT nombre_del_proveedor AS nom, count(1) AS n` +
  ` WHERE nit_del_proveedor_adjudicado='${NIT}' GROUP BY nombre_del_proveedor` +
  ` |> SELECT nom, n ORDER BY n DESC LIMIT 10`)
console.log(`\nIdentidad en la fuente:`)
console.log(`  grafías del nombre en el conjunto de PROPONENTES (por NIT): ${grafiasProp.length}`)
console.log(`  grafías del nombre en el conjunto de PROCESOS (por NIT):    ${grafiasNit.length}`)
console.log('  (las grafías NO se imprimen: el informe rotula «el competidor».')
console.log('   La razón social va aparte, para que Giovanny confirme la empresa')
console.log('   ANTES de leer cualquier resultado — eso es `--mostrar-razon-social`.)')
if (arg0('--mostrar-razon-social')) {
  for (const g of grafiasProp) console.log(`    [proponentes] «${g.nom}»  ${mil(g.n)} filas`)
  for (const g of grafiasNit) console.log(`    [procesos]    «${g.nom}»  ${mil(g.n)} filas`)
}

// ── 1-bis · LA ASIMETRÍA, MEDIDA ────────────────────────────────────────────
console.log('\n── 0-bis · LA ASIMETRÍA DE LOS DOS CONJUNTOS (se mide, no se asume) ──')
const [adjTot] = await consultar(PROCESOS, `SELECT count(1) AS n WHERE adjudicado='Si'`)
const [adjSinNit] = await consultar(PROCESOS,
  `SELECT count(1) AS n WHERE adjudicado='Si' AND nit_del_proveedor_adjudicado='${NIT_AUSENTE}'`)
console.log(`  filas adjudicadas en todo el conjunto:        ${mil(adjTot.n)}`)
console.log(`  de ellas SIN NIT del adjudicado ('${NIT_AUSENTE}'): ${pct(Number(adjSinNit.n), Number(adjTot.n))}`)
console.log('  LECTURA: el NIT del adjudicado NO es una llave confiable. Un conteo de')
console.log('  adjudicaciones hecho solo por NIT puede dar cero para una empresa que')
console.log('  gana mucho. Por eso el lado de adjudicaciones se empareja por NOMBRE')
console.log('  y se corrobora proceso por proceso.')

// Descubrimiento de grafías en el conjunto de PROCESOS a partir del nombre
// derivado. Se usa un prefijo ASCII (hasta el primer carácter acentuado) con
// LIKE: así ninguna tilde viaja en la consulta y el descubrimiento encuentra
// también las variantes de acentuación y puntuación del mismo nombre.
const prefijoAscii = (s) => {
  let out = ''
  for (const ch of String(s).toUpperCase()) { if (ch.charCodeAt(0) > 127) break; out += ch }
  return out.trim()
}
const PREFIJO_MIN = 12
const prefijos = [...new Set(grafiasProp.map((g) => prefijoAscii(g.nom)).filter((p) =>
  p.length >= PREFIJO_MIN && !p.includes('%') && !p.includes('_')))]

let grafiasDescubiertas = []
if (prefijos.length === 0) {
  console.log(`\n⚠ Ninguna grafía da un prefijo ASCII de ${PREFIJO_MIN}+ caracteres utilizable.`)
  console.log('  El emparejamiento por nombre se OMITE: solo se cuenta por NIT, y el')
  console.log('  informe queda declarado como piso aún más bajo.')
} else {
  const cond = prefijos.map((p) => `upper(nombre_del_proveedor) LIKE '${esc(p)}%'`).join(' OR ')
  grafiasDescubiertas = await consultar(PROCESOS,
    `SELECT nombre_del_proveedor AS nom, nit_del_proveedor_adjudicado AS nit, count(1) AS n` +
    ` WHERE adjudicado='Si' AND (${cond})` +
    ` GROUP BY nombre_del_proveedor, nit_del_proveedor_adjudicado` +
    ` |> SELECT nom, nit, n ORDER BY n DESC LIMIT 50`)
  console.log(`\n  grafías de adjudicado que empatan el nombre derivado: ${grafiasDescubiertas.length}`)
  for (const g of grafiasDescubiertas) {
    const marca = g.nit === NIT ? '  ← con el NIT' : g.nit === NIT_AUSENTE ? '  ← sin NIT en la fuente' : `  ← NIT distinto (${g.nit})`
    console.log(`    ${mil(g.n).padStart(5)} filas${marca}`)
  }
}

// CORROBORACIÓN POR PROCESO. Una adjudicación emparejada por nombre solo cuenta
// si ese mismo proceso tiene al NIT como proponente. Es identidad por el dato,
// no por parecido de cadenas.
const nombresAEmparejar = grafiasDescubiertas.filter((g) => g.nit !== NIT).map((g) => g.nom)
let idsCorroborados = new Set()
let idsSinCorroborar = []
if (nombresAEmparejar.length) {
  const candidatos = await consultar(PROCESOS,
    `SELECT id_del_proceso AS id WHERE adjudicado='Si'` +
    ` AND nombre_del_proveedor IN (${lote(nombresAEmparejar)})` +
    ` GROUP BY id_del_proceso |> SELECT id LIMIT 5000`)
  const ids = candidatos.map((c) => c.id)
  for (let i = 0; i < ids.length; i += 60) {
    const parte = ids.slice(i, i + 60)
    const r = await consultar(PROPONENTES,
      `SELECT id_procedimiento AS id WHERE nit_proveedor='${NIT}'` +
      ` AND id_procedimiento IN (${lote(parte)})` +
      ` GROUP BY id_procedimiento |> SELECT id LIMIT 200`)
    for (const x of r) idsCorroborados.add(x.id)
  }
  idsSinCorroborar = ids.filter((id) => !idsCorroborados.has(id))
  console.log(`\n  CORROBORACIÓN proceso por proceso (el NIT como proponente del mismo proceso):`)
  console.log(`    ${pct(idsCorroborados.size, ids.length)} de las adjudicaciones emparejadas por nombre`)
  console.log(`    ${mil(idsSinCorroborar.length)} sin corroborar → NO SE CUENTAN, se listan al final`)
  console.log('    (la corroboración depende de la cobertura del conjunto de proponentes:')
  console.log('     una adjudicación anterior a los años que ese conjunto cubre no se puede')
  console.log('     corroborar y queda fuera. Otro motivo por el que esto es un PISO.)')
  if (ids.length && idsCorroborados.size / ids.length < 0.5) {
    console.log('    ⚠ Menos de la mitad corrobora: el nombre probablemente no identifica')
    console.log('      a la misma empresa. El emparejamiento por nombre se DESCARTA.')
    idsCorroborados = new Set()
  }
}

// ── 2 · Qué significa «proponente» — la salvedad ANTES de contar ────────────
// El conjunto se llama «Proponentes por Proceso». Que eso sea «presentó
// oferta» y no «manifestó interés» o «fue invitado» es una suposición hasta
// que se mide. Se compara el conteo de proponentes de un proceso contra los
// tres contadores que el conjunto de procesos publica para el mismo proceso.
console.log('\n── 0 · QUÉ SIGNIFICA «PROPONENTE» (se verifica, no se asume) ──')
const muestraIds = (await consultar(PROPONENTES,
  `SELECT id_procedimiento AS id WHERE nit_proveedor='${NIT}'` +
  ` AND fecha_publicaci_n >= '${DESDE}T00:00:00'` +
  ` GROUP BY id_procedimiento |> SELECT id LIMIT 40`)).map((r) => r.id)

if (muestraIds.length === 0) {
  console.log('  Sin procesos del competidor en la ventana: no hay con qué verificar.')
} else {
  const lista = muestraIds.map((s) => `'${s.replace(/'/g, "''")}'`).join(',')
  const [cuenta] = await consultar(PROPONENTES,
    `SELECT count(1) AS filas WHERE id_procedimiento IN (${lista})`)
  const refs = await consultar(PROCESOS,
    `SELECT id_del_proceso AS id, proveedores_que_manifestaron AS manif,` +
    ` respuestas_al_procedimiento AS resp, proveedores_unicos_con AS unicos` +
    ` WHERE id_del_proceso IN (${lista})`)
  const prop = Number(cuenta.filas)
  const sum = (k) => refs.reduce((a, r) => a + (Number(r[k]) || 0), 0)
  console.log(`  sobre ${muestraIds.length} procesos del competidor (${refs.length} encontrados en el conjunto de procesos):`)
  console.log(`    filas en «Proponentes por Proceso»:      ${mil(prop)}`)
  console.log(`    suma de 'respuestas_al_procedimiento':   ${mil(sum('resp'))}`)
  console.log(`    suma de 'proveedores_que_manifestaron':  ${mil(sum('manif'))}`)
  console.log(`    suma de 'proveedores_unicos_con':        ${mil(sum('unicos'))}`)
  console.log('  LECTURA: la cifra de proponentes se parece a la que más se le acerque.')
  console.log('  Si se parece a «manifestaron», la tasa del punto 2 NO es presentados')
  console.log('  contra ganados sino interesados contra ganados — y el informe lo dirá así.')
}

// ── 3 · Punto 1 · Lo adjudicado en la ventana ───────────────────────────────
// Sin filtro `>=` sobre la fecha en la consulta de agregación: se traen las
// filas con su fecha y la ventana se aplica acá, con las nulas en su propio
// grupo. Un `>=` sobre columna de fecha EXCLUYE los nulos y fabrica una
// pérdida (lección 1 de `docs/lecciones-de-medicion.md`).
const CAMPOS_GANADO =
  `SELECT id_del_proceso AS id, id_del_portafolio AS portafolio,` +
  ` referencia_del_proceso AS referencia, entidad, nit_entidad AS nit_ent,` +
  ` departamento_entidad AS depto, ciudad_entidad AS ciudad,` +
  ` modalidad_de_contratacion AS modalidad, descripci_n_del_procedimiento AS objeto,` +
  ` codigo_principal_de_categoria AS categoria, precio_base AS presupuesto,` +
  ` valor_total_adjudicacion AS valor, fecha_adjudicacion AS fecha,` +
  ` fecha_de_publicacion_del AS publicado, urlproceso.url AS url`

// Lado A · por NIT. Lado B · por nombre, SOLO los procesos corroborados.
const porNit = await consultar(PROCESOS,
  `${CAMPOS_GANADO} WHERE nit_del_proveedor_adjudicado='${NIT}'` +
  ` |> SELECT * ORDER BY fecha DESC LIMIT 20000`)
const porNombre = []
const idsCorrob = [...idsCorroborados]
for (let i = 0; i < idsCorrob.length; i += 60) {
  const r = await consultar(PROCESOS,
    `${CAMPOS_GANADO} WHERE adjudicado='Si'` +
    ` AND id_del_proceso IN (${lote(idsCorrob.slice(i, i + 60))})` +
    ` |> SELECT * LIMIT 500`)
  porNombre.push(...r)
}
// Unión deduplicada por proceso. Un proceso puede traer varias filas (lotes);
// se queda una por id, que es la unidad de «proceso ganado».
const porId = new Map()
for (const g of [...porNit, ...porNombre]) if (!porId.has(g.id)) porId.set(g.id, g)
const ganados = [...porId.values()].sort((a, b) => String(b.fecha ?? '').localeCompare(String(a.fecha ?? '')))
console.log(`\n  procedencia del conteo de adjudicaciones:`)
console.log(`    emparejadas por NIT:                 ${mil(new Set(porNit.map((g) => g.id)).size)} procesos`)
console.log(`    emparejadas por NOMBRE y corroboradas: ${mil(idsCorroborados.size)} procesos`)
console.log(`    unión deduplicada por proceso:       ${mil(ganados.length)} procesos`)

const enVentana = (f) => typeof f === 'string' && f.slice(0, 10) >= DESDE
const sinFecha = ganados.filter((g) => !g.fecha)
const win = ganados.filter((g) => enVentana(g.fecha))

console.log('\n── 1 · PROCESOS ADJUDICADOS AL COMPETIDOR ──')
console.log(`  adjudicados en todo el histórico del conjunto: ${mil(ganados.length)}`)
console.log(`  de ellos SIN fecha de adjudicación:           ${mil(sinFecha.length)}  ← no atribuibles a ninguna ventana`)
console.log(`  EN LA VENTANA ${DESDE} → ${HOY}:              ${mil(win.length)}`)
const valorTotal = win.reduce((a, g) => a + (Number(g.valor) || 0), 0)
const sinValor = win.filter((g) => !Number(g.valor))
console.log(`  valor adjudicado agregado en la ventana: ${pesos(valorTotal)}`)
if (sinValor.length) console.log(`    (${sinValor.length} de ${win.length} sin cifra de valor — NO se estiman)`)

const agrupar = (xs, k) => {
  const m = new Map()
  for (const x of xs) {
    const v = x[k] ?? '(sin dato)'
    const t = m.get(v) ?? { n: 0, valor: 0 }
    t.n++; t.valor += Number(x.valor) || 0; m.set(v, t)
  }
  return [...m].sort((a, b) => b[1].n - a[1].n)
}
for (const [etiqueta, campo] of [['MODALIDAD', 'modalidad'], ['TERRITORIO (departamento de la entidad)', 'depto'], ['ENTIDAD', 'entidad']]) {
  console.log(`\n  por ${etiqueta}:`)
  for (const [v, t] of agrupar(win, campo).slice(0, 15)) {
    const dentro = campo === 'modalidad' ? (MODALIDADES_INGESTA.includes(v) ? ' ✔ en el universo del radar' : ' ✘ fuera del universo')
      : campo === 'depto' ? (esTerritorioNeg(String(v)) ? ' ✔ territorio NEG' : ' ✘ fuera del territorio') : ''
    console.log(`    ${String(v).slice(0, 56).padEnd(58)} ${String(t.n).padStart(4)}  ${pesos(t.valor).padStart(20)}${dentro}`)
  }
}

// ── 4 · Punto 2 · Tasa de conversión ───────────────────────────────────────
const presentados = await consultar(PROPONENTES,
  `SELECT id_procedimiento AS id, fecha_publicaci_n AS fecha` +
  ` WHERE nit_proveedor='${NIT}'` +
  ` |> SELECT id, fecha ORDER BY fecha DESC LIMIT 20000`)
const presWin = presentados.filter((p) => enVentana(p.fecha))
const presSinFecha = presentados.filter((p) => !p.fecha)
const idsGanadosWin = new Set(win.map((g) => g.id))
const idsPresWin = new Set(presWin.map((p) => p.id))
const ganadosQueEstanComoProponente = [...idsGanadosWin].filter((id) => idsPresWin.has(id))

// UN SOLO RELOJ. El conjunto de proponentes fecha por PUBLICACIÓN del proceso
// y el de adjudicaciones por FECHA DE ADJUDICACIÓN: son relojes distintos. Una
// tasa que ponga ganados-por-adjudicación sobre presentados-por-publicación
// mezcla dos cohortes y puede pasar del 100 % o quedarse corta sin que nada
// falle. La tasa BUENA se mide sobre la MISMA cohorte: de los procesos en los
// que se presentó dentro de la ventana, cuántos terminó ganando — con el
// desenlace medido en todo el histórico, no recortado por la ventana.
const idsGanadosTodos = new Set(ganados.map((g) => g.id))
const cohorteGanados = [...idsPresWin].filter((id) => idsGanadosTodos.has(id))
const sinDesenlace = idsPresWin.size - cohorteGanados.length

console.log('\n── 2 · TASA DE CONVERSIÓN ──')
console.log(`  El conjunto de proponentes SÍ existe: 'hgi6-6wh3' — Proponentes por Proceso`)
console.log(`  SECOP II. Por eso la tasa se mide y no se estima.`)
console.log('\n  COHORTE (un solo reloj: la fecha de publicación del proceso)')
console.log(`    se presentó en la ventana:            ${mil(idsPresWin.size)} procesos  ← DENOMINADOR`)
console.log(`    de esos, los que ganó:                ${mil(cohorteGanados.length)}`)
console.log(`    de esos, sin adjudicación a su nombre: ${mil(sinDesenlace)}`)
console.log('      (incluye los que perdió Y los que siguen sin desenlace publicado:')
console.log('       la fuente no distingue «perdió» de «todavía no se resuelve»)')
console.log(`    TASA: ${pct(cohorteGanados.length, idsPresWin.size)}`)
console.log(`  sin fecha de publicación, fuera de la ventana: ${mil(presSinFecha.length)}`)
console.log('\n  LECTURA de la tasa, en una línea: es un PISO de la de éxito — lo que aún')
console.log('  no tiene desenlace publicado cuenta acá como no ganado.')
console.log('\n  conteo alterno, con el reloj de la ADJUDICACIÓN (NO comparable con el de')
console.log('  arriba; se imprime para que nadie lo reconstruya mal):')
console.log(`    adjudicados con fecha en la ventana: ${mil(idsGanadosWin.size)}`)
console.log(`    de ellos, también proponentes publicados en la ventana: ${pct(ganadosQueEstanComoProponente.length, idsGanadosWin.size)}`)
console.log('    Lo que falte para el 100 % son procesos PUBLICADOS antes de la ventana')
console.log('    y ADJUDICADOS dentro: diferencia de reloj, no hueco de cobertura.')
console.log('\n  ⚠ PISO, NO TOTAL: los consorcios y uniones temporales llevan NIT')
console.log(`    '${NIT_AUSENTE}' en ambos conjuntos y no listan a sus miembros. Lo que el`)
console.log('    competidor haya presentado o ganado en consorcio NO está acá.')

// ── 5 · Punto 3 · El cruce con el radar de NEG ──────────────────────────────
// Causa por precedencia, y el orden es el del radar real: la consulta de
// ingesta filtra MODALIDAD y DEPARTAMENTO antes de que el proceso exista para
// nosotros; solo lo que pasa esos dos llega a clasificarse por código/texto.
console.log('\n── 3 · ¿CUÁNTOS DE LOS QUE GANÓ HABRÍA TRAÍDO EL RADAR DE NEG? ──')
console.log(`  universo de ingesta: ${MODALIDADES_INGESTA.length} modalidades · territorio: ${DEPARTAMENTOS_NEG.join(' + ')}`)
console.log(`  léxico ${VOCABULARIO_NEG_VERSION}\n`)

const filas = win.map((g) => {
  const modalidadOk = MODALIDADES_INGESTA.includes(g.modalidad)
  const territorioOk = esTerritorioNeg(String(g.depto ?? ''))
  const cl = clasificarProceso(g.categoria ?? null, g.objeto ?? null, TERMINOS_NEG, undefined, NEGATIVOS_NEG)
  const lexicoOk = cl.veredicto === 'si' || cl.veredicto === 'probable'
  const causas = []
  if (!modalidadOk) causas.push('modalidad excluida')
  if (!territorioOk) causas.push('territorio')
  if (!lexicoOk) causas.push('léxico')
  // Causa PRINCIPAL por el orden real del radar.
  const principal = !modalidadOk ? 'modalidad excluida' : !territorioOk ? 'territorio' : !lexicoOk ? 'léxico' : null
  return { ...g, modalidadOk, territorioOk, lexicoOk, senal: cl.senal, terminos: cl.terminos, bloqueado_por: cl.bloqueado_por, causas, principal }
})

const traidos = filas.filter((f) => f.principal === null)
console.log(`  LO HABRÍA TRAÍDO: ${pct(traidos.length, filas.length)}`)
const porCausa = new Map()
for (const f of filas.filter((x) => x.principal)) {
  const t = porCausa.get(f.principal) ?? { n: 0, valor: 0 }
  t.n++; t.valor += Number(f.valor) || 0; porCausa.set(f.principal, t)
}
console.log('\n  causa PRINCIPAL de los que NO habría traído (precedencia del radar real:')
console.log('  modalidad → territorio → léxico; la consulta filtra las dos primeras):')
for (const [c, t] of [...porCausa].sort((a, b) => b[1].n - a[1].n)) {
  console.log(`    ${c.padEnd(20)} ${pct(t.n, filas.length).padEnd(26)} ${pesos(t.valor)}`)
}

console.log('\n  ── LA LISTA CONCRETA, proceso por proceso ──')
for (const f of filas) {
  const marca = f.principal === null ? '✔ LO TRAE' : `✘ ${f.principal}`
  console.log(`\n  ${marca}  ·  ${f.referencia ?? f.id}`)
  console.log(`     entidad:    ${String(f.entidad ?? '—').slice(0, 70)}`)
  console.log(`     territorio: ${f.depto ?? '—'} / ${f.ciudad ?? '—'}   ${f.territorioOk ? '(NEG)' : '(fuera)'}`)
  console.log(`     modalidad:  ${f.modalidad ?? '—'}   ${f.modalidadOk ? '(en ingesta)' : '(excluida)'}`)
  console.log(`     adjudicado: ${pesos(f.valor)}   el ${String(f.fecha ?? '—').slice(0, 10)}`)
  console.log(`     léxico:     señal '${f.senal}'` +
    (f.terminos?.length ? ` · términos: ${f.terminos.slice(0, 6).join(', ')}` : ' · ningún término') +
    (f.bloqueado_por ? ` · VETADO por '${f.bloqueado_por}'` : ''))
  if (f.causas.length > 1) console.log(`     (falla además por: ${f.causas.filter((c) => c !== f.principal).join(', ')})`)
  if (f.url) console.log(`     ${f.url}`)
}

if (idsSinCorroborar.length) {
  console.log('\n  ── ADJUDICACIONES EMPAREJADAS POR NOMBRE QUE NO CORROBORARON ──')
  console.log('  (el nombre empata pero el NIT no figura como proponente del proceso:')
  console.log('   puede ser otra empresa de nombre parecido, o un proceso cuyo registro')
  console.log('   de proponentes no quedó publicado. NO se cuentan en nada de lo de arriba.)')
  for (const id of idsSinCorroborar.slice(0, 40)) console.log(`    ${id}`)
  if (idsSinCorroborar.length > 40) console.log(`    … y ${idsSinCorroborar.length - 40} más`)
}

console.log('\n── LO QUE ESTO ES Y LO QUE NO ──')
console.log('  ES: qué tanto del negocio ganado por un competidor cae dentro de lo que')
console.log('  el radar mira hoy, y por qué queda afuera lo que queda afuera.')
console.log('  NO ES: una estimación de lo que NEG habría ganado. Que el radar lo traiga')
console.log('  no dice que NEG pueda, quiera o deba presentarse.\n')

const ruta = arg('--json')
if (ruta) {
  mkdirSync(dirname(ruta), { recursive: true })
  writeFileSync(ruta, JSON.stringify({
    medido_en: new Date().toISOString(), nit: NIT, ventana: { desde: DESDE, hasta: HOY, meses: MESES },
    lexico_version: VOCABULARIO_NEG_VERSION,
    asimetria: {
      filas_adjudicadas_conjunto: Number(adjTot.n),
      sin_nit_del_adjudicado: Number(adjSinNit.n),
      emparejados_por_nit: new Set(porNit.map((g) => g.id)).size,
      emparejados_por_nombre_corroborados: idsCorroborados.size,
      por_nombre_sin_corroborar: idsSinCorroborar.length,
    },
    adjudicados_historico: ganados.length, adjudicados_sin_fecha: sinFecha.length,
    adjudicados_ventana: win.length, valor_ventana: valorTotal,
    presentados_ventana: idsPresWin.size, ganados_ventana: idsGanadosWin.size,
    cohorte: { denominador: idsPresWin.size, ganados: cohorteGanados.length, sin_desenlace: sinDesenlace },
    habria_traido: traidos.length,
    por_causa: Object.fromEntries([...porCausa].map(([k, v]) => [k, v])),
    procesos: filas.map((f) => ({
      referencia: f.referencia, id: f.id, entidad: f.entidad, depto: f.depto,
      modalidad: f.modalidad, valor: Number(f.valor) || null, fecha: f.fecha,
      lo_trae: f.principal === null, causa_principal: f.principal, causas: f.causas,
      senal: f.senal, terminos: f.terminos, bloqueado_por: f.bloqueado_por,
    })),
  }, null, 1) + '\n', 'utf8')
  console.log(`✔ JSON: ${ruta}`)
}
