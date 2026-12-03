#!/usr/bin/env node
/**
 * MEDICIÓN DE LA LLAVE DE IDENTIDAD de una licitación.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * CUENTA: ninguna. Este acto NO toca Firebase.
 *
 * Lee el dataset PÚBLICO `p6dx-8zbt` de datos.gov.co por HTTP anónimo. Sin
 * credenciales de ningún tipo. No escribe en Firestore; solo imprime, y
 * opcionalmente guarda el JSON crudo que se le indique.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * POR QUÉ EXISTE
 *
 * Las tasas de colisión y partición de `docs/llave-identidad-licitaciones.md`
 * son el insumo de una decisión de arquitectura. Un número sin forma de
 * recalcularlo se vuelve folclore del proyecto en tres semanas — y este
 * además caduca: el dataset cambia de tamaño (ver
 * `docs/tamano-dataset-serie-diaria.md`), así que las tasas hay que poder
 * repetirlas.
 *
 * LAS DOS TASAS
 *
 *   COLISIÓN  una llave que cubre >1 `id_del_portafolio`  → funde procesos
 *   PARTICIÓN un `id_del_portafolio` que produce >1 llave → separa un proceso
 *
 * El árbitro de las dos es `id_del_portafolio`, el identificador nativo de
 * licitación del dataset. Las dos importan y apuntan en direcciones opuestas.
 *
 * REGLAS DURAS
 *
 *   - NINGÚN filtro `>=` sobre fechas. Un `>=` sobre una columna de fecha
 *     excluye los nulos y fabrica una pérdida que no existe.
 *   - Los nulos se cuentan APARTE, antes de cualquier tasa.
 *   - El denominador va impreso al lado de cada porcentaje.
 *
 * TRAMPA DE LA API, documentada porque costó doce consultas en 400 pelado:
 * repetir una expresión larga (la cadena de `replace` de los sufijos de fase)
 * en SELECT + WHERE + GROUP BY infla la URL y Socrata responde HTTP 400 sin
 * cuerpo. La expresión se proyecta UNA vez con alias en la primera etapa del
 * pipe y las etapas siguientes agrupan por el alias.
 *
 * USO
 *   node scripts/sigp/medir-llave-identidad.mjs
 *   node scripts/sigp/medir-llave-identidad.mjs --json <ruta>
 */

import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

const BASE = 'https://www.datos.gov.co/resource/p6dx-8zbt.json'

/** Territorio NEG, copiado de `esTerritorioNeg` en `src/utils/sigp/semaforo.ts`. */
const DEPARTAMENTOS_NEG = ['Distrito Capital de Bogotá', 'Cundinamarca']

/** Copiado de MODALIDADES_INGESTA en `src/utils/sigp/secopConsulta.ts`. Si allá
 *  cambian, acá hay que cambiarlas o las tasas dejan de ser comparables. */
const MODALIDADES_INGESTA = [
  'Mínima cuantía',
  'Selección Abreviada de Menor Cuantía',
  'Seleccion Abreviada Menor Cuantia Sin Manifestacion Interes',
  'Contratación régimen especial (con ofertas)',
]

/**
 * Las siete etiquetas de fase observadas en `referencia_del_proceso`, en la
 * forma ` (<etiqueta>)`. La lista es EMPÍRICA, no normativa: una etiqueta que
 * no esté acá no se quita, y entonces parte el proceso. El quitado DISTINGUE
 * mayúsculas — por eso «observaciones» aparece dos veces con distinta O.
 */
const FASES = [
  'Presentación de oferta',
  'Presentación de observaciones',
  'Presentación de Observaciones',
  'Manifestación de interés (Menor Cuantía)',
  'Fase de ofertas',
  'Clarification submission',
  'Pré-Calificación de competidores',
]

const lista = (xs) => xs.map((s) => `'${s.replace(/'/g, "''")}'`).join(',')

const UNIVERSO =
  `departamento_entidad IN (${lista(DEPARTAMENTOS_NEG)})` +
  ` AND modalidad_de_contratacion IN (${lista(MODALIDADES_INGESTA)})`

