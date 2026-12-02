// CENSO DE IDENTIDAD DEL RADAR — solo lectura. No escribe nada, nunca.
//
// ── QUÉ CONTESTA ────────────────────────────────────────────────────────────
// Una sola pregunta, con el número y la fecha al lado: ¿cuántos documentos de
// `licitaciones` son en realidad LA MISMA licitación?
//
// La respuesta se calcula agrupando por `radar.portafolio` — el identificador
// de PROCESO del conjunto abierto (`id_del_portafolio`). El doc id del radar
// sale de `id_del_proceso`, que NO es el proceso: es la FASE.
//
// ── OJO: LA FUSIÓN YA EXISTE DESDE EL 14-NOV-2026 ───────────────────────────
// `resolverDestinoPorPortafolio` (radarCorrida.ts, acto 3a, PR #276) enruta las
// fases de un mismo portafolio AL MISMO documento, así que el radar ya NO crea
// un documento por fase. Dos consecuencias para leer la salida de este script:
//
//  · Un grupo duplicado es, con alta probabilidad, RESIDUO anterior a esa
//    fecha. La fusión conserva por diseño los documentos que ya existen (la
//    primera vía es "si el doc id propio ya existe, se usa ese"), así que lo
//    que nació separado sigue separado hasta que alguien lo una.
//  · Un documento SIN `radar.portafolio` también es anterior al 14-nov: el
//    campo entró entonces. En el ORIGEN no hay filas sin portafolio — medido
//    el 2-dic-2026: 0 nulos y 0 vacíos en 9.105.313 filas, 100 % con prefijo
//    `CO1.BDOS.`. (El "9,1 % sin portafolio" que menciona un comentario de
//    radarCorrida.ts es otra cosa: el complemento de una medición de fases que
//    cruzan, no la proporción de filas sin el campo.)
//
// Magnitud de lo que la fusión evita, medida sobre el conjunto abierto el
// 2-dic-2026 en el universo del radar (Bogotá + Cundinamarca, las 4 modalidades
// de ingesta, histórico completo, sin filtros de fecha): 203.662 filas
// corresponden a 150.329 portafolios — 53.333 documentos de sobra, el 26,2 %
// de 203.662, si el id de fase se usara sin fusión.
//
// Este script mide cuánto de eso quedó en el pozo REAL, que es lo que decide el
// acto 3b. La predicción falsable es que cada grupo duplicado sea una cadena de
// fases: mismo portafolio, mismo número de proceso salvo los sufijos de fase,
// `id_secop` distintos. Si aparece un grupo que NO encaje en eso —o si dentro
// de un grupo se mezclan los prefijos `hist_` y `secop_`, que son dos espacios
// de identificadores que la fusión NO cruza— la causa es otra y hay que mirarla
// antes de tocar nada.
//
// ── POR QUÉ ES UN SCRIPT Y NO UN TEST ──────────────────────────────────────
// El pozo cambia todos los días: un test con un número adentro se rompe solo.
// Lo que no puede pasar es que el número no se pueda volver a calcular — por
// eso imprime la FECHA junto a la cifra, y por eso vive versionado acá.
//
// ── CÓMO SE CORRE ───────────────────────────────────────────────────────────
//   node scripts/sigp/censo-identidad-radar.mjs --llave <ruta de la llave de LECTURA>
//   node scripts/sigp/censo-identidad-radar.mjs --emulador      (ensayo local)
//
// La llave va como ARCHIVO con --llave. No se exporta a
// GOOGLE_APPLICATION_CREDENTIALS: esa variable hace abortar a los actos de
// escritura, y una lectura no tiene por qué dejar puesta una trampa para el
// siguiente que corra algo en la misma consola.
//
// Sin dependencias y sin importar nada del árbol, igual que
// `verifica-marca-radar.mjs`: lo corre una persona, y cada pieza que haya que
// instalar antes es una forma de fallar.
import { readFileSync } from 'node:fs'
import { createSign } from 'node:crypto'

const COL = 'licitaciones'
const PROYECTO = 'neg-sst-app'

// ── Argumentos ──────────────────────────────────────────────────────────────

function arg(nombre) {
  const i = process.argv.indexOf(`--${nombre}`)
  return i === -1 ? null : process.argv[i + 1] ?? null
}
const EMULADOR = process.argv.includes('--emulador')
const LLAVE = arg('llave')

function abortar(mensaje) {
  console.error(`\n  ✗ ${mensaje}\n`)
  process.exit(1)
}

if (!LLAVE && !EMULADOR) {
  abortar(
    'Falta la llave de LECTURA. Pásela con --llave <ruta del .json>. '
    + 'A propósito NO se lee de GOOGLE_APPLICATION_CREDENTIALS.',
  )
}

// ── Token de acceso a partir de la llave ────────────────────────────────────

