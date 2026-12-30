/**
 * Para correr dos veces seguidas: qué cambió entre antes y después de una
 * corrida sobre el mismo emulador, documento por documento.
 */
import type { Firestore } from 'firebase-admin/firestore'

export type Foto = Map<string, string>

const estable = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(estable).join(',')}]`
  if (v !== null && typeof v === 'object') {
    const o = v as { toMillis?: () => number }
    if (typeof o.toMillis === 'function') return `ts:${o.toMillis()}`
    return `{${Object.keys(v).sort()
      .map((k) => `${k}:${estable((v as Record<string, unknown>)[k])}`).join(',')}}`
  }
  return JSON.stringify(v) ?? 'undefined'
}

export async function fotografiar(db: Firestore, colecciones: readonly string[]): Promise<Foto> {
  const foto: Foto = new Map()
  for (const col of colecciones) {
    for (const d of (await db.collection(col).get()).docs) {
      foto.set(`${col}/${d.id}`, estable(d.data()))
    }
  }
  return foto
}

/** Cuántos documentos nacieron, cambiaron o desaparecieron, por colección. */
export function comparar(antes: Foto, despues: Foto): string {
  const cuenta: Record<string, number> = {}
  const anotar = (ruta: string, que: string) => {
    const clave = `${ruta.split('/')[0]} ${que}`
    cuenta[clave] = (cuenta[clave] ?? 0) + 1
  }
  for (const [ruta, valor] of despues) {
    if (!antes.has(ruta)) anotar(ruta, 'nuevos')
    else if (antes.get(ruta) !== valor) anotar(ruta, 'cambiados')
  }
  for (const ruta of antes.keys()) if (!despues.has(ruta)) anotar(ruta, 'borrados')
  const partes = Object.entries(cuenta).map(([k, n]) => `${k}: ${n}`)
  return partes.length === 0 ? 'CERO documentos cambiados' : partes.join(' · ')
}