/**
 * La normalización declarada: quitar sufijo de fase → trim → upper.
 * `espacios: false` AÑADE el borrado de todos los espacios internos — la
 * variante que se midió y se DESCARTÓ (duplica las colisiones y compra un
 * portafolio de partición en 150.329).
 */
function refNormalizada({ espacios = true } = {}) {
  let e = 'referencia_del_proceso'
  for (const f of FASES) e = `replace(${e}, ' (${f})', '')`
  e = `trim(${e})`
  if (!espacios) e = `replace(${e}, ' ', '')`
  return `upper(${e})`
}

async function consultar(query) {
  const url = `${BASE}?$query=${encodeURIComponent(query)}`
  let ultimo
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'medir-llave/1.0' } })
      if (!r.ok) { ultimo = `HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`; continue }
      return await r.json()
    } catch (e) { ultimo = String(e) }
  }
  throw new Error(`consulta fallida tras 4 intentos — ${ultimo}\n  query: ${query}`)
}

/**
 * Mide las dos tasas de una llave. `partes` son las expresiones que la
 * componen; se proyectan UNA vez con alias (ver la trampa del encabezado) y
 * las etapas siguientes agrupan por los alias.
 */
async function medirLlave(partes, { filtroExtra = null } = {}) {
  const alias = partes.map((_, i) => `k${i + 1}`)
  const where = filtroExtra ? `${UNIVERSO} AND ${filtroExtra}` : UNIVERSO
  const proy = partes.map((p, i) => `${p} AS ${alias[i]}`).join(', ')
  const ks = alias.join(', ')
  // Etapa 1: proyectar. Etapa 2: colapsar (llave × portafolio).
  const base =
    `SELECT ${proy}, id_del_portafolio AS p WHERE ${where}` +
    ` |> SELECT ${ks}, p, count(1) AS f GROUP BY ${ks}, p`
  // No sombrear un alias entre etapas: `f` pasa a `sf`.
  const cola =
    ' |> SELECT count(1) AS grupos, sum(case(n > 1, 1, true, 0)) AS malos,' +
    ' sum(sf) AS filas, sum(case(n > 1, sf, true, 0)) AS filas_malas'
  const col = base + ` |> SELECT ${ks}, count(1) AS n, sum(f) AS sf GROUP BY ${ks}` + cola
  const par = base + ' |> SELECT p, count(1) AS n, sum(f) AS sf GROUP BY p' + cola
  const [[c], [p]] = await Promise.all([consultar(col), consultar(par)])
  return {
    colision: { malos: +c.malos, grupos: +c.grupos, filas_malas: +c.filas_malas, filas: +c.filas },
    particion: { malos: +p.malos, grupos: +p.grupos, filas_malas: +p.filas_malas, filas: +p.filas },
  }
}

