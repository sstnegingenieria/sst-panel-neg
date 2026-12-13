/**
 * LIMPIEZA DE LA PUERTA — la medición detrás de `docs/limpieza-puerta-clases.md`.
 *
 * QUÉ MIDE (datos abiertos, dataset p6dx-8zbt, sin credenciales):
 *  Clase UNSPSC por clase UNSPSC, de las que HOY entran por las familias del
 *  RUP: cuántos procesos admite, si NEG tiene algún antecedente en ella, y
 *  —para las que no lo tienen— si la clase es **intrínsecamente ajena** (grupo
 *  A, candidata a excluir en la entrada) o es una clase legítima de NEG donde
 *  a veces cae un proceso miscodificado (grupo B, NO se excluye).
 *
 * POR QUÉ ESTA MEDICIÓN EXISTE. El arreglo del 1b (#330) dejó de retirar lo
 * que entró por código: pasó de retirar 159 a 41 sobre 422 documentos. Es lo
 * correcto —el retiro debe reflejar la entrada— pero deja ver que la PUERTA
 * admite basura ajena (extintores, cómputo, laboratorio, ascensores) radicada
 * bajo una clase que sí está en el RUP de NEG. El lugar de ese filtro es la
 * entrada, y esta medición es para decidirlo clase por clase.
 *
 * ── LAS DOS DIRECCIONES, SIEMPRE JUNTAS ────────────────────────────────────
 *
 * Excluir una clase tiene un costo y un beneficio, y reportar solo el
 * beneficio es la forma más fácil de que una limpieza se lleve trabajo real.
 * Por cada clase candidata se dice CUÁNTO RUIDO deja fuera **y** CUÁNTO
 * TRABAJO POTENCIAL DE NEG se perdería. La misma honestidad que el dry-run del
 * 1b: ahí se reportó que el criterio nuevo también amplía.
 *
 * POR QUÉ USA EL CRITERIO REAL. Toda fila pasa por `ingerirSecop()` para saber
 * si HOY entra. Acá no se reimplementa el clasificador: reimplementarlo es el
 * defecto "A.2b" de `scripts/sigp/pozo-vivo.pozo.ts`.
 *
 * ── LAS TRES ETIQUETAS, Y CUÁL ES MÍA ──────────────────────────────────────
 *
 *  1. El NOMBRE OFICIAL de la clase (dataset f789-7hwg de Colombia Compra).
 *     No lo escribí yo: una clase llamada «Extintores» dice qué ES la clase,
 *     independiente de cómo la use una entidad.
 *  2. LOS ANTECEDENTES de NEG: procesos que NEG ganó (histórico completo, por
 *     NIT y por nombre del adjudicatario) y procesos del histórico del área
 *     comercial (presentadas, y leídas-y-no-presentadas). Tampoco los escribí
 *     yo.
 *  3. MI LECTURA por palabra clave de los objetos. Esta SÍ es mía, y se dice
 *     así en cada tabla donde aparece. Sirve para ordenar y para muestrear,
 *     nunca como la prueba de que una clase es ajena.
 *
 * El veredicto A/B se apoya en 1 y 2; 3 solo acompaña.
 *
 * POR QUÉ NO ESTÁ EN LA SUITE. Sale a la red y su resultado cambia a diario.
 *
 * CÓMO CORRERLO (desde la raíz de sst-panel-web):
 *
 *   npx vitest run --config vitest.puerta.config.ts
 *
 * El histórico del área comercial es OPCIONAL: si la carpeta no está, la
 * medición corre igual y lo dice. Nunca se copian al repo nombres de terceros
 * que vengan de esos archivos.
 *
 * VENTANA FIJA (publicación 2025-12-09 → 2026-12-09, 365 días), la misma de la
 * instrucción 24, para que los números se puedan comparar entre mediciones.
 *
 * ⚠ TRAMPAS heredadas: el objeto vive en `descripci_n_del_procedimiento`; la
 * clase son los 6 primeros dígitos DESPUÉS del punto (`V1.43222903` → `432229`,
 * y quitar «lo que no sea dígito» cuela el `1` de `V1`); sin `$limit` Socrata
 * devuelve 1.000 filas con cara de completa; los literales con tilde se
 * escapan en `secopConsulta.ts`.
 */
