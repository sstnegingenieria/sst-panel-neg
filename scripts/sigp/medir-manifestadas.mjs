#!/usr/bin/env node
/**
 * ¿CUÁNTOS PROCESOS LLEGARON A `manifestada` Y NUNCA ALCANZARON `presentada`?
 *
 * ══════════════════════════════════════════════════════════════════════════
 * CUENTA: ninguna. Este acto NO toca Firebase ni la red.
 * Lee los TRES LIBROS DE EXCEL del registro del área (CM-FT-CPG-26) con el
 * MISMO parser puro que produjo los documentos de `licitaciones`, así que el
 * resultado es el ORIGEN del dato, no una relectura de la copia.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * POR QUÉ EXISTE
 *
 * No para imputar una pérdida. Para medir **el tamaño de lo que hoy no se
 * sabe**: procesos que el registro dejó en un estado intermedio sin desenlace
 * ni motivo. Eso es distinto de una pérdida comprobada, y es suficiente.
 *
 * LA SALVEDAD QUE MANDA SOBRE TODO LO DEMÁS
 *
 * `manifestada` en los migrados NO es un acto del panel: es el cubo donde cayó
 * un VALOR CRUDO de la hoja de cálculo. Por eso el bloque 1 del informe es la
 * tabla cruda → mapeado: sin leerla, cualquier conteo de abajo dice otra cosa
 * de la que parece. Si la composición del cubo no permite la lectura
 * «manifestó interés y no presentó», el informe lo DICE en vez de estimarlo.
 *
 * USO
 *   npx vite-node scripts/sigp/medir-manifestadas.mjs
 *   npx vite-node scripts/sigp/medir-manifestadas.mjs --datos <carpeta>
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as XLSX from 'xlsx'

import {
  importarLicitaciones, mapearEstado, detectarEncabezado, colExacta,
  claveProceso, texto, ESTADOS_PRESENTADO,
} from '../../src/utils/sigp/importarLicitaciones.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))
const RAIZ = resolve(__dirname, '../..')

const arg = (n, def = null) => {
  const i = process.argv.indexOf(n)
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1] : def
}

/** Las seis hojas, copiadas verbatim de `functions/scripts/importar-licitaciones.js`. */
const FUENTES = [
  { archivo: 'FORMATO DE CONTROL DE PROCESOS DE GOBIERNO (1).xlsx', hoja: 'LICITACIONES EN PROCESO Y PRESE', anio_declarado: 2026 },
  { archivo: 'FORMATO DE CONTROL DE PROCESOS DE GOBIERNO (1).xlsx', hoja: 'LICITACIONES  LEIDAS Y NO PRESE', anio_declarado: 2026 },
  { archivo: 'PROCESOS 2024 2026.xlsx', hoja: '2024', anio_declarado: 2024 },
  { archivo: 'PROCESOS 2024 2026.xlsx', hoja: '2025', anio_declarado: 2025 },
  {
    archivo: 'PROCESOS.xlsx', hoja: 'PRESENTADAS', anio_declarado: 2022,
    modalidad_externa: {
      estados: ['GANADO', 'GANADA'], modalidad: 'minima_cuantia',
      fuente: 'SECOP II · dataset jbjy-vk9h (datos.gov.co)',
    },
  },
]