const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(3)} %` : '—')
const mil = (n) => Number(n).toLocaleString('es-CO')

function fila(etiqueta, r) {
  const c = r.colision, p = r.particion
  console.log(
    `${etiqueta.padEnd(34)}| ${String(mil(c.malos)).padStart(6)}/${String(mil(c.grupos)).padEnd(8)} ` +
    `${pct(c.malos, c.grupos).padStart(8)} ${pct(c.filas_malas, c.filas).padStart(8)} | ` +
    `${String(mil(p.malos)).padStart(6)}/${String(mil(p.grupos)).padEnd(8)} ` +
    `${pct(p.malos, p.grupos).padStart(8)} ${pct(p.filas_malas, p.filas).padStart(8)}`
  )
}

const CAB =
  `${''.padEnd(34)}|            COLISIÓN (llave → >1 portafolio)  |` +
  '            PARTICIÓN (portafolio → >1 llave)'

const REF = refNormalizada()
const REF_SIN = refNormalizada({ espacios: false })
const CON_FECHA = 'fecha_de_publicacion_del IS NOT NULL'

const salida = {}

// ── 1 · Nulos, antes de cualquier tasa ───────────────────────────────────────
const [nulos] = await consultar(
  'SELECT count(1) AS filas_universo,' +
  ' sum(case(referencia_del_proceso IS NULL, 1, true, 0)) AS ref_nula,' +
  ` sum(case(${REF} = '', 1, true, 0)) AS refnorm_vacia,` +
  ' sum(case(nit_entidad IS NULL, 1, true, 0)) AS nit_nulo,' +
  ' sum(case(entidad IS NULL, 1, true, 0)) AS nombre_nulo,' +
  ' sum(case(precio_base IS NULL, 1, true, 0)) AS precio_nulo,' +
  ' sum(case(fecha_de_publicacion_del IS NULL, 1, true, 0)) AS fecha_nula,' +
  ' sum(case(id_del_portafolio IS NULL, 1, true, 0)) AS portafolio_nulo' +
  ` WHERE ${UNIVERSO}`
)
salida.nulos = nulos
console.log('\n── NULOS ' + '─'.repeat(60))
const N = +nulos.filas_universo
console.log(`universo: ${mil(N)} filas`)
for (const [k, v] of Object.entries(nulos)) {
  if (k === 'filas_universo') continue
  console.log(`  ${k.padEnd(18)} ${String(mil(+v)).padStart(8)}  ${pct(+v, N)}`)
}

// ── 2 · Acumulativas sobre el subconjunto CON fecha (las 4 comparables) ──────
console.log('\n── A · subconjunto CON fecha presente ' + '─'.repeat(32))
console.log(CAB)
salida.A = {}
const acumA = [
  ['1   referencia normalizada', [REF]],
  ['1+2 + NIT de la entidad', [REF, 'nit_entidad']],
  ['1+2+3 + precio_base', [REF, 'nit_entidad', 'precio_base']],
  ['1+2+3+4 + fecha y hora', [REF, 'nit_entidad', 'precio_base', 'fecha_de_publicacion_del']],
]
for (const [et, partes] of acumA) {
  salida.A[et] = await medirLlave(partes, { filtroExtra: CON_FECHA })
  fila(et, salida.A[et])
}

// ── 3 · Acumulativas sobre el universo ENTERO (llaves sin nulos) ─────────────
console.log('\n── B · universo ENTERO ' + '─'.repeat(47))
console.log(CAB)
salida.B = {}
for (const [et, partes] of acumA.slice(0, 3)) {
  salida.B[et] = await medirLlave(partes)
  fila(et, salida.B[et])
}

// ── 4 · Normalización y campo de entidad, cara a cara ───────────────────────
console.log('\n── C · espacios y NIT-vs-NOMBRE, universo entero ' + '─'.repeat(21))
console.log(CAB)
salida.C = {}
const caraACara = [
  ['ref sin espacios + NIT', [REF_SIN, 'nit_entidad']],
  ['ref con espacios + NIT', [REF, 'nit_entidad']],
  ['ref sin espacios + NOMBRE', [REF_SIN, 'entidad']],
  ['ref con espacios + NOMBRE', [REF, 'entidad']],
]
for (const [et, partes] of caraACara) {
  salida.C[et] = await medirLlave(partes)
  fila(et, salida.C[et])
}

// ── 5 · Controles nativos: la URL del aviso y el id de proceso ──────────────
console.log('\n── D · controles nativos (nivel FASE, no licitación) ' + '─'.repeat(17))
console.log(CAB)
salida.D = {}
for (const [et, partes] of [
  ['urlproceso.url (noticeUID)', ['urlproceso.url']],
  ['id_del_proceso', ['id_del_proceso']],
]) {
  salida.D[et] = await medirLlave(partes)
  fila(et, salida.D[et])
}

console.log(
  '\nLa colisión funde procesos distintos; la partición separa uno solo.\n' +
  'Piso de referencia: `id_del_portafolio` es la verdad del dataset — 4 de\n' +
  '150.329 portafolios (0,003 %) cruzan más de una entidad.\n'
)

const ruta = (() => {
  const i = process.argv.indexOf('--json')
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1]
    : null
})()
if (ruta) {
  mkdirSync(dirname(ruta), { recursive: true })
  writeFileSync(ruta, JSON.stringify(salida, null, 1) + '\n', 'utf8')
  console.log(`✔ JSON crudo: ${ruta}`)
}
