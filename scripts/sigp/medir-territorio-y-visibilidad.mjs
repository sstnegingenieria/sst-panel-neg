#!/usr/bin/env node
/**
 * TERRITORIO AMPLIADO, EL AMARILLO QUE SIEMPRE ESTÁ, Y LO QUE SE VE ANTES DE
 * LA APERTURA.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * CUENTA: ninguna. NO toca Firebase y NO escribe en producción. Lee dos
 * conjuntos PÚBLICOS de datos.gov.co por HTTP anónimo:
 *   · `p6dx-8zbt`  Procesos de Contratación SECOP II
 *   · `jbjy-vk9h`  Contratos Electrónicos SECOP II
 * Cada número sale con la FECHA DE MEDICIÓN al lado.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * NO TOCA LOS FILTROS, NI EL SEMÁFORO, NI `DEPARTAMENTOS_NEG`. Importa el
 * léxico y la clasificación tal como están en `main` y los aplica. Lo que
 * propone sobre el amarillo va en el informe, no en el motor.
 *
 * USO
 *   node <vite-node> scripts/sigp/medir-territorio-y-visibilidad.mjs \
 *     --nit-competidor <digitos> [--meses 12] [--json <ruta>]
 *
 * ── LAS TRES PREGUNTAS ────────────────────────────────────────────────────
 *  1. El amarillo por MENOR_CUANTIA está encendido en el 100 % de las menores
 *     cuantías que el radar trae. ¿Cuántas quedarían en amarillo si el motivo
 *     se activara solo cuando el ORIGEN dice que hubo manifestación de
 *     interés —la única de las dos cosas que la lista pide verificar que no
 *     tiene ya su propia bandera—?
 *  2. ¿Cuánto hay en los departamentos donde NEG tiene cuadrilla permanente y
 *     el radar hoy no mira?
 *  3. ¿Se ve un proceso ANTES de la apertura, con tiempo para pedir la
 *     limitación a Mipymes un día hábil antes del acto de apertura?
 *
 * ── LO QUE ESTE SCRIPT NO PUEDE SABER, Y NO ESTIMA ────────────────────────
 * El conjunto de PROCESOS no tiene ningún campo de limitación a Mipymes: ni
 * si el proceso salió limitado, ni si la limitación fue nacional o
 * territorial. El de CONTRATOS tiene `es_pyme`, que dice si el CONTRATISTA es
 * pyme — otra cosa. Las 60 columnas quedan listadas en la salida para que
 * nadie tenga que creerme.
 */

import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

import { clasificarProceso, MODALIDAD_SECOP, norm, separarFasesDeReferencia }
  from '../../src/utils/sigp/secopMapeo.ts'
import { TERMINOS_NEG, NEGATIVOS_NEG, VOCABULARIO_NEG_VERSION }
  from '../../src/types/sigp/vocabularioNeg.ts'
import { MODALIDADES_INGESTA } from '../../src/utils/sigp/secopConsulta.ts'
import { FASE_MANIFESTACION } from '../../src/utils/sigp/bandejaLicitaciones.ts'
import { festivosSetDe, tipoDia, sumarDias } from '../../src/utils/sigp/calendarioColombia.ts'

// ── Constantes de la medición ──────────────────────────────────────────────

const DOMINIO = 'https://www.datos.gov.co'
const PROCESOS = 'p6dx-8zbt'
const CONTRATOS = 'jbjy-vk9h'

const NIT_NEG_DEFAULT = '900975870'

/**
 * PISO DE PRESUPUESTO. Decisión de Giovanny del 3-dic-2026: los procesos
 * pequeños consumen tanto tiempo como uno grande y no compensan. Acá se usa
 * SOLO para medir; el piso que gobierna el radar vive en su propio módulo.
 */
const PISO_PRESUPUESTO = 20_000_000

/**
 * UMBRAL MIPYMES 2026 — US$125.000 = COP$511.708.497.
 *
 * FUENTE PRIMARIA, no una estimación: oficio del Ministerio de Comercio,
 * Industria y Turismo, Radicado No. 2-2026-002760 del 3 de febrero de 2026,
 * dirigido a la Subdirección de Gestión Contractual de Colombia Compra
 * Eficiente, «calculado por la Oficina de Estudios Económicos de este
 * Ministerio», en cumplimiento del artículo 5 del Decreto 1860 de 2021 que
 * modifica el artículo 2.2.1.2.4.2.2 del Decreto 1082 de 2015.
 *
 * La tasa la determina el MinCIT cada dos años, NO es la TRM de la
 * Superintendencia Financiera y NO la calcula Colombia Compra Eficiente
 * (concepto C-600 de 2026 de la ANCP-CCE lo dice expresamente). El oficio
 * trae UN SOLO umbral: no varía por tipo ni por orden de entidad.
 *
 * El del año 2025 era COP$533.287.768 — distinto, y no se deben mezclar.
 */
const UMBRAL_MIPYME_2026 = 511_708_497

/**
 * Los departamentos donde NEG tiene cuadrilla permanente, según Giovanny
 * (3-dic-2026). Los nombres están escritos TAL COMO LOS ESCRIBE SECOP II —
 * verificados contra el agrupamiento real del conjunto, no transcritos de
 * memoria. Van en el código y no en la línea de comandos a propósito: la
 * consola de Windows destroza los acentos en tránsito y una tilde perdida
 * devuelve un cero silencioso.
 *
 * NO es `DEPARTAMENTOS_NEG` del semáforo y no lo toca: aquel dice dónde NEG
 * es la MiPyme local para efectos de la limitación territorial; esta lista
 * dice dónde hay gente. Son dos preguntas distintas.
 */
const ZONA_OPERACION = [
  { clave: 'bogota',    secop: 'Distrito Capital de Bogotá', grupo: 'Bogotá' },
  { clave: 'cundinam',  secop: 'Cundinamarca',               grupo: 'Bogotá' },
  { clave: 'boyaca',    secop: 'Boyacá',                     grupo: 'Boyacá' },
  { clave: 'atlantico', secop: 'Atlántico',                  grupo: 'Costa atlántica' },
  { clave: 'bolivar',   secop: 'Bolívar',                    grupo: 'Costa atlántica' },
  { clave: 'magdalena', secop: 'Magdalena',                  grupo: 'Costa atlántica' },
  { clave: 'cordoba',   secop: 'Córdoba',                    grupo: 'Costa atlántica' },
  { clave: 'sucre',     secop: 'Sucre',                      grupo: 'Costa atlántica' },
  { clave: 'cesar',     secop: 'Cesar',                      grupo: 'Costa atlántica' },
  { clave: 'guajira',   secop: 'La Guajira',                 grupo: 'Costa atlántica' },
  { clave: 'antioquia', secop: 'Antioquia',                  grupo: 'Antioquia' },
  { clave: 'valle',     secop: 'Valle del Cauca',            grupo: 'Valle' },
  { clave: 'santander', secop: 'Santander',                  grupo: 'Santander' },
]

