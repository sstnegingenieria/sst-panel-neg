/**
 * Respaldo y reversa de un acto: se guarda cómo estaban los campos antes de
 * escribir, y solo se devuelven los documentos que siguen como el acto los dejó.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import type { Firestore } from 'firebase-admin/firestore'
import { COLECCION } from './_comun'

/** `--revertir <respaldo.json>`; cadena vacía si vino sin ruta. */
export const REVERTIR: string | null = (() => {
  const i = process.argv.indexOf('--revertir')
  if (i === -1) return null
  const v = process.argv[i + 1]
  return v === undefined || v.startsWith('--') ? '' : v
})()

/** Las horas viajan con sus dos partes: un ISO perdería precisión. */
const aJson = (v: unknown): unknown => (v instanceof Timestamp
  ? { __hora: [v.seconds, v.nanoseconds] }
  : v)
const deJson = (v: unknown): unknown => {
  const h = (v as { __hora?: [number, number] } | null)?.__hora
  return h ? new Timestamp(h[0], h[1]) : v
}
const igual = (a: unknown, b: unknown) => JSON.stringify(aJson(a)) === JSON.stringify(aJson(b))

export interface DocRespaldado {
  id: string
  /** `null` en un campo = no existía. */
  antes: Record<string, unknown>
  despues: Record<string, unknown>
}

/** Escribe el archivo y devuelve su ruta. Se llama ANTES de escribir en la base. */
export function respaldar(
  acto: string,
  crudos: ReadonlyMap<string, Record<string, unknown>>,
  patches: readonly { id: string; patch: Record<string, unknown> }[],
): string {
  const docs: DocRespaldado[] = patches.map(p => ({
    id: p.id,
    antes: Object.fromEntries(
      Object.keys(p.patch).map(k => [k, aJson(crudos.get(p.id)?.[k] ?? null)])),
    despues: Object.fromEntries(Object.entries(p.patch).map(([k, v]) => [k, aJson(v)])),
  }))
  mkdirSync('_respaldos', { recursive: true })
  const ruta = `_respaldos/${acto}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
  writeFileSync(ruta, JSON.stringify({ acto, fecha: new Date().toISOString(), docs }, null, 2))
  return ruta
}

/**
 * Devuelve lo respaldado. Un documento que alguien cambió después del acto se
 * deja como está y se cuenta.
 */
export async function revertir(
  db: Firestore, acto: string, ruta: string, aplicar: boolean,
): Promise<{ devueltos: number; cambiados: string[] }> {
  const archivo = JSON.parse(readFileSync(ruta, 'utf8')) as { acto?: string; docs?: DocRespaldado[] }
  if (archivo.acto !== acto || !Array.isArray(archivo.docs)) {
    throw new Error(`ese archivo no es un respaldo de ${acto}`)
  }
  const cambiados: string[] = []
  let devueltos = 0
  for (let i = 0; i < archivo.docs.length; i += 200) {
    const grupo = archivo.docs.slice(i, i + 200)
    const snaps = await db.getAll(...grupo.map(d => db.collection(COLECCION).doc(d.id)))
    const lote = db.batch()
    let n = 0
    snaps.forEach((s, j) => {
      const d = grupo[j]
      const actual = s.data()
      const comoLoDejo = actual !== undefined
        && Object.entries(d.despues).every(([k, v]) => igual(actual[k], deJson(v)))
      if (!comoLoDejo) { cambiados.push(d.id); return }
      const patch = Object.fromEntries(Object.entries(d.antes).map(
        ([k, v]) => [k, v === null ? FieldValue.delete() : deJson(v)]))
      // Si cambia entre la lectura y la escritura, el lote entero falla.
      lote.update(s.ref, patch, { lastUpdateTime: s.updateTime! })
      n++
    })
    if (aplicar && n > 0) await lote.commit()
    devueltos += n
  }
  return { devueltos, cambiados }
}
