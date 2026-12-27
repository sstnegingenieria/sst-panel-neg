// MARCA LOS DOCUMENTOS DE PRUEBA DE LICITACIONES (campo `de_prueba`).
//
// Un documento marcado no aparece en ninguna pestaña ni cuenta en indicadores
// (lo resuelve `seccionDe`). No se borra nada y ningún valor existente cambia.
//
// Candidato = no migrado, que alguien sacó de la bandeja (ya no está en
// `detectada`) antes del corte. Casi todos llegaron por el radar: lo que los
// hace de prueba es el acto humano sobre ellos, no su origen.
// Si el inventario trae uno que no es de prueba, se acota con --corte.
//
// USO:
//   node scripts/sigp/marcar-pruebas.mjs --llave <llave de LECTURA>
//       → inventario (dry-run). No escribe.
//   node scripts/sigp/marcar-pruebas.mjs --llave <llave con escritura> \
//        --aplicar --esperados <N>
//       → vuelve a inventariar y escribe SOLO si siguen siendo N.
//   node scripts/sigp/marcar-pruebas.mjs --llave <llave con escritura> \
//        --revertir <respaldo.json>
//       → quita la marca a los documentos del respaldo.
//   --corte AAAA-MM-DD   (por defecto, la fecha de entrega: 2027-01-04)
//   --emulador           ensayo local, sin llave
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
const CORTE = arg('corte') ?? '2027-01-04'
const LLAVE = arg('llave')
const ESPERADOS = arg('esperados') === null ? null : Number(arg('esperados'))

if (!/^\d{4}-\d{2}-\d{2}$/.test(CORTE)) abortar(`--corte no es AAAA-MM-DD: "${CORTE}"`)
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

const HOST = EMULADOR ? 'http://127.0.0.1:8080' : 'https://firestore.googleapis.com'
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
    updateMask: { fieldPaths: ['de_prueba'] },
    currentDocument: { exists: true },
  })))
  console.log(`  ✓ marca retirada de ${ids.length} documentos\n`)
  process.exit(0)
}

const todos = await listar()
const yaMarcados = todos.filter(d => d.fields.de_prueba?.booleanValue === true)
const diaBogota = ts => new Date(Date.parse(ts) - 5 * 3_600_000).toISOString().slice(0, 10)
const sacadoEn = f => f.revisado_en?.timestampValue ?? f.creado_en?.timestampValue
const triados = todos.filter(d => d.fields.migrado?.booleanValue !== true
  && d.fields.de_prueba?.booleanValue !== true
  && texto(d.fields.estado) !== 'detectada')
const candidatos = triados.filter(d => {
  const ts = sacadoEn(d.fields)
  // Sin fecha no se marca solo: se reporta aparte.
  return ts !== undefined && diaBogota(ts) < CORTE
})
const sinFecha = triados.filter(d => sacadoEn(d.fields) === undefined)

console.log(`  licitaciones: ${todos.length} · ya marcadas: ${yaMarcados.length} · corte: ${CORTE}`)
console.log(`  CANDIDATOS: ${candidatos.length}\n`)
const reparto = {}
for (const d of candidatos) {
  const f = d.fields
  const clave = `${texto(f.estado)}${texto(f.motivo_descarte) ? ` / ${texto(f.motivo_descarte)}` : ''}`
  reparto[clave] = (reparto[clave] ?? 0) + 1
  console.log(`  ${idDe(d)} · ${clave} · sacado ${diaBogota(sacadoEn(f))}`
    + ` · ${texto(f.numero_proceso)}`)
}
console.log('\n  Reparto:', JSON.stringify(reparto))
if (sinFecha.length > 0) {
  console.log(`  ⚠ ${sinFecha.length} sin fecha (no se tocan): ${sinFecha.map(idDe).join(', ')}`)
}

if (!APLICAR) {
  console.log('\n  DRY-RUN: no se escribió nada.\n')
  process.exit(0)
}
if (candidatos.length !== ESPERADOS) {
  abortar(`Hay ${candidatos.length} candidatos y se esperaban ${ESPERADOS}. No se escribió nada.`)
}
if (candidatos.length === 0) abortar('No hay nada que marcar.')

mkdirSync('_respaldos', { recursive: true })
const respaldo = `_respaldos/marca-pruebas-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
writeFileSync(respaldo, JSON.stringify({ fecha: new Date().toISOString(), ids: candidatos.map(idDe) }, null, 2))
console.log(`\n  respaldo: ${respaldo}`)

await escribir(candidatos.map(d => ({
  update: { name: d.name, fields: { de_prueba: { booleanValue: true } } },
  updateMask: { fieldPaths: ['de_prueba'] },
  // Si alguien tocó el documento desde que se listó, no se escribe ninguno.
  currentDocument: { updateTime: d.updateTime },
})))
console.log(`  ✓ marcados ${candidatos.length}\n`)
