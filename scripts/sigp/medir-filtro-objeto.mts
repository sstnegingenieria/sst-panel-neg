// MEDICIÓN DEL FILTRO POR OBJETO CONTRA EL RADAR VIVO — solo lectura.
// No escribe nada, nunca. No recibe `--apply` ni lo tiene.
//
// ── QUÉ CONTESTA ────────────────────────────────────────────────────────────
// Cuántos de los documentos VIVOS de `licitaciones` saldrían si el filtro por
// objeto se aplicara hoy, desglosado por familia, y CUÁLES — con su objeto a la
// vista, para poder discutir la lista en vez de discutir el número.
//
// La pregunta importa porque el filtro decide NACIMIENTOS, no vidas: lo que ya
// está en la bandeja no se toca (regla «no recalcules documentos existentes»).
// Así que esta medición no propone borrar nada. Dice qué tan ancha quedó la
// red, y sobre todo cuánto se lleva por delante: el número que hay que mirar es
// `con_texto_coincidente` —descartes que el léxico SÍ reconocía— y la lista de
// «por verificar», que son los que el filtro admite no saber decidir.
//
// ── POR QUÉ `vite-node` Y NO UN SCRIPT PELADO ───────────────────────────────
// Los censos de esta carpeta no importan nada del árbol a propósito: los corre
// una persona y cada pieza por instalar es una forma de fallar. Éste rompe esa
// regla por una razón más fuerte: tiene que medir EL FILTRO DE VERDAD. Una
// copia de las catorce familias dentro del script mediría una segunda
// implementación que nada obliga a coincidir con la primera — exactamente la
// deriva que el filtro único vino a eliminar.
//
// ── CÓMO SE CORRE ───────────────────────────────────────────────────────────
//   npx vite-node scripts/sigp/medir-filtro-objeto.mts -- --llave <ruta llave de LECTURA>
//   npx vite-node scripts/sigp/medir-filtro-objeto.mts -- --emulador
//
// Con `--detalle <carpeta>` escribe además, en esa carpeta, las dos tablas
// completas en Markdown: excluidos + por verificar, y los casos mixtos (obra de
// vías/acueducto/alcantarillado que también nombra una edificación). Sin la
// bandera, la salida es la de siempre.
//
// La llave va como ARCHIVO con --llave. NO se exporta a
// GOOGLE_APPLICATION_CREDENTIALS: esa variable hace abortar a los actos de
// escritura, y una lectura no tiene por qué dejarle una trampa puesta al
// siguiente que corra algo en la misma consola.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createSign } from 'node:crypto'
import { leerObjeto, FAMILIAS_AJENAS, ANCLAS_NEG, CONECTORES_SUBORDINANTES } from '../../src/utils/sigp/filtroObjeto'
import { normalizarObjeto } from '../../src/types/sigp/vocabularioNeg'

const COL = 'licitaciones'
const PROYECTO = 'neg-sst-app'
const MAX_EJEMPLOS_POR_FAMILIA = 6

function arg(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`)
  return i === -1 ? null : process.argv[i + 1] ?? null
}
const EMULADOR = process.argv.includes('--emulador')
const LLAVE = arg('llave')
const DETALLE = arg('detalle')

function abortar(mensaje: string): never {
  console.error(`\n  ✗ ${mensaje}\n`)
  process.exit(1)
}

if (!LLAVE && !EMULADOR) {
  abortar('Falta la llave de LECTURA. Pásela con --llave <ruta del .json>. '
    + 'A propósito NO se lee de GOOGLE_APPLICATION_CREDENTIALS.')
}

function b64url(s: string): string {
  return Buffer.from(s).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function tokenDeLaLlave(ruta: string): Promise<{ token: string, cuenta: string }> {
  let llave: { client_email?: string, private_key?: string }
  try {
    llave = JSON.parse(readFileSync(ruta, 'utf8'))
  } catch (e) {
    abortar(`No se pudo leer la llave en "${ruta}": ${(e as Error).message}`)
  }
  if (!llave.client_email || !llave.private_key) {
    abortar(`El archivo "${ruta}" no parece una llave de cuenta de servicio.`)
  }
  const ahora = Math.floor(Date.now() / 1000)
  const cabecera = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const cuerpo = b64url(JSON.stringify({
    iss: llave.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: ahora,
    exp: ahora + 3600,
  }))
  const firma = createSign('RSA-SHA256')
    .update(`${cabecera}.${cuerpo}`)
    .sign(llave.private_key, 'base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${cabecera}.${cuerpo}.${firma}`,
    }),
  })
  const j = await r.json() as { access_token?: string }
  if (!r.ok || !j.access_token) {
    abortar(`Google rechazó la llave (HTTP ${r.status}): ${JSON.stringify(j).slice(0, 300)}`)
  }
  return { token: j.access_token, cuenta: llave.client_email }
}