import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import {
  ingerirSecop, origenCodigoNeg, FAMILIAS_RUP_NEG, CLASES_CON_ADJUDICACION_NEG,
  type FilaSecop,
} from '../../src/utils/sigp/secopMapeo'
import {
  coincideVocabulario, normalizarObjeto, VOCABULARIO_NEG_VERSION,
} from '../../src/types/sigp/vocabularioNeg'
import {
  ENDPOINT_SECOP, urlConteo, paramsIngesta, LIMITE_PAGINA,
  cabecerasConsulta, verificarCosecha, literalSoql,
} from '../../src/utils/sigp/secopConsulta'
import { RUP_CLASES } from './rup-clases-neg'

const DESDE = '2025-12-09'
const HASTA = '2026-12-09'
const RUP = new Set(RUP_CLASES)
const ENDPOINT_CLASES = 'https://www.datos.gov.co/resource/f789-7hwg.json'
const NIT_NEG = '900975870'
const NOMBRE_NEG = 'NEG INGENIERIA'
const HISTORICO = 'C:/apps/AREA COMERCIAL LICITACIONES/HISTORIAL NEG'
const SALIDA = process.env.PUERTA_SALIDA ?? null
/**
 * Clases cuyos objetos se vuelcan ENTEROS, con id.
 *
 * La instrucción 31 pide revisar los 353 objetos de 721021 «uno a uno» antes de
 * dar la exclusión por cerrada, porque la exclusión es por código PRINCIPAL y
 * una obra civil mal clasificada como plagas se perdería sin que nadie lo vea.
 * Un muestreo de 6 no contesta eso.
 */
const VOLCADO = new Set(
  (process.env.PUERTA_VOLCADO ?? '').split(',').map(s => s.trim()).filter(s => s !== ''),
)
/** Señales de lo que NEG sí hace, para los dos splits que pide la instrucción 31. */
const PLANTAS_Y_SUBESTACIONES = [
  'PLANTA ELECTRICA', 'PLANTAS ELECTRICAS', 'SUBESTACION', 'SUBESTACIONES',
  'GRUPO ELECTROGENO', 'PLANTA DE EMERGENCIA', 'PLANTA GENERADORA', 'GENERADOR ELECTRICO',
  'TRANSFERENCIA AUTOMATICA', 'TABLERO ELECTRICO', 'TABLEROS ELECTRICOS',
]
const TELECOM_DE_NEG = [
  'ESTACION BASE', 'ESTACIONES BASE', 'DATACENTER', 'DATA CENTER',
  'CENTRO DE DATOS', 'TORRE DE COMUNICACION', 'TORRES DE COMUNICACION',
  'INFRAESTRUCTURA DE TELECOMUNICACION', 'CUARTO DE SERVIDORES', 'CABLEADO ESTRUCTURADO',
]

const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16)
const lineas: string[] = []
const p = (s = '') => { lineas.push(s); console.log(s) }

/**
 * Clase UNSPSC de 6 dígitos, o `null`.
 *
 * ⚠ EL PREFIJO SE CORTA, NO SE FILTRA (misma trampa documentada en
 * `vocabulario-expansion.pozo.ts`): `V1.43222903` → `432229`. Quitar «lo que no
 * sea dígito» produce `143222`, una clase que no existe, y deja todas las
 * etiquetas del RUP en 0 con cara de hallazgo.
 */
function digitosDeCodigo(codigo: string): string {
  return (codigo.includes('.') ? codigo.slice(codigo.lastIndexOf('.') + 1) : codigo)
    .replace(/\D/g, '')
}

function claseDeCodigo(codigo: string | null | undefined): string | null {
  if (typeof codigo !== 'string') return null
  const d = digitosDeCodigo(codigo)
  return d.length >= 6 ? d.slice(0, 6) : null
}

/** Los 4 dígitos de familia de un código del catálogo (`V1.7210` → `7210`). */
function familiaDeCodigo(codigo: string): string {
  return digitosDeCodigo(codigo).slice(0, 4)
}

async function pedirConReintento(url: string, cab?: HeadersInit): Promise<Response> {
  let ultimo: unknown
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, cab ? { headers: cab } : undefined)
      return new Response(await r.text(), { status: r.status })
    } catch (e) { ultimo = e }
  }
  throw ultimo
}

