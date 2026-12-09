#!/usr/bin/env node
/**
 * DISTRIBUCIÓN DE VALOR DE LO QUE GANA EL COMPETIDOR — para calibrar el tope
 * de valor de las áreas de interés de SECOP II.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * CUENTA: ninguna. Este acto NO toca Firebase y NO escribe nada en ninguna
 * parte. Lee dos conjuntos PÚBLICOS de datos.gov.co por HTTP anónimo:
 *   · `p6dx-8zbt`  Procesos de Contratación SECOP II  (lo ADJUDICADO)
 *   · `jbjy-vk9h`  Contratos Electrónicos SECOP II    (lo FIRMADO)
 * Recalculable con un comando: el resultado cambia con la fuente, no con un
 * archivo guardado.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * EL COMPETIDOR NO SE NOMBRA EN EL REPO. El nombre entra por la variable de
 * entorno `COMPETIDOR_NOMBRE` —igual que en la instrucción 09— y la salida lo
 * rotula «el competidor». No hay NIT en este archivo ni en su salida.
 *
 * USO
 *   COMPETIDOR_NOMBRE="<razón social exacta>" node scripts/sigp/distribucion-valor-competidor.mjs
 *
 * ── POR QUÉ TRES DISTRIBUCIONES Y NO UNA ───────────────────────────────────
 * El tope de las áreas de interés es un filtro del PORTAL de SECOP II, y el
 * portal lo compara contra el valor PUBLICADO del proceso (`precio_base`). Eso
 * no es ni lo adjudicado ni lo firmado:
 *   · `precio_base`               → lo que el portal ve cuando manda la alerta
 *   · `valor_total_adjudicacion`  → la decisión del proceso
 *   · `valor_del_contrato`        → el contrato, que puede diferir de las dos
 * Las tres se imprimen juntas para que nadie calibre el tope contra la cifra
 * equivocada. La que manda para el tope es la primera.
 *
 * NO DECIDE EL TOPE. Entrega la distribución; el tope es decisión de negocio.
 */

const PROCESOS = 'https://www.datos.gov.co/resource/p6dx-8zbt.json'
const CONTRATOS = 'https://www.datos.gov.co/resource/jbjy-vk9h.json'

const NOMBRE = process.env.COMPETIDOR_NOMBRE
if (!NOMBRE) {
  console.error('Falta COMPETIDOR_NOMBRE. El nombre no va en el código: entra por el entorno.')
  process.exit(2)
}

/** Las bandas que pidió la calibración, en pesos. */
const BANDAS = [
  ['<= $600M', 0, 600e6],
  ['$600M - $1.000M', 600e6, 1e9],
  ['$1.000M - $2.000M', 1e9, 2e9],
  ['$2.000M - $5.000M', 2e9, 5e9],
  ['> $5.000M', 5e9, Infinity],
]

const TOPE_EN_DISPUTA = 5e9

const esc = (s) => String(s).replace(/'/g, "''")
const mil = (n) => Math.round(Number(n)).toLocaleString('es-CO')
const pesos = (n) => `$ ${mil(n)}`

async function consultar(base, query) {
  const url = `${base}?$query=${encodeURIComponent(query)}`
  let ultimo
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'distribucion/1.0' } })
      if (!r.ok) { ultimo = `HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`; continue }
      const j = await r.json()
      if (!Array.isArray(j)) { ultimo = `respuesta no es lista: ${JSON.stringify(j).slice(0, 300)}`; continue }
      return j
    } catch (e) { ultimo = String(e) }
  }
  throw new Error(`consulta fallida tras 4 intentos - ${ultimo}\n  query: ${query}`)
}

/** Mínimo, mediana, promedio, máximo y suma de una lista de valores. */
function estadisticas(valores) {
  const v = valores.map(Number).filter((n) => Number.isFinite(n)).sort((a, b) => a - b)
  if (!v.length) return null
  const mediana = v.length % 2
    ? v[(v.length - 1) / 2]
    : (v[v.length / 2 - 1] + v[v.length / 2]) / 2
  const suma = v.reduce((a, b) => a + b, 0)
  return { n: v.length, min: v[0], mediana, promedio: suma / v.length, max: v[v.length - 1], suma }
}