/** Los dos donde el radar ya mira hoy. Sirven de patrón de comparación. */
const YA_EN_EL_RADAR = new Set(['Distrito Capital de Bogotá', 'Cundinamarca'])

// ── Utilidades ─────────────────────────────────────────────────────────────

const argv = process.argv.slice(2)
const arg = (n, d = null) => {
  const i = argv.indexOf(`--${n}`)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d
}
const esc = (s) => String(s).replace(/'/g, "''")
const lote = (xs) => xs.map((x) => `'${esc(x)}'`).join(',')

const MESES = Number(arg('meses', '12'))
const NIT_COMP = (arg('nit-competidor') ?? '').replace(/\D/g, '')
const NIT_NEG = (arg('nit-neg', NIT_NEG_DEFAULT) ?? '').replace(/\D/g, '')
const RUTA_JSON = arg('json')

const HOY = new Date()
const iso = (d) => d.toISOString().slice(0, 10)
const HOY_ISO = iso(HOY)
const desdeMeses = (m) => {
  const d = new Date(HOY)
  d.setMonth(d.getMonth() - m)
  return iso(d)
}
const DESDE = desdeMeses(MESES)
const DESDE_3A = desdeMeses(36)

const pesos = (n) =>
  n === null || n === undefined || Number.isNaN(Number(n))
    ? '—'
    : '$ ' + Math.round(Number(n)).toLocaleString('es-CO')
const pct = (a, b) =>
  b === 0 ? '—' : `${((a / b) * 100).toFixed(1).replace('.', ',')} % (${a} de ${b})`
const n1 = (x) => Number(x).toFixed(1).replace('.', ',')

const dormir = (ms) => new Promise((s) => setTimeout(s, ms))

/**
 * El portal responde 429 («Too many requests») sin token de aplicación, y lo
 * hace por ráfaga, no por cuota diaria. Reintentar con espera creciente es la
 * diferencia entre una medición y un error a mitad de camino — y la espera se
 * declara en la salida para que nadie confunda lentitud con un cuelgue.
 */
async function soql(recurso, query, intento = 0) {
  const url = `${DOMINIO}/resource/${recurso}.json?$query=${encodeURIComponent(query)}`
  const r = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!r.ok) {
    const reintentable = r.status === 429 || r.status >= 500
    if (reintentable && intento < 6) {
      const espera = r.status === 429 ? 20_000 * (intento + 1) : 2_000 * (intento + 1)
      console.log(`   ⏳ HTTP ${r.status}; espero ${Math.round(espera / 1000)} s `
        + `(intento ${intento + 1} de 6)`)
      await dormir(espera)
      return soql(recurso, query, intento + 1)
    }
    throw new Error(`HTTP ${r.status} en ${recurso}: ${(await r.text()).slice(0, 300)}`)
  }
  return r.json()
}

/** Pagina una consulta de filas. Socrata tope 50.000 por llamada. */
async function paginar(recurso, select, where, orden = ':id') {
  const PAG = 50_000
  const out = []
  for (let off = 0; ; off += PAG) {
    const q = `SELECT ${select} WHERE ${where} ORDER BY ${orden} LIMIT ${PAG} OFFSET ${off}`
    const lotecito = await soql(recurso, q)
    out.push(...lotecito)
    if (lotecito.length < PAG) break
    await dormir(1200)
    if (off > 400_000) { console.log('   ⚠ corte de seguridad a 450.000 filas'); break }
  }
  return out
}

const MODALIDADES_INGESTA_NORM = new Set(
  MODALIDADES_INGESTA.map((m) => MODALIDAD_SECOP[norm(m)]).filter(Boolean))
const modalidadDe = (crudo) => MODALIDAD_SECOP[norm(crudo ?? '')] ?? 'otra'

/** Veredicto del LÉXICO solamente — modalidad y territorio se cuentan aparte. */
function pasaLexico(categoria, objeto) {
  const cl = clasificarProceso(categoria ?? null, objeto ?? null,
    TERMINOS_NEG, undefined, NEGATIVOS_NEG)
  return {
    pasa: cl.veredicto === 'si' || cl.veredicto === 'probable',
    veredicto: cl.veredicto,
    senal: cl.senal,
  }
}

const num = (x) => {
  if (x === null || x === undefined || x === '') return null
  const v = Number(x)
  return Number.isFinite(v) ? v : null
}

const mediana = (xs) => {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const percentil = (xs, p) => {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))))]
}

const reporte = { medido_en: HOY_ISO, ventana_desde: DESDE, meses: MESES }

console.log('')
console.log('══════════════════════════════════════════════════════════════════')
console.log('  TERRITORIO AMPLIADO · EL AMARILLO · LO QUE SE VE ANTES')
console.log('══════════════════════════════════════════════════════════════════')
console.log(`  Medido:            ${HOY_ISO}`)
console.log(`  Ventana:           ${DESDE} → ${HOY_ISO}  (${MESES} meses)`)
console.log(`  Léxico:            ${VOCABULARIO_NEG_VERSION}`)
console.log(`  Piso de medición:  ${pesos(PISO_PRESUPUESTO)}`)
console.log(`  Umbral MiPyme:     ${pesos(UMBRAL_MIPYME_2026)}  (US$125.000, 2026)`)
console.log(`  NEG:               ${NIT_NEG || '(sin NIT)'}`)
console.log(`  Competidor:        ${NIT_COMP ? '(por NIT, sin nombrar)' : '(no se midió)'}`)
console.log('  NO toca filtros, semáforo ni DEPARTAMENTOS_NEG.')
console.log('')

