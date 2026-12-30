// MARCA LOS DOCUMENTOS DE PRUEBA DE LICITACIONES
// (campos `de_prueba` y `de_prueba_motivo`).
//
// Un documento marcado no aparece en ninguna pestaña ni cuenta en indicadores
// (lo resuelve `seccionDe`). No se borra nada y ningún valor existente cambia.
//
// La marca guarda POR QUÉ se puso (`de_prueba_motivo`):
//   · `duplicado de la consolidación del 9-dic`
//       motivo_descarte = DUPLICADO  Y  sacado el 2026-12-09.
//   · `prueba`
//       cualquier otro de la lista.
//
// SOLO SE MARCA LO QUE ESTÁ EN LA LISTA (`pruebas-a-marcar.txt`, al lado de
// este archivo). Antes se tomaba todo lo que hubiera salido de `detectada`
// antes de un corte, y con eso caía también el trabajo real.
// Cada línea de la lista es:
//   · un número de proceso, escrito igual que en el documento, que tiene que
//     señalar a UN solo documento; o
//   · `id:<documento>`, para los números que comparten varios (un repetido y su
//     original llevan el mismo).
// Lo que no esté en producción se informa y no se toca. Una línea que señale a
// más de un documento detiene --aplicar.
//
// USO:
//   node scripts/sigp/marcar-pruebas.mjs --llave <llave de LECTURA>
//       → inventario (dry-run). No escribe.
//   node scripts/sigp/marcar-pruebas.mjs --llave <llave con escritura> \
//        --aplicar --esperados <N>
//       → vuelve a inventariar y escribe SOLO si siguen siendo N.
//   node scripts/sigp/marcar-pruebas.mjs --llave <llave con escritura> \
//        --revertir <respaldo.json>
//       → quita los dos campos a los documentos del respaldo.
//   --lista <ruta>       otra lista en vez de la que está al lado
//   --emulador           ensayo local, sin llave (127.0.0.1:8080, o el puerto
//                        de FIRESTORE_EMULATOR_HOST)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createSign } from 'node:crypto'

const PROYECTO = 'neg-sst-app'

function arg(nombre) {
  const i = process.argv.indexOf(`--${nombre}`)
  return i === -1 ? null : process.argv[i + 1] ?? null
}
function abortar(mensaje) {
  console.error(`\n  ✗ ${mensaje}\n`)
  process.exit(1)
}

const EMULADOR = process.argv.includes('--emulador')
const APLICAR = process.argv.includes('--aplicar')
const REVERTIR = arg('revertir')
const LISTA = arg('lista') ?? new URL('./pruebas-a-marcar.txt', import.meta.url)
const LLAVE = arg('llave')
const ESPERADOS = arg('esperados') === null ? null : Number(arg('esperados'))

const DIA_CONSOLIDACION = '2026-12-09'
const MOTIVO_DUPLICADO = 'duplicado de la consolidación del 9-dic'
const MOTIVO_PRUEBA = 'prueba'

if (process.argv.includes('--corte')) {
  abortar('--corte ya no existe: se marca solo lo que está en la lista.')
}
if (!LLAVE && !EMULADOR) abortar('Falta --llave <ruta del .json>.')
if (APLICAR && !Number.isInteger(ESPERADOS)) {
  abortar('Para aplicar hay que pasar --esperados <N>, el número que dio el inventario.')
}

async function tokenDeLaLlave(ruta) {
  const llave = JSON.parse(readFileSync(ruta, 'utf8'))
  if (!llave.client_email || !llave.private_key) abortar('El archivo no es una llave de cuenta de servicio.')
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
  const ahora = Math.floor(Date.now() / 1000)
  const base = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: llave.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: ahora, exp: ahora + 3600,
  })}`
  const firma = createSign('RSA-SHA256').update(base).sign(llave.private_key, 'base64url')
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${base}.${firma}`,
    }),
  })
  const j = await r.json()
  if (!r.ok || !j.access_token) abortar(`Google rechazó la llave (HTTP ${r.status}).`)
  return { token: j.access_token, cuenta: llave.client_email }
}

const HOST = EMULADOR
  ? `http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'}`
  : 'https://firestore.googleapis.com'
const BD = `projects/${PROYECTO}/databases/(default)`
const { token, cuenta } = EMULADOR
  ? { token: 'owner', cuenta: '(emulador)' }
  : await tokenDeLaLlave(LLAVE)
const H = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }

async function listar() {
  const docs = []
  let pagina = ''
  do {
    const r = await fetch(
      `${HOST}/v1/${BD}/documents/licitaciones?pageSize=300${pagina ? `&pageToken=${pagina}` : ''}`,
      { headers: H },
    )
    if (!r.ok) abortar(`No se pudo listar (HTTP ${r.status}).`)
    const j = await r.json()
    docs.push(...(j.documents ?? []))
    pagina = j.nextPageToken ?? ''
  } while (pagina)
  return docs
}

async function escribir(writes) {
  // Un solo commit: entran todos o ninguno.
  const r = await fetch(`${HOST}/v1/${BD}/documents:commit`, {
    method: 'POST', headers: H, body: JSON.stringify({ writes }),
  })
  if (!r.ok) abortar(`La escritura falló y no cambió nada (HTTP ${r.status}): ${(await r.text()).slice(0, 300)}`)
}

const texto = v => v?.stringValue ?? ''
const idDe = d => d.name.split('/').pop()