/** Conteo y porcentaje por banda. La primera banda incluye el cero. */
function porBanda(valores) {
  const v = valores.map(Number).filter((n) => Number.isFinite(n))
  return BANDAS.map(([etiqueta, desde, hasta]) => {
    const n = v.filter((x) => (desde === 0 ? x <= hasta : x > desde && x <= hasta)).length
    return { etiqueta, n, pct: v.length ? (100 * n) / v.length : 0 }
  })
}

function imprimir(titulo, fuente, filas, campo) {
  const valores = filas.map((f) => f[campo])
  const s = estadisticas(valores)
  console.log(`\n=== ${titulo} ===`)
  console.log(`    fuente: ${fuente}`)
  if (!s) { console.log('    sin filas'); return }
  console.log(`    n=${s.n}  min=${pesos(s.min)}  mediana=${pesos(s.mediana)}`)
  console.log(`    promedio=${pesos(s.promedio)}  max=${pesos(s.max)}  suma=${pesos(s.suma)}`)
  for (const b of porBanda(valores)) {
    console.log(`      ${b.etiqueta.padEnd(18)} ${String(b.n).padStart(4)}  ${b.pct.toFixed(1)} %`)
  }
  const arriba = filas
    .filter((f) => Number(f[campo]) > TOPE_EN_DISPUTA)
    .sort((a, b) => Number(b[campo]) - Number(a[campo]))
  if (!arriba.length) {
    console.log(`      -> NINGUNO por encima de ${pesos(TOPE_EN_DISPUTA)}: el tope cubre todo.`)
    console.log(`      -> margen del tope sobre el máximo: ${(TOPE_EN_DISPUTA / s.max).toFixed(2)} x`)
  } else {
    console.log(`      -> ${arriba.length} POR ENCIMA de ${pesos(TOPE_EN_DISPUTA)}:`)
    for (const f of arriba) {
      console.log(`         ${pesos(f[campo])}  ${(f.fecha ?? '').slice(0, 10)}  ${f.mod ?? ''}  ${f.depto ?? ''}`)
    }
  }
}

// Fecha LOCAL, no UTC: a las 20:00 de Bogotá el UTC ya es el día siguiente, y
// el sello tiene que coincidir con el día en que la persona lo corrió.
const sello = new Date().toLocaleDateString('en-CA')
console.log('═══════════════════════════════════════════════════════════════')
console.log(`  DISTRIBUCIÓN DE VALOR DEL COMPETIDOR · medido ${sello}`)
console.log('  Solo lectura. Dos conjuntos públicos. Ninguna credencial.')
console.log('═══════════════════════════════════════════════════════════════')

const adjudicados = await consultar(PROCESOS,
  `SELECT id_del_proceso AS id, fecha_adjudicacion AS fecha,` +
  ` valor_total_adjudicacion AS valor, precio_base AS base,` +
  ` modalidad_de_contratacion AS mod, departamento_entidad AS depto, entidad` +
  ` WHERE adjudicado='Si' AND nombre_del_proveedor='${esc(NOMBRE)}'` +
  ` |> SELECT * LIMIT 5000`)

const firmados = await consultar(CONTRATOS,
  `SELECT id_contrato AS id, fecha_de_firma AS fecha, valor_del_contrato AS valor,` +
  ` modalidad_de_contratacion AS mod, departamento AS depto,` +
  ` nombre_entidad AS entidad, estado_contrato AS estado` +
  ` WHERE proveedor_adjudicado='${esc(NOMBRE)}'` +
  ` |> SELECT * LIMIT 5000`)

imprimir('PRECIO_BASE del proceso ganado  (la que manda para el tope)',
  'p6dx-8zbt . precio_base', adjudicados, 'base')
