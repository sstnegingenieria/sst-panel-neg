// src/types/sigp/desgloseFactura.ts
//
// DESGLOSE DE FACTURA DE LA PRELIQUIDACIÓN (Fase 1 del desglose IVA/AIU,
// 02-dic-2026). La preliquidación declara CÓMO factura el contratista lo
// pactado con él:
//
//   - `sin_iva`   → un valor único (`valor_base`): no factura IVA.
//   - `iva_total` → `subtotal` + `iva` (IVA sobre el subtotal).
//   - `aiu`       → `costo_directo` + `administracion` + `imprevistos` +
//                   `utilidad_contratista`, con `iva` SOLO sobre la utilidad.
//
// Dos derivados, de UNA sola función pura (`derivarFactura`):
//   - `base_antes_iva` = valor_base | subtotal | CD + A + I + U
//     → es el COSTO de NEG (el IVA del contratista es descontable): sobre
//       ella se calculan utilidad y margen contra la venta ANTES de IVA
//       (`ventaAntesIvaDe`, PR #293). Por eso `valor_contratista` ==
//       `base_antes_iva` siempre: todos los consumidores del costo siguen
//       leyendo `valor_contratista` sin cambiar de semántica.
//   - `total_con_iva`  = base_antes_iva + iva
//     → lo que NEG le RECONOCE al contratista: sobre él va el % de anticipo,
//       el saldo y lo reconocido en la liquidación.
//
// MIGRACIÓN PEREZOSA: `modalidad_factura` AUSENTE ⇒ `sin_iva` con
// `valor_base` = el `valor_contratista` de siempre — vía helper, CERO
// escrituras sobre registros existentes. Con modalidad declarada pero un
// componente faltante (doc malformado) el derivado es `null` y la UI muestra
// «—» — jamás un cero inventado.
//
// CONGELADO: al definir/corregir, el builder guarda el desglose COMPLETO y
// sus derivados como copia (`desglose_factura`), y la traza de la corrección
// guarda el antes y el después (`desglose_antes`/`desglose_despues`) — nada
// se reescribe hacia atrás.
//
// Fuera de alcance (despacho): retenciones y neto a pagar, PDFs.
//
// RESPONSABLE DE IVA (dic-2026): el proveedor puede declarar `responsable_iva`
// (Sí / No / ausente = desconocido). El ESLABÓN contratista ↔ proveedor es un
// lookup perezoso por identificación (decisión de Giovanny, 02-dic):
// `proveedores/{normalizarIdentificacion(contratista_documento)}`. Sin
// documento, sin doc o lectura fallida ⇒ desconocido. La matriz de
// preselección vive en `politicaModalidadPorIva` (pura, testeada).

import { normalizarIdentificacion } from './proveedor'

export const MODALIDADES_FACTURA =['sin_iva', 'iva_total', 'aiu'] as const
export type ModalidadFactura = (typeof MODALIDADES_FACTURA)[number]

export const MODALIDAD_FACTURA_LABEL: Record<ModalidadFactura, string> = {
  sin_iva: 'Sin IVA (valor único)',
  iva_total: 'IVA sobre el total (subtotal + IVA)',
  aiu: 'AIU (IVA solo sobre la utilidad)',
}

/** Rótulo corto para trazas e historial. */
export const MODALIDAD_FACTURA_CORTA: Record<ModalidadFactura, string> = {
  sin_iva: 'sin IVA',
  iva_total: 'IVA total',
  aiu: 'AIU',
}

/** Tarifa general de IVA en Colombia — solo para el AVISO (no bloquea). */
export const TASA_IVA = 0.19
/** Tolerancia de redondeo del aviso: $1. */
export const TOLERANCIA_IVA_PESOS = 1

/** Componentes que el usuario digita, según la modalidad. */
export interface ComponentesFactura {
  valor_base?: number
  subtotal?: number
  costo_directo?: number
  administracion?: number
  imprevistos?: number
  utilidad_contratista?: number
  iva?: number
}
export type CampoFactura = keyof ComponentesFactura

/** Copia CONGELADA en la preliquidación: componentes + derivados. */
export interface DesgloseFactura extends ComponentesFactura {
  base_antes_iva: number
  total_con_iva: number
}

export const CAMPOS_FACTURA: Record<ModalidadFactura, CampoFactura[]> = {
  sin_iva: ['valor_base'],
  iva_total: ['subtotal', 'iva'],
  aiu: ['costo_directo', 'administracion', 'imprevistos', 'utilidad_contratista', 'iva'],
}

export const CAMPO_FACTURA_LABEL: Record<CampoFactura, string> = {
  valor_base: 'Valor base',
  subtotal: 'Subtotal',
  costo_directo: 'Costo directo',
  administracion: 'Administración (A)',
  imprevistos: 'Imprevistos (I)',
  utilidad_contratista: 'Utilidad del contratista (U)',
  iva: 'IVA',
}