function b64url(s) {
  return Buffer.from(s).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function tokenDeLaLlave(ruta) {
  let llave
  try {
    llave = JSON.parse(readFileSync(ruta, 'utf8'))
  } catch (e) {
    abortar(`No se pudo leer la llave en "${ruta}": ${e.message}`)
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
  const j = await r.json()
  if (!r.ok || !j.access_token) {
    abortar(`Google rechazó la llave (HTTP ${r.status}): ${JSON.stringify(j).slice(0, 300)}`)
  }
  return { token: j.access_token, cuenta: llave.client_email }
}

// ── Lectura de la colección completa, paginada ──────────────────────────────

const BASE = EMULADOR ? 'http://127.0.0.1:8080' : 'https://firestore.googleapis.com'
const RAIZ = `${BASE}/v1/projects/${PROYECTO}/databases/(default)/documents`

const { token, cuenta } = EMULADOR
  ? { token: 'owner', cuenta: '(emulador local — ninguna llave)' }
  : await tokenDeLaLlave(LLAVE)

// Lee un campo de la representación REST de Firestore. Devuelve `null` tanto
// para nullValue como para campo ausente: para este censo los dos son "no hay
// dato", y la diferencia se cuenta aparte más abajo.
function txt(campos, nombre) {
  const v = campos?.[nombre]
  if (!v || 'nullValue' in v) return null
  return v.stringValue ?? null
}
function mapa(campos, nombre) {
  const v = campos?.[nombre]
  if (!v || 'nullValue' in v) return null
  return v.mapValue?.fields ?? null
}
function lista(campos, nombre) {
  const v = campos?.[nombre]
  if (!v || 'nullValue' in v) return []
  return (v.arrayValue?.values ?? []).map((x) => x.stringValue ?? '')
}

const docs = []
let pageToken = null
let paginas = 0
do {
  const u = new URL(`${RAIZ}/${COL}`)
  u.searchParams.set('pageSize', '300')
  if (pageToken) u.searchParams.set('pageToken', pageToken)
  const r = await fetch(u, { headers: { Authorization: `Bearer ${token}` } })
  if (!r.ok) {
    abortar(`No se pudo listar ${COL} (HTTP ${r.status}): ${(await r.text()).slice(0, 300)}`)
  }
  const j = await r.json()
  for (const d of j.documents ?? []) {
    const f = d.fields ?? {}
    const radar = mapa(f, 'radar')
    docs.push({
      doc_id: d.name.split('/').pop(),
      consecutivo: txt(f, 'consecutivo'),
      numero_proceso: txt(f, 'numero_proceso'),
      id_secop: txt(f, 'id_secop'),
      origen: txt(f, 'origen'),
      estado: txt(f, 'estado'),
      revisado_por: txt(f, 'revisado_por'),
      entidad: txt(mapa(f, 'entidad') ?? {}, 'nombre'),
      portafolio: radar ? txt(radar, 'portafolio') : null,
      fase: radar ? txt(radar, 'fase') : null,
      fases_previas: radar ? lista(radar, 'fases_previas') : [],
      tiene_radar: radar !== null,
    })
  }
  pageToken = j.nextPageToken ?? null
  paginas += 1
} while (pageToken)

// ── Conteos ─────────────────────────────────────────────────────────────────

const HOY = new Date().toISOString().slice(0, 10)
const total = docs.length

// Los NULOS se cuentan explícitos y se separan por causa, porque significan
// cosas distintas: un documento sin bloque `radar` entró por el canal
// histórico (import manual) y nunca tuvo portafolio; uno CON bloque radar pero
// sin portafolio es una fila del conjunto abierto anterior al campo, y esa sí
// es deuda del radar.
const sinRadar = docs.filter((d) => !d.tiene_radar)
const radarSinPortafolio = docs.filter((d) => d.tiene_radar && d.portafolio === null)
const conPortafolio = docs.filter((d) => d.portafolio !== null)

const prefijos = {}
for (const d of docs) {
  const p = d.doc_id.split('_')[0]
  prefijos[p] = (prefijos[p] ?? 0) + 1
}

const grupos = new Map()
for (const d of conPortafolio) {
  const g = grupos.get(d.portafolio) ?? []
  g.push(d)
  grupos.set(d.portafolio, g)
}
const duplicados = [...grupos.entries()].filter(([, g]) => g.length > 1)
const docsEnDuplicados = duplicados.reduce((a, [, g]) => a + g.length, 0)
const sobrantes = docsEnDuplicados - duplicados.length

function pct(n, d) {
  return d === 0 ? 'n/d' : `${((n / d) * 100).toFixed(1).replace('.', ',')} %`
}

console.log('')
console.log(`  CENSO DE IDENTIDAD DEL RADAR — ${HOY}   (solo lectura)`)
console.log('  ' + '─'.repeat(68))
console.log(`  colección    ${COL}${EMULADOR ? '   [EMULADOR LOCAL]' : ''}`)
console.log(`  leído por    ${cuenta}`)
console.log(`  páginas      ${paginas}`)
console.log('')
console.log(`  DOCUMENTOS                                 ${total}`)
console.log(`    con portafolio                           ${conPortafolio.length}  (${pct(conPortafolio.length, total)} de ${total})`)
console.log(`    con bloque radar pero SIN portafolio     ${radarSinPortafolio.length}  (${pct(radarSinPortafolio.length, total)} de ${total})`)
console.log(`    sin bloque radar (canal histórico)       ${sinRadar.length}  (${pct(sinRadar.length, total)} de ${total})`)
console.log('')
console.log('  PREFIJOS DE DOC ID   (dos espacios de identificadores que no se cruzan)')
for (const [p, n] of Object.entries(prefijos).sort((a, b) => b[1] - a[1])) {
  console.log(`    ${p.padEnd(38)} ${n}`)
}
console.log('')
console.log(`  AGRUPADO POR PORTAFOLIO   (denominador: ${conPortafolio.length} docs con portafolio)`)
console.log(`    licitaciones reales                      ${grupos.size}`)
console.log(`    grupos con más de un documento           ${duplicados.length}`)
console.log(`    documentos dentro de esos grupos         ${docsEnDuplicados}`)
console.log(`    DOCUMENTOS DE SOBRA                      ${sobrantes}  (${pct(sobrantes, conPortafolio.length)} de ${conPortafolio.length})`)
console.log('')

if (duplicados.length === 0) {
  console.log('  No hay grupos duplicados hoy. El número es de hoy, no una propiedad del pozo.')
  console.log('')
} else {
  console.log('  LOS GRUPOS, UNO POR UNO')
  console.log('  La predicción falsable: cada grupo es una CADENA DE FASES — mismo')
  console.log('  portafolio, mismo número salvo los sufijos de fase, id_secop distintos.')
  console.log('  Un grupo marcado [!] no encaja en eso y hay que mirarlo aparte.')
  console.log('')
  // Un número de proceso sin los sufijos de fase. No se replica acá la lista de
  // fases de `secopMapeo.ts`: alcanza con cortar en el primer paréntesis,
  // porque lo único que cuelga del número en el origen son esos sufijos. Si
  // algún día cuelga otra cosa, el grupo sale marcado y alguien lo mira.
  const raiz = (s) => (s ?? '').split('(')[0].trim().toUpperCase()
  for (const [portafolio, g] of duplicados.sort((a, b) => b[1].length - a[1].length)) {
    const raices = new Set(g.map((d) => raiz(d.numero_proceso)))
    const secops = new Set(g.map((d) => d.id_secop))
    const entidades = new Set(g.map((d) => d.entidad))
    const esCadena = raices.size === 1 && secops.size === g.length && entidades.size === 1
    console.log(`  ${esCadena ? '   ' : '[!]'} ${portafolio}   ${g.length} documentos`)
    console.log(`        entidad   ${[...entidades].join(' | ')}`)
    for (const d of g) {
      const humano = [
        d.estado ? `estado=${d.estado}` : null,
        d.revisado_por ? `revisado_por=${d.revisado_por}` : null,
      ].filter(Boolean).join(' ')
      console.log(`        · ${d.doc_id}`)
      console.log(`            ${d.consecutivo ?? '(sin consecutivo)'}  ${d.id_secop ?? '(sin id_secop)'}  fase=${d.fase ?? '—'}`)
      console.log(`            ${d.numero_proceso ?? '(sin número)'}`)
      if (humano) console.log(`            ${humano}`)
    }
    if (!esCadena) {
      console.log(`        [!] raíces=${raices.size} id_secop distintos=${secops.size}/${g.length} entidades=${entidades.size}`)
    }
    console.log('')
  }
  const noCadena = duplicados.filter(([, g]) => {
    const raices = new Set(g.map((d) => raiz(d.numero_proceso)))
    const secops = new Set(g.map((d) => d.id_secop))
    const entidades = new Set(g.map((d) => d.entidad))
    return !(raices.size === 1 && secops.size === g.length && entidades.size === 1)
  }).length
  console.log('  ' + '─'.repeat(68))
  console.log(`  PREDICCIÓN: ${duplicados.length - noCadena} de ${duplicados.length} grupos son cadenas de fases.`)
  if (noCadena > 0) {
    console.log(`  ⚠ ${noCadena} NO encajan. La causa de esos es otra — revísela antes de migrar.`)
  }
  console.log('')
  console.log('  ESTADO HUMANO EN JUEGO   (lo que una migración de ids tiene que arrastrar)')
  const conEstadoHumano = duplicados
    .flatMap(([, g]) => g)
    .filter((d) => d.revisado_por !== null || (d.estado !== null && d.estado !== 'en_evaluacion'))
  console.log(`    documentos duplicados con estado puesto por una persona: ${conEstadoHumano.length}`)
  for (const d of conEstadoHumano) {
    console.log(`      · ${d.doc_id}  estado=${d.estado ?? '—'}  revisado_por=${d.revisado_por ?? '—'}`)
  }
  console.log('')
}
