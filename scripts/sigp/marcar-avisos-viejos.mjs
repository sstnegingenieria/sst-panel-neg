// MARCA COMO LEÍDOS LOS AVISOS DE PLAZOS ACUMULADOS.
//
// Solo toca `notificaciones` de tipo `licitacion_cierre` sin leer, y solo el
// campo `leido`. No escribe `leido_en`: esa hora mide cuánto tarda la gente en
// leer, y nadie los leyó. Los avisos de SST y los demás tipos no se tocan.
//
// USO:
//   node scripts/sigp/marcar-avisos-viejos.mjs --llave <llave de LECTURA>
//       → inventario (dry-run). No escribe.
//   node scripts/sigp/marcar-avisos-viejos.mjs --llave <llave con escritura> \
//        --aplicar --esperados <N>
//       → vuelve a inventariar y escribe SOLO si siguen siendo N.
//   node scripts/sigp/marcar-avisos-viejos.mjs --llave <llave con escritura> \
//        --revertir <respaldo.json>
//       → devuelve a sin leer los del respaldo.
//   --emulador           ensayo local, sin llave (127.0.0.1:8080, o el puerto
//                        de FIRESTORE_EMULATOR_HOST)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createSign } from 'node:crypto'

const PROYECTO = 'neg-sst-app'
const TIPO = 'licitacion_cierre'
/** Un commit admite 500 escrituras; se deja margen. */
const LOTE = 400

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
const LLAVE = arg('llave')
const ESPERADOS = arg('esperados') === null ? null : Number(arg('esperados'))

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

/** Todos los avisos de plazos, con solo lo que hace falta: sin textos. */
async function deplazos() {
  const r = await fetch(`${HOST}/v1/${BD}/documents:runQuery`, {
    method: 'POST', headers: H,
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'notificaciones' }],
        select: { fields: [{ fieldPath: 'user_id' }, { fieldPath: 'leido' }, { fieldPath: 'leido_en' }] },
        where: { fieldFilter: { field: { fieldPath: 'tipo' }, op: 'EQUAL', value: { stringValue: TIPO } } },
      },
    }),
  })
  if (!r.ok) abortar(`No se pudo consultar (HTTP ${r.status}).`)
  return (await r.json()).filter(x => x.document).map(x => x.document)
}

async function escribir(writes) {
  for (let i = 0; i < writes.length; i += LOTE) {
    const r = await fetch(`${HOST}/v1/${BD}/documents:commit`, {
      method: 'POST', headers: H, body: JSON.stringify({ writes: writes.slice(i, i + LOTE) }),
    })
    if (!r.ok) {
      abortar(`Falló el lote que empieza en ${i} (HTTP ${r.status}). Los anteriores SÍ quedaron: `
        + 'el respaldo los cubre.')
    }
  }
}

const idDe = d => d.name.split('/').pop()
const sinLeer = d => d.fields?.leido?.booleanValue !== true

console.log(`\n  ${EMULADOR ? '[EMULADOR] ' : ''}cuenta: ${cuenta}`)
const todos = await deplazos()

if (REVERTIR) {
  const { docs } = JSON.parse(readFileSync(REVERTIR, 'utf8'))
  const actual = new Map(todos.map(d => [idDe(d), d]))
  // Solo los que siguen como quedaron: leídos y sin hora de lectura.
  const volver = docs.filter(({ id }) => {
    const d = actual.get(id)
    return d !== undefined && !sinLeer(d) && d.fields.leido_en === undefined
  })
  await escribir(volver.map(({ id, antes }) => ({
    update: {
      name: `${BD}/documents/notificaciones/${id}`,
      // En la máscara y sin valor = se borra el campo.
      fields: antes === null ? {} : { leido: { booleanValue: antes } },
    },
    updateMask: { fieldPaths: ['leido'] },
    currentDocument: { updateTime: actual.get(id).updateTime },
  })))
  console.log(`  ✓ devueltos a sin leer: ${volver.length} de ${docs.length}\n`)
  process.exit(0)
}

const candidatos = todos.filter(sinLeer)
const porPersona = {}
for (const d of candidatos) {
  const uid = d.fields?.user_id?.stringValue ?? '(sin dueño)'
  porPersona[uid] = (porPersona[uid] ?? 0) + 1
}
console.log(`  avisos de plazos: ${todos.length} · sin leer: ${candidatos.length}`)
console.log('  por destinatario:', JSON.stringify(porPersona))

if (!APLICAR) {
  console.log('\n  DRY-RUN: no se escribió nada.\n')
  process.exit(0)
}
if (candidatos.length !== ESPERADOS) {
  abortar(`Hay ${candidatos.length} candidatos y se esperaban ${ESPERADOS}. No se escribió nada.`)
}
if (candidatos.length === 0) abortar('No hay nada que marcar.')

mkdirSync('_respaldos', { recursive: true })
const respaldo = `_respaldos/avisos-viejos-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
writeFileSync(respaldo, JSON.stringify({
  fecha: new Date().toISOString(),
  docs: candidatos.map(d => ({ id: idDe(d), antes: d.fields?.leido?.booleanValue ?? null })),
}, null, 2))
console.log(`\n  respaldo: ${respaldo}`)

await escribir(candidatos.map(d => ({
  update: { name: d.name, fields: { leido: { booleanValue: true } } },
  updateMask: { fieldPaths: ['leido'] },
  currentDocument: { updateTime: d.updateTime },
})))
console.log(`  ✓ marcados ${candidatos.length}\n`)