async function soql(where: string, select?: string): Promise<FilaSecop[]> {
  const salida: FilaSecop[] = []
  const PAGINA = 25_000
  for (let offset = 0; ; offset += PAGINA) {
    const params = new URLSearchParams({
      $where: where, $order: 'id_del_proceso ASC',
      $limit: String(PAGINA), $offset: String(offset),
    })
    if (select) params.set('$select', select)
    const res = await pedirConReintento(`${ENDPOINT_SECOP}?${params.toString()}`)
    if (res.status !== 200) {
      throw new Error(`SoQL ${res.status}: ${(await res.text()).slice(0, 300)} ${where}`)
    }
    const lote = (await res.json()) as FilaSecop[]
    salida.push(...lote)
    if (lote.length < PAGINA) break
  }
  return salida
}

async function nombresClase(clases: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>()
  for (let i = 0; i < clases.length; i += 100) {
    const lote = clases.slice(i, i + 100)
    const params = new URLSearchParams({
      $select: 'id_clase,nombre_clase', $group: 'id_clase,nombre_clase',
      $where: `id_clase in(${lote.map(literalSoql).join(',')})`, $limit: '5000',
    })
    const res = await pedirConReintento(`${ENDPOINT_CLASES}?${params.toString()}`)
    if (res.status !== 200) continue
    for (const r of JSON.parse(await res.text()) as Record<string, string>[]) {
      if (!m.has(r.id_clase)) m.set(r.id_clase, r.nombre_clase)
    }
  }
  return m
}

/**
 * El histórico del área comercial (los ~500 procesos del Excel de Karen).
 *
 * POR QUÉ SE LEE TOLERANTE Y NO POR POSICIÓN FIJA. Son cuatro libros hechos a
 * mano en años distintos: el encabezado no está en la misma fila, una hoja
 * escribe «Númeo» y otra «NÚMERO», y hay hojas de formato con el logo arriba.
 * Se busca la fila que tenga una celda OBJETO y se mapean columnas por nombre;
 * una hoja que no la tenga se salta y se dice cuántas se saltaron.
 *
 * ⚠ DE ESTOS ARCHIVOS NO SALE NINGÚN NOMBRE DE TERCERO AL REPOSITORIO. Se usan
 * el número de proceso (para pegarlo con SECOP), el objeto y el estado. Las
 * entidades y los competidores se quedan en el archivo.
 */
type FilaHistorico = {
  numero: string
  objeto: string
  presentada: boolean
  leida_no_presentada: boolean
}

function norma(s: unknown): string {
  return String(s ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ').trim().toUpperCase()
}

async function leerHistorico(): Promise<{ filas: FilaHistorico[]; hojas: number; saltadas: string[] }> {
  const filas: FilaHistorico[] = []
  const saltadas: string[] = []
  let hojas = 0
  if (!existsSync(HISTORICO)) return { filas, hojas, saltadas }
  // `xlsx` ya es dependencia del panel (SheetJS 0.18.5): no se agrega nada.
  // Import DINÁMICO: este módulo corre como ESM bajo vitest, donde `require`
  // no existe, y además así no se carga el libro cuando la carpeta no está.
  const XLSX = await import('xlsx')
  const libros = [
    '1.1 Control de Procesos.xlsx',
    'FORMATO DE CONTROL DE PROCESOS DE GOBIERNO (1).xlsx',
    'PROCESOS 2024 2025.xlsx',
    'PROCESOS.xlsx',
  ]
  for (const nombre of libros) {
    const ruta = `${HISTORICO}/${nombre}`
    if (!existsSync(ruta)) { saltadas.push(`${nombre} (no está)`); continue }
    const wb = XLSX.read(readFileSync(ruta), { type: 'buffer' })
    for (const hoja of wb.SheetNames) {
      hojas++
      const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[hoja], {
        header: 1, blankrows: false,
      })
      const iCab = rows.findIndex(r => (r ?? []).some(c => norma(c).startsWith('OBJETO')))
      if (iCab === -1) { saltadas.push(`${nombre} · ${hoja}`); continue }
      const cab = (rows[iCab] ?? []).map(norma)
      const col = (re: RegExp) => cab.findIndex(c => re.test(c))
      const cObj = col(/^OBJETO/)
      const cNum = col(/^(NUMERO|NUMEO|N PROCESO|NUMERO PROCESO|PROCESO)$/)
      const cEst = col(/ESTADO/)
      // El tipo sale de la HOJA, no de mi lectura del objeto: una hoja llamada
      // «LEIDAS Y NO PRESENTADAS» es la decisión que tomó el área comercial.
      const hojaNorm = norma(hoja)
      const esNoPresentada = /NO PRESEN/.test(hojaNorm)
      const esPresentada = /PRESENTADA|EN PROCESO/.test(hojaNorm) && !esNoPresentada
      for (const r of rows.slice(iCab + 1)) {
        const objeto = String((r ?? [])[cObj] ?? '').trim()
        if (objeto === '') continue
        const estado = norma(cEst === -1 ? '' : (r ?? [])[cEst])
        const noRadicada = /NO RADICAD/.test(estado)
        const conEstadoDePresentacion = /PERDIDA|GANAD|TERMINAD|ADJUDICAD|EJECUCION/.test(estado)
        filas.push({
          numero: String((r ?? [])[cNum] ?? '').trim(),
          objeto,
          presentada: esPresentada || conEstadoDePresentacion,
          leida_no_presentada: esNoPresentada || noRadicada,
        })
      }
    }
  }
  return { filas, hojas, saltadas }
}