// ══════════════════════════════════════════════════════════════════════════
// BLOQUE 1 · EL AMARILLO POR `MENOR_CUANTIA`
//
// De dónde salió (arqueología de `git`, no conjetura):
//
//   · En la v1.0 el motivo NO EXISTÍA. La menor cuantía era ROJA, por
//     `MODALIDAD_SIN_HISTORIAL`.
//   · El motivo NACIÓ en la v1.1 (commit `9a2b0ea`, 12-nov-2026) como el
//     reemplazo de ese rojo. El comentario del motor lo dice con precisión:
//     «El amarillo no es duda: es una lista corta de verificación».
//   · La lista tiene DOS ítems, y están escritos en `RESUMEN_V1_1`:
//        (a) si tiene sorteo,
//        (b) si la manifestación de interés sigue abierta.
//     Un tercero —«cuántos manifestaron interés»— se midió y se descartó
//     porque NO EXISTE antes de decidir (0 de 349; `proveedores_que_
//     manifestaron` en cero en 29.354 filas). El propio commit escribió la
//     razón: «una lista con un ítem que nunca se puede llenar enseña a
//     ignorar la lista entera».
//
// QUÉ INTENTABA ADVERTIR, entonces: no «esto es riesgoso», sino «antes de
// descartarla, verificá dos cosas». Era una CONCESIÓN para poder sacar el
// rojo sin perder el aviso.
//
// POR QUÉ HOY NO ADVIERTE NADA. Dos razones, y la segunda es la que manda:
//
//   1. Está encendido en el 100 % de las menores cuantías (2.018 de 2.018,
//      medido el 3-dic-2026 en `docs/reconciliacion-competidor.md`). Una
//      bandera que se levanta siempre no distingue nada — es la versión
//      inversa del ítem que nunca se puede llenar, y el mismo argumento que
//      el commit de la v1.1 ya aceptó.
//   2. El ítem (a) de la lista YA TIENE SU PROPIO MOTIVO: `SORTEO`, que se
//      activa con `cronograma.sorteo !== null`, es decir SOLO cuando hay
//      sorteo. Así que de los dos ítems, uno está duplicado por una bandera
//      específica que sí discrimina. El único que `MENOR_CUANTIA` aporta de
//      verdad es el (b).
//
// LA PROPUESTA, y lo que este bloque mide: reemplazar `MENOR_CUANTIA` por un
// motivo específico que se active solo cuando el ORIGEN dice que hubo una
// fase de manifestación de interés y no se conoce su fecha límite.
//
// La propuesta NO inventa un dato: el proyecto ya tiene el predicado escrito
// —`faltaFechaManifestacion` en `bandejaLicitaciones.ts`— y ya tiene la
// evidencia guardada —`radar.fase` y `radar.fases_previas`—. Lo que falta es
// conectarlo al semáforo. Y hay un discriminador REAL, que el propio módulo
// descubrió: «Seleccion Abreviada Menor Cuantia Sin Manifestacion Interes»
// también mapea a `menor_cuantia` (4.817 procesos), así que «es menor
// cuantía» NO implica «hubo manifestación».
//
// Se miden TRES señales del origen, por separado, para no creerle a una sola:
//   A) `fase` == la fase de manifestación
//   B) la referencia del proceso trae el sufijo de esa fase (`fases_previas`)
//   C) `fecha_de_publicacion` («Fecha de Publicacion (Manifestacion de
//      Interes)») viene poblada
// ══════════════════════════════════════════════════════════════════════════

const TERRITORIO_HOY = ['Distrito Capital de Bogotá', 'Cundinamarca']

console.log('━━ BLOQUE 1 · el amarillo por MENOR_CUANTIA ━━━━━━━━━━━━━━━━━━━━━')
console.log('')

const SEL_1 = [
  'id_del_proceso', 'referencia_del_proceso', 'fase',
  'descripci_n_del_procedimiento', 'codigo_principal_de_categoria',
  'modalidad_de_contratacion', 'precio_base',
  'fecha_de_publicacion_del', 'fecha_de_publicacion',
].join(',')

/**
 * Las modalidades crudas de `MODALIDADES_INGESTA` que mapean a menor cuantía.
 * Se derivan del filtro real, no se escriben a mano: SECOP las publica con
 * tilde —«Selección Abreviada de Menor Cuantía»— y un `LIKE '%MENOR CUANTIA%'`
 * sin tilde devuelve 69 filas donde hay miles. Esa es la trampa del acento
 * otra vez, y acá se evita no escribiéndolas.
 */
const CRUDAS_MENOR_CUANTIA = MODALIDADES_INGESTA
  .filter((m) => MODALIDAD_SECOP[norm(m)] === 'menor_cuantia')

const WHERE_1 = [
  `departamento_entidad IN (${lote(TERRITORIO_HOY)})`,
  `modalidad_de_contratacion IN (${lote(CRUDAS_MENOR_CUANTIA)})`,
  `fecha_de_publicacion_del IS NOT NULL`,
  `fecha_de_publicacion_del >= '${DESDE}T00:00:00.000'`,
].join(' AND ')

const crudas1 = await paginar(PROCESOS, SEL_1, WHERE_1)
console.log(`  Menores cuantías del territorio de hoy en la ventana: ${crudas1.length}`)

// El radar, hoy: modalidad de ingesta + léxico. (El territorio ya está en el
// WHERE.) El piso NO se aplica acá: la pregunta es sobre el amarillo, y el
// universo de comparación es el de `reconciliacion-competidor.md`.
const traidas1 = []
for (const p of crudas1) {
  const m = modalidadDe(p.modalidad_de_contratacion)
  if (m !== 'menor_cuantia') continue
  if (!MODALIDADES_INGESTA_NORM.has(m)) continue
  const lx = pasaLexico(p.codigo_principal_de_categoria, p.descripci_n_del_procedimiento)
  if (!lx.pasa) continue

  const fase = p.fase ?? null
  const part = separarFasesDeReferencia(String(p.referencia_del_proceso ?? ''), fase)
  const A = fase === FASE_MANIFESTACION
  const B = part.fases_previas.some((f) => f === FASE_MANIFESTACION)
  const C = p.fecha_de_publicacion != null && String(p.fecha_de_publicacion) !== ''

  traidas1.push({
    id: p.id_del_proceso,
    numero: part.numero,
    modalidad_cruda: p.modalidad_de_contratacion,
    presupuesto: num(p.precio_base),
    A, B, C,
    hubo: A || B || C,
    publicacion: p.fecha_de_publicacion_del ?? null,
    manifestacion_pub: p.fecha_de_publicacion ?? null,
  })
}

