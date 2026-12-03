#!/usr/bin/env node
/**
 * CENSO DEL TAMAÑO DEL CONJUNTO ABIERTO — una observación por día.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * CUENTA: ninguna. Este acto NO toca Firebase.
 *
 * Lee el dataset PÚBLICO de datos abiertos (`p6dx-8zbt` en datos.gov.co) por
 * HTTP anónimo. No necesita la llave de lectura, ni la cuenta nominal, ni la
 * propietaria. No escribe en Firestore. Lo único que escribe es el archivo de
 * serie que se le indique, en disco local.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * POR QUÉ EXISTE
 *
 * El conjunto se BORRA Y SE REINSERTA COMPLETO en cada refresco. No hay
 * historial por fila: no se puede preguntarle al dataset «qué tenías ayer».
 * La única forma de ver si encoge es fotografiarlo todos los días y comparar
 * las fotos. Y un número sin forma de recalcularlo se vuelve folclore del
 * proyecto en tres semanas — por eso esto es un script y no una tabla pegada
 * a mano en un documento.
 *
 * LA TRAMPA QUE HAY QUE TENER PRESENTE AL LEER LA SERIE
 *
 * Una carga parcial fallida se ve EXACTAMENTE IGUAL que un cambio de alcance
 * de la fuente. Una sola observación no distingue entre las dos. El criterio
 * acordado: si en TRES DÍAS no se recupera, es real.
 *
 * Por eso cada número va con su fecha pegada y la serie tolera huecos: si
 * faltan días, el reporte lo DICE en vez de promediar sobre el agujero.
 *
 * USO
 *   node scripts/sigp/censo-tamano-dataset.mjs
 *   node scripts/sigp/censo-tamano-dataset.mjs --serie docs/datos/tamano-dataset.json
 *   node scripts/sigp/censo-tamano-dataset.mjs --serie <ruta> --reportar
 *
 *   --serie <ruta>   archivo JSON de la serie; si existe, AÑADE la observación
 *                    de hoy (y rechaza duplicar la misma fecha salvo --rehacer)
 *   --reportar       además imprime el análisis de la serie completa
 *   --rehacer        reemplaza la observación de hoy si ya estaba
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

const BASE = 'https://www.datos.gov.co/resource/p6dx-8zbt.json'

/** Las cuatro modalidades que el radar ingiere, copiadas de
 *  `src/utils/sigp/secopConsulta.ts` (MODALIDADES_INGESTA). Si allá cambian,
 *  acá hay que cambiarlas: la serie dejaría de ser comparable en silencio. */
const MODALIDADES_INGESTA = [
  'Mínima cuantía',
  'Selección Abreviada de Menor Cuantía',
  'Seleccion Abreviada Menor Cuantia Sin Manifestacion Interes',
  'Contratación régimen especial (con ofertas)',
]

/** Territorio de NEG, copiado de `esTerritorioNeg` en `semaforo.ts`. */
const DEPARTAMENTOS_NEG = ['Distrito Capital de Bogotá', 'Cundinamarca']

const arg = (nombre, def = null) => {
  const i = process.argv.indexOf(nombre)
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1]
    : i >= 0 ? true : def
}
const tiene = (nombre) => process.argv.includes(nombre)

const miles = (n) => Number(n).toLocaleString('es-CO')

async function consultar(query) {
  const url = `${BASE}?$query=${encodeURIComponent(query)}`
  let ultimo
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'censo-tamano/1.0' } })
      if (!r.ok) { ultimo = `HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`; continue }
      return await r.json()
    } catch (e) { ultimo = String(e) }
  }
  throw new Error(`consulta fallida tras 4 intentos — ${ultimo}\n  query: ${query}`)
}

const lista = (xs) => xs.map(s => `'${s.replace(/'/g, "''")}'`).join(',')

async function medir() {
  // Desglose por modalidad sobre TODO el dataset. Sin filtro de fecha jamás:
  // un `>=` sobre una columna de fecha excluye los nulos y fabrica una pérdida.
  const porModalidad = await consultar(
    'SELECT modalidad_de_contratacion AS m, count(1) AS n' +
    ' GROUP BY modalidad_de_contratacion |> SELECT m, n ORDER BY n DESC LIMIT 200'
  )
  const modalidades = {}
  let total = 0
  for (const f of porModalidad) {
    const n = Number(f.n)
    modalidades[f.m] = n
    total += n
  }

  // El universo del radar: territorio × las cuatro modalidades de ingesta.
  const [uni] = await consultar(
    `SELECT count(1) AS n WHERE departamento_entidad IN (${lista(DEPARTAMENTOS_NEG)})` +
    ` AND modalidad_de_contratacion IN (${lista(MODALIDADES_INGESTA)})`
  )

  // Portafolios distintos del universo: la identidad nativa de licitación.
  const [port] = await consultar(
    `SELECT id_del_portafolio AS p WHERE departamento_entidad IN (${lista(DEPARTAMENTOS_NEG)})` +
    ` AND modalidad_de_contratacion IN (${lista(MODALIDADES_INGESTA)})` +
    ' GROUP BY id_del_portafolio |> SELECT count(1) AS n'
  )

  return {
    // Fecha LOCAL de Bogotá, no UTC: a las 19:00 de Bogotá el ISO en UTC ya
    // dice mañana, y una serie diaria con la fecha corrida pierde el día.
    fecha: new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }),
    medido_en: new Date().toISOString(),
    total_filas: total,
    modalidades_distintas: Object.keys(modalidades).length,
    modalidades,
    universo_radar_filas: Number(uni.n),
    universo_radar_portafolios: Number(port.n),
  }
}