/**
 * Mi lectura por palabra clave. Ordena y muestrea; NO decide.
 *
 * Las ajenas salen de las categorías que la instrucción 28 nombra; el núcleo
 * sale de lo que NEG hace (obra civil, eléctrica, agua, torres). Un objeto
 * puede tocar varias, y los que no tocan ninguna se cuentan aparte en vez de
 * repartirse en la más parecida.
 */
const AJENAS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['extintores', ['EXTINTOR']],
  ['control de plagas y aseo', ['PLAGA', 'FUMIGAC', 'ROEDOR', 'ASEO', 'CAFETERIA', 'JARDIN', 'PODA']],
  ['cómputo y tecnología', ['COMPUTO', 'COMPUTADOR', 'IMPRESOR', 'FOTOCOPIADOR', 'SOFTWARE', 'CCTV', 'VIDEOVIGILANCIA', 'RAYOS X']],
  ['laboratorio y equipos médicos', ['LABORATORIO', 'CALIBRACION', 'ODONTOLOG', 'MEDICO', 'BIOMEDIC']],
  ['vehículos y maquinaria móvil', ['VEHICUL', 'MONTACARGA', 'APILADOR', 'AUTOMOTOR', 'LLANTA', 'AUTOPARTE']],
  ['ascensores y puertas automáticas', ['ASCENSOR', 'TRANSPORTE VERTICAL', 'PUERTA AUTOMATICA', 'MONTACARGAS']],
  ['mobiliario y dotación', ['MOBILIARIO', 'ESTANTERI', 'DOTACION', 'SILLA', 'ARCHIVADOR']],
  ['aire acondicionado y refrigeración', ['AIRE ACONDICIONADO', 'REFRIGERAC', 'CONTROL AMBIENTAL', 'NEVERA']],
  ['servicios no técnicos', ['PEDAGOG', 'VIGILANCIA PRIVADA', 'CAPACITAC', 'INTERVENTORIA', 'PUBLICIDAD']],
]
const NUCLEO: readonly string[] = [
  'PAVIMENT', 'ALCANTARILLADO', 'ACUEDUCTO', 'PTAP', 'PTAR', 'AGUA POTABLE',
  'SUBESTACION', 'ELECTRIC', 'ELECTROMECANIC', 'ILUMINAC', 'LUMINARIA',
  'TORRE', 'ANCLAJE', 'LINEA DE VIDA', 'ALTURA',
  'CONSTRUCCION', 'OBRA CIVIL', 'ADECUACION', 'AMPLIACION', 'REFORZAMIENTO',
  'CUBIERTA', 'IMPERMEABILIZ', 'HIDROSANITARI', 'REDES', 'GEOTECNIC',
  'PLANTA ELECTRICA', 'TRANSFORMADOR', 'SUMINISTRO E INSTALACION',
]

function categoriasDe(objeto: string): { ajenas: string[]; nucleo: boolean } {
  const n = norma(objeto)
  return {
    ajenas: AJENAS.filter(([, ks]) => ks.some(k => n.includes(k))).map(([nom]) => nom),
    nucleo: NUCLEO.some(k => n.includes(k)),
  }
}