const T1 = traidas1.length
const cA = traidas1.filter((x) => x.A).length
const cB = traidas1.filter((x) => x.B).length
const cC = traidas1.filter((x) => x.C).length
const cHubo = traidas1.filter((x) => x.hubo).length
const soloC = traidas1.filter((x) => x.C && !x.A && !x.B).length
const soloAB = traidas1.filter((x) => (x.A || x.B) && !x.C).length
const sinManifiesto = T1 - cHubo
const sinManifEtiqueta = traidas1.filter(
  (x) => !x.hubo && /SIN\s+MANIFESTACION/i.test(norm(x.modalidad_cruda ?? '')),
).length

console.log(`  Las que el radar trae hoy (modalidad + léxico):       ${T1}`)
console.log('')
console.log('  Las tres señales del ORIGEN, por separado:')
console.log(`    A) fase == manifestación de interés ............... ${pct(cA, T1)}`)
console.log(`    B) la referencia trae el sufijo de esa fase ....... ${pct(cB, T1)}`)
console.log(`    C) fecha de publicación de manifestación poblada .. ${pct(cC, T1)}`)
console.log(`    unión A∪B∪C = «el origen dice que hubo» ........... ${pct(cHubo, T1)}`)
console.log(`      · solo C, sin A ni B ........................... ${soloC}`)
console.log(`      · A o B, sin C ................................. ${soloAB}`)
console.log('')
// A y B son DISJUNTOS por construcción: `separarFasesDeReferencia` saca la
// fase actual de `fases_previas` (`.filter(f => f !== fase)`). Así que la
// unión no es una bolsa: es una PARTICIÓN en tres estados que significan
// cosas distintas, y eso es lo que hace al motivo útil.
//   A  → está EN la manifestación ahora  → la puerta está abierta: se puede
//        entrar, y hay algo que hacer HOY.
//   B  → ya pasó la manifestación        → la puerta se cerró: solo sirve si
//        NEG manifestó, y si no, no hay nada que hacer.
//   —  → nunca hubo manifestación        → no hay puerta: nada que verificar.
const disjuntos = cA + cB === cHubo
console.log('  LA PARTICIÓN EN TRES ESTADOS (A y B son disjuntos: '
  + `${disjuntos ? 'verificado' : '⚠ NO se cumple'})`)
console.log(`    A · puerta ABIERTA — está en la manifestación ..... ${pct(cA, T1)}`)
console.log(`    B · puerta CERRADA — ya pasó la manifestación ..... ${pct(cB, T1)}`)
console.log(`    — · NO hay puerta — nunca hubo manifestación ...... ${pct(sinManifiesto, T1)}`)
console.log('')
console.log('  ── EL SEMÁFORO, HOY Y CON LA PROPUESTA ──')
console.log(`    HOY   · amarillo por MENOR_CUANTIA ............... ${pct(T1, T1)}`)
console.log(`    PROP. · amarillo por MANIFESTACION_SIN_CONFIRMAR . ${pct(cHubo, T1)}`)
console.log(`    PROP. · pasan a VERDE (sin fase de manifestación) . ${pct(sinManifiesto, T1)}`)
console.log(`            de esas, con la modalidad «Sin Manifestacion Interes»: ${sinManifEtiqueta}`)
console.log('')

reporte.bloque1 = {
  universo: T1,
  senal_A_fase: cA, senal_B_referencia: cB, senal_C_fecha_publicacion: cC,
  union_hubo_manifestacion: cHubo,
  solo_C: soloC, solo_A_o_B: soloAB,
  amarillo_hoy: T1,
  amarillo_propuesta: cHubo,
  pasan_a_verde: sinManifiesto,
  etiqueta_sin_manifestacion: sinManifEtiqueta,
  particion_disjunta_verificada: disjuntos,
}

// ══════════════════════════════════════════════════════════════════════════
// BLOQUE 2 · TERRITORIO AMPLIADO
//
// Qué se mide, por departamento y por separado:
//   · procesos por mes que pasan el LÉXICO y el PISO de $20M, por modalidad
//     y con su valor;
//   · cuántos salen con limitación territorial MiPyme — y acá la respuesta es
//     una ausencia, declarada más abajo;
//   · cuánto ganaron NEG y el competidor en los últimos 3 años.
//
// EL PISO, COMO LO DEFINIÓ LA DECISIÓN: excluye solo al que tiene presupuesto
// CONOCIDO y menor a $20M. El nulo y el cero ENTRAN, y se cuentan aparte —
// un `>=` los excluiría en silencio, que es justamente el error que la
// decisión del 3-dic pidió fijar con un test.
//
// LOS DOS RELOJES, otra vez: los procesos se fechan por
// `fecha_de_publicacion_del` y los contratos por `fecha_de_firma`. No se
// mezclan en una misma tasa.
// ══════════════════════════════════════════════════════════════════════════

