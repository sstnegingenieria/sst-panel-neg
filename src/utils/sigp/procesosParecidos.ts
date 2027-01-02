/**
 * «Procesos parecidos»: de lo que NEG ya vivió, qué se le parece a este.
 *
 * Solo datos que existan: el porcentaje es oferta ÷ presupuesto cuando los dos
 * están registrados (la definición de `pctNeg`/`pctGanador`), y si falta, se
 * dice que falta. La razón sale de un vocabulario cerrado — nunca se repite el
 * texto libre de la nota, que puede traer nombres de terceros.
 */
import { MOTIVO_DESCARTE_LABEL, pctGanador, pctNeg } from '../../types/sigp/licitacion'
import type { EstadoLicitacion, MotivoDescarte } from '../../types/sigp/licitacion'
import { normalizarObjeto } from '../../types/sigp/vocabularioNeg'

export interface ProcesoComparable {
  id: string
  numero_proceso: string
  estado: EstadoLicitacion
  objeto: string
  entidad: { nombre: string }
  presupuesto_oficial: number
  oferta_neg: number | null
  oferta_ganador: number | null
  motivo_descarte: MotivoDescarte | null
  de_prueba?: boolean
  /** Fila del registro histórico, tal como venía. No está en `Licitacion`. */
  observacion_cruda?: string | null
}

export type ResultadoParecido =
  'Lo ganó NEG' | 'Se perdió' | 'Rechazaron la oferta' | 'No se presentó'

export interface Parecido {
  id: string
  numero_proceso: string
  objeto: string
  entidad: string
  misma_entidad: boolean
  /** Las palabras del objeto que comparten: por qué se dice que se parece. */
  comunes: string[]
  resultado: ResultadoParecido
  pct_neg: number | null
  pct_ganador: number | null
  porque: string | null
}

export const MAX_PARECIDOS = 5

/** Por debajo de esto no es plata: es un porcentaje tecleado en el campo. */
const OFERTA_MINIMA = 1000

/** Descartes que enseñan algo sobre NEG; los demás (sorteo, ruido) no. */
const DESCARTES_QUE_ENSENAN: readonly MotivoDescarte[] = ['EXPERIENCIA', 'INDICADORES', 'UBICACION']

/** Palabras que están en casi cualquier objeto: no hacen parecido. Son de
 *  oficio, de muletilla de pliego o de lugar (el lugar ya lo dice la entidad). */
const DE_OFICIO = new Set(`
  ACTIVIDAD ACUERDO ADECUACION ADECUADA ADECUADO ADMINISTRATIVA ADMINISTRATIVO
  ADQUISICION AGOTABLE ALCALDIA ANEXO APOYO CIUDAD DONDE FUNCIONAMIENTO LINEA
  MONTO NECESARIA NIVEL OPTIMO PUESTA SECCIONAL
  ASI BAJO BARRIO BIEN BIENES CALLE CARACTER CARGO CENTRO COMANDO COMO COMODATO
  COMPRA CON CONDICION CONSTRUCCION CONTENIDA CONTRATACION CONTRATAR CONTRATO
  CORRECTIVO CORRESPONDIENTE COSTO COSTOS CUANDO DEL DEMAS DEPARTAMENTO
  DEPENDENCIA DESTINADO DIFERENTE DIFERENTES DIRECCION DISTRITAL DISTRITO
  EDIFICIO EJECUCION EJECUTAR ELEMENTO ELEMENTOS ENTRE EQUIPO EQUIPOS ESPACIO
  ESPECIFICACION ESTABLECIMIENTO ESTE FIJO FIN FISICA FISICO FORMACION FORMULA
  FORTALECIMIENTO FUNCIONALIDAD GARANTIZAR GENERAL GLOBAL GRUPO INCLUIDO INCLUYE
  INCLUYENDO INFRAESTRUCTURA INMUEBLE INSTALACION INSTITUCION INSTITUCIONAL
  INSTITUCIONES INTEGRAL INTERVENCION LABOR LAS LOCAL LOS MANO MANTENIMIENTO
  MATERIAL MATERIALES MEDIANTE MEJORA MEJORAMIENTO MILITAR MUNICIPAL MUNICIPALES
  MUNICIPIO NACIONAL NECESARIO NECESARIOS NECESIDAD OBJETO OBRA OBRAS PARA POR
  PRECIO PRECIOS PREVENTIVO PRESTACION PRESTAR PROPIEDAD PUBLICA PUBLICAS PUBLICO
  PUBLICOS QUE REAJUSTE REALIZAR REGIONAL REPARACION REQUERIDO SAN SANTA
  SECRETARIA SEDE SEDES SEGURIDAD SERVICIO SERVICIOS SIN SISTEMA SOBRE SUMINISTRO
  SUS TECNICA TECNICO TERRITORIAL TIPO TODA TODAS TODO TODOS TRAVES UBICADO UNA
  UNIDAD UNITARIO UNITARIOS VARIAS VARIOS VIGENCIA ZONA ZONAS
  AMAZONAS ANTIOQUIA ARAUCA ATLANTICO BOGOTA BOLIVAR BOYACA CALDAS CAQUETA
  CASANARE CAUCA CESAR CHOCO COLOMBIA CORDOBA CUNDINAMARCA GUAJIRA GUAVIARE HUILA
  MAGDALENA META NARINO NORTE PUTUMAYO QUINDIO RISARALDA SANTANDER SUCRE TOLIMA
  VALLE VAUPES VICHADA
`.trim().split(/\s+/))

