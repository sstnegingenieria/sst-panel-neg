// CON QUÉ CUENTA SE CORRE CADA MODO:
//   · SIMULACRO (sin --aplicar ni --revertir): LLAVE DE LECTURA.
//   · --aplicar y --revertir: LA LLAVE DE ESCRITURA QUE ENTREGA GIOVANNY POR ACTO.
//
// ESTE ACTO NO SE APLICA HASTA QUE GIOVANNY CONFIRME QUE NEG GANÓ LOS DOS.
//
// Dos procesos del histórico que figuran descartados pero que en SECOP aparecen
// adjudicados. Se llena SOLO `oferta_ganador`, con la fuente: se escribe además
// la traza `correccion_registro`, `actualizado_por` y `actualizado_en`, y nada
// más. NO cambia `estado`, `motivo_descarte`, `ganador`, `activa` ni `migrado`:
// los documentos se siguen viendo como descartados.
//
// Los documentos van fijados por identificador, nunca por número de proceso
// («MC 033 DE 2024» lo usan al menos cuatro entidades).
//
// USO:
//   node scripts/sigp/corregir-ganados-historicos.mjs --llave <llave de LECTURA>
//       → imprime los dos documentos completos y lo que escribiría. No escribe.
//   node scripts/sigp/corregir-ganados-historicos.mjs --llave <llave con escritura> \
//        --aplicar --esperados 2
//       → respalda los dos documentos enteros y escribe los dos o ninguno.
//   node scripts/sigp/corregir-ganados-historicos.mjs --llave <llave con escritura> \
//        --revertir <respaldo.json>
//       → devuelve los cuatro campos a como estaban en el respaldo. Si el campo
//         no existía se borra; si existía vacío (null), vuelve a quedar en null.
//   --emulador   ensayo local, sin llave (127.0.0.1:8080, o el puerto de
//                FIRESTORE_EMULATOR_HOST)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createSign } from 'node:crypto'

const PROYECTO = 'neg-sst-app'
const DATASET = 'p6dx-8zbt'
const FECHA_CONSULTA = '2026-12-27'
const CAMPOS = ['oferta_ganador', 'correccion_registro', 'actualizado_por', 'actualizado_en']

const GANADOS = [
  {
    id: 'hist_072_00_M_CAMAN_GRUAL_2024_c07833d7',
    numero: '072-00-M-CAMAN-GRUAL-2024',
    oferta: 25431629,
    aviso: 'CO1.NTC.7043123',
  },
  {
    id: 'hist_MC_033_DE_2024_59f6415c',
    numero: 'MC 033 DE 2024',
    oferta: 29259442,
    aviso: 'CO1.NTC.7053070',
  },
]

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
const HAY_REVERTIR = process.argv.includes('--revertir')
const REVERTIR = arg('revertir')
const LLAVE = arg('llave')
const ESPERADOS = arg('esperados') === null ? null : Number(arg('esperados'))

