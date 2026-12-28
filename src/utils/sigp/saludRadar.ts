/**
 * SALUD DE LA CORRIDA DEL RADAR — lo que el panel tiene que poder decir.
 *
 * Vive aparte de `radarCorrida.ts` por una razón de peso, no de orden: ese
 * módulo arrastra el léxico, el semáforo y el mapeo del SECOP, y nadie en
 * `src/` lo importa — el bundle del panel no lo carga (fila 7 de
 * `docs/bitacora-despliegues-web.md`). Esto es chico y sin dependencias más
 * allá del calendario, así que el aviso del Radar puede importarlo sin meter
 * la corrida entera en el navegador.
 *
 * Lo que la corrida ESCRIBE y lo que el panel LEE queda así en un solo
 * archivo: si alguien renombra un tramo, las dos puntas se mueven juntas.
 */
import { nombrarFechas } from './calendarioColombia'

/**
 * Los tramos de una corrida, EN EL ORDEN EN QUE OCURREN.
 *
 * Existen para una sola cosa: que cuando la corrida se muera, el documento de
 * estado diga DÓNDE. Sin esto, la del 28-dic-2026 dejó 25 nacimientos
 * escritos, ningún registro, la marca sin mover, y el panel mostrando la
 * corrida del día anterior como si todo siguiera al día.
 */
export const TRAMOS_CORRIDA = [
  'arranque', 'cosecha', 'identidad', 'plan', 'manifestacion',
  'nacimientos', 'refresco', 'solo_manifestacion', 'registro',
] as const
export type TramoCorrida = typeof TRAMOS_CORRIDA[number]

/** Lo que cada tramo está haciendo, en palabras de la gente. */
export const TRAMO_LABEL: Record<TramoCorrida, string> = {
  arranque: 'arranque',
  cosecha: 'descarga del dato abierto',
  identidad: 'lectura de lo que ya está',
  plan: 'armado del plan de escritura',
  manifestacion: 'plazos de manifestación',
  nacimientos: 'creación de los nuevos',
  refresco: 'actualización de los existentes',
  solo_manifestacion: 'actualización de plazos',
  registro: 'cierre de la corrida',
}

/** Un documento que la corrida no pudo escribir, y por qué. Se salta y se cuenta. */
export interface DocumentoSaltado {
  doc_id: string
  numero_proceso: string
  motivo: string
}

/** El rastro que deja una corrida mientras está pasando. */
export interface CorridaEnCurso {
  corrida_id: string
  iniciada_en: string
  tramo: TramoCorrida
}

/** La forma mínima que estas funciones necesitan del documento de estado. */
export interface EstadoConRastro {
  en_curso?: CorridaEnCurso | null
}

/**
 * ¿La última corrida se quedó a mitad de camino? Devuelve cuándo arrancó y en
 * qué tramo murió, o `null` si no hay nada que avisar.
 *
 * Lo CONTRARIO —«Última corrida completa»— sale de
 * `ultima_corrida.ejecutada_en`, que solo se escribe al terminar.
 */
export function corridaIncompleta(
  estado: Readonly<EstadoConRastro> | null | undefined,
): { iniciada_en: string; tramo: TramoCorrida } | null {
  const c = estado?.en_curso ?? null
  if (c === null || typeof c !== 'object') return null
  if (typeof c.iniciada_en !== 'string' || c.iniciada_en === '') return null
  return { iniciada_en: c.iniciada_en, tramo: c.tramo }
}

/** El día de una marca de tiempo ISO, en palabras. */
export function diaEnPalabras(iso: string): string {
  const dia = iso.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return iso
  return `${nombrarFechas([dia])} de ${dia.slice(0, 4)}`
}

/** La frase exacta del aviso rojo. `null` cuando no hay nada que avisar. */
export function fraseCorridaIncompleta(
  estado: Readonly<EstadoConRastro> | null | undefined,
): string | null {
  const c = corridaIncompleta(estado)
  if (c === null) return null
  return `La última corrida no terminó: ${diaEnPalabras(c.iniciada_en)}, tramo «${c.tramo}»`
}

// ── Lo que el panel lee del documento ────────────────────────────────────────

export interface SaludRadar {
  /** Puesto solo si la última corrida murió a mitad. */
  incompleta: { iniciada_en: string; tramo: TramoCorrida; que_hacia: string } | null
  /** `ejecutada_en` de la última corrida que SÍ llegó al final. */
  ultima_completa: string | null
  /** Tramos que fallaron en la última corrida registrada. */
  tramos_fallidos: string[]
  /** Documentos que esa corrida tuvo que saltar, con su número de proceso. */
  saltados: string[]
}

const esTramo = (v: unknown): v is TramoCorrida =>
  typeof v === 'string' && (TRAMOS_CORRIDA as readonly string[]).includes(v)

/**
 * Lee la salud del radar de `configuracion/radar_secop` tal como viene.
 *
 * DEFENSIVA a propósito, igual que el resto de lo que el panel lee de ese
 * documento: un campo a medias no se muestra. Mejor un hueco que un aviso
 * inventado — un rojo falso en el Radar quema la confianza en el rojo de
 * verdad, que es justo lo que esto viene a recuperar.
 */
export function leerSaludRadar(raw: Readonly<Record<string, unknown>> | null): SaludRadar {
  const vacio: SaludRadar = {
    incompleta: null, ultima_completa: null, tramos_fallidos: [], saltados: [],
  }
  if (raw === null) return vacio

  const enCurso = (raw.en_curso ?? null) as Record<string, unknown> | null
  const incompleta = enCurso !== null && typeof enCurso === 'object'
    && typeof enCurso.iniciada_en === 'string' && enCurso.iniciada_en !== ''
    && esTramo(enCurso.tramo)
    ? {
        iniciada_en: enCurso.iniciada_en,
        tramo: enCurso.tramo,
        que_hacia: TRAMO_LABEL[enCurso.tramo],
      }
    : null

  const ult = (raw.ultima_corrida ?? null) as Record<string, unknown> | null
  const ultima_completa = typeof ult?.ejecutada_en === 'string' ? ult.ejecutada_en : null

  const fallidos = Array.isArray(ult?.tramos_fallidos) ? ult.tramos_fallidos : []
  const saltadosRaw = Array.isArray(ult?.saltados) ? ult.saltados : []

  return {
    incompleta,
    ultima_completa,
    tramos_fallidos: fallidos.filter((t): t is string => typeof t === 'string'),
    saltados: saltadosRaw
      .map(s => (s as Record<string, unknown> | null)?.numero_proceso)
      .filter((n): n is string => typeof n === 'string' && n !== ''),
  }
}