// ── Responsable de IVA de la contraparte → modalidad (dic-2026) ──────────────

export interface PoliticaModalidad {
  /** Modalidad a PRESELECCIONAR (editable) cuando aún no hay elección. */
  preseleccion?: ModalidadFactura
  /** Modalidades elegibles. */
  permitidas: ModalidadFactura[]
}

/**
 * Matriz responsable_iva × modalidad:
 *  - No (false)         → preselecciona `sin_iva` (editable; todas permitidas)
 *  - Sí (true)          → obliga a elegir entre `iva_total` y `aiu`, SIN default
 *  - desconocido (undef)→ elección obligatoria sin default, como antes
 */
export function politicaModalidadPorIva(responsableIva: boolean | undefined): PoliticaModalidad {
  if (responsableIva === false) return { preseleccion: 'sin_iva', permitidas: [...MODALIDADES_FACTURA] }
  if (responsableIva === true) return { permitidas: ['iva_total', 'aiu'] }
  return { permitidas: [...MODALIDADES_FACTURA] }
}

/** Id del doc de proveedor para el lookup por identificación (null = no hay
 *  eslabón posible: sin documento o sin alfanuméricos). Misma normalización
 *  que el doc id de `proveedores` (`normalizarIdentificacion`). */
export function idProveedorDeDocumento(documento: string | null | undefined): string | null {
  const id = normalizarIdentificacion(documento ?? '')
  return id || null
}

/** Lo que una preliquidación (padre o asignación) aporta al desglose. */
export interface PreConFactura {
  valor_contratista: number
  modalidad_factura?: ModalidadFactura
  desglose_factura?: DesgloseFactura
}

export interface DerivadosFactura {
  base_antes_iva: number | null
  iva: number | null
  total_con_iva: number | null
  /** Base sobre la que DEBERÍA ir el IVA (subtotal | utilidad); null en sin_iva. */
  base_gravable: number | null
}

const DERIVADOS_NULOS: DerivadosFactura = { base_antes_iva: null, iva: null, total_con_iva: null, base_gravable: null }

const esMonto = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0

/** LA función pura de derivados. Modalidad ausente (formulario sin elegir) o
 *  cualquier componente requerido faltante ⇒ derivados null («—»). */
export function derivarFactura(
  modalidad: ModalidadFactura | undefined | null,
  c: ComponentesFactura | undefined | null,
): DerivadosFactura {
  if (!modalidad || !c) return DERIVADOS_NULOS
  if (!CAMPOS_FACTURA[modalidad].every(k => esMonto(c[k]))) return DERIVADOS_NULOS
  switch (modalidad) {
    case 'sin_iva':
      return { base_antes_iva: c.valor_base!, iva: 0, total_con_iva: c.valor_base!, base_gravable: null }
    case 'iva_total':
      return { base_antes_iva: c.subtotal!, iva: c.iva!, total_con_iva: c.subtotal! + c.iva!, base_gravable: c.subtotal! }
    case 'aiu': {
      const base = c.costo_directo! + c.administracion! + c.imprevistos! + c.utilidad_contratista!
      return { base_antes_iva: base, iva: c.iva!, total_con_iva: base + c.iva!, base_gravable: c.utilidad_contratista! }
    }
  }
}

/** Solo los componentes de la modalidad (descarta los que sobran). */
export function componentesDe(modalidad: ModalidadFactura, c: ComponentesFactura): ComponentesFactura {
  return Object.fromEntries(
    CAMPOS_FACTURA[modalidad].filter(k => c[k] !== undefined).map(k => [k, c[k]]),
  ) as ComponentesFactura
}

/** Modalidad EFECTIVA — migración perezosa: ausente ⇒ 'sin_iva'. */
export const modalidadFacturaDe = (p: PreConFactura): ModalidadFactura =>
  p.modalidad_factura ?? 'sin_iva'

export interface FacturaVigente extends DerivadosFactura {
  modalidad: ModalidadFactura
  componentes: ComponentesFactura
  /** true = el registro NO declara modalidad (histórico): se interpreta
   *  sin_iva con el valor único de siempre, sin escribir nada. */
  interpretada: boolean
}

/** Desglose vigente de una preliquidación (padre o asignación). */
export function facturaDe(p: PreConFactura): FacturaVigente {
  if (!p.modalidad_factura) {
    const componentes = { valor_base: p.valor_contratista }
    return { modalidad: 'sin_iva', componentes, interpretada: true, ...derivarFactura('sin_iva', componentes) }
  }
  const { base_antes_iva: _b, total_con_iva: _t, ...guardados } = p.desglose_factura ?? ({} as DesgloseFactura)
  const componentes = componentesDe(p.modalidad_factura, guardados)
  return { modalidad: p.modalidad_factura, componentes, interpretada: false, ...derivarFactura(p.modalidad_factura, componentes) }
}