imprimir('ADJUDICADO', 'p6dx-8zbt . valor_total_adjudicacion', adjudicados, 'valor')
imprimir('FIRMADO', 'jbjy-vk9h . valor_del_contrato', firmados, 'valor')

console.log(`\n--- estados de los ${firmados.length} contratos firmados ---`)
const estados = {}
for (const f of firmados) estados[f.estado ?? 'sin estado'] = (estados[f.estado ?? 'sin estado'] ?? 0) + 1
for (const [k, v] of Object.entries(estados).sort((a, b) => b[1] - a[1])) console.log(`    ${String(v).padStart(4)}  ${k}`)

console.log('\nLÍMITE: el emparejamiento es por nombre exacto, no por NIT. Lo ganado')
console.log('en consorcio o bajo otra grafía no aparece; el lado adjudicado es un PISO.')
console.log('Este script NO decide el tope. Entrega la distribución.')

// ── LO QUE CUESTA SUBIR EL TOPE, en el universo del radar ───────────────────
// La otra cara de la decisión: cuántos procesos MÁS entran por subir el tope.
// Territorio, modalidades y familias se toman del código del radar; la banda
// se mide sobre `precio_base`, que es contra lo que el portal compara el tope.
const FAMILIAS = ['V1.7210', 'V1.7215', 'V1.8110']
const DEPARTAMENTOS = ['Distrito Capital de Bogotá', 'Cundinamarca', 'Boyacá', 'Antioquia']
const MODALIDADES = ['Mínima cuantía', 'Selección Abreviada de Menor Cuantía',
  'Seleccion Abreviada Menor Cuantia Sin Manifestacion Interes',
  'Contratación régimen especial (con ofertas)']

const hoy = new Date()
const haceUnAnio = new Date(hoy.getTime() - 365 * 24 * 3600 * 1000)
const iso = (d) => d.toLocaleDateString('en-CA')

const condFamilia = FAMILIAS
  .map((f) => `starts_with(codigo_principal_de_categoria,'${f}')`).join(' OR ')
const lista = (xs) => xs.map((x) => `'${esc(x)}'`).join(',')
const base = `(${condFamilia})` +
  ` AND departamento_entidad in(${lista(DEPARTAMENTOS)})` +
  ` AND modalidad_de_contratacion in(${lista(MODALIDADES)})` +
  ` AND fecha_de_publicacion_del between '${iso(haceUnAnio)}' and '${iso(hoy)}T23:59:59'`

const cuenta = async (cond) => Number((await consultar(PROCESOS,
  `SELECT count(1) AS n WHERE ${base} AND ${cond}`))[0].n)

console.log(`
=== COSTO DE SUBIR EL TOPE · ${iso(haceUnAnio)} a ${iso(hoy)} ===`)
console.log('    universo del radar: 3 familias, 4 departamentos, 4 modalidades')
const yaEntraban = await cuenta('precio_base > 1000000 AND precio_base <= 600000000')
const agrega = await cuenta('precio_base > 600000000 AND precio_base <= 5000000000')
const afuera = await cuenta('precio_base > 5000000000')
console.log(`    > $1M y <= $600M  (ya entraban)        ${String(yaEntraban).padStart(6)}`)
console.log(`    > $600M y <= $5.000M  (AGREGA la subida) ${String(agrega).padStart(4)}` +
  `   +${((100 * agrega) / yaEntraban).toFixed(1)} %`)
console.log(`    > $5.000M  (seguiría afuera)           ${String(afuera).padStart(6)}` +
  `   +${((100 * afuera) / yaEntraban).toFixed(1)} %`)
console.log('    LÍMITE: esta cuenta es ANTES del léxico. Para los correos del portal')
console.log('    de SECOP II es el número de alertas extra tal cual, porque el portal no')
console.log('    tiene léxico; para la cola de Karen el léxico la reduce después.')
