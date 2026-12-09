// Preventivos IHS (SIGP F2.2) — matriz de precios pactada y cálculo puro.
//
// La matriz vive como DATO VERSIONADO EN CÓDIGO (cambia por PR, auditable);
// no requiere colección ni regla Firestore. Cuando el contrato se renegocie,
// se actualiza este archivo.
//
// Reglas de cálculo (contrato IHS):
//   precio_base = es_jungle ? valor_jungle : valor_normal
//   + TRANSPORTE (1.080.000) si es_jungle O el sitio es San Andrés (SAI)
//   esquema tributario = IVA pleno (el IVA se aplica aguas abajo, en la
//   facturación del módulo futuro de Administrativa)
//   rooftop solo existe en intensidad 'pesado' → otra combinación = no disponible

import { esCoordenadaValida } from '../../utils/geo'

export type ZonaPreventivo = 'Z1' | 'Z2' | 'Z3'
export type TipoSitio = 'greenfield' | 'rooftop'
export type IntensidadPreventivo = 'liviano' | 'pesado'

export const TIPO_SITIO_LABEL: Record<TipoSitio, string> = {
  greenfield: 'Greenfield',
  rooftop: 'Rooftop',
}

export const INTENSIDAD_LABEL: Record<IntensidadPreventivo, string> = {
  liviano: 'Liviano',
  pesado: 'Pesado',
}

export const TRANSPORTE_PREVENTIVO = 1_080_000

export interface RenglonMatriz {
  zona: ZonaPreventivo
  tipo: TipoSitio
  intensidad: IntensidadPreventivo
  valor_normal: number
  valor_jungle: number
}

export const MATRIZ_PREVENTIVOS: RenglonMatriz[] = [
  { zona: 'Z1', tipo: 'greenfield', intensidad: 'pesado', valor_normal: 1_246_466, valor_jungle: 1_558_083 },
  { zona: 'Z1', tipo: 'greenfield', intensidad: 'liviano', valor_normal: 1_051_763, valor_jungle: 1_314_704 },
  { zona: 'Z1', tipo: 'rooftop', intensidad: 'pesado', valor_normal: 1_141_290, valor_jungle: 1_426_613 },
  { zona: 'Z2', tipo: 'greenfield', intensidad: 'pesado', valor_normal: 1_280_269, valor_jungle: 1_600_336 },
  { zona: 'Z2', tipo: 'greenfield', intensidad: 'liviano', valor_normal: 1_051_763, valor_jungle: 1_314_704 },
  { zona: 'Z2', tipo: 'rooftop', intensidad: 'pesado', valor_normal: 1_152_193, valor_jungle: 1_440_242 },
  { zona: 'Z3', tipo: 'greenfield', intensidad: 'pesado', valor_normal: 1_421_348, valor_jungle: 1_776_685 },
  { zona: 'Z3', tipo: 'greenfield', intensidad: 'liviano', valor_normal: 1_279_620, valor_jungle: 1_599_525 },
  { zona: 'Z3', tipo: 'rooftop', intensidad: 'pesado', valor_normal: 1_379_941, valor_jungle: 1_724_927 },
]

// Zona por departamento (contrato IHS). Claves normalizadas sin tildes/case.
const ZONA_POR_DEPARTAMENTO: Record<string, ZonaPreventivo> = {
  'bogota': 'Z1', 'casanare': 'Z1', 'cundinamarca': 'Z1', 'meta': 'Z1',
  'santander': 'Z1', 'boyaca': 'Z1', 'tolima': 'Z1',
  'atlantico': 'Z2', 'bolivar': 'Z2', 'cesar': 'Z2', 'cordoba': 'Z2',
  'guajira': 'Z2', 'la guajira': 'Z2', 'magdalena': 'Z2', 'san andres': 'Z2', 'sucre': 'Z2',
  'antioquia': 'Z3', 'cauca': 'Z3', 'narino': 'Z3', 'quindio': 'Z3',
  'risaralda': 'Z3', 'valle del cauca': 'Z3', 'putumayo': 'Z3',
}

/** Departamentos cubiertos, para el selector de la UI (orden alfabético). */
export const DEPARTAMENTOS_PREVENTIVO = [
  'Antioquia', 'Atlántico', 'Bogotá', 'Bolívar', 'Boyacá', 'Casanare', 'Cauca',
  'Cesar', 'Córdoba', 'Cundinamarca', 'Guajira', 'Magdalena', 'Meta', 'Nariño',
  'Putumayo', 'Quindío', 'Risaralda', 'San Andrés', 'Santander', 'Sucre',
  'Tolima', 'Valle del Cauca',
]

const normalizar = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()