const BASE = EMULADOR ? 'http://127.0.0.1:8080' : 'https://firestore.googleapis.com'
const RAIZ = `${BASE}/v1/projects/${PROYECTO}/databases/(default)/documents`

const { token, cuenta } = EMULADOR
  ? { token: 'owner', cuenta: '(emulador local — ninguna llave)' }
  : await tokenDeLaLlave(LLAVE!)

type Campos = Record<string, Record<string, unknown>> | undefined

function txt(campos: Campos, nombre: string): string | null {
  const v = campos?.[nombre]
  if (!v || 'nullValue' in v) return null
  return (v.stringValue as string) ?? null
}
function bool(campos: Campos, nombre: string): boolean | null {
  const v = campos?.[nombre]
  if (!v || 'nullValue' in v) return null
  return (v.booleanValue as boolean) ?? null
}
function num(campos: Campos, nombre: string): number | null {
  const v = campos?.[nombre]
  const crudo = v?.integerValue ?? v?.doubleValue
  return crudo === undefined ? null : Number(crudo)
}
/** Timestamp → `AAAA-MM-DD HH:MM` en hora de Colombia. */
function fecha(campos: Campos, nombre: string): string | null {
  const v = campos?.[nombre]?.timestampValue as string | undefined
  if (!v) return null
  return new Date(v).toLocaleString('sv-SE', { timeZone: 'America/Bogota' }).slice(0, 16)
}
function mapa(campos: Campos, nombre: string): Campos {
  const v = campos?.[nombre]
  if (!v || 'nullValue' in v) return undefined
  return (v.mapValue as { fields?: Campos })?.fields
}

const docs: { id: string, campos: Campos }[] = []
let pageToken: string | null = null
do {
  const u = new URL(`${RAIZ}/${COL}`)
  u.searchParams.set('pageSize', '300')
  if (pageToken) u.searchParams.set('pageToken', pageToken)
  const r = await fetch(u, { headers: { Authorization: `Bearer ${token}` } })
  if (!r.ok) {
    abortar(`No se pudo listar ${COL} (HTTP ${r.status}): ${(await r.text()).slice(0, 300)}`)
  }
  const j = await r.json() as {
    documents?: { name: string, fields?: Campos }[]
    nextPageToken?: string
  }
  for (const d of j.documents ?? []) {
    docs.push({ id: d.name.split('/').pop()!, campos: d.fields })
  }
  pageToken = j.nextPageToken ?? null
} while (pageToken)

// ── El universo: los VIVOS ──────────────────────────────────────────────────
// `activa` es la bandera de vida del modelo. Un doc sin el campo se cuenta
// como vivo: el valor ausente nunca se trata como "ya estaba muerto" —
// descartar por un dato que falta es justo el error que el centinela de
// departamento vacío enseñó.
const vivos = docs.filter(d => bool(d.campos, 'activa') !== false)

type Fila = {
  id: string
  consecutivo: string
  entidad: string
  objeto: string
  estado: string
  de_prueba: boolean
  veredicto: string
  familia: string | null
  motivo: string | null
  es_interventoria: boolean
  senal_radar: string | null
  presupuesto: number | null
  cierre: string | null
}

