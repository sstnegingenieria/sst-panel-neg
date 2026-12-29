/**
 * Foto de producción a un JSON, para sembrar el emulador antes de una corrida
 * de prueba (ver `medir-corrida.ts`). SOLO LECTURA.
 *
 *   node functions-radar/acto.mjs foto-produccion \
 *     --llave <llave de LECTURA> --salida <ruta FUERA del repo>
 *
 * La salida son datos de producción: nunca dentro del repo.
 */
import { writeFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { Timestamp } from 'firebase-admin/firestore'
import { arranque, abortar, APLICAR, COLECCION } from './_comun'

/** Timestamps a marcador, para rehidratarlos al sembrar. */
const plano = (v: unknown): unknown => {
  if (v instanceof Timestamp) return { __ts: v.toMillis() }
  if (Array.isArray(v)) return v.map(plano)
  if (v !== null && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plano(x)]))
  }
  return v
}

export async function main(): Promise<void> {
  if (APLICAR) abortar('este script solo lee: no acepta --apply.')
  const i = process.argv.indexOf('--salida')
  const salida = i === -1 ? '' : (process.argv[i + 1] ?? '')
  if (salida === '') abortar('falta --salida <ruta fuera del repo>')
  if (resolve(salida).startsWith(process.cwd() + sep)) {
    abortar('--salida queda dentro del repo: son datos de producción.')
  }

  const { db } = arranque('foto de producción (solo lectura)')
  const licitaciones: Record<string, unknown> = {}
  const configuracion: Record<string, unknown> = {}
  const snap = await db.collection(COLECCION).get()
  for (const d of snap.docs) licitaciones[d.id] = plano(d.data())
  for (const id of ['radar_secop', 'vocabulario_neg', 'semaforo_versiones', 'licitaciones']) {
    const s = await db.doc(`configuracion/${id}`).get()
    if (s.exists) configuracion[id] = plano(s.data())
  }
  writeFileSync(salida, JSON.stringify({ licitaciones, configuracion }))
  console.log(`  ${snap.size} licitaciones · ${Object.keys(configuracion).join(', ')} → ${salida}`)
}
