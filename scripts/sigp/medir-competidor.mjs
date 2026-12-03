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
const nombres = await consultar(PROCESOS,
  `SELECT nombre_del_proveedor AS nom, count(1) AS n` +
  ` WHERE nit_del_proveedor_adjudicado='${NIT}' GROUP BY nombre_del_proveedor` +
  ` |> SELECT nom, n ORDER BY n DESC LIMIT 5`)
console.log(`\nIdentidad confirmada en la fuente · ${nombres.length} grafía(s) del nombre para este NIT`)
console.log('(no se imprime el nombre: el informe lo rotula «el competidor»)')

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
const ganados = await consultar(PROCESOS,
  `SELECT id_del_proceso AS id, id_del_portafolio AS portafolio,` +
  ` referencia_del_proceso AS referencia, entidad, nit_entidad AS nit_ent,` +
  ` departamento_entidad AS depto, ciudad_entidad AS ciudad,` +
  ` modalidad_de_contratacion AS modalidad, descripci_n_del_procedimiento AS objeto,` +
  ` codigo_principal_de_categoria AS categoria, precio_base AS presupuesto,` +
  ` valor_total_adjudicacion AS valor, fecha_adjudicacion AS fecha,` +
  ` fecha_de_publicacion_del AS publicado, urlproceso.url AS url` +
  ` WHERE nit_del_proveedor_adjudicado='${NIT}'` +
  ` |> SELECT * ORDER BY fecha DESC LIMIT 20000`)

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

console.log('\n── 2 · TASA DE CONVERSIÓN ──')
console.log(`  El conjunto de proponentes SÍ existe: 'hgi6-6wh3' — Proponentes por Proceso`)
console.log(`  SECOP II. Por eso la tasa se mide y no se estima.`)
console.log(`\n  se presentó (proponente) en la ventana: ${mil(idsPresWin.size)} procesos distintos`)
console.log(`  sin fecha de publicación, fuera de la ventana: ${mil(presSinFecha.length)}`)
console.log(`  ganó en la ventana:                    ${mil(idsGanadosWin.size)} procesos`)
console.log(`  TASA: ${pct(idsGanadosWin.size, idsPresWin.size)}`)
console.log(`\n  control de consistencia — ganados que TAMBIÉN figuran como proponente:`)
console.log(`    ${pct(ganadosQueEstanComoProponente.length, idsGanadosWin.size)}`)
console.log('    Si está muy por debajo del 100 %, los dos conjuntos no cubren lo mismo')
console.log('    y la tasa mezcla poblaciones: hay que decirlo antes de usarla.')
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
    adjudicados_historico: ganados.length, adjudicados_sin_fecha: sinFecha.length,
    adjudicados_ventana: win.length, valor_ventana: valorTotal,
    presentados_ventana: idsPresWin.size, ganados_ventana: idsGanadosWin.size,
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