describe('LIMPIEZA DE LA PUERTA — clases UNSPSC que hoy admite el radar', () => {
  it('mide clase por clase, con las dos direcciones de cada exclusión', async () => {
    p(`VENTANA ${DESDE} → ${HASTA} (365 días) · léxico ${VOCABULARIO_NEG_VERSION}`)
    p(`Familias del radar: ${FAMILIAS_RUP_NEG.join(', ')}`)
    p(`Clases con adjudicación probada: ${CLASES_CON_ADJUDICACION_NEG.join(', ')}`)

    // ── §1 Cosecha: el radar ingiere en modo `radar`, o sea SIN filtro de
    // familia en la API. El código y el texto deciden en `ingerirSecop`.
    const cab = cabecerasConsulta(process.env.SECOP_APP_TOKEN ?? null)
    const rc = await pedirConReintento(urlConteo({ desde: DESDE, hasta: HASTA }), cab)
    const total = Number((JSON.parse(await rc.text()) as { total: string }[])[0]?.total ?? 0)
    const filas: FilaSecop[] = []
    for (let off = 0; off < total; off += LIMITE_PAGINA) {
      const pr = paramsIngesta({ desde: DESDE, hasta: HASTA, offset: off, limite: LIMITE_PAGINA })
      const r = await pedirConReintento(`${ENDPOINT_SECOP}?${pr.toString()}`, cab)
      if (r.status !== 200) throw new Error(`pagina HTTP ${r.status} en offset ${off}`)
      const crudas = JSON.parse(await r.text()) as FilaSecop[]
      if (crudas.length === 0) break
      filas.push(...crudas)
    }
    const v = verificarCosecha(total, filas.length)
    if (!v.completa) throw new Error(v.senal ?? `cosecha incompleta: ${JSON.stringify(v)}`)
    p(`\n§1 COSECHA  filas ${filas.length} (conteo declarado ${total}, completa)`)

    // ── §2 Lo que HOY entra, con el criterio real
    const rep = ingerirSecop(filas, hash)
    p(`§2 PUERTA   procesos que entran ${rep.registros.length}`)

    type Clase = {
      n: number; conLexico: number; nucleo: number; ajenos: number; sinPalabra: number
      objetos: string[]; conLexicoObjetos: string[]; cats: Map<string, number>
      todos: { id: string; objeto: string }[]
    }
    const nueva = (): Clase => ({
      n: 0, conLexico: 0, nucleo: 0, ajenos: 0, sinPalabra: 0,
      objetos: [], conLexicoObjetos: [], cats: new Map(), todos: [],
    })
    const porClase = new Map<string, Clase>()
    // Todo lo que entra, con su clase: hace falta para contestar «¿dónde viven
    // las plantas eléctricas?», que es una pregunta ENTRE clases y no se puede
    // contestar desde los contadores de una sola.
    const queEntran: { id: string; clase: string; objeto: string }[] = []
    let sinCodigo = 0
    for (const r of rep.registros) {
      const objeto = r.doc.objeto ?? ''
      const clase = claseDeCodigo(r.doc.categoria_unspsc ?? null)
      // Un proceso que entró SIN código reconocido no pertenece a ninguna
      // clase de la puerta: entró por texto y una exclusión de clases no lo
      // toca. Se cuenta aparte en vez de empujarlo a una clase cualquiera.
      if (clase === null || origenCodigoNeg(r.doc.categoria_unspsc ?? null) === null) {
        sinCodigo++
        continue
      }
      queEntran.push({ id: r.doc.id_secop, clase, objeto: normalizarObjeto(objeto) })
      const c = porClase.get(clase) ?? nueva()
      c.n++
      // Los objetos que SÍ coinciden con el léxico son EL COSTO de excluir la
      // clase: es lo que se perdería. Se guardan para poder mirarlos, porque
      // un conteo de costo que nadie puede revisar no es una medición.
      if (coincideVocabulario(objeto).coincide) {
        c.conLexico++
        if (c.conLexicoObjetos.length < 5) {
          c.conLexicoObjetos.push(normalizarObjeto(objeto).slice(0, 150))
        }
      }
      const { ajenas, nucleo } = categoriasDe(objeto)
      if (nucleo) c.nucleo++
      if (ajenas.length > 0 && !nucleo) c.ajenos++
      if (ajenas.length === 0 && !nucleo) c.sinPalabra++
      for (const a of ajenas) c.cats.set(a, (c.cats.get(a) ?? 0) + 1)
      if (c.objetos.length < 6) c.objetos.push(normalizarObjeto(objeto).slice(0, 150))
      // Volcado completo para las clases que una instrucción pide revisar una
      // por una: el muestreo de 6 sirve para ordenar, no para decidir que una
      // clase entera se excluye.
      if (VOLCADO.has(clase)) {
        c.todos.push({ id: r.doc.id_secop, objeto: normalizarObjeto(objeto) })
      }
      porClase.set(clase, c)
    }
    p(`            de esos, entraron SIN código reconocido (por texto) ${sinCodigo}`)
    p(`            clases distintas con al menos un proceso ${porClase.size}`)

    // ── §3 Antecedentes de NEG: lo que ganó, del histórico completo de SECOP
    const filasNit = await soql(`nit_del_proveedor_adjudicado = ${literalSoql(NIT_NEG)}`)
    const filasNom = await soql(`upper(nombre_del_proveedor) like ${literalSoql(NOMBRE_NEG + '%')}`)
    const ganados = new Map<string, Set<string>>()
    for (const f of [...filasNit, ...filasNom]) {
      const reg = f as Record<string, unknown>
      const clase = claseDeCodigo(String(reg.codigo_principal_de_categoria ?? ''))
      if (clase === null) continue
      const id = String(reg.id_del_proceso ?? '').trim()
      const s = ganados.get(clase) ?? new Set<string>()
      s.add(id)
      ganados.set(clase, s)
    }
    p(`\n§3 NEG GANÓ (histórico completo)  clases distintas ${ganados.size}`
      + ` · procesos ${[...ganados.values()].reduce((a, s) => a + s.size, 0)}`)

    // ── §4 Histórico del área comercial, pegado por referencia del proceso
    const hist = await leerHistorico()
    const refs = [...new Set(hist.filas.map(f => norma(f.numero))
      .filter(x => x.length >= 5 && /\d/.test(x)))]
    const clasePorRef = new Map<string, string>()
    for (let i = 0; i < refs.length; i += 80) {
      const lote = refs.slice(i, i + 80)
      const filasRef = await soql(
        `upper(referencia_del_proceso) in(${lote.map(literalSoql).join(',')})`,
        'referencia_del_proceso,codigo_principal_de_categoria',
      )
      for (const f of filasRef) {
        const reg = f as Record<string, unknown>
        const ref = norma(reg.referencia_del_proceso)
        const clase = claseDeCodigo(String(reg.codigo_principal_de_categoria ?? ''))
        if (clase !== null && !clasePorRef.has(ref)) clasePorRef.set(ref, clase)
      }
    }
    const presentadaEn = new Map<string, number>()
    const leidaNoEn = new Map<string, number>()
    let pegadas = 0
    for (const f of hist.filas) {
      const clase = clasePorRef.get(norma(f.numero))
      if (clase === undefined) continue
      pegadas++
      if (f.presentada) presentadaEn.set(clase, (presentadaEn.get(clase) ?? 0) + 1)
      if (f.leida_no_presentada) leidaNoEn.set(clase, (leidaNoEn.get(clase) ?? 0) + 1)
    }
    p(`\n§4 HISTÓRICO DEL ÁREA COMERCIAL`)
    if (hist.filas.length === 0) {
      p(`  no disponible (carpeta ausente): la medición sigue sin esta señal`)
    } else {
      p(`  filas con objeto ${hist.filas.length} · hojas leídas ${hist.hojas}`
        + ` · hojas sin columna OBJETO ${hist.saltadas.length}`)
      p(`  presentadas ${hist.filas.filter(f => f.presentada).length}`
        + ` · leídas y NO presentadas ${hist.filas.filter(f => f.leida_no_presentada).length}`)
      // El pegado es PARCIAL a propósito y se dice: los números del histórico
      // están escritos a mano («INVITACION PÚBLICA No 011», «34») y muchos no
      // son la referencia con la que SECOP publica. Lo que no pega no se
      // adivina; se reporta como no pegado.
      p(`  referencias utilizables ${refs.length} · filas pegadas con SECOP ${pegadas}`
        + ` (${hist.filas.length === 0 ? 0 : Math.round((pegadas / hist.filas.length) * 100)} %)`)
      p(`  clases con presentación de NEG ${presentadaEn.size}`
        + ` · clases leídas y no presentadas ${leidaNoEn.size}`)
    }

    // ── §5 Tabla por clase
    const clases = [...porClase.keys()]
    const nombres = await nombresClase([...new Set([...clases, ...ganados.keys()])])
    const nombre = (c: string) => nombres.get(c) ?? '(sin nombre en el catálogo)'
    const conAntecedente = (c: string) =>
      (ganados.get(c)?.size ?? 0) > 0 || (presentadaEn.get(c) ?? 0) > 0
      || CLASES_CON_ADJUDICACION_NEG.some(k => digitosDeCodigo(k) === c)
    const orden = clases.sort((a, b) => (porClase.get(b)!.n - porClase.get(a)!.n))

    p(`\n§5 CLASE POR CLASE (ordenado por procesos que entran)`)
    p(`   clase · entran · con léxico · «núcleo» · «ajenos» · sin palabra · NEG ganó · presentó · leyó-y-no · RUP · nombre oficial`)
    p(`   («núcleo», «ajenos» y «sin palabra» son MI LECTURA por palabra clave)`)
    for (const c of orden) {
      const s = porClase.get(c)!
      p(`   ${c} · ${s.n} · ${s.conLexico} · ${s.nucleo} · ${s.ajenos} · ${s.sinPalabra}`
        + ` · ${ganados.get(c)?.size ?? 0} · ${presentadaEn.get(c) ?? 0} · ${leidaNoEn.get(c) ?? 0}`
        + ` · ${RUP.has(c) ? 'sí' : 'NO'} · ${nombre(c)}`)
    }

    // ── §6 Las que no tienen antecedente, con muestra de objetos
    const sinAntecedente = orden.filter(c => !conAntecedente(c))
    p(`\n§6 CLASES SIN ANTECEDENTE DE NEG (no ganó, no presentó, no es clase adjudicada): ${sinAntecedente.length}`)
    p(`   procesos que entran por ellas: ${sinAntecedente.reduce((a, c) => a + porClase.get(c)!.n, 0)}`)
    for (const c of sinAntecedente) {
      const s = porClase.get(c)!
      const cats = [...s.cats.entries()].sort((a, b) => b[1] - a[1])
        .map(([k, n]) => `${k} ${n}`).join(', ')
      p(`\n   ── ${c} · ${nombre(c)} · entran ${s.n} · con léxico ${s.conLexico}`
        + ` · leyó-y-no-presentó ${leidaNoEn.get(c) ?? 0} · RUP ${RUP.has(c) ? 'sí' : 'NO'}`)
      if (cats !== '') p(`      mi lectura: ${cats}`)
      for (const o of s.objetos) p(`      · ${o}`)
    }

    // ── §7 La tabla de decisión, con las dos direcciones
    p(`\n§7 TABLA DE DECISIÓN — por cada clase sin antecedente, qué deja fuera y qué cuesta`)
    p(`   clase · deja fuera · COSTO: con léxico · COSTO: «núcleo» · NEG ganó · nombre`)
    p(`   (el costo es lo que se perdería si se excluye; «con léxico» es la señal`)
    p(`    objetiva del repo, «núcleo» es mi lectura por palabra clave)`)
    const candidatas = sinAntecedente
      .map(c => ({ c, s: porClase.get(c)!, costo: porClase.get(c)!.conLexico }))
      .sort((a, b) => (b.s.n - b.costo) - (a.s.n - a.costo))
    for (const { c, s } of candidatas) {
      p(`   ${c} · ${s.n} · ${s.conLexico} · ${s.nucleo} · ${ganados.get(c)?.size ?? 0} · ${nombre(c)}`)
    }

    p(`\n§7b EL COSTO, MIRABLE — los objetos que coinciden con el léxico y se`)
    p(`    perderían si se excluyera la clase (solo las 12 de mayor volumen).`)
    p(`    Sin esto, el número de costo es una cifra que nadie puede revisar.`)
    for (const { c, s } of candidatas.slice().sort((a, b) => b.s.n - a.s.n).slice(0, 12)) {
      p(`\n   ── ${c} · ${nombre(c)} · deja fuera ${s.n} · costo ${s.conLexico}`)
      if (s.conLexicoObjetos.length === 0) p(`      (ninguno coincide con el léxico)`)
      for (const o of s.conLexicoObjetos) p(`      · ${o}`)
    }
    const seguras = candidatas.filter(x => x.s.conLexico === 0 && x.s.nucleo === 0 && x.s.n > 0)
    p(`\n   SEGURAS por la regla de la instrucción (~0 trabajo real y ruido alto):`
      + ` ${seguras.length} clases · ${seguras.reduce((a, x) => a + x.s.n, 0)} procesos`)
    for (const { c, s } of seguras) p(`     ${c} · ${s.n} · ${nombre(c)}`)
    const conCosto = candidatas.filter(x => x.s.conLexico > 0 || x.s.nucleo > 0)
    p(`   CON COSTO (NO excluir sin mirarlas una por una): ${conCosto.length} clases`
      + ` · dejarían fuera ${conCosto.reduce((a, x) => a + x.s.n, 0)} procesos`
      + ` · perderían ${conCosto.reduce((a, x) => a + x.s.conLexico, 0)} con léxico`)

    // ── §8 Controles: si uno de estos miente, la medición entera miente
    const sumaClases = orden.reduce((a, c) => a + porClase.get(c)!.n, 0)
    p(`\n§8 CONTROLES`)
    p(`   entran ${rep.registros.length} = por clase ${sumaClases} + sin código ${sinCodigo}`)
    expect(sumaClases + sinCodigo).toBe(rep.registros.length)
    p(`   toda clase listada cae en una familia del radar o es clase adjudicada`)
    for (const c of orden) {
      const enFamilia = FAMILIAS_RUP_NEG.some(f => c.startsWith(familiaDeCodigo(f)))
        || CLASES_CON_ADJUDICACION_NEG.some(k => digitosDeCodigo(k) === c)
      expect(enFamilia, `clase ${c} no pertenece a la puerta`).toBe(true)
    }
    p(`   ventana y léxico fijos: ${DESDE}→${HASTA}, ${VOCABULARIO_NEG_VERSION}`)

    // ── §9 Los dos splits que pide la instrucción 31
    const tocaAlguna = (o: string, claves: readonly string[]) =>
      claves.some(k => norma(o).includes(k))

    p(`\n§9 ¿DÓNDE VIVEN LAS PLANTAS ELÉCTRICAS Y SUBESTACIONES? (instrucción 31 §2)`)
    p(`   NEG no hace mantenimiento de máquinas SALVO plantas eléctricas y`)
    p(`   subestaciones. La pregunta es entre clases, no dentro de una.`)
    const conPlantas = queEntran.filter(x => tocaAlguna(x.objeto, PLANTAS_Y_SUBESTACIONES))
    p(`   procesos que entran y hablan de plantas/subestaciones: ${conPlantas.length}`)
    const plantasPorClase = new Map<string, number>()
    for (const x of conPlantas) {
      plantasPorClase.set(x.clase, (plantasPorClase.get(x.clase) ?? 0) + 1)
    }
    p(`   clase · procesos · nombre oficial`)
    for (const [c, n] of [...plantasPorClase.entries()].sort((a, b) => b[1] - a[1])) {
      p(`   ${c} · ${n} · ${nombre(c)}`)
    }

    p(`\n§10 721518 — el split que pide la instrucción 31`)
    const c18 = porClase.get('721518')
    if (c18 === undefined) p(`   (721518 no admitió ningún proceso en esta ventana)`)
    else {
      const dentro = c18.todos.filter(x => tocaAlguna(x.objeto, PLANTAS_Y_SUBESTACIONES))
      p(`   de ${c18.n} que entran por 721518, hablan de plantas/subestaciones: ${dentro.length}`)
      for (const x of dentro) p(`      · ${x.id} · ${x.objeto.slice(0, 180)}`)
    }

    p(`\n§11 721516 — el split que pide la instrucción 31`)
    const c16 = porClase.get('721516')
    if (c16 === undefined) p(`   (721516 no admitió ningún proceso en esta ventana)`)
    else {
      const dentro = c16.todos.filter(x => tocaAlguna(x.objeto, TELECOM_DE_NEG))
      p(`   de ${c16.n} que entran por 721516, son estaciones base / datacenter /`)
      p(`   infraestructura telecom: ${dentro.length}`)
      for (const x of dentro) p(`      · ${x.id} · ${x.objeto.slice(0, 180)}`)
    }

    // ── §12 El volcado completo, para revisar una por una
    for (const clase of VOLCADO) {
      const c = porClase.get(clase)
      p(`\n§12 VOLCADO COMPLETO · ${clase} · ${nombre(clase)} · ${c?.n ?? 0} procesos`)
      p(`    (la instrucción 31 pide revisarlos uno a uno: la exclusión es por`)
      p(`     código PRINCIPAL y una obra civil mal clasificada se perdería)`)
      for (const x of c?.todos ?? []) p(`    · ${x.id} · ${x.objeto}`)
    }

    if (SALIDA !== null) {
      writeFileSync(SALIDA, lineas.join('\n') + '\n', 'utf8')
      p(`\n(salida escrita en ${SALIDA})`)
    }
  }, 900_000)
})
