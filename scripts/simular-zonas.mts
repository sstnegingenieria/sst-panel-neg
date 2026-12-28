/**
 * SOLO LECTURA. Corrida SIMULADA del radar ampliado contra el dato abierto,
 * usando el clasificador y las listas REALES del repo (nada reimplementado).
 *
 * No escribe en Firestore, no necesita credenciales y no despliega nada.
 *   npx vite-node scripts/simular-zonas.mts
 */
import {
  ZONA_PRINCIPAL, ZONA_AMPLIADA, RESTO_DEL_PAIS, DEPARTAMENTOS_NO_POR_AHORA,
  DEPARTAMENTOS_NEG, admisionPorZona, umbralMipyme, zonaDe,
  type MotivoAdmision, type ZonaRadar,
} from '../src/utils/sigp/semaforo'
import {
  clasificarProceso, PISO_PRESUPUESTO_COP, CAMPO_SECOP, anioDeHoy,
  fechaSecopAIso,
} from '../src/utils/sigp/secopMapeo'
import { naceVencido } from '../src/utils/sigp/radarCorrida'
import { TERMINOS_NEG, NEGATIVOS_NEG } from '../src/types/sigp/vocabularioNeg'
import { MODALIDADES_INGESTA } from '../src/utils/sigp/secopConsulta'

const DATASET = 'https://www.datos.gov.co/resource/p6dx-8zbt.json'
const HOY = '2026-12-27'
const DESDE = '2026-11-12' // ventana real de 45 días de solape
const ANIO = anioDeHoy(new Date(`${HOY}T12:00:00Z`))

const comillas = (xs: readonly string[]) =>
  xs.map(x => `'${x.replace(/'/g, "''")}'`).join(',')