console.log(`\n  ${EMULADOR ? '[EMULADOR] ' : ''}cuenta: ${cuenta}`)

if (REVERTIR) {
  const { ids } = JSON.parse(readFileSync(REVERTIR, 'utf8'))
  // En la máscara y sin valor = se borra el campo.
  await escribir(ids.map(id => ({
    update: { name: `${BD}/documents/licitaciones/${id}`, fields: {} },
    updateMask: { fieldPaths: ['de_prueba', 'de_prueba_motivo'] },
    currentDocument: { exists: true },
  })))
  console.log(`  ✓ marca retirada de ${ids.length} documentos\n`)
  process.exit(0)
}

const entradas = readFileSync(LISTA, 'utf8').split(/\r?\n/)
  .map(l => l.trim()).filter(l => l !== '' && !l.startsWith('#'))
if (entradas.length === 0) abortar('La lista está vacía.')

const todos = await listar()
const yaMarcados = todos.filter(d => d.fields.de_prueba?.booleanValue === true)
const diaBogota = ts => new Date(Date.parse(ts) - 5 * 3_600_000).toISOString().slice(0, 10)
const sacadoEn = f => f.revisado_en?.timestampValue ?? f.creado_en?.timestampValue
const dia = f => (sacadoEn(f) === undefined ? '(sin fecha)' : diaBogota(sacadoEn(f)))

const elegidos = new Map()
const noEstan = []
const ambiguas = []
for (const entrada of entradas) {
  const encontrados = todos.filter(d => (entrada.startsWith('id:')
    ? idDe(d) === entrada.slice(3).trim()
    : texto(d.fields.numero_proceso).trim() === entrada))
  if (encontrados.length === 0) noEstan.push(entrada)
  else if (encontrados.length > 1) ambiguas.push({ entrada, ids: encontrados.map(idDe) })
  else elegidos.set(idDe(encontrados[0]), encontrados[0])
}
const migrados = [...elegidos.values()].filter(d => d.fields.migrado?.booleanValue === true)
const candidatos = [...elegidos.values()].filter(d => d.fields.migrado?.booleanValue !== true
  && d.fields.de_prueba?.booleanValue !== true)

function motivoDe(f) {
  const duplicado = texto(f.motivo_descarte) === 'DUPLICADO'
  const delDia = sacadoEn(f) !== undefined && diaBogota(sacadoEn(f)) === DIA_CONSOLIDACION
  return duplicado && delDia ? MOTIVO_DUPLICADO : MOTIVO_PRUEBA
}

console.log(`  licitaciones: ${todos.length} · ya marcadas: ${yaMarcados.length} · en la lista: ${entradas.length}`)
console.log(`  CANDIDATOS: ${candidatos.length}\n`)
const reparto = {}
const porMotivo = {}
for (const d of candidatos) {
  const f = d.fields
  const clave = `${texto(f.estado)}${texto(f.motivo_descarte) ? ` / ${texto(f.motivo_descarte)}` : ''}`
  reparto[clave] = (reparto[clave] ?? 0) + 1
  const motivo = motivoDe(f)
  porMotivo[motivo] = (porMotivo[motivo] ?? 0) + 1
  console.log(`  ${idDe(d)} · ${clave} · sacado ${dia(f)}`
    + ` · ${texto(f.numero_proceso)} · motivo: ${motivo}`)
}
console.log('\n  Reparto:', JSON.stringify(reparto))
console.log('  Reparto por motivo:', JSON.stringify(porMotivo))
if (noEstan.length > 0) console.log(`\n  En la lista y no en la base (no se tocan): ${noEstan.join(' · ')}`)
if (migrados.length > 0) {
  console.log(`  ⚠ ${migrados.length} son del registro migrado (no se tocan): ${migrados.map(idDe).join(', ')}`)
}
for (const a of ambiguas) {
  console.log(`  ⚠ «${a.entrada}» señala a ${a.ids.length}: ponga el que sea como id: → ${a.ids.join(' · ')}`)
}

if (!APLICAR) {
  console.log('\n  DRY-RUN: no se escribió nada.\n')
  process.exit(0)
}
if (candidatos.length !== ESPERADOS) {
  abortar(`Hay ${candidatos.length} candidatos y se esperaban ${ESPERADOS}. No se escribió nada.`)
}
if (candidatos.length === 0) abortar('No hay nada que marcar.')
if (ambiguas.length > 0) {
  abortar(`Hay ${ambiguas.length} líneas de la lista que señalan a varios. No se escribió nada.`)
}

mkdirSync('_respaldos', { recursive: true })
const respaldo = `_respaldos/marca-pruebas-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
writeFileSync(respaldo, JSON.stringify({
  fecha: new Date().toISOString(),
  ids: candidatos.map(idDe),
  motivos: Object.fromEntries(candidatos.map(d => [idDe(d), motivoDe(d.fields)])),
}, null, 2))
console.log(`\n  respaldo: ${respaldo}`)

await escribir(candidatos.map(d => ({
  update: {
    name: d.name,
    fields: { de_prueba: { booleanValue: true }, de_prueba_motivo: { stringValue: motivoDe(d.fields) } },
  },
  updateMask: { fieldPaths: ['de_prueba', 'de_prueba_motivo'] },
  // Si alguien tocó el documento desde que se listó, no se escribe ninguno.
  currentDocument: { updateTime: d.updateTime },
})))
console.log(`  ✓ marcados ${candidatos.length}\n`)
