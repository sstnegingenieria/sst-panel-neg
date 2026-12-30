/**
 * Corrida completa del radar contra el EMULADOR, con volumen real.
 *
 * Siembra el emulador con la foto de producción (`foto-produccion.ts`) y corre
 * la función de verdad —`ingerirRadarSecopManana.run()`, no una réplica—
 * midiendo segundos y memoria. La fuente (datos abiertos) se consulta en vivo.
 * No toca producción. La memoria es la del proceso local: sirve para ver el
 * margen, no es la medida del contenedor desplegado.
 *
 *   (en otra terminal)  npx firebase emulators:start --only firestore --project demo-neg
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 GCLOUD_PROJECT=neg-sst-app \
 *     node functions-radar/acto.mjs medir-corrida --foto <ruta.json>
 *
 * El emulador se reinicia entre una medición y otra: la siembra no borra.
 * Con `--sin-siembra` corre otra vez sobre lo que dejó la corrida anterior y
 * dice qué documentos cambiaron.
 *
 * Antes de la primera corrida siembra unos avisos como los de SST, que tienen
 * que salir intactos.
 */
import { initializeApp, getApps } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { readFileSync } from 'node:fs'
import { comparar, fotografiar } from './_segunda'

const TOPE_SEGUNDOS = 540
const TOPE_MIB = 512

const rehidratar = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(rehidratar)
  if (v !== null && typeof v === 'object') {
    const o = v as Record<string, unknown>
    if (typeof o.__ts === 'number') return Timestamp.fromMillis(o.__ts)
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, rehidratar(x)]))
  }
  return v
}

export async function main(): Promise<void> {
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '')) {
    throw new Error('ABORTA: esto solo corre contra el emulador local (FIRESTORE_EMULATOR_HOST)')
  }
  const i = process.argv.indexOf('--foto')
  const foto = i === -1 ? undefined : process.argv[i + 1]
  if (foto === undefined) throw new Error('falta --foto <ruta.json>')

  if (getApps().length === 0) initializeApp({ projectId: 'neg-sst-app' })
  const db = getFirestore()

  const datos = JSON.parse(readFileSync(foto, 'utf8')) as {
    licitaciones: Record<string, Record<string, unknown>>
    configuracion: Record<string, Record<string, unknown>>
  }
  const sinSiembra = process.argv.includes('--sin-siembra')
  const ids = sinSiembra ? [] : Object.keys(datos.licitaciones)
  for (let k = 0; k < ids.length; k += 400) {
    const lote = db.batch()
    for (const id of ids.slice(k, k + 400)) {
      lote.set(db.doc(`licitaciones/${id}`),
        rehidratar(datos.licitaciones[id]) as Record<string, unknown>)
    }
    await lote.commit()
  }
  for (const [id, doc] of sinSiembra ? [] : Object.entries(datos.configuracion)) {
    await db.doc(`configuracion/${id}`).set(rehidratar(doc) as Record<string, unknown>)
  }
  console.log(sinSiembra ? 'sin siembra: corre sobre lo que quedó'
    : `sembrado: ${ids.length} licitaciones · marca ${String(datos.configuracion.radar_secop?.marca)}`)
  if (!sinSiembra) {
    for (const i of [1, 2, 3]) {
      await db.doc(`notificaciones/avisoSstDePrueba${i}`).set({
        user_id: 'tecnico-de-prueba', tipo: 'aprobado', titulo: 'Formulario aprobado',
        mensaje: 'Aviso de SST de prueba', leido: false, formulario_id: `f${i}`,
      })
    }
  }
  const vigiladas = ['licitaciones', 'notificaciones']
  const antes = await fotografiar(db, vigiladas)

  let picoRss = 0
  const muestra = setInterval(() => {
    picoRss = Math.max(picoRss, process.memoryUsage().rss)
  }, 200)

  const { ingerirRadarSecopManana } = await import('../src/index')
  const t0 = Date.now()
  let murio: unknown = null
  try {
    await (ingerirRadarSecopManana as unknown as { run: (e: unknown) => Promise<void> })
      .run({ scheduleTime: new Date().toISOString(), jobName: 'medicion' })
  } catch (e) {
    murio = e
  }
  const segundos = (Date.now() - t0) / 1000
  clearInterval(muestra)
  const picoMib = picoRss / 1024 / 1024

  const estado = (await db.doc('configuracion/radar_secop').get()).data() ?? {}
  const ultima = (estado.ultima_corrida ?? {}) as Record<string, unknown>
  const escritura = (ultima.escritura ?? {}) as Record<string, unknown>

  const despues = await fotografiar(db, vigiladas)
  const sst = [...antes].filter(([ruta]) => ruta.startsWith('notificaciones/avisoSst'))
  const sstIntactos = sst.length > 0 && sst.every(([ruta, v]) => despues.get(ruta) === v)

  console.log('\n── RESULTADO ──')
  console.log(`  cambios: ${comparar(antes, despues)}`)
  console.log(`  avisos de SST sembrados: ${sst.length} · intactos: ${sstIntactos ? 'sí' : 'NO'}`)
  console.log(`  ${murio === null ? 'TERMINÓ' : `MURIÓ: ${String(murio)}`}`)
  console.log(`  segundos: ${segundos.toFixed(1)} de ${TOPE_SEGUNDOS}`)
  console.log(`  pico RSS: ${picoMib.toFixed(0)} de ${TOPE_MIB} MiB`)
  console.log(`  marca después: ${String(estado.marca)} · en_curso: ${JSON.stringify(estado.en_curso ?? null)}`)
  console.log(`  creados: ${String(escritura.creados)} · refrescados: ${String(escritura.refrescados)}`)
  console.log(`  tramos caídos: ${JSON.stringify(ultima.tramos_fallidos ?? [])}`
    + ` · saltados: ${JSON.stringify(ultima.saltados ?? [])}`)

  // Verde exige las dos cosas: que termine completa y con la mitad de margen.
  const completa = murio === null && !estado.en_curso
    && ((ultima.tramos_fallidos as unknown[] | undefined)?.length ?? 0) === 0
    && ((ultima.saltados as unknown[] | undefined)?.length ?? 0) === 0
  const holgada = segundos <= TOPE_SEGUNDOS / 2 && picoMib <= TOPE_MIB / 2
  console.log(`  ${completa ? 'completa' : 'INCOMPLETA'} · ${holgada ? 'con margen' : 'SIN la mitad de margen'}`)
  if (!completa) process.exitCode = 1
}