const singular = (p: string): string => {
  if (p.length > 4 && /[AEIOU][BCDFGJLMNPRTVXYZ]ES$/.test(p)) return p.slice(0, -2)
  if (p.length > 3 && /[AEIOU]S$/.test(p)) return p.slice(0, -1)
  return p
}

function palabras(objeto: string): Set<string> {
  const out = new Set<string>()
  for (const cruda of normalizarObjeto(objeto).split(' ')) {
    if (cruda.length < 3 || /\d/.test(cruda) || DE_OFICIO.has(cruda)) continue
    const p = singular(cruda)
    if (!DE_OFICIO.has(p)) out.add(p)
  }
  return out
}

const oferta = (v: unknown): number | null =>
  typeof v === 'number' && v >= OFERTA_MINIMA ? v : null

const NOTAS: readonly (readonly [RegExp, string])[] = [
  [/^MENOR PRECIO/, 'Ganó el menor precio'],
  [/^SORTEO/, 'Sorteo'],
  [/^EXPERIENCIA/, 'Experiencia'],
  [/^INDICADORES/, 'Indicadores financieros'],
  [/^LIMITACION (A )?MI ?PYME/, 'Limitación a MiPyme'],
  [/^NO SUBSAN/, 'No se subsanó'],
  [/^DOCUMENTOS? (DEL )?PERSONAL/, 'Documentos del personal'],
  [/^RECHAZO (POR )?PERSONAL/, 'Rechazo por el personal propuesto'],
  [/^BAJO PRESUPUESTO/, 'Presupuesto bajo'],
]

function porque(p: ProcesoComparable): string | null {
  if (p.motivo_descarte) return MOTIVO_DESCARTE_LABEL[p.motivo_descarte] ?? null
  // Solo el tramo «OBSERVACIÓN:»; antes viene otra columna con su rótulo.
  const tramo = /OBSERVACI[OÓ]N:([^|]*)/i.exec(p.observacion_cruda ?? '')?.[1]
  if (!tramo) return null
  const nota = normalizarObjeto(tramo)
  return NOTAS.find(([re]) => re.test(nota))?.[1] ?? null
}

function resultado(p: ProcesoComparable): ResultadoParecido | null {
  if (p.estado === 'adjudicada') return 'Lo ganó NEG'
  if (p.estado === 'perdida') return 'Se perdió'
  if (p.estado === 'rechazada') return 'Rechazaron la oferta'
  if (p.estado === 'descartada' && p.motivo_descarte
    && DESCARTES_QUE_ENSENAN.includes(p.motivo_descarte)) return 'No se presentó'
  return null
}

export function procesosParecidos(
  este: Pick<ProcesoComparable, 'id' | 'objeto' | 'entidad'>,
  historico: readonly ProcesoComparable[],
): Parecido[] {
  const mias = palabras(este.objeto ?? '')
  const miEntidad = normalizarObjeto(este.entidad?.nombre)
  const deMiEntidad = palabras(este.entidad?.nombre ?? '')
  const hallados: (Parecido & { solape: number })[] = []

  for (const p of historico) {
    if (p.id === este.id || p.de_prueba) continue
    const que = resultado(p)
    if (!que) continue
    const suyas = palabras(p.objeto ?? '')
    const deSuEntidad = palabras(p.entidad?.nombre ?? '')
    // El nombre de la entidad repetido en el objeto no es trabajo parecido.
    const comunes = [...suyas]
      .filter(x => mias.has(x) && !deMiEntidad.has(x) && !deSuEntidad.has(x))
    const solape = comunes.length / Math.max(1, Math.min(mias.size, suyas.size))
    const mismaEntidad = miEntidad !== '' && normalizarObjeto(p.entidad?.nombre) === miEntidad
    const seParece = (comunes.length >= 2 && solape >= 0.34) || (mismaEntidad && comunes.length >= 1)
    if (!seParece) continue

    const conOfertas = {
      presupuesto_oficial: p.presupuesto_oficial ?? 0,
      oferta_neg: oferta(p.oferta_neg),
      oferta_ganador: oferta(p.oferta_ganador),
    }
    hallados.push({
      id: p.id,
      numero_proceso: p.numero_proceso,
      objeto: p.objeto,
      entidad: p.entidad?.nombre ?? '',
      misma_entidad: mismaEntidad,
      comunes,
      resultado: que,
      pct_neg: pctNeg(conOfertas),
      pct_ganador: pctGanador(conOfertas),
      porque: porque(p),
      solape,
    })
  }

  return hallados
    .sort((a, b) => Number(b.misma_entidad) - Number(a.misma_entidad)
      || b.comunes.length - a.comunes.length
      || b.solape - a.solape)
    .slice(0, MAX_PARECIDOS)
    .map(({ solape: _solape, ...p }) => p)
}
