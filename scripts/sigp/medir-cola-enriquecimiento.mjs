#!/usr/bin/env node
/**
 * ¿CUÁNTOS DOCUMENTOS AL DÍA NECESITAN ENRIQUECIMIENTO?
 *
 * ══════════════════════════════════════════════════════════════════════════
 * CUENTA: ninguna. Este acto NO toca Firebase.
 * Lee el dataset PÚBLICO `p6dx-8zbt` por HTTP anónimo. Sin credenciales.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * POR QUÉ EXISTE
 *
 * El tope de aperturas del raspador (`docs/diseno-raspador-enriquecimiento.md`
 * §4) es una constante del código. La constante no se negocia; **el valor sí**,
 * y no se fija a ojo: se fija contra la distribución real de llegadas diarias,
 * no contra el promedio.
 *
 * LO QUE ESTO MIDE, Y LO QUE NO PUEDE MEDIR
 *
 * Mide, del conjunto abierto: cuántos PORTAFOLIOS nuevos entran por día al
 * universo del radar (territorio NEG × las cuatro modalidades de ingesta), y
 * cuántos llegan con la categoría UNSPSC en `UNSPECIFIED`.
 *
 * NO puede medir el filtro del léxico ni el estado «ya tiene cronograma»: eso
 * vive en la colección `licitaciones` de Firestore y necesita la LLAVE DE
 * LECTURA. Lo que sale de acá es por tanto una **cota superior** del tamaño de
 * la cola, y el documento lo dice así.
 *
 * REGLAS DURAS
 *
 *  - **Ningún filtro `>=` sobre fechas.** Se agrupa POR día, no se filtra: las
 *    filas sin fecha caen en su propio grupo y se reportan aparte. Recortar la
 *    ventana es una decisión del ANÁLISIS, declarada, sobre el dato completo.
 *  - Denominador al lado de cada porcentaje.
 *  - Percentiles, no promedio: un promedio sobre días hábiles y fines de semana
 *    mezclados describe un día que no existe.
 *
 * USO
 *   node scripts/sigp/medir-cola-enriquecimiento.mjs
 *   node scripts/sigp/medir-cola-enriquecimiento.mjs --json <ruta> --dias 90
 */

import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

const BASE = 'https://www.datos.gov.co/resource/p6dx-8zbt.json'

/** Copiado de `esTerritorioNeg` (`src/utils/sigp/semaforo.ts`). */
const DEPARTAMENTOS_NEG = ['Distrito Capital de Bogotá', 'Cundinamarca']

/** Copiado de MODALIDADES_INGESTA (`src/utils/sigp/secopConsulta.ts`). */
const MODALIDADES_INGESTA = [
  'Mínima cuantía',
  'Selección Abreviada de Menor Cuantía',
  'Seleccion Abreviada Menor Cuantia Sin Manifestacion Interes',
  'Contratación régimen especial (con ofertas)',
]

/** `CATEGORIA_SIN_CLASIFICAR` de `secopMapeo.ts:556`. */
const CATEGORIA_SIN_CLASIFICAR = 'UNSPECIFIED'

/** Estados que NO son «ya se adjudicó» ni el cubo de basura del dataset. */
const ESTADOS_CERRADOS = ['Adjudicado', 'No Definido']