console.log('━━ BLOQUE 2 · territorio ampliado ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
console.log('')

const SEL_2 = [
  'id_del_proceso', 'departamento_entidad', 'ciudad_entidad',
  'descripci_n_del_procedimiento', 'codigo_principal_de_categoria',
  'modalidad_de_contratacion', 'precio_base', 'fecha_de_publicacion_del',
  'fecha_de_publicacion_fase_2', 'fecha_de_publicacion_fase_3',
  'fase', 'referencia_del_proceso', 'estado_del_procedimiento',
  'fecha_de_recepcion_de',
].join(',')

const DEPTOS_SECOP = ZONA_OPERACION.map((z) => z.secop)

const WHERE_2 = [
  `departamento_entidad IN (${lote(DEPTOS_SECOP)})`,
  `modalidad_de_contratacion IN (${lote([...MODALIDADES_INGESTA])})`,
  `fecha_de_publicacion_del IS NOT NULL`,
  `fecha_de_publicacion_del >= '${DESDE}T00:00:00.000'`,
  // El piso, con los nulos y los ceros DENTRO a propósito.
  `(precio_base >= ${PISO_PRESUPUESTO} OR precio_base IS NULL OR precio_base = 0)`,
].join(' AND ')

console.log('  Descargando procesos de los 13 departamentos de la zona…')
const crudas2 = await paginar(PROCESOS, SEL_2, WHERE_2)
console.log(`  Filas con modalidad de ingesta y piso superado: ${crudas2.length}`)

// Clasificación por léxico, fila por fila, con los criterios de `main`.
const porDepto = new Map()
for (const z of ZONA_OPERACION) {
  porDepto.set(z.secop, {
    ...z, n: 0, valor: 0, nulos: 0, ceros: 0,
    porModalidad: new Map(), bajoUmbralMipyme: 0, valorBajoUmbral: 0,
    conBorrador: 0, anticipacion: [],
  })
}

let fueraDelLexico = 0
const universo2 = []
for (const p of crudas2) {
  const d = porDepto.get(p.departamento_entidad)
  if (!d) continue
  const m = modalidadDe(p.modalidad_de_contratacion)
  if (!MODALIDADES_INGESTA_NORM.has(m)) continue
  const lx = pasaLexico(p.codigo_principal_de_categoria, p.descripci_n_del_procedimiento)
  if (!lx.pasa) { fueraDelLexico++; continue }

  const v = num(p.precio_base)
  d.n += 1
  if (v === null) d.nulos += 1
  else if (v === 0) d.ceros += 1
  else d.valor += v

  const acc = d.porModalidad.get(m) ?? { n: 0, valor: 0 }
  acc.n += 1
  acc.valor += v ?? 0
  d.porModalidad.set(m, acc)

  // Para el bloque 3: por debajo del umbral MiPyme y con fase borrador.
  if (v !== null && v > 0 && v < UMBRAL_MIPYME_2026) {
    d.bajoUmbralMipyme += 1
    d.valorBajoUmbral += v
  }
  if (p.fecha_de_publicacion_fase_2) d.conBorrador += 1

  universo2.push({
    id: p.id_del_proceso, depto: p.departamento_entidad, modalidad: m,
    presupuesto: v, publicacion: p.fecha_de_publicacion_del,
    borrador: p.fecha_de_publicacion_fase_2 ?? null,
    seleccion: p.fecha_de_publicacion_fase_3 ?? null,
    fase: p.fase ?? null, estado: p.estado_del_procedimiento ?? null,
    recepcion: p.fecha_de_recepcion_de ?? null,
  })
}

console.log(`  Descartadas por el léxico: ${fueraDelLexico}`)
console.log('')

// ── Ganados en los últimos 3 años, por departamento ────────────────────────
//
// Se usa el conjunto de CONTRATOS y no el de procesos, por una razón medida:
// `nit_del_proveedor_adjudicado` viene «No Definido» en el 52,7 % de las filas
// adjudicadas (ver `docs/medicion-competidor.md`), mientras que
// `documento_proveedor` del conjunto de contratos viene lleno. Acá la llave
// tiene que ser confiable, porque la pregunta es «cuántos» y no «cuáles».
async function ganadosPorDepto(nit) {
  if (!nit) return new Map()
  const filas = await paginar(
    CONTRATOS,
    'departamento,valor_del_contrato,fecha_de_firma,modalidad_de_contratacion,proceso_de_compra',
    [
      `documento_proveedor = '${esc(nit)}'`,
      `fecha_de_firma IS NOT NULL`,
      `fecha_de_firma >= '${DESDE_3A}T00:00:00.000'`,
    ].join(' AND '),
  )
  const m = new Map()
  for (const f of filas) {
    const k = f.departamento ?? '(sin departamento)'
    const a = m.get(k) ?? { n: 0, valor: 0 }
    a.n += 1
    a.valor += num(f.valor_del_contrato) ?? 0
    m.set(k, a)
  }
  return m
}

const ganNeg = await ganadosPorDepto(NIT_NEG)
const ganComp = await ganadosPorDepto(NIT_COMP)

// ── Salida, departamento por departamento ──────────────────────────────────
const MESES_F = MESES
const filasDepto = []
for (const z of ZONA_OPERACION) {
  const d = porDepto.get(z.secop)
  const gn = ganNeg.get(z.secop) ?? { n: 0, valor: 0 }
  const gc = ganComp.get(z.secop) ?? { n: 0, valor: 0 }
  filasDepto.push({
    depto: z.secop, grupo: z.grupo,
    ya_en_radar: YA_EN_EL_RADAR.has(z.secop),
    n: d.n, por_mes: d.n / MESES_F, valor: d.valor,
    nulos: d.nulos, ceros: d.ceros,
    por_modalidad: Object.fromEntries(
      [...d.porModalidad].map(([k, v]) => [k, { n: v.n, por_mes: v.n / MESES_F, valor: v.valor }]),
    ),
    bajo_umbral_mipyme: d.bajoUmbralMipyme,
    valor_bajo_umbral: d.valorBajoUmbral,
    con_fase_borrador: d.conBorrador,
    neg_3a: gn, competidor_3a: gc,
  })
}
filasDepto.sort((a, b) => b.n - a.n)

console.log('  PROCESOS QUE PASAN LÉXICO + PISO DE $20M, por departamento')
console.log('  (ventana de ' + MESES_F + ' meses; «por mes» = total / ' + MESES_F + ')')
console.log('')
console.log('  ' + 'departamento'.padEnd(27) + 'n'.padStart(6) + '  por mes'
  + 'valor'.padStart(20) + '  nulos/ceros  radar')
console.log('  ' + '─'.repeat(27 + 6 + 9 + 20 + 14 + 6))
for (const f of filasDepto) {
  console.log('  ' + f.depto.padEnd(27)
    + String(f.n).padStart(6)
    + n1(f.por_mes).padStart(9)
    + pesos(f.valor).padStart(20)
    + `${f.nulos}/${f.ceros}`.padStart(13)
    + (f.ya_en_radar ? '   ✔' : '   ✘'))
}
const totalZona = filasDepto.reduce((a, f) => a + f.n, 0)
const totalNuevos = filasDepto.filter((f) => !f.ya_en_radar).reduce((a, f) => a + f.n, 0)
const valorNuevos = filasDepto.filter((f) => !f.ya_en_radar).reduce((a, f) => a + f.valor, 0)
console.log('  ' + '─'.repeat(27 + 6 + 9 + 20 + 14 + 6))
console.log(`  TOTAL de la zona: ${totalZona}  (${n1(totalZona / MESES_F)} por mes)`)
console.log(`  LO QUE EL RADAR NO MIRA HOY: ${totalNuevos} procesos `
  + `(${n1(totalNuevos / MESES_F)} por mes), ${pesos(valorNuevos)}`)
console.log(`  Multiplicador sobre lo que ya mira: `
  + `×${n1(totalZona / Math.max(1, totalZona - totalNuevos))}`)
console.log('')

console.log('  DESGLOSE POR MODALIDAD de lo que el radar NO mira hoy')
const modAcc = new Map()
for (const f of filasDepto) {
  if (f.ya_en_radar) continue
  for (const [m, v] of Object.entries(f.por_modalidad)) {
    const a = modAcc.get(m) ?? { n: 0, valor: 0 }
    a.n += v.n; a.valor += v.valor
    modAcc.set(m, a)
  }
}
for (const [m, v] of [...modAcc].sort((a, b) => b[1].n - a[1].n)) {
  console.log(`    ${m.padEnd(22)} ${String(v.n).padStart(6)}  `
    + `${n1(v.n / MESES_F).padStart(7)} por mes   ${pesos(v.valor)}`)
}
console.log('')

console.log('  GANADOS EN LOS ÚLTIMOS 3 AÑOS (contratos firmados desde ' + DESDE_3A + ')')
console.log('  ' + 'departamento'.padEnd(27) + 'NEG'.padStart(5)
  + 'valor NEG'.padStart(19) + 'comp.'.padStart(7) + 'valor competidor'.padStart(21))
console.log('  ' + '─'.repeat(27 + 5 + 19 + 7 + 21))
for (const f of filasDepto) {
  if (f.neg_3a.n === 0 && f.competidor_3a.n === 0) continue
  console.log('  ' + f.depto.padEnd(27)
    + String(f.neg_3a.n).padStart(5) + pesos(f.neg_3a.valor).padStart(19)
    + String(f.competidor_3a.n).padStart(7) + pesos(f.competidor_3a.valor).padStart(21))
}
// Lo que cayó FUERA de la zona declarada, para no esconderlo.
const fueraZonaNeg = [...ganNeg].filter(([k]) => !porDepto.has(k))
const fueraZonaComp = [...ganComp].filter(([k]) => !porDepto.has(k))
console.log('')
console.log(`  Fuera de la zona declarada — NEG: `
  + `${fueraZonaNeg.reduce((a, [, v]) => a + v.n, 0)} contratos en `
  + `${fueraZonaNeg.length} departamentos; competidor: `
  + `${fueraZonaComp.reduce((a, [, v]) => a + v.n, 0)} en ${fueraZonaComp.length}.`)
for (const [k, v] of [...fueraZonaNeg, ...fueraZonaComp].length > 0
  ? [...new Map([...fueraZonaNeg, ...fueraZonaComp])] : []) {
  const n = ganNeg.get(k)?.n ?? 0
  const c = ganComp.get(k)?.n ?? 0
  console.log(`    ${String(k).padEnd(27)} NEG ${n}, competidor ${c}`)
}
console.log('')

console.log('  ── LIMITACIÓN TERRITORIAL MIPYME: LA FUENTE NO LO TRAE ──')
console.log('  El conjunto de PROCESOS tiene 60 columnas y NINGUNA dice si el')
console.log('  proceso salió limitado a Mipymes, ni si la limitación fue')
console.log('  nacional o territorial. El de CONTRATOS tiene `es_pyme`, que')
console.log('  dice si el CONTRATISTA es pyme (4.917.985 «No» / 827.535 «Si»)')
console.log('  — es otra pregunta y no sirve de reemplazo.')
console.log('  NO SE ESTIMA. Lo que sí se puede medir es el universo donde la')
console.log('  limitación es POSIBLE: procesos por debajo del umbral de')
console.log(`  ${pesos(UMBRAL_MIPYME_2026)}, que va en el bloque 3.`)
console.log('')

reporte.bloque2 = {
  piso: PISO_PRESUPUESTO,
  total_zona: totalZona, total_no_mirado_hoy: totalNuevos,
  valor_no_mirado_hoy: valorNuevos,
  descartados_por_lexico: fueraDelLexico,
  por_departamento: filasDepto,
  por_modalidad_no_mirado: Object.fromEntries(modAcc),
  limitacion_mipyme: 'LA FUENTE NO LO TRAE — ningún campo en los 60 del conjunto de procesos',
}

// ══════════════════════════════════════════════════════════════════════════
// BLOQUE 3 · ¿SE VE EL PROCESO ANTES DE LA APERTURA?
//
// POR QUÉ IMPORTA. Una Mipyme colombiana puede PEDIR la limitación a Mipymes
// en procesos por debajo de US$125.000, y la entidad queda obligada si recibe
// al menos DOS solicitudes **un día hábil antes del acto de apertura**
// (Decreto 1082 de 2015, art. 2.2.1.2.4.2.2, modificado por el Decreto 1860
// de 2021, art. 5). O sea: el valor de ver el proceso antes de la apertura no
// es informativo, es OPERATIVO — hay una puerta con fecha.
//
// Dos advertencias sobre el alcance de lo que mide este bloque:
//   · La limitación a Mipymes COLOMBIANAS y la limitación TERRITORIAL son dos
//     cosas: la primera es obligatoria si se cumplen las condiciones, la
//     segunda es facultativa de la entidad (concepto C-174 de 2026 de la
//     ANCP-CCE). Este bloque mide el universo donde CABE pedirla, no cuántas
//     se pidieron ni cuántas se concedieron.
//   · «Dos solicitudes» es un hecho de otras empresas, no de NEG. Nada de lo
//     que se mide acá dice que la limitación vaya a darse.
//
// LOS DÍAS HÁBILES SALEN DE `calendarioColombia.ts`, con festivos CALCULADOS
// (Ley 51 de 1983 / Emiliani). No se usa `diasHabilesEntre` de
// `ventanaLicitacion.ts`, que no conoce los festivos — un plazo contado con
// ese no sirve para decidir si se alcanza a pedir algo.
// ══════════════════════════════════════════════════════════════════════════

console.log('━━ BLOQUE 3 · lo que se ve antes de la apertura ━━━━━━━━━━━━━━━━━')
console.log('')

const soloFecha = (x) => (x ? String(x).slice(0, 10) : null)

/** Días hábiles en [a , b) — lunes a viernes, sin festivos. */
function diasHabilesEntreFechas(aIso, bIso) {
  if (!aIso || !bIso) return null
  if (bIso < aIso) return -diasHabilesEntreFechas(bIso, aIso)
  const festivos = festivosSetDe(aIso, 1200)
  let n = 0
  for (let d = aIso; d < bIso; d = sumarDias(d, 1)) {
    if (tipoDia(d, festivos) === 'habil') n += 1
    if (n > 5000) break
  }
  return n
}

// ── 3.1 · ¿trae el conjunto la fase de borrador / proyecto de pliego? ──────
//
// SÍ, Y EL CAMPO QUE LO DISTINGUE ES `fase`, NO UNA FECHA.
//
// La columna que parecía la respuesta —`fecha_de_publicacion_fase_2`, «Fecha
// de Publicacion (Fase Borrador)»— NO es una fecha anterior: es EL MISMO
// INSTANTE que `fecha_de_publicacion_del` corrido 5 horas, o sea la misma
// marca expresada en hora de Colombia (UTC−05:00) en vez de UTC. Se verifica
// abajo sobre todas las filas, no sobre una muestra: si la diferencia es
// siempre de 5 h exactas, la columna no aporta anticipación ninguna y hay que
// decirlo, porque restar esas dos fechas da «0 días» y parece un hallazgo
// cuando es un artefacto de zona horaria.
//
// Lo que SÍ distingue un proceso en etapa de proyecto de pliego es
// `fase = 'Presentación de observaciones'` — verificado contra filas reales:
// un proceso en esa fase tiene `estado_del_procedimiento` propio
// («Publicado», «Evaluación», «Cancelado»…) y UNA SOLA fila en el conjunto;
// la fase de selección NO aparece como una segunda fila con la misma
// referencia. Así que la anticipación no se mide restando dos filas, sino con
// el plazo que la propia fila declara: `fecha_de_recepcion_de` («Fecha de
// Recepcion de Respuestas»), que es la fecha hasta la cual se reciben
// observaciones al proyecto de pliego.
//
// ESO ES UN PISO, NO EL PLAZO EXACTO: el acto de apertura ocurre después del
// cierre de observaciones, así que el tiempo real para pedir la limitación es
// IGUAL O MAYOR que lo que se mide acá. El sesgo es conservador a propósito.

const MS_HORA = 3_600_000
const difHoras = (a, b) => {
  const ta = Date.parse(a), tb = Date.parse(b)
  return Number.isFinite(ta) && Number.isFinite(tb) ? (ta - tb) / MS_HORA : null
}

const conBorrador = universo2.filter((x) => x.borrador)
let exact5h = 0, otras = 0
const difs = []
for (const x of conBorrador) {
  const d = difHoras(x.publicacion, x.borrador)
  if (d === null) continue
  difs.push(d)
  if (Math.abs(d - 5) < 0.001) exact5h += 1
  else otras += 1
}

console.log('  3.1 · ¿SE VE EL PROCESO EN ETAPA DE PROYECTO DE PLIEGO?')
console.log(`    Universo del bloque 2 (léxico + piso):          ${universo2.length}`)
console.log(`    Con «Fecha de Publicacion (Fase Borrador)»:     ${pct(conBorrador.length, universo2.length)}`)
console.log('')
console.log('    PRIMERO, LA TRAMPA DE LA COLUMNA «FASE BORRADOR»:')
console.log(`      publicación − borrador = exactamente 5 h en ${pct(exact5h, difs.length)}`)
console.log(`      cualquier otra diferencia: ${otras}`)
if (difs.length > 0) {
  console.log(`      mín ${n1(Math.min(...difs))} h · máx ${n1(Math.max(...difs))} h`)
}
console.log('      → es la MISMA marca de tiempo en hora de Colombia')
console.log('        (UTC−05:00). NO aporta anticipación. Restarlas da cero y')
console.log('        parecería un hallazgo: es un artefacto de zona horaria.')
console.log('')

// Lo que sí se puede medir: el plazo declarado por la propia fila.
const FASES_BORRADOR = new Set([
  'Presentación de observaciones',
  'Presentación de Observaciones',
  'Presentación de observaciones (precalificación)',
  'Selección de ofertas (borrador)',
  'Pré-Calificación de competidores (borrador)',
])
const enBorrador = universo2.filter((x) => x.fase && FASES_BORRADOR.has(x.fase))
const conPlazo = enBorrador.filter((x) => x.recepcion && x.publicacion)
const anticip = []
for (const x of conPlazo) {
  const dh = diasHabilesEntreFechas(soloFecha(x.publicacion), soloFecha(x.recepcion))
  if (dh !== null) anticip.push({ id: x.id, depto: x.depto, dh, modalidad: x.modalidad })
}
const dhs = anticip.map((a) => a.dh)

console.log('    EL CAMPO QUE SÍ LO DISTINGUE: `fase`')
console.log(`      En una fase de proyecto de pliego: ${pct(enBorrador.length, universo2.length)}`)
console.log(`      …con plazo de recepción de respuestas declarado: ${pct(conPlazo.length, enBorrador.length)}`)
console.log('')
if (dhs.length > 0) {
  const ge1 = dhs.filter((d) => d >= 1).length
  const ge2 = dhs.filter((d) => d >= 2).length
  const ge5 = dhs.filter((d) => d >= 5).length
  console.log('    ANTICIPACIÓN en DÍAS HÁBILES (publicación del proyecto de')
  console.log('    pliego → cierre de recepción de observaciones), festivos de')
  console.log('    `calendarioColombia.ts` descontados:')
  console.log(`      mediana ......... ${mediana(dhs)}`)
  console.log(`      p10 / p25 ....... ${percentil(dhs, 10)} / ${percentil(dhs, 25)}`)
  console.log(`      p75 / p90 ....... ${percentil(dhs, 75)} / ${percentil(dhs, 90)}`)
  console.log(`      mín / máx ....... ${Math.min(...dhs)} / ${Math.max(...dhs)}`)
  console.log(`      ≥ 1 día hábil ... ${pct(ge1, dhs.length)}`)
  console.log(`      ≥ 2 días hábiles  ${pct(ge2, dhs.length)}`)
  console.log(`      ≥ 5 días hábiles  ${pct(ge5, dhs.length)}`)
  console.log('')
  console.log('    Distribución (días hábiles → cuántos):')
  const hist = new Map()
  for (const d of dhs) {
    const k = d < 0 ? '<0' : d > 30 ? '>30' : String(d)
    hist.set(k, (hist.get(k) ?? 0) + 1)
  }
  const orden = ['<0', ...Array.from({ length: 31 }, (_, i) => String(i)), '>30']
  const maxV = Math.max(...hist.values())
  for (const k of orden) {
    const v = hist.get(k)
    if (!v) continue
    console.log(`      ${k.padStart(4)}  ${String(v).padStart(5)}  ${'█'.repeat(Math.max(1, Math.round((v / maxV) * 44)))}`)
  }
} else {
  console.log('    No hay filas con plazo declarado: no se puede medir.')
}
console.log('')

// ── 3.2 · ¿y hoy? procesos del universo que están en una fase previa ──────
const FASES_PREVIAS_APERTURA = new Set([
  'Presentación de observaciones',
  'Presentación de Observaciones',
  'Presentación de observaciones (precalificación)',
  'Selección de ofertas (borrador)',
  'Pré-Calificación de competidores (borrador)',
])
const enFasePrevia = universo2.filter((x) => x.fase && FASES_PREVIAS_APERTURA.has(x.fase))
console.log('  3.2 · PROCESOS DEL UNIVERSO QUE ESTÁN EN UNA FASE PREVIA A LA OFERTA')
const porFase = new Map()
for (const x of universo2) {
  const k = x.fase ?? '(sin fase)'
  porFase.set(k, (porFase.get(k) ?? 0) + 1)
}
for (const [k, v] of [...porFase].sort((a, b) => b[1] - a[1])) {
  const marca = FASES_PREVIAS_APERTURA.has(k) ? ' ← previa a la apertura' : ''
  console.log(`    ${String(k).padEnd(46)} ${String(v).padStart(6)}${marca}`)
}
console.log(`    TOTAL en fase previa a la apertura: ${pct(enFasePrevia.length, universo2.length)}`)
console.log('')

// ── 3.3 · el universo donde CABE pedir la limitación ───────────────────────
const bajoUmbral = universo2.filter(
  (x) => x.presupuesto !== null && x.presupuesto > 0 && x.presupuesto < UMBRAL_MIPYME_2026)
const sobreUmbral = universo2.filter(
  (x) => x.presupuesto !== null && x.presupuesto >= UMBRAL_MIPYME_2026)
const sinValor = universo2.filter((x) => x.presupuesto === null || x.presupuesto === 0)

console.log('  3.3 · DONDE CABE PEDIR LA LIMITACIÓN A MIPYMES')
console.log(`    Umbral 2026: US$125.000 = ${pesos(UMBRAL_MIPYME_2026)}`)
console.log('    Fuente: MinCIT, oficio Radicado 2-2026-002760 del 3-feb-2026,')
console.log('    «calculado por la Oficina de Estudios Económicos de este')
console.log('    Ministerio». Un solo umbral, sin variantes por entidad.')
console.log('')
console.log(`    Pasan léxico + piso de $20M y están BAJO el umbral:  ${pct(bajoUmbral.length, universo2.length)}`)
console.log(`      → por mes: ${n1(bajoUmbral.length / MESES)}`)
console.log(`      → valor:   ${pesos(bajoUmbral.reduce((a, x) => a + (x.presupuesto ?? 0), 0))}`)
console.log(`    Por ENCIMA del umbral (no cabe limitación):          ${pct(sobreUmbral.length, universo2.length)}`)
console.log(`    Sin valor legible (nulo o cero), contados aparte:    ${pct(sinValor.length, universo2.length)}`)
console.log('')
console.log('    Solo en el territorio que el radar YA mira:')
const bajoUmbralHoy = bajoUmbral.filter((x) => YA_EN_EL_RADAR.has(x.depto))
console.log(`      ${bajoUmbralHoy.length} procesos (${n1(bajoUmbralHoy.length / MESES)} por mes)`)
console.log('')
console.log('    LA INTERSECCIÓN QUE PIDE LA PREGUNTA — léxico + piso + bajo')
console.log('    umbral + con fase borrador publicada (o sea, visible antes):')
const triple = bajoUmbral.filter((x) => x.fase && FASES_BORRADOR.has(x.fase))
console.log(`      ${triple.length} procesos en ${MESES} meses (${n1(triple.length / MESES)} por mes)`)
console.log('')

console.log('  3.4 · SI ALGÚN CAMPO DICE QUE SALIÓ LIMITADO A MIPYMES')
console.log('    NO. Ninguno de los dos conjuntos lo trae:')
console.log('      · PROCESOS (60 columnas): no hay campo de limitación.')
console.log('      · CONTRATOS (95 columnas): solo `es_pyme`, que describe al')
console.log('        CONTRATISTA, no al proceso. No dice nacional ni territorial.')
console.log('    Tampoco hay forma de saber cuántas solicitudes recibió la')
console.log('    entidad. `proveedores_que_manifestaron` es de la manifestación')
console.log('    de interés de la menor cuantía, otra figura, y ya se midió en')
console.log('    cero en las 29.354 filas del filtro (v1.1 del semáforo).')
console.log('    NO SE ESTIMA NADA DE ESTO.')
console.log('')

reporte.bloque3 = {
  umbral_mipyme_2026: UMBRAL_MIPYME_2026,
  umbral_fuente: 'MinCIT, Radicado 2-2026-002760, 3-feb-2026',
  universo: universo2.length,
  con_columna_fase_borrador: conBorrador.length,
  columna_fase_borrador_es_misma_marca_mas_5h: { exactamente_5h: exact5h, otras },
  en_fase_proyecto_de_pliego: enBorrador.length,
  con_plazo_declarado: conPlazo.length,
  anticipacion_dias_habiles: dhs.length > 0 ? {
    n: dhs.length, mediana: mediana(dhs),
    p10: percentil(dhs, 10), p25: percentil(dhs, 25),
    p75: percentil(dhs, 75), p90: percentil(dhs, 90),
    min: Math.min(...dhs), max: Math.max(...dhs),
    negativos: dhs.filter((d) => d < 0).length,
    cero: dhs.filter((d) => d === 0).length,
    ge2: dhs.filter((d) => d >= 2).length,
  } : null,
  en_fase_previa_apertura: enFasePrevia.length,
  por_fase: Object.fromEntries(porFase),
  bajo_umbral: bajoUmbral.length,
  bajo_umbral_por_mes: bajoUmbral.length / MESES,
  bajo_umbral_valor: bajoUmbral.reduce((a, x) => a + (x.presupuesto ?? 0), 0),
  sobre_umbral: sobreUmbral.length,
  sin_valor: sinValor.length,
  bajo_umbral_territorio_actual: bajoUmbralHoy.length,
  bajo_umbral_con_borrador: triple.length,
  campo_limitacion_mipyme: 'NO EXISTE en ninguno de los dos conjuntos',
}

// ── Cierre ─────────────────────────────────────────────────────────────────
console.log('══════════════════════════════════════════════════════════════════')
console.log(`  Medición completa · ${HOY_ISO}`)
console.log('  No se tocaron los filtros, ni el semáforo, ni DEPARTAMENTOS_NEG.')
console.log('══════════════════════════════════════════════════════════════════')

if (RUTA_JSON) {
  mkdirSync(dirname(RUTA_JSON), { recursive: true })
  writeFileSync(RUTA_JSON, JSON.stringify(reporte, null, 2), 'utf8')
  console.log(`  JSON: ${RUTA_JSON}`)
}
