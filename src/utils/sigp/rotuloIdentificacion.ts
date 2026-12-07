// Rótulo de IDENTIFICACIÓN en los PDFs (decisión 01-dic-2026, plan de
// contactos de proveedor). El rótulo se deriva de `tipo_identificacion`:
// «NIT» / «C.C.» / «C.E.». Con la marca `identificacion_pendiente` activa se
// imprime «<TIPO>: En trámite» EN LUGAR del número (antes la fila se omitía).
// Regla de Giovanny (07-dic-2026): con identificación PENDIENTE jamás se
// deduce «NIT» — tipo explícito → su rótulo; tipo ausente → «IDENTIFICACIÓN».
// NO es versión nueva de ningún formato: `isoControl.ts` no cambia.
//
// Migración perezosa: tipo AUSENTE ⇒ 'nit' (todos los clientes previos al
// 26-nov son personas jurídicas). Un tipo desconocido degrada a
// «IDENTIFICACIÓN» — jamás se adivina.

export type TipoIdentificacionPdf = 'nit' | 'cc' | 'ce'

export const ROTULO_IDENTIFICACION: Record<TipoIdentificacionPdf, string> = {
  nit: 'NIT',
  cc: 'C.C.',
  ce: 'C.E.',
}

export const TEXTO_IDENTIFICACION_EN_TRAMITE = 'En trámite'
export const ROTULO_IDENTIFICACION_GENERICO = 'IDENTIFICACIÓN'

export interface DatosIdentificacionPdf {
  /** Número tal cual se imprime (puede venir con puntos/guion). */
  numero?: string | null
  /** `tipo_identificacion` del registro; ausente ⇒ según `tipoAusente`. */
  tipo?: string | null
  /** Marca transitoria `identificacion_pendiente` (true o ausente). */
  pendiente?: boolean | null
  /** Qué asumir con tipo ausente: 'nit' (clientes — migración perezosa) o
   *  'generico' (snapshots legacy de OC que no congelaron el tipo). */
  tipoAusente?: 'nit' | 'generico'
}

export interface IdentificacionPdf {
  rotulo: string
  valor: string
  enTramite: boolean
}

export function rotuloIdentificacionDe(
  tipo: string | null | undefined,
  tipoAusente: 'nit' | 'generico' = 'nit',
): string {
  if (tipo === 'nit' || tipo === 'cc' || tipo === 'ce') return ROTULO_IDENTIFICACION[tipo]
  if (tipo === null || tipo === undefined || tipo === '') {
    return tipoAusente === 'nit' ? ROTULO_IDENTIFICACION.nit : ROTULO_IDENTIFICACION_GENERICO
  }
  return ROTULO_IDENTIFICACION_GENERICO
}

/**
 * Qué imprimir en la fila de identificación de un PDF.
 * - marca pendiente → { rótulo del tipo EXPLÍCITO o «IDENTIFICACIÓN» si no hay
 *   tipo (jamás se deduce NIT), «En trámite» }
 * - número presente → { rótulo del tipo, número }
 * - sin número ni marca → null (la fila se omite, como siempre)
 */
export function identificacionPdf(d: DatosIdentificacionPdf): IdentificacionPdf | null {
  if (d.pendiente === true) {
    return { rotulo: rotuloIdentificacionDe(d.tipo, 'generico'), valor: TEXTO_IDENTIFICACION_EN_TRAMITE, enTramite: true }
  }
  const rotulo = rotuloIdentificacionDe(d.tipo, d.tipoAusente ?? 'nit')
  const numero = (d.numero ?? '').trim()
  if (!numero) return null
  return { rotulo, valor: numero, enTramite: false }
}

/** Forma EN LÍNEA (encabezado del cronograma): «C.C. 79.274.892» con número;
 *  «NIT: En trámite» / «IDENTIFICACIÓN: En trámite» con la marca pendiente. */
export function identificacionEnLinea(i: IdentificacionPdf): string {
  return i.enTramite ? `${i.rotulo}: ${i.valor}` : `${i.rotulo} ${i.valor}`
}