const arg = (n, def = null) => {
  const i = process.argv.indexOf(n)
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1] : def
}
const lista = (xs) => xs.map((s) => `'${s.replace(/'/g, "''")}'`).join(',')
const mil = (n) => Number(n).toLocaleString('es-CO')
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(2)} %` : '—')

const UNIVERSO =
  `departamento_entidad IN (${lista(DEPARTAMENTOS_NEG)})` +
  ` AND modalidad_de_contratacion IN (${lista(MODALIDADES_INGESTA)})`

async function consultar(query) {
  const url = `${BASE}?$query=${encodeURIComponent(query)}`
  let ultimo
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'medir-cola/1.0' } })
      if (!r.ok) { ultimo = `HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`; continue }
      return await r.json()
    } catch (e) { ultimo = String(e) }
  }
  throw new Error(`consulta fallida tras 4 intentos — ${ultimo}\n  query: ${query}`)
}

/** Percentil por interpolación lineal; `xs` ordenado ascendente. */
function percentil(xs, p) {
  if (!xs.length) return null
  const i = (xs.length - 1) * p
  const lo = Math.floor(i), hi = Math.ceil(i)
  return lo === hi ? xs[lo] : xs[lo] + (xs[hi] - xs[lo]) * (i - lo)
}

// ── 1 · Llegadas por día ─────────────────────────────────────────────────────
// La expresión del día se proyecta UNA vez con alias: repetirla en SELECT +
// GROUP BY infla la URL y Socrata responde 400 pelado (trampa documentada en
// `medir-llave-identidad.mjs`).
const porDia = await consultar(
  'SELECT date_trunc_ymd(fecha_de_publicacion_del) AS dia, id_del_portafolio AS p,' +
  ` case(codigo_principal_de_categoria = '${CATEGORIA_SIN_CLASIFICAR}', 1, true, 0) AS u` +
  ` WHERE ${UNIVERSO}` +
  ' |> SELECT dia, p, count(1) AS f, max(u) AS pu GROUP BY dia, p' +
  ' |> SELECT dia, count(1) AS portafolios, sum(f) AS filas,' +
  ' sum(pu) AS portafolios_sin_categoria GROUP BY dia' +
  ' |> SELECT dia, portafolios, filas, portafolios_sin_categoria ORDER BY dia DESC LIMIT 20000'
)

const sinFecha = porDia.find((d) => !d.dia)
const dias = porDia
  .filter((d) => d.dia)
  .map((d) => ({
    dia: String(d.dia).slice(0, 10),
    portafolios: Number(d.portafolios),
    filas: Number(d.filas),
    sinCategoria: Number(d.portafolios_sin_categoria),
  }))
  .sort((a, b) => a.dia.localeCompare(b.dia))

// ── 2 · Cota superior del atraso inicial: vivos sin desenlace ───────────────
const [vivos] = await consultar(
  `SELECT id_del_portafolio AS p WHERE ${UNIVERSO}` +
  ` AND estado_resumen NOT IN (${lista(ESTADOS_CERRADOS)})` +
  ' GROUP BY id_del_portafolio |> SELECT count(1) AS n'
)

// ── 3 · Análisis ─────────────────────────────────────────────────────────────
const VENTANA = Number(arg('--dias', '90'))
const recientes = dias.slice(-VENTANA)
const esHabil = (iso) => {
  const d = new Date(`${iso}T12:00:00Z`).getUTCDay()
  return d >= 1 && d <= 5
}
const habiles = recientes.filter((d) => esHabil(d.dia))
const finDeSemana = recientes.filter((d) => !esHabil(d.dia))

const serie = habiles.map((d) => d.portafolios).sort((a, b) => a - b)
const serieSinCat = habiles.map((d) => d.sinCategoria).sort((a, b) => a - b)

console.log('\n── LLEGADAS DIARIAS AL UNIVERSO DEL RADAR ' + '─'.repeat(28))
console.log(`días con fecha, en total:        ${mil(dias.length)}`)
console.log(`portafolios sin fecha (aparte):  ${sinFecha ? mil(sinFecha.portafolios) : 0}` +
            `  ← no atribuibles a ningún día`)
console.log(`ventana de análisis declarada:   últimos ${VENTANA} días con dato` +
            ` (${recientes[0]?.dia} → ${recientes[recientes.length - 1]?.dia})`)
console.log(`  de ellos hábiles L–V:          ${habiles.length}`)
console.log(`  de ellos fin de semana:        ${finDeSemana.length}` +
            `  (mediana ${percentil(finDeSemana.map(d => d.portafolios).sort((a,b)=>a-b), 0.5)})`)

console.log('\nportafolios nuevos por DÍA HÁBIL:')
for (const [et, p] of [['mínimo', 0], ['p25', 0.25], ['mediana', 0.5], ['p75', 0.75],
                       ['p90', 0.9], ['p95', 0.95], ['p99', 0.99], ['máximo', 1]]) {
  const v = percentil(serie, p)
  console.log(`  ${et.padEnd(9)} ${v === null ? '—' : v.toFixed(1).padStart(8)}`)
}
const prom = serie.reduce((a, b) => a + b, 0) / (serie.length || 1)
console.log(`  (promedio ${prom.toFixed(1)} — se imprime solo para mostrar que no sirve)`)

console.log('\nde esos, los que llegan SIN categoría UNSPSC, por día hábil:')
for (const [et, p] of [['mediana', 0.5], ['p90', 0.9], ['p95', 0.95], ['máximo', 1]]) {
  const v = percentil(serieSinCat, p)
  console.log(`  ${et.padEnd(9)} ${v === null ? '—' : v.toFixed(1).padStart(8)}`)
}
const totRec = habiles.reduce((a, d) => a + d.portafolios, 0)
const totSin = habiles.reduce((a, d) => a + d.sinCategoria, 0)
console.log(`  acumulado de la ventana: ${mil(totSin)} de ${mil(totRec)} = ${pct(totSin, totRec)}`)

console.log('\n── COTA SUPERIOR DEL ATRASO INICIAL ' + '─'.repeat(34))
console.log(`portafolios del universo SIN desenlace: ${mil(Number(vivos.n))}`)
console.log('(incluye históricos estancados; la cola real del radar la define su')
console.log(' propia bandeja de Activas, en Firestore — acá no se puede ver)')

console.log('\nTope vigente en el diseño: 15 aperturas por corrida.')
console.log('Lo de arriba es COTA SUPERIOR: no aplica el léxico ni descuenta lo')
console.log('ya enriquecido. Para eso hace falta la LLAVE DE LECTURA.\n')

const ruta = arg('--json')
if (ruta) {
  mkdirSync(dirname(ruta), { recursive: true })
  writeFileSync(ruta, JSON.stringify({
    medido_en: new Date().toISOString(),
    ventana_dias: VENTANA,
    sin_fecha: sinFecha ? Number(sinFecha.portafolios) : 0,
    vivos_sin_desenlace: Number(vivos.n),
    percentiles_habiles: Object.fromEntries(
      [['p25', 0.25], ['p50', 0.5], ['p75', 0.75], ['p90', 0.9], ['p95', 0.95], ['p99', 0.99]]
        .map(([k, p]) => [k, percentil(serie, p)])),
    dias: dias.slice(-VENTANA),
  }, null, 1) + '\n', 'utf8')
  console.log(`✔ JSON crudo: ${ruta}`)
}