const filas: Fila[] = vivos.map((d) => {
  const objeto = txt(d.campos, 'objeto') ?? ''
  const l = leerObjeto(objeto)
  return {
    id: d.id,
    consecutivo: txt(d.campos, 'numero_proceso') ?? '(sin número)',
    entidad: txt(mapa(d.campos, 'entidad'), 'nombre') || '(sin entidad)',
    objeto,
    estado: txt(d.campos, 'estado') ?? '(sin estado)',
    de_prueba: bool(d.campos, 'de_prueba') === true,
    veredicto: l.veredicto,
    familia: l.familia,
    motivo: l.motivo,
    es_interventoria: l.es_interventoria,
    senal_radar: txt(mapa(d.campos, 'radar'), 'senal'),
    presupuesto: num(d.campos, 'presupuesto_oficial'),
    cierre: fecha(mapa(d.campos, 'cronograma'), 'cierre'),
  }
})

const fuera = filas.filter(f => f.veredicto === 'fuera_por_objeto')
const porVerificar = filas.filter(f => f.veredicto === 'por_verificar')
const interventorias = filas.filter(f => f.es_interventoria)
const pct = (n: number) => filas.length === 0 ? '0,0' : (n * 100 / filas.length).toFixed(1).replace('.', ',')

console.log(`\n  CUENTA: ${cuenta}`)
console.log(`  FECHA:  ${new Date().toISOString()}`)
console.log(`\n  Documentos en ${COL}: ${docs.length} · VIVOS: ${filas.length}`)
console.log(`  (de los vivos, ${filas.filter(f => f.de_prueba).length} marcados de_prueba)`)

console.log(`\n  ── QUÉ HARÍA EL FILTRO CON LOS VIVOS ──`)
console.log(`  adentro ............. ${filas.length - fuera.length - porVerificar.length}`)
console.log(`  fuera por objeto .... ${fuera.length}  (${pct(fuera.length)} %)`)
console.log(`  por verificar ....... ${porVerificar.length}  (${pct(porVerificar.length)} %)`)
console.log(`  interventorías ...... ${interventorias.length}  (etiqueta, NO excluye)`)

console.log(`\n  ── FUERA, POR FAMILIA ──`)
for (const fam of FAMILIAS_AJENAS) {
  const delFam = fuera.filter(f => f.familia === fam.clave)
  if (delFam.length === 0) {
    console.log(`  ${fam.nombre.padEnd(24)} 0`)
    continue
  }
  console.log(`  ${fam.nombre.padEnd(24)} ${delFam.length}`)
  for (const f of delFam.slice(0, MAX_EJEMPLOS_POR_FAMILIA)) {
    console.log(`      · [${f.consecutivo}] ${f.objeto.slice(0, 110)}`)
  }
  if (delFam.length > MAX_EJEMPLOS_POR_FAMILIA) {
    console.log(`      … y ${delFam.length - MAX_EJEMPLOS_POR_FAMILIA} más`)
  }
}

// EL NÚMERO QUE DECIDE si la lista se pasó de ancha: descartes que el radar
// había traído por una señal de CÓDIGO (no de texto). Ahí el objeto le estaría
// ganando a un dato estructurado declarado por la entidad, que es el caso que
// hay que mirar uno por uno antes de dar nada por bueno.
const porCodigo = fuera.filter(f =>
  f.senal_radar === 'codigo_en_familia'
  || f.senal_radar === 'codigo_en_clase_con_texto'
  || f.senal_radar === 'codigo_en_clase_sin_texto')
console.log(`\n  ── EL COSTO: fuera por objeto que el radar trajo POR CÓDIGO ──`)
console.log(`  ${porCodigo.length} de ${fuera.length}`)
for (const f of porCodigo) {
  console.log(`      · [${f.consecutivo}] (${f.senal_radar}) ${f.objeto.slice(0, 110)}`)
}

console.log(`\n  ── POR VERIFICAR, UNO POR UNO ──`)
for (const f of porVerificar) {
  console.log(`      · [${f.consecutivo}] ${f.motivo}`)
  console.log(`         ${f.objeto.slice(0, 140) || '(objeto vacío)'}`)
}

console.log(`\n  ── INTERVENTORÍAS VIVAS ──`)
for (const f of interventorias) {
  console.log(`      · [${f.consecutivo}] ${f.objeto.slice(0, 110)}`)
}
console.log('')