/** Base antes de IVA (costo de NEG) — null si no se puede derivar. */
export const baseAntesIvaDe = (p: PreConFactura): number | null => facturaDe(p).base_antes_iva
/** Total con IVA (lo reconocido al contratista) — null si no se puede derivar. */
export const totalConIvaDe = (p: PreConFactura): number | null => facturaDe(p).total_con_iva

export interface AvisoIva {
  base_gravable: number
  iva: number
  esperado: number
  diferencia: number
}

/** Aviso NO bloqueante: el IVA digitado difiere del 19 % de su base gravable
 *  (subtotal en iva_total, utilidad en AIU) por más de $1. null = sin aviso
 *  (o sin datos suficientes para evaluarlo, o sin_iva). */
export function avisoIvaDe(
  modalidad: ModalidadFactura | undefined | null,
  c: ComponentesFactura | undefined | null,
): AvisoIva | null {
  const d = derivarFactura(modalidad, c)
  if (d.base_gravable === null || d.iva === null) return null
  const esperado = d.base_gravable * TASA_IVA
  const diferencia = d.iva - esperado
  if (Math.abs(diferencia) <= TOLERANCIA_IVA_PESOS) return null
  return { base_gravable: d.base_gravable, iva: d.iva, esperado, diferencia }
}

/** Builder del bloque de factura que se PERSISTE en la preliquidación. null
 *  si falta la modalidad (obligatoria, sin default), algún componente
 *  requerido, o la base no es positiva. `valor_contratista` sale de la base:
 *  así el costo de NEG y el desglose jamás divergen. */
export function construirFactura(
  modalidad: ModalidadFactura | undefined | null,
  c: ComponentesFactura | undefined | null,
): { modalidad_factura: ModalidadFactura; desglose_factura: DesgloseFactura; valor_contratista: number } | null {
  if (!modalidad || !c) return null
  const componentes = componentesDe(modalidad, c)
  const d = derivarFactura(modalidad, componentes)
  if (d.base_antes_iva === null || d.total_con_iva === null || !(d.base_antes_iva > 0)) return null
  return {
    modalidad_factura: modalidad,
    desglose_factura: { ...componentes, base_antes_iva: d.base_antes_iva, total_con_iva: d.total_con_iva },
    valor_contratista: d.base_antes_iva,
  }
}

/** Traza congelada de un desglose para el historial (antes/después). */
export interface TrazaFactura {
  modalidad_factura: ModalidadFactura
  desglose_factura: DesgloseFactura | null
  /** El "antes" de un histórico sin modalidad: interpretado sin_iva. */
  interpretada?: true
}

export function trazaFacturaDe(p: PreConFactura): TrazaFactura {
  const f = facturaDe(p)
  return {
    modalidad_factura: f.modalidad,
    desglose_factura: f.base_antes_iva !== null && f.total_con_iva !== null
      ? { ...f.componentes, base_antes_iva: f.base_antes_iva, total_con_iva: f.total_con_iva }
      : null,
    ...(f.interpretada ? { interpretada: true as const } : {}),
  }
}

/** ¿Cambió el desglose (modalidad efectiva o algún componente)? Un histórico
 *  sin modalidad al que se le declara sin_iva con el MISMO valor no cambia. */
export function cambioFactura(antes: PreConFactura, despues: PreConFactura): boolean {
  const a = facturaDe(antes)
  const b = facturaDe(despues)
  if (a.modalidad !== b.modalidad) return true
  return CAMPOS_FACTURA[a.modalidad].some(k => a.componentes[k] !== b.componentes[k])
}

/** Texto plano (montos crudos, estilo de los builders) para el historial. */
export function textoFactura(t: TrazaFactura): string {
  const d = t.desglose_factura
  const m = MODALIDAD_FACTURA_CORTA[t.modalidad_factura] + (t.interpretada ? ' (interpretada: registro sin modalidad)' : '')
  if (!d) return `${m} — desglose incompleto`
  switch (t.modalidad_factura) {
    case 'sin_iva':
      return `${m} — base ${d.base_antes_iva}`
    case 'iva_total':
      return `${m} — subtotal ${d.subtotal} + IVA ${d.iva} = ${d.total_con_iva}`
    case 'aiu':
      return `${m} — CD ${d.costo_directo} + A ${d.administracion} + I ${d.imprevistos} + U ${d.utilidad_contratista} = base ${d.base_antes_iva} + IVA ${d.iva} = ${d.total_con_iva}`
  }
}