function imprimir(o) {
  console.log(`\n── CENSO ${o.fecha} ──────────────────────────────────────────`)
  console.log(`total de filas del dataset        ${miles(o.total_filas).padStart(12)}`)
  console.log(`modalidades distintas            ${String(o.modalidades_distintas).padStart(13)}`)
  console.log(`universo del radar (filas)        ${miles(o.universo_radar_filas).padStart(12)}`)
  console.log(`universo del radar (portafolios)  ${miles(o.universo_radar_portafolios).padStart(12)}`)
  console.log('\ndesglose por modalidad:')
  const pares = Object.entries(o.modalidades).sort((a, b) => b[1] - a[1])
  for (const [m, n] of pares) {
    const marca = MODALIDADES_INGESTA.includes(m) ? ' ←ingesta' : ''
    console.log(`  ${miles(n).padStart(11)}  ${m}${marca}`)
  }
}

/** Analiza la serie DICIENDO los huecos en vez de promediar sobre ellos. */
function reportar(serie) {
  console.log('\n── SERIE ────────────────────────────────────────────────────')
  if (serie.length < 2) {
    console.log('Una sola observación. No hay serie todavía: una observación da un')
    console.log('punto, no una tendencia, y no distingue carga parcial de cambio de alcance.')
    return
  }
  const dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
  console.log(`${'fecha'.padEnd(12)}${'total'.padStart(12)}${'Δ vs anterior'.padStart(16)}${'  hueco'}`)
  for (let i = 0; i < serie.length; i++) {
    const o = serie[i]
    let d = '—', hueco = ''
    if (i > 0) {
      const prev = serie[i - 1]
      const dd = o.total_filas - prev.total_filas
      d = `${dd >= 0 ? '+' : ''}${miles(dd)}`
      const brecha = dias(prev.fecha, o.fecha)
      if (brecha > 1) hueco = `  ⚠ faltan ${brecha - 1} día(s) entre ${prev.fecha} y ${o.fecha}`
    }
    console.log(`${o.fecha.padEnd(12)}${miles(o.total_filas).padStart(12)}${d.padStart(16)}${hueco}`)
  }
  // Regla de los tres días: ¿hubo caída que no se recuperó en 3 observaciones?
  const max = Math.max(...serie.map(o => o.total_filas))
  const hoy = serie[serie.length - 1]
  if (hoy.total_filas < max) {
    const i = serie.findIndex(o => o.total_filas === max)
    const posteriores = serie.length - 1 - i
    const falta = max - hoy.total_filas
    console.log(`\nMáximo de la serie: ${miles(max)} (${serie[i].fecha}).`)
    console.log(`Hoy está ${miles(falta)} filas por debajo, con ${posteriores} observación(es) después del máximo.`)
    console.log(posteriores >= 3
      ? '→ TRES O MÁS observaciones sin recuperarse: la pérdida deja de ser hipótesis.'
      : `→ Todavía NO concluyente: faltan ${3 - posteriores} observación(es) para aplicar la regla de los tres días.`)
  } else {
    console.log(`\nHoy está en el máximo de la serie (${miles(max)}). Sin caída pendiente de explicar.`)
  }
}

const o = await medir()
imprimir(o)

const ruta = arg('--serie')
if (typeof ruta === 'string') {
  let serie = []
  if (existsSync(ruta)) serie = JSON.parse(readFileSync(ruta, 'utf8'))
  const ya = serie.findIndex(x => x.fecha === o.fecha)
  if (ya >= 0 && !tiene('--rehacer')) {
    console.log(`\n⚠ Ya existe una observación del ${o.fecha} en ${ruta}. No se añade.`)
    console.log('  Para reemplazarla: --rehacer')
  } else {
    if (ya >= 0) serie[ya] = o; else serie.push(o)
    serie.sort((a, b) => a.fecha.localeCompare(b.fecha))
    mkdirSync(dirname(ruta), { recursive: true })
    writeFileSync(ruta, JSON.stringify(serie, null, 1) + '\n', 'utf8')
    console.log(`\n✔ Serie actualizada: ${ruta} (${serie.length} observación/es)`)
  }
  if (tiene('--reportar')) reportar(serie)
}