// ── DETALLE COMPLETO (solo con --detalle) ───────────────────────────────────
if (DETALLE) {
  const celda = (t: string) => t.replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim()
  const pesos = (n: number | null) =>
    n === null ? 'sin dato' : n <= 0 ? `$ ${n} (sin valor)` : `$ ${n.toLocaleString('es-CO')}`
  const presentes = (norm: string, frases: readonly string[]) =>
    frases.filter(f => ` ${norm} `.includes(` ${f} `))
  const orden = (a: Fila, b: Fila) =>
    (a.familia ?? '').localeCompare(b.familia ?? '') || a.consecutivo.localeCompare(b.consecutivo)

  const tabla = [
    '| # | Número de proceso | Entidad | Objeto | Valor | Cierre | Veredicto | Familia | Motivo | Señal del radar |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...[...[...fuera].sort(orden), ...[...porVerificar].sort(orden)].map((f, i) =>
      `| ${i + 1} | ${celda(f.consecutivo)} | ${celda(f.entidad)} | ${celda(f.objeto)} | ${pesos(f.presupuesto)} `
      + `| ${f.cierre ?? 'sin fecha'} | ${f.veredicto} | ${f.familia ?? '—'} | ${f.motivo} | ${f.senal_radar ?? '—'} |`),
  ]
  writeFileSync(join(DETALLE, 'vivos.json'), JSON.stringify(filas, null, 1))
  writeFileSync(join(DETALLE, 'excluidos-y-por-verificar.md'), tabla.join('\n') + '\n')

  // Criterio de «mixto»: término de obra civil Y ancla de edificación.
  // `INFRAESTRUCTURA VIAL` se retira antes de buscar el ancla INFRAESTRUCTURA:
  // es término de la familia «vías» y se emparejaría consigo mismo.
  const obra = FAMILIAS_AJENAS.filter(f => ['vias', 'acueducto', 'alcantarillado'].includes(f.clave))
  const ANCLAS_MIXTO = ['SEDE', 'SEDES', 'EDIFICIO', 'EDIFICIOS', 'EDIFICACION', 'EDIFICACIONES',
    'INSTALACION', 'INSTALACIONES', 'INFRAESTRUCTURA']
  const mixtos = filas.flatMap((f) => {
    const norm = normalizarObjeto(f.objeto)
    const terminos = obra.flatMap(o => presentes(norm, o.terminos).map(t => `${t} (${o.clave})`))
    const anclas = presentes(` ${norm} `.split(' INFRAESTRUCTURA VIAL ').join(' | ').trim(), ANCLAS_MIXTO)
    if (terminos.length === 0 || anclas.length === 0) return []
    return [{
      f, terminos, anclas,
      anclasFiltro: presentes(norm, ANCLAS_NEG),
      conectores: presentes(norm, CONECTORES_SUBORDINANTES),
    }]
  }).sort((a, b) => a.f.veredicto.localeCompare(b.f.veredicto) || orden(a.f, b.f))

  const tablaMixtos = [
    '| # | Número de proceso | Entidad | Objeto | Valor | Cierre | Términos de obra civil | Anclas buscadas | Anclas que ve el filtro | Conectores | Veredicto | Motivo |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...mixtos.map(({ f, terminos, anclas, anclasFiltro, conectores }, i) =>
      `| ${i + 1} | ${celda(f.consecutivo)} | ${celda(f.entidad)} | ${celda(f.objeto)} | ${pesos(f.presupuesto)} `
      + `| ${f.cierre ?? 'sin fecha'} | ${terminos.join(', ')} | ${anclas.join(', ')} | ${anclasFiltro.join(', ') || '—'} `
      + `| ${conectores.join(', ') || '—'} | ${f.veredicto}${f.es_interventoria ? ' (interventoría)' : ''} `
      + `| ${f.motivo ?? (f.es_interventoria ? 'interventoría: nunca se excluye' : '— (entra sin motivo)')} |`),
  ]
  writeFileSync(join(DETALLE, 'casos-mixtos.md'), tablaMixtos.join('\n') + '\n')
  console.log(`  DETALLE en ${DETALLE}: ${fuera.length + porVerificar.length} excluidos/por verificar · ${mixtos.length} mixtos\n`)
}