async function traer(departamentos: readonly string[]): Promise<Record<string, unknown>[]> {
  const where = `departamento_entidad in(${comillas(departamentos)})`
    + ` AND modalidad_de_contratacion in(${comillas(MODALIDADES_INGESTA)})`
    + ` AND ((fecha_de_publicacion_del >= '${DESDE}T00:00:00.000'`
    + ` AND fecha_de_publicacion_del <= '${HOY}T23:59:59.999')`
    + ` OR (fecha_de_publicacion_del IS NULL AND fecha_de_recepcion_de >= '${DESDE}T00:00:00.000'))`
  const filas: Record<string, unknown>[] = []
  for (let offset = 0; ; offset += 20000) {
    const u = `${DATASET}?${new URLSearchParams({ $where: where, $limit: '20000', $offset: String(offset) })}`
    const r = await fetch(u, { headers: { Accept: 'application/json' } })
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`)
    const pagina = await r.json() as Record<string, unknown>[]
    filas.push(...pagina)
    if (pagina.length < 20000) break
  }
  return filas
}

const txt = (f: Record<string, unknown>, c: string): string =>
  typeof f[c] === 'string' ? (f[c] as string) : ''
const num = (f: Record<string, unknown>, c: string): number => {
  const v = f[c]
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[^0-9.-]/g, '')) : NaN
  return Number.isFinite(n) && n > 0 && n < 1e13 ? n : 0
}
const secundarias = (f: Record<string, unknown>): string[] => {
  const v = f[CAMPO_SECOP.categorias_secundarias]
  return typeof v === 'string' ? v.split(',').map(x => x.trim()).filter(Boolean) : []
}

// ── Familias de obra que NO son de NEG (C.3) y andenes (C.1) ───────────────
const FAMILIAS_AJENAS: Record<string, RegExp> = {
  alcantarillado: /ALCANTARILLAD|AGUAS? RESIDUAL|COLECTOR/i,
  acueducto: /ACUEDUCTO|RED(ES)? DE AGUA POTABLE|TANQUE DE ALMACENAMIENTO DE AGUA/i,
  vias: /\bV[IÍ]AS?\b|MALLA VIAL|PAVIMENT|PLACA ?HUELLA|AFIRMADO/i,
  plantas_tratamiento: /PLANTA DE TRATAMIENTO|\bPTAR\b|\bPTAP\b/i,
}
/**
 * Propuesta MÍNIMA para andenes: palabras que nombran la obra, no el lugar.
 * `ESPACIO PÚBLICO` quedó FUERA a propósito — se midió aparte y trae
 * intervención social, fumigación, grúas e interventoría.
 */
const ANDENES = /\bANDEN(ES)?\b|\bSARDINEL(ES)?\b|\bBORDILLO(S)?\b|SENDERO(S)? PEATONAL|PEATONALIZ/i
const ESPACIO_PUBLICO = /ESPACIO P[UÚ]BLICO/i

function main() {
  const umbral = umbralMipyme(ANIO)
  console.log(`\n╔══ CORRIDA SIMULADA DEL RADAR AMPLIADO · ${DESDE} → ${HOY} (45 días) ══╗`)
  console.log(`   umbral usado: $${umbral.valor.toLocaleString('es-CO')} (año ${umbral.anio_fuente}`
    + `${umbral.es_del_anio ? '' : ' — NO es el del año pedido'})`)
  console.log(`   piso de la zona: $${PISO_PRESUPUESTO_COP.toLocaleString('es-CO')}`)
  console.log(`   términos del léxico: ${TERMINOS_NEG.length}\n`)
  return umbral
}
const umbral = main()

// La consulta pide TODA la frontera; la admisión decide después.
const filas = await traer(DEPARTAMENTOS_NEG)
console.log(`filas cosechadas: ${filas.length}`)

interface Caso {
  id: string
  habria_calificado: boolean
  /** El radar NO crea un proceso cuyo cierre ya pasó (`naceVencido`). */
  nace_vencido: boolean
  depto: string
  zona: ZonaRadar
  objeto: string
  presupuesto: number
  veredicto: string
  motivo: MotivoAdmision | undefined
  entidad: string
}
const casos: Caso[] = []
for (const f of filas) {
  const depto = txt(f, CAMPO_SECOP['entidad.departamento'])
  const presupuesto = num(f, CAMPO_SECOP.presupuesto_oficial)
  const objeto = txt(f, CAMPO_SECOP.objeto)
  const cat = txt(f, CAMPO_SECOP.categoria_unspsc) || null
  const c = clasificarProceso(cat, objeto, TERMINOS_NEG,
    { departamento: depto, secundarios: secundarias(f), presupuesto, anio: ANIO }, NEGATIVOS_NEG)
  casos.push({
    id: txt(f, CAMPO_SECOP.id_secop), depto, zona: zonaDe(depto), objeto, presupuesto,
    habria_calificado: c.habria_calificado,
    nace_vencido: naceVencido(fechaSecopAIso(f, CAMPO_SECOP['cronograma.cierre']), `${HOY}T12:00:00.000Z`),
    veredicto: c.veredicto, motivo: c.motivo_admision,
    entidad: txt(f, CAMPO_SECOP['entidad.nombre']),
  })
}

// Los que de verdad NACERÍAN: califican por léxico, entran por zona y pasan el piso
const califica = (c: Caso) => c.veredicto === 'si' || c.veredicto === 'probable'
const sobreElPiso = (c: Caso) => !(c.presupuesto > 0 && c.presupuesto < PISO_PRESUPUESTO_COP)
// El dataset trae UNA FILA POR FASE del mismo proceso, así que contar filas
// infla todo. Se deduplica por `id_del_proceso`, que es la identidad real.
function porProceso(cs: Caso[]): Caso[] {
  const vistos = new Map<string, Caso>()
  for (const c of cs) if (!vistos.has(c.id)) vistos.set(c.id, c)
  return [...vistos.values()]
}
// El orden es el de `planearEscritura`: vencido primero, piso después. Sin el
// filtro de vencidos el número se infla con procesos que el radar nunca crea —
// y era justo lo que hacía parecer que la zona de hoy iba atrasada.
const admitidos = porProceso(casos.filter(c => califica(c) && sobreElPiso(c)))
const vivosHoy = porProceso(casos.filter(c =>
  califica(c) && !c.nace_vencido && sobreElPiso(c)))
const vencidosAlNacer = porProceso(casos.filter(c => califica(c) && c.nace_vencido))
// Para el reparto por zona y el régimen semanal se usa `admitidos`: el cierre
// de cada proceso estaba en el futuro EL DÍA QUE SE PUBLICÓ, que es cuando el
// radar lo ve. Mirar una ventana de 45 días desde hoy y exigir que el cierre
// siga vivo solo deja la cola de las últimas dos semanas — sirve para la
// PRIMERA corrida (abajo) y para nada más.
const nacen = admitidos

const porZona = (z: ZonaRadar) => nacen.filter(c => c.zona === z)
const HOY_ZONA = [...ZONA_PRINCIPAL, 'Boyacá', 'Antioquia']
const esDeLaZonaDeHoy = (c: Caso) => HOY_ZONA.some(d => d === c.depto)

console.log(`\n── QUÉ ENTRARÍA, POR ZONA ──`)
for (const z of ['principal', 'ampliada', 'resto'] as const) {
  const l = porZona(z)
  const deptos = [...new Set(l.map(c => c.depto))].sort()
  console.log(`\n  ${z.toUpperCase()}: ${l.length} procesos · ${deptos.length} departamento(s)`)
  for (const d of deptos) {
    const dl = l.filter(c => c.depto === d)
    console.log(`     ${d.padEnd(42)} ${String(dl.length).padStart(4)}`)
  }
}

// ── Criterio de aceptación 1: cero de Valle y Santander ───────────────────
const prohibidos = nacen.filter(c => DEPARTAMENTOS_NO_POR_AHORA.some(d => d === c.depto))
console.log(`\n── ACEPTACIÓN ──`)
console.log(`  Valle del Cauca + Santander entre los que nacen: ${prohibidos.length}`
  + (prohibidos.length === 0 ? '  ✔' : '  ✘ FALLA'))

// ── Criterio 2: no se pierde ninguno de los que YA entran ─────────────────
const deLaZonaDeHoy = nacen.filter(esDeLaZonaDeHoy)
const perdidos = casos.filter(c =>
  esDeLaZonaDeHoy(c) && califica(c) && sobreElPiso(c) && !nacen.includes(c))
console.log(`  De la zona de hoy (Bogotá/Cundinamarca/Boyacá/Antioquia): ${deLaZonaDeHoy.length} nacen`)
console.log(`  Perdidos respecto de hoy: ${perdidos.length}` + (perdidos.length === 0 ? '  ✔' : '  ✘'))
console.log(`  De los ${admitidos.length} admitidos, siguen VIVOS hoy: ${vivosHoy.length}`
  + `  ·  ya vencidos por su propio cierre: ${vencidosAlNacer.length}`)

// ── Criterio 3: el Caribe trae de los siete cuando los hay ────────────────
const caribe = ['Atlántico', 'Bolívar', 'Magdalena', 'Cesar', 'La Guajira', 'Córdoba', 'Sucre']
const conCaribe = caribe.filter(d => nacen.some(c => c.depto === d))
console.log(`  Departamentos del Caribe con al menos un proceso: ${conCaribe.length} de 7 (${conCaribe.join(', ')})`)

// ── Por qué NO entró el resto del país ────────────────────────────────────
// OJO: a los rechazados por admisión el clasificador ya les puso veredicto
// 'no', así que filtrar por veredicto los esconde. Lo que hay que contar es
// `habria_calificado`: los que pasaban el léxico ANTES de la frontera.
const resto = porProceso(casos.filter(c =>
  c.zona === 'resto' && (califica(c) || c.habria_calificado) && sobreElPiso(c)))
const cuenta = (m: MotivoAdmision) => resto.filter(c => c.motivo === m).length
console.log(`\n── RESTO DEL PAÍS: de ${resto.length} que califican por léxico ──`)
console.log(`  sobre el umbral  (ENTRAN)          : ${cuenta('sobre_el_umbral')}`)
console.log(`  bajo el umbral   (no entran)       : ${cuenta('bajo_el_umbral')}`)
console.log(`  sin presupuesto legible (se cuentan): ${cuenta('sin_presupuesto_legible')}`)

// ── Entradas por semana ───────────────────────────────────────────────────
const SEMANAS = 45 / 7
console.log(`\n── ENTRADAS POR SEMANA (ventana de 45 días = ${SEMANAS.toFixed(1)} semanas) ──`)
console.log(`  hoy (4 deptos)      : ${(deLaZonaDeHoy.length / SEMANAS).toFixed(1)}`)
console.log(`  + Caribe            : ${(porZona('ampliada').filter(c => caribe.includes(c.depto)).length / SEMANAS).toFixed(1)}`)
console.log(`  + resto sobre umbral: ${(porZona('resto').length / SEMANAS).toFixed(1)}`)
console.log(`  TOTAL ampliado      : ${(nacen.length / SEMANAS).toFixed(1)} por semana`)

// ── C.3 · familias que no son de NEG y que entran HOY ─────────────────────
console.log(`\n── C.3 · CUÁNTOS DE LOS QUE ENTRAN SON DE OTRAS FAMILIAS ──`)
const ajenos: Record<string, Caso[]> = {}
for (const [nombre, re] of Object.entries(FAMILIAS_AJENAS)) {
  ajenos[nombre] = nacen.filter(c => re.test(c.objeto))
}
const unionAjenos = new Set<Caso>()
for (const l of Object.values(ajenos)) for (const c of l) unionAjenos.add(c)
for (const [nombre, l] of Object.entries(ajenos)) {
  const soloEsa = l.filter(c => !ANDENES.test(c.objeto))
  console.log(`  ${nombre.padEnd(22)} ${String(l.length).padStart(4)} procesos`
    + `  (sin mención de andenes: ${soloEsa.length})`)
}
console.log(`  UNIÓN (algún término de esas 4): ${unionAjenos.size} de ${nacen.length}`
  + ` = ${((unionAjenos.size / nacen.length) * 100).toFixed(1)} %`)
const conSede = [...unionAjenos].filter(c =>
  /SEDE|EDIFICI|INSTALACION|LOCATIV|PLANTA F[IÍ]SICA|CUBIERTA/i.test(c.objeto))
console.log(`  de esos, los que ADEMÁS hablan de sede/edificio/locativas: ${conSede.length}`)
console.log(`     (son los que un «excluir por la palabra» se llevaría por delante)`)

// ── C.1 · andenes ─────────────────────────────────────────────────────────
console.log(`\n── C.1 · ANDENES Y ESPACIO PÚBLICO PEATONAL ──`)
const admitido = (c: Caso) => sobreElPiso(c)
  && admisionPorZona({ departamento: c.depto, presupuesto: c.presupuesto, anio: ANIO }).entra
const andenesYaEntran = nacen.filter(c => ANDENES.test(c.objeto))
const andenesNuevos = porProceso(casos.filter(c =>
  !califica(c) && ANDENES.test(c.objeto) && admitido(c)))
const epNuevos = porProceso(casos.filter(c =>
  !califica(c) && !ANDENES.test(c.objeto) && ESPACIO_PUBLICO.test(c.objeto) && admitido(c)))
console.log(`  PROPUESTA: ANDEN/ANDENES · SARDINEL · BORDILLO · SENDERO PEATONAL · PEATONALIZ`)
console.log(`  ya entran por el léxico actual     : ${andenesYaEntran.length}`)
console.log(`  AGREGARÍA la propuesta             : ${andenesNuevos.length} procesos`)
console.log(`  de esos, mezclados con vía         : ${andenesNuevos.filter(c => FAMILIAS_AJENAS.vias.test(c.objeto)).length}  → «revisar alcance»`)
console.log(`\n  DESCARTADO «ESPACIO PÚBLICO»: agregaría ${epNuevos.length} procesos más, y son otra cosa:`)
epNuevos.slice(0, 8).forEach(c => console.log(`     · ${c.objeto.slice(0, 110).replace(/\s+/g, ' ')}`))

// ── 30 casos para leer ────────────────────────────────────────────────────
console.log(`\n── 30 CASOS DE ANDENES PARA LEER ──`)
const muestra = porProceso([...andenesNuevos, ...andenesYaEntran]).slice(0, 30)
muestra.forEach((c, i) => {
  const vía = FAMILIAS_AJENAS.vias.test(c.objeto) ? ' [CON VÍA]' : ''
  console.log(`${String(i + 1).padStart(2)}. ${c.depto} · $${(c.presupuesto / 1e6).toFixed(0)}M${vía}`)
  console.log(`    ${c.objeto.slice(0, 150).replace(/\s+/g, ' ')}`)
})

// ── Lista de los que nacen en el resto del país ───────────────────────────
// ── D · CUÁNTOS NACERÍAN DE VERDAD CONTRA PRODUCCIÓN (la guarda ABORTA) ───
// `evaluarVolumen` no recorta: si `crearia > tope` devuelve `procede: false` y
// la corrida entera no hace nada. Así que el número que importa no es cuántos
// entran sino cuántos NO EXISTEN TODAVÍA.
import { readFileSync } from 'node:fs'
import { GUARDA_VOLUMEN } from '../src/utils/sigp/radarCorrida'
const RUTA_IDS = process.env.IDS_PROD
if (RUTA_IDS !== undefined && RUTA_IDS !== '') {
  const { ids } = JSON.parse(readFileSync(RUTA_IDS, 'utf8')) as { ids: string[] }
  const existentes = new Set(ids)
  // La primera corrida solo puede crear lo que SIGUE VIVO: `naceVencido` tira
  // el resto antes de contarlo como candidato.
  const nuevos = vivosHoy.filter(c => !existentes.has(c.id))
  const tope = GUARDA_VOLUMEN.MAX_CREADOS_POR_CORRIDA
  console.log(`\n── D · CONTRA PRODUCCIÓN (índice de identidad real) ──`)
  console.log(`  procesos con id_secop en producción: ${existentes.size}`)
  console.log(`  admitidos en la ventana: ${admitidos.length} · vivos hoy: ${vivosHoy.length}`)
  console.log(`  de los vivos, YA EXISTEN en producción: ${vivosHoy.length - nuevos.length}`)
  console.log(`  NACERÍAN NUEVOS: ${nuevos.length}   (tope por corrida: ${tope})`)
  console.log(`  ¿la guarda deja pasar la primera corrida?  ${nuevos.length > tope ? 'NO — ABORTA LA CORRIDA ENTERA' : 'sí'}`)
  const porZona2 = (z: ZonaRadar) => nuevos.filter(c => c.zona === z).length
  console.log(`     nuevos por zona: principal ${porZona2('principal')} · ampliada ${porZona2('ampliada')} · resto ${porZona2('resto')}`)
}

console.log(`\n── LISTA · RESTO DEL PAÍS, LOS QUE NACERÍAN ──`)
for (const c of porZona('resto').sort((a, b) => b.presupuesto - a.presupuesto)) {
  console.log(`  ${c.depto.padEnd(22)} $${(c.presupuesto / 1e6).toFixed(0).padStart(5)}M  ${c.entidad.slice(0, 30).padEnd(30)} ${c.objeto.slice(0, 70).replace(/\s+/g, ' ')}`)
}