const DATOS = arg('--datos', resolve(RAIZ, '../wt-licitaciones/_datos'))
const mil = (n) => n === null || n === undefined ? '—' : Number(n).toLocaleString('es-CO')
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)} %` : '—')

function leerHoja(fuente) {
  const buf = readFileSync(resolve(DATOS, fuente.archivo))
  const ws = XLSX.read(buf, { type: 'buffer' }).Sheets[fuente.hoja]
  if (!ws) throw new Error(`No existe la hoja "${fuente.hoja}" en ${fuente.archivo}`)
  const filas = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true })
  return { ...fuente, filas }
}

const hojas = FUENTES.map(leerHoja)
const rep = importarLicitaciones(hojas)

// ── Join por número de proceso para recuperar el ESTADO CRUDO de cada fila ──
// El parser no conserva el crudo en el registro. Se recupera releyendo las
// hojas con los MISMOS helpers (`detectarEncabezado`/`colExacta`) y tomando la
// PRIMERA ocurrencia de cada clave — la misma regla de dedupe del importador.
const crudoPorClave = new Map()
const tablaCruda = new Map() // crudo → { mapeado, n, hojas:Set }
for (const h of hojas) {
  const iHead = detectarEncabezado(h.filas)
  const head = (h.filas[iHead] ?? []).map((c) => texto(c).toUpperCase().trim())
  const cNum = colExacta(head, 'NUMERO', 'NÚMERO', 'NUMERO DE PROCESO')
  const cEst = colExacta(head, 'ESTADO')
  if (cNum < 0 || cEst < 0) {
    console.log(`  ⚠ ${h.hoja}: no se ubicó NUMERO (${cNum}) o ESTADO (${cEst}) — se omite del join`)
    continue
  }
  for (let i = iHead + 1; i < h.filas.length; i++) {
    const fila = h.filas[i] ?? []
    const clave = claveProceso(fila[cNum])
    const crudo = texto(fila[cEst]).trim()
    if (!clave) continue
    if (!crudoPorClave.has(clave)) crudoPorClave.set(clave, { crudo, hoja: h.hoja })
    const k = crudo === '' ? '(vacío)' : crudo
    const t = tablaCruda.get(k) ?? { mapeado: mapearEstado(fila[cEst]).estado, n: 0, hojas: new Set() }
    t.n++; t.hojas.add(h.hoja); tablaCruda.set(k, t)
  }
}

const R = rep.registros
const TOTAL = R.length

console.log('\n═══════════════════════════════════════════════════════════════')
console.log('  LO QUE HOY NO SE SABE — procesos sin desenlace en el registro')
console.log(`  Fuente: los 3 libros del área · parser puro · ${TOTAL} procesos`)
console.log('═══════════════════════════════════════════════════════════════')

// ── 1 · LA SALVEDAD PRIMERO: qué representa cada estado ─────────────────────
console.log('\n── 1 · QUÉ SIGNIFICA CADA ESTADO (crudo de la hoja → estado del panel) ──')
console.log('  Sin esta tabla, los conteos de abajo dicen otra cosa de la que parecen.\n')
const filasTabla = [...tablaCruda.entries()].sort((a, b) => b[1].n - a[1].n)
console.log(`  ${'CRUDO EN LA HOJA'.padEnd(20)} ${'→ ESTADO DEL PANEL'.padEnd(22)} ${'FILAS'.padStart(6)}`)
for (const [crudo, t] of filasTabla) {
  console.log(`  ${crudo.padEnd(20)} ${('→ ' + t.mapeado).padEnd(22)} ${String(t.n).padStart(6)}`)
}

// ── 2 · El conteo, con denominador y período ────────────────────────────────
const porEstado = new Map()
for (const r of R) porEstado.set(r.estado, (porEstado.get(r.estado) ?? 0) + 1)
const anios = [...new Set(R.map((r) => r.anio))].sort()

console.log('\n── 2 · EL CONTEO ──')
console.log(`  Denominador: ${TOTAL} procesos migrados`)
console.log(`  Período: ${anios[0]}–${anios[anios.length - 1]} (años con dato: ${anios.join(', ')})`)
console.log('\n  distribución completa de estados:')
for (const [e, n] of [...porEstado].sort((a, b) => b[1] - a[1])) {
  const marca = e === 'manifestada' ? ' ←' : ESTADOS_PRESENTADO.includes(e) ? ' (cuenta como presentado)' : ''
  console.log(`    ${e.padEnd(16)} ${String(n).padStart(4)}  ${pct(n, TOTAL).padStart(7)}${marca}`)
}

const manif = R.filter((r) => r.estado === 'manifestada')
const presentados = R.filter((r) => ESTADOS_PRESENTADO.includes(r.estado))
console.log(`\n  manifestada: ${manif.length} de ${TOTAL} = ${pct(manif.length, TOTAL)}`)
console.log(`  COMPARADOR HONESTO — "presentado" son SEIS estados, no solo 'presentada':`)
console.log(`    ${ESTADOS_PRESENTADO.join(', ')}`)
console.log(`    presentados en total: ${presentados.length} de ${TOTAL} = ${pct(presentados.length, TOTAL)}`)
console.log(`    (de ellos, 'presentada' a secas: ${porEstado.get('presentada') ?? 0})`)

console.log('\n  manifestada por año y hoja de origen:')
for (const a of anios) {
  const m = manif.filter((r) => r.anio === a)
  if (!m.length) continue
  const hs = [...new Set(m.map((r) => r.fuente.hoja))].join(' · ')
  console.log(`    ${a}: ${String(m.length).padStart(3)}   ${hs}`)
}
console.log('\n  composición cruda del cubo `manifestada`:')
const compos = new Map()
for (const r of manif) {
  const c = crudoPorClave.get(claveProceso(r.numero_proceso))?.crudo || '(sin join)'
  compos.set(c, (compos.get(c) ?? 0) + 1)
}
for (const [c, n] of [...compos].sort((a, b) => b[1] - a[1])) {
  console.log(`    ${(c || '(vacío)').padEnd(20)} ${String(n).padStart(4)}`)
}

// ── 3 · Motivo de descarte registrado ───────────────────────────────────────
const conMotivo = manif.filter((r) => r.motivo_descarte !== null)
const sinMotivo = manif.filter((r) => r.motivo_descarte === null)
console.log('\n── 3 · ¿CUÁNTOS TIENEN MOTIVO REGISTRADO? ──')
console.log(`  con motivo de descarte: ${conMotivo.length} de ${manif.length} = ${pct(conMotivo.length, manif.length)}`)
console.log(`  SIN motivo (se quedaron ahí): ${sinMotivo.length} de ${manif.length} = ${pct(sinMotivo.length, manif.length)}`)
if (conMotivo.length) {
  const pm = new Map()
  for (const r of conMotivo) pm.set(r.motivo_descarte, (pm.get(r.motivo_descarte) ?? 0) + 1)
  console.log('  motivos presentes:', [...pm].map(([k, v]) => `${k}=${v}`).join(' · '))
}
console.log('\n  ⚠ `motivo_descarte` solo se puebla cuando el estado mapeado es `descartada`')
console.log('    (ver `parsearHoja`): para un `manifestada` el campo es null POR')
console.log('    CONSTRUCCIÓN del importador, no por silencio del área. El dato que')
console.log('    sí discrimina es la OBSERVACIÓN CRUDA, abajo.')

const sinObs = manif.filter((r) => texto(r.observacion_cruda).trim() === '')
const conObs = manif.filter((r) => texto(r.observacion_cruda).trim() !== '')
console.log(`\n  con observación cruda (alguna anotación): ${conObs.length} de ${manif.length} = ${pct(conObs.length, manif.length)}`)
console.log(`  SIN ninguna anotación: ${sinObs.length} de ${manif.length} = ${pct(sinObs.length, manif.length)}`)

// ── 4 · Presupuesto agregado de los que se quedaron sin motivo ──────────────
const sumar = (xs) => xs.reduce((a, r) => a + (r.presupuesto_oficial ?? 0), 0)
const conPpto = (xs) => xs.filter((r) => r.presupuesto_oficial !== null)
console.log('\n── 4 · PRESUPUESTO OFICIAL AGREGADO ──')
for (const [et, xs] of [['todos los manifestada', manif], ['sin motivo registrado', sinMotivo], ['sin ninguna anotación', sinObs]]) {
  const cp = conPpto(xs)
  console.log(`  ${et}:`)
  console.log(`    con cifra de presupuesto: ${cp.length} de ${xs.length}` +
    (xs.length - cp.length ? `  (${xs.length - cp.length} sin cifra — NO se estiman)` : ''))
  console.log(`    agregado: $ ${mil(sumar(xs))}`)
}
const sinColumna = manif.filter((r) => !r.presupuesto_columna_presente)
if (sinColumna.length) {
  console.log(`\n  ⚠ ${sinColumna.length} de los manifestada vienen de una hoja SIN columna de`)
  console.log('    presupuesto oficial: su ausencia de cifra es de la hoja, no del proceso.')
}

// ── 5 · ¿Siguen vivos? ──────────────────────────────────────────────────────
const hoy = new Date().toISOString().slice(0, 10)
const vivos = manif.filter((r) => r.cronograma.cierre && r.cronograma.cierre >= hoy)
const cerrados = manif.filter((r) => r.cronograma.cierre && r.cronograma.cierre < hoy)
const sinCierre = manif.filter((r) => !r.cronograma.cierre)
console.log('\n── 5 · ¿SIGUEN VIVOS? (un manifestada con cierre futuro no está «quieto») ──')
console.log(`  cierre ya pasado (al ${hoy}): ${cerrados.length}`)
console.log(`  cierre todavía futuro:        ${vivos.length}`)
console.log(`  sin fecha de cierre:          ${sinCierre.length}  ← aquí no se puede afirmar nada`)

console.log('\n── LO QUE ESTO ES Y LO QUE NO ──')
console.log('  ES: el tamaño de lo que el registro no permite saber hoy.')
console.log('  NO ES: pérdida comprobada. Un proceso sin desenlace anotado pudo')
console.log('  presentarse y no quedar registrado, o no presentarse por una razón')
console.log('  buena que nadie escribió. La medida es la AUSENCIA DE REGISTRO.\n')

const ruta = arg('--json')
if (ruta) {
  mkdirSync(dirname(ruta), { recursive: true })
  writeFileSync(ruta, JSON.stringify({
    medido_en: new Date().toISOString(),
    total: TOTAL, anios,
    tabla_cruda: filasTabla.map(([crudo, t]) => ({ crudo, mapeado: t.mapeado, filas: t.n })),
    por_estado: Object.fromEntries(porEstado),
    manifestada: {
      n: manif.length,
      composicion_cruda: Object.fromEntries(compos),
      con_motivo: conMotivo.length, sin_motivo: sinMotivo.length,
      con_observacion: conObs.length, sin_observacion: sinObs.length,
      presupuesto_sin_motivo: sumar(sinMotivo),
      presupuesto_sin_observacion: sumar(sinObs),
      cierre_pasado: cerrados.length, cierre_futuro: vivos.length, sin_cierre: sinCierre.length,
    },
    presentados_seis_estados: presentados.length,
  }, null, 1) + '\n', 'utf8')
  console.log(`✔ JSON: ${ruta}`)
}