if (!LLAVE && !EMULADOR) abortar('Falta --llave <ruta del .json>.')
// Sin ruta, `--revertir` no puede caer en silencio a otro modo.
if (HAY_REVERTIR && !REVERTIR) abortar('--revertir necesita la ruta del respaldo.')
if (APLICAR && HAY_REVERTIR) abortar('--aplicar y --revertir no van juntos.')
if (APLICAR && ESPERADOS !== GANADOS.length) {
  abortar(`Para aplicar hay que pasar --esperados ${GANADOS.length}.`)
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

const nombreDe = id => `${BD}/documents/licitaciones/${id}`

/** El documento, o null si no existe. */
async function leer(id) {
  const r = await fetch(`${HOST}/v1/${nombreDe(id)}`, { headers: H })
  if (r.status === 404) return null
  if (!r.ok) abortar(`No se pudo leer ${id} (HTTP ${r.status}).`)
  return r.json()
}

async function escribir(writes) {
  // Un solo commit: entran todos o ninguno.
  const r = await fetch(`${HOST}/v1/${BD}/documents:commit`, {
    method: 'POST', headers: H, body: JSON.stringify({ writes }),
  })
  if (!r.ok) abortar(`La escritura falló y no cambió nada (HTTP ${r.status}): ${(await r.text()).slice(0, 300)}`)
}

/** Valor de la API REST a algo legible (solo para imprimir). */
function legible(v) {
  if ('nullValue' in v) return null
  if ('integerValue' in v) return Number(v.integerValue)
  if ('mapValue' in v) return camposLegibles(v.mapValue.fields)
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(legible)
  return Object.values(v)[0]
}
function camposLegibles(fields = {}) {
  return Object.fromEntries(Object.keys(fields).sort().map(k => [k, legible(fields[k])]))
}

console.log(`\n  ${EMULADOR ? '[EMULADOR] ' : ''}cuenta: ${cuenta}`)

const leidos = []
for (const g of GANADOS) leidos.push({ g, doc: await leer(g.id) })

if (HAY_REVERTIR) {
  const respaldo = JSON.parse(readFileSync(REVERTIR, 'utf8'))
  if (respaldo.emulador !== EMULADOR) {
    abortar(`El respaldo es ${respaldo.emulador ? 'del emulador' : 'de producción'} y este no es ese modo.`)
  }
  const antes = new Map((respaldo.documentos ?? []).map(d => [d.name, d.fields]))
  if (antes.size !== GANADOS.length || GANADOS.some(g => !antes.has(nombreDe(g.id)))) {
    abortar('El respaldo no trae exactamente los dos documentos de este acto.')
  }
  const writes = leidos.map(({ g, doc }) => {
    if (!doc) abortar(`${g.id} ya no existe. No se escribió nada.`)
    const traza = doc.fields.correccion_registro?.mapValue?.fields
    if (!traza) abortar(`${g.id} no tiene correccion_registro: no hay nada que revertir.`)
    // Si alguien lo editó después del acto, restituir el autor y la fecha
    // viejos borraría su rastro.
    if (Date.parse(doc.fields.actualizado_en?.timestampValue) !== Date.parse(traza.corrido_en?.timestampValue)
      || Number(doc.fields.oferta_ganador?.integerValue) !== g.oferta) {
      abortar(`${g.id} se modificó después de la corrección. No se escribió nada.`)
    }
    const previos = antes.get(nombreDe(g.id))
    // En la máscara y sin valor = se borra el campo.
    const fields = Object.fromEntries(CAMPOS.filter(c => c in previos).map(c => [c, previos[c]]))
    return {
      update: { name: doc.name, fields },
      updateMask: { fieldPaths: CAMPOS },
      currentDocument: { updateTime: doc.updateTime },
    }
  })
  await escribir(writes)
  console.log(`  ✓ revertidos ${writes.length} documentos\n`)
  process.exit(0)
}

for (const { g, doc } of leidos) {
  console.log(`\n  ── licitaciones/${g.id} ──`)
  console.log(doc ? JSON.stringify(camposLegibles(doc.fields), null, 2) : '  (NO EXISTE)')
}

const problemas = []
for (const { g, doc } of leidos) {
  if (!doc) { problemas.push(`${g.id}: no existe.`); continue }
  const f = doc.fields
  if (f.estado?.stringValue !== 'descartada') {
    problemas.push(`${g.id}: el estado es "${f.estado?.stringValue}", no "descartada".`)
  }
  // Los históricos traen el campo presente y en null: eso es «no tiene».
  if (f.oferta_ganador !== undefined && !('nullValue' in f.oferta_ganador)) {
    problemas.push(`${g.id}: ya tiene oferta_ganador.`)
  }
  if (f.correccion_registro !== undefined) problemas.push(`${g.id}: ya tiene correccion_registro.`)
  if (f.numero_proceso?.stringValue !== g.numero) {
    problemas.push(`${g.id}: el número de proceso no es "${g.numero}".`)
  }
  if (!f.url_proceso?.stringValue?.includes(`${g.aviso}&`)) {
    problemas.push(`${g.id}: url_proceso no apunta al aviso ${g.aviso}.`)
  }
}
if (problemas.length > 0) abortar(`No se escribió nada:\n    ${problemas.join('\n    ')}`)

console.log(`\n  Encontrados en "descartada" y sin oferta_ganador: ${leidos.length}`)
console.log('  Se escribiría:')
for (const g of GANADOS) console.log(`    ${g.id} · oferta_ganador = ${g.oferta} · aviso ${g.aviso}`)

if (!APLICAR) {
  console.log('\n  DRY-RUN: no se escribió nada.\n')
  process.exit(0)
}

const ahora = new Date().toISOString()
mkdirSync('_respaldos', { recursive: true })
const ruta = `_respaldos/corregir-ganados-${ahora.replace(/[:.]/g, '-')}.json`
writeFileSync(ruta, JSON.stringify(
  { fecha: ahora, cuenta, emulador: EMULADOR, documentos: leidos.map(l => l.doc) }, null, 2))
console.log(`\n  respaldo: ${ruta}`)

const s = stringValue => ({ stringValue })
await escribir(leidos.map(({ g, doc }) => ({
  update: {
    name: doc.name,
    fields: {
      oferta_ganador: { integerValue: String(g.oferta) },
      correccion_registro: {
        mapValue: {
          fields: {
            corrido_por: s(cuenta),
            corrido_en: { timestampValue: ahora },
            fuente: s('Datos abiertos de SECOP II (datos.gov.co)'),
            dataset: s(DATASET),
            aviso: s(g.aviso),
            fecha_consulta: s(FECHA_CONSULTA),
            nota: s('Figura descartada, pero SECOP II la muestra adjudicada a NEG. '
              + 'Solo se llena oferta_ganador; el estado no se cambia.'),
          },
        },
      },
      actualizado_por: s(cuenta),
      actualizado_en: { timestampValue: ahora },
    },
  },
  updateMask: { fieldPaths: CAMPOS },
  // Si alguien tocó el documento desde que se leyó, no se escribe ninguno.
  currentDocument: { updateTime: doc.updateTime },
})))
console.log(`  ✓ corregidos ${leidos.length}\n`)