export function zonaDeDepartamento(departamento: string): ZonaPreventivo | null {
  return ZONA_POR_DEPARTAMENTO[normalizar(departamento)] ?? null
}

/** San Andrés lleva transporte SIEMPRE (isla), además del caso jungle. */
export const esSanAndres = (departamento: string) => normalizar(departamento) === 'san andres'

export interface ParametrosPrecio {
  zona: ZonaPreventivo
  tipo: TipoSitio
  intensidad: IntensidadPreventivo
  es_jungle: boolean
  es_sai: boolean
}

export interface PrecioPreventivo {
  base: number         // valor de matriz (normal o jungle)
  transporte: number   // 0 o TRANSPORTE_PREVENTIVO
  total: number        // base + transporte — el valor_venta del proyecto
}

/** Precio del preventivo según la matriz; null = combinación no disponible
 *  (p. ej. rooftop liviano). */
export function precioPreventivo(p: ParametrosPrecio): PrecioPreventivo | null {
  const renglon = MATRIZ_PREVENTIVOS.find(r =>
    r.zona === p.zona && r.tipo === p.tipo && r.intensidad === p.intensidad)
  if (!renglon) return null
  const base = p.es_jungle ? renglon.valor_jungle : renglon.valor_normal
  const transporte = p.es_jungle || p.es_sai ? TRANSPORTE_PREVENTIVO : 0
  return { base, transporte, total: base + transporte }
}

/** §16 (ii) — snapshot del proyecto de un preventivo, para STAGING en la
 *  solicitud (`snapshot_proyecto`) al aceptarla. Réplica exacta del shape que
 *  construía crearProyectoDesdePreventivo (retirado — la CF copia esto).
 *  Puro: los reads (cliente) los hace el caller. */
export function construirSnapshotPreventivo(
  solicitud: Pick<import('./solicitud').Solicitud, 'nombre_sitio' | 'codigo_sitio_cliente' | 'coordenadas_sitio' | 'prospecto_nombre' | 'cliente_nombre'>,
  p: import('./solicitud').DatosPreventivo,
  precio: PrecioPreventivo,
  clienteNombre?: string,
  clienteNit?: string,
  clienteIdent?: { tipo?: string | null; pendiente?: boolean | null },
): import('./proyecto').SnapshotProyecto {
  const renglon = `Mantenimiento preventivo ${INTENSIDAD_LABEL[p.intensidad].toLowerCase()} — ${p.sitio_nombre}`
  return {
    // Ruta B: read en vivo → nombre denormalizado al registrar → prospecto.
    // El literal de cliente hardcodeado quedó eliminado; el último fallback
    // es un marcador neutro (solo alcanzable en históricas con read fallido).
    cliente: clienteNombre ?? solicitud.cliente_nombre ?? solicitud.prospecto_nombre ?? 'Cliente de preventivos',
    ...(clienteNit ? { cliente_nit: clienteNit } : {}),
    // dic-2026 — mismo criterio que camposIdentClienteSnapshot (proyecto.ts).
    ...(clienteIdent?.tipo === 'nit' || clienteIdent?.tipo === 'cc' ? { cliente_tipo_identificacion: clienteIdent.tipo } : {}),
    ...(clienteIdent?.pendiente === true ? { cliente_identificacion_pendiente: true as const } : {}),
    asunto: `${renglon} (${TIPO_SITIO_LABEL[p.tipo_sitio]}${p.es_jungle ? ' · jungle' : ''}${p.es_sai ? ' · SAI' : ''} · ${p.zona})`,
    // Bloque 1 — identificación del sitio: capturada en la solicitud (con
    // autocompletado desde el sitio IHS) o derivada de él como fallback
    nombre_sitio: solicitud.nombre_sitio?.trim() || p.sitio_nombre,
    codigo_sitio_cliente: solicitud.codigo_sitio_cliente?.trim() || p.sitio_id || 'N/A',
    ...(esCoordenadaValida(solicitud.coordenadas_sitio) ? { coordenadas_sitio: solicitud.coordenadas_sitio } : {}),
    valor_venta: precio.total,
    // 01-dic: el precio de matriz YA es sin IVA (el IVA se aplica aguas
    // abajo en la facturación) — la base de margen es el mismo total.
    valor_venta_antes_iva: precio.total,
    esquema_tributario: 'iva_pleno',
    alcance: [{ grupo: renglon, items: 1, subtotal: precio.total }],
    // Bloque átomo-ítem: el preventivo es UN renglón de matriz → un ítem
    // sintético con clave estable (no hay versión de cotización detrás).
    items_alcance: [{
      clave: 'prev:1', descripcion: renglon, unidad: 'glb', cantidad: 1,
      valor_total: precio.total, grupo: renglon,
    }],
    total_items: 1,
  }
}
